import { GALICIAN_HOLIDAY_NAMES } from "@waitron/country-packs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { choiceButton } from "../testing/dashboard-choices.js";
import { page, userEvent } from "vitest/browser";
import { EMPTY_REQUIRED, applyTokens, setHelpMode } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import type { HolidayFact } from "../hours-types.js";
import type { SpecialDayDetail } from "../special-days.js";
import type { SpecialDayPainter } from "./special-day-painter.js";
import {
  deleteDialog,
  deletePart,
  deleteRefusal,
  frame,
  grid,
  painterModel,
  pick as pickArea,
  part,
  recurrenceSwitch,
  settle,
  specialDayApi,
  storedDay,
  widePainter,
  type SpecialDayAnswers,
  type Write,
} from "../testing/special-day-painter-fixture.js";
import { t, VENUE_SERVICE_STRINGS } from "./strings.js";
import "./special-day-painter.js";
import {
  clockChangeConflict,
  clockChangeConflictSentence,
} from "../testing/clock-change-conflict.js";

let painter: SpecialDayPainter | undefined;
beforeAll(widePainter);
beforeEach(() => setLocale("en"));
afterEach(() => {
  setHelpMode(false);
  painter?.remove();
  painter = undefined;
  setLocale("en");
});

interface Options extends SpecialDayAnswers {
  occurrence?: string;
  specialDayId?: string | null;
  date?: string | null;
  lastDate?: string | null;
  initialDates?: readonly string[] | null;
  addDate?: string | null;
  holidays?: readonly HolidayFact[];
  readOnly?: boolean;
}
async function mount(options: Options = {}) {
  const writes: Write[] = [];
  const events: { type: string; detail: unknown }[] = [];
  painter = document.createElement("special-day-painter");
  painter.api = specialDayApi(writes, { days: { sd1: storedDay() }, ...options });
  const lists: Promise<unknown>[] = [];
  const list = painter.api.specialDays.listSpecialDays.bind(painter.api.specialDays);
  painter.api.specialDays.listSpecialDays = (...args) => {
    const answer = list(...args);
    lists.push(answer);
    return answer;
  };
  painter.model = painterModel();
  painter.specialDayId = options.specialDayId === undefined ? "sd1" : options.specialDayId;
  painter.date = options.date ?? null;
  painter.occurrence = options.occurrence ?? "";
  painter.lastDate = options.lastDate ?? null;
  painter.initialDates = options.initialDates ?? null;
  painter.addDate = options.addDate ?? null;
  painter.holidays = options.holidays ?? [];
  painter.readOnly = options.readOnly ?? false;
  painter.open = true;
  for (const type of [
    "special-day-saved",
    "special-day-deleted",
    "special-day-navigate",
    "painter-close",
  ])
    painter.addEventListener(type, (event) =>
      events.push({ type, detail: (event as CustomEvent).detail }),
    );
  applyTokens(painter);
  document.body.append(painter);
  await loaded(painter);
  return { painter, writes, events, lists };
}
async function loaded(el: SpecialDayPainter) {
  await settle(el);
  await expect.poll(() => part(el, "loading")).toBeNull();
  await settle(el);
}
const holiday = (date: string, name: string): HolidayFact => ({
  id: `h-${date}`,
  date,
  name,
  scope: "national",
  sourceId: "es",
});
/** Every date the chips hold, a run's dates each. */
const chips = (el: SpecialDayPainter) =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=date-chip]")].flatMap((chip) =>
    chip.dataset.dates!.split(" "),
  );
const chipLabels = (el: SpecialDayPainter) =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=date-chip]")].map((chip) =>
    chip.querySelector("[data-test=date-label]")!.textContent!.trim(),
  );
const removeRun = async (el: SpecialDayPainter, first: string) => {
  el.shadowRoot!.querySelector<HTMLElement>(
    `[data-test=date-chip][data-date="${first}"] [data-test=remove-date]`,
  )!.click();
  await settle(el);
};
const dated = (...dates: string[]) =>
  storedDay({ dates: dates.map((date) => ({ date, closedAllDay: false })) });
const tick = (el: SpecialDayPainter, date: string) =>
  el.shadowRoot!.querySelector<HTMLInputElement>(`input[name="venueClosed.${date}"]`)!;
const saveButton = (el: SpecialDayPainter) =>
  frame(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
async function typeName(el: SpecialDayPainter, value: string) {
  el.shadowRoot!.querySelector("wt-input[name=name]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await settle(el);
}
async function addDates(el: SpecialDayPainter, dates: string[]) {
  if (!el.shadowRoot!.querySelector("add-dates-calendar")) {
    part(el, "add-dates")!.click();
    await settle(el);
  }
  el.shadowRoot!.querySelector("add-dates-calendar")!.dispatchEvent(
    new CustomEvent("add-dates", { detail: { dates }, bubbles: true, composed: true }),
  );
  await settle(el);
}
async function save(el: SpecialDayPainter, writes: Write[]) {
  const before = writes.length;
  saveButton(el).click();
  await expect.poll(() => writes.length).toBe(before + 1);
  await expect.poll(() => frame(el).busy).toBe(false);
  await settle(el);
}

describe("a stored special day", () => {
  it("keeps the Name focus ring inside the wide editor's scrolling panel", async () => {
    const before = [window.innerWidth, window.innerHeight] as const;
    await page.viewport(1440, 900);
    try {
      const { painter } = await mount();
      const name = painter.shadowRoot!.querySelector("wt-input[name=name]")!;
      name.shadowRoot!.querySelector("input")!.focus();
      await userEvent.tab();
      await userEvent.tab({ shift: true });
      const field = name.shadowRoot!.querySelector('[part="field"]')!;
      const bounds = field.getBoundingClientRect();
      const panel = part(painter, "panel")!.getBoundingClientRect();
      const style = getComputedStyle(field);
      const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      expect(style.outlineStyle).toBe("solid");
      expect(
        Math.min(bounds.left - panel.left, panel.right - bounds.right, bounds.top - panel.top),
      ).toBeGreaterThanOrEqual(reach);
    } finally {
      await page.viewport(...before);
    }
  });

  it("opens on its stored facts: name, a chip and a column per date, and each date's Closed tick", async () => {
    const { painter } = await mount();
    expect(frame(painter).heading).toBe("Christmas dinners: special day, 14–⁠15 Dec, 25 Dec");
    expect(
      painter.shadowRoot!.querySelector<HTMLElement & { value: string }>("wt-input[name=name]")!
        .value,
    ).toBe("Christmas dinners");
    expect(chips(painter)).toEqual(["2026-12-14", "2026-12-15", "2026-12-25"]);
    expect(grid(painter).columns.map(({ key, label }) => ({ key, label }))).toEqual([
      { key: "2026-12-14", label: "Mon 14 Dec" },
      { key: "2026-12-15", label: "Tue 15 Dec" },
      { key: "2026-12-25", label: "Fri 25 Dec" },
    ]);
    expect([tick(painter, "2026-12-14").checked, tick(painter, "2026-12-25").checked]).toEqual([
      false,
      true,
    ]);
    expect(tick(painter, "2026-12-14").closest("paint-grid")).toBeNull();
    expect(
      painter
        .shadowRoot!.querySelector('[name="closed.2026-12-14"]')!
        .closest(".closure-ticks")!
        .getAttribute("slot"),
    ).toBe("column-head-2026-12-14");
    expect(saveButton(painter).disabled).toBe(true);
  });

  it("labels its columns in the dashboard's language and never with the business-day window", async () => {
    setLocale("es");
    const { painter } = await mount();
    const labels = grid(painter).columns.map(({ label }) => label);
    expect(labels[0]).toMatch(/^lun\.? 14 dic/);
    const headings = [...grid(painter).shadowRoot!.querySelectorAll(".heading")].map(
      (heading) => heading.textContent ?? "",
    );
    expect(headings.some((text) => text.includes("→"))).toBe(false);
    expect(labels.some((text) => text.includes("→"))).toBe(false);
  });

  it("a change of special day reseeds from the new one, and a read that lands late is dropped", async () => {
    let release!: () => void;
    const slow = new Promise<void>((resolve) => (release = resolve));
    const other = storedDay({
      id: "sd2",
      name: "Fair week",
      dates: [{ date: "2027-04-20", closedAllDay: false }],
    });
    const { painter } = await mount({ days: { sd1: storedDay(), sd2: other } });
    await typeName(painter, "Edited");
    const api = painter.api.specialDays;
    const read = api.readSpecialDay.bind(api);
    api.readSpecialDay = async (id, options) => {
      const detail = await read(id, options);
      if (id === "sd1") await slow;
      return detail;
    };
    painter.specialDayId = "sd1";
    painter.specialDayId = "sd2";
    await loaded(painter);
    expect(frame(painter).heading).toBe("Fair week: special day, 20 Apr");
    expect(chips(painter)).toEqual(["2027-04-20"]);
    expect(saveButton(painter).disabled).toBe(true);
    painter.specialDayId = "sd1";
    await settle(painter);
    painter.specialDayId = "sd2";
    await loaded(painter);
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await settle(painter);
    expect(frame(painter).heading).toBe("Fair week: special day, 20 Apr");
  });

  it("a read that fails says so in the header and offers nothing to save", async () => {
    const { painter } = await mount({ specialDayId: "gone" });
    expect(
      painter.shadowRoot!.querySelector('[slot="hint"] [data-first-read-failed]')?.textContent,
    ).toContain("This special day could not be loaded.");
    expect(getComputedStyle(painter.shadowRoot!.querySelector('[slot="hint"]')!).marginTop).toBe(
      "16px",
    );
    expect(saveButton(painter).disabled).toBe(true);
  });

  it.each([1280, 390, 360])(
    "Delete sits after Cancel with the danger look, and Save stands alone at the end (%i px)",
    async (width) => {
      const old = [window.innerWidth, window.innerHeight];
      try {
        if (width === 360) setLocale("es");
        await page.viewport(width, 844);
        const { painter } = await mount();
        const bar = frame(painter).shadowRoot!;
        const remove = part<HTMLElement & { variant: string }>(painter, "delete")!;
        expect(remove.variant).toBe("danger");
        if (width === 360) {
          expect(remove.textContent!.trim()).toBe(VENUE_SERVICE_STRINGS.es["special.delete_day"]);
          for (const action of [
            frameButton(painter, "cancel"),
            remove,
            frameButton(painter, "save"),
          ])
            expect(
              getComputedStyle(action.shadowRoot!.querySelector("button")!).paddingInline,
            ).toBe("8px");
        }
        const [quit, at, keep] = [
          bar.querySelector("[data-test=cancel]")!.getBoundingClientRect(),
          remove.getBoundingClientRect(),
          bar.querySelector("[data-test=save]")!.getBoundingClientRect(),
        ];
        expect(quit.right).toBeLessThanOrEqual(at.left);
        if (width === 360) expect(at.height).toBe(44);
        if (width === 360) expect(Math.round(keep.left - at.right)).toBeGreaterThanOrEqual(12);
        else expect(keep.left - at.right).toBeGreaterThanOrEqual(16);
        if (width < 720) expect(at.left - quit.right).toBe(8);
        for (const [x, y] of [
          [quit, at],
          [at, keep],
          [quit, keep],
        ] as const) {
          expect(x.top).toBeLessThan(y.bottom);
          expect(y.top).toBeLessThan(x.bottom);
        }
        for (const box of [quit, at, keep]) {
          expect(box.width).toBeGreaterThan(0);
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width + 1);
        }
      } finally {
        await page.viewport(old[0]!, old[1]!);
      }
    },
  );
});

describe("a stored special day opened with a date to add", () => {
  it("holds the date as an unsaved change, saves nothing until Save, and sends it then", async () => {
    const { painter, writes, events } = await mount({ addDate: "2026-12-20" });
    expect(chips(painter)).toEqual(["2026-12-14", "2026-12-15", "2026-12-20", "2026-12-25"]);
    expect(tick(painter, "2026-12-20").checked).toBe(false);
    expect(saveButton(painter).disabled).toBe(false);
    expect(writes).toEqual([]);
    expect(events).toEqual([]);
    await save(painter, writes);
    expect(writes[0]).toMatchObject({
      url: "/management-api/venue-service/special-days/sd1",
      method: "PUT",
      body: {
        dates: [
          { date: "2026-12-14", closedAllDay: false },
          { date: "2026-12-15", closedAllDay: false },
          { date: "2026-12-20", closedAllDay: false },
          { date: "2026-12-25", closedAllDay: true },
        ],
      },
    });
  });

  it("adds nothing for a date the day already holds, and a change of the date to add starts again from the stored day with that date", async () => {
    const { painter } = await mount({ addDate: "2026-12-15" });
    expect(chips(painter)).toEqual(["2026-12-14", "2026-12-15", "2026-12-25"]);
    expect(saveButton(painter).disabled).toBe(true);
    await typeName(painter, "Edited");
    painter.addDate = "2026-12-20";
    await loaded(painter);
    expect(chips(painter)).toEqual(["2026-12-14", "2026-12-15", "2026-12-20", "2026-12-25"]);
    expect(
      painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!
        .value,
    ).toBe("Christmas dinners");
  });

  it("once saved, keeps the saved state while the address still names the date, reading nothing again", async () => {
    const { painter, writes } = await mount({ addDate: "2026-12-20" });
    let reads = 0;
    const api = painter.api.specialDays;
    const read = api.readSpecialDay.bind(api);
    api.readSpecialDay = (...args) => {
      reads++;
      return read(...args);
    };
    await save(painter, writes);
    await loaded(painter);
    expect(reads).toBe(0);
    expect(chips(painter)).toEqual(["2026-12-14", "2026-12-15", "2026-12-20", "2026-12-25"]);
    expect(saveButton(painter).disabled).toBe(true);
  });
});

describe("a new special day", () => {
  it("opens the special day editor in the Basque preview", async () => {
    setLocale("eu-ES");
    const { painter } = await mount({ specialDayId: null, date: "2026-12-24" });
    expect(frame(painter).heading).toBe("Gehitu egun berezia");
    const details = painter.shadowRoot!.querySelector("wt-disclosure")!;
    if (!details.open) {
      details.shadowRoot!.querySelector<HTMLButtonElement>("[part=header]")!.click();
      await details.whenSettled();
    }
    await expect.element(page.getByRole("switch", { name: "Urtero", exact: true })).toBeVisible();
  });

  it("starts on the date it was opened on, with no name, and offers no Delete", async () => {
    const { painter } = await mount({ specialDayId: null, date: "2026-12-24" });
    expect(frame(painter).heading).toBe("Add special day");
    expect(chips(painter)).toEqual(["2026-12-24"]);
    expect(grid(painter).columns.map(({ key }) => key)).toEqual(["2026-12-24"]);
    expect(part(painter, "delete")).toBeNull();
    expect(saveButton(painter).disabled).toBe(true);
  });

  it("starts with no dates when opened on none", async () => {
    const { painter } = await mount({ specialDayId: null });
    expect(chips(painter)).toEqual([]);
    expect(grid(painter)).toBeNull();
    expect(part(painter, "no-dates")).not.toBeNull();
  });

  it("a new day on a run holds every date of it", async () => {
    const { painter } = await mount({
      specialDayId: null,
      date: "2026-10-20",
      lastDate: "2026-10-23",
    });
    expect(chips(painter)).toEqual(["2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23"]);
    expect(grid(painter).columns.map(({ key }) => key)).toEqual(chips(painter));
    expect(saveButton(painter).disabled).toBe(true);
    await typeName(painter, "Autumn fair");
    expect(saveButton(painter).disabled).toBe(false);
  });

  it("seeds only the selected dates and keeps edits when the same values are handed in again", async () => {
    const { painter } = await mount({
      specialDayId: null,
      initialDates: ["2026-10-20", "2026-10-23"],
    });
    expect(chips(painter)).toEqual(["2026-10-20", "2026-10-23"]);
    await typeName(painter, "Autumn outing");
    painter.initialDates = ["2026-10-23", "2026-10-20"];
    await settle(painter);
    expect(
      painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!
        .value,
    ).toBe("Autumn outing");
    painter.initialDates = ["2026-10-20", "2026-10-27"];
    await settle(painter);
    expect(chips(painter)).toEqual(["2026-10-20", "2026-10-27"]);
    expect(
      painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!
        .value,
    ).toBe("");
  });

  it("a new day on a run takes the first date's holiday name", async () => {
    const { painter } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      lastDate: "2026-12-27",
      holidays: [holiday("2026-12-26", "St Stephen's Day"), holiday("2026-12-25", "Christmas Day")],
    });
    expect(
      painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!
        .value,
    ).toBe("Christmas Day");
    expect(chips(painter)).toEqual(["2026-12-25", "2026-12-26", "2026-12-27"]);
  });

  it("a change of the run's last date starts again from the new run", async () => {
    const { painter } = await mount({
      specialDayId: null,
      date: "2026-10-20",
      lastDate: "2026-10-23",
    });
    painter.lastDate = "2026-10-21";
    await settle(painter);
    expect(chips(painter)).toEqual(["2026-10-20", "2026-10-21"]);
  });
});

