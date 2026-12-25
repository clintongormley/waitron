import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { withTransaction, type Database } from "@waitron/db";
import { holds, resolveManagementSession } from "@waitron/identity";
import type { BookingAdvanceServices, CustomerBookings } from "@waitron/module";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { readFoundPage } from "./customer-find-api-rows.js";
import type { CustomerSearchList } from "./customer-search-list.js";
import type { Logger } from "./logger.js";
import { DEFAULT_ORDER_PAGE_SIZE, optionalSearch } from "./orders-list.js";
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

function parsed(body: Record<string, unknown>): { text: string; page: number } {
  const { text, page = 0 } = body;
  const search = typeof text === "string" ? optionalSearch(text, "text") : undefined;
  if (search === undefined) throw new AppError("management.request_invalid", { field: "text" });
  if (
    typeof page !== "number" ||
    page < 0 ||
    !Number.isSafeInteger(page * DEFAULT_ORDER_PAGE_SIZE) ||
    !Number.isInteger(page)
  )
    throw new AppError("management.request_invalid", { field: "page" });
  return { text: search, page };
}

export function mountCustomerFindApi(app: Hono, deps: CustomerFindDeps, log: Logger): void {
  // A POST only so that what was typed, a person's name or phone, is in no address.
  app.post("/management-api/customers/find", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const { authority } = await withTransaction(deps.db, (tx) =>
        resolveManagementSession(tx, sessionId),
      );
      const { text, page } = parsed(await readJsonBody<Record<string, unknown>>(c));
      const seesBookings = holds(authority, "booking.manage");
      const list = deps.customerSearch;
      const hits = await list.find(text, seesBookings ? "own_ids_too" : "left_out");
      if (hits === undefined)
        return c.json({ state: list.state() === "failed" ? "failed" : "preparing" });
      const found = await deps.db.withReadTransaction(async (tx) =>
        readFoundPage(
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
          page,
        ),
      );
      return c.json({ state: "ready", ...found });
    }),
  );
}
