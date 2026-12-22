import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, expect, it } from "vitest";
import { declaredFirstFiscalFixture } from "../test/declared-first-fiscal.js";
import { createFirstSetupModuleHost } from "./module-operation-host.js";
import { mountSetup } from "./setup-api.js";

const fixtures: Awaited<ReturnType<typeof declaredFirstFiscalFixture>>[] = [];
const sockets: TLSSocket[] = [];
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  await Promise.all(fixtures.splice(0).map((f) => f.dispose()));
});
async function fixture() {
  const f = await declaredFirstFiscalFixture();
  fixtures.push(f);
  const host = createFirstSetupModuleHost({
    environment: {},
    stateDir: f.stateDir,
    venueDir: f.venueDir,
    modules: f.modules,
  });
  const staged = await host.keys.stageInitialNodeKey(
    f.ownerAttempt,
    await host.owner.reconfirm(f.ownerAttempt, f.password, "block-use"),
  );
  const app = new Hono();
  mountSetup(app, { environment: "production", firstFiscal: host }, () => {});
  const headers = {
    "Content-Type": "application/json",
    "X-Waitron-Setup-Owner": f.ownerAttempt.capability,
    "X-Waitron-Setup-Attempt": f.ownerAttempt.attemptId,
    "X-Waitron-Setup-Revision": String(f.ownerAttempt.revision),
    "X-Waitron-Setup-Generation": String(f.ownerAttempt.ownerGeneration),
  };
  const post = (
    body: unknown = { password: f.password },
    extra: Record<string, string> = {},
    encrypted = true,
  ) => {
    const socket = encrypted ? new TLSSocket(new Socket()) : undefined;
    if (socket) sockets.push(socket);
    return app.request(
      "https://box.test/setup-api/first-setup/node-key-reissue",
      {
        method: "POST",
        headers: { ...headers, ...extra },
        body: JSON.stringify(body),
      },
      socket ? { incoming: { socket } } : undefined,
    );
  };
  return { ...f, host, staged, post, keyPath: join(f.stateDir, "flows/setup/record.json") };
}
it("the setup browser cannot replace a staged command key even with the owner's password", async () => {
  const f = await fixture();
  const before = await readFile(f.keyPath, "utf8");
  expect((await f.post()).status).toBe(404);
  expect(await readFile(f.keyPath, "utf8")).toEqual(before);
});
