import { afterEach, expect, it, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import {
  cleanup,
  loadPhoneFont,
  mount as mountHost,
  PHONE_FONT,
} from "@waitron/ui/src/test-helpers.js";
import type {
  AttendanceDayView,
  AttendanceLookups,
  AttendanceManagerQueue,
  CorrectionItem,
} from "../attendance-contract.js";
import { attendanceEntry, attendanceItem } from "../../test/attendance-questions.js";
import { formatDuration } from "@waitron/shared";
import {
  HoursApprovalQueue,
  approvalCount,
  currentItem,
  finishedDayCurrent,
  firstName,
  onApprovalEvents,
  personName,
  proposalCommand,
  requestedTimes,
  settleCommand,
} from "./hours-approval-queue.js";
import { hoursText, type hoursViewSpanish } from "./strings.js";
import { TEXT_130_SHEET } from "@waitron/ui/test/venue-theme-fixture.js";

afterEach(cleanup);

const other = { personId: "worker", date: "2026-10-13", digest: "A".repeat(64) };
const own = { personId: "p1", date: "2026-10-12", digest: "B".repeat(64) };
const times = [
  { kind: "in", at: "2026-10-13T08:00:00.000Z", offsetMinutes: 120, automatic: false },
  { kind: "out", at: "2026-10-13T15:00:00.000Z", offsetMinutes: 120, automatic: true },
] as const;
const comparison = {
  clocked: { times: [times[0], { ...times[1], automatic: false }], minutes: [420] },
  requested: {
    times: [times[0], { ...times[1], automatic: false, at: "2026-10-13T16:00:00Z" }],
    minutes: [480],
  },
  worker: {
    times: [times[0], { ...times[1], automatic: false, at: "2026-10-13T23:15:00Z" }],
    minutes: [915],
  },
  rota: [],
};
const requested = attendanceItem({
  id: "request",
  date: other.date,
  direction: "worker_request",
  status: "waiting-manager",
  changes: [
    { target: { entryId: "original-out" }, at: "2026-10-13T23:15:00.000Z", offsetMinutes: 120 },
  ],
});
const disputed = attendanceItem({
  id: "disputed",
  comparison,
  date: other.date,
  status: "disputed",
  workerVersion: { changes: requested.changes },
  responseEntryIds: ["disagreed"],
  history: [
    requested.history[0]!,
    attendanceEntry({
      entryId: "disagreed",
      entryKind: "correction",
      correctionStatus: "disputed",
      correctionReason: "I closed the bar.",
    }),
  ],
});
const lookups = (canSelfApprove = false): AttendanceLookups => ({
  viewer: { personId: "p1", canSelfApprove },
  people: [
    { personId: "worker", displayName: "Javier Torres" },
    { personId: "p1", displayName: "Marta Ruiz" },
    { personId: "colleague", displayName: "Ana Rivero" },
  ],
});

async function mount(
  queue: AttendanceManagerQueue | null,
  props: Partial<HoursApprovalQueue> = {},
  canSelfApprove = false,
) {
  const el = (await mountHost(
    "<workforce-hours-approval-queue></workforce-hours-approval-queue>",
  )) as HoursApprovalQueue;
  Object.assign(el, { personId: "p1", queue, lookups: lookups(canSelfApprove), ...props });
  await el.updateComplete;
  return { el, root: el.shadowRoot! };
}

const labels = (root: ShadowRoot) =>
  [...root.querySelectorAll("wt-button")].map((button) => button.textContent?.trim());

it("interleaves disputed hours by date on Dashboard and keeps ineligible days out of the count", async () => {
  const { root } = await mount(
    {
      items: [requested, { ...disputed, date: "2026-10-11", personId: "colleague" }],
      finishedDays: [
        { ...other, times: [...times] },
        { ...own, times: [] },
      ],
    },
    { dashboard: true },
  );
  const cards = root.querySelectorAll("article");
  expect(cards[0]!.querySelectorAll("wt-lozenge[tone=warning]")).toHaveLength(1);
  expect(cards[0]!.querySelector("wt-lozenge[tone=warning]")?.textContent).toBe("Disputed");
  expect(cards[1]!.textContent).toContain("Javier Torres");
  expect(root.querySelector(".finished li")?.textContent).toContain("Marta Ruiz");
  expect([...root.querySelectorAll("wt-count-badge")].map((b) => b.count)).toEqual([2, 1]);
});

it.each([true, false])(
  "keeps individual reviews first and outside the batch (dashboard %s)",
  async (dashboard) => {
    const ordinary = { ...other, date: "2026-10-10", times: [...times] };
    const longer = { ...other, times: [...times], reviewDifferenceMinutes: 75 };
    const shorter = {
      ...other,
      date: "2026-10-11",
      times: [...times],
      reviewDifferenceMinutes: -60,
    };
    const zero = { ...own, times: [], workedMinutes: 0, reviewDifferenceMinutes: 0 };
    const reviews = [longer, zero, shorter];
    const { el, root } = await mount(
      { items: [], finishedDays: [ordinary, ...reviews] },
      { dashboard },
      true,
    );
    expect(
      [...root.querySelectorAll<HTMLTimeElement>(".finished time")].map((t) => t.dateTime),
    ).toEqual([shorter.date, zero.date, longer.date, ordinary.date]);
    expect(
      [...root.querySelectorAll('.finished wt-lozenge[tone="warning"]')].map((l) =>
        l.textContent?.trim(),
      ),
    ).toEqual(["1 h shorter than the rota", "1 h 15 min longer than the rota"]);
    expect(root.querySelector(".finished li:nth-child(2)")?.textContent).toContain("0 min");
    if (dashboard)
      expect(root.querySelector("#finished")?.getAttribute("aria-label")).toMatch(/, 4$/);
    const batch = root.querySelector<HTMLElement>("[data-approve-all]")!;
    expect(batch.textContent?.trim()).toBe("Approve the other one");
    expect(batch.previousElementSibling?.querySelectorAll("li")).toHaveLength(3);
    expect(batch.nextElementSibling?.querySelectorAll("li")).toHaveLength(1);
    el.style.width = "960px";
    const ordinaryRow = batch.nextElementSibling!;
    const top = (selector: string) =>
      ordinaryRow.querySelector(selector)!.getBoundingClientRect().top;
    expect.soft(Math.abs(top("time") - top("[data-approval-name]"))).toBeLessThan(4);
    expect
      .soft(
        Math.abs(
          batch.getBoundingClientRect().right - batch.parentElement!.getBoundingClientRect().right,
        ),
      )
      .toBeLessThan(2);
    const approved = vi.fn();
    el.addEventListener("hours-approval-approve-days", approved);
    await userEvent.click(batch);
    expect(approved.mock.calls[0]![0].detail.days).toEqual([ordinary]);
    el.queue = {
      items: [],
      finishedDays: [...reviews, ordinary, { ...ordinary, date: "2026-10-09" }],
    };
    await el.updateComplete;
    expect(root.querySelector("[data-approve-all]")?.textContent?.trim()).toBe(
      "Approve the other 2",
    );
    expect(
      [...root.querySelectorAll<HTMLTimeElement>(".finished time")]
        .slice(-2)
        .map((t) => t.dateTime),
    ).toEqual(dashboard ? ["2026-10-09", ordinary.date] : [ordinary.date, "2026-10-09"]);
    el.queue = { items: [], finishedDays: reviews };
    await el.updateComplete;
    expect(root.querySelector("[data-approve-all]")).toBeNull();
  },
);

it("shows each finished day's worked total and offers only the eligible days to approve", async () => {
  const queue = {
    items: [],
    finishedDays: [
      { ...other, times: [...times], workedMinutes: 420, breakMinutes: 15 },
      { ...own, times: [...times] },
    ],
  };
  const { el, root } = await mount(queue);
  expect(root.textContent).toContain("Javier Torres");
  expect(root.textContent).toContain("Marta Ruiz");
  const worked = root.querySelector("[data-worked]")!;
  expect(worked.querySelector<HTMLElement>('[aria-hidden="true"]')?.innerText).toBe("7 h");
  expect(worked.textContent).toContain("7 hours");
  await expect.element(page.getByRole("button", { name: /Edit.*Javier.*7 hours/ })).toBeVisible();
  expect(root.textContent).toContain("You don’t have permission to approve your own hours.");
  expect(root.querySelector("[data-approve-all]")?.textContent?.trim()).toBe("Approve");
  expect(approvalCount("p1", lookups(), queue)).toBe(1);

  const approved = vi.fn();
  el.addEventListener("hours-approval-approve-days", approved);
  await userEvent.click(root.querySelector<HTMLElement>("[data-approve-all]")!);
  expect(approved).toHaveBeenCalledOnce();
  expect((approved.mock.calls[0]![0] as CustomEvent).detail).toEqual({
    days: [queue.finishedDays[0]],
  });

  el.queue = { items: [], finishedDays: [{ ...own, times: [...times] }] };
  await el.updateComplete;
  expect(root.textContent).not.toContain("Javier Torres");
  expect(root.querySelector("[data-approve-all]")).toBeNull();
});

it("opens a finished day of another person but not the manager's own", async () => {
  const { el, root } = await mount({
    items: [],
    finishedDays: [
      { ...other, times: [...times], workedMinutes: 420 },
      { ...own, times: [...times] },
    ],
  });
  const edit = vi.fn();
  el.addEventListener("hours-approval-edit", edit);
  expect(root.querySelectorAll("[data-edit-day]")).toHaveLength(1);
  const button = page.getByRole("button", { name: /Edit.*Javier/ });
  await expect.element(button).toBeVisible();
  expect(root.querySelector("[data-edit-day]")?.shadowRoot?.querySelector("a")).toBeNull();
  (button.element() as HTMLElement).focus();
  await userEvent.keyboard(" ");
  expect((edit.mock.calls[0]![0] as CustomEvent).detail).toEqual({
    personId: other.personId,
    date: other.date,
  });
});

it("uses the large text-coloured row chevron on the dashboard", async () => {
  const { root } = await mount(
    { items: [], finishedDays: [{ ...other, times: [...times] }] },
    { dashboard: true, finishedDayHref: () => "/time-corrections/person/worker/day/2026-10-13" },
  );
  const row = root.querySelector("[data-edit-day]")!;
  const chevron = row.querySelector("wt-icon")!;
  expect(chevron.size).toBe("lg");
  expect(getComputedStyle(chevron).color).toBe(
    getComputedStyle(row.querySelector("strong")!).color,
  );
});

it.each(["finished day", "request"])("leaves modified %s clicks alone", async (source) => {
  const address = "/time-corrections/person/worker/day/2026-10-13";
  const props = {
    dashboard: true,
    finishedDayHref: () => address,
    requestEditHref: () => `${address}/request/request`,
  };
  const { el, root } = await mount(
    source === "request"
      ? { items: [requested], finishedDays: [] }
      : { items: [], finishedDays: [{ ...other, times: [...times] }] },
    props,
  );
  const edit = vi.fn();
  el.addEventListener("hours-approval-edit", edit);
  const button =
    source === "request"
      ? [...root.querySelectorAll("wt-button")].find(
          (candidate) => candidate.textContent?.trim() === "Edit",
        )!
      : root.querySelector<HTMLElement>("[data-edit-day]")!;
  await expect
    .poll(() => button.shadowRoot?.querySelector("a[href]")?.getAttribute("href"))
    .toBe(source === "request" ? `${address}/request/request` : address);
  const link = button.shadowRoot!.querySelector("a[href]")!;
  const defaultAllowed = vi.fn();
  el.addEventListener("click", (event) => {
    defaultAllowed(!event.defaultPrevented);
    event.preventDefault();
  });
  link.dispatchEvent(
    new MouseEvent("click", {
      bubbles: true,
      composed: true,
      cancelable: true,
      ctrlKey: true,
    }),
  );
  expect(defaultAllowed).toHaveBeenCalledWith(true);
  expect(edit).not.toHaveBeenCalled();
});

it("identifies the automatic time as the old time on a request", async () => {
  const { root } = await mount({
    items: [
      {
        ...requested,
        changes: [
          { target: { entryId: "original-out" }, at: "2026-10-13T21:15:00Z", offsetMinutes: 120 },
        ],
        comparison: {
          ...comparison,
          clocked: {
            times: [times[0], { ...times[1], at: "2026-10-13T21:48:00Z" }],
            minutes: [828],
          },
        },
        history: [attendanceEntry({ entryId: "original-out", eventAt: "2026-10-13T21:48:00Z" })],
      },
    ],
    finishedDays: [],
  });
  const card = root.querySelector("article")!;
  const change = card.querySelectorAll("dd")[1]!.querySelector("p")!;
  const note = change.querySelector("span")!;
  expect(note.textContent).toContain("(23:48 added by Waitron)");
  expect(getComputedStyle(note).color).toBe(getComputedStyle(change).color);
  expect(card.textContent).toContain(`“${requested.reason}”`);
});

it("labels each side of a dispute with the person who gave that time", async () => {
  const { root } = await mount({
    items: [
      { ...disputed, requestedByPersonId: "p1" },
      { ...disputed, id: "colleague-dispute", requestedByPersonId: "colleague" },
      { ...disputed, id: "unknown-dispute", requestedByPersonId: "gone" },
    ],
    finishedDays: [],
  });
  const [ownCard, colleagueCard, unknownCard] = root.querySelectorAll("article");
  expect([...ownCard!.querySelectorAll("dt")].map((label) => label.textContent?.trim())).toEqual([
    "Clocked",
    "You proposed",
    "Javier says",
    "Rota",
  ]);
  expect(colleagueCard!.querySelectorAll("dt")[1]?.textContent?.trim()).toBe("Ana proposed");
  expect(unknownCard!.querySelectorAll("dt")[1]?.textContent?.trim()).toBe("A manager proposed");
  const [clock, proposal, worker, rota] = ownCard!.querySelectorAll("dd");
  expect(clock!.textContent).toContain("10:00–17:00 · 7 h");
  expect(proposal!.querySelector("p")!.innerText).toBe("10:00–18:00 · 8 h");
  expect(ownCard!.querySelector("dd strong")).toBeNull();
  expect(proposal!.textContent).toContain(`“${disputed.reason}”`);
  expect(getComputedStyle(proposal!.querySelector("p:last-child")!).color).toBe(
    getComputedStyle(proposal!).color,
  );
  expect(worker!.textContent).toContain("10:00–01:15 (+1) · 15 h 15 min");
  const parts = worker!.querySelectorAll("p:first-child > *");
  expect([...parts].map((part) => part.textContent)).toEqual(["10:00–01:15 (+1)", "15 h 15 min"]);
  for (const part of parts) expect(getComputedStyle(part).whiteSpace).toBe("nowrap");
  const details = ownCard!.querySelector("dl")!;
  expect(getComputedStyle(details).marginBlockEnd).toBe("0px");
  expect(getComputedStyle(details).rowGap).toBe("4px");
  expect(getComputedStyle(ownCard!).rowGap).toBe("12px");
  expect(worker!.textContent).toContain("“I closed the bar.”");
  expect(rota!.textContent).toBe("No shift");
  expect(ownCard!.textContent).not.toContain("Both versions stay on the record.");
  expect(root.querySelector("#disputed")?.textContent).toBe("Disputed · 3");
});

it("keeps a same-day finished day’s times together and keeps both notes visible at phone width", async () => {
  const size = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(320, 844);
  try {
    const { el, root } = await mount({
      items: [],
      finishedDays: [
        {
          ...other,
          times: [
            times[0],
            { ...times[1], at: "2026-10-13T12:00:00Z", automatic: false },
            { ...times[0], at: "2026-10-13T16:00:00Z" },
            { ...times[1], at: "2026-10-13T21:45:00Z" },
          ],
          workedMinutes: 570,
          breakMinutes: 15,
        },
      ],
    });
    const row = root.querySelector(".day-facts")!;
    expect(row.querySelector("time")?.textContent).toBe("Tue 13 Oct");
    for (const times of ["10:00–14:00", "18:00–23:45"]) {
      const range = page.getByText(times, { exact: true });
      await expect.element(range).toBeVisible();
      expect(new Set([...range.element().getClientRects()].map((rect) => rect.top)).size).toBe(1);
    }
    const list = row.closest("ul")!.getBoundingClientRect();
    const frame = el.getBoundingClientRect();
    expect(list.left).toBe(frame.left);
    expect(list.right).toBe(frame.right);
    expect(row.closest("li")!.getBoundingClientRect().height).toBeGreaterThanOrEqual(48);
    expect(row.querySelector("small")?.textContent).toMatch(
      /Break 15 min\s*·\s*Clocked out automatically/,
    );
    const button = root.querySelector("[data-approve-all]")!.shadowRoot!.querySelector("button")!;
    expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const reference = document.createElement("span");
    reference.style.color = "var(--wt-color-primary-text)";
    row.append(reference);
    expect(getComputedStyle(button).color).toBe(getComputedStyle(reference).color);
  } finally {
    await page.viewport(size.width, size.height);
  }
});

it.each([
  { width: 390, dashboard: false },
  { width: 1024, dashboard: false },
  { width: 390, dashboard: true },
  { width: 1440, dashboard: true },
])(
  "lines up the worked totals of rows with and without a chevron at $width px (dashboard: $dashboard)",
  async ({ width, dashboard }) => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 844);
    try {
      const { root } = await mount(
        {
          items: [],
          finishedDays: [
            { ...other, times: [...times], workedMinutes: 420, breakMinutes: 0 },
            { ...own, times: [...times], workedMinutes: 450, breakMinutes: 30 },
            { ...other, date: "2026-10-11", times: [...times], workedMinutes: 420 },
          ],
        },
        { dashboard },
      );
      const rows = [...root.querySelectorAll(".finished li")];
      expect(rows.map((row) => row.querySelector("[data-edit-day]") !== null)).toEqual([
        true,
        false,
        true,
      ]);
      const rights = rows.map(
        (row) => row.querySelector("[data-worked]")!.getBoundingClientRect().right,
      );
      expect(new Set(rights).size).toBe(1);
    } finally {
      await page.viewport(size.width, size.height);
    }
  },
);

