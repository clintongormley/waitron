import { isAppError } from "@waitron/shared";
import { defineSettingsDocument, readSettings, saveSettings } from "./settings.js";
import type { Transaction } from "./client.js";

type Choice = Record<"printers" | "readers", boolean>;

export const EQUIPMENT_NOT_NEEDED = defineSettingsDocument<Choice>({
  module: "equipment_not_needed",
  version: 1,
  transfers: true,
  defaults: () => ({ printers: false, readers: false }),
  parse(value) {
    const doc = value as Partial<Choice> | null;
    if (typeof doc?.printers !== "boolean") return { ok: false, field: "printers" };
    if (typeof doc.readers !== "boolean") return { ok: false, field: "readers" };
    return { ok: true, doc: { printers: doc.printers, readers: doc.readers } };
  },
});

export async function setEquipmentNotNeeded(
  tx: Transaction,
  kind: keyof Choice,
  notNeeded: boolean,
  personId: string | null,
) {
  const current = await readSettings(tx, EQUIPMENT_NOT_NEEDED).catch((error: unknown) => {
    // An unreadable preference must not block adding equipment or be overwritten by a reset.
    if (!notNeeded && isAppError(error) && error.code === "settings.invalid") return null;
    throw error;
  });
  if (!current) return;
  const { doc, revision } = current;
  if (doc[kind] === notNeeded) return;
  await saveSettings(tx, EQUIPMENT_NOT_NEEDED, {
    doc: { ...doc, [kind]: notNeeded },
    expectedRevision: revision,
    personId,
  });
}
