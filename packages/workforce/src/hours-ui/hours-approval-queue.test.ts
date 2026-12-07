import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, mount as mountHost } from "@waitron/ui/src/test-helpers.js";
import type {
  AttendanceLookups,
  AttendanceManagerQueue,
  CorrectionItem,
} from "../attendance-contract.js";
import { attendanceEntry, attendanceItem } from "../../test/attendance-questions.js";
import { formatDuration } from "@waitron/shared";
import { HoursApprovalQueue, approvalCount } from "./hours-approval-queue.js";
import { hoursText, type hoursViewSpanish } from "./strings.js";

afterEach(cleanup);

const other = { personId: "worker", date: "2026-10-13", digest: "A".repeat(64) };
const own = { personId: "p1", date: "2026-10-12", digest: "B".repeat(64) };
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
const times = [
  { kind: "in", at: "2026-10-13T08:00:00.000Z", offsetMinutes: 120, automatic: false },
  { kind: "out", at: "2026-10-13T15:00:00.000Z", offsetMinutes: 120, automatic: true },
] as const;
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
  expect(worked.querySelector<HTMLElement>('[aria-hidden="true"]')?.innerText).toBe("7 h 00");
  expect(worked.textContent).toContain("7 hours");
  await expect.element(page.getByRole("button", { name: /Edit.*Javier.*7 hours/ })).toBeVisible();
  expect(root.textContent).toContain("You don’t have permission to approve your own hours.");
  expect(root.querySelector("[data-approve-all]")?.textContent?.trim()).toBe("Approve all 1");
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
  await page.getByRole("button", { name: /Edit.*Javier/ }).click();
  expect((edit.mock.calls[0]![0] as CustomEvent).detail).toEqual({
    personId: other.personId,
    date: other.date,
  });
});

it("identifies the automatic time as the old time on a request", async () => {
  const { root } = await mount({
    items: [
      {
        ...requested,
        changes: [
          { target: { entryId: "original-out" }, at: "2026-10-13T21:15:00Z", offsetMinutes: 120 },
        ],
        history: [attendanceEntry({ entryId: "original-out", eventAt: "2026-10-13T21:48:00Z" })],
      },
    ],
    finishedDays: [],
  });
  const card = root.querySelector("article")!;
  const change = card.querySelector("p")!;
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
    "You changed",
    "Javier says",
  ]);
  expect(colleagueCard!.querySelector("dt")?.textContent?.trim()).toBe("Ana changed");
  expect(unknownCard!.querySelector("dt")?.textContent?.trim()).toBe("Manager’s change");
  const change = ownCard!.querySelector<HTMLParagraphElement>("dd p")!;
  expect(change.innerText).toBe("clock-out 17:00 → 18:00");
  const times = change.querySelector("span")!;
  expect(getComputedStyle(times).fontWeight).toBe(getComputedStyle(change).fontWeight);
  expect(ownCard!.querySelectorAll("dd")[1]!.textContent?.trim()).toMatch(
    /^Wed,? 14 Oct 01:15: “I closed the bar\.”$/,
  );
  expect(ownCard!.textContent).toContain("Both versions stay on the record.");
  expect(root.querySelector("#disputed")?.textContent).toBe("Disputed · 3");
});

