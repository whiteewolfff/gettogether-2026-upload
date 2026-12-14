import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { and, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { mediaFiles } from "@/db/schema";
import { clientIp, isUuid, rateLimit, tooMany } from "@/lib/security";
import { absPath, deleteStored } from "@/lib/storage";
import { getSettings } from "@/lib/settings";
import { sniff } from "@/lib/validate";
import { wakeWorker } from "@/lib/worker";
import { logError } from "@/lib/log";

export const dynamic = "force-dynamic";

function sha256(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash("sha256");
    createReadStream(path)
      .on("data", (d) => h.update(d))
      .on("error", reject)
      .on("end", () => resolve(h.digest("hex")));
  });
}

/** Step 3: verify content, de-duplicate and place the file in the Telegram queue. */
export async function POST(req: Request, ctx: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await ctx.params;
  if (!isUuid(fileId)) return Response.json({ error: "Not found" }, { status: 404 });
  if (!rateLimit(`complete:${clientIp(req)}`, 2000, 60_000)) return tooMany();

  const [f] = await db.select().from(mediaFiles).where(eq(mediaFiles.id, fileId));
  if (!f) return Response.json({ error: "Not found" }, { status: 404 });

  // Idempotent: repeated calls just report current state (prevents duplicate queueing).
  if (f.status !== "uploading") return Response.json({ status: f.status, error: f.lastError });
  if (f.receivedBytes !== f.size) {
    return Response.json({ error: "Upload incomplete", received: f.receivedBytes }, { status: 409 });
  }

  const claimed = await db
    .update(mediaFiles)
    .set({ status: "processing", updatedAt: new Date() })
    .where(and(eq(mediaFiles.id, fileId), eq(mediaFiles.status, "uploading")))
    .returning({ id: mediaFiles.id });
  if (claimed.length === 0) return Response.json({ status: "processing" });

  const path = absPath(f.storagePath);
  try {
    const detected = await sniff(path);
    if (!detected || detected.kind !== f.kind) {
      await deleteStored(f.storagePath);
      await db
        .update(mediaFiles)
        .set({
          status: "rejected",
          lastError: "This file's content is not a valid photo or video.",
          purgedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(mediaFiles.id, fileId));
      return Response.json({ status: "rejected", error: "This file's content is not a valid photo or video." });
    }

    const hash = await sha256(path);
    const dup = await db
      .select({ id: mediaFiles.id })
      .from(mediaFiles)
      .where(
        and(
          eq(mediaFiles.sha256, hash),
          ne(mediaFiles.id, fileId),
          inArray(mediaFiles.status, ["queued", "sending", "sent"]),
        ),
      )
      .limit(1);
    if (dup.length > 0) {
      await deleteStored(f.storagePath);
      await db
        .update(mediaFiles)
        .set({ status: "duplicate", sha256: hash, mime: detected.mime, purgedAt: new Date(), updatedAt: new Date() })
        .where(eq(mediaFiles.id, fileId));
      return Response.json({ status: "duplicate" });
    }

    const delay = getSettings().albumBatchDelaySeconds;
    await db
      .update(mediaFiles)
      .set({
        status: "queued",
        sha256: hash,
        mime: detected.mime,
        nextAttemptAt: new Date(Date.now() + delay * 1000), // short window so albums can be assembled
        updatedAt: new Date(),
      })
      .where(eq(mediaFiles.id, fileId));
    setTimeout(wakeWorker, delay * 1000 + 100);
    return Response.json({ status: "queued" });
  } catch (e) {
    logError("complete failed", e, { file: fileId });
    await db
      .update(mediaFiles)
      .set({ status: "uploading", updatedAt: new Date() })
      .where(eq(mediaFiles.id, fileId));
    return Response.json({ error: "Could not process this file. Please retry." }, { status: 500 });
  }
}
