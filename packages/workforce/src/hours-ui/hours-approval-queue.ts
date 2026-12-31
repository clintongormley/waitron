import { detailListStyles, detailRow } from "@waitron/ui/src/detail-list.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import { repeat } from "lit/directives/repeat.js";
import {
  canApproveDay,
  canEdit,
  canSettle,
  requestCount,
  type ApprovalDecision,
} from "../approval-count.js";
export { approvalCount, canEdit, canSettle, type ApprovalDecision } from "../approval-count.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, leftToBrowser, rowLinkChevron, visuallyHiddenStyles } from "@waitron/ui";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  holdRetryFocus,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import {
  formatBusinessDate,
  formatDayLength,
  formatDuration,
  formatTimeRange,
} from "@waitron/shared";
import type {
  AttendanceChange,
  AttendanceCommand,
  AttendanceDayView,
  AttendanceDayApprovalTarget,
  AttendanceLookups,
  AttendanceManagerQueue,
  CorrectionItem,
  FinishedAttendanceDay,
} from "../attendance-contract.js";
import { approvalLines, disputeReply, firstName } from "./correction-versions.js";
import { hoursDifferenceText, hoursText, type hoursViewEnglish } from "./strings.js";
import {
  approvalChoiceHours,
  approvalChoiceLabel,
  rotaRangeLabel,
  shortAttendanceLabel,
  storedAttendanceTime,
} from "./time.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-icon.js";

import "@waitron/ui/src/components/wt-count-badge.js";

export const approvalStyles = css`
  article {
    display: grid;
    min-inline-size: 0;
    gap: var(--wt-space-3);
    padding: var(--wt-space-4);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-lg);
    background: var(--wt-color-surface);
  }
  article header :is(strong, h3) {
    font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
  }
  article time {
    font-size: var(--wt-font-size-md);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
  .actions > * {
    flex: 1;
    min-inline-size: 0;
  }
  @container approvals (min-width: 500px) {
    .actions > * {
      flex: 0 0 auto;
      min-inline-size: var(--wt-approval-action-min-width);
    }
  }
  h2.approval-heading {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    min-block-size: var(--wt-space-6);
    margin: 0;
    padding: 0;
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-text);
    letter-spacing: normal;
    text-transform: none;
  }
`;

export function approvalHeading(id: string, title: string, count: number) {
  return html`<h2
    class="approval-heading"
    tabindex="-1"
    id=${id}
    aria-label=${count ? `${title}, ${count}` : title}
  >
    ${title}${count ? html`<wt-count-badge .count=${count}></wt-count-badge>` : nothing}
  </h2>`;
}

type StringKey = keyof typeof hoursViewEnglish;
type Named = { personId: string; displayName: string };
export interface ApprovalEdit {
  personId: string;
  date: string;
  item?: CorrectionItem;
}

export function workerDate(item: CorrectionItem): string {
  const first = item.changes[0]!;
  return item.date ?? storedAttendanceTime(first.at, first.offsetMinutes).slice(0, 10);
}

/** The first list that names the person wins; an unnamed person is shown by id. */
export function personName(
  personId: string,
  ...lists: (readonly Named[] | null | undefined)[]
): string {
  for (const people of lists) {
    const person = people?.find((candidate) => candidate.personId === personId);
    if (person) return person.displayName;
  }
  return personId;
}

export { firstName };

function recordedEntry(item: CorrectionItem, change: AttendanceChange) {
  const target = change.target;
  return "entryId" in target
    ? item.history.find((entry) => entry.entryId === target.entryId)
    : undefined;
}

function changeKind(item: CorrectionItem, change: AttendanceChange) {
  const recorded = recordedEntry(item, change);
  return "missingKind" in change.target
    ? change.target.missingKind
    : (recorded?.extension?.missingEntryKind ?? recorded?.entryKind);
}

export function requestedTimes(item: CorrectionItem) {
  const date = workerDate(item);
  const labels = item.changes.map(({ at, offsetMinutes }) =>
    shortAttendanceLabel(storedAttendanceTime(at, offsetMinutes), date),
  );
  const [start, end] = item.changes;
  return labels.length === 2 &&
    changeKind(item, start!) === "in" &&
    changeKind(item, end!) === "out"
    ? formatTimeRange(labels[0]!, labels[1]!)
    : labels.join(" · ");
}

