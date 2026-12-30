import { mountTillBookingApi } from "./till-booking-api.js";
import { checkBeforeRefund } from "./counted-refunds.js";
import { stopPhonePayment } from "./online-payment.js";
import { closeMissingCharge } from "./missing-reader-charge.js";
import { mountRestoredCard } from "./bill-payments-restored.js";
import { issueCountedBill } from "./meal-end.js";
import { claimLive, perDatabase } from "./live-in-process.js";
import { readOutsideCardDetails, type OutsideCardDetails } from "./outside-card.js";
import { parseBillEditExpected, parseBillEditExpecteds } from "./bill-editing.js";
import { eq } from "drizzle-orm";
import {
  canChooseReaderPayment,
  isBookingPayment,
  seatedReservations,
} from "./bill-payment-rows.js";
import type { Context, Hono } from "hono";
import { billPayments, type Transaction, withTransaction } from "@waitron/db";
import { withIssuanceTransaction } from "@waitron/core";
import { authorize, listActivePersonsWithPermission, type PinThrottle } from "@waitron/identity";
import { findPaymentByBillPayment, type RequestReaderStop } from "@waitron/payments";
import { AppError, decimal } from "@waitron/shared";
import { profileAllows } from "@waitron/layouts";
import { readRawJsonBody, requireString, requireUuidParam } from "@waitron/server-kit";
import { parseChangedDishDiscounts } from "./bill-discounts-rewrite.js";
import type { Approver } from "./approver-pin.js";
import {
  checkChangedDishApprover,
  countRecordedChangedDishApprover,
  parseDiscountApprover,
} from "./changed-dish-approver.js";
import { requireDining } from "./order-dining.js";
import { OUTSIDE_WAITRON } from "./give-back-read.js";
import { invalid, ZERO } from "./bill-allocation.js";
import {
  closeZeroBill,
  findSubmission,
  previewBillPayment,
  takeBillPayment,
} from "./bill-payments.js";
import { takeReaderBillPayment, type ReaderBillPaymentDeps } from "./bill-reader-payment.js";
import { readTillBill } from "./guest-split.js";
import type {
  BillPaymentAsk,
  BillPaymentRequest,
  CounterPaymentBasket,
} from "./bill-payment-types.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { settleFromProviderRow } from "./bill-payments-loop.js";
import {
  earlierItemsBill,
  payForItems,
  previewPayForItems,
  type ItemPick,
  type ItemsOperator,
  type PayForItemsAsk,
  type PayForItemsRequest,
} from "./pay-for-items.js";
import { invoiceEmailAvailableFor, isEmailDelivery } from "./invoice-choice-delivery.js";
import { itemsOnFullDisk } from "./pay-for-items-full-disk.js";
import { itemsInvoiceDelivery, parseItemsInvoice } from "./pay-for-items-invoice.js";
import {
  readRefundPayment,
  refundPayment,
  refundProvidersOf,
  refundTender,
} from "./bill-refunds.js";
import { parseRefundReceiptWay } from "./refund-receipt-way.js";
import { keepOverpaidAsTip } from "./bill-overpaid.js";
import { takeOffBookingAdvance } from "./booking-advance-take-off.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import { parseRefund } from "./bill-refund-request.js";
import { assertTakesRequest, closesOrMayPay, requirePaymentTaker } from "./close-bill-access.js";
import { assertProfileAction, assertTakesTender, takesPayments } from "./device-session.js";
import { readGuestCountChoice } from "./receipt-guests.js";
import type { Logger } from "./logger.js";
import { resolveCardCollector } from "./till-card-collector.js";
import { resolveHttpOrderZone } from "./till-order-zones.js";
import {
  moneyField,
  overridePinAttempts,
  parseClosedZoneConfirmation,
  parseOutsideNote,
  parseOverrideField,
  requireRevision,
  submissionIdOf,
} from "./till-request-fields.js";
import { runBodyIds } from "./till-api-errors.js";
import type { Run } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { sendingCfg } from "./made-here.js";
import { requestCfg } from "./request-config.js";
import {
  assertStillSignedIn,
  assertRequestDevice,
  isUuid,
  maySeeCorrectionAddress,
  requireSession,
} from "./till-session.js";
import "./errors.js";
import { parseLateSend, withLateSendCheck } from "./late-send.js";
import {
  checkCustomItemApproval,
  parseCustomItemApproval,
  recordedCustomItemApproval,
} from "./custom-item-approval.js";
import type { CustomItemConfirmation } from "./custom-item.js";
import { gateZones } from "./zone-access.js";
import { parseShownInvoice } from "./merge-invoice.js";

export { submissionIdOf };

export function optionalMoney(value: unknown, field: string): string | undefined {
  return value === undefined ? undefined : moneyField(value, field);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) throw invalid(field);
  return value as T;
}

