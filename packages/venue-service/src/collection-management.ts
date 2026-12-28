import { zoneOwnHours } from "./zone-own-hours.js";
import { readSettings, saveSettings, type Transaction, type SettingsChange } from "@waitron/db";
import { AppError, collectionAddressWord } from "@waitron/shared";
import {
  COLLECTION_SETTINGS,
  collectionChoice,
  type CollectionSettings,
} from "./collection-settings.js";
import {
  assertDepartment,
  collectionDay,
  listDepartments,
  listServiceZones,
} from "./operations.js";

export async function collectionCounters(tx: Transaction) {
  return (await listServiceZones(tx)).filter((zone) => zone.serviceMode !== "table_tab");
}

export async function collectionDepartments(tx: Transaction) {
  const { doc } = await readSettings(tx, COLLECTION_SETTINGS);
  return (await collectionCounters(tx)).flatMap((counter) => {
    const settings = doc[counter.departmentId];
    return settings?.enabled && settings.zoneId === counter.id
      ? [{ ...counter, departmentAddress: settings.address }]
      : [];
  });
}

async function fillAddresses(tx: Transaction, doc: Record<string, CollectionSettings>) {
  const collecting = Object.keys(doc).filter((id) => doc[id]!.enabled);
  if (collecting.length < 2 || collecting.every((id) => doc[id]!.address)) return false;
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

export async function fillImportedCollectionAddresses(tx: Transaction) {
  const { doc, revision } = await readSettings(tx, COLLECTION_SETTINGS);
  if (await fillAddresses(tx, doc))
    await saveSettings(tx, COLLECTION_SETTINGS, {
      doc,
      expectedRevision: revision,
      personId: null,
    });
}

export async function saveCollectionSettings(
  tx: Transaction,
  change: SettingsChange<CollectionSettings>,
  departmentId?: string,
) {
  const { doc } = await readSettings(tx, COLLECTION_SETTINGS);
  const counters = await collectionCounters(tx);
  const zoneId = change.doc?.zoneId;
  const counter = counters.find((c) => c.id === zoneId);
  const keys = Object.keys(doc);
  const invalid = (field: string) =>
    new AppError("settings.invalid", { module: COLLECTION_SETTINGS.module, field });
  if (
    zoneId != null &&
    (!counter || (departmentId !== undefined && departmentId !== counter.departmentId))
  )
    throw invalid("zoneId");
  if (departmentId === undefined && keys.length > 1) throw invalid("departmentId");
  const id = departmentId ?? counter?.departmentId ?? keys[0] ?? counters[0]?.departmentId;
  if (!id) throw invalid("zoneId");
  if (!counter) await assertDepartment(tx, id);
  const parsed = COLLECTION_SETTINGS.parse({
    ...(departmentId === undefined ? {} : doc),
    [id]: change.doc,
  });
  if (!parsed.ok) throw invalid(parsed.field);
  await fillAddresses(tx, parsed.doc);
  const saved = await saveSettings(tx, COLLECTION_SETTINGS, { ...change, doc: parsed.doc });
  return { revision: saved.revision, doc: saved.doc[id]! };
}

export async function readCollectionManagement(tx: Transaction, at: Date, departmentId?: string) {
  if (departmentId !== undefined) await assertDepartment(tx, departmentId);
  const choice = await collectionChoice(tx, departmentId);
  if (choice.ambiguous)
    throw new AppError("settings.invalid", {
      module: COLLECTION_SETTINGS.module,
      field: "departmentId",
    });
  const counters = (await collectionCounters(tx)).filter(
    (c) => departmentId === undefined || c.departmentId === departmentId,
  );
  const counter = counters.find(
    (c) => c.id === choice.doc.zoneId && c.departmentId === choice.departmentId,
  );
  const day = counter && (await collectionDay(tx, counter.id, at));
  const service = day?.service;
  const periods =
    day && service
      ? zoneOwnHours(day.periods, day.closed, {
          dayCutover: service.clock.dayCutover,
          endMinute: service.dayEnd,
        }).ranges.map(({ periodId, startsAt, endsAt }) => {
          const { menuId } = day.periods.find((p) => p.periodId === periodId)!;
          return {
            period: service.runs.find((run) => run.periodId === periodId)!.periodName,
            menu: day.menus.find((menu) => menu.menuId === menuId)!.document.menuName,
            startsAt,
            endsAt,
          };
        })
      : [];
  const doc = counter ? choice.doc : { ...choice.doc, enabled: false, zoneId: null };
  return { revision: choice.revision, doc, counters, periods };
}
