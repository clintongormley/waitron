import { formatScheduledShift } from "@waitron/dashboard-modules";
import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, pageTitleStyles } from "@waitron/ui";
import { formatDateRange } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import { currentLocale, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { absenceKindName } from "../i18n/domain.js";
import type { DashboardApi } from "../api/client.js";
import type { PendingAbsence, PendingSwap } from "../api/staff-api.js";
import { personNameMap, resolvePersonName } from "../person-utils.js";

function shiftLabel(shift: PendingSwap["fromShift"]): TemplateResult {
  const { date, timeRange } = formatScheduledShift(shift, currentLocale());
  return html`<span class="shift-part">${date}</span> <span class="shift-part">${timeRange}</span>`;
}

@customElement("dashboard-approvals-screen")
export class ApprovalsScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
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
      .swap-pause {
        max-inline-size: 45%;
      }
      .error {
        color: var(--wt-color-danger);
        margin-top: var(--wt-space-3);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => this.#showReadError(error),
    () => {
      if (this.#readErrorShown) this.#showError(null);
    },
  );

  @state() private swaps: PendingSwap[] = [];
  @state() private absences: PendingAbsence[] = [];
  @state() private errorKey: string | null = null;
  /** Whether `errorKey` is a read's failure, the only message the reads' recovery may clear. */
  #readErrorShown = false;
  @state() private busy = false;
  #names = new Map<string, string>();
  @state() private staffLoaded = false;

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  async #load(): Promise<void> {
    this.#showError(null);
    try {
      await Promise.all([
        this.#queries.watch("listStaff", [], (value) => {
          this.#names = personNameMap(value);
          this.staffLoaded = true;
          this.requestUpdate();
        }),
        this.#loadQueues(),
      ]);
    } catch (error) {
      this.#showReadError(error);
    }
  }

  async #loadQueues(): Promise<void> {
    await Promise.all([
      this.#queries.watch("listPendingSwaps", [], (value) => {
        this.swaps = value;
      }),
      this.#queries.watch("listPendingAbsences", [], (value) => {
        this.absences = value;
      }),
    ]);
  }

  #showError(code: string | null, fromRead = false): void {
    this.errorKey = code;
    this.#readErrorShown = fromRead;
  }

  /** A read's failure never replaces an action's message. */
  #showReadError(error: unknown): void {
    if (this.errorKey === null || this.#readErrorShown) this.#showError(codeOf(error), true);
  }

  #fail(error: unknown, written: boolean): void {
    if (written) this.#showReadError(error);
    else this.#showError(codeOf(error));
  }

  #name(personId: string): string {
    return resolvePersonName(this.#names, personId);
  }

  async #decideSwap(swapId: string, decision: "approved" | "rejected"): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.#showError(null);
    let written = false;
    try {
      await this.api.decideSwap(swapId, decision);
      written = true;
      await this.#loadQueues();
    } catch (error) {
      this.#fail(error, written);
    } finally {
      this.busy = false;
    }
  }

  async #decideAbsence(absenceId: string, decision: "approved" | "rejected"): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.#showError(null);
    let written = false;
    try {
      await this.api.decideAbsence(absenceId, decision);
      written = true;
      await this.#loadQueues();
    } catch (error) {
      this.#fail(error, written);
    } finally {
      this.busy = false;
    }
  }

  override render(): TemplateResult {
    const swaps = this.staffLoaded ? this.swaps : [];
    const absences = this.staffLoaded ? this.absences : [];
    return html`
      <h1>${t("approvals.title")}</h1>
      <div class="queues">
        <section class="queue" aria-labelledby="swaps-h">
          <h2 id="swaps-h">${t("approvals.swaps_title")}</h2>
          ${
            swaps.length === 0
              ? html`<p class="muted" data-test="no-swaps">${t("approvals.none_swaps")}</p>`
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
          ${
            absences.length === 0
              ? html`<p class="muted" data-test="no-absences">${t("approvals.none_absences")}</p>`
              : html`<ul>
                  ${absences.map(
                    (a) =>
                      html`<li data-test=${`absence-${a.id}`}>
                        <span
                          >${this.#name(a.personId)} · ${absenceKindName(a.kind)} ·
                          ${formatDateRange(a.startsOn, a.endsOn, currentLocale())}</span
                        >
                        <span class="actions">
                          <wt-button
                            variant="primary"
                            data-test=${`approve-absence-${a.id}`}
                            ?disabled=${this.busy}
                            @click=${() => void this.#decideAbsence(a.id, "approved")}
                            >${t("approvals.approve")}</wt-button
                          >
                          <wt-button
                            variant="secondary"
                            data-test=${`reject-absence-${a.id}`}
                            ?disabled=${this.busy}
                            @click=${() => void this.#decideAbsence(a.id, "rejected")}
                            >${t("approvals.reject")}</wt-button
                          >
                        </span>
                      </li>`,
                  )}
                </ul>`
          }
        </section>
      </div>
      ${
        this.errorKey
          ? html`<p class="error" role="alert" data-test="error">${codeMessage(this.errorKey)}</p>`
          : nothing
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-approvals-screen": ApprovalsScreen;
  }
}
