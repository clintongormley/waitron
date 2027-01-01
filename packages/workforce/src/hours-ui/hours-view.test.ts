import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanup,
  host,
  loadPhoneFont,
  mount as mountHost,
  PHONE_FONT,
} from "@waitron/ui/src/test-helpers.js";
import { attendanceItem, hoursView } from "../../test/hours-view-fixtures.js";
import { attendancePrompt } from "../../test/attendance-questions.js";
import { expectOpensAsLink } from "../../test/link-helpers.js";
import { hoursDifferences } from "../hours-differences.js";
import { HoursView } from "./hours-view.js";
import { hoursText } from "./strings.js";
import type { PersonHours } from "../attendance-contract.js";

afterEach(cleanup);

async function mount(props: Partial<HoursView> = {}) {
  const el = (await mountHost("<workforce-hours-view></workforce-hours-view>")) as HoursView;
  Object.assign(el, { view: hoursView(), ...props });
  await el.updateComplete;
  return { el, host };
}
async function mountOnPhone(props: Partial<HoursView> = {}) {
  const font = await loadPhoneFont();
  onTestFinished(() => {
    document.fonts.delete(font);
  });
  const mounted = await mount(props);
  mounted.el.style.setProperty("--wt-font-family", PHONE_FONT);
  return mounted;
}
function expectPhoneFont(element: Element): void {
  expect(getComputedStyle(element).fontFamily).toBe(PHONE_FONT);
}
it("addresses the worker who must answer a proposed change", async () => {
  const view = hoursView();
  view.pending.items = [attendanceItem({ date: "2026-01-06", status: "waiting-worker" })];
  const { el } = await mount({ view });
  expect(el.shadowRoot!.querySelector('[data-day="2026-01-06"]')!.textContent).toContain(
    "Waiting for you",
  );
});

it("marks only the day of a pending retime while the recorded total still counts", async () => {
  const view = hoursView();
  view.pending.items = [attendanceItem({ date: "2026-01-06", status: "waiting-manager" })];
  const { el } = await mount({ view });
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-total]")!.textContent?.trim()).toBe("8 h");
  expect(root.querySelector('[data-day="2026-01-05"]')!.textContent).not.toContain("Pending");
  expect(root.querySelector('[data-day="2026-01-06"]')!.textContent).toContain("Pending");
  expect(root.querySelector("[data-prompt-action]")).toBeNull();
  expect(root.querySelector("[data-refresh]")).toBeNull();
});

it("an open break stays separate from totals and retains its stored offset", async () => {
  const view = hoursView({
    workedMinutes: 0,
    days: [{ date: "2026-01-05", sessions: [], workedMinutes: 0 }],
    record: { sessions: [], entries: [], closures: [], closedPeriodImpacts: [] },
    pending: { prompts: [], items: [], automaticEntryIds: [] },
  });
  view.openShifts = [
    {
      start: {
        ...hoursView().record.entries[0]!.entry,
        entryKind: "in",
        eventAt: "2026-01-05T23:30:00Z",
      },
      breakStart: {
        ...hoursView().record.entries[0]!.entry,
        entryKind: "break_start",
        eventAt: "2026-01-06T00:00:00Z",
        offsetMinutes: 120,
      },
    },
  ];
  const { el } = await mount({ view });
  expect(el.shadowRoot!.querySelector("[data-total]")!.textContent?.trim()).toBe("0 min");
  const root = el.shadowRoot!;
  expect(root.querySelector('[data-day="2026-01-05"] [data-open-shift]')).toBeNull();
  const open = root.querySelector('[data-day="2026-01-06"] [data-open-shift]')!;
  expect(open.textContent).toContain("00:30–now");
  expect(open.textContent).toContain("On a break");
  expect(open.textContent).toContain("02:00");
});
it("keeps payroll adjustments visible and a closed day openable", async () => {
  const view = hoursView({ payrollClosedBefore: "2026-02-01", workedMinutes: 540 });
  view.record.closedPeriodImpacts = [
    {
      closureId: "closed",
      personId: "p1",
      beforeWorkedMinutes: 480,
      afterWorkedMinutes: 540,
      deltaWorkedMinutes: 60,
    },
  ];
  const { el, host } = await mount({ view });
  const root = el.shadowRoot!;
  expect(root.textContent).toContain(
    "Up to 31 Jan 2026 is with the payroll and cannot change here.",
  );
  expect(root.querySelector('[data-impact="closed"]')!.textContent).toMatch(
    /Before 8 h · after 9 h \(\+1 h\)/,
  );
  const seen: unknown[] = [];
  host.addEventListener("hours-day", (event) => seen.push((event as CustomEvent).detail));
  await userEvent.click(root.querySelector<HTMLElement>('[data-fix="2026-01-05"]')!);
  expect(seen).toEqual([{ date: "2026-01-05" }]);
});

it("selectors use calendar arithmetic for the next window", async () => {
  const { el } = await mount();
  const select = vi.fn();
  el.addEventListener("hours-select", select);
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>('[data-step="next"]')!);
  expect((select.mock.calls[0]![0] as CustomEvent).detail).toEqual({
    selection: { kind: "week", date: "2026-01-12" },
  });
});
it("an automatic end replaced by an approved correction is labelled historical rather than counted", async () => {
  const view = hoursView({ pending: { prompts: [], items: [], automaticEntryIds: [] } });
  view.record.entries[0]!.effective = false;
  view.record.entries[0]!.corrected = true;
  const { el } = await mount({ view });
  expect(el.shadowRoot!.textContent).not.toContain("Clocked out automatically");
});
it("paints the selected My hours option in the till's text and surface colours", async () => {
  const { el, host } = await mount();
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-on-primary", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-text", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-surface", "rgb(10, 11, 12)");
  const control = el.shadowRoot!.querySelector("wt-segmented-control")!;
  await control.updateComplete;
  const selected = getComputedStyle(control.shadowRoot!.querySelector('[aria-checked="true"]')!);
  expect([selected.backgroundColor, selected.color]).toEqual(["rgb(7, 8, 9)", "rgb(10, 11, 12)"]);
});

