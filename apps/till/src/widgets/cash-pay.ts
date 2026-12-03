import {
  css,
  html,
  nothing,
  unsafeCSS,
  type ReactiveController,
  type ReactiveControllerHost,
  type TemplateResult,
} from "lit";
import { live } from "lit/directives/live.js";
import {
  compareDecimal,
  decimal,
  formatMoney,
  formatWholeEuros,
  type Decimal,
} from "@waitron/shared";
import { formatDecimalInput, type DraftOwner } from "@waitron/ui";
import "@waitron/ui/src/components/wt-amount-block.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import type { AllocationPreview } from "../api/payments-api.js";
import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import {
  cashShort,
  moneyPlus,
  typedAmount,
  amountKey,
  type PayMethod,
} from "../state/bill-payment.js";
import type { TablePayQuote } from "../state/table-pay-quote.js";
import { cashTyped, roundCashAmounts } from "../state/cash-amounts.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import "./numeric-pad.js";
import type { Field } from "./bill-pay-refusal-field.js";
import { quietTipBreakdown } from "./quiet-pay.js";

export type TipMode = "none" | "all" | "part";
export type CashPay = Extract<PayMethod, { method: "cash" }>;
export type CashPreview = AllocationPreview & { change: string };
/** A cash confirmation: the cash handed over, and the server's allocation of it. */
export interface Cash {
  pay: CashPay;
  preview: CashPreview;
}

const money = (amount: string) => formatMoney(amount, currentLocale());

/** The change and tip together: what "All the change" leaves as a tip. */
export function changeAndTip(preview: CashPreview): Decimal {
  return moneyPlus(preview.change, preview.tip);
}

/** Why a tip typed from the change cannot be left, or null when it can. */
export function tipAmountError(amount: string, cash: Cash): string | null {
  return tipFromChangeError(amount, changeAndTip(cash.preview));
}

/** The tip field's error for a typed tip that cannot be left from `cash`'s change. */
export function tipErrors(amount: string, cash: Cash): Map<Field, string> {
  const error = tipAmountError(amount, cash);
  return new Map(error === null ? [] : [["tipAmount", error]]);
}

export interface TipDraft {
  mode: TipMode;
  amount: string;
}

/** A tip from the change as a draft: the amount counts only under An amount, compared as money. */
export function tipDraftOwner(
  id: object,
  parent: object,
  current: () => TipDraft,
  restore: (value: TipDraft) => void,
): DraftOwner<TipDraft> {
  const key = (amount: string) => JSON.stringify(amountKey(amount));
  return {
    id,
    parent,
    current,
    restore,
    snapshot: (value) => ({ ...value }),
    equal: (a, b) => a.mode === b.mode && (a.mode !== "part" || key(a.amount) === key(b.amount)),
  };
}

/** Why a tip typed from the change cannot be left when `most` is the change and tip together. */
export function tipFromChangeError(amount: string, most: Decimal): string | null {
  const tip = typedAmount(amount);
  return tip === null ||
    compareDecimal(decimal(tip), decimal("0")) <= 0 ||
    compareDecimal(decimal(tip), most) > 0
    ? t("bill_pay.tip_amount_invalid").replace("{amount}", () => money(most))
    : null;
}

/** What the box last left over from the cash chosen: its change and any tip together. */
export interface CashLeft {
  tendered: string;
  left: Decimal;
}

/** The leftover a Cash screen read answered; none after the box refused as short a read that
 * carried a tip, so the cash is read again without it; otherwise `kept`. */
export function cashLeftOf(quote: TablePayQuote | null, kept: CashLeft | null): CashLeft | null {
  const pay = quote?.request.asked.pay;
  if (pay?.method !== "cash") return kept;
  const preview = quote!.preview;
  if (preview?.change != null)
    return { tendered: pay.tendered, left: moneyPlus(preview.change, preview.tip) };
  return pay.addedTip !== undefined && cashShort(quote!.refusal) ? null : kept;
}

