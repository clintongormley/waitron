import { readFile } from "node:fs/promises";
import { writeFileDurable } from "../upgrades/transaction.mjs";

export const SYSTEM_PATHS = {
  boot: "/boot",
  cmdline: "/proc/cmdline",
  root: "/",
  state: "/opt/waitron.system-update.json",
  lock: "/opt/waitron.upgrade.lock",
  upgrades: "/opt/waitron.upgrades",
  systemDate: "/etc/waitron-system",
  /** The day to update to: whoever starts the service writes it first. */
  request: "/run/waitron-system-date",
};

/** Whether `value` is a real day, written YYYY-MM-DD. */
export function isDay(value) {
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(`${value}T`);
}

/** The recorded update, or null when none is recorded or the file is damaged. */
export async function readState({ state }) {
  try {
    const value = JSON.parse(await readFile(state, "utf8"));
    return value?.schema === 1 ? value : null;
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return null;
    throw error;
  }
}

export const writeState = ({ state }, value) =>
  writeFileDurable(state, { ...value, schema: 1, at: new Date().toISOString() });
