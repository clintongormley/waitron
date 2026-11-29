import { css, html } from "lit";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { t } from "./strings.js";

export { paintRow } from "./paint-row.js";
export { flatParent, scrollTargets } from "./flat-tree.js";
export { DaySwipe, PHONE_WIDTH } from "./day-swipe.js";

export const seasonStepperStyles = css`
  .season {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
  }
  .chip {
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-full);
    padding: var(--wt-space-1) var(--wt-space-3);
    white-space: nowrap;
  }
  .chip[data-tint] {
    background: var(--season-tint);
    color: var(--season-on-tint);
    border-color: var(--season-tint-line);
  }
  .covers {
    margin: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;

export function seasonStepper(options: {
  label: string;
  tint: string;
  previousLabel: string;
  nextLabel: string;
  disabled: boolean;
  step: (by: number) => void;
}) {
  return html`<span slot="picker" class="season">
    <wt-button
      data-test="previous-season"
      variant="ghost"
      aria-label=${options.previousLabel}
      ?disabled=${options.disabled}
      @click=${() => options.step(-1)}
      >‹</wt-button
    >
    <span class="chip" data-test="season" data-tint=${options.tint}>${options.label}</span>
    <wt-button
      data-test="next-season"
      variant="ghost"
      aria-label=${options.nextLabel}
      ?disabled=${options.disabled}
      @click=${() => options.step(1)}
      >›</wt-button
    >
  </span>`;
}

// A grid fills its slot less its heading rows, their line, and its two borders.
export const paintGridFill = (headingRows: 1 | 2) =>
  css`calc(100cqb - var(--wt-tap-min) * ${headingRows} - 3px)`;

export type PainterAlternate = { label: string; open: () => void };

export function painterViewSwitch(
  alternate: PainterAlternate,
  side: "hours" | "staffing",
  busy: boolean,
) {
  return html`<wt-segmented-control
    slot="picker"
    name="calendarView"
    hide-label
    .label=${t("nav.calendar")}
    .options=${[
      { value: "hours", label: t("opening.title") },
      { value: "staffing", label: alternate.label },
    ]}
    .value=${side}
    ?disabled=${busy}
    @wt-change=${(event: Event) => {
      event.stopPropagation();
      const control = event.currentTarget as HTMLElementTagNameMap["wt-segmented-control"];
      // Keep the current side selected until the guarded navigation is accepted.
      control.value = side;
      alternate.open();
    }}
  ></wt-segmented-control>`;
}
