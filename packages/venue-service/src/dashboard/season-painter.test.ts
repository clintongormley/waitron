import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { choiceButton } from "../testing/dashboard-choices.js";
import { commands, page, userEvent } from "vitest/browser";
import { applyTokens, captureAppLinks, setHelpMode } from "@waitron/ui";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { OpeningHoursApi } from "./opening-hours-client.js";
import type { SeasonPainter } from "./season-painter.js";
import {
  drag,
  frame,
  grid,
  painterApi,
  painterFloorPlans,
  painterModel,
  pick,
  settle,
  slot,
  withBar,
  withDays,
  type Write,
  useSeasonGrid,
} from "../testing/season-painter-fixture.js";
import "./season-painter.js";

let painter: SeasonPainter | undefined;
useSeasonGrid();
afterEach(async () => {
  await commands.parkTouch();
});
beforeEach(() => setLocale("en"));
afterEach(() => {
  setHelpMode(false);
  painter?.remove();
  painter = undefined;
  setLocale("en");
});

async function mount(
  options: Partial<Pick<SeasonPainter, "zoneId" | "seasonId" | "model" | "initialPeriodId">> = {},
) {
  const writes: Write[] = [];
  painter = document.createElement("season-painter");
  painter.api = painterApi(writes, () => ({ id: "p-new" }));
  painter.model = options.model ?? painterModel();
  painter.seasonId = options.seasonId ?? "winter";
  painter.departmentId = "d1";
  painter.initialPeriodId = options.initialPeriodId ?? "";
  if (options.zoneId) painter.zoneId = options.zoneId;
  painter.open = true;
  applyTokens(painter);
  document.body.append(painter);
  await painter.updateComplete;
  await frame(painter).updateComplete;
  await grid(painter).updateComplete;
  return { painter, writes };
}
/** The painter model with Restaurant open 06:00–12:00 on the given weekdays, so a zone may close then. */
const openOn = (...weekdays: number[]) =>
  withDays(
    painterModel(),
    "d1",
    Object.fromEntries(weekdays.map((weekday) => [weekday, [slot("p1", "06:00", "12:00")]])),
  );
