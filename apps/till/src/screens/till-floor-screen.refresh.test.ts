import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  mountWidget,
  toggleFloorView,
  floorRoomControls,
} from "../widgets/test-helpers.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import type { TillSeatDialog } from "../widgets/seat-dialog.js";
import type { FloorZone, TableParty, TableState, TableToday } from "../api/floor-api.js";
import { liveConnectionFixture } from "../../test/live-connection.js";

function zone(over: Partial<FloorZone> = {}): FloorZone {
  return {
    id: "z1",
    name: "Comedor",
    displayOrder: 0,
    active: true,
    closesAt: null,
    closed: false,
    hasPlan: false,
    layoutSetName: null,
    layoutDue: null,
    serviceMode: "table_tab",
    ...over,
  };
}

function table(over: Partial<TableState> = {}): TableState {
  return {
    id: "t1",
    label: "1",
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals: [],
    party: null,
    shortName: over.label ?? "1",
    ...over,
  };
}

function today(over: Partial<TableToday> = {}): TableToday {
  return {
    placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
    ...over,
  };
}

function planned(id: string, over: Partial<TableToday> = {}): TableState {
  return table({ id, label: id.slice(1), today: today(over) });
}

function party(): TableParty {
  return {
    kitchenNote: { scope: { partyId: "v2" }, note: null, revision: 0, ownerRevision: 3 },
    id: "v2",
    revision: 3,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: "Table 2",
    openingBillId: "wo-2",
    outstanding: "20.00",
    billCount: 1,
    tableIds: ["t2"],
    unsentDrafts: [],
    reminder: null,
  };
}

/** Table 2, seated in the list-view zone, with `ready` dishes waiting at the bar (0: none). */
function table2(ready: number): TableState {
  return table({
    id: "t2",
    label: "Table 2",
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    party: party(),
    signals:
      ready === 0
        ? []
        : [
            {
              kind: "ready",
              byStation: [
                {
                  stationId: "bar",
                  stationName: "Bar",
                  count: ready,
                  oldestReadyAt: null,
                  readyWarningAfterMinutes: 3,
                },
              ],
            },
          ],
  });
}

async function mount(over: Partial<TillFloorScreen> = {}): Promise<TillFloorScreen> {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone()],
    tables: [planned("t1")],
    ...over,
  });
  return el;
}

function countRefreshes(el: TillFloorScreen): { count: number } {
  const seen = { count: 0 };
  el.addEventListener("floor-refresh", () => seen.count++);
  return seen;
}

async function click(el: TillFloorScreen, selector: string): Promise<void> {
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
}

async function tapMap(el: TillFloorScreen, tableId: string): Promise<void> {
  el.shadowRoot!.querySelector("wt-floor-map")!.dispatchEvent(
    new CustomEvent("wt-table-tap", { detail: { tableId }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

const seatDialog = (el: TillFloorScreen) =>
  el.shadowRoot!.querySelector<TillSeatDialog>("till-seat-dialog");

it("keeps the Map button usable when the list is offline", async ({ onTestFinished }) => {
  const size = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...size));
  await page.viewport(1024, 768);
  const el = await mount({ zones: [zone({ hasPlan: true })], canChangeToday: true });
  await click(el, "[data-view-toggle]");
  el.offlineAt = Date.now();
  await el.updateComplete;

  const root = el.shadowRoot!;
  const toggle = root.querySelector("[data-view-toggle]")!;
  const { x, y, width, height } = toggle.getBoundingClientRect();
  expect(root.elementFromPoint(x + width / 2, y + height / 2)).toBe(toggle);
});

it("keeps the first job visible in the offline phone list", async ({ onTestFinished }) => {
  const size = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...size));
  await page.viewport(390, 844);
  const el = await mount({
    handheld: true,
    useFloorFooter: true,
    viewMemory: { read: () => "list", remember: () => {} },
    tablesAnswered: true,
    tables: [table2(3)],
    offlineAt: Date.now(),
  });
  const root = el.shadowRoot!;
  const notice = root.querySelector(".first-read-notice")!;
  const job = root.querySelector('[data-job-table="t2"]')!;
  expect(job.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    notice.getBoundingClientRect().bottom,
  );
});

