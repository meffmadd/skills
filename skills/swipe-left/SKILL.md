---
name: swipe-left
description: Swipe through a deck of the codebase's slop, keeping or removing each piece; any argument rebuilds the deck, focused by it.
disable-model-invocation: true
---

# Swipe left

The repository keeps a ranked list of **candidates** (pieces of slop: over-engineered, over-cautious, over-robust or over-tested code) in `.swipe-left/candidates/`, one `<id>.json` per candidate. The **deck** is the open candidates ranked 1 to 5. The human swipes each card in a browser: left removes, right keeps, up asks a question. A swipe is a record only: it sets the candidate's `status` and goes into its `chat`, and removals wait for a later request. The page's history shows every swiped card and every chat; there the human asks about any card, and keeps or removes it, or changes their mind, also while it waits for your answer. A candidate whose last message is the human's is **waiting**: it stays out of the deck until you answer.

Paths below are relative to this skill's directory. Run the scripts with Node ≥ 23.6 from the repository root.

## Branches

- `/swipe-left`: run [Swipe](#swipe).
- `/swipe-left <focus>`: run [Refresh](#refresh). The text says where to look and what to look for (a directory, the changes since a branch, a flavour); `refresh` alone means the whole repository.

## Swipe

1. Run `node scripts/lint.ts`. When it reports findings, run [Refresh](#refresh) first. An empty deck is fine: the page offers to deal more.
2. Start `node scripts/serve.ts` in the background and open the URL it prints in the human's browser (`open` on macOS, `xdg-open` on Linux).
3. **Listen.** Run `node scripts/listen.ts <url>` in the foreground. It waits up to four minutes for the human, prints one line, and exits:
   - `question <id>: <text>`: read the card and the code it points at, then answer with `node scripts/answer.ts <id> "<answer>"`. The page shows the answer and puts the card back at the end of the deck while the human keeps swiping, unless the human kept or removed it meanwhile; answer it all the same. When the answer shows the card was wrong, also correct the card, or delete it when it no longer holds. Listen again.
   - `action <id> (<label>): <prompt>`: the human removed the card, by a swipe or from its thread, and chose one of the settings' actions. Do what the prompt says for that card, then report the outcome in a sentence or two with `node scripts/answer.ts <id> "<report>"`. When the change moved code under other open cards, they leave the deck: run `node scripts/lint.ts` and re-check each `stale` card as in [Refresh](#refresh) step 2, and it comes back. Listen again.
   - `more`: the human finished the deck and wants another. Run [Refresh](#refresh) with this run's focus; the page shows the new cards by itself. Listen again.
   - `quiet`: listen again.
   - `done ...` or `gone`: the run is over; go to step 4.

   **Done:** listen printed `done` or `gone`, and every question it printed has an answer.
4. Report the removed and kept titles, and point out that the removals stay recorded in `.swipe-left/` for when the human asks to act on them.

## Refresh

1. **Lint.** When `.swipe-left/` does not exist, run `node scripts/init.ts` first. Run `node scripts/lint.ts`. Findings marked `stale` are the cards step 2 re-checks. Fix every other finding by hand.
2. **Re-check.** Bring every candidate up to `HEAD`:
   - **open**: re-read its files. Answer a waiting candidate's question with `scripts/answer.ts`, as in [Swipe](#swipe) step 3. Delete the candidate when the slop is gone or no longer holds. Otherwise update `file`, `line`, `excerpt` and `files` to the code as it is now.
   - **keep**: when `git diff --quiet <checked> -- <files>` reports a change, set it back to `open` and re-check it like an open candidate. Otherwise leave it alone.
   - **remove**: delete the candidate once its slop is gone from the code (the removal was carried out). Otherwise leave it alone.

   Set `checked` to `git rev-parse --short HEAD` on every candidate you re-checked.
   **Done:** every open candidate describes the code at `HEAD`.
3. **Hunt.** Run the `simplification-review` skill's process over the part of the repository the focus names, and write each supported finding as a new open candidate rather than into a report. Skip what an existing candidate already covers, whatever its status. Keep hunting until 10 candidates are open or the review finds nothing more it can back with evidence.
4. **Rank.** Renumber all open candidates `1..n` in the order the review ranks findings: by kind (scope, concept, structure, implementation), then by how much disappears with them. The first five are the deck.
5. **Lint** again until it prints `ok`. Report the deck's five titles.

## Settings

`.swipe-left/settings.json` is the human's: it lists the **actions** a left swipe can trigger, each a button `label` and the `prompt` you follow when it is chosen. When the human asks for a new action or a change to one, edit the file and lint it; the page picks it up on its next refresh. `scripts/init.ts` writes it with two defaults, "Fix in worktree" and "Find more like it" ([`init/settings.json`](init/settings.json)); without the file a left swipe only records the removal. Lint checks the file.

## Candidate

[`examples/candidate.example.json`](examples/candidate.example.json) shows the shape; `scripts/lint.ts` holds every limit and says which one a file breaks.

- `id`: kebab-case, the file's name without `.json`.
- `title`: a name for the card, the way you'd nickname the code to a colleague.
- `flavour`: `over-engineered`, `over-cautious`, `over-robust` or `over-tested`, as in the review.
- `kind`, `impact`: the review's primary kind and impact labels, in kebab-case.
- `rank`: open candidates only.
- `file`, `line`, `excerpt`: the card's photo, up to 15 lines copied verbatim from `file`, starting at `line`. Pick the lines that show the slop at a glance.
- `files`: every file the change would touch, `file` included. A kept candidate comes back when one of them changes.
- `bio`: up to 90 words, plain words: what the code does, why it's more than the code needs, and what goes away with it. Write it like one person explaining it to another over coffee: short sentences, everyday words, no jargon, no identifiers beyond the one or two the reader sees in the photo. Separate paragraphs with a blank line.
- `change`: the smallest change, in one sentence.
- `saves`: the lines the change deletes, net, as `{ "code": n, "tests": n }`. Count them from the files, not by estimate.
- `reach`: how far the change spreads through the code: `function` (one function), `file` (one file), `package` (one package or directory) or `packages` (several). Count the code and its tests; a doc that only mentions it does not widen the reach.
- `status`: `open`, `keep` or `remove`. The server writes `keep` and `remove`.
- `checked`: the commit at which the candidate was last re-checked.
- `chat`: the card's history, written by the server and `scripts/answer.ts`: the human's swipes (`{ "from": "you", "swipe": "keep", "at": … }`), chosen actions (`{ "from": "you", "action": "<label>", "at": … }`) and messages (`{ "from": "you" | "agent", "text": …, "at": … }`). Your answers and reports are up to 120 words, in the same plain voice as `bio`.
