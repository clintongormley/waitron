import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import type { WtDialog } from "@waitron/ui";
import type { AttendanceDayView, CorrectionItem } from "../api/client.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { watchFirstRead, type FirstReadView } from "../state/first-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { trackDialog } from "./track-dialog.js";
import type { MyShift } from "../api/attendance-api.js";
import type { StaffMember } from "../api/device-session-api.js";
import { effectiveClockEntries, originalEntry } from "@waitron/workforce/attendance-day-edit";
import { hoursAmountStyles } from "../screens/till-hours-screen.js";
import {
  attendanceDateInWords,
  attendanceDuration,
  attendanceStatus,
  shortAttendanceTime,
  storedAttendanceTime,
} from "./attendance-history.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";

@customElement("till-attendance-day-dialog")
export class AttendanceDayDialog extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }
  static override styles = [
    baseStyles,
    hoursAmountStyles,
    firstReadNoticeStyles,
    css`
      .body,
      [slot="header"],
      wt-foot-button-bar {
        inline-size: min(100%, var(--wt-form-max-width));
        margin-inline: auto;
      }
      wt-amount-block,
      .waiting,
      .message {
        margin: var(--wt-space-3) var(--wt-space-4);
      }
      .times {
        margin: 0;
      }
      .first-content-read {
        margin: var(--wt-space-3) var(--wt-space-4);
      }
      .time-row {
        display: grid;
        grid-template-columns: calc(4 * var(--wt-space-5)) minmax(0, 1fr);
        gap: var(--wt-space-1) var(--wt-space-2);
        padding: var(--wt-space-3) var(--wt-space-4);
        border-block-start: 1px solid var(--wt-color-border);
        background: var(--wt-color-surface);
      }
      dt,
      wt-amount-block time {
        font-weight: inherit;
      }
      small {
        color: var(--wt-color-text-muted);
      }
      dd,
      h3,
      p {
        margin: 0;
      }
      p,
      dd {
        overflow-wrap: anywhere;
      }
      wt-amount-block time {
        font-weight: inherit;
      }
      small {
        display: block;
      }
      time {
        font-weight: var(--wt-font-weight-bold);
        font-variant-numeric: tabular-nums;
      }
      .waiting {
        padding: var(--wt-space-4);
        border: calc(var(--wt-space-1) / 2) solid var(--wt-color-palette-amber);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface);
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
  @property({ attribute: false }) shifts?: MyShift[];
  @property({ attribute: false }) staff: StaffMember[] = [];
  @property() date = "";
  @property({ type: Boolean }) reading = false;
  @property({ type: Boolean }) handheld = false;
  @state() private firstRead: FirstReadView = "quiet";
  #stopLoading?: () => void;
  override disconnectedCallback(): void {
    this.#stopLoading?.();
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues): void {
    if (!changed.has("reading") && !changed.has("open")) return;
    this.#stopLoading?.();
    this.firstRead = "quiet";
    if (this.reading && this.open)
      this.#stopLoading = watchFirstRead((stage) => {
        this.firstRead = stage;
      });
  }
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) blocked = false;
  @property({ type: Boolean }) canRetry = false;
  @property() error = "";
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
  #fix(event: Event): void {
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
  #proposal(item: CorrectionItem) {
    const sent = item.history.find((entry) => item.requestEntryIds.includes(entry.entryId));
    const time =
      sent &&
      new Intl.DateTimeFormat(currentLocale(), {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: this.view?.timeZone,
      }).format(new Date(sent.recordedAt));
    const byId = new Map(this.view?.record.entries.map(({ entry }) => [entry.entryId, entry]));
    for (const entry of item.history) byId.set(entry.entryId, entry);
    return html`<article class="waiting" data-waiting>
      <h3>${attendanceStatus(item.status)}</h3>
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
              ? t(`hours.time_${kind}`).toLocaleLowerCase(currentLocale())
              : t("attendance.time").toLocaleLowerCase(currentLocale());
          const words = index
            ? label
            : fill(
                t(
                  "missingKind" in target
                    ? "hours.asked_to_add_time"
                    : "hours.asked_to_change_time",
                ),
                { entry: label },
              );
          return html`${index ? " · " : nothing}${words}
          ${shortAttendanceTime(at, offsetMinutes, this.date)}`;
        })}${item.reason ? `: ${fill(t("hours.quoted_reason"), { reason: item.reason })}` : nothing}
      </p>
      ${time ? html`<small>${fill(t("hours.sent_to_managers"), { time })}</small>` : nothing}
    </article>`;
  }

  #times(view: AttendanceDayView, waiting: readonly CorrectionItem[]) {
    const rows = new Map(view.record.entries.map((row) => [row.entry.entryId, row]));
    const entries = effectiveClockEntries(view.record.entries.map(({ entry }) => entry)).sort(
      (a, b) => Date.parse(a.eventAt) - Date.parse(b.eventAt),
    );
    const renderTime = (entry: (typeof entries)[number]) => {
      const row = rows.get(entry.entryId)!;
      const addedBy = this.staff.find(({ personId }) => personId === row.author.personId);
      const author =
        row.author.kind === "automatic"
          ? t(waiting.length ? "hours.added_by_waitron" : "hours.added_from_last_activity")
          : row.author.personId !== view.personId
            ? addedBy
              ? fill(t("hours.added_by_name"), { name: addedBy.displayName })
              : t("hours.added_by_manager")
            : "";
      return html`${shortAttendanceTime(entry.eventAt, entry.offsetMinutes, view.date)}
      ${author ? html`<small>${author}</small>` : nothing}
      ${row.confirmedByWorker ? html`<small>${t("attendance.confirmed_by_worker")}</small>` : nothing}
      ${row.selfApproved ? html`<small>${t("attendance.self_approved")}</small>` : nothing}
      ${row.disputed ? html`<small>${t("attendance.disputed")}</small>` : nothing}
      ${row.corrected ? html`<small>${t("attendance.corrected")}</small>` : nothing}`;
    };
    return html`<dl class="times">
        ${entries.map((entry, index) => {
          const next = entries[index + 1];
          const paired = entry.entryKind === "break_start" && next?.entryKind === "break_end";
          if (entry.entryKind === "break_end" && entries[index - 1]?.entryKind === "break_start")
            return nothing;
          const kind = entry.entryKind;
          if (kind !== "in" && kind !== "out" && kind !== "break_start" && kind !== "break_end")
            return nothing;
          return html`<div class="time-row" data-effective=${entry.entryId}>
            <dt>${t(paired ? "hours.break_label" : `hours.entry_${kind}`)}</dt>
            <dd>
              ${renderTime(entry)}${paired ? html` – ${renderTime(next)}` : nothing}
              ${view.items
                .filter(
                  (item) =>
                    !waiting.includes(item) &&
                    item.changes.some(
                      ({ target }) =>
                        "entryId" in target &&
                        (target.entryId === entry.entryId ||
                          (paired && target.entryId === next.entryId)),
                    ),
                )
                .map((item) => this.#outcome(item))}
            </dd>
          </div>`;
        })}
      </dl>
      ${entries.length ? nothing : html`<p class="message">${t("attendance.no_times")}</p>`}
      ${view.items
        .filter(
          (item) =>
            !waiting.includes(item) &&
            !item.changes.some(
              ({ target }) =>
                "entryId" in target && entries.some(({ entryId }) => entryId === target.entryId),
            ),
        )
        .map((item) => html`<p class="message">${this.#outcome(item)}</p>`)}`;
  }

  #outcome(item: CorrectionItem) {
    return html`<small data-item=${item.id}
      >${attendanceStatus(item.status)}
      ${item.selfApproved ? html` · ${t("attendance.self_approved")}` : nothing}
      ${item.reason ? html` · ${item.reason}` : nothing}
    </small>`;
  }

  override render() {
    const view = this.view?.date === this.date && !this.reading ? this.view : null;
    const title = this.date ? attendanceDateInWords(this.date) : t("hours.mine");
    const waiting = view?.items.filter((item) => item.status === "waiting-manager") ?? [];
    const rota = this.shifts?.filter((shift) =>
      storedAttendanceTime(shift.startsAt, shift.startsOffsetMinutes).startsWith(this.date),
    );
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.open}
      .fullScreen=${true}
      .beforeClose=${this.#beforeClose}
      .ariaLabel=${title}
      @wt-close=${this.#closed}
    >
      <wt-full-screen-panel .bodyLabel=${title}>
        <section slot="header">
          <wt-top-bar
            data-close
            .heading=${title}
            .backLabel=${t("hours.mine")}
            .backDisabled=${this.busy}
            @wt-back=${this.#cancel}
          ></wt-top-bar>
        </section>
        <div class="body" aria-busy=${this.reading ? "true" : "false"}>
          ${this.error ? html`<p class="message" role="status">${this.error}</p>` : nothing}
          ${
            view && !waiting.length
              ? html`<wt-amount-block>
                  <span slot="label">${t("hours.worked")}</span>
                  ${attendanceDuration(view.record.sessions.reduce((sum, row) => sum + row.workedMinutes, 0))}
                  ${
                    rota?.length
                      ? html`<span slot="breakdown"
                          >${t("hours.rota_day")}
                          ${rota.map((shift, index) => html`${index ? " · " : nothing}${shortAttendanceTime(shift.startsAt, shift.startsOffsetMinutes, this.date)} – ${shortAttendanceTime(shift.endsAt, shift.endsOffsetMinutes, this.date)}`)}
                        </span>`
                      : nothing
                  }
                </wt-amount-block>`
              : nothing
          }
          ${
            view
              ? this.#times(view, waiting)
              : this.reading && this.firstRead !== "quiet"
                ? html`<div class="first-content-read">
                    <wt-placeholder></wt-placeholder><wt-placeholder></wt-placeholder
                    ><wt-placeholder></wt-placeholder>
                    ${firstReadNotice(this.firstRead, this.handheld)}
                  </div>`
                : nothing
          }
          ${waiting.map((item) => this.#proposal(item))}
        </div>
        ${
          this.error || this.canRetry || (view && !waiting.length)
            ? html`<section slot="footer">
                <wt-foot-button-bar>
                  ${
                    this.error
                      ? html`<wt-button
                          data-retry
                          variant="secondary"
                          .disabled=${this.busy || this.reading}
                          @click=${(event: Event) => this.#retry(event, false)}
                          >${t("attendance.retry_read")}</wt-button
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
                          >${t("attendance.retry_response")}</wt-button
                        >`
                      : nothing
                  }
                  ${
                    view && !waiting.length
                      ? html`<wt-button
                          data-fix-entry
                          variant="secondary"
                          .disabled=${this.busy || this.blocked}
                          @click=${this.#fix}
                          >${t("attendance.fix_hours")}</wt-button
                        >`
                      : nothing
                  }
                </wt-foot-button-bar>
              </section>`
            : nothing
        }
      </wt-full-screen-panel>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-attendance-day-dialog": AttendanceDayDialog;
  }
}
