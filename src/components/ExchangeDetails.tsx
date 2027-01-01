import { useState } from "react";
import type { TraceEntry } from "../../shared/schemas";
import { useTraceDetail } from "../lib/useTraceDetail";

function Payload({ id }: { id: string }) {
  const { entry: e, unavailable } = useTraceDetail(id);
  if (unavailable) return <p>Exchange no longer available.</p>;
  if (!e) return <p>Loading exchange…</p>;
  const input =
    e.stdin ||
    [e.system, e.prompt, e.messages?.map((m) => m.role + " · " + m.content).join("\n\n")]
      .filter(Boolean)
      .join("\n\n") ||
    e.command ||
    e.step;
  const output = e.result !== undefined ? JSON.stringify(e.result, null, 2) : e.output || e.raw;
  return (
    <>
      {e.endpointOrigin && <p>Endpoint · {e.endpointOrigin}</p>}
      <h4>Recorded input</h4>
      <pre>{input}</pre>
      <h4>Returned</h4>
      <pre>{output || (e.status === "running" ? "Waiting for output…" : "No output recorded")}</pre>
      {e.error && <p>{e.error}</p>}
    </>
  );
}
export function ExchangeDetails({ entry: e }: { entry: TraceEntry }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {e.kind === "model" && (
        <p>
          <b>{[e.backendLabel || e.backendKind, e.model].filter(Boolean).join(" · ")}</b>
          <br />
          {e.destination === "Demo"
            ? "Simulated locally. No LLM."
            : e.destination === "Local model"
              ? "Local endpoint confirmed by you."
              : e.destination === "External model"
                ? "Treated as external under your model access settings."
                : "Model location unknown."}
          {e.web && " Built-in web access enabled. Individual lookups may be invisible to the app."}
        </p>
      )}
      <details onToggle={(ev) => setOpen(ev.currentTarget.open)}>
        <summary>Inputs and output</summary>
        {open && <Payload id={e.id} />}
      </details>
    </>
  );
}
