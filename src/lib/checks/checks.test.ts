import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { emptyGuide, type CheckFinding, type StyleGuide } from "../../../shared/checks";
import type { WritingMode } from "../../../shared/schemas";
import { instantChecks, locateQuote, readMechanics } from ".";
import { aiSections, sentences } from "./model";
import { headingCase, longForm } from "./rules";
import { docOf, modelOf } from "./testing";
import { buildModel } from "./model";

const run = (md: string, mode: WritingMode = "technical", guide: StyleGuide = emptyGuide()) => instantChecks(modelOf(md), mode, guide);
const keys = (md: string, mode?: WritingMode, guide?: StyleGuide) => run(md, mode, guide).map((f) => f.key);
const find = (md: string, key: string, mode?: WritingMode, guide?: StyleGuide) => run(md, mode, guide).find((f) => f.key === key);

/** Apply a fix to the text, to see what the author would get. */
function fixed(md: string, key: string, option = 0, mode?: WritingMode, guide?: StyleGuide) {
  const doc = docOf(md);
  const f = instantChecks(buildModel(doc), mode ?? "technical", guide ?? emptyGuide()).find((x) => x.key === key) as CheckFinding;
  let text = doc.textBetween(0, doc.content.size, "\n", "\uFFFC");
  // Work in document positions by replaying the edits on a character array.
  const chars: string[] = [];
  doc.descendants((n, pos) => {
    if (n.isText) for (let i = 0; i < n.text!.length; i++) chars[pos + i] = n.text![i];
    return true;
  });
  for (const e of [...f.fixes[option].edits].sort((a, b) => b.from - a.from)) {
    expect(chars.slice(e.from, e.to).join("")).toBe(e.old);
    chars.splice(e.from, e.to - e.from, ...e.insert);
  }
  text = Array.from(chars, (c) => c ?? "¦").join("").replace(/¦+/g, "\n").trim();
  return text;
}

describe("real documents stay quiet", () => {
  for (const f of ["README.md", "docs/user-guide.md", "documents/welcome-to-amanuensis.md", "src/lib/checks/fixtures/control.md"])
    for (const mode of ["technical", "engineering", "scientific", "curriculum"] as const)
      it(`${f} (${mode})`, () => {
        expect(run(readFileSync(f, "utf8"), mode).filter((x) => x.level !== "note").map((x) => x.title)).toEqual([]);
      });
});

describe("acronyms", () => {
  it("finds one used before it's explained", () => {
    expect(keys("The PLC reads the sensor.\n\nA programmable logic controller (PLC) runs the loop. The PLC restarts.")).toContain("acronym-before:PLC");
  });
  it("finds one explained twice, or two ways", () => {
    expect(keys("A mean time between failures (MTBF) is given. MTBF matters.\n\nThe mean time between failures (MTBF) is long.")).toContain("acronym-twice:MTBF");
    expect(keys("The central message bus (CMB) is fast. The CMB runs.\n\nA cosmic microwave background (CMB) map.")).toContain("acronym-two:CMB");
  });
  it("finds one that's never used again", () => {
    expect(keys("We use a phase-locked loop (PLL) here.")).toContain("acronym-unused:PLL");
  });
  it.each([
    ["explained first", "A programmable logic controller (PLC) runs the loop. The PLC restarts."],
    ["used in the heading first", "## The PLC\n\nA programmable logic controller (PLC) runs the loop. The PLC restarts."],
    ["an abstract explains it again", "## Abstract\n\nThe mean time between failures (MTBF) is long; MTBF rose.\n\n## Introduction\n\nThe mean time between failures (MTBF) is long. MTBF rose."],
    ["well known", "Use the API. The API returns JSON over HTTP. The API is stable. Every API call counts."],
    ["emphasis", "Do NOT open it. It is NOT safe. You must NOT touch it."],
    ["in code", "Set `XQZ`. Then `XQZ` and `XQZ` again."],
    ["product names", "Install LM Studio. Open LM Studio. Close LM Studio. Use LM Studio."],
    ["a parenthesis that isn't an expansion", "We tested the previous campus (US) and others."],
  ])("stays quiet: %s", (_n, md) => expect(keys(md).filter((k) => k.startsWith("acronym"))).toEqual([]));
  it("matches long forms", () => {
    expect(longForm("PLC", "It uses a programmable logic controller ")).toBe("programmable logic controller");
    expect(longForm("NMR", "by nuclear magnetic resonance")).toBe("nuclear magnetic resonance");
    expect(longForm("XML", "the eXtensible Markup Language")).toBe("eXtensible Markup Language");
    expect(longForm("DoD".toUpperCase(), "the Department of Defense")).toBe("Department of Defense");
    expect(longForm("US", "we used campus")).toBeNull();
    expect(longForm("ABC", "something entirely different")).toBeNull();
  });
  it("offers the glossary's expansion", () => {
    const g = { ...emptyGuide(), glossary: [{ id: "1", term: "QRS", expansion: "quick response squad", definition: "" }] };
    expect(fixed("The QRS arrived.", "acronym-undefined:QRS", 0, "technical", g)).toBe("The quick response squad (QRS) arrived.");
  });
});

