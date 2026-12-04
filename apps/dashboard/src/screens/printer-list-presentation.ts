import type { DataTableColumn } from "@waitron/ui";
import { createLabelComparator, formatClockTime } from "@waitron/shared";
import { css, html, nothing } from "lit";
import type {
  DiscoveredPrinter,
  PagePrinterJobSummary,
  PagePrinterRow,
  Printer,
} from "../api/printing-api.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { formatRecentMinute } from "../date-utils.js";

export const printerListStyles = css`
  wt-data-table::part(printer-meta) {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  wt-data-table::part(printer-name) {
    overflow-wrap: anywhere;
    --wt-action-text-align: start;
    --wt-button-justify: start;
    --wt-button-padding-inline: 0px;
    --wt-color-text: var(--wt-color-primary-text);
  }
  #printers-table::part(printer-working)::before {
    background: var(--wt-color-printer-working-dot);
  }
  #printers-table::part(printer-warning)::before {
    background: var(--wt-color-printer-warning-dot);
  }
  .page-heading,
  .agent-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-2);
  }
  .page-heading .title {
    margin: 0;
  }
  .page-heading wt-button {
    min-inline-size: 0;
  }
  .page-lead,
  .printer-attention [slot="message"] {
    color: var(--wt-color-text-muted);
  }
  .page-lead {
    margin-block: var(--wt-space-2) var(--wt-space-4);
  }
  .agent-actions {
    justify-content: end;
  }
  .printer-attention {
    margin-block: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }
  .printer-attention wt-icon {
    color: var(--wt-color-danger);
    flex: none;
    width: var(--wt-space-5);
    height: var(--wt-space-5);
  }
  .printer-attention::part(bar) {
    gap: 0 var(--wt-space-3);
    padding-block: var(--wt-space-1);
  }
  .printer-attention::part(action) {
    --wt-tap-min: var(--wt-space-6);
    --wt-action-padding: 0px;
  }
  .printer-attention strong {
    color: var(--wt-color-text);
  }
  #printers-table::part(printer-meta) {
    max-inline-size: calc(var(--wt-space-6) * 7);
    white-space: normal;
  }
  #printers-table::part(printer-status-detail) {
    margin-block-start: calc(var(--wt-space-1) / 2);
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
  }
  #printers-table::part(printer-last-printed) {
    white-space: nowrap;
  }
  #printers-table::part(printer-name) {
    max-inline-size: calc(var(--wt-space-6) * 6);
    white-space: normal;
  }
  .printer-list {
    container-type: inline-size;
  }
  @container (inline-size < 440px) {
    #printers-table {
      --wt-table-cell-padding-inline: var(--wt-space-2);
      --printer-columns-width: calc(100cqi - var(--wt-tap-min) - 6 * var(--wt-space-2));
      --printer-name-width: calc(var(--printer-columns-width) * 0.43);
      --printer-status-width: calc(var(--printer-columns-width) - var(--printer-name-width));
    }
    #printers-table::part(toolbar-search) {
      flex-basis: 0;
    }
    #printers-table::part(column-name) {
      min-inline-size: calc(var(--printer-name-width) + 2 * var(--wt-space-2));
    }
    #printers-table::part(column-printerStatus) {
      min-inline-size: calc(var(--printer-status-width) + 2 * var(--wt-space-2));
    }
    #printers-table::part(column-agent) {
      min-inline-size: calc(var(--wt-space-6) * 7);
    }
    #printers-table::part(column-paper) {
      min-inline-size: calc(var(--wt-space-6) * 3);
    }
    #printers-table::part(printer-name),
    #printers-table::part(printer-meta),
    #printers-table::part(printer-list-status) {
      white-space: normal;
      overflow-wrap: anywhere;
    }
    #printers-table::part(printer-name),
    #printers-table::part(printer-name-detail) {
      max-inline-size: var(--printer-name-width);
    }
    #printers-table::part(printer-list-status),
    #printers-table::part(printer-status-detail) {
      max-inline-size: var(--printer-status-width);
    }
    #printers-table::part(printer-list-status) {
      display: inline-block;
    }
    .printer-attention::part(content) {
      flex-basis: 100%;
    }
    .printer-attention::part(action) {
      margin-inline-start: var(--wt-space-6);
    }
  }
`;

