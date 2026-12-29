import { html, nothing, type TemplateResult } from "lit";
import { isNetworkFailure } from "../api/client.js";
import type { NewestReceipt } from "../api/orders-api.js";
import type { ClosingCorrection } from "../api/payments-api.js";
import { fill, t } from "../i18n/t.js";
import { reopenedBillKind, reopenedBillOf } from "../navigation.js";
import { expectedEditOf } from "../state/bill-edit.js";
import { moneyMoves, overpaidOf } from "../state/bill-state.js";
import { PaidBillClose, type CloseWay, type PaidBillCloseTill } from "../state/close-paid-bill.js";
import { shownInvoiceFor } from "../state/pay-invoice-choice.js";
import { ReopenedBillSession } from "../state/reopened-bill-session.js";
import { counterZeroTender } from "../state/table-pay-quote.js";
import type { TillApp } from "../till-app.js";
import { renderCloseEmailDialog } from "../widgets/invoice-email-dialog.js";
import { viewPayments } from "./find-bill-open.js";
import { tablePaidBillTill } from "./table-paid-bill.js";
import { reopenedBillName } from "./till-reopened-bill-screen.js";

/** How the box closed the bill, and where its corrected document goes. */
function closedWords(correction?: ClosingCorrection): string {
  const { way, fullInvoice, recipient } = correction ?? {};
  const document = fullInvoice ? "invoice" : "receipt";
  const goes =
    way === "printed"
      ? t(`close_paid.${document}_printing`)
      : way === "emailed"
        ? fill(t(`close_paid.${document}_emailing`), { email: recipient ?? "" })
        : t(fullInvoice ? "invoice.corrective_not_delivered" : "paid.receipt_not_sent") + ".";
  return `${t("close_paid.closed")} ${correction ? goes : t("close_paid.nothing_changed")}`;
}

/** Opens, reads, closes and leaves the reopened bill of a finished table on its own screen. */
export class ReopenedBillNavigation {
  #session?: ReopenedBillSession | undefined;
  /** The bill this till reopened to show it here: leaving it unchanged closes it again. */
  #reopenedHere?: string | undefined;
  /** How this till has just closed the bill on screen, for the line above its receipt. */
  #closed?: string | undefined;
  /** A read found the bill closed, and this is its newest receipt. */
  #found?: { receipt: NewestReceipt | undefined } | undefined;
  readonly #close: PaidBillClose;

  constructor(private readonly app: TillApp["viewOptions"]) {
    const requestUpdate = () => {
      app.app.requestUpdate();
      this.#showFound();
    };
    this.#close = new PaidBillClose({ requestUpdate }, this.#till());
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
    const session = this.#session;
    if (session?.billId === billId && session?.api === app.app.api) return;
    if (session) {
      if (kind === "find-bill") this.#closeIfUnchanged(session);
      session.stop();
      this.#close.leave();
      this.#session = this.#found = this.#closed = undefined;
    }
    if (billId === undefined) return;
    if (this.#reopenedHere !== billId) this.#reopenedHere = undefined;
    const opened = new ReopenedBillSession(billId, app.app.api, app.box().live, {
      changed: () => app.app.requestUpdate(),
      left: (at) => {
        if (this.#session !== opened) return;
        if ("receipt" in at) {
          this.#found = at;
          return this.#showFound();
        }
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
    const { billId, api, bill } = session;
    const here = this.#reopenedHere === billId;
    this.#reopenedHere = undefined;
    if (!here || this.#foot(session)?.correction !== "unchanged") return;
    const readBills = () =>
      this.app.app.renderRoot.querySelector("till-find-bill-screen")?.readAgain();
    void api.closeReopenedUnchanged(billId, bill!.bill.revision).then(readBills, readBills);
  }

  #toBills(): void {
    this.#reopenedHere = undefined;
    this.app.navigation().pushDrill({ kind: "find-bill" }, true);
  }

  /** Whatever the box answers, the read says where the bill is now: closed shows its receipt. */
  async #closeUnchanged(session: ReopenedBillSession): Promise<void> {
    const { billId, api, bill } = session;
    const close = (signal: AbortSignal) =>
      api
        .closeReopenedUnchanged(billId, bill!.bill.revision, { signal })
        .then(() => {
          if (this.#session === session) this.#closed = closedWords();
        })
        .finally(() => session.read());
    await this.#close.save(billId, close, false);
  }

  /** The box's news can come before its answer to this till's own close, which says how it closed. */
  #showFound(): void {
    const billId = this.#session?.billId;
    if (!this.#found || !billId || this.#close.busy(billId)) return;
    const { receipt } = this.#found;
    this.#found = undefined;
    void this.#showReceipt(receipt, this.#closed);
  }

  async #showReceipt(receipt: NewestReceipt | undefined, closed?: string): Promise<void> {
    const bill = this.#session?.bill;
    const found = bill && reopenedBillName(bill, this.#session?.timeZone);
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
      this.#session?.billId === billId ? this.#session.bill : undefined;
    return {
      ...tablePaidBillTill(app),
      // The box corrects a reopened bill as the kind it was issued as, and delivers it itself.
      invoice: () => null,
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
      shows: (billId) => this.#session?.billId === billId,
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
        const session = this.#session;
        if (session?.billId !== billId) return;
        const { correction } = ticket;
        if (!undelivered)
          return this.#showReceipt(
            correction
              ? { saleId: correction.saleId, workingOrderId: null }
              : session.bill?.receipt,
            closedWords(correction),
          );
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
  #foot(session: ReopenedBillSession) {
    const { billId, bill } = session;
    const { permissions, capabilities } = this.app.bill;
    if (!bill || moneyMoves(bill.balance) || overpaidOf(bill.balance) !== null) return undefined;
    if (!permissions.includes("payment.take") && !capabilities.includes("take-orders"))
      return undefined;
    const buttons = this.#close.buttons(billId);
    if (Number(bill.balance.outstanding) > 0 && buttons.correction !== "unchanged")
      return undefined;
    const onPress = (way: CloseWay) =>
      void (way === "close" ? this.#closeUnchanged(session) : this.#close.press(billId, way));
    return { ...buttons, onPress };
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
          viewPayments(
            app.refunds(),
            billId,
            app.bill.operatorSession,
            () => this.#session === session,
          )}
        .back=${() => {
          const bills = () => navigation.pushDrill({ kind: "find-bill" }, true);
          navigation.back(false, "find-bill", bills);
        }}
      ></till-reopened-bill-screen
      >${renderCloseEmailDialog(app.app, this.#close.emailStep(billId))}`;
  }
}
