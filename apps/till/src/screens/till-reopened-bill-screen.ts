import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { decimal, formatMoney } from "@waitron/shared";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import type { CurrentOrderRow, TabLine } from "../api/kitchen-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { payOfferedAmount } from "../state/bill-state.js";
import { billGross } from "../state/adjust-target.js";
import { discountTarget, heldLinesFree } from "../state/discounted-whole.js";
import { firstReadFailed, type FirstReadView } from "../state/first-read.js";
import {
  apartInSetMenus,
  portionGroups,
  tabLineHeldDiscountIds,
  tabLinePortionKey,
} from "../state/portion-groups.js";
import { watchReaderChoice } from "../state/pending-card-watch.js";
import type { OwnScreenBill } from "../state/reopened-bill-session.js";
import { sentPanel, type SentSlice } from "../state/sent-panel.js";
import { toRow } from "../state/sent-sections.js";
import "../widgets/close-bill-dialog.js";
import type { CloseBillStep } from "../widgets/close-bill-dialog.js";
import { billDiscountsViews, discountFoot } from "../widgets/bill-discount-row.js";
import { firstOrderRead, firstReadNotice } from "../widgets/first-read-notice.js";
import { optionNames } from "../widgets/option-snapshot.js";
import { renderOrderFoot, type OrderFoot, type ReopenedFoot } from "../widgets/order-foot.js";
import { orderRefusals } from "../widgets/refusal-box.js";
import { sentDishSheet, sentFactsLines, type SentSheetChoice } from "../widgets/sent-dish-sheet.js";
import { sentOrdersStyles } from "../widgets/sent-orders-styles.js";
import { sentRow, sentRowDiscounts } from "../widgets/sent-row.js";
import { takenOffDishes, takenOffRow } from "../widgets/taken-off-rows.js";
import { coursePriceText } from "../widgets/set-menu-presentation.js";
import { billOrderTotals, type RefundChecks } from "./bill-money-notice.js";
import { dayOrTime } from "./find-bill-row.js";
import { billActionRow, orderBillSheet, orderBillSheetStyles } from "./order-bill-sheet.js";
import { orderBack, orderColumn, orderTopBar, placeColumnPanels } from "./order-column.js";
import type { CancelItemDetail } from "./item-cancellation.js";
import { TakenOffFollow } from "./taken-off-follow.js";
import type { AdjustDetail } from "./till-table-order-screen.js";
import { tableOrderStyleSheets } from "./table-order-screen-styles.js";

export const reopenedBillPlace = ({ bill, place }: OwnScreenBill) =>
  bill.partyId === null ? `${t("table.view_order")} ${bill.orderNumber}` : place.join(", ");

/** When the bill was paid, or its first dish sent where it never was. */
const nameParts = (row: OwnScreenBill, timeZone?: string) => {
  const at = row.paidAt ?? row.dishes.find(({ sentAt }) => sentAt)?.sentAt;
  return [reopenedBillPlace(row), ...(at ? [dayOrTime(at, timeZone)] : [])];
};

/** "Table 12 · Yesterday": where the bill was, and its day. */
export const reopenedBillName = (bill: OwnScreenBill, timeZone?: string): string =>
  nameParts(bill, timeZone).filter(Boolean).join(" · ");