type Hold = NonNullable<PagePrinterJobSummary["printerHold"]>;
type StatusFacts = Pick<Printer, "active"> &
  Partial<Pick<Printer, "transport" | "localKey" | "lastDeliveryFailure" | "lastPrintAt">> &
  Partial<Pick<PagePrinterJobSummary, "printerHold">> & { seenNow?: boolean };

const HOLD_STATUS = {
  paper_out: ["printers.list_paper_out", "printers.list_add_paper"],
  paper_jam: ["printers.list_paper_jam", "printers.list_clear_jam"],
  cover_open: ["printers.list_cover_open", "printers.list_close_cover"],
  tray_missing: ["printers.list_tray_missing", "printers.list_fit_tray"],
  ink_or_toner_out: ["printers.list_ink_out", "printers.list_replace_ink"],
  output_full: ["printers.list_output_full", "printers.list_empty_output"],
  paused: ["printers.list_paused", "printers.list_resume_printer"],
  stopped: ["printers.list_stopped", "printers.list_check_printer"],
} as const satisfies Record<Hold, readonly [StringKey, StringKey]>;

const LIST_STATUS = {
  unreachable: "printers.list_unreachable",
  failed: "printers.list_failed",
  off: "printers.list_off",
  unused: "printers.list_unused",
  working: "printers.list_working",
} as const satisfies Record<string, StringKey>;

type PrinterListStatus = Hold | keyof typeof LIST_STATUS;
export const printerAttentionStatuses: PrinterListStatus[] = [
  "unreachable",
  "failed",
  ...(Object.keys(HOLD_STATUS) as Hold[]),
];

function missingLocalReport(facts: StatusFacts): boolean {
  const local = facts.transport === "usb" || facts.transport === "bluetooth";
  // The practice printer has no physical agent reporting its USB key.
  return local && facts.seenNow === false && facts.localKey !== "WAITRON-DEMO-PRINTER";
}

export function printerListStatus(facts: StatusFacts): PrinterListStatus {
  if (!facts.active) return "off";
  if (missingLocalReport(facts)) return "unreachable";
  const failure = facts.lastDeliveryFailure;
  if (failure && failure !== "print_job.delivery_failed") return "unreachable";
  if (facts.printerHold) return facts.printerHold;
  if (failure) return "failed";
  return facts.lastPrintAt ? "working" : "unused";
}

function isHold(status: PrinterListStatus): status is Hold {
  return Object.hasOwn(HOLD_STATUS, status);
}

function printerStatusLabel(status: PrinterListStatus): string {
  return t(isHold(status) ? HOLD_STATUS[status][0] : LIST_STATUS[status]);
}

function renderPrinterListStatus(
  status: PrinterListStatus,
  pending: number | null,
  failureAt: string | null,
  carrier?: string,
) {
  const waiting = pending ? fill("printers.list_waiting", { count: String(pending) }) : "";
  const attempt =
    failureAt === null
      ? ""
      : fill("printers.list_last_failed", { time: formatClockTime(failureAt) });
  const part =
    status === "unreachable"
      ? "job-failed"
      : status === "working"
        ? "printer-working"
        : printerAttentionStatuses.includes(status)
          ? "job-held printer-warning"
          : "";
  let detail = "";
  if (status === "unreachable")
    detail = [attempt || t("printers.list_no_agent_sees"), waiting].filter(Boolean).join(" · ");
  if (isHold(status) || status === "failed") {
    const reason = isHold(status) ? t(HOLD_STATUS[status][1]) : attempt;
    detail = [reason, waiting].filter(Boolean).join(" · ");
  }
  if (status === "working" || status === "unused")
    detail =
      status === "working" && carrier
        ? fill("printers.list_carried_by", { name: carrier })
        : waiting;
  return html`<span part=${`printer-list-status job-status ${part}`}
      >${printerStatusLabel(status)}</span
    >${detail ? html`<div part="printer-meta printer-status-detail">${detail}</div>` : nothing}`;
}

