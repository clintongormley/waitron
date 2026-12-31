import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-course-heading.js";
import { decimal, negateDecimal, type PendingDiscountView } from "@waitron/shared";
import type { TakenOff, TakenOffDiscount } from "../api/take-offs-api.js";
import type { QuotedDiscount } from "../api/drafts-api.js";
import { fill, t } from "../i18n/t.js";
import { discountNames, discountValueText, money } from "../state/discount-check-words.js";
import { lineDiscountShare } from "../state/discounted-whole.js";
import { removeX, removeXStyles } from "./remove-x.js";

export interface RemoveDiscountDetail {
  discountId: string;
  counter: boolean;
}

/** The × of what came off a reopened bill. */
export interface PutBackDetail {
  recordId: string;
}

/** A bill's pending discounts as one surface draws them. */
export interface BillDiscountsView {
  discounts: readonly PendingDiscountView[];
  /** A saved line's staff name by its id; undefined for a line the surface does not hold. */
  nameOf: (lineId: string) => string | undefined;
  /** The discount whose Remove is out, if any. */
  removing: string | null;
  busy?: boolean;
  counter: boolean;
  readOnly?: boolean;
  /** The discounts drawn with ×, by id; absent, all of them. */
  removable?: readonly string[];
  /** The box has not said what the bill comes to with the dishes shown. */
  unpriced?: boolean;
  /** What came off the bill since it was reopened: its discounts are drawn after those held. */
  takenOff?: readonly TakenOff[];
  /** Money moves, so nothing of `takenOff` is put back. */
  moneyMoves?: boolean;
}

export const NO_DISCOUNTS: readonly PendingDiscountView[] = Object.freeze([]);

/** {@link BillDiscountsView} naming lines by their stored staff names. Given `quoted`, the quote
 * whose total the surface shows, each discount it names shows the quote's figures; null makes it
 * `unpriced`. The view is kept while its inputs are, so a widget is not drawn again for nothing. */
export function billDiscountsViews(): (
  bill: Partial<Pick<BillDiscountsView, "discounts" | "takenOff">> | undefined,
  lines: readonly { id: string; name?: string }[] | undefined,
  removing: string | null,
  quoted?: readonly QuotedDiscount[] | null,
  moneyMoves?: boolean,
  counter?: boolean,
) => BillDiscountsView {
  let last: { inputs: unknown[]; view: BillDiscountsView } | undefined;
  return (bill, lines, removing, quoted, moneyMoves = false, counter = false) => {
    const { discounts = NO_DISCOUNTS, takenOff } = bill ?? {};
    const inputs = [discounts, takenOff, lines, removing, quoted, moneyMoves, counter];
    if (last?.inputs.every((input, at) => input === inputs[at])) return last.view;
    const view = {
      discounts:
        quoted == null
          ? discounts
          : discounts.map((discount) => {
              const figures = quoted.find(({ id }) => id === discount.id);
              return figures === undefined
                ? discount
                : { ...discount, takes: figures.deduction, holds: figures.holds };
            }),
      nameOf: (lineId: string) => lines?.find((line) => line.id === lineId)?.name,
      removing,
      counter,
      unpriced: quoted === null,
      moneyMoves,
      ...(takenOff && { takenOff }),
    };
    last = { inputs, view };
    return view;
  };
}

const fixed = (
  { readOnly, removable, moneyMoves }: BillDiscountsView,
  { id }: PendingDiscountView,
  removed?: TakenOff,
) => readOnly === true || (removed ? moneyMoves === true : removable?.includes(id) === false);

/** The discounts held, then those taken off. */
const drawnDiscounts = ({
  discounts,
  takenOff = [],
}: BillDiscountsView): { discount: PendingDiscountView; removed?: TakenOffDiscount }[] => [
  ...discounts.map((discount) => ({ discount })),
  ...takenOff.flatMap((removed) =>
    removed.kind === "discount" ? { discount: removed.discount, removed } : [],
  ),
];

/** The word a discount's row shows, never its percentage or its amount: "Free" for a dish, extra or
 * set menu given with Free, "Discount" for any other. Free on the whole bill is held as 100% off, so
 * it reads "Discount". */
