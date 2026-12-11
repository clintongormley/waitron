import { css, html, nothing, type TemplateResult } from "lit";

export const kitchenExtraStyles = css`
  .dish-extras {
    display: flex;
    flex-direction: column;
    padding-inline-start: var(--wt-space-3);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;

export function kitchenExtraLine(label: string, detail: TemplateResult | typeof nothing = nothing) {
  return html`<span class="modifier">+ ${label}${detail}</span>`;
}
