import {
  invoiceSeries,
  nodes,
  returnedSaleBills,
  saleLines,
  saleReissues,
  sales,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { readInvoiceTyping } from "./invoice-typing.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

type Sale = typeof sales.$inferSelect;
type NewSale = typeof sales.$inferInsert;

const customer = {
  counterpartyTaxId: "B12345674",
  counterpartyLegalName: "Acme SL",
  counterpartyCountryCode: "ES",
  counterpartyAddress: "Calle Mayor 1",
};

async function venue(tx: Transaction) {
  const [node] = await tx.insert(nodes).values({ name: "One line" }).returning();
  const [standard, full, corrective, fullCorrective] = await tx
    .insert(invoiceSeries)
    .values([
      { nodeId: node!.id, code: "S", purpose: "standard" },
      { nodeId: node!.id, code: "F", purpose: "full" },
      { nodeId: node!.id, code: "SR", purpose: "corrective" },
      { nodeId: node!.id, code: "FR", purpose: "full_corrective" },
    ])
    .returning();
  let number = 0;
  let orderNumber = 0;
  const insert = async (values: Partial<NewSale> & { total: number }): Promise<Sale> => {
    number += 1;
    const [sale] = await tx
      .insert(sales)
      .values({
        nodeId: node!.id,
        seriesId: standard!.id,
        invoiceNumber: number,
        source: "operator_script",
        issuedAt: "2026-03-20T20:58:00.000Z",
        issuedOffsetMinutes: 60,
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "none",
        fiscalState: "not_applicable",
        ...values,
      })
      .returning();
    return sale!;
  };
  /** A ticket (or, with `full`, a full invoice) of `total` cents, from an order eaten in or taken
   *  away; `advance` makes it an advance's own document. `returned` stores it as a handover return
   *  does: with no order of its own, its bill named in `returned_sale_bills` unless `"unlinked"`. */
  const bill = async (
    total: number,
    opts: {
      dining?: "eat_in" | "takeaway";
      full?: true;
      advance?: true;
      returned?: "linked" | "unlinked";
    } = {},
  ): Promise<Sale> => {
    orderNumber += 1;
    const [order] = await tx
      .insert(workingOrders)
      .values({ source: "operator_script", orderNumber, dining: opts.dining ?? "eat_in" })
      .returning();
    const sale = await insert({
      total,
      workingOrderId: opts.returned === undefined ? order!.id : null,
      ...(opts.full ? { ...customer, seriesId: full!.id } : {}),
    });
    if (opts.returned === "linked")
      await tx.insert(returnedSaleBills).values({ saleId: sale.id, workingOrderId: order!.id });
    await tx.insert(saleLines).values({
      saleId: sale.id,
      lineNo: 1,
      name: opts.advance ? "Payment on account" : "Burger",
      descriptions: { "es-ES": opts.advance ? "Payment on account" : "Burger" },
      quantity: 1000,
      unitPrice: total,
      vatRate: 1000,
      lineTotal: total,
      lineGross: total,
      ...(opts.advance ? { advanceRole: "payment_on_account" as const } : {}),
    });
    return sale;
  };
  /** A correction by differences of `target` by `total` cents. */
  const correct = (target: Sale, total: number, extra: Partial<NewSale> = {}): Promise<Sale> =>
    insert({
      total,
      correctsSaleId: target.id,
      correctionReason: "other",
      ...(target.counterpartyTaxId === null
        ? { seriesId: corrective!.id }
        : { ...customer, seriesId: fullCorrective!.id }),
      ...extra,
    });
  /** `target`'s replacement by substitution, as after a 1112 refusal. */
  const replace = (target: Sale): Promise<Sale> =>
    correct(target, target.total, { replacesOriginal: true });
  /** `ticket` made a full invoice: the credit cancelling it and the full invoice, which, like the
   *  real one, has no order of its own. */
  const reissue = async (ticket: Sale): Promise<{ cancelled: Sale; invoice: Sale }> => {
    const cancelled = await insert({ total: -ticket.total, creditsSaleId: ticket.id });
    const invoice = await insert({ total: ticket.total, ...customer, seriesId: full!.id });
    await tx
      .insert(saleReissues)
      .values({ originalSaleId: ticket.id, creditSaleId: cancelled.id, invoiceSaleId: invoice.id });
    return { cancelled, invoice };
  };
  /** Lines of `sale` numbered from 2: a dish of `gross` cents, or, with an advance, what is taken off
   *  for it. */
  const addLines = async (sale: Sale, ...lines: [gross: number, advance?: Sale][]) => {
    for (const [index, [gross, advance]] of lines.entries())
      await tx.insert(saleLines).values({
        saleId: sale.id,
        lineNo: index + 2,
        name: advance ? "Advance payment" : "Paella",
        descriptions: { "es-ES": advance ? "Advance payment" : "Paella" },
        quantity: 1000,
        unitPrice: gross,
        vatRate: 1000,
        lineTotal: gross,
        lineGross: gross,
        ...(advance ? { advanceRole: "deduction" as const, deductsSaleId: advance.id } : {}),
      });
  };
  /** Links a new open bill to `ticket`'s bill, printed and unpaid, as reopening it does. */
  const openAgain = async (ticket: Sale) => {
    await tx
      .update(workingOrders)
      .set({ status: "placed" })
      .where(eq(workingOrders.id, ticket.workingOrderId!));
    orderNumber += 1;
    const [order] = await tx
      .insert(workingOrders)
      .values({ source: "operator_script", orderNumber, dining: "eat_in" })
      .returning();
    await tx
      .update(workingOrders)
      .set({ reopenedFrom: ticket.workingOrderId })
      .where(eq(workingOrders.id, order!.id));
  };
  /** The credit cancelling `ticket` when it is made a full invoice. */
  const credit = async (ticket: Sale): Promise<Sale> => (await reissue(ticket)).cancelled;
  return { bill, correct, replace, credit, reissue, addLines, openAgain };
}

const oneLineOf = async (tx: Transaction, sale: Sale) => {
  const typing = await readInvoiceTyping(tx, sale);
  return { corrects: typing.corrects?.oneLine, credits: typing.credits?.oneLine };
};

it("prints one line on a ticket and a full invoice backed out by differences, in the bill's dining words", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, correct } = await venue(tx);
    const eatenIn = await correct(await bill(7150), -7150);
    const takenAway = await correct(await bill(1950, { dining: "takeaway" }), -1950);
    const fullInvoice = await correct(await bill(7150, { full: true }), -7150, {
      correctionReason: "article_80",
    });
    expect(await oneLineOf(tx, eatenIn)).toEqual({ corrects: "service", credits: undefined });
    expect(await oneLineOf(tx, takenAway)).toEqual({ corrects: "takeaway", credits: undefined });
    expect(await oneLineOf(tx, fullInvoice)).toEqual({ corrects: "service", credits: undefined });
  });
});