/** Everything a request's card shows, the worker's time included. */
function shownFacts(item: CorrectionItem): string {
  const time = (change: AttendanceChange) => [change.target, change.at, change.offsetMinutes];
  return JSON.stringify([
    item.personId,
    workerDate(item),
    item.status,
    item.requestedByPersonId,
    item.reason,
    { tipDepartment: item.tipDepartment },
    item.changes.map((change) => {
      const recorded = recordedEntry(item, change);
      return [
        ...time(change),
        recorded && [
          recorded.eventAt,
          recorded.offsetMinutes,
          recorded.entryKind,
          recorded.extension?.missingEntryKind,
          recorded.extension?.authorKind,
        ],
      ];
    }),
    item.workerVersion?.changes.map(time),
    disputeReply(item),
    item.comparison,
  ]);
}

/**
 * The request in a fresh read of its day, only while it still shows what its card showed: an
 * answer sent against a request that kept its id but changed would approve times nobody saw.
 */
export function currentItem(
  view: AttendanceDayView,
  shown: CorrectionItem,
): CorrectionItem | undefined {
  if (view.personId !== shown.personId || view.date !== workerDate(shown)) return undefined;
  const fresh = view.items.find(({ id }) => id === shown.id);
  return fresh && shownFacts(fresh) === shownFacts(shown) ? fresh : undefined;
}

export function settleCommand(
  view: AttendanceDayView,
  item: CorrectionItem,
  action: ApprovalDecision,
): AttendanceCommand {
  return {
    ...(action === "keep"
      ? { action: "approve" as const, keepAsClocked: true as const }
      : { action }),
    itemId: item.id,
    commandId: crypto.randomUUID(),
    expectedRevision: view.revision,
  };
}

export function proposalCommand(
  view: AttendanceDayView,
  item: CorrectionItem | undefined,
  {
    changes,
    reason,
    tipEdits,
    withdraw,
  }: Pick<
    Extract<AttendanceCommand, { action: "propose" }>,
    "changes" | "reason" | "tipEdits" | "withdraw"
  >,
): AttendanceCommand {
  return {
    action: "propose",
    commandId: crypto.randomUUID(),
    expectedRevision: view.revision,
    personId: view.personId,
    date: view.date,
    ...(tipEdits && { tipEdits }),
    ...(withdraw && { withdraw }),
    ...(item && (withdraw || changes.length > 0) && { replaces: item.id }),
    changes,
    reason,
  };
}

/**
 * Whether a finished day can still be opened as one: when its fresh read holds a request, the
 * queue is read again, since a day with a request waiting leaves the finished list.
 */
export async function finishedDayCurrent(
  viewerId: string,
  view: AttendanceDayView,
  readQueue: () => Promise<AttendanceManagerQueue>,
): Promise<boolean> {
  if (!view.items.some((row) => canEdit(viewerId, row) || row.status === "waiting-worker"))
    return true;
  const { finishedDays } = await readQueue();
  return finishedDays.some(
    ({ personId, date }) => personId === view.personId && date === view.date,
  );
}

export function reviewDay(
  queue: AttendanceManagerQueue | null,
  lookups: AttendanceLookups | null,
  personId: string,
  date: string,
) {
  return lookups && canApproveDay(lookups.viewer.personId, lookups, personId)
    ? queue?.finishedDays.find(
        (day) =>
          day.personId === personId &&
          day.date === date &&
          day.reviewDifferenceMinutes !== undefined,
      )
    : undefined;
}

export function approvalTargets(days: AttendanceDayApprovalTarget[], openedDay: boolean) {
  return days.map(({ personId, date, digest }) => ({
    personId,
    date,
    digest,
    ...(openedDay && { openedDay }),
  }));
}

function reviewMark(locale: string, difference?: number) {
  return difference
    ? html`<wt-lozenge tone="warning" wrap
        >${hoursDifferenceText(locale, { kind: difference < 0 ? "shorter" : "longer", minutes: Math.abs(difference) })}</wt-lozenge
      >`
    : nothing;
}

export function reviewView(view: AttendanceDayView, day: FinishedAttendanceDay) {
  if (view.rotaShifts?.length) return view;
  const rotaShifts = day.reviewShifts?.flatMap(({ rota, adjoining }) =>
    rota ? [rota, ...(adjoining ?? [])] : [],
  );
  return rotaShifts?.length ? { ...view, rotaShifts } : view;
}

