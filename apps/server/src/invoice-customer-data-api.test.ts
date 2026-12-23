import { writeModuleConfig } from "./module-config.js";
import { bookings } from "@waitron/bookings";
import { buildCustomerSearch } from "./customer-search-index.js";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { strFromU8, unzipSync } from "fflate";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getCountryPack } from "@waitron/country-packs";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { parked } from "./testing/order-venue.js";
import { saveCollection } from "@waitron/orders-sales/collection.js";
import { payments } from "@waitron/payments";
import {
  sales,
  workingOrders,
  billPayments,
  invoiceDeliveries,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import {
  endManagementSession,
  hashSessionToken,
  dashboardSessions,
  persons,
  registerModulePermissions,
  startManagementSession,
} from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { PERSONAL_DATA_README_WORDS } from "./i18n/personal-data-readme.js";
import {
  mountInvoiceCustomerDataApi,
  type InvoiceCustomerDataDeps,
} from "./invoice-customer-data-api.js";
import { readInvoiceDocument } from "./invoice-document.js";
import { ALL_MODULE_PERMISSIONS } from "./modules.js";
import {
  provisionInvoiceCustomerVenue,
  type InvoiceCustomerVenue,
} from "./testing/invoice-customer-fixture.js";

/** Run beside the next `zipArchiveInTurns`, which finishes only once it has. */
const duringZip = vi.hoisted(() => ({ run: undefined as (() => Promise<unknown>) | undefined }));
vi.mock("./download-archive.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./download-archive.js")>();
  return {
    ...real,
    zipArchiveInTurns: async (...args: Parameters<typeof real.zipArchiveInTurns>) => {
      const beside = duringZip.run?.();
      duringZip.run = undefined;
      const bytes = await real.zipArchiveInTurns(...args);
      await beside;
      return bytes;
    },
  };
});

let fixture: InvoiceCustomerVenue;
const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    fixture = await provisionInvoiceCustomerVenue(db, Date.parse("2026-01-15T22:56:00Z"));
    await buildCustomerSearch(db);
  },
});

const SEARCH = "/management-api/invoice-customers/personal-data";
const DOWNLOAD = "/management-api/invoice-customers/personal-data/export";
const ROUTES = [SEARCH, DOWNLOAD] as const;
const logger = vi.fn();
/** A valid NIE on no invoice in the fixture. */
const UNKNOWN_VALID = "Y1234567X";
const stubPdf = () => Promise.resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46]));

function mounted(patch: Partial<InvoiceCustomerDataDeps> = {}) {
  const app = new Hono();
  mountInvoiceCustomerDataApi(
    app,
    {
      searchState: () => "ready",
      db: suite.db,
      backend: fixture.venue.backend,
      tradingContext: fixture.venue.cfg,
      venueLocale: "es-ES",
      render: stubPdf,
      onMirror: () => false,
      ...patch,
    },
    logger,
  );
  return app;
}
const ask = (path: string, cookie: string | null, patch: Partial<InvoiceCustomerDataDeps> = {}) =>
  mounted(patch).request(path, { headers: cookie === null ? {} : { cookie } });
const withTaxId = (path: string, taxId: string) => `${path}?taxId=${encodeURIComponent(taxId)}`;

async function refused(response: Response, status: number, error: unknown) {
  expect(response.status).toBe(status);
  expect(response.headers.get("content-disposition")).toBeNull();
  expect(await response.json()).toEqual({ error });
}
const notPermitted = {
  code: "authorization.not_permitted",
  params: { permission: "personal_data.export" },
};
const sessionRequired = { code: "management_session.required", params: {} };

let ownAdmins = 0;
/** An administrator of the case's own, so changing them leaves the shared people alone. */
async function ownAdmin() {
  ownAdmins += 1;
  return withTransaction(suite.db, async (tx) => {
    const [person] = await seedPersons(tx, {
      displayName: `Case Admin ${ownAdmins}`,
      role: "admin",
    });
    const { token } = await startManagementSession(tx, {
      method: "password",
      personId: person!.id,
    });
    return { id: person!.id, token, cookie: `${MANAGEMENT_COOKIE}=${token}` };
  });
}

async function readme(response: Response): Promise<string> {
  expect(response.status).toBe(200);
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  return strFromU8(files["README.txt"]!);
}

beforeAll(() => {
  registerModulePermissions(ALL_MODULE_PERMISSIONS);
});

beforeEach(() => {
  logger.mockClear();
});

const lookup = (
  value: unknown,
  cookie: string | null = fixture.venue.adminDashboard,
  query = "",
  patch: Partial<InvoiceCustomerDataDeps> = {},
) =>
  mounted(patch).request(SEARCH + query, {
    method: "POST",
    headers: { ...(cookie === null ? {} : { cookie }), "content-type": "application/json" },
    body: JSON.stringify(value),
  });

