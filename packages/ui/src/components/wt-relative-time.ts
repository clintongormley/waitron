import {
  calendarDateKey,
  capitaliseFirst,
  formatAbsoluteTime,
  formatAgo,
  formatDayLength,
  formatClockTime,
  formatElapsedAgo,
  formatRecentDate,
  formatRecentMinute,
  formatRelativeDay,
} from "@waitron/shared";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { baseStyles, popupSurfaceStyles } from "../base-styles.js";
import { delegatesFocusShadowRootOptions, uniqueId } from "../interactive.js";
import { positionTooltip, watchPopupAnchor } from "../popup-helpers.js";

const UNITS = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
  ["second", 1_000],
] as const satisfies readonly (readonly [Intl.RelativeTimeFormatUnit, number])[];

interface Reading {
  /** Null when there is nothing to draw yet. */
  words: string | null;
  exact: string;
  /** Milliseconds until `words` would read differently; null when they never will. */
  changesIn: number | null;
}

/** Whole units, rounded towards zero, so a deadline never reads later than it is. */
function readCountdown(ahead: number): {
  value: number;
  unit: Intl.RelativeTimeFormatUnit;
  changesIn: number | null;
} {
  if (ahead <= 0) return { value: 0, unit: "second", changesIn: null };
  const [unit, size] = UNITS.find(([, size]) => ahead >= size) ?? UNITS[3];
  return { value: Math.floor(ahead / size), unit, changesIn: ahead % size || 1 };
}

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
/** The longest wait `setTimeout` keeps; a longer one fires at once. */
const LONGEST_WAIT = 2 ** 31 - 1;

/** How far ahead of the clock `day-only` still reads a moment as "now": this clock may be a little
 * behind the one that wrote it. */
const AHEAD_ALLOWED = MINUTE;

/** Whether `day-only` reads `datetime` at `now`: it parses and is no more than a minute ahead. When
 * it does not, the element draws nothing and the screen shows its own mark for an unknown time. */
export function isDayOnlyTime(datetime: string, now: Date = new Date()): boolean {
  const at = Date.parse(datetime);
  return !Number.isNaN(at) && at - now.getTime() <= AHEAD_ALLOWED;
}

type UntilNextDay = (now: number, timeZone: string | undefined) => number;

/** The first instant of the date after `today`; more than 24 hours on when the clock goes back. */
function startOfNextDay(now: number, today: string, timeZone: string | undefined): number {
  let lastToday = now;
  let firstLaterDate = now + 2 * DAY;
  while (firstLaterDate - lastToday > 1) {
    const middle = lastToday + Math.floor((firstLaterDate - lastToday) / 2);
    if (calendarDateKey(middle, timeZone) === today) lastToday = middle;
    else firstLaterDate = middle;
  }
  return firstLaterDate;
}

function calendarChange(
  at: number,
  now: number,
  timeZone: string | undefined,
  untilNextDay: UntilNextDay,
): number | null {
  const day = calendarDateKey(at, timeZone);
  const today = calendarDateKey(now, timeZone);
  if (Date.parse(today) - Date.parse(day) <= DAY) return untilNextDay(now, timeZone);
  const year = today.slice(0, 4);
  if (!day.startsWith(year)) return null;
  const newYear = Date.UTC(Number(year) + 1, 0, 1);
  const localDay = calendarDateKey(newYear, timeZone);
  const localTime = formatClockTime(newYear, timeZone);
  const offset = Date.parse(`${localDay}T${localTime}:00Z`) - newYear;
  return Math.min(newYear - offset - now, LONGEST_WAIT);
}

/** "Now" under a minute, then whole minutes or whole hours within the date, then the day alone.
 * Null words for a moment `isDayOnlyTime` refuses, until the clock comes near enough. */
