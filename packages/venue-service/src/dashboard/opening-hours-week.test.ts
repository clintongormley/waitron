import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import type { OpeningHoursMonth } from "../opening-hours-calendar.js";
import type { LocalDate } from "../hours-types.js";
import { addDays, weekdayOf } from "../hours-rules.js";
import { DEPARTMENTS, monthModel } from "../testing/opening-hours-month-fixture.js";
import type { CalendarDayOpen } from "./opening-hours-month.js";
import { dayTitleCandidateDates, type OpeningHoursWeekView } from "./opening-hours-week.js";
import { stationShowModel, type ShowStation, type StationShow } from "./station-show.js";

const hosts: HTMLElement[] = [];
beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 800);
  expect(window.innerWidth).toBe(1280);
});
afterEach(async () => {
  await commands.parkPointer();
  for (const host of hosts.splice(0)) host.remove();
  await commands.parkTouch();
  window.scrollTo(0, 0);
  setLocale("en");
});

async function mount(extra: Partial<OpeningHoursWeekView> = {}): Promise<OpeningHoursWeekView> {
  const el = document.createElement("opening-hours-week");
  Object.assign(el, {
    model: monthModel(),
    date: "2026-12-02",
    departments: DEPARTMENTS,
    ...extra,
  });
  applyTokens(el);
  document.body.append(el);
  hosts.push(el);
  await el.updateComplete;
  return el;
}

const root = (el: OpeningHoursWeekView) => el.shadowRoot!;
const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const testId = (el: OpeningHoursWeekView, id: string) =>
  root(el).querySelector<HTMLElement>(`[data-test="${id}"]`);
const step = (el: OpeningHoursWeekView, name: string) =>
  root(el).querySelector<HTMLElement>(`[data-step="${name}"]`);
const section = (el: OpeningHoursWeekView, date: LocalDate) =>
  root(el)
    .querySelector<HTMLElement>(`[data-test="day-name"][data-date="${date}"]`)!
    .closest("section")!;
const row = (el: OpeningHoursWeekView, date: LocalDate, key: string) =>
  section(el, date).querySelector<HTMLElement>(`.row[data-row="${key}"]`)!;
const track = (el: OpeningHoursWeekView, date: LocalDate, key: string) =>
  row(el, date, key).querySelector<HTMLElement>(".track")!;
function events<T>(el: OpeningHoursWeekView, name: string): T[] {
  const sent: T[] = [];
  el.addEventListener(name, (event) => sent.push((event as CustomEvent<T>).detail));
  return sent;
}
const frames = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
/** A token's colour as the browser paints it. */
function resolved(el: HTMLElement, token: string): string {
  const probe = document.createElement("div");
  probe.style.background = `var(${token})`;
  applyTokens(probe);
  el.after(probe);
  const colour = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return colour;
}

