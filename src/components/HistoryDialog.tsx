import { useCallback, useEffect, useState } from "react";
import { tally } from "../../shared/counts";
import type { VersionInfo, VersionKind } from "../../shared/safety";
import { reportError, toast } from "../lib/app";
import { safetyApi } from "../lib/safety-api";
import { currentMarkdown, restoreVersion, saveNow, sync } from "../lib/saving";
import { openDialog, promptText, Spinner } from "./common";
import { DiffView } from "./DiffView";
import { whenText } from "./SafetyBars";

const WHY: Record<VersionKind, string> = {
  auto: "Kept while editing",
  named: "Named version",
  cut: "Before a large deletion",
  restore: "Before restoring a version",
  mine: "Yours, from a conflict",
  theirs: "The other version, from a conflict",
  outside: "Before a change made elsewhere",
  ai: "Before a change by Amanuensis",
  draft: "Discarded unsaved changes",
  replaced: "Before it was overwritten",
};

export async function openHistory() {
  const id = sync.id;
  if (!id) return;
  await saveNow();
  await openDialog({ title: "History", wide: true, body: (close) => <History docId={id} close={() => close(null)} /> });
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function History({ docId, close }: { docId: string; close: () => void }) {
  const [versions, setVersions] = useState<VersionInfo[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState<{ id: string; markdown: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const now = currentMarkdown();

  const refresh = useCallback(() =>
    safetyApi
      .versions(docId)
      .then((list) => {
        setVersions(list);
        setPicked((p) => p ?? list[0]?.id ?? null);
      })
      .catch((err) => {
        setVersions([]);
        reportError(err);
      }), [docId]);
  useEffect(() => void refresh(), [refresh]);
  useEffect(() => {
    if (!picked) return;
    let live = true;
    safetyApi
      .version(docId, picked)
      .then((markdown) => live && setText({ id: picked, markdown }))
      .catch(reportError);
    return () => {
      live = false;
    };
  }, [docId, picked]);

  const name = async () => {
    const title = await promptText("Save a named version", { placeholder: "e.g. Draft sent to reviewers" });
    if (!title) return;
    try {
      // Name what's on screen, even if it couldn't be saved to the file.
      await safetyApi.keep(docId, "named", currentMarkdown(), title);
      await refresh();
      toast("Version saved");
    } catch (err) {
      toast((err as Error).message);
    }
  };
  const restore = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      await restoreVersion(picked);
      toast("Restored. What it replaced is in History.");
      close();
    } catch (err) {
      toast((err as Error).message);
      setBusy(false);
    }
  };

  const chosen = versions?.find((v) => v.id === picked);
  return (
    <div className="modal-body history">
      <div className="history-list">
        <button className="btn btn-small" onClick={() => void name()}>
          Save a named version
        </button>
        {!versions && <Spinner />}
        {versions?.length === 0 && <p className="muted small">No earlier versions yet. Amanuensis keeps one every ten minutes or so while you write, and before anything drastic.</p>}
        {versions?.map((v, i) => {
          const change = v.words - (versions[i + 1]?.words ?? v.words);
          return (
            <button key={v.id} className={`history-item ${v.id === picked ? "on" : ""}`} aria-pressed={v.id === picked} onClick={() => setPicked(v.id)}>
              <span className="history-when">{v.kind === "named" ? v.name || "Named version" : capital(whenText(v.at))}</span>
              <span className="muted small">{v.kind === "named" ? capital(whenText(v.at)) : v.name || WHY[v.kind]}</span>
              <span className="muted small">
                {tally(v.words, "word")}
                {change !== 0 && ` (${change > 0 ? "+" : "−"}${Math.abs(change).toLocaleString()})`}
              </span>
            </button>
          );
        })}
      </div>
      <div className="history-diff">
        {chosen && text?.id === chosen.id ? (
          <>
            <div className="history-head">
              <span className="muted small grow">Changes since this version: additions highlighted, removals struck through.</span>
              <button className="btn btn-small btn-primary" disabled={busy || text.markdown === now} onClick={() => void restore()}>
                Restore this version
              </button>
            </div>
            <DiffView key={chosen.id} before={text.markdown} after={now} empty="This is what the document says now." />
          </>
        ) : (
          chosen && <Spinner />
        )}
      </div>
    </div>
  );
}
