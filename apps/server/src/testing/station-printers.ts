import type { Transaction } from "@waitron/db";
import { readStationPrinterPairs } from "@waitron/db";
import { replaceStationPrinters } from "../station-printers.js";
import type { StationPrinter } from "../station-printers.js";

export async function detachPrinterFromStation(
  tx: Transaction,
  { stationId, printerId }: StationPrinter,
): Promise<void> {
  const links = await readStationPrinterPairs(tx, { stationIds: [stationId] });
  await replaceStationPrinters(
    tx,
    stationId,
    links.map((link) => link.printerId).filter((id) => id !== printerId),
  );
}
