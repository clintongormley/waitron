import { setImmediate as nextTurn } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { tableExists, type Database } from "@waitron/db";

// Each source owns one residue so its trigger can remove a row without scanning the index.
const allSources = [
  {
    table: "sales",
    slot: sql`0`,
    fields: sql`'sale',id,counterparty_legal_name,replace(counterparty_tax_id,' ',''),null,null,
      case when counterparty_identifier_type is null then counterparty_tax_id end`,
    include: sql`counterparty_tax_id is not null`,
    columns: sql`id,counterparty_legal_name,counterparty_tax_id,counterparty_identifier_type`,
  },
  {
    table: "invoice_deliveries",
    slot: sql`1`,
    fields: sql`'delivery',id,null,null,recipient,null,null`,
    include: sql`medium='email'`,
    columns: sql`id,medium,recipient`,
  },
  {
    table: "collection_schedule",
    slot: sql`2`,
    fields: sql`'collection',order_id,name,null,email,null,null`,
    include: sql`1`,
    columns: sql`order_id,name,email`,
  },
  {
    table: "bill_payments",
    slot: sql`3`,
    fields: sql`'payment',id,null,null,receipt_email,null,null`,
    include: sql`source='customer' and receipt_email is not null`,
    columns: sql`id,source,receipt_email`,
  },
  {
    table: "bookings",
    slot: sql`4`,
    fields: sql`'booking',id,contact_name,null,null,replace(replace(replace(replace(replace(contact_phone,' ',''),'.',''),'-',''),'(',''),')',''),null`,
    include: sql`1`,
    columns: sql`id,contact_name,contact_phone`,
  },
];

export async function buildCustomerSearch(db: Database) {
  const sources = await db.withWriteLock(async () => {
    const installed = (await tableExists(db, "bookings"))
      ? allSources
      : allSources.filter(({ table }) => table !== "bookings");
    // Outside this lock a concurrent write can send the setting to the reader.
    db.run(sql`pragma temp_store=memory`);
    db.run(sql`create virtual table temp.customer_search using fts5(
      kind unindexed, source_id unindexed, name, document, email, phone, tax,
      tokenize='trigram remove_diacritics 1')`);
    db.run(sql`insert into customer_search(customer_search,rank) values('secure-delete',1)`);
    for (const { table, slot, fields, include, columns } of installed) {
      const name = sql.identifier(table);
      const add = sql`insert into customer_search(rowid,kind,source_id,name,document,email,phone,tax)
        select rowid*8+${slot},${fields} from ${name} where rowid=new.rowid and ${include};`;
      const remove = sql`delete from customer_search where rowid=old.rowid*8+${slot};`;
      const trigger = (event: string) =>
        sql`create temp trigger ${sql.identifier("customer_search_" + table + "_" + event)} after`;
      db.run(sql`${trigger("insert")} insert on main.${name} begin ${add} end`);
      db.run(
        sql`${trigger("update")} update of ${columns} on main.${name} begin ${remove} ${add} end`,
      );
      db.run(sql`${trigger("delete")} delete on main.${name} begin ${remove} end`);
    }
    return installed;
  });
  try {
    await copyRecords(db, sources);
  } catch (error) {
    // A failed index must no longer participate in sales.
    await db.withWriteLock(async () => {
      for (const { table } of sources) {
        for (const event of ["insert", "update", "delete"]) {
          const trigger = sql.identifier("customer_search_" + table + "_" + event);
          db.run(sql`drop trigger if exists temp.${trigger}`);
        }
      }
      db.run(sql`drop table if exists temp.customer_search`);
    });
    throw error;
  }
}

async function copyRecords(db: Database, sources: typeof allSources) {
  for (const { table, slot, fields, include } of sources) {
    const name = sql.identifier(table);
    let cursor = 0;
    for (;;) {
      await nextTurn();
      const last = await db.withWriteLock(async () => {
        const row = db.get<{ last: number | null }>(sql`select max(rowid) as last from
          (select rowid from ${name} where rowid > ${cursor} order by rowid limit 128)`);
        if (!row?.last) return;
        db.run(sql`insert or replace into customer_search(rowid,kind,source_id,name,document,email,phone,tax)
          select rowid*8+${slot},${fields} from ${name}
          where rowid > ${cursor} and rowid <= ${row.last} and ${include}`);
        return row.last;
      });
      if (last === undefined) break;
      cursor = last;
    }
  }
}
