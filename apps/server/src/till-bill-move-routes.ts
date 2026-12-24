import { withIssuanceTransaction } from "@waitron/core";
import { withTransaction, workingOrderLines, type Transaction } from "@waitron/db";
import { and, eq } from "drizzle-orm";
import { readRawJsonBody } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import type { Hono } from "hono";
import { captureKitchenActivity } from "./attendance-capture.js";
import { guardPathParty, moveDishes, mergeBills, refuseClosedBill } from "./bill-actions.js";
import { invalid, money } from "./bill-allocation.js";
import { closeEmptyBill } from "./bill-close.js";
import {
  parseBillEditExpecteds,
  parseBillEditExpected,
  requireBillEditors,
} from "./bill-editing.js";
import { billNameZoneSubject, setBillName } from "./bill-identities.js";
import { asObject } from "./bill-payments-api.js";
import { readBillExcess } from "./bill-payment-rows.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { refuseTakenOff } from "./floor-today-table.js";
import { sendingCfg } from "./made-here.js";
import { readSentWork } from "./kitchen-ticket-paper.js";
import { requireBillOfParty } from "./parties.js";
import {
  previewBillMoveAllergy,
  moveBill,
  moveSplitBill,
  type MoveTarget,
  type OtherPartyRead,
} from "./move-bill.js";
import { guardReopenedBillParty } from "./reopened-party-guard.js";
import { requestCfg } from "./request-config.js";
import { recheckFireSession } from "./till-order-commands.js";
import { named } from "./till-order-zones.js";
import {
  requireTabParam,
  requireLineIds,
  requireOtherBill,
  billCommand,
  requireMoveTarget,
  moveCommand,
  dishMoveTarget,
  otherPartyRead,
  parseClosedZoneConfirmation,
  parseOriginalDiscounts,
} from "./till-request-fields.js";
import { run, runBodyLines } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { requireSession } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { PortionServiceState } from "./line-service-state.js";
import { splitLinesWithinOrder } from "./working-order-transfer.js";
import type { OrderAttendance, TillSaleDeps } from "./working-order-context.js";
import { checkZones, type ZoneSubject } from "./zone-access.js";
import type { Logger } from "./logger.js";
import "./errors.js";

