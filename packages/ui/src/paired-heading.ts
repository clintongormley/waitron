import { css, html } from "lit";
import "./components/wt-icon.js";

export const pairedHeadingStyles = css`
  .paired-tick {
    --wt-action-native-icon-color: var(--wt-color-success);
    color: var(--wt-color-success);
    width: var(--wt-space-5);
    height: var(--wt-space-5);
  }
`;

export const pairedHeadingTick = html`<wt-icon
  slot="heading-icon"
  class="paired-tick"
  name="check"
  aria-hidden="true"
></wt-icon>`;
