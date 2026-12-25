import { balanceOf, invoiceOf } from "../test/bill-pay-app.js";
import {
  CARD,
  VIEW,
  fakeGiveBackApi,
  refundBackButton,
} from "./widgets/give-back-dialog.test-helpers.js";
import { appRefusals } from "../test/order-refusal.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TillBasket } from "./widgets/basket.js";
import type { TillModifierPicker } from "./widgets/modifier-picker.js";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { clockTime, setLocale, t } from "./i18n/t.js";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillCounterWaiting } from "./widgets/counter-waiting.js";
import type { TillStationChoiceDialog } from "./widgets/station-choice-dialog.js";
import type { TillApi } from "./api/client.js";
import type { CounterWaitingOrder, HeldOrder } from "./api/orders-api.js";
import type { TabLine, TabLines, Station } from "./api/kitchen-api.js";
import type { ZoneOffers } from "./api/menu-api.js";

// Move to station on a paid counter order waiting to be handed over: one request naming, at most 100
// at a time, the order's movable dishes not already at the chosen station, through the table's move
// route and dialog.

const formFactor = "pos" as const;

const till = {
  locale: "en",
  invoiceLocale: "es-ES",
  venueName: "Bar Pepe",
  nif: "B12345678",
  orderFlow: "ticket_then_pay" as const,
  courses: [] as { id: string; name: string; displayOrder: number }[],
  cardProvider: "none" as const,
  tipsEnabled: false,
  tipRates: ["5", "10", "15"],
  formFactor: formFactor,
  capabilities: ["take-orders"],
  inactivityTimeoutSeconds: null as number | null,
  nodeId: "n1",
  servers: [],
};

const offers: ZoneOffers = {
  service: {
    open: true,
    zoneOpen: true,
    periodName: null,
    periodOccurrenceKey: null,
    keepOpen: null,
    closedZoneName: null,
  },
  context: {
    dining: null,
    departmentName: "Restaurant",
    zoneId: "zone-counter",
    departmentId: "department-default",
    serviceMode: "ticket_then_pay",
  },
  defaultMenuId: null,
  menus: [],
  offers: [],
};

const station = (id: string, name: string, displayOrder: number): Station => ({
  id,
  name,
  isDefault: displayOrder === 0,
  active: true,
  open: true,
  byHand: null,
  sendsTo: null,
  why: "default" as const,
});
const stations = [station("kitchen", "Kitchen", 0), station("grill", "Grill", 1)];

const paid: CounterWaitingOrder = {
  items: [],
  id: "wo-paid",
  orderNumber: 11,
  label: "Ana",
  status: "settled",
  openedAt: "2026-10-01T10:00:00.000Z",
  settledAt: "2026-10-01T10:01:00.000Z",
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  total: "18.00",
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
  canHandOver: true,
  serviceMode: null,
  movableDishes: [
    { lineId: "line-1", stationId: "kitchen" },
    { lineId: "line-2", stationId: "kitchen" },
  ],
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let api: TillApi;

/** The server's side: a moved dish is still queued, so it is still listed as movable, at its new
 * station. */
function waitingServer(first: CounterWaitingOrder[] = [paid]) {
  const server = {
    waiting: first,
    listCounterWaiting: vi.fn(async () => server.waiting),
    moveDishStation: vi.fn(async (_id: string, body: { lineIds: string[]; stationId: string }) => {
      server.waiting = server.waiting.map((row) => ({
        ...row,
        movableDishes: row.movableDishes.map((dish) =>
          body.lineIds.includes(dish.lineId) ? { ...dish, stationId: body.stationId } : dish,
        ),
      }));
      return { revision: 2, stationId: body.stationId, moved: [] };
    }),
  };
  return server;
}

function stubApi(overrides: Record<string, unknown> = {}): TillApi {
  return {
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, [])),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: "Spanish" },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "en",
      loginDefault: "en",
    }),
    getTill: vi.fn().mockResolvedValue(till),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
      stationId: null,
    }),
    getDeviceStation: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    listStaff: vi.fn().mockResolvedValue([]),
    listDefaultZoneOffers: vi.fn().mockResolvedValue(offers),
    listZoneOffers: vi.fn().mockResolvedValue(offers),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    getTablesState: vi.fn().mockResolvedValue([]),
    listZones: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue(stations),
    getFindBill: vi.fn(async (workingOrderId: string) => ({
      workingOrderId,
      partyId: null,
      edit: null,
    })),
    getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
    logout: vi.fn().mockResolvedValue(undefined),
    getTabLines: vi.fn(async () => ({ settled: true, lines: [sentDish("line-1", 1)] })),
    ...waitingServer(),
    ...overrides,
  } as unknown as TillApi;
}

async function flush(el: TillApp, rounds = 3): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

