import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import { formatScheduledShift } from "@waitron/dashboard-modules";
import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, pageTitleStyles } from "@waitron/ui";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { formatDateRange } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { absenceKindName } from "../i18n/domain.js";
import type { DashboardApi } from "../api/client.js";
import type { PendingAbsence, PendingSwap } from "../api/staff-api.js";
import { personNameMap, resolvePersonName } from "../person-utils.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";

type QueueRead = "listPendingSwaps" | "listPendingAbsences";
type ApprovalsRead = "listStaff" | QueueRead;

const QUEUE_READS: readonly QueueRead[] = ["listPendingSwaps", "listPendingAbsences"];
const ALL_READS: readonly ApprovalsRead[] = ["listStaff", ...QUEUE_READS];

function shiftLabel(shift: PendingSwap["fromShift"]): TemplateResult {
  const { date, timeRange } = formatScheduledShift(shift, currentLocale());
  return html`<span class="shift-part">${date}</span> <span class="shift-part">${timeRange}</span>`;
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
    FirstListRead.styles,
    ListRefusalActions.styles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
    css`
      :host {
        display: block;
      }
      h1 {
        margin: 0 0 var(--wt-space-4);
        color: var(--wt-color-text);
      }
      h2 {
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text);
      }
      .load-error {
        margin-block-end: var(--wt-space-4);
      }
      .queues {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-5);
      }
      .queue {
        flex: 1 1 var(--wt-approvals-queue-basis);
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
        padding: var(--wt-space-2) 0;
        border-bottom: 1px solid var(--wt-color-border);
        color: var(--wt-color-text);
      }
      .actions {
        display: flex;
        gap: var(--wt-space-2);
      }
      .swap {
        flex-wrap: wrap;
      }
      .swap > :first-child {
        flex: 1 1 min-content;
      }
      .shift-part {
        white-space: nowrap;
      }
      .muted {
        color: var(--wt-color-text-muted);
      }
      .swap .muted {
        font-size: var(--wt-font-size-sm);
      }
      .affected {
        margin-block-start: var(--wt-space-1);
      }
      .affected li {
        display: block;
        padding: 0;
        border: 0;
        color: inherit;
      }
      .swap-pause {
        max-inline-size: 45%;
      }
    `,
  ];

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
  #refusedQueue?: QueueRead;
  readonly #listRefusals = new ListRefusalActions(this, ".queues", () => {
    this.errorKey = null;
  });
  @state() private busy = false;
  #names = new Map<string, string>();
  @state() private staffLoaded = false;

  readonly #reads: Record<ApprovalsRead, () => Promise<void>> = {
    listStaff: () =>
      this.#queries.watch("listStaff", [], (value) => {
        this.#names = personNameMap(value);
        this.staffLoaded = true;
        this.requestUpdate();
      }),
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
      (!this.staffLoaded && !this.#queries.failing("listStaff")) ||
      (this.swaps === null && !this.#queries.failing("listPendingSwaps")) ||
      (this.absences === null && !this.#queries.failing("listPendingAbsences"))
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.errorKey = null;
    void this.#read(ALL_READS);
  }

  /** Never rejects: the queries hold each failure. */
  #read(names: readonly ApprovalsRead[]): Promise<unknown> {
    return Promise.allSettled(names.map((name) => this.#reads[name]()));
  }

  /** After a decision: ends at the first failure, so once one queue fails the other's read no longer
   * holds the buttons. Never rejects: the queries hold each failure. */
  async #readQueuesAgain(): Promise<void> {
    await Promise.all(QUEUE_READS.map((name) => this.#reads[name]())).catch(() => undefined);
  }

  #name(personId: string): string {
    return resolvePersonName(this.#names, personId);
  }

  async #decideSwap(swapId: string, decision: "approved" | "rejected"): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.errorKey = null;
    try {
      await this.api.decideSwap(swapId, decision);
      await this.#readQueuesAgain();
    } catch (error) {
      this.#refusedQueue = "listPendingSwaps";
      this.errorKey = codeOf(error);
    } finally {
      this.busy = false;
    }
  }

  async #decideAbsence(a: PendingAbsence, decision: "approved" | "rejected"): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.errorKey = null;
    try {
      if (decision === "approved") await this.api.decideAbsence(a.id, decision, a.preview);
      else await this.api.decideAbsence(a.id, decision);
      await this.#readQueuesAgain();
    } catch (error) {
      this.#refusedQueue = "listPendingAbsences";
      this.errorKey = codeOf(error);
      if (this.errorKey === "absence.shifts_changed") await this.#read(["listPendingAbsences"]);
    } finally {
      this.busy = false;
    }
  }

  /** One panel for the names' failed read and for every queue that could not reach the box. */
  #renderPagePanel(): TemplateResult | typeof nothing {
    const failed = ALL_READS.flatMap((name) => {
      const failure = this.#queries.failure(name);
      return failure && (name === "listStaff" || isUnreachableReadError(failure.error))
        ? [{ name, error: failure.error }]
        : [];
    });
    if (failed.length === 0) return nothing;
    const shown = failed.find(({ error }) => isUnreachableReadError(error)) ?? failed[0]!;
    return html`<div class="load-error" data-test="read-error">
      ${dashboardReadNotice(
        shown.error,
        () => this.#read(failed.map(({ name }) => name)),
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

  #renderEmpty(
    name: QueueRead,
    message: StringKey,
    testId: string,
  ): TemplateResult | typeof nothing {
    if (this.#queries.failing(name) || this.#queries.failing("listStaff")) return nothing;
    return html`<wt-card data-test=${testId}>${emptyReadMessage(t(message))}</wt-card>`;
  }

  override render(): TemplateResult {
    return html`
      <h1>${t("approvals.title")}</h1>
      ${
        this.#waiting
          ? this.#firstRead.render("approvals-loading")
          : html`${this.#renderPagePanel()}${this.#renderQueues()}`
      }
    `;
  }

  #renderQueues(): TemplateResult {
    const swaps = (this.staffLoaded && this.swaps) || [];
    const absences = (this.staffLoaded && this.absences) || [];
    return html`
      <div class="queues">
        <section class="queue" aria-labelledby="swaps-h">
          <h2 id="swaps-h">${t("approvals.swaps_title")}</h2>
          ${this.#renderQueuePanel("listPendingSwaps", "approvals.swaps_failed", "swaps-read-error")}
          ${this.#listRefusals.render(this.#refusedQueue === "listPendingSwaps" && this.errorKey ? codeMessage(this.errorKey) : null, t("action.close"))}
          ${
            swaps.length === 0
              ? this.#renderEmpty("listPendingSwaps", "approvals.none_swaps", "no-swaps")
              : html`<ul>
                  ${swaps.map(
                    (s) =>
                      html`<li class="swap" data-test=${`swap-${s.id}`}>
                        <span>
                          ${this.#name(s.requestedByPersonId)} → ${this.#name(s.toPersonId)}
                          <br />
                          <span class="muted">${shiftLabel(s.fromShift)}</span>
                          ${
                            s.toShift
                              ? html`<br /><span class="muted">
                                    ${t("approvals.return_shift")}: ${shiftLabel(s.toShift)}
                                  </span>`
                              : nothing
                          }
                        </span>
                        ${
                          s.paused
                            ? html`<span class="muted swap-pause"
                                >${codeMessage("swap.shift_unavailable")}</span
                              >`
                            : html`<span class="actions">
                                <wt-button
                                  variant="primary"
                                  data-test=${`approve-swap-${s.id}`}
                                  ?disabled=${this.busy}
                                  @click=${() => void this.#decideSwap(s.id, "approved")}
                                  >${t("approvals.approve")}</wt-button
                                >
                                <wt-button
                                  variant="secondary"
                                  data-test=${`reject-swap-${s.id}`}
                                  ?disabled=${this.busy}
                                  @click=${() => void this.#decideSwap(s.id, "rejected")}
                                  >${t("approvals.reject")}</wt-button
                                >
                              </span>`
                        }
                      </li>`,
                  )}
                </ul>`
          }
        </section>
        <section class="queue" aria-labelledby="absences-h">
          <h2 id="absences-h">${t("approvals.absences_title")}</h2>
          ${this.#renderQueuePanel("listPendingAbsences", "approvals.absences_failed", "absences-read-error")}
          ${this.#listRefusals.render(this.#refusedQueue === "listPendingAbsences" && this.errorKey ? codeMessage(this.errorKey) : null, t("action.close"))}
          ${
            absences.length === 0
              ? this.#renderEmpty("listPendingAbsences", "approvals.none_absences", "no-absences")
              : html`<ul>
                  ${absences.map(
                    (a) =>
                      html`<li class="swap" data-test=${`absence-${a.id}`}>
                        <div>
                          ${phoneRowJoined(
                            [
                              this.#name(a.personId),
                              absenceKindName(a.kind),
                              html`<span class="shift-part"
                                >${formatDateRange(a.startsOn, a.endsOn, currentLocale())}</span
                              >`,
                            ],
                            " · ",
                          )}
                          ${absenceShifts(a.preview, "remove")}${absenceShifts(a.preview, "keep")}
                        </div>
                        <span class="actions">
                          <wt-button
                            variant="primary"
                            data-test=${`approve-absence-${a.id}`}
                            ?disabled=${this.busy}
                            @click=${() => void this.#decideAbsence(a, "approved")}
                            >${t("approvals.approve")}</wt-button
                          >
                          <wt-button
                            variant="secondary"
                            data-test=${`reject-absence-${a.id}`}
                            ?disabled=${this.busy}
                            @click=${() => void this.#decideAbsence(a, "rejected")}
                            >${t("approvals.reject")}</wt-button
                          >
                        </span>
                      </li>`,
                  )}
                </ul>`
          }
        </section>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-approvals-screen": ApprovalsScreen;
  }
}
