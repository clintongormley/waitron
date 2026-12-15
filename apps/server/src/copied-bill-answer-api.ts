import type { Hono } from "hono";
import { and, eq, isNull } from "drizzle-orm";
import { devices, deviceProfiles, type Transaction } from "@waitron/db";
import { withIssuanceTransaction } from "@waitron/core";
import { canUseDeviceProfile } from "@waitron/identity";
import { readRawJsonBody } from "@waitron/server-kit";
import { AppError, isUuid, OLD_INVOICE_NUMBER_MAX } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { parseBillEditExpected } from "./bill-editing.js";
import { asObject } from "./bill-payments-api.js";
import { answerCopiedBill, type CopiedBillAnswer } from "./copied-bill-answer.js";
import {
  assertProfileAction,
  deviceBindingColumns,
  deviceProfileJoin,
  toDeviceBinding,
} from "./device-session.js";
import type { Logger } from "./logger.js";
import { sendingCfg } from "./made-here.js";
import { requestCfg } from "./request-config.js";
import { requireRevision } from "./till-request-fields.js";
import type { Run } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { assertStillSignedIn, requireSession } from "./till-session.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

type Session = Awaited<ReturnType<typeof requireSession>>;

function parseOldInvoiceNumber(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || value.trim().length > OLD_INVOICE_NUMBER_MAX)
    throw invalid("oldInvoiceNumber");
  return value;
}

/** Every field is required; `oldInvoiceNumber` belongs to `paid_on_old_box` alone. */
function parseAnswer(body: Record<string, unknown>): CopiedBillAnswer {
  if (body.answer !== "normal" && body.answer !== "paid_on_old_box") throw invalid("answer");
  const fields = ["expectedRevision", "expectedEdit", "answer"];
  if (body.answer === "paid_on_old_box") fields.push("oldInvoiceNumber");
  const stray = Object.keys(body).find((key) => !fields.includes(key));
  if (stray !== undefined) throw invalid(stray);
  const expectedRevision = requireRevision(body.expectedRevision, "expectedRevision");
  if (body.expectedEdit === undefined) throw invalid("expectedEdit");
  const expectedEdit = body.expectedEdit === null ? null : parseBillEditExpected(body.expectedEdit);
  if (body.answer === "normal") return { expectedRevision, expectedEdit, answer: "normal" };
  if (body.oldInvoiceNumber === undefined) throw invalid("oldInvoiceNumber");
  return {
    expectedRevision,
    expectedEdit,
    answer: "paid_on_old_box",
    oldInvoiceNumber: parseOldInvoiceNumber(body.oldInvoiceNumber),
  };
}

/**
 * Run inside the write, because access may be withdrawn while the request waits in the queue: the
 * session, the active device on an unretired profile that takes orders, the person's admission to
 * that profile, and the bill's zone. No person permission is asked.
 */
async function stillAllowed(tx: Transaction, session: Session, billId: string) {
  await assertStillSignedIn(tx, session);
  const [row] = await tx
    .select(deviceBindingColumns)
    .from(devices)
    .innerJoin(deviceProfiles, deviceProfileJoin)
    .where(and(eq(devices.id, session.deviceId), isNull(deviceProfiles.retiredAt)));
  if (row === undefined) throw new AppError("device.unauthorized", {});
  const device = toDeviceBinding(session.deviceId, row);
  assertProfileAction(device, "take-orders");
  if (!(await canUseDeviceProfile(tx, device.deviceProfileId, session.personId)))
    throw new AppError("device_profile.not_admitted", {});
  await checkZones(tx, { device }, [{ orderId: billId }]);
  return device;
}

/** Record a copied bill's answer to "Has this table paid?". */
export function mountCopiedBillAnswerApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
): void {
  app.post("/api/working-orders/:id/copied-bill-answer", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const rawId = c.req.param("id");
      if (!isUuid(rawId)) throw new AppError("working_order.not_found", { workingOrderId: rawId });
      const id = rawId.toLowerCase();
      const request = parseAnswer(asObject(await readRawJsonBody<unknown>(c)));
      const fiscal = {
        db: deps.db,
        backend: deps.backend,
        clock: deps.clock,
        admission: deps.admission,
        log,
        invoiceEmailAvailable: deps.invoiceEmailAvailable,
      };
      const result = await withIssuanceTransaction(
        deps.db,
        async (tx) => {
          const device = await stillAllowed(tx, session, id);
          const cfg = sendingCfg(requestCfg(deps.cfg, device), c, device);
          return answerCopiedBill(tx, fiscal, cfg, id, request, session.personId);
        },
        log,
      );
      return c.json(result);
    }),
  );
}
