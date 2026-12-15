// Serves the swipe UI for a repository's deck, records each swipe and message in .swipe-left/,
// and hands questions to the agent through GET /api/listen (see listen.ts).
// Usage: node serve.ts [repo-dir]   (default: the current directory; port from SWIPE_LEFT_PORT, else any free one)
// Exits 0 once nothing is left to swipe or answer and the human is done ("I'm done" on the page,
// or the page closed for a while), 1 when the lint has findings.

import { readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { basename, join, resolve } from "node:path";
import { type Candidate, candidatePath, deck, lint, MAX_QUESTION_CHARS, now, settings, waiting } from "./lint.ts";

const root = resolve(process.argv[2] ?? ".");
const page = readFileSync(join(import.meta.dirname, "..", "ui", "index.html"));
// A listen request that hears nothing gets "quiet" after this long; below fetch's 5-minute header timeout.
const LISTEN_MS = Number(process.env.SWIPE_LEFT_LISTEN_MS ?? 240_000);
// After the deck is done, how long the server waits for a listener to collect "done".
const DONE_GRACE_MS = Number(process.env.SWIPE_LEFT_DONE_GRACE_MS ?? 30_000);
// How long the page may be gone (no poll) before an ended deck counts as done.
const GONE_MS = Number(process.env.SWIPE_LEFT_GONE_MS ?? 30_000);

const start = lint(root);
if (start.findings.length) {
  for (const f of start.findings) console.log(f);
  console.log("lint failed: run /swipe-left refresh");
  process.exit(1);
}

type Event =
  | { type: "question"; id: string; title: string; question: string }
  | { type: "action"; id: string; title: string; label: string; prompt: string }
  | { type: "more" }
  | { type: "done"; removed: string[]; kept: string[] }
  | { type: "quiet" };

// Each card swiped in this run: what was chosen, and the file as it was before, for undo.
const decided = new Map<string, { status: string; before: string }>();
// Events no listener has collected yet, and the listeners waiting for one.
const events: Event[] = [];
const listeners: { res: ServerResponse; timer: ReturnType<typeof setTimeout> }[] = [];
let finished = false;
let dealing = false; // the human asked for more cards and the agent is dealing them
let lastSeen = 0; // the page's last poll; 0 until the page has been opened

// Questions and actions left from an earlier run go to the agent first.
for (const c of start.candidates.filter(waiting)) {
  const last = c.chat?.findLast((m) => m.text !== undefined || m.action !== undefined);
  if (last?.text !== undefined) events.push({ type: "question", id: c.id, title: c.title, question: last.text });
  const action = settings(root).actions.find((a) => a.label === last?.action);
  if (action) events.push({ type: "action", id: c.id, title: c.title, label: action.label, prompt: action.prompt });
}

function state() {
  const { candidates, findings } = lint(root);
  if (findings.length) throw new Error(findings.join("\n"));
  return {
    repo: basename(root),
    cards: deck(candidates),
    waiting: candidates.filter(waiting).map((c) => ({ id: c.id, title: c.title })),
    candidates,
    actions: settings(root).actions.map((a) => a.label),
  };
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function deliver(res: ServerResponse, event: Event) {
  send(res, 200, event);
  if (event.type === "done") setTimeout(() => process.exit(0), 300);
}

function emit(event: Event) {
  const listener = listeners.shift();
  if (!listener) return void events.push(event);
  clearTimeout(listener.timer);
  deliver(listener.res, event);
}

function listen(res: ServerResponse) {
  const event = events.shift();
  if (event) return deliver(res, event);
  const listener = { res, timer: setTimeout(() => drop(listener, { type: "quiet" }), LISTEN_MS) };
  listeners.push(listener);
  res.on("close", () => drop(listener));
}

function drop(listener: (typeof listeners)[number], event?: Event) {
  const i = listeners.indexOf(listener);
  if (i < 0) return;
  listeners.splice(i, 1);
  clearTimeout(listener.timer);
  if (event) send(listener.res, 200, event);
}

/**
 * Ends the run once nothing is left to swipe or answer, when the human says so (`force`),
 * or when the page, once opened, has been gone for a while.
 */
function finishIfDone(s: ReturnType<typeof state>, force = false) {
  if (s.cards.length > 0) dealing = false;
  if (finished || s.cards.length > 0 || s.waiting.length > 0) return;
  if (!force && (lastSeen === 0 || dealing || Date.now() - lastSeen < GONE_MS)) return;
  finished = true;
  const list = (status: string) => [...decided].filter(([, v]) => v.status === status).map(([k]) => k);
  const removed = list("remove");
  const kept = list("keep");
  console.log(`deck done. removed: ${removed.join(", ") || "none"}. kept: ${kept.join(", ") || "none"}.`);
  emit({ type: "done", removed, kept });
  setTimeout(() => process.exit(0), DONE_GRACE_MS);
}

async function body(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const b = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return typeof b === "object" && b !== null ? b : undefined;
  } catch {
    return undefined;
  }
}

/** Writes a card, or puts back what was there and returns the lint's findings when it would break the card. */
function write(id: string, c: Candidate, before: string): string[] {
  writeFileSync(candidatePath(root, id), `${JSON.stringify(c, null, 2)}\n`);
  const own = lint(root).findings.filter((f) => f.startsWith(`${id}.json:`));
  if (own.length) writeFileSync(candidatePath(root, id), before);
  return own;
}

/** A swipe on a card of the deck (keep, or remove with an optional action), or undo of the last swipe or ask on a card. */
async function decide(req: IncomingMessage, res: ServerResponse) {
  const b = await body(req);
  if (!b) return send(res, 400, { error: "body must be JSON" });
  const { id, status } = b;
  if (!["keep", "remove", "undo"].includes(status as string)) return send(res, 400, { error: "status must be keep, remove or undo" });
  const action = b.action === undefined ? undefined : settings(root).actions.find((a) => a.label === b.action);
  if (b.action !== undefined && (status !== "remove" || !action)) return send(res, 400, { error: "an action goes with remove, and must be one of .swipe-left/settings.json" });
  const undo = status === "undo";
  if (typeof id !== "string" || !(undo ? decided.has(id) : state().cards.some((c) => c.id === id)))
    return send(res, 404, { error: "not a card of this deck" });

  if (undo) {
    writeFileSync(candidatePath(root, id), (decided.get(id) as { before: string }).before);
    decided.delete(id);
    // A question not yet collected is withdrawn with the undo.
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i];
      if ((e.type === "question" || e.type === "action") && e.id === id) events.splice(i, 1);
    }
    console.log(`undo ${id}`);
  } else {
    const before = readFileSync(candidatePath(root, id), "utf8");
    const c = JSON.parse(before) as Candidate;
    c.status = status as string;
    delete c.rank;
    const at = now();
    c.chat = [...(c.chat ?? []), { from: "you", swipe: c.status, at }, ...(action ? [{ from: "you" as const, action: action.label, at }] : [])];
    const findings = write(id, c, before);
    if (findings.length) return send(res, 500, { error: findings.join("\n") });
    decided.set(id, { status: c.status, before });
    console.log(`${c.status} ${id}${action ? `: ${action.label}` : ""}`);
    if (action) emit({ type: "action", id, title: c.title, label: action.label, prompt: action.prompt });
  }
  send(res, 200, state());
}

