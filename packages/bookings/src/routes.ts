import "./errors.js";
import { bookingsDiary, readListedBooking } from "./booking-list.js";
import { acceptRequest, declineRequest, waitingRequests } from "./requests.js";
import { settleRoom } from "./settle-room.js";
import { previewBooking, previewEnd } from "./booking-preview.js";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  AppError,
  decimal,
  isAllergenList,
  isGuestEmail,
  isValidEmail,
  type Decimal,
} from "@waitron/shared";
import { withTransaction, type Database, type Transaction } from "@waitron/db";
import { authorizeManager, holds } from "@waitron/identity";
import type {
  BookingDocumentDelivery,
  BookingRoom,
  ConfirmedAdvance,
  InvoiceRecipientInput,
  IssueBookingAdvanceRequest,
  ModuleRouteContext,
  ModuleRoutes,
} from "@waitron/module";
import type { Logger } from "@waitron/server-kit";
import {
  SAVE_STEPS,
  cancelBooking,
  completeBooking,
  createBooking,
  getBooking,
  isBookingAdvance,
  markNoShow,
  recordBookingAdvance,
  refundBookingPayment,
  seatBooking,
  updateBooking,
  type BookingCloser,
  type ClosedPayment,
  type CreateBookingInput,
  type UpdateBookingPatch,
} from "./bookings.js";
import { mountOnlineBooking } from "./online/routes.js";
import { BOOKINGS_PERMISSIONS } from "./permissions.js";
import { createErrorBoundary } from "@waitron/server-kit";
import { readJsonBody } from "@waitron/server-kit";
import { requireManagementSession } from "@waitron/server-kit";
import {
  requireBodyUuid,
  requireNullableBodyUuid,
  requireNullableString,
  requirePeriod,
  requireString,
  requireUuidParam,
} from "@waitron/server-kit";

// Read from the permissions seat so the route gate and the ladder cannot name different strings.
const [{ permission: BOOKING_WRITE }] = BOOKINGS_PERMISSIONS;

// A code missing from this map answers 400.
const STATUS: Record<string, ContentfulStatusCode> = {
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "management.request_invalid": 400,
  "shared.invalid_id": 400,
  "booking.not_found": 404,
  "booking.invalid": 400,
  "booking.invalid_transition": 409,
  "booking.already_answered": 409,
  "booking.payments_changed": 409,
  "advance.not_waiting": 409,
  "drawer.assignment_changed": 409,
  "booking.department_required": 400,
  "booking.tables_in_different_zones": 400,
  "booking.table_required": 400,
  "booking.zone_closed": 400,
  "table.not_found": 400,
  "table.inactive": 400,
  "service_zone.mode_incompatible": 400,
  "tab.already_open": 409,
  "table.needs_clearing": 409,
  "table.needs_moving": 409,
  "table.taken_off": 409,
  "invoice.recipient_invalid": 400,
  "sale.total_exceeds_simplified_limit": 409,
  "clock.unconfirmed": 409,
  "fiscal.taxpayer_domicile_missing": 409,
  "venue.time_zone_not_ready": 409,
  "invoice_delivery.email_unavailable": 409,
  "invoice_delivery.printer_invalid": 409,
  "invoice_delivery.active": 409,
  "invoice_delivery.not_found": 404,
  "submission.id_reused": 409,
  "sale.correction_not_admitted": 409,
  "sale.correction_history_unusable": 409,
  "invoice_correction.already_open": 409,
  "fiscal.fingerprint_mismatch": 409,
  "fiscal.chain_handed_over": 409,
  "settings.invalid": 500,
};

const run = createErrorBoundary(STATUS, "booking.failed");

// A cancellation can issue a corrective invoice. Rearrangement must never roll it back.
export async function arrangeAfterClosure(
  db: Database,
  room: BookingRoom,
  id: string,
  log: Logger,
) {
  try {
    await withTransaction(db, async (tx) => {
      const booking = await getBooking(tx, id);
      if (!booking) return;
      await settleRoom(tx, room, {
        departmentId: booking.departmentId,
        businessDay: booking.businessDay,
        now: new Date(),
        steps: SAVE_STEPS,
      });
    });
  } catch (error) {
    log("warn", "booking.arrangement_failed", { bookingId: id, error });
  }
}

