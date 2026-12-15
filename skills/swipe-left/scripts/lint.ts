// Lints a repository's .swipe-left/ and computes its deck.
// Usage: node lint.ts [repo-dir]   (default: the current directory)

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, normalize, resolve } from "node:path";

export const FLAVOURS = ["over-engineered", "over-cautious", "over-robust", "over-tested"];
export const KINDS = ["scope", "concept", "structure", "implementation"];
export const IMPACTS = ["behaviour-preserving", "breaking-change", "capability-removal", "guarantee-reduction"];
export const STATUSES = ["open", "keep", "remove"];
export const REACHES = ["function", "file", "package", "packages"];
export const DECK_SIZE = 5;

const FIELDS = ["id", "title", "flavour", "kind", "impact", "rank", "file", "line", "files", "excerpt", "bio", "change", "saves", "reach", "status", "checked", "chat"];
const OPTIONAL = ["rank", "chat"];
export const SWIPES = ["keep", "remove", "ask"];
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SHA = /^[0-9a-f]{7,40}$/;
const MAX_TITLE = 60;
const MAX_EXCERPT_LINES = 15;
const MAX_BIO_WORDS = 90;
const MAX_CHANGE_WORDS = 40;
export const MAX_QUESTION_CHARS = 500;
const MAX_ANSWER_WORDS = 120;
// Ends the finding on an open candidate whose code moved: the next refresh brings it up to date.
const STALE = "(stale: refresh)";

/** One entry of a candidate's history: a swipe of the human's, or a message of the human's or the agent's. */
export type Message = { from: "you" | "agent"; text?: string; swipe?: string; action?: string; at: string };

/** What the human can have the agent do after a left swipe: a button's label, and the prompt the agent follows. */
export type Action = { label: string; prompt: string };
const MAX_LABEL_CHARS = 40;
const MAX_PROMPT_CHARS = 1000;

export type Candidate = {
  id: string;
  title: string;
  flavour: string;
  kind: string;
  impact: string[];
  rank?: number;
  file: string;
  line: number;
  files: string[];
  excerpt: string;
  bio: string;
  change: string;
  saves: { code: number; tests: number };
  reach: string;
  status: string;
  checked: string;
  chat?: Message[];
};

export const candidatesDir = (root: string) => join(root, ".swipe-left", "candidates");
export const settingsPath = (root: string) => join(root, ".swipe-left", "settings.json");

/** Reads and checks .swipe-left/settings.json; without the file there are no actions. */
export function settings(root: string): { actions: Action[]; findings: string[] } {
  const path = settingsPath(root);
  if (!existsSync(path)) return { actions: [], findings: [] };
  const out: string[] = [];
  const bad = (field: string, msg: string) => out.push(`settings.json: ${field}: ${msg}`);
  let s: unknown;
  try {
    s = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    return { actions: [], findings: [`settings.json: not valid JSON (${(e as Error).message})`] };
  }
  if (typeof s !== "object" || s === null || Array.isArray(s)) return { actions: [], findings: ["settings.json: must be a JSON object"] };
  for (const key of Object.keys(s)) if (key !== "actions") bad(key, "unknown field");
  const actions = (s as { actions?: unknown }).actions ?? [];
  if (!Array.isArray(actions)) bad("actions", "must be a list");
  else {
    const labels = new Set<string>();
    actions.forEach((a: Record<string, unknown>, i: number) => {
      const at = `actions[${i}]`;
      if (typeof a !== "object" || a === null || Array.isArray(a)) return bad(at, "must be an object");
      for (const key of Object.keys(a)) if (!["label", "prompt"].includes(key)) bad(at, `unknown field ${key}`);
      if (!text(a.label) || (a.label as string).length > MAX_LABEL_CHARS) bad(at, `label must be 1 to ${MAX_LABEL_CHARS} characters`);
      else if (labels.has(a.label as string)) bad(at, `label "${a.label}" is used twice`);
      else labels.add(a.label as string);
      if (!text(a.prompt) || (a.prompt as string).length > MAX_PROMPT_CHARS) bad(at, `prompt must be 1 to ${MAX_PROMPT_CHARS} characters`);
    });
  }
  return out.length ? { actions: [], findings: out } : { actions: actions as Action[], findings: [] };
}
export const candidatePath = (root: string, id: string) => join(candidatesDir(root), `${id}.json`);

/** A candidate whose last message or action is the human's: it waits for the agent, and stays out of the deck meanwhile. */
export const waiting = (c: Candidate) => c.chat?.findLast((m) => m.text !== undefined || m.action !== undefined)?.from === "you";