function emit(source: Element, type: string, detail?: unknown): void {
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

const lock = (el: TillApp) => el.shadowRoot!.querySelector<TillLockScreen>("till-lock-screen");
const counter = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
const waitingList = (el: TillApp) =>
  [
    ...counter(el)
      .shadowRoot!.querySelector("till-counter-floor")!
      .shadowRoot!.querySelectorAll<TillCounterWaiting>("till-counter-waiting"),
  ].find((list) => list.orders.length > 0);
const moveButton = (el: TillApp) =>
  counter(el).shadowRoot!.querySelector<HTMLElement>(
    '[data-order-id="wo-paid"] [data-action="move-station"]',
  );
const dialog = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillStationChoiceDialog>("till-station-choice-dialog");
const dialogRefusal = (el: TillApp) =>
  dialog(el)!.shadowRoot!.querySelector("wt-form-actions")?.error || null;
const alert = (el: TillApp) =>
  appRefusals(el).find((refusal) => refusal.matches('[role="alert"]')) ?? null;
/** Installs the waiting list as a refresh would, without one. */
const listNow = (el: TillApp, rows: CounterWaitingOrder[]) =>
  ((el as unknown as { counterWaiting: CounterWaitingOrder[] }).counterWaiting = rows);

async function signedIn(
  overrides: Record<string, unknown> = {},
  props: Partial<TillApp> = {},
): Promise<TillApp> {
  api = stubApi(overrides);
  const { el } = await mountWidget<TillApp>("till-app", { api, ...props });
  await flush(el);
  emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
  await flush(el);
  const list = waitingList(el);
  if (list?.orders[0]?.status === "settled")
    list.shadowRoot!.querySelector<HTMLButtonElement>(".summary")!.click();
  await flush(el);
  return el;
}

async function openMove(
  overrides: Record<string, unknown> = {},
  props: Partial<TillApp> = {},
): Promise<TillApp> {
  const el = await signedIn(overrides, props);
  moveButton(el)!.click();
  await flush(el);
  return el;
}

async function choose(el: TillApp, stationId = "grill", rounds = 6): Promise<void> {
  emit(dialog(el)!, "station-chosen", { stationId });
  await flush(el, rounds);
}

/** Picks a station in the open dialog's own field, as a person would. */
async function pick(el: TillApp, stationId: string): Promise<void> {
  const field = dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    'wt-combobox[name="station"]',
  )!;
  field.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.click();
  await field.updateComplete;
  const label = field.options.find(({ value }) => value === stationId)!.label;
  [...field.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')]
    .find((row) => row.textContent!.trim() === label)!
    .click();
  await flush(el);
}
const dialogMove = (el: TillApp) =>
  dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!;

function held<T>() {
  let answer!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (answer = resolve));
  return { promise, answer };
}

async function changeOperator(el: TillApp): Promise<void> {
  emit(counter(el), "logout");
  await flush(el);
  emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
  await flush(el);
}

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const sentDish = (id: string, lineNo: number, over: Partial<TabLine> = {}): TabLine => ({
  customerName: "Customer name",
  changesAfterSending: "held-or-waiting",
  id,
  lineNo,
  stationId: "kitchen",
  movable: true,
  name: `Staff dish ${lineNo}`,
  productId: `dish-${lineNo}`,
  parentLineNo: null,
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "5.00",
  servedAt: null,
  courseId: null,
  sentAt: "2026-10-19T10:00:00Z",
  firedAt: "2026-10-19T10:00:00Z",
  state: "queued",
  groupId: null,
  note: "No salt",
  listId: null,
  menuItemId: null,
  parentProductId: null,
  ...over,
});

function placedServer() {
  const order: HeldOrder = {
    zoneId: null,
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    expectedEdit: null,
    id: "wo-placed",
    orderNumber: 12,
    label: "Lunch",
    revision: 7,
    total: "10.00",
    invoiceType: "F2",
    kitchenNote: {
      scope: { workingOrderId: "wo-placed" },
      note: null,
      revision: 0,
      ownerRevision: 7,
    },
    lines: [1, 2].map((n) => ({
      workingOrderLineId: `dish-line-${n}`,
      productId: `dish-${n}`,
      quantity: "1.000",
      note: "No salt",
      product: {
        id: `dish-${n}`,
        name: `Staff dish ${n}`,
        customerName: { en: `Customer dish ${n}` },
        unitPrice: "5.00",
        pricingUnit: "each",
        category: null,
        allergens: null,
      },
    })),
  };
  const server = {
    order,
    lines: {
      revision: 7,
      lines: [
        sentDish("dish-line-1", 1, { changesAfterSending: "never" }),
        sentDish("dish-line-2", 2, { changesAfterSending: "never" }),
      ],
    } as TabLines,
    retrievePlacedOrder: vi.fn(async () => structuredClone(server.order)),
    getTabLines: vi.fn(async () => structuredClone(server.lines)),
    getBillBalance: vi.fn(async (id: string) =>
      balanceOf({ workingOrderId: id, status: "placed" }),
    ),
    moveDishStation: vi.fn(async (_id: string, body: { lineIds: string[]; stationId: string }) => {
      server.order = {
        ...server.order,
        revision: 8,
        kitchenNote: { ...server.order.kitchenNote, ownerRevision: 8 },
      };
      server.lines = {
        ...server.lines,
        revision: 8,
        lines: server.lines.lines.map((line) =>
          body.lineIds.includes(line.id) ? { ...line, stationId: body.stationId } : line,
        ),
      };
      return { revision: 8, stationId: body.stationId, moved: body.lineIds };
    }),
    listCounterWaiting: vi.fn(
      async () =>
        [
          {
            ...paid,
            id: "wo-placed",
            status: "placed",
            settledAt: null,
            canHandOver: false,
            serviceMode: "ticket_then_pay",
            movableDishes: [],
          },
        ] as CounterWaitingOrder[],
    ),
  };
  return server;
}

const basketOf = (el: TillApp) => counter(el).shadowRoot!.querySelector<TillBasket>("till-basket")!;

async function inspectPlaced(overrides: Record<string, unknown> = {}) {
  const server = placedServer();
  const el = await signedIn({ ...server, ...overrides });
  emit(counter(el), "pay-waiting-order", { id: "wo-placed" });
  await flush(el, 6);
  expect(counter(el).stage).toBe("collect");
  expect(basketOf(el).readOnly).toBe(true);
  await userEvent.click(
    basketOf(el).shadowRoot!.querySelector<HTMLElement>('[data-line-detail="1"]')!,
  );
  await flush(el);
  const picker =
    basketOf(el).shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!;
  expect(picker).not.toBeNull();
  return { el, server, picker };
}

