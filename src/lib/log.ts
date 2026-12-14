/** Logging helpers that never leak credentials. */
export function scrub(input: unknown): string {
  let s = input instanceof Error ? `${input.name}: ${input.message}` : String(input);
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (token) s = s.split(token).join("[redacted-token]");
  s = s.replace(/bot\d{5,}:[A-Za-z0-9_-]{20,}/g, "bot[redacted]");
  return s;
}

export function logInfo(msg: string, meta?: Record<string, unknown>) {
  console.log(`[gt26] ${msg}`, meta ? scrub(JSON.stringify(meta)) : "");
}

export function logError(msg: string, err?: unknown, meta?: Record<string, unknown>) {
  console.error(`[gt26] ERROR ${msg}`, err ? scrub(err) : "", meta ? scrub(JSON.stringify(meta)) : "");
}
