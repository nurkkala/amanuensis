import { afterEach, expect, test, vi } from "vitest";
import { groups, tours } from "./catalog";
import { progress, remember } from "./playback";

afterEach(() => vi.unstubAllGlobals());

test("each tour has a unique progress key and introduces the situation before doing anything", () => {
  expect(new Set(tours.map((t) => t.id)).size).toBe(tours.length);
  expect(new Set(tours.map((t) => t.group))).toEqual(new Set(groups));
  for (const t of tours) {
    expect(t.version).toBeGreaterThan(0);
    expect(t.steps.length).toBeGreaterThan(1);
    expect(t.steps[0].actions).toEqual([]);
    expect(t.steps[0].text.trim()).toBeTruthy();
    for (const step of t.steps.slice(1)) {
      expect(step.preview.trim()).toBeTruthy();
      expect(step.text.trim()).toBeTruthy();
    }
  }
});

test("reading the last step does not mark it seen, and replay keeps completion until the tour changes", () => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k),
    setItem: (k: string, v: string) => data.set(k, v),
  });
  const tour = tours[0],
    last = tour.steps.length - 1;
  expect(progress(tour).label).toBe("New");
  expect(remember(tour, last)).toBe(true);
  expect(progress(tour)).toMatchObject({ seen: false, step: last });
  remember(tour, last, true);
  remember(tour, 0);
  expect(progress(tour).label).toBe("Seen");
  expect(progress(tours[1]).label).toBe("New");
  expect(progress({ ...tour, version: tour.version + 1 })).toEqual({ seen: false, step: 0, label: "Updated" });
  const [key] = data.keys();
  data.set(key, "{bad data");
  expect(progress(tour).label).toBe("New");
  data.set(key, JSON.stringify({ version: tour.version, seen: true, step: last + 1 }));
  expect(progress(tour).label).toBe("New");
});

test("refused storage leaves tours available and reports that progress was not saved", () => {
  const denied = () => {
    throw Error("Storage disabled");
  };
  vi.stubGlobal("localStorage", { getItem: denied, setItem: denied });
  expect(progress(tours[0]).label).toBe("New");
  expect(remember(tours[0], 1)).toBe(false);
});