/** The Cash screen's tip from the change to ask the box for, and why a typed one cannot be left;
 * null with no change known or none to leave. */
export function cashTipAsked(
  mode: TipMode,
  amount: string,
  cash: CashLeft | null,
): { addedTip?: string; error: string | null } | null {
  const left = cash?.left;
  if (left === undefined || compareDecimal(left, decimal("0")) <= 0) return null;
  if (mode === "none") return { error: null };
  if (mode === "all") return { addedTip: left, error: null };
  const error = tipFromChangeError(amount, left);
  return error === null ? { addedTip: typedAmount(amount)!, error } : { error };
}

/** The Cash screen's tip for the cash `tendered`, from what the box left over for that cash. While
 * the box has not answered for it, the choices stay on screen with nothing to ask and no error. */
export function cashTipFor(
  mode: TipMode,
  amount: string,
  left: CashLeft | null,
  tendered: string | null,
  waiting: boolean,
): ReturnType<typeof cashTipAsked> {
  if (left !== null && left.tendered === tendered) return cashTipAsked(mode, amount, left);
  return waiting && tendered !== null && cashTipAsked(mode, amount, left) !== null
    ? { error: null }
    : null;
}

/** The tip an answer leaves from the change, when it leaves one. */
export function tipOf(preview: AllocationPreview | null | undefined): string | null {
  return preview && compareDecimal(decimal(preview.tip), decimal("0")) > 0 ? preview.tip : null;
}

/** The same cash asked for again with `addedTip` as the tip left from the change. */
export function withCashTip<T extends { pay: PayMethod }>(
  asked: T,
  cash: CashPay,
  addedTip: string | undefined,
): T {
  const pay: CashPay = { method: "cash", tendered: cash.tendered };
  return { ...asked, pay: addedTip === undefined ? pay : { ...pay, addedTip } };
}

/** The confirmation's cash handed over and change. */
export function cashRows(cash: Cash): TemplateResult {
  return html`<div data-pay-tendered>
      <dt>${t("bill_pay.tendered")}</dt>
      <dd>${money(cash.pay.tendered)}</dd>
    </div>
    <div class="headline" data-pay-change>
      <dt>${t("bill_pay.change")}</dt>
      <dd>${money(cash.preview.change)}</dd>
    </div>`;
}

/** With tips on, the window offers a tip from any change left over. */
export function offersTipFromChange(preview: AllocationPreview, tipsEnabled: boolean): boolean {
  return (
    tipsEnabled &&
    compareDecimal(changeAndTip({ ...preview, change: preview.change ?? "0" }), decimal("0")) > 0
  );
}

/** Ready with no change means the read was refused or went unanswered: a press then asks the box
 * and opens the confirmation. */
function footLabel({ ready, tendered, change }: CashScreen): string {
  if (!ready) return t("bill_pay.take");
  if (change === null) return t("bill_pay.continue");
  const none = compareDecimal(decimal(change), decimal("0")) === 0;
  return t(none ? "bill_pay.cash_took_exact" : "bill_pay.cash_took")
    .replace("{tendered}", () => money(typedAmount(tendered) ?? tendered))
    .replace("{change}", () => money(change));
}

/** On a phone on its side, scrolls the Cash screen's figures column, and nothing else, to bring the
 * tip row, its amount field and any error above the foot: when the field or its error appears, and
 * when the screen turns on its side with either showing. After that, when the column or what is in
 * it changes size, it keeps the row above the foot only if the row was above the foot before, so
 * it never takes back a waiter's own scroll. */
