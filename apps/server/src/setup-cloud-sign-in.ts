import { randomBytes } from "node:crypto";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import { codeOf, createErrorBoundary, readRawJsonBody } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { readSetupAddressLookup } from "./cloud-address-lookup.js";
import type { CloudConnection } from "./cloud-client.js";
import { mountCloudSignInCallback } from "./cloud-sign-in-callback.js";
import { cloudSignInId, readCloudSignInReturn, type PreparedSetupAdmin } from "./cloud-sign-in.js";
import { isPractice } from "./deployment-guard.js";
import { isSecure } from "./encrypted-connection.js";
import { resolveLoginLocale } from "./login-locale.js";
import { sentFromThisOrigin } from "./own-page.js";
import { isRemoteStaffRequest } from "./request-from-box.js";
import type { Logger } from "./logger.js";
import type { SetupBoxName } from "./setup-box-name.js";
import { writeTradingEnv, type TradingConfig } from "./trading-config.js";
import "./errors.js";

const COOKIE = "__Host-waitron-setup-cloud";
const ROOT = "/setup-api/cloud/sign-in";

export interface SetupCloudSignIn {
  origin: string;
  demo?: boolean;
  connection: Pick<
    CloudConnection,
    | "setupSignInAvailable"
    | "startSignIn"
    | "returnSignIn"
    | "readSetupAdmin"
    | "clearSetupAdmin"
    | "publishSetupSignIn"
    | "setupAddressLookup"
    | "setupStaffEmailStatus"
  >;
}

function onSetupOrigin(c: Context, { origin }: SetupCloudSignIn): boolean {
  return !isRemoteStaffRequest(c) && isSecure(c) && new URL(c.req.url).origin === origin;
}

function sessionFrom(c: Context): string | undefined {
  const cookie = getCookie(c, COOKIE);
  return cookie && /^[\w-]{42}[AEIMQUYcgkosw048]$/.test(cookie) ? cookie : undefined;
}

function issueSession(c: Context, token = randomBytes(32).toString("base64url")): string {
  setCookie(c, COOKIE, token, {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    maxAge: 43_800,
  });
  return token;
}

export async function setupCloudSignInStatus(
  c: Context,
  deps: SetupCloudSignIn,
  log: Logger,
  allowDemo: boolean,
  boxName?: SetupBoxName,
) {
  if (isRemoteStaffRequest(c)) return;
  try {
    if (!(await deps.connection.setupSignInAvailable())) return;
  } catch (error) {
    log("warn", "cloud.refresh_failed", { errorCode: codeOf(error) });
    return;
  }
  if (!onSetupOrigin(c, deps)) return { cloudSignInAddress: deps.origin };
  // A cross-site request never carries the Strict cookie, so answering one would replace it.
  const ownPage = c.req.header("Sec-Fetch-Site") === "same-origin";
  if (!sessionFrom(c) && ownPage) issueSession(c);
  return {
    cloudSignInAvailable: true,
    ...(boxName && ownPage && { boxName: await boxName.read() }),
    ...(deps.demo && allowDemo && { demoCloudSignInAvailable: true }),
  };
}

