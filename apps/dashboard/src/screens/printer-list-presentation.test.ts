import { describe, expect, it, onTestFinished, vi } from "vitest";
import { render } from "lit";
import type { PagePrinterJobSummary, PrintAgentRow, Printer } from "../api/printing-api.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { useLocale } from "../testing/locale-setup.js";
import { kitchenAgent, officePrinter } from "../testing/printer-settings-fixture.js";
import {
  printerAttentionGroup,
  printerListRows,
  printerListStatus,
  printerStatusColumn,
  renderPrinterAttention,
  type PrinterTableRow,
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
] as const)("shows the elapsed time for %s", async (failure, label) => {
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
  document.body.append(target);
  onTestFinished(() => target.remove());
  render(printerStatusColumn().cell(row!, { ancestorOnly: false }), target);
  const detail = target.querySelector('[part~="printer-status-detail"]');
  expect(detail?.textContent?.trim()).toBe(`${label} ·`);
  const time = detail?.querySelector("wt-relative-time");
  await time?.updateComplete;
  expect(time?.shadowRoot?.querySelector("time")?.textContent).toBe("17 h 49 min ago");
  expect(time?.getAttribute("datetime")).toBe(new Date(2026, 11, 4, 18, 11).toISOString());
});

describe("while no print agent answers", () => {
  const printer: Printer = {
    id: "p1",
    name: "Bar",
    transport: "network_tcp",
    host: "10.0.0.9",
    port: 9100,
    localKey: null,
    pollId: null,
    paperWidth: "80mm",
    resolution: "180dpi",
    hasCashDrawer: false,
    portable: false,
    pickupRoles: [],
    holder: null,
    pendingJobs: 1,
    lastPrintAt: "2026-11-25T18:00:00Z",
    lastDeliveryFailure: null,
    lastDeliveryFailureAt: null,
    lastPrintAgentId: null,
    active: true,
  };
  const agent = (over: Partial<PrintAgentRow> = {}): PrintAgentRow => ({
    ...kitchenAgent,
    ...over,
  });
  const silent = [agent({ answering: false }), agent({ active: false, answering: true })];
  const rowOf = (over: Partial<Printer>, agents: PrintAgentRow[] | undefined) =>
    printerListRows([{ ...printer, ...over }], [], new Map(), [], true, agents)[0]!;
  function cellText(row: PrinterTableRow): { label: string; tone: string; detail: string } {
    const target = document.createElement("div");
    render(printerStatusColumn().cell(row, { ancestorOnly: false }), target);
    return {
      label: target.querySelector('[part~="printer-list-status"]')!.textContent!.trim(),
      tone: target.querySelector("dashboard-status-dot")!.getAttribute("tone")!,
      detail: target.querySelector('[part~="printer-status-detail"]')?.textContent?.trim() ?? "",
    };
  }

  it("says so in English", () => {
    expect(cellText(rowOf({}, silent))).toEqual({
      label: "Can’t be reached",
      tone: "danger",
      detail: `The print agent isn’t answering\u00a0· ${fill("printers.list_waiting", { count: "1" })}`,
    });
  });

  it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
    "says so in %s for a printer that worked and for one not used yet",
    (locale) => {
      setLocale(locale);
      const reason = t("printers.list_agent_silent");
      expect(reason === t("printers.list_agent_silent", "en-GB")).toBe(locale === "en-GB");
      const waiting = fill("printers.list_waiting", { count: "1" });
      for (const lastPrintAt of [printer.lastPrintAt, null])
        expect(cellText(rowOf({ lastPrintAt }, silent))).toEqual({
          label: t("printers.list_unreachable"),
          tone: "danger",
          detail: `${reason}\u00a0· ${waiting}`,
        });
    },
  );

  it.each(["2026-11-25T18:00:00Z", null])(
    "says so with nothing waiting for a printer last printed on at %s",
    (lastPrintAt) => {
      expect(cellText(rowOf({ lastPrintAt, pendingJobs: 0 }, silent))).toEqual({
        label: "Can’t be reached",
        tone: "danger",
        detail: "The print agent isn’t answering",
      });
    },
  );

  it.each([
    ["there is no agent", []],
    ["every agent is revoked", [agent({ active: false, answering: true })]],
  ])("says no agent can see the printer when %s", (_, agents) => {
    for (const over of [{}, { transport: "usb", localKey: "KEY-1" }] as const) {
      expect(cellText(rowOf({ ...over, pendingJobs: 0 }, agents))).toEqual({
        label: "Can’t be reached",
        tone: "danger",
        detail: "No print agent can see it",
      });
      expect(cellText(rowOf(over, agents)).detail).toBe(
        `No print agent can see it\u00a0· ${fill("printers.list_waiting", { count: "1" })}`,
      );
    }
  });

  it("counts the printer as needing attention and lists it with the unreachable ones", () => {
    const row = rowOf({}, silent);
    expect(printerAttentionGroup(row)).toBe(0);
    const target = document.createElement("div");
    render(renderPrinterAttention([row]), target);
    expect(target.textContent).toContain("1 printer needs attention.");
  });

  describe("an office printer", () => {
    const own = agent({ id: officePrinter.agentId! });
    const other = agent({ id: "a2", answering: true });
    const office = (
      agents: PrintAgentRow[],
      over: Partial<PagePrinterJobSummary> = {},
      row = officePrinter,
    ) =>
      cellText(
        printerListRows(
          [],
          [row],
          new Map([
            [
              row.id,
              {
                id: row.id,
                pendingJobs: 0,
                lastPrintAt: null,
                printerHold: null,
                lastDeliveryFailure: null,
                lastDeliveryFailureAt: null,
                ...over,
              },
            ],
          ]),
          [],
          true,
          agents,
        )[0]!,
      );
    const unreachable = (detail: string) => ({
      label: "Can’t be reached",
      tone: "danger",
      detail,
    });

    it("is judged by its own print agent, whether or not jobs wait", () => {
      const agents = [{ ...own, answering: false }, other];
      expect(office(agents)).toEqual(unreachable("The print agent isn’t answering"));
      expect(office(agents, { pendingJobs: 2 })).toEqual(
        unreachable(
          `The print agent isn’t answering\u00a0· ${fill("printers.list_waiting", { count: "2" })}`,
        ),
      );
      expect(
        office([
          { ...own, answering: true },
          { ...other, answering: false },
        ]).label,
      ).toBe("Not used yet");
    });

    it("has no agent to see it once its own is revoked or gone", () => {
      const reason = unreachable("No print agent can see it");
      expect(office([{ ...own, active: false }, other])).toEqual(reason);
      expect(office([other])).toEqual(reason);
      expect(office([other], {}, { ...officePrinter, agentId: null })).toEqual(reason);
    });

    it("keeps its hold while its agent is silent", () => {
      expect(office([{ ...own, answering: false }], { printerHold: "paper_out" }).label).toBe(
        t("printers.list_paper_out"),
      );
    });
  });

  it.each([
    ["an agent answers", {}, [...silent, agent({ id: "a2", answering: true })]],
    ["the agents are not read yet", {}, undefined],
    ["the printer fetches its own jobs", { transport: "cloud_poll" }, silent],
    ["it is the demo printer", { transport: "usb", localKey: "WAITRON-DEMO-PRINTER" }, silent],
  ] as const)("still says Working when %s", (_, over, agents) => {
    const row = rowOf(over, agents as PrintAgentRow[] | undefined);
    expect(cellText(row)).toMatchObject({ label: "Working", tone: "success" });
    expect(cellText(row).detail).toBe(
      row.pending ? fill("printers.list_waiting", { count: "1" }) : "",
    );
  });

  it.each([
    [{ active: false }, "Turned off"],
    [{ lastDeliveryFailure: "print_job.delivery_failed" }, "Print failed"],
  ] as const)("keeps the printer's own state %o as %s", (over, label) => {
    const text = cellText(rowOf(over, silent));
    expect(text.label).toBe(label);
    expect(text.detail).not.toContain("isn’t answering");
  });

  it.each(["usb", "bluetooth"] as const)(
    "blames the silent agent, not the %s printer it can't report, waiting or not",
    (transport) => {
      const local = { transport, localKey: "KEY-1" };
      const waiting = fill("printers.list_waiting", { count: "1" });
      const label = "Can’t be reached";
      expect(cellText(rowOf(local, silent))).toEqual({
        label,
        tone: "danger",
        detail: `The print agent isn’t answering\u00a0· ${waiting}`,
      });
      expect(cellText(rowOf(local, [agent({ answering: true })]))).toEqual({
        label,
        tone: "danger",
        detail: `No print agent can see it\u00a0· ${waiting}`,
      });
      expect(cellText(rowOf({ ...local, pendingJobs: 0 }, silent))).toEqual({
        label,
        tone: "danger",
        detail: "The print agent isn’t answering",
      });
    },
  );

  it("keeps a network printer's failed attempt while no agent answers", () => {
    const text = cellText(
      rowOf(
        {
          lastDeliveryFailure: "print_job.could_not_connect",
          lastDeliveryFailureAt: "2026-11-25T18:05:00Z",
        },
        silent,
      ),
    );
    expect(text.label).toBe("Can’t be reached");
    expect(text.detail).toContain(t("printers.list_last_failed").split("{time}")[0]!.trim());
    expect(text.detail).not.toContain("isn’t answering");
  });
});