function postDownload(
  body: unknown,
  cookie: string | null = fixture.venue.adminDashboard,
  patch: Partial<InvoiceCustomerDataDeps> = {},
  query = "",
) {
  return mounted(patch).request(DOWNLOAD + query, {
    method: "POST",
    headers: cookie === null ? {} : { cookie },
    body: JSON.stringify(body),
  });
}

async function downloadFirst(
  text: string,
  cookie: string | null,
  patch: Partial<InvoiceCustomerDataDeps> = {},
  query = "",
) {
  const { customers } = (await (await lookup(text)).json()) as { customers: { groupId: string }[] };
  return postDownload({ text, groupId: customers[0]?.groupId ?? "missing" }, cookie, patch, query);
}

describe("the invoice customer search", () => {
  it("matches an all-short name only in the order typed", async () => {
    const orderId = await parked(fixture.venue, "Small beer");
    const at = new Date("2026-12-23T12:00:00Z");
    await saveCollection(
      suite.db,
      orderId,
      { wantedAt: at, lastOrdersAt: at, countedAt: at.toISOString() },
      { name: "Li Bo", email: "guest@example.test", language: "en" },
    );
    expect(await (await lookup("Li Bo")).json()).toMatchObject({ customers: [{ name: "Li Bo" }] });
    expect(await (await lookup("Bo Li")).json()).toEqual({ customers: [] });
  });

  it("combines a pending payment with its collection only at the same address", async () => {
    const { venue } = fixture;
    const db = suite.db;
    const workingOrderId = await parked(venue, "Small beer");
    const [order] = await db
      .select()
      .from(workingOrders)
      .where(eq(workingOrders.id, workingOrderId));
    const orderNumber = order!.orderNumber;
    const email = "shared@household.test";
    const name = "Álex Reed";
    const at = new Date("2026-12-23T12:00:00Z");
    const wantedAt = at.toISOString();
    await saveCollection(
      db,
      workingOrderId,
      { wantedAt: at, lastOrdersAt: at, countedAt: at.toISOString() },
      { name, email, language: "en" },
    );
    const collection = {
      groupId: expect.any(String),
      name,
      email,
      invoices: [],
      orders: [{ orderNumber, wantedAt, status: "open" }],
    };
    expect(await (await lookup("alex")).json()).toEqual({ customers: [collection] });

    const origin = { workingOrderId, source: "customer", deviceId: null } as const;
    await db.insert(billPayments).values({
      ...origin,
      id: "guest-card",
      submissionId: "guest-submission",
      fingerprint: "order",
      kind: "contribution",
      method: "card",
      applied: 1250,
      state: "pending",
      receiptEmail: "other" + email,
    });
    await db.insert(payments).values({
      ...origin,
      createdAt: wantedAt,
      billPaymentId: "guest-card",
      paymentRef: "guest-ref",
      provider: "sumup",
      nodeId: venue.cfg.nodeId,
      amount: 1000,
      state: "initiated",
    });
    const shared = async () =>
      (await (await lookup("red@house")).json()) as {
        customers: { groupId: string; payments?: unknown[] }[];
      };
    const result = await shared();
    expect(result).toEqual({
      customers: [
        collection,
        {
          groupId: expect.any(String),
          email: "other" + email,
          invoices: [],
          payments: [
            {
              orderNumber,
              createdAt: wantedAt,
              amount: "10.00",
              state: "initiated",
              refunded: "0.00",
            },
          ],
        },
      ],
    });
    await db.insert(invoiceDeliveries).values({
      saleId: fixture.sales.s1,
      personId: venue.operatorId,
      recipient: "third@household.test",
      generation: 1,
      requestKey: "later-receipt",
      medium: "email",
      designation: "original",
      status: "failed",
      createdAt: "2026-12-22T12:00:00.000Z",
    });
    expect(await (await lookup("@household")).json()).toMatchObject({
      customers: [...result.customers, { email: "third@household.test" }],
    });
    const guest = result.customers[0]!;
    const payer = result.customers[1]!;
    expect(guest.groupId).not.toBe(payer.groupId);
    const selected = (groupId: string) => postDownload({ text: "red@house", groupId });
    for (const { groupId, ...details } of result.customers) {
      const response = await selected(groupId);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
      expect(Object.keys(files).sort()).toEqual(["README.txt", "customer.json"]);
      expect(JSON.parse(strFromU8(files["customer.json"]!))).toEqual(details);
    }
    duringZip.run = async () => {
      await db
        .update(payments)
        .set({ amount: 1100 })
        .where(eq(payments.billPaymentId, "guest-card"));
    };
    const missing = { code: "invoice_customer.not_found", params: {} };
    await refused(await selected(payer.groupId), 404, missing);
    await refused(await selected(payer.groupId), 404, missing);
    expect((await selected(guest.groupId)).status).toBe(200);
    const changed = await shared();
    expect(changed.customers[0]!.groupId).toBe(guest.groupId);
    expect(changed.customers[1]!.groupId).not.toBe(payer.groupId);
    expect(await (await lookup("REED")).json()).toEqual({ customers: [collection] });
    await db.run(
      sql`update collection_schedule set email=${"other" + email} where order_id=${workingOrderId}`,
    );
    const combined = {
      ...collection,
      email: "other" + email,
      payments: [
        { orderNumber, createdAt: wantedAt, amount: "11.00", state: "initiated", refunded: "0.00" },
      ],
    };
    const merged = await shared();
    expect(merged).toEqual({ customers: [combined] });
    expect(await (await lookup("REED")).json()).toEqual(merged);
    const { groupId, ...contents } = merged.customers[0]!;
    const zip = await selected(groupId);
    expect(zip.status).toBe(200);
    expect(
      JSON.parse(strFromU8(unzipSync(new Uint8Array(await zip.arrayBuffer()))["customer.json"]!)),
    ).toEqual(contents);
    for (let i = 0; i < 49; i++) {
      await saveCollection(
        db,
        await parked(venue, "Small beer"),
        { wantedAt: at, lastOrdersAt: at, countedAt: at.toISOString() },
        { name: "Another guest", email: combined.email, language: "en" },
      );
    }
    const page = await shared();
    expect(page.customers).toHaveLength(50);
    expect(page.customers.filter((row) => "payments" in row)).toEqual([combined]);
  });

  function jordiReceipts() {
    const { j1, j2 } = fixture.sales;
    return [
      { saleId: j2, invoice: "FF/3", email: "jordi@example.test", status: "failed", sentAt: null },
      {
        saleId: j2,
        invoice: "FF/3",
        email: "invoices@jordi.example.test",
        status: "sent",
        sentAt: expect.any(String),
      },
      {
        saleId: j1,
        invoice: "FF/1",
        email: "jordi@example.test",
        status: "sent",
        sentAt: expect.any(String),
      },
    ];
  }

  it("finds separate customers by a shared name and all invoices by a fragment", async () => {
    const { j1, j2, j3 } = fixture.sales;
    const jordi = {
      taxId: "12345678Z",
      receipts: jordiReceipts(),
      invoices: [j3, j2, j1].map((saleId) => ({ saleId })),
    };
    for (const text of [
      "electrician",
      "Puig  Jórdi",
      "Electrician Jordi",
      "Puig Jo",
      "67 8z",
      "órd",
      "JORDI@EXAM",
      "invoices@jordi.example.test",
    ]) {
      expect(await (await lookup(text)).json()).toMatchObject({ customers: [jordi] });
    }
    expect(await (await lookup("Puig")).json()).toMatchObject({
      customers: [jordi, { taxId: "B76543214", invoices: [{ saleId: fixture.sales.p1 }] }],
    });
    for (const text of ['ord" OR "Ana', "Otto Admin", "Puig Max", "Puig Zo", "Jordi invoices"]) {
      expect(await (await lookup(text)).json()).toEqual({ customers: [] });
    }
  });

  it.each(["preparing", "failed"] as const)(
    "keeps incomplete results private while %s",
    async (state) => {
      const patch = { searchState: () => state };
      await refused(
        await lookup("Puig", fixture.people.managerDashboard, "", patch),
        403,
        notPermitted,
      );
      const response = await lookup("Puig", undefined, "", patch);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ state });
    },
  );

  it.each(ROUTES)("refuses GET queries at %s", async (route) => {
    expect((await ask(withTaxId(route, "12345678Z"), fixture.venue.adminDashboard)).status).toBe(
      404,
    );
  });
  it("finds an administrator Jordi's three invoices however the number is typed", async () => {
    const response = await lookup("es 12345678z");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const issued = (
      await suite.db.withWriteLock(async () =>
        suite.db.all<{ id: string; issued_at: string }>(sql`select id, issued_at from sales`),
      )
    ).reduce<Record<string, string>>((all, row) => ({ ...all, [row.id]: row.issued_at }), {});
    const { j1, j2, j3 } = fixture.sales;
    expect(await response.json()).toEqual({
      customers: [
        {
          groupId: expect.any(String),
          taxId: "12345678Z",
          receipts: jordiReceipts(),
          invoices: [
            {
              invoice: "FF/6",
              saleId: j3,
              issueDay: "2026-01-16",
              issuedAt: issued[j3],
              name: "Jordi Puig Electrician",
              total: "23.95",
            },
            {
              invoice: "FF/3",
              saleId: j2,
              issueDay: "2026-01-16",
              issuedAt: issued[j2],
              name: "Jordi Puig Electrician",
              total: "112.40",
            },
            {
              invoice: "FF/1",
              saleId: j1,
              issueDay: "2026-01-15",
              issuedAt: issued[j1],
              name: "Jordi Puig",
              total: "48.35",
            },
          ],
        },
      ],
    });
  });

  it("finds the company that shares Jordi's surname alone", async () => {
    const response = await lookup("B76543214");
    expect(response.status).toBe(200);
    const [issued] = await suite.db.withWriteLock(async () =>
      suite.db.all<{ issued_at: string }>(
        sql`select issued_at from sales where id = ${fixture.sales.p1}`,
      ),
    );
    expect(await response.json()).toEqual({
      customers: [
        {
          groupId: expect.any(String),
          taxId: "B76543214",
          receipts: [
            {
              saleId: fixture.sales.p1,
              invoice: "FF/2",
              email: "office@puig-electrical.example.test",
              status: "sent",
              sentAt: expect.any(String),
            },
          ],
          invoices: [
            {
              invoice: "FF/2",
              saleId: fixture.sales.p1,
              issueDay: "2026-01-16",
              issuedAt: issued!.issued_at,
              name: "Puig Electrical Ltd",
              total: "310.07",
            },
          ],
        },
      ],
    });
  });

  it("downloads the invoices its search listed when sent the same text", async () => {
    for (const typed of ["es 12345678z", "ES12345678Z", "12.345.678-Z", "es b76543214"]) {
      const {
        customers: [found],
      } = (await (await lookup(typed)).json()) as {
        customers: [{ invoices: { invoice: string }[] }];
      };
      expect(found.invoices.map((row) => row.invoice)).toEqual(
        typed === "es b76543214" ? ["FF/2"] : ["FF/6", "FF/3", "FF/1"],
      );
      const download = await downloadFirst(typed, fixture.venue.adminDashboard);
      expect(download.status).toBe(200);
      const files = unzipSync(new Uint8Array(await download.arrayBuffer()));
      const exported = JSON.parse(strFromU8(files["invoices.json"]!)) as typeof found;
      expect(exported.invoices.map((row) => row.invoice)).toEqual(
        found.invoices.map((row) => row.invoice).reverse(),
      );
    }
  });

  it("accepts a document fragment without a valid tax check digit", async () => {
    const response = await lookup("B12345678");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ customers: [] });
  });

  it("answers an unknown number with no invoices", async () => {
    expect(getCountryPack("ES")!.taxIdentifier!.validate(UNKNOWN_VALID).valid).toBe(true);
    const response = await lookup(UNKNOWN_VALID);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ customers: [] });
  });
});