describe("opened on a public holiday", () => {
  const christmasDay = [holiday("2026-12-25", "Christmas Day")];
  const named = (id: string, name: string, dates: string[]): SpecialDayDetail =>
    storedDay({
      id,
      name,
      dates: dates.map((date) => ({ date, closedAllDay: date.endsWith("-24") })),
    });
  async function listed(el: SpecialDayPainter, lists: Promise<unknown>[]) {
    await Promise.allSettled(lists);
    await settle(el);
  }
  const nameValue = (el: SpecialDayPainter) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")?.value;

  it("starts on the holiday's name and date, and Save sends exactly that unchanged", async () => {
    const { painter, writes, lists } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
    });
    await listed(painter, lists);
    expect(lists).toHaveLength(1);
    expect(part(painter, "offer")).toBeNull();
    expect(nameValue(painter)).toBe("Christmas Day");
    expect(chips(painter)).toEqual(["2026-12-25"]);
    expect(saveButton(painter).disabled).toBe(false);
    await save(painter, writes);
    expect(writes).toEqual([
      {
        url: "/management-api/venue-service/special-days",
        method: "POST",
        body: {
          name: "Christmas Day",
          repeatsYearly: false,
          dates: [{ date: "2026-12-25", closedAllDay: false }],
          expectedClockRevision: 4,
        },
      },
    ]);
    expect(saveButton(painter).disabled).toBe(true);
  });

  it("closes at once when nothing was changed from the pre-fill", async () => {
    const { painter, events } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
    });
    frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=dismiss]")!.click();
    await expect.poll(() => painter.open).toBe(false);
    expect(events.map(({ type }) => type)).toEqual(["painter-close"]);
  });

  it("first offers the special day of the same name, and only that name", async () => {
    const days = { sd1: storedDay(), sd2: named("sd2", "Christmas Day", ["2025-12-25"]) };
    const offered = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
      days,
    });
    await listed(offered.painter, offered.lists);
    expect(part(offered.painter, "offer")!.textContent).toContain(
      "A special day called Christmas Day already exists.",
    );
    expect(part(offered.painter, "add-to")!.textContent!.trim()).toBe("Add to Christmas Day");
    expect(part(offered.painter, "new-instead")!.textContent!.trim()).toBe("Add special day");
    expect(nameValue(offered.painter)).toBeUndefined();
    expect(saveButton(offered.painter).disabled).toBe(true);
    frame(offered.painter).dispatchEvent(new CustomEvent("painter-save"));
    await settle(offered.painter);
    expect(offered.writes).toEqual([]);
    offered.painter.remove();

    const other = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
      days: { sd2: named("sd2", "Christmas Day dinners", ["2025-12-25"]) },
    });
    await listed(other.painter, other.lists);
    expect(part(other.painter, "offer")).toBeNull();
    expect(nameValue(other.painter)).toBe("Christmas Day");
  });

  it("never offers on an ordinary date or a stored day, and asks for no list there", async () => {
    const days = {
      sd1: storedDay({ name: "Christmas Day" }),
      sd2: named("sd2", "Christmas Day", []),
    };
    const ordinary = await mount({
      specialDayId: null,
      date: "2026-12-24",
      holidays: christmasDay,
      days,
    });
    await listed(ordinary.painter, ordinary.lists);
    expect(ordinary.lists).toHaveLength(0);
    expect(part(ordinary.painter, "offer")).toBeNull();
    expect(nameValue(ordinary.painter)).toBe("");
    ordinary.painter.remove();

    const stored = await mount({ date: "2026-12-25", holidays: christmasDay, days });
    await listed(stored.painter, stored.lists);
    expect(stored.lists).toHaveLength(0);
    expect(part(stored.painter, "offer")).toBeNull();
  });

  it("Add to opens that special day with the date added to its draft, and saves nothing", async () => {
    const days = {
      sd1: storedDay(),
      sd2: named("sd2", "Christmas Day", ["2025-12-24", "2025-12-25"]),
    };
    const { painter, writes, events, lists } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
      days,
    });
    await listed(painter, lists);
    part(painter, "add-to")!.click();
    await loaded(painter);
    await expect.poll(() => chips(painter)).toEqual(["2025-12-24", "2025-12-25", "2026-12-25"]);
    expect(part(painter, "offer")).toBeNull();
    expect(nameValue(painter)).toBe("Christmas Day");
    expect(tick(painter, "2025-12-24").checked).toBe(true);
    expect(tick(painter, "2025-12-25").checked).toBe(false);
    expect(tick(painter, "2026-12-25").checked).toBe(false);
    expect(writes).toEqual([]);
    expect(events).toEqual([{ type: "special-day-navigate", detail: { specialDayId: "sd2" } }]);
    expect(saveButton(painter).disabled).toBe(false);
    expect(part(painter, "delete")).not.toBeNull();

    painter.specialDayId = "sd2";
    await settle(painter);
    expect(chips(painter)).toEqual(["2025-12-24", "2025-12-25", "2026-12-25"]);

    await save(painter, writes);
    expect(writes).toEqual([
      {
        url: "/management-api/venue-service/special-days/sd2",
        method: "PUT",
        body: {
          name: "Christmas Day",
          repeatsYearly: false,
          dates: [
            { date: "2025-12-24", closedAllDay: true },
            { date: "2025-12-25", closedAllDay: false },
            { date: "2026-12-25", closedAllDay: false },
          ],
          expectedClockRevision: 4,
        },
      },
    ]);
  });

  it("Add to on a run adds every date of the run to that special day", async () => {
    const days = { sd2: named("sd2", "Christmas Day", ["2025-12-25", "2026-12-26"]) };
    const { painter, writes, lists } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      lastDate: "2026-12-27",
      holidays: christmasDay,
      days,
    });
    await listed(painter, lists);
    part(painter, "add-to")!.click();
    await loaded(painter);
    await expect
      .poll(() => chips(painter))
      .toEqual(["2025-12-25", "2026-12-25", "2026-12-26", "2026-12-27"]);
    expect(writes).toEqual([]);
    await save(painter, writes);
    expect(
      (writes[0]!.body as { dates: { date: string }[] }).dates.map(({ date }) => date),
    ).toEqual(["2025-12-25", "2026-12-25", "2026-12-26", "2026-12-27"]);
  });

  it("Add to a day that already holds the date opens it unchanged", async () => {
    const days = { sd2: named("sd2", "Christmas Day", ["2026-12-25"]) };
    const { painter, lists } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
      days,
    });
    await listed(painter, lists);
    part(painter, "add-to")!.click();
    await loaded(painter);
    await expect.poll(() => part(painter, "offer")).toBeNull();
    expect(chips(painter)).toEqual(["2026-12-25"]);
    expect(saveButton(painter).disabled).toBe(true);
  });

  it("offers the same-named day with the latest date, and the lowest id on a tie", async () => {
    const pick = async (days: Record<string, SpecialDayDetail>) => {
      const { painter, events, lists } = await mount({
        specialDayId: null,
        date: "2026-12-25",
        holidays: christmasDay,
        days,
      });
      await listed(painter, lists);
      part(painter, "add-to")!.click();
      await expect.poll(() => events.length).toBe(1);
      painter.remove();
      return (events[0]!.detail as { specialDayId: string }).specialDayId;
    };
    expect(
      await pick({
        sd1: named("sd1", "Christmas Day", []),
        sd2: named("sd2", "Christmas Day", ["2023-12-25", "2024-12-25"]),
        sd3: named("sd3", "Christmas Day", ["2025-12-25"]),
      }),
    ).toBe("sd3");
    expect(
      await pick({
        sd5: named("sd5", "Christmas Day", ["2025-12-25"]),
        sd4: named("sd4", "Christmas Day", ["2025-12-25"]),
        sd1: named("sd1", "Christmas Day", []),
      }),
    ).toBe("sd4");
  });

  it("Add special day keeps the pre-filled new day", async () => {
    const days = { sd2: named("sd2", "Christmas Day", ["2025-12-25"]) };
    const { painter, writes, events, lists } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
      days,
    });
    await listed(painter, lists);
    part(painter, "new-instead")!.click();
    await settle(painter);
    expect(part(painter, "offer")).toBeNull();
    expect(nameValue(painter)).toBe("Christmas Day");
    expect(chips(painter)).toEqual(["2026-12-25"]);
    expect(part(painter, "delete")).toBeNull();
    await save(painter, writes);
    expect(writes[0]!.method).toBe("POST");
    expect(events.map(({ type }) => type)).toEqual(["special-day-saved"]);
  });

  it("a list that fails, or lands after the painter moved on, offers nothing", async () => {
    const days = { sd1: storedDay(), sd2: named("sd2", "Christmas Day", ["2025-12-25"]) };
    const failed = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
      days,
      failingList: true,
    });
    await listed(failed.painter, failed.lists);
    expect(part(failed.painter, "offer")).toBeNull();
    expect(nameValue(failed.painter)).toBe("Christmas Day");
    failed.painter.remove();

    let release!: () => void;
    const late = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
      days,
      listAfter: new Promise<void>((resolve) => (release = resolve)),
    });
    late.painter.specialDayId = "sd1";
    await loaded(late.painter);
    release();
    await listed(late.painter, late.lists);
    expect(part(late.painter, "offer")).toBeNull();
    expect(nameValue(late.painter)).toBe("Christmas dinners");
  });

  it("a list that answers after Save offers nothing on the day just saved", async () => {
    let release!: () => void;
    const { painter, writes, lists } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
      days: { sd2: named("sd2", "Christmas Day", ["2025-12-25"]) },
      listAfter: new Promise<void>((resolve) => (release = resolve)),
    });
    await save(painter, writes);
    expect(part(painter, "delete")).not.toBeNull();
    release();
    await listed(painter, lists);
    expect(part(painter, "offer")).toBeNull();
    expect(nameValue(painter)).toBe("Christmas Day");
  });

  it("a list that answers after the new day was edited offers nothing, and the edit stands", async () => {
    let release!: () => void;
    const { painter, writes, lists } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
      days: { sd2: named("sd2", "Christmas Day", ["2025-12-25"]) },
      listAfter: new Promise<void>((resolve) => (release = resolve)),
    });
    await addDates(painter, ["2026-12-14"]);
    release();
    await listed(painter, lists);
    expect(part(painter, "offer")).toBeNull();
    expect(chips(painter)).toEqual(["2026-12-14", "2026-12-25"]);
    await save(painter, writes);
    expect(writes[0]!.method).toBe("POST");
    expect((writes[0]!.body as { dates: unknown }).dates).toEqual([
      { date: "2026-12-14", closedAllDay: false },
      { date: "2026-12-25", closedAllDay: false },
    ]);
  });

  it("a read of the offered day that fails says so in the header", async () => {
    const days: Record<string, SpecialDayDetail> = {};
    const { painter, events, lists, writes } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: christmasDay,
      days,
      list: [{ id: "sd9", name: "Christmas Day", latestDate: null }],
    });
    await listed(painter, lists);
    const unavailable = vi.fn();
    painter.addEventListener("special-day-unavailable", unavailable);
    part(painter, "add-to")!.click();
    await expect
      .poll(
        () =>
          painter.shadowRoot!.querySelector('[slot="hint"] [data-first-read-failed]')?.textContent,
      )
      .toContain(t("special.load_error"));
    expect(unavailable).not.toHaveBeenCalled();
    expect(events).toEqual([]);
    days.sd9 = named("sd9", "Christmas Day", ["2025-12-25"]);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => chips(painter)).toEqual(["2025-12-25", "2026-12-25"]);
    expect(events).toEqual([{ type: "special-day-navigate", detail: { specialDayId: "sd9" } }]);
    expect(writes).toEqual([]);
  });
});

