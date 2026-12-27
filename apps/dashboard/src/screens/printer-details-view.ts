import { printerAddress } from "./discovered-printer-agent-details.js";
import { deviceProfileAddress } from "../navigation.js";
import { cardFrameStyles } from "@waitron/ui";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { css, html, nothing, type TemplateResult } from "lit";
import type {
  PagePrinterRow,
  PrintAgentRow,
  Printer,
  PrinterProfileOffer,
  PrinterStationName,
} from "../api/printing-api.js";
import { transportName } from "../i18n/domain.js";
import { holderText } from "../i18n/equipment.js";
import type { StringKey } from "../i18n/strings.js";
import { fill, t } from "../i18n/t.js";
import { jobReason } from "../widgets/printer-job-status.js";
import { relativeTime } from "../widgets/relative-time.js";
import { settingsRows, type SettingsRow } from "../widgets/settings-card.js";
import {
  printerAttentionStatuses,
  printerStatusLabel,
  printerUnreachableReason,
  printerTime,
  PRINTER_USAGE_READS,
  departmentReceiptNames,
  venueUses,
  type PrinterTableRow,
  type PrinterUsage,
} from "./printer-list-presentation.js";

export const printerDetailsStyles = css`
  ${emptyReadMessageStyles}
  .printer-details-window::part(dialog) {
    height: fit-content;
  }
  .status-grid {
    display: grid;
    gap: var(--wt-space-4);
  }
  .status-grid h3 {
    margin: 0 0 var(--wt-space-2);
    font-size: var(--wt-font-size-lg);
  }
  .printer-summary {
    ${cardFrameStyles}
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-3);
    border-radius: var(--wt-radius-md);
  }
  .printer-summary[data-tone="danger"] {
    background: var(--wt-color-notice-danger-tint);
    border-color: var(--wt-color-danger-pulse-dim);
  }
  .printer-summary[data-tone="warning"] {
    background: var(--wt-color-notice-warning-tint);
    border-color: var(--wt-color-warning-pulse-dim);
  }
  .printer-summary wt-icon {
    inline-size: var(--wt-space-5);
    block-size: var(--wt-space-5);
    color: var(--wt-color-warning);
    flex: none;
  }
  .printer-summary[data-tone="danger"] wt-icon {
    color: var(--wt-color-danger);
  }
  .printer-summary h3,
  .printer-summary p {
    margin: 0;
  }
  .printer-summary-body {
    min-width: 0;
  }
  .printer-summary h3 {
    font-size: var(--wt-font-size-md);
  }
  .printer-summary p {
    color: var(--wt-color-text-muted);
  }
  .printer-summary wt-button {
    margin-block: calc((1lh - var(--wt-tap-min)) / 2);
    --wt-action-text: var(--wt-color-text);
  }
  .printer-details .settings-rows {
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    gap: var(--wt-space-2) var(--wt-space-4);
  }
  .printer-details .settings-rows dd {
    margin: 0;
  }
  .used-by-nothing {
    ${cardFrameStyles}
  }
  .used-by a {
    display: inline-flex;
    align-items: flex-start;
    vertical-align: top;
    min-height: var(--wt-tap-min);
    color: var(--wt-color-primary-text);
  }
  /* The tap target can extend into the next row when that row has no links. */
  .used-by dd:has(+ dt + dd):not(:has(+ dt + dd a)) > a:only-child {
    margin-block-end: calc(1lh - var(--wt-tap-min));
  }
  .used-by a:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
`;

interface PrinterDetails {
  /** Its `read` holds only the reads that answered and are not failing. */
  usage: PrinterUsage;
  canChangeProfiles: boolean;
  canOpen: (screen: "venue-operations" | "prep-stations") => boolean;
  reach: string;
  lastPrintAgent?: Pick<PrintAgentRow, "name" | "onThisBox">;
  lastPrintAt: string | null;
  lastFailure: Printer["lastDeliveryFailure"];
  afterConnection: TemplateResult | typeof nothing;
  seeJobs: (event: Event) => void;
}

export function renderPrinterDetails(
  row: PrinterTableRow,
  details: PrinterDetails,
): TemplateResult {
  return row.kind === "receipt"
    ? renderReceiptDetails(row.printer, row, details)
    : renderOfficeDetails(row.row, row, details);
}

