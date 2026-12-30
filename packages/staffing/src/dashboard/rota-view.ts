import { todayNumber } from "./rota-today.js";
import { placeRotaNotice } from "./rota-notice.js";
import { staffingLink } from "./staffing-link.js";
import { PHONE_WIDTH } from "@waitron/venue-service/dashboard/painter-parts";
import { mondayOf } from "@waitron/venue-service/dashboard/calendar-grid";
import type { RosterBreach, WorkTimeRuleset } from "@waitron/workforce/roster-validation";
import { publishIssues } from "./publish-dialog.js";
import { assignmentQuestion, confirmAssignment, conflict } from "./rota-conflicts.js";
import "./shift-edit-dialog.js";
import type { ShiftEditDialog } from "./shift-edit-dialog.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  QueryController,
  readFailure,
  panelReadFailure,
  codeMessage,
  codeOf,
  currentLocale,
} from "@waitron/dashboard-kit";
import { businessDayAt, formatDayNumber, formatWeekday } from "@waitron/shared";
import {
  baseStyles,
  ListRefusalActions,
  HorizontalSwipe,
  periodStepper,
  periodStepperStyles,
  visuallyHiddenStyles,
} from "@waitron/ui";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { rotaTitleCandidates, rotaWeekTitle } from "./rota-date-title.js";
import { layoutSwitch } from "./rota-choice.js";
import { areaOptions } from "./area-options.js";
import { areaKey, type AreaRef, type Slot } from "../slots.js";
import type { OmittedShift, RotaWeek } from "../staffing-types.js";
import type { StaffingApi } from "./client.js";
import {
  EVERYONE,
  attentionTargets,
  layoutFor,
  peopleShown,
  type Layout,
  chosenShow,
  hasStaffing,
  openSlots,
  rotaModel,
  type Show,
  type Target,
} from "./rota-model.js";
import { rotaSetupStep, rotaSetupSteps, rotaSetupStyles } from "./rota-setup-steps.js";
import * as weekActions from "./rota-week-actions.js";
import { t, tf } from "./strings.js";
import { unpainted, markCountTarget } from "./rota-by-role.js";
import "./rota-by-person.js";
import "./rota-day.js";
import "./rota-popup.js";
import { openHeading } from "./open-slots-menu.js";
import { slotHeading } from "./slot-picker.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-lozenge.js";

const step = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

type PopupPick = { key: string; grid: string; selector: string; fallback: string };
type Grid = LitElement & { focusTarget(target: Target): boolean };

/** What, beside its key (which names its day and area), the slot picker and its fill read from a
 *  slot. */
const sameSlotFields = ["staffRoleId", "startsAt", "endsAt", "start", "end"] as const;
/** Handed to the grids and the publication dialog until the warnings load: one array, so a
 *  redraw meanwhile does not hand them a changed property. */
const NO_BREACHES: readonly RosterBreach[] = Object.freeze([]);

/** The venue's business day now. The read gives only its own week's changeovers, so a day just
 *  outside the week is taken to change over as its nearest day in the week does. */
function businessDayNow(read: RotaWeek): string {
  const [first, ...rest] = read.days;
  const cutoverChanges = rest
    .filter((d, i) => d.cutover !== read.days[i]!.cutover)
    .map((d) => ({ effectiveBusinessDay: d.businessDay, dayCutover: d.cutover }));
  return businessDayAt(
    { timeZone: read.timeZone, dayCutover: first!.cutover, cutoverChanges },
    new Date(),
  );
}

