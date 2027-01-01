import type { Transaction } from "@waitron/db";
import { kitchenStations } from "@waitron/db";
import { eq } from "drizzle-orm";
import { replaceStationPrinters } from "../station-printers.js";
import type { StationPrinter } from "../station-printers.js";

export async function detachPrinterFromStation(
  tx: Transaction,
  { stationId, printerId }: StationPrinter,
): Promise<void> {
  const [station] = await tx
    .select({ printerIds: kitchenStations.printerIds })
    .from(kitchenStations)
    .where(eq(kitchenStations.id, stationId));
  await replaceStationPrinters(
    tx,
    stationId,
    station!.printerIds.filter((id) => id !== printerId),
  );
}
