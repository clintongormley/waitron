import { bookingCardRequest } from "./booking-advance-card.js";
import { readStoredGiveBack } from "./give-back-press.js";
import { giveBackOnReader } from "./give-back-reader.js";
import {
  checkCorrectionOpenable,
  insertCorrection,
  readInvoiceCorrection,
} from "./invoice-corrections.js";
import { requireTaxpayerDomicile } from "@waitron/core";
import { checkBeforeRefund } from "./counted-refunds.js";
import { refundProvidersOf } from "./bill-refunds.js";
import { creditBookingAdvances } from "./booking-advance-outcome.js";
import { readBookingSettlement, readReaderRequest, bookingAdvances } from "@waitron/bookings";
import { findPaymentByBillPayment } from "@waitron/payments";
import { eq } from "drizzle-orm";
import { prepareIssueClock } from "@waitron/fiscal";
import {
  claimReaderPayment,
  collectBegunReaderPayment,
  type ReaderBillPaymentDeps,
} from "./bill-reader-payment.js";
import { diskFullBeforePayment, findSubmission, resultOf } from "./bill-payments.js";
import { storeBillPayment } from "./bill-payment-rows.js";
import { refuseForDiskStop } from "./disk-full-state.js";
import { fingerprint } from "./parties.js";
import { createOpenOrder } from "./working-order-open.js";
import { assertProfileAction, assertTakesTender } from "./device-session.js";
import { readCorrectionReceiptPrint } from "./partial-corrective.js";
import { requestCfg } from "./request-config.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { Transaction } from "@waitron/db";
import { workingOrders, withTransaction } from "@waitron/db";
import {
  authorize,
  authorizeApproval,
  authorizeByPin,
  listActivePersonsWithPermission,
  type PinThrottle,
} from "@waitron/identity";
import type { CustomerBookings } from "@waitron/module";
import {
  requireBodyUuid,
  readJsonBody,
  requireNullableBodyUuid,
  requirePeriod,
  requireUuidParam,
} from "@waitron/server-kit";
import { decimalToCents, decimal, AppError, MAX_GUEST_COUNT } from "@waitron/shared";
import type { Context, Hono } from "hono";
import { invalid } from "./bill-allocation.js";
import { bookingDocument, bookingAdvanceServices } from "./booking-advance.js";
import { assignBookingPayments, isBookingPaymentDay } from "./booking-choice.js";
import { bookingFloorServices } from "./booking-floor-layout.js";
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
import { VENUE_SERVICE } from "./modules.js";
import { checkZones } from "./zone-access.js";

