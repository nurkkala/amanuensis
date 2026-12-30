// How long ago something was, in words.
import { counted } from "../../shared/counts";

const STEPS: [seconds: number, unit: string, one: string][] = [
  [31_557_600, "year", "a year ago"],
  [2_629_800, "month", "a month ago"],
  [604_800, "week", "a week ago"],
  [86_400, "day", "a day ago"],
  [3600, "hour", "an hour ago"],
  [60, "minute", "a minute ago"],
];

/** "just now", "a minute ago", "three hours ago". Rounded down, so it never claims more time than has passed. */
export function agoText(at: number, now = Date.now()): string {
  const seconds = (now - at) / 1000;
  const step = STEPS.find(([size]) => seconds >= size);
  if (!step) return "just now";
  const n = Math.floor(seconds / step[0]);
  return n === 1 ? step[2] : `${counted(n, step[1])} ago`;
}

/** The exact time, where the author is: "Tuesday, December 29, 2026 at 9:41:07 PM EST". */
export const exactTime = (at: number, locale?: string, timeZone?: string) =>
  new Date(at).toLocaleString(locale, { weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short", timeZone });