describe("dates", () => {
  it("are marked required as the name is, with the same star", async () => {
    const { painter } = await mount();
    const mark = painter.shadowRoot!.querySelector<HTMLElement>("#dates-label [data-required]");
    const nameMark = painter
      .shadowRoot!.querySelector("wt-input[name=name]")!
      .shadowRoot!.querySelector<HTMLElement>("[data-required]")!;
    expect(mark?.textContent).toBe(nameMark.textContent);
    expect(mark!.getAttribute("aria-hidden")).toBe("true");
    expect(getComputedStyle(mark!).color).toBe(getComputedStyle(nameMark).color);
  });

  it("adds the calendar's dates once each, in order, and a chip's remove takes its date and column away", async () => {
    const { painter } = await mount();
    await addDates(painter, ["2026-12-31", "2026-12-10", "2026-12-14"]);
    expect(chips(painter)).toEqual([
      "2026-12-10",
      "2026-12-14",
      "2026-12-15",
      "2026-12-25",
      "2026-12-31",
    ]);
    expect(grid(painter).columns.map(({ key }) => key)).toEqual(chips(painter));
    expect(painter.shadowRoot!.querySelector("add-dates-calendar")!.selected).toEqual(
      chips(painter),
    );
    await removeRun(painter, "2026-12-10");
    expect(chips(painter)).toEqual(["2026-12-14", "2026-12-15", "2026-12-25", "2026-12-31"]);
    expect(grid(painter).columns.map(({ key }) => key)).not.toContain("2026-12-10");
  });

  it("the calendar opens on the first date's month and marks dates other special days hold, not this one's", async () => {
    const { painter } = await mount({
      taken: [
        { date: "2026-12-14", id: "sd1", name: "Christmas dinners" },
        { date: "2026-12-31", id: "sd9", name: "New Year" },
      ],
    });
    part(painter, "add-dates")!.click();
    await settle(painter);
    const calendar = painter.shadowRoot!.querySelector("add-dates-calendar")!;
    expect(calendar.month).toBe("2026-12");
    await expect.poll(() => [...calendar.taken]).toEqual([["2026-12-31", "New Year"]]);
    calendar.dispatchEvent(
      new CustomEvent("month-change", {
        detail: { month: "2027-01" },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(painter);
    expect(calendar.month).toBe("2027-01");
    await expect.poll(() => calendar.taken.size).toBe(0);
    part(painter, "add-dates")!.click();
    await settle(painter);
    expect(painter.shadowRoot!.querySelector("add-dates-calendar")).toBeNull();
  });

  it("uses the saved month's holiday, season and Today in Add dates", async () => {
    const model = painterModel();
    const date = "2026-12-25";
    const { painter } = await mount({
      month: {
        month: "2026-12",
        today: date,
        businessDayClock: model.businessDayClock,
        clockRevision: model.clockRevision,
        currentBusinessDay: date,
        pending: null,
        seasons: [
          { id: "winter", startsOn: "12-01", lastDay: "02-28", name: "Winter", colour: "green" },
        ],
        days: [
          {
            date,
            inMonth: true,
            dayCutover: "06:00",
            endMinute: 1440,
            seasonId: "winter",
            specialDay: null,
            holidays: [holiday(date, "Christmas Day")],
            closedAllDay: false,
            departments: [],
          },
        ],
      },
    });
    part(painter, "add-dates")!.click();
    await settle(painter);
    const calendar = painter.shadowRoot!.querySelector("add-dates-calendar")!;
    const christmas = () =>
      calendar.shadowRoot!.querySelector(
        `[data-date="${date}"][data-tint="green"][data-holiday] button`,
      );
    await expect.poll(() => christmas()?.getAttribute("aria-current")).toBe("date");
    expect(christmas()!.getAttribute("aria-label")).toContain("Christmas Day");
  });

  it("Closed saves all-day paint for the chosen department and date only", async () => {
    const { painter, writes } = await mount();
    painter.shadowRoot!.querySelector<HTMLInputElement>('input[name="closed.2026-12-15"]')!.click();
    await settle(painter);
    await save(painter, writes);
    expect(writes[0]!.body).toEqual({
      name: "Christmas dinners",
      repeatsYearly: false,
      expectedClockRevision: 4,
      dates: [
        { date: "2026-12-14", closedAllDay: false },
        { date: "2026-12-15", closedAllDay: false },
        { date: "2026-12-25", closedAllDay: true },
      ],
      paint: [
        {
          departmentId: "d1",
          date: "2026-12-15",
          ranges: [{ periodId: null, startsAt: "06:00", endsAt: "06:00" }],
        },
      ],
    });
    expect(grid(painter).days.get("2026-12-15")).toEqual([
      { periodId: null, startsAt: "06:00", endsAt: "06:00" },
    ]);
  });

  it("department Closed uses the scheduled changeover when the season read fails", async () => {
    const { painter, writes } = await mount({ failingSeason: () => true });
    painter.model = {
      ...painter.model,
      businessDayClock: {
        ...painter.model.businessDayClock,
        cutoverChanges: [{ effectiveBusinessDay: "2026-12-15", dayCutover: "07:00" }],
      },
    };
    await settle(painter);
    await expect.poll(() => part(painter, "season-error")).not.toBeNull();
    painter.shadowRoot!.querySelector<HTMLInputElement>('input[name="closed.2026-12-15"]')!.click();
    await settle(painter);
    await save(painter, writes);
    expect((writes[0]!.body as { paint: unknown }).paint).toEqual([
      {
        departmentId: "d1",
        date: "2026-12-15",
        ranges: [{ periodId: null, startsAt: "07:00", endsAt: "07:00" }],
      },
    ]);
  });

  it("a date's Closed tick changes that date alone", async () => {
    const { painter, writes } = await mount();
    tick(painter, "2026-12-15").click();
    await settle(painter);
    expect([
      tick(painter, "2026-12-14").checked,
      tick(painter, "2026-12-15").checked,
      tick(painter, "2026-12-25").checked,
    ]).toEqual([false, true, true]);
    await save(painter, writes);
    expect((writes[0]!.body as { dates: unknown }).dates).toEqual([
      { date: "2026-12-14", closedAllDay: false },
      { date: "2026-12-15", closedAllDay: true },
      { date: "2026-12-25", closedAllDay: true },
    ]);
  });

  it("read-only, the ticks, the name, the dates and Every year cannot change and there is no Delete", async () => {
    const { painter } = await mount({ readOnly: true });
    expect(tick(painter, "2026-12-14").disabled).toBe(true);
    expect(
      painter.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("wt-input[name=name]")!
        .disabled,
    ).toBe(true);
    expect(part(painter, "add-dates")).toBeNull();
    expect(part(painter, "remove-date")).toBeNull();
    expect(recurrenceSwitch(painter).input.disabled).toBe(true);
    expect(part(painter, "delete")).toBeNull();
  });
});

describe("Every year", () => {
  const note = (el: SpecialDayPainter) => part(el, "holiday-note");

  it("shows the holiday note for a stored date saved on a holiday, and not once that date is removed", async () => {
    const { painter } = await mount();
    expect(note(painter)!.textContent!.trim()).toBe(
      "With Every year on, a date on a holiday repeats on that holiday, whatever its date that year.",
    );
    painter
      .shadowRoot!.querySelector<HTMLElement>(
        '[data-test=date-chip][data-date="2026-12-25"] [data-test=remove-date]',
      )!
      .click();
    await settle(painter);
    expect(note(painter)).toBeNull();
  });

  it("shows it for a new date on a public holiday, and not for an ordinary one", async () => {
    const holidays = [holiday("2026-12-08", "Immaculate Conception")];
    const { painter } = await mount({ specialDayId: null, date: "2026-12-07", holidays });
    expect(note(painter)).toBeNull();
    await addDates(painter, ["2026-12-08"]);
    expect(note(painter)).not.toBeNull();
  });

  it("Every year switch enables leap-day repetition", async () => {
    const { painter, writes } = await mount({ specialDayId: null, date: "2028-02-29" });
    const details = painter.shadowRoot!.querySelector("wt-disclosure")!;
    if (!details.open) {
      details.shadowRoot!.querySelector<HTMLButtonElement>("[part=header]")!.click();
      await details.whenSettled();
    }
    const repeat = page.getByRole("switch", { name: "Every year", exact: true });
    expect(repeat.elements()).toHaveLength(1);
    expect((repeat.element() as HTMLInputElement).checked).toBe(false);
    expect(part(painter, "leap-note")).toBeNull();
    await repeat.click();
    await settle(painter);
    expect(part(painter, "leap-note")!.textContent!.trim()).toBe("Repeats only in leap years");
    await typeName(painter, "Leap");
    await save(painter, writes);
    expect((writes[0]!.body as { repeatsYearly: boolean }).repeatsYearly).toBe(true);
  });

  it("explains that the season shows through", async () => {
    const { painter } = await mount();
    expect(painter.shadowRoot!.querySelector("wt-help-tooltip")!.textContent).toContain("season");
  });
});

describe("Delete", () => {
  const dialog = deleteDialog;
  const modal = (el: SpecialDayPainter) => dialog(el)!.shadowRoot!.querySelector("wt-modal")!;
  const summary = (el: SpecialDayPainter) =>
    [...dialog(el)!.shadowRoot!.querySelectorAll(".summary")].map((p) => p.textContent);
  const irreversible = (el: SpecialDayPainter) =>
    dialog(el)!.shadowRoot!.querySelector("[data-irreversible]")?.textContent;

  it("asks first in the shared delete dialog; Cancel keeps it; confirming deletes it once with the revision, says so, and closes", async () => {
    const { painter, writes, events } = await mount();
    part(painter, "delete")!.click();
    await settle(painter);
    await dialog(painter)!.updateComplete;
    expect(dialog(painter)!.open).toBe(true);
    expect(modal(painter).heading).toBe("Delete Christmas dinners?");
    expect(summary(painter)).toEqual([]);
    expect(irreversible(painter)).toBe("This can't be undone.");
    expect(deletePart(painter, "delete-cancel")!.textContent!.trim()).toBe("Cancel");
    expect(deletePart(painter, "delete-confirm")!.textContent!.trim()).toBe("Delete");
    deletePart(painter, "delete-cancel")!.click();
    await settle(painter);
    expect(dialog(painter)).toBeNull();
    expect(writes).toEqual([]);
    part(painter, "delete")!.click();
    await settle(painter);
    await dialog(painter)!.updateComplete;
    deletePart(painter, "delete-confirm")!.click();
    await expect.poll(() => events.some(({ type }) => type === "painter-close")).toBe(true);
    expect(writes).toEqual([
      {
        url: "/management-api/venue-service/special-days/sd1",
        method: "DELETE",
        body: { expectedClockRevision: 4 },
      },
    ]);
    expect(events.filter(({ type }) => type === "special-day-deleted")).toEqual([
      { type: "special-day-deleted", detail: { id: "sd1" } },
    ]);
    expect(painter.open).toBe(false);
  });

  it("shows the delete as running until the server answers", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const { painter, writes } = await mount({
      answer: (write) => (write.method === "DELETE" ? held : undefined),
    });
    part(painter, "delete")!.click();
    await settle(painter);
    await dialog(painter)!.updateComplete;
    deletePart(painter, "delete-confirm")!.click();
    await expect.poll(() => writes.length).toBe(1);
    await settle(painter);
    await dialog(painter)!.updateComplete;
    expect(dialog(painter)!.submitting).toBe(true);
    expect(deletePart(painter, "delete-confirm")!.loading).toBe(true);
    expect(deletePart(painter, "delete-cancel")!.disabled).toBe(true);
    deletePart(painter, "delete-confirm")!.click();
    release();
    await expect.poll(() => painter.open).toBe(false);
    expect(writes).toHaveLength(1);
  });

  it("in Spanish the bar's button, the heading and the confirm button share one verb", async () => {
    setLocale("es");
    const { painter } = await mount();
    expect(part(painter, "delete")!.textContent!.trim()).toBe(
      VENUE_SERVICE_STRINGS.es["special.delete_day"],
    );
    part(painter, "delete")!.click();
    await settle(painter);
    await dialog(painter)!.updateComplete;
    expect(modal(painter).heading).toBe("¿Eliminar Christmas dinners?");
    expect(irreversible(painter)).toBe(VENUE_SERVICE_STRINGS.es["venue.delete_irreversible"]);
    expect(deletePart(painter, "delete-cancel")!.textContent!.trim()).toBe("Cancelar");
    expect(deletePart(painter, "delete-confirm")!.textContent!.trim()).toBe("Eliminar");
  });

  it("a repeating day's question says it goes every year", async () => {
    const { painter } = await mount({ days: { sd1: storedDay({ repeatsYearly: true }) } });
    part(painter, "delete")!.click();
    await settle(painter);
    await dialog(painter)!.updateComplete;
    expect(modal(painter).heading).toBe("Delete Christmas dinners?");
    expect(summary(painter)).toEqual(["This removes it every year."]);
  });

  it("a refused delete says so inside the dialog and keeps the painter open", async () => {
    const { painter, events } = await mount({ answer: () => ({ code: "hours.clock_changed" }) });
    part(painter, "delete")!.click();
    await settle(painter);
    await dialog(painter)!.updateComplete;
    deletePart(painter, "delete-confirm")!.click();
    await expect.poll(() => deleteRefusal(painter)).toBe(t("hours.clock_changed"));
    expect(dialog(painter)!.open).toBe(true);
    expect(painter.open).toBe(true);
    expect(events).toEqual([]);
    await dialog(painter)!.updateComplete;
    expect(deletePart(painter, "delete-confirm")!.disabled).toBe(false);
  });
});

describe("Save", () => {
  it("is quiet until a change, sends exactly the facts and the revision, and takes the answer as saved", async () => {
    const { painter, writes, events } = await mount();
    expect(saveButton(painter).disabled).toBe(true);
    await typeName(painter, "Christmas dinners ");
    expect(saveButton(painter).disabled).toBe(false);
    await typeName(painter, "Staff dinners ");
    await save(painter, writes);
    expect(writes).toEqual([
      {
        url: "/management-api/venue-service/special-days/sd1",
        method: "PUT",
        body: {
          name: "Staff dinners",
          repeatsYearly: false,
          dates: [
            { date: "2026-12-14", closedAllDay: false },
            { date: "2026-12-15", closedAllDay: false },
            { date: "2026-12-25", closedAllDay: true },
          ],
          expectedClockRevision: 4,
        },
      },
    ]);
    expect(saveButton(painter).disabled).toBe(true);
    expect(frame(painter).heading).toBe("Staff dinners: special day, 14–⁠15 Dec, 25 Dec");
    expect(events.map(({ type }) => type)).toEqual(["special-day-saved"]);
    expect((events[0]!.detail as { detail: SpecialDayDetail }).detail.name).toBe("Staff dinners");
  });

  it("a new day is created, then offers Delete as the stored day it now is", async () => {
    const { painter, writes } = await mount({ specialDayId: null, date: "2026-12-24" });
    await typeName(painter, "Christmas Eve");
    await save(painter, writes);
    expect(writes[0]!.method).toBe("POST");
    expect(writes[0]!.url).toBe("/management-api/venue-service/special-days");
    expect(painter.specialDayId).toBe("sd-new");
    expect(part(painter, "delete")).not.toBeNull();
    expect(saveButton(painter).disabled).toBe(true);
  });

  it("follows the model's clock revision while nothing is edited", async () => {
    const { painter, writes } = await mount();
    painter.model = { ...painterModel(), clockRevision: 9 };
    await settle(painter);
    await typeName(painter, "Renamed");
    painter.model = { ...painterModel(), clockRevision: 12 };
    await settle(painter);
    await save(painter, writes);
    expect((writes[0]!.body as { expectedClockRevision: number }).expectedClockRevision).toBe(9);
  });

  it("marks an empty name only after Save", async () => {
    const { painter, writes } = await mount();
    await typeName(painter, "  ");
    expect(saveButton(painter).disabled).toBe(false);
    expect(
      painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!
        .error,
    ).toBe("");
    expect(frame(painter).refusal).toBe("");
    saveButton(painter).click();
    await settle(painter);
    const name = painter.shadowRoot!.querySelector("wt-input")!;
    expect(name.error).toBe(EMPTY_REQUIRED);
    expect(saveButton(painter).variant).toBe("primary");
    await expect.poll(() => painter.shadowRoot!.activeElement).toBe(name);
    expect(saveButton(painter).disabled).toBe(true);
    expect(writes).toEqual([]);
    await typeName(painter, "Fixed");
    expect(saveButton(painter).disabled).toBe(false);
  });

  it("a new special day starts without the previous day's validation marks", async () => {
    const { painter, writes } = await mount({
      answer: () => ({ code: "special_day.invalid", params: { field: "name" } }),
    });
    await typeName(painter, "Renamed");
    await save(painter, writes);
    expect(frame(painter).refusal).toBe("");
    painter.specialDayId = null;
    painter.date = "2026-12-24";
    await loaded(painter);
    expect(
      painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!
        .error,
    ).toBe("");
    expect(frame(painter).refusal).toBe("");
    expect(saveButton(painter).disabled).toBe(true);
  });

  it("a successful retry clears the refused name and returns to a quiet Save", async () => {
    let reject = true;
    const { painter, writes } = await mount({
      answer: () =>
        reject ? { code: "special_day.invalid", params: { field: "name" } } : undefined,
    });
    await typeName(painter, "Renamed");
    await save(painter, writes);
    const name =
      painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!;
    expect(name.error).not.toBe("");
    expect(saveButton(painter).disabled).toBe(false);
    reject = false;
    await save(painter, writes);
    expect(name.error).toBe("");
    expect(frame(painter).refusal).toBe("");
    expect(saveButton(painter).disabled).toBe(true);
  });

  it("the last date is required before Save", async () => {
    const { painter, writes } = await mount({ specialDayId: null, date: "2026-12-24" });
    await typeName(painter, "Empty");
    part(painter, "remove-date")!.click();
    await settle(painter);
    expect(saveButton(painter).disabled).toBe(false);
    expect(part(painter, "dates-error")).toBeNull();
    expect(frame(painter).refusal).toBe("");
    saveButton(painter).click();
    await settle(painter);
    const label = painter.shadowRoot!.querySelector("#dates-label")!;
    expect(getComputedStyle(label).marginInlineStart).toBe("0px");
    expect(getComputedStyle(label).color).toBe(
      getComputedStyle(label.querySelector("span")!).color,
    );
    const add = part(painter, "add-dates")!;
    expect(add.shadowRoot!.querySelector("button")!.getAttribute("aria-description")).toBe(
      t("special.dates_required"),
    );
    await expect.poll(() => painter.shadowRoot!.activeElement).toBe(add);
    expect(add.shadowRoot!.querySelector("button")!.getAttribute("aria-invalid")).toBe("true");
    expect(part(painter, "dates-error")).toBeNull();
    expect(painter.shadowRoot!.textContent).not.toContain(EMPTY_REQUIRED);
    expect(saveButton(painter).disabled).toBe(true);
    expect(writes).toEqual([]);
  });

  it("a refusal keeps the draft and shows beside Save; a retry sends it again and succeeds", async () => {
    const refusals: unknown[] = [
      {
        code: "special_day.date_taken",
        params: { date: "2026-12-15", name: "Staff party", specialDayId: "sd7" },
      },
    ];
    const { painter, writes } = await mount({
      answer: () => (refusals.length ? refusals.shift() : undefined),
    });
    await typeName(painter, "Renamed");
    await save(painter, writes);
    expect(frame(painter).refusal).toBe("Staff party already holds 15 Dec 2026.");
    expect(grid(painter).columnErrors.get("2026-12-15")).toBe(frame(painter).refusal);
    expect(frame(painter).heading).toBe("Renamed: special day, 14–⁠15 Dec, 25 Dec");
    expect(saveButton(painter).disabled).toBe(false);
    await save(painter, writes);
    expect(writes).toHaveLength(2);
    expect(writes[1]!.body).toEqual(writes[0]!.body);
    expect(frame(painter).refusal).toBe("");
    expect(saveButton(painter).disabled).toBe(true);
  });

  it("a refused name is marked under Name, with an empty footer", async () => {
    const { painter, writes } = await mount({
      answer: () => ({ code: "special_day.invalid", params: { field: "name" } }),
    });
    const name = () =>
      painter.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-input[name=name]")!;
    await typeName(painter, "Renamed");
    await save(painter, writes);
    expect(name().error).toBe("Check this field.");
    expect(frame(painter).refusal).toBe("");
    expect(saveButton(painter).disabled).toBe(false);
    await typeName(painter, "Renamed again");
    expect(name().error).toBe("");
    expect(frame(painter).refusal).toBe("");
  });

  it("a date's own refusal is told on its column, with an empty footer", async () => {
    const { painter, writes } = await mount({
      answer: () => ({ code: "special_day.invalid", params: { field: "dates.1.closedAllDay" } }),
    });
    await typeName(painter, "Renamed");
    await save(painter, writes);
    expect([...grid(painter).columnErrors]).toEqual([["2026-12-15", "Check this field."]]);
    expect(frame(painter).refusal).toBe("");
  });

  it("maps the other refusals to their messages", async () => {
    const cases: [unknown, string][] = [
      [{ code: "hours.clock_changed" }, "The business-day start changed."],
      [
        { code: "special_day.invalid", params: { field: "dates.1.date", reason: "overlap" } },
        "15 Dec 2026 meets another of these dates.",
      ],
      [{ code: "special_day.invalid", params: { field: "name" } }, ""],
      [{ code: "server.internal" }, "Request unsuccessful, please try again."],
    ];
    for (const [refusal, message] of cases) {
      const { painter, writes } = await mount({ answer: () => refusal });
      await typeName(painter, "Renamed");
      await save(painter, writes);
      expect(frame(painter).refusal).toBe(message);
      painter.remove();
    }
  });
});

it("at 390px the side panel sits above the dates and nothing scrolls sideways", async () => {
  const old = [window.innerWidth, window.innerHeight];
  try {
    await page.viewport(390, 844);
    const { painter } = await mount();
    const body = frame(painter)
      .shadowRoot!.querySelector("wt-modal")!
      .shadowRoot!.querySelector<HTMLElement>(".body")!;
    expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
    const panel = part(painter, "panel")!.getBoundingClientRect();
    expect(panel.right).toBeLessThanOrEqual(390);
    expect(panel.bottom).toBeLessThanOrEqual(
      painter.shadowRoot!.querySelector("painter-day-list")!.getBoundingClientRect().top + 1,
    );
    setHelpMode(true);
    const help = painter.shadowRoot!.querySelector("wt-help-tooltip")!;
    await help.updateComplete;
    await userEvent.click(help.shadowRoot!.querySelector("button")!);
    expect(help.textContent).toContain("↳");
    const scroller = painter.shadowRoot!.querySelector<HTMLElement>(".body")!;
    expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);
    expect(scroller.scrollLeft).toBe(0);
  } finally {
    await page.viewport(old[0]!, old[1]!);
  }
});

it("shows the whole date picker while keeping Save in view on a short phone", async () => {
  const previous = [window.innerWidth, window.innerHeight] as const;
  try {
    await page.viewport(360, 640);
    const { painter } = await mount();
    const details = painter.shadowRoot!.querySelector("wt-disclosure")!;
    await userEvent.click(details.shadowRoot!.querySelector("button")!);
    const add = part(painter, "add-dates")!;
    await expect.poll(() => add.checkVisibility()).toBe(true);
    await userEvent.click(add);
    await settle(painter);
    await details.whenSettled();
    expect(painter.shadowRoot!.querySelector("add-dates-calendar")).not.toBeNull();

    const scroller = painter.shadowRoot!.querySelector<HTMLElement>(".body")!;
    const calendar = painter.shadowRoot!.querySelector("add-dates-calendar")!;
    await expect
      .poll(() => calendar.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom + 1);
    expect(calendar.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      scroller.getBoundingClientRect().top - 1,
    );
    scroller.scrollTop = 0;
    const top = calendar.getBoundingClientRect().top;
    const save = saveButton(painter).getBoundingClientRect().top;
    scroller.scrollTop = 100;
    expect(scroller.scrollTop).toBe(100);
    expect(calendar.getBoundingClientRect().top).toBeLessThan(top);
    expect(saveButton(painter).getBoundingClientRect().top).toBe(save);
  } finally {
    await page.viewport(...previous);
  }
});

it("lets staff open a saved day's details on a sideways phone", async () => {
  const previous = [window.innerWidth, window.innerHeight] as const;
  try {
    await page.viewport(844, 390);
    const { painter } = await mount();
    const details = painter.shadowRoot!.querySelector("wt-disclosure")!;
    painter.otherView = [
      { id: "hours", label: "Opening hours" },
      { id: "staffing", label: "Staffing", open: () => {} },
    ];
    await settle(painter);
    expect.soft(painter.shadowRoot!.querySelector(".day-choices > [slot=picker]")).not.toBeNull();
    const band = frame(painter).shadowRoot!.querySelector(".band")!;
    expect(
      painter.shadowRoot!.querySelector('[slot="picker"]')!.getBoundingClientRect().top,
    ).toBeGreaterThan(band.getBoundingClientRect().bottom);
    const heading = painter.shadowRoot!.querySelector(".day-heading h3");
    expect(heading?.textContent).toContain("14 Dec");
    expect(heading!.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      details.getBoundingClientRect().right,
    );
    expect(
      painter.shadowRoot!.querySelector("painter-day-list")!.getBoundingClientRect().top,
    ).toBeLessThan(saveButton(painter).getBoundingClientRect().top);
    expect(details.open).toBe(false);
    await userEvent.click(details.shadowRoot!.querySelector("button")!);
    await details.whenSettled();
    expect(painter.shadowRoot!.querySelector("wt-input[name=name]")!.checkVisibility()).toBe(true);
  } finally {
    await page.viewport(...previous);
  }
});

it("folds a stored day's details on a phone and opens them for a name refusal", async () => {
  const previous = [window.innerWidth, window.innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const { painter, writes } = await mount({
      days: { sd1: storedDay({ repeatsYearly: true }) },
      answer: () => ({ code: "special_day.invalid", params: { field: "name" } }),
    });
    const details = painter.shadowRoot!.querySelector("wt-disclosure")!;
    expect(details?.open).toBe(false);
    const button = details.shadowRoot!.querySelector("button")!;
    const name = painter.shadowRoot!.querySelector("wt-input[name=name]")!;
    const summary = details.querySelector('[slot="heading"]')!;
    expect(summary.textContent).toContain("Christmas dinners");
    expect
      .soft(summary.getBoundingClientRect().left - details.getBoundingClientRect().left)
      .toBeLessThanOrEqual(4);
    expect
      .soft(getComputedStyle(painter.shadowRoot!.querySelector(".day-heading")!).marginBottom)
      .toBe("0px");
    const dates = summary.querySelector("small")!;
    expect(dates.textContent).toBe("14–⁠15 Dec, 25 Dec · every year");
    expect(dates.getBoundingClientRect().top).toBeGreaterThan(summary.getBoundingClientRect().top);
    await expect.poll(() => name.checkVisibility()).toBe(false);
    expect(part(painter, "covers")).toBeNull();
    await userEvent.click(button);
    await expect.poll(() => name.checkVisibility()).toBe(true);
    await typeName(painter, "");
    expect.soft(summary.textContent).toContain("Add a name");
    await typeName(painter, "Dinner");
    await userEvent.click(button);
    await expect.poll(() => details.open).toBe(false);
    await save(painter, writes);
    expect(details.open).toBe(true);
    expect(name.checkVisibility()).toBe(true);
  } finally {
    await page.viewport(...previous);
  }
});

it("starts a new dated day on the phone with its details open and no early error", async () => {
  const previous = [window.innerWidth, window.innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const { painter } = await mount({ specialDayId: null, date: "2026-12-14" });
    const root = painter.shadowRoot!;
    expect(root.querySelector("wt-disclosure")).toBeNull();
    const name = root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!;
    expect(name.checkVisibility()).toBe(true);
    expect(name.error).toBe("");
    expect(part(painter, "add-dates")!.getBoundingClientRect().top).toBeLessThan(
      part(painter, "date-chip")!.getBoundingClientRect().bottom,
    );
    expect(painter.shadowRoot!.querySelector("painter-day-strip")).toBeNull();
    const listBox = painter.shadowRoot!.querySelector("painter-day-list")!.getBoundingClientRect();
    const saveBox = saveButton(painter).getBoundingClientRect();
    expect(saveBox.top - listBox.top).toBeGreaterThan(100);
    tick(painter, "2026-12-14").click();
    await settle(painter);
    expect(name.checkVisibility()).toBe(true);
    expect(frame(painter).refusal).toBe("");
    expect(saveButton(painter).disabled).toBe(false);
    expect(part(painter, "owner-picker")).toBeNull();
    saveButton(painter).click();
    await settle(painter);
    expect(name.error).toBeTruthy();
    await typeName(painter, "Winter");
    expect(frame(painter).heading).toBe("Add special day");
  } finally {
    await page.viewport(...previous);
  }
});

it("keeps the phone details open after removing a refused date", async () => {
  const previous = [window.innerWidth, window.innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const { painter, writes } = await mount({
      answer: () => ({
        code: "special_day.date_taken",
        params: { date: "2026-12-25", name: "Staff party" },
      }),
    });
    tick(painter, "2026-12-14").click();
    await settle(painter);
    await save(painter, writes);
    const details = painter.shadowRoot!.querySelector("wt-disclosure")!;
    expect(details.open).toBe(true);
    await removeRun(painter, "2026-12-25");
    expect(frame(painter).refusal).toBe("");
    expect(details.open).toBe(true);
  } finally {
    await page.viewport(...previous);
  }
});

it("chooses a zone on the phone and shows its shorter hours on the same date", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(360, 800);
    const { painter } = await mount({
      season: () => ({
        ranges: [{ periodId: "p1", startsAt: "12:00", endsAt: "14:00" }],
        zones: { z1: [{ startsAt: "13:00", endsAt: "14:00" }] },
      }),
    });
    const root = painter.shadowRoot!;
    const area = root.querySelector("wt-combobox")!;
    expect(area?.value).toBe("d1");
    expect(area.options.map(({ value }) => value)).toEqual(["d1", "zone:z1", "zone:z2"]);
    expect(area.options[1]?.description).toContain("13:00");
    expect(area.options[2]?.description).toBeUndefined();
    const strip = root.querySelector("painter-day-strip")!;
    strip.shadowRoot!.querySelectorAll("wt-choice-tile")[1]!.click();
    await settle(painter);
    await pickArea(painter, "zone:z1");
    expect(area.value).toBe("zone:z1");
    expect(strip.selected).toBe("2026-12-15");
    expect(strip.days[1]!.blocks).toEqual([{ start: 360, end: 420, colour: "green" }]);
  } finally {
    await page.viewport(...previous);
  }
});

