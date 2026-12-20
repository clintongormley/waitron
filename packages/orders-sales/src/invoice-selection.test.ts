import {
  seedVenueSettings,
  seedBusinessDay,
  seedWorkingOrder,
  seedInvoiceNumber,
} from "@waitron/db/testing/seed.js";
import { getCountryPack } from "@waitron/country-packs";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  invoiceSeries,
  nodes,
  sales,
  withTransaction,
  workingOrders,
  nextInvoiceNumberOf,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal, nodeId, seriesId } from "@waitron/shared";
import {
  checkedInvoiceRecipient,
  deliversAsFullInvoice,
  deliversAsFullInvoiceSql,
  readOrderInvoiceChoice,
  selectOrderInvoice,
} from "./invoice-selection.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
});
const policy = { recipientNameMaxLength: 120 };
const recipient = {
  taxId: "B12345674",
  legalName: "Customer Ltd",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};

async function bill(full = false, withHistory = false) {
  return withTransaction(suite.db, async (tx) => {
    await seedVenueSettings(tx, {
      name: "Selector",
      invoiceLocales: ["es-ES"],
    });
    await seedBusinessDay(tx, {});
    const [node] = await tx.insert(nodes).values({ name: "Selector" }).returning();
    const [standard, fullSeries, corrective] = await tx
      .insert(invoiceSeries)
      .values([
        { nodeId: node!.id, code: "FS", purpose: "standard" },
        { nodeId: node!.id, code: "FF", purpose: "full" },
        { nodeId: node!.id, code: "FR", purpose: "corrective" },
      ])
      .returning();
    if (withHistory) {
      for (const [series, number] of [
        [standard!, 6],
        [fullSeries!, 10],
        [corrective!, 18],
      ] as const) {
        await seedInvoiceNumber(tx, { nodeId: node!.id, seriesId: series.id }, number);
      }
    }
    const order = await seedWorkingOrder(tx, {
      source: "operator_script",
      nodeId: node!.id,
      dining: "eat_in",
      invoiceType: full ? "F1" : "F2",
      recipientTaxId: full ? recipient.taxId : null,
      recipientLegalName: full ? recipient.legalName : null,
      recipientAddress: full ? recipient.address : null,
      recipientCountryCode: full ? recipient.countryCode : null,
    });
    return {
      id: order.id,
      seriesId: seriesId(standard!.id),
      fullSeriesId: fullSeries!.id,
      correctiveSeriesId: corrective!.id,
      cfg: {
        nodeId: nodeId(node!.id),
        simplifiedInvoiceLimit: decimal("3000.00"),
      },
    };
  });
}

it("selects sales with a recipient, a full invoice's correctives and its replacement included, in JavaScript and SQLite", async () => {
  const order = await bill();
  const fullId = randomUUID();
  const ticketId = randomUUID();
  const fullCorrectionId = randomUUID();
  const replacementId = randomUUID();
  const ticketCorrectionId = randomUUID();
  const header = {
    nodeId: order.cfg.nodeId,
    source: "operator_script" as const,
    issuedAt: "2026-10-16T09:00:00.000Z",
    issuedOffsetMinutes: 0,
    total: 1000,
    vatBreakdown: [],
    locale: "en",
    invoiceLocales: ["en"],
    fiscalBackend: "none",
    fiscalState: "not_applicable" as const,
  };
  const customer = {
    counterpartyTaxId: recipient.taxId,
    counterpartyLegalName: recipient.legalName,
    counterpartyCountryCode: recipient.countryCode,
    counterpartyAddress: recipient.address,
  };
  await withTransaction(suite.db, async (tx) => {
    await tx.insert(sales).values([
      { ...header, id: fullId, seriesId: order.fullSeriesId, invoiceNumber: 1, ...customer },
      { ...header, id: ticketId, seriesId: order.seriesId, invoiceNumber: 1 },
    ]);
    await tx.insert(sales).values([
      {
        ...header,
        id: fullCorrectionId,
        seriesId: order.correctiveSeriesId,
        invoiceNumber: 1,
        correctsSaleId: fullId,
        correctionReason: "article_80",
        ...customer,
      },
      {
        ...header,
        id: ticketCorrectionId,
        seriesId: order.correctiveSeriesId,
        invoiceNumber: 2,
        correctsSaleId: ticketId,
        correctionReason: "article_80",
      },
      {
        ...header,
        id: replacementId,
        seriesId: order.correctiveSeriesId,
        invoiceNumber: 3,
        correctsSaleId: fullId,
        replacesOriginal: true,
        correctionReason: "other",
        ...customer,
      },
    ]);
  });

  const fixtureSales = inArray(sales.id, [
    fullId,
    ticketId,
    fullCorrectionId,
    ticketCorrectionId,
    replacementId,
  ]);
  const rows = await suite.db.select().from(sales).where(fixtureSales);
  expect(
    rows
      .filter(deliversAsFullInvoice)
      .map(({ id }) => id)
      .sort(),
  ).toEqual([fullId, fullCorrectionId, replacementId].sort());
  const filtered = await suite.db
    .select({ id: sales.id })
    .from(sales)
    .where(and(fixtureSales, deliversAsFullInvoiceSql()));
  expect(filtered.map(({ id }) => id).sort()).toEqual(
    [fullId, fullCorrectionId, replacementId].sort(),
  );
});

