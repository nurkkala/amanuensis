// Where a document's images may come from: its own assets folder, inline data, and (if the
// author agrees) the web. Everything else is refused.
import { readFile, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { rm } from "node:fs/promises";
import { guardedFetch, type GuardOptions } from "../net-guard.js";
import { approveTogether } from "../privacy.js";
import { sanitiseSvg, svgSize } from "./svg.js";
import { chromeArgs, findChrome, run } from "./tools.js";

export const MAX_IMAGE = 25 * 1024 * 1024;

export type ImageType = "png" | "jpg" | "gif" | "webp" | "avif" | "svg";
export interface Picture {
  type: ImageType;
  data: Buffer;
}

export const MIME: Record<ImageType, string> = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml" };

/** Go by the content, not the name. SVG comes back sanitised. */
export function identify(data: Buffer): Picture | null {
  const ascii = data.toString("latin1", 0, 16);
  if (ascii.startsWith("\x89PNG\r\n\x1a\n")) return { type: "png", data };
  if (ascii.startsWith("\xff\xd8\xff")) return { type: "jpg", data };
  if (/^GIF8[79]a/.test(ascii)) return { type: "gif", data };
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return { type: "webp", data };
  if (ascii.slice(4, 8) === "ftyp" && /avi[fs]/.test(ascii.slice(8, 12))) return { type: "avif", data };
  if (/<svg[\s>]/i.test(data.toString("utf8", 0, 4096))) {
    const svg = sanitiseSvg(data.toString("utf8"));
    if (svg) return { type: "svg", data: Buffer.from(svg) };
  }
  return null;
}

/** Read an image from the document's own assets folder. Throws with a readable reason. */
export async function readLocalImage(src: string, docsDir: string, docId: string): Promise<Picture> {
  let rel: string;
  try {
    rel = decodeURIComponent(src.replace(/[?#].*$/, ""));
  } catch {
    rel = src;
  }
  const folder = path.join(docsDir, "assets", docId);
  const wanted = path.resolve(docsDir, rel);
  const inside = (file: string, dir: string) => file.startsWith(dir + path.sep);
  if (rel.includes("\0") || path.isAbsolute(rel) || !inside(wanted, folder)) throw new Error("it isn't in this document's own images folder");
  let real: string;
  try {
    // Follow links before deciding, so a link can't lead outside the folder.
    real = await realpath(wanted);
    if (!inside(real, await realpath(folder))) throw new Error("outside");
  } catch (err) {
    throw new Error((err as Error).message === "outside" ? "it isn't in this document's own images folder" : "the file is missing");
  }
  const info = await stat(real);
  if (!info.isFile()) throw new Error("the file is missing");
  if (info.size > MAX_IMAGE) throw new Error("it's larger than 25 MB");
  const picture = identify(await readFile(real));
  if (!picture) throw new Error("it isn't an image type that can be exported");
  return picture;
}

export function readDataImage(src: string): Picture {
  const m = src.match(/^data:image\/[\w.+-]+(?:;[\w-]+=[^;,]*)*(;base64)?,(.*)$/is);
  const data = m && (m[1] ? Buffer.from(m[2], "base64") : Buffer.from(safeDecode(m[2])));
  const picture = data && data.length <= MAX_IMAGE ? identify(data) : null;
  if (!picture) throw new Error("its data can't be read");
  return picture;
}

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

// ------------------------------------------------------------------ the web

/** Download one image. `guardedFetch` asks the author, unless the address has already been allowed. */
export async function fetchImage(src: string, opts: GuardOptions): Promise<Picture> {
  try {
    const res = await guardedFetch(src, {
      ...opts,
      timeoutMs: 30_000,
      maxRedirects: 3,
      maxBytes: MAX_IMAGE,
      headers: { "user-agent": "Mozilla/5.0 (compatible; writing-assistant)", accept: "image/*" },
    });
    if (res.status !== 200) {
      await res.body?.cancel();
      throw new Error(`the site answered ${res.status}`);
    }
    const picture = identify(Buffer.from(await res.arrayBuffer()));
    if (!picture) throw new Error("what the site sent isn't an image");
    return picture;
  } catch (err) {
    if ((err as Error).name === "TimeoutError") throw new Error("the site took too long");
    throw err;
  }
}

/**
 * Download images, asking the author about all of their addresses together. Each address gets
 * its picture, or the reason there is none. Addresses on this machine or network are refused.
 */
export async function fetchImages(urls: string[], opts: GuardOptions = {}): Promise<Map<string, Picture | Error>> {
  const found = new Map<string, Picture | Error>();
  if (!urls.length) return found;
  const fetchAll = () =>
    Promise.all(
      urls.map(async (url) => {
        found.set(url, await fetchImage(url, opts).catch((err: Error) => err));
      }),
    );
  try {
    await approveTogether("Download images for this export", urls, fetchAll, opts.signal);
  } catch (err) {
    for (const url of urls) found.set(url, err as Error); // not approved
  }
  opts.signal?.throwIfAborted();
  return found;
}

// ------------------------------------------------------------------ converting

/**
 * Turn pictures Word or LaTeX can't show (SVG, WebP…) into PNG, by drawing them in a headless
 * browser. Drawings come out at twice their size, so they print crisply. Null entries failed.
 */
export async function toPng(pictures: Picture[], dir: string, signal?: AbortSignal): Promise<(Buffer | null)[]> {
  const chrome = pictures.length ? findChrome() : null;
  if (!chrome) return pictures.map(() => null);
  const page = path.join(dir, "convert.html");
  const profile = path.join(dir, "chrome-convert");
  const imgs = pictures.map((p) => {
    const size = p.type === "svg" ? svgSize(p.data.toString("utf8")) : { width: 0, height: 0 };
    return `<img data-w="${size.width}" data-h="${size.height}" src="data:${MIME[p.type]};base64,${p.data.toString("base64")}">`;
  });
  await writeFile(
    page,
    `<!DOCTYPE html><meta charset="utf-8"><body>${imgs.join("")}<script>
onload = () => {
  const out = [...document.images].map((img) => {
    try {
      const svgW = Number(img.dataset.w), svgH = Number(img.dataset.h);
      const scale = svgW ? Math.min(2, 6000 / Math.max(svgW, svgH)) : 1;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round((svgW || img.naturalWidth) * scale);
      canvas.height = Math.round((svgH || img.naturalHeight) * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png").split(",")[1] || "";
    } catch { return ""; }
  });
  document.body.innerHTML = "";
  document.body.append(Object.assign(document.createElement("pre"), { id: "out", textContent: "[" + out.join("|") + "]" }));
};
</script></body>`,
  );
  try {
    const { stdout } = await run(chrome, chromeArgs(profile, ["--virtual-time-budget=5000", "--dump-dom"], pathToFileURL(page).href), { cwd: dir, signal, timeoutMs: 45_000 });
    const parts = stdout.toString().match(/<pre id="out">\[([A-Za-z0-9+/=|]*)\]<\/pre>/)?.[1].split("|") ?? [];
    return pictures.map((_, i) => (parts[i] ? Buffer.from(parts[i], "base64") : null));
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    return pictures.map(() => null);
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    await rm(page, { force: true });
  }
}
