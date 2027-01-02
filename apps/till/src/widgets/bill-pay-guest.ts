import { html, type TemplateResult } from "lit";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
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
  step: "guest-custom" | null;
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
  return labels.heading;
}

export interface GuestBillActions {
  history?: Pick<PayHistory, "enterPayChild">;
  change(state: GuestPayState): void;
  back(step: "guest-custom"): void;
  done(tip: string | null, percent: number | null): void;
}

/** The guest's bill inside Pay, or with `share` one guest's share of it. */
export function guestBillPanel(
  view: GuestBillView,
  state: GuestPayState,
  tipOffered: boolean,
  actions: GuestBillActions,
  share: GuestShare | null = null,
  tips?: Pick<TillBillPayDialog, "tipRates" | "showTipsImmediately">,
  docked = false,
): TemplateResult {
  return html`<till-guest-bill
    .view=${view}
    .picked=${state.picked}
    .tipOffered=${tipOffered}
    .docked=${docked}
    .showTipsImmediately=${tips?.showTipsImmediately ?? false}
    .tipRates=${tips?.tipRates ?? DEFAULT_TIP_RATES}
    .customStep=${state.step === "guest-custom"}
    .share=${share}
    @guest-bill-language=${(event: CustomEvent<{ code: string }>) =>
      actions.change({ ...state, picked: event.detail.code })}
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