describe("Opening hours week", () => {
  it("shows the striped zone-closure sample alongside the date marks on desktop and phone", async () => {
    const el = await mount({ departmentId: "rest" });
    const closedFill = getComputedStyle(track(el, "2026-12-06", "rest")).backgroundColor;
    const stripes = getComputedStyle(
      track(el, "2026-12-01", "terrace").querySelector(".closure")!,
    ).backgroundImage;
    for (const width of [1280, 390]) {
      await page.viewport(width, 800);
      await frames();
      await el.updateComplete;
      const key = testId(el, "calendar-key")!;
      expect([...key.querySelectorAll("li")].map(text)).toEqual([
        "Public holiday",
        "Special day",
        "Closed",
        "Today",
        "Zone closed",
      ]);
      expect(getComputedStyle(key.querySelector(".sample.closed")!).backgroundColor).toBe(
        closedFill,
      );
      expect(getComputedStyle(key.querySelector(".sample.special")!).borderTopWidth).toBe("0px");
      const sample = key.querySelector(".sample.zone-closed")!;
      expect(getComputedStyle(sample).backgroundImage).toBe(stripes);
    }
  });

  it("keeps a purple Week mark when one date is both a holiday and a special day", async () => {
    const date = "2026-12-25";
    const el = await mount({ date });
    const check = (day: HTMLElement) => {
      const sample = getComputedStyle(
        testId(el, "calendar-key")!.querySelector(".sample.special")!,
      );
      const mark = getComputedStyle(day);
      expect(mark.borderBottomColor).toBe(sample.borderBottomColor);
      expect(mark.borderBottomStyle).toBe("solid");
      expect(sample.borderBottomWidth).toBe(mark.borderBottomWidth);
    };
    expect(text(section(el, date).querySelector(".name.holiday"))).toBe("Christmas Day");
    check(section(el, date));
    await page.viewport(390, 800);
    await vi.waitFor(() => expect(testId(el, "day-card")).not.toBeNull());
    check(testId(el, "day-card")!);
  });
  it("draws the week holding its date, a day per section", async () => {
    const el = await mount();
    const names = [...root(el).querySelectorAll('[data-test="day-name"]')].map(text);
    expect(names).toEqual([
      "Mon 30 Nov",
      "Tue 1 Dec",
      "Wed 2 Dec",
      "Thu 3 Dec",
      "Fri 4 Dec",
      "Sat 5 Dec",
      "Sun 6 Dec",
    ]);
    const sections = [...root(el).querySelectorAll("section")];
    expect(sections).toHaveLength(7);
    for (const s of sections)
      expect([...s.querySelectorAll<HTMLElement>(".row")].map((r) => r.dataset.row)).toEqual(
        s.getAttribute("data-date") === "2026-12-01" ? ["rest", "terrace", "bar"] : ["rest", "bar"],
      );
  });

  it("draws a thin, full-colour zone track with a passive hatch where the zone closes", async () => {
    const el = await mount({ departmentId: "rest" });
    const date = "2026-12-01";
    const terrace = track(el, date, "terrace");
    const width = terrace.getBoundingClientRect().width;
    const department = track(el, date, "rest");
    expect(terrace.getBoundingClientRect().height).toBe(12);
    expect(department.getBoundingClientRect().height).toBeGreaterThan(12);
    const blocks = [...terrace.querySelectorAll<HTMLElement>(".block")];
    const departmentBlocks = [...department.querySelectorAll(".block")];
    expect(blocks.map(text)).toEqual(["", "", ""]);
    for (const [i, block] of blocks.entries()) {
      expect(getComputedStyle(block).opacity).toBe("1");
      expect(getComputedStyle(block).backgroundColor).toBe(
        getComputedStyle(departmentBlocks[i]!).backgroundColor,
      );
    }
    const hatch = terrace.querySelector<HTMLElement>(".closure")!;
    const stripes = getComputedStyle(hatch).backgroundImage;
    expect(stripes).toContain("repeating-linear-gradient");
    expect(stripes.match(/\d+px/g)).toEqual(["4px", "4px", "5px"]);
    const leftPercent = (part: Element) =>
      ((part.getBoundingClientRect().left - terrace.getBoundingClientRect().left) / width) * 100;
    expect(leftPercent(hatch)).toBeCloseTo(58.33, 1);
    expect(leftPercent(blocks[2]!)).toBeCloseTo(66.67, 1);
    expect((hatch.getBoundingClientRect().width / width) * 100).toBeCloseTo(8.33, 1);
    const opened = events<CalendarDayOpen>(el, "calendar-day-open");
    await userEvent.click(hatch);
    expect(opened).toEqual([]);
    await userEvent.click(blocks[2]!);
    expect(opened.map(({ date }) => date)).toEqual(["2026-12-01"]);
  });

  it("hatches every department period on desktop when its zone is closed throughout", async () => {
    const date = "2026-12-02";
    const model = monthModel();
    const day = model.days.find((candidate) => candidate.date === date)!;
    day.departments[0]!.zones[0]!.closed = [{ startsAt: "08:00", endsAt: "23:00" }];
    const el = await mount({ date, model });
    expect(track(el, date, "terrace").querySelectorAll(".closure")).toHaveLength(3);
    expect(text(row(el, date, "terrace").querySelector(".spoken"))).toBe("Terrace: Closed");
  });

  it("names special days and holidays, and labels closed department tracks", async () => {
    const el = await mount({ date: "2026-12-08" });
    expect(text(section(el, "2026-12-08").querySelector(".name.holiday"))).toBe(
      "Immaculate Conception",
    );
    const sunday = track(el, "2026-12-13", "rest");
    expect(text(sunday)).toBe("Closed all day");
    expect(getComputedStyle(sunday).backgroundColor).toBe(resolved(el, "--wt-color-track"));

    el.date = "2026-12-14";
    await el.updateComplete;
    expect(text(section(el, "2026-12-14").querySelector(".name.special"))).toBe("Company dinners");

    el.date = "2026-12-25";
    await el.updateComplete;
    const christmas = section(el, "2026-12-25");
    expect(text(christmas).split("Christmas Day")).toHaveLength(2);
    expect(text(track(el, "2026-12-25", "rest"))).toBe("Closed all day");

    el.date = "2026-12-02";
    await el.updateComplete;
    const sixth = track(el, "2026-12-06", "rest");
    expect(text(sixth)).toBe("Closed all day");
    expect(getComputedStyle(sixth).backgroundColor).toBe(resolved(el, "--wt-color-track"));
  });

  it("keeps the complete breakfast time visible on a desktop bar", async () => {
    const el = await mount({ date: "2026-12-07", departmentId: "rest" });
    el.style.width = "1600px";
    await document.fonts.ready;
    const trackElement = track(el, "2026-12-07", "rest");
    const range = "08:00–11:00";
    const bar = [...trackElement.querySelectorAll(".block")].find((block) =>
      block.textContent?.includes(range),
    )!;
    expect(getComputedStyle(bar.querySelector(".text")!).visibility).toBe("visible");
    const walker = document.createTreeWalker(bar, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node && !node.textContent?.includes(range)) node = walker.nextNode();
    const start = node!.textContent!.indexOf(range);
    const clock = document.createRange();
    clock.setStart(node!, start);
    clock.setEnd(node!, start + range.length);
    expect(clock.getBoundingClientRect().top).toBeLessThan(
      bar.querySelector(".text")!.getBoundingClientRect().bottom,
    );
    expect(clock.getBoundingClientRect().right).toBeLessThanOrEqual(
      bar.getBoundingClientRect().right,
    );
  });

  it("speaks each row whole", async () => {
    const el = await mount({ departmentId: "rest" });
    expect(text(row(el, "2026-12-01", "terrace").querySelector(".spoken"))).toBe(
      "Terrace: Breakfast 08:00–11:00 · Lunch 13:00–16:00 · Dinner 22:00–23:00 · closed 20:00–22:00",
    );
    expect(text(row(el, "2026-12-06", "rest").querySelector(".spoken"))).toBe("Restaurant: Closed");
    const tracks = [...root(el).querySelectorAll(".track")];
    expect(tracks.length).toBeGreaterThan(0);
    for (const t of tracks) expect(t.getAttribute("aria-hidden")).toBe("true");
  });

  it("steps a week each way", async () => {
    const el = await mount();
    const sent = events<{ date: LocalDate }>(el, "week-change");
    step(el, "next")!.click();
    step(el, "previous")!.click();
    expect(sent).toEqual([{ date: "2026-12-09" }, { date: "2026-11-25" }]);

    let monday = "0100-02-01";
    while (weekdayOf(monday) !== 1) monday = addDays(monday, 1);
    expect(monday.slice(0, 7)).toBe("0100-02");
    expect(weekdayOf(monday)).toBe(1);
    el.model = undefined;
    el.date = monday;
    await el.updateComplete;
    expect(step(el, "previous")!.hasAttribute("disabled")).toBe(true);
    expect(step(el, "next")!.hasAttribute("disabled")).toBe(false);
    await userEvent.click(step(el, "previous")!, { force: true });
    step(el, "previous")!.click();
    expect(sent).toHaveLength(2);
  });

  it("names both years in the heading of a December to January week", async () => {
    const el = await mount({ model: undefined, date: "2027-01-02" });
    expect(text(testId(el, "week"))).toBe("28 Dec 2026 – 3 Jan 2027");
    expect(testId(el, "week")!.querySelector("button")).toBeNull();
  });

  it("the title keeps one width", async () => {
    let monday = "2026-01-01";
    while (weekdayOf(monday) !== 1) monday = addDays(monday, 1);
    const mondays: LocalDate[] = [];
    for (; monday < "2027-01-01"; monday = addDays(monday, 7)) mondays.push(monday);
    expect(mondays).toHaveLength(52);
    const dates = [...mondays, "2011-05-02", "2088-05-03"];
    const lefts: [string, number][] = [];
    try {
      for (const locale of ["en", "es"] as const) {
        setLocale(locale);
        const el = await mount({ model: undefined });
        for (const date of dates) {
          el.date = date;
          await el.updateComplete;
          lefts.push([`${locale} ${date}`, step(el, "next")!.getBoundingClientRect().left]);
        }
      }
    } finally {
      setLocale("en");
    }
    for (const [shown, left] of lefts)
      expect(Math.abs(left - lefts[0]![1]), shown).toBeLessThanOrEqual(0.5);
  });

  it("a day's name sends calendar-day-open", async () => {
    const el = await mount({ date: "2026-12-09" });
    const sent = events<CalendarDayOpen>(el, "calendar-day-open");
    const name = root(el).querySelector<HTMLElement>(
      '[data-test="day-name"][data-date="2026-12-09"]',
    )!;
    await userEvent.click(name);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.date).toBe("2026-12-09");
    expect(sent[0]!.returnTo()).toBe(name);
  });

  it("Show changes the department", async () => {
    const el = await mount();
    const sent = events<{ departmentId: string }>(el, "week-department-change");
    const show = () => root(el).querySelector("wt-combobox")!;
    const choose = (value: string) =>
      show().dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    choose("bar");
    el.departmentId = "bar";
    await el.updateComplete;
    choose("all");
    expect(sent).toEqual([{ departmentId: "bar" }, { departmentId: "" }]);

    el.departmentId = "gone";
    await el.updateComplete;
    expect(show().value).toBe("all");
    expect(
      [...section(el, "2026-12-02").querySelectorAll<HTMLElement>(".row")].map(
        (r) => r.dataset.row,
      ),
    ).toEqual(["rest", "bar"]);
  });

  it("draws only the head until its week's read arrives", async () => {
    const el = await mount({ model: undefined });
    expect(step(el, "previous")).not.toBeNull();
    expect(testId(el, "week")).not.toBeNull();
    expect(step(el, "next")).not.toBeNull();
    expect(root(el).querySelector("section")).toBeNull();
  });

  it("a 25-hour day's bars and the ruler share one scale", async () => {
    const model: OpeningHoursMonth = monthModel();
    model.days = model.days.map((d) =>
      d.date === "2026-12-02"
        ? {
            ...d,
            endMinute: 1500,
            departments: d.departments.map((dep) =>
              dep.departmentId === "bar"
                ? { ...dep, ranges: [{ periodId: "allday", startsAt: "10:00", endsAt: "07:00" }] }
                : dep,
            ),
          }
        : d,
    );
    const el = await mount({
      model,
      departmentId: "bar",
      mark: { date: "2026-12-03", minute: 240 },
    });
    const long = track(el, "2026-12-02", "bar");
    const longBlock = long.querySelector<HTMLElement>(".block")!.getBoundingClientRect();
    expect(Math.abs(longBlock.right - long.getBoundingClientRect().right)).toBeLessThanOrEqual(1);

    const labels = [...root(el).querySelectorAll<HTMLElement>(".ruler .label")];
    const ten = labels.find((label) => text(label) === "10:00")!;
    const block = track(el, "2026-12-03", "bar").querySelector<HTMLElement>(".block")!;
    const centre = (box: DOMRect) => box.left + box.width / 2;
    expect(
      Math.abs(block.getBoundingClientRect().left - centre(ten.getBoundingClientRect())),
    ).toBeLessThanOrEqual(2);

    const mark = block.closest(".lane")!.querySelector("[data-test=now-mark]")!;
    expect(mark.getBoundingClientRect().left).toBeCloseTo(block.getBoundingClientRect().left, 0);
    expect(long.closest(".lane")!.querySelector("[data-test=now-mark]")).toBeNull();

    const ruler = root(el).querySelector<HTMLElement>(".ruler .scale")!.getBoundingClientRect();
    const last = labels.at(-1)!.getBoundingClientRect();
    expect(Math.abs(centre(last) - ruler.left - (ruler.width * 1440) / 1500)).toBeLessThanOrEqual(
      1,
    );
    expect(root(el).querySelector(".ruler")!.getAttribute("aria-hidden")).toBe("true");

    el.model = monthModel();
    await el.updateComplete;
    const atEnd = [...root(el).querySelectorAll<HTMLElement>(".ruler .label")].at(-1)!;
    expect(text(atEnd)).toBe("06:00");
    expect(atEnd.getBoundingClientRect().right).toBeLessThanOrEqual(
      el.getBoundingClientRect().right,
    );
  });

  it("the ruler's labels never overlap, and the last stays inside the track", async () => {
    const el = await mount();
    for (const width of [1280, 1024, 768, 640, 560]) {
      await page.viewport(width, 800);
      expect(window.innerWidth).toBe(width);
      await frames();
      const scale = root(el).querySelector<HTMLElement>(".ruler .scale")!.getBoundingClientRect();
      const shown = [...root(el).querySelectorAll<HTMLElement>(".ruler .label")]
        .filter((label) => getComputedStyle(label).visibility !== "hidden")
        .map((label) => ({ text: text(label), box: label.getBoundingClientRect() }));
      expect(shown.length, `at ${width}px`).toBeGreaterThanOrEqual(3);
      expect(shown[0]!.text, `at ${width}px`).toBe("06:00");
      const overlaps = shown.slice(1).flatMap((label, i) => {
        const by = shown[i]!.box.right - label.box.left;
        return by > 0 ? [`${shown[i]!.text}|${label.text} by ${by.toFixed(1)}px`] : [];
      });
      expect(overlaps, `at ${width}px`).toEqual([]);
      expect(shown.at(-1)!.box.right, `at ${width}px`).toBeLessThanOrEqual(scale.right);
    }
  });
});

