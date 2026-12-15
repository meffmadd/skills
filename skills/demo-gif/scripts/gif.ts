// Records a GIF of a web page from a storyboard: plays its steps in Google Chrome with a drawn cursor,
// records a video and encodes it with ffmpeg and gifski. The storyboard format is in ../SKILL.md.
//
// Usage, from the project root: node gif.ts <storyboard.json>
//
// The first run installs Playwright (pinned below) into $TMPDIR/demo-gif-playwright and reuses it after;
// it drives the installed Chrome, so no browser is downloaded. KEEP=1 keeps the video and all frames.

import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PLAYWRIGHT = "playwright@1.65.1";
const RUN_TIMEOUT = 120_000;
const WAIT_TIMEOUT = 10_000;
const CHECK_FRAMES = 6;

// ---------- the storyboard ----------

export type Step =
  | { wait: number }
  | { click: string; ms?: number }
  | { drag: string; by: [number, number]; ms?: number }
  | { type: string; into?: string; delay?: number }
  | { key: string }
  | { hover: string; ms?: number }
  | { waitFor: string }
  | { run: string };

export interface Storyboard {
  url: string;
  start?: string;
  out: string;
  width: number;
  fps: number;
  quality: number;
  viewport: [number, number];
  colorScheme: "light" | "dark";
  env: Record<string, string>;
  steps: Step[];
}

type Kind = "ms" | "string" | "pair";
// Each step: the kind of its value, its options, and the options it needs.
const STEPS: Record<string, { value: Kind; options: Record<string, Kind>; needs?: string[] }> = {
  wait: { value: "ms", options: {} },
  click: { value: "string", options: { ms: "ms" } },
  drag: { value: "string", options: { by: "pair", ms: "ms" }, needs: ["by"] },
  type: { value: "string", options: { into: "string", delay: "ms" } },
  key: { value: "string", options: {} },
  hover: { value: "string", options: { ms: "ms" } },
  waitFor: { value: "string", options: {} },
  run: { value: "string", options: {} },
};
const KEYS = ["url", "start", "out", "width", "fps", "quality", "viewport", "colorScheme", "env", "steps"];
const DEFAULTS = { out: "demo.gif", width: 520, fps: 10, quality: 90, viewport: [900, 900], colorScheme: "light", env: {} };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isText = (v: unknown) => typeof v === "string" && v.trim() !== "";
const isPair = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n));
const fits: Record<Kind, (v: unknown) => boolean> = {
  ms: (v) => typeof v === "number" && Number.isFinite(v) && v >= 0,
  string: isText,
  pair: isPair,
};
const shape: Record<Kind, string> = { ms: "a number of milliseconds ≥ 0", string: "a non-empty string", pair: "two numbers [x, y]" };

/** Checks a parsed storyboard; returns it with defaults filled in, or every problem with its path. */
export function validate(raw: unknown): { storyboard?: Storyboard; problems: string[] } {
  if (!isObject(raw)) return { problems: ["the storyboard must be a JSON object"] };
  const problems: string[] = [];
  const bad = (path: string, msg: string) => problems.push(`${path}: ${msg}`);
  for (const k of Object.keys(raw)) if (!KEYS.includes(k)) bad(k, `unknown key; keys are ${KEYS.join(", ")}`);

  if (raw.url === undefined) bad("url", "required");
  else if (!isText(raw.url) || !/^(https?|file):\/\/./.test(raw.url as string)) bad("url", "must be an http://, https:// or file:// URL");
  if (raw.start !== undefined && !isText(raw.start)) bad("start", "must be a shell command (a non-empty string)");
  if (raw.out !== undefined && !(isText(raw.out) && (raw.out as string).endsWith(".gif"))) bad("out", "must be a path ending in .gif");
  if (raw.width !== undefined && !isInt(raw.width, 16, 4000)) bad("width", "must be an integer from 16 to 4000");
  if (raw.fps !== undefined && !isInt(raw.fps, 1, 50)) bad("fps", "must be an integer from 1 to 50");
  if (raw.quality !== undefined && !isInt(raw.quality, 1, 100)) bad("quality", "must be an integer from 1 to 100");
  if (raw.viewport !== undefined) {
    const v = raw.viewport as number[];
    if (!(Array.isArray(v) && v.length === 2 && isInt(v[0], 1, 8000) && isInt(v[1], 1, 8000))) bad("viewport", "must be [width, height] in whole CSS pixels");
    else if (v[0] < 500) bad("viewport", "headless Chrome renders no narrower than 500 px; for a phone width, embed the page in a narrow iframe");
  }
  if (raw.colorScheme !== undefined && raw.colorScheme !== "light" && raw.colorScheme !== "dark") bad("colorScheme", 'must be "light" or "dark"');
  if (raw.env !== undefined) {
    if (!isObject(raw.env)) bad("env", "must be an object of strings");
    else for (const [k, v] of Object.entries(raw.env)) if (typeof v !== "string") bad(`env.${k}`, "must be a string");
  }

  if (raw.steps === undefined) bad("steps", "required: a list of steps");
  else if (!Array.isArray(raw.steps)) bad("steps", "must be a list of steps");
  else raw.steps.forEach((step, i) => checkStep(step, `steps[${i}]`, bad));

  if (problems.length) return { problems };
  return { storyboard: { ...DEFAULTS, ...raw } as Storyboard, problems };
}

