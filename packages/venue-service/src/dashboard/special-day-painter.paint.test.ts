import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, onTestFinished } from "vitest";
import { choiceButton } from "../testing/dashboard-choices.js";
import { page, userEvent } from "vitest/browser";
import { applyTokens, setHelpMode } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import { painterFloorPlans } from "../testing/season-painter-fixture.js";
import type { LocalDate } from "../hours-types.js";
import type { SpecialDayPainter } from "./special-day-painter.js";
import { t, VENUE_SERVICE_STRINGS } from "./strings.js";
import {
  drag,
  frame,
  grid,
  painterModel,
  part,
  pick,
  recurrenceSwitch,
  settle,
  specialDayApi,
  storedDay,
  widePainter,
  type SpecialDayAnswers,
  type Write,
} from "../testing/special-day-painter-fixture.js";
import "./special-day-painter.js";
import "./opening-hours-screen.js";
import { monthModel } from "../testing/opening-hours-month-fixture.js";

let painter: SpecialDayPainter | undefined;
beforeAll(widePainter);
beforeEach(() => setLocale("en"));
afterEach(() => {
  setHelpMode(false);
  painter?.remove();
  painter = undefined;
});

const DEC_14 = "2026-12-14";

it("keeps special-day instructions inside Help", async () => {
  const { painter } = await mount();
  const help = painter.shadowRoot!.querySelector("wt-help-tooltip");
  expect(help).not.toBeNull();
  expect(painter.shadowRoot!.querySelectorAll("wt-help-tooltip")).toHaveLength(1);
  expect(part(painter, "explain")).toBeNull();
  expect(part(painter, "hint")).toBeNull();
  expect(help!.textContent).toContain("Faded hours come from the season.");
  expect(part(painter, "periods-link")).toBeNull();
  await help!.updateComplete;
  expect(help!.checkVisibility()).toBe(false);
  setHelpMode(true);
  await help!.updateComplete;
  expect(help!.checkVisibility()).toBe(true);
  expect(help!.guideHref).toBe("/help/en/opening-hours#select-days");
  await pick(painter, "zone:z1");
  expect(help!.textContent).toContain("Add Open or Closed to change part of the day.");
  expect(painter.shadowRoot!.querySelector(".zone-hint")).toBeNull();
});
const DEC_15 = "2026-12-15";
const DEC_25 = "2026-12-25";
const dinner = (startsAt: string, endsAt: string) => ({ periodId: "p2", startsAt, endsAt });
const lunch = (startsAt: string, endsAt: string) => ({ periodId: "p1", startsAt, endsAt });
const closed = (startsAt: string, endsAt: string) => ({ periodId: null, startsAt, endsAt });
/** Minutes after the 06:00 changeover. */
const at = (clock: string) =>
  (Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3)) - 360 + 1440) % 1440;

/** Every date's season: Dinner 20:00–23:30, and the Terrace closed 21:00–22:00. */
const winterDinner: SpecialDayAnswers["season"] = () => ({
  ranges: [dinner("20:00", "23:30")],
  zones: { z2: [{ startsAt: "21:00", endsAt: "22:00" }] },
});

async function mount(options: SpecialDayAnswers = {}) {
  const writes: Write[] = [];
  const seasonReads: LocalDate[][] = [];
  painter = document.createElement("special-day-painter");
  painter.api = specialDayApi(writes, {
    days: { sd1: storedDay() },
    season: winterDinner,
    ...options,
  });
  const read = painter.api.readSeasonDays.bind(painter.api);
  painter.api.readSeasonDays = (dates) => {
    seasonReads.push([...dates]);
    return read(dates);
  };
  painter.model = options.model?.() ?? painterModel();
  painter.specialDayId = "sd1";
  painter.open = true;
  applyTokens(painter);
  document.body.append(painter);
  await loaded(painter);
  return { painter, writes, seasonReads };
}
async function loaded(el: SpecialDayPainter) {
  await settle(el);
  await expect.poll(() => part(el, "loading")).toBeNull();
  await expect.poll(() => grid(el).underlay.size).toBeGreaterThan(0);
  await settle(el);
}
const chip = (el: SpecialDayPainter, test: string) => {
  const control = part(el, test)!;
  return control instanceof HTMLButtonElement ? control : choiceButton(control);
};
const saveButton = (el: SpecialDayPainter) =>
  frame(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;

describe("the season under the paint", () => {
  it("draws each date's season faded under a date with no paint", async () => {
    const { painter } = await mount();
    expect(grid(painter).readOnly).toBe(false);
    expect(grid(painter).underlay.get(DEC_14)).toEqual([dinner("20:00", "23:30")]);
    expect(grid(painter).days.get(DEC_14) ?? []).toEqual([]);
    const faded = grid(painter).shadowRoot!.querySelectorAll(
      `.day[data-column="${DEC_14}"] .block.underlay`,
    );
    expect(faded.length).toBe(1);
  });

  it("reads the season once per set of dates, not once per redraw", async () => {
    const { painter, seasonReads } = await mount();
    expect(seasonReads).toEqual([[DEC_14, DEC_15, DEC_25]]);
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    await pick(painter, "zone:z1");
    expect(seasonReads.length).toBe(1);
  });

  it("re-reads when a date is removed, and when the model's seasons change, keeping the draft", async () => {
    const { painter, seasonReads, writes } = await mount();
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    painter
      .shadowRoot!.querySelector<HTMLElement>(`[data-date="${DEC_25}"] [data-test=remove-date]`)!
      .click();
    await settle(painter);
    await expect.poll(() => seasonReads.length).toBe(2);
    expect(seasonReads[1]).toEqual([DEC_14, DEC_15]);
    const moved = painterModel();
    painter.model = {
      ...moved,
      seasons: [{ ...moved.seasons[0]! }, { ...moved.seasons[1]!, startsOn: "11-15" }],
    };
    await settle(painter);
    await expect.poll(() => seasonReads.length).toBe(3);
    painter.model = { ...painter.model };
    await settle(painter);
    expect(seasonReads.length).toBe(3);
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("19:00", "22:00")]);
    expect(saveButton(painter).disabled).toBe(false);
    expect(writes).toEqual([]);
  });

  it("re-reads when the start in force moves on under the same change schedule", async () => {
    const scheduled = painterModel();
    const before = {
      ...scheduled,
      businessDayClock: {
        ...scheduled.businessDayClock,
        cutoverChanges: [{ effectiveBusinessDay: DEC_15, dayCutover: "07:00" }],
      },
    };
    let hours = [dinner("20:00", "23:30")];
    const { painter, seasonReads } = await mount({
      model: () => before,
      season: (date) => ({ ranges: hours, dayCutover: date < DEC_15 ? "06:00" : "07:00" }),
    });
    expect(seasonReads.length).toBe(1);
    hours = [dinner("19:00", "22:30")];
    painter.model = { ...before, dayCutover: "07:00" };
    await settle(painter);
    await expect.poll(() => seasonReads.length).toBe(2);
    await expect.poll(() => grid(painter).underlay.get(DEC_14)).toEqual([dinner("19:00", "22:30")]);
  });

  it("hides zone captions during a refresh of the same dates", async () => {
    let release: (() => void) | undefined;
    const refresh = new Promise<void>((resolve) => (release = resolve));
    onTestFinished(() => release?.());
    let hold = false;
    const { painter, seasonReads } = await mount({
      seasonAfter: () => (hold ? refresh : Promise.resolve()),
    });
    const terrace = part(painter, "zone-z2")!;
    expect(terrace.textContent).toContain("own hours");
    hold = true;
    painter.model = { ...painterModel(), seasons: [] };
    await settle(painter);
    await expect.poll(() => seasonReads).toHaveLength(2);
    expect(terrace.querySelector(".zone-caption")).toBeNull();
    release!();
    await expect.poll(() => terrace.textContent).toContain("own hours");
  });

  it("drops a season read that lands after a newer one", async () => {
    let release: () => void = () => {};
    let slow = false;
    let hours = [dinner("20:00", "23:30")];
    const { painter, seasonReads } = await mount({
      season: () => ({ ranges: hours }),
      seasonAfter: () =>
        slow ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve(),
    });
    slow = true;
    painter.model = { ...painterModel(), seasons: [] };
    await settle(painter);
    slow = false;
    hours = [lunch("13:00", "16:00")];
    painter.model = painterModel();
    await settle(painter);
    await expect.poll(() => grid(painter).underlay.get(DEC_15)).toEqual([lunch("13:00", "16:00")]);
    expect(seasonReads.length).toBe(3);
    hours = [dinner("19:00", "20:00")];
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await settle(painter);
    expect(grid(painter).underlay.get(DEC_15)).toEqual([lunch("13:00", "16:00")]);
  });

  it("says so when the season cannot be read, and still paints", async () => {
    const { painter } = await mountFailing();
    expect(getComputedStyle(part(painter, "season-error")!).marginTop).toBe("0px");
    expect(part(painter, "season-error")!.querySelector("[role=alert]")!.textContent!.trim()).toBe(
      "The season's hours could not be loaded.",
    );
    expect(grid(painter).underlay.size).toBe(0);
    expect(part(painter, "zone-z2")!.querySelector(".zone-caption")).toBeNull();
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("19:00", "22:00")]);
    onTestFinished(await widePainter());
    await page.viewport(360, 740);
    await expect.poll(() => painter.shadowRoot!.querySelector("paint-grid")).toBeNull();
    expect(painter.shadowRoot!.querySelector("painter-day-list")).toBeNull();
  });

  it("removes the failed season read with the last date", async () => {
    const { painter } = await mountFailing();
    part(painter, "add-dates")!.click();
    await settle(painter);
    painter.shadowRoot!.querySelector("add-dates-calendar")!.dispatchEvent(
      new CustomEvent("remove-dates", {
        detail: { dates: [DEC_14, DEC_15, DEC_25] },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(painter);
    expect(part(painter, "season-error")).toBeNull();
  });

  it("restores season hours behind painted edits without saving", async () => {
    const { painter, writes } = await mountFailing();
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    const recovered = specialDayApi(writes, { season: winterDinner });
    const read = vi.fn(recovered.readSeasonDays.bind(recovered));
    painter.api.readSeasonDays = read;
    const retry = part(painter, "season-error")!.querySelector<HTMLElement>(
      "[data-first-read-retry]",
    );
    expect(retry).not.toBeNull();
    retry!.focus();
    expect(retry!.matches(":focus-within")).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(read).toHaveBeenCalledWith([DEC_14, DEC_15, DEC_25]);
    await expect.poll(() => grid(painter).underlay.get(DEC_15)).toEqual([dinner("20:00", "23:30")]);
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("19:00", "22:00")]);
    expect(part(painter, "season-error")).toBeNull();
    await expect
      .poll(() => frame(painter).shadowRoot!.querySelector("h2")?.matches(":focus"))
      .toBe(true);
    expect(writes).toEqual([]);
  });

  it("aligns paint, faded hours and hour lines on each date's own scale", async () => {
    const { painter } = await mount({
      days: {
        sd1: storedDay({
          paint: [DEC_14, DEC_15].map((date) => ({
            departmentId: "d1",
            date,
            ranges: [lunch("07:00", "08:00")],
          })),
        }),
      },
      season: (date) => ({
        dayCutover: date === DEC_14 ? "05:00" : "06:10",
        ranges: [lunch("07:00", "09:00")],
      }),
    });
    for (const [date, minutes] of [
      [DEC_14, 120],
      [DEC_15, 50],
    ] as const) {
      const day = grid(painter).shadowRoot!.querySelector(`.day[data-column="${date}"]`)!;
      const box = day.getBoundingClientRect();
      const block = day.querySelector("button.block")!.getBoundingClientRect();
      expect(((block.top - box.top) / box.height) * 1440).toBeCloseTo(minutes, 0);
      const label = [...(day.previousElementSibling?.querySelectorAll(".hour") ?? [])].find(
        (label) => label.textContent!.trim() === "07:00",
      );
      expect(label?.getBoundingClientRect().top).toBeCloseTo(block.top, 0);
      expect(day.querySelector(".underlay")!.getBoundingClientRect().top).toBeCloseTo(
        block.bottom,
        0,
      );
      const lines = [...day.querySelectorAll(".line")].map(
        (line) => line.getBoundingClientRect().top,
      );
      expect(lines.some((top) => Math.abs(top - block.top) < 0.5)).toBe(true);
    }
  });

  it("paints and saves the second date from its 06:10 start", async () => {
    const { painter, writes } = await mount({
      season: (date) => ({ dayCutover: date === DEC_14 ? "05:00" : "06:10" }),
    });
    await drag(painter, DEC_15, 0, 50);
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({
      paint: [{ departmentId: "d1", date: DEC_15, ranges: [lunch("06:10", "07:00")] }],
    });
  });

  it("changes the ruler when existing paint fits both recurrence choices", async () => {
    const { painter, writes } = await mount({
      days: {
        sd1: storedDay({
          paint: [{ departmentId: "d1", date: DEC_15, ranges: [lunch("12:00", "14:00")] }],
        }),
      },
      season: (date) => ({ dayCutover: date === DEC_14 ? "05:00" : "06:10" }),
    });
    const { input } = recurrenceSwitch(painter);
    for (const rulers of [1, 3, 1]) {
      input.click();
      await settle(painter);
      expect(grid(painter).shadowRoot!.querySelectorAll(".times")).toHaveLength(rulers);
      expect(grid(painter).days.get(DEC_15)).toEqual([lunch("12:00", "14:00")]);
    }
    await drag(painter, DEC_14, 0, 60);
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({
      repeatsYearly: true,
      paint: [{ departmentId: "d1", date: DEC_14, ranges: [lunch("06:00", "07:00")] }],
    });
  });

  it.each([
    ["yearly, hours", false, DEC_14, lunch("05:00", "06:30"), "14 Dec", false],
    ["yearly, all-day closure", false, DEC_15, closed("06:10", "06:10"), "15 Dec", true],
    ["one-off, hours", true, DEC_15, lunch("06:00", "06:30"), "15 Dec", false],
    ["one-off, all-day closure", true, DEC_15, closed("06:00", "06:00"), "15 Dec", true],
  ] as const)(
    "keeps the draft intact when the changed ruler cannot fit the paint (%s)",
    async (_case, repeatsYearly, date, range, label, shut) => {
      const { painter } = await mount({
        days: {
          sd1: storedDay({ repeatsYearly, paint: [{ departmentId: "d1", date, ranges: [range] }] }),
        },
        season: (date) => ({ dayCutover: date === DEC_14 ? "05:00" : "06:10" }),
      });
      const { control, input } = recurrenceSwitch(painter);
      const tick = painter.shadowRoot!.querySelector<HTMLInputElement>(
        `input[name="closed.${date}"]`,
      )!;
      const day = () => grid(painter).shadowRoot!.querySelector(`.day[data-column="${date}"]`)!;
      const block = () =>
        day().querySelector(".block:not(.underlay), .all-closed")!.getBoundingClientRect();
      const before = block();
      input.click();
      await settle(painter);
      await control.updateComplete;
      expect(tick.checked).toBe(shut);
      expect(block().height).toBe(before.height);
      expect(input.checked).toBe(repeatsYearly);
      const refusal = part(painter, "repeat-refusal")!;
      expect(getComputedStyle(refusal).marginTop).toBe("4px");
      expect(refusal.checkVisibility()).toBe(true);
      expect(refusal.getAttribute("role")).toBe("alert");
      expect(refusal.textContent).toContain(label);
      const description = control.shadowRoot!.getElementById(
        input.getAttribute("aria-describedby")!,
      );
      expect(description?.textContent?.trim()).toBe(refusal.textContent?.trim());
      expect(grid(painter).days.get(date)).toEqual([range]);
      expect(saveButton(painter).disabled).toBe(true);
    },
  );

  it("names the zone that needs attention even while showing the department", async () => {
    const { painter } = await mount({
      days: {
        sd1: storedDay({
          zonePaint: [
            {
              zoneId: "z2",
              date: DEC_14,
              ranges: [{ kind: "closed", startsAt: "05:30", endsAt: "07:00" }],
            },
          ],
        }),
      },
      season: (date) => ({ dayCutover: date === DEC_14 ? "05:00" : "06:10" }),
    });
    recurrenceSwitch(painter).input.click();
    await settle(painter);
    expect(part(painter, "repeat-refusal")?.textContent).toMatch(/Terrace.*14 Dec/);
    expect(frame(painter).refusal).toBe("");
  });

  it("keeps one ruler when every date starts at the same time", async () => {
    const { painter } = await mount();
    expect(grid(painter).shadowRoot!.querySelectorAll(".times")).toHaveLength(1);
    expect(grid(painter).cutover).toBe("06:00");
  });
});

