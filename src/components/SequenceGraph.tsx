import { useMemo, useState } from "react";
import { Background, Controls, MarkerType, ReactFlow, type Node, type Edge } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { Book, Part } from "../lib/production";
import { sequence } from "../lib/curriculumReview";

export function SequenceGraph({
  id,
  book,
  move,
  original,
  issues,
  undo,
}: {
  id: string;
  book: Book;
  move: (unit: Part, before: Part | undefined, active: Part) => void;
  original: string[];
  issues: string[];
  undo?: () => void;
}) {
  const [attempt, reset] = useState(0);
  const routes = useMemo(() => sequence(book, id), [book, id]);
  if (!book.units.length || !book.lessons.length) return null;
  const nodes: Node[] = [];
  const targets: { unit: Part; before?: Part; x: number; y: number }[] = [];
  for (const [col, unit] of book.units.entries()) {
    const lessons = book.lessons.filter((l) => l.index > unit.index && l.index < unit.end);
    const x = col * 285;
    nodes.push({
      id: "u" + unit.index,
      type: "input",
      data: { label: <strong>{unit.title}</strong> },
      position: { x, y: 0 },
      draggable: false,
      style: { width: 228, background: "var(--raised)", color: "var(--ink)" },
    });
    for (let i = 0; i <= lessons.length; i++) {
      const before = lessons[i],
        y = 82 + i * 106;
      targets.push({ unit, before, x, y });
      nodes.push({
        id: before ? String(before.index) : "end" + unit.index,
        position: { x, y },
        data: { label: before?.title ?? "Drop at end" },
        draggable: !!before,
        style: {
          width: 228,
          fontSize: 14,
          borderStyle: before ? "solid" : "dashed",
          background: "var(--paper)",
          color: "var(--ink)",
        },
      });
    }
  }
  const edges: Edge[] = routes.map(({ from, to, terms }) => {
    const late = from.index > to.index;
    const color = late ? "#bd432f" : "#277675";
    return {
      id: from.index + "-" + to.index,
      source: String(from.index),
      target: String(to.index),
      label: [...terms].join(", "),
      style: { stroke: color, strokeWidth: 2, strokeDasharray: late ? "6 3" : undefined },
      markerEnd: { type: MarkerType.ArrowClosed, color },
    };
  });
  const added = issues.filter((w) => !original.includes(w)),
    fixed = original.filter((w) => !issues.includes(w));
  return (
    <section aria-label="Lesson sequence">
      <h4>Try a different order</h4>
      <p>
        Drag a lesson onto its new neighbor to insert it before that lesson. Arrows run from a definition to a lesson
        requiring it. Dashed red arrows point back to earlier uses. Only the preview changes.
      </p>
      <div style={{ height: 405 }}>
        <ReactFlow
          key={JSON.stringify([attempt, nodes.map((n) => [n.id, n.data.label instanceof Object ? "" : n.data.label])])}
          defaultNodes={nodes}
          edges={edges}
          nodesConnectable={false}
          deleteKeyCode={null}
          fitView
          minZoom={0.15}
          fitViewOptions={{ padding: 0.1, maxZoom: 1.12 }}
          zoomOnScroll={false}
          preventScrolling={false}
          onNodeDragStop={(_, node) => {
            const target = targets.find(
              (t) => Math.abs(t.x - node.position.x) < 130 && Math.abs(t.y - node.position.y) < 53,
            );
            const active = book.parts[Number(node.id)];
            if (target && active && target.before !== active) move(target.unit, target.before, active);
            reset((a) => a + 1);
          }}
        >
          <Controls showInteractive={false} />
          <Background />
        </ReactFlow>
      </div>
      <div aria-live="polite">
        <strong>
          Prerequisite warnings · {issues.length} total · {added.length} new · {fixed.length} cleared
        </strong>
        {undo && (
          <button className="btn" onClick={undo}>
            Undo move
          </button>
        )}
        {added.map((w) => (
          <p key={"+" + w}>New · {w}</p>
        ))}
        {fixed.map((w) => (
          <p key={"-" + w}>Cleared · {w}</p>
        ))}
      </div>
      <details>
        <summary>Lesson dependencies · {routes.length}</summary>
        {routes.map(({ from, to, terms }) => (
          <p key={from.index + "-" + to.index}>
            {from.title} → {to.title} · {[...terms].join(", ")}
            {from.index > to.index && " · Used too early"}
          </p>
        ))}
      </details>
    </section>
  );
}