it("A738 collection row-panel Move sends exactly its dish and keeps collection facts read-only after refresh", async () => {
  const { el, server, picker } = await inspectPlaced();
  expect(picker.readOnly).toBe(true);
  expect(picker.initialSelections?.note).toBe("No salt");
  expect(counter(el).storedLines).toBeNull();
  expect(basketOf(el).shadowRoot!.querySelector("[data-comp-line]")).toBeNull();
  const action = picker.querySelector<HTMLElement>("[data-move-station]");
  expect(action, "collection inspection must have the dish's current move facts").not.toBeNull();
  await userEvent.click(action!);
  await flush(el);
  expect(dialog(el)?.dishName).toBe("Staff dish 2");
  expect(dialog(el)?.wholeOrder).toBe(false);
  expect(dialog(el)?.currentStationId).toBe("kitchen");
  await choose(el);
  expect(server.moveDishStation).toHaveBeenCalledExactlyOnceWith(
    "wo-placed",
    {
      submissionId: expect.stringMatching(UUID),
      lineIds: ["dish-line-2"],
      stationId: "grill",
      expectedEdit: null,
    },
    { signal: expect.any(AbortSignal) },
  );
  expect(server.retrievePlacedOrder).toHaveBeenCalledTimes(2);
  expect(server.getTabLines).toHaveBeenCalledTimes(2);
  expect(counter(el).stage).toBe("collect");
  expect(counter(el).storedLines).toBeNull();
  expect(counter(el).store.revision).toBe(8);
  expect(counter(el).store.total).toBe("10.00");
  expect(
    counter(el).store.lines.map((line) => [line.workingOrderLineId, line.quantity, line.note]),
  ).toEqual([
    ["dish-line-1", "1", "No salt"],
    ["dish-line-2", "1", "No salt"],
  ]);
  expect(dialog(el)).toBeNull();
  expect(server.lines.lines.map((line) => line.stationId)).toEqual(["kitchen", "grill"]);
});

type MoveInvalidation =
  | "order"
  | "generation"
  | "store revision"
  | "listing revision"
  | "listing order"
  | "movable"
  | "missing line"
  | "dirty"
  | "sending"
  | "edit lock"
  | "order action"
  | "capability"
  | "API"
  | "session"
  | "disconnect";

async function invalidateMove(el: TillApp, reason: MoveInvalidation) {
  const store = counter(el).store;
  const state = el as unknown as {
    counterLines: { orderId: string; revision: number; lines: TabLine[] };
    submitting: boolean;
    capabilities: string[];
  };
  switch (reason) {
    case "order":
      store.loadFrom("replacement", [...store.lines], undefined, 7);
      break;
    case "generation":
      store.loadFrom(store.id, [...store.lines], undefined, 7);
      break;
    case "store revision":
      store.loadFrom(store.id, [...store.lines], undefined, 8);
      break;
    case "listing revision":
      state.counterLines = { ...state.counterLines, revision: 8 };
      break;
    case "listing order":
      state.counterLines = { ...state.counterLines, orderId: "replacement" };
      break;
    case "movable":
      state.counterLines = {
        ...state.counterLines,
        lines: state.counterLines.lines.map((line) => ({ ...line, movable: false })),
      };
      break;
    case "missing line":
      state.counterLines = { ...state.counterLines, lines: [] };
      break;
    case "dirty":
      store.setLineExtras(0, { note: "Later local edit" });
      expect(store.dirty).toBe(true);
      break;
    case "sending":
      store.sending = true;
      break;
    case "edit lock":
      store.lockEdits();
      break;
    case "order action":
      state.submitting = true;
      break;
    case "capability":
      state.capabilities = [];
      break;
    case "API":
      el.api = stubApi();
      break;
    case "session":
      await changeOperator(el);
      break;
    case "disconnect":
      el.remove();
      break;
  }
}

for (const phase of ["while stations load", "before confirmation"])
  it.each<MoveInvalidation>([
    "order",
    "generation",
    "store revision",
    "listing revision",
    "listing order",
    "movable",
    "missing line",
    "dirty",
    "sending",
    "edit lock",
    "order action",
    "capability",
    "API",
    "session",
    "disconnect",
  ])(`A738 row-panel Move rejects %s ${phase}`, async (reason) => {
    const { el, server, picker } = await inspectPlaced();
    const originalApi = api;
    const stationRead = held<Station[]>();
    if (phase === "while stations load")
      vi.mocked(originalApi.listStations).mockReturnValueOnce(stationRead.promise);
    await userEvent.click(picker.querySelector<HTMLElement>("[data-move-station]")!);
    await flush(el);
    const chooser = dialog(el);
    if (phase === "before confirmation") expect(chooser).not.toBeNull();
    await invalidateMove(el, reason);
    if (phase === "while stations load") {
      stationRead.answer(stations);
      await flush(el);
      expect(dialog(el)).toBeNull();
    } else {
      emit(chooser!, "station-chosen", { stationId: "grill" });
      await flush(el);
    }
    expect(server.moveDishStation).not.toHaveBeenCalled();
    expect(originalApi.moveDishStation).not.toHaveBeenCalled();
  });

it.each(["read failure", "preparing", "collected", "no capability"])(
  "A738 collection inspection offers no station action for %s",
  async (reason) => {
    const server = placedServer();
    if (reason === "preparing" || reason === "collected")
      server.lines.lines[1] = {
        ...server.lines.lines[1]!,
        movable: false,
        ...(reason === "preparing" ? { state: "preparing" } : {}),
      };
    const overrides: Record<string, unknown> = {
      ...server,
      ...(reason === "read failure"
        ? { getTabLines: vi.fn().mockRejectedValue({ code: "server.internal" }) }
        : {}),
      ...(reason === "no capability"
        ? { getTill: vi.fn().mockResolvedValue({ ...till, capabilities: [] }) }
        : {}),
    };
    const { el, picker } = await inspectPlaced(overrides);
    expect(picker.querySelector("[data-move-station]")).toBeNull();
    expect(picker.readOnly).toBe(true);
    expect(picker.shadowRoot!.querySelector(".confirm")).toBeNull();
    expect(counter(el).storedLines).toBeNull();
  },
);

it("A738 collection movement refusal keeps the station choice and refreshes its exact order", async () => {
  const moveDishStation = vi
    .fn()
    .mockRejectedValue({ code: "ticket.already_started", stationName: "Grill" });
  const { el, server, picker } = await inspectPlaced({ moveDishStation });
  await userEvent.click(picker.querySelector<HTMLElement>("[data-move-station]")!);
  await flush(el);
  await choose(el);
  expect(moveDishStation).toHaveBeenCalledOnce();
  expect(server.retrievePlacedOrder).toHaveBeenCalledTimes(2);
  expect(dialog(el)?.busy).toBe(false);
  expect(dialogRefusal(el)).toBe(
    t("move_station.refused.ticket.already_started_named").replace("{name}", "Grill"),
  );
  expect(counter(el).stage).toBe("collect");
  expect(counter(el).storedLines).toBeNull();
  expect(counter(el).store.total).toBe("10.00");
});

