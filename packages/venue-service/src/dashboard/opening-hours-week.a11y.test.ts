import { afterEach, beforeEach, describe, expect, onTestFinished, test } from "vitest";
import { page } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { DEPARTMENTS, monthModel } from "../testing/opening-hours-month-fixture.js";
import { flatParent } from "./flat-tree.js";
import type { OpeningHoursWeekView } from "./opening-hours-week.js";
import "./opening-hours-week.js";
import { stationShowModel, type StationShow } from "./station-show.js";

afterEach(() => {
  cleanup();
  setLocale("en");
});

const STATIONS = [{ id: "grill", name: "Grill", colour: "red" }] as const;
function grill(): StationShow {
  const model = monthModel();
  const days = model.days.map((day) => ({
    date: day.date,
    departments: day.date === "2026-12-03" ? [] : day.departments,
  }));
  return { id: "grill", state: "ready", ...stationShowModel(model, { days }, STATIONS[0])! };
}

function contrastRatio(a: string, b: string): number {
  const luminance = (rgb: string) => {
    expect(rgb).toMatch(/^rgba?\(/);
    const [r, g, bl] = rgb
      .match(/\d+(\.\d+)?/g)!
      .slice(0, 3)
      .map((part) => Number(part) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

/** The colour painted behind `at`: the first box it is drawn inside with a background. */
function behind(at: Element): string {
  for (let box = flatParent(at); box !== null; box = flatParent(box)) {
    const colour = getComputedStyle(box).backgroundColor;
    if (colour !== "rgba(0, 0, 0, 0)") return colour;
  }
  throw new Error("nothing painted behind");
}

async function mountWeek(theme: "light" | "dark", props: Partial<OpeningHoursWeekView>) {
  await mountThemed("<div></div>", theme);
  const el = document.createElement("opening-hours-week");
  Object.assign(el, { model: monthModel(), departments: DEPARTMENTS, ...props });
  host.append(el);
  await el.updateComplete;
  return el;
}

const states: Record<
  string,
  { props: Partial<OpeningHoursWeekView>; shown: string[]; hover?: string }
> = {
  "All departments": { props: { date: "2026-12-02" }, shown: [".block"] },
  "a department and its zones with a closure": {
    props: { date: "2026-12-01", departmentId: "rest" },
    shown: [".closure", '.row[data-row="terrace"] .spoken'],
  },
  "a day closed all day": { props: { date: "2026-12-25" }, shown: [".name.holiday", ".track"] },
  "a week across two years, with its four links": {
    props: { date: "2027-01-02" },
    shown: ['[data-test="week-today"]'],
  },
  Spanish: { props: { date: "2026-12-08", departmentId: "rest" }, shown: [".name.holiday"] },
  "a station's Week": {
    props: { date: "2026-12-02", stations: STATIONS, station: grill() },
    shown: ['[data-test="no-orders"]', ".block", "wt-combobox"],
  },
  "all prep stations": {
    props: {
      date: "2026-12-09",
      stations: STATIONS,
      show: "stations",
      station: { ...grill(), id: "" },
    },
    shown: ['wt-icon[name="prep-station"]', ".block", "wt-combobox"],
  },
};

describe.each(["light", "dark"] as const)("Opening hours week accessibility (%s)", (theme) => {
  beforeEach(async () => {
    await page.viewport(1280, 800);
    expect(window.innerWidth).toBe(1280);
  });

  // axe scores no contrast for a shape with no text; 1.4 is the floor --wt-color-track holds
  // against --wt-color-bg and --wt-color-surface (the "bar track" cases in
  // packages/ui-core/src/tokens/colors.test.ts).
  test.each([
    ["the page", 1280],
    ["a phone's card", 390],
  ])("draws a bar's empty track apart from %s", async (_, width) => {
    await page.viewport(width, 800);
    const el = await mountWeek(theme, { date: "2026-12-02" });
    const track = el.shadowRoot!.querySelector<HTMLElement>(".track")!;
    expect(track.closest(".card") !== null).toBe(width === 390);
    expect(
      contrastRatio(getComputedStyle(track).backgroundColor, behind(track)),
    ).toBeGreaterThanOrEqual(1.4);
  });

  test.each([390, 1280])(
    "distinguishes the closure stripes from the track and surface at %s px",
    async (width) => {
      await page.viewport(width, 800);
      const el = await mountWeek(theme, { date: "2026-12-01" });
      const hatch = el.shadowRoot!.querySelector(".closure")!;
      const track = hatch.closest(".track")!;
      const gradient = getComputedStyle(hatch).backgroundImage;
      const [surface, , stripe] = gradient.match(/rgba?\([^)]+\)/g)!;
      expect(contrastRatio(stripe!, surface!)).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(stripe!, getComputedStyle(track).backgroundColor),
      ).toBeGreaterThanOrEqual(3);
    },
  );

  test.each([390, 1280])("one row per station at %s pixels", async (width) => {
    await page.viewport(width, 800);
    const el = await mountWeek(theme, {
      date: "2026-12-02",
      stations: STATIONS,
      show: "stations",
      station: { ...grill(), id: "" },
    });
    expect(el.shadowRoot!.querySelector('[data-row="grill"] .row-name')?.textContent).toContain(
      "Grill",
    );
    expect(el.shadowRoot!.querySelectorAll('[data-row="grill"]')).toHaveLength(
      width === 390 ? 1 : 7,
    );
    await expectNoA11yViolations(host);
  });

  test.each(Object.keys(states))("%s", async (state) => {
    if (state === "Spanish") setLocale("es");
    try {
      const el = await mountWeek(theme, states[state]!.props);
      for (const shown of states[state]!.shown)
        expect(el.shadowRoot!.querySelector(shown), shown).not.toBeNull();
      await expectNoA11yViolations(host);
    } finally {
      setLocale("en");
    }
  });
});

const phoneStates: Record<
  string,
  { props: Partial<OpeningHoursWeekView>; shown: string[]; spanish?: true }
> = {
  "a day on a phone": {
    props: { date: "2026-12-08" },
    shown: ['[data-test="day-card"]', ".name.holiday"],
  },
  "a day on a phone with a closed zone": {
    props: { date: "2026-12-01", departmentId: "rest" },
    shown: [
      '[data-test="day-card"] .closure',
      '[data-test="day-card"] .row[data-row="terrace"] .words',
    ],
  },
  "a day on a phone, Spanish": {
    props: { date: "2026-12-01" },
    shown: ['[data-test="day-name"]', '[data-test="week-today"]'],
    spanish: true,
  },
  "a station's Week on a phone": {
    props: { date: "2026-12-06", stations: STATIONS, station: grill() },
    shown: ['[data-test="day-card"] .words', '[data-test="day-card"] .block', "wt-combobox"],
  },
  "a station's day with no orders on a phone": {
    props: { date: "2026-12-03", stations: STATIONS, station: grill() },
    shown: ['[data-test="day-card"] [data-test="no-orders"]'],
  },
};

describe.each(["light", "dark"] as const)(
  "Opening hours week on a phone accessibility (%s)",
  (theme) => {
    test.each(Object.keys(phoneStates))("%s", async (state) => {
      const before = [innerWidth, innerHeight] as const;
      await page.viewport(390, 800);
      onTestFinished(() => page.viewport(...before));
      expect(window.innerWidth).toBe(390);
      if (phoneStates[state]!.spanish) setLocale("es");
      try {
        const el = await mountWeek(theme, phoneStates[state]!.props);
        for (const shown of phoneStates[state]!.shown)
          expect(el.shadowRoot!.querySelector(shown), shown).not.toBeNull();
        await expectNoA11yViolations(host);
      } finally {
        setLocale("en");
      }
    });
  },
);
