// A Cloud stand-in for the flood measurement: the test fixture's HTTP server, paired, with remote
// access ready under one staff hostname. Runs until SIGTERM. Usage:
// cloud-stand-in.ts <box state folder> <hostname> <ready file>
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CLOUD_CONNECTION_FILE, CLOUD_DIR } from "@waitron/store";
import { installationFixture } from "../../test/cloud-installation-fixture.js";

const [stateDir, hostname, readyFile] = process.argv.slice(2);
if (stateDir === undefined || hostname === undefined || readyFile === undefined) {
  console.error("usage: cloud-stand-in.ts <box state folder> <hostname> <ready file>");
  process.exit(2);
}
// The fixture answers a request it does not expect by throwing from its handler; keep serving the
// rest and say which.
process.on("unhandledRejection", (error) => console.error("stand-in refused a request:", error));

const f = await installationFixture(undefined, {
  remoteAccess: () => ({
    state: "ready",
    configuration: { staffHostname: hostname, publicHostname: hostname },
  }),
});
await f.client.refresh();
// The box and the fixture must read one saved state, as `boot.fiscal-retry.test.ts` arranges.
const source = join(f.stateDir, CLOUD_CONNECTION_FILE);
const destination = join(stateDir, CLOUD_CONNECTION_FILE);
await mkdir(join(stateDir, CLOUD_DIR), { recursive: true, mode: 0o700 });
await writeFile(destination, await readFile(source), { mode: 0o600 });
await rm(source);
await symlink(destination, source);
await writeFile(readyFile, JSON.stringify({ origin: f.options.origin, venueId: f.venueId }));
console.log(`cloud stand-in at ${f.options.origin}, staff hostname ${hostname}`);

await new Promise<void>((resolve) => process.once("SIGTERM", resolve));
await f.close();
