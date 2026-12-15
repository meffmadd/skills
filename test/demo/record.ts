// Records docs/swipe-left-demo.gif: the real swipe page, served by serve.ts on a copy of test/demo/repo,
// swiped by a scripted human in Chrome while this script plays the agent with listen.ts and answer.ts.
//
// Run from the repository root (Node >= 23.6, Google Chrome, ffmpeg and gifski installed):
//
//   node test/demo/record.ts
//
// The first run installs Playwright (pinned below) into $TMPDIR/swipe-left-pw, or into $SWIPE_LEFT_PW;
// it is never added to package.json, and it drives the installed Chrome, so no browser is downloaded.
// It prints when each scene starts; KEEP=1 keeps the temporary copy, video and frames.

import { type ChildProcess, execFile, execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const PLAYWRIGHT = "playwright@1.65.1";
const SIZE = 900; // the viewport and the video, in CSS pixels
const GIF_WIDTH = 800;
const FPS = 12;
const QUALITY = 90; // below this, gifski leaves trails of flung cards on the light background

const repoRoot = resolve(import.meta.dirname, "..", "..");
const scripts = join(repoRoot, "skills", "swipe-left", "scripts");
const out = join(repoRoot, "docs", "swipe-left-demo.gif");
const run = promisify(execFile);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- Playwright, outside the repository ----------
const pwDir = process.env.SWIPE_LEFT_PW ?? join(tmpdir(), "swipe-left-pw");
const pwEntry = join(pwDir, "node_modules", "playwright", "index.mjs");
if (!existsSync(pwEntry)) {
  console.log(`installing ${PLAYWRIGHT} into ${pwDir}`);
  mkdirSync(pwDir, { recursive: true });
  execFileSync("npm", ["install", "--prefix", pwDir, "--no-audit", "--no-fund", PLAYWRIGHT], {
    stdio: "inherit",
    env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" },
  });
}
const { chromium } = await import(pathToFileURL(pwEntry).href);

// ---------- a fresh copy of the fixture, and the server on it ----------
const work = mkdtempSync(join(tmpdir(), "swipe-left-demo-"));
const repo = join(work, "repo");
cpSync(join(import.meta.dirname, "repo"), repo, { recursive: true });

const port = await new Promise<number>((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address() as { port: number };
    s.close(() => done(port));
  });
});
const server: ChildProcess = spawn(process.execPath, [join(scripts, "serve.ts"), repo], {
  env: { ...process.env, SWIPE_LEFT_PORT: String(port) },
  stdio: ["ignore", "pipe", "inherit"],
});
const url = await new Promise<string>((done, fail) => {
  let seen = "";
  server.stdout?.on("data", (b: Buffer) => {
    seen += b;
    const m = seen.match(/http:\/\/\S+/);
    if (m) done(m[0]);
  });
  server.on("exit", (code) => fail(new Error(`serve.ts exited (${code}): ${seen}`)));
});

/** The agent's side: listen once, check what it heard, and optionally answer it. */
async function agent(expect: RegExp, answer?: { id: string; text: string }) {
  const { stdout } = await run(process.execPath, [join(scripts, "listen.ts"), url], { cwd: repo });
  if (!expect.test(stdout)) throw new Error(`listen printed ${stdout}`);
  if (answer) await run(process.execPath, [join(scripts, "answer.ts"), answer.id, answer.text], { cwd: repo });
}

// ---------- the human's side ----------
// A drawn cursor, since a headless browser records none; a ring shows while the button is held.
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

