import { useLayoutEffect, useState } from "react";
import type { Editor } from "@tiptap/core";
import { reviewers } from "../../shared/workshop";
import { app, documentSignal, toast } from "../lib/app";
import { useStore } from "../lib/store";
import { currentMarkdown, sync } from "../lib/saving";
import { propose, selectionMarkdown } from "../lib/amanuensis";
import { combineRanges, contextAt, deskFor, manuscript, projectText, requestReview } from "../lib/workspace";
import { rewritePicked } from "./ParagraphPicker";
import { picked as selectedBlocks } from "../editor/picks";
import { ModelPicker } from "./ModelPicker";

export type Plan = { action: string; scope: string; prompt: string };
type Props = {
  insight: string;
  editor: Editor;
  model: ReturnType<typeof manuscript>;
  context: ReturnType<typeof contextAt>;
  plan: Plan;
  setPlan: (p: Plan) => void;
  ask: (prompt: string, markdown: string, backend: string) => Promise<void>;
  project?: string;
};
export function Composer({ insight, editor, model, context, plan, setPlan, ask, project }: Props) {
  const [include, toggle] = useState(false);
  const [backend, choose] = useState("");
  const [reviewer, perspective] = useState("");
  const [busy, wait] = useState(false);
  const [picked, pick] = useState<number[]>([]);
  const proposal = useStore(app, (s) => s.proposal);
  const chatting = useStore(app, (s) => s.chat.some((m) => m.streaming));
  const { action, prompt } = plan;
  const { ranges } = context;
  const combine = action === "Combine",
    draft = action === "Draft",
    rewrite = action === "Revise" || draft;
  const options = draft
    ? ["Cursor"]
    : combine
      ? ["Paragraphs", ...(model.lessons.length >= 2 ? ["Lessons"] : [])]
      : [...Object.keys(ranges), ...(project && !rewrite ? ["Project"] : [])];
  const scope = plan.scope || options[0];
  const unavailable = !options.includes(scope);
  const items = scope === "Lessons" ? model.lessons : model.paragraphs;
  const change = (p: Partial<Plan>) => setPlan({ ...plan, ...p });
  useLayoutEffect(() => {
    if (!combine) return;
    const { from, to, ranges } = contextAt(editor, model);
    const matches = items.filter((t) => (ranges.Selection ?? [{ from, to }]).some((r) => t.from < r.to && t.to > r.from));
    pick(matches.map((t) => t.from));
  }, [editor, model, items, combine]);
  const chosen = items.filter((i) => picked.includes(i.from));
  const blocks = combine ? combineRanges(chosen) : ranges[scope];
  const withOutcomes = !!insight && !combine && scope !== "Project" && scope !== "Document" && scope !== "Unit";
  const instructionText =
    withOutcomes && include ? prompt + "\nConsider these learning outcomes and confirmed activities as context only.\n" + insight : prompt;
  const lesson = scope === "Lessons";
  const disabled =
    unavailable ||
    busy ||
    chatting ||
    ((combine || rewrite) && !!proposal) ||
    (!prompt.trim() && (rewrite || action === "Ask")) ||
    (combine && !blocks?.length);
  async function run() {
    if (disabled) return;
    const id = app.get().docId;
    if (!id || sync.id !== id) return toast("Wait for the manuscript to open.");
    const signal = documentSignal();
    wait(true);
    try {
      if (draft) {
        await propose(instructionText, "Draft", { backend, replace: false, range: { from: context.to, to: context.to } });
      } else if (
        rewrite &&
        scope === "Selection" &&
        blocks.length > 1 &&
        selectedBlocks(editor.state).apart.every((b) => b.node.type.name === "paragraph") &&
        selectedBlocks(editor.state).apart.length
      ) {
        rewritePicked(editor, instructionText, backend);
      } else if (combine || rewrite) {
        const instruction = combine
          ? (lesson
              ? "Combine these lessons into one coherent lesson. Use one lesson heading at the original depth with its class. Reconcile learning outcomes and preserve nested topics, labs, assessment purposes, citations, formulas and unique material. Remove duplication."
              : "Combine these paragraphs into a single coherent paragraph. Keep distinct details, citations, calculations and the author's voice. Remove repetition.") +
            " " +
            prompt
          : instructionText;
        const selection = scope === "Selection" && blocks.length === 1 && blocks[0].from === context.from && blocks[0].to === context.to;
        await propose(instruction.trim(), action + " · " + scope, {
          backend,
          replace: true,
          ...(selection ? { range: blocks[0] } : { blocks }),
        });
      } else {
        let markdown = "";
        if (scope === "Project") {
          const desk = await deskFor(id);
          signal.throwIfAborted();
          if (desk.project !== project || !desk.members.length) throw Error("The project changed. Reopen the manuscript.");
          markdown = projectText(currentMarkdown(), desk);
        } else markdown = blocks.map((b) => selectionMarkdown(editor, b.from, b.to)).join("\n\n");
        if (!markdown.trim()) return toast("Choose a passage with some text.");
        if (action === "Review") await requestReview(markdown, scope, backend, reviewer, instructionText);
        else {
          if (markdown.length > 120000)
            return toast("This exceeds the chat limit of 120,000 characters. Choose a smaller scope or use Review.");
          await ask("[" + scope + "] " + instructionText, markdown, backend);
        }
      }
    } catch (err) {
      if (!signal.aborted) toast(String(err));
    } finally {
      wait(false);
    }
  }
  return (
    <form
      className="desk-composer"
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
    >
      <div className="desk-row">
        <select
          aria-label="AI action"
          value={action}
          onChange={(e) =>
            change({
              action: e.target.value,
              scope:
                e.target.value === "Review"
                  ? scope === "Project"
                    ? "Project"
                    : "Document"
                  : e.target.value === "Combine" ||
                      e.target.value === "Draft" ||
                      combine ||
                      draft ||
                      (scope === "Project" && e.target.value === "Revise")
                    ? ""
                    : plan.scope,
            })
          }
        >
          {["Ask", "Draft", "Revise", "Combine", "Review"].map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <select aria-label="Scope" value={scope} onChange={(e) => change({ scope: e.target.value })}>
          {unavailable && (
            <option value={scope} disabled>
              {scope} unavailable
            </option>
          )}
          {options.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        {action === "Review" && (
          <select aria-label="Reviewer perspective" value={reviewer} onChange={(e) => perspective(e.target.value)}>
            <option value="">General</option>
            {Object.keys(reviewers).map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        )}
      </div>
      {unavailable && <small>Choose a scope available at the current cursor position.</small>}
      {combine && (
        <>
          <div className="desk-picks">
            {items.map((i, n) => (
              <label key={i.from}>
                <input
                  type="checkbox"
                  checked={picked.includes(i.from)}
                  onChange={(e) => pick(e.target.checked ? [...picked, i.from] : picked.filter((p) => p !== i.from))}
                />
                <span title={i.title}>
                  {n + 1}. {i.title}
                </span>
              </label>
            ))}
          </div>
          <small>
            {chosen.length} selected ·{" "}
            {chosen.length < 2
              ? "Choose at least two."
              : blocks.length
                ? "Replaces these at the first location. Other passages stay in place."
                : "Choose non-overlapping lessons."}
          </small>
        </>
      )}
      {rewrite && scope === "Selection" && blocks?.length > 1 && !selectedBlocks(editor.state).apart.length && (
        <small>These sections will be rewritten together at the first location.</small>
      )}
      {withOutcomes && (
        <label className="desk-context">
          <input type="checkbox" checked={include} onChange={(e) => toggle(e.target.checked)} /> Include lesson outcomes and linked stages
        </label>
      )}
      <textarea
        id="workspace-ask"
        aria-label="Ask Amanuensis"
        maxLength={3800}
        rows={2}
        value={prompt}
        onChange={(e) => change({ prompt: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            e.stopPropagation();
            void run();
          }
        }}
        placeholder={
          draft
            ? "What should go here?"
            : combine
              ? "Optional instructions for combining…"
              : action === "Review"
                ? "What should the reviewer focus on?"
                : rewrite
                  ? "How should this change?"
                  : "Ask Amanuensis…  ⌘K"
        }
      />
      <div className="desk-row">
        <ModelPicker
          role="writer"
          value={backend}
          onChange={choose}
          until="you leave this manuscript"
          compact
          sends="the indicated scope and document context"
        />
        <button className="btn btn-primary btn-small" disabled={disabled}>
          {busy
            ? "Working…"
            : combine
              ? "Preview merge"
              : draft
                ? "Preview draft"
                : rewrite
                  ? "Preview edit"
                  : action === "Review"
                    ? "Get suggestions"
                    : "Ask"}
        </button>
      </div>
      <small>
        {scope === "Project"
          ? "Sends all chapter bodies in " + project
          : combine || rewrite
            ? "Includes nearby text"
            : "Sends " + scope.toLowerCase() + (action === "Ask" ? " and relevant library excerpts" : "")}{" "}
        plus description and outline.
      </small>
    </form>
  );
}
