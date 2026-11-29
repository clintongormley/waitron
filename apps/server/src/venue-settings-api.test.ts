import { randomUUID } from "node:crypto";
import { seedVenueSettings, seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { eq } from "drizzle-orm";
import { departments } from "@waitron/venue-service";
import { mountDepartmentReceiptSettingsApi } from "./department-receipt-api.js";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { settings, withTransaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { venueFiscalSelection } from "@waitron/provisioning";
import { ALL_MODULES } from "./modules.js";
import { setupVenue, type Venue } from "./testing/venue-fixtures.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import { mountVenueSettingsApi } from "./venue-settings-api.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import type { TrustedClock } from "@waitron/fiscal";
import { payFreshCounterInCash } from "./testing/bill-payment-fixture.js";
import type { FiscalContribution } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import { counterFixtureOperator, deviceRequestCfg } from "./testing/session-device.js";

// The full manifest, because the first case files a real fiscal record through a counter cash payment.
// `resetPerTest: false`: the venue set up once in `beforeAll` is read by every case, and each case
// that writes the description restores it in a `finally`.
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
});
let venue: Venue;
let offers: ZoneOffers;
let departmentId: string;
const policy = { printTradingName: true } as const;
const departmentPath = () => `/management-api/venue-service/departments/${departmentId}/receipt`;
const resetDescription = () =>
  suite.db
    .update(departments)
    .set({ operationDescription: "Venta en establecimiento", receiptText: {} })
    .where(eq(departments.id, departmentId));
beforeAll(async () => {
  venue = await setupVenue(suite.db);
  const [department] = await suite.db.select().from(departments);
  departmentId = department!.id;
  await seedDepartmentReceipt(suite.db, departmentId, {
    operationDescription: "Venta en establecimiento",
  });
  offers = await withTransaction(suite.db, (tx) => offerProducts(tx));
});
function app() {
  const app = new Hono();
  mountVenueSettingsApi(
    app,
    {
      db: suite.db,
      fiscal: venueFiscalSelection(ALL_MODULES, "ES-common").contribution!,
    },
    () => {},
  );
  mountDepartmentReceiptSettingsApi(
    app,
    {
      db: suite.db,
      venueCfg: () => ({
        ...venue.cfg,
      }),
      validateOperationDescription: realFiscal().venueFields?.validateOperationDescription,
    },
    () => {},
  );
  return app;
}
function appWithFiscal(fiscal: FiscalContribution) {
  const app = new Hono();
  mountDepartmentReceiptSettingsApi(
    app,
    {
      db: suite.db,
      venueCfg: () => venue.cfg,
      validateOperationDescription: fiscal.venueFields?.validateOperationDescription,
    },
    () => {},
  );
  return app;
}
const realFiscal = () => venueFiscalSelection(ALL_MODULES, "ES-common").contribution!;
const request = (cookie: string, operationDescription: unknown) => ({
  method: "PUT",
  headers: { cookie, "content-type": "application/json" },
  body: JSON.stringify({ receipt: { operationDescription }, policy }),
});
async function sell() {
  const clock: TrustedClock = {
    now: () => ({
      instant: new Date(),
      offsetMinutes: 0,
      confident: true,
      confidence: "anchored",
      anchorAgeSeconds: 0,
    }),
    anchor: () => {
      throw new Error("This test supplies an anchored clock");
    },
    currentAnchor: () => null,
  };
  const backend = new VerifactuBackend({
    clock,
    db: suite.db,
    environment: "preproduction",
    deploymentEnvironment: "preproduction",
  });
  const saleCfg = await deviceRequestCfg(suite.db, venue.cfg);
  return payFreshCounterInCash(
    { admission: testTradingAdmission(), db: suite.db, backend, clock },
    saleCfg,
    await counterFixtureOperator(suite.db, saleCfg.origin.deviceId),
    randomUUID(),
    {
      zoneId: offers.zoneId,
      lines: [{ menuItemId: offers.offerFor(venue.coffeeId), quantity: "1" }],
    },
    "1.50",
  );
}

