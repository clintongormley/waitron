import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { decimal, formatMoney } from "@waitron/shared";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import type { CurrentOrderRow, TabLine } from "../api/kitchen-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { billGross } from "../state/adjust-target.js";
import { overpaidOf } from "../state/bill-state.js";
import { firstReadFailed, type FirstReadView } from "../state/first-read.js";
import {
  apartInSetMenus,
  portionGroups,
  tabLineHeldDiscountIds,
  tabLinePortionKey,
} from "../state/portion-groups.js";
import type { OwnScreenBill } from "../state/reopened-bill-session.js";
import { isListed } from "../state/sent-panel.js";
import { toRow } from "../state/sent-sections.js";
import { billDiscountsViews, discountFoot } from "../widgets/bill-discount-row.js";
import { firstOrderRead, firstReadNotice } from "../widgets/first-read-notice.js";
import { optionNames } from "../widgets/option-snapshot.js";
import { renderOrderFoot, type OrderFoot } from "../widgets/order-foot.js";
import { orderRefusals } from "../widgets/refusal-box.js";
import { dishFacts, dishSheetAction, sentFactsLines } from "../widgets/sent-dish-sheet.js";
import { sentOrdersStyles } from "../widgets/sent-orders-styles.js";
import { sentRow, sentRowDiscounts } from "../widgets/sent-row.js";
import { coursePriceText } from "../widgets/set-menu-presentation.js";
import { billOrderTotals } from "./bill-money-notice.js";
import { dayOrTime } from "./find-bill-row.js";
import { billActionRow, orderBillSheet, orderBillSheetStyles } from "./order-bill-sheet.js";
import { orderBack, orderColumn, orderTopBar, placeColumnPanels } from "./order-column.js";
import { tableOrderStyleSheets } from "./table-order-screen-styles.js";

const nameParts = ({ place, paidAt }: OwnScreenBill, timeZone?: string) => [
  place.join(", "),
  ...(paidAt === null
    ? []
    : [dayOrTime(paidAt, timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)]),
];

/** "Table 12 · Yesterday": where the bill was, and when it was paid. */
export const reopenedBillName = (bill: OwnScreenBill, timeZone?: string): string =>
  nameParts(bill, timeZone).filter(Boolean).join(" · ");

/** A dish of the bill as the sent list draws one: `fired`, so it reads as an ordinary dish. */
function orderRow(dish: TabLine, extras: readonly TabLine[], billId: string): CurrentOrderRow {
  return {
    billStatus: "open",
    netAmount: billGross([dish, ...extras]),
    readyAt: null,
    requestedAt: null,
    firedAt: null,
    nutrition: dish.nutrition,
    lineId: dish.id,
    workingOrderId: billId,
    lineNo: dish.lineNo,
    courseId: dish.courseId,
    name: dish.name ?? "",
    quantity: dish.quantity,
    cancelledQuantity: dish.cancelledQuantity,
    unitPrecision: dish.unitPrecision ?? null,
    countsWholePortions: dish.countsWholePortions,
    unitName: dish.unitName,
    hardwareUnit: dish.hardwareUnit,
    servedQuantity: "0",
    servedAt: null,
    released: true,
    kitchen: null,
    note: dish.note,
    extras: extras.map((extra) => ({
      lineId: extra.id,
      name: extra.name ?? "",
      quantity: extra.quantity,
      netAmount: billGross([extra]),
      unitPriceGross: extra.unitPriceGross,
      priceQuantity: extra.priceQuantity ?? "1",
      unitName: extra.unitName,
      hardwareUnit: extra.hardwareUnit,
      cancelledQuantity: extra.cancelledQuantity,
    })),
  };
}