export class SidewaysTipReveal implements ReactiveController {
  #shown: string | null = null;
  #field: Element | null = null;
  #column: Element | null = null;
  /** Whether the row was above the foot after the column's last scroll, reveal or change of size. */
  #inView = false;
  /** Where the last reveal scrolled the column to, until its scroll event arrives. That event comes a
   * frame later, so it can measure a layout that changed size since, and must not count as the
   * waiter scrolling the row away. */
  #revealedTo: number | null = null;
  readonly #resized = new ResizeObserver(() => {
    if (this.#inView) this.#reveal();
    else this.#measure();
  });
  readonly #scrolled = () => {
    const revealed = this.#column?.scrollTop === this.#revealedTo;
    this.#revealedTo = null;
    if (!revealed) this.#measure();
  };

  constructor(
    private readonly host: ReactiveControllerHost & { readonly renderRoot: ParentNode },
    private readonly sideways: () => boolean,
  ) {
    host.addController(this);
  }

  hostUpdated(): void {
    const field = this.sideways()
      ? this.host.renderRoot.querySelector<
          HTMLElement & { error: string; updateComplete: Promise<unknown> }
        >(TIP_FIELD)
      : null;
    const column = field?.closest(".cash-pay-figures") ?? null;
    if (column !== this.#column) {
      this.#stop();
      this.#column = column;
      column?.addEventListener("scroll", this.#scrolled, { passive: true });
    }
    this.#field = field;
    if (column !== null)
      for (const each of [column, ...column.children]) this.#resized.observe(each);
    const shown = column === null ? null : field!.error ? "error" : "field";
    if (shown !== null && shown !== this.#shown) {
      this.#inView = true;
      void field!.updateComplete.then(() => {
        if (this.#field === field) this.#reveal();
      });
    }
    this.#shown = shown;
  }

  hostDisconnected(): void {
    this.#stop();
  }

  #stop(): void {
    this.#resized.disconnect();
    this.#column?.removeEventListener("scroll", this.#scrolled);
    this.#column = null;
    this.#field = null;
    this.#shown = null;
    this.#revealedTo = null;
  }

  #measure(): void {
    this.#inView = this.#rowBelow() <= 1;
  }

  #rowBelow(): number {
    const row = this.#field?.closest(".tip-choice");
    if (row == null || this.#column === null) return 0;
    return row.getBoundingClientRect().bottom - this.#column.getBoundingClientRect().bottom;
  }

  #reveal(): void {
    const below = this.#rowBelow();
    if (below > 0) {
      this.#column!.scrollTop += Math.ceil(below);
      this.#revealedTo = this.#column!.scrollTop;
    }
    this.#inView = true;
  }
}

export function cashTipChoice({
  mode,
  disabled,
  sideways,
  pick,
  amountField,
}: {
  mode: TipMode;
  disabled: boolean;
  /** The Cash screen on a phone on its side: the choices keep their own widths, so the amount's
   * field can sit beside them where it fits. Otherwise they are equal thirds. */
  sideways: boolean;
  pick: (mode: TipMode) => void;
  amountField: () => TemplateResult;
}): TemplateResult {
  const options: { value: TipMode; label: StringKey }[] = [
    { value: "none", label: "bill_pay.tip_none" },
    { value: "all", label: "bill_pay.tip_all" },
    { value: "part", label: "bill_pay.tip_part" },
  ];
  return html`<div class="tip-choice">
    <wt-segmented-control
      class="leave-tip"
      data-leave-tip
      ?equal-width=${!sideways}
      name="leaveTip"
      .label=${t("bill_pay.leave_tip")}
      .options=${options.map(({ value, label }) => ({ value, label: t(label) }))}
      .value=${live(mode)}
      .disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ value: TipMode }>) => {
        event.stopPropagation();
        pick(event.detail.value);
      }}
    ></wt-segmented-control>
    ${mode === "part" ? amountField() : nothing}
  </div>`;
}