it("month navigation starts at day one before stepping across the year boundary", async () => {
  const { el } = await mount({
    view: hoursView({ selection: { kind: "week", date: "2026-01-31" } }),
  });
  const seen: unknown[] = [];
  el.addEventListener("hours-select", (event) => seen.push((event as CustomEvent).detail));
  const root = el.shadowRoot!;
  const control = root.querySelector("wt-segmented-control")!;
  await control.updateComplete;
  await userEvent.click(page.elementLocator(control).getByRole("radio", { name: "Month" }));
  await userEvent.click(root.querySelector<HTMLElement>('[data-step="previous"]')!);
  await userEvent.click(root.querySelector<HTMLElement>('[data-step="next"]')!);
  await userEvent.click(root.querySelector<HTMLElement>('[data-step="next"]')!);
  expect(seen).toEqual([
    { selection: { kind: "month", date: "2026-01-31" } },
    { selection: { kind: "month", date: "2025-12-01" } },
    { selection: { kind: "month", date: "2026-01-01" } },
    { selection: { kind: "month", date: "2026-02-01" } },
  ]);
});

it("draws ‹ period › Today, and Today drops the chosen date so the view reads the current window", async () => {
  const { el } = await mount({
    view: hoursView({ selection: { kind: "month", date: "2025-11-01" } }),
  });
  const root = el.shadowRoot!;
  expect(
    [...root.querySelectorAll(".period wt-button")].map((button) => [
      (button as HTMLElement).dataset.step,
      button.getAttribute("aria-label") ?? button.textContent?.trim(),
    ]),
  ).toEqual([
    ["previous", "Previous"],
    ["next", "Next"],
    ["today", "Today"],
  ]);
  expect(root.querySelector("[data-previous], [data-next], wt-button[variant=ghost]")).toBeNull();
  const seen: unknown[] = [];
  el.addEventListener("hours-select", (event) => seen.push((event as CustomEvent).detail));
  await userEvent.click(root.querySelector<HTMLElement>('[data-step="today"]')!);
  await userEvent.click(root.querySelector<HTMLElement>('[data-step="next"]')!);
  expect(seen).toEqual([
    { selection: { kind: "month" } },
    { selection: { kind: "month", date: "2026-02-01" } },
  ]);
});

it("Today is switched off and chooses nothing while the selection is blocked", async () => {
  const { el } = await mount({ selectionBlocked: true });
  const selected = vi.fn();
  el.addEventListener("hours-select", selected);
  const today = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
    '[data-step="today"]',
  )!;
  expect(today.disabled).toBe(true);
  today.click();
  expect(selected).not.toHaveBeenCalled();
});

it.each([
  ["on the dashboard", true, true],
  ["on the till", false, false],
])("Today follows ‹ › while a read is under way %s", async (_, dashboard, disabled) => {
  const { el } = await mount({ dashboard, reading: true });
  const root = el.shadowRoot!;
  for (const name of ["previous", "next", "today"])
    expect(root.querySelector(`[data-step="${name}"]`), name).toHaveProperty("disabled", disabled);
});

function pressToday(el: HoursView) {
  return userEvent.click(el.shadowRoot!.querySelector<HTMLElement>('[data-step="today"]')!);
}

it("Today chooses nothing while the current window is being read, and reads it again once it shows", async () => {
  const { el } = await mount({ view: hoursView({ selection: { kind: "month" } }), reading: true });
  const seen: unknown[] = [];
  el.addEventListener("hours-select", (event) => seen.push((event as CustomEvent).detail));
  await pressToday(el);
  expect(seen).toEqual([]);
  el.reading = false;
  await el.updateComplete;
  await pressToday(el);
  expect(seen).toEqual([{ selection: { kind: "month" } }]);
});

it("Today reads the current window again after its read failed", async () => {
  const { el } = await mount({
    view: hoursView({ selection: { kind: "month", date: "2025-11-01" } }),
  });
  const seen: unknown[] = [];
  el.addEventListener("hours-select", (event) => seen.push((event as CustomEvent).detail));
  await pressToday(el);
  Object.assign(el, { view: null, reading: true });
  await el.updateComplete;
  el.reading = false;
  await el.updateComplete;
  await pressToday(el);
  expect(seen).toEqual([{ selection: { kind: "month" } }, { selection: { kind: "month" } }]);
});

it("names Today in Spanish", async () => {
  const { el } = await mount();
  el.locale = "es-ES";
  await el.updateComplete;
  const label = el.shadowRoot!.querySelector('[data-step="today"]')!.textContent?.trim();
  expect(label).toBe(hoursText("es-ES", "hours.today"));
  expect(label).not.toBe(hoursText("en", "hours.today"));
});

it("does not step past the last date the calendar can write", async () => {
  const { el } = await mount({
    view: hoursView({ selection: { kind: "week", date: "9999-12-28" } }),
  });
  const selected = vi.fn();
  el.addEventListener("hours-select", selected);
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>('[data-step="next"]')!);
  expect(selected).not.toHaveBeenCalled();
});

it("puts approval on the row's break line and leaves the payroll note last", async () => {
  const view = hoursView({ payrollClosedBefore: "2026-01-01" });
  const day = view.days[0]!;
  day.sessions[0]!.breakMinutes = 30;
  day.approval = { status: "approved", digest: "digest" };
  const { el } = await mount({ view });
  const root = el.shadowRoot!;
  const details = [...root.querySelectorAll('[data-day="2026-01-05"] small')].map((node) =>
    node.textContent?.trim(),
  );
  expect(details).toContain("Break 30 min · approved");
  const payroll = root.querySelector(".content")!.lastElementChild!;
  expect(payroll).toHaveClass("payroll");
  expect(getComputedStyle(payroll.firstElementChild!).color).toBe(getComputedStyle(payroll).color);
});

it("shows recorded and rota totals while keeping split and overnight time ranges on their work day", async () => {
  const view = hoursView({ workedMinutes: 600, payrollClosedBefore: "2026-01-01" });
  const day = view.days[0]!;
  day.workedMinutes = 600;
  day.sessions.push({
    ...day.sessions[0]!,
    startedAt: "2026-01-05T21:00:00Z",
    endedAt: "2026-01-05T23:00:00Z",
    workedMinutes: 120,
  });
  const { el } = await mount({ view });
  Object.assign(el, {
    shifts: [
      {
        id: "overnight",
        startsAt: "2026-01-05T21:30:00Z",
        startsOffsetMinutes: 60,
        endsAt: "2026-01-06T03:00:00Z",
        endsOffsetMinutes: 60,
        description: null,
        rosterVersionId: "published",
        plannedMinutes: 315,
      },
    ],
  });
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-rota-total]")?.textContent ?? "").toContain("5 h 15 min");
  expect(root.querySelector("[data-total]")?.textContent?.trim()).toBe("10 h");
  const monday = root.querySelector('[data-day="2026-01-05"]')!;
  expect([...monday.querySelectorAll("time")].map((time) => time.textContent?.trim())).toEqual([
    "10:00",
    "18:00",
    "22:00",
    "00:00 (+1)",
  ]);
  expect(monday.textContent).toContain("10:00–18:00");
  expect(monday.textContent).toContain("22:00–00:00 (+1)");
  expect(monday.textContent).toContain("Clocked out automatically");
  expect(root.textContent).toContain(
    "Up to 31 Dec 2025 is with the payroll and cannot change here.",
  );
});

