import { html, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { isValidGuestCount, MAX_GUEST_COUNT } from "@waitron/shared";
import { countOf, decreaseLabel, increaseLabel, textOf } from "./count-row.js";
import { t } from "../i18n/t.js";

/** null records no count for that side. */
export interface SplitGuestsDetail {
  staying: number | null;
  leaving: number | null;
}

/** A blank field records no count; anything else must be a whole number from 1. */
export function parseGuestCount(value: string): { guestCount: number | null } | undefined {
  const trimmed = value.trim();
  if (trimmed === "") return { guestCount: null };
  if (!/^[0-9]+$/.test(trimmed)) return undefined;
  const count = Number(trimmed);
  return isValidGuestCount(count) ? { guestCount: count } : undefined;
}

/** Two field values that record the same count, however spelled; two invalid ones only when they
 * match once trimmed. */
export function sameGuestCount(a: string, b: string): boolean {
  return canonical(a) === canonical(b);
}

function canonical(value: string): string {
  const parsed = parseGuestCount(value);
  return parsed === undefined ? `invalid:${value.trim()}` : String(parsed.guestCount);
}

export function guestsStepper(field: {
  text: string;
  disabled: boolean;
  error: string;
  max?: number;
  /** `text` is the count as the field's text: blank for none. */
  onChange: (event: Event, text: string) => void;
  name?: string;
  label?: string;
}): TemplateResult {
  return html`<wt-count-row
    name=${field.name ?? "guests"}
    clearable
    .min=${1}
    .max=${field.max ?? MAX_GUEST_COUNT}
    .label=${field.label ?? t("seat.guest_count")}
    .decreaseLabel=${decreaseLabel}
    .increaseLabel=${increaseLabel}
    .value=${live(countOf(field.text))}
    .disabled=${field.disabled}
    .error=${field.error}
    @wt-count-change=${(event: CustomEvent<{ value: number | null }>) =>
      field.onChange(event, textOf(event.detail.value))}
  ></wt-count-row>`;
}
