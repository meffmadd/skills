import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { type Candidate, candidatePath, deck, lint, type Message, settingsPath, waiting } from "../skills/swipe-left/scripts/lint.ts";

const skill = join(import.meta.dirname, "..", "skills", "swipe-left");
const example: Candidate = JSON.parse(readFileSync(join(skill, "examples", "candidate.example.json"), "utf8"));

// A repository the example candidate describes, with `n` open candidates ranked 1..n.
function repo(n = 1, edit: (c: Candidate, i: number) => void = () => {}): string {
  const root = mkdtempSync(join(tmpdir(), "swipe-left-"));
  const source = [...Array(example.line - 1).fill("# filler"), ...example.excerpt.split("\n"), ""].join("\n");
  for (const f of example.files) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), f === example.file ? source : "UPLOAD_RETRIES = 5\n");
  }
  mkdirSync(join(root, ".swipe-left", "candidates"), { recursive: true });
  for (let i = 0; i < n; i++) {
    const id = `${example.id}-${i + 1}`;
    const c: Candidate = { ...structuredClone(example), id, rank: i + 1 };
    edit(c, i);
    writeFileSync(candidatePath(root, id), JSON.stringify(c));
  }
  return root;
}

test("the example candidate lints clean", () => {
  assert.deepEqual(lint(repo()).findings, []);
});

test("an empty candidates directory is valid and has an empty deck", () => {
  const { candidates, findings } = lint(repo(0));
  assert.deepEqual(findings, []);
  assert.deepEqual(deck(candidates), []);
});

test("a missing .swipe-left is a finding", () => {
  assert.match(lint(mkdtempSync(join(tmpdir(), "swipe-left-"))).findings[0], /refresh/);
});

test("the deck is the open candidates ranked 1 to 5, in rank order", () => {
  const root = repo(7, (c, i) => {
    c.rank = 7 - i;
    if (i === 4) {
      c.status = "keep";
      delete c.rank;
    }
  });
  const { candidates, findings } = lint(root);
  assert.deepEqual(findings, []);
  assert.deepEqual(deck(candidates).map((c) => c.rank), [1, 2, 4, 5]);
});

const you = (text: string, at = "2026-01-01T10:00:00Z"): Message => ({ from: "you", text, at });
const agent = (text: string, at = "2026-01-01T10:01:00Z"): Message => ({ from: "agent", text, at });

test("a waiting candidate stays out of the deck until it is answered", () => {
  const root = repo(2, (c, i) => { if (i === 0) c.chat = [{ from: "you", swipe: "ask", at: "2026-01-01T10:00:00Z" }, you("Why?")]; });
  assert.deepEqual(deck(lint(root).candidates).map((c) => c.rank), [2]);
  const answered = repo(2, (c, i) => { if (i === 0) c.chat = [you("Why?"), agent("Because.")]; });
  assert.deepEqual(deck(lint(answered).candidates).map((c) => c.rank), [1, 2]);
});