it("closes only the selected date from the phone strip and restores its area", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const { painter } = await mount({
      season: () => ({ ranges: [{ periodId: "p1", startsAt: "12:00", endsAt: "14:00" }] }),
    });
    const root = painter.shadowRoot!;
    const strip = root.querySelector("painter-day-strip")!;
    expect(strip?.selected).toBe("2026-12-14");
    const tiles = strip.shadowRoot!.querySelectorAll("wt-choice-tile");
    expect(tiles).toHaveLength(3);
    expect(strip.days[1]!.blocks).toEqual([{ start: 360, end: 480, colour: "green" }]);
    expect(strip.days[1]!.name).toContain("Lunch");
    tiles[1]!.click();
    await settle(painter);
    expect(tick(painter, "2026-12-14")).toBeNull();
    const second = tick(painter, "2026-12-15");
    expect(second.labels![0]!.textContent).toContain("Close the whole venue on 15 Dec");
    expect(second.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      part(painter, "owner-picker")!.getBoundingClientRect().top,
    );
    second.click();
    await settle(painter);
    expect(part(painter, "owner-picker")).toBeNull();
    expect(root.querySelector("paint-grid")).toBeNull();
    expect(strip.days[1]!.blocks).toEqual([]);
    tiles[0]!.click();
    await settle(painter);
    expect(tick(painter, "2026-12-14").checked).toBe(false);
    tiles[1]!.click();
    await settle(painter);
    expect(tick(painter, "2026-12-15").checked).toBe(true);
    tick(painter, "2026-12-15").click();
    await settle(painter);
    expect(part(painter, "owner-picker")).not.toBeNull();
  } finally {
    await page.viewport(...previous);
  }
});