export function mountTillBillMoveRoutes(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  fiscal: TillSaleDeps,
): void {
  // The path is the bill the dishes leave.
  app.post("/api/bills/:id/move-dishes", (c) =>
    runBodyLines(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const fromBillId = requireTabParam(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const lineIds = requireLineIds(body.lineIds);
      const part = readDishPart(body.part, lineIds);
      const target = dishMoveTarget(body);
      const command = {
        ...billCommand(personId, body),
        originalDiscounts: parseOriginalDiscounts(body.originalDiscounts),
      };
      const attendance =
        deps.attendance === undefined
          ? undefined
          : { recorder: deps.attendance, clock: deps.clock };
      const saleCfg = sendingCfg(cfg, c, session.device);
      const result = await withIssuanceTransaction(
        deps.db,
        async (tx) => {
          await requireEconomicWrite(tx, deps.cfg, deps.admission);
          await checkZones(tx, session, [
            { orderId: fromBillId },
            ...named(
              "billId" in target && target.billId !== null && { orderId: target.billId },
              "tableId" in target && { tableId: target.tableId },
            ),
          ]);
          const split = {
            ...command,
            admission: deps.admission,
            expectedEdits: parseBillEditExpecteds(body.expectedEdits),
            invoiceChoice: body.invoiceChoice,
          };
          const moving =
            part === undefined
              ? lineIds
              : [await splitDishPart(tx, cfg, fromBillId, target, split, part)];
          const moved =
            "tableId" in target
              ? await moveDishesToTable(
                  tx,
                  saleCfg,
                  fromBillId,
                  target.tableId,
                  moving,
                  split,
                  {
                    ...otherPartyRead(body),
                    ...(body.closedZoneId === undefined
                      ? {}
                      : {
                          zoneConfirmation: parseClosedZoneConfirmation(
                            body.closedZoneId,
                            personId,
                          ),
                        }),
                  },
                  attendance,
                )
              : await moveDishes(tx, cfg, fromBillId, target.billId, moving, split);
          // The portion picker’s payment floor also applies if the bill changed after it was read.
          if (part !== undefined) {
            const { excess } = await readBillExcess(tx, fromBillId);
            if (excess !== undefined)
              throw new AppError("bill.received_exceeds_total", {
                workingOrderId: fromBillId,
                excess: money(excess),
              });
          }
          const invoice = await issueIfFullyPaid(tx, fiscal, saleCfg, fromBillId, personId);
          const destinationInvoice = await issueIfFullyPaid(
            tx,
            fiscal,
            saleCfg,
            moved.billId,
            personId,
          );
          await captureKitchenActivity(tx, attendance, personId, [fromBillId, moved.billId]);
          return {
            ...moved,
            ...(destinationInvoice && { destinationInvoice }),
            ...(invoice === null ? {} : { invoice }),
          };
        },
        log,
      );
      return c.json(result);
    }),
  );

  app.put("/api/bills/:id/name", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const billId = requireTabParam(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      // The wire always carries a name; null or "" clears it.
      if (body.name === undefined) throw invalid("name");
      const command = {
        ...billCommand(session.personId, body),
        expectedEdit: parseBillEditExpected(body.expectedEdit),
      };
      const named = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [await billNameZoneSubject(tx, billId)]);
        return setBillName(tx, billId, body.name, command);
      });
      return c.json(named);
    }),
  );

  // The path is the bill merged INTO.
  app.post("/api/bills/:id/merge", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const intoBillId = requireTabParam(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const fromBillId = requireOtherBill(body.fromBillId, "fromBillId");
      const command = {
        ...billCommand(personId, body),
        invoiceChoice: body.invoiceChoice,
        originalDiscounts: parseOriginalDiscounts(body.originalDiscounts),
      };
      const join = async (tx: Transaction) => {
        await requireEconomicWrite(tx, deps.cfg, deps.admission);
        await checkZones(tx, session, [{ orderId: intoBillId }, { orderId: fromBillId }]);
        let attendance: OrderAttendance | undefined;
        if (deps.attendance !== undefined) {
          const reading = deps.clock.now();
          attendance = {
            recorder: deps.attendance,
            clock: {
              now: () => reading,
              anchor: (trusted) => deps.clock.anchor(trusted),
              currentAnchor: () => deps.clock.currentAnchor(),
            },
          };
        }
        await mergeBills(
          tx,
          cfg,
          intoBillId,
          fromBillId,
          {
            admission: deps.admission,
            ...command,
            expectedEdits: parseBillEditExpecteds(body.expectedEdits),
          },
          attendance,
        );
        const invoice = await issueIfFullyPaid(
          tx,
          fiscal,
          sendingCfg(cfg, c, session.device),
          intoBillId,
          personId,
        );
        await captureKitchenActivity(tx, attendance, personId, [intoBillId, fromBillId]);
        return invoice;
      };
      const invoice = await withIssuanceTransaction(deps.db, join, log);
      return invoice ? c.json({ invoice }) : c.body(null, 204);
    }),
  );

  app.post("/api/bills/:id/close", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const cfg = requestCfg(deps.cfg, session);
      const billId = requireTabParam(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const command = {
        ...billCommand(session.personId, body),
        expectedEdits: parseBillEditExpecteds(body.expectedEdits),
        admission: deps.admission,
      };
      const closed = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ orderId: billId }]);
        return closeEmptyBill(tx, cfg, billId, command);
      });
      return c.json(closed);
    }),
  );

  app.post("/api/bills/:id/move/allergy-preview", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const billId = requireTabParam(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const to = requireMoveTarget(body.to);
      if (!("tableId" in to)) throw invalid("to");
      const command = moveCommand(session.personId, body);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const current = await recheckFireSession(tx, session);
          await checkZones(tx, current, [{ orderId: billId }, { tableId: to.tableId }]);
          return previewBillMoveAllergy(tx, billId, to.tableId, command);
        }),
      );
    }),
  );

  app.post("/api/bills/:id/move", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const billId = requireTabParam(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const to = requireMoveTarget(body.to);
      const command = moveCommand(personId, body);
      const sendCfg = sendingCfg(cfg, c, session.device);
      if (command.placement?.targetBillId && "counter" in to)
        command.placement.counter = { fiscal, cfg: sendCfg };
      const result = await withIssuanceTransaction(
        deps.db,
        async (tx) => {
          const current =
            command.allergy === undefined ? session : await recheckFireSession(tx, session);
          await refuseBillDestination(tx, current, to, [{ orderId: billId }]);
          const recheckDevice = async (finishing: string | null) =>
            checkZones(
              tx,
              await recheckFireSession(tx, session),
              named(finishing !== null && { partyId: finishing }),
            );
          return moveBill(
            tx,
            sendCfg,
            billId,
            to,
            "counter" in to ? { ...command, recheckDevice } : command,
            deps.attendance === undefined
              ? undefined
              : { recorder: deps.attendance, clock: deps.clock },
          );
        },
        log,
      );
      return c.json(result);
    }),
  );
}

