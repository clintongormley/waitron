import { cashChangePanel, cashChangePanelStyles } from "./cash-change-panel.js";
import { css, html, nothing, unsafeCSS, type LitElement, type TemplateResult } from "lit";
import {
  compareDecimal,
  decimal,
  formatMoney,
  formatWholeEuros,
  subtractDecimal,
} from "@waitron/shared";
import {
  formatDecimalInput,
  submitOnEnter,
  visuallyHiddenStyles,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-amount-block.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { currentLocale, t } from "../i18n/t.js";
import { typedAmount } from "../state/bill-payment.js";
import { cashTyped, roundCashAmounts } from "../state/cash-amounts.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { compactPadWidth } from "./numeric-pad.js";
import { amountEntry, typedAmountEntryStyles } from "./till-amount-entry.js";
import { CashFit, compactKeys } from "./compact-keys.js";
import { focusIn } from "./focus-in.js";

export function cashDraft(
  leave: LeaveCoordinator | undefined,
  parent: object,
  current: () => string,
  restore: (value: string) => void,
) {
  const scope = leave?.register({
    id: {},
    parent,
    current,
    restore,
    snapshot: (value) => value,
    equal: (a, b) => a === b,
  });
  scope?.commit("");
  return scope;
}

const money = (amount: string) => formatMoney(amount, currentLocale());

/** The cash as typed at the press, against what is due: a press before the next render checks what
 * it sends. The change is known only for enough cash against a known amount. */
export function cashCheck(
  tendered: string,
  due: string | null,
): { valid: boolean; short: boolean; change: string | null } {
  const cash = typedAmount(tendered);
  const valid = cash !== null && compareDecimal(decimal(cash), decimal("0")) > 0;
  const owed = due === null || typedAmount(due) === null ? null : decimal(due);
  const short = valid && owed !== null && compareDecimal(decimal(cash), owed) < 0;
  const change = valid && !short && owed !== null ? subtractDecimal(decimal(cash), owed) : null;
  return { valid, short, change };
}

/** The cash handed over and the change, as rows of a `<dl class="figure-rows">`. */
export function cashRows(tendered: string, change: string): TemplateResult {
  return html`<div data-pay-tendered>
      <dt>${t("bill_pay.tendered")}</dt>
      <dd>${money(tendered)}</dd>
    </div>
    <div class="headline" data-pay-change>
      <dt>${t("bill_pay.change")}</dt>
      <dd>${money(change)}</dd>
    </div>`;
}

/** A `<dl class="figure-rows">`: each label with its figure at the line's end, a headline row larger. */
export const figureRowsStyles = css`
  .figure-rows {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
    margin: 0;
  }

  .figure-rows div {
    display: flex;
    justify-content: space-between;
    gap: var(--wt-space-4);
  }

  .figure-rows dd {
    margin: 0;
    font-weight: var(--wt-font-weight-bold);
  }

  .figure-rows .headline {
    font-size: var(--wt-font-size-lg);
  }
`;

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

const SHORT_SIDEWAYS = `${LANDSCAPE_PHONE} and (max-height: 379.98px)`;
const SHORTEST_SIDEWAYS = `${LANDSCAPE_PHONE} and (max-height: 369.98px)`;

export const cashPayStyles = css`
  ${cashChangePanelStyles}
  ${typedAmountEntryStyles}
  /* Frame ah 3's column, with the page margin either side. */
  .cash-pay,
  .cash-pay-footer {
    --wt-cash-pay-column: ${compactPadWidth};
  }

  .cash-pay {
    max-inline-size: calc(var(--wt-cash-pay-column) + 2 * var(--wt-space-3));
    margin-inline: auto;
  }

  .cash-pay-figures {
    display: flex;
    flex-direction: column;
  }

  .cash-entry wt-price-input {
    margin-inline: var(--wt-space-3);
  }

  /* The four amounts in one row, upright as on a phone on its side. */
  .cash-tiles {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--wt-space-2);
    padding: var(--wt-space-2) var(--wt-space-3);
  }

  /* Four across on a 375 px phone, the tile's own side padding leaves its label 52 px of the
     82, and "Exacto" in Noto Sans needs 58. */
  .cash-tiles wt-choice-tile::part(button) {
    border-radius: calc(var(--wt-radius-md) + var(--wt-field-line-width-active));
    padding-inline: var(--wt-space-2);
  }

  .cash-tiles wt-choice-tile::part(label) {
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  .cash-status {
    ${visuallyHiddenStyles}
  }

  .cash-error {
    margin: 0 var(--wt-space-3);
    color: var(--wt-color-danger);
    font-size: var(--wt-font-size-sm);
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

  /* A message above the foot takes part of its room from the foot's bottom margin. */
  .cash-pay-footer:has(> wt-form-actions:not([data-actions-empty])) wt-foot-button-bar {
    --wt-foot-padding-bottom: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
  }

  .cash-pay-footer wt-foot-button-bar {
    --wt-foot-action-font-size: var(--wt-text-control-font-size);
  }

  /* Frame D marks the field the keys type into, not the keypad. */
  .cash-entry wt-price-input[active]::part(field) {
    outline: var(--wt-focus-ring);
    outline-offset: 0;
  }

  .cash-pay till-numeric-pad::part(pad):focus-visible {
    outline: none;
  }

  /* Full-size keys keep frame ah 3's 118 px width: the compact pad's gap. */
  .cash-pay till-numeric-pad {
    --wt-till-keypad-gap: calc(var(--wt-space-2) - var(--wt-space-1) / 2);
    inline-size: calc(100% - 2 * var(--wt-space-3));
    margin-inline: auto;
    padding-block: calc(var(--wt-space-2) - var(--wt-space-1) / 2);
  }

  /* Cash handed over in a 170 px column left of the keypad, both at the top. Below
     844 px the keypad's half keeps room for three 56 px keys and the figures take the rest. */
  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .cash-pay {
      --wt-cash-field-column: 170px;
      --wt-cash-entry-gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
      --wt-cash-sideways-amount: calc(var(--wt-font-size-payment-amount) - var(--wt-space-2));
      max-inline-size: none;
      display: grid;
      grid-template-columns:
        minmax(0, 1fr)
        minmax(
          calc(
            var(--wt-cash-field-column) + var(--wt-cash-entry-gap) + 3 *
              (var(--wt-tap-min) + var(--wt-space-3)) + 2 *
              (var(--wt-space-2) - var(--wt-space-1) / 2) + 2 * var(--wt-space-3)
          ),
          1fr
        );
      align-items: start;
    }

    .cash-entry {
      display: grid;
      grid-template-columns: var(--wt-cash-field-column) minmax(0, 1fr);
      column-gap: var(--wt-cash-entry-gap);
      align-items: start;
      padding: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-3) 0;
    }

    .cash-entry wt-price-input {
      margin-inline: 0;
    }

    .cash-pay .cash-entry till-numeric-pad {
      inline-size: 100%;
      max-inline-size: none;
      margin-inline: 0;
      padding-block: 0;
    }

    .cash-tiles {
      padding-block: var(--wt-space-1);
    }

    /* Frame D's sideways figures: a 34 px amount and 4 px above and below the change. */
    .cash-change {
      padding-block: var(--wt-space-1);
    }

    .cash-pay-figures wt-amount-block::part(amount) {
      font-size: var(--wt-cash-sideways-amount);
    }

    .cash-pay-figures wt-amount-block {
      display: flex;
      justify-content: center;
      align-items: baseline;
      gap: var(--wt-space-2);
      padding-block: 0;
    }

    /* Nothing fills the breakdown here; as a flex item its gap would push the amount off centre. */
    .cash-pay-figures wt-amount-block::part(breakdown) {
      display: none;
    }

    .cash-pay-footer > wt-form-actions {
      max-inline-size: none;
    }

    .cash-pay-figures {
      container-type: inline-size;
    }

    /* Narrower halves stack: the tiles first, then the amount's label, as their words no longer fit
       side by side. */
    @container (max-width: 359.98px) {
      .cash-tiles {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @container (max-width: 259.98px) {
      .cash-pay-figures wt-amount-block {
        display: block;
      }

      .cash-pay-figures wt-amount-block::part(amount) {
        display: block;
        font-size: min(var(--wt-cash-sideways-amount), 18cqi);
        white-space: nowrap;
      }

      .cash-tiles wt-choice-tile::part(button) {
        padding-inline: var(--wt-space-1);
      }
    }
  }

  /* Under 380 px tall, frame D's 44 px tiles and a 4 px change panel keep the change above the
     foot while a message shows there. */
  @media ${unsafeCSS(SHORT_SIDEWAYS)} {
    .cash-tiles wt-choice-tile::part(button) {
      min-block-size: var(--wt-tap-min);
    }

    .cash-change {
      padding: var(--wt-space-1) var(--wt-space-3);
    }
  }

  /* Under 370 px tall the figures need the four tiles in one row, so the keypad's half narrows to
     the keys and Cash handed over moves under the change. */
  @media ${unsafeCSS(SHORTEST_SIDEWAYS)} {
    .cash-pay {
      grid-template-columns:
        minmax(0, 1fr)
        calc(
          3 * (var(--wt-tap-min) + var(--wt-space-3)) + 2 *
            (var(--wt-space-2) - var(--wt-space-1) / 2) + 2 * var(--wt-space-3)
        );
      grid-template-rows: auto 1fr;
    }

    .cash-entry {
      display: contents;
    }

    .cash-entry wt-price-input {
      grid-column: 1;
      margin: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-3) 0;
    }

    .cash-pay .cash-entry till-numeric-pad {
      grid-column: 2;
      grid-row: 1 / span 2;
      inline-size: auto;
      margin: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-3) 0;
    }
  }

  /* Crowded (CashFit): something still ends under the foot with compact keys, so the tiles take
     frame D's 44 px and the change panel 4 px above and below its words. */
  .cash-pay[data-crowded] .cash-tiles wt-choice-tile::part(button) {
    min-block-size: var(--wt-tap-min);
  }

  .cash-pay[data-crowded] .cash-change {
    padding-block: var(--wt-space-1);
  }

  /* Crowded under 370 px tall: frame D's sideways spacing round the tiles and the change, the field
     straight under the change, and 44 px keys 4 px apart. */
  @media ${unsafeCSS(SHORTEST_SIDEWAYS)} {
    .cash-pay[data-crowded] .cash-tiles {
      padding-block: 0;
    }

    .cash-pay[data-crowded] .cash-change {
      margin-block: var(--wt-space-1);
    }

    .cash-pay[data-crowded] .cash-entry wt-price-input {
      margin-block-start: 0;
    }

    .cash-pay[data-crowded] .cash-entry till-numeric-pad {
      --wt-till-keypad-row-height: var(--wt-tap-min);
      --wt-till-keypad-gap: var(--wt-space-1);
      margin-block-start: var(--wt-space-1);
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
  error: string;
  /** A refusal from the box that names no field Cash shows; it stays above the foot. */
  refusal: string;
  /** The keypad's compact keys, and the tighter figures: `compact-keys.ts`'s `CashFit`. */
  compactKeys: boolean;
  crowded: boolean;
  recovery: TemplateResult | typeof nothing;
  /** What Pay says over any screen, each `nothing` when it has nothing to say: a credited bill, a
   * refund, a sticker's tap, a card still in progress, money held for cards. */
  notices: (TemplateResult | typeof nothing)[];
  busy: boolean;
  ready: boolean;
  /** The top bar's Back; Pay's name unless the host is another screen. */
  backLabel?: string;
  back: () => void;
  choose: (amount: string) => void;
  type: (value: string) => void;
  proceed: () => void;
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
  const invalidEntry = screen.typed && !cashTyped(formatDecimalInput(screen.tendered, "en"));
  const error = screen.error || (invalidEntry ? t("bill_pay.tendered_invalid") : "");
  const hasTileError = error !== "" && !typed;
  const entry = amountEntry({
    name: "tendered",
    label: t("bill_pay.tendered"),
    value: typed ? screen.tendered : "",
    padValue: screen.typed ? screen.tendered : "",
    error: typed ? error : "",
    compact: screen.compactKeys,
    active: !tiled && !screen.busy,
    disabled: screen.busy,
    change: (event) => {
      event.stopPropagation();
      const { value } = event.detail;
      if (
        (event.currentTarget as HTMLElement).localName === "wt-price-input" ||
        value.length < screen.tendered.length ||
        cashTyped(value)
      )
        screen.type(value);
    },
    keydown: (event) => {
      const field = event.currentTarget as HTMLElement;
      const root = field.getRootNode() as ShadowRoot;
      submitOnEnter(event, root.querySelector("[data-pay-continue]"));
    },
    enter: screen.proceed,
  });
  return html`<wt-full-screen-panel data-cash-pay .bodyLabel=${title}>
    <wt-top-bar
      slot="header"
      .heading=${title}
      .subtitle=${screen.billName}
      .backLabel=${screen.backLabel ?? t("action.pay")}
      .backDisabled=${screen.busy}
      @wt-back=${screen.back}
    ></wt-top-bar>
    <div class="cash-pay" ?data-crowded=${screen.crowded}>
      <div class="cash-pay-figures">
        <wt-amount-block>
          <span slot="label">${t("bill_pay.quiet_amount")}</span>
          <span data-quiet-pay-amount>${screen.due === null ? "" : money(screen.due)}</span>
        </wt-amount-block>
        <div
          class="cash-tiles"
          role="group"
          aria-label=${t("bill_pay.tendered")}
          aria-invalid=${hasTileError ? "true" : nothing}
          aria-describedby=${hasTileError ? "cash-error" : nothing}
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
        ${hasTileError ? html`<p class="cash-error" id="cash-error">${error}</p>` : nothing}
        <p class="cash-status" role="status" data-cash-status>${error}</p>
        ${cashChangePanel(screen.change)}
        <div class="cash-notices">${screen.notices}</div>
      </div>
      <div class="cash-entry">${entry.field} ${entry.pad}</div>
    </div>
    <div class="cash-pay-footer" slot="footer">
      <wt-form-actions .error=${screen.refusal}>${screen.recovery}</wt-form-actions>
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

/** What a host fills in for its Cash screen; the cash, its draft and the keypad's fit are kept here. */
export type CashHostScreen = Omit<
  CashScreen,
  "tendered" | "typed" | "compactKeys" | "crowded" | "choose" | "type"
> & {
  /** After the cash changes, for a host that clears a refusal naming it. */
  edited?: () => void;
};

/** The full-screen Cash a dialog shows in place of its sheet: the cash chosen, its leave-guard draft
 * and the keypad fitted to the screen. Back leaves it without asking. Opening it focuses the keypad
 * without scrolling to it, so a phone shows no keyboard of its own and Enter takes the cash only once
 * it is enough; closing it focuses the control that opened it, if the sheet still draws one. */
export class CashPayHost {
  #shown = false;
  #tendered = "";
  #typed = false;
  /** A selector, in the host, for the control that opened Cash. */
  #opener?: string;
  readonly #host: LitElement;
  readonly #fit: CashFit;
  #draft?: DraftScope<string>;

  constructor(host: LitElement) {
    this.#host = host;
    this.#fit = new CashFit(host, compactKeys(host));
  }

  get shown(): boolean {
    return this.#shown;
  }

  /** The cash chosen, as the tile or the keypad gave it. */
  get tendered(): string {
    return this.#tendered;
  }

  /** The cash chosen against `due`, for the screen: its change, the error when it is short, and
   * whether the host, by its own `takes`, can send it now. */
  check(
    due: string | null,
    takes = true,
  ): { short: boolean; change: string | null; error: string; ready: boolean } {
    const { valid, short, change } = cashCheck(this.#tendered, due);
    const error = short ? t("bill_pay.tendered_short") : "";
    return { short, change, error, ready: valid && !short && takes };
  }

  /** The cash to send, checked at the press; null when there is none, or not enough. */
  toSend(due: string | null): string | null {
    return this.check(due).ready ? typedAmount(this.#tendered) : null;
  }

  /** `opener` selects, in the host, the control that opened Cash; without it, the last one stays. */
  open(leave: LeaveCoordinator | undefined, opener?: string): void {
    const opening = !this.#shown;
    this.#shown = true;
    this.#opener = opener ?? this.#opener;
    this.#draft ??= cashDraft(
      leave,
      this.#host,
      () => this.#tendered,
      (value) => {
        this.#tendered = value;
        this.#typed = false;
        this.#host.requestUpdate();
      },
    );
    this.#host.requestUpdate();
    if (opening)
      void focusIn(this.#host, "[data-cash-pay] till-numeric-pad", { preventScroll: true });
  }

  /** Leaves Cash and drops its cash, asking nothing. */
  close(): void {
    const opener = this.#shown ? this.#opener : undefined;
    this.release();
    this.#tendered = "";
    this.#typed = false;
    this.#shown = false;
    this.#opener = undefined;
    this.#host.requestUpdate();
    if (opener !== undefined) void focusIn(this.#host, opener);
  }

  /** Stops guarding the cash, keeping it shown. */
  release(): void {
    this.#draft?.dispose();
    this.#draft = undefined;
  }

  /** A send under way drops any question already asked about leaving. */
  sending(): void {
    this.#draft?.commit("");
  }

  /** Cash stays up while its payment is sent. A send that ends with no answer leaves it, for the
   * host's view of the payment as sent, and a retry from there stays on that view. */
  afterSend(busy: boolean, unanswered: boolean): void {
    if (this.#shown && !busy && unanswered) this.close();
  }

  render(screen: CashHostScreen): TemplateResult {
    const { edited, ...shown } = screen;
    const read = (value: string, typed: boolean) => {
      if (screen.busy) return;
      this.#tendered = value;
      this.#typed = typed;
      this.#draft?.changed();
      edited?.();
      this.#host.requestUpdate();
    };
    return cashPay({
      ...shown,
      tendered: this.#tendered,
      typed: this.#typed,
      compactKeys: this.#fit.compactKeys,
      crowded: this.#fit.crowded,
      choose: (amount) => read(amount, false),
      type: (value) => read(value, true),
    });
  }
}
