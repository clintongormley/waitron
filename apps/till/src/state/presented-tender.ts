import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { PartyBill } from "../api/floor-api.js";
import type { Tender } from "../api/payments-api.js";
import { outsideCardValues } from "../widgets/outside-card.js";
import type { PresentedPayDetail } from "../widgets/presented-pay-dialog.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import type { ConfirmPaymentDetail } from "../widgets/tender-pay.js";
import { cardMachineRefused } from "./bill-payment.js";
import type { CounterError } from "./counter-error.js";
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
  payOnReader(
    id: number,
    bill: PartyBill,
    detail: Extract<PresentedPayDetail, { method: "card" }>,
  ): Promise<void>;
  payWhole(
    tender: ConfirmPaymentDetail,
    refused: (error: unknown, earlierUnanswered: boolean) => boolean,
  ): Promise<boolean>;
  copiedRefusal(error: unknown, billId: string): boolean;
  refuse(id: number, error: CounterError): void;
  unanswered(billId: string): ConfirmPaymentDetail | undefined;
  close(id: number): void;
  showRefusal(id: number, refusal: PayRefusal | null): void;
  rereadSetup(): void;
  /** Reads the table's bills again, answering whether the till now shows that read. */
  rereadBills(): Promise<boolean>;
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
  if (detail.method === "cash") return { method: "cash", amount: detail.tendered };
  return {
    method: "card",
    amount: owed,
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
      redraw: () =>
        this.host.showRefusal(
          open.id,
          owed() === before ? null : { code: "bill.allocation_changed" },
        ),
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
      await this.host.payOnReader(open.id, bill, detail);
      return;
    }
    const tender = wholeTender(detail, bill.outstanding);
    const paid = await this.host.payWhole(tender, (error, earlierUnanswered) => {
      if (this.host.current(open.id) === null) return false;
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
      );
      return true;
    });
    if (paid) this.host.close(open.id);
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
    const paid = await this.host.payWhole(tender, (error, earlierUnanswered) => {
      if (this.host.current(open.id) === null) return false;
      if (machineRefused(error, open.id, this.host)) return true;
      if (!isNetworkFailure(error) && !unknownAfterRefusalBeforeRoute(error, earlierUnanswered))
        this.host.refuse(open.id, wholeTabErrorOf(error, { manualCard }));
      return true;
    });
    if (paid) this.host.close(open.id);
  }
}