async function mountFailing() {
  const writes: Write[] = [];
  painter = document.createElement("special-day-painter");
  painter.api = specialDayApi(writes, { days: { sd1: storedDay() }, failingSeason: () => true });
  painter.model = painterModel();
  painter.specialDayId = "sd1";
  painter.open = true;
  applyTokens(painter);
  document.body.append(painter);
  await settle(painter);
  await expect.poll(() => part(painter!, "season-error")).not.toBeNull();
  await settle(painter);
  return { painter, writes };
}

describe("painting a department", () => {
  it("offers the department's periods and Closed, the first period chosen", async () => {
    const { painter } = await mount();
    expect(chip(painter, "paint-p1").getAttribute("aria-pressed")).toBe("true");
    expect(chip(painter, "paint-p2").getAttribute("aria-pressed")).toBe("false");
    const swatch = part(painter, "paint-p2")!.querySelector(".swatch")!;
    const pot = chip(painter, "paint-p2").getBoundingClientRect();
    const dot = swatch.getBoundingClientRect();
    expect(dot.left).toBeGreaterThan(pot.left);
    expect(dot.right).toBeLessThan(pot.right);
    expect(swatch.getAttribute("aria-hidden")).toBe("true");
    expect(swatch.getAttribute("data-colour")).toBe("red");
    expect(chip(painter, "paint-closed")).not.toBeNull();
    expect(part(painter, "paint-open")).toBeNull();
    expect(grid(painter).closedErases).toBe(false);
  });

  it("the owner's worked example: Dinner 19:00–22:00 over a Dinner 20:00–23:30 season, then Closed to 23:30", async () => {
    const { painter } = await mount();
    expect(saveButton(painter).disabled).toBe(true);
    chip(painter, "paint-p2").click();
    await settle(painter);
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("19:00", "22:00")]);
    expect(grid(painter).underlay.get(DEC_14)).toEqual([dinner("20:00", "23:30")]);
    expect(saveButton(painter).disabled).toBe(false);
    chip(painter, "paint-closed").click();
    await settle(painter);
    await drag(painter, DEC_14, at("22:00"), at("23:30"));
    expect(grid(painter).days.get(DEC_14)).toEqual([
      dinner("19:00", "22:00"),
      closed("22:00", "23:30"),
    ]);
  });

  it("keeps a stored Dinner 20:00–21:00 when Lunch is painted elsewhere on that date", async () => {
    const { painter } = await mount({
      days: {
        sd1: storedDay({
          paint: [{ departmentId: "d1", date: DEC_14, ranges: [dinner("20:00", "21:00")] }],
        }),
      },
    });
    chip(painter, "paint-p1").click();
    await drag(painter, DEC_14, at("13:00"), at("16:00"));
    expect(grid(painter).days.get(DEC_14)).toEqual([
      lunch("13:00", "16:00"),
      dinner("20:00", "21:00"),
    ]);
  });

  async function copyTo(painter: SpecialDayPainter, dates: readonly string[]) {
    const g = grid(painter);
    const menu = g.shadowRoot!.querySelector<HTMLElement>(
      `.heading[data-column="${DEC_14}"] wt-row-actions`,
    )!;
    await userEvent.click(menu);
    await userEvent.click(
      [...menu.querySelectorAll<HTMLElement>("wt-button")].find(
        (button) => button.textContent!.trim() === "Copy to…",
      )!,
    );
    await g.updateComplete;
    const chooser = g.shadowRoot!.querySelector<HTMLElement>(".chooser")!;
    for (const date of dates) {
      await userEvent.click(
        chooser.querySelector<HTMLInputElement>(`input[name="copyTo-${date}"]`)!,
      );
      await g.updateComplete;
    }
    const copy = [
      ...chooser.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("wt-button"),
    ].find((button) => button.textContent!.trim() === "Copy")!;
    await userEvent.click(copy);
    await settle(painter);
    return { chooser, copy };
  }

  it("offers only Follow the season when there is no other date to copy to", async () => {
    const { painter } = await mount({
      days: { sd1: storedDay({ dates: [{ date: DEC_14, closedAllDay: false }] }) },
    });
    const menu = grid(painter).shadowRoot!.querySelector("wt-row-actions")!;
    expect(
      [...menu.querySelectorAll("wt-button")].map((button) => button.textContent!.trim()),
    ).toEqual(["Follow the season"]);
  });

  it("copies paint at the same clock times to a date with a different start, and clears by date", async () => {
    const { painter } = await mount({
      season: (date) => ({ dayCutover: date === DEC_14 ? "06:00" : "06:10" }),
    });
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    await copyTo(painter, [DEC_15]);
    await settle(painter);
    expect(grid(painter).days.get(DEC_15)).toEqual([dinner("19:00", "22:00")]);
    chip(painter, "paint-closed").click();
    await drag(painter, DEC_14, at("19:00"), at("20:00"));
    expect(grid(painter).days.get(DEC_15)).toEqual([dinner("19:00", "22:00")]);
    const menu = grid(painter).shadowRoot!.querySelector<HTMLElement>(
      `.heading[data-column="${DEC_15}"] wt-row-actions`,
    )!;
    await userEvent.click(menu);
    await userEvent.click(
      [...menu.querySelectorAll<HTMLElement>("wt-button")].find(
        (button) => button.textContent!.trim() === "Follow the season",
      )!,
    );
    await settle(painter);
    expect(grid(painter).days.get(DEC_15) ?? []).toEqual([]);
  });

  it("keeps Copy to open without changing any date when a range crosses a destination's start", async () => {
    const { painter } = await mount({
      days: {
        sd1: storedDay({
          paint: [{ departmentId: "d1", date: DEC_14, ranges: [lunch("05:30", "07:00")] }],
        }),
      },
      season: (date) => ({ dayCutover: date === DEC_15 ? "06:10" : "05:00" }),
    });
    const { chooser, copy } = await copyTo(painter, [DEC_15, DEC_25]);
    expect(chooser.matches(":popover-open")).toBe(true);
    expect(chooser.querySelector(".form-message + .actions")?.contains(copy)).toBe(true);
    expect(chooser.querySelector('[role="alert"]')?.textContent).toMatch(
      /business-day start on .*15 Dec\.$/i,
    );
    expect(grid(painter).days.get(DEC_15) ?? []).toEqual([]);
    expect(grid(painter).days.get(DEC_25) ?? []).toEqual([]);
    expect(copy.disabled).toBe(true);
    await userEvent.click(
      chooser.querySelector<HTMLInputElement>(`input[name="copyTo-${DEC_15}"]`)!,
    );
    await settle(painter);
    expect(copy.disabled).toBe(false);
    await userEvent.click(copy);
    await settle(painter);
    expect(grid(painter).days.get(DEC_25)).toEqual([lunch("05:30", "07:00")]);
  });

  it("an undone paint makes Save quiet again", async () => {
    const { painter } = await mount();
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    expect(saveButton(painter).disabled).toBe(false);
    grid(painter).dispatchEvent(
      new CustomEvent("paint-change", {
        detail: { key: DEC_14, day: [] },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(painter);
    expect(saveButton(painter).disabled).toBe(true);
  });

  it("a read-only painter offers no paint row and a grid that cannot change", async () => {
    painter = document.createElement("special-day-painter");
    painter.api = specialDayApi([], { days: { sd1: storedDay() }, season: winterDinner });
    painter.model = painterModel();
    painter.specialDayId = "sd1";
    painter.readOnly = true;
    painter.open = true;
    document.body.append(painter);
    await loaded(painter);
    expect(part(painter, "paint-row")).toBeNull();
    expect(grid(painter).readOnly).toBe(true);
    expect(grid(painter).underlay.get(DEC_14)).toEqual([dinner("20:00", "23:30")]);
  });
});

describe("the department and zone picker", () => {
  it("with no active department offers no picker or paint, and still ticks Closed", async () => {
    painter = document.createElement("special-day-painter");
    painter.api = specialDayApi([], { days: { sd1: storedDay() } });
    const model = painterModel();
    painter.model = { ...model, departments: model.departments.filter(({ active }) => !active) };
    painter.specialDayId = "sd1";
    painter.open = true;
    document.body.append(painter);
    await settle(painter);
    await expect.poll(() => part(painter!, "loading")).toBeNull();
    await settle(painter);
    expect(painter.shadowRoot!.querySelector("[name=department]")).toBeNull();
    expect(part(painter, "paint-row")).toBeNull();
    expect(grid(painter).readOnly).toBe(true);
    expect(grid(painter).columns.map(({ key }) => key)).toEqual([DEC_14, DEC_15, DEC_25]);
    expect(
      painter.shadowRoot!.querySelector<HTMLInputElement>(`input[name="venueClosed.${DEC_14}"]`)!
        .disabled,
    ).toBe(false);
  });

  it("with no active department and no dates says to add dates, and draws no link to the Periods window", async () => {
    painter = document.createElement("special-day-painter");
    painter.api = specialDayApi([], {});
    const model = painterModel();
    painter.model = { ...model, departments: model.departments.filter(({ active }) => !active) };
    painter.specialDayId = null;
    painter.open = true;
    document.body.append(painter);
    await settle(painter);
    expect(part(painter, "no-dates")).not.toBeNull();
    expect(grid(painter)).toBeNull();
    expect(part(painter, "periods-link")).toBeNull();
  });

  it("ignores a pick of a department or zone it does not list", async () => {
    const { painter } = await mount();
    await pick(painter, "zone:z9");
    await pick(painter, "d2");
    const picker = painter.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      "[name=department]",
    )!;
    expect(picker.value).toBe("d1");
  });

  it("shows Department and Zone on separate rows above the dates and paint brushes", async () => {
    const { painter } = await mount();
    const department =
      painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
        "[name=department]",
      )!;
    const rows = part(painter, "owner-picker")!;
    expect(rows.getBoundingClientRect().bottom).toBeLessThan(
      part(painter, "paint-row")!.getBoundingClientRect().top,
    );
    expect(department.value).toBe("d1");
    expect(department.options).toEqual([{ value: "d1", label: "Restaurant" }]);
    expect(choiceButton(part(painter, "zone-z1")!).textContent).toContain("Dining room");
    expect(choiceButton(part(painter, "zone-z2")!).textContent).toContain("Terrace");
    expect(rows.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      grid(painter).getBoundingClientRect().top,
    );
  });

  it.each([844, 667])(
    "keeps the editable zone closure in view at the bottom of a %ipx phone",
    async (height) => {
      const old = [window.innerWidth, window.innerHeight];
      try {
        const { painter } = await mount();
        painter.otherView = [
          { id: "hours", label: "Opening hours" },
          { id: "staffing", label: "Staffing", open: () => {} },
        ];
        await page.viewport(390, height);
        await expect.poll(() => painter.shadowRoot!.querySelector("painter-day-list")).toBeTruthy();
        await pick(painter, "zone:z2");
        const scroller = painter.shadowRoot!.querySelector<HTMLElement>(".body")!;
        scroller.scrollTop = scroller.scrollHeight;
        const visible = scroller.getBoundingClientRect();
        const button = scroller
          .querySelector("painter-day-list")!
          .shadowRoot!.querySelector("button")!;
        expect(button.textContent).toContain("↳ Closed");
        expect(button.getBoundingClientRect().top).toBeGreaterThanOrEqual(visible.top);
        expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(visible.bottom);
      } finally {
        await page.viewport(old[0]!, old[1]!);
      }
    },
  );

  it("compares the Terrace caption with the department’s own painted hours", async () => {
    const { painter } = await mount({
      days: { sd1: storedDay({ dates: [{ date: DEC_14, closedAllDay: false }] }) },
      season: () => ({
        ranges: [dinner("20:00", "00:00")],
        zones: { z2: [{ startsAt: "23:00", endsAt: "00:00" }] },
      }),
    });
    expect(grid(painter).underlay.get(DEC_14)).toEqual([dinner("20:00", "00:00")]);
    const terrace = part(painter, "zone-z2")!;
    expect(terrace.textContent).toContain("closes 23:00");
    await pick(painter, "zone:z2");
    expect(grid(painter).underlay.get(DEC_14)).toEqual([
      dinner("20:00", "23:00"),
      closed("23:00", "00:00"),
    ]);
    await pick(painter, "d1");
    await userEvent.click(chip(painter, "paint-closed"));
    await drag(painter, DEC_14, at("23:00"), at("00:00"));
    expect(terrace.textContent).toContain("as Restaurant");
  });

  it("shows an inherited late opening and updates it when Open lifts the closure", async () => {
    const { painter } = await mount({
      days: { sd1: storedDay({ dates: [{ date: DEC_14, closedAllDay: false }] }) },
      season: () => ({
        ranges: [dinner("20:00", "23:30")],
        zones: { z2: [{ startsAt: "20:00", endsAt: "21:00" }] },
      }),
    });
    const terrace = part(painter, "zone-z2");
    expect(terrace?.textContent ?? "").toContain("opens 21:00");
    await userEvent.click(terrace!);
    await settle(painter);
    await userEvent.click(chip(painter, "paint-open"));
    await drag(painter, DEC_14, at("20:00"), at("21:00"));
    expect(terrace!.textContent).toContain("as Restaurant");
  });

  it("keeps one draft across the department and its zones", async () => {
    const { painter } = await mount();
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    await pick(painter, "zone:z2");
    await drag(painter, DEC_15, at("21:00"), at("22:00"));
    expect(grid(painter).days.get(DEC_15)).toEqual([closed("21:00", "22:00")]);
    await pick(painter, "d1");
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("19:00", "22:00")]);
    expect(grid(painter).days.get(DEC_15) ?? []).toEqual([]);
    await pick(painter, "zone:z2");
    expect(grid(painter).days.get(DEC_15)).toEqual([closed("21:00", "22:00")]);
  });

  it("a zone paints Closed and Open, and its underlay is the department's day with the zone's closures", async () => {
    const { painter } = await mount();
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    await pick(painter, "zone:z2");
    expect(part(painter, "paint-p1")).toBeNull();
    expect(chip(painter, "paint-closed").getAttribute("aria-pressed")).toBe("true");
    expect(grid(painter).paintable).toEqual([null, "open"]);
    expect(grid(painter).closedErases).toBe(false);
    expect(grid(painter).underlay.get(DEC_14)).toEqual([
      dinner("19:00", "21:00"),
      closed("21:00", "22:00"),
      dinner("22:00", "23:30"),
    ]);
    expect(grid(painter).underlay.get(DEC_15)).toEqual([
      dinner("20:00", "21:00"),
      closed("21:00", "22:00"),
      dinner("22:00", "23:30"),
    ]);
    chip(painter, "paint-open").click();
    await settle(painter);
    expect(chip(painter, "paint-open").getAttribute("aria-pressed")).toBe("true");
    await drag(painter, DEC_14, at("21:00"), at("22:00"));
    chip(painter, "paint-closed").click();
    await drag(painter, DEC_14, at("22:00"), at("23:00"));
    expect(grid(painter).days.get(DEC_14)).toEqual([
      { periodId: "open", startsAt: "21:00", endsAt: "22:00" },
      closed("22:00", "23:00"),
    ]);
    const open = grid(painter).shadowRoot!.querySelector<HTMLElement>(
      `.day[data-column="${DEC_14}"] .block:not(.underlay)`,
    )!;
    expect(open.dataset.colour).toBe("green");
    expect(saveButton(painter).disabled).toBe(false);
  });

  it("opens on a zone's stored Open as the Open paint", async () => {
    const { painter } = await mount({
      days: {
        sd1: storedDay({
          zonePaint: [
            {
              zoneId: "z2",
              date: DEC_14,
              ranges: [{ kind: "open", startsAt: "21:00", endsAt: "22:00" }],
            },
          ],
        }),
      },
    });
    await pick(painter, "zone:z2");
    expect(grid(painter).days.get(DEC_14)).toEqual([
      { periodId: "open", startsAt: "21:00", endsAt: "22:00" },
    ]);
  });
});

