// The style guide as a file people can read, edit and share (YAML).
import { parse, stringify } from "yaml";
import { emptyGuide, MECHANICS, StyleGuideSchema, type MechanicKey, type StyleGuide } from "./checks.js";

const NAMES: Record<MechanicKey, string> = {
  spelling: "spelling",
  serialComma: "serial comma",
  headings: "headings",
  contractions: "contractions",
  person: "person",
  voice: "voice",
  unitSpace: "space before units",
  percent: "percent",
  units: "units",
};

const HEADER = `Amanuensis style guide. Edit it with any text editor, then import it in the style guide window.
Conventions you can set (leave out the ones you don't want):
${(Object.keys(NAMES) as MechanicKey[]).map((k) => `  ${NAMES[k]}: ${MECHANICS[k].filter(Boolean).join(", ")}`).join("\n")}`;

export function toFile(g: StyleGuide): string {
  const conventions = Object.fromEntries((Object.keys(NAMES) as MechanicKey[]).filter((k) => g.mechanics[k]).map((k) => [NAMES[k], g.mechanics[k]]));
  const body: Record<string, unknown> = {};
  if (Object.keys(conventions).length) body.conventions = conventions;
  if (g.terms.length) body.terms = g.terms.map((t) => ({ use: t.use, "instead of": t.not, ...(t.note ? { why: t.note } : {}) }));
  if (g.glossary.length) body.glossary = g.glossary.map((x) => ({ term: x.term, ...(x.expansion ? { "stands for": x.expansion } : {}), ...(x.definition ? { means: x.definition } : {}) }));
  if (g.rules.length) body.rules = g.rules.map((r) => (r.quiet ? { rule: r.text, silences: r.quiet } : r.text));
  return `${HEADER.split("\n").map((l) => `# ${l}`.trimEnd()).join("\n")}\n\n${Object.keys(body).length ? stringify(body, { lineWidth: 0 }) : ""}`;
}

const str = (v: unknown) => (typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v).trim() : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Read a style guide file. Entries that make no sense are left out; a file that isn't one throws. */
export function fromFile(text: string, newId: () => string): StyleGuide {
  let raw: unknown;
  try {
    raw = parse(text, { maxAliasCount: 10 });
  } catch {
    throw new Error("That file can't be read as a style guide: its layout (YAML) has a mistake in it.");
  }
  const o = obj(raw);
  if (!["conventions", "terms", "glossary", "rules"].some((k) => k in o)) throw new Error("That file isn't a style guide: it has no conventions, terms, glossary or rules.");
  const g = emptyGuide();
  const c = obj(o.conventions);
  for (const k of Object.keys(NAMES) as MechanicKey[]) {
    const v = str(c[NAMES[k]]).toLowerCase();
    if ((MECHANICS[k] as readonly string[]).includes(v)) (g.mechanics as Record<string, string>)[k] = v;
  }
  for (const t of list(o.terms)) {
    const use = str(obj(t).use).slice(0, 80);
    if (use) g.terms.push({ id: newId(), use, not: list(obj(t)["instead of"]).map((x) => str(x).slice(0, 80)).filter(Boolean).slice(0, 20), note: str(obj(t).why).slice(0, 300) });
  }
  for (const t of list(o.glossary)) {
    const term = str(obj(t).term).slice(0, 80);
    if (term) g.glossary.push({ id: newId(), term, expansion: str(obj(t)["stands for"]).slice(0, 160), definition: str(obj(t).means).slice(0, 600) });
  }
  for (const r of list(o.rules)) {
    const rule = (str(r) || str(obj(r).rule)).slice(0, 300);
    if (rule) g.rules.push({ id: newId(), text: rule, quiet: str(obj(r).silences).slice(0, 140) });
  }
  return StyleGuideSchema.parse({ ...g, terms: g.terms.slice(0, 500), glossary: g.glossary.slice(0, 500), rules: g.rules.slice(0, 100) });
}

const key = (s: string) => s.trim().toLowerCase();

/** Add `more` to `base`: `more` wins where both say something about the same thing. */
export function mergeGuides(base: StyleGuide, more: StyleGuide): StyleGuide {
  const mechanics = { ...base.mechanics };
  for (const [k, v] of Object.entries(more.mechanics)) if (v) (mechanics as Record<string, string>)[k] = v;
  const uses = new Set(more.terms.map((t) => key(t.use)));
  const terms = new Set(more.glossary.map((x) => key(x.term)));
  const rules = new Set(more.rules.map((r) => key(r.text)));
  return {
    mechanics,
    terms: [...base.terms.filter((t) => !uses.has(key(t.use))), ...more.terms],
    glossary: [...base.glossary.filter((x) => !terms.has(key(x.term))), ...more.glossary],
    rules: [...base.rules.filter((r) => !rules.has(key(r.text))), ...more.rules],
  };
}