it("keeps a past week's label and day rows scoped to the selected week", async () => {
  const view = hoursView({ businessDay: "2026-02-20" });
  view.openShifts = [
    {
      start: { ...view.record.entries[0]!.entry, eventAt: "2026-02-20T08:00:00Z", entryKind: "in" },
      breakStart: null,
    },
  ];
  const { el } = await mount({ view });
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-open-shift]")).toBeNull();
  expect(root.querySelector("wt-amount-block [slot=label]")?.textContent).toBe("Worked");
});

function textLineCount(element: Element): number {
  const text = document.createRange();
  text.selectNodeContents(element);
  const tops = [...text.getClientRects()]
    .filter((rect) => rect.width > 0)
    .map((rect) => Math.round(rect.top));
  return new Set(tops).size;
}

it.each(["en-GB", "es-ES"])(
  "gives the dashboard period its own line on a phone in %s",
  async (locale) => {
    const view = hoursView({
      period: { start: "2026-09-21", end: "2026-09-28" },
      days: [{ date: "2026-09-25", sessions: [], workedMinutes: 0 }],
    });
    const { el, host } = await mountOnPhone({ dashboard: true, locale, view });
    host.style.inlineSize = "344px";
    const root = el.shadowRoot!;
    expectPhoneFont(root.querySelector(".period strong")!);
    const control = root.querySelector("wt-segmented-control")!;
    const choices = control.getBoundingClientRect();
    for (const button of control.shadowRoot!.querySelectorAll("button")) {
      expectPhoneFont(button);
      expect(textLineCount(button)).toBe(1);
    }
    const stepper = root.querySelector(".period")!;
    expect(stepper.getBoundingClientRect().top).toBeGreaterThan(choices.bottom);
    expect(textLineCount(stepper.querySelector("strong")!)).toBe(1);
    expect(textLineCount(root.querySelector(".row small")!)).toBe(1);
    expect(stepper.getBoundingClientRect().right).toBeLessThanOrEqual(
      host.getBoundingClientRect().right,
    );
  },
);

it.each([
  ["en-GB", "5 Jan"],
  ["es-ES", "5 ene"],
])("keeps wide rows and the period on one line in %s", async (locale, rowDate) => {
  const view = hoursView();
  view.days[0]!.sessions[0]!.breakMinutes = 30;
  const { el, host } = await mount({ dashboard: true, locale, view });
  host.style.inlineSize = "760px";
  const root = el.shadowRoot!;
  const choices = root.querySelector("wt-segmented-control")!.getBoundingClientRect();
  const stepper = root.querySelector(".period")!.getBoundingClientRect();
  expect(stepper.top).toBeLessThan(choices.bottom);
  expect(stepper.left).toBeGreaterThan(choices.right);
  const row = root.querySelector('[data-day="2026-01-05"]')!;
  expect(row.querySelector("small")?.textContent?.trim()).toBe(rowDate);
  expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(80);
  el.view = hoursView({ period: { start: "2026-09-28", end: "2026-10-05" } });
  await el.updateComplete;
  expect(textLineCount(root.querySelector(".period strong")!)).toBe(1);
});

it("draws each status as a badge in its tone, each on its own line", async () => {
  const view = hoursView();
  view.days[0]!.approval = { status: "pending", digest: "digest" };
  view.pending.items = [attendanceItem({ date: "2026-01-05", status: "waiting-manager" })];
  view.openShifts = [
    {
      start: { ...view.record.entries[0]!.entry, eventAt: "2026-01-05T20:00:00Z", entryKind: "in" },
      breakStart: null,
    },
  ];
  const { el } = await mount({ view });
  const day = el.shadowRoot!.querySelector('[data-day="2026-01-05"]')!;
  const badges = [...day.querySelectorAll("wt-lozenge")];
  expect(badges.map((badge) => [badge.textContent?.trim(), badge.tone])).toEqual([
    ["Working now", "success"],
    ["Clocked out automatically", "warning"],
    ["Not approved yet", "neutral"],
    ["Pending", "neutral"],
  ]);
  const start = day.querySelector("[data-open-shift]")!.getBoundingClientRect().left;
  const boxes = badges.map((badge) => badge.getBoundingClientRect());
  for (const [index, box] of boxes.entries()) {
    expect(box.left).toBeCloseTo(start, 0);
    if (index) expect(box.top).toBeGreaterThanOrEqual(boxes[index - 1]!.bottom);
  }
});

it("shows each status in full on a phone, still one badge per line", async () => {
  const view = hoursView();
  view.days[0]!.workedMinutes = 485;
  view.days[0]!.approval = { status: "pending", digest: "digest" };
  view.pending.items = [attendanceItem({ date: "2026-01-05", status: "waiting-manager" })];
  const { el, host } = await mount({ view });
  host.style.inlineSize = "320px";
  await el.updateComplete;
  const day = el.shadowRoot!.querySelector('[data-day="2026-01-05"]')!;
  const badges = [...day.querySelectorAll("wt-lozenge")];
  expect(badges.map((badge) => badge.textContent?.trim())).toEqual([
    "Clocked out automatically",
    "Not approved yet",
    "Pending",
  ]);
  const start = day.querySelector(".line")!.getBoundingClientRect().left;
  const boxes = badges.map((badge) => badge.getBoundingClientRect());
  for (const [index, badge] of badges.entries()) {
    const words = badge.shadowRoot!.querySelector("span")!;
    expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth);
    expect(boxes[index]!.left).toBeCloseTo(start, 0);
    if (index) expect(boxes[index]!.top).toBeGreaterThanOrEqual(boxes[index - 1]!.bottom);
  }
  expect(textLineCount(badges[0]!)).toBeGreaterThan(1);
});

