import type { FormFeedback } from "@waitron/ui";
import { numberError } from "./opens-card.js";
import { html } from "lit";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import type { OnlineBookingSettings } from "../../online/booking-settings.js";
import { t, tf } from "../strings.js";

type Limit = "lastBookingMinutes" | "lastChangeMinutes" | "lateMinutes";

export function timeLimitsCard(
  limits: Pick<OnlineBookingSettings, Limit>,
  disabled: boolean,
  change: (field: Limit, minutes: string) => void,
  edits: Partial<Record<Limit, string>> = {},
  feedback?: FormFeedback,
  savedMinutes = limits.lastChangeMinutes,
) {
  const hours =
    (edits.lastChangeMinutes === undefined ? limits.lastChangeMinutes : savedMinutes) % 60 === 0;
  const fields = [
    {
      name: "lastBookingMinutes",
      label: t("booking.book_until"),
      unit: t("booking.minutes_before"),
      scale: 1,
      min: 0,
      max: 10080,
    },
    {
      name: "lastChangeMinutes",
      label: t("booking.change_until"),
      unit: t(hours ? "booking.hours_before" : "booking.minutes_before"),
      scale: hours ? 60 : 1,
      min: 0,
      max: hours ? 168 : 10080,
    },
    {
      name: "lateMinutes",
      label: t("booking.hold_table"),
      unit: "min",
      scale: 1,
      min: 5,
      max: 120,
    },
  ] as const;
  function display(name: Limit, scale: number) {
    const value = edits[name];
    if (value === undefined) return String(limits[name] / scale);
    return scale === 1 || !/^\d+$/.test(value) ? value : String(Number(value) / scale);
  }
  const errors = fields.map(({ name, scale, min, max }) =>
    numberError(display(name, scale), min, max),
  );
  return html`<wt-disclosure
    .hasError=${errors.some(Boolean)}
    card
    heading=${t("booking.limits")}
    .summaryFields=${fields.map(({ name, label, unit, scale }) => {
      const text = display(name, scale);
      return { label, value: text ? `${text} ${unit}`.replaceAll(" ", "\u00a0") : "" };
    })}
  >
    <div class="limits">
      ${fields.map(
        ({ name, label, unit, scale, min, max }, index) =>
          html`<wt-number-stepper
            required
            name=${name}
            label=${label}
            unit=${unit}
            .error=${!feedback || feedback.checksNumber(name) ? errors[index] : ""}
            @focusout=${() => feedback?.leaveNumber(name)}
            .min=${min}
            .max=${max}
            .value=${display(name, scale)}
            ?disabled=${disabled}
            .decreaseLabel=${(label: string) => tf("booking.decrease", { label })}
            .increaseLabel=${(label: string) => tf("booking.increase", { label })}
            @wt-change=${({ detail: { value } }: CustomEvent<{ value: string }>) => {
              feedback?.editNumber(name);
              change(name, /^\d+$/.test(value) ? String(Number(value) * scale) : value);
            }}
          ></wt-number-stepper>`,
      )}
    </div>
  </wt-disclosure>`;
}
