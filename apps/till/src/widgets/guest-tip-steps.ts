import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import type { GuestBillLabels } from "@waitron/country";
import { formatMoney, formatPercent } from "@waitron/shared";
import { formatDecimalInput, submitOnEnter } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import { fill } from "../i18n/t.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { mainLast } from "./sideways-foot.js";
import { cashTyped } from "../state/cash-amounts.js";
import {
  customGuestTip,
  guestTipOptions,
  type GuestTipOption,
  type GuestTipPercent,
} from "../state/guest-tip.js";
import { amountEntry, typedAmountEntryStyles } from "./till-amount-entry.js";

export const guestTipStyles = css`
  .tips {
    display: grid;
    gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    padding: var(--wt-space-2) var(--wt-space-4);
  }
  ${typedAmountEntryStyles}
  .custom wt-price-input {
    margin: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-4) 0;
  }
  .custom wt-price-input[active]::part(field) {
    outline: var(--wt-focus-ring);
    outline-offset: 0;
  }
  .custom-row {
    display: flex;
    justify-content: space-between;
    gap: var(--wt-space-2);
    padding: var(--wt-space-2) calc(var(--wt-space-4) + var(--wt-space-1));
    font-size: var(--wt-font-size-md);
    color: var(--wt-color-text-muted);
    font-variant-numeric: tabular-nums;
  }
  .custom-row b {
    color: var(--wt-color-text);
  }
  .custom till-numeric-pad {
    --wt-till-keypad-gap: calc(var(--wt-space-2) - var(--wt-space-1) / 2);
    padding: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-3);
  }
  .custom till-numeric-pad::part(pad):focus-visible {
    outline: none;
  }
  /* Custom amount sits under the percentages, a row of its own when they go across. */
  .tips + .tips {
    padding-block-start: calc(var(--wt-space-1) / 2);
  }
  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .tips {
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
    }
  }
`;

export function guestTipHeading(
  labels: GuestBillLabels,
  total: string | null,
  language: string,
): TemplateResult {
  return html`<h2 id="guest-bill-heading" tabindex="-1">${labels.tipHeading}</h2>
    ${
      total === null
        ? nothing
        : html`<p class="when" data-guest-tip-bill>
            ${fill(labels.tipOnBill, { amount: formatMoney(total, language) })}
          </p>`
    }`;
}

export function guestTipChoices(
  labels: GuestBillLabels,
  total: string | null,
  chosen: GuestTipPercent | null,
  language: string,
  choose: (percent: GuestTipPercent) => void,
  custom: () => void,
): TemplateResult {
  const tile = ({ percent, amount }: GuestTipOption) =>
    html`<wt-choice-tile
      size="large"
      check-position="hidden"
      data-guest-tip=${percent}
      .label=${formatPercent(percent, language)}
      .hint=${amount === null ? "" : formatMoney(amount, language)}
      .selected=${percent === chosen}
      @click=${() => choose(percent)}
    ></wt-choice-tile>`;
  return html`<div class="tips" lang=${language}>
      ${repeat(guestTipOptions(total), ({ percent }) => percent, tile)}
    </div>
    <div class="tips" lang=${language}>
      <wt-choice-tile
        size="large"
        check-position="none"
        data-guest-custom
        .label=${labels.customAmount}
        @click=${custom}
      ></wt-choice-tile>
    </div>`;
}

export function guestCustomHeading(
  labels: GuestBillLabels,
  total: string | null,
  language: string,
): TemplateResult {
  return html`<h2 id="guest-bill-heading" tabindex="-1">${labels.customHeading}</h2>
    ${
      total === null
        ? nothing
        : html`<p class="when" data-guest-custom-bill>
            ${fill(labels.customOnBill, { amount: formatMoney(total, language) })}
          </p>`
    }`;
}

export interface GuestCustomEntry {
  labels: GuestBillLabels;
  total: string | null;
  /** The total typed, in the dot-decimal form the field and keypad hand back, or the field's own
   * text when that is not a number. */
  typed: string;
  language: string;
  compact: boolean;
  /** Done's action, which Enter also takes; null while Done stays off. */
  done: (() => void) | null;
  type: (typed: string) => void;
}

/** Step 3's field, Bill and Tip row and keypad. */
export function guestCustomEntry({
  labels,
  total,
  typed,
  language,
  compact,
  done,
  type,
}: GuestCustomEntry): TemplateResult {
  const invalid = !cashTyped(formatDecimalInput(typed, "en"));
  const entry = amountEntry({
    name: "guest-pays",
    label: labels.customPays,
    value: typed,
    error: invalid ? labels.customInvalid : "",
    locale: language,
    compact,
    active: true,
    change: (event) => {
      event.stopPropagation();
      const { value } = event.detail;
      // The keypad's keys stop at what an amount can hold; the field shows whatever was typed into it.
      if (
        (event.currentTarget as HTMLElement).localName === "wt-price-input" ||
        value.length < typed.length ||
        cashTyped(value)
      )
        type(value);
    },
    keydown: (event) => {
      const root = (event.currentTarget as HTMLElement).getRootNode() as ShadowRoot;
      submitOnEnter(event, root.querySelector("[data-guest-tip-done]"));
    },
    enter: () => done?.(),
  });
  const tip = formatMoney(customGuestTip(total, typed)?.tip ?? "0.00", language);
  const [before, after = ""] = labels.customTip.split("{amount}");
  return html`<div class="custom" lang=${language}>
    ${entry.field}
    <p class="custom-row" data-guest-custom-row>
      <span
        >${total === null ? nothing : fill(labels.customBill, { amount: formatMoney(total, language) })}</span
      >
      <span>${before}<b>${tip}</b>${after}</span>
    </p>
    ${entry.pad}
  </div>`;
}

/** The foot of steps 2 and 3: `done` is null while Done stays off. */
export function guestTipFoot(
  labels: GuestBillLabels,
  done: (() => void) | null,
  back: () => void,
  custom: boolean,
  sideways: boolean,
): TemplateResult {
  const main = html`<wt-button
    variant=${done === null ? "secondary" : "primary"}
    data-guest-tip-done
    ?disabled=${done === null}
    @click=${done ?? nothing}
    >${labels.tipDone}</wt-button
  >`;
  const other = custom
    ? html`<wt-button variant="secondary" data-guest-custom-back @click=${back}
        >${labels.customBack}</wt-button
      >`
    : html`<wt-button variant="secondary" data-guest-tip-back @click=${back}
        >${labels.tipBack}</wt-button
      >`;
  return mainLast(sideways, main, other);
}
