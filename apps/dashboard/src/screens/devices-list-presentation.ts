import { formatPercent } from "@waitron/shared";
import { conjunctionList } from "@waitron/shared/src/list.js";
import { isDayOnlyTime, type DataTableColumn } from "@waitron/ui";
import type { TablePhoneRow } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { html, nothing, type TemplateResult } from "lit";
import type { DeviceProfile, DeviceRow, EquipmentRole } from "../api/devices-api.js";
import type { PagePrinterRow } from "../api/printing-api.js";
import { pagePrinterName } from "../i18n/domain.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { deviceProfileAddress } from "../navigation.js";
import { devicePrinters } from "../widgets/device-pairing-fields.js";
import { inheritedMark, inheritedNote } from "../widgets/inherited-mark.js";
import { relativeTime } from "../widgets/relative-time.js";

const BATTERY_STALE_MS = 10 * 60_000;
// U+FE0E keeps the bolt in the text colour.
const CHARGING_MARK = "\u26A1\uFE0E";

export function batteryStaleAfter(reportedAt: string): number {
  return Date.parse(reportedAt) + BATTERY_STALE_MS;
}

export function deviceListName(device: DeviceRow): TemplateResult {
  return html`<span data-test=${`device-row-${device.id}`}
    ><span data-test=${`device-label-${device.id}`}>${device.label}</span></span
  >`;
}

export function deviceListProfile(device: DeviceRow, name: string): TemplateResult {
  return html`<span data-test=${`device-profile-${device.id}`}
    >${device.profileRetired ? html`<span part="profile-retired">${t("devices.profile_deleted")}</span>` : name}</span
  >`;
}

export function deviceProfileCell(
  device: DeviceRow,
  profile: DeviceProfile | undefined,
  canChangeProfiles: boolean,
): TemplateResult {
  return canChangeProfiles && !device.profileRetired && profile?.name
    ? html`<span data-test=${`device-profile-${device.id}`}
        ><a part="table-text-link" href=${deviceProfileAddress(profile.id)}
          >${profile.name}</a
        ></span
      >`
    : deviceListProfile(device, profile?.name ?? "");
}

const EQUIPMENT_COLUMNS = [
  { key: "receipt", role: "receipt", label: "devices.receipt_printer_now" },
  { key: "slip", role: "payment_slip", label: "devices.slip_printer_now" },
  { key: "drawer", role: "cash_drawer", label: "devices.cash_drawer_now" },
  { key: "invoice", role: "invoice", label: "devices.invoice_printer_now" },
  { key: "reader", role: "card_terminal", label: "devices.default_reader" },
] as const satisfies readonly { key: string; role: EquipmentRole; label: StringKey }[];

const EQUIPMENT_CAPABILITIES = {
  receipt: "print-receipt",
  payment_slip: "print-receipt",
  cash_drawer: "open-cash-drawer",
  invoice: "print-receipt",
  card_terminal: "integrated-card-payment",
} satisfies Record<EquipmentRole, string>;

export function noneFor(role: EquipmentRole): string {
  const printer = role === "receipt" || role === "payment_slip" || role === "invoice";
  return t(printer ? "equipment.none_printer" : "equipment.none");
}

function equipmentValue(
  device: DeviceRow,
  profile: DeviceProfile | undefined,
  role: EquipmentRole,
  pagePrinters: readonly PagePrinterRow[],
) {
  if (profile && !profile.capabilities.includes(EQUIPMENT_CAPABILITIES[role]))
    return { text: "—", sort: "", muted: true, inherited: false };
  const equipment = device.equipment.find((entry) => entry.role === role);
  const resolved = equipment?.resolved;
  if (!resolved) {
    const text = profile ? noneFor(role) : "";
    return { text, sort: text, muted: true, inherited: false };
  }
  const page = role === "invoice" && pagePrinters.find((printer) => printer.id === resolved.id);
  const text = page ? pagePrinterName(resolved.name, page.media) : resolved.name;
  return { text, sort: text, muted: false, inherited: equipment.selection === "default" };
}

