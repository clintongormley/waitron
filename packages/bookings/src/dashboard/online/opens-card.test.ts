import { expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import type { Opens } from "../../online/opens.js";
import { openingPreview } from "./opens-card.js";

const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };

it.each<[Opens, string]>([
  [{ kind: "daily", days: 60 }, "Today customers can book until Wed 10 Mar 2027."],
  [
    { kind: "weekly", weekday: 1, at: "10:00", weeks: 4 },
    "The week of Mon 1 Feb opens on Mon 11 Jan 2027 at 10:00.",
  ],
  [
    { kind: "monthly", day: 1, at: "10:00", months: 1 },
    "All of March opens on Mon 1 Feb 2027 at 10:00.",
  ],
])("previews %j before the venue changes business day", (opens, expected) => {
  setLocale("en");
  expect(openingPreview(opens, new Date("2027-01-10T01:00Z"), clock)).toBe(expected);
});