it("prints one line on a 0.00 bill backed out at 0.00", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, correct } = await venue(tx);
    expect((await oneLineOf(tx, await correct(await bill(0), 0))).corrects).toBe("service");
  });
});

it("keeps the lines of a part give-back, and prints one line on the give-back of everything left", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, correct } = await venue(tx);
    const ticket = await bill(7150);
    const part = await correct(ticket, -1650);
    const rest = await correct(ticket, -5500);
    // Read after the rest was written: what came later does not count towards the part.
    expect((await readInvoiceTyping(tx, part)).corrects).not.toHaveProperty("oneLine");
    expect((await oneLineOf(tx, rest)).corrects).toBe("service");
  });
});

// A restatement is never to zero (`restatedTotal > 0`); its change is set to the whole ticket so
// that only the restatement rule keeps its lines.
it("keeps the lines of a restatement whose change sums to the whole ticket", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, correct } = await venue(tx);
    const ticket = await bill(7150);
    const restatement = await correct(ticket, -7150, {
      restatesSaleId: ticket.id,
      restatedTotal: 100,
      restatedVatBreakdown: [{ rate: "10.00", base: "0.91", tax: "0.09" }],
    });
    expect((await readInvoiceTyping(tx, restatement)).corrects).not.toHaveProperty("oneLine");
  });
});

it("starts from the replacement after a 1112 refusal and counts the replaced invoice's give-backs", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, correct, replace } = await venue(tx);
    const ticket = await bill(7150, { dining: "takeaway" });
    const before = await correct(ticket, -1000);
    const replacement = await replace(ticket);
    const part = await correct(replacement, -650);
    const rest = await correct(replacement, -5500);
    expect((await readInvoiceTyping(tx, replacement)).corrects).toMatchObject({
      inFull: true,
      replacement: true,
    });
    expect((await readInvoiceTyping(tx, replacement)).corrects).not.toHaveProperty("oneLine");
    expect((await readInvoiceTyping(tx, before)).corrects).not.toHaveProperty("oneLine");
    expect((await readInvoiceTyping(tx, part)).corrects).not.toHaveProperty("oneLine");
    // The replacement has no order of its own: the dining is the replaced ticket's.
    expect((await oneLineOf(tx, rest)).corrects).toBe("takeaway");
  });
});

it("reads the takeaway dining of the ticket a full invoice was made from, through a replacement", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, correct, replace, reissue } = await venue(tx);
    const { invoice } = await reissue(await bill(1950, { dining: "takeaway" }));
    const backedOut = await correct(invoice, -1950, { correctionReason: "article_80" });
    expect(await oneLineOf(tx, backedOut)).toEqual({ corrects: "takeaway", credits: undefined });
    const replaced = await replace(
      (await reissue(await bill(1950, { dining: "takeaway" }))).invoice,
    );
    expect((await oneLineOf(tx, await correct(replaced, -1950))).corrects).toBe("takeaway");
    const { invoice: eatenIn } = await reissue(await bill(7150));
    expect((await oneLineOf(tx, await correct(eatenIn, -7150))).corrects).toBe("service");
  });
});

