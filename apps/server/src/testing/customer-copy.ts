import { strFromU8, unzipSync } from "fflate";
import { Hono } from "hono";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, onTestFinished, vi, type Mock } from "vitest";
import { BOOKINGS_CUSTOMERS } from "@waitron/bookings";
import { bookingAdvanceServices } from "../booking-advance.js";
import { mountCustomerCopyApi, type CustomerCopyDeps } from "../customer-copy-api.js";
import { mountCustomerFindApi } from "../customer-find-api.js";
import type { FoundPage } from "../customer-find-api-rows.js";
import type { Logger } from "../logger.js";
import { send } from "./bill-venue.js";
import { readyList } from "./customer-search.js";
import type { OrderVenue } from "./order-venue.js";
import { testTradingAdmission } from "./trading-admission.js";

export const copyLog: Mock<Logger> = vi.fn();

const bookingsOf = ({ db, cfg, backend, clock }: OrderVenue) => ({
  customerBookings: BOOKINGS_CUSTOMERS,
  bookingAdvances: bookingAdvanceServices(cfg, {
    db,
    admission: testTradingAdmission(),
    backend,
    clock,
  }),
});

/** What the Dashboard sends for each row Find a customer answers `text` with. */
export async function rowsFor(venue: OrderVenue, text: string) {
  const { db, cfg } = venue;
  const { list, hits } = await readyList(db);
  const app = new Hono();
  const customerSearch = { ...list, find: hits };
  mountCustomerFindApi(app, { db, cfg, customerSearch, ...bookingsOf(venue) }, copyLog);
  const path = "/management-api/customers/find";
  const { json } = await send(app, venue.adminDashboard, "POST", path, { text });
  return (json as unknown as FoundPage).rows.map(({ id, person }) => ({
    id,
    ...(person ?? { name: null, detail: null }),
  }));
}

export function askCopy(
  venue: OrderVenue,
  visits: unknown,
  patch: Partial<CustomerCopyDeps> = {},
  cookie = venue.adminDashboard,
) {
  const app = new Hono();
  mountCustomerCopyApi(
    app,
    {
      db: venue.db,
      backend: venue.backend,
      tradingContext: venue.cfg,
      venueLocale: "en-GB",
      ...bookingsOf(venue),
      ...patch,
    },
    copyLog,
  );
  return app.request("/management-api/customers/copy", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ visits }),
  });
}

export async function refused(response: Response, status: number, code: string, params?: object) {
  expect(response.status).toBe(status);
  expect(response.headers.get("content-disposition")).toBeNull();
  expect(response.headers.get("x-waitron-left-out")).toBeNull();
  expect(await response.json()).toEqual({ error: { code, ...(params && { params }) } });
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  const loading = getDocument({ data: Uint8Array.from(bytes), useSystemFonts: false });
  onTestFinished(() => loading.destroy());
  const pdf = await loading.promise;
  const parts: string[] = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const { items } = await (await pdf.getPage(number)).getTextContent();
    for (const item of items) if ("str" in item) parts.push(item.str);
  }
  return parts.join(" ");
}

/** The text of every file in the ZIP, its PDFs' too. */
export async function textsOf(response: Response): Promise<Record<string, string>> {
  expect(response.status, await response.clone().text()).toBe(200);
  const texts: Record<string, string> = {};
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  for (const [name, bytes] of Object.entries(files))
    texts[name] = name.endsWith(".pdf") ? await pdfText(bytes) : strFromU8(bytes);
  return texts;
}

/** What the box tells the page it left out. */
export function leftOutOf(response: Response): unknown {
  const told = response.headers.get("x-waitron-left-out");
  return told === null ? null : JSON.parse(decodeURIComponent(told));
}
