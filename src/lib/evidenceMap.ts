import type { Node as PMNode } from "@tiptap/pm/model";
import type { Source } from "../../shared/schemas";
import type { Annotation } from "../editor/annotations";
import { buildIndex } from "../editor/crossrefs";
import { reviewableBlocks } from "../editor/textmap";
import type { ResearchItem } from "./app";
import { citationPlaces, sentenceAround } from "./citations";
import { lookup, targetName } from "./crossref";
import type { Reference } from "./doc";
import { referenceToCsl } from "./reference";
import { sections } from "./outline";
import { hash } from "./store";
import { basisText, findTables, sameTable } from "./studio/basis";
import type { figureMemory } from "./studio/memory";

export interface Link {
  name: string;
  status: string;
  detail?: string;
  quote?: string;
  url?: string;
  pos?: number;
  key?: string;
  attention: boolean;
}

export interface Passage {
  pos: number;
  title: string;
  kind: string;
  links: Link[];
  claimId?: string;
  confirmedAt?: number;
  canConfirm?: boolean;
  summary?: string;
  attention: boolean;
}

function sources(list: Source[], old = false): Link[] {
  return list.map((s) => ({
    name: s.title || s.url,
    url: s.url,
    quote: s.quote,
    status: old ? "Previous evidence" : s.stance,
    attention: old || s.stance === "contradicts",
  }));
}

// Derive the graph from the current document and saved checks. Never apply a
// verdict to different wording or a replacement bibliography entry.
export function evidenceMap(
  doc: PMNode,
  refs: Reference[],
  research: ResearchItem[],
  annos: Annotation[],
  figures: ReturnType<typeof figureMemory.relationships> = [],
): Passage[] {
  const out: Passage[] = [];
  const byKey = new Map(refs.map((r) => [r.id, r]));
  const rows = research.flatMap((item) => item.citations?.rows ?? []).filter((row) => row.result);
  const index = buildIndex(doc);
  const passages = new Map<string, Passage>();
  function passage(pos: number, title: string) {
    const id = doc.resolve(pos).start() + ":" + title;
    let p = passages.get(id);
    if (!p) {
      p = { pos, title, links: [], kind: "Passage", attention: false };
      passages.set(id, p);
      out.push(p);
    }
    return p;
  }
  for (const place of citationPlaces(doc)) {
    const p = passage(place.pos, place.statement || place.paragraph);
    for (const key of place.keys) {
      if (p.links.some((l) => l.key === key)) continue;
      const ref = byKey.get(key);
      const previous = rows.find((r) => r.key === key && r.statement === place.statement);
      const same = ref && previous?.referenceHash === hash(JSON.stringify(referenceToCsl(ref)));
      const result = same ? previous?.result : undefined;
      const status = !ref
        ? "Missing reference"
        : result
          ? result.verdict.replaceAll("_", " ")
          : rows.some((r) => r.key === key)
            ? "Recheck citation"
            : "Unchecked";
      p.links.push({
        key,
        name: ref?.title || "@" + key,
        status,
        url: result?.url || ref?.URL,
        quote: result?.quote,
        detail: result && [result.explanation, result.basisLabel, result.where].filter(Boolean).join(" · "),
        attention: result?.verdict !== "supported",
      });
    }
  }
  const blocks = reviewableBlocks(doc);
  for (const b of blocks) {
    for (const m of b.text.matchAll(/@(fig|tbl|eq|lst|sec):[\w.-]+/g)) {
      const label = m[0].slice(1).replace(/\.+$/, "");
      const target = lookup(index, label);
      const range = sentenceAround(b.text, m.index, m.index + m[0].length);
      const p = passage(b.map[m.index], b.text.slice(range.from, range.to).trim());
      const stale = target && figures.find((f) => f.pos === target.pos && f.state !== "fresh");
      p.links.push({
        name: target ? [targetName(target), target.title].filter(Boolean).join(" · ") : label,
        pos: target?.pos,
        status: !target ? "Missing target" : stale ? "Source changed" : "References",
        attention: !target || !!stale,
      });
    }
  }
  for (const a of annos) {
    if (!a.claim) continue;
    const result = a.fact?.result;
    const links = sources(result?.sources ?? a.previousFact?.sources ?? [], !result);
    const confirmed = !!a.confirmedAt && !a.fact;
    const kind = result
      ? links.length
        ? result.verdict.replaceAll("_", " ")
        : "No sources"
      : confirmed ? "Author confirmed" : (a.fact?.status ?? (a.previousFact ? "Wording changed" : "Unchecked claim"));
    out.push({
      kind,
      pos: a.from,
      title: a.text,
      claimId: a.id,
      confirmedAt: a.confirmedAt,
      canConfirm: !a.fact || a.fact.status === "error",
      summary: result?.summary,
      links,
      attention: !confirmed && (!links.length || result?.verdict !== "supported"),
    });
  }
  for (const item of research) {
    if (!item.research || !item.anchor) continue;
    const { from, to } = item.anchor;
    const changed = doc.textBetween(from, to, "\n", "\uFFFC") !== item.passage && !blocks.some((b) => b.pos + 1 === from && b.text === item.passage);
    const links = item.research.findings.flatMap((f) => sources(f.sources, changed).map((l) => ({ ...l, detail: f.point })));
    out.push({
      kind: changed ? "Review research" : "Research",
      title: item.passage || item.title,
      pos: from,
      links,
      attention: changed || !links.length,
    });
  }
  const tables = figures.length ? findTables(doc) : [];
  for (const f of figures) {
    const target = index.targets.find((t) => t.pos === f.pos);
    const table = f.basis.kind === "table" ? sameTable(tables, f.basis) : null;
    const attention = f.state !== "fresh";
    out.push({
      pos: f.pos,
      title: target?.title || (target ? targetName(target) : "Figure"),
      kind: "Figure",
      attention,
      links: [
        {
          name: f.basis.kind === "table" ? "Source table" : "Source passage",
          pos: table?.pos,
          quote: basisText(f.basis),
          status: f.state === "gone" ? "Source missing" : attention ? "Source changed" : "Drawn from",
          attention,
        },
      ],
    });
  }
  for (const p of out) p.attention ||= p.links.some((l) => l.attention);
  return out.sort((a, b) => a.pos - b.pos);
}

