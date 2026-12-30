import { useState, useEffect } from "react";
import { GROUP_LABEL } from "../../shared/checks";
import { computeDocument } from "../../shared/quantities";
import { app, editorRef } from "../lib/app";
import { currentMarkdown } from "../lib/saving";
import { exportApi } from "../lib/export";
import { getKv, readInfo } from "../lib/codeinfo";
import { parseAttrs } from "../lib/pandoc";
import type { Passage } from "../lib/evidenceMap";
import { checkStore } from "../lib/checkup";
import { useStore } from "../lib/store";

const presets: Record<string, string[]> = {
  "Journal article": ["requirements"],
  "Textbook chapter": ["requirements"],
  "Technical specification": [],
  "Creative manuscript": ["acronyms", "requirements", "units", "argument", "evidence"],
};
export function Preflight({ needs, jump }: { needs: Passage[]; jump: (pos: number) => void }) {
  const id = app.get().docId ?? "",
    key = "publication-" + id;
  const [profile, set] = useState(() => localStorage.getItem(key) || "Journal article");
  const [disabled, omit] = useState(() => new Set(localStorage.getItem(key + profile)?.split(",") ?? presets[profile]));
  const [ready, report] = useState("Checking export tools…");
  const findings = useStore(checkStore, (s) => s.findings);
  useEffect(() => {
    void exportApi
      .info(id)
      .then((info) =>
        report(
          info.pandoc && !info.pandoc.tooOld
            ? "Pandoc " + info.pandoc.version + " available · " + info.engines.length + " PDF engines"
            : "Install a supported Pandoc for formatted export.",
        ),
      )
      .catch((e) => report(String(e)));
  }, [id]);
  const labels: Record<string, string> = { ...GROUP_LABEL, evidence: "Evidence and figures", alt: "Image descriptions", variables: "Formulas" };
  const rows: { group: string; title: string; detail: string; pos?: number }[] = findings
    .filter((f) => f.level !== "note")
    .map((f) => ({ ...f, pos: f.places[0]?.from }));
  for (const p of needs)
    rows.push({
      group: "evidence",
      title: p.title,
      pos: p.pos,
      detail:
        p.links
          .filter((l) => l.attention)
          .map((l) => l.status)
          .join(", ") || p.kind,
    });
  editorRef.current?.state.doc.descendants((n, pos) => {
    if (n.type.name === "codeBlock" && ["chart", "mermaid", "illustration"].includes(n.attrs.language)) {
      const info = readInfo(n.attrs.info, n.attrs.language);
      if (!info || !getKv(info, "caption").trim()) rows.push({ group: "alt", title: "Missing figure caption", detail: n.attrs.language, pos });
    }
    if (["image", "inlineImage"].includes(n.type.name) && !String(getKv(parseAttrs(n.attrs.pandocAttrs), "alt") || n.attrs.alt || "").trim())
      rows.push({ group: "alt", title: "Missing image description", detail: n.attrs.src, pos });
  });
  try {
    computeDocument(currentMarkdown());
  } catch (e) {
    rows.push({ group: "variables", title: "Check Trace variables", detail: String(e) });
  }
  const visible = rows.filter((r) => !disabled.has(r.group));
  return (
    <div className="modal-body">
      <p>Current document checks · {visible.length} findings in the selected groups. Run whole-document checks for additional review.</p>
      <label>
        Publication profile{" "}
        <select
          className="input"
          value={profile}
          onChange={(e) => {
            const v = e.target.value;
            set(v);
            localStorage.setItem(key, v);
            omit(new Set(localStorage.getItem(key + v)?.split(",") ?? presets[v]));
          }}
        >
          {Object.keys(presets).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <details>
        <summary>Choose criteria</summary>
        {Object.entries(labels).map(([group, name]) => (
          <div key={group}>
            <label>
              <input
                type="checkbox"
                checked={!disabled.has(group)}
                onChange={(e) => {
                  const copy = new Set(disabled);
                  if (e.target.checked) copy.delete(group);
                  else copy.add(group);
                  omit(copy);
                  localStorage.setItem(key + profile, [...copy].join(","));
                }}
              />
              {name}
            </label>
          </div>
        ))}
      </details>
      <p>{ready}</p>
      {Object.entries(labels).map(([key, name]) => {
        const issues = visible.filter((r) => r.group === key);
        return (
          issues.length > 0 && (
            <details open key={key}>
              <summary>
                {name} · {issues.length}
              </summary>
              {issues.map((r, i) => (
                <button className="evidence-row" key={i} disabled={r.pos === undefined} onClick={() => jump(r.pos!)}>
                  <strong>{r.title}</strong>
                  <span>{r.detail}</span>
                </button>
              ))}
            </details>
          )
        );
      })}
    </div>
  );
}
