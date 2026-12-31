import { boxStatusAddress } from "../navigation.js";
import { encodePathSegment, leftToBrowser } from "@waitron/ui";
import { formatRecentMinute, isCalendarDate, type IncidentSource } from "@waitron/shared";
import { css, html, nothing, type TemplateResult } from "lit";
import { t as tKit } from "@waitron/dashboard-kit";
import {
  filingAlertCaseHref,
  filingIncidentCaseHref,
  filingScreenId,
} from "@waitron/dashboard-modules";
import "@waitron/ui/src/components/wt-button.js";
import { alertMessage } from "../i18n/alerts.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { PaymentFigure } from "../api/reporting-api.js";
import type { AlertView } from "../api/servers-api.js";
import type { StringKey } from "../i18n/strings.js";

const INCIDENT_PREFIX = "incident:";

const WRITTEN_TIME = /(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/;

/** Wraps ISO-style timestamps in a span that `wholeTimesStyles` keeps on one line. */
export function wholeTimes(text: string): (string | TemplateResult)[] {
  return text
    .split(WRITTEN_TIME)
    .map((part, i) => (i % 2 === 1 ? html`<span class="time" part="time">${part}</span>` : part));
}

/** `wholeTimes` for text that can only be a string, such as `wt-toast`'s message: a no-break
 * space and no-break hyphens, since Chromium also breaks a line after a hyphen between digits. */
export function wholeTimesText(text: string): string {
  return text.replace(new RegExp(WRITTEN_TIME.source, "g"), (time) =>
    time.replace(" ", "\u00a0").replaceAll("-", "\u2011"),
  );
}

/** For the styles of any element that draws `wholeTimes`; the part reaches a span drawn inside a
 * `wt-data-table` cell's shadow root. */
export const wholeTimesStyles = css`
  .time,
  wt-data-table::part(time) {
    white-space: nowrap;
  }
`;

export type FilingCaseLink = {
  message: "alerts.single_filing_case" | "alerts.incident_filing_case";
  href: string | null;
};

export function openFilingCaseIds(alerts: readonly AlertView[]): ReadonlySet<unknown> {
  const ids = alerts.find((alert) => alert.code === "fiscal.filing_cases_open")?.params
    .openCaseRecordIds;
  return new Set<unknown>(Array.isArray(ids) ? ids : []);
}

export function filingCaseLink(
  alert: AlertView,
  openIds: ReadonlySet<unknown>,
  canOpen: (screen: string) => boolean,
  { requireListedSummary = false } = {},
): FilingCaseLink | undefined {
  const summaryHref = filingAlertCaseHref(alert, requireListedSummary ? openIds : undefined);
  if (summaryHref !== undefined) {
    return {
      message: "alerts.single_filing_case",
      href: canOpen(filingScreenId) ? summaryHref : null,
    };
  }
  const incidentHref = filingIncidentCaseHref(alert, openIds);
  if (incidentHref !== undefined && canOpen(filingScreenId)) {
    return { message: "alerts.incident_filing_case", href: incidentHref };
  }
  return undefined;
}

export function renderAlertMessage(
  alert: AlertView,
  caseLink: FilingCaseLink | undefined,
  renderLink: (href: string, label: string) => TemplateResult,
) {
  if (caseLink === undefined) {
    const words = alertMessage(alert.code, alert.params);
    if (alert.code === "bill.returned_payment_conflict" && Array.isArray(alert.params.lines)) {
      const [heading, ...lines] = words.split("\n");
      return html`${heading}${lines.map((line) => html`<span data-money-line style="display:block;margin-top:var(--wt-space-1)">${wholeTimes(line)}</span>`)}`;
    }
    return words
      .split("\n")
      .flatMap((line, i) => (i ? [html`<br />`, ...wholeTimes(line)] : wholeTimes(line)));
  }
  return html`${
    caseLink.message === "alerts.incident_filing_case"
      ? html`${wholeTimes(alertMessage(alert.code, alert.params))} `
      : nothing
  }${renderFilingCaseSentence(caseLink, renderLink)}`;
}

export function renderFilingCaseSentence(
  { message, href }: FilingCaseLink,
  renderLink: (href: string, label: string) => TemplateResult,
): TemplateResult {
  const [before, after] = t(message).split("{case}");
  const label = t("alerts.filing_case");
  return html`${before}${href === null ? label : renderLink(href, label)}${after}`;
}

export function incidentIdOf(alert: Pick<AlertView, "key" | "kind">): string | null {
  return alert.kind === "event" && alert.key.startsWith(INCIDENT_PREFIX)
    ? alert.key.slice(INCIDENT_PREFIX.length)
    : null;
}

/** The screen a "Go to" action opens. */
export function screenTargetOf(
  alert: Pick<AlertView, "screen">,
  canOpen: (screen: string) => boolean,
): string | null {
  return alert.screen !== undefined && canOpen(alert.screen) ? alert.screen : null;
}

export function streamAlertSuggestsDiagnostics(alert: Pick<AlertView, "code" | "params">): boolean {
  const reason = alert.params.reason;
  return (
    (alert.code === "backup.stream_stopped" && alert.params.numberedKeyRequired !== true) ||
    (alert.code === "backup.stream_refused" &&
      reason !== "pointer_changed" &&
      reason !== "pointer_newer_term")
  );
}

/** Which buttons an alert offers, the same wherever it is drawn. */
export type AlertButtons = {
  /** Mark handled, for a recorded incident. */
  incidentId: string | null;
  /** Go to, the screen that fixes the alert. */
  screen: string | null;
  /** Go to Diagnostics, where `streamAlertSuggestsDiagnostics` holds. */
  diagnostics: boolean;
};

export function alertButtons(alert: AlertView, canOpen: (screen: string) => boolean): AlertButtons {
  return {
    incidentId: incidentIdOf(alert),
    screen: screenTargetOf(alert, canOpen),
    diagnostics: canOpen("diagnostics") && streamAlertSuggestsDiagnostics(alert),
  };
}

/** `path` is an address to open in place of the screen's own. */
export type AlertDestination = {
  screen: string;
  orderId?: string;
  reportDay?: string;
  path?: string;
};

export function alertDestination(alert: AlertView, screen: string): AlertDestination {
  if (screen === "box-status") {
    const row = alert.code.startsWith("upgrade.system_")
      ? "system"
      : alert.code.startsWith("upgrade.")
        ? "upgrade"
        : alert.code.startsWith("storage.")
          ? "disk"
          : alert.code.startsWith("clock.") || alert.code === "sif.identity_change_blocked"
            ? "clock"
            : alert.code === "fiscal.submission_delayed"
              ? "tax"
              : alert.code.startsWith("spare.")
                ? "spare"
                : undefined;
    return { screen, path: boxStatusAddress(row) };
  }
  const { orderId, businessDay: day } = alert.params;
  if (
    alert.code === "drawer.close_overdue" &&
    screen === "sales" &&
    typeof day === "string" &&
    isCalendarDate(day)
  )
    return { screen, reportDay: day };
  if (
    alert.code === "booking.no_table" &&
    screen === "bookings" &&
    typeof day === "string" &&
    isCalendarDate(day)
  )
    return { screen, path: `/bookings/date/${day}` };
  if (alert.code === "bill.closed_at_day_end" && screen === "orders" && typeof day === "string")
    return { screen, path: `/orders/closed/box/from/${day}/to/${day}` };
  return screen === "orders" &&
    (alert.area === "invoice_delivery" ||
      alert.code === "bill.excess_refund" ||
      alert.code === "bill.day_close_stuck" ||
      alert.code === "bill.corrected_twice" ||
      alert.code === "bill.collection_refund_owed" ||
      alert.code === "bill.collection_refunded_elsewhere" ||
      alert.code === "bill.returned_payment_conflict" ||
      alert.code === "bill.returned_refund_uncorrected" ||
      alert.code === "bill.refund_found") &&
    typeof orderId === "string"
    ? { screen, orderId }
    : { screen };
}

function emitFrom(event: MouseEvent, name: string, detail: object): void {
  event.stopPropagation();
  (event.currentTarget as HTMLElement).dispatchEvent(
    new CustomEvent(name, { bubbles: true, composed: true, detail }),
  );
}

/** The buttons `alertButtons` gives an alert. Mark handled sends `wt-alert-handle` and keeps a menu
 * open; Go to sends `wt-alert-go-to`. */
export function alertButtonTemplates(
  alert: AlertView,
  { incidentId, screen, diagnostics }: AlertButtons,
  busy: boolean,
): TemplateResult {
  const lines = alert.params.lines;
  if (
    screen === "orders" &&
    alert.code === "bill.returned_payment_conflict" &&
    Array.isArray(lines)
  ) {
    const handle = alertButtonTemplates(alert, { screen: null, incidentId, diagnostics }, busy);
    return html`${handle}${lines
      .filter(
        (line, i) => line.held && lines.findIndex((other) => other.orderId === line.orderId) === i,
      )
      .map(({ orderId, orderNumber }) =>
        alertButtonTemplates(
          { ...alert, params: { orderId, orderNumber, moneyLink: true } },
          { screen, incidentId: null, diagnostics: false },
          busy,
        ),
      )}`;
  }
  const destination = screen === null ? null : alertDestination(alert, screen);
  const href = destination?.orderId
    ? `/orders/order/${encodePathSegment(destination.orderId)}`
    : destination?.reportDay
      ? `/sales/daily-report/${destination.reportDay}`
      : destination?.path;
  return html`${
    incidentId === null
      ? nothing
      : html`<wt-button
          size="sm"
          variant="secondary"
          data-test="alert-handle"
          data-keep-open
          ?loading=${busy}
          @click=${(e: MouseEvent) => emitFrom(e, "wt-alert-handle", { incidentId, key: alert.key })}
          >${t("alerts.mark_handled")}</wt-button
        >`
  }${
    destination === null
      ? nothing
      : html`<wt-button
          size="sm"
          variant="secondary"
          data-test="alert-go-to"
          ?data-keep-open=${!!href}
          .href=${href}
          data-own-click
          @click=${(e: MouseEvent) => {
            if (href) {
              if (leftToBrowser(e)) return;
              e.preventDefault();
            }
            emitFrom(e, "wt-alert-go-to", destination);
          }}
          >${destination.screen === "orders" && destination.path ? t("alerts.see_bills") : goToLabel(destination.screen)}${alert.params.moneyLink ? ` #${alert.params.orderNumber}` : ""}</wt-button
        >`
  }${
    diagnostics
      ? html`<wt-button
          size="sm"
          variant="secondary"
          data-test="alert-go-to-diagnostics"
          @click=${(e: MouseEvent) => emitFrom(e, "wt-alert-go-to", { screen: "diagnostics" })}
          >${goToLabel("diagnostics")}</wt-button
        >`
      : nothing
  }`;
}

/** Invalidates rather than re-watching: while another observer (the bell or the Alerts screen) holds
 * the same query, its shared entry survives a release un-dirtied, so a re-watch is handed the cached
 * value. */
export async function markAlertHandled(
  api: Pick<DashboardApi, "markIncidentHandled" | "liveData">,
  incidentId: string,
  stillCurrent: () => boolean = () => true,
): Promise<void> {
  await api.markIncidentHandled(incidentId);
  if (stillCurrent()) api.liveData.invalidate([{ type: "incidents" }]);
}

/** Where an event came from: its device's name, or its job source's name. Empty for an ongoing
 * alert, which names neither. */
export function sourceLabel(alert: Pick<AlertView, "source" | "deviceId" | "deviceName">): string {
  if (alert.source === undefined) return "";
  if (alert.source === "device") return alert.deviceName ?? alert.deviceId ?? "";
  const key = `source.${alert.source}`;
  const label = tKit(key);
  return label === key ? alert.source : label;
}

export function methodName(method: PaymentFigure["method"]): string {
  return t(
    method === "cash" || method === "card" ? `reports.${method}` : `copied_bills.diff.${method}`,
  );
}

/** The job sources that are an area's own place, so naming them after that area would repeat it,
 * even where a language words the two differently. */
const SOURCE_AREAS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    fiscal_filing: "fiscal",
    backup: "backup",
  } satisfies Partial<Record<IncidentSource, string>>),
);

