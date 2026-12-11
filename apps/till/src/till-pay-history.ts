import { leaveCoordinatorFor, navigationGuardFor, type NavigationLeave } from "@waitron/ui";
import type { LitElement } from "lit";
import {
  isPayChild,
  isRefundPhase,
  opensOverPay,
  payChildOpensFrom,
  type PayChildStep,
  type PayPhase,
  type PayStep,
  type Step,
} from "./till-history-steps.js";

/** Whether the entry the browser now shows is a move between Pay's own screens, from the accepted
 * entry at `href`, which Pay's leave check does not ask about. */
export function withinPay(
  steps: ReadonlyMap<number, Step>,
  href: string,
  phase: string | null,
  pay: PayStep | undefined,
  step: Step | undefined,
): boolean {
  const from = new URL(href).pathname;
  const parent = from.slice(0, from.lastIndexOf("/") + 1);
  const previous = pay && steps.get(pay.index - 1);
  const next = pay && steps.get(pay.index + 1);
  return (
    (phase === "share" && location.pathname === parent + "split") ||
    (phase === "split" && location.pathname === parent + "pay") ||
    (pay !== undefined &&
      step?.retiredParent !== undefined &&
      step.retiredParent < pay.index - 1 &&
      previous?.epoch === pay.epoch &&
      previous.pathname === location.pathname) ||
    (opensOverPay(phase) &&
      step?.retiredParent !== undefined &&
      (location.pathname === from ||
        (phase === "items" &&
          location.pathname.startsWith(parent) &&
          isPayChild(location.pathname.slice(parent.length))))) ||
    (pay !== undefined &&
      pay.phase !== "receipt" &&
      next?.epoch === pay.epoch &&
      next.parent === pay.index &&
      opensOverPay(next.payment) &&
      location.pathname === parent + next.payment)
  );
}

/** Whether a payment window in `root` is busy or waiting on a confirmation, so Back keeps it. */
export function payDialogsLocked(root: ParentNode, phase: string | null): boolean {
  const bill = root.querySelector("till-bill-pay-dialog");
  const presented = root.querySelector("till-presented-pay-dialog");
  const found = root.querySelector("till-find-bill-dialog");
  return !!(
    bill?.busy ||
    ((isRefundPhase(phase) || bill?.paymentsOnly) &&
      root.querySelector("till-bill-refund-dialog")?.busy) ||
    (!bill?.paymentsOnly && bill?.confirmationLocked) ||
    presented?.busy ||
    presented?.confirmation ||
    found?.busy ||
    found?.unconfirmed
  );
}

/** The leave check of Back from Pay's child step `phase` to `parent`, when `destination` is it. */
export function payChildBack(
  host: LitElement,
  destination: string,
  phase: PayChildStep,
  parent: PayPhase,
): NavigationLeave | null {
  const from = new URL(navigationGuardFor(window)!.href).pathname;
  if (new URL(destination).pathname !== from.slice(0, -phase.length) + parent) return null;
  if (isRefundPhase(phase)) {
    if (phase === "refund" && parent === "payments") return null;
    const scope = host.renderRoot.querySelector(
      phase === "refund" ? "till-bill-refund-dialog" : "[data-refund-approval]",
    );
    const scopes = scope ? [scope] : [];
    const leave = leaveCoordinatorFor(host);
    if (!leave) return null;
    return {
      isDirty: () => leave.isDirty(scopes),
      request: (proceed, signal) =>
        leave.request({ scopes, reason: "navigation", proceed, signal }),
    };
  }
  const dialog = host.renderRoot.querySelector("till-bill-pay-dialog");
  return (
    dialog && {
      isDirty: () => dialog.payChildNeedsLeave(phase),
      request: (proceed, signal) => dialog.requestPayChildBack(phase, proceed, signal),
    }
  );
}

/** Whether Pay's `phase` may open from the `from` screen; `refundTrackable` says whether a refund
 * from Pay itself can be followed by its acknowledgment. */
export function payChildAllowed(
  phase: PayChildStep,
  from: PayPhase,
  refundTrackable: () => boolean,
): boolean {
  if (phase === "refund-approval") return from === "refund";
  if (phase === "refund" && from !== "payments" && !refundTrackable()) return false;
  const refundView = phase === "refund" || phase === "refund-acknowledgment";
  const refundFromOtherPhase =
    refundView &&
    (from === "payments" ||
      from === "confirm" ||
      from === "items-review" ||
      from === "amount-review" ||
      from === "second-card" ||
      from === "paid");
  if (
    (refundView || phase === "paid") &&
    from !== "pay" &&
    from !== "share" &&
    !refundFromOtherPhase
  )
    return false;
  return payChildOpensFrom(phase, from, refundFromOtherPhase);
}
