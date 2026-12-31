import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { decimal, formatMoney } from "@waitron/shared";
import { TillUseTip } from "./till-use-tip.js";
import { isNetworkFailure } from "../api/client.js";
import type { BillReopening, NewestReceipt } from "../api/orders-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { ClosingCorrection, TransactionReceipt } from "../api/payments-api.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { reopenedBillKind, reopenedBillOf } from "../navigation.js";
import { moneyMoves, overpaidOf } from "../state/bill-state.js";
import { PaidBillClose, refusalOf, type PaidBillCloseTill } from "../state/close-paid-bill.js";
import { heldInvoiceOf } from "../state/held-invoice.js";
import { keepBillTip } from "../state/keep-bill-tip.js";
import { ReopenedBillSession, type OwnScreenBill } from "../state/reopened-bill-session.js";
import type { PayingOrder } from "../state/table-pay-quote.js";
import type { ReopenedPaymentWay } from "../state/till-app-types.js";
import { tipOnAdvance } from "../state/refusal-errors.js";
import { SIGN_IN_ENDED } from "../state/tender-refund.js";
import { withinLimit } from "../state/write-answer.js";
import { receiptSubtitle } from "./find-bill-row.js";
import type { CancelItemDetail } from "./item-cancellation.js";
import type { AdjustDetail } from "./till-table-order-screen.js";
import type { TillApp } from "../till-app.js";
import type { RefundDid } from "./refund-outcome.js";
import { changeBillCustomer, closePageStep, tablePaidBillTill } from "./table-paid-bill.js";
import { reopenedBillName, reopenedBillPlace } from "./till-reopened-bill-screen.js";

/** How long the receipt waits, after Close, for what is still overpaid. */
const OVERPAID_WAIT_MS = 2_000;

/** Where the corrected document goes. */
function documentWords({ way, fullInvoice, recipient }: Omit<ClosingCorrection, "saleId">): string {
  const document = fullInvoice ? "invoice" : "receipt";
  return way === "printed"
    ? t(`close_paid.${document}_printing`)
    : way === "emailed"
      ? fill(t(`close_paid.${document}_emailing`), { email: recipient ?? "" })
      : t(fullInvoice ? "invoice.corrective_not_delivered" : "paid.receipt_not_sent") + ".";
}

/** After `closed`, where the corrected document goes, unless by email to an address the box keeps
 * from this till. */
function closedWords(correction?: ClosingCorrection, closed = t("close_paid.closed")): string {
  if (correction?.way === "emailed" && correction.recipient === undefined) return closed;
  return `${closed} ${correction ? documentWords(correction) : t("close_paid.nothing_changed")}`;
}

/** The same after a refund; `why` says what stopped its document. */
function refundedWords(did: RefundDid, bill: OwnScreenBill["bill"], why?: string): string {
  if (why) return `${did.said} ${why.replace(/\.?$/, ".")}`;
  if (!did.receipt) return did.said;
  const fullInvoice = did.fullInvoice ?? bill.invoiceType === "F1";
  return `${did.said} ${documentWords({ ...did.receipt, fullInvoice })}`;
}

/** Opens, reads, closes and leaves the reopened bill of a finished table on its own screen. */
export class ReopenedBillNavigation {
  session?: ReopenedBillSession | undefined;
  /** The bill this till reopened to show it here: leaving it unchanged closes it again. */
  #reopenedHere?: string | undefined;
  /** How this till's refund has just closed the bill on screen, for the line above its receipt. */
  #closed?: string | undefined;
  /** This till's Close went through: "Bill closed.", and what is still overpaid. */
  #closedHere?: string | undefined;
  /** A read found the bill closed, and this is what it read. */
  #found?: Extract<BillReopening, { reopened: false }> | undefined;
  /** A refund has saved, and its document may still be on its way. */
  #refunded = false;
  #tip?: TillUseTip;
  readonly #close: PaidBillClose;

  constructor(private readonly app: TillApp["viewOptions"]) {
    const requestUpdate = () => {
      app.app.requestUpdate();
      this.#showFound();
    };
    this.#close = new PaidBillClose({ requestUpdate }, this.#till());
    app.app.addController({ hostDisconnected: () => this.session?.stop() });
  }

  /** `here`, from the bill's table or receipt: whether this till reopened it. */
  open(billId: string, here?: boolean): void {
    const navigation = this.app.navigation();
    if (here !== undefined) {
      if (here) this.#reopenedHere = billId;
      // The finished table's or the receipt's address goes, so Back finds Bills behind the bill.
      navigation.pushDrill({ kind: "find-bill" }, true);
    }
    navigation.pushDrill({ kind: reopenedBillKind(billId) });
  }

