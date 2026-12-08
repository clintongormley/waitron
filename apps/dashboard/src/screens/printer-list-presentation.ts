import type { DataTableColumn } from "@waitron/ui";
import { css, html, nothing, type TemplateResult } from "lit";
import type {
  DiscoveredPrinter,
  PagePrinterJobSummary,
  PagePrinterRow,
  PrintAgentRow,
  Printer,
  PrinterProfileOffer,
  PrinterStationName,
} from "../api/printing-api.js";
import type { StringKey } from "../i18n/strings.js";
import { transportName } from "../i18n/domain.js";
import { fill, t } from "../i18n/t.js";
import { relativeTime } from "../widgets/relative-time.js";

export const printerListStyles = css`
  wt-data-table::part(printer-meta) {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  wt-data-table::part(printer-name) {
    --wt-action-text-align: start;
    --wt-button-padding-inline: 0px;
    --wt-color-text: var(--wt-color-primary-text);
  }
  #printers-table::part(printer-working)::before {
    background: var(--wt-color-success-printer-dot);
  }
  #printers-table::part(printer-warning)::before {
    background: var(--wt-color-warning-printer-dot);
  }
  #printers-table::part(column-name) {
    min-inline-size: calc(var(--wt-space-6) * 5);
  }
  #printers-table::part(column-printerStatus) {
    min-inline-size: calc(var(--wt-space-6) * 6);
  }
  #printers-table::part(column-prints),
  #printers-table::part(column-reachedThrough),
  #printers-table::part(column-lastPrint),
  #printers-table::part(column-agent),
  #printers-table::part(column-paper),
  #printers-table::part(column-pending),
  #printers-table::part(printer-reached-through) {
    white-space: nowrap;
  }
  .page-heading {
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
    display: inline-block;
    max-inline-size: calc(var(--wt-space-6) * 6);
    white-space: normal;
  }
  .printer-list {
    container-type: inline-size;
  }
  @container (inline-size >= 1000px) {
    #printers-table {
      --wt-table-cell-padding-inline: var(--wt-space-2);
      --printer-status-width: calc(var(--wt-space-6) * 9);
    }
    #printers-table::part(printer-list-cell) {
      padding-block: var(--wt-space-2) var(--wt-space-3);
    }
    #printers-table::part(column-printerStatus) {
      min-inline-size: calc(var(--printer-status-width) + 2 * var(--wt-space-2));
    }
    #printers-table::part(printer-status-detail) {
      max-inline-size: var(--printer-status-width);
    }
    #printers-table::part(printer-connection-attempt) {
      max-inline-size: none;
      white-space: nowrap;
    }
  }
  @container (inline-size < 440px) {
    :is(#printers-table, #agents-table) {
      --wt-table-cell-padding-inline: var(--wt-space-2);
      --printer-columns-width: calc(
        100cqi - var(--wt-tap-min) - 6 * var(--wt-space-2) - var(--printer-column-inset, 0px)
      );
      --printer-name-width: calc(var(--printer-columns-width) * var(--printer-name-share, 0.43));
      --printer-second-width: calc(var(--printer-columns-width) - var(--printer-name-width));
    }
    #agents-table {
      --printer-column-inset: calc(2 * var(--wt-field-line-width));
      --printer-name-share: 0.42;
    }
    #printers-table::part(toolbar-search) {
      flex-basis: 0;
    }
    :is(#printers-table, #agents-table)::part(column-name) {
      min-inline-size: calc(var(--printer-name-width) + 2 * var(--wt-space-2));
    }
    #printers-table::part(column-printerStatus),
    #agents-table::part(column-host) {
      min-inline-size: calc(var(--printer-second-width) + 2 * var(--wt-space-2));
    }
    #printers-table::part(column-agent) {
      min-inline-size: calc(var(--wt-space-6) * 7);
    }
    #printers-table::part(column-paper) {
      min-inline-size: calc(var(--wt-space-6) * 3);
    }
    #printers-table::part(printer-prints) {
      white-space: nowrap;
    }
    #printers-table::part(printer-name),
    #printers-table::part(printer-meta),
    #printers-table::part(printer-list-status) {
      white-space: normal;
      overflow-wrap: anywhere;
    }
    #printers-table::part(printer-name),
    #agents-table::part(agent-name) {
      max-inline-size: var(--printer-name-width);
    }
    #printers-table::part(printer-list-status),
    #printers-table::part(printer-status-detail),
    #agents-table::part(agent-location) {
      max-inline-size: var(--printer-second-width);
    }
    #printers-table::part(printer-list-status) {
      display: inline-block;
    }
    .printer-attention::part(bar) {
      padding-block: var(--wt-space-2) var(--wt-space-3);
    }
    .printer-attention::part(content) {
      align-items: flex-start;
      flex-basis: 100%;
    }
    .printer-attention::part(action) {
      /* The hit area reaches into the lower padding, with its focus ring clear of the message. */
      margin-block-end: calc(-1 * var(--wt-space-3));
      margin-inline-start: var(--wt-space-6);
      --wt-action-padding: var(--wt-space-2) 0 0;
      --wt-focus-offset: -2px;
    }
  }
  [data-test="jobs-table"]:not([wrap-to-fit])::part(job-failed) {
    display: inline-block;
  }
  [data-test="jobs-table"]:not([wrap-to-fit])::part(job-failed),
  [data-test="jobs-table"]:not([wrap-to-fit])::part(job-reason) {
    max-inline-size: calc(6 * var(--wt-space-6));
  }
  [data-test="jobs-table"][wrap-to-fit] {
    --wt-table-cell-padding-inline: var(--wt-space-1);
  }
  [data-test="jobs-table"][wrap-to-fit]::part(column-status) {
    min-inline-size: calc(5 * var(--wt-space-6) + var(--wt-space-2));
  }
  [data-test="jobs-table"][wrap-to-fit]::part(column-attempts),
  [data-test="jobs-table"][wrap-to-fit]::part(column-queued),
  [data-test="jobs-table"][wrap-to-fit]::part(column-delivered),
  [data-test="jobs-table"][wrap-to-fit]::part(job-date) {
    white-space: nowrap;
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

export function printerStatusLabel(status: PrinterListStatus): string {
  return t(isHold(status) ? HOLD_STATUS[status][0] : LIST_STATUS[status]);
}

function renderPrinterListStatus(row: PrinterTableRow) {
  const { status, pending, failureAt } = row;
  const printer = row.kind === "receipt" ? row.printer : undefined;
  const carrier = printer?.holder?.personName ?? printer?.holder?.deviceName;
  const canAddAgain = printer !== undefined && status === "off";
  const waiting = pending ? fill("printers.list_waiting", { count: String(pending) }) : "";
  const attempt =
    failureAt === null
      ? ""
      : relativeTime(
          t(status === "failed" ? "printers.list_last_print_failed" : "printers.list_last_failed"),
          failureAt,
        );
  const part =
    status === "unreachable"
      ? "job-failed"
      : status === "working"
        ? "printer-working"
        : printerAttentionStatuses.includes(status)
          ? "job-held printer-warning"
          : "";
  let detail: string | TemplateResult = "";
  if (status === "unreachable" || isHold(status) || status === "failed") {
    const reason = isHold(status)
      ? t(HOLD_STATUS[status][1])
      : attempt || (status === "unreachable" ? t("printers.list_no_agent_sees") : "");
    detail = reason && waiting ? html`${reason}${"\u00a0· "}${waiting}` : reason || waiting;
  }
  if (canAddAgain) detail = t("printers.add_again_hint");
  if (status === "working" || status === "unused")
    detail =
      status === "working" && carrier
        ? fill("printers.list_carried_by", { name: carrier })
        : waiting;
  return html`<span part=${`printer-list-status job-status ${part}`}
      >${printerStatusLabel(status)}</span
    >${
      detail
        ? html`<div
            part=${`printer-meta printer-status-detail${status === "unreachable" && attempt ? " printer-connection-attempt" : ""}`}
            data-test=${canAddAgain ? `printer-add-again-${printer.id}` : nothing}
          >
            ${detail}
          </div>`
        : nothing
    }`;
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

export function printerTime(
  at: string | null,
  options?: Parameters<typeof relativeTime>[2],
): string | TemplateResult {
  return at === null ? t("printers.last_seen_never") : relativeTime("{time}", at, options);
}

export function printerReach(
  row: PrinterTableRow,
  agents: PrintAgentRow[],
  discovered: DiscoveredPrinter[],
): string {
  if (row.kind === "a4") return row.row.agentName ?? "—";
  const printer = row.printer;
  if (printer.transport === "cloud_poll") return "—";
  if (printer.transport === "network_tcp") {
    return agents.find((agent) => agent.id === printer.lastPrintAgentId)?.name ?? "—";
  }
  let report: DiscoveredPrinter | undefined;
  for (const device of discovered) {
    if (
      device.printerId === printer.id &&
      device.seenNow &&
      (!report || device.lastSeenAt > report.lastSeenAt)
    ) {
      report = device;
    }
  }
  return report?.agentName
    ? fill("printers.name_with_transport", {
        name: report.agentName,
        transport: transportName(printer.transport),
      })
    : "—";
}

export function printerUses(
  row: PrinterTableRow,
  profiles: PrinterProfileOffer[],
  stations: PrinterStationName[],
  usageRead: ReadonlySet<"profiles" | "stations">,
): TemplateResult | string {
  const assigned =
    row.kind === "a4"
      ? profiles.filter((offer) => offer.pagePrinterId === row.row.id)
      : profiles.filter((offer) => offer.printerId === row.printer.id);
  const profileNames = (role: PrinterProfileOffer["roles"][number]) =>
    [
      ...new Set(
        assigned.filter((offer) => offer.roles.includes(role)).map((offer) => offer.profileName),
      ),
    ].sort((a, b) => a.localeCompare(b));
  const uses: [StringKey, string[]][] = [];
  if (row.kind === "a4") {
    uses.push(["printers.list_full_invoices", profileNames("invoice")]);
  } else {
    const id = row.printer.id;
    const receipts = profileNames("receipt");
    const slips = profileNames("payment_slip");
    if (
      receipts.length > 0 &&
      receipts.length === slips.length &&
      receipts.every((name, i) => name === slips[i])
    ) {
      uses.push(["printers.list_receipts_and_slips", receipts]);
    } else {
      uses.push(["printers.use_receipt", receipts], ["printers.use_payment_slip", slips]);
    }
    uses.push([
      "printers.list_kitchen_tickets",
      stations.filter(({ printerId }) => printerId === id).map(({ stationName }) => stationName),
    ]);
    uses.push(
      ["printers.use_invoice", profileNames("invoice")],
      ["printers.use_cash_drawer", profileNames("cash_drawer")],
    );
  }
  const lines = uses.filter(([, names]) => names.length > 0);
  if (lines.length > 0) {
    return html`${lines.map(([label, names]) => html`<div part="printer-prints">${fill("printers.used_by_profile", { profile: t(label), uses: names.join(", ") })}</div>`)}`;
  }
  return usageRead.has("profiles") && (row.kind === "a4" || usageRead.has("stations"))
    ? html`<span part="printer-meta">${t("printers.list_prints_nothing")}</span>`
    : "—";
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
  return [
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
}

export function printerStatusColumn(): DataTableColumn<PrinterTableRow> {
  const statuses: PrinterListStatus[] = [...printerAttentionStatuses, "off", "unused", "working"];
  return {
    key: "printerStatus",
    label: t("printers.status"),
    filter: {
      label: t("printers.status"),
      allLabel: t("printers.filter_status_all"),
      multiple: true,
      value: (r) => r.status,
      options: statuses.map((value) => ({ value, label: printerStatusLabel(value) })),
    },
    cell: renderPrinterListStatus,
  };
}

export function printerAttentionGroup(row: PrinterTableRow): number {
  if (row.status === "unreachable") return 0;
  return printerAttentionStatuses.includes(row.status) ? 1 : 2;
}

export function renderPrinterAttention(rows: PrinterTableRow[], showOnly?: () => void) {
  const count = rows.filter((row) => printerAttentionStatuses.includes(row.status)).length;
  if (count === 0) return nothing;
  const label =
    count === 1
      ? t("printers.list_attention_one")
      : fill("printers.list_attention_many", { count: String(count) });
  return html`<wt-banner
    class="printer-attention"
    data-test="printer-attention"
    action-label=${showOnly ? t("printers.list_show_attention") : ""}
    action-variant="link"
    @wt-banner-action=${showOnly}
  >
    <wt-icon slot="icon" name="error" aria-hidden="true"></wt-icon>
    <span slot="message"
      ><strong>${label}</strong>${
        showOnly
          ? ` ${t(count === 1 ? "printers.list_shown_first_one" : "printers.list_shown_first")}`
          : nothing
      }</span
    >
  </wt-banner>`;
}

const listNoticeCopy = {
  testPageSent: { test: "print-test-page-notice", key: "printers.test_page_sent", param: "name" },
  everyStation: { test: "every-station-notice", key: "printers.every_station_done", param: "name" },
  pairedAgain: { test: "pair-again-done", key: "printers.pair_again_done", param: "printer" },
} as const;

export const PRINTER_NOTICE_MS = 4000;

export function printerListNotice(
  kind: keyof typeof listNoticeCopy,
  name: string | null,
  dismiss: () => void,
): TemplateResult | typeof nothing {
  if (name === null) return nothing;
  const { test, key, param } = listNoticeCopy[kind];
  return html`<wt-notice
    class="sent"
    data-test=${test}
    .duration=${PRINTER_NOTICE_MS}
    @wt-notice-gone=${dismiss}
    >${fill(key, { [param]: name })}</wt-notice
  >`;
}
