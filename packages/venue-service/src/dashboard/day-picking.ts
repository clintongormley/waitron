import type { ReactiveController, ReactiveControllerHost } from "lit";
import { capturePointer, DRAG_THRESHOLD_PX, releasePointer } from "@waitron/dashboard-kit";
import { reachedDragThreshold, startHoldTimer } from "@waitron/ui";
import { pointerElementsAt } from "@waitron/ui/src/reorder-table.js";
import type { LocalDate } from "../hours-types.js";
import { addDays, daysBetween } from "../hours-rules.js";
import { calendarArrowOffset } from "./calendar-grid.js";

export interface DayPoint {
  x: number;
  y: number;
}

/** A run of days, `from` <= `to`. */
export interface DayRun {
  from: LocalDate;
  to: LocalDate;
}

export interface DayPickerOptions {
  /** The button for a date, for focus and for finding the day under a pointer; null when the grid
   *  does not draw it. The button, or an element around it, carries the date as `data-date`. */
  button(date: LocalDate): HTMLElement | null;
  /** False: a click and Space still choose; nothing picks a run and nothing opens. */
  canPick(): boolean;
  /** A touch drag picks a run at once, with no long press. Default false. */
  dragOnTouch?: boolean;
  /** Allows independent dates beside the anchored run. */
  multiple?: boolean;
  /** A vertically stacked calendar moves one day per arrow press. */
  singleColumn?(): boolean;
  /** The long press, in milliseconds. Default 500. */
  holdMs?: number;
  /** A click, a tap, Space. */
  choose?(
    date: LocalDate,
    trigger: HTMLElement,
    point?: DayPoint,
    target?: EventTarget | null,
  ): void;
  /** The run changed. The picker asks the host to redraw either way. */
  picked?(run: DayRun | null): void;
  /** A double-click, a long press, Enter. */
  open?(date: LocalDate, run: DayRun, trigger: HTMLElement, dates: readonly LocalDate[]): void;
  /** A run picked by a gesture that has ended: a drag's release, a shift-click, a Shift+arrow. */
  ranged?(run: DayRun): void;
}

interface Gesture {
  pointerId: number;
  /** A touch waiting for, or past, its long press; otherwise a mouse-style drag. */
  touch: boolean;
  grid: HTMLElement;
  date: LocalDate;
  /** The last day the pointer was over; a point between buttons keeps it. */
  last: LocalDate;
  trigger: HTMLElement;
  x: number;
  y: number;
  before: { run: DayRun | null; anchor: LocalDate | null; dates: readonly LocalDate[] };
  dragging: boolean;
  held: boolean;
  movedSinceHold: boolean;
  cancelHold: (() => void) | undefined;
  /** Non-passive, so the page stops scrolling once a long press, or a touch drag, has the finger. */
  stopScroll: (event: TouchEvent) => void;
}

const tickBox = (target: HTMLElement): boolean =>
  target instanceof HTMLInputElement && target.type === "checkbox";

const POINTER_EVENTS = ["pointermove", "pointerup", "pointercancel"] as const;

const span = (a: LocalDate, b: LocalDate): DayRun =>
  a <= b ? { from: a, to: b } : { from: b, to: a };

export const datesIn = (run: DayRun): LocalDate[] =>
  Array.from({ length: daysBetween(run.from, run.to) + 1 }, (_, index) => addDays(run.from, index));

export class DayPicker implements ReactiveController {
  #host: ReactiveControllerHost & HTMLElement;
  #options: DayPickerOptions;
  #run: DayRun | null = null;
  #dates: readonly LocalDate[] = [];
  #anchor: LocalDate | null = null;
  #focus: LocalDate | null = null;
  #gesture: Gesture | null = null;
  /** The gesture whose click to swallow. Measured in Chromium: the click after a gesture carries
   *  its pointerId, a script's or a key's click carries -1, and after a touch drag none comes.
   *  Where a click is a plain MouseEvent, `detail` stands in: Chromium gave 0 for a script's and a
   *  key's click. */
  #swallowClick: number | null = null;
  /** The swallowed click was a gesture's second, so the dblclick that follows is the gesture's. */
  #ignoreDblclick = false;
  #lastPointerTouch = false;
  /** The run before the first click of a possible double-click, which that click replaced. */
  #runBeforeClick: DayRun | null = null;
  #datesBeforeClick: readonly LocalDate[] = [];

