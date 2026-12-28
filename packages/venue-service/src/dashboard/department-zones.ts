import { serviceDeleteError } from "./service-delete-copy.js";
import { counterZoneRefusal, refusalOf } from "./refusal.js";
import { format } from "./hours-view.js";
import { t } from "./strings.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { createLabelComparator } from "@waitron/shared";
import type { ServiceZone, VenueServiceView, ZoneEditInput } from "./client.js";

export function zoneValues(model: VenueServiceView, row: ServiceZone) {
  const policy = model.salePolicies.zones.find((value) => value.zoneId === row.id);
  return {
    name: row.name,
    orderStart: policy?.orderStart ?? null,
    paidWhen: policy?.paidWhen ?? null,
    collectionNumber: policy?.collectionNumber ?? null,
    tablePayFirst: policy?.tablePayFirst ?? false,
  };
}

export type ZoneDraft = Omit<ZoneEditInput, "orderStart"> & {
  id?: string;
  orderStart: ZoneEditInput["orderStart"] | null;
};

export function departmentZones(model: VenueServiceView, id: string): ZoneDraft[] {
  const compare = createLabelComparator(currentLocale());
  return model.zones
    .filter(
      (zone) =>
        zone.departmentId === id &&
        zone.active !== false &&
        model.floorZones.find((floor) => floor.id === zone.id)?.active !== false,
    )
    .sort((a, b) => compare(a.name, b.name))
    .map((row) => ({ id: row.id, ...zoneValues(model, row) }));
}

const fields = ["name", "orderStart", "paidWhen", "collectionNumber", "tablePayFirst"] as const;
function changed(row: ZoneDraft, old: ZoneDraft, field: (typeof fields)[number]) {
  return field === "name" ? row.name.trim() !== old.name.trim() : row[field] !== old[field];
}

export function sameZones(a: ZoneDraft[], b: ZoneDraft[]) {
  return (
    a.length === b.length &&
    a.every((row, i) => row.id === b[i]!.id && !fields.some((field) => changed(row, b[i]!, field)))
  );
}
export function missingZoneFields(rows: ZoneDraft[], saved: ZoneDraft[]) {
  return rows.reduce(
    (count, row, i) =>
      count +
      Number(!row.name.trim()) +
      Number(!row.orderStart && (!row.id || !sameZones([row], [saved[i]!]))),
    0,
  );
}

export function refreshZones(draft: ZoneDraft[], saved: ZoneDraft[], fresh: ZoneDraft[]) {
  const rows = fresh.map((row) => {
    const current = draft.find((value) => value.id === row.id);
    const old = saved.find((value) => value.id === row.id);
    if (!current || !old) return row;
    const merged = { ...row };
    for (const field of fields)
      if (changed(current, old, field)) Object.assign(merged, { [field]: current[field] });
    return merged;
  });
  return rows.concat(draft.filter((row) => row.id === undefined));
}

export function zoneChanges(draft: ZoneDraft[], saved: ZoneDraft[]) {
  return draft.flatMap((row, index) => {
    const old = saved.find((value) => value.id === row.id);
    if (old && !fields.some((field) => changed(row, old, field))) return [];
    const { name, orderStart, tablePayFirst: draftPayFirst, ...rest } = row;
    const tablePayFirst = orderStart === "counter" ? false : draftPayFirst;
    if (!orderStart) throw new Error("Missing zone service");
    return [
      {
        index,
        input: {
          ...rest,
          name: name.trim(),
          orderStart,
          ...(tablePayFirst === (old?.tablePayFirst ?? false) ? {} : { tablePayFirst }),
        },
      },
    ];
  });
}

export function zoneFieldError(
  error: unknown,
): { field: keyof ZoneEditInput; message: string } | undefined {
  const { code, params } = refusalOf(error);
  const counter = counterZoneRefusal(error, "orderStart");
  if (counter !== undefined) return { field: "orderStart", message: counter };
  if (code === "zone.name_taken") return { field: "name", message: t("venue.zone_name_taken") };
  const field = fields.find((key) => key === params?.field);
  if (code === "management.request_invalid" && field)
    return {
      field,
      message:
        field === "tablePayFirst" && params?.reason === "tableOrdering"
          ? t("table_codes.ordering_active")
          : t("venue.field_refused"),
    };
}

export function zoneRefusal(changes: ReturnType<typeof zoneChanges>, error: unknown) {
  const { code, params } = refusalOf(error);
  const position = params?.zoneIndex;
  const change = typeof position === "number" && changes[position];
  if (!change) return;
  if (code === "zone.table_payment_waiting")
    return {
      index: change.index,
      field:
        change.input.orderStart === "table" ? ("tablePayFirst" as const) : ("orderStart" as const),
      message: paymentWaiting(error),
    };
  if (code === "zone.collection_waiting")
    return {
      index: change.index,
      field: "orderStart" as const,
      message: serviceDeleteError("zone", error),
    };
  const refusal = zoneFieldError(error);
  if (refusal) return { index: change.index, ...refusal };
}

export function paymentWaiting(error: unknown) {
  const details = refusalOf(error).params;
  return typeof details?.tableName === "string"
    ? format("venue.table_payment_waiting", { tableName: details.tableName })
    : format("venue.bill_payment_waiting", { orderNumber: String(details?.orderNumber) });
}

export function counterSummary(
  row: ZoneDraft,
  draft: Pick<ZoneDraft, "paidWhen" | "collectionNumber">,
) {
  const fields = [];
  if (row.paidWhen !== null && row.paidWhen !== draft.paidWhen)
    fields.push({
      label: t("venue.counter_paid_when"),
      value: t(
        row.paidWhen === "prepay" ? "venue.paid_before_preparation" : "venue.paid_at_collection",
      ),
    });
  if (row.collectionNumber !== null && row.collectionNumber !== draft.collectionNumber)
    fields.push({
      label: t("venue.print_collection_ticket"),
      value: t(row.collectionNumber === "numbered" ? "venue.print" : "venue.dont_print"),
    });
  return fields;
}
