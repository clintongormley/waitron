import { html, type TemplateResult } from "lit";
import { guestBillLabelsFor } from "@waitron/country-packs";
import { decimal, isZeroDecimal } from "@waitron/shared";
import { guestLanguage, type GuestBillView } from "../state/guest-bill.js";
import type { GuestTipChosen } from "./guest-tip-steps.js";
import "./guest-bill.js";

/** What Pay keeps of the guest's bill while it shows: the language picked and whether the tip's
 * step is open, which names Pay's window. */
export interface GuestPayState {
  picked: string | null;
  tip: boolean;
}

export const GUEST_START: GuestPayState = { picked: null, tip: false };

export function guestBillHeading(view: GuestBillView, state: GuestPayState): string {
  const labels = guestBillLabelsFor(guestLanguage(view, state.picked));
  return state.tip ? labels.tipHeading : labels.heading;
}

/** The guest's bill inside Pay. `done` hands back to the waiter with the guest's card tip, or with
 * null when the guest leaves none; a tip of €0.00 is none. */
export function guestBillPanel(
  view: GuestBillView,
  state: GuestPayState,
  tipOffered: boolean,
  change: (state: GuestPayState) => void,
  done: (tip: string | null) => void,
): TemplateResult {
  return html`<till-guest-bill
    .view=${view}
    .picked=${state.picked}
    .tipOffered=${tipOffered}
    @guest-bill-language=${(event: CustomEvent<{ code: string }>) =>
      change({ ...state, picked: event.detail.code })}
    @guest-tip-step=${(event: CustomEvent<{ tip: boolean }>) =>
      change({ ...state, tip: event.detail.tip })}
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
