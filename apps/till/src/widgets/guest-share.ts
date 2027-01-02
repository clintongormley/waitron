import { css, html, nothing, type TemplateResult } from "lit";
import type { GuestBillLabels } from "@waitron/country";
import { formatMoney } from "@waitron/shared";
import "@waitron/ui/src/components/wt-amount-block.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { fill } from "../i18n/t.js";
import type { GuestTipPart } from "../state/agreed-tip.js";
import { moneyPlus } from "../state/bill-payment.js";
import type { GuestBillView } from "../state/guest-bill.js";
import { chosenGuestTip, customGuestTip } from "../state/guest-tip.js";
import { dotPartStyles, dotParts } from "@waitron/ui/src/dot-parts.js";

/** One guest's share of a bill: their place where it is split equally, or `items` where it is the
 * dishes they pay for. */
export type GuestShare = {
  /** Null while the share is not known. */
  amount: string | null;
  /** The tip the screen opens with already chosen, and the one Back hands back. */
  opens: GuestTipPart | null;
  /** Whether the guest has a tip already, which this screen is to change. */
  changes?: boolean;
} & (
  { guest: number; guests: number; items?: never } | { items: true; guest?: never; guests?: never }
);

/** A choice of tip: a percentage, or `custom`, what `typed` is above the bill or share. */
export interface GuestTipChoice {
  tip: number | "custom" | null;
  typed: string;
}

/** The tip handed back, with the percentage it was chosen as, or null for a typed amount. */
export interface GuestTipDone {
  amount: string;
  percent: number | null;
}

export function openingChoice({ amount, opens }: GuestShare): GuestTipChoice {
  if (opens === null) return { tip: null, typed: "" };
  if ("percent" in opens) return { tip: opens.percent, typed: "" };
  return { tip: "custom", typed: amount === null ? "" : moneyPlus(amount, opens.tip) };
}

/** What a choice on `total` hands back, null while it comes to no tip or `total` is unknown. */
export function choiceDone(
  total: string | null,
  { tip, typed }: GuestTipChoice,
): GuestTipDone | null {
  const percent = tip === "custom" ? null : tip;
  const amount =
    tip === "custom" ? (customGuestTip(total, typed)?.tip ?? null) : chosenGuestTip(total, percent);
  return amount === null ? null : { amount, percent };
}

/** The custom amount's words, said of the guest's share in place of the bill. */
export function shareLabels(labels: GuestBillLabels): GuestBillLabels {
  return {
    ...labels,
    customOnBill: labels.customOnShare,
    customBill: labels.customShareBill,
    customShort: labels.customShareShort,
  };
}

const stackedRateStyles = css`
  .share wt-choice-tile::part(button) {
    --wt-share-tile-padding: var(--wt-space-3);
    padding-inline: calc(var(--wt-share-tile-padding) - var(--wt-choice-border-width));
  }
  .share [data-guest-tip]::part(button) {
    flex-wrap: wrap;
    align-content: center;
    row-gap: 0;
  }
  .share [data-guest-tip]::part(hint) {
    flex: 0 0 100%;
    max-inline-size: none;
    margin-inline-start: 0;
    text-align: start;
  }
`;

