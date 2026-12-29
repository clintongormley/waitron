import type { Hono } from "hono";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";

export async function backupRequest(
  app: Hono,
  action: URLSearchParams | "" | `?${string}` | "progress" | "file" | "cancel",
  {
    address = "192.0.2.19",
    cookie = "",
    outgoing,
    language,
    secure = true,
  }: {
    address?: string;
    cookie?: string;
    outgoing?: unknown;
    language?: string;
    secure?: boolean;
  } = {},
) {
  const socket = secure ? new TLSSocket(new Socket()) : new Socket();
  Object.defineProperty(socket, "remoteAddress", { value: address });
  const form = action instanceof URLSearchParams;
  try {
    return await app.request(
      typeof action === "string" && (action === "" || action.startsWith("?"))
        ? "https://box.test/" + action
        : "https://box.test/recovery-api/backup" +
            (form ? "" : "/" + action) +
            (language ? "?box-language=" + language : ""),
      {
        headers: { Origin: "https://box.test", Cookie: cookie },
        ...(form
          ? { method: "POST", body: action }
          : action === "cancel"
            ? { method: "POST" }
            : {}),
      },
      { incoming: { socket }, outgoing },
    );
  } finally {
    socket.destroy();
  }
}
