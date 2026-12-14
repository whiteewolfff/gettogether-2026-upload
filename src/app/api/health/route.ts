import { db } from "@/db";
import { sql } from "drizzle-orm";
import { getSettings } from "@/lib/settings";
import { freeDiskBytes } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** Health/monitoring endpoint. Never returns secrets. Point an uptime monitor at it. */
export async function GET() {
  try {
    await db.execute(sql`select 1`);
  } catch {
    return Response.json({ ok: false, db: false }, { status: 500 });
  }
  let queue: Record<string, number> = {};
  try {
    const r = await db.execute(sql`select status, count(*)::int as n from media_files group by status`);
    queue = Object.fromEntries((r.rows as { status: string; n: number }[]).map((x) => [x.status, x.n]));
  } catch {
    // table may not exist yet on a brand-new database; the worker creates it at startup
  }
  const s = getSettings();
  const free = await freeDiskBytes();
  return Response.json({
    ok: true,
    db: true,
    telegramConfigured: s.telegramConfigured,
    captcha: Boolean(s.turnstileSecret),
    workerEnabled: s.workerEnabled,
    queue,
    freeDiskMB: free === null ? null : Math.round(free / 1024 / 1024),
  });
}