describe("both routes", () => {
  const callers = () =>
    ({
      manager: fixture.people.managerDashboard,
      supervisor: fixture.venue.supervisorDashboard,
      staff: fixture.venue.staffDashboard,
    }) as const;

  for (const route of ROUTES) {
    const request = (
      value: string,
      cookie: string | null,
      patch: Partial<InvoiceCustomerDataDeps> = {},
      query = "",
    ) =>
      route === SEARCH
        ? lookup(value, cookie, query, patch)
        : downloadFirst(value, cookie, patch, query);
    // A number on invoices and a valid one on none: a refused caller gets one answer for both,
    // and nothing is read or rendered for them.
    for (const taxId of ["12345678Z", UNKNOWN_VALID])
      it.each(["manager", "supervisor", "staff"] as const)(
        `refuses a %s asking for ${taxId} at ${route}, building nothing`,
        async (role) => {
          const render = vi.fn(stubPdf);
          const readDocument = vi.fn(readInvoiceDocument);
          await refused(
            await request(taxId, callers()[role], { render, readDocument }),
            403,
            notPermitted,
          );
          expect(render).not.toHaveBeenCalled();
          expect(readDocument).not.toHaveBeenCalled();
        },
      );

    it(`checks the permission before the query at ${route}`, async () => {
      for (const query of ["?taxId=%%%", "?other=1"])
        await refused(
          await request("12345678Z", fixture.people.managerDashboard, {}, query),
          403,
          notPermitted,
        );
    });

    it.each(["?other=1", "?taxId=1&taxId=2", "?taxId=12345678Z&other=1"])(
      `refuses an administrator's query %s at ${route} as the query`,
      async (query) => {
        await refused(await request("12345678Z", fixture.venue.adminDashboard, {}, query), 400, {
          code: "management.request_invalid",
          params: { field: "query" },
        });
        expect(logger.mock.calls).toEqual([
          ["warn", "management.request_invalid", { field: "query", requestId: undefined }],
        ]);
      },
    );

    it(`refuses a request with no cookie at ${route}`, async () => {
      await refused(await request("12345678Z", null), 401, sessionRequired);
    });

    it(`refuses an ended session at ${route}`, async () => {
      const admin = await ownAdmin();
      await withTransaction(suite.db, (tx) => endManagementSession(tx, admin.token, "signed_out"));
      await refused(await request("12345678Z", admin.cookie), 401, sessionRequired);
    });

    it(`refuses a disabled administrator's live session at ${route}`, async () => {
      const admin = await ownAdmin();
      suite.db
        .update(persons)
        .set(withFoldedPersonChanges({ status: "suspended" }))
        .where(eq(persons.id, admin.id))
        .run();
      await refused(await request("12345678Z", admin.cookie), 403, {
        code: "person.suspended",
        params: { personId: admin.id },
      });
    });

    it(`refuses on a mirror before any other check at ${route}`, async () => {
      const readOnly = { code: "node.read_only", params: {} };
      const onMirror = () => true;
      await refused(
        await request("12345678Z", fixture.venue.adminDashboard, { onMirror }),
        403,
        readOnly,
      );
      await refused(await request("12345678Z", null, { onMirror }, "?other=1"), 403, readOnly);
    });

    it(`answers on a node that is not a mirror at ${route}`, async () => {
      const response = await request("12345678Z", fixture.venue.adminDashboard, {
        onMirror: () => false,
      });
      expect(response.status).toBe(200);
    });
  }
});