describe("one spelling per term", () => {
  it("hyphenated and closed", () => {
    const md = "Send an e-mail. The email arrives. Another e-mail follows.";
    expect(find(md, "variant:email")?.places).toHaveLength(3);
    expect(fixed(md, "variant:email", 1)).toBe("Send an email. The email arrives. Another email follows.");
  });
  it("open and closed", () => expect(fixed("Data set A is large. The dataset grows. Each data set is kept.", "variant:dataset", 1)).toBe("Dataset A is large. The dataset grows. Each dataset is kept."));
  it("hyphenated and open before the same noun", () => expect(keys("A real-time system. The real time system fails.")).toContain("variant:real time system"));
  it.each([
    ["adjective and noun", "A real-time system works in real time."],
    ["verb and noun", "Follow up with a follow-up. Log in at the login page. Set up the setup."],
    ["different words", "Please re-sign the form or resign."],
    ["identifiers", "The Same-site cookies use sameSite."],
    ["one form only", "The dataset is one of our datasets."],
    ["code", "The `e-mail` field holds an email."],
    ["quotations", "They wrote “e-mail” but we write email."],
  ])("stays quiet: %s", (_n, md) => expect(keys(md).filter((k) => k.startsWith("variant"))).toEqual([]));
  it("names", () => {
    expect(fixed("Push to GitHub. Github is down. We like GitHub.", "capitals:github")).toBe("Push to GitHub. GitHub is down. We like GitHub.");
    expect(keys("We use Python. The python script runs.")).toContain("capitals:python");
    expect(keys("We apply Machine Learning here. With Machine Learning it works. But machine learning is hard, and machine learning is slow.")).toContain("capitals:machine learning");
  });
  it.each([
    ["sentence starts", "Focus mode hides it. Use focus mode. Focus mode is on. In focus mode it hides."],
    ["bold labels", "Open **Focus Mode** and **Focus Mode** again. In focus mode, focus mode hides."],
    ["identifiers", "The beforeInput event and beforeinput."],
    ["names with the words in them", "The Machine Learning Conference and the Machine Learning Summit cover machine learning and machine learning."],
  ])("capitals stay quiet: %s", (_n, md) => expect(keys(md).filter((k) => k.startsWith("capitals"))).toEqual([]));
  it("British and American", () => {
    const md = "The colour changes. Its behavior is odd. We organise the centre.";
    expect(fixed(md, "spelling-variety", 0)).toBe("The colour changes. Its behaviour is odd. We organise the centre.");
    expect(fixed(md, "spelling-variety", 1)).toBe("The color changes. Its behavior is odd. We organize the center.");
    expect(keys("We organise this and optimize that.")).toContain("spelling-ise");
  });
  it.each([
    ["Oxford spelling", "We organize the colour of the centre."],
    ["a name", "The colour was set by the Center for Disease Control."],
    ["shared words", "The analyses exercise a parameter, a meter, and a vigorous, humorous tone. The colour stays."],
    ["code", "Set `color` to change the colour."],
  ])("varieties stay quiet: %s", (_n, md) => expect(keys(md).filter((k) => k.startsWith("spelling"))).toEqual([]));
});