it("fits the stale map below the notice on a short landscape screen", async ({
  onTestFinished,
}) => {
  const size = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...size));
  await page.viewport(844, 390);
  const el = await mount({ zones: [zone({ hasPlan: true })], offlineAt: Date.now() });
  const root = el.shadowRoot!;
  const notice = root.querySelector(".first-read-notice")!;
  const map = root.querySelector("wt-floor-map")!;
  expect(map.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    notice.getBoundingClientRect().bottom,
  );
});

it("blocks keyboard activation of a stale map table until a fresh read", async () => {
  const el = await mount({ zones: [zone({ hasPlan: true })], canChangeToday: true });
  const map = el.shadowRoot!.querySelector("wt-floor-map")!;
  const tableButton = () =>
    map.shadowRoot!.querySelector<HTMLButtonElement>('[data-table-id="t1"]');
  await vi.waitFor(() => expect(tableButton()).not.toBeNull());
  const target = tableButton()!;

  el.offlineAt = Date.now();
  await el.updateComplete;
  expect(map.tableActionsDisabled).toBe(true);
  target.focus();
  expect(map.shadowRoot!.activeElement).toBe(target);
  await userEvent.keyboard("{Enter}");
  expect(seatDialog(el)).toBeNull();

  el.offlineAt = undefined;
  await el.updateComplete;
  target.focus();
  await userEvent.keyboard("{Enter}");
  expect(seatDialog(el)).not.toBeNull();
});

it("blocks keyboard activation of stale table jobs until a fresh read", async () => {
  const el = await mount({
    handheld: true,
    useFloorFooter: true,
    viewMemory: { read: () => "list", remember: () => {} },
    tablesAnswered: true,
    zones: [zone()],
    tables: [table2(3)],
  });
  const target = el.shadowRoot!.querySelector<HTMLButtonElement>('[data-job-table="t2"] button')!;
  const opened = vi.fn();
  el.addEventListener("open-table", opened);

  el.offlineAt = Date.now();
  await el.updateComplete;
  target.focus();
  expect(el.shadowRoot!.activeElement).toBe(target);
  await userEvent.keyboard("{Enter}");
  expect(opened).not.toHaveBeenCalled();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  expect(el.shadowRoot!.querySelector("till-table-details-sheet")).toBeNull();

  el.offlineAt = undefined;
  await el.updateComplete;
  target.focus();
  await userEvent.keyboard("{Enter}");
  expect(opened).toHaveBeenCalledOnce();
});

it("keeps keyboard focus on a table's row when a refresh changes the table's top job", async () => {
  const held = (signals: TableState["signals"]) => [
    { ...table2(0), signals: [{ kind: "held", count: 1 }, ...signals] } as TableState,
  ];
  const el = await mount({
    handheld: true,
    useFloorFooter: true,
    viewMemory: { read: () => "list", remember: () => {} },
    tablesAnswered: true,
    zones: [zone()],
    tables: held([]),
  });
  const row = () => el.shadowRoot!.querySelector<HTMLElement>('[data-job-table="t2"]')!;
  expect(row().dataset.job).toBe("held");
  row().querySelector("button")!.focus();

  el.tables = held([{ kind: "bill_requested", requestedAt: new Date().toISOString() }]);
  await el.updateComplete;

  expect(row().dataset.job).toBe("bill");
  expect(el.shadowRoot!.activeElement).toBe(row().querySelector("button"));
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});

afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
});