export function deviceEquipmentList(
  devices: readonly DeviceRow[],
  profileFor: (device: DeviceRow) => DeviceProfile | undefined,
  pagePrinters: readonly PagePrinterRow[],
  canManageReaders: boolean,
) {
  const visible = EQUIPMENT_COLUMNS.filter(
    ({ role }) => role !== "card_terminal" || canManageReaders,
  );
  const value = (device: DeviceRow, role: EquipmentRole) =>
    equipmentValue(device, profileFor(device), role, pagePrinters);
  const columns = visible.map((column): DataTableColumn<DeviceRow> => ({
    key: column.key,
    choosable: "shown",
    label: t(column.label),
    sortValue: (device) => value(device, column.role).sort,
    cell: (device) => {
      const { text, muted, inherited } = value(device, column.role);
      return html`<span
        part=${muted ? "equipment-muted" : nothing}
        data-test=${`device-${column.key}-${device.id}`}
        >${inherited ? inheritedMark(text) : text}</span
      >`;
    },
  }));
  const note = devices.some((device) =>
    visible.some((column) => value(device, column.role).inherited),
  )
    ? inheritedNote(t("devices.equipment_from_profile_note"))
    : nothing;
  return { columns, note };
}

export function deviceLastSeen(
  { id, lastSeenAt }: DeviceRow,
  now: () => Date,
  timeZone?: string,
): TemplateResult {
  const seen =
    lastSeenAt === null
      ? t("devices.last_seen_never")
      : isDayOnlyTime(lastSeenAt, now())
        ? relativeTime("{time}", lastSeenAt, { dayOnly: true, now, timeZone })
        : "—";
  return html`<span part="last-seen" data-test=${`device-last-seen-${id}`}>${seen}</span>`;
}

export function deviceBattery(
  device: DeviceRow,
  now: () => Date,
  timeZone?: string,
  phone = false,
) {
  const { id, batteryLevel, batteryReportedAt: at } = device;
  if (batteryLevel === null) {
    return {
      reading: phone
        ? nothing
        : html`<span part="battery-reading" data-test=${`device-battery-${id}`}
            ><span aria-hidden="true">—</span
            ><span part="visually-hidden">${t("devices.battery_not_reported")}</span></span
          >`,
      age: nothing,
    };
  }
  const stale = at !== null && now().getTime() > batteryStaleAfter(at);
  const age = stale
    ? html`<span part="battery-updated"
        >${relativeTime(t(phone ? "devices.row_battery_updated" : "devices.battery_updated"), at, {
          now,
          timeZone,
        })}</span
      >`
    : nothing;
  const reading = html`<span
    data-test=${`device-battery-${id}`}
    part=${stale ? "battery-stale" : nothing}
    ><span part="battery-reading"
      ><span data-test=${`device-battery-level-${id}`}
        >${formatPercent(batteryLevel, currentLocale())}</span
      >${
        device.batteryCharging
          ? html` <span aria-hidden="true" data-test=${`device-battery-mark-${id}`}
                >${CHARGING_MARK}</span
              ><span part="visually-hidden" data-test=${`device-battery-charging-${id}`}>
                ${t("devices.battery_charging")}</span
              >`
          : nothing
      }</span
    >
    ${phone ? nothing : age}</span
  >`;
  return { reading, age };
}

export function devicePhoneRow(
  device: DeviceRow,
  profile: DeviceProfile | undefined,
  canManageReaders: boolean,
  now: () => Date,
  timeZone?: string,
): TablePhoneRow {
  const details: (string | TemplateResult)[] = [];
  if (device.profileRetired || profile?.name)
    details.push(deviceListProfile(device, profile?.name ?? ""));
  if (device.kind === "kds_station") {
    const label = t("device_profiles.kind.kds");
    details.push(
      details.length === 0
        ? label
        : label.replace(/^./u, (first) => first.toLocaleLowerCase(currentLocale())),
    );
  }
  if (profile?.capabilities.includes("print-receipt")) {
    const { names } = devicePrinters(device.equipment);
    details.push(
      names.length === 0
        ? t("devices.row_no_printer")
        : fill("devices.row_prints_to", { printers: conjunctionList(names, currentLocale()) }),
    );
  }
  if (canManageReaders && profile?.capabilities.includes("integrated-card-payment")) {
    const reader = device.equipment.find(({ role }) => role === "card_terminal")?.resolved;
    details.push(reader?.name ?? t("devices.row_no_reader"));
  }
  const { reading, age } = deviceBattery(device, now, timeZone, true);
  const summary = details.map((detail, index) => html`${index === 0 ? nothing : " · "}${detail}`);
  return {
    title: deviceListName(device),
    end: html`${deviceLastSeen(device, now, timeZone)}${reading === nothing ? nothing : html` · ${reading}`}`,
    detail: summary.length || age !== nothing ? html`${summary}${age}` : nothing,
  };
}
