import type { CaptionRequest, FigureRequest } from "../../shared/authoring";
import type { FigureLanguage } from "../../shared/figures";

/** The document's own text must not be able to close its delimiter. */
const enclose = (s: string) => s.replace(/<(\/?)\s*(passage|nearby|content|attempt|existing)\b/gi, "‹$1$2");
const block = (tag: string, text: string) => (text.trim() ? `<${tag}>\n${enclose(text.trim())}\n</${tag}>` : "");

/** What the author asked for before, so that a change keeps to it. `changing`: the figure being changed already shows it. */
export function earlierRequests(earlier: string[] | undefined, changing: boolean): string {
  if (!earlier?.length) return "";
  const list = earlier.map((e) => `- ${enclose(e.replace(/\s+/g, " ").trim())}`).join("\n");
  return changing
    ? `What the author asked for earlier, oldest first. The figure already has these changes, so don't make them again, but whatever you add or change must keep to them. Where two disagree, the later one counts, and the new request counts over all of them:\n${list}`
    : `What the author has asked for in this figure, oldest first. Keep to all of it. Where two disagree, the later one counts:\n${list}`;
}

/** How to write each kind of figure source. */
const GUIDE: Record<Exclude<FigureLanguage, "chart">, { name: string; how: string }> = {
  mermaid: {
    name: "Mermaid",
    how: `Choose the type that suits it:
- flowchart TD or flowchart LR: processes, decisions, components and how they connect
- sequenceDiagram: messages between parties, in order
- stateDiagram-v2: states and what moves between them
- classDiagram or erDiagram: types or data and their relations
- gantt or timeline: things over time

Rules:
- Show only what the text or the author says. Don't invent steps, components or numbers.
- Keep it readable on a page: usually 4 to 12 nodes, labels of a few words, the document's own terms.
- Start with the diagram type on the first line. One statement per line.
- In a flowchart, give nodes short plain ids and put the label in curly quotes: api[“API gateway”]. Use curly quotes wherever Mermaid needs double quotes, and none inside a label. Never use "end" as an id.
- One idea per diagram. Label an arrow with a short verb wherever what it means isn't obvious.
- Give every step a way in and a way out. Label each branch of a decision, and each loop, with its condition.
- Never use pie, xychart, quadrantChart, radar, sankey or treemap: numbers belong in a chart.
- No click handlers, HTML or %%{init}%% lines. Keep a "%% colors:" line if there is one.
- No colors or styles, unless the author asks for some part to stand out. In a flowchart, do that with these two lines at the end, and in "linkStyle" lines for arrows:
classDef highlight fill:#ffe1d6,stroke:#c4401a,stroke-width:2px,color:#1e1d1b
class nodeId,otherId highlight
In a sequence diagram, put "rect rgba(232, 116, 59, 0.2)" before the messages and "end" after them.`,
  },
  illustration: {
    name: "SVG",
    how: `Draw a simple, flat schematic: plain shapes, clean lines and a few labels, as in a textbook.

Rules:
- One <svg> element with xmlns="http://www.w3.org/2000/svg" and viewBox="0 0 640 H", where H suits the drawing (200 to 480). No width or height.
- Use only rect, circle, ellipse, line, polyline, polygon, path, text, tspan, g, defs, marker and title. No scripts, images, links, animation, <style> or foreignObject.
- Draw on white. Lines #1e1d1b or #55524b, 1.5 to 2 thick. At most three soft fills, each with one meaning, such as #dbe7f6, #fde3d3 and #d8efe3.
- Text in font-family="Helvetica, Arial, sans-serif", size 14 or more, in #1e1d1b. A letter is about 0.6 of its size wide: check that each label fits its shape and stays 10 inside the edges.
- Keep labels off lines and off each other. Point to a part with a thin line when its label doesn't fit inside.
- At most about 40 elements. Work out the positions before you write, and line things up.
- Show only what the text or the author says. Give no measurements or numbers the text doesn't. Never draw a chart of data.
- Nothing sexual or gory.
- One element to a line.`,
  },
};

export function figurePrompt(r: FigureRequest): string {
  if (r.language === "chart") throw new Error("Charts are drawn from data.");
  const guide = GUIDE[r.language];
  return [
    r.existing ? `Change a figure in the document. It's written in ${guide.name}.` : `Draw a figure for the document, in ${guide.name}.`,
    r.existing ? `The figure now${r.existing.caption ? `, captioned “${enclose(r.existing.caption)}”` : ""}:\n${block("existing", r.existing.source)}\nKeep everything the author didn't ask to change.` : "",
    earlierRequests(r.earlier, !!r.existing),
    r.description.trim() ? `What the author wants${r.earlier?.length ? " now" : ""}: ${r.description.trim()}` : "",
    r.approach ? `Make this design different from others drawn for the same request${r.earlier?.length ? ", as far as those requests allow" : ""}: ${r.approach}` : "",
    r.selection.trim() ? `The passage to draw:\n${block("passage", r.selection)}` : "",
    r.nearby.trim() ? `The text around it, for context and terms:\n${block("nearby", r.nearby)}` : "",
    guide.how,
    `"source" is the ${guide.name} source only, complete, with real line breaks and no code fence. "caption" says what the figure shows, in under 12 words.`,
    r.failed ? `Your last attempt couldn't be drawn:\n${block("attempt", r.failed.source)}\nThe error: ${r.failed.error}\nCorrect that, and check the rest for the same mistake.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const NOUN: Record<CaptionRequest["kind"], string> = { figure: "picture", table: "table", diagram: "diagram", listing: "code listing" };

export function captionPrompt(r: CaptionRequest): string {
  const noun = NOUN[r.kind];
  const alt = r.want === "alt";
  return [
    alt ? `Write alt text for a ${noun} in the document, for readers who can't see it.` : `Write a caption for a ${noun} in the document.`,
    r.name ? `Its file name: ${enclose(r.name)}` : "",
    r.current.trim() ? `What it has now: ${enclose(r.current.trim())}` : "",
    r.content.trim() ? `The ${noun}:\n${block("content", r.content)}` : `You can't see the ${noun}. Work only from the text and the file name, and don't describe details they don't give.`,
    `The text around it:\n${block("nearby", r.nearby) || "(none)"}`,
    alt
      ? `One or two plain sentences, under 40 words, saying what it shows and what matters in it. Don't start with "Image of" or repeat the caption.`
      : `One phrase or sentence, under 20 words, that says what it shows so that it makes sense without the text. No number ("Figure 1") and no full stop if it's a phrase. Use the document's own terms.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
