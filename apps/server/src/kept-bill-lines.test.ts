import { and, eq, isNotNull, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { billReopenings, products, sales, taxpayer, units, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { addDecimal, decimal, subtractDecimal } from "@waitron/shared";
import type { KeptBillLines } from "./kept-bill-lines.js";
import { formatReceipt } from "./receipt-ticket.js";
import {
  correctedBills,
  setupCorrectedBills,
  type Bill,
  type CorrectedBillVenue,
  type OrderedDish,
} from "./testing/corrected-bills.js";
import { paperOf } from "./testing/corrected-rows.js";
import { printedLines } from "./testing/decode-ticket.js";
import { inTx } from "./testing/party-venue.js";
import { letTheTillPrintReceipts, refuseSalePrints } from "./testing/receipt-printing-till.js";
import {
  cancelSpecLineKeepingCharge,
  compSpecLine,
  discountSpecLine,
  offerOnFullMenu,
  specLineId,
} from "./testing/set-menu-spec-fixture.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import "./errors.js";

const adjusted = vi.hoisted(() => ({
  built: 0,
  fault: null as ((tx: Transaction) => Promise<KeptBillLines["receipt"]>) | null,
}));
vi.mock("./receipt-adjustments.js", async (original) => {
  const own = await original<typeof import("./receipt-adjustments.js")>();
  return {
    ...own,
    pricedReceiptLines: (...args: Parameters<typeof own.pricedReceiptLines>) => {
      adjusted.built += 1;
      return adjusted.fault === null ? own.pricedReceiptLines(...args) : adjusted.fault(args[0]);
    },
  };
});

let corrected: CorrectedBillVenue;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    corrected = await setupCorrectedBills(db);
  },
});

const steps = correctedBills(() => corrected);

beforeEach(() => {
  adjusted.fault = null;
  adjusted.built = 0;
  corrected.clock.ahead = 0;
  corrected.logged.length = 0;
});

const one = (...names: string[]): OrderedDish[] => names.map((name) => ({ name, quantity: "1" }));

/** A printed bill of one of each of `names`; its receipt, or its full invoice when `full`. */
async function printed(names: string[], full?: "full"): Promise<Bill & { sale: string }> {
  const bill = await steps.bill(one(...names));
  if (full !== undefined) await steps.chooseFullInvoice(bill);
  return { ...bill, sale: await steps.print(bill) };
}

const payFor = async (bill: Bill, name: string, how?: "cash" | "reader") =>
  steps.payForItems(bill, [{ lineId: await specLineId(corrected.spec, bill.tabId, name) }], how);

/** The corrections closing the bill's reopenings filed, oldest first, with what each kept. */
async function corrections(bill: Bill) {
  const rows = await corrected.venue.db
    .select({
      corrects: sales.correctsSaleId,
      total: sales.total,
      kept: billReopenings.printedLines,
    })
    .from(billReopenings)
    .innerJoin(sales, eq(sales.id, billReopenings.correctiveSaleId))
    .where(eq(billReopenings.workingOrderId, bill.tabId))
    .orderBy(sql`${billReopenings}.rowid`);
  return rows.map((row) => ({ ...row, kept: row.kept as KeptBillLines | null }));
}

/** Each reopening of the bill, oldest first. */
async function reopenings(bill: Bill) {
  const rows = await corrected.venue.db
    .select()
    .from(billReopenings)
    .where(eq(billReopenings.workingOrderId, bill.tabId))
    .orderBy(sql`rowid`);
  return rows.map((row) => ({
    closed: row.closedAt !== null,
    corrected: row.correctiveSaleId !== null,
    kept: row.printedLines !== null,
  }));
}

/** The corrections closing the bill's reopenings filed, in the order they were written. */
async function correctionIds(bill: Bill): Promise<string[]> {
  const rows = await corrected.venue.db
    .select({ id: billReopenings.correctiveSaleId })
    .from(billReopenings)
    .where(
      and(
        eq(billReopenings.workingOrderId, bill.tabId),
        isNotNull(billReopenings.correctiveSaleId),
      ),
    )
    .orderBy(sql`rowid`);
  return rows.map(({ id }) => id!);
}

const latest = async (bill: Bill) => (await correctionIds(bill)).at(-1)!;

