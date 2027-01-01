import { queryFlow } from "./queryFlow";
// A visit, not a filename, defines the lifetime of a document-bound request.
// Saving uses its own revision queue and must survive cancellation here.
class Visit {
  private controller = new AbortController();
  get signal() {
    return this.controller.signal;
  }
  dispose() {
    this.controller.abort();
  }
}
let active = new Visit();
export function renewSession() {
  queryFlow.set({ current: undefined });
  const last = active;
  active = new Visit();
  last.dispose();
}
/** End the visit this signal belongs to, unless another has begun. */
export function endVisit(signal: AbortSignal) {
  if (signal === active.signal) renewSession();
}
export function documentSignal(signal?: AbortSignal) {
  return signal && signal !== active.signal ? AbortSignal.any([signal, active.signal]) : active.signal;
}
