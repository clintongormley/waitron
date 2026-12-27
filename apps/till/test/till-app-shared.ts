import { pressBack, reopenSentOrder } from "./window-back.js";
import { moveTitle } from "../src/widgets/held-orders.js";
import { appRefusals, receiptLine } from "./order-refusal.js";
import { spanishHam, spanishHamForCustomer, spanishCharcuterie } from "./i18n/till-app-text.js";
import { diskFullNotice } from "./bill-pay-app.js";
import { deviceZonesFixture } from "./device-zones.js";
import type { TillFindBillScreen } from "../src/screens/till-find-bill-screen.js";
import { billRow, transactionRow } from "./find-bill-fixtures.js";
import { userEvent } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, expect, vi, type Mock } from "vitest";
import { cleanupWidgets } from "../src/widgets/test-helpers.js";
import { TillApp } from "../src/till-app.js";
import { setLocale } from "../src/i18n/t.js";
import type { TillCounterScreen } from "../src/screens/till-counter-screen.js";
import type { TillTicketView } from "../src/screens/till-ticket-view.js";
import type { TillFloorScreen } from "../src/screens/till-floor-screen.js";
import type { TillTableOrderScreen } from "../src/screens/till-table-order-screen.js";
import type { TillStationScreen } from "../src/screens/till-station-screen.js";
import type { FormFactor } from "../src/layout.js";
import type { HeldOrder, HeldOrderSummary } from "../src/api/orders-api.js";
import type { FloorZone, TableState } from "../src/api/floor-api.js";
import type { ResolvedKitchenScreen } from "../src/api/device-session-api.js";
import type { TillProduct } from "../src/api/menu-api.js";
import {
  counter,
  currentApi,
  emit,
  flush,
  openMore,
  resetDraftServer,
  shell,
  toCounter,
} from "./till-app-fixture.js";

export const alertShown = (el: Element): Element | null =>
  receiptLine(el) ??
  appRefusals(el).find((refusal) => refusal.matches('[role="alert"]')) ??
  el.shadowRoot!.querySelector('[role="alert"]');
/** The recovery link a refusal carries, in an order's foot or in the app's page. */
export const recoveryLink = (el: Element): Element | null =>
  appRefusals(el)
    .map((refusal) => refusal.querySelector("a[data-recovery]"))
    .find((link) => link !== null) ?? el.shadowRoot!.querySelector("a[data-recovery]");
/** Every name on the menu grid but the Counter's custom item tile, which is no dish. */
export const DISH_NAMES = '.name:not([data-kind="custom_item"] *)';

export const ham: TillProduct = {
  id: "jamon",
  menuItemId: "menu-item-jamon",
  name: spanishHam,
  customerName: { es: spanishHamForCustomer },
  pricingUnit: "weight",
  unitPrice: "10.00",
  category: spanishCharcuterie,
  allergens: null,
  menuId: "cat-default",
  menuName: "Carta",
};

export const heldSummary: HeldOrderSummary = {
  zoneId: null,
  items: [],
  id: "wo-1",
  orderNumber: 5,
  label: "Table 4",
  counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 0 },
  total: "3.00",
  outstanding: "3.00",
  hasPayments: false,
  partyId: null,
  billNumber: null,
  billName: null,
  openedAt: "2026-08-05T10:00:00.000Z",
  signals: [],
};

export const parkedAtCounter = { ...heldSummary, zoneId: "zone-counter" };

export const floorZone: FloorZone = {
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
};

export const freeTable: TableState = {
  id: "t1",
  label: "1",
  shortName: "1",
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
};

export const openTable: TableState = {
  id: "t2",
  label: "2",
  shortName: "2",
  zoneId: "z1",
  state: "open-tab",
  condition: "free",
  hasOpenTab: true,
  tabLineCount: 2,
  tabTotal: "12.00",
  pendingDeliveries: 0,
  pendingToServe: 1,
  readyToServe: 0,
  timingBand: "fresh",
  nextReservation: null,
  today: null,
  signals: [],
  party: {
    kitchenNote: { scope: { partyId: "v-2" }, note: null, revision: 0, ownerRevision: 3 },
    id: "v-2",
    revision: 3,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: "2",
    openingBillId: "wo-7",
    outstanding: "12.00",
    billCount: 1,
    tableIds: ["t2"],
    unsentDrafts: [],
    reminder: null,
  },
};

