import { useEffect, useState } from "react";
import { createStore, useStore } from "./store";
import { available, ids, tools, tourFor, type CapabilityId } from "./capabilities";
import type { SectionInfo } from "./outline";
import { levelsAboveOutcomes, outcomesLevel } from "../../shared/curriculum";
import { trainingFrame } from "../training/boot";

export type TourRequest = { id?: string; returnToTool?: boolean; source?: CapabilityId };
export function watch(id?: CapabilityId, returnToTool = false) {
  window.dispatchEvent(
    new CustomEvent<TourRequest>("am-tours", { detail: { id: id && tourFor(id), source: id, returnToTool } }),
  );
}
export const readGuide = (key: CapabilityId) =>
  window.dispatchEvent(new CustomEvent("am-guide", { detail: tools[key].guide }));

type History = {
  enabled: boolean;
  opened: Partial<Record<CapabilityId, number>>;
  skipped: CapabilityId[];
  shown: CapabilityId[];
  last: number;
};
const storageKey = "am-tool-discovery";
function restore(): History {
  const empty: History = { enabled: true, opened: {}, skipped: [], shown: [], last: 0 };
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (!data) return empty;
    return {
      enabled: data.enabled !== false,
      opened: Object.fromEntries(ids.filter((k) => Number.isInteger(data.opened?.[k])).map((k) => [k, data.opened[k]])),
      skipped: ids.filter((k) => Array.isArray(data.skipped) && data.skipped.includes(k)),
      shown: ids.filter((k) => Array.isArray(data.shown) && data.shown.includes(k)),
      last: Number(data.last) || 0,
    };
  } catch {
    return empty;
  }
}
export const discovery = createStore(restore());
function update(patch: Partial<History>) {
  discovery.set(patch);
  try {
    localStorage.setItem(storageKey, JSON.stringify(discovery.get()));
  } catch {
    /* Session-only history. */
  }
}
export function tried(id: CapabilityId) {
  if (trainingFrame) return;
  const { opened } = discovery.get();
  update({ opened: { ...opened, [id]: Math.min(3, (opened[id] ?? 0) + 1) } });
}
export const enableTips = (enabled: boolean) => update({ enabled });
export const skipTip = (id: CapabilityId) => update({ skipped: [...new Set([...discovery.get().skipped, id])] });
export type Context =
  "selection" | "paragraph" | "document" | "section" | "lesson" | "unit" | "topic" | "lab" | "assessment";
export function locationFor(h: SectionInfo | undefined, scope: string, curriculum: boolean): Context {
  if (scope === "Selection") return "selection";
  if (h && curriculum) {
    if (h.assessment) return "assessment";
    if (h.activity === "lab" || h.activity === "exercise") return "lab";
    if (h.kind === outcomesLevel()) return "lesson";
    if (h.kind && levelsAboveOutcomes().includes(h.kind)) return "unit";
    if (h.kind || h.activity) return "topic";
  }
  return scope === "Paragraph" ? "paragraph" : h ? "section" : "document";
}
const questions: Record<Context, CapabilityId[]> = {
  unit: ["Canvas", "overview", "revise"],
  lesson: ["Concept load", "overview", "revise"],
  topic: ["path", "Concept load", "revise"],
  lab: ["readiness", "Try a lab", "revise"],
  assessment: ["Assessment quality", "coverage", "revise"],
  paragraph: ["revise", "writing", "evidence"],
  selection: ["revise", "graph", "evidence"],
  section: ["revise", "graph", "review"],
  document: ["review", "outline", "checks"],
};
export function starters(where: Context, blank: boolean, omit?: CapabilityId): CapabilityId[] {
  return blank ? ["draft", "outline"] : questions[where].filter((k) => k !== omit);
}
export function tipFor(where: Context, curriculum: boolean, history: History, now: number) {
  if (!history.enabled || now - history.last < 86400000) return;
  const candidates: CapabilityId[] = curriculum
    ? ["Concept load", "Canvas", "coverage", "path", "Debug", "Memory"]
    : ["Replay", "Contradictions", "Branches", "Revisions", "Argument", "Memory"];
  return candidates.find(
    (k) =>
      available(k, curriculum) &&
      !questions[where].includes(k) &&
      !history.opened[k] &&
      !history.skipped.includes(k) &&
      !history.shown.includes(k) &&
      !watched(k),
  );
}
function watched(k: CapabilityId) {
  try {
    return !!JSON.parse(localStorage.getItem("am-tour:" + tourFor(k)) ?? "null")?.seen;
  } catch {
    return false;
  }
}
// Offer a tip only after a quiet interval, and never replace a passage observation.
export function useTip(where: Context, curriculum: boolean, eligible: boolean, doc: object, heading: number) {
  const history = useStore(discovery, (s) => s);
  const [tip, set] = useState<CapabilityId>();
  useEffect(() => {
    if (trainingFrame || !eligible || !history.enabled) return;
    const next = tipFor(where, curriculum, history, Date.now());
    if (!next) return;
    let timer: ReturnType<typeof setTimeout>;
    function queue() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (
          !next ||
          watched(next) ||
          document.hidden ||
          !document.querySelector(".desk-starters")?.getClientRects().length ||
          document.querySelector("dialog[open],.modal") ||
          document.activeElement?.matches("input,textarea,[contenteditable=true]")
        )
          return;
        set(next);
        update({ shown: [...history.shown, next], last: Date.now() });
      }, 4500);
    }
    queue();
    document.addEventListener("focusout", queue);
    document.addEventListener("visibilitychange", queue);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusout", queue);
      document.removeEventListener("visibilitychange", queue);
    };
  }, [where, curriculum, eligible, history, doc, heading]);
  useEffect(() => {
    set(undefined);
  }, [where, heading, eligible, history.enabled, doc]);
  return eligible && history.enabled && tip && !history.skipped.includes(tip) && !history.opened[tip] ? tip : undefined;
}