it.each([
  [false, 320],
  [false, 960],
  [true, 320],
  [true, 960],
])(
  "puts a badge 6px below the time line above it (dashboard %s, %ipx wide)",
  async (dashboard, width) => {
    const day = async (view: ReturnType<typeof hoursView>) => {
      const { el, host } = await mount({ view, dashboard });
      host.style.inlineSize = `${width}px`;
      await el.updateComplete;
      return el.shadowRoot!.querySelector('[data-day="2026-01-05"]')!;
    };
    const line = (await day(hoursView())).querySelector(".line")!;
    expect(line.nextElementSibling!.localName).toBe("wt-lozenge");
    const gaps = [
      line.nextElementSibling!.getBoundingClientRect().top - line.getBoundingClientRect().bottom,
    ];
    cleanup();
    const view = hoursView();
    view.openShifts = [
      {
        start: {
          ...view.record.entries[0]!.entry,
          eventAt: "2026-01-05T20:00:00Z",
          entryKind: "in",
        },
        breakStart: null,
      },
    ];
    const open = (await day(view)).querySelector("[data-open-shift]")!;
    const badge = open.querySelector("wt-lozenge")!;
    const time = document.createRange();
    time.setStart(open, 0);
    time.setEndBefore(badge);
    gaps.push(badge.getBoundingClientRect().top - time.getBoundingClientRect().bottom);
    for (const gap of gaps) expect(gap).toBeCloseTo(6, 0);
  },
);

const weeksAndMonths: [PersonHours["selection"]["kind"], PersonHours["period"]][] = [
  ["week", { start: "2026-01-05", end: "2026-01-12" }],
  ["week", { start: "2026-11-30", end: "2026-12-07" }],
  ["week", { start: "2026-09-28", end: "2026-10-05" }],
  ["month", { start: "2026-05-01", end: "2026-06-01" }],
  ["month", { start: "2026-09-01", end: "2026-10-01" }],
];

async function showPeriod(el: HoursView, [kind, period]: (typeof weeksAndMonths)[number]) {
  el.view = hoursView({ selection: { kind, date: period.start }, period });
  await el.updateComplete;
}

function stepperBoxes(el: HoursView) {
  const row = el.shadowRoot!.querySelector(".period")!;
  return {
    previous: row.querySelector('[data-step="previous"]')!.getBoundingClientRect(),
    title: row.querySelector(".fixed-title")!.getBoundingClientRect(),
    next: row.querySelector('[data-step="next"]')!.getBoundingClientRect(),
    today: row.querySelector('[data-step="today"]')!.getBoundingClientRect(),
  };
}

it.each([
  [
    "en-GB",
    ["5 – 11 Jan 2026", "30 Nov – 6 Dec 2026", "28 Sep – 4 Oct 2026", "May 2026", "September 2026"],
  ],
  [
    "es-ES",
    [
      "5–11 ene 2026",
      "30 nov – 6 dic 2026",
      "28 sep – 4 oct 2026",
      "Mayo de 2026",
      "Septiembre de 2026",
    ],
  ],
])("titles weeks and months as the Rota does in %s", async (locale, expected) => {
  const { el } = await mount({ locale });
  const titles: string[] = [];
  for (const shown of weeksAndMonths) {
    await showPeriod(el, shown);
    titles.push(
      el.shadowRoot!.querySelector(".period strong")!.textContent!.trim().replace(/\s/g, " "),
    );
  }
  expect(titles).toEqual(expected);
});

it.each([
  ["en-GB", false, 390],
  ["es-ES", false, 390],
  ["en-GB", true, 760],
  ["es-ES", true, 366],
])(
  "keeps › and Today where they are while stepping weeks and months in %s",
  async (locale, dashboard, width) => {
    const { el, host } = await mount({ dashboard, locale });
    host.style.inlineSize = `${width}px`;
    const places = new Set<string>();
    const titles = new Set<string>();
    for (const shown of weeksAndMonths) {
      await showPeriod(el, shown);
      const { next, today } = stepperBoxes(el);
      places.add(`${Math.round(next.left)} ${Math.round(today.left)}`);
      titles.add(el.shadowRoot!.querySelector(".period strong")!.textContent!.trim());
    }
    expect(titles.size).toBe(weeksAndMonths.length);
    expect([...places]).toHaveLength(1);
  },
);

it.each([
  ["en-GB", false, 374],
  ["es-ES", false, 374],
  ["en-GB", false, 390],
  ["es-ES", false, 390],
  ["en-GB", true, 344],
  ["es-ES", true, 344],
])(
  "puts a week across two months on one line and breaks one across two years only after its dash in %s (dashboard %s, %ipx wide)",
  async (locale, dashboard, width) => {
    const { el, host } = await mountOnPhone({ dashboard, locale });
    host.style.inlineSize = `${width}px`;
    await showPeriod(el, ["week", { start: "2026-11-30", end: "2026-12-07" }]);
    const strong = () => el.shadowRoot!.querySelector(".period strong")!;
    expectPhoneFont(strong());
    expect(textLineCount(strong()), strong().textContent!).toBe(1);
    await showPeriod(el, ["week", { start: "2026-12-28", end: "2027-01-04" }]);
    const text = [...strong().childNodes].find((node) => node.textContent!.includes("–"))!;
    const words = text.textContent!;
    const charTop = (index: number) => {
      const range = document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + 1);
      return Math.round(range.getBoundingClientRect().top);
    };
    const dash = words.indexOf("–");
    const tops = [...words].map((_, index) => charTop(index));
    const before = new Set(tops.slice(0, dash + 1).filter((_, index) => words[index]!.trim()));
    const after = new Set(
      tops.slice(dash + 1).filter((_, index) => words[dash + 1 + index]!.trim()),
    );
    expect([...before], words).toHaveLength(1);
    expect([...after], words).toHaveLength(1);
    expect([...after][0]!, words).toBeGreaterThanOrEqual([...before][0]!);
  },
);