it("scrolls beyond seven dates and returns to the first after removing the selected date", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(360, 844);
    setLocale("ca-ES");
    const dates = Array.from({ length: 8 }, (_, i) => `2026-12-${10 + 2 * i}`);
    const { painter } = await mount({ days: { sd1: dated(...dates) } });
    const strip = painter.shadowRoot!.querySelector("painter-day-strip")!;
    const tile = strip.shadowRoot!.querySelector("wt-choice-tile")!;
    expect.soft(lines(tile.shadowRoot!.querySelector('[part="label"]')!)).toHaveLength(1);
    expect(
      parseFloat(getComputedStyle(tile.shadowRoot!.querySelector("button")!).paddingLeft),
    ).toBeGreaterThanOrEqual(4);
    expect(strip.scrollWidth).toBeGreaterThan(strip.clientWidth);
    strip.shadowRoot!.querySelectorAll("wt-choice-tile")[7]!.click();
    await settle(painter);
    expect(strip.selected).toBe("2026-12-24");
    expect(strip.scrollLeft).toBeGreaterThan(0);
    await removeRun(painter, "2026-12-24");
    expect(strip.selected).toBe("2026-12-10");
    expect(strip.scrollLeft).toBe(0);
  } finally {
    await page.viewport(...previous);
  }
});

it("keeps all venue closures above the area picker in a separately scrolling row", async () => {
  const dates = Array.from({ length: 18 }, (_, i) => `2026-12-${i + 10}`);
  const { painter } = await mount({ days: { sd1: dated(...dates) } });
  const first = tick(painter, dates[0]!);
  const last = tick(painter, dates.at(-1)!);
  const picker = part(painter, "owner-picker")!;
  expect(first.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    picker.getBoundingClientRect().top,
  );
  expect(first.labels![0]!.textContent?.trim()).toBe("10 Dec");
  const row = first.closest("label")!.parentElement!;
  expect(row.scrollWidth).toBeGreaterThan(row.clientWidth);
  row.scrollLeft = row.scrollWidth;
  expect(last.getBoundingClientRect().right).toBeLessThanOrEqual(row.getBoundingClientRect().right);
  last.click();
  await settle(painter);
  expect(grid(painter).closedAllDay.has(dates.at(-1)!)).toBe(true);
  expect(first.checked).toBe(false);
});

