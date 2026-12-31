import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { sales, withFoldedPersonChanges, withTransaction } from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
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
import type { CustomerCopyDeps } from "./customer-copy-api.js";
import { ALL_MODULE_PERMISSIONS } from "./modules.js";
import { customerCopyReadme } from "./personal-data-readme.js";
import { askCopy, copyLog, leftOutOf, refused, rowsFor, textsOf } from "./testing/customer-copy.js";
import { changeGuest, CUSTOMER_SEARCH_VENUE, guestOf } from "./testing/customer-search.js";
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
/** Jordi's three invoices by his tax number, and the two addresses they went to. */
let jordi: { id: string; name: string | null; detail: string }[];
const suite = useVenueDb({
  ...CUSTOMER_SEARCH_VENUE,
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    fixture = await provisionInvoiceCustomerVenue(db);
    const { j1, j2, j3 } = fixture.sales;
    const rows = await db.select().from(sales);
    jordi = [j1, j2, j3].map((id) => {
      const sale = rows.find((row) => row.id === id)!;
      return { id: sale.workingOrderId!, name: sale.counterpartyLegalName!, detail: "12345678Z" };
    });
    const [first, second] = jordi;
    jordi.push({ ...first!, name: null, detail: "jordi@example.test" });
    jordi.push({ ...second!, name: null, detail: "invoices@jordi.example.test" });
  },
});

// 00:30 on 27 October in the venue's Europe/Madrid, still 26 October in UTC: a download dated
// by any zone but the venue's gets the wrong day.
const at = new Date("2026-10-26T23:30:00Z");
const VENUE_DATE = "2026-10-27";
const stubPdf = () => Promise.resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46]));

const ask = (visits: unknown, patch: Partial<CustomerCopyDeps> = {}, cookie?: string) =>
  askCopy(fixture.venue, visits, { venueLocale: "es-ES", now: () => at, ...patch }, cookie);

const guest = { name: "Marcy Reed", detail: "marcy@example.org" };

/** The row of a bill of its own with a full invoice like Jordi's first and Marcy as its guest, the
 * row showing her. */
async function sharedInvoicedAs(values: Partial<typeof sales.$inferInsert>) {
  const [template] = await suite.db.select().from(sales).where(eq(sales.id, fixture.sales.j1));
  invoiceNumber += 1;
  return withTransaction(suite.db, async (tx) => {
    const { id } = await seedWorkingOrder(tx, { status: "open" });
    await guestOf(tx, id, guest.name, guest.detail);
    await tx
      .insert(sales)
      .values({ ...template!, id: randomUUID(), invoiceNumber, workingOrderId: id, ...values });
    return { id, ...guest };
  });
}
let invoiceNumber = 920_000;

beforeAll(() => registerModulePermissions(ALL_MODULE_PERMISSIONS));
beforeEach(() => copyLog.mockClear());

