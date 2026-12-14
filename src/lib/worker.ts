import path from "node:path";
import { stat } from "node:fs/promises";
import { eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db } from "@/db";
import { mediaFiles, submissions, type MediaFile, type Submission } from "@/db/schema";
import { getSettings } from "./settings";
import { logError, logInfo, scrub } from "./log";
import { buildSignedUrl } from "./security";
import { absPath, deleteStored } from "./storage";
import { escapeHtml, sendAlbum, sendFile, sendText, TelegramError, type OutFile } from "./telegram";

/**
 * Background delivery worker. It runs inside the server process (started from
 * src/instrumentation.ts), polls PostgreSQL for queued files and sends them to
 * Telegram. Run exactly ONE instance of the app/worker per database.
 */

type WorkerState = { started: boolean; wake?: () => void; pauseUntil: number; lastCleanup: number };
const g = globalThis as typeof globalThis & { __gtWorker?: WorkerState };
const state = (g.__gtWorker ??= { started: false, pauseUntil: 0, lastCleanup: 0 });

export function wakeWorker() {
  state.wake?.();
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      state.wake = undefined;
      resolve();
    }
    state.wake = done;
  });
}

export function startWorker() {
  if (state.started) return;
  state.started = true;
  void loop();
}

async function loop() {
  try {
    await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  } catch (e) {
    // Tables may already exist (e.g. created by `drizzle-kit push`). Not fatal.
    logInfo("migration step skipped/failed (continuing)", { err: scrub(e).slice(0, 200) });
  }
  const s0 = getSettings();
  if (!s0.workerEnabled) {
    logInfo("worker disabled via WORKER_ENABLED=false");
    return;
  }
  logInfo("delivery worker started", { telegramConfigured: s0.telegramConfigured });
  try {
    await db.execute(
      sql`UPDATE media_files SET status='queued', updated_at=now() WHERE status='sending' AND locked_at < now() - interval '1 minute'`,
    );
  } catch (e) {
    logError("startup recovery failed", e);
  }
  for (;;) {
    let didWork = false;
    try {
      if (Date.now() - state.lastCleanup > 10 * 60_000) {
        state.lastCleanup = Date.now();
        await cleanup();
      }
      if (Date.now() >= state.pauseUntil) didWork = await processNext();
    } catch (e) {
      logError("worker iteration failed", e);
      await sleep(5000);
      continue;
    }
    await sleep(didWork ? getSettings().sendIntervalMs : 3000);
  }
}

/* ------------------------------------------------------------------ */

const ALBUM_PHOTO_MIME = ["image/jpeg", "image/png", "image/webp"];
const ALBUM_VIDEO_MIME = ["video/mp4", "video/quicktime"];
const MAX_ALBUM_BYTES = 150 * 1024 * 1024;

function canBePhoto(f: MediaFile, photoMax: number) {
  return f.kind === "photo" && !!f.mime && ALBUM_PHOTO_MIME.includes(f.mime) && f.size <= photoMax;
}
function canBeVideo(f: MediaFile) {
  return f.kind === "video" && !!f.mime && ALBUM_VIDEO_MIME.includes(f.mime);
}

async function claimBatch(): Promise<MediaFile[]> {
  const first = await db.execute(sql`
    UPDATE media_files SET status='sending', locked_at=now(), updated_at=now()
    WHERE id = (
      SELECT id FROM media_files
      WHERE status='queued' AND next_attempt_at <= now()
      ORDER BY next_attempt_at, created_at LIMIT 1
      FOR UPDATE SKIP LOCKED)
    RETURNING id, submission_id`);
  const row = first.rows[0] as { id: string; submission_id: string } | undefined;
  if (!row) return [];
  const ids = [row.id];
  try {
    return await claimSiblings(row, ids);
  } catch (e) {
    // never leave files stuck in "sending" if claiming fails half-way
    await db
      .update(mediaFiles)
      .set({ status: "queued", lockedAt: null })
      .where(inArray(mediaFiles.id, ids))
      .catch(() => {});
    throw e;
  }
}

async function claimSiblings(row: { id: string; submission_id: string }, ids: string[]): Promise<MediaFile[]> {
  const s = getSettings();
  const [head] = await db.select().from(mediaFiles).where(eq(mediaFiles.id, row.id));
  const headEligible =
    head &&
    !head.forceMode &&
    head.size <= s.telegramMaxUploadBytes &&
    (canBePhoto(head, s.telegramPhotoMaxBytes) || canBeVideo(head));
  if (headEligible) {
    const sib = await db.execute(sql`
      UPDATE media_files SET status='sending', locked_at=now(), updated_at=now()
      WHERE id IN (
        SELECT id FROM media_files
        WHERE submission_id=${row.submission_id} AND status='queued' AND force_mode IS NULL
          AND id <> ${row.id} AND (attempts=0 OR next_attempt_at <= now())
          AND size <= ${s.telegramMaxUploadBytes}
          AND ((kind='photo' AND mime IN ('image/jpeg','image/png','image/webp') AND size <= ${s.telegramPhotoMaxBytes})
            OR (kind='video' AND mime IN ('video/mp4','video/quicktime')))
        ORDER BY created_at LIMIT 9
        FOR UPDATE SKIP LOCKED)
      RETURNING id`);
    for (const r of sib.rows as { id: string }[]) ids.push(r.id);
  }
  let files = await db.select().from(mediaFiles).where(inArray(mediaFiles.id, ids)).orderBy(mediaFiles.createdAt);

  // Keep a single album request to a sane size; release the rest back to the queue.
  if (files.length > 1) {
    let total = 0;
    const keep: MediaFile[] = [];
    const release: string[] = [];
    for (const f of files) {
      if (keep.length === 0 || total + f.size <= MAX_ALBUM_BYTES) {
        keep.push(f);
        total += f.size;
      } else release.push(f.id);
    }
    if (release.length) {
      await db
        .update(mediaFiles)
        .set({ status: "queued", lockedAt: null })
        .where(inArray(mediaFiles.id, release));
      files = keep;
    }
  }
  return files;
}