describe("department invoice settings", () => {
  it("uses an edited department description for the next fiscal record while retaining the earlier record", async () => {
    try {
      await sell();
      expect(
        (
          await app().request(
            departmentPath(),
            request(venue.managerCookie, "  Venta de comidas  "),
          )
        ).status,
      ).toBe(204);
      await sell();
      const descriptions = await suite.db.execute<{ description: string }>(sql`
        select descripcion_operacion as description from verifactu_records
        order by secuencia`);
      expect(descriptions.rows).toEqual([
        { description: "Venta en establecimiento" },
        { description: "  Venta de comidas  " },
      ]);
    } finally {
      await resetDescription();
    }
  });
  it.each([undefined, "", "   "])(
    "with no default offered, a cash sale refuses missing department description %j before recording anything",
    async (description) => {
      await suite.db
        .update(departments)
        .set({
          operationDescription: description ?? null,
          receiptText: {},
        })
        .where(eq(departments.id, departmentId));
      const snapshot = async () =>
        (
          await suite.db.execute(sql`
      select (select count(*) from sales) as sales,
        (select count(*) from verifactu_records) as records,
        (select count(*) from print_jobs) as jobs,
        (select group_concat((select coalesce(max(sales.invoice_number), 0) + 1 from sales where sales.series_id = invoice_series.id)) from invoice_series) as numbers`)
        ).rows;
      const before = await snapshot();
      try {
        await expect(sell()).rejects.toMatchObject({
          code: "department.operation_description_required",
          params: { departmentId },
        });
        expect(await snapshot()).toEqual(before);
      } finally {
        await resetDescription();
      }
    },
  );
  it("requires a session and configuration permission for reads and writes", async () => {
    for (const method of ["GET", "PUT"]) {
      const headers = { "content-type": "application/json" };
      expect(
        (
          await app().request(departmentPath(), {
            method,
            headers,
            ...(method === "PUT"
              ? { body: JSON.stringify({ receipt: { operationDescription: "Venta" }, policy }) }
              : {}),
          })
        ).status,
      ).toBe(401);
      expect(
        (
          await app().request(departmentPath(), {
            method,
            headers: { ...headers, cookie: venue.staffCookie },
            ...(method === "PUT"
              ? { body: JSON.stringify({ receipt: { operationDescription: "Venta" }, policy }) }
              : {}),
          })
        ).status,
      ).toBe(403);
    }
  });
  it("reads and updates the selected department description", async () => {
    const response = await app().request(departmentPath(), {
      headers: { cookie: venue.managerCookie },
    });
    expect(await response.json()).toEqual({
      receipt: { operationDescription: "Venta en establecimiento" },
      operationDescriptionRequired: true,
      policy,
      receiptLanguage: "es-ES",
      languages: ["es-ES"],
      warningLanguages: [],
      venueAddress: ["Calle Mayor 1", "28013 Madrid"],
    });
    try {
      expect(
        (await app().request(departmentPath(), request(venue.managerCookie, "Venta de comidas")))
          .status,
      ).toBe(204);
      const read = await app().request(departmentPath(), {
        headers: { cookie: venue.managerCookie },
      });
      expect(await read.json()).toEqual({
        receipt: { operationDescription: "Venta de comidas" },
        operationDescriptionRequired: true,
        policy,
        receiptLanguage: "es-ES",
        languages: ["es-ES"],
        warningLanguages: [],
        venueAddress: ["Calle Mayor 1", "28013 Madrid"],
      });
    } finally {
      await resetDescription();
    }
  });
  it.each(["", "   ", null, 12, "Venta\u0001aqui", "a".repeat(501)])(
    "refuses invalid descriptions without writing: %j",
    async (description) => {
      const response = await app().request(
        departmentPath(),
        request(venue.managerCookie, description),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error:
          typeof description === "string"
            ? { code: "management.request_invalid", params: { field: "operationDescription" } }
            : {
                code: "receipt.invalid",
                params: { reason: "not_string", field: "operationDescription" },
              },
      });
      const read = await app().request(departmentPath(), {
        headers: { cookie: venue.managerCookie },
      });
      expect((await read.json()).receipt.operationDescription).toBe("Venta en establecimiento");
    },
  );

  it.each([
    ["an object without the field", {}],
    ["a bare string", "Venta de comidas"],
    ["null", null],
  ])("refuses a body that is %s", async (_label, body) => {
    const response = await app().request(departmentPath(), {
      method: "PUT",
      headers: { cookie: venue.managerCookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "receipt" } },
    });
  });

  it("passes on a validator refusal that is not a field refusal instead of blaming the field", async () => {
    const real = realFiscal();
    const response = await appWithFiscal({
      ...real,
      venueFields: {
        ...real.venueFields!,
        validateOperationDescription: () => {
          throw new AppError("authorization.not_permitted", { permission: "venue.configure" });
        },
      },
    }).request(departmentPath(), request(venue.managerCookie, "Venta"));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: { code: "authorization.not_permitted", params: { permission: "venue.configure" } },
    });
  });

  it("answers an internal error when the validator fails unexpectedly", async () => {
    const real = realFiscal();
    const response = await appWithFiscal({
      ...real,
      venueFields: {
        ...real.venueFields!,
        validateOperationDescription: () => {
          throw new Error("validator crashed");
        },
      },
    }).request(departmentPath(), request(venue.managerCookie, "Venta"));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { code: "server.internal" } });
    const read = await app().request(departmentPath(), {
      headers: { cookie: venue.managerCookie },
    });
    expect((await read.json()).receipt.operationDescription).toBe("Venta en establecimiento");
  });

  it("saves an empty authored receipt when the fiscal regime declares no description field", async () => {
    const withoutRules: FiscalContribution = { ...realFiscal(), venueFields: undefined };
    try {
      const response = await appWithFiscal(withoutRules).request(departmentPath(), {
        ...request(venue.managerCookie, ""),
        body: JSON.stringify({ receipt: {}, policy }),
      });
      expect(response.status).toBe(204);
      const read = await app().request(departmentPath(), {
        headers: { cookie: venue.managerCookie },
      });
      expect((await read.json()).receipt).toEqual({});
    } finally {
      await resetDescription();
    }
  });
});