  constructor(host: ReactiveControllerHost & HTMLElement, options: DayPickerOptions) {
    this.#host = host;
    this.#options = options;
    host.addController(this);
  }

  get run(): DayRun | null {
    return this.#run;
  }

  get dates(): readonly LocalDate[] {
    return this.#dates;
  }

  /** A pointer drag, or a long press then a drag, is under way: the run is still being picked. */
  get dragging(): boolean {
    return this.#gesture !== null && (this.#gesture.dragging || this.#gesture.movedSinceHold);
  }

  get focusDate(): LocalDate | null {
    return this.#focus;
  }

  isPicked(date: LocalDate): boolean {
    return this.#dates.includes(date);
  }

  /** Drops the Tab stop's date, leaving the run as it is. */
  forgetFocus(): void {
    this.#focus = null;
    this.#host.requestUpdate();
  }

  clear(): void {
    this.#anchor = null;
    this.#set(null);
  }

  #focusTarget: EventTarget | null = null;

  hostConnected(): void {
    // A focusin moving between two elements of one shadow root stops at that root, so the host
    // never hears it.
    this.#focusTarget = this.#host.shadowRoot ?? this.#host;
    this.#focusTarget.addEventListener("focusin", this.#focusin as EventListener);
  }

  hostDisconnected(): void {
    this.#focusTarget?.removeEventListener("focusin", this.#focusin as EventListener);
    this.#focusTarget = null;
    this.#end();
  }