/** The document this box wrote last. */
const newest = () =>
  corrected.venue.db.all<{ id: string }>(sql`select id from sales order by rowid desc limit 1`)[0]!
    .id;

/** What `saleId` prints: each line's name, gross and what is beneath it, having checked that they
 * add up. */
async function paper(saleId: string) {
  const ticket = await steps.ticketOf(saleId);
  const { rows, drawn, against } = paperOf(ticket);
  expect({ rows, drawn }).toEqual({ rows: ticket.total, drawn: against });
  return ticket.lines.map((line) => [
    line.advance === undefined ? Object.values(line.descriptions)[0] : "advance",
    line.gross,
    ...(line.adjustments ?? []).map(({ kind, amount }) => `${kind} ${amount}`),
  ]);
}

/** Runs `act` while the database refuses to set `column` of a reopening. */
async function refusing(column: "printed_lines" | "closed_at", act: () => Promise<unknown>) {
  const { db } = corrected.venue;
  db.run(
    sql.raw(`create trigger refused_by_test before update on bill_reopenings
      when new.${column} is not null
      begin select raise(abort, 'refused by the test'); end`),
  );
  try {
    await act();
  } finally {
    db.run(sql`drop trigger refused_by_test`);
  }
}

describe("the lines a reopened bill keeps when it closes", () => {
  it("are the dishes still on the bill, each once, as a receipt and as a full invoice print them", async () => {
    const bill = await printed(["Soup", "Sirloin", "Water"]);
    await payFor(bill, "Sirloin");

    const [{ kept, ...correction }, ...others] = (await corrections(bill)) as [
      Awaited<ReturnType<typeof corrections>>[number],
    ];
    expect({ correction, others }).toEqual({
      correction: { corrects: bill.sale, total: -1300 },
      others: [],
    });
    expect(kept).toMatchObject({
      version: 1,
      vatBreakdown: [{ rate: "10.00", base: "7.27", tax: "0.73" }],
    });
    const shown = ({ lines }: KeptBillLines["receipt"]) =>
      lines.map((line) => [
        Object.values(line.descriptions)[0],
        line.gross,
        line.net?.base ?? "no base",
      ]);
    expect(shown(kept!.receipt)).toEqual([
      ["Soup", "6.00", "no base"],
      ["Agua mineral", "2.00", "no base"],
    ]);
    expect(shown(kept!.invoice)).toEqual([
      ["Soup", "6.00", "5.45"],
      ["Agua mineral", "2.00", "1.82"],
    ]);
    expect(corrected.logged).toEqual([]);
  });

  it.each<[string, NonNullable<typeof adjusted.fault>]>([
    ["gives lines that do not add up", () => Promise.resolve({ lines: [] })],
    ["throws", () => Promise.reject(new Error("no lines"))],
    [
      "writes and is then refused by the database",
      async (tx) => {
        await tx.update(taxpayer).set({ taxpayerDomicile: "Left behind" });
        await tx.execute(sql`select * from no_such_table`);
        throw new Error("unreachable");
      },
    ],
  ])(
    "are none, and logged, when building them %s after a card is charged, and the bill still closes",
    async (_, fault) => {
      const bill = await printed(["Cake", "Olives", "Coffee"]);
      adjusted.fault = fault;
      await payFor(bill, "Coffee", "reader");

      expect(await corrections(bill)).toEqual([{ corrects: bill.sale, total: -145, kept: null }]);
      expect(corrected.logged).toEqual(["bill.receipt_lines_not_kept"]);
      expect(steps.stateOf(bill)).toEqual({ settled: false, reopened: false });
      expect(
        await corrected.venue.db.select({ at: taxpayer.taxpayerDomicile }).from(taxpayer),
      ).toEqual([{ at: "Calle Fiscal 8, 28001 Madrid" }]);
    },
  );

  it("are none, and logged, when the database refuses to store them after a card is charged, and the bill still closes", async () => {
    const bill = await printed(["Cake", "Olives", "Coffee"]);
    await refusing("printed_lines", () => payFor(bill, "Coffee", "reader"));

    expect(await corrections(bill)).toEqual([{ corrects: bill.sale, total: -145, kept: null }]);
    expect(corrected.logged).toEqual(["bill.receipt_lines_not_kept"]);
    expect(steps.stateOf(bill)).toEqual({ settled: false, reopened: false });
  });

  it("are none while a close is only tried before a declined card, and are stored once when a payment closes the bill", async () => {
    const bill = await printed(["Cake", "Olives", "Coffee"]);
    const coffee = [{ lineId: await specLineId(corrected.spec, bill.tabId, "Coffee") }];
    await steps.payForItems(bill, coffee, "declined");
    expect(adjusted.built).toBeGreaterThan(0);
    expect(await reopenings(bill)).toEqual([{ closed: false, corrected: false, kept: false }]);

    await payFor(bill, "Coffee", "reader");
    expect(await reopenings(bill)).toEqual([{ closed: true, corrected: true, kept: true }]);
    expect(corrected.logged).toEqual([]);
  });

  it("stay, with the payment, when the corrected receipt cannot be printed", async () => {
    const bill = await printed(["Cake", "Olives", "Coffee"]);
    const till = { db: corrected.venue.db, deviceId: corrected.venue.cfg.origin.deviceId };
    await letTheTillPrintReceipts(till);
    refuseSalePrints(till);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warned.mockRestore());
    await payFor(bill, "Coffee", "reader");

    const id = await latest(bill);
    expect(warned).toHaveBeenCalledWith(
      "receipt.optional_document_failed",
      expect.objectContaining({ saleId: id }),
    );
    expect(await reopenings(bill)).toEqual([{ closed: true, corrected: true, kept: true }]);
    expect(
      corrected.venue.db.all(sql`select p.state, p.applied as amount from bill_payments p
        join working_orders w on w.id = p.working_order_id
        where w.items_paid_from = ${bill.tabId}`),
    ).toEqual([{ state: "received", amount: 145 }]);
    expect(await paper(id)).toEqual([
      ["Cake", "4.95"],
      ["Olives", "3.35"],
    ]);
  });

  it("do not hide a close the database refuses, which files nothing", async () => {
    const bill = await printed(["Cake", "Olives", "Coffee"]);
    await refusing("closed_at", () =>
      expect(payFor(bill, "Coffee")).rejects.toThrow("refused by the test"),
    );
    expect(await corrections(bill)).toEqual([]);
  });
});

