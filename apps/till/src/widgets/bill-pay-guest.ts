import { html, type TemplateResult } from "lit";
import { DEFAULT_TIP_RATES } from "@waitron/shared";
import { guestBillLabelsFor } from "@waitron/country-packs";
import { guestLanguage, type GuestBillView } from "../state/guest-bill.js";
import type { GuestShare, GuestTipDone } from "./guest-share.js";
import type { PayHistory } from "./split-equally-pay.js";
import "./guest-bill.js";

/** What Pay keeps of the guest's bill while it shows: the language picked and the step of Pay's
 * history open over it, if any, which names Pay's window. */
export interface GuestPayState {
  picked: string | null;
  step: "guest-tip" | "guest-custom" | null;
}

export const GUEST_START: GuestPayState = { picked: null, step: null };

export function guestBillHeading(
  view: GuestBillView,
  state: GuestPayState,
  share: GuestShare | null = null,
): string {
  const labels = guestBillLabelsFor(guestLanguage(view, state.picked));
  if (state.step === "guest-custom") return labels.customHeading;
  if (share !== null) return labels.shareHeading;
  return state.step === "guest-tip" ? labels.tipHeading : labels.heading;
}

/** What Pay does for the guest's bill. The tip's step and the custom amount's are steps of Pay's
 * history, each opened here and left by `back`; `done` hands back the guest's card tip and the
 * percentage it was chosen as, null for a typed amount, or two nulls when the guest leaves none. */
export interface GuestBillActions {
  history?: Pick<PayHistory, "enterPayChild">;
  change(state: GuestPayState): void;
  back(step: "guest-tip" | "guest-custom"): void;
  done(tip: string | null, percent: number | null): void;
}

/** The guest's bill inside Pay, or with `share` one guest's share of it. */
export function guestBillPanel(
  view: GuestBillView,
  state: GuestPayState,
  tipOffered: boolean,
  actions: GuestBillActions,
  share: GuestShare | null = null,
  tipRates: readonly string[] = DEFAULT_TIP_RATES,
): TemplateResult {
  return html`<till-guest-bill
    .view=${view}
    .picked=${state.picked}
    .tipOffered=${tipOffered}
    .tipRates=${tipRates}
    .tipStep=${state.step !== null}
    .customStep=${state.step === "guest-custom"}
    .share=${share}
    @guest-bill-language=${(event: CustomEvent<{ code: string }>) =>
      actions.change({ ...state, picked: event.detail.code })}
    @guest-bill-tip-step=${(event: CustomEvent<{ tip: boolean }>) => {
      if (!event.detail.tip) return actions.back("guest-tip");
      actions.history?.enterPayChild("guest-tip");
      actions.change({ ...state, step: "guest-tip" });
    }}
    @guest-bill-custom-step=${(event: CustomEvent<{ custom: boolean }>) => {
      if (!event.detail.custom) return actions.back("guest-custom");
      actions.history?.enterPayChild("guest-custom");
      actions.change({ ...state, step: "guest-custom" });
    }}
    @guest-bill-done=${(event: Event) => {
      event.stopPropagation();
      actions.done(null, null);
    }}
    @guest-bill-tip-done=${(event: CustomEvent<GuestTipDone>) => {
      event.stopPropagation();
      actions.done(event.detail.amount, event.detail.percent);
    }}
  ></till-guest-bill>`;
}