it("uses the Calendar tick box size for closing a department or the whole venue", async () => {
  setLocale("es");
  const { painter } = await mount();
  for (const key of ["closed", "venueClosed"]) {
    const input = painter.shadowRoot!.querySelector<HTMLInputElement>(
      `input[name="${key}.2026-12-14"]`,
    )!;
    if (key === "venueClosed") {
      const label = painter.shadowRoot!.querySelector("#venue-label")!;
      const range = document.createRange();
      range.selectNodeContents(label);
      expect(input.getBoundingClientRect().left).toBeGreaterThan(
        range.getBoundingClientRect().right,
      );
    }
    expect(input.getBoundingClientRect().width).toBe(18);
    expect(input.closest("label")!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  }
});

describe("edges", () => {
  const paintedDay = () =>
    storedDay({
      paint: [
        {
          departmentId: "d1",
          date: "2026-12-14",
          ranges: [{ periodId: "p2", startsAt: "20:00", endsAt: "21:00" }],
        },
      ],
      zonePaint: [
        {
          zoneId: "z2",
          date: "2026-12-14",
          ranges: [
            { kind: "open", startsAt: "13:00", endsAt: "15:00" },
            { kind: "closed", startsAt: "15:00", endsAt: "17:00" },
          ],
        },
      ],
    });
  const removeChip = async (el: SpecialDayPainter, date: string) => {
    el.shadowRoot!.querySelector<HTMLElement>(
      `[data-test=date-chip][data-date="${date}"] [data-test=remove-date]`,
    )!.click();
    await settle(el);
  };

  it("removing a date takes its stored paint with it: adding the date back is still a change", async () => {
    const apart = {
      ...paintedDay(),
      dates: ["2026-12-14", "2026-12-16", "2026-12-25"].map((date) => ({
        date,
        closedAllDay: date === "2026-12-25",
      })),
    };
    const { painter } = await mount({ days: { sd1: apart } });
    await removeChip(painter, "2026-12-16");
    await addDates(painter, ["2026-12-16"]);
    expect(saveButton(painter).disabled).toBe(true);
    await removeChip(painter, "2026-12-14");
    await addDates(painter, ["2026-12-14"]);
    expect(chips(painter)).toEqual(["2026-12-14", "2026-12-16", "2026-12-25"]);
    expect(saveButton(painter).disabled).toBe(false);
  });

  it("remove-dates takes the date and its paint out of the draft", async () => {
    const { painter } = await mount({ days: { sd1: paintedDay() } });
    const outside: Event[] = [];
    const listen = (event: Event) => outside.push(event);
    document.body.addEventListener("remove-dates", listen);
    part(painter, "add-dates")!.click();
    await settle(painter);
    painter.shadowRoot!.querySelector("add-dates-calendar")!.dispatchEvent(
      new CustomEvent("remove-dates", {
        detail: { dates: ["2026-12-14", "2026-12-25"] },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(painter);
    expect(chips(painter)).toEqual(["2026-12-15"]);
    expect(grid(painter).columns.map(({ key }) => key)).toEqual(["2026-12-15"]);
    document.body.removeEventListener("remove-dates", listen);
    expect(outside).toEqual([]);
    await addDates(painter, ["2026-12-14", "2026-12-25"]);
    expect(chips(painter)).toEqual(["2026-12-14", "2026-12-15", "2026-12-25"]);
    expect(grid(painter).days.get("2026-12-14") ?? []).toEqual([]);
    expect(saveButton(painter).disabled).toBe(false);
  });

  it("dates the draft already holds add nothing", async () => {
    const { painter } = await mount();
    await addDates(painter, ["2026-12-14", "2026-12-14"]);
    expect(chips(painter)).toEqual(["2026-12-14", "2026-12-15", "2026-12-25"]);
    expect(saveButton(painter).disabled).toBe(true);
  });

  it("a new day with no dates opens the calendar on the business date's month; a failed month read marks nothing", async () => {
    const { painter } = await mount({
      specialDayId: null,
      failingMonths: ["2026-12"],
      taken: [{ date: "2026-12-31", id: "sd9", name: "New Year" }],
    });
    part(painter, "add-dates")!.click();
    await settle(painter);
    const calendar = painter.shadowRoot!.querySelector("add-dates-calendar")!;
    expect(calendar.month).toBe("2026-12");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calendar.taken.size).toBe(0);
  });

  it("a save's answer that lands after the painter moved to another special day is dropped", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const other = storedDay({ id: "sd2", name: "Fair week" });
    const { painter, writes, events } = await mount({
      days: { sd1: storedDay(), sd2: other },
      answer: async () => {
        await held;
        return undefined;
      },
    });
    await typeName(painter, "Renamed");
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    painter.specialDayId = "sd2";
    await loaded(painter);
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await settle(painter);
    expect(frame(painter).heading).toBe("Fair week: special day, 14–⁠15 Dec, 25 Dec");
    expect(frame(painter).busy).toBe(false);
    expect(events).toEqual([]);
  });

  it("a date refusal on a date that is not a column marks no column; a refusal naming no date shows beside Save only", async () => {
    const cases: [unknown, string, string[]][] = [
      [
        {
          code: "special_day.date_taken",
          params: { date: "2027-12-15", name: "Staff party", specialDayId: "sd7" },
        },
        "Staff party already holds 15 Dec 2027.",
        [],
      ],
      [
        { code: "special_day.invalid", params: { field: "dates.0.closedAllDay" } },
        "",
        ["2026-12-14"],
      ],
      [
        { code: "special_day.invalid", params: { field: "paint.0" } },
        "Request unsuccessful, please try again.",
        [],
      ],
    ];
    for (const [refusal, message, marked] of cases) {
      const { painter, writes } = await mount({ answer: () => refusal });
      await typeName(painter, "Renamed");
      await save(painter, writes);
      expect(frame(painter).refusal).toBe(message);
      expect([...grid(painter).columnErrors.keys()]).toEqual(marked);
      painter.remove();
    }
  });

  it("a delete refused by a waiting business-day start names the clashing range", async () => {
    const { painter } = await mount({ answer: () => clockChangeConflict });
    part(painter, "delete")!.click();
    await settle(painter);
    await deleteDialog(painter)!.updateComplete;
    deletePart(painter, "delete-confirm")!.click();
    await expect.poll(() => deleteRefusal(painter)).toBe(clockChangeConflictSentence);
  });

  it("a delete refused for another reason says it could not be saved; Escape leaves the question", async () => {
    const { painter } = await mount({ answer: () => ({ code: "server.internal" }) });
    part(painter, "delete")!.click();
    await settle(painter);
    await deleteDialog(painter)!.updateComplete;
    deletePart(painter, "delete-confirm")!.click();
    await expect.poll(() => deleteRefusal(painter)).toBe("The change could not be saved.");
    const dialog = deleteDialog(painter)!;
    const closed = new Promise((resolve) => dialog.addEventListener("wt-close", resolve));
    void dialog.shadowRoot!.querySelector("wt-modal")!.requestClose("escape");
    await closed;
    await settle(painter);
    expect(deleteDialog(painter)).toBeNull();
    expect(painter.open).toBe(true);
  });
});

describe("the date chips", () => {
  const december = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => `2026-12-${String(from + i).padStart(2, "0")}`);

  it("show consecutive dates as one run, and a date on its own as a single chip, in short dates", async () => {
    const { painter } = await mount({ days: { sd1: dated(...december(14, 23), "2026-12-25") } });
    expect(chipLabels(painter)).toEqual(["14 Dec – 23 Dec", "25 Dec"]);
    const remove = painter.shadowRoot!.querySelector<HTMLElement>(
      '[data-test=date-chip][data-date="2026-12-14"] [data-test=remove-date]',
    )!;
    expect(remove.getAttribute("aria-label")).toBe(
      "Remove Monday, 14 December 2026 – Wednesday, 23 December 2026",
    );
  });

  it("removing a run removes every date in it, and its columns", async () => {
    const { painter } = await mount({ days: { sd1: dated(...december(14, 23), "2026-12-25") } });
    await removeRun(painter, "2026-12-14");
    expect(chips(painter)).toEqual(["2026-12-25"]);
    expect(grid(painter).columns.map(({ key }) => key)).toEqual(["2026-12-25"]);
    expect(saveButton(painter).disabled).toBe(false);
  });

  it("read in Spanish, and with the year when the dates fall in more than one year", async () => {
    setLocale("es");
    const { painter } = await mount({
      days: { sd1: dated("2026-12-14", "2026-12-15", "2026-12-31", "2027-01-01", "2027-01-06") },
    });
    expect(chipLabels(painter)).toEqual([
      "14 dic 2026 – 15 dic 2026",
      "31 dic 2026 – 1 ene 2027",
      "6 ene 2027",
    ]);
    painter.remove();
    const single = await mount({ days: { sd1: dated("2026-12-14", "2026-12-15") } });
    expect(chipLabels(single.painter)).toEqual(["14 dic – 15 dic"]);
  });

  it("a date added next to a run joins it", async () => {
    const { painter } = await mount();
    expect(chipLabels(painter)).toEqual(["14 Dec – 15 Dec", "25 Dec"]);
    await addDates(painter, ["2026-12-16", "2026-12-24"]);
    expect(chipLabels(painter)).toEqual(["14 Dec – 16 Dec", "24 Dec – 25 Dec"]);
  });
});

describe("no dates yet", () => {
  it("says to add dates where the grid would be, in the dashboard's language", async () => {
    const { painter } = await mount({ specialDayId: null });
    expect(
      part(painter, "no-dates")?.querySelector(".empty-read-message")?.textContent?.trim(),
    ).toBe("Add dates to paint them.");
    expect(grid(painter)).toBeNull();
    await addDates(painter, ["2026-12-24"]);
    expect(part(painter, "no-dates")).toBeNull();
    expect(grid(painter).columns.map(({ key }) => key)).toEqual(["2026-12-24"]);
    painter.remove();
    setLocale("es");
    const spanish = await mount({ specialDayId: null });
    expect(part(spanish.painter, "no-dates")!.textContent!.trim()).toBe(
      VENUE_SERVICE_STRINGS.es["special.no_dates"],
    );
  });

  it("shows shapes instead of the empty grid while a stored day loads", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    painter = document.createElement("special-day-painter");
    painter.api = specialDayApi([], { days: { sd1: storedDay() } });
    const api = painter.api.specialDays;
    const read = api.readSpecialDay.bind(api);
    api.readSpecialDay = async (id, options) => {
      await held;
      return read(id, options);
    };
    painter.model = painterModel();
    painter.specialDayId = "sd1";
    painter.open = true;
    document.body.append(painter);
    await settle(painter);
    try {
      await expect
        .poll(() => part(painter!, "loading")?.querySelector("wt-placeholder"))
        .toBeTruthy();
      expect(part(painter, "no-dates")).toBeNull();
    } finally {
      release();
    }
    await loaded(painter);
    expect(part(painter, "no-dates")).toBeNull();
  });
});

it("a refused date marks its heading, and the Closed tick under it keeps its own colour", async () => {
  const { painter, writes } = await mount({
    answer: () => ({
      code: "special_day.date_taken",
      params: { date: "2026-12-15", name: "Staff party", specialDayId: "sd7" },
    }),
  });
  await typeName(painter, "Renamed");
  await save(painter, writes);
  const heading = (date: string) =>
    grid(painter).shadowRoot!.querySelector<HTMLElement>(`.heading[data-column="${date}"]`)!;
  const label = (date: string) => tick(painter, date).closest("label")!;
  expect(heading("2026-12-15").hasAttribute("data-error")).toBe(true);
  expect(getComputedStyle(heading("2026-12-15")).color).not.toBe(
    getComputedStyle(heading("2026-12-14")).color,
  );
  expect(getComputedStyle(label("2026-12-15")).color).toBe(
    getComputedStyle(label("2026-12-14")).color,
  );
});

