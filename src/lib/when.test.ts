import { describe, expect, it } from "vitest";
import { agoText, exactTime } from "./when";

describe("how long ago", () => {
  const now = Date.UTC(2026, 11, 30, 2, 41, 7);
  it.each([
    [-5, "just now"],
    [59, "just now"],
    [60, "a minute ago"],
    [119, "a minute ago"],
    [59 * 60 + 59, "59 minutes ago"],
    [3600, "an hour ago"],
    [23.9 * 3600, "23 hours ago"],
    [86_400, "a day ago"],
    [6.9 * 86_400, "six days ago"],
    [7 * 86_400, "a week ago"],
    [31 * 86_400, "a month ago"],
    [364 * 86_400, "11 months ago"],
    [800 * 86_400, "two years ago"],
  ])("%d seconds is %s", (seconds, text) => expect(agoText(now - seconds * 1000, now)).toBe(text));
  it("gives the exact time in the local time zone", () => {
    expect(exactTime(now, "en-US", "America/New_York").replace(/\s/g, " ")).toBe("Tuesday, December 29, 2026 at 9:41:07 PM EST");
  });
});
