import type { Node as PMNode } from "@tiptap/pm/model";
import { describePart, type Level } from "../../shared/curriculum";
import { sectionTone } from "../../shared/sectionRoles";
import { headingLabels } from "./numbering";
import { parseAttrs } from "./pandoc";

const normalize = (s: string) =>
  s.trim().replace(/\s+/g, " ").replace(/[‘’]/g, "'").replace(/[–—]/g, "-").toLowerCase();
export function headingCitations(doc: PMNode, parts: Level[] | null) {
  const locations = headingLabels(doc, parts).map(({ pos, write }) => {
    const heading = doc.nodeAt(pos)!;
    return {
      pos,
      title: heading.textContent,
      label: write,
      tone: sectionTone(parseAttrs(heading.attrs.pandocAttrs)),
    };
  });
  const names = new Map<string, (typeof locations)[number] | null>();
  for (const location of locations) {
    const name = normalize(location.title);
    if (name) names.set(name, names.has(name) ? null : location);
  }
  // Match whole titles, longest first. Keep ambiguous names in the pattern so
  // their shorter, unique prefixes don't become misleading destinations.
  const alternatives = [...names.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) =>
      name
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replaceAll("'", "['‘’]")
        .replaceAll("-", "[-–—]")
        .replaceAll(" ", "\\s+"),
    );
  const word = "[\\p{L}\\p{N}_]";
  const pattern = alternatives.length
    ? new RegExp("(?<!" + word + ")(?:" + alternatives.join("|") + ")(?!" + word + ")", "giu")
    : null;
  function matches(text: string) {
    const found = [];
    if (pattern)
      for (const match of text.matchAll(pattern)) {
        const key = normalize(match[0]);
        const location = names.get(key);
        if (!location) continue;
        const start = match.index;
        const before = text.slice(0, start);
        const quote = /["'“‘]$/.test(before);
        // Short, common headings such as "Results" often appear in ordinary prose.
        if (
          !key.includes(" ") &&
          !quote &&
          text.trim() !== match[0] &&
          !(text[start - 1] === "\0" && text[start + match[0].length] === "\0") &&
          !/\b(?:section|chapter|lesson|topic|unit|lab|heading)\s+$/i.test(before)
        )
          continue;
        found.push({ location, start: quote ? start - 1 : start });
      }
    return found;
  }
  return { locations, matches };
}
export type Citations = ReturnType<typeof headingCitations>;

// Decorate only the rendered answer. Never put UI labels in the saved message,
// proposed edits, source links, code examples or the next model request.
export function decorateCitations(root: HTMLElement, index: Citations, visit: (pos: number) => void) {
  // Match across inline emphasis, but never across blocks or skipped regions.
  let text = "";
  const runs: { node: Text; offset: number }[] = [];
  function scan(node: Node) {
    if (node instanceof Text) {
      runs.push({ node, offset: text.length });
      text += node.data;
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.matches("pre,code,a,button,textarea,select,svg,math,.katex")) {
      text += "\0";
      return;
    }
    const block = node.matches("p,div,li,td,th,h1,h2,h3,h4,h5,h6,br,blockquote");
    if (block) text += "\0";
    node.childNodes.forEach(scan);
    if (block) text += "\0";
  }
  root.childNodes.forEach(scan);
  // Inserting in reverse keeps the remaining text offsets valid.
  let i = runs.length - 1;
  for (const { location, start } of index.matches(text).reverse()) {
    while (i > 0 && runs[i].offset > start) i--;
    const { node, offset } = runs[i];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "heading-cite";
    button.dataset.sectionTone = location.tone;
    button.title = "Go to " + describePart(location.label) + " — " + location.title;
    button.setAttribute("aria-label", button.title);
    button.appendChild(document.createElement("span")).textContent = location.label;
    button.addEventListener("click", () => visit(location.pos));
    node.splitText(start - offset).before(button);
  }
}