const broken: [string, (c: Candidate & Record<string, unknown>, root: string) => void, RegExp][] = [
  ["unknown field", (c) => { c.colour = "red"; }, /colour: unknown field/],
  ["id not the file name", (c) => { c.id = "other"; }, /id: must match/],
  ["flavour outside the set", (c) => { c.flavour = "over-clever"; }, /flavour: must be one of/],
  ["empty impact", (c) => { c.impact = []; }, /impact: must be a non-empty list/],
  ["open without rank", (c) => { delete c.rank; }, /rank: an open candidate needs/],
  ["decided with rank", (c) => { c.status = "remove"; }, /rank: only open candidates/],
  ["files without file", (c) => { c.files = ["src/sync/config.py"]; }, /files: must include file/],
  ["path outside the repository", (c) => { c.file = "../etc/passwd"; }, /file: must be a path relative/],
  ["long excerpt", (c) => { c.excerpt = Array(16).fill("x").join("\n"); }, /excerpt: longer than 15 lines/],
  ["long bio", (c) => { c.bio = Array(91).fill("word").join(" "); }, /bio: longer than 90 words/],
  ["not a commit", (c) => { c.checked = "HEAD"; }, /checked: must be a git commit hash/],
  ["saves not counts", (c) => { c.saves = { code: -1, tests: 2 }; }, /saves: must be/],
  ["saves with an extra key", (c) => { (c.saves as Record<string, number>).docs = 1; }, /saves: must be/],
  ["reach outside the set", (c) => { c.reach = "galaxy"; }, /reach: must be one of/],
  ["chat not a list", (c) => { c.chat = "hi" as unknown as Message[]; }, /chat: must be a list/],
  ["message with text and swipe", (c) => { c.chat = [{ ...you("Hi"), swipe: "keep" }]; }, /chat\[0\]: needs exactly one of text, swipe or action/],
  ["agent swipes", (c) => { c.chat = [{ from: "agent", swipe: "keep", at: "2026-01-01T10:00:00Z" }]; }, /a swipe is the human's/],
  ["empty message", (c) => { c.chat = [you(" ")]; }, /text must be a non-empty string/],
  ["long answer", (c) => { c.chat = [you("Why?"), agent(Array(121).fill("word").join(" "))]; }, /longer than 120 words/],
  ["messages out of order", (c) => { c.chat = [you("Why?", "2026-01-01T11:00:00Z"), agent("Because.", "2026-01-01T10:00:00Z")]; }, /earlier than the message before it/],
  ["message with an action and a text", (c) => { c.chat = [{ ...you("Hi"), action: "Fix it now" }]; }, /needs exactly one of text, swipe or action/],
  ["agent acts", (c) => { c.chat = [{ from: "agent", action: "Fix it now", at: "2026-01-01T10:00:00Z" }]; }, /an action is the human's/],
  ["unknown message field", (c) => { c.chat = [{ ...you("Hi"), mood: "happy" } as Message]; }, /unknown field mood/],
  ["excerpt drifted from the code", (c) => { c.line += 1; }, /excerpt: does not match .* \(stale: refresh\)/],
  ["missing file", (c) => { c.files = [...c.files, "src/gone.py"]; }, /src\/gone.py does not exist/],
];

for (const [name, edit, want] of broken) {
  test(`finding: ${name}`, () => {
    const root = repo(1, (c) => edit(c as Candidate & Record<string, unknown>, ""));
    const { candidates, findings } = lint(root);
    assert.ok(findings.some((f) => want.test(f)), findings.join("\n"));
    assert.deepEqual(candidates, []);
  });
}

const settingsExample = readFileSync(join(skill, "init", "settings.json"), "utf8");

test("init creates .swipe-left with its README and default settings, and keeps what exists", async () => {
  const root = mkdtempSync(join(tmpdir(), "swipe-left-"));
  assert.match((await run("init.ts", [root])).out, /created .swipe-left\/README.md\ncreated .swipe-left\/settings.json/);
  assert.deepEqual(lint(root).findings, []);
  writeFileSync(settingsPath(root), '{"actions": []}');
  assert.equal((await run("init.ts", [root])).out, "");
  assert.equal(readFileSync(settingsPath(root), "utf8"), '{"actions": []}');
});

test("the default settings lint clean, and a chosen action waits for the agent's report", () => {
  const root = repo(1, (c) => { c.chat = [{ from: "you", action: "Fix it now", at: "2026-01-01T10:00:00Z" }]; });
  writeFileSync(settingsPath(root), settingsExample);
  const { candidates, findings } = lint(root);
  assert.deepEqual(findings, []);
  assert.equal(waiting(candidates[0]), true);
});

for (const [name, settings, want] of [
  ["not JSON", "{", /settings.json: not valid JSON/],
  ["unknown field", '{"colour": "red"}', /settings.json: colour: unknown field/],
  ["actions not a list", '{"actions": {}}', /actions: must be a list/],
  ["action without prompt", '{"actions": [{"label": "Fix"}]}', /prompt must be/],
  ["label used twice", '{"actions": [{"label": "Fix", "prompt": "a"}, {"label": "Fix", "prompt": "b"}]}', /used twice/],
  ["long label", `{"actions": [{"label": "${"x".repeat(41)}", "prompt": "a"}]}`, /label must be 1 to 40/],
] as [string, string, RegExp][]) {
  test(`finding: settings ${name}`, () => {
    const root = repo(1);
    writeFileSync(settingsPath(root), settings);
    const { findings } = lint(root);
    assert.ok(findings.some((f) => want.test(f)), findings.join("\n"));
  });
}

test("finding: two open candidates share a rank", () => {
  const { findings } = lint(repo(2, (c) => { c.rank = 1; }));
  assert.ok(findings.some((f) => /rank: 1 is also the rank/.test(f)), findings.join("\n"));
});

test("a decided candidate may point at code that is gone", () => {
  const { findings } = lint(repo(1, (c) => { c.status = "remove"; delete c.rank; c.line = 999; }));
  assert.deepEqual(findings, []);
});

// Runs one of the skill's scripts to its end.
function run(script: string, args: string[], cwd?: string): Promise<{ code: number | null; out: string }> {
  return new Promise((ok) => {
    const child = spawn(process.execPath, [join(skill, "scripts", script), ...args], { cwd });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.on("exit", (code) => ok({ code, out }));
  });
}

test("serve records swipes and chats, hands questions to listen, takes answers back, and ends with done", async (t) => {
  const root = repo(3, (c, i) => { if (i === 2) c.chat = [you("Old?"), agent("Old answer.")]; });
  const child = spawn(process.execPath, [join(skill, "scripts", "serve.ts"), root], {
    env: { ...process.env, SWIPE_LEFT_LISTEN_MS: "300", SWIPE_LEFT_DONE_GRACE_MS: "3000" },
  });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  t.after(() => child.kill());
  const exited = new Promise<number | null>((ok) => child.on("exit", ok));
  const url = await new Promise<string>((ok, fail) => {
    child.stdout.on("data", () => { const m = out.match(/http:\/\/\S+\//); if (m) ok(m[0]); });
    child.on("exit", () => fail(new Error(`serve exited before listening:\n${out}`)));
  });
  const post = (path: string, body: object) =>
    fetch(`${url}api/${path}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
  const decide = (body: object) => post("decide", body);
  const ask = (id: string, text: string, inDeck = true) => post("message", { id, text, ask: inDeck });
  const state = () => fetch(`${url}api/deck`).then((r) => r.json());
  const card = (id: string): Candidate => JSON.parse(readFileSync(candidatePath(root, id), "utf8"));
  const id = (n: number) => `upload-retry-loop-${n}`;
  const shape = (c: Candidate) => (c.chat ?? []).map((m) => m.swipe ?? `${m.from}: ${m.text}`);

  // Keep, remove and undo; a swipe goes into the card's chat.
  assert.equal((await state()).cards.length, 3);
  assert.equal((await state()).candidates.length, 3);
  assert.equal((await decide({ id: id(1), status: "remove" })).cards.length, 2);
  assert.deepEqual([card(id(1)).status, card(id(1)).rank, shape(card(id(1)))], ["remove", undefined, ["remove"]]);
  assert.equal((await decide({ id: id(1), status: "undo" })).cards.length, 3);
  assert.deepEqual([card(id(1)).rank, card(id(1)).chat], [1, undefined]);
  assert.match((await decide({ id: "../../etc", status: "keep" })).error, /no such card/);
  assert.match((await ask(id(1), "  ")).error, /message needs/);
  assert.match((await ask("../../etc", "Hi")).error, /no such card/);

  // Asking puts a card aside; undo takes the question back before listen collected it.
  assert.equal((await ask(id(3), " New? ")).cards.length, 2);
  assert.deepEqual(shape(card(id(3))), ["you: Old?", "agent: Old answer.", "ask", "you: New?"]);
  await decide({ id: id(3), status: "undo" });
  assert.deepEqual(shape(card(id(3))), ["you: Old?", "agent: Old answer."]);
  assert.match((await run("listen.ts", [url])).out, /^quiet/);

  // A question reaches listen; the deck waits for its answer even when nothing is left to swipe.
  await decide({ id: id(1), status: "keep" });
  await ask(id(2), "What breaks?");
  assert.match((await run("listen.ts", [url])).out, /^question upload-retry-loop-2: What breaks\?/);
  await decide({ id: id(3), status: "remove" });
  let s = await state();
  assert.deepEqual([s.cards.length, s.waiting.map((w: { id: string }) => w.id)], [0, [id(2)]]);

  // A message on a card already swiped is a question too, and its answer leaves the card decided.
  await ask(id(1), "Why keep it?", false);
  assert.match((await run("listen.ts", [url])).out, /^question upload-retry-loop-1: Why keep it\?/);
  assert.match((await run("answer.ts", [id(1), "Because", "it", "pays."], root)).out, /answered/);
  assert.equal((await run("answer.ts", [id(1), "Again."], root)).code, 1);
  assert.deepEqual(shape(card(id(1))), ["keep", "you: Why keep it?", "agent: Because it pays."]);

  // The answer brings the deck card back; swiping it ends the run, and listen hears done.
  assert.match((await run("answer.ts", [id(2), "Nothing", "breaks."], root)).out, /answered upload-retry-loop-2/);
  s = await state();
  assert.deepEqual([s.cards.map((c: Candidate) => c.id), s.waiting], [[id(2)], []]);
  const listening = run("listen.ts", [url]);
  await decide({ id: id(2), status: "keep" });
  await post("finish", {});
  assert.match((await listening).out, /^done\. removed: upload-retry-loop-3\. kept: upload-retry-loop-1, upload-retry-loop-2\./);
  assert.equal(await exited, 0);
  assert.match((await run("listen.ts", [url])).out, /^gone/);
  assert.deepEqual(lint(root).findings, []);
});

test("serve hands a left swipe's action to listen, and the deck waits for the report", async (t) => {
  const root = repo(2);
  writeFileSync(settingsPath(root), settingsExample);
  const child = spawn(process.execPath, [join(skill, "scripts", "serve.ts"), root], { env: { ...process.env, SWIPE_LEFT_DONE_GRACE_MS: "3000" } });
  t.after(() => child.kill());
  let out = "";
  const exited = new Promise<number | null>((ok) => child.on("exit", ok));
  const url = await new Promise<string>((ok) => child.stdout.on("data", (d) => { out += d; const m = out.match(/http:\/\/\S+\//); if (m) ok(m[0]); }));
  const post = (path: string, body: object) => fetch(`${url}api/${path}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
  const card = (id: string): Candidate => JSON.parse(readFileSync(candidatePath(root, id), "utf8"));
  const shape = (c: Candidate) => (c.chat ?? []).map((m) => m.swipe ?? (m.action ? `action: ${m.action}` : `${m.from}: ${m.text}`));

  assert.deepEqual((await (await fetch(`${url}api/deck`)).json()).actions, ["Fix in worktree", "Find more like it"]);
  assert.match((await post("decide", { id: "upload-retry-loop-1", status: "keep", action: "Fix in worktree" })).error, /an action goes with remove/);
  assert.match((await post("decide", { id: "upload-retry-loop-1", status: "remove", action: "Dance" })).error, /an action goes with remove/);

  // Remove with an action: listen hears the prompt, and the card waits for the report.
  await post("decide", { id: "upload-retry-loop-1", status: "remove", action: "Fix in worktree" });
  assert.deepEqual(shape(card("upload-retry-loop-1")), ["remove", "action: Fix in worktree"]);
  const heard = (await run("listen.ts", [url])).out;
  assert.match(heard, /^action upload-retry-loop-1 \(Fix in worktree\): Leave the current working copy untouched/);

  // A second action from the thread of a removed card; the last card swiped, the deck waits for both reports.
  await post("action", { id: "upload-retry-loop-1", label: "Find more like it" });
  assert.match((await post("action", { id: "upload-retry-loop-1", label: "Dance" })).error, /not an action/);
  assert.match((await run("listen.ts", [url])).out, /^action upload-retry-loop-1 \(Find more like it\)/);
  await post("decide", { id: "upload-retry-loop-2", status: "remove" });
  assert.deepEqual((await (await fetch(`${url}api/deck`)).json()).waiting.map((w: { id: string }) => w.id), ["upload-retry-loop-1"]);
  const listening = run("listen.ts", [url]);
  assert.match((await run("answer.ts", ["upload-retry-loop-1", "Branch", "and", "issue", "done."], root)).out, /answered/);
  await post("finish", {});
  assert.match((await listening).out, /^done\. removed: upload-retry-loop-1, upload-retry-loop-2\. kept: none\./);
  assert.equal(await exited, 0);
});

test("serve takes keep and remove for any card, also while it waits, and undo never erases what the agent saw", async (t) => {
  // Cards 1 and 2 are the deck; card 3 is open beyond it.
  const root = repo(3, (c, i) => { if (i === 2) c.rank = 7; });
  writeFileSync(settingsPath(root), settingsExample);
  const child = spawn(process.execPath, [join(skill, "scripts", "serve.ts"), root], { env: { ...process.env, SWIPE_LEFT_DONE_GRACE_MS: "3000" } });
  t.after(() => child.kill());
  let out = "";
  const exited = new Promise<number | null>((ok) => child.on("exit", ok));
  const url = await new Promise<string>((ok) => child.stdout.on("data", (d) => { out += d; const m = out.match(/http:\/\/\S+\//); if (m) ok(m[0]); }));
  const post = (path: string, body: object) => fetch(`${url}api/${path}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
  const state = () => fetch(`${url}api/deck`).then((r) => r.json());
  const card = (id: string): Candidate => JSON.parse(readFileSync(candidatePath(root, id), "utf8"));
  const shape = (c: Candidate) => (c.chat ?? []).map((m) => m.swipe ?? (m.action ? `action: ${m.action}` : `${m.from}: ${m.text}`));
  const id = (n: number) => `upload-retry-loop-${n}`;
  const ids = (list: { id: string }[]) => list.map((c) => c.id);

  // A card kept while it waits stays decided: the answer still goes in, and the card never returns to the deck.
  await post("message", { id: id(1), text: "Why?", ask: true });
  assert.match((await run("listen.ts", [url])).out, /^question upload-retry-loop-1: Why\?/);
  let s = await post("decide", { id: id(1), status: "keep" });
  assert.deepEqual([card(id(1)).status, card(id(1)).rank, ids(s.cards), ids(s.waiting)], ["keep", undefined, [id(2)], [id(1)]]);

  // Keep, then remove with an action from the thread: listen hears the action.
  await post("decide", { id: id(1), status: "remove", action: "Fix in worktree" });
  assert.deepEqual(shape(card(id(1))), ["ask", "you: Why?", "keep", "remove", "action: Fix in worktree"]);
  assert.match((await run("listen.ts", [url])).out, /^action upload-retry-loop-1 \(Fix in worktree\)/);
  assert.match((await post("decide", { id: id(1), status: "remove" })).error, /already removed/);

  // A card beyond the deck can be decided too.
  assert.equal((await post("decide", { id: id(3), status: "keep" })).error, undefined);

  // Ask, answer, keep, undo, undo: the keep is undone, the ask is refused since the agent answered it, and nothing is stuck.
  await post("message", { id: id(2), text: "What breaks?", ask: true });
  assert.match((await run("listen.ts", [url])).out, /^question upload-retry-loop-2/);
  assert.match((await run("answer.ts", [id(2), "Nothing."], root)).out, /answered/);
  await post("decide", { id: id(2), status: "keep" });
  s = await post("decide", { id: id(2), status: "undo" });
  assert.deepEqual([card(id(2)).status, ids(s.cards)], ["open", [id(2)]]);
  assert.match((await post("decide", { id: id(2), status: "undo" })).error, /changed since/);
  assert.deepEqual(shape(card(id(2))), ["ask", "you: What breaks?", "agent: Nothing."]);
  assert.match((await post("decide", { id: id(2), status: "undo" })).error, /nothing to undo/);
  // Undo of a step whose action the agent already collected is refused too.
  assert.match((await post("decide", { id: id(1), status: "undo" })).error, /already has the action/);
  assert.equal(card(id(1)).status, "remove");

  // With the deck swiped, the run still waits for the report on card 1's action.
  await post("decide", { id: id(2), status: "remove" });
  s = await state();
  assert.deepEqual([s.cards, ids(s.waiting)], [[], [id(1)]]);
  assert.equal((await post("finish", {})).finished, false);
  const listening = run("listen.ts", [url]);
  assert.match((await run("answer.ts", [id(1), "Fixed", "on", "a", "branch."], root)).out, /answered/);
  await post("finish", {});
  assert.match((await listening).out, /^done\. removed: upload-retry-loop-1, upload-retry-loop-2\. kept: upload-retry-loop-3\./);
  assert.equal(await exited, 0);
  assert.deepEqual(lint(root).findings, []);
});

test("an ended deck waits for the human: more goes to listen, and a closed page ends the run", async (t) => {
  const root = repo(1);
  const child = spawn(process.execPath, [join(skill, "scripts", "serve.ts"), root], { env: { ...process.env, SWIPE_LEFT_GONE_MS: "400" } });
  t.after(() => child.kill());
  let out = "";
  const exited = new Promise<number | null>((ok) => child.on("exit", ok));
  const url = await new Promise<string>((ok) => child.stdout.on("data", (d) => { out += d; const m = out.match(/http:\/\/\S+\//); if (m) ok(m[0]); }));
  const post = (path: string, body: object) => fetch(`${url}api/${path}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());

  await post("decide", { id: "upload-retry-loop-1", status: "keep" });
  assert.equal((await post("more", {})).dealing, true);
  assert.match((await run("listen.ts", [url])).out, /^more: the human wants another deck/);
  // While the agent deals, the run does not end, even with the page gone.
  await new Promise((ok) => setTimeout(ok, 900));
  assert.equal(child.exitCode, null);

  // A new card ends the dealing; once the page is gone again, the run ends.
  const extra = { ...structuredClone(example), id: "upload-retry-loop-9", rank: 1 };
  writeFileSync(candidatePath(root, extra.id), JSON.stringify(extra));
  const s = await (await fetch(`${url}api/deck`)).json();
  assert.deepEqual([s.cards.map((c: Candidate) => c.id), s.dealing], [["upload-retry-loop-9"], false]);
  await post("decide", { id: "upload-retry-loop-9", status: "remove" });
  assert.match((await run("listen.ts", [url])).out, /^done\. removed: upload-retry-loop-9\. kept: upload-retry-loop-1\./);
  assert.equal(await exited, 0);
});

test("a page that says bye ends an ended deck's run at once, unless it polls again", async (t) => {
  const root = repo(1);
  const child = spawn(process.execPath, [join(skill, "scripts", "serve.ts"), root], { env: { ...process.env, SWIPE_LEFT_GONE_MS: "600000" } });
  t.after(() => child.kill());
  let out = "";
  const exited = new Promise<number | null>((ok) => child.on("exit", ok));
  const url = await new Promise<string>((ok) => child.stdout.on("data", (d) => { out += d; const m = out.match(/http:\/\/\S+\//); if (m) ok(m[0]); }));
  const poll = () => fetch(`${url}api/deck`).then((r) => r.json());
  const bye = () => fetch(`${url}api/bye`, { method: "POST" });

  // A bye followed by a poll (a reload) keeps the run going.
  await fetch(`${url}api/decide`, { method: "POST", body: JSON.stringify({ id: "upload-retry-loop-1", status: "keep" }) });
  await poll();
  await bye();
  await poll();
  await new Promise((ok) => setTimeout(ok, 3000));
  assert.doesNotMatch(out, /deck done/);

  // A bye with nothing after it ends the run within seconds, long before the poll timeout.
  const listening = run("listen.ts", [url]);
  const since = Date.now();
  await bye();
  assert.match((await listening).out, /^done\. removed: none\. kept: upload-retry-loop-1\./);
  assert.ok(Date.now() - since < 5000);
  assert.equal(await exited, 0);
});

test("serve hands questions left from an earlier run to listen first", async (t) => {
  const root = repo(2, (c, i) => { if (i === 1) c.chat = [you("Still there?")]; });
  const child = spawn(process.execPath, [join(skill, "scripts", "serve.ts"), root]);
  t.after(() => child.kill());
  let out = "";
  const url = await new Promise<string>((ok) => child.stdout.on("data", (d) => { out += d; const m = out.match(/http:\/\/\S+\//); if (m) ok(m[0]); }));
  assert.match((await run("listen.ts", [url])).out, /^question upload-retry-loop-2: Still there\?/);
});
