import { readSettings, saveSettings, type Transaction } from "@waitron/db";
import { ONLINE_BOOKING_SETTINGS, type OnlineBookingSettings } from "../online/settings.js";

const standard: OnlineBookingSettings = {
  enabled: true,
  opens: { kind: "daily", days: 60 },
  lastBookingMinutes: 60,
  lastChangeMinutes: 120,
  lateMinutes: 15,
  message: {},
};

/** Saves `doc` as the whole online booking settings. A field left out takes its value from `standard`,
 * except `address`, which stays unset. */
export async function saveOnlineSettings(
  tx: Transaction,
  doc: Record<string, Partial<OnlineBookingSettings>>,
) {
  const { revision: expectedRevision } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
  const full = Object.entries(doc).map(([id, over]) => [id, { ...standard, ...over }]);
  await saveSettings(tx, ONLINE_BOOKING_SETTINGS, {
    doc: Object.fromEntries(full),
    expectedRevision,
    personId: null,
  });
}
