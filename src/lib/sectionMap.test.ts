import { expect, it } from "vitest";
import { course } from "./course";
import { neighbors } from "./sectionMap";

const model = course([
  {
    id: "a",
    order: 0,
    links: [],
    markdown:
      "# Grain\n\nGrain means what one row represents.\n\n# Keys\n\nState the grain first.\n\nCandidate key means a minimal set of columns.\n\n# Joins\n\nMatch each candidate key.\n\n# Weather\n\nIt rained.\n",
  },
]);
const at = (title: string) =>
  neighbors(
    model,
    model.steps.find((s) => s.title === title)!,
  );
const titles = (list: { step: { title: string }; term?: string }[]) =>
  list.map((n) => [n.step.title, n.term]);

it("shows what a section builds on and what builds on it", () => {
  expect(titles(at("Grain").after)).toEqual([["Keys", "grain"]]);
  expect(titles(at("Joins").before)).toEqual([["Keys", "candidate key"]]);
});
it("falls back to reading order, without claiming a shared term", () => {
  expect(titles(at("Weather").before)).toEqual([["Joins", undefined]]);
  expect(at("Weather").after).toEqual([]);
});
