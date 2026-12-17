import { afterEach, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "./till-floor-screen.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import type { FloorCollectionChoice } from "../widgets/floor-bar.js";
import type { FloorZone, TableParty, TableState } from "../api/floor-api.js";
import type { TableSignal } from "@waitron/shared";

const now = Date.parse("2026-09-30T20:00:00.000Z");

function party(over: Partial<TableParty> = {}): TableParty {
  return {
    kitchenNote: {
      scope: { partyId: over.id ?? "v2" },
      note: null,
      revision: 0,
      ownerRevision: over.revision ?? 3,
    },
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
    ...over,
  };
}

function table(over: Partial<TableState> = {}): TableState {
  return {
    id: "t2",
    label: "Table 2",
    zoneId: "z1",
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    tabLineCount: 2,
    tabTotal: "20.00",
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    party: party(),
    signals: [],
    shortName: over.label ?? "Table 2",
    ...over,
  };
}

/** A station's ready food: id, name, count, and optionally its oldest ready time and warning minutes. */
type ReadyStation = [string, string, number, (string | null)?, number?];

const ready = (...byStation: ReadyStation[]): TableSignal => ({
  kind: "ready",
  byStation: byStation.map(
    ([stationId, stationName, count, oldestReadyAt = null, readyWarningAfterMinutes = 3]) => ({
      stationId,
      stationName,
      count,
      oldestReadyAt,
      readyWarningAfterMinutes,
    }),
  ),
});

const zone = (id: string, name: string, displayOrder: number): FloorZone => ({
  id,
  name,
  displayOrder,
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: false,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
});

const table8 = (
  over: Partial<TableState> = {},
  stations: ReadyStation[] = [
    ["bar", "Bar", 1],
    ["kitchen", "Kitchen", 2],
  ],
) =>
  table({
    id: "t8",
    label: "Table 8",
    party: party({ id: "v8", displayName: "Table 8", tableIds: ["t8"] }),
    signals: [ready(...stations)],
    ...over,
  });

async function mountFloor(
  tables: TableState[],
  over: Partial<TillFloorScreen> = {},
): Promise<TillFloorScreen> {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone("z1", "Dining room", 0)],
    tables,
    now,
    handheld: true,
    useFloorFooter: true,
    viewMemory: { read: () => "list", remember: () => {} },
    tablesAnswered: true,
    ...over,
  });
  return el;
}

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
  setLocale(locale);
});

const minute = 60_000;
const ago = (minutes: number) => new Date(now - minutes * minute).toISOString();
const rows = (el: TillFloorScreen) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-job="ready"][data-job-table]'),
];

it("lists ready jobs for the shown rooms and opens the table chosen", async () => {
  setLocale("en");
  const el = await mountFloor([
    table({ signals: [ready(["bar", "Bar", 1, ago(1)])] }),
    table8({}, [["bar", "Bar", 3, ago(2)]]),
    table({ id: "outside", zoneId: "z2", signals: [ready(["bar", "Bar", 2])] }),
  ]);
  expect(rows(el).map((row) => row.dataset.jobTable)).toEqual(["t8", "t2"]);
  expect(rows(el)[0]!.textContent).toContain("3 ready");
  const opened = vi.fn();
  el.addEventListener("open-table", opened);
  rows(el)[0]!.querySelector("button")!.click();
  expect(opened).toHaveBeenCalledOnce();
  expect(opened.mock.calls[0]![0].detail).toMatchObject({ tableId: "t8", seated: true });
});

it("opens a To collect row with the person's unsent dishes only when its table shows Not sent", async () => {
  const unsent = {
    billId: "wo-8",
    billNumber: 1,
    ownerId: "staff-1",
    ownerName: "Ana",
    lineCount: 1,
    savedAt: "2026-09-30T19:59:00.000Z",
  };
  const el = await mountFloor([
    table({ signals: [ready(["bar", "Bar", 1, ago(1)])] }),
    table8({
      party: party({ id: "v8", displayName: "Table 8", tableIds: ["t8"], unsentDrafts: [unsent] }),
    }),
  ]);
  const opened = vi.fn();
  el.addEventListener("open-table", opened);
  for (const row of rows(el)) row.querySelector("button")!.click();
  expect(rows(el).map((row) => row.dataset.jobTable)).toEqual(["t2", "t8", "t8"]);
  expect(opened.mock.calls.map(([event]) => event.detail)).toEqual([
    { tableId: "t2", seated: true },
    { tableId: "t8", seated: true, draft: true },
    { tableId: "t8", seated: true, draft: true },
  ]);
});

it("opens a station's To collect row with the person's unsent dishes only when its table shows Not sent", async () => {
  const unsent = {
    billId: "wo-8",
    billNumber: 1,
    ownerId: "staff-1",
    ownerName: "Ana",
    lineCount: 1,
    savedAt: "2026-09-30T19:59:00.000Z",
  };
  const el = await mountFloor([
    table({ signals: [ready(["bar", "Bar", 1, ago(1)])] }),
    table8({
      party: party({ id: "v8", displayName: "Table 8", tableIds: ["t8"], unsentDrafts: [unsent] }),
    }),
  ]);
  (el as unknown as { collectionStation: FloorCollectionChoice }).collectionStation = {
    id: "bar",
    name: "Bar",
  };
  await el.updateComplete;
  const opened = vi.fn();
  el.addEventListener("open-table", opened);
  const shown = [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>(".station-collection [data-job-table]"),
  ];
  for (const row of shown) row.querySelector("button")!.click();
  expect(shown.map((row) => row.dataset.jobTable)).toEqual(["t2", "t8"]);
  expect(opened.mock.calls.map(([event]) => event.detail)).toEqual([
    { tableId: "t2", seated: true },
    { tableId: "t8", seated: true, draft: true },
  ]);
});

it("counts time and judges a ready warning against its station's own threshold", async () => {
  setLocale("es");
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(now);
  const el = await mountFloor(
    [
      table({ signals: [ready(["cold", "Cold", 1, ago(4), 6])] }),
      table8({}, [["grill", "Grill", 1, ago(2), 3]]),
    ],
    { now: undefined },
  );
  const warnings = () => rows(el).filter((row) => row.hasAttribute("data-job-warning"));
  expect(warnings()).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(minute);
  await el.updateComplete;
  expect(warnings().map((row) => row.dataset.jobTable)).toEqual(["t8"]);
  expect(warnings()[0]!.textContent).toContain("3 min");
  await vi.advanceTimersByTimeAsync(minute);
  await el.updateComplete;
  expect(
    warnings()
      .map((row) => row.dataset.jobTable)
      .sort(),
  ).toEqual(["t2", "t8"]);
});

it("removes a served table from the ready jobs when a new read arrives", async () => {
  const list = [table({ signals: [ready(["bar", "Bar", 2, ago(4)])] }), table8()];
  const el = await mountFloor(list);
  expect(
    rows(el).some((row) => row.dataset.jobTable === "t2" && row.hasAttribute("data-job-warning")),
  ).toBe(true);
  el.tables = [table(), list[1]!];
  await el.updateComplete;
  expect(rows(el).map((row) => row.dataset.jobTable)).toEqual(["t8", "t8"]);
  expect(rows(el).some((row) => row.hasAttribute("data-job-warning"))).toBe(false);
});
