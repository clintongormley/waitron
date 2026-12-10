import {
  navigationGuardFor,
  openSurfaces,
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

/** The latest open window, sheet or action menu: the walk reaches what is drawn inside a window
 * after that window, and what the latest window covers is left out. */
function latestWindow(): OrderWindow | undefined {
  return [...openSurfaces(document)]
    .filter((surface) => !underModal(surface))
    .map(windowOf)
    .filter(
      (each): each is OrderWindow =>
        each instanceof WtDialog || each instanceof WtRowActions || each instanceof WtStepSheet,
    )
    .at(-1);
}

/** Back or Forward pressed while a window, sheet or action menu is open over a table's order,
 * drawn by the order screen or by the app, asks the latest one to close and goes nowhere else. The
 * till's own history moves go through `go`, which no window stops. */
export class OrderWindowBack {
  #ownMove = false;
  #asked?: OrderWindow;

  go(delta: number): void {
    // A move made while another is being decided is undone without a leave check to clear this.
    this.#ownMove = !navigationGuardFor(window)?.hasPendingNavigation;
    history.go(delta);
  }

  /** `overOrder` says whether a table's order is the page shown, with no payment step over it. */
  before(
    leave: NavigationLeave,
    writing: () => boolean,
    overOrder: () => boolean,
  ): NavigationLeave {
    return {
      isDirty: () => {
        this.#asked = writing() ? undefined : this.#latest(overOrder);
        return this.#asked !== undefined || leave.isDirty();
      },
      request: async (...move) => {
        const asked = this.#asked;
        if (!asked) return leave.request(...move);
        if (asked instanceof WtRowActions) asked.hide({ restoreFocus: true });
        else if (asked instanceof WtStepSheet) asked.requestClose();
        // Not awaited: the window may ask about unsaved changes, and Back then closes that question.
        else void asked.requestClose("navigation");
        return "kept";
      },
    };
  }

  #latest(overOrder: () => boolean): OrderWindow | undefined {
    const own = this.#ownMove;
    this.#ownMove = false;
    return own || !overOrder() ? undefined : latestWindow();
  }
}
