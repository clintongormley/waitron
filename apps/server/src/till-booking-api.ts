import type { Transaction } from "@waitron/db";
import { withTransaction } from "@waitron/db";
import { authorize, listActivePersonsWithPermission, type PinThrottle } from "@waitron/identity";
import type { CustomerBookings } from "@waitron/module";
import {
  readJsonBody,
  requireBodyUuid,
  requireNullableBodyUuid,
  requirePeriod,
  requireUuidParam,
} from "@waitron/server-kit";
import { payments } from "@waitron/payments";
import { and, eq } from "drizzle-orm";
import { refundProvidersOf } from "./bill-refunds.js";
import { assertProfileAction, assertTakesTender } from "./device-session.js";
import { requestCfg } from "./request-config.js";
import { readerStopRegistry, resolveCardCollector } from "./till-card-collector.js";
import { AppError, MAX_GUEST_COUNT } from "@waitron/shared";
import type { Context, Hono } from "hono";
import { invalid } from "./bill-allocation.js";
import {
  bookingAdvanceServices,
  bookingReaderOutcome,
  takeBookingReaderPayment,
  exactBooking,
  pendingBookingReaderPayment,
  refusePendingReaderPayment,
} from "./booking-advance.js";
import { bookingTableOffLayout } from "./booking-floor-layout.js";
import { bookingsForDay } from "./floor-booking-warnings.js";
import { bookingTime } from "./floor-booking-move-api.js";
import { whole } from "./floor-today-api.js";
import type { Logger } from "./logger.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { run, runBodyIds } from "./till-api-errors.js";
import { recheckFireSession } from "./till-order-commands.js";
import { overridePinAttempts, parseOverrideField } from "./till-request-fields.js";
import { assertRequestDevice, requireSession } from "./till-session.js";
import { checkZones } from "./zone-access.js";

type Body = Record<string, unknown>;
type Change = Parameters<CustomerBookings["change"]>[2];

/** A field the body does not hold is not in the change, so it is not written. A date and its time
 * are one choice, so neither is taken alone. */
function parseChange(body: Body): Change {
  const { bookingDate, bookingTime: time, partySize, tableId } = body;
  const change: Change = {
    ...(bookingDate !== undefined && { bookingDate: requirePeriod(bookingDate, "bookingDate") }),
    ...(time !== undefined && { bookingTime: bookingTime(time, "bookingTime") }),
    ...(partySize !== undefined && {
      partySize: whole(partySize, "partySize", 1, MAX_GUEST_COUNT),
    }),
    ...(tableId !== undefined && {
      tableId: requireNullableBodyUuid(tableId, "tableId")?.toLowerCase() ?? null,
    }),
  };
  if (Object.keys(change).length === 0) throw invalid("patch");
  if ((bookingDate === undefined) !== (time === undefined))
    throw invalid(bookingDate === undefined ? "bookingDate" : "bookingTime");
  return change;
}

const bookingId = (c: Context) =>
  requireUuidParam(c.req.param("id") ?? "", "BookingId").toLowerCase();

