import { workingOrders } from "@waitron/db";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { CORE_MIGRATIONS, invoiceSeries, sales, withTransaction, floorZones } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedNode,
  seedVenue,
  seedWorkingOrder,
  seedZone,
  seedDepartmentReceipt,
} from "@waitron/db/testing/seed.js";
import { departments } from "@waitron/venue-service";
import type { FiscalBackend } from "@waitron/fiscal";
import { saleId as brandSaleId } from "@waitron/shared";
import {
  filedOrCurrentOperationDescription,
  readSaleOperationDescription,
} from "./sale-operation-description.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
async function fixture(nullHeader = false) {
  await seedVenue(suite.db, {
    name: randomUUID(),
    invoiceLocales: ["es-ES"],
  });

  const nodeId = await seedNode(suite.db);
  const [primary] = await suite.db
    .insert(departments)
    .values({ name: "Dining", tradingName: "Dining" })
    .returning();
  const [fallback] = await suite.db
    .insert(departments)
    .values({
      name: "Default",
      tradingName: "Default",
      isDefault: true,
      active: true,
    })
    .returning();
  const order = await seedWorkingOrder(suite.db, {
    nodeId,
    source: "readiness_test",
    orderNumber: 1,
  });
  const zone = await seedZone(suite.db, { name: "Dining zone" });
  await suite.db
    .update(floorZones)
    .set({ departmentId: primary!.id })
    .where(eq(floorZones.id, zone!.id));

  await suite.db
    .update(workingOrders)
    .set({
      zoneId: zone!.id,
      departmentId: primary!.id,
      serviceMode: "prepay",
    })
    .where(eq(workingOrders.id, order.id));
  const [series] = await suite.db.insert(invoiceSeries).values({ nodeId, code: "F" }).returning();
  const [sale] = await suite.db
    .insert(sales)
    .values({
      source: "readiness_test",
      nodeId,
      seriesId: series!.id,
      invoiceNumber: 1,
      issuedAt: "2026-10-10T00:00:00Z",
      issuedOffsetMinutes: 0,
      total: 0,
      vatBreakdown: [],
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      fiscalBackend: "none",
      fiscalState: "not_applicable",
      receiptDepartmentId: nullHeader ? null : primary!.id,
      receiptTradingName: "Saved",
      receiptPrintsTradingName: true,
    })
    .returning();
  return {
    primary: primary!.id,
    fallback: fallback!.id,
    zoneId: zone!.id,
    orderId: order.id,
    saleId: sale!.id,
  };
}
async function authored(departmentId: string, receipt: Record<string, unknown>) {
  await seedDepartmentReceipt(suite.db, departmentId, receipt);
}
const read = (
  cfg: { operationDescriptionDefault?: string },
  source: Parameters<typeof readSaleOperationDescription>[2],
) => withTransaction(suite.db, (tx) => readSaleOperationDescription(tx, cfg, source));