describe("till-floor-screen's guest count and re-read", () => {
  it("refreshes on table changes while connected and keeps its fifteen-second read", async () => {
    const live = liveConnectionFixture();
    try {
      const el = await mount({ live: live.connection });
      const seen = countRefreshes(el);
      live.ready();
      await Promise.resolve();
      expect(seen.count).toBe(1);
      live.change("dining_tables");
      await Promise.resolve();
      expect(seen.count).toBe(2);
      vi.advanceTimersByTime(15_000);
      expect(seen.count).toBe(3);
    } finally {
      cleanupWidgets();
      live.connection.stop();
    }
  });
  it("shows today's seat capacity or the merge's without choosing the guest count", async () => {
    const el = await mount({
      tables: [planned("t1", { seats: 6 }), planned("t2", { joinId: "j1", joinSeats: 10 })],
      canChangeToday: true,
    });

    await tapMap(el, "t1");
    await seatDialog(el)!.updateComplete;
    const form6 = seatDialog(el)!;
    expect(form6.renderRoot.querySelector("wt-top-bar")?.subtitle).toBe("Comedor · 6 seats");
    expect(
      form6.renderRoot.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-seat-confirm]")
        ?.disabled,
    ).toBe(true);
    seatDialog(el)!.dispatchEvent(
      new CustomEvent("seat-cancel", { bubbles: true, composed: true }),
    );
    await el.updateComplete;

    await tapMap(el, "t2");
    await seatDialog(el)!.updateComplete;
    const form10 = seatDialog(el)!;
    expect(form10.renderRoot.querySelector("wt-top-bar")?.subtitle).toBe("Comedor · 10 seats");
    expect(
      form10.renderRoot.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-seat-confirm]")
        ?.disabled,
    ).toBe(true);
    seatDialog(el)!.dispatchEvent(
      new CustomEvent("seat-cancel", { bubbles: true, composed: true }),
    );
    await el.updateComplete;
  });

  it("asks for the floor every 15 s while a planned zone's map shows", async () => {
    const el = await mount();
    const seen = countRefreshes(el);

    vi.advanceTimersByTime(14_999);
    expect(seen.count).toBe(0);
    vi.advanceTimersByTime(1);
    expect(seen.count).toBe(1);
    vi.advanceTimersByTime(15_000);
    expect(seen.count).toBe(2);
  });

  it("polls an empty map with no today's rows after the view is chosen", async () => {
    const el = await mount({ tables: [table()] });
    const seen = countRefreshes(el);
    await toggleFloorView(el);
    vi.advanceTimersByTime(15_000);
    expect(seen.count).toBe(1);
  });

  it("marks the 15-second ask as a poll", async () => {
    const el = await mount();
    const details: unknown[] = [];
    el.addEventListener("floor-refresh", (event) => details.push((event as CustomEvent).detail));

    vi.advanceTimersByTime(15_000);
    expect(details).toEqual([{ poll: true }]);
  });

  it("a till asks every 15 s while the list shows", async () => {
    const el = await mount();
    const details: unknown[] = [];
    el.addEventListener("floor-refresh", (event) => details.push((event as CustomEvent).detail));

    await toggleFloorView(el);
    expect(el.shadowRoot!.querySelector("wt-floor-map")).toBeNull();
    vi.advanceTimersByTime(30_000);
    expect(details).toEqual([{ poll: true }, { poll: true }]);
  });

  it("a till refreshes on a table change while the list shows", async () => {
    const live = liveConnectionFixture();
    try {
      const el = await mount({ live: live.connection });
      await toggleFloorView(el);
      expect(el.shadowRoot!.querySelector("wt-floor-map")).toBeNull();
      const seen = countRefreshes(el);
      live.ready();
      await Promise.resolve();
      expect(seen.count).toBe(1);
      live.change("dining_tables");
      await Promise.resolve();
      expect(seen.count).toBe(2);
    } finally {
      cleanupWidgets();
      live.connection.stop();
    }
  });

  it("a handheld asks every 15 s while the list shows", async () => {
    const el = await mount({ handheld: true });
    const details: unknown[] = [];
    el.addEventListener("floor-refresh", (event) => details.push((event as CustomEvent).detail));

    await toggleFloorView(el);
    expect(el.shadowRoot!.querySelector("wt-floor-map")).toBeNull();
    vi.advanceTimersByTime(30_000);
    expect(details).toEqual([{ poll: true }, { poll: true }]);
  });

  describe("a handheld on a list-view zone", () => {
    const readyJobs = (el: TillFloorScreen) => [
      ...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-job="ready"][data-job-table]'),
    ];

    /** Answers each `floor-refresh` with the next of `answers`, as `TillApp` sets `tables`. */
    function answerRefreshes(el: TillFloorScreen, answers: TableState[][]): void {
      el.addEventListener("floor-refresh", () => {
        el.tables = answers.shift()!;
      });
    }

    async function listHandheld(): Promise<TillFloorScreen> {
      const el = await mount({
        handheld: true,
        useFloorFooter: true,
        viewMemory: { read: () => "list", remember: () => {} },
        tablesAnswered: true,
        tables: [table(), table2(0)],
      });
      expect(el.shadowRoot!.querySelector("wt-floor-map")).toBeNull();
      return el;
    }

    it("adds and removes ready jobs as the floor re-reads", async () => {
      const el = await listHandheld();
      answerRefreshes(el, [
        [table(), table2(3)],
        [table(), table2(0)],
      ]);
      expect(readyJobs(el)).toHaveLength(0);

      vi.advanceTimersByTime(15_000);
      await el.updateComplete;
      expect(readyJobs(el)).toHaveLength(1);
      expect(readyJobs(el)[0]!.textContent).toContain("3 ready");

      vi.advanceTimersByTime(15_000);
      await el.updateComplete;
      expect(readyJobs(el)).toHaveLength(0);
    });

    it("stops when the screen leaves", async () => {
      const el = await listHandheld();
      const seen = countRefreshes(el);
      vi.advanceTimersByTime(15_000);
      expect(seen.count).toBe(1);

      const host = el.parentElement!;
      el.remove();
      vi.advanceTimersByTime(30_000);
      expect(seen.count).toBe(1);

      host.appendChild(el);
      vi.advanceTimersByTime(15_000);
      expect(seen.count).toBe(2);
    });
  });

  it("a redraw while the map stays up keeps the running interval", async () => {
    const el = await mount();
    const seen = countRefreshes(el);

    vi.advanceTimersByTime(10_000);
    el.tables = [planned("t1", { seats: 6 })];
    await el.updateComplete;
    vi.advanceTimersByTime(5_000);
    expect(seen.count).toBe(1);
  });

  it("keeps its re-read across a view change, stops when the screen leaves and starts again when it comes back", async () => {
    const el = await mount();
    const seen = countRefreshes(el);

    vi.advanceTimersByTime(10_000);
    await toggleFloorView(el);
    vi.advanceTimersByTime(5_000);
    expect(seen.count).toBe(1);
    await toggleFloorView(el);

    const host = el.parentElement!;
    el.remove();
    vi.advanceTimersByTime(30_000);
    expect(seen.count).toBe(1);

    host.appendChild(el);
    vi.advanceTimersByTime(15_000);
    expect(seen.count).toBe(2);
  });

  it("an update queued before the screen is removed does not restart its re-read", async () => {
    const el = await mount();
    const seen = countRefreshes(el);
    el.tables = [planned("t1", { seats: 6 })];
    el.remove();
    await el.updateComplete;
    vi.advanceTimersByTime(30_000);
    expect(seen.count).toBe(0);
  });
});

