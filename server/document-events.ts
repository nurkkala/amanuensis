// Cached data belongs to the previous occupant of an id when a file moves.
const listeners = new Set<(id: string) => void>();
export function onDocumentMove(listener: (id: string) => void) {
  listeners.add(listener);
}
export function documentMoved(id: string) {
  for (const listener of listeners) listener(id);
}
