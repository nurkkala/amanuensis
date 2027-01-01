import { describe, expect, it } from "vitest";
import { edition, publishedEdition } from "./production";
import { answersLeft } from "./studentText";

const student = (markdown: string) => edition(markdown, "Student");

it("keeps code samples whole when they mention answers or contain comments", () => {
  const samples = [
    "```yaml\nquestion: 6 * 7\nanswer: 42\nnext: 8\n```",
    "~~~python\nsolution: int = solve()\nprint(solution)\n~~~",
    "```html\n<p>\n<!-- answer: shown on purpose -->\n</p>\n```",
    "    answer: 42\n    next: 8",
    "Write `<!-- note -->` in the page.",
  ];
  for (const sample of samples) expect(student("# Task\n\n" + sample + "\n\nAfter.")).toBe("# Task\n\n" + sample + "\n\nAfter.");
});
it("removes a code sample that belongs to an answer as a whole", () => {
  expect(student("# Task\n\nAnswer: use a join.\n```sql\nSELECT 1;\n\nSELECT 2;\n```\n\nAfter.")).toBe("# Task\n\n\nAfter.");
});
it("removes an answer list under a label of its own, in the forms writers use", () => {
  const labels = ["**Answers**", "**Answers:**", "**Answers**:", "__Answer key__", "Answers:", "Answer key", "**Answers (1–2)**", "*Solutions*", "**Correct answers**"];
  for (const label of labels)
    for (const gap of ["\n", "\n\n"]) {
      const text = student("# Quiz\n\n1. Why?\n2. How?\n\n" + label + gap + "1. b. Because.\n\n   More.\n2. c. Since.\n\n## Next\n\nRead on.");
      expect(text, label).not.toMatch(/Because|More|Since|nswer|olution/);
      expect(text).toContain("1. Why?\n2. How?");
      expect(text).toContain("## Next\n\nRead on.");
    }
});
it("removes numbered explanations that continue an answer list", () => {
  const text = student("# Quiz\n\n**Answers**\n\n**1. b** Because.\n\n**2. c** Since.\n\nNow compare notes.");
  expect(text).not.toMatch(/Because|Since/);
  expect(text).toContain("Now compare notes.");
});
it("removes the worked steps that an answer introduces", () => {
  expect(student("# Task\n\nSolution:\n\n```sql\nSELECT 1;\n```\n\nAfter.")).not.toContain("SELECT");
  expect(student("# Task\n\nAnswer: there are two reasons:\n\n- One.\n- Two.\n\nAfter.")).not.toMatch(/One|Two/);
});
it("removes answers labeled as correct, numbered or ending with a period", () => {
  for (const label of ["**Correct answer:** b", "**Answer 1:** b", "Answer to question 2: b", "**Answer.** b", "Answers: 1b", "Model answer: b"])
    expect(student("# Quiz\n\nWhy?\n\n" + label + "\n\nAfter."), label).toBe("# Quiz\n\nWhy?\n\n\nAfter.");
});
it("keeps student text that only mentions answers", () => {
  const passages = [
    "Answer the questions in order.\n\n1. Why?",
    "Answers vary with the cache size.\n\n- Try two.",
    "Write down the\nsolution\nof the equation.",
    "**Solution architecture** joins the parts.\n\n1. One.",
    "Answer: ________\n\n2. What next?",
    "**Answer:**\n\n2. What next?",
  ];
  for (const text of passages.slice(0, 5)) expect(student("# Task\n\n" + text)).toBe("# Task\n\n" + text);
  expect(student("# Task\n\n" + passages[5])).toContain("2. What next?");
});
it("removes answers inside a question list or a quotation", () => {
  const quiz = "1. Why?\n\n   a) x\n\n   b) y\n\n   **Answer:** b. Because.\n\n   ```js\n   answer: 42\n   ```\n\n2. How?\n   - **Answers**\n     - Secret.\n   - Work alone.\n\n3. When?";
  expect(student("# Quiz\n\n" + quiz)).toBe(
    "# Quiz\n\n1. Why?\n\n   a) x\n\n   b) y\n\n\n   ```js\n   answer: 42\n   ```\n\n2. How?\n   - Work alone.\n\n3. When?",
  );
  expect(student("# Quiz\n\n> **Solution**\n>\n> Secret.\n>\n> Secret too.\n\nAfter.")).toBe("# Quiz\n\n\nAfter.");
  expect(student("# Quiz\n\n> Why?\n>\n> Answer: Secret.\n>\n> Think first.")).toBe("# Quiz\n\n> Why?\n>\n>\n> Think first.");
  const plain = "- The answer: read on.\n- Solutions\n- Answers vary.\n\n> Answer all three.";
  expect(student("# Quiz\n\n" + plain)).toBe("# Quiz\n\n" + plain);
});
it("removes answer sections whose headings are formatted, numbered or named for an exercise", () => {
  for (const title of ["**Answers**", "*Answer key*", "3.2 Solutions", "Quiz answers", "Exercise 2 solution", "Model answers", "Instructor guide: Lab", "Answers and explanations", "Solution: use a join", "Answers to exercises 1–3", "Instructor notes — Joins", "Answer key for the quiz"])
    expect(student("# Quiz\n\nWhy?\n\n## " + title + "\n\nSecret.\n\n## Next\n\nRead on."), title).toBe("# Quiz\n\nWhy?\n\n## Next\n\nRead on.");
});
it("keeps sections whose titles only start with such a word", () => {
  for (const title of ["Answer the questions", "Solution architecture", "Solutions of linear equations", "Solution-focused design"])
    expect(student("# Unit\n\n## " + title + "\n\nRead this."), title).toContain(title + "\n\nRead this.");
});
it("removes comments that run across paragraphs and headings", () => {
  expect(student("# Task\n\nTry it. <!-- Check:\n\n## Result\n\nSecret. -->\n\nAfter.")).toBe("# Task\n\nTry it. \n\nAfter.");
});
it("removes blocks and code samples marked as private", () => {
  const blocks = [
    "::: {.solution}\nSecret.\n\n## Inside\n\nSecret.\n:::",
    "::: solution\nSecret.\n\n:::: {.note}\nSecret.\n::::\n\nSecret.\n:::",
    "::: {.note .instructor}\n```\n:::\n```\nSecret.\n:::",
    "```{.sql .solution}\nSELECT 'Secret';\n```",
    "1. Try it.\n\n   ``` {.python .answer}\n   Secret\n   ```",
    "::: {.solution}\nSecret, and never closed.",
  ];
  for (const block of blocks) {
    const text = student("# Task\n\nTry it.\n\n" + block + (block.includes("never") ? "" : "\n\nAfter."));
    expect(text, block).not.toMatch(/Secret|Inside/);
    if (!block.includes("never")) expect(text, block).toMatch(/Try it\.\s+(?:1\. Try it\.\s+)?After\.$/);
  }
  const kept = "::: {.note}\nRead this.\n:::\n\n```\n::: {.solution}\n```\n\n```{.sql}\nSELECT 1;\n```";
  expect(student("# Task\n\n" + kept)).toBe("# Task\n\n" + kept);
  expect(edition("# Task\n\n" + blocks[0], "Instructor")).toContain("Secret.");
});
it("points out text that may still hold an answer", () => {
  const unsure = [
    "a) x b) y **Answer: b**",
    "The correct answer is b.",
    "Final answer = 42",
    "Answer – b",
    "**Solution** Use a join.",
    "## Solution architecture\n\nRead this.",
    "## Marking scheme\n\nTwo points.",
    "| Question | Answer |\n|--|--|\n| 1 | b |",
    "<details><summary>Show answer</summary>b</details>",
    "The result is [42]{.answer}.",
    "Note.[^1]\n\n[^1]: Answer: b",
    "```sql file=solution.sql\nSELECT 1;\n```",
    "```python\n# Solution\nx = 1\n```",
    "<!-- answer b",
  ];
  for (const text of unsure) expect(answersLeft(student("# Task\n\n" + text)), text).toHaveLength(1);
  const plain = "Answer: ____\n\nAnswer all questions. Choose the correct answer. Explain your solution.\n\n## Answer the questions\n\n```yaml\nanswer: 42\n```\n\nPrint `answer: 42`.";
  expect(answersLeft(student("# Task\n\n" + plain))).toEqual([]);
});
it("reports text it kept next to an answer, or removed after an open block", () => {
  const notes = (text: string) => {
    const found: string[] = [];
    edition("# Task\n\n" + text, "Student", (passage) => found.push(passage));
    return found;
  };
  expect(notes("**Solution**\n\nFirst, join.\n\nThen, count.")).toEqual(["Kept after an answer: Then, count."]);
  expect(notes("Answer: use a join.\n\n```sql\nSELECT 1;\n```")).toEqual(["Kept after an answer: ```sql"]);
  expect(notes("::: {.solution}\nSecret.\n\nAfter.")).toEqual(["Removed to the end, because this block is never closed: ::: {.solution}"]);
  expect(notes("1. Why?\n\n**Answer:** b\n\n2. How?\n\n**Answer:** c\n\nDone.")).toEqual([]);
  expect(notes("**Answers**\n\n1. b\n2. c")).toEqual([]);
});

describe("answers that carry no clear label", () => {
  const warnings = (text: string) => {
    const notes: string[] = [];
    const left = answersLeft(publishedEdition(text, "Student", (p) => notes.push(p)));
    return [...notes, ...left];
  };
  it.each([
    ["a short answer", "Q: What is it?\n\nA: A key"],
    ["an abbreviation", "1. What is it?\n\n**Ans:** A key"],
    ["a rationale", "1. Which?\n\n**Answer:** b\n\n**Rationale:** It is unique"],
    ["an explanation in the next paragraph", "1. Which?\n\n**Answer:** b\n\nBecause it is unique."],
    ["a checked choice", "1. Which?\n\n- [ ] a\n- [x] b"],
  ])("warns about %s", (_, text) => expect(warnings(text)).not.toEqual([]));
  it("stays quiet about choices, tasks to do and ordinary text", () => {
    expect(warnings("1. Which?\n\nA: a name\n\nB: a key\n\n- [ ] Try it\n\nThe explanation is in Lesson 2.")).toEqual([]);
  });
});
