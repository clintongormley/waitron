import { cardFrameStyles } from "@waitron/ui";
import { css, html, nothing, type TemplateResult } from "lit";
import type {
  DiscoveredPrinter,
  PagePrinterRow,
  Printer,
  PrinterProfileOffer,
  PrinterStationName,
} from "../api/printing-api.js";
import { formatRecentMinute } from "../date-utils.js";
import { transportName } from "../i18n/domain.js";
import { holderText } from "../i18n/equipment.js";
import type { StringKey } from "../i18n/strings.js";
import { fill, t } from "../i18n/t.js";
import { jobReason } from "../widgets/printer-job-status.js";
import { settingsRows, type SettingsRow } from "../widgets/settings-card.js";
import {
  printerAttentionStatuses,
  printerStatusLabel,
  type PrinterTableRow,
} from "./printer-list-presentation.js";

export const printerDetailsStyles = css`
  .status-grid {
    display: grid;
    gap: var(--wt-space-4);
    max-width: var(--wt-form-max-width);
  }
  .status-grid h3 {
    margin: 0 0 var(--wt-space-2);
    font-size: var(--wt-font-size-md);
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
    border-color: color-mix(in srgb, var(--wt-color-danger) 45%, var(--wt-color-border));
  }
  .printer-summary[data-tone="warning"] {
    background: var(--wt-color-notice-warning-tint);
    border-color: color-mix(in srgb, var(--wt-color-warning) 45%, var(--wt-color-border));
  }
  .printer-summary wt-icon {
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
  .printer-summary wt-button {
    --wt-action-text: color-mix(in srgb, var(--wt-color-primary-text) 85%, var(--wt-color-text));
  }
  .printer-details .settings-rows {
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    gap: var(--wt-space-2) var(--wt-space-4);
  }
  .printer-details .settings-rows dd {
    margin: 0;
  }
  .used-by a {
    display: inline-flex;
    align-items: flex-start;
    vertical-align: top;
    min-height: var(--wt-tap-min);
    color: var(--wt-color-primary-text);
  }
  .used-by a:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
`;