it.each([
  ["en-GB", false, 390],
  ["es-ES", false, 390],
  ["en-GB", false, 374],
  ["es-ES", false, 374],
  ["en-GB", true, 344],
  ["es-ES", true, 344],
  ["es-ES", true, 366],
])(
  "keeps ‹, the period, › and Today on one row in %s (dashboard %s, %ipx wide)",
  async (locale, dashboard, width) => {
    const { el, host } = await mountOnPhone({ dashboard, locale });
    host.style.inlineSize = `${width}px`;
    for (const shown of weeksAndMonths) {
      await showPeriod(el, shown);
      expectPhoneFont(el.shadowRoot!.querySelector(".period strong")!);
      const { previous, title, next, today } = stepperBoxes(el);
      const label = `${shown[1].start} ${el.shadowRoot!.querySelector(".period strong")!.textContent}`;
      for (const button of [next, today]) expect(button.top, label).toBeCloseTo(previous.top, 0);
      expect(title.top, label).toBeLessThan(previous.bottom);
      expect(title.bottom, label).toBeGreaterThan(previous.top);
      expect(today.right, label).toBeLessThanOrEqual(host.getBoundingClientRect().right);
      const strong = el.shadowRoot!.querySelector(".period strong")!;
      expect(textLineCount(strong), label).toBeLessThanOrEqual(2);
      const text = [...strong.childNodes].find((node) => node.textContent!.includes("–"));
      if (text) {
        const charTop = (index: number) => {
          const range = document.createRange();
          range.setStart(text, index);
          range.setEnd(text, index + 1);
          return range.getBoundingClientRect().top;
        };
        expect(charTop(text.textContent!.indexOf("–")), label).toBeCloseTo(
          charTop(text.textContent!.search(/\S/)),
          0,
        );
      }
      const words = strong.getBoundingClientRect();
      expect(words.left, label).toBeGreaterThanOrEqual(previous.right);
      expect(words.right, label).toBeLessThanOrEqual(next.left);
    }
  },
);

const twoDays = () => {
  const view = hoursView();
  return { ...view, days: [view.days[0]!, { date: "2026-01-06", sessions: [], workedMinutes: 0 }] };
};
async function lookAt(width: number, props: Partial<HoursView> = {}) {
  const size = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(width, 768);
  try {
    const { el } = await mount({ view: twoDays(), ...props });
    const edges = (element: Element) => {
      const box = element.getBoundingClientRect();
      return [box.left, box.right];
    };
    const part = (selector: string) => el.shadowRoot!.querySelector(selector)!;
    const box = part(".days").getBoundingClientRect();
    const panel = part("wt-amount-block").getBoundingClientRect();
    const group = getComputedStyle(part(".days"));
    const rows = [...el.shadowRoot!.querySelectorAll(".row")].map((row) => getComputedStyle(row));
    const look = {
      page: edges(el),
      controls: ["wt-segmented-control", ".period", "wt-amount-block"].map((s) => edges(part(s))),
      days: edges(part(".days")),
      gaps: [
        part("wt-segmented-control").getBoundingClientRect().top - el.getBoundingClientRect().top,
        box.top - panel.bottom,
      ],
      borders: [
        group.borderTopWidth,
        group.borderRightWidth,
        group.borderBottomWidth,
        group.borderLeftWidth,
      ],
      radius: group.borderTopLeftRadius,
      rowLines: rows.map((row) => row.borderTopWidth),
      rowCorners: [rows[0]!.borderTopLeftRadius, rows.at(-1)!.borderBottomRightRadius],
    };
    cleanup();
    return look;
  } finally {
    await page.viewport(...size);
  }
}

it.each(["week", "month"] as const)(
  "groups the till's %s in one rounded box in line with the controls from 800 px",
  async (kind) => {
    const view = { ...twoDays(), selection: { kind } };
    for (const width of [800, 1024]) {
      const look = await lookAt(width, { view });
      expect(look.days[1]! - look.days[0]!).toBe(576);
      expect(look.controls).toEqual([look.days, look.days, look.days]);
      expect(look.gaps).toEqual([24, 16]);
      expect(look.borders).toEqual(["1px", "1px", "1px", "1px"]);
      expect(look.radius).toBe("12px");
      expect(look.rowLines).toEqual(["0px", "1px"]);
      // The focus ring follows the row's own corners, so a square row would draw past the box's.
      expect(look.rowCorners).toEqual(["12px", "12px"]);
    }
  },
);

it("runs the till's day rows edge to edge without a box on a phone and just under 800 px", async () => {
  const phone = await lookAt(390);
  expect(phone.days).toEqual(phone.page);
  const [left, right] = phone.page as [number, number];
  expect(phone.controls[2]).toEqual([left + 16, right - 16]);
  for (const look of [phone, await lookAt(799)]) {
    expect(look.gaps).toEqual([12, 12]);
    expect(look.borders).toEqual(["0px", "0px", "0px", "0px"]);
    expect(look.radius).toBe("0px");
    expect(look.rowLines).toEqual(["1px", "1px"]);
    expect(look.rowCorners).toEqual(["0px", "0px"]);
  }
});

it("keeps the dashboard's day rows in their own full-width box at 1024", async () => {
  const look = await lookAt(1024, { dashboard: true });
  expect(look.days).toEqual(look.page);
  expect(look.gaps).toEqual([16, 16]);
  expect(look.borders).toEqual(["1px", "1px", "1px", "1px"]);
  expect(look.radius).toBe("16px");
  expect(look.rowLines).toEqual(["0px", "1px"]);
  expect(look.rowCorners).toEqual(["16px", "16px"]);
});

it.each([
  ["till", 1024, 24],
  ["till", 800, 24],
  ["till", 799, 0],
  ["till", 390, 0],
  ["dashboard", 1024, 0],
])("ends the %s's view at %i px with %i px under its last line", async (app, width, gap) => {
  const size = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(width, 768);
  try {
    const { el } = await mount({ view: twoDays(), dashboard: app === "dashboard" });
    const under = (selector: string) =>
      el.getBoundingClientRect().bottom -
      el.shadowRoot!.querySelector(selector)!.getBoundingClientRect().bottom;
    expect(under(".days")).toBeCloseTo(gap, 1);
    el.view = { ...twoDays(), payrollClosedBefore: "2026-02-01" };
    await el.updateComplete;
    expect(under(".payroll")).toBeCloseTo(gap, 1);
  } finally {
    await page.viewport(...size);
  }
});

it("a keyboard Try again on a failed read hands focus to the page's heading once the read loads", async () => {
  const { el } = await mount({ view: null, error: "Hours could not be loaded." });
  const heading = document.createElement("h1");
  heading.textContent = "My hours";
  host.prepend(heading);
  el.retryRead = async () => {
    await Promise.resolve();
    Object.assign(el, { error: "", view: hoursView() });
  };
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(document.activeElement).toBe(heading));
});