const picker = (el: SeasonPainter) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>("[name=department]")!;
const chip = (el: SeasonPainter, test: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`);

it("keeps painting and keyboard instructions inside linked Help", async () => {
  const { painter } = await mount();
  const help = painter.shadowRoot!.querySelector("wt-help-tooltip");
  expect(help).not.toBeNull();
  await help!.updateComplete;
  expect(help!.mode).toBe("help-mode");
  expect(help!.checkVisibility()).toBe(false);
  expect(chip(painter, "hint")).toBeNull();
  expect(help!.textContent).toContain("Click a block");
  expect(help!.textContent).toContain("Enter adds hours");
  expect(chip(painter, "periods-link")).toBeNull();
  setHelpMode(true);
  await help!.updateComplete;
  expect(help!.checkVisibility()).toBe(true);
  expect(help!.guideHref).toBe("/help/en/opening-hours#seasons");
  setLocale("es");
  painter.requestUpdate();
  await painter.updateComplete;
  await help!.updateComplete;
  expect(help!.guideHref).toBe("/help/es/opening-hours#seasons");
  expect(help!.textContent).toContain("teclado");
});
it("reveals a late-arriving brush on a narrow grid and clears its saved notice on the first paint", async () => {
  const previous = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(720, 900);
  try {
    const { painter } = await mount({ initialPeriodId: "brunch" });
    expect(grid(painter).chosen).toBe("p1");
    expect(chip(painter, "period-saved")).toBeNull();

    const model = painterModel();
    const first = model.departments[0]!.periods[0]!;
    model.departments[0]!.periods = [
      ...model.departments[0]!.periods,
      { ...first, id: "early", name: "Early breakfast" },
      { ...first, id: "late", name: "Late breakfast" },
      { ...first, id: "brunch", name: "Brunch" },
    ];
    painter.model = model;
    await settle(painter);
    expect(grid(painter).chosen).toBe("brunch");
    expect(chip(painter, "period-saved")?.textContent?.trim()).toBe("Brunch is saved.");
    for (const locale of ["es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"] as const) {
      setLocale(locale);
      painter.requestUpdate();
      await painter.updateComplete;
      expect(chip(painter, "period-saved")?.textContent?.trim()).toMatch(/^[^.]*Brunch[^.]*\.$/);
    }
    setLocale("en");
    painter.requestUpdate();
    await painter.updateComplete;
    const brush = chip(painter, "paint-brunch")!;
    const strip = brush.closest(".paint")!;
    await expect
      .poll(() => brush.getBoundingClientRect().right - strip.getBoundingClientRect().right)
      .toBeLessThanOrEqual(1);
    expect(brush.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      strip.getBoundingClientRect().left - 1,
    );
    await drag(painter, "1", 3 * 60, 4 * 60);
    expect(grid(painter).days.get("1")).toContainEqual(slot("brunch", "09:00", "10:00"));
    expect(chip(painter, "period-saved")).toBeNull();
  } finally {
    await page.viewport(...previous);
  }
});

it("titles the season's week and steps through the seasons with ‹ and ›", async () => {
  const { painter } = await mount();
  const navigations: unknown[] = [];
  painter.addEventListener("painter-navigate", (event) =>
    navigations.push((event as CustomEvent).detail),
  );
  expect(frame(painter).heading).toBe("Winter: standard week");
  expect(chip(painter, "season")!.textContent!.trim()).toBe("Winter · 1 Dec – 28 Feb");
  expect(grid(painter).columns.map((column) => column.key)).toEqual([
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "0",
  ]);
  expect(grid(painter).columns[0]!.label).toBe("Monday");
  expect(grid(painter).days.get("1")).toEqual([
    { periodId: "p1", startsAt: "13:00", endsAt: "16:00" },
  ]);
  chip(painter, "next-season")!.click();
  await settle(painter);
  expect(frame(painter).heading).toBe("Spring: standard week");
  expect(chip(painter, "season")!.textContent!.trim()).toBe("Spring · 1 Mar – 30 Nov");
  expect(grid(painter).days.get("1")).toEqual([
    { periodId: "p2", startsAt: "20:00", endsAt: "23:00" },
  ]);
  chip(painter, "previous-season")!.click();
  await settle(painter);
  expect(frame(painter).heading).toBe("Winter: standard week");
  expect(navigations).toEqual([
    { seasonId: "spring", departmentId: "d1", zoneId: null },
    { seasonId: "winter", departmentId: "d1", zoneId: null },
  ]);
});

it("titles the painter '<season>: standard week' and says which weeks it edits, in English and Spanish", async () => {
  const { painter } = await mount();
  expect(frame(painter).heading).toBe("Winter: standard week");
  expect(chip(painter, "season")!.textContent!.trim()).toBe("Winter · 1 Dec – 28 Feb");
  expect(chip(painter, "week-summary")).toBeNull();
  expect(chip(painter, "covers")).toBeNull();
  const row = painter.shadowRoot!.querySelectorAll("[slot=row]");
  expect([...row].map((element) => element.getAttribute("data-test"))).toEqual([
    "owner-picker",
    "paint-row",
  ]);
  painter.remove();
  setLocale("es");
  const spanish = (await mount()).painter;
  expect(frame(spanish).heading).toBe("Winter: semana estándar");
  expect(chip(spanish, "season")!.textContent!.trim()).toContain("1 dic");
  expect(chip(spanish, "week-summary")).toBeNull();
  expect(chip(spanish, "covers")).toBeNull();
});

it("a viewer sees the season title without editing instructions", async () => {
  painter = document.createElement("season-painter");
  painter.api = painterApi([]);
  painter.model = painterModel();
  painter.seasonId = "winter";
  painter.departmentId = "d1";
  painter.readOnly = true;
  painter.initialPeriodId = "p2";
  painter.open = true;
  applyTokens(painter);
  document.body.append(painter);
  await settle(painter);
  expect(chip(painter, "period-saved")).toBeNull();
  expect(frame(painter).heading).toBe("Winter: standard week");
  expect(chip(painter, "week-summary")).toBeNull();
  expect(chip(painter, "covers")).toBeNull();
});

it("lists active departments and shows only the chosen department’s zones", async () => {
  const { painter } = await mount({ model: withBar() });
  expect(picker(painter).options).toEqual([
    { value: "d1", label: "Restaurant" },
    { value: "d3", label: "Bar" },
  ]);
  expect(picker(painter).value).toBe("d1");
  expect(choiceButton(chip(painter, "zone-z1")!).textContent).toContain("Dining room");
  expect(choiceButton(chip(painter, "zone-z2")!).textContent).toContain("Terrace");
  const department = picker(painter).shadowRoot!.querySelector('[part~="button"]')!;
  const zone = choiceButton(chip(painter, "zone-z2")!);
  expect(getComputedStyle(department).fontSize).toBe(getComputedStyle(zone).fontSize);
  await pick(painter, "d3");
  expect([chip(painter, "zone-z1"), chip(painter, "zone-z2")]).toEqual([null, null]);
});

it("shows each zone's hours and returns to the department with the keyboard", async () => {
  const { painter } = await mount({ model: withDays(openOn(3, 4), "d1", { 1: [] }) });
  const name = (id: string) => chip(painter, `zone-${id}`);
  expect(name("z1")?.textContent ?? "").toContain("as Restaurant");
  expect(name("z2")?.textContent ?? "").toContain("as Restaurant");
  await userEvent.click(name("z2")!);
  await settle(painter);
  expect(choiceButton(name("z2")!).getAttribute("aria-pressed")).toBe("true");
  await drag(painter, "3", 4 * 60, 6 * 60);
  expect(name("z2")!.textContent).toContain("own hours");
  await drag(painter, "4", 4 * 60, 6 * 60);
  expect(name("z2")!.textContent).toContain("closes 10:00");
  const control = picker(painter);
  await control.updateComplete;
  control.focus();
  expect(control.shadowRoot!.activeElement?.textContent).toContain("Restaurant");
  painter.style.setProperty("--wt-color-surface", "rgb(10, 20, 30)");
  painter.style.setProperty("--wt-color-surface-lifted", "rgb(20, 30, 40)");
  const selectedDepartment = control.shadowRoot!.querySelector('[aria-checked="true"]')!;
  expect(getComputedStyle(selectedDepartment).backgroundColor).toBe("rgb(10, 20, 30)");
  expect(getComputedStyle(choiceButton(name("z2")!)).backgroundColor).toBe("rgb(20, 30, 40)");
  await userEvent.keyboard("{Enter}");
  await settle(painter);
  expect(choiceButton(name("z2")!).getAttribute("aria-pressed")).toBe("false");
  expect(grid(painter).chosen).toBe("p1");
  expect(painter.edited().zones).toEqual(["z2"]);
});

it.each([
  { name: "first", from: 6 * 60, to: 10 * 60, caption: "opens 20:00" },
  { name: "last", from: 14 * 60, to: 17 * 60, caption: "closes 16:00" },
])(
  "names the remaining hours when a zone skips the $name service",
  async ({ from, to, caption }) => {
    const model = withDays(painterModel(), "d1", {
      1: [slot("p1", "12:00", "16:00"), slot("p2", "20:00", "23:00")],
    });
    const { painter } = await mount({ model, zoneId: "z2" });
    await drag(painter, "1", from, to);
    expect(chip(painter, "zone-z2")!.textContent).toContain(caption);
  },
);

it("a department paints its periods with Closed erasing; a zone paints Closed over the department's week drawn faded", async () => {
  const { painter } = await mount();
  expect(grid(painter).closedErases).toBe(true);
  expect(grid(painter).underlay.size).toBe(0);
  expect(chip(painter, "paint-p1")).not.toBeNull();
  expect(chip(painter, "paint-p2")).not.toBeNull();
  expect(chip(painter, "new-period")).not.toBeNull();
  const navigations: unknown[] = [];
  painter.addEventListener("painter-navigate", (event) =>
    navigations.push((event as CustomEvent).detail),
  );
  await pick(painter, "zone:z2");
  expect(navigations).toEqual([{ seasonId: "winter", departmentId: "d1", zoneId: "z2" }]);
  expect(painter.shadowRoot!.querySelector(".zone-hint")).toBeNull();
  expect(painter.shadowRoot!.querySelector("wt-help-tooltip")?.textContent).toContain("Add Closed");
  expect(grid(painter).closedErases).toBe(false);
  expect(grid(painter).chosen).toBeNull();
  expect(grid(painter).paintable).toEqual([null]);
  expect(grid(painter).days.get("2")).toEqual([
    { periodId: null, startsAt: "15:00", endsAt: "17:00" },
  ]);
  expect(grid(painter).underlay.get("1")).toEqual([
    { periodId: "p1", startsAt: "13:00", endsAt: "16:00" },
  ]);
  expect(chip(painter, "paint-p1")).toBeNull();
  expect(chip(painter, "new-period")).toBeNull();
  expect(choiceButton(chip(painter, "paint-closed")!).getAttribute("aria-pressed")).toBe("true");
});

it("a zone's Closed stroke keeps its tail beyond department hours", async () => {
  const { painter } = await mount({
    model: withDays(painterModel(), "d1", { 5: [slot("p2", "19:30", "02:00")] }),
  });
  await pick(painter, "zone:z2");
  await drag(painter, "5", 17.5 * 60, 21 * 60);
  expect(grid(painter).days.get("5")).toEqual([
    { periodId: null, startsAt: "23:30", endsAt: "03:00" },
  ]);
  expect(painter.edited()).toEqual({ departments: [], zones: ["z2"] });
});

it("a zone stroke on a closed department day is saved without a refusal", async () => {
  const { painter } = await mount();
  await pick(painter, "zone:z2");
  await drag(painter, "3", 0, 3 * 60);
  expect(grid(painter).days.get("3")).toEqual([
    { periodId: null, startsAt: "06:00", endsAt: "09:00" },
  ]);
  expect(painter.edited()).toEqual({ departments: [], zones: ["z2"] });
  expect(frame(painter).dirty).toBe(true);
  expect(
    frame(painter).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=save]",
    )!.disabled,
  ).toBe(false);
  expect(frame(painter).refusal).toBe("");
});

describe("a zone's Copy to…", () => {
  /** Restaurant open Mon and Thu 13:00–16:00 and Wed 06:00–12:00; Terrace closed Mon 14:00–15:00
   *  and Wed 08:00–09:00. */
  function terraceModel() {
    const model = withDays(painterModel(), "d1", {
      3: [slot("p1", "06:00", "12:00")],
      4: [slot("p1", "13:00", "16:00")],
    });
    const terrace = model.departments[0]!.zones[1]!.seasonWeeks.find(
      ({ seasonId }) => seasonId === "winter",
    )!;
    terrace.week = terrace.week.map(({ weekday, ranges }) => ({
      weekday,
      ranges:
        weekday === 1
          ? [{ startsAt: "14:00", endsAt: "15:00" }]
          : weekday === 3
            ? [{ startsAt: "08:00", endsAt: "09:00" }]
            : ranges,
    }));
    return model;
  }
  async function copyMondayTo(el: SeasonPainter, key: string) {
    const g = grid(el);
    const menu = g.shadowRoot!.querySelector<HTMLElement>(
      `.heading[data-column="1"] wt-row-actions`,
    )!;
    await userEvent.click(menu);
    await userEvent.click(
      [...menu.querySelectorAll<HTMLElement>("wt-button")].find(
        (button) => button.textContent!.trim() === "Copy to…",
      )!,
    );
    await g.updateComplete;
    const chooser = g.shadowRoot!.querySelector<HTMLElement>(".chooser")!;
    await userEvent.click(chooser.querySelector<HTMLInputElement>(`input[name="copyTo-${key}"]`)!);
    await g.updateComplete;
    await userEvent.click(
      [...chooser.querySelectorAll<HTMLElement>("wt-button")].find(
        (button) => button.textContent!.trim() === "Copy",
      )!,
    );
    await settle(el);
  }

  it("onto a day outside department hours replaces the target with the full closure", async () => {
    const { painter } = await mount({ model: terraceModel() });
    await pick(painter, "zone:z2");
    expect(grid(painter).days.get("3")).toEqual([
      { periodId: null, startsAt: "08:00", endsAt: "09:00" },
    ]);
    await copyMondayTo(painter, "3");
    expect(grid(painter).days.get("3")).toEqual([
      { periodId: null, startsAt: "14:00", endsAt: "15:00" },
    ]);
    expect(grid(painter).days.get("1")).toEqual([
      { periodId: null, startsAt: "14:00", endsAt: "15:00" },
    ]);
    expect(painter.edited()).toEqual({ departments: [], zones: ["z2"] });
    expect(frame(painter).refusal).toBe("");
  });

  it("onto a day whose hours hold its Closed paint lands that paint", async () => {
    const { painter } = await mount({ model: terraceModel() });
    await pick(painter, "zone:z2");
    expect(grid(painter).days.get("4")).toEqual([]);
    await copyMondayTo(painter, "4");
    expect(grid(painter).days.get("4")).toEqual([
      { periodId: null, startsAt: "14:00", endsAt: "15:00" },
    ]);
    expect(painter.edited()).toEqual({ departments: [], zones: ["z2"] });
    expect(frame(painter).refusal).toBe("");
  });
});

it("a zone's day with its department closed shows 'Restaurant closed all day' behind its paint", async () => {
  const { painter } = await mount();
  const column = (key: string) =>
    grid(painter).shadowRoot!.querySelector<HTMLElement>(`.day[data-column="${key}"]`)!;
  expect(grid(painter).closedBehind.size).toBe(0);
  expect(column("3").querySelector(".all-closed.behind")).toBeNull();
  await pick(painter, "zone:z2");
  expect(column("3").querySelector(".all-closed.behind")!.textContent!.trim()).toBe(
    "Restaurant closed all day",
  );
  expect(column("3").querySelector(".block")).toBeNull();
  expect(column("2").querySelector(".all-closed.behind")!.textContent!.trim()).toBe(
    "Restaurant closed all day",
  );
  expect(grid(painter).days.get("2")).toEqual([
    { periodId: null, startsAt: "15:00", endsAt: "17:00" },
  ]);
  expect(column("2").querySelectorAll(".block.closed")).toHaveLength(1);
  expect(column("1").querySelector(".all-closed.behind")).toBeNull();
});

it("the label behind a zone's paint follows a refresh of its department's week and a change of language", async () => {
  const { painter } = await mount();
  const behind = (key: string) =>
    grid(painter)
      .shadowRoot!.querySelector<HTMLElement>(`.day[data-column="${key}"] .all-closed.behind`)
      ?.textContent?.trim();
  await pick(painter, "zone:z2");
  expect(behind("3")).toBe("Restaurant closed all day");
  painter.model = openOn(3);
  await settle(painter);
  expect(behind("3")).toBeUndefined();
  expect(behind("4")).toBe("Restaurant closed all day");
  setLocale("es");
  painter.requestUpdate();
  await settle(painter);
  expect(behind("4")).toBe("Restaurant cerrado todo el día");
});

it("a painter render that changes nothing leaves a zone's grid alone", async () => {
  const { painter } = await mount();
  await pick(painter, "zone:z2");
  const updated = vi.spyOn(grid(painter) as unknown as { updated(): void }, "updated");
  for (let round = 0; round < 3; round++) {
    painter.requestUpdate();
    await painter.updateComplete;
    await grid(painter).updateComplete;
  }
  expect(updated).toHaveBeenCalledTimes(0);
});

it("widening a department's day leaves its zones unedited", async () => {
  const { painter } = await mount({
    model: withDays(painterModel(), "d1", { 2: [slot("p1", "13:00", "18:00")] }),
  });
  await drag(painter, "2", 12 * 60, 14 * 60);
  expect(grid(painter).days.get("2")).toEqual([
    { periodId: "p1", startsAt: "13:00", endsAt: "20:00" },
  ]);
  expect(painter.edited()).toEqual({ departments: ["d1"], zones: [] });
});

it("a department change on a day its zone has no closure leaves the zone unedited", async () => {
  const { painter } = await mount();
  chip(painter, "paint-closed")!.click();
  await settle(painter);
  await drag(painter, "1", 8 * 60, 10 * 60);
  expect(grid(painter).days.get("1")).toEqual([
    { periodId: "p1", startsAt: "13:00", endsAt: "14:00" },
  ]);
  expect(painter.edited()).toEqual({ departments: ["d1"], zones: [] });
});

it("keeps the draft across the picker: Restaurant's paint is still there after Terrace", async () => {
  const { painter } = await mount({ model: openOn(4) });
  chip(painter, "paint-p2")!.click();
  await settle(painter);
  expect(choiceButton(chip(painter, "paint-p2")!).getAttribute("aria-pressed")).toBe("true");
  await drag(painter, "3", 14 * 60, 17 * 60);
  expect(grid(painter).days.get("3")).toEqual([
    { periodId: "p2", startsAt: "20:00", endsAt: "23:00" },
  ]);
  await pick(painter, "zone:z2");
  expect(grid(painter).underlay.get("3")).toEqual([
    { periodId: "p2", startsAt: "20:00", endsAt: "23:00" },
  ]);
  await drag(painter, "4", 0, 3 * 60);
  expect(grid(painter).days.get("4")).toEqual([
    { periodId: null, startsAt: "06:00", endsAt: "09:00" },
  ]);
  await pick(painter, "d1");
  expect(grid(painter).days.get("3")).toEqual([
    { periodId: "p2", startsAt: "20:00", endsAt: "23:00" },
  ]);
  expect(painter.edited()).toEqual({ departments: ["d1"], zones: ["z2"] });
  await pick(painter, "zone:z2");
  expect(grid(painter).days.get("4")).toEqual([
    { periodId: null, startsAt: "06:00", endsAt: "09:00" },
  ]);
});

it("a live model refresh takes the untouched days of an edited week and reseeds the weeks not edited", async () => {
  const { painter } = await mount();
  chip(painter, "paint-p2")!.click();
  await settle(painter);
  await drag(painter, "3", 14 * 60, 17 * 60);
  const next = painterModel();
  const restaurant = next.departments[0]!;
  (restaurant.seasonWeeks[1]!.week[1]!.slots as unknown[]).splice(0, 1);
  (restaurant.zones[1]!.seasonWeeks[1]!.week[5]!.ranges as unknown[]).push({
    startsAt: "10:00",
    endsAt: "11:00",
  });
  painter.model = next;
  await settle(painter);
  expect(grid(painter).days.get("1")).toEqual([]);
  await pick(painter, "zone:z2");
  expect(grid(painter).days.get("5")).toEqual([
    { periodId: null, startsAt: "10:00", endsAt: "11:00" },
  ]);
});

it("a live model refresh on an edited zone week takes another day's change and keeps the painted day", async () => {
  const { painter } = await mount({ zoneId: "z2", model: openOn(4) });
  await drag(painter, "4", 0, 3 * 60);
  const closedMorning = [{ periodId: null, startsAt: "06:00", endsAt: "09:00" }];
  expect(grid(painter).days.get("4")).toEqual(closedMorning);
  const next = openOn(4);
  const terrace = next.departments[0]!.zones[1]!.seasonWeeks[1]!.week;
  (terrace[5]!.ranges as unknown[]).push({ startsAt: "10:00", endsAt: "11:00" });
  (terrace[4]!.ranges as unknown[]).push({ startsAt: "20:00", endsAt: "22:00" });
  painter.model = next;
  await settle(painter);
  expect(grid(painter).days.get("5")).toEqual([
    { periodId: null, startsAt: "10:00", endsAt: "11:00" },
  ]);
  expect(grid(painter).days.get("4")).toEqual(closedMorning);
  expect(painter.edited()).toEqual({ departments: [], zones: ["z2"] });
});

it("Add period saves the period on its own, keeps the painting and chooses the new period", async () => {
  const { painter, writes } = await mount();
  chip(painter, "paint-p2")!.click();
  await settle(painter);
  await drag(painter, "3", 14 * 60, 17 * 60);
  expect(chip(painter, "new-period")!.textContent!.trim()).toBe("Add period");
  chip(painter, "new-period")!.click();
  await settle(painter);
  const editor = painter.shadowRoot!.querySelector("period-dialog")!;
  await editor.updateComplete;
  expect(editor.period).toBeUndefined();
  const submit = editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-period]")!;
  expect(submit.textContent!.trim()).toBe("Add and paint with it");
  expect(editor.shadowRoot!.querySelector("[name=floorPlanId]")).toBeNull();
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
  submit.click();
  await expect.poll(() => painter.shadowRoot!.querySelector("period-dialog")).toBeNull();
  expect(writes).toHaveLength(1);
  expect(writes[0]!.url).toBe("/management-api/venue-service/departments/d1/menu-periods");
  expect(writes[0]!.method).toBe("POST");
  expect(writes[0]!.body).toMatchObject({ name: "Christmas" });
  const next = painterModel();
  (next.departments[0]!.periods as unknown[]).push({
    ...next.departments[0]!.periods[0]!,
    id: "p-new",
    name: "Christmas",
    colour: "blue",
  });
  painter.model = next;
  await settle(painter);
  expect(grid(painter).chosen).toBe("p-new");
  expect(choiceButton(chip(painter, "paint-p-new")!).getAttribute("aria-pressed")).toBe("true");
  expect(grid(painter).days.get("3")).toEqual([
    { periodId: "p2", startsAt: "20:00", endsAt: "23:00" },
  ]);
  expect(frame(painter).dirty).toBe(true);
});

it("keeps the selected period and draft when following a different pencil", async () => {
  const { painter } = await mount();
  chip(painter, "paint-p2")!.click();
  await settle(painter);
  await drag(painter, "3", 14 * 60, 17 * 60);
  const draft = structuredClone(grid(painter).days.get("3"));
  const address = location.href;
  const link = chip(painter, "edit-p1")!;
  expect(link).toBeInstanceOf(HTMLAnchorElement);
  expect(link.getAttribute("href")).toBe("/venue-operations/department/d1/view/periods/period/p1");
  const release = captureAppLinks(painter, () => true);
  try {
    let native = false;
    painter.addEventListener(
      "click",
      (event) => {
        native = !event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );
    link.dispatchEvent(
      new MouseEvent("click", { ctrlKey: true, cancelable: true, bubbles: true, composed: true }),
    );
    await settle(painter);
    expect(native).toBe(true);
    expect(editorOf(painter)).toBeNull();
    link.focus();
    await userEvent.keyboard("{Enter}");
    await settle(painter);
    const editor = editorOf(painter)!;
    expect(editor.period?.id).toBe("p1");
    await cancelEditor(painter, editor);
    expect(painter.shadowRoot!.activeElement).toBe(link);
    expect(location.href).toBe(address);
    expect(chip(painter, "paint-p2")!.hasAttribute("selected")).toBe(true);
    expect(grid(painter).days.get("3")).toEqual(draft);
    expect(frame(painter).dirty).toBe(true);
  } finally {
    release();
  }
});

it("each period chip offers a pencil named and titled for its period", async () => {
  const { painter } = await mount();
  const edit = chip(painter, "edit-p1")!;
  expect(edit.querySelector('wt-icon[name="pencil"]')).toBeTruthy();
  expect(edit.getAttribute("aria-label")).toBe("Edit Lunch");
  expect(edit.getAttribute("title")).toBe("Edit Lunch");
  expect(edit.querySelector("wt-icon")?.getAttribute("aria-hidden")).toBe("true");
  const probe = document.createElement("span");
  probe.style.color = "var(--wt-color-primary-text)";
  probe.style.display = "block";
  probe.style.blockSize = "var(--wt-tap-min)";
  painter.shadowRoot!.append(probe);
  expect(edit.getBoundingClientRect().height).toBeGreaterThanOrEqual(
    probe.getBoundingClientRect().height,
  );
  expect(edit.getBoundingClientRect().width).toBeGreaterThanOrEqual(
    probe.getBoundingClientRect().height,
  );
  expect(getComputedStyle(edit).color).toBe(getComputedStyle(probe).color);
  expect(getComputedStyle(edit.querySelector("wt-icon")!).color).toBe(
    getComputedStyle(probe).color,
  );
  probe.remove();
  painter.remove();
  setLocale("es");
  const spanish = (await mount()).painter;
  const editar = chip(spanish, "edit-p1")!;
  expect(editar.querySelector('wt-icon[name="pencil"]')).toBeTruthy();
  expect(editar.getAttribute("aria-label")).toBe("Editar Lunch");
  expect(editar.getAttribute("title")).toBe("Editar Lunch");
});

it("✎ opens the period dialog with that period, and a refusal shows in it", async () => {
  const writes: Write[] = [];
  const { painter } = await mount();
  painter.api = painterApi(writes, () => {
    throw Object.assign(new Error("taken"), { code: "menu_period.name_taken" });
  });
  chip(painter, "edit-p1")!.click();
  await settle(painter);
  const editor = painter.shadowRoot!.querySelector("period-dialog")!;
  await editor.updateComplete;
  expect(editor.period?.id).toBe("p1");
  editor
    .shadowRoot!.querySelector("[name=name]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Dinner" }, bubbles: true, composed: true }),
    );
  await editor.updateComplete;
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-period]")!.click();
  await expect.poll(() => editor.refusal?.code).toBe("menu_period.name_taken");
  expect(writes[0]).toMatchObject({
    url: "/management-api/venue-service/menu-periods/p1",
    method: "PATCH",
  });
  expect(painter.shadowRoot!.querySelector("period-dialog")).not.toBeNull();
});

it("closes the period being edited once that period is gone", async () => {
  const { painter } = await mount();
  chip(painter, "edit-p1")!.click();
  const editor = () => painter.shadowRoot!.querySelector("period-dialog");
  await expect.poll(() => editor()?.period?.id).toBe("p1");
  const model = painterModel();
  model.departments[0]!.periods = model.departments[0]!.periods.slice(1);
  painter.model = model;
  await expect.poll(editor).toBeNull();
});

it("opens the period editor for a selected paint chip without a Painted-in read", async () => {
  const { painter } = await mount();
  const reads: string[] = [];
  painter.api = new OpeningHoursApi((async (url: string) => {
    reads.push(url);
    return painterModel();
  }) as DashboardRequest);
  chip(painter, "edit-p1")!.click();
  await settle(painter);
  const dialog = painter.shadowRoot!.querySelector("period-dialog")!;
  await dialog.updateComplete;
  expect(dialog.period?.id).toBe("p1");
  expect(dialog.departmentId).toBe("d1");
  expect(dialog.shadowRoot!.querySelector("wt-modal")!.heading).toBe(dialog.period!.name);
  expect(dialog.shadowRoot!.querySelector("[data-test=delete-period]")).toBeNull();
  expect(reads.some((url) => url.includes("/painted-in"))).toBe(false);
});

it("opens with the department's first period chosen, so a drag with no chip clicked paints it", async () => {
  const { painter } = await mount();
  expect(choiceButton(chip(painter, "paint-p1")!).getAttribute("aria-pressed")).toBe("true");
  expect(grid(painter).chosen).toBe("p1");
  await drag(painter, "3", 7 * 60, 9 * 60);
  expect(grid(painter).days.get("3")).toEqual([
    { periodId: "p1", startsAt: "13:00", endsAt: "15:00" },
  ]);
});

async function createPeriod(painter: SeasonPainter) {
  chip(painter, "new-period")!.click();
  await settle(painter);
  const editor = painter.shadowRoot!.querySelector("period-dialog")!;
  await editor.updateComplete;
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
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-period]")!.click();
  await expect.poll(() => painter.shadowRoot!.querySelector("period-dialog")).toBeNull();
}

it("a period created in one department is chosen only there; another department chooses its own first period", async () => {
  const { painter } = await mount({ model: withBar() });
  await createPeriod(painter);
  expect(grid(painter).chosen).toBe("p-new");
  await pick(painter, "d3");
  expect(grid(painter).chosen).toBe("q1");
  expect(choiceButton(chip(painter, "paint-q1")!).getAttribute("aria-pressed")).toBe("true");
  await drag(painter, "3", 7 * 60, 9 * 60);
  expect(grid(painter).days.get("3")).toEqual([
    { periodId: "q1", startsAt: "13:00", endsAt: "15:00" },
  ]);
  await pick(painter, "zone:z2");
  expect(grid(painter).chosen).toBeNull();
  expect(choiceButton(chip(painter, "paint-closed")!).getAttribute("aria-pressed")).toBe("true");
});

it("switching department chooses the new department's first period, leaving its week unedited", async () => {
  const { painter } = await mount({ model: withBar() });
  await createPeriod(painter);
  await pick(painter, "d3");
  expect(grid(painter).chosen).toBe("q1");
  expect(painter.edited()).toEqual({ departments: [], zones: [] });
});

it("‹ and › are disabled when the venue has one season", async () => {
  const model = painterModel();
  const { painter } = await mount({
    model: { ...model, seasons: model.seasons.filter(({ id }) => id === "winter") },
  });
  for (const test of ["previous-season", "next-season"])
    expect((chip(painter, test) as HTMLElementTagNameMap["wt-button"]).disabled).toBe(true);
});

it("a refresh that removes the open season drops its edits, says so in the header and moves to the season shown", async () => {
  const { painter } = await mount();
  await drag(painter, "3", 7 * 60, 9 * 60);
  expect(frame(painter).dirty).toBe(true);
  const navigations: unknown[] = [];
  painter.addEventListener("painter-navigate", (event) =>
    navigations.push((event as CustomEvent).detail),
  );
  const next = painterModel();
  painter.model = {
    ...next,
    seasons: next.seasons.filter(({ id }) => id !== "winter"),
    currentSeasonId: "spring",
  };
  await settle(painter);
  expect(frame(painter).heading).toBe("Spring: standard week");
  expect(frame(painter).shadowRoot!.querySelector("[role=status]")?.textContent).toBe(
    "Winter was removed; its changes were dropped.",
  );
  expect(frame(painter).dirty).toBe(false);
  expect(painter.edited()).toEqual({ departments: [], zones: [] });
  expect(navigations).toEqual([{ seasonId: "spring", departmentId: "d1", zoneId: null }]);
});

it("a refresh that removes an edited zone drops only that zone's edits, with a notice", async () => {
  const { painter } = await mount({ model: openOn(4) });
  await drag(painter, "3", 7 * 60, 9 * 60);
  await pick(painter, "zone:z2");
  await drag(painter, "4", 0, 3 * 60);
  await pick(painter, "d1");
  const next = openOn(4);
  const restaurant = next.departments[0]!;
  painter.model = {
    ...next,
    departments: [
      { ...restaurant, zones: restaurant.zones.filter(({ id }) => id !== "z2") },
      ...next.departments.slice(1),
    ],
  };
  await settle(painter);
  expect(frame(painter).notice).toBe("Terrace was removed; its changes were dropped.");
  expect(painter.edited()).toEqual({ departments: ["d1"], zones: [] });
  expect(frame(painter).dirty).toBe(true);
});

it("a refresh that makes an edited department inactive drops its edits, and nothing is left to save", async () => {
  const { painter } = await mount({ model: withBar() });
  await pick(painter, "d3");
  await drag(painter, "3", 7 * 60, 9 * 60);
  expect(frame(painter).dirty).toBe(true);
  const next = withBar();
  painter.model = {
    ...next,
    departments: next.departments.map((department) =>
      department.id === "d3" ? { ...department, active: false } : department,
    ),
  };
  await settle(painter);
  expect(frame(painter).notice).toBe("Bar is no longer active; its changes were dropped.");
  expect(painter.edited()).toEqual({ departments: [], zones: [] });
  expect(frame(painter).dirty).toBe(false);
  expect(frame(painter).heading).toBe("Winter: standard week");
  expect(grid(painter).days.get("1")).toEqual([
    { periodId: "p1", startsAt: "13:00", endsAt: "16:00" },
  ]);
});

it("paints each period chip's swatch in the period's palette colour", async () => {
  const { painter } = await mount();
  const swatch = chip(painter, "paint-p1")!.querySelector<HTMLElement>(".swatch")!;
  const probe = document.createElement("div");
  probe.style.background = "var(--wt-color-palette-green)";
  painter.shadowRoot!.append(probe);
  expect(getComputedStyle(swatch).backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
  expect(getComputedStyle(probe).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  probe.remove();
});

it("read-only: only ✕, no paint row, a grid that cannot paint, and the seasons and picker still move", async () => {
  painter = document.createElement("season-painter");
  const writes: Write[] = [];
  painter.api = painterApi(writes);
  painter.model = painterModel();
  painter.seasonId = "winter";
  painter.departmentId = "d1";
  painter.readOnly = true;
  painter.open = true;
  applyTokens(painter);
  document.body.append(painter);
  await settle(painter);
  const navigations: unknown[] = [];
  painter.addEventListener("painter-navigate", (event) =>
    navigations.push((event as CustomEvent).detail),
  );
  expect(frame(painter).readOnly).toBe(true);
  expect(grid(painter).readOnly).toBe(true);
  for (const test of ["hint", "paint-closed", "paint-p1", "edit-p1", "new-period"])
    expect(chip(painter, test)).toBeNull();
  expect(chip(painter, "paint-row")).toBeNull();
  expect(chip(painter, "owner-picker")).not.toBeNull();
  await drag(painter, "3", 120, 240);
  expect(painter.edited()).toEqual({ departments: [], zones: [] });
  chip(painter, "next-season")!.click();
  await settle(painter);
  await pick(painter, "zone:z2");
  expect(navigations).toEqual([
    { seasonId: "spring", departmentId: "d1", zoneId: null },
    { seasonId: "spring", departmentId: "d1", zoneId: "z2" },
  ]);
  expect(grid(painter).readOnly).toBe(true);
  expect(writes).toEqual([]);
});

it("a refresh that moves the current season keeps the season being painted and its edits", async () => {
  const { painter } = await mount();
  const navigations: unknown[] = [];
  painter.addEventListener("painter-navigate", (event) =>
    navigations.push((event as CustomEvent).detail),
  );
  chip(painter, "paint-p2")!.click();
  await settle(painter);
  await drag(painter, "3", 14 * 60, 17 * 60);
  painter.model = { ...painterModel(), currentSeasonId: "spring" };
  await settle(painter);
  expect(frame(painter).heading).toBe("Winter: standard week");
  expect(grid(painter).days.get("3")).toEqual([
    { periodId: "p2", startsAt: "20:00", endsAt: "23:00" },
  ]);
  expect(painter.edited()).toEqual({ departments: ["d1"], zones: [] });
  expect(navigations).toEqual([]);
});

const editorOf = (el: SeasonPainter) => el.shadowRoot!.querySelector("period-dialog");
async function openEditor(painter: SeasonPainter, test: string) {
  chip(painter, test)!.click();
  await settle(painter);
  const editor = editorOf(painter)!;
  await editor.updateComplete;
  expect(editor.shadowRoot!.querySelector("wt-modal")!.open).toBe(true);
  return editor;
}
async function cancelEditor(
  painter: SeasonPainter,
  editor: HTMLElementTagNameMap["period-dialog"],
) {
  const closed = new Promise((resolve) => editor.addEventListener("period-close", resolve));
  editor.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!.click();
  await closed;
  await settle(painter);
}

it("cancelling the period dialog creates nothing, keeps the painting, and + New period opens a fresh dialog", async () => {
  const { painter, writes } = await mount();
  chip(painter, "paint-p2")!.click();
  await settle(painter);
  await drag(painter, "3", 14 * 60, 17 * 60);
  const first = await openEditor(painter, "new-period");
  await cancelEditor(painter, first);
  expect(editorOf(painter)).toBeNull();
  const second = await openEditor(painter, "new-period");
  expect(second).not.toBe(first);
  expect(second.period).toBeUndefined();
  await cancelEditor(painter, second);
  const third = await openEditor(painter, "edit-p1");
  expect(third.period?.id).toBe("p1");
  expect(writes).toEqual([]);
  expect(grid(painter).days.get("3")).toEqual([
    { periodId: "p2", startsAt: "20:00", endsAt: "23:00" },
  ]);
  expect(frame(painter).dirty).toBe(true);
});

it("a save from an earlier, closed period dialog writes nothing and leaves the open dialog alone", async () => {
  const { painter, writes } = await mount();
  const earlier = await openEditor(painter, "edit-p1");
  await cancelEditor(painter, earlier);
  const current = await openEditor(painter, "new-period");
  earlier.dispatchEvent(
    new CustomEvent("period-save", {
      detail: { periodId: "p1", input: { name: "Brunch" } },
      bubbles: true,
      composed: true,
    }),
  );
  await settle(painter);
  expect(writes).toEqual([]);
  expect(editorOf(painter)).toBe(current);
  expect(current.busy).toBe(false);
});

it("a refresh that removes the open season of a clean painter moves on without a notice", async () => {
  const { painter } = await mount();
  const next = painterModel();
  painter.model = {
    ...next,
    seasons: next.seasons.filter(({ id }) => id !== "winter"),
    currentSeasonId: "spring",
  };
  await settle(painter);
  expect(frame(painter).heading).toBe("Spring: standard week");
  expect(frame(painter).notice).toBe("");
  expect(frame(painter).dirty).toBe(false);
});

/** Restaurant as the demo venue has it: a long name, six zones and four periods. */
function busyRestaurant() {
  const model = painterModel();
  const restaurant = model.departments[0]!;
  const zone = restaurant.zones[0]!;
  const period = restaurant.periods[0]!;
  return {
    ...model,
    departments: [
      {
        ...restaurant,
        name: "Restaurant and bar",
        zones: [
          ...restaurant.zones,
          { ...zone, id: "z5", name: "Garden terrace" },
          { ...zone, id: "z6", name: "Courtyard tables" },
          { ...zone, id: "z3", name: "Downstairs bar" },
          { ...zone, id: "z4", name: "Upstairs bar" },
        ],
        periods: [
          ...restaurant.periods,
          { ...period, id: "p3", name: "Breakfast", colour: "amber" as const },
          { ...period, id: "p4", name: "Afternoon", colour: "blue" as const },
        ],
      },
      ...model.departments.slice(1),
    ],
  };
}
const overlap = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe.each(["en", "es"] as const)("the bar (%s)", (locale) => {
  it("keeps the day list above Save and the controls on screen at 390px", async () => {
    setLocale(locale);
    const { painter } = await mount({ model: busyRestaurant() });
    try {
      await page.viewport(390, 844);
      const root = painter.shadowRoot!;
      await expect.poll(() => root.querySelector("painter-day-list")).toBeTruthy();
      const bar = frame(painter).shadowRoot!;
      const body = bar.querySelector("wt-modal")!.shadowRoot!.querySelector(".body")!;
      expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
      const save = bar.querySelector("[data-test=save]")!.getBoundingClientRect();
      expect(bar.querySelector("[data-test=cancel]")!.getBoundingClientRect().left).toBeLessThan(
        30,
      );
      expect(save.top).toBeGreaterThanOrEqual(
        root.querySelector("painter-day-list")!.getBoundingClientRect().bottom,
      );
      for (const control of [
        chip(painter, "season"),
        picker(painter),
        chip(painter, "add-hours"),
        ...bar.querySelectorAll("[data-test=cancel],[data-test=save],[data-test=dismiss]"),
      ]) {
        const bounds = control!.getBoundingClientRect();
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThanOrEqual(390);
      }
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("at 720px fits the controls and gives the grid the space below the new rows", async () => {
    const old = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(720, 844);
      setLocale(locale);
      const { painter } = await mount({ model: busyRestaurant() });
      for (const zone of [undefined, "zone:z2"]) {
        if (zone) await pick(painter, zone);
        const bar = frame(painter).shadowRoot!;
        const body = bar
          .querySelector("wt-modal")!
          .shadowRoot!.querySelector<HTMLElement>(".body")!;
        expect(body.scrollWidth, "nothing in the painter scrolls sideways").toBeLessThanOrEqual(
          body.clientWidth,
        );
        for (const test of ["dismiss", "cancel", "save"]) {
          const box = bar.querySelector(`[data-test=${test}]`)!.getBoundingClientRect();
          expect(box.left, test).toBeGreaterThanOrEqual(0);
          expect(box.right, test).toBeLessThanOrEqual(720);
        }
        const shown = [chip(painter, "season")!, picker(painter)].map((el) =>
          el.getBoundingClientRect(),
        );
        for (const [i, box] of shown.entries()) {
          expect(box.left, `item ${i}`).toBeGreaterThanOrEqual(0);
          expect(box.right, `item ${i}`).toBeLessThanOrEqual(720);
          for (const other of shown.slice(i + 1))
            expect(overlap(box, other), `item ${i} overlaps another`).toBe(false);
        }
        const ownerRows = chip(painter, "owner-picker")!;
        const zoneStrip = ownerRows.querySelector<HTMLElement>('[role="group"]')!;
        const lastZone = chip(painter, "zone-z4")!;
        expect(zoneStrip.scrollWidth).toBeGreaterThan(zoneStrip.clientWidth);
        picker(painter).focus();
        lastZone.focus();
        expect(painter.shadowRoot!.activeElement).toBe(lastZone);
        await expect
          .poll(() => lastZone.getBoundingClientRect().right)
          .toBeLessThanOrEqual(zoneStrip.getBoundingClientRect().right);
        const gridBox = grid(painter).getBoundingClientRect();
        expect(gridBox.top).toBeGreaterThan(ownerRows.getBoundingClientRect().bottom);
        const save = bar.querySelector('[data-test="save"]')!.getBoundingClientRect();
        expect(save.bottom).toBeLessThanOrEqual(gridBox.top);
        expect(gridBox.height + ownerRows.getBoundingClientRect().height).toBeGreaterThan(
          body.clientHeight / 2,
        );
      }
    } finally {
      await page.viewport(old[0]!, old[1]!);
    }
  });
});

it("on a narrow grid reveals the chosen zone and signals more zones at the edge", async () => {
  const old = [window.innerWidth, window.innerHeight];
  try {
    await page.viewport(720, 844);
    const { painter } = await mount({ model: busyRestaurant(), zoneId: "z3" });
    const strip = chip(painter, "zone-z3")!.parentElement!;
    const visible = () => {
      const chosen = chip(painter, "zone-z3")!.getBoundingClientRect();
      const bounds = strip.getBoundingClientRect();
      return chosen.left >= bounds.left && chosen.right <= bounds.right;
    };
    await expect.poll(visible).toBe(true);
    expect(strip.scrollLeft).toBeGreaterThan(0);
    expect(getComputedStyle(strip).maskImage).not.toBe("none");
    const next = chip(painter, "zone-z4")!.getBoundingClientRect();
    expect(strip.getBoundingClientRect().right - next.left).toBeGreaterThanOrEqual(28);
  } finally {
    await page.viewport(old[0]!, old[1]!);
  }
});

it("keeps a manually scrolled zone row in place when paint changes a caption", async () => {
  const old = [window.innerWidth, window.innerHeight];
  try {
    await page.viewport(720, 844);
    const { painter } = await mount({ model: busyRestaurant(), zoneId: "z3" });
    const zone = chip(painter, "zone-z3")!;
    const strip = zone.parentElement!;
    await expect.poll(() => strip.scrollLeft).toBeGreaterThan(0);
    strip.scrollLeft = 0;
    await drag(painter, "1", 9 * 60, 10 * 60);
    expect(zone.textContent).toContain("closes 15:00");
    expect(strip.scrollLeft).toBe(0);
  } finally {
    await page.viewport(old[0]!, old[1]!);
  }
});

it("at 1280×900 the grid fills the space under the paint row, still showing the whole day", async () => {
  const old = [window.innerWidth, window.innerHeight];
  try {
    await page.viewport(1280, 900);
    const { painter } = await mount();
    const slot = grid(painter).getBoundingClientRect();
    const scroll = grid(painter).shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    const ownerRows = chip(painter, "owner-picker")!.getBoundingClientRect();
    const paint = chip(painter, "paint-row")!.getBoundingClientRect();
    expect(ownerRows.bottom).toBeLessThanOrEqual(paint.top);
    expect(slot.top).toBeGreaterThanOrEqual(paint.bottom);
    expect(slot.height + ownerRows.height).toBeGreaterThan(600);
    expect(Math.abs(scroll.getBoundingClientRect().bottom - slot.bottom)).toBeLessThan(1);
    expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight);
  } finally {
    await page.viewport(old[0]!, old[1]!);
  }
});

it("at 1280×900 the week's seven days fit side by side, with no edge faded", async () => {
  const old = [window.innerWidth, window.innerHeight];
  try {
    await page.viewport(1280, 900);
    const { painter } = await mount();
    const scroll = grid(painter).shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(grid(painter).columns).toHaveLength(7);
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
    expect(grid(painter).hasAttribute("data-overflow")).toBe(false);
    expect(getComputedStyle(scroll).maskImage).toBe("none");
  } finally {
    await page.viewport(old[0]!, old[1]!);
  }
});

it("a refresh that removes two edited zones names both in one notice", async () => {
  const { painter } = await mount({ model: openOn(3, 4) });
  await pick(painter, "zone:z1");
  await drag(painter, "3", 0, 3 * 60);
  await pick(painter, "zone:z2");
  await drag(painter, "4", 0, 3 * 60);
  await pick(painter, "d1");
  expect(painter.edited()).toEqual({ departments: [], zones: ["z1", "z2"] });
  const next = openOn(3, 4);
  painter.model = {
    ...next,
    departments: [{ ...next.departments[0]!, zones: [] }, ...next.departments.slice(1)],
  };
  await settle(painter);
  expect(frame(painter).notice).toBe(
    "Dining room and Terrace were removed; their changes were dropped.",
  );
  expect(painter.edited()).toEqual({ departments: [], zones: [] });
  expect(frame(painter).dirty).toBe(false);
});

it("a department id the venue does not hold shows its first active department", async () => {
  const { painter } = await mount({ model: withBar() });
  painter.departmentId = "gone";
  await settle(painter);
  expect(picker(painter).value).toBe("d1");
  expect(grid(painter).days.get("1")).toEqual([
    { periodId: "p1", startsAt: "13:00", endsAt: "16:00" },
  ]);
  expect(grid(painter).chosen).toBe("p1");
});

it("a refresh that leaves no active department draws nothing and navigates to no department", async () => {
  const { painter } = await mount();
  const navigations: unknown[] = [];
  painter.addEventListener("painter-navigate", (event) =>
    navigations.push((event as CustomEvent).detail),
  );
  const next = painterModel();
  painter.model = {
    ...next,
    departments: next.departments.map((department) => ({ ...department, active: false })),
  };
  await painter.updateComplete;
  expect(painter.shadowRoot!.querySelector("painter-frame")).toBeNull();
  expect(navigations).toEqual([{ seasonId: "winter", departmentId: "", zoneId: null }]);
});

it("a department with no periods opens with Closed chosen", async () => {
  const model = withBar();
  const { painter } = await mount({
    model: {
      ...model,
      departments: model.departments.map((department) =>
        department.id === "d3" ? { ...department, periods: [] } : department,
      ),
    },
  });
  await pick(painter, "d3");
  expect(grid(painter).chosen).toBeNull();
  expect(choiceButton(chip(painter, "paint-closed")!).getAttribute("aria-pressed")).toBe("true");
  expect(chip(painter, "paint-q1")).toBeNull();
  grid(painter).shadowRoot!.querySelector<HTMLElement>(".day")!.click();
  await painter.updateComplete;
  expect(chip(painter, "apply-hours")!.hasAttribute("disabled")).toBe(true);
});

it("with one season, ‹ and › activated by script stay on the season and navigate nowhere", async () => {
  const model = painterModel();
  const { painter } = await mount({
    model: { ...model, seasons: model.seasons.filter(({ id }) => id === "winter") },
  });
  const navigations: unknown[] = [];
  painter.addEventListener("painter-navigate", (event) =>
    navigations.push((event as CustomEvent).detail),
  );
  await drag(painter, "3", 7 * 60, 9 * 60);
  chip(painter, "previous-season")!.click();
  chip(painter, "next-season")!.click();
  await settle(painter);
  expect(frame(painter).heading).toBe("Winter: standard week");
  expect(navigations).toEqual([]);
  expect(painter.edited()).toEqual({ departments: ["d1"], zones: [] });
});

it("✎ and + New period do nothing while a period dialog is open", async () => {
  const { painter } = await mount();
  const editor = await openEditor(painter, "edit-p1");
  chip(painter, "edit-p2")!.click();
  chip(painter, "new-period")!.click();
  await settle(painter);
  expect(editorOf(painter)).toBe(editor);
  expect(editor.period?.id).toBe("p1");
});

/** Opens ✎ Lunch, renames it Brunch and submits; the PATCH is answered by `answer`. */
async function renameLunch(painter: SeasonPainter, answer: () => unknown) {
  const writes: Write[] = [];
  painter.api = painterApi(writes, answer);
  const reread = vi.spyOn(painter.api, "rereadWatches");
  const editor = await openEditor(painter, "edit-p1");
  editor
    .shadowRoot!.querySelector("[name=name]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Brunch" }, bubbles: true, composed: true }),
    );
  await editor.updateComplete;
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-period]")!.click();
  await expect.poll(() => writes.length).toBe(1);
  return { editor, writes, reread };
}

it("✎ saving a period closes the dialog, rereads, and keeps that period chosen", async () => {
  const { painter } = await mount();
  const { writes, reread } = await renameLunch(painter, () => ({}));
  await expect.poll(() => editorOf(painter)).toBeNull();
  expect(writes[0]).toMatchObject({
    url: "/management-api/venue-service/menu-periods/p1",
    method: "PATCH",
  });
  expect(writes[0]!.body).toMatchObject({ name: "Brunch" });
  expect(reread).toHaveBeenCalledTimes(1);
  expect(grid(painter).chosen).toBe("p1");
});

it("closing the period dialog while its save is in flight keeps it open until the save lands", async () => {
  const { painter } = await mount();
  let answer!: () => void;
  const { editor } = await renameLunch(
    painter,
    () => new Promise<void>((resolve) => (answer = resolve)),
  );
  await expect.poll(() => editor.busy).toBe(true);
  editor.dispatchEvent(new CustomEvent("period-close", { bubbles: true, composed: true }));
  await settle(painter);
  expect(editorOf(painter)).toBe(editor);
  answer();
  await expect.poll(() => editorOf(painter)).toBeNull();
});

it("a period save refused after the painter left the page puts no refusal on the dialog", async () => {
  const { painter } = await mount();
  let refuse!: (error: unknown) => void;
  const late = new Promise((_, reject) => (refuse = reject));
  const { editor, reread } = await renameLunch(painter, () => late);
  painter.remove();
  refuse({ code: "menu_period.name_taken" });
  await late.catch(() => undefined);
  await editor.updateComplete;
  expect(editor.refusal).toBeUndefined();
  expect(reread).not.toHaveBeenCalled();
});

it("a period the live model no longer lists leaves the draft, which is clean when that was its only edit", async () => {
  const { painter } = await mount();
  await drag(painter, "3", 120, 240);
  expect(grid(painter).days.get("3")).toEqual([
    { periodId: "p1", startsAt: "08:00", endsAt: "10:00" },
  ]);
  expect(painter.edited()).toEqual({ departments: ["d1"], zones: [] });
  const next = painterModel();
  const restaurant = next.departments[0]!;
  restaurant.periods = restaurant.periods.filter(({ id }) => id !== "p1");
  (restaurant.seasonWeeks[1]!.week[1]!.slots as unknown[]).splice(0, 1);
  painter.model = next;
  await settle(painter);
  expect(grid(painter).days.get("3")).toEqual([]);
  expect(grid(painter).days.get("1")).toEqual([]);
  expect(painter.edited()).toEqual({ departments: [], zones: [] });
});

describe("the band in what the painter edits", () => {
  const drawn = (el: SeasonPainter) => frame(el).shadowRoot!.querySelector<HTMLElement>(".band")!;
  function painted(el: SeasonPainter, value: string) {
    const probe = document.createElement("span");
    probe.style.backgroundColor = value;
    frame(el).append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  }

  it("the band takes the season's stored colour, and follows the painter to another season", async () => {
    const { painter } = await mount();
    expect(frame(painter).band).toBe("blue");
    expect(getComputedStyle(drawn(painter)).backgroundColor).toBe(
      painted(painter, "var(--wt-color-station-blue-dot)"),
    );
    painter.seasonId = "spring";
    await settle(painter);
    expect(frame(painter).band).toBe("green");
    expect(getComputedStyle(drawn(painter)).backgroundColor).toBe(
      painted(painter, "var(--wt-color-station-green-dot)"),
    );
  });

  it("the band is the colour the season stores, not one fixed per season", async () => {
    const model = painterModel();
    const { painter } = await mount({
      model: {
        ...model,
        seasons: model.seasons.map((season) =>
          season.id === "winter" ? { ...season, colour: "purple" } : season,
        ),
      },
    });
    expect(frame(painter).band).toBe("purple");
    expect(getComputedStyle(drawn(painter)).backgroundColor).toBe(
      painted(painter, "var(--wt-color-station-purple-dot)"),
    );
  });

  it("a viewer sees the band too", async () => {
    painter = document.createElement("season-painter");
    painter.api = painterApi([]);
    painter.model = painterModel();
    painter.seasonId = "winter";
    painter.departmentId = "d1";
    painter.readOnly = true;
    painter.open = true;
    applyTokens(painter);
    document.body.append(painter);
    await settle(painter);
    expect(frame(painter).band).toBe("blue");
    expect(drawn(painter).getBoundingClientRect().height).toBeGreaterThan(0);
  });
});

it("✎ opens the period dialog with the department's Floor plan field", async () => {
  painter = document.createElement("season-painter");
  painter.api = painterApi([], () => ({}), painterFloorPlans);
  painter.model = painterModel();
  painter.seasonId = "winter";
  painter.departmentId = "d1";
  painter.open = true;
  applyTokens(painter);
  document.body.append(painter);
  await settle(painter);
  chip(painter, "edit-p1")!.click();
  await settle(painter);
  const dialog = painter.shadowRoot!.querySelector("period-dialog")!;
  await expect.poll(() => dialog.shadowRoot!.querySelector("[name=floorPlanSetId]")).not.toBeNull();
  const plan =
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=floorPlanSetId]",
    )!;
  expect(plan.options.map((option) => option.label)).toEqual(["Inherit: House", "House", "Late"]);
});

it("reads one day at a time on a phone, including gaps and zone closures, without editing", async () => {
  const previous = [window.innerWidth, window.innerHeight] as const;
  const { painter } = await mount({
    model: withDays(painterModel(), "d1", {
      1: [slot("p1", "13:00", "16:00"), slot("p2", "19:00", "01:00")],
      2: [slot("p1", "12:00", "18:00")],
    }),
  });
  try {
    await page.viewport(390, 844);
    painter.readOnly = true;
    await painter.updateComplete;
    const root = painter.shadowRoot!;
    const strip = () => root.querySelector("painter-day-strip");
    const list = () => root.querySelector("painter-day-list")!;
    await expect.poll(() => strip()?.days.length).toBe(7);
    expect(root.querySelector("paint-grid")).toBeNull();
    expect(chip(painter, "week-summary")).toBeNull();
    const footer = frame(painter).shadowRoot!.querySelector(".footer");
    expect(footer?.textContent?.trim()).toBe("Close");
    expect
      .soft(footer!.querySelector("wt-button")!.getBoundingClientRect().width)
      .toBeLessThan(150);
    expect(footer!.querySelector('[data-test="save"]')).toBeNull();
    expect(strip()!.days[0]!.name).toContain("Monday");
    expect(strip()!.days[0]!.blocks[1]).toMatchObject({ start: 780, end: 1140, colour: "red" });
    expect(list().rows.map(({ name, times }) => [name, times])).toEqual([
      ["Lunch", "13:00–16:00"],
      ["Closed", "16:00–19:00"],
      ["Dinner", "19:00–01:00"],
    ]);
    const days = strip()!.shadowRoot!.querySelectorAll("wt-choice-tile");
    days[1]!.click();
    await painter.updateComplete;
    const area = root.querySelector("wt-combobox")!;
    expect.soft(area.options[1]?.description).toBeUndefined();
    expect(area.options.map(({ value }) => value)).toEqual(["d1", "zone:z1", "zone:z2"]);
    await userEvent.click(area.shadowRoot!.querySelector("button")!);
    expect(
      [...area.shadowRoot!.querySelectorAll('[role="option"]')].map((row) =>
        row.textContent?.trim(),
      ),
    ).toEqual([
      "Restaurant",
      expect.stringContaining("Dining room"),
      expect.stringContaining("Terrace"),
    ]);
    await userEvent.keyboard("{Escape}");
    expect(area.options.map(({ depth }) => depth ?? 0)).toEqual([0, 1, 1]);
    area.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "zone:z2" } }));
    await painter.updateComplete;
    expect(list().rows.map(({ name, times }) => [name, times])).toEqual([
      ["Lunch", "12:00–15:00"],
      ["Closed", "15:00–17:00"],
      ["Lunch", "17:00–18:00"],
    ]);
    expect(list().shadowRoot!.querySelector("button")).toBeNull();
    days[2]!.click();
    await painter.updateComplete;
    expect(list().shadowRoot!.querySelector("i")).toBeNull();
    expect(list().shadowRoot!.textContent!.trim()).toBe("Closed");
    await page.viewport(844, 390);
    await expect.poll(() => strip()?.selected).toBe("3");
    await page.viewport(768, 900);
    await expect.poll(() => grid(painter)?.readOnly).toBe(true);
    expect(painter.zoneId).toBe("z2");
  } finally {
    await page.viewport(...previous);
  }
});

it("previews only the part of Dinner replaced by Lunch and deletes the extended Lunch from the draft", async () => {
  const { painter, writes } = await mount({
    model: withDays(painterModel(), "d1", {
      1: [slot("p1", "13:00", "16:00"), slot("p2", "16:00", "20:00")],
    }),
  });
  const edit = async () => {
    grid(painter)
      .shadowRoot!.querySelector<HTMLButtonElement>('button[data-starts="13:00"]')!
      .click();
    await painter.updateComplete;
    const modal = painter.shadowRoot!.querySelector("wt-modal");
    expect(modal?.heading).toBe("Change hours on Monday");
    return modal!;
  };
  const modal = await edit();
  expect(chip(painter, "delete-hours")!.slot).toBe("cancel");
  const end = modal.querySelector('[name="to"]')!;
  const change = (value: string) =>
    end.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  change("12:00");
  await painter.updateComplete;
  expect(
    modal.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=apply-hours]")!.disabled,
  ).toBe(true);
  change("17:00");
  await painter.updateComplete;
  expect(modal.textContent).toContain("Replaces Dinner 16:00–17:00");
  chip(painter, "apply-hours")!.click();
  await settle(painter);
  expect(grid(painter).days.get("1")).toEqual([
    slot("p1", "13:00", "17:00"),
    slot("p2", "17:00", "20:00"),
  ]);
  await edit();
  chip(painter, "delete-hours")!.click();
  await settle(painter);
  expect(grid(painter).days.get("1")).toEqual([slot("p2", "17:00", "20:00")]);
  await expect
    .poll(() => grid(painter).shadowRoot!.activeElement?.getAttribute("data-starts"))
    .toBe("17:00");
  expect(writes).toEqual([]);
});

it("changes a zone closure without offering a department period", async () => {
  const { painter } = await mount({
    model: withDays(painterModel(), "d1", { 2: [slot("p1", "13:00", "18:00")] }),
    zoneId: "z2",
  });
  grid(painter)
    .shadowRoot!.querySelector<HTMLButtonElement>('button[data-starts="15:00"]')!
    .click();
  await painter.updateComplete;
  const modal = painter.shadowRoot!.querySelector("wt-modal");
  expect(modal?.heading).toBe("Change closed hours on Tuesday");
  expect(modal!.querySelector('[name="period"]')).toBeNull();
  modal!
    .querySelector('[name="from"]')!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "16:00" } }));
  await painter.updateComplete;
  chip(painter, "apply-hours")!.click();
  await settle(painter);
  expect(grid(painter).days.get("2")).toEqual([
    { periodId: null, startsAt: "16:00", endsAt: "17:00" },
  ]);
});

it("fills a phone gap with the selected period and keeps edits local until Save", async () => {
  const { painter, writes } = await mount({
    initialPeriodId: "p2",
    model: withDays(painterModel(), "d1", {
      1: [slot("p1", "13:00", "16:00"), slot("p2", "19:00", "01:00")],
    }),
  });
  try {
    await page.viewport(390, 844);
    const root = painter.shadowRoot!;
    const rows = () =>
      root.querySelector("painter-day-list")?.shadowRoot?.querySelectorAll("button");
    await expect.poll(() => rows()?.length).toBe(3);
    const help = root.querySelector("wt-help-tooltip");
    setHelpMode(true);
    await help!.updateComplete;
    const week = root.querySelector(".phone-week")!;
    expect(week.scrollWidth).toBe(week.clientWidth);
    expect(help?.textContent).toContain("Press a time");
    expect(help?.guideHref).toBe("/help/en/opening-hours#seasons");
    expect(chip(painter, "period-saved")?.textContent).toContain("Dinner is saved.");
    rows()![1]!.click();
    await painter.updateComplete;
    const modal = root.querySelector("wt-modal")!;
    expect(modal.heading).toBe("Add hours on Monday");
    expect([...modal.querySelectorAll("wt-combobox")].map((c) => c.value)).toEqual([
      "p2",
      "16:00",
      "19:00",
    ]);
    expect(chip(painter, "delete-hours")).toBeNull();
    chip(painter, "apply-hours")!.click();
    await painter.updateComplete;
    expect(rows()![1]!.textContent).toContain("16:00–01:00");
    await expect.poll(() => rows()![1]!.matches(":focus")).toBe(true);
    expect(chip(painter, "period-saved")).toBeNull();
    rows()![0]!.click();
    await painter.updateComplete;
    expect(root.querySelector("wt-modal")!.heading).toBe("Change hours on Monday");
    chip(painter, "delete-hours")!.click();
    await painter.updateComplete;
    expect(rows()?.length).toBe(1);
    expect(writes).toEqual([]);
  } finally {
    await page.viewport(1280, 900);
  }
});

it("opens the whole zone closure from a clipped phone row and offers Add only on open days", async () => {
  const { painter } = await mount({
    zoneId: "z2",
    model: withDays(painterModel(), "d1", { 1: [], 2: [slot("p1", "16:00", "18:00")] }),
  });
  try {
    await page.viewport(360, 800);
    const root = painter.shadowRoot!;
    await expect.poll(() => root.querySelector("painter-day-strip")?.selected).toBe("1");
    expect(chip(painter, "add-hours")).toBeNull();
    root
      .querySelector("painter-day-strip")!
      .shadowRoot!.querySelectorAll("wt-choice-tile")[1]!
      .click();
    await painter.updateComplete;
    expect(chip(painter, "add-hours")?.textContent).toContain("Add closed hours");
    const rows = root.querySelector("painter-day-list")!.shadowRoot!.querySelectorAll("button");
    expect(rows.length).toBe(1);
    expect(rows[0]!.textContent).toContain("16:00–17:00");
    rows[0]!.click();
    await painter.updateComplete;
    expect(root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=from]")!.value).toBe(
      "15:00",
    );
    chip(painter, "delete-hours")!.click();
    await painter.updateComplete;
    chip(painter, "add-hours")!.click();
    await painter.updateComplete;
    expect(
      [...root.querySelectorAll<HTMLElementTagNameMap["wt-combobox"]>("wt-modal wt-combobox")].map(
        (c) => c.value,
      ),
    ).toEqual(["17:00", "18:00"]);
    expect(root.querySelector("wt-modal")!.heading).toBe("Add closed hours on Tuesday");
    expect(root.querySelector("[name=period]")).toBeNull();
    chip(painter, "apply-hours")!.click();
    await painter.updateComplete;
    expect(root.querySelector("painter-day-list")!.rows.at(-1)!.striped).toBe(true);
  } finally {
    await page.viewport(1280, 900);
  }
});

async function openLunchHours() {
  const view = await mount();
  const root = view.painter.shadowRoot!;
  grid(view.painter)
    .shadowRoot!.querySelector<HTMLButtonElement>('button[data-starts="13:00"]')!
    .click();
  await view.painter.updateComplete;
  const modal = root.querySelector("wt-modal")!;
  return { ...view, root, modal, period: modal.querySelector("wt-combobox")! };
}

it("edits the selected period from hours and hides the pencil for Closed", async () => {
  const { painter, root, modal, period } = await openLunchHours();
  period.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "" } }));
  await painter.updateComplete;
  expect(modal.querySelector("a")).toBeNull();
  period.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "p2" } }));
  await painter.updateComplete;
  const pencil = modal.querySelector("a");
  expect(pencil?.querySelector('wt-icon[name="pencil"]')).toBeTruthy();
  expect(pencil?.getAttribute("aria-label")).toBe("Edit Dinner");
  pencil!.click();
  await painter.updateComplete;
  expect(root.querySelector("period-dialog")?.period?.id).toBe("p2");
});

it("returns from Add period with the new period and the hours still staged", async () => {
  const { painter, writes, root, modal, period } = await openLunchHours();
  modal
    .querySelector("[name=to]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "18:00" } }));
  await painter.updateComplete;
  const action = period.options.find((o) => o.action);
  expect(action?.label).toBe("Add period…");
  period.dispatchEvent(new CustomEvent("wt-combobox-action", { detail: { value: action!.value } }));
  await painter.updateComplete;
  const editor = root.querySelector("period-dialog")!;
  await editor.updateComplete;
  const submit = editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-period]")!;
  expect(submit.textContent!.trim()).toBe("Save");
  for (const [name, value] of [
    ["name", "Brunch"],
    ["menuId", "m1"],
  ])
    editor
      .shadowRoot!.querySelector(`[name=${name}]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
  await editor.updateComplete;
  submit.click();
  await expect.poll(() => root.querySelector("period-dialog")).toBeNull();
  const next = painterModel();
  const dep = next.departments[0]!;
  dep.periods = [
    ...dep.periods,
    { ...dep.periods[0]!, id: "p-new", name: "Brunch", colour: "blue" },
  ];
  painter.model = next;
  await settle(painter);
  expect(period.value).toBe("p-new");
  expect(frame(painter).dirty).toBe(false);
  chip(painter, "apply-hours")!.click();
  await settle(painter);
  expect(grid(painter).days.get("1")).toEqual([slot("p-new", "13:00", "18:00")]);
  expect(writes.map((w) => w.url)).toEqual([
    "/management-api/venue-service/departments/d1/menu-periods",
  ]);
});

