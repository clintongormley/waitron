import {
  defineSettingsDocument,
  readSettings,
  saveSettings,
  type SettingsChange,
  type SettingsParse,
  type Transaction,
} from "@waitron/db";
import { AppError, contentLanguageCode, isCustomerMenuAddress } from "@waitron/shared";
import {
  assertDepartment,
  byDepartment,
  fillAddresses,
  fillImportedAddresses,
  isRecord,
  listDepartments,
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

type Limits = Readonly<Record<string, readonly [min: number, max: number]>>;
const MINUTES: Limits = {
  lastBookingMinutes: [0, 10_080],
  lastChangeMinutes: [0, 10_080],
  lateMinutes: [5, 120],
};
const OPENS = new Map<unknown, Limits>([
  ["daily", { days: [1, 365] }],
  // With one week, the days before the opening in its own week would never be open.
  ["weekly", { weekday: [0, 6], weeks: [2, 52] }],
  ["monthly", { day: [1, 31], months: [1, 3] }],
]);

/** The first field that is not a whole number within its limits. */
function outsideLimits(value: Record<string, unknown>, limits: Limits): string | undefined {
  return Object.keys(limits).find((field) => {
    const n = value[field];
    const [min, max] = limits[field]!;
    return typeof n !== "number" || !Number.isInteger(n) || n < min || n > max;
  });
}

function unknownKey(value: object, known: readonly string[]): string | undefined {
  return Object.keys(value).find((key) => !known.includes(key));
}

function wrongInOpens(value: unknown): string | undefined {
  const limits = isRecord(value) ? OPENS.get(value.kind) : undefined;
  if (!isRecord(value) || limits === undefined) return "opens";
  const timed = value.kind !== "daily";
  if (timed && !(typeof value.at === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.at)))
    return "at";
  return (
    outsideLimits(value, limits) ??
    unknownKey(value, ["kind", ...(timed ? ["at"] : []), ...Object.keys(limits)])
  );
}

function parseMessage(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return;
  const message: Record<string, string> = {};
  for (const [language, text] of Object.entries(value)) {
    if (typeof text !== "string" || text.trim().length > 500) return;
    try {
      contentLanguageCode(language);
    } catch {
      return;
    }
    if (text.trim()) message[language] = text.trim();
  }
  return message;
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
      if (typeof value.enabled !== "boolean") return { ok: false, field: "enabled" };
      const wrong =
        wrongInOpens(value.opens) ??
        outsideLimits(value, MINUTES) ??
        unknownKey(value, ["address", ...Object.keys(standard())]);
      if (wrong !== undefined) return { ok: false, field: wrong };
      const message = parseMessage(value.message);
      if (message === undefined) return { ok: false, field: "message" };
      const doc = { ...(value as unknown as OnlineBookingSettings), message };
      if (!Object.hasOwn(value, "address")) return { ok: true, doc };
      const address = typeof value.address === "string" ? value.address.toLowerCase() : "";
      if (!isCustomerMenuAddress(address) || addresses.has(address))
        return { ok: false, field: "address" };
      addresses.add(address);
      return { ok: true, doc: { ...doc, address } };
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
  const parsed = ONLINE_BOOKING_SETTINGS.parse({ ...kept, [departmentId]: change.doc });
  if (!parsed.ok)
    throw new AppError("settings.invalid", {
      module: ONLINE_BOOKING_SETTINGS.module,
      field: parsed.field,
    });
  await fillAddresses(tx, parsed.doc);
  const saved = await saveSettings(tx, ONLINE_BOOKING_SETTINGS, { ...change, doc: parsed.doc });
  return { revision: saved.revision, doc: saved.doc[departmentId]! };
}

/** For the module's `afterImport`: an imported file can hold departments without an address. */
export async function fillImportedOnlineBookingAddresses(tx: Transaction): Promise<void> {
  await fillImportedAddresses(tx, ONLINE_BOOKING_SETTINGS);
}
