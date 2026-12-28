import type { CaptionRequest, FigureRequest } from "../../shared/authoring";
import type { FigureLanguage } from "../../shared/figures";

/** The document's own text must not be able to close its delimiter. */
const enclose = (s: string) => s.replace(/<(\/?)\s*(passage|nearby|content|attempt|existing)\b/gi, "‹$1$2");
const block = (tag: string, text: string) => (text.trim() ? `<${tag}>\n${enclose(text.trim())}\n</${tag}>` : "");

/** How to write each kind of figure source. */
const GUIDE: Record<FigureLanguage, { name: string; how: string }> = {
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
- In a flowchart, give nodes short plain ids and put the label in double quotes: api["API gateway"]. Inside a label use no double quotes. Never use "end" as an id.
- No colours, styles, click handlers, HTML, comments or %%{init}%% lines.`,
  },
};

export function figurePrompt(r: FigureRequest): string {
  const guide = GUIDE[r.language];
  return [
    r.existing ? `Change a figure in the document. It's written in ${guide.name}.` : `Draw a figure for the document, in ${guide.name}.`,
    r.existing ? `The figure now${r.existing.caption ? `, captioned “${enclose(r.existing.caption)}”` : ""}:\n${block("existing", r.existing.source)}\nKeep everything the author didn't ask to change.` : "",
    r.description.trim() ? `What the author wants: ${r.description.trim()}` : "",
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
