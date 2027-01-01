import { pillHeadings } from "../editor/pills";
import { app } from "../lib/app";
import { useStore } from "../lib/store";
import { useEditorTick } from "./Assistant";
import type { ContentsState } from "./useContents";

export function CurrentLocation({ contents }: { contents: ContentsState }) {
  const editor = useEditorTick();
  const meta = useStore(app, (s) => s.meta);
  if (!editor) return null;
  const { doc, selection } = editor.state;
  const here = pillHeadings(editor.state).findLast((h) => h.pos <= selection.from);
  const label = here?.write || "Start";
  const title = (here && doc.nodeAt(here.pos)?.textContent) || meta.title;
  return (
    <button
      className="current-location"
      onClick={contents.toggle}
      aria-label={"Current location · " + label + " · " + title}
      aria-expanded={contents.open}
      title={label + " · " + title + " — Toggle Contents"}
    >
      <strong className="location-pill" data-section-tone={here?.tone}>
        {label}
      </strong>
      {title !== label && <span>{title}</span>}
    </button>
  );
}
