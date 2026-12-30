import { html, type ReactiveController, type ReactiveControllerHost } from "lit";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import type { PartyBill } from "../api/floor-api.js";
import type { TakenOff } from "../api/take-offs-api.js";
import { fill, t } from "../i18n/t.js";
import { money } from "../state/discount-check-words.js";
import type { TillBillDiscountRow } from "../widgets/bill-discount-row.js";

type FollowedBill = Pick<
  PartyBill,
  "workingOrderId" | "total" | "outstanding" | "overpaid" | "takenOff"
>;

interface Followed {
  bill: FollowedBill | undefined;
  /** The discount being removed or the entry being put back, if any. */
  removing: string | null;
  /** What holds the bill's dish and discount rows. */
  roots: readonly (ParentNode | null | undefined)[];
  /** Where the focus goes when what it should go to cannot take it. */
  otherwise?: () => void;
}

type Target = { off: string } | { back: TakenOff };

/** After this till takes something off a reopened bill, moves the focus to its ×, and after ×, to
 * the dish it went back on; and says the bill's new totals. What another till does moves nothing. */
export class TakenOffFollow implements ReactiveController {
  #billId?: string;
  #before: readonly TakenOff[] = [];
  #taking: readonly string[] = [];
  #removing: string | null = null;
  #target: Target | undefined;
  #said = "";

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly read: () => Followed,
  ) {
    host.addController(this);
  }

  /** The person is asked about taking these dish lines off. */
  taking(lineIds: readonly string[]): void {
    this.#taking = lineIds;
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
      this.#before = bill?.takenOff ?? [];
      this.#taking = [];
      this.#removing = removing;
      this.#target = undefined;
      this.#say("");
      return;
    }
    if (bill === undefined) return;
    this.#removing = removing ?? this.#removing;
    const target = this.#changed(bill.takenOff ?? []);
    if (removing === null) this.#removing = null;
    if (target) {
      this.#target = target;
      this.#say(totalsText(bill));
    }
    // A sheet still open keeps the focus until it closes.
    if (this.#target && this.#free()) void this.#move(this.#target);
  }

  #free(): boolean {
    const at = deepActiveElement();
    if (!at || at.contains(this.host)) return true;
    if (!composedContains(this.host, at)) return false;
    let node: Node | null = at;
    while (node && node !== this.host) {
      if (node instanceof Element && node.matches(":popover-open")) return false;
      node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
    }
    return true;
  }

  #changed(now: readonly TakenOff[]): Target | undefined {
    const before = this.#before;
    this.#before = now;
    const has = (list: readonly TakenOff[], id: string) =>
      list.some(({ recordId }) => recordId === id);
    const back = before.find(({ recordId }) => recordId === this.#removing);
    if (back) return has(now, back.recordId) ? undefined : { back };
    const gained = now.filter(({ recordId }) => !has(before, recordId));
    const off = gained.find((each) =>
      each.kind === "dish"
        ? each.lineIds.some((id) => this.#taking.includes(id))
        : this.#removing !== null,
    );
    if (!off) return undefined;
    this.#taking = [];
    return { off: off.recordId };
  }

  #say(words: string): void {
    if (words === this.#said) return;
    this.#said = words;
    this.host.requestUpdate();
  }

  async #move(target: Target): Promise<void> {
    await this.host.updateComplete;
    const { roots, otherwise } = this.read();
    for (const root of roots)
      await (root as Partial<ShadowRoot & { host: { updateComplete?: Promise<unknown> } }>)?.host
        ?.updateComplete;
    if (this.#target !== target || !this.host.isConnected) return;
    const find = <T extends HTMLElement>(selector: string) =>
      roots.flatMap((root) => [...(root?.querySelectorAll<T>(selector) ?? [])]);
    const rows = find<TillBillDiscountRow>("till-bill-discount-row");
    await Promise.all(rows.map((row) => row.updateComplete));
    this.#target = undefined;
    if (!this.#focus(target, rows, find)) otherwise?.();
  }

  #focus(
    target: Target,
    rows: readonly TillBillDiscountRow[],
    find: (selector: string) => HTMLElement[],
  ): boolean {
    if ("off" in target)
      return rows.find((row) => row.takenOff?.recordId === target.off)?.focusRemove() ?? false;
    const { back } = target;
    if (back.kind === "discount" && back.discount.target.kind !== "line")
      return (
        rows
          .filter((row) => !row.takenOff && row.form === "foot")
          .at(-1)
          ?.focusRemove() ?? false
      );
    const lineId =
      back.kind === "dish" ? back.lineIds[0]! : (back.discount.target as { lineId: string }).lineId;
    const [dish] = find(`[data-sent-lines~="${CSS.escape(lineId)}"] [data-sent-row]:enabled`);
    dish?.focus();
    return dish !== undefined;
  }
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
