import { page } from "vitest/browser";
import { afterEach, beforeAll, expect, it } from "vitest";
import { applyTokens } from "@waitron/ui";
import { LiveData, setLocale } from "@waitron/dashboard-kit";
import type { LocalDate } from "../hours-types.js";
import type { SpecialDayDetail, SpecialDayInput } from "../special-days.js";
import type { SpecialDayPainter } from "./special-day-painter.js";
import {
  drag,
  frame,
  grid,
  painterModel,
  part,
  savedFrom,
  settle,
  specialDayApi,
  storedDay,
  widePainter,
  type Write,
} from "../testing/special-day-painter-fixture.js";
import "./special-day-painter.js";

beforeAll(widePainter);

let painter: SpecialDayPainter | undefined;
let detach: (() => void) | undefined;
afterEach(() => {
  detach?.();
  painter?.remove();
  painter = undefined;
  detach = undefined;
  setLocale("en");
});

const DEC_14 = "2026-12-14";
const DEC_15 = "2026-12-15";
const DEC_31 = "2026-12-31";
const dinner = (startsAt: string, endsAt: string) => ({ periodId: "p2", startsAt, endsAt });
const lunch = (startsAt: string, endsAt: string) => ({ periodId: "p1", startsAt, endsAt });
/** Minutes after the 06:00 changeover. */
const at = (clock: string) =>
  (Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3)) - 360 + 1440) % 1440;
type Body = SpecialDayInput & { expectedClockRevision: number };

/** Calls that wait while `held`, each until it is released or its `refuse` fails it. */
function gate() {
  const waiting: ((() => void) & { refuse: (error: unknown) => void })[] = [];
  const state = {
    held: false,
    waiting,
    after: () =>
      state.held
        ? new Promise<void>((resolve, reject) =>
            waiting.push(Object.assign(() => resolve(), { refuse: reject })),
          )
        : undefined,
  };
  return state;
}

/**
 * A painter on stored day `sd1`, fed its model by a real opening hours watch, as the screen feeds
 * it. A save is stored as the server would, then answered once `saves` lets it; `storedBefore`
 * runs once the save is stored and before it answers, as another manager's write landing then.
 */
async function racingPainter(live: boolean) {
  setLocale("en");
  const server = {
    day: storedDay({
      paint: [{ departmentId: "d1", date: DEC_14, ranges: [dinner("20:00", "21:00")] }],
    }),
    model: painterModel(),
  };
  const days: Record<string, SpecialDayDetail> = {
    get sd1() {
      return server.day;
    },
    sd2: storedDay({
      id: "sd2",
      name: "New Year's Eve",
      dates: [{ date: DEC_31, closedAllDay: false }],
    }),
  };
  const writes: Write[] = [];
  const dayReads = gate();
  const modelReads = gate();
  const saves = gate();
  const hooks: { storedBefore?: () => void } = {};
  const liveData = live ? new LiveData() : undefined;
  painter = document.createElement("special-day-painter");
  painter.api = specialDayApi(writes, {
    days,
    dayAfter: dayReads.after,
    model: () => structuredClone(server.model),
    modelAfter: modelReads.after,
    liveData,
    answer: async (write) => {
      server.day = savedFrom(write, server.day);
      const answer = structuredClone(server.day);
      hooks.storedBefore?.();
      await saves.after();
      return answer;
    },
  });
  painter.specialDayId = "sd1";
  painter.open = true;
  applyTokens(painter);
  document.body.append(painter);
  const el = painter;
  detach = el.api.watchOpeningHours(
    (model) => {
      el.model = model;
    },
    () => {},
    () => {},
  );
  await expect.poll(() => !!el.model).toBe(true);
  await settle(el);
  await expect.poll(() => part(el, "loading")).toBeNull();
  await expect.poll(() => grid(el)?.days.get(DEC_14)).toEqual([dinner("20:00", "21:00")]);
  const save = async () => {
    const before = writes.length;
    frame(el).shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await expect.poll(() => writes.length).toBe(before + 1);
    return writes[before]!.body as Body;
  };
  return { painter: el, server, writes, dayReads, modelReads, saves, hooks, save };
}

