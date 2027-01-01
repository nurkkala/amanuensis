import { localCandidate } from "../../shared/privacy.js";
import {authorizeModel} from "../privacy.js";
import type { StreamEvent } from "../../shared/schemas.js";
import { strictJsonSchema } from "../json.js";
import { currentActivity, iterateWithTrace, runWithTrace, TraceHandle } from "../trace.js";
import { countUsage } from "../usage.js";
import type { Backend, JsonRequest, JsonResult, StreamRequest } from "./types.js";

/** Wraps a backend so every call it makes is recorded behind the scenes. */
export class TracedBackend implements Backend {
  constructor(private inner: Backend) {}

  get config() {
    return this.inner.config;
  }
  get nativeWeb() {
    return this.inner.nativeWeb;
  }

  private start(step: string, mode: "json" | "stream", req: { system: string; web: boolean; effort: string }) {
    const c = this.inner.config;
    return new TraceHandle({
      kind: "model",
      step,
      mode,
      backendId: c.id,
      backendLabel: c.label,
      backendKind: c.kind,
      endpointOrigin: (c.kind === "ollama" || c.kind === "openai") && URL.canParse(c.baseUrl)
        ? new URL(c.baseUrl).origin : undefined,
      destination: c.kind === "demo" ? "Demo" : localCandidate(c) ? "Local model" : "External model",
      model: c.model || "default",
      web: req.web && this.inner.nativeWeb,
      effort: req.effort,
      system: req.system,
    });
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    await authorizeModel(this.config,JSON.stringify({system:req.system,prompt:req.prompt},null,2),req.web&&this.nativeWeb,req.signal);
    const t = this.start(req.name, "json", req);
    t.set({ prompt: req.prompt, schema: strictJsonSchema(req.schema) });
    try {
      const res = await runWithTrace(t, () => this.inner.generateJson(req));
      const model = res.model || this.inner.config.model || undefined;
      t.finish({ result: res.data, ...(res.model ? { model: res.model } : {}) });
      countUsage(t.entry);
      const activity = currentActivity();
      if (activity) activity.author = { backend: this.inner.config.label, kind: this.inner.config.kind, model, at: Date.now() };
      return res;
    } catch (err) {
      t.fail(err, req.signal?.aborted);
      countUsage(t.entry);
      throw err;
    }
  }

  async *streamText(req: StreamRequest): AsyncIterable<StreamEvent> {
    await authorizeModel(this.config,JSON.stringify({system:req.system,messages:req.messages},null,2),req.web&&this.nativeWeb,req.signal);
    const t = this.start(req.step ?? "stream", "stream", req);
    t.set({ messages: req.messages });
    try {
      for await (const e of iterateWithTrace(t, () => this.inner.streamText(req))) {
        if (e.type === "text") t.output(e.text);
        else if (e.type === "status") t.note(e.text);
        yield e;
      }
      t.finish();
      countUsage(t.entry);
      const activity = currentActivity();
      const { model } = t.entry;
      if (activity) activity.author = { backend: this.inner.config.label, kind: this.inner.config.kind, model: model === "default" ? undefined : model, at: Date.now() };
    } catch (err) {
      t.fail(err, req.signal?.aborted);
      countUsage(t.entry);
      throw err;
    }
  }

  health() {
    return this.inner.health();
  }
}
