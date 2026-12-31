import { addCustomItem } from "./custom-item-draft.js";
import { checkCustomItemApproval, parseCustomItemApproval } from "./custom-item-approval.js";
import { pricedDishUnit, readStaffDishUnits, staffUnitColumns } from "./staff-unit-names.js";
import { withIssuanceTransaction } from "@waitron/core";
import { workingOrders, parties, withTransaction, workingOrderLines, products } from "@waitron/db";
import { authorize, type PinThrottle } from "@waitron/identity";
import { readReceiptLanguage } from "@waitron/menu";
import {
  requireBodyUuid,
  readRawJsonBody,
  readJsonBody,
  requireUuidParam,
} from "@waitron/server-kit";
import { AppError, thousandthsToDecimal } from "@waitron/shared";
import { inArray, asc, eq } from "drizzle-orm";
import type { Hono } from "hono";
import { invalid } from "./bill-allocation.js";
import {
  readBillEditState,
  parseBillEditExpected,
  parseBillEditExpecteds,
} from "./bill-editing.js";
import { asObject, submissionIdOf } from "./bill-payments-api.js";
import { afterStaffChange } from "./after-staff-change.js";
import { readTillBalance } from "./guest-split.js";
import {
  readWaitingBookingPayments,
  type WaitingBookingPaymentView,
} from "./booking-advance-waiting.js";
import {
  customDeadEndLine,
  findDeadEnds,
  availableStations,
  type DeadEndLine,
} from "./dead-ends.js";
import { parseLateSend, withLateSendCheck } from "./late-send.js";
import { recallLine, type RecallAsk } from "./line-recall.js";
import { sendingCfg } from "./made-here.js";
import { VENUE_SERVICE } from "./modules.js";
import { moveSplitBill, moveWouldSend } from "./move-bill.js";
import { requireDining } from "./order-dining.js";
import {
  draftPricingLine,
  readDrafts,
  type BillEditState,
  saveDraft,
  splitDraft,
  takeOverDraft,
  type SubmitDraftInput,
  submitDraft,
} from "./order-drafts.js";
import { partyFamily, readBillsOfParties, partyZone } from "./parties.js";
import { refuseEarlierDaysDish } from "./reopened-party-guard.js";
import { requestCfg } from "./request-config.js";
import { readDraftPreview } from "./set-menu-draft-preview.js";
import { readBillLines } from "./stored-order-lines.js";
import { groupCommand, allergyCommand } from "./till-order-commands.js";
import { named } from "./till-order-zones.js";
import {
  otherPartyRead,
  requireDraftPartyParam,
  requirePartyParam,
  requireDraftId,
  requireRevision,
  requireDraftParam,
  parseDraftGroups,
  parseClosedZoneConfirmation,
  joinGroupOf,
} from "./till-request-fields.js";
import {
  run,
  runSaveDraft,
  runDeadEndsDraft,
  runBodyCourse,
  runBodyGroup,
  runDeadEndsOrder,
  runRecallLine,
} from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { requireSession } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { paysAfterSending } from "./working-order-context.js";
import { unsentDishLines } from "./working-order-kitchen-fire.js";
import { priceOrderLines } from "./working-order-pricing.js";
import { checkZones } from "./zone-access.js";
import type { TillSaleDeps } from "./working-order-context.js";
import type { Logger } from "./logger.js";
import "./errors.js";

