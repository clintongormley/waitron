import {
  navigationGuardFor,
  openSurfaces,
  renderedParent,
  underModal,
  WtDialog,
  WtRowActions,
  WtStepSheet,
  type NavigationLeave,
} from "@waitron/ui";

type OrderWindow = WtDialog | WtRowActions | WtStepSheet;

/** The component that closes `surface`: a modal step sheet's own dialog leaves that to the sheet. */
function windowOf(surface: Element): Element {
  const { host } = surface.getRootNode() as ShadowRoot;
  const outer = host instanceof WtDialog && (host.getRootNode() as ShadowRoot).host;
  return outer instanceof WtStepSheet ? outer : host;
}

function isOrderWindow(each: Element): each is OrderWindow {
  return each instanceof WtDialog || each instanceof WtRowActions || each instanceof WtStepSheet;
}

/** The latest open window, sheet or action menu: the walk reaches what is drawn inside a window
 * after that window, and what the latest window covers is left out. */
function latestWindow(): OrderWindow | undefined {
  return [...openSurfaces(document)]
    .filter((surface) => !underModal(surface))
    .map(windowOf)
    .filter(isOrderWindow)
    .at(-1);
}

function insidePay(node: Node): boolean {
  for (let at: Node | null = node; at; at = renderedParent(at))
    if (at instanceof Element && at.localName === "till-bill-pay-dialog") return true;
  return false;
}

/** How many windows, sheets and action menus are open, leaving out Pay and what it draws. An
 * action menu drawn as a bottom sheet is one window. */
export function openOrderWindows(): number {
  const open = new Set<OrderWindow>();
  for (const surface of openSurfaces(document)) {
    const each = windowOf(surface);
    if (!isOrderWindow(each) || insidePay(each)) continue;
    const { host } = each.getRootNode() as ShadowRoot;
    if (each instanceof WtStepSheet && host instanceof WtRowActions) continue;
    open.add(each);
  }
  return open.size;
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
          else if (asked instanceof WtStepSheet) asked.requestClose();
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