function discountWord(discount: PendingDiscountView, removed?: TakenOff): string {
  if (removed) return t("taken_off.discount");
  return t(discount.action === "comp" ? "comp.free" : "bill_discount.on_dish");
}

/** `value`, or that and " · <set menu>" or " · <dish>" for a discount not on the whole bill. */
function atFoot(
  value: string,
  discount: PendingDiscountView,
  nameOf: BillDiscountsView["nameOf"],
): string {
  if (discount.target.kind === "line") {
    const dish = nameOf(discount.target.lineId);
    return dish === undefined ? value : `${value} · ${dish}`;
  }
  if (discount.target.kind !== "set_menu") return value;
  const lineId = discount.target.lineId;
  const menu = (lineId === null ? undefined : nameOf(lineId)) ?? t("bill_discount.set_menu");
  return `${value} · ${menu}`;
}

/** The Discounts heading and a row for each discount not on one dish, in the order given, less
 * those on a set menu in `setMenus`, which the surface draws under that set menu. Given
 * `drawnLines`, the lines the surface draws discounts under, a discount on any other line is here
 * too. */
export function discountFoot(
  view: BillDiscountsView,
  setMenus: readonly string[] = [],
  drawnLines?: ReadonlySet<string>,
): TemplateResult | typeof nothing {
  const shown = drawnDiscounts(view).filter(
    ({ discount }) =>
      discount.target.kind === "bill" ||
      (discount.target.kind === "set_menu" &&
        (discount.target.lineId === null || !setMenus.includes(discount.target.lineId))) ||
      (discount.target.kind === "line" &&
        drawnLines !== undefined &&
        !drawnLines.has(discount.target.lineId)),
  );
  if (shown.length === 0) return nothing;
  return html`<div data-bill-discounts>
    <wt-course-heading level="3">${t("bill_discount.heading")}</wt-course-heading>
    ${repeat(
      shown,
      ({ discount }) => discount.id,
      ({ discount, removed }) =>
        html`<till-bill-discount-row
          .discount=${discount}
          .takenOff=${removed}
          .label=${atFoot(discountWord(discount, removed), discount, view.nameOf)}
          .footName=${atFoot(
            discount.origin === "bill_share" ? discountWord(discount) : discountValueText(discount),
            discount,
            view.nameOf,
          )}
          .removing=${view.removing}
          .busy=${view.busy === true}
          .counter=${view.counter}
          .readOnly=${fixed(view, discount, removed)}
          .unpriced=${view.unpriced === true}
        ></till-bill-discount-row>`,
    )}
  </div>`;
}

interface ExtraPick {
  productId?: string | null;
  listId?: string | null;
}

/** The stored lines a dish's row and each of its extras' rows stand for: an extra's row the same
 * pick on every dish the row stands for, and the dish's row the dishes and any extra line no
 * drawn row stands for (`unclaimed`, which the dish's row names), so no discount on one goes
 * undrawn. A row naming neither product nor list stands for no line. */
export function dishAndExtraLineIds(
  dishIds: readonly string[],
  extraLines: readonly (ExtraPick & { id: string })[],
  extraRows: readonly ExtraPick[],
): { dish: string[]; extras: string[][]; unclaimed: string[] } {
  const claimed = new Set<string>();
  const extras = extraRows.map((row) =>
    row.productId == null && row.listId == null
      ? []
      : extraLines
          .filter(
            (line) =>
              !claimed.has(line.id) &&
              line.productId === row.productId &&
              line.listId === row.listId,
          )
          .map((line) => {
            claimed.add(line.id);
            return line.id;
          }),
  );
  const unclaimed = extraLines.filter((line) => !claimed.has(line.id)).map((line) => line.id);
  return { dish: [...dishIds, ...unclaimed], extras, unclaimed };
}

/** The line discounts on the row holding the lines `lineIds`, each drawn as
 * {@link lineDiscountShare} shows it. One named by a line in `extrasInRow`, an extra the row shows
 * only as words, is labelled with that extra's name. */