describe("a corrected receipt prints the lines kept when the bill was closed", () => {
  it("lists each dish still on the bill once, and none that left", async () => {
    const bill = await printed(["Soup", "Sirloin", "Water"]);
    await payFor(bill, "Sirloin");
    const correction = await latest(bill);
    const rows = [
      ["Soup", "6.00"],
      ["Agua mineral", "2.00"],
    ];
    expect(await paper(correction)).toEqual(rows);

    const full = await steps.makeFullInvoice(bill.sale);
    expect(await paper(full)).toEqual(rows);
    expect(await paper(correction)).toEqual(rows);
    expect(await paper(await steps.replace(full))).toEqual(rows);
    expect(corrected.logged).toEqual([]);
  });

  it("reads a weighed dish in grams, from the unit kept with it", async () => {
    const { spec, venue, offers } = corrected;
    offers["Weighed ham"] ??= await offerOnFullMenu(
      spec,
      await inTx(venue, async (tx) => {
        const [kilogram] = await tx
          .select({ id: units.id })
          .from(units)
          .where(eq(units.hardwareUnit, "kg"));
        const [hake] = await tx
          .select({ courseId: products.courseId, categoryId: products.categoryId })
          .from(products)
          .where(eq(products.id, spec.productIds.Hake));
        const { id } = await createProduct(tx, {
          categoryId: hake!.categoryId,
          name: "Weighed ham",
          unitId: kilogram!.id,
          unitPrice: "90.00",
        });
        await tx.update(products).set({ courseId: hake!.courseId }).where(eq(products.id, id));
        return id;
      }),
    );
    const bill = await steps.bill([
      { name: "Weighed ham", quantity: "0.200" },
      { name: "Sirloin", quantity: "1" },
    ]);
    await steps.print(bill);
    await payFor(bill, "Sirloin");

    const [{ kept }] = (await corrections(bill)) as [Awaited<ReturnType<typeof corrections>>[0]];
    expect(kept!.receipt.lines).toMatchObject([{ quantity: "0.2", hardwareUnit: "kg" }]);
    const roll = printedLines(
      formatReceipt({
        result: await steps.ticketOf(await latest(bill)),
        issuer: { venueName: "Deli", nif: "B12345674" },
        receipt: {},
        invoiceLocale: "es-ES",
        printer: { paperWidth: "80mm", resolution: "203dpi" },
      }),
    );
    expect(roll.filter((line) => line.startsWith("Weighed ham"))).toEqual([
      expect.stringMatching(/^Weighed ham 200 g +18,00$/u),
    ]);
  });

  it("carries the lines to the invoice a changed customer is given", async () => {
    const bill = await printed(["Soup", "Sirloin", "Water"], "full");
    await payFor(bill, "Sirloin");
    expect(await paper(await steps.changeCustomer(bill.sale))).toEqual([
      ["Soup", "6.00"],
      ["Agua mineral", "2.00"],
    ]);
  });

  it("carries the lines to the correction of the customer's name", async () => {
    const bill = await printed(["Soup", "Sirloin", "Water"], "full");
    await payFor(bill, "Sirloin");
    expect(await paper(await steps.fixCustomer(bill.sale))).toEqual([
      ["Soup", "6.00"],
      ["Agua mineral", "2.00"],
    ]);
  });

  it("prints a replacement of the invoice for its own amount from the filed rows", async () => {
    const bill = await printed(["Cake", "Olives", "Coffee"], "full");
    await payFor(bill, "Coffee");
    expect(await paper(await steps.replace(bill.sale))).toEqual([
      ["Cake", "4.95"],
      ["Olives", "3.35"],
      ["Coffee", "1.45"],
    ]);
  });

  it("prints a replacement for the amount before a discount without the discount", async () => {
    const bill = await printed(["Cake", "Olives"], "full");
    await steps.reopen(bill);
    await discountSpecLine(corrected.spec, bill.tabId, null, 1000);
    await steps.payRest(bill);
    expect(await paper(await latest(bill))).toEqual([
      ["Cake", "4.45"],
      ["Olives", "3.02"],
    ]);
    expect(await paper(await steps.replace(bill.sale))).toEqual([
      ["Cake", "4.95"],
      ["Olives", "3.35"],
    ]);
  });

  it("prints a replacement with its own dish when another of the same price took its place", async () => {
    const bill = await printed(["Cake", "Olives"], "full");
    await steps.reopen(bill);
    await steps.order(bill, one("Figs"));
    await payFor(bill, "Olives");
    expect(await paper(await latest(bill))).toEqual([
      ["Cake", "4.95"],
      ["Figs", "3.35"],
    ]);
    expect(await paper(await steps.replace(bill.sale))).toEqual([
      ["Cake", "4.95"],
      ["Olives", "3.35"],
    ]);
  });

  it("prints a replacement, and a correction of its customer's name, as the invoice was issued, when one of its two Olives has since made way for Figs of the same price", async () => {
    const bill = await printed(["Cake", "Olives", "Olives"], "full");
    await steps.reopen(bill);
    await steps.order(bill, one("Figs"));
    await payFor(bill, "Olives");
    expect(await paper(await latest(bill))).toEqual([
      ["Cake", "4.95"],
      ["Olives", "3.35"],
      ["Figs", "3.35"],
    ]);

    const replacement = await steps.replace(bill.sale);
    const asIssued = [
      ["Cake", "4.95"],
      ["Olives", "3.35"],
      ["Olives", "3.35"],
    ];
    expect(await paper(replacement)).toEqual(asIssued);
    expect(await paper(await steps.fixCustomer(replacement))).toEqual(asIssued);
  });

  it("prints a correction of a replacement, and the invoice made after it, from the lines kept with it", async () => {
    const bill = await printed(["Soup", "Sirloin", "Water"], "full");
    const replacement = await steps.replace(bill.sale);
    await payFor(bill, "Sirloin");
    const rows = [
      ["Soup", "6.00"],
      ["Agua mineral", "2.00"],
    ];
    expect(await paper(await latest(bill))).toEqual(rows);
    expect(await paper(await steps.fixCustomer(replacement))).toEqual(rows);
    expect(await paper(await steps.changeCustomer(replacement))).toEqual(rows);
  });

  it("prices a dish that joined a set menu at its supplement", async () => {
    const bill = await printed(["Soup", "Hake", "Ham"]);
    await payFor(bill, "Hake");
    expect(await paper(await latest(bill))).toEqual([
      ["Soup", "0.00"],
      ["Ham", "3.00"],
      ["Daily menu", "14.00"],
    ]);
  });

  it("prints a free dish as sold on a takeaway at two rates", async () => {
    const bill = await steps.bill(one("Soup", "Soup", "Lemonade", "Cake"), "takeaway");
    await compSpecLine(
      corrected.spec,
      bill.tabId,
      await specLineId(corrected.spec, bill.tabId, "Soup"),
    );
    await steps.print(bill);
    await payFor(bill, "Cake");
    expect(await paper(await latest(bill))).toEqual([
      ["Soup", "0.00", "comp 6.00"],
      ["Soup", "6.00"],
      ["Lemonade", "3.50"],
    ]);
  });

  it("follows the correction written last when the clock steps back between two", async () => {
    const bill = await printed(["Cake", "Olives", "Coffee"]);
    corrected.clock.ahead = 3_600_000;
    await payFor(bill, "Coffee");
    corrected.clock.ahead = 0;
    await steps.reopen(bill);
    // At the price of the Olives: only the dishes tell the two papers apart.
    await steps.order(bill, one("Figs"));
    await payFor(bill, "Olives");
    const papers = [];
    for (const id of await correctionIds(bill)) papers.push(await paper(id));
    expect(papers).toEqual([
      [
        ["Cake", "4.95"],
        ["Olives", "3.35"],
      ],
      [
        ["Cake", "4.95"],
        ["Figs", "3.35"],
      ],
    ]);
  });

  it("takes a payment on account off after the lines, on a receipt and on its full invoice", async () => {
    const bill = await steps.bill(one("Cake", "Olives", "Coffee"), "takeaway");
    await steps.payOnAccount(bill, "2.00");
    const sale = await steps.print(bill);
    await payFor(bill, "Coffee");
    const rows = [
      ["Cake", "4.95"],
      ["Olives", "3.35"],
      ["advance", "-2.00"],
    ];
    expect(await paper(await latest(bill))).toEqual(rows);
    expect(await paper(await steps.makeFullInvoice(sale))).toEqual(rows);
  });
});

