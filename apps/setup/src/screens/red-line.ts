import { css, html, nothing, type TemplateResult } from "lit";
import { dangerPanelIcon } from "@waitron/ui/src/danger-panel.js";

/** DESIGN.md's red line: the warning sign and a bold sentence in the danger colour. */
export const redLineStyles = css`
  .red-line {
    display: flex;
    gap: var(--wt-space-2);
    align-items: flex-start;
    font-size: var(--wt-space-4);
    font-weight: var(--wt-font-weight-bold);
    line-height: 1.35;
    text-wrap: pretty;
    color: var(--wt-color-danger);
  }
  .red-line-icon {
    flex: none;
    display: inline-flex;
    inline-size: calc(var(--wt-space-5) - var(--wt-space-1));
    block-size: calc(var(--wt-space-5) - var(--wt-space-1));
  }
  .red-line-icon svg {
    inline-size: 100%;
    block-size: 100%;
  }
`;

/** Not formMessage: that marks a form refusal (role="alert"); this line is part of the page. */
export function redLine(
  sentence: TemplateResult | string | null,
  opts: { id?: string; test: string },
): TemplateResult {
  return html`<p id=${opts.id ?? nothing} class="red-line" data-test=${opts.test}>
    <span class="red-line-icon">${dangerPanelIcon("warning")}</span><span>${sentence}</span>
  </p>`;
}