export function discountsUnder(
  view: BillDiscountsView | null,
  lineIds: readonly string[],
  quiet: boolean,
  extrasInRow: readonly string[] = [],
): TemplateResult | typeof nothing {
  if (view === null) return nothing;
  const shown = drawnDiscounts(view).flatMap(({ discount: whole, removed }) => {
    if (whole.target.kind !== "line") return [];
    const share = lineDiscountShare(whole, lineIds);
    if (share === null) return [];
    const on = view.nameOf(whole.target.lineId) ?? view.nameOf(share.lineId) ?? "";
    return [{ ...share, removed, wholeTakes: whole.takes, on }];
  });
  if (shown.length === 0) return nothing;
  return html`${shown.map(({ discount, removed, lineId, wholeTakes, on }) => {
    const name = view.nameOf(lineId);
    const label = discountWord(discount, removed);
    return html`<till-bill-discount-row
      form="dish"
      .takenOff=${removed}
      ?quiet=${quiet}
      .discount=${discount}
      .label=${extrasInRow.includes(lineId) && name !== undefined ? `${label} · ${name}` : label}
      .dishName=${on}
      .wholeTakes=${wholeTakes}
      .removing=${view.removing}
      .busy=${view.busy === true}
      .counter=${view.counter}
      .readOnly=${fixed(view, discount, removed)}
      .unpriced=${view.unpriced === true}
    ></till-bill-discount-row>`;
  })}`;
}

/** The discounts on the set menu `lineId`, drawn under it. */
export function setMenuDiscountsUnder(
  view: BillDiscountsView | null,
  lineId: string,
  menuName: string,
): TemplateResult | typeof nothing {
  const shown =
    view === null
      ? []
      : drawnDiscounts(view).filter(
          ({ discount: { target } }) => target.kind === "set_menu" && target.lineId === lineId,
        );
  if (view === null || shown.length === 0) return nothing;
  return html`${shown.map(
    ({ discount, removed }) =>
      html`<till-bill-discount-row
        form="dish"
        data-set-menu-discount
        .takenOff=${removed}
        .discount=${discount}
        .label=${discountWord(discount, removed)}
        .dishName=${menuName}
        .removing=${view.removing}
        .busy=${view.busy === true}
        .counter=${view.counter}
        .readOnly=${fixed(view, discount, removed)}
        .unpriced=${view.unpriced === true}
      ></till-bill-discount-row>`,
  )}`;
}

@customElement("till-bill-discount-row")
export class TillBillDiscountRow extends LitElement {
  static override styles = [
    baseStyles,
    removeXStyles,
    css`
      /* The last column is the dishes' own, kept without a × too, so amounts end where the dishes'
         prices do. A surface whose prices end elsewhere sets --till-discount-end, and one with
         more columns places the cells itself. */
      :host {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto var(--till-discount-end, var(--wt-tap-min));
        align-items: center;
        min-height: calc(var(--wt-tap-min) + var(--wt-space-4));
        padding: var(--wt-space-2) 0 var(--wt-space-2) var(--wt-space-4);
        border-bottom: 1px solid var(--wt-color-border);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
      }
      /* Inside a sent row's grid it spans every column, positioned so it sits above the opened
         row's tap layer. */
      :host([form="dish"]) {
        position: relative;
        grid-column: 1 / -1;
        min-height: calc(var(--wt-tap-min) + var(--wt-space-2));
        --till-discount-start: max(0px, var(--till-discount-inset, calc(var(--wt-space-4) * 4)));
        padding-inline-start: var(--till-discount-start);
        border-bottom: 0;
        background: transparent;
      }
      :host([marked]) {
        border-inline-start: calc(var(--wt-space-2) - 2px) solid var(--wt-color-warning);
        padding-inline-start: var(--wt-space-4);
        background: var(--wt-color-tab-warning-tint);
      }
      :host([form="dish"][marked]) {
        --till-discount-start: max(
          var(--wt-space-2) - 2px,
          var(--till-discount-inset, calc(var(--wt-space-4) * 4))
        );
        padding-inline-start: calc(var(--till-discount-start) - var(--wt-space-2) + 2px);
      }
      .label {
        grid-column: 1 / var(--till-discount-amount-column, 2);
        min-width: 0;
        display: flex;
        flex-direction: column;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-medium);
        overflow-wrap: anywhere;
      }
      :host([form="dish"]) .label {
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-normal);
      }
      .mark {
        color: var(--wt-color-warning);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      .amount {
        grid-column: var(--till-discount-amount-column, 2);
        justify-self: end;
        margin-inline-start: var(--wt-space-3);
        font-size: var(--wt-font-size-md);
        font-variant-numeric: tabular-nums;
      }
      .amount[data-none],
      :host(:is([quiet], [taken-off])) :is(.label, .amount) {
        color: var(--wt-color-text-muted);
      }
      :host([taken-off="discount"]) .amount {
        text-decoration: line-through;
      }
      .remove {
        grid-column: var(--till-discount-x-column, 3);
      }
    `,
  ];

