import { html, nothing } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { addDay, capitaliseFirst, formatWeekday, AppError } from "@waitron/shared";
import { EMPTY_REQUIRED, togglePill } from "@waitron/ui";
import { parseLimit, type LimitValues } from "../person-limits.js";
import { contractText } from "./i18n/strings/contract-window.js";
import { limitField } from "./i18n/strings/limit-fields.js";

export type LimitDraft = LimitValues & { id: string | null };
export type LimitFields = LimitValues & { allDay: boolean };
export function checkedLimit(input: LimitFields) {
  const { allDay, ...values } = input;
  const errors: Partial<Record<keyof LimitValues, string>> = {};
  if (!values.weekdays.length) errors.weekdays = EMPTY_REQUIRED;
  if (allDay) values.startsAt = values.endsAt = null;
  else {
    if (!values.startsAt) errors.startsAt = EMPTY_REQUIRED;
    if (!values.endsAt) errors.endsAt = EMPTY_REQUIRED;
  }
  if (values.fromDate && values.untilDate && values.fromDate > values.untilDate)
    errors.untilDate = contractText("order");
  if (Object.keys(errors).length) return { errors };
  try {
    return { value: parseLimit(values, null), errors };
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== "person_limit.invalid") throw error;
    const { field } = error.params as { field: keyof LimitValues };
    errors[field] = limitField("invalid");
    return { errors };
  }
}

export function limitFields(
  input: LimitFields,
  errors: ReturnType<typeof checkedLimit>["errors"],
  change: (input: LimitFields) => void,
) {
  const { weekdays, allDay } = input;
  const field = (key: "startsAt" | "endsAt" | "fromDate" | "untilDate") => {
    const time = key === "startsAt" || key === "endsAt";
    return html`<wt-input
      type=${time ? "time" : "date"}
      .step=${time ? 900 : 1}
      ?required=${time}
      name=${key}
      label=${limitField(key)}
      .value=${input[key] ?? ""}
      .error=${errors[key] ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        change({ ...input, [key]: event.detail.value || null });
      }}
    ></wt-input>`;
  };
  return html`<div
      class="rule"
      role="group"
      aria-labelledby="limit-days"
      aria-invalid=${errors.weekdays ? "true" : "false"}
    >
      <small id="limit-days"
        >${limitField("weekdays")} <span class="required" aria-hidden="true">*</span></small
      >
      <div class="toggle-pills">
        ${[1, 2, 3, 4, 5, 6, 0].map((day) => {
          const pressed = weekdays.includes(day);
          return togglePill({
            label: capitaliseFirst(
              formatWeekday(addDay("2023-01-01", day), currentLocale(), "short"),
              currentLocale(),
            ),
            name: "weekdays",
            pressed,
            errorId: errors.weekdays ? "limit-days" : undefined,
            onClick: () =>
              change({
                ...input,
                weekdays: pressed ? weekdays.filter((d) => d !== day) : [...weekdays, day],
              }),
          });
        })}
      </div>
    </div>
    <wt-switch
      name="allDay"
      label=${limitField("allDay")}
      .checked=${allDay}
      @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
        event.stopPropagation();
        change({ ...input, allDay: event.detail.checked });
      }}
    ></wt-switch>
    ${allDay ? nothing : html`<div class="two">${field("startsAt")}${field("endsAt")}</div>`}
    <div class="two">${field("fromDate")}${field("untilDate")}</div>`;
}
