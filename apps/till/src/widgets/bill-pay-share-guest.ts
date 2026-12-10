import { compareDecimal, decimal } from "@waitron/shared";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { agreedShareTip, type AgreedTip } from "../state/agreed-tip.js";
import type { GuestTipPercent } from "../state/guest-tip.js";
import type { ShareRun } from "../state/share-run.js";
import type { GuestShare } from "./guest-share.js";

/** What Pay keeps of its guests' tips when a table splits equally: the one agreed on the whole bill,
 * and whether the guest whose share it is has still to be asked. */
export class ShareGuests {
  /** The tip agreed on the whole bill; set where a printed bill is reopened as another. */
  agreed: AgreedTip | null = null;
  #billId?: string;
  #asking = false;
  /** The share the tip on Pay was chosen on, null when no guest chose that tip on their share. */
  #tippedOn: string | null = null;

  get asking(): boolean {
    return this.#asking;
  }

  /** Whether the card tip on Pay is the one a guest chose on their share, so no other payment may
   * take it. */
  get tipped(): boolean {
    return this.#tippedOn !== null;
  }

  /** Whether that guest chose their tip on another amount than `amount`, the box's price for their
   * share now; undefined while the box has not said. */
  repriced(amount: string | undefined): boolean {
    if (this.#tippedOn === null || amount === undefined) return false;
    return compareDecimal(decimal(amount), decimal(this.#tippedOn)) !== 0;
  }

  /** Nothing agreed on one bill is kept for another this Pay then shows. */
  showing(balance: BillBalance | null): void {
    if (balance === null || balance.workingOrderId === this.#billId) return;
    if (this.#billId !== undefined) this.agreed = null;
    this.#billId = balance.workingOrderId;
  }

  /** The guest handed the whole bill back. */
  agree(
    tip: string | null,
    percent: GuestTipPercent | null,
    payments: readonly BillPaymentView[],
  ): void {
    if (tip === null) this.agreed = null;
    else if (percent !== null) this.agreed = { kind: "percent", percent };
    else this.agreed = { kind: "total", tip, before: payments.map(({ id }) => id) };
  }

  /** The waiter typed or removed Pay's tip; on the whole bill that replaces what was agreed. */
  waiterTip(onWhole: boolean): void {
    this.#tippedOn = null;
    if (onWhole) this.agreed = null;
  }

  /** Dishes paid for leave with their tip on a bill of their own, so what is left of an agreed total
   * can no longer be read from this one. */
  itemsPaid(): void {
    if (this.agreed?.kind === "total") this.agreed = null;
  }

  ask(): void {
    this.#asking = true;
    this.#tippedOn = null;
  }

  /** The guest handed back their share of `amount`. */
  handedBack(tip: string | null, amount: string | null): void {
    this.#asking = false;
    this.#tippedOn = tip === null ? null : amount;
  }

  stop(): void {
    this.#asking = false;
  }

  /** The share being asked about, its guest the first of the `people` still to pay. */
  share(
    amount: string | null,
    run: Pick<ShareRun, "paidCount">,
    people: string,
    balance: BillBalance | null,
  ): GuestShare {
    const guestsLeft = Number(people.trim());
    const payments = balance?.payments ?? [];
    return {
      amount,
      guest: run.paidCount + 1,
      guests: run.paidCount + guestsLeft,
      opens: agreedShareTip(this.agreed, { share: amount, payments, guestsLeft }),
    };
  }
}