describe("the invoice customer download", () => {
  it.each([
    {},
    { text: "ES", groupId: "x" },
    { text: "guest@example.org" },
    { text: "guest@example.org", groupId: 42 },
  ])("refuses an invalid selection without logging it", async (body) => {
    await refused(await postDownload(body), 400, {
      code: "management.request_invalid",
      params: { field: "query" },
    });
    expect(logger.mock.calls).toEqual([
      ["warn", "management.request_invalid", { field: "query", requestId: undefined }],
    ]);
  });

  it("answers a number on no invoice as a missing customer", async () => {
    await refused(await downloadFirst(UNKNOWN_VALID, fixture.venue.adminDashboard), 404, {
      code: "invoice_customer.not_found",
      params: {},
    });
  });

  it("changes no row, not the administrator's last-seen time nor a waiting change", async () => {
    const admin = await ownAdmin();
    suite.db
      .update(dashboardSessions)
      .set({ lastSeenAt: new Date(Date.now() - 5 * 60_000).toISOString() })
      .where(eq(dashboardSessions.tokenHash, hashSessionToken(admin.token)))
      .run();
    suite.db.run(
      sql`insert into change_log (id, payload) values ('ic1', '{"resource":"zz","id":"1"}')`,
    );
    const lastSeen = () =>
      suite.db
        .select({ lastSeenAt: dashboardSessions.lastSeenAt })
        .from(dashboardSessions)
        .where(eq(dashboardSessions.tokenHash, hashSessionToken(admin.token)))
        .get()!.lastSeenAt;
    const changes = () => suite.db.all<{ n: number }>(sql`select total_changes() as n`)[0]!.n;
    const before = lastSeen();
    const changesBefore = changes();
    expect((await lookup("12345678Z", admin.cookie)).status).toBe(200);
    const download = await downloadFirst("12345678Z", admin.cookie);
    expect(download.status).toBe(200);
    expect(Object.keys(unzipSync(new Uint8Array(await download.arrayBuffer())))).toHaveLength(6);
    expect(lastSeen()).toBe(before);
    expect(changes()).toBe(changesBefore);
    expect(suite.db.all(sql`select id from change_log where id = 'ic1'`)).toEqual([{ id: "ic1" }]);
    expect(suite.db.all(sql`select id from invoice_pdf_downloads`)).toEqual([]);
  });

  for (const [venueLocale, language] of [
    ["es-ES", "es"],
    ["en-GB", "en"],
  ] as const) {
    it(`writes the README in the venue's language (${venueLocale})`, async () => {
      const text = await readme(
        await downloadFirst("12345678Z", fixture.venue.adminDashboard, { venueLocale }),
      );
      expect(text.split("\n")[0]).toBe(
        PERSONAL_DATA_README_WORDS[language].title.replace("{venue}", "Tarjetas SL"),
      );
    });
  }

  it("writes the README in the venue's language, not the administrator's saved one", async () => {
    const text = await readme(
      await downloadFirst("12345678Z", fixture.people.otherAdminDashboard, {
        venueLocale: "en-GB",
      }),
    );
    expect(text.split("\n")[0]).toBe(
      PERSONAL_DATA_README_WORDS.en.title.replace("{venue}", "Tarjetas SL"),
    );
  });

  it("checks the permission again after the PDFs, and sends nothing to a demoted admin", async () => {
    const admin = await ownAdmin();
    const render = async () => {
      await withTransaction(suite.db, async (tx) => {
        await setBuiltInRoleForTest(tx, admin.id, "manager");
      });
      return stubPdf();
    };
    await refused(await downloadFirst("12345678Z", admin.cookie, { render }), 403, notPermitted);
  });

  it("checks again after the PDFs, and sends nothing to an admin disabled meanwhile", async () => {
    const admin = await ownAdmin();
    const render = async () => {
      await withTransaction(suite.db, async (tx) => {
        await tx
          .update(persons)
          .set(withFoldedPersonChanges({ status: "suspended" }))
          .where(eq(persons.id, admin.id));
      });
      return stubPdf();
    };
    await refused(await downloadFirst("12345678Z", admin.cookie, { render }), 403, {
      code: "person.suspended",
      params: { personId: admin.id },
    });
  });

  it("checks again after the PDFs, and sends nothing once the session has ended", async () => {
    const admin = await ownAdmin();
    const render = async () => {
      await withTransaction(suite.db, (tx) => endManagementSession(tx, admin.token, "signed_out"));
      return stubPdf();
    };
    await refused(await downloadFirst("12345678Z", admin.cookie, { render }), 401, sessionRequired);
  });

  it("checks again once the ZIP is built, and sends nothing once the session ended while zipping", async () => {
    const admin = await ownAdmin();
    duringZip.run = () =>
      withTransaction(suite.db, (tx) => endManagementSession(tx, admin.token, "signed_out"));
    await refused(await downloadFirst("12345678Z", admin.cookie), 401, sessionRequired);
  });
});

