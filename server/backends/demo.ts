// A no-AI backend that returns plausible canned results, so the interface can be
// tried (and tested) without any model or credentials.
import { levelsBelow, levelWord, outcomesLevel } from "../../shared/curriculum.js";
import type { BackendConfig, StreamEvent } from "../../shared/schemas.js";
import type { Backend, JsonRequest, JsonResult, StreamRequest } from "./types.js";

const WORDY: [RegExp, string, string][] = [
  [/\bin order to\b/i, "to", "“In order to” can almost always be just “to”."],
  [/\butili[sz]e\b/i, "use", "“Use” says the same thing more plainly."],
  [/\bvery\b \w+/i, "", "Intensifiers like “very” weaken technical prose; prefer a precise word or a number."],
  [/\bit is important to note that\b/i, "", "This phrase delays the point; state it directly."],
  [/\bdue to the fact that\b/i, "because", "Shorter and clearer."],
  [/\ba number of\b/i, "several", "Vague quantity; give the number if you know it."],
];

function demoOutline(scope: string) {
  const below = levelsBelow(scope);
  const owner = outcomesLevel();
  const sections = below.map((kind, i) => ({
    level: Math.min(6, i + 1),
    kind: levelWord(kind),
    title: kind === "topic" ? "Key idea" : "First " + levelWord(kind),
    intent: "Introduce the idea with a worked example.",
  }));
  const index = scope === owner ? -1 : below.indexOf(owner);
  if (scope === owner || index >= 0) {
    const level = Math.min(6, index + 2);
    sections.splice(index + 1, 0, {
      level,
      kind: "none",
      title: "Learning outcomes",
      intent: "Say what learners will be able to do.",
    });
    sections.push({ level, kind: "formative", title: "Exit ticket", intent: "See whether the idea landed." });
    if (index >= 0)
      sections.push({ level: level - 1, kind: "summative", title: "Practical", intent: "Demonstrate the learning outcomes." });
  }
  if (!sections.length) sections.push({ level: 1, kind: "none", title: "Worked example", intent: "Demonstrate the idea." });
  return sections;
}

