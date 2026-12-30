import { useMemo, useState } from "react";
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  Handle,
  Position,
  type NodeProps,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { Book, Part } from "../lib/production";
import { sequence } from "../lib/curriculumReview";

function LessonNode({ data }: NodeProps) {
  return (
    <>
      {String(data.label)}
      {Object.values(Position).map((side) => (
        <span key={side}>
          {(["source", "target"] as const).map((type) => (
            <Handle
              key={type}
              type={type}
              position={side}
              id={type + side}
              style={{ opacity: 0, pointerEvents: "none" }}
            />
          ))}
        </span>
      ))}
    </>
  );
}
const nodeTypes = { lesson: LessonNode };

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
  const [focus, pick] = useState<Part>();
  const routes = useMemo(() => sequence(book, id), [book, id]);
  if (!book.units.length || !book.lessons.length) return null;
  const selected = focus && book.lessons.includes(focus) ? focus : undefined;
  const visible = selected ? routes.filter((r) => r.from === selected || r.to === selected) : routes;
  const nodes: Node[] = [];
  const column = new Map<number, number>();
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
      if (before) column.set(before.index, col);
      targets.push({ unit, before, x, y });
      nodes.push({
        type: before ? "lesson" : "default",
        id: before ? String(before.index) : "end" + unit.index,
        position: { x, y },
        data: { label: before?.title ?? "Drop at end" },
        draggable: !!before,
        style: {
          width: 228,
          fontSize: 16,
          padding: 10,
          textAlign: "center",
          border: "1px solid var(--line-2)",
          borderRadius: 8,
          outline: before && before === selected ? "4px solid #d58420" : undefined,
          borderStyle: before ? "solid" : "dashed",
          background: "var(--paper)",
          color: "var(--ink)",
        },
      });
    }
  }
  const edges: Edge[] = visible.map(({ from, to, terms }) => {
    const late = from.index > to.index;
    const across = column.get(to.index)! - column.get(from.index)!;
    const out = across > 0 ? Position.Right : across < 0 ? Position.Left : late ? Position.Top : Position.Bottom;
    const into = across > 0 ? Position.Left : across < 0 ? Position.Right : late ? Position.Bottom : Position.Top;
    const color = late ? "#bd432f" : "#277675";
    return {
      id: from.index + "-" + to.index,
      source: String(from.index),
      sourceHandle: "source" + out,
      targetHandle: "target" + into,
      type: Math.abs(across) > 1 ? "smoothstep" : "default",
      target: String(to.index),
      ariaLabel: from.title + " → " + to.title + " · " + [...terms].join(", "),
      style: { stroke: color, strokeWidth: late ? 3 : 2, strokeDasharray: late ? "6 3" : undefined },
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
        requiring it. Dashed red arrows point back to earlier uses. Select a lesson to isolate its connections.
      </p>
      <label>
        Connections{" "}
        <select value={selected?.index ?? -1} onChange={(e) => pick(book.parts[+e.target.value])}>
          <option value={-1}>All lessons</option>
          {book.lessons.map((l) => (
            <option key={l.index} value={l.index}>
              {l.title}
            </option>
          ))}
        </select>
      </label>
      <div style={{ height: 355, paddingInline: 8 }}>
        <ReactFlow
          key={JSON.stringify([attempt, selected?.index, book.lessons.map((l) => [l.index, l.path])])}
          onNodeClick={(_, node) => {
            const p = book.parts[Number(node.id)];
            if (p) pick(p === selected ? undefined : p);
          }}
          onPaneClick={() => pick(undefined)}
          nodeTypes={nodeTypes}
          defaultNodes={nodes}
          edges={edges}
          nodesConnectable={false}
          deleteKeyCode={null}
          fitView
          minZoom={0.15}
          fitViewOptions={{ padding: 0.16, maxZoom: 1.12 }}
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
          <Controls orientation="horizontal" position="bottom-center" showInteractive={false} />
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
      <details key={selected?.index ?? -1} open={!!selected}>
        <summary>Lesson dependencies · {visible.length}</summary>
        {visible.map(({ from, to, terms }) => (
          <p key={from.index + "-" + to.index}>
            {from.title} → {to.title} · {[...terms].join(", ")}
            {from.index > to.index && " · Used too early"}
          </p>
        ))}
      </details>
    </section>
  );
}
