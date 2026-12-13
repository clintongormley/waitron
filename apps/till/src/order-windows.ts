import {
  leaveCoordinatorFor,
  navigationGuardFor,
  openWindows,
  renderedParent,
  underModal,
  WtDialog,
  WtRowActions,
  WtStepSheet,
} from "@waitron/ui";
import { windowStep } from "./till-history-steps.js";
import type { TillPresentedPayDialog } from "./widgets/presented-pay-dialog.js";

export type OrderWindow = WtDialog | WtRowActions | WtStepSheet;

function hostOf(each: Element): Element | undefined {
  const root = each.getRootNode();
  return root instanceof ShadowRoot ? root.host : undefined;
}

/** The component that closes `each`: a modal step sheet's own dialog leaves that to the sheet. */
function closerOf(each: Element): Element {
  const host = hostOf(each);
  return each instanceof WtDialog && host instanceof WtStepSheet ? host : each;
}

function isOrderWindow(each: Element): each is OrderWindow {
  return each instanceof WtDialog || each instanceof WtRowActions || each instanceof WtStepSheet;
}

const payHost = "till-bill-pay-dialog";

/** Whether Pay draws `each`. */
function insidePay(each: Element): boolean {
  for (let at = renderedParent(each); at; at = renderedParent(at))
    if (at instanceof Element && at.localName === payHost) return true;
  return false;
}

/** The open windows, the earliest opened first, leaving out what Pay draws. */
function openOutsidePay(): Element[] {
  return openWindows().filter((each) => !insidePay(each));
}

/** Pay's own step already accounts for the phase window, except for the Pay Find a bill's window
 * opens over itself. */
const payPhaseHosts = new Set([
  payHost,
  "till-find-bill-dialog",
  "till-presented-pay-dialog",
  "till-bill-refund-dialog",
  "till-settlement-document-dialog",
]);

function phaseHostOf(each: Element): Element | undefined {
  const host = hostOf(closerOf(each));
  if (!host) return undefined;
  const refundApproval =
    host.localName === "till-supervisor-override-dialog" &&
    host.hasAttribute("data-refund-approval");
  return refundApproval || payPhaseHosts.has(host.localName) ? host : undefined;
}

/** The last host to open its first window sets the boundary for all hosts. A screen that
 * replaces the parent dialog's content, and the Pay Find a bill's window opens over itself, each
 * take the first window step themselves. */
function openOverPay(): Element[] {
  const open = openWindows();
  const hosts = new Set<Element>();
  let cut = -1;
  open.forEach((each, at) => {
    const host = phaseHostOf(each);
    if (host && !hosts.has(host)) {
      const overFoundBill =
        host.localName === "till-presented-pay-dialog" &&
        [...hosts].some((earlier) => earlier.localName === "till-find-bill-dialog");
      hosts.add(host);
      cut =
        overFoundBill ||
        each.hasAttribute("data-presented-pay-step") ||
        each.hasAttribute("data-paid-delivery-screen")
          ? at
          : at + 1;
    }
  });
  return cut < 0 ? [] : open.slice(cut);
}

/** The windows, sheets and action menus open over the page shown, the earliest opened first: over
 * Pay, those opened over its current phase window; over any other page, all but what Pay draws. */
export function orderWindows(overPay = false): OrderWindow[] {
  return (overPay ? openOverPay() : openOutsidePay()).map(closerOf).filter(isOrderWindow);
}

/** The latest open window, sheet or action menu that {@link orderWindows} counts and the latest
 * modal window does not cover; none where that is Pay holding a payment the box did not answer,
 * which the till's own Pay lock keeps (`payDialogsLocked`). */
export function latestWindow(overPay = false): OrderWindow | undefined {
  const open = overPay ? openOverPay() : openOutsidePay();
  const latest = open.filter((each) => !underModal(each)).at(-1);
  const host = latest && hostOf(latest);
  if (
    host?.localName === "till-presented-pay-dialog" &&
    (host as TillPresentedPayDialog).confirmation
  )
    return undefined;
  const closer = latest && closerOf(latest);
  return closer && isOrderWindow(closer) ? closer : undefined;
}

/** Why Back closes `each`. On the presented Pay with nothing typed, as Escape, which leaves Cash,
 * Other card machine or the demo reader for Pay's choices before it closes Pay; with something
 * typed, as a table's Pay does: it asks, and Discard closes Pay. */
export function backReason(each: WtDialog | WtStepSheet): "escape" | "navigation" {
  const host = hostOf(each);
  if (host?.localName !== "till-presented-pay-dialog") return "navigation";
  return leaveCoordinatorFor(host as HTMLElement)?.isDirty([host]) ? "navigation" : "escape";
}

/** Whether a Forward being decided reaches a window's step over the page shown: no window opens
 * there, so nothing on screen changes. */
export function forwardOntoOwnWindowStep(): boolean {
  const guard = navigationGuardFor(window);
  if (!guard?.forward || !windowStep.test(location.pathname)) return false;
  const order = (pathname: string) => pathname.replace(windowStep, "");
  return order(location.pathname) === order(new URL(guard.href).pathname);
}