const cancel = async (bill: Bill, name: string, nth = 0) =>
  steps.cancel(bill, await specLineId(corrected.spec, bill.tabId, name, nth));

describe.each([["receipt"], ["full invoice", "full" as const]])(
  "a dish cancelled off a printed bill is not on its corrected %s",
  (_, full?: "full") => {
    /** Reopens the printed bill, runs `change` and closes it; the correction filed. */
    async function correctedBy(bill: Bill, change: () => Promise<unknown>) {
      await steps.reopen(bill);
      await change();
      await steps.close(bill);
      return latest(bill);
    }

    it.each<[string, string[], string[], string[][]]>([
      [
        "one dish",
        ["Soup", "Sirloin", "Water"],
        ["Sirloin"],
        [
          ["Soup", "6.00"],
          ["Agua mineral", "2.00"],
        ],
      ],
      [
        "one of two of the same",
        ["Cake", "Olives", "Olives"],
        ["Olives"],
        [
          ["Cake", "4.95"],
          ["Olives", "3.35"],
        ],
      ],
      [
        "a set menu's dish, the other back at its own price",
        ["Soup", "Hake", "Water"],
        ["Hake"],
        [
          ["Soup", "6.00"],
          ["Agua mineral", "2.00"],
        ],
      ],
      ["a whole set menu", ["Soup", "Hake", "Water"], ["Soup", "Hake"], [["Agua mineral", "2.00"]]],
    ])("%s", async (_case, dishes, cancelled, rows) => {
      const bill = await printed(dishes, full);
      const correction = await correctedBy(bill, async () => {
        for (const name of cancelled) await cancel(bill, name);
      });
      expect(await paper(correction)).toEqual(rows);
      expect(corrected.logged).toEqual([]);
    });

    it("beside one added, one given away and one free by its menu, which all print", async () => {
      const bill = await printed(["Cake", "Olives", "Coffee", "Tap water"], full);
      const correction = await correctedBy(bill, async () => {
        await cancel(bill, "Cake");
        await compSpecLine(
          corrected.spec,
          bill.tabId,
          await specLineId(corrected.spec, bill.tabId, "Olives"),
        );
        await steps.order(bill, one("Figs"));
      });
      expect(await paper(correction)).toEqual([
        ["Olives", "0.00", "comp 3.35"],
        ["Coffee", "1.45"],
        ["Tap water", "0.00"],
        ["Figs", "3.35"],
      ]);
    });

    it("on a later copy, and after a second reopening", async () => {
      const bill = await printed(["Cake", "Olives", "Coffee"], full);
      const first = await correctedBy(bill, () => cancel(bill, "Cake"));
      const second = await correctedBy(bill, () => cancel(bill, "Olives"));
      expect([await paper(first), await paper(second)]).toEqual([
        [
          ["Olives", "3.35"],
          ["Coffee", "1.45"],
        ],
        [["Coffee", "1.45"]],
      ]);
    });

    it("when it was one of two free by the menu, sold on one row", async () => {
      const bill = await steps.bill([{ name: "Tap water", quantity: "2" }, ...one("Cake", "Figs")]);
      if (full !== undefined) await steps.chooseFullInvoice(bill);
      await steps.print(bill);
      const correction = await correctedBy(bill, async () => {
        await cancel(bill, "Tap water");
        await cancel(bill, "Figs");
      });
      const { lines } = await steps.ticketOf(correction);
      expect(lines.map(({ descriptions, quantity }) => [descriptions["es-ES"], quantity])).toEqual([
        ["Tap water", "1"],
        ["Cake", "1"],
      ]);
    });

    it("and leaves the extra of a dish after it under its own dish", async () => {
      const bill = await steps.bill([
        ...one("Cake", "Olives"),
        { name: "Soup", quantity: "1", bread: true },
        ...one("Figs"),
      ]);
      if (full !== undefined) await steps.chooseFullInvoice(bill);
      await steps.print(bill);
      const { lines } = await steps.ticketOf(await correctedBy(bill, () => cancel(bill, "Cake")));
      expect(lines.map(({ gross, parentLineNo }) => [gross, parentLineNo])).toEqual([
        ["3.35", null],
        ["6.00", null],
        ["1.50", 2],
        ["3.35", null],
      ]);
    });

    it("with its own extra", async () => {
      const bill = await steps.bill([
        { name: "Soup", quantity: "1", bread: true },
        ...one("Olives"),
      ]);
      if (full !== undefined) await steps.chooseFullInvoice(bill);
      await steps.print(bill);
      expect(await paper(await correctedBy(bill, () => cancel(bill, "Soup")))).toEqual([
        ["Olives", "3.35"],
      ]);
    });

    it("when it had been given away first", async () => {
      const bill = await steps.bill(one("Cake", "Olives", "Coffee"));
      const cake = await specLineId(corrected.spec, bill.tabId, "Cake");
      await compSpecLine(corrected.spec, bill.tabId, cake);
      if (full !== undefined) await steps.chooseFullInvoice(bill);
      await steps.print(bill);
      const correction = await correctedBy(bill, async () => {
        await cancel(bill, "Cake");
        await cancel(bill, "Olives");
      });
      expect(await paper(correction)).toEqual([["Coffee", "1.45"]]);
    });

    it("on a takeaway at two rates with a payment on account", async () => {
      const bill = await steps.bill(one("Cake", "Olives", "Lemonade"), "takeaway");
      await steps.payOnAccount(bill, "2.00");
      if (full !== undefined) await steps.chooseFullInvoice(bill);
      await steps.print(bill);
      const correction = await correctedBy(bill, () => cancel(bill, "Olives"));
      expect(await paper(correction)).toEqual([
        ["Cake", "4.95"],
        ["Lemonade", "3.50"],
        ["advance", "-2.00"],
      ]);
      expect((await steps.ticketOf(correction)).vatBreakdown).toHaveLength(2);
    });

    it("but one given away and then cancelled with its charge kept is, with its discount", async () => {
      const bill = await steps.bill(one("Cake", "Olives", "Coffee"));
      const cake = await specLineId(corrected.spec, bill.tabId, "Cake");
      await compSpecLine(corrected.spec, bill.tabId, cake);
      if (full !== undefined) await steps.chooseFullInvoice(bill);
      await steps.print(bill);
      const correction = await correctedBy(bill, async () => {
        await cancelSpecLineKeepingCharge(corrected.spec, bill.tabId, cake);
        await cancel(bill, "Olives");
      });
      expect(await paper(correction)).toEqual([
        ["Cake", "0.00", "comp 4.95"],
        ["Coffee", "1.45"],
      ]);
    });

    it("unless every dish was cancelled: the correction's lines take off each", async () => {
      const bill = await printed(["Cake", "Olives"], full);
      const credit = await correctedBy(bill, async () => {
        await cancel(bill, "Cake");
        await cancel(bill, "Olives");
      });
      expect(await paper(credit)).toEqual([
        ["Cake", "-4.95"],
        ["Olives", "-3.35"],
      ]);
      expect(corrected.logged).toEqual([]);
    });
  },
);