/** The time now, as the chat records it. */
export const now = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");

/** The open candidates ranked 1 to DECK_SIZE that wait for no answer and whose code has not moved, in rank order. */
export function deck(candidates: Candidate[], stale: string[] = []): Candidate[] {
  return candidates
    .filter((c) => c.status === "open" && typeof c.rank === "number" && c.rank <= DECK_SIZE && !waiting(c))
    .filter((c) => !stale.some((f) => f.startsWith(`${c.id}.json:`)))
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const text = (v: unknown) => typeof v === "string" && v.trim() !== "";
const repoPath = (p: unknown) => typeof p === "string" && p !== "" && !isAbsolute(p) && !normalize(p).startsWith("..");

function check(root: string, name: string, c: Record<string, unknown>): string[] {
  const out: string[] = [];
  const bad = (field: string, msg: string) => out.push(`${name}: ${field}: ${msg}`);

  for (const key of Object.keys(c)) if (!FIELDS.includes(key)) bad(key, "unknown field");
  for (const key of FIELDS) if (!OPTIONAL.includes(key) && !(key in c)) bad(key, "missing");
  if (out.length) return out;

  if (typeof c.id !== "string" || !ID.test(c.id)) bad("id", "must be kebab-case");
  else if (`${c.id}.json` !== name) bad("id", `must match the file name (${name})`);
  if (!text(c.title)) bad("title", "must be a non-empty string");
  else if ((c.title as string).length > MAX_TITLE) bad("title", `longer than ${MAX_TITLE} characters`);
  if (!FLAVOURS.includes(c.flavour as string)) bad("flavour", `must be one of ${FLAVOURS.join(", ")}`);
  if (!KINDS.includes(c.kind as string)) bad("kind", `must be one of ${KINDS.join(", ")}`);
  if (!Array.isArray(c.impact) || c.impact.length === 0) bad("impact", "must be a non-empty list");
  else {
    for (const i of c.impact) if (!IMPACTS.includes(i)) bad("impact", `"${i}" is not one of ${IMPACTS.join(", ")}`);
    if (new Set(c.impact).size !== c.impact.length) bad("impact", "has duplicates");
  }
  const saves = c.saves as Record<string, unknown> | undefined;
  const count = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
  if (typeof saves !== "object" || saves === null || Array.isArray(saves) || Object.keys(saves).sort().join() !== "code,tests" || !count(saves.code) || !count(saves.tests))
    bad("saves", "must be { code, tests }, each a count of lines of zero or more");
  if (!REACHES.includes(c.reach as string)) bad("reach", `must be one of ${REACHES.join(", ")}`);
  if ("chat" in c) {
    if (!Array.isArray(c.chat)) bad("chat", "must be a list");
    else {
      let last = "";
      c.chat.forEach((m: Record<string, unknown>, i: number) => {
        const at = `chat[${i}]`;
        if (typeof m !== "object" || m === null || Array.isArray(m)) return bad(at, "must be an object");
        for (const key of Object.keys(m)) if (!["from", "text", "swipe", "action", "at"].includes(key)) bad(at, `unknown field ${key}`);
        if (m.from !== "you" && m.from !== "agent") bad(at, "from must be you or agent");
        if (["text", "swipe", "action"].filter((k) => k in m).length !== 1) bad(at, "needs exactly one of text, swipe or action");
        if ("action" in m && (m.from !== "you" || !text(m.action) || (m.action as string).length > MAX_LABEL_CHARS))
          bad(at, `an action is the human's, with a label of 1 to ${MAX_LABEL_CHARS} characters`);
        if ("swipe" in m && (m.from !== "you" || !SWIPES.includes(m.swipe as string))) bad(at, `a swipe is the human's: ${SWIPES.join(", ")}`);
        if ("text" in m) {
          if (!text(m.text)) bad(at, "text must be a non-empty string");
          else if (m.from === "you" && (m.text as string).length > MAX_QUESTION_CHARS) bad(at, `longer than ${MAX_QUESTION_CHARS} characters`);
          else if (m.from === "agent" && words(m.text as string) > MAX_ANSWER_WORDS) bad(at, `longer than ${MAX_ANSWER_WORDS} words`);
        }
        if (typeof m.at !== "string" || Number.isNaN(Date.parse(m.at))) bad(at, "at must be an ISO time");
        else if (m.at < last) bad(at, "is earlier than the message before it");
        else last = m.at;
      });
    }
  }
  if (!STATUSES.includes(c.status as string)) bad("status", `must be one of ${STATUSES.join(", ")}`);
  if (c.status === "open") {
    if (!Number.isInteger(c.rank) || (c.rank as number) < 1) bad("rank", "an open candidate needs a positive integer rank");
  } else if ("rank" in c) bad("rank", "only open candidates have a rank");
  if (typeof c.checked !== "string" || !SHA.test(c.checked)) bad("checked", "must be a git commit hash");
  if (!repoPath(c.file)) bad("file", "must be a path relative to the repository");
  if (!Number.isInteger(c.line) || (c.line as number) < 1) bad("line", "must be a positive integer");
  if (!Array.isArray(c.files) || c.files.length === 0 || !c.files.every(repoPath)) bad("files", "must be a non-empty list of repository paths");
  else if (!c.files.includes(c.file)) bad("files", "must include file");
  if (!text(c.excerpt)) bad("excerpt", "must be a non-empty string");
  else if ((c.excerpt as string).split("\n").length > MAX_EXCERPT_LINES) bad("excerpt", `longer than ${MAX_EXCERPT_LINES} lines`);
  if (!text(c.bio)) bad("bio", "must be a non-empty string");
  else if (words(c.bio as string) > MAX_BIO_WORDS) bad("bio", `longer than ${MAX_BIO_WORDS} words`);
  if (!text(c.change)) bad("change", "must be a non-empty string");
  else if (words(c.change as string) > MAX_CHANGE_WORDS) bad("change", `longer than ${MAX_CHANGE_WORDS} words`);

  // An open candidate must still describe the code as it is.
  if (c.status === "open" && out.length === 0) {
    for (const f of c.files as string[]) {
      const p = join(root, f);
      if (!existsSync(p) || !statSync(p).isFile()) bad("files", `${f} does not exist ${STALE}`);
    }
    const p = join(root, c.file as string);
    if (existsSync(p) && statSync(p).isFile()) {
      const lines = readFileSync(p, "utf8").split("\n");
      const want = (c.excerpt as string).split("\n");
      const have = lines.slice((c.line as number) - 1, (c.line as number) - 1 + want.length);
      const same = want.length === have.length && want.every((l, i) => l.trimEnd() === have[i].trimEnd());
      if (!same) bad("excerpt", `does not match ${c.file} from line ${c.line} ${STALE}`);
    }
  }
  return out;
}

/**
 * Reads and checks every candidate. The candidates are returned only when there are no findings.
 * A stale candidate, open with its code moved since, is not broken: it is returned, and its finding goes to `stale`.
 */
export function lint(root: string): { candidates: Candidate[]; findings: string[]; stale: string[] } {
  const dir = candidatesDir(root);
  if (!existsSync(dir)) return { candidates: [], findings: [".swipe-left/candidates/ does not exist: run /swipe-left refresh"], stale: [] };

  const findings: string[] = [];
  const stale: string[] = [];
  const candidates: Candidate[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith(".json")) {
      findings.push(`${name}: only <id>.json files belong in .swipe-left/candidates/`);
      continue;
    }
    let c: unknown;
    try {
      c = JSON.parse(readFileSync(join(dir, name), "utf8"));
    } catch (e) {
      findings.push(`${name}: not valid JSON (${(e as Error).message})`);
      continue;
    }
    if (typeof c !== "object" || c === null || Array.isArray(c)) {
      findings.push(`${name}: must be a JSON object`);
      continue;
    }
    const own = check(root, name, c as Record<string, unknown>);
    if (own.every((f) => f.endsWith(STALE))) {
      stale.push(...own);
      candidates.push(c as Candidate);
    } else findings.push(...own);
  }

  const byRank = new Map<number, string>();
  for (const c of candidates) {
    if (c.status !== "open") continue;
    const other = byRank.get(c.rank as number);
    if (other) findings.push(`${c.id}.json: rank: ${c.rank} is also the rank of ${other}`);
    byRank.set(c.rank as number, c.id);
  }
  findings.push(...settings(root).findings);
  return findings.length ? { candidates: [], findings, stale } : { candidates, findings, stale };
}

if (import.meta.main) {
  const root = resolve(process.argv[2] ?? ".");
  const { candidates, findings, stale } = lint(root);
  if (findings.length || stale.length) {
    for (const f of [...findings, ...stale]) console.log(f);
    process.exit(1);
  }
  const count = (s: string) => candidates.filter((c) => c.status === s).length;
  const asked = candidates.filter((c) => c.status === "open" && waiting(c)).length;
  console.log(`ok: ${count("open")} open (deck ${deck(candidates).length}, ${asked} waiting for an answer), ${count("keep")} keep, ${count("remove")} remove`);
}
