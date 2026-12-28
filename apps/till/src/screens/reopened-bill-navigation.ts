import { html, nothing, type TemplateResult } from "lit";
import { isNetworkFailure } from "../api/client.js";
import type { BillBalance } from "../api/payments-api.js";
import { reopenedBillKind, reopenedBillOf } from "../navigation.js";
import { expectedEditOf } from "../state/bill-edit.js";
import { overpaidOf, reservedOf } from "../state/bill-state.js";
import { PaidBillClose, type CloseWay, type PaidBillCloseTill } from "../state/close-paid-bill.js";
import { shownInvoiceFor } from "../state/pay-invoice-choice.js";
import { ReopenedBillSession } from "../state/reopened-bill-session.js";
import { counterZeroTender } from "../state/table-pay-quote.js";
import type { TillApp } from "../till-app.js";
import { renderCloseEmailDialog } from "../widgets/invoice-email-dialog.js";
import { reopenedBillName } from "./till-reopened-bill-screen.js";

/** Opens, reads, closes and leaves the reopened bill of a finished table on its own screen. */
export class ReopenedBillNavigation {
  #session?: ReopenedBillSession | undefined;
  /** The bill this till reopened to show it here: leaving it unchanged closes it again. */
  #reopenedHere?: string | undefined;
  readonly #close: PaidBillClose;

  constructor(private readonly app: TillApp["viewOptions"]) {
    this.#close = new PaidBillClose({ requestUpdate: () => app.app.requestUpdate() }, this.#till());
  }

  open(billId: string, here = false): void {
    const navigation = this.app.navigation();
    if (here) {
      this.#reopenedHere = billId;
      // The finished table's address goes, so Back finds Bills behind the bill.
      navigation.pushDrill({ kind: "find-bill" }, true);
    }
    navigation.pushDrill({ kind: reopenedBillKind(billId) });
  }

