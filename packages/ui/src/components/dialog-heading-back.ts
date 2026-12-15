import { css, html } from "lit";
import "./wt-button.js";
import "./wt-icon.js";

export const headingBackStyles = css`
  .heading-back {
    flex: none;
    align-self: center;
    inline-size: var(--wt-tap-min);
    margin-block: calc(var(--wt-tap-min) / -2);
    margin-inline: calc((var(--wt-space-5) - var(--wt-tap-min)) / 2) var(--wt-space-2);
    --wt-action-padding: 0;
  }

  .heading-back wt-icon {
    color: var(--wt-color-primary-text);
    inline-size: var(--wt-space-5);
    block-size: var(--wt-space-5);
  }
`;

export function headingBack(label: string, disabled: boolean, click: (event: MouseEvent) => void) {
  return html`<wt-button
    class="back heading-back"
    variant="ghost"
    aria-label=${label}
    .disabled=${disabled}
    @click=${click}
    ><wt-icon name="chevron-left"></wt-icon
  ></wt-button>`;
}
