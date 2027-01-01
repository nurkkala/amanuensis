import { expect, it } from "vitest";
import { reads } from "../../shared/investigation";
import { ids, available, tools } from "./capabilities";
import { operationIds, relationships } from "./flowCatalog";
import {
  requestDrawing,
  capabilityDrawing,
  overviewDrawing,
  readStatus,
  exchangeInfo,
  executionFor,
  type FlowContext,
} from "./flowDrawing";
import type { LocalFlow, Round } from "./queryFlow";
import type { TraceEntry } from "../../shared/schemas";

const context: FlowContext = { curriculum: true, title: "Curator", choices: ["readiness", "Try a lab", "revise"] };
const check: LocalFlow = {
  kind: "local",
  focus: "Curator",
  capability: "readiness",
  origin: "question",
  question: "Are they ready?",
  facts: [
    { tool: "findDefinitions", result: "Associative table" },
    { tool: "findEarlierPractice", result: "No match" },
  ],
  recheck: false,
  answer: "Review practice.",
};
const round: Round = { id: "one", question: "Why?", offered: ["findDefinitions"], limit: 1 };
it("maps every registered tool and operation, including in a non-course document", () => {
  expect([...operationIds].sort()).toEqual([...reads].sort());
  for (const curriculum of [true, false]) {
    const eligible = ids.filter((id) => available(id, curriculum));
    for (const k of eligible) {
      const groups = relationships(k, curriculum);
      expect(groups.length, tools[k].name).toBeGreaterThan(0);
      const graph = overviewDrawing(k, "", curriculum, undefined, [], 1200);
      expect(graph.boxes.flatMap((b) => b.members ?? []).sort()).toEqual([...eligible].sort());
      for (const group of groups) {
        const { boxes, links } = capabilityDrawing(k, group.name, curriculum, undefined, [], 900);
        const keys = new Set(boxes.map((b) => b.id));
        expect(keys.size).toBe(boxes.length);
        expect(links.every((e) => e.dashed && keys.has(e.from) && keys.has(e.to))).toBe(true);
        expect(boxes.every((b) => !b.tool || eligible.includes(b.tool))).toBe(true);
      }
    }
  }
});
it("marks only actual results and distinguishes previews, related tools and local follow-ups", () => {
  const preview = {
    ...context,
    preview: {
      question: "Test?",
      scope: "Lab",
      route: "Lab readiness",
      access: "Local",
      capability: "readiness" as const,
    },
  };
  expect(requestDrawing(preview, check, [], 880).links.every((l) => l.dashed)).toBe(true);
  expect(
    requestDrawing(context, { ...check, follow: true }, [], 880).boxes.find((b) => b.id === "route")?.detail,
  ).toMatch(/reused/);
  const drawing = capabilityDrawing("readiness", "Definitions", true, check.capability, check.facts, 890);
  expect(
    drawing.links
      .filter((l) => !l.dashed)
      .map((l) => l.to)
      .sort(),
  ).toEqual(["group-Definitions", "group-Earlier practice"]);
});
it("binds model reads to the correct round and keeps excluded results local", () => {
  const entry = {
    kind: "read",
    step: "findDefinitions",
    id: "read",
    flowId: "other",
    status: "done",
  } as TraceEntry;
  expect(readStatus(round, "findDefinitions", [entry], true)).toBe("Offered");
  expect(readStatus(round, "findDefinitions", [{ ...entry, flowId: "one" }], true)).toBe("Requested");
  expect(readStatus(round, "findEarlierPractice", [], false)).toBe("Excluded");
  const prior = { ...round, reply: { used: round.offered, answer: "First reply" } };
  const graph = requestDrawing(
    context,
    {
      kind: "request",
      label: "Ask about findings",
      question: "Again?",
      context: { check, previous: [prior] },
      round: { ...round, id: "two" },
      id: "two",
      capability: "readiness",
      status: "running",
      investigation: true,
    },
    [entry],
    900,
  );
  expect(graph.boxes.map((b) => b.id)).toEqual(
    expect.arrayContaining(["findDefinitions", "answer", "request-one", "answer-one", "request-two"]),
  );
  expect(graph.boxes.some((b) => b.entry)).toBe(false);
  expect(exchangeInfo(entry).external).toBe(false);
  expect(exchangeInfo({ ...entry, kind: "model", destination: "External model" }).external).toBe(true);
  expect(exchangeInfo({ ...entry, kind: "model", destination: "Local model" }).external).toBe(false);
});

it("distinguishes a local check from its optional AI actions", () => {
  const drawing = requestDrawing(context, check, [], 890);
  expect(executionFor(drawing.boxes.find((b) => b.id === "tool")!)).toBe("code");
  expect(executionFor(drawing.boxes.find((b) => b.id === "optional")!)).toBe("optional");
  const map = capabilityDrawing("readiness", "", true, undefined, [], 890);
  expect(executionFor(map.boxes.find((b) => b.tool === "readiness")!)).toBe("optional");
});
it("uses recorded destinations even when local and external searches have identical text", () => {
  const search = { kind: "search", step: "Search books" } as TraceEntry;
  expect(exchangeInfo({ ...search, destination: "Web" })).toMatchObject({ label: "Web search", external: true });
  expect(exchangeInfo({ ...search, destination: "Local code" })).toMatchObject({
    label: "Library search",
    external: false,
  });
  const { boxes } = requestDrawing(
    context,
    { kind: "request", id: "test", question: "why", label: "Conversation", status: "done", investigation: false },
    ([undefined, "Demo", "Local model", "External model", "Web", "Local code"] as const).map((destination, i) => ({
      ...search,
      flowId: "test",
      id: String(i),
      destination,
    })),
    900,
  );
  expect(boxes.filter((b) => b.entry).map(executionFor)).toEqual([
    "unknown",
    "demo",
    "local",
    "cloud",
    "web",
    "code",
  ]);
});
