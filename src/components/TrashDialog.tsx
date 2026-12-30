import { useEffect, useState } from "react";
import { tally } from "../../shared/counts";
import type { TrashItem } from "../../shared/safety";
import { toast } from "../lib/app";
import { safetyApi } from "../lib/safety-api";
import { openDialog, Spinner } from "./common";
import { whenText } from "./SafetyBars";

/** Shows deleted documents; resolves with the id of the one restored, if any. */
export const openTrash = () => openDialog<string>({ title: "Trash", body: (close) => <Trash close={close} /> });

function Trash({ close }: { close: (id: string) => void }) {
  const [items, setItems] = useState<TrashItem[] | null>(null);
  useEffect(() => {
    safetyApi
      .trash()
      .then(setItems)
      .catch((err: Error) => {
        setItems([]);
        toast(err.message);
      });
  }, []);
  const restore = (t: TrashItem) =>
    safetyApi
      .untrash(t.id)
      .then(close)
      .catch((err: Error) => toast(err.message));
  return (
    <div className="modal-body">
      {!items && <Spinner />}
      {items?.length === 0 && <p className="muted">The trash is empty.</p>}
      {items?.map((t) => (
        <div key={t.id} className="trash-item">
          <div className="grow">
            <div>{t.title}</div>
            <div className="muted small">
              {tally(t.words, "word")} · deleted {whenText(t.deletedAt)}
            </div>
          </div>
          <button className="btn btn-small" onClick={() => void restore(t)}>
            Restore
          </button>
        </div>
      ))}
      {!!items?.length && <p className="muted small">Restoring brings back a document's images, notes and history too. To delete for good, empty documents/.trash yourself.</p>}
    </div>
  );
}
