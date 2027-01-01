import { DEFAULT_HIERARCHY, hierarchyProblem, withLastingIds } from "../../shared/curriculum";
import { useEffect, useState } from "react";
import type { BackendConfig, BackendKind, BackendStatus, Role, Settings } from "../../shared/schemas";
import { api } from "../lib/api";
import { app, reportError, toast } from "../lib/app";
import { backendName } from "../lib/models";
import { uid, useStore } from "../lib/store";
import { LevelsSection } from "./Levels";
import { DialogBox, Icon, Spinner } from "./common";
import { ModelField } from "./ModelField";
import { openStyleGuide } from "./StyleGuide";

const KIND_INFO: Record<BackendKind, { name: string; blurb: string; fields: ("model" | "baseUrl" | "apiKey" | "command")[] }> = {
  "claude-cli": { name: "Claude Code CLI", blurb: "Runs `claude -p` so requests use your Claude subscription. Web search via Claude Code's tools.", fields: ["model", "command"] },
  "codex-cli": { name: "Codex CLI", blurb: "Runs `codex exec` so requests use your ChatGPT subscription. Web search via --search.", fields: ["model", "command"] },
  ollama: { name: "Ollama", blurb: "Local models via Ollama. Web research is done by Amanuensis with the search provider below.", fields: ["model", "baseUrl"] },
  openai: { name: "Local server", blurb: "oMLX, LM Studio, vLLM, llama.cpp server… a local or LAN server with an OpenAI-compatible /v1 endpoint. Cloud APIs are not allowed.", fields: ["model", "baseUrl", "apiKey"] },
  demo: { name: "Demo", blurb: "Canned responses for trying the interface. No AI.", fields: [] },
};

const ROLE_INFO: Record<Role, { name: string; blurb: string }> = {
  watcher: { name: "Watcher", blurb: "Reviews the open manuscript and follows edits. Choose a local model you control or Demo." },
  researcher: { name: "Researcher", blurb: "Fact-checks claims and finds evidence on the web." },
  writer: { name: "Writer", blurb: "Rewrites, drafts, chats and reviews the whole document." },
  figures: { name: "Figures", blurb: "Draws and changes diagrams and illustrations, and designs charts." },
};

/** Takes effect at once, and only in this browser. */
function Appearance() {
  const theme = useStore(app, (s) => s.theme);
  return (
    <section className="appearance">
      <h3>Appearance</h3>
      <div className="segmented" role="radiogroup" aria-label="Appearance">
        {(["light", "dark"] as const).map((t) => (
          <button key={t} role="radio" aria-checked={theme === t} className={theme === t ? "on" : ""} onClick={() => app.set({ theme: t })}>
            {t === "light" ? "Light" : "Dark"}
          </button>
        ))}
      </div>
    </section>
  );
}