describe("hierarchy deletion snapshots", () => {
  it("removes the deleted zone tab and draws the first surviving zone", async () => {
    const el = await mount({
      zones: [zone(), zone({ id: "z2", name: "Terrace", displayOrder: 1 })],
      tables: [
        planned("t1"),
        table({ id: "t2", zoneId: "z2", label: "Surviving table", today: today() }),
      ],
    });
    (await floorRoomControls(el)).querySelector<HTMLElement>('[data-floor-zone="z1"]')!.click();
    await el.updateComplete;
    el.zones = [zone({ id: "z2", name: "Terrace", displayOrder: 1 })];
    el.tables = [table({ id: "t2", zoneId: "z2", label: "Surviving table", today: today() })];
    await el.updateComplete;
    expect((await floorRoomControls(el)).querySelector('[data-floor-zone="z1"]')).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { fitKey: string }>("wt-floor-map")!.fitKey,
    ).toBe("z2");
    const opens: unknown[] = [];
    el.addEventListener("open-table", (event) => opens.push((event as CustomEvent).detail));
    el.shadowRoot!.querySelector("wt-floor-map")!.dispatchEvent(
      new CustomEvent("wt-table-tap", { detail: { tableId: "t1" }, bubbles: true, composed: true }),
    );
    expect(opens).toEqual([]);
  });

  it("closes seating for a deleted table and refuses its retained confirmation", async () => {
    const el = await mount({ canChangeToday: true });
    await tapMap(el, "t1");
    const removedDialog = seatDialog(el)!;
    await removedDialog.updateComplete;
    const opens: unknown[] = [];
    el.addEventListener("open-table", (event) => opens.push((event as CustomEvent).detail));
    el.tables = [];
    await el.updateComplete;
    expect(seatDialog(el)).toBeNull();
    removedDialog.dispatchEvent(
      new CustomEvent("seat-confirm", {
        detail: { guestCount: 2 },
        bubbles: true,
        composed: true,
      }),
    );
    expect(opens).toEqual([]);
  });

  it("keeps seating for an unaffected table after another zone is deleted", async () => {
    const el = await mount({ zones: [zone(), zone({ id: "z2" })], canChangeToday: true });
    await tapMap(el, "t1");
    el.zones = [zone()];
    el.tables = [planned("t1")];
    await el.updateComplete;
    expect(seatDialog(el)).not.toBeNull();
    const opens: unknown[] = [];
    el.addEventListener("open-table", (event) => opens.push((event as CustomEvent).detail));
    seatDialog(el)!.dispatchEvent(
      new CustomEvent("seat-confirm", {
        detail: { guestCount: 2 },
        bubbles: true,
        composed: true,
      }),
    );
    expect(opens).toEqual([{ tableId: "t1", seated: false, guestCount: 2 }]);
  });
});