function renderSummary(row: PrinterTableRow, details: PrinterDetails): TemplateResult {
  const { status, failureAt } = row;
  const pending = row.pending ?? 0;
  const { lastPrintAt, lastPrintAgent, lastFailure } = details;
  const failed = status === "failed" || status === "unreachable";
  const tone =
    status === "unreachable"
      ? "danger"
      : printerAttentionStatuses.includes(status)
        ? "warning"
        : nothing;
  const failure =
    failed && failureAt && lastFailure
      ? relativeTime(
          fill("printers.summary_failure", {
            cause:
              lastFailure === "print_job.could_not_connect"
                ? t("printers.summary_could_not_connect")
                : jobReason(lastFailure),
          }),
          failureAt,
        )
      : status === "unreachable"
        ? `${printerUnreachableReason(row)}.`
        : "";
  const latest = lastPrintAt
    ? t(
        status !== "working" || !lastPrintAgent
          ? "printers.summary_printed"
          : lastPrintAgent.onThisBox
            ? "printers.summary_printed_box"
            : "printers.summary_printed_via",
      )
        .split(/(\{agent\}|\{time\})/)
        .map((part) =>
          part === "{agent}"
            ? lastPrintAgent?.name
            : part === "{time}"
              ? printerTime(lastPrintAt)
              : part,
        )
    : "";
  return html`<section
    class="printer-summary"
    data-test="printer-section-status"
    data-tone=${tone}
    aria-labelledby="printer-summary-heading"
  >
    ${tone === nothing ? nothing : html`<wt-icon name="error" aria-hidden="true"></wt-icon>`}
    <div class="printer-summary-body">
      <h3 id="printer-summary-heading">${printerStatusLabel(status)}</h3>
      ${
        failure || latest || pending > 0
          ? html`<p>
              ${failure} ${latest}
              ${
                pending > 0
                  ? html`${fill(pending === 1 ? "printers.summary_waiting_one" : "printers.summary_waiting", { count: String(pending) })}
                      <wt-button
                        variant="link"
                        data-test="see-waiting-print-jobs"
                        @click=${details.seeJobs}
                        >${t("printers.summary_see_jobs")}</wt-button
                      >`
                  : nothing
              }
            </p>`
          : nothing
      }
    </div>
  </section>`;
}

export function pageSize(media: PagePrinterRow["media"]): string {
  return t(
    media === "iso_a4_210x297mm"
      ? "printers.invoice_printer_a4"
      : "printers.invoice_printer_letter",
  );
}

function detailsSection(section: {
  id: string;
  heading: string;
  dataTest: string;
  className?: string;
  rows: SettingsRow[];
  after?: TemplateResult | typeof nothing;
}): TemplateResult {
  return html`<section
    class=${section.className ?? nothing}
    data-test=${section.dataTest}
    aria-labelledby=${section.id}
  >
    <h3 id=${section.id}>${section.heading}</h3>
    ${settingsRows(section.rows)} ${section.after ?? nothing}
  </section>`;
}

const USE_WORDS = {
  receipt: "printers.use_receipt",
  payment_slip: "printers.use_payment_slip",
  invoice: "printers.use_invoice",
  cash_drawer: "printers.use_cash_drawer",
} as const satisfies Record<PrinterProfileOffer["roles"][number], StringKey>;

function renderOfficeDetails(
  row: PagePrinterRow,
  status: PrinterTableRow,
  details: PrinterDetails,
): TemplateResult {
  return html`<section class="printer-details" data-test="page-printer-status">
    <div class="status-grid">
      ${renderSummary(status, details)}
      ${renderPrints(
        details,
        details.usage.profiles
          .filter((offer) => offer.pagePrinterId === row.id && offer.roles.includes("invoice"))
          .map((offer) => ({ ...offer, roles: ["invoice"] })),
        [],
        row.id,
      )}
      ${detailsSection({
        id: "printer-details-connection",
        heading: t("printers.connection"),
        dataTest: "printer-section-connection",
        rows: [
          {
            label: t("printers.invoice_printer_agent"),
            value: row.agentName ?? t("printers.invoice_printer_agent_gone"),
            dataTest: "page-printer-detail-agent",
          },
          {
            label: t("printers.address"),
            value: `${row.host}:${row.port}${row.resourcePath}`,
            dataTest: "page-printer-detail-address",
          },
        ],
      })}
      ${detailsSection({
        id: "printer-details-paper",
        heading: t("printers.invoice_printer_paper"),
        dataTest: "printer-section-paper",
        rows: [
          {
            label: t("printers.invoice_printer_paper"),
            value: pageSize(row.media),
            dataTest: "page-printer-detail-paper",
          },
        ],
      })}
    </div>
  </section>`;
}

