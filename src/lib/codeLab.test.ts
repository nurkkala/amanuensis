import { expect, it } from "vitest";
import { runLab } from "./codeLab";
it("isolates code exercises, checks answers and interrupts runaway code", async () => {
  const tests = '[{"args":[3],"expected":6},{"args":[4],"expected":9}]';
  expect((await runLab("function solve(x){return 2*x}", tests)).map((r) => r.pass)).toEqual([true, false]);
  await expect(runLab("function solve(){return fetch('file')}", tests)).rejects.toBeDefined();
  await expect(runLab("function solve(){while(true){}}", tests)).rejects.toBeDefined();
});
