import { repeat } from "lit/directives/repeat.js";
import { pageToast, pageToastStyles, syncPageToast } from "../widgets/page-toast.js";
import { ApprovalDecline, declineTime } from "./approval-decline.js";
import { ApprovalCards } from "./approval-cards.js";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import { formatScheduledShift } from "@waitron/dashboard-modules";
import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, fitButtonRow, pageTitleStyles } from "@waitron/ui";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { formatDateRange } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import {
  approvalHeading,
  approvalStyles,
  firstName,
  hoursText,
} from "@waitron/dashboard-modules/hours-ui";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { absenceKindName } from "../i18n/domain.js";
import type { DashboardApi } from "../api/client.js";
import type { HolidayBalance, PendingAbsence, PendingSwap } from "../api/staff-api.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";

type QueueRead = "listPendingSwaps" | "listPendingAbsences";
const QUEUE_READS: readonly QueueRead[] = ["listPendingSwaps", "listPendingAbsences"];
function shiftLabel(shift: PendingSwap["fromShift"]): TemplateResult {
  const { date, timeRange } = formatScheduledShift(shift, currentLocale());
  return html`<span class="shift-part">${date}</span> <span class="shift-part">${timeRange}</span>`;
}

function holidayLine(balance: HolidayBalance, several: boolean, next?: HolidayBalance) {
  const { contract, year } = balance;
  const prefix = contract
    ? formatDateRange(contract.startsOn, contract.ending ?? contract.startsOn, currentLocale()) +
      (contract.ending ? " · " : " – … · ")
    : several && ("unknown" in balance || balance.left >= 0)
      ? year + " · "
      : "";
  const left = balance.left;
  const days = Math.abs(left ?? 0);
  const number = days === 1 ? "one" : "many";
  const remaining =
    left !== undefined && left >= 0
      ? html`<p>${prefix}${fill(`approvals.holiday_left_${number}`, { days: String(days) })}</p>`
      : nothing;
  if ("unknown" in balance) {
    if (
      next &&
      "unknown" in next &&
      next.unknown === balance.unknown &&
      next.countFrom === balance.countFrom
    )
      return remaining;
    return html`${remaining}
      <p class="muted">
        ${balance.contract ? prefix : ""}${fill("approvals.holiday_unknown", {
          year: String(balance.unknown),
          date: formatDateRange(balance.countFrom, balance.countFrom, currentLocale()),
        })}
      </p>`;
  }
  if (balance.left >= 0) return remaining;
  const excess = fill(`approvals.holiday_over_${number}`, {
    days: String(days),
    allowance: String(balance.allowance),
    year: String(year),
  });
  const carried = balance.carried?.map((row) =>
    fill("approvals.holiday_carried", { days: String(row.days), year: String(row.year) }),
  );
  return html`<p>${prefix}${[excess, ...(carried ?? [])].join(", ")}</p>`;
}

function absenceShifts(preview: PendingAbsence["preview"], group: "remove" | "keep") {
  const shifts = preview[group];
  if (!shifts.length) return nothing;
  const label = t(`approvals.${group}_${shifts.length === 1 ? "one" : "many"}`);
  return html`<div class="muted affected">
    ${label}
    <ul>
      ${shifts.map((shift) => html`<li>${shiftLabel(shift)}</li>`)}
    </ul>
  </div>`;
}

