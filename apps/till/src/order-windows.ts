import {
  navigationGuardFor,
  openWindows,
  renderedParent,
  underModal,
  WtDialog,
  WtRowActions,
  WtStepSheet,
} from "@waitron/ui";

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

/** Whether Pay, or the Counter's own payment, draws `each`. */
function insidePay(each: Element): boolean {
  let tender = false;
  for (let at = renderedParent(each); at; at = renderedParent(at)) {
    if (!(at instanceof Element)) continue;
    if (at.localName === payHost) return true;
    if (tender && at.localName === "till-counter-screen") return true;
    tender ||= at.localName === "till-tender-pay";
  }
  return false;
}

/** The open windows, the earliest opened first, leaving out what Pay or the Counter's own payment
 * draws. */
function openOutsidePay(): Element[] {
  return openWindows().filter((each) => !insidePay(each));
}

/** The hosts of Pay's phase windows, besides the refund approval's PIN (`phaseHostOf`): each draws
 * one of Pay's own steps, which carries its own address, so its own window takes no window step. */
const payPhaseHosts = new Set([
  payHost,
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

/** The open windows opened after Pay's current phase window, which is the latest one that is a
 * phase host's earliest open window; none while no phase window is open. */
function openOverPay(): Element[] {
  const open = openWindows();
  const hosts = new Set<Element>();
  let cut = -1;
  open.forEach((each, at) => {
    const host = phaseHostOf(each);
    if (host && !hosts.has(host)) {
      hosts.add(host);
      cut = at;
    }
  });
  return cut < 0 ? [] : open.slice(cut + 1);
}

/** The windows, sheets and action menus open over the page shown, the earliest opened first: over
 * Pay, those opened over its current phase window; over any other page, all but what Pay or the
 * Counter's own payment draws. */
export function orderWindows(overPay = false): OrderWindow[] {
  return (overPay ? openOverPay() : openOutsidePay()).map(closerOf).filter(isOrderWindow);
}

/** The latest open window, sheet or action menu that {@link orderWindows} counts and the latest
 * modal window does not cover. */
export function latestWindow(overPay = false): OrderWindow | undefined {
  const open = overPay ? openOverPay() : openOutsidePay();
  const latest = open.filter((each) => !underModal(each)).at(-1);
  const closer = latest && closerOf(latest);
  return closer && isOrderWindow(closer) ? closer : undefined;
}

const windowStep = /\/window\/\d+$/;

/** Whether a Forward being decided reaches a window's step over the page shown: no window opens
 * there, so nothing on screen changes. */
export function forwardOntoOwnWindowStep(): boolean {
  const guard = navigationGuardFor(window);
  if (!guard?.forward || !windowStep.test(location.pathname)) return false;
  const order = (pathname: string) => pathname.replace(windowStep, "");
  return order(location.pathname) === order(new URL(guard.href).pathname);
}
