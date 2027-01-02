import { effectiveTableOrdering } from "@waitron/venue-service";
import { paymentSendsDishes } from "./bill-payment-allergy.js";
import { endGuestOrders } from "./guest-approval.js";
import { phonePaymentAvailable, type TablePaymentDeps } from "./table-payment.js";
import { compareDecimal } from "@waitron/shared";
import { billPaymentTotal, fundsOf, readHeld, receivedHoldsMoney } from "./bill-payment-rows.js";
import { setBillRequest } from "./bill-request.js";
import type { FloorAnnotator } from "@waitron/module";
import { guestTips, guestBillBalance, guestTableHeader } from "./guest-table.js";
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import {
  getCredential,
  validatePayload,
  putCredential,
  tryGetCredential,
  type KeyRing,
} from "@waitron/credentials";
import {
  diningTables,
  departments,
  floorZones,
  guestTableOrders,
  parties,
  partyTables,
  readDeploymentEnvironment,
  workingOrders,
  type Database,
  type GuestTableVisit as Visit,
  type Transaction,
} from "@waitron/db";
import { sha256Hex } from "@waitron/handover";

import { readBillEditState } from "./bill-editing.js";
import { readPartyFinishReadiness } from "./finish-party-service.js";
import { bumpPartyRevision, partyFamily, partyRevision } from "./parties.js";
import { readFamilyBills } from "./party-close.js";
import { survivingParty } from "./party-allergy.js";

const ref = { purpose: "ordering.table" } as const;

export async function orderingSecret(tx: Transaction, ring: KeyRing) {
  const saved = await tryGetCredential(tx, ring, ref);
  if (saved) validatePayload(ref.purpose, saved);
  const secret = saved?.secret ?? randomBytes(32).toString("base64url");
  if (!saved) await putCredential(tx, ring, { ...ref, value: { secret }, personId: null });
  return { secret };
}

export async function tableCodes(
  tx: Transaction,
  ring: KeyRing,
  replace: false | ReadonlySet<string>,
) {
  const { secret } = await orderingSecret(tx, ring);
  const key = createHmac("sha256", secret).update("table-code").digest();
  const codes = new Map<string, string>();
  for (const table of await tx.select().from(diningTables)) {
    const generation = table.orderCodeGeneration + (replace && replace.has(table.id) ? 1 : 0);
    const code = createHmac("sha256", key)
      .update(JSON.stringify([table.id, generation]))
      .digest("base64url");
    const hash = sha256Hex(code);
    if (hash !== table.orderCodeHash) {
      await tx
        .update(diningTables)
        .set({ orderCodeGeneration: generation, orderCodeHash: hash })
        .where(eq(diningTables.id, table.id));
    }
    codes.set(table.id, code);
  }
  if (replace)
    // The phone's scan, not the row's table: the guests may have moved before sending.
    await endGuestOrders(
      tx,
      inArray(sql`${guestTableOrders.pending} ->> '$.visit.tableId'`, [...replace]),
    );
  return codes;
}

const lifetime = 12 * 60 * 60 * 1000;

type PassKind = "table-visit" | "order-key" | "bill-link" | "booking-key";

async function signature(
  tx: Transaction,
  saved: Record<string, string>,
  kind: PassKind,
  body: string,
) {
  validatePayload(ref.purpose, saved);
  // The stamp keeps a practice pass from opening on live, even where both hold the same secret.
  const stamp = await readDeploymentEnvironment(tx);
  const key = createHmac("sha256", saved.secret!)
    .update(JSON.stringify([kind, stamp]))
    .digest();
  return createHmac("sha256", key).update(body).digest("base64url");
}

async function freeForScan(tx: Transaction, partyId: string, phoneId: string) {
  const bills = await readFamilyBills(tx, await partyFamily(tx, partyId));
  // A joining party’s final bill moves mark its arrival at this table.
  const lastMoved = tx.get(
    sql`select 1 from bill_departures where party_id = ${partyId} and kind = 'last_move'
        and number > coalesce((
          select max(d.number) from parties p join bill_departures d on d.party_id = p.id
          where p.merged_into_party_id = ${partyId} and d.kind = 'move'
        ), 0)`,
  );
  if (
    !lastMoved &&
    (!bills.some((bill) => bill.status === "settled") ||
      bills.some((bill) => bill.status === "open" && bill.lines > 0))
  )
    return false;
  const expectedEdits = [];
  for (const id of bills.map((bill) => bill.id).sort()) {
    expectedEdits.push(await readBillEditState(tx, id));
  }
  const readiness = await readPartyFinishReadiness(tx, {
    partyId,
    operatorId: phoneId,
    expectedPartyRevision: await partyRevision(tx, partyId),
    expectedEdits,
  });
  return readiness.ready;
}

