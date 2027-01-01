import { describe, expect, it } from "vitest";
import type { BackendConfig, Settings } from "../../shared/schemas";
import { identity } from "../../shared/privacy";
import { configuredModels } from "./flowModels";
import { modelChoices } from "./models";

const backend = (id: string, kind: BackendConfig["kind"], label: string, model = "", baseUrl = ""): BackendConfig => ({ id, kind, label, model, baseUrl, apiKey: "", command: "" });
const settings = (figures?: string) =>
  ({
    backends: [backend("claude", "claude-cli", "Claude Code CLI (subscription)"), backend("ollama", "ollama", "Ollama", "gemma4:12b", "http://localhost:11434"), backend("lan", "openai", "Big box", "qwen", "http://192.168.1.9:8000/v1"), backend("demo", "demo", "Demo")],
    roles: { watcher: "ollama", researcher: "ollama", writer: "ollama", figures },
  }) as unknown as Settings;

describe("choosing a model", () => {
  it("starts with the usual one, and says where the text goes", () => {
    expect(modelChoices(settings(), [], "figures").map((c) => [c.id, c.name, c.detail])).toEqual([
      ["", "Ollama · gemma4:12b", "local endpoint · verify control"],
      ["claude", "Claude Code CLI · default model", "sends text to Claude"],
      ["lan", "Big box · qwen", "external or unverified"],
    ]);
  });
  it("names the model a tool uses by itself", () => {
    const s = settings();
    const status = { id: "claude", ok: true, detail: "", models: [], defaultModel: "claude-opus-5-6", nativeWeb: true };
    expect(modelChoices(s, [status], "figures")[1].name).toBe("Claude Code CLI · claude-opus-5-6");
    s.backends[0].model = "sonnet";
    s.backends[2].model = "";
    expect(modelChoices(s, [status], "figures").slice(1).map((c) => c.name)).toEqual(["Claude Code CLI · sonnet", "Big box · no model set"]);
  });
  it("follows the job's own setting, and knows what can't be reached", () => {
    const list = modelChoices(settings("claude"), [{ id: "lan", ok: false, detail: "", models: [], nativeWeb: false }], "figures");
    expect(list.map((c) => c.id)).toEqual(["", "ollama", "lan"]);
    expect(list[0].service).toBe("Claude");
    expect(list[2]).toMatchObject({ available: false, detail: "not available" });
  });
});

describe("configured models in the capability map", () => {
  it("leaves local code and missing settings unclassified", () => {
    expect(configuredModels("graph", null, "")).toEqual([]);
    expect(configuredModels("Reading", settings(), "")).toEqual([]);
  });
  it("distinguishes an unconfirmed local writer, a cloud model and simulated replies", () => {
    const s = settings();
    expect(configuredModels("graph", s, "")).toMatchObject([{ role: "Writer", kind: "local" }]);
    s.backends[1].model = "example:cloud";
    expect(configuredModels("graph", s, "")[0].kind).toBe("cloud");
    s.roles.writer = "demo";
    expect(configuredModels("graph", s, "")[0].kind).toBe("demo");
  });
  it("uses the assigned roles when a tool has more than one destination", () => {
    const s = settings();
    s.roles.researcher = "claude";
    expect(configuredModels("sources", s, "").map((r) => r.kind)).toEqual(["local", "cloud"]);
    expect(configuredModels("research", s, "")[0].backend.id).toBe("claude");
  });
  it("does not guess which of two local models will receive private outcomes", () => {
    const s = settings();
    const other = backend("second", "ollama", "Other", "small", "http://127.0.0.1:11434");
    s.backends.push(other);
    expect(configuredModels("private", s, "").map((r) => r.role)).toEqual(["Public headings only"]);
    expect(configuredModels("private", s, identity(other))[0]).toMatchObject({ kind: "local", backend: other });
  });
});
