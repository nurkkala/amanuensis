// Where a document's images may come from: its own assets folder, inline data, and (if the
// author agrees) the web. Everything else is refused.
import { lookup } from "node:dns/promises";
import { readFile, realpath, stat, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { rm } from "node:fs/promises";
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

const PRIVATE = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["2002::", 16]] as const) PRIVATE.addSubnet(net, bits, "ipv6");

export function isPrivateAddress(ip: string): boolean {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (mapped) return PRIVATE.check(mapped, "ipv4");
  if (/^::ffff:/i.test(ip)) return true;
  const version = isIP(ip);
  return version === 0 || PRIVATE.check(ip, version === 6 ? "ipv6" : "ipv4");
}

/** Fetch an image, refusing addresses on this machine or network, with limits on time, size and redirects. */
export async function fetchImage(src: string, signal?: AbortSignal, redirects = 3): Promise<Picture> {
  if(process.env.AMANUENSIS_OFFLINE==="1")throw Error("Network access is disabled offline.");
  const url = new URL(src);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("only web addresses can be downloaded");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length) throw new Error("the site can't be reached");
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new Error("it's on a private network");
  const { address, family } = addresses[0];
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;
  const result = await new Promise<{ redirect: string } | { data: Buffer }>((resolve, reject) => {
    const req = request(
      url,
      {
        signal,
        timeout: 15_000,
        headers: { "user-agent": "Mozilla/5.0 (compatible; writing-assistant)", accept: "image/*" },
        // Connect to the address that was checked, whatever DNS says a moment later.
        lookup: (_h, opts, cb) => (opts.all ? cb(null, [{ address, family }]) : cb(null, address, family)),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.destroy();
          return resolve({ redirect: new URL(res.headers.location, url).href });
        }
        if (status !== 200) {
          res.destroy();
          return reject(new Error(`the site answered ${status}`));
        }
        const parts: Buffer[] = [];
        let size = 0;
        res.on("data", (d: Buffer) => {
          size += d.length;
          if (size > MAX_IMAGE) req.destroy(new Error("it's larger than 25 MB"));
          else parts.push(d);
        });
        res.on("end", () => resolve({ data: Buffer.concat(parts) }));
        res.on("error", reject);
      },
    );
    const limit = setTimeout(() => req.destroy(new Error("the site took too long")), 30_000);
    req.on("close", () => clearTimeout(limit));
    req.on("timeout", () => req.destroy(new Error("the site took too long")));
    req.on("error", reject);
    req.end();
  });
  if ("redirect" in result) {
    if (redirects <= 0) throw new Error("the site redirects too many times");
    return fetchImage(result.redirect, signal, redirects - 1);
  }
  const picture = identify(result.data);
  if (!picture) throw new Error("what the site sent isn't an image");
  return picture;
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
