import { expect, it } from "vitest";
import { createTrail } from "./navigation";

it("drops the oldest places and discards Forward when the writer takes a new path", () => {
  const trail = createTrail<{ label: string }>();
  for (let i = 1; i <= 61; i++) trail.remember({ label: String(i) });
  let current = { label: "62" };
  for (let i = 0; i < 60; i++) current = trail.travel("back", current)!;
  expect(current.label).toBe("2");
  expect(trail.travel("back", current)).toBeUndefined();
  expect(trail.travel("forward", current)?.label).toBe("3");
  trail.remember({ label: "3" });
  expect(trail.state.get().forward).toBeUndefined();
});

it("remaps passages in both directions", () => {
  const trail = createTrail<{ label: string; pos: number }>();
  trail.remember({ label: "first", pos: 3 });
  trail.remember({ label: "second", pos: 10 });
  const second = trail.travel("back", { label: "third", pos: 20 })!;
  trail.map(item => item.pos += 5);
  expect(trail.travel("forward", second)?.pos).toBe(25);
  trail.travel("back", { label: "third", pos: 25 });
  expect(trail.travel("back", second)?.pos).toBe(8);
});