export function asObject(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw invalid("body");
  return raw as Record<string, unknown>;
}

/** The ask a preview and a payment share, refused field by field as `management.request_invalid`. */
function parseAsk(body: Record<string, unknown>): BillPaymentAsk {
  const kind = oneOf(body.kind, ["contribution", "share"] as const, "kind");
  const method = oneOf(body.method, ["cash", "card"] as const, "method");
  const ask: BillPaymentAsk = {
    kind,
    method,
    expectedEdit: body.expectedEdit == null ? null : parseBillEditExpected(body.expectedEdit),
  };
  if (body.dining !== undefined) ask.dining = requireDining(body.dining);
  if (kind === "contribution") ask.amount = moneyField(body.amount, "amount");
  else if (body.amount !== undefined) throw invalid("amount");
  if (kind === "share") {
    if (typeof body.shareOf !== "number" || !Number.isInteger(body.shareOf) || body.shareOf < 1) {
      throw invalid("shareOf");
    }
    ask.shareOf = body.shareOf;
  } else if (body.shareOf !== undefined) throw invalid("shareOf");
  if (method === "cash") ask.tendered = moneyField(body.tendered, "tendered");
  else if (body.tendered !== undefined) throw invalid("tendered");
  if (method === "cash" && body.addedTip !== undefined) throw invalid("addedTip");
  const addedTip = optionalMoney(body.addedTip, "addedTip");
  if (addedTip !== undefined) ask.addedTip = addedTip;
  return ask;
}

function receiptChoice(body: Record<string, unknown>) {
  if (body.noReceiptRequest === undefined) return {};
  if (typeof body.noReceiptRequest !== "boolean") throw invalid("noReceiptRequest");
  return { noReceiptRequest: body.noReceiptRequest };
}

function parseRequest(body: Record<string, unknown>): BillPaymentRequest {
  const counter = body.basket !== undefined;
  const request: BillPaymentRequest = {
    ...parseAsk(body),
    ...receiptChoice(body),
    submissionId: submissionIdOf(body),
    applied: counter ? ZERO : moneyField(body.applied, "applied"),
    tip: counter ? ZERO : moneyField(body.tip, "tip"),
  };
  if (body.revision !== undefined) request.revision = requireRevision(body.revision);
  if (counter && (request.kind !== "share" || request.shareOf !== 1)) throw invalid("kind");
  if (body.receiptLanguage !== undefined)
    request.receiptLanguage = requireString(body.receiptLanguage, "receiptLanguage");
  if (body.ownReceipt !== undefined) {
    if (typeof body.ownReceipt !== "boolean") throw invalid("ownReceipt");
    request.ownReceipt = body.ownReceipt;
  }
  const invoice = parseItemsInvoice(body.invoice);
  if (invoice !== undefined) {
    if (request.ownReceipt !== true) throw invalid("invoice");
    request.invoice = invoice;
  }
  const guestCount = readGuestCountChoice(body.guestCount);
  if (guestCount !== undefined) request.guestCount = guestCount;
  const shownInvoice = parseShownInvoice(body.shownInvoice);
  if (shownInvoice !== undefined) request.shownInvoice = shownInvoice;
  if (request.method === "card") {
    request.entry = oneOf(body.entry, ["manual", "reader"] as const, "entry");
  } else if (body.entry !== undefined) {
    throw invalid("entry");
  }
  Object.assign(
    request,
    readCardEntry(body, request.entry === "manual", request.entry === "reader"),
  );
  return request;
}

/** A card's entry details: an outside card's details and reference only when it is hand-keyed,
 * and a reader's fields only on a reader. */
function readCardEntry(
  body: Record<string, unknown>,
  handKeyed: boolean,
  reader: boolean,
): OutsideCardDetails &
  Pick<BillPaymentRequest, "externalRef" | "otherCardMachineId" | "simulationOutcome"> {
  const entry: ReturnType<typeof readCardEntry> = readOutsideCardDetails(body, handKeyed);
  const id = body.otherCardMachineId;
  if (id !== undefined) {
    if (
      !handKeyed ||
      typeof id !== "string" ||
      id === "" ||
      body.externalMachine !== undefined ||
      body.externalProvider !== undefined
    )
      throw invalid("otherCardMachineId");
    entry.otherCardMachineId = id;
  }
  if (body.externalRef !== undefined) {
    if (!handKeyed || typeof body.externalRef !== "string") throw invalid("externalRef");
    entry.externalRef = body.externalRef;
  }
  if (reader) {
    if (body.simulationOutcome !== undefined)
      entry.simulationOutcome = oneOf(
        body.simulationOutcome,
        ["captured", "declined", "attempting"] as const,
        "simulationOutcome",
      );
  } else {
    const stray = (["readerId", "simulationOutcome"] as const).find(
      (field) => body[field] !== undefined,
    );
    if (stray !== undefined) throw invalid(stray);
  }
  return entry;
}

