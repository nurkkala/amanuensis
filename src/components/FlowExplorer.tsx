import { NavigationArrows, useMapTrail } from "./NavigationArrows";
import { useId, useState, useRef, useLayoutEffect } from "react";
import { ReactFlow, MarkerType, Position, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "../styles/liveFlow.css";
import { ExecutionBadge, meanings } from "./ExecutionBadge";
import { FlowModelAccess } from "./FlowModelAccess";
import { configuredModels } from "../lib/flowModels";
import { access } from "../lib/privacy";
import { ExchangeDetails } from "./ExchangeDetails";
import { profiles, type Execution } from "../lib/execution";
import { tools, ids, categories, available, searchTools, type CapabilityId } from "../lib/capabilities";
import { byCategory, explain, relatedTools, relationships } from "../lib/flowCatalog";
import {
  executionFor,
  alternativesFor,
  capabilityDrawing,
  overviewDrawing,
  requestDrawing,
  shownFlow,
  type FlowContext,
  type Box,
} from "../lib/flowDrawing";
import { queryFlow, type Check } from "../lib/queryFlow";
import { app } from "../lib/app";
import { traceStore } from "../lib/trace";
import { useStore } from "../lib/store";
import { readGuide, watch } from "../lib/discovery";
import { runTool } from "./DeskCommands";
import { Cited } from "./Cited";

const kindLabels: Record<Box["type"], string> = {
  tool: "Tool",
  analysis: "Analysis",
  text: "Content",
  result: "Result",
  model: "Model",
  external: "External",
  topic: "Shared topic",
};

type Highlight = Box["type"] | Execution;
const labels: Record<Highlight, string> = { ...kindLabels, ...meanings };

function emphasis(
  type: Box["type"],
  kind: Execution,
  focus: boolean,
  potential: boolean,
  highlight?: Highlight,
  destinations: Execution[] = [],
) {
  if (highlight)
    return highlight === type || highlight === kind || destinations.some((d) => d === highlight)
      ? " lf-hit"
      : " lf-muted";
  if (!focus) return "";
  if (kind === "local" || kind === "cloud" || (potential && ["ai", "optional", "research"].includes(kind)))
    return " lf-emphasis";
  if (["web", "demo", "unknown", "pending"].includes(kind)) return "";
  return " lf-muted";
}

function boxHeight(b: Box) {
  return b.members ? 36 + 46 * b.members.length : 62;
}
function Canvas({
  drawing,
  destinations,
  highlight,
  focus,
  potential,
  width,
  selected,
  choose,
  active,
  tool,
}: {
  destinations: (id?: CapabilityId) => Execution[];
  highlight?: Highlight;
  focus: boolean;
  potential: boolean;
  drawing: ReturnType<typeof requestDrawing>;
  width: number;
  active?: CapabilityId;
  tool?: CapabilityId;
  selected?: string;
  choose: (box: Box) => void;
}) {
  const id = useId();
  const { boxes, links } = drawing;
  const nodes: Node[] = boxes.map((b) => {
    const kind = executionFor(b);
    const incoming = links.find((e) => e.to === b.id);
    const outgoing = links.find((e) => e.from === b.id);
    return {
      id: b.id,
      type: !incoming ? "input" : !outgoing ? "output" : "default",
      position: { x: b.x - b.width / 2, y: b.y },
      className: [b.members ? "lf-group" : "lf-" + b.type, b.active ? "lf-active" : "", b.entry?.status].join(" "),
      targetPosition: incoming?.horizontal ? Position.Left : Position.Top,
      sourcePosition: outgoing?.horizontal ? Position.Right : Position.Bottom,
      style: { width: b.width, height: boxHeight(b) },
      data: {
        label: b.members ? (
          <div className="lf-category">
            <b>{b.label}</b>
            {b.members.map((k) => (
              <button
                type="button"
                className={
                  "nodrag lf-tool" +
                  (b.highlight?.includes(k) ? " lf-peer" : "") +
                  (k === active ? " lf-on" : "") +
                  emphasis("tool", profiles[k].kind, focus, true, highlight, destinations(k))
                }
                title={tools[k].name + " · " + meanings[profiles[k].kind]}
                key={k}
                aria-pressed={tool === k}
                onClick={() => choose({ ...b, tool: k })}
              >
                <ExecutionBadge kind={profiles[k].kind} />
                <span>{tools[k].name}</span>
              </button>
            ))}
          </div>
        ) : (
          <button
            type="button"
            className={"nodrag" + emphasis(b.type, kind, focus, potential, highlight, destinations(b.tool))}
            title={kindLabels[b.type] + " · " + b.label + " · " + b.role + " · " + meanings[kind]}
            onClick={() => choose(b)}
            aria-pressed={b.id === selected}
          >
            <ExecutionBadge kind={kind} />
            <small>{b.role}</small>
            <span>{b.label}</span>
          </button>
        ),
      },
    };
  });
  const edges: Edge[] = links.map(({ from, to, dashed, running }) => ({
    id: from + "-" + to,
    source: from,
    target: to,
    type: "default",
    animated: running,
    style: {
      stroke: dashed ? "var(--ink-2)" : "var(--accent)",
      strokeWidth: dashed ? 1.25 : 1.65,
      strokeDasharray: dashed ? "5 4" : undefined,
    },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: dashed ? "var(--ink-2)" : "var(--accent)",
      width: 12,
      height: 12,
    },
  }));
  return (
    <div style={{ width, height: Math.max(...boxes.map((b) => b.y + boxHeight(b))) + 12 }}>
      <ReactFlow
        id={id}
        nodes={nodes}
        edges={edges}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        panOnDrag={false}
        zoomOnScroll={false}
        zoomOnDoubleClick={false}
        zoomOnPinch={false}
        preventScrolling={false}
        proOptions={{ hideAttribution: true }}
      />
    </div>
  );
}