function renderReceiptDetails(
  p: Printer,
  row: PrinterTableRow,
  details: PrinterDetails,
): TemplateResult {
  const yesNo = (value: boolean) => t(value ? "printers.yes" : "printers.no");
  const network = p.transport === "network_tcp";
  const transport = network ? t("printers.connection_network_short") : transportName(p.transport);
  const identifier = network
    ? p.host && printerAddress(p.host, p.port)
    : p.transport === "cloud_poll"
      ? p.pollId
      : p.localKey;
  const connection: SettingsRow[] = [
    {
      label: t("printers.connected_by"),
      value: identifier ? `${transport} · ${identifier}` : transport,
      dataTest: `printer-transport-${p.id}`,
    },
    {
      label: t("printers.list_reached_through"),
      value: details.reach,
      dataTest: "printer-detail-connected-through",
    },
  ];
  const paper: SettingsRow[] = [
    {
      label: t("printers.invoice_printer_paper"),
      value: `${t(p.paperWidth === "58mm" ? "printers.paper_roll_58" : "printers.paper_roll_80")} · ${t(p.resolution === "180dpi" ? "printers.resolution_180" : "printers.resolution_203")}`,
      dataTest: "printer-detail-paper",
    },
    {
      label: t("printers.use_cash_drawer"),
      value: t(p.hasCashDrawer ? "printers.yes" : "printers.details_drawer_none"),
      dataTest: "printer-drawer",
    },
    {
      label: t("printers.details_portable"),
      value: yesNo(p.portable),
      dataTest: "printer-portable",
    },
    ...(p.portable
      ? [{ label: t("printers.holder"), value: holderText(p.holder), dataTest: "printer-holder" }]
      : []),
  ];
  return html`<section class="printer-details" data-test="printer-status">
    <div class="status-grid">
      ${renderSummary(row, details)}
      ${renderPrints(
        details,
        details.usage.profiles.filter((offer) => offer.printerId === p.id),
        details.usage.stations.filter((station) => station.printerId === p.id),
        p.id,
      )}
      ${detailsSection({
        id: "printer-details-connection",
        heading: t("printers.connection"),
        dataTest: "printer-section-connection",
        rows: connection,
        after: details.afterConnection,
      })}
      ${detailsSection({
        id: "printer-details-paper",
        heading: t("printers.details_paper"),
        dataTest: "printer-section-calibration",
        rows: paper,
      })}
    </div>
  </section>`;
}

function renderPrints(
  details: PrinterDetails,
  profiles: PrinterProfileOffer[],
  stations: PrinterStationName[],
  printerId: string,
): TemplateResult {
  const link = (allowed: boolean, href: string, name: string) =>
    allowed ? html`<a href=${href}>${name}</a>` : name;
  const rows: SettingsRow[] = [];
  if (stations.length > 0) {
    rows.push({
      label: t("printers.list_kitchen_tickets"),
      value: phoneRowJoined(
        stations.map(({ stationId, stationName }) =>
          link(
            details.canOpen("prep-stations"),
            `/prep-stations/view/stations/station/${encodeURIComponent(stationId)}`,
            stationName,
          ),
        ),
        ", ",
      ),
      dataTest: "printer-used-by-stations",
    });
  }
  for (const role of Object.keys(USE_WORDS) as (keyof typeof USE_WORDS)[]) {
    const offers = profiles.filter((offer) => offer.roles.includes(role));
    if (offers.length === 0) {
      if (role === "receipt" && stations.length > 0 && details.usage.read.has("profiles"))
        rows.push({
          label: t(USE_WORDS.receipt),
          value: t("printers.prints_no_tills"),
          dataTest: "printer-prints-receipt",
        });
      continue;
    }
    const departments = new Map<string, string>();
    for (const { departmentId, departmentName } of offers)
      if (departmentId !== null && departmentName !== null)
        departments.set(departmentId, departmentName);
    const names = offers.map(({ profileId, profileName }) =>
      link(details.canChangeProfiles, deviceProfileAddress(profileId), profileName),
    );
    for (const [id, name] of departments)
      names.push(
        link(
          details.canOpen("venue-operations"),
          `/venue-operations/department/${encodeURIComponent(id)}`,
          name,
        ),
      );
    rows.push({
      label: t(USE_WORDS[role]),
      value: phoneRowJoined(names, ", "),
      dataTest: `printer-prints-${role}`,
    });
  }
  for (const [label, role] of venueUses(printerId, details.usage.venue))
    rows.push({
      label: t(label),
      value: t("printers.prints_booking_payments"),
      dataTest: `printer-prints-venue-${role}`,
    });
  const departmentNames = departmentReceiptNames(printerId, details.usage.venue);
  if (departmentNames.length > 0)
    rows.push({
      label: t("printers.prints_department_receipts"),
      value: departmentNames.join(", "),
      dataTest: "printer-prints-departments",
    });
  return detailsSection({
    id: "printer-details-used-by",
    heading: t("printers.list_prints"),
    dataTest: "printer-section-used-by",
    className: "used-by",
    rows,
    after:
      rows.length === 0 && PRINTER_USAGE_READS.every((read) => details.usage.read.has(read))
        ? html`<div class="used-by-nothing" data-test="printer-used-by-nothing">
            ${emptyReadMessage(t("printers.used_by_nothing"))}
          </div>`
        : nothing,
  });
}
