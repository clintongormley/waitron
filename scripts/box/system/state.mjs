import { readFile } from "node:fs/promises";
import { exactRecord } from "../upgrades/contracts.mjs";
import { writeFileDurable } from "../upgrades/transaction.mjs";

export const STATE_PATH = "/opt/waitron.system-update.json";
const STATES = ["preparing", "ready", "trial", "updated", "failed"];
const STEPS = ["copy", "fetch", "install", "key"];

/**
 * @typedef {{schema:1, state:'preparing'|'ready'|'trial'|'updated'|'failed',
 *   step:'copy'|'fetch'|'install'|'key'|null, date:string, system:'a'|'b', reason:string|null,
 *   passed:string[]|null, at:string}} SystemUpdateState
 */

/** Whether `value` is a real day, written YYYY-MM-DD. */
export function isDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

const text = (value) => typeof value === "string" && value !== "";

function isState(value) {
  return (
    exactRecord(value, ["schema", "state", "step", "date", "system", "reason", "passed", "at"]) &&
    value.schema === 1 &&
    STATES.includes(value.state) &&
    (value.step === null || STEPS.includes(value.step)) &&
    isDay(value.date) &&
    ["a", "b"].includes(value.system) &&
    (value.reason === null || text(value.reason)) &&
    (value.passed === null || (Array.isArray(value.passed) && value.passed.every(text))) &&
    text(value.at) &&
    !Number.isNaN(Date.parse(value.at))
  );
}

/**
 * The recorded update, or null when none is recorded or the file is damaged.
 * @param {{state?:string}} [paths]
 * @returns {Promise<SystemUpdateState|null>}
 */
export async function readState({ state: path = STATE_PATH } = {}) {
  let value;
  try {
    value = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return null;
    throw error;
  }
  return isState(value) ? value : null;
}

/** @param {{state?:string}} paths @param {SystemUpdateState} value */
export async function writeState({ state: path = STATE_PATH }, value) {
  if (!isState(value))
    throw Object.assign(new Error("system_update.state_invalid"), {
      code: "system_update.state_invalid",
    });
  await writeFileDurable(path, value);
}
