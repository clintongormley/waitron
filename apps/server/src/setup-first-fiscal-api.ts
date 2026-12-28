import { resolveLoginLocale } from "./login-locale.js";
import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";
import { DISK_HOST_STATUS } from "./disk-master-key.js";
import { validateSmtpTestFrom } from "./email-sender-name.js";
import {
  activateFirstFiscal,
  type FirstSetupOutput,
  checkedFirstFiscalCommit,
  firstFiscalPayload,
  firstFiscalProvisionRequest,
} from "./first-fiscal-activation.js";
import type { SetupDeps } from "./setup-api-deps.js";
import { labelContactUrl } from "./box-name.js";
import { recordSetupCloudPublication, setupCloudBinding } from "./setup-cloud-sign-in.js";
import type { PreparedSetupAdmin } from "./cloud-sign-in.js";
import { parseEmailSettings } from "./email-settings-api.js";
import { assertSetupMailLogin } from "./setup-email-api.js";
import { sendSmtpTestMessage } from "./smtp-test-message.js";
import type { Context, Hono } from "hono";
import { isSecure } from "./encrypted-connection.js";
import { AppError, isAppError, sqliteFailureOf } from "@waitron/shared";
import { initialSetupFor } from "@waitron/module";
import {
  VENUE_FIELDS,
  validateVenueFields,
  venueFiscalSelection,
  type VenueRequest,
} from "@waitron/provisioning";
import { codeOf, createErrorBoundary } from "@waitron/server-kit";
import { getVenueSetupCountryPack } from "@waitron/country-packs";
import { registeredAddressRefusal } from "./registered-address-check.js";
import type { createFirstSetupModuleHost } from "./module-operation-host.js";
import { firstSetupModuleContext } from "./first-fiscal-evidence.js";
import { requestFromBox } from "./request-from-box.js";
import { FULL_DISK_BYTES, fullDiskFailure } from "./boot-failure.js";
import { lowestFreeBytes } from "./start-space.js";
import { errnoOf } from "./errno.js";
import { SetupDatabaseReadFailed } from "./setup-database-read-failed.js";
import { publicFirstSetupState, type FirstSetupOwnerAttempt } from "./first-setup-owner.js";
import type { Logger } from "./logger.js";
import { sentFromThisOrigin } from "./own-page.js";
import { createFirstSetupResolutionActions } from "./first-setup-resolution.js";
import "./errors.js";

export type FirstFiscalHost = ReturnType<typeof createFirstSetupModuleHost>;
const boundary = createErrorBoundary(
  {
    ...DISK_HOST_STATUS,
    "setup.not_ready": 503,
    "setup.certificate_refused": 422,
    "setup.configuration_unreadable": 422,
    "setup.owner_required": 403,
    "setup.connection_insecure": 403,
    "password.throttled": 429,
    "setup.attempt_conflict": 409,
    "setup.node_key_lost": 409,
    "cloud.request_unavailable": 409,
    "setup.attempt_invalid": 409,
    "setup.attempt_uncertain": 409,
    "setup.start_again_incomplete": 409,
    "setup.start_again_refused": 409,
    // Activation saves the clock steps first (`activateFirstFiscal`); this box's own file failed.
    "setup.clock_step_unsaved": 500,
  },
  "setup.provision_failed",
);
function invalid(): never {
  throw new AppError("setup.request_invalid", { field: "body" });
}

