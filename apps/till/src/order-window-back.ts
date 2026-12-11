import {
  drawnInside,
  navigationGuardFor,
  openWindows,
  underModal,
  WtDialog,
  WtRowActions,
  WtStepSheet,
  type NavigationLeave,
} from "@waitron/ui";

type OrderWindow = WtDialog | WtRowActions | WtStepSheet;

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

/** The open windows, the earliest opened first, leaving out Pay and what it draws. */
function openOutsidePay(): Element[] {
  const open = openWindows();
  const pay = open
    .map(hostOf)
    .filter((host): host is Element => host?.localName === "till-bill-pay-dialog");
  return open.filter((each) => !pay.some((host) => drawnInside(each, host)));
}

/** The windows, sheets and action menus open over the order, the earliest opened first, leaving
 * out Pay and what it draws. */
export function orderWindows(): OrderWindow[] {
  return openOutsidePay().map(closerOf).filter(isOrderWindow);
}

/** The latest open window, sheet or action menu that the latest modal window does not cover. */
function latestWindow(): OrderWindow | undefined {
  const latest = openOutsidePay()
    .filter((each) => !underModal(each))
    .at(-1);
  const closer = latest && closerOf(latest);
  return closer && isOrderWindow(closer) ? closer : undefined;
}

const windowStep = /\/window\/\d+$/;

/** Whether a Forward being decided reaches a window's step over the order shown: no window opens
 * there, so nothing on screen changes. */
function forwardOntoOwnWindowStep(): boolean {
  const guard = navigationGuardFor(window);
  if (!guard?.forward || !windowStep.test(location.pathname)) return false;
  const order = (pathname: string) => pathname.replace(windowStep, "");
  return order(location.pathname) === order(new URL(guard.href).pathname);
}

/** Back pressed while a window, sheet or action menu is open over a table's order, drawn by the
 * order screen or by the app, asks the latest one to close and goes nowhere else. Forward asks
 * none. The till's own history moves go through `go`, which no window stops, and `remove`, which
 * puts no leave question either. */
export class OrderWindowBack {
  #ownMove = false;
  #removal = false;
  #asked?: OrderWindow;

  /** Whether a move made through `go` or `remove` has not yet arrived. */
  get moving(): boolean {
    return this.#ownMove || this.#removal;
  }

  go(delta: number): void {
    // A move made while another is being decided is undone without a leave check to clear this.
    this.#ownMove = !navigationGuardFor(window)?.hasPendingNavigation;
    history.go(delta);
  }

  remove(delta: number): void {
    this.#removal = true;
    history.go(delta);
  }

  /** `overOrder` says whether a table's order is the page shown, with no payment step over it;
   * `settled` hears each leave request end. */
  before(
    leave: NavigationLeave,
    writing: () => boolean,
    overOrder: () => boolean,
    settled: () => void,
  ): NavigationLeave {
    return {
      isDirty: () => {
        if (this.#removal || forwardOntoOwnWindowStep()) {
          this.#removal = false;
          this.#asked = undefined;
          return false;
        }
        this.#asked = writing() ? undefined : this.#latest(overOrder);
        return this.#asked !== undefined || leave.isDirty();
      },
      request: async (...move) => {
        try {
          const asked = this.#asked;
          if (!asked) return await leave.request(...move);
          if (asked instanceof WtRowActions) asked.hide({ restoreFocus: true });
          // Not awaited: the window may ask about unsaved changes, and Back then closes that question.
          else void asked.requestClose("navigation");
          return "kept";
        } finally {
          settled();
        }
      },
    };
  }

  #latest(overOrder: () => boolean): OrderWindow | undefined {
    const own = this.#ownMove;
    this.#ownMove = false;
    return own || !overOrder() || navigationGuardFor(window)?.forward ? undefined : latestWindow();
  }
}
