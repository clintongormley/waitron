import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";
import { Hono } from "hono";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { sales, withFoldedPersonChanges, withTransaction } from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  dashboardSessions,
  endManagementSession,
  hashSessionToken,
  persons,
  registerModulePermissions,
  startManagementSession,
} from "@waitron/identity";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { jsonFile } from "@waitron/module";
import { savePrivacyContact } from "@waitron/provisioning";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { mountCustomerCopyApi, type CustomerCopyDeps } from "./customer-copy-api.js";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { ALL_MODULE_PERMISSIONS, ALL_MODULES } from "./modules.js";
import { customerCopyReadme } from "./personal-data-readme.js";
import { CUSTOMER_SEARCH_VENUE, guestOf } from "./testing/customer-search.js";
import {
  expectedJordiFile,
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
let jordi: string[];
const suite = useVenueDb({
  ...CUSTOMER_SEARCH_VENUE,
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    fixture = await provisionInvoiceCustomerVenue(db);
    const { j1, j2, j3 } = fixture.sales;
    jordi = await Promise.all([j1, j2, j3].map(visitOf));
  },
});

const logger = vi.fn();
// 00:30 on 27 October in the venue's Europe/Madrid, still 26 October in UTC: a download dated
// by any zone but the venue's gets the wrong day.
const at = new Date("2026-10-26T23:30:00Z");
const VENUE_DATE = "2026-10-27";
const stubPdf = () => Promise.resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46]));

/** The id Find a customer lists a sale's bill under. */
async function visitOf(saleId: string): Promise<string> {
  const [sale] = await fixture.venue.db
    .select({ visit: sales.workingOrderId })
    .from(sales)
    .where(eq(sales.id, saleId));
  return sale!.visit!;
}

function ask(
  visitIds: string[],
  patch: Partial<CustomerCopyDeps> = {},
  cookie = fixture.venue.adminDashboard,
) {
  const app = new Hono();
  mountCustomerCopyApi(
    app,
    {
      db: suite.db,
      backend: fixture.venue.backend,
      tradingContext: fixture.venue.cfg,
      venueLocale: "es-ES",
      now: () => at,
      onMirror: () => false,
      visits: { modules: ALL_MODULES, core: { describeAdvances: async () => [] } },
      ...patch,
    },
    logger,
  );
  return app.request("/management-api/customers/copy", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ visitIds }),
  });
}

async function unzipped(response: Response): Promise<Record<string, Uint8Array>> {
  expect(response.status, await response.clone().text()).toBe(200);
  return unzipSync(new Uint8Array(await response.arrayBuffer()));
}
const readmeOf = async (response: Response) => strFromU8((await unzipped(response))["README.txt"]!);

async function refused(response: Response, status: number, error: unknown) {
  expect(response.status).toBe(status);
  expect(response.headers.get("content-disposition")).toBeNull();
  expect(await response.json()).toEqual({ error });
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  const loading = getDocument({ data: Uint8Array.from(bytes), useSystemFonts: false });
  const pdf = await loading.promise;
  try {
    const parts: string[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const content = await (await pdf.getPage(number)).getTextContent();
      for (const item of content.items) if ("str" in item) parts.push(item.str);
    }
    return parts.join(" ");
  } finally {
    await loading.destroy();
  }
}

/** A bill of its own with a full invoice like Jordi's first. With `shared`, the bill also names a
 * guest, so by itself it does not say whom it is for. */
async function visitInvoicedAs(
  values: Partial<typeof sales.$inferInsert>,
  { shared }: { shared: boolean },
): Promise<string> {
  const [template] = await suite.db.select().from(sales).where(eq(sales.id, fixture.sales.j1));
  invoiceNumber += 1;
  return withTransaction(suite.db, async (tx) => {
    const { id } = await seedWorkingOrder(tx, { status: "open" });
    if (shared) await guestOf(tx, id, "Marta Ruiz", "marta@example.org");
    await tx
      .insert(sales)
      .values({ ...template!, id: randomUUID(), invoiceNumber, workingOrderId: id, ...values });
    return id;
  });
}
let invoiceNumber = 920_000;

beforeAll(() => registerModulePermissions(ALL_MODULE_PERMISSIONS));
beforeEach(() => logger.mockClear());

