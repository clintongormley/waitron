import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, visuallyHiddenStyles } from "@waitron/ui";
import { calendarDateFormatter, formatDuration } from "@waitron/shared";
import type {
  AttendanceChange,
  AttendanceLookups,
  AttendanceManagerQueue,
  CorrectionItem,
  FinishedAttendanceDay,
} from "../attendance-contract.js";
import { hoursText, type hoursViewEnglish } from "./strings.js";
import { storedAttendanceTime } from "./time.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";

type StringKey = keyof typeof hoursViewEnglish;
export type ApprovalDecision = "approve" | "decline";
export interface ApprovalEdit {
  personId: string;
  date: string;
  item?: CorrectionItem;
}

export function workerDate(item: CorrectionItem): string {
  const first = item.changes[0]!;
  return item.date ?? storedAttendanceTime(first.at, first.offsetMinutes).slice(0, 10);
}

export function canApproveDay(
  viewerId: string,
  lookups: AttendanceLookups | null,
  personId: string,
): boolean {
  return personId !== viewerId || lookups?.viewer.canSelfApprove === true;
}

export function canSettle(
  viewerId: string,
  lookups: AttendanceLookups | null,
  item: CorrectionItem,
  action: ApprovalDecision,
): boolean {
  if (item.status === "disputed")
    return action === "approve" && item.personId !== viewerId && item.workerVersion !== undefined;
  if (item.status !== "waiting-manager") return false;
  return action === "approve"
    ? canApproveDay(viewerId, lookups, item.personId) && item.readyToApply
    : item.personId !== viewerId;
}

export function canEdit(viewerId: string, item: CorrectionItem): boolean {
  return (
    item.personId !== viewerId && (item.status === "waiting-manager" || item.status === "disputed")
  );
}

export function approvalCount(
  viewerId: string,
  lookups: AttendanceLookups | null,
  queue: AttendanceManagerQueue,
): number {
  return (
    queue.finishedDays.filter((day) => canApproveDay(viewerId, lookups, day.personId)).length +
    queue.items.filter(
      (item) => canEdit(viewerId, item) || canSettle(viewerId, lookups, item, "approve"),
    ).length
  );
}