const longNames: AttendanceLookups = {
  viewer: { personId: "p1", canSelfApprove: false },
  people: [
    { personId: "worker", displayName: "Lucia Fernandez" },
    { personId: "colleague", displayName: "Ana Rivero" },
    { personId: "manager", displayName: "Administrator" },
    { personId: "p1", displayName: "Marta Ruiz" },
  ],
};
function lineCount(element: Element): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return new Set(
    [...range.getClientRects()]
      .filter((rect) => rect.width > 0)
      .map((rect) => Math.round(rect.top)),
  ).size;
}

it.each([
  { width: 1024, dashboard: false },
  { width: 1440, dashboard: true },
])(
  "keeps names and dispute labels on one line at $width px (dashboard: $dashboard)",
  async ({ width, dashboard }) => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 844);
    try {
      const { el, root } = await mount(
        {
          items: [disputed],
          finishedDays: [
            { ...other, times: [...times], workedMinutes: 420 },
            { ...other, personId: "colleague", times: [...times], workedMinutes: 420 },
          ],
        },
        { dashboard, lookups: longNames },
      );
      if (dashboard) el.style.maxInlineSize = "760px";
      await el.updateComplete;
      const names = [...root.querySelectorAll(".finished strong:not([data-worked])")];
      expect(names.map((name) => name.textContent)).toEqual(["Lucia Fernandez", "Ana Rivero"]);
      expect(names.map(lineCount)).toEqual([1, 1]);
      const days = [...root.querySelectorAll(".finished .day-facts > span:not(.spoken-duration)")];
      expect(new Set(days.map((day) => day.getBoundingClientRect().left)).size).toBe(1);
      const labels = [...root.querySelectorAll("article dt")];
      expect(labels.map((label) => label.textContent!.trim())).toEqual([
        "Clocked",
        "Administrator proposed",
        "Lucia says",
        "Rota",
      ]);
      expect(labels.map(lineCount)).toEqual([1, 1, 1, 1]);
    } finally {
      await page.viewport(size.width, size.height);
    }
  },
);