  /** None for a dish taken off. */
  @property({ attribute: false }) discount!: PendingDiscountView;
  @property() label = "";
  /** At the foot: what Remove's name says, the discount by its value, or only "Discount" for a share
   * of an old bill's discount. */
  @property() footName = "";
  @property({ reflect: true }) form: "foot" | "dish" = "foot";
  /** Under a sent dish, whose words are muted. */
  @property({ type: Boolean, reflect: true }) quiet = false;
  /** On a dish: the name of the line or set menu the discount is on, even where this row shows only
   * part of it. */
  @property() dishName = "";
  /** What the whole discount takes off, where the row shows only its share of it: Remove takes
   * the whole off, so its names say this. */
  @property({ attribute: false }) wholeTakes: string | null = null;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) removing: string | null = null;
  @property({ type: Boolean }) counter = false;
  @property({ type: Boolean }) readOnly = false;
  @property({ type: Boolean }) unpriced = false;
  /** What this row says came off a reopened bill: its × puts it back. */
  @property({ attribute: false }) takenOff?: TakenOff | undefined;

  protected override willUpdate(): void {
    const { takenOff } = this;
    if (takenOff) this.setAttribute("taken-off", takenOff.kind);
    else this.removeAttribute("taken-off");
    this.toggleAttribute("marked", !takenOff && this.discount.holds !== "yes");
  }

  #name(): string {
    if (this.takenOff?.kind === "dish") return this.dishName;
    if (this.form !== "dish") return this.footName;
    const kind = this.discount.target.kind === "set_menu" ? "set_menu" : "dish";
    const { what } = discountNames(
      { ...this.discount, discountId: this.discount.id, on: { kind, targetName: this.dishName } },
      this.wholeTakes ?? this.discount.takes,
    );
    return what;
  }

  #remove(): void {
    if (this.busy || this.removing !== null) return;
    const { takenOff } = this;
    if (takenOff) {
      const detail: PutBackDetail = { recordId: takenOff.recordId };
      this.dispatchEvent(new CustomEvent("put-back", { detail, bubbles: true, composed: true }));
      return;
    }
    const detail: RemoveDiscountDetail = {
      discountId: this.discount.id,
      counter: this.counter,
    };
    this.dispatchEvent(
      new CustomEvent("remove-discount", { detail, bubbles: true, composed: true }),
    );
  }

  override render() {
    const { takenOff } = this;
    const { id, holds, takes } = takenOff
      ? { id: takenOff.recordId, holds: "yes", takes: takenOff.amount }
      : this.discount;
    const out = this.unpriced && ((this.discount?.percentBp ?? null) !== null || holds !== "yes");
    const none = holds === "set_menu_gone";
    const mark =
      holds === "yes"
        ? undefined
        : t(
            none
              ? "bill_discount.no_longer_applies"
              : this.form === "dish"
                ? "bill_discount.more_than_dish"
                : "bill_discount.more_than_bill",
          );
    const off = out ? nothing : money(none ? "0.00" : negateDecimal(decimal(takes)));
    return html`<span class="label"
        ><span data-discount-label>${this.label}</span
        >${mark === undefined ? nothing : html`<span class="mark" data-discount-mark>${mark}</span>`}</span
      >
      <span class="amount" data-discount-amount ?data-none=${none}>${off}</span>
      ${
        this.readOnly || takenOff?.canPutBack === false
          ? nothing
          : removeX(
              fill(t(takenOff ? "taken_off.put_back" : "bill_discount.remove_named"), {
                name: this.#name(),
              }),
              () => this.#remove(),
              {
                [takenOff ? "putBack" : "discount"]: id,
                loading: this.removing === id,
                disabled: this.busy || this.removing !== null,
              },
            )
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-bill-discount-row": TillBillDiscountRow;
  }
}
