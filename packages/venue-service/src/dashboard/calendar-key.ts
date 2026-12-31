import type { PaintedMonth } from "./calendar-show.js";
import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { guideHref } from "./help-guide.js";
import { closedHatch } from "./period-colour-styles.js";
import { t } from "./strings.js";

export const zoneClosureHatch = css`
  --closed-hatch-stripe: var(--wt-color-text-muted);
  --closed-hatch-cycle: calc(var(--wt-space-1) + var(--wt-field-line-width));
  background: ${closedHatch};
`;

export const calendarKeyStyles = css`
  .calendar-key,
  .key,
  .key li {
    display: flex;
    align-items: center;
  }
  .calendar-key {
    flex-wrap: wrap;
    gap: var(--wt-space-1) var(--wt-space-2);
    margin-block: var(--wt-space-2);
  }
  .key {
    flex-wrap: wrap;
    gap: var(--wt-space-2) calc(var(--wt-space-4) + var(--wt-field-line-width-active));
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--wt-color-text-muted);
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
  }
  .key li {
    gap: var(--wt-space-1);
  }
  .key .sample {
    position: relative;
    flex: none;
    inline-size: calc(var(--wt-space-4) + var(--wt-field-line-width-active));
    block-size: calc(var(--wt-space-4) + var(--wt-field-line-width-active));
    border-radius: var(--wt-radius-sm);
  }
  .key .sample.holiday {
    color: var(--wt-color-palette-red);
    font-weight: var(--wt-font-weight-bold);
    text-align: center;
  }
  .key .sample.holiday:not(.holiday-flag)::before {
    content: "Aa" / "";
  }
  .key .sample.holiday-flag {
    overflow: hidden;
    background: var(--wt-color-surface);
  }
  .key .sample.holiday-flag::after {
    content: "";
    position: absolute;
    inset-block-start: 0;
    inset-inline-end: 0;
    inline-size: calc(var(--wt-space-2) + 1px);
    block-size: calc(var(--wt-space-2) + 1px);
    background: var(--wt-color-palette-red);
    clip-path: polygon(0 0, 100% 0, 100% 100%);
  }
  .key .sample.special {
    border: var(--wt-field-line-width-active) solid var(--wt-color-palette-purple);
  }
  .calendar-key[data-view="month"] .sample.special {
    border-width: var(--wt-field-line-width-active) 0 0;
  }
  .calendar-key[data-view="week"] .sample.special {
    border-width: 0 0 var(--wt-field-line-width-active);
  }
  .key .sample[data-colour] {
    background: var(--period-fill);
  }
  .key .sample.closed {
    background: var(--wt-color-day-closed);
  }
  .calendar-key[data-view="week"] .sample.closed {
    block-size: var(--wt-space-2);
    background: var(--wt-color-track);
  }
  .key .sample.today {
    border: var(--wt-field-line-width-active) solid var(--wt-color-primary);
    background: var(--wt-color-surface);
  }
  .key .sample.zone-closed {
    ${zoneClosureHatch}
  }
  @media (forced-colors: active) {
    .key .sample.holiday-flag::after {
      forced-color-adjust: none;
      background: CanvasText;
    }
  }
`;

export function calendarKey(
  view: "year" | "month" | "week",
  online = false,
  painted?: PaintedMonth,
  visible = painted?.model.days,
) {
  if (online && !painted) return nothing;
  const bookingWeek = view === "week" && painted;
  const dates = new Set(visible?.map((d) => d.date));
  const used = new Set(
    painted?.model.days
      .filter((d) => dates.has(d.date))
      .flatMap((d) => d.departments.flatMap((dept) => dept.ranges.map((r) => r.periodId))),
  );
  const profiles =
    painted?.departments.flatMap((d) =>
      d.periods.filter((p) => used.has(p.id)).map((p) => ({ ...p, department: d.name })),
    ) ?? [];
  const year = view === "year";
  const item = (kind: string, label: Parameters<typeof t>[0]) =>
    html`<li><span class="sample ${kind}" aria-hidden="true"></span>${t(label)}</li>`;
  return html`<div class="calendar-key" data-view=${view} data-test="calendar-key">
    <ul class="key" role="list" aria-label=${t("calendar.key_label")}>
      ${item(year ? "holiday-flag holiday" : "holiday", "year.public_holiday")}
      ${item("special", "calendar.special_day")}
      ${item("closed", bookingWeek ? "calendar.no_booking_hours" : year ? "year.closed_all_day" : "hours.closed")}
      ${item("today", "hours.today")}
      ${view === "week" && !bookingWeek ? item("zone-closed", "calendar.zone_closed") : nothing}
      ${profiles.map((p) => {
        const ambiguous = profiles.some(
          (other) => other !== p && (other.name === p.name || other.colour === p.colour),
        );
        return html`<li>
          <span class="sample" data-colour=${p.colour} aria-hidden="true"></span
          >${p.name}${ambiguous && p.department ? " (" + p.department + ")" : ""}
        </li>`;
      })}
      ${year ? html`<li>${t("year.day_colours")}</li>` : nothing}
    </ul>
    <wt-help-tooltip
      mode="help-mode"
      placement="inline"
      aria-label=${t("calendar.key_label")}
      guide-href=${guideHref("calendar-marks")}
      guide-label=${t("calendar.key_guide")}
      >${t(painted ? "calendar.booking_help" : "calendar.key_help")}</wt-help-tooltip
    >
  </div>`;
}