it.each(["order", "session", "API"])(
  "A738 drops collection movement facts after the %s changes during their read",
  async (reason) => {
    const server = placedServer();
    const read = held<TabLines>();
    const el = await signedIn({ ...server, getTabLines: vi.fn(() => read.promise) });
    emit(counter(el), "pay-waiting-order", { id: "wo-placed" });
    await flush(el);
    expect(counter(el).store.editsLocked).toBe(true);
    if (reason === "order") counter(el).store.loadFrom("replacement", [], undefined, 3);
    if (reason === "session") await changeOperator(el);
    if (reason === "API") el.api = stubApi();
    await flush(el);
    read.answer(server.lines);
    await flush(el, 6);
    expect(counter(el).store.id).not.toBe("wo-placed");
    expect(counter(el).stage).toBe("order");
    await startCounterBasket(el);
    expect(basketOf(el).stationMoveLines).toBeNull();
    expect(server.moveDishStation).not.toHaveBeenCalled();
    expect(counter(el).store.editsLocked).toBe(false);
  },
);

it("A738 collection station confirmation sends once and locks the basket until its refresh", async () => {
  const result = held<{ revision: number }>();
  const moveDishStation = vi.fn(() => result.promise);
  const { el, picker } = await inspectPlaced({ moveDishStation });
  await userEvent.click(picker.querySelector<HTMLElement>("[data-move-station]")!);
  await flush(el);
  await pick(el, "grill");
  dialogMove(el).click();
  dialogMove(el).click();
  await flush(el);
  expect(moveDishStation).toHaveBeenCalledOnce();
  expect(counter(el).store.editsLocked).toBe(true);
  result.answer({ revision: 8 });
  await flush(el, 6);
  expect(dialog(el)).toBeNull();
  expect(counter(el).store.editsLocked).toBe(false);
  expect(counter(el).stage).toBe("collect");
});

it("A738 collection station read is bounded and offers no chooser after a refused read", async () => {
  const { el, picker } = await inspectPlaced();
  let signal: AbortSignal | undefined;
  vi.mocked(api.listStations).mockImplementationOnce((_options) => {
    signal = _options?.signal;
    return new Promise((_resolve, reject) =>
      signal?.addEventListener("abort", () => reject(new DOMException("Timed out", "AbortError")), {
        once: true,
      }),
    );
  });
  try {
    vi.useFakeTimers();
    picker.querySelector<HTMLElement>("[data-move-station]")!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS);
    expect(signal?.aborted).toBe(true);
  } finally {
    vi.useRealTimers();
  }
  await flush(el);
  expect(dialog(el)).toBeNull();
  expect(api.moveDishStation).not.toHaveBeenCalled();
});

