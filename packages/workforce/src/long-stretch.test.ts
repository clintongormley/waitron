import { it, expect } from "vitest";
import { longStretches } from "./long-stretch.js";
const source = { kind: "profile" as const, name: "Floor" };
function check(parts: number[][], maxStretchMinutes: number | null = 300) {
  const at = (minute: number) =>
    new Date(Date.parse("2027-01-04T12:00Z") + minute * 60000).toISOString();
  const shifts = parts.map(([start, end], i) => ({
    shiftId: String(i),
    businessDay: "2027-01-04",
    startsAt: at(start!),
    endsAt: at(end!),
    area: i ? "Kitchen" : "Bar",
  }));
  return longStretches("p", shifts, () => ({
    figures: { maxStretchMinutes },
    source: () => source,
  }));
}
it("warns only beyond the limit and includes any automatic break", () => {
  expect(check([[0, 300]])).toEqual([]);
  expect(check([[0, 301]])).toMatchObject([{ minutes: 301 }]);
  expect(check([[0, 495]])).toMatchObject([{ minutes: 495 }]);
  expect(check([[0, 495]], null)).toEqual([]);
});
it("joins touching or overlapping shifts across areas on the first shift", () => {
  expect(
    check([
      [0, 180],
      [180, 360],
    ]),
  ).toEqual([
    {
      kind: "stretch_too_long",
      personId: "p",
      businessDay: "2027-01-04",
      shiftId: "0",
      minutes: 360,
      mostMinutes: 300,
      source,
    },
  ]);
  expect(
    check([
      [0, 180],
      [120, 150],
      [175, 360],
    ]),
  ).toMatchObject([{ minutes: 360 }]);
  expect(
    check([
      [0, 180],
      [195, 375],
    ]),
  ).toEqual([]);
  expect(
    check([
      [540, 720],
      [720, 900],
    ]),
  ).toMatchObject([{ minutes: 360 }]);
});
