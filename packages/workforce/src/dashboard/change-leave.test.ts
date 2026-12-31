import { expect, it } from "vitest";
import { LeaveDraft } from "./change-leave.js";

const dates = { startsOn: "2027-08-01", endsOn: "2027-08-10" };
const released = {
  year: 2027,
  from: "2027-08-09",
  through: dates.endsOn,
  days: 2,
  before: 10,
  after: 12,
};

it("keeps the shortened holiday and its retry id behind the cancellation question", async () => {
  const draft = new LeaveDraft(dates, async (day) => ({
    ...dates,
    preview:
      day === null ? [{ ...released, from: dates.startsOn, days: 10, after: 20 }] : [released],
  }));
  expect(draft.edit).toBeUndefined();
  await draft.select("2027-08-08");
  const shortened = draft.edit;
  expect(shortened).toEqual({ ...dates, lastDay: "2027-08-08", changeId: expect.any(String) });
  await draft.select(null);
  expect(draft.edit?.lastDay).toBeNull();
  expect(draft.edit?.changeId).not.toBe(shortened?.changeId);
  expect(draft.preview?.[0]?.after).toBe(20);
  draft.back();
  expect(draft.preview).toEqual([released]);
  expect(draft.edit).toEqual(shortened);
});

it("drops a late preview when the last day has moved outside the booking", async () => {
  const draft = new LeaveDraft(dates, async () => ({ ...dates, preview: [released] }));
  const earlier = draft.select("2027-08-08");
  await draft.select("2027-08-11");
  await earlier;
  expect(draft.invalid).toBe(true);
  expect(draft.preview).toBeUndefined();
  expect(draft.edit).toBeUndefined();
});

it("keeps a proposed end but never shows a balance calculated for a different booking range", async () => {
  const draft = new LeaveDraft(dates, async () => ({
    ...dates,
    endsOn: "2027-08-09",
    preview: [released],
  }));
  await draft.select("2027-08-08");
  expect(draft.conflict).toBe(true);
  expect(draft.preview).toBeUndefined();
  expect(draft.edit).toMatchObject({ ...dates, lastDay: "2027-08-08" });
});

it("offers only cancellation for a single day, even with no holiday balance", async () => {
  const one = { ...dates, endsOn: dates.startsOn };
  const draft = new LeaveDraft(one, async () => one);
  await draft.select(one.startsOn);
  expect(draft.edit).toBeUndefined();
  await draft.select(null);
  expect(draft.edit).toMatchObject({ ...one, lastDay: null });
  draft.back();
  expect(draft.edit).toBeUndefined();
});