describe("foreign identity query", () => {
  it.each(ROUTES)("refuses malformed identity metadata at %s", async (route) => {
    for (const query of [
      "taxId=Ab-09&identifierType=passport",
      "taxId=Ab-09&identifierCountryCode=FR",
      "taxId=Ab-09&identifierType=unknown&identifierCountryCode=FR",
      "taxId=Ab-09&identifierType=passport&identifierCountryCode=ZZ",
      "taxId=%20%20&identifierType=passport&identifierCountryCode=FR",
      "taxId=Ab-09&identifierType=passport&identifierType=passport&identifierCountryCode=FR",
      "taxId=Ab-09&identifierType=passport&identifierCountryCode=FR&identifierCountryCode=FR",
    ]) {
      await refused(
        route === SEARCH
          ? await lookup("Ab-09", undefined, "?" + query)
          : await postDownload({ text: "Ab-09", groupId: "x" }, undefined, {}, "?" + query),
        400,
        {
          code: "management.request_invalid",
          params: { field: "query" },
        },
      );
    }
  });
  it("looks up the whole foreign number without requiring issuer metadata", async () => {
    const response = await lookup(" Ab-09 /xy ");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ customers: [] });
  });
});

it("refuses malformed input after permission without echoing it", async () => {
  const email = "guest@example.org";
  await refused(await lookup("", "", "", { onMirror: () => true }), 403, {
    code: "node.read_only",
    params: {},
  });
  await refused(await lookup("", ""), 401, sessionRequired);
  await refused(await lookup([email], fixture.people.managerDashboard), 403, notPermitted);
  for (const value of [
    " ",
    "a b",
    {},
    email + ", other@example.org",
    [email],
    { email },
    " ".repeat(4096) + email,
  ]) {
    await refused(await lookup(value), 400, {
      code: "management.request_invalid",
      params: { field: "taxId" },
    });
  }
  await refused(await lookup(email, undefined, "?extra=1"), 400, {
    code: "management.request_invalid",
    params: { field: "query" },
  });
  expect(JSON.stringify(logger.mock.calls)).not.toContain(email);
});

