import { useLayoutEffect, useRef, useState } from "react";

// Remember the reader's position *before* a new chunk increases scrollHeight.
// Only an actual scroll or an explicit jump resumes a paused conversation.
export function useChatScroll(thread: string | undefined, content: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [paused, pause] = useState(false);
  function jump() {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
    following.current = true;
    pause(false);
  }
  useLayoutEffect(() => {
    following.current = true;
    pause(false);
    if (thread === undefined && ref.current) ref.current.scrollTop = 0;
  }, [thread]);
  useLayoutEffect(() => {
    if (thread !== undefined && following.current) jump();
  }, [thread, content]);
  function onScroll() {
    const el = ref.current;
    if (!el || thread === undefined) return;
    following.current = el.scrollHeight - el.clientHeight - el.scrollTop <= 4;
    pause(!following.current);
  }
  return {
    log: { ref, onScroll },
    button: thread !== undefined && paused && (
      <div className="chat-jump">
        <button type="button" className="btn btn-small" onClick={jump}>
          ↓ Jump to latest
        </button>
      </div>
    ),
  };
}
