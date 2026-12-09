import {
  navigationGuardFor,
  openModalsInside,
  type NavigationLeave,
  type WtDialog,
} from "@waitron/ui";

/** Back or Forward pressed while a window is open over a table's order asks that window to close
 * and goes nowhere else. The till's own history moves go through `go`, which no window stops. */
export class OrderWindowBack {
  #ownMove = false;
  #asked?: WtDialog;

  go(delta: number): void {
    // A move made while another is being decided is undone without a leave check to clear this.
    this.#ownMove = !navigationGuardFor(window)?.hasPendingNavigation;
    history.go(delta);
  }

  /** `order` is the table's order screen, or null where its windows do not take Back. */
  before(
    leave: NavigationLeave,
    writing: () => boolean,
    order: () => Element | null,
  ): NavigationLeave {
    return {
      isDirty: () => {
        this.#asked = writing() ? undefined : this.#latest(order());
        return this.#asked !== undefined || leave.isDirty();
      },
      request: async (...move) => {
        if (!this.#asked) return leave.request(...move);
        await this.#asked.requestClose("navigation");
        return "kept";
      },
    };
  }

  #latest(order: Element | null): WtDialog | undefined {
    const own = this.#ownMove;
    this.#ownMove = false;
    return own || !order ? undefined : (openModalsInside(order)[0] as WtDialog | undefined);
  }
}