it("copies Monday to a ticked phone day and clears Monday alone", async () => {
  const { painter, writes } = await mount();
  try {
    await page.viewport(390, 844);
    const root = painter.shadowRoot!;
    const strip = () => root.querySelector("painter-day-strip");
    await expect.poll(() => strip()?.days.length).toBe(7);
    const menu = root.querySelectorAll(".day-heading wt-row-actions wt-button");
    expect([...menu].map((b) => b.textContent?.trim())).toEqual(["Copy to…", "Clear"]);
    (menu[0] as HTMLElement).click();
    await painter.updateComplete;
    const popup = root.querySelector("wt-modal")!;
    expect(popup?.heading).toBe("Copy Monday to");
    expect(popup.querySelector('wt-form-actions [slot="cancel"]')).toBeTruthy();
    const copy = popup.querySelectorAll("wt-button")[1]!;
    expect(copy.disabled).toBe(true);
    popup.querySelector<HTMLInputElement>("[name=copyTo-2]")!.click();
    await painter.updateComplete;
    expect(copy.disabled).toBe(false);
    copy.click();
    await painter.updateComplete;
    expect(strip()!.days[1]!.name).toContain("Lunch 13:00–16:00");
    (menu[1] as HTMLElement).click();
    await painter.updateComplete;
    expect(strip()!.days[0]!.name).toContain("Closed");
    expect(strip()!.days[1]!.name).toContain("Lunch 13:00–16:00");
    expect(strip()!.days[2]!.name).toContain("Closed");
    expect(frame(painter).dirty).toBe(true);
    expect(writes).toEqual([]);
  } finally {
    await page.viewport(1280, 900);
  }
});

