import {
  firstReadNotice,
  firstReadNoticeStyles,
  holdRetryFocus,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  formMessage,
  MediaQueryController,
  formMessageStyles,
  saveActionState,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import { formatBusinessDate, formatDuration } from "@waitron/shared";
import {
  attendanceEditDateInRange,
  keepsRequestedArrival,
  dayEditorRows,
  previewDayMinutes,
} from "../attendance-day-edit.js";
import type { AttendanceChange, AttendanceDayView } from "../attendance-contract.js";
import { correctionDialogStyles } from "./correction-dialog-styles.js";
import { hoursText, type hoursViewEnglish } from "./strings.js";
import {
  type ClockKind,
  dayOffsetSuffix,
  managerDayEdits,
  managerDayField,
  managerDayView,
  dayWithOpenShiftTimes,
  recordedDate,
  type ManagerDay,
} from "./hours-day-editor.js";
import {
  fixMyHoursFields,
  fixMyHoursStyles,
  type FixFieldsContext,
  offsetField,
  WIDE_SCREEN,
} from "./fix-my-hours-fields.js";
import {
  shiftIndices,
  canSendFix,
  changedTimes,
  clockInDateByDayStart,
  clockOutsPastNextShift,
  countedRows,
  emptyRow,
  fixMyHoursRows,
  isSkipped,
  openedRows,
  withShiftDates,
  type AskedRotaShift,
  type TillUse,
} from "./fix-my-hours-rows.js";
import { rotaShiftFilled, rotaShiftRows, windowRotaButtons } from "./fix-from-rota-shift.js";
import { rotaPillStyles, rotaPills, rotaPressed, type RotaButton } from "./fix-my-hours-rota.js";
import { nextDate } from "../record-dates.js";
import type { TillUseChoice } from "./fix-from-till-use.js";
import {
  showHiddenRefusal,
  tillUseFields,
  tillUseFilled,
  tillUseRows,
  tillUseShownRows,
  TillUseHeight,
  tillUseStyles,
  tillUseTop,
} from "./fix-from-till-use-window.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { selectOffset, offsetChoices, timeDraft, validDate, validTime, wallTime } from "./time.js";
import "@waitron/ui/src/components/wt-dialog.js";

export type { ManagerDay } from "./hours-day-editor.js";
export {
  fixMyHoursDayToRead,
  type AskedRotaShift,
  fixMyHoursOpening,
  type FixMyHoursOpening,
  type TillUse,
} from "./fix-my-hours-rows.js";

import {
  type TimeDraft,
  type Draft,
  managerRows,
  equalDrafts,
  draftChanges,
  rowErrors,
  invalidTips,
  tipEdits,
  departmentFields,
  workerDepartments,
  withManagerRows,
} from "./correction-draft.js";

@customElement("workforce-attendance-correction-dialog")
export class AttendanceCorrectionDialog extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    correctionDialogStyles,
    firstReadNoticeStyles,
    fixMyHoursStyles,
    rotaPillStyles,
    tillUseStyles,
  ];
  @property({ type: Boolean }) open = false;
  @property() locale = "en-GB";
  @property({ type: Boolean, reflect: true }) dashboard = false;
  @property({ attribute: false }) initialChanges: AttendanceChange[] = [];
  @property({ attribute: false }) managerDay?: ManagerDay;
  @property({ attribute: false }) backLabel?: string;
  @property({ attribute: false }) workerDay?: AttendanceDayView;
  /** The times the question this window answers asks for; their empty fields must be filled. */
  @property({ attribute: false }) missingKinds: ClockKind[] = [];
  /** The till use a question asks about: the window offers the choices that fit it first. */
  @property({ attribute: false }) tillUse?: TillUse;
  /** The rota shift a question asks about: the window adds its empty times and offers its pill. */
  @property({ attribute: false }) rotaShift?: AskedRotaShift;
  @property() timeZone = "UTC";
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) blocked = false;
  @property({ attribute: false }) recovery: "uncertain" | "retry" | null = null;
  @property({ attribute: false }) retryRead?: () => Promise<void>;
  @property({ attribute: false }) receiptReadError?: { message: string; unreachable: boolean };
  @property() reasonRefusal = "";
  @property({ type: Boolean }) reasonOnly = false;
  @property() error = "";
  @state() private draft: Draft = { rows: [], reason: "" };
  @state() private tillUseStep?: TillUseChoice;
  readonly #feedback = new FormFeedback(this);
  readonly #wide = new MediaQueryController(this, WIDE_SCREEN);
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  #baseline?: Draft;
  #opened = false;
  #addedBreaks = 0;
  #zone = "UTC";
  #fixView?: { source: AttendanceDayView; view: AttendanceDayView };
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    (!this.#leave ||
      (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded");

  constructor() {
    super();
    new TillUseHeight(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues): void {
    if (!this.isConnected) return;
    if (changed.has("reasonRefusal")) this.#feedback.newRefusal("reason");
    if (!this.open) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;
      this.#opened = false;
      this.#baseline = undefined;
      this.draft = { rows: [], reason: "" };
      this.tillUseStep = undefined;
      return;
    }
    if (!this.#opened) {
      const day = this.#fixDay();
      this.#opened = true;
      this.#zone = this.timeZone;
      this.draft = {
        tips: structuredClone(this.managerDay?.view.tipShifts),
        rows: this.managerDay
          ? managerRows(this.managerDay)
          : this.reasonOnly
            ? []
            : day
              ? this.tillUse
                ? tillUseRows(day, this.tillUse)
                : this.rotaShift
                  ? rotaShiftRows(day, this.rotaShift, this.missingKinds)
                  : fixMyHoursRows(day, this.missingKinds)
              : this.initialChanges.map((change) => timeDraft(change)),
        reason:
          this.managerDay?.item?.status === "waiting-worker" ? this.managerDay.item.reason : "",
      };
      this.#baseline = structuredClone(this.draft);
      this.#feedback.reset();
    }
    if (!this.#scope) {
      const { coordinator, scope } = draftScopeFor<Draft>(this, {
        id: this,
        current: () => this.draft,
        snapshot: (value) => structuredClone(value),
        equal: equalDrafts,
        restore: (value) => {
          this.draft = structuredClone(value);
        },
      });
      this.#scope = scope;
      this.#leave = coordinator;
      scope.commit(this.#baseline!);
    }
  }

  override updated(changed: PropertyValues): void {
    if (this.open && !this.dashboard && changed.has("reasonRefusal") && this.reasonRefusal)
      void this.#feedback.focus(this.renderRoot);
    if (!changed.has("open") || !this.open) return;
    if (this.tillUse && this.#fixDay()) void this.#focusFirstChoice();
    if (!this.managerDay?.item) return;
    void this.renderRoot.querySelector("wt-dialog")?.updateComplete.then(() => {
      if (this.open)
        this.renderRoot
          .querySelector("[data-requested-time]")
          ?.scrollIntoView({ block: "nearest" });
    });
  }

  #departments() {
    return workerDepartments(
      this.#fixDay()?.tipChoices,
      this.draft.rows,
      this.#zone,
      !!(this.rotaShift || this.workerDay?.rotaShifts?.length),
    );
  }
  #fixDay(): AttendanceDayView | undefined {
    const source = this.reasonOnly ? undefined : this.workerDay;
    if (!source) return undefined;
    if (this.#fixView?.source !== source)
      this.#fixView = { source, view: dayWithOpenShiftTimes(source) };
    return this.#fixView.view;
  }
  /** Opens a choice's time step, or the choices again, with the day's times as recorded. */
  async #tillUseGo(choice?: TillUseChoice): Promise<void> {
    const day = this.#fixDay();
    if (!day || !this.tillUse || this.busy || this.blocked) return;
    this.tillUseStep = choice;
    this.draft = { rows: tillUseRows(day, this.tillUse, choice), reason: "" };
    this.#baseline = structuredClone(this.draft);
    this.#scope?.commit(this.#baseline);
    this.#feedback.reset();
    if (choice)
      await this.#focus(`[name="attendanceTime${tillUseShownRows(this.draft.rows, choice)[0]}"]`);
    else await this.#focusFirstChoice();
  }
  /** A choice row draws its button in its own shadow root, so the dialog's opening focus passes
   * over it. */
  async #focusFirstChoice(): Promise<void> {
    await this.updateComplete;
    await this.renderRoot.querySelector("wt-dialog")?.updateComplete;
    const row =
      this.renderRoot.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(".till-use-choice");
    await row?.updateComplete;
    if (this.open) row?.shadowRoot?.querySelector("button")?.focus();
  }
  #managerErrors(
    view: AttendanceDayView,
    changes: AttendanceChange[] | null,
    errors: { date: string; time: string }[],
    shiftOrder: "attendance.time_order" | "hours.shift_time_order",
  ): void {
    const { date } = view;
    const tomorrow = nextDate(date);
    const { rows } = this.draft;
    const counted = countedRows(rows);
    rows.forEach((row, index) => {
      if (!counted.includes(row)) return;
      const newClockIn = row.kind === "in" && "missingKind" in row.target;
      const rotaDay = this.workerDay ? this.rotaShift?.businessDay : undefined;
      if (
        errors[index]!.date ||
        attendanceEditDateInRange(row.date, date, tomorrow, newClockIn, rotaDay) ||
        keepsRequestedArrival(changes?.[counted.indexOf(row)], this.managerDay?.item?.changes)
      )
        return;
      // Fix my hours has no date field, so it says what failed rather than which date to enter.
      if (newClockIn) {
        errors[index]!.date = this.#t(
          this.managerDay ? "hours.new_shift_date" : "hours.new_shift_after_midnight",
        );
      } else if (row.date !== recordedDate(view, row.target)) {
        errors[index]!.date = this.#t(
          this.managerDay ? "hours.time_date_range" : "hours.time_past_next_day",
        );
      }
    });
    if (!changes) return;
    const remaining = [...changes];
    const resolved = rows.map((row) => (counted.includes(row) ? remaining.shift() : undefined));
    const instants = resolved.map((change) => (change ? Date.parse(change.at) : NaN));
    const sent = this.managerDay
      ? managerDayEdits(this.managerDay, changes)
      : changedTimes(rows, changes);
    const isSent = (index: number) => sent.includes(resolved[index]!);
    /** The server can put two times at the same instant in the wrong order, and then refuses the
     * request or its approval, when only one is changed or an added one comes first. */
    const touches = (first: number, second: number) =>
      instants[first] === instants[second] &&
      (isSent(first) !== isSent(second) ||
        ("missingKind" in resolved[first]!.target && "entryId" in resolved[second]!.target));
    const asRecorded = ({ original, date, time, offset }: TimeDraft) =>
      wallTime(original).slice(0, 16) === `${date}T${time}` &&
      offset === String(original.offsetMinutes);
    /** Of two times in the wrong order, the one the person moved; the later one when both or
     * neither moved. */
    const moved = (later: number, earlier: number) =>
      asRecorded(rows[later]!) && !asRecorded(rows[earlier]!) ? earlier : later;
    const typed = (index: number) => !isSkipped(rows[index]!) && !asRecorded(rows[index]!);
    const spans: { start: number; end: number; inIndex: number; outIndex: number }[] = [];
    for (const indices of shiftIndices(this.draft.rows).values()) {
      const inIndex = indices.find((index) => rows[index]!.kind === "in");
      const outIndex = indices.find((index) => rows[index]!.kind === "out");
      if (inIndex === undefined || outIndex === undefined) continue;
      const start = instants[inIndex]!;
      const end = isSkipped(rows[outIndex]!) ? Infinity : instants[outIndex]!;
      if (end <= start) {
        errors[moved(outIndex, inIndex)]!.time = this.#t(shiftOrder);
        continue;
      }
      spans.push({ start, end, inIndex, outIndex });
      const breaks: { start: number; end?: number; from: number; until: number }[] = [];
      for (const index of indices) {
        const { kind, added, optional } = rows[index]!;
        if ((kind !== "break_start" && kind !== "break_end") || !counted.includes(rows[index]!))
          continue;
        const at = instants[index]!;
        const touchesShiftEnd =
          added || optional
            ? at === start || at === end
            : touches(inIndex, index) || touches(index, outIndex);
        if (at < start || at > end || touchesShiftEnd)
          errors[index]!.time = this.#t("hours.break_outside_shift");
        else if (
          kind === "break_end" &&
          rows[index - 1]?.kind === "break_start" &&
          at <= instants[index - 1]!
        )
          errors[index]!.time = this.#t("hours.break_time_order");
        const next = rows[index + 1];
        if (kind === "break_start")
          breaks.push(
            next?.kind === "break_end" && !isSkipped(next)
              ? { start: index, end: index + 1, from: at, until: instants[index + 1]! }
              : { start: index, from: at, until: end },
          );
      }
      let latest: (typeof breaks)[number] | undefined;
      for (const next of breaks.sort((a, b) => a.from - b.from)) {
        if (latest && next.from <= latest.until) {
          const index = [next.start, latest.end, latest.start].find(
            (candidate) => candidate !== undefined && !asRecorded(rows[candidate]!),
          );
          errors[index ?? next.start]!.time ||= this.#t("hours.break_overlap");
        }
        latest = next;
      }
    }
    let latest: (typeof spans)[number] | undefined;
    for (const next of spans.sort((a, b) => a.start - b.start)) {
      if (latest && (next.start < latest.end || touches(latest.outIndex, next.inIndex))) {
        const atFault = [next.inIndex, latest.outIndex, latest.inIndex].find(typed);
        const index = (this.managerDay ? undefined : atFault) ?? next.inIndex;
        errors[index]!.time = this.#t(
          index === latest.outIndex ? "hours.before_next_shift" : "hours.shift_overlap",
        );
      }
      if (!latest || next.end > latest.end) latest = next;
    }
  }
  #errors() {
    const rows = this.draft.rows.map((row) => rowErrors(row, this.#zone, this.locale));
    const changes = draftChanges(this.draft.rows, this.#zone);
    const fixDay = this.#fixDay();
    if (this.managerDay)
      this.#managerErrors(managerDayView(this.managerDay), changes, rows, "attendance.time_order");
    else if (fixDay) {
      this.#managerErrors(fixDay, changes, rows, "hours.shift_time_order");
      // The window has no date field, so a date's error shows on its time.
      for (const row of rows) [row.time, row.date] = [row.time || row.date, ""];
      if (this.tillUseStep) showHiddenRefusal(this.draft.rows, rows, this.tillUseStep);
      if (changes)
        for (const index of clockOutsPastNextShift(fixDay, this.draft.rows, changes))
          rows[index]!.time ||= this.#t("hours.before_next_shift");
    } else if (changes?.length === 2 && Date.parse(changes[1]!.at) <= Date.parse(changes[0]!.at)) {
      rows[1]!.time = this.#t("attendance.time_order");
    }
    const reason = this.draft.reason.trim();
    const edits = tipEdits(this.draft, this.#baseline, this.#zone);
    const onlyTips = !!(
      edits.length &&
      this.managerDay &&
      changes &&
      (!managerDayEdits(this.managerDay, changes).length ||
        (this.managerDay.item?.status === "waiting-worker" &&
          edits.every(({ entryId, changes }) => {
            const recorded = this.managerDay?.view.tipShifts?.find(
              (shift) => shift.entryId === entryId,
            );
            return (
              recorded &&
              changes.slice(1).every(({ at }) => at > recorded.start && at < recorded.end)
            );
          }) &&
          this.#baseline &&
          equalDrafts(this.draft, { ...this.draft, rows: this.#baseline.rows })))
    );
    return {
      rows,
      edits,
      onlyTips,
      reason: onlyTips
        ? ""
        : reason === ""
          ? EMPTY_REQUIRED
          : reason.length > 500
            ? this.#t("attendance.reason_long")
            : "",
    };
  }
  #invalid(errors = this.#errors()): boolean {
    return (
      errors.reason !== "" ||
      (!!this.managerDay && invalidTips(this.draft, this.#baseline, this.managerDay.view)) ||
      (this.#departments() !== undefined && this.draft.tipDepartment === undefined) ||
      errors.rows.some((row) => row.date || row.time || row.offset) ||
      (!this.reasonOnly &&
        (this.draft.rows.length === 0 || draftChanges(this.draft.rows, this.#zone) === null))
    );
  }
  #edit(
    event: CustomEvent<{ value: string }>,
    index: number | null,
    key: "date" | "time" | "offset" | "reason",
  ): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || this.busy || this.blocked) return;
    if (index === null) this.#feedback.dismiss("reason");
    if (index === null) this.draft = { ...this.draft, reason: event.detail.value };
    else {
      let rows = this.draft.rows.map((row) => ({ ...row }));
      const row = rows[index]!;
      if (key === "reason") return;
      row[key] = event.detail.value;
      if (key !== "offset") {
        if (this.managerDay) {
          if (row.kind !== "in") row.inferDate = key === "time" && row.inferDate !== false;
          const start = rows.find(
            (candidate) => candidate.shift === row.shift && candidate.kind === "in",
          );
          if (start && validDate(start.date) && validTime(start.time)) {
            for (const [candidateIndex, candidate] of rows.entries()) {
              if (
                (row !== start && candidate !== row) ||
                candidate.shift !== row.shift ||
                !candidate.inferDate ||
                !validTime(candidate.time)
              )
                continue;
              candidate.date = candidate.time < start.time ? nextDate(start.date) : start.date;
              if (candidate !== row)
                selectOffset(this.#zone, candidate, this.draft.rows[candidateIndex]);
            }
          }
        }
        const fixDay = this.#fixDay();
        if (fixDay) {
          const asked = this.tillUse ?? this.rotaShift;
          const newClockInDate = asked && clockInDateByDayStart(fixDay.date, asked);
          rows = withShiftDates(rows, fixDay.date, newClockInDate);
          rows.forEach((candidate, i) => {
            const before = this.draft.rows[i]!;
            if (candidate.date !== before.date || candidate.time !== before.time)
              selectOffset(this.#zone, candidate, before);
          });
        } else selectOffset(this.#zone, row, this.managerDay ? this.draft.rows[index] : undefined);
      }
      const before = this.#departments();
      this.draft = withManagerRows(this.draft, rows, this.managerDay?.view, this.#baseline);
      if (before !== this.#departments()) delete this.draft.tipDepartment;
    }
    this.#scope?.changed();
  }

  #rota(button: RotaButton): void {
    const opened = rotaPressed(this.draft.rows, button) ? this.#baseline?.rows : undefined;
    for (const [index, rota] of [
      [button.in, button.starts],
      [button.out, button.ends],
    ] as const) {
      if (index === undefined) continue;
      const { time, offset } = opened?.[index] ?? rota;
      const row = this.draft.rows.indexOf(openedRows(this.draft.rows)[index]!);
      const fill = (key: "time" | "offset", value: string) =>
        this.#edit(new CustomEvent("wt-change", { detail: { value } }), row, key);
      fill("time", time);
      if (
        offsetChoices(this.draft.rows[row]!, this.#zone).some(
          (choice) => String(choice.offset) === offset,
        )
      )
        fill("offset", offset);
    }
  }

  async #save(event: Event): Promise<void> {
    event.stopPropagation();
    if (
      !this.isConnected ||
      !this.open ||
      this.busy ||
      this.blocked ||
      saveActionState(this.#scope).unchanged
    )
      return;
    this.#feedback.press();
    if (this.#invalid()) {
      await this.#feedback.focus(this.renderRoot);
      return;
    }
    const all = draftChanges(this.draft.rows, this.#zone)!;
    const fixDay = this.#fixDay();
    const changes = this.managerDay
      ? managerDayEdits(this.managerDay, all)
      : fixDay
        ? changedTimes(this.draft.rows, all)
        : all;
    const { edits, onlyTips } = this.#errors();
    const item = this.managerDay?.item;
    if (!onlyTips && item?.status === "waiting-worker" && item.proposedTips) {
      const starts = this.#baseline!.rows.filter(
        (r) => r.kind === "in" && "missingKind" in r.target,
      );
      starts.forEach((start, i) => {
        const row = this.draft.rows.find((r) => r.shift === start.shift && r.kind === "in");
        const at = row && draftChanges([row], this.#zone)?.[0]?.at;
        const prior = item.proposedTips?.[i];
        if (
          at &&
          at !== start.original.at &&
          prior?.length &&
          !edits.some((e) => e.entryId === Date.parse(at))
        )
          edits.push({ entryId: Date.parse(at), changes: prior });
      });
    }
    if ((this.managerDay || fixDay) && !changes.length && !onlyTips) return;
    const reason = this.draft.reason.trim();
    this.dispatchEvent(
      new CustomEvent("correction-save", {
        detail: fixDay
          ? {
              date: fixDay.date,
              changes,
              reason,
              ...(this.#departments() && { tipDepartment: this.draft.tipDepartment }),
            }
          : {
              changes: onlyTips ? [] : changes,
              reason: onlyTips ? "" : reason,
              ...(edits.length && { tipEdits: edits }),
            },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #retry(event: Event | null, command: boolean): void {
    event?.stopPropagation();
    if (!this.isConnected || !this.open || this.busy) return;
    this.dispatchEvent(
      new CustomEvent(command ? "retry-attendance-command" : "retry-attendance", {
        bubbles: true,
        composed: true,
      }),
    );
  }
  #retryRead(event: Event): void {
    const retryRead = this.retryRead;
    if (!retryRead) return this.#retry(event, false);
    event.stopPropagation();
    if (!this.isConnected || !this.open || this.busy) return;
    const keepFocus = holdRetryFocus(event.currentTarget as Element);
    const settled = () => keepFocus?.();
    void retryRead().then(settled, settled);
  }
  #cancel(event: Event): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || this.busy) return;
    const reason = event.type === "wt-back" ? "navigation" : "cancel";
    void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose(reason);
  }
  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.open) return;
    this.open = false;
    this.dispatchEvent(new CustomEvent("correction-cancel", { bubbles: true, composed: true }));
  }
  #addPair(shift: number, start: ClockKind, end: ClockKind): void {
    const date = this.managerDay?.view.date ?? this.#fixDay()?.date;
    if (!date || this.busy || this.blocked) return;
    const rows = [...this.draft.rows];
    const clockIn = rows.find((row) => row.shift === shift && row.kind === "in");
    const out = rows.findIndex((row) => row.shift === shift && row.kind === "out");
    const afterShift = rows.findIndex((row) => row.shift! > shift);
    const added = ++this.#addedBreaks;
    rows.splice(
      out >= 0 ? out : afterShift >= 0 ? afterShift : rows.length,
      0,
      ...[start, end].map((kind) => ({
        ...emptyRow(kind, shift, false, clockIn?.date ?? date),
        ...(!this.managerDay && { added }),
      })),
    );
    this.draft = { ...this.draft, rows };
    this.#scope?.changed();
  }

  #removeRows(indices: number[]): void {
    if (this.busy || this.blocked) return;
    const remaining = this.draft.rows.filter((_, index) => !indices.includes(index));
    this.draft = withManagerRows(this.draft, remaining, this.managerDay?.view, this.#baseline);
    this.#scope?.changed();
  }

  async #addBreak(shift: number): Promise<void> {
    this.#addPair(shift, "break_start", "break_end");
    const end = this.draft.rows.findIndex((row) => row.shift === shift && row.kind === "out");
    await this.#focus(`[name="attendanceTime${end - 2}"]`);
  }
  async #removeBreak(index: number): Promise<void> {
    const { shift } = this.draft.rows[index]!;
    this.#removeRows([index, index + 1]);
    await this.#focus(`[data-add-break="${shift}"]`);
  }
  async #focus(selector: string): Promise<void> {
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(selector)?.focus();
  }

  #dateField(row: TimeDraft, index: number, label: string, error: string, showLabel = true) {
    const dateLabel = this.#t("attendance.date");
    return html`${this.managerDay ? html`<span class=${showLabel ? "clock-label" : "clock-label quiet-date"} aria-hidden="true">${dateLabel}${row.optional ? nothing : html` <strong>*</strong>`}</span>` : nothing}
      <wt-input
        .variant=${this.managerDay ? "outlined" : "filled"}
        name=${`attendanceDate${index}`}
        type="date"
        .badInputMessage=${this.#t("attendance.date_required")}
        ?required=${!row.optional}
        .label=${label}
        .value=${live(row.date)}
        .disabled=${this.busy || this.blocked}
        error=${this.#feedback.attempted ? error : ""}
        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#edit(event, index, "date")}
      ></wt-input>`;
  }
  #t(key: keyof typeof hoursViewEnglish, values?: Record<string, string>): string {
    return hoursText(this.locale, key, values);
  }

  protected dialogTracking(): unknown {
    return nothing;
  }

  override render() {
    const errors = this.#errors();
    const action = saveActionState(this.#scope);
    const invalid = this.#feedback.attempted && this.#invalid(errors);
    const reasonRefusal = this.#feedback.shows("reason") ? this.reasonRefusal : "";
    const error = this.reasonRefusal ? "" : this.error;
    const manager = this.managerDay;
    const worker = this.#fixDay();
    const fullScreen = !!manager;
    const all = manager || worker ? draftChanges(this.draft.rows, this.#zone) : null;
    // With a recovery showing, busy means reading, not sending.
    const sending = this.busy && !this.recovery;
    const blocked =
      !sending &&
      (this.blocked ||
        action.unchanged ||
        invalid ||
        (!!this.#departments() && this.draft.tipDepartment === undefined) ||
        (!!worker && !canSendFix(this.draft.rows, this.#baseline?.rows ?? [], this.draft.reason)) ||
        (!!this.tillUseStep && !tillUseFilled(this.draft.rows, this.tillUseStep)) ||
        (!!worker && !!this.rotaShift && !rotaShiftFilled(this.draft.rows)) ||
        (!!manager && !errors.onlyTips && all !== null && !managerDayEdits(manager, all).length));
    const shiftDate = (row: TimeDraft) =>
      this.draft.rows.find(({ shift, kind }) => shift === row.shift && kind === "in")?.date ||
      manager?.view.date ||
      "";
    const referenceDate = (row: TimeDraft) =>
      row.kind === "in" ? (manager?.view.date ?? "") : shiftDate(row);
    const dayFields =
      manager &&
      this.draft.rows.map((row) =>
        managerDayField(
          manager,
          row.original,
          row.kind,
          row.date,
          row.time,
          referenceDate(row),
          this.locale,
        ),
      );
    const lastNote =
      dayFields?.reduce((last, { notes }, index) => (notes ? index : last), -1) ?? -1;
    const counted = countedRows(this.draft.rows);
    const timesInvalid = errors.rows.some(
      ({ date, time, offset }, index) =>
        counted.includes(this.draft.rows[index]!) && (date || time || offset),
    );
    const unpairedRotaTime =
      this.rotaShift &&
      [...shiftIndices(this.draft.rows).values()].some((indices) => indices.length === 1);
    const workerMinutes =
      worker && all?.length && !timesInvalid && !unpairedRotaTime
        ? previewDayMinutes(worker, dayEditorRows(worker, all))
        : undefined;
    const shiftStillOpen = this.draft.rows.some((row) => isSkipped(row) && row.kind === "out");
    const minutes =
      manager && all && !timesInvalid && !shiftStillOpen
        ? previewDayMinutes(managerDayView(manager), all)
        : undefined;
    const workedSentence = (total: number) =>
      this.#t("hours.worked_would_be", {
        time: formatDuration(total * 60_000, this.locale, "minute"),
      });
    const managerSentence = minutes === undefined ? undefined : workedSentence(minutes);
    const worked =
      managerSentence === undefined
        ? nothing
        : html` <span aria-hidden="true">${managerSentence}</span>`;
    const removable = (index: number) => {
      const row = this.draft.rows[index]!;
      if (!row.original.at) return true;
      return (
        manager?.item?.status === "waiting-worker" &&
        "missingKind" in row.target &&
        !manager.item.workerVersion?.changes.some(
          ({ target }) => "missingKind" in target && target.missingKind === row.kind,
        )
      );
    };
    const timeRows = this.draft.rows.map((row, index) => {
      const field = dayFields?.[index];
      const dateSuffix = manager ? dayOffsetSuffix(row.date, referenceDate(row)) : "";
      const label = field?.label ?? this.#t("attendance.time");
      const time = html`
        ${manager ? html`<span class="clock-label" aria-hidden="true">${label}${row.optional ? nothing : html` <strong>*</strong>`}</span>` : nothing}
        <div class="time-field">
          <wt-input
            name=${`attendanceTime${index}`}
            type="time"
            .badInputMessage=${this.#t("attendance.time_required")}
            ?required=${!row.optional}
            .label=${`${label}${dateSuffix}`}
            .variant=${manager ? "outlined" : "filled"}
            .value=${live(row.time)}
            .disabled=${this.busy || this.blocked}
            error=${this.#feedback.attempted ? errors.rows[index]!.time : ""}
            @wt-change=${(event: CustomEvent<{ value: string }>) => this.#edit(event, index, "time")}
          ></wt-input
          >${dateSuffix ? html`<span class="day-offset" aria-hidden="true">${dateSuffix.trim()}</span>` : nothing}
        </div>
      `;
      const offset = offsetField(row, index, offsetChoices(row, this.#zone), {
        locale: this.locale,
        disabled: this.busy || this.blocked,
        error: this.#feedback.attempted ? errors.rows[index]!.offset : "",
        edit: (event) => this.#edit(event, index, "offset"),
      });
      if (!manager)
        return html`<fieldset class="time-fields" ?disabled=${this.busy}>
          <legend>
            ${"missingKind" in row.target ? this.#t(`clock.${row.target.missingKind}`) : this.#t("attendance.original")}
          </legend>
          ${this.#dateField(row, index, this.#t("attendance.date"), errors.rows[index]!.date)}${time}${offset}
        </fieldset>`;
      const previous = this.draft.rows[index - 1];
      const first = previous?.shift !== row.shift;
      const pair = !first && previous?.kind === "break_end" && row.kind === "break_start";
      return html`<div
        class=${pair ? "break-pair" : nothing}
        ?data-requested-time=${field?.requested}
      >
        <div class="time-row">
          <div>${time}</div>
          <div>
            ${this.#dateField(row, index, `${this.#t("attendance.date")} · ${field!.label}`, errors.rows[index]!.date, first)}
          </div>
        </div>
        ${offset}
        ${field?.notes ? html`<p class="time-note">${field.notes} ${index === lastNote ? worked : nothing}</p>` : nothing}
        ${row.kind === "break_end" && previous?.kind === "break_start" && removable(index - 1) && removable(index) && !row.optional ? html`<div class="shift-remove"><wt-button class="shift-action remove" variant="ghost" .disabled=${this.busy || this.blocked} @click=${() => this.#removeRows([index - 1, index])}>${this.#t("hours.remove_break")}</wt-button></div>` : nothing}
      </div>`;
    });
    const shifts = shiftIndices(this.draft.rows);
    const fixFields: FixFieldsContext | undefined = worker && {
      rows: this.draft.rows,
      workDate: worker.date,
      departments: this.#departments(),
      selected: this.draft.tipDepartment,
      choose: (tipDepartment) => {
        this.draft = { ...this.draft, tipDepartment };
        this.#scope?.changed();
      },
      locale: this.locale,
      errors: errors.rows,
      attempted: this.#feedback.attempted,
      disabled: this.busy || this.blocked,
      offsetChoices: (row) => offsetChoices(row, this.#zone),
      worked: workerMinutes === undefined ? undefined : workedSentence(workerMinutes),
      reason: this.draft.reason,
      reasonError: this.#feedback.attempted && errors.reason ? errors.reason : reasonRefusal,
      edit: (event, index, key) => this.#edit(event, index, key),
      addBreak: (shift) => void this.#addBreak(shift),
      removeBreak: (index) => void this.#removeBreak(index),
    };
    const fields = worker
      ? this.tillUse
        ? tillUseFields(
            worker,
            this.tillUse,
            this.tillUseStep,
            fixFields!,
            (choice) => void this.#tillUseGo(choice),
          )
        : html`${rotaPills(
            windowRotaButtons(worker, this.#baseline?.rows ?? [], this.rotaShift),
            this.draft.rows,
            {
              locale: this.locale,
              disabled: this.busy || this.blocked,
              press: (button) => this.#rota(button),
            },
          )}${fixMyHoursFields(fixFields!)}`
      : html`
          ${
            manager
              ? html`
                  ${[...shifts].map(
                    ([shift, indices], i) =>
                      html`<fieldset class="shift" aria-labelledby=${`shift-title-${shift}`}>
                        <legend>
                          <div class="shift-heading">
                            <span id=${`shift-title-${shift}`}
                              >${this.#t("hours.shift_number", { number: String(i + 1) })}</span
                            >
                            ${indices.every(removable) ? html`<wt-button class="shift-action remove" variant="ghost" .disabled=${this.busy || this.blocked} @click=${() => this.#removeRows(indices)}>${this.#t("hours.remove_shift")}</wt-button>` : nothing}
                          </div>
                        </legend>
                        ${indices.map((index) => timeRows[index])}
                        ${departmentFields(
                          manager,
                          this.#baseline,
                          this.#feedback.attempted,
                          this.draft,
                          this.draft.rows[indices[0]!]!,
                          this.locale,
                          this.busy || this.blocked,
                          (tips) => {
                            this.draft = { ...this.draft, tips };
                            this.#scope?.changed();
                          },
                        )}
                        <wt-button
                          class="shift-action"
                          variant="ghost"
                          .disabled=${this.busy || this.blocked}
                          @click=${() => this.#addPair(shift, "break_start", "break_end")}
                          >${this.#t("hours.add_break")}</wt-button
                        >
                      </fieldset>`,
                  )}
                  <wt-button
                    class="shift-action"
                    variant="ghost"
                    .disabled=${this.busy || this.blocked}
                    @click=${() => this.#addPair(Math.max(-1, ...shifts.keys()) + 1, "in", "out")}
                    >${this.#t("hours.add_shift")}</wt-button
                  >
                `
              : timeRows
          }
          ${lastNote === -1 && worked !== nothing ? html`<p>${worked}</p>` : nothing}
          ${manager ? html`<span class="spoken-total" aria-live="polite">${managerSentence ?? ""}</span>` : nothing}
          ${
            errors.onlyTips
              ? nothing
              : html`<div class=${manager ? "manager-reason" : nothing}>
                  ${manager ? html`<span class="clock-label" aria-hidden="true">${this.#t("hours.why")} <strong>*</strong></span>` : nothing}
                  <wt-textarea
                    .hideLabel=${!!manager}
                    name="attendanceReason"
                    required
                    .label=${this.#t(manager ? "hours.why" : "attendance.reason")}
                    .value=${live(this.draft.reason)}
                    .disabled=${this.busy || this.blocked}
                    error=${this.#feedback.attempted && errors.reason ? errors.reason : reasonRefusal}
                    @wt-change=${(event: CustomEvent<{ value: string }>) => this.#edit(event, null, "reason")}
                  ></wt-textarea>
                </div>`
          }
        `;
    const retry =
      this.recovery === "retry"
        ? html`<wt-button
            slot=${fullScreen ? nothing : "secondary"}
            data-retry-command
            variant="primary"
            .disabled=${this.busy}
            @click=${(event: Event) => this.#retry(event, true)}
            >${this.#t("attendance.retry_response")}</wt-button
          >`
        : nothing;
    const save = html`<wt-button
      data-save
      variant=${worker ? "primary" : blocked ? "secondary" : action.variant}
      .loading=${sending}
      .disabled=${blocked}
      @click=${(event: Event) => void this.#save(event)}
      >${manager && !errors.onlyTips ? this.#t("hours.save_to_worker", { name: manager.name }) : this.#t(worker ? "hours.send_for_approval" : "attendance.save")}</wt-button
    >`;
    const receiptFailed = this.recovery === "uncertain" && this.receiptReadError;
    const receiptNotice = receiptFailed
      ? firstReadNotice(
          receiptFailed.unreachable ? "unreachable" : { failed: receiptFailed.message },
          readStateCopy(this.locale),
          this.retryRead ?? (() => this.#retry(null, false)),
          true,
          this.busy,
        )
      : nothing;
    const retryRead =
      !receiptFailed && this.recovery && (!fullScreen || this.dashboard)
        ? html`<wt-button
            slot=${fullScreen ? nothing : "secondary"}
            data-retry-read
            variant="secondary"
            .disabled=${this.busy}
            @click=${(event: Event) => this.#retryRead(event)}
            >${this.#t("attendance.retry_read")}</wt-button
          >`
        : nothing;
    const actions = fullScreen
      ? html`${formMessage(error)}${retryRead}${retry}${save}`
      : html` <wt-form-actions
          slot=${this.dashboard ? "footer" : nothing}
          .error=${error}
          .stacked=${!!worker && !this.#wide.matches}
        >
          <wt-button
            slot="cancel"
            data-cancel
            variant="secondary"
            .disabled=${this.busy}
            @click=${this.#cancel}
            >${this.#t("action.cancel")}</wt-button
          >
          ${retryRead}${retry}${worker && this.tillUse && !this.tillUseStep ? nothing : save}
        </wt-form-actions>`;
    const title = manager
      ? `${manager.name} · ${formatBusinessDate(manager.view.date, this.locale)}`
      : this.#t(
          this.reasonOnly
            ? "attendance.disagree_heading"
            : this.dashboard && !worker
              ? "attendance.request_heading"
              : "attendance.fix_hours",
        );
    return html`<wt-dialog
      ${this.dialogTracking()}
      .open=${this.open}
      .fullScreen=${fullScreen}
      .beforeClose=${this.#beforeClose}
      .ariaLabel=${fullScreen ? title : ""}
      .heading=${fullScreen ? "" : title}
      .description=${worker ? formatBusinessDate(worker.date, this.locale) : ""}
      .backLabel=${worker && this.tillUseStep ? this.#t("hours.fix_back") : ""}
      .backDisabled=${this.busy}
      @wt-dialog-back=${() => void this.#tillUseGo()}
      ?description-subtitle=${!!worker}
      @wt-close=${this.#closed}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector<HTMLElement>("[data-save]"))}
      >${
        fullScreen
          ? html`<wt-full-screen-panel .bodyLabel=${title}>
              <section slot="header">
                <wt-top-bar
                  .heading=${title}
                  .backLabel=${this.backLabel ?? this.#t("hours.approval")}
                  .backDisabled=${this.busy}
                  @wt-back=${this.#cancel}
                ></wt-top-bar>
              </section>
              <div class="fields manager-fields">
                ${this.dashboard ? receiptNotice : nothing}${fields}${this.dashboard ? nothing : receiptNotice}
              </div>
              <div slot="footer" class="manager-actions">${actions}</div>
            </wt-full-screen-panel>`
          : html`${worker && this.tillUse ? tillUseTop(this.locale, this.tillUse, worker.date) : nothing}
              <div class="fields">
                ${fields}${receiptNotice}${this.dashboard ? nothing : actions}
              </div>
              ${this.dashboard ? actions : nothing}`
      }</wt-dialog
    >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "workforce-attendance-correction-dialog": AttendanceCorrectionDialog;
  }
}
