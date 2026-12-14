import { html } from "lit";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import {
  phoneRowJoined,
  phoneRowLabelled,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import type { UnitWithProductCount } from "../api/catalog-api.js";
import { t } from "../i18n/t.js";
import { unitDecimalExample } from "../widgets/unit-form.js";

function unitPrecision(unit: UnitWithProductCount) {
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
        unit.staffAbbreviation,
        phoneRowLabelled(t("units.precision"), unitPrecision(unit)),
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
      cell: (unit) => unit.staffName,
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
      sortValue: (unit) => unit.precision,
      filter: {
        preserveOrder: true, // Increasing decimal precision.
        label: t("units.precision"),
        allLabel: t("units.filter_precision_all"),
        multiple: true,
        value: (unit) => String(unit.precision),
        options,
      },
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
