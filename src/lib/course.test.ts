import { it, expect } from "vitest";
import { course, changes, simulate } from "./course";
import { chapterFromMarkdown, extract, linkFor } from "./coverage";
import type { CourseChapter } from "../../shared/workshop";
const a: CourseChapter = {
  id: "a",
  order: 1,
  links: [],
  markdown:
    "# Threads {.lesson}\n\nLearning outcomes:\n\n- Trace a thread.\n\n## Background\n\nRequires: Queue\n\nThread: a stream of work.\n\nMisconception: Each thread needs a core.",
};
const b: CourseChapter = {
  id: "b",
  order: 2,
  links: [],
  markdown:
    "# Scheduling {.lesson}\n\n## Queueing\n\nQueue: an ordered collection.\n\n## Trace {.lab}\n\nRequires: Thread\n\nTrace the thread.\n\n## Exam {.summative}\n\nDraw the timeline.",
};
function chapters() {
  const local = extract(chapterFromMarkdown(a)),
    remote = extract(chapterFromMarkdown(b));
  return [
    {
      ...a,
      links: [
        linkFor(local.outcomes[0], local.evidence[0], "Teaching"),
        linkFor(local.outcomes[0], remote.evidence[1], "Practice"),
        linkFor(local.outcomes[0], remote.evidence[2], "Summative"),
      ],
    },
    b,
  ];
}
it("keeps knowledge and confirmed activities limited to the current point", () => {
  const model = course(chapters().reverse());
  const early = simulate(model, 1, "");
  expect([...early.seen.keys()]).toEqual(["thread"]);
  expect(early.challenges[0]).toMatchObject({ term: "queue", explicit: true, later: false });
  expect(early.progress[0].stages).toEqual(["Teaching"]);
  expect(simulate(model, 1, "Queue").challenges).toHaveLength(0);
  const end = simulate(model, 5, "");
  expect(end.challenges[0].later).toBe(true);
  expect(end.progress[0].stages).toEqual(["Teaching", "Practice", "Summative"]);
  expect(end.misconceptions[0].text).toContain("core");
});
it("tracks impacts across project chapters even after removing a definition", () => {
  const old = chapters(),
    before = course(old);
  const result = changes(before, course([{ ...old[0], markdown: old[0].markdown.replace("Thread: a stream of work.", "") }, b]));
  expect(result).toHaveLength(1);
  expect(result[0].impacts.map((x) => x.step.title)).toEqual(expect.arrayContaining(["Trace", "Exam"]));
  expect(changes(before, before)).toEqual([]);
});
it("follows a concept through a dependent definition and ignores unrelated text", () => {
  const v = (word: string) =>
    course([
      {
        ...a,
        markdown:
          "# One\n\nWorker: " + word + "\n\n# Two\n\nPool: a set of worker processes.\n\n# Three\n\nRequires: Pool\n\n# Other\n\nNothing.",
      },
    ]);
  expect(changes(v("old"), v("new"))[0].impacts.map((i) => i.step.title)).toEqual(["Two", "Three"]);
});
it("excludes links awaiting review after chapter reordering", () => {
  const [first, second] = chapters();
  const model = course([first, { ...second, order: 3 }]);
  expect(simulate(model, 5, "").progress[0].stages).toEqual(["Teaching"]);
});
