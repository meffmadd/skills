import { readFile, writeFile } from "node:fs/promises";
import { type Item, parseItem } from "./item.ts";
import { log } from "./log.ts";

export interface StorageProvider {
  load(): Promise<Item[]>;
  save(items: Item[]): Promise<void>;
}

export class JsonFileStorage implements StorageProvider {
  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  async load(): Promise<Item[]> {
    log.debug(`loading ${this.path}`);
    const text = await readWithRetry(this.path);
    return (JSON.parse(text) as unknown[]).map(parseItem);
  }

  async save(items: Item[]): Promise<void> {
    await writeFile(this.path, `${JSON.stringify(items, null, 2)}\n`);
  }
}

export type StorageKind = "json";

export class StorageFactory {
  private static readonly makers: Record<StorageKind, (path: string) => StorageProvider> = {
    json: (path) => new JsonFileStorage(path),
  };

  static create(kind: StorageKind, path: string): StorageProvider {
    const make = StorageFactory.makers[kind];
    if (!make) throw new Error(`unknown storage kind: ${kind}`);
    return make(path);
  }
}

async function readWithRetry(path: string, attempts = 3): Promise<string> {
  for (let i = 1; ; i++) {
    try {
      return await readFile(path, "utf8");
    } catch (err) {
      if (i >= attempts) throw err;
      await new Promise((r) => setTimeout(r, 100 * 2 ** i));
    }
  }
}
