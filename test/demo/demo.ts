// Both sides of the swipe-left demo that storyboard.json records with the demo-gif skill:
//
//   node test/demo/demo.ts serve <port>
//       copies test/demo/repo into $TMPDIR/swipe-left-demo-<port> and runs serve.ts on that copy,
//       so swipes never touch test/demo/repo; the copy goes when the server is stopped
//   node test/demo/demo.ts agent <port> <expected start of what listen.ts prints> [<id> <answer>]
//       plays the agent once: listens, checks what it heard, and answers it
//
// Record the GIF from the repository root: node skills/demo-gif/scripts/gif.ts test/demo/storyboard.json

import { execFileSync, spawn } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const scripts = join(import.meta.dirname, "..", "..", "skills", "swipe-left", "scripts");
const [mode, port, ...rest] = process.argv.slice(2);
if (!port || !/^\d+$/.test(port)) {
  console.log("usage: node demo.ts serve <port> | node demo.ts agent <port> <expected> [<id> <answer>]");
  process.exit(2);
}
const repo = join(tmpdir(), `swipe-left-demo-${port}`);

if (mode === "serve") {
  rmSync(repo, { recursive: true, force: true });
  cpSync(join(import.meta.dirname, "repo"), repo, { recursive: true });
  const server = spawn(process.execPath, [join(scripts, "serve.ts"), repo], {
    env: { ...process.env, SWIPE_LEFT_PORT: port },
    stdio: "inherit",
  });
  const quit = (code: number) => {
    server.kill();
    rmSync(repo, { recursive: true, force: true });
    process.exit(code);
  };
  process.on("SIGTERM", () => quit(0));
  process.on("SIGINT", () => quit(0));
  server.on("exit", (code) => quit(code ?? 1));
} else if (mode === "agent") {
  const [expected, id, answer] = rest;
  const heard = execFileSync(process.execPath, [join(scripts, "listen.ts"), `http://127.0.0.1:${port}/`], { cwd: repo, encoding: "utf8" });
  if (!heard.startsWith(expected ?? "")) {
    console.log(`expected "${expected}", listen printed: ${heard}`);
    process.exit(1);
  }
  if (id && answer) execFileSync(process.execPath, [join(scripts, "answer.ts"), id, answer], { cwd: repo, stdio: "inherit" });
} else {
  console.log(`unknown mode ${mode}: serve or agent`);
  process.exit(2);
}
