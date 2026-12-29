import type { ChartRequest, DocBlock } from "../../shared/studio.js";
import { earlierRequests } from "./authoring.js";

const enclose = (s: string) => s.replace(/<(\/?)\s*(document|nearby|current|attempt|columns)\b/gi, "‹$1$2");
const block = (tag: string, text: string) => (text.trim() ? `<${tag}>\n${enclose(text.trim())}\n</${tag}>` : "");
const say = (parts: string[]) => parts.filter(Boolean).join("\n\n");

export function suggestPrompt(blocks: DocBlock[]): string {
  const tag: Record<DocBlock["kind"], string> = { heading: "heading", text: "text", table: "table", "number-table": "table with numbers", figure: "figure already here", other: "other" };
  return say([
    "Read the document and propose figures that would help its readers. Each block has a number.",
    block("document", blocks.map((b) => `[${b.n}] (${tag[b.kind]}) ${b.text}`).join("\n\n")),
    `Kinds of figure:
- diagram: how parts connect, steps in order, messages between parties, states, a hierarchy
- chart: numbers compared. Only for a block marked "table with numbers", and "block" must be that table
- illustration: a simple schematic drawing of a physical arrangement or a shape`,
    `Rules:
- Propose at most 4, the most useful first. Propose fewer, or none, when the text doesn't need them.
- A figure earns its place when it makes one idea plain that the words make slowly: a flow, a structure, a comparison. Never propose one as decoration.
- "block" is the number of the block the figure is drawn from. It goes right after it.
- Don't propose what a figure already here shows.
- "shows" names the actual things in the text, in its own terms.`,
  ]);
}

export function chartPrompt(r: ChartRequest): string {
  const columns = r.columns.map((c) => `- "${c.name}": ${c.kind}${c.empty ? `, ${c.empty} empty` : ""}; such as ${c.examples.map((e) => `"${e}"`).join(", ") || "(nothing)"}`).join("\n");
  return say([
    r.current ? "Change the design of a chart in the document." : "Design a chart for the document.",
    "You choose the design only. The app fills in every value from the author's table, so there is nowhere to put data.",
    `The table has ${r.rows} rows and these columns:\n${block("columns", columns)}`,
    r.current ? `The design now:\n${block("current", JSON.stringify(r.current))}\nKeep everything the author didn't ask to change.` : "",
    earlierRequests(r.earlier, !!r.current),
    r.description.trim() ? `What the author wants${r.earlier?.length ? " now" : ""}: ${r.description.trim()}` : "",
    r.approach ? `Make this design different from the others${r.earlier?.length ? ", as far as those requests allow" : ""}: ${r.approach}` : "",
    r.nearby.trim() ? `The text around it, for terms:\n${block("nearby", r.nearby)}` : "",
    `Choosing a type:
- bar: amounts for separate things. Use "horizontal" when their names are long
- line: change along something continuous, such as time or size
- scatter: how two columns of numbers relate
- area with "stacked", or bar with "stacked": parts that add up to a whole
- histogram: how one column of numbers is spread. Put that column in "y"

Rules:
- Use column names exactly as they are written above.
- Put columns in one chart only if they have the same unit.
- When a column holds the error, deviation or uncertainty of another, name it in "error" and not in "y".
- Use a log scale when the author asks, or when values differ by a factor of 1000 or more. "A log scale" means yScale. Set xScale to log too only when x is numbers spread as widely.
- Set "values" only for a single series with few points, or when the author asks.
- Highlight something only if the author asks, or if the text is about it.
- Put no numbers in the titles or the caption unless they are in the table or the text.
- If the author asks for something these settings can't do, say so in "note". Otherwise leave it empty.`,
    r.failed ? `Your last design couldn't be drawn:\n${block("attempt", r.failed.design)}\nThe error: ${r.failed.error}\nCorrect that.` : "",
  ]);
}
