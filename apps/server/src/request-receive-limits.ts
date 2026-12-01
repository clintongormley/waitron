import type { Server } from "node:https";
import type { Socket } from "node:net";
import { steadyNow } from "@waitron/shared";

export const SETUP_RECEIVE_LIMITS = {
  ordinaryMs: 300_000,
  headersMs: 60_000,
  checkMs: 1000,
};

export function attachRequestReceiveLimits(
  server: Server,
  overrides: Partial<typeof SETUP_RECEIVE_LIMITS> = {},
): void {
  const limits = { ...SETUP_RECEIVE_LIMITS, ...overrides };
  server.requestTimeout = limits.ordinaryMs;
  server.headersTimeout = limits.headersMs;
  const turns = new WeakMap<Socket, { since: number }>();
  server.on("secureConnection", (socket) => {
    turns.set(socket, { since: steadyNow() });
  });
  server.on("request", (request, response) => {
    const socket = request.socket;
    const turn = turns.get(socket)!;
    const started = turn.since;
    response.once("finish", () => {
      turn.since = steadyNow();
    });
    const clean = () => {
      clearInterval(timer);
      request.off("close", clean);
    };
    const expire = () => {
      clean();
      if (response.headersSent) socket.destroy();
      else
        socket.end(
          "HTTP/1.1 408 Request Timeout\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
          () => socket.destroy(),
        );
    };
    const timer = setInterval(() => {
      if (request.complete || socket.destroyed) return clean();
      if (steadyNow() - started >= limits.ordinaryMs) expire();
    }, limits.checkMs);
    timer.unref();
    request.once("close", clean);
  });
}
