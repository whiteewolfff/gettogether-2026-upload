import { open } from "node:fs/promises";

export const PHOTO_EXT = ["jpg", "jpeg", "png", "heic", "heif", "webp", "gif"];
export const VIDEO_EXT = ["mp4", "mov", "m4v", "3gp", "3g2", "webm", "mkv", "avi"];

export type MediaKind = "photo" | "video";

export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i + 1).toLowerCase();
}

export function kindFromExt(ext: string): MediaKind | null {
  if (PHOTO_EXT.includes(ext)) return "photo";
  if (VIDEO_EXT.includes(ext)) return "video";
  return null;
}

export function mimeLooksOk(mime: string | undefined): boolean {
  if (!mime) return true; // some browsers leave it blank (e.g. HEIC)
  return mime.startsWith("image/") || mime.startsWith("video/") || mime === "application/octet-stream";
}

/** Remove control characters / collapse whitespace, trim and cap length. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
}

const HEIC_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"];

/** Detect the real file type from its leading bytes (do not trust name/MIME). */
export async function sniff(filePath: string): Promise<{ kind: MediaKind; mime: string } | null> {
  const fh = await open(filePath, "r");
  try {
    const buf = Buffer.alloc(32);
    const { bytesRead } = await fh.read(buf, 0, 32, 0);
    if (bytesRead < 12) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: "photo", mime: "image/jpeg" };
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
      return { kind: "photo", mime: "image/png" };
    const head6 = buf.toString("ascii", 0, 6);
    if (head6 === "GIF87a" || head6 === "GIF89a") return { kind: "photo", mime: "image/gif" };
    if (buf.toString("ascii", 0, 4) === "RIFF") {
      const t = buf.toString("ascii", 8, 12);
      if (t === "WEBP") return { kind: "photo", mime: "image/webp" };
      if (t === "AVI ") return { kind: "video", mime: "video/x-msvideo" };
      return null;
    }
    if (buf.toString("ascii", 4, 8) === "ftyp") {
      const brand = buf.toString("ascii", 8, 12);
      if (HEIC_BRANDS.includes(brand)) return { kind: "photo", mime: "image/heic" };
      if (brand === "avif") return null;
      if (brand === "qt  ") return { kind: "video", mime: "video/quicktime" };
      if (brand.startsWith("3g")) return { kind: "video", mime: "video/3gpp" };
      return { kind: "video", mime: "video/mp4" };
    }
    if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3)
      return { kind: "video", mime: "video/webm" };
    return null;
  } finally {
    await fh.close();
  }
}
