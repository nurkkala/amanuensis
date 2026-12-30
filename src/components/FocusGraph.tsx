import { useState, type ReactNode } from "react";
import { Background, Controls, MarkerType, Position, ReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

export type Connection = { relation: string; title: string; detail?: string; warning?: boolean; open?: () => void };
type Props = { label: string; root: string; links: Connection[] };

export function FocusGraph({ label, root, links }: Props) {
  const [offset, set] = useState(0);
  if (!links.length) return null;
  const start = offset < links.length ? offset : 0;
  const visible = links.slice(start, start + 4);
  const height = Math.max(210, visible.length * 95 + 38);
  return (
    <section aria-label={label} className="focus-graph">
      <div className="wkrow">
        <strong>{label}</strong>
        <span className="grow" />
        {links.length > 4 && (
          <>
            <button className="btn btn-small" disabled={!start} onClick={() => set(start - 4)}>
              Previous links
            </button>
            {start + 1}–{start + visible.length} of {links.length}
            <button className="btn btn-small" disabled={start + 4 >= links.length} onClick={() => set(start + 4)}>
              More links
            </button>
          </>
        )}
      </div>
      <div style={{ height }}>
        <ReactFlow
          key={JSON.stringify([root, start, visible.map((l) => l.title)])}
          fitView
          fitViewOptions={{ padding: 0.16, maxZoom: 1.2 }}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          zoomOnScroll={false}
          preventScrolling={false}
          nodes={[
            {
              id: "root",
              type: "input",
              sourcePosition: Position.Right,
              position: { x: 0, y: (visible.length - 1) * 50 },
              data: { label: <strong title={root}>{root}</strong> },
            },
            ...visible.map((link, i) => ({
              id: String(i),
              type: "output",
              targetPosition: Position.Left,
              position: { x: 390, y: i * 100 },
              className: link.warning ? "needs-review" : "",
              data: {
                label: link.open ? (
                  <button className="nodrag" title={link.detail || link.title} onClick={link.open}>
                    {link.title}
                  </button>
                ) : (
                  <span title={link.detail || link.title}>{link.title}</span>
                ),
              },
            })),
          ]}
          edges={visible.map((link, i) => ({
            id: "link" + i,
            source: "root",
            target: String(i),
            label: link.relation,
            markerEnd: { type: MarkerType.ArrowClosed, color: "var(--accent)", width: 17, height: 17 },
            style: { stroke: "var(--accent)", strokeWidth: 2.5, strokeDasharray: link.warning ? "6 4" : undefined },
            labelStyle: { fill: "var(--ink)", fontSize: 13, fontWeight: 600 },
            labelBgStyle: { fill: "var(--paper)", fillOpacity: 1 },
          }))}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </section>
  );
}

export function GraphDetails({ label, children }: { label: string; children: ReactNode }) {
  const [open, set] = useState(false);
  return (
    <details onToggle={(e) => set(e.currentTarget.open)}>
      <summary>{label}</summary>
      {open && children}
    </details>
  );
}