it("keeps the finished day’s times together and keeps both notes visible at phone width", async () => {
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
    expect(row.querySelector("time")?.textContent).toBe("Tue 13");
    for (const times of ["10:00 – 14:00", "18:00 – 23:45"]) {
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

it.each<{ label: string; item: CorrectionItem; canSelfApprove?: boolean; buttons: string[] }>([
  {
    label: "another worker's request",
    item: requested,
    buttons: ["Approve", "Edit", "Decline"],
  },
  {
    label: "a request not ready to apply",
    item: { ...requested, readyToApply: false },
    buttons: ["Edit", "Decline"],
  },
  {
    label: "a dispute with the worker's time",
    item: disputed,
    buttons: ["Take Javier’s time", "Edit"],
  },
  {
    label: "a dispute without the worker's time",
    item: { ...disputed, workerVersion: undefined },
    buttons: ["Edit"],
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
    buttons.includes("Approve") || buttons.includes("Take Javier’s time"),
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
  const { root } = await mount(queue);
  expect(root.querySelector("article")).toBeNull();
  expect(root.textContent).toContain("No hours are waiting for your approval.");
  expect(approvalCount("p1", lookups(), queue)).toBe(0);
  expect(
    approvalCount("p1", lookups(), {
      items: [requested, { ...disputed, workerVersion: undefined }, waiting],
      finishedDays: [],
    }),
  ).toBe(2);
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
  await userEvent.click(button("Take Javier’s time"));
  await userEvent.click(button("Edit", 1));
  expect(settle.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
    { item: requested, action: "approve" },
    { item: requested, action: "decline" },
    { item: disputed, action: "approve" },
  ]);
  expect((edit.mock.calls[0]![0] as CustomEvent).detail).toEqual({
    personId: other.personId,
    date: other.date,
    item: disputed,
  });
  expect(root.querySelector("#asked")?.textContent).toBe("Asked to change · 1");
});

it("blocks every action while busy, reading or awaiting an answer", async () => {
  for (const props of [{ busy: true }, { reading: true }, { canRetry: true }]) {
    const { root } = await mount(
      { items: [requested], finishedDays: [{ ...other, times: [...times] }] },
      props,
    );
    const buttons = [...root.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("wt-button")];
    const actions = buttons.filter((b) => b.textContent?.trim() !== "Retry response");
    expect(actions.length).toBeGreaterThan(0);
    expect(actions.every((b) => b.disabled)).toBe(true);
    cleanup();
  }
});

it("shows reading, refusal and retry lines and asks the app to read or send again", async () => {
  const { el, root } = await mount(null, { reading: true });
  expect(root.querySelector("[role=status]")?.textContent).toBe("Reading the hours to approve…");
  expect(root.querySelector(".list")?.getAttribute("aria-busy")).toBe("true");
  expect(root.querySelector("[data-finished-days]")).toBeNull();
  const refresh = vi.fn();
  const retry = vi.fn();
  el.addEventListener("hours-approval-refresh", refresh);
  el.addEventListener("hours-approval-retry-response", retry);
  Object.assign(el, { reading: false, readError: "Could not read the hours to approve." });
  await el.updateComplete;
  expect(root.querySelector("[role=status]")).toBeNull();
  expect(root.querySelector("[role=alert]")?.textContent).toBe(
    "Could not read the hours to approve.",
  );
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  expect(refresh).toHaveBeenCalledOnce();

  Object.assign(el, {
    readError: "",
    queue: { items: [requested], finishedDays: [] },
    actionError: "Could not confirm the change.",
    canRetry: true,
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
      es("hours.take_worker_time", { name: "Javier" }),
    ]),
  );
  expect(root.querySelector("[data-approve-all]")?.textContent?.trim()).toBe(
    es("hours.approve_all", { count: "1" }),
  );
  expect(root.textContent).toContain(es("hours.dispute_worker_says", { name: "Javier" }));
  expect(root.textContent).toContain(es("hours.both_versions"));
  expect(root.textContent).toContain(es("hours.cannot_approve_own"));
  expect(root.querySelector("[data-worked] .spoken-duration")?.textContent).toBe(
    formatDuration(420 * 60_000, "es-ES"),
  );
});

it("names added times, unknown entries and unknown people plainly", async () => {
  const { root } = await mount({
    items: [
      attendanceItem({
        id: "missing",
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
      { ...disputed, workerVersion: undefined },
      { ...disputed, id: "silent", responseEntryIds: [] },
    ],
    finishedDays: [
      { ...other, times: [times[0], { ...times[1], automatic: false }], workedMinutes: 420 },
    ],
  });
  const [request, dispute, silent] = root.querySelectorAll("article");
  expect(request!.querySelector("header strong")?.textContent).toBe("stranger");
  expect(request!.querySelector("time")?.getAttribute("datetime")).toBe("2026-10-13");
  expect([...request!.querySelectorAll("p")].slice(0, 2).map((p) => p.innerText)).toEqual([
    "Break start 12:00",
    "Time 13:00",
  ]);
  expect(dispute!.querySelectorAll("dd")[1]!.textContent?.trim()).toBe("“I closed the bar.”");
  expect(silent!.querySelectorAll("dd")[1]!.textContent?.trim()).toMatch(/^Wed,? 14 Oct 01:15$/);
  expect(root.querySelector(".day-facts small")).toBeNull();
});