@customElement("workforce-hours-approval-queue")
export class HoursApprovalQueue extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .list {
        max-inline-size: var(--wt-form-max-width);
        display: grid;
        gap: var(--wt-space-4);
        padding: var(--wt-space-3);
      }
      :host([dashboard]) .list {
        max-inline-size: none;
        padding: 0;
      }
      section,
      article {
        display: grid;
        gap: var(--wt-space-2);
        min-inline-size: 0;
      }
      h2,
      p,
      dl,
      dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      h2 {
        padding-inline-start: var(--wt-space-1);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: baseline;
        gap: var(--wt-space-2);
      }
      article {
        padding: calc((var(--wt-space-3) + var(--wt-space-4)) / 2);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface);
      }
      article[data-disputed] {
        border: 2px solid var(--wt-color-danger);
      }
      article header strong {
        font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
      }
      article time {
        font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
      }
      .dispute {
        display: grid;
        grid-template-columns: calc(3 * var(--wt-space-6)) minmax(0, 1fr);
        gap: var(--wt-space-1) var(--wt-space-2);
      }
      .dispute dt {
        overflow-wrap: anywhere;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
      .actions > * {
        flex: 1;
      }
      .muted,
      article time {
        color: var(--wt-color-text-muted);
      }
      [data-finished-days] {
        gap: 0;
      }
      [data-finished-days] > header {
        align-items: center;
        margin-block-start: calc(-1 * var(--wt-space-2));
      }
      [data-approve-all] {
        --wt-action-text: var(--wt-color-primary-text);
        --wt-action-font-size: var(--wt-font-size-md);
        --wt-action-padding: var(--wt-space-2) var(--wt-space-1);
      }
      .finished {
        margin: 0 calc(-1 * var(--wt-space-3));
        padding: 0;
        list-style: none;
      }
      :host([dashboard]) .finished {
        margin: 0;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        overflow: hidden;
      }
      .finished li {
        border-block-start: 1px solid var(--wt-color-border);
        background: var(--wt-color-surface);
      }
      :host([dashboard]) .finished li:first-child {
        border-block-start: 0;
      }
      .day-facts:not([data-edit-day]),
      [data-edit-day]::part(button) {
        display: grid;
        grid-template-columns: calc(3 * var(--wt-space-6)) minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--wt-space-2);
        min-block-size: var(--wt-dropdown-row-height);
        padding: var(--wt-space-1) var(--wt-space-3) var(--wt-space-1) var(--wt-space-4);
      }
      [data-edit-day] {
        display: block;
      }
      [data-edit-day]::part(button) {
        grid-template-columns: calc(3 * var(--wt-space-6)) minmax(0, 1fr) auto auto;
        border: 0;
        border-radius: 0;
        text-align: start;
        font-weight: var(--wt-font-weight-normal);
      }
      [data-edit-day] wt-icon,
      .finished li > p {
        color: var(--wt-color-text-muted);
      }
      .finished li > p {
        padding-inline: var(--wt-space-4);
      }
      .day-facts time,
      .time-range,
      [data-worked] {
        text-wrap: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .day-facts small {
        display: block;
        font-size: var(--wt-font-size-sm);
      }
      .spoken-duration {
        ${visuallyHiddenStyles}
      }
    `,
  ];
  @property() locale = "en-GB";
  @property({ type: Boolean, reflect: true }) dashboard = false;
  /** The signed-in manager: their own items get the self-approval rules. */
  @property() personId = "";
  @property({ attribute: false }) queue: AttendanceManagerQueue | null = null;
  @property({ attribute: false }) lookups: AttendanceLookups | null = null;
  @property({ type: Boolean }) reading = false;
  @property({ type: Boolean }) busy = false;
  /** A command was sent and its answer is unknown: offer to send it again, and block the rest. */
  @property({ type: Boolean }) canRetry = false;
  @property() readError = "";
  @property() actionError = "";

  #t(key: StringKey, values?: Record<string, string>): string {
    return hoursText(this.locale, key, values);
  }

  protected emit(type: string, detail: unknown = null): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #name(personId: string): string {
    return (
      this.lookups?.people.find((person) => person.personId === personId)?.displayName ?? personId
    );
  }

  #shortDate(date: string): string {
    return calendarDateFormatter(this.locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(new Date(`${date}T00:00:00Z`));
  }

  #weekdayAndDay(date: string): string {
    const parts = calendarDateFormatter(this.locale, {
      weekday: "short",
      day: "numeric",
    }).formatToParts(new Date(`${date}T00:00:00Z`));
    return `${parts.find((part) => part.type === "weekday")?.value} ${parts.find((part) => part.type === "day")?.value}`;
  }

  #timeText(change: { at: string; offsetMinutes: number }, date: string) {
    const value = storedAttendanceTime(change.at, change.offsetMinutes);
    return value.slice(0, 10) === date
      ? value.slice(11, 16)
      : `${this.#shortDate(value.slice(0, 10))} ${value.slice(11, 16)}`;
  }

  #changeLine(item: CorrectionItem, change: AttendanceChange, date: string) {
    const target = change.target;
    const recorded =
      "entryId" in target
        ? item.history.find((entry) => entry.entryId === target.entryId)
        : undefined;
    const kind =
      "missingKind" in target
        ? target.missingKind
        : (recorded?.extension?.missingEntryKind ?? recorded?.entryKind);
    const label =
      kind === "in" || kind === "out" || kind === "break_start" || kind === "break_end"
        ? this.#t(`hours.time_${kind}`)
        : this.#t("attendance.time");
    const before =
      recorded &&
      this.#timeText({ at: recorded.eventAt, offsetMinutes: recorded.offsetMinutes }, date);
    const disputed = item.status === "disputed";
    const times = `${before ? `${before} → ` : ""}${this.#timeText(change, date)}`;
    return html`${disputed ? label.toLocaleLowerCase(this.locale) : label}
    ${disputed ? html`<span>${times}</span>` : html`<strong>${times}</strong>`}
    ${
      before && recorded?.extension?.authorKind === "automatic"
        ? html`<span>${this.#t("hours.time_added_by_waitron", { time: before })}</span>`
        : nothing
    }`;
  }

  #item(item: CorrectionItem, blocked: boolean) {
    const name = this.#name(item.personId);
    const date = workerDate(item);
    const disputed = item.status === "disputed";
    const firstName = name.split(" ")[0]!;
    const managerName = this.lookups?.people
      .find((person) => person.personId === item.requestedByPersonId)
      ?.displayName.split(" ")[0];
    const changes = item.changes.map(
      (change) => html`<p>${this.#changeLine(item, change, date)}</p>`,
    );
    const reply = disputed
      ? item.history
          .filter(
            (entry) =>
              item.responseEntryIds.includes(entry.entryId) &&
              entry.correctionStatus === "disputed",
          )
          .at(-1)?.correctionReason
      : undefined;
    const workerTimes = item.workerVersion?.changes
      .map((change) => this.#timeText(change, date))
      .join(" · ");
    const quoted = (reason: string) => this.#t("hours.quoted_reason", { reason });
    const settle = (action: ApprovalDecision) =>
      canSettle(this.personId, this.lookups, item, action);
    return html`<article ?data-disputed=${disputed}>
      <header>
        <strong>${name}</strong><time datetime=${date}>${this.#shortDate(date)}</time>
      </header>
      ${
        disputed
          ? html`<dl class="dispute">
                <dt class="muted">
                  ${
                    item.requestedByPersonId === this.personId
                      ? this.#t("hours.you_changed")
                      : managerName
                        ? this.#t("hours.manager_changed", { name: managerName })
                        : this.#t("hours.manager_proposed")
                  }
                </dt>
                <dd>${changes}</dd>
                <dt class="muted">${this.#t("hours.dispute_worker_says", { name: firstName })}</dt>
                <dd>${workerTimes}${reply ? `${workerTimes ? ": " : ""}${quoted(reply)}` : ""}</dd>
              </dl>
              <p class="muted">${this.#t("hours.both_versions")}</p>`
          : html`${changes}
              <p class="muted">${quoted(item.reason)}</p>`
      }
      <div class="actions">
        ${settle("approve") ? html`<wt-button data-approve-request variant=${blocked || disputed ? "secondary" : "primary"} .disabled=${blocked} @click=${() => this.emit("hours-approval-settle", { item, action: "approve" })}>${disputed ? this.#t("hours.take_worker_time", { name: firstName }) : this.#t("hours.approve")}</wt-button>` : nothing}
        ${canEdit(this.personId, item) ? html`<wt-button variant="secondary" .disabled=${blocked} @click=${() => this.emit("hours-approval-edit", { personId: item.personId, date, item } satisfies ApprovalEdit)}>${this.#t("hours.edit")}</wt-button>` : nothing}
        ${settle("decline") ? html`<wt-button variant="secondary" .disabled=${blocked} @click=${() => this.emit("hours-approval-settle", { item, action: "decline" })}>${this.#t("hours.decline")}</wt-button>` : nothing}
      </div>
    </article>`;
  }

  #finishedDay(day: FinishedAttendanceDay, blocked: boolean) {
    const clock = (time: FinishedAttendanceDay["times"][number]) =>
      storedAttendanceTime(time.at, time.offsetMinutes).slice(11, 16);
    const starts = day.times.filter((time) => time.kind === "in");
    const ends = day.times.filter((time) => time.kind === "out");
    const notes = [
      day.breakMinutes ? this.#t("hours.break_minutes", { minutes: String(day.breakMinutes) }) : "",
      ends.some((time) => time.automatic) ? this.#t("hours.automatic_out") : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const minutes = day.workedMinutes;
    const facts = html`
      <strong>${this.#name(day.personId)}</strong>
      <span>
        <time datetime=${day.date}>${this.#weekdayAndDay(day.date)}</time>
        ${starts.map((start, i) => html` · <span class="time-range">${clock(start)} – ${clock(ends[i]!)}</span>`)}
        ${notes ? html`<small class="muted">${notes}</small>` : nothing}
      </span>
      ${
        minutes === undefined
          ? nothing
          : html`<strong data-worked>
              <span aria-hidden="true"
                >${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}</span
              >
              <span class="spoken-duration">${formatDuration(minutes * 60_000, this.locale)}</span>
            </strong>`
      }
    `;
    return html`<li>
      ${
        day.personId === this.personId
          ? html`<div class="day-facts">${facts}</div>`
          : html`<wt-button
              class="day-facts"
              data-edit-day
              variant="ghost"
              .disabled=${blocked}
              @click=${() =>
                this.emit("hours-approval-edit", {
                  personId: day.personId,
                  date: day.date,
                } satisfies ApprovalEdit)}
              ><span class="spoken-duration">${this.#t("hours.edit")}</span>${facts}<wt-icon
                name="chevron-right"
                aria-hidden="true"
              ></wt-icon
            ></wt-button>`
      }
      ${
        canApproveDay(this.personId, this.lookups, day.personId)
          ? nothing
          : html`<p class="muted">${this.#t("hours.cannot_approve_own")}</p>`
      }
    </li>`;
  }

  override render(): TemplateResult | typeof nothing {
    const { items = [], finishedDays = [] } = this.queue ?? {};
    const asked = items.filter((item) => item.status === "waiting-manager");
    const disputed = items.filter((item) => item.status === "disputed");
    const eligible = finishedDays.filter((day) =>
      canApproveDay(this.personId, this.lookups, day.personId),
    );
    const blocked = this.busy || this.reading || this.canRetry;
    return html`<div class="list" aria-busy=${this.reading}>
      ${this.reading && !this.queue ? html`<p role="status">${this.#t("hours.approvals_reading")}</p>` : nothing}
      ${
        this.readError
          ? html`<p role="alert">${this.readError}</p>
              <wt-button variant="secondary" @click=${() => this.emit("hours-approval-refresh")}
                >${this.#t("hours.retry")}</wt-button
              >`
          : nothing
      }
      ${this.actionError ? html`<p role="alert">${this.actionError}</p>` : nothing}
      ${this.canRetry ? html`<wt-button variant="secondary" .disabled=${this.busy} @click=${() => this.emit("hours-approval-retry-response")}>${this.#t("attendance.retry_response")}</wt-button>` : nothing}
      ${
        asked.length
          ? html`<section aria-labelledby="asked">
              <h2 id="asked">${this.#t("hours.asked")} · ${asked.length}</h2>
              ${asked.map((item) => this.#item(item, blocked))}
            </section>`
          : nothing
      }
      ${
        disputed.length
          ? html`<section aria-labelledby="disputed">
              <h2 id="disputed">${this.#t("hours.disputed")} · ${disputed.length}</h2>
              ${disputed.map((item) => this.#item(item, blocked))}
            </section>`
          : nothing
      }
      ${
        this.queue
          ? html`<section data-finished-days aria-labelledby="finished">
              <header>
                <h2 id="finished">${this.#t("hours.finished")} · ${finishedDays.length}</h2>
                ${eligible.length ? html`<wt-button data-approve-all variant="ghost" .disabled=${blocked} @click=${() => this.emit("hours-approval-approve-days", { days: eligible })}>${this.#t("hours.approve_all", { count: String(eligible.length) })}</wt-button>` : nothing}
              </header>
              ${asked.length + disputed.length + finishedDays.length === 0 ? html`<p>${this.#t("hours.no_approvals")}</p>` : nothing}
              <ul class="finished" role="list">
                ${finishedDays.map((day) => this.#finishedDay(day, blocked))}
              </ul>
            </section>`
          : nothing
      }
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "workforce-hours-approval-queue": HoursApprovalQueue;
  }
}
