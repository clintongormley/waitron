import { describe, expect, it } from "vitest";
import { AppError } from "./errors.js";
import {
  INCIDENT_SOURCES,
  SALE_SOURCES,
  SOURCES,
  backupOrigin,
  deviceOrigin,
  isSaleOrigin,
  jobOrigin,
  readIncidentOrigin,
  readOrigin,
  readSaleOrigin,
} from "./origin.js";

const DEVICE = "0f0e0d0c-0b0a-4908-8706-050403020100";

describe("the source vocabulary", () => {
  it("lists exactly the spec's sources, in order", () => {
    expect(SOURCES).toEqual([
      "device",
      "dashboard",
      "fiscal_filing",
      "payment_check",
      "kitchen_timer",
      "demo_seed",
      "readiness_test",
      "operator_script",
      "business_day_close",
      "handover_return",
    ]);
  });

  it("lists the incident sources: every source, then customer and backup", () => {
    expect(INCIDENT_SOURCES).toEqual([...SOURCES, "customer", "backup"]);
  });

  it("allows only named sale sources", () => {
    expect(SALE_SOURCES).toEqual([
      "device",
      "dashboard",
      "demo_seed",
      "readiness_test",
      "operator_script",
      "business_day_close",
    ]);
  });
});

describe("customer orders", () => {
  it("reads the customer on the order, sale and incident without naming a till", () => {
    const customer = { source: "customer", deviceId: null };
    expect(readOrigin("customer", null)).toEqual(customer);
    expect(readSaleOrigin("customer", null)).toEqual(customer);
    expect(readIncidentOrigin("customer", null)).toEqual(customer);
    expect(isSaleOrigin(readOrigin("customer", null))).toBe(true);
  });

  it("refuses to attribute the customer order to a till", () => {
    for (const read of [readOrigin, readSaleOrigin, readIncidentOrigin]) {
      expect(() => read("customer", DEVICE)).toThrow(
        expect.objectContaining({ code: "origin.invalid" }),
      );
    }
  });
});

describe("origins", () => {
  it("a device origin carries the device, folded to lower case", () => {
    expect(deviceOrigin(DEVICE.toUpperCase())).toEqual({ source: "device", deviceId: DEVICE });
  });

  it("a job origin carries no device", () => {
    expect(jobOrigin("fiscal_filing")).toEqual({ source: "fiscal_filing", deviceId: null });
  });

  it("reads a stored pair back", () => {
    expect(readOrigin("device", DEVICE)).toEqual({ source: "device", deviceId: DEVICE });
    expect(readOrigin("dashboard", null)).toEqual({ source: "dashboard", deviceId: null });
  });

  it.each([
    ["system", null],
    ["device", null],
    ["dashboard", DEVICE],
  ])("refuses the stored pair (%s, %s)", (source, device) => {
    const caught = (() => {
      try {
        readOrigin(source, device);
      } catch (error) {
        return error;
      }
    })();
    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).code).toBe("origin.invalid");
    expect((caught as AppError).params).toEqual({ source, deviceId: device });
  });

  it("refuses a stored device that is not an id", () => {
    expect(() => readOrigin("device", "not-a-uuid")).toThrow(
      expect.objectContaining({
        code: "shared.invalid_id",
        params: { kind: "DeviceId", value: "not-a-uuid" },
      }),
    );
  });

  it("tells a sale origin from any other", () => {
    expect(isSaleOrigin(deviceOrigin(DEVICE))).toBe(true);
    expect(isSaleOrigin(jobOrigin("demo_seed"))).toBe(true);
    expect(isSaleOrigin(jobOrigin("readiness_test"))).toBe(true);
    expect(isSaleOrigin(jobOrigin("dashboard"))).toBe(true);
    expect(isSaleOrigin(jobOrigin("payment_check"))).toBe(false);
  });

  it("reads a stored sale pair back", () => {
    expect(readSaleOrigin("device", DEVICE)).toEqual({ source: "device", deviceId: DEVICE });
    expect(readSaleOrigin("readiness_test", null)).toEqual(jobOrigin("readiness_test"));
    expect(readSaleOrigin("dashboard", null)).toEqual({ source: "dashboard", deviceId: null });
    expect(readSaleOrigin("operator_script", null)).toEqual({
      source: "operator_script",
      deviceId: null,
    });
  });

  it.each([
    ["payment_check", null],
    ["dashboard", DEVICE],
    ["device", null],
  ])("refuses (%s, %s) as a sale's stored pair", (source, device) => {
    expect(() => readSaleOrigin(source, device)).toThrow(
      expect.objectContaining({ code: "origin.invalid", params: { source, deviceId: device } }),
    );
  });
});

describe("incident origins", () => {
  it("a backup origin carries no device", () => {
    expect(backupOrigin()).toEqual({ source: "backup", deviceId: null });
  });

  it("reads a stored backup pair back, and every other source as readOrigin does", () => {
    expect(readIncidentOrigin("backup", null)).toEqual({ source: "backup", deviceId: null });
    expect(readIncidentOrigin("device", DEVICE)).toEqual({ source: "device", deviceId: DEVICE });
    expect(readIncidentOrigin("operator_script", null)).toEqual(jobOrigin("operator_script"));
  });

  it.each([
    ["backup", DEVICE],
    ["system", null],
    ["device", null],
  ])("refuses (%s, %s) as an incident's stored pair", (source, device) => {
    expect(() => readIncidentOrigin(source, device)).toThrow(
      expect.objectContaining({ code: "origin.invalid", params: { source, deviceId: device } }),
    );
  });

  it("keeps backup out of every other table's origins", () => {
    expect(() => readOrigin("backup", null)).toThrow(
      expect.objectContaining({
        code: "origin.invalid",
        params: { source: "backup", deviceId: null },
      }),
    );
  });
});
