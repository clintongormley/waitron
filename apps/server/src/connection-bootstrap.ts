import type { Context, Hono } from "hono";
import type { HttpBindings } from "@hono/node-server";
import { X509Certificate } from "node:crypto";
import {
  inspectBoxTls,
  repairBoxTls,
  readBoxPublicCa,
  type BoxTlsRepairDeps,
} from "./box-tls-repair.js";
import { CA_CONTENT_TYPE, CA_FILENAME, ownAddressFor, renderTrustPage } from "./trust-page.js";
import { trustDeviceForRequest } from "./detect-device.js";
import { connectionLocale } from "./connection-bootstrap-page.js";
import type { Logger } from "./logger.js";
import type { VenueNameState } from "./mdns.js";
import { FULL_DISK_BYTES } from "./boot-failure.js";
import { errnoOf } from "./errno.js";

export interface ConnectionBootstrapDeps extends BoxTlsRepairDeps {
  origins: string[];
  reachUrls: string[];
  onRepaired: () => Promise<void>;
  log: Logger;
  /** A function decides, per request, whether the page offers the repair and a write is answered;
   * the certificate downloads follow only whether a repair is offered at all. */
  repairAllowed?: boolean | ((c: Context) => boolean);
  continuationRequired?: boolean;
  freeSpace?: () => Promise<number | null>;
  notSetUp?: boolean;
  /** Read on each page view; absent where no venue-name watch runs. */
  venueNameState?: () => VenueNameState;
}

async function emptyBody(request: Request): Promise<boolean> {
  if (request.body === null) return true;
  const reader = request.body.getReader();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), 2000);
  });
  try {
    return await Promise.race([
      deadline,
      (async () => {
        for (let i = 0; i < 16; i++) {
          const part = await reader.read();
          if (part.done) return true;
          if (part.value.byteLength > 0) return false;
        }
        return false;
      })(),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => {});
  }
}

export function mountConnectionBootstrap(
  app: Hono,
  deps: ConnectionBootstrapDeps,
  bootstrapOnly = true,
): void {
  const offered = deps.repairAllowed !== false;
  const offeredTo = (c: Context) =>
    typeof deps.repairAllowed === "function" ? deps.repairAllowed(c) : offered;
  let transitioning = false;
  let transitionFailed = false;
  const publicPaths = bootstrapOnly
    ? ["*"]
    : ["/setup/connection", "/setup-api/connection/repair", "/setup-api/connection/continue"];
  for (const path of publicPaths)
    app.use(path, async (c, next) => {
      c.header("Cache-Control", "no-store");
      c.header("Referrer-Policy", "no-referrer");
      await next();
    });
  app.on(
    "GET",
    bootstrapOnly ? ["/", "/setup/connection", "/setup/trust"] : ["/setup/connection"],
    async (c) => {
      const status = await inspectBoxTls(deps);
      const caCertificate =
        offered && status.caAvailable
          ? await readBoxPublicCa(deps.stateDir, deps.now()).catch(() => null)
          : null;
      const free = await deps.freeSpace?.().catch((error: unknown) => {
        deps.log("warn", "recovery.free_space_unreadable", { errno: errnoOf(error) ?? null });
        return undefined;
      });
      if (free === null) deps.log("warn", "recovery.free_space_unreadable", { errno: null });
      const own = ownAddressFor(
        deps.venueNameState?.(),
        deps.reachUrls.filter((url) => /^\d+\.\d+\.\d+\.\d+$/.test(new URL(url).hostname)),
        new URL(c.req.url).hostname,
      );
      const origin = own ?? deps.reachUrls[0]!;
      const html = renderTrustPage({
        caCertificate: caCertificate ?? undefined,
        caAvailable: status.caAvailable,
        caDownloadPath: "/ca.crt",
        httpsUrl: c.req.query("app") === "till" ? new URL("/till/", origin).href : origin,
        reachUrls: deps.reachUrls,
        device: trustDeviceForRequest(c.req),
        connection: {
          ...status,
          storageFreeBytes:
            free !== undefined && free !== null && free < FULL_DISK_BYTES ? free : undefined,
          repairAllowed: offered,
          serverOnly: offered && !offeredTo(c),
          continuationRequired: bootstrapOnly || transitionFailed || deps.continuationRequired,
        },
        locale: connectionLocale(c.req.query("lang") ?? c.req.header("accept-language")),
        notSetUp: deps.notSetUp,
      });
      return c.html(html);
    },
  );
  if (bootstrapOnly)
    app.on("GET", ["/ca.crt", "/setup-api/ca.crt"], async (c) => {
      const status = await inspectBoxTls(deps);
      if (offered && status.fingerprint !== undefined) {
        try {
          const pem = await readBoxPublicCa(deps.stateDir, deps.now());
          if (pem !== null && new X509Certificate(pem).fingerprint256 === status.fingerprint)
            return c.body(pem, 200, {
              "Content-Type": CA_CONTENT_TYPE,
              "Content-Disposition": `attachment; filename="${CA_FILENAME}"`,
            });
        } catch {
          // A failed public read cannot expose filesystem details on this unauthenticated surface.
        }
      }
      return c.json({ error: "no_box_ca" }, 404);
    });
  app.on("POST", ["/setup-api/connection/repair", "/setup-api/connection/continue"], async (c) => {
    const request = c.req.raw;
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (
      !offeredTo(c) ||
      origin !== url.origin ||
      !deps.origins.includes(url.origin) ||
      (host !== null && host !== url.host) ||
      request.url.includes("?") ||
      ["cookie", "authorization", "proxy-authorization", "content-type"].some((name) =>
        request.headers.has(name),
      ) ||
      (request.headers.has("content-length") && request.headers.get("content-length") !== "0") ||
      !(await emptyBody(request))
    )
      return c.json({ error: "connection.refused" }, 403);
    try {
      const continuing = url.pathname.endsWith("/continue");
      const status = continuing ? await inspectBoxTls(deps) : await repairBoxTls(deps);
      if (status.state !== "healthy") throw new Error("Connection is not ready");
      const caCertificate = await readBoxPublicCa(deps.stateDir, deps.now());
      if (caCertificate === null) throw new Error("Public certificate is unavailable");
      if (!continuing && bootstrapOnly)
        return c.json({ ...status, caCertificate, continuationRequired: true });
      const outgoing = (c.env as Partial<HttpBindings> | undefined)?.outgoing;
      outgoing?.once("finish", () => {
        if (transitioning) return;
        transitioning = true;
        void deps.onRepaired().catch(() => {
          transitioning = false;
          transitionFailed = true;
          deps.log("warn", "connection.transition_failed");
        });
      });
      return c.json(
        continuing
          ? { restarting: true }
          : { ...status, caCertificate, continuationRequired: false },
      );
    } catch {
      return c.json({ error: "connection.repair_failed" }, 503);
    }
  });
}
