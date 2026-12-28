// A no-AI backend that returns plausible canned results, so the interface can be
// tried (and tested) without any model or credentials.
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

export class DemoBackend implements Backend {
  nativeWeb = true;
  constructor(public config: BackendConfig) {}

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    await new Promise((r) => setTimeout(r, 600));
    const passage = req.prompt.match(/<passage>\n([\s\S]*?)\n<\/passage>/)?.[1] ?? "";
    let data: unknown;
    switch (req.name) {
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
          sources: [{ title: "Example source", url: "https://example.com/", quote: "", stance: "context" }],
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
