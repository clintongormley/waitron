import { compareDecimal, decimal, type Decimal } from "@waitron/shared";
import { isNetworkFailure } from "../api/client.js";
import type { BillBalance } from "../api/payments-api.js";
import { overpaidOf, paymentsHoldMoney, reservedOf } from "../state/bill-state.js";
import { PaidBillClose, type CloseWay } from "../state/close-paid-bill.js";
import { CounterBillBalanceRead } from "../state/counter-overpaid.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "../state/draft-request.js";
import { counterHeldInvoice, shownInvoiceFor } from "../state/pay-invoice-choice.js";
import { paidPayment } from "../state/paid-payment.js";
import { counterZeroTender } from "../state/table-pay-quote.js";
import type { TillApp } from "../till-app.js";
import type { CounterFoot } from "../widgets/order-foot.js";
import type { TillCounterScreen } from "./till-counter-screen.js";

const isZero = (amount: string) => compareDecimal(decimal(amount), decimal("0")) === 0;

/** A first bill whose money nothing is moving: no card or refund under way, and nothing kept once
 * the order comes to 0.00. */
function mayClose(balance: BillBalance, total: string): boolean {
  return (
    (balance.status === "open" || balance.status === "placed") &&
    balance.saleId === undefined &&
    !balance.cancelled &&
    balance.beingPaidOn === undefined &&
    reservedOf(balance) === null &&
    !balance.payments.some(
      ({ state, refunds }) =>
        state === "pending" || refunds.some((refund) => refund.state === "pending"),
    ) &&
    !(isZero(total) && paymentsHoldMoney(balance.payments))
  );
}

/** Closes the order in the Counter's basket once nothing is left to pay on it. */
export class CounterPaidBill {
  readonly #paid: PaidBillClose;
  readonly #balance: CounterBillBalanceRead;
  #issued?: string | undefined;
  #shown?: BillBalance;
  #row?: { id: string; visit: number; revision: number };

