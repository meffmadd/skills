import type { Item } from "./item.ts";

export function formatItem(item: Item): string {
  return `${item.quantity} × ${item.name} (use by ${item.expires})`;
}
