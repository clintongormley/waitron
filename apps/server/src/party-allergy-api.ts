import { profileAllows } from "@waitron/layouts";
import { paymentSendsDishes } from "./bill-payment-allergy.js";
import { VENUE_SERVICE } from "./modules.js";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import { diningTables, partyTables, withTransaction } from "@waitron/db";
import { authorize, canUseDeviceProfile } from "@waitron/identity";
import type { AllergyCommand, AllergyPatch, AllergySendTarget } from "@waitron/module";
import { readRawJsonBody } from "@waitron/server-kit";
import { AppError, isUuid } from "@waitron/shared";
import { asObject } from "./bill-payments-api.js";
import { assertDeviceStillProven, assertProfileAction, takesPayments } from "./device-session.js";
import type { Logger } from "./logger.js";
import { checkAndBumpParty, partyOfOrder, runServiceCommand } from "./parties.js";
import {
  allergyTargets,
  applyPartyAllergyPatch,
  normaliseAllergyPatch,
  readAllergySendView,
  readPartyAllergyView,
  survivingParty,
} from "./party-allergy.js";
import { enqueueKitchenAllergyChanges } from "./kitchen-allergy.js";
import { requestCfg } from "./request-config.js";
import { runBodyIds, type Run } from "./till-api-errors.js";
import { type TillApiDeps } from "./till-api-deps.js";
import { requireLineIds } from "./till-request-fields.js";
import { assertRequestDevice, assertStillSignedIn, requireSession } from "./till-session.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

function invalid(field: string): never {
  throw new AppError("management.request_invalid", { field });
}
function id(value: unknown, field: string): string {
  if (typeof value !== "string" || !isUuid(value)) invalid(field);
  return value.toLowerCase();
}
function sendTarget(input: unknown): AllergySendTarget {
  const body = asObject(input);
  switch (body.kind) {
    case "draft": {
      if (!Array.isArray(body.lineIds)) invalid("lineIds");
      return {
        kind: "draft",
        draftId: id(body.draftId, "draftId"),
        lineIds: body.lineIds.map((value: unknown) => id(value, "lineIds")),
      };
    }
    case "lines": {
      if (
        !Array.isArray(body.lineNos) ||
        !body.lineNos.every(
          (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0,
        )
      )
        invalid("lineNos");
      return {
        kind: "lines",
        orderId: id(body.orderId, "orderId"),
        lineNos: body.lineNos as number[],
      };
    }
    case "group":
      return { kind: "group", groupId: id(body.groupId, "groupId") };
    case "held-line":
      return {
        kind: "held-line",
        lineId: id(body.lineId, "lineId"),
        ...(body.lineIds === undefined ? {} : { lineIds: requireLineIds(body.lineIds) }),
      };
    case "course":
      return {
        kind: "course",
        orderId: id(body.orderId, "orderId"),
        courseId: id(body.courseId, "courseId"),
      };
    default:
      return invalid("kind");
  }
}
function command(input: unknown): AllergyCommand {
  const body = asObject(input);
  const submissionId = id(body.submissionId, "submissionId");
  if (
    typeof body.expectedPartyRevision !== "number" ||
    !Number.isSafeInteger(body.expectedPartyRevision) ||
    body.expectedPartyRevision < 0
  )
    invalid("expectedPartyRevision");
  return {
    submissionId,
    expectedPartyRevision: body.expectedPartyRevision,
    ...(body.allergy === undefined
      ? {}
      : { allergy: normaliseAllergyPatch(body.allergy as AllergyPatch) }),
  };
}

export function mountPartyAllergyApi(app: Hono, deps: TillApiDeps, log: Logger, run: Run): void {
  const runSendPreview = runBodyIds("group.not_found");
  for (const method of ["get", "put", "post"] as const) {
    const path = `/api/parties/:id/allergy${method === "post" ? "/send-preview" : ""}`;
    const boundary = method === "post" ? runSendPreview : run;
    app[method](path, (c) =>
      boundary(c, log, async () => {
        const session = await requireSession(deps, c, {
          ...(method === "get" && { action: "take-orders" as const }),
          passive: method === "get",
        });
        await assertRequestDevice(deps, c, session);
        const requestedId = id(c.req.param("id"), "partyId");
        const body = method === "get" ? undefined : await readRawJsonBody<unknown>(c);
        return c.json(
          await withTransaction(deps.db, async (tx) => {
            await assertStillSignedIn(tx, session);
            const device = await assertDeviceStillProven(tx, {
              device: session.device,
              tokenHash: null,
            });
            const payment = !profileAllows(device, "take-orders");
            if (payment && (method === "get" || !takesPayments(device)))
              assertProfileAction(device, "take-orders");
            if (!(await canUseDeviceProfile(tx, device.deviceProfileId, session.personId)))
              throw new AppError("device_profile.not_admitted", {});
            const partyId = await survivingParty(tx, requestedId);
            const [table] = await tx
              .select({ id: diningTables.id })
              .from(partyTables)
              .innerJoin(diningTables, eq(diningTables.id, partyTables.tableId))
              .where(eq(partyTables.partyId, partyId))
              .limit(1);
            if (table === undefined)
              throw new AppError("party.not_found", { partyId: requestedId });
            await checkZones(tx, { device }, [{ partyId }]);
            if (payment) {
              await authorize(tx, { sessionId: session.sessionId, permission: "payment.take" });
              const input = asObject(body);
              const bill =
                method === "put" ? input.paymentOrderId : input.kind === "lines" && input.orderId;
              if (
                typeof bill !== "string" ||
                !isUuid(bill) ||
                (await partyOfOrder(tx, bill)) !== partyId ||
                !(await paymentSendsDishes(tx, bill, partyId)) ||
                (method === "post" &&
                  (await VENUE_SERVICE.readPartyAllergy(tx, partyId)).answer !== null)
              )
                assertProfileAction(device, "take-orders");
            }
            const cfg = requestCfg(deps.cfg, session);
            if (method === "get") return readPartyAllergyView(tx, partyId);
            if (method === "post") return readAllergySendView(tx, partyId, sendTarget(body));
            const parsed = command(body);
            return runServiceCommand(
              tx,
              { kind: "party", partyId },
              parsed.submissionId,
              "party.allergy",
              {
                partyId,
                operatorId: session.personId,
                ...parsed,
              },
              async () => {
                await checkAndBumpParty(tx, partyId, parsed.expectedPartyRevision, "open");
                const view = await readPartyAllergyView(tx, partyId);
                if (payment && view.snapshot.answer !== null)
                  assertProfileAction(device, "take-orders");
                if (parsed.allergy !== undefined) {
                  const changes = await applyPartyAllergyPatch(
                    tx,
                    partyId,
                    parsed.allergy,
                    session.personId,
                    allergyTargets(view),
                  );
                  await enqueueKitchenAllergyChanges(tx, cfg, changes);
                }
                return readPartyAllergyView(tx, partyId);
              },
            );
          }),
        );
      }),
    );
  }
}