it.each(["till", "dashboard"])(
  "keeps the own-hours refusal clear of the row divider on the %s",
  async (app) => {
    const { root } = await mount(
      {
        items: [],
        finishedDays: [
          { ...own, times: [...times], workedMinutes: 450 },
          { ...other, times: [...times], workedMinutes: 420 },
        ],
      },
      { dashboard: app === "dashboard" },
    );
    const row = root.querySelector(".finished li")!;
    const refusal = row.querySelector(":scope > p")!;
    expect(refusal.textContent).toContain("You don’t have permission to approve your own hours.");
    const text = document.createRange();
    text.selectNodeContents(refusal);
    const facts = getComputedStyle(row.querySelector(".day-facts")!);
    const divider = row.nextElementSibling!.getBoundingClientRect().top;
    expect(divider - text.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(
      parseFloat(facts.paddingInlineEnd),
    );
  },
);

it.each<{ label: string; item: CorrectionItem; canSelfApprove?: boolean; buttons: string[] }>([
  {
    label: "another worker's request",
    item: requested,
    buttons: ["Edit", "Decline", "Approve"],
  },
  {
    label: "a request not ready to apply",
    item: { ...requested, readyToApply: false },
    buttons: ["Edit", "Decline"],
  },
  {
    label: "a dispute with the worker's time",
    item: disputed,
    buttons: [
      "Keep as clocked, 10:00–17:00",
      "Take Javier’s hours, 10:00–01:15 (+1)",
      "Propose other hours to Javier…",
    ],
  },
  {
    label: "a dispute without the worker's time",
    item: { ...disputed, workerVersion: undefined },
    buttons: ["Keep as clocked, 10:00–17:00", "Propose other hours to Javier…"],
  },
  {
    label: "the manager's own request",
    item: { ...requested, personId: own.personId },
    buttons: [],
  },
  {
    label: "an administrator's own request",
    item: { ...requested, personId: own.personId },
    canSelfApprove: true,
    buttons: ["Approve"],
  },
  {
    label: "the manager's own dispute",
    item: { ...disputed, personId: own.personId },
    buttons: [],
  },
])("offers $buttons on $label", async ({ item, canSelfApprove, buttons }) => {
  const { root } = await mount({ items: [item], finishedDays: [] }, {}, canSelfApprove);
  expect(labels(root)).toEqual(buttons);
  expect(root.querySelector("[data-approve-request]") !== null).toBe(
    buttons.includes("Approve") || buttons.includes("Take Javier’s hours, 10:00–01:15 (+1)"),
  );
});

it("an administrator may approve their own request but has no button to decline it", async () => {
  const { root } = await mount(
    { items: [{ ...requested, personId: own.personId }], finishedDays: [] },
    {},
    true,
  );
  expect(root.querySelector("[data-approve-request]")).not.toBeNull();
  expect(labels(root)).not.toContain("Decline");
  expect(root.textContent).not.toContain("Edit");
});

it("does not show or count a correction that waits for the worker", async () => {
  const waiting = attendanceItem({ status: "waiting-worker" });
  const queue = { items: [waiting], finishedDays: [] };
  const { root } = await mount(queue, { dashboard: true });
  expect(root.querySelector("article")).toBeNull();
  expect(root.querySelector("[data-finished-days]")).toBeNull();
  expect(root.querySelector("h2")).toBeNull();
  expect(root.querySelector("ul.finished")).toBeNull();
  expect(approvalCount("p1", lookups(), queue)).toBe(0);
  expect(
    approvalCount("p1", lookups(), {
      items: [requested, { ...disputed, workerVersion: undefined }, waiting],
      finishedDays: [],
    }),
  ).toBe(2);
});

it("offers only distinct finished choices and can count an empty day as zero", async () => {
  const empty = { times: [], minutes: [] };
  const open = { times: [times[0]], minutes: [] };
  const propose = "Propose other hours to Javier…";
  const take = "Take Javier’s hours, 10:00–01:15 (+1)";
  const { root } = await mount({
    items: [
      { ...disputed, comparison: { ...comparison, clocked: empty } },
      {
        ...disputed,
        id: "none",
        workerVersion: undefined,
        comparison: { ...comparison, clocked: empty, worker: undefined },
      },
      { ...disputed, id: "open", comparison: { ...comparison, clocked: open } },
      { ...disputed, id: "both-open", comparison: { ...comparison, clocked: open, worker: open } },
      { ...disputed, id: "same", comparison: { ...comparison, worker: comparison.clocked } },
    ],
    finishedDays: [],
  });
  expect(labels(root)).toEqual([
    "Count no hours",
    take,
    propose,
    "Count no hours",
    propose,
    take,
    propose,
    propose,
    "Keep as clocked, 10:00–17:00",
    propose,
  ]);
});

it.each(["en-GB", "es-ES"])(
  "fills the phone card and keeps an overnight choice on one line in %s",
  async (locale) => {
    const size = { width: innerWidth, height: innerHeight };
    await page.viewport(390, 844);
    try {
      const { root } = await mount({ items: [disputed], finishedDays: [] }, { locale });
      const take = root.querySelector("[data-approve-request]")!;
      expect(take.getBoundingClientRect().width).toBe(
        root.querySelector("article dl")!.getBoundingClientRect().width,
      );
      const range = document.createRange();
      const text = document.createTreeWalker(take, NodeFilter.SHOW_TEXT);
      while (text.nextNode()) {
        const start = text.currentNode.textContent!.indexOf("10:00");
        if (start < 0) continue;
        range.setStart(text.currentNode, start);
        range.setEnd(text.currentNode, text.currentNode.textContent!.length);
        break;
      }
      expect(new Set([...range.getClientRects()].map((rect) => rect.top)).size).toBe(1);
    } finally {
      await page.viewport(size.width, size.height);
    }
  },
);

it("uses totals on both buttons when one day contains two shifts", async () => {
  const split = {
    times: [
      times[0],
      { ...times[1], at: "2026-10-13T10:00:00Z" },
      { ...times[0], at: "2026-10-13T11:00:00Z" },
      times[1],
    ],
    minutes: [120, 240],
  };
  const { root } = await mount({
    items: [{ ...disputed, comparison: { ...comparison, clocked: split } }],
    finishedDays: [],
  });
  expect(labels(root)).toEqual([
    "Keep as clocked, 6 h",
    "Take Javier’s hours, 15 h 15 min",
    "Propose other hours to Javier…",
  ]);
});

it("shows totals when only a break differs", async () => {
  const worker = {
    times: [
      times[0],
      { ...times[0], kind: "break_start" as const, at: "2026-10-13T10:00:00Z" },
      { ...times[0], kind: "break_end" as const, at: "2026-10-13T10:15:00Z" },
      times[1],
    ],
    minutes: [405],
  };
  const { root } = await mount({
    items: [{ ...disputed, comparison: { ...comparison, worker } }],
    finishedDays: [],
  });
  expect(labels(root)).toEqual([
    "Keep as clocked, 7 h",
    "Take Javier’s hours, 6 h 45 min",
    "Propose other hours to Javier…",
  ]);
});

it("sends each decision and edit as an event naming the item", async () => {
  const { el, root } = await mount({ items: [requested, disputed], finishedDays: [] });
  const settle = vi.fn();
  const edit = vi.fn();
  el.addEventListener("hours-approval-settle", settle);
  el.addEventListener("hours-approval-edit", edit);
  const button = (label: string, index = 0) =>
    [...root.querySelectorAll<HTMLElement>("wt-button")].filter(
      (b) => b.textContent?.trim() === label,
    )[index]!;
  await userEvent.click(button("Approve"));
  await userEvent.click(button("Decline"));
  await userEvent.click(button("Take Javier’s hours, 10:00–01:15 (+1)"));
  await userEvent.click(button("Keep as clocked, 10:00–17:00"));
  await userEvent.click(button("Propose other hours to Javier…"));
  expect(settle.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
    { item: requested, action: "approve" },
    { item: requested, action: "decline" },
    { item: disputed, action: "approve" },
    { item: disputed, action: "keep" },
  ]);
  expect((edit.mock.calls[0]![0] as CustomEvent).detail).toEqual({
    personId: other.personId,
    date: other.date,
    item: disputed,
  });
  expect(root.querySelector("#asked")?.textContent).toBe("Asked to change · 1");
});