function assertHttps(c: Context) {
  if (!isSecure(c)) throw new AppError("setup.connection_insecure", {});
}
function assertFirstFiscalRequest(c: Context): void {
  if (!sentFromThisOrigin(c)) throw new AppError("setup.owner_required", {});
  if (
    c.req.method === "POST" &&
    c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    invalid();
}
function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function exact(
  value: unknown,
  fields: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> {
  const body = object(value);
  if (
    Object.keys(body).some((key) => ![...fields, ...optional].includes(key)) ||
    fields.some((key) => !Object.hasOwn(body, key))
  )
    invalid();
  return body;
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.length || Buffer.byteLength(value) > 65536) invalid();
  return value;
}
export function firstFiscalOwner(c: Context): FirstSetupOwnerAttempt {
  const integer = (name: string) => {
    const raw = c.req.header(name);
    if (raw === undefined || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)))
      throw new AppError("setup.owner_required", {});
    return Number(raw);
  };
  return {
    capability: c.req.header("X-Waitron-Setup-Owner") ?? "",
    attemptId: c.req.header("X-Waitron-Setup-Attempt") ?? "",
    revision: integer("X-Waitron-Setup-Revision"),
    ownerGeneration: integer("X-Waitron-Setup-Generation"),
  };
}
function assertAttemptCounts(body: Record<string, unknown>, allowNull = false) {
  if (allowNull && body.revision === null && body.ownerGeneration === null) return;
  if (
    ![body.revision, body.ownerGeneration].every(
      (value) => typeof value === "number" && Number.isSafeInteger(value) && value > 0,
    )
  )
    invalid();
}
async function attemptReference(c: Context) {
  const body = exact(await readFirstFiscalBody(c), ["inspectionId", "revision", "ownerGeneration"]);
  assertAttemptCounts(body);
  return {
    inspectionId: text(body.inspectionId),
    revision: body.revision as number,
    ownerGeneration: body.ownerGeneration as number,
  };
}
export async function readFirstFiscalBody(c: Context, limit = 131072): Promise<unknown> {
  const reader = c.req.raw.body?.getReader();
  if (reader === undefined) invalid();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.byteLength;
      if (length > limit) {
        await reader.cancel();
        invalid();
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    invalid();
  }
}
function boundedPublic(value: unknown, depth = 0): void {
  if (depth > 30) invalid();
  if (typeof value === "string") {
    if (
      Buffer.byteLength(value) > 65536 ||
      /-----BEGIN (?:.*PRIVATE KEY|ENCRYPTED)|SECRET \/ SECRETO/.test(value)
    )
      invalid();
    return;
  }
  if (value === null || typeof value === "number" || typeof value === "boolean") return;
  if (Array.isArray(value)) {
    for (const item of value) boundedPublic(item, depth + 1);
    return;
  }
  const record = object(value);
  for (const [key, item] of Object.entries(record)) {
    if (
      /password|private|pkcs8|secret|credential|recoveryKey|recoveryPack|encrypted|path|validated|capability|passphrase/i.test(
        key,
      )
    )
      invalid();
    boundedPublic(item, depth + 1);
  }
}
export function mountSetupFirstFiscalApi(
  app: Hono,
  host: FirstFiscalHost,
  log: Logger,
  parseVenue: (
    value: unknown,
    language: string | undefined,
    heldAdmin?: PreparedSetupAdmin,
  ) => VenueRequest,
  environment: "production" | "preproduction",
  deps: SetupDeps,
) {
  const root = "/setup-api/first-setup";
  app.use(`${root}/*`, (c, next) => {
    c.header("Cache-Control", "no-store");
    return boundary(c, log, async () => {
      assertFirstFiscalRequest(c);
      await next();
      return c.res;
    });
  });
  for (const path of ["/setup-api/provision", "/setup-api/fiscal-test", "/setup-api/email-test"])
    app.post(path, (c, next) => {
      if (c.req.header("X-Waitron-Setup-Owner") === undefined) return next();
      return boundary(c, log, async () => {
        assertFirstFiscalRequest(c);
        const body = object(await readFirstFiscalBody(c)),
          owner = firstFiscalOwner(c);
        return host.coordinator.run(async (hold) => {
          if (path.endsWith("email-test")) {
            const state = await host.owner.authorize(owner);
            host.assertSelection(state);
            if (Object.keys(body).length !== 1 || !("email" in body)) invalid();
            const settings = parseEmailSettings(object(body.email));
            validateSmtpTestFrom(settings.from);
            assertSetupMailLogin(settings);
            const send = deps.sendEmailTest ?? sendSmtpTestMessage;
            return c.json(
              await send(settings, state.frozen.request.admin.email, {
                requireLogin: true,
                locale: resolveLoginLocale(c.req.header("Accept-Language"), "en-GB"),
              }),
            );
          }
          if (path.endsWith("fiscal-test")) {
            const state = await host.owner.authorize(owner);
            host.assertSelection(state);
            const payload = await firstFiscalPayload(host, state, body);
            if (deps.runFiscalTest === undefined) throw new AppError("setup.not_ready", {});
            return c.json(
              await deps.runFiscalTest({
                captureReply: true,
                request: firstFiscalProvisionRequest(state),
                contribution: payload.contribution,
                secret: payload.aeatCert,
              }),
            );
          }
          assertHttps(c);
          c.header("Cache-Control", "no-store");
          const persistTrading = deps.persistTrading;
          const cloudSignIn = deps.cloudSignIn;
          const cloudPublication =
            cloudSignIn &&
            persistTrading &&
            !(await host.owner.authorize(owner)).frozen.configurationImport
              ? {
                  ...deps,
                  persistTrading: async (cfg: Parameters<typeof persistTrading>[0]) => {
                    await persistTrading(cfg);
                    await recordSetupCloudPublication(c, cloudSignIn, cfg, log);
                  },
                }
              : deps;
          const output: FirstSetupOutput = {
            log,
            language: c.req.header("X-Waitron-Recovery-Pack-Locale"),
          };
          const { nodeId } = await activateFirstFiscal(
            host,
            cloudPublication,
            owner,
            body,
            hold,
            output,
          );
          const restart = deps.requestRestart;
          if (restart) {
            const outgoing = outgoingOf(c);
            setTimeout(() => restartAfterResponse(outgoing, restart, log), 0);
          }
          return c.json({
            ...output.pack,
            provisioned: true,
            restarting: true,
            ...labelContactUrl(deps.advertisedOrigin, nodeId),
          });
        });
      });
    });
  for (const action of ["document", "document-kept"] as const)
    app.post(`${root}/${action}`, (c) =>
      boundary(c, log, () =>
        host.coordinator.run(async (hold) => {
          const owner = firstFiscalOwner(c);
          const state = await host.owner.authorize(owner);
          host.assertSelection(state);
          const body = object(
            await readFirstFiscalBody(c, action === "document" ? 8 * 1024 * 1024 : 131072),
          );
          const fields = ["module", "stageId", "inputDigest", "historyDigest", "documentDigest"];
          if (action === "document") {
            exact(body, [...fields, "statement"]);
            await host.delivery.registerFirstFiscalDelivery(
              owner,
              body as unknown as import("./first-fiscal-delivery.js").FirstFiscalDeliveryInput,
              hold,
            );
          } else {
            exact(body, [...fields, "kept", "reconfirmation"]);
            const { reconfirmation, ...input } = body;
            await host.delivery.confirmFirstFiscalDocumentKept(
              owner,
              input as unknown as import("./first-fiscal-delivery.js").FirstFiscalKeptInput,
              text(reconfirmation),
              hold,
            );
          }
          return c.json({ accepted: true });
        }),
      ),
    );
  app.post(`${root}/offerings`, (c) =>
    boundary(c, log, async () => {
      const body = exact(await readFirstFiscalBody(c), ["fiscalTerritory"]);
      return c.json({ modules: host.offerings(text(body.fiscalTerritory)) });
    }),
  );
  app.post(`${root}/claim`, (c) =>
    boundary(c, log, async () => {
      const body = exact(
        await readFirstFiscalBody(c),
        ["venue"],
        ["configurationImport", "newTaxpayer"],
      );
      if (
        (body.configurationImport !== undefined && typeof body.configurationImport !== "boolean") ||
        (body.newTaxpayer !== undefined && typeof body.newTaxpayer !== "boolean") ||
        (body.newTaxpayer === true && body.configurationImport !== true)
      )
        invalid();
      const raw = exact(
        body.venue,
        [
          "country",
          "taxId",
          "legalName",
          "taxpayerDomicile",
          ...VENUE_FIELDS,
          "seriesCode",
          "fullSeriesCode",
          "correctiveSeriesCode",
          "admin",
        ],
        ["staffLanguage", "fullCorrectiveSeriesCode"],
      );
      const admin = exact(
        raw.admin,
        ["displayName", "email", "password", "pin"],
        ["firstNames", "lastNames"],
      );
      for (const [key, value] of [...Object.entries(raw), ...Object.entries(admin)]) {
        if (
          typeof value === "string" &&
          !["password", "pin"].includes(key) &&
          Buffer.byteLength(value) > 256
        )
          invalid();
      }
      const edit =
        c.req.header("X-Waitron-Setup-Owner") === undefined ? undefined : firstFiscalOwner(c);
      if (edit && (await host.store.read()) === null)
        throw new AppError("setup.attempt_conflict", {});
      const current = edit && (await host.owner.authorize(edit));
      if (current && current.status !== "claimed") throw new AppError("setup.attempt_conflict", {});
      const cloudSignIn =
        deps.devMode === true && deps.environment === "preproduction"
          ? deps.cloudSignIn
          : undefined;
      const usesHeldAdmin =
        !edit &&
        cloudSignIn !== undefined &&
        body.configurationImport !== true &&
        c.req.header("X-Waitron-Setup-Cloud-Tab") !== undefined &&
        (admin.password === "" || admin.pin === "");
      const password =
        (current || usesHeldAdmin) && admin.password === "" ? "" : text(admin.password);
      const pin = (current || usesHeldAdmin) && admin.pin === "" ? "" : text(admin.pin);
      if (Buffer.byteLength(password) > 1024 || Buffer.byteLength(pin) > 1024) invalid();
      const binding = usesHeldAdmin ? setupCloudBinding(c, cloudSignIn) : undefined;
      if (usesHeldAdmin && !binding) throw new AppError("cloud.request_unavailable", {});
      const heldAdmin = current
        ? current.frozen.request.admin
        : binding
          ? await cloudSignIn!.connection.readSetupAdmin(binding, false)
          : undefined;
      const venue = parseVenue(raw, c.req.header("Accept-Language"), heldAdmin);
      if (
        !venue.taxpayerDomicile?.trim() ||
        registeredAddressRefusal(
          venue.taxpayerDomicile,
          getVenueSetupCountryPack(venue.country)!,
        ) !== undefined
      )
        throw new AppError("setup.request_invalid", { field: "taxpayerDomicile" });
      validateVenueFields(
        venueFiscalSelection(host.modules, venue.fiscalTerritory).contribution,
        venue,
      );
      const { pinHash: _, passwordHash: __, ...normalized } = venue.admin;
      void _;
      void __;
      const intent = {
        configurationImport: body.configurationImport === true,
        newTaxpayer: body.newTaxpayer === true,
      };
      const result = heldAdmin
        ? await host.owner.claimPreparedFirstSetup({ environment, request: venue, ...intent }, edit)
        : await host.owner.claimFirstSetup({
            environment,
            request: { ...venue, admin: { ...normalized, password, pin } },
            ...intent,
          });
      if (edit) {
        host.evidence.invalidate(edit.attemptId);
        return c.json(result);
      }
      await cloudSignIn?.connection.clearSetupAdmin().catch((error: unknown) => {
        log("warn", "setup.cloud_admin_clear_failed", { errorCode: codeOf(error) });
      });
      return c.json(result);
    }),
  );
  mountFirstSetupResolutionApi(app, host, log, {
    stop: createFirstSetupResolutionActions({ ...host.roots, host, log }).stopForStartAgain,
    freeSpace: () => lowestFreeBytes([host.roots.stateDir, host.roots.venueDir]),
    ...(deps.requestRestart === undefined ? {} : { requestRestart: deps.requestRestart }),
  });
  app.get(`${root}/status`, (c) =>
    boundary(c, log, async () => {
      if (c.req.header("X-Waitron-Setup-Owner") === undefined) {
        try {
          return c.json({ claimed: (await host.store.readResumable()) !== null });
        } catch {
          return c.json({ claimed: true, conflict: true });
        }
      }
      const state = await host.owner.status(firstFiscalOwner(c));
      return c.json({
        claimed: true,
        busy: host.coordinator.busy(),
        state: publicFirstSetupState(state),
      });
    }),
  );
  app.post(`${root}/reconfirm`, (c) =>
    boundary(c, log, async () => {
      const body = exact(await readFirstFiscalBody(c), ["password", "purpose"]);
      if (body.purpose !== "block-use" && body.purpose !== "activation") invalid();
      return c.json({
        reconfirmation: await host.owner.reconfirm(
          firstFiscalOwner(c),
          text(body.password),
          body.purpose,
        ),
      });
    }),
  );
  app.post(`${root}/preparation`, (c) =>
    boundary(c, log, async () => {
      const body = exact(await readFirstFiscalBody(c), ["module", "proposal"]);
      boundedPublic(body.proposal);
      const onBox = (deps.requestFromBox ?? requestFromBox)(c);
      return host.coordinator.run(async (hold) => {
        const owner = firstFiscalOwner(c);
        const state = await host.owner.authorize(owner);
        const preparation = await host.preparation.prepare(
          owner,
          text(body.module),
          body.proposal,
          { onBox },
          hold,
        );
        return c.json({ state: publicFirstSetupState(state), preparation });
      });
    }),
  );
  for (const action of ["candidates", "input", "enrol", "current-master", "abandon"] as const)
    app.post(`${root}/${action}`, (c) =>
      boundary(c, log, async () => {
        const body = object(await readFirstFiscalBody(c));
        const owner = firstFiscalOwner(c);
        return host.coordinator.run(async (hold) => {
          let state = await host.owner.authorize(owner);
          if (action !== "abandon") host.assertSelection(state);
          const selected = (name: unknown) => {
            const module = text(name);
            const entry = state.frozen.modules.find((m) => m.module === module);
            const installed = host.modules.find((m) => m.name === module);
            const seat = initialSetupFor(host.modules, module);
            if (!entry || entry.version !== installed?.version || seat === undefined) invalid();
            return { module, seat, context: firstSetupModuleContext(state, module) };
          };
          if (action === "candidates") {
            exact(body, ["module", "proposal"], ["reconfirmation"]);
            boundedPublic(body.proposal);
            const result = await host.preparation.select(
              owner,
              text(body.module),
              body.proposal,
              body.reconfirmation,
              hold,
              Object.hasOwn(body, "reconfirmation") ? "grant" : "browser-owner",
            );
            state = result.state;
            if (result.preparation !== undefined)
              return c.json({
                state: publicFirstSetupState(state),
                preparation: result.preparation,
              });
          } else if (action === "input") {
            exact(body, ["module", "input"]);
            boundedPublic(body.input);
            if (Buffer.byteLength(JSON.stringify(body.input)) > 65536) invalid();
            state = await host.preparation.import(owner, text(body.module), body.input, hold);
          } else if (action === "enrol") {
            exact(body, ["module", "publicKey", "comparison"]);
            boundedPublic(body.publicKey);
            boundedPublic(body.comparison);
            const { module } = selected(body.module);
            if (Buffer.byteLength(JSON.stringify(body.publicKey)) > 65536) invalid();
            await host.evidence.enrol(owner, module, body.publicKey, body.comparison, hold);
          } else if (action === "current-master") {
            exact(body, ["module", "statement", "reconfirmation"]);
            boundedPublic(body.statement);
            const { module } = selected(body.module);
            if (Buffer.byteLength(JSON.stringify(body.statement)) > 65536) invalid();
            const prior = object(body.statement).priorActivation;
            const replay = ["activation-started", "committed", "publication"].includes(
              state.status,
            );
            if (prior !== (replay ? "committed" : "none"))
              throw new AppError("sif.allocation_invalid", {
                reason: "outside_confirmation_missing",
              });
            if (replay) {
              try {
                if ((await checkedFirstFiscalCommit(host, deps, state)) === null)
                  throw new AppError("setup.attempt_uncertain", {});
              } catch {
                state = await host.store.update(
                  owner.attemptId,
                  state.revision,
                  { kind: "uncertain" },
                  hold,
                );
                host.owner.invalidate(owner.attemptId);
                host.evidence.invalidate(owner.attemptId);
                throw new AppError("setup.attempt_uncertain", {});
              }
            }
            await host.evidence.confirm(
              owner,
              module,
              body.statement,
              text(body.reconfirmation),
              hold,
            );
          } else {
            exact(body, []);
            state = await host.store.update(
              owner.attemptId,
              state.revision,
              { kind: "abandoned" },
              hold,
            );
          }
          host.owner.invalidate(owner.attemptId);
          if (action !== "current-master") host.evidence.invalidate(owner.attemptId);
          return c.json({ state: publicFirstSetupState(state) });
        });
      }),
    );
  app.get(`${root}/request`, (c) =>
    boundary(c, log, () =>
      host.coordinator.run(async () => {
        const state = await host.owner.authorize(firstFiscalOwner(c));
        host.assertSelection(state);
        const modules = state.frozen.modules.filter(
          (m) => initialSetupFor(host.modules, m.module) !== undefined,
        );
        if (!state.consumptionIntent || modules.some((m) => m.request === null))
          throw new AppError("setup.attempt_conflict", {});
        return c.json({
          attemptId: state.frozen.attemptId,
          modules: modules.map((m) => ({ module: m.module, request: m.request })),
        });
      }),
    ),
  );
}

