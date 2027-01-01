// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { create, type Studio } from "./Production";
import { Editions, Materials } from "./PublishTools";
import { partition } from "../lib/production";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const save = vi.fn();
const confirm = vi.fn(() => false);
URL.createObjectURL = save.mockReturnValue("blob:x");
URL.revokeObjectURL = vi.fn();
HTMLAnchorElement.prototype.click = vi.fn();
window.confirm = confirm;
afterEach(() => {
  save.mockClear();
  confirm.mockClear();
  document.body.innerHTML = "";
});

async function show(tool: typeof Editions, text: string, items: Studio["items"] = []) {
  const host = document.body.appendChild(document.createElement("div"));
  const studio = {
    text,
    items,
    book: partition(text),
    guard: { dirty: false },
    run: (task: () => Promise<void>) => task(),
  } as unknown as Studio;
  await act(async () => createRoot(host).render(createElement(tool, studio)));
  const click = (name: string) =>
    act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === name)!.click());
  return { host, click };
}

it("lists passages that may hold answers and asks before downloading a student edition", async () => {
  const { host, click } = await show(Editions, "# Quiz\n\nWhy?\n\nThe correct answer is b.");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("The correct answer is b.");
  await click("Download preview");
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("The correct answer is b."));
  expect(save).not.toHaveBeenCalled();
  confirm.mockReturnValueOnce(true);
  await click("Download preview");
  expect(save).toHaveBeenCalledTimes(1);
});
it("downloads a student edition without asking when nothing resembles an answer", async () => {
  const { host, click } = await show(Editions, "# Quiz\n\nWhy?\n\n**Answers**\n\n1. b");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  await click("Download preview");
  expect(confirm).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledTimes(1);
});
it("asks before putting a possible solution in the starter files", async () => {
  const lab = (file: string) => create("Material", "Lab", "# Lab\n\n```js file=" + file + "\nlet x;\n```");
  for (const [file, asks] of [["starter.js", 0], ["solution.js", 1]] as const) {
    confirm.mockClear();
    const { click } = await show(Materials, "# Unit", [lab(file)]);
    await click("Lab");
    await click("Download starter files");
    expect(confirm).toHaveBeenCalledTimes(asks);
  }
  expect(save).toHaveBeenCalledTimes(1);
});
