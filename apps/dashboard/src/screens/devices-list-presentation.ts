import { formatPercent } from "@waitron/shared";
import { conjunctionList } from "@waitron/shared/src/list.js";
import { isDayOnlyTime } from "@waitron/ui";
import type { TablePhoneRow } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { html, nothing, type TemplateResult } from "lit";
import type { DeviceProfile, DeviceRow } from "../api/devices-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { devicePrinters } from "../widgets/device-pairing-fields.js";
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
