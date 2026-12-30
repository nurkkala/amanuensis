import { useEffect, useMemo, useState } from "react";
import { compileChart } from "../../shared/chart/draw";
import { type FigureVersion } from "../../shared/studio";
import { app } from "../lib/app";
import { drawFigure, FigureError, svgUrl, type DrawnFigure, type FigureTheme } from "../lib/figures";
import { chartOf } from "../lib/studio/open";
import { Ago } from "./Ago";
import { Spinner } from "./common";
export const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
export interface History {
  versions: FigureVersion[];
  at: number;
}

/** Draws as the source changes. While it has a mistake, the last good drawing stays. */
export function useDrawing(version: FigureVersion, theme: FigureTheme) {
  const [drawn, setDrawn] = useState<DrawnFigure | null>(null);
  const [error, setError] = useState("");
  const { language, source } = version;
  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        drawFigure(language, source, theme).then(
          (d) => current && (setDrawn(d), setError("")),
          (err: Error) => current && setError(err instanceof FigureError && err.line ? `Line ${err.line}: ${err.message}` : err.message),
        ),
      60,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [language, source, theme]);
  return { drawn, error };
}

export function Preview({ version, width, busy, stop }: { version: FigureVersion; width: string; busy: string; stop: () => void }) {
  const [theme, setTheme] = useState<FigureTheme>(app.get().theme);
  const { drawn, error } = useDrawing(version, theme);
  const left = useMemo(() => {
    const chart = version.language === "chart" ? chartOf(version.source) : null;
    try {
      return chart ? compileChart(chart).notes : [];
    } catch {
      return [];
    }
  }, [version]);
  return (
    <>
      <div className="studio-stage" data-theme={theme}>
        <div className="segmented studio-theme" role="radiogroup" aria-label="See it on">
          {(["light", "dark"] as const).map((t) => (
            <button key={t} role="radio" aria-checked={theme === t} className={theme === t ? "on" : ""} onClick={() => setTheme(t)}>
              {capital(t)}
            </button>
          ))}
        </div>
        <figure className={busy || error ? "studio-dim" : ""}>
          {drawn && (
            <img src={svgUrl(drawn.svg)} alt={version.caption || "The figure"} style={{ width: width.endsWith("%") ? width : drawn.width }} />
          )}
          {version.caption && <figcaption>{version.caption}</figcaption>}
        </figure>
        {busy && (
          <div className="studio-busy" role="status">
            <Spinner /> {busy}
            <button className="btn btn-small" onClick={stop}>
              Stop
            </button>
          </div>
        )}
      </div>
      {error && <p className="error-box">{error}</p>}
      {!error && left.map((n) => <p key={n} className="studio-note">{`${n}.`}</p>)}
    </>
  );
}

const noteOf = (v: FigureVersion) => [v.note, v.by].filter(Boolean).join(" · ");

export function Versions({ history, go }: { history: History; go: (at: number) => void }) {
  const { versions, at } = history;
  if (versions.length < 2) return null;
  return (
    <div className="studio-versions">
      <button className="btn btn-small" disabled={at === 0} onClick={() => go(at - 1)}>
        ← Back
      </button>
      <ol>
        {versions.map((v, i) => (
          <li key={i}>
            <button className={i === at ? "on" : ""} aria-current={i === at} title={noteOf(v) || "As it was"} onClick={() => go(i)}>
              {i + 1}
            </button>
          </li>
        ))}
      </ol>
      <button className="btn btn-small" disabled={at === versions.length - 1} onClick={() => go(at + 1)}>
        Forward →
      </button>
      <span className="muted small studio-version-note">{noteOf(versions[at])}</span>
      {versions[at].by && <Ago at={versions[at].at} />}
    </div>
  );
}