  /** Focus reaches the controller whatever moved it (Tab, a dialog handing focus back, a click,
   *  a script), so the grid's one Tab stop follows it. */
  #focusin = (event: FocusEvent): void => {
    const day = this.#dayOf(event);
    if (day === null) return;
    this.#focus = day.date;
    this.#host.requestUpdate();
  };

  /** The host binds these on the grid element, under the same event names. */
  readonly handlers = {
    pointerdown: (event: PointerEvent) => this.#pointerdown(event),
    click: (event: MouseEvent) => this.#click(event),
    dblclick: (event: MouseEvent) => this.#dblclick(event),
    keydown: (event: KeyboardEvent) => this.#keydown(event),
    contextmenu: (event: MouseEvent) => {
      if (this.#lastPointerTouch && this.#options.canPick()) event.preventDefault();
    },
  };

  #set(run: DayRun | null, dates: readonly LocalDate[] = run === null ? [] : datesIn(run)): void {
    dates = [...new Set(dates)].sort();
    if (
      run?.from === this.#run?.from &&
      run?.to === this.#run?.to &&
      dates.length === this.#dates.length &&
      dates.every((date, index) => date === this.#dates[index])
    )
      return;
    this.#run = run;
    this.#dates = dates;
    this.#options.picked?.(run);
    this.#host.requestUpdate();
  }

  #pick(anchor: LocalDate, date: LocalDate, extend = false): void {
    this.#anchor = anchor;
    const run = span(anchor, date);
    const dates = datesIn(run);
    if (extend && this.#options.multiple) {
      const previous = this.#run;
      dates.push(
        ...this.#dates.filter(
          (value) => previous === null || value < previous.from || value > previous.to,
        ),
      );
    }
    this.#set(run, dates);
  }

  #toggle(date: LocalDate): void {
    const dates = this.#dates.includes(date)
      ? this.#dates.filter((value) => value !== date)
      : [...this.#dates, date];
    this.#anchor = date;
    this.#set({ from: date, to: date }, dates);
  }

  #ranged(): void {
    if (this.#run !== null) this.#options.ranged?.(this.#run);
  }

  /** A tick uses its whole label. A legacy click may reach its cell. */
  #dayIn(path: readonly EventTarget[], hitTest = false) {
    const date = path.find(
      (node): node is HTMLElement => node instanceof HTMLElement && "date" in node.dataset,
    )?.dataset.date;
    if (date === undefined) return null;
    const button = this.#options.button(date);
    if (button === null) return null;
    const target = tickBox(button) ? button.closest("label") : hitTest ? button : null;
    return !target || path.includes(target) ? { date, button } : null;
  }

  #dayOf(event: Event) {
    return this.#dayIn(event.composedPath());
  }

  /** A captured drag's events all target the same grid. */
  #dateAt(x: number, y: number): LocalDate | null {
    return this.#dayIn(pointerElementsAt(x, y), true)?.date ?? null;
  }

  /** The run `open` receives: the picked run when the date is inside it, else that one day. */
  #runToOpen(date: LocalDate, run: DayRun | null): DayRun {
    return run !== null && run.from <= date && date <= run.to ? run : { from: date, to: date };
  }

  #open(
    date: LocalDate,
    before: DayRun | null,
    trigger: HTMLElement,
    dates: readonly LocalDate[],
  ): void {
    const picked = this.#options.multiple && dates.includes(date);
    const run = picked && before !== null ? before : this.#runToOpen(date, before);
    const selected = picked ? dates : datesIn(run);
    if (selected.length === 1) this.#anchor = date;
    this.#set(run, selected);
    this.#options.open?.(date, run, trigger, selected);
  }

  #pointerdown(event: PointerEvent): void {
    this.#swallowClick = null;
    this.#lastPointerTouch = event.pointerType === "touch";
    if (event.button !== 0 || this.#gesture !== null || !this.#options.canPick()) return;
    const day = this.#dayOf(event);
    if (day === null) return;
    const { date, button: trigger } = day;
    const touch = this.#lastPointerTouch && this.#options.dragOnTouch !== true;
    const gesture: Gesture = {
      pointerId: event.pointerId,
      touch,
      grid: event.currentTarget as HTMLElement,
      date,
      last: date,
      trigger,
      x: event.clientX,
      y: event.clientY,
      before: { run: this.#run, anchor: this.#anchor, dates: this.#dates },
      dragging: false,
      held: false,
      movedSinceHold: false,
      cancelHold: undefined,
      stopScroll: (event: TouchEvent) => {
        if (gesture.held || !gesture.touch) event.preventDefault();
      },
    };
    this.#gesture = gesture;
    if (touch) gesture.cancelHold = startHoldTimer(() => this.#hold(gesture), this.#options.holdMs);
    if (this.#lastPointerTouch)
      gesture.grid.addEventListener("touchmove", gesture.stopScroll, { passive: false });
    for (const type of POINTER_EVENTS) window.addEventListener(type, this.#pointer);
  }

  #hold(gesture: Gesture): void {
    if (!this.#options.canPick()) {
      this.#cancel(gesture);
      return;
    }
    gesture.held = true;
    gesture.cancelHold = undefined;
    if (!tickBox(gesture.trigger) && !this.isPicked(gesture.date))
      this.#pick(gesture.date, gesture.date);
  }

  #pointer = (event: PointerEvent): void => {
    const gesture = this.#gesture;
    if (gesture === null || event.pointerId !== gesture.pointerId) return;
    if (!this.#options.canPick()) this.#cancel(gesture);
    else if (event.type === "pointermove") this.#move(gesture, event);
    else if (event.type === "pointerup") this.#release(gesture);
    else this.#cancel(gesture);
  };

  #move(gesture: Gesture, event: PointerEvent): void {
    const far = reachedDragThreshold(
      event.clientX - gesture.x,
      event.clientY - gesture.y,
      DRAG_THRESHOLD_PX,
    );
    if (gesture.touch && !gesture.held) {
      // The browser takes this finger for a scroll, and ends it with a pointercancel.
      if (far) gesture.cancelHold?.();
      return;
    }
    if (!far && !gesture.dragging && !gesture.movedSinceHold) return;
    if (gesture.touch) gesture.movedSinceHold = true;
    else if (!gesture.dragging) {
      gesture.dragging = true;
      capturePointer(gesture.grid, gesture.pointerId);
    }
    gesture.last = this.#dateAt(event.clientX, event.clientY) ?? gesture.last;
    this.#pick(gesture.date, gesture.last);
  }

  #release(gesture: Gesture): void {
    if (gesture.held) {
      this.#swallowClick = gesture.pointerId;
      if (!gesture.movedSinceHold && !tickBox(gesture.trigger))
        this.#open(gesture.date, gesture.before.run, gesture.trigger, gesture.before.dates);
    } else if (gesture.dragging) {
      this.#swallowClick = gesture.pointerId;
    }
    this.#end();
    if (gesture.dragging || gesture.movedSinceHold) this.#ranged();
  }

  #cancel(gesture: Gesture): void {
    this.#anchor = gesture.before.anchor;
    this.#set(gesture.before.run, gesture.before.dates);
    this.#end();
  }

  #end(): void {
    const gesture = this.#gesture;
    if (gesture === null) return;
    this.#gesture = null;
    if (gesture.dragging || gesture.movedSinceHold) this.#host.requestUpdate();
    gesture.cancelHold?.();
    releasePointer(gesture.grid, gesture.pointerId);
    gesture.grid.removeEventListener("touchmove", gesture.stopScroll);
    for (const type of POINTER_EVENTS) window.removeEventListener(type, this.#pointer);
  }

  #click(event: MouseEvent): void {
    const swallow =
      this.#swallowClick !== null &&
      (event instanceof PointerEvent ? event.pointerId === this.#swallowClick : event.detail > 0);
    this.#swallowClick = null;
    this.#ignoreDblclick = swallow && event.detail > 1;
    if (swallow) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const day = this.#dayOf(event);
    if (day === null || tickBox(day.button) || event.detail > 1) return;
    const { date, button: trigger } = day;
    this.#focus = date;
    this.#runBeforeClick = this.#run;
    this.#datesBeforeClick = this.#dates;
    if (
      this.#options.multiple &&
      this.#options.canPick() &&
      this.#lastPointerTouch &&
      event.detail > 0 &&
      this.#dates.length > 1
    ) {
      this.#toggle(date);
      return;
    }
    if (event.shiftKey && this.#anchor !== null && this.#options.canPick()) {
      this.#pick(this.#anchor, date, true);
      this.#ranged();
      return;
    }
    const toggleKey = /Mac|iPad|iPhone/.test(navigator.platform) ? event.metaKey : event.ctrlKey;
    if (this.#options.multiple && this.#options.canPick() && toggleKey) {
      this.#toggle(date);
      return;
    }
    this.#pick(date, date);
    const rect = trigger.getBoundingClientRect();
    this.#options.choose?.(
      date,
      trigger,
      event.detail > 0 ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : undefined,
      event.target,
    );
  }

  #dblclick(event: MouseEvent): void {
    if (this.#ignoreDblclick) {
      this.#ignoreDblclick = false;
      return;
    }
    const day = this.#dayOf(event);
    if (day === null || tickBox(day.button) || !this.#options.canPick()) return;
    this.#open(day.date, this.#runBeforeClick, day.button, this.#datesBeforeClick);
  }

  #keydown(event: KeyboardEvent): void {
    this.#swallowClick = null;
    const day = this.#dayOf(event);
    if (day === null) return;
    const { date } = day;
    const nativeTick = tickBox(day.button);
    const step = calendarArrowOffset(event.key);
    if (step !== undefined) {
      const singleColumn = this.#options.singleColumn?.();
      const next = addDays(date, singleColumn ? Math.sign(step) : step);
      const button = this.#options.button(next);
      if (singleColumn && button === null) return;
      event.preventDefault();
      if (button === null) return;
      this.#focus = next;
      button.focus();
      if (!nativeTick && event.shiftKey && this.#options.canPick()) {
        this.#pick(this.#anchor ?? date, next, true);
        this.#ranged();
      } else if (!nativeTick) this.#pick(next, next);
      this.#host.requestUpdate();
      return;
    }
    if (event.key === "Enter" && !nativeTick && this.#options.canPick() && this.#options.open) {
      event.preventDefault();
      this.#open(date, this.#run, day.button, this.#dates);
    }
  }
}
