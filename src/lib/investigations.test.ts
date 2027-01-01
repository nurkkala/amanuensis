import { chapterFromMarkdown, extract, linkFor } from "./coverage";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { course } from "./course";
import { analyze } from "./investigations";
import { questionFor } from "./capabilities";

const chapter = (markdown: string) => course([{ id: "one", order: 0, markdown, links: [] }]);
const sample = chapter(readFileSync("examples/relational-design/course.md", "utf8"));
it("infers prerequisite candidates from the curator's earlier teaching without declaring them", () => {
  const lab = sample.steps.find((s) => s.sectionId === "bridge-lab")!;
  expect(lab.requires).toEqual([]);
  const r = analyze(sample, lab, "readiness");
  const terms = r.facts.find((f) => f.tool === "findPrerequisites")!.result;
  expect(terms).toContain("foreign key · Inferred");
  expect(terms).toContain("associative table · Inferred");
  expect(r.findings.some((f) => f.step.sectionId === "pair" && f.inferred)).toBe(true);
  expect(r.findings.some((f) => f.label === "Outcome")).toBe(true);
  expect(r.practice).toBe("associative table");
});
it("ignores future definitions and practice, then rechecks after an exercise", () => {
  function check(extra: string) {
    const model = chapter(
      "# First {.lesson}\n\n## Intro {.topic}\n\nThread means a stream.\n\n" +
        extra +
        "## Lab {.lab}\n\nRequires: Queue, Thread\n\n## Later {.exercise}\n\nRequires: Queue, Thread\n\n## Last\n\nQueue means a list.",
    );
    return analyze(
      model,
      model.steps.find((s) => s.title === "Lab")!,
      "readiness",
    );
  }
  const first = check("");
  expect(first.gaps).toContain("queue · no earlier definition");
  expect(first.gaps).toContain("thread · no earlier practice match");
  expect(first.facts[0].result).toContain("queue · Declared");
  const second = check("## Prepare {.exercise}\n\nRequires: Thread\n\n");
  expect(second.gaps).not.toContain("thread · no earlier practice match");
  expect(second.gaps).toContain("queue · no earlier practice match");
});
it("finds uses without a checkpoint and keeps a selected writing check within the selection", () => {
  const model = chapter("# First\n\n**Semantics** is a topic.\n\n# Second\n\nSemantics matters.");
  expect(analyze(model, model.steps[0], "dependencies").findings[0].step.title).toBe("Second");
  const text = "word ".repeat(31) + "done.";
  const r = analyze(model, model.steps[0], "writing", { text });
  expect(r.findings).toHaveLength(1);
  expect(r.facts[0].result).not.toContain("Semantics");
});
it("only routes clear questions locally", () => {
  expect(questionFor("Are students ready for this exercise?", true)).toBe("readiness");
  expect(questionFor("Are students ready for this exercise?", false)).toBeUndefined();
  expect(questionFor("What depends on this section?", false)).toBe("dependencies");
  expect(questionFor("Are these learning outcomes covered?", true)).toBe("alignment");
  expect(questionFor("Rewrite my notes about lab readiness.", true)).toBeUndefined();
});

it("keeps a later chapter out of a task's earlier practice and includes earlier chapters in order", () => {
  const lab = { id: "lab", order: 1, markdown: "# Problem {.lab}\n\nRequires: Key", links: [] };
  const primer = {
    id: "intro",
    order: 0,
    markdown: "# Introduction\n\nKey means a unique identifier.\n\n## Try {.exercise}\n\nRequires: Key",
    links: [],
  };
  const check = (order: number) => {
    const model = course([lab, { ...primer, order }]);
    return analyze(
      model,
      model.steps.find((s) => s.chapter.id === "lab")!,
      "readiness",
    );
  };
  expect(check(0).gaps).toHaveLength(0);
  expect(check(2).gaps).toHaveLength(2);
});

it("prioritizes load from relevant terms and drops the warning after practice", () => {
  const check = (practice: string) => {
    const model = chapter(
      "# Unit {.lesson}\n\n## Terms {.topic}\n\nAster: One\n\nBirch: Two\n\nCedar: Three\n\nDaisy: Four\n\n" +
        practice +
        "## Task {.lab}\n\nRequires: Aster, Birch, Cedar, Daisy",
    );
    return analyze(model, model.steps.at(-1)!, "readiness");
  };
  expect(check("").next).toContain("splitting");
  expect(check("## Try {.exercise}\n\nRequires: Aster\n\n").next).not.toContain("splitting");
});
it("uses only confirmed teaching before the linked task, tracks each missing stage independently", () => {
  const data = {
    id: "one",
    order: 0,
    links: [],
    markdown:
      "# Garden {.lesson}\n\nLearning outcomes:\n\n- Grow a plant.\n\n## Intro {.topic}\n\nWater is needed.\n\n## Task {.lab}\n\nWater a plant.\n\n## Later {.topic}\n\nAdd fertilizer.",
  };
  const { outcomes, evidence } = extract(chapterFromMarkdown(data));
  const check = (sources: number[], markdown = data.markdown) => {
    const model = course([
      {
        ...data,
        markdown,
        links: sources.map((i) => linkFor(outcomes[0], evidence[i], i === 1 ? "Practice" : "Teaching")),
      },
    ]);
    return {
      task: analyze(model, model.steps[2], "readiness"),
      lesson: analyze(model, model.steps[0], "alignment"),
    };
  };
  expect(check([]).task.next).toContain("which learning outcome");
  expect(check([1, 2]).task.next).toContain("earlier teaching");
  expect(check([0, 1]).task.inspect).toBeUndefined();
  expect(check([0, 1], data.markdown.replace("Water a plant.", "Draw a plant.")).task.next).toContain(
    "changed practice link",
  );
  expect(check([]).lesson.gaps).toHaveLength(4);
  expect(check([0, 1]).lesson.gaps).toHaveLength(2);
});