  /** Follows the screen on show: starts reading the bill it names, and stops for one left. */
  drillChanged(): void {
    const { app } = this;
    const kind = app.drill()?.kind;
    const billId = reopenedBillOf(kind);
    const session = this.session;
    if (session?.billId === billId && session?.api === app.app.api) return;
    if (session) {
      if (kind === "find-bill") this.#closeIfUnchanged(session);
      if (billId === undefined) this.#reopenedHere = undefined;
      session.stop();
      app.bill.copiedBills.close();
      this.#close.leave();
      this.session = this.#found = this.#closed = this.#closedHere = undefined;
    }
    if (billId === undefined) return;
    if (this.#reopenedHere !== billId) this.#reopenedHere = undefined;
    const opened = new ReopenedBillSession(billId, app.app.api, app.box().live, {
      changed: () => app.app.requestUpdate(),
      editing: () =>
        app.tillAdjustments().sheetOpen() ||
        app.placement.billDiscounts.removing !== null ||
        this.#keeping === opened ||
        this.#close.busy(billId) ||
        app.billPaying?.billId === billId ||
        app.refunds().app.billRefunding?.billId === billId,
      left: (at) => {
        if (this.session !== opened) return;
        if ("reopened" in at) {
          this.#found = at;
          return this.#showFound();
        }
        const operator = app.bill.operatorSession;
        const current = () => operator === app.bill.operatorSession && app.app.isConnected;
        this.#toBills();
        void app.opening().openParty(at.partyId, current);
      },
    });
    this.session = opened;
    this.#tip = new TillUseTip(
      opened.api,
      () => app.app.requestUpdate(),
      () => void opened.read(),
      (code) => {
        if (this.session === opened)
          app.bill.errorKey = code === "use_tip.unconfirmed" ? code : { code };
      },
    );
  }

  /** Neither its failure nor its receipt is said; after a failure Bills still lists it as Reopened. */
  #closeIfUnchanged(session: ReopenedBillSession): void {
    const { billId, api, bill } = session;
    if (this.#reopenedHere !== billId || !this.#foot(session)?.unchanged) return;
    const readBills = () =>
      this.app.app.renderRoot.querySelector("till-find-bill-screen")?.readAgain();
    const close = { how: "unchanged", expectedRevision: bill!.bill.revision } as const;
    void api.closeReopenedBill(billId, close).then(readBills, readBills);
  }

