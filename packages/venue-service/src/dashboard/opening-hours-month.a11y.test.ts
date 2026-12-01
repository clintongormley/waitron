import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { stationShowModel } from "./station-show.js";
import { commands, page, userEvent } from "vitest/browser";
import { setHelpMode } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { DEPARTMENTS, holiday, monthModel } from "../testing/opening-hours-month-fixture.js";
import type { OpeningHoursMonthView } from "./opening-hours-month.js";
import "./opening-hours-month.js";

beforeEach(() => page.viewport(1280, 800));
afterEach(() => {
  setHelpMode(false);
  cleanup();
  setLocale("en");
});

const states: Record<string, Partial<OpeningHoursMonthView>> = {
  "every department": {},
  "one department": { departmentId: "rest" },
  "read-only": { readOnly: true },
  "read-only, one department": { readOnly: true, departmentId: "rest" },
};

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

describe.each(["light", "dark"] as const)("Opening hours month accessibility (%s)", (theme) => {
  test("the Calendar marks help is accessible with its guide link open", async () => {
    await mountThemed("<div></div>", theme);
    const el = document.createElement("opening-hours-month");
    Object.assign(el, { model: monthModel(), departments: DEPARTMENTS });
    host.append(el);
    await el.updateComplete;
    setHelpMode(true);
    const help = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-help-tooltip"]>(
      ".calendar-key wt-help-tooltip",
    )!;
    await help.updateComplete;
    await userEvent.click(help.shadowRoot!.querySelector("button")!);
    expect(help.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
    await expectNoA11yViolations(host);
  });

  test.each([false, true])("the phone Month with Select days set to %s", async (selecting) => {
    await mountThemed("<div></div>", theme);
    host.style.width = "390px";
    const el = document.createElement("opening-hours-month");
    Object.assign(el, {
      model: monthModel(),
      departments: DEPARTMENTS,
      selection: selecting ? { dates: ["2026-12-30"], change() {}, add() {} } : undefined,
    });
    host.append(el);
    await el.updateComplete;
    const grid = el.shadowRoot!.querySelector('[role="grid"]')!;
    expect(grid.querySelectorAll(selecting ? 'input[type="checkbox"]' : "button.day")).toHaveLength(
      31,
    );
    await expectNoA11yViolations(host);
  });

  // axe scores no contrast for a shape with no text; 1.4 is the floor --wt-color-track holds
  // against --wt-color-bg and --wt-color-surface (the "bar track" cases in
  // packages/ui-core/src/tokens/colors.test.ts).
  test("draws a bar's empty track apart from its date", async () => {
    await mountThemed("<div></div>", theme);
    const el = document.createElement("opening-hours-month");
    Object.assign(el, { model: monthModel(), departments: DEPARTMENTS });
    host.append(el);
    await el.updateComplete;
    const date = el.shadowRoot!.querySelector<HTMLElement>('[data-date="2026-12-09"] .day')!;
    const track = date.querySelector<HTMLElement>(".track")!;
    expect(
      contrastRatio(
        getComputedStyle(track).backgroundColor,
        getComputedStyle(date).backgroundColor,
      ),
    ).toBeGreaterThanOrEqual(1.4);
  });

  test("a closed public holiday keeps a readable red name", async () => {
    await mountThemed("<div></div>", theme);
    const el = document.createElement("opening-hours-month");
    const model = monthModel();
    const outsideDate = "2027-01-01";
    const days = model.days.map((day) =>
      day.date === outsideDate
        ? { ...day, closedAllDay: true, holidays: [holiday(outsideDate, "New Year’s Day")] }
        : day,
    );
    Object.assign(el, { model: { ...model, days }, departments: DEPARTMENTS });
    const red = document.createElement("span");
    red.style.color = "var(--wt-color-holiday-on-closed)";
    host.append(el, red);
    await el.updateComplete;
    const day = el.shadowRoot!.querySelector('[data-date="2026-12-25"][data-closed] .day')!;
    const ink = getComputedStyle(day.querySelector(".name.holiday")!).color;
    expect(ink).toBe(getComputedStyle(red).color);
    expect(contrastRatio(ink, getComputedStyle(day).backgroundColor)).toBeGreaterThanOrEqual(4.5);

    const spillover = el.shadowRoot!.querySelector(
      `[data-date="${outsideDate}"][data-outside][data-closed] .day`,
    )!;
    const spilloverInk = getComputedStyle(spillover.querySelector(".name.holiday")!).color;
    red.style.color = "var(--wt-color-palette-red)";
    expect(spilloverInk).toBe(getComputedStyle(red).color);
    expect(
      contrastRatio(spilloverInk, getComputedStyle(spillover).backgroundColor),
    ).toBeGreaterThanOrEqual(4.5);
  });

  test("draws its empty track in the Week's track colour", async () => {
    await mountThemed("<div></div>", theme);
    const el = document.createElement("opening-hours-month");
    Object.assign(el, { model: monthModel(), departments: DEPARTMENTS });
    const probe = document.createElement("div");
    probe.style.background = "var(--wt-color-track)";
    host.append(el, probe);
    await el.updateComplete;
    const track = el.shadowRoot!.querySelector<HTMLElement>('[data-date="2026-12-09"] .track')!;
    expect(getComputedStyle(probe).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(track).backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
  });

  test.each(["en", "es"] as const)("a station's Month (%s)", async (locale) => {
    setLocale(locale);
    await mountThemed("<div></div>", theme);
    const el = document.createElement("opening-hours-month");
    const model = monthModel();
    const station = { id: "grill", name: "Grill", colour: "red" } as const;
    const days = model.days.map((day) => ({
      date: day.date,
      departments: day.date === "2026-12-15" ? [] : day.departments,
    }));
    Object.assign(el, {
      model,
      departments: DEPARTMENTS,
      stations: [station],
      station: { id: station.id, state: "ready", ...stationShowModel(model, { days }, station)! },
    });
    host.append(el);
    await el.updateComplete;
    const root = el.shadowRoot!;
    for (const shown of [
      '[data-test="no-orders"]',
      ".segment",
      "button.day",
      "[data-closed]",
      "wt-combobox",
    ])
      expect(root.querySelector(shown), shown).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  test("a picked run", async () => {
    await mountThemed("<div></div>", theme);
    const el = document.createElement("opening-hours-month");
    Object.assign(el, { model: monthModel(), departments: DEPARTMENTS });
    host.append(el);
    await el.updateComplete;
    const day = (date: string) => `opening-hours-month td[data-date="${date}"] button.day`;
    await commands.mouseDrag([day("2026-12-24"), day("2027-01-02")]);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll('button.day[aria-pressed="true"]')).toHaveLength(10);
    expect(el.shadowRoot!.querySelector('[data-test="selection-bar"]')).not.toBeNull();
    await commands.parkPointer();
    await expectNoA11yViolations(host);
  });

  // Today's inner ring would hide a picked ring as thin as its own, so a picked today's is twice
  // as wide; the ring is read against the page, which is what lies outside the date.
  test("a picked today's outer ring is twice a picked day's, and stands out from the page", async () => {
    await mountThemed("<div></div>", theme);
    const el = document.createElement("opening-hours-month");
    Object.assign(el, { model: monthModel(), departments: DEPARTMENTS });
    host.append(el);
    await el.updateComplete;
    const day = (date: string) => `opening-hours-month td[data-date="${date}"] button.day`;
    await commands.mouseDrag([day("2026-12-29"), day("2026-12-31")]);
    await commands.parkPointer();
    await el.updateComplete;
    const shadow = (date: string) =>
      getComputedStyle(el.shadowRoot!.querySelector<HTMLElement>(`[data-date="${date}"] .day`)!)
        .boxShadow;
    const outer = /^(rgba?\([^)]*\)) 0px 0px 0px (\d+)px$/;
    const picked = outer.exec(shadow("2026-12-29"))!;
    const today = outer.exec(
      shadow("2026-12-30")
        .split(/,\s*(?=rgb)/)
        .at(-1)!,
    )!;
    expect(shadow("2026-12-30")).toContain("inset");
    expect(Number(today[2])).toBe(2 * Number(picked[2]));
    expect(today[1]).toBe(picked[1]);
    expect(contrastRatio(today[1]!, getComputedStyle(host).backgroundColor)).toBeGreaterThanOrEqual(
      3,
    );
  });

  test.each(["en", "es"] as const)("the toolbar with Today (%s)", async (locale) => {
    setLocale(locale);
    await mountThemed("<div></div>", theme);
    const el = document.createElement("opening-hours-month");
    Object.assign(el, { model: monthModel(), departments: DEPARTMENTS });
    host.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('[data-test="month-today"]')).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  test.each(Object.keys(states))("%s", async (state) => {
    await mountThemed("<div></div>", theme);
    const el = document.createElement("opening-hours-month");
    Object.assign(el, {
      model: monthModel(),
      departments: DEPARTMENTS,
      ...states[state],
    });
    host.append(el);
    await el.updateComplete;
    const root = el.shadowRoot!;
    for (const shown of [
      "[data-outside]",
      "[data-closed]",
      '[data-test="today"]',
      ".name.special",
      ".name.holiday",
      ".track:not(:has(.segment))",
    ])
      expect(root.querySelector(shown), shown).not.toBeNull();
    if (states[state]!.departmentId) {
      expect(root.querySelector('[data-row="rest"] .segment')).not.toBeNull();
      expect(root.querySelector('[data-row="terrace"]')).toBeNull();
      expect(root.querySelector('[data-test="gap"]')).toBeNull();
    }
    await expectNoA11yViolations(host);
  });
});