/**
 * The checks on the place a whole bill is sent to, by Move bill or by Reopen bill: the device
 * serves `also`'s zones and then the place's, and a table is not taken off today.
 */
export async function refuseBillDestination(
  tx: Transaction,
  session: { device: { deviceProfileId: string } },
  to: MoveTarget,
  also: ZoneSubject[] = [],
): Promise<void> {
  await checkZones(tx, session, [
    ...also,
    ...named(
      "tableId" in to && { tableId: to.tableId },
      "counter" in to && to.counter.zoneId !== null && { zoneId: to.counter.zoneId },
    ),
  ]);
  if ("tableId" in to) await refuseTakenOff(tx, [to.tableId]);
}

function readDishPart(
  raw: unknown,
  lineIds: readonly string[],
): { lineId: string; quantity: "1"; state: PortionServiceState } | undefined {
  if (raw === undefined) return;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw invalid("part");
  const { lineId, quantity, state } = asObject(raw);
  if (
    typeof lineId !== "string" ||
    lineIds.length !== 1 ||
    lineId.toLowerCase() !== lineIds[0] ||
    quantity !== "1" ||
    (state !== "served" && state !== "unserved")
  )
    throw invalid("part");
  return { lineId: lineIds[0], quantity, state };
}

async function splitDishPart(
  tx: Transaction,
  cfg: Parameters<typeof moveDishes>[1],
  billId: string,
  target: ReturnType<typeof dishMoveTarget>,
  command: Parameters<typeof moveDishes>[5],
  part: NonNullable<ReturnType<typeof readDishPart>>,
): Promise<string> {
  const { partyId, status } = await guardPathParty(tx, billId, command, {
    bump: false,
    guard: (inner, id, read, options) =>
      guardReopenedBillParty(inner, id, read, { billId, ...options }),
  });
  refuseClosedBill(billId, status);
  if (partyId === null) throw new AppError("bill.not_at_table", { workingOrderId: billId });
  const otherBill = "billId" in target ? target.billId : null;
  if (otherBill === billId) throw new AppError("tab.transfer_self", { tabId: billId });
  if (otherBill !== null) await requireBillOfParty(tx, partyId, otherBill);
  if ("tableId" in target) await refuseTakenOff(tx, [target.tableId]);
  const editing = otherBill === null ? [billId] : [billId, otherBill];
  await requireBillEditors(
    tx,
    editing,
    command.operatorId,
    "tableId" in target
      ? command.expectedEdits.filter((edit) => edit.billId === billId)
      : command.expectedEdits,
  );
  const [line] = await tx
    .select()
    .from(workingOrderLines)
    .where(
      and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.id, part.lineId)),
    );
  if (line === undefined || (line.sentAt === null && line.groupId === null))
    throw new AppError("tab.line_not_found", { tabId: billId, lineId: part.lineId });
  if (line.setMenuRole !== null)
    throw new AppError("set_menu.moves_with_set_menu", { dishName: line.name });
  if (line.unitPrecision !== 0 || !line.countAsPortions || line.quantity < 2000)
    throw new AppError("tab.transfer_quantity_invalid", {
      tabId: billId,
      lineNo: line.lineNo,
      quantity: part.quantity,
    });
  const split = await splitLinesWithinOrder(
    tx,
    cfg,
    billId,
    [{ lineNo: line.lineNo, quantity: part.quantity }],
    { splitExtras: true, portionState: part.state },
  );
  return split.get(line.id)!.id;
}

async function moveDishesToTable(
  tx: Transaction,
  cfg: Parameters<typeof moveBill>[1],
  fromBillId: string,
  tableId: string,
  lineIds: string[],
  split: Parameters<typeof moveDishes>[5],
  destination: OtherPartyRead & Pick<Parameters<typeof moveBill>[4], "zoneConfirmation">,
  attendance: OrderAttendance | undefined,
): Promise<{ billId: string }> {
  const { partyId } = await guardPathParty(tx, fromBillId, split, { bump: false });
  if (partyId === null) throw new AppError("bill.not_at_table", { workingOrderId: fromBillId });
  const before = await readSentWork(tx, fromBillId);
  const { billId } = await moveDishes(
    tx,
    cfg,
    fromBillId,
    null,
    lineIds,
    {
      ...split,
      expectedEdits: split.expectedEdits.filter((edit) => edit.billId === fromBillId),
    },
    { tellKitchen: false },
  );
  await moveSplitBill(
    tx,
    cfg,
    billId,
    tableId,
    partyId,
    {
      ...destination,
      operatorId: split.operatorId,
      expectedEdits: split.expectedEdits.filter((edit) => edit.billId !== fromBillId),
    },
    attendance,
    before,
  );
  return { billId };
}
