import { dashboardReadError } from "../widgets/dashboard-read-notice.js";
import {
  html,
  nothing,
  type ReactiveController,
  type ReactiveControllerHost,
  type ReactiveElement,
} from "lit";
import type {
  AttendanceChange,
  AttendanceDayView,
  CorrectionItem,
} from "@waitron/dashboard-modules";
import { proposalCommand, workerDate, type ManagerDay } from "@waitron/dashboard-modules/hours-ui";
import { leftToBrowser } from "@waitron/ui";
import type { AttendanceApi } from "../api/attendance.js";
import { currentLocale, t } from "../i18n/t.js";
import { AttendanceCommands } from "./attendance-commands.js";
import "@waitron/dashboard-modules/hours-ui";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-button.js";

export interface ManagerDayEditorHost {
  api(): AttendanceApi;
  /** Changes whenever the screen restarts or disconnects; a result from an older one is dropped. */
  generation(): number;
  /** Reads the screen again; called after a write only when there is no live data to do it. */
  refresh(): Promise<void>;
  /** With live data, resolves once the reads the page acts from have delivered after a write. */
  liveReads(): Promise<void>;
  viewerId(): string | undefined;
  /** The page's latest read of the day; the open editor is stale once its revision differs. */
  view(): AttendanceDayView | null;
  /** False until the page has read whom it may show; a retry then starts the page again. */
  loaded(): boolean;
  restart(): Promise<void>;
  /** A retry's read when no command's outcome is unknown. */
  reread(): Promise<void>;
  /** What must render before the editor's opener is enabled again, when the page holds it back. */
  focusWaitsFor?(): Promise<unknown> | undefined;
  closed?(): void;
  saved?(withdraw?: boolean): void;
}

type Selection = "personId" | "date";

export interface DayPicker {
  everyone?: boolean;
  personId: string;
  date: string;
  people: readonly { personId: string; displayName: string }[] | undefined;
  disabled: boolean;
  openDayHref?: string;
  /** Offers the link to the viewer's own hours in place of Open day. */
  ownChoice?: boolean;
  select(field: Selection, value: string): void;
  openDay(): void;
}

interface DialogOptions {
  handleRetries?: boolean;
  retryRead?: () => Promise<void>;
}