export const cashPayStyles = css`
  /* Frame ah 3's column: three 118 px keys and their two gaps, with the page margin either side. */
  .cash-pay,
  .cash-pay-footer {
    --wt-cash-pay-column: calc(
      3 * (2 * var(--wt-tap-min) + var(--wt-space-6) - var(--wt-space-1) / 2) + 2 *
        (var(--wt-space-2) - var(--wt-space-1) / 2)
    );
  }

  .cash-pay {
    max-inline-size: calc(var(--wt-cash-pay-column) + 2 * var(--wt-space-3));
    margin-inline: auto;
  }

  .cash-pay-figures {
    display: flex;
    flex-direction: column;
  }

  .cash-typed {
    display: block;
    margin: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-3);
    padding: var(--wt-space-2);
    border: var(--wt-field-line-width-active) solid var(--wt-color-primary);
    border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
    background: var(--wt-color-surface);
    text-align: center;
    font-size: calc(var(--wt-font-size-payment-amount) - var(--wt-space-1) / 2);
    font-weight: var(--wt-font-weight-bold);
    font-variant-numeric: tabular-nums;
  }

  /* With tips on, cash typed sits beside the amount to pay, one tap high, so the tip choice and
     every key stay above the foot. */
  .cash-pay[data-tips] .cash-pay-figures:has(> .cash-typed) {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
  }

  .cash-pay[data-tips] .cash-pay-figures:has(> .cash-typed) > :not(wt-amount-block, .cash-typed) {
    grid-column: 1 / -1;
  }

  .cash-pay[data-tips] .cash-pay-figures > .cash-typed + .cash-error {
    grid-column: 2;
  }

  .cash-pay[data-tips] .cash-typed {
    box-sizing: border-box;
    block-size: var(--wt-tap-min);
    margin-block: 0;
    padding-block: 0;
    font-size: var(--wt-font-size-xl);
    line-height: calc(var(--wt-tap-min) - 2 * var(--wt-field-line-width-active));
  }

  /* The keypad types into one field at a time, and only that one carries the active line. */
  .cash-pay[data-keypad="tip"] .cash-typed {
    border-color: var(--wt-color-border);
  }

  /* Outside the box, so the field's own red line still shows while it is invalid. */
  .cash-pay[data-keypad="tip"] wt-input[name="tipAmount"]::part(field) {
    outline: var(--wt-field-line-width-active) solid var(--wt-color-primary);
    outline-offset: 0;
  }

  .cash-tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-2);
    padding: var(--wt-space-2) var(--wt-space-3);
  }

  .cash-tiles wt-choice-tile::part(button) {
    border-radius: calc(var(--wt-radius-md) + var(--wt-field-line-width-active));
  }

  /* With tips on, the four amounts take one row, leaving the tip choice room above the keypad. */
  .cash-pay[data-tips] .cash-tiles {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .cash-pay[data-tips] .cash-tiles wt-choice-tile::part(button) {
    padding-inline: var(--wt-space-2);
  }

  .cash-tiles wt-choice-tile::part(label) {
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  .cash-error {
    margin: 0 var(--wt-space-3);
    color: var(--wt-color-danger);
    font-size: var(--wt-font-size-sm);
  }

  .cash-change {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-3);
    padding: var(--wt-space-3) var(--wt-space-4);
    border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
    background: var(--wt-color-surface-lifted);
    font-size: var(--wt-text-control-font-size);
    line-height: 1.35;
  }

  .cash-change strong {
    font-size: calc(var(--wt-font-size-xl) + var(--wt-space-1));
    font-weight: bolder;
    font-variant-numeric: tabular-nums;
  }

  .cash-change strong.unknown {
    color: var(--wt-color-text-muted);
  }

  .cash-pay wt-segmented-control {
    max-inline-size: none;
  }

  .cash-pay wt-segmented-control::part(label) {
    margin-block-end: var(--wt-space-1);
  }

  .tip-choice {
    display: grid;
    gap: var(--wt-space-2);
  }

  .cash-pay .tip-choice {
    margin: 0 var(--wt-space-3) var(--wt-space-2);
  }

  /* In the cash column, as the short-cash message is; an empty set takes no room. */
  .cash-notices > * {
    margin: 0 var(--wt-space-3) var(--wt-space-2);
  }

  .cash-notices > :is(.own-bill, .credited, .muted) {
    font-size: var(--wt-font-size-sm);
  }

  .cash-pay-footer {
    background: var(--wt-color-surface);
  }

  .cash-pay-footer > wt-form-actions {
    --wt-form-actions-surface: transparent;
    max-inline-size: calc(var(--wt-cash-pay-column) + 2 * var(--wt-space-3));
    margin-inline: auto;
    padding-inline: var(--wt-space-3);
    padding-block-end: 0;
  }

  /* The message's line comes out of the foot's bottom margin, so on a till's 768 px the keypad's
     bottom row stays above the foot. */
  .cash-pay-footer:has(> wt-form-actions:not([data-actions-empty])) wt-foot-button-bar {
    --wt-foot-padding-bottom: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
  }

  .cash-pay-footer wt-foot-button-bar {
    --wt-foot-action-font-size: var(--wt-text-control-font-size);
  }

  .cash-pay till-numeric-pad {
    inline-size: calc(100% - 2 * var(--wt-space-3));
    padding-block: calc(var(--wt-space-2) - var(--wt-space-1) / 2);
  }

  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .cash-pay {
      max-inline-size: none;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
    }

    .cash-tiles {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      padding-block: 0;
      container-type: inline-size;
    }

    /* "Exacto" in bold is about 3.3 times the text's size wide: the text shrinks below its size
       once a tile's room inside its padding and picked border is narrower, so that word stays on
       one line, picked or not. */
    .cash-pay .cash-pay-figures .cash-tiles wt-choice-tile::part(button) {
      min-block-size: var(--wt-tap-min);
      padding-inline: var(--wt-space-1);
      font-size: min(
        var(--wt-font-size-lg),
        calc(
          (
              (100cqi - 3 * var(--wt-space-2)) / 4 - 2 * var(--wt-space-1) - 2 *
                var(--wt-field-line-width-active)
            ) /
            3.3
        )
      );
    }

    /* With a typed amount, a tip's error and a message above the foot, the error still ends above
       the foot. */
    .cash-change {
      margin-block: var(--wt-space-1);
      padding-block: var(--wt-space-1);
    }

    /* "To pay" beside the amount, each on one line. */
    .cash-pay-figures wt-amount-block {
      display: grid;
      grid-template-columns: auto auto;
      justify-content: center;
      align-items: baseline;
      column-gap: var(--wt-space-2);
      padding-block: 0;
    }

    /* 34 px, smaller than Pay's 42 px, so the tip row and its error clear the foot. */
    .cash-pay-figures wt-amount-block::part(amount) {
      font-size: calc(var(--wt-font-size-payment-amount) - var(--wt-space-2));
    }

    .cash-pay-figures wt-amount-block::part(label),
    .cash-pay-figures wt-amount-block::part(amount) {
      white-space: nowrap;
    }

    /* Under the amount beside typed cash; otherwise centred under both. */
    .cash-pay-figures wt-amount-block::part(breakdown) {
      grid-column: 2;
    }

    .cash-pay-figures:not(:has(> .cash-typed)) wt-amount-block::part(breakdown) {
      grid-column: 1 / -1;
    }

    /* The tip amount beside the choices while it keeps an amount's width, its bottom level with
       theirs, and under them otherwise; its error under both. The error stays inside the field,
       so it is still the field's description. */
    .cash-pay .tip-choice {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      margin-block-end: 0;
    }

    .cash-pay .tip-choice wt-segmented-control {
      flex: 0 1 auto;
    }

    .cash-pay .tip-choice wt-input {
      display: contents;
    }

    .cash-pay .tip-choice wt-input::part(row) {
      flex: 1 1 var(--wt-price-field-width);
    }

    /* The error's own space under the field, in place of the row gap. */
    .cash-pay .tip-choice wt-input::part(error) {
      flex-basis: 100%;
      margin-block-start: calc(var(--wt-space-1) - var(--wt-space-2));
    }

    .cash-pay wt-segmented-control::part(label) {
      margin-block-end: 0;
    }

    /* The figures column is as tall as the space between the header and the foot and scrolls on
       its own, so the tip row can be brought into view above the foot while the keypad stays put. */
    wt-full-screen-panel[data-cash-pay]::part(body) {
      display: grid;
      grid-template-rows: minmax(0, 1fr);
    }

    .cash-pay {
      block-size: 100%;
      grid-template-rows: minmax(0, 1fr);
    }

    .cash-pay-figures {
      max-block-size: 100%;
      overflow-y: auto;
    }

    .cash-typed {
      box-sizing: border-box;
      block-size: var(--wt-tap-min);
      margin-block: var(--wt-space-1);
      padding-block: 0;
      font-size: var(--wt-font-size-xl);
      line-height: calc(var(--wt-tap-min) - 2 * var(--wt-field-line-width-active));
    }

    .cash-pay-figures wt-amount-block:not(:has([data-quiet-pay-breakdown]))::part(breakdown) {
      display: none;
    }

    .cash-pay-footer > wt-form-actions {
      max-inline-size: none;
    }
  }
`;

