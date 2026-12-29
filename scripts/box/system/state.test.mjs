import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { isDay, readState, writeState } from "./state.mjs";
import { recorded, systemState } from "./state.test-support.mjs";

let folder, paths;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "waitron-system-state-"));
  paths = { state: join(folder, "waitron.system-update.json") };
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const ready = systemState();

it("keeps every member of a state, in a file only root reads", async () => {
  expect(await readState(paths)).toBeNull();
  const trial = { ...ready, state: "trial", passed: ["chip", "health"] };
  await writeState(paths, ready);
  await writeState(paths, trial);
  expect(await readState(paths)).toEqual(recorded(trial));
  expect(statSync(paths.state).mode & 0o777).toBe(0o600);
  expect(readdirSync(folder)).toEqual(["waitron.system-update.json"]);
});

it.each(['{"schema":1,', '{"schema":2}', "null"])(
  "a damaged file reads as no state: %s",
  async (text) => {
    writeFileSync(paths.state, text);
    expect(await readState(paths)).toBeNull();
  },
);

it.each([
  ["2026-12-25", true],
  ["2026-02-30", false],
  ["2026-12-25T00", false],
  ["", false],
])("knows a real day: %j", (value, real) => expect(isDay(value)).toBe(real));
