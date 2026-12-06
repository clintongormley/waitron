import { css, html, type TemplateResult } from "lit";
import { t } from "../i18n/t.js";

export const readerSlipHintStyles = css`
  .reader-slip-hint {
    margin: calc(-1 * var(--wt-space-2)) 0 0;
    padding-inline-start: calc(var(--wt-tap-min) + var(--wt-space-3));
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;

/** The switch reads the same text to assistive technology, so this copy is hidden from it. */
export function readerSlipHint(): TemplateResult {
  return html`<p class="reader-slip-hint" data-test="reader-own-slip-hint" aria-hidden="true">
    ${t("payments.prints_own_slip_hint")}
  </p>`;
}