it("while the offer to add to a same-named day is shown, the paint row and the Closed ticks are quiet and cannot change", async () => {
  const { painter, lists } = await mount({
    specialDayId: null,
    date: "2026-12-25",
    holidays: [holiday("2026-12-25", "Christmas Day")],
    days: {
      sd2: storedDay({
        id: "sd2",
        name: "Christmas Day",
        dates: [{ date: "2025-12-25", closedAllDay: false }],
      }),
    },
  });
  await Promise.allSettled(lists);
  await settle(painter);
  expect(part(painter, "offer")).not.toBeNull();
  const row = part(painter, "paint-row")!;
  const paintButtons = (row: HTMLElement) => [
    ...row.querySelectorAll("button"),
    ...[...row.querySelectorAll("wt-choice-tile")].map(choiceButton),
  ];
  expect(row.querySelector("button.edit:disabled")).not.toBeNull();
  expect(row.querySelector("a.edit")).toBeNull();
  const buttons = paintButtons(row);
  expect(buttons.length).toBeGreaterThan(0);
  expect(buttons.every((button) => button.disabled)).toBe(true);
  for (const quiet of buttons) expect(Number(getComputedStyle(quiet).opacity)).toBeLessThan(1);
  const box = tick(painter, "2026-12-25");
  expect(box.disabled).toBe(true);
  box.click();
  await settle(painter);
  expect(box.checked).toBe(false);
  expect(saveButton(painter).disabled).toBe(true);
  part(painter, "new-instead")!.click();
  await settle(painter);
  expect(tick(painter, "2026-12-25").disabled).toBe(false);
  expect(
    part(painter, "paint-row")!.querySelector(
      'a.edit[href="/venue-operations/department/d1/view/periods/period/p1"]',
    ),
  ).not.toBeNull();
  expect(paintButtons(part(painter, "paint-row")!).some((button) => button.disabled)).toBe(false);
});

describe("taken off the page while a request is out, and put back", () => {
  const dismiss = (el: SpecialDayPainter) =>
    frame(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=dismiss]")!;
  const deferred = () => {
    let release!: (value?: unknown) => void;
    const promise = new Promise((resolve) => (release = resolve));
    return { promise, release };
  };
  async function putBack(el: SpecialDayPainter) {
    el.remove();
    await Promise.resolve();
    document.body.append(el);
    await settle(el);
  }

  it("during a save, stays busy until the save's answer lands, then takes it as saved: ✕ can close and Save is quiet", async () => {
    const held = deferred();
    const { painter, writes } = await mount({ answer: () => held.promise });
    await typeName(painter, "Renamed");
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    await expect.poll(() => frame(painter).busy).toBe(true);
    await putBack(painter);
    expect(frame(painter).busy).toBe(true);
    held.release();
    await expect.poll(() => frame(painter).busy).toBe(false);
    await settle(painter);
    expect(dismiss(painter).disabled).toBe(false);
    expect(frame(painter).heading).toBe("Renamed: special day, 14–⁠15 Dec, 25 Dec");
    expect(saveButton(painter).disabled).toBe(true);
    expect(writes).toHaveLength(1);
  });

  it("during a new day's first save, takes the saved day's answer even when it lands off the page: Save is quiet and the next save changes that day", async () => {
    const held = deferred();
    let calls = 0;
    const { painter, writes } = await mount({
      specialDayId: null,
      date: "2026-12-14",
      answer: () => (calls++ === 0 ? held.promise : undefined),
    });
    await typeName(painter, "Christmas lunch");
    saveButton(painter).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.method).toBe("POST");
    painter.remove();
    held.release();
    await expect.poll(() => painter.specialDayId).toBe("sd-new");
    document.body.append(painter);
    await settle(painter);
    expect(frame(painter).busy).toBe(false);
    expect(saveButton(painter).disabled).toBe(true);
    expect(part(painter, "delete")).not.toBeNull();
    await typeName(painter, "Christmas lunches");
    await save(painter, writes);
    expect(writes[1]!.method).toBe("PUT");
    expect(writes[1]!.url).toMatch(/\/special-days\/sd-new$/);
  });

  it("during the first read, reads the day again and opens on it", async () => {
    const held = deferred();
    let reads = 0;
    const writes: Write[] = [];
    painter = document.createElement("special-day-painter");
    painter.api = specialDayApi(writes, {
      days: { sd1: storedDay() },
      dayAfter: () => (reads++ === 0 ? held.promise : undefined),
    });
    painter.model = painterModel();
    painter.specialDayId = "sd1";
    painter.open = true;
    applyTokens(painter);
    document.body.append(painter);
    await settle(painter);
    expect(part(painter, "loading")).not.toBeNull();
    painter.remove();
    held.release();
    await held.promise;
    document.body.append(painter);
    await loaded(painter);
    expect(frame(painter).heading).toBe("Christmas dinners: special day, 14–⁠15 Dec, 25 Dec");
    expect(chips(painter)).toEqual(["2026-12-14", "2026-12-15", "2026-12-25"]);
    expect(reads).toBe(2);
  });

  it("during a delete, the question is no longer busy and ✕ can close", async () => {
    const held = deferred();
    const { painter, writes, events } = await mount({
      answer: (write) => (write.method === "DELETE" ? held.promise : undefined),
    });
    part(painter, "delete")!.click();
    await settle(painter);
    await deleteDialog(painter)!.updateComplete;
    deletePart(painter, "delete-confirm")!.click();
    await expect.poll(() => writes.length).toBe(1);
    await putBack(painter);
    held.release();
    await settle(painter);
    expect(deleteDialog(painter)).toBeNull();
    expect(events.filter(({ type }) => type === "special-day-deleted")).toEqual([]);
    expect(dismiss(painter).disabled).toBe(false);
    dismiss(painter).click();
    await expect.poll(() => painter.open).toBe(false);
  });

  it("during a passive re-read, reads the day again, so a name changed elsewhere still follows", async () => {
    let hold: ReturnType<typeof deferred> | undefined;
    const days = { sd1: storedDay() };
    const { painter } = await mount({ days, dayAfter: () => hold?.promise });
    hold = deferred();
    days.sd1 = storedDay({ name: "Renamed elsewhere" });
    painter.model = painterModel();
    await settle(painter);
    const first = hold;
    hold = undefined;
    painter.remove();
    first.release();
    await first.promise;
    document.body.append(painter);
    await settle(painter);
    await expect
      .poll(() => frame(painter).heading)
      .toBe("Renamed elsewhere: special day, 14–⁠15 Dec, 25 Dec");
    expect(saveButton(painter).disabled).toBe(true);
  });

  it("with the calendar open, watches its month again", async () => {
    const { painter } = await mount();
    const months: string[] = [];
    const watch = painter.api.watchMonth.bind(painter.api);
    painter.api.watchMonth = (month, ...rest) => {
      months.push(month);
      return watch(month, ...rest);
    };
    part(painter, "add-dates")!.click();
    await settle(painter);
    expect(months).toEqual(["2026-12"]);
    await putBack(painter);
    expect(months).toEqual(["2026-12", "2026-12"]);
  });
});

it("a stored day and a new one both carry the special-day band, a viewer's too", async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  painter = document.createElement("special-day-painter");
  painter.api = specialDayApi([], { days: { sd1: storedDay() } });
  const api = painter.api.specialDays;
  const read = api.readSpecialDay.bind(api);
  api.readSpecialDay = async (id, options) => {
    await held;
    return read(id, options);
  };
  painter.model = painterModel();
  painter.specialDayId = "sd1";
  painter.open = true;
  applyTokens(painter);
  document.body.append(painter);
  await settle(painter);
  expect(part(painter, "loading")).not.toBeNull();
  expect(frame(painter).band, "while the stored day is read").toBe("special");
  release();
  await loaded(painter);
  expect(frame(painter).band, "stored").toBe("special");
  painter.remove();
  painter = (await mount({ specialDayId: null, date: "2026-12-14" })).painter;
  expect(frame(painter).band, "new").toBe("special");
  painter.remove();
  painter = (await mount({ readOnly: true })).painter;
  expect(frame(painter).band, "read-only").toBe("special");
  expect(
    frame(painter).shadowRoot!.querySelector<HTMLElement>(".band")!.getBoundingClientRect().height,
  ).toBeGreaterThan(0);
});

function brokenWords(el: Element): string[] {
  const text = [...el.childNodes].find(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim(),
  )!;
  const broken: string[] = [];
  for (const match of text.textContent!.matchAll(/\S+/g)) {
    const range = document.createRange();
    range.setStart(text, match.index);
    range.setEnd(text, match.index + match[0].length);
    const tops = new Set([...range.getClientRects()].map((box) => Math.round(box.top)));
    if (tops.size > 1) broken.push(match[0]);
  }
  return broken;
}
/** Each line of the element's text, read through a range over every character. */
function lines(el: Element): string[] {
  const text = [...el.childNodes].find(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim(),
  )!;
  const rows = new Map<number, string>();
  for (let index = 0; index < text.textContent!.length; index++) {
    const range = document.createRange();
    range.setStart(text, index);
    range.setEnd(text, index + 1);
    const box = range.getClientRects()[0];
    if (!box) continue;
    const top = Math.round(box.top);
    rows.set(top, (rows.get(top) ?? "") + text.textContent![index]);
  }
  return [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row.trim());
}
const titleOf = (el: SpecialDayPainter) => frame(el).shadowRoot!.querySelector("h2")!;
const frameButton = (el: SpecialDayPainter, test: string) =>
  frame(el).shadowRoot!.querySelector<HTMLElement>(`[data-test=${test}]`)!;
function onScreen(el: Element, width: number) {
  const box = el.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(width + 1);
}

describe("the heading names the day, says it is a special day and lists its dates", () => {
  it("titles a stored day '<name>: special day, <dates>' and follows the draft's dates", async () => {
    const { painter } = await mount();
    expect(frame(painter).heading).toBe("Christmas dinners: special day, 14–⁠15 Dec, 25 Dec");
    await removeRun(painter, "2026-12-25");
    expect(frame(painter).heading).toBe("Christmas dinners: special day, 14–⁠15 Dec");
    await typeName(painter, "Fair");
    expect(frame(painter).heading).toBe("Fair: special day, 14–⁠15 Dec");
  });

  it("a named day with no dates is '<name>: special day', an unnamed new day 'Add special day'", async () => {
    const { painter } = await mount({ specialDayId: null });
    expect(frame(painter).heading).toBe("Add special day");
    await typeName(painter, "Fair");
    expect(frame(painter).heading).toBe("Fair: special day");
  });

  it("in Spanish", async () => {
    setLocale("es");
    const { painter } = await mount();
    expect(frame(painter).heading).toBe("Christmas dinners: día especial, 14–⁠15 dic, 25 dic");
  });

  it("a day of five scattered dates at 390 px keeps its dates in the summary and ✕, Cancel, Delete and Save on screen", async () => {
    const old = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(390, 844);
      const { painter } = await mount({
        days: {
          sd1: dated("2026-12-01", "2026-12-03", "2026-12-05", "2026-12-07", "2026-12-09"),
        },
      });
      const title = titleOf(painter);
      expect(title.textContent).toBe("Edit special day");
      expect(painter.shadowRoot!.querySelector("wt-disclosure")!.heading).toBe(
        "Christmas dinners · 1 Dec, 3 Dec, 5 Dec, 7 Dec, 9 Dec",
      );
      expect(lines(title)).toHaveLength(1);
      expect(brokenWords(title)).toEqual([]);
      for (const each of [
        frameButton(painter, "dismiss"),
        frameButton(painter, "cancel"),
        part(painter, "delete")!,
        frameButton(painter, "save"),
        title,
      ])
        onScreen(each, 390);
    } finally {
      await page.viewport(old[0]!, old[1]!);
    }
  });

  describe.each(["en", "es"] as const)("a new day at 390 px (%s)", (locale) => {
    it("keeps Add special day beside ✕ and the dates in the form", async () => {
      const old = [window.innerWidth, window.innerHeight];
      try {
        await page.viewport(390, 844);
        setLocale(locale);
        const { painter } = await mount({ specialDayId: null });
        await typeName(painter, "Christmas company dinners");
        await addDates(painter, [
          "2026-12-14",
          "2026-12-15",
          "2026-12-16",
          "2026-12-22",
          "2026-12-23",
        ]);
        const title = titleOf(painter);
        expect(title.textContent).toBe(t("special.new"));
        expect(part(painter, "date-label")!.textContent).toMatch(/14.*16/);
        expect(part(painter, "delete")).toBeNull();
        expect(brokenWords(title)).toEqual([]);
        for (const line of lines(title)) expect(line.endsWith("–")).toBe(false);
        const [head, close] = [title, frameButton(painter, "dismiss")].map((each) =>
          each.getBoundingClientRect(),
        );
        expect(head!.top < close!.bottom && close!.top < head!.bottom, "beside ✕").toBe(true);
        for (const each of [
          frameButton(painter, "dismiss"),
          frameButton(painter, "cancel"),
          frameButton(painter, "save"),
          title,
        ])
          onScreen(each, 390);
      } finally {
        await page.viewport(old[0]!, old[1]!);
      }
    });
  });

  it("at 390 px a run's dash where the line is full keeps its last day beside it", async () => {
    const old = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(390, 844);
      const { painter } = await mount({ specialDayId: null });
      await typeName(painter, "Christmas company dinners");
      await addDates(painter, ["2026-12-01", "2026-12-02", "2026-12-24", "2026-12-25"]);
      const labels = painter.shadowRoot!.querySelectorAll('[data-test="date-label"]');
      expect(labels).toHaveLength(2);
      for (const label of labels) {
        expect(lines(label).filter((line) => line.endsWith("–"))).toEqual([]);
        expect(brokenWords(label)).toEqual([]);
      }
    } finally {
      await page.viewport(old[0]!, old[1]!);
    }
  });
});

