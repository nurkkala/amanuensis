// Front matter that keeps what Amanuensis doesn't use. Only the lines of a field that
// actually changed are rewritten: other keys, their order, comments and quoting stay.
import { isMap, isScalar, isSeq, parseDocument, stringify, type Node, type Pair, type YAMLSeq } from "yaml";

/** The front matter as it was read. Travels with the metadata, untouched by the app. */
export interface FrontMatterSource {
  /** The YAML between the `---` lines, or null if the file had none. */
  yaml: string | null;
  /** The opening and closing lines, as written. */
  open: string;
  close: string;
  /** Set if the YAML couldn't be read; it is then saved exactly as it was. */
  error?: string;
  crlf?: boolean;
  bom?: boolean;
}

const FENCED = /^(---[ \t]*\n)([\s\S]*?\n)??((?:---|\.\.\.)[ \t]*(?:\n|$))/;

export function readFrontMatter(file: string): { source: FrontMatterSource; data: Record<string, unknown>; body: string } {
  const bom = file.startsWith("\ufeff");
  let text = bom ? file.slice(1) : file;
  // Mixed line endings are left alone; a file that is CRLF throughout is saved so again.
  const crlf = /\r\n/.test(text) && !/(^|[^\r])\n/.test(text);
  if (crlf) text = text.replace(/\r\n/g, "\n");
  const source: FrontMatterSource = { yaml: null, open: "---\n", close: "---\n", ...(crlf ? { crlf } : {}), ...(bom ? { bom } : {}) };
  const m = FENCED.exec(text);
  // A `---` with a blank line after it is a horizontal rule, not front matter.
  if (!m || /^[ \t]*\n/.test(m[2] ?? "")) return { source, data: {}, body: text };
  Object.assign(source, { yaml: m[2] ?? "", open: m[1], close: m[3] });
  const body = text.slice(m[0].length);
  try {
    const doc = parseDocument(source.yaml!);
    if (doc.errors.length) throw doc.errors[0];
    const data = doc.toJS() ?? {};
    if (typeof data !== "object" || Array.isArray(data)) throw new Error("it isn't a list of fields");
    return { source, data, body };
  } catch (err) {
    source.error = (err as Error).message.split("\n")[0].replace(/:$/, "");
    return { source, data: {}, body };
  }
}

/** Put the file back together. `fields` are the ones to set; undefined removes one. */
export function writeFrontMatter(source: FrontMatterSource, fields: Map<string, unknown>, body: string): string {
  let yaml = source.yaml;
  if (fields.size && !source.error) yaml = editYaml(yaml ?? "", fields);
  let out: string;
  if (yaml === null) out = body;
  else {
    // A file that had no front matter gets a blank line after its new one.
    const gap = source.yaml === null && body && !body.startsWith("\n") ? "\n" : "";
    out = `${source.open}${yaml}${source.close.endsWith("\n") || !body ? source.close : `${source.close}\n`}${gap}${body}`;
  }
  if (source.crlf) out = out.replace(/\n/g, "\r\n");
  return source.bom ? `\ufeff${out}` : out;
}

type Json = Record<string, unknown>;

const lineStart = (s: string, at: number) => s.lastIndexOf("\n", at - 1) + 1;
const yamlText = (value: unknown) => stringify(value, { lineWidth: 0 });

/** The stretch of `yaml` belonging to a top-level field: its lines, without comments after it. */
function fieldRange(yaml: string, pair: Pair<Node, Node | null>): { from: number; to: number } | null {
  const from = pair.key.range?.[0];
  if (from === undefined || lineStart(yaml, from) !== from) return null;
  let to = pair.value?.range?.[1] ?? pair.key.range![1];
  // To the end of the line, comment included.
  const nl = yaml.indexOf("\n", Math.max(from, yaml[to - 1] === "\n" ? to - 1 : to));
  to = nl < 0 ? yaml.length : nl + 1;
  return { from, to };
}

function editYaml(yaml: string, fields: Map<string, unknown>): string {
  let out = yaml;
  for (const [key, value] of fields) {
    const doc = parseDocument(out);
    const map = doc.contents;
    const pair = isMap(map) && !map.flow ? (map.items.find((p) => isScalar(p.key) && String(p.key.value) === key) as Pair<Node, Node | null> | undefined) : undefined;
    const range = pair ? fieldRange(out, pair) : null;
    if ((map && (!isMap(map) || map.flow)) || (pair && !range)) {
      // An unusual layout ({a: 1}, say): let the YAML library rewrite it.
      if (value === undefined) doc.delete(key);
      else doc.set(key, value);
      out = doc.toString({ lineWidth: 0 });
      continue;
    }
    if (!pair || !range) {
      if (value === undefined) continue;
      if (out && !out.endsWith("\n")) out += "\n";
      out += yamlText({ [key]: value });
      continue;
    }
    let text = value === undefined ? "" : null;
    if (text === null && Array.isArray(value) && isSeq(pair.value)) text = editList(out, pair as Pair<Node, YAMLSeq>, range, value);
    out = out.slice(0, range.from) + (text ?? yamlText({ [key]: value })) + out.slice(range.to);
  }
  return out;
}

/** JSON with keys in a fixed order, to compare values. */
export const canonical = (v: unknown): string =>
  JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? "";

/** Rewrite a list, leaving entries that haven't changed as they were written. */
function editList(yaml: string, pair: Pair<Node, YAMLSeq>, range: { from: number; to: number }, value: unknown[]): string | null {
  const seq = pair.value!;
  if (seq.flow || !seq.items.length || !value.length) return null;
  const starts = (seq.items as Node[]).map((n) => (n?.range ? lineStart(yaml, n.range[0]) : -1));
  const dash = /^([ ]*)-/.exec(yaml.slice(starts[0]));
  if (!dash || starts.some((s, i) => s < 0 || (i > 0 && s <= starts[i - 1]) || !/^ *-/.test(yaml.slice(s)))) return null;
  const old = starts.map((s, i) => ({ text: yaml.slice(s, starts[i + 1] ?? range.to), data: (seq.items[i] as Node).toJS(parseDocument(yaml)) as unknown }));
  const used = new Set<number>();
  const items = value.map((v) => {
    const free = (test: (o: unknown) => boolean) => {
      const i = old.findIndex((o, k) => !used.has(k) && test(o.data));
      if (i >= 0) used.add(i);
      return i >= 0 ? old[i] : null;
    };
    const same = free((o) => canonical(o) === canonical(v));
    if (same) return same.text.endsWith("\n") ? same.text : `${same.text}\n`;
    // An edited entry: change only its fields that differ.
    const id = (x: unknown) => (x as Json | null)?.id;
    const was = id(v) === undefined ? null : free((o) => String(id(o)) === String(id(v)));
    if (was && /^ *- [^\s#]/.test(was.text)) {
      const pad = dash[1].length + 2;
      const lines = was.text.split("\n").map((l, k) => (k && !l.startsWith(" ".repeat(pad)) ? l.trimStart() : l.slice(pad)));
      const [a, b] = [was.data as Json, v as Json];
      const changed = new Map<string, unknown>();
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (canonical(a[k]) !== canonical(b[k])) changed.set(k, b[k]);
      const text = editYaml(lines.join("\n"), changed).replace(/^(?=.)/gm, " ".repeat(pad));
      return `${dash[1]}- ${text.slice(pad)}`;
    }
    return yamlText([v]).replace(/^(?=.)/gm, dash[1]);
  });
  return yaml.slice(range.from, starts[0]) + items.join("");
}