export interface CashScreen {
  billName: string;
  /** What this cash pays, as the box last gave it; null until it has. */
  due: string | null;
  /** The cash chosen: a tile's amount, or the keypad's entry. */
  tendered: string;
  /** The cash came from the keypad, so it shows in the typed field and no tile is chosen; the
   * keypad edits it. */
  typed: boolean;
  /** The box's change for {@link tendered}; null until it has answered. */
  change: string | null;
  /** The tip the box's answer leaves from the change, when it leaves one. */
  tip?: string | null;
  /** Tips are on, so the tip choices may come once change is known. */
  tipsOffered?: boolean;
  /** The tip choices, with tips on and change left, kept while other cash is read. */
  tipChoice?: TemplateResult;
  /** The tip amount while its field is the one being typed in: the keypad then edits it, not the
   * cash. */
  keypadTip?: string | null;
  typeTip?: (value: string) => void;
  /** A tap or focus outside the keypad landed in the tip amount's field, or elsewhere. */
  tipFocused?: (focused: boolean) => void;
  error: string;
  bottom: string;
  recovery: TemplateResult | typeof nothing;
  /** What Pay says over any screen: a credited bill, a refund, a sticker's tap, a card still in
   * progress, money held for cards. */
  notices: TemplateResult;
  busy: boolean;
  ready: boolean;
  back: () => void;
  choose: (amount: string) => void;
  type: (value: string) => void;
  proceed: () => void;
}

