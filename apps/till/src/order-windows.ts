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

/** Whether Pay, or the Counter's own payment, draws `each`. */
function insidePay(each: Element): boolean {
  let tender = false;
  for (let at = renderedParent(each); at; at = renderedParent(at)) {
    if (!(at instanceof Element)) continue;
    if (at.localName === "till-bill-pay-dialog") return true;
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

/** The windows, sheets and action menus open over the page shown, the earliest opened first,
 * leaving out what Pay or the Counter's own payment draws. */
export function orderWindows(): OrderWindow[] {
  return openOutsidePay().map(closerOf).filter(isOrderWindow);
}

/** The latest open window, sheet or action menu that the latest modal window does not cover. */
export function latestWindow(): OrderWindow | undefined {
  const latest = openOutsidePay()
    .filter((each) => !underModal(each))
    .at(-1);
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
