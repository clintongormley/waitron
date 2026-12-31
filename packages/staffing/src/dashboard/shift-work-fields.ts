import { html } from "lit";
import { formatDayLength } from "@waitron/shared";
import { currentLocale } from "@waitron/dashboard-kit";
import type { ShiftWork } from "../slots.js";
import { t, tf } from "./strings.js";

export function shiftWorkFields(
  work: ShiftWork,
  disabled: boolean,
  change: (patch: ShiftWork) => void,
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
    return html`<div class="work-row">
      <wt-combobox
        preserve-order
        name=${length}
        label=${t(`staffing.work.${part}`)}
        .value=${String(work[length] ?? 0)}
        .options=${options}
        ?disabled=${disabled}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          change({ [length]: Number(event.detail.value) });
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
