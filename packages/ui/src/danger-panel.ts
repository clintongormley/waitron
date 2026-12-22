import { css, unsafeCSS, type CSSResult } from "lit";

export { dangerIcon, type DangerIcon } from "@waitron/ui-core/danger-icon";

const iconSize = css`calc(var(--wt-space-5) - var(--wt-space-1) / 2)`;
const columnGap = css`calc(var(--wt-space-2) + var(--wt-space-1) / 2)`;
const blockPadding = css`calc(var(--wt-space-2) + var(--wt-space-1) / 2)`;
const titleSize = css`var(--wt-danger-title-size, calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4))`;

/**
 * The danger panel's rules for the element matched by `panel`. Its children, in order: an optional
 * `dangerIcon`; the words, either the `[data-danger-title]` line itself or a
 * `[data-danger-words]` box holding it and any further lines; its `wt-button`s, which end the
 * words' line while they fit. A single retry stays on the right even below the words. Further text runs
 * under the words at their full width.
 */
export function dangerPanelStyles(panel: string): CSSResult {
  const at = unsafeCSS(panel);
  const retry = css`wt-button:only-of-type:not([data-danger-alternative])`;
  return css`
    ${at} {
      display: flex;
      flex-wrap: wrap;
      text-align: start;
      align-items: center;
      gap: var(--wt-space-2) ${columnGap};
      padding: ${blockPadding} calc(var(--wt-space-3) + var(--wt-space-1) / 2);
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
      overflow-wrap: anywhere;
    }

    ${at} [data-danger-title] {
      margin: 0;
      font-size: ${titleSize};
      font-weight: var(--wt-font-weight-bold);
      text-wrap: pretty;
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

    ${at}:is([data-first-read-failed], :has(> ${retry}))
      > :is([data-danger-title], [data-danger-words]) {
      flex-basis: min-content;
      overflow-wrap: break-word;
    }

    ${at}:is([data-first-read-failed], :has(> ${retry})) [data-danger-title] {
      text-wrap: balance;
    }

    ${at} > :is([data-danger-title], [data-danger-words]) + ${retry} {
      margin-inline-start: auto;
      max-inline-size: 100%;
    }

    /* Extra lines and groups of actions start under the words, past the icon. */
    ${at}:not([data-floating-refusal], [data-first-read-failed]):has(> [data-danger-icon])
      > :not([data-danger-icon], [data-danger-title], [data-danger-words], ${retry}) {
      margin-inline-start: calc(${iconSize} + ${columnGap});
    }

    /* Capped to the line beside the icon, so long words wrap inside their box rather than away from it. */
    ${at}:has(> [data-danger-icon]) > :is([data-danger-title], [data-danger-words]) {
      max-inline-size: calc(100% - ${iconSize} - ${columnGap});
    }

    ${at}:not([data-floating-refusal]):has(> [data-danger-icon])
      > :not([data-danger-icon], [data-danger-title], [data-danger-words], wt-button) {
      flex-basis: calc(100% - ${iconSize} - ${columnGap});
    }

    /* The icon sits level with the title's first line, except in a floating refusal holding one
       message and no button, where it is centred on the box. Without anchor-scope support it stays in
       the row, centred on the words. */
    @supports (anchor-scope: --a) {
      :where(${at}:has(> [data-danger-icon])) {
        position: relative;
      }

      ${at}:has(> [data-danger-icon]) {
        anchor-scope: --wt-danger-title;
      }

      /* A line shorter than the icon is padded to its height, so a one-line panel keeps its size. */
      ${at}:has(> [data-danger-icon]) [data-danger-title] {
        anchor-name: --wt-danger-title;
        padding-block: max(0px, (${iconSize} - 1lh) / 2);
      }

      ${at} > [data-danger-icon] {
        position: absolute;
        position-anchor: --wt-danger-title;
        inset-block-start: calc(anchor(top) + max(0px, (1lh - ${iconSize}) / 2));
        inset-inline-start: calc(anchor(start) - ${columnGap} - ${iconSize});
        font-size: ${titleSize};
      }

      ${at}[data-floating-refusal="sentence"] > [data-danger-icon] {
        inset-block: 0;
        margin-block: auto;
      }

      ${at}:has(> [data-danger-icon]) > :is([data-danger-title], [data-danger-words]) {
        margin-inline-start: calc(${iconSize} + ${columnGap});
      }
    }

    ${at}[data-floating-refusal] {
      flex-wrap: nowrap;
      padding-block: 0;
      border: 1px solid var(--wt-color-danger-pulse-dim);
      min-block-size: var(--wt-floating-refusal-min-size, auto);
      border-radius: var(--wt-radius-lg);
      font-size: var(--wt-floating-refusal-font-size);
      line-height: 1.35;
    }

    ${at}[data-floating-refusal]:has(> wt-icon-button) {
      padding-inline-end: 0;
    }

    ${at}[data-floating-refusal] > [data-danger-title] {
      flex-basis: 0;
      margin-block: var(--wt-space-1);
      font: inherit;
    }

    ${at}[data-floating-refusal] > wt-icon-button {
      flex: none;
      margin: 0;
      --wt-font-size-md: var(--wt-space-4);
    }

    ${at}[data-floating-refusal="parts"] > [data-danger-title] {
      margin-block: ${blockPadding};
    }

    /* Level with the warning sign, which without anchor-scope support is centred, as the button is. */
    @supports (anchor-scope: --a) {
      ${at}[data-floating-refusal="parts"] > wt-icon-button {
        align-self: flex-start;
        margin-block-start: calc(${blockPadding} + (${iconSize} - var(--wt-tap-min)) / 2);
      }
    }

    ${at}[data-floating-refusal] > wt-icon-button::part(button) {
      border-color: transparent;
      background: transparent;
      color: var(--wt-color-text-muted);
    }

    @media (forced-colors: active) {
      ${at} {
        outline: 1px solid CanvasText;
      }
    }
  `;
}
