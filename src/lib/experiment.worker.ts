import { quantities } from "../../shared/quantities";
import { parse } from "yaml";
// The experiment language is the manuscript's arithmetic grammar. No JavaScript evaluation.
self.onmessage = ({ data }: { data: { program: string; input: string; output: string; expected: string } }) => {
  try {
    const defs = parse(data.program, { maxAliasCount: 0 });
    const q = quantities(defs);
    const inputs = q.keys.filter(
      (k) => !q.dependencies.get(k)?.size && /^\d+(?:\.\d+)?(?:\s*[^\d\s]+)?$/.test(String(defs[k])),
    );
    const input = inputs.includes(data.input) ? data.input : inputs[0];
    const output = q.keys.includes(data.output) ? data.output : q.keys.at(-1);
    if (!input || !output) throw Error("Define at least one numeric input.");
    const raw = String(defs[input]);
    const unit = raw.replace(/^\d+(?:\.\d+)?/, "");
    const base = parseFloat(raw);
    const integer = /^(cores|processors|photos|tasks|workers|threads)$/i.test(input);
    const points = Array.from({ length: 10 }, (_, i) => {
      const x = integer ? i + 1 : Number(((Math.max(base, 0.00001) * (i + 1)) / 5).toPrecision(5));
      const trial = quantities({ ...defs, [input]: x + unit });
      return {
        x,
        y: Number(trial.format(output, 8, true)),
        label: trial.format(output),
        values: trial.keys.map((k) => [k, trial.format(k, 6)]),
      };
    });
    const values = q.keys.map((k) => [k, q.format(k, 6)]);
    self.postMessage({
      input,
      output,
      inputs,
      keys: q.keys,
      baseIndex: Math.max(
        0,
        points.findIndex((p) => p.x === base),
      ),
      points,
      values,
      unit,
      check: data.expected.trim() ? q.format(output, 6) === data.expected.trim() : null,
    });
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
