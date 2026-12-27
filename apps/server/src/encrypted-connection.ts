import type { Context } from "hono";
import { TLSSocket } from "node:tls";

export function requestSocket(c: Context) {
  return (c.env as { incoming?: { socket?: import("node:net").Socket } } | undefined)?.incoming
    ?.socket;
}

export function isSecure(c: Context): boolean {
  const socket = requestSocket(c);
  return socket instanceof TLSSocket && socket.encrypted;
}