export async function signPass(
  tx: Transaction,
  saved: Record<string, string>,
  kind: PassKind,
  body: string,
) {
  return body + "." + (await signature(tx, saved, kind, body));
}

export async function verifiedPassBody(
  tx: Transaction,
  ring: KeyRing,
  kind: PassKind,
  pass: string,
) {
  const [body, mac, extra] = pass.split(".");
  if (!body || !mac || extra !== undefined || pass.length > 512) return null;
  const saved = await tryGetCredential(tx, ring, ref);
  if (!saved) return null;
  const expected = Buffer.from(await signature(tx, saved, kind, body));
  const supplied = Buffer.from(mac);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  return body;
}

/** What a phone's scan of the table records now, before its own id and time. */
async function scanTable(tx: Transaction, at: SQL) {
  const [table] = await tx
    .select({
      tableId: diningTables.id,
      partyId: partyTables.partyId,
      generation: diningTables.orderCodeGeneration,
      joinCount: diningTables.joinCount,
      departureNumber: sql<number>`(select coalesce(max(number), 0) from bill_departures)`,
    })
    .from(diningTables)
    .leftJoin(
      partyTables,
      and(eq(partyTables.tableId, diningTables.id), isNull(partyTables.leftAt)),
    )
    .where(at);
  return table;
}

export async function openVisit(tx: Transaction, ring: KeyRing, code: string, now: number) {
  const table = await scanTable(tx, eq(diningTables.orderCodeHash, sha256Hex(code)));
  if (!table) return { status: 404, error: "table.code_unknown" } as const;
  const visit: Visit = { ...table, phoneId: randomUUID(), openedAt: now };
  if (visit.partyId && (await freeForScan(tx, visit.partyId, visit.phoneId))) visit.partyId = null;

  return {
    ...visit,
    pass: await visitPass(tx, ring, visit),
    endsAt: new Date(now + lifetime).toISOString(),
  };
}

export async function visitPass(tx: Transaction, ring: KeyRing, visit: Visit) {
  const body = Buffer.from(JSON.stringify(visit)).toString("base64url");
  return signPass(tx, await getCredential(tx, ring, ref), "table-visit", body);
}

// The signature authenticates the scan. The party may have moved or finished since then.
export async function verifyVisit(tx: Transaction, ring: KeyRing, pass: string, now: number) {
  const body = await verifiedPassBody(tx, ring, "table-visit", pass);
  if (!body) return { status: 401, error: "pass.invalid" } as const;
  const visit = JSON.parse(Buffer.from(body, "base64url").toString()) as Visit;
  if (visitExpired(visit, now)) return { status: 410, error: "visit.ended" } as const;
  return visit;
}

export async function resolveVisit(
  tx: Transaction,
  ring: KeyRing,
  pass: string,
  now: number,
  billId?: string,
) {
  const visit = await verifyVisit(tx, ring, pass, now);
  if ("error" in visit) return visit;
  const resolved = await resolveParty(tx, visit, billId);
  if (resolved.error) return resolved;
  const table = tx.get<{ generation: number }>(sql`
    select order_code_generation as generation from dining_tables where id = ${visit.tableId}`);
  if (table && table.generation === visit.generation) return { ...resolved, replaced: false };

  const ended = { status: 410, error: "visit.ended" } as const;
  if (resolved.tableId !== visit.tableId || !resolved.partyId) return ended;
  // Paying for selected dishes moves their lines onto a separate bill, even after settlement.
  const own = tx.all<{ id: string }>(sql`
    select id from working_orders w
    where party_id = ${resolved.partyId} and exists (
      select 1 from working_order_lines l where l.phone_id = ${visit.phoneId}
        and l.working_order_id in (
          select w.id union all
          select child.id from working_orders child join bill_payments p on p.working_order_id = child.id
          where child.items_paid_from = w.id and p.state in ('pending', 'received')
        )
    )`);
  const bills = resolved.bills.filter((bill) => own.some(({ id }) => id === bill.billId));
  if (!bills.length) return ended;
  if (billId !== undefined && !bills.some((bill) => bill.billId === resolved.billId))
    return { status: 400, error: "request.invalid", field: "billId" } as const;
  return { ...resolved, bills, replaced: true };
}

export function packId(id: string) {
  return Buffer.from(id.replaceAll("-", ""), "hex");
}