it("a keyboard Retry read given retryRead sends no refresh and hands focus to the page's heading once it loads", async () => {
  const { el } = await mount({ error: "Not sure that was saved.", actionFailure: true });
  const heading = document.createElement("h1");
  heading.textContent = "My hours";
  host.prepend(heading);
  const refreshed = vi.fn();
  el.addEventListener("hours-refresh", refreshed);
  el.retryRead = async () => {
    await Promise.resolve();
    Object.assign(el, { error: "", actionFailure: false });
  };
  el.shadowRoot!.querySelector<HTMLElement>("[data-check-hours-response]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(document.activeElement).toBe(heading));
  expect(refreshed).not.toHaveBeenCalled();
});

it("with an address a day is a link that opens once by click, Enter or Space, and without one a button", async () => {
  const { el } = await mount({ dashboard: true, dayHref: (date) => `/my-hours/day/${date}` });
  const opened: unknown[] = [];
  el.addEventListener("hours-day", (event) => opened.push((event as CustomEvent).detail));
  const row = () => el.shadowRoot!.querySelector<HTMLElement>('[data-day="2026-01-05"]')!;
  expect(row().dataset.fix).toBe("2026-01-05");
  expect(row().hasAttribute("data-own-click")).toBe(true);
  expect(getComputedStyle(row()).textDecorationLine).toBe("none");
  await expectOpensAsLink(el, row, "/my-hours/day/2026-01-05", opened, () => (el.blocked = true));
  const day = { date: "2026-01-05" };
  expect(opened).toEqual([day, day, day]);
  expect(getComputedStyle(row()).cursor).toBe("default");
  Object.assign(el, { blocked: false, reading: true });
  await el.updateComplete;
  expect(row().getAttribute("aria-disabled")).toBe("true");

  el.dayHref = undefined;
  await el.updateComplete;
  expect(row().localName).toBe("button");
});

it("distinguishes an empty month from ordinary shifts hidden by Only differences", async () => {
  const hours = hoursView();
  hours.record.entries = [];
  const manager = {
    people: [{ personId: hours.personId, displayName: "Cam", hours }],
    absenceKindName: () => "Holiday",
    monthly: true,
    href: () => "/hours",
  };
  const { el } = await mount({ dashboard: true, view: null, manager });
  const message = () => el.shadowRoot!.querySelector('[role="status"]')?.textContent;
  expect(message()).toBe("No differences this month.");
  expect(el.shadowRoot!.querySelector("wt-switch")).toHaveProperty("checked", true);
  el.manager = { ...manager, monthly: false };
  await el.updateComplete;
  expect(message()).toBe("No differences this period.");
  el.manager = { ...manager, onlyDifferences: false };
  await el.updateComplete;
  expect(message()).toBeUndefined();
  el.manager = { ...manager, people: [] };
  await el.updateComplete;
  expect(message()).toBe("No shifts or hours this month.");
  expect(el.shadowRoot!.querySelector("wt-switch")).toBeNull();
  el.manager = { ...manager, monthly: false, people: [] };
  await el.updateComplete;
  expect(message()).toBe("No shifts or hours this period.");
});

it("Everyone lists a rota shift before its minutes enter the Days total", async () => {
  const hours = hoursView();
  hours.record.entries = [];
  const day = hours.days[0]!;
  hours.days = [day];
  day.sessions = [];
  const shift = {
    startsAt: "2026-01-05T17:00:00Z",
    endsAt: "2026-01-05T22:00:00Z",
    startsOffsetMinutes: 60,
    endsOffsetMinutes: 60,
  };
  day.comparison = hoursDifferences({
    rota: [shift],
    ended: new Map([[shift, 0]]),
    sessions: [],
    now: Date.parse("2026-01-05T19:00:00Z"),
  })[day.date]!;
  const manager = {
    people: [{ personId: hours.personId, displayName: "Cam", hours }],
    absenceKindName: () => "Holiday",
    monthly: true,
    href: () => "/hours",
  };
  const { el } = await mount({ dashboard: true, view: null, manager });
  expect(el.shadowRoot!.querySelector('[role="status"]')?.textContent).toBe(
    "No differences this month.",
  );
  el.manager = { ...manager, onlyDifferences: false };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".rota")?.textContent).toContain("18:00–23:00");
});

it("Everyone keeps approved differences, automatic outs and requests, but not pending approval alone", async () => {
  const amy = hoursView({ personId: "a" });
  amy.record.entries = [];
  amy.days[0]!.approval = { status: "approved", digest: "signed" };
  amy.days[0]!.comparison = {
    plannedMinutes: 490,
    clockedMinutes: 480,
    shifts: [
      {
        startedAt: "2026-01-05T09:00:00Z",
        endedAt: "2026-01-05T17:00:00Z",
        plannedMinutes: 490,
        clockedMinutes: 480,
        differences: [{ kind: "late", minutes: 10 }],
      },
    ],
  };
  const ben = hoursView({ personId: "b" });
  ben.pending.items = [attendanceItem({ personId: "b", date: "2026-01-06" })];
  const cam = hoursView({ personId: "c" });
  cam.record.entries = [];
  cam.days[0]!.approval = { status: "pending", digest: "pending" };
  const manager = {
    absenceKindName: () => "Holiday",
    people: [
      { personId: "c", displayName: "Cam", hours: cam },
      { personId: "b", displayName: "Ben", hours: ben },
      { personId: "a", displayName: "Amy", hours: amy },
    ],
    href: (id: string, date: string) => `/hours/person/${id}/day/${date}`,
  };
  const { el } = await mount({ dashboard: true, view: null, manager });
  const rows = () => [...el.shadowRoot!.querySelectorAll<HTMLAnchorElement>("a[data-day]")];
  expect(rows().map((row) => row.pathname)).toEqual([
    "/hours/person/b/day/2026-01-06",
    "/hours/person/a/day/2026-01-05",
    "/hours/person/b/day/2026-01-05",
  ]);
  expect(rows()[1]!.textContent).toContain("Amy");
  expect(rows()[1]!.querySelector('wt-lozenge[tone="neutral"]')?.textContent).toContain(
    "10 min late",
  );
  expect(rows()[2]!.textContent).toContain("Clocked out automatically");
  el.style.width = "1100px";
  expect(rows()[2]!.firstElementChild!.getBoundingClientRect().height).toBe(0);
  const automatic = rows()[2]!.querySelector("wt-lozenge")!;
  const times = rows()[2]!.querySelector(".line")!.getBoundingClientRect();
  expect(automatic.getBoundingClientRect().left).toBeGreaterThan(times.right);
  expect(automatic.getBoundingClientRect().top).toBeLessThan(times.bottom);
  el.style.width = "360px";
  expect(
    automatic.getBoundingClientRect().top -
      rows()[2]!.querySelector(".line")!.getBoundingClientRect().bottom,
  ).toBe(4);
  const open = vi.fn();
  el.addEventListener("hours-day", open);
  rows()[2]!.click();
  expect(open.mock.calls[0]![0].detail).toEqual({ personId: "b", date: "2026-01-05" });
  el.manager = { ...manager, onlyDifferences: false };
  await el.updateComplete;
  expect(rows()).toHaveLength(4);
  expect(rows()[3]!.textContent).toContain("Not approved yet");
  el.manager = { ...manager, personId: "c" };
  await el.updateComplete;
  expect(rows().map((row) => row.pathname)).toEqual([
    "/hours/person/c/day/2026-01-06",
    "/hours/person/c/day/2026-01-05",
  ]);
});