it("leaves a cancelled dish off a full invoice made from the corrected receipt", async () => {
  const bill = await printed(["Cake", "Olives", "Coffee"]);
  await steps.reopen(bill);
  await cancel(bill, "Cake");
  await steps.payRest(bill);
  expect(await paper(await steps.makeFullInvoice(bill.sale))).toEqual([
    ["Olives", "3.35"],
    ["Coffee", "1.45"],
  ]);
});

describe("an invoice made from a receipt corrected and then replaced", () => {
  it.each<[string, string[], string[][]]>([
    [
      "passes over the replacement",
      [],
      [
        ["Cake", "4.95"],
        ["Olives", "3.35"],
      ],
    ],
    ["follows a later correction, by differences", ["Olives"], [["Cake", "4.95"]]],
  ])("%s", async (_, paidLater, rows) => {
    const bill = await printed(["Cake", "Olives", "Coffee"]);
    await payFor(bill, "Coffee");
    await steps.replace(bill.sale, "corrective");
    for (const name of paidLater) await payFor(bill, name);
    expect(await paper(await steps.makeFullInvoice(bill.sale))).toEqual(rows);
  });
});

it("prints a correction by differences from its own rows, never the lines kept before it", async () => {
  const bill = await printed(["Olives", "Figs", "Coffee"], "full");
  await payFor(bill, "Coffee");
  await steps.replace(bill.sale);
  await steps.reopen(bill);
  // The two together come to what the Olives and Figs kept before do.
  await steps.order(bill, one("Olives", "Olives"));
  await steps.payRest(bill);
  expect(await paper(await latest(bill))).toEqual([
    ["Olives", "3.35"],
    ["Olives", "3.35"],
  ]);
});