export function unpackId(bytes: Buffer) {
  return bytes.toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

const NO_PARTY = Buffer.alloc(16);

/** Signs the phone's original scan, so another phone gets its limits and the same link again. */
export async function billLink(
  tx: Transaction,
  ring: KeyRing,
  pass: string,
  billId: string,
  now: number,
) {
  const visit = await verifyVisit(tx, ring, pass, now);
  if ("error" in visit) return visit;
  return signBillLink(tx, await getCredential(tx, ring, ref), visit, billId);
}

/** The link for the bill a waiter shows, as if its table were scanned now; null if it would not open. */
export async function tillBillLink(
  tx: Transaction,
  ring: KeyRing,
  partyId: string,
  billId: string,
  now: number,
  payment?: TablePaymentDeps,
) {
  const table = await currentTable(tx, partyId);
  if (!table) return null;
  const at = eq(diningTables.id, table.tableId);
  const [room] = await tx
    .select({ ordering: effectiveTableOrdering, payFirst: floorZones.tablePayFirst })
    .from(diningTables)
    .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(at);
  // `openBillLink` does not check this; the guest's `openBill` read does.
  if (
    room!.ordering === "off" ||
    (room!.payFirst && !(await phonePaymentAvailable(tx, payment, table.tableId)))
  )
    return null;
  const visit = { ...(await scanTable(tx, at))!, openedAt: now };
  const link = await signBillLink(tx, await orderingSecret(tx, ring), visit, billId);
  return "error" in (await openBillLink(tx, ring, link, now)) ? null : link;
}

async function signBillLink(
  tx: Transaction,
  saved: Record<string, string>,
  visit: Omit<Visit, "phoneId">,
  billId: string,
) {
  const numbers = Buffer.alloc(18);
  numbers.writeUInt32BE(visit.generation, 0);
  numbers.writeUInt32BE(visit.joinCount, 4);
  numbers.writeUInt32BE(visit.departureNumber, 8);
  numbers.writeUIntBE(visit.openedAt, 12, 6);
  const body = Buffer.concat([
    packId(billId),
    packId(visit.tableId),
    visit.partyId === null ? NO_PARTY : packId(visit.partyId),
    numbers,
  ]).toString("base64url");
  return signPass(tx, saved, "bill-link", body);
}

/** Every link that no longer opens gets one answer, so a guess learns nothing. */
export async function openBillLink(tx: Transaction, ring: KeyRing, link: string, now: number) {
  const dead = { status: 401, error: "pass.invalid" } as const;
  const body = await verifiedPassBody(tx, ring, "bill-link", link);
  if (!body) return dead;
  const bytes = Buffer.from(body, "base64url");
  const party = bytes.subarray(32, 48);
  const visit: Visit = {
    tableId: unpackId(bytes.subarray(16, 32)),
    partyId: party.equals(NO_PARTY) ? null : unpackId(party),
    generation: bytes.readUInt32BE(48),
    joinCount: bytes.readUInt32BE(52),
    departureNumber: bytes.readUInt32BE(56),
    phoneId: randomUUID(),
    openedAt: bytes.readUIntBE(60, 6),
  };
  const pass = await visitPass(tx, ring, visit);
  const resolved = await resolveVisit(tx, ring, pass, now, unpackId(bytes.subarray(0, 16)));
  if (resolved.error !== undefined || !("billId" in resolved)) return dead;
  const { billId } = resolved;
  if (resolved.bills.some((bill) => bill.billId === billId && bill.paid)) return dead;
  return { pass, billId, endsAt: new Date(visit.openedAt + lifetime).toISOString() };
}

function visitExpired(visit: Visit, now: number) {
  return now >= visit.openedAt + lifetime;
}

export async function endedGuestVisit(tx: Transaction, visit: Visit, now: number) {
  if (visitExpired(visit, now)) return true;
  const current = await resolveParty(tx, visit);
  return "error" in current && current.error === "visit.ended";
}

async function resolveParty(tx: Transaction, visit: Visit, billId?: string) {
  const invalid = { status: 400, error: "request.invalid", field: "billId" } as const;
  const ended = { status: 410, error: "visit.ended" } as const;
  let first = visit.partyId;
  if (!first) {
    const next = visit.joinCount + 1;
    const table = tx.get<{ count: number; heldBy: string | null }>(sql`
      select t.join_count as count, pt.party_id as heldBy from dining_tables t
      left join party_tables pt on pt.table_id = t.id and pt.left_at is null
      where t.id = ${visit.tableId}`);
    if (table?.count === visit.joinCount) {
      if (billId !== undefined) return invalid;
      const previousParty = table.heldBy
        ? {
            id: table.heldBy,
            scannedAt: new Date(visit.openedAt).toISOString(),
            ready: await freeForScan(tx, table.heldBy, visit.phoneId),
          }
        : undefined;
      return { ...visit, bills: [], movedAlone: false, previousParty };
    }
    first =
      tx.get<{ partyId: string }>(sql`
      select party_id as partyId from party_tables
      where table_id = ${visit.tableId} and join_number = ${next}
      union all
      select p.id from parties p, json_each(p.table_joins) j
      where p.merged_into_party_id is not null and j.value ->> '$.tableId' = ${visit.tableId}
        and j.value ->> '$.joinNumber' = ${next}
      limit 1`)?.partyId ?? null;
    if (!first) return ended;
  }
  const [party] = await tx
    .select({ merged: parties.mergedIntoPartyId })
    .from(parties)
    .where(eq(parties.id, first));
  if (!party) return ended;
  const partyId = party.merged ? await survivingParty(tx, party.merged) : first;
  // A destination's earlier moves do not end visits joining it later.
  const last = tx.get<{ number: number }>(sql`
    with recursive joined(id, arrived) as (
      select ${first}, ${visit.departureNumber}
      union select p.merged_into_party_id, coalesce((
        select max(number) from bill_departures
        where party_id = p.id and kind = 'move' and number > j.arrived
      ), j.arrived)
      from parties p join joined j on p.id = j.id where p.merged_into_party_id is not null
    )
    select number from bill_departures join joined on party_id = joined.id
    where kind = 'last_move' and number > arrived order by number limit 1`);
  if (billId !== undefined) {
    // Check the requested id as well as its successor. An unrelated bill may
    // have merged into the same bill as the phone's own.
    const bill = tx.get<{
      id: string;
      partyId: string | null;
      status: string;
    }>(sql`
      with recursive
      inputs(id) as (
        select ${billId} union select w.id from working_orders w join inputs i on w.merged_into_bill_id = i.id
      ),
      successors(id) as (
        select ${billId}
        union select w.merged_into_bill_id from working_orders w join successors s on w.id = s.id
      )
      select w.id, w.party_id as partyId, w.status
      from working_orders w join successors s on w.id = s.id where w.merged_into_bill_id is null
        and ((${last ? 0 : 1} and w.party_id = ${partyId} and exists (
          select 1 from working_orders where id = ${billId} and party_id = ${partyId}
        )) or exists (
          select 1 from bill_departures where (bill_id in inputs or (
            bill_id in successors and exists (
              select 1 from working_orders where id = ${billId} and party_id = ${first}
            )
          ))
            and kind <> 'settlement' and party_id = ${first} and number > ${visit.departureNumber}
            and number <= ${last?.number ?? Number.MAX_SAFE_INTEGER}
        ))`);
    if (!bill) return invalid;
    if (!bill.partyId) return ended;
    if (bill.status === "abandoned") return { status: 409, error: "bill.closed", billId } as const;
    const table = await currentTable(tx, bill.partyId, visit.tableId);
    if (!table) return ended;
    const movedAlone = !!last || bill.partyId !== partyId;
    const bills = await guestBills(tx, bill.partyId, visit, movedAlone ? bill.id : undefined);
    if (!bills.some((entry) => entry.billId === bill.id)) return invalid;
    return {
      ...visit,
      partyId: bill.partyId,
      billId: bill.id,
      movedAlone,
      bills,
      tableId: table.tableId,
    };
  }
  if (last) return ended;
  const table = await currentTable(tx, partyId, visit.tableId);
  return table
    ? {
        ...visit,
        scannedFree: visit.partyId === null,
        partyId,
        tableId: table.tableId,
        movedAlone: false,
        bills: await guestBills(tx, partyId, visit),
      }
    : ended;
}

async function guestBills(
  tx: Transaction,
  partyId: string,
  scan: Pick<Visit, "departureNumber" | "openedAt">,
  onlyBill?: string,
) {
  const rows = await tx
    .select({
      billId: workingOrders.id,
      itemsPaidFrom: workingOrders.itemsPaidFrom,
      number: workingOrders.billNumber,
      name: workingOrders.billName,
      paid: sql<boolean>`${workingOrders.status} = 'settled'`.mapWith(Boolean),
    })
    .from(workingOrders)
    .where(
      and(
        eq(workingOrders.partyId, partyId),
        onlyBill === undefined ? undefined : eq(workingOrders.id, onlyBill),
        ne(workingOrders.status, "abandoned"),
        sql`not exists (select 1 from bill_departures where bill_id = ${workingOrders.id}
          and ${workingOrders.status} = 'settled'
          and kind = 'settlement' and number <= ${scan.departureNumber}
          and not exists (select 1 from bill_reopenings where working_order_id = ${workingOrders.id}
            and closed_at >= ${new Date(scan.openedAt).toISOString()}))`,
        sql`(${workingOrders.itemsPaidFrom} is null or (
          ${workingOrders.status} <> 'settled' and not exists (
            select 1 from bill_payments p
            where p.working_order_id = ${workingOrders.id} and p.state = 'pending'
          )
        ))`,
        isNotNull(workingOrders.billNumber),
      ),
    )
    .orderBy(workingOrders.billNumber);
  const bills = [];
  for (const { itemsPaidFrom, ...bill } of rows) {
    if (itemsPaidFrom !== null) {
      const { held, advances } = await readHeld(tx, [bill.billId]);
      if (held.some(receivedHoldsMoney)) {
        const total = await billPaymentTotal(tx, bill.billId, advances);
        if (compareDecimal(fundsOf(bill.billId, total, held).received, total) >= 0) continue;
      }
    }
    bills.push(bill);
  }
  return bills;
}

export async function currentTable(tx: Transaction, partyId: string, scanned = "") {
  const [table] = await tx
    .select({ tableId: partyTables.tableId })
    .from(partyTables)
    .innerJoin(parties, eq(parties.id, partyTables.partyId))
    .where(and(eq(parties.id, partyId), eq(parties.state, "open"), isNull(partyTables.leftAt)))
    .orderBy(
      sql`${partyTables.tableId} = ${scanned} desc`,
      partyTables.joinedAt,
      partyTables.tableId,
    )
    .limit(1);
  return table;
}

export interface TableOptions {
  payFirstAvailable?: (tx: Transaction, tableId: string) => Promise<boolean>;
  booking?: NonNullable<FloorAnnotator["seating"]>["read"];
  payment?: TablePaymentDeps;
}

export function tableSummary(
  ring: KeyRing,
  { booking, payment }: TableOptions = {},
  db?: Database,
) {
  return async (
    tx: Transaction,
    pass: string,
    at: Date,
    billId?: string,
    language?: string,
    call?: "waiter" | "bill",
  ) => {
    const visit = await resolveVisit(tx, ring, pass, at.getTime(), billId);
    if (visit.error !== undefined) return visit;
    const phonePayment = await phonePaymentAvailable(tx, payment, visit.tableId);
    const header = await guestTableHeader(tx, visit, at, undefined, booking, phonePayment);
    if (visit.replaced) header.ordering = { state: "closed", bookedFor: null };
    const menuOnly = header.ordering.state === "menu_only";
    const chosen =
      "billId" in visit ? visit.bills.find((b) => b.billId === visit.billId) : undefined;
    if (billId !== undefined && !chosen)
      return { status: 400, error: "request.invalid", field: "billId" } as const;
    if (call && chosen && (chosen.billId !== billId || (call === "bill" && chosen.paid)))
      return { status: 409, error: "bill.closed", billId } as const;
    if (
      call === "bill" &&
      header.call !== "not_offered" &&
      !header.billRequested &&
      visit.partyId &&
      visit.bills.some((b) => !b.paid)
    ) {
      await setBillRequest(tx, visit.partyId, true, at.toISOString());
      await bumpPartyRevision(tx, visit.partyId);
      header.billRequested = true;
    }
    if (call === "waiter" && header.call === "none") {
      await tx
        .update(diningTables)
        .set({ callingAt: at.toISOString(), onMyWayAt: null })
        .where(eq(diningTables.id, visit.tableId));
      header.call = "calling";
    }
    return {
      replaced: visit.replaced,
      table: {
        ...(chosen && {
          bill: await guestBillBalance(
            tx,
            chosen,
            at,
            header.place,
            language,
            visit.phoneId,
            db,
            !visit.replaced,
          ),
        }),
        version: 1,
        at: at.toISOString(),
        ...header,
        ...(header.payFirst && {
          tips: await guestTips(tx),
        }),
        bills: menuOnly && !chosen ? [] : visit.bills,
        movedAlone: visit.movedAlone,
        phonePayment:
          phonePayment &&
          !(
            chosen &&
            header.askGuests &&
            visit.partyId &&
            (await paymentSendsDishes(tx, chosen.billId, visit.partyId))
          ),
      },
    };
  };
}
