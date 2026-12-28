import { closeSync, fsyncSync, openSync, realpathSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import path from "node:path";

/**
 * Write a file so that a crash or a full disk leaves either the old contents or the new
 * ones, never half of each: write a temporary file beside it, flush it to disk, rename.
 */
export function writeFileAtomic(file: string, data: string, mode?: number) {
  let target = file;
  let keepMode = mode;
  try {
    target = realpathSync(file); // keep a symlinked document a symlink
    keepMode ??= statSync(target).mode & 0o777;
  } catch {
    /* a new file */
  }
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}-${Math.random().toString(36).slice(2, 8)}.tmp`);
  let fd: number | null = null;
  try {
    fd = openSync(tmp, "wx", keepMode ?? 0o644);
    const bytes = Buffer.from(data, "utf8");
    for (let done = 0; done < bytes.length; ) done += writeSync(fd, bytes, done);
    fsyncSync(fd);
    closeSync(fd);
    fd = null;
    renameSync(tmp, target);
  } catch (err) {
    if (fd !== null) closeSync(fd);
    rmSync(tmp, { force: true });
    throw err;
  }
}
