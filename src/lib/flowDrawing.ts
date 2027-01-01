import { profiles, recordedExecution, type Execution } from "./execution";
import type { TraceEntry } from "../../shared/schemas";
import { categories, tools, type CapabilityId } from "./capabilities";
import { operations, operationIds, relatedTools, relationships, byCategory } from "./flowCatalog";
import type { ReadName } from "../../shared/investigation";
import { readNames, type QueryFlow, type Round, type Check } from "./queryFlow";

export interface FlowContext {
  title: string;
  curriculum: boolean;
  choices: CapabilityId[];
  preview?: { question: string; scope: string; route: string; access: string; capability?: CapabilityId };
}
export interface Box {
  id: string;
  label: string;
  role: string;
  type: "tool" | "analysis" | "text" | "result" | "model" | "external" | "topic";
  detail: string;
  tool?: CapabilityId;
  read?: ReadName;
  entry?: TraceEntry;
  execution?: Execution;
  active?: boolean;
  members?: CapabilityId[];
  highlight?: CapabilityId[];
  x: number;
  y: number;
  width: number;
}
export function executionFor(b: Box): Execution {
  if (b.entry) return recordedExecution(b.entry);
  if (b.execution) return b.execution;
  if (b.type === "tool" && b.tool) return profiles[b.tool].kind;
  return "code";
}

type Link = { from: string; to: string; dashed: boolean; horizontal: boolean; running: boolean };
export function drawing() {
  const boxes: Box[] = [];
  const links: Link[] = [];
  function box(x: number, y: number, width: number, item: Omit<Box, "x" | "y" | "width">) {
    boxes.push({ x, y, width, ...item });
    return item.id;
  }
  function link(from: string, to: string, dashed = false, horizontal = false, running = false) {
    links.push({ from, to, dashed, horizontal, running });
  }
  return { boxes, links, box, link };
}

export function shownFlow(context: FlowContext, flow?: QueryFlow) {
  return context.preview && !(flow?.kind === "request" && flow.status === "running") ? undefined : flow;
}

export function routeExplanation(id?: CapabilityId, shortcut?: boolean, follow?: boolean) {
  if (follow) return "A local follow-up rule kept the original passage and reused the findings for this question.";
  if (shortcut) return "You chose this tool directly. No model was needed to interpret the question.";
  if (id === "graph" || id === "evidence")
    return (
      "This local check uses the selected " +
      (id === "graph" ? "term and the manuscript’s term index." : "passage and saved sources.") +
      " No model interprets this step."
    );
  if (!id) return "The writing desk chose this route locally. The graph shows recorded exchanges separately.";
  if (id === "readiness")
    return "The question matched a local readiness rule. A selected lab or exercise supplies the task for short questions like “Are they ready for this?”. You can change the task in the sidebar.";
  return "The desk matched the question locally to “" + tools[id].question + "”";
}

const alternatives: Partial<Record<CapabilityId, CapabilityId[]>> = {
  readiness: ["Try a lab", "Preflight"],
  graph: ["path", "dependencies"],
  writing: ["revise", "review"],
  alignment: ["Outcomes", "coverage"],
  evidence: ["research", "All"],
  dependencies: ["impact", "graph"],
};
export function alternativesFor(id?: CapabilityId) {
  return id ? (alternatives[id] ?? []) : [];
}

export function readStatus(round: Round, op: ReadName, entries: TraceEntry[], running: boolean) {
  if (!round.offered.includes(op)) return "Excluded";
  if (
    round.reply?.used.includes(op) ||
    entries.some((e) => e.flowId === round.id && e.kind === "read" && e.step === op && e.status === "done")
  )
    return "Requested";
  return round.reply ? "Not requested" : running ? "Offered" : "No recorded read";
}

function findingType(read: ReadName): Box["type"] {
  return read === "inspectPassage" ? "text" : "analysis";
}

