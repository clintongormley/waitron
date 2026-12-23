import { readFileSync } from "node:fs";
import { isUuid, readVariable } from "@waitron/shared";
import type { StartServerSeams } from "../../src/boot.js";

export function guestOrderHost(
  zoneId: string,
  visitor: { code: string; label: string },
): StartServerSeams {
  if (!isUuid(zoneId) || !/^[A-Za-z0-9_-]{22,43}$/.test(visitor.code) || !visitor.label)
    throw new Error("Expected a seeded area, table code and label");
  return { guestOrder: { zoneId, visitor, now: () => new Date() } };
}

if (import.meta.main) {
  const file = process.argv[2];
  if (!file || readVariable(process.env, "WAITRON_ENV") !== "dev")
    throw new Error("Expected a guest seed file and a development venue");
  const { zoneId, visitor } = JSON.parse(readFileSync(file, "utf8"));
  const seams = guestOrderHost(zoneId, visitor);
  const { startServer } = await import("../../src/boot.js");
  const { installShutdownHandlers } = await import("../../src/run-server.js");
  const server = await startServer(process.env, process.env, seams);
  installShutdownHandlers(server);
  await server.fullyStarted;
}
