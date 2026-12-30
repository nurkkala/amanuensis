// The Cite button beside a source, and what it shows once the source is cited.
import { useEditorState } from "@tiptap/react";
import { useMemo, useState } from "react";
import { locatorOf, parseLibraryUrl } from "../../shared/library";
import type { Source } from "../../shared/schemas";
import { app, editorRef } from "../lib/app";
import { isCited, isCitedAt, type Cited } from "../lib/cited";
import { library } from "../lib/library";
import { referenceOf } from "../lib/references";
import { useStore } from "../lib/store";
import { Icon, Spinner } from "./common";

export interface Citing {
  cited: boolean;
  /** Cited, and not opened again to read. */
  shut: boolean;
  busy: boolean;
  toggle: () => void;
  cite: () => void;
}

/** Worked out from the document, so undoing or deleting the citation shows here too. */
export function useCiting(source: Source, at: number | undefined, onCite?: () => unknown): Citing {
  const refs = useStore(app, (s) => s.meta.references);
  const files = useStore(library, (s) => s.files);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const what = useMemo((): Cited | null => {
    const place = parseLibraryUrl(source.url);
    if (place) {
      const file = files.find((f) => f.id === place.fileId);
      return file?.referenceId ? { key: file.referenceId, locator: locatorOf(place.where) } : null;
    }
    const ref = referenceOf(source, refs);
    return ref ? { key: ref.id } : null;
  }, [source.url, source.title, refs, files]);
  const cited = !!useEditorState({
    editor: editorRef.current,
    selector: ({ editor }) => !!editor && !!what && (at === undefined ? isCited(editor.state.doc, what) : isCitedAt(editor.state.doc, at, what)),
  });
  const cite = async () => {
    setBusy(true);
    try {
      await onCite?.();
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };
  return { cited, shut: cited && !open, busy, toggle: () => setOpen(!open), cite: () => void cite() };
}

export function CiteButton({ c, again }: { c: Citing; /** It goes in at the cursor, so it may be cited in another place too. */ again: boolean }) {
  if (c.busy)
    return (
      <button className="btn btn-small btn-ghost" disabled>
        <Spinner /> Adding…
      </button>
    );
  if (!c.cited)
    return (
      <button className="btn btn-small btn-ghost" title="Add to references and cite here" onClick={c.cite}>
        Cite
      </button>
    );
  return (
    <div className="cite-state">
      <button className="btn btn-small btn-ghost cite-done" aria-expanded={!c.shut} title={c.shut ? "Cited in the text. Click to see the passages." : "Cited in the text. Click to close."} onClick={c.toggle}>
        <Icon name="check" size={13} /> Cited
      </button>
      {!c.shut && again && (
        <button className="btn btn-small btn-ghost" title="Cite it at the cursor too" onClick={c.cite}>
          Cite again
        </button>
      )}
    </div>
  );
}
