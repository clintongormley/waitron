import type { TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { CurrentOrders } from "../api/kitchen-api.js";
import { emptyOpenBill } from "../state/bill-state.js";
import { newOrderItems } from "../state/new-order-count.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { renderOrderFoot, type OrderFoot } from "../widgets/order-foot.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

export function hasSentDishes(orders: CurrentOrders | null, billId: string | undefined): boolean {
  const onBill = (row: { workingOrderId: string }) => row.workingOrderId === billId;
  return (
    orders?.ungrouped.some(onBill) === true ||
    orders?.groups.some((group) => group.rows.some(onBill)) === true
  );
}

export function openingTablePane(
  screen: TillTableOrderScreen,
  bill: PartyBill | undefined,
  draft: WorkingOrderStore | null,
): "order" | "menu" | undefined {
  if (
    bill?.status === "settled" ||
    screen.billLinesState === "failed" ||
    (screen.embedded && screen.activeTableId === undefined) ||
    (screen.billLinesState === "ready" && screen.lines.length > 0) ||
    screen.currentOrders?.waitingForPayment?.length ||
    hasSentDishes(screen.currentOrders, screen.orderId) ||
    (screen.billDraftReady &&
      ((draft?.lineCount ?? 0) > 0 ||
        screen.partyDrafts.some(
          (saved) => saved.billId === screen.orderId && saved.lines.length > 0,
        )))
  )
    return "order";
  return screen.billLinesState === "ready" && screen.billDraftReady ? "menu" : undefined;
}

export function paidTableFoot(screen: TillTableOrderScreen, draft: WorkingOrderStore | null) {
  if (
    screen.party?.state !== "open" ||
    !screen.billDraftReady ||
    screen.currentOrders === null ||
    // Send empties the draft before its stored dishes reach Current orders.
    screen.ordersBeforeLastSend ||
    screen.currentOrdersUnread ||
    (draft?.lineCount ?? 0) > 0 ||
    screen.otherDrafts.some((saved) => saved.lines.length > 0) ||
    screen.partyDrafts.some((saved) => saved.billId !== screen.orderId && saved.lines.length > 0) ||
    screen.retainedDraft !== null
  )
    return undefined;
  // A closed overpaid bill counts: Finish opens the overpaid sheet for it.
  const paid = (bill: PartyBill) =>
    bill.status === "settled" &&
    !bill.leftUnpaid &&
    compareDecimal(decimal(bill.outstanding), decimal("0")) <= 0;
  if (!screen.bills.some(paid)) return undefined;
  const empty = screen.bills.filter((bill) => {
    const id = bill.workingOrderId;
    const sent =
      hasSentDishes(screen.currentOrders, id) ||
      (screen.orderId === id && screen.billLinesState === "ready" && screen.lines.length > 0);
    return !bill.holdsMoney && emptyOpenBill(bill, sent ? 1 : 0, 0);
  });
  if (
    screen.bills.some((bill) => bill.status !== "abandoned" && !paid(bill) && !empty.includes(bill))
  )
    return undefined;
  return { emptyBillId: empty[0]?.workingOrderId };
}

interface TableOrderFootControls {
  finish: boolean;
  closes: OrderFoot["closes"];
  pays: boolean;
  help: TemplateResult | undefined;
  selected(line: OrderLine): boolean;
  remove(draft: WorkingOrderStore): TemplateResult;
  payOffered(): boolean;
  payAmount(): string | null;
  payAmountPending(): boolean;
  payPrimary(): boolean;
  payUnavailable(): boolean;
  draftActionsBusy(draft: WorkingOrderStore): boolean;
  sendable(line: OrderLine): boolean;
  sendDisabled(draft: WorkingOrderStore): boolean;
  sendLoading(draft: WorkingOrderStore): boolean;
  onFinish(): void;
  onPay(): void;
  onSend(): void;
}

export function tableOrderFoot(
  screen: TillTableOrderScreen,
  store: WorkingOrderStore | null,
  controls: TableOrderFootControls,
): TemplateResult {
  if (controls.finish || controls.closes)
    return renderOrderFoot({
      payAmount: null,
      sendCount: null,
      onSend: controls.onSend,
      ...(controls.finish ? { onFinish: controls.onFinish } : { closes: controls.closes }),
      busy: screen.busy || screen.newBillBusy,
      message: screen.footRefusals,
    });
  const payAndSend = screen.tablePayFirst && store !== null && store.lineCount > 0;
  const selecting = payAndSend && store.lines.some(controls.selected);
  return renderOrderFoot({
    message: screen.footRefusals,
    help: controls.help,
    extraAction: selecting ? controls.remove(store) : undefined,
    payAndSend,
    payAmount:
      !selecting && (payAndSend ? controls.payOffered() : controls.pays)
        ? controls.payAmount()
        : null,
    payAmountPending: controls.payAmountPending(),
    payPrimary: controls.payPrimary(),
    payUnavailable: !payAndSend && controls.payUnavailable(),
    payDisabled:
      screen.busy ||
      (payAndSend &&
        (!screen.takesPayment ||
          controls.draftActionsBusy(store) ||
          !store.lines.every(controls.sendable))),
    sendCount:
      store === null || payAndSend ? null : newOrderItems(store.lines.filter(controls.sendable)),
    sendDisabled: store !== null && controls.sendDisabled(store),
    sendLoading: store !== null && controls.sendLoading(store),
    onPay: payAndSend ? controls.onSend : controls.onPay,
    onSend: controls.onSend,
  });
}
