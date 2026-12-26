import { compareLabels, matchLanguage, OUTPUT_LANGUAGES } from "@waitron/shared";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import { printEquipmentLabel, type EquipmentLabelContent } from "@waitron/ui/src/print-label.js";
import type { TableCodeSheet, VenueServiceApi } from "./client.js";
import { t } from "./strings.js";

export async function tableLabels(sheet: TableCodeSheet): Promise<EquipmentLabelContent[]> {
  if (!sheet.origin) return [];
  const { origin, tables, venueName, language, phonePayment } = sheet;
  const note = t(
    phonePayment ? "table_codes.order_pay" : "table_codes.order",
    matchLanguage([language], OUTPUT_LANGUAGES) ?? "en",
  );
  return Promise.all(
    [...tables]
      .sort((a, b) => compareLabels(a.label, b.label))
      .map(async ({ label, code }) => ({
        name: venueName,
        code: label,
        note,
        qr: await qrPngDataUrl(origin + "/_order/t/" + code, 512),
      })),
  );
}

/** Prints every chosen zone's codes as one sheet; `tables` keeps only the tables it names. */
export async function printTableCodes(
  api: Pick<VenueServiceApi, "tableCodeSheet">,
  zones: readonly { zoneId: string; tables?: readonly string[] }[],
  printFrame?: (view: Window) => void,
): Promise<"printed" | "no_address" | "no_tables"> {
  const sheets = await Promise.all(
    zones.map(async ({ zoneId, tables }) => {
      const sheet = await api.tableCodeSheet(zoneId);
      return tables
        ? { ...sheet, tables: sheet.tables.filter(({ label }) => tables.includes(label)) }
        : sheet;
    }),
  );
  if (sheets.some(({ origin }) => !origin)) return "no_address";
  const labels = await tableLabels({
    ...sheets[0]!,
    tables: sheets.flatMap(({ tables }) => tables),
  });
  if (!labels.length) return "no_tables";
  printEquipmentLabel(labels, printFrame);
  return "printed";
}
