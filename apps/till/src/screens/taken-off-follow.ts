import { html, type ReactiveController, type ReactiveControllerHost } from "lit";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import type { PartyBill } from "../api/floor-api.js";
import type { TakenOff } from "../api/take-offs-api.js";
import { fill, t } from "../i18n/t.js";
import { money } from "../state/discount-check-words.js";
import type { TillBillDiscountRow } from "../widgets/bill-discount-row.js";
import type { CancelItemDetail } from "./item-cancellation.js";

type FollowedBill = Pick<
  PartyBill,
  "workingOrderId" | "takenOff" | "total" | "outstanding" | "overpaid"
>;

interface Followed {
  bill: FollowedBill | undefined;
  /** The discount being removed or the entry being put back, if any. */
  removing: string | null;
  /** What holds the bill's dish and discount rows. */
  roots: readonly (ParentNode | null | undefined)[];
}

/** The discount or entry (`id`), or the `dish`, asked about, and what was `off` by then. */
type Asked = { id?: string; dish?: CancelItemDetail; off: readonly TakenOff[] };

/** After this till takes something off a reopened bill, moves the focus to its ×, and after ×, to
 * the dish it went back on; and says the bill's new totals. What another till does moves nothing,
 * unless this till's own request is out or was never answered. */
export class TakenOffFollow implements ReactiveController {
  #billId?: string | undefined;
  #asked: Asked | undefined;
  #target: TakenOff | undefined;
  #said = "";

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly read: () => Followed,
  ) {
    host.addController(this);
  }

  /** The person is asked about taking this dish off. */
  taking(dish: CancelItemDetail): void {
    this.#asked = { dish, off: this.read().bill?.takenOff ?? [] };
  }

  /** The focus is about to move. */
  get moving(): boolean {
    return this.#target !== undefined;
  }

  render() {
    return html`<p class="visually-hidden" role="status" data-totals-said>${this.#said}</p>`;
  }

  hostUpdated(): void {
    const { bill, removing } = this.read();
    if (bill?.workingOrderId !== this.#billId) {
      this.#billId = bill?.workingOrderId;
      this.#asked = this.#target = undefined;
      this.#say("");
    }
    if (!bill) return;
    const off = bill.takenOff ?? [];
    // Until this till sends its request, what comes off is another's doing.
    if (this.#asked?.dish?.sent === false) this.#asked.off = off;
    if (removing !== null) {
      if (this.#asked?.id !== removing) this.#asked = { id: removing, off };
      return;
    }
    const target = this.#asked && settled(this.#asked, off);
    // Refused, its × was greyed out meanwhile and lost the focus.
    if (!target && this.#asked?.id !== undefined)
      this.#target = off.find(({ recordId }) => recordId === this.#asked!.id);
    if (target || this.#asked?.id !== undefined) this.#asked = undefined;
    if (target) {
      this.#target = target;
      this.#say(totalsText(bill));
    } else if (this.#said !== totalsText(bill)) this.#say("");
    // A window still open over the bill keeps the focus until it closes.
    const at = deepActiveElement();
    if (this.#target && (!at || composedContains(at, this.host) || composedContains(this.host, at)))
      requestAnimationFrame(() => this.#move());
  }

  #say(words: string): void {
    if (words === this.#said) return;
    this.#said = words;
    this.host.requestUpdate();
  }

  #move(): void {
    const target = this.#target;
    if (!target) return;
    this.#target = undefined;
    const { roots } = this.read();
    const find = <T extends HTMLElement>(selector: string) =>
      roots.flatMap((root) => [...(root?.querySelectorAll<T>(selector) ?? [])]);
    const rows = find<TillBillDiscountRow>("till-bill-discount-row");
    const taken = rows.find((row) => row.takenOff?.recordId === target.recordId);
    const on = target.kind === "discount" ? target.discount.target : undefined;
    const lineId = target.kind === "dish" ? target.lineIds[0]! : on?.kind === "line" && on.lineId;
    const held = rows.filter((row) => row.form === "foot" && !row.takenOff);
    const discountId = target.kind === "discount" && target.discount.id;
    const x = (row?: Element) => row?.shadowRoot!.querySelector<HTMLElement>(".remove");
    const to =
      taken || !lineId
        ? x(taken ?? held.find((row) => row.discount?.id === discountId) ?? held.at(-1))
        : find(`[data-sent-lines~="${CSS.escape(lineId)}"] [data-sent-row]:enabled`)[0];
    // Drawn again, the screen puts a focus that has nowhere to go where it does any it loses.
    if (to) to.focus();
    else this.host.requestUpdate();
  }
}

/** What the bill lists off it because of `asked`, or no longer lists. */
function settled({ id, dish, off }: Asked, now: readonly TakenOff[]): TakenOff | undefined {
  const lists = (list: readonly TakenOff[], recordId: string | undefined) =>
    list.find((each) => each.recordId === recordId);
  const back = lists(off, id);
  if (back) return lists(now, id) ? undefined : back;
  const lineIds = dish && (dish.lineIds ?? [dish.lineId]);
  return now.find(
    (each) =>
      !lists(off, each.recordId) &&
      (each.kind === "dish" ? each.lineIds.some((line) => lineIds?.includes(line)) : id),
  );
}

/** "Total €40.00. €20.00 overpaid" */
function totalsText({ total, outstanding, overpaid }: FollowedBill): string {
  const part = (key: "table.bill_overpaid" | "table.bill_to_pay", amount: string | undefined) =>
    Number(amount) > 0 ? [fill(t(key), { amount: money(amount!) })] : [];
  return [
    `${t("bill_pay.total")} ${money(total)}`,
    ...part("table.bill_overpaid", overpaid),
    ...part("table.bill_to_pay", outstanding),
  ].join(". ");
}