it("blocks every action while busy, reading or awaiting an answer", async () => {
  for (const props of [
    { busy: true },
    { reading: true },
    { recovery: "retry" as const },
    { recovery: "uncertain" as const },
  ]) {
    const { root } = await mount(
      { items: [requested], finishedDays: [{ ...other, times: [...times] }] },
      props,
    );
    const buttons = [...root.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("wt-button")];
    const actions = buttons.filter(
      (b) => !["Retry response", "Retry read"].includes(b.textContent!.trim()),
    );
    expect(actions.length).toBeGreaterThan(0);
    expect(actions.every((b) => b.disabled)).toBe(true);
    cleanup();
  }
});

it("holds Approve all disabled while the queue's read has failed, leaving the per-card actions", async () => {
  const { root } = await mount(
    { items: [requested], finishedDays: [{ ...other, times: [...times] }] },
    { readError: "Could not read the hours to approve." },
  );
  const approveAll = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-approve-all]");
  expect(approveAll?.disabled).toBe(true);
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-approve-request]")?.disabled,
  ).toBe(false);
});

it("shows reading, refusal and retry lines and asks the app to read or send again", async () => {
  const { el, root } = await mount(null, { reading: true, dashboard: true });
  await expect.poll(() => root.querySelector(".list .read-list-shapes")).not.toBeNull();
  expect(root.querySelector(".list > p[role=status]")).toBeNull();
  expect(root.querySelector(".list")?.getAttribute("aria-busy")).toBe("true");
  expect(root.querySelector("[data-finished-days]")).toBeNull();
  const refresh = vi.fn();
  const retry = vi.fn();
  el.addEventListener("retry-attendance", refresh);
  el.addEventListener("retry-attendance-command", retry);
  Object.assign(el, { reading: false, readError: "Could not read the hours to approve." });
  await el.updateComplete;
  expect(root.querySelector(".read-list-shapes")).toBeNull();
  expect(root.querySelector("[role=alert]")?.textContent?.trim()).toBe(
    "Could not read the hours to approve.",
  );
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  expect(refresh).toHaveBeenCalledOnce();
  el.busy = true;
  await el.updateComplete;
  root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  expect(refresh).toHaveBeenCalledOnce();
  el.busy = false;

  Object.assign(el, {
    readError: "",
    queue: { items: [requested], finishedDays: [] },
    actionError: "Could not confirm the change.",
    recovery: "retry",
  });
  await el.updateComplete;
  expect(root.querySelector("[role=alert]")?.textContent).toBe("Could not confirm the change.");
  await page.getByRole("button", { name: "Retry response" }).click();
  expect(retry).toHaveBeenCalledOnce();
  el.busy = true;
  await el.updateComplete;
  expect(
    [...root.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("wt-button")].find(
      (b) => b.textContent?.trim() === "Retry response",
    )?.disabled,
  ).toBe(true);
});

