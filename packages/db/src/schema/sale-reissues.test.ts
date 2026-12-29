import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { refusalOn, triggerRaised } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { UNIQUE_VIOLATION } from "../sql-state.js";
import { captureError } from "../testing/errors.js";
import {
  correctionReasonFor,
  seedDevice,
  seedNode,
  seedPerson,
  seedVenue,
} from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { RETURNED_ISSUE_REFUSAL, RETURNED_REISSUE_REFUSAL } from "../trigger-refusals.js";
import { sales } from "./sales.js";
import { invoiceSeries } from "./series.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

const AT = "2026-07-20T19:20:30+00:00";
const PAIR_REFUSAL = "a reissue names an original, its credit and a full invoice";
const CUSTOMER = {
  counterpartyTaxId: "B99999999",
  counterpartyLegalName: "Acme Corp SL",
  counterpartyCountryCode: "ES",
};

let nodeId = "";
let deviceId = "";
let seriesId = "";
let invoiceNumber = 0;

beforeEach(async () => {
  invoiceNumber = 0;
  await seedVenue(suite.db, { name: "Fixture Venue A", invoiceLocales: ["es", "ca"] });
  nodeId = await seedNode(suite.db);
  ({ deviceId } = await seedDevice(suite.db));
  const [series] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "FA", purpose: "standard" })
    .returning({ id: invoiceSeries.id });
  seriesId = series!.id;
});

async function insertSale(overrides: Record<string, unknown> = {}): Promise<string> {
  invoiceNumber += 1;
  const [row] = await suite.db
    .insert(sales)
    .values({
      source: "device",
      deviceId,
      nodeId,
      seriesId,
      invoiceNumber,
      issuedAt: AT,
      issuedOffsetMinutes: 120,
      total: 600,
      vatBreakdown: [],
      locale: "es",
      invoiceLocales: ["es", "ca"],
      fiscalBackend: "verifactu",
      fiscalState: "recorded",
      correctionReason: correctionReasonFor(overrides),
      ...overrides,
    })
    .returning({ id: sales.id });
  return row!.id;
}

/** A receipt, its credit and a full invoice for a customer: the three a reissue row names. */
async function wellFormedTriple(): Promise<{ receipt: string; credit: string; invoice: string }> {
  const receipt = await insertSale();
  const credit = await insertSale({ total: -600, creditsSaleId: receipt });
  const invoice = await insertSale(CUSTOMER);
  return { receipt, credit, invoice };
}

function insertReissue(row: { receipt: string; credit: string; invoice: string }) {
  // `id` is named because it is a `$defaultFn` generator, which a raw insert never reaches.
  return suite.db.all<{ id: string }>(
    sql`insert into sale_reissues (id, original_sale_id, credit_sale_id, invoice_sale_id, created_at)
          values (${randomUUID()}, ${row.receipt}, ${row.credit}, ${row.invoice}, ${AT})
          returning id`,
  );
}

async function takeOver(source: string, destination: string) {
  const person = await seedPerson(suite.db, { displayName: source });
  suite.db.run(sql`insert into handover_activations values
    (${randomUUID()}, 'emergency', ${source}, ${destination}, '{}', ${person}, ${AT})`);
}

it.each([
  ["credit", "credits_sale_id"],
  ["replacement", "corrects_sale_id"],
  ["repeat", "repeats_sale_id"],
])("accepts another box's %s only while that box is taken over", async (kind, column) => {
  const old = await seedNode(suite.db);
  const unrelated = await seedNode(suite.db);
  const receipt = await insertSale();
  const action =
    kind === "credit"
      ? { creditsSaleId: receipt, total: -600 }
      : kind === "replacement"
        ? { correctsSaleId: receipt, replacesOriginal: true }
        : {
            correctsSaleId: receipt,
            total: 0,
            repeatsSaleId: await insertSale({ correctsSaleId: receipt, total: -100 }),
          };
  const issue = (issuer: string) => insertSale({ ...action, nodeId: issuer });
  const refused = async (issuer: string) => {
    const error = await captureError(() => issue(issuer));
    expect(triggerRaised(error, RETURNED_ISSUE_REFUSAL)).toBe(true);
  };
  await takeOver(old, nodeId);
  await issue(old);
  await refused(nodeId);
  await refused(unrelated);
  await takeOver(nodeId, old);
  await issue(nodeId);
  const duplicate = await captureError(() => issue(nodeId));
  expect(
    refusalOn(duplicate, UNIQUE_VIOLATION, { table: "sales", columns: [column, "node_id"] }),
  ).toBe(true);
});