export const phoneFormFactor = "pos" as const;

export const diskStopEquipment = { roles: [], notices: [diskFullNotice] };

export const stationScreen: ResolvedKitchenScreen = {
  kind: "station",
  available: true,
  stations: [],
  zones: null,
  showNonPassStations: true,
};

export const kdsFormFactor: FormFactor = "kds";

export function counterOrderAfterCard(id: string): HeldOrder {
  return {
    id,
    zoneId: "zone-counter",
    serviceMode: "prepay",
    expectedEdit: null,
    kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
    orderNumber: 5,
    label: null,
    revision: 0,
    total: "3.00",
    invoiceType: "F2",
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
  };
}
export async function sendCounterAndReopen(el: TillApp, over: Partial<HeldOrder> = {}) {
  const c = counter(el)!;
  const id = c.store.id;
  currentApi.retrievePlacedOrder = vi.fn().mockResolvedValue({
    ...counterOrderAfterCard(id),
    serviceMode: "ticket_then_pay",
    ...over,
  });
  await pressBack(el, () => emit(c, "place-order"));
  await reopenSentOrder(el, id);
}

export function startOnMenu() {
  localStorage.removeItem("waitron.orderStart." + JSON.stringify([location.origin, "till-dev"]));
}

export const ticket = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTicketView>("till-ticket-view, till-settlement-document-dialog");
export function closeTicket(el: TillApp): void {
  const view = ticket(el)!;
  emit(
    view,
    view.localName === "till-settlement-document-dialog" ? "settlement-close" : "new-sale",
  );
}
export async function openFiledReceipt(el: TillApp): Promise<void> {
  await pressBack(el, () => closeTicket(el));
  emit(shell(el)!, "find-bill");
  await flush(el);
  const view = el.shadowRoot!.querySelector("till-find-bill-screen")!;
  emit(view, "find-transaction-open", { row: transactionRow() });
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-ticket-view")).not.toBeNull();
}

/** Print again on a found receipt: open its sheet, make any choices, then press its Print. */
export async function printAgain(el: TillApp, choose: Record<string, string> = {}) {
  const root = ticket(el)!.shadowRoot!;
  await userEvent.click(root.querySelector<HTMLElement>("[data-test=reprint]")!);
  await flush(el);
  for (const [name, value] of Object.entries(choose)) {
    const box = root.querySelector<HTMLElement & { value: string }>(`wt-combobox[name=${name}]`);
    expect(box, name).not.toBeNull();
    await chooseOption(box!, value);
  }
  await userEvent.click(root.querySelector<HTMLElement>("[data-print-again]")!);
  await flush(el);
}

export const activeTabGrid = (el: TillApp) => counter(el) ?? el;
export const selectTab = (el: TillApp, key: string): void =>
  emit(shell(el)!, "screen-select", { screen: key });

export const floor = (el: TillApp) =>
  (activeTabGrid(el)?.shadowRoot?.querySelector("till-floor-screen") as TillFloorScreen | null) ??
  null;

export const station = (el: TillApp) =>
  (el.shadowRoot!.querySelector<TillStationScreen>("till-station-screen") ??
    (activeTabGrid(el)?.shadowRoot?.querySelector(
      "till-station-screen",
    ) as TillStationScreen | null) ??
    null) as TillStationScreen | null;
export const enrolScreen = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("till-enrol-screen");
export const chooser = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElement & { list?: unknown }>("till-device-chooser");

export const tableOrder = (el: TillApp) =>
  (el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen") ??
    (activeTabGrid(el)?.shadowRoot?.querySelector(
      "till-table-order-screen",
    ) as TillTableOrderScreen | null) ??
    null) as TillTableOrderScreen | null;

export async function openCounterLine(counter: TillCounterScreen, index = 0) {
  const basket = counter.shadowRoot!.querySelector("till-basket")!;
  await userEvent.click(
    basket.shadowRoot!.querySelector<HTMLElement>(`[data-draft-row="${index}"]`)!,
  );
  await counter.updateComplete;
  return basket.querySelector<HTMLElement>(`[data-draft-open="${index}"]`)!;
}

export const counterFloor = (el: TillApp) =>
  counter(el)?.shadowRoot?.querySelector("till-counter-floor")?.shadowRoot;

export const parkedList = (el: TillApp) => counterFloor(el)?.querySelector("till-held-orders");

