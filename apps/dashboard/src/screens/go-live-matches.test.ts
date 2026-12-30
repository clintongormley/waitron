import { expect, it, vi } from "vitest";
import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import { GoLiveMatches } from "./go-live-matches.js";

const bar = { name: "Bar A", letters: "B2" };
const unnamed = { name: null, letters: "" };

it("suggests sharing for another venue even when its letters are unknown", async () => {
  const matches = new GoLiveMatches();
  await matches.read("first", async () => [{ ...bar, letters: null }]);
  expect(matches.suggested).toBe(true);
  expect(matches.taken("")).toBeUndefined();
});

it("keeps a touched switch off when the answer comes late, but still checks the letters", async () => {
  const matches = new GoLiveMatches();
  const reading = matches.read("first", async () => [bar, unnamed]);
  matches.touched = true;
  await reading;
  expect(matches.suggested).toBe(false);
  expect(matches.taken("")).toEqual(unnamed);
  expect(matches.taken("B2")).toEqual(bar);
  expect(matches.taken("B3")).toBeUndefined();
});

it("only asks again for a changed tax ID and drops old answers, even late ones", async () => {
  const matches = new GoLiveMatches();
  const ask = vi.fn(async () => [bar]);
  await matches.read("first", ask);
  await matches.read("first", ask);
  expect(ask).toHaveBeenCalledTimes(1);
  const late = deferred<(typeof bar)[]>();
  const old = matches.read("second", () => late.promise);
  expect(matches.taken("B2")).toBeUndefined();
  await matches.read("third", async () => {
    throw new Error("offline");
  });
  late.resolve([bar]);
  await old;
  expect(matches.suggested).toBe(false);
  expect(matches.taken("B2")).toBeUndefined();
});

it("a refusal at the press wins over an older answer still on the way", async () => {
  const matches = new GoLiveMatches();
  const reading = matches.read("first", async () => [bar]);
  matches.refused(unnamed);
  await reading;
  expect(matches.taken("")).toEqual(unnamed);
  await matches.read("second", async () => []);
  expect(matches.taken("")).toBeUndefined();
});