export function exchangeInfo(entry: TraceEntry) {
  const read = entry.kind === "read" ? operationIds.find((op) => op === entry.step) : undefined;
  const kind = recordedExecution(entry);
  const external = kind === "cloud" || kind === "web";
  const label =
    entry.kind === "model"
      ? (entry.destination ?? "Model")
      : read
        ? readNames[read]
        : entry.kind === "search"
          ? kind === "code"
            ? "Library search"
            : kind === "web"
              ? "Web search"
              : "Search"
          : "Page read";
  const detail = [
    entry.step,
    entry.backendLabel,
    entry.model,
    entry.status,
    entry.endedAt ? entry.endedAt - entry.startedAt + " ms" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return { label, detail, read, external };
}

export function requestDrawing(
  context: FlowContext,
  raw: QueryFlow | undefined,
  entries: TraceEntry[],
  width: number,
) {
  const d = drawing();
  const { box, link } = d;
  const flow = shownFlow(context, raw);
  const preview = context.preview;
  const mid = width / 2;
  const mainWidth = 254;
  const owner = flow?.capability ?? (!flow ? preview?.capability : undefined);
  const check = flow?.kind === "local" ? flow : flow?.kind === "request" ? flow.context?.check : undefined;
  const round = flow?.kind === "request" ? flow.round : undefined;
  const toolBox = (tool: CapabilityId, role: string, id: string) => ({
    id,
    label: tools[tool].name,
    type: "tool" as const,
    role,
    detail: tools[tool].description,
    tool,
  });
  if (!flow && !preview) {
    box(mid, 10, 210, {
      id: "start",
      label: "Current passage",
      role: "Available here",
      type: "text",
      detail: context.title,
    });
    context.choices.forEach((k, i) => {
      const target = box((width * (i + 0.5)) / context.choices.length, 128, 210, toolBox(k, "Suggested tool", k));
      link("start", target, true);
    });
    return d;
  }
  let y = 10;
  let parent = "";
  const next = (props: Omit<Box, "width" | "x" | "y">, dashed = false, running = false) => {
    const id = box(mid, y, mainWidth, props);
    if (parent) link(parent, id, dashed, false, running);
    parent = id;
    y += 83;
  };
  if (check || flow?.kind !== "request") {
    const shortcut = check?.origin === "shortcut" || (flow?.kind === "route" && flow.shortcut);
    const follow = flow?.kind === "local" && flow.follow;
    const question = check?.question ?? flow?.question ?? preview!.question;
    const scope = check?.focus ?? preview?.scope ?? context.title;
    next({
      id: "question",
      label: question.slice(0, 95) + (question.length > 95 ? "…" : ""),
      role: "Question · " + scope,
      type: "text",
      detail: question + "\n" + scope,
    });
    next(
      {
        id: "route",
        label: "Question interpretation",
        role: shortcut ? "Tool selected" : "Local rules",
        type: "analysis",
        tool: owner,
        detail: routeExplanation(owner, shortcut, follow),
      },
      !flow,
    );
    next(
      {
        id: "tool",
        label: owner ? tools[owner].name : flow?.kind === "route" ? flow.label : preview!.route,
        execution: check ? "code" : owner ? profiles[owner].kind : flow ? "code" : "ai",
        role: check ? "Local check" : flow ? "Chosen tool" : "Preview",
        type: "tool",
        tool: owner,
        detail: check
          ? tools[check.capability].description
          : flow
            ? "The desk routed this request. A tool may still need your input."
            : preview!.access + " · " + preview!.scope,
      },
      !flow,
    );
  }
  if (check) {
    const order: ReadName[] = [
      "findPrerequisites",
      "findDefinitions",
      "findEarlierPractice",
      "inspectPassage",
      "checkOutcomeCoverage",
      "checkConceptLoad",
    ];
    const facts = [...check.facts].sort((a, b) => order.indexOf(a.tool) - order.indexOf(b.tool));
    const cell = width / Math.max(1, facts.length);
    const branchWidth = Math.min(mainWidth, cell - 10);
    y += 14;
    facts.forEach(({ tool: op, result }, i) => {
      const x = (i + 0.5) * cell;
      const role = round
        ? readStatus(round, op, entries, flow?.kind === "request" && flow.status === "running")
        : op === "inspectPassage"
          ? "Manuscript"
          : "Local finding";
      box(x, y, branchWidth, {
        id: op,
        label: readNames[op],
        role,
        type: findingType(op),
        read: op,
        detail: result,
      });
      link("tool", op);
      link(op, "answer");
      const peer = relatedTools(op, owner, context.curriculum)[0];
      if (peer && Math.abs(x - mid) >= cell / 2 + mainWidth / 2 + 5) {
        const target = box(x, y + 110, branchWidth, toolBox(peer, "Related tool", "related-" + op));
        link(op, target, true);
      }
    });
    y += 110;
    parent = box(mid, y, mainWidth, {
      id: "answer",
      label: "Findings and recommendations",
      role: "Local answer",
      type: "result",
      detail: [check.answer, check.next !== check.answer && check.next].filter(Boolean).join("\n\n"),
    });
    y += 92;
  }

  if (flow?.kind === "local" && flow.facts.length && flow.canAsk !== false) {
    next(
      {
        id: "optional",
        execution: "optional",
        label: "Ask a model about these findings",
        role: "Optional · nothing sent",
        type: "model",
        detail:
          "Review which findings the model may request. The model can ask for one result at a time. Your local analysis stays available.",
      },
      true,
    );
  }
  if (flow?.kind === "request") {
    if (!check) {
      next({
        id: "question",
        label: flow.question.slice(0, 95),
        role: "Question or instruction",
        type: "text",
        detail: flow.question,
      });
      next({
        id: "route",
        label: "Question interpretation",
        role: "Request type",
        type: "analysis",
        tool: owner,
        detail:
          flow.label === "Conversation"
            ? "The desk chose a direct answer from the writer model. You can also run a local check first, then ask about its findings."
            : "The app started a " +
              flow.label +
              " request. The next steps show recorded exchanges in start order.",
      });
    }
    const rounds = flow.context && round ? [...flow.context.previous, round] : [undefined];
    for (const [index, r] of rounds.entries()) {
      const id = r?.id ?? flow.id;
      const calls = entries.filter((e) => e.flowId === id);
      const current = id === flow.id;
      const detail = r
        ? [
            r.question,
            "Offered · " + r.offered.map((o) => readNames[o]).join(", "),
            r.reply ? "Requested · " + r.reply.used.map((o) => readNames[o]).join(" → ") : "",
            "The model can request one offered result per round. Each call includes the question, focus, any reviewed conversation history and results returned so far.",
            r.offered.length + " offered · limit " + r.limit,
          ].join("\n\n")
        : flow.question;
      next({
        id: "request-" + id,
        label: flow.label,
        role: r ? "Model question " + (index + 1) : "Request",
        type: "text",
        detail,
        tool: r ? undefined : owner,
      });
      calls.forEach((entry, i) => {
        const { label, detail, read, external } = exchangeInfo(entry);
        const result = check?.facts.find((f) => f.tool === read)?.result;
        const received = calls
          .slice(0, i)
          .flatMap((e) =>
            e.kind === "read" && e.status === "done"
              ? operationIds.filter((key) => key === e.step).map((k) => readNames[k])
              : [],
          );
        const inputs =
          r && entry.kind === "model"
            ? "\n\nRecorded results before this call · " + (received.join(", ") || "none")
            : "";
        next(
          {
            id: entry.id,
            label,
            role: i + 1 + " · " + entry.status,
            type: external ? "external" : read ? findingType(read) : entry.kind === "model" ? "model" : "analysis",
            entry,
            read,
            detail: detail + inputs + (result ? "\n\n" + result : ""),
          },
          false,
          entry.status === "running",
        );
      });
      if (r?.reply)
        next({
          id: "answer-" + id,
          label: "Model answer",
          execution: calls.some((c) => c.destination === "Demo")
            ? "demo"
            : calls.some((c) => c.kind === "model")
              ? "answer"
              : "unknown",
          role: r.reply.used.length + " requested",
          type: "result",
          detail: r.reply.answer,
        });
      else if (!calls.length)
        next(
          {
            id: "pending-" + id,
            execution: current && flow.status === "running" ? "pending" : "unknown",
            label: current && flow.status === "running" ? "Waiting for activity" : "No exchanges recorded",
            role: flow.status,
            type: "topic",
            detail: "Only recorded exchanges are shown.",
          },
          true,
        );
    }
  }
  return d;
}

export function capabilityDrawing(
  tool: CapabilityId,
  subject: string,
  curriculum: boolean,
  active: CapabilityId | undefined,
  facts: Check["facts"],
  width: number,
) {
  const d = drawing();
  const { box, link } = d;
  const members = byCategory(curriculum, tools[tool].category);
  const groups = relationships(tool, curriculum);
  const selected = groups.find((g) => g.name === subject) ?? groups[0];
  const peers = selected?.peers ?? [];
  const rows = Math.max(members.length, groups.length, peers.length);
  const y = (i: number, n: number) => 6 + (i + (rows - n) / 2) * 74;
  const w = width * 0.278;
  const item = (k: CapabilityId, i: number, peer: boolean) => {
    const id = (peer ? "peer-" : "tool-") + k;
    box(peer ? width - w / 2 - 6 : w / 2 + 6, y(i, peer ? peers.length : members.length), w, {
      id,
      tool: k,
      type: "tool",
      label: tools[k].name,
      role: k === active ? "Current request" : peer ? tools[k].category : "Tool",
      detail: tools[k].description,
      active: k === active,
    });
    if (peer) link("group-" + selected.name, id, true, true);
  };
  members.forEach((k, i) => item(k, i, false));
  groups.forEach(({ name, read }, i) => {
    const result = active === tool && read ? facts.find((f) => f.tool === read) : undefined;
    const id = box(width / 2, y(i, groups.length), w, {
      id: "group-" + name,
      label: name,
      role: result ? "In this request" : read ? "Possible finding" : "Shared topic",
      type: read ? findingType(read) : "topic",
      read,
      detail:
        result?.result ??
        (read
          ? operations[read].method
          : "These tools address the same topic. Select one to explore its connections."),
      active: !!result,
    });
    link("tool-" + tool, id, !result, true);
  });
  peers.forEach((k, i) => item(k, i, true));
  return d;
}

// In the overview, each category owns one column. Only the selected topic
// fans out to other categories, keeping dozens of potential links readable.
export function overviewDrawing(
  tool: CapabilityId,
  subject: string,
  curriculum: boolean,
  active: CapabilityId | undefined,
  facts: Check["facts"],
  width: number,
) {
  const d = drawing();
  const groups = relationships(tool, curriculum);
  const selected = groups.find((g) => g.name === subject) ?? groups[0];
  const columns = categories.filter((c) => byCategory(curriculum, c).length);
  d.box(width / 2, 6, 320, {
    id: "tool-" + tool,
    label: tools[tool].name,
    type: "tool",
    tool,
    role: tool === active ? "Current request" : "Selected tool",
    detail: tools[tool].description,
    active: tool === active,
  });
  groups.forEach(({ name, read }, i) => {
    const result = active === tool && read ? facts.find((f) => f.tool === read) : undefined;
    const id = d.box((width * (i + 0.5)) / groups.length, 106, Math.min(280, width / groups.length - 10), {
      id: "group-" + name,
      label: name,
      read,
      type: read ? findingType(read) : "topic",
      role: result ? "In this request" : read ? "Possible finding" : "Shared topic",
      detail:
        result?.result ?? (read ? operations[read].method : "Select a highlighted tool to follow the connection."),
      active: !!result,
    });
    d.link("tool-" + tool, id, !result);
  });
  columns.forEach((category, i) => {
    const members = byCategory(curriculum, category);
    const highlight = members.filter((k) => selected?.peers.includes(k));
    const id = d.box((width * (i + 0.5)) / columns.length, 218, width / columns.length - 8, {
      id: "category-" + category,
      label: category,
      role: "Category",
      type: "topic",
      detail: category,
      members,
      highlight,
    });
    if (highlight.length) d.link("group-" + selected.name, id, true);
  });
  return d;
}
