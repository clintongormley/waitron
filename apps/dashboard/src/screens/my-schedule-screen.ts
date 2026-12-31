import { hoursText } from "@waitron/dashboard-modules/hours-ui";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { formatDateRange, keepTimesTogether } from "@waitron/shared";
import {
  formatScheduledShift,
  shiftWorkLines,
  hasFutureSwapShifts,
} from "@waitron/dashboard-modules";
import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  submitOnEnter,
  baseStyles,
  pageTitleStyles,
  draftScopeFor,
  saveActionState,
  EMPTY_REQUIRED,
  FormFeedback,
  type DraftScope,
} from "@waitron/ui";
import { sameValue } from "../widgets/product-editor-model.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { currentLocale, t } from "../i18n/t.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import {
  absenceKindName,
  absenceStatusName,
  swapDirectionName,
  swapStatusName,
} from "../i18n/domain.js";
import type { DashboardApi } from "../api/client.js";
import type { AbsenceKind, MyAbsence, MyShift, MySwap, RosterEntry } from "../api/staff-api.js";

const ABSENCE_KINDS: readonly AbsenceKind[] = ["holiday", "sick_leave", "leave", "unpaid"];

const WINDOW_DAYS = 14;

type ScheduleRead = "roster" | "shifts" | "swaps" | "absences";
type CoverDraft = Parameters<DashboardApi["requestSwap"]>[0];
type AbsenceDraft = Parameters<DashboardApi["requestAbsence"]>[0];
type Errors = Record<string, string>;

/** Each form's fields by the names its request sends, which is how a refusal names one. */
const COVER_FIELDS: ReadonlySet<string> = new Set(["fromShiftId", "toPersonId"]);
const ABSENCE_FIELDS: ReadonlySet<string> = new Set(["kind", "startsOn", "endsOn", "note"]);