async function paint(el: SpecialDayPainter, period: "p1" | "p2", date: LocalDate, span: string[]) {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test="paint-${period}"]`)!.click();
  await settle(el);
  await drag(el, date, at(span[0]!), at(span[1]!));
}
const pause = async (el: SpecialDayPainter) => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await settle(el);
};

it.each([
  ["live data", true],
  ["no live data", false],
])(
  "another manager's paint on a date this draft did not change shows, on an owner the draft changed, and the next save does not send the old paint back (%s)",
  async (_, live) => {
    const { painter, server, save } = await racingPainter(live);
    await paint(painter, "p2", DEC_15, ["19:00", "22:00"]);
    server.day = storedDay({
      dates: [...storedDay().dates, { date: DEC_31, closedAllDay: false }],
      paint: [
        { departmentId: "d1", date: DEC_14, ranges: [dinner("20:00", "22:00")] },
        { departmentId: "d1", date: DEC_31, ranges: [lunch("13:00", "16:00")] },
      ],
    });
    painter.api.rereadWatches();
    await expect.poll(() => grid(painter).days.get(DEC_31)).toEqual([lunch("13:00", "16:00")]);
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("20:00", "22:00")]);
    expect(grid(painter).days.get(DEC_15)).toEqual([dinner("19:00", "22:00")]);

    await paint(painter, "p1", DEC_14, ["10:00", "11:00"]);
    const body = await save();
    expect(body.paint).toEqual([
      {
        departmentId: "d1",
        date: DEC_14,
        ranges: [lunch("10:00", "11:00"), dinner("20:00", "22:00")],
      },
      { departmentId: "d1", date: DEC_15, ranges: [dinner("19:00", "22:00")] },
    ]);
  },
);

it.each([
  ["live data", true],
  ["no live data", false],
])(
  "another manager's paint stored while a save is in flight shows at the first read after it, beside paint made since the save (%s)",
  async (_, live) => {
    const { painter, server, modelReads, saves, hooks, save } = await racingPainter(live);
    await paint(painter, "p2", DEC_15, ["19:00", "22:00"]);
    saves.held = true;
    hooks.storedBefore = () => {
      server.day = {
        ...server.day,
        paint: server.day.paint.map((entry) =>
          entry.date === DEC_14 ? { ...entry, ranges: [dinner("20:00", "22:00")] } : entry,
        ),
      };
    };
    await save();
    await expect.poll(() => saves.waiting.length).toBe(1);
    modelReads.held = true;
    saves.held = false;
    saves.waiting.shift()!();
    await expect.poll(() => frame(painter).busy).toBe(false);
    await expect.poll(() => modelReads.waiting.length).toBe(1);
    await paint(painter, "p1", DEC_15, ["10:00", "11:00"]);
    expect(grid(painter).days.get(DEC_14)).toEqual([dinner("20:00", "21:00")]);
    modelReads.held = false;
    modelReads.waiting.shift()!();
    await expect.poll(() => grid(painter).days.get(DEC_14)).toEqual([dinner("20:00", "22:00")]);
    expect(grid(painter).days.get(DEC_15)).toEqual([
      lunch("10:00", "11:00"),
      dinner("19:00", "22:00"),
    ]);

    hooks.storedBefore = undefined;
    const body = await save();
    expect(body.paint).toEqual([
      {
        departmentId: "d1",
        date: DEC_15,
        ranges: [lunch("10:00", "11:00"), dinner("19:00", "22:00")],
      },
    ]);
  },
);

it.each([
  ["live data", true],
  ["no live data", false],
])(
  "a read of the day that started before a save and answers after it does not undo the save (%s)",
  async (_, live) => {
    const { painter, dayReads, modelReads, save } = await racingPainter(live);
    dayReads.held = true;
    painter.api.rereadWatches();
    await expect.poll(() => dayReads.waiting.length).toBe(1);
    dayReads.held = false;
    await paint(painter, "p2", DEC_15, ["19:00", "22:00"]);
    modelReads.held = true;
    await save();
    await expect.poll(() => frame(painter).busy).toBe(false);
    dayReads.waiting.shift()!();
    await pause(painter);
    expect(grid(painter).days.get(DEC_15)).toEqual([dinner("19:00", "22:00")]);
    expect(frame(painter).dirty).toBe(false);
    modelReads.held = false;
    for (const release of modelReads.waiting.splice(0)) release();
  },
);

it.each([
  ["live data", true],
  ["no live data", false],
])(
  "a model read that started before a save and answers after the save's own reread does not replace its model (%s)",
  async (_, live) => {
    const { painter, server, modelReads, save } = await racingPainter(live);
    modelReads.held = true;
    painter.api.rereadWatches();
    await expect.poll(() => modelReads.waiting.length).toBe(1);
    await paint(painter, "p2", DEC_15, ["19:00", "22:00"]);
    // The clock moves on during the save, as another manager's changeover edit would move it.
    server.model = { ...painterModel(), clockRevision: 5 };
    const shown = painter.model;
    await save();
    await expect.poll(() => frame(painter).busy).toBe(false);
    if (live) {
      // Live data reads one at a time, so the save's reread starts once the older read answers.
      modelReads.waiting[0]!();
      await pause(painter);
      expect(painter.model).toBe(shown);
    }
    await expect.poll(() => modelReads.waiting.length).toBe(2);
    modelReads.held = false;
    modelReads.waiting[1]!();
    await expect.poll(() => painter.model.clockRevision).toBe(5);
    modelReads.waiting[0]!();
    await pause(painter);
    expect(painter.model.clockRevision).toBe(5);

    await paint(painter, "p1", DEC_14, ["10:00", "11:00"]);
    const body = await save();
    expect(body.expectedClockRevision).toBe(5);
  },
);

it.each([
  ["live data", true],
  ["no live data", false],
])(
  "a failed read after a save keeps the paint, and the next good read is taken in (%s)",
  async (_, live) => {
    const { painter, server, dayReads, save } = await racingPainter(live);
    await paint(painter, "p2", DEC_15, ["19:00", "22:00"]);
    dayReads.held = true;
    await save();
    await expect.poll(() => dayReads.waiting.length).toBe(1);
    await expect.poll(() => frame(painter).busy).toBe(false);
    dayReads.held = false;
    await paint(painter, "p1", DEC_14, ["10:00", "11:00"]);
    dayReads.waiting.shift()!.refuse({ code: "server.internal" });
    await pause(painter);
    expect(grid(painter).days.get(DEC_15)).toEqual([dinner("19:00", "22:00")]);
    expect(grid(painter).days.get(DEC_14)).toEqual([
      lunch("10:00", "11:00"),
      dinner("20:00", "21:00"),
    ]);
    expect(frame(painter).refusal).toBe("");

    server.day = {
      ...server.day,
      paint: server.day.paint.map((entry) =>
        entry.date === DEC_15 ? { ...entry, ranges: [dinner("18:00", "22:00")] } : entry,
      ),
    };
    painter.api.rereadWatches();
    await expect.poll(() => grid(painter).days.get(DEC_15)).toEqual([dinner("18:00", "22:00")]);
    expect(grid(painter).days.get(DEC_14)).toEqual([
      lunch("10:00", "11:00"),
      dinner("20:00", "21:00"),
    ]);
    const body = await save();
    expect(body.paint).toEqual([
      {
        departmentId: "d1",
        date: DEC_14,
        ranges: [lunch("10:00", "11:00"), dinner("20:00", "21:00")],
      },
    ]);
  },
);

it.each([
  ["live data", true],
  ["no live data", false],
])(
  "a read after save 1 that lands during save 2 shows no unstored hours as an edit (%s)",
  async (_, live) => {
    const { painter, server, dayReads, saves, hooks, save } = await racingPainter(live);
    await paint(painter, "p2", DEC_15, ["19:00", "22:00"]);
    // Another manager adds New Year's Eve once save 1 is stored, so the read after it holds that date.
    hooks.storedBefore = () => {
      server.day = {
        ...server.day,
        dates: [...server.day.dates, { date: DEC_31, closedAllDay: false }],
        paint: [
          ...server.day.paint,
          { departmentId: "d1", date: DEC_31, ranges: [lunch("13:00", "16:00")] },
        ],
      };
    };
    dayReads.held = true;
    await save();
    hooks.storedBefore = undefined;
    await expect.poll(() => dayReads.waiting.length).toBe(1);
    await expect.poll(() => frame(painter).busy).toBe(false);
    dayReads.held = false;
    await paint(painter, "p1", DEC_14, ["10:00", "11:00"]);
    saves.held = true;
    const second = await save();
    expect(second.dates.map(({ date }) => date)).not.toContain(DEC_31);
    await expect.poll(() => saves.waiting.length).toBe(1);
    dayReads.waiting.shift()!();
    await pause(painter);
    saves.held = false;
    saves.waiting.shift()!();
    await expect.poll(() => frame(painter).busy).toBe(false);
    await pause(painter);
    expect(server.day.dates.map(({ date }) => date)).not.toContain(DEC_31);
    expect(grid(painter).columns.map(({ key }) => key)).not.toContain(DEC_31);
    expect(grid(painter).days.get(DEC_14)).toEqual([
      lunch("10:00", "11:00"),
      dinner("20:00", "21:00"),
    ]);
    expect(frame(painter).dirty).toBe(false);
  },
);

it.each([
  ["a new day", { specialDayId: null, date: DEC_31 }, ""],
  ["another stored day", { specialDayId: "sd2", date: null }, "New Year's Eve"],
])(
  "a read of the stored day still pending when the painter moves to %s does not land on it (no live data)",
  async (_, target, name) => {
    const { painter, dayReads } = await racingPainter(false);
    dayReads.held = true;
    painter.api.rereadWatches();
    await expect.poll(() => dayReads.waiting.length).toBe(1);
    dayReads.held = false;
    painter.specialDayId = target.specialDayId;
    painter.date = target.date;
    await settle(painter);
    await expect.poll(() => grid(painter).columns.map(({ key }) => key)).toEqual([DEC_31]);
    dayReads.waiting.shift()!();
    await pause(painter);
    expect(grid(painter).columns.map(({ key }) => key)).toEqual([DEC_31]);
    expect(grid(painter).days.get(DEC_14)).toBeUndefined();
    expect(
      painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!
        .value,
    ).toBe(name);
  },
);

it("a model read that started before a save and answers before the save's own reread is not applied (no live data)", async () => {
  const { painter, server, modelReads, save } = await racingPainter(false);
  const shown = painter.model.clockRevision;
  server.model = { ...painterModel(), clockRevision: 99 };
  modelReads.held = true;
  painter.api.rereadWatches();
  await expect.poll(() => modelReads.waiting.length).toBe(1);
  await paint(painter, "p2", DEC_15, ["19:00", "22:00"]);
  server.model = { ...painterModel(), clockRevision: 5 };
  await save();
  await expect.poll(() => modelReads.waiting.length).toBe(2);
  modelReads.waiting[0]!();
  await pause(painter);
  expect(painter.model.clockRevision).toBe(shown);
  modelReads.held = false;
  modelReads.waiting[1]!();
  await expect.poll(() => painter.model.clockRevision).toBe(5);
});

it("an update during a refused save is merged before retry, keeping personal paint", async () => {
  const writes: Write[] = [];
  const days = {
    sd1: storedDay({
      paint: [{ departmentId: "d1", date: DEC_14, ranges: [dinner("20:00", "21:00")] }],
    }),
  };
  const saves = gate();
  painter = document.createElement("special-day-painter");
  painter.api = specialDayApi(writes, { days, answer: saves.after });
  painter.model = painterModel();
  painter.specialDayId = "sd1";
  painter.open = true;
  applyTokens(painter);
  document.body.append(painter);
  await expect.poll(() => part(painter!, "loading")).toBeNull();
  await paint(painter, "p2", DEC_15, ["19:00", "22:00"]);
  saves.held = true;
  frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await expect.poll(() => saves.waiting.length).toBe(1);
  days.sd1.paint = [{ departmentId: "d1", date: DEC_14, ranges: [lunch("10:00", "12:00")] }];
  painter.model = structuredClone(painter.model);
  await settle(painter);
  saves.held = false;
  saves.waiting.shift()!.refuse({ code: "server.internal" });
  await expect.poll(() => frame(painter!).busy).toBe(false);
  await expect.poll(() => grid(painter!).days.get(DEC_14)).toEqual([lunch("10:00", "12:00")]);
  expect(grid(painter).days.get(DEC_15)).toEqual([dinner("19:00", "22:00")]);
  expect(frame(painter).dirty).toBe(true);
  frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await expect.poll(() => writes.length).toBe(2);
  expect((writes[1]!.body as Body).paint).toEqual([
    { departmentId: "d1", date: DEC_15, ranges: [dinner("19:00", "22:00")] },
  ]);
});

it.each(["Copy", "Add"])("drops a removed date and its %s window", async (action) => {
  const { painter, server } = await racingPainter(true);
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(360, 740);
    const root = painter.shadowRoot!;
    const strip = () => root.querySelector("painter-day-strip");
    await expect.poll(() => strip()?.selected).toBe(DEC_14);
    strip()!.shadowRoot!.querySelectorAll("wt-choice-tile")[1]!.click();
    await settle(painter);
    expect(strip()!.selected).toBe(DEC_15);
    const copy = action === "Copy";
    const trigger = copy ? "[icon=menu-copy]" : "[data-test=add-hours]";
    const dialog = () => root.querySelector(copy ? ".copy-days" : "[data-test=apply-hours]");
    root.querySelector<HTMLElement>(trigger)!.click();
    await settle(painter);
    expect(dialog()).toBeTruthy();
    const original = server.day;
    server.day = { ...original, dates: original.dates.filter((d) => d.date !== DEC_15) };
    painter.api.rereadWatches();
    await expect.poll(() => strip()?.selected).toBe(DEC_14);
    expect(dialog()).toBeNull();
    server.day = original;
    painter.api.rereadWatches();
    await expect.poll(() => strip()?.days.length).toBe(3);
    expect(strip()!.selected).toBe(DEC_14);
    expect(dialog()).toBeNull();
  } finally {
    await page.viewport(...previous);
  }
});
