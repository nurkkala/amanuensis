import { type JSONContent } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
const STYLE = new Set(["prefix", "marker", "loose", "gaps", "indent", "sameNumber", "fence", "delimiters", "form"]);

/** A node's meaning without the style it was written in. */
export function plainKey(node: PMNode): string {
  const simplify = (n: JSONContent): JSONContent => {
    const out: JSONContent = { type: n.type };
    const attrs = Object.entries(n.attrs ?? {}).filter(([k, v]) => !STYLE.has(k) && v !== null);
    if (attrs.length) out.attrs = Object.fromEntries(attrs);
    if (n.text !== undefined) out.text = n.text;
    const marks = (n.marks ?? [])
      .filter((m) => m.type !== "written")
      .map((m) => ({ type: m.type, attrs: Object.fromEntries(Object.entries(m.attrs ?? {}).filter(([k, v]) => !STYLE.has(k) && v !== null)) }));
    if (marks.length) out.marks = marks;
    const content: JSONContent[] = [];
    for (const c of (n.content ?? []).map(simplify)) {
      const last = content.at(-1);
      if (last?.type === "text" && c.type === "text" && JSON.stringify(last.marks) === JSON.stringify(c.marks)) last.text += c.text!;
      else content.push(c);
    }
    if (n.type === "paragraph" && content.at(-1)?.type === "text") content.at(-1)!.text = content.at(-1)!.text!.trimEnd();
    if (n.type === "paragraph" && content[0]?.type === "text") content[0].text = content[0].text!.trimStart();
    if (content.length) out.content = content;
    return out;
  };
  return JSON.stringify(simplify(node.toJSON()));
}

/** For each current block, the original it is identical to (or -1), keeping order where possible. */
export function align(now: string[], then: string[]): number[] {
  const match = new Array<number>(now.length).fill(-1);
  let a = 0;
  while (a < now.length && a < then.length && now[a] === then[a]) match[a] = a++;
  let b = 0;
  while (b < now.length - a && b < then.length - a && now[now.length - 1 - b] === then[then.length - 1 - b]) {
    match[now.length - 1 - b] = then.length - 1 - b;
    b++;
  }
  const n = now.length - a - b;
  const m = then.length - a - b;
  if (n > 0 && m > 0 && n * m <= 4_000_000) {
    // Longest common subsequence of the middle.
    const w = m + 1;
    const len = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        len[i * w + j] = now[a + i] === then[a + j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (now[a + i] === then[a + j]) match[a + i++] = a + j++;
      else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++;
      else j++;
    }
  }
  // Blocks that moved (or were pasted again) still have a source.
  const used = new Set(match);
  const spare = new Map<string, number[]>();
  then.forEach((k, i) => void (spare.get(k) ?? spare.set(k, []).get(k)!).push(i));
  now.forEach((k, i) => {
    if (match[i] >= 0) return;
    const at = spare.get(k);
    if (at) match[i] = at.find((x) => !used.has(x)) ?? at[0];
    used.add(match[i]);
  });
  return match;
}

/**
 * Which original block each current one stands in for, on its left and right side, so
 * the blank lines around an edited (or split) block stay as they were.
 */
export function neighbours(match: number[], types: string[], thenTypes: string[]) {
  const left = [...match];
  const right = [...match];
  for (let i = 0; i < match.length; i++) {
    if (match[i] >= 0) continue;
    const before = i ? left[i - 1] : -1;
    if ((i === 0 || before >= 0) && thenTypes[before + 1] === types[i] && !match.includes(before + 1)) left[i] = before + 1;
  }
  for (let i = match.length - 1; i >= 0; i--) {
    if (match[i] >= 0) continue;
    const after = i < match.length - 1 ? right[i + 1] : thenTypes.length;
    if (after > 0 && thenTypes[after - 1] === types[i] && !match.includes(after - 1)) right[i] = after - 1;
  }
  return { left, right };
}
