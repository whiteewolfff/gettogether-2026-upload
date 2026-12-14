import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { mediaFiles, submissions } from "@/db/schema";
import { clientIp, isUuid, rateLimit, tooMany } from "@/lib/security";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** Live per-file delivery status (polled by the page). Contains no private data. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Not found" }, { status: 404 });
  if (!rateLimit(`status:${clientIp(req)}`, 1200, 60_000)) return tooMany();
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, id));
  if (!sub) return Response.json({ error: "Not found" }, { status: 404 });
  const files = await db
    .select({
      id: mediaFiles.id,
      status: mediaFiles.status,
      attempts: mediaFiles.attempts,
      error: mediaFiles.lastError,
      method: mediaFiles.deliveryMethod,
    })
    .from(mediaFiles)
    .where(eq(mediaFiles.submissionId, id))
    .orderBy(asc(mediaFiles.createdAt), asc(mediaFiles.id));
  return Response.json({
    shortId: sub.shortId,
    telegramConfigured: getSettings().telegramConfigured,
    files,
  });
}
