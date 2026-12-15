# AGENTS.md

An agent skill collection. Human-facing install and usage docs live in `README.md`.

## What ships

Distributable skills live in `skills/<name>/`, each with a `SKILL.md`. Keep each directory to what an installing agent needs, plus at most a `README.md` for humans; tests and dev tooling live outside it, in `test/`.

`skills/demo-gif/` ships one Node script, `scripts/gif.ts`, which installs Playwright outside the repository on first run; its validator's tests are in `test/demo-gif.test.ts`, and `test/demo/storyboard.json` records the swipe-left demo GIF with it. `skills/simplification-review/` is instructions-only. `skills/swipe-left/` ships its scripts as plain Node, its UI as one HTML file and the files `init.ts` copies into a repository in `init/`, with no dependencies or build; its tests are in `test/swipe-left.test.ts`. `skills/visual-plan/` ships its validated example next to `SKILL.md`; the skill points at it.

## Dev loop

- `npm test` runs the suite; TypeScript test files run directly under Node ≥ 23.6. When calling `node --test` yourself, pass a glob (`node --test 'test/*.test.ts'`) — a bare directory argument fails on Node 26.
- Installed copies are snapshots. After edits, refresh your global install from the repo root with `npx skills add . -a pi -g`; `npx skills update` skips local-path sources.
