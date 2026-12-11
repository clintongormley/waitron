import { compareDecimal, decimal } from "@waitron/shared";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { agreedItemsTip, agreedShareTip, type TableTip } from "../state/agreed-tip.js";
import type { GuestTipPercent } from "../state/guest-tip.js";
import type { ShareRun } from "../state/share-run.js";
import type { GuestShare } from "./guest-share.js";

/** What the guest being asked pays: a share, dishes, or the rest of a bill some dishes of were paid
 * for. */
export type AskedOn = "share" | "items" | "rest";

/** One Pay window's guests asked for a tip on their share of a bill, on the tip the table agreed on
 * the whole of it, which `table` keeps. */
export class ShareGuests {
  readonly #table: () => TableTip;
  #asking: AskedOn | null = null;
  /** The share the tip on Pay was chosen on, null when no guest chose that tip on their share. */
  #tipped: { on: AskedOn; amount: string } | null = null;

  constructor(table: () => TableTip) {
    this.#table = table;
  }

  get asking(): AskedOn | null {
    return this.#asking;
  }

  /** What the guest whose tip is the one on Pay chose it on, null when no guest chose it so no
   * other payment may take it. */
  get tippedOn(): AskedOn | null {
    return this.#tipped?.on ?? null;
  }

  /** Whether that guest chose their tip on another amount than `amount`, the box's price for their
   * share now; undefined while the box has not said. */
  repriced(amount: string | undefined): boolean {
    if (this.#tipped === null || amount === undefined) return false;
    return compareDecimal(decimal(amount), decimal(this.#tipped.amount)) !== 0;
  }

  /** The guest handed the whole bill back. */
  agree(
    tip: string | null,
    percent: GuestTipPercent | null,
    payments: readonly BillPaymentView[],
  ): void {
    this.#table().agree(
      tip === null
        ? null
        : percent !== null
          ? { kind: "percent", percent }
          : { kind: "total", tip, before: payments.map(({ id }) => id) },
    );
  }

  /** The waiter typed or removed Pay's tip; on the whole bill that replaces what was agreed. */
  waiterTip(onWhole: boolean): void {
    this.#tipped = null;
    if (onWhole) this.#table().agree(null);
  }

  ask(on: AskedOn): void {
    this.#asking = on;
    this.#tipped = null;
  }

  /** The guest handed back their share of `amount`. */
  handedBack(tip: string | null, amount: string | null): void {
    const on = this.#asking;
    this.#tipped = tip === null || amount === null || on === null ? null : { on, amount };
    this.#asking = null;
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
    const table = this.#table();
    return {
      amount,
      guest: run.paidCount + 1,
      guests: run.paidCount + guestsLeft,
      opens: agreedShareTip(table.on(balance?.workingOrderId), {
        share: amount,
        payments: balance?.payments ?? [],
        guestsLeft,
        itemsTips: table.itemsTips,
      }),
    };
  }

  /** The dishes one guest pays for, priced `dishes`, or the rest of the bill, which is offered all
   * that is left of the agreed tip whatever the box prices it at. */
  items(dishes: string | null, balance: BillBalance | null): GuestShare {
    const table = this.#table();
    return {
      amount: dishes,
      items: true,
      opens: agreedItemsTip(table.on(balance?.workingOrderId), {
        dishes,
        outstanding: this.#asking === "rest" ? dishes : (balance?.outstanding ?? null),
        payments: balance?.payments ?? [],
        itemsTips: table.itemsTips,
      }),
    };
  }
}
