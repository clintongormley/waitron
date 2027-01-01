// Keeps this host's `station.*` codes reachable from the file that throws them.
import "./errors.js";
import { and, eq, inArray } from "drizzle-orm";
import { AppError } from "@waitron/shared";
import { refuseDeletedPrinters } from "@waitron/printing";
import { kitchenStations, isReceiptPrinter, printers, withPrinter } from "@waitron/db";
import type { Transaction } from "@waitron/db";

// The station → printer mapping verbs. The permission gates are applied at the routes, not here.

export interface StationPrinter {
  stationId: string;
  printerId: string;
}

export async function attachPrinterToStation(
  tx: Transaction,
  { stationId, printerId }: StationPrinter,
): Promise<void> {
  const live = await requireStation(tx, stationId);
  await requireActivePrinters(tx, [printerId]);
  await tx
    .update(kitchenStations)
    .set({ printerIds: withPrinter(live.printerIds, printerId) })
    .where(eq(kitchenStations.id, stationId));
}

async function requireActivePrinters(tx: Transaction, ids: string[]) {
  if (!ids.length) return;
  const active = await tx
    .select({ id: printers.id })
    .from(printers)
    .where(and(isReceiptPrinter(), inArray(printers.id, ids), eq(printers.active, true)));
  const found = new Set(active.map(({ id }) => id));
  for (const id of ids) {
    if (!found.has(id)) throw new AppError("printer.not_found", { id });
  }
}

export async function putPrinterOnEveryStation(tx: Transaction, printerId: string): Promise<void> {
  await requireActivePrinters(tx, [printerId]);
  const stations = await tx
    .select({ id: kitchenStations.id, printerIds: kitchenStations.printerIds })
    .from(kitchenStations)
    .where(eq(kitchenStations.active, true));
  for (const station of stations) {
    if (station.printerIds.includes(printerId)) continue;
    await tx
      .update(kitchenStations)
      .set({ printerIds: withPrinter(station.printerIds, printerId) })
      .where(eq(kitchenStations.id, station.id));
  }
}

export async function replaceStationPrinters(
  tx: Transaction,
  stationId: string,
  printerIds: readonly string[],
): Promise<void> {
  const station = await requireStation(tx, stationId);
  const ids = await checkedStationPrinterIds(tx, printerIds, station.printerIds);
  await tx
    .update(kitchenStations)
    .set({ printerIds: ids })
    .where(eq(kitchenStations.id, stationId));
}

export async function checkedStationPrinterIds(
  tx: Transaction,
  printerIds: readonly string[],
  existing: readonly string[] = [],
): Promise<string[]> {
  const ids = [...new Set(printerIds)];
  await refuseDeletedPrinters(tx, ids);
  await requireActivePrinters(
    tx,
    ids.filter((id) => !existing.includes(id)),
  );
  return ids.sort();
}

async function requireStation(tx: Transaction, stationId: string) {
  const [row] = await tx
    .select({ printerIds: kitchenStations.printerIds })
    .from(kitchenStations)
    .where(and(eq(kitchenStations.id, stationId), eq(kitchenStations.active, true)));
  if (!row) throw new AppError("station.not_found", { stationId });
  return row;
}
