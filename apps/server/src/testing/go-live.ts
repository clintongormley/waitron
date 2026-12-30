import { randomUUID } from "node:crypto";
import { recordSale } from "@waitron/core";
import {
  floorZones,
  nodes,
  openingHours,
  readStandardSeriesId,
  seasons,
  specialDayDates,
  specialDays,
  withTransaction,
  type Database,
} from "@waitron/db";
import { makeMasterKey } from "@waitron/credentials";
import type { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { saleInput, steadyClock } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { planVenue } from "@waitron/provisioning";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { nodeId as brandNodeId, seriesId as brandSeriesId } from "@waitron/shared";
import { diskKeyId } from "../disk-root.js";
import type { PracticeCloud } from "../go-live-preparation.js";
import { copyVenueForGoLive } from "../go-live-copy.js";
import type { LiveBuildDeps } from "../go-live-build.js";
import { ALL_MODULES } from "../modules.js";
import { mintMasterKey } from "./master-key.js";
import { practiceRequest } from "./practice-export.js";

type Suite = ReturnType<typeof useVenueDb>;
interface GoingLive {
  cloud?: PracticeCloud;
  today: string;
  now?: Date;
  sessionId?: string;
  taxId?: string;
  dayCutover?: string;
}

/** Makes a live venue in `target` that receives what `source` holds. */
export async function goLive(
  source: Suite,
  target: Suite,
  initialAdministratorId: string,
  { today, now, sessionId, taxId, dayCutover, cloud }: GoingLive,
) {
  const [practice] = await source.db.select({ id: nodes.id }).from(nodes);
  const request = practiceRequest();
  request.taxId = taxId ?? request.taxId;
  request.dayCutover = dayCutover ?? request.dayCutover;
  return applyVenue(planVenue(request, ALL_MODULES), {
    db: target.db,
    modules: ALL_MODULES,
    initialAdministratorId,
    beforeCommit: (tx, { nodeId }) =>
      copyVenueForGoLive(
        { venue: source.db, node: source.node },
        tx,
        {
          practiceNodeId: practice!.id,
          liveNodeId: nodeId!,
          sessionId: sessionId ?? randomUUID(),
          today,
          now: now ?? new Date(`${today}T12:00:00Z`),
        },
        cloud,
      ),
  });
}

/** Closes a zone from 20:00 to 05:00: every Friday, or on one `date` whose next day is not listed. */
export async function nightHours(db: Database, date?: string) {
  const [zone] = await db.select().from(floorZones);
  const times = { startsAt: "20:00:00", endsAt: "05:00:00" };
  const night = { zoneId: zone!.id, kind: "closed", ...times } as const;
  if (date === undefined) {
    const every = await db.select().from(seasons);
    const fridays = every.map(({ id }) => ({ ...night, seasonId: id, weekday: 5 }));
    await db.insert(openingHours).values(fridays);
    return;
  }
  const [special] = await db.insert(specialDays).values({ name: "Party" }).returning();
  const party = { specialDayId: special!.id, date };
  const [day] = await db.insert(specialDayDates).values(party).returning();
  await db.insert(openingHours).values({ ...night, specialDayDateId: day!.id });
}

type DiskHost = Required<Pick<LiveBuildDeps, "writeDiskMasterKey" | "writeDiskMasterSlot">>;

/** The disk host's rule, except that the real one may remove a slot to make room for a new one: it
 * adds a slot, or keeps one it holds and removes every other. */
export function diskHost(...held: string[]): DiskHost & { slots: string[] } {
  const slots = [...held];
  const write = async (slot: string, retire: boolean) => {
    if (!retire) slots.push(slot);
    else if (slots.includes(slot)) slots.splice(0, slots.length, slot);
    else throw new Error("the host holds no such slot");
  };
  return {
    slots,
    writeDiskMasterKey: (boxId, key, retire) => write(`${boxId}/${diskKeyId(key)}`, retire),
    writeDiskMasterSlot: (slot) => write(`${slot.boxId}/${slot.masterKeyId}`, slot.retire),
  };
}

type Confirming = Pick<LiveBuildDeps, "turns" | "practiceNodeId"> & { practice: Database };

/** Confirms a new master key in a backup turn, as the Dashboard does, up to its removal of the
 * others. `during` runs between adding its slot and saving it. */
export async function confirmMasterKey(
  { turns, practice, practiceNodeId }: Confirming,
  host: DiskHost,
  during?: () => Promise<unknown>,
  madeBy?: string,
): Promise<string> {
  const bytes = makeMasterKey();
  await turns(async () => {
    await host.writeDiskMasterKey(practiceNodeId, bytes, false);
    await during?.();
    await mintMasterKey(practice, { bytes, madeBy });
  });
  return `${practiceNodeId}/${diskKeyId(bytes)}`;
}

/** Records one sale on the only box `db` holds. */
export async function sell(db: Database, deploymentEnvironment: "production" | "preproduction") {
  const [node] = await db.select({ id: nodes.id }).from(nodes);
  const nodeId = brandNodeId(node!.id);
  const seriesId = brandSeriesId(await readStandardSeriesId(db, nodeId));
  const now = { ...steadyClock, now: () => ({ ...steadyClock.now(), instant: new Date() }) };
  const backend = new VerifactuBackend({ db, clock: now, deploymentEnvironment });
  await withTransaction(db, (tx) =>
    recordSale(tx, backend, saleInput({ nodeId, seriesId, clock: now })),
  );
}