export function SettingsDialog() {
  const open = useStore(app, (s) => s.settingsOpen);
  const saved = useStore(app, (s) => s.settings);
  // Levels are for curriculum material, so they show while a document of that kind is open.
  const curriculum = useStore(app, (s) => !!s.docId && s.meta.mode === "curriculum");
  const [draft, setDraft] = useState<Settings | null>(null);
  const [statuses, setStatuses] = useState<Record<string, BackendStatus | "testing">>({});

  useEffect(() => {
    if (!open || !saved) return;
    setDraft(structuredClone(saved));
    api
      .status()
      .then((list) => setStatuses(Object.fromEntries(list.map((s) => [s.id, s]))))
      .catch(reportError);
  }, [open, saved]);

  if (!open || !draft) return null;
  const close = () => app.set({ settingsOpen: false });
  const setBackend = (id: string, patch: Partial<BackendConfig>) => setDraft({ ...draft, backends: draft.backends.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const test = async (b: BackendConfig) => {
    setStatuses((s) => ({ ...s, [b.id]: "testing" }));
    try {
      const st = await api.testBackend(b);
      setStatuses((s) => ({ ...s, [b.id]: { ...st, id: b.id } }));
    } catch (err) {
      setStatuses((s) => ({ ...s, [b.id]: { id: b.id, ok: false, detail: (err as Error).message, models: [], nativeWeb: false } }));
    }
  };
  const add = (kind: BackendKind) => {
    const b: BackendConfig = {
      id: `${kind}-${uid()}`,
      kind,
      label: KIND_INFO[kind].name,
      model: "",
      baseUrl: kind === "ollama" ? "http://localhost:11434" : kind === "openai" ? "http://localhost:1234/v1" : "",
      apiKey: "",
      command: kind === "claude-cli" ? "claude" : kind === "codex-cli" ? "codex" : "",
    };
    setDraft({ ...draft, backends: [...draft.backends, b] });
  };
  const remove = (id: string) => setDraft({ ...draft, backends: draft.backends.filter((b) => b.id !== id) });
  const save = async () => {
    const problem = draft.curriculum && hierarchyProblem(draft.curriculum);
    if (problem) return toast(problem);
    try {
      const next = await api.saveSettings({ ...draft, curriculum: draft.curriculum && withLastingIds(draft.curriculum) });
      app.set({ settings: next, settingsOpen: false });
      toast("Settings saved");
    } catch (err) {
      reportError(err);
      toast((err as Error).message); // the status bar is behind this dialog
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <DialogBox className="modal modal-settings" aria-label="Settings" onKeyDown={(e) => e.key === "Escape" && close()}>
        <div className="modal-head">
          <h2>Settings</h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body settings-body">
          <Appearance />
          <section>
            <h3>Who does what</h3>
            <p className="muted small">Give each job to any backend: for example, a local Ollama model watching, and Claude doing the research.</p>
            <div className="roles">
              {(Object.keys(ROLE_INFO) as Role[]).map((role) => (
                <label key={role} className="role">
                  <div>
                    <div className="role-name">{ROLE_INFO[role].name}</div>
                    <div className="muted small">{ROLE_INFO[role].blurb}</div>
                    {role === "figures" && /^(claude|codex)-cli$/.test(draft.backends.find((b) => b.id === draft.roles.figures)?.kind ?? "") && (
                      <div className="muted small">Each request goes to this service, with the passage it draws from, the text around it, and the document's title, description, style notes and outline.</div>
                    )}
                  </div>
                  <select className="input" value={draft.roles[role] ?? ""} onChange={(e) => setDraft({ ...draft, roles: { ...draft.roles, [role]: e.target.value } })}>
                    {role === "figures" && <option value="">Same as Writer</option>}
                    {draft.backends.map((b) => {
                      const st = statuses[b.id];
                      const mark = st && st !== "testing" ? (st.ok ? "● " : "○ ") : "";
                      return (
                        <option key={b.id} value={b.id}>
                          {mark}
                          {backendName(b, Object.values(statuses).filter((x) => x !== "testing"))}
                        </option>
                      );
                    })}
                  </select>
                </label>
              ))}
            </div>
          </section>

          <section>
            <h3>Watching</h3>
            <div className="segmented">
              {(["off", "pauses", "active"] as const).map((m) => (
                <button key={m} className={draft.watch.mode === m ? "on" : ""} onClick={() => setDraft({ ...draft, watch: { ...draft.watch, mode: m } })}>
                  {m === "off" ? "Off: only when asked" : m === "pauses" ? "On pauses" : "Active"}
                </button>
              ))}
            </div>
            <p className="muted small">
              {draft.watch.mode === "off"
                ? "Nothing runs unless you ask."
                : draft.watch.mode === "pauses"
                  ? "Starts with the open manuscript, then reviews finished paragraphs after a pause or when you move on."
                  : "Starts with the open manuscript, then reviews edits after each pause, even mid-sentence. Uses the most tokens."}
            </p>
            <div className="row">
              <label className="field">
                <span className="field-label">Pause before reviewing: {(draft.watch.delayMs / 1000).toFixed(1)} s</span>
                <input type="range" min={1000} max={10000} step={500} value={draft.watch.delayMs} onChange={(e) => setDraft({ ...draft, watch: { ...draft.watch, delayMs: Number(e.target.value) } })} />
              </label>
              <label className="toggle">
                <input type="checkbox" checked={draft.watch.autoFactCheck} onChange={(e) => setDraft({ ...draft, watch: { ...draft.watch, autoFactCheck: e.target.checked } })} />
                Fact-check claims automatically
              </label>
            </div>
          </section>

          <section>
            <h3>Backends</h3>
            <div className="backends">
              {draft.backends.map((b) => {
                const info = KIND_INFO[b.kind];
                const st = statuses[b.id];
                return (
                  <div key={b.id} className="backend">
                    <div className="backend-head">
                      <span className={`dot ${st === "testing" ? "testing" : st ? (st.ok ? "ok" : "bad") : ""}`} />
                      <input className="input input-plain backend-label" value={b.label} onChange={(e) => setBackend(b.id, { label: e.target.value })} />
                      <span className="tag">{info.name}</span>
                      <span className="grow" />
                      <button className="btn btn-small" onClick={() => test(b)}>
                        {st === "testing" ? <Spinner /> : "Test"}
                      </button>
                      <button className="icon-btn subtle" onClick={() => remove(b.id)} aria-label={`Remove ${b.label}`}>
                        <Icon name="trash" size={14} />
                      </button>
                    </div>
                    <div className="muted small">{info.blurb}</div>
                    {st && st !== "testing" && <div className={`small status-line ${st.ok ? "ok" : "bad"}`}>{st.detail}</div>}
                    <div className="backend-fields">
                      {info.fields.includes("model") && (
                        <ModelField backend={b} status={st === "testing" ? undefined : st} onChange={(model) => setBackend(b.id, { model })} />
                      )}
                      {info.fields.includes("baseUrl") && (
                        <label>
                          <span className="field-label">Base URL</span>
                          <input className="input" value={b.baseUrl} onChange={(e) => setBackend(b.id, { baseUrl: e.target.value })} />
                        </label>
                      )}
                      {info.fields.includes("apiKey") && (
                        <label>
                          <span className="field-label">API key (if required)</span>
                          <input className="input" type="password" value={b.apiKey} onChange={(e) => setBackend(b.id, { apiKey: e.target.value })} />
                        </label>
                      )}
                      {b.kind === "ollama" && (
                        <label className="toggle" title="For models that can reason before answering, such as Gemma 4 or Qwen 3. Slower, and not always better.">
                          <input type="checkbox" checked={!!b.think} onChange={(e) => setBackend(b.id, { think: e.target.checked })} />
                          Let the model think (slower)
                        </label>
                      )}
                      {info.fields.includes("command") && (
                        <label>
                          <span className="field-label">Command</span>
                          <input className="input mono" value={b.command} onChange={(e) => setBackend(b.id, { command: e.target.value })} />
                        </label>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="row add-backend">
              <span className="muted small">Add:</span>
              {(Object.keys(KIND_INFO) as BackendKind[])
                .filter((k) => k !== "demo")
                .map((k) => (
                  <button key={k} className="chip" onClick={() => add(k)}>
                    + {KIND_INFO[k].name}
                  </button>
                ))}
            </div>
          </section>

          {curriculum && <LevelsSection value={draft.curriculum ?? DEFAULT_HIERARCHY} onChange={(h) => setDraft({ ...draft, curriculum: h })} />}

          <section>
            <h3>Style guide</h3>
            <p className="muted small">Preferred terms, a glossary and house rules, followed in everything Amanuensis writes and suggests.</p>
            <button className="btn" onClick={() => (close(), openStyleGuide("everywhere"))}>
              Open style guide
            </button>
          </section>

          <section>
            <h3>Web research for local models</h3>
            <p className="muted small">Claude Code and Codex search the web themselves. For Ollama and local servers, Amanuensis searches with this provider, reads the top pages, and passes them to the model as evidence.</p>
            <div className="row">
              <select className="input" value={draft.search.provider} onChange={(e) => {
                // A key belongs to one service, so another service starts without one.
                const provider = e.target.value as Settings["search"]["provider"];
                setDraft({ ...draft, search: { ...draft.search, provider, apiKey: provider === saved?.search.provider ? saved.search.apiKey : "" } });
              }}>
                <option value="wikipedia">Wikipedia (no key needed)</option>
                <option value="searxng">SearXNG (self-hosted)</option>
                <option value="brave">Brave Search API</option>
                <option value="tavily">Tavily</option>
                <option value="none">None</option>
              </select>
              {draft.search.provider === "searxng" && (
                <input className="input" placeholder="http://localhost:8080" value={draft.search.baseUrl} onChange={(e) => setDraft({ ...draft, search: { ...draft.search, baseUrl: e.target.value } })} />
              )}
              {(draft.search.provider === "brave" || draft.search.provider === "tavily") && (
                <input className="input" type="password" placeholder="API key" value={draft.search.apiKey} onChange={(e) => setDraft({ ...draft, search: { ...draft.search, apiKey: e.target.value } })} />
              )}
            </div>
            <label className="field scholarly-setting">
              <span className="field-label">Also search scholarly papers</span>
              <select className="input" value={draft.search.scholarly ?? "auto"} onChange={(e) => setDraft({ ...draft, search: { ...draft.search, scholarly: e.target.value as "auto" | "always" | "off" } })}>
                <option value="auto">When the topic calls for it</option>
                <option value="always">Always</option>
                <option value="off">Never</option>
              </select>
              <span className="muted small">Crossref and OpenAlex, plus PubMed for medicine and biology and arXiv for physics, maths and computing. No keys needed. Only the search terms are sent.</span>
            </label>
          </section>
        </div>
        <div className="modal-actions modal-foot">
          <span className="muted small">Saved to data/settings.json on this machine.</span>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save}>
            Save
          </button>
        </div>
      </DialogBox>
    </div>
  );
}
