import assert from "node:assert/strict";
import { test } from "node:test";
import { expiringSoon, find } from "../src/pantry.ts";
import type { StorageProvider } from "../src/storage.ts";

const items = [
  { name: "Milk", quantity: 1, expires: "2026-03-02" },
  { name: "Oat milk", quantity: 2, expires: "2026-03-09" },
  { name: "Eggs", quantity: 6, expires: "2026-03-04" },
];
const storage: StorageProvider = { load: async () => items, save: async () => {} };

test("find ignores case", async () => {
  assert.deepEqual((await find(storage, "milk")).map((i) => i.name), ["Milk", "Oat milk"]);
});

test("find can match case", async () => {
  const found = await find(storage, "milk", { caseSensitive: true });
  assert.deepEqual(found.map((i) => i.name), ["Oat milk"]);
});

test("expiringSoon lists what expires within the days, soonest first", () => {
  assert.deepEqual(expiringSoon(items, "2026-03-01", 3).map((i) => i.name), ["Milk", "Eggs"]);
});

test("expiringSoon rejects a list that isn't one", () => {
  assert.throws(() => expiringSoon(null as never, "2026-03-01", 3), TypeError);
});

test("expiringSoon rejects negative days", () => {
  assert.throws(() => expiringSoon(items, "2026-03-01", -1), RangeError);
});