describe("department Closed", () => {
  const tick = (el: SpecialDayPainter, date: string) =>
    el.shadowRoot!.querySelector<HTMLInputElement>(`input[name="closed.${date}"]`)!;

  it("restores prior draft hours when an unsaved closure is unticked, keeping other owners", async () => {
    const { painter, writes } = await mount();
    painter.model = {
      ...painter.model,
      departments: painter.model.departments.map((d) =>
        d.id === "d2" ? { ...d, active: true, name: "Deli" } : d,
      ),
    };
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    tick(painter, DEC_14).click();
    await settle(painter);
    expect(grid(painter).days.get(DEC_14)).toEqual([closed("06:00", "06:00")]);
    await pick(painter, "d2");
    expect(tick(painter, DEC_14).checked).toBe(false);
    expect(grid(painter).closedAllDay.has(DEC_14)).toBe(false);
    await pick(painter, "d1");
    tick(painter, DEC_14).click();
    await settle(painter);
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("19:00", "22:00")]);
    tick(painter, DEC_15).click();
    await settle(painter);
    tick(painter, DEC_15).click();
    await settle(painter);
    expect(grid(painter).days.get(DEC_15)).toEqual([]);
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({
      paint: [{ departmentId: "d1", date: DEC_14, ranges: [dinner("19:00", "22:00")] }],
    });
  });

  it("uses each date's changeover for saved all-day paint and draws mixed dates closed", async () => {
    const { painter, writes } = await mount({
      season: (date) => ({ dayCutover: date === DEC_14 ? "05:00" : "06:00" }),
      days: {
        sd1: storedDay({
          paint: [{ departmentId: "d1", date: DEC_14, ranges: [closed("05:00", "05:00")] }],
        }),
      },
    });
    expect(tick(painter, DEC_14).checked).toBe(true);
    expect(grid(painter).closedAllDay.has(DEC_14)).toBe(true);
    tick(painter, DEC_14).click();
    tick(painter, DEC_15).click();
    await settle(painter);
    expect(grid(painter).closedAllDay.has(DEC_14)).toBe(false);
    expect(grid(painter).closedAllDay.has(DEC_15)).toBe(true);
    expect(
      grid(painter).shadowRoot!.querySelector(`.day[data-column="${DEC_15}"] .all-closed`)!
        .textContent,
    ).toContain("Closed all day");
    await drag(painter, DEC_15, at("12:00"), at("14:00"));
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({
      paint: [
        { departmentId: "d1", date: DEC_14, ranges: [] },
        { departmentId: "d1", date: DEC_15, ranges: [closed("06:00", "06:00")] },
      ],
    });
  });

  it("a hand-painted all-day closure locks its column until Closed is unticked", async () => {
    const { painter } = await mount();
    chip(painter, "paint-closed").click();
    await drag(painter, DEC_14, 0, 1440);
    expect(tick(painter, DEC_14).checked).toBe(true);
    expect(grid(painter).closedAllDay.has(DEC_14)).toBe(true);
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    expect(grid(painter).days.get(DEC_14)).toEqual([closed("06:00", "06:00")]);
    tick(painter, DEC_14).click();
    await settle(painter);
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("19:00", "22:00")]);
  });

  it("a whole-venue closure checks and disables department Closed, which is absent for zones", async () => {
    const { painter } = await mount();
    expect(tick(painter, DEC_25).checked).toBe(true);
    expect(tick(painter, DEC_25).disabled).toBe(true);
    painter
      .shadowRoot!.querySelector<HTMLInputElement>(`input[name="venueClosed.${DEC_25}"]`)!
      .click();
    await settle(painter);
    expect(tick(painter, DEC_25).checked).toBe(false);
    expect(tick(painter, DEC_25).disabled).toBe(false);
    painter.readOnly = true;
    await settle(painter);
    expect(tick(painter, DEC_14).disabled).toBe(true);
    await pick(painter, "zone:z1");
    expect(painter.shadowRoot!.querySelector(`input[name="closed.${DEC_14}"]`)).toBeNull();
  });
});

