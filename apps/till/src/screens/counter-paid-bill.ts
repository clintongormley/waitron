import { compareDecimal, decimal, type Decimal } from "@waitron/shared";
import { isNetworkFailure } from "../api/client.js";
import type { BillBalance } from "../api/payments-api.js";
import {
  moneyMoves,
  overpaidOf,
  paymentsHoldMoney,
  tipOrFullyRefunded,
} from "../state/bill-state.js";
import { PaidBillClose, saveInvoiceDelivery, type CloseWay } from "../state/close-paid-bill.js";
import { CounterBillBalanceRead } from "../state/counter-overpaid.js";
import { receiptSaved, saveReceiptForNothing } from "../state/counter-nothing-to-pay.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-request.js";
import {
  counterHeldInvoice,
  saveReceiptInstead,
  shownInvoiceFor,
} from "../state/pay-invoice-choice.js";
import { counterZeroTender } from "../state/table-pay-quote.js";
import { withinLimit } from "../state/write-answer.js";
import type { TillApp } from "../till-app.js";
import { focusIn } from "../widgets/focus-in.js";
import type { CounterFoot } from "../widgets/order-foot.js";
import { counterSetMenuPrices } from "./counter-set-menu-prices.js";
import type { TillCounterScreen } from "./till-counter-screen.js";

const isZero = (amount: string) => compareDecimal(decimal(amount), decimal("0")) === 0;

/** A first bill whose money nothing is moving: no card or refund under way, and
 * only tips may remain on a zero total. */
function mayClose(balance: BillBalance, total: string): boolean {
  return (
    (balance.status === "open" || balance.status === "placed") &&
    balance.saleId === undefined &&
    !balance.cancelled &&
    balance.beingPaidOn === undefined &&
    !moneyMoves(balance) &&
    !(isZero(total) && paymentsHoldMoney(balance.payments) && !tipOrFullyRefunded(balance))
  );
}