/** December's model with the Restaurant's Lunch on 2 December moved to 16:00–17:00. */
describe("Opening hours week on a phone", () => {
  beforeEach(async () => {
    await page.viewport(390, 800);
    expect(window.innerWidth).toBe(390);
  });

  const card = (el: OpeningHoursWeekView) => testId(el, "day-card")!;
  const cardRow = (el: OpeningHoursWeekView, key: string) =>
    card(el).querySelector<HTMLElement>(`.row[data-row="${key}"]`)!;
  const bold = (node: Element) => Number(getComputedStyle(node).fontWeight) >= 600;

  it("below 560 px it shows the address's day alone", async () => {
    const el = await mount({ date: "2026-12-01", departmentId: "rest" });
    expect(root(el).querySelectorAll("section")).toHaveLength(0);
    expect(root(el).querySelectorAll('[data-test="day-name"]')).toHaveLength(1);
    expect(root(el).querySelector('[data-test="week"] [data-test="day-name"]')).not.toBeNull();
    expect(text(testId(el, "week"))).toBe("Tue 1 Dec");
    expect([...card(el).querySelectorAll<HTMLElement>(".row")].map((r) => r.dataset.row)).toEqual([
      "rest",
      "terrace",
    ]);
    const rest = cardRow(el, "rest");
    expect(text(rest.querySelector(".row-name"))).toBe("Restaurant");
    expect(bold(rest.querySelector(".row-name")!)).toBe(true);
    expect(text(rest.querySelector(".words"))).toBe(
      "Breakfast 08:00–11:00 · Lunch 13:00–16:00 · Dinner 20:00–23:00",
    );
    expect(rest.querySelector(".track")!.textContent!.trim()).toBe("");
    const terrace = cardRow(el, "terrace");
    expect(text(terrace.querySelector(".row-name"))).toBe("Terrace");
    expect(bold(terrace.querySelector(".row-name")!)).toBe(false);
    expect(text(terrace.querySelector(".words"))).toBe(
      "Breakfast 08:00–11:00 · Lunch 13:00–16:00 · Dinner 22:00–23:00 · closed 20:00–22:00",
    );
    const terraceTrack = terrace.querySelector<HTMLElement>(".track")!;
    expect(terraceTrack.getAttribute("aria-hidden")).toBe("true");
    const thin = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2"));
    expect(thin).toBeGreaterThan(0);
    expect(terraceTrack.getBoundingClientRect().height).toBe(thin);
    expect(root(el).querySelector(".day-names")).toBeNull();
    const blocks = [...terraceTrack.querySelectorAll<HTMLElement>(".block")];
    expect(blocks.length).toBeGreaterThan(0);
    for (const b of blocks) expect(text(b)).toBe("");
    expect(terraceTrack.querySelectorAll(".closure")).toHaveLength(1);
    expect(blocks).toHaveLength(3);
    expect(root(el).querySelector(".ruler")).toBeNull();
    expect(testId(el, "block-tip")).toBeNull();

    el.date = "2026-12-02";
    await el.updateComplete;
    expect(card(el).querySelector('[data-row="terrace"]')).toBeNull();
  });

  it("indents and mutes the name and times of a zone with different hours", async () => {
    const el = await mount({ date: "2026-12-01", departmentId: "rest" });
    const terrace = cardRow(el, "terrace");
    const rest = cardRow(el, "rest");
    const name = terrace.querySelector(".row-name")!;
    const words = terrace.querySelector(".words")!;
    const muted = resolved(el, "--wt-color-text-muted");
    expect(getComputedStyle(name).color).toBe(muted);
    expect(getComputedStyle(words).color).toBe(muted);
    expect(getComputedStyle(rest.querySelector(".words")!).color).not.toBe(muted);
    expect(name.getBoundingClientRect().left).toBeGreaterThan(
      rest.querySelector(".row-name")!.getBoundingClientRect().left,
    );
  });

  it("decides on its content width when it is first drawn", async () => {
    await page.viewport(1280, 800);
    expect(window.innerWidth).toBe(1280);
    const el = document.createElement("opening-hours-week");
    Object.assign(el, { model: monthModel(), date: "2026-12-02", departments: DEPARTMENTS });
    Object.assign(el.style, { boxSizing: "border-box", width: "600px", paddingInline: "30px" });
    applyTokens(el);
    document.body.append(el);
    hosts.push(el);
    await el.updateComplete;
    expect(el.getBoundingClientRect().width).toBe(600);
    expect(testId(el, "day-card")).not.toBeNull();
  });

  it("names the day's special day or holiday under the head", async () => {
    const el = await mount({ date: "2026-12-08" });
    const underHead = () =>
      root(el).querySelector<HTMLElement>(
        '.head + slot[name="calendar-header"] + .day-names:has(+ .card)',
      );
    expect(text(underHead()?.querySelector(".name.holiday"))).toBe("Immaculate Conception");
    el.date = "2026-12-14";
    await el.updateComplete;
    expect(text(underHead()?.querySelector(".name.special"))).toBe("Company dinners");
  });

  it("‹ › step a day", async () => {
    const el = await mount({ date: "2026-12-01" });
    expect(step(el, "previous")!.getAttribute("aria-label")).toBe("Previous day");
    expect(step(el, "next")!.getAttribute("aria-label")).toBe("Next day");
    const sent = events<{ date: LocalDate }>(el, "week-change");
    step(el, "next")!.click();
    step(el, "previous")!.click();
    expect(sent).toEqual([{ date: "2026-12-02" }, { date: "2026-11-30" }]);
    expect(el.shownMonth).toBe("2026-12");

    await page.viewport(1280, 800);
    expect(window.innerWidth).toBe(1280);
    await vi.waitFor(() => expect(el.shownMonth).toBe("2026-11"));
    await page.viewport(390, 800);
    expect(window.innerWidth).toBe(390);
    await vi.waitFor(() =>
      expect(step(el, "previous")?.getAttribute("aria-label")).toBe("Previous day"),
    );

    let monday = "0100-02-01";
    while (weekdayOf(monday) !== 1) monday = addDays(monday, 1);
    el.model = undefined;
    el.date = monday;
    await el.updateComplete;
    expect(step(el, "previous")!.hasAttribute("disabled")).toBe(true);
    expect(step(el, "next")!.hasAttribute("disabled")).toBe(false);
    await userEvent.click(step(el, "previous")!, { force: true });
    expect(sent).toHaveLength(2);
  });

  it("the day's name opens the day box", async () => {
    const el = await mount({ date: "2026-12-01" });
    const name = testId(el, "day-name")!;
    expect(text(name)).toBe("Tue 1 Dec");
    const opened = events<CalendarDayOpen>(el, "calendar-day-open");
    await userEvent.click(name);
    expect(opened).toHaveLength(1);
    expect(opened[0]!.date).toBe("2026-12-01");
    expect(opened[0]!.returnTo()).toBe(name);
    expect(text(testId(el, "week"))).toBe("Tue 1 Dec");
    expect(testId(el, "week")!.querySelectorAll("button")).toHaveLength(1);
  });

  it("the day title keeps one width", async () => {
    const dates: LocalDate[] = [];
    for (let date = "2026-11-30"; date <= "2026-12-06"; date = addDays(date, 1)) dates.push(date);
    dates.push("2026-09-01", "2027-02-28");
    const lefts: [string, number][] = [];
    try {
      for (const locale of ["en", "es"] as const) {
        setLocale(locale);
        const el = await mount({ model: undefined });
        for (const date of dates) {
          el.date = date;
          await el.updateComplete;
          lefts.push([`${locale} ${date}`, step(el, "next")!.getBoundingClientRect().left]);
        }
      }
    } finally {
      setLocale("en");
    }
    expect(lefts).toHaveLength(18);
    for (const [shown, left] of lefts)
      expect(Math.abs(left - lefts[0]![1]), shown).toBeLessThanOrEqual(0.5);
  });

  it("the day title is sized against every weekday in every month", () => {
    const pairs = new Set(
      dayTitleCandidateDates().map((date) => `${weekdayOf(date)} ${date.slice(5, 7)}`),
    );
    expect(pairs.size).toBe(7 * 12);
  });

  it("puts the full Spanish date inside the phone day button", async () => {
    try {
      setLocale("es");
      const el = await mount({ model: undefined, date: "2026-12-01" });
      expect(text(testId(el, "day-name"))).toBe("mar 1 dic");
      expect(text(testId(el, "week"))).toBe("mar 1 dic");
    } finally {
      setLocale("en");
    }
  });

  it("the day name is big enough to tap", async () => {
    const el = await mount({ date: "2026-12-01" });
    const day = testId(el, "day-name")!.getBoundingClientRect();
    expect(day.width).toBeGreaterThanOrEqual(24);
    expect(day.height).toBeGreaterThanOrEqual(24);
  });

  it("back above 560 px it shows the whole week again", async () => {
    const el = await mount({ date: "2026-12-01" });
    expect(card(el)).not.toBeNull();
    await page.viewport(1280, 800);
    expect(window.innerWidth).toBe(1280);
    await vi.waitFor(() => expect(root(el).querySelectorAll("section")).toHaveLength(7));
    expect(testId(el, "day-card")).toBeNull();
    expect(step(el, "next")).not.toBeNull();
    expect(text(testId(el, "week"))).toBe("30 Nov – 6 Dec 2026");
  });

  it("pointing at or tapping a row's bar shows no tip", async () => {
    const el = await mount();
    const track = card(el).querySelector<HTMLElement>(".track")!;
    await userEvent.hover(track);
    expect(testId(el, "block-tip")).toBeNull();
    await userEvent.click(card(el).querySelector<HTMLElement>(".block")!);
    expect(testId(el, "block-tip")).toBeNull();
    await commands.touchGesture({
      at: 'opening-hours-week [data-test="day-card"] .row[data-row="rest"] .track',
    });
    expect(testId(el, "block-tip")).toBeNull();
  });

  const cardAt = 'opening-hours-week [data-test="day-card"]';

  it("a swipe left shows the next day", async () => {
    const el = await mount({ date: "2026-12-01" });
    const sent = events<{ date: LocalDate }>(el, "week-change");
    await commands.touchGesture({ at: cardAt, moveBy: { x: -150, y: 0 } });
    expect(sent).toEqual([{ date: "2026-12-02" }]);
    await commands.touchGesture({ at: cardAt, moveBy: { x: 150, y: 0 } });
    expect(sent).toEqual([{ date: "2026-12-02" }, { date: "2026-11-30" }]);
  });

  it("a finger moving down scrolls and steps nothing", async () => {
    const el = await mount({ date: "2026-12-01" });
    const tall = document.createElement("div");
    tall.style.height = "3000px";
    document.body.append(tall);
    hosts.push(tall);
    expect(document.documentElement.scrollHeight).toBeGreaterThan(window.innerHeight);
    expect(window.scrollY).toBe(0);
    const sent = events<{ date: LocalDate }>(el, "week-change");
    await commands.touchGesture({ at: cardAt, moveBy: { x: 0, y: -200 } });
    await vi.waitFor(() => expect(window.scrollY).toBeGreaterThan(0));
    expect(sent).toEqual([]);
  });

  it("a short or slanted move steps nothing", async () => {
    const el = await mount({ date: "2026-12-01" });
    const sent = events<{ date: LocalDate }>(el, "week-change");
    await commands.touchGesture({ at: cardAt, moveBy: { x: -30, y: 0 } });
    await commands.touchGesture({ at: cardAt, moveBy: { x: -60, y: -50 } });
    expect(sent).toEqual([]);
  });

  it("a mouse drag steps nothing", async () => {
    const el = await mount({ date: "2026-12-01" });
    const sent = events<{ date: LocalDate }>(el, "week-change");
    const blocks = `${cardAt} .row[data-row="rest"] .block`;
    const first = card(el).querySelector<HTMLElement>('.row[data-row="rest"] .block:first-child')!;
    const last = card(el).querySelector<HTMLElement>('.row[data-row="rest"] .block:last-child')!;
    expect(last.getBoundingClientRect().left - first.getBoundingClientRect().right).toBeGreaterThan(
      48,
    );
    await commands.mouseDrag([`${blocks}:first-child`, `${blocks}:last-child`]);
    expect(sent).toEqual([]);
  });

  /** Sends synthetic touch events of finger `pointerId` at `clientX`, on one line across `el`'s
   *  day card, to the card or to `on`. */
  function fingersOn(el: OpeningHoursWeekView) {
    const y = card(el).getBoundingClientRect().top + 20;
    return (type: string, pointerId: number, clientX: number, on: Element = card(el)) =>
      on.dispatchEvent(
        new PointerEvent(type, {
          pointerId,
          pointerType: "touch",
          isPrimary: pointerId === 1,
          clientX,
          clientY: y,
          bubbles: true,
          composed: true,
        }),
      );
  }

  it("a pinch steps nothing", async () => {
    const el = await mount({ date: "2026-12-01" });
    const sent = events<{ date: LocalDate }>(el, "week-change");
    const finger = fingersOn(el);
    finger("pointerdown", 1, 106);
    finger("pointerdown", 2, 284);
    finger("pointerup", 2, 184);
    finger("pointerup", 1, 206);
    expect(sent).toEqual([]);
  });

  it("a finger re-landed during a two-finger hold steps nothing", async () => {
    const el = await mount({ date: "2026-12-01" });
    const sent = events<{ date: LocalDate }>(el, "week-change");
    const finger = fingersOn(el);
    finger("pointerdown", 1, 106);
    finger("pointerdown", 2, 284);
    finger("pointerup", 2, 284);
    finger("pointerdown", 3, 284);
    finger("pointerup", 3, 106);
    finger("pointerup", 1, 106);
    expect(sent).toEqual([]);
  });

  it("once every finger has lifted, a swipe steps a day again", async () => {
    const el = await mount({ date: "2026-12-01" });
    const sent = events<{ date: LocalDate }>(el, "week-change");
    const finger = fingersOn(el);
    finger("pointerdown", 1, 106);
    finger("pointerdown", 2, 284);
    finger("pointerup", 2, 284);
    finger("pointerup", 1, 106);
    await commands.touchGesture({ at: cardAt, moveBy: { x: -150, y: 0 } });
    expect(sent).toEqual([{ date: "2026-12-02" }]);
  });

  it("a lift the card does not hear leaves the next swipe working", async () => {
    const el = await mount({ date: "2026-12-01" });
    const sent = events<{ date: LocalDate }>(el, "week-change");
    const finger = fingersOn(el);
    finger("pointerdown", 1, 106);
    finger("pointerup", 1, 106, document.body);
    expect(sent).toEqual([]);
    await commands.touchGesture({ at: cardAt, moveBy: { x: -150, y: 0 } });
    expect(sent).toEqual([{ date: "2026-12-02" }]);
  });

  it("a cancelled scroll leaves the next swipe working", async () => {
    const el = await mount({ date: "2026-12-01" });
    const tall = document.createElement("div");
    tall.style.height = "3000px";
    document.body.append(tall);
    hosts.push(tall);
    const cancelled: PointerEvent[] = [];
    card(el).addEventListener("pointercancel", (event) => cancelled.push(event));
    const sent = events<{ date: LocalDate }>(el, "week-change");
    await commands.touchGesture({ at: cardAt, moveBy: { x: 0, y: -200 } });
    await vi.waitFor(() => expect(cancelled).toHaveLength(1));
    window.scrollTo(0, 0);
    await frames();
    expect(sent).toEqual([]);
    await commands.touchGesture({ at: cardAt, moveBy: { x: -150, y: 0 } });
    expect(sent).toEqual([{ date: "2026-12-02" }]);
  });

  it("a finger down as the Week widens leaves the next swipe working", async () => {
    const el = await mount({ date: "2026-12-01" });
    const sent = events<{ date: LocalDate }>(el, "week-change");
    fingersOn(el)("pointerdown", 1, 106);
    await page.viewport(1280, 800);
    expect(window.innerWidth).toBe(1280);
    await vi.waitFor(() => expect(testId(el, "day-card")).toBeNull());
    await page.viewport(390, 800);
    expect(window.innerWidth).toBe(390);
    await vi.waitFor(() => expect(testId(el, "day-card")).not.toBeNull());
    await commands.touchGesture({ at: cardAt, moveBy: { x: -150, y: 0 } });
    expect(sent).toEqual([{ date: "2026-12-02" }]);
  });

  it("a finger down as the Week is taken out leaves the next swipe working", async () => {
    const el = await mount({ date: "2026-12-01" });
    const sent = events<{ date: LocalDate }>(el, "week-change");
    fingersOn(el)("pointerdown", 1, 106);
    const removed = vi.spyOn(window, "removeEventListener");
    el.remove();
    expect(removed).toHaveBeenCalledWith("pointerup", expect.any(Function));
    expect(removed).toHaveBeenCalledWith("pointercancel", expect.any(Function));
    removed.mockRestore();
    document.body.append(el);
    await el.updateComplete;
    await commands.touchGesture({ at: cardAt, moveBy: { x: -150, y: 0 } });
    expect(sent).toEqual([{ date: "2026-12-02" }]);
  });

  it("a tap on the day's name still opens the day box", async () => {
    const el = await mount({ date: "2026-12-01" });
    const opened = events<CalendarDayOpen>(el, "calendar-day-open");
    const sent = events<{ date: LocalDate }>(el, "week-change");
    await commands.touchGesture({ at: 'opening-hours-week [data-test="day-name"]' });
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    expect(opened[0]!.date).toBe("2026-12-01");
    expect(sent).toEqual([]);
  });

  it("a long name with no spaces stays inside the page", async () => {
    const long = "Desayunocontinentalconzumodenaranjaycafedelacasaporlasmanana";
    expect(long).toHaveLength(60);
    const departments = DEPARTMENTS.map((d) =>
      d.id !== "rest"
        ? d
        : {
            ...d,
            name: long,
            zones: d.zones.map((zone) => ({ ...zone, name: long })),
            periods: d.periods.map((p) => (p.id === "breakfast" ? { ...p, name: long } : p)),
          },
    );
    const model = monthModel();
    model.days.find((day) => day.date === "2026-12-01")!.specialDay = { id: "long", name: long };
    const el = await mount({ model, departments, date: "2026-12-01", departmentId: "rest" });
    await vi.waitFor(() => expect(root(el).querySelector("wt-combobox")).not.toBeNull());
    const show = root(el).querySelector<HTMLElement>("wt-combobox")!;
    expect(show.getBoundingClientRect().right).toBeLessThanOrEqual(390);
    const parts = [
      ...root(el).querySelectorAll<HTMLElement>(".day-names .name"),
      ...card(el).querySelectorAll<HTMLElement>(".row-name, .words"),
    ];
    expect(parts.map(text).filter((words) => words.includes(long))).toHaveLength(parts.length);
    for (const part of parts) {
      expect(part.getBoundingClientRect().right, part.className).toBeLessThanOrEqual(390);
      expect(part.scrollWidth, part.className).toBeLessThanOrEqual(part.clientWidth);
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });

  it("nothing runs off the side", async () => {
    const el = await mount({ date: "2026-12-01", departmentId: "rest" });
    await vi.waitFor(() => expect(root(el).querySelector("wt-combobox")).not.toBeNull());
    const head = root(el).querySelector<HTMLElement>(".head")!;
    const parts = [...head.children, ...card(el).querySelectorAll("*")];
    expect(parts.length).toBeGreaterThan(4);
    for (const part of parts)
      expect(part.getBoundingClientRect().right, part.className).toBeLessThanOrEqual(390);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });
});

const STATIONS: ShowStation[] = [
  { id: "grill", name: "Grill", colour: "red" },
  { id: "cold", name: "Cold kitchen", colour: "green" },
];
function grill(unsent = false): Extract<StationShow, { state: "ready" }> {
  const model = monthModel();
  const days = model.days.map((day) => ({
    date: day.date,
    departments: unsent || day.date === "2026-12-03" ? [] : day.departments,
  }));
  return { id: "grill", state: "ready", ...stationShowModel(model, { days }, STATIONS[0]!)! };
}
function unsent(): StationShow {
  return grill(true);
}
const show = (el: OpeningHoursWeekView) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=departmentId]")!;
const choose = (el: OpeningHoursWeekView, value: string) =>
  show(el).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );

