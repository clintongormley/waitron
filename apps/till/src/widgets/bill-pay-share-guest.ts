import { addDecimal, compareDecimal, decimal } from "@waitron/shared";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { agreedItemsTip, agreedShareTip, type AgreedTip } from "../state/agreed-tip.js";
import type { GuestTipPercent } from "../state/guest-tip.js";
import type { ShareRun } from "../state/share-run.js";
import type { PayRequest } from "./bill-pay-dialog.js";
import type { GuestShare } from "./guest-share.js";

/** What Pay keeps of its guests' tips when a table splits equally or by dishes: the one agreed on the
 * whole bill, and whether the guest whose share it is has still to be asked. */
export class ShareGuests {
  #agreed: AgreedTip | null = null;
  /** The tips taken on dishes paid for since the agreement, which leave on bills of their own. */
  #itemsTips = "0.00";
  /** Whether dishes were paid for since the agreement, so it carries to the rest of the bill. */
  #dishesPaid = false;
  #billId?: string;
  #asking: "share" | "items" | "rest" | null = null;
  /** The share the tip on Pay was chosen on, null when no guest chose that tip on their share. */
  #tippedOn: string | null = null;

  /** The tip agreed on the whole bill; set where a printed bill is reopened as another. */
  get agreed(): AgreedTip | null {
    return this.#agreed;
  }

  set agreed(agreed: AgreedTip | null) {
    this.#agreed = agreed;
    this.#itemsTips = "0.00";
    this.#dishesPaid = false;
  }

  /** What the guest being asked pays: a share, dishes or the rest of a bill some paid dishes of. */
  get asking(): "share" | "items" | "rest" | null {
    return this.#asking;
  }

  /** Whether the rest of the bill is asked about: dishes were paid for since a tip was agreed. */
  get restAsked(): boolean {
    return this.#dishesPaid && this.#agreed !== null;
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

  /** Dishes were paid for with `tip`, which leaves with them on a bill of their own. */
  itemsPaid(tip: string | null = null): void {
    if (tip !== null) this.#itemsTips = addDecimal(decimal(this.#itemsTips), decimal(tip));
  }

  /** The box answered `asked` with a payment in `state`; a card still being taken counts, as its
   * tip does on the bill's own payments. */
  paid({ choice, pay }: Pick<PayRequest, "choice" | "pay">, state: BillPaymentView["state"]): void {
    if ((state !== "received" && state !== "pending") || choice.kind !== "items") return;
    this.#dishesPaid = true;
    if (pay.method === "card") this.itemsPaid(pay.addedTip ?? null);
  }

  /** A Pay opens: it asks nobody yet, and holds no guest's tip. */
  opened(): void {
    this.#asking = null;
    this.#tippedOn = null;
  }

  ask(on: "share" | "items" | "rest" = "share"): void {
    this.#asking = on;
    this.#tippedOn = null;
  }

  /** The guest handed back their share of `amount`. */
  handedBack(tip: string | null, amount: string | null): void {
    this.#asking = null;
    this.#tippedOn = tip === null ? null : amount;
  }

  stop(): void {
    this.#asking = null;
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
      opens: agreedShareTip(this.agreed, {
        share: amount,
        payments,
        guestsLeft,
        itemsTips: this.#itemsTips,
      }),
    };
  }

  /** The dishes one guest pays for, priced `dishes`, or the rest of the bill. */
  items(dishes: string | null, balance: BillBalance | null): GuestShare {
    return {
      amount: dishes,
      items: true,
      opens: agreedItemsTip(this.agreed, {
        dishes,
        outstanding: balance?.outstanding ?? null,
        payments: balance?.payments ?? [],
        itemsTips: this.#itemsTips,
      }),
    };
  }
}
