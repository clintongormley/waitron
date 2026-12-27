import { randomUUID } from "node:crypto";
import { beforeEach, expect, it } from "vitest";
import { putCredential } from "@waitron/credentials";
import { invoiceSeries, nodes, stampDeployment, tenders, withTransaction } from "@waitron/db";
import { seedCompletedCashRefund, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { verifactuIdentities } from "@waitron/fiscal-verifactu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { sql } from "drizzle-orm";
import { checkLive } from "./go-live-check.js";
import { freshFiscalIds, insertFiscalRecord, insertFiscalSale } from "./testing/fiscal-fixtures.js";
import { ring } from "./testing/full-practice.js";
import { goLive } from "./testing/go-live.js";
import { practiceVenue } from "./testing/practice-export.js";

const migrations = migrationOptionsFor(manifestSets(), null);
const practice = useVenueDb({ migrations });
const live = useVenueDb({ migrations });
let person: string;
let nodeId: string;

beforeEach(async () => {
  person = (await practiceVenue(practice)).administrator;
  await goLive(practice, live, person, { today: "2026-12-26" });
  nodeId = (await live.db.select().from(nodes))[0]!.id;
  await stampDeployment(live.db, "production");
  const value = { pfxBase64: "AAA=", passphrase: "typed", certKind: "sello" };
  const login = { purpose: "fiscal.aeat", value, personId: null } as const;
  await withTransaction(live.db, (tx) => putCredential(tx, ring, login));
});
const checked = () => checkLive({ venue: live.db }, { nodeId }, ring);

async function sale() {
  const [series] = await live.db.select().from(invoiceSeries);
  const [sif] = await live.db.select().from(verifactuIdentities);
  const ids = freshFiscalIds({ nodeId, seriesId: series!.id, sifId: sif!.id });
  await insertFiscalSale(live.db, ids);
  return ids;
}
async function refund() {
  const { saleId } = await sale();
  const cash = { saleId, method: "cash", amount: 1000, settledAt: "2026-12-20" } as const;
  const [tender] = await live.db.insert(tenders).values(cash).returning();
  const tenderId = tender!.id;
  await seedCompletedCashRefund(live.db, { saleId, tenderId, nodeId, personId: person });
}
async function payment() {
  const card = { source: "dashboard", provider: "sumup", paymentRef: "1" } as const;
  const workingOrderId = (await seedWorkingOrder(live.db)).id;
  await live.db.insert(payments).values({ ...card, workingOrderId, amount: 1, state: "captured" });
}

it("a good live restaurant passes", async () => {
  await expect(checked()).resolves.toBeUndefined();
});

/** Read last, so only the count of boxes refuses it. */
const LAST = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const second = () => live.db.insert(nodes).values({ id: LAST, name: "Second" });
const record = async () => insertFiscalRecord(live.db, await sale());
const PREPRODUCTION = "update deployment set environment = 'preproduction'";
const UNOPENABLE = "update venue_credentials set ciphertext = zeroblob(32)";

it.each<[string, string, string | (() => PromiseLike<unknown>)]>([
  ["stamped preproduction", "environment", PREPRODUCTION],
  ["with a second box", "box", second],
  ["with another box id", "box", async () => (nodeId = randomUUID())],
  ["with a sale", "sales", sale],
  ["with a payment", "payments", payment],
  ["with a refund", "refunds", refund],
  ["with an invoice record", "verifactu_records", record],
  ["without a series", "series", "delete from invoice_series where purpose = 'full_corrective'"],
  ["without its certificate", "certificate", "delete from venue_credentials"],
  ["whose certificate does not open", "certificate", UNOPENABLE],
])("a live restaurant %s is refused", async (_name, check, change) => {
  await (typeof change === "string" ? live.db.execute(sql.raw(change)) : change());
  const refusal = { code: "go_live.check_failed", params: { check } };
  await expect(checked()).rejects.toMatchObject(refusal);
});
