import { useState, type ReactNode } from "react";
import { app, reportError, toast } from "../lib/app";
import { abandonDocument, currentMarkdown, discardDraft, safety, sync, useDraft as recoverDraft, useTheirs as takeTheirs } from "../lib/saving";
import { useStore } from "../lib/store";
import { openDialog } from "./common";
import { DiffView } from "./DiffView";

/** Says so, and lets the author choose, when the file changed elsewhere or unsaved text was found. */
export function SafetyBars() {
  const conflict = useStore(safety, (s) => s.conflict);
  const recovery = useStore(safety, (s) => s.recovery);
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      reportError(err);
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const keepMine = () =>
    run(async () => {
      const gone = conflict?.deleted;
      if (await sync.keepMine()) toast(gone ? "Saved again" : "Kept yours. The other version is in History.");
    });
  const chooseTheirs = () => run(async () => (await takeTheirs()) && toast("Using the other version. Yours is in History."));
  const restoreDraft = () => recovery && run(() => recoverDraft(recovery));
  const discard = () => recovery && run(() => discardDraft(recovery));

  if (conflict?.deleted)
    return (
      <Bar title="This document was moved or deleted outside this tab" text="Its text is still here, but nothing is being saved.">
        <button className="btn btn-small btn-primary" disabled={busy} onClick={keepMine}>
          Save it again
        </button>
        <button
          className="btn btn-small"
          disabled={busy}
          onClick={() => {
            abandonDocument();
            app.set({ docId: null });
          }}
        >
          Close it
        </button>
      </Bar>
    );
  if (conflict)
    return (
      <Bar title="This document was changed elsewhere" text="You have edits here that the other version doesn't. Nothing more is saved until you choose, and History keeps the version you don't pick.">
        <button className="btn btn-small btn-primary" disabled={busy} onClick={keepMine}>
          Keep mine
        </button>
        <button className="btn btn-small" disabled={busy} onClick={chooseTheirs}>
          Use theirs
        </button>
        <button
          className="btn btn-small btn-ghost"
          onClick={async () => {
            const pick = await compare("Compare versions", currentMarkdown(), conflict.markdown, "Struck-through text is only in yours; highlighted text is only in theirs.", ["Keep mine", "Use theirs"]);
            if (pick === 0) await keepMine();
            if (pick === 1) await chooseTheirs();
          }}
        >
          Compare
        </button>
      </Bar>
    );
  if (recovery)
    return (
      <Bar title={`Unsaved changes from ${whenText(recovery.at)} were found in this browser`} text="They hadn't reached the file when the document was last closed.">
        <button className="btn btn-small btn-primary" disabled={busy} onClick={restoreDraft}>
          Restore them
        </button>
        <button
          className="btn btn-small"
          onClick={async () => {
            const pick = await compare("Unsaved changes", currentMarkdown(), recovery.markdown, "Highlighted text is in the unsaved changes; struck-through text is only in the document now.", ["Restore them", "Discard"]);
            if (pick === 0) await restoreDraft();
            if (pick === 1) await discard();
          }}
        >
          Compare
        </button>
        <button className="btn btn-small btn-ghost" disabled={busy} onClick={discard}>
          Discard
        </button>
      </Bar>
    );
  return null;
}

function Bar({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="safety-bar" role="alert">
      <div className="grow">
        <div className="safety-title">{title}</div>
        <div className="small safety-text">{text}</div>
      </div>
      <div className="row">{children}</div>
    </div>
  );
}

function compare(title: string, before: string, after: string, legend: string, choices: [string, string]) {
  return openDialog<number>({
    title,
    wide: true,
    body: (close) => (
      <div className="modal-body">
        <p className="muted small">{legend}</p>
        <DiffView before={before} after={after} empty="The two versions say the same." />
        <div className="modal-actions">
          <button className="btn" onClick={() => close(null)}>
            Decide later
          </button>
          {choices.map((c, i) => (
            <button key={c} className="btn" onClick={() => close(i)}>
              {c}
            </button>
          ))}
        </div>
      </div>
    ),
  });
}

/** "today, 14:05", "yesterday, 09:30", "12 May, 16:20". */
export function whenText(at: number, now = new Date()) {
  const d = new Date(at);
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days === 0) return `today, ${time}`;
  if (days === 1) return `yesterday, ${time}`;
  return `${d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" })}, ${time}`;
}
