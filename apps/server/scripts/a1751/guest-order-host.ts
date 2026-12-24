import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { loadKeyRing, type KeyRing } from "@waitron/credentials";
import { isUuid, readVariable } from "@waitron/shared";
import type { StartServerSeams } from "../../src/boot.js";

export function guestOrderHost(
  zoneId: string,
  visitor: { code: string; label: string },
  ring: KeyRing,
): StartServerSeams {
  if (!isUuid(zoneId) || !/^[A-Za-z0-9_-]{22,43}$/.test(visitor.code) || !visitor.label)
    throw new Error("Expected a seeded area, table code and label");
  return { guestOrder: { zoneId, visitor, now: () => new Date(), collection: { ring } } };
}

/** Changes the product's fixed limit as its module loads, so the product needs no setting for it. */
function raiseCollectionLimit(perMinute: number) {
  if (!Number.isInteger(perMinute) || perMinute < 1)
    throw new Error("FLOOD_MEASURE_COLLECTION_PER_MINUTE must be a whole number above 0");
  registerHooks({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context);
      if (!/\/src\/customer-menu-public\.ts(\?|$)/.test(url)) return loaded;
      const source = Buffer.from(loaded.source as Uint8Array).toString("utf8");
      const raised = source.replace(/(MAX_COLLECTION_PER_MINUTE\s*=\s*)300\b/, `$1${perMinute}`);
      if (raised === source) throw new Error("The collection limit was not found to raise");
      console.log(`collection limit raised to ${perMinute} a minute`);
      return { ...loaded, source: raised };
    },
  });
}

if (import.meta.main) {
  const file = process.argv[2];
  if (!file || readVariable(process.env, "WAITRON_ENV") !== "dev")
    throw new Error("Expected a guest seed file and a development venue");
  const { zoneId, visitor } = JSON.parse(readFileSync(file, "utf8"));
  const seams = guestOrderHost(zoneId, visitor, loadKeyRing(process.env));
  const perMinute = process.env.FLOOD_MEASURE_COLLECTION_PER_MINUTE;
  if (perMinute) raiseCollectionLimit(Number(perMinute));
  const { startServer } = await import("../../src/boot.js");
  const { installShutdownHandlers } = await import("../../src/run-server.js");
  const server = await startServer(process.env, process.env, seams);
  installShutdownHandlers(server);
  await server.fullyStarted;
}
