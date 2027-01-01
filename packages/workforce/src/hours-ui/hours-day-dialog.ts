import { LitElement, css, html, nothing, type TemplateResult, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  formatBusinessDate,
  formatClockTime,
  formatDayLength,
  TIME_RANGE_SEPARATOR,
} from "@waitron/shared";
import {
  formMessage,
  formMessageStyles,
  baseStyles,
  cardFrameStyles,
  leftToBrowser,
  pressLinkOnSpace,
  visuallyHiddenStyles,
  type WtDialog,
} from "@waitron/ui";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  holdRetryFocus,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import { MovedItems } from "@waitron/ui/src/moved-press.js";
import type {
  AttendanceDayView,
  AttendancePrompt,
  CorrectionItem,
} from "../attendance-contract.js";
import { effectiveClockEntries, originalEntry } from "../attendance-day-edit.js";
import {
  attendanceQuestionBody,
  attendanceQuestionBodyStyles,
} from "./attendance-question-body.js";
import { approvalLines, disputeReply, firstName } from "./correction-versions.js";
import { placeDayQuestions, type DayQuestions } from "./hours-day-questions.js";
import { requestedTimes, workerDate } from "./hours-approval-queue.js";
import { hoursAmountStyles } from "./hours-view.js";
import { shortAttendanceTime, storedAttendanceTime } from "./time.js";
import type { HoursComparison, HoursDifference } from "../hours-differences.js";
import {
  attendanceStatusKey,
  hoursDifferenceText,
  hoursText,
  type hoursViewEnglish,
} from "./strings.js";
import { tillUsedRow, timeRowStyles } from "./till-used-row.js";

type RotaShift = {
  startsAt: string;
  endsAt: string;
  startsOffsetMinutes: number;
  endsOffsetMinutes: number;
};

