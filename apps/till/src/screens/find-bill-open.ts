import type { TillApi } from "../api/client.js";
import { readyToHandOver } from "../state/counter-ready.js";
import type { BillRefunds } from "./till-bill-refund.js";
import type { BillRow } from "../api/find-bill-types.js";
import type { FoundBillOpening, FoundBillOpeningHost } from "./found-bill-opening.js";
import type { TableState } from "../api/floor-api.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "../api/orders-api.js";
import type { TillLiveConnection } from "../api/live-connection.js";

export interface BillSnapshot {
  zones?: readonly import("../api/floor-api.js").FloorZone[];
  devices: import("../widgets/found-booking-dialog.js").TillFoundBookingDialog["devices"];
  tables: readonly TableState[];
  orders: (CounterWaitingOrder | HeldOrderSummary)[];
  live?: TillLiveConnection | undefined;
  canOpen(zone: string, id: string): boolean;
  refresh(): void;
  payments(billId: string): void;
}

export async function openParty(h: FoundBillOpeningHost, party: string, current: () => boolean) {
  const session = h.operatorSession();
  const read = await h.refreshFloor();
  if (!current()) return;
  if (!read) return h.setErrorKey("table.reread_failed");
  if (
    h.opening.resolveScreen("floor") !== "floor" ||
    !h.opening.tables().some((t) => t.party?.id === party)
  )
    return h.setErrorKey("held.stale");
  h.onTabSelect("floor", false, false, false);
  await h.rendered();
  if (session === h.operatorSession())
    h.renderRoot().querySelector("till-floor-screen")?.openParty(party);
}

/** Leaves a past receipt for its reopened bill at its table, as Reopen bill from Find a bill opens
 * one; false, with the ticket kept, when the box or this till cannot show it. */
export async function openReopenedBill(
  h: FoundBillOpeningHost,
  opening: FoundBillOpening,
): Promise<boolean> {
  const ticket = h.historicalReceipt;
  const id = ticket?.kind === "invoice" ? ticket.workingOrderId : null;
  if (!id || h.findBillBusy()) return false;
  const [api, session] = [h.api(), h.operatorSession()];
  const read = api.getFindBill(id, { signal: opening.startRead().signal });
  const [row, floor] = await Promise.all([read.catch(() => null), h.refreshFloor()]);
  if (h.historicalReceipt !== ticket || api !== h.api() || session !== h.operatorSession())
    return false;
  if (row?.orderStatus !== "open") return false;
  const table = floor && h.opening.tables().find(({ party }) => party && party.id === row.partyId);
  if (!table) return false;
  opening.backToFindBill(true);
  await h.foundReopen().host.openTable({ tableId: table.id, seated: true, billId: id });
  return true;
}

export type BillSources = [
  live: TillLiveConnection | undefined,
  waiting: CounterWaitingOrder[],
  held: HeldOrderSummary[],
  refunds: BillRefunds,
  refreshCounter: () => void,
  canOpen: BillSnapshot["canOpen"],
];

export function billSnapshot(
  h: FoundBillOpeningHost,
  [live, waiting, held, refunds, refreshCounter, canOpen]: BillSources,
): BillSnapshot {
  return {
    zones: h.zones(),
    devices: {
      ...h.deviceSheet.devices(0),
      active: h.bookingPayActive,
      equipmentBusy: h.equipmentBusy(),
      withBookingReader: h.withBookingReader,
      canTake: h.permissions().includes("payment.take"),
      canManage: h.permissions().includes("booking.manage"),
      paymentSlip: h.paymentSlip,
      fullInvoices: h.placement.fullInvoices(),
    },
    tables: h.opening.tables(),
    orders: [...waiting, ...held],
    live,
    canOpen,
    refresh: () => {
      void h.refreshFloor();
      refreshCounter();
    },
    payments: (billId) =>
      void refunds.openRefund(
        null,
        { surface: "counter", billId, visit: h.operatorSession(), found: { expectedEdit: null } },
        { stillCurrent: () => h.drill?.kind === "find-bill" },
      ),
  };
}