function Inspector({
  box,
  owner,
  curriculum,
  close,
  explore,
  showMap,
  check,
  source,
}: {
  box: Box;
  check?: Check;
  source?: Check;
  owner?: CapabilityId;
  curriculum: boolean;
  close: () => void;
  explore: (id: CapabilityId, subject?: string) => void;
  showMap: boolean;
}) {
  const proposal = useStore(app, (s) => s.proposal);
  const tool = box.tool;
  const groups = tool && box.type === "tool" ? relationships(tool, curriculum) : [];
  const operations = groups.flatMap((g) => (g.read ? [g.read] : []));
  const op = box.read && explain(box.read, owner);
  const links = box.read
    ? relatedTools(box.read, owner, curriculum)
    : box.id === "route"
      ? alternativesFor(tool).filter((k) => available(k, curriculum))
      : [];
  const entry = box.entry;
  const terms =
    owner === "readiness" &&
    !entry &&
    (box.read === "findEarlierPractice" || box.read === "findDefinitions" || box.read === "findPrerequisites")
      ? check?.terms
      : undefined;
  const reader =
    box.id === "optional" ? document.querySelector<HTMLDetailsElement>(".companion .desk-reader") : null;
  return (
    <aside
      className="live-detail lf-inspector"
      aria-label="Step details"
      key={box.id}
      onClick={(e) => {
        if ((e.target as Element).closest(".heading-cite")) close();
      }}
    >
      <div className={"lf-overline lf-key lf-" + box.type}>
        {kindLabels[box.type]}
        {box.role !== kindLabels[box.type] && " · " + box.role}
      </div>
      <h3>{box.label}</h3>
      <ExecutionBadge kind={executionFor(box)} label />
      {entry && <ExchangeDetails key={entry.id} entry={entry} />}
      {op && owner && (
        <p>
          Finding from <b>{tools[owner].name}</b>
        </p>
      )}
      {tool && box.id !== "route" && <p>{profiles[tool].detail}</p>}
      {tool && box.type === "tool" && <FlowModelAccess tool={tool} />}
      {box.id === "optional" && owner && <FlowModelAccess tool={owner} />}
      {op && (
        <>
          <h4>How it works</h4>
          <p>{op.method}</p>
        </>
      )}
      {entry && (
        <button
          className="btn btn-small"
          onClick={() => {
            close();
            traceStore.set({ selectedId: entry.id, follow: false });
            app.set({ tab: "scenes" });
          }}
        >
          Inspect exchange ↗
        </button>
      )}
      {tool && box.type === "tool" && (
        <p>
          <b>{tools[tool].question}</b>
        </p>
      )}
      {!!terms?.length && (
        <>
          <h4>Before this task</h4>
          <table className="lf-terms">
            <thead>
              <tr>
                <th>Term</th>
                <th>Defined</th>
                <th>Practiced</th>
              </tr>
            </thead>
            <tbody>
              {terms.map((t) => (
                <tr key={t.term}>
                  <td>
                    <button
                      className="lf-link"
                      aria-label={"Explore connections for " + t.term}
                      disabled={!!proposal}
                      onClick={() => {
                        close();
                        runTool("graph", undefined, { heading: source?.heading, term: t.term });
                      }}
                    >
                      {t.term} ↗
                    </button>
                    <small>{t.origin}</small>
                  </td>
                  {[t.definition, t.practice].map((v, i) => (
                    <td key={i}>{v ? <Cited text={v} /> : <em>No match</em>}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {reader && (
        <button
          className="btn btn-small"
          onClick={() => {
            close();
            reader.open = true;
            requestAnimationFrame(() => {
              reader.querySelector("summary")?.focus();
              reader.scrollIntoView({ block: "center" });
            });
          }}
        >
          Review model access and findings ↗
        </button>
      )}
      {box.detail && box.role !== "Possible finding" && box.detail !== op?.method && (
        <>
          {op && <h4>{entry ? "Recorded read" : "Result"}</h4>}
          <div className="lf-result">
            <Cited text={box.detail} />
          </div>
        </>
      )}
      {op && (
        <>
          <h4>What to check</h4>
          <p>{op.caution}</p>
        </>
      )}
      {box.id === "route" && tool && <p>Destination · {tools[tool].name}</p>}
      {!!links.length && (
        <>
          <h4>{op ? "Related tools" : "Other questions you could ask"}</h4>
          {links.map((k) => (
            <button key={k} className="lf-link" onClick={() => explore(k)}>
              {op ? tools[k].name : tools[k].question} →
            </button>
          ))}
        </>
      )}
      {owner && box.read && !showMap && (
        <button className="lf-link" onClick={() => explore(owner, box.label)}>
          See connections in All capabilities →
        </button>
      )}
      {tool && (
        <div className="lf-actions">
          <button
            className="btn btn-small"
            disabled={!!proposal}
            onClick={() => {
              close();
              runTool(tool, undefined, {
                heading: source?.heading,
                term: source?.capability === "graph" ? source.focus : source?.terms?.[0]?.term,
              });
            }}
          >
            Open {tools[tool].name} ↗
          </button>
          {proposal && <p>Finish the current revision before opening another tool.</p>}
          {!showMap && (
            <button className="lf-link" onClick={() => explore(tool)}>
              Show in All capabilities →
            </button>
          )}
          <button
            className="lf-link"
            onClick={() => {
              close();
              readGuide(tool);
            }}
          >
            User guide ↗
          </button>
          <button
            className="lf-link"
            onClick={() => {
              close();
              watch(tool);
            }}
          >
            Take a tour ↗
          </button>
        </div>
      )}
      {(tool || box.read || entry) && (
        <details
          onToggle={({ currentTarget: details }) => {
            const panel = details.closest(".lf-inspector");
            if (details.open && panel) {
              panel.scrollTop += details.getBoundingClientRect().top - panel.getBoundingClientRect().top - 10;
            }
          }}
        >
          <summary>Technical details</summary>
          {tool && operations.length > 0 && (
            <>
              <h4>Local analysis</h4>
              {tool === "graph" && (
                <p>
                  <code>buildAtlas</code> indexes the manuscript locally. It recognizes explicit definitions and
                  patterns like “<strong>Primary key</strong> is …” in teaching passages. It checks headings, prose
                  and learning outcomes for known terms and simple plurals, skipping fenced code blocks.
                </p>
              )}
              {tool === "graph" && (
                <p>
                  Each matching passage gets one label for the selected term. A definition takes priority over an
                  explicit requirement. Other mentions count as uses. The index flags passages that come before the
                  first definition. Informal explanations and synonyms can be missed.
                </p>
              )}
              {operations.map((read) => (
                <p key={read}>
                  <code>{read}</code>
                  <br />
                  {explain(read, tool).method}
                </p>
              ))}
              <h4>Optional model request</h4>
              {tool === "graph" && (
                <p>
                  Each finding lists passage titles, relationship labels and excerpts, up to 4,000 characters per
                  finding.
                </p>
              )}
              <p>
                <code>POST /api/investigate</code> sends the local server your question, focus, offered findings
                and any included history. The writer first sees the question, focus, history and available
                operation names. It can request one finding per round. Each later call includes the results already
                requested.
              </p>
              <p>
                Returns an assessment, a suggested next step and the list of findings read. No web search or
                manuscript edits.
              </p>
            </>
          )}
          {tool && box.type === "tool" && !operations.length && (
            <>
              <p>
                {tools[tool].category} · {profiles[tool].access}
              </p>
              {groups.length > 0 && (
                <>
                  <h4>How the map connects this tool</h4>
                  <p>These tools share a topic. Following a link on the map only changes the view.</p>
                  {groups.map((group) => (
                    <p key={group.name}>
                      <b>{group.name}</b>
                      <br />
                      {group.peers.map((id) => tools[id].name).join(" · ")}
                    </p>
                  ))}
                </>
              )}
            </>
          )}
          {check && op && (
            <p>
              Input · <Cited text={check.focus} />
            </p>
          )}
          {owner && op && (
            <p>
              Source tool · <code>{owner}</code>
            </p>
          )}
          {tool && (
            <p>
              Tool ID · <code>{tool}</code>
            </p>
          )}
          {box.read && (
            <p>
              Operation · <code>{box.read}</code>
            </p>
          )}
          {entry && (
            <p>
              {entry.kind} · <code>{entry.step}</code>
              <br />
              {entry.backendLabel} {entry.model}
            </p>
          )}
        </details>
      )}
    </aside>
  );
}

export function FlowExplorer({
  context,
  close,
  initial,
  directory,
}: {
  directory?: { initial?: CapabilityId; back: () => void };
  context: FlowContext;
  close: () => void;
  initial?: string;
}) {
  const current = useStore(queryFlow, (s) => s.current);
  const entries = useStore(traceStore, (s) => s.entries);
  const flow = directory ? undefined : shownFlow(context, current);
  const { curriculum, preview } = context;
  const owner = flow?.capability ?? (!flow ? preview?.capability : undefined);
  const check = flow?.kind === "local" ? flow : flow?.kind === "request" ? flow.context?.check : undefined;
  const [mark, setMark] = useState<Highlight | "ai-focus">();
  const focus = mark === "ai-focus";
  const [map, setMap] = useState(!!directory);
  const [overview, overviewMode] = useState(!!directory);
  const [selection, select] = useState(initial);
  const [chosen, choose] = useState<CapabilityId | undefined>(directory?.initial);
  const [subject, pick] = useState("");
  const [filter, search] = useState("");
  const [zoom, scale] = useState(1);
  const [size, resize] = useState(860);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => resize(Math.floor(entry.contentRect.width)));
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);
  const full = map && overview;
  const overviewWidth = 1320;
  const factor = full ? zoom * Math.min(1, Math.max(0.65, size / overviewWidth)) : zoom;
  const width = Math.max(
    full
      ? overviewWidth
      : map
        ? 620
        : check && check.facts.length > 3
          ? 806
          : check || flow || preview
            ? 460
            : context.choices.length * 235,
    Math.floor(size / factor),
  );
  const active = flow?.capability;
  const fallback = owner && available(owner, curriculum) ? owner : (context.choices[0] ?? "revise");
  const tool = chosen ?? fallback;
  const drawing = map
    ? (overview ? overviewDrawing : capabilityDrawing)(
        tool,
        subject,
        curriculum,
        active,
        check?.facts ?? [],
        width,
      )
    : requestDrawing(context, current, entries, width);
  const selected =
    (map
      ? drawing.boxes.find((b) => b.id === (subject ? "group-" + subject : "tool-" + tool))
      : (drawing.boxes.find((b) => b.id === selection) ??
        drawing.boxes.find((b) => b.id === "answer" || b.id === "route"))) ?? drawing.boxes[0];
  const navigation = useMapTrail(
    JSON.stringify([map, overview, chosen, subject, selection]),
    {label: selected?.label || "Live flow", map, overview, chosen, subject, selection, mark, zoom},
    place => {
      setMap(place.map);
      overviewMode(place.overview);
      choose(place.chosen);
      pick(place.subject);
      select(place.selection);
      setMark(place.mark);
      scale(place.zoom);
      search("");
    },
  );
  function explore(k: CapabilityId, topic = "") {
    choose(k);
    pick(topic);
    search("");
    setMap(true);
    overviewMode(false);
  }
  function click(b: Box) {
    if (!map) select(b.id);
    else if (b.tool) {
      choose(b.tool);
      pick("");
      search("");
    } else pick(b.label);
  }
  useLayoutEffect(() => {
    const viewport = frame.current!;
    viewport.scrollLeft = Math.max(0, (width * factor - size) / 2);
    viewport.scrollTop = 0;
  }, [map, size, width, factor, tool]);
  function latest() {
    const viewport = frame.current!;
    viewport.scrollTop = viewport.scrollHeight;
    const last = drawing.boxes.at(-1);
    if (last) select(last.id);
  }
  const matches = filter.trim() ? searchTools(filter, curriculum) : [];
  const total = ids.filter((k) => available(k, curriculum)).length;
  const potential = map || !flow || flow.kind === "route";
  const settings = useStore(app, (s) => s.settings);
  const trust = useStore(access, (s) => s.trust);
  const destinations = (id?: CapabilityId): Execution[] =>
    map && id ? [...new Set(configuredModels(id, settings, trust).map((r) => r.kind))] : [];
  // Overview category boxes contain actual tool cards. Count those individually,
  // including the selected tool displayed again above its findings.
  const totals = new Map<Highlight, number>();
  const symbols = new Set<Execution>();
  function countCard(type: Box["type"], execution: Execution, id?: CapabilityId) {
    totals.set(type, (totals.get(type) ?? 0) + 1);
    for (const symbol of [execution, ...destinations(id)]) {
      symbols.add(symbol);
      totals.set(symbol, (totals.get(symbol) ?? 0) + 1);
    }
  }
  for (const b of drawing.boxes) {
    if (b.members) b.members.forEach((k) => countCard("tool", profiles[k].kind, k));
    else countCard(b.type, executionFor(b), b.tool);
  }
  const highlight = mark && mark !== "ai-focus" && totals.has(mark) ? mark : undefined;
  function legendButton(item: Highlight) {
    const n = totals.get(item) ?? 0;
    const pressed = highlight === item;
    return {
      type: "button" as const,
      "aria-pressed": pressed,
      "aria-current":
        item === selected.type ||
        item === executionFor(selected) ||
        destinations(selected.tool).some((d) => d === item)
          ? ("true" as const)
          : undefined,
      disabled: n === 0,
      title: pressed
        ? "Clear selection"
        : n
          ? "Highlight " + n + " matching " + (n === 1 ? "card" : "cards")
          : "No matching cards",
      onClick: () => setMark(pressed ? undefined : item),
    };
  }
  const calls = drawing.boxes.filter((b) => b.entry);
  const count = (...kinds: Execution[]) => calls.filter((b) => kinds.includes(executionFor(b))).length;
  const models = count("local", "cloud");
  const record = [
    models ? models + " model call" + (models === 1 ? "" : "s") : "No model calls recorded",
    count("local") && count("local") + " local",
    count("cloud") && count("cloud") + " cloud",
    count("web") && count("web") + " web",
    count("demo") && count("demo") + " demo",
    count("unknown") && count("unknown") + " unknown",
  ]
    .filter(Boolean)
    .join(" · ");
  const summary =
    flow?.kind === "request"
      ? flow.label + " · " + flow.status
      : (check?.focus ?? (!flow && preview ? "Preview · Nothing sent" : context.title));
  return (
    <section className="live-flow expanded" aria-label="Query flow">
      <header className="lf-header">
        <NavigationArrows name="Live flow" state={navigation} />
        {directory ? (
          <button className="lf-link" onClick={directory.back}>
            ‹ View as list
          </button>
        ) : (
          <div className="lf-tabs">
            <button
              aria-pressed={!map}
              onClick={() => {
                setMap(false);
                if (!focus) setMark(undefined);
              }}
            >
              This request
            </button>
            <button
              aria-pressed={map}
              onClick={() => {
                setMap(true);
                if (!focus) setMark(undefined);
              }}
            >
              All capabilities
            </button>
          </div>
        )}
        <button className="lf-focus" aria-pressed={focus} onClick={() => setMark(focus ? undefined : "ai-focus")}>
          Show AI involvement
        </button>
        <span className="lf-summary" role="status">
          {map ? (curriculum ? "Course" : "Manuscript") : summary}
        </span>
        {!map && flow?.kind === "request" && (
          <button className="lf-link" onClick={latest}>
            Latest ↓
          </button>
        )}
        <div className="lf-zoom">
          <button aria-label="Zoom out" onClick={() => scale(Math.max(0.4, zoom - 0.15))}>
            −
          </button>
          <button title="Reset zoom" onClick={() => scale(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button aria-label="Zoom in" onClick={() => scale(Math.min(1.6, zoom + 0.15))}>
            +
          </button>
        </div>
      </header>
      {map && (
        <div className="lf-filters">
          <div className="lf-search">
            <input
              type="search"
              className="input"
              aria-label="Find a capability"
              placeholder="Find a capability…"
              value={filter}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches[0]) explore(matches[0]);
                if (e.key === "Escape" && filter) {
                  e.stopPropagation();
                  search("");
                }
              }}
            />
            {filter.trim() && (
              <div className="lf-results">
                {matches.length
                  ? matches.map((k) => (
                      <button key={k} onClick={() => explore(k)}>
                        {tools[k].name}
                      </button>
                    ))
                  : "No matching tools"}
              </div>
            )}
          </div>
          <button aria-pressed={overview} onClick={() => overviewMode(!overview)}>
            Overview
          </button>
          {categories.map((c) => {
            const list = byCategory(curriculum, c);
            return (
              list.length > 0 && (
                <button
                  key={c}
                  aria-pressed={!overview && c === tools[tool].category}
                  onClick={() => explore(list[0])}
                >
                  {c} <small>{list.length}</small>
                </button>
              )
            );
          })}
          {active && (
            <button className="lf-current" onClick={() => explore(active)}>
              ↩ {tools[active].name}
            </button>
          )}
        </div>
      )}
      {(map || focus || highlight) && (
        <div className="lf-report" role="status">
          {map && (
            <b>
              {full ? "Overview" : "Focused view"} · {total} of {ids.length} tools available.{" "}
              {!curriculum && "Course-only tools hidden. "}
            </b>
          )}
          {highlight ? (
            <>
              {map && ["local", "cloud", "demo"].includes(highlight) ? "Configured for " : ""}
              {labels[highlight]} · {totals.get(highlight)} {totals.get(highlight) === 1 ? "card" : "cards"}{" "}
              selected{" "}
              <button className="lf-link" onClick={() => setMark(undefined)}>
                Clear selection
              </button>
            </>
          ) : potential ? (
            focus ? (
              "Highlighted tools can use AI. No calls are made here."
            ) : full ? (
              "Icons show possible actions."
            ) : (
              "Choose Overview to see them all."
            )
          ) : (
            record
          )}
        </div>
      )}
      <div className="lf-body">
        <div className="lf-work">
          {full && (
            <div className="lf-columns lf-overview-tip">
              Select a tool to see its findings and topics. Choose a finding or topic to highlight related tools
              below.
            </div>
          )}
          {map && !active && flow?.kind === "request" && (
            <div className="lf-columns lf-overview-tip">
              No single tool is associated with this request. Choose a tool to explore its connections.
            </div>
          )}
          {map && !overview && (
            <div className="lf-columns">
              <span>{tools[tool].category} tools</span>
              <span>Findings & topics</span>
              <span>Related tools</span>
            </div>
          )}
          <div
            ref={frame}
            className="live-diagram"
            tabIndex={0}
            aria-label={map ? "Capability map" : "Request graph"}
          >
            <div style={{ zoom: factor }}>
              <Canvas
                destinations={destinations}
                highlight={highlight}
                focus={focus}
                potential={potential}
                active={active}
                tool={tool}
                drawing={drawing}
                width={width}
                selected={selected.id}
                choose={click}
              />
            </div>
          </div>
          <div className="lf-legend" role="group" aria-label="Graph legend">
            <div className="lf-kinds">
              {Object.entries(kindLabels).map(
                ([kind, label]) =>
                  (kind !== "topic" || map) && (
                    <button key={kind} className={"lf-key lf-" + kind} {...legendButton(kind as Box["type"])}>
                      {label}
                    </button>
                  ),
              )}
            </div>
            <div className="lf-symbols">
              {Array.from(symbols, (kind) => (
                <button key={kind} {...legendButton(kind)}>
                  <ExecutionBadge kind={kind} label />
                </button>
              ))}
            </div>
            <div className="lf-lines">
              <span className="lf-solid">
                {map
                  ? "In this request"
                  : flow?.kind === "request" && !flow.investigation
                    ? "Start order · calls may overlap"
                    : "Recorded path"}
              </span>
              <span className="lf-dashed">{map ? "Related or possible" : "Suggested or related"}</span>
            </div>
          </div>
        </div>
        <Inspector
          source={check}
          check={!map || tool === active ? check : undefined}
          box={selected}
          owner={map ? tool : owner}
          curriculum={curriculum}
          close={close}
          explore={explore}
          showMap={map}
        />
      </div>
    </section>
  );
}
