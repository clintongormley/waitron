import { css, html, nothing, type TemplateResult } from "lit";

/** The hint sits under the switch's label: past the control (--wt-tap-min wide) and its gap,
 * pulled up into the label's tap-height row. */
export const switchHintStyles = css`
  .switch-with-hint {
    display: grid;
  }
  .switch-hint {
    margin: calc(-1 * var(--wt-space-3)) 0 0;
    padding-inline-start: calc(var(--wt-tap-min) + var(--wt-space-3));
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;

/** `control` is a `wt-switch` given the same text as its `description`, which reads it to
 * assistive technology, so the drawn copy is hidden from it. */
export function switchWithHint(
  control: TemplateResult,
  hint: string,
  dataTest?: string,
): TemplateResult {
  return html`<div class="switch-with-hint">
    ${control}
    <p class="switch-hint" data-test=${dataTest ?? nothing} aria-hidden="true">${hint}</p>
  </div>`;
}