it("refuses a retained table card after the table is removed", async () => {
  const el = await mount();
  await toggleFloorView(el);
  const card = el.shadowRoot!.querySelector<HTMLElement>('[data-table="t1"]')!;
  el.tables = [];
  await el.updateComplete;
  card.click();
  await el.updateComplete;
  expect(seatDialog(el)).toBeNull();
});

it("closes clearing for a removed table and refuses its retained action", async () => {
  const el = await mount({ tables: [table({ today: today(), condition: "needs_clearing" })] });
  await tapMap(el, "t1");
  const action = el.shadowRoot!.querySelector<HTMLElement>(
    "[data-clear-dialog] [data-mark-cleared]",
  )!;
  expect(action).not.toBeNull();
  const clears: unknown[] = [];
  el.addEventListener("mark-cleared", (event) => clears.push((event as CustomEvent).detail));
  el.tables = [];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-clear-dialog]")).toBeNull();
  action.click();
  expect(clears).toEqual([]);
});

it("refuses a retained occupied table card after its table is removed", async () => {
  const el = await mount({ tables: [table({ hasOpenTab: true })] });
  const card = el.shadowRoot!.querySelector<HTMLElement>('[data-table="t1"]')!;
  expect(card).not.toBeNull();
  const opens: unknown[] = [];
  el.addEventListener("open-table", (event) => opens.push((event as CustomEvent).detail));
  el.tables = [];
  await el.updateComplete;
  card.click();
  expect(opens).toEqual([]);
});

it("keeps clearing an unaffected table after another zone is deleted", async () => {
  const el = await mount({
    zones: [zone(), zone({ id: "z2" })],
    tables: [table({ today: today(), condition: "needs_clearing" })],
  });
  await tapMap(el, "t1");
  el.zones = [zone()];
  await el.updateComplete;
  const clears: unknown[] = [];
  el.addEventListener("mark-cleared", (event) => clears.push((event as CustomEvent).detail));
  await click(el, "[data-clear-dialog] [data-mark-cleared]");
  expect(clears).toEqual([{ tableId: "t1" }]);
});

it("opens an unaffected occupied table after another zone is deleted", async () => {
  const el = await mount({
    zones: [zone(), zone({ id: "z2" })],
    tables: [table({ hasOpenTab: true })],
  });
  el.zones = [zone()];
  await el.updateComplete;
  const opens: unknown[] = [];
  el.addEventListener("open-table", (event) => opens.push((event as CustomEvent).detail));
  await click(el, '[data-table="t1"]');
  expect(opens).toEqual([{ tableId: "t1", seated: true }]);
});