export const guestShareStyles = css`
  ${dotPartStyles}
  h2.share-heading {
    font-size: calc(var(--wt-font-size-xl) + var(--wt-space-1) / 2);
  }
  :is(.share, .ask) wt-amount-block {
    padding-block-start: calc(var(--wt-space-5) + var(--wt-space-1) / 2);
  }
  :is(.share, .ask) wt-placeholder {
    inline-size: calc(var(--wt-space-6) * 4);
    block-size: 1lh;
    margin-inline: auto;
  }
  .share .tips:has([data-guest-tip]:nth-of-type(4)) {
    grid-auto-flow: row;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .share-tip {
    margin: 0;
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2) var(--wt-space-4)
      calc(var(--wt-space-1) / 2);
    text-align: center;
    font-size: var(--wt-font-size-md);
    color: var(--wt-color-text-muted);
  }
  .share [data-guest-custom]::part(button) {
    padding-inline: calc(var(--wt-space-3) - var(--wt-choice-border-width));
    display: grid;
    grid-auto-flow: column;
    justify-content: center;
    text-align: center;
  }
  /* On two lines, its letters' tails would come too close to the border. */
  .share [data-guest-custom]::part(label) {
    padding-block: calc(var(--wt-space-1) * 5 / 4);
    line-height: 1.05;
  }
  /* Compact (PanelKeysFit) gives up space, never a size of type. A phone held sideways keeps the
     full space. */
  @media (min-height: 480.02px) {
    [data-guest-share-step][data-compact] .heading {
      padding-block: calc(var(--wt-space-1) + var(--wt-space-1) / 2) var(--wt-space-1);
    }
    [data-guest-share-step][data-compact] h2.share-heading {
      line-height: 1.2;
    }
    [data-guest-share-step][data-compact] .share wt-amount-block {
      padding-block: var(--wt-space-1);
    }
    [data-guest-share-step][data-compact] .share-tip {
      padding-block-start: var(--wt-space-3);
    }
    [data-guest-share-step][data-compact] .share .tips {
      gap: calc(var(--wt-space-1) + var(--wt-space-1) / 2);
      padding-block: calc(var(--wt-space-1) * 3 / 4);
    }
    [data-guest-share-step][data-compact] .share wt-choice-tile::part(button) {
      min-block-size: calc(var(--wt-tap-min) + var(--wt-space-3));
    }
  }
  /* Crowded (PanelKeysFit): the tiles still end under the foot. The venue's name goes, and the tiles
     take the smallest height that can be tapped. */
  [data-guest-share-step][data-crowded] .venue {
    display: none;
  }
  [data-guest-share-step][data-crowded] .heading {
    padding-block: calc(var(--wt-space-1) / 2);
  }
  [data-guest-share-step][data-crowded] :is(.share wt-amount-block, .share-tip) {
    padding-block: 0;
  }
  [data-guest-share-step][data-crowded] .share .tips {
    gap: var(--wt-space-1);
    padding-block: calc(var(--wt-space-1) / 2);
  }
  [data-guest-share-step][data-crowded] .share wt-choice-tile::part(button) {
    min-block-size: var(--wt-tap-min);
    padding-inline: calc(
      var(--wt-share-tile-padding, var(--wt-space-3)) - var(--wt-choice-border-width)
    );
  }
  [data-guest-share-step][data-crowded] .share [data-guest-tip]::part(label) {
    line-height: 1.2;
  }
  /* Upright, the share fills the body. Of any height to spare, a little stays under the last tile and
     the rest is halved above the amount and above the tips. Where the tips still do not fit (tight),
     the line under the heading keeps to two lines, aligned to its bottom: the table's name takes a
     line of its own, cut to one line, and where the guest and the bill need both lines the name is
     pushed out of sight above them. */
  :where(wt-full-screen-panel:not([data-guest-wide])) {
    &[data-guest-share-step]:has([data-guest-tip]:nth-of-type(4)) {
      ${stackedRateStyles}
    }
    &[data-guest-share-step]:not([data-crowded]) {
      @container (min-width: 23em) {
        ${stackedRateStyles}
      }
    }
    &[data-guest-share-step][data-tight] .when {
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      max-block-size: 2lh;
      overflow: hidden;
      container-type: inline-size;
    }
    &[data-guest-share-step][data-tight] [data-guest-table] {
      display: block;
      inline-size: 100cqi;
      white-space: nowrap;
      /* Not hidden: with hidden, the name's line is drawn taller than the others and its top is cut. */
      overflow: clip;
      text-overflow: ellipsis;
    }
    &[data-guest-share-step][data-tight] [data-guest-table] + .dot {
      display: none;
    }
    .share-tip {
      border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
    }
    .share-tips {
      font-size: var(--wt-font-size-md);
      container-type: inline-size;
      background: var(--wt-color-surface);
    }
    &[data-guest-share-step] wt-foot-button-bar::part(footer) {
      border-block-start: none;
      padding-block-start: 0;
    }
    &[data-guest-share-step][data-compact] wt-foot-button-bar::part(footer) {
      padding-block-start: var(--wt-space-1);
    }
    .share:not(.inline-bill) {
      display: flex;
      flex-direction: column;
      min-block-size: 100%;
    }
    .share:not(.inline-bill) .share-tips {
      margin-block-start: auto;
    }
    @container (min-width: 23em) {
      .share .tips {
        grid-auto-flow: column;
        grid-auto-columns: minmax(0, 1fr);
      }
    }
    &[data-guest-share-step]::part(body) {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
    }
    &[data-guest-share-step][data-crowded] .share:not(.inline-bill) > div {
      margin-block-start: auto;
    }
    &[data-guest-share-step][data-crowded] .share:not(.inline-bill)::after {
      content: "";
      background: var(--wt-color-surface);
      flex: 1;
      max-block-size: var(--wt-space-2);
    }
  }
  /* Sideways, the share sits beside its tips: the percentages across, each over its amount, and
     Other amount in a row of its own, so that its words keep room beside a typed tip. */
  :where([data-guest-wide]) {
    ${stackedRateStyles}
    &[data-guest-share-step] {
      container-type: inline-size;
      /* Large text needs room for three currency amounts without splitting their words. */
      --wt-tip-column: clamp(50cqi, 22 * var(--wt-font-size-md), 60cqi);
    }
    &[data-guest-share-step]::part(body) {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
    }
    .share {
      display: grid;
      min-block-size: 100%;
      grid-template-columns: minmax(0, 1fr) var(--wt-tip-column);
    }
    .share wt-choice-tile::part(button) {
      --wt-share-tile-padding: var(--wt-space-2);
    }
    .share-tips {
      align-self: end;
    }
    &[data-guest-share-step] wt-foot-button-bar [data-guest-done] {
      flex: 0 0 calc(var(--wt-tip-column) - 2 * var(--wt-space-4));
      margin-inline-start: auto;
    }
    &[data-guest-share-step] wt-foot-button-bar [data-guest-tip-back] {
      flex: 1 1 0;
    }
  }
`;

