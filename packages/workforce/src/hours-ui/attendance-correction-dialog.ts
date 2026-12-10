import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  bottomMessage,
  draftScopeFor,
  FormFeedback,
  formMessage,
  formMessageStyles,
  saveActionState,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import { formatBusinessDate, formatDuration } from "@waitron/shared";
import {
  attendanceEditDateInRange,
  dayEditorRows,
  previewDayMinutes,
} from "../attendance-day-edit.js";
import { localTimeOccurrences, offsetMinutes } from "@waitron/venue-service/hours-occurrences";
import type { AttendanceChange, AttendanceDayView } from "../attendance-contract.js";
import { correctionDialogStyles } from "./correction-dialog-styles.js";
import { hoursText, type hoursViewEnglish } from "./strings.js";
import {
  type ClockKind,
  dayOffsetSuffix,
  managerDayEdits,
  managerDayField,
  managerDayRows,
  recordedDate,
  workerChoices,
  workerTimeDate,
  type ManagerDay,
} from "./hours-day-editor.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import {
  offsetLabel,
  wallTime,
  validDate,
  validTime,
  timeDraft,
  type TimeDraft as RecordedTimeDraft,
} from "./time.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-dialog.js";

export type { ManagerDay } from "./hours-day-editor.js";

interface TimeDraft extends RecordedTimeDraft {
  kind?: ClockKind;
  shift?: number;
  inferDate?: boolean;
  optional?: boolean;
}
interface Draft {
  rows: TimeDraft[];
  reason: string;
}

const dayMilliseconds = 86_400_000;
const midnight = (date: string) => Date.parse(`${date}T00:00:00Z`);

function nextDate(date: string): string {
  return new Date(midnight(date) + dayMilliseconds).toISOString().slice(0, 10);
}

