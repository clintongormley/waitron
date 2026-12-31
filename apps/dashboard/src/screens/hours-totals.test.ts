import { render } from "lit";
import { beforeEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "../i18n/t.js";
import { holidayFigures } from "./hours-totals.js";

beforeEach(() => {
  const locale = currentLocale();
  setLocale("en-GB");
  return () => setLocale(locale);
});

const december = { year: 2026, left: 5, earlier: [], by: "2026-12-31", unknown: null };

function figures(today: string, holidays: Parameters<typeof holidayFigures>[1] = december) {
  const { cell, phone } = holidayFigures(today, holidays);
  const host = document.createElement("div");
  host.style.setProperty("--wt-color-warning", "rgb(170, 95, 0)");
  document.body.append(host);
  render(cell, host);
  const amber = Array.from(host.children)
    .filter((line) => getComputedStyle(line).color === "rgb(170, 95, 0)")
    .map((line) => line.textContent);
  host.remove();
  return {
    lines: Array.from(host.children, (line) => line.textContent),
    amber,
    phone,
  };
}

it("warns exactly four weeks before the holiday deadline", () => {
  expect(figures("2026-12-02")).toEqual({ lines: ["5 days"], amber: [], phone: "" });
  expect(figures("2026-12-03")).toEqual({
    lines: ["5 days", "by 31 Dec 2026"],
    amber: ["5 days", "by 31 Dec 2026"],
    phone: "5 days of holiday left",
  });
});

it("shows each earlier year separately without counting its days twice", () => {
  const earlier = [
    { year: 2024, days: 1 },
    { year: 2025, days: 3 },
  ];
  const days = { ...december, earlier, left: 34 };
  expect(figures("2026-01-04", days)).toEqual({
    lines: ["30 days", "and 1 from 2024", "and 3 from 2025"],
    amber: ["and 1 from 2024", "and 3 from 2025"],
    phone: "1 day of holiday from 2024, and 3 from 2025",
  });
  expect(figures("2026-12-03", days).phone).toBe(
    "30 days of holiday left, and 1 from 2024, and 3 from 2025",
  );
});

it("withholds the year's figure and deadline until its starting balance is known", () => {
  expect(figures("2026-12-03", { ...december, unknown: 2026 })).toEqual({
    lines: ["Days left of 2026 not known"],
    amber: [],
    phone: "",
  });
});
