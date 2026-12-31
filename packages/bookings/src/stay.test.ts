import { expect, it } from "vitest";
import { usualStay } from "./stay.js";

it.each([
  ["2026-03-29T01:30:00+01:00", "2026-03-29T00:30:00.000Z", "2026-03-29T02:30:00.000Z"],
  ["2026-10-25T02:30:00+02:00", "2026-10-25T00:30:00.000Z", "2026-10-25T02:30:00.000Z"],
])(
  "keeps the table for two elapsed hours from %s across the clock change",
  (local, arrivesAt, untilAt) => {
    expect(usualStay(new Date(local))).toEqual({ arrivesAt, untilAt });
  },
);