it("opens the quarter clicked on an empty day with the selected period", async () => {
  const { painter } = await mount({ initialPeriodId: "p2" });
  const day = grid(painter).shadowRoot!.querySelector('.day[data-column="3"]')!;
  const box = day.getBoundingClientRect();
  day
    .querySelector(".all-closed")!
    .dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: box.top + box.height * (430 / 1440) }),
    );
  await painter.updateComplete;
  const dialog = painter.shadowRoot!.querySelector("wt-modal");
  expect(dialog?.heading).toBe("Add hours on Wednesday");
  expect([...dialog!.querySelectorAll("wt-combobox")].map((c) => c.value)).toEqual([
    "p2",
    "13:00",
    "13:15",
  ]);
  chip(painter, "apply-hours")!.click();
  await settle(painter);
  expect(grid(painter).days.get("3")).toEqual([slot("p2", "13:00", "13:15")]);
});

it("lets a tablet swipe scroll and paints only after holding", async () => {
  const { painter } = await mount();
  const day = grid(painter).shadowRoot!.querySelector<HTMLElement>('.day[data-column="3"]')!;
  const box = day.getBoundingClientRect();
  const point = (type: string, hour: number) =>
    day.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        pointerType: "touch",
        pointerId: 7,
        clientY: box.top + (box.height * hour) / 24,
      }),
    );
  const scrollAllowed = () => day.dispatchEvent(new Event("touchmove", { cancelable: true }));
  point("pointerdown", 7);
  point("pointermove", 9);
  expect(scrollAllowed()).toBe(true);
  point("pointerup", 9);
  await settle(painter);
  expect(painter.edited().departments).toEqual([]);
  expect(getComputedStyle(day).touchAction).not.toBe("none");
  point("pointerdown", 7);
  await new Promise((resolve) => setTimeout(resolve, 550));
  point("pointermove", 9);
  expect(scrollAllowed()).toBe(false);
  point("pointerup", 9);
  await settle(painter);
  expect(scrollAllowed()).toBe(true);
  expect(grid(painter).days.get("3")).toEqual([slot("p1", "13:00", "15:00")]);
});