/** `dish` as an ordinary one: neither who took it and when, nor how far it got, nor its allergens. */
const ordinary = (dish: CurrentOrderRow): CurrentOrderRow => ({
  ...dish,
  takenBy: undefined,
  online: undefined,
  sentAt: undefined,
  nutrition: undefined,
  requestedAt: null,
  readyAt: null,
  servedQuantity: "0",
  released: true,
});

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
      .sent-row-open:disabled {
        opacity: 1;
        cursor: default;
      }
      .foot-bar [data-foot="pay"] {
        flex: 1 1 auto;
      }
      wt-top-bar[inert] [data-table-menu],
      .dishes[inert] .served-mark {
        opacity: var(--wt-opacity-disabled);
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
      .order-table-title [data-title-name] {
        display: flex;
        white-space: pre;
      }
      [data-title-name] > :first-child {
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
  @property({ type: Boolean }) changedElsewhere = false;
  @property({ attribute: false }) bill?: OwnScreenBill;
  @property({ attribute: false }) stage: FirstReadView = "quiet";
  @property({ attribute: false }) timeZone?: string;
  @property({ attribute: false }) close?: ReopenedFoot;
  @property({ attribute: false }) closeStep: CloseBillStep | null = null;
  @property({ attribute: false }) pageInset = 0;
  /** A payment or a refund has no answer yet: the bill cannot be changed or closed. */
  @property({ type: Boolean }) moneyMoves = false;
  @property({ attribute: false }) retry!: () => unknown;
  /** Reads the bill again without anybody asking. */
  @property({ attribute: false }) reread?: () => Promise<void>;
  @property({ attribute: false }) back!: () => void;
  @property({ attribute: false }) changeCustomer?: () => void;
  @property({ type: Boolean }) customerBusy = false;
  @property({ attribute: false }) pay?: () => Promise<void>;
  @property({ type: Boolean }) keeping = false;
  @state() private loadingPay = false;
  @property({ attribute: false }) viewPayments!: () => void;
  /** Opens the discount of a dish or of the bill; without it neither is offered. */
  @property({ attribute: false }) discount?: (on: AdjustDetail) => void;
  /** Asks why a dish comes off the bill; without it none can. */
  @property({ attribute: false }) takeOff?: (on: CancelItemDetail) => void;
  @property({ type: Boolean }) dishChangesDisabled = false;
  /** The discount being removed, or what is being put back. */
  @property({ attribute: false }) removing: string | null = null;
  @property({ attribute: false }) keep?: (excess: string) => void;
  @property({ attribute: false }) refundChecks?: RefundChecks;
  @property({ attribute: false }) refund?: (excess: string) => void;
  @state() private opened: string | null = null;

  readonly #refusals = orderRefusals(this);
  readonly #discounts = billDiscountsViews();
  readonly #follow = new TakenOffFollow(this, () => ({
    bill: this.bill?.bill,
    removing: this.removing,
    roots: [this.renderRoot],
  }));
  #focused?: string;

  constructor() {
    super();
    watchReaderChoice(
      this,
      () => this.bill?.balance,
      () => this.reread?.(),
    );
  }

  get busy(): boolean {
    return this.keeping || this.loadingPay;
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    // What held the focus, a dish's sheet or its Discount, can go without giving it back.
    const lost =
      this.opened === null &&
      this.removing === null &&
      document.activeElement === document.body &&
      !this.#follow.moving;
    if (!this.bill || (this.#focused === this.billId && !lost)) return;
    this.#focused = this.billId;
    this.renderRoot
      .querySelector<HTMLElement>(".order-table-title")
      ?.focus({ preventScroll: true });
  }

  #dishes(bill: OwnScreenBill, change: this["discount"], takeOff: this["takeOff"]) {
    const lines = bill.tab.lines.map((line) => ({ ...line, nutrition: undefined }));
    const { discounts, setMenus } = bill.bill;
    const inMenu = new Set(setMenus?.dishes.map(({ lineId }) => lineId));
    const key = apartInSetMenus(setMenus, (dish) =>
      tabLinePortionKey(dish, lines, tabLineHeldDiscountIds(dish, lines, discounts)),
    );
    const lineOf = ({ row }: SentSlice) => lines.find((line) => line.id === row.lineId);
    const unserved = new Set(
      sentPanel({ groups: [], ungrouped: bill.dishes }, this.billId, inMenu).fired.map(
        ({ row }) => row.lineId,
      ),
    );
    const current = { groups: [], ungrouped: bill.dishes.map(ordinary) };
    const panel = sentPanel(current, this.billId, inMenu);
    const slices = [...panel.served, ...panel.fired].sort((a, b) => a.row.lineNo - b.row.lineNo);
    const portionKey = (slice: SentSlice) => {
      const line = lineOf(slice);
      return (line && key(line)) ?? slice.row.lineId;
    };
    const view = {
      ...this.#discounts(bill.bill, lines, this.removing, undefined, this.moneyMoves),
      busy: this.busy,
      removable: change ? bill.removable : [],
      readOnly: this.dishChangesDisabled,
    };
    const named = ({ name = "" }: TabLine) => name;
    const rows = portionGroups(slices, portionKey, ({ row }) => row.lineNo).map((portions) => {
      const { lineNo } = portions[0]!.row;
      // A dish taken off and still charged reads as an ordinary one too.
      const row = toRow(portions.map((slice) => ({ ...slice, kind: "fired" })));
      const dish = row.lead.row;
      const covered = inMenu.has(dish.lineId);
      const price = covered
        ? coursePriceText({ amount: decimal(row.amount), covered })
        : formatMoney(row.amount, currentLocale());
      const on = portions.flatMap((slice) => lineOf(slice) ?? []);
      const target = discountTarget(on, lines, dish.name, named, named, discounts ?? []);
      const free = Number(target.total) <= 0 || heldLinesFree(on, lines, discounts ?? []);
      const give = free ? undefined : change;
      const ids = on.map(({ id }) => id).filter((id) => unserved.has(id));
      const take =
        ids.length > 0 &&
        takeOff &&
        (() => {
          const asked: CancelItemDetail = {
            lineId: ids[0]!,
            ...(ids.length > 1 && { lineIds: ids }),
            offBill: true,
          };
          this.#follow.taking(asked);
          takeOff(asked);
        });
      const choices: SentSheetChoice[] = [
        ...(give ? [{ action: "comp" as const, act: () => give({ kind: "comp", target }) }] : []),
        ...(take
          ? [{ action: "void" as const, words: "cancel.off_bill" as const, act: take }]
          : []),
      ];
      const opens = choices.length > 0;
      const drawn = sentRow({
        row,
        heading: "fired",
        now: 0,
        heldNow: 0,
        price,
        inMenu: covered && Number(row.amount) === 0,
        options: optionNames(lineOf(row.lead)?.optionSnapshots),
        notPrinted: false,
        marks: html``,
        press() {},
        open() {},
        opened: false,
        sheetVisible: opens && this.opened === row.id,
        under: sentRowDiscounts(view, row),
        disabled: !opens,
        end: opens
          ? html`<wt-icon class="served-mark" name="chevron-right" aria-hidden="true"></wt-icon>`
          : nothing,
        sheet: (opener) =>
          opens
            ? html`<wt-row-actions
                data-sent-dish-sheet
                data-sent-more
                panel
                bottom-sheet
                bottom-only
                focus-sheet
                label=${dish.name}
                sheet-label=${dish.name}
                @wt-row-actions-toggle=${({ detail }: CustomEvent<{ open: boolean }>) => {
                  if (detail.open) this.opened = row.id;
                  else if (this.opened === row.id) this.opened = null;
                }}
                >${opener}${sentDishSheet({
                  row: dish,
                  ...sentFactsLines(dish, lines),
                  group: undefined,
                  station: undefined,
                  quantity: row.quantity,
                  price,
                  state: nothing,
                  served: undefined,
                  allergy: undefined,
                  disabled: false,
                  choices,
                })}</wt-row-actions
              >`
            : opener,
      });
      return { lineNo, drawn };
    });
    const off = takenOffDishes(view);
    for (const entry of off) {
      const line = lines.find(({ id }) => id === entry.lineIds[0]);
      rows.push({ lineNo: entry.lineNo, drawn: takenOffRow(entry, view, line) });
    }
    rows.sort((a, b) => a.lineNo - b.lineNo);
    const drawn = new Set([
      ...slices.flatMap(({ row }) => [row, ...row.extras]).map(({ lineId }) => lineId),
      ...off.flatMap(({ lineIds }) => lineIds),
    ]);
    return html`<ul class="dishes" ?inert=${this.busy}>
        ${rows.map((row) => row.drawn)}
      </ul>
      ${discountFoot(view, [], drawn)}`;
  }

  #discountBill(bill: OwnScreenBill): void {
    const name = reopenedBillName(bill, this.timeZone);
    const total = billGross(bill.tab.lines);
    const target = { lineId: null, name, quantity: null, total, unitTotal: null };
    this.discount!({ kind: "discount", target });
  }

  #title(bill: OwnScreenBill): TemplateResult {
    const reopened = t("table.bill_reopened");
    const [place, day] = nameParts(bill, this.timeZone);
    const said = [place, day, reopened].filter(Boolean).join(", ");
    return html`<span slot="title" class="order-table-title" tabindex="-1"
      ><span class="visually-hidden">${said}</span
      ><span aria-hidden="true" data-title-name
        ><span>${place}</span>${day ? html`<span>${place && " · "}${day}</span>` : nothing}</span
      ><span aria-hidden="true" data-title-reopened>${reopened}</span></span
    >`;
  }

  #foot(bill: OwnScreenBill): TemplateResult | undefined {
    const { close } = this;
    const nobody: OrderFoot = {
      payAmount: null,
      sendCount: null,
      onSend() {},
      message: this.#refusals.lines,
    };
    if (close && !this.moneyMoves)
      return renderOrderFoot({ ...nobody, reopened: close, busy: this.keeping });
    const payAmount = payOfferedAmount(bill.balance);
    if (this.pay && payAmount !== null)
      return renderOrderFoot({
        ...nobody,
        payAmount,
        payAmountPending: Number(bill.balance.outstanding) <= 0,
        payPrimary: true,
        payLoading: this.loadingPay,
        onPay: async () => {
          if (this.loadingPay) return;
          this.loadingPay = true;
          try {
            await this.pay!();
          } finally {
            this.loadingPay = false;
          }
        },
      });
    return undefined;
  }

  protected override render(): TemplateResult {
    const { bill } = this;
    const [discount, takeOff] = this.moneyMoves ? [] : [this.discount, this.takeOff];
    const foot = bill && this.#foot(bill);
    return orderColumn({
      wide: false,
      menuOpen: false,
      label: bill ? reopenedBillName(bill, this.timeZone) : nothing,
      orderId: this.billId,
      top: orderTopBar({
        inert: this.busy,
        back: orderBack(t("floor.bills"), this.busy, () => this.back()),
        title: bill ? this.#title(bill) : html``,
        actions:
          bill && discount
            ? orderBillSheet({
                heading: reopenedBillName(bill, this.timeZone),
                items: [
                  this.changeCustomer
                    ? billActionRow("invoice.full", this.changeCustomer, {
                        hook: "invoice",
                        disabled: this.customerBusy,
                      })
                    : nothing,
                  billActionRow("table.discount_bill", () => this.#discountBill(bill), {
                    hook: "discount",
                  }),
                ],
                place: () => placeColumnPanels(this.renderRoot, false),
              })
            : nothing,
      }),
      rows: bill
        ? html`<p
              class=${this.changedElsewhere ? "bill-gone" : "visually-hidden"}
              role="status"
              data-bill-changed
            >
              ${this.changedElsewhere ? t("reopened.changed_bill") : nothing}
            </p>
            ${this.#follow.render()} ${this.#dishes(bill, discount, takeOff)}
            ${billOrderTotals({
              balance: bill.balance,
              showsOwed: true,
              takesPayment: !!this.keep && !this.moneyMoves,
              busy: this.busy,
              keeping: this.keeping,
              refundChecks: this.refundChecks,
              onGiveBack: (excess) =>
                excess === null ? this.viewPayments() : this.refund?.(excess),
              onKeepAsTip: (amount) => this.keep?.(amount),
            })}`
        : firstReadFailed(this.stage)
          ? firstReadNotice(this.stage, this.retry, true)
          : firstOrderRead(this.stage),
      docked: foot !== undefined,
      foot: html`${foot ?? nothing}${
        bill && this.closeStep
          ? html`<till-close-bill-dialog
              .step=${this.closeStep}
              .tableName=${reopenedBillPlace(bill)}
              .panelInset=${this.pageInset}
            ></till-close-bill-dialog>`
          : nothing
      }`,
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-reopened-bill-screen": TillReopenedBillScreen;
  }
}