/** Any whole number passes: 1 to 999 is the verbs' rule (`booking.invalid`). */
function requireInteger(v: unknown, field: string): number {
  if (!Number.isInteger(v)) throw new AppError("management.request_invalid", { field });
  return v as number;
}

const TIME_HHMM = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** The column is plain text and refuses nothing, so this regex is the only range check. Both
 * spellings pass unchanged; `storedTime` in `./bookings.ts` picks the stored one. */
function requireTime(v: unknown, field: string): string {
  if (typeof v !== "string" || !TIME_HHMM.test(v) || (field === "until" && v.length !== 5)) {
    throw new AppError("management.request_invalid", { field });
  }
  return v;
}

const MONEY = /^(?:0|[1-9]\d{0,11})\.\d{2}$/;

function requireAmount(v: unknown): Decimal {
  if (typeof v !== "string" || !MONEY.test(v) || !/[1-9]/.test(v)) {
    throw new AppError("management.request_invalid", { field: "amount" });
  }
  return decimal(v);
}

function requireRecipient(v: unknown): InvoiceRecipientInput {
  const field = "invoice.recipient";
  if (typeof v !== "object" || v === null) {
    throw new AppError("management.request_invalid", { field });
  }
  const r = v as Record<string, unknown>;
  const text = (name: string): string => {
    const value = r[name];
    if (typeof value !== "string") throw new AppError("management.request_invalid", { field });
    return value;
  };
  const optional = (name: string) => (r[name] === undefined ? {} : { [name]: text(name) });
  return {
    taxId: text("taxId"),
    legalName: text("legalName"),
    address: text("address"),
    countryCode: text("countryCode"),
    ...optional("identifierType"),
    ...optional("identifierCountryCode"),
  };
}

function requireInvoice(v: unknown): IssueBookingAdvanceRequest["invoice"] {
  const kind = typeof v === "object" && v !== null ? (v as { kind?: unknown }).kind : undefined;
  if (kind === "ticket") return { kind };
  if (kind === "full") {
    return { kind, recipient: requireRecipient((v as { recipient?: unknown }).recipient) };
  }
  throw new AppError("management.request_invalid", { field: "invoice" });
}

/** The way staff chose for the document; null when the body names none, which
 * {@link recordBookingAdvance} refuses while there is one to choose. */
function requireDelivery(v: unknown): BookingDocumentDelivery | null {
  if (v === undefined || v === null) return null;
  const { medium, printerId, recipient } = v as Record<string, unknown>;
  if (medium === "print") {
    return { medium, printerId: requireBodyUuid(printerId, "delivery.printerId").toLowerCase() };
  }
  if (medium !== "email") throw new AppError("management.request_invalid", { field: "delivery" });
  return { medium, recipient: requireEmail(recipient, "delivery.recipient") };
}

function requireEmail(v: unknown, field: string): string {
  if (typeof v !== "string" || !isValidEmail(v)) {
    throw new AppError("management.request_invalid", { field });
  }
  return v.trim();
}

function requireBodyObject(v: unknown): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw new AppError("management.request_invalid", { field: "body" });
  }
  return v as Record<string, unknown>;
}

/** The waiting payments the confirmation named; `[]` when it asked nothing. */
function requirePayments(v: unknown): ConfirmedAdvance[] {
  const invalid = () => new AppError("management.request_invalid", { field: "payments" });
  if (!Array.isArray(v)) throw invalid();
  return v.map((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) throw invalid();
    const { saleId, amount, invoiceNumber } = entry as Record<string, unknown>;
    if (
      typeof saleId !== "string" ||
      typeof invoiceNumber !== "string" ||
      typeof amount !== "string" ||
      !MONEY.test(amount)
    ) {
      throw invalid();
    }
    return { saleId, amount: decimal(amount), invoiceNumber };
  });
}

