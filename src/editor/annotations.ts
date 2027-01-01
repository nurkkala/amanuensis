import type { NoteTurn } from "../../shared/rewrite";
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Author, Claim, FactCheck, Suggestion } from "../../shared/schemas";

export type FactStatus = "queued" | "checking" | "done" | "error";

export interface Annotation {
  id: string;
  from: number;
  to: number;
  /** Text of the range when created; the annotation is dropped once it no longer matches. */
  text: string;
  type: "suggestion" | "claim";
  suggestion?: Suggestion;
  claim?: Claim;
  /** The author's local decision applies only to this exact wording. */
  confirmedAt?: number;
  previousFact?: FactCheck;
  fact?: { status: FactStatus; result?: FactCheck & { author?: Author }; error?: string };
  /** What the author and Amanuensis have said about the suggestion. */
  thread?: NoteTurn[];
  replying?: boolean;
  replyError?: string;
  /** Amanuensis agreed that the suggestion should go. */
  withdrawn?: boolean;
  /** The AI that wrote the suggestion or spotted the claim. */
  author?: Author;
  createdAt: number;
}

interface AnnoState {
  annos: Annotation[];
  activeId: string | null;
  hoverId: string | null;
  decos: DecorationSet;
}

type Meta =
  | { type: "add"; annos: Annotation[]; replaceRange?: { from: number; to: number } }
  | { type: "remove"; ids: string[] }
  | { type: "update"; id: string; patch: Partial<Annotation> }
  | { type: "active"; id: string | null }
  | { type: "hover"; id: string | null }
  | { type: "clear" };

export const annoKey = new PluginKey<AnnoState>("amanuensis-annotations");

const rangeText = (state: EditorState | { doc: EditorState["doc"] }, from: number, to: number) =>
  state.doc.textBetween(from, to, "\n", "\uFFFC");

function classes(a: Annotation, s: AnnoState) {
  const c = ["am-anno"];
  if (a.type === "suggestion" && a.suggestion) c.push(`am-s-${a.suggestion.kind}`, `am-sev-${a.suggestion.severity}`);
  if (a.type === "claim") {
    c.push("am-claim");
    const v = a.fact?.result?.verdict;
    c.push(v ? `am-v-${v}` : `am-f-${a.fact?.status ?? (a.confirmedAt ? "confirmed" : "idle")}`);
  }
  if (a.id === s.activeId) c.push("am-active");
  if (a.id === s.hoverId) c.push("am-hover");
  return c.join(" ");
}

function build(doc: EditorState["doc"], s: Omit<AnnoState, "decos">) {
  const decos = s.annos
    .filter((a) => a.from < a.to && a.to <= doc.content.size)
    .map((a) => Decoration.inline(a.from, a.to, { class: classes(a, s as AnnoState), "data-anno": a.id }));
  return DecorationSet.create(doc, decos);
}

function apply(tr: Transaction, prev: AnnoState): AnnoState {
  let annos = prev.annos;
  let { activeId, hoverId } = prev;
  let changed = false;

  if (tr.docChanged) {
    annos = annos
      .map((a) => ({ ...a, from: tr.mapping.map(a.from, 1), to: tr.mapping.map(a.to, -1) }))
      .flatMap((a): Annotation[] => {
        if (a.from >= a.to) return [];
        const text = rangeText(tr, a.from, a.to);
        if (text === a.text) return [a];
        const previousFact = a.fact?.result ?? a.previousFact;
        if ((!previousFact && !a.confirmedAt) || !a.claim || !text.trim()) return [];
        // Keep the evidence for comparison, never the old verdict on new wording.
        return [{ ...a, text, claim: { ...a.claim, quote: text, claim: text }, previousFact, confirmedAt: undefined, fact: undefined }];
      });
    changed = true;
  }

  const meta = tr.getMeta(annoKey) as Meta | undefined;
  if (meta) {
    changed = true;
    switch (meta.type) {
      case "add": {
        let base = annos;
        if (meta.replaceRange) {
          const { from, to } = meta.replaceRange;
          // A fresh review of a block replaces its old suggestions; checked claims stay.
          base = base.filter((a) => !(a.type === "suggestion" && a.from >= from && a.to <= to));
        }
        const fresh = meta.annos.filter(
          (n) => !base.some((a) => a.type === n.type && a.from === n.from && a.to === n.to),
        );
        annos = [...base, ...fresh];
        break;
      }
      case "remove":
        annos = annos.filter((a) => !meta.ids.includes(a.id));
        if (activeId && meta.ids.includes(activeId)) activeId = null;
        break;
      case "update":
        annos = annos.map((a) => (a.id === meta.id ? { ...a, ...meta.patch } : a));
        break;
      case "active":
        activeId = meta.id;
        break;
      case "hover":
        hoverId = meta.id;
        break;
      case "clear":
        annos = [];
        activeId = hoverId = null;
        break;
    }
  }

  if (!changed) return prev;
  annos = [...annos].sort((a, b) => a.from - b.from);
  const next = { annos, activeId, hoverId };
  return { ...next, decos: build(tr.doc, next) };
}

export const Annotations = Extension.create({
  name: "amanuensisAnnotations",
  addProseMirrorPlugins() {
    return [
      new Plugin<AnnoState>({
        key: annoKey,
        state: {
          init: () => ({ annos: [], activeId: null, hoverId: null, decos: DecorationSet.empty }),
          apply: (tr, prev) => apply(tr, prev),
        },
        props: {
          decorations: (state) => annoKey.getState(state)?.decos,
          handleClick: (view, pos) => {
            const s = annoKey.getState(view.state);
            const hit = s?.annos.find((a) => pos >= a.from && pos <= a.to);
            if ((hit?.id ?? null) !== (s?.activeId ?? null)) {
              view.dispatch(view.state.tr.setMeta(annoKey, { type: "active", id: hit?.id ?? null }));
            }
            return false;
          },
        },
      }),
    ];
  },
});

// ---- helpers for the rest of the app

import type { Editor } from "@tiptap/core";

export const annoState = (editor: Editor) => annoKey.getState(editor.state)!;

export function dispatchAnno(editor: Editor, meta: Meta) {
  editor.view.dispatch(editor.state.tr.setMeta(annoKey, meta).setMeta("addToHistory", false));
}

export function textAt(editor: Editor, from: number, to: number) {
  return rangeText(editor.state, from, to);
}
