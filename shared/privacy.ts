import type { BackendConfig } from "./schemas.js";

export function localCandidate(b: BackendConfig) {
  if (!["ollama", "openai"].includes(b.kind) || !b.model.trim() || /cloud/i.test(b.model)) return false;
  try {
    const u = new URL(b.baseUrl);
    return (
      ["http:", "https:"].includes(u.protocol) &&
      ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash
    );
  } catch {
    return false;
  }
}
export function identity(b: BackendConfig) {
  return encodeURIComponent(JSON.stringify([b.id, b.kind, b.baseUrl, b.model]));
}
export interface Pending {
  id: string;
  destination: string;
  content: string;
  headings: { lesson: string; topic: string } | null;
  web: boolean;
}
