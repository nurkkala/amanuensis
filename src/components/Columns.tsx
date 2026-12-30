import { deskMode } from "../lib/deskMode";
// The lines between the columns, which the author can drag to make a column wider or narrower.
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { createStore, useStore } from "../lib/store";

type Column = "side" | "panel";
/** Chosen widths in pixels. A column without one has its usual width, which depends on the window. */
type Widths = Partial<Record<Column, number>>;

// The same minimums are in styles.css.
const LEAST: Record<Column, number> = { side: 180, panel: 320 };
const MOST: Record<Column, number> = { side: 480, panel: 1400 };
/** Room to leave for the page. A small window can still squeeze it further. */
const PAGE = 560;
const KEY = deskMode ? "am-desk-columns" : "am-columns";

function saved(): Widths {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries((Object.keys(LEAST) as Column[]).flatMap((c) => (typeof v[c] === "number" && Number.isFinite(v[c]) ? [[c, Math.min(MOST[c], Math.max(LEAST[c], v[c]))]] : [])));
  } catch {
    return {};
  }
}

export const columns = createStore<Widths>(saved());

export const columnStyle = (w: Widths) => Object.fromEntries(Object.entries(w).filter(([, v]) => v !== undefined).map(([c, v]) => [`--${c}-w`, `${v}px`])) as CSSProperties;

const keep = () => localStorage.setItem(KEY, JSON.stringify(columns.get()));

export function ColumnGrip({ side, column, label }: { side: "left" | "right"; column: Column; label: string }) {
  const grip = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x: number; width: number } | null>(null);
  const width = useStore(columns, (s) => s[column]);

  const box = () => {
    const main = grip.current!.parentElement!;
    const el = (side === "left" ? main.previousElementSibling : main.nextElementSibling)!;
    return { now: el.getBoundingClientRect().width, spare: main.getBoundingClientRect().width - PAGE };
  };
  const set = (to: number) => {
    const { now, spare } = box();
    columns.set({ [column]: Math.round(Math.max(LEAST[column], Math.min(to, MOST[column], now + Math.max(0, spare)))) });
  };
  const wider = (by: number) => (side === "left" ? by : -by);

  const down = (e: PointerEvent) => {
    if (e.button) return;
    e.preventDefault();
    grip.current!.setPointerCapture(e.pointerId);
    document.documentElement.classList.add("resizing");
    setDrag({ x: e.clientX, width: box().now });
  };
  const end = () => {
    if (!drag) return;
    document.documentElement.classList.remove("resizing");
    setDrag(null);
    keep();
  };
  const onKey = (e: KeyboardEvent) => {
    const by = e.key === "ArrowLeft" ? -16 : e.key === "ArrowRight" ? 16 : 0;
    if (!by || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    set(box().now + wider(by));
    keep();
  };
  return (
    <div
      ref={grip}
      className={`col-grip ${side} ${drag ? "dragging" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={LEAST[column]}
      aria-valuemax={MOST[column]}
      tabIndex={0}
      title="Drag to change the width. Double-click for the usual width."
      onPointerDown={down}
      onPointerMove={(e) => drag && e.clientX !== drag.x && set(drag.width + wider(e.clientX - drag.x))}
      onPointerUp={end}
      onLostPointerCapture={end}
      onDoubleClick={() => {
        columns.set({ [column]: undefined });
        keep();
      }}
      onKeyDown={onKey}
    />
  );
}
