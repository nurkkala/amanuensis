import { lazy, Suspense } from "react";
import { openDialog } from "./common";
import { app } from "../lib/app";
import type { TraceTab } from "./Workshop";
const TracePanel = lazy(() => import("./Workshop"));
const EvidenceMap = lazy(() => import("./EvidenceMap"));
export function trace(initial?: TraceTab, heading?: number, variable?: string, outcome?: string, concept?: string, brief?: string) {
  const guard = { dirty: false };
  void openDialog({
    title: initial==="Atlas"?"Connections":initial ?? "Manuscript",
    wide: true,
    canDismiss: () => !guard.dirty || window.confirm("Discard unsaved Trace edits?"),
    body: (close) => (
      <Suspense fallback="Opening…">
        <TracePanel {...{ initial, heading, variable, outcome, concept, brief, guard }} close={() => close(null)} />
      </Suspense>
    ),
  }).then(() => window.dispatchEvent(new Event("am-trace-update")));
}
export function evidence(initial = "All", pos?: number) {
  void openDialog({
    title: initial==="All" ? "Evidence" : initial,
    wide: true,
    body: (close) => (
      <Suspense fallback="Opening…">
        <EvidenceMap initial={initial} pos={pos} close={() => close(null)} />
      </Suspense>
    ),
  });
}
export function publish() {
  const id = app.get().docId;
  if (id)
    void import("./ExportDialog").then((m) => {
      if (app.get().docId === id) void m.openExport(id);
    });
}
