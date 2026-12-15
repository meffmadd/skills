# demo-gif

**Script a web page in Chrome, get a GIF.**

```bash
node skills/demo-gif/scripts/gif.ts docs/demo.storyboard.json
```

A storyboard says which page to open and what a scripted human does on it:

```json
{
  "url": "http://127.0.0.1:{port}/",
  "start": "npm run dev -- --port {port}",
  "out": "docs/demo.gif",
  "steps": [
    { "wait": 1000 },
    { "click": "button:has-text('Add')" },
    { "type": "Buy milk", "into": "#new-item" },
    { "drag": "#list .item", "by": [-300, 0] },
    { "wait": 2000 }
  ]
}
```

The script records it with a drawn cursor and smooth drags, encodes the GIF and saves six frames for a look. The full format is in [SKILL.md](SKILL.md); [test/demo/storyboard.json](../../test/demo/storyboard.json) records the swipe-left demo.

## Installing

```bash
npx skills add meffmadd/skills --skill demo-gif
brew install ffmpeg gifski
```

Requires Node ≥ 23.6 and Google Chrome. The first run fetches Playwright into a temp folder; no browser is downloaded.
