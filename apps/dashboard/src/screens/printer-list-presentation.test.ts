import { describe, expect, it } from "vitest";
import { printerListStatus } from "./printer-list-presentation.js";

const ready = { active: true, transport: "network_tcp", seenNow: true } as const;

describe("printer list status", () => {
  it.each([
    ["print_job.could_not_connect", "unreachable"],
    ["print_job.connection_refused", "unreachable"],
    ["print_job.stopped_answering", "unreachable"],
    ["print_job.delivery_failed", "failed"],
  ] as const)("shows %s on a first failure and after a previous success", (failure, status) => {
    expect(printerListStatus({ ...ready, lastDeliveryFailure: failure })).toBe(status);
    expect(
      printerListStatus({
        ...ready,
        lastDeliveryFailure: failure,
        lastPrintAt: "2026-11-25T18:00:00Z",
      }),
    ).toBe(status);
  });

  it("puts disabled and missing printers before a hold or a failed attempt", () => {
    const held = {
      ...ready,
      printerHold: "paper_out",
      lastDeliveryFailure: "print_job.delivery_failed",
    } as const;
    expect(printerListStatus({ ...held, active: false })).toBe("off");
    expect(printerListStatus({ ...held, transport: "usb", seenNow: false })).toBe("unreachable");
    expect(
      printerListStatus({ ...held, lastDeliveryFailure: "print_job.connection_refused" }),
    ).toBe("unreachable");
    expect(printerListStatus(held)).toBe("paper_out");
  });

  it("distinguishes a printer that has worked from one with no attempts", () => {
    expect(printerListStatus(ready)).toBe("unused");
    expect(printerListStatus({ ...ready, lastPrintAt: "2026-11-25T18:00:00Z" })).toBe("working");
  });

  it("allows the demo printer without a USB report and refuses the same state on a physical printer", () => {
    const local = { ...ready, transport: "usb", seenNow: false } as const;
    expect(printerListStatus({ ...local, localKey: "WAITRON-DEMO-PRINTER" })).toBe("unused");
    expect(printerListStatus({ ...local, localKey: "USB-123" })).toBe("unreachable");
  });
});
