import { css, html, nothing } from "lit";
import type {
  DiscoveredPrinter,
  PagePrinterJobSummary,
  PagePrinterRow,
  Printer,
  PrinterProfileOffer,
  PrinterStationName,
} from "../api/printing-api.js";
import { formatIsoMinute } from "../date-utils.js";
import type { StringKey } from "../i18n/strings.js";
import { fill, t } from "../i18n/t.js";

export const printerListStyles = css`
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
  }
  .printer-attention strong {
    color: var(--wt-color-text);
  }
  #printers-table::part(printer-meta) {
    max-inline-size: calc(var(--wt-space-6) * 7);
    white-space: normal;
  }
  #printers-table::part(printer-name) {
    max-inline-size: calc(var(--wt-space-6) * 6);
    white-space: normal;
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

export type PrinterListStatus = Hold | keyof typeof LIST_STATUS;
export const printerAttentionStatuses: PrinterListStatus[] = [
  "unreachable",
  "failed",
  ...(Object.keys(HOLD_STATUS) as Hold[]),
];

export function printerListStatus(facts: StatusFacts): PrinterListStatus {
  if (!facts.active) return "off";
  const local = facts.transport === "usb" || facts.transport === "bluetooth";
  // The practice printer has no physical agent reporting its USB key.
  if (local && facts.seenNow === false && facts.localKey !== "WAITRON-DEMO-PRINTER")
    return "unreachable";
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

export function renderPrinterListStatus(
  status: PrinterListStatus,
  pending: number | null,
  failureAt: string | null,
  carrier?: string,
) {
  const waiting = pending === null ? "" : fill("printers.list_waiting", { count: String(pending) });
  const attempt =
    failureAt === null
      ? ""
      : fill("printers.list_last_failed", { time: formatIsoMinute(failureAt).slice(-5) });
  const part =
    status === "unreachable"
      ? "job-failed"
      : status === "working"
        ? "job-done"
        : printerAttentionStatuses.includes(status)
          ? "job-held"
          : "";
  let detail = "";
  if (status === "unreachable")
    detail = [attempt || t("printers.list_no_agent_sees"), pending ? waiting : ""]
      .filter(Boolean)
      .join(" · ");
  if (isHold(status) || status === "failed") {
    const reason = isHold(status) ? t(HOLD_STATUS[status][1]) : attempt;
    detail = [reason, waiting].filter(Boolean).join(" · ");
  }
  if (status === "working" || status === "unused")
    detail =
      status === "working" && carrier
        ? fill("printers.list_carried_by", { name: carrier })
        : pending
          ? waiting
          : "";
  return html`<span part=${`job-status ${part}`}>${printerStatusLabel(status)}</span>${
      detail ? html`<div part="printer-meta">${detail}</div>` : nothing
    }`;
}

export function renderPrinterUses(profiles: PrinterProfileOffer[], stations: PrinterStationName[]) {
  const namesFor = (role: "receipt" | "payment_slip" | "invoice") =>
    profiles
      .filter(({ roles }) => roles.includes(role))
      .map(({ profileName }) => profileName)
      .sort();
  const receipts = namesFor("receipt");
  const slips = namesFor("payment_slip");
  const both = receipts.length > 0 && receipts.join("\0") === slips.join("\0");
  const uses = [
    [t(both ? "printers.list_receipts_and_slips" : "printers.use_receipt"), receipts],
    [t("printers.list_kitchen_tickets"), stations.map(({ stationName }) => stationName)],
    [t("printers.list_full_invoices"), namesFor("invoice")],
    [t("printers.use_payment_slip"), both ? [] : slips],
  ] as const;
  const lines = uses.filter(([, names]) => names.length > 0);
  return lines.length === 0
    ? html`<span part="printer-use printer-meta">${t("printers.list_nothing_yet")}</span>`
    : lines.map(
        ([kind, names]) => html`<div part="printer-use">${kind}: ${names.join(", ")}</div>`,
      );
}

export type PrinterTableRow = (
  { kind: "receipt"; printer: Printer } | { kind: "a4"; row: PagePrinterRow }
) & {
  status: PrinterListStatus;
  pending: number | null;
  lastPrint: string | null;
};

export function printerListRows(
  printers: Printer[],
  offices: PagePrinterRow[],
  summaries: ReadonlyMap<string, PagePrinterJobSummary>,
  devices: DiscoveredPrinter[],
  discoveryKnown: boolean,
): { rows: PrinterTableRow[]; reports: Map<string, DiscoveredPrinter> } {
  const reports = new Map<string, DiscoveredPrinter>();
  for (const report of devices) {
    if (!report.seenNow || report.printerId === null) continue;
    const previous = reports.get(report.printerId);
    if (previous === undefined || report.lastSeenAt > previous.lastSeenAt)
      reports.set(report.printerId, report);
  }
  const rows: PrinterTableRow[] = [
    ...printers.map((printer) => ({
      kind: "receipt" as const,
      printer,
      pending: printer.pendingJobs,
      lastPrint: printer.lastPrintAt,
      status: printerListStatus({
        ...printer,
        seenNow: discoveryKnown ? reports.has(printer.id) : undefined,
      }),
    })),
    ...offices.map((row) => {
      const summary = summaries.get(row.id);
      return {
        kind: "a4" as const,
        row,
        pending: summary?.pendingJobs ?? null,
        lastPrint: summary?.lastPrintAt ?? null,
        status: printerListStatus({ active: row.active, ...summary }),
      };
    }),
  ];
  return { rows, reports };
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
    <wt-icon slot="icon" name="warning" aria-hidden="true"></wt-icon>
    <span slot="message"><strong>${label}</strong> ${t("printers.list_shown_first")}</span>
  </wt-banner>`;
}