describe("till-app: moving a paid counter order to another station", () => {
  it("reads the stations and opens the move dialog headed with the order, at the station its dishes share", async () => {
    const el = await signedIn();
    const reads = vi.mocked(api.listStations).mock.calls.length;

    moveButton(el)!.click();
    await flush(el);

    expect(api.listStations).toHaveBeenCalledTimes(reads + 1);
    const open = dialog(el)!;
    expect(open.mode).toBe("move");
    expect(open.dishName).toBe("#11 Ana");
    expect(open.wholeOrder).toBe(true);
    expect(open.currentStationId).toBe("kitchen");
    expect(open.stations).toEqual(stations);
    expect(api.moveDishStation).not.toHaveBeenCalled();
  });

  it("opens at no station when the order's dishes are at different ones", async () => {
    const el = await openMove(
      waitingServer([
        {
          ...paid,
          movableDishes: [
            { lineId: "line-1", stationId: "kitchen" },
            { lineId: "line-2", stationId: "grill" },
          ],
        },
      ]),
    );

    expect(dialog(el)!.currentStationId).toBeNull();
  });

  it("A773 cancels an unanswered station list and allows a later destination choice", async () => {
    const el = await signedIn();
    const listStations = vi.mocked(api.listStations);
    listStations
      .mockClear()
      .mockImplementationOnce(
        (options?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener(
              "abort",
              () => reject(new DOMException("Timed out", "AbortError")),
              { once: true },
            ),
          ),
      );
    try {
      vi.useFakeTimers();
      moveButton(el)!.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(listStations).toHaveBeenCalledExactlyOnceWith({
        signal: expect.any(AbortSignal),
      });
      const signal = listStations.mock.calls[0]![0]!.signal!;
      expect(signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS);
      expect(signal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
    expect(dialog(el)).toBeNull();
    moveButton(el)!.click();
    await expect.poll(() => dialog(el)).not.toBeNull();
  });

  it("keeps station choices available when the paid dishes cannot be read", async () => {
    const el = await signedIn({ getTabLines: vi.fn().mockRejectedValue(new TypeError()) });
    const failure = counter(el).shadowRoot!.querySelector("[data-first-read-failed] [role=alert]");
    expect(failure?.textContent?.trim()).toBe("Can't reach the box.");
    moveButton(el)!.click();
    await flush(el);
    expect(dialog(el)?.dishName).toBe("#11 Ana");
  });

  it("moves a paid Waiting order the till cannot look up in Find a bill", async () => {
    const getFindBill = vi.fn().mockRejectedValue({ code: "working_order.not_found" });
    const el = await openMove({ getFindBill });
    expect(dialog(el)).not.toBeNull();
    await choose(el, "grill");
    await expect.poll(() => vi.mocked(api.moveDishStation).mock.calls.length).toBe(1);
    expect(getFindBill).not.toHaveBeenCalled();
    expect(vi.mocked(api.moveDishStation).mock.calls[0]![1]).toEqual({
      submissionId: expect.any(String),
      lineIds: ["line-1", "line-2"],
      stationId: "grill",
      expectedEdit: null,
    });
  });

  it("sends one move naming every dish the list holds that is not already at the chosen station, then closes", async () => {
    const el = await openMove();
    listNow(el, [
      {
        ...paid,
        movableDishes: [
          { lineId: "line-2", stationId: "kitchen" },
          { lineId: "line-3", stationId: "kitchen" },
        ],
      },
    ]);

    await choose(el);

    expect(api.moveDishStation).toHaveBeenCalledOnce();
    expect(api.moveDishStation).toHaveBeenCalledWith(
      "wo-paid",
      {
        submissionId: expect.stringMatching(UUID),
        lineIds: ["line-2", "line-3"],
        stationId: "grill",
        expectedEdit: null,
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(dialog(el)).toBeNull();
  });

  it("reads the waiting list again after the move, never the kitchen queue", async () => {
    const server = waitingServer();
    server.moveDishStation.mockImplementation(async (_id, body) => {
      server.waiting = [{ ...paid, movableDishes: [] }];
      return { revision: 2, stationId: body.stationId, moved: [] };
    });
    const el = await openMove(server);
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;

    await choose(el);

    expect(api.getStationQueue).not.toHaveBeenCalled();
    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads + 1);
    expect(moveButton(el)).toBeNull();
  });

  it("says the dishes moved when the waiting list cannot be read after the move", async () => {
    const el = await openMove();
    vi.mocked(api.listCounterWaiting).mockRejectedValue(new TypeError("Failed to fetch"));

    await choose(el);

    const notice = el.shadowRoot!.querySelector<HTMLElement>('[data-refresh-notice="waiting"]')!;
    expect(notice.textContent).toContain(t("refresh.waiting_after_move"));
  });

  it("a refusal whose order still has dishes to move keeps the dialog open, in the order's words", async () => {
    const el = await openMove({
      moveDishStation: vi.fn().mockRejectedValue({ code: "ticket.already_started" }),
    });
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;

    await choose(el);

    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads + 1);
    expect(dialog(el)).not.toBeNull();
    expect(dialog(el)!.busy).toBe(false);
    expect(dialogRefusal(el)).toBe(t("move_station.order_refused.ticket.already_started"));
    expect(alert(el)).toBeNull();
  });

  it("a refusal whose order has left the list closes the dialog and says it in the till's message line", async () => {
    const server = waitingServer();
    server.moveDishStation.mockImplementation(async () => {
      server.waiting = [];
      throw { code: "ticket.already_started", stationName: "Grill" };
    });
    const el = await openMove(server);

    await choose(el);

    expect(dialog(el)).toBeNull();
    expect(alert(el)!.textContent!.trim()).toBe(
      t("move_station.order_refused.ticket.already_started_named").replace("{name}", "Grill"),
    );
  });

  it("a refusal whose order has nothing left to move closes the dialog too", async () => {
    const server = waitingServer();
    server.moveDishStation.mockImplementation(async () => {
      server.waiting = [{ ...paid, movableDishes: [] }];
      throw { code: "route.station_inactive" };
    });
    const el = await openMove(server);

    await choose(el);

    expect(dialog(el)).toBeNull();
    expect(alert(el)).not.toBeNull();
  });

  it.each([
    ["has left the list", [] as CounterWaitingOrder[]],
    ["has nothing left to move", [{ ...paid, movableDishes: [] }]],
    [
      "has every dish at the chosen station already",
      [{ ...paid, movableDishes: [{ lineId: "line-1", stationId: "grill" }] }],
    ],
  ])(
    "sends nothing, and closes, when the order %s before the station is chosen",
    async (_how, rows) => {
      const server = waitingServer();
      const el = await openMove(server);
      expect(dialog(el)).not.toBeNull();
      server.waiting = rows;
      listNow(el, rows);
      await flush(el);

      if (rows.length === 0) {
        await expect
          .poll(() => counter(el).shadowRoot!.querySelector("till-counter-floor"))
          .not.toBeNull();
        expect(waitingList(el)).toBeUndefined();
        await expect.poll(() => dialog(el)).toBeNull();
      } else await choose(el);

      expect(api.moveDishStation).not.toHaveBeenCalled();
      expect(dialog(el)).toBeNull();
    },
  );

  it("sends the first 100 of 101 movable dishes, the most one move takes", async () => {
    const movableDishes = Array.from({ length: 101 }, (_, n) => ({
      lineId: `line-${n}`,
      stationId: "kitchen",
    }));
    const el = await openMove(waitingServer([{ ...paid, movableDishes }]));

    await choose(el);

    const sent = vi.mocked(api.moveDishStation).mock.calls[0]![1].lineIds;
    expect(sent).toEqual(movableDishes.slice(0, 100).map((dish) => dish.lineId));
  });

  it("a second move to the same station sends only the dishes the first left behind", async () => {
    const movableDishes = Array.from({ length: 101 }, (_, n) => ({
      lineId: `line-${n}`,
      stationId: "kitchen",
    }));
    const server = waitingServer([{ ...paid, movableDishes }]);
    const el = await openMove(server);
    await choose(el);
    expect(dialog(el)).toBeNull();

    moveButton(el)!.click();
    await flush(el);
    expect(dialog(el)!.currentStationId).toBeNull();
    await choose(el);

    const calls = vi.mocked(api.moveDishStation).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]![1].lineIds).toEqual(movableDishes.slice(0, 100).map((dish) => dish.lineId));
    expect(calls[1]![1].lineIds).toEqual(["line-100"]);
    expect(server.waiting[0]!.movableDishes).toEqual(
      movableDishes.map((dish) => ({ ...dish, stationId: "grill" })),
    );
  });

  it("is not offered on a device whose profile may not take orders", async () => {
    const el = await signedIn({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: [] }),
    });

    expect(counter(el).shadowRoot!.querySelector("[data-waiting-hand-over]")).not.toBeNull();
    expect(moveButton(el)).toBeNull();
  });

  it("a refusal arriving after the operator signed out shows nothing to the next one", async () => {
    let refuse!: (error: unknown) => void;
    const el = await openMove({
      moveDishStation: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    });
    await choose(el);

    emit(counter(el), "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
    await flush(el);
    const queueReads = vi.mocked(api.getStationQueue).mock.calls.length;
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
    refuse({ code: "ticket.already_started" });
    await flush(el, 6);

    expect(api.getStationQueue).toHaveBeenCalledTimes(queueReads);
    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
    expect(dialog(el)).toBeNull();
    expect(alert(el)).toBeNull();
  });

  it("opens nothing when the operator signs out while the stations are read", async () => {
    const el = await signedIn();
    let answer!: (rows: Station[]) => void;
    vi.mocked(api.listStations).mockImplementationOnce(
      () => new Promise<Station[]>((resolve) => (answer = resolve)),
    );
    moveButton(el)!.click();
    await flush(el);

    emit(counter(el), "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
    await flush(el);
    answer(stations);
    await flush(el);

    expect(dialog(el)).toBeNull();
  });

  it("a second press of Move to station while the stations are read reads them once and opens one dialog", async () => {
    const el = await signedIn();
    const reads = vi.mocked(api.listStations).mock.calls.length;
    const stationsRead = held<Station[]>();
    vi.mocked(api.listStations).mockImplementation(() => stationsRead.promise);

    moveButton(el)!.click();
    await flush(el);
    moveButton(el)!.click();
    await flush(el);
    stationsRead.answer(stations);
    await flush(el);

    expect(api.listStations).toHaveBeenCalledTimes(reads + 1);
    expect(el.shadowRoot!.querySelectorAll("till-station-choice-dialog")).toHaveLength(1);
    expect(dialog(el)!.currentStationId).toBe("kitchen");
  });

  it("a second press of the dialog's Move handled before the till redraws sends no second move", async () => {
    const el = await openMove();
    await pick(el, "grill");

    dialogMove(el).click();
    dialogMove(el).click();
    await flush(el, 6);

    expect(api.moveDishStation).toHaveBeenCalledOnce();
    expect(dialog(el)).toBeNull();
  });

  it("does not read the waiting list when the operator changes while a move that succeeds is out", async () => {
    const move = held<{ revision: number; stationId: string; moved: never[] }>();
    const el = await openMove({ moveDishStation: vi.fn(() => move.promise) });
    await choose(el);
    expect(api.moveDishStation).toHaveBeenCalledOnce();

    await changeOperator(el);
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
    move.answer({ revision: 2, stationId: "grill", moved: [] });
    await flush(el, 6);

    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
    expect(api.getStationQueue).not.toHaveBeenCalled();
  });

  it("does not read the waiting list when the operator changes while a move that is refused is out", async () => {
    let refuse!: (error: unknown) => void;
    const el = await openMove({
      moveDishStation: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    });
    await choose(el);
    expect(api.moveDishStation).toHaveBeenCalledOnce();

    await changeOperator(el);
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
    refuse({ code: "ticket.already_started" });
    await flush(el, 6);

    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
    expect(api.getStationQueue).not.toHaveBeenCalled();
    expect(dialog(el)).toBeNull();
    expect(alert(el)).toBeNull();
  });
});