it("resizes both ends of Lunch without painting the selected Dinner", async () => {
  const { painter } = await mount({ model: openOn(3), initialPeriodId: "p2" });
  const day = grid(painter).shadowRoot!.querySelector<HTMLElement>('.day[data-column="3"]')!;
  for (const [edge, hours] of [
    ["start", 1],
    ["end", -2],
  ] as const) {
    const block = day.querySelector("button")!;
    await userEvent.hover(block);
    const handle = block.querySelector<HTMLElement>(`[data-edge="${edge}"]`);
    expect(handle?.checkVisibility({ checkOpacity: true })).toBe(true);
    expect(parseFloat(getComputedStyle(block).paddingTop)).toBeGreaterThanOrEqual(6);
    const y = handle!.getBoundingClientRect().top;
    const height = day.getBoundingClientRect().height;
    const point = (type: string, clientY: number) =>
      handle!.dispatchEvent(
        new PointerEvent(type, { bubbles: true, composed: true, pointerId: 7, clientY }),
      );
    point("pointerdown", y);
    point("pointermove", y + (hours * height) / 24);
    await grid(painter).updateComplete;
    expect(day.querySelector(".preview")?.textContent).toContain("Lunch");
    if (edge === "start") {
      painter.model = openOn(3);
      await settle(painter);
    }
    point("pointerup", y + (hours * height) / 24);
    await settle(painter);
  }
  expect(grid(painter).days.get("3")).toEqual([slot("p1", "07:00", "10:00")]);
});