it("keeps a changed closed day and requested leave without adding unchanged or future days", async () => {
  const hours = hoursView();
  const entry = hours.record.entries[0]!;
  entry.author = { kind: "manager", personId: "boss" };
  entry.closedPeriodIds = ["close"];
  entry.entry.recordedAt = "2026-01-13T10:00:00Z";
  hours.closures = [
    {
      closureId: "close",
      period: hours.period,
      clock: hours.clock,
      scheduledCloseAt: "2026-01-12T10:00:00Z",
      closedAt: "2026-01-12T10:00:00Z",
      closureHash: "hash",
      frozenWorkedMinutes: 440,
    },
  ];
  hours.record.closedPeriodImpacts = [
    {
      closureId: "close",
      personId: "p1",
      beforeWorkedMinutes: 440,
      afterWorkedMinutes: 480,
      deltaWorkedMinutes: 40,
    },
  ];
  hours.days[1]!.leave = { kind: "holiday", status: "requested" };
  hours.days.push({ date: "2026-01-07", sessions: [], workedMinutes: 0 });
  const manager = {
    people: [{ personId: "p1", displayName: "Lee", hours }],
    href: () => "/hours",
    absenceKindName: () => "Holiday",
  };
  const { el } = await mount({ view: null, manager, dashboard: true });
  const root = el.shadowRoot!;
  expect(root.querySelectorAll("[data-day]")).toHaveLength(2);
  expect(root.querySelector('[data-day="2026-01-05"]')?.textContent).toContain(
    "Changed after the close",
  );
  expect(root.querySelector('[data-day="2026-01-06"]')?.textContent).toContain(
    "Holiday waiting for approval",
  );
  expect(root.querySelector('[data-day="2026-01-06"] .minutes')?.textContent).toBe("");
  el.locale = "es-ES";
  el.manager = { ...manager };
  await el.updateComplete;
  expect
    .soft(root.querySelector('[data-day="2026-01-06"]')?.textContent)
    .toContain(hoursText("es-ES", "hours.holiday_waiting", { kind: "Holiday" }));
  el.locale = "en-GB";
  entry.effective = false;
  el.manager = { ...manager };
  await el.updateComplete;
  expect(root.querySelector('[data-day="2026-01-05"]')).toBeNull();
  entry.effective = true;
  hours.days[1]!.leave.status = "approved";
  entry.entry.eventAt = "2026-01-06T00:30:00.000Z";
  for (const shift of [hours.record.sessions[0]!, hours.days[0]!.sessions[0]!]) {
    shift.startedAt = "2026-01-05T16:30:00.000Z";
    shift.endedAt = entry.entry.eventAt;
  }
  el.manager = { ...manager };
  await el.updateComplete;
  expect(
    [...root.querySelectorAll<HTMLElement>("[data-day]")].map((row) => row.dataset.day),
  ).toEqual(["2026-01-05"]);

  entry.entry.recordedAt = entry.entry.eventAt;
  el.manager = { ...manager };
  await el.updateComplete;
  expect(root.querySelectorAll("[data-day]")).toHaveLength(0);
  hours.pending.items = [attendanceItem({ date: "2026-01-05" })];
  el.manager = { ...manager, personId: "p1" };
  await el.updateComplete;
  const mark = root.querySelector('[data-day="2026-01-05"] wt-lozenge');
  expect(mark?.getAttribute("tone")).toBe("neutral");
  expect(root.querySelectorAll("[data-day]")).toHaveLength(2);
  expect(root.querySelector('[data-day="2026-01-06"]')?.textContent).toContain("Holiday");
});

it("puts each difference beside its own shift and shows the rota time for a no-show", async () => {
  const hours = hoursView();
  hours.record.entries = [];
  const day = hours.days[0]!;
  const session = day.sessions[0]!;
  day.comparison = {
    plannedMinutes: 550,
    clockedMinutes: 480,
    shifts: [
      {
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        plannedMinutes: 490,
        clockedMinutes: 480,
        differences: [{ kind: "late", minutes: 10 }],
      },
      {
        startedAt: null,
        endedAt: null,
        rota: {
          startsAt: "2026-01-05T19:00:00Z",
          endsAt: "2026-01-05T20:00:00Z",
          startsOffsetMinutes: 60,
          endsOffsetMinutes: 60,
        },
        plannedMinutes: 60,
        clockedMinutes: 0,
        differences: [{ kind: "no-show" }],
      },
    ],
  };
  const { el } = await mountOnPhone({
    dashboard: true,
    view: null,
    manager: {
      people: [{ personId: "p1", displayName: "Lee", hours }],
      href: () => "/hours",
      absenceKindName: () => "Holiday",
    },
  });
  el.style.width = "350px";
  const row = el.shadowRoot!.querySelector<HTMLElement>("[data-day]")!;
  expect(row.innerText.replace(/\s+/g, " ")).toMatch(
    /10:00.*18:00.*10 min late.*Shift on the rota: 20:00.*21:00.*No-show/,
  );
  expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  const name = row.querySelector("span:nth-child(2) > strong")!;
  const times = row.querySelector(".line")!;
  expect(times.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    name.getBoundingClientRect().bottom,
  );
  el.style.width = "760px";
  const shift = times.getBoundingClientRect();
  const late = row.querySelector("wt-lozenge")!.getBoundingClientRect();
  expect.soft(shift.left).toBeGreaterThan(name.getBoundingClientRect().right);
  expect.soft(late.left).toBeGreaterThan(shift.right);
  expect(late.top).toBeLessThan(shift.bottom);
  el.style.width = "500px";
  expect(textLineCount(row.querySelector(".rota .range")!)).toBe(1);
  const end = session.endedAt;
  session.endedAt = "2026-01-05T12:00:00Z";
  day.sessions.push({ ...session, startedAt: "2026-01-05T13:00:00Z", endedAt: end });
  day.comparison.shifts[0]!.differences.push({ kind: "early", minutes: 20 });
  el.requestUpdate();
  await el.updateComplete;
  const lines = el.shadowRoot!.querySelectorAll(".shift");
  expect(lines[0]!.textContent).toContain("10 min late");
  expect(lines[1]!.textContent).toContain("Left 20 min early");
  day.sessions = [];
  day.leave = { kind: "holiday", status: "approved" };
  day.comparison.shifts.shift();
  el.manager = { ...el.manager!, personId: "p1" };
  await el.updateComplete;
  const leave = el.shadowRoot!.querySelector('[data-day="2026-01-05"] .facts')!;
  expect(leave.textContent?.trim()).toBe("Holiday");
  expect(getComputedStyle(leave.querySelector("small")!).fontSize).toBe("14px");
});