describe("till-app: a box update while a station move still waits for the server", () => {
  it("shows the bar instead of reloading after an idle sign-out", async () => {
    const activity = {
      configure: vi.fn(),
      noteInteraction: vi.fn(),
      reacquire: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const reload = vi.fn();
    const moveDishStation = vi.fn(() => new Promise(() => {}));
    const el = await openMove({ moveDishStation }, { reload, sessionActivity: activity as never });
    await choose(el);
    expect(moveDishStation).toHaveBeenCalledOnce();

    (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
    await flush(el, 6);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]")).not.toBeNull();
  });
});

it("offers Start now until the kitchen has received every scheduled dish", async () => {
  const collection = {
    wantedAt: "2030-07-01T10:30:00.000Z",
    prepareAt: "2030-07-01T10:10:00.000Z",
    releasedAt: null,
  };
  const later = { ...paid, collection, canHandOver: false, movableDishes: [] };
  const server = waitingServer([later]);
  const pending = held<void>();
  const startCollectionNow = vi
    .fn()
    .mockRejectedValueOnce({ code: "service_zone.not_allowed" })
    .mockRejectedValueOnce({ code: "station.no_default", dishes: "Soup" })
    .mockReturnValue(pending.promise);
  const el = await signedIn({ ...server, startCollectionNow });
  const root = counter(el).shadowRoot!;
  expect(root.querySelector("[data-draft-pane] wt-menu-row")).toMatchObject({
    label: clockTime(Date.parse(collection.wantedAt)),
    description: "Online · paid",
    value: "€18.00",
    action: false,
  });
  const right = (node: Element) => node.getBoundingClientRect().right;
  try {
    for (const width of [390, 820, 1280]) {
      await pageAt(width, 844);
      expect
        .soft(
          right(root.querySelector(".collection-summary")!.shadowRoot!.querySelector(".trailing")!),
        )
        .toBeCloseTo(right(root.querySelector(".row-price")!), 0);
    }
  } finally {
    await resetPage();
  }
  const start = () => root.querySelector<HTMLButtonElement>('[data-action="start-now"]');
  expect.soft(start()?.querySelector('wt-icon[name="menu-fire"]')).toBeTruthy();
  expect(start()?.querySelector("wt-menu-row")?.label).toBe("Start now");
  expect(root.querySelector("[data-waiting-hand-over]")).toBeNull();
  await userEvent.click(root.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!);
  await userEvent.click(start()!);
  await flush(el);
  expect(startCollectionNow).toHaveBeenCalledWith(paid.id, { signal: expect.any(AbortSignal) });

  expect
    .soft(alert(el)?.textContent)
    .toContain("This device's profile does not work in that area.");
  start()!.click();
  await flush(el);
  expect.soft(alert(el)?.textContent).toContain("No prep station can make Soup.");
  const released = { ...paid, collection: { ...collection, releasedAt: collection.prepareAt } };
  listNow(el, [{ ...released, canHandOver: false, unsentLineIds: ["line-1"] }]);
  await flush(el);
  expect(start()).not.toBeNull();
  start()!.click();
  await flush(el);
  expect.soft(start()?.disabled).toBe(true);
  start()!.click();
  expect.soft(startCollectionNow).toHaveBeenCalledTimes(3);
  server.waiting = [released];
  pending.answer();
  await flush(el);
  expect.soft(root.querySelector("till-counter-floor")).toBeTruthy();
  emit(counter(el), "open-paid-order", { id: paid.id });
  listNow(el, [released]);
  await flush(el);
  expect(start()).toBeNull();
});

it("asks about only the dishes that missed the kitchen before handing over a collection", async () => {
  const at = "2030-07-01T10:30:00.000Z";
  const order = {
    ...paid,
    canHandOver: false,
    collection: { wantedAt: at, prepareAt: at, releasedAt: at },
    counts: { ...paid.counts, ordered: 2, unsent: 1, waiting: 1 },
    unsentLineIds: ["soup"],
    items: ["Fish", "Soup"].map((name) => ({
      lineId: name.toLowerCase(),
      name,
      quantity: "1",
      note: null,
      extras: [],
    })),
  };
  const server = waitingServer([order]);
  const markCollected = vi.fn().mockResolvedValue(undefined);
  const el = await signedIn({ ...server, markCollected });
  const root = counter(el).shadowRoot!;
  const handOver = () => root.querySelector<HTMLElement>("[data-waiting-hand-over]");
  expect(handOver()).toBeNull();
  listNow(el, [{ ...order, counts: { ...order.counts, waiting: 0, ready: 1 } }]);
  await flush(el);
  expect(handOver()).not.toBeNull();
  await userEvent.click(handOver()!);
  await flush(el);
  const dialog = root.querySelector<HTMLElementTagNameMap["wt-dialog"]>("wt-dialog[data-unsent]")!;
  expect.soft(getComputedStyle(dialog.querySelector("ul")!).paddingInlineStart).toBe("0px");
  expect.soft(dialog.heading).toBe("Hand over Ana’s order");
  expect.soft(dialog.textContent).toContain("This dish did not reach the kitchen. Is it ready?");
  expect(dialog.textContent).toContain("Soup");
  expect(dialog.textContent).not.toContain("Fish");
  expect(markCollected).not.toHaveBeenCalled();
  await userEvent.click(dialog.querySelector("wt-button[variant=primary]")!);
  await flush(el);
  expect(markCollected).toHaveBeenCalledWith(paid.id, expect.stringMatching(UUID), {
    signal: expect.any(AbortSignal),
    confirmedUnsent: ["soup"],
  });
});

it("returns to the list when Start now finishes during a retry of the dishes", async () => {
  const at = "2030-07-01T10:30:00.000Z";
  const server = waitingServer([
    { ...paid, collection: { wantedAt: at, prepareAt: at, releasedAt: null }, canHandOver: false },
  ]);
  const pending = held<void>();
  const el = await signedIn({
    ...server,
    getTabLines: vi
      .fn()
      .mockRejectedValueOnce(new TypeError())
      .mockResolvedValue({ settled: true, lines: [] }),
    startCollectionNow: () => pending.promise,
  });
  const root = counter(el).shadowRoot!;
  root.querySelector<HTMLElement>('[data-action="start-now"]')!.click();
  await flush(el);
  root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await flush(el);
  expect(root.querySelector("[data-first-read-failed]")).toBeNull();
  pending.answer();
  await flush(el);
  expect(root.querySelector("till-counter-floor")).toBeTruthy();
});

it.each(["Later", "Preparing", "Ready"])(
  "opens cancellation for a paid collection in %s without Full invoice",
  async (stage) => {
    const time = "2030-07-01T10:30:00.000Z";
    const order = {
      ...paid,
      collection: { wantedAt: time, prepareAt: time, releasedAt: stage === "Later" ? null : time },
      canHandOver: stage === "Ready",
      counts: {
        ...paid.counts,
        waiting: stage === "Preparing" ? 1 : 0,
        ready: stage === "Ready" ? 1 : 0,
      },
    };
    const refunds = fakeGiveBackApi({ ...VIEW, ways: [CARD] });
    const el = await signedIn({
      ...waitingServer([order]),
      ...refunds,
      getFindBill: vi.fn().mockResolvedValue({ saleId: "sale-1", invoiceType: "F2" }),
      getTransactionReceipt: vi
        .fn()
        .mockResolvedValue({ ...invoiceOf("17.00"), orderNumber: 11, orderLabel: "Ana" }),
      getRefundableTenders: vi.fn().mockResolvedValue([]),
    });
    const root = counter(el).shadowRoot!;
    expect(root.querySelector("[data-choose-bill-invoice]")).toBeNull();
    const cancel = root.querySelector<HTMLButtonElement>('[data-action="cancel-collection"]');
    expect(cancel?.nextElementSibling).toBeNull();
    expect(cancel?.querySelector("wt-menu-row")?.label).toBe("Cancel and refund");
    await userEvent.click(
      root.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!,
    );
    await userEvent.click(cancel!);
    await flush(el, 6);
    expect(refunds.previewGiveBack).toHaveBeenCalledWith(
      "sale-1",
      expect.objectContaining({ cancelCollectionId: paid.id }),
    );
    const dialog = () => el.shadowRoot!.querySelector("till-give-back-dialog");
    const opened = dialog()!;
    expect(opened).toBeTruthy();
    const bar = opened.shadowRoot!.querySelector("wt-top-bar")!;
    expect(bar.subtitle).toBe("No. 11 · Ana");
    expect(bar.backLabel).toBe("No. 11");
    if (stage === "Ready") {
      opened.shadowRoot!.querySelector("wt-combobox[name=reason]")!.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: "complaint" },
          bubbles: true,
          composed: true,
        }),
      );
      await flush(el);
    }
    listNow(el, []);
    await flush(el);
    expect(dialog()).toBe(opened);
    const closed = new Promise<void>((resolve) =>
      opened.addEventListener("give-back-close", () => resolve(), { once: true }),
    );
    refundBackButton(opened).click();
    if (stage === "Ready") {
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      await expect.poll(() => question.open).toBe(true);
      expect(dialog()).toBe(opened);
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
      await flush(el);
      expect(opened.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
      expect(opened.shadowRoot!.querySelector("wt-combobox[name=reason]")).toHaveProperty(
        "value",
        "complaint",
      );
      refundBackButton(opened).click();
      await expect.poll(() => question.open).toBe(true);
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    }
    await closed;
    await el.updateComplete;
    expect(dialog()).toBeNull();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull());
    expect(refunds.giveBack).not.toHaveBeenCalled();
  },
);

