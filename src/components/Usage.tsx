// How much the models are used: a meter in the status bar, and a dashboard behind it.
import { useEffect, useState } from "react";
import type { Limits, UsageReport } from "../../shared/usage";
import { useStore } from "../lib/store";
import { buckets, costText, dollars, groupBy, inRange, isCurrent, jobName, levelOf, loadUsage, niceMax, percent, providerName, PROVIDERS, RANGES, resetText, tightest, tokens, total, usageStore, type Bucket, type Range, type Totals } from "../lib/usage";
import { DialogBox, Icon, Spinner } from "./common";

const EVERY = 20_000;

/** Always there: how much of each subscription is used, and today's tokens. */
export function UsageMeter() {
  const report = useStore(usageStore, (s) => s.report);
  useEffect(() => {
    const look = () => void (document.visibilityState === "visible" && loadUsage());
    look();
    const timer = setInterval(look, EVERY);
    window.addEventListener("focus", look);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", look);
    };
  }, []);
  if (!report) return null;
  const today = total(inRange(report.rows, "today", report.today));
  const subscriptions = PROVIDERS.flatMap(({ kind }) => report.limits.filter((l) => l.kind === kind));
  const about = [...subscriptions.map((l) => `${providerName(l.kind)}: ${l.windows.map((w) => `${w.name} ${isCurrent(w) ? percent(w.percent) : "has reset"}`).join(", ")}`), `Today: ${tokens(today.input + today.output)} tokens in ${today.requests} requests`, "Click for the dashboard"].join("\n");
  return (
    <button className="usage-meter" title={about} aria-label={`Usage. ${about}`} onClick={() => usageStore.set({ open: true })}>
      {subscriptions.map((l) => {
        const w = tightest(l);
        const level = w ? levelOf(w.percent) : "ok";
        return (
          <span key={l.kind} className={`usage-mini level-${level}`}>
            {level !== "ok" && "⚠ "}
            {providerName(l.kind)}
            <span className="usage-track">
              <span style={{ width: `${Math.min(100, w?.percent ?? 0)}%` }} />
            </span>
            {w ? percent(w.percent) : "–"}
          </span>
        );
      })}
      <span className="usage-today">{tokens(today.input + today.output)} tokens today</span>
    </button>
  );
}

export function UsageDialog() {
  const { open, report, error } = useStore(usageStore, (s) => s);
  if (!open) return null;
  const close = () => usageStore.set({ open: false });
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <DialogBox className="modal modal-usage" aria-label="Usage" onKeyDown={(e) => e.key === "Escape" && close()}>
        <div className="modal-head">
          <h2>Usage</h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body usage-body">
          {error && <p className="error-box">The usage figures couldn't be loaded: {error}</p>}
          {report ? <Dashboard report={report} /> : !error && <Spinner />}
        </div>
      </DialogBox>
    </div>
  );
}

function Dashboard({ report }: { report: UsageReport }) {
  const [range, setRange] = useState<Range>("week");
  const [asking, setAsking] = useState(false);
  const refresh = () => {
    setAsking(true);
    void loadUsage(true).finally(() => setAsking(false));
  };
  useEffect(refresh, []);
  const rows = inRange(report.rows, range, report.today);
  const all = total(rows);
  return (
    <>
      <section>
        <div className="row">
          <h3 className="grow">Subscriptions</h3>
          <button className="btn btn-small" disabled={asking} onClick={refresh}>
            {asking ? <Spinner /> : <Icon name="refresh" size={13} />} Refresh
          </button>
        </div>
        <div className="usage-limits">
          {PROVIDERS.filter((p) => p.kind === "claude-cli" || p.kind === "codex-cli").map((p) => (
            <Subscription key={p.kind} name={p.name} limits={report.limits.find((l) => l.kind === p.kind)} />
          ))}
        </div>
        <p className="muted small">These cover everything on your account, not only Amanuensis. Claude reports its figures with each answer, so they're as of your last request here. Codex is asked every 15 minutes.</p>
      </section>
      <div className="segmented" role="group" aria-label="Period">
        {(Object.keys(RANGES) as Range[]).map((r) => (
          <button key={r} className={range === r ? "on" : ""} aria-pressed={range === r} onClick={() => setRange(r)}>
            {RANGES[r]}
          </button>
        ))}
      </div>
      <div className="usage-tiles">
        <Tile name="Tokens" value={tokens(all.input + all.output)} note={`${tokens(all.input)} in (${tokens(all.cached)} from cache), ${tokens(all.output)} out`} />
        <Tile name="Requests" value={all.requests.toLocaleString("en-US")} note={all.unmeasured ? `${all.unmeasured} stopped early, with tokens not counted` : "All counted"} />
        <Tile name="Would have cost" value={costText(all)} note={`At API prices. Your subscriptions cover it.${all.unpriced ? ` Leaves out ${all.unpriced} requests with no known price.` : ""}`} />
        <Tile name="Paid API spending" value={dollars(0)} note="Paid APIs are off" />
      </div>
      {rows.length ? (
        <>
          <Chart data={buckets(report.rows, range, report.today)} by={range === "today" ? "hour" : "period"} />
          <Table title="By model" first="Model" list={groupBy(rows, (r) => `${providerName(r.kind)} · ${r.model}`)} />
          <Table title="By kind of work" first="Work" list={groupBy(rows, (r) => jobName(r.step))} />
        </>
      ) : (
        <p className="muted">Nothing has been counted in this period.</p>
      )}
      <p className="muted small">Counts are kept in data/usage.jsonl on this computer, without any of your text. Counting began when this feature was added. Codex costs are worked out from OpenAI's list prices of December 29, 2026.</p>
    </>
  );
}

