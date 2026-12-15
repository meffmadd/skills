export type Level = "debug" | "info" | "warn" | "error" | "silent";

const order: Level[] = ["debug", "info", "warn", "error", "silent"];
let current: Level = "info";

export function setLevel(level: Level): void {
  current = level;
}

function at(level: Level) {
  return (message: string) => {
    if (order.indexOf(level) >= order.indexOf(current)) console.error(`[${level}] ${message}`);
  };
}

export const log = { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
