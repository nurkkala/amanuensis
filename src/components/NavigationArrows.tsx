import { useLayoutEffect, useRef, useState } from "react";
import { createTrail, type Navigation, type Place } from "../lib/navigation";
import { type Store, useStore } from "../lib/store";

// A map owns its trail for as long as that map is open. Only changes to the
// location key add a stop. Typing into filters and zooming update the snapshot.
export function useMapTrail<T extends Place>(key: string, current: T, restore: (place: T) => void) {
  const [trail] = useState(() => createTrail<T>());
  const previous = useRef({ key, current });
  const returning = useRef(false);
  useLayoutEffect(() => {
    if (!returning.current && previous.current.key !== key) trail.remember(previous.current.current);
    returning.current = false;
    previous.current = { key, current };
    trail.state.set({
      go(direction) {
        const destination = trail.travel(direction, current);
        if (destination) {
          returning.current = true;
          restore(destination);
        }
      },
    });
  });
  return trail.state;
}

export function NavigationArrows({
  state,
  name,
  disabled,
}: {
  state: Store<Navigation>;
  name: string;
  disabled?: boolean;
}) {
  const back = useStore(state, (s) => s.back);
  const forward = useStore(state, (s) => s.forward);
  const nav = { back, forward };
  return (
    <div className="navigation-arrows" role="group" aria-label={name + " navigation"}>
      {(["back", "forward"] as const).map((direction) => {
        const title = direction === "back" ? "Back" : "Forward";
        return (
          <button
            key={direction}
            type="button"
            aria-label={title}
            disabled={disabled || !nav[direction]}
            title={
              disabled
                ? "Finish the current revision first"
                : nav[direction]
                  ? title + " to " + nav[direction]
                  : title
            }
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => state.get().go(direction)}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={direction === "back" ? "M20 12H4m7-7-7 7 7 7" : "M4 12h16m-7-7 7 7-7 7"} />
            </svg>
          </button>
        );
      })}
    </div>
  );
}
