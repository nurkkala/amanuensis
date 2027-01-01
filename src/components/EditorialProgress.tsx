import { counted } from "../../shared/counts";
import { watcher } from "../lib/amanuensis";
import { app, backendLabel } from "../lib/app";
import { reviewProgress } from "../lib/editorial";
import { reviewAccess } from "../lib/privacy";
import { hideMarkdown } from "./MarkdownView";
import { useStore } from "../lib/store";
import type { Range } from "../lib/workspace";
import "../styles/editorial.css";

export function ReviewNow({ scope, ranges }: { scope: string; ranges?: Range[] }) {
  const busy = useStore(reviewProgress, (s) => s.manual && (s.phase === "reading" || s.phase === "paused"));
  return (
    <button
      type="button"
      className="review-now"
      disabled={!ranges?.length || busy}
      title={"Read " + scope.toLowerCase() + " again for editorial notes · " + backendLabel("watcher")}
      onClick={() => ranges && watcher.queue.now(scope, ranges)}
    >
      Review now
    </button>
  );
}

// The assistant and the closed-panel fallback share one progress store.
export function EditorialProgress({
  count,
  open,
  reveal,
}: {
  count?: number;
  open?: boolean;
  reveal?: () => void;
}) {
  const { phase, scope, total, done, detail } = useStore(reviewProgress, (s) => s);
  const settings = useStore(app, (s) => s.settings);
  const checking = useStore(app, (s) => s.activity.checking);
  const active = phase === "reading" || phase === "waiting";
  const off = settings?.offline || settings?.watch.mode === "off";
  if (phase === "off" && count === undefined && !checking) return null;
  const label = <>Editorial notes {count !== undefined && <b>{count}</b>}</>;
  return (
    <div className="editorial-progress" data-phase={phase} role="region" aria-label="Editorial review">
      {open ? (
        <strong>{label}</strong>
      ) : (
        <button
          className="editorial-open"
          title="Open all manuscript annotations"
          onClick={() => {
            hideMarkdown();
            app.set({ tab: "margin", focus: false, preview: false });
            reveal?.();
          }}
        >
          {label} {count !== undefined && <span className="notes-total">total</span>}{" "}
          <span aria-hidden="true">›</span>
        </button>
      )}
      {checking > 0 && <span role="status">Checking {counted(checking, "claim")}…</span>}
      {phase === "off" ? (
        <span className="watch-mode" role="status" title={backendLabel("watcher")}>
          Watching off
        </span>
      ) : (
        <>
          <span className="editorial-count" title={backendLabel("watcher")}>
            {scope === "Document" ? "Manuscript" : scope}
            <progress aria-label="Paragraphs reviewed" max={Math.max(total, 1)} value={done} />
            {done} of {total}
          </span>
          <span className="review-detail" role="status" title={detail}>
            {detail}
            {phase === "done" && off ? " · Watching off" : ""}
          </span>
          {phase === "blocked" && <button onClick={reviewAccess}>Review model access</button>}
          {active && <button onClick={watcher.queue.pause}>Pause</button>}
          {(phase === "paused" || (phase === "cancelled" && !off) || phase === "error") && (
            <button onClick={watcher.queue.resume}>
              {phase === "error" ? "Retry" : phase === "cancelled" ? "Resume watching" : "Resume"}
            </button>
          )}
          {(active || phase === "paused" || phase === "error") && (
            <button onClick={watcher.queue.cancel}>Cancel</button>
          )}
        </>
      )}
    </div>
  );
}