it.each(["es", "ca-ES", "ca-ES-valencia"] as const)(
  "distinguishes all seven days in the %s phone strip",
  async (locale) => {
    const previous = [innerWidth, innerHeight] as const;
    try {
      setLocale(locale);
      const { painter } = await mount();
      await page.viewport(360, 800);
      const strip = () => painter.shadowRoot!.querySelector("painter-day-strip");
      await expect.poll(() => strip()?.days.length).toBe(7);
      expect(new Set(strip()!.days.map((day) => day.label)).size).toBe(7);
    } finally {
      await page.viewport(...previous);
    }
  },
);

it("paints from an existing block when a held finger moves onto the day", async () => {
  const { painter } = await mount({ initialPeriodId: "p2" });
  const day = grid(painter).shadowRoot!.querySelector<HTMLElement>('.day[data-column="1"]')!;
  await commands.touchGesture({
    at: 'season-painter paint-grid .day[data-column="1"] button[data-starts="13:00"]',
    holdMs: 800,
    moveBy: { x: 0, y: day.getBoundingClientRect().height / 12 },
  });
  await settle(painter);
  expect(grid(painter).days.get("1")).toEqual([
    slot("p1", "13:00", "14:30"),
    slot("p2", "14:30", "16:30"),
  ]);
});

