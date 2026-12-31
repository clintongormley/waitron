import { format } from "@waitron/venue-service/dashboard/hours-view";
import { css, html } from "lit";
import { formatDayLength } from "@waitron/shared";
import { currentLocale } from "@waitron/dashboard-kit";
import type { ShiftWork } from "../slots.js";
import { t, tf } from "./strings.js";

export const shiftWorkStyles = css`
  .work-row {
    display: grid;
    grid-template-columns: minmax(min(12rem, 60%), 1fr) minmax(0, 1fr);
    gap: var(--wt-space-2);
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
    return html`<div class="work-row">
      <wt-combobox
        preserve-order
        name=${length}
        label=${t(`staffing.work.${part}`)}
        .value=${String(work[length] ?? (inherited ? "" : 0))}
        .options=${fallback ? [{ value: "", label: format("inherit.value", { value: fallback }), valueLabel: fallback, inherited: true }, ...options] : options}
        inherited-suffix=${format("period.inherited")}
        .error=${tooLong ? t("staffing.work.too_long") : ""}
        ?disabled=${disabled}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          change({ [length]: event.detail.value === "" ? undefined : Number(event.detail.value) });
        }}
      ></wt-combobox>
      <wt-input
        name=${note}
        label=${t("staffing.work.note")}
        .value=${work[note] ?? ""}
        ?disabled=${disabled}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          change({ [note]: event.detail.value });
        }}
      ></wt-input>
    </div>`;
  });
}
