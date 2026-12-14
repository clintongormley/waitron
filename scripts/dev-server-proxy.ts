import { isDashboardPath } from "../packages/shared/src/app-surfaces.js";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer as createNetServer, connect, type AddressInfo, type Socket } from "node:net";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin, ProxyOptions } from "vite";

const DEFAULT_STATE_DIR = fileURLToPath(new URL("../apps/server/src/state", import.meta.url));

export function devPort(variable: string, fallback: number): number {
  const raw = process.env[variable]?.trim();
  if (!raw) return fallback;
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`${variable} must be a port from 1 to 65535`);
  }
  return port;
}

export function devCrossAppLinks(app: "till" | "dashboard" | "setup"): Plugin {
  const appPath = app === "till" ? "/app" : `/${app}`;
  return {
    name: "waitron-dev-cross-app-links",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = request.url ?? "";
        const pathname = url.split("?")[0]!;
        if (app === "dashboard" && /^\/pos(?:\/|$)/.test(pathname)) {
          response.writeHead(404).end();
          return;
        }
        const destination =
          app !== "till" && /^\/app(?:\/|$)/.test(pathname)
            ? devPort("WAITRON_TILL_VITE_PORT", 5190)
            : app !== "dashboard" && isDashboardPath(pathname)
              ? devPort("WAITRON_DASHBOARD_VITE_PORT", 5191)
              : undefined;
        if (destination !== undefined) {
          response.writeHead(302, { location: `http://localhost:${destination}${url}` });
          response.end();
        } else if (app !== "dashboard" && pathname === appPath) {
          response.writeHead(302, { location: `${pathname}/${url.slice(pathname.length)}` });
          response.end();
        } else if (app === "setup" && pathname.startsWith("/handover/")) {
          void readFile(join(server.config.root, "index.html"), "utf8")
            .then((html) => server.transformIndexHtml("/setup/index.html", html, url))
            .then((html) => {
              response.setHeader("content-type", "text/html; charset=utf-8");
              response.end(html);
            })
            .catch(next);
        } else next();
      });
    },
  };
}

const LOOPBACK_TWINS: Record<string, string> = { "::1": "127.0.0.1", "127.0.0.1": "::1" };

// One socket cannot listen on both loopbacks without listening on every interface, so the
// loopback Vite did not bind gets a plain forwarder.
export function devLoopbackTwin(): Plugin {
  return {
    name: "waitron-dev-loopback-twin",
    apply: "serve",
    configureServer(server) {
      const httpServer = server.httpServer;
      httpServer?.once("listening", () => {
        const { address, port } = httpServer.address() as AddressInfo;
        const twinHost = LOOPBACK_TWINS[address];
        if (twinHost === undefined) return;
        const sockets = new Set<Socket>();
        const track = (socket: Socket) => {
          sockets.add(socket);
          socket.once("close", () => sockets.delete(socket));
          return socket;
        };
        const twin = createNetServer((incoming) => {
          const outgoing = track(connect({ host: address, port }));
          track(incoming);
          const drop = () => {
            incoming.destroy();
            outgoing.destroy();
          };
          incoming.on("error", drop).pipe(outgoing).on("error", drop).pipe(incoming);
        });
        twin.once("error", (error: NodeJS.ErrnoException) =>
          server.config.logger.warn(
            `Could not also serve on ${twinHost}:${port} (${error.code ?? error.message}); ` +
              "connections to that address do not reach this dev server.",
          ),
        );
        twin.listen(port, twinHost);
        httpServer.once("close", () => {
          twin.close();
          for (const socket of sockets) socket.destroy();
        });
      });
    },
  };
}

function resolvedStateDir(): string {
  const configured = process.env.WAITRON_STATE_DIR?.trim();
  if (configured === undefined || configured === "") return DEFAULT_STATE_DIR;
  return isAbsolute(configured) ? configured : resolve(configured);
}

/**
 * Match the protocol selected by `startTradingListener`: a persisted box leaf enables HTTPS.
 * `target` and `secure` are getters because an onboarding box mints its leaf after Vite starts;
 * Vite's http-proxy keeps this object and spreads it on every request, which reads them afresh.
 */
export function devServerProxy(
  options: { stateDir?: string } = {},
): ProxyOptions & { target: string } {
  const stateDir = options.stateDir ?? resolvedStateDir();
  const port = devPort("WAITRON_HTTP_PORT", 8080);
  const hasLeaf = () => existsSync(join(stateDir, "tls", "server.pem"));
  return {
    get target() {
      return hasLeaf() ? `https://127.0.0.1:${port}` : `http://127.0.0.1:${port}`;
    },
    get secure() {
      return hasLeaf() ? false : undefined;
    },
    // The Vite page is plain HTTP on the same host the proxy forwards; the HTTPS box's own-page
    // check compares Origin with its https URL, so a same-host page is presented as https.
    configure(proxy) {
      proxy.on("proxyReq", (proxyReq, request, _response, forwarded) => {
        const target = forwarded.target;
        const protocol = typeof target === "string" ? new URL(target).protocol : target?.protocol;
        const host = request.headers.host;
        if (
          protocol === "https:" &&
          host !== undefined &&
          request.headers.origin === `http://${host}`
        )
          proxyReq.setHeader("origin", `https://${host}`);
      });
    },
  };
}