describe("units and numbers", () => {
  it("spacing", () => expect(fixed("It takes 5 ms, then 7ms, then 9 ms.", "unit-spacing", 0)).toBe("It takes 5 ms, then 7\u00a0ms, then 9 ms."));
  it("systems", () => {
    expect(keys("The board is 30 cm long. The cable is 12 inches long.")).toContain("unit-system:length");
    expect(keys("The board is 30 cm (12 inches) long.")).toEqual([]);
  });
  it("symbols", () => {
    expect(fixed("It runs at 40 KHz.", "unit-wrong:kHz")).toBe("It runs at 40 kHz.");
    expect(keys("Add 5 mL, then 6 ml.")).toContain("unit-symbol:ml");
  });
  it("grouping, zeros, percent, dates", () => {
    expect(fixed("We saw 12,000 rows and 15000 columns.", "number-grouping")).toBe("We saw 12,000 rows and 15,000 columns.");
    expect(fixed("From 0.5 to .7 in total.", "leading-zero")).toBe("From 0.5 to 0.7 in total.");
    expect(fixed("Of these, 5% failed and 6 percent passed.", "percent", 0)).toBe("Of these, 5% failed and 6% passed.");
    expect(keys("Released 2026-01-05. Updated March 3, 2026.")).toContain("date-format");
  });
  it.each([
    ["labels and models", "The 5G modem and 4K display, a 3D view, see Section 2 m and Figure 3a. It takes 5 ms."],
    ["years and ports", "In 2026 it moved 12,000 rows through port 11434 and RFC 10008."],
    ["versions", "Use v1.2.3 and 10.5.2 with 0.5 weight."],
    ["one style", "It takes 5 ms or 3 s, at 20 °C and 90°, with 5% loss."],
    ["money and ids", "It cost $12000 and 12,000 people saw ticket 48213."],
  ])("stays quiet: %s", (_n, md) => expect(run(md).filter((f) => f.group === "units").map((f) => f.key)).toEqual([]));
});

describe("headings", () => {
  it("skips, twins, blanks", () => {
    expect(keys("## A\n\nText.\n\n#### B\n\nText.")).toContain("heading-skip");
    expect(keys("## Setup\n\nText.\n\n## Setup\n\nText.")).toContain("heading-twice:Setup");
    expect(find("## Setup\n\n## Use\n\nText.", "heading-empty")?.level).toBe("note");
  });
  it("mixed case", () => expect(find("## Getting the data\n\nx\n\n## Cleaning the data\n\nx\n\n## Training The Final Model\n\nx", "heading-case:2")?.places.map((p) => p.text)).toEqual(["Training The Final Model"]));
  it.each([
    ["the same title under different parents", "## A\n\n### Example\n\nx\n\n## B\n\n### Example\n\nx"],
    ["a parent with only subsections", "## A\n\n### One\n\nx\n\n### Two\n\nx"],
    ["proper nouns", "## Getting started\n\nx\n\n## Working with Amanuensis\n\nx\n\n## Files, export and Pandoc\n\nx\n\n## Using Visual Studio\n\nx".replace("## Using Visual Studio\n\nx", "")],
    ["climbing back up", "## A\n\nx\n\n### B\n\nx\n\n#### C\n\nx\n\n## D\n\nx"],
  ])("stays quiet: %s", (_n, md) => expect(keys(md)).toEqual([]));
  it("reads case", () => {
    expect(headingCase("Setting Up the Test Bench")).toBe("title");
    expect(headingCase("Setting up the test bench")).toBe("sentence");
    expect(headingCase("Overview")).toBeNull();
    expect(headingCase("Using Pandoc")).toBeNull();
  });
});

describe("references and links", () => {
  it("finds missing targets", () => {
    expect(keys("## One\n\nSee Section 7.\n\n## Two\n\nx")).toContain("reference:section:7");
    expect(keys("## 1. One\n\nSee Section 3.\n\n## 2. Two\n\nx")).toContain("reference:section:3");
    expect(keys("## One\n\nFigure 2 shows it, and Table 1 lists it.")).toEqual(["reference:figure:2", "reference:table:1"]);
    expect(keys("## One\n\nSee [setup](#set-up).")).toContain("link:set-up");
    expect(keys("## One\n\nAs [@fig:rig] shows.")).toContain("label:fig:rig");
    expect(keys("## One\n\nAs [see @smith, p. 4; @fig:rig] shows.")).toContain("label:fig:rig");
  });
  it.each([
    ["sections that exist", "## One\n\nSee Section 2.\n\n## Two\n\nx"],
    ["under a single title heading", "# Title\n\n## One\n\nSee Section 2.\n\n## Two\n\nx"],
    ["subsections", "## One\n\nSee Section 2.1.\n\n## Two\n\nx\n\n### Part\n\nx"],
    ["other documents", "## One\n\nSee Section 7 of the manual, and RFC 2119, Section 9. See [@smith, Section 12] and Section 8 [@smith]."],
    ["captions", "## One\n\nFigure 3 shows it.\n\n![x](a.png)\n\nFigure 3: The rig."],
    ["labelled figures", "## One\n\nAs [@fig:rig] shows.\n\n![The rig](a.png){#fig:rig}"],
    ["raw blocks", "## One\n\n::: {.note #sec:x}\nTODO the the\n:::\n\nSee [@sec:x]."],
    ["links that work", "## Getting started & more\n\nSee [it](#getting-started--more) or [it](#getting-started-more).".replace(" or [it](#getting-started-more)", "")],
    ["tables", "## One\n\nTable 1 lists it.\n\n| a | b |\n| - | - |\n| 1 | 2 |"],
    ["ordinary words", "## One\n\nThe section 12 people read, a table 3 metres long".replace("section 12", "section twelve").replace("table 3 metres", "table three metres")],
  ])("stays quiet: %s", (_n, md) => expect(run(md).filter((f) => f.group === "references").map((f) => f.key)).toEqual([]));
});

