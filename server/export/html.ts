// Finishing Pandoc's HTML: equations set with KaTeX, fonts and styles inside the file, nothing
// loaded from anywhere else.
import katex from "katex";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { ExportLook, ExportOptions, ExportWarning } from "../../shared/export.js";
import { ASSETS } from "./library.js";

const require = createRequire(import.meta.url);
const packageDir = (name: string) => path.dirname(require.resolve(`${name}/package.json`));

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const encode = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Pandoc (with --katex) leaves equations as <span class="math …">TeX</span>. */
export function setMath(html: string): { html: string; warnings: ExportWarning[]; count: number } {
  const warnings: ExportWarning[] = [];
  let count = 0;
  const out = html.replace(/<span\s+class="math (inline|display)">([^<]*)<\/span>/g, (_, kind: string, source: string) => {
    count++;
    const tex = decode(source).replace(/^\\[([]|\\[\])]$/g, "").trim();
    try {
      return katex.renderToString(tex, { displayMode: kind === "display", throwOnError: true, strict: "ignore", trust: false, output: "htmlAndMathml" });
    } catch (err) {
      const why = (err as Error).message.replace(/^KaTeX parse error:\s*/, "").replace(/\s+at (position|end)[\s\S]*$/, "");
      warnings.push({ kind: "math", message: "An equation couldn't be typeset, so its TeX source is shown instead.", detail: `${tex.slice(0, 200)} (${why})` });
      return `<code>${encode(tex)}</code>`;
    }
  });
  return { html: out, warnings, count };
}

const dataUri = (file: string) => `data:font/woff2;base64,${readFileSync(file).toString("base64")}`;

const FACES = {
  serif: [
    ["Newsreader Variable", "newsreader", "newsreader-latin-opsz-normal", "normal", "200 800"],
    ["Newsreader Variable", "newsreader", "newsreader-latin-opsz-italic", "italic", "200 800"],
    ["Newsreader Variable", "newsreader", "newsreader-latin-ext-opsz-normal", "normal", "200 800"],
  ],
  sans: [
    ["Inter Variable", "inter", "inter-latin-wght-normal", "normal", "100 900"],
    ["Inter Variable", "inter", "inter-latin-wght-italic", "italic", "100 900"],
    ["Inter Variable", "inter", "inter-latin-ext-wght-normal", "normal", "100 900"],
  ],
  code: [["JetBrains Mono Variable", "jetbrains-mono", "jetbrains-mono-latin-wght-normal", "normal", "100 800"]],
} as const;

const LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const LATIN_EXT = "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF";

/** Only the faces a document uses, since each adds to the size of the file. */
function fonts(look: ExportLook, html: string): string {
  const ext = /[\u0100-\u02ff\u1e00-\u1eff]/.test(html);
  const wanted = [...(look === "clean" ? FACES.serif : []), ...(look === "manuscript" ? [] : FACES.sans), ...(/<code|class="kbd"/.test(html) ? FACES.code : [])];
  return wanted
    .filter(([, , file]) => ext || !file.includes("latin-ext"))
    .map(([family, pkg, file, style, weight]) => `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};src:url(${dataUri(path.join(packageDir(`@fontsource-variable/${pkg}`), "files", `${file}.woff2`))}) format("woff2");unicode-range:${file.includes("latin-ext") ? LATIN_EXT : LATIN}}`)
    .join("\n");
}

function katexCss(html: string): string {
  const dir = path.join(packageDir("katex"), "dist");
  const css = readFileSync(path.join(dir, "katex.min.css"), "utf8");
  // KaTeX has a face for each script and weight. Embed those this document can need.
  const always = /KaTeX_(Main-Regular|Math-Italic|AMS-Regular|Size[1-4]-Regular)/;
  const byClass: [RegExp, RegExp][] = [
    [/mathbf|textbf|boldsymbol/, /KaTeX_(Main-Bold|Math-BoldItalic)/],
    [/mathit|textit/, /KaTeX_Main-Italic/],
    [/mathcal/, /KaTeX_Caligraphic/],
    [/mathfrak|textfrak/, /KaTeX_Fraktur/],
    [/mathscr|textscr/, /KaTeX_Script/],
    [/mathsf|textsf/, /KaTeX_SansSerif/],
    [/mathtt|texttt/, /KaTeX_Typewriter/],
  ];
  return css.replace(/@font-face\{[^}]*\}/g, (face) => {
    const file = face.match(/fonts\/(KaTeX_[\w-]+)\.woff2/)?.[1];
    if (!file) return "";
    if (!always.test(file) && !byClass.some(([cls, f]) => f.test(file) && cls.test(html))) return "";
    return face.replace(/src:[^;}]*/, `src:url(${dataUri(path.join(dir, "fonts", `${file}.woff2`))}) format("woff2")`);
  });
}

export function pageCss(options: Pick<ExportOptions, "look" | "paper">): string {
  const size = options.paper === "a4" ? "A4" : "letter";
  const margin = options.look === "handout" ? "0.85in 0.9in 0.95in" : "1in";
  const face = options.look === "manuscript" ? '"STIX Two Text", "Times New Roman", Times, serif' : '"Inter Variable", "Helvetica Neue", Arial, sans-serif';
  return `@page { size: ${size}; margin: ${margin}; @bottom-center { content: counter(page); font: 8.5pt ${face}; color: #5b5b60; } }`;
}

export function finishHtml(source: string, options: Pick<ExportOptions, "look" | "paper">, pdf: boolean): { html: string; warnings: ExportWarning[] } {
  const math = setMath(source);
  const css = [fonts(options.look, math.html), math.count ? katexCss(math.html) : "", readFileSync(path.join(ASSETS, "export.css"), "utf8"), pageCss(options)].join("\n");
  // Functions, so that a “$&” in the styles isn't taken as a pattern.
  const html = math.html.replace("AM-CLASSES", () => `look-${options.look}${pdf ? " pdf" : ""}`).replace("/*AM-STYLES*/", () => css);
  return { html, warnings: math.warnings };
}
