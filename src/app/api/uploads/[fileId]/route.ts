import { createWriteStream } from "node:fs";
import { truncate } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebStream } from "node:stream/web";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { mediaFiles } from "@/db/schema";
import { clientIp, isUuid, rateLimit, tooMany } from "@/lib/security";
import { absPath, ensureDirFor } from "@/lib/storage";
import { logError } from "@/lib/log";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ fileId: string }> };
const MAX_CHUNK = 32 * 1024 * 1024;

/** Resume support: how many bytes does the server already have? */
export async function GET(req: Request, ctx: Ctx) {
  const { fileId } = await ctx.params;
  if (!isUuid(fileId)) return Response.json({ error: "Not found" }, { status: 404 });
  if (!rateLimit(`upget:${clientIp(req)}`, 600, 60_000)) return tooMany();
  const [f] = await db.select().from(mediaFiles).where(eq(mediaFiles.id, fileId));
  if (!f) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ status: f.status, received: f.receivedBytes, size: f.size });
}

/** Append one chunk (raw body, streamed to disk – never buffered in memory). */
export async function PUT(req: Request, ctx: Ctx) {
  const { fileId } = await ctx.params;
  if (!isUuid(fileId)) return Response.json({ error: "Not found" }, { status: 404 });
  if (!rateLimit(`chunk:${clientIp(req)}`, 3000, 60_000)) return tooMany();

  const [f] = await db.select().from(mediaFiles).where(eq(mediaFiles.id, fileId));
  if (!f) return Response.json({ error: "Not found" }, { status: 404 });
  if (f.status !== "uploading") {
    return Response.json({ error: "This file is no longer accepting data.", status: f.status }, { status: 409 });
  }

  const offset = Number(new URL(req.url).searchParams.get("offset"));
  if (!Number.isInteger(offset) || offset < 0) return Response.json({ error: "Bad offset" }, { status: 400 });
  if (offset !== f.receivedBytes) {
    return Response.json({ error: "Offset mismatch", received: f.receivedBytes }, { status: 409 });
  }
  const remaining = f.size - offset;
  if (remaining <= 0) return Response.json({ received: f.receivedBytes });
  if (!req.body) return Response.json({ error: "Empty chunk" }, { status: 400 });

  const limit = Math.min(remaining, MAX_CHUNK);
  let written = 0;
  const guard = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      written += chunk.length;
      if (written > limit) cb(new Error("Chunk too large"));
      else cb(null, chunk);
    },
  });

  try {
    await ensureDirFor(f.storagePath);
    const p = absPath(f.storagePath);
    if (offset > 0) await truncate(p, offset); // drop any partial bytes from a failed earlier attempt
    await pipeline(
      Readable.fromWeb(req.body as unknown as NodeWebStream),
      guard,
      createWriteStream(p, { flags: offset === 0 ? "w" : "a" }),
    );
  } catch (e) {
    logError("chunk write failed", e, { file: fileId });
    return Response.json({ error: "Chunk interrupted. Please retry." }, { status: 400 });
  }

  const received = offset + written;
  const updated = await db
    .update(mediaFiles)
    .set({ receivedBytes: received, updatedAt: new Date() })
    .where(and(eq(mediaFiles.id, fileId), eq(mediaFiles.receivedBytes, offset)))
    .returning({ id: mediaFiles.id });
  if (updated.length === 0) {
    return Response.json({ error: "Concurrent update", received: f.receivedBytes }, { status: 409 });
  }
  return Response.json({ received });
}