function parsePicks(value: unknown): ItemPick[] {
  if (!Array.isArray(value)) throw invalid("picks");
  return value.map((entry: unknown) => {
    const pick =
      typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : null;
    if (
      pick === null ||
      typeof pick.lineId !== "string" ||
      !isUuid(pick.lineId) ||
      (pick.quantity !== undefined && typeof pick.quantity !== "string")
    )
      throw invalid("picks");
    return pick.quantity === undefined
      ? { lineId: pick.lineId.toLowerCase() }
      : { lineId: pick.lineId.toLowerCase(), quantity: pick.quantity as string };
  });
}

/** Pay for items' ask, shared by its preview and its payment. */
function parseItemsAsk(body: Record<string, unknown>): PayForItemsAsk {
  const method = oneOf(body.method, ["cash", "card"] as const, "method");
  const ask: PayForItemsAsk = { picks: parsePicks(body.picks), method };
  if (method === "cash") ask.tendered = moneyField(body.tendered, "tendered");
  else if (body.tendered !== undefined) throw invalid("tendered");
  if (method === "cash" && body.addedTip !== undefined) throw invalid("addedTip");
  const addedTip = optionalMoney(body.addedTip, "addedTip");
  if (addedTip !== undefined) ask.addedTip = addedTip;
  if (body.entry !== undefined) {
    if (method !== "card") throw invalid("entry");
    ask.entry = oneOf(body.entry, ["reader"] as const, "entry");
  }
  const invoice = parseItemsInvoice(body.invoice);
  if (invoice !== undefined) ask.invoice = invoice;
  return ask;
}

function parseItemsPayment(body: Record<string, unknown>): PayForItemsRequest {
  const request: PayForItemsRequest = {
    ...parseItemsAsk(body),
    ...receiptChoice(body),
    submissionId: submissionIdOf(body),
    expectedEdits: parseBillEditExpecteds(body.expectedEdits),
    applied: moneyField(body.applied, "applied"),
    tip: moneyField(body.tip, "tip"),
  };
  if (body.expectedPartyRevision !== undefined)
    request.expectedPartyRevision = requireRevision(
      body.expectedPartyRevision,
      "expectedPartyRevision",
    );
  if (body.partyId !== undefined) {
    if (typeof body.partyId !== "string" || !isUuid(body.partyId)) throw invalid("partyId");
    request.partyId = body.partyId.toLowerCase();
  }
  const shownInvoice = parseShownInvoice(body.shownInvoice);
  if (shownInvoice !== undefined) request.shownInvoice = shownInvoice;
  const handKeyed = request.method === "card" && request.entry === undefined;
  Object.assign(request, readCardEntry(body, handKeyed, request.entry === "reader"));
  return request;
}

/** The reader a card is charged on: the one the body names, else the device's own. */
function parseReaderId(body: Record<string, unknown>): string | undefined {
  if (body.readerId === undefined) return undefined;
  if (typeof body.readerId !== "string" || !isUuid(body.readerId)) throw invalid("readerId");
  return body.readerId;
}

export function requireBillParam(id: string): string {
  if (!isUuid(id)) throw new AppError("working_order.not_found", { workingOrderId: id });
  return id;
}

const choosingReaderPayment = perDatabase(() => new Set<string>());

/**
 * The bill payment routes (bill payments design §3.6, §5.1, §6, §7), behind the till session. A
 * payment, and the invoice it completes, names the requesting device.
 */
