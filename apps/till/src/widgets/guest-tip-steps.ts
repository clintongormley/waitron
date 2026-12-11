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
  customGuestShort,
  guestTipOptions,
  type GuestTipOption,
  type GuestTipPercent,
} from "../state/guest-tip.js";
import {
  amountEntry,
  keypadAmountEntryStyles,
  sidewaysAmountEntryStyles,
  typedAmountEntryStyles,
} from "./till-amount-entry.js";

export const guestTipStyles = css`
  /* Only where the screen is tall enough for the bigger heading to leave every key above the
     foot in every guest language. */
  @media (min-height: 820px) {
    h2.tip-heading {
      font-size: calc(var(--wt-font-size-xl) + var(--wt-space-1));
    }
  }
  .tips {
    display: grid;
    gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    padding: var(--wt-space-2) var(--wt-space-4);
  }
  ${typedAmountEntryStyles}
  ${keypadAmountEntryStyles(".custom")}
  .custom wt-price-input {
    margin: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-4) 0;
    --wt-guest-message-line: calc(1.5 * var(--wt-font-size-sm));
    /* A line is kept for the below-bill message, so what lies under the field stays put when a
       one-line message appears; a longer one pushes it down by its extra lines. */
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(calc(var(--wt-space-1) + var(--wt-guest-message-line)), auto);
  }
  .custom wt-price-input::part(error) {
    line-height: var(--wt-guest-message-line);
  }
  .custom-row {
    display: flex;
    justify-content: space-between;
    gap: var(--wt-space-2);
    padding: var(--wt-space-2) calc(var(--wt-space-4) + var(--wt-space-1));
    font-size: var(--wt-menu-row-label-size);
    color: var(--wt-color-text-muted);
    font-variant-numeric: tabular-nums;
  }
  .custom-row b {
    color: var(--wt-color-text);
  }
  .custom till-numeric-pad {
    padding: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-3);
  }
  /* The compact keys sit where the full-size keys do, lined up with the field. */
  .custom till-numeric-pad[compact] {
    max-inline-size: none;
  }
  /* With compact keys, cut the space above the field to its focus ring's width (the ring is drawn
     outside the field, and the scrolling body would cut it off), and drop the row's margins and the
     keypad's top padding, to make room for the line kept for the message. */
  .custom[data-compact] wt-price-input {
    margin-block-start: var(--wt-field-line-width-active);
  }
  .custom[data-compact] .custom-row {
    margin-block: 0;
  }
  .custom[data-compact] till-numeric-pad {
    padding-block-start: 0;
  }
  /* Crowded (PanelKeysFit): with compact keys, the last keys still end under the foot. The line
     under the heading goes, the Bill row still showing the bill. */
  [data-guest-custom-step][data-crowded] .heading {
    padding-block-start: calc(var(--wt-space-1) + var(--wt-space-1) / 2);
  }
  [data-guest-custom-step][data-crowded] h2.tip-heading {
    line-height: 1.2;
  }
  [data-guest-custom-step][data-crowded] .when[data-guest-custom-bill] {
    display: none;
  }
  [data-guest-custom-step][data-crowded] .custom-row {
    padding-block: calc(var(--wt-space-1) / 2);
  }
  [data-guest-custom-step][data-crowded] .custom till-numeric-pad {
    --wt-till-keypad-row-height: var(--wt-tap-min);
    --wt-till-keypad-gap: var(--wt-space-1);
  }
  ${sidewaysAmountEntryStyles(".custom", ".custom-entry")}
  /* Bill over Tip under the field, in its column, in every language; a figure too long for its
     line wraps to the line's end. */
  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .custom-entry {
      grid-template-rows: auto 1fr;
    }
    .custom .custom-entry wt-price-input {
      margin-block-start: 0;
    }
    .custom-row {
      grid-column: 1;
      flex-direction: column;
      gap: var(--wt-space-1);
      padding-inline: 0;
    }
    .custom-row > span {
      display: flex;
      flex-wrap: wrap;
      column-gap: var(--wt-space-2);
    }
    .custom-row > span > :last-child {
      margin-inline-start: auto;
    }
    .custom .custom-entry till-numeric-pad {
      grid-column: 2;
      grid-row: 1 / span 2;
      padding-inline: 0;
    }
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

/** The heading of step 2, the percentages, or with `custom` of step 3, the custom amount. */
export function guestTipHeading(
  labels: GuestBillLabels,
  total: string | null,
  language: string,
  custom: boolean,
): TemplateResult {
  const heading = custom ? labels.customHeading : labels.tipHeading;
  return html`<h2 id="guest-bill-heading" class="tip-heading" tabindex="-1">${heading}</h2>
    ${
      total === null
        ? nothing
        : html`<p class="when" ?data-guest-tip-bill=${!custom} ?data-guest-custom-bill=${custom}>
            ${fill(custom ? labels.customOnBill : labels.tipOnBill, {
              amount: formatMoney(total, language),
            })}
          </p>`
    }`;
}

/** The percentages of `total`, then Custom amount, which is drawn chosen, its tip at its end, while
 * `typedTip` holds one; the tip itself is null while `total` is unknown. */
export function guestTipChoices(
  labels: GuestBillLabels,
  total: string | null,
  chosen: GuestTipPercent | null,
  language: string,
  choose: (percent: GuestTipPercent) => void,
  custom: () => void,
  typedTip: { amount: string | null } | null = null,
): TemplateResult {
  const money = (amount: string | null) => (amount === null ? "" : formatMoney(amount, language));
  const tile = ({ percent, amount }: GuestTipOption) =>
    html`<wt-choice-tile
      size="large"
      check-position="hidden"
      data-guest-tip=${percent}
      .label=${formatPercent(percent, language)}
      .hint=${money(amount)}
      .selected=${percent === chosen}
      @click=${() => choose(percent)}
    ></wt-choice-tile>`;
  return html`<div class="tips" lang=${language}>
      ${repeat(guestTipOptions(total), ({ percent }) => percent, tile)}
    </div>
    <div class="tips" lang=${language}>
      <wt-choice-tile
        size="large"
        check-position=${typedTip === null ? "none" : "hidden"}
        data-guest-custom
        .label=${labels.customAmount}
        .hint=${money(typedTip?.amount ?? null)}
        .selected=${typedTip !== null}
        @click=${custom}
      ></wt-choice-tile>
    </div>`;
}

export interface GuestCustomEntry {
  labels: GuestBillLabels;
  total: string | null;
  /** The total typed, in the dot-decimal form the field and keypad hand back, or the field's own
   * text when that is not a number. */
  typed: string;
  /** The tip above the bill that `typed` comes to, null while there is none. */
  tip: string | null;
  language: string;
  compact: boolean;
  /** The step's heading, in the half beside the field and keypad on a phone held sideways. */
  heading: TemplateResult | typeof nothing;
  /** Done's action, which Enter also takes; null while Done stays off. */
  done: (() => void) | null;
  type: (typed: string) => void;
}

/** Half of step 3's Bill and Tip row: the words before `{amount}`, then the figure and the words
 * after it, each in an element of its own so that a line can set the figure at its end. */
function rowHalf(words: string, figure: TemplateResult | string): TemplateResult {
  const [before, after = ""] = words.split("{amount}");
  return html`<span><span>${before}</span><span>${figure}${after}</span></span>`;
}

/** Step 3's field, Bill and Tip row and keypad. */
export function guestCustomEntry({
  labels,
  total,
  typed,
  tip,
  language,
  compact,
  heading,
  done,
  type,
}: GuestCustomEntry): TemplateResult {
  const invalid = !cashTyped(formatDecimalInput(typed, "en"));
  const entry = amountEntry({
    name: "guest-pays",
    label: labels.customPays,
    value: typed,
    error: invalid
      ? labels.customInvalid
      : customGuestShort(total, typed)
        ? labels.customShort
        : "",
    locale: language,
    compact,
    wideField: true,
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
  return html`<div class="custom" lang=${language} ?data-compact=${compact}>
    ${heading}
    <div class="custom-entry">
      ${entry.field}
      <p class="custom-row" data-guest-custom-row>
        ${total === null ? html`<span></span>` : rowHalf(labels.customBill, formatMoney(total, language))}
        ${rowHalf(labels.customTip, html`<b>${formatMoney(tip ?? "0.00", language)}</b>`)}
      </p>
      ${entry.pad}
    </div>
  </div>`;
}

/** The foot under a choice of tip: step 2's, step 3's or a guest's share's. `done` is null while Done
 * stays off; `other` is the second button's, which goes back or, on a share, hands back with no tip. */
export function guestTipFoot(
  labels: GuestBillLabels,
  done: (() => void) | null,
  other: () => void,
  step: "tip" | "custom" | "share",
  sideways: boolean,
): TemplateResult {
  const main = html`<wt-button
    variant=${done === null ? "secondary" : "primary"}
    data-guest-tip-done
    ?disabled=${done === null}
    @click=${done ?? nothing}
    >${labels.tipDone}</wt-button
  >`;
  const second = {
    tip: html`<wt-button variant="secondary" data-guest-tip-back @click=${other}
      >${labels.tipBack}</wt-button
    >`,
    custom: html`<wt-button variant="secondary" data-guest-custom-back @click=${other}
      >${labels.customBack}</wt-button
    >`,
    share: html`<wt-button variant="secondary" data-guest-done @click=${other}
      >${labels.noTip}</wt-button
    >`,
  };
  return mainLast(sideways, main, second[step]);
}