export function mountSetupCloudSignIn(
  app: Hono,
  deps: SetupCloudSignIn,
  authorize: () => Promise<void>,
  prepareAdmin: (input: unknown, saved?: PreparedSetupAdmin) => PreparedSetupAdmin,
  log: Logger,
  allowDemo = false,
  boxName?: SetupBoxName,
): void {
  const run = createErrorBoundary(
    {
      "setup.owner_required": 403,
      "setup.request_invalid": 400,
      "setup.mode_not_allowed": 409,
      "person.email_invalid": 400,
      "cloud.request_invalid": 400,
      "cloud.not_configured": 409,
      "cloud.binding_conflict": 409,
      "cloud.request_unavailable": 409,
      "cloud.busy": 409,
      "cloud.state_invalid": 409,
      "cloud.unavailable": 503,
      "setup.attempt_conflict": 409,
      "setup.attempt_uncertain": 409,
      "setup.already_provisioning": 409,
    },
    "cloud.failed",
  );
  app.use(
    `${ROOT}/*`,
    bodyLimit({
      maxSize: 16_384,
      onError: (c) => c.json({ error: { code: "cloud.request_invalid", params: {} } }, 400),
    }),
  );
  mountCloudSignInCallback(app, (c) => onSetupOrigin(c, deps), true);
  for (const action of ["start", "return", "address-lookup", "staff-email", "account"] as const) {
    app.post(`${ROOT}/${action}`, (c) =>
      run(c, log, async () => {
        c.header("Cache-Control", "no-store");
        if (
          !onSetupOrigin(c, deps) ||
          c.req.header("Origin") !== deps.origin ||
          !sentFromThisOrigin(c)
        )
          throw new AppError("setup.owner_required", {});
        if (
          c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
        )
          throw new AppError("cloud.request_invalid", {});
        await authorize();
        const input = await readRawJsonBody<Record<string, unknown>>(c);
        if (
          !input ||
          typeof input !== "object" ||
          Array.isArray(input) ||
          !cloudSignInId(input.tab)
        )
          throw new AppError("cloud.request_invalid", {});
        const session = sessionFrom(c);
        if (action === "staff-email" || action === "account") {
          if (!session) throw new AppError("setup.owner_required", {});
          if (Object.keys(input).some((key) => key !== "tab"))
            throw new AppError("cloud.request_invalid", {});
          const { status, accountEmail } = await deps.connection.setupStaffEmailStatus({
            kind: "setup",
            tab: input.tab,
            session,
          });
          return c.json(action === "account" ? { accountEmail } : { status });
        }
        if (action === "address-lookup") {
          if (!session) throw new AppError("setup.owner_required", {});
          return c.json(
            await deps.connection.setupAddressLookup(
              { kind: "setup", tab: input.tab, session },
              readSetupAddressLookup(input),
              authorize,
              c.req.raw.signal,
            ),
          );
        }
        if (action === "return") {
          if (!session) throw new AppError("setup.owner_required", {});
          await deps.connection.returnSignIn(
            { kind: "setup", tab: input.tab, session },
            readCloudSignInReturn(input),
            authorize,
          );
          return c.body(null, 204);
        }
        const demo = input.setupIntent === "demo" && input.prepare === undefined;
        const prepare = input.prepare === true && input.setupIntent === undefined;
        if (
          (!demo && !prepare) ||
          (input.otherAccount !== undefined && input.otherAccount !== true) ||
          Object.keys(input).some(
            (key) => !["tab", "prepare", "setupIntent", "admin", "otherAccount"].includes(key),
          )
        )
          throw new AppError("cloud.request_invalid", {});
        if (demo && !allowDemo)
          throw new AppError("setup.mode_not_allowed", { installationOrigin: "usb" });
        if (demo && !deps.demo) throw new AppError("cloud.not_configured", {});
        const token = issueSession(c, session);
        let email: string | undefined;
        const { authorizationUrl } = await deps.connection.startSignIn(
          { kind: "setup", tab: input.tab, session: token, ...(demo && { setupIntent: "demo" }) },
          authorize,
          (saved) => {
            if (input.admin === undefined && !saved)
              throw new AppError("cloud.request_unavailable", {});
            const admin = input.admin === undefined ? saved! : prepareAdmin(input.admin, saved);
            email = admin.email;
            return admin;
          },
          input.otherAccount === true,
        );
        if (authorizationUrl === undefined || !boxName || email === undefined)
          return c.json({ authorizationUrl });
        // Browsers do not send a server what follows the #.
        const link = new URL(authorizationUrl);
        const locale = resolveLoginLocale(c.req.header("Accept-Language"), "en-GB");
        // Cloud reads only `en` and `es` here.
        const lang = locale === "en-GB" ? "en" : "es";
        link.hash = new URLSearchParams({ box: await boxName.read(), email, lang }).toString();
        return c.json({ authorizationUrl: link.href });
      }),
    );
  }
}

export function setupCloudBinding(c: Context, deps: SetupCloudSignIn | undefined, demo = false) {
  if (
    !deps ||
    (demo && !deps.demo) ||
    !onSetupOrigin(c, deps) ||
    c.req.header("Origin") !== deps.origin ||
    !sentFromThisOrigin(c)
  )
    return;
  const tab = c.req.header("X-Waitron-Setup-Cloud-Tab");
  const session = sessionFrom(c);
  if (session && cloudSignInId(tab))
    return { kind: "setup" as const, tab, session, ...(demo && { setupIntent: "demo" as const }) };
}

export async function setupCloudSignedIn(c: Context, deps: SetupCloudSignIn | undefined) {
  const binding = setupCloudBinding(c, deps);
  if (!deps || !binding) return false;
  return deps.connection.setupStaffEmailStatus(binding).then(
    ({ status }) => status === "available",
    () => false,
  );
}

export async function recordSetupCloudPublication(
  c: Context,
  deps: SetupCloudSignIn | undefined,
  cfg: TradingConfig,
  log: Logger,
  askForEmail?: true,
): Promise<boolean | undefined> {
  if (!deps || cfg.environment !== "preproduction") return;
  const binding = setupCloudBinding(c, deps, cfg.onboardingIntent === "demo");
  if (!binding) return;
  try {
    return await deps.connection.publishSetupSignIn(
      binding,
      cfg.nodeId,
      ...(askForEmail ? ([askForEmail] as const) : []),
    );
  } catch (error) {
    log("warn", "cloud.refresh_failed", { errorCode: codeOf(error) });
  }
}

export async function saveSetupTrading(
  deps: SetupCloudSignIn | undefined,
  stateDir: string,
  cfg: TradingConfig,
  log: Logger,
): Promise<void> {
  const maySignIn = cfg.developmentMode || isPractice(cfg.onboardingIntent);
  // The venue may already be written, so a failed deletion must not stop the save.
  if (!maySignIn)
    await deps?.connection.clearSetupAdmin(true).catch((error: unknown) => {
      log("warn", "setup.cloud_admin_clear_failed", { errorCode: codeOf(error) });
    });
  await writeTradingEnv(stateDir, cfg);
}
