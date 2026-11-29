import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FULL_DISK_BYTES, venueDiskFullMiddleware } from "./boot-failure.js";
import { createDiskFullState } from "./disk-full-state.js";
import { provisionBillVenue, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
import "./errors.js";

// What SQLite throws when it cannot make a temporary file: "cannot open", not "full".
let failure: Error | undefined;
vi.mock("./pay-for-items.js", async (original) => {
  const real = await original<typeof import("./pay-for-items.js")>();
  return {
    ...real,
    previewPayForItems: (...args: Parameters<typeof real.previewPayForItems>) =>
      failure === undefined ? real.previewPayForItems(...args) : Promise.reject(failure),
    payForItems: (...args: Parameters<typeof real.payForItems>) =>
      failure === undefined ? real.payForItems(...args) : Promise.reject(failure),
  };
});

const cannotOpen = () =>
  Object.assign(new Error("unable to open database file"), {
    errcode: 14,
    errstr: "unable to open database file",
  });

let venue: BillVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

const quiet = () => {};

/** The till routes behind the venue-space reading boot puts ahead of them, `free` bytes free. */
function appWithFree(free: number) {
  const disk = createDiskFullState({
    dir: "/unused",
    now: () => new Date(),
    log: quiet,
    statfs: () => Promise.resolve({ bavail: free, frsize: 1 }),
  });
  const app = new Hono();
  app.use(
    "*",
    venueDiskFullMiddleware("/unused", () => Promise.resolve({ bavail: free, frsize: 1 })),
  );
  app.route("/", venue.appWith({ disk }));
  return { app, disk };
}

const ask = { picks: [{ lineId: randomUUID() }], method: "cash", tendered: "10.00" };

const routes = [
  { name: "preview", path: "item-payments/preview", body: ask, notes: false },
  {
    name: "payment",
    path: "item-payments",
    body: { ...ask, submissionId: randomUUID(), expectedEdits: [], applied: "10.00", tip: "0.00" },
    notes: true,
  },
];

describe.each(routes)("Pay for items' $name refused 'cannot open' (errcode 14)", (route) => {
  async function refused(free: number) {
    const id = await tabWith(venue, "Red wine bottle");
    const { app, disk } = appWithFree(free);
    failure = cannotOpen();
    try {
      const answer = await send(
        app,
        venue.cookie,
        "POST",
        `/api/working-orders/${id}/${route.path}`,
        route.body,
      );
      return { answer, noted: disk.noted() };
    } finally {
      failure = undefined;
    }
  }

  it(`answers storage.disk_full under ${FULL_DISK_BYTES} bytes free`, async () => {
    const { answer, noted } = await refused(FULL_DISK_BYTES - 1);
    expect({ status: answer.status, json: answer.json }).toEqual({
      status: 507,
      json: { code: "storage.disk_full", params: {} },
    });
    expect(noted).toBe(route.notes);
  });

  it("is not a full disk with room left, as for a missing folder", async () => {
    const { answer, noted } = await refused(1024 * 1024 * 1024);
    expect(answer.status).toBe(500);
    expect(answer.json).toEqual({ code: "server.internal" });
    expect(noted).toBe(false);
  });
});
