import { expect, it } from "vitest";
import { edition } from "./production";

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
