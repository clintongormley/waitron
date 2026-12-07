import "./components/wt-button.js";
import { css, html, nothing, type TemplateResult } from "lit";

export interface PeriodStepperOptions {
  /** The page's own heading element for the shown period. */
  title: TemplateResult;
  /** Every title the page can show, so the box keeps one width and ‹ › stay put. */
  candidates?: readonly (string | TemplateResult)[];
  previousLabel: string;
  nextLabel: string;
  previousDisabled?: boolean;
  nextDisabled?: boolean;
  onStep: (step: -1 | 1) => void;
  todayLabel?: string;
  onToday?: () => void;
}

/** Draws `title` centred in a box as wide as the widest of `candidates`, so what sits beside the
 *  box stays put whichever candidate shows. The candidates are laid out unseen and unread in the
 *  same grid cell; the font rules sit on the box so the title and the candidates share them. In a
 *  row too narrow for the box, the box shrinks and the title wraps inside it. */
export function fixedTitle(
  title: TemplateResult,
  candidates: readonly (string | TemplateResult)[],
): TemplateResult {
  return html`<div class="fixed-title">
    ${title}
    ${candidates.map(
      (candidate) => html`<span class="fixed-title-sizer" aria-hidden="true">${candidate}</span>`,
    )}
  </div>`;
}

export const fixedTitleStyles = css`
  .fixed-title {
    display: inline-grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
    font-variant-numeric: tabular-nums;
    text-align: center;
    text-wrap: nowrap;
  }
  .fixed-title > * {
    grid-area: 1 / 1;
    margin: 0;
    font: inherit;
  }
  .fixed-title > *::first-letter {
    text-transform: uppercase;
  }
  .fixed-title > :not(.fixed-title-sizer) {
    max-inline-size: 100%;
    text-wrap: balance;
  }
  .fixed-title-sizer {
    visibility: hidden;
  }
`;

export const periodStepperStyles = fixedTitleStyles;

/** ‹ title › Today, drawn with no wrapper so the four controls sit in the page's own row. */
export function periodStepper(options: PeriodStepperOptions): TemplateResult {
  const step = (by: -1 | 1, name: string, label: string, disabled: boolean, glyph: string) =>
    html`<wt-button
      variant="secondary"
      data-step=${name}
      aria-label=${label}
      ?disabled=${disabled}
      @click=${() => {
        if (!disabled) options.onStep(by);
      }}
      >${glyph}</wt-button
    >`;
  const { todayLabel, onToday } = options;
  return html`${step(-1, "previous", options.previousLabel, !!options.previousDisabled, "‹")}${fixedTitle(
    options.title,
    options.candidates ?? [],
  )}${step(1, "next", options.nextLabel, !!options.nextDisabled, "›")}${
    todayLabel && onToday
      ? html`<wt-button variant="secondary" data-step="today" @click=${onToday}
          >${todayLabel}</wt-button
        >`
      : nothing
  }`;
}