export function reviewManager(
  locale: string,
  lookups: AttendanceLookups,
  view: AttendanceDayView,
  busy: boolean,
  edit: () => void,
  approve: () => void,
  day: FinishedAttendanceDay | undefined,
  till: boolean,
  refusal: string,
  approving = false,
) {
  const viewerId = lookups.viewer.personId;
  return {
    viewerId,
    name: till
      ? firstName(personName(view.personId, lookups.people))
      : personName(view.personId, lookups.people),
    shifts: day?.reviewShifts ?? [],
    reviewTotal: reviewMark(locale, day?.reviewDifferenceMinutes),
    zeroWorked: day?.workedMinutes === 0,
    refusal,

    actions: html`
      ${view.personId === viewerId ? nothing : html`<wt-button data-edit-day variant="secondary" .disabled=${busy} @click=${edit}>${hoursText(locale, "hours.edit")}</wt-button>`}
      <wt-button
        data-approve-day
        .loading=${approving}
        variant="primary"
        .disabled=${busy}
        @click=${approve}
        >${hoursText(locale, "hours.approve")}</wt-button
      >
    `,
  };
}

export interface ApprovalHandlers {
  retryRead(): void;
  retryCommand(): void;
  settle(item: CorrectionItem, action: ApprovalDecision): void;
  edit(edit: ApprovalEdit): void;
  approveDays(days: FinishedAttendanceDay[]): void;
}

/** Answers the queue's and the correction dialog's events on the page that holds them. */
export function onApprovalEvents(host: HTMLElement, handlers: ApprovalHandlers): void {
  const on = <T>(type: string, handler: (detail: T) => void) =>
    host.addEventListener(type, (event) => {
      event.stopPropagation();
      handler((event as CustomEvent<T>).detail);
    });
  on("retry-attendance", () => handlers.retryRead());
  on("retry-attendance-command", () => handlers.retryCommand());
  on<{ item: CorrectionItem; action: ApprovalDecision }>("hours-approval-settle", (detail) =>
    handlers.settle(detail.item, detail.action),
  );
  on<ApprovalEdit>("hours-approval-edit", (detail) => handlers.edit(detail));
  on<{ days: FinishedAttendanceDay[] }>("hours-approval-approve-days", (detail) =>
    handlers.approveDays(detail.days),
  );
}

