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

const iconSize = css`calc(var(--wt-space-5) - var(--wt-space-1) / 2)`;
const columnGap = css`calc(var(--wt-space-2) + var(--wt-space-1) / 2)`;

/**
 * The danger panel's rules for the element matched by `panel`. Its children, in order: an optional
 * `dangerPanelIcon`; the words, either the `[data-danger-title]` line itself or a
 * `[data-danger-words]` box holding it and any further lines; its `wt-button`s, which end the
 * words' line while they fit and otherwise wrap under the words; then any other line, which runs
 * under the words at their full width.
 */
export function dangerPanelStyles(panel: string): CSSResult {
  const at = unsafeCSS(panel);
  return css`
    ${at} {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--wt-space-2) ${columnGap};
      padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
        calc(var(--wt-space-3) + var(--wt-space-1) / 2);
      border: 0;
      border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
      background: var(--wt-color-notice-danger-tint);
      color: var(--wt-color-text);
      box-shadow: var(--wt-shadow-2);
      font-size: var(--wt-font-size-md);
    }

    ${at} > [data-danger-icon] {
      flex: none;
      inline-size: ${iconSize};
      block-size: ${iconSize};
      color: var(--wt-color-danger);
    }

    ${at} > :is([data-danger-title], [data-danger-words]) {
      flex: 1 1 auto;
      min-inline-size: 0;
      margin: 0;
    }

    ${at} [data-danger-title] {
      margin: 0;
      font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
      font-weight: var(--wt-font-weight-bold);
    }

    ${at} [data-danger-words] > * {
      margin: 0;
    }

    ${at} > wt-button {
      flex: none;
      margin: 0;
      --wt-action-font-size: var(--wt-font-size-md);
    }

    ${at} > :not([data-danger-icon], [data-danger-title], [data-danger-words], wt-button) {
      flex: 1 0 100%;
      margin: 0;
    }

    /* A wrapped button or a further line starts under the words, past the icon and its gap. */
    ${at}:has(> [data-danger-icon])
      > :not([data-danger-icon], [data-danger-title], [data-danger-words]) {
      margin-inline-start: calc(${iconSize} + ${columnGap});
    }

    /* Capped to the line beside the icon, so long words wrap inside their box rather than away from it. */
    ${at}:has(> [data-danger-icon]) > :is([data-danger-title], [data-danger-words]) {
      max-inline-size: calc(100% - ${iconSize} - ${columnGap});
    }

    ${at}:has(> [data-danger-icon])
      > :not([data-danger-icon], [data-danger-title], [data-danger-words], wt-button) {
      flex-basis: calc(100% - ${iconSize} - ${columnGap});
    }

    @media (forced-colors: active) {
      ${at} {
        outline: 1px solid CanvasText;
      }
    }
  `;
}
