import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import {
  getCredential,
  validatePayload,
  putCredential,
  tryGetCredential,
  type KeyRing,
} from "@waitron/credentials";
import { diningTables, parties, partyTables, type Transaction } from "@waitron/db";
import { sha256Hex } from "@waitron/handover";

import { survivingParty } from "./party-allergy.js";

const ref = { purpose: "ordering.table" } as const;

export async function tableCodes(tx: Transaction, ring: KeyRing, replace: boolean) {
  const saved = await tryGetCredential(tx, ring, ref);
  if (saved) validatePayload(ref.purpose, saved);
  const secret = saved?.secret ?? randomBytes(32).toString("base64url");
  if (!saved) await putCredential(tx, ring, { ...ref, value: { secret }, personId: null });
  const key = createHmac("sha256", secret).update("table-code").digest();
  const codes = new Map<string, string>();
  for (const table of await tx.select().from(diningTables)) {
    const generation = table.orderCodeGeneration + (replace ? 1 : 0);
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
  return codes;
}

const lifetime = 12 * 60 * 60 * 1000;

interface Visit {
  tableId: string;
  partyId: string | null;
  phoneId: string;
  openedAt: number;
  joinCount: number;
  departureNumber: number;
}

function signature(saved: Record<string, string>, body: string) {
  validatePayload(ref.purpose, saved);
  const key = createHmac("sha256", saved.secret!).update("table-visit").digest();
  return createHmac("sha256", key).update(body).digest("base64url");
}

export async function openVisit(tx: Transaction, ring: KeyRing, code: string, now: number) {
  const [table] = await tx
    .select({
      tableId: diningTables.id,
      partyId: partyTables.partyId,
      joinCount: diningTables.joinCount,
      departureNumber: sql<number>`(select coalesce(max(number), 0) from bill_departures)`,
    })
    .from(diningTables)
    .leftJoin(
      partyTables,
      and(eq(partyTables.tableId, diningTables.id), isNull(partyTables.leftAt)),
    )
    .where(eq(diningTables.orderCodeHash, sha256Hex(code)));
  if (!table) return { status: 404, error: "table.code_unknown" } as const;
  const visit: Visit = { ...table, phoneId: randomUUID(), openedAt: now };
  const body = Buffer.from(JSON.stringify(visit)).toString("base64url");
  return {
    ...visit,
    pass: body + "." + signature(await getCredential(tx, ring, ref), body),
    endsAt: new Date(now + lifetime).toISOString(),
  };
}

// The signature authenticates the scan. The party may have moved or finished since then.
export async function verifyVisit(tx: Transaction, ring: KeyRing, pass: string, now: number) {
  const invalid = { status: 401, error: "pass.invalid" } as const;
  const [body, mac, extra] = pass.split(".");
  if (!body || !mac || extra !== undefined || pass.length > 512) return invalid;
  const saved = await tryGetCredential(tx, ring, ref);
  if (!saved) return invalid;
  const expected = Buffer.from(signature(saved, body));
  const supplied = Buffer.from(mac);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return invalid;
  const visit = JSON.parse(Buffer.from(body, "base64url").toString()) as Visit;
  if (now >= visit.openedAt + lifetime) return { status: 410, error: "visit.ended" } as const;
  return visit;
}

export async function resolveVisit(tx: Transaction, ring: KeyRing, pass: string, now: number) {
  const visit = await verifyVisit(tx, ring, pass, now);
  if ("error" in visit) return visit;
  let first = visit.partyId;
  if (!first) {
    const next = visit.joinCount + 1;
    const table = tx.get<{ count: number }>(
      sql`select join_count as count from dining_tables where id = ${visit.tableId}`,
    );
    if (table?.count === visit.joinCount) return visit;
    first =
      tx.get<{ partyId: string }>(sql`
      select party_id as partyId from party_tables
      where table_id = ${visit.tableId} and join_number = ${next}
      union all
      select p.id from parties p, json_each(p.table_joins) j
      where p.merged_into_party_id is not null and j.value ->> '$.tableId' = ${visit.tableId}
        and j.value ->> '$.joinNumber' = ${next}
      limit 1`)?.partyId ?? null;
    if (!first) return { status: 410, error: "visit.ended" } as const;
  }
  const [party] = await tx
    .select({ state: parties.state, merged: parties.mergedIntoPartyId })
    .from(parties)
    .where(eq(parties.id, first));
  if (party?.state === "open") return { ...visit, partyId: first };
  if (!party?.merged) return { status: 410, error: "visit.ended" } as const;
  const partyId = await survivingParty(tx, party.merged);
  const [survivor] = await tx
    .select({ state: parties.state })
    .from(parties)
    .where(eq(parties.id, partyId));
  if (survivor?.state !== "open") return { status: 410, error: "visit.ended" } as const;
  return { ...visit, partyId };
}
