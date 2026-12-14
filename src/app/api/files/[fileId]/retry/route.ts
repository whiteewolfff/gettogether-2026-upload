import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { mediaFiles } from "@/db/schema";
import { clientIp, isUuid, rateLimit, tooMany } from "@/lib/security";
import { wakeWorker } from "@/lib/worker";

export const dynamic = "force-dynamic";

/** Re-queue a file whose Telegram delivery failed. Already-sent files are never re-sent. */
export async function POST(req: Request, ctx: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await ctx.params;
  if (!isUuid(fileId)) return Response.json({ error: "Not found" }, { status: 404 });
  if (!rateLimit(`retry:${clientIp(req)}`, 300, 10 * 60_000)) return tooMany();
  const updated = await db
    .update(mediaFiles)
    .set({ status: "queued", attempts: 0, lastError: null, nextAttemptAt: new Date(), updatedAt: new Date() })
    .where(and(eq(mediaFiles.id, fileId), eq(mediaFiles.status, "failed"), isNull(mediaFiles.purgedAt)))
    .returning({ id: mediaFiles.id });
  if (updated.length === 0) {
    const [f] = await db.select({ status: mediaFiles.status }).from(mediaFiles).where(eq(mediaFiles.id, fileId));
    if (!f) return Response.json({ error: "Not found" }, { status: 404 });
    return Response.json({ status: f.status });
  }
  wakeWorker();
  return Response.json({ status: "queued" });
}
