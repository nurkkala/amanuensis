import { expect, it } from "vitest";
import { investigate } from "./investigate";
import type { JsonRequest } from "./backends/types";
import { investigationRequest, type Packet } from "../shared/investigation";
const packet: Packet = {
  question: "Are they ready?",
  focus: "Lab",
  facts: [
    { tool: "findDefinitions", result: "secret definition" },
    { tool: "findEarlierPractice", result: "exercise one" },
    { tool: "checkConceptLoad", result: "two terms" },
    { tool: "inspectPassage", result: "an unrequested passage" },
  ],
};
const signal = new AbortController().signal;
function mock(sequence: string[], prompts: string[]) {
  return {
    async generateJson<T>(req: JsonRequest<T>) {
      expect(req.web).toBe(false);
      prompts.push(req.prompt);
      const tool = sequence.shift();
      return {
        data: req.schema.parse({ tool, answer: tool === "answer" ? "Check exercise one." : "" }),
        sources: [],
      };
    },
  };
}
it("the writer sees only requested reads, one round at a time", async () => {
  const prompts: string[] = [];
  const result = await investigate(
    mock(["findEarlierPractice", "findDefinitions", "answer"], prompts),
    packet,
    signal,
  );
  expect(result.used).toEqual(["findEarlierPractice", "findDefinitions"]);
  expect(prompts[0]).not.toContain("exercise one");
  expect(prompts[1]).toContain("exercise one");
  expect(prompts[1]).not.toContain("secret definition");
  expect(prompts[2]).toContain("secret definition");
  expect(prompts.join("")).not.toContain("an unrequested passage");
});
it("rejects unknown, repeated, unavailable and excessive reads and stops on cancellation", async () => {
  for (const sequence of [
    ["writeFile"],
    ["answer"],
    ["checkEvidence"],
    ["inspectPassage", "inspectPassage"],
    [...packet.facts.map((f) => f.tool), "inspectPassage"],
  ])
    await expect(investigate(mock(sequence, []), packet, signal)).rejects.toThrow();
  const prompts: string[] = [];
  await expect(investigate(mock([], prompts), packet, AbortSignal.abort())).rejects.toThrow();
  expect(prompts).toEqual([]);
  expect(investigationRequest.safeParse({ ...packet, context: "extras" }).success).toBe(false);
});
it("can read the entire offered set once, or stop at the author's limit", async () => {
  const prompts: string[] = [];
  const names = packet.facts.map((f) => f.tool);
  const history = [{ question: "Why?", answer: "Check earlier practice." }];
  const result = await investigate(mock([...names, "answer"], prompts), { ...packet, history }, signal);
  expect(result.used).toEqual(names);
  expect(prompts.map((p) => JSON.parse(p).remaining)).toEqual([4, 3, 2, 1, 0]);
  expect(JSON.parse(prompts[4])).toMatchObject({ available: [], history });
  await expect(investigate(mock(names, []), { ...packet, limit: 1 }, signal)).rejects.toThrow();
  for (const limit of [0, 1.5, 5])
    expect(investigationRequest.safeParse({ ...packet, limit }).success).toBe(false);
  expect(investigationRequest.safeParse({ ...packet, history: Array(4).fill(history[0]) }).success).toBe(false);
});