describe("department operation description", () => {
  it("files the department's description from its column rather than receipt text", async () => {
    const f = await fixture();
    await authored(f.primary, { operationDescription: "Old receipt text" });
    await suite.db.execute(
      sql`update departments set operation_description = 'Column meals' where id = ${f.primary}`,
    );
    expect(await read({}, { kind: "order", orderId: f.orderId })).toBe("Column meals");
    expect(await read({}, { kind: "sale", saleId: f.saleId })).toBe("Column meals");
  });
  it.each([null, "", " \t\n "])(
    "an empty column %j takes the configured default or refuses without one",
    async (value) => {
      const f = await fixture();
      await authored(f.primary, { operationDescription: "Old receipt text" });
      await suite.db.execute(
        sql`update departments set operation_description = ${value} where id = ${f.primary}`,
      );
      for (const source of [
        { kind: "order", orderId: f.orderId },
        { kind: "sale", saleId: f.saleId },
      ] as const) {
        expect(await read({ operationDescriptionDefault: "Seat default" }, source)).toBe(
          "Seat default",
        );
        await expect(read({}, source)).rejects.toMatchObject({
          code: "department.operation_description_required",
          params: { departmentId: f.primary },
        });
      }
    },
  );
  it.each(["order", "sale"] as const)(
    "reads the %s department without venue/default substitution",
    async (kind) => {
      const f = await fixture();
      await authored(f.primary, { operationDescription: "Deli meals" });
      await authored(f.fallback, { operationDescription: "Terrace drinks" });
      const source = kind === "order" ? { kind, orderId: f.orderId } : { kind, saleId: f.saleId };
      expect(await read({}, source)).toBe("Deli meals");
    },
  );
  it("fresh issuance follows the zone's current department, while a sale reads its retained department", async () => {
    const f = await fixture();
    await authored(f.primary, { operationDescription: "Deli meals" });
    await authored(f.fallback, { operationDescription: "Terrace drinks" });
    await suite.db
      .update(floorZones)
      .set({ departmentId: f.fallback })
      .where(eq(floorZones.id, f.zoneId));
    expect(await read({}, { kind: "order", orderId: f.orderId })).toBe("Terrace drinks");
    expect(await read({}, { kind: "sale", saleId: f.saleId })).toBe("Deli meals");
  });
  it("reads a retained deleted department for a sale's fallback", async () => {
    const f = await fixture();
    await authored(f.primary, { operationDescription: "Retained meals" });
    await suite.db.update(departments).set({ active: false }).where(eq(departments.id, f.primary));
    expect(await read({}, { kind: "sale", saleId: f.saleId })).toBe("Retained meals");
  });
  it.each([undefined, "", " \t\n ", "x".repeat(501), "Bad\u0000text"])(
    "refuses missing/invalid authored description %j when no default is offered, without another department fallback",
    async (operationDescription) => {
      const f = await fixture();
      await authored(f.primary, operationDescription === undefined ? {} : { operationDescription });
      await authored(f.fallback, { operationDescription: "Fallback drinks" });
      for (const source of [
        { kind: "order", orderId: f.orderId },
        { kind: "sale", saleId: f.saleId },
      ] as const) {
        await expect(read({}, source)).rejects.toMatchObject({
          code: "department.operation_description_required",
          params: { departmentId: f.primary },
        });
      }
      await authored(f.primary, { operationDescription: "Deli meals" });
      expect(await read({}, { kind: "order", orderId: f.orderId })).toBe("Deli meals");
    },
  );
  it.each([undefined, "", " \t\n ", "x".repeat(501), "Bad\u0000text"])(
    "files the fiscal seat's default for missing/invalid authored description %j",
    async (operationDescription) => {
      const f = await fixture();
      const cfg = { operationDescriptionDefault: "Seat default" };
      await authored(f.primary, operationDescription === undefined ? {} : { operationDescription });
      await authored(f.fallback, { operationDescription: "Fallback drinks" });
      for (const source of [
        { kind: "order", orderId: f.orderId },
        { kind: "sale", saleId: f.saleId },
      ] as const) {
        expect(await read(cfg, source)).toBe("Seat default");
      }
      await authored(f.primary, { operationDescription: "Deli meals" });
      expect(await read(cfg, { kind: "order", orderId: f.orderId })).toBe("Deli meals");
      expect(await read(cfg, { kind: "sale", saleId: f.saleId })).toBe("Deli meals");
    },
  );
  it("files the default for a department with no receipt row at all, and refuses without one", async () => {
    const f = await fixture();
    expect(
      await suite.db
        .select()
        .from(departments)
        .where(
          sql`${departments.id} = ${f.primary} and ${departments.receiptUpdatedAt} is not null`,
        ),
    ).toEqual([]);
    const withDefault = { operationDescriptionDefault: "Seat default" };
    for (const source of [
      { kind: "order", orderId: f.orderId },
      { kind: "sale", saleId: f.saleId },
    ] as const) {
      expect(await read(withDefault, source)).toBe("Seat default");
      await expect(read({}, source)).rejects.toMatchObject({
        code: "department.operation_description_required",
        params: { departmentId: f.primary },
      });
    }
  });
  it.each(["", " \t\n "])("treats a blank default %j as no default", async (blank) => {
    const f = await fixture();
    const cfg = { operationDescriptionDefault: blank };
    for (const source of [
      { kind: "order", orderId: f.orderId },
      { kind: "sale", saleId: f.saleId },
    ] as const) {
      await expect(read(cfg, source)).rejects.toMatchObject({
        code: "department.operation_description_required",
        params: { departmentId: f.primary },
      });
    }
  });
  it.each(["order", "sale"] as const)(
    "refuses missing %s context even when the fiscal seat offers a default",
    async (kind) => {
      await fixture();
      const cfg = { operationDescriptionDefault: "Seat default" };
      const source =
        kind === "order" ? { kind, orderId: randomUUID() } : { kind, saleId: randomUUID() };
      await expect(read(cfg, source)).rejects.toMatchObject({
        code: "sale.department_missing",
        params: {},
      });
    },
  );
  it("refuses a sale's null department header even when the fiscal seat offers a default", async () => {
    const f = await fixture(true);
    const cfg = { operationDescriptionDefault: "Seat default" };
    await expect(read(cfg, { kind: "sale", saleId: f.saleId })).rejects.toMatchObject({
      code: "sale.department_missing",
      params: {},
    });
  });
  it.each(["order", "sale"] as const)(
    "refuses missing %s context without a default department",
    async (kind) => {
      const f = await fixture();
      await authored(f.fallback, { operationDescription: "Fallback drinks" });
      const source =
        kind === "order" ? { kind, orderId: randomUUID() } : { kind, saleId: randomUUID() };
      await expect(read({}, source)).rejects.toEqual(
        expect.objectContaining({
          code: "sale.department_missing",
          params: {},
        }),
      );
    },
  );
  it("refuses a sale's null department header", async () => {
    const f = await fixture(true);
    await authored(f.fallback, { operationDescription: "Fallback drinks" });
    await expect(read({}, { kind: "sale", saleId: f.saleId })).rejects.toEqual(
      expect.objectContaining({
        code: "sale.department_missing",
        params: {},
      }),
    );
  });
});

