import { html, type PropertyValues, type ReactiveElement, type TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import "./split-equally.js";
import type { SplitEquallyStartDetail } from "./split-equally.js";
import type { BillBalance } from "../api/payments-api.js";
import type { PaymentDraft } from "./bill-pay-draft.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { EntryOptions } from "./bill-pay-entry.js";
import { moneyPlus } from "../state/bill-payment.js";
import type { PaidShare, ShareRun } from "../state/share-run.js";
import type { TillNavigation } from "../till-navigation.js";
import { refusalText, type PayRefusal } from "./pay-refusal.js";
import { PEOPLE } from "./share-pay.js";
import { focusIn } from "./focus-in.js";

export type PayHistory = Pick<
  TillNavigation,
  | "enterSplit"
  | "leaveSplit"
  | "startShare"
  | "enterPayChild"
  | "backFromPayChild"
  | "retirePayChild"
>;

export type SeparatePayHistory = Pick<
  PayHistory,
  "enterPayChild" | "backFromPayChild" | "retirePayChild"
>;

/** Changes how many are still to pay in the phones' split, `paid` being how many the till showed as
 * paid. Answers how many now are, null with nothing owed, or why it was refused. */
export type ChangeSplit = (people: number, paid: number) => Promise<number | PayRefusal | null>;

/** What Split equally shows is read from these afresh at every render: the run is the one record
 * of who has paid. */
interface SplitSource {
  readonly balance: BillBalance | null;
  readonly receiptGuests: number | null;
  readonly run: ShareRun;
}

interface SplitShown {
  readonly taken: boolean;
  readonly startCount: number | null;
  readonly left: string;
  readonly paid: readonly PaidShare[];
  readonly byPhone: boolean;
}

function shown({ balance, receiptGuests, run }: SplitSource): SplitShown {
  const held = balance === null ? decimal("0") : moneyPlus(balance.received, balance.reserved);
  const split = balance?.split;
  return {
    taken: compareDecimal(held, decimal("0")) > 0,
    startCount: split ? run.paidCount + split.left : (run.of ?? receiptGuests),
    left: balance?.outstanding ?? "0.00",
    paid: run.paid,
    byPhone: split !== undefined,
  };
}

/** What the starting count is read from; a card received leaves it as it was. */
const startsFrom = ({ taken, startCount, left, paid }: SplitShown): string =>
  `${taken} ${startCount} ${left} ${paid.length}`;

/** One opening of Split equally. The count kept from before holds only while what the screen
 * starts from is as it was at opening; once that changes, the starting rule applies. */
export class SplitOpening {
  readonly #source: () => SplitSource;
  #kept: number | null;
  readonly #from: string;
  busy = false;
  refusal: PayRefusal | null = null;

  constructor(source: () => SplitSource, keptPeople: string) {
    this.#source = source;
    const now = source();
    this.#kept = PEOPLE.test(keptPeople) ? Number(keptPeople) + now.run.paidCount : null;
    this.#from = startsFrom(shown(now));
  }

  now(): SplitShown & { keptCount: number | null } {
    const now = shown(this.#source());
    if (startsFrom(now) !== this.#from) this.#kept = null;
    return { ...now, keptCount: this.#kept };
  }

  /** Starts among `guests`, once the box has taken a number changed on the phones' split. */
  async start(pay: TillBillPayDialog, guests: number, start: (guests: number) => void) {
    const { byPhone, startCount, paid } = this.now();
    if (!byPhone || guests === startCount || !pay.changeSplit) return start(guests);
    [this.busy, this.refusal] = [true, null];
    pay.requestUpdate();
    const left = await pay.changeSplit(guests - paid.length, pay.balance!.split!.paid);
    this.busy = false;
    if (typeof left !== "number") this.refusal = left;
    else if (pay.splitShown === this) start(this.now().paid.length + left);
    pay.requestUpdate();
  }
}

/** Whether Pay has read the bill again. Not where it answers a payment, which the record must count
 * on the number that payment was sent for. */
export const billRead = (pay: TillBillPayDialog, changed: PropertyValues): boolean =>
  !pay.busy &&
  (changed.has("balance") || changed.has("busy")) &&
  (!changed.has("taken") || pay.taken === null || pay.taken.settled === true);

/** Counts the guests still to pay as the phones' split does, while there is one. True where the
 * draft Pay opened with, `kept`, follows too. */
export function followSplit(
  balance: BillBalance | null,
  pay: Pick<EntryOptions, "chosenWay" | "people" | "run" | "setPeople">,
  kept: PaymentDraft | undefined,
): boolean {
  const left = balance?.split?.left;
  if (left === undefined) return false;
  pay.run().regroup(pay.run().paidCount + left);
  const before = pay.people();
  if (pay.chosenWay() !== "share" || before === "" || before === String(left)) return false;
  pay.setPeople(String(left));
  if (kept?.people !== before) return false;
  kept.people = String(left);
  return true;
}

const SHARE_WAY = '[data-quiet-pay-way="share"], input[name="way"][value="share"]';
export const focusPayWay = (host: ReactiveElement): void => void focusIn(host, SHARE_WAY);

export function splitEquallyScreen(
  host: TillBillPayDialog,
  opening: SplitOpening,
  billName: string,
  back: () => void,
  start: (guests: number) => void,
  history?: PayHistory,
): TemplateResult {
  const now = opening.now();
  return html`<till-split-equally
    .billName=${billName}
    .left=${now.left}
    .taken=${now.taken}
    .startCount=${now.startCount}
    .keptCount=${now.keptCount}
    .paid=${now.paid}
    .byPhone=${now.byPhone}
    .busy=${opening.busy}
    .failed=${opening.refusal === null ? "" : refusalText(opening.refusal)}
    @split-equally-back=${(event: Event) => {
      event.stopPropagation();
      if (history) history.leaveSplit(back);
      else back();
    }}
    @split-equally-start=${(event: CustomEvent<SplitEquallyStartDetail>) => {
      event.stopPropagation();
      void opening.start(host, event.detail.guests, (guests) => {
        history?.startShare();
        start(guests);
        void focusIn(host, ["[data-quiet-pay] wt-top-bar", SHARE_WAY]);
      });
    }}
  ></till-split-equally>`;
}
