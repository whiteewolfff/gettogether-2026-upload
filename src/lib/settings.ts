import path from "node:path";
import { createHash } from "node:crypto";

const MB = 1024 * 1024;
const bytes = (mb: number) => Math.floor(mb * MB);

function num(v: string | undefined, d: number): number {
  // (callers multiplying by MB use bytes() below so DB integer params stay whole numbers)
  if (v === undefined || v.trim() === "") return d;
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

/** Server-side runtime settings. Read lazily so env changes apply on restart. */
export function getSettings() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() || "";
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim() || "";
  const threadId = process.env.TELEGRAM_MESSAGE_THREAD_ID?.trim() || "";
  return {
    telegramToken: token,
    telegramChatId: chatId,
    telegramThreadId: threadId,
    telegramConfigured: Boolean(token && chatId),
    telegramApiBase: (process.env.TELEGRAM_API_BASE_URL?.trim() || "https://api.telegram.org").replace(/\/+$/, ""),
    /** 50 MB for the cloud Bot API; raise (up to 2000) with a self-hosted Bot API server. */
    telegramMaxUploadBytes: bytes(num(process.env.TELEGRAM_MAX_UPLOAD_MB, 50)),
    telegramPhotoMaxBytes: 10 * MB,
    telegramTimezone: process.env.TELEGRAM_METADATA_TIMEZONE?.trim() || "Asia/Manila",
    maxFileBytes: bytes(num(process.env.MAX_FILE_SIZE_MB, 4096)),
    maxFilesPerSubmission: num(process.env.MAX_FILES_PER_SUBMISSION, 1000),
    chunkBytes: 4 * MB,
    storageDir: path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR?.trim() || path.join(/*turbopackIgnore: true*/ process.cwd(), "storage")),
    minFreeDiskBytes: bytes(num(process.env.MIN_FREE_DISK_MB, 1024)),
    /** <0 keep forever (archive). >=0 delete N hours after successful delivery. */
    retentionHours: num(process.env.RETENTION_AFTER_DELIVERY_HOURS, -1),
    linkTtlHours: Math.max(1, num(process.env.DOWNLOAD_LINK_TTL_HOURS, 72)),
    maxAttempts: Math.max(1, num(process.env.TELEGRAM_MAX_ATTEMPTS, 6)),
    sendIntervalMs: Math.max(0, num(process.env.TELEGRAM_SEND_INTERVAL_MS, 1500)),
    albumBatchDelaySeconds: Math.max(0, num(process.env.ALBUM_BATCH_DELAY_SECONDS, 10)),
    appUrl: (process.env.APP_URL?.trim() || "").replace(/\/+$/, ""),
    turnstileSecret: process.env.TURNSTILE_SECRET_KEY?.trim() || "",
    workerEnabled: (process.env.WORKER_ENABLED ?? "true").toLowerCase() !== "false",
    signingSecret:
      process.env.SIGNING_SECRET?.trim() ||
      createHash("sha256")
        .update(`gt26|${token}|${process.env.DATABASE_URL ?? ""}`)
        .digest("hex"),
  };
}

export type Settings = ReturnType<typeof getSettings>;