/** A half-open `[from, to)` window, computed in UTC, so a shift is placed by its UTC day. */
export function scheduleWindow(now: Date, days: number): { from: string; to: string } {
  const to = new Date(now.getTime() + days * 86_400_000);
  return { from: now.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

/**
 * A staff member's own shifts, swaps and time off. The server takes the requester from the session
 * (`apps/server/src/me-api.ts`), so these forms never send the requester's id.
 */
@customElement("dashboard-my-schedule-screen")
export class MyScheduleScreen extends LitElement {
  static override styles = [
    dashboardReadNoticeStyles,
    baseStyles,
    pageTitleStyles,
    FirstListRead.styles,
    ListRefusalActions.styles,
    emptyReadMessageStyles,
    css`
      :host {
        display: block;
      }

      .load-error {
        margin-block-end: var(--wt-space-4);
      }

      h1 {
        margin: 0 0 var(--wt-space-4);
        color: var(--wt-color-text);
      }

      h2 {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text);
      }

      section {
        margin-bottom: var(--wt-space-5);
      }

      ul {
        list-style: none;
        margin: 0;
        padding: 0;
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
        color: var(--wt-color-text);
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
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  /** One controller per read, because a controller's error callback does not say which read failed,
   * and a later live refresh can fail or succeed for one list alone. */
  readonly #roster = this.#reads("roster");
  readonly #shifts = this.#reads("shifts");
  readonly #swaps = this.#reads("swaps");
  readonly #absences = this.#reads("absences");
  readonly #pageRead = new FirstListRead(this, () => this.#pagePending());
  readonly #swapRead = new FirstListRead(this, () => this.#listPending(this.swaps));
  readonly #absenceRead = new FirstListRead(this, () => this.#listPending(this.absences));
  @property() myPersonId = "";

  @state() private shifts?: MyShift[];
  @state() private swaps?: MySwap[];
  @state() private absences?: MyAbsence[];
  @state() private roster: RosterEntry[] = [];
  @state() private failed: ReadonlyMap<ScheduleRead, unknown> = new Map();
  @state() private noticeCode?: string;
  readonly #listRefusals = new ListRefusalActions(this, ".swaps", () => {
    this.noticeCode = undefined;
  });
  @state() private busy = false;
  @state() private rosterLoaded = false;

  @state() private coverShiftId = "";
  @state() private coverColleagueId = "";
  @state() private absKind: AbsenceKind = "holiday";
  @state() private absFrom = "";
  @state() private absTo = "";
  @state() private absNote = "";
  /** A refused request's sentence, keyed by the field it names, or `_form` when it names none. */
  @state() private coverRefusals: Errors = {};
  @state() private absenceRefusals: Errors = {};
  readonly #coverFeedback = new FormFeedback(this);
  readonly #absenceFeedback = new FormFeedback(this);
  #coverScope?: DraftScope<CoverDraft>;
  #absenceScope?: DraftScope<AbsenceDraft>;
  #connection = 0;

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

  override willUpdate(): void {
    if (
      this.coverShiftId &&
      this.shifts?.some(
        (shift) => shift.id === this.coverShiftId && Date.parse(shift.startsAt) <= Date.now(),
      )
    ) {
      this.coverShiftId = "";
      this.#coverScope?.changed();
    }
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#coverScope = draftScopeFor<CoverDraft>(this, {
      id: {},
      parent: this,
      current: () => this.#coverDraft(),
      snapshot: (value) => ({ ...value }),
      equal: sameValue,
      restore: (value) => {
        this.coverShiftId = value.fromShiftId;
        this.coverColleagueId = value.toPersonId;
      },
    }).scope;
    this.#absenceScope = draftScopeFor<AbsenceDraft>(this, {
      id: {},
      parent: this,
      current: () => this.#absenceDraft(),
      snapshot: (value) => ({ ...value }),
      equal: sameValue,
      restore: (value) => {
        this.absKind = value.kind;
        this.absFrom = value.startsOn;
        this.absTo = value.endsOn;
        this.absNote = value.note ?? "";
      },
    }).scope;
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.#connection++;
    this.#coverScope?.dispose();
    this.#absenceScope?.dispose();
    this.#coverScope = undefined;
    this.#absenceScope = undefined;
    this.coverShiftId = "";
    this.coverColleagueId = "";
    this.absKind = "holiday";
    this.absFrom = "";
    this.absTo = "";
    this.absNote = "";
    this.coverRefusals = {};
    this.absenceRefusals = {};
    this.#coverFeedback.reset();
    this.#absenceFeedback.reset();
    this.busy = false;
    super.disconnectedCallback();
  }

  #reads(read: ScheduleRead): DashboardQueries {
    return new DashboardQueries(
      this,
      () => this.api,
      (error) => {
        this.failed = new Map(this.failed).set(read, error);
      },
    );
  }

  #loaded(read: ScheduleRead): void {
    if (!this.failed.has(read)) return;
    const failed = new Map(this.failed);
    failed.delete(read);
    this.failed = failed;
  }

  #retry(): Promise<void> {
    this.failed = new Map();
    return this.#load();
  }

  #window(): { from: string; to: string } {
    return scheduleWindow(new Date(), WINDOW_DAYS);
  }

  /** Actions reload the lists alone: a swap or absence cannot change the roster. */
  async #load(): Promise<void> {
    try {
      await Promise.all([
        this.#roster.watch("getStaffRoster", [], (value) => {
          this.#loaded("roster");
          this.roster = value;
          this.rosterLoaded = true;
          if (
            this.coverColleagueId !== "" &&
            !this.#colleagues().some((person) => person.personId === this.coverColleagueId)
          ) {
            this.coverColleagueId = "";
            this.#coverScope?.changed();
          }
        }),
        this.#loadLists(),
      ]);
    } catch {
      // The failed read's own controller has already recorded it in `failed`.
    }
  }

  #colleagues(): RosterEntry[] {
    return this.roster.filter((person) => person.personId !== this.myPersonId);
  }

  async #loadLists(): Promise<void> {
    const { from, to } = this.#window();
    await Promise.all([
      this.#shifts.watch("listMyShifts", [from, to], (value) => {
        this.#loaded("shifts");
        this.shifts = value;
        if (this.coverShiftId !== "" && !value.some((shift) => shift.id === this.coverShiftId)) {
          this.coverShiftId = "";
          this.#coverScope?.changed();
        }
      }),
      this.#swaps.watch("listMySwaps", [], (value) => {
        this.#loaded("swaps");
        this.swaps = value;
      }),
      this.#absences.watch("listMyAbsences", [], (value) => {
        this.#loaded("absences");
        this.absences = value;
      }),
    ]);
  }

  /** A failed refresh after the write is a load failure, which the list's own controller has
   * already recorded in `failed`, so only the write's own failure reaches `refused`. */
  async #act(
    write: () => Promise<void>,
    refused: (error: unknown) => void | Promise<void>,
  ): Promise<void> {
    if (this.busy) return;
    const connection = this.#connection;
    this.busy = true;
    this.noticeCode = undefined;
    try {
      try {
        await write();
      } catch (error) {
        if (this.isConnected && connection === this.#connection) await refused(error);
        return;
      }
      if (!this.isConnected || connection !== this.#connection) return;
      await this.#loadLists().catch(() => {});
    } finally {
      if (connection === this.#connection) this.busy = false;
    }
  }

  #accept(swapId: string): void {
    void this.#act(
      () => this.api.acceptSwap(swapId),
      async (error) => {
        const code = codeOf(error);
        this.noticeCode = code;
        if (code.startsWith("swap.")) {
          await this.#loadLists().catch(() => {});
        }
      },
    );
  }

  #refusal(error: unknown): Errors {
    return { [fieldOf(error)]: codeMessage(codeOf(error)) };
  }

  #coverChecks(): Errors {
    const errors: Errors = {};
    if (this.coverShiftId === "") errors.fromShiftId = EMPTY_REQUIRED;
    if (this.coverColleagueId === "") errors.toPersonId = EMPTY_REQUIRED;
    return errors;
  }

  #absenceChecks(): Errors {
    const errors: Errors = {};
    if (this.absFrom === "") errors.startsOn = EMPTY_REQUIRED;
    if (this.absTo === "") errors.endsOn = EMPTY_REQUIRED;
    else if (this.absFrom !== "" && this.absTo < this.absFrom)
      errors.endsOn = t("myschedule.absence_to_before_from");
    return errors;
  }

  #formErrors(feedback: FormFeedback, refusals: Errors, checks: Errors): Errors {
    return { ...feedback.remaining(refusals), ...(feedback.attempted ? checks : {}) };
  }

  #focusFirstInvalid(feedback: FormFeedback, section: string): void {
    const form = this.shadowRoot?.querySelector(`.${section} .form`);
    if (form) void feedback.focus(form).then(() => form.scrollIntoView({ block: "nearest" }));
  }

  #submitCover(): void {
    if (!this.isConnected || this.busy) return;
    if (saveActionState(this.#coverScope).unchanged) return;
    this.#coverFeedback.press();
    this.coverRefusals = {};
    if (Object.keys(this.#coverChecks()).length > 0) {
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
        if (sameValue(this.#coverDraft(), submitted)) {
          this.coverShiftId = "";
          this.coverColleagueId = "";
          this.#coverScope?.commit(this.#coverDraft());
        } else this.#coverScope?.commit(submitted);
      },
      (error) => {
        this.coverRefusals = this.#refusal(error);
        this.#coverFeedback.newRefusal();
      },
    );
  }

  #submitAbsence(): void {
    if (!this.isConnected || this.busy) return;
    if (saveActionState(this.#absenceScope).unchanged) return;
    this.#absenceFeedback.press();
    this.absenceRefusals = {};
    if (Object.keys(this.#absenceChecks()).length > 0) {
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
        if (sameValue(this.#absenceDraft(), submitted)) {
          this.absFrom = "";
          this.absTo = "";
          this.absNote = "";
          this.#absenceScope?.commit(this.#absenceDraft());
        } else this.#absenceScope?.commit(submitted);
      },
      (error) => {
        this.absenceRefusals = this.#refusal(error);
        this.#absenceFeedback.newRefusal();
      },
    );
  }

  #shiftLabel(shift: MyShift): string {
    const { date, timeRange } = formatScheduledShift(shift, currentLocale());
    const time = `${date} ${timeRange}`;
    return shift.description ? `${time} · ${shift.description}` : time;
  }

  #swapShift(shift: MySwap["fromShift"]) {
    if (!shift) return t("myschedule.shift_time_unavailable");
    const { date, timeRange } = formatScheduledShift(shift, currentLocale());
    return html`<span class="shift-part">${date}</span>
      <span class="shift-part">${timeRange}</span>`;
  }

  override render(): TemplateResult {
    return html`
      <h1>${t("myschedule.title")}</h1>
      ${this.#body()}
    `;
  }

  #pagePending(): boolean {
    return (!this.rosterLoaded || this.shifts === undefined) && this.failed.size === 0;
  }

  #listPending(rows: readonly unknown[] | undefined): boolean {
    return (
      this.rosterLoaded && this.shifts !== undefined && rows === undefined && this.failed.size === 0
    );
  }

  #body(): TemplateResult {
    if (this.#pagePending()) return this.#pageRead.render();
    return html`
      ${
        this.failed.size > 0
          ? html`<div class="load-error" data-test="load-failed">
              ${dashboardReadNotice(this.failed.values().next().value, () => this.#retry(), t("myschedule.load_failed"))}
            </div>`
          : nothing
      }
      ${this.rosterLoaded ? html`${this.#shiftsSection()} ${this.#swapsSection()} ${this.#coverSection()} ${this.#absencesSection()}` : nothing}
      ${this.#absenceForm()}
    `;
  }

  #shiftsSection(): TemplateResult {
    const shifts = this.shifts;
    return html`<section class="shifts" aria-labelledby="shifts-h">
      <h2 id="shifts-h">${t("myschedule.shifts_title")}</h2>
      ${
        shifts === undefined
          ? nothing
          : shifts.length === 0
            ? html`<wt-card data-test="shifts-empty"
                >${emptyReadMessage(t("myschedule.shifts_empty"))}</wt-card
              >`
            : html`<ul>
                ${shifts.map(
                  (shift) =>
                    html`<li data-test=${`shift-${shift.id}`}>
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

  #swapsSection(): TemplateResult {
    const swaps = this.swaps;
    return html`<section class="swaps" aria-labelledby="swaps-h">
      <h2 id="swaps-h">${t("myschedule.swaps_title")}</h2>
      ${this.#listRefusals.render(this.noticeCode ? codeMessage(this.noticeCode) : null, t("action.close"))}
      ${
        swaps === undefined
          ? this.failed.size > 0
            ? nothing
            : this.#swapRead.render("swaps-loading")
          : swaps.length === 0
            ? html`<wt-card data-test="swaps-empty"
                >${emptyReadMessage(t("myschedule.swaps_empty"))}</wt-card
              >`
            : html`<ul>
                ${swaps.map((swap) => this.#swapRow(swap))}
              </ul>`
      }
    </section>`;
  }

  #swapRow(swap: MySwap): TemplateResult {
    const acceptable =
      swap.direction === "offered_to_me" &&
      swap.status === "requested" &&
      !swap.paused &&
      hasFutureSwapShifts(swap);
    return html`<li data-test=${`swap-${swap.id}`}>
      <div>
        ${swap.otherPersonName} ·
        <span class="meta"
          >${swapDirectionName(swap.direction)} · ${swapStatusName(swap.status)}</span
        >
        ${
          swap.fromShift || !swap.paused
            ? html`<div class="meta">${this.#swapShift(swap.fromShift)}</div>`
            : nothing
        }
        ${
          swap.toShiftId !== null && (swap.toShift || !swap.paused)
            ? html`<div class="meta">
                ${t("approvals.return_shift")}: ${this.#swapShift(swap.toShift)}
              </div>`
            : nothing
        }
        ${swap.paused ? html`<div class="meta">${codeMessage("swap.shift_unavailable")}</div>` : nothing}
        ${this.#declineReason(swap.declineReason)}
      </div>
      ${
        acceptable
          ? html`<wt-button
              variant="primary"
              data-test=${`accept-${swap.id}`}
              ?disabled=${this.busy}
              @click=${() => this.#accept(swap.id)}
              >${t("myschedule.accept")}</wt-button
            >`
          : nothing
      }
    </li>`;
  }

  #coverSection(): TemplateResult {
    const now = Date.now();
    const shifts = (this.shifts ?? []).filter((shift) => Date.parse(shift.startsAt) > now);
    const colleagues = this.#colleagues();
    const submit = saveActionState(this.#coverScope);
    const checks = this.#coverChecks();
    const feedback = this.#coverFeedback;
    const errors = this.#formErrors(feedback, this.coverRefusals, checks);
    const marked = new Set(Object.keys(errors).filter((key) => COVER_FIELDS.has(key)));
    return html`<section class="cover" aria-labelledby="cover-h">
      <h2 id="cover-h">${t("myschedule.cover_title")}</h2>
      <div class="form">
        <wt-combobox
          ?preserve-order=${true /* Preserve shift chronology. */}
          name="cover-shift"
          data-test="cover-shift"
          required
          .error=${errors.fromShiftId ?? ""}
          label=${t("myschedule.cover_shift")}
          search="auto"
          placeholder="—"
          searchPlaceholder=${t("categories.combobox_search")}
          noResultsLabel=${t("categories.combobox_no_results")}
          .options=${[
            { value: "", label: "—" },
            ...shifts.map((shift) => ({ value: shift.id, label: this.#shiftLabel(shift) })),
          ]}
          .value=${this.coverShiftId}
          @wt-change=${(e: CustomEvent<{ value: string }>) => {
            this.coverShiftId = e.detail.value;
            this.#coverScope?.changed();
            feedback.dismiss("fromShiftId");
          }}
        ></wt-combobox>
        <wt-combobox
          name="cover-colleague"
          data-test="cover-colleague"
          required
          .error=${errors.toPersonId ?? ""}
          label=${t("myschedule.cover_colleague")}
          search="auto"
          placeholder="—"
          searchPlaceholder=${t("categories.combobox_search")}
          noResultsLabel=${t("categories.combobox_no_results")}
          .options=${[
            { value: "", label: "—" },
            ...colleagues.map((person) => ({ value: person.personId, label: person.displayName })),
          ]}
          .value=${this.coverColleagueId}
          @wt-change=${(e: CustomEvent<{ value: string }>) => {
            this.coverColleagueId = e.detail.value;
            this.#coverScope?.changed();
            feedback.dismiss("toPersonId");
          }}
        ></wt-combobox>
        <wt-form-actions .error=${feedback.message(errors, marked)}>
          <wt-button
            variant=${submit.variant}
            data-test="cover-submit"
            ?disabled=${
              submit.unchanged ||
              this.busy ||
              (feedback.attempted && Object.keys(checks).length > 0)
            }
            @click=${() => this.#submitCover()}
            >${t("myschedule.cover_submit")}</wt-button
          >
        </wt-form-actions>
      </div>
    </section>`;
  }

  #declineReason(reason?: string) {
    return reason
      ? html`<span class="meta reason"
          >${hoursText(currentLocale(), "hours.quoted_reason", { reason })}</span
        >`
      : nothing;
  }

  #absencesSection(): TemplateResult {
    const absences = this.absences;
    return html`<section class="absences" aria-labelledby="absences-h">
      <h2 id="absences-h">${t("myschedule.absences_title")}</h2>
      ${
        absences === undefined
          ? this.failed.size > 0
            ? nothing
            : this.#absenceRead.render("absences-loading", this.swaps !== undefined)
          : absences.length === 0
            ? html`<wt-card data-test="absences-empty"
                >${emptyReadMessage(t("myschedule.absences_empty"))}</wt-card
              >`
            : html`<ul>
                ${absences.map(
                  (absence) =>
                    html`<li data-test=${`absence-${absence.id}`}>
                      <span
                        >${absenceKindName(absence.kind)} ·
                        ${formatDateRange(absence.startsOn, absence.endsOn, currentLocale())}</span
                      >
                      <span class="meta"
                        >${absence.status === "cancelled" ? hoursText(currentLocale(), "hours.cancelled_leave") : absenceStatusName(absence.status)}</span
                      >
                      ${
                        absence.previousEndsOn
                          ? html`<span class="reason meta"
                              >${hoursText(currentLocale(), "hours.leave_before", {
                                dates: formatDateRange(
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

  #absenceForm(): TemplateResult {
    const submit = saveActionState(this.#absenceScope);
    const checks = this.#absenceChecks();
    const feedback = this.#absenceFeedback;
    const errors = this.#formErrors(feedback, this.absenceRefusals, checks);
    const marked = new Set(Object.keys(errors).filter((key) => ABSENCE_FIELDS.has(key)));
    return html`<section class="request-absence" aria-labelledby="request-absence-h">
      <h2 id="request-absence-h">${t("myschedule.absence_title")}</h2>
      <div class="form">
        <wt-combobox
          name="abs-kind"
          data-test="abs-kind"
          label=${t("myschedule.absence_kind")}
          .error=${errors.kind ?? ""}
          search="auto"
          .options=${ABSENCE_KINDS.map((kind) => ({ value: kind, label: absenceKindName(kind) }))}
          .value=${this.absKind}
          @wt-change=${(e: CustomEvent<{ value: string }>) => {
            this.absKind = e.detail.value as AbsenceKind;
            this.#absenceScope?.changed();
            feedback.dismiss("kind");
          }}
        ></wt-combobox>
        <wt-input
          @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>("[data-test=abs-submit]"))}
          name="abs-from"
          data-test="abs-from"
          type="date"
          .badInputMessage=${t("attendance_export.invalid_date")}
          required
          .error=${errors.startsOn ?? ""}
          .label=${t("myschedule.absence_from")}
          .value=${this.absFrom}
          @wt-change=${(e: Event) => {
            e.stopPropagation();
            this.absFrom = (e as CustomEvent<{ value: string }>).detail.value;
            this.#absenceScope?.changed();
            feedback.dismiss("startsOn");
          }}
        ></wt-input>
        <wt-input
          @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>("[data-test=abs-submit]"))}
          name="abs-to"
          data-test="abs-to"
          type="date"
          .badInputMessage=${t("attendance_export.invalid_date")}
          required
          .error=${errors.endsOn ?? ""}
          .label=${t("myschedule.absence_to")}
          .value=${this.absTo}
          @wt-change=${(e: Event) => {
            e.stopPropagation();
            this.absTo = (e as CustomEvent<{ value: string }>).detail.value;
            this.#absenceScope?.changed();
            feedback.dismiss("endsOn");
          }}
        ></wt-input>
        <wt-input
          @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>("[data-test=abs-submit]"))}
          name="abs-note"
          data-test="abs-note"
          .label=${t("myschedule.absence_note")}
          .error=${errors.note ?? ""}
          .value=${this.absNote}
          @wt-change=${(e: Event) => {
            e.stopPropagation();
            this.absNote = (e as CustomEvent<{ value: string }>).detail.value;
            this.#absenceScope?.changed();
            feedback.dismiss("note");
          }}
        ></wt-input>
        <wt-form-actions .error=${feedback.message(errors, marked)}>
          <wt-button
            variant=${submit.variant}
            data-test="abs-submit"
            ?disabled=${
              submit.unchanged ||
              this.busy ||
              (feedback.attempted && Object.keys(checks).length > 0)
            }
            @click=${() => this.#submitAbsence()}
            >${t("myschedule.absence_submit")}</wt-button
          >
        </wt-form-actions>
      </div>
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-my-schedule-screen": MyScheduleScreen;
  }
}