it("leaves the first receipt's discount off the whole bill out once it is removed", async () => {
  const bill = await steps.bill(one("Cake", "Olives", "Coffee"));
  await discountSpecLine(corrected.spec, bill.tabId, null, 1000);
  await steps.print(bill);
  await steps.payForItems(
    bill,
    [{ lineId: await specLineId(corrected.spec, bill.tabId, "Coffee") }],
    "declined",
  );
  await steps.removeDiscounts(bill);
  await payFor(bill, "Coffee");
  const id = await latest(bill);
  expect((await steps.ticketOf(id)).billAdjustments).toBeUndefined();
  expect(await paper(id)).toEqual([
    ["Cake", "4.95"],
    ["Olives", "3.35"],
  ]);
});

it("looks for kept lines for an invoice made from a receipt, not for a bill's own receipt", async () => {
  const { sale } = await printed(["Cake", "Olives"]);
  const looksForKept = (saleId: string) =>
    inTx(corrected.venue, async (tx) => {
      const { session } = tx as unknown as {
        session: { prepareQuery: (query: { sql: string }) => unknown };
      };
      const prepared = vi.spyOn(session, "prepareQuery");
      try {
        const { backend, cfg } = corrected.venue;
        await readTransactionReceipt(backend, tx, cfg, saleId);
        return prepared.mock.calls.some(([query]) => query.sql.includes("printed_lines"));
      } finally {
        prepared.mockRestore();
      }
    });
  expect([await looksForKept(sale), await looksForKept(await steps.makeFullInvoice(sale))]).toEqual(
    [false, true],
  );
});