describe("Opening hours week, a station shown", () => {
  it("Show has pickable parents and indented departments and stations", async () => {
    for (const locale of ["en", "es"] as const) {
      setLocale(locale);
      const el = await mount({ stations: STATIONS });
      expect(show(el).options.map(({ value, label, depth }) => ({ value, label, depth }))).toEqual([
        {
          value: "show:all",
          label: locale === "en" ? "Show all" : "Mostrar todo",
          depth: undefined,
        },
        {
          value: "all",
          label: locale === "en" ? "All departments" : "Todos los departamentos",
          depth: undefined,
        },
        { value: "rest", label: "Restaurant", depth: 1 },
        { value: "bar", label: "Bar", depth: 1 },
        {
          value: "show:stations",
          label: locale === "en" ? "All prep stations" : "Todas las estaciones de preparación",
          depth: undefined,
        },
        { value: "station:grill", label: "Grill", depth: 1 },
        { value: "station:cold", label: "Cold kitchen", depth: 1 },
      ]);
      el.remove();
    }
  });

  it("with no stations Show lists all departments without groups", async () => {
    const el = await mount({ departmentId: "bar" });
    expect(show(el).options).toEqual([
      { value: "all", fixed: true, label: "All departments" },
      { value: "rest", label: "Restaurant", depth: 1 },
      { value: "bar", label: "Bar", depth: 1 },
    ]);
    expect(show(el).value).toBe("bar");
  });

  it("choosing a station sends week-station-change", async () => {
    const el = await mount({ stations: STATIONS, station: grill() });
    expect(show(el).value).toBe("station:grill");
    const stations = events<{ stationId: string }>(el, "week-station-change");
    const departments = events<{ departmentId: string }>(el, "week-department-change");
    choose(el, "station:grill");
    choose(el, "station:cold");
    expect(stations).toEqual([{ stationId: "cold" }]);
    choose(el, "rest");
    expect(departments).toEqual([{ departmentId: "rest" }]);
    expect(show(el).value).toBe("station:grill");
  });

  it("a station draws its own row, and its day names still open the box", async () => {
    const el = await mount({ stations: STATIONS, station: grill() });
    expect(root(el).querySelector('.row-name wt-icon[name="prep-station"]')).not.toBeNull();
    expect(root(el).querySelectorAll("section")).toHaveLength(7);
    const wednesday = section(el, "2026-12-02");
    expect([...wednesday.querySelectorAll<HTMLElement>(".row")].map((r) => r.dataset.row)).toEqual([
      "grill",
    ]);
    expect(text(row(el, "2026-12-02", "grill").querySelector(".spoken"))).toBe(
      "Prep station Grill: 08:00–02:00",
    );
    const sent = events<CalendarDayOpen>(el, "calendar-day-open");
    const name = root(el).querySelector<HTMLElement>(
      '[data-test="day-name"][data-date="2026-12-02"]',
    )!;
    await userEvent.click(name);
    expect(sent.map(({ date }) => date)).toEqual(["2026-12-02"]);
  });

  it("a day no department sends on reads Closed once", async () => {
    for (const [locale, words] of [
      ["en", "Closed"],
      ["es", "Cerrada"],
    ] as const) {
      setLocale(locale);
      const el = await mount({ stations: STATIONS, station: grill() });
      const none = section(el, "2026-12-03");
      expect([...none.querySelectorAll('[data-test="no-orders"]')].map(text)).toEqual([words]);
      expect(none.querySelectorAll(".row .track")).toHaveLength(0);
      expect(section(el, "2026-12-02").querySelector('[data-test="no-orders"]')).toBeNull();
      el.remove();
    }
    setLocale("en");
    const el = await mount({ stations: STATIONS, station: unsent() });
    const sections = [...root(el).querySelectorAll("section")];
    expect(sections).toHaveLength(7);
    for (const day of sections)
      expect(
        [...day.querySelectorAll('[data-test="no-orders"]')].map(text),
        day.dataset.date,
      ).toEqual(["Closed"]);
  });

  it("loading draws only the head", async () => {
    const el = await mount({ stations: STATIONS, station: { id: "grill", state: "loading" } });
    expect(root(el).querySelector("section")).toBeNull();
    expect(root(el).querySelector(".ruler")).toBeNull();
    expect(testId(el, "always-open")).toBeNull();
    expect(show(el).value).toBe("station:grill");
  });

  it("a station read lacking a shown date draws as loading does", async () => {
    const station = grill();
    const el = await mount({
      stations: STATIONS,
      station: {
        ...station,
        model: {
          ...station.model,
          days: station.model.days.filter((day) => day.date !== "2026-12-04"),
        },
      },
    });
    const loading = await mount({
      stations: STATIONS,
      station: { id: "grill", state: "loading" },
    });
    expect(root(el).querySelector("section")).toBeNull();
    expect(root(el).querySelector(".ruler")).toBeNull();
    expect(
      [...root(el).children].map((child) => child.outerHTML.replace(/<!--[^>]*-->/g, "")),
    ).toEqual(
      [...root(loading).children].map((child) => child.outerHTML.replace(/<!--[^>]*-->/g, "")),
    );
  });

  it("on a phone a station row writes its orders under its name", async () => {
    const [width, height] = [window.innerWidth, window.innerHeight];
    await page.viewport(390, 800);
    try {
      expect(window.innerWidth).toBe(390);
      const el = await mount({ date: "2026-12-02", stations: STATIONS, station: grill() });
      const card = testId(el, "day-card")!;
      expect(card.querySelector('.row-name wt-icon[name="prep-station"]')).not.toBeNull();
      const rows = [...card.querySelectorAll<HTMLElement>(".row")];
      expect(rows.map((r) => r.dataset.row)).toEqual(["grill"]);
      expect(text(rows[0]!.querySelector(".words"))).toBe("08:00–02:00");
      expect(show(el).value).toBe("station:grill");

      el.date = "2026-12-03";
      await el.updateComplete;
      expect([...card.querySelectorAll('[data-test="no-orders"]')].map(text)).toEqual(["Closed"]);
      expect(card.querySelectorAll(".row")).toHaveLength(0);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("on a phone a station row's Closed is muted, as the whole day's is, and its orders are not", async () => {
    const [width, height] = [window.innerWidth, window.innerHeight];
    await page.viewport(390, 844);
    try {
      expect(window.innerWidth).toBe(390);
      const el = await mount({
        date: "2026-12-03",
        stations: STATIONS,
        station: grill(),
        show: "stations",
      });
      const card = testId(el, "day-card")!;
      const words = () => card.querySelector<HTMLElement>('.row[data-row="grill"] .words')!;
      const muted = getComputedStyle(probeText(el, "--wt-color-text-muted")).color;
      const normal = getComputedStyle(probeText(el, "--wt-color-text")).color;
      expect(muted).not.toBe(normal);
      expect(text(words())).toBe("Closed");
      expect(getComputedStyle(words()).color).toBe(muted);
      el.date = "2026-12-06";
      await el.updateComplete;
      expect(text(words())).toBe("10:00–02:00");
      expect(getComputedStyle(words()).color).toBe(normal);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("on a phone a department closed for the day is not muted when no station is shown", async () => {
    const [width, height] = [window.innerWidth, window.innerHeight];
    await page.viewport(390, 844);
    try {
      expect(window.innerWidth).toBe(390);
      const el = await mount({ date: "2026-12-06", departmentId: "rest" });
      const row = testId(el, "day-card")!.querySelector<HTMLElement>('.row[data-row="rest"]')!;
      expect(row.querySelectorAll(".track .block")).toHaveLength(0);
      const words = row.querySelector<HTMLElement>(".words")!;
      expect(words.hasAttribute("data-no-orders")).toBe(false);
      const muted = getComputedStyle(probeText(el, "--wt-color-text-muted")).color;
      const normal = getComputedStyle(probeText(el, "--wt-color-text")).color;
      expect(muted).not.toBe(normal);
      expect(getComputedStyle(words).color).toBe(normal);
    } finally {
      await page.viewport(width, height);
    }
  });
});

/** An element painted in `token`, beside `el`, to compare a text colour against. */
function probeText(el: HTMLElement, token: string): HTMLElement {
  const probe = document.createElement("span");
  probe.style.color = `var(${token})`;
  applyTokens(probe);
  el.after(probe);
  hosts.push(probe);
  return probe;
}

it.each([false, true])(
  "headings and bars open the same day without a tip (phone %s)",
  async (phone) => {
    const el = await mount({ departmentId: "rest" });
    if (phone) {
      el.style.width = "390px";
      await expect.poll(() => el.narrow).toBe(true);
    }
    const sent = events<CalendarDayOpen>(el, "calendar-day-open");
    const heading = testId(el, "day-name");
    const bar = root(el).querySelector<HTMLElement>(".block")!;
    await userEvent.hover(bar);
    expect(root(el).querySelector("[data-test=block-tip]")).toBeNull();
    await userEvent.click(bar);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.date).toBe(phone ? "2026-12-02" : "2026-11-30");
    expect(sent[0]!.returnTo()).toBe(heading);
    await userEvent.click(heading!);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.date).toBe(sent[0]!.date);
  },
);

it("a real bar swipe changes day without opening, then a wide bar still opens", async () => {
  const el = await mount();
  el.style.width = "390px";
  await expect.poll(() => el.narrow).toBe(true);
  const opened = events<CalendarDayOpen>(el, "calendar-day-open");
  const changed = events<{ date: LocalDate }>(el, "week-change");
  await commands.touchGesture({
    at: 'opening-hours-week [data-test="day-card"] .row[data-row="rest"] .block:nth-child(2)',
    moveBy: { x: -100, y: 0 },
  });
  expect(changed).toEqual([{ date: "2026-12-03" }]);
  expect(opened).toEqual([]);
  el.style.width = "1280px";
  await expect.poll(() => el.narrow).toBe(false);
  await userEvent.click(root(el).querySelector<HTMLElement>(".block")!);
  expect(opened).toHaveLength(1);
  expect(opened[0]!.date).toBe("2026-11-30");
});

it.each([1280, 390])(
  "opens from closed row stretches at the clicked point at %i px",
  async (width) => {
    await page.viewport(width, 844);
    const el = await mount({ stations: STATIONS, station: grill() });
    const sent = events<CalendarDayOpen>(el, "calendar-day-open");
    const closed = root(el).querySelector<HTMLElement>(".row .track")!;
    const trigger = root(el).querySelector<HTMLElement>('[data-test="day-name"]')!;
    const rect = closed.getBoundingClientRect();
    const click = new MouseEvent("click", {
      bubbles: true,
      composed: true,
      detail: 1,
      clientX: rect.left + 3,
      clientY: rect.top + 3,
    });
    closed.dispatchEvent(click);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.returnTo()).toBe(trigger);
    const anchor = closed.closest<HTMLElement>(".row")!;
    expect(sent[0]!.anchor).toBe(anchor);
    expect(sent[0]!.point).toEqual({
      x: click.clientX - anchor.getBoundingClientRect().left,
      y: click.clientY - anchor.getBoundingClientRect().top,
    });
  },
);

it("keeps department bars anchored to the date and leaves closed stretches alone", async () => {
  const el = await mount();
  const sent = events<CalendarDayOpen>(el, "calendar-day-open");
  const bar = root(el).querySelector<HTMLElement>(".block")!;
  await userEvent.click(bar);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.point).toBeUndefined();
  const closed = bar.closest(".row")!.querySelector<HTMLElement>(".track")!;
  closed.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  expect(sent).toHaveLength(1);
});

it.each([1280, 390])(
  "keeps Show all's department click rules while stations load and after they arrive at %i px",
  async (width) => {
    await page.viewport(width, 844);
    const el = await mount({
      date: "2026-12-01",
      show: "all",
      stations: STATIONS,
      station: { id: "", state: "loading" },
    });
    const sent = events<CalendarDayOpen>(el, "calendar-day-open");
    const day = () => (width === 390 ? testId(el, "day-card")! : section(el, "2026-12-01"));
    const department = () => day().querySelector<HTMLElement>('[data-row="rest"]')!;
    const rowKeys = () =>
      [...day().querySelectorAll<HTMLElement>(".row")].map((r) => r.dataset.row);
    expect(rowKeys()).toEqual(["rest", "terrace", "bar"]);
    const click = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      element.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          detail: 1,
          clientX: rect.left + 2,
          clientY: rect.top + 2,
        }),
      );
    };
    click(department().querySelector<HTMLElement>(".track")!);
    expect(sent).toHaveLength(0);
    click(department().querySelector<HTMLElement>(".block")!);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.point).toBeUndefined();

    const mixed = grill();
    mixed.mixed = true;
    mixed.departments = [...DEPARTMENTS, ...mixed.departments];
    const base = monthModel();
    mixed.model.days = mixed.model.days.map((day, index) => ({
      ...day,
      departments: [...base.days[index]!.departments, ...day.departments],
    }));
    el.station = mixed;
    await el.updateComplete;
    expect(rowKeys()).toEqual(["rest", "terrace", "bar", "grill"]);
    sent.length = 0;
    click(department().querySelector<HTMLElement>(".track")!);
    expect(sent).toHaveLength(0);
    click(department().querySelector<HTMLElement>(".block")!);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.point).toBeUndefined();
    const station = day().querySelector<HTMLElement>('[data-row="grill"]')!;
    click(station.querySelector<HTMLElement>(".track")!);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.point).toBeDefined();
    expect(sent[1]!.anchor).toBe(station);
  },
);