describe("a copy of a customer's full invoices", () => {
  it("sends Jordi's README, invoices.json and three PDFs, named for his newest invoice", async () => {
    const response = await ask(jordi);
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="jordi-puig-electrician-${VENUE_DATE}.zip"`,
    );
    const files = await unzipped(response);
    const names = [
      "customer.json",
      "invoices.json",
      "invoices/FF-1.pdf",
      "invoices/FF-3.pdf",
      "invoices/FF-6.pdf",
    ];
    expect(Object.keys(files).sort()).toEqual(["README.txt", ...names]);
    const expected = await expectedJordiFile(fixture);
    expect(strFromU8(files["invoices.json"]!)).toBe(jsonFile("invoices.json", expected).content);
    expect(strFromU8(files["README.txt"]!)).toBe(
      customerCopyReadme({
        language: "es",
        venue: "Tarjetas SL",
        customer: "Jordi Puig Electrician",
        date: VENUE_DATE,
        files: names,
        anyStaffNotes: false,
        anyTaxRecord: expected.invoices.some((invoice) => invoice.taxRecord),
        anyEmail: true,
        leftOut: false,
      }),
    );
  });

  it.each([
    ["en-GB", "Your data held by Tarjetas SL"],
    ["ca-ES", "Les teves dades"],
    ["ca-ES-valencia", "Les teues dades"],
    ["gl-ES", "Os teus datos"],
  ])(
    "writes the README in the venue's %s, not the administrator's own",
    async (venueLocale, title) => {
      const other = fixture.people.otherAdminDashboard;
      const readme = await readmeOf(await ask(jordi, { venueLocale, render: stubPdf }, other));
      expect(readme.split("\n")[0]).toContain(title);
    },
  );

  it("ends the README with the venue's saved privacy page, and names none once it is cleared", async () => {
    const page = "https://example.com/privacy";
    const store = (privacyNoticeUrl: string | null) =>
      withTransaction(suite.db, (tx) => savePrivacyContact(tx, { privacyNoticeUrl }, null));
    onTestFinished(async () => {
      await store(null);
    });
    const readme = async () => readmeOf(await ask(jordi, { render: stubPdf }));
    await store(page);
    expect((await readme()).trimEnd().endsWith(page)).toBe(true);
    await store(null);
    expect(await readme()).not.toContain("https://");
  });

  it("answers an opaque 500 and no file when one invoice cannot be read", async () => {
    const { j2 } = fixture.sales;
    const readDocument: typeof readReceiptEmailDocument = async (backend, tx, cfg, saleId) => {
      if (saleId === j2) throw new AppError("invoice_delivery.not_found", {});
      return readReceiptEmailDocument(backend, tx, cfg, saleId);
    };
    await refused(await ask(jordi, { readDocument }), 500, { code: "server.internal" });
    expect(logger.mock.calls).toEqual([
      ["error", "invoice_customer.pdf_failed", { saleId: j2 }],
      ["error", "personal_data.failed", { errorCode: "unknown", requestId: undefined }],
    ]);
  });

  it("holds no staff member's id or name and no session secret, in any file's text", async () => {
    const files = await unzipped(await ask(jordi));
    const texts = await Promise.all(
      Object.entries(files).map(([name, bytes]) =>
        name.endsWith(".pdf") ? pdfText(bytes) : strFromU8(bytes),
      ),
    );
    expect(texts.filter((text) => text.includes("Jordi Puig"))).toHaveLength(5);
    const { venue, people } = fixture;
    const token = venue.adminDashboard.slice(`${MANAGEMENT_COOKIE}=`.length);
    for (const text of texts) {
      for (const value of [
        venue.operatorId,
        venue.adminId,
        venue.supervisorId,
        people.otherAdminId,
        people.managerId,
        token,
        hashSessionToken(token),
      ])
        expect(text).not.toContain(value);
      expect(text).not.toMatch(/\b(?:Anna|Administrator|Sophia|Otto|Mia)\b/u);
    }
  });

  it("changes no row, not the administrator's last-seen time nor a waiting change", async () => {
    const admin = await ownAdmin();
    const session = eq(dashboardSessions.tokenHash, hashSessionToken(admin.token));
    const lastSeenAt = new Date(Date.now() - 5 * 60_000).toISOString();
    suite.db.update(dashboardSessions).set({ lastSeenAt }).where(session).run();
    suite.db.run(
      sql`insert into change_log (id, payload) values ('ic1', '{"resource":"zz","id":"1"}')`,
    );
    const changes = () => suite.db.all<{ n: number }>(sql`select total_changes() as n`)[0]!.n;
    const before = changes();
    await unzipped(await ask(jordi, { render: stubPdf }, admin.cookie));
    expect(changes()).toBe(before);
    expect(suite.db.select().from(dashboardSessions).where(session).get()!.lastSeenAt).toBe(
      lastSeenAt,
    );
    expect(suite.db.all(sql`select id from change_log where id = 'ic1'`)).toEqual([{ id: "ic1" }]);
    expect(suite.db.all(sql`select id from invoice_pdf_downloads`)).toEqual([]);
  });
});

describe("whose invoice it is", () => {
  it("takes one tax number spelled two ways for one person, and another number for another", async () => {
    const spelled = await visitInvoicedAs(
      { counterpartyTaxId: "es 12.345.678-z" },
      { shared: true },
    );
    const other = await visitInvoicedAs({ counterpartyTaxId: "X1234567L" }, { shared: true });
    const files = await unzipped(await ask([...jordi, spelled, other], { render: stubPdf }));
    const { invoices } = JSON.parse(strFromU8(files["invoices.json"]!)) as {
      invoices: { taxId: string }[];
    };
    expect(invoices.map(({ taxId }) => taxId).sort()).toEqual([
      "12345678Z",
      "12345678Z",
      "12345678Z",
      "es 12.345.678-z",
    ]);
  });

  it("holds the exact foreign identity and raw address in JSON and a real PDF, and not the same number of another country", async () => {
    const foreign = {
      counterpartyTaxId: " Ab-09 /xy ",
      counterpartyIdentifierType: "passport" as const,
      counterpartyIdentifierCountryCode: "FR",
      counterpartyCountryCode: "ES",
      counterpartyAddress: " Saved, raw historical address ",
    };
    const french = await visitInvoicedAs(foreign, { shared: false });
    const british = await visitInvoicedAs(
      { ...foreign, counterpartyIdentifierCountryCode: "GB" },
      { shared: true },
    );
    const files = await unzipped(await ask([french, british]));
    const { invoices } = JSON.parse(strFromU8(files["invoices.json"]!)) as {
      invoices: { pdf: string }[];
    };
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({
      taxId: " Ab-09 /xy ",
      identifierType: "passport",
      identifierCountryCode: "FR",
      countryCode: "ES",
      address: " Saved, raw historical address ",
    });
    const text = await pdfText(files[invoices[0]!.pdf]!);
    expect(text).toContain("Ab-09 /xy");
    expect(text).toContain("Saved, raw historical address");
  });
});

/** An administrator of the case's own, so changing them leaves the shared people alone. */
const ownAdmin = () =>
  withTransaction(suite.db, async (tx) => {
    const [person] = await seedPersons(tx, { displayName: `Case ${randomUUID()}`, role: "admin" });
    const { token } = await startManagementSession(tx, {
      method: "password",
      personId: person!.id,
    });
    return { id: person!.id, token, cookie: `${MANAGEMENT_COOKIE}=${token}` };
  });
type Admin = Awaited<ReturnType<typeof ownAdmin>>;

describe("an administrator who may no longer have the file", () => {
  const demote = ({ id }: Admin) =>
    withTransaction(suite.db, (tx) => setBuiltInRoleForTest(tx, id, "manager"));
  const disable = async ({ id }: Admin) => {
    suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "suspended" }))
      .where(eq(persons.id, id))
      .run();
  };
  const signOut = ({ token }: Admin) =>
    withTransaction(suite.db, (tx) => endManagementSession(tx, token, "signed_out"));

  it.each([
    [
      "demoted",
      demote,
      403,
      () => ({
        code: "authorization.not_permitted",
        params: { permission: "personal_data.export" },
      }),
    ],
    [
      "disabled",
      disable,
      403,
      (id: string) => ({ code: "person.suspended", params: { personId: id } }),
    ],
    ["signed out", signOut, 401, () => ({ code: "management_session.required", params: {} })],
  ] as const)(
    "gets nothing once %s: before asking, while the PDFs are made, or while the ZIP is",
    async (_what, change, code, error) => {
      const render = vi.fn(stubPdf);
      const before = await ownAdmin();
      await change(before);
      await refused(await ask(jordi, { render }, before.cookie), code, error(before.id));
      expect(render).not.toHaveBeenCalled();

      const making = await ownAdmin();
      const changing = async () => {
        await change(making);
        return stubPdf();
      };
      await refused(await ask(jordi, { render: changing }, making.cookie), code, error(making.id));

      const zipping = await ownAdmin();
      duringZip.run = () => change(zipping);
      await refused(await ask(jordi, { render }, zipping.cookie), code, error(zipping.id));
    },
  );

  it("and nobody gets one from a spare box, whoever asks", async () => {
    const answer = await ask(jordi, { onMirror: () => true }, "none=1");
    await refused(answer, 403, { code: "node.read_only", params: {} });
  });
});
