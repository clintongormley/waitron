import { codeOf } from "@waitron/server-kit";
import { damageOf } from "./first-setup-database-holdings.js";
import { lockVenueDatabase, type NodeDatabase } from "@waitron/db";
import { AppError, hasCode, isAppError, readVariable } from "@waitron/shared";
import { archiveTo, NODE_FILE } from "@waitron/store";
import { createBackupDownload } from "./backup-download.js";
import { BackupSupervisor } from "./backup-supervisor.js";
import { loadBoxEnv } from "./box-env.js";
import type { Logger } from "./logger.js";
import { ALL_MODULES } from "./modules.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { resolveVenueClock } from "./report-api.js";
import { readStartFailureBox, type BoxFiles } from "./start-failure-box.js";

import { BOX_LANGUAGE, boxMessageLocale } from "./guide-pages.js";
import { streamFile } from "./admin-shutdown-download.js";
import { beginStartAgainGuess } from "@waitron/provisioning";
import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { isSecure } from "./encrypted-connection.js";
import { requestFromBox } from "./request-from-box.js";
import { sentFromThisOrigin } from "./own-page.js";
import { mountAdministratorChoice, type AdministratorView } from "./recovery-administrator.js";
import { checkTypedMasterKey } from "./master-key-record.js";

const throttleId = "2a317295-78b8-4c73-b226-1a034a173a78";

export async function makeRecoveryBackup(
  files: BoxFiles,
  signal: AbortSignal,
  log: Logger,
  masterKey: string,
  authorized: () => Promise<void>,
) {
  const { roots, baseEnv } = files;
  const { stateDir, venueDir } = roots;
  const hold = await lockVenueDatabase(venueDir);
  try {
    const box = await readStartFailureBox(files);
    const readBoxEnv = () => loadBoxEnv(baseEnv, stateDir);
    const nodeId = readVariable(await readBoxEnv(), "WAITRON_NODE_ID");
    if (box.is !== "main" || !nodeId) throw new AppError("setup.not_ready", {});
    return await readRecoveryDatabase(roots, async (db) => {
      const finish = await beginStartAgainGuess(stateDir, throttleId, new Date());
      try {
        await checkTypedMasterKey(db, masterKey);
      } catch (error) {
        if (isAppError(error) && hasCode(error, "promotion.break_glass_invalid"))
          throw new AppError("setup.owner_required", {});
        throw error;
      }
      await finish("success");
      await authorized();
      return readRecoveryDatabase(
        roots,
        async (local) => {
          // The recovery readers own both lifetimes. Opening for trading can change the files.
          const node = Object.assign(local as NodeDatabase, {
            archiveTo: (file: string) => archiveTo(local, file),
          });
          const supervisor = new BackupSupervisor({
            ...roots,
            nodeId,
            log,
            modules: ALL_MODULES,
            environment: box.practice ? "preproduction" : "production",
            readSingletonRole: () => "primary",
            buildConfig: async () => undefined,
            jitterSeed: nodeId,
            readClock: () => resolveVenueClock(db, nodeId),
            openVenue: async () => ({ venue: db, node, close: async () => {} }),
          });
          try {
            let damage: unknown;
            const download = await createBackupDownload({
              supervisor,
              db,
              nodeId,
              stateDir,
              readBoxEnv,
              log,
              now: () => new Date(),
              onFailure: (error) => {
                if (damageOf(error)) damage = error;
              },
              changed: () => {},
              wake: () => {},
            });
            download.start("recovery");
            await download.job().pass({ now: new Date(), signal });
            if (damage) throw damage;
            return { view: download.view, open: download.open, remove: download.remove };
          } finally {
            await supervisor.stop();
          }
        },
        NODE_FILE,
      );
    });
  } finally {
    hold.release();
  }
}