it("speaks Spanish when the app's locale is Spanish", async () => {
  const { root } = await mount(
    {
      items: [requested, disputed],
      finishedDays: [
        { ...other, times: [...times], workedMinutes: 420 },
        { ...own, times: [...times] },
      ],
    },
    { locale: "es-ES" },
  );
  const es = (key: keyof typeof hoursViewSpanish, values?: Record<string, string>) =>
    hoursText("es-ES", key, values);
  expect(es("hours.asked")).not.toBe(hoursText("en-GB", "hours.asked"));
  expect(root.querySelector("#asked")?.textContent).toBe(`${es("hours.asked")} · 1`);
  expect(root.querySelector("#disputed")?.textContent).toBe(`${es("hours.disputed")} · 1`);
  expect(root.querySelector("#finished")?.textContent).toBe(`${es("hours.finished")} · 2`);
  expect(labels(root)).toEqual(
    expect.arrayContaining([
      es("hours.approve"),
      es("hours.decline"),
      es("hours.edit"),
      es("hours.take_worker_time", { name: "Javier", hours: "10:00–01:15 (+1)" }),
    ]),
  );
  expect(root.querySelector("[data-approve-all]")?.textContent?.trim()).toBe(es("hours.approve"));
  expect(root.textContent).toContain(es("hours.dispute_worker_says", { name: "Javier" }));
  expect(root.textContent).toContain(es("hours.manager_proposed"));
  expect(root.textContent).toContain(es("hours.cannot_approve_own"));
  expect(root.querySelector("[data-worked] .spoken-duration")?.textContent).toBe(
    formatDuration(420 * 60_000, "es-ES"),
  );
});

it("shows and announces a finished day's zero total in minutes", async () => {
  const { root } = await mount({
    items: [],
    finishedDays: [{ ...other, times: [], workedMinutes: 0 }],
  });
  const worked = root.querySelector("[data-worked]")!;
  expect(worked.querySelector<HTMLElement>('[aria-hidden="true"]')?.innerText).toBe("0 min");
  const editDay = page.getByRole("button", { name: /Edit.*Javier/ });
  await expect.element(editDay, { timeout: 1000 }).toHaveAccessibleName(/ 0 minutes$/);
});

