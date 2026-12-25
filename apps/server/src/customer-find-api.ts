import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { withTransaction, type Database } from "@waitron/db";
import { holds, resolveManagementSession } from "@waitron/identity";
import type { BookingAdvanceServices, CustomerBookings } from "@waitron/module";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { MOST_PAGES, readFound } from "./customer-find-api-rows.js";
import type { CustomerSearchList } from "./customer-search-list.js";
import type { Logger } from "./logger.js";
import { optionalSearch } from "./orders-list.js";
import { resolveVenueClock } from "./report-api.js";
import "./errors.js";

const STATUS: Record<string, ContentfulStatusCode> = {
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "management.request_invalid": 400,
};
const run = createErrorBoundary(STATUS, "customers.find_failed");

export interface CustomerFindDeps {
  db: Database;
  cfg: { nodeId: string };
  customerSearch: Pick<CustomerSearchList, "find" | "state" | "callingCode">;
  bookingAdvances: Pick<BookingAdvanceServices, "describeAdvances">;
  /** Absent while no enabled module takes bookings. */
  customerBookings?: CustomerBookings;
}

function parsed(body: Record<string, unknown>): { text: string; pages: number } {
  const { text, pages = 1 } = body;
  const search = typeof text === "string" ? optionalSearch(text, "text") : undefined;
  if (search === undefined) throw new AppError("management.request_invalid", { field: "text" });
  if (typeof pages !== "number" || !Number.isInteger(pages) || pages < 1 || pages > MOST_PAGES)
    throw new AppError("management.request_invalid", { field: "pages" });
  return { text: search, pages };
}

export function mountCustomerFindApi(app: Hono, deps: CustomerFindDeps, log: Logger): void {
  // A POST only so that what was typed, a person's name or phone, is in no address.
  app.post("/management-api/customers/find", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const list = deps.customerSearch;
      // The page asks again by itself while the list is prepared, which is nobody's activity.
      const { authority } = await withTransaction(deps.db, (tx) =>
        resolveManagementSession(tx, sessionId, { touch: list.state() === "ready" }),
      );
      const { text, pages } = parsed(await readJsonBody<Record<string, unknown>>(c));
      const seesBookings = holds(authority, "booking.manage");
      const hits = await list.find(text, seesBookings ? "own_ids_too" : "left_out");
      if (hits === undefined)
        return c.json({ state: list.state() === "failed" ? "failed" : "preparing" });
      const found = await deps.db.withReadTransaction(async (tx) =>
        readFound(
          tx,
          {
            bookings: seesBookings ? deps.customerBookings : undefined,
            core: deps.bookingAdvances,
            authority,
            clock: await resolveVenueClock(tx, deps.cfg.nodeId),
            callingCode: list.callingCode,
          },
          hits,
          text,
          pages,
        ),
      );
      return c.json({ state: "ready", ...found });
    }),
  );
}
