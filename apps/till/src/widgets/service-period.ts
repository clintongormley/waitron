import { css, html, nothing } from "lit";
import type { MenuState } from "../api/client.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import { t } from "../i18n/t.js";

export const servicePeriodStyles = css`
  .service-period {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }
`;

export function servicePeriod(
  service: MenuState["service"] | null,
  departmentName: string,
  zoneName = "",
  receiptEquipment?: RoleEquipment["resolved"],
) {
  if (!service) return nothing;
  const subject = service.keepOpen;
  const line = subject
    ? t("service.open_until").replace("{time}", () => subject.endsAt)
    : t("service.open");
  return html`<div class="service-period">
    ${
      service.zoneOpen && service.open
        ? html`<p
            role="status"
            ?data-service-period=${service.periodName !== null}
            data-service-open
          >
            ${line}
          </p>`
        : serviceClosed(service, departmentName, zoneName)
    }
    ${zoneName ? html`<span data-service-zone>${zoneName}</span>` : nothing}
    <span data-receipt-status role="status"
      >${receiptEquipment === undefined ? t("service.printer_unknown") : receiptEquipment === null ? t("service.printer_none") : t(receiptEquipment.available ? "service.printer_available" : "service.printer_unavailable").replace("{name}", () => receiptEquipment.name)}</span
    >
  </div>`;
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
