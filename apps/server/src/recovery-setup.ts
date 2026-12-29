import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { Context, Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { AppError, isAppError } from "@waitron/shared";
import { VENUE_FILE } from "@waitron/store";
import { isSecure } from "./encrypted-connection.js";
import { readRestoreAdminVerifiers } from "./restore-request.js";
import { mayOpenSetup, type BoxFiles } from "./start-failure-box.js";
import { mountAdministratorChoice } from "./recovery-administrator.js";

export interface SetupChoice {
  app: Hono;
  canMove(): Promise<boolean>;
}

export async function setupPasswords(files: BoxFiles) {
  if (!(await mayOpenSetup(files))) return undefined;
  try {
    return await readRestoreAdminVerifiers(join(files.roots.venueDir, VENUE_FILE));
  } catch (error) {
    if (isAppError(error) && error.code === "restore.administrator_password_missing")
      return undefined;
    return [];
  }
}

const cookie = "__Host-waitron-recovery";
const read = [
  "/setup-api/status",
  "/setup-api/discovery",
  "/setup-api/first-setup/status",
  "/setup-api/first-setup/resolution",
];
export const movePath = "/setup-api/first-setup/resolution/recover";

export function mountSetupChoice(
  app: Hono,
  files: BoxFiles,
  setup: SetupChoice,
  render: Parameters<typeof mountAdministratorChoice>[2],
) {
  let owner: string | undefined;
  let moving = false;
  const holds = (c: Context) => !!owner && getCookie(c, cookie) === owner;
  mountAdministratorChoice(
    app,
    {
      path: "/recovery-api/setup",
      stateDir: files.roots.stateDir,
      throttleId: "cbb18594-6a29-4a73-a4fd-f9968577e439",
      eventPrefix: "recovery.setup",
      unexpectedFailure: "failed",
      onFinished: async () => {},
      choose: async (authorize) => {
        const hashes = await setupPasswords(files);
        if (!hashes || moving) throw new AppError("setup.not_ready", {});
        if (hashes.length) await authorize(hashes);
        if (!(await setup.canMove()))
          throw new AppError("setup.start_again_set_aside_unavailable", {});
        return "";
      },
      openSetup(c, stop) {
        if (moving) throw new AppError("setup.not_ready", {});
        if (stop) {
          if (holds(c)) owner = undefined;
          deleteCookie(c, cookie, { secure: true, path: "/" });
          return c.redirect("/", 303);
        }
        owner = randomUUID();
        setCookie(c, cookie, owner, {
          secure: true,
          httpOnly: true,
          sameSite: "Strict",
          path: "/",
        });
        return c.redirect("/?recover", 303);
      },
    },
    render,
  );
  app.use(async (c, next) => {
    const { path, method } = c.req;
    const move = method === "POST" && path === movePath;
    const entry = path === "/" && c.req.query("recover") !== undefined;
    if (
      !move &&
      !(
        method === "GET" &&
        (entry ||
          read.includes(path) ||
          path.startsWith("/assets/") ||
          path.startsWith("/setup-assets/"))
      )
    )
      return next();
    if (!isSecure(c) || !holds(c)) return next();
    if (!move) return setup.app.fetch(c.req.raw, c.env);
    if (moving) return c.body(null, 409);
    moving = true;
    try {
      return await setup.app.fetch(c.req.raw, c.env);
    } finally {
      moving = false;
    }
  });
}