function fmtBytes(n: number) {
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function buildCaption(f: MediaFile, sub: Submission, extra?: string): string {
  const tz = getSettings().telegramTimezone;
  let when: string;
  try {
    when = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      dateStyle: "medium",
      timeStyle: "short",
    }).format(f.createdAt);
  } catch {
    when = f.createdAt.toISOString();
  }
  const lines = [
    `🎉 <b>GET TOGETHER 2026</b>`,
    `🆔 Submission: <code>${escapeHtml(sub.shortId)}</code>`,
  ];
  if (sub.name) lines.push(`👤 From: ${escapeHtml(sub.name.slice(0, 80))}`);
  if (sub.caption) lines.push(`💬 ${escapeHtml(sub.caption.slice(0, 350))}`);
  lines.push(`📁 File: ${escapeHtml(f.originalName.slice(0, 120))} (${fmtBytes(f.size)})`);
  lines.push(`🕒 Uploaded: ${escapeHtml(when)} (${escapeHtml(tz)})`);
  if (extra) lines.push(extra);
  return lines.join("\n");
}

function outFile(f: MediaFile, kind: OutFile["kind"]): OutFile {
  return { kind, path: absPath(f.storagePath), filename: f.originalName, mime: f.mime || "application/octet-stream" };
}

async function markSent(f: MediaFile, messageId: number | undefined, method: "direct" | "link") {
  await db
    .update(mediaFiles)
    .set({
      status: "sent",
      telegramMessageId: messageId ?? null,
      deliveryMethod: method,
      deliveredAt: new Date(),
      lockedAt: null,
      lastError: null,
      updatedAt: new Date(),
    })
    .where(eq(mediaFiles.id, f.id));
}

async function processNext(): Promise<boolean> {
  const s = getSettings();
  if (!s.telegramConfigured) return false; // files simply stay safely queued
  const files = await claimBatch();
  if (files.length === 0) return false;

  const [sub] = await db.select().from(submissions).where(eq(submissions.id, files[0].submissionId));
  if (!sub) {
    for (const f of files) await failPermanently(f, "Submission record missing");
    return true;
  }

  // Make sure originals are still on disk.
  const present: MediaFile[] = [];
  for (const f of files) {
    try {
      await stat(absPath(f.storagePath));
      present.push(f);
    } catch {
      await failPermanently(f, "The stored original could not be found");
    }
  }
  if (present.length === 0) return true;

  try {
    if (present.length > 1) {
      const items = present.map((f) => ({
        file: outFile(f, f.kind === "photo" ? "photo" : "video"),
        caption: buildCaption(f, sub),
      }));
      const ids = await sendAlbum(items);
      for (let i = 0; i < present.length; i++) await markSent(present[i], ids[i], "direct");
      logInfo("album delivered", { submission: sub.shortId, count: present.length });
    } else {
      const f = present[0];
      if (f.size > s.telegramMaxUploadBytes) {
        const origin = s.appUrl || sub.origin;
        if (!origin) throw new TelegramError("No APP_URL available to build download link", { status: 404 });
        const ttl = s.linkTtlHours;
        const url = buildSignedUrl(origin, f.id, ttl);
        const extra =
          `⚠️ Too large for Telegram upload (limit ${fmtBytes(s.telegramMaxUploadBytes)}).\n` +
          `🔒 Private download link (valid ${ttl}h): <a href="${escapeHtml(url)}">Download original</a>`;
        const id = await sendText(buildCaption(f, sub, extra));
        await markSent(f, id, "link");
        logInfo("oversize file delivered as link", { submission: sub.shortId, file: f.id });
      } else {
        let kind: OutFile["kind"] = "document";
        if (f.forceMode !== "document") {
          if (canBePhoto(f, s.telegramPhotoMaxBytes)) kind = "photo";
          else if (canBeVideo(f)) kind = "video";
        }
        const id = await sendFile(outFile(f, kind), buildCaption(f, sub));
        await markSent(f, id, "direct");
        logInfo("file delivered", { submission: sub.shortId, file: f.id, as: kind });
      }
    }
  } catch (e) {
    await handleFailure(present, e);
  }
  return true;
}