  /** Follows the screen on show: starts reading the bill it names, and stops for one left. */
  drillChanged(): void {
    const { app } = this;
    const kind = app.drill()?.kind;
    const billId = reopenedBillOf(kind);
    const session = this.#session;
    if (session?.billId === billId && session?.api === app.app.api) return;
    if (session) {
      if (kind === "find-bill") this.#closeIfUnchanged(session);
      session.stop();
      this.#close.leave();
      this.#session = undefined;
    }
    if (billId === undefined) return;
    if (this.#reopenedHere !== billId) this.#reopenedHere = undefined;
    const opened = new ReopenedBillSession(billId, app.app.api, app.box().live, {
      changed: () => app.app.requestUpdate(),
      left: (at) => {
        if (this.#session !== opened) return;
        if (at === "closed") return void this.#showReceipt(billId, null);
        const operator = app.bill.operatorSession;
        const current = () => operator === app.bill.operatorSession && app.app.isConnected;
        this.#toBills();
        void app.opening().openParty(at.partyId, current);
      },
    });
    this.#session = opened;
  }

  /** Neither its failure nor its receipt is said: the bill then stays Reopened in Bills. */
  #closeIfUnchanged(session: ReopenedBillSession): void {
    const { billId, api } = session;
    const here = this.#reopenedHere === billId;
    this.#reopenedHere = undefined;
    if (!here || this.#foot(session)?.correction !== "unchanged") return;
    const readBills = () =>
      this.app.app.renderRoot.querySelector("till-find-bill-screen")?.readAgain();
    void api.closeZeroBill(billId, this.#close.till.request(billId)).then(readBills, readBills);
  }

  #toBills(): void {
    this.#reopenedHere = undefined;
    this.app.navigation().pushDrill({ kind: "find-bill" }, true);
  }

  /** `saleId` is the correction a close here filed; null for the bill's own receipt. */
  async #showReceipt(billId: string, saleId: string | null): Promise<void> {
    const { app } = this;
    const session = this.#session;
    const operator = app.bill.operatorSession;
    const found = session?.bill && reopenedBillName(session.bill, session.timeZone);
    const own =
      saleId === null &&
      (await app.app.api.getBillBalance(billId).then(
        (balance) => balance.saleId,
        () => undefined,
      ));
    if (this.#session !== session || operator !== app.bill.operatorSession) return;
    this.#toBills();
    const sale = saleId ?? own;
    if (!sale) return;
    await app.opening().openHistoricalReceipt({
      saleId: sale,
      workingOrderId: saleId === null ? billId : null,
      refundId: null,
      found,
    });
  }

  #till(): PaidBillCloseTill {
    const { app } = this;
    const { bill } = app;
    const read = (billId: string) =>
      this.#session?.billId === billId ? this.#session.bill : undefined;
    return {
      api: () => bill.api,
      operatorSession: () => bill.operatorSession,
      allergy: () => app.tableAllergy(),
      mayPrint: () => bill.mayPrintReceipt,
      takesOrders: () => bill.capabilities.includes("take-orders"),
      fullInvoices: () => app.placement.fullInvoices(),
      receiptLimit: () => app.simplifiedInvoiceLimit(),
      equipment: () => bill.deviceEquipment,
      // The box corrects a reopened bill as the kind it was issued as, and delivers it itself.
      invoice: () => null,
      printDelivery: (options) => app.payPrinter().printDelivery(null, options),
      saveDelivery: () => Promise.resolve(),
      request: (billId) => {
        const { bill: row, edit } = read(billId)!;
        return {
          ...counterZeroTender(app.takesCash(), bill.capabilities),
          revision: row.revision,
          expectedEdit: expectedEditOf(edit),
          shownInvoice: shownInvoiceFor(
            { bills: [row], chosen: undefined, stored: undefined },
            billId,
          ),
        };
      },
      reopened: (billId) => {
        const row = read(billId)?.bill;
        return [row?.revision, row?.total, row?.outstanding, row?.overpaid].join();
      },
      documentDelivery: () => app.documentDelivery(),
      shows: (billId) => this.#session?.billId === billId,
      say: (error) => (bill.errorKey = error),
      refused: async (billId, cause) => {
        if (bill.copiedBills.refused(cause, billId)) bill.errorKey = undefined;
        const session = this.#session;
        if (session?.billId !== billId) return false;
        if (isNetworkFailure(cause)) {
          const balance = await bill.api.getBillBalance(billId).catch(() => undefined);
          if (balance?.status === "settled") return true;
        }
        await session.read();
        return false;
      },
      closed: (billId, ticket, undelivered) => {
        if (this.#session?.billId !== billId) return;
        if (!undelivered) return this.#showReceipt(billId, ticket.correction?.saleId ?? null);
        this.#toBills();
        bill.result = ticket;
        bill.showTicket(billId, true, {
          surface: "counter",
          cashChange: null,
          keepsBasket: true,
          undelivered,
        });
      },
    };
  }

  /** The ways to close the bill as it stands; undefined while its money or its dishes differ from
   * what was paid, or nobody here may close it. */
  #foot({ billId, bill }: ReopenedBillSession) {
    const { permissions, capabilities } = this.app.bill;
    if (!bill || moneyMoves(bill.balance) || overpaidOf(bill.balance) !== null) return undefined;
    if (!permissions.includes("payment.take") && !capabilities.includes("take-orders"))
      return undefined;
    const buttons = this.#close.buttons(billId);
    if (Number(bill.balance.outstanding) > 0 && buttons.correction !== "unchanged")
      return undefined;
    return { ...buttons, onPress: (way: CloseWay) => void this.#close.press(billId, way) };
  }

  render(): TemplateResult | typeof nothing {
    const session = this.#session;
    if (!session) return nothing;
    const { app } = this;
    const navigation = app.navigation();
    const { billId } = session;
    return html`<till-reopened-bill-screen
        slot="drill"
        .billId=${billId}
        .bill=${session.bill}
        .stage=${session.stage}
        .timeZone=${session.timeZone}
        .closes=${this.#foot(session)}
        .moneyMoves=${session.bill !== undefined && moneyMoves(session.bill.balance)}
        .retry=${() => session.read()}
        .viewPayments=${() =>
          void app.refunds().openRefund(
            null,
            {
              surface: "counter",
              billId,
              visit: app.bill.operatorSession,
              found: { expectedEdit: null },
            },
            { stillCurrent: () => this.#session === session },
          )}
        .back=${() => {
          const bills = () => navigation.pushDrill({ kind: "find-bill" }, true);
          navigation.back(false, "find-bill", bills);
        }}
      ></till-reopened-bill-screen
      >${renderCloseEmailDialog(app.app, this.#close.emailStep(billId))}`;
  }
}

function moneyMoves(balance: BillBalance): boolean {
  return (
    reservedOf(balance) !== null ||
    balance.payments.some(
      ({ state, refunds }) =>
        state === "pending" || refunds.some((refund) => refund.state === "pending"),
    )
  );
}
