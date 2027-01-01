import { NavigationArrows, useMapTrail } from "./NavigationArrows";
import { leavingPassage } from "../lib/navigation";
import { ToolIntro } from "./ToolIntro";
import { useEffect, useMemo, useState } from "react";
import { Background, Controls, Position, ReactFlow, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "../styles/evidence.css";
import { parseLibraryUrl } from "../../shared/library";
import { Preflight } from "./Preflight";
import { annoState } from "../editor/annotations";
import { confirmClaim, watcher } from "../lib/amanuensis";
import { app, editorRef, reportError } from "../lib/app";
import { checkStore, refresh } from "../lib/checkup";
import { checkCitations } from "../lib/citationCheck";
import { argumentMap, evidenceMap, sourcesMap, structureMap, type Link, type Passage } from "../lib/evidenceMap";
import { useStore } from "../lib/store";
import { figureMemory } from "../lib/studio/memory";
import { openLibrary } from "./Library";

const pageSize = 5;
function graphNode(id: string, x: number, y: number, kind: string, text: string, attention: boolean): Node {
  return {
    id,
    position: { x, y },
    type: id === "root" ? "input" : "output",
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    className: "evidence-node" + (attention ? " attention" : ""),
    ariaLabel: kind + " " + text,
    data: {
      label: (
        <>
          <small>{kind}</small>
          <span>{text}</span>
        </>
      ),
    },
  };
}

export function Graph({ item, jump, theme }: { item: Passage; jump: (pos: number) => void; theme: "dark" | "light" }) {
  const [selected, select] = useState(0);
  const index = Math.min(selected, Math.max(0, item.links.length - 1));
  const first = Math.floor(index / pageSize) * pageSize;
  const visible = item.links.slice(first, first + pageSize);
  const link: Link | undefined = item.links[index];
  const local = link?.url && parseLibraryUrl(link.url);
  const nodes = [
    graphNode("root", 0, (visible.length - 1) * 54, item.kind, item.title, item.attention),
    ...visible.map((l, i) => ({ ...graphNode(String(i + first), 335, i * 108, l.status, l.name, l.attention), selected: index === i + first })),
  ];
  const edges = visible.map((l, i) => ({
    id: "edge-" + i,
    source: "root",
    target: String(first + i),
    style: { strokeWidth: index === first + i ? 2.5 : 1.4, stroke: l.attention ? "var(--v-disputed)" : "var(--accent)" },
  }));
  return (
    <div className="evidence-detail">
      <div className="evidence-lead">
        <button className="btn btn-small" onClick={() => jump(item.pos)}>
          Go to text
        </button>
        {item.claimId && (
          <button
            disabled={["checking", "queued"].includes(item.kind)}
            className="btn btn-small btn-primary"
            onClick={() => watcher.checkNow(item.claimId!)}
          >
            Check claim
          </button>
        )}
        {item.claimId && (item.confirmedAt || item.canConfirm) && (
          <button className="btn btn-small" onClick={() => confirmClaim(item.claimId!, !item.confirmedAt)}>
            {item.confirmedAt ? "Undo confirmation" : "I confirm this claim"}
          </button>
        )}
        <span className="grow" />
        {item.links.length > 1 && (
          <>
            <button className="btn btn-small" aria-label="Previous source" disabled={!index} onClick={() => select(index - 1)}>
              ‹
            </button>
            {index + 1} of {item.links.length}
            <button className="btn btn-small" aria-label="Next source" disabled={index + 1 === item.links.length} onClick={() => select(index + 1)}>
              ›
            </button>
          </>
        )}
      </div>
      <div className="evidence-canvas">
        <ReactFlow
          key={visible.length}
          style={{ colorScheme: theme }}
          nodes={nodes}
          edges={edges}
          fitView
          fitViewOptions={{ padding: 0.15, maxZoom: 1.15 }}
          minZoom={0.15}
          nodesConnectable={false}
          nodesDraggable={false}
          deleteKeyCode={null}
          onNodeClick={(_, node) => (node.id === "root" ? jump(item.pos) : select(Number(node.id)))}
        >
          <Background color="var(--line-2)" gap={18} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className="evidence-inspect">
        <strong>{link?.name ?? item.title}</strong>
        {item.summary && <p>{item.summary}</p>}
        {link?.detail && <p>{link.detail}</p>}
        {link?.quote && <blockquote>{link.quote}</blockquote>}
        {!link && <p>{item.kind === "Section" ? "No subheadings or evidence links here yet." : "No supporting source is attached to this claim."}</p>}
        <div className="evidence-actions">
          {local && (
            <button className="btn btn-small" onClick={() => openLibrary(local.fileId, { ...local, highlight: link.quote })}>
              Open library · {local.where}
            </button>
          )}
          {link?.url && /^https?:\/\//i.test(link.url) && (
            <a href={link.url} target="_blank" rel="noreferrer">
              Open source ↗
            </a>
          )}
          {link?.pos !== undefined && (
            <button className="btn btn-small" onClick={() => jump(link.pos!)}>
              Go to target
            </button>
          )}
          {link?.key && link.status !== "Missing reference" && (
            <button className="btn btn-small" onClick={() => void checkCitations(link.key).catch(reportError)}>
              Check @{link.key}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function EvidenceMap({ close,initial="All",pos }: { close: () => void;initial?:string;pos?:number }) {
  const editor = editorRef.current;
  const research = useStore(app, (s) => s.research);
  const refs = useStore(app, (s) => s.meta.references);
  const theme = useStore(app, (s) => s.theme);
  const findings = useStore(checkStore, (s) => s.findings);
  const [annos, update] = useState(() => (editor ? annoState(editor).annos : []));
  const [filter, setFilter] = useState("");
  const [mode, setMode] = useState(initial);
  const [chosen, choose] = useState<Passage>();
  const navigation = useMapTrail(
    JSON.stringify([mode, chosen?.pos, chosen?.title]),
    {label: chosen?.title || mode, mode, chosen, filter},
    place => {
      setMode(place.mode);
      choose(place.chosen);
      setFilter(place.filter);
    },
  );
  useEffect(() => {
    if (!editor) return;

    const changed = () => {
      const next = annoState(editor).annos;
      update(next);
    };
    editor.on("transaction", changed);
    figureMemory.check();
    refresh();
    return () => {
      editor.off("transaction", changed);
    };
  }, [editor]);
  const items = useMemo(
    () => (editor ? evidenceMap(editor.state.doc, refs, research, annos, figureMemory.relationships()) : []),
    [editor, refs, research, annos],
  );
  const jump = (pos: number) => {
    leavingPassage();
    close();
    editor
      ?.chain()
      .focus()
      .setTextSelection(Math.min(editor.state.doc.content.size, Math.max(1, pos)))
      .scrollIntoView()
      .run();
  };
  const sources = useMemo(() => sourcesMap(items), [items]);
  const structure = useMemo(() => (editor ? structureMap(editor.state.doc, items) : []), [editor, items]);
  const needs = items.filter((p) => p.attention);
  const args = useMemo(() => (editor ? argumentMap(editor.state.doc, items) : []), [editor, items]);
  const groups = { Argument: args, All: items, Review: needs, Sources: sources, Structure: structure };
  const list = (groups[mode as keyof typeof groups] ?? items).filter((p) =>
    [p.title, p.kind, ...p.links.flatMap((l) => [l.name, l.key, l.quote, l.status])].join(" ").toLowerCase().includes(filter.toLowerCase()),
  );
  const active = list.find((p) => p.pos === chosen?.pos && p.title === chosen.title) ?? list.find(p=>p.pos===pos) ?? list.filter(p=>pos!==undefined&&p.pos<=pos).sort((a,b)=>b.pos-a.pos)[0] ?? list[0];
  const problems = findings.filter((f) => f.level !== "note");
  return (
    <div className="evidence">
      <ToolIntro id={mode==="Preflight"||mode==="Sources"||mode==="Argument"?mode:"All"}/>
      <div className="evidence-tools">
        <NavigationArrows name="Evidence" state={navigation} />
        {["All", "Review", "Sources", "Structure", "Argument", "Preflight"].map((label, i) => (
          <button key={label} className="btn btn-small" aria-pressed={mode === label} onClick={() => { setMode(label); choose(undefined); }}>
            {label} · {[items, needs, sources, structure, args, problems][i].length}
          </button>
        ))}
        {mode !== "Preflight" && (
          <input
            type="search"
            className="input input-small"
            placeholder="Find text or a source…"
            aria-label="Filter map"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        )}
      </div>
      {mode === "Preflight" ? (
        <Preflight needs={needs} jump={jump} />
      ) : active ? (
        <div className="evidence-body">
          <nav aria-label="Evidence passages">
            {list.map((p, i) => (
              <button key={i} className="evidence-row" aria-current={p === active} onClick={() => choose(p)}>
                <small className={p.attention ? "attention" : ""}>
                  {p.kind} · {p.links.length} {p.links.length === 1 ? "link" : "links"}
                </small>
                <span>{p.title}</span>
              </button>
            ))}
          </nav>
          <Graph item={active} key={active.pos + active.title} jump={jump} theme={theme} />
        </div>
      ) : (
        <div className="modal-body">
          <h3>
            {filter
              ? "No matching evidence"
              : mode === "Review"
                ? "Nothing flagged for review"
                : mode === "Structure"
                  ? "Add headings to explore sections"
                  : "Start with a claim"}
          </h3>
          <p>
            Select a sentence and use Fact-check (⌘⇧F), add a citation such as <code>[@smith]</code>, or link a figure. The map uses saved evidence
            and runs no AI until you ask.
          </p>
        </div>
      )}
    </div>
  );
}
