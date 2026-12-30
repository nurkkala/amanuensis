import type { AtlasIndex } from "../lib/atlas";
import { useState } from "react";
import { Background, Controls, MarkerType, Position, ReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

export type Arc = { incoming: boolean; label: string; title: string; detail: string; inferred?: boolean; open: () => void };
export function ConceptMap({
  term,
  arcs,
  compact,
  impact,
  focus,
  pageSize,
}: {
  term: string;
  arcs: Arc[];
  compact: boolean;
  pageSize?: number;
  impact?: ReturnType<AtlasIndex["impact"]>;
  focus?: (t: string) => void;
}) {
  const [page, setPage] = useState(0);
  const size = pageSize ?? (compact ? 2 : 5);
  const start = page * size < arcs.length ? page * size : 0;
  const visible = arcs.slice(start, start + size);
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  function node(id: string, x: number, y: number, title: string, detail: string, open?: () => void) {
    const label = open ? (
      <button type="button" title={detail} className="nodrag" onClick={open}>
        {title}
      </button>
    ) : (
      <strong>{title}</strong>
    );
    nodes.push({
      id,
      position: compact ? { x: y * 1.9, y: x * 0.44 } : { x, y },
      type: impact || id === "focus" ? "default" : x < 0 ? "input" : "output",
      data: { label },
      className: id === "focus" ? "atlas-center" : "",
      sourcePosition: compact ? Position.Bottom : Position.Right,
      targetPosition: compact ? Position.Top : Position.Left,
    });
  }
  node("focus", 0, 0, term, term);
  for (const incoming of [true, false]) {
    const side = visible.filter((a) => a.incoming === incoming);
    side.forEach((a, i) => {
      const id = (incoming ? "before" : "after") + i;
      node(id, incoming ? -325 : 325, (i - (side.length - 1) / 2) * 96, a.title, a.detail, a.open);
      const source = incoming ? id : "focus",
        target = incoming ? "focus" : id;
      arrow(
        id,
        source,
        target,
        a.label,
        !!a.inferred,
        incoming ? a.title + " " + a.label + " " + term : term + " " + a.label + " " + a.title,
      );
    });
  }
  function arrow(id: string, source: string, target: string, label: string, inferred: boolean, ariaLabel: string) {
    const color = inferred ? "var(--ink-2)" : "var(--accent)";
    edges.push({
      id,
      source,
      target,
      label,
      ariaLabel,
      markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color },
      style: { stroke: color, strokeWidth: 2.2, strokeDasharray: inferred ? "6 4" : undefined },
      labelStyle: { fill: "var(--ink)", fontWeight: 600, fontSize: 13 },
      labelBgStyle: { fill: "var(--paper)" },
      labelBgPadding: [4, 2],
    });
  }
  if (impact) {
    const terms = impact.terms.slice(0, 16);
    const ids = new Map([[term, "focus"]]);
    for (const t of terms) {
      const depth = impact.distance.get(t)!;
      const layer = terms.filter((x) => impact.distance.get(x) === depth);
      const id = "term" + ids.size;
      ids.set(t, id);
      node(id, -325 * depth, (layer.indexOf(t) - (layer.length - 1) / 2) * 96, t, t, () => focus?.(t));
    }
    impact.paths.forEach((r, i) => {
      const source = ids.get(r.from),
        target = ids.get(r.to);
      if (source && target)
        arrow("path" + i, source, target, r.label, r.label === "Mentions", r.from + " " + r.label + " " + r.to);
    });
  }
  const both = visible.some((a) => a.incoming) && visible.some((a) => !a.incoming);
  return (
    <div className="atlas-map">
      <div
        style={{ height: impact ? 360 : compact ? (both ? 336 : 224) : Math.max(230, Math.min(430, visible.length * 92 + 35)) }}
      >
        <ReactFlow
          key={JSON.stringify([term, impact?.terms, start, visible.map((a) => [a.label, a.title, a.incoming])])}
          nodes={nodes}
          edges={edges}
          fitView
          fitViewOptions={{ padding: { x: "12px", top: "12px", bottom: "44px" }, maxZoom: 1.12 }}
          minZoom={0.2}
          zoomOnScroll={false}
          preventScrolling={false}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
        >
          <Background gap={18} />
          <Controls showInteractive={false} orientation="horizontal" />
        </ReactFlow>
      </div>
      {arcs.length > size && (
        <div className="atlas-bar atlas-pages">
          <button className="btn btn-small" disabled={!start} onClick={() => setPage(start / size - 1)}>
            Previous
          </button>
          {start + 1}–{start + visible.length} of {arcs.length}
          <button className="btn btn-small" disabled={start + size >= arcs.length} onClick={() => setPage(start / size + 1)}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}
