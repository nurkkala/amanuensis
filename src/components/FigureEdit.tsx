// Changing a figure directly: its caption, size, labels, colors, settings, data and source.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { CHART_TYPES, COLORS, formatChart, type Chart, type ChartSpec } from "../../shared/chart/spec";
import { columnKind, readData, toCsv } from "../../shared/chart/table";
import type { FigureVersion } from "../../shared/studio";
import { findLabels, flowDirection, hexOf, mermaidColor, replaceColor, setFlowDirection, setLabel, setMermaidColor, svgColors } from "../lib/studio/source";
import { chartOf } from "../lib/studio/open";

type Edit = (change: Partial<FigureVersion>) => void;

export function EditPanel({ version, edit, width, setWidth }: { version: FigureVersion; edit: Edit; width: string; setWidth: (w: string) => void }) {
  const { language, source } = version;
  const chart = useMemo(() => (language === "chart" ? chartOf(source) : null), [language, source]);
  const change = (source: string) => edit({ source });
  return (
    <>
      <Field name="Caption">
        <textarea className="input" rows={2} value={version.caption} placeholder="What the figure shows" onChange={(e) => edit({ caption: e.target.value.replace(/\n/g, " ") })} />
      </Field>
      <Field name="Size">
        <select className="input" value={width} onChange={(e) => setWidth(e.target.value)}>
          <option value="">Natural</option>
          <option value="33%">Small</option>
          <option value="66%">Medium</option>
          <option value="100%">Full width</option>
          {width && !["33%", "66%", "100%"].includes(width) && <option value={width}>{width}</option>}
        </select>
      </Field>
      {chart && <ChartFields chart={chart} change={(c) => change(formatChart(c))} />}
      {language === "mermaid" && (
        <>
          {flowDirection(source) && (
            <Field name="Direction">
              <select className="input" value={flowDirection(source)} onChange={(e) => change(setFlowDirection(source, e.target.value))}>
                <option value="LR">Left to right</option>
                <option value="TB">Top to bottom</option>
                <option value="RL">Right to left</option>
                <option value="BT">Bottom to top</option>
              </select>
            </Field>
          )}
          <Field name="Color">
            <select className="input" value={mermaidColor(source)} onChange={(e) => change(setMermaidColor(source, e.target.value))}>
              <option value="">Usual</option>
              {COLORS.map((c) => (
                <option key={c} value={c}>
                  {c[0].toUpperCase() + c.slice(1)}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      {language === "illustration" && <Drawn source={source} change={change} />}
      {language !== "chart" && <Labels version={version} change={change} />}
      <Source key={language} version={version} change={change} open={language === "chart" ? !chart : false} />
    </>
  );
}

function Field({ name, children }: { name: string; children: ReactNode }) {
  return (
    <label className="studio-field">
      <span>{name}</span>
      {children}
    </label>
  );
}

function Labels({ version, change }: { version: FigureVersion; change: (source: string) => void }) {
  const labels = findLabels(version.language, version.source);
  if (!labels.length) return null;
  return (
    <fieldset className="studio-labels">
      <legend>Labels</legend>
      {labels.slice(0, 60).map((l, i) => (
        <LabelInput key={i} text={l.text} name={`Label ${i + 1}`} change={(t) => change(setLabel(version.source, l, t))} />
      ))}
      {labels.length > 60 && <p className="muted small">The rest are in the source.</p>}
    </fieldset>
  );
}
/** Written to the source when the author is done, so that a half-typed label can't break it. */
function LabelInput({ text, name, change }: { text: string; name: string; change: (t: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const done = () => {
    if (draft !== null && draft.trim() && draft.trim() !== text) change(draft);
    setDraft(null);
  };
  return <input className="input input-small" aria-label={name} value={draft ?? text} onChange={(e) => setDraft(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Enter" && !e.metaKey && !e.ctrlKey && done()} />;
}

function Drawn({ source, change }: { source: string; change: (source: string) => void }) {
  const colors = svgColors(source).slice(0, 12);
  if (!colors.length) return null;
  return (
    <fieldset className="studio-colors">
      <legend>Colors</legend>
      {colors.map((c, i) => (
        <input key={i} type="color" aria-label={`Color ${c}`} title={c} value={hexOf(c)} onChange={(e) => change(replaceColor(source, c, e.target.value))} />
      ))}
    </fieldset>
  );
}

function Source({ version, change, open }: { version: FigureVersion; change: (source: string) => void; open: boolean }) {
  return (
    <details className="studio-source" open={open || undefined}>
      <summary>Source</summary>
      <textarea className="input mono" aria-label="Source" spellCheck={false} rows={12} value={version.source} onChange={(e) => change(e.target.value)} />
    </details>
  );
}

// ------------------------------------------------------------------ charts

function ChartFields({ chart, change }: { chart: Chart; change: (c: Chart) => void }) {
  const { spec, data } = chart;
  const set = (patch: Partial<ChartSpec>) => change({ data, spec: { ...spec, ...patch } });
  const numeric = data.columns.filter((_, i) => columnKind(data, i) === "number");
  const { type } = spec;
  const hist = type === "histogram";
  const canScaleX = type === "line" || type === "scatter";
  const names = spec.group ? [...new Set(data.rows.map((r) => r[data.columns.indexOf(spec.group)]))] : spec.y.length ? spec.y : numeric.filter((c) => c !== spec.x);
  const column = (name: string, value: string, pick: (v: string) => void, options = data.columns, none = "") => (
    <Field name={name}>
      <select className="input" value={value} onChange={(e) => pick(e.target.value)}>
        {none && <option value="">{none}</option>}
        {options.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
    </Field>
  );
  const check = (name: string, on: boolean, flip: (on: boolean) => void, disabled = false) => (
    <label key={name} className={`studio-check ${disabled ? "muted" : ""}`}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => flip(e.target.checked)} /> {name}
    </label>
  );
  const kind = (t: ChartSpec["type"]) => set({ type: t, ...(t === "histogram" ? { y: spec.y.slice(0, 1), group: "", error: [], xScale: "linear", yScale: "linear" } : { x: spec.x || data.columns[0] }), ...(t === "bar" || t === "area" ? { xScale: "linear" } : { stacked: false }), ...(t === "area" ? { error: [] } : {}), ...(t === "bar" ? {} : { horizontal: false }) });
  return (
    <>
      <Field name="Type">
        <select className="input" value={type} onChange={(e) => kind(e.target.value as ChartSpec["type"])}>
          {CHART_TYPES.map((t) => (
            <option key={t} value={t}>
              {t[0].toUpperCase() + t.slice(1)}
            </option>
          ))}
        </select>
      </Field>
      {!hist && column("Across (x)", spec.x || data.columns[0], (x) => set({ x, y: spec.y.filter((c) => c !== x) }))}
      {hist ? (
        column("Column", spec.y[0] ?? "", (y) => set({ y: [y] }), numeric)
      ) : (
        <fieldset className="studio-checks">
          <legend>Values (y)</legend>
          {numeric.filter((c) => c !== spec.x).map((c) => check(c, names.includes(c) || spec.y.includes(c), (on) => set({ y: on ? [...names.filter((n) => data.columns.includes(n)), c] : (spec.y.length ? spec.y : names).filter((n) => n !== c), group: "" })))}
        </fieldset>
      )}
      {!hist && spec.y.length <= 1 && column("Split into series by", spec.group, (group) => set({ group }), data.columns.filter((c) => c !== spec.x && !spec.y.includes(c)), "Nothing")}
      {!hist && type !== "area" && !spec.stacked && spec.y.length === 1 && column("Error bars", spec.error[0] ?? "", (e) => set({ error: e ? [e] : [] }), numeric.filter((c) => c !== spec.x && !spec.y.includes(c)), "None")}
      <fieldset className="studio-checks">
        <legend>Show</legend>
        {(type === "bar" || type === "area") && check("Stacked", spec.stacked, (stacked) => set({ stacked, ...(stacked ? { yScale: "linear", error: [] } : {}) }))}
        {type === "bar" && check("Sideways", spec.horizontal, (horizontal) => set({ horizontal }))}
        {!hist && check("Log scale for values", spec.yScale === "log", (on) => set({ yScale: on ? "log" : "linear" }), spec.stacked)}
        {canScaleX && check("Log scale across", spec.xScale === "log", (on) => set({ xScale: on ? "log" : "linear" }))}
        {canScaleX && check("Start values at zero", spec.zero === true, (on) => set({ zero: on ? true : null }), spec.yScale === "log")}
        {type !== "scatter" && check("Write the values", spec.values, (values) => set({ values }))}
        {check("Leave out cells that aren't numbers", spec.skipText, (skipText) => set({ skipText }))}
      </fieldset>
      {hist && (
        <Field name="Bins">
          <input className="input" type="number" min={2} max={100} placeholder="Automatic" value={spec.bins ?? ""} onChange={(e) => set({ bins: e.target.value && Number(e.target.value) >= 2 ? Math.min(100, Math.round(Number(e.target.value))) : null })} />
        </Field>
      )}
      {(["title", "xTitle", "yTitle"] as const).map((k) => (
        <Field key={k} name={{ title: "Title", xTitle: "Title across", yTitle: "Title of values" }[k]}>
          <input className="input" value={spec[k]} placeholder={k === "title" ? "None: the caption says it" : "From the column"} onChange={(e) => set({ [k]: e.target.value })} />
        </Field>
      ))}
      <fieldset className="studio-colors">
        <legend>Colors</legend>
        {(hist ? names.slice(0, 1) : names).slice(0, 8).map((n, i) => (
          <label key={n}>
            <select
              className="input input-small"
              value={spec.colors[i] ?? ""}
              onChange={(e) => {
                // Colors are kept by position, so the ones before it are written too.
                const colors = names.slice(0, Math.max(spec.colors.length, i + 1)).map((_, k) => spec.colors[k] ?? COLORS[k]);
                colors[i] = e.target.value || COLORS[i];
                set({ colors: colors.every((c, k) => c === COLORS[k]) ? [] : colors });
              }}
            >
              <option value="">Usual</option>
              {COLORS.map((c) => (
                <option key={c}>{c}</option>
              ))}
              {spec.colors[i]?.startsWith("#") && <option>{spec.colors[i]}</option>}
            </select>{" "}
            {n}
          </label>
        ))}
      </fieldset>
      <DataBox chart={chart} change={change} />
    </>
  );
}

function DataBox({ chart, change }: { chart: Chart; change: (c: Chart) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [mistake, setMistake] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const use = () => {
    if (draft === null) return;
    try {
      const data = readData(draft);
      const lost = [chart.spec.x, ...chart.spec.y].find((c) => c && !data.columns.includes(c));
      if (lost) throw new Error(`The chart draws a column called “${lost}”, which isn't here any more. Choose other columns first.`);
      change({ ...chart, data });
      setDraft(null);
      setMistake("");
    } catch (err) {
      setMistake((err as Error).message);
    }
  };
  return (
    <details className="studio-source">
      <summary>Data</summary>
      <textarea ref={box} className="input mono" aria-label="Data" rows={8} spellCheck={false} value={draft ?? toCsv(chart.data)} onChange={(e) => setDraft(e.target.value)} />
      {mistake && <p className="error-box">{mistake}</p>}
      <div className="row">
        <button className="btn btn-small" disabled={draft === null} onClick={use}>
          Use this data
        </button>
        <span className="muted small">This changes the chart, not the table it came from.</span>
      </div>
    </details>
  );
}
