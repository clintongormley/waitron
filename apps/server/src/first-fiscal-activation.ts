import { prepareSetupRecoveryPack } from "./setup-recovery-pack.js";
import type { Logger } from "./logger.js";
import { saveSmtpSettings } from "./mail-settings.js";
import { readNodeMembershipRow, withTransaction } from "@waitron/db";
import { initialSetupFor } from "@waitron/module";
import { AppError } from "@waitron/shared";
import {
  activateFirstSetup,
  stageBrowserBackupKey,
  firstSetupPublicationDigest,
  publishCheckedFirstSetup,
  checkedFirstSetupCommit,
  firstSetupProvisionRequest as firstFiscalProvisionRequest,
  type FirstSetupHold,
  type FirstSetupState,
  type VenueResult,
  type MadeMasterKey,
} from "@waitron/provisioning";
import type { SetupDeps } from "./setup-api-deps.js";
import type { FirstFiscalHost } from "./setup-first-fiscal-api.js";
import { firstSetupModuleContext } from "./first-fiscal-evidence.js";
import type { FirstSetupOwnerAttempt } from "./first-setup-owner.js";
import { parseEmailSettings } from "./email-settings-api.js";
import {
  isMembershipDocument,
  signBytes,
  verifyBytes,
  verifyMembershipDocument,
} from "@waitron/membership";
import { readNodeIdentity } from "@waitron/credentials";
import { venueFiscalSelection } from "@waitron/provisioning";
import "./errors.js";

function conflict(): never {
  throw new AppError("setup.attempt_uncertain", {});
}

export { firstSetupProvisionRequest as firstFiscalProvisionRequest } from "@waitron/provisioning";
export async function checkedFirstFiscalCommit(
  host: FirstFiscalHost,
  deps: SetupDeps,
  state: FirstSetupState,
) {
  return checkedFirstSetupCommit(host, deps, state);
}
export async function firstFiscalPayload(
  host: FirstFiscalHost,
  state: FirstSetupState,
  body: Record<string, unknown>,
) {
  if (
    Object.keys(body).some(
      (key) => !["mode", "aeatCert", "email", "firstSetup", "errorReportsEnabled"].includes(key),
    ) ||
    body.mode !== "live"
  )
    throw new AppError("setup.request_invalid", { field: "body" });
  if (body.errorReportsEnabled !== undefined && typeof body.errorReportsEnabled !== "boolean")
    throw new AppError("setup.request_invalid", { field: "errorReportsEnabled" });
  const errorReportsEnabled = body.errorReportsEnabled === true;
  if (body.firstSetup !== undefined) {
    const reference = body.firstSetup;
    if (
      typeof reference !== "object" ||
      reference === null ||
      Array.isArray(reference) ||
      Object.keys(reference).length !== 2 ||
      !("attemptId" in reference) ||
      !("revision" in reference)
    )
      throw new AppError("setup.request_invalid", { field: "firstSetup" });
    if (reference.attemptId !== state.frozen.attemptId || reference.revision !== state.revision)
      throw new AppError("setup.owner_required", {});
  }
  const contribution = venueFiscalSelection(
    host.modules,
    state.frozen.request.fiscalTerritory,
  ).contribution;
  if (contribution === undefined) conflict();
  const secret = contribution.provisioningSecret;
  const required = secret?.required(state.frozen.environment) ?? false;
  let aeatCert: unknown;
  if (required) {
    if (body.aeatCert === undefined)
      throw new AppError("setup.provisioning_secret_required", { module: contribution.id });
    aeatCert = await secret!.validate(body.aeatCert, { taxId: state.frozen.request.taxId });
  } else if (body.aeatCert !== undefined)
    throw new AppError("setup.request_invalid", { field: "aeatCert" });
  if (
    body.email !== undefined &&
    (typeof body.email !== "object" ||
      body.email === null ||
      Array.isArray(body.email) ||
      Object.keys(body.email).some(
        (key) => !["server", "port", "encryption", "user", "password", "from"].includes(key),
      ))
  )
    throw new AppError("setup.request_invalid", { field: "email" });
  for (const value of [body.email, body.aeatCert])
    if (value !== undefined && Buffer.byteLength(JSON.stringify(value)) > 65536)
      throw new AppError("setup.request_invalid", { field: "body" });
  const email =
    body.email === undefined
      ? undefined
      : parseEmailSettings(body.email as Record<string, unknown>);
  const digest = firstSetupPublicationDigest(state, {
    aeatCert,
    email,
    errorReportsEnabled,
  });
  return { contribution, secret, required, aeatCert, email, errorReportsEnabled, digest };
}
export interface FirstSetupOutput {
  log: Logger;
  language?: string | undefined;
  pack?: MadeMasterKey & { recoveryPackPdf?: string };
}