export type PrinterTableRow = (
  { kind: "receipt"; printer: Printer } | { kind: "a4"; row: PagePrinterRow }
) & {
  status: PrinterListStatus;
  pending: number | null;
  failureAt: string | null;
};

export function printerListName(row: PrinterTableRow): string {
  return row.kind === "receipt" ? row.printer.name : row.row.name;
}

export function printerLastPrinted(at: string | null): string {
  return at === null ? t("printers.last_seen_never") : formatRecentMinute(at);
}

export function printerListRows(
  printers: Printer[],
  offices: PagePrinterRow[],
  summaries: ReadonlyMap<string, PagePrinterJobSummary>,
  devices: DiscoveredPrinter[],
  discoveryKnown: boolean,
): PrinterTableRow[] {
  const seen = new Set(
    devices.filter((report) => report.seenNow).map((report) => report.printerId),
  );
  const rows: PrinterTableRow[] = [
    ...printers.map((printer) => {
      const facts = { ...printer, seenNow: discoveryKnown ? seen.has(printer.id) : undefined };
      return {
        kind: "receipt" as const,
        printer,
        pending: printer.pendingJobs,
        failureAt: missingLocalReport(facts) ? null : printer.lastDeliveryFailureAt,
        status: printerListStatus(facts),
      };
    }),
    ...offices.map((row) => {
      const summary = summaries.get(row.id);
      return {
        kind: "a4" as const,
        row,
        pending: summary?.pendingJobs ?? null,
        failureAt: summary?.lastDeliveryFailureAt ?? null,
        status: printerListStatus({ active: row.active, ...summary }),
      };
    }),
  ];
  const compare = createLabelComparator(currentLocale());
  return rows.sort((a, b) => compare(printerListName(a), printerListName(b)));
}

export function printerStatusColumn(): DataTableColumn<PrinterTableRow> {
  const statuses: PrinterListStatus[] = [...printerAttentionStatuses, "off", "unused", "working"];
  return {
    key: "printerStatus",
    label: t("printers.status"),
    filter: {
      label: t("printers.status"),
      allLabel: t("printers.filter_status_all"),
      multiple: {
        countLabel: (count) => fill("printers.filter_status_count", { count: String(count) }),
      },
      value: (r) => r.status,
      options: statuses.map((value) => ({ value, label: printerStatusLabel(value) })),
    },
    cell: (r) => {
      const holder = r.kind === "receipt" ? r.printer.holder : null;
      return renderPrinterListStatus(
        r.status,
        r.pending,
        r.failureAt,
        holder?.personName ?? holder?.deviceName,
      );
    },
  };
}

export function printerAttentionGroup(row: PrinterTableRow): number {
  return printerAttentionStatuses.includes(row.status) ? 0 : 1;
}

export function renderPrinterAttention(rows: PrinterTableRow[], showOnly: () => void) {
  const count = rows.filter((row) => printerAttentionGroup(row) === 0).length;
  if (count === 0) return nothing;
  const label =
    count === 1
      ? t("printers.list_attention_one")
      : fill("printers.list_attention_many", { count: String(count) });
  return html`<wt-banner
    class="printer-attention"
    data-test="printer-attention"
    action-label=${t("printers.list_show_attention")}
    action-variant="link"
    @wt-banner-action=${showOnly}
  >
    <wt-icon slot="icon" name="error" aria-hidden="true"></wt-icon>
    <span slot="message"><strong>${label}</strong> ${t("printers.list_shown_first")}</span>
  </wt-banner>`;
}