it("names added times, unknown entries and unknown people plainly", async () => {
  const { root } = await mount({
    items: [
      attendanceItem({
        id: "missing",
        comparison: {
          ...comparison,
          requested: {
            times: [{ ...times[0], kind: "break_start", at: "2026-10-13T10:00:00Z" }],
            minutes: [],
          },
        },
        personId: "stranger",
        status: "waiting-manager",
        changes: [
          {
            target: { missingKind: "break_start" },
            at: "2026-10-13T10:00:00Z",
            offsetMinutes: 120,
          },
          { target: { entryId: "unknown" }, at: "2026-10-13T11:00:00Z", offsetMinutes: 120 },
        ],
      }),
      { ...disputed, workerVersion: undefined, comparison: { ...comparison, worker: undefined } },
      { ...disputed, id: "silent", responseEntryIds: [] },
    ],
    finishedDays: [
      { ...other, times: [times[0], { ...times[1], automatic: false }], workedMinutes: 420 },
    ],
  });
  const [request, dispute, silent] = root.querySelectorAll("article");
  expect(dispute!.textContent).not.toContain("Nothing");
  expect(request!.querySelector("header strong")?.textContent).toBe("stranger");
  expect(request!.querySelector("time")?.getAttribute("datetime")).toBe("2026-10-13");
  expect([...request!.querySelectorAll("p")].slice(0, 2).map((p) => p.innerText)).toEqual([
    "Break started 12:00",
    "Time 13:00",
  ]);
  expect(dispute!.querySelectorAll("dd")[2]!.textContent?.trim()).toBe("“I closed the bar.”");
  expect(silent!.querySelectorAll("dd")[2]!.textContent?.trim()).toBe(
    "10:00–01:15 (+1) · 15 h 15 min",
  );
  expect(root.querySelector(".day-facts small")).toBeNull();
});

it("draws an uncertain answer and an unanswered one, each with its own retry", async () => {
  const { el, root } = await mount(
    { items: [requested], finishedDays: [] },
    { recovery: "uncertain" },
  );
  const read = vi.fn();
  const resend = vi.fn();
  el.addEventListener("retry-attendance", read);
  el.addEventListener("retry-attendance-command", resend);
  expect(root.querySelector("[role=status]")?.textContent).toBe(
    "Could not confirm whether your response was recorded.",
  );
  expect(labels(root)).not.toContain("Retry response");
  await page.getByRole("button", { name: "Retry read" }).click();
  expect(read).toHaveBeenCalledOnce();
  el.readError = "Could not read the hours to approve.";
  await el.updateComplete;
  expect(root.querySelectorAll("[data-retry-read]")).toHaveLength(0);
  expect(labels(root).filter((label) => label === "Try again")).toHaveLength(1);
  expect(labels(root)).not.toContain("Retry read");

  Object.assign(el, { readError: "", recovery: "retry" });
  await el.updateComplete;
  expect(root.textContent).not.toContain("No response was recorded.");
  expect(root.querySelector("[data-retry-read]")).toBeNull();
  await page.getByRole("button", { name: "Retry response" }).click();
  expect(resend).toHaveBeenCalledOnce();
  el.dashboard = true;
  await el.updateComplete;
  expect(root.querySelector("[role=status]")?.textContent).toBe("No response was recorded.");
});