it("refuses an oversized lookup after checking the session and permission", async () => {
  const request = (cookie: string) =>
    mounted({}).request(SEARCH, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "content-length": "4098" },
      body: JSON.stringify("x".repeat(4096)),
    });
  await refused(await request(""), 401, sessionRequired);
  await refused(await request(fixture.people.managerDashboard), 403, notPermitted);
  expect((await request(fixture.venue.adminDashboard)).status).toBe(400);
});

it("keeps a resend apart from the named customer and counts recipients, not attempts", async () => {
  const { j1 } = fixture.sales;
  const add = async (generation: number, recipient: string) => {
    await suite.db.insert(invoiceDeliveries).values({
      saleId: j1,
      requestKey: "copy-" + generation,
      generation,
      recipient,
      medium: "email",
      personId: fixture.venue.operatorId,
      designation: generation === 4 ? "original" : "duplicate",
      madeByRetry: generation === 4,
      ...(generation === 3
        ? { status: "sent", completedAt: sentAt, reportedAt: sentAt, reportedOutcome: "sent" }
        : { status: "failed" }),
    });
  };
  const sentAt = "2026-01-17T10:00:00.000Z";
  const email = "copy1@copies.test";
  await add(3, email);
  await add(4, email);
  expect.soft(await (await lookup("copy1@")).json()).toEqual({
    customers: [
      {
        groupId: expect.any(String),
        email,
        invoices: [],
        receipts: [
          {
            saleId: j1,
            invoice: "FF/1",
            status: "sent",
            sentAt,
            issueDay: "2026-01-15",
            issuedAt: expect.any(String),
            total: "48.35",
            fullInvoice: true,
          },
        ],
      },
    ],
  });
  expect(await (await lookup("12345678Z")).json()).toMatchObject({
    customers: [
      {
        receipts: [
          expect.objectContaining({ saleId: fixture.sales.j2 }),
          expect.objectContaining({ saleId: fixture.sales.j2 }),
          expect.objectContaining({ saleId: j1, email: "jordi@example.test" }),
        ],
      },
    ],
  });
  for (let i = 2; i <= 50; i++) await add(i + 3, "copy" + i + "@copies.test");
  expect
    .soft(((await (await lookup("copies")).json()) as { customers: unknown[] }).customers)
    .toHaveLength(50);
  await add(54, "copy51@copies.test");
  const copies = (await (await lookup("copies")).json()) as {
    customers: unknown[];
    nextPage: number;
  };
  expect(copies.customers).toHaveLength(50);
  expect(copies.nextPage).toBeGreaterThan(0);
  expect(await (await lookup({ text: "copies", page: copies.nextPage })).json()).toMatchObject({
    customers: [{ email: "copy1@copies.test" }],
  });
  await add(55, "jordi@example.test");
  for (let i = 1; i <= 49; i++) await add(55 + i, i + "jordi@example.test");
  const named = (await (await lookup("jordi@example.test")).json()) as { customers: unknown[] };
  expect(named.customers).toHaveLength(50);
});