/** What is left of the payment `saleId` and its document's number, as Refund… showed them. */
function requireGiveBack(saleId: string, body: Record<string, unknown>): ConfirmedAdvance {
  const { amount, invoiceNumber } = body;
  if (typeof amount !== "string" || !MONEY.test(amount)) {
    throw new AppError("management.request_invalid", { field: "amount" });
  }
  if (typeof invoiceNumber !== "string") {
    throw new AppError("management.request_invalid", { field: "invoiceNumber" });
  }
  return { saleId, amount: decimal(amount), invoiceNumber };
}

function paymentPlace(body: Record<string, unknown>): { place: string; note?: string } {
  if (body.place !== "outside_waitron") {
    return { place: requireBodyUuid(body.place, "place").toLowerCase() };
  }
  const note = body.note === undefined ? "" : requireString(body.note, "note").trim();
  if (note.length > 200) throw new AppError("management.request_invalid", { field: "note" });
  return { place: body.place, ...(note && { note }) };
}

/** No-show's or Cancel's choice for the payments it names: required when it names any, refused
 * otherwise. */
function requireDeposit(v: unknown, named: boolean): "keep" | "give_back" | undefined {
  if (!named && v === undefined) return undefined;
  if (named && (v === "keep" || v === "give_back")) return v;
  throw new AppError("management.request_invalid", { field: "deposit" });
}

function readTables(v: Record<string, unknown>) {
  if (v.tableId === undefined && v.tables === null) return null;
  if (v.tableId !== undefined || !Array.isArray(v.tables) || !v.tables.length)
    throw new AppError("management.request_invalid", { field: "tables" });
  const ids = v.tables.map((id) => requireBodyUuid(id, "tables").toLowerCase());
  if (new Set(ids).size !== ids.length)
    throw new AppError("management.request_invalid", { field: "tables" });
  return ids;
}

function screenChoices(v: Record<string, unknown>) {
  const choices: Pick<
    UpdateBookingPatch,
    "departmentId" | "tables" | "until" | "untilFor" | "zoneId"
  > = {};
  if (v.departmentId !== undefined)
    choices.departmentId = requireBodyUuid(v.departmentId, "departmentId").toLowerCase();
  if (v.tables !== undefined) choices.tables = readTables(v);
  if (v.until !== undefined)
    choices.until = v.until === null ? null : requireTime(v.until, "until");
  if (v.untilFor !== undefined) choices.untilFor = requireTime(v.untilFor, "untilFor");
  if (v.zoneId !== undefined)
    choices.zoneId = requireNullableBodyUuid(v.zoneId, "zoneId")?.toLowerCase() ?? null;
  return choices;
}

function screenSlot(v: Record<string, unknown>) {
  return {
    bookingDate: requirePeriod(v.bookingDate, "bookingDate"),
    bookingTime: requireTime(v.bookingTime, "bookingTime"),
  };
}

/** Which language is offered, and whether the email needs one, are the verbs' checks. */
function readGuestFields(v: Record<string, unknown>) {
  const fields: Pick<UpdateBookingPatch, "email" | "language" | "allergens"> = {};
  if (v.email !== undefined) {
    fields.email = requireNullableString(v.email, "email")?.trim() || null;
    if (fields.email && !isGuestEmail(fields.email))
      throw new AppError("management.request_invalid", { field: "email" });
  }
  if (v.language !== undefined)
    fields.language = requireNullableString(v.language, "language") || null;
  if (v.allergens !== undefined) {
    if (v.allergens !== null && !isAllergenList(v.allergens))
      throw new AppError("management.request_invalid", { field: "allergens" });
    fields.allergens = v.allergens;
  }
  return fields;
}

/**
 * On a create there is nothing to clear, so an explicit `null` — what the dashboard form sends for a
 * blank optional field — means absent. On a PATCH, `null` clears.
 */
function screenCreate(v: Record<string, unknown>): Omit<CreateBookingInput, "createdBy"> {
  const input: Omit<CreateBookingInput, "createdBy"> = {
    ...screenSlot(v),
    partySize: requireInteger(v.partySize, "partySize"),
    contactName: requireString(v.contactName, "contactName"),
    ...readGuestFields(v),
  };
  if (v.contactPhone !== undefined && v.contactPhone !== null)
    input.contactPhone = requireString(v.contactPhone, "contactPhone");
  if (v.notes !== undefined && v.notes !== null) input.notes = requireString(v.notes, "notes");
  if (v.tableId !== undefined && v.tableId !== null)
    input.tableId = requireBodyUuid(v.tableId, "tableId");
  return { ...input, ...screenChoices(v) };
}

