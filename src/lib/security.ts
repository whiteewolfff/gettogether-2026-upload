import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getSettings } from "./settings";
import { logError } from "./log";

/* ---------- Rate limiting (in-memory, per process) ---------- */
type Bucket = { count: number; reset: number };
const g = globalThis as typeof globalThis & { __gtBuckets?: Map<string, Bucket>; __gtPrune?: number };
const buckets = (g.__gtBuckets ??= new Map<string, Bucket>());

/** Returns true if the request is allowed. */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  if (!g.__gtPrune || now - g.__gtPrune > 60_000) {
    g.__gtPrune = now;
    for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k);
  }
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  b.count += 1;
  return b.count <= limit;
}

export function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

export function hashIp(ip: string): string {
  return createHash("sha256").update(`${getSettings().signingSecret}|${ip}`).digest("hex").slice(0, 32);
}

export function isUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

export function tooMany() {
  return Response.json(
    { error: "Too many requests. Please wait a moment and try again." },
    { status: 429, headers: { "Retry-After": "30" } },
  );
}

/* ---------- Cloudflare Turnstile (optional CAPTCHA) ---------- */
export async function verifyCaptcha(token: unknown, ip: string): Promise<boolean> {
  const { turnstileSecret } = getSettings();
  if (!turnstileSecret) return true; // CAPTCHA disabled: honeypot + rate limit still apply
  if (typeof token !== "string" || !token) return false;
  try {
    const body = new URLSearchParams({ secret: turnstileSecret, response: token });
    if (ip && ip !== "unknown") body.set("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch (e) {
    logError("turnstile verification failed", e);
    return false;
  }
}

/* ---------- Signed, expiring download links ---------- */
export function signDownload(fileId: string, expiresAtSec: number): string {
  return createHmac("sha256", getSettings().signingSecret).update(`${fileId}.${expiresAtSec}`).digest("hex");
}

export function verifyDownload(fileId: string, exp: number, sig: string): boolean {
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  const expected = Buffer.from(signDownload(fileId, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function buildSignedUrl(origin: string, fileId: string, ttlHours: number): string {
  const exp = Math.floor(Date.now() / 1000) + Math.round(ttlHours * 3600);
  return `${origin}/api/download/${fileId}?exp=${exp}&sig=${signDownload(fileId, exp)}`;
}
