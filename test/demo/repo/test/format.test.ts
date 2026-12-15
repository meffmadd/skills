import assert from "node:assert/strict";
import { test } from "node:test";
import { formatItem } from "../src/format.ts";

test("formats one egg", () => {
  assert.equal(formatItem({ name: "egg", quantity: 1, expires: "2026-01-05" }), "1 × egg (use by 2026-01-05)");
});

test("formats two eggs", () => {
  assert.equal(formatItem({ name: "egg", quantity: 2, expires: "2026-01-05" }), "2 × egg (use by 2026-01-05)");
});

test("formats milk", () => {
  assert.equal(formatItem({ name: "milk", quantity: 1, expires: "2026-01-05" }), "1 × milk (use by 2026-01-05)");
});

test("formats a name with a space", () => {
  assert.equal(formatItem({ name: "oat milk", quantity: 1, expires: "2026-01-05" }), "1 × oat milk (use by 2026-01-05)");
});

test("formats a later date", () => {
  assert.equal(formatItem({ name: "egg", quantity: 1, expires: "2026-12-31" }), "1 × egg (use by 2026-12-31)");
});

test("formats a big quantity", () => {
  assert.equal(formatItem({ name: "egg", quantity: 30, expires: "2026-01-05" }), "30 × egg (use by 2026-01-05)");
});