it("refuses a second credit by a box back in charge", async () => {
  const old = await seedNode(suite.db);
  await takeOver(old, nodeId);
  await takeOver(nodeId, old);
  const another = await insertSale();
  const returned = { creditsSaleId: another, total: -600 };
  await insertSale(returned);
  const back = await captureError(() => insertSale({ ...returned, nodeId: old }));
  expect(triggerRaised(back, RETURNED_ISSUE_REFUSAL)).toBe(true);
});

describe("sale_reissues — schema shape", () => {
  it("carries the append-only guards and the pair check, and nothing else", () => {
    const triggers = suite.db.all<{ name: string }>(
      sql`select name from sqlite_master
            where type = 'trigger' and tbl_name = 'sale_reissues' order by name`,
    );
    expect(triggers.map((t) => t.name)).toEqual([
      "sale_reissues_append_only_delete",
      "sale_reissues_append_only_update",
      "sale_reissues_check_pair",
    ]);
  });

  it("indexes the original and keeps each credit and invoice unique", () => {
    const indexes = suite.db.all<{ name: string; column: string; isUnique: number }>(
      sql`select il.name as name, ii.name as "column", il."unique" as isUnique
            from pragma_index_list('sale_reissues') il, pragma_index_info(il.name) ii
            where il.origin = 'c' order by il.name`,
    );
    expect(indexes).toEqual([
      { name: "sale_reissues_credit_key", column: "credit_sale_id", isUnique: 1 },
      { name: "sale_reissues_invoice_key", column: "invoice_sale_id", isUnique: 1 },
      { name: "sale_reissues_original_key", column: "original_sale_id", isUnique: 0 },
    ]);
  });

  it("points all three ids at sales, restricting a delete", () => {
    const keys = suite.db.all<{ from: string; table: string; on_delete: string }>(
      sql`select "from", "table", on_delete from pragma_foreign_key_list('sale_reissues')
            order by "from"`,
    );
    expect(keys).toEqual([
      { from: "credit_sale_id", table: "sales", on_delete: "RESTRICT" },
      { from: "invoice_sale_id", table: "sales", on_delete: "RESTRICT" },
      { from: "original_sale_id", table: "sales", on_delete: "RESTRICT" },
    ]);
  });
});

