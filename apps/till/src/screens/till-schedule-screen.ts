import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { queuedLiveRefresh } from "../state/live-gate.js";
import { ScheduleForms, scheduleFormStyles } from "@waitron/workforce/schedule-forms";
import {
  absenceRows,
  scheduleRowStyles,
  scheduleWindow,
  shiftRows,
  swapRows,
} from "@waitron/workforce/schedule-rows";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { localRefusals, localRefusalStyles, refusalBox } from "../widgets/refusal-box.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-top-bar.js";
import { renderInLocale, currentLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { TillApi } from "../api/client.js";
import type { MyAbsence, MyShift, MySwap } from "../api/attendance-api.js";
import type { StaffMember } from "../api/device-session-api.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "../widgets/first-read-notice.js";

type ScheduleRead = "shifts" | "swaps" | "absences";
const SCHEDULE_READ_FAILURE = {
  shifts: "schedule.shifts_failed",
  swaps: "schedule.swaps_failed",
  absences: "schedule.absences_failed",
} as const;

/**
 * The STAFF-FACING schedule screen. The server takes the requester of every action from the session,
 * never from the request body.
 */
@customElement("till-schedule-screen")
export class TillScheduleScreen extends LitElement {
  static override styles = [
    localRefusalStyles,
    baseStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    scheduleRowStyles,
    scheduleFormStyles,
    css`
      :host {
        display: block;
      }

      /* The top bar reaches the drill's edges; the content keeps its side inset inside the page's
         padding (--wt-screen-edge, where the shell gives the drill the window's edges). */
      .screen {
        --schedule-edge: calc(var(--wt-space-4) + var(--wt-screen-edge, 0px));
        padding: 0 var(--schedule-edge) calc(var(--wt-space-4) + var(--board-messages, 0px));
        --wt-form-actions-surface: var(--wt-color-bg);
      }

      .screen > :not(wt-top-bar) {
        max-inline-size: var(--wt-visit-schedule-width, none);
        margin-inline: auto;
      }

      wt-top-bar {
        position: sticky;
        inset-block-start: 0;
        z-index: 1;
        margin-block-end: var(--wt-space-4);
        margin-inline: calc(-1 * var(--schedule-edge));
      }

      .schedule-read > .first-read-notice.inline {
        margin-block-end: var(--wt-space-3);
      }

      section {
        margin-bottom: var(--wt-space-5);
      }

      h2 {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      .form wt-form-actions {
        margin-top: var(--wt-space-3);
      }
    `,
  ];

  @property({ attribute: false }) live?: TillLiveConnection;
  #updates?: ReturnType<typeof queuedLiveRefresh>;

  /** The HTTP face of the till. Set before the element connects (its lifecycle loads the schedule). */
  @property({ attribute: false }) visitLocale?: string;
  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) staff: StaffMember[] = [];
  @property() operatorPersonId = "";
  @property({ attribute: false }) backKey: "schedule.back" | "action.back" = "schedule.back";

  /** The three lists: `undefined` until a load succeeds, then the (possibly empty) rows. */
  @state() private shifts?: MyShift[];
  @state() private swaps?: MySwap[];
  @state() private absences?: MyAbsence[];
  @state() private failed: ReadonlyMap<ScheduleRead, FailedReadView> = new Map();
  @state() private noticeCode?: string;
  @state() private busy = false;
  @state() private reloading = false;

  readonly #forms = new ScheduleForms(this, {
    locale: currentLocale,
    api: () => this.api,
    shifts: () => this.shifts,
    colleagues: () => this.staff.filter((person) => person.personId !== this.operatorPersonId),
    busy: () => this.busy,
    act: (write, refused) => void this.#act(write, refused),
    refusal: (error) => {
      const { code, field } = (error ?? {}) as { code?: unknown; field?: unknown };
      return {
        field,
        message: codeMessage(typeof code === "string" ? code : "server.internal", this.visitLocale),
      };
    },
    search: () => ({
      placeholder: t("form.combobox_search"),
      none: t("form.combobox_no_results"),
    }),
  });
  #connection = 0;
  #generation = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#updates = queuedLiveRefresh(this.live, {
      types: TILL_LIVE_TYPES.schedule!,
      refreshOnEveryReady: true,
      immediate: true,
      run: () => this.#reload(),
    });
  }

  override disconnectedCallback(): void {
    this.#updates?.stop();
    this.#connection++;
    this.busy = false;
    super.disconnectedCallback();
  }

  #retry(): Promise<void> | undefined {
    if (!this.isConnected || this.reloading) return undefined;
    this.failed = new Map();
    return this.#reload();
  }

  async #reload(): Promise<void> {
    const generation = ++this.#generation;
    this.reloading = true;
    try {
      await this.#loadLists(generation);
    } finally {
      if (generation === this.#generation) this.reloading = false;
    }
  }

  async #loadLists(generation: number): Promise<void> {
    const connection = this.#connection;
    const current = () =>
      this.isConnected && connection === this.#connection && generation === this.#generation;
    const read = async <T>(
      name: ScheduleRead,
      load: () => Promise<T>,
      apply: (rows: T) => void,
    ): Promise<void> => {
      try {
        const rows = await load();
        if (!current()) return;
        apply(rows);
        if (this.failed.has(name)) {
          const failed = new Map(this.failed);
          failed.delete(name);
          this.failed = failed;
        }
      } catch (error) {
        if (current())
          this.failed = new Map(this.failed).set(
            name,
            failedTillRead(error, SCHEDULE_READ_FAILURE[name]),
          );
      }
    };
    const { from, to } = scheduleWindow();
    await Promise.all([
      read(
        "shifts",
        () => this.api.listMyShifts(from, to),
        (shifts) => {
          this.shifts = shifts;
        },
      ),
      read(
        "swaps",
        () => this.api.listMySwaps(),
        (swaps) => (this.swaps = swaps),
      ),
      read(
        "absences",
        () => this.api.listMyAbsences(),
        (absences) => (this.absences = absences),
      ),
    ]);
  }

  async #act(
    fn: () => Promise<void>,
    refused: (error: unknown) => void | Promise<void>,
  ): Promise<void> {
    if (!this.isConnected || this.busy) return;
    const connection = this.#connection;
    this.busy = true;
    this.noticeCode = undefined;
    try {
      await fn();
      if (!this.isConnected || connection !== this.#connection) return;
      await this.#reload();
    } catch (error) {
      if (!this.isConnected || connection !== this.#connection) return;
      await refused(error);
    } finally {
      if (this.isConnected && connection === this.#connection) this.busy = false;
    }
  }

  #accept(swapId: string): void {
    void this.#act(
      () => this.api.acceptSwap(swapId),
      async (error) => {
        const code = (error as { code?: string }).code ?? "server.internal";
        this.noticeCode = code;
        if (code.startsWith("swap.")) await this.#reload();
      },
    );
  }

  #back(): void {
    if (!this.isConnected || this.busy) return;
    const proceed = () =>
      this.dispatchEvent(new CustomEvent("back-to-counter", { bubbles: true, composed: true }));
    const { leave } = this.#forms;
    if (!leave) {
      proceed();
      return;
    }
    void leave.request({
      scopes: [this],
      reason: "navigation",
      proceed: () => {
        proceed();
      },
    });
  }

  override render() {
    return renderInLocale(this.visitLocale, () => this.#content());
  }

  #content() {
    const back = t(this.backKey);
    const backToCounter = this.backKey === "schedule.back";
    return html`
      <div class="screen">
        <wt-top-bar
          .heading=${t("schedule.title")}
          .backLabel=${backToCounter ? t("tab.counter") : back}
          .backAccessibleLabel=${backToCounter ? back : null}
          .backDisabled=${this.busy}
          @wt-back=${(event: Event) => {
            event.stopPropagation();
            this.#back();
          }}
        ></wt-top-bar>
        ${
          this.noticeCode
            ? localRefusals(
                refusalBox(
                  {
                    action: "accept",
                    said: codeMessage(this.noticeCode),
                    close: () => {
                      this.noticeCode = undefined;
                    },
                  },
                  { resting: () => this },
                ),
              )
            : nothing
        }
        ${this.#body()}
      </div>
    `;
  }

  #body() {
    if (
      this.shifts === undefined &&
      this.swaps === undefined &&
      this.absences === undefined &&
      this.failed.size === 0
    ) {
      return this.#listLoading("shifts");
    }
    const failures = [...this.failed.values()];
    const replied = failures.find((view) => view !== "box-unreachable");
    const failure: FailedReadView =
      replied && failures.length > 1
        ? { failed: "schedule.load_failed" }
        : (replied ?? "box-unreachable");
    return html`<div class="schedule-read">
      ${this.failed.size > 0 ? firstReadNotice(failure, () => this.#retry(), true, this.reloading) : nothing}
      ${this.#shiftsSection()} ${this.#swapsSection()} ${this.#forms.cover()}
      ${this.#absencesSection()} ${this.#forms.absence()}
    </div>`;
  }

  #pendingList() {
    return (["shifts", "swaps", "absences"] as const).find(
      (read) => this[read] === undefined && !this.failed.has(read),
    );
  }

  readonly #reading = new FirstListRead(this, () => this.#pendingList() !== undefined, {
    locale: currentLocale,
  });

  #listLoading(read: ScheduleRead) {
    if (this.failed.has(read)) return nothing;
    return html`<div role="status" aria-label=${t("schedule.loading")}>
      ${this.#reading.render(read, read === this.#pendingList())}
    </div>`;
  }

  #shiftsSection() {
    const shifts = this.shifts;
    return html`<section class="shifts">
      <h2>${t("schedule.shifts_title")}</h2>
      ${shifts === undefined ? this.#listLoading("shifts") : shiftRows(shifts, currentLocale())}
    </section>`;
  }

  #swapsSection() {
    const swaps = this.swaps;
    return html`<section class="swaps">
      <h2>${t("schedule.swaps_title")}</h2>
      ${
        swaps === undefined
          ? this.#listLoading("swaps")
          : swapRows(swaps, currentLocale(), {
              busy: this.busy,
              accept: (swapId) => this.#accept(swapId),
              paused: codeMessage("swap.shift_unavailable"),
            })
      }
    </section>`;
  }

  #absencesSection() {
    const absences = this.absences;
    return html`<section class="absences">
      <h2>${t("schedule.absences_title")}</h2>
      ${
        absences === undefined
          ? this.#listLoading("absences")
          : absenceRows(absences, currentLocale())
      }
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-schedule-screen": TillScheduleScreen;
  }
}
