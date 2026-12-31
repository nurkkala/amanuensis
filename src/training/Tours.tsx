import { available, ids, tools, tourFor } from "../lib/capabilities";
import type { TourRequest } from "../lib/discovery";
import { runTool } from "../components/DeskCommands";
import { app } from "../lib/app";
import { useEffectEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../components/common";
import { groups, readingTime, tours, type Tour } from "./catalog";
import { perform, progress, remember, spotlight } from "./playback";
import "./tours.css";

export default function Tours({
  close,
  request,
  canTry,
}: {
  close: () => void;
  request: TourRequest;
  canTry: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const direct = tours.find((t) => t.id === request.id);
  const [selected, select] = useState<{ tour: Tour; start: number } | undefined>(
    direct ? { tour: direct, start: 0 } : undefined,
  );
  const tool =
    selected &&
    (selected.tour === direct && request.source ? request.source : ids.find((id) => tourFor(id) === selected.tour.id));
  const returning = request.returnToTool && selected?.tour === direct;
  const tryTool =
    tool &&
    canTry &&
    available(tool, app.get().meta.mode === "curriculum") &&
    (returning || !document.querySelector(".modal"))
      ? () => {
          close();
          if (!returning) {
            window.dispatchEvent(new Event("am-close-guide"));
            runTool(tool);
          }
        }
      : undefined;
  const [group, setGroup] = useState<Tour["group"]>(direct?.group ?? "Start here");
  const [search, filter] = useState("");
  const [saved, persist] = useState(true);
  const [speed, setSpeed] = useState(1);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const list = () => select(undefined);
  const query = search.trim().toLowerCase();
  const results = tours.filter((t) =>
    !query
      ? t.group === group
      : [
          t.title,
          ...t.steps.flatMap((s) => [
            s.title,
            s.text,
            s.preview,
            ...s.actions.map((a) => ("value" in a ? a.value : "")),
          ]),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query),
  );
  const seen = tours.filter((t) => progress(t).seen).length;
  return (
    <dialog
      ref={dialog}
      className={"tours" + (selected ? " playing" : "")}
      aria-label="Guided tours"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="tour-head">
        {selected ? (
          <button className="btn btn-small" onClick={list}>
            ‹ All tours
          </button>
        ) : (
          <h2>Guided tours</h2>
        )}
        {selected ? (
          <strong>{selected.tour.title}</strong>
        ) : (
          <span>
            {seen} of {tours.length} seen
          </span>
        )}
        {selected ? (
          <button className="btn btn-small" title="Return to your desk (Esc)" onClick={close}>
            <Icon name="x" size={14} /> End tour
          </button>
        ) : (
          <button className="icon-btn" aria-label="Close tours" onClick={close}>
            <Icon name="x" />
          </button>
        )}
      </div>
      {!saved && <small role="status">This browser couldn’t save your progress.</small>}
      {selected ? (
        <Player
          {...selected}
          tryTool={tryTool}
          tryLabel={returning && tool ? "Return to " + tools[tool].name : "Try this on my document"}
          speed={speed}
          setSpeed={setSpeed}
          list={list}
          persist={persist}
        />
      ) : (
        <div className="tour-menu">
          <p>
            Start with a blank page or explore a sample course. Choose <strong>Next</strong> to see each action in a
            practice copy. Replies are simulated.
          </p>
          <input
            className="input"
            type="search"
            aria-label="Find a tour"
            placeholder="Find a tour by topic…"
            value={search}
            onChange={(e) => filter(e.target.value)}
          />
          <div className="tour-groups" role="group" aria-label="Tour categories">
            {groups.map((g) => (
              <button
                key={g}
                aria-pressed={!query && group === g}
                onClick={() => {
                  filter("");
                  setGroup(g);
                }}
              >
                {g}
              </button>
            ))}
          </div>
          {query && <small>Searching all categories</small>}
          {!results.length && <p role="status">No matching tours. Try a shorter search.</p>}
          <ol>
            {results.map((t, i) => {
              const mark = progress(t),
                resume = !mark.seen && mark.step > 0;

              return (
                <li key={t.id}>
                  <button className="tour-choice" onClick={() => select({ tour: t, start: resume ? mark.step : 0 })}>
                    <span className="tour-number">{String(i + 1).padStart(2, "0")}</span>
                    <span>
                      <strong>{t.title}</strong>
                      <small>
                        {mark.label} · {t.steps.length - 1} {t.steps.length === 2 ? "step" : "steps"}{" "}
                        {query && " · " + t.group}
                      </small>
                    </span>
                    <span>{resume ? "Resume" : mark.seen ? "Replay" : "Start"} ›</span>
                  </button>
                  {resume && (
                    <button className="btn btn-small btn-ghost" onClick={() => select({ tour: t, start: 0 })}>
                      Restart
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          <small>Progress is saved in this browser. Updated tours are marked when their steps change.</small>
        </div>
      )}
    </dialog>
  );
}

type PlayerProps = {
  tryTool?: () => void;
  tryLabel: string;
  tour: Tour;
  start: number;
  speed: number;
  setSpeed: (rate: number) => void;
  list: () => void;
  persist: (ok: boolean) => void;
};
function Player({ tour, start, list, speed, setSpeed, persist, tryTool, tryLabel }: PlayerProps) {
  const [index, change] = useState(start);
  const [paused, pause] = useState(true);
  const [ready, show] = useState(false);
  const [done, finish] = useState(false);
  const [error, fail] = useState("");
  const [generation, reload] = useState(0);
  const [doc, load] = useState<Document>();
  const frame = useRef<HTMLIFrameElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const elapsed = useRef(0);
  const meter = useRef<HTMLProgressElement>(null);
  const previous = useRef(-1);
  const step = tour.steps[index];
  const next = tour.steps[index + 1];
  const last = index === tour.steps.length - 1;

  function go(i: number) {
    if (i <= index) {
      load(undefined);
      previous.current = -1;
      reload((n) => n + 1);
    }
    fail("");
    show(false);
    finish(false);
    change(i);
    elapsed.current = 0;
    if (meter.current) meter.current.value = 0;
  }
  function advance() {
    if (last) {
      finish(true);
      persist(remember(tour, index, true));
    } else go(index + 1);
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) pause(true);
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  useEffect(() => {
    if (!doc) {
      const timer = setTimeout(() => fail("The practice desk did not load."), 15000);
      return () => clearTimeout(timer);
    }
    const ctl = new AbortController();
    let observer: ResizeObserver | undefined;
    let tick = 0;
    async function run(d: Document) {
      if (d.documentElement.dataset.training !== "true") throw Error("The practice desk could not start safely.");
      // Earlier actions reconstruct the exact UI after Back, Restart or Resume.
      for (let i = previous.current + 1; i < index; i++) await perform(d, tour.steps[i], ctl.signal, true);
      const el = await perform(d, step, ctl.signal, false);
      ctl.signal.throwIfAborted();
      previous.current = index;
      persist(remember(tour, index));
      const update = () => {
        if (frame.current && ring.current) spotlight(frame.current, el, ring.current);
      };
      update();
      observer = new ResizeObserver(update);
      observer.observe(frame.current!.parentElement!);
      observer.observe(el);
      d.addEventListener("scroll", update, { capture: true, signal: ctl.signal });
      tick = requestAnimationFrame(() => {
        update();
        show(true);
      });
    }
    void run(doc).catch((e) => {
      if (!ctl.signal.aborted) fail(String(e));
    });
    return () => {
      ctl.abort();
      observer?.disconnect();
      cancelAnimationFrame(tick);
    };
  }, [doc, index, persist, step, tour, generation]);
  const autoAdvance = useEffectEvent(advance);
  useEffect(() => {
    if (!ready || paused || done || error) return;
    let at = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      elapsed.current += (now - at) * speed;
      at = now;
      if (meter.current) meter.current.value = elapsed.current / readingTime(step);
      if (elapsed.current >= readingTime(step)) {
        clearInterval(timer);
        autoAdvance();
      }
    }, 100);
    return () => clearInterval(timer);
  }, [ready, paused, done, error, speed, step]);
  return (
    <>
      <div className="tour-stage" aria-hidden="true">
        <iframe
          key={generation}
          ref={frame}
          title="Practice writing desk"
          inert
          tabIndex={-1}
          data-am-training={tour.id}
          src="/"
          width="1200"
          height="630"
          onLoad={(e) => {
            const d = e.currentTarget.contentDocument;
            if (d && d.URL !== "about:blank") load(d);
          }}
        />
        <div className="tour-ring" hidden={!ready || !!error} ref={ring} />
        {!doc && <span>Opening the practice desk…</span>}
      </div>
      <div className="tour-narration">
        {!paused && !done && !error && <progress ref={meter} max={1} defaultValue={0} aria-label="Reading time" />}
        <div aria-live="polite" aria-atomic="true" className="tour-caption">
          <small>
            {done ? "Complete" : index === 0 ? "The scene" : "Step " + index + " of " + (tour.steps.length - 1)} ·
            Training copy
          </small>
          <h3>{error ? "Tour paused" : done ? "You’ve finished this tour" : step.title}</h3>
          <p>
            {error
              ? "A control was unavailable. Retry this step or return to the menu. " + error
              : done
                ? "Replay this walkthrough or choose another tour."
                : !ready && step.preview
                  ? step.preview
                  : step.text}
          </p>
          {ready && !error && !done && next && (
            <p className="tour-next">
              <strong>Up next</strong> {next.preview}
            </p>
          )}
        </div>
        <div className="tour-controls">
          {done ? (
            <>
              <button
                className="btn"
                onClick={() => {
                  pause(true);
                  go(0);
                }}
              >
                Replay
              </button>
              {tryTool && (
                <button className="btn btn-primary" onClick={tryTool}>
                  {tryLabel}
                </button>
              )}
              <button className="btn" onClick={list}>
                Choose another tour
              </button>
            </>
          ) : error ? (
            <button className="btn" onClick={() => go(index)}>
              Retry
            </button>
          ) : (
            <>
              {!paused && (
                <select aria-label="Playback speed" value={speed} onChange={(e) => setSpeed(+e.target.value)}>
                  <option value={0.7}>0.7×</option>
                  <option value={1}>1×</option>
                  <option value={1.5}>1.5×</option>
                  <option value={2}>2×</option>
                </select>
              )}
              <button className="btn btn-ghost" onClick={() => pause(!paused)}>
                {paused ? "Autoplay" : "Pause"}
              </button>
              <button className="btn" disabled={!index || !ready} onClick={() => go(index - 1)}>
                Back
              </button>
              <button className="btn btn-primary" disabled={!ready} onClick={advance}>
                {last ? "Finish" : "Next"}
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
