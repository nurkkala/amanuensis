import { describe, expect, it } from "vitest";
import { claudeModelIn, codexModelIn, codexModelsIn } from "./cli-defaults.js";

describe("the model a command-line tool uses by itself", () => {
  it("is read from Claude Code's settings", () => {
    expect(claudeModelIn('{"model": "opus", "env": {}}')).toBe("opus");
    expect(claudeModelIn("{}")).toBeUndefined();
    expect(claudeModelIn("")).toBeUndefined();
  });
  it("comes with the others Codex offers", () => {
    const cache = { models: [{ slug: "b", visibility: "list", priority: 2 }, { slug: "secret", visibility: "hide", priority: 0 }, { slug: "a", visibility: "list", priority: 1, description: "Best." }, null] };
    expect(codexModelsIn(JSON.stringify(cache))).toEqual({ models: ["a", "b"], about: { a: "Best." } });
    expect(codexModelsIn("oops").models).toEqual([]);
  });
  it("is read from the top of Codex's config", () => {
    expect(codexModelIn('model = "gpt-x"\nmodel_reasoning_effort = "low"\n\n[a]\nmodel = "other"')).toBe("gpt-x");
    expect(codexModelIn('model_provider = "p"\n[profiles.a]\nmodel = "other"')).toBeUndefined();
    expect(codexModelIn('model = "gpt-x"\nprofile = "a"')).toBeUndefined();
  });
});
