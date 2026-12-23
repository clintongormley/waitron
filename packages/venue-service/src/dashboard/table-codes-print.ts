import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import { printEquipmentLabel, type EquipmentLabelContent } from "@waitron/ui/src/print-label.js";
import type { TableCodeSheet, VenueServiceApi } from "./client.js";
import { t } from "./strings.js";

export async function tableLabels({
  origin,
  tables,
}: TableCodeSheet): Promise<EquipmentLabelContent[]> {
  if (!origin) return [];
  return Promise.all(
    tables.map(async ({ label, code }) => ({
      name: label,
      code: t("table_codes.order"),
      qr: await qrPngDataUrl(origin + "/_order/t/" + code, 512),
    })),
  );
}

export async function printTableCodes(
  api: Pick<VenueServiceApi, "tableCodeSheet">,
  areaId: string,
  printFrame?: (view: Window) => void,
): Promise<boolean> {
  const labels = await tableLabels(await api.tableCodeSheet(areaId));
  if (!labels.length) return false;
  printEquipmentLabel(labels, printFrame);
  return true;
}
