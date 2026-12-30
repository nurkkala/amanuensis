// Small arithmetic grammar. Variables and units are data, never executable code.
import { parse } from "yaml";
import { frontMatterFence } from "./frontmatter.js";

export const placeholder = /(?<!\\)\{\{([a-zA-Z_]\w*)(?::(\d+))?(\|number)?\}\}/g;

type Dimensions = Map<string, number>;
interface Quantity {
  n: number;
  dimensions: Dimensions;
}
const units = new Map<string, [number, string]>([
  ["s", [1, "s"]],
  ["ms", [0.001, "s"]],
  ["us", [1e-6, "s"]],
  ["µs", [1e-6, "s"]],
  ["ns", [1e-9, "s"]],
  ["min", [60, "s"]],
  ["h", [3600, "s"]],
  ["m", [1, "m"]],
  ["mm", [0.001, "m"]],
  ["cm", [0.01, "m"]],
  ["km", [1000, "m"]],
  ["kg", [1, "kg"]],
  ["g", [0.001, "kg"]],
  ["V", [1, "V"]],
  ["mV", [0.001, "V"]],
  ["A", [1, "A"]],
  ["mA", [0.001, "A"]],
  ["B", [1, "B"]],
  ["KiB", [1024, "B"]],
  ["MiB", [1048576, "B"]],
  ["W", [1, "W"]],
  ["kW", [1000, "W"]],
  ["Hz", [1, "Hz"]],
  ["kHz", [1000, "Hz"]],
  ["MHz", [1e6, "Hz"]],
  ["GHz", [1e9, "Hz"]],
  ["%", [0.01, ""]],
]);
const dimension = (d: Dimensions) =>
  [...d]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([u, p]) => u + (p === 1 ? "" : "^" + p))
    .join(" ");
function combine(a: Quantity, op: string, b: Quantity): Quantity {
  const dimensions = new Map(a.dimensions);
  let n: number;
  if (op === "+" || op === "-") {
    if (dimension(dimensions) !== dimension(b.dimensions)) throw Error("Addition and subtraction require matching dimensions.");
    n = op === "+" ? a.n + b.n : a.n - b.n;
  } else {
    if (op === "/" && b.n === 0) throw Error("Division by zero.");
    n = op === "*" ? a.n * b.n : a.n / b.n;
    for (const [unit, p] of b.dimensions) {
      const power = (dimensions.get(unit) ?? 0) + (op === "*" ? p : -p);
      if (Math.abs(power) > 100) throw Error("Unit exponent too large.");
      if (power) dimensions.set(unit, power);
      else dimensions.delete(unit);
    }
  }
  if (!Number.isFinite(n)) throw Error("Number out of range.");
  return { n, dimensions };
}

const identifier = /^[A-Za-z_][A-Za-z_0-9]*$/;
export function quantities(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("Variables must be a YAML mapping.");
  const formulas = new Map(Object.entries(input));
  if (formulas.size > 200) throw Error("Use at most 200 variables.");
  const dependencies = new Map<string, Set<string>>();
  const values = new Map<string, Quantity>(),
    visiting = new Set<string>();
  function value(name: string): Quantity {
    const cached = values.get(name);
    if (cached) return cached;
    if (visiting.has(name)) throw Error("Circular definition involving " + name);
    if (!identifier.test(name) || !formulas.has(name)) throw Error("Unknown or invalid variable " + name);
    visiting.add(name);
    const inputs = new Set<string>();
    dependencies.set(name, inputs);
    const raw = formulas.get(name);
    if (typeof raw !== "string" && typeof raw !== "number") throw Error("Expected a formula for " + name);
    const expression = String(raw).trim();
    if (expression.length > 500 || visiting.size > 40) throw Error("Formula too complex.");
    const tokens = expression.match(/(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?|[\wµ]+|\S/g) ?? [];
    let i = 0;
    function atom(): Quantity {
      const t = tokens[i++];
      if (t === "(") {
        const x = sum();
        if (tokens[i++] !== ")") throw Error("Missing ) in " + name);
        return x;
      }
      if (t === "-" || t === "+") {
        const x = atom();
        return { ...x, n: t === "-" ? -x.n : x.n };
      }
      if (t && identifier.test(t)) {
        inputs.add(t);
        return value(t);
      }
      if (!t || !Number.isFinite(Number(t))) throw Error("Invalid formula for " + name);
      const unit = units.get(tokens[i]);
      if (unit) i++;
      const [factor, u] = unit ?? [1, ""];
      const n = Number(t) * factor;
      if (!Number.isFinite(n)) throw Error("Number out of range.");
      return { n, dimensions: new Map(u ? [[u, 1]] : []) };
    }
    function product() {
      let x = atom();
      while (tokens[i] === "*" || tokens[i] === "/") x = combine(x, tokens[i++], atom());
      return x;
    }
    function sum() {
      let x = product();
      while (tokens[i] === "+" || tokens[i] === "-") x = combine(x, tokens[i++], product());
      return x;
    }
    const result = sum();
    if (i !== tokens.length) throw Error("Unexpected token " + tokens[i] + " in " + name);
    visiting.delete(name);
    values.set(name, result);
    return result;
  }
  for (const key of formulas.keys()) value(key);
  function format(key: string, precision = 3, numeric = false) {
    const q = value(key);
    if (!Number.isInteger(precision) || precision < 1 || precision > 15) throw Error("Use 1–15 significant digits.");
    return [String(Number(q.n.toPrecision(precision))), numeric ? "" : dimension(q.dimensions)].filter(Boolean).join(" ");
  }
  function expand(text: string) {
    return text.replace(placeholder, (_, key, digits, number) => format(key, digits ? Number(digits) : 3, !!number));
  }
  return { expand, format, dependencies, keys: [...formulas.keys()] };
}

export function variablesOf(markdown: string): unknown {
  const m = frontMatterFence(markdown);
  if (!m || !/^variables:/m.test(m[2] ?? "")) return undefined;
  return parse(m[2])?.variables;
}
export function computeDocument(markdown: string, onUse?: (key: string, section: string, line: string) => void) {
  const input = variablesOf(markdown);
  if (input === undefined) return markdown;
  const { expand: resolve } = quantities(input);
  let section = "Opening", currentLine = "";
  const expand = (part: string) => {
    if (onUse) for (const match of part.matchAll(placeholder)) onUse(match[1], section, currentLine);
    return resolve(part);
  };
  const front = frontMatterFence(markdown)![0];
  let fence = "",
    drawing = false;
  return (
    front +
    markdown
      .slice(front.length)
      .split("\n")
      .map((line) => {
        currentLine = line;
        if (onUse && !fence && /^#{1,6} /.test(line)) section = line.replace(/^#+ /, "").replace(/\s*\{[^{}]*\}$/, "");
        const mark = line.match(/^ {0,3}(`{3,}|~{3,})(.*)/);
        if (fence) {
          if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) {
            fence = "";
            return line;
          }
          return drawing ? expand(line) : line;
        }
        if (mark) {
          fence = mark[1];
          drawing = /^\s*(?:\{\s*\.)?(?:chart|mermaid|illustration|svg)\b/.test(mark[2]);
          return line;
        }
        if (/^ {4}|^\t/.test(line)) return line;
        return line
          .split(/(`+[^`]*`+)/g)
          .map((part, i) => (i % 2 ? part : expand(part)))
          .join("");
      })
      .join("\n")
  );
}
