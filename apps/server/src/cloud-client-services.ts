import { createHash } from "node:crypto";
import { encodeEmergencySpareRenewal } from "@waitron/contract";
import { AppError } from "@waitron/shared";
import { registeredAddressLookup } from "./cloud-address-lookup.js";
import { fetchBillingDisplay, type BillingDisplay, type BillingRefusal } from "./cloud-billing.js";
import type { CloudConnectionOptions, SavedCloudState } from "./cloud-client-types.js";
import {
  checkCloudMailRetry,
  fetchCloudEmailGrant,
  fetchSameTaxId,
  rememberEmailGrant,
  fetchPaidMailFailures,
  resumePaidCloudMail,
  sendCloudEmail,
  sendCloudMailRetry,
  type CloudEmail,
  type CloudEmailGrant,
  type PaidMailRetryOutcome,
} from "./cloud-email.js";
import {
  canHandOver,
  hasLiveLease,
  installationClient,
  pendingRequest,
} from "./cloud-installation.js";
import { fetchOwnerRecovery, ownerRecoveryBinding } from "./cloud-owner-recovery.js";
import { refreshStaffCertificate } from "./cloud-staff-certificate.js";
import {
  abandonTranslation,
  collectTranslation,
  type OnRefusal,
  refusalOf,
  releaseTranslation,
  serviceExchange,
  submitTranslation,
  translationStatus,
} from "./cloud-translation.js";
import { remoteCertificateHostnameFrom, staffHostnameFrom } from "./cloud-tunnel.js";
import "./errors.js";

export type StaffReportDelivery = "sent" | "retry" | "stop";

