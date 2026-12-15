# skills

My personal skills repository.

| Skill | Purpose |
| --- | --- |
| [grill-with-code](skills/grill-with-code/SKILL.md) | Grill a plan or design, showing each option as a code sketch; writes no docs. |
| [simplification-review](skills/simplification-review/SKILL.md) | Rank evidence-backed opportunities to remove superfluous abstractions, mechanisms, and optional features. |
| [swipe-left](skills/swipe-left/SKILL.md) | Swipe through a deck of the codebase's over-engineered, over-cautious, over-robust and over-tested code: keep or remove. |
| [visual-plan](skills/visual-plan/SKILL.md) | Turn a spec or issue into a collapsible file-tree implementation plan with concise pseudocode diffs. |

## Install

With the [skills CLI](https://skills.sh) (works for pi and 100+ other agents):

```bash
npx skills add meffmadd/skills
```

Or pi-native:

```bash
pi install git:github.com/meffmadd/skills
```

## Usage

### grill-with-code

User-invoked only:

```text
/skill:grill-with-code <plan or design to stress-test>
```

The skill runs the `grilling` skill (install it alongside, e.g. from [mattpocock/skills](https://github.com/mattpocock/skills)) and sketches each option as code from your codebase, so you compare code rather than descriptions. Unlike `grill-with-docs` it writes nothing: no ADRs, glossary or notes.

### simplification-review

Ask your agent to use the skill, or invoke it directly in pi:

```text
/skill:simplification-review Review this repo for overengineering.
```

The skill traces workflows, applies a deletion test, and ranks supported simplification options by superfluousness. It distinguishes refactors from interface changes, feature cuts, and guarantee reductions. It reviews only unless you request implementation.

### swipe-left

User-invoked only, and needs Node ≥ 23.6 and the `simplification-review` skill:

```text
/skill:swipe-left refresh   # re-check the list in .swipe-left/, hunt for more, rank, pick the top five
/skill:swipe-left           # open the deck in your browser: ← remove, → keep, ↑ ask, Backspace undo
```

`refresh` keeps a ranked list of candidates in `.swipe-left/candidates/`, one JSON file each, found with `simplification-review`. It drops the ones that no longer match the code and brings a kept one back when its files change. The deck is the top five. Each card shows the code as its photo (tap it to see all of it), how many lines would go, how far the change reaches (one function up to several packages), and a plain-words bio of why it is more than the code needs. A swipe only records `keep` or `remove` in the candidate's file; ask your agent to act on the removals when you want them done. Swiping up asks a question: the agent hears it right away (it waits on the server with `scripts/listen.ts`), answers it while you keep swiping, and the card comes back at the end of the deck with the answer. A history panel, like Tinder's matches and messages, lists every card you swiped and every chat, kept in the card files across runs; you can ask about any card there. A left swipe also offers actions from `.swipe-left/settings.json`: by default "Fix in worktree" and "Find more like it", and whatever you ask your agent to add, such as "Create a GitHub issue". The agent carries the chosen one out and reports back in the card's chat. The first refresh creates `.swipe-left/` with these settings and a README that explains the folder. `scripts/lint.ts` checks the directory, and both commands run it.

### visual-plan

Ask your agent to use the skill, or invoke it directly in pi:

```text
/skill:visual-plan https://github.com/owner/repo/issues/2
/skill:visual-plan <inline implementation request>
```

The skill turns a spec, issue, or prompt into one collapsible Markdown file tree: directories nest by indentation, each file has a five-to-seven-word headline, and a short pseudocode diff sits under an unlabeled disclosure arrow. It writes the plan to the temp directory and offers to open it; viewers that fold `<details>` hide the diffs, others show the whole tree.

## Development

```bash
git clone https://github.com/meffmadd/skills
cd skills
npm test                       # run tests
npx skills add . -a pi -g       # install your working copy globally
```

Edits in the repo do not propagate to installed copies; refresh a local-path install by re-running `npx skills add . -a pi -g` (`npx skills update` cannot refresh local sources).
