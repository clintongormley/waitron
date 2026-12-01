import { errnoOf } from "./errno.js";
import { peerBodyLimit } from "./peer-route-limits.js";
import "./errors.js";
import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { inTurn } from "@waitron/provisioning";
import { readNodeMembership, nowIso, type Database, type NodeDatabase } from "@waitron/db";
import {
  ACTIVATED_OR_LATER,
  insertHandoverActivationTx,
  readHandoverActivation,
  type SignedHandoverEnvelope,
} from "@waitron/handover";
import { servingPrimaryNodeId } from "@waitron/membership";
import {
  readHandoverOperation,
  readMirrorLink,
  readNodeMode,
  readOpenHandoverOperation,
  type HandoverOperation,
} from "@waitron/node-db";
import { createErrorBoundary, readJsonBody } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { oldBoxStillMain } from "./handover-chart.js";
import type { EmergencyHandover } from "./handover-emergency-api.js";
import { usableBase } from "./handover-destination-duty.js";
import {
  assertBindingNamesOperation,
  handoverPromotionContext,
  handoverSignInAttempt,
  OPERATION_ID_MAX_LENGTH,
  readOperationReadyToPromote,
  signInCredentials,
  switchStepFor,
} from "./handover-preparation.js";
import { SWITCH_SIGN_IN_STATUS, type SwitchSignIn } from "./handover-switch-proof.js";
import { advanceHandover, readHandoverEnvelope } from "./handover-store.js";
import type { Logger } from "./logger.js";
import { createPasswordThrottle, type PasswordThrottle } from "./password-throttle.js";
import { CHART_MINT_REFUSALS } from "./membership-mint.js";
import { assertHeldDocumentReadable, HELD_DOCUMENT_REFUSALS } from "./membership-trust.js";
import { boxExchange } from "./mirror-bundle-fetch.js";
import { requireNodeOperationHttps } from "./node-operation-https.js";
import type { createNodeOperationPreparation } from "./node-operation-preparation.js";
import type { FenceAttestation, PromoteRunResult, PromotionOperationRunner } from "./promote.js";
import { parseStandbyOperationInput } from "./recovery-module-operation.js";
import { clearSelectedCopy } from "./handover-copy-selection.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";

export interface HandoverActivationDeps {
  stateDir?: string;
  node: NodeDatabase;
  nodeId: string;
  appDb: Database;
  nodePreparation: ReturnType<typeof createNodeOperationPreparation>;
  passwordThrottle?: PasswordThrottle;
  switchSignIn?: SwitchSignIn;
  emergency?: EmergencyHandover;
  /** A mirror start keeps its runner through an in-process retry. Other starts supply null. */
  run:
    | ((
        attestation: FenceAttestation,
        operation: PromotionOperationRunner,
        beforeRestart: () => Promise<void>,
      ) => Promise<PromoteRunResult>)
    | null;
}

const STATUS: Record<string, ContentfulStatusCode> = {
  "password.invalid": 401,
  "password.throttled": 429,
  ...SWITCH_SIGN_IN_STATUS,
  "authorization.not_permitted": 403,
  "node.operation_page_required": 403,
  "handover.request_invalid": 400,
  "handover.operation_unknown": 404,
  "handover.step_out_of_order": 409,
  "handover.source_no_longer_main": 409,
  "handover.copy_mismatch": 409,
  "handover.source_still_answering": 409,
  "handover.source_not_established": 409,
  "module.operation_invalid": 400,
  "promotion.node_fenced": 409,
  "promotion.membership_superseded": 409,
  ...CHART_MINT_REFUSALS,
  ...HELD_DOCUMENT_REFUSALS,
};

const ALREADY_ANSWER = { activated: true, restarting: false } as const;

async function alreadyActivated(deps: HandoverActivationDeps, operationId: string) {
  const stored = await readHandoverOperation(deps.node, deps.nodeId, operationId);
  return stored?.role === "destination" && ACTIVATED_OR_LATER.includes(stored.state);
}

/** The signed step that let this box go ahead: a stored event's envelope, read here, never sent. */
async function storedEvidence(
  deps: HandoverActivationDeps,
  operation: HandoverOperation,
): Promise<SignedHandoverEnvelope<unknown>> {
  const envelope = await readHandoverEnvelope(deps, operation.operationId, operation.state);
  return JSON.parse(envelope) as SignedHandoverEnvelope<unknown>;
}

