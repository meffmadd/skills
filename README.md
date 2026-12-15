# skills

My personal skills repository.

| Skill | Purpose |
| --- | --- |
| [demo-gif](skills/demo-gif/SKILL.md) | Record a GIF of a web page from a storyboard of clicks, drags and typing, played in Chrome. |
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

### demo-gif

Ask your agent for a demo GIF of a web page; it writes a storyboard and runs:

```bash
node skills/demo-gif/scripts/gif.ts docs/demo.storyboard.json
```

Needs Node ≥ 23.6, Google Chrome, `ffmpeg` and `gifski`. Details in [skills/demo-gif/README.md](skills/demo-gif/README.md).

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

User-invoked only:

```text
/skill:swipe-left only the changes since main   # find slop there, rank it, deal five cards
/skill:swipe-left                               # open the deck in your browser
```

Details in [skills/swipe-left/README.md](skills/swipe-left/README.md).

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
