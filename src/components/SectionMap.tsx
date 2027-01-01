import {
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useRef, useState } from "react";
import { openDialog } from "./common";
import type { Course, Step } from "../lib/course";
import { neighbors, type Neighbor } from "../lib/sectionMap";

// A small map that follows the cursor: what this section builds on is above, what builds on it is below.
export default function SectionMap({
  model,
  here,
  visit,
  full,
}: {
  model: Course;
  here: Step;
  visit: (step: Step) => void;
  /** Every connection, in rows, instead of the nearest few. */
  full?: boolean;
}) {
  const { before, after, more } = neighbors(model, here, full ? Infinity : 2);
  const across = full ? 4 : 2;
  const rows = (list: Neighbor[]) => Math.ceil(list.length / across);
  const width = 158,
    gap = 12,
    row = 108;
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const add = (
    id: string,
    x: number,
    y: number,
    label: React.ReactNode,
    className: string,
  ) =>
    nodes.push({
      id,
      position: { x, y },
      data: { label },
      className,
      style: { width },
      type: "default",
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
    });
  const line = (list: Neighbor[], y: number, above: boolean) =>
    list.forEach(({ step, term }, i) => {
      const id = (above ? "before" : "after") + i;
      add(
        id,
        ((i % across) -
          (Math.min(across, list.length - Math.floor(i / across) * across) -
            1) /
            2) *
          (width + gap),
        y + Math.floor(i / across) * row,
        <button
          type="button"
          className="nodrag"
          title={"Go to “" + step.title + "”"}
          onClick={() => visit(step)}
        >
          {step.title}
        </button>,
        "section-map-node",
      );
      const color = term ? "var(--accent)" : "var(--subtle)";
      edges.push({
        id: "to-" + id,
        source: above ? id : "here",
        target: above ? "here" : id,
        label: term ?? (above ? "before" : "next"),
        ariaLabel: above
          ? step.title + " leads to " + here.title
          : here.title + " leads to " + step.title,
        markerEnd: { type: MarkerType.ArrowClosed, color },
        style: {
          stroke: color,
          strokeWidth: 1.8,
          strokeDasharray: term ? undefined : "4 4",
        },
        labelStyle: { fill: "var(--ink-2)", fontSize: 11 },
        labelBgStyle: { fill: "var(--paper)" },
      });
    });
  const top = rows(before) * row;
  line(before, 0, true);
  add(
    "here",
    0,
    top,
    <strong>{here.title}</strong>,
    "section-map-node section-map-here",
  );
  line(after, top + row, false);
  return (
    <figure className="section-map" aria-label="How this section connects">
      <div
        style={{
          height: 64 + (rows(before) + rows(after)) * row,
          maxHeight: "66vh",
        }}
      >
        <ReactFlow
          key={
            nodes.map((n) => n.id).join() +
            here.key +
            before.concat(after).map((n) => n.step.key)
          }
          nodes={nodes}
          edges={edges}
          fitView
          attributionPosition="top-right"
          fitViewOptions={{ padding: 0.04, maxZoom: full ? 1.3 : 1 }}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          panOnDrag={false}
          zoomOnScroll={false}
          zoomOnPinch={false}
          zoomOnDoubleClick={false}
          preventScrolling={false}
        />
      </div>
      {!full && (
        <button
          className="desk-back"
          onClick={() =>
            void openDialog({
              title: "How this section connects",
              wide: true,
              body: () => <FullMap model={model} start={here} visit={visit} />,
            })
          }
        >
          {more ? "Open the full map · " + more + " more" : "Open the full map"}
        </button>
      )}
    </figure>
  );
}

// Choosing a box centers the map on it and moves the text behind the window there too.
function FullMap({
  model,
  start,
  visit,
}: {
  model: Course;
  start: Step;
  visit: (step: Step) => void;
}) {
  const [here, go] = useState(start);
  const box = useRef<HTMLDivElement>(null);
  return (
    <div className="modal-body section-map-full" ref={box} tabIndex={-1}>
      <p>
        Above: what this section builds on. Below: what uses it. Choose a box to
        go there.
      </p>
      <SectionMap
        full
        model={model}
        here={here}
        visit={(step) => {
          go(step);
          visit(step);
          // Going to a section focuses the text. Keep typing out of it while this window covers it.
          box.current?.focus();
        }}
      />
    </div>
  );
}