const route = "/recovery-api/backup";
const cookie = "__Host-waitron-backup";
type Copy = Awaited<ReturnType<typeof makeRecoveryBackup>>;
export function mountRecoveryBackup(
  app: Hono,
  files: BoxFiles,
  offered: () => boolean | Promise<boolean>,
  render: (view: AdministratorView & { unreadable?: boolean }) => Promise<string>,
  log: Logger,
  saved: () => void,
) {
  const language = (c: Context) =>
    c.req.query(BOX_LANGUAGE) ? BOX_LANGUAGE + "=" + boxMessageLocale(c) : "";
  const firstPage = (c: Context) => c.redirect(language(c) ? "/?" + language(c) : "/", 303);
  let current:
    | {
        token: string;
        controller: AbortController;
        work: Promise<Copy>;
        copy?: Copy;
        failed?: "damaged" | "failed";
        sending?: boolean;
        sent?: { name: string; bytes: number };
      }
    | undefined;
  app.use(route + "/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (!isSecure(c) || requestFromBox(c) || !sentFromThisOrigin(c)) return c.body(null, 403);
    if (c.req.path !== route && (!current || getCookie(c, cookie) !== current.token))
      return c.req.path === route + "/cancel" ? firstPage(c) : c.body(null, 403);
    return next();
  });
  mountAdministratorChoice(
    app,
    {
      path: route,
      eventPrefix: "recovery.backup",
      unexpectedFailure: "failed",
      saveBackup: async (masterKey, c) => {
        if (!(await offered()) || current?.sending) throw new AppError("setup.not_ready", {});
        const controller = new AbortController();
        const token = randomUUID();
        try {
          await new Promise<void>((resolve, reject) => {
            const work = makeRecoveryBackup(files, controller.signal, log, masterKey, async () => {
              // Another request may have started a copy while both waited for the same one.
              while (current && !current.sent) {
                if (current.sending) throw new AppError("setup.not_ready", {});
                const previous = current;
                previous.controller.abort();
                await previous.work.catch(() => undefined);
                if (previous === current) break;
              }
              if (current?.sending) throw new AppError("setup.not_ready", {});
              current = { token, controller, work };
              resolve();
            });
            void work.then(
              (copy) => {
                if (current?.token === token) current.copy = copy;
              },
              (error) => {
                reject(error);
                const damage = damageOf(error);
                if (current?.token === token) current.failed = damage ? "damaged" : "failed";
                if (damage || current?.token === token)
                  log("error", "recovery.backup_failed", { reason: damage ?? codeOf(error) });
              },
            );
          });
        } catch (error) {
          if (!damageOf(error)) throw error;
          return c.html(
            await render({ locale: boxMessageLocale(c), secure: true, unreadable: true }),
            409,
          );
        }
        setCookie(c, cookie, token, {
          httpOnly: true,
          secure: true,
          sameSite: "Strict",
          path: "/",
        });
        return c.redirect("/?preparing" + (language(c) ? "&" + language(c) : ""), 303);
      },
    },
    render,
    log,
  );
  app.get(route + "/progress", (c) => {
    const job = current!;
    if (job.sent) return c.json({ status: "saved" });
    if (job.sending) return c.json({ status: "making" });
    const view = job.copy?.view();
    if (view?.status === "refused") return c.json({ status: "refused", cause: view.cause });
    return c.json({ status: job.failed ? "failed" : (view?.status ?? "making") });
  });

  app.post(route + "/cancel", async (c) => {
    const job = current!;
    if (job.sending || job.sent) return firstPage(c);
    current = undefined;
    job.controller.abort();
    const copy = await job.work.catch(() => undefined);
    const view = copy?.view();
    if (view?.status === "ready") await copy!.remove(view.id);
    return firstPage(c);
  });
  app.get(route + "/file", async (c) => {
    const job = current!;
    const copy = job.copy;
    const view = copy?.view();
    if (c.req.raw.method !== "GET" || job.sending || job.sent || view?.status !== "ready")
      return c.body(null, 409);
    delete job.failed;
    job.sending = true;
    let response: Response | undefined;
    try {
      const file = await copy!.open(view.id);
      if (!file) return c.body(null, 409);
      const { handle, name, bytes } = file;
      try {
        response = streamFile(c, {
          name,
          bytes,
          read: () => handle.createReadStream(),
          finish: (complete) => {
            if (!complete) {
              job.failed = "failed";
              job.sending = false;
              return;
            }
            job.sent = { name, bytes };
            saved();
            void copy!.remove(view.id, "sent").finally(() => {
              job.sending = false;
            });
            log("info", "recovery.backup_saved", { bytes });
          },
        });
        return response ?? new Response(null, { status: 499 });
      } finally {
        if (!response) await handle.close();
      }
    } finally {
      if (!response) {
        job.failed = "failed";
        job.sending = false;
      }
    }
  });
  const result = (c: Context) => {
    if (!current || getCookie(c, cookie) !== current.token) return "failed";
    if (current.sent) return current.sent;
    if (current.sending) return "preparing";
    const view = current.copy?.view();
    if (view?.status === "refused") {
      const { cause } = view;
      if (
        cause === "no_key" ||
        cause === "older_key" ||
        cause === "no_room" ||
        cause === "over_limit"
      )
        return { cause } as const;
      return "failed";
    }
    if (current.failed === "damaged") return { cause: "damaged" } as const;
    if (current.failed || view?.status === "idle") return "failed";
    return "preparing";
  };
  return {
    result,
    busy: () => current && (current.sending || (!current.copy && !current.failed)),
  };
}