it("selects a full invoice's restatement, naming the customer, in JavaScript and SQLite", async () => {
  const order = await bill();
  const fullId = randomUUID();
  const restatementId = randomUUID();
  const header = {
    nodeId: order.cfg.nodeId,
    source: "operator_script" as const,
    issuedAt: "2026-10-16T09:00:00.000Z",
    issuedOffsetMinutes: 0,
    locale: "en",
    invoiceLocales: ["en"],
    fiscalBackend: "none",
    fiscalState: "not_applicable" as const,
    counterpartyTaxId: recipient.taxId,
    counterpartyLegalName: recipient.legalName,
    counterpartyCountryCode: recipient.countryCode,
    counterpartyAddress: recipient.address,
  };
  await withTransaction(suite.db, async (tx) => {
    await tx.insert(sales).values({
      ...header,
      id: fullId,
      seriesId: order.fullSeriesId,
      invoiceNumber: 2,
      total: 1000,
      vatBreakdown: [],
    });
    await tx.insert(sales).values({
      ...header,
      id: restatementId,
      seriesId: order.correctiveSeriesId,
      invoiceNumber: 4,
      total: -300,
      vatBreakdown: [],
      correctsSaleId: fullId,
      correctionReason: "article_80",
      restatesSaleId: fullId,
      restatedTotal: 700,
      restatedVatBreakdown: [],
    });
  });

  const [row] = await suite.db.select().from(sales).where(eq(sales.id, restatementId));
  expect(deliversAsFullInvoice(row!)).toBe(true);
  const filtered = await suite.db
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.id, restatementId), deliversAsFullInvoiceSql()));
  expect(filtered).toEqual([{ id: restatementId }]);
});

