import { css, html, nothing, type TemplateResult } from "lit";
import type { GuestBillLabels } from "@waitron/country";
import { formatMoney, formatPercent } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import { fill } from "../i18n/t.js";
import {
  guestTipDone,
  guestTipOptions,
  type GuestTipOption,
  type GuestTipPercent,
} from "../state/guest-tip.js";

export interface GuestTipChosen {
  percent: GuestTipPercent;
  amount: string;
}

export const guestTipStyles = css`
  .tips {
    display: grid;
    gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    padding: var(--wt-space-2) var(--wt-space-4);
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
  total: string | null,
  chosen: GuestTipPercent | null,
  language: string,
  choose: (percent: GuestTipPercent) => void,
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
  return html`<div class="tips" lang=${language}>${guestTipOptions(total).map(tile)}</div>`;
}

export function guestTipFoot(
  labels: GuestBillLabels,
  total: string | null,
  chosen: GuestTipPercent | null,
  done: () => void,
  back: () => void,
): TemplateResult {
  return html`<wt-button
      variant="primary"
      data-guest-tip-done
      ?disabled=${!guestTipDone(total, chosen)}
      @click=${done}
      >${labels.tipDone}</wt-button
    >
    <wt-button variant="secondary" data-guest-tip-back @click=${back}
      >${labels.tipBack}</wt-button
    >`;
}
