import {
  defineSettingsDocument,
  readSettings,
  saveSettings,
  type SettingsChange,
  type SettingsParse,
  type Transaction,
} from "@waitron/db";
import { AppError, normalizeOptionalTranslations } from "@waitron/shared";
import {
  assertDepartment,
  byDepartment,
  fillAddresses,
  isRecord,
  listDepartments,
  parseAddress,
} from "@waitron/venue-service";
import type { Opens } from "./opens.js";

/** One department's settings. The minutes are before arrival, and `lateMinutes` after it. */
export interface OnlineBookingSettings {
  enabled: boolean;
  /** The department's part of the page's address; needed once a second department is on. */
  address?: string;
  opens: Opens;
  lastBookingMinutes: number;
  lastChangeMinutes: number;
  lateMinutes: number;
  /** Shown to guests, by content language. */
  message: Record<string, string>;
}

const standard = (): OnlineBookingSettings => ({
  enabled: false,
  opens: { kind: "daily", days: 60 },
  lastBookingMinutes: 60,
  lastChangeMinutes: 120,
  lateMinutes: 15,
  message: {},
});

type Checks = Readonly<Record<string, (value: unknown) => boolean>>;
const any = () => true;
const whole = (min: number, max: number) => (value: unknown) =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const time = (value: unknown) =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const OPENS = new Map<unknown, Checks>([
  ["daily", { kind: any, days: whole(1, 365) }],
  // With one week, the days before the opening in its own week would never be open.
  ["weekly", { kind: any, weekday: whole(0, 6), at: time, weeks: whole(2, 52) }],
  ["monthly", { kind: any, day: whole(1, 31), at: time, months: whole(1, 3) }],
]);
const FIELDS: Checks = {
  enabled: (value) => typeof value === "boolean",
  address: any,
  opens: (value) => isRecord(value) && OPENS.has(value.kind),
  lastBookingMinutes: whole(0, 10_080),
  lastChangeMinutes: whole(0, 10_080),
  lateMinutes: whole(5, 120),
  message: any,
};

/** The first field that fails its check, or that has none. */
function wrongField(value: object, checks: Checks): string | undefined {
  const fields: Record<string, unknown> = { ...value };
  return Object.keys({ ...checks, ...fields }).find(
    (field) => !Object.hasOwn(checks, field) || !checks[field]!(fields[field]),
  );
}

export const ONLINE_BOOKING_SETTINGS = defineSettingsDocument<
  Record<string, OnlineBookingSettings>
>({
  module: "online_booking",
  version: 1,
  transfers: true,
  defaults: () => ({}),
  parse(input) {
    const addresses = new Set<string>();
    return byDepartment((value): SettingsParse<OnlineBookingSettings> => {
      if (!isRecord(value)) return { ok: false, field: "doc" };
      const doc = value as unknown as OnlineBookingSettings;
      const wrong = wrongField(doc, FIELDS) ?? wrongField(doc.opens, OPENS.get(doc.opens.kind)!);
      if (wrong !== undefined) return { ok: false, field: wrong };
      const message = normalizeOptionalTranslations(doc.message);
      if (message === null || Object.values(message).some((text) => text.length > 500))
        return { ok: false, field: "message" };
      return parseAddress({ ...doc, message }, addresses);
    })(input);
  },
  clearMissing: (doc, held) =>
    Object.fromEntries(Object.entries(doc).filter(([id]) => held("departments", id))),
});

export async function readOnlineBookingSettings(tx: Transaction, departmentId: string) {
  await assertDepartment(tx, departmentId);
  const { doc, revision } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
  return { revision, doc: doc[departmentId] ?? standard() };
}

export async function saveOnlineBookingSettings(
  tx: Transaction,
  departmentId: string,
  change: SettingsChange<OnlineBookingSettings>,
) {
  await assertDepartment(tx, departmentId);
  const { doc } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
  // Deleting a department leaves its entry, which would keep its address taken and count as one on.
  const open = new Set((await listDepartments(tx)).map(({ id }) => id));
  const kept = Object.fromEntries(Object.entries(doc).filter(([id]) => open.has(id)));
  // A new address would break the links and QR codes already published.
  const address = doc[departmentId]?.address;
  const next = address ? { address, ...change.doc } : change.doc;
  const parsed = ONLINE_BOOKING_SETTINGS.parse({ ...kept, [departmentId]: next });
  if (!parsed.ok)
    throw new AppError("settings.invalid", {
      module: ONLINE_BOOKING_SETTINGS.module,
      field: parsed.field,
    });
  await fillAddresses(tx, parsed.doc);
  const saved = await saveSettings(tx, ONLINE_BOOKING_SETTINGS, { ...change, doc: parsed.doc });
  return { revision: saved.revision, doc: saved.doc[departmentId]! };
}
