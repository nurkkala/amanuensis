import { expect, test } from "vitest";
import { deskIntent, findTerm, namedScope } from "./deskIntent";

test("distinguishes requests for prose from discussion and local navigation", () => {
  expect(deskIntent("Please revise this paragraph.")).toBe("revise");
  expect(deskIntent("Could you draft a handout?")).toBe("draft");
  expect(deskIntent("Should I rewrite this example?")).toBe("ask");
  expect(deskIntent("Where does this lesson give students a chance to demonstrate the outcome?")).toBe("ask");
  expect(deskIntent("Where do I introduce foreign keys?")).toBe("graph");
  expect(deskIntent("Show me the course overview")).toBe("overview");
  expect(deskIntent("What supports this claim?")).toBe("evidence");
});
test("locates exact terms and explicit scopes", () => {
  expect(findTerm("Where do I use primary keys?", ["key", "primary key"])).toBe("primary key");
  expect(findTerm("Where do monkeys live?", ["key"])).toBeUndefined();
  expect(namedScope("Discuss the whole manuscript")).toBe("Document");
  expect(namedScope("Review this lesson")).toBe("Lesson");
  expect(namedScope("Rewrite this paragraph")).toBe("Paragraph");
  expect(namedScope("Tell me about lesson planning")).toBe("");
});
