import { withIssuanceTransaction } from "@waitron/core";
import type { AllergyPatch } from "@waitron/module";
import { normaliseAllergyPatch } from "./party-allergy.js";
import { type Transaction, withTransaction, workingOrders } from "@waitron/db";
import type { PinThrottle } from "@waitron/identity";
import {
  readJsonBody,
  readRawJsonBody,
  requireUuidParam,
  requireString,
} from "@waitron/server-kit";
import type { ExtraSelection, OptionSelection } from "@waitron/shared";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import { AppError } from "@waitron/shared";
import { submissionIdOf } from "./bill-payments-api.js";
import { bookingAddedOnReopening } from "./guest-advance-refund.js";
import { hasInvoice } from "./sent-order-open.js";
import { readHeld } from "./bill-payment-rows.js";
import { readEmailNow, readWayOf } from "./corrective-delivery.js";
import { readCorrectionDue, type CorrectionDue } from "./bill-reopen-close.js";
import { parseChangedDishDiscounts } from "./bill-discounts-rewrite.js";
import { checkChangedDishApprover, parseDiscountApprover } from "./changed-dish-approver.js";
import {
  requireCustomItemRates,
  type CustomOrderLine,
  type StoredCustomOrderLine,
} from "./custom-item.js";
import {
  checkCustomItemApproval,
  checkCustomItemPin,
  parseCustomItemApproval,
} from "./custom-item-approval.js";
import { readInvoicePrinterChoices } from "./document-printer-offers.js";
import { invoiceEmailAvailableFor } from "./invoice-choice-delivery.js";
import { canEmailInvoice } from "./invoice-email-contact.js";
import { parseLateSend, withLateSendCheck } from "./late-send.js";
import { sendingCfg } from "./made-here.js";
import { requireDining, switchOrderDining } from "./order-dining.js";
import type { BillEditExpected } from "./order-drafts.js";
import { requestCfg } from "./request-config.js";
import { parseSetMenuWireLines, type SetMenuWireFields } from "./set-menu-wire-lines.js";
import { resolveHttpOrderZone, named } from "./till-order-zones.js";
import {
  parseClosedZoneConfirmation,
  parseOverrideField,
  requireUuidId,
  requireRevision,
} from "./till-request-fields.js";
import { runBodyCourse, run } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { maySeeCorrectionAddress, requireSession } from "./till-session.js";
import { placeOrder, sendCounterRound } from "./working-order-counter.js";
import { listHeldOrders, getHeldOrder, getPlacedCounterOrder } from "./working-order-held-read.js";
import {
  updateHeldOrder,
  setWorkingOrderLabel,
  abandonHeldOrder,
} from "./working-order-held-write.js";
import {
  setOrderInvoiceChoice,
  setOrderReceiptLanguage,
  type InvoiceChoiceRequest,
} from "./working-order-invoice.js";
import { parkOrder } from "./working-order-open.js";
import { parseParkInvoiceChoice } from "./park-invoice-choice.js";
import type { UpdateHeldOrderRequest } from "./working-order-edit-state.js";
import type { LineExtras } from "./working-order-pricing.js";
import { gateZones, visibleOrders, checkZones } from "./zone-access.js";
import type { TillSaleDeps } from "./working-order-context.js";
import type { Logger } from "./logger.js";
import "./errors.js";

