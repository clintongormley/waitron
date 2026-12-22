import { Hono } from "hono";
import { vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { TEST_MIGRATIONS } from "@waitron/fiscal-verifactu/test/migrations.js";
import { hourFirstFiscalFixture } from "../test/hour-first-fiscal.js";
import { declaredFirstFiscalFixture } from "../test/declared-first-fiscal.js";
import { createFirstSetupModuleHost } from "./module-operation-host.js";
import { mountSetup } from "./setup-api.js";
import { createFakeTimersHourClock } from "./testing/hour-test-clock.js";
vi.mock("@waitron/fiscal-verifactu/src/hour-clock-time-service.js", () => ({
  observeTimeServiceHourClock: async () => {
    const now = Date.now(),
      mono = performance.now();
    return {
      source: "internet",
      result: "usable",
      instantMs: now,
      uncertaintyMs: 500,
      wallStartedMs: now,
      wallFinishedMs: now,
      monotonicStartedMs: mono,
      monotonicFinishedMs: mono,
    };
  },
}));
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
const fixtures: { dispose(): Promise<void> }[] = [];
afterEach(async () => {
  vi.useRealTimers();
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
  const app = new Hono();
  mountSetup(app, { environment: "production", firstFiscal: host }, () => {});
  const headers = {
    "X-Waitron-Setup-Owner": f.ownerAttempt.capability,
    "X-Waitron-Setup-Attempt": f.ownerAttempt.attemptId,
    "X-Waitron-Setup-Revision": String(f.ownerAttempt.revision),
    "X-Waitron-Setup-Generation": String(f.ownerAttempt.ownerGeneration),
  };
  const post = (action: string, body: unknown, extra: Record<string, string> = {}) =>
    app.request(`/setup-api/first-setup/${action}`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json", ...extra },
      body: JSON.stringify(body),
    });
  return { ...f, host, app, post };
}
describe("hour recovery document route", () => {
  const venue = useVenueDb({ migrations: TEST_MIGRATIONS });
  it("offers no browser key staging or recovery document routes", async () => {
    vi.useFakeTimers({ toFake: ["Date", "performance"] });
    vi.setSystemTime("2026-10-16T11:40:00Z");
    const f = await hourFirstFiscalFixture({
      clock: createFakeTimersHourClock(),
      database: () => venue.db,
    });
    fixtures.push(f);
    const app = new Hono();
    mountSetup(app, { environment: "production", firstFiscal: f.host }, () => {});
    const post = (action: string, body: unknown) =>
      app.request(`/setup-api/first-setup/${action}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Waitron-Setup-Owner": f.ownerAttempt.capability,
          "X-Waitron-Setup-Attempt": f.ownerAttempt.attemptId,
          "X-Waitron-Setup-Revision": String(f.ownerAttempt.revision),
          "X-Waitron-Setup-Generation": String(f.ownerAttempt.ownerGeneration),
        },
        body: JSON.stringify(body),
      });
    const reconfirmation = await f.host.owner.reconfirm(f.ownerAttempt, f.password, "block-use");
    expect((await post("node-key", { reconfirmation })).status).toBe(404);
    for (const action of ["recovery-document", "recovery-document-kept"]) {
      expect((await post(action, f.staged.ref)).status).toBe(404);
    }
  });
});
it.each(["document", "document-kept"])(
  "refuses a stranger and a foreign origin on %s",
  async (action) => {
    const f = await fixture();
    for (const extra of [
      { "X-Waitron-Setup-Owner": "x".repeat(43) },
      { Origin: "https://other.example" },
    ] as Record<string, string>[]) {
      const response = await f.post(action, {}, extra);
      expect(response.status).toBe(403);
      expect((await response.json()).error.code).toBe("setup.owner_required");
    }
  },
);
it("keeps the ordinary setup body limit when a document upload has its own bound", async () => {
  const f = await fixture();
  const response = await f.post("document-kept", { reconfirmation: "x".repeat(131073) });
  expect(response.status).toBe(400);
  expect((await response.json()).error.code).toBe("setup.request_invalid");
});