export function mountTillDraftRoutes(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  pinThrottle: PinThrottle,
  fiscal: TillSaleDeps,
): void {
  app.get("/api/parties/:id/drafts", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { passive: true });
      const partyId = requireDraftPartyParam(c.req.param("id"));
      const answer = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
        await checkZones(tx, session, [{ partyId }]);
        const drafts = await readDrafts(tx, partyId);
        const family = await partyFamily(tx, partyId);
        const bills = await tx
          .select({ id: workingOrders.id })
          .from(workingOrders)
          .where(inArray(workingOrders.partyId, family))
          .orderBy(
            asc(workingOrders.openedAt),
            asc(workingOrders.orderNumber),
            asc(workingOrders.id),
          );
        const billEdits: BillEditState[] = [];
        for (const bill of bills) billEdits.push(await readBillEditState(tx, bill.id));
        return { drafts, billEdits };
      });
      return c.json(answer);
    }),
  );

  app.get("/api/parties/:id/split-sources", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { passive: true });
      const partyId = requirePartyParam(c.req.param("id")).toLowerCase();
      const answer = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
        await checkZones(tx, session, [{ partyId }]);
        const family = (await readBillsOfParties(tx, [partyId], log)).get(partyId)!;
        const { locale: namesLocale } = await readReceiptLanguage(tx);
        const bills = [];
        // Split shares one list with this party's tables first. Pay checks each bill separately.
        let bookingPaymentsWaiting: WaitingBookingPaymentView[] | undefined;
        const now = deps.clock.now().instant;
        for (const bill of family) {
          if (bill.partyId !== partyId) continue;
          if (bill.status !== "open" && bill.status !== "placed") continue;
          bookingPaymentsWaiting ??= await readWaitingBookingPayments(
            tx,
            deps.bookingPayments ?? [],
            partyId,
            now,
          );
          bills.push({
            billId: bill.workingOrderId,
            lines: await readBillLines(tx, bill.workingOrderId, namesLocale),
            balance: {
              ...(await readTillBalance(tx, bill.workingOrderId, { now, showTimeZone: true })),
              bookingPaymentsWaiting,
            },
          });
        }
        const [party] = await tx
          .select({ revision: parties.revision })
          .from(parties)
          .where(eq(parties.id, partyId));
        // A press sends this revision with these rows, so it is read in their transaction. An id
        // naming no party has no rows, and a split sent for it is refused whatever its revision.
        return { partyRevision: party?.revision ?? 0, bills };
      });
      return c.json(answer);
    }),
  );

  app.get("/api/parties/:id/bills/:billId/draft-preview", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { passive: true });
      const partyId = requireDraftPartyParam(c.req.param("id"));
      const billId = requireUuidParam(c.req.param("billId"), "WorkingOrderId").toLowerCase();
      const cfg = requestCfg(deps.cfg, session);
      const answer = await deps.db.withWriteLock(async () => {
        await checkZones(deps.db, session, [{ partyId }]);
        const query = c.req.query();
        const choice = query.occurrenceKey === undefined ? undefined : query;
        return readDraftPreview(
          deps.db,
          cfg,
          partyId,
          billId,
          undefined,
          parseClosedZoneConfirmation(undefined, session.personId, choice),
        );
      });
      return c.json(answer);
    }),
  );

  app.post("/api/parties/:id/bills/:billId/draft-preview", (c) =>
    runBodyCourse(c, log, async () => {
      // Passive, as its GET twin is, so a quote records no last-seen time for the device.
      const session = await requireSession(deps, c, { passive: true });
      const partyId = requireDraftPartyParam(c.req.param("id"));
      const billId = requireUuidParam(c.req.param("billId"), "WorkingOrderId").toLowerCase();
      const cfg = requestCfg(deps.cfg, session);
      const raw = await readRawJsonBody<unknown>(c);
      const answer = await deps.db.withWriteLock(async () => {
        await checkZones(deps.db, session, [{ partyId }]);
        const { lines, closedOrder } = asObject(raw);
        return readDraftPreview(
          deps.db,
          cfg,
          partyId,
          billId,
          { lines },
          parseClosedZoneConfirmation(undefined, session.personId, closedOrder),
        );
      });
      return c.json(answer);
    }),
  );

  app.post("/api/parties/:id/bills/:billId/recall", (c) =>
    runRecallLine(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const partyId = requireDraftPartyParam(c.req.param("id"));
      const billId = requireUuidParam(c.req.param("billId"), "WorkingOrderId").toLowerCase();
      const cfg = sendingCfg(requestCfg(deps.cfg, session), c, session.device);
      const body = asObject(await readRawJsonBody<unknown>(c));
      if (typeof body.line !== "object" || body.line === null || Array.isArray(body.line))
        throw invalid("line");
      const ask = {
        ...(body as unknown as RecallAsk),
        expectedBillRevision: requireRevision(body.expectedBillRevision, "expectedBillRevision"),
        expectedPartyRevision: requireRevision(body.expectedPartyRevision, "expectedPartyRevision"),
        submissionId: submissionIdOf(body),
      };
      const answer = await withTransaction(deps.db, async (tx) => {
        await requireEconomicWrite(tx, deps.cfg, deps.admission);
        await checkZones(tx, session, [{ partyId }]);
        return recallLine(
          tx,
          cfg,
          partyId,
          billId,
          ask,
          session.personId,
          deps.attendance === undefined
            ? undefined
            : { recorder: deps.attendance, clock: deps.clock },
        );
      });
      return c.json(answer);
    }),
  );

  app.post("/api/parties/:id/drafts/custom-item", (c) =>
    runSaveDraft(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const partyId = requireDraftPartyParam(c.req.param("id"));
      const cfg = sendingCfg(requestCfg(deps.cfg, session), c, session.device);
      const body = asObject(await readRawJsonBody<unknown>(c));
      const billId = requireBodyUuid(body.billId, "billId").toLowerCase();
      const expectedEdit = parseBillEditExpected(body.expectedEdit);
      const confirmation = await checkCustomItemApproval(
        deps.db,
        session,
        pinThrottle,
        parseCustomItemApproval(body.customItemApproval),
      );
      const answer = await withIssuanceTransaction(
        deps.db,
        async (tx) => {
          await requireEconomicWrite(tx, deps.cfg, deps.admission);
          await checkZones(tx, session, [{ partyId }]);
          return addCustomItem(
            tx,
            cfg,
            fiscal,
            deps.attendance,
            submissionIdOf(body),
            confirmation,
            {
              partyId,
              billId,
              operatorId: session.personId,
              expectedEdit,
              custom: body.custom,
              makeAt: body.makeAt ?? null,
            },
          );
        },
        log,
      );
      return c.json(answer);
    }),
  );

  app.put("/api/parties/:id/drafts", (c) =>
    runSaveDraft(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const partyId = requireDraftPartyParam(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const draftId = requireDraftId(body.draftId);
      const revision = requireRevision(body.revision);
      const draft = await withIssuanceTransaction(
        deps.db,
        async (tx) => {
          await requireEconomicWrite(tx, deps.cfg, deps.admission);
          await checkZones(tx, session, [{ partyId }]);
          const result = await saveDraft(
            tx,
            partyId,
            personId,
            {
              billId: body.billId,
              draftId,
              revision,
              lines: body.lines,
              expectedEdit: parseBillEditExpected(body.expectedEdit),
            },
            deps.attendance,
          );
          // `saveDraft` checked the lines; one with an id was in the basket already.
          if ((body.lines as { id?: string }[]).some(({ id }) => id === undefined))
            await refuseEarlierDaysDish(tx, cfg, result.edit.billId);
          await afterStaffChange(
            tx,
            fiscal,
            sendingCfg(cfg, c, session.device),
            result.edit.billId,
          );
          return result;
        },
        log,
      );
      return c.json(draft);
    }),
  );

  app.post("/api/parties/:id/drafts/:did/split", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const cfg = requestCfg(deps.cfg, session);
      const partyId = requireDraftPartyParam(c.req.param("id"));
      const draftId = requireDraftParam(c.req.param("did"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const command = groupCommand(session.personId, body);
      const table =
        body.toTableId === undefined
          ? undefined
          : {
              tableId: requireBodyUuid(body.toTableId, "toTableId").toLowerCase(),
              ...otherPartyRead(body),
              expectedEdits: parseBillEditExpecteds(body.expectedEdits),
            };
      if (table && body.destinationEdit !== undefined) throw invalid("toTableId");
      if (table && table.otherPartyId === undefined) throw invalid("otherPartyId");
      const saleCfg = sendingCfg(cfg, c, session.device);
      const result = await withIssuanceTransaction(
        deps.db,
        async (tx) => {
          await requireEconomicWrite(tx, deps.cfg, deps.admission);
          await checkZones(
            tx,
            session,
            named({ partyId }, table !== undefined && { tableId: table.tableId }),
          );
          return splitDraft(
            tx,
            cfg,
            partyId,
            draftId,
            {
              ...command,
              table,
              expectedEdit: parseBillEditExpected(body.expectedEdit),
              ...(body.destinationEdit === undefined
                ? {}
                : { destinationEdit: parseBillEditExpected(body.destinationEdit) }),
              lineIds: body.lineIds,
            },
            deps.attendance,
            async (billId, newBillId) => {
              const destinationPartyId = table
                ? await moveSplitBill(
                    tx,
                    saleCfg,
                    newBillId,
                    table.tableId,
                    partyId,
                    {
                      otherPartyId: table.otherPartyId,
                      expectedOtherPartyRevision: table.expectedOtherPartyRevision,
                      operatorId: session.personId,
                      expectedEdits: table.expectedEdits,
                      zoneConfirmation: parseClosedZoneConfirmation(
                        body.closedZoneId,
                        session.personId,
                      ),
                    },
                    deps.attendance && { recorder: deps.attendance, clock: deps.clock },
                    null,
                  )
                : partyId;
              await afterStaffChange(tx, fiscal, saleCfg, billId);
              return { destinationPartyId };
            },
          );
        },
        log,
      );
      return c.json(result);
    }),
  );

  app.post("/api/parties/:id/drafts/:did/take-over", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const partyId = requireDraftPartyParam(c.req.param("id"));
      const draftId = requireDraftParam(c.req.param("did"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const revision = requireRevision(body.revision);
      const draft = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ partyId }]);
        return takeOverDraft(
          tx,
          partyId,
          draftId,
          personId,
          {
            revision,
            expectedEdit: parseBillEditExpected(body.expectedEdit),
            submissionId: submissionIdOf(body),
          },
          deps.attendance,
        );
      });
      return c.json(draft);
    }),
  );

  app.post("/api/dead-ends/draft", (c) =>
    runDeadEndsDraft(c, log, async () => {
      const session = await requireSession(deps, c);
      const cfg = requestCfg(deps.cfg, session);
      const body = await readJsonBody<{ partyId: string; draftId: string; lineIds: string[] }>(c);
      const partyId = requireDraftPartyParam(body.partyId);
      const draftId = requireDraftParam(body.draftId);
      if (!Array.isArray(body.lineIds)) throw invalid("lineIds");
      const answer = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ partyId }]);
        const at = new Date();
        const draft = (await readDrafts(tx, partyId)).find((entry) => entry.id === draftId);
        if (draft === undefined) throw new AppError("draft.not_found", { draftId });
        const ids = new Set(body.lineIds);
        const selected = draft.lines.filter((line) => ids.has(line.id));
        if (selected.length !== ids.size || selected.some((line) => line.sourceLineId !== null))
          throw invalid("lineIds");
        const lines = selected.filter((line) => line.sourceLineId === null);
        const zoneId = await partyZone(tx, partyId);
        const priced = await priceOrderLines(
          tx,
          cfg,
          draft.billId,
          lines.map((line) => draftPricingLine(line, draft.lines.indexOf(line))),
          zoneId ?? undefined,
          undefined,
          "ignore",
          "none",
        );
        const parents = priced.lineRows.filter((line) => line.parentLineId === null);
        return {
          sends: true,
          deadEnds: await findDeadEnds(
            tx,
            zoneId,
            lines.flatMap((line, index) => {
              const dish = {
                key: line.id,
                productId: parents[index]!.productId!,
                ...pricedDishUnit(parents[index]!),
                quantity: line.quantity,
                makeAt: line.makeAt ?? null,
              };
              return line.custom ? customDeadEndLine({ ...dish, name: line.custom.name }) : [dish];
            }),
            at,
          ),
          stations: await availableStations(tx, at),
        };
      });
      return c.json(answer);
    }),
  );

  app.post("/api/parties/:id/drafts/:did/submit", (c) =>
    runBodyGroup(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const partyId = requireDraftPartyParam(c.req.param("id"));
      const draftId = requireDraftParam(c.req.param("did"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const intent = body.intent;
      if (intent !== undefined && intent !== "pay-and-send") throw invalid("intent");
      const input: SubmitDraftInput = {
        ...groupCommand(personId, body),
        intent,
        ...allergyCommand(body),
        expectedEdit: parseBillEditExpected(body.expectedEdit),
        draftRevision: requireRevision(body.draftRevision, "draftRevision"),
        groups: parseDraftGroups(body.groups),
        zoneConfirmation: parseClosedZoneConfirmation(
          body.closedZoneId,
          personId,
          body.closedOrder,
        ),
        ...joinGroupOf(body),
        dining: requireDining(body.dining),
      };
      const lateSend = parseLateSend(body.lateSend);
      const sendCfg = sendingCfg(cfg, c, session.device);
      const submitted = await withLateSendCheck(deps.db, session, pinThrottle, lateSend, (late) =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
            await requireEconomicWrite(tx, deps.cfg, deps.admission);
            await checkZones(tx, session, [{ partyId }]);
            if (intent === "pay-and-send")
              await authorize(tx, { sessionId: session.sessionId, permission: "payment.take" });
            const result = await submitDraft(
              tx,
              sendCfg,
              partyId,
              draftId,
              { ...input, lateSend: late },
              deps.attendance,
              (billId) => afterStaffChange(tx, fiscal, sendCfg, billId),
            );
            return result;
          },
          log,
        ),
      );
      return c.json(submitted);
    }),
  );

  // A tab does not re-price: the stored locked gross rides back verbatim. The revision is read in
  // the same transaction, so it is the one these lines are at.
  app.post("/api/dead-ends/order", (c) =>
    runDeadEndsOrder(c, log, async () => {
      const session = await requireSession(deps, c);
      const body = await readJsonBody<{ workingOrderId: string; toZoneId?: string }>(c);
      const id = requireUuidParam(body.workingOrderId, "WorkingOrderId");
      if (body.toZoneId !== undefined) requireUuidParam(body.toZoneId, "ServiceZoneId");
      const answer = await withTransaction(deps.db, async (tx) => {
        await checkZones(
          tx,
          session,
          named({ orderId: id }, body.toZoneId !== undefined && { zoneId: body.toZoneId }),
        );
        const at = new Date();
        const [order] = await tx
          .select({
            status: workingOrders.status,
            partyId: workingOrders.partyId,
            revision: workingOrders.revision,
          })
          .from(workingOrders)
          .where(eq(workingOrders.id, id));
        if (order === undefined || (order.status !== "open" && order.status !== "placed"))
          throw new AppError("working_order.not_found", { workingOrderId: id });
        const context = await VENUE_SERVICE.findOrderContext(tx, id);
        const zoneId = body.toZoneId ?? context?.zoneId ?? null;
        const unsent = await unsentDishLines(tx, id);
        const sends =
          unsent.length > 0 &&
          (body.toZoneId === undefined
            ? (context?.serviceMode ?? "prepay") === "prepay" ||
              (order.partyId === null && paysAfterSending(context?.serviceMode))
            : await moveWouldSend(tx, id, body.toZoneId));
        const chosen =
          unsent.length === 0
            ? []
            : await tx
                .select({
                  id: workingOrderLines.id,
                  name: workingOrderLines.name,
                  ...staffUnitColumns,
                  makeAt: workingOrderLines.makeAtStationId,
                  customItemKey: products.customItemKey,
                })
                .from(workingOrderLines)
                .leftJoin(products, eq(products.id, workingOrderLines.productId))
                .where(
                  inArray(
                    workingOrderLines.id,
                    unsent.map((line) => line.id),
                  ),
                );
        const units = await readStaffDishUnits(tx, sends ? chosen : []);
        const chosenById = new Map(chosen.map((line) => [line.id, line]));
        const asked: DeadEndLine[] = [];
        if (sends)
          for (const line of unsent) {
            if (line.productId === null) continue;
            const stored = chosenById.get(line.id);
            const asLine = {
              key: line.id,
              quantity: thousandthsToDecimal(line.quantity),
              ...units.get(line.id),
              makeAt: stored?.makeAt ?? null,
            };
            if (stored?.customItemKey == null) asked.push({ ...asLine, productId: line.productId });
            else
              asked.push(
                ...customDeadEndLine({ ...asLine, name: stored.name, productId: line.productId }),
              );
          }
        return {
          sends,
          deadEnds: sends ? await findDeadEnds(tx, zoneId, asked, at) : [],
          stations: await availableStations(tx, at),
          revision: order.revision,
        };
      });
      return c.json(answer);
    }),
  );
}
