import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type Storyboard, validate, withPort } from "../skills/demo-gif/scripts/gif.ts";

const valid = { url: "http://127.0.0.1:{port}/", steps: [{ wait: 500 }, { click: "#go" }, { drag: ".card", by: [-300, 0], ms: 300 }] };
const problems = (raw: unknown) => validate(raw).problems;

test("a valid storyboard passes with defaults filled in", () => {
  const { storyboard, problems } = validate(valid);
  assert.deepEqual(problems, []);
  assert.deepEqual(storyboard, {
    out: "demo.gif", width: 520, fps: 10, quality: 90, viewport: [900, 900], colorScheme: "light", env: {}, ...valid,
  });
});

test("the swipe-left demo storyboard is valid", () => {
  const raw = JSON.parse(readFileSync(join(import.meta.dirname, "demo", "storyboard.json"), "utf8"));
  assert.deepEqual(problems(raw), []);
});

test("every kind of step with every option passes", () => {
  const steps = [
    { wait: 0 }, { click: "a", ms: 200 }, { hover: "a", ms: 200 }, { drag: "a", by: [1, -2], ms: 100 },
    { type: "hi", into: "#t", delay: 30 }, { key: "Enter" }, { waitFor: "#x" }, { run: "true" },
  ];
  assert.deepEqual(problems({ ...valid, steps }), []);
});

test("a missing url and missing steps are named", () => {
  assert.deepEqual(problems({}), ["url: required", "steps: required: a list of steps"]);
});

test("a storyboard that is no object is one problem", () => {
  assert.deepEqual(problems([valid]), ["the storyboard must be a JSON object"]);
});

test("an unknown top-level key is named", () => {
  assert.deepEqual(problems({ ...valid, framerate: 10 }), [
    "framerate: unknown key; keys are url, start, out, width, fps, quality, viewport, colorScheme, env, steps",
  ]);
});

test("an unknown step is named with the steps there are", () => {
  assert.deepEqual(problems({ ...valid, steps: [{ wait: 1 }, { scroll: "#list" }] }), [
    'steps[1]: unknown step "scroll"; steps are wait, click, drag, type, key, hover, waitFor, run',
  ]);
});

test("a drag without by says what it needs", () => {
  assert.deepEqual(problems({ ...valid, steps: [{ drag: ".card" }] }), ['steps[0]: drag needs "by": [x, y]']);
});

test("values of the wrong type are named by path", () => {
  assert.deepEqual(problems({
    url: "localhost:3000",
    width: "520",
    colorScheme: "blue",
    env: { A: 1 },
    steps: [{ wait: "1s" }, { click: "" }, { drag: "a", by: [1] }, { type: "x", delay: -1 }],
  }), [
    "url: must be an http://, https:// or file:// URL",
    "width: must be an integer from 16 to 4000",
    'colorScheme: must be "light" or "dark"',
    "env.A: must be a string",
    "steps[0].wait: must be a number of milliseconds ≥ 0",
    "steps[1].click: must be a non-empty string",
    "steps[2].by: must be two numbers [x, y]",
    "steps[3].delay: must be a number of milliseconds ≥ 0",
  ]);
});

test("an option the step does not take, and two steps in one object, are named", () => {
  assert.deepEqual(problems({ ...valid, steps: [{ click: "a", by: [1, 2] }, { click: "a", hover: "b" }] }), [
    'steps[0]: click takes no "by"',
    'steps[1]: one step per object, found "click" and "hover"',
  ]);
});

test("quality outside 1 to 100 is named", () => {
  assert.deepEqual(problems({ ...valid, quality: 0 }), ["quality: must be an integer from 1 to 100"]);
  assert.deepEqual(problems({ ...valid, quality: 101 }), ["quality: must be an integer from 1 to 100"]);
  assert.deepEqual(problems({ ...valid, quality: 90.5 }), ["quality: must be an integer from 1 to 100"]);
});

test("a viewport narrower than headless Chrome renders points at an iframe", () => {
  assert.deepEqual(problems({ ...valid, viewport: [390, 844] }), [
    "viewport: headless Chrome renders no narrower than 500 px; for a phone width, embed the page in a narrow iframe",
  ]);
});

test("{port} becomes the port in url, start, run steps and env values, and nowhere else", () => {
  const { storyboard } = validate({
    url: "http://127.0.0.1:{port}/",
    start: "serve --port {port}",
    out: "docs/{port}.gif",
    env: { PORT: "{port}", URL: "http://localhost:{port}/{port}" },
    steps: [{ run: "curl localhost:{port}" }, { type: "{port}" }, { click: "#{port}" }],
  });
  assert.deepEqual(withPort(storyboard as Storyboard, 4321), {
    ...storyboard,
    url: "http://127.0.0.1:4321/",
    start: "serve --port 4321",
    env: { PORT: "4321", URL: "http://localhost:4321/4321" },
    steps: [{ run: "curl localhost:4321" }, { type: "{port}" }, { click: "#{port}" }],
  });
});
