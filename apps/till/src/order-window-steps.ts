import {
  navigationGuardFor,
  onWindowToggle,
  WtRowActions,
  type NavigationLeave,
} from "@waitron/ui";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import {
  backReason,
  forwardOntoOwnWindowStep,
  latestWindow,
  orderWindows,
  type OrderWindow,
} from "./order-windows.js";

export interface WindowStepsHost {
  /** Pages with their own history steps can opt out here. See pageTakesWindowSteps. */
  takesWindowSteps(overPay: boolean): boolean;
  /** Whether that page is Pay, where only the windows opened over its current screen count. */
  overPay(): boolean;
  /** How many window steps the current entry's address holds. */
  shown(): number;
  /** Adds the step of the `count`th open window. */
  push(count: number): void;
  /** Rewrites the current entry to `count` window steps, and Back from it skips its copy. */
  replace(count: number): void;
  /** Whether the till is writing an address itself, which no window stops. */
  writing(): boolean;
}

/** How long the till's own move may still arrive after a Forward, before it counts as dropped. */
export const OWN_MOVE_WAIT_MS = 500;

/** Keeps one history step above a page that takes them for each window open over it: a window that
 * opens adds its step, and one that closes, by Back or any other way, removes it. Back pressed
 * while a window, sheet or action menu is open over that page, drawn by the page, by Pay or by the
 * app, asks the latest one to close, unless that is Pay holding a payment the box did not answer,
 * which the till's Pay lock keeps ({@link latestWindow}), and goes nowhere else; Forward asks none. */
export class OrderWindowSteps implements ReactiveController {
  #stop?: () => void;
  #timer?: ReturnType<typeof setTimeout>;
  #ownMove = false;
  /** The step removal under way: the history index it ends at, and the one last seen. */
  #removal?: { to: number; at: number };
  #retry?: ReturnType<typeof setTimeout>;
  #pageEntryWhen?: () => boolean;
  #asked?: OrderWindow;
  readonly #waiting: ((arrived: boolean) => void)[] = [];

  constructor(
    host: ReactiveControllerHost,
    private readonly steps: WindowStepsHost,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    this.#stop = onWindowToggle(() => this.schedule());
  }

