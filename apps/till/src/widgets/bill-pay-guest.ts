import { html, type TemplateResult } from "lit";
import { guestBillLabelsFor } from "@waitron/country-packs";
import { guestLanguage, type GuestBillView } from "../state/guest-bill.js";
import "./guest-bill.js";

export function guestBillHeading(view: GuestBillView, picked: string | null): string {
  return guestBillLabelsFor(guestLanguage(view, picked)).heading;
}

export function guestBillPanel(
  view: GuestBillView,
  picked: string | null,
  pick: (code: string) => void,
  done: () => void,
): TemplateResult {
  return html`<till-guest-bill
    .view=${view}
    .picked=${picked}
    @guest-bill-language=${(event: CustomEvent<{ code: string }>) => pick(event.detail.code)}
    @guest-bill-done=${(event: Event) => {
      event.stopPropagation();
      done();
    }}
  ></till-guest-bill>`;
}
