import { describe, expect, it } from "vitest";
import { z } from "zod";
import { applyDesign, ChartDesignSchema, defaultSpec, describeData, unbackedNumbers, type ChartDesign } from "./design";
import { compileChart, drawChart } from "./draw";
import { formatChart, parseChart } from "./spec";
import { ChartError, readData, readNumber } from "./table";

const DATA = "Length,Copper,Fiber\n1 m,5.1,4.9\n10 m,51,49\n100 m,512,490";
const chart = (settings: string, data = DATA) => `${settings}\n---\n${data}`;
const fails = (source: string) => {
  try {
    drawChart(source, "light");
  } catch (err) {
    expect(err).toBeInstanceOf(ChartError);
    return (err as ChartError).message;
  }
  throw new Error("It was drawn");
};

describe("reading an author's data", () => {
  it("reads commas, tabs, semicolons and Markdown tables", () => {
    for (const text of ["a,b\n1,2", "a\tb\n1\t2", "a;b\n1;2", "| a | b |\n|---|---|\n| 1 | 2 |"]) expect(readData(text)).toEqual({ columns: ["a", "b"], rows: [["1", "2"]] });
    expect(readData('name,n\n"Smith, J",3').rows[0]).toEqual(["Smith, J", "3"]);
  });

  it("reads numbers as people write them", () => {
    expect(["1,234.5", "−3", "12%", "1e3", "5 ns"].map((s) => readNumber(s)?.value)).toEqual([1234.5, -3, 12, 1000, 5]);
    expect(["n/a", "about ten", ""].map((s) => readNumber(s)?.value ?? null)).toEqual([null, null, null]);
  });

  it("leaves a gap for a missing cell, and says so", () => {
    const { svg, notes } = drawChart(chart("type: line\nx: Length\ny: Copper", "Length,Copper\n1,5\n2,\n3,9"), "light");
    expect(notes.join()).toMatch(/missing|empty|left out/i);
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
  });

  it("says which cell isn't a number", () => {
    const message = fails(chart("type: bar\nx: Length\ny: Copper", "Length,Copper\n1,5\n2,fast"));
    expect(message).toContain("fast");
    expect(message).toContain("Copper");
  });

  it("explains other mistakes", () => {
    expect(fails(chart("type: bar\nx: Length\ny: Silver"))).toContain("Silver");
    expect(fails(chart("type: pie\nx: Length\ny: Copper"))).toMatch(/pie/);
    expect(fails(chart("type: line\ny-scale: log\nx: a\ny: b", "a,b\n1,0\n2,5"))).toMatch(/log/i);
    expect(fails("type: bar")).toBeTruthy();
  });
});

describe("drawing", () => {
  it.each([
    ["bar", "type: bar\nx: Length\ny: Copper"],
    ["grouped", "type: bar\nx: Length\ny: Copper,Fiber"],
    ["stacked", "type: bar\nstacked: yes\nx: Length\ny: Copper,Fiber"],
    ["sideways", "type: bar\nhorizontal: yes\nx: Length\ny: Copper"],
    ["line", "type: line\nx: Length\ny: Copper,Fiber\ny-scale: log"],
    ["scatter", "type: scatter\nx: Copper\ny: Fiber"],
    ["area", "type: area\nstacked: yes\nx: Length\ny: Copper,Fiber"],
    ["histogram", "type: histogram\ny: Copper"],
    ["error bars", "type: bar\nx: Length\ny: Copper\nerror: Fiber"],
  ])("draws a %s chart in light and dark", (_name, settings) => {
    for (const theme of ["light", "dark"] as const) {
      const { svg } = drawChart(chart(settings), theme);
      expect(svg).toMatch(/^<svg/);
      expect(svg).not.toMatch(/NaN|undefined|Infinity/);
      // It's shown as an <img> and sent to other programs.
      expect(svg).not.toMatch(/var\(--|foreignObject|<script/);
    }
  });

  it("escapes the author's words", () => {
    expect(drawChart(chart('type: bar\nx: Name\ny: n\ntitle: <b>"x"</b>', "Name,n\n<script>alert(1)</script>,3\nB & C,4"), "light").svg).not.toMatch(/<script|<b>/);
  });

  it("starts bars at zero", () => {
    const { svg } = drawChart(chart("type: bar\nx: a\ny: b", "a,b\nx,100\ny,101"), "light");
    expect(svg).toMatch(/>0</);
  });

  it("keeps its text form through a round trip", () => {
    const source = chart("type: line\nx: Length\ny: Copper,Fiber\ny-scale: log\ntitle: Delay\ncolors: red,blue", 'Length,Copper,Fiber\n"1,5 m",5,4');
    const once = formatChart(parseChart(source));
    expect(formatChart(parseChart(once))).toBe(once);
    expect(parseChart(once)).toEqual(parseChart(source));
  });
});

describe("numbers come only from the author", () => {
  const design = (d: Partial<ChartDesign> = {}): ChartDesign => ({ type: "bar", x: "Length", y: ["Copper"], group: "", error: [], stacked: false, horizontal: false, xScale: "linear", yScale: "linear", values: false, highlight: "", colors: [], xTitle: "", yTitle: "", caption: "", note: "", ...d });
  const data = readData(DATA);

  it("gives a model no field for a number", () => {
    const types = JSON.stringify(z.toJSONSchema(ChartDesignSchema)).match(/"type":"(\w+)"/g);
    expect(types).not.toContain('"type":"number"');
    expect(types).not.toContain('"type":"integer"');
  });

  it("passes the data through untouched, whatever else the model sends", () => {
    const sneaky = ChartDesignSchema.parse({ ...design(), data: "Length,Copper\n1 m,999", rows: [["1 m", "999"]], values: true });
    const made = applyDesign(data, sneaky);
    expect(made.chart.data).toBe(data);
    expect(formatChart(made.chart)).not.toContain("999");
    expect(compileChart(made.chart).series[0].points.map((p) => p.y)).toEqual([5.1, 51, 512]);
  });

  it("refuses a column the table doesn't have", () => {
    expect(() => applyDesign(data, design({ y: ["Copper: 1, 2, 3"] }))).toThrow(ChartError);
  });

  it("leaves out words with numbers from nowhere", () => {
    const made = applyDesign(data, design({ caption: "Copper is 37% slower", yTitle: "Delay at 512" }));
    expect(made.caption).toBe("");
    expect(made.notes.join()).toContain("37");
    expect(made.chart.spec.yTitle).toBe("Delay at 512");
    expect(applyDesign(data, design({ caption: "37% slower" }), ["It is 37% slower."]).caption).toBe("37% slower");
    expect(unbackedNumbers("1,000 and 2.5", ["1000 or 2.50"])).toEqual([]);
  });

  it("starts sensibly without a model", () => {
    expect(defaultSpec(data)).toMatchObject({ y: ["Copper", "Fiber"], x: "Length" });
    expect(describeData(data)[1]).toMatchObject({ name: "Copper", kind: "number" });
  });
});

it("never writes one value over another", () => {
  const { svg } = drawChart(chart("type: line\nvalues: yes\nx: Length\ny: Copper,Fiber"), "light");
  const at = [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"[^>]*font-size="11"[^>]*>(5\.1|4\.9|51|49|512|490)</g)].map((m) => [Number(m[1]), Number(m[2])]);
  expect(at.length).toBeGreaterThan(2);
  at.forEach(([x, y], i) => at.slice(i + 1).forEach(([a, b]) => expect(Math.abs(x - a) > 12 || Math.abs(y - b) >= 11).toBe(true)));
});
