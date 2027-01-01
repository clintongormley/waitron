import type { Hono } from "hono";
import { and, eq, or } from "drizzle-orm";
import {
  workingOrders,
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
import {
  readInvoiceDeliveryState,
  readInvoiceDeliveries,
  readReceiptEmailDeliveries,
} from "./invoice-delivery-status.js";
import { originalsEmailMayEnd, owesFirstPaper } from "./owed-receipts.js";
import { reprintJobOn } from "./print-job-reprint.js";
import {
  deliveryTracked,
  listedCorrection,
  owesRecordedAdvance,
  owesUndeliveredAdvance,
  recordReceiptUndelivered,
} from "./receipt-undelivered.js";
import { canEmailInvoice } from "./invoice-email-contact.js";
import { deliversAsFullInvoice } from "./invoice-selection.js";
import { resendInvoicePrintJob } from "./invoice-print.js";
import { enqueueReceiptAgain } from "./receipt-again.js";
import {
  enqueueOriginalReceipt,
  requireReceiptBytes,
  readOriginalReceiptPrint,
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
import { isPartPayment } from "./tender-refund-reservation.js";
import { requireRecipient, requireUuidId } from "./till-request-fields.js";
import { run, runBodyIds } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { assertRequestDevice, mayDeliverInvoice, requireSession } from "./till-session.js";
import { tillReceiptPreview } from "./till-receipt-preview.js";
import { correctionSaleOf } from "./sale-payments.js";
import { readTransactionReceipt, readTransactionReceiptWithBill } from "./transaction-receipt.js";
import { cancelsWhatItCorrects } from "./corrective-to-zero.js";
import { readOfferedReceiptLanguages } from "./venue-locale.js";
import { withEmailFailure } from "./unsent-email-cause.js";
import { gateZones, checkZones } from "./zone-access.js";
import { printReceivedPaymentSlip } from "./payment-slip-print.js";
import { deliverOwedEarlier } from "./owed-earlier-documents.js";
import {
  billDocumentsOf,
  firstDeliveredUnder,
  receiptCopiesOf,
  receiptVersionOf,
  type ReceiptCopy,
} from "./receipt-version.js";
import { readSettledTicket, printSaleReceipt, reprintSale } from "./till-sale.js";
import "./errors.js";

/** Whether full invoice `sale` is a corrective or one {@link isReissue} names, which Find a bill may
 * email however it went out before. */
async function emailsFromFindABill(
  tx: Transaction,
  sale: { id: string; correctsSaleId: string | null },
): Promise<boolean> {
  return sale.correctsSaleId !== null || (await isReissue(tx, sale.id));
}
function parsedId(value: string): string {
  if (!isUuid(value)) throw new AppError("sale.not_found", { saleId: value });
  return value;
}
export function mountTillSaleReceiptRoutes(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  readEmailTransport: (tx: Transaction) => Promise<boolean>,
): void {
  app.get("/api/transactions/:saleId/receipt", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c),
        id = parsedId(c.req.param("saleId")).toLowerCase();
      const result = await withTransaction(deps.db, async (tx) => {
        await checkSaleZones(tx, session, id);
        const { ticket, workingOrderId, billId, issuedBy, closedByBox } =
          await readTransactionReceiptWithBill(deps.backend, tx, deps.cfg, id);
        // Shown beside the ticket, never printed on it. A full invoice answers for its receipt.
        const advanceId = await correctionSaleOf(tx, brandSaleId(id));
        const takenOffBy = (await advancesTakenOff(tx, [advanceId])).get(advanceId);
        return {
          ...(await tillReceiptPreview(tx, id, ticket, deps.cfg.practiceMode === true)),
          ...(workingOrderId === null ? {} : { workingOrderId }),
          ...(billId === undefined ? {} : { billId }),
          ...(closedByBox && { closedByBox }),
          ...(issuedBy === null ? {} : { issuedBy }),
          ...(takenOffBy === undefined ? {} : { takenOffBy }),
          ...((await cancelsWhatItCorrects(tx, id)) ? { cancellation: true } : {}),
          ...((await deliveryTracked(tx, id)) ? { deliveryTracked: true } : {}),
          ...(workingOrderId !== null && (await receiptVersionOf(tx, workingOrderId, id)) !== id
            ? { earlierVersion: true }
            : {}),
        };
      });
      return c.json(result);
    }),
  );
  app.get("/api/sales/:id", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const cfg = requestCfg(deps.cfg, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_found");
      const ticket = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
        await checkZones(tx, session, [{ orderId: id }]);
        const [sale] = await tx
          .select({ id: sales.id })
          .from(sales)
          .where(eq(sales.workingOrderId, id));
        if (sale === undefined)
          throw new AppError("working_order.not_found", { workingOrderId: id });
        const ticket = await readSettledTicket(deps.backend, tx, cfg, id);
        if (c.req.query("receiptPreview") !== "1") return ticket;
        return tillReceiptPreview(tx, sale.id, ticket, cfg.practiceMode === true);
      });
      return c.json(ticket);
    }),
  );

  type Session = Awaited<ReturnType<typeof requireSession>>;
  async function checkSaleZones(tx: Transaction, session: Session, id: string) {
    const scope = await resolveTransactionScope(tx, id);
    await checkZones(
      tx,
      session,
      scope.workingOrderIds.map((orderId) => ({ orderId })),
    );
  }
  async function targetOf(tx: Transaction, session: Session, id: string) {
    const fields = {
      id: sales.id,
      workingOrderId: sales.workingOrderId,
      counterpartyTaxId: sales.counterpartyTaxId,
      correctsSaleId: sales.correctsSaleId,
    };
    const sale = await tx
      .select(fields)
      .from(sales)
      .where(or(eq(sales.workingOrderId, id), eq(sales.id, id.toLowerCase())))
      .get();
    if (sale?.workingOrderId === null) {
      await checkSaleZones(tx, session, sale.id);
    } else {
      // A bill has a zone even before it has a sale.
      await checkZones(tx, session, [{ orderId: id }]);
      if (sale?.workingOrderId !== id) throw new AppError("sale.not_found", { saleId: id });
    }
    return sale;
  }
  type Target = Awaited<ReturnType<typeof targetOf>>;
  function currentId(tx: Transaction, sale: Target) {
    return sale.workingOrderId === null
      ? sale.id
      : receiptVersionOf(tx, sale.workingOrderId, sale.id);
  }
  /** Email may also carry a simplified invoice, so its routes here check the document first. The
   * `requestKey` of a delivery already made passes, so its repeat is answered once it has gone. */
  async function emailableSale(
    tx: Transaction,
    session: { personId: string },
    sale: Target,
    requestKey: string,
  ): Promise<string> {
    const { id } = sale;
    if (sale.workingOrderId !== null) return currentId(tx, sale);
    if (await owesUndeliveredAdvance(tx, id)) {
      // Keeps it tracked once this email ends whatever print it had.
      await recordReceiptUndelivered(tx, id, session.personId);
      return id;
    }
    if ((await listedCorrection(tx, id))?.owed) return id;
    if (await firstDeliveredUnder(tx, [brandSaleId(id)], requestKey)) return id;
    if (!deliversAsFullInvoice(sale))
      throw new AppError("invoice_delivery.full_invoice_required", {});
    if (!(await emailsFromFindABill(tx, sale)))
      throw new AppError("invoice_delivery.corrective_only", {});
    return id;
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
        (await isPartPayment(tx, id)) || (await listedCorrection(tx, id)) !== null,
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

  async function originalState(tx: Transaction, session: Session, sale: Target) {
    if (sale.workingOrderId === null) return readState(tx, session, sale.id, { withEmail: false });
    const saleId = await currentId(tx, sale);
    const [current] = await tx
      .select({ recipient: sales.counterpartyTaxId })
      .from(sales)
      .where(eq(sales.id, saleId));
    if (current!.recipient === null)
      return {
        receipt: await readOriginalReceiptPrint(tx, saleId),
        receiptPrinterWithdrawn: false,
        stands: true,
      };
    const state = (await readInvoiceDeliveryState(tx, saleId, {
      emailAvailable: false,
      printers: invoicePrinterOffer(tx, requestCfg(deps.cfg, session)),
    }))!;
    return {
      receipt: state.receipt,
      receiptPrinterWithdrawn: state.receiptPrinterWithdrawn,
      stands: true,
    };
  }

  // Ordinary reads must still work when the disk has no room for a write.
  async function readStatus<T>(
    session: Session,
    id: string,
    kind: "receipt" | "deliveries",
    read: (tx: Transaction, sale: Target) => Promise<T>,
  ): Promise<T> {
    const current = await deps.db.withWriteLock(async () => {
      const sale = await targetOf(deps.db, session, id);
      if (
        (kind === "deliveries" || sale.workingOrderId === null) &&
        (await invoiceDeliveryClaimsDue(deps.db, new Date()))
      )
        return null;
      return { status: await read(deps.db, sale) };
    });
    if (current !== null) return current.status;
    return withTransaction(deps.db, async (tx) => {
      const sale = await targetOf(tx, session, id);
      await expireInvoiceDeliveryClaims(tx);
      return read(tx, sale);
    });
  }

  app.get("/api/sales/:id/receipt", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = parsedId(c.req.param("id"));
      const read = async (tx: Transaction, sale: Target) => {
        const { receipt, receiptPrinterWithdrawn } = await originalState(tx, session, sale);
        if (receipt.status === "not_queued") return receipt;
        const status =
          receipt.canRetry && receiptPrinterWithdrawn
            ? { ...receipt, printerWithdrawn: true }
            : receipt;
        if (sale.workingOrderId !== null) return status;
        const [printer] = await tx
          .select({ printerId: printers.id, printerName: printers.name })
          .from(printJobs)
          .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, printJobs.printerId)))
          .where(eq(printJobs.id, receipt.jobId));
        return { ...status, ...printer };
      };
      return c.json(await readStatus(session, id, "receipt", read));
    }),
  );
  app.post("/api/working-orders/:id/payment-slip", (c) =>
    runBodyIds("bill.payment_not_found")(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertDeviceCapability(deps, c, "print-receipt", "payment_slip", session.device);
      await assertRequestDevice(deps, c, session);
      const orderId = requireUuidId(c.req.param("id"), "working_order.not_found");
      const body = await readJsonBody<{ paymentId?: unknown }>(c);
      const paymentId = requireBodyUuid(body.paymentId, "paymentId").toLowerCase();
      const printed = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ orderId }]);
        return printReceivedPaymentSlip(tx, requestCfg(deps.cfg, session), orderId, paymentId);
      });
      return c.json(printed);
    }),
  );

  app.post("/api/sales/:id/receipt/retry", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertDeviceCapability(deps, c, "print-receipt", "receipt_retry", session.device);
      await assertRequestDevice(deps, c, session);
      const id = parsedId(c.req.param("id"));
      const result = await withTransaction(deps.db, async (tx) => {
        const sale = await targetOf(tx, session, id);
        await expireInvoiceDeliveryClaims(tx);
        const {
          receipt: original,
          receiptPrinterWithdrawn: withdrawn,
          stands,
        } = await originalState(tx, session, sale);
        if (original.status === "not_queued") throw new AppError("print_job.not_found", { id });
        if (!original.canRetry || !stands)
          throw new AppError("print_job.not_resendable", { id: original.jobId });
        if (withdrawn) throw new AppError("invoice_delivery.printer_invalid", {});
        return resendInvoicePrintJob(
          tx,
          saleReceiptLayout(deps.backend, deps.cfg),
          original.jobId,
          session.personId,
        );
      });
      return c.json(result);
    }),
  );

  app.get("/api/sales/:id/deliveries", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = parsedId(c.req.param("id"));
      const receiptEmail = c.req.query("medium") === "email";
      const canDeliverInvoice = await mayDeliverInvoice(deps, c, session);
      const read = async (tx: Transaction, sale: Target) => {
        if (sale.workingOrderId === null)
          return deliveryStatus(tx, session, sale, canDeliverInvoice);
        const saleId = await currentId(tx, sale);
        const transport = mayEmailDocument(session.device) && (await readEmailTransport(tx));
        if (receiptEmail) {
          return readReceiptEmailDeliveries(tx, saleId, {
            emailAvailable: await canEmailInvoice(tx, { kind: "sale", saleId }, transport),
          });
        }
        return readInvoiceDeliveries(tx, saleId, {
          emailAvailable: (sale) =>
            canEmailInvoice(tx, { kind: "sale", saleId: sale.id }, transport),
          includeInvoiceRecipientEmail: canDeliverInvoice,
          offerA4Retry: canDeliverInvoice,
          printers: invoicePrinterOffer(tx, requestCfg(deps.cfg, session)),
          testPages: deps.testPages,
        });
      };
      return c.json(await readStatus(session, id, "deliveries", read));
    }),
  );

  app.post("/api/sales/:id/deliveries", (c) =>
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
      const id = parsedId(c.req.param("id"));
      if (body.medium !== "print" && body.medium !== "email")
        throw new AppError("management.request_invalid", { field: "medium" });
      const requestKey = requireBodyUuid(body.requestKey, "requestKey");
      const request = { requestKey, personId: session.personId };
      if (body.medium === "print") {
        const printerId = requireBodyUuid(body.printerId, "printerId").toLowerCase();
        const attempt = await withTransaction(deps.db, async (tx) => {
          const cfg = requestCfg(deps.cfg, session);
          const sale = await targetOf(tx, session, id);
          const individual = sale.workingOrderId === null;
          const print = ({ saleId, readTicket }: ReceiptCopy) =>
            requestPrintDelivery(
              tx,
              {
                backend: deps.backend,
                cfg,
                onReceiptCopy: individual
                  ? async (copy) => {
                      await tx
                        .insert(receiptReprints)
                        .values({ ...copy, personId: session.personId });
                    }
                  : undefined,
              },
              { id: saleId, readTicket },
              invoicePrinterOffer(tx, cfg),
              { ...request, printerId, offerA4Retry: !individual },
            );
          const [version, ...corrections] = await receiptCopiesOf(
            deps.backend,
            tx,
            cfg,
            sale.workingOrderId,
            sale.id,
            requestKey,
          );
          const attempt = await print(version!);
          for (const copy of corrections) await print(copy);
          return attempt;
        });
        return c.json(attempt);
      }
      const recipient = requireRecipient(body.recipient);
      const attempt = await withTransaction(deps.db, async (tx) => {
        const email = (saleId: string) =>
          requestEmailDelivery(tx, saleId, {
            ...request,
            recipient,
            transport: async () => (await deps.invoiceEmailAvailable?.(tx)) === true,
          });
        const sale = await targetOf(tx, session, id);
        if (sale.workingOrderId === null) await emailableSale(tx, session, sale, requestKey);
        const { documents, owedEarlier } = await billDocumentsOf(
          tx,
          sale.workingOrderId,
          sale.id,
          requestKey,
        );
        const [version, ...corrections] = documents;
        const attempt = await email(version!);
        for (const saleId of corrections) await email(saleId);
        await deliverOwedEarlier(tx, owedEarlier, session.personId, email);
        return attempt;
      });
      return c.json(attempt);
    }),
  );

  app.post("/api/sales/:id/deliveries/:deliveryId/to-receipt", (c) =>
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
      const cfg = requestCfg(deps.cfg, session);
      const id = parsedId(c.req.param("id"));
      const deliveryId = c.req.param("deliveryId");
      const body = await readJsonBody<{ requestKey?: unknown }>(c);
      const requestKey = requireBodyUuid(body.requestKey, "requestKey");
      const attempt = await withTransaction(deps.db, async (tx) => {
        const target = await targetOf(tx, session, id);
        return switchToReceipt(
          tx,
          { backend: deps.backend, cfg },
          { id: await currentId(tx, target) },
          invoicePrinterOffer(tx, cfg),
          deliveryId,
          { requestKey, personId: session.personId },
        );
      });
      return c.json(attempt);
    }),
  );

  app.post("/api/sales/:id/deliveries/:deliveryId/retry", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      assertMayEmailDocument(session.device, "invoice_delivery_retry");
      await assertRequestDevice(deps, c, session);
      const id = parsedId(c.req.param("id"));
      const deliveryId = c.req.param("deliveryId");
      const body = await readJsonBody<{ requestKey?: unknown }>(c);
      const requestKey = requireBodyUuid(body.requestKey, "requestKey");
      const attempt = await withTransaction(deps.db, async (tx) =>
        retryEmailDelivery(
          tx,
          await emailableSale(tx, session, await targetOf(tx, session, id), requestKey),
          deliveryId,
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

  // Document actions use the working-order id and never enqueue drawer commands.
  // A filed but unpaid invoice renders without a payment block.
  app.post("/api/sales/:id/receipt", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const cfg = requestCfg(deps.cfg, session);
      await assertDeviceCapability(deps, c, "print-receipt", "receipt", session.device);
      await assertRequestDevice(deps, c, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_found");
      await gateZones(deps, session, [{ orderId: id }]);
      const { ifOwed } = await readJsonBody<{ ifOwed?: unknown }>(c);
      if (ifOwed !== undefined && typeof ifOwed !== "boolean")
        throw new AppError("management.request_invalid", { field: "ifOwed" });
      await printSaleReceipt(
        { db: deps.db, backend: deps.backend },
        cfg,
        id,
        ifOwed === true ? "owed" : "original",
        { personId: session.personId },
      );
      return c.body(null, 200);
    }),
  );

  app.post("/api/sales/:id/reprint", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertDeviceCapability(deps, c, "print-receipt", "reprint", session.device);
      await assertRequestDevice(deps, c, session);
      const requested = parsedId(c.req.param("id"));
      const body = await readJsonBody<{ language?: unknown; printerId?: unknown }>(c);
      const { language } = body;
      if (language !== undefined && typeof language !== "string")
        throw new AppError("management.request_invalid", { field: "language" });
      const printerId =
        body.printerId === undefined
          ? undefined
          : requireBodyUuid(body.printerId, "printerId").toLowerCase();
      const cfg = requestCfg(deps.cfg, session);
      const bill = await deps.db
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(eq(workingOrders.id, requested))
        .get();
      if (bill) {
        await gateZones(deps, session, [{ orderId: bill.id }]);
        await reprintSale(
          { db: deps.db, backend: deps.backend },
          cfg,
          bill.id,
          language,
          session.personId,
        );
        return c.body(null, 200);
      }
      const id = requested.toLowerCase();
      await withTransaction(deps.db, async (tx) => {
        await checkSaleZones(tx, session, id);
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
        const [stuck] = await originalsEmailMayEnd(tx, [id]);
        if (stuck !== undefined) {
          const { stuckPrinterId } = await readReceiptEmailDeliveries(tx, id, {
            emailAvailable: false,
          });
          if (stuckPrinterId !== undefined && stuckPrinterId !== printer.id) {
            const layOut = saleReceiptLayout(deps.backend, cfg);
            await reprintJobOn(tx, layOut, stuck, printer.id, session.personId, undefined, {
              // No agent holds the print, so its printer counts as out of reach even if an agent sees it.
              seen: () => false,
            });
            return;
          }
        }
        let copy: { jobId: string; receiptCopy?: boolean } | undefined;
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
        const { personId } = session;
        copy ??= await enqueueReceiptAgain(tx, cfg, ticket, id, printer, language, personId);
        if (copy !== undefined && copy.receiptCopy !== false)
          await tx.insert(receiptReprints).values({ saleId: id, printJobId: copy.jobId, personId });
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
