import { css, html, nothing } from "lit";
import type { MenuState } from "../api/client.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import { t } from "../i18n/t.js";

export const receiptStatusStyles = css`
  [data-receipt-status] {
    color: var(--wt-color-warning);
  }
`;

export const servicePeriodStyles = css`
  .service-period {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    padding-block: var(--wt-space-3);
  }

  [data-table-order-service] {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  /* Its margins would part the line's rows by more than the line's own space above the menu box
     once it wraps, so the second row reads as the box's label. */
  .service-period > p {
    margin-block: 0;
  }
`;

export const tableServicePeriodStyles = [servicePeriodStyles, receiptStatusStyles];

export function servicePeriod(
  service: MenuState["service"] | null,
  departmentName: string,
  zoneName = "",
  receiptEquipment?: RoleEquipment["resolved"],
) {
  if (!service) return nothing;
  const closedLineNamesZone =
    !service.zoneOpen && (service.closedZoneName ?? zoneName) === zoneName;
  return html`<div class="service-period" data-table-order-service>
    ${serviceStatus(service, departmentName, zoneName)}
    ${zoneName && !closedLineNamesZone ? html`<span data-service-zone>${zoneName}</span>` : nothing}
    ${receiptStatus(receiptEquipment)}
  </div>`;
}

export function serviceStatus(
  service: MenuState["service"] | null,
  departmentName: string,
  zoneName: string,
) {
  if (!service) return nothing;
  if (!service.zoneOpen || !service.open) return serviceClosed(service, departmentName, zoneName);
  const subject = service.keepOpen;
  const line = subject
    ? t("service.open_until").replace("{time}", () => subject.endsAt)
    : t("service.open");
  return html`<p
    role="status"
    ?data-service-period=${service.periodName !== null}
    data-service-open
  >
    ${line}
  </p>`;
}

export function receiptStatus(receiptEquipment?: RoleEquipment["resolved"]) {
  if (receiptEquipment?.available) return nothing;
  return html`<span data-receipt-status role="status"
    >${receiptEquipment === undefined ? t("service.printer_unknown") : receiptEquipment === null ? t("service.printer_none") : t("service.printer_unavailable").replace("{name}", () => receiptEquipment.name)}</span
  >`;
}

/** The closed zone's or department's line; nothing while both are open. */
export function serviceClosed(
  service: MenuState["service"] | null,
  departmentName: string,
  zoneName = "",
) {
  if (!service) return nothing;
  if (!service.zoneOpen) return zoneClosed(service, zoneName);
  if (!service.open)
    return html`<p role="status" data-service-closed>
      ${t("menu.department_closed").replace("{department}", () => departmentName)}
    </p>`;
  return nothing;
}

/** The closed zone's line; nothing while the zone is open. */
export function zoneClosed(service: MenuState["service"] | null, zoneName = "") {
  if (!service || service.zoneOpen) return nothing;
  return html`<p role="status" data-zone-closed>
    ${t("menu.zone_closed").replace("{zone}", () => service.closedZoneName ?? zoneName)}
  </p>`;
}
