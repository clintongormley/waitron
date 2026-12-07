import { css, html, unsafeCSS, type CSSResult } from "lit";

export type DangerPanelIcon = "no-wifi" | "warning";

const iconPaths: Record<DangerPanelIcon, string> = {
  "no-wifi":
    "M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01M3 3l18 18",
  warning: "M12 3 2 21h20L12 3ZM12 9v5m0 3h.01",
};

export function dangerPanelIcon(name: DangerPanelIcon) {
  return html`<svg
    data-danger-icon
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d=${iconPaths[name]} />
  </svg>`;
}

/**
 * The danger panel's rules for the element matched by `panel`: an optional `dangerPanelIcon` child
 * takes the first column, and the `[data-danger-title]` line and every other child stack in the
 * last.
 */
export function dangerPanelStyles(panel: string): CSSResult {
  const at = unsafeCSS(panel);
  return css`
    ${at} {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      align-items: start;
      gap: var(--wt-space-2) calc(var(--wt-space-2) + var(--wt-space-1) / 2);
      padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
        calc(var(--wt-space-3) + var(--wt-space-1) / 2);
      border: 0;
      border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
      background: var(--wt-color-notice-danger-tint);
      color: var(--wt-color-text);
      box-shadow: var(--wt-shadow-2);
      font-size: var(--wt-font-size-md);
    }

    ${at}:has(> [data-danger-icon]) {
      grid-template-columns: auto minmax(0, 1fr);
    }

    ${at} > [data-danger-icon] {
      grid-row: 1;
      inline-size: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
      block-size: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
      color: var(--wt-color-danger);
    }

    ${at} > :not([data-danger-icon]) {
      grid-column: -2;
    }

    ${at} > [data-danger-title] {
      margin: 0;
      font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
      font-weight: var(--wt-font-weight-bold);
    }

    ${at} > wt-button {
      justify-self: start;
      margin: 0;
      --wt-action-font-size: var(--wt-font-size-md);
    }

    ${at} > wt-button::part(button) {
      min-block-size: calc(var(--wt-tap-min) - var(--wt-space-1));
    }

    @media (forced-colors: active) {
      ${at} {
        outline: 1px solid CanvasText;
      }
    }
  `;
}