describe("filedOrCurrentOperationDescription", () => {
  const seat = (answer: string | undefined) => {
    const filedOperationDescription = vi.fn(async () => answer);
    return {
      backend: { filedOperationDescription } as unknown as FiscalBackend,
      filedOperationDescription,
    };
  };
  const describeColumn = (departmentId: string, text: string) =>
    suite.db.execute(
      sql`update departments set operation_description = ${text} where id = ${departmentId}`,
    );
  const filedOrCurrent = (backend: FiscalBackend, saleId: string, target?: string) =>
    withTransaction(suite.db, (tx) =>
      filedOrCurrentOperationDescription(
        tx,
        backend,
        {},
        brandSaleId(saleId),
        target === undefined ? undefined : brandSaleId(target),
      ),
    );

  it("repeats the seat's filed words without reading the department", async () => {
    const f = await fixture();
    // A blank description with no default refuses when the department is read.
    await describeColumn(f.primary, "");
    const { backend, filedOperationDescription } = seat("Filed words");
    expect(await filedOrCurrent(backend, f.saleId)).toBe("Filed words");
    expect(filedOperationDescription).toHaveBeenCalledWith(expect.anything(), f.saleId);
  });
  it("asks the seat about the target it is given", async () => {
    const f = await fixture();
    const target = randomUUID();
    const { backend, filedOperationDescription } = seat("Filed words");
    expect(await filedOrCurrent(backend, f.saleId, target)).toBe("Filed words");
    expect(filedOperationDescription).toHaveBeenCalledWith(expect.anything(), target);
  });
  it("reads the department's current words when the seat has none filed", async () => {
    const f = await fixture();
    await describeColumn(f.primary, "Column meals");
    const { backend, filedOperationDescription } = seat(undefined);
    expect(await filedOrCurrent(backend, f.saleId)).toBe("Column meals");
    expect(filedOperationDescription).toHaveBeenCalledOnce();
  });
  it("reads the department's current words when the backend keeps no filed description", async () => {
    const f = await fixture();
    await describeColumn(f.primary, "Column meals");
    expect(await filedOrCurrent({} as FiscalBackend, f.saleId)).toBe("Column meals");
  });
});
