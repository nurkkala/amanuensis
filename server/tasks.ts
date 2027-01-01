import { findQuote } from "./library/text.js";
import { counted } from "../shared/counts.js";
import { followUpPrompt } from "./prompts/rewrite.js";
import { docLevel, kindFromWord, retitled } from "../shared/curriculum.js";
import type { z } from "zod";
import {
  AlignmentSchema,
  curriculumGapsSchema,
  curriculumOutlineSchema,
  OutlineGapsSchema,
  OutlineSchema,
  RestructureSchema,
  type Outline,
  type OutlineAction,
  type OutlineGaps,
  DocReviewSchema,
  FactCheckSchema,
  type FactCheck,
  QueriesSchema,
  ResearchSchema,
  ReviewSchema,
  type DocContext,
  type Settings,
  type Source,
  type StreamEvent,
  type Settled,
} from "../shared/schemas.js";
import type { Backend, ChatTurn } from "./backends/types.js";
import * as P from "./prompts.js";
import { checkLibraryCitations, libraryEvidence, libraryPrompt, type LibraryEvidence } from "./library/evidence.js";
import { readPage, webSearch, type SearchHit } from "./research/search.js";
import { normUrl } from "../shared/csl";
import { interleave, paperEvidence, wantsPapers } from "./scholar/papers";
import { traceTool } from "./trace.js";

// ------------------------------------------------------------ web evidence for local models

interface Evidence {
  text: string;
  hits: SearchHit[];
  /** Why there are no hits, when that is because a search couldn't run: it was blocked, declined or failed. */
  failed?: string;
}

/** A search that never ran is not a search that found nothing, so say what happened unless the library can answer. */
function needEvidence(ev: Evidence, lib: LibraryEvidence) {
  if (ev.failed && !lib.excerpts.length) throw new Error(`Nothing was checked, because the web search couldn't run. ${ev.failed}`);
}
const withCaution = (summary: string, ev: Evidence) => (ev.failed ? `${summary} (The web wasn't searched. ${ev.failed})` : summary);

/**
 * For backends without their own web tools: plan queries with the model, search,
 * read the top pages, and hand the excerpts to the model as numbered evidence.
 * Code drives the loop, so it works even with small local models that are poor at tool calls.
 */