async function failPermanently(f: MediaFile, message: string) {
  await db
    .update(mediaFiles)
    .set({ status: "failed", lastError: message, lockedAt: null, updatedAt: new Date() })
    .where(eq(mediaFiles.id, f.id));
}

async function handleFailure(files: MediaFile[], err: unknown) {
  const s = getSettings();
  const te = err instanceof TelegramError ? err : new TelegramError(scrub(err), { retryable: true });
  logError("telegram delivery failed", te, { files: files.map((f) => f.id), status: te.status });
  const now = Date.now();

  if (te.retryAfter) state.pauseUntil = now + (te.retryAfter + 1) * 1000;

  for (const f of files) {
    const base = { lockedAt: null, updatedAt: new Date() };
    if (te.config) {
      // Don't burn attempts or lose files while the organizer fixes the bot/chat settings.
      await db
        .update(mediaFiles)
        .set({
          ...base,
          status: "queued",
          nextAttemptAt: new Date(now + 5 * 60_000),
          lastError: "Waiting for Telegram settings to be fixed by the organizers. Your file is safe.",
        })
        .where(eq(mediaFiles.id, f.id));
      continue;
    }
    if (!te.retryable && te.status === 400) {
      if (files.length > 1) {
        // Album rejected: fall back to one-by-one sending.
        await db
          .update(mediaFiles)
          .set({ ...base, status: "queued", forceMode: "single", nextAttemptAt: new Date() })
          .where(eq(mediaFiles.id, f.id));
        continue;
      }
      if (f.forceMode !== "document") {
        // e.g. photo dimensions/format rejected as a photo: send original as a document.
        await db
          .update(mediaFiles)
          .set({ ...base, status: "queued", forceMode: "document", nextAttemptAt: new Date() })
          .where(eq(mediaFiles.id, f.id));
        continue;
      }
      await failPermanently(f, "Telegram rejected this file. Please try again or contact the organizers.");
      continue;
    }
    const attempts = f.attempts + 1;
    if (!te.retryable && te.status !== undefined && te.status < 500 && te.status !== 429) {
      await failPermanently(f, "Telegram could not accept this file.");
      continue;
    }
    if (attempts >= s.maxAttempts) {
      await db
        .update(mediaFiles)
        .set({
          ...base,
          status: "failed",
          attempts,
          lastError: "Telegram delivery kept failing. Tap retry to try again.",
        })
        .where(eq(mediaFiles.id, f.id));
    } else {
      const delay = te.retryAfter ? (te.retryAfter + 1) * 1000 : Math.min(15_000 * 2 ** (attempts - 1), 15 * 60_000);
      await db
        .update(mediaFiles)
        .set({
          ...base,
          status: "queued",
          attempts,
          nextAttemptAt: new Date(now + delay),
          lastError: "Telegram was temporarily unavailable. Retrying automatically.",
        })
        .where(eq(mediaFiles.id, f.id));
    }
  }
}

/* ---------------- Retention & housekeeping ---------------- */
async function cleanup() {
  const s = getSettings();
  try {
    // A crashed/hung delivery: hand the files back to the queue.
    await db.execute(
      sql`UPDATE media_files SET status='queued', locked_at=null, updated_at=now() WHERE status='sending' AND locked_at < now() - interval '30 minutes'`,
    );
    // Uploads stuck in "processing" (crash) can be re-completed by the client.
    await db.execute(
      sql`UPDATE media_files SET status='uploading', updated_at=now() WHERE status='processing' AND updated_at < now() - interval '15 minutes'`,
    );
    // Abandoned, never-finished uploads.
    const abandoned = await db.execute(sql`
      UPDATE media_files SET status='abandoned', updated_at=now()
      WHERE status='uploading' AND updated_at < now() - interval '24 hours' AND purged_at IS NULL
      RETURNING id, storage_path`);
    for (const r of abandoned.rows as { id: string; storage_path: string }[]) {
      await deleteStored(r.storage_path).catch(() => {});
      await db.update(mediaFiles).set({ purgedAt: new Date() }).where(eq(mediaFiles.id, r.id));
    }
    // Retention policy after successful delivery.
    if (s.retentionHours >= 0) {
      const direct = s.retentionHours;
      const link = Math.max(s.retentionHours, s.linkTtlHours); // never delete before link expires
      const due = await db.execute(sql`
        SELECT id, storage_path FROM media_files
        WHERE status='sent' AND purged_at IS NULL AND (
          (delivery_method='direct' AND delivered_at < now() - (${direct} * interval '1 hour')) OR
          (delivery_method='link' AND delivered_at < now() - (${link} * interval '1 hour')))
        LIMIT 500`);
      for (const r of due.rows as { id: string; storage_path: string }[]) {
        await deleteStored(r.storage_path).catch(() => {});
        await db.update(mediaFiles).set({ purgedAt: new Date() }).where(eq(mediaFiles.id, r.id));
      }
      if (due.rows.length) logInfo("retention purge", { count: due.rows.length });
    }
  } catch (e) {
    logError("cleanup failed", e);
  }
}
