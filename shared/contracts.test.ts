import { expect, it } from "vitest";
import { contract } from "./contracts.js";

it("carries everything the writing desk sends with a chat message, and refuses what it doesn't know", () => {
  const [request] = contract("POST", "/api/chat")!;
  const sent = { context: { title: "Notes" }, desk: true, markdown: "# Notes", messages: [{ role: "user", content: "Hi" }], web: false, backend: "", librarySource: "" };
  expect(request.parse(sent)).toEqual(sent);
  // A field that is missing here would otherwise be dropped without a word, as `desk` once was.
  expect(request.safeParse({ ...sent, desks: true }).success).toBe(false);
});
