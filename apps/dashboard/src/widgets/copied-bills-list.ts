import { formatMoney, formatRecentMinute } from "@waitron/shared";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { baseStyles, saveFile, type DataTableColumn } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import type { DashboardApi } from "../api/client.js";
import type { CopiedBillRow } from "../api/reporting-api.js";
import { dashboardReadError } from "./dashboard-read-notice.js";

const money = (value: string) => formatMoney(value, currentLocale());

/** Draws no panel for a box it cannot reach: `unreachable-change` tells the page, whose one panel
 * stands for it and repeats the read with `retryConnectionRead`. */
@customElement("dashboard-copied-bills-list")
export class CopiedBillsList extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      h2 {
        font-size: var(--wt-font-size-lg);
        margin: 0 0 var(--wt-space-4);
      }
      p {
        margin: 0 0 var(--wt-space-3);
      }
      .controls {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
        margin-bottom: var(--wt-space-4);
      }
      .refusal {
        color: var(--wt-color-danger);
      }
      wt-data-table::part(value),
      wt-data-table::part(mark) {
        display: block;
        max-inline-size: calc(var(--wt-cell-name-max-width) * 2);
        white-space: normal;
        overflow-wrap: anywhere;
      }
      wt-data-table::part(mark) {
        color: var(--wt-color-text-muted);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canExport = false;
  @state() private rows: CopiedBillRow[] = [];
  @state() private timeZone = "";
  @state() private loading = true;
  @state() private error: { error: unknown } | null = null;
  @state() private downloading = false;
  @state() private downloadError: string | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }
  async #load(keepFailure = false): Promise<void> {
    this.loading = true;
    if (!keepFailure) this.#setError(null);
    try {
      const result = await this.api.listCopiedBills();
      this.rows = result.rows;
      this.timeZone = result.timeZone;
      this.#setError(null);
    } catch (error) {
      this.#setError({ error });
    } finally {
      this.loading = false;
    }
  }
  #setError(error: { error: unknown } | null): void {
    this.error = error;
    this.dispatchEvent(new CustomEvent("unreachable-change", { detail: this.#unreachable() }));
  }
  #unreachable(): boolean {
    return isUnreachableReadError(this.error?.error);
  }
  get hasRows(): boolean {
    return this.rows.length > 0;
  }
  retryConnectionRead(): Promise<void> | undefined {
    if (this.#unreachable()) return this.#load(true);
  }
  async #download(): Promise<void> {
    this.downloading = true;
    this.downloadError = null;
    try {
      const file = await this.api.downloadCopiedBills();
      saveFile(file.blob, file.fileName ?? "copied-bills.xlsx");
    } catch (error) {
      this.downloadError = codeOf(error);
    } finally {
      this.downloading = false;
    }
  }
  #time(value: string): string {
    return formatRecentMinute(value, currentLocale(), { timeZone: this.timeZone });
  }
  #ended(row: CopiedBillRow) {
    const ending =
      row.ending === "not_answered" ||
      row.ending === "sold_on_old_box" ||
      row.ending === "paid_on_old_box"
        ? t(`copied_bills.ending.${row.ending}`)
        : t(`orders.status.${row.ending}`);
    const answer = row.ending === "not_answered" ? null : row.answer;
    if (answer === null) return html`<span part="value">${ending}</span>`;
    const time = this.#time(answer.at);
    const who = answer.by === null ? time : `${answer.by}, ${time}`;
    return html`<span part="value">${ending}</span
      ><span part="mark"
        >${answer.kind === "normal" ? fill("copied_bills.normal_answer", { answer: who }) : who}</span
      >`;
  }
  #oldInvoice(row: CopiedBillRow) {
    const old = row.oldInvoice;
    if (old === null) return t("copied_bills.old.none");
    const status =
      old.source === "typed"
        ? t("copied_bills.old.typed")
        : t(`copied_bills.old.${old.source}_${old.paid ? "paid" : "unpaid"}`);
    return html`<span part="value">${old.number ?? t("copied_bills.old.not_known")}</span
      ><span part="mark">${status}</span>${old.correctives.map(
        (number) => html`<span part="mark">${number}</span>`,
      )}${
        row.twoInvoices === null
          ? nothing
          : html`<wt-lozenge tone="warning">${t("copied_bills.two_invoices")}</wt-lozenge
              ><span part="mark"
                >${fill("copied_bills.vat_old", { amount: money(row.twoInvoices.vatOld) })}</span
              >`
      }`;
  }
  #columns(): DataTableColumn<CopiedBillRow>[] {
    return [
      {
        key: "opened",
        choosable: "shown",
        label: t("orders.col.opened"),
        cell: (row) => this.#time(row.openedAt),
      },
      {
        key: "markedBy",
        choosable: "shown",
        label: t("copied_bills.marked_by"),
        cell: (row) => t(`copied_bills.marked_by.${row.markedBy}`),
      },
      {
        key: "bill",
        label: t("orders.col.bill"),
        cell: (row) =>
          row.orderNumber === null
            ? (row.label ?? "")
            : fill("orders.order_number", { number: String(row.orderNumber) }),
      },
      {
        key: "table",
        choosable: "shown",
        label: t("orders.col.table"),
        cell: (row) => row.tables.join(", ") || (row.counter ? t("orders.counter") : ""),
      },
      {
        key: "total",
        choosable: "shown",
        label: t("orders.col.total"),
        numeric: true,
        cell: (row) => money(row.total),
      },
      {
        key: "ended",
        choosable: "shown",
        label: t("copied_bills.ended"),
        cell: (row) => this.#ended(row),
      },
      {
        key: "invoice",
        choosable: "shown",
        label: t("orders.col.invoice"),
        cell: (row) =>
          row.invoices.map(
            (invoice) =>
              html`<span part="value">${invoice.number}</span>${invoice.correctives.map(
                  (number) => html`<span part="mark">${number}</span>`,
                )}`,
          ),
      },
      {
        key: "oldInvoice",
        label: t("copied_bills.old_invoice"),
        cell: (row) => this.#oldInvoice(row),
      },
    ];
  }
  override render() {
    const unreachable = this.#unreachable();
    return html`<h2>${t("copied_bills.title")}</h2>
      <p>${t("copied_bills.intro")}</p>
      <p>${this.timeZone ? fill("handover_intervals.zone", { zone: this.timeZone }) : ""}</p>
      <div class="controls">
        <wt-button .disabled=${this.loading} @click=${() => void this.#load()}
          >${t("copied_bills.refresh")}</wt-button
        >${
          this.canExport
            ? html`<wt-button
                data-test="download"
                ?loading=${this.downloading}
                @click=${() => void this.#download()}
                >${t("copied_bills.download")}</wt-button
              >`
            : nothing
        }
      </div>
      ${
        this.downloadError === null
          ? nothing
          : html`<p class="refusal" role="alert">${codeMessage(this.downloadError)}</p>`
      }
      ${
        unreachable && !this.hasRows && !this.loading
          ? nothing
          : html`<wt-data-table
              aria-label=${t("copied_bills.title")}
              viewKey="waitron.copied-bills.table"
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
              .rows=${this.rows}
              .columns=${this.#columns()}
              .rowKey=${(row: CopiedBillRow) => row.billId}
              .loading=${this.loading && !(unreachable && this.hasRows)}
              .loadingMessage=${t("copied_bills.loading")}
              .emptyMessage=${t("copied_bills.empty")}
              .readError=${
                this.error === null || unreachable
                  ? undefined
                  : {
                      ...dashboardReadError(this.error.error, t("copied_bills.load_failed")),
                      retry: () => this.#load(),
                    }
              }
            ></wt-data-table>`
      }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-copied-bills-list": CopiedBillsList;
  }
}