async function gatherEvidence(backend: Backend, settings: Settings, ctx: DocContext, topic: string, signal?: AbortSignal, onStatus?: (s: string) => void): Promise<Evidence> {
  const papersToo = wantsPapers(settings.search.scholarly, topic, ctx.mode) && (settings.search.provider !== "none" || settings.search.scholarly === "always");
  if (settings.search.provider === "none" && !papersToo) {
    return { text: "No web search is configured, so answer from your own knowledge, mark anything uncertain, and return no sources you cannot vouch for.", hits: [] };
  }
  let queries = [topic.slice(0, 200)];
  try {
    const planned = await backend.generateJson({
      system: P.persona(ctx),
      prompt: `Write 2 concise web search queries that would find authoritative sources to verify or enrich this:\n\n${topic}`,
      schema: QueriesSchema,
      name: "queries",
      web: false,
      effort: "low",
      signal,
    });
    if (planned.data.queries.length) queries = planned.data.queries.slice(0, 2);
  } catch {
    /* fall back to searching for the topic itself */
  }

  // Papers and the web at the same time; papers come with their abstracts.
  const problems: string[] = [];
  let ran = false;
  const problem = (err: unknown) => void problems.push((err as Error).message);
  const papersFound = papersToo ? Promise.all(queries.map((q) => paperEvidence(q, 3, signal).then((found) => ((ran = true), found), (err) => (problem(err), [])))) : Promise.resolve([]);
  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  for (const q of settings.search.provider === "none" ? [] : queries) {
    onStatus?.(`Searching: ${q}`);
    try {
      const found = await traceTool({ destination: "Web", kind: "search", step: `Search ${settings.search.provider}: ${q}`, command: `${settings.search.provider} search "${q}"` }, async (t) => {
        const r = await webSearch(settings.search, q, 5, signal);
        t.set({ result: r, raw: r.map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.snippet}`).join("\n\n") || "(no results)" });
        return r;
      });
      ran = true;
      for (const hit of found) {
        if (!seen.has(hit.url)) {
          seen.add(hit.url);
          hits.push(hit);
        }
      }
    } catch (err) {
      problem(err);
      onStatus?.(`Search failed: ${(err as Error).message}`);
    }
  }
  if (papersToo) onStatus?.("Searching scholarly papers…");
  const [first = [], second = []] = await papersFound;
  const top: SearchHit[] = interleave(interleave<SearchHit>(first, second, 3), hits, 6);
  const toRead = new Set(top.filter((h) => !h.text).slice(0, 3));
  onStatus?.(`Reading ${counted(top.filter((h) => h.text).length + toRead.size, "source")}…`);
  const pages = await Promise.all(
    top.map((hit) =>
      toRead.has(hit)
        ? traceTool({ destination: "Web", kind: "read", step: `Read ${hit.url}`, command: `GET ${hit.url}` }, async (t) => {
            const text = await readPage(hit.url, 5000, signal);
            t.set({ raw: text, notes: [`${text.length.toLocaleString()} characters of readable text kept`] });
            return text;
          }).catch(() => hit.snippet)
        : Promise.resolve(hit.text ?? hit.snippet),
    ),
  );
  const blocks = top.map((hit, i) => `[S${i + 1}] ${hit.title}\nURL: ${hit.url}\n${pages[i] || hit.snippet}`);
  if (!ran && problems.length)
    return { text: `The web search couldn't run (${problems[0]}), so nothing was looked up. Say that it didn't happen, not that it came back empty, and rely on your own knowledge only where you are confident.`, hits: [], failed: problems[0] };
  return {
    text: blocks.length
      ? `Evidence gathered from the web (use only these sources and cite them by their exact URL):\n\n${blocks.join("\n\n---\n\n")}`
      : "The web search found nothing; say so and rely on your own knowledge only where you are confident.",
    hits: top.map((hit, i) => ({ ...hit, text: pages[i] || hit.snippet })),
  };
}

/** Drop sources whose URL the model didn't actually see (local models sometimes invent them). */
export function groundSources(sources: Source[], hits: SearchHit[]): Source[] {
  const urls = new Map(hits.map(h => [normUrl(h.url), h]));
  return sources.flatMap(s => {
    const hit = urls.get(normUrl(s.url));
    if (!hit) return [];
    const excerpt = hit.text ?? hit.snippet;
    const quote = excerpt.includes(s.quote) ? s.quote : findQuote(excerpt, s.quote);
    return [{ ...s, title: hit.title, url: hit.url, quote: quote || "" }];
  });
}

// ------------------------------------------------------------ tasks

export async function review(backend: Backend, ctx: DocContext, passage: string, before: string, settled: Settled, signal?: AbortSignal) {
  const { data } = await backend.generateJson({
    system: P.persona(ctx),
    prompt: P.reviewPrompt(passage, before, settled),
    schema: ReviewSchema,
    name: "review",
    web: false,
    effort: "low",
    signal,
  });
  // Keep only suggestions whose quote really is in the passage.
  return {
    suggestions: data.suggestions.filter((s) => s.quote && passage.includes(s.quote) && s.quote !== s.replacement).slice(0, 6),
    claims: data.claims.filter((c) => c.quote && passage.includes(c.quote)).slice(0, 4),
  };
}

export async function factCheck(backend: Backend, settings: Settings, ctx: DocContext, claim: string, sentence: string, signal?: AbortSignal) {
  const lib = await libraryEvidence(ctx.docId, claim);
  if (backend.nativeWeb) {
    const { data, sources: consulted } = await backend.generateJson({
      system: P.persona(ctx),
      prompt: P.factCheckPrompt(claim, sentence, libraryPrompt(lib, "sources")),
      schema: FactCheckSchema,
      name: "fact_check",
      web: true,
      effort: "medium",
      signal,
    });
    const sources = data.sources.length ? lib.ground(data.sources) : consulted.slice(0, 5);
    return { ...data, verdict: backed(data.verdict, sources), confidence: fraction(data.confidence), sources };
  }
  const ev = await gatherEvidence(backend, settings, ctx, claim, signal);
  needEvidence(ev, lib);
  const { data } = await backend.generateJson({
    system: P.persona(ctx),
    prompt: P.factCheckPrompt(claim, sentence, libraryPrompt(lib, "sources", ev.text)),
    schema: FactCheckSchema,
    name: "fact_check",
    web: false,
    effort: "medium",
    signal,
  });
  const sources = lib.ground(data.sources, (web) => groundSources(web, ev.hits));
  return { ...data, summary: withCaution(data.summary, ev), verdict: backed(data.verdict, sources), confidence: fraction(data.confidence), sources };
}

/** A verdict with no source behind it is only the model's opinion. */
const backed = (verdict: FactCheck["verdict"], sources: Source[]) => (sources.length ? verdict : "unverifiable");

/** Models sometimes give confidence as a percentage or on a 1–5 or 1–10 scale. */
function fraction(x: number): number {
  if (!Number.isFinite(x) || x < 0) return 0;
  if (x <= 1) return x;
  if (x <= 5) return x / 5;
  if (x <= 10) return x / 10;
  return Math.min(1, x / 100);
}

export async function research(backend: Backend, settings: Settings, ctx: DocContext, passage: string, question: string, signal?: AbortSignal) {
  const lib = await libraryEvidence(ctx.docId, `${question}\n${passage}`);
  if (backend.nativeWeb) {
    const { data } = await backend.generateJson({
      system: P.persona(ctx),
      prompt: P.researchPrompt(passage, question, libraryPrompt(lib, "research")),
      schema: ResearchSchema,
      name: "research",
      web: true,
      effort: "medium",
      signal,
    });
    return { ...data, findings: data.findings.map((f) => ({ ...f, sources: lib.ground(f.sources) })) };
  }
  const ev = await gatherEvidence(backend, settings, ctx, question ? `${question}\n\n${passage}` : passage, signal);
  needEvidence(ev, lib);
  const { data } = await backend.generateJson({
    system: P.persona(ctx),
    prompt: P.researchPrompt(passage, question, libraryPrompt(lib, "research", ev.text)),
    schema: ResearchSchema,
    name: "research",
    web: false,
    effort: "medium",
    signal,
  });
  return { ...data, summary: withCaution(data.summary, ev), findings: data.findings.map((f) => ({ ...f, sources: lib.ground(f.sources, (web) => groundSources(web, ev.hits)) })) };
}

export async function docReview(backend: Backend, ctx: DocContext, markdown: string, signal?: AbortSignal, focus="") {
  const { data } = await backend.generateJson({
    system: P.persona(ctx),
    prompt: (focus ? focus+"\n" : "")+P.docReviewPrompt(markdown),
    schema: DocReviewSchema,
    name: "document_review",
    web: false,
    effort: "high",
    signal,
  });
  return data;
}

export async function alignment(backend: Backend, ctx: DocContext, markdown: string, signal?: AbortSignal) {
  const { data } = await backend.generateJson({
    system: P.persona(ctx),
    prompt: P.alignmentPrompt(markdown),
    schema: AlignmentSchema,
    name: "alignment",
    web: false,
    effort: "high",
    signal,
  });
  return data;
}

export async function outline(backend: Backend, ctx: DocContext, action: OutlineAction, markdown: string, description: string, target: string, signal?: AbortSignal, proposal = "", instruction = "") {
  const curriculum = ctx.mode === "curriculum";
  const schema = action === "restructure" ? RestructureSchema : action === "missing" ? (curriculum ? curriculumGapsSchema() : OutlineGapsSchema) : curriculum ? curriculumOutlineSchema() : OutlineSchema;
  const { data } = await backend.generateJson<unknown>({
    system: P.persona(ctx),
    prompt: P.outlinePrompt(action, markdown, description, target, ctx.mode, proposal, instruction, docLevel(ctx.level)),
    schema: schema as z.ZodType<unknown>,
    name: `outline_${action}`,
    outlineLevel: curriculum ? docLevel(ctx.level) : undefined,
    web: false,
    effort: "medium",
    signal,
  });
  if (curriculum && action !== "restructure") {
    const { sections = [], additions = [] } = data as Partial<Outline & OutlineGaps>;
    // Rebase full outlines only. Expansions are relative to the selected section.
    if (sections.length && (action === "propose" || (action === "revise" && !target))) {
      const top = Math.min(...sections.map(s => s.level));
      for (const section of sections) section.level = Math.min(6, section.level - top + 1);
    }
    for (const s of [...sections, ...additions]) {
      if (s.kind) s.kind = kindFromWord(s.kind);
      // A heading the document already has is given as it stands there, so it can be matched.
      if (!markdown.includes(s.title)) s.title = retitled(s.title);
    }
  }
  return data;
}

export async function* transform(backend: Backend, ctx: DocContext, instruction: string, selection: string, before: string, after: string, placement: P.Placement, signal?: AbortSignal, useLibrary = false, previous?: { text: string; asks: string[] }): AsyncIterable<StreamEvent> {
  const lib = await libraryEvidence(useLibrary ? ctx.docId : undefined, `${instruction}\n${selection || before.slice(-600)}`, 6000);
  const prompt = P.transformPrompt(instruction, selection, before, after, placement);
  yield* backend.streamText({
    step: "transform",
    system: P.transformSystem(ctx, placement, !!selection.trim()),
    messages: [{ role: "user", content: [libraryPrompt(lib, "draft"), prompt, previous ? followUpPrompt(previous.text, previous.asks) : ""].filter(Boolean).join("\n\n") }],
    web: false,
    effort: "medium",
    signal,
  });
}

export async function* chat(backend: Backend, settings: Settings, ctx: DocContext, markdown: string, messages: ChatTurn[], web: boolean, signal?: AbortSignal, librarySource = "", desk=false): AsyncIterable<StreamEvent> {
  const lib = await libraryEvidence(ctx.docId, chatQuery(messages), librarySource ? 14_000 : 8000, librarySource);
  let evidence = "";
  if (web && !backend.nativeWeb) {
    const statuses: string[] = [];
    const last = messages[messages.length - 1]?.content ?? "";
    yield { type: "status", text: "Researching on the web…" };
    const ev = await gatherEvidence(backend, settings, ctx, last, signal, (s) => statuses.push(s));
    for (const s of statuses) yield { type: "status", text: s };
    for (const hit of ev.hits) yield { type: "source", source: { title: hit.title, url: hit.url, quote: hit.snippet, stance: "context" } };
    evidence = ev.text;
  }
  const reply = backend.streamText({
    step: "chat",
    system: P.chatSystem(ctx, markdown, libraryPrompt(lib, "chat", evidence),desk),
    messages,
    web: web && backend.nativeWeb,
    effort: "medium",
    signal,
  });
  yield* checkLibraryCitations(lib, reply);
}

/** What to look up for a chat message; a short follow-up ("and the tolerance?") needs the one before it. */
function chatQuery(messages: ChatTurn[]): string {
  const asked = messages.filter((m) => m.role === "user").map((m) => m.content);
  const last = asked[asked.length - 1] ?? "";
  return last.split(/\s+/).length < 8 ? `${last}\n${asked[asked.length - 2] ?? ""}` : last;
}