/** An empty patch is refused here: `updateBooking`'s all-`undefined` `set(...)` would throw a raw
 * Drizzle error. */
function screenPatch(v: Record<string, unknown>): UpdateBookingPatch {
  const patch: UpdateBookingPatch = readGuestFields(v);
  if (v.bookingDate !== undefined) patch.bookingDate = requirePeriod(v.bookingDate, "bookingDate");
  if (v.bookingTime !== undefined) patch.bookingTime = requireTime(v.bookingTime, "bookingTime");
  if (v.partySize !== undefined) patch.partySize = requireInteger(v.partySize, "partySize");
  if (v.contactName !== undefined) patch.contactName = requireString(v.contactName, "contactName");
  if (v.contactPhone !== undefined) {
    patch.contactPhone = requireNullableString(v.contactPhone, "contactPhone");
  }
  if (v.notes !== undefined) patch.notes = requireNullableString(v.notes, "notes");
  if (v.tableId !== undefined) patch.tableId = requireNullableBodyUuid(v.tableId, "tableId");
  Object.assign(patch, screenChoices(v));
  if (Object.keys(patch).length === 0) {
    throw new AppError("management.request_invalid", { field: "patch" });
  }
  return patch;
}

export const BOOKINGS_ROUTES: ModuleRoutes = {
  mount(app, ctx: ModuleRouteContext, log: Logger): void {
    const { db, core } = ctx;
    mountOnlineBooking(app, ctx, log);

    // Every route's database work goes through here, so the permission check is in one place.
    const gated = <T>(
      sessionId: string,
      fn: (tx: Transaction, auth: { authorizedBy: string }) => Promise<T>,
      inTransaction: <R>(
        db: Database,
        work: (tx: Transaction) => Promise<R>,
      ) => Promise<R> = withTransaction,
      extraPermission?: "sale.refund",
    ): Promise<T> =>
      inTransaction(db, async (tx) => {
        const auth = await authorizeManager(tx, {
          managementSessionId: sessionId,
          permission: BOOKING_WRITE,
        });
        if (extraPermission && !holds(auth.authority, extraPermission)) {
          throw new AppError("authorization.not_permitted", { permission: extraPermission });
        }
        return fn(tx, auth);
      });

    const mountBookingLifecycleVerb = (
      suffix: string,
      verb: (tx: Transaction, id: string) => Promise<void>,
    ): void => {
      app.post(`/management-api/bookings/:id/${suffix}`, (c) =>
        run(c, log, async () => {
          const sessionId = requireManagementSession(c);
          const id = requireUuidParam(c.req.param("id"), "BookingId");
          await gated(sessionId, (tx) => verb(tx, id));
          return c.body(null, 204);
        }),
      );
    };

    // ── List by day ──────────────────────────────────────────────────────────────────────────────────
    app.get("/management-api/bookings", (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const date = requirePeriod(c.req.query("date"), "date");
        const tables = c.req.query("view") === "tables";
        const day = await gated(sessionId, (tx) => bookingsDiary(tx, date, core, tables));
        return c.json(tables ? day : day.bookings);
      }),
    );

    app.get("/management-api/bookings/requests", (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        return c.json(await gated(sessionId, (tx) => waitingRequests(tx)));
      }),
    );

    for (const action of ["accept", "decline"] as const) {
      app.post(`/management-api/bookings/:id/${action}`, (c) =>
        run(c, log, async () => {
          const sessionId = requireManagementSession(c);
          const id = requireUuidParam(c.req.param("id"), "BookingId");
          const body = await readJsonBody<Record<string, unknown>>(c);
          const departmentId = requireBodyUuid(body.departmentId, "departmentId").toLowerCase();
          await gated(sessionId, (tx, { authorizedBy }) => {
            if (action === "accept")
              return acceptRequest(tx, departmentId, id, new Date(), authorizedBy);
            const message =
              body.message === undefined ? "" : requireString(body.message, "message").trim();
            if (message.length > 200)
              throw new AppError("management.request_invalid", { field: "message" });
            return declineRequest(tx, departmentId, id, new Date(), authorizedBy, message);
          });
          if (action === "decline") await arrangeAfterClosure(db, core.bookingRoom, id, log);
          return c.body(null, 204);
        }),
      );
    }

    app.get("/management-api/bookings/:id", (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = requireUuidParam(c.req.param("id"), "BookingId");
        return c.json(
          await gated(sessionId, (tx) => readListedBooking(tx, id, core.bookingAdvances)),
        );
      }),
    );

    // ── Preview ── before the `/:id` routes, so none of them takes the path.
    app.post("/management-api/bookings/preview", (c) =>
      run(c, log, async () => {
        const managementSessionId = requireManagementSession(c);
        const body = requireBodyObject(await readJsonBody<unknown>(c));
        const ask = {
          ...screenSlot(body),
          ...screenChoices(body),
          ...(body.bookingId === undefined
            ? {}
            : { bookingId: requireBodyUuid(body.bookingId, "bookingId").toLowerCase() }),
        };
        const partySize =
          body.partySize === undefined ? undefined : requireInteger(body.partySize, "partySize");
        const answer = await db.withReadTransaction(async (tx) => {
          // Touching the session is a write, which this connection refuses.
          await authorizeManager(tx, {
            managementSessionId,
            permission: BOOKING_WRITE,
            touch: false,
          });
          return partySize === undefined
            ? previewEnd(tx, ask, core)
            : previewBooking(tx, { ...ask, partySize }, core);
        });
        return c.json(answer);
      }),
    );

    // ── Create ───────────────────────────────────────────────────────────────────────────────────────
    app.post("/management-api/bookings", (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const body = await readJsonBody<Record<string, unknown>>(c);
        const input = screenCreate(body);
        // `createdBy` is the authorized person, never a value from the request body.
        const created = await gated(sessionId, (tx, { authorizedBy }) =>
          createBooking(
            tx,
            { ...input, createdBy: authorizedBy },
            core.bookingTableOffLayout,
            core.bookingRoom,
          ),
        );
        return c.json(created, 201);
      }),
    );

    // ── Update (edit while booked) ───────────────────────────────────────────────────────────────────
    app.patch("/management-api/bookings/:id", (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = requireUuidParam(c.req.param("id"), "BookingId");
        const body = await readJsonBody<Record<string, unknown>>(c);
        const patch = screenPatch(body);
        await gated(sessionId, (tx) =>
          updateBooking(tx, id, patch, core.bookingTableOffLayout, core.bookingRoom),
        );
        return c.body(null, 204);
      }),
    );

    // ── Seat (seat a party) ──────────────────────────────────────────────────────────────────────────
    app.post("/management-api/bookings/:id/seat", (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = requireUuidParam(c.req.param("id"), "BookingId");
        const body = await readJsonBody<{ tableId?: unknown }>(c);
        // Optional: without one the booking's own table is used. `null` means absent.
        const req: { tableId?: string } = {};
        if (body.tableId !== undefined && body.tableId !== null) {
          req.tableId = requireBodyUuid(body.tableId, "tableId");
        }
        const seated = await gated(sessionId, (tx, { authorizedBy }) =>
          seatBooking(tx, id, { ...req, seatedBy: authorizedBy }, core),
        );
        return c.json(seated);
      }),
    );

    // ── A payment before the day ─────────────────────────────────────────────────────────────────────
    app.post("/management-api/bookings/:id/payments", (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = requireUuidParam(c.req.param("id"), "BookingId");
        const body = await readJsonBody<Record<string, unknown>>(c);
        const input = {
          amount: requireAmount(body.amount),
          ...paymentPlace(body),
          receivedOn: requirePeriod(body.receivedOn, "receivedOn"),
          invoice: requireInvoice(body.invoice),
          delivery: requireDelivery(body.delivery),
          submissionId: requireBodyUuid(body.submissionId, "submissionId"),
        };
        const recorded = await gated(
          sessionId,
          (tx, { authorizedBy }) =>
            recordBookingAdvance(
              tx,
              id,
              { ...input, recordedBy: authorizedBy },
              core.bookingAdvances,
            ),
          core.bookingAdvances.withIssuance,
        );
        return c.json(recorded, 201);
      }),
    );

    app.get("/management-api/bookings/:id/payment-delivery", (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = requireUuidParam(c.req.param("id"), "BookingId");
        const ways = await gated(sessionId, async (tx) => {
          const booking = await getBooking(tx, id);
          if (booking === undefined) throw new AppError("booking.not_found", { bookingId: id });
          return core.bookingAdvances.readBookingPaymentDelivery(tx, booking.tables[0]?.id ?? null);
        });
        return c.json(ways);
      }),
    );

    app.post("/management-api/bookings/:id/payments/:saleId/invoice-deliveries", (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = requireUuidParam(c.req.param("id"), "BookingId");
        const saleId = requireUuidParam(c.req.param("saleId"), "SaleId");
        const body = await readJsonBody<Record<string, unknown>>(c);
        const requestKey = requireBodyUuid(body.requestKey, "requestKey");
        const recipient = requireEmail(body.recipient, "recipient");
        const attempt = await gated(sessionId, async (tx, { authorizedBy }) => {
          if (!(await isBookingAdvance(tx, id, saleId))) {
            throw new AppError("management.request_invalid", { field: "saleId" });
          }
          return core.bookingAdvances.emailBookingAdvance(tx, saleId, {
            requestKey,
            personId: authorizedBy,
            recipient,
          });
        });
        return c.json(attempt);
      }),
    );

    app.post("/management-api/bookings/:id/payments/:saleId/give-back", (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = requireUuidParam(c.req.param("id"), "BookingId");
        const saleId = requireUuidParam(c.req.param("saleId"), "SaleId");
        const body = requireBodyObject(await readJsonBody<unknown>(c));
        const payment = requireGiveBack(saleId, body);
        const refund = paymentPlace(body);
        const correctives = await gated(
          sessionId,
          (tx, { authorizedBy }) =>
            refundBookingPayment(tx, id, saleId, {
              core: core.bookingAdvances,
              payment,
              ...refund,
              managementSessionId: sessionId,
              personId: authorizedBy,
            }),
          core.bookingAdvances.withIssuance,
          "sale.refund",
        );
        return c.json({ correctives });
      }),
    );

    // ── Lifecycle moves ──────────────────────────────────────────────────────────────────────────────
    // No-show and cancel may file correctives for the booking's waiting payments, so a refused
    // filing rolls the status back and records its incident.
    const mountClosingVerb = (
      suffix: string,
      verb: (tx: Transaction, id: string, by: BookingCloser) => Promise<ClosedPayment[]>,
    ): void => {
      app.post(`/management-api/bookings/:id/${suffix}`, (c) =>
        run(c, log, async () => {
          const sessionId = requireManagementSession(c);
          const id = requireUuidParam(c.req.param("id"), "BookingId");
          const body = requireBodyObject(await readJsonBody<unknown>(c));
          const payments = requirePayments(body.payments);
          const deposit = requireDeposit(body.deposit, payments.length > 0);
          const refund = deposit === "give_back" ? paymentPlace(body) : {};
          const correctives = await gated(
            sessionId,
            (tx, { authorizedBy }) =>
              verb(tx, id, {
                core: core.bookingAdvances,
                payments,
                managementSessionId: sessionId,
                personId: authorizedBy,
                ...(deposit === undefined ? {} : { deposit }),
                ...refund,
              }),
            core.bookingAdvances.withIssuance,
            deposit === "give_back" ? "sale.refund" : undefined,
          );
          await arrangeAfterClosure(db, core.bookingRoom, id, log);
          return c.json({ correctives });
        }),
      );
    };
    mountClosingVerb("cancel", cancelBooking);
    mountClosingVerb("no-show", markNoShow);
    mountBookingLifecycleVerb("complete", completeBooking);
  },
};
