import { type Hit, changes, editOf, escapeRe, matches, before, finding } from "./findings";
import { times } from "../../../shared/counts";
import type { CheckFinding } from "../../../shared/checks";
import { TECHNICAL_MODES } from "../../../shared/checks";
import type { WritingMode } from "../../../shared/schemas";
import { UNITS, type Unit } from "./lists";
import { prose, type DocModel } from "./model";
// ------------------------------------------------------------------ units and numbers

export interface Quantity {
  h: Hit;
  number: string;
  gap: string;
  symbol: string;
  unit: Unit;
}

const unitList = [...UNITS].sort((a, b) => b.symbol.length - a.symbol.length);
const QUANTITY = new RegExp(
  `(?<![\\p{L}\\p{N}_.,/-])([±~≈<>≤≥]?\\d[\\d,]*(?:\\.\\d+)?)([ \\u00a0\\u202f]?)(${unitList.map((u) => escapeRe(u.symbol)).join("|")})(?![\\p{L}\\p{N}_/²³^])`,
  "gu",
);
const bySymbol = new Map(UNITS.map((u) => [u.symbol, u]));

export function quantities(d: DocModel): Quantity[] {
  const out: Quantity[] = [];
  for (const { h, m } of matches(prose(d), QUANTITY)) {
    if (/(?:section|figure|fig\.|table|step|chapter|appendix|version|part|item|row|line|page|level)\s$/i.test(before(h, 14))) continue;
    out.push({ h, number: m[1], gap: m[2], symbol: m[3], unit: bySymbol.get(m[3])! });
  }
  return out;
}