describe("sale_reissues — the pair check", () => {
  it("accepts a receipt, its credit and a full invoice for a customer", async () => {
    const triple = await wellFormedTriple();
    const [row] = insertReissue(triple);
    const [stored] = suite.db.all<{
      original_sale_id: string;
      credit_sale_id: string;
      invoice_sale_id: string;
    }>(
      sql`select original_sale_id, credit_sale_id, invoice_sale_id from sale_reissues
            where id = ${row!.id}`,
    );
    expect(stored).toEqual({
      original_sale_id: triple.receipt,
      credit_sale_id: triple.credit,
      invoice_sale_id: triple.invoice,
    });
  });

  it("refuses a credit of another receipt", async () => {
    const triple = await wellFormedTriple();
    const otherReceipt = await insertSale();
    const otherCredit = await insertSale({ total: -600, creditsSaleId: otherReceipt });
    const error = await captureError(() => insertReissue({ ...triple, credit: otherCredit }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a full invoice that names no customer", async () => {
    const triple = await wellFormedTriple();
    const noCustomer = await insertSale();
    const error = await captureError(() => insertReissue({ ...triple, invoice: noCustomer }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a full invoice that corrects a sale", async () => {
    const triple = await wellFormedTriple();
    const corrective = await insertSale({
      ...CUSTOMER,
      total: -100,
      correctsSaleId: triple.invoice,
    });
    const error = await captureError(() => insertReissue({ ...triple, invoice: corrective }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a receipt that names a customer", async () => {
    const receipt = await insertSale(CUSTOMER);
    const credit = await insertSale({ total: -600, creditsSaleId: receipt });
    const invoice = await insertSale(CUSTOMER);
    const error = await captureError(() => insertReissue({ receipt, credit, invoice }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a receipt that corrects a sale", async () => {
    const original = await insertSale();
    const replacement = await insertSale({ correctsSaleId: original, replacesOriginal: true });
    const credit = await insertSale({ total: -600, creditsSaleId: replacement });
    const invoice = await insertSale(CUSTOMER);
    const error = await captureError(() =>
      insertReissue({ receipt: replacement, credit, invoice }),
    );
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses another reissue's credit as the receipt", async () => {
    const first = await wellFormedTriple();
    insertReissue(first);
    const creditOfCredit = await insertSale({ total: -600, creditsSaleId: first.credit });
    const invoice = await insertSale(CUSTOMER);
    const error = await captureError(() =>
      insertReissue({ receipt: first.credit, credit: creditOfCredit, invoice }),
    );
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a credit that credits itself as both the receipt and its credit", async () => {
    const selfCredit = randomUUID();
    await insertSale({ id: selfCredit, total: -600, creditsSaleId: selfCredit });
    const invoice = await insertSale(CUSTOMER);
    const error = await captureError(() =>
      insertReissue({ receipt: selfCredit, credit: selfCredit, invoice }),
    );
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a second row for one receipt", async () => {
    const triple = await wellFormedTriple();
    insertReissue(triple);
    const secondInvoice = await insertSale(CUSTOMER);
    const error = await captureError(() => insertReissue({ ...triple, invoice: secondInvoice }));
    expect(
      refusalOn(error, UNIQUE_VIOLATION, {
        table: "sale_reissues",
        columns: ["credit_sale_id"],
      }),
    ).toBe(true);
  });

  it("refuses a second row naming one full invoice", async () => {
    const triple = await wellFormedTriple();
    insertReissue(triple);
    const otherReceipt = await insertSale();
    const otherCredit = await insertSale({ total: -600, creditsSaleId: otherReceipt });
    const error = await captureError(() =>
      insertReissue({ receipt: otherReceipt, credit: otherCredit, invoice: triple.invoice }),
    );
    expect(
      refusalOn(error, UNIQUE_VIOLATION, {
        table: "sale_reissues",
        columns: ["invoice_sale_id"],
      }),
    ).toBe(true);
  });
});

describe("sale_reissues — the pair check on a full invoice moved to another customer", () => {
  const OTHER_CUSTOMER = {
    counterpartyTaxId: "B88888888",
    counterpartyLegalName: "Beta Foods SL",
    counterpartyCountryCode: "ES",
  };

  /** A full invoice to one customer, its R4 credit to zero naming that customer, and a full invoice to another. */
  async function movedTriple(): Promise<{ receipt: string; credit: string; invoice: string }> {
    const receipt = await insertSale(CUSTOMER);
    const credit = await insertSale({
      ...CUSTOMER,
      total: -600,
      correctsSaleId: receipt,
      correctionReason: "other",
    });
    const invoice = await insertSale(OTHER_CUSTOMER);
    return { receipt, credit, invoice };
  }

  it("accepts a full invoice, its R4 credit naming its customer and a full invoice to another", async () => {
    const triple = await movedTriple();
    const [row] = insertReissue(triple);
    expect(row!.id).toEqual(expect.any(String));
  });

  it("admits a second customer change only from one taken-over issuer, once", async () => {
    const first = await movedTriple();
    insertReissue(first);
    const old = await seedNode(suite.db);
    const change = async (issuer: string) => ({
      receipt: first.receipt,
      credit: await insertSale({
        ...CUSTOMER,
        nodeId: issuer,
        total: -600,
        correctsSaleId: first.receipt,
        correctionReason: "other",
      }),
      invoice: await insertSale({ ...OTHER_CUSTOMER, nodeId: issuer }),
    });
    const second = await change(old);
    const refused = async (row: typeof second) => {
      const error = await captureError(() => insertReissue(row));
      expect(triggerRaised(error, RETURNED_REISSUE_REFUSAL)).toBe(true);
    };
    await refused(second);
    await takeOver(old, nodeId);
    await refused({ ...second, invoice: await insertSale(OTHER_CUSTOMER) });
    expect(insertReissue(second)).toHaveLength(1);
    await refused(await change(old));
  });

  it("refuses two moves from one taken-over box in a single insert", async () => {
    const current = await seedNode(suite.db);
    await takeOver(nodeId, current);
    const { receipt, credit, invoice } = await movedTriple();
    const otherCredit = await insertSale({
      ...CUSTOMER,
      total: -600,
      correctsSaleId: receipt,
      correctionReason: "other",
    });
    const otherInvoice = await insertSale(OTHER_CUSTOMER);
    const error = await captureError(() =>
      suite.db.run(sql`insert into sale_reissues
      (id, original_sale_id, credit_sale_id, invoice_sale_id, created_at) values
      (${randomUUID()}, ${receipt}, ${credit}, ${invoice}, ${AT}),
      (${randomUUID()}, ${receipt}, ${otherCredit}, ${otherInvoice}, ${AT})`),
    );
    expect(triggerRaised(error, RETURNED_REISSUE_REFUSAL)).toBe(true);
    expect(suite.db.all(sql`select id from sale_reissues`)).toEqual([]);
  });

  it("accepts a credit of the original's replacement", async () => {
    const receipt = await insertSale(CUSTOMER);
    const replacement = await insertSale({
      ...CUSTOMER,
      correctsSaleId: receipt,
      replacesOriginal: true,
    });
    const credit = await insertSale({
      ...CUSTOMER,
      total: -600,
      correctsSaleId: replacement,
      correctionReason: "other",
    });
    const invoice = await insertSale(OTHER_CUSTOMER);
    const [row] = insertReissue({ receipt, credit, invoice });
    expect(row!.id).toEqual(expect.any(String));
  });

  it("refuses a credit that is an R1", async () => {
    const triple = await movedTriple();
    const r1 = await insertSale({
      ...CUSTOMER,
      total: -600,
      correctsSaleId: triple.receipt,
      correctionReason: "article_80",
    });
    const error = await captureError(() => insertReissue({ ...triple, credit: r1 }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a credit naming another customer", async () => {
    const triple = await movedTriple();
    const otherCustomers = await insertSale({
      ...OTHER_CUSTOMER,
      total: -600,
      correctsSaleId: triple.receipt,
      correctionReason: "other",
    });
    const error = await captureError(() => insertReissue({ ...triple, credit: otherCustomers }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a credit naming nobody", async () => {
    const triple = await movedTriple();
    const nobody = await insertSale({
      total: -600,
      correctsSaleId: triple.receipt,
      correctionReason: "other",
    });
    const error = await captureError(() => insertReissue({ ...triple, credit: nobody }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a credit of another full invoice", async () => {
    const triple = await movedTriple();
    const other = await movedTriple();
    const error = await captureError(() => insertReissue({ ...triple, credit: other.credit }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a replacement invoice of the original as the credit", async () => {
    const triple = await movedTriple();
    const replacement = await insertSale({
      ...CUSTOMER,
      correctsSaleId: triple.receipt,
      replacesOriginal: true,
    });
    const error = await captureError(() => insertReissue({ ...triple, credit: replacement }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a replacement of the original as the credit even when its total is negative", async () => {
    const triple = await movedTriple();
    const replacement = await insertSale({
      ...CUSTOMER,
      total: -600,
      correctsSaleId: triple.receipt,
      replacesOriginal: true,
    });
    const error = await captureError(() => insertReissue({ ...triple, credit: replacement }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses an R4 that adds to the original as the credit", async () => {
    const triple = await movedTriple();
    const positive = await insertSale({
      ...CUSTOMER,
      total: 100,
      correctsSaleId: triple.receipt,
      correctionReason: "other",
    });
    const error = await captureError(() => insertReissue({ ...triple, credit: positive }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses an R4 that changes nothing as the credit", async () => {
    const triple = await movedTriple();
    const zero = await insertSale({
      ...CUSTOMER,
      total: 0,
      correctsSaleId: triple.receipt,
      correctionReason: "other",
    });
    const error = await captureError(() => insertReissue({ ...triple, credit: zero }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses an R4 restatement as the credit", async () => {
    const receipt = await insertSale(CUSTOMER);
    const restatement = await insertSale({
      ...CUSTOMER,
      total: -100,
      correctsSaleId: receipt,
      correctionReason: "other",
      restatesSaleId: receipt,
      restatedTotal: 500,
      restatedVatBreakdown: [],
    });
    const invoice = await insertSale(OTHER_CUSTOMER);
    const error = await captureError(() =>
      insertReissue({ receipt, credit: restatement, invoice }),
    );
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses moving a moved invoice's new invoice again", async () => {
    const first = await movedTriple();
    insertReissue(first);
    const credit = await insertSale({
      ...OTHER_CUSTOMER,
      total: -600,
      correctsSaleId: first.invoice,
      correctionReason: "other",
    });
    const invoice = await insertSale(CUSTOMER);
    const error = await captureError(() =>
      insertReissue({ receipt: first.invoice, credit, invoice }),
    );
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses moving a receipt's full invoice to another customer", async () => {
    const first = await wellFormedTriple();
    insertReissue(first);
    const credit = await insertSale({
      ...CUSTOMER,
      total: -600,
      correctsSaleId: first.invoice,
      correctionReason: "other",
    });
    const invoice = await insertSale(OTHER_CUSTOMER);
    const error = await captureError(() =>
      insertReissue({ receipt: first.invoice, credit, invoice }),
    );
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a new invoice for a different amount than the credit", async () => {
    const triple = await movedTriple();
    const larger = await insertSale({ ...OTHER_CUSTOMER, total: 900 });
    const error = await captureError(() => insertReissue({ ...triple, invoice: larger }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a moved invoice as another move's new invoice", async () => {
    const first = await movedTriple();
    insertReissue(first);
    const second = await movedTriple();
    const error = await captureError(() => insertReissue({ ...second, invoice: first.receipt }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a moved invoice as a receipt's full invoice", async () => {
    const first = await movedTriple();
    insertReissue(first);
    const receipt = await insertSale();
    const credit = await insertSale({ total: -600, creditsSaleId: receipt });
    const error = await captureError(() =>
      insertReissue({ receipt, credit, invoice: first.receipt }),
    );
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a link whose new invoice is its own original", async () => {
    const triple = await movedTriple();
    const error = await captureError(() => insertReissue({ ...triple, invoice: triple.receipt }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses a new invoice naming nobody", async () => {
    const triple = await movedTriple();
    const nobody = await insertSale();
    const error = await captureError(() => insertReissue({ ...triple, invoice: nobody }));
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  it("refuses an original that is itself a corrective", async () => {
    const triple = await movedTriple();
    const replacement = await insertSale({
      ...CUSTOMER,
      correctsSaleId: triple.receipt,
      replacesOriginal: true,
    });
    const credit = await insertSale({
      ...CUSTOMER,
      total: -600,
      correctsSaleId: replacement,
      correctionReason: "other",
    });
    const error = await captureError(() =>
      insertReissue({ receipt: replacement, credit, invoice: triple.invoice }),
    );
    expect(triggerRaised(error, PAIR_REFUSAL)).toBe(true);
  });

  const BETA = OTHER_CUSTOMER;
  const GAMMA = {
    counterpartyTaxId: "B77777777",
    counterpartyLegalName: "Gamma Hotels SL",
    counterpartyCountryCode: "ES",
  };
  type Customer = typeof BETA;

  /** The link of a move that cancels `from`, naming `leaving`, and invoices `to`; not yet stored. */
  async function move(
    root: string,
    from: string,
    leaving: Customer,
    to: Customer,
    issuer = nodeId,
  ): Promise<{ receipt: string; credit: string; invoice: string }> {
    const credit = await insertSale({
      ...leaving,
      nodeId: issuer,
      total: -600,
      correctsSaleId: from,
      correctionReason: "other",
    });
    return { receipt: root, credit, invoice: await insertSale({ ...to, nodeId: issuer }) };
  }

  /** Corrects in place the customer that `invoice`, or its version `restates`, names. */
  function rename(invoice: string, to: Customer, issuer = nodeId, restates = invoice) {
    return insertSale({
      ...to,
      nodeId: issuer,
      total: 0,
      correctsSaleId: invoice,
      correctionReason: "other",
      restatesSaleId: restates,
      restatedTotal: 600,
      restatedVatBreakdown: [],
    });
  }

  async function expectRefused(
    row: { receipt: string; credit: string; invoice: string },
    words: string,
  ): Promise<void> {
    const error = await captureError(() => insertReissue(row));
    expect(triggerRaised(error, words)).toBe(true);
  }

  it.each([
    ["a full invoice", movedTriple, OTHER_CUSTOMER],
    ["a receipt's full invoice", wellFormedTriple, CUSTOMER],
  ])("accepts each later move of %s, linked to the first sale", async (_, firstMove, named) => {
    const first = await firstMove();
    expect(insertReissue(first)).toHaveLength(1);
    const second = await move(first.receipt, first.invoice, named, GAMMA);
    expect(insertReissue(second)).toHaveLength(1);
    const third = await move(first.receipt, second.invoice, GAMMA, CUSTOMER);
    expect(insertReissue(third)).toHaveLength(1);
  });

  it.each([
    ["invoice", "invoice"],
    ["invoice", "replacement"],
    ["replacement", "invoice"],
  ] as const)(
    "refuses one box cancelling a moved invoice twice: its %s, then its %s",
    async (once, again) => {
      const root = await insertSale(CUSTOMER);
      const first = await move(root, root, CUSTOMER, BETA);
      insertReissue(first);
      const { invoice } = first;
      const replacement = await insertSale({
        ...BETA,
        correctsSaleId: invoice,
        replacesOriginal: true,
      });
      const ids = { invoice, replacement };
      expect(insertReissue(await move(root, ids[once], BETA, GAMMA))).toHaveLength(1);
      await expectRefused(await move(root, ids[again], BETA, CUSTOMER), RETURNED_REISSUE_REFUSAL);
    },
  );

  it("refuses a later move that credits another bill's moved invoice", async () => {
    const root = await insertSale(CUSTOMER);
    insertReissue(await move(root, root, CUSTOMER, BETA));
    const otherRoot = await insertSale(CUSTOMER);
    const other = await move(otherRoot, otherRoot, CUSTOMER, BETA);
    insertReissue(other);
    await expectRefused(await move(root, other.invoice, BETA, GAMMA), PAIR_REFUSAL);
  });

  it("refuses a later move whose credit names the first customer, or whose amounts differ", async () => {
    const root = await insertSale(CUSTOMER);
    const first = await move(root, root, CUSTOMER, BETA);
    insertReissue(first);
    await expectRefused(await move(root, first.invoice, CUSTOMER, GAMMA), PAIR_REFUSAL);
    const larger = await insertSale({ ...GAMMA, total: 900 });
    const second = await move(root, first.invoice, BETA, GAMMA);
    await expectRefused({ ...second, invoice: larger }, PAIR_REFUSAL);
  });

  it("admits a second cancel of a moved invoice from a taken-over box only, and once", async () => {
    const old = await seedNode(suite.db);
    const root = await insertSale({ ...CUSTOMER, nodeId: old });
    const first = await move(root, root, CUSTOMER, BETA, old);
    insertReissue(first);
    insertReissue(await move(root, first.invoice, BETA, GAMMA));
    const returned = await move(root, first.invoice, BETA, CUSTOMER, old);
    await expectRefused(returned, RETURNED_REISSUE_REFUSAL);
    await takeOver(old, nodeId);
    expect(insertReissue(returned)).toHaveLength(1);
    await expectRefused(
      await move(root, first.invoice, BETA, CUSTOMER, old),
      RETURNED_REISSUE_REFUSAL,
    );
    const onwards = await move(root, returned.invoice, CUSTOMER, GAMMA, old);
    expect(insertReissue(onwards)).toHaveLength(1);
  });

  it("asks a move's credit for the customer the invoice names now, first move or later", async () => {
    const root = await insertSale(CUSTOMER);
    const renamed = await rename(root, GAMMA);
    await rename(root, BETA, nodeId, renamed);
    await expectRefused(await move(root, root, CUSTOMER, GAMMA), PAIR_REFUSAL);
    await expectRefused(await move(root, root, GAMMA, CUSTOMER), PAIR_REFUSAL);
    const first = await move(root, root, BETA, CUSTOMER);
    expect(insertReissue(first)).toHaveLength(1);
    await rename(first.invoice, GAMMA);
    await expectRefused(await move(root, first.invoice, CUSTOMER, BETA), PAIR_REFUSAL);
    expect(insertReissue(await move(root, first.invoice, GAMMA, BETA))).toHaveLength(1);
  });

  it("accepts a returned move that names its own box's rename, whatever this box renamed since", async () => {
    const old = await seedNode(suite.db);
    const root = await insertSale({ ...CUSTOMER, nodeId: old });
    await takeOver(old, nodeId);
    await rename(root, CUSTOMER);
    await rename(root, BETA, old);
    expect(insertReissue(await move(root, root, BETA, GAMMA, old))).toHaveLength(1);
  });

  it("refuses a taken-over box's credit naming a customer only another invoice names", async () => {
    const old = await seedNode(suite.db);
    const root = await insertSale({ ...CUSTOMER, nodeId: old });
    await rename(await insertSale({ ...BETA, nodeId: old }), GAMMA, old);
    await takeOver(old, nodeId);
    for (const elsewhere of [BETA, GAMMA])
      await expectRefused(await move(root, root, elsewhere, CUSTOMER, old), PAIR_REFUSAL);
    expect(insertReissue(await move(root, root, CUSTOMER, BETA, old))).toHaveLength(1);
  });

  it.each([
    ["first", "the rename"],
    ["first", "the move"],
    ["later", "the rename"],
    ["later", "the move"],
  ])(
    "a third box stores one old box's rename and another's %s move, %s first",
    async (nth, order) => {
      const boxA = await seedNode(suite.db);
      const boxB = await seedNode(suite.db);
      const root = await insertSale({ ...CUSTOMER, nodeId: boxA });
      let cancelled = root;
      if (nth === "later") {
        const before = await move(root, root, CUSTOMER, CUSTOMER, boxA);
        insertReissue(before);
        cancelled = before.invoice;
      }
      await takeOver(boxA, boxB);
      await takeOver(boxB, nodeId);
      if (order === "the rename") await rename(cancelled, BETA, boxA);
      await expectRefused(await move(root, cancelled, GAMMA, CUSTOMER, boxB), PAIR_REFUSAL);
      expect(insertReissue(await move(root, cancelled, CUSTOMER, GAMMA, boxB))).toHaveLength(1);
      if (order === "the move") await rename(cancelled, BETA, boxA);
    },
  );

  it("asks a box serving again for the newest version, as before it was taken over", async () => {
    const other = await seedNode(suite.db);
    const root = await insertSale(CUSTOMER);
    await takeOver(nodeId, other);
    await rename(root, BETA, other);
    await takeOver(other, nodeId);
    await rename(root, GAMMA);
    await expectRefused(await move(root, root, CUSTOMER, BETA), PAIR_REFUSAL);
    expect(insertReissue(await move(root, root, GAMMA, BETA))).toHaveLength(1);
  });

  it("asks a move for the serving box's rename where its own box made none", async () => {
    const old = await seedNode(suite.db);
    const serving = await seedNode(suite.db);
    const root = await insertSale({ ...CUSTOMER, nodeId: old });
    await takeOver(old, serving);
    await rename(root, GAMMA, serving);
    await rename(root, BETA, old);
    await takeOver(serving, nodeId);
    await expectRefused(await move(root, root, BETA, CUSTOMER), PAIR_REFUSAL);
    expect(insertReissue(await move(root, root, GAMMA, CUSTOMER))).toHaveLength(1);
  });
});

describe("sale_reissues — immutability", () => {
  it("refuses an update and a delete", async () => {
    const triple = await wellFormedTriple();
    const [row] = insertReissue(triple);
    const update = await captureError(() =>
      suite.db.run(
        sql`update sale_reissues set created_at = '2026-07-21T00:00:00+00:00' where id = ${row!.id}`,
      ),
    );
    expect(triggerRaised(update, "sale_reissues is append-only")).toBe(true);
    const remove = await captureError(() =>
      suite.db.run(sql`delete from sale_reissues where id = ${row!.id}`),
    );
    expect(triggerRaised(remove, "sale_reissues is append-only")).toBe(true);
  });
});