describe("a date ticked Closed", () => {
  const column = (el: SpecialDayPainter, date: string) =>
    grid(el).shadowRoot!.querySelector<HTMLElement>(`.day[data-column="${date}"]`)!;
  const tick = (el: SpecialDayPainter, date: string) =>
    el.shadowRoot!.querySelector<HTMLInputElement>(`input[name="venueClosed.${date}"]`)!;

  it("draws closed all day across its column, over its season and its paint, and unticking shows the paint again", async () => {
    const { painter, writes } = await mount();
    expect(column(painter, DEC_25).querySelector(".all-closed")!.textContent!.trim()).toBe(
      "Closed all day",
    );
    expect(column(painter, DEC_25).querySelector(".underlay")).toBeNull();
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    tick(painter, DEC_14).click();
    await settle(painter);
    expect(column(painter, DEC_14).querySelector(".all-closed")).not.toBeNull();
    expect(column(painter, DEC_14).querySelector(".block")).toBeNull();
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("19:00", "22:00")]);
    await drag(painter, DEC_14, at("12:00"), at("14:00"));
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("19:00", "22:00")]);
    tick(painter, DEC_14).click();
    await settle(painter);
    expect(column(painter, DEC_14).querySelector(".all-closed")).toBeNull();
    expect(column(painter, DEC_14).querySelector("button.block")!.textContent).toContain(
      "19:00–22:00",
    );
    expect(column(painter, DEC_14).querySelector(".underlay")).not.toBeNull();
    expect(writes).toEqual([]);
  });

  it("keeps the ticked date's paint in the draft and sends it with the tick", async () => {
    const { painter, writes } = await mount();
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_15, at("19:00"), at("22:00"));
    tick(painter, DEC_15).click();
    await settle(painter);
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({
      dates: [
        { date: DEC_14, closedAllDay: false },
        { date: DEC_15, closedAllDay: true },
        { date: DEC_25, closedAllDay: true },
      ],
      paint: [{ departmentId: "d1", date: DEC_15, ranges: [dinner("19:00", "22:00")] }],
    });
  });

  it("draws a zone's ticked date closed too", async () => {
    const { painter } = await mount();
    await pick(painter, "zone:z2");
    expect(column(painter, DEC_25).querySelector(".all-closed")).not.toBeNull();
    expect(column(painter, DEC_14).querySelector(".all-closed")).toBeNull();
  });
});

