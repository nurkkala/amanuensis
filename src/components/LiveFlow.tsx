import { useContext, useEffect, useId, useRef, useState } from "react";
import { ReactFlow, MarkerType, Position, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { TraceEntry } from "../../shared/schemas";
import type { ReadName } from "../../shared/investigation";
import { queryFlow, readNames, type QueryFlow } from "../lib/queryFlow";
import { traceStore } from "../lib/trace";
import { useStore } from "../lib/store";
import { app } from "../lib/app";
import { Cited, CitationContext } from "./Cited";
import { openDialog } from "./common";
import "../styles/liveFlow.css";

interface Context {
  title: string;
  choices: { name: string; question: string; access: string }[];
  preview?: { question: string; scope: string; route: string; access: string };
}
type Step = { label: string; detail: string; entry?: TraceEntry };
type Diagram = { caption: string; steps: Step[]; layout: "choices" | "check" | "sequence"; tentative?: boolean };
const status = { running: "Running", done: "Done", aborted: "Stopped", error: "Failed" };

function diagram(
  { title, choices, preview }: Context,
  flow: QueryFlow | undefined,
  entries: TraceEntry[],
): Diagram {
  if (preview && !(flow?.kind === "request" && flow.status === "running")) {
    return {
      caption: "Preview · Nothing sent",
      tentative: true,
      layout: "sequence",
      steps: [
        { label: "Question", detail: preview.question },
        { label: preview.route, detail: preview.access + " · " + preview.scope },
      ],
    };
  }
  if (!flow)
    return {
      caption: "Available here · Click a tool for its question",
      layout: "choices",
      tentative: true,
      steps: [
        { label: "Passage", detail: title },
        ...choices.map(({ name, question, access }) => ({ label: name, detail: question + "\n" + access })),
      ],
    };
  if (flow.kind === "route")
    return {
      caption: "Routed to tool",
      layout: "sequence",
      steps: [
        { label: "Question", detail: flow.question },
        { label: flow.label, detail: "This shows the chosen tool. Any model request appears separately." },
      ],
    };
  if (flow.kind === "local") {
    return {
      caption: (flow.recheck ? "Rechecked" : "Local") + " · " + flow.label,
      layout: "check",
      steps: [
        { label: "Question", detail: flow.question + "\n" + flow.focus },
        ...flow.facts.map((f) => ({ label: readNames[f.tool], detail: f.result })),
        { label: "Answer", detail: flow.answer },
      ],
    };
  }
  const calls = entries.filter((e) => e.flowId === flow.id);
  const order = calls.length
    ? flow.investigation
      ? "Read sequence"
      : calls.length === 1 && calls[0].kind === "model"
        ? "1 model call"
        : "Start order"
    : flow.status === "running"
      ? "Waiting for activity"
      : "No exchanges recorded";
  return {
    caption: status[flow.status] + " · " + order,
    layout: "sequence",
    steps: [
      { label: flow.label, detail: flow.question },
      ...calls.map((entry) => {
        const label =
          entry.kind === "model"
            ? entry.destination || "Model"
            : entry.kind === "search"
              ? "Search"
              : readNames[entry.step as ReadName] || "Page read";
        const detail = [
          entry.step,
          entry.backendLabel,
          entry.model,
          status[entry.status],
          entry.endedAt ? entry.endedAt - entry.startedAt + " ms" : "",
        ]
          .filter(Boolean)
          .join(" · ");
        return { label, detail, entry };
      }),
    ],
  };
}

// Keep labels at reading size in a narrow pane. Checks fan out to their
// findings, while exchanges wrap in start order, reversing every other row.
function layout(
  { steps, layout, tentative }: Diagram,
  width: number,
  selected: Step | undefined,
  choose: (step: Step) => void,
) {
  const nodes: Node[] = [],
    edges: Edge[] = [];
  const chain = layout === "sequence";
  const result = layout === "check";
  const last = steps.length - 1;
  const rows = chain ? Math.ceil(steps.length / 2) : Math.max(1, last - Number(result));
  const height = chain ? rows * 62 - 14 : rows * 44;
  const side = chain ? (width - 40) / 2 : Math.min(104, Math.round(width * (result ? 0.223 : 0.38)));
  const { Left, Right, Top, Bottom } = Position;
  steps.forEach((step, i) => {
    const row = Math.floor(i / 2);
    const end = result && i === last;
    const middle = !chain && i > 0 && !end;
    const onRight = chain ? (row + i) % 2 === 1 : end;
    const w = middle ? width - (result ? 2 : 1) * (side + 22) - 8 : side;
    const x = middle ? side + 26 : onRight ? width - w - 4 : 4;
    const y = chain ? row * 62 + 3 : middle ? (i - 1) * 44 + 3 : height / 2 - 19;
    const id = step.entry?.id ?? String(i);
    const sourcePosition = chain && i % 2 ? Bottom : onRight ? Left : Right;
    const targetPosition = chain && i % 2 === 0 ? Top : onRight || !chain ? Left : Right;
    const state = step.entry?.status;
    nodes.push({
      id,
      type:
        i === 0 ? "input" : chain ? (i === last ? "output" : "default") : middle && result ? "default" : "output",
      position: { x, y },
      sourcePosition,
      targetPosition,
      className: state ?? "",
      style: { width: w, height: chain ? 42 : 38 },
      data: {
        label: (
          <button
            type="button"
            className="nodrag"
            title={step.label}
            aria-pressed={selected === step}
            onClick={() => choose(step)}
          >
            <span>{step.label}</span>
            {state && <small>{status[state]}</small>}
          </button>
        ),
      },
    });
    const link = (source: string, target: string) =>
      edges.push({
        id: source + "-" + target,
        source,
        target,
        type: chain ? "straight" : "default",
        animated: state === "running",
        style: { stroke: "var(--accent)", strokeWidth: 1.45, strokeDasharray: tentative ? "4 3" : undefined },
        markerEnd: { type: MarkerType.ArrowClosed, color: "var(--accent)", width: 13, height: 13 },
      });
    if (chain && i) link(nodes[i - 1].id, id);
    if (middle) {
      link("0", id);
      if (result) link(id, String(last));
    }
  });
  return { nodes, edges, height };
}

export default function LiveFlow({ close, ...context }: Context & { close?: () => void }) {
  const id = useId();
  const citations = useContext(CitationContext);
  const flow = useStore(queryFlow, (s) => s.current);
  const entries = useStore(traceStore, (s) => s.entries);
  const frame = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(340);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) resize(Math.floor(entry.contentRect.width));
    });
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);
  const model = diagram(context, flow, entries);
  const [picked, pick] = useState<{ flow?: QueryFlow; label: string; id?: string }>();
  const selected =
    picked && (picked.flow === flow || picked.id)
      ? model.steps.find((s) => s.label === picked.label && s.entry?.id === picked.id)
      : undefined;
  const { nodes, edges, height } = layout(model, Math.max(304, width), selected, (s) =>
    pick(selected === s ? undefined : { flow, label: s.label, id: s.entry?.id }),
  );
  const exchange = selected?.entry;
  return (
    <section className={"live-flow" + (close ? " expanded" : "")} aria-label="Query flow">
      <div className="live-caption">
        <strong role="status">{model.caption}</strong>
        {!close && (
          <button
            className="desk-back"
            onClick={() =>
              openDialog({
                title: "Live flow",
                wide: true,
                body: (done) => (
                  <CitationContext.Provider value={citations}>
                    <LiveFlow {...context} close={() => done(null)} />
                  </CitationContext.Provider>
                ),
              })
            }
          >
            Expand ↗
          </button>
        )}
      </div>
      <div ref={frame} className="live-diagram">
        <div style={{ height, minWidth: 304 }}>
          <ReactFlow
            id={id}
            nodes={nodes}
            edges={edges}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            panOnDrag={false}
            zoomOnScroll={false}
            zoomOnDoubleClick={false}
            zoomOnPinch={false}
            preventScrolling={false}
            proOptions={{ hideAttribution: true }}
          />
        </div>
      </div>
      {selected && (
        <div className="live-detail">
          <button className="desk-back" onClick={() => pick(undefined)} aria-label="Close step details">
            ×
          </button>
          <strong>{selected.label}</strong>
          {exchange && (
            <button
              className="desk-back"
              onClick={() => {
                close?.();
                traceStore.set({ selectedId: exchange.id, follow: false });
                app.set({ tab: "scenes" });
              }}
            >
              Inspect exchange ↗
            </button>
          )}
          <div>
            <Cited text={selected.detail} />
          </div>
        </div>
      )}
    </section>
  );
}