it("pages a whole address across receipt downloads and pages partial addresses separately", async () => {
  const db = suite.db;
  const [template] = await db.select().from(sales).where(eq(sales.id, fixture.sales.s1));
  const text = "regular@site.test";
  for (let i = 0; i < 52; i++) {
    const saleId = "frequent-" + i;
    await db
      .insert(sales)
      .values({ ...template!, id: saleId, workingOrderId: null, invoiceNumber: 910000 + i });
    await db.insert(invoiceDeliveries).values({
      saleId,
      personId: fixture.venue.operatorId,
      recipient: i === 0 ? "other" + text : text,
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, i === 51 ? 0 : i)).toISOString(),
      generation: 1,
      requestKey: saleId,
      medium: "email",
      designation: "original",
      status: "failed",
    });
  }
  const partial = (await (await lookup("regular@site")).json()) as { nextPage: number };
  expect(partial.nextPage).toBeGreaterThan(0);
  expect(
    await (await lookup({ text: "regular@site", page: partial.nextPage })).json(),
  ).toMatchObject({
    customers: [{ email: text }, { email: "other" + text }],
  });
  const first = (await (await lookup(text.toUpperCase())).json()) as {
    customers: { email: string; groupId: string }[];
    nextPage: number;
  };
  expect(first.nextPage).toBeGreaterThan(1);
  expect(first.customers.slice(0, 2)).toMatchObject([
    { receipts: [{ saleId: "frequent-50" }] },
    { receipts: [{ saleId: "frequent-49" }] },
  ]);
  expect(first.customers.map((row) => row.email)).toEqual(Array(50).fill(text));
  await db.insert(invoiceDeliveries).values({
    saleId: fixture.sales.s1,
    personId: fixture.venue.operatorId,
    recipient: text,
    createdAt: "2026-12-02T00:00:00.000Z",
    generation: 100,
    requestKey: "later",
    medium: "email",
    designation: "duplicate",
    status: "failed",
  });
  const last = (await (await lookup({ text, page: first.nextPage })).json()) as {
    customers: { email: string; groupId: string }[];
  };
  expect(last).toEqual({
    customers: [
      expect.objectContaining({
        email: text,
        receipts: [expect.objectContaining({ saleId: "frequent-1" })],
      }),
    ],
  });
  const zip = await postDownload({ text, groupId: last.customers[0]!.groupId });
  expect(zip.status).toBe(200);
  const contents = strFromU8(unzipSync(new Uint8Array(await zip.arrayBuffer()))["customer.json"]!);
  expect(JSON.parse(contents)).toMatchObject({
    email: text,
    receipts: [{ saleId: "frequent-1" }],
  });
  expect(contents).not.toContain("frequent-51");
});

