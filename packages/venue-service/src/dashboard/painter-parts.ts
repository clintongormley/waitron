import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-segmented-control.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { seasonLastDay } from "../season-rules.js";
import { format, formatMonthDay } from "./hours-view.js";
import { seasonTints } from "./season-tint.js";
export {
  painterZonePicker,
  painterZonePickerStyles,
  watchPainterZoneStrips,
} from "./painter-zone-picker.js";
import { t } from "./strings.js";

export { RetryFocus } from "./retry-focus.js";
export { paintRow } from "./paint-row.js";
export const PHONE_WIDTH = 560;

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

export const painterGridStyles = css`
  paint-grid {
    container-type: size;
    --paint-grid-fill: ${paintGridFill(1)};
    &[opening-hours-behind]:has(> [slot^="column-head-"]) {
      --paint-grid-fill: ${paintGridFill(2)};
    }
    @media (width >= 720px) {
      /* Keep the full ruler visible with the keyboard hint above it. */
      --paint-grid-min-row: var(--wt-space-1);
    }
  }
`;

export type PainterAlternate = readonly { id: string; label: string; open?: () => void }[];

export function painterViewSwitch(views: PainterAlternate, side: string, busy: boolean) {
  return html`<wt-segmented-control
    slot="picker"
    name="calendarView"
    hide-label
    .label=${t("nav.calendar")}
    .options=${views.map(({ id, label }) => ({ value: id, label }))}
    .value=${side}
    ?disabled=${busy}
    @wt-change=${(event: Event) => {
      event.stopPropagation();
      const control = event.currentTarget as HTMLElementTagNameMap["wt-segmented-control"];
      // Keep the current side selected until the guarded navigation is accepted.
      const selected = views.find((view) => view.id === control.value);
      control.value = side;
      selected?.open?.();
    }}
  ></wt-segmented-control>`;
}

export function painterSeasonChip(
  seasons: OpeningHoursModel["seasons"],
  seasonId: string,
  busy: boolean,
  step: (by: number) => void,
) {
  const season = seasons.find(({ id }) => id === seasonId);
  if (!season) return nothing;
  const single = seasons.length < 2;
  return seasonStepper({
    label: format("season.chip", {
      name: season.name,
      from: formatMonthDay(season.startsOn),
      to: formatMonthDay(seasonLastDay(seasons, season.startsOn)),
    }),
    tint: seasonTints(seasons).get(season.id) ?? "",
    previousLabel: t("painter.previous_season"),
    nextLabel: t("painter.next_season"),
    disabled: single || busy,
    step,
  });
}
