import { outsideManagement } from "./cloud-remote-management.js";
import { withOutsideDashboard } from "@waitron/identity";
import { mkdirDurable, writeFileDurable } from "@waitron/provisioning";
import { CLOUD_DIR, CLOUD_STAFF_KEY_FILE, CLOUD_STAFF_CERT_FILE } from "@waitron/store";
import { GUIDE_LANGUAGES, GUIDE_PAGES } from "./guide-catalogue.js";
import { isDashboardAssetPath, isDashboardPath, isReleaseVersion } from "@waitron/shared";
import { mountSpa } from "./spa-api.js";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createAdaptorServer, serve } from "@hono/node-server";
import type { Socket } from "node:net";
import type { IncomingMessage } from "node:http";
import { Server as HttpsServer } from "node:https";
import {
  buildServeOptions,
  watchTlsFiles,
  certificateHostname,
  validateTlsIdentity,
  type ServeOptions,
} from "./tls.js";
import { closeListener } from "./close-listener.js";
import type { ServerConfig } from "./config.js";
import type { Logger } from "./logger.js";
import { generateKeyPair, X509Certificate, randomUUID } from "node:crypto";
import { chmodSync, lstatSync, readFileSync, unlinkSync } from "node:fs";
import { validStaffHostname } from "./cloud-tunnel.js";
import { lstat, open, readFile, rm, link, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import forge from "node-forge";
import { createSecureContext } from "node:tls";
import { promisify } from "node:util";
const generateStaffKeyPair = promisify(generateKeyPair);

export async function runCloudCertificate(
  args: readonly string[],
  error: (message: string) => void,
): Promise<number> {
  const [command, stateDir, hostname, file, ...extra] = args;
  if (
    !stateDir ||
    !hostname ||
    !file ||
    extra.length ||
    (command !== "csr" && command !== "install")
  ) {
    error("Usage: bin-cloud-certificate csr|install STATE_DIR HOSTNAME FILE");
    return 1;
  }
  try {
    if (command === "csr") {
      const csr = await createStaffCsr(resolve(stateDir), hostname);
      await writeFile(file, csr, { mode: 0o600 });
    } else {
      await installStaffCertificate(resolve(stateDir), hostname, await readFile(file, "utf8"));
    }
    return 0;
  } catch {
    error(
      command === "csr"
        ? "Could not create the signing request. Check the assigned lowercase hostname and private key file permissions."
        : "Could not install the staff certificate. Check the PEM chain, assigned lowercase hostname and private key file permissions.",
    );
    return 1;
  }
}

export function mountCloudPublic(app: Hono, serving: () => boolean): void {
  app.get("/public/availability", (c) => {
    const available = serving();
    c.header("Cache-Control", "no-store");
    return c.json({ available }, available ? 200 : 503);
  });
}

async function readStaffKey(stateDir: string): Promise<string> {
  const path = join(stateDir, CLOUD_STAFF_KEY_FILE);
  const info = await lstat(path);
  if (!info.isFile() || info.size > 8192 || (info.mode & 0o077) !== 0)
    throw new Error("Invalid staff key file");
  return readFile(path, "utf8");
}

const COMMON_NAME_MAX = 64;

/** Keep the staff key separate from venue.db and the recovery-file allowlist. Only the CSR leaves it. */
export async function createStaffCsr(stateDir: string, hostname: string): Promise<string> {
  if (!validStaffHostname(hostname))
    throw new Error("Invalid staff hostname; use the exact lowercase hostname assigned by Cloud");
  await mkdirDurable(join(stateDir, CLOUD_DIR), 0o700);
  const path = join(stateDir, CLOUD_STAFF_KEY_FILE);
  try {
    await lstat(path);
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
    const { privateKey } = await generateStaffKeyPair("rsa", { modulusLength: 2048 });
    const temporary = path + "." + randomUUID();
    try {
      const file = await open(temporary, "wx", 0o600);
      try {
        await file.writeFile(privateKey.export({ type: "pkcs8", format: "pem" }));
        await file.sync();
      } finally {
        await file.close();
      }
      try {
        await link(temporary, path);
      } catch (error) {
        if (!(error instanceof Error) || !("code" in error) || error.code !== "EEXIST") throw error;
      }
      const directory = await open(join(stateDir, CLOUD_DIR), "r");
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
    } finally {
      await rm(temporary, { force: true });
    }
  }
  const key = forge.pki.privateKeyFromPem(await readStaffKey(stateDir));
  const request = forge.pki.createCertificationRequest();
  request.publicKey = forge.pki.setRsaPublicKey(key.n, key.e);
  request.setSubject(
    hostname.length <= COMMON_NAME_MAX ? [{ name: "commonName", value: hostname }] : [],
  );
  request.setAttributes([
    {
      name: "extensionRequest",
      extensions: [{ name: "subjectAltName", altNames: [{ type: 2, value: hostname }] }],
    },
  ]);
  request.sign(key, forge.md.sha256.create());
  return forge.pki.certificationRequestToPem(request);
}

export async function installStaffCertificate(
  stateDir: string,
  hostname: string,
  chain: string,
): Promise<void> {
  if (Buffer.byteLength(chain) > 16384) throw new Error("Invalid staff certificate");
  const cert = new X509Certificate(chain);
  if (
    certificateHostname(Buffer.from(chain)) !== hostname ||
    Date.parse(cert.validFrom) > Date.now() ||
    Date.parse(cert.validTo) <= Date.now()
  )
    throw new Error("Invalid staff certificate");
  const key = await readStaffKey(stateDir);
  createSecureContext({ key, cert: chain });
  await mkdirDurable(join(stateDir, CLOUD_DIR), 0o700);
  await writeFileDurable(join(stateDir, CLOUD_STAFF_CERT_FILE), chain, 0o600);
}

// Only named Dashboard screens may use the outside SPA fallback. Child paths
// belong to the screen, and public recovery pages stay on the box.
const outsideScreens = new Set([
  "access-roles",
  "account",
  "adjustment-reasons",
  "adjustment-report",
  "alerts",
  "appearance",
  "approvals",
  "backup",
  "bookings",
  "box-status",
  "check-card-payments",
  "cloud",
  "courses",
  "demo-printer",
  "device-profiles",
  "devices",
  "diagnostics",
  "email",
  "extras",
  "find",
  "fiscal-filing",
  "floor-plan",
  "floor-plans",
  "handover-intervals",
  "hours",
  "images",
  "invoices",
  "login",
  "menus",
  "modules",
  "my-hours",
  "my-schedule",
  "opening-hours",
  "options",
  "orders",
  "overview",
  "payments",
  "periods",
  "planned-actual",
  "prep-stations",
  "printers",
  "products",
  "profile",
  "purchases",
  "rota",
  "sales",
  "servers",
  "set-menus",
  "staff",
  "staff-roles",
  "time-corrections",
  "translations",
  "units",
  "vat-return",
  "venue-operations",
  "venue-settings",
  "ways-to-order",
]);

function outsidePage(path: string): boolean {
  return (
    path === "/" ||
    path === "/settings/servers" ||
    (isDashboardPath(path) && outsideScreens.has(path.split("/")[1]!))
  );
}

const outsideGuides = new Set(
  GUIDE_LANGUAGES.flatMap((language) => GUIDE_PAGES.map((page) => `/help/${language}/${page}`)),
);

function outsideResource(path: string): boolean {
  const declaration = /^\/legal\/declaration\/([^/]+)\.txt$/.exec(path);
  return (
    outsideGuides.has(path) ||
    /^\/legal\/(about|declaration(\.(pdf|txt))?)$/.test(path) ||
    (declaration !== null && isReleaseVersion(declaration[1]!)) ||
    /^\/media\/(presentations|[^/]+\.(jpg|png|webp)|renditions(\/[^/]+){4})$/.test(path)
  );
}

function outsideBoxOrBackup(method: string, path: string): boolean {
  const operation = path.slice("/api/".length);
  if (!path.startsWith("/api/")) return false;
  switch (method) {
    case "GET":
    case "HEAD":
      return (
        (method === "GET" && /^box\/shutdown\/download\/[^/]+$/.test(operation)) ||
        /^box\/(health|upgrade-settings|shutdown)$/.test(operation) ||
        /^backup\/(status|settings-evidence|stream|recovery-pack|download)$/.test(operation) ||
        /^backup\/download\/[a-f0-9-]+\/file$/.test(operation)
      );
    case "POST":
      return (
        /^box\/(clock-challenge|clock-set|clock-confirm|equipment|free-space|restart|upgrade-settings|upgrade-permission|shutdown)$/.test(
          operation,
        ) ||
        /^backup\/(apply|run-now|disable|rotate|check|download|recovery-pack)$/.test(operation) ||
        /^backup\/stream\/(test|restart)$/.test(operation) ||
        /^backup\/recovery-pack\/(pending|used|[0-9]+\/received)$/.test(operation) ||
        /^backup\/download\/[a-f0-9-]+\/cancel$/.test(operation)
      );
    case "PUT":
      return operation === "backup/stream";
    case "PATCH":
      return operation === "box/shutdown";
    case "DELETE":
      return (
        operation === "box/shutdown" ||
        operation === "backup/stream" ||
        /^backup\/download\/[a-f0-9-]+$/.test(operation)
      );
    default:
      return false;
  }
}

const preLogin =
  /^\/management-api\/(?:session$|passkey\/|password-reset$|account-actions\/|google\/)/;

/** The remote listener forwards an allowlisted set of paths; a header cannot grant a local source. */
export function createStaffApp(
  app: Hono,
  origin: (path: string) => Promise<string | undefined>,
  pages?: { root: string; gates?: readonly MiddlewareHandler[] },
  log: Logger = () => {},
): Hono {
  const staff = new Hono();
  const dashboard = new Hono();
  if (pages !== undefined) {
    for (const gate of pages.gates ?? []) dashboard.use("*", gate);
    mountSpa(
      dashboard,
      { root: pages.root, basePath: "", navigationPath: outsidePage, frameSelfOnly: true },
      log,
    );
  }
  staff.use("*", async (c, next) => {
    try {
      const admittedOrigin = await origin(c.req.path);
      if (admittedOrigin === undefined || new URL(c.req.url).origin !== admittedOrigin)
        return c.notFound();
    } catch {
      return c.notFound();
    }
    return next();
  });
  const limit = bodyLimit({ maxSize: 65536 });
  staff.use("/management-api/*", (c, next) =>
    preLogin.test(c.req.path) ? limit(c, next) : next(),
  );
  staff.all("*", (c) => {
    const url = new URL(c.req.url);
    const path = url.pathname;
    if (/%2f|%5c|%00/i.test(path)) return c.notFound();
    const read = c.req.method === "GET" || c.req.method === "HEAD";
    if (read && (outsidePage(path) || isDashboardAssetPath(path)))
      return dashboard.fetch(c.req.raw, c.env);
    const allowed =
      outsideManagement(c.req.method, path) ||
      outsideBoxOrBackup(c.req.method, path) ||
      (read &&
        (path === "/api/theme" ||
          path === "/api/content-languages" ||
          path === "/public/availability" ||
          outsideResource(path)));
    if (!allowed) return c.notFound();
    return withOutsideDashboard(url.hostname, () =>
      app.fetch(c.req.raw, { ...(c.env as object), remoteStaff: true }),
    );
  });
  return staff;
}

export function startStaffListener(
  config: Pick<ServerConfig, "staff" | "stateDir" | "dashboardAppDir"> &
    Partial<
      Pick<ServerConfig, "httpPort" | "landingPort" | "spareStorePort" | "spareStoreLoopbackPort">
    >,
  app: Hono,
  log: Logger,
  admitted: (hostname: string, path: string) => Promise<boolean>,
  pageGates: readonly MiddlewareHandler[] = [],
) {
  if (config.staff === undefined) return undefined;
  return startCloudTlsListener(
    config.stateDir,
    config.staff,
    "staff",
    log,
    (hostname) =>
      createStaffApp(
        app,
        async (path) => {
          const name = hostname();
          return name && (await admitted(name, path)) ? `https://${name}` : undefined;
        },
        config.dashboardAppDir === undefined
          ? undefined
          : { root: config.dashboardAppDir, gates: pageGates },
        log,
      ).fetch,
    [config.httpPort, config.landingPort, config.spareStorePort, config.spareStoreLoopbackPort],
  );
}

export function startCloudTlsListener(
  stateDir: string,
  listener: NonNullable<ServerConfig["staff"]>,
  name: "staff" | "customer-menu",
  log: Logger,
  fetchFor: (hostname: () => string | undefined) => ServeOptions["fetch"],
  occupiedPorts: (number | undefined)[] = [],
) {
  const binding =
    "socketPath" in listener ? { socketPath: listener.socketPath } : { port: listener.port };
  const failure = (error: unknown) =>
    log("warn", "server.listen_failed", {
      listener: name,
      ...binding,
      code: (error as NodeJS.ErrnoException)?.code ?? "unknown",
    });
  try {
    if ("port" in listener && occupiedPorts.includes(listener.port))
      throw Object.assign(new Error("Cloud listener port conflicts with another listener"), {
        code: "EADDRINUSE",
      });
    const tls = {
      keyFile: join(stateDir, CLOUD_STAFF_KEY_FILE),
      certFile: join(stateDir, CLOUD_STAFF_CERT_FILE),
    };
    const key = readFileSync(tls.keyFile),
      cert = readFileSync(tls.certFile);
    validateTlsIdentity(key, cert, certificateHostname(cert));
    const fetch = fetchFor(() => watcher.hostname());
    const options = buildServeOptions({ fetch }, tls);
    const server =
      "socketPath" in listener
        ? createAdaptorServer(options)
        : serve({ ...options, hostname: listener.host, port: listener.port }, (info) =>
            log("info", "server.listening", { listener: name, port: info.port }),
          );
    if (!(server instanceof HttpsServer)) throw new Error("Cloud listener requires HTTPS");
    if (name === "staff") limitStaffReceiveTime(server);
    server.on("error", failure);
    if ("socketPath" in listener) {
      const { socketPath } = listener;
      const existing = lstatSync(socketPath, { throwIfNoEntry: false });
      if (existing !== undefined) {
        if (!existing.isSocket())
          throw Object.assign(new Error("Cloud listener socket path is occupied"), {
            code: "EADDRINUSE",
          });
        unlinkSync(socketPath);
      }
      server.listen(socketPath);
      try {
        if (server.listening) chmodSync(socketPath, 0o660);
      } catch (error) {
        server.close();
        throw error;
      }
      server.once("listening", () =>
        log("info", "server.listening", { listener: name, socketPath }),
      );
    }
    const watcher = watchTlsFiles(server, tls, undefined, () =>
      log("error", "cloud.certificate_reload_failed"),
    );
    return {
      close: () => closeListener(server),
      isListening: () => server.listening,
      tlsIdentity: () => (server.listening ? watcher.identity() : undefined),
      checkNow: () => watcher.checkNow(),
    };
  } catch (error) {
    failure(error);
    return undefined;
  }
}

// Socket inactivity limits restart on each byte. Bound the handshake, headers and sign-in bodies.
function limitStaffReceiveTime(server: HttpsServer) {
  const handshakes = new WeakMap<Socket, NodeJS.Timeout>();
  server.on("connection", (socket) => {
    const timer = setTimeout(() => socket.destroy(), 10_000);
    handshakes.set(socket, timer);
    socket.once("close", () => clearTimeout(timer));
  });
  type Turn = { request?: IncomingMessage; timer: NodeJS.Timeout };
  const turns = new WeakMap<Socket, Turn>();
  server.on("secureConnection", (socket) => {
    // Node wraps the accepted socket in a different TLSSocket, even on a Unix socket.
    const raw = (socket as typeof socket & { _parent: Socket })._parent;
    clearTimeout(handshakes.get(raw));
    const turn: Turn = {
      timer: setTimeout(() => {
        const request = turn.request;
        if (
          !request ||
          (!request.complete &&
            preLogin.test(URL.parse(request.url!, "https://staff.invalid")?.pathname ?? ""))
        )
          socket.destroy();
      }, 15_000),
    };
    turns.set(socket, turn);
    socket.once("close", () => clearTimeout(turn.timer));
  });
  server.on("request", (request, response) => {
    const turn = turns.get(request.socket)!;
    // A pipelined request can arrive after the timer fired but before the previous reply ended.
    if (turn.request) turn.timer.refresh();
    turn.request = request;
    response.once("finish", () => {
      if (turn.request !== request) return;
      delete turn.request;
      turn.timer.refresh();
    });
  });
}