describe("periods from the painter", () => {
  const editorOf = (el: SpecialDayPainter) => el.shadowRoot!.querySelector("period-dialog");
  async function openEditor(el: SpecialDayPainter, test: string) {
    part(el, test)!.click();
    await settle(el);
    const editor = editorOf(el)!;
    await editor.updateComplete;
    return editor;
  }

  it("+ New period opens the period dialog, saves the period on its own, keeps the painting and chooses it", async () => {
    const { painter, writes } = await mount({
      answer: ({ url }) => (url.endsWith("/menu-periods") ? { id: "p-new" } : undefined),
    });
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_14, at("19:00"), at("22:00"));
    const editor = await openEditor(painter, "new-period");
    expect(editor.period).toBeUndefined();
    const submit = editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-period]")!;
    expect(submit.textContent!.trim()).toBe("Add and paint with it");
    for (const [name, value] of [
      ["name", "Christmas"],
      ["menuId", "m1"],
    ])
      editor
        .shadowRoot!.querySelector(`[name=${name}]`)!
        .dispatchEvent(
          new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
        );
    await editor.updateComplete;
    const reread = vi.spyOn(painter.api, "rereadWatches");
    submit.click();
    await expect.poll(() => editorOf(painter)).toBeNull();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      url: "/management-api/venue-service/departments/d1/menu-periods",
      method: "POST",
      body: { name: "Christmas" },
    });
    expect(reread).toHaveBeenCalledTimes(1);
    expect(grid(painter).chosen).toBe("p-new");
    const next = painterModel();
    (next.departments[0]!.periods as unknown[]).push({
      ...next.departments[0]!.periods[0]!,
      id: "p-new",
      name: "Christmas",
      colour: "blue",
    });
    painter.model = next;
    await settle(painter);
    expect(chip(painter, "paint-p-new").getAttribute("aria-pressed")).toBe("true");
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("19:00", "22:00")]);
    expect(saveButton(painter).disabled).toBe(false);
  });

  it("✎ opens the period dialog with the department's Floor plan field", async () => {
    const { painter } = await mount({ floorPlans: painterFloorPlans });
    const editor = await openEditor(painter, "edit-p2");
    await expect
      .poll(() => editor.shadowRoot!.querySelector("[name=floorPlanSetId]"))
      .not.toBeNull();
    const plan =
      editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
        "[name=floorPlanSetId]",
      )!;
    expect(plan.options.map((option) => option.label)).toEqual(["Inherit: House", "House", "Late"]);
  });

  it("✎ on a period chip opens the period dialog with that period", async () => {
    const { painter } = await mount();
    expect(
      part(painter, "edit-p2")!.matches(
        'a[href="/venue-operations/department/d1/view/periods/period/p2"]',
      ),
    ).toBe(true);
    const editor = await openEditor(painter, "edit-p2");
    expect(editor.period?.id).toBe("p2");
    expect(editor.departmentName).toBe("Restaurant");
  });

  it("a zone offers neither ✎ nor + New period", async () => {
    const { painter } = await mount();
    await pick(painter, "zone:z2");
    expect(part(painter, "new-period")).toBeNull();
    expect(part(painter, "edit-open")).toBeNull();
    expect(painter.shadowRoot!.querySelector("[data-test^=edit-]")).toBeNull();
  });

  it("read-only, there is no ✎, + New period or Periods link", async () => {
    painter = document.createElement("special-day-painter");
    painter.api = specialDayApi([], { days: { sd1: storedDay() }, season: winterDinner });
    painter.model = painterModel();
    painter.specialDayId = "sd1";
    painter.readOnly = true;
    painter.open = true;
    document.body.append(painter);
    await loaded(painter);
    expect(part(painter, "new-period")).toBeNull();
    expect(part(painter, "edit-p1")).toBeNull();
    expect(part(painter, "periods-link")).toBeNull();
  });
});

describe("a period the live model no longer lists", () => {
  const withoutLunch = () => {
    const next = painterModel();
    const restaurant = next.departments[0]!;
    restaurant.periods = restaurant.periods.filter(({ id }) => id !== "p1");
    return next;
  };

  it("leaves the draft, and Save sends only the other edits", async () => {
    const day = storedDay({
      paint: [{ departmentId: "d1", date: DEC_15, ranges: [lunch("08:00", "10:00")] }],
    });
    const { painter, writes } = await mount({ days: { sd1: day } });
    chip(painter, "paint-p1").click();
    await drag(painter, DEC_14, at("13:00"), at("16:00"));
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_15, at("19:00"), at("22:00"));
    expect(grid(painter).days.get(DEC_15)).toEqual([
      lunch("08:00", "10:00"),
      dinner("19:00", "22:00"),
    ]);
    day.paint = [];
    painter.model = withoutLunch();
    await settle(painter);
    expect(part(painter, "paint-p1")).toBeNull();
    expect(grid(painter).days.get(DEC_14) ?? []).toEqual([]);
    expect(
      grid(painter).shadowRoot!.querySelectorAll(
        `.day[data-column="${DEC_14}"] .block:not(.underlay)`,
      ).length,
    ).toBe(0);
    expect(grid(painter).days.get(DEC_15)).toEqual([dinner("19:00", "22:00")]);
    expect(saveButton(painter).disabled).toBe(false);
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect((writes[0]!.body as { paint: unknown }).paint).toEqual([
      { departmentId: "d1", date: DEC_15, ranges: [dinner("19:00", "22:00")] },
    ]);
  });

  it("leaves a draft whose only edit used it with nothing to save", async () => {
    const { painter, writes } = await mount();
    chip(painter, "paint-p1").click();
    await drag(painter, DEC_14, at("13:00"), at("16:00"));
    expect(saveButton(painter).disabled).toBe(false);
    painter.model = withoutLunch();
    await settle(painter);
    expect(grid(painter).days.get(DEC_14) ?? []).toEqual([]);
    expect(saveButton(painter).disabled).toBe(true);
    expect(writes).toEqual([]);
  });
});

describe("a period the live model no longer lists, moved to a replacement", () => {
  it("leaves the replacement's saved block on a date the draft changed, and Save sends it beside the painted one", async () => {
    const day = storedDay({
      paint: [{ departmentId: "d1", date: DEC_15, ranges: [lunch("05:30", "06:10")] }],
    });
    const { painter, writes } = await mount({
      days: { sd1: day },
      season: (date) => ({ dayCutover: date === DEC_15 ? "06:10" : "06:00" }),
    });
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_15, 770, 950);
    expect(grid(painter).days.get(DEC_15)).toEqual([
      dinner("19:00", "22:00"),
      lunch("05:30", "06:10"),
    ]);
    day.paint = [{ departmentId: "d1", date: DEC_15, ranges: [dinner("05:30", "06:10")] }];
    const next = painterModel();
    const restaurant = next.departments[0]!;
    restaurant.periods = restaurant.periods.filter(({ id }) => id !== "p1");
    painter.model = next;
    await settle(painter);
    expect(part(painter, "paint-p1")).toBeNull();
    await expect
      .poll(() => grid(painter).days.get(DEC_15))
      .toEqual([dinner("19:00", "22:00"), dinner("05:30", "06:10")]);
    expect(saveButton(painter).disabled).toBe(false);
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect((writes[0]!.body as { paint: unknown }).paint).toEqual([
      {
        departmentId: "d1",
        date: DEC_15,
        ranges: [dinner("19:00", "22:00"), dinner("05:30", "06:10")],
      },
    ]);
  });
});

describe("a period deleted with a replacement before the stored day is read again", () => {
  const withoutLunch = () => {
    const next = painterModel();
    const restaurant = next.departments[0]!;
    restaurant.periods = restaurant.periods.filter(({ id }) => id !== "p1");
    return next;
  };
  /** Mounts a day with Lunch 08:00–10:00 saved on Dec 15, then stores Dinner there in its place
   *  and drops Lunch from the model, with each re-read of the day awaiting `reread`; `reads` counts
   *  the re-reads. */
  async function deleteLunch(
    reread: () => Promise<unknown> | undefined,
    more: SpecialDayAnswers = {},
  ) {
    let follow: () => Promise<unknown> | undefined = () => undefined;
    let reads = 0;
    const day = storedDay({
      paint: [{ departmentId: "d1", date: DEC_15, ranges: [lunch("08:00", "10:00")] }],
    });
    const mounted = await mount({
      ...more,
      days: { sd1: day, ...more.days },
      dayAfter: () => follow(),
    });
    follow = () => {
      reads += 1;
      return reread();
    };
    day.paint = [{ departmentId: "d1", date: DEC_15, ranges: [dinner("08:00", "10:00")] }];
    mounted.painter.model = withoutLunch();
    await settle(mounted.painter);
    expect(part(mounted.painter, "paint-p1")).toBeNull();
    chip(mounted.painter, "paint-p2").click();
    await drag(mounted.painter, DEC_15, at("19:00"), at("22:00"));
    chip(mounted.painter, "paint-closed").click();
    await drag(mounted.painter, DEC_15, at("08:00"), at("09:00"));
    expect(grid(mounted.painter).days.get(DEC_15)).toEqual([
      closed("08:00", "09:00"),
      dinner("19:00", "22:00"),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await settle(mounted.painter);
    expectSaveOffered(mounted.painter);
    return { ...mounted, reads: () => reads };
  }
  function expectSaveOffered(painter: SpecialDayPainter) {
    expect(saveButton(painter).disabled).toBe(false);
    expect(saveButton(painter).variant).toBe("primary");
  }
  const refilled = [closed("08:00", "09:00"), dinner("09:00", "10:00"), dinner("19:00", "22:00")];
  const sentPaint = (write: Write) => (write.body as { paint: unknown }).paint;

  it("keeps Save offered while the re-read hangs, and a press sends the replacement beside the paint made meanwhile once it lands", async () => {
    let release: () => void = () => {};
    const hung = new Promise<void>((resolve) => (release = resolve));
    const { painter, writes, reads } = await deleteLunch(() => hung);
    saveButton(painter).click();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await settle(painter);
    expect(writes).toEqual([]);
    expect(frame(painter).busy).toBe(true);
    release();
    await expect.poll(() => writes.length).toBe(1);
    expect(sentPaint(writes[0]!)).toEqual([{ departmentId: "d1", date: DEC_15, ranges: refilled }]);
    expect(reads()).toBe(1);
  });

  it.each(["en", "es"] as const)(
    "%s: refuses a press beside Save when its re-read fails, keeping Save offered, and a later press reads again and sends the replacement",
    async (locale) => {
      let failing = true;
      const { painter, writes, reads } = await deleteLunch(() =>
        failing ? Promise.reject(new Error("offline")) : undefined,
      );
      setLocale(locale);
      painter.requestUpdate();
      await settle(painter);
      expect(frame(painter).notice).toBe(
        locale === "en"
          ? "The replacement hours are not loaded yet. Save will try again."
          : VENUE_SERVICE_STRINGS.es["special.replacement_pending"],
      );
      expect(reads()).toBe(1);
      saveButton(painter).click();
      await expect.poll(() => frame(painter).refusal).toBe(t("menu.save_error"));
      expect(frame(painter).notice).toBe("");
      await settle(painter);
      expect(reads()).toBe(2);
      expect(writes).toEqual([]);
      expect(frame(painter).busy).toBe(false);
      expectSaveOffered(painter);
      failing = false;
      saveButton(painter).click();
      await expect.poll(() => writes.length).toBe(1);
      expect(sentPaint(writes[0]!)).toEqual([
        { departmentId: "d1", date: DEC_15, ranges: refilled },
      ]);
      expect(reads()).toBe(3);
      expect(frame(painter).notice).toBe("");
      expect(frame(painter).refusal).toBe("");
    },
  );

  it("keeps the dropped-edit notice beside unloaded replacement hours", async () => {
    const { painter } = await deleteLunch(() => Promise.reject(new Error("offline")));
    await pick(painter, "zone:z2");
    await drag(painter, DEC_14, at("21:00"), at("22:00"));
    const next = withoutLunch();
    next.departments[0]!.zones = next.departments[0]!.zones.filter(({ id }) => id !== "z2");
    painter.model = next;
    await settle(painter);
    await expect
      .poll(() => frame(painter).notice)
      .toContain("Terrace was removed; its changes were dropped.");
    expect(frame(painter).notice).toContain(
      "The replacement hours are not loaded yet. Save will try again.",
    );
  });

  for (const leaving of ["closed first", "switched while open"] as const)
    it(`reads nothing while a later save's write is out, after a press waiting on a hung re-read is left behind (${leaving})`, async () => {
      let hung = true;
      let hold: () => void = () => {};
      const { painter, writes, reads } = await deleteLunch(
        () => {
          if (!hung) return undefined;
          hung = false;
          return new Promise<void>(() => {});
        },
        {
          days: { sd2: storedDay({ id: "sd2", name: "New Year" }) },
          answer: () => new Promise<void>((resolve) => (hold = resolve)),
        },
      );
      saveButton(painter).click();
      await settle(painter);
      expect(frame(painter).busy).toBe(true);
      if (leaving === "closed first") {
        frame(painter).dispatchEvent(
          new CustomEvent("painter-close", { bubbles: true, composed: true }),
        );
        await settle(painter);
      }
      painter.specialDayId = "sd2";
      painter.open = true;
      await loaded(painter);
      chip(painter, "paint-p2").click();
      await drag(painter, DEC_14, at("19:00"), at("22:00"));
      saveButton(painter).click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0]!.url).toContain("sd2");
      const before = reads();
      painter.model = painterModel();
      await settle(painter);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(reads() - before).toBe(0);
      hold();
      await expect.poll(() => frame(painter).busy).toBe(false);
    });

  it("reads the stored day again when a save that was out as the period was deleted is refused", async () => {
    let reads = 0;
    let refuse: () => void = () => {};
    const day = storedDay({
      paint: [{ departmentId: "d1", date: DEC_15, ranges: [lunch("08:00", "10:00")] }],
    });
    const { painter, writes } = await mount({
      days: { sd1: day },
      dayAfter: () => {
        reads += 1;
        return undefined;
      },
      answer: () => new Promise((resolve) => (refuse = () => resolve({ code: "server.internal" }))),
    });
    reads = 0;
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_15, at("19:00"), at("22:00"));
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    day.paint = [{ departmentId: "d1", date: DEC_15, ranges: [dinner("08:00", "10:00")] }];
    painter.model = withoutLunch();
    await settle(painter);
    expect(reads).toBe(0);
    refuse();
    await expect
      .poll(() => grid(painter).days.get(DEC_15))
      .toEqual([dinner("08:00", "10:00"), dinner("19:00", "22:00")]);
    expect(reads).toBe(1);
    await settle(painter);
    expectSaveOffered(painter);
  });
});

