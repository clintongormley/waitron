import { compareLabels, matchLanguage, OUTPUT_LANGUAGES } from "@waitron/shared";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import { printEquipmentLabel, type EquipmentLabelContent } from "@waitron/ui/src/print-label.js";
import type { TableCodeSheet, VenueServiceApi } from "./client.js";
import { t } from "./strings.js";

export async function tableLabels(sheet: TableCodeSheet): Promise<EquipmentLabelContent[]> {
  if (!sheet.origin) return [];
  const { origin, tables, venueName, language } = sheet;
  const note = t("table_codes.order", matchLanguage([language], OUTPUT_LANGUAGES) ?? "en");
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

export async function printTableCodes(
  api: Pick<VenueServiceApi, "tableCodeSheet">,
  areaId: string,
  printFrame?: (view: Window) => void,
): Promise<true | string> {
  const sheet = await api.tableCodeSheet(areaId);
  if (!sheet.origin) return t("table_codes.no_address");
  const labels = await tableLabels(sheet);
  if (!labels.length) return t("table_codes.no_tables");
  printEquipmentLabel(labels, printFrame);
  return true;
}
