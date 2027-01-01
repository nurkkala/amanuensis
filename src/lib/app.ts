import { deskMode } from "./deskMode";
import type { ElsewhereEdit } from "../../shared/rewrite";
import { assessmentOf, docLevel, kindWord, levelOf, setHierarchy } from "../../shared/curriculum";
import { parseAttrs } from "./pandoc";
import type { Editor } from "@tiptap/core";
import { backendIdFor, type Alignment, type Author, type BackendStatus, type DocContext, type DocReview, type Research, type Role, type Settings, type Source } from "../../shared/schemas";
import { isLibraryUrl } from "../../shared/library";
import type { CitationRun } from "./citationCheck";
import { emptyMeta, type DocMeta } from "./doc";
import type { Accepted } from "./settled";
import { backendName } from "./models";
import { createStore } from "./store";

export type Tab = "write" | "explore" | "review" | "publish" | "margin" | "outline" | "checks" | "research" | "chat" | "sources" | "scenes";

export interface ResearchItem {
  id: string;
  kind: "research" | "docreview" | "alignment" | "citations";
  title: string;
  passage: string;
  anchor: { from: number; to: number } | null;
  status: "running" | "done" | "error";
  research?: Research & { author?: Author };
  review?: DocReview & { author?: Author };
  alignment?: Alignment & { author?: Author };
  citations?: CitationRun;
  error?: string;
}

export interface Proposal {
  id: string;
  label: string;
  instruction: string;
  text: string;
  status: "streaming" | "done" | "error";
  error?: string;
  onApplied?: (p: Proposal) => void;
  insertionDoc?: Editor["state"]["doc"];
  /** Where the result goes: replace the range, or insert at `to`. */
  from: number;
  to: number;
  replace: boolean;
  /** For a rewrite: the text it replaces, as Markdown. */
  original?: string;
  /** Every version so far, with what was asked for to get it. `text` is the one at `at`. */
  versions?: { text: string; ask: string; by?: string; at?: number }[];
  /** The backend picked for this card's next requests, when it isn't the usual one. */
  backend?: string;
  at?: number;
  /** Asks for another version. */
  refine?: (ask: string) => void;
  refineError?: string;
  /** Changes elsewhere in the document that would match this one. */
  elsewhere?: { status: "running" | "done" | "error"; edits: (ElsewhereEdit & { keep: boolean })[]; error?: string };
  /** Tidies the finished text before it can be accepted. */
  finish?: (text: string) => string;
  /** Insert here instead of after the range (e.g. outcomes go under the section heading). */
  insertAt?: number;
  /** Other parts of the document the new text takes the place of, too. */
  also?: { from: number; to: number }[];
  /** It works on whole blocks, headings included. */
  blocks?: boolean;
  /** How to make another, when it didn't come from a rewriting instruction. */
  again?: () => void;
  top: number;
  left: number;
}

export interface ChatMessage {
  reviewDone?: number[];
  reviewDismissed?: number[];
  thread?:string;
  target?: { scope: string; title: string; blocks: {from:number;to:number}[]; stamp: string };
  applied?: boolean;
  id: string;
  role: "user" | "assistant";
  content: string;
  status?: string;
  sources?: Source[];
  error?: string;
  streaming?: boolean;
  /** The model that wrote it. */
  by?: string;
  /** When it was finished. */
  at?: number;
}

export interface AppState {
  settings: Settings | null;
  statuses: BackendStatus[];
  docId: string | null;
  meta: DocMeta;
  saveState: "saved" | "saving" | "dirty" | "error" | "conflict";
  activity: { reviewing: number; checking: number; researching: number; error: string };
  research: ResearchItem[];
  proposal: Proposal | null;
  tab: Tab;
  chat: ChatMessage[];
  /** The backend picked for this chat. Empty for the usual one. */
  chatBackend: string;
  seen: Source[];
  dismissed: string[];
  /** Suggested changes the author has made. */
  accepted: Accepted[];
  settingsOpen: boolean;
  focus: boolean;
  /** Showing the finished document in place of the editor. */
  preview: boolean;
  theme: "light" | "dark";
  sidebar: boolean;
  words: number;
  toast: string;
}

export const app = createStore<AppState>({
  settings: null,
  statuses: [],
  docId: null,
  meta: emptyMeta(),
  saveState: "saved",
  activity: { reviewing: 0, checking: 0, researching: 0, error: "" },
  research: [],
  proposal: null,
  tab: "write",
  chat: [],
  chatBackend: "",
  seen: [],
  dismissed: [],
  accepted: [],
  settingsOpen: false,
  focus: false,
  preview: false,
  theme: (localStorage.getItem("am-theme") as "light" | "dark") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
  sidebar: deskMode ? (localStorage.getItem("am-desk-sidebar") ?? (window.innerWidth > 900 ? "1" : "0")) === "1" : localStorage.getItem("am-sidebar") !== "0",
  words: 0,
  toast: "",
});

// Before anything is drawn with new settings: this is the store's first listener.
app.subscribe(() => setHierarchy(app.get().settings?.curriculum));

// Every request started during a visit shares its lifetime, even on A → B → A.
import {renewSession} from "./session";
export {documentSignal} from "./session";
let currentDoc=app.get().docId;
app.subscribe(()=>{
 if(currentDoc===app.get().docId)return;
 currentDoc=app.get().docId;
 renewSession();
});

/** The live editor (set by the editor component). */
export const editorRef: { current: Editor | null } = { current: null };

export function docContext(): DocContext {
  const { meta, docId } = app.get();
  const outline: string[] = [];
  editorRef.current?.state.doc.forEach((n) => {
    if (n.type.name === "heading") {
      const { classes } = parseAttrs(n.attrs.pandocAttrs);
      const kind = meta.mode === "curriculum" ? (assessmentOf(classes) ? `${assessmentOf(classes)} assessment` : kindWord(levelOf(n.textContent, classes) ?? "")) : null;
      outline.push(`${"#".repeat(n.attrs.level)} ${n.textContent}${kind ? ` (${kind})` : ""}`);
    };
  });
  return { title: meta.title, mode: meta.mode, purpose: meta.purpose, audience: meta.audience, styleNotes: meta.styleNotes, level: meta.mode === "curriculum" ? docLevel(meta.level) : undefined, outline, docId: docId ?? undefined };
}

export function bumpActivity(key: "reviewing" | "checking" | "researching", delta: number) {
  app.set((s) => ({ activity: { ...s.activity, [key]: Math.max(0, s.activity[key] + delta) } }));
}

export function reportError(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  if (/abort/i.test(msg)) return;
  app.set((s) => ({ activity: { ...s.activity, error: msg } }));
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string) {
  app.set({ toast: text });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => app.set({ toast: "" }), 2600);
}

export function rememberSources(sources: Source[]) {
  app.set((s) => {
    const seen = [...s.seen];
    for (const src of sources) if (src.url && !isLibraryUrl(src.url) && !seen.some((x) => x.url === src.url)) seen.push(src);
    return { seen };
  });
}

export function backendLabel(role: Role) {
  const s = app.get().settings;
  const b = s?.backends.find((x) => x.id === backendIdFor(s.roles, role));
  if (!b) return "—";
  return backendName(b, app.get().statuses);
}