  hostDisconnected(): void {
    this.#stop?.();
    clearTimeout(this.#timer);
    this.#timer = undefined;
    clearTimeout(this.#retry);
    this.#removal = undefined;
    this.#pageEntryWhen = undefined;
    for (const settle of this.#waiting.splice(0)) settle(false);
  }

  /** Runs `action` now, or once the step removal under way or waiting to start has arrived, and
   * never if the till leaves the page first: until then history shows an entry the removal is about
   * to leave, and a move made meanwhile would be undone by it. */
  afterRemoval(action: () => void): void {
    if (this.#holding()) this.#waiting.push((arrived) => arrived && action());
    else action();
  }

  /** Goes back over the window steps the address shows, their windows open or not, to the page's
   * own entry, as a step removal. While a history move is being decided it waits until it is, then
   * goes only if `applies` still holds. The actions {@link afterRemoval} is given meanwhile wait
   * for it. */
  toPageEntry(applies: () => boolean): void {
    if (this.#holding() || !this.steps.shown()) return;
    this.#pageEntryWhen = applies;
    if (!navigationGuardFor(window)?.hasPendingNavigation) this.#leaveSteps();
  }

  #leaveSteps(): void {
    const applies = this.#pageEntryWhen;
    this.#pageEntryWhen = undefined;
    const shown = this.steps.shown();
    const guard = navigationGuardFor(window);
    if (applies?.() && shown && guard && guard.position.index >= shown) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
      this.#remove(shown, guard.position.index);
    } else this.#release();
  }

  #holding(): boolean {
    return this.#removal !== undefined || this.#pageEntryWhen !== undefined;
  }

  #release(): void {
    for (const settle of this.#waiting.splice(0)) settle(true);
  }

  /** While a step removal is under way or waiting to start: whether it arrives before the till
   * leaves the page. */
  removal(): Promise<boolean> | undefined {
    if (this.#holding()) return new Promise((settle) => this.#waiting.push(settle));
  }

  /** Runs a scheduled check now, so a table's address rewritten in the task a window closed in,
   * as Move guests does, replaces the order's own entry rather than the closed window's step. */
  settle(): void {
    if (this.#timer !== undefined) this.#sync();
  }

  /** The till's own move, which no window stops. */
  go(delta: number): void {
    // A move made while another is being decided is undone without a leave check to clear this.
    this.#ownMove = !navigationGuardFor(window)?.hasPendingNavigation;
    history.go(delta);
  }

  /** Brings the steps in line with the open windows once the current moves are done. Closing one
   * window and opening the next happen in one task, so the count is read after it. */
  schedule(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#sync());
  }

  #sync(): void {
    const guard = navigationGuardFor(window);
    // The end of a pending move or own move schedules this again.
    if (!guard || guard.hasPendingNavigation || this.#removal || this.#ownMove) return;
    if (this.#pageEntryWhen) {
      this.#leaveSteps();
      return this.schedule();
    }
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const overPay = this.steps.overPay();
    if (!this.steps.takesWindowSteps(overPay)) return;
    const open = orderWindows(overPay).length;
    const shown = this.steps.shown();
    for (let count = shown + 1; count <= open; count++) this.steps.push(count);
    if (open >= shown) return;
    const at = guard.position.index;
    // Only steps this history holds can be gone back over: a reloaded address has none below it.
    if (at < shown - open) return this.steps.replace(open);
    this.#remove(shown - open, at);
  }

  /** Starts going back over `count` steps from history index `at`, one at a time: a longer move
   * would overshoot when Back is pressed before it runs. */
  #remove(count: number, at: number): void {
    this.#removal = { to: at - count, at };
    history.go(-1);
  }

  /** On each arrival in history: whether it was the step removal, which needs nothing else. With
   * steps left to go it asks for the next. After a Forward the till's own move is usually still to
   * come, but the browser may have dropped it. */
  arrived(): boolean {
    const removal = this.#removal;
    if (!removal) {
      if (this.#pageEntryWhen) this.schedule();
      return false;
    }
    clearTimeout(this.#retry);
    const { index } = navigationGuardFor(window)!.position;
    if (index > removal.to) {
      if (index < removal.at) history.go(-1);
      else this.#retry = setTimeout(() => history.go(-1), OWN_MOVE_WAIT_MS);
      removal.at = index;
      return true;
    }
    this.#removal = undefined;
    this.#release();
    this.schedule();
    return true;
  }

  /** On Back or Forward: steps whose windows are not open are rewritten, never reopened; with none
   * open on a floor or Counter page about to be restored, even before it takes steps. */
  traversed(tabPage = false): void {
    const overPay = this.steps.overPay();
    const open = orderWindows(overPay).length;
    const takes = (tabPage && open === 0) || this.steps.takesWindowSteps(overPay);
    if (takes && open < this.steps.shown()) this.steps.replace(open);
    this.schedule();
  }

  /** The leave check for history moves: the step removal skips it whole. */
  before(leave: NavigationLeave): NavigationLeave {
    return {
      isDirty: () => {
        if (this.#removal || forwardOntoOwnWindowStep()) {
          this.#asked = undefined;
          return false;
        }
        this.#asked = this.steps.writing() ? undefined : this.#latest();
        return this.#asked !== undefined || leave.isDirty();
      },
      request: async (...move) => {
        try {
          const asked = this.#asked;
          if (!asked) return await leave.request(...move);
          if (asked instanceof WtRowActions) asked.hide({ restoreFocus: true });
          // Not awaited: the window may ask about unsaved changes, and Back then closes that question.
          else void asked.requestClose(backReason(asked));
          return "kept";
        } finally {
          this.schedule();
        }
      },
    };
  }

  #latest(): OrderWindow | undefined {
    const own = this.#ownMove;
    this.#ownMove = false;
    if (own || navigationGuardFor(window)?.forward) return;
    const overPay = this.steps.overPay();
    return this.steps.takesWindowSteps(overPay) ? latestWindow(overPay) : undefined;
  }
}