@customElement("staffing-rota")
export class RotaView extends LitElement {
  static override styles = [
    baseStyles,
    ListRefusalActions.styles,
    emptyReadMessageStyles,
    firstReadNoticeStyles,
    periodStepperStyles,
    rotaSetupStyles,
    weekActions.weekActionStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        container: rota / inline-size;
      }
      rota-day {
        touch-action: pan-y;
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2) var(--wt-space-1);
        margin-block-end: var(--wt-space-3);
      }
      .head wt-combobox {
        min-width: calc(var(--wt-tap-min) * 4);
      }
      .end {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
        margin-inline-start: auto;
      }
      .note {
        color: var(--wt-color-text-muted);
      }
      .attention {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        column-gap: var(--wt-space-1);
      }
      /* A separator travels with the words after it, so a wrap never leaves it alone. */
      .joined {
        white-space: nowrap;
      }
      .count {
        min-block-size: var(--wt-tap-min);
        padding: 0;
        border: 0;
        background: none;
        color: var(--wt-color-warning);
        font: inherit;
        font-weight: var(--wt-font-weight-medium);
        text-decoration: underline dotted;
        text-underline-offset: var(--wt-space-1);
        cursor: pointer;
      }
      .summary {
        color: var(--wt-color-text-muted);
      }
      .summary[data-summary="all_filled"] {
        color: var(--wt-color-success);
        font-weight: var(--wt-font-weight-medium);
      }
      .labour {
        color: var(--wt-color-danger);
        font-weight: var(--wt-font-weight-medium);
      }
      .visually-hidden {
        ${visuallyHiddenStyles}
      }
      .first-read-notice.inline {
        margin-block-end: var(--wt-space-3);
      }
      .unpainted {
        margin-block-end: var(--wt-space-3);
        padding: var(--wt-space-4);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
      }
      .unpainted h3 {
        margin: 0 0 var(--wt-space-2);
      }
      .unpainted h3:has(+ .actions),
      .unpainted p {
        margin: 0 0 var(--wt-space-3);
      }
      .head.phone {
        flex-wrap: wrap;
      }
      .phone .fixed-title {
        flex: 1 1 0;
        min-width: 0;
      }
      .head wt-segmented-control {
        flex: none;
      }
      .phone wt-combobox {
        flex: 1 1 calc(var(--wt-tap-min) * 4);
      }
      .phone .strip,
      .phone .end {
        flex-basis: 100%;
      }
      .phone .end {
        margin-inline-start: 0;
      }
      .strip {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
        gap: var(--wt-space-1);
      }
      .strip button {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        min-width: 0;
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-1) 0;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        cursor: pointer;
      }
      .strip button:focus-visible {
        outline: var(
          --pointer-focus-ring,
          var(--wt-field-line-width-active) solid var(--wt-color-focus)
        );
        outline-offset: var(--wt-focus-offset);
      }
      .strip button[data-count-target] {
        outline: var(--wt-state-outline);
        outline-offset: var(--wt-focus-offset);
      }
      .strip button[data-closed] {
        color: var(--wt-color-text-muted);
      }
      .strip button[aria-pressed="true"] {
        border-color: var(--wt-color-primary);
        background: var(--wt-color-primary);
        color: var(--wt-color-on-primary);
      }
      .strip button[aria-current="date"] .date {
        ${todayNumber}
      }
      .strip .date {
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      /* Centred on the button's top corner, above the padding, so no weekday reaches it. */
      .strip .dot {
        position: absolute;
        inset-block-start: calc(-1 * var(--wt-space-1));
        inset-inline-end: calc(-1 * var(--wt-space-1));
        width: var(--wt-space-2);
        height: var(--wt-space-2);
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-warning);
      }
      .unpainted .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
    `,
  ];
  @property({ attribute: false }) api!: StaffingApi;
  @property() week = "";
  @property() layout?: Layout;
  @property() today = "";
  @property({ type: Boolean }) canOpenUsers = false;
  @property({ attribute: false }) openSetupPage?: (path: string) => void;
  @property({ attribute: false }) params: Readonly<Record<string, string>> = {};
  @property({ type: Boolean }) canWrite = false;
  @property({ type: Boolean }) canWriteStaffing = false;
  @property({ type: Boolean }) canOpenStaffing = false;
  @property({ attribute: false }) open!: (view: string, params: Record<string, string>) => void;
  @state() private read?: RotaWeek;
  @state() private loadError?: ReturnType<typeof readFailure>;
  @state() private firstRead: FirstReadView = "quiet";
  #stopFirstRead?: () => void;
  @state() private actionError = "";
  @state() private picked?: Slot;
  /** A person's day whose open slots are shown; `offered` is whether it had any when opened. */
  @state() private openDay?: { personId: string; businessDay: string; offered: boolean };
  @state() private editor?: {
    shiftId?: string;
    businessDay?: string;
    personId?: string;
    area?: AreaRef;
    staffRoleId?: string;
  };
  @state() private busy = false;
  @state() private warnings?: { breaches: RosterBreach[]; ruleset: WorkTimeRuleset | null };
  @state() private warningsError?: ReturnType<typeof readFailure>;
  @state() private copying = false;
  #awaitingCopyRead = false;
  @state() private omitted?: OmittedShift[];
  @state() private swapNotice: number | undefined;
  @state() private publishing = false;
  @state() private publishError = "";
  @state() narrow = false;
  /** The phone's shown business day. */
  @state() private day = "";
  // The rota observation triggers this read; a second live observation would duplicate it.
  readonly #warningQueries = new QueryController(
    this,
    () => undefined,
    (e) => {
      this.warnings = undefined;
      this.warningsError = readFailure(e, t("staffing.rota.warnings_error"));
    },
  );
  #watching = "";
  #area = "";
  #shown?: { read: RotaWeek; asked: string | undefined; show: Show };
  #anchor: HTMLElement | undefined;
  /** The pick the popup was last opened for: a slot key, or a person's day. */
  #shownFor: string | undefined;
  #generation = 0;
  /** The day a week arrow asked for, shown once the host moves to its week. */
  #arriving: string | undefined;
  #narrowing = 0;
  readonly #resizes = new ResizeObserver(([entry]) => {
    this.#placeNotice();
    const narrow = entry!.contentRect.width < PHONE_WIDTH;
    cancelAnimationFrame(this.#narrowing);
    // Set in this callback, the redraw would change the host's height inside the observer's own
    // pass, which the browser reports as a resize loop.
    this.#narrowing = requestAnimationFrame(() => (this.narrow = narrow));
  });
  readonly #refusals = new ListRefusalActions(this, ".head", () => {
    this.actionError = "";
  });
  #placeNotice() {
    const notice =
      this.renderRoot.querySelector<HTMLElement>(".list-refusal") ??
      this.querySelector<HTMLElement>(".list-refusal");
    if (!notice) return;
    const grid = this.renderRoot.querySelector("rota-day, rota-by-person, rota-by-role");
    const heading = grid?.shadowRoot?.querySelector("[data-day-head]");
    placeRotaNotice(notice, heading);
  }
  /** The target each count button last focused, to step on from. */
  #stepped: Partial<Record<"unfilled" | "partly" | "over", Target>> = {};
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (e) => {
      this.loadError = readFailure(e, t("staffing.rota.load_error"));
    },
    () => {
      this.loadError = undefined;
    },
  );
  override connectedCallback() {
    super.connectedCallback();
    this.#watching = "";
    // Measured now as well, so a phone's first paint is already its day.
    const box = getComputedStyle(this);
    const around = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"] as const;
    this.narrow =
      this.getBoundingClientRect().width -
        around.reduce((sum, side) => sum + parseFloat(box[side]), 0) <
      PHONE_WIDTH;
    this.#resizes.observe(this);
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.#stopFirstRead?.();
    super.disconnectedCallback();
    this.#generation++;
    this.#resizes.disconnect();
    cancelAnimationFrame(this.#narrowing);
    this.#swipe.stop();
  }
  @property({ attribute: false }) linkedShift: string | null = null;
  @property({ attribute: false }) clearShiftRefusal?: () => void;
  @property({ attribute: false }) refuseShift!: (message: string) => void;
  @property({ attribute: false }) moveShiftLink!: (area: string) => void;
  #closing?: string;
  @property({ attribute: false }) openShift?: (id: string, week: string, area: string) => void;

  async editorUpdated() {
    await this.updateComplete;
    await this.renderRoot.querySelector<ShiftEditDialog>("rota-shift-dialog")?.updateComplete;
  }

  blocksNavigation() {
    return this.renderRoot.querySelector<ShiftEditDialog>("rota-shift-dialog")?.submitting ?? false;
  }

  async #restoreFocus(id: string) {
    await this.updateComplete;
    const grid = this.renderRoot.querySelector<LitElement>("rota-day,rota-by-role,rota-by-person");
    await grid?.updateComplete;
    const card = grid?.shadowRoot?.querySelector<HTMLElement>(`a[data-shift="${CSS.escape(id)}"]`);
    if (card) card.focus();
    else this.dispatchEvent(new CustomEvent("focus-rota-heading"));
  }

  #syncShift() {
    const id = this.linkedShift;
    if (!id) {
      const closed = this.#closing ?? this.editor?.shiftId;
      if (closed) void this.#restoreFocus(closed);
      this.#closing = undefined;
      if (this.editor?.shiftId) this.editor = undefined;
      return;
    }
    const read = this.read;
    if (!read || read.week !== this.week || id === this.#closing || this.busy) return;
    if (read.version?.status === "published")
      return this.refuseShift(t("staffing.rota.already_published"));
    if (this.editor?.shiftId === id) return;
    const shift = read.shifts.find((s) => s.shiftId === id);
    if (!shift) return this.refuseShift(t("staffing.rota.shift_unavailable"));
    const loose = read.days.find((day) => day.notInSlot.some((n) => n.shiftId === id));
    this.day = loose?.businessDay ?? shift.businessDay;
    const show = this.#showOf(read);
    if (
      !loose &&
      this.layout !== "person" &&
      show.kind === "area" &&
      show.key === this.params.area
    ) {
      const area = shift.area ? areaKey(shift.area) : EVERYONE;
      if (area !== show.key) this.moveShiftLink(area);
    }
    this.editor = { shiftId: id };
  }

  #closeShift() {
    this.editor = undefined;
    if (this.linkedShift) {
      this.#closing = this.linkedShift;
      this.dispatchEvent(new CustomEvent("shift-link-close"));
    }
  }

  override willUpdate(changed: PropertyValues<this>) {
    if (changed.has("narrow")) this.#swipe.stop();
    if (changed.has("layout") || (this.params.area ?? "") !== this.#area) {
      this.#area = this.params.area ?? "";
      this.picked = undefined;
      this.openDay = undefined;
      this.actionError = "";
    }
    if (this.week && this.week !== this.#watching) {
      this.#watching = this.week;
      this.#generation++;
      const arriving = this.#arriving;
      this.#arriving = undefined;
      this.day =
        arriving && arriving >= this.week && arriving <= step(this.week, 6) ? arriving : "";
      this.editor = undefined;
      this.warnings = undefined;
      this.warningsError = undefined;
      this.publishing = false;
      this.swapNotice = undefined;
      this.copying = false;
      this.omitted = undefined;
      this.publishError = "";
      this.pendingFill = undefined;
      this.#warningQueries.release("rota-warnings");
      this.picked = undefined;
      this.openDay = undefined;
      this.actionError = "";
      this.busy = false;
      this.loadError = undefined;
      this.#watch();
    }
    if (changed.has("linkedShift") && this.linkedShift) this.actionError = "";
    if (changed.has("linkedShift") || this.linkedShift) this.#syncShift();
  }
  #watchWarnings(week: string) {
    return this.api
      .watchRotaWarnings(this.#warningQueries, week, (warnings) => {
        this.warnings = warnings;
        if (
          this.publishing &&
          !this.busy &&
          !this.publishError &&
          this.read &&
          !warnings.breaches.length &&
          !publishIssues(this.read).length
        )
          this.publishing = false;
        this.warningsError = undefined;
      })
      .catch(() => undefined);
  }
  #watch() {
    let warningRead: Promise<void> | undefined;
    const week = this.week;
    this.#stopFirstRead?.();
    this.firstRead = "quiet";
    const stop = (this.#stopFirstRead =
      this.read?.week === week ? undefined : watchFirstRead((stage) => (this.firstRead = stage)));
    return this.api
      .watchRota(this.#queries, week, (read) => {
        const before = this.#awaitingCopyRead ? undefined : this.read;
        if (this.omitted && weekActions.copyExpired(before, read)) {
          if (this.shadowRoot?.activeElement?.matches("[data-test=copy-notice]"))
            weekActions.focusWeek(this.renderRoot);
          this.omitted = undefined;
        }
        this.#awaitingCopyRead = false;
        this.read = read;
        this.loadError = undefined;
        if (week === this.week && !read.days.some((d) => d.businessDay === this.day)) {
          const today = businessDayNow(read);
          this.day = read.days.some((d) => d.businessDay === today) ? today : week;
        }
        this.warnings = undefined;
        warningRead = this.#watchWarnings(week);
        if (read.version?.status === "published") {
          this.publishing = false;
          this.editor = undefined;
        }
        const picked = this.picked;
        const listed = picked
          ? read.days
              .flatMap((d) => d.areas)
              .flatMap((a) => a.match.slots)
              .find((s) => s.slot.key === picked.key)
          : undefined;
        // A slot's key is its block's place in the area's day, not its times, so a repainted or
        // deleted block can leave another slot under the picked key. The picker closes, even
        // mid-fill, once the slot under its key is not the one it was opened for (another staff
        // role, other times or another changeover, or none) or its area stops being active.
        if (
          picked &&
          (!listed ||
            sameSlotFields.some((f) => listed.slot[f] !== picked[f]) ||
            !read.areas.some((a) => areaKey(a.area) === areaKey(picked.area)))
        )
          this.picked = undefined;
        else if (
          picked &&
          !this.busy &&
          (read.version?.status === "published" || listed!.status.kind !== "unfilled")
        )
          this.picked = undefined;
        const day = this.openDay;
        // The menu reads its person from the week, so it cannot outlive them, even mid-fill.
        if (day && !read.people.some((p) => p.personId === day.personId)) this.openDay = undefined;
        else if (day && !this.busy) {
          const left = openSlots(read, day.personId, day.businessDay);
          if (
            read.version?.status === "published" ||
            (day.offered && left.own.length + left.other.length === 0)
          )
            this.openDay = undefined;
        }
        const fill = this.pendingFill;
        if (fill) {
          const words = assignmentQuestion(read, fill.personId, fill.slot);
          const { own, other } = openSlots(read, fill.personId, fill.slot.businessDay);
          this.pendingFill =
            this.#pick() &&
            words &&
            read.people.some((p) => p.personId === fill.personId) &&
            (this.picked ||
              [...own, ...other].some(
                ({ slot }) =>
                  slot.key === fill.slot.key &&
                  sameSlotFields.every((k) => slot[k] === fill.slot[k]),
              ))
              ? { ...fill, words }
              : undefined;
          if (!this.pendingFill && this.#pick()) {
            const selector = this.picked
              ? (["slot-picker", "data-person", fill.personId] as const)
              : (["rota-open-slots", "data-slot", fill.slot.key] as const);
            void this.updateComplete.then(() => {
              const [menu, attribute, value] = selector;
              this.shadowRoot!.querySelector(menu)
                ?.shadowRoot?.querySelector<HTMLElement>(`[${attribute}="${CSS.escape(value)}"]`)
                ?.focus();
            });
          }
        }
      })
      .catch(() => undefined)
      .finally(() => {
        stop?.();
        if (this.#stopFirstRead === stop) this.firstRead = "quiet";
      })
      .then(() => warningRead);
  }
  /** What the popup is open for, as a key, and where its anchor is drawn: `selector`, else
   *  `fallback`. */
  #pick(): PopupPick | undefined {
    if (this.picked) {
      const selector = `[data-slot="${this.picked.key}"]`;
      const grid = this.narrow ? "rota-day" : "rota-by-role";
      return { key: this.picked.key, grid, selector, fallback: selector };
    }
    if (this.openDay && this.narrow) {
      const person = `[data-person="${this.openDay.personId}"]`;
      return {
        key: `${this.openDay.personId} ${this.openDay.businessDay}`,
        grid: "rota-day",
        selector: `${person} [data-test=person]`,
        fallback: person,
      };
    }
    if (this.openDay) {
      const cell = `[data-person="${this.openDay.personId}"] td[data-day="${this.openDay.businessDay}"]`;
      return {
        key: `${this.openDay.personId} ${this.openDay.businessDay}`,
        grid: "rota-by-person",
        selector: `${cell} [data-test=day-add]`,
        fallback: cell,
      };
    }
    return undefined;
  }
  override updated() {
    this.#placeNotice();
    const popup = this.renderRoot.querySelector("rota-popup");
    const pick = this.#pick();
    if (!pick) {
      if (this.#shownFor !== undefined) popup?.hide();
      this.#shownFor = undefined;
      return;
    }
    if (this.#shownFor === pick.key) {
      void this.#reanchor(pick);
      return;
    }
    this.#shownFor = pick.key;
    void this.renderRoot.querySelector<LitElement>("rota-popup > *")!.updateComplete.then(() => {
      if (this.#pick()?.key === pick.key) popup!.show(this.#anchor!);
    });
  }
  async #reanchor(pick: PopupPick) {
    const grid = this.renderRoot.querySelector<LitElement>(pick.grid);
    if (!grid) return;
    await grid.updateComplete;
    const root = grid.shadowRoot!;
    const found =
      root.querySelector<HTMLElement>(pick.selector) ??
      root.querySelector<HTMLElement>(pick.fallback);
    const popup = this.renderRoot.querySelector("rota-popup");
    if (this.#pick()?.key !== pick.key || !found || found === this.#anchor) return;
    this.#anchor = found;
    if (popup?.shown) popup.show(found);
  }
  readonly #popupClosed = () => {
    // A close that arrives while the popup is open again belongs to an earlier showing: leave the
    // pick alone.
    if (this.renderRoot.querySelector("rota-popup")?.shown) return;
    this.pendingFill = undefined;
    this.picked = undefined;
    this.openDay = undefined;
  };
  async #refocus(grid: string, selector: string) {
    await this.updateComplete;
    const shown = this.renderRoot.querySelector<LitElement>(grid);
    if (this.#pick() || !shown) return;
    await shown.updateComplete;
    if (
      document.activeElement === document.body ||
      this.shadowRoot!.activeElement?.localName === "rota-popup"
    )
      shown.shadowRoot!.querySelector<HTMLElement>(selector)?.focus();
  }
  #choose(area: string, by: Layout) {
    this.open("rota", { week: this.week, area, by });
  }
  #go(week: string) {
    this.open("rota", { week, ...this.params });
  }
  /** A week arrow: the phone keeps its weekday in the week it moves to. */
  #stepWeek(days: number) {
    if (this.day) this.#arriving = step(this.day, days);
    this.#go(step(this.week, days));
  }
  readonly #swipe = new HorizontalSwipe((by) => {
    const grid = this.renderRoot.querySelector("rota-day");
    const marked =
      this.renderRoot.querySelector<HTMLElement>("[data-count-target]") ??
      grid?.shadowRoot?.querySelector<HTMLElement>("[data-count-target]");
    marked?.blur();
    const next = step(this.day, by);
    if (next >= this.week && next <= step(this.week, 6)) this.day = next;
    else {
      this.#arriving = next;
      this.#go(step(this.week, by * 7));
    }
  });

  @state() private pendingFill?: {
    slot: Slot;
    personId: string;
    words: NonNullable<ReturnType<typeof assignmentQuestion>>;
  };
  async #fill(slot: Slot, personId: string, confirmed = false) {
    const pick = this.#pick(),
      read = this.read,
      generation = this.#generation;
    if (
      this.busy ||
      !pick ||
      !read ||
      read.week !== this.week ||
      read.version?.status === "published" ||
      !this.canWrite
    )
      return;
    const words = assignmentQuestion(read, personId, slot);
    if (!confirmed && words) {
      this.pendingFill = { slot, personId, words };
      return;
    }
    this.busy = true;
    this.actionError = "";
    try {
      await this.api.addRotaShift({
        week: this.week,
        businessDay: slot.businessDay,
        area: slot.area,
        staffRoleId: slot.staffRoleId,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        personId,
      });
      if (generation !== this.#generation) return;
      this.picked = undefined;
      this.openDay = undefined;
      this.omitted = undefined;
      this.#watch();
    } catch (e) {
      if (generation === this.#generation)
        this.actionError = tf("staffing.rota.save_error", { reason: codeMessage(codeOf(e)) });
    } finally {
      if (generation === this.#generation) {
        this.busy = false;
        void this.#refocus(pick.grid, pick.selector);
      }
    }
  }
  async #changeWeek(copy = false) {
    const generation = this.#generation;
    if (
      this.busy ||
      !this.canWrite ||
      !this.read ||
      (copy ? !weekActions.canCopy(this.read) : this.read.version?.status !== "published")
    )
      return;
    this.clearShiftRefusal?.();
    this.busy = true;
    this.actionError = "";
    try {
      if (copy) {
        this.copying = true;
        const { leftOut } = await this.api.copyPreviousWeek(this.week);
        if (generation !== this.#generation) return;
        await this.#watch();
        if (generation !== this.#generation) return;
        this.#awaitingCopyRead = !!this.loadError;
        const empty = !this.loadError && this.read?.shifts.length === 0;
        this.omitted = leftOut.length || empty ? leftOut : undefined;
        await this.updateComplete;
        if (generation === this.#generation) weekActions.focusWeek(this.renderRoot, !!this.omitted);
        return;
      }
      const result = await this.api.changeRotaWeek(this.week);
      if (generation !== this.#generation) return;
      this.swapNotice = result.openSwaps.length || undefined;
      this.#watch();
    } catch (e) {
      if (generation !== this.#generation) return;
      const code = codeOf(e);
      this.actionError = tf(copy ? "staffing.rota.copy_error" : "staffing.rota.change_error", {
        reason: codeMessage(code),
      });
      if (copy && (code === "roster.week_not_empty" || code === "roster.not_draft")) {
        await this.#watch();
        await this.updateComplete;
        if (generation === this.#generation) weekActions.focusWeek(this.renderRoot);
      }
    } finally {
      if (generation === this.#generation) {
        this.busy = false;
        this.copying = false;
      }
    }
  }
  get #checksReady() {
    return !this.loadError && !!this.warnings;
  }
  async #publish(direct = false) {
    const version = this.read?.version,
      generation = this.#generation;
    if (
      this.busy ||
      !this.canWrite ||
      (!direct && !this.publishing) ||
      !this.#checksReady ||
      version?.status !== "draft"
    )
      return;
    this.busy = true;
    this.publishError = "";
    try {
      await this.api.publishRota(version.id);
      if (generation !== this.#generation) return;
      this.publishing = false;
      this.#watch();
    } catch (e) {
      if (generation === this.#generation) {
        const error = tf("staffing.rota.publish_error", { reason: codeMessage(codeOf(e)) });
        if (direct) this.actionError = error;
        else this.publishError = error;
      }
    } finally {
      if (generation === this.#generation) this.busy = false;
    }
  }
  /** The Show of `read`, the same object until the read or the area asked for changes. */
  #showOf(read: RotaWeek): Show {
    const area = this.params.area;
    const asked =
      area && read.areas.some((a) => areaKey(a.area) === area) ? area : area ? EVERYONE : undefined;
    if (this.#shown?.read !== read || this.#shown.asked !== asked)
      this.#shown = { read, asked, show: chosenShow(read, asked) };
    return this.#shown.show;
  }
  async #step(read: RotaWeek, show: Show, kind: "unfilled" | "partly" | "over") {
    const targets = attentionTargets(read, show, kind, this.layout);
    const same = (a: Target, b: Target | undefined) =>
      !!b && (["businessDay", "slotKey", "shiftId", "header"] as const).every((k) => a[k] === b[k]);
    const next =
      targets[(targets.findIndex((t) => same(t, this.#stepped[kind])) + 1) % targets.length]!;
    if (this.narrow) {
      this.day = next.businessDay;
      await this.updateComplete;
    }
    if (this.narrow && next.header) {
      const button = this.renderRoot.querySelector<HTMLElement>(
        `[data-test=strip] [data-day="${next.businessDay}"]`,
      )!;
      markCountTarget(button);
      this.#stepped[kind] = next;
      return;
    }
    const grid = this.renderRoot.querySelector<Grid>(
      this.narrow
        ? "rota-day"
        : (this.layout ?? layoutFor(show)) === "person"
          ? "rota-by-person"
          : "rota-by-role",
    )!;
    await grid.updateComplete;
    if (this.narrow) {
      const foot = this.renderRoot.querySelector<HTMLElement>(".foot");
      grid.style.setProperty("--rota-foot-height", `${foot?.offsetHeight ?? 0}px`);
    }
    if (grid.focusTarget(next)) this.#stepped[kind] = next;
  }
  #labour(read: RotaWeek, show: Show) {
    if (!this.warnings?.ruleset) return nothing;
    const ids = new Set(peopleShown(read, show).map((p) => p.personId));
    const count =
      show.kind === "everyone"
        ? this.warnings.breaches.length
        : this.warnings.breaches.filter((b) => ids.has(b.personId)).length;
    return html`<span class="labour" role="status" data-test="labour-count"
      ><span aria-hidden="true">⚠</span>
      ${count === 1 ? t("staffing.rota.labour_one") : tf("staffing.rota.labour_count", { count: String(count) })}</span
    >`;
  }
  #action(read: RotaWeek, show: Show) {
    if (!this.canWrite) return nothing;
    if (read.version?.status === "published")
      return html`<wt-button
        variant="secondary"
        data-test="change-week"
        ?loading=${this.busy}
        @click=${() => void this.#changeWeek()}
        >${t("staffing.rota.change_week")}</wt-button
      >`;
    const ready = this.#checksReady && rotaModel(read, show).shiftCount > 0;
    return html`${weekActions.canCopy(read) ? html`<wt-button variant="secondary" data-test="copy-week" ?loading=${this.copying} ?disabled=${this.busy && !this.copying} @click=${() => void this.#changeWeek(true)}>${t("staffing.rota.copy_previous")}</wt-button>` : nothing}<wt-button
        data-test="publish-week"
        variant=${ready ? "primary" : "secondary"}
        ?disabled=${this.busy || !ready}
        @click=${() => {
          this.actionError = "";
          if (!this.warnings?.breaches.length && !publishIssues(read).length)
            return void this.#publish(true);
          this.publishing = true;
          this.publishError = "";
        }}
        >${t(read.version?.changedSincePublished ? "staffing.rota.publish_changes" : "staffing.rota.publish")}</wt-button
      >`;
  }
  /** The phone's week: a button per day, marked when it needs attention and muted when Closed. */
  #strip(read: RotaWeek, show: Show) {
    const people =
      this.layout === "person" && show.kind === "area"
        ? new Set(peopleShown(read, show).map((p) => p.personId))
        : undefined;
    return html`<div
      class="strip"
      role="group"
      aria-label=${t("staffing.rota.days")}
      data-test="strip"
    >
      ${read.days.map(({ businessDay, notInSlot }) => {
        const { counts, closed } = rotaModel(read, show).days.get(businessDay)!;
        const attention =
          counts.unfilled + counts.partly + counts.over > 0 ||
          read.shifts.some((s) => {
            const loose = notInSlot.some((n) => n.shiftId === s.shiftId);
            if (!loose && s.businessDay !== businessDay) return false;
            const visible = people
              ? people.has(s.personId)
              : loose || show.kind === "everyone" || (s.area && areaKey(s.area) === show.key);
            return visible && conflict(read, s.personId, s);
          });
        return html`<button
          type="button"
          data-day=${businessDay}
          aria-current=${businessDay === this.today ? "date" : nothing}
          aria-pressed=${businessDay === this.day ? "true" : "false"}
          ?data-attention=${attention}
          ?data-closed=${closed}
          @click=${() => {
            this.day = businessDay;
          }}
        >
          <span>${formatWeekday(businessDay, currentLocale(), "short")}</span>
          <span class="date">${formatDayNumber(businessDay, currentLocale())}</span>
          ${
            attention
              ? html`<span class="dot" aria-hidden="true"></span>
                  <span class="visually-hidden">${t("staffing.rota.needs_attention")}</span>`
              : nothing
          }
        </button>`;
      })}
    </div>`;
  }
  readonly #editShift = (e: CustomEvent<{ shiftId: string }>) => {
    this.actionError = "";
    const show = this.#showOf(this.read!);
    if (this.openShift)
      this.openShift(e.detail.shiftId, this.week, show.kind === "area" ? show.key : EVERYONE);
    else this.editor = e.detail;
  };
  readonly #pickSlot = (e: CustomEvent<{ slot: Slot; anchor: HTMLElement }>) => {
    this.clearShiftRefusal?.();
    this.picked = e.detail.slot;
    this.#anchor = e.detail.anchor;
    this.actionError = "";
  };
  readonly #openDay = (
    e: CustomEvent<{ personId: string; businessDay: string; anchor: HTMLElement }>,
  ) => {
    this.clearShiftRefusal?.();
    const { personId, businessDay, anchor } = e.detail;
    const open = openSlots(this.read!, personId, businessDay);
    this.openDay = { personId, businessDay, offered: open.own.length + open.other.length > 0 };
    this.#anchor = anchor;
    this.actionError = "";
  };
  #grid(read: RotaWeek, show: Show) {
    const editable = this.canWrite && read.version?.status !== "published";
    const breaches = this.warnings?.breaches ?? NO_BREACHES;
    if (this.narrow)
      return html`<rota-day
        .today=${this.today}
        .week=${read}
        .show=${show}
        .layout=${this.layout}
        .businessDay=${this.day}
        @add-shift=${() => {
          this.editor = {
            businessDay: this.day,
            area: show.kind === "area" ? show.area : undefined,
          };
        }}
        .breaches=${breaches}
        .editable=${editable}
        ?inert=${this.busy}
        .canAdd=${read.areas.length > 0}
        @edit-shift=${this.#editShift}
        @pick-slot=${this.#pickSlot}
        @open-day=${this.#openDay}
        @pointerdown=${(e: PointerEvent) => this.#swipe.start(e)}
      ></rota-day>`;
    if ((this.layout ?? layoutFor(show)) === "person") {
      if (show.kind === "area" && !hasStaffing(read, show) && !peopleShown(read, show).length)
        return nothing;
      return html`<rota-by-person
        .show=${show}
        .today=${this.today}
        .week=${read}
        .canAdd=${read.areas.length > 0}
        .breaches=${breaches}
        .editable=${editable}
        ?inert=${this.busy}
        @edit-shift=${this.#editShift}
        @open-day=${this.#openDay}
      ></rota-by-person>`;
    }
    if (
      rotaModel(read, show, "role").roles.length === 0 &&
      !read.days.some((d) => d.notInSlot.length > 0)
    )
      return nothing;
    return html`<rota-by-role
      .today=${this.today}
      .week=${read}
      .breaches=${breaches}
      .show=${show}
      .editable=${editable}
      ?inert=${this.busy}
      @edit-shift=${this.#editShift}
      @add-shift=${(
        e: CustomEvent<{ businessDay: string; area?: AreaRef; staffRoleId: string }>,
      ) => {
        this.editor = e.detail;
      }}
      @pick-slot=${this.#pickSlot}
    ></rota-by-role>`;
  }
  override render() {
    const read = this.read?.week === this.week ? this.read : undefined;
    const show = read ? this.#showOf(read) : undefined;
    const setup = read ? rotaSetupStep(read) : 0;
    const attention =
      read && show
        ? weekActions.rotaAttention(read, show, (k) => void this.#step(read, show, k))
        : undefined;
    const published = read?.version?.status === "published";
    const action = read && !setup ? this.#action(read, show!) : nothing;
    const failure = panelReadFailure(this.loadError, this.warningsError);
    const notice = failure
      ? firstReadNotice(
          failure.unreachable ? "unreachable" : { failed: failure.message },
          readStateCopy(currentLocale()),
          () => (this.loadError ? this.#watch() : this.#watchWarnings(this.week)),
          true,
        )
      : nothing;
    return html`<div class="head ${this.narrow ? "phone" : ""}" data-test="bar">
        ${periodStepper({
          title: html`<h2 tabindex="-1" data-test="week">
            ${this.week ? rotaWeekTitle(this.week) : nothing}
          </h2>`,
          candidates: rotaTitleCandidates(),
          previousLabel: t("staffing.rota.previous"),
          nextLabel: t("staffing.rota.next"),
          onStep: (by) => this.#stepWeek(by * 7),
          todayLabel: this.today ? t("staffing.rota.today") : undefined,
          onToday: () => this.#go(mondayOf(this.today)),
        })}
        ${
          read
            ? html`${this.narrow && !setup ? this.#strip(read, show!) : nothing}
                <wt-combobox
                  name="area"
                  label=${t("staffing.month.area")}
                  search="never"
                  .value=${show!.kind === "area" ? show!.key : EVERYONE}
                  .options=${[{ value: EVERYONE, fixed: true, label: t("staffing.rota.everyone") }, ...areaOptions(read.areas)]}
                  @wt-change=${(e: CustomEvent<{ value: string }>) => this.#choose(e.detail.value, this.layout ?? layoutFor(show!))}
                ></wt-combobox>
                ${setup ? nothing : layoutSwitch(this.layout ?? layoutFor(show!), (by) => this.#choose(show!.kind === "area" ? show!.key : EVERYONE, by))}
                ${
                  setup
                    ? nothing
                    : html`<div class="end">
                        <wt-lozenge data-test="state" tone=${published ? "success" : "neutral"}
                          >${t(published ? "staffing.rota.published" : "staffing.rota.draft")}</wt-lozenge
                        >
                        ${
                          !published && read.version?.changedSincePublished
                            ? html`<span class="note" data-test="still-published"
                                >${t("staffing.rota.still_published")}</span
                              >`
                            : nothing
                        }
                        <span class="attention" data-test="attention">${attention!.body}</span>
                        ${this.#labour(read, show!)} ${this.narrow ? nothing : action}
                      </div>`
                }`
            : nothing
        }
      </div>
      <slot @slotchange=${this.#placeNotice}></slot>
      <span class="visually-hidden" role="status" data-test="attention-status"
        >${attention?.words ?? ""}</span
      >
      ${weekActions.copyNotice(this.omitted)}
      ${this.swapNotice ? html`<p class="swap" role="status" data-test="swap-notice">${tf(this.swapNotice === 1 ? "staffing.rota.open_swap_one" : "staffing.rota.open_swaps", { count: String(this.swapNotice) })}</p>` : nothing}
      ${this.publishing ? nothing : notice}
      ${this.#refusals.render(this.#pick() ? "" : this.actionError, t("staffing.role.close_notice"))}
      ${
        read && setup
          ? rotaSetupSteps(read, setup, {
              staffRoles: this.canWriteStaffing
                ? () => this.openSetupPage?.("/staff-roles")
                : undefined,
              users: this.canOpenUsers ? () => this.openSetupPage?.("/staff") : undefined,
              paint: this.canWriteStaffing
                ? (target, variant) =>
                    staffingLink(
                      {
                        ...(this.params.area === EVERYONE ? {} : this.params),
                        month: this.week.slice(0, 7),
                        painter: target.painter,
                        [target.painter]: target.id,
                      },
                      this.open,
                      tf("staffing.setup.set_needs", { name: target.name }),
                      variant,
                    )
                : undefined,
            })
          : nothing
      }
      ${
        read && !setup
          ? html`${read.areas.length === 0 ? html`<wt-card>${emptyReadMessage(t("staffing.rota.empty"))}</wt-card>` : nothing}
              ${
                (this.layout ?? layoutFor(show!)) === "person" &&
                read.areas.length > 0 &&
                this.canWrite &&
                peopleShown(read, show!).length > 0 &&
                rotaModel(read, show!).shiftCount === 0
                  ? html`<p data-test="no-shifts-hint">
                      ${t(this.narrow ? "staffing.rota.no_shifts_hint_phone" : "staffing.rota.no_shifts_hint")}
                    </p>`
                  : nothing
              }
              ${(show!.kind === "area" || (this.layout ?? layoutFor(show!)) === "role") && read.areas.length > 0 && !hasStaffing(read, show!) ? unpainted(read, show!, this.narrow ? this.day : undefined, this, () => this.#choose(EVERYONE, "person")) : nothing}
              ${this.#grid(read, show!)}
              <rota-popup
                .heading=${this.picked ? slotHeading(read, this.picked) : this.openDay ? openHeading(read, this.openDay.personId, this.openDay.businessDay) : ""}
                @rota-popup-close=${this.#popupClosed}
              >
                ${
                  this.picked
                    ? html`<slot-picker
                        .week=${read}
                        .pickedSlot=${this.picked}
                        .ruleset=${this.warnings?.ruleset ?? null}
                        .busy=${this.busy}
                        .error=${this.actionError}
                        .showCancel=${this.narrow}
                        @choose=${(e: CustomEvent<{ personId: string }>) => void this.#fill(this.picked!, e.detail.personId)}
                        @close-picker=${() => {
                          this.picked = undefined;
                          this.actionError = "";
                        }}
                      ></slot-picker>`
                    : this.openDay
                      ? html`<rota-open-slots
                          .week=${read}
                          .personId=${this.openDay.personId}
                          .businessDay=${this.openDay.businessDay}
                          .busy=${this.busy}
                          .error=${this.actionError}
                          .showCancel=${this.narrow}
                          @choose-slot=${(e: CustomEvent<{ slot: Slot }>) => void this.#fill(e.detail.slot, this.openDay!.personId)}
                          @another-shift=${(
                            e: CustomEvent<{ personId: string; businessDay: string }>,
                          ) => {
                            this.openDay = undefined;
                            this.editor = e.detail;
                          }}
                          @close-menu=${() => {
                            this.openDay = undefined;
                            this.actionError = "";
                          }}
                        ></rota-open-slots>`
                      : nothing
                }
                ${
                  this.pendingFill && this.#pick()
                    ? confirmAssignment(
                        this.pendingFill.words,
                        true,
                        () => {
                          this.pendingFill = undefined;
                        },
                        () => {
                          const fill = this.pendingFill!;
                          this.pendingFill = undefined;
                          void this.#fill(fill.slot, fill.personId, true);
                        },
                      )
                    : nothing
                }
              </rota-popup>`
          : read || this.loadError
            ? nothing
            : html`<div class="first-content-read">
                ${this.firstRead === "quiet" ? nothing : listReadShapes()}
                ${firstReadNotice(this.firstRead, readStateCopy(currentLocale()))}
              </div>`
      }
      ${
        read
          ? html`<rota-shift-dialog
              .open=${!!this.editor}
              .api=${this.api}
              .week=${read}
              .shiftId=${this.editor?.shiftId}
              .businessDay=${this.editor?.businessDay ?? ""}
              .personId=${this.editor?.personId ?? ""}
              .area=${this.editor?.area ? areaKey(this.editor.area) : ""}
              .staffRoleId=${this.editor?.staffRoleId ?? ""}
              @shift-close=${() => this.#closeShift()}
              @shift-saved=${() => {
                this.#closeShift();
                this.omitted = undefined;
                this.#watch();
              }}
            ></rota-shift-dialog>`
          : nothing
      }
      <rota-publish-dialog
        .open=${this.publishing}
        .notice=${this.publishing ? notice : nothing}
        .waiting=${!this.#checksReady}
        .week=${read}
        .breaches=${this.warnings?.breaches ?? NO_BREACHES}
        .busy=${this.busy}
        .error=${this.publishError}
        @back=${() => {
          if (!this.busy) this.publishing = false;
        }}
        @publish=${() => void this.#publish()}
      ></rota-publish-dialog>
      ${this.narrow && action !== nothing ? html`<div class="foot" data-test="foot">${action}</div>` : nothing}`;
  }
}