/** A message of the human's on any card; `ask` marks it as the swipe up on a card of the deck. */
async function message(req: IncomingMessage, res: ServerResponse) {
  const b = await body(req);
  if (!b) return send(res, 400, { error: "body must be JSON" });
  const { id, ask } = b;
  const text = typeof b.text === "string" ? b.text.trim() : "";
  const s = state();
  const c = s.candidates.find((x) => x.id === id);
  if (!c || typeof id !== "string") return send(res, 404, { error: "no such card" });
  if (text === "" || text.length > MAX_QUESTION_CHARS) return send(res, 400, { error: `a message needs 1 to ${MAX_QUESTION_CHARS} characters` });

  const before = readFileSync(candidatePath(root, id), "utf8");
  const at = now();
  c.chat = [...(c.chat ?? []), ...(ask ? [{ from: "you" as const, swipe: "ask", at }] : []), { from: "you" as const, text, at }];
  const findings = write(id, c, before);
  if (findings.length) return send(res, 500, { error: findings.join("\n") });
  if (ask) decided.set(id, { status: "ask", before });
  console.log(`ask ${id}: ${text}`);
  emit({ type: "question", id, title: c.title, question: text });
  send(res, 200, state());
}

/** One of the settings' actions, chosen for a card: the agent carries it out and reports in the chat. */
async function act(req: IncomingMessage, res: ServerResponse) {
  const b = await body(req);
  if (!b) return send(res, 400, { error: "body must be JSON" });
  const { id, label } = b;
  const s = state();
  const c = s.candidates.find((x) => x.id === id);
  if (!c || typeof id !== "string") return send(res, 404, { error: "no such card" });
  const action = settings(root).actions.find((a) => a.label === label);
  if (!action) return send(res, 400, { error: "not an action of .swipe-left/settings.json" });

  const before = readFileSync(candidatePath(root, id), "utf8");
  c.chat = [...(c.chat ?? []), { from: "you" as const, action: action.label, at: now() }];
  const findings = write(id, c, before);
  if (findings.length) return send(res, 500, { error: findings.join("\n") });
  console.log(`action ${id}: ${action.label}`);
  emit({ type: "action", id, title: c.title, label: action.label, prompt: action.prompt });
  send(res, 200, state());
}

const server = createServer((req, res) => {
  try {
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(page);
    }
    if (req.method === "GET" && req.url === "/api/deck") {
      lastSeen = Date.now();
      const s = state();
      if (s.cards.length > 0) dealing = false;
      return send(res, 200, { ...s, dealing });
    }
    if (req.method === "POST" && req.url === "/api/more") {
      dealing = true;
      console.log("more: the human wants another deck");
      emit({ type: "more" });
      return send(res, 200, { ...state(), dealing });
    }
    if (req.method === "POST" && req.url === "/api/finish") {
      finishIfDone(state(), true);
      return send(res, 200, { finished });
    }
    if (req.method === "GET" && req.url === "/api/listen") return listen(res);
    const fail = (e: unknown) => send(res, 500, { error: String(e) });
    if (req.method === "POST" && req.url === "/api/decide") return void decide(req, res).catch(fail);
    if (req.method === "POST" && req.url === "/api/message") return void message(req, res).catch(fail);
    if (req.method === "POST" && req.url === "/api/action") return void act(req, res).catch(fail);
    send(res, 404, { error: "not found" });
  } catch (e) {
    send(res, 500, { error: String(e) });
  }
});

setInterval(() => {
  try {
    finishIfDone(state());
  } catch {
    // a card mid-write by the agent; the next check sees it whole
  }
}, Math.min(5000, GONE_MS));

server.listen(Number(process.env.SWIPE_LEFT_PORT ?? 0), "127.0.0.1", () => {
  const { port } = server.address() as { port: number };
  console.log(`swipe-left: http://127.0.0.1:${port}/`);
});