/** A manager's editor for one person's day: its open state, its save, and focus back to its opener. */
export class ManagerDayEditor implements ReactiveController {
  readonly commands: AttendanceCommands;
  #open = false;
  #openChanged = false;
  #day: ManagerDay | null = null;
  #returnFocus?: HTMLElement;

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly page: ManagerDayEditorHost,
  ) {
    this.commands = new AttendanceCommands(host, {
      api: () => page.api(),
      generation: () => page.generation(),
      editorOpen: () => this.#open,
      closeEditor: () => this.close(),
      saved: (command) => page.saved?.(command.action === "propose" && command.withdraw),
      refresh: () => page.refresh(),
      liveReads: () => page.liveReads(),
    });
    host.addController(this);
  }

  get open(): boolean {
    return this.#open;
  }
  /** Nothing is waiting and the editor is closed, so the page's own controls may act. */
  get idle(): boolean {
    return !this.commands.blocked && !this.#open && this.host.isConnected;
  }
  get stale(): boolean {
    return this.#open && this.#day?.view.revision !== this.page.view()?.revision;
  }

  #setOpen(open: boolean): void {
    if (open !== this.#open) this.#openChanged = true;
    this.#open = open;
    this.host.requestUpdate();
  }

  show(day: ManagerDay, opener: HTMLElement | undefined): void {
    this.#returnFocus = opener;
    const waiting = day.item
      ? []
      : day.view.items.filter(
          (item) =>
            item.status === "waiting-worker" &&
            item.direction === "manager_proposal" &&
            item.requestedByPersonId === this.page.viewerId() &&
            item.personId === day.view.personId &&
            workerDate(item) === day.view.date,
        );
    this.#day = waiting.length === 1 ? { ...day, item: waiting[0] } : day;
    this.#setOpen(true);
  }
  close(): void {
    this.#setOpen(false);
  }
  reset(): void {
    this.#day = null;
    this.close();
  }

  hostDisconnected(): void {
    this.close();
  }

  hostUpdated(): void {
    if (!this.#openChanged) return;
    this.#openChanged = false;
    if (this.#open) return;
    this.page.closed?.();
    const opener = this.#returnFocus;
    this.#returnFocus = undefined;
    // Until the opener renders the re-enabling, its inner control is still disabled.
    const rendered = () => (opener as Partial<ReactiveElement> | undefined)?.updateComplete;
    const waits = this.page.focusWaitsFor;
    void (waits ? Promise.resolve(waits()).then(rendered) : Promise.resolve(rendered())).then(
      () => {
        if (!this.#open) opener?.focus();
      },
    );
  }

  withdraw(view: AttendanceDayView, item: CorrectionItem) {
    if (this.idle && this.page.view() === view)
      void this.commands.send(
        proposalCommand(view, item, { withdraw: true, changes: [], reason: "" }),
      );
  }

  #propose(event: CustomEvent<{ changes: AttendanceChange[]; reason: string }>): void {
    event.stopPropagation();
    const day = this.#day;
    if (
      !this.host.isConnected ||
      !this.#open ||
      !day ||
      this.commands.blocked ||
      this.stale ||
      day.view.personId === this.page.viewerId()
    )
      return;
    void this.commands.send(proposalCommand(day.view, day.item, event.detail));
  }

  async retryRead(): Promise<void> {
    if (!this.host.isConnected || this.commands.busy) return;
    if (!this.page.loaded()) {
      await this.page.restart();
      return;
    }
    if (this.commands.pending) await this.commands.hold(() => this.commands.recover());
    else await this.page.reread();
  }

  personPicker(
    picker: Pick<DayPicker, "personId" | "people" | "disabled" | "select" | "everyone">,
  ) {
    const { personId, disabled } = picker;
    return html`<wt-combobox
      name="attendancePerson"
      ?show-empty-option=${picker.everyone}
      .label=${t(picker.everyone ? "attendance_export.person" : "attendance.worker")}
      .placeholder=${t("attendance.choose_worker")}
      .value=${personId}
      .options=${[
        ...(picker.everyone ? [{ value: "", label: t("attendance_export.everyone") }] : []),
        ...(picker.people?.map((person) => ({
          value: person.personId,
          label: person.displayName,
        })) ?? []),
      ]}
      .disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        if (this.idle) picker.select("personId", event.detail.value);
      }}
    ></wt-combobox>`;
  }

  picker(picker: DayPicker) {
    const { personId, date, disabled, openDayHref } = picker;
    const openDisabled = disabled || !personId || !date;
    return html`<div class="selectors">
        ${this.personPicker(picker)}
        <wt-input
          name="attendanceDay"
          type="date"
          .label=${t("attendance.date")}
          .value=${date}
          .disabled=${disabled}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            if (this.idle) picker.select("date", event.detail.value);
          }}
        ></wt-input>
      </div>
      ${
        picker.ownChoice
          ? html`<p><a data-own-hours href="/my-hours">${t("attendance.self_change")}</a></p>`
          : html`<div class="actions">
              <wt-button
                data-open-day
                ?data-own-click=${!!openDayHref}
                variant=${personId && date ? "primary" : "secondary"}
                .disabled=${openDisabled}
                .href=${openDayHref}
                @click=${(event: MouseEvent) => {
                  if (openDisabled) return;
                  if (openDayHref) {
                    if (leftToBrowser(event)) return;
                    event.preventDefault();
                  }
                  picker.openDay();
                }}
                >${t("attendance.open_day")}</wt-button
              >
            </div>`
      }`;
  }

  staleNotice() {
    return this.stale ? html`<p role="status">${t("attendance.stale")}</p>` : nothing;
  }

  /** `handleRetries` is for a page whose host does not already listen for `retry-attendance-command`. */
  dialog(
    backLabel: string,
    { handleRetries = false, retryRead = () => this.retryRead() }: DialogOptions = {},
  ) {
    const commands = this.commands;
    const stale = this.stale;
    const receiptError = commands.receiptReadError;
    return html`<workforce-attendance-correction-dialog
      dashboard
      .locale=${currentLocale()}
      .managerDay=${this.#day ?? undefined}
      .backLabel=${backLabel}
      .open=${this.#open}
      .timeZone=${this.#day?.view.timeZone ?? "UTC"}
      .busy=${commands.busy}
      .blocked=${commands.pending || stale}
      .recovery=${commands.recovery}
      .retryRead=${retryRead}
      .receiptReadError=${receiptError ? dashboardReadError(receiptError.error, t("attendance.receipt_load_failed")) : undefined}
      .reasonRefusal=${commands.reasonRefusal}
      .error=${commands.actionError || (stale ? t("attendance.stale") : "")}
      @correction-save=${(event: CustomEvent<{ changes: AttendanceChange[]; reason: string }>) =>
        this.#propose(event)}
      @correction-cancel=${() => this.close()}
      @retry-attendance-command=${handleRetries ? () => commands.retryCommand() : nothing}
    ></workforce-attendance-correction-dialog>`;
  }
}