// Invert the map so one source can be inspected across every passage using it.
export function sourcesMap(items: Passage[]): Passage[] {
  const groups = new Map<string, Passage>();
  for (const passage of items)
    for (const link of passage.links) {
      const id = link.key ? "key:" + link.key : link.url || (link.pos !== undefined ? "pos:" + link.pos : "");
      if (!id) continue;
      let group = groups.get(id);
      if (!group) {
        group = { title: link.name, kind: link.key ? "@" + link.key : "Source", pos: link.pos ?? passage.pos, links: [], attention: false };
        groups.set(id, group);
      }
      group.attention ||= link.attention;
      group.links.push({ ...link, name: passage.title, pos: passage.pos });
    }
  return [...groups.values()].sort((a, b) => b.links.length - a.links.length);
}

// A heading owns its immediate subheadings and links in its own body.
export function structureMap(doc: PMNode, items: Passage[]): Passage[] {
  const tree: Passage[] = [];
  const stack: { level: number; node: Passage }[] = [];
  let cursor = 0;
  for (const s of sections(doc)) {
    while (stack.length && stack.at(-1)!.level >= s.level) stack.pop();
    const parent = stack.at(-1)?.node;
    const node: Passage = {
      title: s.title,
      pos: s.pos + 1,
      kind: "Section",
      links: [],
      attention: false,
      summary: [s.intent, s.words + " words in this section"].filter(Boolean).join(" · "),
    };
    parent?.links.push({
      name: node.title,
      pos: node.pos,
      status: s.assessment ? "Assessment" : s.kind || "Subsection",
      detail: s.intent,
      attention: false,
    });
    while (cursor < items.length && items[cursor].pos <= s.pos) cursor++;
    while (cursor < items.length && items[cursor].pos < s.bodyEnd) {
      const item = items[cursor++];
      node.links.push({ name: item.title, pos: item.pos, status: item.kind, detail: item.summary, attention: item.attention });
      node.attention ||= item.attention;
    }
    stack.push({ level: s.level, node });
    tree.push(node);
  }
  return tree;
}

/** Explicit rhetorical labels and common discourse markers, scoped to headings. */
export function argumentMap(doc: PMNode, items: Passage[]) {
  const out: Passage[] = [];
  let support: Link[] = [];
  const sorted = items.slice().sort((a, b) => a.pos - b.pos);
  let cursor = 0;
  doc.forEach((node, pos) => {
    if (node.type.name === "heading") {
      support = [];
      return;
    }
    if (node.type.name !== "paragraph") return;
    const title = node.textContent.trim();
    const marker = title.match(/^(premise|because|given that|evidence|objection|however|counterexample|conclusion|therefore|thus|claim)\b/i)?.[1];
    while (cursor < sorted.length && sorted[cursor].pos < pos) cursor++;
    const start = cursor;
    while (cursor < sorted.length && sorted[cursor].pos < pos + node.nodeSize) cursor++;
    const nearby = sorted.slice(start, cursor);
    const links = nearby.flatMap((p) => p.links);
    if (!marker && !nearby.length) return;
    if (marker && /^(therefore|thus|conclusion|claim)$/i.test(marker)) {
      const all = [...support, ...links];
      out.push({
        pos: pos + 1,
        title,
        kind: marker,
        links: all,
        attention: !all.length || all.some((l) => l.attention),
        summary: "Earlier marked statements and cited passages under this heading.",
      });
      support = [];
    } else {
      support.push({ name: title, status: marker || "Cited passage", attention: nearby.some((p) => p.attention), pos: pos + 1 }, ...links);
    }
  });
  return out;
}