@customElement("workforce-attendance-correction-dialog")
export class AttendanceCorrectionDialog extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    correctionDialogStyles,
    firstReadNoticeStyles,
  ];
  @property({ type: Boolean }) open = false;
  @property() locale = "en-GB";
  @property({ type: Boolean, reflect: true }) dashboard = false;
  @property({ attribute: false }) initialChanges: AttendanceChange[] = [];
  @property({ attribute: false }) managerDay?: ManagerDay;
  @property({ attribute: false }) backLabel?: string;
  @property({ attribute: false }) workerDay?: AttendanceDayView;
  @property() timeZone = "UTC";
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) blocked = false;
  @property({ attribute: false }) recovery: "uncertain" | "retry" | null = null;
  @property({ attribute: false }) receiptReadError?: { message: string; unreachable: boolean };
  @property() reasonRefusal = "";
  @property({ type: Boolean }) reasonOnly = false;
  @property() error = "";
  @state() private draft: Draft = { rows: [], reason: "" };
  readonly #feedback = new FormFeedback(this);
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  #baseline?: Draft;
  #opened = false;
  #zone = "UTC";
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    (!this.#leave ||
      (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded");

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

      return;
    }
    if (!this.#opened) {
      const day = this.workerDay;
      this.#opened = true;
      this.#zone = this.timeZone;
      this.draft = {
        rows: this.managerDay
          ? managerDayRows(this.managerDay).map(({ change, kind, shift, optional }, _, rows) => ({
              ...timeDraft(
                change,
                optional && wallTime(rows.find((row) => row.shift === shift)!.change).slice(0, 10),
              ),
              kind,
              shift,
              ...(optional && { optional }),
            }))
          : this.reasonOnly
            ? []
            : day
              ? dayEditorRows(day, [])
                  .slice(-1)
                  .map((change) => timeDraft(change))
              : this.initialChanges.map((change) => timeDraft(change)),
        reason: "",
      };
      this.#baseline = structuredClone(this.draft);
      this.#feedback.reset();
    }
    if (!this.#scope) {
      const { coordinator, scope } = draftScopeFor<Draft>(this, {
        id: this,
        current: () => this.draft,
        snapshot: (value) => structuredClone(value),
        equal: (a, b) => {
          const values = (draft: Draft) =>
            JSON.stringify(draft, (key, value: unknown) =>
              key === "inferDate" ? undefined : value,
            );
          return values(a) === values(b);
        },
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
    if (!changed.has("open") || !this.open || !this.managerDay?.item) return;
    void this.renderRoot.querySelector("wt-dialog")?.updateComplete.then(() => {
      if (this.open)
        this.renderRoot
          .querySelector("[data-requested-time]")
          ?.scrollIntoView({ block: "nearest" });
    });
  }

  #choices(row: TimeDraft): { at: string; offset: number }[] {
    if (!validDate(row.date) || !validTime(row.time)) return [];
    const originalWall = wallTime(row.original);
    const choices = localTimeOccurrences(row.date, row.time, this.#zone).map((at) => ({
      at: at.toISOString(),
      offset: offsetMinutes(at.getTime(), this.#zone),
    }));
    if (
      originalWall &&
      row.date === originalWall.slice(0, 10) &&
      row.time === originalWall.slice(11, 16)
    ) {
      const existing = choices.findIndex((choice) => choice.offset === row.original.offsetMinutes);
      const original = { at: row.original.at, offset: row.original.offsetMinutes };
      if (existing < 0) choices.unshift(original);
      else choices[existing] = original;
    }
    return choices;
  }
  #skipped(row: TimeDraft): boolean {
    return !!row.optional && row.time === "";
  }
  #changes(): AttendanceChange[] | null {
    const result: AttendanceChange[] = [];
    for (const row of this.draft.rows) {
      if (this.#skipped(row)) continue;
      const choice = this.#choices(row).find((choice) => String(choice.offset) === row.offset);
      if (!choice) return null;
      result.push({
        target: structuredClone(row.target),
        at: choice.at,
        offsetMinutes: choice.offset,
      });
    }
    return result;
  }
  #unchangedWorkerTimes(changes: AttendanceChange[]): boolean {
    return (
      !!this.workerDay &&
      changes.length > 0 &&
      changes.every(({ at, offsetMinutes }, index) => {
        const { original } = this.draft.rows[index]!;
        return at === original.at && offsetMinutes === original.offsetMinutes;
      })
    );
  }
  #shifts(): Map<number, number[]> {
    const shifts = new Map<number, number[]>();
    this.draft.rows.forEach(({ shift }, index) => {
      if (shift === undefined) return;
      const indices = shifts.get(shift);
      if (indices) indices.push(index);
      else shifts.set(shift, [index]);
    });
    return shifts;
  }
  #managerErrors(
    day: ManagerDay,
    changes: AttendanceChange[] | null,
    errors: { date: string; time: string }[],
  ): void {
    const { date } = day.view;
    const tomorrow = nextDate(date);
    const { rows } = this.draft;
    rows.forEach((row, index) => {
      if (this.#skipped(row)) return;
      const newClockIn = row.kind === "in" && "missingKind" in row.target;
      if (errors[index]!.date || attendanceEditDateInRange(row.date, date, tomorrow, newClockIn))
        return;
      if (newClockIn) {
        errors[index]!.date = this.#t("hours.new_shift_date");
      } else if (row.date !== recordedDate(day, row.target)) {
        errors[index]!.date = this.#t("hours.time_date_range");
      }
    });
    if (!changes) return;
    const remaining = [...changes];
    const instants = rows.map((row) =>
      this.#skipped(row) ? NaN : Date.parse(remaining.shift()!.at),
    );
    const spans: { start: number; end: number; index: number }[] = [];
    for (const indices of this.#shifts().values()) {
      const inIndex = indices.find((index) => rows[index]!.kind === "in");
      const outIndex = indices.find((index) => rows[index]!.kind === "out");
      if (inIndex === undefined || outIndex === undefined) continue;
      const start = instants[inIndex]!;
      const end = this.#skipped(rows[outIndex]!) ? Infinity : instants[outIndex]!;
      if (end <= start) {
        errors[outIndex]!.time = this.#t("attendance.time_order");
        continue;
      }
      spans.push({ start, end, index: inIndex });
      for (const index of indices) {
        const kind = rows[index]!.kind;
        if (kind !== "break_start" && kind !== "break_end") continue;
        const at = instants[index]!;
        if (at < start || at > end) errors[index]!.time = this.#t("hours.break_outside_shift");
        else if (
          kind === "break_end" &&
          rows[index - 1]?.kind === "break_start" &&
          at <= instants[index - 1]!
        )
          errors[index]!.time = this.#t("hours.break_time_order");
      }
    }
    let latestEnd = -Infinity;
    for (const { start, end, index } of spans.sort((a, b) => a.start - b.start)) {
      if (start < latestEnd) errors[index]!.time = this.#t("hours.shift_overlap");
      latestEnd = Math.max(latestEnd, end);
    }
  }
  #errors(): { rows: { date: string; time: string; offset: string }[]; reason: string } {
    const rows = this.draft.rows.map((row) => ({
      date: this.#skipped(row) || validDate(row.date) ? "" : this.#t("attendance.date_required"),
      time: this.#skipped(row)
        ? ""
        : !validTime(row.time)
          ? this.#t("attendance.time_required")
          : validDate(row.date) && this.#choices(row).length === 0
            ? this.#t("attendance.time_skipped")
            : "",
      offset:
        this.#choices(row).length > 1 && row.offset === ""
          ? this.#t("attendance.offset_required")
          : "",
    }));
    const changes = this.#changes();
    if (this.managerDay) this.#managerErrors(this.managerDay, changes, rows);
    else if (changes?.length === 2 && Date.parse(changes[1]!.at) <= Date.parse(changes[0]!.at)) {
      rows[1]!.time = this.#t("attendance.time_order");
    }
    const reason = this.draft.reason.trim();
    return {
      rows,
      reason:
        reason === ""
          ? this.#t("attendance.reason_required")
          : reason.length > 500
            ? this.#t("attendance.reason_long")
            : "",
    };
  }
  #invalid(): boolean {
    const errors = this.#errors();
    return (
      errors.reason !== "" ||
      errors.rows.some((row) => row.date || row.time || row.offset) ||
      (!this.reasonOnly && (this.draft.rows.length === 0 || this.#changes() === null))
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
      const rows = this.draft.rows.map((row) => ({ ...row }));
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
              if (candidate !== row) this.#selectOffset(candidate, this.draft.rows[candidateIndex]);
            }
          }
        }
        const day = this.workerDay;
        if (day && row.original.at) {
          if (key === "date") row.inferDate = false;
          if (key === "time" && row.inferDate !== false && validTime(row.time)) {
            row.date = workerTimeDate(day, row.original, row.time) ?? row.date;
          }
        }
        this.#selectOffset(row, this.managerDay ? this.draft.rows[index] : undefined);
      }
      this.draft = { ...this.draft, rows };
    }
    this.#scope?.changed();
  }
  #chooseTime(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    const day = this.workerDay;
    if (!day || !this.isConnected || !this.open || this.busy || this.blocked) return;
    const option = workerChoices(day, this.locale)[Number(event.detail.value)];
    if (!option || event.detail.value === "") return;
    const rows = option.changes.map((change) => timeDraft(change, day.date));
    this.draft = { ...this.draft, rows };
    this.#baseline = { rows: structuredClone(rows), reason: "" };
    this.#scope?.commit(this.#baseline);
    this.#scope?.changed();
  }

  #selectOffset(row: TimeDraft, previous?: TimeDraft): void {
    const choices = this.#choices(row);
    const originalWall = wallTime(row.original);
    if (
      originalWall &&
      row.date === originalWall.slice(0, 10) &&
      row.time === originalWall.slice(11, 16)
    ) {
      row.offset = String(row.original.offsetMinutes);
    } else if (choices.length === 1) {
      row.offset = String(choices[0]!.offset);
    } else if (
      !previous ||
      !choices.some((choice) => String(choice.offset) === previous.offset) ||
      this.#choices(previous).length < 2
    ) {
      row.offset = "";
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
    const all = this.#changes()!;
    if (this.#unchangedWorkerTimes(all)) return;
    const changes = this.managerDay ? managerDayEdits(this.managerDay, all) : all;
    if (this.managerDay && !changes.length) return;
    this.dispatchEvent(
      new CustomEvent("correction-save", {
        detail: { changes, reason: this.draft.reason.trim() },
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
    if (!this.managerDay || this.busy || this.blocked) return;
    const rows = [...this.draft.rows];
    const clockIn = rows.find((row) => row.shift === shift && row.kind === "in");
    const out = rows.findIndex((row) => row.shift === shift && row.kind === "out");
    const afterShift = rows.findIndex((row) => row.shift! > shift);
    rows.splice(
      out >= 0 ? out : afterShift >= 0 ? afterShift : rows.length,
      0,
      ...[start, end].map((kind) => ({
        ...timeDraft(
          { target: { missingKind: kind }, at: "", offsetMinutes: 0 },
          clockIn?.date ?? this.managerDay!.view.date,
        ),
        kind,
        shift,
      })),
    );
    this.draft = { ...this.draft, rows };
    this.#scope?.changed();
  }

  #removeRows(indices: number[]): void {
    if (this.busy || this.blocked) return;
    this.draft = {
      ...this.draft,
      rows: this.draft.rows.filter((_, index) => !indices.includes(index)),
    };
    this.#scope?.changed();
  }

  #dateField(row: TimeDraft, index: number, label: string, error: string, showLabel = true) {
    const dateLabel = this.#t("attendance.date");
    return html`${this.managerDay || this.workerDay ? html`<span class=${showLabel ? "clock-label" : "clock-label quiet-date"} aria-hidden="true">${dateLabel}${row.optional ? nothing : html` <strong>*</strong>`}</span>` : nothing}
      <wt-input
        .variant=${this.managerDay || this.workerDay ? "outlined" : "filled"}
        .hideLabel=${!!this.workerDay}
        name=${`attendanceDate${index}`}
        type="date"
        ?required=${!row.optional}
        .label=${label}
        .value=${live(row.date)}
        .disabled=${this.busy || this.blocked}
        .error=${this.#feedback.attempted ? error : ""}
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
    const invalid = this.#feedback.attempted && this.#invalid();
    const reasonRefusal = this.#feedback.shows("reason") ? this.reasonRefusal : "";
    const error = this.reasonRefusal ? "" : this.error;
    const manager = this.managerDay;
    const worker = this.workerDay;
    const fullScreen = !!(manager || (worker && !this.dashboard));
    const all = manager || worker ? this.#changes() : null;
    const workerMinutes =
      worker && all?.length ? previewDayMinutes(worker, dayEditorRows(worker, all)) : undefined;
    const choices = worker ? workerChoices(worker, this.locale) : [];
    const choiceIndex = choices.findIndex(
      ({ changes }) =>
        changes.length === this.draft.rows.length &&
        changes.every(({ target }, index) => {
          const other = this.draft.rows[index]?.target;
          return (
            other &&
            ("entryId" in target
              ? "entryId" in other && other.entryId === target.entryId
              : "missingKind" in other && other.missingKind === target.missingKind)
          );
        }),
    );
    const blocked =
      this.busy ||
      this.blocked ||
      action.unchanged ||
      invalid ||
      (all !== null && this.#unchangedWorkerTimes(all)) ||
      (!!manager && all !== null && !managerDayEdits(manager, all).length);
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
    const timesInvalid = errors.rows.some(({ date, time, offset }) => date || time || offset);
    const shiftStillOpen = this.draft.rows.some((row) => this.#skipped(row));
    const minutes =
      manager && all && !timesInvalid && !shiftStillOpen
        ? previewDayMinutes(manager.view, all)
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
    const timeRows = this.draft.rows.map((row, index) => {
      const field = dayFields?.[index];
      const dateSuffix = manager ? dayOffsetSuffix(row.date, referenceDate(row)) : "";
      const label = field?.label ?? this.#t(worker ? "hours.right_time" : "attendance.time");
      const time = html`
        ${manager || worker ? html`<span class="clock-label" aria-hidden="true">${label}${row.optional ? nothing : html` <strong>*</strong>`}</span>` : nothing}
        <div class="time-field">
          <wt-input
            name=${`attendanceTime${index}`}
            type="time"
            ?required=${!row.optional}
            .label=${`${label}${dateSuffix}`}
            .variant=${manager || worker ? "outlined" : "filled"}
            .hideLabel=${!!worker}
            .value=${live(row.time)}
            .disabled=${this.busy || this.blocked}
            .error=${this.#feedback.attempted ? errors.rows[index]!.time : ""}
            @wt-change=${(event: CustomEvent<{ value: string }>) => this.#edit(event, index, "time")}
          ></wt-input
          >${dateSuffix ? html`<span class="day-offset" aria-hidden="true">${dateSuffix.trim()}</span>` : nothing}
        </div>
      `;
      const offset = html`
        ${
          this.#choices(row).length > 1
            ? html`<wt-combobox
                ?preserve-order=${true /* Preserve repeated-time offsets. */}
                name=${`attendanceOffset${index}`}
                required
                .label=${this.#t("attendance.offset")}
                .value=${row.offset}
                .disabled=${this.busy || this.blocked}
                .options=${this.#choices(row).map((choice) => ({ value: String(choice.offset), label: `${row.time} ${offsetLabel(choice.offset)}` }))}
                .error=${this.#feedback.attempted ? errors.rows[index]!.offset : ""}
                @wt-change=${(event: CustomEvent<{ value: string }>) => this.#edit(event, index, "offset")}
              ></wt-combobox>`
            : nothing
        }
      `;
      const showDate =
        !worker ||
        "missingKind" in row.target ||
        row.date !== worker.date ||
        wallTime(row.original).slice(0, 10) !== worker.date;
      if (!manager)
        return html`<fieldset class="time-fields" ?disabled=${this.busy}>
          ${
            !worker || this.draft.rows.length > 1
              ? html`<legend>
                  ${"missingKind" in row.target ? this.#t(`clock.${row.target.missingKind}`) : this.#t("attendance.original")}
                </legend>`
              : nothing
          }
          ${showDate ? this.#dateField(row, index, this.#t("attendance.date"), errors.rows[index]!.date) : nothing}${time}${offset}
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
        ${row.kind === "break_end" && !row.original.at ? html`<div class="shift-remove"><wt-button class="shift-action remove" variant="ghost" .disabled=${this.busy || this.blocked} @click=${() => this.#removeRows([index - 1, index])}>${this.#t("hours.remove_break")}</wt-button></div>` : nothing}
      </div>`;
    });
    const shifts = this.#shifts();
    const fields = html` ${
        worker
          ? html`<div>
              <span class="clock-label" aria-hidden="true">${this.#t("hours.which_time")}</span
              ><wt-combobox
                data-choose-time
                variant="boxed"
                hide-label
                name="attendanceTarget"
                preserve-order
                .label=${this.#t("hours.which_time")}
                .value=${choiceIndex < 0 ? "" : String(choiceIndex)}
                .options=${choices.map(({ label }, index) => ({ value: String(index), label }))}
                .disabled=${this.busy || this.blocked}
                @wt-change=${this.#chooseTime}
              ></wt-combobox>
            </div>`
          : nothing
      }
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
                        ${indices.every((index) => !this.draft.rows[index]!.original.at) ? html`<wt-button class="shift-action remove" variant="ghost" .disabled=${this.busy || this.blocked} @click=${() => this.#removeRows(indices)}>${this.#t("hours.remove_shift")}</wt-button>` : nothing}
                      </div>
                    </legend>
                    ${indices.map((index) => timeRows[index])}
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
      ${workerMinutes === undefined ? nothing : html`<p class="preview" role="status">${workedSentence(workerMinutes)}</p>`}
      <div class=${manager ? "manager-reason" : nothing}>
        ${manager || worker ? html`<span class="clock-label" aria-hidden="true">${this.#t("hours.why")} <strong>*</strong></span>` : nothing}
        <wt-textarea
          .hideLabel=${!!(manager || worker)}
          name="attendanceReason"
          required
          .label=${this.#t(manager || worker ? "hours.why" : "attendance.reason")}
          .value=${live(this.draft.reason)}
          .disabled=${this.busy || this.blocked}
          .error=${this.#feedback.attempted && errors.reason ? errors.reason : reasonRefusal}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#edit(event, null, "reason")}
        ></wt-textarea>
      </div>`;
    const message = bottomMessage(
      !this.dashboard && (invalid || reasonRefusal) ? this.#t("form.fix_fields") : "",
      error,
    );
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
      variant=${blocked && !this.busy ? "secondary" : action.variant}
      .disabled=${blocked}
      @click=${(event: Event) => void this.#save(event)}
      >${manager ? this.#t("hours.save_to_worker", { name: manager.name }) : this.#t(worker ? "hours.ask_manager" : "attendance.save")}</wt-button
    >`;
    const receiptFailed = this.recovery === "uncertain" && this.receiptReadError;
    const receiptNotice = receiptFailed
      ? firstReadNotice(
          receiptFailed.unreachable ? "unreachable" : { failed: receiptFailed.message },
          readStateCopy(this.locale),
          () => this.#retry(null, false),
          true,
          this.busy,
        )
      : nothing;
    const retryRead =
      !receiptFailed && this.recovery && (!fullScreen || worker || this.dashboard)
        ? html`<wt-button
            slot=${fullScreen ? nothing : "secondary"}
            data-retry-read
            variant="secondary"
            .disabled=${this.busy}
            @click=${(event: Event) => this.#retry(event, false)}
            >${this.#t("attendance.retry_read")}</wt-button
          >`
        : nothing;
    const actions = fullScreen
      ? html`${formMessage(message)}${retryRead}${retry}${save}`
      : html` <wt-form-actions slot=${this.dashboard ? "footer" : nothing} .error=${message}>
          <wt-button
            slot="cancel"
            data-cancel
            variant="secondary"
            .disabled=${this.busy}
            @click=${this.#cancel}
            >${this.#t("action.cancel")}</wt-button
          >
          ${retryRead}${retry}${save}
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
      @wt-close=${this.#closed}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector<HTMLElement>("[data-save]"))}
      >${
        fullScreen
          ? html`<wt-full-screen-panel .bodyLabel=${title}>
              <section slot="header" class=${worker ? "worker-header" : nothing}>
                <wt-top-bar
                  .heading=${title}
                  .backLabel=${
                    worker
                      ? formatBusinessDate(worker.date, this.locale)
                      : (this.backLabel ?? this.#t("hours.approval"))
                  }
                  .backDisabled=${this.busy}
                  @wt-back=${this.#cancel}
                ></wt-top-bar>
              </section>
              <div class=${worker ? "fields worker-fields" : "fields manager-fields"}>
                ${fields}${receiptNotice}
              </div>
              ${
                worker
                  ? html`<section slot="footer">
                      <wt-foot-button-bar class="worker-actions">${actions}</wt-foot-button-bar>
                    </section>`
                  : html`<div slot="footer" class="manager-actions">${actions}</div>`
              }
            </wt-full-screen-panel>`
          : html`<div class=${worker ? "fields worker-fields" : "fields"}>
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
