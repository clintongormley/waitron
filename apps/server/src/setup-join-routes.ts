import { type Logger, readJsonBody } from "@waitron/server-kit";
import { AppError, isUnset } from "@waitron/shared";
import type { Hono, Context } from "hono";
import { createHash, timingSafeEqual, randomBytes } from "node:crypto";
import { isSecure } from "./encrypted-connection.js";
import { sentFromThisOrigin } from "./own-page.js";
import { isLoopbackHost } from "./primary-url.js";
import { requestAddress } from "./request-from-box.js";
import type { SetupDeps } from "./setup-api-deps.js";
import { runJoin, directError } from "./setup-api-errors.js";
import { asString } from "./setup-request-fields.js";
import "./errors.js";

export function setupJoinConnectionAllowed(c: Context): boolean {
  return isSecure(c) || isLoopbackHost(requestAddress(c) ?? "");
}

export function mountSetupJoinRoutes(app: Hono, deps: SetupDeps, log: Logger) {
  // The handle keeps the code on the page that started the join. Only its hash is kept.
  let joinHolder: { handleHash: Buffer; primaryUrl: string } | null = null;
  const handleHash = (handle: string) => createHash("sha256").update(handle).digest();
  const holderOf = (c: Context) => {
    const handle = c.req.header("x-waitron-join-handle");
    return joinHolder !== null &&
      handle !== undefined &&
      timingSafeEqual(handleHash(handle), joinHolder.handleHash)
      ? joinHolder
      : null;
  };
  const refuseJoinElsewhere = (c: Context) => {
    if (!setupJoinConnectionAllowed(c)) {
      throw new AppError("setup.connection_insecure", {});
    }
    if (!sentFromThisOrigin(c)) throw new AppError("setup.owner_required", {});
  };
  app.get("/setup-api/join", (c) =>
    runJoin(c, log, async () => {
      refuseJoinElsewhere(c);
      const state = deps.joinAttempt?.current() ?? null;
      const holder = holderOf(c);
      if (holder !== null) return c.json(state ?? { state: "none" });
      const primaryUrl = joinHolder?.primaryUrl;
      if (!isUnset(c.req.header("x-waitron-join-handle")))
        return c.json({ state: "replaced", primaryUrl });
      return c.json(state === null ? { state: "none" } : { state: "elsewhere", primaryUrl });
    }),
  );

  app.post("/setup-api/join/start", async (c) => {
    const joinAttempt = deps.joinAttempt;
    if (joinAttempt === undefined) return directError(c, log, "setup.not_ready", 503);
    return runJoin(c, log, async () => {
      refuseJoinElsewhere(c);
      const operation = await deps.operations?.read();
      if (operation?.kind === "adopt" && operation.phase !== "started")
        throw new AppError("setup.adopt_incomplete", {});
      if (operation != null) throw new AppError("setup.already_provisioning", {});
      const body = await readJsonBody<{ primaryUrl?: unknown }>(c);
      const primaryUrl = asString(body.primaryUrl, "primaryUrl");
      const previous = joinHolder;
      const handle = randomBytes(32).toString("base64url");
      const holder = { handleHash: handleHash(handle), primaryUrl };
      joinHolder = holder;
      const shown = await joinAttempt.start(primaryUrl).catch((error: unknown) => {
        if (joinHolder === holder) joinHolder = previous;
        throw error;
      });
      return c.json({ ...shown, handle });
    });
  });

  app.post("/setup-api/join/cancel", async (c) => {
    const joinAttempt = deps.joinAttempt;
    if (joinAttempt === undefined) return directError(c, log, "setup.not_ready", 503);
    return runJoin(c, log, async () => {
      refuseJoinElsewhere(c);
      const ending = joinHolder;
      await joinAttempt.cancel();
      if (joinHolder === ending) joinHolder = null;
      return c.body(null, 204);
    });
  });

  app.post("/setup-api/join/confirm", async (c) => {
    const joinAttempt = deps.joinAttempt;
    if (joinAttempt === undefined) return directError(c, log, "setup.not_ready", 503);
    return runJoin(c, log, async () => {
      refuseJoinElsewhere(c);
      if (holderOf(c) === null) throw new AppError("mirror.join_handle_invalid", {});
      await joinAttempt.confirm();
      return c.body(null, 204);
    });
  });
  return { holderOf, refuseJoinElsewhere };
}
