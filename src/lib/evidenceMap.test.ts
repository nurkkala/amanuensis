// @vitest-environment jsdom
import { expect, it } from "vitest";
import { open, find } from "../editor/markdown/testing";
import { annoState, dispatchAnno } from "../editor/annotations";
import { evidenceMap } from "./evidenceMap";
import { capture, restore } from "./docstate";
import { reviewQueue } from "./reviewQueue";
import { acceptProposal, confirmClaim } from "./amanuensis";
import { app, editorRef } from "./app";

it("shows missing targets and preserves previous evidence without the old verdict", () => {
  const e = open("Speedup was 42% [@smith]. See @fig:absent.");
  const range = find(e, "Speedup was 42%");
  const text = "Speedup was 42%";
  dispatchAnno(e, {
    type: "add",
    annos: [
      {
        id: "x",
        createdAt: 0,
        ...range,
        text,
        type: "claim",
        claim: { claim: text, quote: text, checkworthiness: "high" },
        fact: {
          status: "done",
          result: {
            verdict: "supported",
            summary: "Test",
            correction: "",
            confidence: 1,
            sources: [{ url: "https://example.org", stance: "supports", title: "Trial", quote: text }],
          },
        },
      },
    ],
  });
  const map = () => evidenceMap(e.state.doc, [], [], annoState(e).annos);
  expect(map().flatMap((p) => p.links.map((l) => l.status))).toEqual(expect.arrayContaining(["Missing reference", "Missing target", "supports"]));
  e.view.dispatch(e.state.tr.insertText("7", range.to - 2, range.to - 1));
  const saved = capture(e.state.doc, { annos: annoState(e).annos, chat: [], research: [], seen: [], accepted: [], dismissed: [] });
  const restored = restore(saved, e.state.doc);
  expect(evidenceMap(e.state.doc, [], [], restored.annos).find((p) => p.claimId)).toMatchObject({
    title: "Speedup was 47%",
    kind: "Wording changed",
    attention: true,
  });
  e.destroy();
});
it("refuses to replace an edited selection", () => {
  const e = (editorRef.current = open("New sentence."));
  app.set({
    proposal: {
      ...find(e, "New sentence."),
      id: "r",
      instruction: "",
      label: "Improve",
      status: "done",
      top: 0,
      left: 0,
      replace: true,
      text: "Replacement",
      original: "Old sentence.",
    },
  });
  acceptProposal("replace");
  expect(e.getText()).toBe("New sentence.");
  app.set({ proposal: null });
  editorRef.current = null;
  e.destroy();
});

it("links explicitly marked premises and objections only inside their section", async () => {
  const { argumentMap } = await import("./evidenceMap");
  const editor = open(
    "## Earlier\n\nPremise: other.\n\n## Current\n\nPremise: first.\n\nHowever, consider friction.\n\nTherefore the estimate is low.",
  );
  const map = argumentMap(editor.state.doc, []);
  expect(map[0].links.map((l) => l.status)).toEqual(["Premise", "However"]);
  editor.destroy();
});

it("remembers author confirmation without manufacturing evidence, then reopens edited claims", () => {
  const text = "Speedup was 42%";
  const e = (editorRef.current = open(text + "."));
  const range = find(e, text);
  dispatchAnno(e, { type: "add", annos: [{
    id: "c", type: "claim", createdAt: 0, text, ...range,
    claim: { quote: text, claim: text, checkworthiness: "high" },
  }] });
  const queue = () => reviewQueue("x", [], [], annoState(e).annos, []);
  expect(queue()).toHaveLength(1);
  confirmClaim("c", true);
  expect(queue()).toHaveLength(0);
  const saved = capture(e.state.doc, { annos: annoState(e).annos, chat: [], research: [], seen: [], accepted: [], dismissed: [] });
  const { annos } = restore(saved, e.state.doc);
  expect(annos[0].confirmedAt).toBeGreaterThan(0);
  expect(annos[0].fact).toBeUndefined();
  expect(evidenceMap(e.state.doc, [], [], annos).find(p => p.claimId)).toMatchObject({
    kind: "Author confirmed", attention: false, links: [],
  });
  confirmClaim("c", false);
  expect(queue()).toHaveLength(1);
  confirmClaim("c", true);
  e.view.dispatch(e.state.tr.insertText("7", range.to - 2, range.to - 1));
  expect(annoState(e).annos[0].confirmedAt).toBeUndefined();
  expect(queue()[0].title).toBe("Speedup was 47%");
  e.destroy();
  editorRef.current = null;
});
