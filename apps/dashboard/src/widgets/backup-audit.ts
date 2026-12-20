import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, ChangeObserver, type DataTableColumn } from "@waitron/ui";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-data-table.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { keptRead } from "@waitron/ui/src/first-read-notice.js";
import {
  decimal,
  formatMoney,
  formatAbsoluteDate,
  formatClockTime,
  formatRecentMinute,
  subscribeLocalDay,
} from "@waitron/shared";
import { formatVenueZone, isUnreachableReadError } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { BackupAuditView } from "../api/backup-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";

type PairedRow = BackupAuditView["pairedAudit"]["rows"][number];
const statusFilters = ["problem", "matched", "resolved", "all"] as const;

@customElement("dashboard-backup-audit")
export class BackupAudit extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    baseStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
    css`
      :host {
        display: block;
        margin-block: var(--wt-space-4);
      }
      ul {
        padding-inline-start: var(--wt-space-5);
      }
      li {
        margin-block: var(--wt-space-4);
        overflow-wrap: anywhere;
      }
      p {
        margin-block: var(--wt-space-2);
      }
      :is([data-test="audit-loading"], [data-test="audit-read-error"]),
      [data-page-outage] .read-kept-content {
        opacity: var(--wt-opacity-disabled);
      }
      .read-kept > .first-read-notice.inline {
        margin-block-start: var(--wt-space-2);
      }
      wt-input {
        margin-block-end: var(--wt-space-2);
      }
      wt-combobox {
        margin-block: var(--wt-space-2);
        width: max-content;
      }
      wt-data-table {
        --wt-table-cell-padding-inline: var(--wt-space-2);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @state() private audit?: BackupAuditView;
  @state() private day?: string;
  @state() private readFailure: { error: unknown } | null = null;
  @state() private statusFilter: string = "problem";
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readFailure = { error };
    },
  );
  readonly #firstRead = new FirstListRead(
    this,
    () => this.audit === undefined && this.readFailure === null,
  );

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }
  async #load(): Promise<void> {
    await this.#queries
      .watch(
        "getBackupAudit",
        [this.day],
        (audit) => {
          this.audit = audit;
          this.readFailure = null;
        },
        { passive: true },
      )
      .catch(() => undefined);
  }
  @property({ attribute: false }) onConnectionFailure?: (failed: boolean) => void;

  override updated(): void {
    this.onConnectionFailure?.(isUnreachableReadError(this.readFailure?.error));
  }

  retryConnectionRead() {
    if (isUnreachableReadError(this.readFailure?.error)) return this.#load();
  }

  #readNotice() {
    if (this.onConnectionFailure && isUnreachableReadError(this.readFailure?.error)) return nothing;
    return this.readFailure
      ? dashboardReadNotice(
          this.readFailure.error,
          () => this.#load(),
          t("payments.backup.load_failed"),
        )
      : nothing;
  }
  #paired(audit: BackupAuditView) {
    const paired = audit.pairedAudit;
    const locale = currentLocale();

    const columns: DataTableColumn<PairedRow>[] = [
      {
        key: "time",
        label: t("payments.paired.time"),
        cell: (row) => formatClockTime(row.settledAt, audit.timeZone),
      },
      {
        key: "bill",
        label: t("orders.col.bill"),
        choosable: "shown",
        cell: ({ tableName, billNumber, orderNumber }) => {
          const label = fill(
            billNumber === null ? "payments.stuck.order" : "payments.paired.bill_number",
            {
              number: String(billNumber ?? orderNumber),
            },
          );
          return tableName ? `${tableName} · ${label}` : label;
        },
      },
      {
        key: "reader",
        label: t("payments.paired.reader"),
        choosable: "shown",
        cell: (row) => row.readerName,
      },
      {
        key: "amount",
        label: t("payments.stuck.amount"),
        numeric: true,
        cell: (row) => formatMoney(decimal(row.amount), locale),
      },
      {
        key: "status",
        label: t("payments.reader_col_status"),
        cell: (row) => row.statuses.map((status) => t(`payments.paired.${status}`)).join(" · "),
      },
    ];
    const rows = paired.rows.filter(({ statuses }) => {
      const group = statuses.includes("resolved")
        ? "resolved"
        : statuses.includes("matched") || statuses.includes("refunded_before_check")
          ? "matched"
          : "problem";
      return this.statusFilter === "all" || this.statusFilter === group;
    });
    return html`
      <h3>${t("payments.paired.title")}</h3>
      <p>
        ${fill("payments.paired.totals", { matched: String(paired.matched), toCheck: String(paired.toCheck) })}
      </p>
      ${paired.complete ? nothing : html`<p role="status">${t("payments.paired.incomplete")}</p>`}
      <wt-combobox
        name="paired-status"
        label=${t("payments.reader_col_status")}
        searchPlaceholder=${t("categories.combobox_search")}
        noResultsLabel=${t("categories.combobox_no_results")}
        preserve-order
        .value=${this.statusFilter}
        .options=${statusFilters.map((value) => ({ value, label: t(`payments.paired.${value}`) }))}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          this.statusFilter = event.detail.value;
        }}
      ></wt-combobox>
      <wt-data-table
        wrap-to-fit
        aria-label=${t("payments.paired.title")}
        viewKey="waitron.payments.paired-audit.table"
        customiseColumnsLabel=${t("table.customise_columns")}
        customiseLabel=${t("table.customise")}
        restoreColumnsLabel=${t("table.restore_columns")}
        doneLabel=${t("table.done")}
        moveColumnLabel=${t("table.move_column")}
        showColumnLabel=${t("table.show_column")}
        hideColumnLabel=${t("table.hide_column")}
        alwaysShownColumnLabel=${t("table.column_always_shown")}
        lastShownColumnLabel=${t("table.column_last_shown")}
        columnPositionLabel=${t("table.column_position")}
        .rows=${rows}
        .columns=${columns}
        .emptyMessage=${t("payments.paired.empty")}
      ></wt-data-table>
    `;
  }
  #comparison(audit: BackupAuditView) {
    const locale = currentLocale();
    const refunds = audit.refundAudit;
    const charge = (row: { amount: string; settledAt: string; references: string[] }) =>
      html` <p>
          ${formatMoney(decimal(row.amount), currentLocale())} ·
          ${formatRecentMinute(row.settledAt, currentLocale(), { timeZone: audit.timeZone })}
        </p>
        ${row.references.length ? html`<p>${row.references.join(", ")}</p>` : nothing}`;
    const details = (row: BackupAuditView["backupMatches"][number]) =>
      html` <p>
          ${t("payments.backup.recorded")}: ${row.paymentRef} · ${t("payments.backup.order")}:
          ${row.workingOrderId}
        </p>
        ${row.externalMachine ? html`<p>${t("payments.backup.machine")}: ${row.externalMachine}</p>` : nothing}
        ${row.externalRef ? html`<p>${t("payments.backup.operation")}: ${row.externalRef}</p>` : nothing}`;
    return html`
      <p>${formatAbsoluteDate(audit.day, locale)} · ${formatVenueZone(audit.timeZone, locale)}</p>
      ${this.#paired(audit)}
      ${audit.complete ? nothing : html`<p role="status">${t("payments.backup.incomplete")}</p>`}
      ${
        refunds
          ? html`
              <h3>${t("payments.refunds.title")}</h3>
              ${refunds.complete ? nothing : html`<p role="status">${t("payments.refunds.incomplete")}</p>`}
              ${refunds.checkedAt.map((at) => html`<p>${t("payments.refunds.checked")}: ${formatRecentMinute(at, currentLocale(), { timeZone: audit.timeZone })}</p>`)}
              ${(["matches", "agreements", "exceptions", "outside"] as const).map(
                (group) => html`
                  <h4>${t(`payments.refunds.${group}`)}</h4>
                  <ul>
                    ${refunds[group].map(
                      (row) =>
                        html`<li>
                          <p>${t(`payments.refunds.${row.reason}`)}</p>
                          ${row.providerAt === null && row.localAt === null ? html`<p>${t("payments.refunds.unknown_date")}</p>` : nothing}
                          ${row.charge ? html`<p>${t("payments.refunds.charge")} · ${formatMoney(decimal(row.charge.amount), currentLocale())} · ${formatRecentMinute(row.charge.settledAt, currentLocale(), { timeZone: audit.timeZone })}</p>` : nothing}
                          <p>
                            ${[row.processorRef, row.providerRefundRef, row.paymentRef, row.workingOrderId, row.externalMachine, row.externalRef].filter(Boolean).join(" · ")}
                          </p>
                          ${(["provider", "local"] as const).map((side) => {
                            const amount =
                              side === "provider" ? row.providerAmount : row.localAmount;
                            const at = side === "provider" ? row.providerAt : row.localAt;
                            return amount === null
                              ? nothing
                              : html`<p>
                                  ${t(`payments.refunds.${side}`)}:
                                  ${formatMoney(decimal(amount), currentLocale())}
                                  ${at ? formatRecentMinute(at, currentLocale(), { timeZone: audit.timeZone }) : nothing}
                                </p>`;
                          })}
                        </li>`,
                    )}
                  </ul>
                `,
              )}
            `
          : nothing
      }
      <h3>${t("payments.backup.matched")}</h3>
      <ul>
        ${audit.backupMatches.map((row) => html`<li>${charge(row)} ${details(row)}</li>`)}
      </ul>
      <h3>${t("payments.backup.exceptions")}</h3>
      <ul>
        ${audit.backupUnmatched.map(
          (row) =>
            html`<li>
              ${charge(row)} ${row.kind === "recorded" ? details(row) : nothing}
              <p>
                ${t(`payments.backup.${row.kind === "recorded" && row.reason === "unmatched" ? "recorded_unmatched" : row.reason}`)}
              </p>
            </li>`,
        )}
      </ul>
      ${audit.backupMatches.length + audit.backupUnmatched.length === 0 ? html`<wt-card>${emptyReadMessage(t("payments.backup.empty"))}</wt-card>` : nothing}
    `;
  }
  override render() {
    const audit = this.audit;
    return html`<section
      ?data-page-outage=${this.onConnectionFailure && isUnreachableReadError(this.readFailure?.error)}
      aria-label=${t("payments.backup.title")}
    >
      <p>${t("payments.backup.note")}</p>
      <wt-input
        type="date"
        name="backup-day"
        label=${t("payments.backup.day")}
        .value=${this.day ?? audit?.day ?? ""}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(event.detail.value)) return;
          this.day = event.detail.value;
          this.audit = undefined;
          this.readFailure = null;
          void this.#load();
        }}
      ></wt-input>
      <wt-button variant="secondary" @click=${() => void this.#load()}
        >${t("payments.backup.retry")}</wt-button
      >
      ${
        audit
          ? keptRead(this.#readNotice(), this.#comparison(audit), true)
          : this.readFailure
            ? html`<div data-test="audit-read-error">${this.#readNotice()}</div>`
            : this.#firstRead.render("audit-loading")
      }
    </section>`;
  }
}
