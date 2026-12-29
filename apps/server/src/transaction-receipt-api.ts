import type { Hono } from "hono";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import {
  invoiceDeliveries,
  isReceiptPrinter,
  printers,
  printJobs,
  receiptReprints,
  receiptRollColumns,
  sales,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { enqueuePrintJob } from "@waitron/printing";
import { readJsonBody, requireBodyUuid } from "@waitron/server-kit";
import { AppError, isUuid, saleId as brandSaleId } from "@waitron/shared";
import { advancesTakenOff } from "./advance-taken-off.js";
import {
  assertDeviceCapability,
  assertMayEmailDocument,
  mayEmailDocument,
  type DeviceBinding,
} from "./device-session.js";
import { readOfferedPrinters } from "./document-printer-offers.js";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import type { Logger } from "./logger.js";
import {
  expireInvoiceDeliveryClaims,
  invoiceDeliveryClaimsDue,
  reserveInvoiceDelivery,
} from "./invoice-delivery.js";
import {
  requestEmailDelivery,
  requestPrintDelivery,
  retryEmailDelivery,
  switchToReceipt,
} from "./invoice-delivery-actions.js";
import { readInvoiceDeliveryState, readReceiptEmailDeliveries } from "./invoice-delivery-status.js";
import { originalsEmailMayEnd, owesFirstPaper } from "./owed-receipts.js";
import { reprintJobOn } from "./print-job-reprint.js";
import {
  deliveryTracked,
  isUndeliveredAdvance,
  listedCorrection,
  owesRecordedAdvance,
  owesUndeliveredAdvance,
  recordReceiptUndelivered,
} from "./receipt-undelivered.js";
import { canEmailInvoice } from "./invoice-email-contact.js";
import { deliversAsFullInvoice } from "./invoice-selection.js";
import { resendInvoicePrintJob } from "./invoice-print.js";
import {
  confirmReceiptHandover,
  enqueueOriginalReceipt,
  enqueueReceiptCopy,
  requireReceiptBytes,
  resolveReceiptPrinter,
  saleReceiptLayout,
  type DevicePrinter,
} from "./receipt-print.js";
import {
  invoicePrinterOffer,
  isReissue,
  owesInvoiceMadeFromReceipt,
  printOwedCredit,
} from "./reissue-credit-delivery.js";
import { requestCfg } from "./request-config.js";
import { requireRecipient } from "./till-request-fields.js";
import type { Run } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { assertRequestDevice, mayDeliverInvoice, requireSession } from "./till-session.js";
import { tillReceiptPreview } from "./till-receipt-preview.js";
import { correctionSaleOf } from "./sale-payments.js";
import { readTransactionReceipt, readTransactionReceiptWithBill } from "./transaction-receipt.js";
import { cancelsWhatItCorrects } from "./corrective-to-zero.js";
import { readOfferedReceiptLanguages } from "./venue-locale.js";
import { withEmailFailure } from "./unsent-email-cause.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";
/** Whether full invoice `sale` is a corrective or one {@link isReissue} names, which Find a bill may
 * email however it went out before. */
async function emailsFromFindABill(
  tx: Transaction,
  sale: { id: string; correctsSaleId: string | null },
): Promise<boolean> {
  return sale.correctsSaleId !== null || (await isReissue(tx, sale.id));
}
async function deliveryRequested(
  tx: Transaction,
  id: string,
  requestKey: string,
): Promise<boolean> {
  const [made] = await tx
    .select({ id: invoiceDeliveries.id })
    .from(invoiceDeliveries)
    .where(and(eq(invoiceDeliveries.saleId, id), eq(invoiceDeliveries.requestKey, requestKey)));
  return made !== undefined;
}
function parsedId(value: string): string {
  if (!isUuid(value)) throw new AppError("sale.not_found", { saleId: value });
  return value.toLowerCase();
}
export function mountTransactionReceiptApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  readEmailTransport: (tx: Transaction) => Promise<boolean>,
): void {
  async function orderlessSale(
    tx: Transaction,
    session: Parameters<typeof checkZones>[1],
    id: string,
  ) {
    const scope = await resolveTransactionScope(tx, id);
    const [sale] = await tx
      .select({
        id: sales.id,
        workingOrderId: sales.workingOrderId,
        counterpartyTaxId: sales.counterpartyTaxId,
        correctsSaleId: sales.correctsSaleId,
      })
      .from(sales)
      .where(eq(sales.id, id));
    if (sale === undefined || sale.workingOrderId !== null)
      throw new AppError("sale.not_found", { saleId: id });
    await checkZones(
      tx,
      session,
      scope.workingOrderIds.map((orderId) => ({ orderId })),
    );
    return sale;
  }

  /** Email may also carry a simplified invoice, so its routes here check the document first. The
   * `requestKey` of a delivery already made passes, so its repeat is answered once it has gone. */
  async function emailableSale(
    tx: Transaction,
    session: Parameters<typeof checkZones>[1] & { personId: string },
    id: string,
    requestKey: string,
  ): Promise<string> {
    const sale = await orderlessSale(tx, session, id);
    if (await owesUndeliveredAdvance(tx, id)) {
      // Keeps it tracked once this email ends whatever print it had.
      await recordReceiptUndelivered(tx, id, session.personId);
      return id;
    }
    if ((await listedCorrection(tx, id))?.owed) return id;
    if (await deliveryRequested(tx, id, requestKey)) return id;
    if (!deliversAsFullInvoice(sale))
      throw new AppError("invoice_delivery.full_invoice_required", {});
    if (!(await emailsFromFindABill(tx, sale)))
      throw new AppError("invoice_delivery.corrective_only", {});
    return id;
  }

  async function invoiceState(
    tx: Transaction,
    session: Parameters<typeof checkZones>[1] & { deviceId: string },
    id: string,
  ) {
    await orderlessSale(tx, session, id);
    await expireInvoiceDeliveryClaims(tx);
    return readState(tx, session, id, { withEmail: false });
  }

  /** With `withEmail`, the state offers email where this box can send the invoice now. */
  async function readState(
    tx: Transaction,
    session: { deviceId: string },
    id: string,
    options: { withEmail: boolean; includeInvoiceRecipientEmail?: boolean },
  ) {
    const state = await readInvoiceDeliveryState(tx, id, {
      includeSimplifiedEmail:
        (await isUndeliveredAdvance(tx, id)) || (await listedCorrection(tx, id)) !== null,
      emailAvailable: options.withEmail
        ? async (sale) =>
            canEmailInvoice(tx, { kind: "sale", saleId: sale.id }, await readEmailTransport(tx))
        : false,
      includeInvoiceRecipientEmail: options.includeInvoiceRecipientEmail,
      testPages: deps.testPages,
      printers: invoicePrinterOffer(tx, requestCfg(deps.cfg, session)),
    });
    if (state === null) throw new AppError("invoice_delivery.full_invoice_required", {});
    return state;
  }

  /**
   * The delivery status Find a bill shows. Recipient addresses are shown only when
   * `canDeliverInvoice`, and email is offered only to a device {@link assertMayEmailDocument}
   * passes, as in `GET /api/sales/:id/deliveries`.
   */
  async function deliveryStatus(
    tx: Transaction,
    session: { deviceId: string; device: DeviceBinding },
    sale: { id: string; correctsSaleId: string | null; counterpartyTaxId: string | null },
    canDeliverInvoice: boolean,
  ) {
    const full = deliversAsFullInvoice(sale);
    const state = await readState(tx, session, sale.id, {
      withEmail:
        mayEmailDocument(session.device) &&
        ((full
          ? await emailsFromFindABill(tx, sale)
          : (await listedCorrection(tx, sale.id))?.owed === true) ||
          (await owesUndeliveredAdvance(tx, sale.id))),
      includeInvoiceRecipientEmail: canDeliverInvoice,
    });
    // `switchToReceipt` refuses any other document.
    const status = full
      ? state.status
      : { ...state.status, actions: { ...state.status.actions, receiptInstead: null } };
    const { current } = status;
    // Only a failed attempt gains its cause; one that ended unknown stays unknown here.
    if (current?.status !== "failed") return status;
    return { ...status, current: await withEmailFailure(tx, deps, sale.id, current) };
  }

  app.get("/api/transactions/:saleId/receipt-print", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = parsedId(c.req.param("saleId"));
      const status = await withTransaction(deps.db, async (tx) => {
        const state = await invoiceState(tx, session, id);
        if (state.receipt.status === "not_queued") return state.receipt;
        const [printer] = await tx
          .select({ id: printers.id, name: printers.name })
          .from(printJobs)
          .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, printJobs.printerId)))
          .where(eq(printJobs.id, state.receipt.jobId));
        return {
          ...state.receipt,
          printerId: printer!.id,
          printerName: printer!.name,
          ...(state.receipt.canRetry && state.receiptPrinterWithdrawn
            ? { printerWithdrawn: true }
            : {}),
        };
      });
      return c.json(status);
    }),
  );
  app.post("/api/transactions/:saleId/receipt-print/retry", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertDeviceCapability(deps, c, "print-receipt", "receipt_retry", session.device);
      await assertRequestDevice(deps, c, session);
      const id = parsedId(c.req.param("saleId"));
      const result = await withTransaction(deps.db, async (tx) => {
        const state = await invoiceState(tx, session, id);
        if (state.receipt.status === "not_queued")
          throw new AppError("print_job.not_found", { id });
        if (!state.receipt.canRetry)
          throw new AppError("print_job.not_resendable", { id: state.receipt.jobId });
        if (state.receiptPrinterWithdrawn)
          throw new AppError("invoice_delivery.printer_invalid", {});
        return resendInvoicePrintJob(
          tx,
          saleReceiptLayout(deps.backend, deps.cfg),
          state.receipt.jobId,
          session.personId,
        );
      });
      return c.json(result);
    }),
  );
  app.post("/api/transactions/:saleId/receipt-print/handover", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertRequestDevice(deps, c, session);
      const id = parsedId(c.req.param("saleId"));
      const status = await withTransaction(deps.db, async (tx) => {
        await invoiceState(tx, session, id);
        return confirmReceiptHandover(tx, id, session.personId);
      });
      return c.json(status);
    }),
  );

  app.get("/api/transactions/:saleId/deliveries", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = parsedId(c.req.param("saleId"));
      const canDeliverInvoice = await mayDeliverInvoice(deps, c, session);
      // Only claim expiry needs the draining transaction; an ordinary status read leaves changes waiting.
      const current = await deps.db.withWriteLock(async () => {
        const sale = await orderlessSale(deps.db, session, id);
        if (await invoiceDeliveryClaimsDue(deps.db, new Date())) return null;
        return { status: await deliveryStatus(deps.db, session, sale, canDeliverInvoice) };
      });
      const status =
        current === null
          ? await withTransaction(deps.db, async (tx) => {
              const sale = await orderlessSale(tx, session, id);
              await expireInvoiceDeliveryClaims(tx);
              return deliveryStatus(tx, session, sale, canDeliverInvoice);
            })
          : current.status;
      return c.json(status);
    }),
  );
  app.post("/api/transactions/:saleId/deliveries/:deliveryId/to-receipt", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertDeviceCapability(
        deps,
        c,
        "print-receipt",
        "invoice_delivery_to_receipt",
        session.device,
      );
      await assertRequestDevice(deps, c, session);
      const id = parsedId(c.req.param("saleId"));
      const body = await readJsonBody<{ requestKey?: unknown }>(c);
      const requestKey = requireBodyUuid(body.requestKey, "requestKey");
      const cfg = requestCfg(deps.cfg, session);
      const result = await withTransaction(deps.db, async (tx) =>
        switchToReceipt(
          tx,
          { backend: deps.backend, cfg },
          await orderlessSale(tx, session, id),
          invoicePrinterOffer(tx, cfg),
          c.req.param("deliveryId"),
          { requestKey, personId: session.personId },
        ),
      );
      return c.json(result);
    }),
  );
  app.get("/api/transactions/:saleId/receipt", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c),
        id = parsedId(c.req.param("saleId"));
      const result = await withTransaction(deps.db, async (tx) => {
        const scope = await resolveTransactionScope(tx, id);
        await checkZones(
          tx,
          session,
          scope.workingOrderIds.map((orderId) => ({ orderId })),
        );
        const { ticket, workingOrderId } = await readTransactionReceiptWithBill(
          deps.backend,
          tx,
          deps.cfg,
          id,
        );
        // Shown beside the ticket, never printed on it. A full invoice answers for its receipt.
        const advanceId = await correctionSaleOf(tx, brandSaleId(id));
        const takenOffBy = (await advancesTakenOff(tx, [advanceId])).get(advanceId);
        return {
          ...(await tillReceiptPreview(tx, id, ticket, deps.cfg.practiceMode === true)),
          ...(workingOrderId === null ? {} : { workingOrderId }),
          ...(takenOffBy === undefined ? {} : { takenOffBy }),
          ...((await cancelsWhatItCorrects(tx, id)) ? { cancellation: true } : {}),
          ...((await deliveryTracked(tx, id)) ? { deliveryTracked: true } : {}),
        };
      });
      return c.json(result);
    }),
  );
  app.post("/api/transactions/:saleId/deliveries", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const body = await readJsonBody<{
        medium?: unknown;
        requestKey?: unknown;
        printerId?: unknown;
        recipient?: unknown;
      }>(c);
      if (body.medium === "email") assertMayEmailDocument(session.device, "invoice_delivery");
      else
        await assertDeviceCapability(deps, c, "print-receipt", "invoice_delivery", session.device);
      await assertRequestDevice(deps, c, session);
      const id = parsedId(c.req.param("saleId"));
      if (body.medium !== "print" && body.medium !== "email")
        throw new AppError("management.request_invalid", { field: "medium" });
      const requestKey = requireBodyUuid(body.requestKey, "requestKey");
      if (body.medium === "email") {
        const recipient = requireRecipient(body.recipient);
        const attempt = await withTransaction(deps.db, async (tx) =>
          requestEmailDelivery(tx, await emailableSale(tx, session, id, requestKey), {
            requestKey,
            personId: session.personId,
            recipient,
            transport: async () => (await deps.invoiceEmailAvailable?.(tx)) === true,
          }),
        );
        return c.json(attempt);
      }
      const printerId = requireBodyUuid(body.printerId, "printerId").toLowerCase();
      const cfg = requestCfg(deps.cfg, session);
      const attempt = await withTransaction(deps.db, async (tx) => {
        const sale = await orderlessSale(tx, session, id);
        return requestPrintDelivery(
          tx,
          {
            backend: deps.backend,
            cfg,
            onReceiptCopy: async (copy) => {
              await tx.insert(receiptReprints).values({ ...copy, personId: session.personId });
            },
          },
          sale,
          invoicePrinterOffer(tx, cfg),
          { requestKey, printerId, personId: session.personId },
        );
      });
      return c.json(attempt);
    }),
  );
  app.post("/api/transactions/:saleId/deliveries/:deliveryId/retry", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      assertMayEmailDocument(session.device, "invoice_delivery_retry");
      await assertRequestDevice(deps, c, session);
      const id = parsedId(c.req.param("saleId"));
      const body = await readJsonBody<{ requestKey?: unknown }>(c);
      const requestKey = requireBodyUuid(body.requestKey, "requestKey");
      const attempt = await withTransaction(deps.db, async (tx) =>
        retryEmailDelivery(
          tx,
          await emailableSale(tx, session, id, requestKey),
          c.req.param("deliveryId"),
          {
            requestKey,
            personId: session.personId,
            transport: async () => (await deps.invoiceEmailAvailable?.(tx)) === true,
          },
        ),
      );
      return c.json(attempt);
    }),
  );
  app.post("/api/transactions/:saleId/reprint", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertDeviceCapability(deps, c, "print-receipt", "reprint", session.device);
      await assertRequestDevice(deps, c, session);
      const id = parsedId(c.req.param("saleId"));
      const body = await readJsonBody<{ language?: unknown; printerId?: unknown }>(c);
      const { language } = body;
      if (language !== undefined && typeof language !== "string")
        throw new AppError("management.request_invalid", { field: "language" });
      const printerId =
        body.printerId === undefined
          ? undefined
          : requireBodyUuid(body.printerId, "printerId").toLowerCase();
      const cfg = requestCfg(deps.cfg, session);
      await withTransaction(deps.db, async (tx) => {
        const scope = await resolveTransactionScope(tx, id);
        await checkZones(
          tx,
          session,
          scope.workingOrderIds.map((orderId) => ({ orderId })),
        );
        const ticket = await readTransactionReceipt(deps.backend, tx, cfg, id);
        if (
          language !== undefined &&
          language !== ticket.locale &&
          !(await readOfferedReceiptLanguages(tx)).includes(language)
        )
          throw new AppError("management.request_invalid", { field: "language" });
        const own = await resolveReceiptPrinter(tx, cfg.origin);
        const printer =
          printerId === undefined || printerId === own?.id
            ? own
            : await offeredReceiptPrinter(tx, session.device, printerId);
        if (printer === undefined) throw new AppError("receipt.no_printer", {});
        // After any other failure the paper may be out, so only a copy may follow.
        const reachedNoPrinter = or(
          isNull(printJobs.lastDeliveryFailure),
          inArray(printJobs.lastDeliveryFailure, [
            "print_job.could_not_connect",
            "print_job.connection_refused",
          ]),
        );
        const [stuck] = await tx
          .select({ id: printJobs.id })
          .from(printJobs)
          .where(
            and(inArray(printJobs.id, await originalsEmailMayEnd(tx, [id])), reachedNoPrinter),
          );
        if (stuck !== undefined) {
          const { stuckPrinterId } = await readReceiptEmailDeliveries(tx, id, {
            emailAvailable: false,
          });
          if (stuckPrinterId !== undefined && stuckPrinterId !== printer.id) {
            const layOut = saleReceiptLayout(deps.backend, cfg);
            await reprintJobOn(tx, layOut, stuck.id, printer.id, session.personId, undefined, {
              // No agent holds the print, so its printer counts as out of reach even if an agent sees it.
              seen: () => false,
            });
            return;
          }
        }
        let copy: { jobId: string } | undefined;
        if (ticket.invoiceType === "R1" || ticket.invoiceType === "R4") {
          await expireInvoiceDeliveryClaims(tx);
          const state = await readInvoiceDeliveryState(tx, id, { emailAvailable: false });
          const duplicate = state!.status.originalCompleted;
          const bytes = await requireReceiptBytes(
            tx,
            cfg,
            ticket,
            id,
            duplicate,
            printer,
            language ?? null,
          );
          const job = await enqueuePrintJob(tx, printer.id, bytes, null, {
            saleId: id,
            receiptCopy: duplicate,
            pageLanguage: language ?? null,
          });
          await reserveInvoiceDelivery(tx, id, {
            requestKey: job.jobId,
            personId: session.personId,
            medium: "receipt",
            printJobId: job.jobId,
            printerChosen: printer !== own,
          });
          if (!duplicate) return;
          copy = job;
        } else if (
          ticket.corrects?.replacement === true ||
          (await owesRecordedAdvance(tx, id)) ||
          (await owesFirstPaper(tx, id)) ||
          (await owesInvoiceMadeFromReceipt(tx, id))
        ) {
          const original = await enqueueOriginalReceipt(tx, cfg, ticket, id, {
            printers: async () => printer,
            personId: session.personId,
            language,
            exceptMoved: true,
          });
          if (original === "not_queued") return;
          if (original !== "exists") {
            if (!original.receiptCopy) {
              await printOwedCredit(tx, deps, id, session.personId, printer);
              return;
            }
            copy = original;
          }
        }
        copy ??= await enqueueReceiptCopy(tx, cfg, ticket, id, printer, language, session.personId);
        if (copy !== undefined)
          await tx
            .insert(receiptReprints)
            .values({ saleId: id, printJobId: copy.jobId, personId: session.personId });
      });
      return c.body(null, 200);
    }),
  );
}

/**
 * The printer `printerId` as `device` is offered it for receipts now: on its profile's receipt
 * list, switched on, and, when portable, held by this device; otherwise refuses with
 * `receipt.printer_unavailable`.
 */
async function offeredReceiptPrinter(
  tx: Transaction,
  device: DeviceBinding,
  printerId: string,
): Promise<DevicePrinter> {
  const offered = await readOfferedPrinters(
    tx,
    { deviceId: device.deviceId, profileId: device.deviceProfileId },
    "receipt",
  );
  const [row] = offered.printers.some((listed) => listed.id === printerId)
    ? await tx
        .select({ id: printers.id, hasCashDrawer: printers.hasCashDrawer, ...receiptRollColumns })
        .from(printers)
        .where(and(isReceiptPrinter(), eq(printers.id, printerId)))
    : [];
  if (row === undefined) throw new AppError("receipt.printer_unavailable", {});
  return { ...row, opensDrawer: false };
}
