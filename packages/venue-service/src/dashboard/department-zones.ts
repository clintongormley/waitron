import { serviceDeleteError } from "./service-delete-copy.js";
import { counterZoneRefusal, refusalOf } from "./refusal.js";
import { format } from "./hours-view.js";
import { t } from "./strings.js";
import { currentLocale, type DepartmentPhoneDraft } from "@waitron/dashboard-kit";
import { createLabelComparator } from "@waitron/shared";
import type { DepartmentPhone, ServiceZone, VenueServiceView, ZoneEditInput } from "./client.js";

export function zoneValues(model: VenueServiceView, row: ServiceZone) {
  const policy = model.salePolicies.zones.find((value) => value.zoneId === row.id);
  return {
    name: row.name,
    tableOrdering: row.tableOrdering,
    phonePayment: row.phonePayment,
    approveEveryOrder: row.approveEveryOrder,
    orderDeviceIds: row.orderDeviceIds,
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

const phoneFields = [
  "tableOrdering",
  "phonePayment",
  "approveEveryOrder",
  "orderDeviceIds",
] as const;
const serviceFields = [
  "name",
  "orderStart",
  "paidWhen",
  "collectionNumber",
  "tablePayFirst",
] as const;
const fields = [...serviceFields, ...phoneFields] as const;
function differentTills(a: string[], b: string[]) {
  return a.length !== b.length || a.some((id) => !b.includes(id));
}
function changed(row: ZoneDraft, old: ZoneDraft, field: (typeof fields)[number]) {
  if (field === "orderDeviceIds") {
    const a = row[field],
      b = old[field];
    if (a && b) return differentTills(a, b);
  }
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

export function refreshZones(
  draft: ZoneDraft[],
  saved: ZoneDraft[],
  fresh: ZoneDraft[],
  keepPhone = true,
) {
  const rows = fresh.map((row) => {
    const current = draft.find((value) => value.id === row.id);
    const old = saved.find((value) => value.id === row.id);
    if (!current || !old) return row;
    const merged = { ...row };
    for (const field of !keepPhone || row.orderStart === "counter" ? serviceFields : fields)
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
    for (const field of phoneFields)
      if (orderStart === "counter" || (old && !changed(row, old, field))) delete rest[field];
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
): { field: keyof ZoneEditInput; message: string; zoneConflict?: true } | undefined {
  const { code, params } = refusalOf(error);
  const counter = counterZoneRefusal(error, "orderStart");
  if (counter !== undefined) return { field: "orderStart", message: counter };
  if (code === "zone.name_taken") return { field: "name", message: t("venue.zone_name_taken") };
  const field = fields.find((key) => key === params?.field);
  if (code === "management.request_invalid" && field) {
    if (field === "tablePayFirst" && params?.reason === "tableOrdering")
      return { field, zoneConflict: true, message: t("table_codes.ordering_active") };
    return { field, message: t("venue.field_refused") };
  }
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

const departmentPhoneFields = [
  "phoneOrders",
  "phonePayment",
  "approveEveryOrder",
  "approvalDishes",
  "approvalCents",
  "orderDeviceIds",
] as const;
// Zero represents incomplete or invalid input and must never reach the box.
export function invalidLimits(phone?: DepartmentPhone, zones: ZoneDraft[] = []) {
  if (
    !phone ||
    (phone.approveEveryOrder &&
      !zones.some((z) => z.id && z.orderStart === "table" && z.approveEveryOrder === false))
  )
    return 0;
  return Number(!phone.approvalDishes) + Number(!phone.approvalCents);
}

export function departmentPhoneChanges(
  draft?: DepartmentPhone,
  saved?: DepartmentPhone,
  zones?: ZoneDraft[],
) {
  const edits: Partial<DepartmentPhone> = {};
  if (!draft || !saved) return edits;
  for (const field of departmentPhoneFields)
    if (
      field !== "orderDeviceIds" &&
      draft[field] !== saved[field] &&
      (draft[field] !== 0 || invalidLimits(draft, zones))
    )
      Object.assign(edits, { [field]: draft[field] });
  if (differentTills(draft.orderDeviceIds, saved.orderDeviceIds))
    edits.orderDeviceIds = draft.orderDeviceIds;
  return edits;
}

export function refreshPhone(
  draft?: DepartmentPhone,
  saved?: DepartmentPhone,
  fresh?: DepartmentPhone,
  zones?: ZoneDraft[],
) {
  return fresh && { ...fresh, ...departmentPhoneChanges(draft, saved, zones) };
}

export function phoneRefusal(
  changes: ReturnType<typeof zoneChanges>,
  submitted: Partial<DepartmentPhone>,
  zones: ZoneDraft[],
  error: unknown,
): DepartmentPhoneDraft["refusal"] {
  const { code, params } = refusalOf(error);
  if (code !== "management.request_invalid") return;
  const index = params?.zoneIndex;
  if (params?.field === "tablePayFirst" && params.reason === "tableOrdering") {
    const row = typeof index === "number" ? changes[index]?.input : undefined;
    if (row?.tablePayFirst !== undefined) return;
    const zone = zones.find((z) => z.id === params.zoneId);
    if (!zone) return;
    const message = format("venue.phone_conflict", { zone: zone.name });
    if (row?.phonePayment !== undefined || row?.tableOrdering !== undefined)
      return {
        field: row.phonePayment !== undefined ? "phonePayment" : "tableOrdering",
        zoneId: zone.id,
        zoneConflict: true,
        message,
      };
    if (submitted.phonePayment !== undefined || submitted.phoneOrders !== undefined)
      return {
        field: submitted.phonePayment !== undefined ? "phonePayment" : "phoneOrders",
        zoneConflict: true,
        message,
      };
    return;
  }
  const message = t("venue.field_refused");
  if (typeof index === "number") {
    const field = phoneFields.find((key) => key === params?.field);
    const zoneId = changes[index]?.input.id;
    if (field && zoneId) return { field, zoneId, message };
  } else {
    const field = departmentPhoneFields.find((key) => key === params?.field);
    if (field) return { field, message };
  }
}

export function updatePhoneEditor(
  root: ParentNode,
  refusal: DepartmentPhoneDraft["refusal"],
  draft?: { phone?: DepartmentPhone; zones: ZoneDraft[] },
  attempted = false,
) {
  const editor = root.querySelector("[slot=phone] > :first-child");
  if (!editor || !draft?.phone) return;
  const phoneDraft: DepartmentPhoneDraft = {
    refusal,
    ...(attempted ? { attempted } : {}),
    phone: draft.phone,
    zones: draft.zones.flatMap((row) =>
      row.id && row.orderStart === "table"
        ? [{ ...row, id: row.id, tablePayFirst: !!row.tablePayFirst }]
        : [],
    ),
  };
  Object.assign(editor, { phoneDraft });
}

export interface PhoneChange {
  phone?: Partial<DepartmentPhone>;
  zones?: Record<string, Pick<ZoneDraft, (typeof phoneFields)[number]>>;
}

export function correctsPhoneError(change: PhoneChange, refusal: DepartmentPhoneDraft["refusal"]) {
  if (!refusal) return false;
  const fields = refusal.zoneId ? change.zones?.[refusal.zoneId] : change.phone;
  return fields && Object.hasOwn(fields, refusal.field);
}

export function applyPhoneChange<T extends { phone?: DepartmentPhone; zones: ZoneDraft[] }>(
  draft: T,
  change: PhoneChange,
): T {
  return {
    ...draft,
    phone: { ...draft.phone, ...change.phone },
    zones: draft.zones.map((row) =>
      row.id && change.zones?.[row.id] ? { ...row, ...change.zones[row.id] } : row,
    ),
  };
}