it("keeps unanswered questions on the work day and distinguishes who must answer", async () => {
  const hours = hoursView();
  hours.record.entries = [];
  const prompt = attendancePrompt({ personId: "p1", businessDay: "2026-01-05" });
  hours.pending.prompts = [
    prompt,
    {
      ...prompt,
      kind: "missing-times",
      automaticEntryId: null,
      workDate: "2026-01-06",
      history: [],
    },
  ];
  hours.pending.items = [attendanceItem({ date: "2026-01-05" })];
  const manager = {
    people: [{ personId: "p1", displayName: "Lee Smith", hours }],
    href: () => "/hours",
    absenceKindName: () => "",
  };
  const { el } = await mount({ dashboard: true, manager, view: null });
  const marks = (day: string) =>
    [...el.shadowRoot!.querySelectorAll(`[data-day="${day}"] wt-lozenge`)].map((mark) =>
      mark.textContent?.trim(),
    );
  expect(marks("2026-01-06")).toEqual(["Waiting for Lee"]);
  expect(marks("2026-01-05")).toEqual(["Waiting for approval"]);
  hours.pending.items[0]!.status = "waiting-worker";
  el.manager = { ...manager, personId: "p1" };
  await el.updateComplete;
  expect(marks("2026-01-05")).toEqual(["Waiting for Lee"]);
});

it("totals one person's rota through today and shows the change from the closed total", async () => {
  const hours = hoursView({ period: { start: "2026-01-01", end: "2026-02-01" } });
  hours.days[0]!.comparison = { plannedMinutes: 460, clockedMinutes: 480, shifts: [] };
  hours.days[1]!.comparison = { plannedMinutes: 60, clockedMinutes: 0, shifts: [] };
  hours.days.push({
    date: "2026-01-07",
    sessions: [],
    workedMinutes: 0,
    comparison: { plannedMinutes: 120, clockedMinutes: 0, shifts: [] },
  });
  const manager = {
    people: [{ personId: "p1", displayName: "Lee", hours }],
    href: () => "/hours",
    absenceKindName: () => "Holiday",
    monthly: true,
  };
  const { el } = await mount({ view: null, manager, dashboard: true });
  const totals = () => el.shadowRoot!.querySelector("wt-amount-block");
  expect(totals()).toBeNull();
  el.manager = { ...manager, personId: "p1" };
  await el.updateComplete;
  expect(totals()?.querySelector("[data-total]")?.textContent).toBe("8 h");
  expect(totals()?.textContent).toContain("Worked this month");
  expect(totals()?.textContent).toContain("Shifts on the rota so far: 8 h 40 min");

  hours.businessDay = "2026-02-05";
  for (const [before, expected] of [
    [440, "At the close: 7 h 20 min (40 min added since)"],
    [495, "At the close: 8 h 15 min (15 min removed since)"],
  ] as const) {
    hours.record.closedPeriodImpacts = [
      {
        closureId: "close",
        personId: "p1",
        beforeWorkedMinutes: before,
        afterWorkedMinutes: 480,
        deltaWorkedMinutes: 480 - before,
      },
    ];
    el.manager = { ...manager, personId: "p1" };
    await el.updateComplete;
    expect(totals()?.textContent).toContain("Shifts on the rota: 10 h 40 min");
    expect(totals()?.textContent).toContain(expected);
  }
});

it("distinguishes a zero-minute shift from a day off or a shift still in progress", async () => {
  const hours = hoursView();
  const day = hours.days[0]!;
  day.workedMinutes = 0;
  day.sessions[0]!.endedAt = day.sessions[0]!.startedAt;
  const manager = {
    personId: "p1",
    people: [{ personId: "p1", displayName: "Lee", hours }],
    href: () => "/hours",
    absenceKindName: () => "Holiday",
  };
  const { el } = await mount({ dashboard: true, manager, view: null });
  const minutes = () => [...el.shadowRoot!.querySelectorAll(".minutes")].map((n) => n.textContent);
  expect(minutes()).toEqual(["", "0 min"]);
  const start = { ...hours.record.entries[0]!.entry, entryKind: "in" as const };
  day.sessions = [];
  hours.openShifts = [{ start, breakStart: null }];
  day.comparison = {
    plannedMinutes: 60,
    clockedMinutes: 0,
    shifts: [
      {
        startedAt: start.eventAt,
        endedAt: null,
        plannedMinutes: 60,
        clockedMinutes: 0,
        differences: [{ kind: "late", minutes: 25 }],
      },
    ],
  };
  el.style.width = "360px";
  el.manager = { ...manager, time: () => "10:00" };
  await el.updateComplete;
  expect(minutes()).toEqual(["", ""]);
  const open = el.shadowRoot!.querySelector("[data-open-shift]")!;
  const range = document.createRange();
  range.setStartBefore(open.querySelector("time")!);
  range.setEndBefore(open.querySelector("wt-lozenge")!);
  expect(range.getBoundingClientRect().height).toBeLessThan(30);
  expect(el.shadowRoot!.querySelector("[data-open-shift]")?.textContent).toContain("25 min late");
  expect(
    [...el.shadowRoot!.querySelectorAll("[data-open-shift] wt-lozenge")].map(
      (mark) => mark.textContent,
    ),
  ).toEqual(["Working now", "25 min late"]);
});

it.each([
  ["hours-retry-response", "[data-retry-response]", { canRetry: true }],
  ["hours-refresh", "[data-first-read-retry]", { view: null }],
  ["hours-refresh", "[data-check-hours-response]", { actionFailure: true }],
] as const)("sends %s once from %s", async (type, selector, props) => {
  const { el } = await mount({ error: "Not sure that was saved.", ...props });
  const sent: string[] = [];
  for (const name of ["hours-retry-response", "hours-refresh"])
    el.addEventListener(name, (event) => sent.push(event.type));
  await userEvent.click(el.shadowRoot!.querySelector(selector)!);
  expect(sent).toEqual([type]);
});
