import { appendOriginalForReturn } from "./testing/returned-invoice.js";
import type { CanonicalValue } from "@waitron/membership";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";

import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedNode, type SeededNode } from "./testing/seed.js";
import {
  readReturnedOriginals,
  receiveReturnedOriginals,
  type ReturnRow,
} from "./handover-return.js";
import { VERIFACTU_HANDOVER } from "./handover-summary.js";

const source = useVenueDb({ migrations: TEST_MIGRATIONS });
const receiver = useVenueDb({ migrations: TEST_MIGRATIONS });
const receivedAt = new Date("2026-07-20T18:00:00.000Z");
async function fixture() {
  const node = await seedNode(source.db, "Returning");
  await withTransaction(receiver.db, async (tx) => {
    for (const table of [
      "taxpayer",
      "settings",
      "device_profiles",
      "nodes",
      "invoice_series",
      "verifactu_identities",
      "devices",
    ]) {
      for (const row of source.db.all<ReturnRow>(sql`select * from ${sql.identifier(table)}`)) {
        const entries = Object.entries(row);
        await tx.execute(sql`insert into ${sql.identifier(table)}
          (${sql.join(
            entries.map(([key]) => sql.identifier(key)),
            sql`, `,
          )})
          values (${sql.join(
            entries.map(([, value]) => sql`${value}`),
            sql`, `,
          )})`);
      }
    }
  });
  return node;
}
const append = (node: SeededNode, number: number) =>
  appendOriginalForReturn(source.db, node, number);
async function inventory(node: SeededNode) {
  return withTransaction(source.db, (tx) => readReturnedOriginals(tx, node.nodeId));
}
async function receive(
  node: SeededNode,
  batch: Awaited<ReturnType<typeof inventory>>,
  now = receivedAt,
) {
  return withTransaction(receiver.db, (tx) =>
    VERIFACTU_HANDOVER.returnRecords!.receive(
      tx,
      node.nodeId,
      batch as unknown as CanonicalValue,
      now,
      { own: {} },
    ),
  );
}
function markers() {
  return receiver.db.all(sql`select * from returned_invoice_records order by record_id`);
}

it("marks only newly imported originals and keeps their first receipt on replay", async () => {
  const node = await fixture();
  await append(node, 1);
  const copied = await inventory(node);
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, node.nodeId, copied, receivedAt),
  );
  const imported = await append(node, 2);
  const batch = await inventory(node);
  expect(await receive(node, batch)).toBe(true);
  expect(markers()).toEqual([{ record_id: imported, received_at: receivedAt.toISOString() }]);
  expect(await receive(node, batch, new Date("2026-07-21T18:00:00Z"))).toBe(true);
  expect(markers()).toEqual([{ record_id: imported, received_at: receivedAt.toISOString() }]);
});

it("marks an imported prefix even when a later record is refused", async () => {
  const node = await fixture();
  await append(node, 1);
  const copied = await inventory(node);
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, node.nodeId, copied, receivedAt),
  );
  const prefix = await append(node, 2);
  await append(node, 3);
  const batch = await inventory(node);
  batch.records[2]!.num_serie_factura = batch.records[0]!.num_serie_factura!;
  expect(await receive(node, batch)).toEqual({ refusal: "fiscal.return_record_clash" });
  expect(markers()).toEqual([{ record_id: prefix, received_at: receivedAt.toISOString() }]);
  expect(receiver.db.all(sql`select secuencia from verifactu_records order by secuencia`)).toEqual([
    { secuencia: 1 },
    { secuencia: 2 },
  ]);
});

it("marks originals in an incomplete payment batch and rolls back with the caller", async () => {
  const node = await fixture();
  const id = await append(node, 1);
  const batch = await inventory(node);
  batch.voids.push({ id: "unreceived-void", sale_id: "unreceived-sale" });
  expect(await receive(node, batch)).toBe(false);
  expect(markers()).toEqual([{ record_id: id, received_at: receivedAt.toISOString() }]);
  const second = await append(node, 2);
  const later = await inventory(node);
  const aborted = new Error("abort caller");
  await expect(
    withTransaction(receiver.db, async (tx) => {
      await VERIFACTU_HANDOVER.returnRecords!.receive(
        tx,
        node.nodeId,
        later as unknown as CanonicalValue,
        receivedAt,
        { own: {} },
      );
      throw aborted;
    }),
  ).rejects.toBe(aborted);
  expect(markers()).toEqual([{ record_id: id, received_at: receivedAt.toISOString() }]);
  expect(
    receiver.db.get(sql`select id from verifactu_records where id = ${second}`),
  ).toBeUndefined();
});