it.each([
  [[slot("p1", "13:00", "16:00")], [slot("p2", "20:00", "23:00")], "20:00", "23:00"],
  [[slot("p1", "13:00", "16:00")], [], "16:00", "16:15"],
  [[slot("p2", "13:00", "16:00")], [slot("p2", "13:00", "16:00")], "16:00", "16:15"],
  [
    [slot("p2", "06:00", "09:00"), slot("p1", "12:00", "06:00")],
    [slot("p2", "06:00", "09:00")],
    "09:00",
    "09:15",
  ],
])("suggests hours for Dinner on a phone (%#)", async (monday, tuesday, from, to) => {
  const { painter } = await mount({
    initialPeriodId: "p2",
    model: withDays(painterModel(), "d1", { 1: monday, 2: tuesday }),
  });
  try {
    await page.viewport(390, 844);
    await expect.poll(() => chip(painter, "add-hours")).toBeTruthy();
    chip(painter, "add-hours")!.click();
    await painter.updateComplete;
    expect(
      [
        ...painter.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-combobox"]>(
          "wt-modal wt-combobox",
        ),
      ].map((c) => c.value),
    ).toEqual(["p2", from, to]);
  } finally {
    await page.viewport(1280, 900);
  }
});

it("does not open Add when a drag returns to its start", async () => {
  const { painter } = await mount();
  const day = grid(painter).shadowRoot!.querySelector<HTMLElement>('.day[data-column="3"]')!;
  const box = day.getBoundingClientRect();
  const point = (type: string, y: number) =>
    day.dispatchEvent(
      new PointerEvent(type, { bubbles: true, composed: true, pointerId: 7, clientY: box.top + y }),
    );
  point("pointerdown", 100);
  point("pointermove", 180);
  point("pointerup", 100);
  day.click();
  await settle(painter);
  expect(painter.shadowRoot!.querySelector("wt-modal")).toBeNull();
  expect(painter.edited().departments).toEqual([]);
});