export async function openCounterFloor(el: TillApp) {
  emit(shell(el)!, "screen-select", { screen: "counter", counterFloor: true });
  await flush(el);
  const current = counter(el)!;
  if (counterFloor(el) || current.store.persisted || current.store.lineCount > 0) return;
  current.backToCounter();
  await flush(el);
}

export async function openParkedMove(list: HTMLElementTagNameMap["till-held-orders"]) {
  const order = list.orders[0]!;
  list.openPicker({ id: order.id, bill: moveTitle(order) });
  await list.updateComplete;
}

export async function openFindBillFromMore(el: TillApp) {
  if (counter(el)?.counterFloor && !counterFloor(el)) await openCounterFloor(el);
  const menu = await openMore(el);
  await userEvent.click(menu.querySelector<HTMLElement>(".find-bill")!);
}

/** Boots, logs in, opens the floor, then opens `table`'s tab — leaving the app on the table-order
 * screen. The app must be mounted with `getTablesState` returning `table` so the floor has it. */
export async function toTableOrder(el: TillApp, table: TableState): Promise<TillTableOrderScreen> {
  await toCounter(el, true, ["payment.take"]);
  selectTab(el, "floor");
  await flush(el);
  emit(floor(el)!, "open-table", { tableId: table.id, seated: table.hasOpenTab });
  await flush(el);
  return tableOrder(el)!;
}
export const zonesWithoutNamedStart = (): Mock =>
  vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null));

/** The next menu load waits until the returned function lets it load or fail. */
export async function holdMenu(): Promise<(outcome?: "loads" | "fails") => void> {
  const zoneOffers = await currentApi.listDefaultZoneOffers();
  let finish!: (value: typeof zoneOffers) => void;
  let fail!: (error: unknown) => void;
  vi.mocked(currentApi.listDefaultZoneOffers).mockImplementationOnce(
    () =>
      new Promise((done, refuse) => {
        finish = done;
        fail = refuse;
      }),
  );
  return (outcome = "loads") =>
    outcome === "loads" ? finish(zoneOffers) : fail({ code: "server.internal" });
}

export async function selectDebt(el: TillApp, id = "wo-debt") {
  const view = el.shadowRoot!.querySelector<TillFindBillScreen>("till-find-bill-screen")!;
  emit(view, "find-bill-open", { row: billRow({ workingOrderId: id }) });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).not.toBeNull(),
  );
  const collector = el.shadowRoot!.querySelector("till-find-bill-dialog")!;
  await collector.updateComplete;
  return collector;
}

beforeEach(() => {
  for (const key of Object.keys(localStorage))
    if (key.startsWith("waitron.zoneMenu.") || key.startsWith("waitron.kitchenDisplayLanguage."))
      localStorage.removeItem(key);
  setLocale("es-ES");
  resetDraftServer();
});
const initialUrl = location.href;
const initialPageLanguage = document.documentElement.lang;
afterEach(() => {
  cleanupWidgets();
  document.documentElement.lang = initialPageLanguage;
  if (vi.isMockFunction(history.pushState)) vi.mocked(history.pushState).mockRestore();
  history.replaceState(null, "", initialUrl);
});

export const BOX = "https://box.deli.test";
export const CLOUD = "https://cloud.deli.test";

/** A fetch that always fails at the network level. */
export function probeFetch(): typeof fetch {
  return vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
}

export function memoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

export async function answerCounterMoveIfAsked(el: TillApp): Promise<void> {
  const form = el.shadowRoot!.querySelector("till-party-allergy-dialog");
  if (!form || form.busy || form.retryOnly) return;
  await form.updateComplete;
  await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await flush(el);
}

export function counterMovePreview() {
  return vi.fn(
    async (
      billId: string,
      to: { tableId: string },
      revisions: { otherPartyId?: string | null; expectedOtherPartyRevision?: number },
    ) => ({
      billId,
      tableId: to.tableId,
      partyId: revisions.otherPartyId ?? null,
      snapshot:
        revisions.otherPartyId == null
          ? null
          : {
              answer: "none",
              revision: revisions.expectedOtherPartyRevision,
              guests: [],
              ticks: [],
              changedAt: null,
              changedBy: null,
            },
      dishes: [],
    }),
  );
}

export async function discardBasketChanges(el: TillApp): Promise<void> {
  await flush(el);
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  expect(question.open).toBe(true);
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await flush(el);
}
