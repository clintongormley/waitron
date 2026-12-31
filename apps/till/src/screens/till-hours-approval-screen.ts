import { css, html, nothing, unsafeCSS, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type {
  AttendanceChange,
  AttendanceCommand,
  AttendanceDayView,
  CorrectionItem,
  FinishedAttendanceDay,
} from "@waitron/workforce/attendance-contract";
import {
  HoursApprovalQueue,
  approvalCount,
  canSettle,
  currentItem,
  finishedDayCurrent,
  firstName,
  onApprovalEvents,
  personName,
  proposalCommand,
  approvalTargets,
  reviewDay,
  reviewManager,
  reviewView,
  settleCommand,
  workerDate,
  type ApprovalDecision,
} from "@waitron/workforce/hours-approval-queue";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { localRefusals, localRefusalStyles, refusalBox } from "../widgets/refusal-box.js";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";
import "../widgets/attendance-correction-dialog.js";
import "../widgets/till-attendance-day-dialog.js";
import { hoursText } from "@waitron/workforce/hours-strings";
import type { ManagerDay } from "@waitron/workforce/attendance-correction-dialog";
import { isBoxUnreachable, isNetworkFailure, type TillApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { limited, pause } from "../state/draft-sync.js";

interface DaySelection {
  personId: string;
  date: string;
}
type RequestOptions = { signal: AbortSignal };

@customElement("till-hours-approval-screen")
export class TillHoursApprovalScreen extends HoursApprovalQueue {
  static override styles = [
    ...HoursApprovalQueue.styles,
    ...localRefusalStyles,
    css`
      .screen {
        padding-block-end: var(--board-messages, 0px);
      }
      :host {
        block-size: 100%;
      }
      :host(:not([active])) {
        display: none;
      }
      /* Inside the page's padding (--wt-screen-edge, where the shell gives the drill the window's
         edges); frame cc puts a phone's list at the window's edge, its cards --wt-space-3 in. */
      .list {
        margin-inline: var(--wt-screen-edge, 0px);
      }
      @media ${unsafeCSS(PHONE_WIDTH)} {
        .list {
          margin-inline: 0;
        }
      }
    `,
  ];
  @property({ attribute: false }) api!: TillApi;
  @property({ type: Boolean, reflect: true }) active = false;
  @property() backLabel = "";

  @state() private pending: AttendanceCommand | null = null;
  @state() private review: AttendanceDayView | null = null;
  @state() private editor: ManagerDay | null = null;
  @state() private reasonRefusal = "";
  #lifetime = new AbortController();

  constructor() {
    super();
    new LocaleChangeController(this);
    this.retryRead = () => this.refresh();
    onApprovalEvents(this, {
      retryRead: () => void this.refresh(),
      retryCommand: () => this.#retryCommand(),
      settle: (item, action) => this.#settle(item, action),
      edit: ({ item, ...selection }) => this.#editDay(selection, item),
      approveDays: (days) => this.#approveDays(days),
    });
  }

  #tell(type: string, detail: unknown = null): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  override disconnectedCallback(): void {
    this.#lifetime.abort();
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    this.locale = currentLocale();
    if (changed.has("api") || changed.has("personId")) {
      this.#reviewOpener = undefined;
      this.#lifetime.abort();
      this.#lifetime = new AbortController();
      this.queue = this.lookups = this.pending = null;
      this.editor = null;
      this.readError = this.actionError = "";
      this.reading = this.busy = false;
    }
    if (!this.active || changed.has("api") || changed.has("personId"))
      this.editor = this.review = null;
    this.recovery = this.pending ? "retry" : null;
    if (this.active && (changed.has("active") || changed.has("api") || changed.has("personId")))
      void this.refresh();
    super.willUpdate(changed);
  }

  override updated(changed: PropertyValues<this>): void {
    if (
      this.active &&
      !this.editor &&
      !this.review &&
      !this.busy &&
      !this.reading &&
      this.#reviewOpener
    ) {
      const row = this.#reviewOpener;
      this.#reviewOpener = undefined;
      if (row.isConnected) row.focus();
      else this.renderRoot.querySelector<HTMLElement>("[data-heading]")?.focus();
    }
    if (this.active && changed.has("active"))
      this.renderRoot.querySelector<HTMLElement>("[data-heading]")?.focus();
  }

  #message(error: unknown, read: boolean): string {
    const refusal = error as { code?: string; reason?: unknown } | null;
    const code = refusal?.code;
    if (
      code === "session.required" ||
      code === "session.not_open" ||
      code === "session.person_not_signed_in"
    )
      this.#tell("hours-approval-session-ended");
    if (refusal?.reason === "individual_review")
      return hoursText(this.locale, "hours.individual_review");
    if (code === "attendance.state_changed" || code === "correction.not_pending")
      return t("hours.approvals_changed");
    if (
      code === "authorization.not_permitted" ||
      code === "device.forbidden_action" ||
      code === "attendance.not_permitted"
    )
      return t("hours.approvals_not_permitted");
    if (!read && this.editor && code === "correction.invalid")
      return t(refusal?.reason === "invalid_group" ? "hours.shift_refused" : "hours.shift_reopen");
    if (code && code !== "attendance.write_failed") return codeMessage(code);
    return t(read ? "hours.approvals_read_failed" : "hours.approvals_write_failed");
  }

  async #call<T>(
    lifetime: AbortSignal,
    operation: (options: RequestOptions) => Promise<T>,
  ): Promise<T> {
    const limit = limited(25_000, lifetime);
    try {
      return await Promise.race([
        operation({ signal: limit.signal }),
        pause(limit.signal).then(() => {
          throw new DOMException("Hours request ended", "AbortError");
        }),
      ]);
    } finally {
      limit.done();
    }
  }

  async refresh(): Promise<void> {
    if (!this.isConnected || this.reading) return;
    const lifetime = this.#lifetime.signal;
    this.reading = true;
    this.readError = "";
    try {
      const [queue, lookups] = await this.#call(lifetime, (options) =>
        Promise.all([
          this.api.getAttendanceManagerQueue(options),
          this.api.getAttendanceManagerLookups(options),
        ]),
      );
      if (lifetime.aborted) return;
      if (lookups.viewer.personId !== this.personId)
        throw new Error("Hours approvals belong to another operator");
      this.lookups = lookups;
      this.queue = queue;
      this.#tell("hours-approval-count", approvalCount(this.personId, lookups, queue));
    } catch (error) {
      if (lifetime.aborted) return;
      this.queue = this.lookups = null;
      this.#tell("hours-approval-count", null);
      this.readUnreachable = isBoxUnreachable(error) || isNetworkFailure(error);
      this.readError = this.#message(error, true);
    } finally {
      if (!lifetime.aborted) this.reading = false;
    }
  }

  async #perform(operation: (lifetime: AbortSignal) => Promise<void>): Promise<void> {
    if (!this.isConnected || !this.active || this.busy || this.reading) return;
    const lifetime = this.#lifetime.signal;
    this.busy = true;
    this.actionError = this.reasonRefusal = "";
    try {
      await operation(lifetime);
    } catch (error) {
      if (lifetime.aborted) return;
      const refusal = error as { code?: string; field?: unknown } | null;
      if (this.editor && refusal?.field === "reason")
        this.reasonRefusal = t("attendance.check_reason");
      else this.actionError = this.#message(error, false);
      if (
        refusal?.code === "attendance.state_changed" ||
        refusal?.code === "correction.not_pending"
      ) {
        this.editor = this.review = null;
        await this.refresh();
      }
    } finally {
      if (!lifetime.aborted) this.busy = false;
    }
  }

  async #readDay(
    lifetime: AbortSignal,
    { personId, date }: DaySelection,
  ): Promise<AttendanceDayView> {
    const view = await this.#call(lifetime, (options) =>
      this.api.getAttendanceManagerDay(personId, date, options),
    );
    if (view.personId !== personId || view.date !== date)
      throw new TypeError("Hours belong to another day");
    return view;
  }

  #reviewOpener?: HTMLElement;

  #editDay(selection: DaySelection, item?: CorrectionItem): void {
    if (!this.review && !this.editor)
      this.#reviewOpener = this.shadowRoot?.activeElement as HTMLElement | undefined;
    const day = !item && reviewDay(this.queue, this.lookups, selection.personId, selection.date);
    if (
      this.pending ||
      this.editor ||
      this.review ||
      (!day && selection.personId === this.personId)
    )
      return;
    void this.#perform(async (lifetime) => {
      const view = await this.#readDay(lifetime, selection);
      if (lifetime.aborted || !this.active) return;
      const current = view.items.find(
        ({ id, status }) => id === item?.id && status === item.status,
      );
      if (item && !current) throw { code: "attendance.state_changed" };
      if (
        !item &&
        !(await finishedDayCurrent(this.personId, view, () =>
          this.#call(lifetime, (options) => this.api.getAttendanceManagerQueue(options)),
        ))
      )
        throw { code: "attendance.state_changed" };
      if (lifetime.aborted || !this.active) return;
      if (day) {
        if (view.approval?.status !== "pending" || view.approval.digest !== day.digest)
          throw { code: "attendance.state_changed" };
        this.review = reviewView(view, day);
        return;
      }
      this.editor = {
        view,
        item: current,
        name: firstName(personName(view.personId, this.lookups?.people)),
      };
    });
  }

  #propose(event: CustomEvent<{ changes: AttendanceChange[]; reason: string }>): void {
    event.stopPropagation();
    const editor = this.editor;
    if (!editor || this.pending || editor.view.personId === this.personId) return;
    void this.#perform((lifetime) =>
      this.#send(lifetime, proposalCommand(editor.view, editor.item, event.detail)),
    );
  }

  #settle(item: CorrectionItem, action: ApprovalDecision): void {
    if (this.pending) return;
    void this.#perform(async (lifetime) => {
      const view = await this.#readDay(lifetime, {
        personId: item.personId,
        date: workerDate(item),
      });
      if (lifetime.aborted || !this.active) return;
      const current = currentItem(view, item);
      if (!current || !canSettle(this.personId, this.lookups, current, action))
        throw { code: "attendance.state_changed" };
      await this.#send(lifetime, settleCommand(view, current, action));
    });
  }

  #approveDays(
    days: Pick<FinishedAttendanceDay, "personId" | "date" | "digest">[],
    openedDay = false,
  ): void {
    if (this.pending) return;
    void this.#perform(async (lifetime) => {
      await this.#call(lifetime, (options) =>
        this.api.approveAttendanceDays(approvalTargets(days, openedDay), options),
      );
      if (!lifetime.aborted) {
        this.review = null;
        await this.refresh();
      }
    });
  }

  async #send(lifetime: AbortSignal, command: AttendanceCommand): Promise<void> {
    this.pending = command;
    try {
      const result = await this.#call(lifetime, (options) =>
        this.api.sendAttendanceManagerCommand(command, options),
      );
      if (result.commandId !== command.commandId)
        throw new TypeError("Hours response belongs to another command");
    } catch (error) {
      if (!lifetime.aborted && !isNetworkFailure(error)) this.pending = null;
      throw error;
    }
    if (lifetime.aborted) return;
    this.pending = null;
    this.editor = null;
    await this.refresh();
  }

  #retryCommand = (): void => {
    const command = this.pending;
    if (command) void this.#perform((lifetime) => this.#send(lifetime, command));
  };

  #renderEditor() {
    const view = this.review;
    if (view && this.lookups)
      return html`<till-attendance-day-dialog
        open
        .view=${view}
        .date=${view.date}
        .locale=${this.locale}
        .staff=${this.lookups.people}
        .busy=${this.busy}
        .manager=${reviewManager(
          this.locale,
          this.lookups,
          view,
          this.busy,
          () => {
            this.review = null;
            this.actionError = "";
            this.editor = {
              view,
              name: firstName(personName(view.personId, this.lookups?.people)),
            };
          },
          () =>
            this.#approveDays(
              [{ personId: view.personId, date: view.date, digest: view.approval!.digest }],
              true,
            ),
          reviewDay(this.queue, this.lookups, view.personId, view.date),
          true,
          this.actionError,
        )}
        @attendance-day-close=${() => {
          this.review = null;
          this.actionError = "";
        }}
      ></till-attendance-day-dialog>`;
    return this.editor
      ? html`<till-attendance-correction-dialog
          .open=${true}
          .managerDay=${this.editor}
          .timeZone=${this.editor.view.timeZone}
          .busy=${this.busy}
          .blocked=${this.pending !== null}
          .recovery=${this.pending && !this.busy ? "retry" : null}
          .error=${this.actionError}
          .reasonRefusal=${this.reasonRefusal}
          @correction-save=${this.#propose}
          @correction-cancel=${() => {
            this.editor = null;
            this.actionError = "";
          }}
        ></till-attendance-correction-dialog>`
      : nothing;
  }

  protected override renderActionError(): typeof nothing {
    return nothing;
  }

  #refusal() {
    if (this.editor || this.review || !this.actionError) return nothing;
    return localRefusals(
      refusalBox(
        {
          said: this.actionError,
          close: this.pending
            ? undefined
            : () => {
                this.actionError = "";
              },
        },
        { resting: () => this },
      ),
    );
  }

  override render() {
    if (!this.active) return nothing;
    return html`<wt-full-screen-panel .bodyLabel=${t("hours.approval")}>
      <section slot="header">
        <wt-top-bar
          .backLabel=${this.backLabel}
          .backDisabled=${this.busy}
          @wt-back=${() => this.#tell("hours-approval-close")}
        >
          <span slot="title" tabindex="-1" data-heading>${t("hours.approval")}</span>
        </wt-top-bar>
      </section>
      <div class="screen">${super.render()} ${this.#refusal()}</div>
      ${this.#renderEditor()}
    </wt-full-screen-panel>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-hours-approval-screen": TillHoursApprovalScreen;
  }
}
