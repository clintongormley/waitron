import type { ActivityActor } from "@waitron/module";
import { and, eq } from "drizzle-orm";
import { kitchenStations, readVenueClock, recordActivity, type Transaction } from "@waitron/db";
import { venueMomentAt, type VenueMoment } from "@waitron/reporting";
import { AppError } from "@waitron/shared";
import { activeStationStatus } from "./routing.js";
import { stationStates } from "./routing-store.js";
import "./errors.js";

export async function venueMoment(tx: Transaction, at: Date): Promise<VenueMoment | null> {
  return venueMomentAt(at, await readVenueClock(tx));
}

async function requireStation(tx: Transaction, stationId: string) {
  const [station] = await tx
    .select({
      id: kitchenStations.id,
      active: kitchenStations.active,
      isDefault: kitchenStations.isDefault,
      closedOnDay: kitchenStations.closedOnDay,
      closedSendsToStationId: kitchenStations.closedSendsToStationId,
      whenClosedSendsToStationId: kitchenStations.whenClosedSendsToStationId,
    })
    .from(kitchenStations)
    .where(and(eq(kitchenStations.id, stationId), eq(kitchenStations.active, true)));
  if (station === undefined) throw new AppError("station.not_found", { stationId });
  return station;
}

type Closure = { to: string | null };

export async function setStationToday(
  tx: Transaction,
  stationId: string,
  closure: Closure | null,
  at: Date,
  actor: ActivityActor,
): Promise<void> {
  const station = await requireStation(tx, stationId);
  const moment = await venueMoment(tx, at);
  if (moment === null) throw new AppError("time_zone.unreadable", {});
  await writeStationToday(tx, station, moment.businessDay, closure, at, actor);
}

async function writeStationToday(
  tx: Transaction,
  station: Awaited<ReturnType<typeof requireStation>>,
  businessDay: string,
  closure: Closure | null,
  at: Date,
  actor: ActivityActor,
) {
  const stationId = station.id;
  const wasClosed = station.closedOnDay === businessDay;
  const closed = closure !== null;
  const destination = closure?.to ?? null;
  await tx
    .update(kitchenStations)
    .set({ closedOnDay: closed ? businessDay : null, closedSendsToStationId: destination })
    .where(eq(kitchenStations.id, stationId));
  if (wasClosed !== closed || (closed && station.closedSendsToStationId !== destination))
    await recordActivity(tx, {
      kind: closed ? "station.closed_for_day" : "station.reopened",
      subjectId: stationId,
      personId: actor.personId,
      deviceId: actor.deviceId,
      at,
      data: {
        businessDay,
        sendsTo: closed ? destination : station.closedSendsToStationId,
        authorizedBy: actor.authorizedBy,
      },
    });
}

export async function stationDestinations(
  tx: Transaction,
  stationId: string,
  at: Date,
): Promise<readonly { id: string; name: string; isDefault: boolean; preferred: boolean }[]> {
  const { whenClosedSendsToStationId } = await requireStation(tx, stationId);
  const states = await stationStates(tx, at);
  return [...states]
    .filter(([id, state]) => id !== stationId && state.open)
    .map(([id, { name, isDefault }]) => ({
      id,
      name,
      isDefault,
      preferred: id === whenClosedSendsToStationId,
    }));
}

export async function assertStationDestination(
  tx: Transaction,
  stationId: string,
  sendsToStationId: string,
) {
  const refuse = (reason: "self" | "unknown" | "inactive") =>
    new AppError("station.destination_invalid", { stationId, sendsToStationId, reason });
  if (sendsToStationId === stationId) throw refuse("self");
  const [destination] = await tx
    .select({
      active: kitchenStations.active,
      isDefault: kitchenStations.isDefault,
      closedOnDay: kitchenStations.closedOnDay,
    })
    .from(kitchenStations)
    .where(eq(kitchenStations.id, sendsToStationId));
  if (destination === undefined) throw refuse("unknown");
  if (!destination.active) throw refuse("inactive");
  return destination;
}

export async function closeStationForToday(
  tx: Transaction,
  stationId: string,
  sendsToStationId: string,
  at: Date,
  actor: ActivityActor,
): Promise<void> {
  const station = await requireStation(tx, stationId);
  if (station.isDefault) throw new AppError("station.always_open", { stationId });
  const destination = await assertStationDestination(tx, stationId, sendsToStationId);
  const moment = await venueMoment(tx, at);
  if (moment === null) throw new AppError("time_zone.unreadable", {});
  if (
    !activeStationStatus(destination.isDefault, destination.closedOnDay === moment.businessDay).open
  )
    throw new AppError("station.destination_invalid", {
      stationId,
      sendsToStationId,
      reason: "closed",
    });
  await writeStationToday(tx, station, moment.businessDay, { to: sendsToStationId }, at, actor);
}

export async function openStationForToday(
  tx: Transaction,
  stationId: string,
  at: Date,
  actor: ActivityActor,
): Promise<void> {
  await setStationToday(tx, stationId, null, at, actor);
}