export function mountTillWorkingOrderRoutes(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  pinThrottle: PinThrottle,
  fiscal: TillSaleDeps,
  readEmailTransport: (tx: Transaction) => Promise<boolean>,
): void {
  // Idempotent on the client-minted `body.id`: a re-sent park that collides on the primary key, or
  // carries a choice, replays the existing open order's answer, marked `replayed`.
  app.post("/api/working-orders", (c) =>
    runBodyCourse(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const body = await readJsonBody<{
        id: string;
        lines: ({
          menuItemId: string;
          quantity: string;
          extras?: ExtraSelection[];
          options?: OptionSelection[];
        } & LineExtras &
          SetMenuWireFields)[];
        unplaced?: unknown;
        zoneId?: string;
        label?: string;
        kitchenNote?: string | null;
        closedZoneId?: unknown;
        closedOrder?: unknown;
        lateSend?: unknown;
        customItemApproval?: unknown;
        dining?: unknown;
        allergy?: AllergyPatch;
        invoiceChoice?: unknown;
      }>(c);
      // The client mints `body.id`, which becomes the stored primary key; this screen is the only
      // refusal of a malformed one.
      requireUuidParam(body.id, "WorkingOrderId");
      if (body.zoneId !== undefined) {
        requireUuidParam(body.zoneId, "ServiceZoneId");
      }
      const lateSend = parseLateSend(body.lateSend);
      const approval = parseCustomItemApproval(body.customItemApproval);
      const dining = requireDining(body.dining);
      const invoiceChoice = parseParkInvoiceChoice(body.invoiceChoice);
      const lines = parseSetMenuWireLines(body.lines);
      const zoneId = await resolveHttpOrderZone(deps, session, body.lines.length, body.zoneId);
      await gateZones(
        deps,
        session,
        named(zoneId !== undefined && { zoneId }, { orderId: body.id }),
      );
      const customItemConfirmation = await checkCustomItemApproval(
        deps.db,
        session,
        pinThrottle,
        approval,
      );
      const result = await withLateSendCheck(deps.db, session, pinThrottle, lateSend, (late) =>
        parkOrder(
          { db: deps.db, invoiceEmailAvailable: deps.invoiceEmailAvailable },
          cfg,
          {
            id: body.id,
            unplaced: body.unplaced === true,
            allergy: body.allergy,
            lines,
            zoneId,
            label: body.label,
            kitchenNote: body.kitchenNote,
            operatorId: personId,
            zoneConfirmation: parseClosedZoneConfirmation(
              body.closedZoneId,
              personId,
              body.closedOrder,
            ),
            lateSend: late,
            dining,
            customItemConfirmation,
            ...(invoiceChoice && {
              invoiceChoice: {
                ...invoiceChoice,
                recipientNameMaxLength: deps.backend.recipientNameMaxLength,
              },
            }),
          },
          deps.attendance === undefined
            ? undefined
            : { recorder: deps.attendance, clock: deps.clock },
        ),
      );
      return c.json(result);
    }),
  );

  // The till asks an approver's PIN here before the custom item reaches a send, which answers
  // a wrong or throttled one only as not permitted.
  app.post("/api/custom-item-approval", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const body = await readRawJsonBody<unknown>(c);
      const override = parseOverrideField(body ?? {});
      await checkCustomItemPin(deps.db, session.deviceId, pinThrottle, override!);
      return c.body(null, 204);
    }),
  );

  app.get("/api/working-orders", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const orders = await listHeldOrders({ db: deps.db });
      return c.json(await visibleOrders(deps, session, orders));
    }),
  );

  app.get("/api/working-orders/:id", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = requireUuidId(c.req.param("id"), "working_order.not_found");
      await gateZones(deps, session, [{ orderId: id }]);
      const order = await getHeldOrder({ db: deps.db }, id);
      return c.json(order);
    }),
  );

  app.get("/api/working-orders/:id/placed", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const id = requireUuidId(c.req.param("id"), "working_order.not_found");
      await gateZones(deps, session, [{ orderId: id }]);
      return c.json(await getPlacedCounterOrder({ db: deps.db }, id));
    }),
  );

  app.put("/api/working-orders/:id", (c) =>
    runBodyCourse(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_open");
      await gateZones(deps, session, [{ orderId: id }]);
      const body = await readJsonBody<{
        allergy?: AllergyPatch;
        lines: (
          | ({
              menuItemId: string;
              quantity: string;
              extras?: ExtraSelection[];
              options?: OptionSelection[];
            } & LineExtras &
              SetMenuWireFields)
          | CustomOrderLine
          | StoredCustomOrderLine
        )[];
        label?: string;
        revision?: unknown;
        expectedEdit: BillEditExpected | null;
        closedZoneId?: unknown;
        closedOrder?: unknown;
        lateSend?: unknown;
        changedDishDiscounts?: unknown;
        discountApprover?: unknown;
        customItemApproval?: unknown;
        dining?: unknown;
      }>(c);
      const expected = requireRevision(body.revision);
      const lines = parseSetMenuWireLines(body.lines);
      const lateSend = parseLateSend(body.lateSend);
      const changedDishDiscounts = parseChangedDishDiscounts(body.changedDishDiscounts);
      const discountApprover = parseDiscountApprover(body.discountApprover);
      const approval = parseCustomItemApproval(body.customItemApproval);
      const dining = requireDining(body.dining);
      const sendCfg = sendingCfg(cfg, c, session.device);
      const customItemConfirmation = await checkCustomItemApproval(
        deps.db,
        session,
        pinThrottle,
        approval,
      );
      const discountApproverId = await checkChangedDishApprover(deps.db, session, pinThrottle, {
        answers: changedDishDiscounts,
        approver: discountApprover,
      });
      const saved = await withLateSendCheck(deps.db, session, pinThrottle, lateSend, (late) =>
        updateHeldOrder(
          { db: deps.db, admission: deps.admission },
          sendCfg,
          id,
          {
            lines,
            label: body.label,
            revision: expected,
            operatorId: personId,
            expectedEdit: body.expectedEdit,
            allergy: body.allergy,
            zoneConfirmation: parseClosedZoneConfirmation(
              body.closedZoneId,
              personId,
              body.closedOrder,
            ),
            lateSend: late,
            changedDishDiscounts,
            discountApproverId,
            dining,
            customItemConfirmation,
          },
          { fiscal, saleCfg: sendCfg },
          deps.attendance === undefined
            ? undefined
            : { recorder: deps.attendance, clock: deps.clock },
        ),
      );
      return c.json(saved);
    }),
  );

  app.put("/api/working-orders/:id/label", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const id = requireUuidId(c.req.param("id"), "working_order.not_open");
      await gateZones(deps, session, [{ orderId: id }]);
      const body = await readJsonBody<{
        label?: unknown;
        revision?: unknown;
        expectedEdit: BillEditExpected | null;
      }>(c);
      const revision = await setWorkingOrderLabel(
        deps.db,
        id,
        {
          label: requireString(body.label, "label"),
          revision: requireRevision(body.revision),
          operatorId: session.personId,
          expectedEdit: body.expectedEdit,
        },
        deps.attendance === undefined
          ? undefined
          : { recorder: deps.attendance, clock: deps.clock, personId: session.personId },
      );
      return c.json({ revision });
    }),
  );

  app.put("/api/working-orders/:id/dining", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const id = requireUuidId(c.req.param("id"), "working_order.not_found");
      await gateZones(deps, session, [{ orderId: id }]);
      const body = await readJsonBody<{
        dining?: unknown;
        revision?: unknown;
        expectedEdit: BillEditExpected | null;
        customItemRates?: unknown;
      }>(c);
      const dining = requireDining(body.dining);
      const customItemRates = requireCustomItemRates(body.customItemRates);
      const revision = await withTransaction(deps.db, (tx) =>
        switchOrderDining(
          tx,
          id,
          dining,
          requireRevision(body.revision),
          { operatorId: session.personId, expectedEdit: body.expectedEdit },
          deps.attendance === undefined
            ? undefined
            : { recorder: deps.attendance, clock: deps.clock, personId: session.personId },
          customItemRates,
        ),
      );
      return c.json({ revision });
    }),
  );

  app.put("/api/working-orders/:id/invoice-choice", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const cfg = requestCfg(deps.cfg, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_open");
      await gateZones(deps, session, [{ orderId: id }]);
      const body = await readJsonBody<{
        revision?: unknown;
        invoiceType: "F1" | "F2";
        expectedEdit: BillEditExpected | null;
        delivery?: unknown;
        recipient: InvoiceChoiceRequest["recipient"];
      }>(c);
      const delivery = body.delivery;
      const emailAvailable = await invoiceEmailAvailableFor(
        deps.db,
        delivery,
        deps.invoiceEmailAvailable,
      );
      const revision = await setOrderInvoiceChoice(
        deps.db,
        deps.backend,
        cfg,
        id,
        {
          revision: requireRevision(body.revision),
          invoiceType: body.invoiceType,
          recipient: body.recipient,
          delivery,
          operatorId: session.personId,
          expectedEdit: body.expectedEdit,
        },
        { personId: session.personId, emailAvailable },
        deps.attendance === undefined
          ? undefined
          : { recorder: deps.attendance, clock: deps.clock, personId: session.personId },
      );
      return c.json({ revision });
    }),
  );

  app.get("/api/invoice-delivery-options", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const orderId = requireUuidId(
        requireString(c.req.query("orderId"), "orderId"),
        "working_order.not_found",
      );
      const asked = c.req.query("zoneId");
      const zoneId = asked === undefined ? undefined : requireUuidParam(asked, "ServiceZoneId");
      const showAddress = await maySeeCorrectionAddress(deps, c, session);
      const bookingRefund = c.req.query("refund") === "booking";
      const answer = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
        const [saved] = await tx
          .select({ id: workingOrders.id })
          .from(workingOrders)
          .where(eq(workingOrders.id, orderId));
        // The till sends its service zone even for a saved bill; a saved bill's own zone is checked
        // through orderId.
        await checkZones(
          tx,
          session,
          named({ orderId }, saved === undefined && zoneId !== undefined && { zoneId }),
        );
        const origin = requestCfg(deps.cfg, session).origin;
        const printers = await readInvoicePrinterChoices(tx, origin);
        const transport = await readEmailTransport(tx);
        const emailAvailable = await canEmailInvoice(
          tx,
          saved === undefined
            ? { kind: "new-order", zoneId, profileId: session.device.deviceProfileId }
            : { kind: "order", orderId },
          transport,
        );
        const bookingCorrections: Record<string, CorrectionDue & { emailAvailable: boolean }> = {};
        if (bookingRefund && saved) {
          const issued = await hasInvoice(tx, orderId);
          const { held, advances } = await readHeld(tx, [orderId]);
          for (const { row } of held) {
            if (row.method !== "booking_advance" || row.state !== "received") continue;
            const advance = advances.payments.get(row.id)!;
            if (issued && !bookingAddedOnReopening(tx, orderId, row.receivedAt, advance.saleId))
              continue;
            const target = advance.fullInvoiceSaleId ?? advance.saleId;
            const mail = await readEmailNow(tx, fiscal, target);
            const way =
              showAddress && mail.emailAvailable ? (await readWayOf(tx, target)).way : null;
            bookingCorrections[row.id] = {
              fullInvoice: advance.ticket.kind === "full",
              emailAvailable: mail.emailAvailable,
              ...(way?.medium === "email" && way.recipient && { emailedTo: way.recipient }),
            };
          }
        }
        return {
          deviceId: origin.deviceId,
          printers,
          emailAvailable,
          emailNeedsReceiptContact: transport && !emailAvailable,
          ...(bookingRefund && { bookingCorrections }),
        };
      });
      if (bookingRefund) return c.json(answer);
      const correction = await readCorrectionDue(
        fiscal,
        requestCfg(deps.cfg, session),
        orderId,
        showAddress,
      );
      return c.json({ ...answer, ...correction });
    }),
  );

  app.put("/api/working-orders/:id/receipt-language", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const id = requireUuidId(c.req.param("id"), "working_order.not_open");
      await gateZones(deps, session, [{ orderId: id }]);
      const body = await readJsonBody<{
        revision?: unknown;
        language?: unknown;
        expectedEdit: BillEditExpected | null;
      }>(c);
      const revision = await setOrderReceiptLanguage(
        deps.db,
        id,
        {
          revision: requireRevision(body.revision),
          language: body.language,
          operatorId: session.personId,
          expectedEdit: body.expectedEdit,
        },
        deps.attendance === undefined
          ? undefined
          : { recorder: deps.attendance, clock: deps.clock, personId: session.personId },
      );
      return c.json({ revision });
    }),
  );

  app.delete("/api/working-orders/:id", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const cfg = requestCfg(deps.cfg, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_open");
      await gateZones(deps, session, [{ orderId: id }]);
      const body = await readJsonBody<{ expectedEdit: BillEditExpected | null }>(c);
      await abandonHeldOrder(
        { db: deps.db },
        cfg,
        id,
        { operatorId: session.personId, expectedEdit: body.expectedEdit },
        deps.attendance === undefined
          ? undefined
          : { recorder: deps.attendance, clock: deps.clock, personId: session.personId },
      );
      return c.body(null, 200);
    }),
  );

  app.post("/api/working-orders/:id/rounds", (c) =>
    runBodyCourse(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const id = requireUuidId(c.req.param("id"), "working_order.not_found");
      const subjects = [{ orderId: id }];
      await gateZones(deps, session, subjects);
      const body = await readJsonBody<{
        allergy?: AllergyPatch;
        submissionId?: unknown;
        label?: unknown;
        lines: (UpdateHeldOrderRequest["lines"][number] & SetMenuWireFields)[];
        saveOnly?: unknown;
        revision?: unknown;
        closedOrder?: unknown;
        expectedEdit: BillEditExpected | null;
        closedZoneId?: unknown;
        lateSend?: unknown;
        customItemApproval?: unknown;
      }>(c);
      const submissionId = submissionIdOf(body);
      const revision = requireRevision(body.revision);
      if (!Array.isArray(body.lines))
        throw new AppError("management.request_invalid", { field: "lines" });
      const { saveOnly } = body;
      if (saveOnly !== undefined && typeof saveOnly !== "boolean")
        throw new AppError("management.request_invalid", { field: "saveOnly" });
      if (!saveOnly && body.lines.length === 0) throw new AppError("sale.empty_basket", {});
      const lines = parseSetMenuWireLines(body.lines);
      const approval = parseCustomItemApproval(body.customItemApproval);
      const late = parseLateSend(body.lateSend);
      const zoneConfirmation = parseClosedZoneConfirmation(
        body.closedZoneId,
        session.personId,
        body.closedOrder,
      );
      const cfg = sendingCfg(requestCfg(deps.cfg, session), c, session.device);
      const customItemConfirmation = await checkCustomItemApproval(
        deps.db,
        session,
        pinThrottle,
        approval,
      );
      const result = await withLateSendCheck(deps.db, session, pinThrottle, late, (lateSend) =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
            await checkZones(tx, session, subjects);
            return sendCounterRound(
              tx,
              fiscal,
              cfg,
              id,
              {
                submissionId,
                allergy:
                  body.allergy === undefined ? undefined : normaliseAllergyPatch(body.allergy),
                label: body.label === undefined ? undefined : requireString(body.label, "label"),
                revision,
                saveOnly,
                lines,
                expectedEdit: body.expectedEdit,
                operatorId: session.personId,
                zoneConfirmation,
                lateSend,
                customItemConfirmation,
              },
              {
                lines: body.lines,
                lateSend: late && { menuIds: late.menuIds, approver: late.override?.personId },
                customItemApprover: approval?.override.personId,
              },
              deps.attendance === undefined
                ? undefined
                : { recorder: deps.attendance, clock: deps.clock },
            );
          },
          log,
        ),
      );
      return c.json(result);
    }),
  );

  app.post("/api/working-orders/:id/place", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_open");
      await gateZones(deps, session, [{ orderId: id }]);
      const body = await readJsonBody<{
        expectedEdit: BillEditExpected | null;
        closedOrder?: unknown;
        lateSend?: unknown;
      }>(c);
      const lateSend = parseLateSend(body.lateSend);
      const result = await withLateSendCheck(deps.db, session, pinThrottle, lateSend, (late) =>
        placeOrder(
          {
            db: deps.db,
            backend: deps.backend,
            admission: deps.admission,
            clock: deps.clock,
            log,
            attendance: deps.attendance,
          },
          sendingCfg(cfg, c, session.device),
          id,
          personId,
          body.expectedEdit,
          late,
          parseClosedZoneConfirmation(undefined, personId, body.closedOrder),
        ),
      );
      return c.json(result);
    }),
  );
}
