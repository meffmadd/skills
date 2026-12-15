// Creates .swipe-left/ in a repository: candidates/, a README for whoever finds the folder,
// and settings with the default actions. Files that exist stay as they are.
// Usage: node init.ts [repo-dir]   (default: the current directory)

import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { candidatesDir } from "./lint.ts";

const root = resolve(process.argv[2] ?? ".");
mkdirSync(candidatesDir(root), { recursive: true });
for (const name of ["README.md", "settings.json"]) {
  const to = join(root, ".swipe-left", name);
  if (existsSync(to)) continue;
  copyFileSync(join(import.meta.dirname, "..", "init", name), to);
  console.log(`created .swipe-left/${name}`);
}