export class DemoBackend implements Backend {
  nativeWeb = true;
  constructor(public config: BackendConfig) {}

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    await new Promise((r) => setTimeout(r, 600));
    const passage = req.prompt.match(/<passage>\n([\s\S]*?)\n<\/passage>/)?.[1] ?? "";
    let data: unknown;
    switch (req.name) {
      case "investigation": {
        const {available,results}=JSON.parse(req.prompt);
        const tool=results.length<2 && available[0];
        data=tool?{tool,answer:""}:{tool:"answer",answer:"Demo · " + results[0].result.slice(0,250) + " Compare this finding with the passage before revising."};
        break;
      }
      case "claim_pairs":
        data = { pairs: [] };
        break;
      case "revision_plan": {
        const source=JSON.parse(req.prompt.split("<source>\n").at(-1)!.split("\n</source>")[0]);
        const blocks=Array.isArray(source)?source:source.sections;
        data={summary:"Demo · sample edits for preview only.",edits:blocks.slice(0,2).map((b:{index:number;text:string})=>({index:b.index,reason:"Demo · add a discussion prompt.",replacement:b.text.trimEnd()+"\n\nWhat evidence supports this idea?"}))};
        break;
      }
      case "teaching_resource":
        data={markdown:"**Demo** · Sample response only. Choose an AI backend to generate substantive content.\n\n"+req.prompt.split("\n")[0].slice(0,120)};
        break;
      case "review": {
        const suggestions = [];
        for (const [re, replacement, explanation] of WORDY) {
          const m = passage.match(re);
          if (m) suggestions.push({ kind: "concision", severity: "suggest", quote: m[0], replacement: replacement || (m[0].split(" ").slice(1).join(" ") ?? ""), explanation });
        }
        const claims = [];
        const numeric = passage.match(/[^.!?]*\d[^.!?]*[.!?]/);
        if (numeric) claims.push({ quote: numeric[0].trim(), claim: numeric[0].trim(), checkworthiness: "high" });
        data = { suggestions, claims };
        break;
      }
      case "fact_check":
        data = {
          verdict: "unverifiable",
          confidence: 0.3,
          summary: "Demo mode: no real research was done. Choose a real AI backend in Settings to check claims against the web.",
          correction: "",
          sources: [
            // Shows how a library source looks, when the document has one.
            ...(req.prompt.includes("<library>") ? [{ title: "", url: "library:L1", quote: req.prompt.match(/cite as:.*\n\n(.{10,120}?[.\n])/)?.[1] ?? "", stance: "supports" }] : []),
            { title: "Example source", url: "https://example.com/", quote: "", stance: "context" },
          ],
        };
        break;
      case "research":
        data = {
          summary: "Demo mode: these findings are placeholders.",
          findings: [
            {
              point: "Real findings appear here with a real backend",
              detail: "Each finding comes with sources and a sentence you can insert.",
              suggestedText: "Further evidence would go here.",
              sources: [{ title: "Example source", url: "https://example.com/", quote: "", stance: "supports" }],
            },
          ],
        };
        break;
      case "document_review":
        data = { overall: "Demo mode: no real review was done.", strengths: ["You are using Amanuensis."], issues: [] };
        break;
      case "queries":
        data = { queries: ["example query"] };
        break;
      case "citation_check": {
        const quote = req.prompt.match(/<source>\n([\s\S]*?)\n<\/source>/)?.[1].match(/[^.!?\n]{40,}[.!?]/)?.[0].trim() ?? "";
        data = { verdict: quote ? "partly" : "cant_tell", quote, explanation: "Demo mode: no real judgement was made. The quote is just the source's first sentence." };
        break;
      }
      case "check_extract": {
        // Every sentence with a number, so the comparison step has something to do.
        const part = req.prompt.match(/<part>\n([\s\S]*?)\n<\/part>/)?.[1] ?? "";
        const facts = (part.match(/[^.!?\n|]*\d[^.!?\n|]*[.!?]/g) ?? []).slice(0, 10).map((q) => ({ type: "quantity", about: q.replace(/[\d.,%]+/g, "").trim().split(/\s+/).slice(0, 6).join(" "), quote: q.trim() }));
        data = { facts, terms: [] };
        break;
      }
      case "check_compare": {
        const first = req.prompt.match(/Group 1\n\[(\d+)\].*\n\[(\d+)\]/);
        data = { conflicts: first ? [{ a: Number(first[1]), b: Number(first[2]), why: "Demo mode: an example, not a real finding." }] : [] };
        break;
      }
      case "check_confirm":
        data = { verdicts: [...req.prompt.matchAll(/^Pair (\d+)$/gm)].map((m) => ({ n: Number(m[1]), reasoning: "", contradiction: true, explanation: "Demo mode: this shows how a contradiction looks. No AI compared these passages." })) };
        break;
      case "check_follow":
        data = { verdicts: [] };
        break;
      case "check_terms":
        data = { groups: [] };
        break;
      case "style_learn": {
        const sample = req.prompt.match(/<sample>\n([\s\S]*?)\n<\/sample>/)?.[1] ?? "";
        const example = sample.split("\n").find((l) => l.length > 20 && !l.startsWith("#"))?.slice(0, 80) ?? "";
        data = { rules: example ? [{ rule: "Demo mode: a rule learned from the document would appear here.", example }] : [], terms: [], glossary: [] };
        break;
      }
      case "figure_suggest": {
        const blocks = [...req.prompt.matchAll(/^\[(\d+)\] \(([^)]+)\)/gm)].map((m) => ({ n: Number(m[1]), kind: m[2] }));
        const text = blocks.find((b) => b.kind === "text");
        const table = blocks.find((b) => b.kind === "table with numbers");
        data = {
          figures: [
            ...(text ? [{ block: text.n, kind: "diagram", shows: "Demo mode: the steps this paragraph describes", reason: "An example suggestion, not a real one." }] : []),
            ...(table ? [{ block: table.n, kind: "chart", shows: "Demo mode: the numbers in this table", reason: "A chart shows the pattern at a glance." }] : []),
          ],
        };
        break;
      }
      case "chart_design": {
        const columns = [...req.prompt.matchAll(/^- "(.*)": (number|date|text|empty)/gm)].map((m) => ({ name: m[1], kind: m[2] }));
        const x = columns.find((c) => c.kind !== "number") ?? columns[0];
        data = { type: /different/.test(req.prompt) || /\bline\b/i.test(req.prompt.match(/What the author wants: (.*)/)?.[1] ?? "") ? "line" : "bar", x: x?.name ?? "", y: columns.filter((c) => c.kind === "number" && c !== x).slice(0, 2).map((c) => c.name), group: "", error: [], stacked: false, horizontal: false, xScale: "linear", yScale: "linear", values: false, highlight: "", colors: [], xTitle: "", yTitle: "", caption: "Demo mode: an example chart", note: "" };
        break;
      }
      case "figure_draft":
        if (req.prompt.includes("in SVG")) {
          data = { source: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 200">\n<rect x="60" y="60" width="180" height="80" rx="8" fill="#dbe7f6" stroke="#1e1d1b" stroke-width="2"/>\n<text x="150" y="106" font-family="Helvetica, Arial, sans-serif" font-size="16" text-anchor="middle" fill="#1e1d1b">Demo part</text>\n<circle cx="460" cy="100" r="50" fill="#fde3d3" stroke="#1e1d1b" stroke-width="2"/>\n<line x1="240" y1="100" x2="410" y2="100" stroke="#55524b" stroke-width="2"/>\n</svg>', caption: "Demo mode: an example illustration" };
          break;
        }
        data = { source: 'flowchart LR\n  draft["Draft"] --> review{"Good enough?"}\n  review -->|"no"| draft\n  review -->|"yes"| done["Done"]', caption: "Demo mode: an example diagram" };
        break;
      case "caption":
        data = { text: "Demo mode: a caption written from the surrounding text would appear here" };
        break;
      case "outline_propose":
      case "outline_revise":
        data = {
          note: "Demo mode: an example outline.",
          sections: req.outlineLevel ? demoOutline(req.outlineLevel) : [{ level: 2, title: "Introduction", intent: "Say what this is for." }],
        };
        break;
      case "rewrite_elsewhere": {
        // The first later mention of a word the rewrite changed.
        const doc = req.prompt.match(/<document>\n([\s\S]*?)\n<\/document>/)?.[1] ?? "";
        const m = doc.match(/[^.\n]*\butili[sz]ed?\b[^.\n]*/i)?.[0].trim();
        data = { edits: m ? [{ old: m, new: m.replace(/utili[sz]e/i, "use"), why: "Demo mode: the same word elsewhere" }] : [] };
        break;
      }
      case "note_reply":
        data = { reply: "Demo mode: a real answer would appear here.", outcome: "keep", replacement: "" };
        break;
      default:
        throw new Error(`Demo backend can't do ${req.name}`);
    }
    return { data: req.schema.parse(data), sources: [] };
  }

  async *streamText(req: StreamRequest): AsyncIterable<StreamEvent> {
    const prompt = req.messages[req.messages.length - 1]?.content ?? "";
    const selection = prompt.match(/<selection>\n([\s\S]*?)\n<\/selection>/)?.[1];
    const reply = selection
      ? selection.replace(/\bvery /gi, "").replace(/\bin order to\b/gi, "to")
      : "This is **demo mode**, so I can't really think. Pick a real backend in Settings (the `claude` or `codex` CLI on your subscription, Ollama, or oMLX), and I'll help properly.";
    for (const word of reply.split(/(?<=\s)/)) {
      await new Promise((r) => setTimeout(r, 25));
      yield { type: "text", text: word };
    }
  }

  async health() {
    return { ok: true, detail: "Demo mode: canned responses, no AI", models: [] };
  }
}
