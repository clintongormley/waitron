import type { DepartmentPhone, DepartmentSettingsInput } from "./client.js";
import { sameMargin } from "./department-margin.js";
import * as zone from "./department-zones.js";

/** `operationDescription` is the receipt record's, present while the receipt editor offers it; it
 * is saved through that editor, never with the department's settings. */
export type DepartmentDraft = Omit<
  DepartmentSettingsInput,
  "estimatedMargin" | "zones" | keyof DepartmentPhone
> &
  Required<
    Pick<
      DepartmentSettingsInput,
      "needsClearing" | "lateSendNeedsManager" | "noOrderWarnMinutes" | "quietWarnMinutes"
    >
  > & {
    phone?: DepartmentPhone;
    zones: zone.ZoneDraft[];
    operationDescription?: string;
    /** The field's text; `""` is none. */
    estimatedMargin: string;
  };
export const copy = (value: DepartmentDraft): DepartmentDraft => structuredClone(value);
export const equal = (a: DepartmentDraft, b: DepartmentDraft) =>
  a.operationDescription === b.operationDescription &&
  zone.sameZones(a.zones, b.zones) &&
  settingsEqual(a, b);
export const settingsEqual = (a: DepartmentDraft, b: DepartmentDraft) =>
  !!a.phone === !!b.phone &&
  Object.keys(zone.departmentPhoneChanges(a.phone, b.phone, a.zones)).length === 0 &&
  a.name.trim() === b.name.trim() &&
  a.tradingName.trim() === b.tradingName.trim() &&
  sameMargin(a.estimatedMargin, b.estimatedMargin) &&
  a.paidWhen === b.paidWhen &&
  a.collectionNumber === b.collectionNumber &&
  a.dining === b.dining &&
  (a.dining !== "till_choice" || a.diningStartsAs === b.diningStartsAs) &&
  a.noOrderWarnMinutes === b.noOrderWarnMinutes &&
  a.quietWarnMinutes === b.quietWarnMinutes &&
  a.needsClearing === b.needsClearing &&
  a.lateSendNeedsManager === b.lateSendNeedsManager &&
  a.transfers?.receivingProfileId === b.transfers?.receivingProfileId &&
  (a.transfers?.destinationDepartmentIds.length ?? 0) ===
    (b.transfers?.destinationDepartmentIds.length ?? 0) &&
  (a.transfers?.destinationDepartmentIds ?? []).every((id) =>
    b.transfers?.destinationDepartmentIds.includes(id),
  );
