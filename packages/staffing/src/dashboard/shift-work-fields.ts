import { hoursText } from "@waitron/workforce/hours-strings";
import { format } from "@waitron/venue-service/dashboard/hours-view";
import { css, html } from "lit";
import { formatDayLength } from "@waitron/shared";
import { currentLocale } from "@waitron/dashboard-kit";
import type { ShiftWork } from "../slots.js";
import { t, tf } from "./strings.js";

export const shiftWorkStyles = css`
  .work-row {
    display: grid;
    grid-template-columns:
      minmax(min(calc(14 * var(--wt-text-control-font-size)), 70%), 1fr)
      minmax(0, 1fr);
    gap: var(--wt-space-2);
  }
  .work-row wt-combobox::part(value) {
    text-wrap: wrap;
  }
  @media (pointer: fine) and (min-width: 40rem) {
    .work-row {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
`;

export function shiftWorkFields(
  work: ShiftWork,
  disabled: boolean,
  change: (patch: ShiftWork) => void,
  inherited?: { setupMinutes: number; cleanupMinutes: number },
  tooLong = false,
) {
  return (["setup", "cleanup"] as const).map((part) => {
    const length = `${part}Minutes` as const;
    const note = `${part}Note` as const;
    // Keep quarter hours in duration order, regardless of the translated labels.
    const options = Array.from({ length: 97 }, (_, index) => ({
      value: String(index * 15),
      label: index
        ? tf(`staffing.work.${part}_length`, { time: formatDayLength(index * 15, currentLocale()) })
        : t("staffing.work.none"),
    }));
    const fallback = inherited && options[inherited[length] / 15]?.label;
    const label = hoursText(currentLocale(), `hours.${part}`);
    const hasTime = (work[length] ?? inherited?.[length] ?? 0) > 0;
    return html`<div class="work-row" role="group" aria-label=${label}>
      <wt-combobox
        preserve-order
        name=${length}
        label=${label}
        .value=${String(work[length] ?? (inherited ? "" : 0))}
        .options=${fallback ? [{ value: "", label: format("inherit.value", { value: fallback }), valueLabel: fallback, inherited: true }, ...options] : options}
        inherited-suffix=${format("period.inherited")}
        ?invalid=${tooLong}
        .error=${tooLong && part === "cleanup" ? t("staffing.work.too_long") : ""}
        ?disabled=${disabled}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          change({ [length]: event.detail.value === "" ? undefined : Number(event.detail.value) });
        }}
      ></wt-combobox>
      <wt-input
        name=${note}
        label=${t("staffing.work.note")}
        .value=${hasTime ? (work[note] ?? "") : ""}
        ?disabled=${disabled || !hasTime}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          change({ [note]: event.detail.value });
        }}
      ></wt-input>
    </div>`;
  });
}
