import { queryFlow } from "./queryFlow";
// A visit, not a filename, defines the lifetime of a document-bound request.
// Saving uses its own revision queue and must survive cancellation here.
class DocumentSession {
  private controller = new AbortController();
  get signal() {
    return this.controller.signal;
  }
  dispose() {
    this.controller.abort();
  }
}
let active = new DocumentSession();
export function renewSession() {
  queryFlow.set({ current: undefined });
  const last = active;
  active = new DocumentSession();
  last.dispose();
}
export function documentSignal(signal?: AbortSignal) {
  return signal && signal !== active.signal ? AbortSignal.any([signal, active.signal]) : active.signal;
}
