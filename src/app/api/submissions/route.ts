import { randomInt, randomUUID } from "node:crypto";
import { db } from "@/db";
import { mediaFiles, submissions } from "@/db/schema";
import { getSettings } from "@/lib/settings";
import { clientIp, hashIp, rateLimit, tooMany, verifyCaptcha } from "@/lib/security";
import { cleanText, extOf, kindFromExt, mimeLooksOk, PHOTO_EXT, VIDEO_EXT } from "@/lib/validate";
import { ensureDirFor, freeDiskBytes, relPath } from "@/lib/storage";
import { logError } from "@/lib/log";

export const dynamic = "force-dynamic";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function shortId() {
  let s = "";
  for (let i = 0; i < 6; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `GT26-${s}`;
}

type IncomingFile = { name?: unknown; size?: unknown; type?: unknown };

/** Step 1: register a submission + its files. Returns ids to upload chunks to. */
export async function POST(req: Request) {
  const ip = clientIp(req);
  if (!rateLimit(`sub:${ip}`, 120, 60 * 60_000)) return tooMany();

  let body: {
    name?: unknown;
    caption?: unknown;
    files?: IncomingFile[];
    turnstileToken?: unknown;
    website?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  // Honeypot: real people never fill the hidden "website" field.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return Response.json({ error: "Request rejected." }, { status: 400 });
  }
  if (!(await verifyCaptcha(body.turnstileToken, ip))) {
    return Response.json(
      { error: "Please complete the human check (CAPTCHA) and try again." },
      { status: 400 },
    );
  }

  const s = getSettings();
  const incoming = Array.isArray(body.files) ? body.files : [];
  if (incoming.length === 0) return Response.json({ error: "No files selected." }, { status: 400 });
  if (incoming.length > s.maxFilesPerSubmission) {
    return Response.json(
      { error: `Please send at most ${s.maxFilesPerSubmission} files at a time, then send another batch.` },
      { status: 400 },
    );
  }

  const name = cleanText(body.name, 80);
  const caption = cleanText(body.caption, 500);

  // Validate each file by name/size/MIME (content is verified after upload).
  const results: { index: number; id?: string; error?: string }[] = [];
  const accepted: { index: number; name: string; ext: string; kind: string; size: number; mime: string }[] = [];
  incoming.forEach((f, index) => {
    const fname = cleanText(f.name, 200).replace(/[\\/]/g, "_") || `file-${index + 1}`;
    const ext = extOf(fname);
    const kind = kindFromExt(ext);
    const size = typeof f.size === "number" ? Math.floor(f.size) : NaN;
    const mime = typeof f.type === "string" ? f.type.slice(0, 100) : "";
    if (!kind) {
      results.push({
        index,
        error: `".${ext || "?"}" files are not supported. Photos: ${PHOTO_EXT.join(", ")}. Videos: ${VIDEO_EXT.join(", ")}.`,
      });
    } else if (!Number.isFinite(size) || size <= 0) {
      results.push({ index, error: "This file looks empty." });
    } else if (size > s.maxFileBytes) {
      results.push({
        index,
        error: `This file is larger than the ${Math.round(s.maxFileBytes / 1024 / 1024 / 1024 * 10) / 10} GB limit.`,
      });
    } else if (!mimeLooksOk(mime)) {
      results.push({ index, error: "This does not look like a photo or video." });
    } else {
      accepted.push({ index, name: fname, ext, kind, size, mime });
    }
  });

  if (accepted.length === 0) {
    return Response.json({ error: "None of the selected files can be uploaded.", files: results }, { status: 400 });
  }

  const totalBytes = accepted.reduce((a, f) => a + f.size, 0);
  const free = await freeDiskBytes();
  if (free !== null && free - s.minFreeDiskBytes < totalBytes) {
    logError("storage nearly full", undefined, { free, totalBytes });
    return Response.json(
      { error: "Our storage is temporarily full. Please let the organizers know." },
      { status: 507 },
    );
  }

  try {
    const submissionId = randomUUID();
    const origin = s.appUrl || new URL(req.headers.get("origin") || req.url).origin;
    const code = shortId();
    await db.insert(submissions).values({
      id: submissionId,
      shortId: code,
      name: name || null,
      caption: caption || null,
      origin,
      ipHash: hashIp(ip),
    });
    const rows = accepted.map((f) => {
      const id = randomUUID();
      results.push({ index: f.index, id });
      return {
        id,
        submissionId,
        originalName: f.name,
        ext: f.ext,
        kind: f.kind,
        mime: f.mime || null,
        size: f.size,
        storagePath: relPath(submissionId, id),
        status: "uploading",
      };
    });
    await ensureDirFor(rows[0].storagePath);
    await db.insert(mediaFiles).values(rows);
    results.sort((a, b) => a.index - b.index);
    return Response.json({
      submissionId,
      shortId: code,
      chunkSize: s.chunkBytes,
      files: results,
    });
  } catch (e) {
    logError("create submission failed", e);
    return Response.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
  }
}
