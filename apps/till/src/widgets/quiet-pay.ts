import { css, html, nothing, unsafeCSS, type LitElement, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { MediaQueryController, registerIcons, visuallyHiddenStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-amount-block.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { formatMoney } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { BILL_PAY_WAYS, type PayChoice } from "../state/bill-payment.js";
import { WINDOW_BUTTON_HEIGHT } from "../window-button-size.js";
import { mainLast } from "./sideways-foot.js";
import { LANDSCAPE_PHONE, PHONE_WIDTH } from "./chooser-styles.js";
import { PanelKeysFit } from "./compact-keys.js";
import { helpBadge } from "./help-badge.js";
import { refusalText, type PayRefusal } from "./pay-refusal.js";
import { footLine, recoveryLink } from "./recovery-refusal.js";
import { ignoreEarlyPress } from "./reason-steps.js";

registerIcons({
  "pay-card": "M2 3h12v10H2V3zm1.5 1.5v2h9v-2h-9zm0 3.5v3.5h9V8h-9z",
});

const [contribution, share, items, whole] = BILL_PAY_WAYS;
const payWays = [whole, share, items, contribution];
const PAY_PHONE = `${PHONE_WIDTH} and (orientation: portrait)`;

export function quietPayFit(host: LitElement): PanelKeysFit {
  return new PanelKeysFit(host, new MediaQueryController(host, PAY_PHONE), {
    panel: "[data-fit-pay]",
    content: ".quiet-pay-content",
  });
}

const quietPanelStyles = css`
  wt-dialog[full-screen]:has(> [data-server-notice])::part(body) {
    display: flex;
    flex-direction: column;
  }

  wt-dialog > [data-server-notice] {
    flex: none;
    margin-block-end: var(--wt-space-3);
  }

  wt-dialog[full-screen]:not(:has(> .body)) > [data-server-notice] {
    margin-inline: var(--wt-space-3);
    margin-block-start: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
  }

  wt-dialog[full-screen] > [data-server-notice] + * {
    flex: 1;
    min-block-size: 0;
  }

  wt-top-bar[data-wrap-back]::part(back-label) {
    overflow-wrap: anywhere;
    text-wrap: wrap;
  }

  .receipt-way,
  .receipt-unavailable {
    margin-block-start: var(--wt-space-4);
  }
  .receipt-way.invoice-way {
    margin-block-start: var(--wt-space-2);
  }
  .receipt-way {
    display: grid;
    gap: var(--wt-space-2);
  }
  .receipt-unavailable {
    color: var(--wt-color-text-muted);
  }
  [data-quiet-pay-amount][data-muted] {
    color: var(--wt-color-text-muted);
  }

  wt-amount-block [data-pay-balance] .field-loading,
  wt-amount-block [data-pay-balance] wt-placeholder {
    min-block-size: 1lh;
    block-size: 1lh;
  }

  wt-amount-block:has([data-pay-balance]) [data-quiet-pay-breakdown] {
    visibility: hidden;
  }

  .quiet-pay-ways-label {
    ${visuallyHiddenStyles}
  }

  .quiet-pay-controls {
    padding: var(--wt-space-3);
  }

  wt-amount-block[hidden] {
    display: none;
  }

  .quiet-pay-controls > [data-pay-way] + :is([data-pay-item-field], .pay-amount-entry) {
    margin-block-start: calc(var(--wt-space-4) + var(--wt-space-1));
  }

  /* A refusal or notice keeps the ways' own gap from what follows it. */
  .quiet-pay-controls > .pay-notice:not(:last-child) {
    margin-block-end: var(--wt-space-2);
  }

  .quiet-pay-controls > .credited:not(:last-child) {
    margin-block-end: var(--wt-space-4);
  }
  .quiet-pay-controls legend.help-anchor {
    margin-block-end: 0;
  }

  .quiet-pay-ways {
    display: grid;
    gap: var(--wt-space-2);
  }

  /* The way's name keeps one line: its hint wraps first, then moves under it. */
  .quiet-pay-ways wt-choice-tile::part(button) {
    font-size: var(--wt-font-size-till-action);
    flex-wrap: wrap;
    row-gap: 0;
  }

  .quiet-pay-ways wt-choice-tile::part(label) {
    white-space: nowrap;
  }

  .quiet-pay-ways wt-choice-tile::part(hint) {
    flex: 1000 1 min-content;
  }

  .share-tip {
    display: grid;
    grid-template-columns: 1fr auto;
    font-variant-numeric: tabular-nums;
  }

  /* The word ends where the amounts do: the button's own border lies outside them. */
  .share-tip wt-button {
    grid-column: 1 / -1;
    justify-self: end;
    margin-block: calc(-1 * var(--wt-space-2)) calc(var(--wt-space-1) / 4 - var(--wt-space-3));
    margin-inline-end: calc(-1 * var(--wt-field-line-width));
    --wt-focus-offset: calc(-1 * var(--wt-field-line-width-active));
    --wt-button-padding-inline: 0;
    --wt-action-text: var(--wt-color-primary-text);
    --wt-action-border-color: transparent;
  }

  .quiet-pay-content > wt-share-list {
    margin-block: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
  }

  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .quiet-pay-content:has(> wt-amount-block:not([hidden])) {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
    }

    /* With receipt controls below the amount, both must scroll clear of the foot. */
    .quiet-pay-content > wt-amount-block {
      position: sticky;
      inset-block-start: 0;
    }

    .quiet-pay-content:has(> wt-share-list):not(:has(> .beside-receipt)) > wt-amount-block {
      grid-row: 1 / span 2;
    }

    .quiet-pay-content:has(> .beside-receipt) {
      grid-template-rows: max-content 1fr;
    }
    .quiet-pay-content:has(> .beside-receipt) > wt-amount-block {
      position: static;
    }
    .beside-receipt {
      grid-column: 1;
      grid-row: 2;
      padding-inline: var(--wt-space-3);
    }
    .beside-receipt > :is(.receipt-way, .receipt-unavailable) {
      margin-block-start: 0;
    }
    .beside-receipt .invoice-way wt-segmented-control::part(choices) {
      grid-auto-columns: auto;
    }
    .beside-receipt .invoice-way wt-segmented-control::part(button) {
      padding-inline: var(--wt-space-1);
    }
    .beside-receipt + .quiet-pay-controls {
      grid-column: 2;
      grid-row: 1 / span 2;
    }
    .quiet-pay-content > wt-share-list {
      grid-column: 2;
      grid-row: 1;
    }

    .quiet-pay-content:has(> .beside-receipt + wt-share-list) > wt-amount-block {
      padding-block: var(--wt-space-1) 0;
    }
    .beside-receipt [data-pay-own-receipt] .receipt-way {
      margin-block-start: var(--wt-space-2);
    }
    .beside-receipt [data-pay-own-receipt] wt-input {
      scroll-margin-block-end: var(--wt-space-2);
    }
    .beside-receipt + wt-share-list {
      grid-row: 1 / span 2;
    }
    wt-share-list + .quiet-pay-controls {
      grid-column: 2;
    }

    /* Charge and Cash share a row with the link beside them, and the foot's bottom padding
       matches its top, or the foot hides the last way to pay. */
    .quiet-pay-footer wt-foot-button-bar::part(footer) {
      grid-template-columns: minmax(0, 1fr);
      align-items: center;
    }

    .quiet-pay-footer wt-foot-button-bar:has([slot="link"])::part(footer) {
      grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
    }

    .quiet-pay-footer
      wt-foot-button-bar:has(.pay-links [data-quiet-pay-manual] + .deferred):not(
        :has(.pay-tip-actions)
      )::part(footer) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .quiet-pay-footer wt-foot-button-bar > [slot="message"] {
      grid-column: 1 / -1;
    }

    .quiet-pay-footer wt-foot-button-bar {
      --wt-foot-padding-bottom: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    }

    .quiet-pay-footer wt-foot-button-bar .pay-links wt-button {
      flex: 0 1 auto;
      --wt-button-padding-inline: var(--wt-space-2);
    }
    .quiet-pay-footer wt-foot-button-bar wt-button {
      flex: 1 1 0;
    }
  }

  .quiet-pay-footer wt-foot-button-bar {
    --wt-foot-action-font-size: var(--wt-font-size-till-action);
  }

  .pay-tip-actions {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: var(--wt-space-2);
    --wt-tap-min: var(--wt-foot-action-height);
    --wt-action-font-size: var(--wt-foot-action-font-size);
  }
  [data-quiet-pay-use-tip] {
    --wt-action-padding: 0 var(--wt-space-1);
    line-height: 1.15;
  }
  [data-quiet-pay-use-tip] small {
    display: block;
    font-size: var(--wt-font-size-sm);
    font-weight: normal;
    color: var(--wt-color-text-muted);
  }
  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .pay-tip-actions {
      display: contents;
    }
    .quiet-pay-footer wt-foot-button-bar:has(.pay-tip-actions) {
      --wt-foot-actions-wrap: nowrap;
      --wt-button-padding-inline: var(--wt-space-2);
    }
    .quiet-pay-footer wt-foot-button-bar:has(.pay-tip-actions) wt-button:not([variant="ghost"]) {
      flex: 1 1 auto;
      display: flex;
    }
    .quiet-pay-footer wt-foot-button-bar:has(.pay-tip-actions):has([slot="link"])::part(footer) {
      grid-template-columns: minmax(0, 1fr) auto;
    }
  }
  @media ${unsafeCSS(LANDSCAPE_PHONE)} and (width < 800px) {
    .quiet-pay-footer wt-foot-button-bar:has(.pay-tip-actions) wt-button {
      --wt-button-padding-inline: var(--wt-space-1);
    }
    .quiet-pay-footer
      wt-foot-button-bar:has(.pay-tip-actions)
      .pay-links:has([data-quiet-pay-manual] + .deferred) {
      display: grid;
      grid-template-columns: 92px 80px;
    }
    .quiet-pay-footer wt-foot-button-bar:has(.pay-tip-actions) .pay-links wt-button {
      --wt-action-padding: var(--wt-space-1) 0;
      --wt-tap-min: var(--wt-foot-action-height);
      text-wrap: balance;
    }
  }

  .pay-links {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .pay-links .deferred {
    margin: 0;
    display: contents;
  }
  .quiet-pay-footer:not(:has(> [data-pay-card-ask])) {
    background: var(--wt-color-surface);
  }

  .quiet-pay-controls > .payments {
    margin-block: var(--wt-space-2) var(--wt-space-4);
  }

  .quiet-pay-footer > wt-form-actions {
    padding-inline: var(--wt-space-3);
    box-sizing: border-box;
    --wt-form-actions-surface: transparent;
  }

  .quiet-pay-footer > [data-pay-card-ask] {
    margin: var(--wt-space-2) var(--wt-space-3);
    --question-height: ${unsafeCSS(WINDOW_BUTTON_HEIGHT)};
    text-wrap: balance;
  }

  .quiet-pay-footer [data-pay-card-ask] wt-button {
    --wt-tap-min: var(--question-height);
    --wt-action-font-size: var(--wt-font-size-lg);
  }

  :is([data-quiet-pay-card], [data-quiet-pay-manual]) wt-icon {
    inline-size: var(--wt-font-size-xl);
    block-size: var(--wt-font-size-xl);
    color: inherit;
  }

  wt-choice-tile::part(check) {
    --wt-font-size-md: calc(var(--wt-space-4) + var(--wt-space-1));
  }

  [data-clear-card-tip] {
    margin-block-end: var(--wt-space-2);
  }

  [data-quiet-pay-breakdown] {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: baseline;
    column-gap: calc(var(--wt-space-1) * 1.5);
    margin-inline: calc(-1 * var(--wt-space-2));
  }

  @media (height > 480px), (orientation: portrait) {
    wt-amount-block:has([data-quiet-pay-breakdown])
      + .quiet-pay-controls:has(> [data-pay-way]:first-child) {
      padding-block-start: var(--wt-space-1);
    }
  }

  @media ${unsafeCSS(PAY_PHONE)} {
    :where([data-quiet-pay][data-crowded]) .quiet-pay-content > wt-amount-block {
      padding-block: var(--wt-space-2) var(--wt-space-1);
    }

    :where([data-quiet-pay][data-crowded]) .quiet-pay-controls {
      padding-block: var(--wt-space-2);
    }

    :where([data-quiet-pay][data-crowded]) .quiet-pay-ways {
      gap: var(--wt-space-1);
    }

    :where([data-quiet-pay][data-crowded]) .quiet-pay-footer wt-foot-button-bar {
      --wt-foot-padding-bottom: var(--wt-space-2);
    }
  }
`;

export const quietTipStyles = css`
  [data-quiet-pay-tip] {
    --wt-action-border-color: transparent;
  }

  [data-quiet-pay-breakdown] wt-button::part(button) {
    min-inline-size: var(--wt-stepper-button-width);
    min-block-size: var(--wt-stepper-button-width);
    padding: 0;
    font-size: var(--wt-font-size-md);
    color: var(--wt-color-primary-text);
  }

  [data-quiet-pay-tip][disabled]::part(button) {
    color: var(--wt-color-text-muted);
  }
`;

export const quietPayStyles = [quietPanelStyles, quietTipStyles];

export function quietPay(panel: {
  title: string;
  /** Drawn in place of the plain title, for a title with a badge beside it. */
  titleWithBadge?: TemplateResult | typeof nothing;
  subtitle: string;
  equipment?: TemplateResult;
  back: string;
  wrapBack: boolean;
  close: () => void;
  /** Passing the fit controller's state makes this panel eligible for the spacing fit. */
  crowded?: boolean;
  amount?: string | TemplateResult;
  amountLabel?: string;
  amountMuted?: boolean;
  /** Drawn above the amount. */
  above?: TemplateResult | typeof nothing;
  breakdown?: TemplateResult | typeof nothing;
  belowAmount?: TemplateResult | typeof nothing;
  shares?: TemplateResult;
  body?: TemplateResult;
  actions: TemplateResult;
}): TemplateResult {
  return html`<wt-full-screen-panel
    data-quiet-pay
    ?data-fit-pay=${panel.crowded !== undefined}
    ?data-crowded=${panel.crowded}
    .bodyLabel=${panel.title}
  >
    <wt-top-bar
      slot="header"
      .heading=${panel.title}
      .subtitle=${panel.subtitle}
      .backLabel=${panel.back}
      ?data-wrap-back=${panel.wrapBack}
      @wt-back=${panel.close}
    >
      ${panel.titleWithBadge ?? nothing} ${panel.equipment ?? nothing}
    </wt-top-bar>
    <div class="quiet-pay-content">
      ${panel.above ?? nothing}
      <wt-amount-block ?hidden=${panel.amount === undefined}>
        <span slot="label">${panel.amountLabel ?? t("bill_pay.quiet_amount")}</span>
        ${typeof panel.amount === "string" ? html`<span data-quiet-pay-amount ?data-muted=${panel.amountMuted}>${panel.amount}</span>` : panel.amount}
        ${panel.breakdown ?? nothing}
      </wt-amount-block>
      ${panel.belowAmount && panel.belowAmount !== nothing ? html`<div class="beside-receipt">${panel.belowAmount}</div>` : nothing}
      ${panel.shares ?? nothing}
      ${panel.body ? html`<div class="quiet-pay-controls">${panel.body}</div>` : nothing}
    </div>
    <div class="quiet-pay-footer" slot="footer">${panel.actions}</div>
  </wt-full-screen-panel>`;
}

export function secondCardPay(
  pay: {
    billName: string;
    busy: boolean;
    boxOffline: boolean;
    takesCash: boolean;
    openingBack: string;
    tableName: string;
  },
  charged: string | null | undefined,
  equipment: TemplateResult,
  payments: TemplateResult | typeof nothing,
  question: TemplateResult,
  back: () => void,
  cash: () => void,
): TemplateResult {
  return quietPay({
    title: t("action.pay"),
    subtitle: pay.billName,
    back: pay.openingBack || pay.tableName || t("action.back"),
    wrapBack: pay.openingBack !== "",
    close: back,
    equipment,
    amount: charged ? formatMoney(charged, currentLocale()) : undefined,
    body: html`${payments}`,
    actions: html`${footLine(t("deferred_close.payment_unconfirmed"))} ${question}
    ${pay.takesCash ? quietTenderActions("", pay.busy, false, { offline: pay.boxOffline, cash: { run: cash } }) : nothing}`,
  });
}

export function quietZeroPay(
  view: {
    boxOffline: boolean;
    counterZoneName: string;
    busy: boolean;
    refusal: PayRefusal | null;
    checkTimeOffered: boolean;
  },
  confirm: () => Promise<void>,
  amount: string,
  close: () => void,
): TemplateResult {
  const { counterZoneName, busy, refusal, checkTimeOffered } = view;
  return quietPay({
    title: t("action.pay"),
    subtitle: counterZoneName,
    back: t("tab.counter"),
    wrapBack: false,
    close,
    amount,
    breakdown: html`<span slot="breakdown">${t("bill_pay.zero_menu_amount")}</span>`,
    actions: html`<wt-foot-button-bar>
      ${footLine(
        refusal === null
          ? ""
          : refusalText(refusal, { checkTime: checkTimeOffered, billPayment: true }),
        recoveryLink(refusal),
      )}
      <wt-button
        variant="primary"
        .loading=${busy}
        .disabled=${busy || view.boxOffline}
        @click=${() => void confirm()}
        ${ignoreEarlyPress()}
        >${t("action.confirm_payment")}</wt-button
      >
    </wt-foot-button-bar>`,
  });
}

interface QuietTenderAction {
  run: (event: Event) => void;
  disabled?: boolean;
  primary?: boolean;
  /** Why the button is greyed out; it still answers a tap, so `run` must start nothing. */
  unavailable?: string;
}

export function quietTenderActions(
  amount: string,
  busy: boolean,
  row: boolean,
  {
    offline,
    card,
    cash,
    tip,
    manual,
    defer,
    message,
  }: {
    offline?: boolean;
    /** `checkAgain`: the card already sent has no known outcome. */
    card?: QuietTenderAction & { retry: boolean; checkAgain?: boolean };
    cash?: QuietTenderAction;
    tip?: QuietTenderAction & { available: string };
    manual?: QuietTenderAction;
    defer?: TemplateResult | typeof nothing;
    /** A `wt-form-actions` with `slot="message"`, drawn in the foot above the buttons. */
    message?: TemplateResult;
  },
): TemplateResult {
  const cardIcon = busy ? nothing : html`<wt-icon name="pay-card"></wt-icon>`;
  const manualButton =
    manual === undefined
      ? nothing
      : html`<wt-button
          data-quiet-pay-manual
          slot=${manual.primary ? nothing : "link"}
          variant=${manual.primary ? "primary" : "ghost"}
          .loading=${busy && manual.primary === true}
          .disabled=${busy || offline || manual.disabled === true}
          .unavailable=${manual.unavailable !== undefined}
          aria-description=${manual.unavailable ?? nothing}
          @click=${manual.run}
          >${manual.primary ? cardIcon : nothing}${t(
            manual.primary ? "tender.card" : "bill_pay.method_other_terminal",
          )}</wt-button
        >`;
  const main = html`${
    card === undefined
      ? nothing
      : keyed(
          card.checkAgain === true,
          html`<wt-button
            data-quiet-pay-card
            variant="primary"
            ${ignoreEarlyPress()}
            .loading=${busy}
            .disabled=${busy || (offline && !card.checkAgain) || card.disabled === true}
            .unavailable=${card.unavailable !== undefined}
            aria-description=${card.unavailable ?? nothing}
            @click=${card.run}
            >${card.checkAgain ? nothing : cardIcon}${
              card.retry
                ? t("bill_pay.retry")
                : card.checkAgain
                  ? t("bill_pay.recheck")
                  : fill(t("bill_pay.charge_on_reader"), { amount })
            }</wt-button
          >`,
        )
  }${manual?.primary ? manualButton : nothing}`;
  const cashButton =
    cash === undefined
      ? nothing
      : html`<wt-button
          data-quiet-pay-cash
          variant=${cash.primary ? "primary" : "secondary"}
          .disabled=${busy || offline || cash.disabled === true}
          .unavailable=${cash.unavailable !== undefined}
          aria-description=${cash.unavailable ?? nothing}
          @click=${cash.run}
          >${t("tender.cash")}</wt-button
        >`;
  const secondary = !tip
    ? cashButton
    : html`<div class="pay-tip-actions">
        ${cashButton}
        <wt-button
          data-quiet-pay-use-tip
          variant="secondary"
          .disabled=${busy || offline || tip.disabled === true}
          @click=${tip.run}
          ><span
            >${t("bill_pay.way_tip")}<small
              >${fill(t(Number(tip.available) === 1 ? "bill_pay.tip_available_one" : "bill_pay.tip_available"), { amount: formatMoney(tip.available, currentLocale()) })}</small
            ></span
          ></wt-button
        >
      </div>`;
  return html`<wt-foot-button-bar layout=${row ? "row" : nothing}
    >${message ?? nothing}${mainLast(row, main, secondary)}${
      (defer && defer !== nothing) || (defer !== undefined && manual && !manual.primary)
        ? html`<div slot="link" class="pay-links">
            ${manual?.primary ? nothing : manualButton}${defer}
          </div>`
        : manual?.primary
          ? nothing
          : manualButton
    }</wt-foot-button-bar
  >`;
}

export function quietWays(
  selected: PayChoice["kind"],
  itemsBarred: StringKey | null,
  busy: boolean,
  wholeAmount: string | undefined,
  choose: (way: PayChoice["kind"]) => void,
): TemplateResult {
  return html`<fieldset
    class="choice"
    data-pay-way
    aria-describedby=${itemsBarred === null ? nothing : "items-reason"}
  >
    <legend class="help-anchor">
      <span class="quiet-pay-ways-label">${t("bill_pay.way")}</span>
      ${helpBadge("help.payment", t("action.pay"), { guide: "table-service.pay-window" })}
    </legend>
    <div class="quiet-pay-ways">
      ${payWays.map(({ way, label }) => {
        const disabled = busy || (way === "items" && itemsBarred !== null);
        return html`<wt-choice-tile
          data-quiet-pay-way=${way}
          check-position="start"
          .label=${t(label)}
          .hint=${way === "whole" ? (wholeAmount ?? t("bill_pay.way_whole_hint")) : ""}
          .selected=${selected === way}
          .disabled=${disabled}
          @click=${disabled ? nothing : () => choose(way)}
        ></wt-choice-tile>`;
      })}
    </div>
    ${itemsBarred === null ? nothing : html`<p class="way-reason" id="items-reason" data-pay-items-reason>${t(itemsBarred)}</p>`}
  </fieldset>`;
}

export function quietTipBreakdown({
  showTip,
  amount,
  wording = "bill_pay.quiet_breakdown",
  tip,
  busy,
  expanded,
  edit,
  remove = false,
}: {
  showTip: boolean;
  amount: string;
  wording?:
    "bill_pay.quiet_breakdown" | "bill_pay.quiet_breakdown_share" | "bill_pay.items_breakdown";
  tip?: string;
  busy: boolean;
  expanded: boolean;
  edit: () => void;
  remove?: boolean;
}): TemplateResult | typeof nothing {
  if (!showTip) return nothing;
  return html`<div slot="breakdown" data-quiet-pay-breakdown>
    ${tip === undefined ? nothing : html`<span>${fill(t(wording), { amount, tip })}</span>`}
    <wt-button
      variant="ghost"
      data-quiet-pay-tip
      .ariaExpanded=${remove ? null : String(expanded)}
      .disabled=${busy}
      @click=${edit}
      >${t(remove ? "bill_pay.remove_tip" : tip === undefined ? "bill_pay.quiet_tip" : "bill_pay.quiet_edit_tip")}</wt-button
    >
  </div>`;
}
