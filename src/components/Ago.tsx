import { useCallback, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { agoText, exactTime } from "../lib/when";

/** One clock for every card. */
const ticking = new Set<() => void>();
let clock: ReturnType<typeof setInterval> | undefined;
function everyTick(changed: () => void) {
  ticking.add(changed);
  clock ??= setInterval(() => ticking.forEach((f) => f()), 10_000);
  return () => {
    ticking.delete(changed);
    if (ticking.size) return;
    clearInterval(clock);
    clock = undefined;
  };
}

/** "three minutes ago", kept up to date. Pointing at it shows the exact time, and any later times given. */
export function Ago({ at, later = [] }: { at: number | undefined; later?: { what: string; at: number }[] }) {
  // Only a change of words draws it again.
  const text = useSyncExternalStore(everyTick, () => (at ? agoText(at) : ""));
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLTimeElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  if (!at) return null;
  return (
    <>
      <time ref={ref} className="ago" dateTime={new Date(at).toISOString()} tabIndex={0} aria-describedby={open ? id : undefined} onMouseEnter={() => setOpen(true)} onMouseLeave={close} onFocus={() => setOpen(true)} onBlur={close}>
        {text}
      </time>
      {open && ref.current && <Exact id={id} by={ref.current} lines={[...(later.length ? [{ what: "Created", at }] : [{ what: "", at }]), ...later]} close={close} />}
    </>
  );
}

function Exact({ id, by, lines, close }: { id: string; by: HTMLElement; lines: { what: string; at: number }[]; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tip = ref.current!;
    const r = by.getBoundingClientRect();
    const above = r.top - tip.offsetHeight - 6;
    tip.style.top = `${above < 6 ? r.bottom + 6 : above}px`;
    tip.style.left = `${Math.max(6, Math.min(r.right, window.innerWidth - 6) - tip.offsetWidth)}px`;
    // It stays where it was drawn, so it goes when what it belongs to moves.
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [by, close]);
  // Outside the card, whose panel would cut it off; but inside a dialog, which covers everything else.
  return createPortal(
    <div ref={ref} id={id} role="tooltip" className="ago-exact">
      {lines.map((l) => (
        <div key={l.what}>
          {l.what && `${l.what} `}
          {exactTime(l.at)}
        </div>
      ))}
    </div>,
    by.closest("dialog") ?? document.body,
  );
}
