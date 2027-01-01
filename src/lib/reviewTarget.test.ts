// @vitest-environment jsdom
import { expect, test } from "vitest";
import { reviewTarget } from "./reviewTarget";

test("renders the body separately from curriculum declarations", () => {
  const md = "Requires: One, Two\n\n**Prerequisites:** Three; Four\n\n1. First\n2. Second\n\n**Self-check.** Yes.";
  const { html, prerequisites } = reviewTarget(md, true);
  expect(prerequisites).toEqual(["One", "Two", "Three", "Four"]);
  expect(html).not.toContain("Requires:");
  expect(html).toContain("<ol>");
  expect(html).toContain("<strong>Self-check.</strong>");
  expect(reviewTarget(md, false).html).toContain("Requires: One, Two");
});
test("examples and instructions that mention prerequisites keep their place", () => {
  const md = "> Requires: quoted\n\n```txt\nRequires: code\n```\n\nRequires: sample\nKeep this sentence too.";
  const result = reviewTarget(md, true);
  expect(result.prerequisites).toEqual([]);
  for (const term of ["quoted", "code", "sample", "Keep this sentence"]) expect(result.html).toContain(term);
});
test("reading a target does not embed remote media or active HTML", () => {
  const { html } = reviewTarget(
    '![diagram](https://example.org/diagram.png)\n\n<img src="https://example.org/raw.png">\n\n[Link](https://example.org)',
    false,
  );
  const article = document.createElement("article");
  article.innerHTML = html;
  expect(article.querySelector("img,a,[src],[href]")).toBeNull();
  expect(article.textContent).toContain("diagram");
  expect(article.textContent).toContain("Link");
});
