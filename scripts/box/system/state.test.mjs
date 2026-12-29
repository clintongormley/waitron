import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { readState, writeState } from "./state.mjs";

let folder, paths;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "waitron-system-state-"));
  paths = { state: join(folder, "waitron.system-update.json") };
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const ready = {
  schema: 1,
  state: "ready",
  step: null,
  date: "2026-12-25",
  system: "b",
  reason: null,
  passed: null,
  at: "2026-12-26T10:00:00.000Z",
};

it("keeps every member of a state, in a file only root reads", async () => {
  expect(await readState(paths)).toBeNull();
  const trial = { ...ready, state: "trial", passed: ["chip", "health"] };
  await writeState(paths, ready);
  await writeState(paths, trial);
  expect(await readState(paths)).toEqual(trial);
  expect(statSync(paths.state).mode & 0o777).toBe(0o600);
  expect(readdirSync(folder)).toEqual(["waitron.system-update.json"]);
});

it.each([
  ["schema", 2],
  ["state", "done"],
  ["step", "restart"],
  ["date", "2026-02-30"],
  ["system", "c"],
  ["reason", 7],
  ["passed", [1]],
  ["at", "today"],
  ["other", true],
])("a wrong %s is never written, and reads as no state", async (member, value) => {
  const wrong = { ...ready, [member]: value };
  await writeState(paths, ready);
  await expect(writeState(paths, wrong)).rejects.toMatchObject({
    code: "system_update.state_invalid",
  });
  expect(JSON.parse(readFileSync(paths.state, "utf8"))).toEqual(ready);
  writeFileSync(paths.state, JSON.stringify(wrong));
  expect(await readState(paths)).toBeNull();
});

it("a file cut short reads as no state", async () => {
  writeFileSync(paths.state, '{"schema":1,');
  expect(await readState(paths)).toBeNull();
});
