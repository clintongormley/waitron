import { currentLocale } from "@waitron/dashboard-kit";
import { html } from "lit";
import "@waitron/ui/src/components/wt-number-stepper.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import type { BookingProfile } from "../../online/profile.js";
import { t, tf } from "../strings.js";

export type Change = CustomEvent<{ value: string }>;
export type Editable<T> = T extends object
  ? {
      [K in keyof T]: K extends
        "partiesOver" | "lessThanHours" | "largestParty" | "guestsPerTime" | "walkInTables"
        ? T[K] | string
        : Editable<T[K]>;
    }
  : T;
type Accept = Editable<BookingProfile["accept"]>;
export const typedCount = (text: string) =>
  /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : text;
export type Feedback = { errors: Record<string, string>; leave: (key: string) => void };

export function limitField(
  label: string,
  value: number | null | string,
  max: number,
  placeholder: string,
  disabled: boolean,
  change: (value: number | null | string) => void,
  key: string,
  feedback?: Feedback,
) {
  return html`<wt-number-stepper
    clearable
    ?data-default=${value === null}
    min="1"
    .max=${max}
    .label=${label}
    .value=${String(value ?? "")}
    .unit=${value === null ? placeholder || " " : key === "notice" ? "h" : value === 1 ? t("booking.single_unit") : t("booking.guest_unit")}
    .error=${feedback?.errors[key] ?? ""}
    @focusout=${() => feedback?.leave(key)}
    ?disabled=${disabled}
    .increaseLabel=${(label: string) => tf("booking.increase", { label })}
    .decreaseLabel=${(label: string) => tf("booking.decrease", { label })}
    @wt-change=${(e: Change) => change(e.detail.value === "" ? null : typedCount(e.detail.value))}
  ></wt-number-stepper>`;
}

export function acceptSection(
  a: Accept,
  disabled: boolean,
  set: (answer: Accept) => void,
  feedback?: Feedback,
) {
  return html`<h3>${t("booking.accept")}</h3>
    <wt-segmented-control
      hide-label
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
        ? html`<div class=${currentLocale() === "eu-ES" ? "pair wide" : "pair"}>
            ${limitField(t("booking.over"), a.partiesOver, 999, t("booking.off"), disabled, (partiesOver) => set({ ...a, partiesOver }), "over", feedback)}
            ${limitField(t("booking.notice"), a.lessThanHours, 720, t("booking.off"), disabled, (lessThanHours) => set({ ...a, lessThanHours }), "notice", feedback)}
          </div>`
        : ""
    }`;
}
