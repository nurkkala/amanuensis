import { commonPhrases } from "../lib/wording";
import { editorRef } from "../lib/app";
import { useEffect, useState } from "react";
import { privateUnit, type Unit } from "../../shared/unit";
import type { Records, Entry } from "../../shared/production";
import { access } from "../lib/privacy";
import { useStore } from "../lib/store";
import { app } from "../lib/app";
import { documentSignal } from "../lib/session";
import { call } from "../lib/api";
import { identity, localCandidate } from "../../shared/privacy";
const blank: Unit = { outcomes: "", lessons: [], briefs: [] };
export function PrivateUnit({ id,expanded }: { id: string;expanded?:boolean }) {
  const settings = useStore(app, (s) => s.settings);
  const { trust, ask } = useStore(access, (s) => s);
  const local = settings?.backends.find((b) => localCandidate(b) && identity(b) === trust);
  const clouds = settings?.backends.filter((b) => b.kind === "claude-cli") ?? [];
  const [cloud, pick] = useState("");
  const [unit, set] = useState<Unit>(blank);
  const [item, select] = useState<Entry>();
  const [name, rename] = useState("");
  const [records, load] = useState<Records>();
  const [busy, wait] = useState("");
  const [message, say] = useState("");
  const url = "/api/private/units/" + id;
  useEffect(()=>{
    if(!expanded) return;
    let live=true;
    void call<Records>("GET",url,undefined,documentSignal()).then(data=>{
      if(live)load(data);
    }).catch(error=>{if(live)say(String(error))});
    return ()=>{live=false};
  },[expanded,url]);
  const dirty = (item?.body ?? JSON.stringify(blank)) !== JSON.stringify(unit) || name !== (item?.name ?? "");
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function annotate(index: number, fields: Partial<Pick<Unit["briefs"][number], "verified" | "notes">>) {
    set({ ...unit, briefs: unit.briefs.map((b, i) => (i === index ? { ...b, ...fields } : b)) });
  }
  function change(e?: Entry) {
    set(e ? privateUnit.parse(JSON.parse(e.body)) : blank);
    select(e);
    rename(e?.name ?? "");
    say("");
  }
  async function run(status: string, fn: () => Promise<void>) {
    wait(status);
    say("");
    try {
      await fn();
    } catch (e) {
      say(String(e));
    } finally {
      wait("");
    }
  }
  async function save(next: Unit) {
    const entry: Entry = {
      kind: "Private unit",
      name: name.trim() || "Unit " + new Date().toLocaleString(),
      id: item?.id ?? crypto.randomUUID(),
      at: Date.now(),
      body: JSON.stringify(privateUnit.parse(next)),
    };
    const data = await call<Records>(
      "POST",
      url,
      { item: entry, scope: "Document", rev: records?.Document?.rev ?? null },
      documentSignal(),
    );
    load(data);
    change(entry);
    say("Saved on this computer.");
  }
  function edit(i: number, lesson: string, topics: string[]) {
    set({
      ...unit,
      lessons: unit.lessons.map((l, j) => (i === j ? { lesson, topics } : l)),
    });
  }
  return (
    <details
      className="private-unit" open={expanded}
      onToggle={(e) => {
        if (!expanded && e.currentTarget.open && !records && !busy)
          void run("Loading…", async () => load(await call("GET", url, undefined, documentSignal())));
      }}
    >
      <summary>Private unit · outcomes to research</summary>
      <p>Keep proprietary outcomes here, outside the manuscript. Save before switching views. Local storage is unencrypted.</p>
      {ask ? <strong>Use the top bar to return to Local only.</strong> : null}
      <fieldset disabled={!!busy || !records || ask}>
        <select
          aria-label="Saved private units"
          disabled={dirty}
          value={item?.id ?? ""}
          onChange={(e) => change(records?.Document?.items.find((x) => x.id === e.target.value))}
        >
          <option value="">New unit</option>
          {records?.Document?.items
            .filter((e) => e.kind === "Private unit")
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
        </select>
        <input
          aria-label="Private unit name"
          placeholder="Private unit name"
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
        <label>
          1 · Private learning outcomes
          <textarea
            rows={5}
            spellCheck={false}
            autoComplete="off"
            value={unit.outcomes}
            onChange={(e) => set({ ...unit, outcomes: e.target.value })}
          />
        </label>
        <label>
          Never release these words or names
          <textarea
            rows={2}
            placeholder="One private term per line"
            autoComplete="off"
            spellCheck={false}
            value={unit.blocked ?? ""}
            onChange={(e) => set({ ...unit, blocked: e.target.value })}
          />
        </label>
        <button
          className="btn"
          disabled={!unit.outcomes.trim() || !local}
          onClick={() =>
            run("Planning locally…", async () => {
              const plan = await call<Pick<Unit, "lessons">>(
                "POST",
                "/api/private/plan",
                { backend: local?.id, outcomes: unit.outcomes },
                documentSignal(),
              );
              set({ ...unit, lessons: plan.lessons });
              say("Check every heading before saving.");
            })
          }
        >
          {unit.lessons.length ? "Replace plan" : "Plan lessons"} · {local?.model ?? "Trust a model in Local only first"}
        </button>
        <p>
          2 · Rewrite every heading as a public subject. Remove private names, codes and distinctive wording. One topic per line.
        </p>
        {unit.lessons.map((l, i) => (
          <article key={i}>
            <input aria-label={"Lesson " + (i + 1)} value={l.lesson} onChange={(e) => edit(i, e.target.value, l.topics)} />
            <textarea
              aria-label={"Topics " + (i + 1)}
              rows={Math.min(10, l.topics.length + 1)}
              value={l.topics.join("\n")}
              onChange={(e) => edit(i, l.lesson, e.target.value.split("\n"))}
            />
            <button
              className="btn"
              onClick={() =>
                set({
                  ...unit,
                  lessons: unit.lessons.filter((_, j) => i !== j),
                })
              }
            >
              Remove lesson
            </button>
          </article>
        ))}
        <button
          className="btn"
          onClick={() =>
            set({
              ...unit,
              lessons: [...unit.lessons, { lesson: "", topics: [""] }],
            })
          }
        >
          Add lesson
        </button>
        <button className="btn" onClick={() => run("Saving…", () => save(unit))}>
          Save privately
        </button>
        {dirty && (
          <button className="btn" onClick={() => change(item)}>
            Discard unsaved changes
          </button>
        )}
        <p>
          3 · Research one topic at a time. Only the selected pair of titles goes into the research prompt. Review the release
          before sending.
        </p>
        {clouds.length ? (
          <select aria-label="Research service" value={cloud || clouds[0].id} onChange={(e) => pick(e.target.value)}>
            {clouds.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label} · cloud
              </option>
            ))}
          </select>
        ) : (
          <p>Protected web research requires Claude CLI with web tools in online mode.</p>
        )}
        {unit.lessons.map((l, i) => (
          <article key={i}>
            <strong>{l.lesson}</strong>
            {l.topics.map((topic, j) => (
              <div key={j}>
                <button
                  className="btn"
                  disabled={dirty || !item || !clouds.length}
                  onClick={() =>
                    run("Review release, then wait for research…", async () => {
                      const backend = cloud || clouds[0].id;
                      const data = await call<Unit["briefs"][number]["data"]>(
                        "POST",
                        "/api/private/research/" + id + "/" + item?.id,
                        { lesson: l.lesson, topic, backend },
                        documentSignal(),
                      );
                      const next = {
                        ...unit,
                        briefs: [
                          {
                            lesson: l.lesson,
                            topic,
                            at: Date.now(),
                            model: backend,
                            data,
                          },
                          ...unit.briefs,
                        ],
                      };
                      set(next);
                      await save(next);
                    })
                  }
                >
                  Research ↗ {topic}
                </button>
              </div>
            ))}
          </article>
        ))}
      </fieldset>
      <p role="status">{busy || message}</p>
      {unit.briefs.length > 0 && (
        <p>
          4 · Write in your own words. Verify each source, close it, and explain the idea from memory. Cite ideas and evidence.
          Links open external sites.
        </p>
      )}
      <WordingCheck />
      {unit.briefs.map((b, index) => (
        <details key={b.at}>
          <summary>
            {b.lesson} / {b.topic}
          </summary>
          <small>
            {b.model} · {new Date(b.at).toLocaleString()} · {b.verified?.length ?? 0} of {b.data.sources.length} checked
          </small>
          {(["Paper", "Book", "Article"] as const)
            .filter((kind) => !b.data.sources.some((r) => r.kind === kind))
            .map((kind) => (
              <p key={kind}>No {kind.toLowerCase()} returned. Check a library or publisher catalogue.</p>
            ))}
          <ol>
            {b.data.questions.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ol>
          {b.data.sources.map((r, i) => (
            <p key={i}>
              {r.kind} ·{" "}
              <a href={r.url} target="_blank" rel="noreferrer noopener">
                {r.title}
              </a>{" "}
              ({new URL(r.url).hostname})<br />
              {r.investigate}
              <label>
                <input
                  type="checkbox"
                  disabled={!!busy || ask}
                  checked={b.verified?.includes(i) ?? false}
                  onChange={(e) =>
                    annotate(index, {
                      verified: e.target.checked ? [...(b.verified ?? []), i] : (b.verified ?? []).filter((n) => n !== i),
                    })
                  }
                />{" "}
                I checked this source
              </label>
            </p>
          ))}
          <label>
            My private reading notes
            <textarea
              disabled={!!busy || ask}
              spellCheck={false}
              rows={5}
              value={b.notes ?? ""}
              onChange={(e) => annotate(index, { notes: e.target.value })}
            />
          </label>
          <button className="btn" disabled={!!busy || !dirty || ask} onClick={() => run("Saving…", () => save(unit))}>
            Save reading notes
          </button>
        </details>
      ))}
    </details>
  );
}

function WordingCheck() {
  const [excerpt, change] = useState("");
  const [hits, set] = useState<string[]>();
  return (
    <details>
      <summary>Check for shared wording locally</summary>
      <p>
        Paste a short source excerpt for comparison with the current editor text. This field stays in memory and clears on
        comparison. Exact matches of eight or more words can indicate passages to revisit. Paraphrases, ideas and other sources
        still need citation checks.
      </p>
      <textarea
        aria-label="Source excerpt"
        maxLength={30000}
        rows={4}
        value={excerpt}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => {
          change(e.target.value);
          set(undefined);
        }}
      />
      <button
        className="btn"
        disabled={!excerpt.trim()}
        onClick={() => {
          const editor = editorRef.current;
          if (editor) {
            set(commonPhrases(excerpt, editor.getText()));
            change("");
          }
        }}
      >
        Compare and clear excerpt
      </button>
      {hits && (
        <>
          <p role="status">
            {hits.length === 20 ? "At least " : ""}
            {hits.length} exact matches in this draft snapshot
          </p>
          {hits.map((h, i) => (
            <p key={i}>{h}</p>
          ))}
          <button className="btn" onClick={() => set(undefined)}>
            Clear matches
          </button>
        </>
      )}
    </details>
  );
}