@customElement("workforce-hours-day-dialog")
export class HoursDayDialog extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    hoursAmountStyles,
    firstReadNoticeStyles,
    emptyReadMessageStyles,
    attendanceQuestionBodyStyles,
    timeRowStyles,
    css`
      .body {
        inline-size: 100%;
        margin-inline: auto;
      }
      :host([dashboard]) .body {
        inline-size: 100%;
      }
      :host([dashboard]) wt-dialog::part(dialog) {
        inline-size: var(--wt-dialog-max-width);
      }
      wt-foot-button-bar {
        --wt-foot-content-max-width: var(--wt-form-max-width);
      }
      wt-foot-button-bar > wt-button {
        inline-size: 100%;
        max-inline-size: var(--wt-form-max-width);
        justify-self: center;
      }
      wt-amount-block,
      .waiting,
      .message {
        margin: var(--wt-space-3) var(--wt-space-4);
      }
      :host([dashboard]) wt-amount-block {
        margin: var(--wt-space-3) 0;
      }
      :host([dashboard]) .waiting {
        margin: var(--wt-space-3) var(--wt-space-4);
      }
      .times {
        margin: 0;
      }
      :host([dashboard]) .times:has(> .time-row, > .empty-read-message) {
        ${cardFrameStyles}
        margin: 0;
        padding: 0;
        overflow: clip;
      }
      .first-content-read {
        margin: var(--wt-space-3) var(--wt-space-4);
      }
      :host([dashboard]) .first-content-read {
        margin: 0;
        min-block-size: 0;
      }
      :host([dashboard]) .empty-read-message {
        margin: 0;
      }
      .time-row small {
        margin-block-start: calc(var(--wt-space-1) / 2);
        text-wrap: pretty;
      }
      .time-row > .question {
        grid-column: 1 / -1;
        display: grid;
        gap: var(--wt-space-2);
        margin-block: calc(var(--wt-space-2) + var(--wt-space-1) / 2) calc(var(--wt-space-1) / 2);
      }
      .spoken-label {
        ${visuallyHiddenStyles}
      }
      .time-row > .spoken-label:first-child + .question {
        margin-block-start: 0;
      }
      .question .sentence {
        text-wrap: pretty;
      }
      :host([dashboard]) .time-row small {
        margin-block-start: 0;
      }
      @media (min-width: 800px) {
        .body {
          inline-size: min(100%, var(--wt-form-max-width));
        }
        wt-amount-block {
          margin: calc(2 * var(--wt-space-3)) 0 var(--wt-space-4);
        }
        .waiting {
          margin: var(--wt-space-4) 0;
        }
        .times:has(> .time-row) {
          ${cardFrameStyles}
          padding: 0;
          border-radius: calc(var(--wt-radius-md) + var(--wt-space-1));
          overflow: clip;
        }
        .times:first-child:has(> .time-row) {
          margin-block-start: calc(2 * var(--wt-space-3));
        }
        .time-row:first-child {
          border-block-start: 0;
        }
        .time-row:last-child {
          border-block-end: 0;
        }
      }
      wt-amount-block time {
        font-weight: inherit;
      }
      small {
        color: var(--wt-color-text-muted);
      }
      h3,
      p {
        margin: 0;
      }
      .reason {
        white-space: pre-line;
      }
      small,
      p {
        overflow-wrap: anywhere;
      }
      small {
        display: block;
      }
      .time-row small,
      .message > small {
        font-size: var(--wt-font-size-md);
      }
      .waiting {
        padding: var(--wt-space-4);
        border: calc(var(--wt-space-1) / 2) solid var(--wt-color-palette-amber);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface);
      }
      :host([dashboard]) .waiting.manager {
        margin-inline: 0;
      }
      [data-waiting] .withdraw,
      [data-waiting] section + section {
        margin-block-start: var(--wt-space-3);
      }
      .time-row wt-lozenge {
        display: block;
        width: fit-content;
        margin-block-start: var(--wt-space-1);
      }
      wt-disclosure:has(.day-history)::part(header) {
        padding-inline: var(--wt-space-2) 0;
        margin-inline-start: calc(-1 * var(--wt-space-2));
      }
      wt-disclosure:has(.day-history)::part(body) {
        padding-inline: 0;
      }
      .waiting.manager section .reason {
        margin-block-start: var(--wt-space-1);
      }
      .day-history li {
        padding-block: var(--wt-space-2);
      }
      .day-history li + li {
        border-block-start: 1px solid var(--wt-color-border);
      }
      .day-history small,
      .day-history p {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      .day-history time,
      .hours-value {
        white-space: nowrap;
      }
      .waiting h3 {
        margin-block-end: var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        text-transform: uppercase;
      }
      .waiting small {
        margin-block-start: var(--wt-space-2);
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) view: AttendanceDayView | null = null;
  @property({ attribute: false }) shifts?: readonly RotaShift[];
  @property({ attribute: false }) staff: readonly { personId: string; displayName: string }[] = [];
  @property({ attribute: false }) manager?: {
    name: string;
    viewerId?: string;
    withdraw?(item: CorrectionItem): void;
    closed?: boolean;
    leave?: string;
    dateLabel?: string;
    shifts: HoursComparison["shifts"];
    pendingLeave?: TemplateResult;
    history?: TemplateResult;
    reviewTotal?: TemplateResult | typeof nothing;
    zeroWorked?: boolean;
    refusal?: string;
    actions?: TemplateResult;
  };
  @property() locale = "en-GB";
  @property({ type: Boolean, reflect: true }) dashboard = false;
  @property() date = "";
  /** Makes Fix my hours a link to this address. */
  @property({ attribute: false }) fixHref?: string;
  @property({ type: Boolean }) reading = false;
  /** The person's open questions; those about this day are drawn in its rows. */
  @property({ attribute: false }) prompts: readonly AttendancePrompt[] = [];
  /** The inbox's correction items, which a manager's proposal question reads. */
  @property({ attribute: false }) inboxItems: readonly CorrectionItem[] = [];
  @state() private firstRead: FirstReadView = "quiet";
  #stopLoading?: () => void;
  #moved = new MovedItems();
  #questions: DayQuestions | null = null;
  override disconnectedCallback(): void {
    this.#stopLoading?.();
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues): void {
    if (changed.has("busy") && !this.busy) this.#withdrawing = undefined;
    const view = this.#view();
    // An unread day keeps its last placement, so a question that moved up during a read stays held.
    if (view) {
      const before = this.#questions?.order ?? [];
      this.#questions = this.#placeQuestions(view);
      this.#moved.reorder(before, this.#questions.order);
    }
    if (!changed.has("reading") && !changed.has("open")) return;
    this.#stopLoading?.();
    this.firstRead = "quiet";
    if (this.reading && this.open)
      this.#stopLoading = watchFirstRead((stage) => {
        this.firstRead = stage;
      }, true);
  }
  protected override updated(): void {
    for (const question of this.renderRoot.querySelectorAll<HTMLElement>("[data-prompt]"))
      this.#moved.holdPresses(
        question,
        () => question.dataset.prompt,
        () => this.busy,
      );
  }
  #view(): AttendanceDayView | null {
    return this.view?.date === this.date && !this.reading ? this.view : null;
  }
  #entries(view: AttendanceDayView) {
    return effectiveClockEntries(view.record.entries.map(({ entry }) => entry)).sort(
      (a, b) => Date.parse(a.eventAt) - Date.parse(b.eventAt),
    );
  }
  #placeQuestions(view: AttendanceDayView): DayQuestions {
    const byId = new Map(view.record.entries.map(({ entry }) => [entry.entryId, entry]));
    return placeDayQuestions(this.prompts, this.date, this.#entries(view), byId, view.items);
  }
  #question(prompt: AttendancePrompt) {
    return html`<dd class="question" data-prompt=${prompt.id}>
      ${attendanceQuestionBody({
        locale: this.locale,
        prompt,
        items: this.inboxItems,
        disabled: this.busy || this.blocked || this.reading,
        withinDay: true,
        emit: (event, type, detail) => {
          event.stopPropagation();
          if (!this.#current()) return;
          this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
        },
      })}
    </dd>`;
  }
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) blocked = false;
  @property({ type: Boolean }) canRetry = false;
  @property() error = "";
  @property({ attribute: false }) retryRead?: () => Promise<void>;
  @property({ type: Boolean }) actionFailure = false;
  @property({ type: Boolean }) readUnreachable = false;
  readonly #beforeClose = (): boolean => !this.busy;

  #current(): boolean {
    return (
      this.isConnected &&
      this.open &&
      !this.busy &&
      !this.blocked &&
      !this.reading &&
      this.view !== null &&
      this.view.date === this.date
    );
  }
  #fix(event: MouseEvent): void {
    if (this.fixHref !== undefined) {
      if (leftToBrowser(event)) return;
      event.preventDefault();
    }
    event.stopPropagation();
    if (!this.#current()) return;
    this.dispatchEvent(new CustomEvent("fix-entry", { bubbles: true, composed: true }));
  }
  #retry(event: Event, command: boolean): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || this.busy || this.reading) return;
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
    if (!this.isConnected || !this.open || this.busy || this.reading) return;
    const keepFocus = holdRetryFocus(event.currentTarget as Element);
    const settled = () => keepFocus?.();
    void retryRead().then(settled, settled);
  }
  #cancel(event: Event): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || this.busy) return;
    void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("cancel");
  }
  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.open) return;
    this.open = false;
    this.dispatchEvent(new CustomEvent("attendance-day-close", { bubbles: true, composed: true }));
  }
  #proposal(view: AttendanceDayView, item: CorrectionItem) {
    const sent = item.history.find((entry) => item.requestEntryIds.includes(entry.entryId));
    const time = sent && formatClockTime(sent.recordedAt, view.timeZone);
    const byId = new Map(view.record.entries.map(({ entry }) => [entry.entryId, entry]));
    for (const entry of item.history) byId.set(entry.entryId, entry);
    return html`<article class="waiting" data-waiting>
      <h3>${this.#t(attendanceStatusKey(item.status))}</h3>
      <p>
        ${item.changes.map(({ target, at, offsetMinutes }, index) => {
          const entry = "entryId" in target ? byId.get(target.entryId) : undefined;
          const root = entry && originalEntry(entry, byId);
          const kind =
            "missingKind" in target
              ? target.missingKind
              : (root?.extension?.missingEntryKind ?? root?.entryKind);
          const label =
            kind === "in" || kind === "out" || kind === "break_start" || kind === "break_end"
              ? this.#t(`hours.time_${kind}`).toLocaleLowerCase(this.locale)
              : this.#t("attendance.time").toLocaleLowerCase(this.locale);
          const words = index
            ? label
            : this.#t(
                "missingKind" in target ? "hours.asked_to_add_time" : "hours.asked_to_change_time",
                { entry: label },
              );
          return html`${index ? " · " : nothing}${words}
          ${shortAttendanceTime(at, offsetMinutes, this.date)}`;
        })}${item.reason ? `: ${this.#t("hours.quoted_reason", { reason: item.reason })}` : nothing}
      </p>
      ${time ? html`<small>${this.#t("hours.sent_to_managers", { time })}</small>` : nothing}
    </article>`;
  }

  #withdrawing?: string;
  #versions(view: AttendanceDayView) {
    const name = firstName(this.manager!.name);
    return view.items.map((item) => {
      if (
        item.status !== "waiting-manager" &&
        item.status !== "waiting-worker" &&
        item.status !== "disputed"
      )
        return nothing;
      const manager = this.staff.find((person) => person.personId === item.requestedByPersonId);
      const heading =
        item.status === "waiting-manager"
          ? this.#t("hours.pending_request")
          : item.status === "waiting-worker"
            ? this.#t("hours.waiting_for_worker", { name })
            : this.#t("hours.disputed");
      const author =
        item.status === "waiting-manager"
          ? this.#t("hours.named_request", { name })
          : item.requestedByPersonId === this.manager?.viewerId
            ? this.#t("hours.own_proposal")
            : manager
              ? this.#t("hours.named_proposal", { name: firstName(manager.displayName) })
              : this.#t("hours.manager_proposed");
      const entries = new Map(view.record.entries.map(({ entry }) => [entry.entryId, entry]));
      for (const entry of item.history) entries.set(entry.entryId, entry);
      const version = (
        side: "requested" | "worker",
        changes: CorrectionItem["changes"],
        reason?: string | null,
      ) => {
        const times = changes.map(({ target, at, offsetMinutes }) => {
          const entry = "entryId" in target ? entries.get(target.entryId) : undefined;
          const root = entry && originalEntry(entry, entries);
          return {
            kind:
              "missingKind" in target
                ? target.missingKind
                : (root?.extension?.missingEntryKind ?? root?.entryKind),
            time: shortAttendanceTime(at, offsetMinutes, view.date),
          };
        });
        const facts = item.comparison?.[side];
        return html`${approvalLines(this.locale, facts, view.date, "asked")}${times.map(
          ({ kind, time }, i) => {
            if (facts && kind) return nothing;
            const next = times[i + 1];
            if (kind === "break_start" && next?.kind === "break_end")
              return html`<p>
                ${this.#t("hours.break_label")} ${time}${TIME_RANGE_SEPARATOR}${next.time}
              </p>`;
            if (kind === "break_end" && times[i - 1]?.kind === "break_start") return nothing;
            const label =
              kind === "in" || kind === "out" || kind === "break_start" || kind === "break_end"
                ? this.#t(`hours.time_${kind}`)
                : this.#t("attendance.time");
            return html`<p>${label} ${time}</p>`;
          },
        )}${reason ? html`<p class="reason">${this.#t("hours.quoted_reason", { reason })}</p>` : nothing}`;
      };
      return html`<article class="waiting manager" data-waiting>
        <h3>${heading}</h3>
        <section>
          ${author}${version("requested", item.changes, item.reason)}
          ${
            item.status === "waiting-worker" &&
            this.manager?.withdraw &&
            workerDate(item) === view.date &&
            item.requestedByPersonId === this.manager.viewerId
              ? html`<p class="withdraw">
                  <wt-button
                    variant="secondary"
                    data-withdraw
                    .loading=${this.busy && this.#withdrawing === item.id}
                    .disabled=${(this.busy && this.#withdrawing !== item.id) || this.blocked || this.reading || this.actionFailure}
                    @click=${() => {
                      this.#withdrawing = item.id;
                      this.manager!.withdraw!(item);
                    }}
                    >${this.#t("hours.withdraw")}</wt-button
                  >
                </p>`
              : nothing
          }
        </section>
        ${
          item.status === "disputed"
            ? html`<section>
                ${this.#t("hours.dispute_worker_says", { name })}
                ${version("worker", item.workerVersion?.changes ?? [], disputeReply(item))}
              </section>`
            : nothing
        }
      </article>`;
    });
  }

  get #differenceTone() {
    return this.manager?.closed || this.view?.approval?.status === "approved"
      ? "neutral"
      : "warning";
  }
  #marks(position: "total" | "in" | "out", at?: string) {
    const shifts = this.manager?.shifts;
    if (!shifts) return nothing;
    if (this.manager?.zeroWorked && this.manager.reviewTotal !== nothing)
      return position === "total" ? this.manager.reviewTotal : nothing;
    const single = shifts.filter((s) => s.startedAt !== null).length === 1;
    let visible = false;
    const marks = shifts.flatMap((shift) => {
      const { startedAt, endedAt, rota, adjoining } = shift;
      const place = (difference: HoursDifference) => {
        switch (difference.kind) {
          case "no-show":
            return null;
          case "shorter":
            return single ? "total" : "out";
          case "late":
          case "unplanned":
            return "in";
          case "early":
            return "out";
          case "longer":
            return rota &&
              startedAt &&
              endedAt &&
              Date.parse(rota.startsAt) - Date.parse(startedAt) >
                Date.parse(endedAt) - Date.parse((adjoining?.at(-1) ?? rota).endsAt)
              ? "in"
              : "out";
        }
      };
      if (position === "total" && this.manager?.reviewTotal && this.view) {
        const entries = this.#entries(this.view);
        visible ||= shift.differences.some((d) => {
          const where = place(d);
          const time = where === "in" ? startedAt : endedAt;
          return (
            where === null ||
            (time &&
              entries.some(
                (e) => e.entryKind === where && Date.parse(e.eventAt) === Date.parse(time),
              ))
          );
        });
      }
      const time = position === "in" ? startedAt : endedAt;
      if (at && (!time || Date.parse(at) !== Date.parse(time))) return [];
      return shift.differences
        .filter((d) => place(d) === position)
        .map(
          (d) =>
            html`<wt-lozenge tone=${this.#differenceTone} wrap
              >${hoursDifferenceText(this.locale, d)}</wt-lozenge
            >`,
        );
    });
    // A split shift can end on a different approval day, outside these time rows.
    if (position === "total" && !marks.length && !visible && this.manager?.reviewTotal)
      return this.manager.reviewTotal;
    return marks;
  }

  #times(view: AttendanceDayView, waiting: readonly CorrectionItem[], questions: DayQuestions) {
    const rows = new Map(view.record.entries.map((row) => [row.entry.entryId, row]));
    const entries = this.#entries(view);
    const prompts = [
      ...questions.ownRows.map(({ prompt }) => prompt),
      ...[...questions.inRow.values()].flat(),
    ];
    const asked = new Set(prompts.flatMap(({ itemId }) => itemId ?? []));
    const shownAnswers = new Set(
      prompts.flatMap((prompt) =>
        prompt.subject || prompt.kind === "proposal"
          ? []
          : prompt.history.map((entry) => entry.entryId),
      ),
    );
    for (const item of this.inboxItems) {
      if (item.status === "declined" && item.responseEntryIds.some((id) => shownAnswers.has(id)))
        asked.add(item.id);
    }
    const outcomes = view.items.filter((item) => !waiting.includes(item) && !asked.has(item.id));
    const timeParts = (entry: (typeof entries)[number]) => {
      const row = rows.get(entry.entryId)!;
      const addedBy = this.staff.find(({ personId }) => personId === row.author.personId);
      const author =
        row.author.kind === "automatic"
          ? this.manager
            ? this.#t("hours.manager_automatic", { name: firstName(this.manager.name) })
            : this.#t(
                row.confirmedByWorker
                  ? "hours.added_by_waitron_confirmed"
                  : "hours.added_by_waitron",
              )
          : row.author.personId !== view.personId
            ? addedBy
              ? this.#t("hours.added_by_name", { name: addedBy.displayName })
              : this.#t("hours.added_by_manager")
            : "";
      const notes = [
        author,
        row.confirmedByWorker &&
          (this.manager || row.author.kind !== "automatic") &&
          this.#t("attendance.confirmed_by_worker"),
        row.selfApproved && this.#t("attendance.self_approved"),
        row.disputed && this.#t("attendance.disputed"),
        row.corrected && this.#t("attendance.corrected"),
      ].filter(Boolean);
      return { time: shortAttendanceTime(entry.eventAt, entry.offsetMinutes, view.date), notes };
    };
    const breakNotes = (
      notes: ReturnType<typeof timeParts>["notes"],
      key: keyof typeof hoursViewEnglish,
    ) => (notes.length ? html` <small>${this.#t(key)}: ${notes.join(" · ")}</small>` : nothing);
    const entryRows = entries.map((entry, index) => {
      const next = entries[index + 1];
      const paired = entry.entryKind === "break_start" && next?.entryKind === "break_end";
      if (entry.entryKind === "break_end" && entries[index - 1]?.entryKind === "break_start")
        return null;
      const kind = entry.entryKind;
      if (kind !== "in" && kind !== "out" && kind !== "break_start" && kind !== "break_end")
        return null;
      const start = timeParts(entry);
      const end = paired ? timeParts(next) : null;
      return {
        at: Date.parse(entry.eventAt),
        row: html`<div class="time-row" data-effective=${entry.entryId}>
          <dt>${this.#t(paired ? "hours.break_label" : `hours.entry_${kind}`)}</dt>
          <dd>
            ${start.time}${
              end
                ? html`${TIME_RANGE_SEPARATOR}${end.time}${breakNotes(start.notes, "hours.entry_break_start")}${breakNotes(end.notes, "hours.entry_break_end")}`
                : start.notes.map((note) => html` <small>${note}</small>`)
            }
            ${kind === "in" || kind === "out" ? this.#marks(kind, entry.eventAt) : nothing}
            ${outcomes
              .filter(
                (item) =>
                  item.status !== "waiting-worker" &&
                  item.changes.some(
                    ({ target }) =>
                      "entryId" in target &&
                      (target.entryId === entry.entryId ||
                        (paired && target.entryId === next.entryId)),
                  ),
              )
              .map((item) => this.#outcome(item))}
          </dd>
          ${questions.inRow.get(entry.entryId)?.map((prompt) => this.#question(prompt))}
        </div>`,
      };
    });
    const questionRows = questions.ownRows.map(({ at, prompt }) => ({
      at,
      row:
        prompt.subject?.kind === "till-use"
          ? tillUsedRow(
              this.#t("hours.till_used"),
              prompt.subject,
              view.date,
              this.#question(prompt),
            )
          : html`<div class="time-row">
              <dt class="spoken-label">
                ${this.#t(
                  prompt.subject?.kind === "rota-shift"
                    ? "hours.rota_shift"
                    : prompt.kind === "proposal"
                      ? "attendance.proposal"
                      : "attendance.time",
                )}
              </dt>
              ${this.#question(prompt)}
            </div>`,
    }));
    const drawn = [...entryRows.filter((row) => row !== null), ...questionRows].sort(
      (a, b) => a.at - b.at,
    );
    const empty = !entries.length && !drawn.length;
    const missed = this.manager?.shifts.filter((s) =>
      s.differences.some((d) => d.kind === "no-show"),
    );
    const times =
      empty && this.manager?.leave
        ? nothing
        : empty && !missed?.length
          ? html`<div class="times">${emptyReadMessage(this.#t("attendance.no_times"))}</div>`
          : html`<dl class="times">
              ${drawn.map(({ row }) => row)}
              ${missed?.map(({ rota }) =>
                rota
                  ? html`<div class="time-row">
                      <dt>${this.#t(empty ? "hours.clocked" : "hours.rota_shift")}</dt>
                      <dd>
                        ${empty ? this.#t("hours.nothing") : html`${shortAttendanceTime(rota.startsAt, rota.startsOffsetMinutes, this.date)}${TIME_RANGE_SEPARATOR}${shortAttendanceTime(rota.endsAt, rota.endsOffsetMinutes, this.date)}`}
                        <wt-lozenge tone=${this.#differenceTone} wrap
                          >${this.#t("hours.no-show")}</wt-lozenge
                        >
                      </dd>
                    </div>`
                  : nothing,
              )}
            </dl>`;
    return html`${times}
    ${outcomes
      .filter(
        (item) =>
          item.status === "waiting-worker" ||
          !item.changes.some(
            ({ target }) =>
              "entryId" in target && entries.some(({ entryId }) => entryId === target.entryId),
          ),
      )
      .map((item) => html`<p class="message">${this.#outcome(item)}</p>`)}`;
  }

  #outcome(item: CorrectionItem) {
    if (item.status === "withdrawn") {
      const time = requestedTimes(item);
      const message = item.requestedByName
        ? this.#t("hours.withdrew", { manager: firstName(item.requestedByName), time })
        : this.#t("hours.withdrew_unnamed", { time });
      return html`<small data-item=${item.id}>${message}</small>`;
    }
    if (item.status === "declined") {
      const quote = (reason: string) =>
        html`<span class="reason">${this.#t("hours.quoted_reason", { reason })}</span>`;
      return html`<small data-item=${item.id}>
        ${item.reason ? html`${quote(item.reason)}<br />` : nothing}
        ${this.#t(attendanceStatusKey(item.status))}${item.declineReason ? html` · ${quote(item.declineReason)}` : nothing}
      </small>`;
    }
    const waiting = item.status === "waiting-worker";
    const parts = [
      item.keptByName
        ? this.#t(item.noHours ? "attendance.counted_none" : "attendance.kept_by", {
            manager: item.keptByName,
          })
        : this.#t(attendanceStatusKey(item.status, !this.manager)),
    ];
    if (waiting) parts.push(requestedTimes(item, this.locale));
    if (item.selfApproved) parts.push(this.#t("attendance.self_approved"));
    if (!item.keptByName && item.reason)
      parts.push(waiting ? this.#t("hours.quoted_reason", { reason: item.reason }) : item.reason);
    const suffix =
      item.keptByName && item.status === "overtaken"
        ? " " + this.#t(attendanceStatusKey(item.status))
        : "";
    return html`<small data-item=${item.id}
      >${parts.join(waiting ? "\u00a0· " : " · ")}${suffix}</small
    >`;
  }

  #t(key: keyof typeof hoursViewEnglish, values?: Record<string, string>): string {
    return hoursText(this.locale, key, values);
  }

  protected dialogTracking(): unknown {
    return nothing;
  }

  override render() {
    const stage = !this.dashboard && this.firstRead === "unreachable" ? "waiting" : this.firstRead;
    const view = this.#view();
    const questions = (view && this.#questions) || { inRow: new Map(), ownRows: [], order: [] };
    const dateTitle = this.date
      ? formatBusinessDate(this.date, this.locale)
      : this.#t("hours.mine");
    const title = this.manager
      ? `${this.manager.name} · ${this.manager.dateLabel ?? dateTitle}`
      : dateTitle;
    const running = this.manager?.shifts.some((s) => s.startedAt !== null && s.endedAt === null);
    const waiting = view?.items.filter((item) => item.status === "waiting-manager") ?? [];
    const fixable = !this.manager && view && !waiting.length && !questions.order.length;
    const readFailure = this.error && !this.canRetry && !this.actionFailure;
    const rota = this.manager
      ? view?.rotaShifts
      : this.shifts?.filter((shift) =>
          storedAttendanceTime(shift.startsAt, shift.startsOffsetMinutes).startsWith(this.date),
        );
    const content = html` <div class="body" aria-busy=${this.reading ? "true" : "false"}>
      ${
        readFailure
          ? html`<div class="first-content-read">
              ${firstReadNotice(
                this.readUnreachable ? "unreachable" : { failed: this.error },
                readStateCopy(this.locale),
                this.retryRead ?? ((event) => this.#retry(event, false)),
                true,
                this.busy || this.reading,
              )}
            </div>`
          : nothing
      }
      ${
        view && (this.manager || !waiting.length)
          ? html`<wt-amount-block>
              <span slot="label">${running ? nothing : this.#t("hours.worked")}</span>
              ${running ? this.#t("hours.working_now") : formatDayLength(view.record.sessions.reduce((sum, row) => sum + row.workedMinutes, 0))}
              ${
                this.manager?.leave
                  ? html`<span slot="breakdown">${this.manager.leave}</span>`
                  : rota?.length
                    ? html`<span slot="breakdown"
                        >${this.#t("hours.rota_day")}
                        ${rota.map((shift, index) => html`${index ? " · " : nothing}<bdi class="hours-value">${shortAttendanceTime(shift.startsAt, shift.startsOffsetMinutes, this.date)}${TIME_RANGE_SEPARATOR}${shortAttendanceTime(shift.endsAt, shift.endsOffsetMinutes, this.date)}</bdi>`)}
                      </span>`
                    : nothing
              }
              ${this.manager ? html`<span slot="breakdown">${this.#marks("total")}</span>` : nothing}
            </wt-amount-block>`
          : nothing
      }
      ${
        view
          ? html`${this.manager ? this.#versions(view) : nothing}${this.manager?.pendingLeave}${this.#times(view, this.manager ? view.items : waiting, questions)}${this.manager?.history}`
          : this.reading && !readFailure && this.firstRead !== "quiet"
            ? html`<div class="first-content-read">
                ${
                  stage === "unreachable"
                    ? nothing
                    : this.dashboard
                      ? listReadShapes()
                      : html`<wt-placeholder></wt-placeholder><wt-placeholder></wt-placeholder
                          ><wt-placeholder></wt-placeholder>`
                }
                ${firstReadNotice(stage, readStateCopy(this.locale), undefined, stage === "unreachable")}
              </div>`
            : nothing
      }
      ${view && !this.manager ? waiting.map((item) => this.#proposal(view, item)) : nothing}
    </div>`;
    const actions = html`
      ${
        this.error && !readFailure
          ? html`<wt-button
              data-check-day-response
              variant="secondary"
              .disabled=${this.busy || this.reading}
              @click=${(event: Event) => this.#retryRead(event)}
              >${this.#t("attendance.retry_read")}</wt-button
            >`
          : nothing
      }
      ${
        this.canRetry
          ? html`<wt-button
              data-retry-command
              variant="primary"
              .disabled=${this.busy || this.reading}
              @click=${(event: Event) => this.#retry(event, true)}
              >${this.#t("attendance.retry_response")}</wt-button
            >`
          : nothing
      }
      ${
        fixable
          ? html`<wt-button
              data-fix-entry
              variant="secondary"
              .href=${this.fixHref}
              ?data-own-click=${this.fixHref !== undefined}
              .disabled=${this.busy || this.blocked}
              @keydown=${pressLinkOnSpace}
              @click=${this.#fix}
              >${this.#t("attendance.fix_hours")}</wt-button
            >`
          : nothing
      }
    `;
    return html`<wt-dialog
      ${this.dialogTracking()}
      .open=${this.open}
      .fullScreen=${!this.dashboard}
      .beforeClose=${this.#beforeClose}
      .heading=${this.dashboard ? title : ""}
      .ariaLabel=${title}
      @wt-close=${this.#closed}
    >
      ${
        this.dashboard
          ? html`${content}
              <wt-form-actions
                slot="footer"
                class="dashboard-actions"
                .error=${(readFailure ? "" : this.error) || this.manager?.refusal || ""}
              >
                ${actions} ${view && !readFailure ? this.manager?.actions : nothing}
                <wt-button
                  slot=${this.manager ? "cancel" : nothing}
                  variant="secondary"
                  .disabled=${this.busy}
                  @click=${this.#cancel}
                  >${this.#t("hours.day_close")}</wt-button
                >
              </wt-form-actions>`
          : html`<wt-full-screen-panel .bodyLabel=${title}>
              <section slot="header">
                <wt-top-bar
                  data-close
                  .heading=${title}
                  .backLabel=${this.#t(this.manager ? "hours.approval" : "hours.day_back")}
                  .backDisabled=${this.busy}
                  @wt-back=${this.#cancel}
                ></wt-top-bar>
              </section>
              ${content}
              ${
                (this.error && !readFailure) || this.canRetry || fixable || this.manager?.actions
                  ? html`<section slot="footer">
                      <wt-foot-button-bar
                        >${readFailure ? nothing : formMessage(this.error || this.manager?.refusal || "", "message")}${actions}${this.manager?.actions}</wt-foot-button-bar
                      >
                    </section>`
                  : nothing
              }
            </wt-full-screen-panel>`
      }
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "workforce-hours-day-dialog": HoursDayDialog;
  }
}
