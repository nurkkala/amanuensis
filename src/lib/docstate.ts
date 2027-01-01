// What Amanuensis remembers about a document besides its text: margin notes, research,
// chat, sources seen, and suggestions accepted and dismissed. Kept beside the document as state.json.
import type { Node as PMNode } from "@tiptap/pm/model";
import { z } from "zod";
import { AlignmentSchema, ClaimSchema, DocReviewSchema, FactCheckSchema, ResearchSchema, SourceSchema, SuggestionSchema, type Source } from "../../shared/schemas";
import type { Annotation } from "../editor/annotations";
import type { ChatMessage, ResearchItem } from "./app";
import { anchorFor, flatten, reanchor, type Anchor, type FlatText } from "./reanchor";
import type { Accepted } from "./settled";
import { hash } from "./store";

type SavedAnno = Omit<Annotation, "from" | "to" | "text"> & { anchor: Anchor };
type SavedResearch = Omit<ResearchItem, "anchor"> & { anchor: Anchor | null };

const reviewCache = z.object({
  model: z.string().max(64),
  keys: z.array(z.string().max(64)).max(10000),
});
export type ReviewCache = z.infer<typeof reviewCache>;

export interface SavedState {
  reviewCache?: ReviewCache;
  v: 1;
  /** Fingerprint of the text the anchors were taken from. */
  textHash: string;
  annos: SavedAnno[];
  research: SavedResearch[];
  chat: ChatMessage[];
  seen: Source[];
  dismissed: string[];
  accepted: Accepted[];
}

export interface LiveState {
  reviewCache?: ReviewCache;
  annos: Annotation[];
  research: ResearchItem[];
  chat: ChatMessage[];
  seen: Source[];
  dismissed: string[];
  accepted: Accepted[];
}

export const INTERRUPTED = "This was interrupted when the document was closed.";
const LIMIT = 1_500_000;

export function saveAnnos(annos: Annotation[], flat: FlatText): SavedAnno[] {
  return annos.flatMap(({ from, to, text, ...rest }) => {
    const anchor = anchorFor(flat, from, to);
    return anchor && anchor.text === text ? [{ ...rest, anchor }] : [];
  });
}

export function capture(doc: PMNode, live: LiveState): SavedState {
  const flat = flatten(doc);
  return bound({
    v: 1,
    textHash: hash(flat.text),
    reviewCache: live.reviewCache,
    annos: saveAnnos(live.annos, flat),
    research: live.research.map(({ anchor, ...r }) => ({ ...r, anchor: anchor && anchorFor(flat, anchor.from, anchor.to) })),
    chat: live.chat,
    seen: live.seen,
    dismissed: live.dismissed,
    accepted: live.accepted,
  });
}

/** Keep the newest of everything, then drop the oldest of the largest until it fits. */
export function bound(s: SavedState, limit = LIMIT): SavedState {
  // Research is kept newest first; the other lists newest last.
  // Keep author decisions ahead of automatic notes when pruning large reviews.
  const prioritized = s.annos.filter(a => a.confirmedAt);
  const annos = prioritized.length && s.annos.length > 400
    ? [...s.annos.filter(a => !a.confirmedAt), ...prioritized].slice(-400)
    : s.annos.slice(-400);
  const out = { ...s, annos, research: s.research.slice(0, 40), chat: s.chat.slice(-200), seen: s.seen.slice(-300), dismissed: s.dismissed.slice(-300), accepted: s.accepted.slice(-300) };
  const size = (v: unknown) => JSON.stringify(v).length;
  // A completion record must never outlive notes discarded to fit the limit.
  if (out.annos.length !== s.annos.length || size(out) > limit) delete out.reviewCache;
  for (let guard = 0; guard < 60 && size(out) > limit; guard++) {
    const largest = (["annos", "research", "chat", "seen", "dismissed", "accepted"] as const).reduce((a, b) => (size(out[b]) > size(out[a]) ? b : a));
    const list = out[largest] as unknown[];
    const keep = Math.floor(list.length / 2);
    Object.assign(out, { [largest]: keep === 0 ? [] : largest === "research" ? list.slice(0, keep) : list.slice(-keep) });
  }
  return out;
}

// ------------------------------------------------------------------ reading it back

const Range = z.object({ from: z.number().int().min(0), to: z.number().int().min(0), text: z.string(), before: z.string(), after: z.string() });
// Unknown fields are kept, so other features can add their own to these items.
const Author = z.looseObject({ backend: z.string(), kind: z.string() }).optional().catch(undefined);
const SavedAnnoSchema = z
  .looseObject({
    id: z.string(),
    type: z.enum(["suggestion", "claim"]),
    anchor: Range,
    suggestion: SuggestionSchema.loose().optional(),
    claim: ClaimSchema.loose().optional(),
    confirmedAt: z.number().int().positive().max(8640000000000000).optional().catch(undefined),
    previousFact: FactCheckSchema.optional().catch(undefined),
    fact: z.looseObject({ status: z.string(), error: z.string().optional(), result: FactCheckSchema.loose().optional() }).optional().catch(undefined),
    thread: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string() })).optional().catch(undefined),
    replying: z.unknown().transform(() => undefined).optional(),
    author: Author,
    createdAt: z.number().catch(0),
  })
  .refine((a) => (a.type === "suggestion" ? a.suggestion : a.claim));