function checkStep(step: unknown, path: string, bad: (path: string, msg: string) => void) {
  if (!isObject(step)) return bad(path, "must be an object such as { \"click\": \"#button\" }");
  const keys = Object.keys(step);
  const actions = keys.filter((k) => k in STEPS);
  if (actions.length === 0) {
    const unknown = keys.filter((k) => !Object.values(STEPS).some((s) => k in s.options));
    const name = unknown[0] ?? keys[0];
    return bad(path, `${name === undefined ? "empty step" : `unknown step "${name}"`}; steps are ${Object.keys(STEPS).join(", ")}`);
  }
  if (actions.length > 1) return bad(path, `one step per object, found ${actions.map((a) => `"${a}"`).join(" and ")}`);
  const action = actions[0];
  const spec = STEPS[action];
  if (!fits[spec.value](step[action])) bad(`${path}.${action}`, `must be ${shape[spec.value]}`);
  for (const k of keys) {
    if (k === action) continue;
    if (!(k in spec.options)) bad(path, `${action} takes no "${k}"`);
    else if (!fits[spec.options[k]](step[k])) bad(`${path}.${k}`, `must be ${shape[spec.options[k]]}`);
  }
  for (const k of spec.needs ?? []) if (!(k in step)) bad(path, `${action} needs "${k}": ${k === "by" ? "[x, y]" : shape[spec.options[k]]}`);
}

/** Replaces {port} in url, start, run steps and env values. */
export function withPort(s: Storyboard, port: number): Storyboard {
  const sub = (v: string) => v.replaceAll("{port}", String(port));
  return {
    ...s,
    url: sub(s.url),
    start: s.start === undefined ? undefined : sub(s.start),
    env: Object.fromEntries(Object.entries(s.env).map(([k, v]) => [k, sub(v)])),
    steps: s.steps.map((step) => ("run" in step ? { run: sub(step.run) } : step)),
  };
}

// ---------- preflight ----------

function onPath(cmd: string) {
  return (process.env.PATH ?? "").split(delimiter).some((d) => d && ["", ".exe"].some((ext) => existsSync(join(d, cmd + ext))));
}

function hasChrome() {
  const local = process.env.LOCALAPPDATA ?? "";
  return [
    "/Applications/Google Chrome.app",
    join(homedir(), "Applications", "Google Chrome.app"),
    "/opt/google/chrome/chrome",
    join(local, "Google", "Chrome", "Application", "chrome.exe"),
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ].some((p) => p && existsSync(p));
}

/** One line naming what to install, or nothing when all is there. */
function preflight(): string | undefined {
  const [major, minor] = process.versions.node.split(".").map(Number);
  const names: string[] = [];
  const hints: string[] = [];
  if (major < 23 || (major === 23 && minor < 6)) {
    names.push(`Node ≥ 23.6 (have ${process.versions.node})`);
    hints.push("install Node ≥ 23.6");
  }
  if (!hasChrome()) {
    names.push("Google Chrome");
    hints.push("install Chrome from google.com/chrome");
  }
  const tools = ["ffmpeg", "gifski"].filter((t) => !onPath(t));
  if (tools.length) {
    names.push(...tools);
    hints.push(`brew install ${tools.join(" ")}`);
  }
  return names.length ? `missing: ${names.join(", ")} — ${hints.join("; ")}` : undefined;
}

// ---------- recording ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise<number>((done) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => done(port));
    });
  });
}

