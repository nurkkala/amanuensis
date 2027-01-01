import { createStore } from "./store";

export type Direction = "back" | "forward";
export interface Place {
  label: string;
}
export interface Navigation {
  back?: string;
  forward?: string;
  go: (direction: Direction) => void;
}

// Store destinations only. Never replay the action that brought the writer there.
export function createTrail<T extends Place>() {
  const back: T[] = [];
  const forward: T[] = [];
  const stacks = { back, forward };
  const state = createStore<Navigation>({ go: () => {} });
  function publish() {
    state.set({ back: back.at(-1)?.label, forward: forward.at(-1)?.label });
  }
  return {
    state,
    remember(place: T) {
      back.push(place);
      if (back.length > 60) back.shift();
      forward.length = 0;
      publish();
    },
    travel(direction: Direction, current: T) {
      const destination = stacks[direction].pop();
      if (destination) {
        (direction === "back" ? forward : back).push(current);
        publish();
      }
      return destination;
    },
    map(update: (entry: T) => void) {
      back.forEach(update);
      forward.forEach(update);
    },
  };
}

export const workspaceNavigation = createStore<Navigation>({ go: () => {} });

/** Call before an explicit link changes the editor selection. */
export function leavingPassage(top?: number) {
  window.dispatchEvent(new CustomEvent("am-leaving-passage", { detail: top }));
}
