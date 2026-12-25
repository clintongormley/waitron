import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { readInvoiceCustomerSales } from "./invoice-customer-data.js";
import {
  provisionInvoiceCustomerVenue,
  type InvoiceCustomerVenue,
} from "./testing/invoice-customer-fixture.js";

let fixture: InvoiceCustomerVenue;
const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    fixture = await provisionInvoiceCustomerVenue(db);
  },
});

function read(ids: string[]) {
  return suite.db.withWriteLock(() => readInvoiceCustomerSales(suite.db, ids));
}

async function issuedAt(saleId: string): Promise<string> {
  const [row] = await suite.db
    .select({ issuedAt: sales.issuedAt })
    .from(sales)
    .where(eq(sales.id, saleId));
  return row!.issuedAt;
}

describe("readInvoiceCustomerSales", () => {
  it("reads Jordi's three invoices, oldest first, every field as stored", async () => {
    const { j1, j2, j3 } = fixture.sales;
    expect(await read([j3, j1, j2])).toEqual([
      {
        saleId: j1,
        invoice: "FF/1",
        code: "FF",
        number: 1,
        issuedAt: await issuedAt(j1),
        name: "Jordi Puig",
        taxId: "12345678Z",
        countryCode: "ES",
        address: "12 Harbour Road, 46023 Valencia",
        total: "48.35",
      },
      {
        saleId: j2,
        invoice: "FF/3",
        code: "FF",
        number: 3,
        issuedAt: await issuedAt(j2),
        name: "Jordi Puig Electrician",
        taxId: "12345678Z",
        countryCode: "ES",
        address: "3 Port Avenue, 46024 Valencia",
        total: "112.40",
      },
      {
        saleId: j3,
        invoice: "FF/6",
        code: "FF",
        number: 6,
        issuedAt: await issuedAt(j3),
        name: "Jordi Puig Electrician",
        taxId: "12345678Z",
        countryCode: "ES",
        address: "3 Port Avenue, 46024 Valencia",
        total: "23.95",
      },
    ]);
  });

  it("gives a sale without a customer empty customer fields", async () => {
    const [found] = await read([fixture.sales.s1]);
    expect(found).toMatchObject({ name: "", taxId: "", countryCode: "", address: "" });
  });

  it("reads the ids by key in chunks, at most 500 a statement by default", async () => {
    const { j1, j2, j3 } = fixture.sales;
    const statements = async (ids: string[], chunk?: number) =>
      suite.db.withWriteLock(async () => {
        const recorded = recordingEveryStatement(suite.db);
        await readInvoiceCustomerSales(recorded.recording, ids, chunk);
        return recorded.statements.map((statement) => placeholders(statement.sql));
      });
    expect(await statements([j1, j2, j3], 2)).toEqual([2, 1]);
    expect(await statements(Array.from({ length: 501 }, () => j1))).toEqual([500, 1]);
  });
});

function placeholders(statement: string): number {
  return (statement.match(/\?/g) ?? []).length;
}

interface CompiledStatement {
  sql: string;
  params: unknown[];
}

interface DrizzleSession {
  prepareQuery(query: CompiledStatement, ...rest: unknown[]): { all(): unknown };
}

/** `tx` with the SQL of every statement drizzle compiles on it recorded. */
function recordingEveryStatement(tx: Transaction) {
  const statements: { sql: string }[] = [];
  const recording = new Proxy(tx, {
    get: (target, key, receiver) => {
      const value: unknown = Reflect.get(target, key, receiver);
      if (key !== "session") return value;
      const session = value as DrizzleSession;
      return new Proxy(session, {
        get: (inner, innerKey, innerReceiver) =>
          innerKey === "prepareQuery"
            ? (query: CompiledStatement, ...rest: unknown[]) => {
                statements.push({ sql: query.sql });
                return inner.prepareQuery(query, ...rest);
              }
            : Reflect.get(inner, innerKey, innerReceiver),
      });
    },
  });
  return { recording, statements };
}