export async function activateFirstFiscal(
  host: FirstFiscalHost,
  deps: SetupDeps,
  owner: FirstSetupOwnerAttempt,
  body: Record<string, unknown>,
  hold: FirstSetupHold,
  output: FirstSetupOutput,
): Promise<VenueResult> {
  const state = await host.owner.authorize(owner);
  if (["uncertain", "abandoned", "claimed"].includes(state.status)) conflict();
  for (const module of state.frozen.modules)
    if (initialSetupFor(host.modules, module.module) !== undefined)
      await host.assertFreshAssignment(state, module.module);
  if (
    deps.provision === undefined ||
    deps.db === undefined ||
    deps.node === undefined ||
    deps.ring === undefined ||
    deps.establishIdentity === undefined ||
    deps.seedMembership === undefined ||
    deps.persistTrading === undefined
  )
    throw new AppError("setup.not_ready", {});
  host.assertSelection(state);
  const payload = await firstFiscalPayload(host, state, body),
    req = firstFiscalProvisionRequest(state);
  if (payload.errorReportsEnabled && !deps.initialiseErrorReports)
    throw new AppError("setup.not_ready", {});
  if (state.frozen.environment === "production" && payload.email === undefined)
    throw new AppError("setup.email_required", { field: "email" });
  await deps.writeClockSteps?.();
  return activateFirstSetup(
    host,
    {
      delivery: "browser",
      provision: (beforeTransaction) => deps.provision!(req, beforeTransaction),
      check: (current) => checkedFirstFiscalCommit(host, deps, current),
      assertReady: async () => {
        if (state.frozen.environment !== "production") return;
        if (deps.assertFiscalReady === undefined)
          throw new AppError("setup.fiscal_test_required", { module: payload.contribution.id });
        await deps.assertFiscalReady({
          request: req,
          contribution: payload.contribution,
          secret: payload.aeatCert,
        });
      },
      confirmCommitted: async (current) => {
        for (const module of current.frozen.modules) {
          const setup = initialSetupFor(host.modules, module.module);
          if (setup === undefined || setup.browserPublicationFromLocalCommit) continue;
          const evidence = await host.evidence.read(
            firstSetupModuleContext(current, module.module).binding,
          );
          if (
            typeof evidence?.current !== "object" ||
            evidence.current === null ||
            !("priorActivation" in evidence.current) ||
            evidence.current.priorActivation !== "committed"
          )
            throw new AppError("sif.allocation_invalid", {
              reason: "outside_confirmation_missing",
            });
        }
      },
      publish: (current, checked) =>
        publishCheckedFirstFiscal(
          host,
          deps,
          current,
          checked,
          { owner, body, payload, output },
          hold,
        ),
    },
    owner,
    payload.digest,
    hold,
  );
}

export async function publishCheckedFirstFiscal(
  host: FirstFiscalHost,
  deps: SetupDeps,
  state: FirstSetupState,
  checked: NonNullable<Awaited<ReturnType<typeof checkedFirstFiscalCommit>>>,
  publication: {
    output: FirstSetupOutput;
    owner: FirstSetupOwnerAttempt;
    body: Record<string, unknown>;
    payload: Awaited<ReturnType<typeof firstFiscalPayload>>;
  },
  hold: FirstSetupHold,
): Promise<VenueResult> {
  if (
    deps.db === undefined ||
    deps.node === undefined ||
    deps.ring === undefined ||
    deps.establishIdentity === undefined ||
    deps.seedMembership === undefined ||
    deps.persistTrading === undefined
  )
    throw new AppError("setup.not_ready", {});
  const { owner, payload, output } = publication;
  return publishCheckedFirstSetup(
    host,
    {
      delivery: "browser",
      db: deps.db,
      publishSelection: async (current) => {
        await host.publishSelection(current);
      },
      publishIdentity: async (result, state) => {
        const identity = () => readNodeIdentity(deps.db!, deps.node!, deps.ring!, result.nodeId);
        let own = await identity();
        // Establishing reuses a key already sealed, so a run interrupted between the two saves
        // finishes stamping it.
        if (own.trust[result.nodeId] === undefined) {
          await deps.establishIdentity!(result.nodeId);
          own = await identity();
        }
        const publicKey = own.trust[result.nodeId];
        if (publicKey === undefined || own.privateKey === null) conflict();
        const challenge = JSON.stringify([
          "waitron.first-setup-node-check",
          state.frozen.attemptId,
          result.nodeId,
        ]);
        if (!verifyBytes(challenge, signBytes(challenge, own.privateKey), publicKey)) conflict();
        let membership = await readNodeMembershipRow(deps.db!);
        if (membership === null) {
          await deps.seedMembership!(result.nodeId);
          membership = await readNodeMembershipRow(deps.db!);
        }
        if (
          membership === null ||
          !isMembershipDocument(membership.document) ||
          membership.document.body.term !== 0 ||
          membership.document.signerNodeId !== result.nodeId ||
          membership.document.body.nodes.length !== 1 ||
          membership.document.body.nodes[0]?.nodeId !== result.nodeId ||
          membership.document.body.nodes[0]?.standing !== "serving-primary" ||
          !verifyMembershipDocument(membership.document, own.trust).valid
        )
          conflict();
      },
      sealSettings: async (result) => {
        if (payload.required)
          await payload.secret!.seal(
            { db: deps.db!, ring: deps.ring!, nodeId: result.nodeId },
            payload.aeatCert,
          );
        const email = payload.email;
        if (email !== undefined)
          await withTransaction(deps.db!, (tx) => saveSmtpSettings(tx, deps.ring!, email, null));
        if (payload.errorReportsEnabled)
          await deps.initialiseErrorReports!(state.frozen.environment);
      },
      persistTrading: async (result, current) => {
        const pack = await prepareSetupRecoveryPack(
          deps.db!,
          host.roots.stateDir,
          result.nodeId,
          deps.writeDiskMasterKey,
          output.language,
          current.frozen.request.admin.locale,
          output.log,
          "live",
        );
        await deps.persistTrading!({
          nodeId: result.nodeId,
          environment: current.frozen.environment,
          ...(deps.devMode === true ? { developmentMode: true } : {}),
          onboardingIntent: "live",
        });
        await deps.clearConfiguration?.();
        await stageBrowserBackupKey(host.roots.stateDir, pack.publicKey);
        output.pack = await pack.save();
        await pack.retire();
      },
    },
    state,
    checked,
    owner,
    payload.digest,
    hold,
  );
}
