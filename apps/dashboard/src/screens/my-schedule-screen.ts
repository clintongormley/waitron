import {
  ScheduleForms,
  absenceRows,
  scheduleFormStyles,
  scheduleRowStyles,
  scheduleWindow,
  shiftRows,
  swapRows,
} from "@waitron/dashboard-modules/hours-ui";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, pageTitleStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-card.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { currentLocale, t } from "../i18n/t.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import type { DashboardApi } from "../api/client.js";
import type { MyAbsence, MyShift, MySwap, RosterEntry } from "../api/staff-api.js";

type ScheduleRead = "roster" | "shifts" | "swaps" | "absences";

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
    scheduleRowStyles,
    scheduleFormStyles,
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

  readonly #forms = new ScheduleForms(this, {
    locale: currentLocale,
    api: () => this.api,
    shifts: () => this.shifts,
    colleagues: () =>
      this.rosterLoaded
        ? this.roster.filter((person) => person.personId !== this.myPersonId)
        : undefined,
    busy: () => this.busy,
    act: (write, refused) => void this.#act(write, refused),
    refusal: (error) => ({ field: fieldOf(error), message: codeMessage(codeOf(error)) }),
    search: () => ({
      placeholder: t("categories.combobox_search"),
      none: t("categories.combobox_no_results"),
    }),
  });
  #connection = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.#connection++;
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

  /** Actions reload the lists alone: a swap or absence cannot change the roster. */
  async #load(): Promise<void> {
    try {
      await Promise.all([
        this.#roster.watch("getStaffRoster", [], (value) => {
          this.#loaded("roster");
          this.roster = value;
          this.rosterLoaded = true;
        }),
        this.#loadLists(),
      ]);
    } catch {
      // The failed read's own controller has already recorded it in `failed`.
    }
  }

  async #loadLists(): Promise<void> {
    const { from, to } = scheduleWindow();
    await Promise.all([
      this.#shifts.watch("listMyShifts", [from, to], (value) => {
        this.#loaded("shifts");
        this.shifts = value;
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
      ${this.rosterLoaded ? html`${this.#shiftsSection()} ${this.#swapsSection()} ${this.#forms.cover()} ${this.#absencesSection()}` : nothing}
      ${this.#forms.absence()}
    `;
  }

  #shiftsSection(): TemplateResult {
    const shifts = this.shifts;
    return html`<section class="shifts" aria-labelledby="shifts-h">
      <h2 id="shifts-h">${t("myschedule.shifts_title")}</h2>
      ${
        shifts === undefined
          ? nothing
          : shiftRows(shifts, currentLocale(), this.#emptyCard("shifts"))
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
          : swapRows(
              swaps,
              currentLocale(),
              {
                busy: this.busy,
                accept: (swapId) => this.#accept(swapId),
                paused: codeMessage("swap.shift_unavailable"),
              },
              this.#emptyCard("swaps"),
            )
      }
    </section>`;
  }

  #emptyCard(list: "shifts" | "swaps" | "absences") {
    return (message: string) =>
      html`<wt-card data-test=${`${list}-empty`}>${emptyReadMessage(message)}</wt-card>`;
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
          : absenceRows(absences, currentLocale(), this.#emptyCard("absences"))
      }
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-my-schedule-screen": MyScheduleScreen;
  }
}