describe("a zone's closures are stored independently of department hours", () => {
  const restaurantOnly: SpecialDayAnswers["season"] = () => ({
    ranges: [dinner("20:00", "23:30")],
  });
  const column = (el: SpecialDayPainter, date: string) =>
    grid(el).shadowRoot!.querySelector<HTMLElement>(`.day[data-column="${date}"]`)!;

  it("a zone's Closed stroke keeps the full painted range", async () => {
    const { painter } = await mount({ season: restaurantOnly });
    await pick(painter, "zone:z2");
    await drag(painter, DEC_15, at("19:00"), at("21:00"));
    expect(grid(painter).days.get(DEC_15)).toEqual([closed("19:00", "21:00")]);
  });

  it("Open paint is not cut", async () => {
    const { painter } = await mount({ season: restaurantOnly });
    await pick(painter, "zone:z2");
    chip(painter, "paint-open").click();
    await settle(painter);
    await drag(painter, DEC_15, at("17:00"), at("21:00"));
    expect(grid(painter).days.get(DEC_15)).toEqual([
      { periodId: "open", startsAt: "17:00", endsAt: "21:00" },
    ]);
  });

  it("a stroke outside department hours remains saveable", async () => {
    const { painter, writes } = await mount({ season: restaurantOnly });
    await pick(painter, "zone:z2");
    await drag(painter, DEC_15, at("12:00"), at("14:00"));
    expect(grid(painter).days.get(DEC_15) ?? []).toEqual([closed("12:00", "14:00")]);
    expect(saveButton(painter).disabled).toBe(false);
    expect(frame(painter).refusal).toBe("");
    expect(writes).toEqual([]);
  });

  it("a date whose department has no hours shows '<department> closed all day' behind the zone's paint", async () => {
    const { painter } = await mount({
      season: (date) => (date === DEC_15 ? {} : { ranges: [dinner("20:00", "23:30")] }),
    });
    expect(column(painter, DEC_15).querySelector(".all-closed.behind")).toBeNull();
    await pick(painter, "zone:z2");
    expect(column(painter, DEC_15).querySelector(".all-closed.behind")!.textContent!.trim()).toBe(
      "Restaurant closed all day",
    );
    expect(column(painter, DEC_14).querySelector(".all-closed.behind")).toBeNull();
    expect(column(painter, DEC_25).querySelector(".all-closed.behind")).toBeNull();
    expect(column(painter, DEC_25).querySelector(".all-closed")!.textContent!.trim()).toBe(
      "Closed all day",
    );
    await drag(painter, DEC_15, at("20:00"), at("21:00"));
    expect(grid(painter).days.get(DEC_15)).toEqual([closed("20:00", "21:00")]);
    expect(frame(painter).refusal).toBe("");
  });

  it("a painter render that changes nothing hands a zone's grid the same background labels", async () => {
    const { painter } = await mount({
      season: (date) => (date === DEC_15 ? {} : { ranges: [dinner("20:00", "23:30")] }),
    });
    await pick(painter, "zone:z2");
    const behind = grid(painter).closedBehind;
    expect(behind.size).toBe(1);
    painter.requestUpdate();
    await settle(painter);
    expect(grid(painter).closedBehind).toBe(behind);
    const updated = vi.spyOn(grid(painter) as unknown as { updated(): void }, "updated");
    for (let round = 0; round < 3; round++) {
      painter.requestUpdate();
      await settle(painter);
    }
    expect(updated).toHaveBeenCalledTimes(0);
  });

  it("a shown zone's grid takes a renamed period of its department", async () => {
    const { painter } = await mount({ season: restaurantOnly });
    await pick(painter, "zone:z2");
    const renamed = painterModel();
    renamed.departments[0]!.periods[1]!.name = "Supper";
    painter.model = renamed;
    await settle(painter);
    expect(grid(painter).periods.map(({ name }) => name)).toEqual(["Lunch", "Supper", "Open"]);
  });

  it("department draft paint leaves a zone's Closed range whole", async () => {
    const { painter } = await mount({ season: restaurantOnly });
    await pick(painter, "zone:z2");
    await pick(painter, "d1");
    chip(painter, "paint-p2").click();
    await drag(painter, DEC_15, at("18:00"), at("20:00"));
    await pick(painter, "zone:z2");
    await drag(painter, DEC_15, at("17:00"), at("21:00"));
    expect(grid(painter).days.get(DEC_15)).toEqual([closed("17:00", "21:00")]);
  });

  it("a date unticked from Closed all day allows a zone's full Closed stroke", async () => {
    const { painter } = await mount({ season: restaurantOnly });
    const tick = () =>
      painter!.shadowRoot!.querySelector<HTMLInputElement>(`input[name="venueClosed.${DEC_15}"]`)!;
    tick().click();
    await settle(painter);
    await pick(painter, "zone:z2");
    expect(grid(painter).closedAllDay.has(DEC_15)).toBe(true);
    tick().click();
    await settle(painter);
    expect(grid(painter).closedAllDay.has(DEC_15)).toBe(false);
    await drag(painter, DEC_15, at("19:00"), at("21:00"));
    expect(grid(painter).days.get(DEC_15)).toEqual([closed("19:00", "21:00")]);
  });

  it("a season re-read updates the underlay without trimming new zone paint", async () => {
    let hours = [dinner("20:00", "23:30")];
    const { painter, seasonReads } = await mount({ season: () => ({ ranges: hours }) });
    await pick(painter, "zone:z2");
    hours = [lunch("13:00", "16:00")];
    const moved = painterModel();
    painter.model = {
      ...moved,
      seasons: [{ ...moved.seasons[0]! }, { ...moved.seasons[1]!, startsOn: "11-15" }],
    };
    await settle(painter);
    await expect.poll(() => seasonReads.length).toBe(2);
    await expect.poll(() => grid(painter).underlay.get(DEC_15)).toEqual([lunch("13:00", "16:00")]);
    await drag(painter, DEC_15, at("12:00"), at("14:00"));
    expect(grid(painter).days.get(DEC_15)).toEqual([closed("12:00", "14:00")]);
  });

  it("draws and saves a zone closure from the selected date's changeover", async () => {
    const { painter, writes } = await mount({
      season: (date) => ({
        dayCutover: date === DEC_14 ? "05:00" : "06:10",
        ranges: [lunch("05:30", "06:10")],
      }),
    });
    await pick(painter, "zone:z2");
    expect(grid(painter).underlay.get(DEC_15)).toEqual([lunch("05:30", "06:10")]);
    expect(grid(painter).closedBehind.has(DEC_15)).toBe(false);
    await drag(painter, DEC_15, 0, 50);
    expect(grid(painter).days.get(DEC_15)).toEqual([closed("06:10", "07:00")]);
    expect(column(painter, DEC_15).querySelector<HTMLElement>("button.block")!.style.top).toBe(
      "0%",
    );
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({
      zonePaint: [
        {
          zoneId: "z2",
          date: DEC_15,
          ranges: [{ kind: "closed", startsAt: "06:10", endsAt: "07:00" }],
        },
      ],
    });
  });

  it("switching zones keeps new paint whole against the new department underlay", async () => {
    const model = () => {
      const base = painterModel();
      const restaurant = base.departments[0]!;
      return {
        ...base,
        departments: [
          ...base.departments,
          {
            ...restaurant,
            id: "d3",
            name: "Bar",
            zones: [{ ...restaurant.zones[0]!, id: "z3", name: "Patio" }],
          },
        ],
      };
    };
    const { painter } = await mount({
      model,
      season: () => ({
        ranges: [dinner("20:00", "23:30")],
        others: [{ departmentId: "d3", ranges: [lunch("12:00", "16:00")] }],
      }),
    });
    await pick(painter, "zone:z2");
    await pick(painter, "zone:z3");
    await drag(painter, DEC_15, at("13:00"), at("21:00"));
    expect(grid(painter).days.get(DEC_15)).toEqual([closed("13:00", "21:00")]);
  });

  it("the label behind a shown zone's paint, and its Open paint's name, follow a change of language", async () => {
    const { painter } = await mount({
      season: (date) => (date === DEC_15 ? {} : { ranges: [dinner("20:00", "23:30")] }),
    });
    await pick(painter, "zone:z2");
    const behind = () =>
      column(painter, DEC_15).querySelector(".all-closed.behind")!.textContent!.trim();
    expect(behind()).toBe("Restaurant closed all day");
    try {
      setLocale("es");
      painter.requestUpdate();
      await settle(painter);
      expect(behind()).toBe("Restaurant cerrado todo el día");
      expect(grid(painter).periods.at(-1)!.name).toBe("Abierto");
    } finally {
      setLocale("en");
    }
  });

  it("a zone's Copy keeps Closed and Open paint outside the target's department hours", async () => {
    const { painter } = await mount({
      season: (date) => ({
        ranges: [date === DEC_14 ? dinner("08:00", "23:30") : dinner("20:00", "23:30")],
      }),
    });
    await pick(painter, "zone:z2");
    await drag(painter, DEC_14, at("09:00"), at("10:00"));
    chip(painter, "paint-open").click();
    await settle(painter);
    await drag(painter, DEC_14, at("17:00"), at("19:00"));
    const open = { periodId: "open", startsAt: "17:00", endsAt: "19:00" };
    expect(grid(painter).days.get(DEC_14)).toEqual([closed("09:00", "10:00"), open]);
    const g = grid(painter);
    const menu = g.shadowRoot!.querySelector<HTMLElement>(
      `.heading[data-column="${DEC_14}"] wt-row-actions`,
    )!;
    await userEvent.click(menu);
    await userEvent.click(
      [...menu.querySelectorAll<HTMLElement>("wt-button")].find(
        (button) => button.textContent!.trim() === "Copy to…",
      )!,
    );
    await g.updateComplete;
    const chooser = g.shadowRoot!.querySelector<HTMLElement>(".chooser")!;
    await userEvent.click(
      chooser.querySelector<HTMLInputElement>(`input[name="copyTo-${DEC_15}"]`)!,
    );
    await g.updateComplete;
    await userEvent.click(
      [...chooser.querySelectorAll<HTMLElement>("wt-button")].find(
        (button) => button.textContent!.trim() === "Copy",
      )!,
    );
    await settle(painter);
    expect(grid(painter).days.get(DEC_15)).toEqual([closed("09:00", "10:00"), open]);
    expect(frame(painter).refusal).toBe("");
  });

  it("a zone's Open block changes to Closed outside department hours", async () => {
    const { painter } = await mount({
      season: (date) => ({
        ...restaurantOnly(date),
        dayCutover: date === DEC_15 ? "06:10" : "06:00",
      }),
    });
    await pick(painter, "zone:z2");
    chip(painter, "paint-open").click();
    await settle(painter);
    await drag(painter, DEC_15, 1400, 1440);
    const open = { periodId: "open", startsAt: "05:30", endsAt: "06:10" };
    expect(grid(painter).days.get(DEC_15)).toEqual([open]);
    await userEvent.click(column(painter, DEC_15).querySelector<HTMLElement>("button.block")!);
    const period = painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox[name=period]",
    )!;
    expect(period.value).toBe("open");
    period.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "" } }));
    await settle(painter);
    part(painter, "apply-hours")!.click();
    await settle(painter);
    expect(grid(painter).days.get(DEC_15)).toEqual([closed("05:30", "06:10")]);
    expect(frame(painter).refusal).toBe("");
  });
});

