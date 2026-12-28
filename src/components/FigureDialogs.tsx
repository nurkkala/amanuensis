import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { figureHandlers } from "../editor/figure";
import { addPictures, altRequest, insertPicture, setAltText } from "../lib/authoring";
import { drawFigure, svgUrl, type DrawnFigure } from "../lib/figures";
import { openDialog, Spinner } from "./common";

/** Choose a picture from this computer, or link to one on the web. */
export async function insertImageDialog(editor: Editor) {
  const at = editor.state.selection.to;
  const chosen = await openDialog<File[] | string>({ title: "Add a picture", body: (close) => <ImageBody close={close} /> });
  if (!chosen) return;
  const pos = Math.min(at, editor.state.doc.content.size);
  if (typeof chosen === "string") insertPicture(editor, chosen, pos);
  else await addPictures(editor, chosen, pos);
  editor.commands.focus();
}

function ImageBody({ close }: { close: (v: unknown) => void }) {
  const [url, setUrl] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const take = (files: FileList | null) => {
    const pictures = [...(files ?? [])];
    if (pictures.length) close(pictures);
  };
  const link = /^https?:\/\/\S+$/i.test(url.trim()) ? url.trim() : "";
  return (
    <div className="modal-body">
      <div
        className={`image-drop ${over ? "over" : ""}`}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          take(e.dataTransfer.files);
        }}
      >
        <button className="btn btn-primary" autoFocus onClick={() => input.current?.click()}>
          Choose a file…
        </button>
        <span className="muted small">or drop it here. You can also paste or drop pictures straight into the text.</span>
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => take(e.target.files)} />
      </div>
      <label className="field-label" htmlFor="image-url">
        Or link to one on the web
      </label>
      <input id="image-url" className="input" value={url} placeholder="https://…" onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && link && close(link)} />
      <div className="modal-actions">
        <span className="grow" />
        <button className="btn" onClick={() => close(null)}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!link} onClick={() => close(link)}>
          Add link
        </button>
      </div>
    </div>
  );
}

figureHandlers.alt = async (editor, pos) => {
  const { current, suggest } = altRequest(editor, pos);
  const alt = await openDialog<string>({ title: "Alt text", body: (close) => <AltBody current={current} suggest={suggest} close={close} /> });
  if (alt !== null) setAltText(editor, pos, alt);
};

function AltBody({ current, suggest, close }: { current: string; suggest: () => Promise<string>; close: (v: unknown) => void }) {
  const [text, setText] = useState(current);
  const [state, setState] = useState<"" | "working" | string>("");
  return (
    <div className="modal-body">
      <p className="muted small">What the picture shows, for people who can't see it. Without it, the caption is read out.</p>
      <textarea className="input" rows={3} autoFocus value={text} aria-label="Alt text" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && close(text)} />
      {state && state !== "working" && <p className="error-box">{state}</p>}
      <div className="modal-actions">
        <button
          className="btn"
          disabled={state === "working"}
          title="Amanuensis can't see the picture: it works from the text around it"
          onClick={() => {
            setState("working");
            suggest().then(
              (t) => (setText(t), setState("")),
              (err: Error) => setState(err.message),
            );
          }}
        >
          {state === "working" ? <Spinner /> : "Suggest from the text"}
        </button>
        <span className="grow" />
        <button className="btn" onClick={() => close(null)}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={() => close(text)}>
          Save
        </button>
      </div>
    </div>
  );
}

/** A figure drawn from its source, such as in a proposal. */
export function Figure({ language, source, caption, theme }: { language: string; source: string; caption?: string; theme: "light" | "dark" }) {
  const [drawn, setDrawn] = useState<DrawnFigure | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    drawFigure(language, source, theme).then(
      (d) => current && (setDrawn(d), setError("")),
      (err: Error) => current && setError(err.message),
    );
    return () => {
      current = false;
    };
  }, [language, source, theme]);
  return (
    <figure className="figure-preview">
      {drawn && <img src={svgUrl(drawn.svg)} alt={caption || "Diagram"} style={{ width: drawn.width }} />}
      {error && <div className="error-box">{error}</div>}
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
