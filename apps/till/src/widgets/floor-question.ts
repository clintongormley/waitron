import { css, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { TableParty } from "../api/floor-api.js";
import { countText, t } from "../i18n/t.js";
import { countOf, decreaseLabel, increaseLabel } from "./count-row.js";

const SEATS_MAX = 999;

export function seatsFrom(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const seats = Number(trimmed);
  return seats >= 1 && seats <= SEATS_MAX ? seats : null;
}

export function knownGuestCount(parties: readonly (TableParty | null)[]): number | null {
  const seated = new Map(
    parties.filter((party) => party !== null).map((party) => [party.id, party]),
  );
  return seated.size === 1 ? ([...seated.values()][0]!.guestCount ?? null) : null;
}

export const floorQuestionStyles = css`
  wt-step-sheet {
    --wt-step-sheet-centered-width: var(--wt-till-floor-question-width);
  }
  .fields {
    display: grid;
    gap: var(--wt-space-4);
  }
  h2 {
    margin: 0;
    padding: var(--wt-space-4);
    font-size: var(--wt-font-size-xl);
    overflow-wrap: anywhere;
  }
  .question[data-invalid],
  h2[data-invalid] {
    color: var(--wt-color-danger);
  }
  wt-count-row {
    --wt-count-row-inset: 0;
    --wt-stepper-round-size: var(--wt-till-floor-seat-button-size);
    --wt-stepper-round-number: var(--wt-till-floor-seat-number-size);
    --wt-stepper-round-line: calc(
      (var(--wt-field-line-width) + var(--wt-field-line-width-active)) / 2
    );
    --wt-stepper-round-border: var(--wt-color-primary);
    --wt-stepper-round-mark: var(--wt-color-primary);
    --wt-stepper-round-gap: calc(var(--wt-space-5) + var(--wt-space-1));
  }
  wt-count-row::part(row) {
    flex-direction: column;
    align-items: center;
  }
  wt-count-row::part(label) {
    display: none;
  }
  [data-guest-count] {
    color: var(--wt-color-text-muted);
  }
  [data-guest-count] {
    margin: 0;
    text-align: center;
  }
  wt-foot-button-bar::part(footer) {
    padding-inline: 0;
    padding-block-end: 0;
  }
  wt-foot-button-bar wt-button {
    flex: 1 1 0;
  }
`;

export function floorSeatCount({
  value,
  error,
  disabled = false,
  guestCount,
  onChange,
  onKeydown,
}: {
  value: string;
  error: string;
  disabled?: boolean;
  guestCount: number | null;
  onChange: (event: CustomEvent<{ value: number | null }>) => void;
  onKeydown?: (event: KeyboardEvent) => void;
}) {
  return html`<wt-count-row
      name="seats"
      required
      .requiredLabel=${t("form.required")}
      variant="round"
      .min=${1}
      .max=${SEATS_MAX}
      .label=${t("floor.seats_label")}
      .decreaseLabel=${decreaseLabel}
      .increaseLabel=${increaseLabel}
      .value=${live(countOf(value))}
      .disabled=${disabled}
      .error=${error}
      @wt-count-change=${onChange}
      @keydown=${onKeydown ?? nothing}
    ></wt-count-row>
    ${guestCount === null ? nothing : html`<p data-guest-count>${countText(guestCount, "floor.seats_keep_guests", "floor.seats_keep_one_guest")}</p>`}`;
}
