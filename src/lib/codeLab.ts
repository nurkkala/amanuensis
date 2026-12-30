import { getQuickJS } from "quickjs-emscripten";
import { z } from "zod";
const tests = z
  .array(
    z.strictObject({
      args: z.array(z.union([z.string(), z.number(), z.boolean()])),
      expected: z.union([z.string(), z.number(), z.boolean()]),
    }),
  )
  .min(1)
  .max(25);
export async function runLab(source: string, examples: string) {
  if (source.length > 30000 || examples.length > 30000) throw Error("Use shorter code and tests.");
  const cases = tests.parse(JSON.parse(examples));
  const engine = await getQuickJS();
  return cases.map(({ args, expected }) => {
    const limit = Date.now() + 150;
    const got = engine.evalCode('"use strict";\n' + source + "\n;solve(..." + JSON.stringify(args) + ")", {
      memoryLimitBytes: 8 * 1024 * 1024,
      maxStackSizeBytes: 256 * 1024,
      shouldInterrupt: () => Date.now() > limit,
    });
    return { args, expected, actual: String(got).slice(0, 500), pass: got === expected };
  });
}
