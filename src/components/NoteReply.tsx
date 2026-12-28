import { useState } from "react";
import type { Annotation } from "../editor/annotations";
import { dismiss, replyToNote } from "../lib/amanuensis";
import { Markdown, Spinner } from "./common";

/** The conversation about a margin note, and a place to add to it. */
export function NoteReply({ anno, onDone }: { anno: Annotation; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const send = () => {
    if (!text.trim() || anno.replying) return;
    void replyToNote(anno, text);
    setText("");
  };
  const thread = anno.thread ?? [];
  if (!open && !thread.length && !anno.replyError)
    return (
      <button className="btn btn-small btn-ghost note-reply-open" onClick={() => setOpen(true)}>
        Reply
      </button>
    );
  return (
    <div className="note-thread">
      {thread.map((t, i) => (
        <div key={i} className={`note-turn note-${t.role}`}>
          {t.role === "user" ? t.content : <Markdown text={t.content} />}
        </div>
      ))}
      {anno.replying && (
        <div className="working">
          <Spinner /> Thinking it over…
        </div>
      )}
      {anno.replyError && <div className="error-box">{anno.replyError}</div>}
      {anno.withdrawn && !anno.replying && (
        <button className="btn btn-small" onClick={() => (dismiss(anno), onDone?.())}>
          Remove this note
        </button>
      )}
      <textarea
        className="input"
        rows={2}
        autoFocus={open}
        value={text}
        disabled={anno.replying}
        placeholder="Disagree, ask why, or ask for other wording…"
        aria-label="Reply to this note"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          send();
        }}
      />
      <div className="card-actions">
        <button className="btn btn-small" disabled={!text.trim() || anno.replying} onClick={send}>
          Send
        </button>
      </div>
    </div>
  );
}
