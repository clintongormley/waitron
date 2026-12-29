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
