import { openAsBlob } from "node:fs";
import { getSettings } from "./settings";
import { scrub } from "./log";

export class TelegramError extends Error {
  status?: number;
  retryAfter?: number;
  /** Temporary problem (network, 429, 5xx): safe to retry later. */
  retryable: boolean;
  /** Credentials / chat misconfiguration: wait for the organizer to fix it. */
  config: boolean;
  constructor(message: string, opts: { status?: number; retryAfter?: number; retryable?: boolean } = {}) {
    super(scrub(message));
    this.name = "TelegramError";
    this.status = opts.status;
    this.retryAfter = opts.retryAfter;
    const desc = message.toLowerCase();
    this.config =
      opts.status === 401 ||
      opts.status === 403 ||
      opts.status === 404 ||
      desc.includes("chat not found") ||
      desc.includes("bot was blocked") ||
      desc.includes("not enough rights") ||
      desc.includes("message thread not found") ||
      desc.includes("group chat was upgraded");
    this.retryable =
      opts.retryable ?? (opts.status === 429 || (opts.status !== undefined && opts.status >= 500));
  }
}

type Json = Record<string, unknown>;

async function call<T>(method: string, body: FormData | Json, timeoutMs = 20 * 60_000): Promise<T> {
  const s = getSettings();
  if (!s.telegramConfigured) throw new TelegramError("Telegram is not configured", { status: 401 });
  const url = `${s.telegramApiBase}/bot${s.telegramToken}/${method}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      body: body instanceof FormData ? body : JSON.stringify(body),
      headers: body instanceof FormData ? undefined : { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new TelegramError(`Network error talking to Telegram: ${scrub(e)}`, { retryable: true });
  }
  let data: { ok: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } };
  try {
    data = await res.json();
  } catch {
    throw new TelegramError(`Telegram returned HTTP ${res.status} (unreadable body)`, {
      status: res.status,
      retryable: res.status >= 500 || res.status === 429,
    });
  }
  if (!data.ok) {
    throw new TelegramError(data.description || `Telegram error ${data.error_code ?? res.status}`, {
      status: data.error_code ?? res.status,
      retryAfter: data.parameters?.retry_after,
    });
  }
  return data.result as T;
}

function target(): Json {
  const s = getSettings();
  const t: Json = { chat_id: s.telegramChatId, parse_mode: "HTML" };
  if (s.telegramThreadId) t.message_thread_id = Number(s.telegramThreadId);
  return t;
}

function applyTarget(fd: FormData) {
  for (const [k, v] of Object.entries(target())) fd.append(k, String(v));
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function sendText(html: string): Promise<number> {
  const msg = await call<{ message_id: number }>("sendMessage", {
    ...target(),
    text: html,
    disable_web_page_preview: true,
  });
  return msg.message_id;
}

export type OutFile = { kind: "photo" | "video" | "document"; path: string; filename: string; mime: string };

/** Streams from disk (file-backed Blob) so large videos are not loaded into memory. */
export async function sendFile(f: OutFile, caption: string): Promise<number> {
  const fd = new FormData();
  applyTarget(fd);
  fd.append("caption", caption);
  const blob = await openAsBlob(f.path, { type: f.mime });
  if (f.kind === "photo") {
    fd.append("photo", blob, f.filename);
    return (await call<{ message_id: number }>("sendPhoto", fd)).message_id;
  }
  if (f.kind === "video") {
    fd.append("supports_streaming", "true");
    fd.append("video", blob, f.filename);
    return (await call<{ message_id: number }>("sendVideo", fd)).message_id;
  }
  fd.append("disable_content_type_detection", "true");
  fd.append("document", blob, f.filename);
  return (await call<{ message_id: number }>("sendDocument", fd)).message_id;
}

export async function sendAlbum(items: { file: OutFile; caption: string }[]): Promise<number[]> {
  const fd = new FormData();
  applyTarget(fd);
  const media: Json[] = [];
  for (let i = 0; i < items.length; i++) {
    const { file, caption } = items[i];
    const blob = await openAsBlob(file.path, { type: file.mime });
    fd.append(`f${i}`, blob, file.filename);
    media.push({
      type: file.kind === "photo" ? "photo" : "video",
      media: `attach://f${i}`,
      caption,
      parse_mode: "HTML",
      ...(file.kind === "video" ? { supports_streaming: true } : {}),
    });
  }
  fd.append("media", JSON.stringify(media));
  const res = await call<{ message_id: number }[]>("sendMediaGroup", fd);
  return res.map((m) => m.message_id);
}