export function mountTillBookingApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  pinThrottle: PinThrottle,
): void {
  const core = bookingAdvanceServices(deps.cfg, { ...deps, log });

  /** The booking `id`, refused at a table outside the device's zones, and what reads and writes it. */
  async function found(
    tx: Transaction,
    session: Parameters<typeof checkZones>[1],
    id: string,
  ): Promise<{
    seat: CustomerBookings;
    booking: Awaited<ReturnType<CustomerBookings["read"]>>[number];
  }> {
    const { seat, booking } = await exactBooking(tx, deps.customerBookings, id);
    if (booking.tableId !== null) await checkZones(tx, session, [{ tableId: booking.tableId }]);
    return { seat, booking };
  }

  /** Runs `write` once the person, or an approver by PIN, may manage the booking. */
  async function manage(
    c: Context,
    parse: (body: Body) => Change,
    write: (tx: Transaction, seat: CustomerBookings, id: string, change: Change) => Promise<void>,
  ) {
    const session = await requireSession(deps, c, { action: "take-orders" });
    const id = bookingId(c);
    const body = await readJsonBody<Body>(c);
    const change = parse(body);
    await authorized(session, id, body, change.tableId, (tx, seat) => write(tx, seat, id, change));
    return c.body(null, 204);
  }

  type Session = Awaited<ReturnType<typeof requireSession>>;
  async function authorized(
    session: Session,
    id: string,
    body: Body,
    tableId?: string | null,
    write?: (tx: Transaction, seat: CustomerBookings) => Promise<void>,
  ) {
    const override = parseOverrideField(body.override);
    const authz = { sessionId: session.sessionId, permission: "booking.manage" };
    const attempts = overridePinAttempts(pinThrottle, session.deviceId);
    const toCheck = await overrideToCheck(deps.db, authz, override);
    await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
      withTransaction(deps.db, async (tx) => {
        const current = await recheckFireSession(tx, session);
        const { seat } = await found(tx, current, id);
        if (tableId) await checkZones(tx, current, [{ tableId }]);
        await authorize(tx, { ...authz, override: withCheck(override, checked) }, attempts);
        await write?.(tx, seat);
      }),
    );
  }

  const stops = readerStopRegistry();
  async function paymentSession(c: Context) {
    const session = await requireSession(deps, c, { permission: "payment.take" });
    await assertRequestDevice(deps, c, session);
    assertTakesTender(session.device, "reader-card");
    return session;
  }

  function readerServices() {
    const seat = deps.bookingPayments?.[0];
    if (!seat || deps.paymentsEnabled === false || deps.modeUnknown === true)
      throw new AppError("module.disabled", { module: seat ? "payments" : "bookings" });
    return { ...deps, seat, log };
  }

  app.post("/api/bookings/:id/payments", (c) =>
    run(c, log, async () => {
      const session = await paymentSession(c);
      const id = bookingId(c);
      const body = await readJsonBody<Body>(c);
      const services = readerServices();
      const request = services.seat.readReaderRequest(body);
      if (request.delivery.medium === "print")
        assertProfileAction(session.device, "print-receipt", "invoice_delivery");
      const readerId =
        body.readerId === undefined ? undefined : requireBodyUuid(body.readerId, "readerId");
      await authorized(session, id, body);
      const { provider, reader } = await resolveCardCollector(deps, session.deviceId, readerId);
      if (!reader) throw new AppError("reader.not_found", { id: readerId ?? "" });
      const stop = stops.track(`${id}/${request.submissionId}`, session);
      try {
        return c.json(
          await takeBookingReaderPayment(
            services,
            requestCfg(deps.cfg, session),
            provider,
            {
              ...request,
              bookingId: id,
              operatorId: session.personId,
              readerId: reader.id,
              readerRef: reader.providerRef,
              deviceProfileId: session.device.deviceProfileId,
            },
            stop.onReaderCheckout,
          ),
        );
      } finally {
        stop.done();
      }
    }),
  );

  async function paymentTarget(c: Context) {
    const session = await paymentSession(c);
    const id = bookingId(c);
    const submissionId = requireUuidParam(
      c.req.param("submissionId") ?? "",
      "SubmissionId",
    ).toLowerCase();
    await deps.db.withReadTransaction((tx) => found(tx, session, id));
    return { session, id, submissionId };
  }

  app.post("/api/bookings/:id/payments/:submissionId/cancel", (c) =>
    run(c, log, async () => {
      const { session, id, submissionId } = await paymentTarget(c);
      return c.json({ outcome: await stops.stop(`${id}/${submissionId}`, session) });
    }),
  );

  app.post("/api/bookings/:id/payments/:submissionId/check", (c) =>
    run(c, log, async () => {
      const { id, submissionId } = await paymentTarget(c);
      const services = readerServices();
      const [row] = await deps.db
        .select({ provider: payments.provider })
        .from(payments)
        .where(and(eq(payments.bookingId, id), eq(payments.bookingSubmissionId, submissionId)));
      if (!row) throw new AppError("submission.id_reused", { submissionId });
      const provider = await refundProvidersOf({ simulator: deps.cardProvider, pool: deps.pool })(
        row.provider,
      );
      if (!provider)
        throw new AppError("reader.provider_disconnected", { providerId: row.provider });
      return c.json(
        await bookingReaderOutcome(
          services,
          deps.cfg,
          provider,
          { bookingId: id, submissionId },
          deps.collectionOwners?.() ?? {
            nodeId: deps.cfg.nodeId,
            takenOverFrom: [],
            unowned: false,
          },
        ),
      );
    }),
  );

  app.get("/api/bookings/:id/also-booked", (c) => {
    c.header("Cache-Control", "no-store");
    return run(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = bookingId(c);
      const tableId = requireUuidParam(c.req.query("tableId") ?? "", "TableId").toLowerCase();
      const date = requirePeriod(c.req.query("date"), "date");
      return c.json(
        await deps.db.withReadTransaction(async (tx) => {
          await found(tx, session, id);
          await checkZones(tx, session, [{ tableId }]);
          const rows = await bookingsForDay(tx, deps.tableRemovals ?? [], [tableId], {
            fromDate: date,
            throughDate: date,
            includeSeated: true,
          });
          return rows
            .filter((row) => row.id !== id)
            .map(({ time, guestName, partySize }) => ({ time, guestName, partySize }));
        }),
      );
    });
  });
  app.get("/api/bookings/:id", (c) => {
    c.header("Cache-Control", "no-store");
    return run(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = bookingId(c);
      const answer = await deps.db.withReadTransaction(async (tx) => {
        const { seat, booking } = await found(tx, session, id);
        const [paid] = await seat.withPayments(tx, [booking], core);
        const pendingReaderPayment = await pendingBookingReaderPayment(tx, id);
        const { bookingDate, bookingTime, partySize, contactName, contactPhone, notes } = booking;
        const { tableId, tableName, status } = booking;
        return {
          booking: {
            id,
            bookingDate,
            bookingTime,
            partySize,
            contactName,
            contactPhone,
            notes,
            tableId,
            tableName,
            status,
            payments: paid!.payments,
            ...(pendingReaderPayment && { pendingReaderPayment }),
          },
          authorizers: await listActivePersonsWithPermission(tx, "booking.manage"),
        };
      });
      return c.json(answer);
    });
  });
  app.patch("/api/bookings/:id", (c) =>
    runBodyIds("table.not_found")(c, log, () =>
      manage(c, parseChange, (tx, seat, id, change) =>
        seat.change(tx, id, change, bookingTableOffLayout),
      ),
    ),
  );
  app.post("/api/bookings/:id/cancel", (c) =>
    run(c, log, () =>
      manage(
        c,
        () => ({}),
        async (tx, seat, id) => {
          await refusePendingReaderPayment(tx, id);
          await seat.cancel(tx, id, core);
        },
      ),
    ),
  );
}