describe("a paper that counts money given back", () => {
  it.each(["receipt", "full"] as const)(
    "prints from the filed rows, before and after a later correction, on a %s",
    async (kind) => {
      const bill = await printed(["Cake", "Olives", "Coffee"], kind === "full" ? kind : undefined);
      await payFor(bill, "Coffee");
      await steps.payRest(bill);
      const olives = (await steps.dishesToGiveBack(bill.sale)).find(
        ({ descriptions }) => Object.values(descriptions)[0] === "Olives",
      )!;
      await steps.giveBack(bill.sale, olives.left, olives.id);
      const rows = [
        ["Cake", "4.95"],
        ["Olives", "0.00", "comp 3.35"],
        ["Coffee", "0.00", "comp 1.45"],
      ];
      expect(await paper(newest())).toEqual(rows);

      await steps.reopen(bill);
      await steps.order(bill, one("Figs"));
      await steps.payRest(bill);
      expect(await paper(await latest(bill))).toEqual([...rows, ["Figs", "3.35"]]);
      expect(corrected.logged).toEqual([]);
    },
  );
});

/** Runs `change` with the trigger `name`, which refuses it, dropped. */
async function without(name: string, change: () => PromiseLike<unknown>) {
  const { db } = corrected.venue;
  const [guard] = db.all<{ sql: string }>(sql`select sql from sqlite_master where name = ${name}`);
  db.run(sql.raw(`drop trigger ${name}`));
  try {
    await change();
  } finally {
    db.run(sql.raw(guard!.sql));
  }
}

