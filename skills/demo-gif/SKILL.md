---
name: demo-gif
description: Record a GIF of a web page by scripting it in Chrome. Use when asked for a demo GIF, a screen recording or an animated screenshot of a web UI, e.g. for a README.
---

# Demo GIF

A **storyboard** is a JSON file naming the page to open and what a scripted human does on it. `scripts/gif.ts` plays it in headless Google Chrome, records a video and encodes the GIF. Paths below are relative to this skill's directory; run the script from the project root.

## Steps

1. **Write the storyboard** in the project, next to the GIF or in `docs/` (e.g. `docs/demo.storyboard.json`), so the GIF can be re-recorded after the page changes. Take selectors from the page's source. Done when every scene is a step, each scene has a `wait` long enough to read it, and whatever serves the page is started by `start`.
2. **Run** `node scripts/gif.ts <storyboard.json>`. When it prints `missing: …`, give that line to the human and stop. When it prints storyboard problems, or a failed step with a screenshot, fix the storyboard and run again. Done when it prints the GIF's path, size, frames and duration.
3. **Look at every check frame** (six PNGs evenly spaced through the GIF; the name says the second, and the step log says when each step started). Fix the storyboard and rerun until every check frame shows the intended scene, with no error screen and no trails behind moving elements. Done when that holds for the last run; report the GIF's path and size.

## Storyboard

```json
{
  "url": "http://127.0.0.1:{port}/",
  "start": "npm run dev -- --port {port}",
  "out": "docs/demo.gif",
  "steps": [
    { "waitFor": "#list .item" },
    { "wait": 1200 },
    { "click": "button:has-text('Add')" },
    { "type": "Buy milk", "into": "#new-item" },
    { "key": "Enter" },
    { "drag": "#list .item", "by": [-300, 0] },
    { "wait": 2000 }
  ]
}
```

| Key | Default | Meaning |
| --- | --- | --- |
| `url` | required | The page to record. |
| `start` | none | Shell command started before recording and stopped after; the script waits up to 30 s for `url` to answer. |
| `out` | `demo.gif` | The GIF, relative to the project root. |
| `width` | 520 | GIF width in pixels. |
| `fps` | 10 | GIF frames per second. |
| `quality` | 90 | gifski quality, 1–100. |
| `viewport` | `[900, 900]` | Browser size in CSS pixels; also the video's size. |
| `colorScheme` | `"light"` | `"light"` or `"dark"`. |
| `env` | `{}` | Extra environment for `start` and `run`. |
| `steps` | required | What happens, in order. |

`{port}` in `url`, `start`, `run` and `env` values becomes a free port the script picks; use it for the page's server instead of a fixed port.

Each step is an object with one of these keys, plus its options:

| Step | Does |
| --- | --- |
| `{ "wait": ms }` | Pauses. |
| `{ "click": selector, "ms"?: 450 }` | Glides the cursor to the element's centre in `ms`, then clicks. |
| `{ "hover": selector, "ms"?: 450 }` | Glides the cursor to the element's centre. |
| `{ "drag": selector, "by": [dx, dy], "ms"?: 340 }` | Grabs the element's centre, drags it by `[dx, dy]` in `ms`, releases. |
| `{ "type": text, "into"?: selector, "delay"?: 45 }` | Clicks `into` if given, then types with `delay` ms per character. |
| `{ "key": key }` | Presses a key: `Enter`, `Escape`, `ArrowLeft`, `Control+a`. |
| `{ "waitFor": selector }` | Waits up to 10 s until the element is visible. |
| `{ "run": command }` | Runs a shell command in the project root and waits up to 120 s for it to exit; a non-zero exit fails the run. |

Selectors are Playwright selectors: CSS plus `:has-text('…')`, first match. Leading `waitFor` steps run before the GIF starts, so it opens on a ready page. `KEEP=1` keeps the video and every frame.

## Lessons

- **Quality 90 or more.** Lower leaves trails of moving elements on light backgrounds. Shrink the file with `width` and `fps` instead: 520 px at 10 fps is about 3.5 MB for 25 s.
- **Phone widths:** headless Chrome renders no narrower than about 500 px, so record a wrapper page that embeds the page in a narrow `<iframe>`.
- **The cursor** is drawn by the script, since headless Chrome shows none; `click`, `hover` and `drag` move it, so give the viewer's eye a path between scenes.
- **Deterministic runs:** fixed data, a fresh copy of any files the steps change (made by `start`), `waitFor` for anything of variable duration, and `run` for what another process must do at a set moment, such as playing an agent's side.