const RESOLUTION = "/setup-api/first-setup/resolution";
export const START_AGAIN_ROUTES = {
  inspect: { method: "GET", path: RESOLUTION },
  stop: { method: "POST", path: `${RESOLUTION}/stop` },
} as const;

export function mountFirstSetupResolutionApi(
  app: Hono,
  host: FirstFiscalHost,
  log: Logger,
  options: {
    settings?: (
      request: Parameters<ReturnType<typeof createFirstSetupResolutionActions>["settings"]>[0],
      code: string,
    ) => Promise<void>;
    recover?: ReturnType<typeof createFirstSetupResolutionActions>["recover"];
    stop?: ReturnType<
      typeof import("./first-setup-resolution.js").createFirstSetupResolutionActions
    >["stopForStartAgain"];
    requestRestart?: () => void;
    /** The lower free space of the setup's folders; given, the Start-again flow can say the disk is full. */
    freeSpace?: () => Promise<number | null>;
    /** True where the box's next start deletes old logs; undefined otherwise. */
    restartDeletesLogs?: () => Promise<true | undefined>;
  } = {},
) {
  const root = "/setup-api/first-setup";
  const freeSpace = async () => (await options.freeSpace?.().catch(() => null)) ?? null;
  const diskFull = async () => {
    const deletes = await options.restartDeletesLogs?.().catch(() => undefined);
    return new AppError("storage.disk_full", deletes === true ? { restartDeletesLogs: true } : {});
  };
  // A refused record write reaches here as setup.attempt_invalid with no cause, so on a nearly full
  // disk it is taken for a full disk, as recovery-start-again.ts does for its own form.
  const diskFullOr = async <T>(body: () => Promise<T>): Promise<T> => {
    try {
      return await body();
    } catch (error) {
      if (isAppError(error) && error.code === "storage.disk_full") throw await diskFull();
      // A setup database that could not be copied or read is judged by what failed.
      const failure = error instanceof SetupDatabaseReadFailed ? error.failure : error;
      const refusedWrite = isAppError(error) && error.code === "setup.attempt_invalid";
      const candidate =
        refusedWrite ||
        (failure !== undefined && !isAppError(failure) && fullDiskFailure(failure, 0));
      if (options.freeSpace !== undefined && candidate) {
        const free = await freeSpace();
        const full = refusedWrite
          ? free !== null && free < FULL_DISK_BYTES
          : fullDiskFailure(failure, free);
        if (full) {
          // The boundary logs only the code it answers; this keeps what the refusal really was.
          log("warn", "storage.disk_full_reported", {
            errorCode: isAppError(error) ? error.code : null,
            errno: errnoOf(failure) ?? null,
            errcode: sqliteFailureOf(failure)?.errcode ?? null,
          });
          throw await diskFull();
        }
      }
      throw error;
    }
  };
  for (const path of [`${root}/resolution`, `${root}/resolution/*`])
    app.use(path, (c, next) => {
      c.header("Cache-Control", "no-store");
      return next();
    });
  app.get(START_AGAIN_ROUTES.inspect.path, (c) =>
    boundary(c, log, async () => {
      assertFirstFiscalRequest(c);
      const inspection = await host.resolution
        .inspectFirstSetupResolution()
        .catch(async (error) => {
          if (isAppError(error) && error.code === "storage.disk_full") throw await diskFull();
          if (
            options.freeSpace !== undefined &&
            !isAppError(error) &&
            fullDiskFailure(error, await freeSpace())
          )
            throw await diskFull();
          throw error;
        });
      // On a full disk the database cannot be judged, which would hide Start again without a word.
      if (inspection.database === "unknown" || inspection.database === "partial") {
        const free = await freeSpace();
        if (free !== null && free < FULL_DISK_BYTES) throw await diskFull();
      }
      return c.json(inspection);
    }),
  );
  const { recover, requestRestart, settings } = options;
  if (settings && requestRestart)
    app.post(RESOLUTION + "/settings", (c) =>
      boundary(c, log, async () => {
        assertFirstFiscalRequest(c);
        assertHttps(c);
        const body = exact(await readFirstFiscalBody(c), [
          "inspectionId",
          "revision",
          "ownerGeneration",
          "masterKey",
          "confirmed",
        ]);
        assertAttemptCounts(body, true);
        if (body.confirmed !== true) invalid();
        await diskFullOr(() =>
          settings(
            {
              inspectionId: text(body.inspectionId),
              revision: body.revision as number | null,
              ownerGeneration: body.ownerGeneration as number | null,
            },
            text(body.masterKey),
          ),
        );
        setTimeout(() => requestRestart(), 0);
        return c.json({ restarting: true });
      }),
    );
  if (recover && requestRestart)
    app.post(RESOLUTION + "/recover", (c) =>
      boundary(c, log, async () => {
        assertFirstFiscalRequest(c);
        assertHttps(c);
        const body = exact(await readFirstFiscalBody(c), [
          "inspectionId",
          "revision",
          "ownerGeneration",
          "mayHaveSales",
          "confirmed",
        ]);
        assertAttemptCounts(body, true);
        const { mayHaveSales, confirmed } = body;
        if (typeof mayHaveSales !== "boolean" || typeof confirmed !== "boolean") invalid();
        const reference = {
          inspectionId: text(body.inspectionId),
          revision: body.revision as number | null,
          ownerGeneration: body.ownerGeneration as number | null,
        };
        await diskFullOr(() => recover(reference, mayHaveSales, confirmed));
        setTimeout(() => requestRestart(), 0);
        return c.json({ restarting: true });
      }),
    );
  // A stop that restarted nothing would leave the setup stopped on the running server.
  if (options.stop !== undefined && options.requestRestart !== undefined) {
    const { stop, requestRestart } = options;
    app.post(START_AGAIN_ROUTES.stop.path, (c) =>
      boundary(c, log, async () => {
        assertFirstFiscalRequest(c);
        assertHttps(c);
        const reference = await attemptReference(c);
        await diskFullOr(() => stop(reference));
        setTimeout(() => requestRestart(), 0);
        return c.json({ restarting: true });
      }),
    );
  }
}
