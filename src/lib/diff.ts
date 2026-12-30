// A readable difference between two versions of a document: paragraph by paragraph, then
// word by word inside the paragraphs that changed.
export type Op = "same" | "add" | "del";

export interface Run {
  op: Op;
  text: string;
}

export type DiffBlock = { op: "same" | "add" | "del"; text: string } | { op: "change"; runs: Run[] };

/** Shortest edit script (Myers); past `limit` edits it settles for "all of this became all of that". */
export function diffSeq<T>(a: T[], b: T[], limit = 1500): { op: Op; a?: number; b?: number }[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) (endA--, endB--);
  const out: { op: Op; a?: number; b?: number }[] = [];
  for (let i = 0; i < start; i++) out.push({ op: "same", a: i, b: i });
  out.push(...middle(a.slice(start, endA), b.slice(start, endB), limit).map((s) => ({ op: s.op, a: s.a === undefined ? undefined : s.a + start, b: s.b === undefined ? undefined : s.b + start })));
  for (let i = 0; i < a.length - endA; i++) out.push({ op: "same", a: endA + i, b: endB + i });
  return out;
}

function middle<T>(a: T[], b: T[], limit: number): { op: Op; a?: number; b?: number }[] {
  const n = a.length;
  const m = b.length;
  const replaced = () => [...a.map((_, i) => ({ op: "del" as const, a: i })), ...b.map((_, i) => ({ op: "add" as const, b: i }))];
  if (!n || !m) return replaced();
  const max = Math.min(n + m, limit);
  const trace: Int32Array[] = [];
  let v = new Int32Array(2 * max + 3);
  const mid = max + 1;
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice(mid - d - 1, mid + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[mid + k - 1] < v[mid + k + 1]) ? v[mid + k + 1] : v[mid + k - 1] + 1;
      while (x < n && x - k < m && a[x] === b[x - k]) x++;
      v[mid + k] = x;
      if (x >= n && x - k >= m) return walk(trace, n, m, d);
    }
  }
  return replaced();
}

function walk(trace: Int32Array[], n: number, m: number, d: number) {
  const out: { op: Op; a?: number; b?: number }[] = [];
  let x = n;
  let y = m;
  for (; d >= 0; d--) {
    const v = trace[d]; // index 0 is diagonal -d-1
    const at = (k: number) => v[k + d + 1];
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const fromK = down ? k + 1 : k - 1;
    const px = d === 0 ? 0 : at(fromK);
    const py = d === 0 ? 0 : px - fromK;
    while (x > px && y > py) out.push({ op: "same", a: --x, b: --y });
    if (d === 0) break;
    if (down) out.push({ op: "add", b: --y });
    else out.push({ op: "del", a: --x });
  }
  return out.reverse();
}

/** Split Markdown into paragraphs, keeping the front matter and fenced code whole. */
export function paragraphs(markdown: string): string[] {
  const out: string[] = [];
  const front = markdown.match(/^---\n[\s\S]*?\n---(?=\n|$)/);
  if (front) out.push(...front[0].split("\n").filter((l) => l !== "---"));
  let cur: string[] = [];
  let fence = "";
  const push = () => {
    if (cur.length) out.push(cur.join("\n"));
    cur = [];
  };
  for (const line of markdown.slice(front?.[0].length ?? 0).split("\n")) {
    const f = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (f && !fence) fence = f;
    else if (f && fence && f[0] === fence[0] && f.length >= fence.length) fence = "";
    if (!line.trim() && !fence) push();
    else cur.push(line);
  }
  push();
  return out;
}

const words = (s: string) => s.match(/\s+|[\p{L}\p{N}_'’]+|[^\s\p{L}\p{N}_'’]/gu) ?? [];

export function diffWords(a: string, b: string): Run[] {
  const x = words(a);
  const y = words(b);
  const runs: Run[] = [];
  const add = (op: Op, text: string) => {
    const last = runs.at(-1);
    if (last?.op === op) last.text += text;
    else runs.push({ op, text });
  };
  for (const s of diffSeq(x, y, 600)) add(s.op, s.op === "add" ? y[s.b!] : x[s.a!]);
  // A lone space between two changes reads better as part of them.
  const out: Run[] = [];
  let del = "";
  let ins = "";
  const flush = () => {
    if (del) out.push({ op: "del", text: del });
    if (ins) out.push({ op: "add", text: ins });
    del = ins = "";
  };
  runs.forEach((r, i) => {
    if (r.op === "del") del += r.text;
    else if (r.op === "add") ins += r.text;
    else if (/^\s+$/.test(r.text) && i > 0 && i < runs.length - 1) {
      del += r.text;
      ins += r.text;
    } else {
      flush();
      out.push(r);
    }
  });
  flush();
  return out;
}

/** How much two paragraphs have in common, 0 to 1. */
function likeness(a: string, b: string): number {
  const bag = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []));
  const x = bag(a);
  const y = bag(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return (2 * shared) / (x.size + y.size);
}

export function diffDocs(before: string, after: string): DiffBlock[] {
  const a = paragraphs(before);
  const b = paragraphs(after);
  const out: DiffBlock[] = [];
  let dels: string[] = [];
  let adds: string[] = [];
  const flush = () => {
    // Match each removed paragraph with the added one it most likely became, in order.
    let j = 0;
    for (const d of dels) {
      let best = -1;
      let score = 0.35;
      for (let k = j; k < Math.min(adds.length, j + 12); k++) {
        const s = likeness(d, adds[k]);
        if (s > score) [best, score] = [k, s];
      }
      if (best < 0) {
        out.push({ op: "del", text: d });
        continue;
      }
      for (; j < best; j++) out.push({ op: "add", text: adds[j] });
      out.push({ op: "change", runs: diffWords(d, adds[j++]) });
    }
    for (; j < adds.length; j++) out.push({ op: "add", text: adds[j] });
    dels = [];
    adds = [];
  };
  for (const s of diffSeq(a, b)) {
    if (s.op === "del") dels.push(a[s.a!]);
    else if (s.op === "add") adds.push(b[s.b!]);
    else {
      flush();
      out.push({ op: "same", text: a[s.a!] });
    }
  }
  flush();
  return out;
}

// Only offer partial application when both Markdown strings round-trip exactly.
// Keep unpaired additions/removals together so a replacement cannot turn into a duplicate.
export function revisionChoices(before: string, after: string) {
  if (!before || !after || /^(?:---|\$\$|:::|<)/m.test(before + "\n" + after)) return [];
  const roundTrips = (s: string) => paragraphs(s).join("\n\n") === s;
  if (!roundTrips(before) || !roundTrips(after)) return [];
  const parts: { before: string; after: string }[] = [];
  let pending: {before:string;after:string} | undefined;
  for (const block of diffDocs(before, after)) {
    if (block.op === "same") {
      pending = undefined;
      parts.push({ before: block.text, after: block.text });
    } else if (block.op === "change") {
      pending = undefined;
      const side = (exclude: Op) => block.runs.filter(r=>r.op!==exclude).map(r=>r.text).join("");
      parts.push({before:side("add"),after:side("del")});
    } else {
      if (!pending) parts.push(pending = {before:"",after:""});
      const key = block.op === "del" ? "before" : "after";
      pending[key] += (pending[key] ? "\n\n" : "") + block.text;
    }
  }
  return parts;
}
