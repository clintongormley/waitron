import { css, html } from "lit";
import "@waitron/ui/src/components/wt-icon.js";

/** The outlined box a till dropdown names its choice in; the bill box and the menu box share it. */
export const dropdownBoxStyles = css`
  .dropdown-box::part(trigger) {
    min-height: var(--wt-tap-min);
    width: 100%;
    padding: var(--wt-space-1) var(--dropdown-box-padding-end) var(--wt-space-1) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    text-align: start;
  }
  .dropdown-box-chevron {
    flex: none;
    width: calc(var(--wt-font-size-lg) + var(--wt-space-1) / 2);
    height: calc(var(--wt-font-size-lg) + var(--wt-space-1) / 2);
  }
`;

/** The box's end arrow: the menu box frame's 12-wide chevron in a 20 square. */
export const dropdownBoxChevron = html`<wt-icon
  class="dropdown-box-chevron"
  name="dropdown-chevron"
  aria-hidden="true"
></wt-icon>`;