function Subscription({ name, limits }: { name: string; limits?: Limits }) {
  return (
    <div className="usage-card">
      <div className="usage-card-name">{name}</div>
      {!limits && <p className="muted small">{name === "Claude" ? "Shown after your first request to Claude." : "No figures. Codex may not be installed or signed in."}</p>}
      {limits?.windows.map((w) => {
        const current = isCurrent(w);
        const level = current ? levelOf(w.percent) : "ok";
        return (
          <div key={w.name} className={`usage-window level-${level}`}>
            <div className="row">
              <span className="grow">{w.name}</span>
              <strong>
                {level !== "ok" && "⚠ "}
                {current ? `${percent(w.percent)} used` : "–"}
              </strong>
            </div>
            <div className="usage-track" role="meter" aria-label={`${name}, ${w.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={current ? w.percent : 0}>
              <span style={{ width: `${current ? Math.min(100, w.percent) : 0}%` }} />
            </div>
            <div className="muted small">{resetText(w)}</div>
          </div>
        );
      })}
      {limits && <div className="muted small">As of {new Date(limits.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>}
    </div>
  );
}

function Tile({ name, value, note }: { name: string; value: string; note: string }) {
  return (
    <div className="usage-card">
      <div className="muted small">{name}</div>
      <div className="usage-value">{value}</div>
      <div className="muted small">{note}</div>
    </div>
  );
}

function Chart({ data, by }: { data: Bucket[]; by: string }) {
  const [at, setAt] = useState<number | null>(null);
  const top = niceMax(Math.max(...data.map((b) => b.total)));
  const shown = PROVIDERS.filter((p) => data.some((b) => b.tokens[p.kind]));
  const every = Math.ceil(data.length / 8);
  const hit = at === null ? null : data[at];
  return (
    <section>
      <div className="row usage-chart-head">
        <h3 className="grow">Tokens</h3>
        {shown.map((p) => (
          <span key={p.kind} className="usage-key">
            <i className={`fill-${p.kind}`} /> {p.name}
          </span>
        ))}
      </div>
      <div className="usage-chart" onMouseLeave={() => setAt(null)}>
        {[1, 0.5, 0].map((f) => (
          <div key={f} className="usage-grid" style={{ bottom: `${f * 100}%` }}>
            <span>{tokens(top * f)}</span>
          </div>
        ))}
        <div className="usage-bars">
          {data.map((b, i) => (
            <div key={b.key} className="usage-slot" tabIndex={b.total ? 0 : -1} aria-label={`${b.label}: ${tokens(b.total)} tokens`} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}>
              <div className={`usage-bar ${at === i ? "on" : ""}`} style={{ height: `${(b.total / top) * 100}%` }}>
                {shown.map((p) => (b.tokens[p.kind] ? <span key={p.kind} className={`fill-${p.kind}`} style={{ flexGrow: b.tokens[p.kind] }} /> : null))}
              </div>
              {i % every === 0 && <span className="usage-x">{b.label}</span>}
            </div>
          ))}
        </div>
        {hit && at !== null && (
          <div className="usage-tip" style={at < data.length / 2 ? { left: `calc(${((at + 1) / data.length) * 100}% + 6px)` } : { right: `calc(${(1 - at / data.length) * 100}% + 6px)` }}>
            <div className="muted small">{hit.label}</div>
            {shown.map((p) => (
              <div key={p.kind}>
                <i className={`fill-${p.kind}`} /> <strong>{tokens(hit.tokens[p.kind] ?? 0)}</strong> {p.name}
              </div>
            ))}
          </div>
        )}
      </div>
      <details className="usage-details">
        <summary>Show as a table</summary>
        <table className="usage-table">
          <thead>
            <tr>
              <th>{by === "hour" ? "Hour" : "Date"}</th>
              {shown.map((p) => (
                <th key={p.kind}>{p.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data
              .filter((b) => b.total)
              .map((b) => (
                <tr key={b.key}>
                  <td>{b.label}</td>
                  {shown.map((p) => (
                    <td key={p.kind}>{(b.tokens[p.kind] ?? 0).toLocaleString("en-US")}</td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

function Table({ title, first, list }: { title: string; first: string; list: (Totals & { name: string })[] }) {
  return (
    <section>
      <h3>{title}</h3>
      <table className="usage-table">
        <thead>
          <tr>
            <th>{first}</th>
            <th>Requests</th>
            <th>In</th>
            <th>Out</th>
            <th>Would have cost</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td>{r.requests.toLocaleString("en-US")}</td>
              <td>{tokens(r.input)}</td>
              <td>{tokens(r.output)}</td>
              <td>{costText(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
