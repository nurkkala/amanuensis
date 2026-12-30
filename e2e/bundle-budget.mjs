import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";

const markup = readFileSync("dist/index.html", "utf8");
const initial = [...markup.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((match) => match[1]);
assert.ok(initial.length, "No initial script found in the production build");
const bytes = initial.reduce((total, file) => total + gzipSync(readFileSync("dist/" + file)).length, 0);
console.log("Initial JavaScript, compressed", bytes, "bytes");
assert.ok(bytes < 870_000, "Initial JavaScript exceeds 870 kB compressed");
