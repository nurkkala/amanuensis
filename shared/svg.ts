// SVG from diagrams or the document's images is untrusted: keep only drawing, never scripts,
// event handlers, links or anything that would load something else.

const ELEMENTS = new Set(
  ("svg g defs symbol use title desc path rect circle ellipse line polyline polygon text tspan textPath " +
    "marker linearGradient radialGradient stop pattern clipPath mask filter style switch image " +
    "feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDropShadow feDistantLight " +
    "feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence " +
    // Mermaid puts labels in <foreignObject> as simple HTML.
    "foreignObject div span p br b i strong em code sub sup ul ol li").split(" "),
);
/** Unknown elements are unwrapped (their children stay), except these, which go with everything in them. */
const DROP_WHOLE = new Set(["script", "iframe", "object", "embed", "audio", "video", "animate", "animatemotion", "animatetransform", "set", "handler", "metadata"]);
const SAFE_DATA_IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

const decode = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);?/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d) => safeChar(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, "\u00a0")
    .replace(/&amp;/g, "&");
const safeChar = (n: number) => (n === 9 || n === 10 || n === 13 || (n >= 32 && n < 0xd800) || (n > 0xdfff && n <= 0x10ffff && n !== 0xfffe && n !== 0xffff) ? String.fromCodePoint(n) : "");
const encode = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** CSS without imports, or url()s that lead out of the drawing. Null when it can't be made safe. */
function cleanCss(css: string): string | null {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/\\/.test(plain)) return null; // escapes can hide the words below
  const out = plain.replace(/@(import|font-face|namespace|charset)[^;{]*(;|\{[^}]*\})?/gi, "").replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi, "none");
  return /@import|expression\(|javascript:|image-set\(/i.test(out) ? null : out;
}

function cleanAttrs(tag: string, source: string): string {
  let out = "";
  for (const m of source.matchAll(/([^\s=/"'<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const name = m[1];
    const value = decode(m[2] ?? m[3] ?? "");
    if (!/^[A-Za-z_][\w:.-]*$/.test(name) || /^on/i.test(name)) continue;
    if (/(^|:)href$/i.test(name) || /^src$/i.test(name)) {
      const ok = /^#[\w:.-]+$/.test(value) || (tag === "image" && SAFE_DATA_IMAGE.test(value));
      if (!ok) continue;
    } else if (/^xmlns(:|$)/.test(name)) {
      if (!/^http:\/\/www\.w3\.org\/(2000\/svg|1999\/xlink|1999\/xhtml)$/.test(value)) continue;
    } else if (name.includes(":") && !/^xml:(space|lang)$/.test(name)) {
      continue;
    } else {
      const css = /url\(|style/i.test(name + value) ? cleanCss(value) : value;
      if (css === null || /javascript:/i.test(value)) continue;
      out += ` ${name}="${encode(css)}"`;
      continue;
    }
    out += ` ${name}="${encode(value)}"`;
  }
  return out;
}

/** A safe copy of the drawing, or null when there's no SVG in it. */
export function sanitiseSvg(source: string): string | null {
  const start = source.search(/<svg[\s>]/i);
  if (start < 0 || source.length > 10_000_000) return null;
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</g;
  token.lastIndex = start;
  const open: string[] = [];
  let out = "";
  let dropping = "";
  let depth = 0;
  for (let m = token.exec(source); m; m = token.exec(source)) {
    const [all, cdata, slash, rawName, rest] = m;
    if (rawName) {
      const lower = rawName.toLowerCase();
      const selfClosing = /\/\s*$/.test(rest) || lower === "br";
      if (dropping) {
        if (lower === dropping) depth += slash ? -1 : selfClosing ? 0 : 1;
        if (depth === 0) dropping = "";
        continue;
      }
      if (DROP_WHOLE.has(lower)) {
        if (!slash && !selfClosing) {
          dropping = lower;
          depth = 1;
        }
        continue;
      }
      if (!ELEMENTS.has(rawName)) continue;
      if (slash) {
        if (lower === "br" || !open.includes(rawName)) continue;
        while (open.length) {
          const name = open.pop()!;
          out += `</${name}>`;
          if (name === rawName) break;
        }
        if (!open.length) break; // the end of the drawing
        continue;
      }
      let attrs = cleanAttrs(rawName, rest);
      if (!open.length && !/ xmlns="/.test(attrs)) attrs += ' xmlns="http://www.w3.org/2000/svg"';
      if (/ xlink:href=/.test(attrs) && !/xmlns:xlink/.test(attrs + out)) attrs += ' xmlns:xlink="http://www.w3.org/1999/xlink"';
      out += `<${rawName}${attrs}${selfClosing ? "/>" : ">"}`;
      if (!selfClosing) open.push(rawName);
    } else if (!dropping) {
      const text = cdata ?? (all.startsWith("<!") || all.startsWith("<?") ? "" : all);
      const plain = cdata === undefined ? decode(text) : text;
      out += encode(open.at(-1) === "style" ? (cleanCss(plain) ?? "") : plain);
    }
  }
  while (open.length) out += `</${open.pop()}>`;
  return out.startsWith("<svg") ? out : null;
}

/** The drawing's natural size in CSS pixels. */
export function svgSize(svg: string): { width: number; height: number } {
  const tag = svg.match(/<svg[^>]*>/)?.[0] ?? "";
  const px = (name: string) => {
    const m = tag.match(new RegExp(`\\s${name}="([\\d.]+)(px|pt|in|cm|mm)?"`));
    if (!m) return 0;
    return Number(m[1]) * ({ pt: 96 / 72, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 }[m[2] ?? ""] ?? 1);
  };
  const box = tag.match(/viewBox="\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/)?.slice(1).map(Number);
  let width = px("width");
  let height = px("height");
  if (box && box[0] > 0 && box[1] > 0) {
    if (!width && !height) [width, height] = box;
    else if (!width) width = (height * box[0]) / box[1];
    else if (!height) height = (width * box[1]) / box[0];
  }
  return { width: width || 600, height: height || 400 };
}
