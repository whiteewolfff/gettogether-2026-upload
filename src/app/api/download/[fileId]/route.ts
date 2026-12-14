import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { mediaFiles } from "@/db/schema";
import { clientIp, isUuid, rateLimit, tooMany, verifyDownload } from "@/lib/security";
import { absPath } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** Private, time-limited (HMAC signed) download used for files too big for Telegram. */
export async function GET(req: Request, ctx: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await ctx.params;
  const url = new URL(req.url);
  const exp = Number(url.searchParams.get("exp"));
  const sig = url.searchParams.get("sig") ?? "";
  if (!isUuid(fileId) || !verifyDownload(fileId, exp, sig)) {
    return new Response("This link is invalid or has expired.", { status: 403 });
  }
  if (!rateLimit(`dl:${clientIp(req)}`, 120, 60_000)) return tooMany();

  const [f] = await db.select().from(mediaFiles).where(eq(mediaFiles.id, fileId));
  if (!f || f.purgedAt) return new Response("This file is no longer available.", { status: 410 });

  const path = absPath(f.storagePath);
  let size: number;
  try {
    size = (await stat(path)).size;
  } catch {
    return new Response("This file is no longer available.", { status: 410 });
  }

  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), size - 1);
    } else {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    status = 206;
  }

  const safeName = f.originalName.replace(/[^\w.\- ]+/g, "_");
  const headers: Record<string, string> = {
    "Content-Type": f.mime || "application/octet-stream",
    "Content-Length": String(end - start + 1),
    "Accept-Ranges": "bytes",
    "Content-Disposition": `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(f.originalName)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (status === 206) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  const stream = Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream;
  return new Response(stream, { status, headers });
}