it("cuts pages by index row and keeps linked invoices and receipt attempts together", async () => {
  const db = suite.db;
  const text = "boundary@site.test";
  const [named] = await db.select().from(sales).where(eq(sales.id, fixture.sales.j1));
  const [receipt] = await db.select().from(sales).where(eq(sales.id, fixture.sales.s1));
  const deliver = (saleId: string, createdAt: string, generation = 1) =>
    db.insert(invoiceDeliveries).values({
      saleId,
      personId: fixture.venue.operatorId,
      recipient: text,
      createdAt,
      generation,
      requestKey: saleId + "-" + generation,
      medium: "email",
      designation: generation === 1 ? "original" : "duplicate",
      status: "failed",
    });
  for (let i = 0; i < 53; i++) {
    const id = "boundary-" + i;
    const issuedAt = new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString();
    await db.insert(sales).values({
      ...(i === 0 || i === 52 ? named! : receipt!),
      id,
      issuedAt,
      workingOrderId: null,
      invoiceNumber: 920000 + i,
    });
    if (i !== 52) await deliver(id, issuedAt);
    if (i === 2) {
      await deliver("boundary-1", "2026-12-01T00:53:00.000Z", 2);
      expect
        .soft(await (await lookup(text)).json())
        .toMatchObject({ customers: { 0: { receipts: [{ saleId: "boundary-1" }] } } });
    }
  }
  const first = (await (await lookup(text)).json()) as { customers: unknown[]; nextPage: number };
  expect(first.customers.slice(0, 3)).toMatchObject([
    { receipts: [{ saleId: "boundary-51" }] },
    { receipts: [{ saleId: "boundary-50" }] },
    { receipts: [{ saleId: "boundary-49" }] },
  ]);
  const last = (await (await lookup({ text, page: first.nextPage })).json()) as {
    customers: unknown[];
  };
  expect(last.customers).toMatchObject([
    { receipts: [{ saleId: "boundary-1" }] },
    { invoices: { 0: { saleId: "boundary-52" } } },
  ]);
});

it("finds and exports a retained booking by name or spaced phone after Bookings is disabled", async () => {
  const { db } = suite;
  const visit = {
    bookingDate: "2020-05-04",
    bookingTime: "21:30",
    partySize: 3,
    status: "completed" as const,
  };
  const contact = { contactName: "Morgan Reed", contactPhone: "600 111 222" };
  await db.insert(bookings).values({
    ...visit,
    ...contact,
    id: "guest-visit",
    createdBy: fixture.venue.operatorId,
    notes: "Private",
  });
  await writeModuleConfig(db, { overrides: new Map([["bookings", false]]) }, null);
  const expected = {
    name: contact.contactName,
    phone: contact.contactPhone,
    bookings: [visit],
    invoices: [],
  };
  const text = "600 111";
  const result = (await (await lookup(text)).json()) as { customers: { groupId: string }[] };
  expect.soft(result.customers).toEqual([{ ...expected, groupId: expect.any(String) }]);
  expect(await (await lookup("morgan")).json()).toEqual({
    customers: [{ ...expected, groupId: expect.any(String) }],
  });
  expect.soft(await (await lookup("(600) 11-1.222")).json()).toEqual(result);
  const request = { text, groupId: result.customers[0]!.groupId };
  const zip = await postDownload(request, fixture.venue.adminDashboard, { venueLocale: "en-GB" });
  expect(zip.status).toBe(200);
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  expect(JSON.parse(strFromU8(files["customer.json"]!))).toEqual({
    ...expected,
    staffNotes: "Private",
  });
  const guide = strFromU8(files["README.txt"]!);
  expect(guide).toMatch(/customer.json: .*booking/);
  expect(guide).toContain("notes written by staff");
  expect(guide).toMatch(/The venue recorded .*booking/);
  await db.update(bookings).set({ contactPhone: null }).where(eq(bookings.id, "guest-visit"));
  expect((await postDownload(request)).status).toBe(404);
});

it("pages 51 separate bookings by name and phone and downloads only the last match", async () => {
  for (let i = 0; i < 51; i++) {
    await suite.db.insert(bookings).values({
      id: "visit-" + i,
      bookingDate: "2020-05-04",
      bookingTime: "21:30",
      partySize: 3,
      status: "completed",
      contactName: "Taylor Finch",
      contactPhone: "699 888 777",
      createdBy: fixture.venue.operatorId,
      notes: "Visit " + i,
    });
  }
  for (const text of ["Taylor Finch", "Finch", "699888777", "888 77"]) {
    const first = (await (await lookup(text)).json()) as { customers: unknown[]; nextPage: number };
    expect(first.customers).toHaveLength(50);
    expect(first.nextPage).toBeGreaterThan(0);
    const last = (await (await lookup({ text, page: first.nextPage })).json()) as {
      customers: { groupId: string }[];
    };
    expect(last.customers).toHaveLength(1);
    const zip = await postDownload({ text, groupId: last.customers[0]!.groupId });
    expect(zip.status).toBe(200);
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(JSON.parse(strFromU8(files["customer.json"]!))).toMatchObject({
      staffNotes: "Visit 0",
      bookings: [{ partySize: 3 }],
    });
  }
});