it.each([870, 1030, 1200, 1600])("shows whole Lunch and Dinner labels at %i px", async (width) => {
  const el = await mount({ date: "2026-12-07", departmentId: "rest" });
  el.style.width = width + "px";
  await document.fonts.ready;
  await frames();
  const bars = track(el, "2026-12-07", "rest");
  for (const name of ["Lunch", "Dinner"]) {
    const label = [...bars.querySelectorAll<HTMLElement>(".period-name")].find(
      (node) => text(node) === name,
    )!;
    expect(label.checkVisibility({ visibilityProperty: true }), name).toBe(true);
    expect(label.clientWidth).toBeGreaterThan(0);
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    const time = label.nextElementSibling!;
    const visible =
      time.checkVisibility() &&
      time.getBoundingClientRect().top < label.parentElement!.getBoundingClientRect().bottom;
    if (width === 1600) expect(visible).toBe(true);
    if (width <= 1030) expect(visible).toBe(false);
    if (visible)
      expect(time.getBoundingClientRect().right).toBeLessThanOrEqual(
        label.parentElement!.getBoundingClientRect().right + 1,
      );
  }
});

it("puts the key below the phone day and above the desktop week", async () => {
  await page.viewport(390, 844);
  const el = await mount();
  const key = () => testId(el, "calendar-key")!.getBoundingClientRect();
  expect(key().top).toBeGreaterThanOrEqual(testId(el, "day-card")!.getBoundingClientRect().bottom);
  await page.viewport(1280, 800);
  await expect.poll(() => el.narrow).toBe(false);
  expect(key().bottom).toBeLessThanOrEqual(
    root(el).querySelector(".ruler")!.getBoundingClientRect().top,
  );
});
