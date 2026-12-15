import { homedir } from "node:os";
import { join } from "node:path";

export type Config = { pantryFile: string };

const cache = new Map<string, Config>();

export function loadConfig(env = process.env): Config {
  const key = env.PANTRY_FILE ?? "";
  const hit = cache.get(key);
  if (hit) return hit;
  const config = { pantryFile: env.PANTRY_FILE ?? join(homedir(), ".pantry.json") };
  cache.set(key, config);
  return config;
}