function readDayOnly(
  at: number,
  now: number,
  locale: string,
  timeZone: string | undefined,
  untilNextDay: UntilNextDay,
  midSentence: boolean,
): { words: string | null; changesIn: number | null } {
  const elapsed = now - at;
  if (-elapsed > AHEAD_ALLOWED) {
    return { words: null, changesIn: Math.min(-elapsed - AHEAD_ALLOWED, LONGEST_WAIT) };
  }
  if (elapsed > 0 && calendarDateKey(at, timeZone) !== calendarDateKey(now, timeZone)) {
    const day = formatRecentDate(at, locale, { now: new Date(now), timeZone });
    return {
      words:
        midSentence && day === formatRelativeDay(1, locale)
          ? new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-1, "day")
          : day,
      changesIn: calendarChange(at, now, timeZone, untilNextDay),
    };
  }
  if (elapsed < MINUTE) {
    const word = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(0, "second");
    return {
      words: midSentence ? word : capitaliseFirst(word, locale),
      changesIn: Math.min(MINUTE - elapsed, untilNextDay(now, timeZone)),
    };
  }
  // Counted here rather than by formatElapsedAgo, which says "1 day" in a 25-hour date's last hour.
  const unit = elapsed < HOUR ? MINUTE : HOUR;
  const counted = elapsed - (elapsed % unit);
  return {
    words: formatAgo(formatDayLength(counted / MINUTE), locale),
    changesIn: Math.min(unit - (elapsed % unit), untilNextDay(now, timeZone)),
  };
}

