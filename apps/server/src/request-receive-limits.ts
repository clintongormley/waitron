import type { Server } from "node:https";
import type { Socket } from "node:net";
import { steadyNow } from "@waitron/shared";
import { SETUP_UPLOAD_PATH } from "./setup-upload-routes.js";

export const SETUP_RECEIVE_LIMITS = {
  ordinaryMs: 300_000,
  uploadMs: 43_200_000,
  headersMs: 60_000,
  /** An upload is cut once this long passes with under `minProgressBytes` more arriving. */
  idleMs: 120_000,
  checkMs: 1000,
  minProgressBytes: 65_536,
};

export function attachRequestReceiveLimits(
  server: Server,
  overrides: Partial<typeof SETUP_RECEIVE_LIMITS> = {},
): void {
  const limits = { ...SETUP_RECEIVE_LIMITS, ...overrides };
  server.requestTimeout = limits.uploadMs;
  server.headersTimeout = limits.headersMs;
  const turns = new WeakMap<Socket, { since: number }>();
  server.on("secureConnection", (socket) => {
    turns.set(socket, { since: steadyNow() });
  });
  // Node answers an unknown `Expect:` itself, without the request event that starts our timer.
  server.on("checkExpectation", (_request, response) => {
    response.writeHead(417, { Connection: "close" }).end();
  });
  server.on("request", (request, response) => {
    const socket = request.socket;
    const turn = turns.get(socket)!;
    const started = turn.since;
    let markedBytes = socket.bytesRead;
    let progressAt = steadyNow();
    const upload = request.method === "POST" && request.url!.split("?", 1)[0] === SETUP_UPLOAD_PATH;
    response.once("finish", () => {
      turn.since = steadyNow();
    });
    const clean = () => clearInterval(timer);
    const expire = () => {
      clean();
      if (response.headersSent) socket.destroy();
      else
        socket.end(
          "HTTP/1.1 408 Request Timeout\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
          () => socket.destroy(),
        );
    };
    // Watching the socket's count leaves Hono in charge of reading the body and holding it back.
    const timer = setInterval(() => {
      if (request.complete || socket.destroyed) return clean();
      const now = steadyNow();
      if (!upload) {
        if (now - started >= limits.ordinaryMs) expire();
        return;
      }
      if (socket.bytesRead - markedBytes >= limits.minProgressBytes) {
        markedBytes = socket.bytesRead;
        progressAt = now;
      }
      if (now - progressAt >= limits.idleMs) expire();
    }, limits.checkMs);
    timer.unref();
    // A body its handler cancelled closes early, with the connection still open and unread.
    request.once("close", () => {
      if (request.complete || socket.destroyed) clean();
    });
  });
}