  #toBills(): void {
    this.#reopenedHere = undefined;
    this.app.navigation().pushDrill({ kind: "find-bill" }, true);
  }

  moneyChanged(changed: PropertyValues): void {
    if (["billRefunding", "billPaying", "settlementDocument"].some((key) => changed.has(key)))
      queueMicrotask(() => this.#showFound());
  }

  /** Reads `id` again after a payment on it: here while it is on screen, else as a found bill. */
  payment(id: string, invoice?: number): Promise<void> {
    if (invoice === undefined && this.session?.billId === id) return this.session.read();
    return this.app.opening().refreshCollection(id, invoice);
  }

  /** Pay at the bill's table, opened on the way chosen before the bill was reopened. */
  async payAtTable(billId: string, way: ReopenedPaymentWay): Promise<void> {
    const { bill } = this.app;
    const checks = this.app.paymentChecks();
    if (bill.activeTabId !== billId) return;
    this.app.tableTip().reopened(billId, way.agreed);
    const pay = await checks.openBillPaying("whole", checks.payLinesOnScreen());
    const open = () =>
      pay !== null && bill.activeTabId === billId && bill.billPayingNow(pay.id) !== null;
    if (!open()) return;
    await this.app.app.updateComplete;
    if (open()) this.app.app.renderRoot.querySelector("till-bill-pay-dialog")?.openPartPayment(way);
  }

  /** This till has taken a payment on `billId`. */
  paid(billId: string | null | undefined): void {
    const { session } = this;
    if (!session || session.billId !== billId) return;
    session.paidHere = true;
    void session.read();
  }

  /** The box's news can come before its answer to this till's own close or refund, which says how
   * it closed, and when the corrected document was not delivered. */
  #showFound(): void {
    const billId = this.session?.billId;
    if (!this.#found || !billId || this.#close.busy(billId) || this.#refunded) return;
    if (
      this.app.billPaying?.billId === billId ||
      (this.app.settlementDocument() && this.app.ticketWorkingOrderId() === billId)
    )
      return;
    const refunding = this.app.refunds().app.billRefunding;
    if (refunding?.billId === billId && refunding.busy) return;
    const { receipt, closedAt, correction } = this.#found;
    const message =
      this.#closed ??
      (this.#closedHere || (this.session?.paidHere && correction)
        ? closedWords(correction, this.#closedHere)
        : undefined) ??
      (closedAt
        ? fill(t("close_paid.closed_at"), {
            time: clockTime(Date.parse(closedAt), this.session?.timeZone),
          })
        : undefined);
    this.#found = undefined;
    void this.#showReceipt(receipt, message);
  }

  #keeping?: ReopenedBillSession | undefined;

  async #keep(session: ReopenedBillSession, amount: string) {
    const { app } = this;
    if (
      session.ended ||
      this.#keeping === session ||
      !app.bill.permissions.includes("payment.take")
    )
      return;
    this.#keeping = session;
    app.bill.errorKey = undefined;
    app.app.requestUpdate();
    try {
      const result = await keepBillTip(app.app, session.api, session.billId, amount);
      if ("message" in result) {
        if (session.ended) return;
        if (SIGN_IN_ENDED.has(result.code)) return void app.onLogout();
        if (tipOnAdvance(result.error)) app.bill.errorKey = "bill_refund.tip_on_advance";
        else if (!app.bill.copiedBills.refused(result.error, session.billId, "table", "tip"))
          app.bill.errorKey = { code: result.code, text: result.message };
      } else if (result.status === "settled") {
        void app.documentDelivery().printOwedReceipt(session.billId);
      }
      await session.read();
    } finally {
      if (this.#keeping === session) this.#keeping = undefined;
      app.app.requestUpdate();
    }
  }

  #refund(session: ReopenedBillSession, excess: string | null): void {
    const { billId, bill, timeZone } = session;
    const refunds = this.app.refunds();
    const label = reopenedBillName(bill!, timeZone);
    const visit = this.app.bill.operatorSession;
    const stillCurrent = () => this.session === session;
    // The read alone opens the receipt, unless its document needs a window of its own.
    const refunded: NonNullable<PayingOrder["found"]>["refunded"] = async (sent, did) => {
      this.#refunded = true;
      try {
        const { show, why } = await sent;
        const current = stillCurrent();
        if (show && current) this.#toBills();
        if (show) return show();
        if (did.balance.status === "settled" && current)
          this.#closed = refundedWords(did, bill!.bill, why);
        else if (why) refunds.app.say(why);
      } finally {
        this.#refunded = false;
      }
      await session.read();
    };
    const found = { expectedEdit: null, label, refunded } as const;
    void refunds.openRefund(excess, { surface: "counter", billId, visit, found }, { stillCurrent });
  }

  async #showReceipt(receipt: NewestReceipt | undefined, closed?: string): Promise<void> {
    const { bill, timeZone } = this.session ?? {};
    const found = ({ issuedAt, issuedBy }: TransactionReceipt) =>
      receiptSubtitle(bill && reopenedBillPlace(bill), issuedAt, issuedBy, timeZone);
    this.#toBills();
    if (!receipt) return;
    await this.app.opening().openHistoricalReceipt({ ...receipt, refundId: null, found, closed });
    if (!closed) return;
    await this.app.app.updateComplete;
    await this.app.app.renderRoot.querySelector("till-ticket-view")?.focusFullInvoice();
  }

  #till(): PaidBillCloseTill {
    const { app } = this;
    const { bill } = app;
    const read = (billId: string) =>
      this.session?.billId === billId ? this.session.bill : undefined;
    return {
      ...tablePaidBillTill(app),
      // The box itself delivers the document that closes the bill.
      invoice: (billId) => heldInvoiceOf(undefined, read(billId)?.bill),
      reopened: (billId) => {
        const row = read(billId)?.bill;
        return [row?.revision, row?.total, row?.outstanding, row?.overpaid].join();
      },
      unsettled: (billId) =>
        read(billId) && this.#foot(this.session!) ? read(billId)!.bill.revision : undefined,
      shows: (billId) => this.session?.billId === billId,
      refused: async (billId, cause) => {
        const session = this.session;
        if (session?.billId !== billId) return false;
        if (bill.copiedBills.refused(cause, billId)) bill.errorKey = undefined;
        if (isNetworkFailure(cause)) {
          const balance = await bill.api.getBillBalance(billId).catch(() => undefined);
          if (balance?.status === "settled") return true;
        }
        await session.read();
        // Close's page goes with Close, and takes the refusal it showed with it.
        if (!this.#foot(session)) bill.errorKey = refusalOf(cause);
        return false;
      },
      issued() {},
      closed: async (billId, ticket, undelivered) => {
        const session = this.session;
        if (session?.billId !== billId) return;
        // Another till's refund leaves the revision as it was, so the balance on screen can be old.
        const read = (signal: AbortSignal) => session.api.getBillBalance(billId, { signal });
        const balance = await withinLimit(read, OVERPAID_WAIT_MS).catch(() => undefined);
        if (this.session !== session) return;
        const over = overpaidOf({ overpaid: balance?.overpaid ?? "0.00" });
        const amount = over && formatMoney(decimal(over), currentLocale());
        const closed = `${t("close_paid.closed")}${amount ? ` ${fill(t("table.bill_overpaid"), { amount })}.` : ""}`;
        if (!ticket || !undelivered) {
          this.#closedHere = closed;
          return session.read();
        }
        this.#toBills();
        bill.result = ticket;
        bill.showTicket(billId, true, {
          surface: "counter",
          cashChange: null,
          keepsBasket: true,
          undelivered: { ...undelivered, refunded: closed },
        });
      },
    };
  }

  /** Close, as it stands; undefined while a payment or refund has no answer, while a changed bill
   * owes money, or when nobody here may close it. */
  #foot(session: ReopenedBillSession) {
    const { billId, bill } = session;
    if (!bill || moneyMoves(bill.balance)) return undefined;
    if (!this.app.bill.permissions.includes("payment.take")) return undefined;
    const { waiting, correction } = this.#close.buttons(billId);
    const unchanged = correction === "unchanged";
    if (Number(bill.balance.outstanding) > 0 && !unchanged) return undefined;
    return { waiting, unchanged, onPress: () => void this.#close.press(billId, "close") };
  }

  #changeCustomer(session: ReopenedBillSession): void {
    const { billId, bill, timeZone } = session;
    void changeBillCustomer(
      this.app,
      this.#close,
      billId,
      () => this.session === session,
      () => session.read(),
      {
        backLabel: reopenedBillPlace(bill!),
        billName: reopenedBillName(bill!, timeZone),
        panelInset: () => this.#pageInset(),
      },
      () => this.#screen(),
    );
  }

  #pageInset(): number {
    return this.app.payOrderPanePlacement()("find-bill").start;
  }

  #screen() {
    return this.app.app.renderRoot.querySelector("till-reopened-bill-screen");
  }

  render(): TemplateResult | typeof nothing {
    const session = this.session;
    if (!session) return nothing;
    const { app } = this;
    const navigation = app.navigation();
    const { billId } = session;
    return html`<till-reopened-bill-screen
      slot="drill"
      .billId=${billId}
      .bill=${session.bill}
      .changedElsewhere=${session.changedElsewhere}
      .stage=${session.stage}
      .timeZone=${session.timeZone}
      .close=${this.#foot(session)}
      .closeStep=${session.bill && closePageStep(this.#close, session.bill.bill as PartyBill, { billName: reopenedBillName(session.bill, session.timeZone), changeCustomer: () => this.#changeCustomer(session), reread: () => session.read(), screen: () => this.#screen() })}
      .pageInset=${this.#pageInset()}
      .customerBusy=${this.#close.busy(billId)}
      .changeCustomer=${
        session.bill &&
        app.placement.fullInvoices() &&
        app.bill.capabilities.includes("take-orders")
          ? () => this.#changeCustomer(session)
          : undefined
      }
      .pay=${session.bill && app.opening().payReopened(session, reopenedBillName(session.bill, session.timeZone))}
      .keeping=${this.#keeping === session}
      .refundChecks=${{ api: session.api, permissions: app.bill.permissions, capabilities: app.bill.capabilities, refresh: () => session.read() }}
      .moneyMoves=${session.bill !== undefined && moneyMoves(session.bill.balance)}
      .tip=${app.bill.permissions.includes("payment.take") ? this.#tip : undefined}
      .keep=${app.bill.permissions.includes("payment.take") ? (amount: string) => void this.#keep(session, amount) : undefined}
      .retry=${() => session.read()}
      .reread=${() => session.read(true)}
      .discount=${(detail: AdjustDetail) => void app.tillAdjustments().onAdjust(new CustomEvent("adjust", { detail }))}
      .takeOff=${(detail: CancelItemDetail) => void app.itemCancellation().onCancelItem(new CustomEvent("cancel-item", { detail }))}
      .removing=${app.placement.billDiscounts.removing}
      .refund=${(excess: string) => this.#refund(session, excess)}
      .viewPayments=${() => this.#refund(session, null)}
      .back=${() => {
        const bills = () => navigation.pushDrill({ kind: "find-bill" }, true);
        navigation.back(false, "find-bill", bills);
      }}
    ></till-reopened-bill-screen>`;
  }
}
