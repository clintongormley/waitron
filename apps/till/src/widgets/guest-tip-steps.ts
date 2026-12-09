import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import type { GuestBillLabels } from "@waitron/country";
import { formatMoney, formatPercent } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import { fill } from "../i18n/t.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { mainLast } from "./sideways-foot.js";
import { guestTipOptions, type GuestTipOption, type GuestTipPercent } from "../state/guest-tip.js";

export const guestTipStyles = css`
  .tips {
    display: grid;
    gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    padding: var(--wt-space-2) var(--wt-space-4);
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
  return html`<div class="tips" lang=${language}>
    ${repeat(guestTipOptions(total), ({ percent }) => percent, tile)}
  </div>`;
}

/** `tip` is the tip Done hands over, null while there is none, which keeps Done off. */
export function guestTipFoot(
  labels: GuestBillLabels,
  tip: string | null,
  done: (tip: string) => void,
  back: () => void,
  sideways: boolean,
): TemplateResult {
  const main = html`<wt-button
    variant=${tip === null ? "secondary" : "primary"}
    data-guest-tip-done
    ?disabled=${tip === null}
    @click=${tip === null ? nothing : () => done(tip)}
    >${labels.tipDone}</wt-button
  >`;
  const other = html`<wt-button variant="secondary" data-guest-tip-back @click=${back}
    >${labels.tipBack}</wt-button
  >`;
  return mainLast(sideways, main, other);
}