@customElement("workforce-hours-approval-queue")
export class HoursApprovalQueue extends LitElement {
  static override styles = [
    baseStyles,
    detailListStyles,
    approvalStyles,
    firstReadNoticeStyles,
    emptyReadMessageStyles,
    css`
      :host {
        display: block;
      }
      .list {
        container: approval-queue / inline-size;
        max-inline-size: var(--wt-form-max-width);
        display: grid;
        gap: var(--wt-space-4);
        padding: var(--wt-space-3);
      }
      :host([dashboard]) .list {
        container-name: approval-queue approvals;
        gap: var(--wt-space-5);
        max-inline-size: none;
        padding: 0;
      }
      :host([dashboard]) .list > .first-read-notice {
        margin-block-end: calc(-1 * var(--wt-space-2));
      }
      :host([dashboard]) section {
        gap: var(--wt-space-3);
      }
      section {
        display: grid;
        gap: var(--wt-space-2);
        min-inline-size: 0;
      }
      h2,
      h3,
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
      .list,
      header {
        position: relative;
      }
      slot[name="row-refusal"] {
        display: block;
        position: absolute;
        inset-block-start: calc(100% + var(--wt-space-3));
        inset-inline: 0;
        z-index: 4;
      }
      .list > slot[name="row-refusal"] {
        inset-block-start: 0;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: baseline;
        gap: var(--wt-space-2);
      }
      :host(:not([dashboard])) article time {
        font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
      }
      :host(:not([dashboard])) article {
        padding: calc((var(--wt-space-3) + var(--wt-space-4)) / 2);
      }
      .hours-value {
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      dl.details {
        margin-block: 0;
        row-gap: var(--wt-space-1);
        grid-template-columns: fit-content(45%) minmax(0, 1fr);
      }
      dl.details dt {
        overflow-wrap: anywhere;
      }
      dl.details p {
        margin: 0;
      }
      [data-disputed] .actions {
        display: grid;
        max-inline-size: 100%;
        grid-template-columns: minmax(0, 1fr);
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
      }
      :host([dashboard]) [data-approve-all] {
        margin-inline-start: auto;
      }
      :host(:not([dashboard])) [data-finished-days] > header {
        margin-block-start: calc(-1 * var(--wt-space-2));
      }
      [data-approve-all] {
        --wt-action-text: var(--wt-color-primary-text);
        --wt-action-font-size: var(--wt-font-size-md);
        --wt-action-padding: var(--wt-space-2) var(--wt-space-1);
      }
      .finished {
        --chevron: var(--wt-font-size-md);
        /* The name can wrap to preserve space for an overnight time range. */
        --name-width: calc(3 * var(--wt-space-6) + var(--wt-font-size-md) - var(--chevron));
        margin: 0 calc(-1 * var(--wt-space-3));
        padding: 0;
        list-style: none;
      }
      :host([dashboard]) .finished {
        --chevron: var(--wt-font-size-lg);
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
        grid-template-columns: var(--name-width) minmax(0, 1fr) auto var(--chevron);
        align-items: center;
        align-content: center;
        gap: var(--wt-space-2);
        min-block-size: var(--wt-dropdown-row-height);
        padding: var(--wt-space-1) var(--wt-space-3) var(--wt-space-1) var(--wt-space-4);
      }
      [data-edit-day] {
        display: block;
      }
      [data-edit-day]::part(button) {
        grid-template-columns: var(--name-width) minmax(0, 1fr) auto auto;
        border: 0;
        border-radius: 0;
        text-align: start;
        font-weight: var(--wt-font-weight-normal);
      }
      :host([dashboard]) [data-edit-day] wt-icon {
        grid-column: -2;
      }
      :host(:not([dashboard])) [data-edit-day] wt-icon,
      .finished li > p {
        color: var(--wt-color-text-muted);
      }
      .finished li > p {
        padding: 0 var(--wt-space-3) var(--wt-space-3) var(--wt-space-4);
      }
      .day-facts time,
      .time-range,
      [data-worked] {
        font-variant-numeric: tabular-nums;
      }
      .day-facts time,
      [data-worked] {
        text-wrap: nowrap;
      }
      .time-range {
        display: inline-block;
      }
      .day-facts wt-lozenge {
        display: block;
        width: fit-content;
        margin-block-start: var(--wt-space-1);
      }
      .day-facts > span,
      .day-facts [data-approval-name] {
        align-self: baseline;
      }
      [data-finished-days] > [data-approve-all] {
        justify-self: end;
        margin-block: var(--wt-space-2);
      }
      :host([dashboard]) [data-finished-days] > [data-approve-all] {
        margin-block: calc(-1 * var(--wt-space-2));
      }
      .day-facts:not([data-edit-day]):has(wt-lozenge),
      [data-edit-day]:has(wt-lozenge)::part(button) {
        padding-block: var(--wt-space-3);
      }
      .day-facts small {
        display: block;
        font-size: var(--wt-font-size-sm);
      }
      .spoken-duration {
        ${visuallyHiddenStyles}
      }
      @container approvals (width < 500px) {
        .day-facts:not([data-edit-day]),
        [data-edit-day]::part(button) {
          grid-template-columns: minmax(0, 1fr) auto var(--chevron);
          row-gap: var(--wt-space-1);
          min-block-size: calc(2 * var(--wt-space-6));
          padding-block: var(--wt-space-3);
        }
        .day-facts [data-approval-name] {
          grid-column: 1 / -1;
        }
      }
      @container approval-queue (min-width: 500px) {
        [data-disputed] .actions {
          inline-size: fit-content;
        }
        .day-facts:not([data-edit-day]) {
          grid-template-columns:
            minmax(calc(var(--wt-tap-min) * 3.5), 32%) minmax(0, 1fr)
            auto var(--chevron);
        }
        [data-edit-day]::part(button) {
          grid-template-columns:
            minmax(calc(var(--wt-tap-min) * 3.5), 32%) minmax(0, 1fr)
            auto auto;
        }
      }
    `,
  ];
  @property() locale = "en-GB";
  @property({ type: Boolean, reflect: true }) dashboard = false;
  /** The signed-in manager: their own items get the self-approval rules. */
  @property() personId = "";
  @property({ attribute: false }) queue: AttendanceManagerQueue | null = null;
  @property({ attribute: false }) lookups: AttendanceLookups | null = null;
  @state() private firstRead: FirstReadView = "quiet";
  #stopFirstRead?: () => void;
  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#clearFirstRead();
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (this.isConnected && this.reading && !this.queue && !this.readError) {
      this.#stopFirstRead ??= watchFirstRead((stage) => (this.firstRead = stage));
    } else this.#clearFirstRead();
  }

  #clearFirstRead(): void {
    this.#stopFirstRead?.();
    this.#stopFirstRead = undefined;
    this.firstRead = "quiet";
  }

  @property() refusalTarget: "page" | "hours" | "finished" = "hours";
  @property() incompatibleTimes = "";
  @property() dashboardHours = "";
  @property() dashboardEmpty = "";
  @property({ type: Boolean }) reading = false;
  @property({ attribute: false }) decision?: { id: string; action: ApprovalDecision | "all" };
  @property({ type: Boolean }) busy = false;
  /**
   * A sent command's answer is unknown: "uncertain" until its receipt is read, "retry" once it
   * is known to be unanswered. Either blocks every other action.
   */
  @property({ attribute: false }) recovery: "uncertain" | "retry" | null = null;
  @property({ attribute: false }) retryRead?: () => Promise<void>;
  @property() readError = "";
  @property({ type: Boolean }) readUnreachable = false;
  @property() actionError = "";
  @property({ attribute: false }) requestEditHref?: (item: CorrectionItem, date: string) => string;
  @property({ attribute: false }) finishedDayHref?: (day: FinishedAttendanceDay) => string;
  #names = new Map<string, string>();

  #t(key: StringKey, values?: Record<string, string>): string {
    return hoursText(this.locale, key, values);
  }

  #emit(event: Event | null, type: string, detail: unknown = null): void {
    event?.stopPropagation();
    if (
      !this.isConnected ||
      this.busy ||
      ((this.reading || this.recovery) && !type.startsWith("retry-attendance"))
    )
      return;
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }
  #retryRead(event: Event): void {
    const retryRead = this.retryRead;
    if (!retryRead) return this.#emit(event, "retry-attendance");
    event.stopPropagation();
    if (!this.isConnected || this.busy) return;
    const keepFocus = holdRetryFocus(event.currentTarget as Element);
    const settled = () => keepFocus?.();
    void retryRead().then(settled, settled);
  }

  #name(personId: string): string {
    return this.#names.get(personId) ?? personId;
  }

  #shortDate(date: string): string {
    return formatBusinessDate(date, this.locale);
  }

  #item(item: CorrectionItem, blocked: boolean) {
    const name = this.#name(item.personId);
    const date = workerDate(item);
    const disputed = item.status === "disputed";
    const worker = firstName(name);
    const manager = this.#names.get(item.requestedByPersonId);
    const managerName = manager === undefined ? undefined : firstName(manager);
    const facts = item.comparison;
    const unlinked = item.changes.filter(
      (change) => "entryId" in change.target && !recordedEntry(item, change),
    );
    const reply = disputeReply(item);
    const quoted = (reason: string) => html`<p>${this.#t("hours.quoted_reason", { reason })}</p>`;
    const clocked = detailRow(
      this.#t("hours.clocked"),
      approvalLines(this.locale, facts?.clocked, date, disputed ? "recorded" : "clocked"),
    );
    const proposed =
      item.requestedByPersonId === this.personId
        ? this.#t("hours.own_proposal")
        : managerName
          ? this.#t("hours.named_proposal", { name: managerName })
          : this.#t("hours.manager_proposed");
    const settle = (action: ApprovalDecision) =>
      canSettle(this.personId, this.lookups, item, action);
    const keep = settle("keep") ? facts?.clocked : undefined;
    const take = disputed && settle("approve") ? facts?.worker : undefined;
    const keptHours = keep?.times.length ? approvalChoiceHours(keep, date, take) : "";
    const takenHours = take ? approvalChoiceHours(take, date, keep) : "";
    const edit = disputed
      ? this.#t("hours.propose_other", { name: worker })
      : this.#t("hours.edit");
    const buttonName = (action: string) =>
      this.dashboard ? action + ": " + name + ", " + this.#shortDate(date) : nothing;
    const decline = this.#t("hours.decline") + (this.dashboard ? "…" : "");
    const editHref = this.requestEditHref?.(item, date);
    return html`<article data-approval=${"hours-" + item.id} ?data-disputed=${disputed}>
      <header>
        ${this.dashboard ? html`<h3 data-approval-name tabindex="-1">${name}</h3>` : html`<strong data-approval-name>${name}</strong>`}
        <time datetime=${date}>${this.#shortDate(date)}</time>
      </header>
      ${disputed && this.dashboard ? html`<wt-lozenge tone="warning" wrap>${this.#t("hours.disputed")}</wt-lozenge>` : nothing}
      <dl class="details">
        ${disputed ? clocked : nothing}
        ${detailRow(disputed ? proposed : this.#t("hours.asks_for"), html`${approvalLines(this.locale, facts?.requested, date, disputed ? "dispute" : "asked")}${unlinked.map((change) => html`<p>${this.#t("attendance.time")} ${shortAttendanceLabel(storedAttendanceTime(change.at, change.offsetMinutes), date)}</p>`)}${disputed ? quoted(item.reason) : nothing}`)}
        ${item.tipDepartmentNames?.length ? detailRow(this.#t("hours.department"), item.tipDepartmentNames.join(", ")) : nothing}
        ${disputed ? detailRow(this.#t("hours.dispute_worker_says", { name: worker }), html`${facts?.worker ? approvalLines(this.locale, facts.worker, date, "dispute") : nothing}${reply ? quoted(reply) : nothing}`) : clocked}
        ${detailRow(this.#t("hours.rota"), facts?.rota.length ? facts.rota.map((shift) => html`<p>${rotaRangeLabel(shift, date)}</p>`) : this.#t("hours.no_shift"))}
      </dl>
      ${disputed ? nothing : quoted(item.reason)}
      ${!disputed && !item.readyToApply && this.incompatibleTimes ? html`<p>${this.incompatibleTimes}</p>` : nothing}
      <div class="actions">
        ${keep ? html`<wt-button .loading=${this.decision?.action === "keep" && this.decision.id === "hours-" + item.id} aria-label=${buttonName(keptHours ? this.#t("hours.keep_clocked", { hours: keptHours }) : this.#t("hours.count_none"))} variant="secondary" .disabled=${blocked} @click=${(event: Event) => this.#emit(event, "hours-approval-settle", { item, action: "keep" })}>${keep.times.length ? approvalChoiceLabel(this.#t("hours.keep_clocked"), keptHours) : this.#t("hours.count_none")}</wt-button>` : nothing}
        ${take || (!disputed && settle("approve")) ? html`<wt-button .loading=${this.decision?.action === "approve" && this.decision.id === "hours-" + item.id} aria-label=${buttonName(take ? this.#t("hours.take_worker_time", { name: worker, hours: takenHours }) : this.#t("hours.approve"))} data-approve-request variant=${blocked || disputed ? "secondary" : "primary"} .disabled=${blocked} @click=${(event: Event) => this.#emit(event, "hours-approval-settle", { item, action: "approve" })}>${take ? approvalChoiceLabel(this.#t("hours.take_worker_time", { name: worker }), takenHours) : this.#t("hours.approve")}</wt-button>` : nothing}
        ${
          canEdit(this.personId, item)
            ? html`<wt-button
                variant="secondary"
                .disabled=${blocked}
                aria-label=${buttonName(edit.replace(/…$/, ""))}
                .href=${editHref}
                ?data-own-click=${!!editHref}
                @click=${(event: MouseEvent) => {
                  if (editHref && leftToBrowser(event)) return;
                  if (editHref) event.preventDefault();
                  this.#emit(event, "hours-approval-edit", {
                    personId: item.personId,
                    date,
                    item,
                  } satisfies ApprovalEdit);
                }}
                >${edit}</wt-button
              >`
            : nothing
        }
        ${settle("decline") ? html`<wt-button aria-label=${buttonName(this.#t("hours.decline"))} .loading=${this.decision?.action === "decline" && this.decision.id === "hours-" + item.id} variant="secondary" .disabled=${blocked} @click=${(event: Event) => this.#emit(event, "hours-approval-settle", { item, action: "decline" })}>${decline}</wt-button>` : nothing}
      </div>
    </article>`;
  }

  #finishedDay(day: FinishedAttendanceDay, blocked: boolean) {
    const clock = (time: FinishedAttendanceDay["times"][number]) =>
      shortAttendanceLabel(storedAttendanceTime(time.at, time.offsetMinutes), day.date);
    const starts = day.times.filter((time) => time.kind === "in");
    const ends = day.times.filter((time) => time.kind === "out");
    const notes = [
      day.breakMinutes ? this.#t("hours.break_minutes", { minutes: String(day.breakMinutes) }) : "",
      ends.some((time) => time.automatic) ? this.#t("hours.automatic_out") : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const minutes = day.workedMinutes;
    const difference = day.reviewDifferenceMinutes;
    const facts = html`
      <strong data-approval-name tabindex=${this.dashboard ? "-1" : nothing}
        >${this.#name(day.personId)}</strong
      >
      <span>
        <time datetime=${day.date}>${this.#shortDate(day.date)}</time>${starts.map(
          (start, i) =>
            html` ·
              <span class="time-range">${formatTimeRange(clock(start), clock(ends[i]!))}</span>`,
        )}
        ${notes ? html`<small class="muted">${notes}</small>` : nothing}
        ${reviewMark(this.locale, difference)}
      </span>
      ${
        minutes === undefined
          ? nothing
          : html`<strong data-worked>
              <span aria-hidden="true">${formatDayLength(minutes)}</span>
              <span class="spoken-duration"
                >${formatDuration(minutes * 60_000, this.locale, "minute")}</span
              >
            </strong>`
      }
    `;
    const href = this.finishedDayHref?.(day);
    return html`<li data-approval=${"day-" + day.personId + "-" + day.date}>
      ${
        day.personId === this.personId &&
        (difference === undefined || !canApproveDay(this.personId, this.lookups, day.personId))
          ? html`<div class="day-facts">${facts}</div>`
          : html`<wt-button
              class="day-facts"
              data-edit-day
              ?data-own-click=${!!href}
              variant="ghost"
              .href=${href}
              .disabled=${blocked}
              @click=${(event: MouseEvent) => {
                if (href && leftToBrowser(event)) return;
                if (href) event.preventDefault();
                this.#emit(event, "hours-approval-edit", {
                  personId: day.personId,
                  date: day.date,
                } satisfies ApprovalEdit);
              }}
              ><span class="spoken-duration"
                >${difference === undefined ? this.#t("hours.edit") : nothing}</span
              >${facts}${
                this.dashboard
                  ? rowLinkChevron()
                  : html`<wt-icon name="chevron-right" aria-hidden="true"></wt-icon>`
              }</wt-button
            >`
      }
      ${
        canApproveDay(this.personId, this.lookups, day.personId)
          ? nothing
          : html`<p class="muted">${this.#t("hours.cannot_approve_own")}</p>`
      }
    </li>`;
  }

  /** `noticeRetries`: the failed-read notice already offers the same read again. */
  #recovery(noticeRetries: boolean) {
    if (this.recovery === "retry")
      return html`${
          // The till holds a command as unanswered while it is still being sent, so only the
          // dashboard, which marks it after reading its receipt, says no response was recorded.
          this.dashboard
            ? html`<p role="status">${this.#t("attendance.retry_response_message")}</p>`
            : nothing
        }
        <wt-button
          data-retry-command
          variant="secondary"
          .disabled=${this.busy}
          @click=${(event: Event) => this.#emit(event, "retry-attendance-command")}
          >${this.#t("attendance.retry_response")}</wt-button
        >`;
    if (this.recovery === "uncertain")
      return html`<p role="status">${this.#t("attendance.uncertain")}</p>
        ${
          noticeRetries
            ? nothing
            : html`<wt-button
                data-retry-read
                variant="secondary"
                .disabled=${this.busy}
                @click=${(event: Event) => this.#retryRead(event)}
                >${this.#t("attendance.retry_read")}</wt-button
              >`
        }`;
    return nothing;
  }

  protected renderActionError() {
    return this.actionError ? html`<p role="alert">${this.actionError}</p>` : nothing;
  }

  override render(): TemplateResult | typeof nothing {
    this.#names = new Map(
      this.lookups?.people.map(({ personId, displayName }) => [personId, displayName]),
    );
    const { items = [], finishedDays: days = [] } = this.queue ?? {};
    const finishedDays = [...days].sort(
      (a, b) =>
        Number(a.reviewDifferenceMinutes === undefined) -
          Number(b.reviewDifferenceMinutes === undefined) ||
        (this.dashboard || a.reviewDifferenceMinutes !== undefined
          ? a.date.localeCompare(b.date)
          : 0),
    );
    const asked = items.filter((item) => item.status === "waiting-manager");
    const disputed = items.filter((item) => item.status === "disputed");
    if (this.dashboard) {
      asked.push(...disputed);
      asked.sort((a, b) => workerDate(a).localeCompare(workerDate(b)));
    }
    const eligible = finishedDays.filter((day) =>
      canApproveDay(this.personId, this.lookups, day.personId),
    );
    const batch = eligible.filter((day) => day.reviewDifferenceMinutes === undefined);
    const batchLabel =
      batch.length === eligible.length
        ? batch.length === 1
          ? "hours.approve"
          : "hours.approve_all"
        : batch.length === 1
          ? "hours.approve_other_one"
          : "hours.approve_others";
    const blocked = this.busy || this.reading || this.recovery !== null;
    const flagged = finishedDays.filter((day) => day.reviewDifferenceMinutes !== undefined);
    const mixed = flagged.length > 0 && batch.length > 0;
    const approve = batch.length
      ? html`<wt-button
          .loading=${this.decision?.action === "all"}
          data-approve-all
          variant="ghost"
          .disabled=${blocked || this.readError !== ""}
          @click=${(event: Event) => this.#emit(event, "hours-approval-approve-days", { days: batch })}
          >${this.#t(batchLabel, { count: String(batch.length) })}</wt-button
        >`
      : nothing;
    const list = (group: FinishedAttendanceDay[]) =>
      html`<ul class="finished" role="list">
        ${repeat(
          group,
          (day) => day.personId + "-" + day.date,
          (day) => this.#finishedDay(day, blocked),
        )}
      </ul>`;
    const empty = !asked.length && !disputed.length && !finishedDays.length;
    const atHours = this.refusalTarget === "hours" && asked.length > 0;
    const atFinished = this.refusalTarget === "finished" && finishedDays.length > 0;
    const rowRefusal = this.dashboard ? html`<slot name="row-refusal"></slot>` : nothing;
    return html`<div class="list" aria-busy=${this.reading}>
      ${!atHours && !atFinished ? rowRefusal : nothing}
      ${
        this.firstRead === "quiet"
          ? nothing
          : html`<div
              class="first-content-read"
              role=${this.dashboard ? nothing : "status"}
              aria-label=${this.dashboard ? nothing : this.#t("hours.approvals_reading")}
            >
              ${listReadShapes()} ${firstReadNotice(this.firstRead, readStateCopy(this.locale))}
            </div>`
      }
      ${
        this.readError
          ? firstReadNotice(
              this.readUnreachable ? "unreachable" : { failed: this.readError },
              readStateCopy(this.locale),
              this.retryRead ?? (() => this.#emit(null, "retry-attendance")),
              true,
              this.busy,
            )
          : nothing
      }
      ${this.renderActionError()} ${this.#recovery(this.readError !== "")}
      ${
        asked.length
          ? html`<section aria-labelledby="asked">
              <header>
                ${this.dashboard ? approvalHeading("asked", this.dashboardHours, requestCount(this.personId, this.lookups, asked)) : html`<h2 id="asked">${this.#t("hours.asked")} · ${asked.length}</h2>`}
                ${atHours ? rowRefusal : nothing}
              </header>
              ${repeat(
                asked,
                (item) => item.id,
                (item) => this.#item(item, blocked),
              )}
            </section>`
          : nothing
      }
      ${
        !this.dashboard && disputed.length
          ? html`<section aria-labelledby="disputed">
              <header>
                <h2 id="disputed">${this.#t("hours.disputed")} · ${disputed.length}</h2>
              </header>
              ${disputed.map((item) => this.#item(item, blocked))}
            </section>`
          : nothing
      }
      ${this.dashboard ? html`<slot name="schedule"></slot>` : nothing}
      ${
        this.dashboard && this.queue && empty && this.dashboardEmpty
          ? html`<wt-card>${emptyReadMessage(this.dashboardEmpty)}</wt-card>`
          : nothing
      }
      ${
        this.queue && (!this.dashboard || finishedDays.length)
          ? html`<section data-finished-days aria-labelledby="finished">
              <header>
                ${this.dashboard ? approvalHeading("finished", this.#t("hours.finished"), eligible.length) : html`<h2 id="finished">${this.#t("hours.finished")} · ${finishedDays.length}</h2>`}
                ${atFinished ? rowRefusal : nothing} ${mixed ? nothing : approve}
              </header>
              ${empty ? emptyReadMessage(this.#t("hours.no_approvals")) : nothing}
              ${list(mixed ? flagged : finishedDays)}
              ${mixed ? html`${approve}${list(finishedDays.slice(flagged.length))}` : nothing}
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
