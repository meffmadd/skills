import type { Item } from "./item.ts";
import type { StorageProvider } from "./storage.ts";

export type FindOptions = { caseSensitive?: boolean };

export async function find(storage: StorageProvider, query: string, options: FindOptions = {}): Promise<Item[]> {
  const items = await storage.load();
  const needle = options.caseSensitive ? query : query.toLowerCase();
  return items.filter((item) => {
    const name = options.caseSensitive ? item.name : item.name.toLowerCase();
    return name.includes(needle);
  });
}

export function expiringSoon(items: Item[], today: string, days: number): Item[] {
  if (!Array.isArray(items)) throw new TypeError("items must be an array");
  if (items.length === 0) return [];
  if (!Number.isFinite(days) || days < 0) throw new RangeError("days must be 0 or more");
  const limit = addDays(today, days);
  return items
    .filter((item) => item !== null && item !== undefined)
    .filter((item) => typeof item.expires === "string")
    .filter((item) => item.expires <= limit)
    .sort((a, b) => a.expires.localeCompare(b.expires));
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
