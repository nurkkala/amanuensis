import { expect, it } from "vitest";
import type { DocContext } from "../shared/schemas.js";
import { chatSystem } from "./prompts.js";

const ctx: DocContext = { title: "Trial", mode: "technical", purpose: "", audience: "", styleNotes: "", outline: [] };

it("offers outline changes in every chat, and reviews passages in the writing desk", () => {
  const desk = chatSystem(ctx, "# Trial", "", true);
  const panel = chatSystem(ctx, "# Trial", "");
  for (const prompt of [desk, panel]) expect(prompt).toContain("```outline");
  expect(desk).toContain("### Suggestion 1");
  expect(panel).not.toContain("### Suggestion 1");
});
