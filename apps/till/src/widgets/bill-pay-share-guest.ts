import { compareDecimal, decimal } from "@waitron/shared";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import {
  agreedItemsTip,
  agreedShareTip,
  paidByPhoneSince,
  splitTip,
  type TableTip,
} from "../state/agreed-tip.js";
import type { ShareRun } from "../state/share-run.js";
import { choiceDone, openingChoice, type GuestShare, type GuestTipDone } from "./guest-share.js";

/** What the guest being asked pays: a share or dishes. */
export type AskedOn = "share" | "items";

/** `turn` asks the next guest only where the table's tip leaves them no part, `again` one whose own
 * tip no longer stands, and `change` one who is changing that tip. */
export type HowAsked = "turn" | "again" | "change";

/** The tip a guest has: `table` when it is still their part of the table's, not one they chose. */
type GuestTip = { tip: string; percent: number | null; table: boolean };

/** One Pay window's guests asked for a tip on their share of a bill, on the tip the table agreed on
 * the whole of it, which `table` keeps. */
export class ShareGuests {
  readonly #table: () => TableTip;
  #asking: AskedOn | null = null;
  /** Whether this guest's turn has begun and nobody has yet said if the table's tip covers them. */
  #undecided = false;
  /** The tip the guest being asked has already and is changing. */
  #changing: GuestTip | null = null;
  /** The guest's tip on Pay and the share it is on, null when Pay's tip is no guest's own. */
  #tipped: (GuestTip & { on: AskedOn; amount: string }) | null = null;

  constructor(table: () => TableTip) {
    this.#table = table;
  }

  get asking(): AskedOn | null {
    return this.#asking;
  }

  /** What the tip on Pay is on when it is one guest's, so that no other payment takes it; null when
   * it is not. */
  get tippedOn(): AskedOn | null {
    return this.#tipped?.on ?? null;
  }

  /** Whether that tip was worked out on another amount than `amount`, the box's price for their
   * share now; undefined while the box has not said. */
  repriced(amount: string | undefined): boolean {
    if (this.#tipped === null || amount === undefined) return false;
    return compareDecimal(decimal(amount), decimal(this.#tipped.amount)) !== 0;
  }

  /** The guest handed the whole bill back. */
  agree(tip: string | null, percent: number | null, payments: readonly BillPaymentView[]): void {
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

  ask(on: AskedOn, how: HowAsked = "turn"): void {
    this.stop();
    this.#asking = on;
    this.#undecided = on === "share" && how === "turn";
    if (how === "change") this.#changing = this.#tipped;
    this.#tipped = null;
  }

  /** The guest handed back their share of `amount`. */
  handedBack(tip: string | null, percent: number | null, amount: string | null): void {
    const on = this.#asking;
    const had = this.#changing;
    const same = percent === null ? had?.tip === tip : had?.percent === percent;
    this.#tipped =
      tip === null || amount === null || on === null
        ? null
        : { on, amount, tip, percent, table: had?.table === true && same };
    this.stop();
  }

  stop(): void {
    this.#asking = null;
    this.#undecided = false;
    this.#changing = null;
  }

  /** The guest's part of the table's tip, null when they are to be asked for one. */
  #tablePart(share: GuestShare, balance: BillBalance | null): GuestTipDone | null {
    const agreed = this.#table().on(balance?.workingOrderId);
    if (!balance?.split?.tip && paidByPhoneSince(agreed, balance?.payments ?? [])) return null;
    return choiceDone(share.amount, openingChoice(share));
  }

  /** The table's tip for the guest whose turn has begun, now theirs without being asked; null when
   * they are asked, or while their `share` is not known. */
  takeTableTip(share: GuestShare, balance: BillBalance | null): string | null {
    if (!this.#undecided || share.amount === null) return null;
    this.#undecided = false;
    const part = this.#tablePart(share, balance);
    if (part === null) return null;
    const { amount: tip, percent } = part;
    this.stop();
    this.#tipped = { on: "share", amount: share.amount, tip, percent, table: true };
    return tip;
  }

  /** How to ask the guest whose tip on Pay no longer stands at the box's `quote` for their
   * `share`, null while it does. A part of the table's follows the tips paid too. */
  outdated(
    quote: { applied: string } | null,
    share: (amount: string) => GuestShare,
    balance: BillBalance | null,
  ): HowAsked | null {
    if (this.#tipped === null || quote === null) return null;
    if (!this.#tipped.table) return this.repriced(quote.applied) ? "again" : null;
    if (balance === null) return null;
    const part = this.#tablePart(share(quote.applied), balance);
    return this.repriced(quote.applied) || part?.amount !== this.#tipped.tip ? "turn" : null;
  }

  /** `share` as its guest is asked about it, null while they may not have to be. */
  asked(share: GuestShare): GuestShare | null {
    if (this.#undecided) return null;
    if (this.#changing === null) return { ...share, opens: null };
    const { tip, percent } = this.#changing;
    return { ...share, opens: percent === null ? { tip } : { percent }, changes: true };
  }

  /** The share of the guest whose turn it is, the first of the `people` still to pay, with their part
   * of the table's tip: the one the guests chose on their phones, if they did. */
  share(
    amount: string | null,
    run: Pick<ShareRun, "paidCount">,
    people: string,
    balance: BillBalance | null,
  ): GuestShare {
    const guestsLeft = Number(people.trim());
    const table = this.#table();
    const split = balance?.split;
    return {
      amount,
      guest: run.paidCount + 1,
      guests: run.paidCount + guestsLeft,
      opens: split?.tip
        ? splitTip(split, amount)
        : agreedShareTip(table.on(balance?.workingOrderId), {
            share: amount,
            payments: balance?.payments ?? [],
            guestsLeft,
            itemsTips: table.itemsTips,
          }),
    };
  }

  /** The dishes one guest pays for, priced `dishes`. */
  items(dishes: string | null, balance: BillBalance | null): GuestShare {
    const table = this.#table();
    return {
      amount: dishes,
      items: true,
      opens: agreedItemsTip(table.on(balance?.workingOrderId), {
        dishes,
        outstanding: balance?.outstanding ?? null,
        payments: balance?.payments ?? [],
        itemsTips: table.itemsTips,
      }),
    };
  }
}
