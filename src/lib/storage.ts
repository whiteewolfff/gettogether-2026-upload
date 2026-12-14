import path from "node:path";
import { mkdir, rm, statfs } from "node:fs/promises";
import { getSettings } from "./settings";

/** Storage is a private directory on a persistent disk/volume. It is never served statically. */
export function absPath(rel: string): string {
  const root = getSettings().storageDir;
  const full = path.resolve(root, rel);
  if (!full.startsWith(root + path.sep)) throw new Error("Invalid storage path");
  return full;
}

export function relPath(submissionId: string, fileId: string): string {
  return path.posix.join("uploads", submissionId, fileId);
}

export async function ensureDirFor(rel: string) {
  await mkdir(path.dirname(absPath(rel)), { recursive: true });
}

export async function deleteStored(rel: string) {
  await rm(absPath(rel), { force: true });
}

export async function freeDiskBytes(): Promise<number | null> {
  try {
    const dir = getSettings().storageDir;
    await mkdir(dir, { recursive: true });
    const s = await statfs(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}
