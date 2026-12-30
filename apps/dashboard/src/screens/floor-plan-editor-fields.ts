import { fill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { DraftCheck, DraftTable } from "./floor-plan-draft.js";
import type { FloorPlanField } from "./floor-plan-editor.js";

export function missingFields(table: DraftTable): FloorPlanField[] {
  const fields: FloorPlanField[] = [];
  if (!table.label.trim()) fields.push("label");
  if (!table.shortName.trim()) fields.push("shortName");
  if (table.parts === null && !table.typeId) fields.push("typeId");
  if (table.parts?.length === 0) fields.push("parts");
  return fields;
}

export const CHECK_FIELDS: Record<DraftCheck["problem"], FloorPlanField> = {
  label_missing: "label",
  label_repeated: "label",
  short_name_missing: "shortName",
  short_name_too_long: "shortName",
  short_name_plus: "shortName",
  short_name_repeated: "shortName",
  table_type_required: "typeId",
  parts_too_few: "parts",
};

export function checkText(check: DraftCheck): string {
  switch (check.problem) {
    case "label_missing":
      return t("floor_plan_editor.name_missing");
    case "label_repeated":
      return codeMessage("table.label_taken");
    case "short_name_missing":
      return t("floor_plan_editor.short_name_missing");
    case "short_name_too_long":
      return t("floor_plan_editor.short_name_too_long");
    case "short_name_plus":
      return t("floor_plan_editor.short_name_plus");
    case "short_name_repeated":
      return fill("floor_plan_editor.short_name_taken", {
        takenBy: check.takenBy!,
        shortName: check.shortName!,
      });
    case "table_type_required":
      return codeMessage("floor_plan.table_type_required");
    case "parts_too_few":
      return t("floor_plan_editor.parts_too_few");
  }
}

export const SERVER_FIELDS: Record<string, FloorPlanField> = {
  label: "label",
  shortName: "shortName",
  typeId: "typeId",
  seats: "seats",
  fixed: "fixed",
  "placement.shape": "shape",
  partKeys: "parts",
};

/** Where each field sits in the table panel, label included. */
export const FIELD_SELECTORS: Record<FloorPlanField, string> = {
  label: "[name=table-name]",
  shortName: "[name=short-name]",
  typeId: "[name=typeId]",
  seats: "[name=seats]",
  fixed: ".moveable",
  shape: ".shape",
  parts: "[name=made-of]",
};
