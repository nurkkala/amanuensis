import { expect, it } from "vitest";
import { capital, counted, everyOne, tally, times } from "../../shared/counts";

it("writes numbers the way a sentence would", () => {
  expect([1, 2, 9, 10, 1200].map((n) => counted(n, "section"))).toEqual(["one section", "two sections", "nine sections", "10 sections", "1,200 sections"]);
  expect([1, 2, 3, 12].map((n) => everyOne(n, "suggestion"))).toEqual(["this suggestion", "both suggestions", "all three suggestions", "all 12 suggestions"]);
  expect([1, 2, 3, 10].map(times)).toEqual(["once", "twice", "three times", "10 times"]);
  expect([counted(2, "glossary entry"), counted(0, "figure"), tally(1, "word"), tally(1088, "word"), capital("two things")]).toEqual(["two glossary entries", "no figures", "1 word", "1,088 words", "Two things"]);
});
