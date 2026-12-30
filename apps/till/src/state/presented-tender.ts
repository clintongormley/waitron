import { compareDecimal, decimal } from "@waitron/shared";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { PartyBill } from "../api/floor-api.js";
import type { Tender } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { outsideCardValues } from "../widgets/outside-card.js";
import type { PresentedPayDetail } from "../widgets/presented-pay-dialog.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import type { ConfirmPaymentDetail } from "../widgets/tender-pay.js";
import { cardMachineRefused } from "./bill-payment.js";
import type { CounterError } from "./counter-error.js";
import { owedChangedWords } from "./counter-owed.js";
import { settleCardMark, type CardOutcomeMark } from "./presented-reader.js";
import { unknownAfterRefusalBeforeRoute, wholeTabErrorOf } from "./sale-refusals.js";
import type { PresentedPaying } from "./till-app-types.js";

interface PresentedTenderHost {
  current(id?: number): PresentedPaying | null;
  submitting(): boolean;
  bill(billId: string): PartyBill | undefined;
  held(open: PresentedPaying): boolean;
  show(open: PresentedPaying): void;
  start(): void;
  /** Answers whether the bill owing another amount is all that refused the card, so none was charged
   * and the bills are still to be read again. */
  payOnReader(
    id: number,
    bill: PartyBill,
    detail: Extract<PresentedPayDetail, { method: "card" }>,
  ): Promise<boolean>;
  payWhole(
    tender: ConfirmPaymentDetail,
    refused: (error: unknown, earlierUnanswered: boolean) => boolean,
  ): Promise<boolean>;
  copiedRefusal(error: unknown, billId: string): boolean;
  refuse(id: number, error: CounterError, manualCard: boolean): void;
  unanswered(billId: string): ConfirmPaymentDetail | undefined;
  close(id: number): void;
  showRefusal(id: number, refusal: PayRefusal | null): void;
  rereadSetup(): void;
  /** Reads the table's bills again, answering whether the till now shows that read. */
  rereadBills(): Promise<boolean>;
  /** Says, with Pay closed, that the payment `open` was given was not recorded, unless the till has
   * since left the table or the sign-in. */
  notRecorded(open: PresentedPaying, words: StringKey): void;
}

export const CHANGED = { code: "bill.allocation_changed" };

/** Pay's refusal of a payment because the bill owes another amount than it was sent for: a new
 * object each time, as Pay shows a refusal again only when it is not the one it had. */
export function changedRefusal(manualCard: boolean): PayRefusal {
  return { ...CHANGED, ...(manualCard ? { manualCard } : {}) };
}

/** Nothing is recorded under a card machine refusal, so Pay's machine picker shows it and setup is
 * read again for the venue's machines now. */
export function machineRefused(
  error: unknown,
  id: number,
  host: Pick<PresentedTenderHost, "showRefusal" | "rereadSetup">,
): boolean {
  if (!cardMachineRefused(error)) return false;
  host.showRefusal(id, { code: "management.request_invalid", field: "otherCardMachineId" });
  host.rereadSetup();
  return true;
}

/** Pay's Cash or Other card machine as the tender sent for a bill owing `owed`. */
export function wholeTender(
  detail: Exclude<PresentedPayDetail, { method: "card" }>,
  owed: string,
): Tender {
  if (detail.method === "cash") return { method: "cash", amount: detail.tendered, owed };
  return {
    method: "card",
    amount: owed,
    owed,
    ...(detail.externalRef === undefined ? {} : { externalRef: detail.externalRef }),
    ...(detail.otherCardMachineId === undefined
      ? outsideCardValues(detail)
      : { otherCardMachineId: detail.otherCardMachineId }),
  };
}

export class PresentedTender {
  constructor(private readonly host: PresentedTenderHost) {}