async function activate(
  c: Context,
  deps: HandoverActivationDeps,
  operationId: string,
  body: { moduleOperation?: unknown; signIn?: unknown },
  throttle: PasswordThrottle,
): Promise<{ activated: true; restarting: boolean }> {
  if (await alreadyActivated(deps, operationId)) {
    if (deps.stateDir !== undefined) await clearSelectedCopy(deps.stateDir);
    return ALREADY_ANSWER;
  }
  const operation = await readOperationReadyToPromote(deps, operationId);
  const { run } = deps;
  if (run === null)
    throw new AppError("handover.step_out_of_order", { from: operation.state, to: "activated" });
  const moduleOperation = parseStandbyOperationInput(body.moduleOperation);
  if (moduleOperation === null)
    throw new AppError("module.operation_invalid", { module: "unknown" });
  assertBindingNamesOperation(moduleOperation.binding, operation, deps.nodeId);
  // The committed promotion names this box the main box, and a repeat comes here to finish it.
  const committed = (await readHandoverActivation(deps.appDb, operationId)) !== null;
  const assertOldBoxStillMain = async (db: Parameters<typeof readNodeMembership>[0]) => {
    const held = await readNodeMembership(db);
    assertHeldDocumentReadable(held);
    if (!oldBoxStillMain(held, operation.sourceNodeId))
      throw new AppError("handover.source_no_longer_main", { operationId });
  };
  if (!committed) await assertOldBoxStillMain(deps.appDb);
  const credentials = await signInCredentials(
    deps.appDb,
    body.signIn,
    switchStepFor(c, deps.switchSignIn, operation),
  );
  const evidence = await storedEvidence(deps, operation);
  const result = await handoverSignInAttempt(throttle, credentials, () =>
    deps.nodePreparation.withPromotion(
      moduleOperation,
      credentials,
      handoverPromotionContext(operation),
      async (_modules, runner) => {
        if (!committed && operation.scenario === "emergency") {
          if (deps.emergency === undefined) throw new AppError("handover.copy_mismatch", {});
          await deps.emergency.assertMayActivate(operation, c.req.raw.signal);
        }
        return run(
          { oldNodeNeutralised: true },
          (context, consume) =>
            runner(context, async (tx, operations) => {
              // In the transaction that writes the chart: a chart taken after this waits behind it.
              await assertOldBoxStillMain(tx);
              const series = await consume(tx, operations);
              await insertHandoverActivationTx(tx, {
                operationId,
                scenario: operation.scenario,
                sourceNodeId: operation.sourceNodeId,
                destinationNodeId: operation.destinationNodeId,
                evidence,
                personId: credentials.personId,
                activatedAt: nowIso(),
              });
              if (operation.scenario === "emergency") await leaveOpenBillsForStaffTx(tx);
              return series;
            }),
          // Venue first, node after: a repeat finishes this record from the committed row, and no record
          // can claim a promotion that did not commit.
          async () => {
            await advanceHandover(deps, operationId, "activated", {});
            if (deps.stateDir !== undefined) await clearSelectedCopy(deps.stateDir);
          },
        );
      },
      // The password check takes long enough for the operation to move on.
      async () => {
        await readOperationReadyToPromote(deps, operationId);
      },
    ),
  );
  if (!result.alreadyPrimary) return { activated: true, restarting: result.restarting };
  if ((await readHandoverActivation(deps.appDb, operationId)) === null)
    throw new AppError("handover.step_out_of_order", {
      from: operation.state,
      to: "activated",
    });
  await advanceHandover(deps, operationId, "activated", {});
  if (deps.stateDir !== undefined) await clearSelectedCopy(deps.stateDir);
  return ALREADY_ANSWER;
}

/**
 * `POST /api/node/handover/:operationId/activate`: a password sign-in, or for an emergency a passkey
 * or this box's switch proof, checked against the placed copy, then this box takes on its own filing
 * identity under the name its preparation selected.
 */