/** Closes the order in the Counter's basket once nothing is left to pay on it. */
export class CounterPaidBill {
  readonly #paid: PaidBillClose;
  readonly #balance: CounterBillBalanceRead;
  #row?: { id: string; visit: number; revision: number };
  mayBeFull = false;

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
        allergy: () => app.tableAllergy(),
        mayPrint: () => bill.mayPrintReceipt,
        takesOrders: () => bill.capabilities.includes("take-orders"),
        fullInvoices: () => placement.fullInvoices(),
        receiptLimit: () => app.simplifiedInvoiceLimit(),
        equipment: () => bill.deviceEquipment,
        invoice: (billId) => counterHeldInvoice(billId, app.payInvoiceFacts()),
        printDelivery: (options) => app.payPrinter().printDelivery(null, options),
        saveDelivery: async (billId, delivery) => {
          const { recipient } = counterHeldInvoice(billId, app.payInvoiceFacts())!;
          const saved = await saveInvoiceDelivery(bill.api, billId, {
            revision: placement.store.revision,
            recipient,
            delivery,
            expectedEdit: placement.counterExpectedEdit(billId),
          });
          placement.store.markChoiceSaved(saved.revision);
          const choice = placement.invoiceChoice();
          if (choice?.orderId === billId) choice.invoice = { ...choice.invoice, delivery };
        },
        emptyAfterPayment: () => placement.store.lineCount === 0,
        request: (billId) => ({
          ...counterZeroTender(app.takesCash(), bill.capabilities),
          sent: placement.stage() === "collect",
          revision: placement.store.revision,
          expectedEdit: placement.counterExpectedEdit(billId),
          dining: placement.store.dining,
          shownInvoice: shownInvoiceFor(app.payInvoiceFacts(), billId),
          receiptLanguage: app.receiptLanguage().chosen(billId),
        }),
        documentDelivery: () => app.documentDelivery(),
        shows,
        say: (error) => (bill.errorKey = error),
        refused: async (billId, cause) => {
          if (bill.copiedBills.refused(cause, billId, "counter")) bill.errorKey = undefined;
          if (!shows(billId)) return false;
          const said = bill.errorKey;
          const visit = placement.store.loadGeneration;
          const gone = (await bill.reloadCounterOrder(billId, bill.operatorSession)) === "gone";
          this.reread(billId, visit);
          if (!isNetworkFailure(cause)) {
            if (gone) bill.releaseCounterOrder(billId);
          } else if (shows(billId)) bill.errorKey = said;
          return gone;
        },
        closed: (billId, ticket, undelivered) => {
          void app.handOver.afterPayment(billId);
          bill.releaseCounterOrder(billId);
          if (ticket && undelivered) {
            bill.result = ticket;
            bill.showTicket(billId, true, { surface: "counter", cashChange: null, undelivered });
          }
          return bill.refreshAfterWrite("held", "refresh.held_after_sale");
        },
      },
    );
  }

  acceptRefundBalance(balance: BillBalance) {
    this.app.placement.counterBillBalance.acceptRefundBalance(balance);
    this.app.sentBalance.acceptRefundBalance(balance);
    this.#balance.acceptRefundBalance(balance);
  }

  refused(billId: string, cause: unknown): Promise<boolean> {
    return this.#paid.till.refused(billId, cause);
  }

  /** Once the order has been read again since `visit`, the box's invoice replaces the one this till
   * had saved. A customer not saved yet is kept, unless `receipt` asked for a receipt and got it. */
  reread(billId: string, visit: number, receipt = false): void {
    const { choice, dropChoice, store, storedFullInvoice } = this.app.nothingToPay();
    if (choice?.orderId !== billId || store.loadGeneration === visit) return;
    if (choice.saved || (receipt && !storedFullInvoice())) dropChoice();
  }

  /** The ways to close the order on `screen`, which comes to `total` and owes `due` with every dish
   * in the basket, null when only the box can say; undefined when Pay and Send stay. `known` is its
   * balance as the screen reads it: undefined while it does, null where it has none. */
  closes(
    screen: TillCounterScreen,
    {
      due,
      total,
      unsent,
      known,
    }: {
      due: Decimal | null;
      total: Decimal;
      unsent: boolean;
      known: BillBalance | null | undefined;
    },
  ): CounterFoot["closes"] {
    const { app } = this;
    const { store, stage } = screen;
    const { bill } = app;
    const sent = stage === "collect";
    if (
      due === null ||
      (store.lineCount === 0 && !store.persisted) ||
      (sent ? unsent || !screen.paymentWindow : unsent && screen.orderFlow !== "prepay") ||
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
    if (store.lineCount === 0 && !tipOrFullyRefunded(balance)) return undefined;
    if (balance && (!mayClose(balance, total) || (!store.dirty && overpaidOf(balance) !== null)))
      return undefined;
    const { hasSetMenus } = counterSetMenuPrices(screen.setMenuBill, store);
    this.mayBeFull = !unsent || !isZero(total) || hasSetMenus;
    const held = this.mayBeFull ? counterHeldInvoice(store.id, app.payInvoiceFacts()) : null;
    const paid = balance === undefined ? null : { payments: balance?.payments ?? [], total };
    const choices = {
      onChange: (line?: HTMLElement) => app.invoiceRecipient().chooseCounter(line),
      onReceipt: () => void this.#receiptInstead(store.id),
    };
    const closes = this.#paid.closes(store.id, paid, choices, held);
    const choice = app.placement.invoiceChoice();
    return {
      ...closes,
      balance,
      waiting: closes.waiting || balance === undefined,
      saves: !sent || store.dirty || (choice?.orderId === store.id && !choice.saved),
      onPress: (way) => void this.press(store.id, way),
    };
  }

  async #receiptInstead(billId: string): Promise<void> {
    const { app, bill, nothingToPay, payInvoiceFacts } = this.app;
    const order = nothingToPay();
    const { loadGeneration, revision } = order.store;
    const save = async (signal: AbortSignal) => {
      if (order.placed) {
        const edit = order.expectedEdit();
        const saved = await saveReceiptInstead(order.api, billId, revision, edit, { signal });
        if (!order.hasLeft()) receiptSaved(order, billId, saved.revision);
        return;
      }
      let failure: unknown;
      const failed = (cause: unknown) => (failure = cause);
      const reloadChangedOrder = () => bill.reloadCounterOrder(billId, bill.operatorSession);
      await saveReceiptForNothing({ ...order, failed, reloadChangedOrder }, { signal });
      if (failure !== undefined) throw failure;
    };
    if (!order.choice?.saved && !order.storedFullInvoice()) order.dropChoice();
    // Reading an order not sent again would lose its dishes not saved yet.
    else await this.#locked(() => this.#paid.save(billId, save, order.placed));
    if (order.hasLeft()) return;
    this.reread(billId, loadGeneration, true);
    app.requestUpdate();
    if (counterHeldInvoice(billId, payInvoiceFacts())) return;
    await app.updateComplete;
    const screen = bill.renderRoot.querySelector("till-counter-screen");
    if (screen) await focusIn(screen, "#counter-title", { preventScroll: true });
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

  #order({ id, loadGeneration: visit, revision }: TillCounterScreen["store"]) {
    const row = this.#row;
    return row?.id === id && row.visit === visit && row.revision === revision
      ? row
      : (this.#row = { id, visit, revision });
  }

  /** Whether the order as just saved owes nothing. An unread balance leaves it to the close. */
  async nothingDue(billId: string): Promise<boolean> {
    const balance = await withinLimit(
      (signal) => this.app.bill.api.getBillBalance(billId, { signal }),
      TABLE_REQUEST_LIMIT_MS,
    ).catch(() => undefined);
    return !balance || compareDecimal(decimal(balance.outstanding), decimal("0")) <= 0;
  }

  press(billId: string, way: CloseWay): Promise<void> {
    return this.#locked(() => this.#paid.press(billId, way));
  }

  emailStep(billId: string) {
    const step = this.#paid.emailStep(billId);
    return (
      step && {
        ...step,
        send: (recipient: string) => this.#locked(() => step.send(recipient)),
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
