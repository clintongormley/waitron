import { expect, it, onTestFinished } from "vitest";
import { emergencyReply } from "../test/cloud-emergency-fixture.js";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { runCloudConnectionForTest } from "./testing/cloud-connection-job.js";
it("refreshes a real installation without a manager session, waits between ticks and stops on abort", async () => {
  const f = await installationFixture(),
    controller = new AbortController();
  let wake = () => {},
    waiting = () => {};
  let ticks = 0;
  const reached = new Promise<void>((r) => {
    waiting = r;
  });
  try {
    const worker = runCloudConnectionForTest({
      connection: f.client,
      signal: controller.signal,
      isPrimary: () => true,
      sleep: async (ms, signal) => {
        expect(ms).toBe(60000);
        ticks++;
        waiting();
        await new Promise<void>((r) => {
          wake = r;
          signal.addEventListener("abort", () => r(), { once: true });
        });
      },
    });
    await reached;
    expect((await f.client.status()).installation?.state).toBe("active");
    expect(ticks).toBe(1);
    controller.abort();
    wake();
    await worker;
    expect(f.requests.filter((v) => v[2] === "renew")).toHaveLength(1);
  } finally {
    controller.abort();
    wake();
    await f.close();
  }
});
it("a secondary does not refresh and an outage is retried on the next scheduled tick", async () => {
  const f = await installationFixture(),
    controller = new AbortController();
  let primary = false,
    ticks = 0;
  const errors: unknown[] = [];
  const pauses: number[] = [];
  try {
    await runCloudConnectionForTest({
      connection: f.client,
      signal: controller.signal,
      isPrimary: () => primary,
      onError: (e) => errors.push(e),
      sleep: async (ms) => {
        pauses.push(ms);
        ticks++;
        if (ticks === 1) {
          expect(f.requests).toHaveLength(0);
          primary = true;
          f.offline();
        } else if (ticks === 2) {
          expect(errors).toHaveLength(1);
          f.online();
        } else controller.abort();
      },
    });
    expect(pauses).toEqual([60_000, 60_000, 60_000]);
    expect((await f.client.status()).installation?.state).toBe("active");
    expect(f.requests[0]![4]).toBe(f.requests[1]![4]);
  } finally {
    controller.abort();
    await f.close();
  }
});

it("reports a failed staff certificate check through the Cloud worker error handler", async () => {
  const body = JSON.stringify({
    servicesVersion: 2,
    sameTaxId: { taxId: "B12345674", letters: "B2" },
  });
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    sameTaxIdBodies: [body],
  });
  onTestFinished(() => f.close());
  const controller = new AbortController();
  const failure = new Error("service unavailable");
  const errors: unknown[] = [];
  await runCloudConnectionForTest({
    connection: {
      ...f.client,
      staffCertificate: async () => {
        throw failure;
      },
    },
    signal: controller.signal,
    isPrimary: () => true,
    live: true,
    liveVenue: async () => ({ taxId: "B12345674", letters: "B2" }),
    onStaffCertificate: () => expect.unreachable("the certificate is unavailable"),
    onError: (error) => errors.push(error),
    sleep: async () => controller.abort(),
  });
  expect(f.requests.map((v) => v[7])).toContain(body);
  expect(errors).toEqual([failure]);
  expect((await f.client.status()).installation?.state).toBe("active");
});

it("skips the emergency read when the box steps down during connection refresh", async () => {
  const f = await installationFixture(undefined, {
    emergency: async (_v, saved, _q, res) => {
      const r = (saved.view as { registration: { installationId: string; venueId: string } })
        .registration;
      res.end(
        JSON.stringify(emergencyReply(r.installationId, r.venueId, new Date().toISOString())),
      );
    },
  });
  onTestFinished(() => f.close());
  const controller = new AbortController();
  let primary = true;
  f.delay(async () => {
    primary = false;
  });
  await runCloudConnectionForTest({
    connection: f.client,
    managementOrigin: "https://staff.test",
    signal: controller.signal,
    isPrimary: () => primary,
    sleep: async () => controller.abort(),
  });
  expect(f.requests.filter((v) => v[2] === "emergency-hosting-display")).toHaveLength(0);
});

