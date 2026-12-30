import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { formatMonthTitle } from "@waitron/shared";
import { applyTokens } from "@waitron/ui";
import type { OpeningHoursMonth } from "../opening-hours-calendar.js";
import type { LocalDate } from "../hours-types.js";
import { addDays } from "../hours-rules.js";
import { DEPARTMENTS, holiday, monthModel } from "../testing/opening-hours-month-fixture.js";
import type {
  CalendarDayOpen,
  CalendarDaysOpen,
  OpeningHoursMonthView,
} from "./opening-hours-month.js";
import "./opening-hours-month.js";
import { stationShowModel, type ShowStation, type StationShow } from "./station-show.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

const hosts: HTMLElement[] = [];
beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 800);
});
afterEach(() => commands.parkPointer());
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en");
});

async function mount(
  model: OpeningHoursMonth = monthModel(),
  extra: Partial<OpeningHoursMonthView> = {},
): Promise<OpeningHoursMonthView> {
  const el = document.createElement("opening-hours-month");
  Object.assign(el, {
    model,
    departments: DEPARTMENTS,
    ...extra,
  });
  document.body.append(el);
  hosts.push(el);
  await el.updateComplete;
  return el;
}
const root = (el: OpeningHoursMonthView) => el.shadowRoot!;
const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const cell = (el: OpeningHoursMonthView, date: LocalDate) =>
  root(el).querySelector<HTMLElement>(`[data-date="${date}"]`)!;
const dayButton = (el: OpeningHoursMonthView, date: LocalDate) =>
  cell(el, date).querySelector<HTMLButtonElement>("button.day")!;
const testId = (el: OpeningHoursMonthView, id: string) =>
  root(el).querySelector<HTMLElement>(`[data-test="${id}"]`);
const step = (el: OpeningHoursMonthView, name: string) =>
  root(el).querySelector<HTMLElement>(`[data-step="${name}"]`);
function events<T>(el: OpeningHoursMonthView, name: string): T[] {
  const sent: T[] = [];
  el.addEventListener(name, (event) => sent.push((event as CustomEvent<T>).detail));
  return sent;
}
const named = (button: HTMLElement) => expect.element(page.elementLocator(button));
const containing = (words: string) => new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
/** A whole name, word for word; a comma after a drawn block may read with a space before it. */
const spoken = (words: string) =>
  new RegExp(`^${containing(words).source.replaceAll(", ", " ?, ")}$`);
/** What a cell draws: its text less the hidden words a screen reader alone reads. */
const drawn = (node: HTMLElement) => {
  const copy = node.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll(".visually-hidden")) hidden.remove();
  return text(copy);
};
const percent = (value: string) => Number.parseFloat(value);
const pressed = (el: OpeningHoursMonthView) =>
  [...root(el).querySelectorAll<HTMLElement>('button.day[aria-pressed="true"]')].map(
    (button) => button.closest<HTMLElement>("[data-date]")!.dataset.date,
  );
const daySel = (date: LocalDate) => `opening-hours-month td[data-date="${date}"] button.day`;
const DRAG = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"];