  constructor(private readonly app: TillApp["viewOptions"]) {
    const { bill, placement } = app;
    const requestUpdate = () => {
      app.app.requestUpdate();
      bill.renderRoot.querySelector("till-counter-screen")?.requestUpdate();
    };
    const shows = (billId: string) =>
      app.activeTab() === "counter" && !placement.hasLeftCounterOrder(billId, bill.operatorSession);
    this.#balance = new CounterBillBalanceRead(
      (billId, signal) => bill.api.getBillBalance(billId, { signal }),
      requestUpdate,
    );
    this.#paid = new PaidBillClose(
      { requestUpdate },
      {
        api: () => bill.api,
        operatorSession: () => bill.operatorSession,
        mayPrint: () => bill.mayPrintReceipt,
        equipment: () => bill.deviceEquipment,
        invoice: (billId) => counterHeldInvoice(billId, app.payInvoiceFacts()),
        printDelivery: (options) => app.payPrinter().printDelivery(null, options),
        saveDelivery: async (billId, delivery) => {
          const limit = limited(TABLE_REQUEST_LIMIT_MS);
          const { recipient } = counterHeldInvoice(billId, app.payInvoiceFacts())!;
          try {
            const saved = await bill.api.setOrderInvoiceChoice(
              billId,
              {
                revision: placement.store.revision,
                invoiceType: "F1",
                recipient,
                delivery,
                expectedEdit: placement.counterExpectedEdit(billId),
              },
              { signal: limit.signal },
            );
            placement.store.markChoiceSaved(saved.revision);
            const choice = placement.invoiceChoice();
            if (choice?.orderId === billId) choice.invoice = { ...choice.invoice, delivery };
          } finally {
            limit.done();
          }
        },
        request: (billId) => ({
          ...counterZeroTender(app.takesCash(), bill.capabilities),
          sent: placement.stage() === "collect",
          revision: placement.store.revision,
          expectedEdit: placement.counterExpectedEdit(billId),
          dining: placement.store.dining,
          shownInvoice: shownInvoiceFor(app.payInvoiceFacts(), billId),
          receiptLanguage: app.receiptLanguage().chosen(billId),
        }),
        documentDelivery: () => {
          const delivery = app.documentDelivery();
          return {
            payEmail: delivery.payEmail,
            printOwedReceipt: async (billId, signedIn) => {
              const sent = await delivery.printOwedReceipt(billId, signedIn);
              // The window opened meanwhile may have read the paper as not asked for.
              void delivery.refreshReceiptPrint();
              return sent;
            },
          };
        },
        issued: (billId) => this.#issued === billId,
        shows,
        say: (error) => (bill.errorKey = error),
        refused: async (billId, cause) => {
          if (bill.copiedBills.refused(cause, billId, "counter")) bill.errorKey = undefined;
          if (isNetworkFailure(cause) || !shows(billId)) return;
          if ((await bill.reloadCounterOrder(billId, bill.operatorSession)) === "gone")
            bill.releaseCounterOrder(billId);
        },
        closed: (billId, ticket, undelivered) => {
          const opens = undelivered !== null && shows(billId);
          void app.handOver.afterPayment(billId);
          bill.releaseCounterOrder(billId);
          if (opens) {
            const paid = undelivered ? undefined : this.#lastPaid(billId);
            const document = { surface: "counter" as const, cashChange: null, undelivered, paid };
            bill.result = ticket;
            bill.showTicket(billId, true, { ...document, slipPaymentId: ticket.slipPaymentId });
          }
          return bill.refreshAfterWrite("held", "refresh.held_after_sale");
        },
      },
    );
  }

  /** The ways to close the order on `screen`, which comes to `total` and owes `due` with every dish
   * in the basket; undefined when Pay and Send stay. `known` is its balance as the screen reads it:
   * undefined while it does, null where it has none. */
  closes(
    screen: TillCounterScreen,
    {
      due,
      total,
      unsent,
      known,
    }: { due: Decimal; total: Decimal; unsent: boolean; known: BillBalance | null | undefined },
  ): CounterFoot["closes"] {
    const { app } = this;
    const { store, stage } = screen;
    const { bill } = app;
    const sent = stage === "collect";
    if (
      store.lineCount === 0 ||
      (sent ? unsent || !screen.paymentWindow : screen.orderFlow !== "prepay") ||
      !(bill.permissions.includes("payment.take") || bill.capabilities.includes("take-orders")) ||
      screen.payHeld ||
      screen.paymentUnconfirmed ||
      app.paymentSent(store.id)
    )
      return undefined;
    // A till that cannot add to a sent order has read no balance for it, whatever it comes to.
    const reads = store.persisted && (isZero(due) || (sent && screen.sentBalance === undefined));
    const balance = known === null && reads ? this.#balance.balanceFor(this.#order(store)) : known;
    if (!isZero(known || !sent || !balance ? due : balance.outstanding)) return undefined;
    if (balance && (!mayClose(balance, total) || (!store.dirty && overpaidOf(balance) !== null)))
      return undefined;
    if (balance) this.#shown = balance;
    const buttons = this.#paid.buttons(store.id);
    return {
      ...buttons,
      balance,
      waiting: buttons.waiting || balance === undefined,
      saves: !sent || store.dirty,
      onPress: (way) => void this.press(store.id, way),
    };
  }

  /** Whether the basket's order draws Send and no Pay: it owes nothing and holds a dish not sent, so
   * it is closed once sent. A payment still held is reached through Pay, and so is a reopened order,
   * which the box does not let be sent again. */
  sendsAlone(
    { store, stage, orderFlow, payHeld }: TillCounterScreen,
    sendCount: number | null,
    owed: string,
  ): boolean {
    const stored = this.app.counterStoredInvoice();
    return (
      !!sendCount &&
      (stage === "collect" || orderFlow !== "prepay") &&
      !payHeld &&
      isZero(owed) &&
      !(stored?.orderId === store.id && stored.invoiced === true)
    );
  }

  /** The payment that covered the order, as Pay's window shows it. Its change was given then. */
  #lastPaid(billId: string) {
    const shown = this.#shown?.workingOrderId === billId ? this.#shown.payments : [];
    const last = shown.filter(({ state, left }) => state === "received" && left !== "0.00").at(-1);
    return last && paidPayment({ ...last, change: null });
  }

  #order({ id, loadGeneration: visit, revision }: TillCounterScreen["store"]) {
    const row = this.#row;
    return row?.id === id && row.visit === visit && row.revision === revision
      ? row
      : (this.#row = { id, visit, revision });
  }

  /** Whether the order as just saved owes nothing. An unread balance leaves it to the close. */
  async nothingDue(billId: string): Promise<boolean> {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const { outstanding } = await this.app.bill.api.getBillBalance(billId, {
        signal: limit.signal,
      });
      return compareDecimal(decimal(outstanding), decimal("0")) <= 0;
    } catch {
      return true;
    } finally {
      limit.done();
    }
  }

  /** `issued` when the box issued the receipt as the order was saved: giving up on its email then
   * opens the app's window on that receipt, for an order already closed. */
  press(billId: string, way: CloseWay, issued = false): Promise<void> {
    this.#issued = issued ? billId : undefined;
    return this.#locked(() => this.#paid.press(billId, way));
  }

  readonly printsInvoice = (billId: string) => this.#paid.printsInvoice(billId);

  emailStep(billId: string) {
    const step = this.#paid.emailStep(billId);
    return (
      step && {
        ...step,
        send: (recipient: string) => this.#locked(() => step.send(recipient)),
        cancel: () => {
          step.cancel();
          if (this.#issued === billId)
            this.app.bill.showTicket(billId, true, { surface: "counter", cashChange: null });
        },
      }
    );
  }

  leave(): void {
    this.#paid.leave();
  }

  /** A dish added while the order closes would go with the basket. */
  async #locked(run: () => Promise<void>): Promise<void> {
    const unlock = this.app.placement.store.lockEdits();
    try {
      await run();
    } finally {
      unlock();
    }
  }
}