const TIP_FIELD = 'wt-input[name="tipAmount"]';

/** A tap counts as well as focus, whether or not it moves focus; the keypad's own taps and focus
 * never count, as tapping a key takes the focus from the tip field. */
function typingIn(screen: CashScreen, event: Event): void {
  const path = event.composedPath().filter((each) => each instanceof Element);
  if (path.some((each) => each.localName === "till-numeric-pad")) return;
  screen.tipFocused?.(path.some((each) => each.matches(TIP_FIELD)));
}

export function cashPay(screen: CashScreen): TemplateResult {
  const title = t("tender.cash");
  const tiles =
    screen.due === null
      ? []
      : [
          { amount: screen.due, label: t("bill_pay.cash_exact") },
          ...roundCashAmounts(screen.due).map((amount) => ({
            amount,
            label: formatWholeEuros(amount, currentLocale()),
          })),
        ];
  const tiled = !screen.typed && tiles.some(({ amount }) => amount === screen.tendered);
  // Cash no tile offers any longer, after the amount to pay moved, shows where typed cash does.
  const typed = screen.tendered !== "" && !tiled;
  const invalid = screen.error !== "";
  const error = invalid
    ? html`<p class="cash-error" id="cash-error" data-cash-error>${screen.error}</p>`
    : nothing;
  return html`<wt-full-screen-panel data-cash-pay .bodyLabel=${title}>
    <wt-top-bar
      slot="header"
      .heading=${title}
      .subtitle=${screen.billName}
      .backLabel=${t("action.pay")}
      .backDisabled=${screen.busy}
      @wt-back=${screen.back}
    ></wt-top-bar>
    <div
      class="cash-pay"
      ?data-tips=${screen.tipsOffered === true}
      data-keypad=${screen.keypadTip == null ? "cash" : "tip"}
      @focusin=${(event: Event) => typingIn(screen, event)}
      @pointerdown=${(event: Event) => typingIn(screen, event)}
    >
      <div class="cash-pay-figures">
        <wt-amount-block>
          <span slot="label">${t("bill_pay.quiet_amount")}</span>
          <span data-quiet-pay-amount
            >${screen.due === null ? "" : money(screen.tip == null ? screen.due : moneyPlus(screen.due, screen.tip))}</span
          >
          ${
            screen.due === null || screen.tip == null
              ? nothing
              : quietTipBreakdown({ amount: money(screen.due), tip: money(screen.tip) })
          }
        </wt-amount-block>
        ${
          typed
            ? html`<output
                  class="cash-typed"
                  data-cash-typed
                  aria-label=${t("bill_pay.tendered")}
                  aria-invalid=${invalid ? "true" : nothing}
                  aria-describedby=${invalid ? "cash-error" : nothing}
                  >${formatDecimalInput(screen.tendered, currentLocale())}</output
                >${error}`
            : nothing
        }
        <div
          class="cash-tiles"
          role="group"
          aria-label=${t("bill_pay.tendered")}
          aria-invalid=${invalid && !typed ? "true" : nothing}
          aria-describedby=${invalid && !typed ? "cash-error" : nothing}
        >
          ${tiles.map(
            ({ amount, label }) =>
              html`<wt-choice-tile
                data-cash-tile
                check-position="hidden"
                .label=${label}
                .selected=${tiled && screen.tendered === amount}
                .disabled=${screen.busy}
                @click=${() => screen.choose(amount)}
              ></wt-choice-tile>`,
          )}
        </div>
        ${typed ? nothing : error}
        <div class="cash-change" data-cash-change>
          <span>${t("bill_pay.change")}</span>
          ${
            screen.change === null
              ? html`<strong class="unknown">–</strong>`
              : html`<strong>${money(screen.change)}</strong>`
          }
        </div>
        ${screen.tipChoice ?? nothing}
        <div class="cash-notices">${screen.notices}</div>
      </div>
      <till-numeric-pad
        ascending
        compact
        .value=${screen.keypadTip ?? (screen.typed ? screen.tendered : "")}
        .disabled=${screen.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          const { value } = event.detail;
          if (!cashTyped(value)) return;
          if (screen.keypadTip != null) screen.typeTip?.(value);
          else screen.type(value);
        }}
        @pad-enter=${screen.proceed}
      ></till-numeric-pad>
    </div>
    <div class="cash-pay-footer" slot="footer">
      <wt-form-actions .error=${screen.bottom}>${screen.recovery}</wt-form-actions>
      <wt-foot-button-bar>
        <wt-button
          data-pay-continue
          variant=${screen.ready || screen.busy ? "primary" : "secondary"}
          .loading=${screen.busy}
          .disabled=${!screen.ready || screen.busy}
          @click=${screen.proceed}
          >${footLabel(screen)}</wt-button
        >
      </wt-foot-button-bar>
    </div>
  </wt-full-screen-panel>`;
}
