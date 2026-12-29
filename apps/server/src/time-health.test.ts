import { randomUUID } from "node:crypto";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import { describe, expect, it } from "vitest";
import type { ClockServiceStatus } from "./box-host-client.js";
import { checkTimeHealth } from "./time-health.js";

const hostAnswering = (synchronised: boolean) => async (): Promise<ClockServiceStatus> => ({
  available: true,
  service: "on",
  unit: "systemd-timesyncd.service",
  synchronised,
  lastSyncAt: null,
});
const hostUnavailable = async (): Promise<ClockServiceStatus> => ({
  available: false,
  reason: "missing",
  detail: "ENOENT",
});

describe("checkTimeHealth", () => {
  it("reports synced when the box's clock service says synchronised", async () => {
    const health = await checkTimeHealth({ status: hostAnswering(true) });
    expect(health).toEqual({ synced: true, source: "timedatectl", warn: false });
  });

  it("warns when the box's clock service says not synchronised", async () => {
    const health = await checkTimeHealth({ status: hostAnswering(false) });
    expect(health).toEqual({ synced: false, source: "timedatectl", warn: true });
  });

  it("degrades to unavailable without warning when the box's clock service does not answer", async () => {
    const health = await checkTimeHealth({ status: hostUnavailable });
    expect(health).toEqual({ synced: false, source: "unavailable", warn: false });
  });
});

describe("sales without a clock comparison", () => {
  let venue: BillVenue;
  useVenueDb({
    migrations: migrationOptionsFor(manifestSets(), null),
    setup: async (db) => {
      venue = await provisionBillVenue(db);
    },
    timeoutMs: 120_000,
  });

  it("takes a cash payment without a filing reply", async () => {
    const headers = { cookie: venue.cookie };
    const sale = await venue.app.request(`/api/working-orders/${randomUUID()}/payments`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "3.00",
        dining: "eat_in",
        basket: {
          zoneId: venue.zoneId,
          lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }],
        },
      }),
    });
    expect(sale.status, await sale.clone().text()).toBe(200);
    expect(await sale.json()).toMatchObject({ invoice: { total: "3.00" } });
  });
});