export function units(d: DocModel, mode: WritingMode, opts: { spacing: boolean; system: boolean } = { spacing: true, system: true }): CheckFinding[] {
  const out: CheckFinding[] = [];
  const qs = quantities(d);
  if (opts.spacing) {
    // A single letter closed up ("3s", "5V", "30m") is often a label, so it can't start a finding.
    const spaced = qs.filter((q) => q.gap && q.symbol !== "h" && !/^\p{Ll}{3,}$/u.test(q.symbol));
    const tight = qs.filter((q) => !q.gap && q.symbol.length > 1 && !q.symbol.startsWith("°"));
    if (spaced.length && tight.length) {
      const open = tight.map((q) => editOf(q.h, `${q.number}\u00a0${q.symbol}`));
      const shut = spaced.filter((q) => q.symbol.length > 1).map((q) => editOf(q.h, `${q.number}${q.symbol}`));
      const show = (l: Quantity[]) => `“${l[0].h.b.full.slice(l[0].h.start, l[0].h.end)}”`;
      out.push(
        finding(
          d,
          "unit-spacing",
          "units",
          "suggestion",
          "The space between number and unit varies",
          `${show(spaced)}, but ${show(tight)}. The usual style (SI) has a space.`,
          (tight.length <= spaced.length ? tight : spaced).map((q) => q.h),
          [
            { label: `Put a space (${changes(open.length)})`, edits: open },
            { label: `No space (${changes(shut.length)})`, edits: shut },
          ],
        ),
      );
    }
  }
  // One unit written two ways: "kB" and "KB", "ml" and "mL".
  const seen = new Map<string, Map<string, Quantity[]>>();
  for (const q of qs) {
    if (!["ml", "kb"].includes(q.symbol.toLowerCase())) continue;
    const m = seen.get(q.symbol.toLowerCase()) ?? seen.set(q.symbol.toLowerCase(), new Map()).get(q.symbol.toLowerCase())!;
    (m.get(q.symbol) ?? m.set(q.symbol, []).get(q.symbol)!).push(q);
  }
  for (const [k, m] of seen) {
    if (m.size < 2) continue;
    const names = [...m.keys()];
    out.push(
      finding(
        d,
        `unit-symbol:${k}`,
        "units",
        "suggestion",
        `${names.map((n) => `“${n}”`).join(" and ")} are both used`,
        "Write the unit one way throughout.",
        [...m.values()].flat().map((q) => q.h),
        names.map((n) => {
          const edits = names.filter((x) => x !== n).flatMap((x) => m.get(x)!.map((q) => editOf(q.h, `${q.number}${q.gap}${n}`)));
          return { label: `Use “${n}” (${changes(edits.length)})`, edits };
        }),
      ),
    );
  }
  // Symbols that are simply wrong.
  const wrong: [RegExp, string][] = [
    [/(?<=\d[ \u00a0]?)(?:KHz|Khz|khz)(?![\p{L}\p{N}])/gu, "kHz"],
    [/(?<=\d[ \u00a0]?)(?:Mhz|mhz)(?![\p{L}\p{N}])/gu, "MHz"],
    [/(?<=\d[ \u00a0]?)(?:Ghz|ghz)(?![\p{L}\p{N}])/gu, "GHz"],
    [/(?<=\d[ \u00a0]?)(?:KG|Kg)(?![\p{L}\p{N}])/gu, "kg"],
  ];
  for (const [re, right] of wrong) {
    const hits = [...matches(prose(d), re)].map((x) => x.h);
    if (hits.length)
      out.push(
        finding(d, `unit-wrong:${right}`, "units", "suggestion", `The symbol is “${right}”`, "Capitals matter in unit symbols.", hits, [
          { label: `Use “${right}” (${changes(hits.length)})`, edits: hits.map((h) => editOf(h, right)) },
        ]),
      );
  }
  if (opts.system && TECHNICAL_MODES.includes(mode)) {
    for (const dim of ["length", "mass", "temperature", "volume", "pressure", "speed"]) {
      const of = qs.filter((q) => q.unit.dimension === dim && !(q.symbol === "m" && !q.gap));
      // A conversion next to it ("30 cm (12 inches)") is a courtesy, not a mix.
      const converted = (q: Quantity) =>
        /[(/]\s*(?:about |approximately |approx\. |~)?$/.test(before(q.h, 18)) ||
        of.some(
          (o) =>
            o !== q &&
            o.unit.system !== q.unit.system &&
            o.h.b === q.h.b &&
            o.h.start >= q.h.end &&
            o.h.start - q.h.end <= 18 &&
            /[(/]/.test(q.h.b.text.slice(q.h.end, o.h.start)),
        );
      const metric = of.filter((q) => q.unit.system === "metric" && !converted(q));
      const imperial = of.filter((q) => q.unit.system === "imperial" && !converted(q));
      if (metric.length && imperial.length)
        out.push(
          finding(
            d,
            `unit-system:${dim}`,
            "units",
            "suggestion",
            `Metric and imperial units are mixed for ${dim}`,
            `${metric[0].symbol} and ${imperial[0].symbol} are both used, with no conversion beside them.`,
            (metric.length < imperial.length ? metric : imperial).map((q) => q.h),
          ),
        );
    }
  }
  return out;
}

export function percents(d: DocModel) {
  const symbol: { h: Hit; to: string }[] = [];
  const word: { h: Hit; to: string }[] = [];
  for (const { h, m } of matches(prose(d), /(?<![\p{L}\p{N}.,])(\d[\d,]*(?:\.\d+)?)(\s?%|\s(?:percent|per cent)(?!\p{L}))/gu)) {
    if (m[2].includes("%")) symbol.push({ h, to: `${m[1]} percent` });
    else word.push({ h, to: `${m[1]}%` });
  }
  return { symbol, word };
}

export function numbers(d: DocModel, opts: { percent: boolean } = { percent: true }): CheckFinding[] {
  const out: CheckFinding[] = [];
  const blocks = prose(d);
  const grouped: Hit[] = [];
  const plain: Hit[] = [];
  for (const { h, m } of matches(blocks, /(?<![\p{L}\p{N}.,:_#/$£€+-])(?:\d{1,3}(?:,\d{3})+|\d{5,9})(?![\p{L}\p{N}_:/-]|[.,]\d)/gu)) {
    if (m[0].includes(",")) {
      if (/\d,\d{3},\d{3}|\d{2,3},\d{3}/.test(m[0])) grouped.push(h);
    } else if (
      !/(?:\bports?|\bIDs?|\bno\.?|\bnumbers?|\bRFC|\bISO|\bPR|\bissues?|\bpart|\bmodel|\bserial|\bcode|\bversion|\bbuild|\bzip|\btickets?|\brevision|\bpid)[\s\d,]*(?:\band|\bor)?\s*$/i.test(
        before(h, 40),
      )
    )
      plain.push(h);
  }
  if (grouped.length && plain.length) {
    const sep = (s: string) => s.replace(/\B(?=(\d{3})+$)/g, ",");
    const at = (h: Hit) => h.b.full.slice(h.start, h.end);
    out.push(
      finding(
        d,
        "number-grouping",
        "units",
        "suggestion",
        "Large numbers are written two ways",
        `“${at(grouped[0])}”, but “${at(plain[0])}”.`,
        plain,
        [{ label: `Add commas (${changes(plain.length)})`, edits: plain.map((h) => editOf(h, sep(at(h)))) }],
      ),
    );
  }
  const bare = [...matches(blocks, /(?<![\p{L}\p{N}.,_/)\]\uFFFC-])\.\d+(?![\p{L}\p{N}.])/gu)].map((x) => x.h);
  const zero = [...matches(blocks, /(?<![\p{L}\p{N}.,_/-])0\.\d+(?![\p{L}\p{N}.])/gu)];
  if (bare.length && zero.length)
    out.push(
      finding(
        d,
        "leading-zero",
        "units",
        "suggestion",
        "Some decimals lack the leading zero",
        `“${zero[0].m[0]}”, but “${bare[0].b.full.slice(bare[0].start, bare[0].end)}”.`,
        bare,
        [{ label: `Add the zero (${changes(bare.length)})`, edits: bare.map((h) => editOf(h, `0${h.b.full.slice(h.start, h.end)}`)) }],
      ),
    );
  if (opts.percent) {
    const p = percents(d);
    if (p.symbol.length && p.word.length)
      out.push(
        finding(
          d,
          "percent",
          "units",
          "suggestion",
          "“%” and “percent” are both used",
          `% ${times(p.symbol.length)}, in words ${times(p.word.length)}.`,
          (p.word.length <= p.symbol.length ? p.word : p.symbol).map((x) => x.h),
          [
            { label: `Use % (${changes(p.word.length)})`, edits: p.word.map((x) => editOf(x.h, x.to)) },
            { label: `Use “percent” (${changes(p.symbol.length)})`, edits: p.symbol.map((x) => editOf(x.h, x.to)) },
          ],
        ),
      );
  }
  const MONTH = "(?:January|February|March|April|May|June|July|August|September|October|November|December)";
  const dates: [string, RegExp][] = [
    ["2026-01-31", /(?<![\p{N}-])\d{4}-\d{2}-\d{2}(?![\p{N}-])/gu],
    ["31 January 2026", new RegExp(`(?<!\\p{N})\\d{1,2} ${MONTH} \\d{4}`, "gu")],
    ["January 31, 2026", new RegExp(`${MONTH} \\d{1,2}, \\d{4}`, "gu")],
    ["31/1/2026", /(?<![\p{N}/])\d{1,2}\/\d{1,2}\/\d{4}(?![\p{N}/])/gu],
  ];
  const used = dates
    .map(([name, re]) => ({
      name,
      hits: [
        ...matches(
          blocks.filter((b) => b.kind !== "cell"),
          re,
        ),
      ].map((x) => x.h),
    }))
    .filter((x) => x.hits.length);
  if (used.length > 1) {
    const rare = [...used].sort((a, b) => a.hits.length - b.hits.length)[0];
    const show = (h: Hit) => `“${h.b.full.slice(h.start, h.end)}”`;
    out.push(
      finding(
        d,
        "date-format",
        "units",
        "suggestion",
        "Dates are written in different ways",
        `${used.map((u) => show(u.hits[0])).join(", ")}.`,
        rare.hits,
      ),
    );
  }
  return out;
}