async function playwright() {
  const dir = join(tmpdir(), "demo-gif-playwright");
  const entry = join(dir, "node_modules", "playwright", "index.mjs");
  if (!existsSync(entry)) {
    console.log(`installing ${PLAYWRIGHT} into ${dir}`);
    mkdirSync(dir, { recursive: true });
    execFileSync("npm", ["install", "--prefix", dir, "--no-audit", "--no-fund", PLAYWRIGHT], {
      stdio: "inherit",
      env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" },
    });
  }
  return (await import(pathToFileURL(entry).href)).chromium;
}

/** Runs a shell command in its own process group, keeping the tail of its output for errors. */
function shell(command: string, env: Record<string, string>) {
  const child = spawn(command, { shell: true, detached: true, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  const keep = (b: Buffer) => { output = (output + b).slice(-2000); };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  return { child, output: () => output.trim() };
}

function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return;
  try { process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ }
}

async function waitForUrl(url: string, server: ReturnType<typeof shell>) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.child.exitCode !== null) throw new Error(`start exited with code ${server.child.exitCode}: ${server.output()}`);
    try {
      await fetch(url);
      return;
    } catch {
      await sleep(200);
    }
  }
  throw new Error(`${url} did not answer within 30 s; start printed: ${server.output()}`);
}

// A drawn cursor, since a headless browser draws none; a ring shows while the button is held.
const CURSOR = `
addEventListener("DOMContentLoaded", () => {
  const box = document.createElement("div");
  box.innerHTML = '<div class="ring"></div><svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2.5l6.6 18 2.5-7.3 7.4-2.6z" fill="#111" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  box.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px)";
  const ring = box.firstChild;
  ring.style.cssText = "position:absolute;left:-14px;top:-14px;width:36px;height:36px;border-radius:50%;background:rgb(17 24 39 / .18);border:2px solid rgb(17 24 39 / .35);opacity:0;transition:opacity .12s";
  document.body.append(box);
  const move = (e) => { box.style.transform = "translate(" + (e.clientX - 4) + "px," + (e.clientY - 3) + "px)"; };
  addEventListener("pointermove", move, true);
  addEventListener("pointerdown", (e) => { move(e); ring.style.opacity = "1"; }, true);
  addEventListener("pointerup", () => { ring.style.opacity = "0"; }, true);
});`;

function describe(step: Step) {
  const [action] = Object.keys(step).filter((k) => k in STEPS);
  const value = String((step as Record<string, unknown>)[action]);
  return `${action} ${value.length > 60 ? `${value.slice(0, 57)}...` : value}`;
}

async function record(sb: Storyboard, work: string, checks: string) {
  const chromium = await playwright();
  const [vw, vh] = sb.viewport;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: vw, height: vh },
      deviceScaleFactor: 1,
      colorScheme: sb.colorScheme,
      recordVideo: { dir: join(work, "video"), size: { width: vw, height: vh } },
    });
    await context.addInitScript(CURSOR);
    const page = await context.newPage();
    const videoStart = Date.now();
    const mouse = page.mouse;
    let at = { x: vw - 120, y: vh - 60 };

    /** Moves the cursor along an eased path, the way a hand does. */
    async function glide(x: number, y: number, ms: number) {
      const from = at;
      const t0 = Date.now();
      for (let t = 0; t < 1; ) {
        t = Math.min(1, (Date.now() - t0) / ms);
        const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        await mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
        await sleep(8);
      }
      at = { x, y };
    }
    async function center(selector: string) {
      const target = page.locator(selector).first();
      await target.waitFor({ state: "visible", timeout: WAIT_TIMEOUT });
      const box = await target.boundingBox();
      if (!box) throw new Error(`${selector} has no box on screen`);
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }
    async function click(selector: string, ms = 450) {
      const c = await center(selector);
      await glide(c.x, c.y, ms);
      await mouse.down();
      await sleep(90);
      await mouse.up();
    }

    async function play(step: Step) {
      if ("wait" in step) await sleep(step.wait);
      else if ("click" in step) await click(step.click, step.ms);
      else if ("hover" in step) {
        const c = await center(step.hover);
        await glide(c.x, c.y, step.ms ?? 450);
      } else if ("drag" in step) {
        const c = await center(step.drag);
        await glide(c.x, c.y, 280);
        await mouse.down();
        await sleep(120);
        await glide(c.x + step.by[0], c.y + step.by[1], step.ms ?? 340);
        await sleep(80);
        await mouse.up();
      } else if ("type" in step) {
        if (step.into) await click(step.into);
        await page.keyboard.type(step.type, { delay: step.delay ?? 45 });
      } else if ("key" in step) await page.keyboard.press(step.key);
      else if ("waitFor" in step) await page.locator(step.waitFor).first().waitFor({ state: "visible", timeout: WAIT_TIMEOUT });
      else if ("run" in step) {
        const run = shell(step.run, sb.env);
        const timer = setTimeout(() => stop(run.child), RUN_TIMEOUT);
        const code = await new Promise<number | null>((done) => run.child.on("exit", (c) => done(c)));
        clearTimeout(timer);
        if (code !== 0) throw new Error(`exited with ${code ?? `no code (killed after ${RUN_TIMEOUT / 1000} s)`}: ${run.output()}`);
      }
    }

    async function runStep(i: number) {
      try {
        await play(sb.steps[i]);
      } catch (e) {
        const shot = join(checks, "failed.png");
        await page.screenshot({ path: shot }).catch(() => {});
        throw new Error(`steps[${i}] ${describe(sb.steps[i])}: ${(e as Error).message.split("\n")[0]}\nscreenshot: ${shot}`);
      }
    }

    await page.goto(sb.url);
    // Leading waitFor steps run before the GIF starts, so it opens on a ready page.
    let first = 0;
    for (; first < sb.steps.length && "waitFor" in sb.steps[first]; first++) {
      console.log(`  setup  steps[${first}] ${describe(sb.steps[first])}`);
      await runStep(first);
    }
    await mouse.move(at.x, at.y);
    await sleep(400);
    const start = Date.now();
    for (let i = first; i < sb.steps.length; i++) {
      console.log(`${((Date.now() - start) / 1000).toFixed(1).padStart(5)} s  steps[${i}] ${describe(sb.steps[i])}`);
      await runStep(i);
    }
    const end = Date.now();
    const video = page.video();
    await context.close();
    return { webm: await video.path(), from: (start - videoStart) / 1000, seconds: (end - start) / 1000 };
  } finally {
    await browser.close();
  }
}