/** The reopened bill of a finished table: its dishes, its money and the way to close it. */
@customElement("till-reopened-bill-screen")
export class TillReopenedBillScreen extends LitElement {
  static override styles = [
    ...tableOrderStyleSheets,
    sentOrdersStyles,
    orderBillSheetStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        block-size: 100%;
        min-block-size: 100%;
        overflow: auto;
        background: var(--wt-color-bg);
        --bill-column: 460px;
      }
      .screen {
        padding-block-start: var(--wt-space-4);
      }
      .layout {
        display: block;
      }
      .dishes {
        --sent-row-bleed: var(--order-pane-inset);
        margin-block-start: calc(-1 * var(--wt-space-4));
      }
      fieldset {
        display: contents;
      }
      .sent-row-open:disabled {
        opacity: 1;
        cursor: default;
      }
      .foot-bar [data-foot="refund"] {
        flex: 1 1 auto;
      }
      .served-mark {
        color: var(--wt-color-text-muted);
      }
      wt-top-bar > .order-table-title:has(> [data-title-reopened]) {
        display: grid;
        justify-items: center;
        gap: 0;
      }
      .order-table-title:focus {
        outline: none;
      }
      .order-table-title > span:not(.visually-hidden) {
        max-inline-size: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .order-table-title [data-title-reopened] {
        font-size: var(--wt-font-size-sm);
      }
      @media not all and (max-width: 40rem) {
        .draft-pane {
          inline-size: var(--bill-column);
          margin-inline: auto;
          --order-pane-inset: 0px;
        }
        .dishes {
          --sent-row-bleed: 0px;
        }
        .foot-bar {
          --wt-foot-padding-inline: calc((100% - var(--bill-column)) / 2);
        }
      }
    `,
  ];

  @property({ attribute: false }) billId = "";
  @property({ attribute: false }) bill?: OwnScreenBill;
  @property({ attribute: false }) stage: FirstReadView = "quiet";
  @property({ attribute: false }) timeZone?: string;
  @property({ attribute: false }) closes?: OrderFoot["closes"];
  /** A payment or a refund has no answer yet: the bill cannot be changed or closed. */
  @property({ type: Boolean }) moneyMoves = false;
  @property({ attribute: false }) retry!: () => unknown;
  @property({ attribute: false }) back!: () => void;
  @property({ attribute: false }) viewPayments!: () => void;
  /** Opens the discount of a dish, or of the bill for null; without it neither is offered. */
  @property({ attribute: false }) discount?: (lineId: string | null) => void;
  /** Opens the refund of what is overpaid; without it the foot offers none. */
  @property({ attribute: false }) refund?: (excess: string) => void;
  @state() private opened: string | null = null;

  readonly #refusals = orderRefusals(this);
  readonly #discounts = billDiscountsViews();
  #focused?: string;

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (!this.bill || this.#focused === this.billId) return;
    this.#focused = this.billId;
    this.renderRoot.querySelector<HTMLElement>(".order-table-title")?.focus();
  }

  #dishes(bill: OwnScreenBill, change: ((lineId: string) => void) | undefined) {
    const { lines } = bill.tab;
    const { discounts, setMenus } = bill.bill;
    const extrasOf = (dish: TabLine) => lines.filter((line) => line.parentLineNo === dish.lineNo);
    const inMenu = new Set(setMenus?.dishes.map(({ lineId }) => lineId));
    const dishes = lines.filter(
      (line) =>
        line.parentLineNo == null &&
        isListed(line, billGross([line, ...extrasOf(line)]), new Set(inMenu)),
    );
    const key = apartInSetMenus(setMenus, (dish) =>
      tabLinePortionKey(dish, lines, tabLineHeldDiscountIds(dish, lines, discounts)),
    );
    const view = { ...this.#discounts(discounts, lines, null), readOnly: true };
    const rows = portionGroups(dishes, key, (dish) => dish.lineNo).map((portions) => {
      const row = toRow(
        portions.map((dish) => {
          const stored = orderRow(dish, extrasOf(dish), this.billId);
          return { row: stored, kind: "fired", quantity: dish.quantity, amount: stored.netAmount };
        }),
      );
      const covered = inMenu.has(portions[0]!.id);
      const price = covered
        ? coursePriceText({ amount: decimal(row.amount), covered })
        : formatMoney(row.amount, currentLocale());
      const opened = change !== undefined && this.opened === row.id;
      return sentRow({
        row,
        heading: "fired",
        now: 0,
        heldNow: 0,
        price,
        inMenu: covered && Number(row.amount) === 0,
        options: optionNames(portions[0]!.optionSnapshots),
        notPrinted: false,
        marks: html``,
        press() {},
        open() {},
        opened: false,
        sheetVisible: opened,
        under: sentRowDiscounts(view, row),
        end: change
          ? html`<wt-icon class="served-mark" name="chevron-right" aria-hidden="true"></wt-icon>`
          : nothing,
        sheet: (opener) => {
          const name = row.lead.row.name;
          return html`<wt-row-actions
            data-sent-dish-sheet
            data-sent-more
            panel
            bottom-sheet
            bottom-only
            focus-sheet
            label=${name}
            sheet-label=${name}
            @wt-row-actions-toggle=${({ detail }: CustomEvent<{ open: boolean }>) => {
              if (detail.open) this.opened = row.id;
              else if (this.opened === row.id) this.opened = null;
            }}
            >${opener}${
              change
                ? html`${dishFacts({ row: row.lead.row, ...sentFactsLines(row.lead.row, lines), quantity: row.quantity, price }, { subtitle: price, control: nothing })}
                    <button
                      type="button"
                      data-row-choice
                      data-sent-action
                      data-sent-line-comp
                      @click=${() => change(row.lead.row.lineId)}
                    >
                      ${dishSheetAction("menu-discount", t("comp.title"), true)}
                    </button>`
                : nothing
            }</wt-row-actions
          >`;
        },
      });
    });
    const drawn = new Set(
      dishes.flatMap((dish) => [dish, ...extrasOf(dish)]).map((line) => line.id),
    );
    return html`<fieldset ?disabled=${!change}>
        <ul class="dishes">
          ${rows}
        </ul>
      </fieldset>
      ${discountFoot(view, [], drawn)}`;
  }

  #title(bill: OwnScreenBill): TemplateResult {
    const reopened = t("table.bill_reopened");
    const said = [...nameParts(bill, this.timeZone).filter(Boolean), reopened].join(", ");
    return html`<span slot="title" class="order-table-title" tabindex="-1"
      ><span class="visually-hidden">${said}</span
      ><span aria-hidden="true" data-title-name>${reopenedBillName(bill, this.timeZone)}</span
      ><span aria-hidden="true" data-title-reopened>${reopened}</span></span
    >`;
  }

  #foot(bill: OwnScreenBill): TemplateResult | undefined {
    const { closes, refund } = this;
    const nobody: OrderFoot = {
      payAmount: null,
      sendCount: null,
      onSend() {},
      message: this.#refusals.lines,
    };
    if (this.moneyMoves) return undefined;
    if (closes) return renderOrderFoot({ ...nobody, closes });
    const excess = overpaidOf(bill.balance);
    if (excess === null || !refund) return undefined;
    return renderOrderFoot({
      ...nobody,
      extraAction: html`<wt-button
        data-foot="refund"
        variant="primary"
        @click=${() => refund(excess)}
        >${t("table.give_back").replace("{amount}", formatMoney(excess, currentLocale()))}</wt-button
      >`,
    });
  }

  protected override render(): TemplateResult {
    const { bill } = this;
    const discount = this.moneyMoves ? undefined : this.discount;
    const foot = bill && this.#foot(bill);
    return orderColumn({
      wide: false,
      menuOpen: false,
      label: bill ? reopenedBillName(bill, this.timeZone) : nothing,
      orderId: this.billId,
      top: orderTopBar({
        inert: false,
        back: orderBack(t("floor.bills"), false, () => this.back()),
        title: bill ? this.#title(bill) : html``,
        actions:
          bill && discount
            ? orderBillSheet({
                heading: reopenedBillName(bill, this.timeZone),
                items: [
                  billActionRow("table.discount_bill", () => discount(null), { hook: "discount" }),
                ],
                place: () => placeColumnPanels(this.renderRoot, false),
              })
            : nothing,
      }),
      rows: bill
        ? html`${this.#dishes(bill, discount)}
          ${billOrderTotals({
            balance: bill.balance,
            takesPayment: false,
            busy: false,
            settledElsewhere: true,
            onGiveBack: () => this.viewPayments(),
            onKeepAsTip() {},
          })}`
        : firstReadFailed(this.stage)
          ? firstReadNotice(this.stage, this.retry, true)
          : firstOrderRead(this.stage),
      docked: foot !== undefined,
      foot: foot ?? html``,
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-reopened-bill-screen": TillReopenedBillScreen;
  }
}
