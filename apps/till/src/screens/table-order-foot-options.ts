import { html, type TemplateResult } from "lit";
import { centsToDecimal, compareDecimal, decimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { CurrentOrders } from "../api/kitchen-api.js";
import { t } from "../i18n/t.js";
import { linesOf } from "../state/bill-lines.js";
import { emptyOpenBill, canCloseRefundedZeroBill, mayHoldOnlyTip } from "../state/bill-state.js";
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
    bill?.reopened ||
    (bill && (mayHoldOnlyTip(bill) || canCloseRefundedZeroBill(bill, null))) ||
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
    screen.currentOrders?.waitingForPayment?.length ||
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
  const paid = (bill: PartyBill) => bill.status === "settled" && !bill.leftUnpaid;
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

export function waitingFoot(screen: TillTableOrderScreen, hasDraft: boolean) {
  const orders = screen.currentOrders?.waitingForPayment;
  if (!orders?.length || hasDraft) return;
  const bill = screen.bills.find((b) => b.workingOrderId === screen.orderId);
  if (bill ? linesOf(bill, screen) && screen.revision > bill.revision : screen.lines.length) return;
  if (bill && compareDecimal(decimal(bill.outstanding), decimal("0")) !== 0) return;
  return { order: orders.length === 1 && screen.canPayGuestOrder ? orders[0] : undefined };
}

interface TableOrderFootControls {
  finish: boolean;
  closes: OrderFoot["closes"];
  reopened: OrderFoot["reopened"];
  reopen: OrderFoot["reopened"];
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
  onGuestPay(order: NonNullable<CurrentOrders["waitingForPayment"]>[number]): void;
  onFinish(): void;
  onPay(): void;
  onSend(): void;
}

/** Filled only where no other main button stands beside it. */
function reopenButton(
  { waiting, onPress }: NonNullable<OrderFoot["reopened"]>,
  alone: boolean,
): TemplateResult {
  return html`<wt-button
    data-foot="reopen"
    variant=${alone && !waiting ? "primary" : "secondary"}
    .disabled=${waiting}
    @click=${() => !waiting && onPress()}
    >${t("split.action")}</wt-button
  >`;
}

export function tableOrderFoot(
  screen: TillTableOrderScreen,
  store: WorkingOrderStore | null,
  controls: TableOrderFootControls,
): TemplateResult {
  const waiting = waitingFoot(screen, !!store?.lineCount);
  const reopen = controls.reopen && reopenButton(controls.reopen, !controls.finish);
  if (waiting && !controls.closes) {
    const { order } = waiting;
    return renderOrderFoot({
      message: screen.footRefusals,
      payAmount: order ? centsToDecimal(order.cents) : null,
      payDisabled: screen.busy || screen.newBillBusy || screen.currentOrdersUnread,
      payLoading: !!order && screen.payingGuestOrder === order.submissionId,
      payPrimary: true,
      onPay: () => order && controls.onGuestPay(order),
      sendCount: 0,
      onSend: controls.onSend,
    });
  }
  if (controls.finish || controls.closes)
    return renderOrderFoot({
      payAmount: null,
      sendCount: null,
      onSend: controls.onSend,
      extraAction: reopen,
      ...(controls.finish ? { onFinish: controls.onFinish } : { closes: controls.closes }),
      busy: screen.busy || screen.newBillBusy,
      message: screen.footRefusals,
    });
  const payAndSend = screen.tablePayFirst && store !== null && store.lineCount > 0;
  const selecting = payAndSend && store.lines.some(controls.selected);
  return renderOrderFoot({
    message: screen.footRefusals,
    help: controls.help,
    extraAction: selecting ? controls.remove(store) : reopen,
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
      store === null || payAndSend || controls.reopen
        ? null
        : newOrderItems(store.lines.filter(controls.sendable)),
    sendDisabled: store !== null && controls.sendDisabled(store),
    sendLoading: store !== null && controls.sendLoading(store),
    reopened: controls.reopened,
    onPay: payAndSend ? controls.onSend : controls.onPay,
    onSend: controls.onSend,
  });
}
