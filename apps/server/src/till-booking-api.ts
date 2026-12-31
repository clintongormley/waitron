import { arrangeAfterClosure, usualStayAt } from "@waitron/bookings";
import { VENUE_SERVICE } from "./modules.js";
import type { Transaction } from "@waitron/db";
import { readVenueClock, withTransaction } from "@waitron/db";
import { authorize, listActivePersonsWithPermission, type PinThrottle } from "@waitron/identity";
import type { CustomerBookings } from "@waitron/module";
import {
  readJsonBody,
  requireNullableBodyUuid,
  requirePeriod,
  requireUuidParam,
} from "@waitron/server-kit";
import { AppError, formatClockTime, MAX_GUEST_COUNT } from "@waitron/shared";
import type { Context, Hono } from "hono";
import { reopenBill } from "./bill-reopen.js";
import { assertMayReopenPrinted } from "./device-session.js";
import { holdReceiptDiscountsAgain } from "./split-after-print-discounts.js";
import { requestCfg } from "./request-config.js";
import { invalid } from "./bill-allocation.js";
import { bookingAdvanceServices } from "./booking-advance.js";
import { bookingRoomFor } from "./booking-room.js";
import { bookingTableOffLayout } from "./booking-floor-layout.js";
import { assignBookingPayments, isBookingPaymentDay } from "./booking-choice.js";
import { bookingMove } from "./booking-release.js";
import { bookingsForDay } from "./floor-booking-warnings.js";
import { bookingTime } from "./floor-booking-move-api.js";
import { whole } from "./floor-today-api.js";
import type { Logger } from "./logger.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { run, runBodyIds } from "./till-api-errors.js";
import { recheckFireSession } from "./till-order-commands.js";
import { overridePinAttempts, parseOverrideField } from "./till-request-fields.js";
import { requireSession } from "./till-session.js";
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
      ...(body.single === true && { move: true as const }),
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
  const core = bookingAdvanceServices(deps.cfg, { ...deps, log, includePaidTime: true });

  async function found(
    tx: Transaction,
    session: Parameters<typeof checkZones>[1],
    id: string,
  ): Promise<{
    seat: CustomerBookings;
    booking: Awaited<ReturnType<CustomerBookings["find"]>>["found"][number];
  }> {
    const seat = deps.customerBookings;
    // `find` also answers the booking whose payment `id` names.
    const booking = (await seat?.find(tx, [id]))?.found.find((each) => each.id === id);
    if (seat === undefined || booking === undefined)
      throw new AppError("booking.not_found", { bookingId: id });
    const subjects = booking.tables.flatMap(({ id }) => (id === null ? [] : [{ tableId: id }]));
    if (subjects.length) {
      try {
        await checkZones(tx, session, subjects);
      } catch (error) {
        if (!(error instanceof AppError && error.code === "service_zone.not_allowed")) throw error;
        throw new AppError("booking.not_found", { bookingId: id });
      }
    } else {
      const { departmentId } = await VENUE_SERVICE.readProfileZones(
        tx,
        session.device.deviceProfileId,
      );
      if (departmentId !== null && departmentId !== booking.departmentId)
        throw new AppError("booking.not_found", { bookingId: id });
    }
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
    const override = parseOverrideField(body.override);
    const authz = { sessionId: session.sessionId, permission: "booking.manage" };
    const attempts = overridePinAttempts(pinThrottle, session.deviceId);
    const toCheck = await overrideToCheck(deps.db, authz, override);
    await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
      withTransaction(deps.db, async (tx) => {
        const current = await recheckFireSession(tx, session);
        const { seat } = await found(tx, current, id);
        if (change.tableId) await checkZones(tx, current, [{ tableId: change.tableId }]);
        await authorize(tx, { ...authz, override: withCheck(override, checked) }, attempts);
        await write(tx, seat, id, change);
      }),
    );
    return c.body(null, 204);
  }

  app.get("/api/bookings/:id/also-booked", (c) => {
    c.header("Cache-Control", "no-store");
    return run(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = bookingId(c);
      const tableId = requireUuidParam(c.req.query("tableId") ?? "", "TableId").toLowerCase();
      const date = requirePeriod(c.req.query("date"), "date");
      return c.json(
        await deps.db.withReadTransaction(async (tx) => {
          const { booking } = await found(tx, session, id);
          const held = booking.tables.flatMap(({ id }) => (id === null ? [] : [id]));
          await checkZones(tx, session, [{ tableId }]);
          const rows = await bookingsForDay(
            tx,
            deps.tableRemovals ?? [],
            held[0] === tableId && c.req.query("single") !== "true" ? held : [tableId],
            {
              fromDate: date,
              throughDate: date,
              includeSeated: true,
            },
          );
          return [...new Map(rows.map((row) => [row.id, row])).values()]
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
        const { bookingDate, bookingTime, partySize, contactName, contactPhone, notes } = booking;
        const { tables, status, chosenBy, untilAt } = booking;
        const usual = await usualStayAt(tx, {
          departmentId: booking.departmentId,
          businessDay: booking.businessDay,
          time: bookingTime,
          arrival: new Date(booking.arrivesAt),
        });
        const paymentDay = await isBookingPaymentDay(tx, deps.clock.now().instant, booking);
        return {
          booking: {
            id,
            bookingDate,
            bookingTime,
            partySize,
            contactName,
            contactPhone,
            notes,
            tables,
            chosenBy,
            ...(untilAt !== usual.untilAt && {
              until: formatClockTime(untilAt, (await readVenueClock(tx)).timeZone),
            }),
            status,
            paymentDay,
            move: paymentDay ? await bookingMove(tx, session, paid!.payments) : undefined,
            payments: paid!.payments,
          },
          authorizers: await listActivePersonsWithPermission(tx, "booking.manage"),
        };
      });
      return c.json(answer);
    });
  });
  app.post("/api/bookings/:id/assign", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const id = bookingId(c);
      const body = await readJsonBody<Body>(c);
      const reopen = body.reopen === true;
      const approver = reopen ? parseOverrideField(body.approver, "approver") : undefined;
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const toCheck = await overrideToCheck(
        deps.db,
        { sessionId: session.sessionId, permission: "sale.rectify" },
        approver,
      );
      return c.json(
        await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
          withTransaction(deps.db, async (tx) => {
            const current = await recheckFireSession(tx, session);
            if (reopen) {
              assertMayReopenPrinted(current.device, { stopsDishes: false });
              await authorize(tx, { sessionId: current.sessionId, permission: "payment.take" });
            }
            const { seat, booking } = await found(tx, current, id);
            return assignBookingPayments(
              tx,
              deps,
              current,
              seat,
              booking,
              body,
              async (row) => (await seat.withPayments(tx, [row], core))[0]!.payments,
              reopen
                ? async (billId, revision) => {
                    await reopenBill(
                      tx,
                      deps,
                      requestCfg(deps.cfg, current),
                      billId,
                      revision,
                      {
                        personId: current.personId,
                        sessionId: current.sessionId,
                        attempts,
                        requireHandover: true,
                      },
                      withCheck(approver, checked),
                    );
                    await holdReceiptDiscountsAgain(tx, billId);
                  }
                : undefined,
            );
          }),
        ),
      );
    }),
  );
  app.patch("/api/bookings/:id", (c) =>
    runBodyIds("table.not_found")(c, log, () =>
      manage(c, parseChange, (tx, seat, id, change) =>
        seat.change(
          tx,
          id,
          change,
          bookingTableOffLayout,
          bookingRoomFor(() => deps.clock.now().instant, seat),
        ),
      ),
    ),
  );
  app.post("/api/bookings/:id/cancel", (c) =>
    run(c, log, async () => {
      const response = await manage(
        c,
        () => ({}),
        (tx, seat, id) => seat.cancel(tx, id, core),
      );
      await arrangeAfterClosure(
        deps.db,
        bookingRoomFor(() => deps.clock.now().instant, deps.customerBookings),
        bookingId(c),
        log,
      );
      return response;
    }),
  );
}
