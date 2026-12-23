import { parked } from "./testing/order-venue.js";
import { buildCustomerSearch } from "./customer-search-index.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { openVenueDatabase, sales, type Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { provisionInvoiceCustomerVenue } from "./testing/invoice-customer-fixture.js";

const first = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
});

function matches(db: Database, text: string) {
  return db
    .all<{ source_id: string }>(
      sql`select source_id from customer_search where customer_search match ${text} order by source_id`,
    )
    .map((row) => row.source_id);
}

it("rebuilds the writer's private index from an archive and rolls back a new invoice with its text", async () => {
  const { db } = first;
  const {
    sales: { j1, j2, j3, p1 },
  } = await provisionInvoiceCustomerVenue(db);
  const expected = [j1, j2, j3, p1].sort();
  await buildCustomerSearch(db);
  expect(db.all(sql`select name from sqlite_temp_schema where name='customer_search'`)).toEqual([
    { name: "customer_search" },
  ]);
  expect(db.get(sql`pragma temp_store`)).toEqual({ temp_store: 2 });
  expect(matches(db, "name:Puig")).toEqual(expected);
  expect
    .soft(db.get(sql`select v from customer_search_config where k='secure-delete'`))
    .toEqual({ v: 1 });
  // Check registration without changing issued sales or deleting a payment.
  const triggers = db.all<{ name: string }>(
    sql`select name from sqlite_temp_schema where type='trigger'`,
  );
  for (const event of ["sales_update", "sales_delete", "bill_payments_delete"]) {
    expect.soft(triggers).toContainEqual({ name: "customer_search_" + event });
  }
  const [original] = await db.select().from(sales).where(eq(sales.id, j1));
  await expect(
    db.withWriteLock(async () => {
      await db.insert(sales).values({
        ...original!,
        id: "rolled",
        workingOrderId: null,
        invoiceNumber: 900003,
        counterpartyLegalName: "Álex Reed",
        counterpartyTaxId: "AB 1234",
      });
      expect(matches(db, "alex")).toEqual(["rolled"]);
      expect(matches(db, "ab12")).toEqual(["rolled"]);
      throw new Error("cancel sale");
    }),
  ).rejects.toThrow("cancel sale");
  expect(matches(db, "alex")).toEqual([]);
  const dir = await mkdtemp(join(tmpdir(), "customer-search-"));
  try {
    await db.archiveTo(join(dir, "venue.db"));
    const copy = await openVenueDatabase(dir);
    try {
      expect(
        copy.venue.all(sql`select name from sqlite_schema where name like 'customer_search%'`),
      ).toEqual([]);
      let entered!: () => void;
      const writing = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const writer = copy.venue.withWriteLock(async () => {
        entered();
        await new Promise<void>((resolve) => setImmediate(resolve));
      });
      await writing;
      await Promise.all([writer, buildCustomerSearch(copy.venue)]);
      expect(copy.venue.get(sql`pragma temp_store`)).toEqual({ temp_store: 2 });
      expect(matches(copy.venue, "name:Puig")).toEqual(expected);
    } finally {
      await copy.close();
    }
  } finally {
    await rm(dir, { recursive: true });
  }
});

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
});
it("tracks new and corrected collection details, payer address release and delivery recipients", async () => {
  const db = suite.db;
  const {
    venue,
    sales: { j1 },
  } = await provisionInvoiceCustomerVenue(db);
  const order = await parked(venue, "Small beer");
  await buildCustomerSearch(db);
  expect(matches(db, 'email:"office@puig"')).toHaveLength(1);
  const at = "2026-12-22T12:00:00Z";
  await db.withWriteLock(async () => {
    db.run(sql`insert into collection_schedule(order_id,wanted_at,prepare_at,name,email,language)
 values(${order},${at},${at},'Robin','robin@example.test','en')`);
    db.run(sql`insert into bill_payments(id,working_order_id,submission_id,fingerprint,kind,method,applied,state,source,created_at,received_at,receipt_email)
 values ('payer',${order},'sub','order','contribution','card',1000,'received','customer',${at},${at},'payer@example.test')`);
    db.run(sql`insert into invoice_deliveries(id,sale_id,request_key,medium,designation,status,generation,recipient,created_at,person_id)
 values ('mail',${j1},'resend','email','original','queued',3,'later@example.test',${at},${venue.operatorId})`);
  });
  expect(matches(db, "Robin")).toEqual([order]);
  expect(matches(db, "payer")).toEqual(["payer"]);
  expect(matches(db, "later")).toEqual(["mail"]);
  await db.withWriteLock(async () => {
    db.run(sql`update invoice_deliveries set recipient='revised@example.test' where id='mail'`);
  });
  expect.soft(matches(db, "later")).toEqual([]);
  expect.soft(matches(db, "revised")).toEqual(["mail"]);
  await db.withWriteLock(async () => {
    db.run(sql`delete from invoice_deliveries where id='mail'`);
  });
  expect(matches(db, "later OR revised")).toEqual([]);
  await db.withWriteLock(async () => {
    db.run(
      sql`update collection_schedule set name='Chris',email='other@example.test' where order_id=${order}`,
    );
    db.run(sql`update bill_payments set receipt_email=null where id='payer'`);
  });
  expect(matches(db, "Robin OR payer")).toEqual([]);
  expect(matches(db, "Chris")).toEqual([order]);
  db.run(sql`delete from collection_schedule where order_id=${order}`);
  expect(matches(db, "Chris")).toEqual([]);
});

const failed = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
});

it("still commits an invoice when the search table disappears before the first batch", async () => {
  const db = failed.db;
  const {
    sales: { j1 },
  } = await provisionInvoiceCustomerVenue(db);
  const [original] = await db.select().from(sales).where(eq(sales.id, j1));
  const rebuilding = buildCustomerSearch(db);
  await db.withWriteLock(async () => {
    db.run(sql`drop table temp.customer_search`);
  });
  await expect(rebuilding).rejects.toMatchObject({
    cause: { message: expect.stringContaining("no such table: customer_search") },
  });
  await db.withWriteLock(async () => {
    await db.insert(sales).values({
      ...original!,
      id: "after-failure",
      workingOrderId: null,
      invoiceNumber: 900004,
    });
  });
  expect(
    await db.select({ id: sales.id }).from(sales).where(eq(sales.id, "after-failure")),
  ).toEqual([{ id: "after-failure" }]);
});
