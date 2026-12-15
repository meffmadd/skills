// Serves the swipe UI for a repository's deck, records each swipe and message in .swipe-left/,
// and hands questions to the agent through GET /api/listen (see listen.ts).
// Usage: node serve.ts [repo-dir]   (default: the current directory; port from SWIPE_LEFT_PORT, else any free one)
// Exits 0 once nothing is left to swipe or answer and the human is done ("I'm done" on the page,
// or the page gone: closed, as it says on leaving, or silent for GONE_MS), 1 when the lint has findings.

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
// How long the page may be silent (no poll) before it counts as gone: a fallback for a page that never
// said bye. Long, since a browser polls a tab in the background as rarely as once a minute.
const GONE_MS = Number(process.env.SWIPE_LEFT_GONE_MS ?? 600_000);
// After the page says bye, how long it has to poll again (a reload) before it counts as gone.
const BYE_MS = 2000;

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

// This run's undoable steps per card (swipes, thread decisions, asks), oldest first: the file before and
// after the step, and the question or action it handed the agent. Undo takes back the last step on a card.
type Step = { before: string; after: string; event?: Event };
const steps = new Map<string, Step[]>();
// Each card's status before this run first decided it, so `done` lists only what this run changed.
const startStatus = new Map<string, string>();
// Events no listener has collected yet, and the listeners waiting for one.
const events: Event[] = [];
const listeners: { res: ServerResponse; timer: ReturnType<typeof setTimeout> }[] = [];
let finished = false;
let dealing = false; // the human asked for more cards and the agent is dealing them
let lastSeen = 0; // the page's last poll; 0 until the page has been opened
let byeAt = 0; // when the page said bye on leaving; 0 again once it polls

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
 * or when the page, once opened, is gone: it said bye and did not come back, or stopped polling long ago.
 */
function finishIfDone(s: ReturnType<typeof state>, force = false) {
  if (s.cards.length > 0) dealing = false;
  if (finished || s.cards.length > 0 || s.waiting.length > 0) return;
  const gone = byeAt ? Date.now() - byeAt >= BYE_MS : Date.now() - lastSeen >= GONE_MS;
  if (!force && (lastSeen === 0 || dealing || !gone)) return;
  finished = true;
  const changed = s.candidates.filter((c) => startStatus.has(c.id) && startStatus.get(c.id) !== c.status);
  const list = (status: string) => changed.filter((c) => c.status === status).map((c) => c.id);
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

/** Writes a card and returns what it wrote, or puts back what was there and returns the lint's findings when it would break the card. */
function write(id: string, c: Candidate, before: string): { text: string; findings: string[] } {
  const text = `${JSON.stringify(c, null, 2)}\n`;
  writeFileSync(candidatePath(root, id), text);
  const findings = lint(root).findings.filter((f) => f.startsWith(`${id}.json:`));
  if (findings.length) writeFileSync(candidatePath(root, id), before);
  return { text, findings };
}

/** Records an undoable step on a card. */
function record(id: string, step: Step) {
  steps.set(id, [...(steps.get(id) ?? []), step]);
}

/**
 * Takes back the last step on a card. It is refused, and dropped so the step before it can be undone,
 * when the card changed since (an answer, a message, an action or an edit), or when the agent already
 * collected the step's question or action: undo never erases what the agent has seen or written.
 */
function undo(id: string): string | undefined {
  const step = steps.get(id)?.pop();
  if (!step) return "nothing to undo on this card";
  if (readFileSync(candidatePath(root, id), "utf8") !== step.after) return "the card changed since (an answer, a message or an action), so undo can't take it back";
  const queued = step.event ? events.indexOf(step.event) : -1;
  if (step.event && queued < 0) return `the agent already has the ${step.event.type}, so undo can't take it back`;
  if (queued >= 0) events.splice(queued, 1);
  writeFileSync(candidatePath(root, id), step.before);
  console.log(`undo ${id}`);
}

/** Keep or remove (with an optional action) for any card, from the deck or its thread, or undo of the last step on a card. */
async function decide(req: IncomingMessage, res: ServerResponse) {
  const b = await body(req);
  if (!b) return send(res, 400, { error: "body must be JSON" });
  const { id, status } = b;
  if (!["keep", "remove", "undo"].includes(status as string)) return send(res, 400, { error: "status must be keep, remove or undo" });
  const action = b.action === undefined ? undefined : settings(root).actions.find((a) => a.label === b.action);
  if (b.action !== undefined && (status !== "remove" || !action)) return send(res, 400, { error: "an action goes with remove, and must be one of .swipe-left/settings.json" });
  const c = state().candidates.find((x) => x.id === id);
  if (!c || typeof id !== "string") return send(res, 404, { error: "no such card" });

  if (status === "undo") {
    const refused = undo(id);
    if (refused) return send(res, 409, { error: refused });
    return send(res, 200, state());
  }
  if (c.status === status) return send(res, 409, { error: `the card is already ${status === "keep" ? "kept" : "removed"}` });
  const before = readFileSync(candidatePath(root, id), "utf8");
  if (!startStatus.has(id)) startStatus.set(id, c.status);
  c.status = status as string;
  delete c.rank;
  const at = now();
  c.chat = [...(c.chat ?? []), { from: "you", swipe: c.status, at }, ...(action ? [{ from: "you" as const, action: action.label, at }] : [])];
  const { text, findings } = write(id, c, before);
  if (findings.length) return send(res, 500, { error: findings.join("\n") });
  const event: Event | undefined = action && { type: "action", id, title: c.title, label: action.label, prompt: action.prompt };
  record(id, { before, after: text, event });
  console.log(`${c.status} ${id}${action ? `: ${action.label}` : ""}`);
  if (event) emit(event);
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
  const { text: after, findings } = write(id, c, before);
  if (findings.length) return send(res, 500, { error: findings.join("\n") });
  const event: Event = { type: "question", id, title: c.title, question: text };
  if (ask) record(id, { before, after, event });
  console.log(`ask ${id}: ${text}`);
  emit(event);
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
  const { findings } = write(id, c, before);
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
      byeAt = 0;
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
    if (req.method === "POST" && req.url === "/api/bye") {
      byeAt = Date.now();
      setTimeout(check, BYE_MS);
      res.writeHead(204);
      return res.end();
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

function check() {
  try {
    finishIfDone(state());
  } catch {
    // a card mid-write by the agent; the next check sees it whole
  }
}
setInterval(check, Math.min(5000, GONE_MS));

server.listen(Number(process.env.SWIPE_LEFT_PORT ?? 0), "127.0.0.1", () => {
  const { port } = server.address() as { port: number };
  console.log(`swipe-left: http://127.0.0.1:${port}/`);
});