export function mountBillPaymentsApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  pinThrottle: PinThrottle,
): void {
  mountRestoredCard(app, deps, log, run, pinThrottle);
  const simulation = (body: Record<string, unknown>) =>
    readCardEntry(body, false, true).simulationOutcome;
  mountTillBookingApi(app, deps, log, pinThrottle, readerDeps, simulation);
  const readerStops = new Map<
    string,
    { sessionId: string; deviceId: string; stop: RequestReaderStop }
  >();
  const runBodyLines = runBodyIds("tab.line_not_found");
  const runPayment = runBodyIds("tab.line_not_found", "course.not_found");
  const fiscal = {
    db: deps.db,
    cfg: deps.cfg,
    backend: deps.backend,
    admission: deps.admission,
    clock: deps.clock,
    log,
    attendance: deps.attendance,
    paymentsEnabled: deps.paymentsEnabled,
    invoiceEmailAvailable: deps.invoiceEmailAvailable,
  };

  /**
   * What a reader payment is collected with: the device's reader, or the one the body names, and
   * the stop the cancel route finds under `stopKey` while the reader waits, removed by `done`.
   */
  async function readerDeps(
    session: Awaited<ReturnType<typeof requireSession>>,
    saleCfg: DeviceRequestConfig,
    stopKey: string,
    readerId: string | undefined,
  ): Promise<{ deps: ReaderBillPaymentDeps; done: () => void }> {
    const { sessionId, device } = session;
    const { provider, reader } = await resolveCardCollector(deps, device.deviceId, readerId);
    let activeStop: RequestReaderStop | undefined;
    return {
      deps: {
        ...fiscal,
        provider,
        onReaderCheckout(stop) {
          activeStop = stop;
          readerStops.set(stopKey, { sessionId, deviceId: device.deviceId, stop });
        },
        settleCapturedReplay: async (tx, paymentId, now, guestCount, waitForReceipt) => {
          const settled = await settleFromProviderRow(
            tx,
            { ...fiscal, cfg: saleCfg },
            paymentId,
            now,
            guestCount,
            waitForReceipt,
          );
          return settled.settled === "received" ? settled.invoice : null;
        },
        ...(reader === undefined ? {} : { readerRef: reader.providerRef, readerId: reader.id }),
        deviceProfileId: device.deviceProfileId,
        ...(deps.disk === undefined ? {} : { disk: deps.disk }),
        sayCardChargedNotRecorded: true,
      },
      done: () => {
        if (activeStop !== undefined && readerStops.get(stopKey)?.stop === activeStop)
          readerStops.delete(stopKey);
      },
    };
  }

  function logCollectionFailed(requestId: string, orderId: string, outcome: string): void {
    if (
      outcome === "declined" ||
      outcome === "failed" ||
      outcome === "timeout" ||
      outcome === "network_unavailable"
    )
      log("warn", "payment.collection_failed", { requestId, orderId, outcome });
  }

  app.get("/api/working-orders/:id/payments", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = requireBillParam(c.req.param("id"));
      await gateZones(deps, session, [{ orderId: id }]);
      const now = deps.clock.now().instant;
      return c.json(await withTransaction(deps.db, (tx) => readTillBill(tx, deps, id, now)));
    }),
  );

  app.post("/api/working-orders/:id/payments/preview", (c) =>
    runBodyLines(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = requireBillParam(c.req.param("id"));
      await gateZones(deps, session, [{ orderId: id }]);
      const ask = parseAsk(asObject(await readRawJsonBody<unknown>(c)));
      return c.json(
        await previewBillPayment(
          { ...fiscal, disk: deps.disk },
          requestCfg(deps.cfg, session),
          id,
          ask,
          session.personId,
        ),
      );
    }),
  );

  app.post("/api/working-orders/:id/payments", (c) =>
    runPayment(c, log, async () => {
      const session = await requireSession(deps, c);
      const closing = await closesOrMayPay(deps.db, c, session);
      await assertRequestDevice(deps, c, session);
      const { personId, sessionId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const id = requireBillParam(c.req.param("id"));
      await gateZones(deps, session, [{ orderId: id }]);
      const body = asObject(await readRawJsonBody<unknown>(c));
      const request = parseRequest(body);
      const device = session.device;
      if (!closing) assertTakesRequest(device, request);
      else if (!profileAllows(device, "take-orders"))
        await requirePaymentTaker(deps.db, session, request);
      const readerId = request.entry === "reader" ? parseReaderId(body) : undefined;
      if (
        request.entry === "reader" &&
        request.simulationOutcome !== undefined &&
        deps.cardProvider?.provider !== "simulator"
      ) {
        throw invalid("simulationOutcome");
      }
      if (request.invoice !== undefined) {
        assertProfileAction(device, "take-orders");
        const delivery = itemsInvoiceDelivery(request.invoice);
        // Read before the payment's transaction, and not for a resend, which answers as the first did.
        request.invoiceEmailAvailable = false;
        if (
          isEmailDelivery(delivery) &&
          (await findSubmission(deps.db, id, request.submissionId)).payment === undefined
        ) {
          try {
            request.invoiceEmailAvailable = await invoiceEmailAvailableFor(
              deps.db,
              delivery,
              deps.invoiceEmailAvailable,
            );
          } catch (error) {
            request.invoiceEmailUnreadable = { error };
          }
        }
      }
      const saleCfg = sendingCfg(cfg, c, device);
      const operator = { personId, sessionId };
      let basket: CounterPaymentBasket | undefined;
      let lateSend: ReturnType<typeof parseLateSend>;
      let approval: ReturnType<typeof parseCustomItemApproval>;
      let discountApprover: Approver | undefined;
      if (body.basket !== undefined) {
        assertProfileAction(device, "take-orders");
        const draft = asObject(body.basket);
        if (!Array.isArray(draft.lines)) throw invalid("lines");
        const zoneId = await resolveHttpOrderZone(
          deps,
          session,
          draft.lines.length,
          draft.zoneId === undefined
            ? undefined
            : requireUuidParam(requireString(draft.zoneId, "zoneId"), "ServiceZoneId"),
        );
        if (zoneId !== undefined) await gateZones(deps, session, [{ zoneId }]);
        if (draft.kitchenNote != null && typeof draft.kitchenNote !== "string")
          throw invalid("kitchenNote");
        const revision = draft.revision === undefined ? undefined : requireRevision(draft.revision);
        if (draft.label !== undefined && typeof draft.label !== "string") throw invalid("label");
        request.dining = requireDining(body.dining);
        lateSend = parseLateSend(draft.lateSend);
        approval = parseCustomItemApproval(draft.customItemApproval);
        discountApprover = parseDiscountApprover(draft.discountApprover);
        const confirmation = parseClosedZoneConfirmation(
          draft.closedZoneId,
          personId,
          draft.closedOrder,
        );
        basket = {
          lines: draft.lines,
          revision,
          label: draft.label,
          zoneId,
          kitchenNote: draft.kitchenNote as string | null | undefined,
          closedZoneId: confirmation.zoneId,
          closedOrder: confirmation.closedOrder,
          invoiceType: draft.invoiceType,
          recipient: draft.recipient,
          changedDishDiscounts: parseChangedDishDiscounts(draft.changedDishDiscounts),
        };
      }
      if (closing) {
        const settled = await closeZeroBill(
          { ...fiscal, disk: deps.disk },
          { ...saleCfg, ...parseRefundReceiptWay(id, body.receipt) },
          id,
          request,
          operator,
        );
        if (settled.correction && !(await maySeeCorrectionAddress(deps, c, session)))
          delete settled.correction.recipient;
        return c.json(settled);
      }
      let customItemConfirmation: CustomItemConfirmation | undefined;
      if (basket !== undefined) {
        // Without an approval or a discount approver, a recorded payment's retry is answered before
        // any confirmation runs.
        const recorded =
          (approval !== undefined || discountApprover !== undefined) &&
          (await findSubmission(deps.db, id, request.submissionId)).payment !== undefined;
        basket.discountApproverId = await (
          recorded ? countRecordedChangedDishApprover : checkChangedDishApprover
        )(deps.db, session, pinThrottle, {
          answers: basket.changedDishDiscounts,
          approver: discountApprover,
        });
        customItemConfirmation = await (
          recorded ? recordedCustomItemApproval : checkCustomItemApproval
        )(deps.db, session, pinThrottle, approval);
      }
      if (request.entry !== "reader") {
        return c.json(
          await withLateSendCheck(deps.db, session, pinThrottle, lateSend, (late) =>
            takeBillPayment(
              { ...fiscal, disk: deps.disk },
              saleCfg,
              id,
              request,
              operator,
              basket === undefined
                ? undefined
                : { ...basket, lateSend: late, customItemConfirmation },
            ),
          ),
        );
      }
      const reading = await readerDeps(session, saleCfg, `${id}/${request.submissionId}`, readerId);
      const outcome = await withLateSendCheck(deps.db, session, pinThrottle, lateSend, (late) =>
        takeReaderBillPayment(
          reading.deps,
          saleCfg,
          id,
          request,
          operator,
          basket === undefined ? undefined : { ...basket, lateSend: late, customItemConfirmation },
        ),
      ).finally(reading.done);
      logCollectionFailed(c.get("requestId"), id, outcome.outcome);
      return c.json(outcome);
    }),
  );

  app.post("/api/working-orders/:id/item-payments/preview", (c) =>
    runBodyLines(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = requireBillParam(c.req.param("id"));
      await gateZones(deps, session, [{ orderId: id }]);
      const ask = parseItemsAsk(asObject(await readRawJsonBody<unknown>(c)));
      const saleCfg = sendingCfg(requestCfg(deps.cfg, session), c, session.device);
      const operator = { personId: session.personId, sessionId: session.sessionId };
      return c.json(
        await itemsOnFullDisk(c.get("venueDiskFull"), () =>
          previewPayForItems(
            { ...fiscal, disk: deps.disk },
            saleCfg,
            id,
            ask,
            operator,
            session.device,
            deps.invoiceEmailAvailable,
          ),
        ),
      );
    }),
  );

  app.post("/api/working-orders/:id/item-payments", (c) =>
    runBodyLines(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      const { personId, sessionId } = session;
      const id = requireBillParam(c.req.param("id"));
      await gateZones(deps, session, [{ orderId: id }]);
      const body = asObject(await readRawJsonBody<unknown>(c));
      const request = parseItemsPayment(body);
      assertTakesRequest(session.device, request);
      const saleCfg = sendingCfg(requestCfg(deps.cfg, session), c, session.device);
      const approver = parseOverrideField(body.approver, "approver");
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const toCheck = await overrideToCheck(
        deps.db,
        { sessionId, permission: "sale.rectify" },
        approver,
      );
      const onFullDisk = <T>(work: (operator: ItemsOperator) => Promise<T>) =>
        withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
          itemsOnFullDisk(
            c.get("venueDiskFull"),
            () => work({ personId, sessionId, attempts, approver: withCheck(approver, checked) }),
            () => deps.disk?.noteRefused(),
          ),
        );
      if (request.entry !== "reader")
        return c.json(
          await onFullDisk((operator) =>
            payForItems(
              { ...fiscal, disk: deps.disk },
              saleCfg,
              id,
              request,
              operator,
              session.device,
              deps.invoiceEmailAvailable,
            ),
          ),
        );
      if (request.simulationOutcome !== undefined && deps.cardProvider?.provider !== "simulator") {
        throw invalid("simulationOutcome");
      }
      const reading = await readerDeps(
        session,
        saleCfg,
        `${id}/${request.submissionId}`,
        parseReaderId(body),
      );
      const paid = await onFullDisk((operator) =>
        payForItems(
          reading.deps,
          saleCfg,
          id,
          request,
          operator,
          session.device,
          deps.invoiceEmailAvailable,
        ),
      ).finally(reading.done);
      logCollectionFailed(c.get("requestId"), id, paid.payment.outcome);
      return c.json(paid);
    }),
  );

  async function bookingReservation(tx: Transaction, id: string, submissionId: string) {
    return (await seatedReservations(tx, [id])).find(({ row }) => row.submissionId === submissionId)
      ?.row;
  }

  const checkReader = (c: Context, choice?: "count-paid" | "replace") =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, choice ? { permission: "payment.take" } : {});
      await assertRequestDevice(deps, c, session);
      if (choice) assertTakesTender(session.device, "reader-card");
      const id = requireBillParam(c.req.param("id") ?? "");
      await gateZones(deps, session, [{ orderId: id }]);
      const submissionId = submissionIdOf({ submissionId: c.req.param("submissionId") });
      const close =
        !choice &&
        (await readRawJsonBody<{ closeIfMissing?: boolean }>(c))?.closeIfMissing === true;
      const result = await withTransaction(deps.db, async (tx) => {
        const direct = await findSubmission(tx, id, submissionId);
        if (direct.payment !== undefined) return { payment: direct.payment, sourceId: undefined };
        const reservation = await bookingReservation(tx, id, submissionId);
        if (reservation) return { payment: reservation, sourceId: id };
        const earlier = await earlierItemsBill(tx, id, submissionId);
        if (close && !direct.refund && !earlier) {
          deps.admission.require();
          return { outcome: await closeMissingCharge(tx, id, submissionId) };
        }
        return {
          payment: earlier && (await findSubmission(tx, earlier.billId, submissionId)).payment,
          sourceId: earlier?.sourceId,
        };
      });
      if ("outcome" in result) return c.json(result);
      const { payment, sourceId } = result;
      if (!payment || payment.method !== "card") return c.json({ outcome: "unknown" });
      const billId = payment.workingOrderId;
      if (billId !== id) await gateZones(deps, session, [{ orderId: billId }]);
      if (sourceId && sourceId !== id) await gateZones(deps, session, [{ orderId: sourceId }]);
      if (payment.state !== "pending") return c.json({ outcome: payment.state, billId, sourceId });
      const choosing = choosingReaderPayment(deps.db);
      if (choice && choosing.has(payment.id)) return c.json({ outcome: "unavailable" });
      const release = choice && claimLive(choosing, payment.id);
      try {
        // Another till may have decided while we checked the zones. Read again before Stop.
        const { row, currentPayment } = await withTransaction(deps.db, async (tx) => ({
          row: await findPaymentByBillPayment(tx, payment.id),
          currentPayment: choice
            ? (await findSubmission(tx, billId, submissionId)).payment
            : payment,
        }));
        if (currentPayment?.id !== payment.id || currentPayment.workingOrderId !== billId)
          return c.json({ outcome: "unknown" });
        if (currentPayment.state !== "pending")
          return c.json({ outcome: currentPayment.state, billId, sourceId });
        if (!row) return c.json({ outcome: "unknown" });
        deps.admission.require();
        if (
          choice &&
          row.state === "attempting" &&
          !canChooseReaderPayment(currentPayment, row, deps.clock.now().instant)
        )
          return c.json({ outcome: "unavailable" });
        const active = readerStops.get(`${billId}/${submissionId}`);
        const stop =
          choice === "replace" &&
          row.state === "attempting" &&
          active?.sessionId === session.sessionId &&
          active.deviceId === session.deviceId
            ? await active.stop()
            : "unavailable";
        let checked = false;
        if (row.state === "attempting" && choice !== "count-paid") {
          const provider = await refundProvidersOf({
            simulator: deps.cardProvider,
            pool: deps.pool,
          })(row.provider);
          checked =
            (await provider?.checkPayment?.(
              row.paymentRef,
              deps.clock.now().instant,
              deps.collectionOwners?.() ?? {
                nodeId: deps.cfg.nodeId,
                takenOverFrom: [],
                unowned: false,
              },
            )) ?? false;
        }
        const outcome = await withIssuanceTransaction(
          deps.db,
          async (tx) => {
            const now = deps.clock.now().instant;
            const result = await settleFromProviderRow(
              tx,
              { ...fiscal, cfg: deps.cfg },
              payment.id,
              now,
            );
            if (result.settled !== "left") return result.settled;
            const current = (await findSubmission(tx, billId, submissionId)).payment;
            if (!current || current.id !== payment.id || current.workingOrderId !== billId)
              return "unknown";
            if (current.state !== "pending") return current.state;
            if (choice) {
              await assertStillSignedIn(tx, session);
              await authorize(tx, { sessionId: session.sessionId, permission: "payment.take" });
              if (
                (choice === "count-paid" && isBookingPayment(tx, current.id)) ||
                !canChooseReaderPayment(
                  current,
                  await findPaymentByBillPayment(tx, current.id),
                  now,
                )
              )
                return "unavailable";
            }
            if (checked || choice) {
              await tx
                .update(billPayments)
                .set({
                  ...(checked && { readerCheckedAt: now.toISOString() }),
                  ...(choice && {
                    readerChoice: choice,
                    readerChosenAt: now.toISOString(),
                    readerChosenBy: session.personId,
                  }),
                })
                .where(eq(billPayments.id, current.id));
            }
            if (choice === "count-paid")
              await issueCountedBill(
                tx,
                fiscal,
                requestCfg(deps.cfg, session),
                billId,
                session.personId,
              );
            return choice ?? "unknown";
          },
          log,
        );
        return c.json({ outcome, billId, sourceId, ...(choice === "replace" && { stop }) });
      } finally {
        release?.();
      }
    });
  app.post("/api/working-orders/:id/payments/:submissionId/check", (c) => checkReader(c));
  app.post("/api/working-orders/:id/payments/:submissionId/count-paid", (c) =>
    checkReader(c, "count-paid"),
  );
  app.post("/api/working-orders/:id/payments/:submissionId/replace", (c) =>
    checkReader(c, "replace"),
  );

  app.post("/api/working-orders/:id/payments/:submissionId/cancel", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      if (session.device !== null && !takesPayments(session.device))
        throw new AppError("device.forbidden_action", { action: "pay" });
      const id = requireBillParam(c.req.param("id"));
      await gateZones(deps, session, [{ orderId: id }]);
      const submissionId = submissionIdOf({ submissionId: c.req.param("submissionId") });
      const { payment } = await findSubmission(deps.db, id, submissionId);
      if (payment?.phoneId && payment.workingOrderId === id && payment.state === "pending") {
        return c.json({ outcome: await stopPhonePayment(deps, id, payment.id) });
      }
      assertTakesTender(session.device, "reader-card");
      const reservation = payment
        ? undefined
        : await withTransaction(deps.db, (tx) => bookingReservation(tx, id, submissionId));
      const billId = reservation?.workingOrderId ?? id;
      if (billId !== id) await gateZones(deps, session, [{ orderId: billId }]);
      const active = readerStops.get(`${billId}/${submissionId}`);
      if (active?.sessionId !== session.sessionId || active.deviceId !== session.deviceId)
        return c.json({ outcome: "unavailable" });
      return c.json({ outcome: await active.stop() });
    }),
  );

  app.post("/api/working-orders/:id/overpaid/keep-as-tip", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      const id = requireBillParam(c.req.param("id"));
      await gateZones(deps, session, [{ orderId: id }]);
      const body = asObject(await readRawJsonBody<unknown>(c));
      const submissionId = submissionIdOf(body);
      const ask = {
        overpaid: decimal(moneyField(body.overpaid, "overpaid")),
      };
      const saleCfg = sendingCfg(requestCfg(deps.cfg, session), c, session.device);
      await checkBeforeRefund(
        {
          ...fiscal,
          cfg: saleCfg,
          refundProviderFor: refundProvidersOf({
            simulator: deps.refundSimulator ?? deps.cardProvider,
            pool: deps.pool,
          }),
        },
        id,
      );
      return c.json(
        await withIssuanceTransaction(
          deps.db,
          (tx) =>
            keepOverpaidAsTip(tx, fiscal, saleCfg, id, submissionId, ask, {
              personId: session.personId,
              sessionId: session.sessionId,
            }),
          log,
        ),
      );
    }),
  );

  app.post("/api/working-orders/:id/booking-payments", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      const id = requireBillParam(c.req.param("id"));
      await gateZones(deps, session, [{ orderId: id }]);
      const body = asObject(await readRawJsonBody<unknown>(c));
      const submissionId = submissionIdOf(body);
      if (typeof body.advanceSaleId !== "string" || !isUuid(body.advanceSaleId))
        throw invalid("advanceSaleId");
      const advanceSaleId = body.advanceSaleId;
      if (body.keepDifference !== undefined && typeof body.keepDifference !== "boolean")
        throw invalid("keepDifference");
      const keepDifference = body.keepDifference === true;
      const { refundDifference } = body;
      if (
        refundDifference !== undefined &&
        (keepDifference || (refundDifference !== "cash" && refundDifference !== OUTSIDE_WAITRON))
      )
        throw invalid("refundDifference");
      const outsideNote = parseOutsideNote(body, refundDifference === OUTSIDE_WAITRON);
      const { drawer } = body;
      if (drawer !== undefined && typeof drawer !== "string") throw invalid("drawer");
      if (refundDifference === "cash") assertTakesTender(session.device, "cash");
      const permission = keepDifference
        ? "sale.rectify"
        : refundDifference === undefined
          ? undefined
          : "sale.refund";
      const expectedKept =
        permission === undefined ? undefined : moneyField(body.expectedKept, "expectedKept");
      const override = parseOverrideField(body.override);
      const saleCfg = sendingCfg(requestCfg(deps.cfg, session), c, session.device);
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const toCheck =
        permission === undefined
          ? undefined
          : await overrideToCheck(deps.db, { sessionId: session.sessionId, permission }, override);
      return c.json(
        await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
          withIssuanceTransaction(
            deps.db,
            (tx) =>
              takeOffBookingAdvance(
                tx,
                { ...fiscal, bookingPayments: deps.bookingPayments ?? [] },
                saleCfg,
                {
                  workingOrderId: id,
                  advanceSaleId,
                  submissionId,
                  keepDifference,
                  ...(refundDifference === undefined ? {} : { refundDifference }),
                  ...outsideNote,
                  ...(drawer === undefined ? {} : { drawer }),
                  requireDrawer:
                    refundDifference === "cash" &&
                    profileAllows(session.device, "open-cash-drawer"),
                  ...(expectedKept === undefined ? {} : { expectedKept: decimal(expectedKept) }),
                  override: withCheck(override, checked),
                },
                { personId: session.personId, sessionId: session.sessionId, attempts },
              ),
            log,
          ),
        ),
      );
    }),
  );

  // Like the drawer's list: any operator may see who could approve their refund.
  app.get("/api/refund-authorizers", (c) =>
    run(c, log, async () => {
      await requireSession(deps, c);
      return c.json(
        await withTransaction(deps.db, (tx) => listActivePersonsWithPermission(tx, "sale.refund")),
      );
    }),
  );

  app.post("/api/working-orders/:id/payments/:paymentId/refunds", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const { personId, sessionId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const id = requireBillParam(c.req.param("id"));
      await gateZones(deps, session, [{ orderId: id }]);
      const paymentId = c.req.param("paymentId");
      const body = asObject(await readRawJsonBody<unknown>(c));
      const paid = await readRefundPayment(deps.db, id, paymentId);
      const tender =
        body.outside === true ? undefined : body.cashInstead === true ? "cash" : refundTender(paid);
      assertTakesTender(session.device, tender);
      await assertRequestDevice(deps, c, session);
      const refund = parseRefund(body);
      if (tender === "cash" && profileAllows(session.device, "open-cash-drawer"))
        refund.requireDrawer = true;
      const saleCfg = {
        ...sendingCfg(cfg, c, session.device),
        ...parseRefundReceiptWay(id, body.receipt),
      };
      return c.json(
        await refundPayment(
          {
            ...fiscal,
            cfg: saleCfg,
            refundProviderFor: refundProvidersOf({
              simulator: deps.refundSimulator ?? deps.cardProvider,
              pool: deps.pool,
            }),
            clockUnconfirmed: deps.clockUnconfirmed,
          },
          saleCfg,
          id,
          paymentId,
          refund,
          { personId, sessionId, attempts: overridePinAttempts(pinThrottle, session.deviceId) },
          paid,
        ),
      );
    }),
  );
}