it.each([true, false])(
  "A1188 refreshes entrance hints without stopping other services (ready=%s)",
  async (ready) => {
    const f = await installationFixture(undefined, {
      emergency: async (_v, saved, _q, res) => {
        const r = (saved.view as { registration: { installationId: string; venueId: string } })
          .registration;
        res.writeHead(ready ? 200 : 503);
        res.end(
          JSON.stringify(
            ready
              ? emergencyReply(r.installationId, r.venueId, new Date().toISOString())
              : { error: "temporarily_unavailable" },
          ),
        );
      },
    });
    onTestFinished(() => f.close());
    const controller = new AbortController(),
      seen: string[] = [],
      errors: unknown[] = [];
    await runCloudConnectionForTest({
      connection: { ...f.client, staffCertificate: async () => true },
      managementOrigin: "https://staff.test",
      signal: controller.signal,
      isPrimary: () => true,
      onStaffCertificate: () => seen.push("staff"),
      onError: (error) => {
        throw error;
      },
      onEmergencyError: (error, level) => errors.push({ error, level }),
      sleep: async () => controller.abort(),
    });
    expect(f.requests.filter((v) => v[2] === "emergency-hosting-display")).toHaveLength(1);
    expect(f.client.emergencyHints("https://staff.test")).toEqual(
      ready ? { address: "https://emergency.example.test/" } : null,
    );
    expect(seen).toEqual(["staff"]);
    if (ready) expect(errors).toEqual([]);
    else expect(errors).toMatchObject([{ error: { code: "cloud.unavailable" }, level: "info" }]);
  },
);

it.each([true, false])(
  "moves a planned Cloud connection before refresh only on the primary (%s)",
  async (primary) => {
    const f = await installationFixture();
    onTestFinished(() => f.close());
    const seen: string[] = [];
    const controller = new AbortController();
    await runCloudConnectionForTest({
      connection: {
        ...f.client,
        refresh: async (signal, onError) => {
          seen.push("refresh");
          return f.client.refresh(signal, onError);
        },
      },
      signal: controller.signal,
      isPrimary: () => primary,
      plannedHandover: async () => {
        seen.push("move");
      },
      sleep: async () => controller.abort(),
    });
    expect(seen).toEqual(primary ? ["move", "refresh"] : []);
  },
);

async function startWorkerDuringAnotherCall() {
  const f = await installationFixture();
  const controller = new AbortController();
  const errors: unknown[] = [];
  let release = () => {},
    held = () => {},
    asked = () => {};
  const hold = new Promise<void>((r) => (release = r)),
    holding = new Promise<void>((r) => (held = r)),
    refreshAsked = new Promise<void>((r) => (asked = r));
  const other = f.client.setRemoteAccess(false, async () => {
    held();
    await hold;
  });
  onTestFinished(async () => {
    controller.abort();
    release();
    await other;
    await f.close();
  });
  await holding;
  const worker = runCloudConnectionForTest({
    connection: {
      ...f.client,
      refresh: (...args) => {
        const refreshed = f.client.refresh(...args);
        asked();
        return refreshed;
      },
    },
    signal: controller.signal,
    isPrimary: () => true,
    onError: (error) => errors.push(error),
    sleep: async () => controller.abort(),
  });
  await refreshAsked;
  return { f, controller, errors, release, other, worker };
}

it("waits for another call on the connection to finish, then refreshes without an error", async () => {
  const { f, errors, release, other, worker } = await startWorkerDuringAnotherCall();
  expect(f.requests).toHaveLength(0);
  release();
  await other;
  await worker;
  expect(errors).toEqual([]);
  expect((await f.client.status()).installation?.state).toBe("active");
});

it("stops waiting for another call when the signal aborts, and sends nothing", async () => {
  const { f, controller, errors, release, other, worker } = await startWorkerDuringAnotherCall();
  const stopped = worker.then(() => "stopped");
  const afterWait = (ms: number) =>
    Promise.race([stopped, new Promise<string>((r) => setTimeout(() => r("waiting"), ms))]);
  expect(await afterWait(50)).toBe("waiting");
  controller.abort();
  expect(await afterWait(1000)).toBe("stopped");
  expect(errors).toEqual([]);
  release();
  await other;
  expect(f.requests).toHaveLength(0);
});