/** Alignment checks saved when outcomes were called objectives. */
const fromObjectives = (a: unknown) => {
  const old = a as { objectives?: { objective?: string; assessed?: string }[] } | undefined;
  if (!Array.isArray(old?.objectives)) return a;
  return { ...old, outcomes: old.objectives.map((o) => ({ lesson: "", summative: "", ...o, outcome: o.objective, formative: o.assessed ?? "" })) };
};
const SavedResearchSchema = z.looseObject({
  id: z.string(),
  kind: z.string(),
  title: z.string().catch(""),
  passage: z.string().catch(""),
  anchor: Range.nullable().catch(null),
  status: z.enum(["running", "done", "error"]),
  error: z.string().optional().catch(undefined),
  research: ResearchSchema.loose().optional().catch(undefined),
  review: DocReviewSchema.loose().optional().catch(undefined),
  alignment: z.preprocess(fromObjectives, AlignmentSchema.loose().optional()).catch(undefined),
});
const ChatSchema = z.looseObject({
  reviewDismissed: z.array(z.number().int().nonnegative()).optional().catch(undefined),
  reviewDone: z.array(z.number().int().nonnegative()).optional().catch(undefined),
  applied: z.boolean().optional().catch(undefined),
  target: z.object({
    scope: z.string(), title: z.string(), stamp: z.string(),
    blocks: z.array(z.object({from:z.number().int().nonnegative(),to:z.number().int().nonnegative()})).min(1)
  }).optional().catch(undefined),
  thread: z.string().optional().catch(undefined),
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  sources: z.array(SourceSchema.loose()).optional().catch(undefined),
  error: z.string().optional().catch(undefined),
  streaming: z.boolean().optional().catch(undefined),
});

const AcceptedSchema = z.object({ was: z.string(), now: z.string(), before: z.string(), after: z.string() });

/** The items of a list that make sense; damaged ones are left out. */
function good<T>(shape: z.ZodType, list: unknown): T[] {
  return Array.isArray(list) ? list.flatMap((x) => (([r]) => (r.success ? [r.data as T] : []))([shape.safeParse(x)])) : [];
}

export function placeAnnos(saved: SavedAnno[], doc: PMNode, unchanged = false): Annotation[] {
  const flat = flatten(doc);
  return saved.flatMap(({ anchor, ...rest }) => {
    const at = reanchor(flat, anchor, unchanged);
    // Annotations live only as long as their text matches, by the editor's own reading of it.
    if (!at || doc.textBetween(at.from, at.to, "\n", "\uFFFC") !== anchor.text) return [];
    return [{ ...rest, ...at, text: anchor.text }];
  });
}

/** Turn a stored state into a live one. Never throws: what can't be used is dropped. */
export function restore(raw: unknown, doc: PMNode): LiveState {
  const empty: LiveState = { annos: [], research: [], chat: [], seen: [], dismissed: [], accepted: [] };
  try {
    if (!raw || typeof raw !== "object") return empty;
    const s = raw as Record<string, unknown>;
    const flat = flatten(doc);
    const unchanged = s.textHash === hash(flat.text);
    const saved = good<SavedAnno>(SavedAnnoSchema, s.annos).map((a) => ({
      ...a,
      // A check that was under way goes back to being a claim that can be checked.
      fact: a.fact && ((a.fact.status === "done" && a.fact.result) || a.fact.status === "error") ? a.fact : undefined,
    }));
    return {
      annos: placeAnnos(saved, doc, unchanged),
      reviewCache: reviewCache.safeParse(s.reviewCache).data,
      research: good<SavedResearch>(SavedResearchSchema, s.research).flatMap((r) => {
        const anchor = r.anchor && reanchor(flat, r.anchor, unchanged);
        if (r.status === "running") return [{ ...r, anchor, status: "error" as const, error: INTERRUPTED }];
        // The kinds this version draws need their result to be there.
        const result = { research: r.research, docreview: r.review, alignment: r.alignment }[r.kind as string];
        if (r.status === "done" && ["research", "docreview", "alignment"].includes(r.kind) && !result) return [];
        return [{ ...r, anchor }];
      }),
      chat: good<ChatMessage>(ChatSchema, s.chat).map((m) => (m.streaming ? { ...m, streaming: false, status: undefined, error: INTERRUPTED } : m)),
      seen: good<Source>(SourceSchema.loose(), s.seen),
      dismissed: good<string>(z.string(), s.dismissed),
      accepted: good<Accepted>(AcceptedSchema, s.accepted),
    };
  } catch {
    return empty;
  }
}
