export type Item = {
  name: string;
  quantity: number;
  expires: string; // YYYY-MM-DD
};

export function parseItem(raw: unknown): Item {
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== "string" || r.name.trim() === "") throw new Error("an item needs a name");
  if (!Number.isInteger(r.quantity) || (r.quantity as number) < 1) throw new Error("quantity must be 1 or more");
  if (typeof r.expires !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.expires)) throw new Error("expires must be YYYY-MM-DD");
  return { name: r.name.trim(), quantity: r.quantity as number, expires: r.expires };
}
