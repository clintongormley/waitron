import { css, html } from "lit";

/** A dot and a sentence in a coloured frame: amber, or green for a certificate just installed. */
export const statusStripStyles = css`
  .status {
    display: flex;
    align-items: baseline;
    gap: var(--wt-space-2);
    margin: 0;
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-warning);
    border-radius: var(--wt-radius-md);
  }
  .status[data-stage="installed"] {
    border-color: var(--wt-color-success);
  }
  .dot {
    flex: none;
    width: var(--wt-space-3);
    height: var(--wt-space-3);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-warning);
  }
  .status[data-stage="installed"] .dot {
    background: var(--wt-color-success);
  }
`;

export const installedStrip = (text: string) =>
  html`<p class="status" data-test="certificate-installed" data-stage="installed">
    <span class="dot" aria-hidden="true"></span><span>${text}</span>
  </p>`;
