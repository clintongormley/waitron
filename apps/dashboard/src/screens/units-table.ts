import { html, nothing } from "lit";
import { isBuiltInUnit } from "@waitron/shared";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import {
  phoneRowJoined,
  phoneRowLabelled,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import type { UnitWithProductCount } from "../api/catalog-api.js";
import { builtInLabel } from "../i18n/domain.js";
import { t } from "../i18n/t.js";
import { listNameWithBadge } from "../widgets/list-name-badge.js";
import { unitDecimalExample } from "../widgets/unit-form.js";

function builtInBadge(unit: UnitWithProductCount, part?: "row-badge") {
  return isBuiltInUnit(unit)
    ? html`<wt-lozenge part=${part ?? nothing} tone="neutral">${builtInLabel()}</wt-lozenge>`
    : nothing;
}

function unitPrecision(unit: UnitWithProductCount) {
  if (isBuiltInUnit(unit)) return nothing;
  return html`${unit.precision}
    <span part="decimal-example"
      >(${unitDecimalExample(unit.precision, unit.staffAbbreviation)})</span
    >`;
}

function unitMeasure(unit: UnitWithProductCount) {
  return t(unit.measure === true ? "units.yes" : "units.no");
}

export function unitPhoneRow(unit: UnitWithProductCount) {
  return {
    title: unit.staffName,
    detail: phoneRowJoined(
      [
        builtInBadge(unit),
        unit.staffAbbreviation,
        isBuiltInUnit(unit) ? nothing : phoneRowLabelled(t("units.precision"), unitPrecision(unit)),
        phoneRowLabelled(t("units.measure_column"), unitMeasure(unit)),
        phoneRowLabelled(t("units.products"), String(unit.productCount)),
      ],
      " · ",
    ),
  };
}

export function unitDataColumns(
  options: { value: string; label: string }[],
): DataTableColumn<UnitWithProductCount>[] {
  return [
    {
      key: "name",
      label: t("units.name"),
      cell: (unit) =>
        listNameWithBadge(
          html`<span part="name">${unit.staffName}</span>`,
          builtInBadge(unit, "row-badge"),
        ),
      searchValue: (unit) => [unit.staffName, ...Object.values(unit.name)].join(" "),
      sortValue: (unit) => unit.staffName,
    },
    {
      key: "abbreviation",
      label: t("units.abbreviation"),
      choosable: "shown",
      cell: (unit) => unit.staffAbbreviation,
      searchValue: (unit) =>
        [unit.staffAbbreviation, ...Object.values(unit.abbreviation)].join(" "),
      sortValue: (unit) => unit.staffAbbreviation,
    },
    {
      key: "precision",
      label: t("units.precision"),
      choosable: "shown",
      cell: unitPrecision,
      sortValue: (unit) => (isBuiltInUnit(unit) ? null : unit.precision),
      ...(options.length > 0 && {
        filter: {
          preserveOrder: true, // Increasing decimal precision.
          label: t("units.precision"),
          allLabel: t("units.filter_precision_all"),
          multiple: true,
          value: (unit) => (isBuiltInUnit(unit) ? [] : String(unit.precision)),
          options,
        },
      }),
    },
    {
      key: "measure",
      label: t("units.measure_column"),
      choosable: "shown",
      cell: unitMeasure,
      sortValue: (unit) => (unit.measure === true ? 1 : 0),
    },
    {
      key: "products",
      label: t("units.products"),
      choosable: "shown",
      numeric: true,
      cell: (unit) => String(unit.productCount),
      sortValue: (unit) => unit.productCount,
    },
  ];
}
