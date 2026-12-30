import type { z } from "zod";
import type { BackendConfig, Source, StreamEvent } from "../../shared/schemas.js";

export type Effort = "low" | "medium" | "high";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface JsonRequest<T> {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  /** Document scope for curriculum outline examples in the demo backend. */
  outlineLevel?: string;
  /** Name for the result, used as a tool name or schema title. */
  name: string;
  /** Let the model search and read the web itself (only honoured when nativeWeb). */
  web: boolean;
  effort: Effort;
  signal?: AbortSignal;
}

export interface StreamRequest {
  /** What the stream is for ("transform", "chat"), shown behind the scenes. */
  step?: string;
  system: string;
  messages: ChatTurn[];
  web: boolean;
  effort: Effort;
  signal?: AbortSignal;
}

export interface JsonResult<T> {
  data: T;
  /** Sources the backend consulted on its own (native web tools). */
  sources: Source[];
  /** The model that actually answered, when the backend reports it. */
  model?: string;
}

export interface Backend {
  config: BackendConfig;
  /** True when the backend can search the web itself; otherwise the server researches for it. */
  nativeWeb: boolean;
  generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>>;
  streamText(req: StreamRequest): AsyncIterable<StreamEvent>;
  health(): Promise<{ ok: boolean; detail: string; models: string[]; defaultModel?: string; about?: Record<string, string> }>;
}

/** Fold a multi-turn chat into one prompt, for backends that take a single prompt. */
export function transcript(messages: ChatTurn[]): string {
  if (messages.length === 1) return messages[0].content;
  const lines = messages.map((m) => `${m.role === "user" ? "AUTHOR" : "AMANUENSIS"}:\n${m.content}`);
  return `Conversation so far:\n\n${lines.join("\n\n")}\n\nReply to the author's last message.`;
}