it("a keyboard Retry read given retryRead sends no event and hands focus to the screen's heading once it reads", async () => {
  const { el } = await mount({ items: [requested], finishedDays: [] }, { recovery: "uncertain" });
  const heading = document.createElement("h1");
  heading.textContent = "To approve";
  el.after(heading);
  const read = vi.fn();
  el.addEventListener("retry-attendance", read);
  el.retryRead = async () => {
    await Promise.resolve();
    el.recovery = null;
  };
  el.shadowRoot!.querySelector<HTMLElement>("[data-retry-read]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(document.activeElement).toBe(heading));
  expect(read).not.toHaveBeenCalled();
});

it("keeps a pressed action inside the queue and ignores it while busy, reading or awaiting an answer", async () => {
  const { el, root } = await mount({
    items: [requested],
    finishedDays: [{ ...other, times: [...times] }],
  });
  const settle = vi.fn();
  const clicks = vi.fn();
  el.addEventListener("hours-approval-settle", settle);
  el.addEventListener("click", clicks);
  const approve = root.querySelector<HTMLElement>("[data-approve-request]")!;
  await userEvent.click(approve);
  expect(settle).toHaveBeenCalledOnce();
  expect(clicks).not.toHaveBeenCalled();
  for (const props of [
    { busy: true },
    { reading: true },
    { recovery: "retry" as const },
    { recovery: "uncertain" as const },
  ]) {
    Object.assign(el, { busy: false, reading: false, recovery: null, ...props });
    await el.updateComplete;
    approve.click();
    root.querySelector<HTMLElement>("[data-approve-all]")!.click();
    root.querySelector<HTMLElement>("[data-edit-day]")!.click();
  }
  expect(settle).toHaveBeenCalledOnce();
  el.remove();
  const retry = vi.fn();
  el.addEventListener("retry-attendance-command", retry);
  el.recovery = "retry";
  await el.updateComplete;
  root.querySelector<HTMLElement>("[data-retry-command]")!.click();
  expect(retry).not.toHaveBeenCalled();
});

it("says a request is current only while a fresh read shows what its card showed", () => {
  const view = (items: CorrectionItem[], patch: Partial<AttendanceDayView> = {}) =>
    ({
      personId: "worker",
      date: other.date,
      timeZone: "Europe/Madrid",
      revision: "fresh",
      record: { sessions: [], entries: [], closures: [], closedPeriodImpacts: [] },
      items,
      ...patch,
    }) as AttendanceDayView;
  const shown = { ...requested, tipDepartment: "bar", tipDepartmentNames: ["Bar"] };
  expect(currentItem(view([{ ...requested, tipDepartment: null }]), shown)).toBeUndefined();
  expect(currentItem(view([{ ...requested, tipDepartment: "bar" }]), shown)).toBeDefined();
  const fresh = structuredClone(disputed);
  expect(currentItem(view([requested, fresh]), disputed)).toBe(fresh);
  const moved = { ...requested.changes[0]!, at: "2026-10-13T21:00:00.000Z" };
  const recorded = disputed.history[0]!;
  for (const changed of [
    { ...disputed, workerVersion: { changes: [moved] } },
    { ...disputed, workerVersion: undefined },
    { ...disputed, changes: [moved] },
    { ...disputed, status: "waiting-manager" as const },
    { ...disputed, requestedByPersonId: "p1" },
    { ...disputed, reason: "Another reason" },
    {
      ...disputed,
      history: [{ ...recorded, eventAt: "2026-10-13T14:00:00.000Z" }, disputed.history[1]!],
    },
    {
      ...disputed,
      history: [recorded, { ...disputed.history[1]!, correctionReason: "I mopped the floor." }],
    },
  ])
    expect(currentItem(view([changed]), disputed)).toBeUndefined();
  expect(currentItem(view([fresh], { date: "2026-10-14" }), disputed)).toBeUndefined();
  expect(currentItem(view([fresh], { personId: "colleague" }), disputed)).toBeUndefined();
  expect(currentItem(view([]), disputed)).toBeUndefined();

  expect(settleCommand(view([]), disputed, "keep")).toEqual({
    action: "approve",
    keepAsClocked: true,
    itemId: disputed.id,
    expectedRevision: "fresh",
    commandId: expect.any(String),
  });
  expect(settleCommand(view([]), requested, "decline")).toEqual({
    action: "decline",
    itemId: requested.id,
    expectedRevision: "fresh",
    commandId: expect.any(String),
  });
  const detail = { changes: requested.changes, reason: "Confirmed" };
  expect(proposalCommand(view([]), requested, detail)).toEqual({
    action: "propose",
    personId: "worker",
    date: other.date,
    replaces: requested.id,
    expectedRevision: "fresh",
    commandId: expect.any(String),
    ...detail,
  });
  expect(proposalCommand(view([]), undefined, detail)).not.toHaveProperty("replaces");
  const tipEdits = [{ entryId: "in", changes: [{ at: 0, departments: ["bar"] }] }];
  const departments = proposalCommand(view([]), requested, { changes: [], reason: "", tipEdits });
  expect(departments).not.toHaveProperty("replaces");
  expect(departments).toMatchObject({ tipEdits, changes: [], reason: "" });
  expect(proposalCommand(view([]), requested, { ...detail, tipEdits })).toMatchObject({
    ...detail,
    tipEdits,
    replaces: requested.id,
  });
});

it("re-reads the queue for a finished day only when its fresh read holds a request", async () => {
  const day = (items: CorrectionItem[]) =>
    ({
      personId: other.personId,
      date: other.date,
      timeZone: "Europe/Madrid",
      revision: "fresh",
      record: { sessions: [], entries: [], closures: [], closedPeriodImpacts: [] },
      items,
    }) as AttendanceDayView;
  const readQueue = vi.fn(async () => ({ items: [], finishedDays: [] }) as AttendanceManagerQueue);
  const settled = { ...requested, status: "approved" as const };
  expect(await finishedDayCurrent("p1", day([settled]), readQueue)).toBe(true);
  expect(readQueue).not.toHaveBeenCalled();
  for (const waiting of [requested, disputed, { ...requested, status: "waiting-worker" as const }])
    expect(await finishedDayCurrent("p1", day([waiting]), readQueue)).toBe(false);
  expect(readQueue).toHaveBeenCalledTimes(3);
  readQueue.mockResolvedValue({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  expect(await finishedDayCurrent("p1", day([requested]), readQueue)).toBe(true);
  expect(await finishedDayCurrent("p1", day([{ ...requested, personId: "p1" }]), readQueue)).toBe(
    true,
  );
});

it("names people from the first list that knows them, by id otherwise", () => {
  const people = lookups().people;
  expect(personName("worker", undefined, people)).toBe("Javier Torres");
  expect(personName("worker", [{ personId: "worker", displayName: "Javi" }], people)).toBe("Javi");
  expect(personName("stranger", null, people)).toBe("stranger");
  expect(firstName("Javier Torres")).toBe("Javier");
});

it("answers the queue's and the dialog's events once each and stops them at the page", () => {
  const page = document.createElement("div");
  const outer = vi.fn();
  document.body.append(page);
  document.body.addEventListener("retry-attendance", outer);
  const handlers = {
    retryRead: vi.fn(),
    retryCommand: vi.fn(),
    settle: vi.fn(),
    edit: vi.fn(),
    approveDays: vi.fn(),
  };
  onApprovalEvents(page, handlers);
  const send = (type: string, detail: unknown = null) =>
    page.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  send("retry-attendance");
  send("retry-attendance-command");
  send("hours-approval-settle", { item: requested, action: "decline" });
  send("hours-approval-edit", { personId: "worker", date: other.date });
  send("hours-approval-approve-days", { days: [own] });
  expect(handlers.retryRead).toHaveBeenCalledOnce();
  expect(handlers.retryCommand).toHaveBeenCalledOnce();
  expect(handlers.settle).toHaveBeenCalledWith(requested, "decline");
  expect(handlers.edit).toHaveBeenCalledWith({ personId: "worker", date: other.date });
  expect(handlers.approveDays).toHaveBeenCalledWith([own]);
  expect(outer).not.toHaveBeenCalled();
  document.body.removeEventListener("retry-attendance", outer);
  page.remove();
});

it("marks a finished day’s clock-out that falls on the next day", async () => {
  const { root } = await mount({
    items: [],
    finishedDays: [
      {
        ...other,
        times: [
          { kind: "in", at: "2026-10-13T18:00:00.000Z", offsetMinutes: 120, automatic: false },
          { kind: "out", at: "2026-10-13T23:30:00.000Z", offsetMinutes: 120, automatic: false },
        ],
      },
    ],
  });
  expect([...root.querySelectorAll(".time-range")].map((range) => range.textContent)).toEqual([
    "20:00–01:30 (+1)",
  ]);
});

it.each([
  { width: 320, dashboard: false, wide: false, large: false },
  { width: 344, dashboard: false, wide: false, large: false },
  { width: 390, dashboard: false, wide: false, large: false },
  { width: 420, dashboard: false, wide: false, large: false },
  { width: 320, dashboard: true, wide: false, large: false },
  { width: 344, dashboard: true, wide: false, large: false },
  { width: 390, dashboard: true, wide: false, large: false },
  { width: 420, dashboard: true, wide: false, large: false },
  { width: 320, dashboard: false, wide: true, large: false },
  { width: 320, dashboard: true, wide: true, large: false },
  { width: 320, dashboard: false, wide: true, large: true },
  { width: 320, dashboard: true, wide: true, large: true },
])(
  "keeps each finished day's times clear of the worked total at $width px (dashboard: $dashboard, wider letters: $wide, 130% text: $large)",
  async ({ width, dashboard, wide, large }) => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    const sheets = [...document.adoptedStyleSheets];
    const font = await loadPhoneFont();
    await page.viewport(width, 844);
    try {
      const overnight = [
        { kind: "in", at: "2026-10-13T18:00:00.000Z", offsetMinutes: 120, automatic: false },
        { kind: "out", at: "2026-10-13T23:30:00.000Z", offsetMinutes: 120, automatic: false },
      ] as const;
      const { el, root } = await mount(
        {
          items: [],
          finishedDays: [
            { ...other, times: [...overnight], workedMinutes: 330, breakMinutes: 30 },
            { ...own, date: other.date, times: [...times], workedMinutes: 450 },
            { ...other, personId: "colleague", times: [...times], workedMinutes: 420 },
          ],
        },
        { dashboard, lookups: longNames },
      );
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      if (large) document.adoptedStyleSheets = [...sheets, TEXT_130_SHEET];
      const rows = [...root.querySelectorAll(".finished li")];
      const [dated, ownRange, sameDay] = rows.map((row) => row.querySelector(".time-range")!);
      expect(getComputedStyle(dated!).fontFamily).toBe(PHONE_FONT);
      // Wider letters stand in for a device whose fonts are wider than this machine's.
      const ranges = [dated, ownRange, sameDay] as HTMLElement[];
      if (wide) for (const range of ranges) range.style.letterSpacing = "2px";
      expect(dated!.textContent).toBe("20:00–01:30 (+1)");
      const overruns = rows.map((row, i) => {
        const rendered = document.createRange();
        rendered.selectNodeContents(ranges[i]!);
        const right = Math.max(...Array.from(rendered.getClientRects(), (rect) => rect.right));
        return right - row.querySelector("[data-worked]")!.getBoundingClientRect().left;
      });
      expect(
        overruns.every((overrun) => overrun <= 0),
        `overruns ${overruns.join(", ")}`,
      ).toBe(true);
      const rights = rows.map(
        (row) => row.querySelector("[data-worked]")!.getBoundingClientRect().right,
      );
      expect(new Set(rights).size).toBe(1);
      expect([ownRange, sameDay].map((range) => range!.textContent)).toEqual([
        "10:00–17:00",
        "10:00–17:00",
      ]);
      for (const range of ranges) {
        const whole = range.cloneNode(true) as HTMLElement;
        whole.style.cssText += "; position: absolute; display: inline-block; text-wrap: nowrap";
        range.after(whole);
        const fits =
          whole.getBoundingClientRect().width <=
          parseFloat(getComputedStyle(range.parentElement!).width);
        whole.remove();
        expect(lineCount(range) === 1, `"${range.textContent}" on one line`).toBe(fits);
      }
    } finally {
      document.adoptedStyleSheets = sheets;
      document.fonts.delete(font);
      await page.viewport(size.width, size.height);
    }
  },
);

it("names a finished day's button with a space on each side of the dot after its date", async () => {
  await mount({
    items: [],
    finishedDays: [
      {
        ...other,
        times: [
          { kind: "in", at: "2026-10-13T18:00:00.000Z", offsetMinutes: 120, automatic: false },
          { kind: "out", at: "2026-10-13T23:30:00.000Z", offsetMinutes: 120, automatic: false },
        ],
        workedMinutes: 330,
      },
    ],
  });
  const session = cdp();
  const frames = (await session.send("Page.getFrameTree" as never)) as {
    frameTree: { childFrames: { frame: { id: string } }[] };
  };
  const { nodes } = (await session.send(
    "Accessibility.getFullAXTree" as never,
    { frameId: frames.frameTree.childFrames[0]!.frame.id } as never,
  )) as { nodes: { role?: { value: string }; name?: { value: string } }[] };
  expect(
    nodes
      .filter((node) => node.role?.value === "button" && node.name?.value.startsWith("Edit"))
      .map((node) => node.name?.value),
  ).toEqual(["Edit Javier Torres Tue 13 Oct · 20:00–01:30 (+1) 5 hours and 30 minutes"]);
});

it("shows the requested departments once alongside the forgotten clock-in", async () => {
  const item: CorrectionItem = {
    ...requested,
    tipDepartment: null,
    tipDepartmentNames: ["Bar", "Deli"],
    changes: [
      { target: { missingKind: "in" }, at: "2026-10-13T08:00:00Z", offsetMinutes: 120 },
      { target: { missingKind: "out" }, at: "2026-10-13T15:00:00Z", offsetMinutes: 120 },
    ],
  };
  const { root } = await mount({ items: [item], finishedDays: [] });
  expect(root.querySelector("article dt:last-of-type")?.closest("dl")?.textContent).toContain(
    "Department",
  );
  expect(root.querySelector("article")?.textContent?.match(/Bar, Deli/g)).toEqual(["Bar, Deli"]);
});

it.each([true, false])(
  "shows a break change beside the clock and rota (dashboard: %s)",
  async (dashboard) => {
    const pause = { ...times[0], kind: "break_start" as const, at: "2026-10-13T10:00:00Z" };
    const resume = { ...pause, kind: "break_end" as const, at: "2026-10-13T10:30:00Z" };
    const clocked = { times: [times[0], pause, resume, times[1]], minutes: [390] };
    const asked = {
      times: [
        times[0],
        pause,
        { ...resume, at: "2026-10-13T10:15:00Z" },
        { ...times[1], automatic: false },
      ],
      minutes: [415],
    };
    const comparison = {
      clocked,
      requested: asked,
      worker: clocked,
      rota: [
        {
          startsAt: "2026-10-13T08:30:00Z",
          startsOffsetMinutes: 120,
          endsAt: "2026-10-13T15:15:00Z",
          endsOffsetMinutes: 120,
        },
      ],
    };
    const { root } = await mount(
      {
        items: [
          { ...requested, comparison },
          { ...disputed, comparison },
        ],
        finishedDays: [],
      },
      { dashboard },
    );
    const [ask, dispute] = root.querySelectorAll("article");
    const rows = [...ask!.querySelectorAll("dd")].map((row) => row.textContent);
    expect(rows[0]).toContain("10:00–17:00 · 6 h 55 min");
    expect(rows[0]).toContain("Break 12:00–12:15");
    expect(ask!.querySelector("dd")!.querySelectorAll("strong")[1]?.textContent).toBe(
      "Break 12:00–12:15",
    );
    expect(rows[1]).toContain("Break 12:00–12:30");
    expect(ask!.querySelector("p:nth-child(2) .hours-value")?.textContent).toBe("12:00–12:15");
    expect(rows[1]).toContain("17:00 added by Waitron");
    expect(rows[2]).toContain("10:30–17:15");
    expect(dispute!.querySelector('wt-lozenge[tone="warning"]') !== null).toBe(dashboard);
    expect(dispute!.textContent).toContain(disputed.reason);
    expect(dispute!.textContent).toContain("I closed the bar.");
  },
);

it("joins a retimed start and end as one range, and keeps a break's times apart", () => {
  const added = { ...attendanceEntry().extension!, missingEntryKind: "in" as const };
  const history = [
    attendanceEntry({ entryId: "added-in", entryKind: "correction", extension: added }),
    attendanceEntry({ entryId: "original-out" }),
  ];
  const shown = (...targets: CorrectionItem["changes"][number]["target"][]) => {
    const changes = targets.map((target, i) => ({ ...times[i]!, target }));
    return requestedTimes(attendanceItem({ date: "2026-10-12", history, changes }));
  };
  const range = "10:00 (+1)–17:00 (+1)";
  expect(shown({ entryId: "added-in" }, { entryId: "original-out" })).toBe(range);
  const pause = shown({ missingKind: "break_start" }, { missingKind: "break_end" });
  expect(pause).toBe("10:00 (+1) · 17:00 (+1)");
});