export function mountHandoverActivationApi(
  app: Hono,
  deps: HandoverActivationDeps,
  log: Logger = () => {},
): void {
  const run = createErrorBoundary(STATUS, "handover-activation.failed");
  const throttle = deps.passwordThrottle ?? createPasswordThrottle();

  app.use("/api/node/handover/:operationId/activate", peerBodyLimit(1048576));
  app.post("/api/node/handover/:operationId/activate", (c) =>
    run(c, log, async () => {
      c.header("Cache-Control", "no-store");
      requireNodeOperationHttps(c);
      const operationId = c.req.param("operationId");
      if (operationId.length > OPERATION_ID_MAX_LENGTH)
        throw new AppError("handover.request_invalid", { field: "operationId" });
      const body = await readJsonBody<{ moduleOperation?: unknown; signIn?: unknown }>(c);
      // In turn, not sharing the first attempt's answer as a capture does: each caller's own
      // sign-in decides its own refusal, and the turn behind a success finds it activated.
      return c.json(
        await inTurn(deps.node, operationId, () => activate(c, deps, operationId, body, throttle)),
      );
    }),
  );
}

const CHART_POST_LIMIT_MS = 30_000;

// The route answers `{ accepted }` or one short error.
const MAX_CHART_ANSWER_BYTES = 64 * 1024;

export interface ChartPostDeps {
  db: Database;
  node: NodeDatabase;
  nodeId: string;
  log: Logger;
  limitMs?: number;
}

export interface ChartPost {
  /** Resolves when the post has ended, however it ended; it never rejects. */
  settled: Promise<void>;
  /** Ends a post under way, and resolves as `settled` does. */
  stop(): Promise<void>;
}

async function sendChartToSource(deps: ChartPostDeps, stopping: AbortSignal): Promise<void> {
  const { mode } = await readNodeMode(deps.node, deps.nodeId);
  if (mode === "mirror") return;
  const operation = await readOpenHandoverOperation(deps.node, deps.nodeId);
  if (operation?.role !== "destination" || !ACTIVATED_OR_LATER.includes(operation.state)) return;
  const { operationId, sourceNodeId } = operation;
  const chart = await readNodeMembership(deps.db);
  if (chart === null) return;
  const source = chart.body.nodes.find((n) => n.nodeId === sourceNodeId);
  if (source === undefined) return;
  const link = await readMirrorLink(deps.node, deps.nodeId);
  const base = usableBase(source.contactUrl);
  if (link === null || link.originNodeId !== sourceNodeId || base === undefined) {
    deps.log("warn", "handover-activation.chart_no_address", { operationId, sourceNodeId });
    return;
  }
  let answer: { status: number; text: string };
  let accepted: unknown;
  try {
    answer = await boxExchange(
      new URL(`${base}/api/node/membership`),
      {
        method: "POST",
        trust: { ca: link.boxCaPem, rejectUnauthorized: true },
        signal: AbortSignal.any([
          stopping,
          AbortSignal.timeout(deps.limitMs ?? CHART_POST_LIMIT_MS),
        ]),
        body: JSON.stringify({ document: chart }),
      },
      MAX_CHART_ANSWER_BYTES,
    );
    accepted =
      answer.status === 200 && (JSON.parse(answer.text) as { accepted?: unknown }).accepted;
  } catch (error) {
    if (stopping.aborted) return;
    deps.log("warn", "handover-activation.chart_post_failed", {
      operationId,
      sourceNodeId,
      error: String(error),
      errorCodes: (error instanceof AggregateError ? error.errors : [error]).map(
        (inner: unknown) => errnoOf(inner) ?? "unknown",
      ),
    });
    return;
  }
  if (accepted) {
    const primaryNodeId = servingPrimaryNodeId(chart);
    if (primaryNodeId === deps.nodeId) {
      deps.log("info", "handover-activation.chart_posted", { operationId, sourceNodeId });
    } else {
      deps.log("warn", "handover-activation.chart_primary_mismatch", {
        operationId,
        sourceNodeId,
        primaryNodeId: primaryNodeId ?? null,
      });
    }
    return;
  }
  deps.log("warn", "handover-activation.chart_not_accepted", {
    operationId,
    sourceNodeId,
    status: answer.status,
  });
}

/**
 * Hands the old box this box's chart, as a till would (`POST /api/node/membership`): one attempt per
 * start, on a box that is not a mirror and holds an open destination operation at `activated` or
 * later. Nothing waits for it, and a failure is only logged, so an old box that is switched off or
 * stalled costs this start nothing.
 *
 */
export function postChartToSource(deps: ChartPostDeps): ChartPost {
  const stopping = new AbortController();
  const settled = sendChartToSource(deps, stopping.signal).catch((error: unknown) => {
    if (stopping.signal.aborted) return;
    deps.log("warn", "handover-activation.chart_post_failed", { error: String(error) });
  });
  return {
    settled,
    stop: () => {
      stopping.abort();
      return settled;
    },
  };
}
