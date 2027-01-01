import { describe, expect, it, vi } from "vitest";
import { cleanLabel, makeLabel } from "./crossref";
import { readInfo, writeInfo } from "./codeinfo";
import { draftFigure, FigureDraftError } from "./figureDraft";
import { drawFigure, FigureError } from "./figures";
import { imageUrl } from "./images";
import { tidyCaption, tidySource } from "../../server/routes/authoring";

vi.mock("./app", () => ({ docContext: () => ({}) }));

describe("labels", () => {
  const free = () => false;
  it("come from the words that matter", () => {
    expect(makeLabel("fig", "The delay against *cable* length", free)).toBe("fig:delay-against-cable-length");
    expect(makeLabel("tbl", "Über-größe $x^2$ [@smith2020]", free)).toBe("tbl:uber-große");
    expect(makeLabel("sec", "What it is", free)).toBe("sec:what");
    expect(makeLabel("eq", "", free)).toBe("eq:equation");
    expect(makeLabel("fig", "图表", free)).toBe("fig:图表");
    expect(makeLabel("fig", "A", (id) => id === "fig:a")).toBe("fig:a-2");
  });
  it("are tidied when typed", () => {
    expect(cleanLabel("fig", "{#fig:My plot!}")).toBe("fig:My-plot");
    expect(cleanLabel("fig", " a--b ")).toBe("fig:a-b");
    expect(cleanLabel("fig", "fig: ")).toBeNull();
  });
});

describe("opening lines of code blocks", () => {
  it("come back in their shortest form", () => {
    expect(writeInfo(readInfo("python", null)!)).toBe("python");
    expect(writeInfo(readInfo('{.python #lst:a caption="x \\"y\\""}', null)!)).toBe('{#lst:a .python caption="x \\"y\\""}');
    expect(readInfo("python title=x", null)).toBeNull();
  });
});

describe("pictures", () => {
  it("are found through the server, and only in assets", () => {
    expect(imageUrl("assets/doc/my%20plot.png")).toBe("/api/assets/doc/my%20plot.png");
    expect(imageUrl("./assets/doc/a b.png")).toBe("/api/assets/doc/a%20b.png");
    expect(imageUrl("https://e.org/a.png")).toBeNull(); // webPictures.ts waits for the author
    for (const bad of ["/etc/passwd", "file:///a.png", "a.png", "javascript:alert(1)", "data:text/html,x"]) expect(imageUrl(bad)).toBeNull();
  });
});

describe("drawn figures", () => {
  it("are made safe", async () => {
    const { svg, width } = await drawFigure("mermaid", '%%{init: {"securityLevel":"loose"}}%%\nflowchart LR\n a["<img src=x onerror=alert(1)>"] --> b\n click a "javascript:alert(1)"');
    expect(svg).toMatch(/^<svg/);
    expect(svg).not.toMatch(/<img|<script|javascript:|<a[\s>]/i);
    expect(width).toBeGreaterThan(10);
  });
  it("say where a mistake is", async () => {
    const err = await drawFigure("mermaid", "flowchart TD\n  A --> B{Go?\n").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FigureError);
    expect(err).toMatchObject({ line: 2 });
    await expect(drawFigure("mermaid", "hello")).rejects.toThrow("first line");
    await expect(drawFigure("dot", "x")).rejects.toThrow(FigureError);
  });
});

describe("figures from an AI", () => {
  const good = "flowchart LR\n A --> B";
  const from = (...sources: string[]) => {
    const requests: unknown[] = [];
    return { requests, ask: (r: object) => (requests.push(structuredClone(r)), Promise.resolve({ source: sources.shift()!, caption: "C" })) };
  };
  it("are asked for once more with the mistake", async () => {
    const { requests, ask } = from("flowchart LR\n A -->", good);
    expect(await draftFigure({ description: "x", existing: { source: "old", caption: "" } }, undefined, ask)).toMatchObject({ source: good, language: "mermaid" });
    expect(requests).toHaveLength(2);
    expect(requests[0]).not.toHaveProperty("failed");
    expect(requests[1]).toMatchObject({ existing: { source: "old" }, failed: { source: "flowchart LR\n A -->", error: expect.stringMatching(/^Line 2: /) } });
  });
  it("aren't asked for a third time", async () => {
    const { requests, ask } = from("bad", "worse", good);
    await expect(draftFigure({ description: "x" }, undefined, ask)).rejects.toThrow(FigureDraftError);
    expect(requests).toHaveLength(2);
  });
  it("lose the wrapping models add", () => {
    expect(tidySource("Here:\n```mermaid\nflowchart LR\n A --> B\n```\nDone", "mermaid")).toBe(good);
    expect(tidySource("flowchart LR\\n A --> B", "mermaid")).toBe(good);
    expect(tidySource("flowchart LR\n a[“A (one)”] -->|“b”| c[\"the “big” one\"]", "mermaid")).toBe('flowchart LR\n a["A (one)"] -->|"b"| c["the “big” one"]');
    expect(tidyCaption('"Figure 3: Delay against length"')).toBe("Delay against length");
    expect(tidyCaption("Table of results")).toBe("Table of results");
  });
});
