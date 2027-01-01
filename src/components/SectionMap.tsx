import {
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { Course, Step } from "../lib/course";
import { neighbors, type Neighbor } from "../lib/sectionMap";

// A small map that follows the cursor: what this section builds on is above, what builds on it is below.
export default function SectionMap({
  model,
  here,
  visit,
  expand,
}: {
  model: Course;
  here: Step;
  visit: (step: Step) => void;
  expand: () => void;
}) {
  const { before, after, more } = neighbors(model, here);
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
        (i - (list.length - 1) / 2) * (width + gap),
        y,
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
  const top = before.length ? row : 0;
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
          height: 64 + (before.length ? row : 0) + (after.length ? row : 0),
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
          fitViewOptions={{ padding: 0.04, maxZoom: 1 }}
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
      <button className="desk-back" onClick={expand}>
        {more ? "Open the full map · " + more + " more" : "Open the full map"}
      </button>
    </figure>
  );
}
