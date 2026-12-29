import { type TemplateResult, css, html, nothing } from "lit";
import { formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";

/**
 * A pure render FUNCTION, not a custom element: it emits a fragment into the calling screen's own
 * shadow root, so it shares that screen's styles. The `.metric` CONTAINER layout is the screen's
 * concern, so each screen keeps its own `.metric { … }` rule; only the inner chrome
 * ({@link metricStyles}) is shared here.
 */
export function renderMetric(label: string, value: string, test: string): TemplateResult {
  return html`<div class="metric">
    <span class="label">${label}</span>
    <span class="value" data-test=${test}>${value}</span>
  </div>`;
}

/** What of the total above it an old box brought back that day, as one sentence in a metric's look. */
export function renderFromOldBox(amount: string | undefined, test: string) {
  if (!Number(amount)) return nothing;
  const words = t(Number(amount) < 0 ? "sales.old_box_changes" : "sales.old_box_sales");
  const [before, after] = words.split("{amount}");
  const value = formatMoney(amount!, currentLocale());
  return html`<div class="metric" data-test=${test}>
    <span
      ><span class="label">${before}</span><span class="value">${value}</span
      ><span class="label">${after}</span></span
    >
  </div>`;
}

export const metricStyles = css`
  .metric .label {
    color: var(--wt-color-text-muted);
  }
  .metric .value {
    font-weight: var(--wt-font-weight-bold);
  }
`;