it("prints one line on the credit cancelling a ticket made a full invoice, and on its replacement", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, credit, replace } = await venue(tx);
    const eatenIn = await credit(await bill(7150));
    const takenAway = await credit(await bill(1950, { dining: "takeaway" }));
    expect(await oneLineOf(tx, eatenIn)).toEqual({ corrects: undefined, credits: "service" });
    expect(await oneLineOf(tx, takenAway)).toEqual({ corrects: undefined, credits: "takeaway" });
    expect((await readInvoiceTyping(tx, await replace(takenAway))).corrects).toMatchObject({
      inFull: true,
      replacement: true,
      oneLine: "takeaway",
    });
  });
});

it("reads the takeaway dining of a returned sale through the bill it was sold on", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, correct, credit } = await venue(tx);
    const backedOut = await correct(
      await bill(1950, { dining: "takeaway", returned: "linked" }),
      -1950,
    );
    const credited = await credit(await bill(1950, { dining: "takeaway", returned: "linked" }));
    const unlinked = await correct(
      await bill(1950, { dining: "takeaway", returned: "unlinked" }),
      -1950,
    );
    expect(await oneLineOf(tx, backedOut)).toEqual({ corrects: "takeaway", credits: undefined });
    expect(await oneLineOf(tx, credited)).toEqual({ corrects: undefined, credits: "takeaway" });
    // No bill recorded: no order is found, so the default.
    expect(await oneLineOf(tx, unlinked)).toEqual({ corrects: "service", credits: undefined });
  });
});

it("keeps the replacement of an ordinary ticket listing its lines", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, replace } = await venue(tx);
    const replacement = await replace(await bill(7150));
    expect((await readInvoiceTyping(tx, replacement)).corrects).not.toHaveProperty("oneLine");
  });
});

it("keeps an advance's own line when its ticket is backed out or credited", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, correct, credit } = await venue(tx);
    const backedOut = await correct(await bill(2200, { advance: true }), -2200);
    const credited = await credit(await bill(3000, { advance: true }));
    expect(await oneLineOf(tx, backedOut)).toEqual({ corrects: undefined, credits: undefined });
    expect(await oneLineOf(tx, credited)).toEqual({ corrects: undefined, credits: undefined });
  });
});

it("keeps the lines of a dish off a bill its advance covers, and prints one line once the rest is off", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, correct, addLines } = await venue(tx);
    const advance = await bill(2970, { advance: true });
    // 10.80 of dishes and 18.90 of paella, all of it paid by the advance.
    const ticket = await bill(0);
    await addLines(ticket, [1080], [1890], [-2970, advance]);
    const dishOff = await correct(ticket, 0);
    await addLines(dishOff, [-1890], [2970, advance], [-1080, advance]);
    const rest = await correct(ticket, 0);
    await addLines(rest, [-1080], [1080, advance]);
    expect((await readInvoiceTyping(tx, dishOff)).corrects).not.toHaveProperty("oneLine");
    expect((await oneLineOf(tx, rest)).corrects).toBe("service");
  });
});

it.each(["ticket", "full invoice made from it"])(
  "prints one line on the whole credit of a %s whose bill was opened again, though it leaves the advance's line alone",
  async (document) => {
    await withTransaction(suite.db, async (tx) => {
      const { bill, correct, addLines, openAgain, reissue } = await venue(tx);
      const advance = await bill(300, { advance: true });
      const ticket = await bill(1000);
      await addLines(ticket, [300], [-300, advance]);
      let target = ticket;
      if (document !== "ticket") {
        target = (await reissue(ticket)).invoice;
        await addLines(target, [1300], [-300, advance]);
      }
      const whole = await correct(target, -1000);
      await addLines(whole, [-1000]);
      expect((await readInvoiceTyping(tx, whole)).corrects).not.toHaveProperty("oneLine");
      await openAgain(ticket);
      expect((await oneLineOf(tx, whole)).corrects).toBe("service");
    });
  },
);

it("prints one line on a returned correction to zero when a correction it counts came back without its lines", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { bill, correct, addLines } = await venue(tx);
    const advance = await bill(300, { advance: true });
    const ticket = await bill(1000);
    await addLines(ticket, [300], [-300, advance]);
    const rest = await correct(ticket, -1000);
    expect((await oneLineOf(tx, rest)).corrects).toBe("service");
    // One made here that changed no money says nothing about the advance.
    const other = await bill(0);
    await addLines(other, [300], [-300, advance]);
    const customerOnly = await correct(other, 0);
    expect((await readInvoiceTyping(tx, customerOnly)).corrects).not.toHaveProperty("oneLine");
  });
});
