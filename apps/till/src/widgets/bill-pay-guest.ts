import { html, type TemplateResult } from "lit";
import { guestBillLabelsFor } from "@waitron/country-packs";
import { decimal, isZeroDecimal } from "@waitron/shared";
import { guestLanguage, type GuestBillView } from "../state/guest-bill.js";
import type { GuestTipChosen } from "./guest-tip-steps.js";
import "./guest-bill.js";

export function guestBillHeading(view: GuestBillView, picked: string | null): string {
  return guestBillLabelsFor(guestLanguage(view, picked)).heading;
}

/** The guest's bill inside Pay. `done` hands back to the waiter with the guest's card tip, or with
 * null when the guest leaves none; a tip of €0.00 is none. */
export function guestBillPanel(
  view: GuestBillView,
  picked: string | null,
  tipOffered: boolean,
  pick: (code: string) => void,
  done: (tip: string | null) => void,
): TemplateResult {
  return html`<till-guest-bill
    .view=${view}
    .picked=${picked}
    .tipOffered=${tipOffered}
    @guest-bill-language=${(event: CustomEvent<{ code: string }>) => pick(event.detail.code)}
    @guest-bill-done=${(event: Event) => {
      event.stopPropagation();
      done(null);
    }}
    @guest-tip-done=${(event: CustomEvent<GuestTipChosen>) => {
      event.stopPropagation();
      const { amount } = event.detail;
      done(isZeroDecimal(decimal(amount)) ? null : amount);
    }}
  ></till-guest-bill>`;
}