export function findBill(h: FoundBillOpeningHost, bills: FoundBillOpening) {
  if (h.drill?.kind === "find-bill") {
    bills.cancelFindBillRead();
    h.setFindBillError(undefined);
    h.renderRoot().querySelector("till-find-bill-screen")?.startAgain();
    return;
  }
  const { opening } = h;
  opening.requestLeave(async () => {
    if (opening.tableMenuActive()) {
      const visit = opening.orderVisit();
      const session = h.operatorSession();
      if (opening.draftReady()) await opening.flushDraft(true);
      if (
        visit !== opening.orderVisit() ||
        session !== h.operatorSession() ||
        !opening.tableMenuActive()
      )
        return;
    }
    bills.cancelFindBillRead();
    h.setFindBillError(undefined);
    h.historicalReceipt = null;
    h.navigation().pushDrill({ kind: "find-bill" });
  });
}

export function selectBill(
  h: FoundBillOpeningHost,
  opening: FoundBillOpening,
  { row, timeZone }: { row: BillRow & { deferred?: boolean }; timeZone?: string },
) {
  if (h.drill?.kind !== "find-bill" || h.findBillBusy()) return;
  const refresh = () => h.renderRoot().querySelector("till-find-bill-screen")?.readAgain();
  if (!timeZone || !h.copiedBills().collection(row, timeZone, refresh))
    void opening.onFindBillOpen(row.workingOrderId, row.deferred ? { paid: true } : undefined);
}

export function openUnpaidOrder(
  h: FoundBillOpeningHost,
  row: Awaited<ReturnType<TillApi["getFindBill"]>>,
) {
  if (
    row.state !== "unpaid" ||
    row.pendingReader ||
    row.countedPending ||
    row.restoredCardIds?.length ||
    row.failedCountedCard ||
    row.copiedCollection ||
    row.collectionStatus ||
    h.paymentSent(row.workingOrderId)
  )
    return false;
  return openCounterOrder(h, row, false);
}

export function openReadyOrder(h: FoundBillOpeningHost, row: BillRow) {
  return openCounterOrder(h, row, true);
}

function openCounterOrder(h: FoundBillOpeningHost, row: BillRow, readyOnly: boolean) {
  const view = h.renderRoot().querySelector("till-find-bill-screen");
  const order = view?.snapshot?.orders.find((o) => o.id === row.workingOrderId);
  if (!view || !order || !row.zoneId) return false;
  const ready = readyToHandOver(order);
  if (readyOnly && !ready) return false;
  if (
    !readyOnly &&
    !("status" in order && order.status === "placed" && order.zoneId === row.zoneId)
  )
    return false;
  if (!view.snapshot?.canOpen(row.zoneId, order.id)) return false;
  view.dispatchEvent(
    new CustomEvent("open-parked", {
      bubbles: true,
      composed: true,
      detail: { id: row.workingOrderId, zoneId: row.zoneId, placed: true, ready },
    }),
  );
  return true;
}

export async function showSettledCounter(
  host: import("lit").LitElement,
  event: Event,
  lists: import("./counter-list-refresh.js").CounterListRefresh,
) {
  const { id } = (event as CustomEvent<{ id: string }>).detail;
  await host.updateComplete;
  const screen = host.renderRoot.querySelector("till-counter-screen");
  if (!screen) return;
  await screen.updateComplete;
  if (!screen.counterWaiting.some((row) => row.id === id)) {
    await lists.refreshUntilNewest("waiting", () => !screen.isConnected || !screen.counterFloor);
    await host.updateComplete;
    await screen.updateComplete;
  }
  const order = screen.counterWaiting.find((row) => row.id === id);
  if (!order || !screen.isConnected || !screen.hasAttribute("data-counter-floor")) return;
  if (!order.closedDeferred) {
    screen.dispatchEvent(new CustomEvent("open-paid-order", { detail: { id } }));
    return;
  }
  const floor = screen.renderRoot.querySelector("till-counter-floor");
  if (!floor) return;
  await floor.updateComplete;
  const list = [...floor.renderRoot.querySelectorAll("till-counter-waiting")].find(
    (row) => row.slot === id,
  );
  list?.openPreview(id);
  list?.scrollIntoView({ block: "nearest" });
}
