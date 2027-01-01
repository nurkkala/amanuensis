import { afterEach, expect, it } from "vitest";
import { queryFlow, trackQuery } from "./queryFlow";
import { renewSession } from "./session";

afterEach(renewSession);

it("keeps foreground calls apart and ignores late responses and background reviews", async () => {
  let finish!: () => void;
  const early = trackQuery("/api/chat", { messages: [{ content: "private words" }] }, undefined, (headers) => {
    expect(headers).toEqual({ "x-am-flow": expect.stringMatching(/^[a-f0-9-]{36}$/) });
    return new Promise<void>((resolve) => {
      finish = resolve;
    });
  });
  const id = queryFlow.get().current;
  const later = await trackQuery(
    "/api/investigate",
    { question: "New question" },
    undefined,
    async (headers) => headers["x-am-flow"],
  );
  expect(id).not.toMatchObject({ id: later });
  await trackQuery("/api/review", {}, undefined, async (headers) => expect(headers).toEqual({}));
  finish();
  await early;
  expect(queryFlow.get().current).toMatchObject({ id: later, question: "New question", status: "done" });
});

it("clears in-flight flows across document visits and distinguishes failure from cancellation", async () => {
  await trackQuery("/api/transform", {}, undefined, async () => renewSession());
  expect(queryFlow.get().current).toBeUndefined();
  const fail = async () => {
    throw Error("Stopped");
  };
  await expect(trackQuery("/api/chat", {}, undefined, fail)).rejects.toThrow("Stopped");
  expect(queryFlow.get().current).toMatchObject({ status: "error" });
  await expect(trackQuery("/api/chat", {}, AbortSignal.abort(), fail)).rejects.toThrow("Stopped");
  expect(queryFlow.get().current).toMatchObject({ status: "aborted" });
});

it.each([
  ["/api/private/research/42", "private"],
  ["/api/private/plan", "private"],
  ["/api/scholarship/search", "sources"],
])("tracks %s without including outcomes in metadata", async (url, capability) => {
  await trackQuery(url, { outcomes: ["Private content"] }, undefined, async (headers) => {
    expect(headers).toEqual({ "x-am-flow": expect.stringMatching(/^[a-f0-9-]{36}$/) });
  });
  expect(queryFlow.get().current).toMatchObject({ capability, status: "done" });
  expect(JSON.stringify(queryFlow.get().current)).not.toContain("Private content");
});
