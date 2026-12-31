import { readSettings, saveSettings, type SettingsDocument, type Transaction } from "@waitron/db";
import { collectionAddressWord } from "@waitron/shared";
import type { Addressed } from "./collection-settings.js";
import { listDepartments } from "./operations.js";

/** Once two departments are on, gives each one without an address its own, from its name. */
export async function fillAddresses<T extends Addressed>(tx: Transaction, doc: Record<string, T>) {
  const enabled = Object.keys(doc).filter((id) => doc[id]!.enabled);
  if (enabled.length < 2 || enabled.every((id) => doc[id]!.address)) return false;
  const taken = new Set(Object.values(doc).map((value) => value.address));
  for (const { id, name } of await listDepartments(tx)) {
    const settings = doc[id];
    if (!settings?.enabled || settings.address) continue;
    const word = collectionAddressWord(name);
    let address = word || "1";
    for (let n = 2; taken.has(address); n++) {
      const suffix = String(n);
      address = word ? word.slice(0, 62 - suffix.length) + "-" + suffix : suffix;
    }
    doc[id] = { ...settings, address };
    taken.add(address);
  }
  return true;
}

export async function fillImportedAddresses<T extends Addressed>(
  tx: Transaction,
  definition: SettingsDocument<Record<string, T>>,
) {
  const { doc, revision } = await readSettings(tx, definition);
  if (await fillAddresses(tx, doc))
    await saveSettings(tx, definition, { doc, expectedRevision: revision, personId: null });
}
