// Reads the text of a PDF in a worker thread, so a huge or malformed file can't stall
// or exhaust the server: the parent caps its memory and stops it if it makes no progress.
// Plain JavaScript because a worker isn't compiled by the server's TypeScript loader.
// pdf.js never runs scripts embedded in a PDF unless its separate sandbox is loaded; it isn't here.
import { parentPort, workerData } from "node:worker_threads";
import { getDocument, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";

const { data, maxPages } = workerData;

try {
  const task = getDocument({
    data: new Uint8Array(data),
    verbosity: VerbosityLevel.ERRORS,
    enableXfa: false,
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
  });
  const pdf = await task.promise;
  if (pdf.numPages > maxPages) throw Object.assign(new Error(`${pdf.numPages}`), { name: "TooManyPages" });
  const labels = await pdf.getPageLabels().catch(() => null);
  const info = (await pdf.getMetadata().catch(() => null))?.info ?? {};
  parentPort.postMessage({ type: "start", pages: pdf.numPages, title: typeof info.Title === "string" ? info.Title : "" });
  for (let n = 1; n <= pdf.numPages; n++) {
    let lines = [];
    let failed = false;
    try {
      const page = await pdf.getPage(n);
      lines = toLines((await page.getTextContent()).items);
      page.cleanup();
    } catch {
      failed = true; // one damaged page shouldn't lose the rest
    }
    parentPort.postMessage({ type: "page", n, label: labels?.[n - 1] ?? "", lines, failed });
  }
  parentPort.postMessage({ type: "end" });
} catch (err) {
  parentPort.postMessage({ type: "error", name: String(err?.name ?? "Error"), message: String(err?.message ?? err) });
}

/** Group text items into lines, in reading (content stream) order, with their positions. */
function toLines(items) {
  const lines = [];
  let cur = null;
  const close = () => {
    if (cur && cur.text.trim()) lines.push({ ...cur, text: cur.text.trim() });
    cur = null;
  };
  for (const it of items) {
    if (typeof it.str !== "string") continue;
    const [a, b, , , x, y] = it.transform;
    const size = Math.hypot(a, b) || it.height || 10;
    if (it.str) {
      // A new line starts when the baseline moves by more than a sub- or superscript would,
      // or the text jumps back to the left.
      if (cur && it.str.trim() && (Math.abs(y - cur.y) > 0.6 * Math.max(size, cur.size) || x < cur.right - 2 * cur.size)) close();
      if (!cur) {
        if (!it.str.trim()) continue;
        cur = { text: "", x, right: x, y, size };
      }
      const gap = x - cur.right;
      if (cur.text && gap > 0.18 * size && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += gap > 1.5 * size ? "  " : " ";
      cur.text += it.str;
      cur.right = Math.max(cur.right, x + it.width);
      if (size > cur.size) {
        cur.size = size;
        cur.y = y;
      }
    }
    if (it.hasEOL) close();
  }
  close();
  return lines;
}
