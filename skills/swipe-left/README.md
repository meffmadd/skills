# 🔥 swipe-left

**Swipe left on your agent's sloppy code.**

```text
/swipe-left only the changes since main   # find slop there, rank it, deal five cards
/swipe-left                               # open the deck in your browser
```

![swipe-left demo](../../docs/swipe-left-demo.gif)

swipe-left is an agent skill. It hunts four flavours of slop with the `simplification-review` skill:

- **Over-engineered:** abstractions and helpers nobody needs.
- **Over-cautious:** checks for cases that can't happen.
- **Over-robust:** retries and fallbacks for failures that don't occur.
- **Over-tested:** tests that repeat each other or pin details.

Each finding becomes a card showing the code, why it's there, and how many lines you'd save. Swiping only records your decision and changes can only happen using the actions you define.

## Installing

```bash
npx skills add meffmadd/skills --skill swipe-left simplification-review
```

## Features

- **Swipe:** ← remove, → keep, with keys and undo. When the five are done, deal more.
- **History:** every swipe and chat per card, in a drawer, kept across runs.
- **Live connection to your agent:** the agent waits on the page while you swipe.
  - **Ask:** swipe up and type a question; the agent answers right away, and the card comes back with the answer.
  - **Actions:** a left swipe can hand the card to the agent: *Fix in worktree*, *Find more like it*, or any action you ask it to add.

## Built simple

- **Any agent with a shell:** Claude Code, Pi or any other.
- **A single HTML file** and a few Node scripts: no dependencies, no build. Requires Node ≥ 23.6.
- **Plain JSON** in `.swipe-left/`, linted and readable in diffs.
