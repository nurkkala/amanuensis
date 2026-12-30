// The Checks tab: whole-document findings grouped by kind, each with every place it
// concerns, a fix where one is safe, and a way to say "never mind".
import { capital, counted, everyOne, inWords } from "../../shared/counts";
import { useState } from "react";
import { GROUP_LABEL, type CheckFinding, type FindingGroup } from "../../shared/checks";
import { backendLabel } from "../lib/app";
import { answerOffer, applyFix, checkDocument, checkStore, fixPlaces, highlight, ignoreAlways, ignoreOnce, jump, preferName, stopChecking } from "../lib/checkup";
import { useStore } from "../lib/store";
import { AuthorLine } from "./cards";
import { Icon, Spinner } from "./common";
import { compareCopies } from "./RepeatDialog";
import { openStyleGuide } from "./StyleGuide";

const mainOnes = (list: CheckFinding[]) => list.filter((f) => f.level !== "note");

export function CheckCount() {
  const n = useStore(checkStore, (s) => (s.active ? mainOnes(s.findings).length : 0));
  const running = useStore(checkStore, (s) => !!s.running);
  return running ? <Spinner /> : n > 0 ? <span className="count">{n}</span> : null;
}

export function ChecksTab() {
  const { findings, changed, running, error, last, doc } = useStore(checkStore, (s) => s);
  const notes = findings.filter((f) => f.level === "note");
  const main = mainOnes(findings);
  const groups = [...new Set(main.map((f) => f.group))];
  return (
    <div className="checks">
      <div className="ck-top">
        <div className="row">
          {running ? (
            <button className="btn btn-small" onClick={stopChecking}>
              <Icon name="stop" size={12} /> Stop
            </button>
          ) : (
            <button className="btn btn-small btn-primary" onClick={() => void checkDocument()}>
              Check document
            </button>
          )}
          <button className="btn btn-small" onClick={() => openStyleGuide("document")}>
            Style guide
          </button>
        </div>
        {running ? (
          <div className="working small">
            <Spinner /> {running}
          </div>
        ) : (
          <div className="muted small">
            {last
              ? "Slips are found as you write. Check again after larger changes."
              : `Slips in terms, headings, references and units are listed as you write. Check document also has ${backendLabel("writer")} compare the sections for contradictions, unkept promises and unsupported conclusions.`}
          </div>
        )}
        {error && (
          <div className="error-box">
            {error}
            <button className="btn btn-small" onClick={() => void checkDocument()}>
              Retry
            </button>
          </div>
        )}
        {last && last.skipped > 0 && !running && <div className="muted small">Some of the document couldn't be checked by the AI this time ({counted(last.skipped, "step")} failed or {last.skipped === 1 ? "was" : "were"} left out).</div>}
        {changed > 0 && <div className="muted small">{capital(counted(changed, "earlier finding"))} no longer {changed === 1 ? "applies" : "apply"}: the text has changed.</div>}
      </div>

      {main.length === 0 && !running && (
        <div className="hint-box">
          <Icon name="check" size={22} />
          <p>{last ? "Nothing to report. The sections agree with each other as far as Amanuensis can tell." : "No slips found so far."}</p>
        </div>
      )}
      {groups.map((g) => (
        <Group key={g} group={g} list={main.filter((f) => f.group === g)} />
      ))}
      {notes.length > 0 && (
        <details className="ck-notes">
          <summary>Minor notes ({notes.length})</summary>
          {notes.map((f) => (
            <Finding key={f.key} f={f} />
          ))}
        </details>
      )}
      {doc.ignored.length > 0 && (
        <button className="btn btn-ghost btn-small" onClick={() => openStyleGuide("document")}>
          {capital(inWords(doc.ignored.length))} ignored in this document
        </button>
      )}
    </div>
  );
}

function Group({ group, list }: { group: FindingGroup; list: CheckFinding[] }) {
  return (
    <section>
      <div className="small-head">
        {GROUP_LABEL[group]} · {list.length}
      </div>
      {list.map((f) => (
        <Finding key={f.key} f={f} />
      ))}
    </section>
  );
}

const FEW = 3;

function Finding({ f }: { f: CheckFinding }) {
  const [all, setAll] = useState(!!f.copies);
  const shown = all ? f.places : f.places.slice(0, FEW);
  const both = f.group === "contradiction";
  return (
    <div className={`card ck-card ck-${f.level}`} onMouseEnter={() => highlight(f.places)} onMouseLeave={() => highlight(null)}>
      <div className="ck-title">{f.title}</div>
      {f.detail && <p className="card-text">{f.detail}</p>}
      <ul className="ck-places">
        {shown.map((p, i) => (
          <li key={i}>
            <button className="ck-place" onClick={() => jump(f.key, i)} title="Go there">
              {(both || p.section) && <span className="ck-section">{p.section || "Opening"}</span>}
              <span>
                {!both && p.before && <span className="muted">{p.before}</span>}
                <mark>{p.text.length > 160 ? `${p.text.slice(0, 160)}…` : p.text.replace(/\uFFFC/g, "…")}</mark>
                {!both && p.after && <span className="muted">{p.after}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {f.places.length > FEW && (
        <button className="btn btn-ghost btn-small" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show ${everyOne(f.places.length, "place")}`}
        </button>
      )}
      {f.names && (
        <div className="card-actions">
          {f.names.map((n) => (
            <button key={n} className="btn btn-small" title="Adds this to the document's style guide, which then finds the other names" onClick={() => void preferName(f, n)}>
              Always write “{n}”
            </button>
          ))}
        </div>
      )}
      <div className="card-actions">
        {f.copies && (
          <button className="btn btn-small btn-primary" onClick={() => compareCopies(f)}>
            Compare
          </button>
        )}
        {f.fixes.map((x) => (
          <button key={x.label} className="btn btn-small" title="Point here to see in the text what would change" onMouseEnter={() => highlight(fixPlaces(x))} onMouseLeave={() => highlight(f.places)} onClick={() => applyFix(f.key, x.label)}>
            {x.label}
          </button>
        ))}
        <span className="ck-ignore">
        <button className="btn btn-ghost btn-small" title="Hide it until the document is opened again" onClick={() => ignoreOnce(f.key)}>
          Ignore
        </button>
        <button className="btn btn-ghost btn-small" title="Never report this in this document" onClick={() => void ignoreAlways(f)}>
          Always ignore
        </button>
        </span>
      </div>
      {f.author && <AuthorLine parts={[{ verb: "Found by", author: f.author }]} />}
    </div>
  );
}

/** Offers a rule when the author's choices show a clear habit. Never adds one unasked. */
export function LearnCard() {
  const offer = useStore(checkStore, (s) => s.offer);
  if (!offer) return null;
  return (
    <div className="card learn-card" role="status">
      <p className="card-text">{offer.question}</p>
      <div className="card-actions">
        <button className="btn btn-small btn-primary" onClick={() => void answerOffer(offer, "everywhere")}>
          Add rule
        </button>
        <button className="btn btn-small" onClick={() => void answerOffer(offer, "document")}>
          Only in this document
        </button>
        <button className="btn btn-small" onClick={() => void answerOffer(offer, "no")}>
          No
        </button>
      </div>
      <div className="muted small">You can change or remove it in the style guide.</div>
    </div>
  );
}