function encode(sb: Storyboard, clip: { webm: string; from: number; seconds: number }, work: string, checks: string) {
  const frames = join(work, "frames");
  mkdirSync(frames);
  execFileSync("ffmpeg", ["-loglevel", "error", "-ss", clip.from.toFixed(2), "-t", clip.seconds.toFixed(2), "-i", clip.webm,
    "-vf", `fps=${sb.fps},scale=${sb.width}:-1:flags=lanczos`, join(frames, "%04d.png")]);
  const pngs = readdirSync(frames).sort().map((f) => join(frames, f));
  const out = resolve(sb.out);
  mkdirSync(dirname(out), { recursive: true });
  execFileSync("gifski", ["--quiet", "--fps", String(sb.fps), "--width", String(sb.width), "--quality", String(sb.quality), "-o", out, ...pngs]);

  console.log("check frames:");
  for (let k = 0; k < CHECK_FRAMES; k++) {
    const i = Math.round((k * (pngs.length - 1)) / (CHECK_FRAMES - 1));
    const to = join(checks, `${String(k + 1)}-at-${(i / sb.fps).toFixed(1)}s.png`);
    copyFileSync(pngs[i], to);
    console.log(`  ${to}`);
  }
  console.log(`${out}: ${(statSync(out).size / 1e6).toFixed(2)} MB, ${pngs.length} frames, ${(pngs.length / sb.fps).toFixed(1)} s`);
}

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.log("usage: node gif.ts <storyboard.json>   (from the project root)");
    process.exit(2);
  }
  const missing = preflight();
  if (missing) {
    console.log(missing);
    process.exit(1);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    console.log(`${file}: ${(e as Error).message}`);
    process.exit(1);
  }
  const { storyboard, problems } = validate(raw);
  if (!storyboard) {
    for (const p of problems) console.log(p);
    process.exit(1);
  }
  const sb = withPort(storyboard, await freePort());

  const work = mkdtempSync(join(tmpdir(), "demo-gif-"));
  const checks = mkdtempSync(join(tmpdir(), "demo-gif-check-"));
  const server = sb.start === undefined ? undefined : shell(sb.start, sb.env);
  const cleanup = () => {
    if (server) stop(server.child);
    if (process.env.KEEP) console.log(`kept ${work}`);
    else rmSync(work, { recursive: true, force: true });
  };
  process.on("SIGINT", () => { cleanup(); process.exit(130); });
  let failed = false;
  try {
    if (server) await waitForUrl(sb.url, server);
    encode(sb, await record(sb, work, checks), work, checks);
  } catch (e) {
    failed = true;
    console.log((e as Error).message);
  } finally {
    cleanup();
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) await main();
