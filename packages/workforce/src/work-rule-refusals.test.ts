import { expect, it } from "vitest";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { attendanceFixture } from "../test/attendance-fixture.js";
import { recordInstant } from "./corrections.js";
import { readBreakRule, setBreakRule } from "./index.js";
import { createRuleProfile, readProfileVersions, saveRuleProfile } from "./rule-profiles.js";

const f = attendanceFixture();
const figures = NEUTRAL_WORK_RULES.profileStart;

it("refuses a break rule that is a list and keeps the saved one", async () => {
  const saved = { minutes: 20, overMinutes: 300, counts: true };
  await f.run((tx) => setBreakRule(tx, saved));
  await expect(f.run((tx) => setBreakRule(tx, [] as never))).rejects.toMatchObject({
    code: "pay_period.invalid",
    params: { reason: "break" },
  });
  expect(await readBreakRule(f.suite.db)).toEqual(saved);
});

it("keeps a rule profile as it was when a save sends no figures or no versions", async () => {
  const create = (body: object) =>
    f.run((tx) => createRuleProfile(tx, f.personId, { name: "Floor", ...body }));
  const invalid = (field: string) => ({ code: "work_rules.invalid", params: { field } });
  await expect(create({ figures: null })).rejects.toMatchObject(invalid("figures"));
  const { id, revision } = await create({ figures });
  const before = await f.run(readProfileVersions);
  const body = { name: "Bar", revision, versions: null };
  await expect(f.run((tx) => saveRuleProfile(tx, f.personId, id, body))).rejects.toMatchObject(
    invalid("versions"),
  );
  expect(await f.run(readProfileVersions)).toEqual(before);
});

it("refuses an hour that does not exist as an invalid correction time", () => {
  expect(() => recordInstant("2026-10-01T25:00:00Z", 0, "correction")).toThrow(
    expect.objectContaining({ code: "correction.invalid", params: { reason: "invalid_time" } }),
  );
});
