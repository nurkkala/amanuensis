import { Cited } from "./Cited";
import { useEffect, useRef, useState } from "react";
import type { Packet, Interpretation, ReadName } from "../../shared/investigation";
import { app, backendLabel, documentSignal } from "../lib/app";
import { access, needsConfirmation, reviewAccess } from "../lib/privacy";
import { askAboutFindings } from "../lib/api";
import { hash, useStore } from "../lib/store";
import { queryFlow, type Check, type Round, readNames as names } from "../lib/queryFlow";

type ReaderProps = { check: Check; question?: string; focus?: string };
export function AskReader(props: ReaderProps) {
  const writer = useStore(app, (s) => s.settings?.roles.writer);
  return <Reader key={hash(JSON.stringify([writer, props]))} {...props} />;
}

function Reader({ check, question = check.question, focus = check.focus }: ReaderProps) {
  const { facts } = check;
  const previous = useRef<Round[]>([]);
  const panel = useRef<HTMLDetailsElement>(null);
  const [query, set] = useState(question);
  const [active, start] = useState<AbortController>();
  const [thread, show] = useState<(Interpretation & { question: string })[]>([]);
  const [maximum, restrict] = useState(facts.length);
  const [excluded, exclude] = useState<ReadName[]>([]);
  const offered = facts.filter((f) => !excluded.includes(f.tool));
  const limit = Math.min(maximum, offered.length);
  const history = thread.map(({ question, answer }) => ({ question, answer: answer.slice(0, 4000) }));
  const [error, fail] = useState("");
  const settings = useStore(app, (s) => s.settings);
  const trust = useStore(access, (s) => s.trust);
  const unconfirmed = needsConfirmation(settings, "writer", undefined, trust);
  useEffect(() => () => active?.abort(), [active]);
  function clearThread() {
    const current = queryFlow.get().current;
    if (current?.kind === "request" && current.context && previous.current.some((r) => r.id === current.id)) {
      queryFlow.set({ current: { kind: "local", ...check, recheck: false } });
    }
    previous.current = [];
    show([]);
  }
  async function ask() {
    if (active || !limit || !query.trim()) return;
    if (unconfirmed) return;
    const controller = new AbortController();
    const signal = documentSignal(controller.signal);
    start(controller);
    fail("");

    try {
      const packet: Packet = {
        question: query,
        focus: focus.slice(0, 500),
        facts: offered,
        ...(limit < offered.length && { limit }),
        ...(history.length && { history }),
      };
      const reply = await askAboutFindings(packet, signal, { check, previous: previous.current });
      const flow = queryFlow.get().current;
      if (flow?.kind === "request" && flow.round?.reply === reply) {
        previous.current = [...previous.current, flow.round].slice(-3);
      }
      if (!signal.aborted) {
        show([...thread, { ...reply, question: query }].slice(-3));
        set("");
      }
    } catch (err) {
      if (!signal.aborted) fail((err as Error).message);
    } finally {
      start(undefined);
    }
  }
  return (
    <>
      <details className="desk-reader" ref={panel}>
        <summary>Ask a model about these findings</summary>
        <p>
          {backendLabel("writer")} can request up to {limit} {limit === 1 ? "result" : "results"}, one per round.
          Each call includes the question, focus and results so far. No web search or edits.
        </p>
        {offered.length > 1 && (
          <label>
            Maximum reads per question{" "}
            <select disabled={!!active} value={limit} onChange={(e) => restrict(Number(e.target.value))}>
              {offered.map((_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </label>
        )}
        {thread.map((turn, i) => (
          <div key={i} role="status">
            <strong>{turn.question}</strong>
            <p style={{ whiteSpace: "pre-wrap" }}>
              <Cited text={turn.answer} />
            </p>
            <small>Reads · {turn.used.join(" → ")}</small>
          </div>
        ))}
        {!!thread.length && (
          <p>
            Follow-ups include the last three exchanges shown here, up to 4,000 characters per answer.{" "}
            <button
              disabled={!!active}
              className="desk-back"
              onClick={() => {
                clearThread();
                set(question);
                fail("");
              }}
            >
              Start fresh
            </button>
          </p>
        )}
        <textarea
          placeholder="Ask a follow-up about these findings…"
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
          {facts.length > 1 && (
            <p>
              Only checked results are available. Review the text itself for private material. Changing this list
              clears prior answers here.
            </p>
          )}
          {facts.map((f) => (
            <div key={f.tool}>
              <label>
                {facts.length > 1 && (
                  <input
                    type="checkbox"
                    disabled={!!active}
                    checked={!excluded.includes(f.tool)}
                    onChange={(e) => {
                      exclude(e.target.checked ? excluded.filter((x) => x !== f.tool) : [...excluded, f.tool]);
                      clearThread();
                    }}
                  />
                )}{" "}
                <strong>{names[f.tool]}</strong>
              </label>
              <p style={{ whiteSpace: "pre-wrap" }}>{f.result}</p>
            </div>
          ))}
        </details>
        {!limit && <p>Choose at least one result to ask about.</p>}
      </details>
      <div className={"desk-reader-controls" + (unconfirmed ? " needs-access" : "")}>
        {unconfirmed && (
          <div className="desk-permission" role="status">
            <strong>Local model access required</strong>
            <br />
            Nothing sent. Confirm that you control {unconfirmed.model} before asking.
          </div>
        )}
        <div className="desk-reply-actions">
          {active ? (
            <button className="btn btn-small" onClick={() => active.abort()}>
              Stop reading
            </button>
          ) : unconfirmed ? (
            <button
              className="btn btn-small"
              onClick={(event) => {
                // Leave the question ready for review after the dialog. Only Ask sends it.
                if (panel.current) panel.current.open = true;
                event.currentTarget.scrollIntoView({ block: "nearest" });
                reviewAccess();
              }}
            >
              Review model access
            </button>
          ) : (
            <button disabled={!limit || !query.trim()} className="btn btn-small" onClick={() => void ask()}>
              {thread.length ? "Ask follow-up" : "Ask about findings"}
            </button>
          )}
          <button className="desk-back" onClick={() => app.set({ tab: "scenes" })}>
            Behind the scenes
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
    </>
  );
}
