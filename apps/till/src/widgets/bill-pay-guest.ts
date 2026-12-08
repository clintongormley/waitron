import { html, type TemplateResult } from "lit";
import { guestBillLabelsFor } from "@waitron/country-packs";
import { guestLanguage, type GuestBillView } from "../state/guest-bill.js";
import { guestTipLeavable } from "../state/guest-tip.js";
import type { PayHistory } from "./split-equally-pay.js";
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

export function guestTipShown(view: GuestBillView | null, tipOffered: boolean): boolean {
  return tipOffered && view !== null && guestTipLeavable(view.total);
}

/** What Pay does for the guest's bill. The tip's step is a step of Pay's history, opened here and
 * left by `back`; `done` hands back to the waiter with the guest's card tip, or with null when the
 * guest leaves none. */
export interface GuestBillActions {
  history?: Pick<PayHistory, "enterPayChild">;
  change(state: GuestPayState): void;
  back(): void;
  done(tip: string | null): void;
}

/** The guest's bill inside Pay. */
export function guestBillPanel(
  view: GuestBillView,
  state: GuestPayState,
  tipOffered: boolean,
  actions: GuestBillActions,
): TemplateResult {
  return html`<till-guest-bill
    .view=${view}
    .picked=${state.picked}
    .tipOffered=${tipOffered}
    .tipStep=${state.tip}
    @guest-bill-language=${(event: CustomEvent<{ code: string }>) =>
      actions.change({ ...state, picked: event.detail.code })}
    @guest-bill-tip-step=${(event: CustomEvent<{ tip: boolean }>) => {
      if (!event.detail.tip) return actions.back();
      actions.history?.enterPayChild("guest-tip");
      actions.change({ ...state, tip: true });
    }}
    @guest-bill-done=${(event: Event) => {
      event.stopPropagation();
      actions.done(null);
    }}
    @guest-bill-tip-done=${(event: CustomEvent<{ amount: string }>) => {
      event.stopPropagation();
      actions.done(event.detail.amount);
    }}
  ></till-guest-bill>`;
}
