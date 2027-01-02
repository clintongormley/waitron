import { css, html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { formatMoney, formatPercent, guestTipOptions, type GuestTipOption } from "@waitron/shared";
import "../components/wt-choice-tile.js";
/** A chosen Other amount stays selected while its tip is unknown. Its amount appears at the end of
 * the tile once the total is known. With `unanswered`, the pill for no tip is not shown as chosen. */
export function guestTipChoices(
  labels: { customAmount: string },
  total: string | null,
  rates: readonly string[],
  agreed: number | null,
  language: string,
  choose: (percent: number) => void,
  custom: () => void,
  typedTip: { amount: string | null } | null = null,
  pills?: { label: string; choose: () => void; unanswered?: boolean },
): TemplateResult {
  const variant = pills ? "pill" : "tile";
  const size = pills ? "default" : "large";
  const money = (amount: string | null) =>
    pills || amount === null ? "" : formatMoney(amount, language);
  const tile = ({ percent, amount }: GuestTipOption) =>
    html`<wt-choice-tile
      variant=${variant}
      size=${size}
      check-position=${percent === agreed ? "hidden" : "none"}
      data-guest-tip=${percent}
      .label=${formatPercent(percent, language)}
      .hint=${money(amount)}
      .selected=${percent === agreed}
      ?disabled=${total === null}
      @click=${() => choose(percent)}
    ></wt-choice-tile>`;
  const options = guestTipOptions(total, rates, agreed);
  const percentages = repeat(options, ({ percent }) => percent, tile);
  const other = html` <wt-choice-tile
    variant=${variant}
    size=${size}
    check-position=${typedTip === null ? "none" : "hidden"}
    data-guest-custom
    .label=${labels.customAmount}
    .hint=${money(typedTip?.amount ?? null)}
    .selected=${typedTip !== null}
    ?disabled=${total === null}
    @click=${custom}
  ></wt-choice-tile>`;
  if (pills)
    return html`<wt-choice-tile
        variant="pill"
        .label=${pills.label}
        .selected=${agreed === null && typedTip === null && !pills.unanswered}
        @click=${pills.choose}
      ></wt-choice-tile
      >${percentages}${other}`;
  return html`${options.length ? html`<div class="tips" lang=${language}>${percentages}</div>` : nothing}
    <div class="tips" lang=${language}>${other}</div>`;
}

// A second tap can land on a choice that replaced the question at the same spot.
export const guestTipStyles = css`
  @keyframes open-tip-choices {
    from {
      pointer-events: none;
    }
    to {
      pointer-events: auto;
    }
  }
  .tips wt-choice-tile,
  wt-full-screen-panel:has(.tips) [data-guest-done] {
    animation: open-tip-choices 0.4s step-end;
  }
`;