describe("stored bill invoice selection", () => {
  it("carries the order's saved receipt language into issuance", async () => {
    const order = await bill();
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(workingOrders)
        .set({ receiptLocale: "es-ES" })
        .where(eq(workingOrders.id, order.id));
      const selected = await selectOrderInvoice(tx, policy, order.cfg, order.id, decimal("3.00"));
      expect(selected.receiptLocale).toBe("es-ES");
    });
  });

  it("uses a choice already read in the same transaction", async () => {
    const order = await bill(true);
    await withTransaction(suite.db, async (tx) => {
      const choice = await readOrderInvoiceChoice(tx, order.id);
      expect(choice).toBeDefined();
      const select = vi.spyOn(tx, "select");
      try {
        const selected = await selectOrderInvoice(
          tx,
          policy,
          order.cfg,
          order.id,
          decimal("3.00"),
          choice,
        );
        expect(selected.sale.seriesId).toBe(order.fullSeriesId);
        expect(select).toHaveBeenCalledTimes(1);
      } finally {
        select.mockRestore();
      }
    });
  });

  it("reads the standard series activated earlier in the issuance transaction", async () => {
    const order = await bill();
    const selected = await withTransaction(suite.db, async (tx) => {
      await tx
        .update(invoiceSeries)
        .set({ retiredAt: new Date() })
        .where(eq(invoiceSeries.id, order.seriesId));
      const [fresh] = await tx
        .insert(invoiceSeries)
        .values({
          nodeId: order.cfg.nodeId,
          code: "FS-P000042",
          purpose: "standard",
        })
        .returning();
      const result = await selectOrderInvoice(tx, policy, order.cfg, order.id, decimal("3.00"));
      return { result, freshId: fresh!.id };
    });
    expect(selected.result.sale.seriesId).toBe(selected.freshId);
    expect(selected.result.sale.seriesId).not.toBe(order.seriesId);
  });

  it("refuses F2 when the cached series is retired and no standard series is live", async () => {
    const order = await bill();
    await withTransaction(suite.db, (tx) =>
      tx
        .update(invoiceSeries)
        .set({ retiredAt: new Date() })
        .where(eq(invoiceSeries.id, order.seriesId)),
    );
    await expect(
      withTransaction(suite.db, (tx) =>
        selectOrderInvoice(tx, policy, order.cfg, order.id, decimal("3.00")),
      ),
    ).rejects.toMatchObject({
      code: "series.no_standard_for_node",
      params: { nodeId: order.cfg.nodeId },
    });
  });

  it("refuses ambiguous live standard series", async () => {
    const order = await bill();
    await withTransaction(suite.db, (tx) =>
      tx.insert(invoiceSeries).values({
        nodeId: order.cfg.nodeId,
        code: "SECOND",
        purpose: "standard",
      }),
    );
    await expect(
      withTransaction(suite.db, (tx) =>
        selectOrderInvoice(tx, policy, order.cfg, order.id, decimal("3.00")),
      ),
    ).rejects.toThrow("more than one standard series");
  });

  it.each(["0.00", "3.00", "3000.00"])(
    "keeps F2 ticket numbering for a bill at %s",
    async (total) => {
      const order = await bill();
      const selected = await withTransaction(suite.db, (tx) =>
        selectOrderInvoice(tx, policy, order.cfg, order.id, decimal(total)),
      );
      expect(selected).toEqual({
        invoiceType: "F2",
        recipient: undefined,
        sale: {
          seriesId: order.seriesId,
          counterparty: null,
          recipientAddress: null,
        },
      });
    },
  );

  it.each(["0.00", "3.00", "3000.01", "3500.00"])(
    "uses the saved F1 recipient and full series at %s",
    async (total) => {
      const order = await bill(true, true);
      const selected = await withTransaction(suite.db, (tx) =>
        selectOrderInvoice(tx, policy, order.cfg, order.id, decimal(total)),
      );
      expect(selected).toEqual({
        invoiceType: "F1",
        recipient,
        sale: {
          seriesId: order.fullSeriesId,
          counterparty: { taxId: "B12345674", legalName: "Customer Ltd", countryCode: "ES" },
          recipientAddress: "2 Main Street, 28013 Madrid, Madrid",
        },
      });
      const counters = await suite.db
        .select({ code: invoiceSeries.code, next: nextInvoiceNumberOf(invoiceSeries.id) })
        .from(invoiceSeries)
        .where(eq(invoiceSeries.nodeId, order.cfg.nodeId))
        .orderBy(invoiceSeries.code);
      expect(counters).toEqual([
        { code: "FF", next: 11 },
        { code: "FR", next: 19 },
        { code: "FS", next: 7 },
      ]);
    },
  );

  it("refuses a larger F2 bill before it can draw a number", async () => {
    const order = await bill();
    await expect(
      withTransaction(suite.db, (tx) =>
        selectOrderInvoice(tx, policy, order.cfg, order.id, decimal("3000.01")),
      ),
    ).rejects.toMatchObject({
      code: "sale.total_exceeds_simplified_limit",
      params: { total: "3000.01", limit: "3000.00" },
    });
  });

  it("allows a regime with no simplified ceiling", async () => {
    const order = await bill();
    const selected = await withTransaction(suite.db, (tx) =>
      selectOrderInvoice(
        tx,
        policy,
        { ...order.cfg, simplifiedInvoiceLimit: null },
        order.id,
        decimal("3500.00"),
      ),
    );
    expect(selected.sale.counterparty).toBeNull();
    expect(selected.sale.seriesId).toBe(order.seriesId);
  });

  it.each(["missing", "retired", "wrong-node"])(
    "refuses a %s full series instead of selecting the ticket series",
    async (condition) => {
      const order = await bill(true);
      const other = condition === "wrong-node" ? await bill() : undefined;
      await withTransaction(suite.db, async (tx) => {
        if (condition === "missing")
          await tx.delete(invoiceSeries).where(eq(invoiceSeries.id, order.fullSeriesId));
        else if (condition === "retired")
          await tx
            .update(invoiceSeries)
            .set({ retiredAt: new Date() })
            .where(eq(invoiceSeries.id, order.fullSeriesId));
        else {
          await tx.delete(invoiceSeries).where(eq(invoiceSeries.id, order.fullSeriesId));
          await tx.insert(invoiceSeries).values({
            id: order.fullSeriesId,
            nodeId: other!.cfg.nodeId,
            code: "other-full",
            purpose: "full",
          });
        }
      });
      await expect(
        withTransaction(suite.db, (tx) =>
          selectOrderInvoice(tx, policy, order.cfg, order.id, decimal("3.00")),
        ),
      ).rejects.toMatchObject({ code: "series.no_full_for_node" });
    },
  );

  it("refuses two live full series instead of picking either", async () => {
    const order = await bill(true);
    await suite.db
      .insert(invoiceSeries)
      .values({ nodeId: order.cfg.nodeId, code: "FF2", purpose: "full" });
    await expect(
      withTransaction(suite.db, (tx) =>
        selectOrderInvoice(tx, policy, order.cfg, order.id, decimal("3.00")),
      ),
    ).rejects.toThrow("more than one full series");
  });

  it("refuses a missing bill without selecting another node's identity", async () => {
    const order = await bill(true);
    const id = randomUUID();
    await expect(
      withTransaction(suite.db, (tx) =>
        selectOrderInvoice(tx, policy, order.cfg, id, decimal("3.00")),
      ),
    ).rejects.toMatchObject({ code: "working_order.not_open", params: { workingOrderId: id } });
  });

  it("selects the selling box's own series for a bill another box opened", async () => {
    const order = await bill(true);
    const selling = await bill();
    const selected = await withTransaction(suite.db, (tx) =>
      selectOrderInvoice(tx, policy, selling.cfg, order.id, decimal("3.00")),
    );
    expect(selected.invoiceType).toBe("F1");
    expect(selected.sale.seriesId).toBe(selling.fullSeriesId);
    expect(selected.sale.seriesId).not.toBe(order.fullSeriesId);
    const [series] = await suite.db
      .select({ nodeId: invoiceSeries.nodeId, purpose: invoiceSeries.purpose })
      .from(invoiceSeries)
      .where(eq(invoiceSeries.id, selected.sale.seriesId));
    expect(series).toEqual({ nodeId: selling.cfg.nodeId, purpose: "full" });
    const [stamped] = await suite.db
      .select({ nodeId: workingOrders.nodeId })
      .from(workingOrders)
      .where(eq(workingOrders.id, order.id));
    expect(stamped!.nodeId).toBe(order.cfg.nodeId);
  });

  it.each([
    { field: "taxId", change: { recipientTaxId: null } },
    { field: "legalName", change: { recipientLegalName: null } },
    { field: "address", change: { recipientAddress: null } },
  ])("refuses a missing saved F1 $field", async ({ field, change }) => {
    const order = await bill(true);
    await suite.db.update(workingOrders).set(change).where(eq(workingOrders.id, order.id));
    await expect(
      withTransaction(suite.db, (tx) =>
        selectOrderInvoice(tx, policy, order.cfg, order.id, decimal("3.00")),
      ),
    ).rejects.toMatchObject({ code: "invoice.recipient_invalid", params: { field } });
  });

  it.each([null, "E", "ZZ"])(
    "refuses saved recipient country %s before numbering",
    async (country) => {
      const order = await bill(true);
      await suite.db
        .update(workingOrders)
        .set({ recipientCountryCode: country })
        .where(eq(workingOrders.id, order.id));
      await expect(
        withTransaction(suite.db, (tx) =>
          selectOrderInvoice(tx, policy, order.cfg, order.id, decimal("3.00")),
        ),
      ).rejects.toMatchObject({
        code: "management.request_invalid",
        params: { field: "recipient.countryCode" },
      });
    },
  );
});