describe("venue defaults", () => {
  const PATH = "/management-api/venue-defaults";

  const read = (cookie = venue.managerCookie) => app().request(PATH, { headers: { cookie } });
  const write = (body: unknown, cookie = venue.managerCookie) =>
    app().request(PATH, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const stored = async (): Promise<{ languages: string[] }> => {
    const { rows } = await suite.db.execute<{ invoice_locales: string }>(
      sql`select json_extract(doc, '$.invoiceLocales') as invoice_locales from settings where module = 'venue'`,
    );
    return { languages: JSON.parse(rows[0]!.invoice_locales) as string[] };
  };
  const untouched = () => ({ languages: ["es-ES"] });

  async function at(province: string, invoiceLocales: string[], fn: () => Promise<void>) {
    await seedVenueSettings(suite.db, { province });
    await suite.db.execute(
      sql`update settings set doc = json_set(doc, '$.invoiceLocales', json(${JSON.stringify(invoiceLocales)})) where module = 'venue'`,
    );
    try {
      await fn();
    } finally {
      await seedVenueSettings(suite.db, { province: "Madrid" });
      await suite.db.execute(
        sql`update settings set doc = json_set(doc, '$.invoiceLocales', json('["es-ES"]')) where module = 'venue'`,
      );
      await suite.db.execute(
        sql`update settings set doc = json_set(doc, '$.defaultTakeawayVatRate', null) where module = 'menu'`,
      );
    }
  }

  it("answers the takeaway defaults and the area's pickable rates", async () => {
    const response = await read();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      defaultTakeawayVatRate: "10.00",
      takeawayVat: true,
      vatRates: ["0.00", "4.00", "10.00", "21.00"],
    });
  });

  it.each([
    ["alone", { defaultProductVatClass: "zero" }],
    ["of null", { defaultProductVatClass: null }],
    ["beside a rate", { defaultTakeawayVatRate: "4.00", defaultProductVatClass: "zero" }],
  ])(
    "refuses the retired defaultProductVatClass %s as an invalid body without writing",
    async (_label, body) => {
      await at("Madrid", ["es-ES"], async () => {
        const response = await write(body);
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: { code: "management.request_invalid", params: { field: "body" } },
        });
        expect(await stored()).toEqual(untouched());
      });
    },
  );

  it("saves the takeaway rate for new products alone and leaves the rest", async () => {
    await at("Madrid", ["es-ES"], async () => {
      const response = await write({ defaultTakeawayVatRate: "4.00" });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        defaultTakeawayVatRate: "4.00",
        takeawayVat: true,
        vatRates: ["0.00", "4.00", "10.00", "21.00"],
      });
      expect(await stored()).toEqual(untouched());
      expect((await (await read()).json()).defaultTakeawayVatRate).toBe("4.00");
    });
  });

  it.each([
    ["an empty body", {}],
    ["another key", { other: 1 }],
    ["another key beside a valid one", { defaultTakeawayVatRate: "4.00", other: 1 }],
    ["the moved receipt language", { receiptLanguage: "gl-ES" }],
    ["a list", ["gl-ES"]],
    ["null", null],
    ["a bare string", "gl-ES"],
  ])("refuses %s as an invalid body without writing", async (_label, body) => {
    const response = await write(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "body" } },
    });
    expect(await stored()).toEqual(untouched());
  });

  it("requires a session and configuration permission for reads and writes", async () => {
    expect((await app().request(PATH)).status).toBe(401);
    expect((await read(venue.staffCookie)).status).toBe(403);
    const anonymous = await app().request(PATH, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ defaultTakeawayVatRate: "4.00" }),
    });
    expect(anonymous.status).toBe(401);
    expect((await write({ defaultTakeawayVatRate: "4.00" }, venue.staffCookie)).status).toBe(403);
    expect(await stored()).toEqual(untouched());
  });

  it("reads and writes in one transaction per request", async () => {
    let opened = 0;
    const counting = new Proxy(suite.db, {
      get(target, key) {
        if (key === "withWriteLock")
          return (fn: Parameters<typeof target.withWriteLock>[0]) => {
            opened += 1;
            return target.withWriteLock(fn);
          };
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === "function" ? (value as () => unknown).bind(target) : value;
      },
    });
    const counted = new Hono();
    mountVenueSettingsApi(counted, { db: counting, fiscal: realFiscal() }, () => {});
    const answers: [number, number][] = [];
    await at("Madrid", ["es-ES"], async () => {
      for (const init of [
        { headers: { cookie: venue.managerCookie } } as RequestInit,
        {
          method: "PUT",
          headers: { cookie: venue.managerCookie, "content-type": "application/json" },
          body: JSON.stringify({ defaultTakeawayVatRate: "4.00" }),
        },
      ]) {
        opened = 0;
        const response = await counted.request(PATH, init);
        answers.push([response.status, opened]);
      }
    });
    expect(answers).toEqual([
      [200, 1],
      [200, 1],
    ]);
  });
});

describe("no venue row", () => {
  it.each([
    "/management-api/venue-details",
    "/management-api/venue-defaults",
    "/management-api/venue-languages",
  ])("%s answers 409 venue.not_found", async (path) => {
    const [venueRow] = await suite.db.select().from(settings).where(eq(settings.module, "venue"));
    await suite.db.execute(sql`pragma foreign_keys = off`);
    try {
      await suite.db.execute(sql`delete from settings where module = 'venue'`);
      const response = await app().request(path, { headers: { cookie: venue.managerCookie } });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: { code: "venue.not_found", params: {} } });
    } finally {
      await suite.db.insert(settings).values(venueRow!);
      await suite.db.execute(sql`pragma foreign_keys = on`);
    }
  });
});
