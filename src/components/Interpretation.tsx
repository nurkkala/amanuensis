import { useEffect, useState } from "react";
import type { Packet, Interpretation } from "../../shared/investigation";
import { app, backendLabel, documentSignal } from "../lib/app";
import { access, needsConfirmation, reviewAccess } from "../lib/privacy";
import { call } from "../lib/api";
import { hash, useStore } from "../lib/store";

export function AskReader(props: Packet) {
  return <Reader key={hash(JSON.stringify(props))} {...props} />;
}

function Reader({ question, focus, facts }: Packet) {
  const [query, set] = useState(question);
  const [active, start] = useState<AbortController>();
  const [answer, show] = useState<Interpretation>();
  const [error, fail] = useState("");
  const settings = useStore(app, (s) => s.settings);
  const trust = useStore(access, (s) => s.trust);
  const unconfirmed = needsConfirmation(settings, "writer", undefined, trust);
  useEffect(() => () => active?.abort(), [active]);
  async function ask() {
    if (active || !query.trim()) return;
    if (unconfirmed) return reviewAccess();
    const controller = new AbortController();
    const signal = documentSignal(controller.signal);
    start(controller);
    fail("");
    show(undefined);
    try {
      show(
        await call<Interpretation>(
          "POST",
          "/api/investigate",
          { question: query, focus: focus.slice(0, 500), facts },
          signal,
        ),
      );
    } catch (err) {
      if (!signal.aborted) fail((err as Error).message);
    } finally {
      start(undefined);
    }
  }
  return (
    <details className="desk-reader">
      <summary>Ask a model about these findings</summary>
      <p>
        {backendLabel("writer")} can request up to three of the reads below. Each round includes the question,
        focus and previous results. No web search or edits.
      </p>
      <textarea
        className="input"
        aria-label="Question about findings"
        rows={3}
        maxLength={1200}
        disabled={!!active}
        value={query}
        onChange={(e) => set(e.target.value)}
      />
      <details>
        <summary>Review available material</summary>
        <p>{focus.slice(0, 500)}</p>
        {facts.map((f) => (
          <div key={f.tool}>
            <strong>{f.tool}</strong>
            <p style={{ whiteSpace: "pre-wrap" }}>{f.result}</p>
          </div>
        ))}
      </details>
      {unconfirmed && <p>Nothing sent. Confirm control of this model before asking.</p>}
      {active ? (
        <button className="btn btn-small" onClick={() => active.abort()}>
          Stop reading
        </button>
      ) : (
        <button disabled={!query.trim()} className="btn btn-small" onClick={() => void ask()}>
          {unconfirmed ? "Review model access" : "Ask about findings"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {answer && (
        <div role="status">
          <p style={{ whiteSpace: "pre-wrap" }}>{answer.answer}</p>
          <small>Reads · {answer.used.join(" → ")}</small>
        </div>
      )}
      <button className="desk-back" onClick={() => app.set({ tab: "scenes" })}>
        Behind the scenes
      </button>
    </details>
  );
}
