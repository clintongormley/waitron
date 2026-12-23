import { and, eq, gte, inArray, isNull, lt, min, ne, gt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  deviceProfiles,
  devices,
  kitchenStations,
  kitchenPrintJobs,
  kitchenPrintJobLines,
  printJobs,
  isReceiptPrinter,
  printers,
  stationPrinterPairs,
  ticketItems,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { printJobInTrouble, printedOrResent, UNPRINTED_STATUSES } from "./print-job-trouble.js";
import { compareStationNames } from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";
import { firedPassDishes, passScopeOf, passSees } from "./pass-board.js";
import { printerMappings } from "./kitchen-ticket-printers.js";
import { firedQuantity, kitchenWork, queuedSinceFiredHere } from "./kitchen-ticket-state.js";
import {
  deviceBindingColumns,
  lastDeviceSighting,
  stationControlSighting,
  toDeviceBinding,
} from "./device-session.js";
import { profileAllows } from "@waitron/layouts";

export interface DownPrinter {
  stationId: string;
  stationName: string;
  printerId: string;
  printerName: string;
  since: string;
}

export interface DarkScreen {
  stationId: string;
  stationName: string;
  lastSeenAt: string | null;
}

export interface DarkPass {
  deviceId: string;
  deviceName: string;
  kind: "pass" | "pass_monitor";
  lastSeenAt: string | null;
}

export const SCREEN_DARK_MS = 3 * 60 * 1000;
export const WAITING_WINDOW_MS = 60 * 60 * 1000;

const laterDocument = alias(printJobs, "d");

export interface PrintersDownOptions {
  withSwitchedOff?: boolean;
}

export function stationPrintersDownQuery(
  tx: Transaction,
  now: Date,
  stationIds?: readonly string[],
  options: PrintersDownOptions = {},
) {
  return tx
    .select({
      stationId: kitchenStations.id,
      stationName: kitchenStations.name,
      printerId: printers.id,
      printerName: printers.name,
      since: min(printJobs.createdAt),
    })
    .from(stationPrinterPairs)
    .innerJoin(kitchenStations, eq(kitchenStations.id, stationPrinterPairs.stationId))
    .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, stationPrinterPairs.printerId)))
    .innerJoin(
      sql`${printJobs} indexed by print_jobs_pull_idx`,
      eq(printJobs.printerId, printers.id),
    )
    .where(
      and(
        options.withSwitchedOff === true ? undefined : eq(kitchenStations.active, true),
        stationIds === undefined ? undefined : inArray(kitchenStations.id, [...stationIds]),
        eq(printers.active, true),
        inArray(printJobs.status, UNPRINTED_STATUSES),
        printJobInTrouble(now),
        sql`not exists (select 1 from ${printJobs} as ${laterDocument} indexed by print_jobs_pull_idx
        where ${laterDocument.printerId} = ${printJobs.printerId}
        and ${laterDocument.kind} = 'document'
        and ${laterDocument.status} = 'done'
        and ${laterDocument}.rowid > ${printJobs}.rowid)`,
      ),
    )
    .groupBy(kitchenStations.id, kitchenStations.name, printers.id, printers.name)
    .orderBy(kitchenStations.name, kitchenStations.id, printers.name, printers.id);
}

export async function stationPrintersDown(
  tx: Transaction,
  now: Date,
  stationIds?: readonly string[],
  options: PrintersDownOptions = {},
): Promise<DownPrinter[]> {
  if (stationIds?.length === 0) return [];
  const rows = await stationPrintersDownQuery(tx, now, stationIds, options);
  return rows
    .sort(
      (a, b) =>
        compareStationNames(a.stationName, b.stationName) || a.stationId.localeCompare(b.stationId),
    )
    .map((r) => ({ ...r, since: r.since! }));
}

