import { html } from "lit";
import "../components/wt-input.js";
import { paymentNoteLabel } from "../booking-payment-line.js";

/** The optional Note under Outside Waitron, on money received or refunded there. */
export function outsideNote({
  locale,
  value,
  busy = false,
  change,
  name = "outside-note",
  autocomplete = "off",
  keydown,
}: {
  locale: string;
  value: string;
  busy?: boolean;
  change: (value: string) => void;
  name?: string;
  autocomplete?: string;
  keydown?: (event: KeyboardEvent) => void;
}) {
  return html`<wt-input
    name=${name}
    autocomplete=${autocomplete}
    label=${paymentNoteLabel(locale)}
    maxlength="200"
    .value=${value}
    .disabled=${busy}
    @keydown=${keydown}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      change(event.detail.value);
    }}
  ></wt-input>`;
}