  /** Pay just opened on a bill whose card may be unconfirmed: {@link settleCardMark}. */
  opened(marks: Map<string, CardOutcomeMark>, api: TillApi): void {
    const open = this.host.current();
    if (open === null) return;
    const owed = () => this.host.bill(open.billId)?.outstanding;
    const before = owed();
    void settleCardMark(marks, api, open.billId, {
      idle: () => !this.host.submitting() && this.host.current(open.id) !== null,
      reread: async ({ status }) => {
        if (status === "settled") this.host.close(open.id);
        return await this.host.rereadBills();
      },
      redraw: () => this.host.showRefusal(open.id, owed() === before ? null : CHANGED),
    });
  }

  /** The presented bill's whole-payment sheet reopens locked on a tender that got no answer. */
  async pay(detail: PresentedPayDetail): Promise<void> {
    const open = this.host.current();
    if (open === null || this.host.submitting()) return;
    const bill = this.host.bill(open.billId);
    if (bill === undefined) return;
    if (this.host.held(open)) return;
    this.host.show({ ...open, refusal: null });
    this.host.start();
    if (detail.method === "card") {
      if (await this.host.payOnReader(open.id, bill, detail))
        await this.rereadChanged(open, "tender.owed_changed");
      return;
    }
    const tender = wholeTender(detail, bill.outstanding);
    await this.#send(open, tender, (error, earlierUnanswered) => {
      if (this.host.copiedRefusal(error, open.billId)) {
        this.host.close(open.id);
        return true;
      }
      if (isNetworkFailure(error)) {
        this.host.close(open.id);
        return false;
      }
      if (machineRefused(error, open.id, this.host)) return true;
      this.host.refuse(
        open.id,
        wholeTabErrorOf(error, { manualCard: tender.method === "card" }, earlierUnanswered),
        tender.method === "card",
      );
      return true;
    });
  }

  /** Sends `tender` and closes Pay once it is taken. `refused` is offered, while Pay is open, every
   * refusal but that the bill owes another amount, which Pay says before the bills are read again. */
  async #send(
    open: PresentedPaying,
    tender: ConfirmPaymentDetail,
    refused: (error: unknown, earlierUnanswered: boolean) => boolean,
  ): Promise<void> {
    let changed = false;
    const paid = await this.host.payWhole(tender, (error, earlierUnanswered) => {
      if (this.host.current(open.id) === null) return false;
      if ((error as { code?: unknown } | undefined)?.code !== CHANGED.code)
        return refused(error, earlierUnanswered);
      changed = true;
      this.host.showRefusal(open.id, changedRefusal(tender.method === "card"));
      return true;
    });
    if (paid) this.host.close(open.id);
    if (changed) await this.rereadChanged(open, owedChangedWords(tender));
  }

  /** Pay then shows what the bill owes now, or closes, saying so, when it owes nothing to take
   * here or cannot be read. The read itself can close Pay, by moving the till to another of the
   * table's bills. */
  async rereadChanged(open: PresentedPaying, words: StringKey): Promise<void> {
    const read = await this.host.rereadBills();
    const bill = this.host.bill(open.billId);
    if (
      read &&
      bill?.status === "placed" &&
      compareDecimal(decimal(bill.outstanding), decimal("0")) > 0
    )
      return;
    this.host.close(open.id);
    this.host.notRecorded(open, words);
  }

  /** The locked sheet's one action: {@link PresentedTenderHost.payWhole} sends the payment it holds for the bill as
   * it was first sent. With no answer again the sheet stays, still locked. */
  async resend(): Promise<void> {
    const open = this.host.current();
    if (open === null || this.host.submitting()) return;
    const tender = this.host.unanswered(open.billId);
    if (tender === undefined || this.host.held(open)) return;
    this.host.show({ ...open, refusal: null });
    const manualCard = tender.method === "card";
    await this.#send(open, tender, (error, earlierUnanswered) => {
      if (machineRefused(error, open.id, this.host)) return true;
      if (!isNetworkFailure(error) && !unknownAfterRefusalBeforeRoute(error, earlierUnanswered))
        this.host.refuse(open.id, wholeTabErrorOf(error, { manualCard }), manualCard);
      return true;
    });
  }
}