describe("a copy of a customer's full invoices", () => {
  it("sends Jordi's README, invoices.json and three PDFs, in the venue's language, with no staff member's id or name and no session secret", async () => {
    const { venue, people } = fixture;
    const privacyNoticeUrl = "https://example.com/privacy";
    const store = (url: string | null) =>
      withTransaction(suite.db, (tx) => savePrivacyContact(tx, { privacyNoticeUrl: url }, null));
    onTestFinished(async () => {
      await store(null);
    });
    await store(privacyNoticeUrl);
    const response = await ask(jordi, { venueLocale: "gl-ES" }, people.otherAdminDashboard);
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="jordi-puig-electrician-${VENUE_DATE}.zip"`,
    );
    const texts = await textsOf(response);
    const pdfs = ["invoices/FF-1.pdf", "invoices/FF-3.pdf", "invoices/FF-6.pdf"];
    const names = ["customer.json", "invoices.json", ...pdfs];
    expect(Object.keys(texts).sort()).toEqual(["README.txt", ...names]);
    const expected = await expectedJordiFile(fixture);
    expect(texts["invoices.json"]).toBe(jsonFile("invoices.json", expected).content);
    expect(texts["README.txt"]).toBe(
      customerCopyReadme({
        language: "gl-ES",
        venue: "Cards SL",
        customer: "Jordi Puig Electrician",
        date: VENUE_DATE,
        privacyNoticeUrl,
        files: names,
        anyBookingNotes: false,
        anyAllergens: false,
        anyAsks: false,
        anyTaxRecord: expected.invoices.some((invoice) => invoice.taxRecord),
        anyEmail: true,
        leftOut: false,
      }),
    );
    await store(null);
    const changes = () => suite.db.all<{ n: number }>(sql`select total_changes() as n`)[0]!.n;
    const before = changes();
    const again = await textsOf(await ask(jordi));
    expect(changes(), "rows changed").toBe(before);
    expect(again["README.txt"]).not.toContain("https://");
    const all = Object.values(texts);
    expect(all.filter((text) => text.includes("Jordi Puig"))).toHaveLength(5);
    const token = people.otherAdminDashboard.slice(`${MANAGEMENT_COOKIE}=`.length);
    const ids = [venue.operatorId, venue.adminId, venue.supervisorId, people.otherAdminId];
    for (const text of all) {
      for (const value of [...ids, people.managerId, token, hashSessionToken(token)])
        expect(text).not.toContain(value);
      expect(text).not.toMatch(/\b(?:Anna|Administrator|Sophia|Otto|Mia)\b/u);
    }
  });

  it("answers an opaque 500, no file and nobody's detail in the log when one invoice cannot be made", async () => {
    const render = () => Promise.reject(new Error("no font for jordi@example.test"));
    await refused(await ask(jordi, { render }), 500, "server.internal");
    expect(copyLog.mock.calls).toEqual([
      ["error", "invoice_customer.pdf_failed", { saleId: fixture.sales.j1 }],
      ["error", "personal_data.failed", { errorCode: "unknown", requestId: undefined }],
    ]);
  });
});

describe("whose invoice it is", () => {
  const invoicesIn = (texts: Record<string, string>) =>
    JSON.parse(texts["invoices.json"]!).invoices as { taxId: string; pdf: string }[];

  it("takes one tax number spelled two ways for one person, and another number for another", async () => {
    const spelled = await sharedInvoicedAs({ counterpartyTaxId: "es 12.345.678-z" });
    const other = await sharedInvoicedAs({ counterpartyTaxId: "X1234567L" });
    const response = await ask([...jordi, spelled, other]);
    expect(leftOutOf(response)).toEqual({ details: ["X1234567L"], count: 1 });
    const taxIds = invoicesIn(await textsOf(response)).map(({ taxId }) => taxId);
    expect(taxIds.sort()).toEqual(["12345678Z", "12345678Z", "12345678Z", "es 12.345.678-z"]);
  });

  it("is not in the file of a guest found by name and the first digits of the invoice's number", async () => {
    const { id } = await sharedInvoicedAs({ invoiceNumber: 1234 });
    const [name, detail] = ["Rose Fox", "rose@example.org"];
    await changeGuest(suite.db, id, { name, email: detail });
    const rows = await rowsFor(fixture.venue, "rose 12");
    expect.soft(rows).toEqual([{ id, name, detail }]);
    const texts = await textsOf(await ask(rows));
    expect(Object.keys(texts).sort()).toEqual(["README.txt", "customer.json"]);
    expect(texts["customer.json"]).toContain(name);
  });

  it("holds the exact foreign identity and raw address in JSON and a real PDF, and not the same number of another country", async () => {
    const taxId = " Ab-09 /xy ";
    const foreign = {
      counterpartyTaxId: taxId,
      counterpartyIdentifierType: "passport" as const,
      counterpartyIdentifierCountryCode: "FR",
      counterpartyAddress: " Saved, raw historical address ",
    };
    const french = await sharedInvoicedAs(foreign);
    const british = await sharedInvoicedAs({ ...foreign, counterpartyIdentifierCountryCode: "GB" });
    const row = { ...french, name: "Jordi Puig", detail: taxId };
    const texts = await textsOf(await ask([row, british]));
    const [invoice, ...more] = invoicesIn(texts);
    expect(more).toEqual([]);
    expect(invoice).toMatchObject({
      taxId,
      identifierType: "passport",
      identifierCountryCode: "FR",
      address: " Saved, raw historical address ",
    });
    expect(texts[invoice!.pdf]).toContain("Ab-09 /xy");
    expect(texts[invoice!.pdf]).toContain("Saved, raw historical address");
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

  const notPermitted = { permission: "personal_data.export" };
  it.each([
    ["demoted", demote, 403, "authorization.not_permitted", () => notPermitted],
    ["disabled", disable, 403, "person.suspended", (personId: string) => ({ personId })],
    ["signed out", signOut, 401, "management_session.required", () => ({})],
  ] as const)(
    "gets nothing once %s: before asking, while the PDFs are made, or while the ZIP is",
    async (_what, change, status, code, params) => {
      const render = vi.fn(stubPdf);
      const before = await ownAdmin();
      await change(before);
      for (const visits of [jordi, "no"]) {
        const asked = await ask(visits, { render }, before.cookie);
        await refused(asked, status, code, params(before.id));
      }
      expect(render).not.toHaveBeenCalled();

      const making = await ownAdmin();
      const changing = async () => {
        await change(making);
        return stubPdf();
      };
      const made = await ask(jordi, { render: changing }, making.cookie);
      await refused(made, status, code, params(making.id));

      const zipping = await ownAdmin();
      duringZip.run = () => change(zipping);
      const zipped = await ask(jordi, { render }, zipping.cookie);
      await refused(zipped, status, code, params(zipping.id));
    },
  );
});