describe("lines that do not stand for the filed correction", () => {
  /** The paper of a correction whose kept lines were changed, which its trigger refuses. */
  async function paperWith(change: (kept: KeptBillLines) => unknown, full?: "full") {
    const bill = await printed(["Cake", "Olives", "Coffee"], full);
    await payFor(bill, "Coffee");
    const id = await latest(bill);
    expect(await paper(id)).toHaveLength(2);
    const [filed] = await corrections(bill);
    await without("bill_reopenings_guard_update", () =>
      corrected.venue.db
        .update(billReopenings)
        .set({ printedLines: change(filed!.kept!) })
        .where(eq(billReopenings.correctiveSaleId, id)),
    );
    return paper(id);
  }

  /** `kept` with the first line of its full invoice a cent up before VAT. */
  const baseUp = ({ invoice, ...kept }: KeptBillLines) => {
    const [first, ...rest] = invoice.lines;
    const base = addDecimal(decimal(first!.net!.base), decimal("0.01"));
    return { ...kept, invoice: { lines: [{ ...first!, net: { ...first!.net!, base } }, ...rest] } };
  };

  it.each<[string, (kept: KeptBillLines) => unknown, "full"?]>([
    ["a version it does not know", (kept) => ({ ...kept, version: 2 })],
    [
      "a price altered",
      ({ receipt, ...kept }) => ({
        ...kept,
        receipt: { lines: receipt.lines.map((line) => ({ ...line, gross: "1.00" })) },
      }),
    ],
    ["a full invoice's line altered before VAT", baseUp, "full"],
    [
      "a full invoice's line and split altered before VAT",
      (kept) => ({
        ...baseUp(kept),
        vatBreakdown: kept.vatBreakdown.map(({ rate, base, tax }) => ({
          rate,
          base: addDecimal(decimal(base), decimal("0.01")),
          tax: subtractDecimal(decimal(tax), decimal("0.01")),
        })),
      }),
      "full",
    ],
  ])("are not printed: %s", async (_, change, full) => {
    expect(await paperWith(change, full)).toEqual([
      ["Cake", "4.95"],
      ["Olives", "3.35"],
      ["Coffee", "0.00", "comp 1.45"],
    ]);
  });

  it("are not looked for behind the last correction, which kept none", async () => {
    const bill = await printed(["Cake", "Olives", "Figs", "Coffee"]);
    await payFor(bill, "Coffee");
    await steps.reopen(bill);
    // The Olives, at the price of the Figs, leave the lines kept before matching the filed rows.
    await steps.order(bill, one("Olives"));
    adjusted.fault = () => Promise.reject(new Error("no lines"));
    await payFor(bill, "Figs");
    expect(await paper(await latest(bill))).toEqual([
      ["Cake", "4.95"],
      ["Olives", "3.35"],
      ["Figs", "0.00", "comp 3.35"],
      ["Coffee", "0.00", "comp 1.45"],
      ["Olives", "3.35"],
    ]);

    // As a correction returned from an old main box, which has no reopening.
    const id = await latest(bill);
    const fromFiledRows = await paper(id);
    await without("bill_reopenings_no_delete", () =>
      corrected.venue.db.delete(billReopenings).where(eq(billReopenings.correctiveSaleId, id)),
    );
    expect(await paper(id)).toEqual(fromFiledRows);
  });
});