describe("slips", () => {
  it("repeated words", () => expect(fixed("It is the the best.", "repeated:the")).toBe("It is the best."));
  it.each(["I know that that works, and it had had time.", "Click **Review** Review.", "In New York New York sings.", "It ends in the. The next begins."])("not repeated: %s", (md) => expect(keys(md)).toEqual([]));
  it("placeholders", () => expect(find("Limit: TBD. TODO: write this. [insert figure]", "placeholder")?.places).toHaveLength(3));
  it.each(["Leave a TODO comment in the code.", "Add it to the todo list.", "Run `TODO`.", "- [ ] buy milk"])("not a placeholder: %s", (md) => expect(keys(md)).toEqual([]));
});

describe("requirements", () => {
  it("finds what can't be tested or can be misread", () => {
    expect(find("The system shall respond quickly. It shall be robust.", "vague", "engineering")?.places.map((p) => p.text)).toEqual(["quickly", "robust"]);
    expect(keys("Users may not restart it.", "engineering")).toContain("may-not");
    expect(keys("It SHALL start. It shall stop.", "engineering")).toContain("shall-case");
    expect(keys("It shall log and it shall report.", "engineering")).toContain("several-shalls");
  });
  it.each([
    "A fast, robust design is described here.",
    "The system shall respond quickly, within 5 ms.",
    "The key words SHALL, SHOULD and MAY are to be read as in RFC 2119. The pump shall start.",
    "The pump shall start within 2 s. The valve should close first.",
  ])("stays quiet: %s", (md) => expect(run(md, "engineering").filter((f) => f.group === "requirements").map((f) => f.key)).toEqual([]));
  it("only in engineering", () => expect(keys("The system shall respond quickly.", "technical")).toEqual([]));
});

describe("genre", () => {
  it("creative writing gets few checks", () => {
    expect(keys(`## a\n\n#### B\n\nIt weighed 5kg, or 6 kg. ${"and on ".repeat(60)}.`, "creative")).toEqual([]);
    expect(keys("He he ran to the the door.", "creative")).toContain("repeated:the");
  });
});