async function tuesdayZone(from: string, to: string) {
  const { painter } = await mount({
    zoneId: "z2",
    model: withDays(painterModel(), "d1", { 2: [slot("p1", from, to)] }),
  });
  await page.viewport(390, 844);
  const strip = () => painter.shadowRoot!.querySelector("painter-day-strip");
  await expect.poll(() => strip()?.selected).toBe("1");
  strip()!.shadowRoot!.querySelectorAll("wt-choice-tile")[1]!.click();
  await painter.updateComplete;
  return painter;
}

it("opens and removes a zone closure outside Tuesday's opening hours on a phone", async () => {
  try {
    const painter = await tuesdayZone("09:00", "12:00");
    const root = painter.shadowRoot!;
    const list = root.querySelector("painter-day-list")!;
    expect(list.rows.at(-1)).toMatchObject({ striped: true, times: "15:00–17:00" });
    list.shadowRoot!.querySelector("button")!.click();
    await painter.updateComplete;
    expect(root.querySelector("wt-modal")!.heading).toBe("Change closed hours on Tuesday");
    chip(painter, "delete-hours")!.click();
    await painter.updateComplete;
    expect(list.rows.map((row) => row.times)).toEqual(["09:00–12:00"]);
  } finally {
    await page.viewport(1280, 900);
  }
});

it("offers Add closed hours when the zone is closed throughout service", async () => {
  try {
    const painter = await tuesdayZone("15:00", "17:00");
    const root = painter.shadowRoot!;
    expect(chip(painter, "add-hours")).toBeTruthy();
    chip(painter, "add-hours")!.click();
    await painter.updateComplete;
    expect(root.querySelector("wt-modal")!.heading).toBe("Add closed hours on Tuesday");
  } finally {
    await page.viewport(1280, 900);
  }
});