@customElement("dashboard-approvals-screen")
export class ApprovalsScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    pageToastStyles,
    FirstListRead.styles,
    ListRefusalActions.styles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
    approvalStyles,
    css`
      :host {
        display: block;
        max-inline-size: 760px;
      }
      :host([hidden]) {
        display: none;
      }
      wt-modal::part(description) {
        white-space: pre-line;
      }
      h1 {
        margin: 0 0 var(--wt-space-5);
        color: var(--wt-color-text);
      }
      .load-error {
        margin-block-end: var(--wt-space-4);
      }
      .queues {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-5);
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .queue,
      .queue > ul {
        display: grid;
        min-inline-size: 0;
      }
      .queue > :not(.list-refusal) + *,
      .queue > ul > li + li {
        margin-block-start: var(--wt-space-3);
      }
      .queues {
        container: approvals / inline-size;
      }
      header {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: baseline;
        gap: var(--wt-space-3);
      }
      h3,
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      h3 {
        text-wrap: pretty;
      }
      time,
      .shift-part {
        font-variant-numeric: tabular-nums;
      }
      .shift-part {
        white-space: nowrap;
      }
      .part + .part {
        margin-block-start: var(--wt-space-2);
        padding-block-start: var(--wt-space-3);
        border-block-start: 1px solid var(--wt-color-border);
      }
      .holidays p + p,
      .when {
        margin-block-start: var(--wt-space-1);
      }
      .quote {
        margin-block-start: calc(-1 * var(--wt-space-2));
      }
      .muted,
      time {
        color: var(--wt-color-text-muted);
      }
      .when {
        font-size: var(--wt-font-size-md);
      }
      .affected {
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];

  @property({ type: Boolean }) embedded = false;
  @property({ attribute: false }) api!: DashboardApi;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => undefined,
  );

  /** Null until the queue's first answer. */
  @state() private swaps: PendingSwap[] | null = null;
  @state() private absences: PendingAbsence[] | null = null;
  /** Why a decision was refused; a failed read is held by the queries. */
  @state() private errorKey: string | null = null;
  @state() private warning = "";
  #goneSwap?: PendingSwap;
  #refusedQueue?: QueueRead;
  readonly #listRefusals = new ListRefusalActions(this, ".queues", () => {
    this.errorKey = null;
    this.warning = "";
  });
  readonly #cards = new ApprovalCards();
  @property({ type: Boolean }) hoursLoading = false;
  @property({ type: Boolean }) hoursBusy = false;
  @state() deciding?: { id: string; decision: "approved" | "rejected" };
  get busy() {
    return this.hoursBusy || !!this.deciding;
  }
  readonly #reads: Record<QueueRead, () => Promise<void>> = {
    listPendingSwaps: () =>
      this.#queries.watch("listPendingSwaps", [], (value) => {
        this.swaps = value;
      }),
    listPendingAbsences: () =>
      this.#queries.watch("listPendingAbsences", [], (value) => {
        this.absences = value;
      }),
  };

  readonly #firstRead = new FirstListRead(this, () => this.#waiting);

  get #waiting(): boolean {
    return (
      (this.swaps === null && !this.#queries.failing("listPendingSwaps")) ||
      (this.absences === null && !this.#queries.failing("listPendingAbsences"))
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.errorKey = null;
    this.warning = "";
    void this.#read(QUEUE_READS);
  }

  /** Never rejects: the queries hold each failure. */
  #read(names: readonly QueueRead[]): Promise<unknown> {
    return Promise.allSettled(names.map((name) => this.#reads[name]()));
  }

  /** After a decision: ends at the first failure, so once one queue fails the other's read no longer
   * holds the buttons. Never rejects: the queries hold each failure. */
  async #readQueuesAgain(): Promise<void> {
    await Promise.all(QUEUE_READS.map((name) => this.#reads[name]())).catch(() => undefined);
  }

  #announce(message: string) {
    if (this.embedded)
      this.dispatchEvent(new CustomEvent("schedule-saved", { detail: message, bubbles: true }));
    else this.message = message;
  }

  #firstDecision(
    error: unknown,
    item: PendingSwap | PendingAbsence,
    attempted: "approved" | "rejected",
  ) {
    const swap = "requester" in item;
    if (codeOf(error) !== (swap ? "swap.not_decidable" : "absence.not_found")) return false;
    const { displayName: manager, decision } = (paramsOf(error) ?? {}) as {
      displayName?: unknown;
      decision?: unknown;
    };
    if (
      typeof manager !== "string" ||
      !manager ||
      (decision !== "approved" && decision !== "rejected")
    )
      return false;
    const message = swap
      ? fill(
          decision === "approved"
            ? "approvals.swap_already_approved"
            : "approvals.swap_already_declined",
          {
            manager,
            swap: fill("approvals.instead", { a: item.offeredTo, b: item.requester }),
          },
        )
      : fill(
          decision === "approved"
            ? "approvals.absence_already_approved"
            : "approvals.absence_already_declined",
          {
            manager,
            name: item.displayName,
            days: formatDateRange(item.startsOn, item.endsOn, currentLocale()),
          },
        );
    this.#decline.resolved();
    if (swap) this.swaps = this.swaps!.filter((s) => s.id !== item.id);
    else this.absences = this.absences!.filter((a) => a.id !== item.id);
    if (decision === attempted) this.#announce(message);
    else {
      this.warning = message;
      void this.updateComplete.then(() => {
        const heading =
          this.renderRoot.querySelector<HTMLElement>(swap ? "#swaps-h" : "#absences-h") ??
          (this.embedded ? this.parentElement?.shadowRoot : this.shadowRoot)?.querySelector("h1");
        if (heading) {
          heading.tabIndex = -1;
          heading.focus();
        }
      });
    }
    return true;
  }

  get pageWarning() {
    return (this.#refusedQueue === "listPendingSwaps" ? this.swaps : this.absences)?.length
      ? ""
      : this.warning;
  }

  dismissWarning() {
    this.warning = "";
  }

  #queueMessage(queue: QueueRead) {
    if (this.#refusedQueue !== queue) return nothing;
    const gone = this.errorKey === "swap.not_found" && this.#goneSwap;
    const refusal = gone
      ? fill("approvals.swap_gone", {
          swap: fill("approvals.instead", { a: gone.offeredTo, b: gone.requester }),
          day: formatScheduledShift(gone.fromShift, currentLocale()).date,
        })
      : this.errorKey && codeMessage(this.errorKey);
    return this.#listRefusals.render(
      this.warning || refusal,
      t("action.close"),
      undefined,
      true,
      this.warning ? "warning" : "error",
    );
  }

  async #decideSwap(
    s: PendingSwap,
    decision: "approved" | "rejected",
    reason?: string,
  ): Promise<void> {
    if (this.busy) return;
    this.#announce("");
    this.deciding = { decision, id: "swap-" + s.id };
    this.errorKey = null;
    this.warning = "";
    try {
      if (reason) await this.api.decideSwap(s.id, decision, reason);
      else await this.api.decideSwap(s.id, decision);
      this.#announce(
        fill(decision === "approved" ? "approvals.swap_approved" : "approvals.swap_declined", {
          swap: fill("approvals.instead", { a: s.offeredTo, b: s.requester }),
        }),
      );
      this.#decline.resolved();
      await this.#readQueuesAgain();
    } catch (error) {
      this.#refusedQueue = "listPendingSwaps";
      if (this.#firstDecision(error, s, decision)) return;
      const code = codeOf(error);
      if (code === "swap.not_found") {
        this.#goneSwap = s;
        this.swaps = this.swaps!.filter((row) => row.id !== s.id);
      } else if (this.#decline.refuse(codeMessage(code))) return;
      this.errorKey = code;
    } finally {
      this.deciding = undefined;
    }
  }

  async #decideAbsence(
    a: PendingAbsence,
    decision: "approved" | "rejected",
    reason?: string,
  ): Promise<void> {
    if (this.busy) return;
    this.#announce("");
    this.deciding = { decision, id: "absence-" + a.id };
    this.errorKey = null;
    this.warning = "";
    try {
      if (decision === "approved") await this.api.decideAbsence(a.id, decision, a.preview);
      else if (reason) await this.api.decideAbsence(a.id, decision, undefined, reason);
      else await this.api.decideAbsence(a.id, decision);
      this.#announce(
        fill(
          decision === "approved" ? "approvals.absence_approved" : "approvals.absence_declined",
          { name: a.displayName, days: formatDateRange(a.startsOn, a.endsOn, currentLocale()) },
        ),
      );
      this.#decline.resolved();
      await this.#readQueuesAgain();
    } catch (error) {
      this.#refusedQueue = "listPendingAbsences";
      if (this.#firstDecision(error, a, decision)) return;
      const code = codeOf(error);
      if (code !== "absence.not_found" && this.#decline.refuse(codeMessage(code))) return;
      this.errorKey = code;
      if (this.errorKey === "absence.shifts_changed") await this.#read(["listPendingAbsences"]);
    } finally {
      this.deciding = undefined;
    }
  }

  @state() private message = "";
  override updated() {
    syncPageToast(this.renderRoot.querySelector("wt-toast.page-toast"));
    if (!this.embedded)
      this.#cards.sync(this.shadowRoot!, this.shadowRoot, null, this.deciding?.id);
    this.hidden = this.embedded && this.empty && !this.renderRoot.querySelector("wt-modal");
    if (this.embedded) this.dispatchEvent(new Event("schedule-read", { bubbles: true }));
  }

  get empty() {
    return (
      this.swaps?.length === 0 &&
      this.absences?.length === 0 &&
      !this.errorKey &&
      !QUEUE_READS.some((name) => this.#queries.failing(name))
    );
  }

  get unreachable() {
    return QUEUE_READS.flatMap((name) => {
      const failure = this.#queries.failure(name);
      return failure && isUnreachableReadError(failure.error)
        ? [{ name, error: failure.error }]
        : [];
    });
  }

  retryUnreachable() {
    return this.#read(this.unreachable.map(({ name }) => name));
  }

  #renderPagePanel(): TemplateResult | typeof nothing {
    if (this.embedded) return nothing;
    const failed = this.unreachable;
    if (failed.length === 0) return nothing;
    return html`<div class="load-error" data-test="read-error">
      ${dashboardReadNotice(
        failed[0]!.error,
        () => this.retryUnreachable(),
        t("approvals.load_failed"),
      )}
    </div>`;
  }

  /** The queue's panel when its read failed for its own reason. */
  #renderQueuePanel(
    name: QueueRead,
    subject: StringKey,
    testId: string,
  ): TemplateResult | typeof nothing {
    const failure = this.#queries.failure(name);
    if (!failure || isUnreachableReadError(failure.error)) return nothing;
    return html`<div data-test=${testId}>
      ${dashboardReadNotice(failure.error, () => this.#read([name]), t(subject))}
    </div>`;
  }

  override render(): TemplateResult {
    return html`
      ${
        this.embedded
          ? nothing
          : pageToast(!!this.message, this.message, () => {
              this.message = "";
            })
      }
      ${this.#decline.render()}
      ${this.embedded ? nothing : html`<h1 tabindex="-1">${t("approvals.title")}</h1>`}
      ${this.embedded ? nothing : this.#listRefusals.render(this.pageWarning, t("action.close"), undefined, true, "warning")}
      ${
        this.#waiting
          ? this.hoursLoading
            ? nothing
            : this.#firstRead.render("approvals-loading")
          : html`${this.#renderPagePanel()}${this.#renderQueues()}`
      }
    `;
  }

  readonly #decline = new ApprovalDecline(this);

  #actions(
    id: string,
    label: string,
    heading: string,
    description: string,
    reasonLabel: string,
    decide: (decision: "approved" | "rejected", reason?: string) => Promise<void>,
  ) {
    return html`<div class="actions button-row" ${fitButtonRow()}>
      <wt-button
        variant="secondary"
        data-test=${"reject-" + id}
        aria-label=${t("approvals.decline").replace(/…$/, "") + ": " + label}
        .loading=${this.deciding?.id === id && this.deciding.decision === "rejected"}
        @click=${() => {
          if (!this.busy)
            this.#decline.ask(id, heading, description, reasonLabel, (reason) =>
              decide("rejected", reason),
            );
        }}
        >${t("approvals.decline")}</wt-button
      >
      <wt-button
        variant="primary"
        data-test=${"approve-" + id}
        aria-label=${t("approvals.approve") + ": " + label}
        .loading=${this.deciding?.id === id && this.deciding.decision === "approved"}
        @click=${() => void decide("approved")}
        >${t("approvals.approve")}</wt-button
      >
    </div>`;
  }

  #swap(s: PendingSwap) {
    const name = fill("approvals.instead", { a: s.offeredTo, b: s.requester });
    const first = formatScheduledShift(s.fromShift, currentLocale());
    const back = s.toShift && formatScheduledShift(s.toShift, currentLocale());
    const returning = fill("approvals.instead", { a: s.requester, b: s.offeredTo });
    const part = (title: string, shift: typeof first) =>
      html`<div class="part">
        <header>
          <h3 ?data-approval-name=${shift === first} tabindex=${shift === first ? "-1" : nothing}>
            ${title}
          </h3>
          <time class="shift-part">${shift.date}</time>
        </header>
        <p class="when shift-part">${shift.timeRange}</p>
      </div>`;
    return html`<li data-test=${"swap-" + s.id} data-approval=${"swap-" + s.id}>
      <article>
        <div>${part(name, first)} ${back ? part(returning, back) : nothing}</div>
        ${
          s.paused
            ? html`<span class="muted">${codeMessage("swap.shift_unavailable")}</span>`
            : this.#actions(
                "swap-" + s.id,
                name + ", " + first.date + (back ? " · " + returning + ", " + back.date : ""),
                t("approvals.decline_swap"),
                name +
                  " · " +
                  declineTime(first.date, first.timeRange) +
                  (back ? "\n" + returning + " · " + declineTime(back.date, back.timeRange) : ""),
                fill("approvals.swap_reason", {
                  a: firstName(s.requester),
                  b: firstName(s.offeredTo),
                }),
                (decision, reason) => this.#decideSwap(s, decision, reason),
              )
        }
      </article>
    </li>`;
  }

  #absence(a: PendingAbsence) {
    const range = formatDateRange(a.startsOn, a.endsOn, currentLocale());
    const kind = absenceKindName(a.kind);
    return html`<li data-test=${"absence-" + a.id} data-approval=${"absence-" + a.id}>
      <article>
        <header>
          <h3 data-approval-name tabindex="-1">${a.displayName}</h3>
          <time>${range}</time>
        </header>
        <p>${kind}</p>
        ${a.note ? html`<p class="quote">${hoursText(currentLocale(), "hours.quoted_reason", { reason: a.note })}</p>` : nothing}
        ${
          a.holidayBalances?.length
            ? html`<div class="holidays">
                ${a.holidayBalances.map((balance, i, all) =>
                  holidayLine(balance, all.length > 1, all[i + 1]),
                )}
              </div>`
            : nothing
        }
        ${absenceShifts(a.preview, "remove")}${absenceShifts(a.preview, "keep")}
        ${this.#actions("absence-" + a.id, [a.displayName, kind, range].join(", "), fill("approvals.decline_request", { name: a.displayName }), kind + " · " + range, fill("approvals.reason", { name: firstName(a.displayName) }), (decision, reason) => this.#decideAbsence(a, decision, reason))}
      </article>
    </li>`;
  }

  #renderQueues(): TemplateResult {
    const swaps = [...(this.swaps ?? [])].sort(
      (a, b) => Date.parse(a.fromShift.startsAt) - Date.parse(b.fromShift.startsAt),
    );
    const absences = [...(this.absences ?? [])].sort((a, b) =>
      a.startsOn.localeCompare(b.startsOn),
    );
    const swapsPanel = this.#renderQueuePanel(
      "listPendingSwaps",
      "approvals.swaps_failed",
      "swaps-read-error",
    );
    const absencesPanel = this.#renderQueuePanel(
      "listPendingAbsences",
      "approvals.absences_failed",
      "absences-read-error",
    );
    if (!this.embedded && this.empty) {
      return html`<wt-card>${emptyReadMessage(t("approvals.empty"))}</wt-card>`;
    }
    return html`
      <div class="queues">
        ${
          swaps.length ||
          swapsPanel !== nothing ||
          (this.errorKey && this.#refusedQueue === "listPendingSwaps")
            ? html`<section class="queue" aria-labelledby="swaps-h">
                ${approvalHeading("swaps-h", t("approvals.swaps_title"), swaps.filter((swap) => !swap.paused).length)}
                ${swapsPanel} ${this.#queueMessage("listPendingSwaps")}
                ${
                  swaps.length === 0
                    ? nothing
                    : html`<ul>
                        ${repeat(
                          swaps,
                          (item) => item.id,
                          (item) => this.#swap(item),
                        )}
                      </ul>`
                }
              </section>`
            : nothing
        }
        ${
          absences.length ||
          absencesPanel !== nothing ||
          (this.errorKey && this.#refusedQueue === "listPendingAbsences")
            ? html`<section class="queue" aria-labelledby="absences-h">
                ${approvalHeading("absences-h", t("approvals.absences_title"), absences.length)}
                ${absencesPanel} ${this.#queueMessage("listPendingAbsences")}
                ${
                  absences.length === 0
                    ? nothing
                    : html`<ul>
                        ${repeat(
                          absences,
                          (item) => item.id,
                          (item) => this.#absence(item),
                        )}
                      </ul>`
                }
              </section>`
            : nothing
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-approvals-screen": ApprovalsScreen;
  }
}