export function guestShareHeading(
  labels: GuestBillLabels,
  view: Pick<GuestBillView, "venueName" | "table" | "total">,
  share: GuestShare,
  language: string,
): TemplateResult {
  // While the bill's total is unknown, its part of the line is left out.
  const parts = (share.items ? labels.itemsLine : labels.shareLine)
    .split(" · ")
    .filter((part) => view.total !== null || !part.includes("{amount}"));
  const words = {
    table: view.table,
    guest: String(share.guest),
    guests: String(share.guests),
    amount: view.total === null ? "" : formatMoney(view.total, language),
  };
  return html`<p class="venue" data-guest-venue>${view.venueName}</p>
    <h2 id="guest-bill-heading" class="share-heading" tabindex="-1">${labels.shareHeading}</h2>
    <p class="when" data-guest-when>
      <span
        >${dotParts(
          parts.map((part) =>
            part.includes("{table}")
              ? html`<span data-guest-table>${fill(part, words)}</span>`
              : fill(part, words),
          ),
        )}</span
      >
    </p>`;
}

/** The amount, large, over its tips. `heading` is drawn above it on a phone held sideways. */
export function guestShareBody(
  labels: GuestBillLabels,
  amount: string | null,
  language: string,
  heading: TemplateResult | typeof nothing,
  tips: TemplateResult | typeof nothing,
): TemplateResult {
  return html`<div class=${tips === nothing ? "ask" : "share"} lang=${language}>
    <div>
      ${heading}
      <wt-amount-block
        >${
          amount === null ? html`<wt-placeholder></wt-placeholder>` : formatMoney(amount, language)
        }</wt-amount-block
      >
    </div>
    ${tips === nothing ? nothing : html`<div class="share-tips">${guestTipTiles(labels, tips)}</div>`}
  </div>`;
}

export function guestTipTiles(labels: GuestBillLabels, tips: TemplateResult): TemplateResult {
  return html`<p id="tip-question" class="share-tip" data-guest-share-tip>${labels.leaveTip}</p>
    <div role="group" aria-labelledby="tip-question">${tips}</div>`;
}