type Session = Awaited<ReturnType<typeof requireSession>>;
type Reader = { deps: ReaderBillPaymentDeps; done: () => void };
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
  readerDeps: (
    session: Session,
    cfg: ReturnType<typeof requestCfg>,
    key: string,
    id: string | undefined,
  ) => Promise<Reader>,
  readSimulation: (
    body: Body,
  ) => import("./bill-payment-types.js").BillPaymentRequest["simulationOutcome"],
): void {
  const core = bookingAdvanceServices(deps.cfg, { ...deps, log });

  async function found(
    tx: Transaction,
    session: Parameters<typeof checkZones>[1],
    id: string,
  ): Promise<{
    seat: CustomerBookings;
    booking: Awaited<ReturnType<CustomerBookings["read"]>>[number];
  }> {
    const seat = deps.customerBookings;
    // `find` also answers the booking whose payment `id` names.
    const booking = (await seat?.find(tx, [id]))?.found.find((each) => each.id === id);
    if (seat === undefined || booking === undefined)
      throw new AppError("booking.not_found", { bookingId: id });
    if (booking.tableId !== null) {
      try {
        await checkZones(tx, session, [{ tableId: booking.tableId }]);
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

  async function manage(c: Context, action: "change" | "cancel") {
    const session = await requireSession(deps, c, { action: "take-orders" });
    const id = bookingId(c);
    const body = await readJsonBody<Body>(c);
    const change = action === "change" ? parseChange(body) : undefined;
    if (action === "cancel" && body.place === "card") {
      await assertRequestDevice(deps, c, session);
      const { ask, part, payment, print, check, checkResend, saleId, submissionId } =
        bookingCardRequest(id, body);
      const cfg = requestCfg(deps.cfg, session);
      const refundProviderFor = refundProvidersOf({
        simulator: deps.refundSimulator ?? deps.cardProvider,
        pool: deps.pool,
      });
      const refundDeps = { ...deps, log, refundProviderFor };
      const { replay, authorizedBy, viaOverride } = await authorized(
        session,
        id,
        body,
        async (tx, { seat, booking }, current, authorizedBy, override) => {
          assertTakesTender(current.device, "reader-card");
          const stored = await readStoredGiveBack(tx, saleId, ask.ids);
          if (stored) checkResend(stored);
          else await check(tx, seat, booking, core);
          return { replay: !!stored, authorizedBy, viaOverride: !!override };
        },
        "give_back",
      );
      const recheckCard = replay
        ? undefined
        : await checkBeforeRefund(refundDeps, { saleId }, true);
      const personId = session.personId;
      const result = await giveBackOnReader({ ...refundDeps, recheckCard }, cfg, saleId, ask, {
        personId,
        checkResend: async (_tx, _reading, stored) => checkResend(stored),
        authorize: async (tx) => {
          const current = await recheckFireSession(tx, session);
          assertTakesTender(current.device, "reader-card");
          const { seat, booking } = await found(tx, current, id);
          await authorizeApproval(tx, { personId: authorizedBy, permission: "booking.manage" });
          await authorizeApproval(tx, { personId: authorizedBy, permission: "sale.refund" });
          const rectify = await authorizeApproval(tx, {
            personId: authorizedBy,
            permission: "sale.rectify",
          });
          await check(tx, seat, booking, core);
          return { rectify: { ...rectify, viaOverride } };
        },
        open: async (tx, reading, _part, authorization) => {
          const preview = await checkCorrectionOpenable(
            tx,
            deps.backend,
            cfg,
            reading,
            saleId,
            { gross: payment.amount },
            decimalToCents(payment.amount),
          );
          const row = await insertCorrection(
            tx,
            { deps: refundDeps, cfg, actor: { personId, authorization } },
            saleId,
            { submissionId },
            preview,
            print,
            payment.invoiceNumber,
            reading.instant.toISOString(),
          );
          return {
            correction: await readInvoiceCorrection(tx, deps.backend, cfg, row.id),
            replayed: false,
          };
        },
        parts: [
          {
            part,
            refund: (correctionId) => ({
              actor: { requestedBy: personId, authorizedBy },
              request: {
                submissionId,
                tenderId: part.way,
                appliedAmount: payment.amount,
                tipAmount: "0.00",
                reason: payment.invoiceNumber,
                invoiceCorrection: { id: correctionId, requestId: submissionId },
              },
            }),
          },
        ],
      });
      if (!result.refusal && result.parts[0]?.state !== "not_started")
        await authorized(
          session,
          id,
          body,
          async (tx, { seat, booking }) => {
            if (booking.status === "booked") await seat.cancel(tx, id, core);
          },
          "give_back",
        );
      return c.json(result);
    }
    const settlement =
      action === "cancel" && (body.payments !== undefined || body.deposit !== undefined)
        ? readBookingSettlement(body)
        : undefined;
    if (settlement) await assertRequestDevice(deps, c, session);
    if (settlement?.deposit === "give_back") {
      // Only check this booking's receipts. The provider wait is outside the write
      // transaction, so recheck access when settling the confirmed amounts.
      const receipts = await authorized(
        session,
        id,
        body,
        async (tx) =>
          tx
            .select({ saleId: bookingAdvances.advanceSaleId })
            .from(bookingAdvances)
            .where(eq(bookingAdvances.bookingId, id)),
        settlement.deposit,
      );
      const refundProviderFor = refundProvidersOf({
        simulator: deps.refundSimulator ?? deps.cardProvider,
        pool: deps.pool,
      });
      for (const receipt of receipts) {
        if (settlement.payments.some((p) => p.saleId === receipt.saleId))
          await checkBeforeRefund({ ...deps, log, refundProviderFor }, receipt);
      }
    }
    let receiptFailed = false;
    await authorized(
      session,
      id,
      body,
      async (tx, { seat }, current, authorizedBy, override) => {
        if (!change) {
          if (!settlement) return seat.cancel(tx, id, core);
          if (settlement.place && settlement.place !== "outside_waitron") {
            assertTakesTender(current.device, "cash");
            assertProfileAction(current.device, "open-cash-drawer");
          }
          return seat.cancel(tx, id, core, async (saleIds) => {
            const cfg = requestCfg(deps.cfg, current);
            const credits = await creditBookingAdvances(tx, { ...deps, log }, cfg, {
              ...settlement,
              saleIds,
              outcome: settlement.deposit === "give_back" ? "given_back" : "kept",
              personId: current.personId,
              authorizedBy,
              authz: { sessionId: current.sessionId, override },
            });
            for (const credit of credits) {
              const print = await readCorrectionReceiptPrint(tx, cfg, credit);
              if (print?.status === "not_queued" || print?.status === "failed") {
                receiptFailed = true;
                break;
              }
            }
          });
        }
        if (change.tableId) await checkZones(tx, current, [{ tableId: change.tableId }]);
        return seat.change(
          tx,
          id,
          change,
          bookingFloorServices.bookingTableOffLayout,
          bookingFloorServices.bookingRoom,
        );
      },
      settlement && (settlement.deposit ?? "correct"),
    );
    return receiptFailed ? c.json({ receiptFailed }) : c.body(null, 204);
  }
  async function authorized<T>(
    session: Session,
    id: string,
    body: Body,
    write: (
      tx: Transaction,
      target: Awaited<ReturnType<typeof found>>,
      current: Session,
      authorizedBy: string,
      override: ReturnType<typeof withCheck>,
    ) => Promise<T>,
    settlement?: "keep" | "give_back" | "correct",
  ) {
    const override = parseOverrideField(body.override);
    const authz = { sessionId: session.sessionId, permission: "booking.manage" };
    const attempts = overridePinAttempts(pinThrottle, session.deviceId);
    const toCheck = await overrideToCheck(deps.db, authz, override, !!settlement);
    return withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
      (settlement ? core.withIssuance : withTransaction)(deps.db, async (tx) => {
        const current = await recheckFireSession(tx, session);
        const target = await found(tx, current, id);
        const credential = withCheck(override, checked);
        const { authorizedBy: personId } =
          settlement && credential
            ? await authorizeByPin(
                tx,
                { permission: authz.permission, override: credential },
                attempts,
              )
            : await authorize(tx, { ...authz, override: credential }, attempts);
        if (settlement) {
          await authorizeApproval(tx, { personId, permission: "sale.rectify" });
          if (settlement === "give_back")
            await authorizeApproval(tx, { personId, permission: "sale.refund" });
        }
        return write(tx, target, current, personId, credential);
      }),
    );
  }

  app.post("/api/bookings/:id/payments", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      assertTakesTender(session.device, "reader-card");
      const id = bookingId(c);
      const body = await readJsonBody<Body>(c);
      const request = readReaderRequest(body);
      const simulationOutcome = readSimulation(body);
      if (simulationOutcome !== undefined && deps.cardProvider?.provider !== "simulator")
        throw invalid("simulationOutcome");
      const { submissionId: billId, amount, delivery } = request;
      function checkDevice({ device }: Session) {
        assertTakesTender(device, "reader-card");
        if (delivery.medium === "print")
          assertProfileAction(device, "print-receipt", "invoice_delivery");
      }
      checkDevice(session);
      const readerId =
        body.readerId === undefined
          ? undefined
          : requireBodyUuid(body.readerId, "readerId").toLowerCase();
      const print = fingerprint({
        bookingId: id,
        ...request,
        ...(simulationOutcome && { simulationOutcome }),
        readerId: readerId ?? null,
      });
      const cfg = requestCfg(deps.cfg, session);
      const operator = { personId: session.personId };
      const existing = async (tx: Transaction | typeof deps.db) =>
        (
          await tx
            .select({ id: workingOrders.id })
            .from(workingOrders)
            .where(eq(workingOrders.id, billId))
        )[0];
      const reader = (await existing(deps.db))
        ? undefined
        : await readerDeps(session, cfg, `${billId}/${billId}`, readerId);
      let release: (() => void) | undefined;
      try {
        const full = await diskFullBeforePayment(deps);
        const begun = await authorized(
          session,
          id,
          body,
          async (tx, { seat, booking }, current) => {
            checkDevice(current);
            await authorize(tx, { sessionId: session.sessionId, permission: "payment.take" });
            if (await existing(tx)) {
              const { payment } = await findSubmission(tx, billId, billId);
              if (payment?.fingerprint !== print)
                throw new AppError("submission.id_reused", { submissionId: billId });
              const result = await resultOf(tx, deps, cfg, payment, null, null);
              if (
                payment.state === "failed" &&
                (await findPaymentByBillPayment(tx, payment.id))?.state === "failed"
              )
                result.outcome = "declined";
              return { kind: "replay" as const, result };
            }
            if (
              !reader ||
              (
                await tx
                  .select({ id: bookingAdvances.submissionId })
                  .from(bookingAdvances)
                  .where(eq(bookingAdvances.submissionId, billId))
              ).length
            )
              throw new AppError("submission.id_reused", { submissionId: billId });
            if (!reader.deps.readerId && reader.deps.provider.provider !== "simulator")
              throw new AppError("reader.not_found", { id: readerId ?? "" });
            if (booking.status !== "booked")
              throw new AppError("booking.invalid_transition", { bookingId: id });
            if (await seat.pendingReaderPayment(tx, id))
              throw new AppError("booking.payments_changed", {});
            if (full || deps.disk?.noted()) refuseForDiskStop(log, billId);
            await requireEconomicWrite(tx, cfg, deps.admission);
            const reading = (await prepareIssueClock(tx, cfg, deps.clock)).now();
            await deps.backend.refuseUntilRecordable(tx, reading);
            deps.backend.assertRecordableAt(reading);
            const { printer, recipient } = await bookingDocument(tx, deps, cfg, {
              ...request,
              bookingId: id,
              tableId: booking.tableId,
            });
            if (recipient) await requireTaxpayerDomicile(tx);
            await createOpenOrder(tx, cfg, billId, [], null, {
              existingService: true,
              invoiceChoice: {
                invoiceType: recipient ? "F1" : "F2",
                recipient,
                recipientNameMaxLength: deps.backend.recipientNameMaxLength,
              },
              bookingAdvance: {
                advanceBookingId: id,
                advanceBookingDate: booking.bookingDate,
                advancePartySize: booking.partySize,
                advanceTableId: booking.tableId,
                invoiceDelivery:
                  delivery.medium === "email"
                    ? { ...delivery, ...operator }
                    : printer?.kind === "receipt"
                      ? { medium: "receipt", printerId: delivery.printerId }
                      : { medium: "a4", pagePrinterId: delivery.printerId, ...operator },
              },
            });
            const req = {
              submissionId: billId,
              kind: "contribution" as const,
              method: "card" as const,
              entry: "reader" as const,
              ...(simulationOutcome && { simulationOutcome }),
              amount,
              applied: amount,
              tip: decimal("0.00"),
              expectedEdit: null,
            };
            const payment = await storeBillPayment(tx, req, req, {
              workingOrderId: billId,
              fingerprint: print,
              requestedBy: session.personId,
              state: "pending",
              receivedAt: null,
              ...cfg.origin,
            });
            release = claimReaderPayment(deps.db, payment.id);
            return { kind: "collect" as const, workingOrderId: billId, req, operator, payment };
          },
        );
        return c.json(
          begun.kind === "replay"
            ? begun.result
            : await collectBegunReaderPayment(reader!.deps, cfg, begun),
        );
      } finally {
        release?.();
        reader?.done();
      }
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
        const pendingReaderPayment = await seat.pendingReaderPayment(tx, id);
        const [paid] = await seat.withPayments(tx, [booking], core);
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
            paymentDay: await isBookingPaymentDay(tx, deps.clock.now().instant, booking),
            payments: paid!.payments,
            ...(pendingReaderPayment && { pendingReaderPayment }),
          },
          emailAvailable: (await core.readBookingPaymentDelivery(tx, tableId)).emailAvailable,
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
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const current = await recheckFireSession(tx, session);
          const { seat, booking } = await found(tx, current, id);
          return assignBookingPayments(
            tx,
            deps,
            current,
            seat,
            booking,
            body,
            async () => (await seat.withPayments(tx, [booking], core))[0]!.payments,
          );
        }),
      );
    }),
  );
  app.patch("/api/bookings/:id", (c) =>
    runBodyIds("table.not_found")(c, log, () => manage(c, "change")),
  );
  app.post("/api/bookings/:id/cancel", (c) => run(c, log, () => manage(c, "cancel")));
}