it("keeps collection cancellation off ordinary paid counter orders", async () => {
  const el = await signedIn({
    getFindBill: vi.fn().mockResolvedValue({ saleId: "sale-1", invoiceType: "F2" }),
  });
  const root = counter(el).shadowRoot!;
  expect(moveButton(el)).toBeTruthy();
  expect(root.querySelector('[data-action="cancel-collection"]')).toBeNull();
});

const collectionTime = "2030-07-01T10:30:00.000Z";
const refundedCollection: CounterWaitingOrder = {
  ...paid,
  total: "0.00",
  collection: {
    wantedAt: collectionTime,
    prepareAt: collectionTime,
    releasedAt: collectionTime,
  },
  items: [{ lineId: "soup", name: "Soup", quantity: "2", note: null, extras: [] }],
};

it("asks once before cancelling a collection whose money has all gone back", async () => {
  const server = waitingServer([{ ...refundedCollection, total: "0.50" }]);
  const pending = held<void>();
  const cancelRefundedCollection = vi
    .fn()
    .mockRejectedValueOnce({ code: "management.request_invalid", reason: "pending" })
    .mockRejectedValueOnce({ code: "working_order.already_collected" })
    .mockRejectedValueOnce({ code: "management.request_invalid" })
    .mockReturnValue(pending.promise);
  const el = await signedIn({
    ...server,
    cancelRefundedCollection,
    getFindBill: vi.fn().mockResolvedValue({ saleId: "sale-1", invoiceType: "F2" }),
  });
  const root = counter(el).shadowRoot!;
  const refund = () => root.querySelector('[data-action="cancel-collection"]');
  const row = () => root.querySelector<HTMLButtonElement>('[data-action="cancel-refunded"]');
  expect(refund()).not.toBeNull();
  expect(row()).toBeNull();
  server.waiting = [refundedCollection];
  listNow(el, [refundedCollection]);
  await flush(el);
  expect(refund()).toBeNull();
  expect(row()?.nextElementSibling).toBeNull();
  expect(row()?.querySelector("wt-menu-row")?.label).toBe("Cancel order");
  expect(row()?.querySelector("wt-icon")).not.toBeNull();

  const question = () =>
    root.querySelector<HTMLElementTagNameMap["wt-dialog"]>("wt-dialog[data-cancel-order]");
  const ask = async () => {
    row()!.click();
    await flush(el);
    return question()!;
  };
  const opened = await ask();
  expect(opened.heading).toBe("Cancel No. 11 · Ana");
  listNow(el, [{ ...refundedCollection, label: null }]);
  await flush(el);
  expect(question()?.heading).toBe("Cancel No. 11");
  expect(getComputedStyle(opened.querySelector("ul")!).paddingInlineStart).toBe("0px");
  expect(opened.querySelector("[data-preview-dish]")?.textContent).toContain("Soup");
  opened.querySelector<HTMLElement>("wt-button[slot=cancel]")!.click();
  await flush(el);
  expect(question()).toBeNull();
  expect(cancelRefundedCollection).not.toHaveBeenCalled();

  const confirm = async () => {
    (await ask()).querySelector<HTMLElement>("wt-button[variant=danger]")!.click();
    await flush(el);
    expect(question()).toBeNull();
  };
  for (const words of [
    "A refund on this order is already under way.",
    "This order has already been handed over",
    "Request unsuccessful, please try again.",
  ]) {
    await confirm();
    expect(alert(el)?.textContent).toContain(words);
  }
  await confirm();
  expect(cancelRefundedCollection).toHaveBeenLastCalledWith(paid.id, {
    signal: expect.any(AbortSignal),
  });
  expect(cancelRefundedCollection).toHaveBeenCalledTimes(4);
  expect(row()?.disabled).toBe(true);
  server.waiting = [];
  pending.answer();
  await flush(el);
  expect(root.querySelector("till-counter-floor")).toBeTruthy();
});