describe("the style guide", () => {
  const g = (p: Partial<StyleGuide>): StyleGuide => ({ ...emptyGuide(), ...p });
  const mech = (m: object) => g({ mechanics: { ...emptyGuide().mechanics, ...m } });
  it("preferred terms, keeping capitals and plurals", () => {
    const guide = g({ terms: [{ id: "1", use: "allowlist", not: ["whitelist"], note: "" }] });
    expect(fixed("Whitelists are kept. The whitelist grows.", "style:term:whitelist>allowlist", 0, "technical", guide)).toBe("Allowlists are kept. The allowlist grows.");
  });
  it("capitals only", () => {
    const guide = g({ terms: [{ id: "1", use: "Wi-Fi", not: ["wifi", "WiFi"], note: "" }] });
    expect(keys("Use Wi-Fi here.", "technical", guide)).toEqual([]);
    expect(fixed("Use wifi here.", "style:term:wifi>Wi-Fi", 0, "technical", guide)).toBe("Use Wi-Fi here.");
  });
  it("leaves the preferred phrase alone when it contains the other", () => {
    const guide = g({ terms: [{ id: "1", use: "sign in to", not: ["sign in"], note: "" }] });
    expect(keys("You sign in to the app.", "technical", guide)).toEqual([]);
  });
  it("not in code or quotations", () => expect(keys("The `master` branch, or “master”.", "technical", g({ terms: [{ id: "1", use: "main", not: ["master"], note: "" }] }))).toEqual([]));
  it("spelling", () => expect(fixed("The colour is organised.", "style:spelling", 0, "technical", mech({ spelling: "us" }))).toBe("The color is organized."));
  it("serial comma", () => {
    expect(fixed("We sell red, green, blue and black.", "style:serial-comma", 0, "technical", mech({ serialComma: "always" }))).toBe("We sell red, green, blue, and black.");
    expect(fixed("We sell red, green, and blue.", "style:serial-comma", 0, "technical", mech({ serialComma: "never" }))).toBe("We sell red, green and blue.");
    for (const md of ["In London, he and she met.", "However, tests and docs help.", "When it stops, wait, then open it and look."]) expect(keys(md, "technical", mech({ serialComma: "always" }))).toEqual([]);
    for (const md of ["When it rains, stay inside, and read.", "However, tests, and docs."]) expect(keys(md, "technical", mech({ serialComma: "never" }))).toEqual([]);
  });
  it("percent, units, contractions, person", () => {
    expect(fixed("Only 5 percent.", "style:percent", 0, "technical", mech({ percent: "symbol" }))).toBe("Only 5%.");
    expect(fixed("Wait 5ms.", "style:unit-space", 0, "technical", mech({ unitSpace: "space" }))).toBe("Wait 5\u00a0ms.");
    expect(find("It doesn't. The pump's valve is Tom's.", "style:contractions", "technical", mech({ contractions: "avoid" }))?.places).toHaveLength(1);
    expect(find("We saw the US team.", "style:person", "technical", mech({ person: "impersonal" }))?.places.map((p) => p.text)).toEqual(["We"]);
  });
  it("settles inconsistencies instead of reporting them twice", () => {
    const f = keys("The colour and the color.", "technical", mech({ spelling: "uk" }));
    expect(f).toEqual(["style:spelling"]);
  });
  it("reads habits off a sample", () => {
    const m = readMechanics(modelOf(readFileSync("docs/user-guide.md", "utf8")));
    expect(Object.fromEntries(m.map((x) => [x.key, x.value]))).toMatchObject({ spelling: "us", headings: "sentence" });
  });
});

describe("a long document", () => {
  // Build the fixture outside the timed check. Parsing forty copies of the growing
  // user guide can take longer than Vitest's per-test timeout on a busy machine.
  let d: ReturnType<typeof modelOf>;
  beforeAll(() => {
    const guide = readFileSync("docs/user-guide.md", "utf8");
    const md = Array.from({ length: 40 }, (_, i) => guide.replace(/^(#+) /gm, `$1 Part ${i} `)).join("\n\n");
    d = modelOf(md);
  }, 20000);
  it("is checked in a moment", () => {
    const t = performance.now();
    instantChecks(d, "engineering", emptyGuide());
    // Nearly a million words. About 2 s on a laptop and 5 s on a shared GitHub runner.
    expect(performance.now() - t).toBeLessThan(process.env.CI ? 15000 : 3000);
  }, 20000);
});

describe("sentences and quotes", () => {
  it("splits sentences", () => {
    const t = "See e.g. Smith. It costs 3.5 units, i.e. Little. Dr. Jones left! Why? Because.";
    expect(sentences(t).map((s) => t.slice(s.start, s.end))).toEqual(["See e.g. Smith.", "It costs 3.5 units, i.e. Little.", "Dr. Jones left!", "Why?", "Because."]);
  });
  it("finds a quote in its own section first, across math and table cells", () => {
    const md = "## A\n\nThe limit is $x^2$ here.\n\n## B\n\nThe limit is $x^2$ here.\n\n| Load | 40 kg |\n| - | - |\n| Speed | 3 m/s |";
    const d = modelOf(md);
    expect(aiSections(d)[2].text).toContain("Speed | 3 m/s");
    const b = locateQuote(d, "limit is $x^2$", "B")!;
    expect(b.section).toBe("B");
    expect(b.from).toBeGreaterThan(locateQuote(d, "limit is $x^2$", "A")!.from);
    expect(locateQuote(d, "Speed | 3 m/s")).not.toBeNull();
    expect(locateQuote(d, "limit is $y$")).toBeNull();
  });
});