it.each(["season", "stored special day"])(
  "joins touching Closed stretches loaded from %s",
  async (source) => {
    const closures = [
      { startsAt: "23:00", endsAt: "23:15" },
      { startsAt: "23:15", endsAt: "00:00" },
    ];
    const answers: SpecialDayAnswers = {
      season: () => ({
        ranges: [lunch("09:00", "23:15"), dinner("23:15", "00:00")],
        zones: { z2: closures },
      }),
      days: {
        sd1: storedDay({
          zonePaint:
            source === "season"
              ? []
              : [
                  {
                    zoneId: "z2",
                    date: DEC_14,
                    ranges: closures.map((r) => ({ ...r, kind: "closed" as const })),
                  },
                ],
        }),
      },
    };
    const address = location.href;
    history.replaceState(null, "", "/opening-hours/view/month/month/2026-12");
    const screen = document.createElement("dashboard-opening-hours-screen");
    const api = specialDayApi([], answers);
    const month = monthModel();
    month.days = month.days.map((day) => ({
      ...day,
      specialDay: source === "season" ? null : { id: "sd1", name: "Christmas dinners" },
    }));
    api.watchMonth = (_month, apply) => {
      queueMicrotask(() => apply(month));
      return () => {};
    };
    api.watchStations = () => () => {};
    screen.api = api;
    applyTokens(screen);
    document.body.append(screen);
    onTestFinished(() => {
      screen.remove();
      history.replaceState(null, "", address);
    });
    await expect
      .poll(() => screen.shadowRoot?.querySelector("opening-hours-month")?.model)
      .toBeTruthy();
    const view = screen.shadowRoot!.querySelector("opening-hours-month")!;
    await view.updateComplete;
    view.shadowRoot!.querySelector<HTMLElement>(`[data-date="${DEC_14}"] button`)!.click();
    await expect.poll(() => screen.shadowRoot?.querySelector("calendar-day-box")).not.toBeNull();
    const box = screen.shadowRoot!.querySelector("calendar-day-box")!;
    await box.updateComplete;
    await userEvent.click(
      box.querySelector<HTMLElement>(
        source === "season" ? "[data-test=special-add]" : "[data-test=special-edit]",
      )!,
    );
    await expect.poll(() => screen.shadowRoot?.querySelector("special-day-painter")).not.toBeNull();
    painter = screen.shadowRoot!.querySelector("special-day-painter")!;
    await loaded(painter);
    await pick(painter, "zone:z2");
    const column = grid(painter).shadowRoot!.querySelector(`.day[data-column="${DEC_14}"]`)!;
    const labels = (selector: string) =>
      [...column.querySelectorAll(selector)].filter((b) => b.classList.contains("closed"));
    if (source !== "season") {
      expect(labels(".block:not(.underlay)")).toHaveLength(1);
      expect(labels(".block:not(.underlay)")[0]!.getAttribute("aria-label")).toContain(
        "23:00–00:00",
      );
      expect(labels(".block.underlay")).toHaveLength(0);
      (labels(".block:not(.underlay)")[0] as HTMLElement).focus();
      await userEvent.keyboard("{Delete}");
      await settle(painter);
    }
    expect(labels(".block.underlay")).toHaveLength(1);
    expect(labels(".block.underlay")[0]!.textContent).toContain("23:00–00:00");
  },
);

it("shortens inherited Dinner on a phone and saves its Closed tail only with the date", async () => {
  const { painter, writes } = await mount();
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const root = painter.shadowRoot!;
    const list = () => root.querySelector("painter-day-list")?.shadowRoot;
    await expect.poll(() => list()?.querySelector("button")?.textContent).toContain("↳ Dinner");
    list()!.querySelector("button")!.click();
    await settle(painter);
    const to = root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=to]")!;
    expect(to.value).toBe("23:30");
    to.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "22:30" } }));
    await settle(painter);
    part(painter, "apply-hours")!.click();
    await settle(painter);
    expect(Array.from(list()!.querySelectorAll("b"), (b) => b.textContent?.trim())).toEqual([
      "Dinner",
      "Closed",
    ]);
    expect(writes).toHaveLength(0);
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({
      paint: [
        {
          departmentId: "d1",
          date: DEC_14,
          ranges: [dinner("20:00", "22:30"), closed("22:30", "23:30")],
        },
      ],
    });
  } finally {
    await page.viewport(...previous);
  }
});

it("opens a zone's inherited closure on the phone without offering to delete the season", async () => {
  const { painter, writes } = await mount();
  await pick(painter, "zone:z2");
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const root = painter.shadowRoot!;
    const list = () => root.querySelector("painter-day-list")?.shadowRoot;
    await expect.poll(() => list()?.querySelector("button")?.textContent).toContain("↳ Closed");
    list()!.querySelector("button")!.click();
    await settle(painter);
    expect(part(painter, "delete-hours")).toBeNull();
    const period = root.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox[name=period]",
    )!;
    expect(period.options.map((o) => o.label)).toEqual(["Open", "Closed"]);
    period.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "open" } }));
    await settle(painter);
    part(painter, "apply-hours")!.click();
    await settle(painter);
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({
      zonePaint: [
        {
          zoneId: "z2",
          date: DEC_14,
          ranges: [{ kind: "open", startsAt: "21:00", endsAt: "22:00" }],
        },
      ],
    });
  } finally {
    await page.viewport(...previous);
  }
});

it.each([true, false])(
  "adds phone hours with a prefilled gap or an empty date (gap %s)",
  async (gap) => {
    const { painter, writes } = await mount({
      season: () => ({
        ranges: gap ? [lunch("12:00", "15:00"), dinner("20:00", "23:00")] : [],
        zones: {},
      }),
    });
    const previous = [innerWidth, innerHeight] as const;
    try {
      await page.viewport(360, 740);
      const root = painter.shadowRoot!;
      await expect.poll(() => root.querySelector("painter-day-list")).toBeTruthy();
      const button = gap
        ? root
            .querySelector("painter-day-list")!
            .shadowRoot!.querySelector<HTMLButtonElement>("button:nth-child(2)")
        : part(painter, "add-hours");
      expect(button).toBeTruthy();
      button!.click();
      await settle(painter);
      expect(part(painter, "delete-hours")).toBeNull();
      const [from, to] = gap ? (["15:00", "20:00"] as const) : (["06:00", "06:15"] as const);
      expect(root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=from]")!.value).toBe(
        from,
      );
      expect(root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=to]")!.value).toBe(to);
      part(painter, "apply-hours")!.click();
      await settle(painter);
      expect(writes).toHaveLength(0);
      saveButton(painter).click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0]!.body).toMatchObject({
        paint: [{ departmentId: "d1", date: DEC_14, ranges: [lunch(from, to)] }],
      });
    } finally {
      await page.viewport(...previous);
    }
  },
);

