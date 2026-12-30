// Numbers in what Amanuensis says. Those under ten are words; from ten they're digits.
// Ratios ("3 of 12"), measures ("1,088 words") and numbers beside a heading ("References · 3") stay in digits.

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

export const inWords = (n: number): string => WORDS[n] ?? n.toLocaleString("en-US");

const plural = (one: string) => (/(s|x|ch|sh)$/.test(one) ? `${one}es` : /[^aeiou]y$/.test(one) ? `${one.slice(0, -1)}ies` : `${one}s`);

/** "one section", "two sections", "12 sections". */
export const counted = (n: number, one: string, many = plural(one)): string => `${inWords(n)} ${n === 1 ? one : many}`;

/** "this section", "both sections", "all three sections". */
export const everyOne = (n: number, one: string, many = plural(one)): string => (n === 1 ? `this ${one}` : n === 2 ? `both ${many}` : `all ${inWords(n)} ${many}`);

/** "once", "twice", "three times". */
export const times = (n: number): string => (n === 1 ? "once" : n === 2 ? "twice" : `${inWords(n)} times`);

/** For a measure: "1 word", "1,088 words". */
export const tally = (n: number, one: string, many = plural(one)): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** To begin a sentence with. */
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