function withoutPrintedPaper() {
  return sql`not exists (select 1 from ${kitchenPrintJobLines}
              join ${kitchenPrintJobs} on ${kitchenPrintJobs.printJobId} = ${kitchenPrintJobLines.printJobId}
              join ${printJobs} on ${printJobs.id} = ${kitchenPrintJobLines.printJobId}
              where ${kitchenPrintJobLines.workingOrderLineId} = ${ticketItems.workingOrderLineId}
              and ${kitchenPrintJobs.stationId} = ${ticketItems.stationId}
              and ${queuedSinceFiredHere()}
              and ${printedOrResent(printJobs)})`;
}

export async function stationsWithoutOutput(tx: Transaction, now: Date) {
  const stations = await tx
    .select({ id: kitchenStations.id })
    .from(kitchenStations)
    .where(eq(kitchenStations.active, true));
  const missing = new Set(stations.map((s) => s.id));
  for (const pair of await printerMappings(tx, [...missing])) missing.delete(pair.stationId);
  if (!missing.size) return [];
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const active = await tx
    .select({
      id: devices.id,
      lastSeenAt: devices.lastSeenAt,
      formFactor: deviceProfiles.formFactor,
    })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(eq(devices.active, true));
  const screens = await VENUE_SERVICE.readDevicesKitchenScreens(
    tx,
    active
      .filter(
        (d) =>
          d.formFactor === "kds" || (lastDeviceSighting(tx, d.id, d.lastSeenAt) ?? "") >= since,
      )
      .map((d) => d.id),
  );
  for (const views of screens.values()) {
    for (const view of views) {
      if (view.kind !== "station") continue;
      for (const slot of view.stations) missing.delete(slot.id);
    }
  }
  if (!missing.size) return [];
  const rows = await tx
    .select({
      stationId: kitchenStations.id,
      stationName: kitchenStations.name,
      since: min(ticketItems.firedAt),
    })
    .from(kitchenStations)
    .innerJoin(ticketItems, eq(ticketItems.stationId, kitchenStations.id))
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(
      and(
        inArray(kitchenStations.id, [...missing]),
        inArray(ticketItems.state, ["queued", "preparing", "ready"]),
        gte(ticketItems.firedAt, since),
        eq(ticketItems.madeHere, false),
        ne(workingOrders.status, "abandoned"),
        gt(firedQuantity, 0),
        withoutPrintedPaper(),
      ),
    )
    .groupBy(kitchenStations.id, kitchenStations.name)
    .orderBy(kitchenStations.id);
  return rows.sort((a, b) => compareStationNames(a.stationName, b.stationName));
}

export function waitingDishesQuery(
  tx: Transaction,
  now: Date,
  stationIds?: readonly string[],
  options: { withoutPrintedPaper?: boolean } = {},
) {
  const since = new Date(now.getTime() - WAITING_WINDOW_MS).toISOString();
  return tx
    .selectDistinct({ stationId: kitchenStations.id })
    .from(kitchenStations)
    .innerJoin(ticketItems, eq(ticketItems.stationId, kitchenStations.id))
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(
      and(
        stationIds === undefined ? undefined : inArray(kitchenStations.id, [...stationIds]),
        inArray(ticketItems.state, ["queued", "preparing"]),
        gte(ticketItems.firedAt, since),
        kitchenWork(),
        options.withoutPrintedPaper ? withoutPrintedPaper() : undefined,
      ),
    );
}

export async function stationsWithWaitingDishes(
  tx: Transaction,
  now: Date,
  stationIds?: readonly string[],
): Promise<ReadonlySet<string>> {
  if (stationIds?.length === 0) return new Set();
  return new Set((await waitingDishesQuery(tx, now, stationIds)).map((r) => r.stationId));
}

