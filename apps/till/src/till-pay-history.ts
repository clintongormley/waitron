import { leaveCoordinatorFor, navigationGuardFor, type NavigationLeave } from "@waitron/ui";
import type { LitElement } from "lit";
import {
  beforeDuplicateSteps,
  isPayChild,
  isRefundPhase,
  opensOverPay,
  payChildOpensFrom,
  type PayChildStep,
  type PayParent,
  type PayPhase,
  type PayStep,
  type Position,
  type Step,
} from "./till-history-steps.js";
import type { TillNavigationScreen } from "./till-navigation.js";

/** The entry Back from Pay's `step` returns to: its parent, or the entry before a retired parent's
 * copies. */
export function payParentIndex(steps: ReadonlyMap<number, Step>, step: Step): number {
  return step.retiredParent === undefined
    ? step.parent
    : beforeDuplicateSteps(steps, step.retiredParent, step);
}

/** The entry Back from the receipt of a payment taken in Pay returns to: the one below the entry of
 * `collect`, the order collected, if Pay opened over it, or the one Pay opened from. */
export function payReceiptParent(
  steps: ReadonlyMap<number, Step>,
  pay: PayStep,
  collect: (Position & { billId: string }) | undefined,
): number {
  const page = collect && steps.get(collect.index);
  if (!page || collect.billId !== pay.counterBill) return pay.parent;
  // Pay may have opened from a copy of that entry, which a Forward left above it.
  return page.route === steps.get(pay.parent)?.route ? page.parent : pay.parent;
}

export function payChildParent(
  steps: ReadonlyMap<number, Step>,
  pay: PayStep,
  index = pay.index,
): PayParent | undefined {
  const step = steps.get(index);
  if (step?.epoch !== pay.epoch) return;
  const parentIndex = payParentIndex(steps, step);
  const parent = steps.get(parentIndex);
  if (parent?.epoch === pay.epoch && parent.payment !== undefined)
    return [parentIndex, parent.payment];
}

export function isDirectRefund(steps: ReadonlyMap<number, Step>, pay: PayStep): boolean {
  if (!isRefundPhase(pay.phase)) return false;
  const index = pay.phase === "refund-approval" ? payChildParent(steps, pay)?.[0] : pay.index;
  const step = index === undefined ? undefined : steps.get(index);
  return step !== undefined && payParentIndex(steps, step) === pay.parent;
}

export function* payAncestors(
  steps: ReadonlyMap<number, Step>,
  pay: PayStep,
): IterableIterator<PayParent> {
  for (
    let parent = payChildParent(steps, pay);
    parent;
    parent = payChildParent(steps, pay, parent[0])
  )
    yield parent;
}

/** Whether skipping back from Pay at `phase` to the step showing `target` passes the leave check
 * unasked. */
export function leavesRetiredPay(
  host: LitElement,
  phase: PayPhase,
  target: PayPhase | undefined,
): boolean {
  return (
    phase === "refund" ||
    phase === "items" ||
    (phase === "items-review" && target === "items") ||
    (phase === "share" && target === "split") ||
    (phase === "cash" &&
      host.renderRoot.querySelector("till-bill-pay-dialog")?.payChildNeedsLeave("cash") === false)
  );
}

/** Whether `position` shows Pay's step `pay`: itself, or a window's step above it whose page is
 * Pay's entry or an entry below it, which a Forward rewrote from closed windows' steps into copies
 * of Pay; `route` is the address's route without its window count. */
export function showsPay(
  pay: PayStep | undefined,
  position: Position | undefined,
  shown: number,
  route: string,
): pay is PayStep {
  if (pay?.epoch !== position?.epoch || pay?.route !== route || !position) return false;
  const page = position.index - shown;
  return pay.index === page || (page < pay.index && pay.index < position.index);
}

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

/** Closes Pay's child step `phase`, which Back has left. */
export function leavePayChild(
  screen: Pick<TillNavigationScreen, "closeRefundFromHistory" | "closeRefundApprovalFromHistory">,
  dialog: HTMLElementTagNameMap["till-bill-pay-dialog"] | null,
  phase: PayChildStep,
): void {
  if (phase === "refund") screen.closeRefundFromHistory();
  else if (phase === "refund-approval") screen.closeRefundApprovalFromHistory();
  else dialog?.leavePayChild(phase);
}
