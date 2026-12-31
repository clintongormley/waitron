import { html, nothing } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { addDay, capitaliseFirst, formatWeekday, AppError } from "@waitron/shared";
import { hoursText } from "../hours-ui/strings.js";
import { isRecordDate } from "../record-dates.js";
import { EMPTY_REQUIRED, groupError, requiredMarker, togglePill } from "@waitron/ui";
import { parseLimit, type LimitValues } from "../person-limits.js";
import { contractText } from "./i18n/strings/contract-window.js";
import { limitField } from "./i18n/strings/limit-fields.js";

export type LimitDraft = LimitValues & { id: string | null };
export type LimitFields = LimitValues & { allDay: boolean };
export function checkedLimit(input: LimitFields, dayCutover: string | null, today?: string) {
  const { allDay, ...values } = input;
  const errors: Partial<Record<keyof LimitValues, string>> = {};
  if (!values.weekdays.length) errors.weekdays = limitField("missing");
  if (allDay) values.startsAt = values.endsAt = null;
  else {
    if (!values.startsAt) errors.startsAt = EMPTY_REQUIRED;
    if (!values.endsAt) errors.endsAt = EMPTY_REQUIRED;
  }
  for (const key of ["fromDate", "untilDate"] as const) {
    if (values[key] !== null && !isRecordDate(values[key]))
      errors[key] = hoursText(currentLocale(), "attendance.date_required");
  }
  if (errors.fromDate || errors.untilDate) return { errors };
  if (values.fromDate && values.untilDate && values.fromDate > values.untilDate)
    errors.untilDate = contractText("order");
  else if (today && values.untilDate && values.untilDate < today)
    errors.untilDate = limitField("past");
  if (Object.keys(errors).length) return { errors };
  try {
    return { value: parseLimit(values, dayCutover), errors };
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== "person_limit.invalid") throw error;
    const { field } = error.params as { field: keyof LimitValues };
    if (field === "startsAt" || Number(values.endsAt?.slice(3)) % 15)
      errors[field] = limitField("step");
    else if (values.startsAt === values.endsAt) errors[field] = limitField("sameTime");
    else errors[field] = limitField("crossing").replace("{time}", dayCutover!);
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
    // A partly entered optional date and a cleared one both have an empty native value.
    const checkDate = (event: Event) => {
      const field = event.composedPath()[0];
      if (!(field instanceof HTMLInputElement) || field.value) return;
      const value = field.validity.badInput ? "" : null;
      if (value !== input[key]) change({ ...input, [key]: value });
    };
    return html`<wt-input
      type=${time ? "time" : "date"}
      .step=${time ? 900 : 1}
      ?required=${time}
      .badInputMessage=${time ? hoursText(currentLocale(), "attendance.time_required") : ""}
      @keyup=${time ? nothing : checkDate}
      @focusout=${time ? nothing : checkDate}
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
      ${groupError(errors.weekdays ? "limit-days-error" : undefined)}
    >
      <small id="limit-days">${limitField("weekdays")}${requiredMarker(true)}</small>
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
            errorId: errors.weekdays ? "limit-days-error" : undefined,
            onClick: () =>
              change({
                ...input,
                weekdays: pressed ? weekdays.filter((d) => d !== day) : [...weekdays, day],
              }),
          });
        })}
      </div>
      ${errors.weekdays ? html`<p class="error" id="limit-days-error">${errors.weekdays}</p>` : nothing}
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