export async function stationScreenSightings(tx: Transaction) {
  const screens = await VENUE_SERVICE.readStationScreens(tx);
  if (screens.length === 0) return new Map<string, string | null>();
  const seen = new Map(
    (
      await tx
        .select({
          id: devices.id,
          lastSeenAt: devices.lastSeenAt,
          ...deviceBindingColumns,
        })
        .from(devices)
        .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
        .where(
          inArray(
            devices.id,
            screens.map((screen) => screen.deviceId),
          ),
        )
    ).map((row) => [row.id, row]),
  );
  // A station's screens are dark when the most recent sighting among them is: one live screen
  // keeps the station lit.
  const lastSeen = new Map<string, string | null>();
  for (const screen of screens) {
    const device = seen.get(screen.deviceId)!;
    const report = stationControlSighting(tx, screen.deviceId, device.deviceProfileId);
    const canControl = profileAllows(toDeviceBinding(screen.deviceId, device), "prepare-orders");
    const at = report?.at ?? lastDeviceSighting(tx, screen.deviceId, device.lastSeenAt);
    for (const stationId of screen.stationIds) {
      const controllingAt =
        canControl && (report === undefined || report.stations.has(stationId)) ? at : null;
      const before = lastSeen.get(stationId);
      lastSeen.set(
        stationId,
        before === undefined ||
          before === null ||
          (controllingAt !== null && controllingAt > before)
          ? controllingAt
          : before,
      );
    }
  }
  return lastSeen;
}

export async function stationScreensDark(tx: Transaction, now: Date): Promise<DarkScreen[]> {
  const darkBefore = new Date(now.getTime() - SCREEN_DARK_MS).toISOString();
  const lastSeen = await stationScreenSightings(tx);
  const dark = [...lastSeen].filter(([, at]) => at === null || at < darkBefore);
  if (dark.length === 0) return [];
  const waiting = new Set(
    (
      await waitingDishesQuery(
        tx,
        now,
        dark.map(([stationId]) => stationId),
        {
          withoutPrintedPaper: true,
        },
      )
    ).map((row) => row.stationId),
  );
  if (waiting.size === 0) return [];
  const darkSince = new Map(dark);
  const stations = await tx
    .select({ id: kitchenStations.id, name: kitchenStations.name })
    .from(kitchenStations)
    .where(inArray(kitchenStations.id, [...waiting]))
    .orderBy(kitchenStations.name, kitchenStations.id);
  return stations
    .sort((a, b) => compareStationNames(a.name, b.name) || a.id.localeCompare(b.id))
    .map((station) => ({
      stationId: station.id,
      stationName: station.name,
      lastSeenAt: darkSince.get(station.id)!,
    }));
}

/** Active kitchen displays running a pass screen or pass monitor, unseen for `SCREEN_DARK_MS`,
 *  whose own board would list a dish fired, or requested and waiting for the pass, within
 *  `WAITING_WINDOW_MS`. A held dish has neither time, so it never counts. */
export async function passScreensDark(tx: Transaction, now: Date): Promise<DarkPass[]> {
  const darkBefore = new Date(now.getTime() - SCREEN_DARK_MS).toISOString();
  const silent = await tx
    .select({ id: devices.id, label: devices.label, lastSeenAt: devices.lastSeenAt })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(
      and(
        eq(devices.active, true),
        eq(deviceProfiles.formFactor, "kds"),
        or(isNull(devices.lastSeenAt), lt(devices.lastSeenAt, darkBefore)),
      ),
    )
    .orderBy(devices.label, devices.id);
  if (silent.length === 0) return [];
  const screens = await VENUE_SERVICE.readDevicesKitchenScreens(
    tx,
    silent.map((device) => device.id),
  );
  const passes = silent.flatMap((device) => {
    const lastSeenAt = lastDeviceSighting(tx, device.id, device.lastSeenAt);
    if (lastSeenAt !== null && lastSeenAt >= darkBefore) return [];
    const running = screens.get(device.id)!.find((screen) => screen.available);
    return running === undefined || running.kind === "station"
      ? []
      : [{ ...device, lastSeenAt, kind: running.kind, scope: passScopeOf(running) }];
  });
  if (passes.length === 0) return [];
  const since = new Date(now.getTime() - WAITING_WINDOW_MS).toISOString();
  const dishes = await firedPassDishes(
    tx,
    since,
    passes.some((pass) => pass.scope.zoneIds !== null),
  );
  if (dishes.length === 0) return [];
  return passes
    .filter((pass) => dishes.some((dish) => passSees(pass.scope, dish)))
    .map((pass) => ({
      deviceId: pass.id,
      deviceName: pass.label,
      kind: pass.kind,
      lastSeenAt: pass.lastSeenAt,
    }));
}
