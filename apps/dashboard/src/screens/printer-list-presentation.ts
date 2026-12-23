import type { DataTableColumn } from "@waitron/ui";
import type { TablePhoneRow } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { css, html, nothing, type TemplateResult } from "lit";
import type {
  DiscoveredPrinter,
  PagePrinterJobSummary,
  PagePrinterRow,
  PrintAgentRow,
  Printer,
  PrinterProfileOffer,
  PrinterStationName,
  VenuePrinters,
  VenuePrintersView,
} from "../api/printing-api.js";
import type { StringKey } from "../i18n/strings.js";
import { transportName } from "../i18n/domain.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { relativeTime } from "../widgets/relative-time.js";
import "../widgets/status-dot.js";

export const printerListStyles = css`
  wt-data-table::part(printer-meta) {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  #printers-table::part(printer-list-status) {
    --wt-color-success: var(--wt-color-success-printer-dot);
    --wt-color-warning: var(--wt-color-warning-printer-dot);
  }
  #printers-table:not([phone-rows])::part(column-name) {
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
    display: block;
    margin-block-start: calc(var(--wt-space-1) / 2);
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
  }
  wt-data-table::part(page-printer-test-page) {
    display: block;
    padding-inline-start: var(--wt-space-4);
    font-size: var(--wt-font-size-sm);
    max-width: calc(2 * var(--wt-cell-name-max-width));
    white-space: normal;
  }
  #printers-table[phone-rows]::part(phone-row-end) {
    flex: none;
    max-inline-size: 60%;
    text-wrap: wrap;
    text-align: end;
    overflow-wrap: anywhere;
  }
  #printers-table[phone-rows]::part(printer-meta),
  #printers-table[phone-rows]::part(page-printer-test-page) {
    max-inline-size: none;
    padding-inline-start: 0;
    overflow-wrap: anywhere;
    font-size: inherit;
  }
  #printers-table::part(printer-last-printed) {
    white-space: nowrap;
  }
  #printers-table:not([phone-rows])::part(printer-name) {
    display: inline-block;
    max-inline-size: calc(var(--wt-space-6) * 6);
    white-space: normal;
  }
  .printer-list {
    container-type: inline-size;
  }
  @container (inline-size < 1000px) {
    /* With the dense cell's own padding, leaves the same room as the wider list's cells. */
    #printers-table:not([phone-rows])::part(printer-status-detail) {
      margin-block-end: calc(var(--wt-space-3) - var(--wt-table-cell-padding-block));
    }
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
  @container (inline-size < 1000px) {
    #printers-table:not([phone-rows])::part(printer-lines-cell) {
      padding-block-end: var(--wt-space-2);
    }
  }
  @container (inline-size < 440px) {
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
  [data-test="jobs-table"]:not([phone-rows])::part(job-failed) {
    display: inline-block;
  }
  [data-test="jobs-table"]:not([phone-rows])::part(job-failed),
  [data-test="jobs-table"]:not([phone-rows])::part(job-reason) {
    max-inline-size: calc(6 * var(--wt-space-6));
  }
  [data-test="jobs-table"][phone-rows]::part(phone-row-end) {
    max-inline-size: 60%;
    text-align: end;
    white-space: normal;
    overflow-wrap: anywhere;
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

const DEMO_PRINTER_KEY = "WAITRON-DEMO-PRINTER";

function missingLocalReport(facts: StatusFacts): boolean {
  const local = facts.transport === "usb" || facts.transport === "bluetooth";
  // The practice printer has no physical agent reporting its USB key.
  return local && facts.seenNow === false && facts.localKey !== DEMO_PRINTER_KEY;
}

/** Neither a printer that fetches its own jobs nor the practice printer prints through an agent. */
function printsThroughAgent(facts: StatusFacts): boolean {
  return facts.transport !== "cloud_poll" && facts.localKey !== DEMO_PRINTER_KEY;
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

/** `agents` are an office printer's own agent, or every agent for the rest; undefined until read. */
function listStatus(
  facts: StatusFacts,
  agents: PrintAgentRow[] | undefined,
): Pick<PrinterTableRow, "status" | "agentSilent"> {
  const status = printerListStatus(facts);
  const active = agents?.filter((agent) => agent.active);
  if (
    active === undefined ||
    active.some((agent) => agent.answering) ||
    !(status === "working" || status === "unused" || status === "unreachable") ||
    !printsThroughAgent(facts)
  )
    return { status, agentSilent: false };
  return { status: "unreachable", agentSilent: active.length > 0 };
}

/** Why a printer with no failed attempt can't be reached. */
export function printerUnreachableReason({ agentSilent }: PrinterTableRow): string {
  return t(agentSilent ? "printers.list_agent_silent" : "printers.list_no_agent_sees");
}

function isHold(status: PrinterListStatus): status is Hold {
  return Object.hasOwn(HOLD_STATUS, status);
}

export function printerStatusLabel(status: PrinterListStatus): string {
  return t(isHold(status) ? HOLD_STATUS[status][0] : LIST_STATUS[status]);
}

function printerStatusParts(row: PrinterTableRow) {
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
  let detail: string | TemplateResult = "";
  if (status === "unreachable" || isHold(status) || status === "failed") {
    const reason = isHold(status)
      ? t(HOLD_STATUS[status][1])
      : attempt || (status === "unreachable" ? printerUnreachableReason(row) : "");
    detail = reason && waiting ? html`${reason}${"\u00a0· "}${waiting}` : reason || waiting;
  }
  if (canAddAgain) detail = t("printers.add_again_hint");
  if (status === "working" || status === "unused")
    detail =
      status === "working" && carrier
        ? fill("printers.list_carried_by", { name: carrier })
        : waiting;
  const tone =
    status === "working"
      ? "success"
      : status === "unreachable"
        ? "danger"
        : printerAttentionStatuses.includes(status)
          ? "warning"
          : "muted";
  const part = {
    success: "",
    danger: "job-failed",
    warning: "job-held",
    muted: "",
  }[tone];
  return {
    end: html`<span part=${`printer-list-status job-status ${part}`}
      ><dashboard-status-dot tone=${tone}></dashboard-status-dot>${printerStatusLabel(status)}</span
    >`,
    detail: detail
      ? html`<span
          part=${`printer-meta printer-status-detail${status === "unreachable" && attempt ? " printer-connection-attempt" : ""}`}
          data-test=${canAddAgain ? `printer-add-again-${printer.id}` : nothing}
        >
          ${detail}
        </span>`
      : nothing,
  };
}

export type PrinterTableRow = (
  { kind: "receipt"; printer: Printer } | { kind: "a4"; row: PagePrinterRow }
) & {
  status: PrinterListStatus;
  /** Can't be reached: it has active agents and none of them answers. */
  agentSilent: boolean;
  pending: number | null;
  failureAt: string | null;
};

export function printerRowId(r: PrinterTableRow): string {
  return r.kind === "receipt" ? r.printer.id : r.row.id;
}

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

/** Every read of the printers' uses; "venue" answers only for a person allowed to read it. */
export const PRINTER_USAGE_READS = ["profiles", "stations", "venue"] as const;
export type PrinterUsageKind = (typeof PRINTER_USAGE_READS)[number];
export type PrinterUsageRead = ReadonlySet<PrinterUsageKind>;
export type VenuePrinterChoice = Pick<VenuePrinters, "receiptPrinterId" | "invoicePrinterId">;

/** What the screen has read of the printers' uses. */
export interface PrinterUsage {
  profiles: PrinterProfileOffer[];
  stations: PrinterStationName[];
  /** The reads that answered: without one, no usage does not mean none. */
  read: PrinterUsageRead;
  /** Unread, or not readable by this person, when undefined. */
  venue?: VenuePrintersView;
}

const VENUE_USES = [
  ["receiptPrinterId", "printers.prints_venue_receipts", "receipt"],
  ["invoicePrinterId", "printers.prints_venue_invoices", "invoice"],
] as const;

/** The venue's choices naming printer `id`: its line's words and which choice it is. */
export function venueUses(id: string, venue: VenuePrinterChoice | undefined) {
  return VENUE_USES.filter(([field]) => venue?.[field] === id).map(
    ([, label, role]) => [label, role] as const,
  );
}

/** The names of the departments whose receipts printer `id` prints. */
export function departmentReceiptNames(id: string, venue: VenuePrintersView | undefined): string[] {
  return (venue?.departmentReceipts ?? [])
    .filter(({ printerId }) => printerId === id)
    .map(({ departmentName }) => departmentName);
}

function printerUseLines(
  row: PrinterTableRow,
  { profiles, stations, venue }: PrinterUsage,
): [StringKey, string[]][] {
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
  for (const [label] of venueUses(printerRowId(row), venue))
    uses.push([label, [t("printers.prints_booking_payments")]]);
  uses.push([
    "printers.prints_department_receipts",
    departmentReceiptNames(printerRowId(row), venue),
  ]);
  return uses.filter(([, names]) => names.length > 0);
}

export const printerCellParts = (row: PrinterTableRow, usage: PrinterUsage): string =>
  `printer-list-cell${printerUseLines(row, usage).length > 1 ? " printer-lines-cell" : ""}`;

function printerUsageRead(row: PrinterTableRow, usageRead: PrinterUsageRead): boolean {
  return (
    usageRead.has("profiles") &&
    usageRead.has("venue") &&
    (row.kind === "a4" || usageRead.has("stations"))
  );
}

export function printerUses(row: PrinterTableRow, usage: PrinterUsage): TemplateResult | string {
  const lines = printerUseLines(row, usage);
  if (lines.length > 0) {
    return html`${lines.map(([label, names]) => html`<div part="printer-prints">${fill("printers.used_by_profile", { profile: t(label), uses: names.join(", ") })}</div>`)}`;
  }
  return printerUsageRead(row, usage.read)
    ? html`<span part="printer-meta">${t("printers.list_prints_nothing")}</span>`
    : "—";
}

export function printerPhoneRow(
  row: PrinterTableRow,
  usage: PrinterUsage,
  testPage: TemplateResult | typeof nothing,
): TablePhoneRow {
  const id = printerRowId(row);
  const purposes = printerUseLines(row, usage).map(([label]) => label);
  if (purposes[0] === "printers.use_receipt" && purposes[1] === "printers.use_payment_slip")
    purposes.splice(0, 2, "printers.list_receipts_and_slips");
  const uses = purposes
    .map((key, index) => {
      const label = t(key);
      return index === 0
        ? label
        : label.replace(/^./u, (first) => first.toLocaleLowerCase(currentLocale()));
    })
    .join("\u00a0· ");
  const { end, detail } = printerStatusParts(row);
  const assignment =
    uses || (printerUsageRead(row, usage.read) ? t("printers.list_prints_nothing_phone") : "");
  return {
    title: html`<span part="printer-name" data-test=${`printer-row-${id}`}
      >${printerListName(row)}</span
    >`,
    end,
    detail:
      detail === nothing && testPage === nothing
        ? assignment
        : html`${assignment}${detail}${testPage}`,
  };
}

export function printerListRows(
  printers: Printer[],
  offices: PagePrinterRow[],
  summaries: ReadonlyMap<string, PagePrinterJobSummary>,
  devices: DiscoveredPrinter[],
  discoveryKnown: boolean,
  agents?: PrintAgentRow[],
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
        ...listStatus(facts, agents),
      };
    }),
    ...offices.map((row) => {
      const summary = summaries.get(row.id);
      return {
        kind: "a4" as const,
        row,
        pending: summary?.pendingJobs ?? null,
        failureAt: summary?.lastDeliveryFailureAt ?? null,
        ...listStatus(
          { active: row.active, ...summary },
          agents?.filter(({ id }) => id === row.agentId),
        ),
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
    cell: (row) => {
      const { end, detail } = printerStatusParts(row);
      return html`${end}${detail}`;
    },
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
