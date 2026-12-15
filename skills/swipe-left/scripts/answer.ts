// Adds the agent's answer to a question, or its report on an action, to a candidate's chat;
// the swipe page shows it, and a card of the deck comes back.
// Usage: node answer.ts <id> <answer...>   (from the repository root)

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Candidate, candidatePath, lint, now, waiting } from "./lint.ts";

const root = resolve(".");
const [id, ...words] = process.argv.slice(2);
const text = words.join(" ").trim();
if (!id || !text) {
  console.log("usage: node answer.ts <id> <answer>");
  process.exit(2);
}

const path = candidatePath(root, id);
if (!/^[a-z0-9-]+$/.test(id) || !existsSync(path)) {
  console.log(`no candidate ${id}`);
  process.exit(1);
}
const before = readFileSync(path, "utf8");
const c = JSON.parse(before) as Candidate;
if (!waiting(c)) {
  console.log(`${id} has no open question or action (it may have been undone)`);
  process.exit(1);
}

c.chat = [...(c.chat ?? []), { from: "agent", text, at: now() }];
writeFileSync(path, `${JSON.stringify(c, null, 2)}\n`);
const own = lint(root).findings.filter((f) => f.startsWith(`${id}.json:`));
if (own.length) {
  writeFileSync(path, before);
  for (const f of own) console.log(f);
  process.exit(1);
}
console.log(`answered ${id}`);
