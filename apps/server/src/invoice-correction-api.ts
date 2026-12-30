import { refundProvidersOf } from "./bill-refunds.js";
import { checkBeforeRefund } from "./counted-refunds.js";
import { profileAllows } from "@waitron/layouts";
import type { Hono } from "hono";
import { withTransaction, type Transaction } from "@waitron/db";
import type { AuthzInput, PinThrottle } from "@waitron/identity";
import { createErrorBoundary, readRawJsonBody } from "@waitron/server-kit";
import { AppError, isUuid } from "@waitron/shared";
import { asObject } from "./bill-payments-api.js";
import {
  withCorrectionAccess,
  withCorrectionAuthorization,
} from "./invoice-correction-authorization.js";
import { readCorrectionLegs, readCorrectionRow } from "./invoice-correction-legs.js";
import {
  correctionCashPermission,
  giveCorrectionCash,
  parseCorrectionCash,
} from "./invoice-correction-cash.js";
import {
  closeInvoiceCorrection,
  expectedSplitOf,
  fileInvoiceCorrectionNow,
  listOpenInvoiceCorrections,
  listWaitingCardRefunds,
  readInvoiceCorrection,
  type InvoiceCorrectionEndDeps,
  type InvoiceCorrectionView,
} from "./invoice-corrections.js";
import type { Logger } from "./logger.js";
import { withCheck } from "./pin-check-ahead.js";
import { requestCfg } from "./request-config.js";
import { authorizeRefund } from "./refund-permission.js";
import { overrideOf } from "./tender-refund-api.js";
import { checkAccess } from "./tender-refund-authorization.js";
import { overridePinAttempts } from "./till-request-fields.js";
import { STATUS } from "./till-api-errors.js";
import { type TillApiDeps } from "./till-api-deps.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { assertRequestDevice, requireSession } from "./till-session.js";
import { orderZoneCondition } from "./zone-access.js";
import "./errors.js";

export function mountInvoiceCorrectionApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  pinThrottle: PinThrottle,
): void {
  const correctionDeps: InvoiceCorrectionEndDeps = {
    db: deps.db,
    backend: deps.backend,
    clock: deps.clock,
    admission: deps.admission,
    attendance: deps.attendance,
    invoiceEmailAvailable: deps.invoiceEmailAvailable,
    log,
  };
  const run = createErrorBoundary(
    {
      ...STATUS,
      "sale.not_found": 404,
      "invoice_correction.not_found": 404,
      "submission.id_reused": 409,
      "sale.correction_scope_invalid": 400,
      "sale.correction_history_unusable": 409,
      "sale.correction_not_admitted": 409,
      "invoice_correction.split_changed": 409,
      "invoice_correction.not_open": 409,
      "invoice_correction.leg_too_large": 409,
      "invoice_correction.own_money_left": 409,
      "invoice_correction.advance_money_left": 409,
      "invoice_correction.cash_short": 409,
      "tender.refund_unavailable": 409,
      "tender.refunded_on_another_box": 409,
      "tender.refund_in_progress": 409,
      "tender.refund_exceeds_payment": 409,
      "invoice_correction.nothing_back": 409,
      "invoice_correction.still_correctable": 409,
      "invoice_correction.refund_pending": 409,
    },
    "invoice_correction.failed",
  );
  app.post("/api/invoice-corrections/:id/cash", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertRequestDevice(deps, c, session);
      const cfg = requestCfg(deps.cfg, session);
      const correctionId = correctionIdOf(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const canChoose = profileAllows(session.device, "open-cash-drawer");
      const ask = parseCorrectionCash({
        drawer: body.drawer,
        requireDrawer: canChoose,
        submissionId: body.submissionId,
        amount: body.amount,
        tenderId: body.tenderId,
        cashInstead: body.cashInstead,
      });
      const override = overrideOf(body);
      // Read apart to name the invoice whose zones authorization checks, and, when an approver's
      // PIN was sent, the permission it is checked against before the write lock; the write reads
      // both again.
      const { saleId, permission } = await withTransaction(deps.db, async (tx) => ({
        saleId: await saleOfCorrection(tx, correctionId),
        permission:
          override === undefined
            ? undefined
            : await correctionCashPermission(tx, correctionId, ask, deps.clock.now().instant),
      }));
      const stored = await withTransaction(deps.db, async (tx) => {
        await checkAccess(tx, session, saleId);
        return (await readCorrectionLegs(tx, correctionId)).requestIds.includes(ask.submissionId);
      });
      if (!stored)
        await checkBeforeRefund(
          {
            ...correctionDeps,
            cfg,
            refundProviderFor: refundProvidersOf({
              simulator: deps.refundSimulator ?? deps.cardProvider,
              pool: deps.pool,
            }),
          },
          { saleId },
        );
      const operator = {
        personId: session.personId,
        sessionId: session.sessionId,
        deviceId: session.deviceId,
        attempts: overridePinAttempts(pinThrottle, session.deviceId),
      };
      const result = await withCorrectionAccess(
        deps.db,
        saleId,
        override,
        operator,
        async (tx, checked) => {
          const authz = { sessionId: session.sessionId, override: withCheck(override, checked) };
          const admit = () => requireEconomicWrite(tx, cfg, deps.admission);
          return giveCorrectionCash(tx, correctionDeps, cfg, correctionId, ask, {
            personId: session.personId,
            authz,
            authorize: async (of) => {
              const authorization = await authorizeRefund(tx, operator, authz.override, of);
              await admit();
              return authorization;
            },
            admit,
          });
        },
        // The last cash files the corrective, which can ask sale.rectify.
        {
          permissions: permission === undefined ? ["sale.rectify"] : [permission, "sale.rectify"],
          tender: "cash",
        },
      );
      return c.json(result);
    }),
  );
  const endingRoute = <R>(
    path: "file" | "close",
    parse: (body: Record<string, unknown>) => R,
    end: (
      tx: Transaction,
      cfg: ReturnType<typeof requestCfg>,
      correctionId: string,
      request: R,
      actor: { personId: string; authz: AuthzInput },
    ) => Promise<InvoiceCorrectionView>,
  ) =>
    app.post(`/api/invoice-corrections/:id/${path}`, (c) =>
      run(c, log, async () => {
        const session = await requireSession(deps, c);
        await assertRequestDevice(deps, c, session);
        const cfg = requestCfg(deps.cfg, session);
        const correctionId = correctionIdOf(c.req.param("id"));
        const body = asObject(await readRawJsonBody<unknown>(c));
        const request = parse(body);
        const override = overrideOf(body);
        // Read apart only to name the invoice whose zones authorization checks; the write
        // transaction reads the correction again.
        const saleId = await withTransaction(deps.db, (tx) => saleOfCorrection(tx, correctionId));
        const result = await withCorrectionAuthorization(
          deps.db,
          saleId,
          override,
          {
            personId: session.personId,
            sessionId: session.sessionId,
            deviceId: session.deviceId,
            attempts: overridePinAttempts(pinThrottle, session.deviceId),
          },
          async (tx, _authorization, checked) => {
            await requireEconomicWrite(tx, cfg, deps.admission);
            return end(tx, cfg, correctionId, request, {
              personId: session.personId,
              authz: { sessionId: session.sessionId, override: withCheck(override, checked) },
            });
          },
        );
        return c.json(result);
      }),
    );
  endingRoute(
    "file",
    (body) => ({ expectedSplit: expectedSplitOf(body.expectedSplit) }),
    (tx, cfg, correctionId, request, actor) =>
      fileInvoiceCorrectionNow(tx, correctionDeps, cfg, correctionId, request, actor),
  );
  endingRoute(
    "close",
    () => undefined,
    (tx, cfg, correctionId, _request, actor) =>
      closeInvoiceCorrection(tx, correctionDeps, cfg, correctionId, { personId: actor.personId }),
  );
  app.get("/api/invoice-corrections", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { passive: true });
      const answer = await withTransaction(deps.db, async (tx) => {
        const inZones = await orderZoneCondition(tx, session.device.deviceProfileId);
        return {
          corrections: await listOpenInvoiceCorrections(tx, inZones),
          waitingRefunds: await listWaitingCardRefunds(tx, inZones),
        };
      });
      return c.json(answer);
    }),
  );
  app.get("/api/invoice-corrections/:id", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { passive: true });
      const correctionId = correctionIdOf(c.req.param("id"));
      const result = await withTransaction(deps.db, async (tx) => {
        await checkAccess(tx, session, await saleOfCorrection(tx, correctionId));
        return readInvoiceCorrection(tx, deps.backend, requestCfg(deps.cfg, session), correctionId);
      });
      return c.json(result);
    }),
  );
}

/** The invoice the correction `correctionId` corrects; refused `invoice_correction.not_found`. */
async function saleOfCorrection(tx: Transaction, correctionId: string): Promise<string> {
  return (await readCorrectionRow(tx, correctionId)).originalSaleId;
}

function correctionIdOf(raw: string): string {
  if (!isUuid(raw)) throw new AppError("invoice_correction.not_found", { correctionId: raw });
  return raw.toLowerCase();
}