export function createCloudClientServices({
  options,
  run,
  read,
  save,
  registrationOf,
}: {
  options: CloudConnectionOptions;
  run: <T>(work: () => Promise<T>, wait?: boolean, signal?: AbortSignal) => Promise<T>;
  read: () => Promise<SavedCloudState | undefined>;
  save: (state: SavedCloudState) => Promise<void>;
  registrationOf: (state: SavedCloudState | undefined) => string | undefined;
}) {
  // Holds the shared lock only to renew the lease, never across a translation exchange, so no
  // refresh or report waits, or is refused `cloud.busy`, while one waits on Cloud.
  async function leaseState(signal?: AbortSignal): Promise<SavedCloudState> {
    const current = await read();
    if (current && hasLiveLease(current)) return current;
    try {
      return await run(
        async () => {
          const state = await read();
          if (!state?.view?.registration || state.lifecycle?.revoked)
            throw new AppError("cloud.not_configured", {});
          await installationClient(state, save, options).ensureLease(signal);
          return state;
        },
        true,
        signal,
      );
    } catch (error) {
      if (error instanceof AppError || !signal?.aborted) throw error;
      throw new AppError("cloud.unavailable", {});
    }
  }
  // A refresh can renew the lease while a call waits on Cloud; dropping that fresh lease on the
  // old one's invalid_proof would only force another renewal. The connection can also be paired
  // again meanwhile, and the old installation's refusal says nothing about the new one.
  const recordRefusal: OnRefusal = (refusal, used, publicKey) =>
    run(async () => {
      const state = await read();
      if (!state?.lifecycle || state.publicKey !== publicKey) return;
      const c = state.lifecycle;
      // Only a lifecycle answer says that another box took a real box's place, so leave a renewal
      // possible.
      if (refusal === "revoked" && state.environment === "production") delete c.lease;
      else if (JSON.stringify(c.lease) !== used) return;
      else if (refusal === "revoked" && c.pending?.action !== "revoke")
        return installationClient(state, save, options).askWhetherEnded();
      else delete c.lease;
      await save(state);
    }, true);
  async function ownerRecovery(
    authorize: () => Promise<string>,
    decision: { action: "approve" | "refuse"; request: unknown } | undefined,
    signal?: AbortSignal,
  ) {
    const binding = ownerRecoveryBinding(await read());
    const deadline = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(8000)])
      : AbortSignal.timeout(8000);
    await leaseState(deadline);
    const actor = await authorize();
    const state = await read();
    if (ownerRecoveryBinding(state) !== binding) throw new AppError("cloud.binding_conflict", {});
    const result = await fetchOwnerRecovery(state!, actor, decision, deadline, recordRefusal);
    // A confirmed decision has taken effect; a later authority change cannot withdraw it.
    if (
      !decision &&
      ((await authorize()) !== actor || ownerRecoveryBinding(await read()) !== binding)
    )
      throw new AppError("cloud.binding_conflict", {});
    return result;
  }
  // Cloud's billing contract allows one read a minute across every dashboard (Retry-After may ask
  // for longer) and no snapshot on disk, so the last read and its outcome live here, per registration.
  let billingRead:
    | { registration: string; notBefore: number; outcome: Promise<BillingDisplay | null> }
    | undefined;
  let failuresRead:
    | { registration: string; notBefore: number; outcome: ReturnType<typeof fetchPaidMailFailures> }
    | undefined;
  async function staffEmailPairing() {
    const state = await read();
    return registrationOf(state) ? state : undefined;
  }
  function requireSamePairing(
    latest: SavedCloudState | undefined,
    used: SavedCloudState,
  ): asserts latest is SavedCloudState {
    if (!latest || registrationOf(latest) !== registrationOf(used))
      throw new AppError("cloud.unavailable", {});
  }
  async function rememberEmailRelay(
    used: SavedCloudState,
    grant: CloudEmailGrant | null,
    signal?: AbortSignal,
  ) {
    await run(
      async () => {
        const latest = await read();
        requireSamePairing(latest, used);
        const { paidEmailRelayEnabled, signInCodeRelayEnabled } = latest;
        rememberEmailGrant(latest, grant);
        const enabled = grant !== null;
        if (
          latest.emailRelayEnabled === enabled &&
          latest.paidEmailRelayEnabled === paidEmailRelayEnabled &&
          latest.signInCodeRelayEnabled === signInCodeRelayEnabled
        )
          return;
        latest.emailRelayEnabled = enabled;
        await save(latest);
      },
      true,
      signal,
    );
  }
  async function staffEmailAction<T>(exchange: (state: SavedCloudState) => Promise<T>) {
    try {
      const pairing = await staffEmailPairing();
      if (!pairing) throw new AppError("cloud.unavailable", {});
      const used = await leaseState();
      requireSamePairing(used, pairing);
      const result = await exchange(used);
      requireSamePairing(await staffEmailPairing(), used);
      return { used, result };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError("cloud.unavailable", {});
    }
  }
  async function paidFailureConfiguration() {
    const pairing = await staffEmailPairing();
    const registration = registrationOf(pairing);
    if (!registration || pairing?.paidEmailRelayEnabled !== true) {
      failuresRead = undefined;
      return null;
    }
    if (
      !failuresRead ||
      failuresRead.registration !== registration ||
      Date.now() >= failuresRead.notBefore
    ) {
      const outcome = staffEmailAction((state) => {
        requireSamePairing(state, pairing);
        return fetchPaidMailFailures(state, recordRefusal);
      }).then(({ result }) => result);
      const entry = { registration, notBefore: Infinity, outcome };
      failuresRead = entry;
      const settle = () => {
        entry.notBefore = Date.now() + 60_000;
      };
      void outcome.then(settle, settle);
    }
    const result = await failuresRead.outcome;
    requireSamePairing(await staffEmailPairing(), pairing);
    return result;
  }
  // Authorised shutdowns deny admission while a Cloud exchange holds the write lock.
  let stopping = 0;
  async function runSwitch<T>(enabled: boolean, work: () => Promise<T>) {
    if (!enabled) stopping++;
    try {
      return await run(work, true);
    } finally {
      if (!enabled) stopping--;
    }
  }

  return {
    runSwitch,
    /** Until a renewal says so, Cloud would open the address on a spare after "off", or refuse it after "on". */
    async saveRemoteAccess(state: SavedCloudState, enabled: boolean) {
      const named = canHandOver(state);
      state.remoteAccessEnabled = enabled;
      const changed = state.emergencySpare && named !== canHandOver(state);
      if (changed)
        (state.lifecycle ??= { unavailable: false, revoked: false }).pending = pendingRequest(
          "renew",
          undefined,
          named ? "{}" : encodeEmergencySpareRenewal(state.emergencySpare!),
        );
      await save(state);
      // Not awaited: the switch never waits for Cloud. The connection job sends a failed one again.
      if (changed) void leaseState().catch(() => {});
    },
    leaseState,
    recordRefusal,
    async sameTaxId(taxId: string, letters?: string, signal?: AbortSignal) {
      const timeout = AbortSignal.timeout(3000);
      const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        const state = await leaseState(deadline);
        return await fetchSameTaxId(state, taxId, letters, deadline);
      } catch {
        // Older Clouds refuse this optional question as invalid proof. Keep the pass.
        return undefined;
      }
    },
    addressLookup: registeredAddressLookup({ read, registrationOf, leaseState, recordRefusal }),
    async emailRelayEnabled(purpose?: "sign_in") {
      if (purpose === "sign_in")
        return (await staffEmailPairing())?.signInCodeRelayEnabled === true;
      const state = await read();
      return (
        state?.emailRelayEnabled === true ||
        (!state?.lifecycle?.revoked && state?.paidEmailRelayEnabled === true)
      );
    },
    async paidEmailRelayEnabled() {
      const state = await staffEmailPairing();
      return state?.paidEmailRelayEnabled === true;
    },
    async emailRelay(signal?: AbortSignal) {
      const before = await read();
      if (!before?.view?.registration) return null;
      let grant: CloudEmailGrant | null;
      let used: SavedCloudState;
      try {
        used = await leaseState(signal);
        grant = await fetchCloudEmailGrant(used, signal, options.managementOrigin, recordRefusal);
      } catch (error) {
        const latest = await read();
        if (latest?.emailRelayEnabled || latest?.paidEmailRelayEnabled) throw error;
        return null;
      }
      await rememberEmailRelay(used, grant, signal);
      return grant;
    },
    async paidMailFailures() {
      return (await paidFailureConfiguration())?.feed ?? null;
    },
    async resumePaidMail(pauseId: string) {
      const { used, result } = await staffEmailAction((state) =>
        resumePaidCloudMail(state, pauseId, recordRefusal),
      );
      if (failuresRead?.registration === registrationOf(used)) failuresRead = undefined;
      return result;
    },
    async openPaidMailRetry(sourceId: string) {
      const configuration = await paidFailureConfiguration();
      const grant = configuration?.grant;
      if (!configuration?.feed.typedRetry || !grant?.enabled || grant.paid !== true) return null;
      const entry = configuration.feed.entries.find(({ messageId }) => messageId === sourceId);
      if (!entry) return null;
      return {
        entry,
        async send(messageId: string, message: CloudEmail): Promise<PaidMailRetryOutcome> {
          let state: SavedCloudState;
          try {
            state = await leaseState();
          } catch {
            return { status: "refused" };
          }
          return sendCloudMailRetry(state, grant, messageId, message);
        },
      };
    },
    async checkPaidMailRetry(messageId: string): Promise<PaidMailRetryOutcome> {
      try {
        return (await staffEmailAction((state) => checkCloudMailRetry(state, messageId))).result;
      } catch {
        return { status: "unknown" };
      }
    },
    async sendEmail(grant: CloudEmailGrant, id: string, message: CloudEmail, signal?: AbortSignal) {
      let state: SavedCloudState;
      try {
        state = await leaseState(signal);
      } catch {
        return {
          status: "rejected" as const,
          failureCode: "mail.relay_refused" as const,
          serverRefused: true as const,
        };
      }
      return sendCloudEmail(state, grant, id, message, signal);
    },
    ownerRecoveryRead: (authorize: () => Promise<string>, signal?: AbortSignal) =>
      ownerRecovery(authorize, undefined, signal),
    ownerRecoveryDecide: (
      action: "approve" | "refuse",
      request: unknown,
      authorize: () => Promise<string>,
      signal?: AbortSignal,
    ) => ownerRecovery(authorize, { action, request }, signal),
    async errorReportRegistration(): Promise<string | undefined> {
      return registrationOf(await read());
    },
    async sendErrorReport(
      registration: string,
      operationId: string,
      body: string,
      signal?: AbortSignal,
    ): Promise<void> {
      const state = await leaseState(signal);
      if (registrationOf(state) !== registration || signal?.aborted)
        throw new AppError("cloud.unavailable", {});
      const reply = await serviceExchange(
        state,
        "error-report",
        operationId,
        body,
        {},
        signal,
        recordRefusal,
        {
          requireVersion: false,
          refusal: (status, value) =>
            status === 409 ? new AppError("cloud.unavailable", {}) : refusalOf(status, value),
        },
      );
      if (reply.accepted !== true || Object.keys(reply).length !== 1)
        throw new AppError("cloud.unavailable", {});
    },
    async sendStaffReport(
      registration: string,
      operationId: string,
      body: string,
      signal?: AbortSignal,
      action: "staff-report" | "staff-description" = "staff-report",
    ): Promise<StaffReportDelivery> {
      const bytes = Buffer.from(body, "utf8");
      if (bytes.length === 0 || bytes.length > 16_384) return "stop";
      let time: unknown;
      try {
        time = JSON.parse(body)?.time;
      } catch {
        return "stop";
      }
      const deadline = AbortSignal.any([AbortSignal.timeout(8000), ...(signal ? [signal] : [])]);
      try {
        const state = await leaseState(deadline);
        if (registrationOf(state) !== registration || deadline.aborted) return "retry";
        const signedBody = JSON.stringify({
          version: 1,
          bodySha256: createHash("sha256").update(bytes).digest("hex"),
          bodyBytes: bytes.length,
        });
        const reply = await serviceExchange(
          state,
          action,
          operationId,
          signedBody,
          { body },
          deadline,
          recordRefusal,
          {
            requireVersion: false,
            refusal: (status, value, headers) => {
              // The body keeps its original time even after the box corrects its clock.
              const cloudTime = Date.parse(headers.get("date") ?? "");
              if (
                status === 400 &&
                (value as { error?: string } | null)?.error === "invalid_input" &&
                typeof time === "number" &&
                time > cloudTime + 60_000
              )
                return new AppError("cloud.unavailable", {});
              if (status === 409) return new AppError("cloud.request_invalid", {});
              return refusalOf(status, value);
            },
          },
        );
        return reply.received === true && Object.keys(reply).length === 1 ? "sent" : "retry";
      } catch (error) {
        return error instanceof AppError && error.code === "cloud.request_invalid"
          ? "stop"
          : "retry";
      }
    },
    async outsideHostname(availability = false) {
      const state = await read();
      if (availability) return staffHostnameFrom(state);
      if (stopping) return;
      return options.nodeId && state?.outsideDashboardNode === options.nodeId
        ? remoteCertificateHostnameFrom(state)
        : undefined;
    },
    setOutsideDashboard(enabled: boolean, authorize: () => Promise<void>) {
      return runSwitch(enabled, async () => {
        const state = await read();
        const hostname = remoteCertificateHostnameFrom(state);
        if (!options.nodeId || !state?.view?.registration || (enabled && !hostname))
          throw new AppError("cloud.not_configured", {});
        await authorize();
        if (enabled) state.outsideDashboardNode = options.nodeId;
        else delete state.outsideDashboardNode;
        await save(state);
        return enabled ? hostname : undefined;
      });
    },
    async staffAdmitted(): Promise<boolean> {
      return staffHostnameFrom(await read()) !== undefined;
    },
    async staffCertificate(signal?: AbortSignal): Promise<boolean> {
      if (remoteCertificateHostnameFrom(await read()) === undefined) return false;
      const deadline = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(8000)])
        : AbortSignal.timeout(8000);
      const state = await leaseState(deadline);
      const registration = registrationOf(state),
        hostname = remoteCertificateHostnameFrom(state);
      return refreshStaffCertificate(state, options.stateDir, deadline, recordRefusal, async () => {
        const current = await read();
        return (
          registrationOf(current) === registration &&
          remoteCertificateHostnameFrom(current) === hostname
        );
      });
    },
    async billing(signal?: AbortSignal): Promise<BillingDisplay | null> {
      const registration = registrationOf(await read());
      if (!registration) throw new AppError("cloud.not_configured", {});
      const startedAt = Date.now();
      if (
        !billingRead ||
        billingRead.registration !== registration ||
        startedAt >= billingRead.notBefore
      ) {
        let sentAt: number | undefined;
        // Bound only by the read's own limit: one caller leaving must not fail it for the others.
        const outcome = (async () => {
          const state = await leaseState();
          if (registrationOf(state) !== registration) throw new AppError("cloud.unavailable", {});
          sentAt = Date.now();
          return fetchBillingDisplay(state, { onRefusal: recordRefusal });
        })();
        // Shared until it settles, however long the lease renewal before it takes.
        const entry = { registration, notBefore: Infinity, outcome };
        billingRead = entry;
        // The minute counts from the read Cloud received, and a 429's wait from its arrival.
        const settle = (error?: BillingRefusal) => {
          entry.notBefore =
            sentAt === undefined
              ? startedAt + 60_000
              : Math.max(
                  sentAt + 60_000,
                  error?.retryAfterMs ? Date.now() + Math.min(error.retryAfterMs, 3_600_000) : 0,
                );
        };
        outcome.then(() => settle(), settle);
      }
      const { outcome } = billingRead;
      let display: BillingDisplay | null;
      if (signal) {
        let remove = () => {};
        try {
          display = await Promise.race([
            outcome,
            new Promise<never>((_resolve, reject) => {
              const abort = () => reject(new AppError("cloud.unavailable", {}));
              if (signal.aborted) abort();
              signal.addEventListener("abort", abort, { once: true });
              remove = () => signal.removeEventListener("abort", abort);
            }),
          ]);
        } finally {
          remove();
        }
      } else display = await outcome;
      const now = registrationOf(await read());
      if (now !== registration)
        throw new AppError(now ? "cloud.unavailable" : "cloud.not_configured", {});
      return display;
    },
    translation: {
      submit: async (operationId: string, body: string, signal?: AbortSignal) =>
        submitTranslation(await leaseState(signal), operationId, body, signal, recordRefusal),
      status: async (jobId: string, signal?: AbortSignal) =>
        translationStatus(await leaseState(signal), jobId, signal, recordRefusal),
      collect: async (jobId: string, cursor: number, signal?: AbortSignal) =>
        collectTranslation(await leaseState(signal), jobId, cursor, signal, recordRefusal),
      release: async (jobId: string, signal?: AbortSignal) =>
        releaseTranslation(await leaseState(signal), jobId, signal, recordRefusal),
      abandon: async (operationId: string, signal?: AbortSignal) =>
        abandonTranslation(await leaseState(signal), operationId, signal, recordRefusal),
    },
    async translationService(): Promise<"on" | "off" | "not_connected"> {
      const state = await read();
      if (!state?.view?.registration || state.lifecycle?.revoked) return "not_connected";
      return state.lifecycle?.view?.services.some(
        (s) => s.service === "content_translation" && s.state === "ready",
      )
        ? "on"
        : "off";
    },
  };
}
