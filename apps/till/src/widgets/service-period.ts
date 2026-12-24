import { css, html, nothing } from "lit";
import type { MenuState } from "../api/client.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { fill, t } from "../i18n/t.js";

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

export function servicePeriod(
  service: MenuState["service"] | null,
  departmentName: string,
  zoneName = "",
  receiptEquipment?: RoleEquipment["resolved"],
  showClosure = true,
  printsReceipts = true,
) {
  if (!service) return nothing;
  const closedLineNamesZone =
    !service.zoneOpen && (service.closedZoneName ?? zoneName) === zoneName;
  return html`<div class="service-period" data-table-order-service>
    ${showClosure || (service.open && service.zoneOpen) ? serviceStatus(service, departmentName, zoneName) : nothing}
    ${zoneName && (!showClosure || !closedLineNamesZone) ? html`<span data-service-zone>${zoneName}</span>` : nothing}
    ${printsReceipts ? receiptStatus(receiptEquipment) : nothing}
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

export const menuReasonStyles = [
  emptyReadMessageStyles,
  css`
    .menu-reason wt-button + wt-button {
      display: flex;
      width: fit-content;
      margin: var(--wt-space-2) auto 0;
    }
    .menu-reason wt-icon {
      color: var(--wt-color-text-muted);
    }
    .menu-reason {
      text-align: center;
      padding-inline: var(--wt-space-3);
    }
  `,
];

export const tableServicePeriodStyles = [
  servicePeriodStyles,
  receiptStatusStyles,
  menuReasonStyles,
];

export interface MenuEditor {
  origin: string;
  permissions: readonly string[];
}

function editorLink(service: MenuState["service"], editor?: MenuEditor) {
  const unpublished = service.hasPublishedMenu === false;
  if (
    !editor ||
    (!unpublished && service.open && service.zoneOpen) ||
    !editor.permissions.includes(unpublished ? "menu.manage" : "venue.configure")
  )
    return nothing;
  const label = t(unpublished ? "menu.manage" : "menu.hours");
  const href = new URL(unpublished ? "/menus" : "/opening-hours/view/year", editor.origin).href;
  return html`<wt-button
    variant="secondary"
    href=${href}
    target="_blank"
    aria-label=${fill(t("shell.dashboard_new_tab"), { label })}
  >
    ${label}<wt-icon name="open-in-new" size="lg" aria-hidden="true"></wt-icon>
  </wt-button>`;
}

function continueFromNotice(event: Event, proceed: () => void) {
  const root = (event.currentTarget as HTMLElement).getRootNode();
  proceed();
  if (!(root instanceof ShadowRoot)) return;
  // The phone Counter moves focus to the sheet itself.
  setTimeout(() => {
    if (
      root.host.localName === "till-counter-screen" &&
      root.activeElement?.matches("[data-menu-sheet]")
    )
      return;
    root.querySelector("till-menu-switcher")?.shadowRoot?.querySelector("wt-row-actions")?.focus();
  });
}

export function menuReason(
  service: MenuState["service"] | null,
  department: string,
  zone: string,
  editor?: MenuEditor,
  continueOrder?: () => void,
) {
  if (!service) return nothing;
  const time = service.nextPeriod?.startsAt;
  let action: ReturnType<typeof html> | typeof nothing = nothing;
  let message: string;
  if (service.hasPublishedMenu === false) message = t("menu.unpublished");
  else if (!service.zoneOpen)
    message = fill(t("menu.zone_closed"), { zone: service.closedZoneName ?? zone });
  else if (!service.open && department) {
    if (continueOrder && service.closedOrder?.menuIds.length)
      action = html`<wt-button
        variant="secondary"
        @click=${(event: Event) => continueFromNotice(event, continueOrder)}
        >${t("service.continue_anyway")}</wt-button
      >`;
    message = time
      ? fill(t("menu.opens"), { department, time })
      : fill(t("menu.closed"), { department });
  } else if (service.hasPublishedMenu && service.open) message = t("menu.no_zone_menu");
  else message = t("menu.last_orders_ended") + ".";
  return html`<div class="menu-reason" ?data-last-orders-ended=${service.open}>
    ${emptyReadMessage(message)}${action}${editorLink(service, editor)}
  </div>`;
}
