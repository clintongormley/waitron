import { render } from "lit";
import { expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import type { Opens } from "../../online/opens.js";
import { seasonWarnings } from "./season-warnings.js";

const seasons = [
  { id: "summer", name: "Summer", startsOn: "06-01" },
  { id: "winter", name: "Winter", startsOn: "12-01" },
  { id: "spring", name: "Spring", startsOn: "03-01" },
];
const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
const monthly: Opens = { kind: "monthly", day: 1, at: "10:00", months: 1 };

function warnings(
  painted: string[],
  opens: Opens = monthly,
  now = "2027-01-09T12:00Z",
  locale = "en",
) {
  setLocale(locale);
  const host = document.createElement("div");
  render(seasonWarnings(seasons, painted, opens, new Date(now), clock), host);
  return [...host.querySelectorAll("wt-banner")];
}

it("warns only about unpainted current and next seasons, across New Year", async () => {
  const banners = warnings(["Summer"]);
  expect(banners.map((b) => b.textContent?.trim().replaceAll("\u00a0", " "))).toEqual([
    "Winter has no booking hours. Guests can't book its dates.",
    "Spring has no booking hours. Its first dates open on Mon 1 Feb 2027 at 10:00.",
  ]);
  document.body.append(...banners);
  try {
    for (const banner of banners) {
      const words = document.createRange();
      words.selectNodeContents(banner);
      await expect.poll(() => words.getBoundingClientRect().width).toBeGreaterThan(0);
    }
  } finally {
    for (const banner of banners) banner.remove();
  }
  expect(
    banners.every((b) => !b.hasAttribute("action-href") && !b.hasAttribute("action-label")),
  ).toBe(true);
  expect(warnings(["Winter", "Spring"])).toHaveLength(0);
  expect(warnings([])).toHaveLength(0);
});

it("changes the warning as soon as the first dates open", () => {
  expect(
    warnings(["Winter"], monthly, "2027-02-01T09:00Z").map((b) =>
      b.textContent?.trim().replaceAll("\u00a0", " "),
    ),
  ).toEqual(["Spring has no booking hours. Guests can't book from 1 Mar."]);
});

it.each<[Opens, string]>([
  [{ kind: "daily", days: 7 }, "Mon 22 Feb 2027 at 05:00"],
  [{ kind: "weekly", weeks: 4, weekday: 0, at: "12:30" }, "Sun 14 Feb 2027 at 12:30"],
  [{ ...monthly, day: 31 }, "Sun 28 Feb 2027 at 10:00"],
])("uses the release containing the start of the next season for %j", (opens, when) => {
  expect(
    warnings(["Winter"], opens, "2026-12-30T12:00Z")[0]?.textContent?.replaceAll("\u00a0", " "),
  ).toContain(when);
});

it("ends a warning with one full stop after an abbreviated month", () => {
  const [current] = warnings(["Winter"], monthly, "2027-02-01T09:00Z", "gl-ES");
  expect(current?.textContent?.trim()).toMatch(/[^.][.]$/);
});

it("warns about nothing once the venue has no seasons left", () => {
  const now = new Date("2027-01-09T12:00Z");
  expect(seasonWarnings([], ["Winter"], monthly, now, clock)).toEqual([]);
});
