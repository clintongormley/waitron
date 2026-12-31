import {
  isPairingV4Profile,
  pairingDemoPayload,
  pairingV4Payload,
  pairingV5Payload,
} from "@waitron/contract";
import { hashSessionToken } from "@waitron/identity";
import { AppError } from "@waitron/shared";
import { fetchSetupAddress } from "./cloud-address-lookup.js";
import type { CloudConnectionStatus } from "./cloud-client.js";
import type {
  CloudConnectionOptions,
  CloudInstallationCredentials,
  CloudRegistration,
  SavedCloudState,
} from "./cloud-client-types.js";
import { fetchCloudEmailGrant } from "./cloud-email.js";
import { hasLiveLease, installationClient } from "./cloud-installation.js";
import {
  cloudSignInChallenge,
  newCloudSignInAttempt,
  newCloudSignInState,
  readCloudSignInReply,
  type CloudSignInBinding,
  type CloudSignInOperation,
  type CloudSignInReturn,
  type CloudSignInState,
  type PreparedSetupAdmin,
} from "./cloud-sign-in.js";
import "./errors.js";

export function createCloudClientSignIn({
  options,
  run,
  readState,
  remoteAccessWasOff,
  writeState,
  save,
  requestPairing,
}: {
  options: CloudConnectionOptions;
  run: <T>(
    work: () => Promise<T>,
    wait?: boolean,
    signal?: AbortSignal,
    key?: string | symbol,
  ) => Promise<T>;
  readState: () => Promise<SavedCloudState | CloudSignInState | undefined>;
  remoteAccessWasOff: () => Promise<boolean>;
  writeState: (state: SavedCloudState | CloudSignInState | undefined) => Promise<void>;
  save: (state: SavedCloudState, optionalHints?: boolean) => Promise<void>;
  requestPairing: <T>(
    action: string,
    bytes: Buffer,
    privateKey: string,
    readReply: (value: unknown) => T,
    signIn?: boolean,
  ) => Promise<T>;
}) {
  function exchangeSignIn(
    state: CloudSignInState,
    attempt: NonNullable<CloudSignInState["attempt"]>,
    operation: CloudSignInOperation,
  ) {
    const claims = {
      origin: state.origin,
      publicKey: state.publicKey,
      requestId: attempt.requestId,
      issuedAt: Date.now(),
    };
    const encode =
      attempt.kind === "setup" || attempt.resumeSetup ? pairingV5Payload : pairingV4Payload;
    let bytes: Buffer;
    const demo = attempt.setupIntent === "demo";
    if (operation.action !== "complete") {
      bytes = (demo ? pairingDemoPayload : encode)({ ...claims, ...operation });
    } else if (demo && operation.args.length === 4) {
      bytes = pairingDemoPayload({ ...claims, action: "complete", args: operation.args });
    } else if (!demo && operation.args.length === 5) {
      bytes = encode({ ...claims, action: "complete", args: operation.args });
    } else {
      throw new AppError("cloud.request_invalid", {});
    }
    return requestPairing(
      operation.action,
      bytes,
      state.privateKey,
      (value) => readCloudSignInReply(value, state.origin, attempt, operation),
      true,
    );
  }
  async function findSignInState() {
    if (!options.signIn || options.environment !== "test")
      throw new AppError("cloud.not_configured", {});
    const state = await readState();
    if (state && state.version !== 4) throw new AppError("cloud.binding_conflict", {});
    return state;
  }
  async function signInState() {
    const state = await findSignInState();
    if (!state) throw new AppError("cloud.not_configured", {});
    return state;
  }
  /** A Prepare box connects by sign-in unless its database already names a Cloud venue. */
  async function signInDue() {
    return options.signIn?.prepare === true && (await options.readVenueId()) === null;
  }
  async function signInStatus(state: CloudSignInState | undefined): Promise<CloudConnectionStatus> {
    const status = { state: "not_connected", code: "" } as const;
    const { signIn } = options;
    if (!state) {
      if (signIn?.demo) return { ...status, configured: false };
      return (await signInDue())
        ? { ...status, sameTabSignIn: true }
        : { ...status, signupUrl: `${options.origin}/signup` };
    }
    const attempt = state.attempt;
    const canSignIn =
      signIn &&
      (!signIn.demo ||
        (attempt?.setupIntent === "demo" &&
          attempt.publishedNodeId &&
          attempt.publishedNodeId === signIn.currentNodeId?.() &&
          (attempt.profile || Date.parse(attempt.expiresAt) > Date.now())));
    return { ...status, ...(canSignIn ? { sameTabSignIn: true } : { configured: false }) };
  }
  async function newInstalledState(): Promise<CloudSignInState> {
    const state = newCloudSignInState(options.origin);
    if (await remoteAccessWasOff()) state.remoteAccessEnabled = false;
    return state;
  }
  async function resetSignIn() {
    const state = await newInstalledState();
    await writeState(state);
    return signInStatus(state);
  }
  function sameBinding(attempt: CloudSignInBinding, binding: CloudSignInBinding) {
    return (
      attempt.kind === binding.kind &&
      attempt.tab === binding.tab &&
      attempt.session === hashSessionToken(binding.session)
    );
  }
  async function liveSetupAdmin(state: CloudSignInState, saveInProgress = false) {
    const held = state.setupAdmin;
    if (held && held.expiresAt <= Date.now() && !saveInProgress) {
      delete state.setupAdmin;
      await writeState(state);
      return;
    }
    return held;
  }
  async function setupAddressAttempt(binding: CloudSignInBinding) {
    if (options.signIn?.setup !== true) return;
    const state = await signInState();
    return provisionalSetupAttempt(state, binding);
  }
  function provisionalSetupAttempt(state: CloudSignInState, binding: CloudSignInBinding) {
    const attempt = activeSetupAttempt(state, binding);
    if (
      attempt?.setupIntent !== "demo" &&
      attempt?.provisionalRegistration &&
      !attempt.publishedNodeId
    )
      return { state, attempt, registration: attempt.provisionalRegistration };
  }
  function activeSetupAttempt(state: CloudSignInState, binding: CloudSignInBinding) {
    const attempt = state.attempt;
    if (
      attempt?.kind === "setup" &&
      attempt.phase === "account_bound" &&
      attempt.setupIntent === binding.setupIntent &&
      sameBinding(attempt, binding) &&
      Date.parse(attempt.expiresAt) > Date.now()
    )
      return attempt;
  }
  // An address lookup never holds the connection turn used by Provision.
  const setupAddressTurn = Symbol();
  let setupServiceLease:
    { requestId: string; credentials: CloudInstallationCredentials } | undefined;

  function setupServiceAccess(
    state: CloudSignInState,
    attempt: { requestId: string },
    registration: CloudRegistration,
  ) {
    if (setupServiceLease?.requestId !== attempt.requestId) {
      const { origin, publicKey, privateKey } = state;
      setupServiceLease = {
        requestId: attempt.requestId,
        credentials: { origin, publicKey, privateKey, environment: "test", view: { registration } },
      };
    }
    return setupServiceLease;
  }

  async function bindSetupAccount(
    state: CloudSignInState,
    attempt: NonNullable<CloudSignInState["attempt"]>,
    reply: Awaited<ReturnType<typeof exchangeSignIn>>,
    authorize: () => Promise<void>,
  ) {
    if (reply.state !== "account_bound") throw new AppError("cloud.request_unavailable", {});
    await authorize();
    attempt.phase = "account_bound";
    attempt.expiresAt = reply.expiresAt;
    if (reply.provisionalRegistration)
      attempt.provisionalRegistration = reply.provisionalRegistration;
    if (reply.accountEmail) attempt.accountEmail = reply.accountEmail;
    await writeState(state);
  }
  async function finishSignIn(
    state: CloudSignInState,
    requestId: string,
    reply: { registration: CloudRegistration; expiresAt: string },
    authorize: () => Promise<void>,
  ) {
    await authorize();
    const { registration, expiresAt } = reply;
    const profile = state.attempt?.profile;
    const legalBusinessName = profile?.length === 5 ? profile[4] : profile?.[3];
    await save({
      version: 2,
      signedIn: true,
      ...(state.attempt?.setupIntent === "demo" && { demo: true }),
      ...(state.attempt?.emailRelayEnabled && {
        emailRelayEnabled: true,
        paidEmailRelayEnabled: true,
      }),
      ...(state.remoteAccessEnabled === false && { remoteAccessEnabled: false }),
      origin: state.origin,
      privateKey: state.privateKey,
      publicKey: state.publicKey,
      environment: "test",
      venueId: registration.venueId,
      requestId,
      code: "",
      view: {
        state: "complete",
        environment: "test",
        requestId,
        expiresAt,
        registration,
        venueId: registration.venueId,
        organisationId: registration.organisationId,
        legalBusinessId: registration.legalBusinessId,
        ...(legalBusinessName && { legalBusinessName }),
      },
    });
  }
  async function completeSignIn(
    state: CloudSignInState,
    attempt: NonNullable<CloudSignInState["attempt"]>,
    bound: { expiresAt: string; provisionalRegistration?: CloudRegistration },
    authorize: () => Promise<void>,
  ) {
    await authorize();
    attempt.phase = "account_bound";
    attempt.expiresAt = bound.expiresAt;
    attempt.provisionalRegistration ??= bound.provisionalRegistration;
    if (!attempt.profile) {
      const profile = await options.signIn!.readProfile();
      if (!isPairingV4Profile(profile)) throw new AppError("cloud.request_invalid", {});
      const [country, name, address, , legalName] = profile;
      attempt.profile =
        attempt.setupIntent === "demo" ? [country, name, address, legalName] : profile;
    }
    await writeState(state);
    await authorize();
    const reply = await exchangeSignIn(state, attempt, {
      action: "complete",
      args: attempt.profile,
    }).catch((error: unknown) => {
      if (
        error instanceof AppError &&
        error.code === "cloud.binding_conflict" &&
        error.reason === "transfer_pending"
      )
        throw new AppError(
          error.code,
          { reason: error.reason, accountUrl: options.origin + "/account" },
          { reason: error.reason },
        );
      throw error;
    });
    if (reply.state !== "complete") throw new AppError("cloud.unavailable", {});
    await finishSignIn(state, attempt.requestId, reply, authorize);
  }
  async function recoverSignIn(
    state: CloudSignInState,
    attempt: NonNullable<CloudSignInState["attempt"]>,
    authorize: () => Promise<void>,
    ownAttempt = true,
  ) {
    const reply = await exchangeSignIn(state, attempt, { action: "status", args: [] });
    if (reply.state === "complete") await finishSignIn(state, attempt.requestId, reply, authorize);
    else {
      if (!ownAttempt) throw new AppError("cloud.binding_conflict", {});
      if (reply.state !== "account_bound") return false;
      await completeSignIn(state, attempt, reply, authorize);
    }
    return true;
  }
  return {
    recoverSignIn,
    signInDue,
    signInStatus,
    resetSignIn,
    async setupSignInAvailable() {
      if (options.signIn?.setup !== true || options.environment !== "test") return false;
      const state = await readState();
      return !state || state.version === 4;
    },
    async setupStaffEmailStatus(
      binding: CloudSignInBinding,
    ): Promise<{ status: "available" | "unavailable" | "expired"; accountEmail?: string }> {
      const state = await signInState();
      const attempt = state.attempt;
      if (attempt?.kind !== "setup") return { status: "unavailable" };
      if (!sameBinding(attempt, binding)) throw new AppError("cloud.binding_conflict", {});
      if (Date.parse(attempt.expiresAt) <= Date.now()) return { status: "expired" };
      return {
        status: provisionalSetupAttempt(state, binding) ? "available" : "unavailable",
        ...(attempt.accountEmail && { accountEmail: attempt.accountEmail }),
      };
    },
    async setupAddressLookup(
      binding: CloudSignInBinding,
      input: Parameters<typeof fetchSetupAddress>[1] | undefined,
      authorize: () => Promise<void>,
      signal: AbortSignal,
    ) {
      if (input === undefined) return { available: !!(await setupAddressAttempt(binding)) };
      const access = await run(
        async () => {
          const held = await setupAddressAttempt(binding);
          if (!held) throw new AppError("cloud.request_unavailable", {});
          const access = setupServiceAccess(held.state, held.attempt, held.registration);
          await installationClient(access.credentials, async () => {}, undefined).ensureLease(
            signal,
          );
          return access;
        },
        true,
        signal,
        setupAddressTurn,
      ).catch((error: unknown) => {
        if (error instanceof AppError || !signal.aborted) throw error;
        throw new AppError("cloud.unavailable", {});
      });
      await authorize();
      const held = await setupAddressAttempt(binding);
      if (held?.attempt.requestId !== access.requestId)
        throw new AppError("cloud.request_unavailable", {});
      return fetchSetupAddress(access.credentials, input, signal);
    },
    async publishSetupSignIn(binding: CloudSignInBinding, nodeId: string, askForEmail?: true) {
      return run(async () => {
        const state = await readState();
        if (state?.version !== 4 || options.signIn?.setup !== true) return;
        const attempt = activeSetupAttempt(state, binding);
        if (!attempt) return;
        if (!attempt.publishedNodeId && askForEmail) {
          const held = provisionalSetupAttempt(state, binding);
          if (held) {
            const { credentials: cached } = setupServiceAccess(state, attempt, held.registration);
            // Reuse a live lease without sharing an address search's pending renewal.
            const credentials = {
              ...cached,
              lifecycle: hasLiveLease(cached) ? structuredClone(cached.lifecycle) : undefined,
            };
            try {
              const signal = AbortSignal.timeout(8000);
              await installationClient(credentials, async () => {}, undefined).ensureLease(signal);
              const grant = await fetchCloudEmailGrant(
                credentials,
                signal,
                options.managementOrigin,
              );
              if (grant?.paid) attempt.emailRelayEnabled = true;
            } catch {
              // Without Cloud's answer, setup must still record the venue for publishing.
            }
          }
        }
        if (!attempt.publishedNodeId) {
          attempt.publishedNodeId = nodeId;
          delete state.setupOnly;
          await writeState(state);
        }
        return askForEmail ? attempt.emailRelayEnabled === true : undefined;
      });
    },
    async readSetupAdmin(
      binding: CloudSignInBinding,
      saveInProgress: boolean,
      requireBoundDemo = false,
    ) {
      return run(async () => {
        const state = await signInState();
        const held = await liveSetupAdmin(state, saveInProgress);
        if (!held || !sameBinding(held, binding) || held.setupIntent !== binding.setupIntent)
          throw new AppError("cloud.request_unavailable", {});
        if (requireBoundDemo && !saveInProgress && !activeSetupAttempt(state, binding))
          throw new AppError("cloud.request_unavailable", {});
        return held.admin;
      });
    },
    async clearSetupAdmin(discardUnusedKey = false) {
      return run(async () => {
        const state = await readState().catch((error: unknown) => {
          if (discardUnusedKey && error instanceof AppError && error.code === "cloud.state_invalid")
            return undefined;
          throw error;
        });
        if (state?.version !== 4) return;
        if (discardUnusedKey) {
          if (state.setupOnly) await writeState(undefined);
          return;
        }
        if (!state.setupAdmin && !state.attempt?.accountEmail) return;
        delete state.setupAdmin;
        delete state.attempt?.accountEmail;
        await writeState(state);
      });
    },
    async startSignIn(
      binding: CloudSignInBinding,
      authorize: () => Promise<void>,
      prepareAdmin?: (saved: PreparedSetupAdmin | undefined) => PreparedSetupAdmin,
      otherAccount = false,
    ) {
      return run(async () => {
        let state = await findSignInState();
        const setup = binding.kind === "setup";
        if (setup !== (options.signIn!.setup === true))
          throw new AppError("cloud.binding_conflict", {});
        const makesKey = setup ? prepareAdmin !== undefined : options.signIn!.prepare;
        if (!state && !makesKey) throw new AppError("cloud.not_configured", {});
        let attempt = state?.attempt;
        await authorize();
        if (!setup && options.signIn?.demo && attempt?.setupIntent !== "demo")
          throw new AppError("cloud.request_unavailable", {});
        if (otherAccount) {
          if (!attempt || attempt.publishedNodeId || !sameBinding(attempt, binding))
            throw new AppError("cloud.binding_conflict", {});
          attempt = undefined;
        }
        // Any other tab or device starts again; the saved attempt stays until the new one replaces it.
        if (
          setup &&
          attempt?.kind === "setup" &&
          !attempt.publishedNodeId &&
          !sameBinding(attempt, binding)
        )
          attempt = undefined;
        if (setup && attempt && attempt.setupIntent !== binding.setupIntent) {
          if (
            attempt.publishedNodeId ||
            (!sameBinding(attempt, binding) && Date.parse(attempt.expiresAt) > Date.now())
          )
            throw new AppError("cloud.binding_conflict", {});
          attempt = undefined;
        }
        if (setup && prepareAdmin) {
          const held = state && (await liveSetupAdmin(state));
          if (
            attempt &&
            Date.parse(attempt.expiresAt) > Date.now() &&
            !sameBinding(attempt, binding)
          )
            throw new AppError("cloud.binding_conflict", {});
          const previous =
            held && sameBinding(held, binding) && held.setupIntent === binding.setupIntent
              ? held.admin
              : undefined;
          const admin = prepareAdmin(previous);
          const fresh = state === undefined;
          state ??= { ...newCloudSignInState(options.origin), setupOnly: true };
          state.setupAdmin = {
            kind: "setup",
            tab: binding.tab,
            session: hashSessionToken(binding.session),
            ...(binding.setupIntent && { setupIntent: binding.setupIntent }),
            expiresAt: Date.now() + 43_800_000,
            admin,
          };
          await authorize();
          if (!fresh) await writeState(state);
        }
        state ??= await newInstalledState();
        const resumeSetup =
          !setup &&
          (options.signIn!.prepare ||
            attempt?.resumeSetup ||
            (attempt?.kind === "setup" && attempt.phase !== "awaiting_cloud"));
        const provisionalRegistration = resumeSetup ? attempt?.provisionalRegistration : undefined;
        const emailRelayEnabled = resumeSetup ? attempt?.emailRelayEnabled : undefined;
        if (attempt && attempt.kind !== binding.kind) {
          if (setup) throw new AppError("cloud.binding_conflict", {});
          const publishedHere =
            !!attempt.publishedNodeId &&
            attempt.publishedNodeId === options.signIn?.currentNodeId?.();
          if (attempt.setupIntent === "demo" && !publishedHere)
            throw new AppError("cloud.request_unavailable", {});
          try {
            if (publishedHere && Date.parse(attempt.expiresAt) > Date.now()) {
              if (await recoverSignIn(state, attempt, authorize)) return {};
            } else if (attempt.profile) {
              // Cloud can confirm a filed registration after the sign-in expires.
              const reply = await exchangeSignIn(state, attempt, { action: "status", args: [] });
              if (reply.state === "complete") {
                await finishSignIn(state, attempt.requestId, reply, authorize);
                return {};
              }
            }
          } catch (error) {
            if (!(error instanceof AppError) || error.code !== "cloud.request_unavailable")
              throw error;
          }
          if (attempt.setupIntent === "demo") throw new AppError("cloud.request_unavailable", {});
          attempt = undefined;
        }
        if (
          setup &&
          attempt &&
          attempt.phase !== "awaiting_cloud" &&
          Date.parse(attempt.expiresAt) > Date.now()
        ) {
          if (!sameBinding(attempt, binding)) throw new AppError("cloud.binding_conflict", {});
          if (attempt.phase === "account_bound") return {};
          const reply = await exchangeSignIn(state, attempt, { action: "status", args: [] });
          if (reply.state === "account_bound") {
            await bindSetupAccount(state, attempt, reply, authorize);
            return {};
          }
        }
        if (!setup && attempt && attempt.phase !== "awaiting_cloud") {
          const ownAttempt = sameBinding(attempt, binding);
          const otherActiveAttempt = !ownAttempt && Date.parse(attempt.expiresAt) > Date.now();
          if (otherActiveAttempt && attempt.phase !== "account_bound")
            throw new AppError("cloud.binding_conflict", {});
          try {
            if (await recoverSignIn(state, attempt, authorize, ownAttempt)) return {};
          } catch (error) {
            if (!(error instanceof AppError) || error.code !== "cloud.request_unavailable")
              throw error;
            if (otherActiveAttempt) throw new AppError("cloud.binding_conflict", {});
            attempt = undefined;
          }
        }
        if (!setup && (await options.readVenueId()))
          throw new AppError("cloud.binding_conflict", {});
        if (attempt && Date.parse(attempt.expiresAt) > Date.now()) {
          if (!sameBinding(attempt, binding)) throw new AppError("cloud.binding_conflict", {});
        } else {
          attempt = newCloudSignInAttempt({
            tab: binding.tab,
            session: hashSessionToken(binding.session),
            ...(setup && { kind: "setup" as const }),
            ...(binding.setupIntent && { setupIntent: binding.setupIntent }),
            ...(resumeSetup && { resumeSetup: true, provisionalRegistration, emailRelayEnabled }),
          });
          state.attempt = attempt;
          await writeState(state);
        }
        const result = await exchangeSignIn(state, attempt, {
          action: "start",
          args: [options.signIn!.callback, attempt.state, cloudSignInChallenge(attempt.verifier)],
        });
        attempt.expiresAt = result.expiresAt;
        await writeState(state);
        return { authorizationUrl: result.authorizationUrl };
      });
    },
    async returnSignIn(
      binding: CloudSignInBinding,
      input: CloudSignInReturn,
      authorize: () => Promise<void>,
    ) {
      return run(async () => {
        const state = await signInState();
        const attempt = state.attempt;
        if (
          !attempt ||
          (binding.kind === "setup") !== (options.signIn!.setup === true) ||
          !sameBinding(attempt, binding) ||
          attempt.requestId !== input.requestId ||
          attempt.state !== input.state
        )
          throw new AppError("cloud.binding_conflict", {});
        await authorize();
        if ("error" in input) {
          if (attempt.phase === "awaiting_cloud") {
            // A cancelled login can leave the original placeholder behind.
            if (attempt.resumeSetup) attempt.expiresAt = new Date(0).toISOString();
            else delete state.attempt;
            await writeState(state);
          }
          throw new AppError("cloud.request_unavailable", {});
        }
        if (
          attempt.resumeSetup &&
          attempt.phase === "awaiting_cloud" &&
          Date.parse(attempt.expiresAt) <= Date.now()
        )
          throw new AppError("cloud.binding_conflict", {});
        if (attempt.phase !== "awaiting_cloud") {
          if (attempt.kind === "setup") {
            if (attempt.phase === "account_bound") return;
            const reply = await exchangeSignIn(state, attempt, { action: "status", args: [] });
            if (reply.state === "account_bound") {
              await bindSetupAccount(state, attempt, reply, authorize);
              return;
            }
          } else if (await recoverSignIn(state, attempt, authorize)) return;
        }
        attempt.phase = "redeeming";
        await writeState(state);
        await authorize();
        const reply = await exchangeSignIn(state, attempt, {
          action: "redeem",
          args: [input.code, attempt.verifier],
        });
        if (attempt.kind === "setup") {
          await bindSetupAccount(state, attempt, reply, authorize);
        } else {
          if (reply.state !== "account_bound") throw new AppError("cloud.request_unavailable", {});
          await completeSignIn(state, attempt, reply, authorize);
        }
      });
    },
  };
}
