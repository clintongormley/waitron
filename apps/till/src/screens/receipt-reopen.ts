import { TILL_LIVE_TYPES } from "../api/live-connection.js";
import type { BillReopening } from "../api/orders-api.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { refusalOf } from "../state/bill-payment.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-request.js";
import { liveRefresh } from "../state/live-gate.js";
import { withinLimit } from "../state/write-answer.js";
import type { OverrideConfirmDetail } from "../widgets/supervisor-override-dialog.js";
import { openParty } from "./find-bill-open.js";
import type { FoundBillOpeningHost } from "./found-bill-opening-host.js";
import { reopenApproval, reopenApprovalWindow, type ReopenApproval } from "./reopen-approval.js";
import type { HistoricalReceipt } from "./till-document-delivery.js";
import type { EndLineParts } from "./till-receipt-screen.js";

interface Offer {
  receipt: HistoricalReceipt;
  billId: string;
  /** Set while the box would reopen the bill. */
  revision?: number | undefined;
  reading?: object;
  busy?: boolean;
  failure?: string | undefined;
  approval?: ReopenApproval | undefined;
}

const SAYS_NOTHING = new Set(["bill.reopened", "bill.not_closed", "working_order.out_of_date"]);

/** Reopen bill on a receipt opened from Bills. */
export class ReceiptReopen {
  #offer?: Offer | undefined;
  #live?: { stop(): void };

  constructor(private readonly host: FoundBillOpeningHost) {}

  /** Asks the box as a receipt opens, after a refund on it, and on the box's news. */
  read(receipt: HistoricalReceipt, billId: string | undefined): void {
    if (this.#offer?.receipt === receipt) return void this.#read(this.#offer);
    this.#live?.stop();
    this.#offer = undefined;
    if (billId === undefined || receipt.returnTo !== "find-bill") return;
    const offer: Offer = (this.#offer = { receipt, billId });
    const run = () => (this.#shown(offer) ? void this.#read(offer) : live.stop());
    const types = TILL_LIVE_TYPES.tableOrder!;
    const live = (this.#live = liveRefresh(this.host.live(), { types, immediate: true, run }));
  }

  #shown(offer = this.#offer): offer is Offer {
    return offer !== undefined && this.host.historicalReceipt === offer.receipt;
  }

  async #read(offer: Offer): Promise<BillReopening | undefined> {
    const reading = (offer.reading = {});
    const found = await withinLimit(
      async (signal) => this.host.api().getBillReopening(offer.billId, { signal }),
      READ_LIMIT_MS,
    ).catch(() => undefined);
    if (found && offer.reading === reading) {
      offer.revision = !found.reopened && found.mayReopen ? found.revision : undefined;
      this.host.update();
    }
    return found;
  }

  /** The press of the receipt on show; undefined while the box would refuse it. */
  row(): (() => void) | undefined {
    const offer = this.#offer;
    if (!this.#shown(offer) || offer.revision === undefined) return undefined;
    return () => void this.#press(offer);
  }

  /** `parts` with why the last press was refused. */
  parts(parts: EndLineParts): EndLineParts {
    const failure = this.#shown(this.#offer) && this.#offer.failure;
    return failure ? { numbers: parts.numbers, failure } : parts;
  }

  async #press(offer: Offer, approver?: OverrideConfirmDetail): Promise<void> {
    if (offer.busy) return;
    Object.assign(offer, { busy: true, failure: undefined });
    if (offer.approval) offer.approval = { ...offer.approval, error: null };
    this.host.update();
    try {
      await this.#reopen(offer, approver);
    } catch (error) {
      if (this.#shown(offer)) await this.#refused(offer, error, approver);
    }
    offer.busy = false;
    this.host.update();
  }

  async #reopen(offer: Offer, approver?: OverrideConfirmDetail): Promise<void> {
    const body = { expectedRevision: offer.revision!, ...(approver && { approver }) };
    const bill = await withinLimit(
      (signal) => this.host.api().reopenBill(offer.billId, body, { signal }),
      TABLE_REQUEST_LIMIT_MS,
    );
    if (!bill) throw new TypeError("no answer");
    if (!this.#shown(offer)) return;
    offer.approval = undefined;
    if (bill.atTable === false) this.host.openReopenedBill(offer.billId, true);
    else await openParty(this.host, bill.partyId, () => this.#shown(offer));
  }

  async #refused(offer: Offer, error: unknown, approver?: OverrideConfirmDetail): Promise<void> {
    const approvers = offer.approval?.approvers;
    const asked = await reopenApproval(this.host.api(), error, approver, approvers);
    offer.approval = "refused" in asked ? undefined : asked;
    if (!("refused" in asked)) return;
    const { code } = refusalOf(asked.refused);
    const unanswered = code === "network";
    let known = true;
    if (unanswered || SAYS_NOTHING.has(code)) {
      const found = await this.#read(offer);
      if (!this.#shown(offer)) return;
      if (code === "bill.reopened" || found?.reopened)
        return this.host.openReopenedBill(offer.billId, false);
      if (!unanswered) return;
      known = found !== undefined;
    }
    const why = unanswered
      ? t("deferred_close.unanswered")
      : code === "order.payment_in_flight"
        ? t("close_paid.payment_waiting")
        : codeMessage(code).replace(/\.?$/, ".");
    offer.failure = known ? `${t("close_paid.not_reopened")} ${why}` : why;
    this.host.update();
    await this.host.rendered();
    const ticket = this.host.renderRoot().querySelector("till-ticket-view");
    await ticket?.updateComplete;
    ticket?.shadowRoot!.querySelector("[data-full-invoice-line]")?.scrollIntoView();
  }

  render() {
    const offer = this.#offer;
    const approval = this.#shown(offer) ? offer.approval : undefined;
    const close = () => {
      offer!.approval = undefined;
      this.host.update();
    };
    const press = (approver: OverrideConfirmDetail) => void this.#press(offer!, approver);
    return reopenApprovalWindow(approval, offer?.busy, press, close);
  }
}