/** Where an alert came from, left empty when that is its area itself or reads as its area. */
export function sourceBesideArea(
  alert: Pick<AlertView, "area" | "source" | "deviceId" | "deviceName">,
): string {
  if (alert.source !== undefined && SOURCE_AREAS.get(alert.source) === alert.area) return "";
  const label = sourceLabel(alert);
  return label === areaLabel(alert.area) ? "" : label;
}

export function areaLabel(area: string): string {
  if (area === "bookings") return tKit("nav.bookings");
  const key = `alerts.area.${area}`;
  const label = tKit(key);
  return label === key ? area : label;
}

const SEVERITY_LABELS = {
  error: "alerts.severity.error",
  warning: "alerts.severity.warning",
  notice: "alerts.severity.notice",
} as const satisfies Record<AlertView["severity"], StringKey>;

export function severityLabel(severity: AlertView["severity"]): string {
  return t(SEVERITY_LABELS[severity]);
}

export function formatAlertTime(iso: string | null): string {
  if (iso === null) return "";
  return formatRecentMinute(iso, currentLocale());
}

/** `formatAlertTime` for text that can only be a string: no-break spaces keep it on one line. */
export function unbrokenAlertTime(iso: string | null): string {
  return formatAlertTime(iso).replaceAll(" ", "\u00a0");
}

/** A screen's navigation label, under its own name or with its hyphens as underscores. */
function navLabel(screen: string): string | null {
  for (const key of [`nav.${screen}`, `nav.${screen.replaceAll("-", "_")}`]) {
    const label = tKit(key);
    if (label !== key) return label;
  }
  return null;
}

/** A screen with no navigation label is named by its screen name, like an unknown area. */
export function goToLabel(screen: string): string {
  if (screen === "handover-intervals") return t("copied_bills.diff.view");
  return fill("alerts.go_to", { screen: navLabel(screen) ?? screen });
}
