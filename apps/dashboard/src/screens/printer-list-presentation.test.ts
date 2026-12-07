import { describe, expect, it, onTestFinished, vi } from "vitest";
import { render } from "lit";
import { useLocale } from "../testing/locale-setup.js";
import {
  printerListRows,
  printerListStatus,
  printerStatusColumn,
} from "./printer-list-presentation.js";

useLocale("en-GB");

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

it.each([
  ["print_job.delivery_failed", "Last print failed"],
  ["print_job.connection_refused", "Last try failed"],
] as const)("gives an earlier day for %s", (failure, label) => {
  vi.setSystemTime(new Date(2026, 11, 5, 12));
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const [row] = printerListRows(
    [],
    [
      {
        id: "office",
        name: "Back office",
        active: true,
        host: "10.0.0.9",
        port: 631,
        resourcePath: "/ipp/print",
        documentFormat: "application/pdf",
        supportedFormats: ["application/pdf"],
        media: "iso_a4_210x297mm",
        resolutionDpi: 300,
        agentId: "a1",
        agentName: "Box",
      },
    ],
    new Map([
      [
        "office",
        {
          id: "office",
          pendingJobs: 0,
          lastPrintAt: null,
          printerHold: null,
          lastDeliveryFailure: failure,
          lastDeliveryFailureAt: new Date(2026, 11, 4, 18, 11).toISOString(),
        },
      ],
    ]),
    [],
    true,
  );
  const target = document.createElement("div");
  render(printerStatusColumn().cell(row!, { ancestorOnly: false }), target);
  expect(target.querySelector('[part~="printer-status-detail"]')?.textContent?.trim()).toBe(
    `${label} · Yesterday 18:11`,
  );
});
