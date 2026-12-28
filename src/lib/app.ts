import type { Editor } from "@tiptap/core";
import type { BackendStatus, DocContext, DocReview, Research, Settings, Source } from "../../shared/schemas";
import { emptyMeta, type DocMeta } from "./doc";
import { createStore } from "./store";

export type Tab = "margin" | "research" | "chat" | "sources";

export interface ResearchItem {
  id: string;
  kind: "research" | "docreview";
  title: string;
  passage: string;
  anchor: { from: number; to: number } | null;
  status: "running" | "done" | "error";
  research?: Research;
  review?: DocReview;
  error?: string;
}

export interface Proposal {
  id: string;
  label: string;
  instruction: string;
  text: string;
  status: "streaming" | "done" | "error";
  error?: string;
  /** Where the result goes: replace the range, or insert at `to`. */
  from: number;
  to: number;
  replace: boolean;
  top: number;
  left: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status?: string;
  sources?: Source[];
  error?: string;
  streaming?: boolean;
}

export interface AppState {
  settings: Settings | null;
  statuses: BackendStatus[];
  docId: string | null;
  meta: DocMeta;
  saveState: "saved" | "saving" | "dirty" | "error";
  activity: { reviewing: number; checking: number; researching: number; error: string };
  research: ResearchItem[];
  proposal: Proposal | null;
  tab: Tab;
  chat: ChatMessage[];
  seen: Source[];
  dismissed: string[];
  settingsOpen: boolean;
  focus: boolean;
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
  tab: "margin",
  chat: [],
  seen: [],
  dismissed: [],
  settingsOpen: false,
  focus: false,
  theme: (localStorage.getItem("am-theme") as "light" | "dark") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
  sidebar: localStorage.getItem("am-sidebar") !== "0",
  words: 0,
  toast: "",
});

/** The live editor (set by the editor component). */
export const editorRef: { current: Editor | null } = { current: null };

export function docContext(): DocContext {
  const { meta } = app.get();
  const outline: string[] = [];
  editorRef.current?.state.doc.forEach((n) => {
    if (n.type.name === "heading") outline.push(`${"#".repeat(n.attrs.level)} ${n.textContent}`);
  });
  return { title: meta.title, mode: meta.mode, audience: meta.audience, styleNotes: meta.styleNotes, outline };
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
    for (const src of sources) if (src.url && !seen.some((x) => x.url === src.url)) seen.push(src);
    return { seen };
  });
}

export function backendLabel(role: "watcher" | "researcher" | "writer") {
  const s = app.get().settings;
  const b = s?.backends.find((x) => x.id === s.roles[role]);
  if (!b) return "—";
  return b.model ? `${b.label} · ${b.model}` : b.label;
}