const browser = await chromium.launch({ channel: "chrome", headless: true });
let failed = false;
try {
  const context = await browser.newContext({
    viewport: { width: SIZE, height: SIZE },
    deviceScaleFactor: 1,
    colorScheme: "light",
    recordVideo: { dir: join(work, "video"), size: { width: SIZE, height: SIZE } },
  });
  await context.addInitScript(CURSOR);
  const page = await context.newPage();
  const videoStart = Date.now();
  const mouse = page.mouse;
  let at = { x: SIZE - 120, y: SIZE - 60 };

  /** Moves the cursor along an eased path, the way a hand does. */
  async function glide(x: number, y: number, ms = 450) {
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
  async function click(selector: string, ms = 450) {
    const box = await page.locator(selector).first().boundingBox();
    if (!box) throw new Error(`nothing to click at ${selector}`);
    await glide(box.x + box.width / 2, box.y + box.height / 2, ms);
    await mouse.down();
    await sleep(90);
    await mouse.up();
  }
  /** Grabs the top card and drags it by (dx, dy), then lets go. */
  async function swipe(dx: number, dy: number, ms = 340, from = { x: SIZE / 2, y: 560 }) {
    await glide(from.x, from.y, 280);
    await mouse.down();
    await sleep(120);
    await glide(from.x + dx, from.y + dy, ms);
    await sleep(80);
    await mouse.up();
  }

  await page.goto(url);
  await page.locator("#stack .card:not(.behind)").waitFor();
  await page.waitForFunction(() => document.querySelector("#stack .hljs span") !== null); // highlighted
  await mouse.move(at.x, at.y);
  await sleep(400);
  const start = Date.now();
  const step = (name: string) => console.log(`${((Date.now() - start) / 1000).toFixed(1).padStart(5)} s  ${name}`);

  // 1. The first card.
  step("1");
  await sleep(1500);

  // 2. The code photo, big.
  step("2");
  await click("#stack .card:not(.behind) .photo", 450);
  await page.locator("#lightbox:not([hidden])").waitFor();
  await sleep(1300);
  await click("#lb-close", 350);
  await sleep(300);

  // 3. Keep the first card.
  step("3");
  await swipe(320, 30);
  await sleep(600);

  // 4. Ask about the second card.
  step("4");
  await swipe(20, -260, 380);
  await page.locator("#thread:not([hidden])").waitFor();
  await sleep(350);
  await page.keyboard.type("What breaks if this goes?", { delay: 45 });
  await sleep(300);
  await page.keyboard.press("Enter");
  await sleep(800);
  await click("#close-history", 400);
  await sleep(350);

  // 5. Remove the third and hand it to the agent, who is answering the question meanwhile.
  step("5");
  const answered = agent(/^question storage-factory: What breaks if this goes\?/, {
    id: "storage-factory",
    text: "Nothing: main.ts is its only caller and always asks for \"json\", and no test touches the factory. It would build the JsonFileStorage itself, with the same path.",
  });
  await swipe(-320, 30);
  await page.locator("#sheet:not([hidden])").waitFor();
  await sleep(600);
  await click("#sheet-actions button:has-text('Fix in worktree')", 450);
  await answered;

  // 6. The answer is back; the agent reports on the action.
  step("6");
  await page.locator("#wait.back").waitFor({ timeout: 5000 });
  await sleep(500);
  await agent(/^action file-read-retry \(Fix in worktree\)/, {
    id: "file-read-retry",
    text: "Done on branch swipe-left/file-read-retry: load reads the file once and readWithRetry is gone, 11 lines lighter. npm test passes.",
  });

  // 7. Read the answer in the history.
  step("7");
  await click("#history-btn", 450);
  await page.waitForFunction(() => /Done on branch/.test(document.querySelector("#rows")?.textContent ?? ""), null, { timeout: 5000 });
  await sleep(1100);
  await click("#rows .row:has-text('Factory of one')", 400);
  await sleep(2300);
  await click("#close-history", 400);
  await sleep(350);

  // 8. The rest of the deck with the buttons, and the card that came back.
  step("8");
  await click("#remove", 450);
  await page.locator("#sheet:not([hidden])").waitFor();
  await sleep(300);
  await click("#sheet-skip", 300);
  await sleep(450);
  await click("#keep", 400);
  await sleep(550);
  await click("#remove", 400);
  await page.locator("#sheet:not([hidden])").waitFor();
  await sleep(300);
  await click("#sheet-skip", 300);
  await page.locator(".done h2:has-text(\"That's the deck\")").waitFor();
  const more = await page.locator(".end-buttons .primary").boundingBox();
  if (more) await glide(more.x + more.width * 0.75, more.y + more.height + 14, 450);
  step("end screen");
  await sleep(2000);
  const end = Date.now();

  const video = page.video();
  await context.close();
  const webm = await video.path();

  // ---------- video to GIF ----------
  const frames = join(work, "frames");
  mkdirSync(frames);
  const s = (start - videoStart) / 1000;
  execFileSync("ffmpeg", ["-loglevel", "error", "-ss", s.toFixed(2), "-t", ((end - start) / 1000).toFixed(2), "-i", webm,
    "-vf", `fps=${FPS},scale=${GIF_WIDTH}:-1:flags=lanczos`, join(frames, "%04d.png")]);
  const pngs = readdirSync(frames).sort().map((f) => join(frames, f));
  mkdirSync(join(repoRoot, "docs"), { recursive: true });
  execFileSync("gifski", ["--quiet", "--fps", String(FPS), "--width", String(GIF_WIDTH), "--quality", String(QUALITY), "-o", out, ...pngs]);
  console.log(`${out}: ${pngs.length} frames, ${(pngs.length / FPS).toFixed(1)} s, ${(statSync(out).size / 1e6).toFixed(2)} MB`);
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  server.kill();
  if (process.env.KEEP) console.error(`kept ${work}`);
  else rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
