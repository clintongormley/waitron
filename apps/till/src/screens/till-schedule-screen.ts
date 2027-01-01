import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { queuedLiveRefresh } from "../state/live-gate.js";
import { bookingDates, hoursText } from "@waitron/workforce/hours-strings";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { localRefusals, localRefusalStyles, refusalBox } from "../widgets/refusal-box.js";
import { keepTimesTogether } from "@waitron/shared";
import {
  formatScheduledShift,
  shiftWorkLines,
  hasFutureSwapShifts,
} from "@waitron/workforce/hours-time";
import { LitElement, css, html, nothing } from "lit";
import type { PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type ComboboxOption,
  type DraftScope,
  type LeaveCoordinator,
  FormFeedback,
  EMPTY_REQUIRED,
  draftScopeFor,
  saveActionState,
  submitOnEnter,
  baseStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { renderInLocale, currentLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { TillApi } from "../api/client.js";
import type { AbsenceKind, MyAbsence, MyShift, MySwap } from "../api/attendance-api.js";
import type { StaffMember } from "../api/device-session-api.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "../widgets/first-read-notice.js";

/** Mirrors the server's `absence_kind` enum; the server re-validates. */
const ABSENCE_KINDS: readonly AbsenceKind[] = ["holiday", "sick_leave", "leave", "unpaid"];

const WINDOW_DAYS = 14;
type CoverDraft = Parameters<TillApi["requestSwap"]>[0];
type AbsenceDraft = Parameters<TillApi["requestAbsence"]>[0];
const sameCover = (a: CoverDraft, b: CoverDraft) =>
  a.fromShiftId === b.fromShiftId && a.toPersonId === b.toPersonId && a.toShiftId === b.toShiftId;
const sameAbsence = (a: AbsenceDraft, b: AbsenceDraft) =>
  a.kind === b.kind && a.startsOn === b.startsOn && a.endsOn === b.endsOn && a.note === b.note;

/** Keyed by the request field a message belongs to; any other key goes in the bottom message. */
type Errors = Record<string, string>;
const COVER_FIELDS: ReadonlySet<string> = new Set(["fromShiftId", "toPersonId"]);
const ABSENCE_FIELDS: ReadonlySet<string> = new Set(["kind", "startsOn", "endsOn", "note"]);

/** The till's client spreads the error's `params` onto what it throws, so `field` sits at the top. */
function refusalFor(error: unknown, fields: ReadonlySet<string>, locale?: string): Errors {
  const { code, field } = (error ?? {}) as { code?: unknown; field?: unknown };
  const message = codeMessage(typeof code === "string" ? code : "server.internal", locale);
  return { [typeof field === "string" && fields.has(field) ? field : "refusal"]: message };
}

const NONE: ComboboxOption = { value: "", label: "—" };

type ScheduleRead = "shifts" | "swaps" | "absences";
const SCHEDULE_READ_FAILURE = {
  shifts: "schedule.shifts_failed",
  swaps: "schedule.swaps_failed",
  absences: "schedule.absences_failed",
} as const;

/**
 * `date`'s LOCAL calendar day as `YYYY-MM-DD`. The till sits at the venue, and the server compares the
 * window against each shift's local wall date. Not `toISOString()`, which is UTC and near local
 * midnight names a different day.
 */
export function localIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** The half-open `[from, to)` window of LOCAL dates for the shifts read. */
export function scheduleWindow(now: Date, days: number): { from: string; to: string } {
  const to = new Date(now);
  to.setDate(to.getDate() + days);
  return { from: localIsoDate(now), to: localIsoDate(to) };
}

/**
 * The STAFF-FACING schedule screen. The server takes the requester of every action from the session,
 * never from the request body.
 */
@customElement("till-schedule-screen")
export class TillScheduleScreen extends LitElement {
  static override styles = [
    localRefusalStyles,
    baseStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    css`
      :host {
        display: block;
      }

      /* The top bar reaches the drill's edges; the content keeps its side inset inside the page's
         padding (--wt-screen-edge, where the shell gives the drill the window's edges). */
      .screen {
        --schedule-edge: calc(var(--wt-space-4) + var(--wt-screen-edge, 0px));
        padding: 0 var(--schedule-edge) calc(var(--wt-space-4) + var(--board-messages, 0px));
        --wt-form-actions-surface: var(--wt-color-bg);
      }

      .screen > :not(wt-top-bar) {
        max-inline-size: var(--wt-visit-schedule-width, none);
        margin-inline: auto;
      }

      wt-top-bar {
        position: sticky;
        inset-block-start: 0;
        z-index: 1;
        margin-block-end: var(--wt-space-4);
        margin-inline: calc(-1 * var(--schedule-edge));
      }

      .schedule-read > .first-read-notice.inline {
        margin-block-end: var(--wt-space-3);
      }

      section {
        margin-bottom: var(--wt-space-5);
      }

      h2 {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      ul {
        margin: 0;
        padding: 0;
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }

      li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }

      li:has(> .reason) {
        display: grid;
        grid-template-columns: 1fr auto;
        row-gap: var(--wt-space-1);
      }
      .reason {
        display: block;
        grid-column: 1 / -1;
        white-space: pre-line;
      }
      .meta {
        overflow-wrap: anywhere;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .shift-part {
        display: inline-block;
        max-inline-size: 100%;
      }

      .form {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: var(--wt-space-3);
      }

      .form wt-combobox {
        flex: 0 1 calc(var(--wt-space-6) * 7);
        min-width: 0;
      }

      .form wt-combobox[name="cover-shift"] {
        flex-basis: calc(var(--wt-space-6) * 10);
      }

      .form wt-form-actions {
        margin-top: var(--wt-space-3);
      }
    `,
  ];

  @property({ attribute: false }) live?: TillLiveConnection;
  #updates?: ReturnType<typeof queuedLiveRefresh>;

  /** The HTTP face of the till. Set before the element connects (its lifecycle loads the schedule). */
  @property({ attribute: false }) visitLocale?: string;
  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) staff: StaffMember[] = [];
  @property() operatorPersonId = "";
  @property({ attribute: false }) backKey: "schedule.back" | "action.back" = "schedule.back";

  /** The three lists: `undefined` until a load succeeds, then the (possibly empty) rows. */
  @state() private shifts?: MyShift[];
  @state() private swaps?: MySwap[];
  @state() private absences?: MyAbsence[];
  @state() private failed: ReadonlyMap<ScheduleRead, FailedReadView> = new Map();
  @state() private noticeCode?: string;
  @state() private busy = false;
  @state() private reloading = false;

  @state() private coverShiftId = "";
  @state() private coverColleagueId = "";
  @state() private absKind: AbsenceKind = "holiday";
  @state() private absFrom = "";
  @state() private absTo = "";
  @state() private absNote = "";
  @state() private coverRefusals: Errors = {};
  @state() private absRefusals: Errors = {};

  readonly #coverFeedback = new FormFeedback(this);
  readonly #absenceFeedback = new FormFeedback(this);
  #coverScope?: DraftScope<CoverDraft>;
  #absenceScope?: DraftScope<AbsenceDraft>;
  #leave?: LeaveCoordinator;
  #connection = 0;
  #generation = 0;

  #coverDraft(): CoverDraft {
    return { fromShiftId: this.coverShiftId, toPersonId: this.coverColleagueId, toShiftId: null };
  }

  #absenceDraft(): AbsenceDraft {
    return {
      kind: this.absKind,
      startsOn: this.absFrom,
      endsOn: this.absTo,
      note: this.absNote === "" ? null : this.absNote,
    };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const cover = draftScopeFor<CoverDraft>(this, {
      id: {},
      parent: this,
      current: () => this.#coverDraft(),
      snapshot: (value) => ({ ...value }),
      equal: sameCover,
      restore: (value) => {
        this.coverShiftId = value.fromShiftId;
        this.coverColleagueId = value.toPersonId;
      },
    });
    const absence = draftScopeFor<AbsenceDraft>(this, {
      id: {},
      parent: this,
      current: () => this.#absenceDraft(),
      snapshot: (value) => ({ ...value }),
      equal: sameAbsence,
      restore: (value) => {
        this.absKind = value.kind;
        this.absFrom = value.startsOn;
        this.absTo = value.endsOn;
        this.absNote = value.note ?? "";
      },
    });
    this.#leave = cover.coordinator;
    this.#coverScope = cover.scope;
    this.#absenceScope = absence.scope;
    this.#updates = queuedLiveRefresh(this.live, {
      types: TILL_LIVE_TYPES.schedule!,
      refreshOnEveryReady: true,
      immediate: true,
      run: () => this.#reload(),
    });
  }

  override disconnectedCallback(): void {
    this.#updates?.stop();
    this.#connection++;
    this.#coverScope?.dispose();
    this.#absenceScope?.dispose();
    this.#coverScope = undefined;
    this.#absenceScope = undefined;
    this.#leave = undefined;
    this.coverShiftId = "";
    this.coverColleagueId = "";
    this.absKind = "holiday";
    this.absFrom = "";
    this.absTo = "";
    this.absNote = "";
    this.#coverFeedback.reset();
    this.#absenceFeedback.reset();
    this.coverRefusals = {};
    this.absRefusals = {};
    this.busy = false;
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (
      this.coverShiftId &&
      this.shifts?.some(
        (shift) => shift.id === this.coverShiftId && Date.parse(shift.startsAt) <= Date.now(),
      )
    ) {
      this.coverShiftId = "";
      this.#coverScope?.changed();
    }
    if (
      this.coverColleagueId !== "" &&
      (changed.has("staff") || changed.has("operatorPersonId")) &&
      !this.#colleagues().some((person) => person.personId === this.coverColleagueId)
    ) {
      this.coverColleagueId = "";
      this.#coverScope?.changed();
    }
  }

  #colleagues(): StaffMember[] {
    return this.staff.filter((s) => s.personId !== this.operatorPersonId);
  }

  #window(): { from: string; to: string } {
    return scheduleWindow(new Date(), WINDOW_DAYS);
  }

  #retry(): Promise<void> | undefined {
    if (!this.isConnected || this.reloading) return undefined;
    this.failed = new Map();
    return this.#reload();
  }

  async #reload(): Promise<void> {
    const generation = ++this.#generation;
    this.reloading = true;
    try {
      await this.#loadLists(generation);
    } finally {
      if (generation === this.#generation) this.reloading = false;
    }
  }

  async #loadLists(generation: number): Promise<void> {
    const connection = this.#connection;
    const current = () =>
      this.isConnected && connection === this.#connection && generation === this.#generation;
    const read = async <T>(
      name: ScheduleRead,
      load: () => Promise<T>,
      apply: (rows: T) => void,
    ): Promise<void> => {
      try {
        const rows = await load();
        if (!current()) return;
        apply(rows);
        if (this.failed.has(name)) {
          const failed = new Map(this.failed);
          failed.delete(name);
          this.failed = failed;
        }
      } catch (error) {
        if (current())
          this.failed = new Map(this.failed).set(
            name,
            failedTillRead(error, SCHEDULE_READ_FAILURE[name]),
          );
      }
    };
    const { from, to } = this.#window();
    await Promise.all([
      read(
        "shifts",
        () => this.api.listMyShifts(from, to),
        (shifts) => {
          this.shifts = shifts;
          if (this.coverShiftId !== "" && !shifts.some((shift) => shift.id === this.coverShiftId)) {
            this.coverShiftId = "";
            this.#coverScope?.changed();
          }
        },
      ),
      read(
        "swaps",
        () => this.api.listMySwaps(),
        (swaps) => (this.swaps = swaps),
      ),
      read(
        "absences",
        () => this.api.listMyAbsences(),
        (absences) => (this.absences = absences),
      ),
    ]);
  }

  async #act(
    fn: () => Promise<void>,
    refused: (error: unknown) => void | Promise<void>,
  ): Promise<void> {
    if (!this.isConnected || this.busy) return;
    const connection = this.#connection;
    this.busy = true;
    this.noticeCode = undefined;
    try {
      await fn();
      if (!this.isConnected || connection !== this.#connection) return;
      await this.#reload();
    } catch (error) {
      if (!this.isConnected || connection !== this.#connection) return;
      await refused(error);
    } finally {
      if (this.isConnected && connection === this.#connection) this.busy = false;
    }
  }

  #accept(swapId: string): void {
    void this.#act(
      () => this.api.acceptSwap(swapId),
      async (error) => {
        const code = (error as { code?: string }).code ?? "server.internal";
        this.noticeCode = code;
        if (code.startsWith("swap.")) await this.#reload();
      },
    );
  }

  #coverErrors(): Errors {
    const errors: Errors = {};
    if (this.coverShiftId === "") errors.fromShiftId = EMPTY_REQUIRED;
    if (this.coverColleagueId === "") errors.toPersonId = EMPTY_REQUIRED;
    return errors;
  }

  #absenceErrors(): Errors {
    const errors: Errors = {};
    if (this.absFrom === "") errors.startsOn = EMPTY_REQUIRED;
    if (this.absTo === "") errors.endsOn = EMPTY_REQUIRED;
    else if (this.absFrom !== "" && this.absTo < this.absFrom) {
      errors.endsOn = t("schedule.absence_to_before_from");
    }
    return errors;
  }

  #formErrors(feedback: FormFeedback, refusals: Errors, checks: Errors): Errors {
    return { ...feedback.remaining(refusals), ...(feedback.attempted ? checks : {}) };
  }

  #focusFirstInvalid(feedback: FormFeedback, form: string): void {
    const container = this.shadowRoot?.querySelector(`.${form} .form`);
    if (container) void feedback.focus(container);
  }

  #bottomMessage(feedback: FormFeedback, errors: Errors, fields: ReadonlySet<string>): string {
    const marked = new Set(Object.keys(errors).filter((key) => fields.has(key)));
    return feedback.message(errors, marked);
  }

  #submitCover(): void {
    if (!this.isConnected || this.busy) return;
    if (saveActionState(this.#coverScope).unchanged) return;
    this.#coverFeedback.press();
    this.coverRefusals = {};
    if (Object.keys(this.#coverErrors()).length > 0) {
      this.#focusFirstInvalid(this.#coverFeedback, "cover");
      return;
    }
    const submitted = this.#coverDraft();
    const connection = this.#connection;
    void this.#act(
      async () => {
        await this.api.requestSwap(submitted);
        if (!this.isConnected || connection !== this.#connection) return;
        this.#coverFeedback.reset();
        if (sameCover(this.#coverDraft(), submitted)) {
          this.coverShiftId = "";
          this.coverColleagueId = "";
          this.#coverScope?.commit(this.#coverDraft());
        } else this.#coverScope?.commit(submitted);
      },
      (error) => {
        this.coverRefusals = refusalFor(error, COVER_FIELDS, this.visitLocale);
        this.#coverFeedback.newRefusal();
        if (!this.coverRefusals.refusal) this.#focusFirstInvalid(this.#coverFeedback, "cover");
      },
    );
  }

  #submitAbsence(): void {
    if (!this.isConnected || this.busy) return;
    if (saveActionState(this.#absenceScope).unchanged) return;
    this.#absenceFeedback.press();
    this.absRefusals = {};
    if (Object.keys(this.#absenceErrors()).length > 0) {
      this.#focusFirstInvalid(this.#absenceFeedback, "request-absence");
      return;
    }
    const submitted = this.#absenceDraft();
    const connection = this.#connection;
    void this.#act(
      async () => {
        await this.api.requestAbsence(submitted);
        if (!this.isConnected || connection !== this.#connection) return;
        this.#absenceFeedback.reset();
        if (sameAbsence(this.#absenceDraft(), submitted)) {
          this.absFrom = "";
          this.absTo = "";
          this.absNote = "";
          this.#absenceScope?.commit(this.#absenceDraft());
        } else this.#absenceScope?.commit(submitted);
      },
      (error) => {
        this.absRefusals = refusalFor(error, ABSENCE_FIELDS, this.visitLocale);
        this.#absenceFeedback.newRefusal();
        if (!this.absRefusals.refusal)
          this.#focusFirstInvalid(this.#absenceFeedback, "request-absence");
      },
    );
  }

  #back(): void {
    if (!this.isConnected || this.busy) return;
    const proceed = () =>
      this.dispatchEvent(new CustomEvent("back-to-counter", { bubbles: true, composed: true }));
    if (!this.#leave) {
      proceed();
      return;
    }
    void this.#leave.request({
      scopes: [this],
      reason: "navigation",
      proceed: () => {
        proceed();
      },
    });
  }

  #shiftLabel(shift: MyShift): string {
    const { date, timeRange } = formatScheduledShift(shift, currentLocale());
    const time = `${date} ${timeRange}`;
    return shift.description ? `${time} · ${shift.description}` : time;
  }

  #swapShift(shift: MySwap["fromShift"]) {
    if (!shift) return t("schedule.shift_time_unavailable");
    const { date, timeRange } = formatScheduledShift(shift, currentLocale());
    return html`<span class="shift-part">${date}</span>
      <span class="shift-part">${timeRange}</span>`;
  }

  override render() {
    return renderInLocale(this.visitLocale, () => this.#content());
  }

  #content() {
    const back = t(this.backKey);
    const backToCounter = this.backKey === "schedule.back";
    return html`
      <div class="screen">
        <wt-top-bar
          .heading=${t("schedule.title")}
          .backLabel=${backToCounter ? t("tab.counter") : back}
          .backAccessibleLabel=${backToCounter ? back : null}
          .backDisabled=${this.busy}
          @wt-back=${(event: Event) => {
            event.stopPropagation();
            this.#back();
          }}
        ></wt-top-bar>
        ${
          this.noticeCode
            ? localRefusals(
                refusalBox(
                  {
                    action: "accept",
                    said: codeMessage(this.noticeCode),
                    close: () => {
                      this.noticeCode = undefined;
                    },
                  },
                  { resting: () => this },
                ),
              )
            : nothing
        }
        ${this.#body()}
      </div>
    `;
  }

  #body() {
    if (
      this.shifts === undefined &&
      this.swaps === undefined &&
      this.absences === undefined &&
      this.failed.size === 0
    ) {
      return this.#listLoading("shifts");
    }
    const failures = [...this.failed.values()];
    const replied = failures.find((view) => view !== "box-unreachable");
    const failure: FailedReadView =
      replied && failures.length > 1
        ? { failed: "schedule.load_failed" }
        : (replied ?? "box-unreachable");
    return html`<div class="schedule-read">
      ${this.failed.size > 0 ? firstReadNotice(failure, () => this.#retry(), true, this.reloading) : nothing}
      ${this.#shiftsSection()} ${this.#swapsSection()} ${this.#coverSection()}
      ${this.#absencesSection()} ${this.#absenceForm()}
    </div>`;
  }

  #pendingList() {
    return (["shifts", "swaps", "absences"] as const).find(
      (read) => this[read] === undefined && !this.failed.has(read),
    );
  }

  readonly #reading = new FirstListRead(this, () => this.#pendingList() !== undefined, {
    locale: currentLocale,
  });

  #listLoading(read: ScheduleRead) {
    if (this.failed.has(read)) return nothing;
    return html`<div role="status" aria-label=${t("schedule.loading")}>
      ${this.#reading.render(read, read === this.#pendingList())}
    </div>`;
  }

  #shiftsSection() {
    const shifts = this.shifts;
    return html`<section class="shifts">
      <h2>${t("schedule.shifts_title")}</h2>
      ${
        shifts === undefined
          ? this.#listLoading("shifts")
          : shifts.length === 0
            ? emptyReadMessage(t("schedule.shifts_empty"))
            : html`<ul>
                ${shifts.map(
                  (shift) =>
                    html`<li class="shift" data-shift=${shift.id}>
                      <div>
                        ${this.#shiftLabel(shift)}
                        ${shiftWorkLines(shift, currentLocale(), shift.timeZone).map((line) => html`<div class="meta">${keepTimesTogether(line)}</div>`)}
                      </div>
                    </li>`,
                )}
              </ul>`
      }
    </section>`;
  }

  #swapsSection() {
    const now = Date.now();
    const visible = this.swaps?.filter(
      (s) => s.direction === "offered_to_me" && s.status === "requested",
    );
    for (const swap of this.swaps ?? []) {
      if (
        swap.status === "rejected" &&
        [swap.fromShift, swap.toShift].some((shift) => shift && Date.parse(shift.startsAt) > now)
      )
        visible!.push(swap);
    }
    return html`<section class="swaps">
      <h2>${t("schedule.swaps_title")}</h2>
      ${
        visible === undefined
          ? this.#listLoading("swaps")
          : visible.length === 0
            ? emptyReadMessage(t("schedule.swaps_empty"))
            : html`<ul>
                ${visible.map(
                  (swap) =>
                    html`<li class="swap" data-swap=${swap.id}>
                      <div>
                        ${swap.otherPersonName} ·
                        <span class="meta">${t(`schedule.${swap.direction}`)}</span>
                        ${swap.status === "rejected" ? html`<div class="meta">${hoursText(currentLocale(), "attendance.declined")}</div>` : nothing}
                        ${
                          swap.fromShift || !swap.paused
                            ? html`<div class="meta">${this.#swapShift(swap.fromShift)}</div>`
                            : nothing
                        }
                        ${
                          swap.toShiftId !== null && (swap.toShift || !swap.paused)
                            ? html`<div class="meta">
                                ${t("schedule.return_shift")}: ${this.#swapShift(swap.toShift)}
                              </div>`
                            : nothing
                        }
                        ${
                          swap.paused
                            ? html`<div class="meta">${codeMessage("swap.shift_unavailable")}</div>`
                            : nothing
                        }
                        ${this.#declineReason(swap.declineReason)}
                      </div>
                      ${
                        swap.status === "requested" && !swap.paused && hasFutureSwapShifts(swap)
                          ? html`<wt-button
                              class="accept"
                              variant="primary"
                              ?disabled=${this.busy}
                              @click=${() => this.#accept(swap.id)}
                            >
                              ${t("schedule.accept")}
                            </wt-button>`
                          : nothing
                      }
                    </li>`,
                )}
              </ul>`
      }
    </section>`;
  }

  #coverSection() {
    const now = Date.now();
    const shifts = (this.shifts ?? []).filter((shift) => Date.parse(shift.startsAt) > now);
    const colleagues = this.#colleagues();
    const save = saveActionState(this.#coverScope);
    const feedback = this.#coverFeedback;
    const checks = feedback.attempted ? this.#coverErrors() : {};
    const errors = this.#formErrors(feedback, this.coverRefusals, checks);
    const marked = Object.keys(checks).length > 0;
    return html`<section class="cover">
      <h2>${t("schedule.cover_title")}</h2>
      <div class="form">
        ${this.#dropdown(
          "cover-shift",
          t("schedule.cover_shift"),
          [NONE, ...shifts.map((shift) => ({ value: shift.id, label: this.#shiftLabel(shift) }))],
          this.coverShiftId,
          (value) => {
            this.coverShiftId = value;
            this.#coverScope?.changed();
            feedback.dismiss("fromShiftId");
          },
          { required: true, error: errors.fromShiftId ?? "" },
        )}
        ${this.#dropdown(
          "cover-colleague",
          t("schedule.cover_colleague"),
          [
            NONE,
            ...colleagues.map((person) => ({
              value: person.personId,
              label: person.displayName,
            })),
          ],
          this.coverColleagueId,
          (value) => {
            this.coverColleagueId = value;
            this.#coverScope?.changed();
            feedback.dismiss("toPersonId");
          },
          { required: true, error: errors.toPersonId ?? "" },
        )}
        <wt-form-actions .error=${this.#bottomMessage(feedback, errors, COVER_FIELDS)}>
          <wt-button
            class="cover-submit"
            variant=${save.variant}
            ?disabled=${save.unchanged || this.busy || marked}
            @click=${() => this.#submitCover()}
          >
            ${t("schedule.cover_submit")}
          </wt-button>
        </wt-form-actions>
      </div>
    </section>`;
  }

  /** This schedule keeps its empty NONE row as a hint, so its label also supplies the placeholder. */
  #dropdown(
    name: string,
    label: string,
    options: ComboboxOption[],
    value: string,
    onPick: (value: string) => void,
    { required = false, error = "" }: { required?: boolean; error?: string } = {},
  ) {
    return html`<wt-combobox
      name=${name}
      ?required=${required}
      .error=${error}
      label=${label}
      search="auto"
      searchPlaceholder=${t("form.combobox_search")}
      noResultsLabel=${t("form.combobox_no_results")}
      placeholder=${options[0] === NONE ? NONE.label : ""}
      .options=${options}
      .value=${value}
      @wt-change=${(e: CustomEvent<{ value: string }>) => {
        e.stopPropagation();
        if (!this.isConnected) return;
        onPick(e.detail.value);
      }}
    ></wt-combobox>`;
  }

  #declineReason(reason?: string) {
    return reason
      ? html`<span class="meta reason"
          >${hoursText(currentLocale(), "hours.quoted_reason", { reason })}</span
        >`
      : nothing;
  }

  #absencesSection() {
    const absences = this.absences;
    return html`<section class="absences">
      <h2>${t("schedule.absences_title")}</h2>
      ${
        absences === undefined
          ? this.#listLoading("absences")
          : absences.length === 0
            ? emptyReadMessage(t("schedule.absences_empty"))
            : html`<ul>
                ${absences.map(
                  (absence) =>
                    html`<li class="absence" data-absence=${absence.id}>
                      <span
                        >${t(`schedule.kind.${absence.kind}`)} ·
                        ${bookingDates(absence.startsOn, absence.endsOn, currentLocale())}</span
                      >
                      <span class="meta"
                        >${absence.status === "cancelled" ? hoursText(currentLocale(), "hours.cancelled_leave") : t(`schedule.status.${absence.status}`)}</span
                      >
                      ${
                        absence.previousEndsOn
                          ? html`<span class="reason meta"
                              >${hoursText(currentLocale(), "hours.leave_before", {
                                dates: bookingDates(
                                  absence.startsOn,
                                  absence.previousEndsOn,
                                  currentLocale(),
                                ),
                              })}</span
                            >`
                          : nothing
                      }
                      ${this.#declineReason(absence.declineReason)}
                    </li>`,
                )}
              </ul>`
      }
    </section>`;
  }

  #absenceForm() {
    const save = saveActionState(this.#absenceScope);
    const feedback = this.#absenceFeedback;
    const checks = feedback.attempted ? this.#absenceErrors() : {};
    const errors = this.#formErrors(feedback, this.absRefusals, checks);
    const marked = Object.keys(checks).length > 0;
    return html`<section class="request-absence">
      <h2>${t("schedule.absence_title")}</h2>
      <div class="form">
        ${this.#dropdown(
          "abs-kind",
          t("schedule.absence_kind"),
          ABSENCE_KINDS.map((kind) => ({ value: kind, label: t(`schedule.kind.${kind}`) })),
          this.absKind,
          (value) => {
            this.absKind = value as AbsenceKind;
            this.#absenceScope?.changed();
            feedback.dismiss("kind");
          },
          { error: errors.kind ?? "" },
        )}
        <wt-input
          @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>(".abs-submit"))}
          class="abs-from"
          name="abs-from"
          type="date"
          .badInputMessage=${t("schedule.invalid_date")}
          required
          .error=${errors.startsOn ?? ""}
          .label=${t("schedule.absence_from")}
          .value=${this.absFrom}
          @wt-change=${(e: Event) => {
            e.stopPropagation();
            if (!this.isConnected) return;
            this.absFrom = (e as CustomEvent<{ value: string }>).detail.value;
            this.#absenceScope?.changed();
            feedback.dismiss("startsOn");
          }}
        ></wt-input>
        <wt-input
          @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>(".abs-submit"))}
          class="abs-to"
          name="abs-to"
          type="date"
          .badInputMessage=${t("schedule.invalid_date")}
          required
          .error=${errors.endsOn ?? ""}
          .label=${t("schedule.absence_to")}
          .value=${this.absTo}
          @wt-change=${(e: Event) => {
            e.stopPropagation();
            if (!this.isConnected) return;
            this.absTo = (e as CustomEvent<{ value: string }>).detail.value;
            this.#absenceScope?.changed();
            feedback.dismiss("endsOn");
          }}
        ></wt-input>
        <wt-input
          @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>(".abs-submit"))}
          class="abs-note"
          name="abs-note"
          .error=${errors.note ?? ""}
          .label=${t("schedule.absence_note")}
          .value=${this.absNote}
          @wt-change=${(e: Event) => {
            e.stopPropagation();
            if (!this.isConnected) return;
            this.absNote = (e as CustomEvent<{ value: string }>).detail.value;
            this.#absenceScope?.changed();
            feedback.dismiss("note");
          }}
        ></wt-input>
        <wt-form-actions .error=${this.#bottomMessage(feedback, errors, ABSENCE_FIELDS)}>
          <wt-button
            class="abs-submit"
            variant=${save.variant}
            ?disabled=${save.unchanged || this.busy || marked}
            @click=${() => this.#submitAbsence()}
          >
            ${t("schedule.absence_submit")}
          </wt-button>
        </wt-form-actions>
      </div>
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-schedule-screen": TillScheduleScreen;
  }
}