describe("country-free recipient validation", () => {
  it("accepts a long recipient name only when the backend allows it", () => {
    const cappedName = "𐐀".repeat(120);
    expect(
      checkedInvoiceRecipient(policy, { ...recipient, legalName: `  ${cappedName}  ` }).legalName,
    ).toBe(cappedName);

    const legalName = "𐐀".repeat(121);
    expect(
      checkedInvoiceRecipient({ recipientNameMaxLength: null }, { ...recipient, legalName })
        .legalName,
    ).toBe(legalName);
    expect(() => checkedInvoiceRecipient(policy, { ...recipient, legalName })).toThrowError(
      expect.objectContaining({
        code: "invoice.recipient_invalid",
        params: { field: "legalName" },
      }),
    );
  });

  it("refuses a whitespace-only recipient name", () => {
    expect(() => checkedInvoiceRecipient(policy, { ...recipient, legalName: " " })).toThrowError(
      expect.objectContaining({
        code: "invoice.recipient_invalid",
        params: { field: "legalName" },
      }),
    );
  });

  it("accepts country-free input and keeps the country code separate", () => {
    expect(
      checkedInvoiceRecipient(policy, {
        taxId: " b12345674 ",
        legalName: " Customer Ltd ",
        address: " Main Street, 2, 28013 Madrid, Madrid ",
        countryCode: "es",
      }),
    ).toEqual({
      taxId: "B12345674",
      legalName: "Customer Ltd",
      address: "Main Street, 2, 28013 Madrid, Madrid",
      countryCode: "ES",
    });
  });

  it("refuses a country name embedded in new input", () => {
    expect(() =>
      checkedInvoiceRecipient(policy, {
        ...recipient,
        address: `2 Main Street, 28013 Madrid, Madrid, ${getCountryPack("ES")!.countryNames!["es-ES"]}`,
      }),
    ).toThrowError(
      expect.objectContaining({ code: "invoice.recipient_invalid", params: { field: "address" } }),
    );
  });
});