interface PrinterDetails {
  profiles: PrinterProfileOffer[];
  stations: PrinterStationName[];
  usageRead: ReadonlySet<"profiles" | "stations">;
  canChangeProfiles: boolean;
  canOpen: (screen: "venue-operations" | "prep-stations") => boolean;
  seen?: Pick<DiscoveredPrinter, "agentName" | "lastSeenAt">;
  lastPrintAgent?: string;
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
      ? fill("printers.summary_failure", {
          cause: jobReason(lastFailure),
          time: formatRecentMinute(failureAt),
        })
      : status === "unreachable"
        ? t("printers.list_no_agent_sees")
        : "";
  const latest = lastPrintAt
    ? fill(
        status === "working" && lastPrintAgent
          ? "printers.summary_printed_via"
          : "printers.summary_printed",
        { time: formatRecentMinute(lastPrintAt), agent: lastPrintAgent ?? "" },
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
  cash_drawer: "printers.use_cash_drawer",
  invoice: "printers.use_invoice",
} as const satisfies Record<PrinterProfileOffer["roles"][number], StringKey>;

/** `printers.used_by_profile` with the profile's name, or its link, in place of `{profile}`. */
function usedByProfileLine(
  profile: TemplateResult | string,
  uses: string,
): (TemplateResult | string)[] {
  return t("printers.used_by_profile")
    .split(/(\{profile\}|\{uses\})/)
    .map((part) => (part === "{profile}" ? profile : part === "{uses}" ? uses : part));
}

function commaList(items: (TemplateResult | string)[]): TemplateResult {
  return html`${items.flatMap((item, index) => (index === 0 ? [item] : [", ", item]))}`;
}

function renderOfficeDetails(
  row: PagePrinterRow,
  status: PrinterTableRow,
  details: PrinterDetails,
): TemplateResult {
  return html`<section class="printer-details" data-test="page-printer-status">
    <div class="status-grid">
      ${renderSummary(status, details)}
      ${renderUsedBy(
        details,
        details.profiles
          .filter((offer) => offer.pagePrinterId === row.id && offer.roles.includes("invoice"))
          .map((offer) => ({ ...offer, roles: ["invoice"] })),
        [],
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
  const { seen } = details;
  const address = p.host ? `${p.host}${p.port === null ? "" : `:${p.port}`}` : null;
  const yesNo = (value: boolean) => t(value ? "printers.yes" : "printers.no");
  const connection: SettingsRow[] = [
    {
      label: t("printers.transport"),
      value: transportName(p.transport),
      dataTest: `printer-transport-${p.id}`,
    },
  ];
  if (p.transport === "network_tcp") {
    connection.push({
      label: t("printers.connection"),
      value: t("printers.connection_network"),
      dataTest: `printer-connection-${p.id}`,
    });
    if (address)
      connection.push({
        label: t("printers.address"),
        value: address,
        dataTest: "printer-detail-address",
      });
    connection.push({
      label: t("printers.last_seen_by"),
      value: seen?.agentName ?? "—",
      dataTest: "printer-detail-last-seen-by",
    });
  } else if (p.transport === "cloud_poll") {
    connection.push({
      label: t("printers.connection"),
      value: t("printers.connection_direct"),
      dataTest: `printer-connection-${p.id}`,
    });
    if (p.pollId)
      connection.push({
        label: t("printers.poll_id"),
        value: p.pollId,
        dataTest: "printer-detail-poll-id",
      });
  } else {
    connection.push({
      label: t("printers.connected_through"),
      value: seen?.agentName ?? "—",
      dataTest: "printer-detail-connected-through",
    });
  }
  if (p.localKey)
    connection.push({
      label: t("printers.local_key"),
      value: p.localKey,
      dataTest: "printer-detail-local-key",
    });
  if (seen)
    connection.push({
      label: t("printers.last_seen"),
      value: formatRecentMinute(seen.lastSeenAt),
      dataTest: "printer-detail-last-seen",
    });
  const paper: SettingsRow[] = [
    {
      label: t("printers.paper_width"),
      value: t(p.paperWidth === "58mm" ? "printers.paper_width_58" : "printers.paper_width_80"),
      dataTest: "printer-detail-paper-width",
    },
    {
      label: t("printers.resolution"),
      value: t(p.resolution === "180dpi" ? "printers.resolution_180" : "printers.resolution_203"),
      dataTest: "printer-detail-resolution",
    },
    {
      label: t("printers.drawer_attached"),
      value: yesNo(p.hasCashDrawer),
      dataTest: "printer-drawer",
    },
    { label: t("printers.portable"), value: yesNo(p.portable), dataTest: "printer-portable" },
    ...(p.portable
      ? [{ label: t("printers.holder"), value: holderText(p.holder), dataTest: "printer-holder" }]
      : []),
  ];
  return html`<section class="printer-details" data-test="printer-status">
    <div class="status-grid">
      ${renderSummary(row, details)}
      ${renderUsedBy(
        details,
        details.profiles.filter((offer) => offer.printerId === p.id),
        details.stations.filter((station) => station.printerId === p.id),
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

function renderUsedBy(
  details: PrinterDetails,
  profiles: PrinterProfileOffer[],
  stations: PrinterStationName[],
): TemplateResult {
  const link = (allowed: boolean, href: string, name: string) =>
    allowed ? html`<a href=${href}>${name}</a>` : name;
  const departments = new Map<string, string>();
  for (const { departmentId, departmentName } of profiles)
    if (departmentId !== null && departmentName !== null)
      departments.set(departmentId, departmentName);
  const rows: SettingsRow[] = [];
  if (profiles.length > 0)
    rows.push({
      label: t("nav.device_profiles"),
      value: profiles.map(
        (offer) =>
          html`<div data-test=${`printer-used-by-profile-${offer.profileId}`}>
            ${usedByProfileLine(
              link(
                details.canChangeProfiles,
                `/device-profiles/profile/${encodeURIComponent(offer.profileId)}`,
                offer.profileName,
              ),
              offer.roles.map((role) => t(USE_WORDS[role])).join(", "),
            )}
          </div>`,
      ),
      dataTest: "printer-used-by-profiles",
    });
  if (departments.size > 0)
    rows.push({
      label: t("printers.used_by_departments"),
      value: commaList(
        [...departments]
          .sort(([, a], [, b]) => a.localeCompare(b))
          .map(([id, name]) =>
            link(
              details.canOpen("venue-operations"),
              `/venue-operations/department/${encodeURIComponent(id)}`,
              name,
            ),
          ),
      ),
      dataTest: "printer-used-by-departments",
    });
  if (stations.length > 0)
    rows.push({
      label: t("printers.used_by_stations"),
      value: commaList(
        stations.map(({ stationId, stationName }) =>
          link(
            details.canOpen("prep-stations"),
            `/prep-stations/view/stations/station/${encodeURIComponent(stationId)}`,
            stationName,
          ),
        ),
      ),
      dataTest: "printer-used-by-stations",
    });
  return detailsSection({
    id: "printer-details-used-by",
    heading: t("printers.list_prints"),
    dataTest: "printer-section-used-by",
    className: "used-by",
    rows,
    after:
      rows.length === 0 && details.usageRead.size === 2
        ? html`<p data-test="printer-used-by-nothing">${t("printers.used_by_nothing")}</p>`
        : nothing,
  });
}