it("copies only special hours on a phone then follows the season on the original date", async () => {
  const { painter, writes } = await mount();
  chip(painter, "paint-p1").click();
  await drag(painter, DEC_14, at("13:00"), at("15:00"));
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(360, 740);
    const root = painter.shadowRoot!;
    await expect.poll(() => root.querySelector("painter-day-list")).toBeTruthy();
    const menu = root.querySelector(".day-heading wt-row-actions");
    expect(menu).toBeTruthy();
    const actions = menu!.querySelectorAll("wt-button");
    expect([...actions].map((b) => b.textContent!.trim())).toEqual([
      "Copy to…",
      "Follow the season",
    ]);
    await userEvent.click(menu!);
    await userEvent.click(actions[0]!);
    await userEvent.click(root.querySelector<HTMLInputElement>('input[name="copyTo-2026-12-15"]')!);
    await userEvent.click(root.querySelector("wt-modal wt-button[variant=primary]")!);
    await settle(painter);
    await userEvent.click(menu!);
    await userEvent.click(actions[1]!);
    await settle(painter);
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({
      paint: [{ departmentId: "d1", date: DEC_15, ranges: [lunch("13:00", "15:00")] }],
    });
  } finally {
    await page.viewport(...previous);
  }
});

it("edits the remaining inherited Dinner on the grid without replacing an earlier change", async () => {
  const { painter, writes } = await mount();
  await drag(painter, DEC_14, at("20:00"), at("21:00"));
  const g = grid(painter);
  const inherited = g.shadowRoot!.querySelector<HTMLElement>(
    `.day[data-column="${DEC_14}"] button.underlay[data-starts="21:00"]`,
  );
  expect(inherited).not.toBeNull();
  expect(inherited!.querySelector("[data-edge=end]")).not.toBeNull();
  await userEvent.click(inherited!);
  await settle(painter);
  const from =
    painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox[name=from]",
    )!;
  expect(from.value).toBe("21:00");
  part(painter, "delete-hours")!.click();
  await settle(painter);
  expect(g.days.get(DEC_14)).toEqual([lunch("20:00", "21:00"), closed("21:00", "23:30")]);
  await expect.poll(() => g.shadowRoot!.activeElement?.getAttribute("data-starts")).toBe("21:00");
  await userEvent.keyboard("{Delete}");
  expect(g.days.get(DEC_14)).toEqual([lunch("20:00", "21:00")]);
  expect(writes).toEqual([]);
});

it("drags the start of inherited Dinner and shortens its end by keyboard", async () => {
  const { painter } = await mount();
  const g = grid(painter);
  const day = g.shadowRoot!.querySelector<HTMLElement>(`.day[data-column="${DEC_14}"]`)!;
  const handle = day.querySelector<HTMLElement>("[data-edge=start]")!;
  const y = handle.getBoundingClientRect().top;
  const moved = y + day.getBoundingClientRect().height / 24;
  const point = (type: string, clientY: number) =>
    handle.dispatchEvent(
      new PointerEvent(type, { bubbles: true, composed: true, pointerId: 7, clientY }),
    );
  point("pointerdown", y);
  point("pointermove", moved);
  point("pointerup", moved);
  await settle(painter);
  expect(g.days.get(DEC_14)).toEqual([closed("20:00", "21:00"), dinner("21:00", "23:30")]);
  day.querySelector<HTMLElement>('[data-starts="21:00"]')!.focus();
  await userEvent.keyboard("{Shift>}{ArrowUp}{/Shift}");
  expect(g.days.get(DEC_14)).toEqual([
    closed("20:00", "21:00"),
    dinner("21:00", "23:15"),
    closed("23:15", "23:30"),
  ]);
});

it("reopens the end of the Terrace closure shortened by window and keyboard", async () => {
  const { painter } = await mount();
  await pick(painter, "zone:z2");
  const g = grid(painter);
  const day = g.shadowRoot!.querySelector<HTMLElement>(`.day[data-column="${DEC_14}"]`)!;
  const block = () => day.querySelector<HTMLButtonElement>('button[data-starts="21:00"]')!;
  block().click();
  await settle(painter);
  painter
    .shadowRoot!.querySelector("[name=to]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "21:45" } }));
  await settle(painter);
  part(painter, "apply-hours")!.click();
  await settle(painter);
  const open = { periodId: "open", endsAt: "22:00" };
  expect(g.days.get(DEC_14)).toEqual([closed("21:00", "21:45"), { ...open, startsAt: "21:45" }]);
  block().focus();
  await userEvent.keyboard("{Shift>}{ArrowUp}{/Shift}");
  expect(g.days.get(DEC_14)).toEqual([closed("21:00", "21:30"), { ...open, startsAt: "21:30" }]);
});

it("warns before replacing inherited Dinner and drops the window when the season changes", async () => {
  let ranges = [lunch("13:00", "16:00"), dinner("20:00", "23:00")];
  const { painter } = await mount({ season: () => ({ ranges }) });
  grid(painter)
    .shadowRoot!.querySelector<HTMLButtonElement>('button[data-starts="13:00"]')!
    .click();
  await settle(painter);
  const modal = painter.shadowRoot!.querySelector("wt-modal")!;
  modal
    .querySelector("[name=to]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "21:00" } }));
  await settle(painter);
  expect.soft(modal.querySelector("strong")?.textContent).toContain("Replaces Dinner 20:00–21:00");
  ranges = [lunch("12:00", "15:00")];
  painter.model = { ...painterModel(), seasons: [] };
  await expect.poll(() => grid(painter).underlay.get(DEC_14)).toEqual(ranges);
  expect(part(painter, "delete-hours")).toBeNull();
});

for (const zone of [true, false]) {
  const open = zone
    ? (startsAt: string, endsAt: string) => ({ periodId: "open", startsAt, endsAt })
    : dinner;
  const [a, b, c] = ["21:00", "21:30", "22:00"] as const;
  const [first, last, full] = [open(a, b), open(b, c), open(a, c)];
  const [early, late, shut] = [closed(a, b), closed(b, c), closed(a, c)];
  for (const split of [false, true]) {
    it.each([
      [shut, first, [first, late]],
      [shut, last, [early, last]],
      ...(zone ? ([[shut, first, [first, late], true]] as const) : []),
      [shut, full, [full]],
      [shut, early, zone ? [early, last] : [early]],
      [shut, late, zone ? [first, late] : [late]],
      [shut, shut, [shut]],
      [full, early, zone ? [early] : [shut]],
      [full, late, zone ? [late] : [shut]],
      [full, shut, [shut]],
      [full, first, zone ? [first] : [first, late]],
      [full, last, zone ? [last] : [early, last]],
      [full, full, [full]],
    ] as const)(
      `edits ${zone ? "zone" : "department"} hours in ${split ? "two parts" : "one part"} #%# %j to %j`,
      async (original, next, expected, usualOpen?: true) => {
        const ranges = split ? (original.periodId ? [first, last] : [early, late]) : [original];
        const zoneRanges = ranges.map(({ startsAt, endsAt, periodId }) => ({
          startsAt,
          endsAt,
          kind: periodId ? ("open" as const) : ("closed" as const),
        }));
        const day = storedDay(
          zone
            ? { zonePaint: [{ zoneId: "z2", date: DEC_14, ranges: zoneRanges }] }
            : { paint: [{ departmentId: "d1", date: DEC_14, ranges }] },
        );
        const { painter } = await mount({
          days: { sd1: day },
          season: usualOpen ? () => ({ ranges: [dinner(a, c)] }) : winterDinner,
        });
        if (zone) await pick(painter, "zone:z2");
        const g = grid(painter);
        g.shadowRoot!.querySelector<HTMLButtonElement>('button[data-starts="21:00"]')!.click();
        await settle(painter);
        const modal = painter.shadowRoot!.querySelector("wt-modal");
        expect(modal).not.toBeNull();
        for (const [field, value] of Object.entries({
          period: next.periodId ?? "",
          from: next.startsAt,
          to: next.endsAt,
        })) {
          modal!
            .querySelector(`[name=${field}]`)!
            .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
          await settle(painter);
        }
        part(painter, "apply-hours")!.click();
        await settle(painter);
        expect(g.days.get(DEC_14)).toEqual(expected);
      },
    );
  }
}

it("names Dinner when extending a zone closure and skips Open over service", async () => {
  const { painter } = await mount();
  await pick(painter, "zone:z2");
  grid(painter)
    .shadowRoot!.querySelector<HTMLButtonElement>('button[data-starts="21:00"]')!
    .click();
  await settle(painter);
  const modal = painter.shadowRoot!.querySelector("wt-modal")!;
  modal
    .querySelector("[name=to]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "22:30" } }));
  await settle(painter);
  expect.soft(modal.querySelector("strong")!.textContent).toContain("Replaces Dinner 22:00–22:30");
  modal
    .querySelector("[name=period]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "open" } }));
  await settle(painter);
  expect(modal.querySelector("strong")!.textContent).toBe("");
});

it("warns only for the part of a shortened zone opening that returns to Closed", async () => {
  const ranges = [{ kind: "open" as const, startsAt: "21:00", endsAt: "23:00" }];
  const day = storedDay({ zonePaint: [{ zoneId: "z2", date: DEC_14, ranges }] });
  const { painter } = await mount({ days: { sd1: day } });
  await pick(painter, "zone:z2");
  grid(painter)
    .shadowRoot!.querySelector<HTMLButtonElement>('button[data-starts="21:00"]')!
    .click();
  await settle(painter);
  const modal = painter.shadowRoot!.querySelector("wt-modal")!;
  for (const [value, warning] of [
    ["22:30", ""],
    ["21:30", "Closed 21:30–22:00"],
  ]) {
    modal
      .querySelector("[name=to]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await settle(painter);
    expect.soft(modal.querySelector("strong")!.textContent).toBe(warning);
  }
});
