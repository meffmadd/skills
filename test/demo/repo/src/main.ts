#!/usr/bin/env node
import { parseArgs } from "node:util";
import { loadConfig } from "./config.ts";
import { formatItem } from "./format.ts";
import { parseItem } from "./item.ts";
import { log, setLevel } from "./log.ts";
import { expiringSoon, find } from "./pantry.ts";
import { StorageFactory } from "./storage.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { days: { type: "string", default: "3" }, verbose: { type: "boolean", default: false } },
});
if (values.verbose) setLevel("debug");

const storage = StorageFactory.create("json", loadConfig().pantryFile);
const [command, ...rest] = positionals;

if (command === "add") {
  const [name, quantity, expires] = rest;
  const items = await storage.load();
  items.push(parseItem({ name, quantity: Number(quantity), expires }));
  await storage.save(items);
  log.info(`added ${name}`);
} else if (command === "find") {
  for (const item of await find(storage, rest.join(" "))) console.log(formatItem(item));
} else if (command === "soon") {
  const today = new Date().toISOString().slice(0, 10);
  for (const item of expiringSoon(await storage.load(), today, parseDays(values.days))) console.log(formatItem(item));
} else {
  log.error("usage: pantry add <name> <quantity> <YYYY-MM-DD> | find <text> | soon [--days n] [--verbose]");
  process.exitCode = 2;
}

function parseDays(s: string): number {
  const n = Number(s);
  if (!Number.isInteger(n) || n < 0) throw new Error("--days must be a whole number, 0 or more");
  return n;
}