it("closes the cancel question when the price changes, the till stops taking orders or the box cannot be reached", async () => {
  const el = await signedIn(waitingServer([refundedCollection]));
  const screen = counter(el);
  const root = screen.shadowRoot!;
  const question = () => root.querySelector("[data-cancel-order]");
  const ask = async () => {
    root.querySelector<HTMLElement>('[data-action="cancel-refunded"]')!.click();
    await flush(el);
    expect(question()).not.toBeNull();
  };
  await ask();
  for (const total of ["18.00", "0.00"]) {
    listNow(el, [{ ...refundedCollection, total }]);
    await flush(el);
    expect(question()).toBeNull();
  }
  await ask();
  for (const takesOrders of [false, true]) {
    screen.canEditKitchenNote = takesOrders;
    await screen.updateComplete;
    expect(question()).toBeNull();
  }
  await ask();
  screen.ordersUnreachable = true;
  await screen.updateComplete;
  expect(question()).toBeNull();
});

it("offers no cancel for a wholly refunded collection on a till that takes no orders", async () => {
  const el = await signedIn({
    ...waitingServer([refundedCollection]),
    getFindBill: vi.fn().mockResolvedValue({ saleId: "sale-1", invoiceType: "F2" }),
  });
  const screen = counter(el);
  expect(screen.shadowRoot!.querySelector('[data-action^="cancel-"]')).not.toBeNull();
  screen.canEditKitchenNote = false;
  await screen.updateComplete;
  expect(screen.shadowRoot!.querySelector('[data-action^="cancel-"]')).toBeNull();
});