it.each(["en", "es"])(
  "starts a new special day with its %s holiday display name",
  async (locale) => {
    setLocale(locale);
    const { painter } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: [{ ...holiday("2026-12-25", "Official holiday"), englishName: "English holiday" }],
    });
    expect(
      painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!
        .value,
    ).toBe(locale === "en" ? "English holiday" : "Official holiday");
  },
);

it.each([
  ["en", GALICIAN_HOLIDAY_NAMES.get("Christmas Day")!, "Christmas Day"],
  ["en", "Official holiday"],
  ["es", "English holiday"],
  ["en", "English holiday"],
  ["es", "Official holiday"],
])("offers the saved day in %s for %s", async (locale, savedName, en = "English holiday") => {
  setLocale(locale!);
  const existing = storedDay({
    id: "existing",
    name: savedName!,
    dates: [{ date: "2025-12-25", closedAllDay: false }],
  });
  const { painter, lists, writes } = await mount({
    specialDayId: null,
    date: "2026-12-25",
    holidays: [
      {
        ...holiday("2026-12-25", "Official holiday"),
        englishName: en,
      },
    ],
    days: { existing },
  });
  await Promise.all(lists);
  await settle(painter);
  const offer = part(painter, "offer");
  expect(offer).not.toBeNull();
  expect(offer!.textContent).toContain(savedName);
  part(painter, "add-to")!.click();
  await loaded(painter);
  expect(painter.specialDayId).toBe("existing");
  expect(
    painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!
      .value,
  ).toBe(savedName);
  expect(chips(painter)).toEqual(["2025-12-25", "2026-12-25"]);
  expect(writes).toEqual([]);
});

it.each(["en", "es"])(
  "prefers an exact %s saved name when both holiday names already exist",
  async (locale) => {
    setLocale(locale);
    const name = locale === "en" ? "English holiday" : "Official holiday";
    const alternate = locale === "en" ? "Official holiday" : "English holiday";
    const days = {
      preferred: storedDay({
        id: "preferred",
        name,
        dates: [{ date: "2024-12-25", closedAllDay: false }],
      }),
      alternate: storedDay({
        id: "alternate",
        name: alternate,
        dates: [{ date: "2025-12-25", closedAllDay: false }],
      }),
    };
    const { painter, lists } = await mount({
      specialDayId: null,
      date: "2026-12-25",
      holidays: [{ ...holiday("2026-12-25", "Official holiday"), englishName: "English holiday" }],
      days,
    });
    await Promise.all(lists);
    await settle(painter);
    expect(part(painter, "offer")!.textContent).toContain(name);
    part(painter, "add-to")!.click();
    await loaded(painter);
    expect(painter.specialDayId).toBe("preferred");
  },
);

it("shows one fixed Closed row on the phone for a shut department and its zones", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const { painter } = await mount({
      season: () => ({ ranges: [{ periodId: "p1", startsAt: "12:00", endsAt: "14:00" }] }),
    });
    const root = painter.shadowRoot!;
    const strip = root.querySelector("painter-day-strip")!;
    const boxes = () => root.querySelectorAll<HTMLInputElement>('input[name^="closed."]');
    const fixed = () => {
      const list = root.querySelector("painter-day-list")!;
      expect(list?.rows.map((row) => row.name)).toEqual(["Closed"]);
      expect(list.shadowRoot!.querySelector("button")).toBeNull();
      expect(part(painter, "add-hours")).toBeNull();
      expect(root.querySelector("paint-grid")).toBeNull();
    };
    strip.shadowRoot!.querySelectorAll("wt-choice-tile")[1]!.click();
    await settle(painter);
    expect(boxes()).toHaveLength(1);
    expect(boxes()[0]!.labels![0]!.textContent).toContain("closed all day");
    const hours = strip.days[1]!.blocks;
    boxes()[0]!.click();
    await settle(painter);
    fixed();
    expect.soft(strip.days[1]!.name).toContain("Closed");
    expect(root.querySelector(".day-heading wt-row-actions")).not.toBeNull();
    expect(strip.days[1]!.blocks).toEqual([]);
    expect(strip.days[0]!.blocks.length).toBeGreaterThan(0);
    await pickArea(painter, "zone:z1");
    expect(boxes()).toHaveLength(0);
    fixed();
    await pickArea(painter, "d1");
    boxes()[0]!.click();
    await settle(painter);
    expect(strip.days[1]!.blocks).toEqual(hours);
  } finally {
    await page.viewport(...previous);
  }
});

it("shows inherited hours around a saved closure only on its date on a read-only phone", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const { painter } = await mount({
      readOnly: true,
      days: {
        sd1: storedDay({
          paint: [
            {
              departmentId: "d1",
              date: "2026-12-14",
              ranges: [{ periodId: null, startsAt: "13:00", endsAt: "14:00" }],
            },
          ],
          zonePaint: [
            {
              zoneId: "z1",
              date: "2026-12-15",
              ranges: [{ kind: "open", startsAt: "14:30", endsAt: "15:00" }],
            },
          ],
        }),
      },
      season: () => ({
        ranges: [{ periodId: "p1", startsAt: "12:00", endsAt: "15:00" }],
        zones: { z1: [{ startsAt: "14:00", endsAt: "15:00" }] },
      }),
    });
    const root = painter.shadowRoot!;
    const list = () => root.querySelector("painter-day-list")?.shadowRoot;
    expect(root.querySelector("paint-grid")).toBeNull();
    expect(list()?.querySelector("button")).toBeNull();
    expect(Array.from(list()!.querySelectorAll("b"), (b) => b.textContent?.trim())).toEqual([
      "↳ Lunch",
      "Closed",
      "↳ Lunch",
    ]);
    expect(list()!.querySelector(".striped")?.parentElement?.textContent).toContain("13:00");
    root
      .querySelector("painter-day-strip")!
      .shadowRoot!.querySelectorAll("wt-choice-tile")[1]!
      .click();
    await settle(painter);
    expect(list()!.querySelectorAll("b")).toHaveLength(1);
    expect(list()!.textContent).toContain("15:00");
    await pickArea(painter, "zone:z1");
    expect(Array.from(list()!.querySelectorAll("b"), (b) => b.textContent?.trim())).toEqual([
      "↳ Lunch",
      "↳ Closed",
      "Open",
    ]);
    expect(list()!.querySelector(".striped")?.parentElement?.textContent).toContain("14:30");
  } finally {
    await page.viewport(...previous);
  }
});

it("reads the season across New Year for the pressed yearly occurrence", async () => {
  const season = vi.fn(() => ({}));
  const dates = ["2026-12-24", "2027-01-01", "2027-01-06"].map((date) => ({
    date,
    closedAllDay: false,
  }));
  const shownDates = {
    "2026-12-24": "2027-12-24",
    "2027-01-01": "2028-01-01",
    "2027-01-06": "2028-01-06",
  };
  const { painter } = await mount({
    occurrence: "2027-12-24",
    days: { sd1: storedDay({ repeatsYearly: true, dates, shownDates }) },
    season,
  });
  expect.soft(season.mock.calls.flat()).toEqual(Object.values(shownDates));
  expect
    .soft(frame(painter).heading)
    .toContain("24\u00a0Dec\u00a02027, 1\u00a0Jan\u00a02028, 6\u00a0Jan\u00a02028");
  expect.soft(chipLabels(painter)).toEqual(["24 Dec 2027", "1 Jan 2028", "6 Jan 2028"]);
  expect(grid(painter).columns.map(({ key, label }) => [key, label])).toEqual([
    ["2026-12-24", "Fri 24 Dec"],
    ["2027-01-01", "Sat 1 Jan"],
    ["2027-01-06", "Thu 6 Jan"],
  ]);
  for (const name of ["venueClosed", "closed"]) {
    const input = painter.shadowRoot!.querySelector(`[name="${name}.2027-01-06"]`);
    expect.soft(input?.getAttribute("aria-label")).toContain("Thursday");
  }
  await addDates(painter, ["2027-12-26"]);
  expect
    .soft(grid(painter).columns.map((c) => c.label))
    .toEqual(["Fri 24 Dec", "Sun 26 Dec", "Sat 1 Jan", "Thu 6 Jan"]);
  expect.soft(chipLabels(painter)[1]).toBe("26 Dec 2027");
  expect(
    painter.shadowRoot!.querySelectorAll('[name^="venueClosed."]')[1]?.getAttribute("name"),
  ).toBe("venueClosed.2027-12-26");
  await removeRun(painter, "2027-12-26");
  await removeRun(painter, "2027-01-06");
  expect(chips(painter)).toEqual(["2026-12-24", "2027-01-01"]);
  await page.getByRole("switch", { name: "Every year", exact: true }).click({ timeout: 2000 });
  await settle(painter);
  expect.soft(grid(painter).columns[0]?.label).toBe("Thu 24 Dec");
  expect(chipLabels(painter)).toEqual(["24 Dec 2026", "1 Jan 2027"]);
});

it("keeps the displayed year on refresh and in Add dates and saves the original date", async () => {
  const sd1 = dated("2027-01-06");
  sd1.repeatsYearly = true;
  sd1.shownDates = { "2027-01-06": "2028-01-06" };
  const { painter, writes } = await mount({ occurrence: "2028-01-06", days: { sd1 } });
  expect(grid(painter).columns[0]?.label).toBe("Thu 6 Jan");
  sd1.dates = dated("2027-01-06", "2027-01-07").dates;
  sd1.shownDates["2027-01-07"] = "2028-01-07";
  painter.model = painterModel();
  await settle(painter);
  expect.soft(grid(painter).columns[1]?.label).toBe("Fri 7 Jan");
  await addDates(painter, ["2028-01-06"]);
  expect.soft(chips(painter)).toEqual(["2027-01-06", "2027-01-07"]);
  const calendar = painter.shadowRoot!.querySelector("add-dates-calendar")!;
  expect.soft(calendar.selected).toEqual(["2028-01-06", "2028-01-07"]);
  calendar.dispatchEvent(new CustomEvent("remove-dates", { detail: { dates: ["2028-01-07"] } }));
  await settle(painter);
  expect(chips(painter)).toEqual(["2027-01-06"]);
  tick(painter, "2027-01-06").click();
  await settle(painter);
  await save(painter, writes);
  expect(writes[0]!.body).toMatchObject({ dates: [{ date: "2027-01-06", closedAllDay: true }] });
});

it("keeps a moving holiday separate from the next stored day", async () => {
  const sd1 = dated("2026-04-03", "2026-04-04");
  sd1.repeatsYearly = true;
  sd1.shownDates = { "2026-04-03": "2027-03-26", "2026-04-04": "2027-04-04" };
  const { painter } = await mount({ occurrence: "2027-03-26", days: { sd1 } });
  expect.soft(chipLabels(painter)).toEqual(["26 Mar", "4 Apr"]);
  await removeRun(painter, "2026-04-03");
  expect(chips(painter)).toEqual(["2026-04-04"]);
});

it("opens the pressed phone day and names the displayed year on refusal", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const sd1 = dated("2027-01-01", "2027-01-06", "2027-12-24");
    sd1.repeatsYearly = true;
    sd1.shownDates = { "2027-01-01": "2028-01-01", "2027-01-06": "2028-01-06" };
    const { painter, writes } = await mount({
      occurrence: "2028-01-06",
      days: { sd1 },
      answer: () => ({
        code: "special_day.invalid",
        params: { field: "dates.1.date", reason: "overlap" },
      }),
    });
    const root = painter.shadowRoot!;
    const strip = root.querySelector("painter-day-strip")!;
    expect.soft(strip.selected).toBe("2027-01-06");
    expect.soft(strip.days[0]!.key).toBe("2027-12-24");
    expect.soft(strip.days[2]!.name).toContain("6 Jan 2028");
    expect.soft(root.querySelector(".day-heading")?.textContent).toContain("Thu 6 Jan");
    await typeName(painter, "Renamed");
    await save(painter, writes);
    expect(frame(painter).refusal).toBe("6 Jan 2028 meets another of these dates.");
  } finally {
    await page.viewport(...previous);
  }
});