describe("accepted identities and independent postal countries", () => {
  it("accepts a Spanish identifier with a foreign address without a postcode", () => {
    expect(
      checkedInvoiceRecipient(policy, {
        ...recipient,
        taxId: " b 1234567 4 ",
        countryCode: "fr",
        address: "2 Main Street, Paris",
      }),
    ).toEqual({ ...recipient, countryCode: "FR", address: "2 Main Street, Paris" });
  });
  it("preserves an actual passport independently of an ES address", () => {
    const value = {
      ...recipient,
      taxId: " Ab-09 /xy ",
      identifierType: "passport",
      identifierCountryCode: "FR",
    };
    expect(checkedInvoiceRecipient(policy, value)).toEqual(value);
  });
  it.each([
    { identifierType: "passport", field: "identifierCountryCode" },
    { identifierCountryCode: "FR", field: "identifierType" },
    { identifierType: "passport", identifierCountryCode: "ZZ", field: "identifierCountryCode" },
    { identifierType: null, field: "identifierType" },
  ])("refuses malformed identity at $field", ({ field, ...patch }) => {
    expect(() => checkedInvoiceRecipient(policy, { ...recipient, ...patch })).toThrowError(
      expect.objectContaining({ code: "invoice.recipient_invalid", params: { field } }),
    );
  });
  it("reads stored foreign metadata into the selected recipient and sale", async () => {
    const order = await bill(true);
    await suite.db
      .update(workingOrders)
      .set({
        recipientTaxId: " Ab-09 /xy ",
        recipientIdentifierType: "passport",
        recipientIdentifierCountryCode: "FR",
      })
      .where(eq(workingOrders.id, order.id));
    const selected = await withTransaction(suite.db, (tx) =>
      selectOrderInvoice(tx, policy, order.cfg, order.id, decimal("3.00")),
    );
    expect(selected.recipient).toEqual({
      ...recipient,
      taxId: " Ab-09 /xy ",
      identifierType: "passport",
      identifierCountryCode: "FR",
    });
    expect(selected.sale.counterparty).toEqual({
      taxId: " Ab-09 /xy ",
      legalName: recipient.legalName,
      countryCode: "ES",
      identifierType: "passport",
      identifierCountryCode: "FR",
    });
  });
});