@customElement("wt-relative-time")
export class WtRelativeTime extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;
  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline;
        color: inherit;
        font: inherit;
      }

      button {
        display: inline;
        margin: 0;
        padding: 0;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: inherit;
        text-decoration: underline dotted;
        text-decoration-thickness: 1px;
        cursor: help;
      }

      [popover] {
        position: fixed;
        margin: 0;
        max-width: var(--wt-dialog-max-width);
        padding: var(--wt-space-2) var(--wt-space-3);
        ${popupSurfaceStyles}
      }
    `,
  ];

  /** The moment, as an ISO-8601 instant. One that does not parse draws nothing. */
  @property() datetime = "";
  /** A BCP 47 language tag; empty is the browser's own. */
  @property() locale = "";
  /** An IANA zone for the exact time; empty is the browser's own. */
  @property({ attribute: "time-zone" }) timeZone = "";
  /** Localised words for a past instant less than a minute old. */
  @property({ attribute: "recent-label" }) recentLabel = "";
  /** For a deadline: a moment already gone reads "now" rather than how long ago it was. */
  @property({ type: Boolean }) future = false;
  /** From a day ago, show its date and time in the selected zone. */
  @property({ type: Boolean }) calendar = false;
  /** For a last-seen time: minutes and hours only within the same day in the selected zone, then
   * the day alone. Takes the place of `future` and `calendar`. */
  @property({ type: Boolean, attribute: "day-only" }) dayOnly = false;
  /** With `day-only`, after other words in a sentence: "now" and "yesterday" in lower case. */
  @property({ type: Boolean, attribute: "mid-sentence" }) midSentence = false;
  /** Replaced by a test, or by a screen whose own clock is replaced. */
  @property({ attribute: false }) now = (): Date => new Date();

  @state() private open = false;
  /** Opened by a tap or click rather than a passing mouse, so the mouse leaving keeps it. */
  #pinned = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #reading: Reading | null = null;
  #nextDay: { day: string; timeZone: string | undefined; at: number } | undefined;
  #stopWatchingAnchor?: () => void;

  private readonly tipId = uniqueId("wt-relative-time");

  @query("button") private trigger!: HTMLButtonElement;
  @query("[popover]") private popup!: HTMLElement;

  constructor() {
    super();
    // On the host, so moving from the phrase onto the exact time (in this shadow tree) is no leave.
    this.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "touch" && this.popup && !this.#isOpen()) this.#show();
    });
    this.addEventListener("pointerleave", (event) => {
      if (event.pointerType !== "touch" && !this.#pinned) this.#hide();
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // The clock moved on while it was off the page.
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#stopWatching();
    super.disconnectedCallback();
  }

  override willUpdate(): void {
    const at = Date.parse(this.datetime);
    if (Number.isNaN(at)) {
      this.#reading = null;
      // Rendering is about to take the box away, and removing an open popover reports no toggle.
      this.#hide();
      return;
    }
    const locale = this.locale || new Intl.RelativeTimeFormat().resolvedOptions().locale;
    const timeZone = this.timeZone || undefined;
    const clock = this.now();
    const now = clock.getTime();
    const exact = formatAbsoluteTime(at, locale, { timeZone });
    if (this.dayOnly) {
      this.#reading = {
        ...readDayOnly(at, now, locale, timeZone, this.#untilNextDay, this.midSentence),
        exact,
      };
      if (this.#reading.words === null) this.#hide();
      return;
    }
    if (this.calendar && !this.future && now - at >= DAY) {
      this.#reading = {
        words: formatRecentMinute(at, locale, { now: clock, timeZone }),
        exact,
        changesIn: calendarChange(at, now, timeZone, this.#untilNextDay),
      };
      return;
    }
    if (!this.future && at <= now) {
      const elapsed = now - at;
      const interval = elapsed >= DAY ? DAY : 60_000;
      this.#reading = {
        words:
          elapsed < MINUTE && this.recentLabel
            ? this.recentLabel
            : formatElapsedAgo(at, now, locale),
        exact,
        changesIn: interval - (elapsed % interval),
      };
      return;
    }
    const { value, unit, changesIn } = readCountdown(at - now);
    this.#reading = {
      // Keep the remaining count even when the locale has a word such as "tomorrow".
      words: new Intl.RelativeTimeFormat(locale, {
        numeric: value === 0 ? "auto" : "always",
      }).format(value, unit),
      exact,
      changesIn,
    };
  }

  override updated(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const changesIn = this.#reading?.changesIn;
    if (this.isConnected && changesIn != null)
      this.#timer = setTimeout(() => this.requestUpdate(), changesIn);
  }

  /** Kept until the date changes, so a re-read every minute does not search for midnight again. */
  #untilNextDay: UntilNextDay = (now, timeZone) => {
    const day = calendarDateKey(now, timeZone);
    const next = this.#nextDay;
    if (next?.day === day && next.timeZone === timeZone && now < next.at) return next.at - now;
    this.#nextDay = { day, timeZone, at: startOfNextDay(now, day, timeZone) };
    return this.#nextDay.at - now;
  };

  /** Read from the popover itself: its toggle event, and so `open`, arrives a task later. */
  #isOpen(): boolean {
    return this.popup.matches(":popover-open");
  }

  #show(): void {
    // Shown synchronously so the box has real dimensions to place before the first paint.
    this.popup.showPopover();
    this.#place();
    this.open = true;
    document.addEventListener("keydown", this.onDocumentKeydown, { capture: true });
    document.addEventListener("focusin", this.onDocumentFocusin, { capture: true });
    this.#stopWatchingAnchor = watchPopupAnchor(this.trigger, this.onResize, () => this.#hide());
    window.addEventListener("resize", this.onResize, { passive: true });
  }

  #hide(): void {
    this.#pinned = false;
    this.#stopWatching();
    this.popup?.hidePopover();
  }

  private onClick(event: MouseEvent): void {
    // `popovertarget` exempts this button from light-dismiss; its own native toggle is suppressed.
    event.preventDefault();
    if (this.#isOpen() && this.#pinned) {
      this.#hide();
      return;
    }
    this.#pinned = true;
    if (!this.#isOpen()) this.#show();
  }

  /** Also how a close the browser made itself (a click elsewhere) is heard. */
  private onToggle(event: ToggleEvent): void {
    this.open = event.newState === "open";
    if (!this.open) {
      this.#pinned = false;
      this.#stopWatching();
    }
  }

  #stopWatching(): void {
    document.removeEventListener("keydown", this.onDocumentKeydown, { capture: true });
    document.removeEventListener("focusin", this.onDocumentFocusin, { capture: true });
    this.#stopWatchingAnchor?.();
    this.#stopWatchingAnchor = undefined;
    window.removeEventListener("resize", this.onResize);
  }

  /** Escape closes only this, never an enclosing dismissible dialog too (as wt-help-tooltip). */
  private readonly onDocumentKeydown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    this.#hide();
    this.trigger?.focus();
  };

  private readonly onResize = (): void => {
    if (this.#isOpen()) this.#place();
  };

  private readonly onDocumentFocusin = (event: FocusEvent): void => {
    if (!event.composedPath().includes(this)) this.#hide();
  };

  #place(): void {
    // The pointer can cross from the phrase to the tooltip without leaving the host.
    positionTooltip(this.trigger, this.popup, 0);
  }

  override render() {
    const reading = this.#reading;
    if (reading?.words == null) return nothing;
    // Unformatted: a line break before the words would be drawn, and underlined, as a space.
    // prettier-ignore
    return html`<button
        type="button"
        aria-describedby=${this.tipId}
        aria-expanded=${this.open}
        popovertarget=${this.tipId}
        @click=${this.onClick}
      ><time datetime=${this.datetime}>${reading.words}</time></button
      ><span id=${this.tipId} popover role="tooltip" @toggle=${this.onToggle}
        >${reading.exact}</span
      >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-relative-time": WtRelativeTime;
  }
}
