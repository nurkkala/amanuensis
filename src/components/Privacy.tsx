import { useEffect, useRef, useState } from "react";
import { identity, localCandidate, type Pending } from "../../shared/privacy";
import { access, tabHeaders } from "../lib/privacy";
import { api } from "../lib/api";
import { app } from "../lib/app";
import { useStore } from "../lib/store";
import { Icon } from "./common";
import "../styles/privacy.css";

export function Privacy() {
  const settings = useStore(app, (s) => s.settings);
  const { ask, trust } = useStore(access, (s) => s);
  const statuses = useStore(app, (s) => s.statuses);
  useEffect(() => access.set({ offline: settings?.offline === true }), [settings?.offline]);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState("");
  const local = settings?.backends.filter(localCandidate) ?? [];
  const writer = local.find((b) => b.id === settings?.roles.writer);
  const state = !settings
    ? "Settings unavailable"
    : !writer
      ? ""
      : statuses.some((s) => s.id === writer.id && !s.ok)
        ? "AI unavailable"
        : identity(writer) === trust
          ? "AI confirmed"
          : "Confirm AI";
  async function refresh() {
    setChecking(true);
    setProblem("");
    try {
      if (!settings) {
        const loaded = await api.settings();
        if (!app.get().settings) app.set({ settings: loaded });
      } else {
        const list = await api.status();
        if (app.get().settings === settings) app.set({ statuses: list });
      }
    } catch {
      setProblem("Could not reach the app server. Check the connection and try again.");
    } finally {
      setChecking(false);
    }
  }
  const [open, set] = useState(false);
  const [pending, show] = useState<Pending | null>(null);
  const control = useRef<HTMLDialogElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);
  const [checked, check] = useState("");
  const [error, fail] = useState("");
  useEffect(() => {
    let stopped = false;
    let timer: number;
    async function poll() {
      try {
        const res = await fetch("/api/privacy/pending", {
          headers: tabHeaders(),
          cache: "no-store",
        });
        if (!res.ok) throw Error();
        const item: Pending | null = await res.json();
        if (!stopped) show((prev) => (prev?.id === item?.id ? prev : item));
      } catch {
        if (!stopped) show(null);
      }
      if (!stopped) timer = window.setTimeout(poll, access.get().active ? 350 : 1500);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    const review = () => set(true);
    window.addEventListener("am-model-access", review);
    return () => window.removeEventListener("am-model-access", review);
  }, []);
  useEffect(() => {
    if (open) control.current?.showModal();
  }, [open]);
  useEffect(() => {
    if (pending) confirm.current?.showModal();
  }, [pending]);
  async function decide(allow: boolean) {
    if (!pending) return;
    try {
      const res = await fetch("/api/privacy/decision", {
        method: "POST",
        headers: { ...tabHeaders(), "content-type": "application/json" },
        body: JSON.stringify({ id: pending.id, allow }),
      });
      if (!res.ok && res.status !== 409) throw Error();
      show((old) => (old?.id === pending.id ? null : old));
    } catch {
      fail("Could not reach the local server. Unapproved requests expire automatically.");
    }
  }
  return (
    <>
      <button
        className={"privacy-switch " + (ask ? "caution" : "")}
        aria-label={ask ? "⚠ Cloud · ask" : "Local only"}
        aria-description={state}
        title={writer ? writer.model + " · " + state : "Model access"}
        onClick={() => set(true)}
      >
        <span className="access-label">
          {!ask && <Icon name="lock" size={14} />}
          {ask ? "⚠ Cloud · ask" : "Local only"}
        </span>
        {!ask && state && <span className="access-state">{state}</span>}
      </button>
      {open && (
        <dialog aria-label="Model access" className="privacy-dialog" ref={control} onClose={() => set(false)}>
          <h2>Model access</h2>
          <p>
            Local only blocks ordinary cloud prompts and web research. Private unit research has a separate,
            one-time approval for public headings. Reloading resets access.
          </p>
          <p>
            Confirm a model only if you control the server and know it runs offline without forwarding prompts. A
            localhost address alone cannot prove this.
          </p>
          <button className="btn" onClick={() => access.set({ trust: "", ask: false })}>
            Lock external access and clear trust
          </button>
          <h3>Local models</h3>
          {settings && settings.watch.mode !== "off" && local.some(b => b.id === settings.roles.watcher) && (
            <p>Confirming the Watcher starts a local review of the open manuscript. It begins near your cursor. Pause or cancel in Editorial notes.</p>
          )}
          {!settings && <p role="alert">Model settings are unavailable. Retry to load the list.</p>}
          {local.map((b) => {
            const status = statuses.find((s) => s.id === b.id);
            return (
              <p key={b.id}>
                <button className="btn" onClick={() => access.set({ trust: identity(b), ask: false })}>
                  {trust === identity(b) ? "✓ Trusted" : "I control this model"} · {b.model} · {b.baseUrl}
                </button>
                <br />
                <small>
                  {b.label}
                  {writer?.id === b.id && " · Writer"}{settings?.roles.watcher === b.id && " · Watcher"} ·{" "}
                  {status ? (status.ok ? "Reachable" : status.detail) : "Connection unknown"}
                </small>
              </p>
            );
          })}
          {settings && !local.length && (
            <p>Set a model name and loopback address in Settings to enable local use.</p>
          )}
          <p>
            <button className="btn" disabled={checking} onClick={() => void refresh()}>
              {checking ? "Checking…" : settings ? "Check connections" : "Retry settings"}
            </button>
          </p>
          {problem && <p role="alert">{problem}</p>}
          {settings && !settings.offline && (
            <button className="btn caution" onClick={() => access.set({ ask: !ask })}>
              {ask ? "Return to Local only" : "Allow cloud requests with individual approval"}
            </button>
          )}
          <p>
            Cloud prompts may include manuscript text, notes and style rules. Keep Local only on for proprietary
            work.
          </p>
          <button className="btn" onClick={() => control.current?.close()}>
            Done
          </button>
        </dialog>
      )}
      {pending && (
        <dialog
          key={pending.id}
          className="privacy-dialog police"
          ref={confirm}
          aria-labelledby="cloud-warning"
          onCancel={(e) => {
            e.preventDefault();
            void decide(false);
          }}
        >
          <h2 id="cloud-warning">⚠ Data will leave this computer</h2>
          <strong>{pending.destination}</strong>
          <p>
            {pending.headings
              ? "Topic research. Check both headings for confidential terms or implied learning outcomes."
              : "Review every field for private information."}{" "}
            {pending.web && "Public web services may receive queries."}
          </p>
          {pending.headings?.lesson ? (
            <>
              <dl className="release-titles">
                <dt>Lesson</dt>
                <dd>{pending.headings.lesson}</dd>
                <dt>Topic</dt>
                <dd>{pending.headings.topic}</dd>
              </dl>
              <details>
                <summary>Inspect the full model prompt</summary>
                <pre tabIndex={0}>{pending.content}</pre>
              </details>
            </>
          ) : (
            <pre tabIndex={0}>{pending.content}</pre>
          )}
          <label>
            <input
              type="checkbox"
              defaultChecked={false}
              onChange={(e) => check(e.target.checked ? pending.id : "")}
            />{" "}
            I have checked the content and can share it externally.
          </label>
          <p>
            <button className="btn" onClick={() => void decide(false)}>
              Cancel
            </button>{" "}
            <button className="btn caution" disabled={checked !== pending.id} onClick={() => void decide(true)}>
              Send once
            </button>
          </p>
          {error && <p role="alert">{error}</p>}
        </dialog>
      )}
    </>
  );
}