describe("Opening hours month", () => {
  it("shows a marks key with a help link in each language", async () => {
    for (const locale of ["en", "es"] as const) {
      setLocale(locale);
      const el = await mount();
      applyTokens(el);
      const key = testId(el, "calendar-key")!;
      expect([...key.querySelectorAll("li")].map(text)).toEqual(
        locale === "en"
          ? ["Public holiday", "Special day", "Closed", "Today"]
          : (
              [
                "year.public_holiday",
                "calendar.special_day",
                "hours.closed",
                "hours.today",
              ] as const
            ).map((label) => VENUE_SERVICE_STRINGS.es[label]),
      );
      const help = key.querySelector("wt-help-tooltip");
      expect(help?.getAttribute("mode")).toBe("help-mode");
      expect(help?.getAttribute("guide-href")).toBe(`/help/${locale}/opening-hours#calendar-marks`);
      expect(text(help)).toBe(VENUE_SERVICE_STRINGS[locale]["calendar.key_help"]);
      const special = getComputedStyle(key.querySelector(".sample.special")!);
      expect(parseFloat(special.borderTopWidth)).toBeGreaterThan(0);
      expect(special.borderBottomWidth).toBe("0px");
    }
  });
  it("offers the selected days as one action and clears their marks", async () => {
    const el = await mount();
    const opens = events<CalendarDaysOpen>(el, "calendar-days-open");
    await commands.mouseDrag(DRAG.map(daySel));
    await el.updateComplete;
    applyTokens(el);
    const bar = testId(el, "selection-bar");
    expect(bar).not.toBeNull();
    expect(text(bar)).toContain("4 days selected");
    const action = bar!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      '[data-test="open-selection"]',
    )!;
    const clear = bar!.querySelector<HTMLElement>('[data-test="clear-selection"]')!;
    await action.updateComplete;
    expect(getComputedStyle(action.shadowRoot!.querySelector("button")!).backgroundColor).not.toBe(
      getComputedStyle(clear.shadowRoot!.querySelector("button")!).backgroundColor,
    );
    await userEvent.click(bar!.querySelector<HTMLElement>('[data-test="open-selection"]')!);
    expect(opens).toEqual([{ date: "2026-12-20", dates: DRAG }]);
    await userEvent.click(bar!.querySelector<HTMLElement>('[data-test="clear-selection"]')!);
    await el.updateComplete;
    expect(testId(el, "selection-bar")).toBeNull();
    expect(pressed(el)).toEqual([]);
    expect(root(el).activeElement?.closest<HTMLElement>("[data-date]")?.dataset.date).toBe(
      "2026-12-20",
    );
  });

  it("heads the month with its name and year, and the columns with weekdays from Monday", async () => {
    const el = await mount();
    expect(text(testId(el, "month"))).toBe("December 2026");
    const columns = [...root(el).querySelectorAll('[data-test="weekday"]')].map(text);
    expect(columns).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(text(testId(el, "month"))).toBe("Diciembre de 2026");
    expect(
      [...root(el).querySelectorAll('[data-test="weekday"]')].map((th) => text(th).toLowerCase()),
    ).toEqual(["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]);
  });

  it("draws every returned date, its heading only its number, the neighbouring months' faint", async () => {
    for (const locale of ["en", "es"] as const) {
      setLocale(locale);
      const el = await mount();
      const cells = [...root(el).querySelectorAll<HTMLElement>("[data-date]")];
      expect(cells.map((c) => c.dataset.date)).toEqual(monthModel().days.map((day) => day.date));
      for (const c of cells) {
        const heading = text(c.querySelector('[data-test="date-heading"]'));
        expect(heading).toBe(String(Number(c.dataset.date!.slice(8))));
      }
      expect(cell(el, "2026-11-30").hasAttribute("data-outside")).toBe(true);
      expect(cell(el, "2027-01-01").hasAttribute("data-outside")).toBe(true);
      expect(cell(el, "2026-12-01").hasAttribute("data-outside")).toBe(false);
      el.remove();
    }
  });

  it("marks today, in words, on today's cell only", async () => {
    const el = await mount();
    const marked = [...root(el).querySelectorAll('[data-test="today"]')];
    expect(marked).toHaveLength(1);
    expect(marked[0]!.closest<HTMLElement>("[data-date]")!.dataset.date).toBe("2026-12-30");
    expect(text(marked[0])).toBe("Today");
    expect(dayButton(el, "2026-12-30").getAttribute("aria-current")).toBe("date");
    expect(dayButton(el, "2026-12-29").hasAttribute("aria-current")).toBe(false);
  });

  it("tints a cell's top edge by its season", async () => {
    const el = await mount();
    const autumn = cell(el, "2026-11-30").dataset.tint;
    const winter = cell(el, "2026-12-01").dataset.tint;
    expect(autumn).toBeTruthy();
    expect(winter).toBeTruthy();
    expect(autumn).not.toBe(winter);
  });

  it("names a special day, a public holiday with no special day, and draws a closed day closed", async () => {
    const el = await mount();
    expect(text(cell(el, "2026-12-14").querySelector('[data-test="name"]'))).toBe(
      "Company dinners",
    );
    expect(cell(el, "2026-12-14").querySelector('[data-test="name"]')!.className).toContain(
      "special",
    );
    const holidayName = cell(el, "2026-12-08").querySelector('[data-test="name"]')!;
    expect(text(holidayName)).toBe("Immaculate Conception");
    expect(holidayName.className).toContain("holiday");
    const xmas = cell(el, "2026-12-25");
    expect(xmas.hasAttribute("data-closed")).toBe(true);
    expect(text(xmas.querySelector('[data-test="name"]'))).toBe("Christmas Day · Closed");
    const xmasTracks = [...xmas.querySelectorAll<HTMLElement>(".track")];
    expect(xmasTracks.map((track) => track.dataset.row)).toEqual(["rest", "bar"]);
    for (const track of xmasTracks) expect(track.querySelectorAll(".segment")).toHaveLength(0);
    expect(text(cell(el, "2026-12-09").querySelector('[data-test="name"]'))).toBe("");
  });

  it("draws a public holiday's name after a special day of another name, keeping the holiday in red when the date is closed", async () => {
    const model = monthModel();
    const days = model.days.map((day) =>
      day.date === "2026-12-08"
        ? { ...day, specialDay: { id: "dinner", name: "Company dinner" } }
        : day.date === "2026-12-25"
          ? { ...day, specialDay: { id: "staff", name: "Staff party" } }
          : day,
    );
    const el = await mount({ ...model, days });
    const names = (date: LocalDate) =>
      [...cell(el, date).querySelectorAll('[data-test="name"]')].map((name) => [
        text(name),
        name.classList.contains("special")
          ? "special"
          : name.classList.contains("holiday")
            ? "holiday"
            : "",
      ]);
    expect(names("2026-12-08")).toEqual([
      ["Company dinner", "special"],
      ["Immaculate Conception", "holiday"],
    ]);
    expect(names("2026-12-25")).toEqual([
      ["Staff party · Closed", "special"],
      ["Christmas Day", "holiday"],
    ]);
    applyTokens(el);
    const colours = (date: LocalDate) => ({
      day: getComputedStyle(dayButton(el, date)).color,
      lines: [...cell(el, date).querySelectorAll('[data-test="name"]')].map(
        (name) => getComputedStyle(name).color,
      ),
    });
    const open = colours("2026-12-08");
    expect(new Set([open.day, ...open.lines]).size).toBe(3);
    const closed = colours("2026-12-25");
    expect(closed.lines[0]).toBe(closed.day);
    expect(closed.lines[1]).not.toBe(closed.day);
  });

  it("names a special day once, as its public holiday, when the two share a name", async () => {
    const model = monthModel();
    const days = model.days.map((day) =>
      day.date === "2026-12-08"
        ? { ...day, specialDay: { id: "immaculate", name: "Immaculate Conception" } }
        : day,
    );
    const el = await mount({ ...model, days });
    for (const [date, line] of [
      ["2026-12-08", "Immaculate Conception"],
      ["2026-12-25", "Christmas Day · Closed"],
    ] as const) {
      const names = cell(el, date).querySelectorAll('[data-test="name"]');
      expect(names, date).toHaveLength(1);
      expect(text(names[0])).toBe(line);
      expect(names[0]!.classList.contains("holiday"), date).toBe(true);
    }
  });

  it('draws a closed day with no name as "Closed"', async () => {
    const model = monthModel();
    const days = model.days.map((day) =>
      day.date === "2026-12-26" ? { ...day, closedAllDay: true } : day,
    );
    const el = await mount({ ...model, days });
    expect(text(cell(el, "2026-12-26").querySelector('[data-test="name"]'))).toBe("Closed");
  });

  it("draws a department closed that date as an empty bar", async () => {
    const el = await mount();
    const sunday = cell(el, "2026-12-06");
    const tracks = [...sunday.querySelectorAll<HTMLElement>(".track")];
    expect(tracks.map((track) => track.dataset.row)).toEqual(["rest", "bar"]);
    expect(tracks[0]!.querySelectorAll(".segment")).toHaveLength(0);
    expect(drawn(sunday)).not.toContain("Restaurant closed");
  });

  it("still says a closed department in words", async () => {
    const el = await mount();
    await named(dayButton(el, "2026-12-06")).toHaveAccessibleName(containing("Restaurant closed"));
  });

  it("keeps a station range in a calendar colour beyond the first six", async () => {
    const model = monthModel();
    const station = { id: "grill", name: "Grill", colour: "brown" } as const;
    const days = model.days.map(({ date, departments }) => ({ date, departments }));
    const el = await mount(model, {
      station: { id: station.id, state: "ready", ...stationShowModel(model, { days }, station)! },
    });
    applyTokens(el);
    const breakfast = cell(el, "2026-12-07").querySelector<HTMLElement>(".segment")!;
    expect(breakfast.dataset.colour).toBe("brown");
    const painted = getComputedStyle(breakfast).backgroundColor;
    const probe = document.createElement("span");
    probe.style.background = "var(--wt-color-palette-brown)";
    el.shadowRoot!.append(probe);
    expect(painted).toBe(getComputedStyle(probe).backgroundColor);
    expect(painted).not.toBe("rgba(0, 0, 0, 0)");
  });

  it("draws opening spans per department, placed from changeover to changeover", async () => {
    const el = await mount(monthModel(), { mark: { date: "2026-12-07", minute: 420 } });
    const tracks = [...cell(el, "2026-12-07").querySelectorAll<HTMLElement>(".track")];
    expect(tracks.map((track) => track.dataset.row)).toEqual(["rest", "bar"]);
    const segments = [...tracks[0]!.querySelectorAll<HTMLElement>(".segment")];
    expect(segments.map((s) => s.title)).toEqual(["08:00–11:00", "13:00–16:00", "20:00–23:00"]);
    expect(segments.map((s) => s.dataset.colour)).toEqual(["amber", "green", "red"]);
    // 13:00 is 7 hours after the 06:00 changeover.
    expect(percent(segments[1]!.style.left)).toBeCloseTo((7 / 24) * 100, 3);
    expect(percent(segments[1]!.style.width)).toBeCloseTo((3 / 24) * 100, 3);
    const bar = tracks[1]!.querySelector<HTMLElement>(".segment")!;
    expect(bar.title).toBe("10:00–02:00");
    expect(percent(bar.style.left)).toBeCloseTo((4 / 24) * 100, 3);
    expect(percent(bar.style.width)).toBeCloseTo((16 / 24) * 100, 3);

    const mark = tracks[0]!.parentElement!.querySelector("[data-test=now-mark]")!;
    expect(mark.getBoundingClientRect().left).toBeCloseTo(
      segments[1]!.getBoundingClientRect().left,
      0,
    );
    expect(cell(el, "2026-12-08").querySelector("[data-test=now-mark]")).toBeNull();
    el.mark = { date: "2026-12-07", minute: 1480 };
    await el.updateComplete;
    expect(mark.getBoundingClientRect().left).toBeCloseTo(
      tracks[0]!.getBoundingClientRect().right,
      0,
    );
  });

  it("places each date's ranges from that date's own changeover, a longer day running past 24 hours", async () => {
    const model = monthModel();
    const days = model.days.map((day) =>
      day.date === "2026-12-09"
        ? {
            ...day,
            endMinute: 1500,
            departments: day.departments.map((d) =>
              d.departmentId === "bar"
                ? { ...d, ranges: [{ periodId: "allday", startsAt: "22:00", endsAt: "07:00" }] }
                : d,
            ),
          }
        : day.date >= "2026-12-10"
          ? { ...day, dayCutover: "07:00" }
          : day,
    );
    const el = await mount({ ...model, days });
    const lunch = cell(el, "2026-12-11").querySelectorAll<HTMLElement>(".segment")[1]!;
    expect(percent(lunch.style.left)).toBeCloseTo((6 / 24) * 100, 3);
    const before = cell(el, "2026-12-08").querySelectorAll<HTMLElement>(".segment")[1]!;
    expect(percent(before.style.left)).toBeCloseTo((7 / 24) * 100, 3);
    // 9 December runs 06:00 to the next day's 07:00, 25 hours.
    const late = cell(el, "2026-12-09").querySelector<HTMLElement>('[data-row="bar"] .segment')!;
    expect(percent(late.style.left)).toBeCloseTo((16 / 25) * 100, 3);
    expect(percent(late.style.width)).toBeCloseTo((9 / 25) * 100, 3);
  });

  it("paints touching periods separately, leaves gaps, and keeps the merged hours readable", async () => {
    const model = monthModel();
    const day = model.days.find(({ date }) => date === "2026-12-01")!;
    day.departments[0]!.ranges[0]!.endsAt = "13:00";
    const departments = DEPARTMENTS.map((department) => ({
      ...department,
      periods: department.periods.map((period) =>
        period.id === "lunch" ? { ...period, colour: "teal" as const } : period,
      ),
    }));
    const el = await mount(model, { departmentId: "rest", departments });
    applyTokens(el);
    const tracks = [...cell(el, day.date).querySelectorAll<HTMLElement>(".track")];
    expect(tracks.map((track) => track.dataset.row)).toEqual(["rest"]);
    const [breakfast, lunch, dinner] = tracks[0]!.querySelectorAll<HTMLElement>(".segment");
    expect([breakfast?.dataset.colour, lunch?.dataset.colour, dinner?.dataset.colour]).toEqual([
      "amber",
      "teal",
      "red",
    ]);
    expect(percent(lunch!.style.left) + percent(lunch!.style.width)).toBeLessThan(
      percent(dinner!.style.left),
    );
    const probe = document.createElement("span");
    root(el).append(probe);
    probe.style.background = "var(--wt-color-palette-teal)";
    expect(getComputedStyle(lunch!).backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
    await named(dayButton(el, day.date)).toHaveAccessibleName(
      containing("08:00–16:00, 20:00–23:00"),
    );
    day.departments[0]!.ranges[2]!.periodId = "retired";
    el.model = { ...model };
    await el.updateComplete;
    expect(getComputedStyle(dinner!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("offers All departments and each department, and sends the choice", async () => {
    const el = await mount(monthModel(), { departmentId: "rest" });
    const picker = root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox[name=departmentId]",
    )!;
    expect(picker.options.map((option) => option.label)).toEqual([
      "All departments",
      "Restaurant",
      "Bar",
    ]);
    expect(picker.value).toBe("rest");
    const sent = events<{ departmentId: string }>(el, "month-department-change");
    for (const value of ["rest", "bar", "all"])
      picker.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    expect(sent).toEqual([{ departmentId: "bar" }, { departmentId: "" }]);
    expect(picker.value).toBe("rest");
  });

  it("draws ‹ month ›, Today and Show above the dates", async () => {
    const el = await mount();
    for (const id of ["year-back", "add-special-day", "rows"])
      expect(testId(el, id), id).toBeNull();
    expect(root(el).querySelector("season-chips")).toBeNull();
    const parts = [
      '[data-step="previous"]',
      '.fixed-title:has(> [data-test="month"])',
      '[data-step="next"]',
      '[data-step="today"]',
      'wt-combobox[name="departmentId"]',
    ];
    const head = root(el).querySelector(".head")!;
    const controls = [...head.children].flatMap((child) =>
      child instanceof HTMLSlotElement ? child.assignedElements() : [child],
    );
    expect(controls.map((child) => parts.find((part) => child.matches(part)))).toEqual(parts);
  });

  it.each([
    ["editable Calendar", {}],
    ["read-only Calendar", { readOnly: true }],
  ] as const)("keeps the year plain text in %s", async (_, extra) => {
    const el = await mount(monthModel(), extra);
    expect(root(el).querySelector('[data-test="month"] button')).toBeNull();
    expect(root(el).querySelector("[aria-describedby]")).toBeNull();
    expect(text(testId(el, "month"))).toBe("December 2026");
    expect(testId(el, "month")!.getAttribute("aria-live")).toBe("polite");
  });

  it("keeps ‹ and › in place whatever month and year it shows, in every language", async () => {
    const months = [
      ...Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`),
      "2011-05",
      "2088-05",
    ];
    const lefts: [string, number][] = [];
    for (const locale of ["en", "es"] as const) {
      setLocale(locale);
      const el = document.createElement("opening-hours-month");
      applyTokens(el);
      document.body.append(el);
      hosts.push(el);
      for (const month of months) {
        el.month = month;
        await el.updateComplete;
        lefts.push([`${locale} ${month}`, step(el, "next")!.getBoundingClientRect().left]);
      }
      el.remove();
    }
    expect(lefts).toEqual(lefts.map(([shown]) => [shown, lefts[0]![1]]));
  });

  it("sizes the title against every month of the year it shows, in every language", async () => {
    const el = await mount();
    const sizers = () =>
      [...root(el).querySelectorAll(".fixed-title-sizer")].map((sizer) => text(sizer));
    const checkYear = (year: number) => {
      const expected: string[] = [];
      for (const locale of Object.keys(VENUE_SERVICE_STRINGS)) {
        for (let month = 1; month <= 12; month++) {
          const key = `${year}-${String(month).padStart(2, "0")}`;
          const title = formatMonthTitle(key, locale).replace(/\s+/g, " ");
          if (locale !== "eu-ES") expect(title.endsWith(` ${year}`)).toBe(true);
          else expect(title.startsWith(String(year))).toBe(true);
          expected.push(title);
        }
      }
      expect(sizers().sort()).toEqual(expected.sort());
    };
    checkYear(2026);
    expect(sizers()).toContain("December 2026");
    el.month = "2027-01";
    await el.updateComplete;
    checkYear(2027);
    expect(sizers()).toContain("January 2027");
  });

  it("steps a month either way from the requested month", async () => {
    const el = await mount(monthModel(), { month: "2027-01" });
    const months = events<{ month: string }>(el, "month-change");
    step(el, "previous")!.click();
    step(el, "next")!.click();
    expect(months).toEqual([{ month: "2026-12" }, { month: "2027-02" }]);
  });

  it("draws no dates under a requested month whose read is pending, keeping ‹ › and focus", async () => {
    const el = await mount();
    step(el, "next")!.focus();
    el.month = "2027-01";
    await el.updateComplete;
    expect(text(testId(el, "month"))).toBe("January 2027");
    expect(root(el).querySelector("td[data-date]")).toBeNull();
    expect(root(el).activeElement).toBe(step(el, "next"));
    const months = events<{ month: string }>(el, "month-change");
    step(el, "next")!.click();
    expect(months).toEqual([{ month: "2027-02" }]);
    el.model = monthModel({ month: "2027-01" });
    await el.updateComplete;
    expect(root(el).querySelector("td[data-date]")).not.toBeNull();
    expect(root(el).activeElement).toBe(step(el, "next"));
  });

  it("draws the heading and ‹ › of a requested month with no read yet", async () => {
    const el = await mount(undefined, { month: "2027-01" });
    el.model = undefined;
    await el.updateComplete;
    expect(text(testId(el, "month"))).toBe("January 2027");
    expect(root(el).querySelector("table, wt-combobox, season-chips")).toBeNull();
  });

  it("steps across a year from December and January", async () => {
    const el = await mount();
    const months = events<{ month: string }>(el, "month-change");
    step(el, "next")!.click();
    el.month = "2027-01";
    await el.updateComplete;
    step(el, "previous")!.click();
    expect(months).toEqual([{ month: "2027-01" }, { month: "2026-12" }]);
  });

  it("does not step outside the months the read serves", async () => {
    const el = await mount(monthModel({ month: "0100-02" }));
    expect(step(el, "previous")!.hasAttribute("disabled")).toBe(true);
    expect(step(el, "next")!.hasAttribute("disabled")).toBe(false);
    const sent = events<{ month: string }>(el, "month-change");
    step(el, "previous")!.click();
    el.month = "9998-12";
    await el.updateComplete;
    expect(step(el, "previous")!.hasAttribute("disabled")).toBe(false);
    expect(step(el, "next")!.hasAttribute("disabled")).toBe(true);
    step(el, "next")!.click();
    expect(sent).toEqual([]);
  });

  it("sends calendar-day-open for every date, neighbours too", async () => {
    const el = await mount();
    const sent = events<CalendarDayOpen>(el, "calendar-day-open");
    const dates = ["2026-12-14", "2026-12-08", "2026-12-09", "2026-11-30"];
    for (const date of dates) dayButton(el, date).click();
    expect(sent.map(({ date }) => date)).toEqual(dates);
    sent.forEach(({ date, returnTo }) => expect(returnTo()).toBe(dayButton(el, date)));
  });

  it("read-only, draws no season chips and keeps each date a button, its name, and ‹ ›", async () => {
    const el = await mount(monthModel(), { readOnly: true });
    expect(root(el).querySelector("season-chips")).toBeNull();
    expect(root(el).querySelectorAll("button.day")).toHaveLength(
      root(el).querySelectorAll("td[data-date]").length,
    );
    expect(text(cell(el, "2026-12-14").querySelector('[data-test="name"]'))).toBe(
      "Company dinners",
    );
    expect(step(el, "previous")).not.toBeNull();
  });

  it("a viewer's dates are buttons too", async () => {
    const el = await mount(monthModel(), { readOnly: true });
    const cells = root(el).querySelectorAll("td[data-date]").length;
    expect(cells).toBeGreaterThan(0);
    expect(root(el).querySelectorAll("button.day")).toHaveLength(cells);
    const sent = events<CalendarDayOpen>(el, "calendar-day-open");
    dayButton(el, "2026-12-14").click();
    expect(sent.map(({ date }) => date)).toEqual(["2026-12-14"]);
  });

  it("moves between dates with the arrow keys, holding one Tab stop", async () => {
    const el = await mount();
    const stops = () =>
      [...root(el).querySelectorAll<HTMLElement>('button.day[tabindex="0"]')].map(
        (b) => b.closest<HTMLElement>("[data-date]")!.dataset.date,
      );
    expect(stops()).toEqual(["2026-12-30"]);
    dayButton(el, "2026-12-30").focus();
    await userEvent.keyboard("{ArrowUp}");
    await el.updateComplete;
    expect(stops()).toEqual(["2026-12-23"]);
    expect(el.shadowRoot!.activeElement).toBe(dayButton(el, "2026-12-23"));
    await userEvent.keyboard("{ArrowRight}");
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(dayButton(el, "2026-12-24"));
  });

  it("a drag picks a run and a double-click asks to open it", async () => {
    const el = await mount();
    const opened = events<CalendarDayOpen>(el, "calendar-day-open");
    const runs = events<CalendarDaysOpen>(el, "calendar-days-open");
    await commands.mouseDrag(DRAG.map(daySel));
    await el.updateComplete;
    expect(pressed(el)).toEqual(DRAG);
    expect(opened).toEqual([]);
    await userEvent.dblClick(dayButton(el, "2026-12-22"));
    await el.updateComplete;
    expect(runs).toEqual([
      { date: "2026-12-22", dates: ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"] },
    ]);
    expect(pressed(el)).toEqual(DRAG);
  });

  it("a viewer's drag and double-click pick no run and open nothing", async () => {
    const el = await mount(monthModel(), { readOnly: true });
    const runs = events<CalendarDaysOpen>(el, "calendar-days-open");
    await commands.mouseDrag(DRAG.map(daySel));
    await el.updateComplete;
    expect(pressed(el)).toEqual([]);
    await userEvent.dblClick(dayButton(el, "2026-12-22"));
    await el.updateComplete;
    expect(pressed(el)).toEqual(["2026-12-22"]);
    expect(runs).toEqual([]);
  });

  it("Enter opens, Space shows the day box", async () => {
    const el = await mount();
    const opened = events<CalendarDayOpen>(el, "calendar-day-open");
    const runs = events<CalendarDaysOpen>(el, "calendar-days-open");
    await commands.mouseDrag(["2026-12-20", "2026-12-23"].map(daySel));
    dayButton(el, "2026-12-22").focus();
    await userEvent.keyboard("{Enter}");
    expect(runs).toEqual([
      { date: "2026-12-22", dates: ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"] },
    ]);
    expect(opened).toEqual([]);
    await userEvent.keyboard("{ }");
    expect(opened.map(({ date }) => date)).toEqual(["2026-12-22"]);
    expect(runs).toHaveLength(1);
  });

  it("a viewer's Enter shows the day box and opens no run", async () => {
    const el = await mount(monthModel(), { readOnly: true });
    const opened = events<CalendarDayOpen>(el, "calendar-day-open");
    const runs = events<CalendarDaysOpen>(el, "calendar-days-open");
    dayButton(el, "2026-12-22").focus();
    await userEvent.keyboard("{Enter}");
    expect(opened.map(({ date }) => date)).toEqual(["2026-12-22"]);
    expect(runs).toEqual([]);
  });

  it("a run crosses into the next month's faint dates", async () => {
    const el = await mount();
    const runs = events<CalendarDaysOpen>(el, "calendar-days-open");
    const run = ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"];
    await commands.mouseDrag(run.map(daySel));
    await el.updateComplete;
    expect(pressed(el)).toEqual(run);
    await userEvent.dblClick(dayButton(el, "2027-01-01"));
    expect(runs).toEqual([
      { date: "2027-01-01", dates: ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"] },
    ]);
  });

  it("forgets a picked run when the month changes", async () => {
    const el = await mount();
    await commands.mouseDrag(["2026-12-30", "2027-01-02"].map(daySel));
    await el.updateComplete;
    expect(pressed(el)).toHaveLength(4);
    el.model = monthModel();
    await el.updateComplete;
    expect(pressed(el)).toHaveLength(4);
    el.model = monthModel({
      month: "2027-01",
      days: monthModel().days.map((day) => ({ ...day, date: addDays(day.date, 35) })),
    });
    await el.updateComplete;
    el.model = monthModel();
    await el.updateComplete;
    expect(pressed(el)).toEqual([]);
  });

  it("fits a phone's width without scrolling sideways", async () => {
    for (const departmentId of ["", "rest"]) {
      const frame = document.createElement("div");
      frame.style.width = "390px";
      document.body.append(frame);
      applyTokens(frame);
      hosts.push(frame);
      const el = await mount(monthModel(), { departmentId });
      frame.append(el);
      await el.updateComplete;
      expect(
        [...root(el).querySelectorAll("td[data-date]")].map((day) => day.getAttribute("data-date")),
      ).toEqual(
        monthModel()
          .days.filter((day) => day.inMonth)
          .map((day) => day.date),
      );
      expect(el.scrollWidth).toBeLessThanOrEqual(390);
      for (const part of el.shadowRoot!.querySelectorAll<HTMLElement>("table, .head, .sub, .day"))
        expect(part.getBoundingClientRect().right).toBeLessThanOrEqual(
          frame.getBoundingClientRect().right + 0.5,
        );
    }
  });

  /** The month's width on a 390 px phone (the screen's own padding taken off), or on a desktop. */
  const PHONE = 302;
  const DESKTOP = 900;
  async function mountAt(
    width: number,
    model: OpeningHoursMonth = monthModel(),
    extra: Partial<OpeningHoursMonthView> = {},
  ) {
    const frame = document.createElement("div");
    frame.style.width = `${width}px`;
    document.body.append(frame);
    applyTokens(frame);
    hosts.push(frame);
    const el = await mount(model, extra);
    frame.append(el);
    await el.updateComplete;
    return el;
  }
  /** Shown whole: no line or letter of its text is cut off. */
  const whole = (node: HTMLElement) =>
    node.scrollWidth <= node.clientWidth + 0.5 && node.scrollHeight <= node.clientHeight + 0.5;

  it("puts the date tag beside stacked bars in chronological rows on a phone", async () => {
    const el = await mountAt(PHONE, monthModel(), { mark: { date: "2026-12-30", minute: 300 } });
    const day = cell(el, "2026-12-30");
    const tag = day.querySelector<HTMLElement>(".top")!;
    const tracks = [...day.querySelectorAll<HTMLElement>(".track")];
    expect(drawn(tag)).toBe("Wed 30 Today");
    expect(getComputedStyle(tag).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(day.getBoundingClientRect().top).toBeGreaterThan(
      cell(el, "2026-12-29").getBoundingClientRect().bottom,
    );
    expect(tracks[0]!.getBoundingClientRect().left).toBeGreaterThan(
      tag.getBoundingClientRect().right,
    );
    expect(tracks[1]!.getBoundingClientRect().top).toBeGreaterThan(
      tracks[0]!.getBoundingClientRect().bottom,
    );
    expect(day.querySelectorAll(".now-mark")).toHaveLength(2);
  });

  it("moves one date at a time and keeps the selected checkbox on a phone", async () => {
    const change = (date: LocalDate, checked: boolean) => {
      el.selection = { ...el.selection!, dates: checked ? [date] : [] };
    };
    const el = await mountAt(PHONE, monthModel({ today: "2026-11-30" }), {
      selection: { dates: [], change, add: () => undefined },
    });
    const tick = (date: LocalDate) => cell(el, date).querySelector<HTMLInputElement>("input")!;
    const first = tick("2026-12-01");
    const row = first.closest("label")!.getBoundingClientRect();
    expect(row.right - first.getBoundingClientRect().right).toBeGreaterThanOrEqual(8);
    expect(tick("2026-12-01").tabIndex).toBe(0);
    tick("2026-12-01").focus();
    await userEvent.keyboard("{ArrowDown} ");
    await el.updateComplete;
    expect(root(el).activeElement).toBe(tick("2026-12-02"));
    expect(tick("2026-12-02").checked).toBe(true);
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    await el.updateComplete;
    expect(root(el).activeElement).toBe(tick("2026-12-01"));
    expect(tick("2026-12-02").checked).toBe(true);
  });

  it.each([
    { from: DESKTOP, to: PHONE, date: "2026-12-07" },
    { from: PHONE, to: DESKTOP, date: "2026-12-03" },
  ])(
    "keeps the focused date when Month goes from $from to $to pixels",
    async ({ from, to, date }) => {
      const el = await mountAt(from);
      dayButton(el, date).focus();
      el.parentElement!.style.width = `${to}px`;
      await expect.poll(() => Boolean(cell(el, "2026-11-30"))).toBe(to === DESKTOP);
      expect(root(el).activeElement).toBe(dayButton(el, date));
    },
  );

  it("marks today with a ring and a mark that is never cut off, at a phone's width and a desktop's", async () => {
    for (const locale of ["en", "es"] as const)
      for (const width of [PHONE, DESKTOP]) {
        setLocale(locale);
        const el = await mountAt(width);
        const today = dayButton(el, "2026-12-30");
        expect(getComputedStyle(today).boxShadow, `${locale} ${width}`).not.toBe("none");
        expect(getComputedStyle(dayButton(el, "2026-12-29")).boxShadow).toBe("none");
        await named(today).toHaveAccessibleName(
          containing(locale === "en" ? "Today" : VENUE_SERVICE_STRINGS.es["hours.today"]),
        );
        const marker = cell(el, "2026-12-30").querySelector<HTMLElement>('[data-test="today"]')!;
        expect(text(marker)).toBe(
          locale === "en" ? "Today" : VENUE_SERVICE_STRINGS.es["hours.today"],
        );
        const box = marker.getBoundingClientRect();
        expect(box.width, `${locale} ${width}`).toBeGreaterThan(1);
        expect(whole(marker), `${locale} ${width}`).toBe(true);
        expect(box.right).toBeLessThanOrEqual(today.getBoundingClientRect().right + 0.5);
      }
  });

  it("shows special-day, holiday and closed names whole at a phone's width, wrapping them", async () => {
    for (const locale of ["en", "es"] as const) {
      setLocale(locale);
      const el = await mountAt(PHONE);
      for (const date of ["2026-12-08", "2026-12-14", "2026-12-25"]) {
        const name = cell(el, date).querySelector<HTMLElement>('[data-test="name"]')!;
        expect(whole(name), `${locale} ${date}: ${text(name)}`).toBe(true);
      }
    }
  });

  it('reads "<name> · Closed" and an empty bar per row on a date closed all day', async () => {
    const long = "Monday after the Day of the Spanish Constitution";
    const model = monthModel();
    const days = model.days.map((day) =>
      day.date === "2026-12-07" ? { ...day, holidays: [holiday(day.date, long)] } : day,
    );
    const el = await mountAt(DESKTOP, { ...model, days });
    const xmas = cell(el, "2026-12-25");
    const name = xmas.querySelector<HTMLElement>('[data-test="name"]')!;
    expect(text(name)).toBe("Christmas Day · Closed");
    expect(name.title).toBe("Christmas Day · Closed");
    await named(dayButton(el, "2026-12-25")).toHaveAccessibleName(
      containing("Christmas Day · Closed"),
    );
    const emptyRows = () =>
      [...xmas.querySelectorAll<HTMLElement>(".track")]
        .filter((track) => !track.querySelector(".segment"))
        .map((track) => track.dataset.row);
    expect(emptyRows()).toEqual(["rest", "bar"]);
    const holidayName = cell(el, "2026-12-07").querySelector<HTMLElement>('[data-test="name"]')!;
    expect(text(holidayName)).toBe(long);
    expect(holidayName.title).toBe(long);
    expect(whole(holidayName)).toBe(false);
    el.departmentId = "rest";
    await el.updateComplete;
    expect(emptyRows()).toEqual(["rest"]);
  });

  it("keeps every date of a row the same height", async () => {
    const el = await mountAt(DESKTOP);
    const [sunday, monday] = ["2026-12-06", "2026-11-30"].map((date) => cell(el, date));
    expect(sunday!.querySelectorAll(".track")).toHaveLength(
      monday!.querySelectorAll(".track").length,
    );
    expect(sunday!.querySelector<HTMLElement>(".day")!.getBoundingClientRect().height).toBe(
      monday!.querySelector<HTMLElement>(".day")!.getBoundingClientRect().height,
    );
    // Both boxes sit at their min-height, so the drawn content's own extent is what can differ.
    const contentHeight = (td: HTMLElement) => {
      const day = td.querySelector<HTMLElement>(".day")!;
      return (
        day.lastElementChild!.getBoundingClientRect().bottom -
        day.firstElementChild!.getBoundingClientRect().top
      );
    };
    expect(contentHeight(sunday!)).toBe(contentHeight(monday!));
  });

  it("names rows on Monday and lines up the same bar slots through a whole-day closure", async () => {
    const el = await mountAt(DESKTOP);
    const [monday, tuesday, friday] = ["2026-12-21", "2026-12-22", "2026-12-25"].map((date) =>
      cell(el, date),
    );
    const rowNames = (day: HTMLElement) =>
      [...day.querySelectorAll('[data-test="row-name"]')]
        .filter((name) => name.checkVisibility({ visibilityProperty: true }))
        .map(text);
    const barTops = (day: HTMLElement) =>
      [...day.querySelectorAll(".track")].map((bar) => bar.getBoundingClientRect().top);
    expect(rowNames(monday!)).toEqual(["Restaurant", "Bar"]);
    expect(rowNames(tuesday!)).toEqual([]);
    expect(rowNames(friday!)).toEqual([]);
    expect(barTops(tuesday!)).toEqual(barTops(monday!));
    expect(barTops(friday!)).toEqual(barTops(monday!));
    expect(friday!.querySelector(".segment")).toBeNull();
  });

  it("keeps Closed readable on a station row without moving the next bar", async () => {
    const model = monthModel();
    const station = grill();
    const days = model.days.map((day, index) => ({
      ...day,
      departments: [...station.model.days[index]!.departments, ...day.departments],
    }));
    const el = await mountAt(DESKTOP, model, {
      station: {
        ...station,
        mixed: true,
        model: { ...model, days },
        departments: [...station.departments, ...DEPARTMENTS],
      },
    });
    const opening = cell(el, "2026-12-14");
    const closed = cell(el, "2026-12-15");
    const closedRow = closed.querySelector<HTMLElement>('[data-row="grill"]')!;
    expect(text(closedRow)).toBe("Closed");
    expect(whole(closedRow)).toBe(true);
    const top = (day: HTMLElement) =>
      day.querySelector('[data-row="rest"]')!.getBoundingClientRect().top;
    expect(top(closed)).toBe(top(opening));
  });

  it("on a phone shows a closed station as a bare track and names it for a screen reader", async () => {
    const el = await mountAt(PHONE, monthModel(), { station: grill() });
    const closed = cell(el, "2026-12-15");
    expect(closed.querySelector('[data-test="no-orders"]')).toBeNull();
    expect([...closed.querySelectorAll(".track")].map(text)).toEqual([""]);
    expect(closed.querySelector(".segment")).toBeNull();
    await named(dayButton(el, "2026-12-15")).toHaveAccessibleName(/^(?!.*Closed.*Closed).*Closed$/);
  });

  it("draws a date closed all day with a bar per row, at a phone's width too", async () => {
    const el = await mountAt(PHONE);
    const xmas = cell(el, "2026-12-25");
    const tracks = [...xmas.querySelectorAll<HTMLElement>(".track")];
    expect(tracks.map((track) => track.dataset.row)).toEqual(["rest", "bar"]);
    for (const track of tracks) {
      expect(track.querySelectorAll(".segment")).toHaveLength(0);
      expect(track.getBoundingClientRect().height).toBeGreaterThan(0);
    }
    expect(text(xmas.querySelector('[data-test="name"]'))).toBe("Christmas Day · Closed");
  });

  it("draws every date of a week row the row's full height", async () => {
    const zones = ["Terrace", "Dining room", "Downstairs", "Upstairs", "Patio"].map((name, i) => ({
      id: i ? `zone-${i}` : "terrace",
      name,
      seasonWeeks: [],
    }));
    const departments = DEPARTMENTS.map((d) => (d.id === "rest" ? { ...d, zones } : d));
    const model = monthModel();
    const days = model.days.map((day) => ({
      ...day,
      departments: day.departments.map((d) =>
        d.departmentId === "rest"
          ? { ...d, zones: zones.map((zone) => ({ zoneId: zone.id, closed: [] })) }
          : d,
      ),
    }));
    for (const departmentId of ["", "rest"]) {
      const el = await mountAt(DESKTOP, { ...model, days }, { departments, departmentId });
      for (const date of ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-13"]) {
        const td = cell(el, date).getBoundingClientRect();
        const card = dayButton(el, date).getBoundingClientRect();
        expect(card.height, `${departmentId || "all"} ${date}`).toBeCloseTo(td.height, 0);
      }
    }
  });

  it("runs a range that ends at the changeover to the bar's end", async () => {
    const model = monthModel();
    const days = model.days.map((day) => ({
      ...day,
      dayCutover: "08:00",
      departments: day.departments.map((d) =>
        d.departmentId === "bar"
          ? { ...d, ranges: [{ periodId: "allday", startsAt: "22:00", endsAt: "08:00" }] }
          : d,
      ),
    }));
    const el = await mount({ ...model, days });
    const [rest, bar] = [...cell(el, "2026-12-07").querySelectorAll<HTMLElement>(".track")];
    const lunch = rest!.querySelectorAll<HTMLElement>(".segment")[1]!;
    expect(percent(lunch.style.left)).toBeCloseTo((5 / 24) * 100, 3);
    const late = bar!.querySelector<HTMLElement>(".segment")!;
    expect(percent(late.style.left)).toBeCloseTo((14 / 24) * 100, 3);
    expect(percent(late.style.width)).toBeCloseTo((10 / 24) * 100, 3);
  });

  it("reads an empty name and no colour for an id the department list lacks, and no tint without a season", async () => {
    const model = monthModel();
    const days = model.days.map((day) =>
      day.date === "2026-12-07" ? { ...day, seasonId: null } : day,
    );
    const el = await mount({ ...model, days }, { departments: [] });
    const segment = cell(el, "2026-12-09").querySelector<HTMLElement>(".segment")!;
    expect(segment.hasAttribute("data-colour")).toBe(false);
    expect(segment.title).toBe("08:00–11:00");
    expect(cell(el, "2026-12-07").hasAttribute("data-tint")).toBe(false);
  });

  it("returns focus to the date's button while it is drawn, and to nothing once it is gone", async () => {
    const el = await mount();
    const sent = events<CalendarDayOpen>(el, "calendar-day-open");
    dayButton(el, "2026-12-14").click();
    dayButton(el, "2026-12-09").click();
    expect(sent[0]!.returnTo()).toBe(dayButton(el, "2026-12-14"));
    el.model = monthModel({
      month: "2027-03",
      days: monthModel().days.map((day) => ({ ...day, date: addDays(day.date, 91) })),
    });
    await el.updateComplete;
    expect(sent[0]!.returnTo()).toBeNull();
    expect(sent[1]!.returnTo()).toBeNull();
  });

  it("keeps focus where it is on a key that does not move, and at the grid's edge", async () => {
    const el = await mount();
    dayButton(el, "2026-12-02").focus();
    await userEvent.keyboard("a");
    await userEvent.keyboard("{ArrowUp}");
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(dayButton(el, "2026-12-02"));
  });

  it("holds the Tab stop on today's date in a new month the focused date is not in", async () => {
    const el = await mount();
    dayButton(el, "2026-12-02").focus();
    await el.updateComplete;
    const stop = () =>
      root(el)
        .querySelector<HTMLElement>('button.day[tabindex="0"]')!
        .closest<HTMLElement>("[data-date]")!.dataset.date;
    expect(stop()).toBe("2026-12-02");
    const model = monthModel();
    el.model = {
      ...model,
      month: "2027-01",
      today: "2027-01-20",
      days: model.days.map((day) => ({ ...day, date: addDays(day.date, 35) })),
    };
    await el.updateComplete;
    expect(stop()).toBe("2027-01-20");
  });

  it("draws nothing before its first read, and puts the Tab stop on the 1st without a today", async () => {
    const el = document.createElement("opening-hours-month");
    document.body.append(el);
    hosts.push(el);
    await el.updateComplete;
    expect(el.shadowRoot!.childElementCount).toBe(0);
    el.departments = DEPARTMENTS;
    el.model = monthModel({ today: null });
    await el.updateComplete;
    expect(
      [...root(el).querySelectorAll<HTMLElement>('button.day[tabindex="0"]')].map(
        (b) => b.closest<HTMLElement>("[data-date]")!.dataset.date,
      ),
    ).toEqual(["2026-12-01"]);
    expect(root(el).querySelector('[data-test="today"]')).toBeNull();
  });

  it("names each date in full for a screen reader, with its hours", async () => {
    const el = await mount();
    await named(dayButton(el, "2026-12-06")).toHaveAccessibleName(
      "Sunday, 6 December 2026, Restaurant closed, Bar: 10:00–02:00",
    );
  });

  it("names a date by what it draws, in its language's order, with Today before the day's names", async () => {
    const model = monthModel();
    const days = model.days.map((day) =>
      day.date === "2026-12-25"
        ? { ...day, specialDay: { id: "staff", name: "Staff party" } }
        : day,
    );
    for (const [locale, names] of [
      [
        "en",
        {
          "2026-12-08":
            "Tuesday, 8 December 2026, Today, Immaculate Conception, Restaurant: 08:00–11:00, 13:00–16:00, 20:00–23:00, Bar: 10:00–02:00",
          "2026-12-25": "Friday, 25 December 2026, Staff party · Closed, Christmas Day",
        },
      ],
      [
        "es",
        {
          "2026-12-08":
            "martes, 8 de diciembre de 2026, Hoy, Immaculate Conception, Restaurant: 08:00–11:00, 13:00–16:00, 20:00–23:00, Bar: 10:00–02:00",
          "2026-12-25": "viernes, 25 de diciembre de 2026, Staff party · Cerrado, Christmas Day",
        },
      ],
    ] as const) {
      setLocale(locale);
      const el = await mount({ ...model, today: "2026-12-08", days });
      for (const [date, name] of Object.entries(names))
        await named(dayButton(el, date as LocalDate)).toHaveAccessibleName(spoken(name));
      el.remove();
    }
  });

  it("keeps a date's hidden words off the screen and its bars out of its name", async () => {
    const el = await mount(monthModel(), { departmentId: "rest" });
    const hidden = [...root(el).querySelectorAll<HTMLElement>("button.day .visually-hidden")];
    expect(hidden.length).toBeGreaterThan(0);
    for (const span of hidden) expect(span.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    const tracks = [...root(el).querySelectorAll<HTMLElement>("button.day .track")];
    expect(tracks.length).toBeGreaterThan(0);
    for (const track of tracks) expect(track.getAttribute("aria-hidden")).toBe("true");
  });
});

const STATIONS: ShowStation[] = [
  { id: "grill", name: "Grill", colour: "red" },
  { id: "cold", name: "Cold kitchen", colour: "green" },
];
function grill(): Extract<StationShow, { state: "ready" }> {
  const model = monthModel();
  const days = model.days.map((day) => ({
    date: day.date,
    departments: day.date === "2026-12-15" ? [] : day.departments,
  }));
  return { id: "grill", state: "ready", ...stationShowModel(model, { days }, STATIONS[0]!)! };
}
const show = (el: OpeningHoursMonthView) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=departmentId]")!;
const choose = (el: OpeningHoursMonthView, value: string) =>
  show(el).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );

describe("Opening hours month, a station shown", () => {
  it("Show has pickable parents and indented departments and stations", async () => {
    for (const locale of ["en", "es"] as const) {
      setLocale(locale);
      const el = await mount(monthModel(), { stations: STATIONS });
      expect(show(el).options.map(({ value, label, depth }) => ({ value, label, depth }))).toEqual([
        {
          value: "show:all",
          label: locale === "en" ? "Show all" : VENUE_SERVICE_STRINGS.es["opening.show_all"],
          depth: undefined,
        },
        {
          value: "all",
          label:
            locale === "en"
              ? "All departments"
              : VENUE_SERVICE_STRINGS.es["opening.all_departments"],
          depth: undefined,
        },
        { value: "rest", label: "Restaurant", depth: 1 },
        { value: "bar", label: "Bar", depth: 1 },
        {
          value: "show:stations",
          label:
            locale === "en"
              ? "All prep stations"
              : VENUE_SERVICE_STRINGS.es["opening.all_stations"],
          depth: undefined,
        },
        { value: "station:grill", label: "Grill", depth: 1 },
        { value: "station:cold", label: "Cold kitchen", depth: 1 },
      ]);
      el.remove();
    }
  });

  it("with no stations Show lists all departments without groups", async () => {
    const el = await mount(monthModel(), { departmentId: "bar" });
    expect(show(el).options).toEqual([
      { value: "all", fixed: true, label: "All departments" },
      { value: "rest", label: "Restaurant", depth: 1 },
      { value: "bar", label: "Bar", depth: 1 },
    ]);
    expect(show(el).value).toBe("bar");
  });

  it("choosing a station sends month-station-change", async () => {
    const el = await mount(monthModel(), { stations: STATIONS, station: grill() });
    expect(show(el).value).toBe("station:grill");
    const stations = events<{ stationId: string }>(el, "month-station-change");
    const departments = events<{ departmentId: string }>(el, "month-department-change");
    choose(el, "station:grill");
    choose(el, "station:cold");
    expect(stations).toEqual([{ stationId: "cold" }]);
    choose(el, "rest");
    expect(departments).toEqual([{ departmentId: "rest" }]);
    expect(show(el).value).toBe("station:grill");
  });

  it("a station draws its own row, and its dates still open the box", async () => {
    const el = await mount(monthModel(), { stations: STATIONS, station: grill() });
    expect(testId(el, "rows")).toBeNull();
    expect(root(el).querySelector('.named-track wt-icon[name="prep-station"]')).not.toBeNull();
    const monday = cell(el, "2026-12-07");
    expect(
      [...monday.querySelectorAll<HTMLElement>(".track")].map((row) => row.dataset.row),
    ).toEqual(["grill"]);
    const sunday = cell(el, "2026-12-06");
    expect(sunday.querySelector('[data-test="no-orders"]')).toBeNull();
    await named(dayButton(el, "2026-12-06")).toHaveAccessibleName(
      containing("Prep station Grill: 10:00–02:00"),
    );
    expect(root(el).querySelectorAll("td[data-date] button.day")).toHaveLength(
      monthModel().days.length,
    );
    const sent = events<CalendarDayOpen>(el, "calendar-day-open");
    await userEvent.click(dayButton(el, "2026-12-07"));
    expect(sent.map(({ date }) => date)).toEqual(["2026-12-07"]);
  });

  it("a drag on a station's dates never stages an hours edit", async () => {
    const el = await mount(monthModel(), { stations: STATIONS, station: grill() });
    const runs = events<CalendarDaysOpen>(el, "calendar-days-open");
    await commands.mouseDrag(DRAG.map(daySel));
    await el.updateComplete;
    expect(pressed(el)).toEqual([]);
    await userEvent.dblClick(dayButton(el, "2026-12-22"));
    await el.updateComplete;
    expect(runs).toEqual([]);
  });

  it("a date no department sends on reads Closed once", async () => {
    for (const [locale, words] of [
      ["en", "Closed"],
      ["es", VENUE_SERVICE_STRINGS.es["month.no_orders"]],
    ] as const) {
      setLocale(locale);
      const el = await mount(monthModel(), { stations: STATIONS, station: grill() });
      const none = cell(el, "2026-12-15");
      expect([...none.querySelectorAll('[data-test="no-orders"]')].map(text)).toEqual([words]);
      expect(none.querySelectorAll(".track")).toHaveLength(0);
      await named(dayButton(el, "2026-12-15")).toHaveAccessibleName(containing(words));
      expect(dayButton(el, "2026-12-15").ariaLabel ?? "").not.toContain("Restaurant");
      el.remove();
    }
    setLocale("en");
    const station = grill() as Extract<StationShow, { state: "ready" }>;
    const el = await mount(monthModel(), {
      stations: STATIONS,
      station: {
        ...station,
        model: {
          ...station.model,
          days: station.model.days.map((day) => ({ ...day, departments: [] })),
        },
        departments: [],
      },
    });
    for (const day of monthModel().days)
      expect(
        [...cell(el, day.date).querySelectorAll('[data-test="no-orders"]')].map(text),
        day.date,
      ).toEqual(day.closedAllDay ? [] : ["Closed"]);
  });

  it("draws Closed muted, as the Week does", async () => {
    const el = await mount(monthModel(), { stations: STATIONS, station: grill() });
    applyTokens(el);
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-text-muted)";
    applyTokens(probe);
    el.after(probe);
    hosts.push(probe);
    const none = cell(el, "2026-12-15").querySelector<HTMLElement>('[data-test="no-orders"]')!;
    expect(getComputedStyle(none).color).toBe(getComputedStyle(probe).color);
    expect(getComputedStyle(probe).color).not.toBe(getComputedStyle(el).color);
  });

  it("uses the all-day name's Closed instead of repeating it below", async () => {
    const el = await mount(monthModel(), { stations: STATIONS, station: grill() });
    const closed = cell(el, "2026-12-25");
    expect(text(closed.querySelector('[data-test="name"]'))).toBe("Christmas Day · Closed");
    expect(closed.querySelector('[data-test="no-orders"]')).toBeNull();
  });

  it("loading keeps the picker without dates", async () => {
    const el = await mount(monthModel(), {
      stations: STATIONS,
      station: { id: "grill", state: "loading" },
    });
    expect(root(el).querySelector("table")).toBeNull();
    expect(testId(el, "always-open")).toBeNull();
    expect(root(el).querySelector(".head")).not.toBeNull();
    expect(testId(el, "station-explanation")).toBeNull();
    expect(show(el).value).toBe("station:grill");
  });

  it("keeps Show inside a phone's window with a long unbroken department name", async () => {
    const [width, height] = [window.innerWidth, window.innerHeight];
    await page.viewport(390, 800);
    try {
      expect(window.innerWidth).toBe(390);
      const long = "W".repeat(60);
      const departments = DEPARTMENTS.map((d) => (d.id === "bar" ? { ...d, name: long } : d));
      const el = await mount(monthModel(), {
        departments,
        departmentId: "bar",
        stations: STATIONS,
      });
      await show(el).updateComplete;
      expect(show(el).getBoundingClientRect().right).toBeLessThanOrEqual(390);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    } finally {
      await page.viewport(width, height);
    }
  });
});

it("shows midnight as 00:00 in the period bar and the full opening span", async () => {
  const model = monthModel();
  const day = model.days.find((d) => d.date === "2026-12-01")!;
  day.departments[0]!.ranges = [
    { periodId: "lunch", startsAt: "09:00", endsAt: "23:15" },
    { periodId: "dinner", startsAt: "23:15", endsAt: "00:00" },
  ];
  const el = await mount(model, { departmentId: "rest" });
  const spans = [...cell(el, day.date).querySelectorAll<HTMLElement>(".segment")];
  expect(spans.map((span) => span.title)).toEqual(["09:00–23:15", "23:15–00:00"]);
  expect(percent(spans[0]!.style.left)).toBeCloseTo(12.5);
  expect(percent(spans[1]!.style.left) + percent(spans[1]!.style.width)).toBeCloseTo(75);
  await named(dayButton(el, day.date)).toHaveAccessibleName(containing("Restaurant: 09:00–00:00"));
});

it.each([390, 1280])("names department rows and offers Show all at %s pixels", async (width) => {
  await page.viewport(width, 1000);
  const el = await mount(monthModel(), { stations: STATIONS });
  expect(show(el).options.map(({ value }) => value)).toContain("show:all");
  if (width === 390) {
    expect(text(testId(el, "rows"))).toBe("Top bar: Restaurant · Bottom: Bar");
    expect(cell(el, "2026-12-01").querySelector('[data-test="row-name"]')).toBeNull();
    el.departmentId = "bar";
    await el.updateComplete;
    expect(text(testId(el, "rows"))).toBe("Bar");
  } else {
    const day = cell(el, "2026-11-30");
    expect(
      [...day.querySelectorAll('[data-test="row-name"]')]
        .filter((name) => name.checkVisibility({ visibilityProperty: true }))
        .map(text),
    ).toEqual(["Restaurant", "Bar"]);
  }
});
it.each([390, 1280])(
  "keeps one Closed on an all-day closed station date at %s pixels",
  async (width) => {
    await page.viewport(width, 1000);
    const el = await mount(monthModel(), { stations: STATIONS, station: grill() });
    const day = cell(el, "2026-12-25");
    expect(drawn(day).match(/Closed/g)).toHaveLength(1);
    await named(dayButton(el, "2026-12-25")).toHaveAccessibleName(/^(?!.*Closed.*Closed).*Closed/);
  },
);
it("retains department rows while Show all's station read is loading", async () => {
  const el = await mount(monthModel(), {
    stations: STATIONS,
    show: "all",
    station: { id: "", state: "loading" },
  });
  expect(cell(el, "2026-12-01").querySelectorAll(".segment").length).toBeGreaterThan(0);
});

it.each([1280, 390].flatMap((width) => ["light", "dark"].map((theme) => ({ width, theme }))))(
  "draws solid special-day runs with separate ids and week ends at $width px in $theme",
  async ({ width, theme }) => {
    await page.viewport(width, 844);
    const model = monthModel();
    model.seasons = model.seasons.map((season) => ({ ...season, colour: "purple" }));
    for (const day of model.days)
      day.specialDay = ["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"].includes(day.date)
        ? { id: "fair", name: "Fair" }
        : day.date === "2026-12-22"
          ? { id: "next", name: "Next fair" }
          : null;
    const el = await mount(model);
    el.dataset.theme = theme;
    applyTokens(el);
    const run = (date: string) =>
      cell(el, date).querySelector<HTMLElement>('[data-test="special-run"]')!;
    if (width === 390) {
      const marked = getComputedStyle(dayButton(el, "2026-12-19"));
      const ordinary = getComputedStyle(dayButton(el, "2026-12-23"));
      expect(marked.borderTopColor).not.toBe(ordinary.borderTopColor);
      expect(marked.borderTopLeftRadius).not.toBe("0px");
      expect(run("2026-12-19")).toBeNull();
      return;
    }
    const mark = run("2026-12-19");
    expect(mark).not.toBeNull();
    expect(getComputedStyle(mark).borderTopStyle).toBe("solid");
    const surface = document.createElement("span");
    surface.style.background = "var(--wt-color-surface)";
    el.shadowRoot!.append(surface);
    expect(getComputedStyle(mark).backgroundColor).toBe(getComputedStyle(surface).backgroundColor);
    expect(getComputedStyle(mark).borderTopColor).not.toBe(getComputedStyle(mark).backgroundColor);
    surface.remove();
    expect(mark.hasAttribute("data-joins-previous")).toBe(true);
    expect(mark.hasAttribute("data-joins-next")).toBe(true);
    expect(
      Math.abs(mark.getBoundingClientRect().right - run("2026-12-20").getBoundingClientRect().left),
    ).toBeLessThanOrEqual(1);
    expect(run("2026-12-20").hasAttribute("data-joins-next")).toBe(false);
    expect(run("2026-12-21").hasAttribute("data-joins-previous")).toBe(false);
    expect(run("2026-12-21").hasAttribute("data-joins-next")).toBe(false);
    expect(run("2026-12-22").hasAttribute("data-joins-previous")).toBe(false);
    expect(run("2026-12-23")).toBeNull();
    expect(getComputedStyle(dayButton(el, "2026-12-23")).borderTopStyle).toBe("solid");
    await page.viewport(1280, 800);
  },
);

it("puts the key below the last day on a phone and above the grid on desktop", async () => {
  await page.viewport(390, 844);
  const el = await mount();
  applyTokens(el);
  const days = () => root(el).querySelector(".picking")!.getBoundingClientRect();
  const key = () => testId(el, "calendar-key")!.getBoundingClientRect();
  await expect.poll(() => key().top >= days().bottom).toBe(true);
  await page.viewport(1280, 800);
  await expect.poll(() => key().bottom <= days().top).toBe(true);
});
