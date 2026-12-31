import { html } from "lit";
import "@waitron/ui/src/components/wt-number-stepper.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import type { BookingProfile } from "../../online/profile.js";
import { t, tf } from "../strings.js";

export type Change = CustomEvent<{ value: string }>;
type Accept = BookingProfile["accept"];

export function limitField(
  label: string,
  value: number | null,
  max: number,
  placeholder: string,
  disabled: boolean,
  change: (value: number | null) => void,
  unit = t("booking.guest_unit"),
) {
  return html`<wt-number-stepper
    clearable
    min="1"
    .max=${max}
    .label=${label}
    .placeholder=${placeholder}
    .value=${String(value ?? "")}
    .unit=${value === null ? "" : unit}
    ?disabled=${disabled}
    .increaseLabel=${(label: string) => tf("booking.increase", { label })}
    .decreaseLabel=${(label: string) => tf("booking.decrease", { label })}
    @wt-change=${(e: Change) => change(e.detail.value === "" ? null : Number(e.detail.value))}
  ></wt-number-stepper>`;
}

export function acceptSection(
  a: Accept,
  disabled: boolean,
  set: (answer: Accept) => void,
  error = "",
) {
  return html`<h3>${t("booking.accept")}</h3>
    <wt-segmented-control
      hide-label
      .error=${error}
      .label=${t("booking.accept")}
      ?disabled=${disabled}
      .options=${(["never", "sometimes", "always"] as const).map((value) => ({ value, label: t(`booking.${value}`) }))}
      .value=${a.kind}
      @wt-change=${(e: Change) => {
        const kind = e.detail.value as Accept["kind"];
        set(kind === "sometimes" ? { kind, partiesOver: null, lessThanHours: null } : { kind });
      }}
    ></wt-segmented-control>
    ${
      a.kind === "sometimes"
        ? html`<div class="pair">
            ${limitField(t("booking.over"), a.partiesOver, 999, t("booking.off"), disabled, (partiesOver) => set({ ...a, partiesOver }))}
            ${limitField(t("booking.notice"), a.lessThanHours, 720, t("booking.off"), disabled, (lessThanHours) => set({ ...a, lessThanHours }), "h")}
          </div>`
        : ""
    }`;
}
