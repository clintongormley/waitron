import { EMPTY_REQUIRED } from "@waitron/ui";
import { useLocale } from "../testing/locale-setup.js";
import { expect, afterEach, describe, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseOption as pickOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  openDetailsEdit,
  detailsEditButton,
  detailsEditTest,
  readPanels,
} from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type { WtRowActions } from "@waitron/ui";
import { SCAN_LISTEN_MS, SCAN_POLL_MS } from "./printers-screen.js";
import type { PrintersScreen } from "./printers-screen.js";
import type { DashboardApi } from "../api/client.js";
import type {
  DiscoveredPrinter,
  OfficePrinterReport,
  PagePrinterRow,
  PageTestPage,
  PrintAgentRow,
  PrintJobRow,
  Printer,
  PrinterProfileOffer,
} from "../api/printing-api.js";
import type { JoinRequestRow } from "../api/devices-api.js";

useLocale("es-ES");

const agents: PrintAgentRow[] = [
  {
    id: "a1",
    name: "Kitchen agent",
    active: true,
    host: null,
    nodeId: null,
    onThisBox: false,
    spare: null,
    bluetooth: null,
    lastSeenAt: "2026-08-25T14:30:00.000Z",
    answering: true,
    setupUrl: null,
    enrolledAt: "2026-08-20T09:00:00.000Z",
  },
  {
    id: "a2",
    name: "Bar agent",
    active: false,
    host: null,
    nodeId: "n1",
    onThisBox: true,
    spare: null,
    bluetooth: null,
    lastSeenAt: null,
    answering: false,
    setupUrl: null,
    enrolledAt: "2026-08-19T09:00:00.000Z",
  },
];

const printers: Printer[] = [
  {
    id: "p1",
    name: "Kitchen",
    transport: "network_tcp",
    host: "10.0.0.9",
    port: 9100,
    localKey: null,
    pollId: null,
    paperWidth: "80mm",
    resolution: "180dpi",
    hasCashDrawer: false,
    portable: false,
    pickupRoles: ["receipt", "payment_slip"],
    holder: null,
    pendingJobs: 0,
    lastPrintAt: null,
    lastDeliveryFailure: null,
    lastDeliveryFailureAt: null,
    lastPrintAgentId: null,
    active: true,
  },
  {
    id: "p2",
    name: "Cloud",
    transport: "cloud_poll",
    host: null,
    port: null,
    localKey: null,
    pollId: "poll-1",
    paperWidth: "80mm",
    resolution: "180dpi",
    hasCashDrawer: false,
    portable: false,
    pickupRoles: ["receipt", "payment_slip"],
    holder: null,
    pendingJobs: 0,
    lastPrintAt: null,
    lastDeliveryFailure: null,
    lastDeliveryFailureAt: null,
    lastPrintAgentId: null,
    active: false,
  },
  {
    id: "p3",
    name: "Bar USB",
    transport: "usb",
    host: null,
    port: null,
    localKey: "SN-2",
    pollId: null,
    paperWidth: "80mm",
    resolution: "180dpi",
    hasCashDrawer: false,
    portable: false,
    pickupRoles: ["receipt", "payment_slip"],
    holder: null,
    pendingJobs: 0,
    lastPrintAt: null,
    lastDeliveryFailure: null,
    lastDeliveryFailureAt: null,
    lastPrintAgentId: null,
    active: false,
  },
];

const jobs: PrintJobRow[] = [
  {
    id: "j1",
    printerId: "p1",
    printerName: "Kitchen",
    status: "failed",
    canResend: true,
    attempts: 2,
    lastError: "printer offline",
    createdAt: "2026-08-25T14:00:00.000Z",
    deliveredAt: null,
    reprintRule: "own",
    reprintPrinterIds: [],
    stuck: false,
  },
];

const printerProfiles: PrinterProfileOffer[] = [
  {
    printerId: "p1",
    profileId: "dp1",
    profileName: "Waiters",
    pagePrinterId: null,
    roles: ["receipt"],
    departmentId: null,
    departmentName: null,
  },
  {
    printerId: "p2",
    profileId: "dp1",
    profileName: "Waiters",
    pagePrinterId: null,
    roles: ["receipt"],
    departmentId: null,
    departmentName: null,
  },
  {
    printerId: "p1",
    profileId: "dp2",
    profileName: "Counter",
    pagePrinterId: null,
    roles: ["receipt"],
    departmentId: null,
    departmentName: null,
  },
];

// An unregistered USB device, a disabled registration offered for adding again, and an office printer.
const discovered = [
  {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "usb",
    localKey: "SN-1",
    make: "Epson",
    model: "TM-T20",
    name: "EPSON TM-T20",
    seenNow: true,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2026-08-25T14:30:00.000Z",
  },
  {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "usb",
    localKey: "SN-2",
    make: "Star",
    model: "TSP143",
    name: null,
    seenNow: true,
    alreadyRegistered: true,
    printerId: "p3",
    lastSeenAt: "2026-08-25T14:30:00.000Z",
  },
  {
    // An office printer: its muted row and explanation replace the Add action, so axe checks their contrast.
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "network_tcp",
    host: "10.0.0.56",
    port: 9100,
    name: "HP LaserJet",
    pagePrinter: true,
    seenNow: false,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2026-08-25T14:30:00.000Z",
  },
];

const pending: JoinRequestRow[] = [
  { id: "j1", kind: "print_agent", label: "kitchen-pi", createdAt: "2026-09-08T10:02:00.000Z" },
];
const CHOICES = ["12", "47", "83"];

const unset = {
  receiptPrinterId: null,
  invoicePrinterId: null,
  revision: 0,
  departmentReceipts: [],
};

function stubApi(pairingOpen = false, overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listAgents: vi.fn().mockResolvedValue(agents),
    listPrinters: vi.fn().mockResolvedValue(printers),
    listRecentJobs: vi.fn().mockResolvedValue(jobs),
    revokeAgent: vi.fn().mockResolvedValue(undefined),
    pairingMode: vi.fn().mockResolvedValue({
      open: pairingOpen,
      openUntil: pairingOpen ? "2026-09-08T10:20:00.000Z" : null,
      deviceAddress: "https://waitron.local",
    }),
    takePairingHold: vi
      .fn()
      .mockResolvedValue({ holdId: "h1", openUntil: "2026-09-08T10:20:00.000Z" }),
    renewPairingHold: vi.fn().mockResolvedValue({ openUntil: "2026-09-08T10:20:00.000Z" }),
    releasePairingHold: vi.fn().mockResolvedValue(undefined),
    joinRequests: vi.fn().mockResolvedValue(pending),
    joinChallenge: vi.fn().mockResolvedValue({ choices: CHOICES }),
    denyJoinRequest: vi.fn().mockResolvedValue(undefined),
    acceptPrintAgentJoinRequest: vi.fn().mockResolvedValue(undefined),
    createPrinter: vi.fn().mockResolvedValue({ id: "p9" }),
    updatePrinter: vi.fn().mockResolvedValue(undefined),
    testPrinterDrawer: vi.fn().mockResolvedValue({ jobId: "drawer-test" }),
    testPrint: vi.fn().mockResolvedValue({ jobId: "j9", calibrationLocale: "es-ES" }),
    startPrinterDiscovery: vi.fn().mockResolvedValue({ discoveryUntil: Date.now() + 60_000 }),
    renewPrinterDiscovery: vi.fn().mockResolvedValue({ discoveryUntil: Date.now() + 180_000 }),
    listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
    listPagePrinterSummaries: async () => [],
    listPagePrinters: vi.fn().mockResolvedValue([]),
    listPrinterProfiles: vi.fn().mockResolvedValue(printerProfiles),
    listPrinterStationNames: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as DashboardApi;
}

async function settleTree(root: ShadowRoot | HTMLElement): Promise<void> {
  for (const node of root.querySelectorAll<HTMLElement>("*")) {
    if ("updateComplete" in node)
      await (node as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    if (node.shadowRoot) await settleTree(node.shadowRoot);
  }
}
async function flush(el: PrintersScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  await settleTree(el.shadowRoot!);
}
function deepQuery(root: ShadowRoot | HTMLElement, sel: string): HTMLElement | null {
  const found = root.querySelector<HTMLElement>(sel);
  if (found) return found;
  for (const node of root.querySelectorAll<HTMLElement>("*")) {
    if (node.shadowRoot) {
      const nested = deepQuery(node.shadowRoot, sel);
      if (nested) return nested;
    }
  }
  return null;
}
const q = (el: PrintersScreen, sel: string) => deepQuery(el.shadowRoot!, sel);
function printerRowLink(el: PrintersScreen, id: string): HTMLElement {
  return q(el, `[data-test="printer-row-${id}"]`)!
    .closest("tr")!
    .querySelector<HTMLElement>(".row-activate")!;
}

async function chooseOption(el: PrintersScreen, name: string, value: string): Promise<void> {
  await pickOption(q(el, `wt-combobox[name="${name}"]`)!, value);
  await flush(el);
}
async function openPrinter(el: PrintersScreen, id = "p1"): Promise<void> {
  printerRowLink(el, id).click();
  await flush(el);
}
async function openCalibration(el: PrintersScreen): Promise<void> {
  const details = q(el, "[data-test=printer-details-modal]")!;
  const closed = new Promise((resolve) =>
    details.addEventListener("wt-close", resolve, { once: true }),
  );
  q(el, "[data-test=calibrate-printer-details]")!.click();
  await closed;
  await flush(el);
}

function calibrationDialog(el: PrintersScreen): Element {
  return q(el, '[data-test="edit-printer-modal"]')!;
}
async function openDiscovery(el: PrintersScreen): Promise<void> {
  q(el, "[data-test=open-add-printer]")!.click();
  await flush(el);
}

afterEach(cleanupWidgets);
afterEach(() => {
  sessionStorage.removeItem("waitron.printers.table");
  localStorage.removeItem("waitron.printers.table:columns");
});

// A printer-like device waiting to be paired, a device that does not look like a printer, and a
// switched-off Bluetooth printer its agent reports paired.
const bluetooth: DiscoveredPrinter[] = [
  {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "bluetooth",
    localKey: "00:11:22:33:44:55",
    name: "Bar printer",
    printerLike: true,
    seenNow: true,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2026-08-25T14:30:00.000Z",
  },
  {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "bluetooth",
    localKey: "66:77:88:99:AA:BB",
    name: "Headphones",
    seenNow: true,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2026-08-25T14:30:00.000Z",
  },
  {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "bluetooth",
    localKey: "22:22:22:22:22:22",
    name: "Old bar printer",
    printerLike: true,
    paired: true,
    seenNow: false,
    alreadyRegistered: true,
    printerId: "p4",
    lastSeenAt: "2026-08-25T14:30:00.000Z",
  },
];
const bluetoothPrinter: Printer = {
  ...printers[2]!,
  id: "p4",
  name: "Old bar printer",
  transport: "bluetooth",
  localKey: "22:22:22:22:22:22",
  active: false,
};
function bluetoothApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return stubApi(false, {
    listPrinters: vi.fn().mockResolvedValue([...printers, bluetoothPrinter]),
    listDiscoveredPrinters: vi.fn().mockResolvedValue(bluetooth),
    pairBluetooth: vi.fn().mockResolvedValue({
      command: {
        id: "c1",
        kind: "pair",
        address: "00:11:22:33:44:55",
        state: "pending",
        expiresInMs: 120_000,
      },
    }),
    ...overrides,
  });
}

it("moves keyboard focus to Print queue after following the waiting jobs control", async () => {
  history.replaceState(null, "", "/printers/view/printers");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(false, {
      listPrinters: vi.fn().mockResolvedValue([{ ...printers[0], pendingJobs: 1 }]),
    }),
  });
  await flush(el);
  await openPrinter(el);
  const see = q(el, "[data-test=see-waiting-print-jobs]");
  expect(see).not.toBeNull();
  see!.focus();
  await userEvent.keyboard("{Enter}");
  const tabs = q(el, "wt-tabs")!.shadowRoot!;
  await expect.poll(() => tabs.activeElement?.getAttribute("data-key")).toBe("queue");
  expect(tabs.activeElement?.getAttribute("aria-selected")).toBe("true");
});

describe.each(["light", "dark"] as const)("printers-screen a11y (%s theme)", (theme) => {
  it.each(["en", "es-ES"] as const)(
    "keeps the phone agent action accessible in %s",
    async (locale) => {
      const before = currentLocale();
      await page.viewport(390, 844);
      try {
        setLocale(locale);
        const { el, host } = await mountWidget<PrintersScreen>(
          "dashboard-printers-screen",
          { api: stubApi() },
          theme,
        );
        host.style.width = "310px";
        await flush(el);
        q(el, "wt-tabs")!
          .shadowRoot!.querySelector<HTMLButtonElement>('[data-key="agents"]')!
          .click();
        await flush(el);
        expect(q(el, "[data-test=open-add-agent]")!.checkVisibility()).toBe(true);
        await expectNoA11yViolations(host);
      } finally {
        setLocale(before);
        await page.viewport(1280, 900);
      }
    },
  );

  it.each([390, 1280])(
    "keeps the failed printer’s queue link accessible at %ipx",
    async (width) => {
      await page.viewport(width, 900);
      const failed = {
        ...printers[0],
        pendingJobs: 3,
        lastDeliveryFailure: "print_job.connection_refused",
        lastDeliveryFailureAt: "2026-08-25T13:00:00.000Z",
      };
      const api = stubApi(false, {
        listPrinters: vi.fn().mockResolvedValue([failed]),
        listPrinterProfiles: vi.fn().mockResolvedValue([]),
        listPrinterStationNames: vi
          .fn()
          .mockResolvedValue([{ printerId: "p1", stationId: "s1", stationName: "Grill" }]),
      });
      const { el, host } = await mountWidget<PrintersScreen>(
        "dashboard-printers-screen",
        { api, canOpen: () => true },
        theme,
      );
      await flush(el);
      q(el, "wt-tabs")!
        .shadowRoot!.querySelector<HTMLButtonElement>('[data-key="printers"]')!
        .click();
      await flush(el);
      printerRowLink(el, "p1").click();
      await flush(el);
      expect(q(el, "[data-test=printer-status]")!.checkVisibility()).toBe(true);
      expect(el.scrollWidth).toBeLessThanOrEqual(width);
      const summary = q(el, "[data-test=printer-section-status]")!;
      const body = q(el, "[data-test=printer-details-body]")!;
      expect
        .soft(summary.getBoundingClientRect().right)
        .toBeCloseTo(body.getBoundingClientRect().right, 0);
      const link = q(el, "[data-test=see-waiting-print-jobs]")!.shadowRoot!.querySelector(
        "button",
      )!;
      expect.soft(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      const paragraph = summary.querySelector("p")!;
      const count = q(el, "[data-test=see-waiting-print-jobs]")!;
      expect(count.textContent?.trim()).toBe(fill("printers.summary_waiting", { count: "3" }));
      const line = document.createRange();
      line.selectNodeContents(paragraph);
      line.setEndBefore(count);
      const lastLine = [...line.getClientRects()].filter((rect) => rect.width > 0).at(-1)!;
      const linkText = document.createRange();
      linkText.selectNodeContents(count);
      expect.soft(linkText.getBoundingClientRect().top - lastLine.top).toBeLessThan(24);
      const tickets = q(el, "[data-test=printer-used-by-stations]")!;
      const noTills = q(el, "[data-test=printer-prints-receipt]")!;
      line.selectNodeContents(tickets.previousElementSibling!);
      const lastTicketsLine = [...line.getClientRects()].filter((rect) => rect.width > 0).at(-1)!;
      line.selectNodeContents(noTills.previousElementSibling!);
      const nextLabelLine = [...line.getClientRects()].find((rect) => rect.width > 0)!;
      expect.soft(nextLabelLine.top - lastTicketsLine.top).toBeLessThan(30);
      expect
        .soft(tickets.querySelector("a")!.getBoundingClientRect().height)
        .toBeGreaterThanOrEqual(44);
      await expectNoA11yViolations(host);
      await page.screenshot();
      await page.viewport(1280, 900);
    },
  );
  it.each([390, 1280])(
    "renders the agents, printers and jobs lists accessibly at %ipx",
    async (width) => {
      await page.viewport(width, 900);
      const { el, host } = await mountWidget<PrintersScreen>(
        "dashboard-printers-screen",
        { api: stubApi() },
        theme,
      );
      await flush(el);
      for (const [tab, list] of [
        ["queue", "jobs"],
        ["printers", "printers"],
        ["agents", "agents"],
      ]) {
        q(el, "wt-tabs")!
          .shadowRoot!.querySelector<HTMLButtonElement>(`[data-key="${tab}"]`)!
          .click();
        await flush(el);
        const table = q(el, `[data-test=${list}-table]`)!;
        await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
        await expectNoA11yViolations(host);
      }
      await page.viewport(1280, 900);
    },
  );

  it.each([390, 1280])(
    "renders a portable printer's holder and its QR label accessibly at %ipx",
    async (width) => {
      await page.viewport(width, 900);
      const printers = await stubApi().listPrinters();
      const portable = {
        ...printers[0]!,
        portable: true,
        holder: { deviceId: "d7", deviceName: "Mobile 2", personName: "Ana" },
      };
      const { el, host } = await mountWidget<PrintersScreen>(
        "dashboard-printers-screen",
        { api: stubApi(false, { listPrinters: vi.fn().mockResolvedValue([portable]) }) },
        theme,
      );
      await flush(el);
      q(el, "wt-tabs")!
        .shadowRoot!.querySelector<HTMLButtonElement>('[data-key="printers"]')!
        .click();
      await flush(el);
      await openPrinter(el, portable.id);
      await flush(el);
      expect(q(el, "[data-test=printer-holder]")).not.toBeNull();
      await expectNoA11yViolations(host);
      q(el, "[data-test=printer-details-close]")!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=printer-status]")).toBeNull());
      q(el, `[data-test="qr-label-${portable.id}"]`)!.click();
      await flush(el);
      await vi.waitFor(() => expect(q(el, "[data-test=equipment-label-qr]")).not.toBeNull());
      await flush(el);
      expect(el.scrollWidth).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await page.viewport(1280, 900);
    },
  );

  it("renders the agent Delete confirmation accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    q(el, "[data-test=revoke-agent-a1]")!.click();
    await flush(el);
    expect(q(el, "[data-test=delete-agent-modal]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders the open pairing window accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: stubApi(true) },
      theme,
    );
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders a lapsed hold's notice and Start again accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api: stubApi(false, {
          renewPairingHold: vi.fn().mockRejectedValue({ code: "device.pairing_hold_lapsed" }),
        }),
      },
      theme,
    );
    await flush(el);
    vi.useFakeTimers();
    try {
      q(el, "[data-test=open-add-agent]")!.click();
      await vi.advanceTimersByTimeAsync(60_000);
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
    expect(q(el, "[data-test=hold-lapsed]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders the accept dialog and its three numbers accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: stubApi(true) },
      theme,
    );
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    // Open the waiting row so the modal dialog and its three number buttons are in the a11y tree.
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders all discovered printers accessibly in the add modal", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    const table = q(el, "#printers-table")!.shadowRoot!;
    await userEvent.click(table.querySelector(".columns-trigger")!);
    await userEvent.click(table.querySelector('input[data-column="agent"]')!.closest("label")!);
    await userEvent.keyboard("{Escape}");
    await flush(el);
    expect(q(el, "[data-test=printer-last-seen-p3]")).not.toBeNull();
    await openDiscovery(el);
    expect(q(el, "[data-test='register-a1:SN-1']")).toBeTruthy();
    expect(q(el, "[data-test='discovered-row-a1:SN-2']")).not.toBeNull();
    expect(q(el, "[data-test='register-a1:SN-2']")!.textContent).toContain(t("action.add"));
    expect(q(el, "[data-test='page-printer-a1:10.0.0.56:9100']")).not.toBeNull();
    expect(q(el, "[data-test=new-transport]")).toBeNull();
    await expectNoA11yViolations(host);
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    expect((q(el, "[data-test=probe-host]") as unknown as { invalid: boolean }).invalid).toBe(true);
    await expectNoA11yViolations(host);
  });
  it("renders each office printer row and the add dialog with its messages accessibly", async () => {
    const queue = { port: 631, resourcePath: "/ipp/print" };
    const printable: OfficePrinterReport = {
      ...queue,
      printable: true,
      documentFormat: "application/pdf",
      media: "iso_a4_210x297mm",
      resolutionDpi: 600,
      supportedFormats: ["application/pdf"],
    };
    const office = (host: string, overrides: Partial<DiscoveredPrinter> = {}) =>
      ({
        agentId: "a1",
        agentName: "Kitchen agent",
        transport: "network_tcp",
        host,
        port: 9100,
        name: "HP LaserJet",
        pagePrinter: true,
        office: printable,
        seenNow: false,
        alreadyRegistered: false,
        printerId: null,
        lastSeenAt: "2026-08-25T14:30:00.000Z",
        ...overrides,
      }) as DiscoveredPrinter;
    const row = (host: string, overrides: Partial<PagePrinterRow> = {}): PagePrinterRow => ({
      id: `pp-${host}`,
      name: "Office",
      host,
      ...queue,
      documentFormat: "application/pdf",
      supportedFormats: ["application/pdf"],
      media: "iso_a4_210x297mm",
      resolutionDpi: 600,
      active: true,
      agentId: "a1",
      agentName: "Kitchen agent",
      ...overrides,
    });
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api: stubApi(false, {
          listDiscoveredPrinters: vi.fn().mockResolvedValue([
            office("10.0.0.61"),
            office("10.0.0.62"),
            office("10.0.0.63", { agentId: "a2", agentName: "Bar agent" }),
            office("10.0.0.64"),
            office("10.0.0.65", {
              office: {
                ...queue,
                printable: false,
                reason: "unsupported_raster",
                supportedFormats: [],
              },
            }),
          ]),
          listPagePrinterSummaries: async () => [],
          listPagePrinters: vi
            .fn()
            .mockResolvedValue([
              row("10.0.0.62", { agentId: null, agentName: null }),
              row("10.0.0.63"),
            ]),
          registerPagePrinter: vi.fn().mockRejectedValue({ code: "page_printer.not_found" }),
        }),
      },
      theme,
    );
    await flush(el);
    await openDiscovery(el);
    q(el, "[data-test='repoint-page-printer-a2:10.0.0.63:9100']")!.click();
    await flush(el);
    expect(q(el, "[data-test='repoint-page-printer-a1:10.0.0.62:9100']")).not.toBeNull();
    const footer = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
      "[data-test=new-printer-modal] > wt-form-actions[slot=footer]",
    )!;
    const refusal = (await formMessageOf(footer))!.textContent;
    expect(refusal).toContain("HP LaserJet");
    expect(refusal).toContain(codeMessage("page_printer.not_found"));
    expect(q(el, "[data-test='add-page-printer-a1:10.0.0.64:9100']")).not.toBeNull();
    expect(q(el, "[data-test='page-printer-a1:10.0.0.65:9100']")).not.toBeNull();
    await expectNoA11yViolations(host);
    q(el, "[data-test='add-page-printer-a1:10.0.0.61:9100']")!.click();
    await flush(el);
    await expectNoA11yViolations(host);
    q(el, "[data-test=page-printer-add-modal] wt-input[name=name]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: " " }, bubbles: true, composed: true }),
    );
    await flush(el);
    expect(q(el, "[data-test=confirm-add-page-printer]")).toHaveProperty("disabled", false);
    q(el, "[data-test=confirm-add-page-printer]")!.click();
    await flush(el);
    expect(q(el, "[data-test=confirm-add-page-printer]")).toHaveProperty("disabled", true);
    expect(
      (
        q(el, "[data-test=page-printer-add-modal] wt-input[name=name]") as unknown as {
          invalid: boolean;
        }
      ).invalid,
    ).toBe(true);
    await expectNoA11yViolations(host);
    q(el, "[data-test=page-printer-add-modal] wt-input[name=name]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Office" }, bubbles: true, composed: true }),
    );
    await flush(el);
    q(el, "[data-test=confirm-add-page-printer]")!.click();
    await flush(el);
    expect(q(el, "[data-test=page-printer-add-modal]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders printer editing accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await openPrinter(el);
    openDetailsEdit(el);
    await flush(el);
    await expectNoA11yViolations(host);
    const portable = q(el, "[name=printer-portable]")!.shadowRoot!.querySelector("input")!;
    await userEvent.click(portable);
    await vi.waitFor(() => expect(q(el, "[name=printer-pickup-roles]")).not.toBeNull());
    await expectNoA11yViolations(host);
  });
  it("renders Prints, its links and its empty state accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api: stubApi(false, {
          listPrinterProfiles: vi.fn().mockResolvedValue([
            {
              printerId: "p1",
              profileId: "dp1",
              profileName: "Waiters",
              pagePrinterId: null,
              roles: ["receipt", "payment_slip", "cash_drawer", "invoice"],
              departmentId: "d1",
              departmentName: "Dining room",
            },
          ]),
          listPrinterStationNames: vi
            .fn()
            .mockResolvedValue([{ printerId: "p1", stationId: "s1", stationName: "Grill" }]),
          getVenuePrinters: async () => unset,
        }),
        canOpen: () => true,
        canChangeProfiles: true,
        canManage: true,
      },
      theme,
    );
    await flush(el);
    await openPrinter(el);
    expect(q(el, "[data-test=printer-section-used-by]")!.querySelectorAll("a")).toHaveLength(9);
    await expectNoA11yViolations(host);
    cleanupWidgets();
    const empty = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api: stubApi(false, {
          listPrinterProfiles: vi.fn().mockResolvedValue([]),
          getVenuePrinters: async () => unset,
        }),
        canManage: true,
      },
      theme,
    );
    await flush(empty.el);
    await openPrinter(empty.el);
    expect(q(empty.el, "[data-test=printer-used-by-nothing]")).not.toBeNull();
    await expectNoA11yViolations(empty.host);
  });
  it.each([
    ["en", 1280],
    ["en", 390],
    ["es-ES", 1280],
    ["es-ES", 390],
  ] as const)("keeps printer details readable in %s at %ipx", async (locale, width) => {
    const before = currentLocale();
    await page.viewport(width, 900);
    setLocale(locale);
    try {
      const { el, host } = await mountWidget<PrintersScreen>(
        "dashboard-printers-screen",
        { api: stubApi() },
        theme,
      );
      await flush(el);
      await openPrinter(el);
      expect(el.scrollWidth).toBeLessThanOrEqual(width);
      expect(
        (q(el, "[data-test=printer-details-modal]") as (HTMLElement & { open: boolean }) | null)
          ?.open,
      ).toBe(true);
      expect(q(el, "[data-test=printer-section-status]")).not.toBeNull();
      expect(q(el, "[data-test=printer-section-connection]")).not.toBeNull();
      expect(q(el, "[data-test=printer-section-calibration]")).not.toBeNull();
      expect(detailsEditButton(el, "edit")!.getBoundingClientRect().right).toBeLessThanOrEqual(
        q(el, "[data-test=printer-details-modal]")!
          .shadowRoot!.querySelector("dialog")!
          .getBoundingClientRect().right,
      );
      await expectNoA11yViolations(host);
      await page.screenshot({
        path: `__screenshots__/printer-details-${theme}-${locale}-${width}.png`,
      });
    } finally {
      setLocale(before);
      await page.viewport(1280, 900);
    }
  });
  it.each([
    ["en-GB", 390],
    ["en-GB", 1280],
    ["es-ES", 390],
    ["es-ES", 1280],
  ] as const)("pick-up roles render and change accessibly in %s at %ipx", async (locale, width) => {
    const before = currentLocale();
    setLocale(locale);
    await page.viewport(width, 900);
    try {
      const { el } = await mountWidget<PrintersScreen>(
        "dashboard-printers-screen",
        { api: stubApi() },
        theme,
      );
      await flush(el);
      await openPrinter(el);
      await openCalibration(el);
      q(el, "[data-test=calibration-next]")!.click();
      await flush(el);
      q(el, "[data-test=calibration-next]")!.click();
      await flush(el);
      q(el, '[name="printer-portable"]')!
        .shadowRoot!.querySelector<HTMLButtonElement>("[value=yes]")!
        .click();
      await flush(el);
      const field = q(el, '[name="printer-pickup-roles"]')! as HTMLElementTagNameMap["wt-combobox"];
      await field.updateComplete;
      expect(field.values).toEqual(["receipt", "payment_slip"]);
      expect(field.label).toBe(t("printers.pickup_roles"));
      expect(field.shadowRoot!.querySelector('[part="value"]')!.textContent!.trim()).toBe(
        t("printers.pickup_both"),
      );
      const rect = field.getBoundingClientRect();
      const modal = q(el, '[data-test="edit-printer-modal"]')!
        .shadowRoot!.querySelector("dialog")!
        .getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(modal.left);
      expect(rect.right).toBeLessThanOrEqual(modal.right);
      await expectNoA11yViolations(calibrationDialog(el));
      await userEvent.click(field.shadowRoot!.querySelector<HTMLButtonElement>("button.trigger")!);
      await flush(el);
      expect(field.shadowRoot!.querySelector<HTMLInputElement>("input.search")!.placeholder).toBe(
        locale === "en-GB" ? "Search" : "Buscar",
      );
      const receipt = [...field.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (row) => row.textContent!.trim() === t("devices.receipt_printer_now"),
      )!;
      expect(receipt).not.toBeNull();
      await userEvent.click(receipt);
      await flush(el);
      expect(field.values).toEqual(["payment_slip"]);
      await expectNoA11yViolations(calibrationDialog(el));
      const slip = [...field.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (row) => row.textContent!.trim() === t("devices.slip_printer_now"),
      )!;
      await userEvent.click(slip);
      await flush(el);
      expect(field.values).toEqual([]);
      await expectNoA11yViolations(calibrationDialog(el));
    } finally {
      setLocale(before);
      await page.viewport(1280, 900);
    }
  });

  it("renders each calibration step and the drawer result accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await openPrinter(el);
    await openCalibration(el);
    await expectNoA11yViolations(host);
    q(el, "[data-test=calibration-measurement]")!
      .shadowRoot!.querySelector<HTMLButtonElement>("button")!
      .click();
    await flush(el);
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    await chooseOption(el, "printer-ruler-number", "576");
    expect(q(el, "[data-test=ruler-disagrees]")).not.toBeNull();
    await expectNoA11yViolations(host);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    await expectNoA11yViolations(host);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, '[name="printer-cash-drawer"]')!
      .shadowRoot!.querySelector<HTMLButtonElement>("[value=yes]")!
      .click();
    await flush(el);
    q(el, "[data-test=test-printer-drawer]")!.click();
    await flush(el);
    q(el, '[name="printer-drawer-result"]')!
      .shadowRoot!.querySelector<HTMLButtonElement>("[value=closed]")!
      .click();
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("keeps setup forms inside desktop and phone dialogs", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: stubApi() },
      theme,
    );
    // Exercise scrolled content at the footer boundary with an explicit font.
    host.style.setProperty("--wt-font-family", "Arial, sans-serif");
    await flush(el);
    try {
      for (const width of [1280, 390]) {
        await page.viewport(width, 844);
        expect(window.innerWidth).toBe(width);
        await openDiscovery(el);
        const address = q(el, '[data-test="probe-host"]')!.getBoundingClientRect();
        const port = q(el, '[data-test="probe-port"]')!.getBoundingClientRect();
        const connect = q(el, '[data-test="probe-printer"]')!.getBoundingClientRect();
        if (width === 1280) {
          expect(Math.abs(address.bottom - port.bottom)).toBeLessThan(2);
          expect(Math.abs(port.bottom - connect.bottom)).toBeLessThan(2);
        }
        await expectNoA11yViolations(host);
        q(el, '[data-test="register-a1:SN-1"]')!.click();
        await flush(el);
        await expectNoA11yViolations(host);
        const closed = new Promise((resolve) =>
          q(el, "[data-test=name-printer-modal]")!.addEventListener("wt-close", resolve, {
            once: true,
          }),
        );
        q(el, '[data-test="cancel-printer-name"]')!.click();
        await closed;
        await flush(el);
        await vi.waitFor(() => expect(q(el, '[data-test="name-printer-modal"]')).toBeNull());
        q(el, '[data-test="cancel-new-printer"]')!.click();
        await flush(el);
        await openPrinter(el);
        await openCalibration(el);
        const assertInsideDialog = (names: string[]) => {
          const dialog = q(el, '[data-test="edit-printer-modal"]')!
            .shadowRoot!.querySelector("dialog")!
            .getBoundingClientRect();
          for (const name of names) {
            const field = q(el, `[name="${name}"]`)!.getBoundingClientRect();
            expect(field.width).toBeGreaterThan(0);
            expect(field.right).toBeLessThan(dialog.right);
            expect(field.left).toBeGreaterThanOrEqual(dialog.left);
          }
        };
        assertInsideDialog(["printer-paper-width", "printer-resolution"]);
        q(el, "[data-test=calibration-measurement]")!
          .shadowRoot!.querySelector<HTMLButtonElement>("button")!
          .click();
        await chooseOption(el, "printer-ruler-number", "512");
        assertInsideDialog(["printer-ruler-number", "printer-qr-square"]);
        const dialog = q(el, '[data-test="edit-printer-modal"]')!
          .shadowRoot!.querySelector("dialog")!
          .getBoundingClientRect();
        for (const row of [
          q(el, '[data-test="print-ruler-p1"]')!.parentElement!,
          q(el, '[name="printer-ruler-number"]')!.parentElement!,
          q(el, "[data-test=calibration-results]")!,
        ]) {
          const box = row.getBoundingClientRect();
          expect(box.width).toBeGreaterThan(0);
          expect(box.right).toBeLessThan(dialog.right);
          expect(box.left).toBeGreaterThanOrEqual(dialog.left);
        }
        expect(
          (q(el, '[data-test="print-ruler-p1"]') as import("@waitron/ui").WtButton).variant,
        ).toBe("secondary");
        await page.screenshot({
          path: `__screenshots__/calibration-width-${theme}-${width}.png`,
        });
        q(el, '[data-test="print-ruler-p1"]')!.click();
        await flush(el);
        await expectNoA11yViolations(calibrationDialog(el));
        q(el, "[data-test=calibration-next]")!.click();
        await flush(el);
        await expectNoA11yViolations(calibrationDialog(el));
        q(el, "[data-test=calibration-next]")!.click();
        await flush(el);
        assertInsideDialog(["printer-cash-drawer"]);
        await expectNoA11yViolations(calibrationDialog(el));
        q(el, '[data-test="cancel-edit-printer"]')!.click();
        await flush(el);
        q(el, '[data-test="printer-details-close"]')!.click();
        await flush(el);
        q(el, '[data-test="open-add-agent"]')!.click();
        await flush(el);
        q(el, '[data-test="cancel-new-agent"]')!.click();
        await flush(el);
      }
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("renders Bluetooth devices, Show all and the Pair dialog accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api: bluetoothApi({
          listAgents: vi.fn().mockResolvedValue([{ ...agents[0]!, bluetooth: "no_controller" }]),
        }),
      },
      theme,
    );
    await flush(el);
    await openDiscovery(el);
    expect(q(el, "[data-test=bluetooth-unavailable-a1]")).not.toBeNull();
    expect(q(el, '[data-test="discovered-row-a1:66:77:88:99:AA:BB"]')).toBeNull();
    expect(q(el, "[data-test=bluetooth-note]")).not.toBeNull();
    await expectNoA11yViolations(host);
    q(el, "[data-test=show-all-bluetooth]")!.click();
    await flush(el);
    expect(q(el, '[data-test="discovered-row-a1:66:77:88:99:AA:BB"]')).not.toBeNull();
    await expectNoA11yViolations(host);
    q(el, '[data-test="pair-a1:00:11:22:33:44:55"]')!.click();
    await flush(el);
    expect((q(el, "[data-test=confirm-pair]") as HTMLElementTagNameMap["wt-button"]).variant).toBe(
      "primary",
    );
    await expectNoA11yViolations(host);
    q(el, "[data-test=bluetooth-pin]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "12 34" }, bubbles: true }),
    );
    await flush(el);
    expect((q(el, "[data-test=confirm-pair]") as HTMLElementTagNameMap["wt-button"]).variant).toBe(
      "primary",
    );
    await expectNoA11yViolations(host);
    q(el, "[data-test=confirm-pair]")!.click();
    await flush(el);
    expect((q(el, "[data-test=bluetooth-pin]") as unknown as { error: string }).error).toBe(
      t("printers.bluetooth_pin_invalid"),
    );
    await expectNoA11yViolations(host);
  });

  it.each([
    ["pending", { expiresInMs: 120_000 }],
    ["failed", { error: "Authentication Failed" }],
  ] as const)("renders a Pair %s status accessibly", async (state, extra) => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api: bluetoothApi({
          pairBluetooth: vi.fn().mockResolvedValue({
            command: { id: "c1", kind: "pair", address: "00:11:22:33:44:55", state, ...extra },
          }),
        }),
      },
      theme,
    );
    await flush(el);
    await openDiscovery(el);
    q(el, '[data-test="pair-a1:00:11:22:33:44:55"]')!.click();
    await flush(el);
    q(el, "[data-test=bluetooth-pin]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "0000" }, bubbles: true, composed: true }),
    );
    await flush(el);
    q(el, "[data-test=confirm-pair]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=pair-printer-modal]")).toBeNull());
    await flush(el);
    expect(q(el, '[data-test="discovered-command-a1:00:11:22:33:44:55"]')).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders the form a finished pairing opens, then the paired row's Add, accessibly", async () => {
    const paired = {
      ...bluetooth[0]!,
      paired: true as const,
      bluetoothCommand: {
        id: "c1",
        kind: "pair" as const,
        address: "00:11:22:33:44:55",
        state: "succeeded" as const,
      },
    };
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api: bluetoothApi({
          background: stubApi(false, {
            listDiscoveredPrinters: vi.fn().mockResolvedValue([paired, ...bluetooth.slice(1)]),
          }),
        }),
      },
      theme,
    );
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      q(el, '[data-test="pair-a1:00:11:22:33:44:55"]')!.click();
      await flush(el);
      q(el, "[data-test=bluetooth-pin]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "0000" }, bubbles: true, composed: true }),
      );
      await flush(el);
      q(el, "[data-test=confirm-pair]")!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=pair-printer-modal]")).toBeNull());
      await vi.advanceTimersByTimeAsync(2_000);
      await flush(el);
      expect(q(el, "[data-test=name-printer-modal]")).not.toBeNull();
      await expectNoA11yViolations(host);
      const closed = new Promise((resolve) =>
        q(el, "[data-test=name-printer-modal]")!.addEventListener("wt-close", resolve, {
          once: true,
        }),
      );
      q(el, "[data-test=cancel-printer-name]")!.click();
      await closed;
      await vi.waitFor(() => expect(q(el, "[data-test=name-printer-modal]")).toBeNull());
      await flush(el);
      expect(q(el, '[data-test="register-a1:00:11:22:33:44:55"]')).not.toBeNull();
      expect(q(el, '[data-test="forget-device-a1:00:11:22:33:44:55"]')).toBeNull();
      await expectNoA11yViolations(host);
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders the status row of a Pair whose device the scan lost accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api: bluetoothApi({
          background: stubApi(false, { listDiscoveredPrinters: vi.fn().mockResolvedValue([]) }),
        }),
      },
      theme,
    );
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      q(el, '[data-test="pair-a1:00:11:22:33:44:55"]')!.click();
      await flush(el);
      q(el, "[data-test=bluetooth-pin]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "0000" }, bubbles: true, composed: true }),
      );
      await flush(el);
      q(el, "[data-test=confirm-pair]")!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(120_000);
      await flush(el);
      expect(q(el, '[data-test="discovered-row-a1:00:11:22:33:44:55"]')!.textContent).toContain(
        t("printers.bluetooth_not_seen"),
      );
      expect(q(el, '[data-test="discovered-command-a1:00:11:22:33:44:55"]')!.textContent).toBe(
        t("printers.bluetooth_no_answer"),
      );
      await expectNoA11yViolations(host);
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders the Pair offered for a switched-on printer whose pairing was forgotten, and its dialog, accessibly", async () => {
    const forgotten: DiscoveredPrinter = {
      ...bluetooth[0]!,
      localKey: "22:22:22:22:22:22",
      name: "Old bar printer",
      seenNow: false,
      alreadyRegistered: true,
      printerId: "p4",
    };
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api: bluetoothApi({
          listPrinters: vi
            .fn()
            .mockResolvedValue([...printers, { ...bluetoothPrinter, active: true }]),
          listDiscoveredPrinters: vi.fn().mockResolvedValue([forgotten]),
        }),
      },
      theme,
    );
    await flush(el);
    await openDiscovery(el);
    const pair = q(el, '[data-test="pair-a1:22:22:22:22:22:22"]')!;
    expect(pair.textContent!.trim()).toBe(t("printers.bluetooth_pair_only"));
    await expectNoA11yViolations(host);
    pair.click();
    await flush(el);
    expect(q(el, "[data-test=pair-printer-modal]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders the Pair again window while it looks and once the printer was not found, accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: bluetoothApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue([]) }) },
      theme,
    );
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      q(el, "wt-tabs")!
        .shadowRoot!.querySelector<HTMLButtonElement>('[data-key="printers"]')!
        .click();
      await flush(el);
      q(el, "[data-test=pair-again-p4]")!.click();
      await flush(el);
      expect(q(el, "[data-test=pair-again-status] wt-spinner")).not.toBeNull();
      await expectNoA11yViolations(host);
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
      await flush(el);
      expect(q(el, "[data-test=pair-again-look]")).not.toBeNull();
      await expectNoA11yViolations(host);
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders the Reprint dialog, with its hint and then a refusal, accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api: stubApi(false, {
          resendPrintJob: vi.fn().mockRejectedValue({ code: "print_job.printer_unsuitable" }),
        }),
      },
      theme,
    );
    await flush(el);
    q(el, "wt-tabs")!.shadowRoot!.querySelector<HTMLButtonElement>('[data-key="queue"]')!.click();
    await flush(el);
    q(el, "[data-test=resend-job-j1]")!.click();
    await flush(el);
    expect(q(el, "wt-combobox[name=printerId]")).not.toBeNull();
    await expectNoA11yViolations(host);
    q(el, "[data-test=reprint-send]")!.click();
    await flush(el);
    await vi.waitFor(() =>
      expect(
        (q(el, "[data-test=reprint-send]") as HTMLElementTagNameMap["wt-button"]).loading,
      ).toBe(false),
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders Bluetooth Delete and its unpair warning accessibly", async () => {
    const impact = {
      target: { id: "p4", name: bluetoothPrinter.name },
      ends: [],
      removes: [],
      refusals: [],
    };
    const listPrinters = vi.fn().mockResolvedValue([...printers, bluetoothPrinter]);
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api: bluetoothApi({
          listPrinters,
          getPrinterDeleteImpact: vi.fn().mockResolvedValue(impact),
          deletePrinter: vi.fn().mockResolvedValue({
            ...impact,
            bluetoothUnpair: { commands: [], warnings: [{ agentName: "Bar box" }] },
          }),
        }),
      },
      theme,
    );
    await flush(el);
    q(el, "wt-tabs")!
      .shadowRoot!.querySelector<HTMLButtonElement>('[data-key="printers"]')!
      .click();
    await flush(el);
    const remove = q(el, "[data-test=delete-printer-p4]")!;
    remove.closest("dashboard-row-actions")!.shadowRoot!.querySelector("button")!.click();
    await flush(el);
    expect(remove.checkVisibility()).toBe(true);
    expect(q(el, "[data-test=forget-pairing-p4]")).toBeNull();
    remove.click();
    await flush(el);
    expect(q(el, "[data-test=delete-printer-dialog]")!.shadowRoot!.textContent).toContain(
      t("printers.delete_unpair_only"),
    );
    await expect
      .element(
        page.getByRole("dialog", {
          name: fill("printers.delete_named", { name: bluetoothPrinter.name }),
        }),
      )
      .toBeVisible();
    await expectNoA11yViolations(host);
    listPrinters.mockResolvedValue(printers);
    q(el, "[data-test=delete-printer-dialog]")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!
      .click();
    await flush(el);
    expect(q(el, "[data-test=bluetooth-delete-warning]")!.textContent).toContain("Bar box");
    await expectNoA11yViolations(host);
  });

  it.each([390, 1280])(
    "renders a printer's menu with Print test page, and the notice it leaves, accessibly at %ipx",
    async (width) => {
      await page.viewport(width, 900);
      const { el, host } = await mountWidget<PrintersScreen>(
        "dashboard-printers-screen",
        { api: stubApi(false, { printTestPage: vi.fn().mockResolvedValue({ jobId: "page-1" }) }) },
        theme,
      );
      await flush(el);
      q(el, "wt-tabs")!
        .shadowRoot!.querySelector<HTMLButtonElement>('[data-key="printers"]')!
        .click();
      await flush(el);
      const item = q(el, "[data-test=print-test-page-p1]")!;
      item.closest("dashboard-row-actions")!.shadowRoot!.querySelector("button")!.click();
      await flush(el);
      expect(item.checkVisibility()).toBe(true);
      await expectNoA11yViolations(host);
      item.click();
      await flush(el);
      expect(q(el, "[data-test=print-test-page-notice]")!.checkVisibility()).toBe(true);
      await expectNoA11yViolations(host);
      await page.viewport(1280, 900);
    },
  );

  it.each(["en", "es-ES"] as const)(
    "renders the printer delete dialog loading, read, after a failed read and after a refused delete accessibly (%s)",
    async (locale) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        let answer!: (value: unknown) => void;
        const impact = {
          target: { id: "p1", name: "Kitchen" },
          refusals: [],
          ends: [
            { key: "print_jobs", count: 2, targets: [] },
            { key: "portable_holder", count: 1, targets: [{ id: "d1", name: "Handheld Ana" }] },
          ],
          removes: [
            { key: "device_receipt_default", count: 1, targets: [{ id: "d2", name: "Bar till" }] },
          ],
        };
        const getPrinterDeleteImpact = vi
          .fn()
          .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue(impact);
        const { el, host } = await mountWidget<PrintersScreen>(
          "dashboard-printers-screen",
          {
            api: stubApi(false, {
              getPrinterDeleteImpact,
              deletePrinter: vi.fn().mockRejectedValue({ code: "connection.failed" }),
            } as Partial<DashboardApi>),
          },
          theme,
        );
        await flush(el);
        q(el, "wt-tabs")!
          .shadowRoot!.querySelector<HTMLButtonElement>('[data-key="printers"]')!
          .click();
        await flush(el);
        q(el, "[data-test=delete-printer-p1]")!.click();
        await flush(el);
        await expectNoA11yViolations(host);

        answer(impact);
        await flush(el);
        await expectNoA11yViolations(host);

        const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
        dialog.dispatchEvent(new CustomEvent("wt-delete-retry", { bubbles: true, composed: true }));
        await flush(el);
        expect(dialog.readError).not.toBe("");
        await expectNoA11yViolations(host);

        q(el, "[data-first-read-retry]")!.click();
        await flush(el);
        q(el, "[data-test=delete-confirm]")!.click();
        await flush(el);
        expect(dialog.actionError).not.toBe("");
        await expectNoA11yViolations(host);
      } finally {
        setLocale(before);
      }
    },
  );

  it("renders agent editing accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    q(el, "[data-test=edit-agent-a1]")!.click();
    await flush(el);
    await expectNoA11yViolations(host);
  });

  /** Save's look and whether it can be pressed, so each axe pass below scans the state it names. */
  function saveLook(el: PrintersScreen, test: string) {
    const save = q(el, `[data-test=${test}]`) as HTMLElementTagNameMap["wt-button"];
    return { variant: save.variant, disabled: save.disabled };
  }
  function edit(el: PrintersScreen, selector: string, value: string) {
    q(el, selector)!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
  }

  it("renders the agent editor's quiet and changed Save accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    q(el, "[data-test=edit-agent-a1]")!.click();
    await flush(el);
    expect(saveLook(el, "save-agent")).toEqual({ variant: "secondary", disabled: true });
    await expectNoA11yViolations(host);
    edit(el, "[data-test=edit-agent-name]", "Kitchen Pi");
    await flush(el);
    expect(saveLook(el, "save-agent")).toEqual({ variant: "primary", disabled: false });
    await expectNoA11yViolations(host);
  });

  it("renders the details form's Save, quiet and changed, accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await openPrinter(el);
    openDetailsEdit(el);
    await flush(el);
    expect(saveLook(el, detailsEditTest("save"))).toEqual({
      variant: "secondary",
      disabled: true,
    });
    await expectNoA11yViolations(host);
    edit(el, '[name="printer-detail-name"]', "Kitchen 2");
    edit(el, '[name="printer-detail-port"]', "9101");
    await flush(el);
    expect(saveLook(el, detailsEditTest("save"))).toEqual({
      variant: "primary",
      disabled: false,
    });
    await expectNoA11yViolations(host);
  });

  it("renders the calibration wizard's quiet and changed Save accessibly", async () => {
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await openPrinter(el);
    await openCalibration(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect(saveLook(el, "save-printer-p1")).toEqual({ variant: "secondary", disabled: true });
    await expectNoA11yViolations(host);
    q(el, '[name="printer-portable"]')!
      .shadowRoot!.querySelector<HTMLButtonElement>("[value=yes]")!
      .click();
    await flush(el);
    expect(saveLook(el, "save-printer-p1")).toEqual({ variant: "primary", disabled: false });
    await expectNoA11yViolations(host);
  });
});

const officeRow = (over: Partial<PagePrinterRow> = {}): PagePrinterRow => ({
  id: "pp1",
  name: "Office",
  host: "10.0.0.56",
  port: 631,
  resourcePath: "/ipp/print",
  documentFormat: "application/pdf",
  supportedFormats: ["application/pdf"],
  media: "iso_a4_210x297mm",
  resolutionDpi: 300,
  active: true,
  agentId: "a1",
  agentName: "Kitchen agent",
  ...over,
});
const OFFICE_ROWS = [
  officeRow(),
  officeRow({ id: "pp2", name: "Back office", host: "10.0.0.57" }),
  officeRow({ id: "pp3", name: "Old laser", agentName: null }),
];
const a4States = [
  "populated",
  "without hardware.manage",
  "test page read failed",
  "rename open",
  "rename refused blank",
  "rename refused by the server",
  "menu open at phone width",
  "test page printing",
  "test page held",
  "test page printed",
  "test page failed",
  "delete confirmation",
  "a row refusal alongside a read alert",
] as const;
type A4State = (typeof a4States)[number];

describe.each(["light", "dark"] as const)("A4 printers in the printers table (%s)", (theme) => {
  afterEach(async () => {
    await page.viewport(1280, 900);
  });

  it.each(a4States)("renders %s accessibly", async (state: A4State) => {
    if (state.includes("at phone width")) await page.viewport(390, 900);
    const testPage = {
      "test page read failed": null,
      "test page printing": { id: "tp1", status: "printing" },
      "test page held": { id: "tp1", status: "printing", hold: "output_full" },
      "test page printed": { id: "tp1", status: "sent" },
      "test page failed": { id: "tp1", status: "failed", failureCode: "printer_unreachable" },
    }[state as string] as PageTestPage | null | undefined;
    const api = stubApi(false, {
      getPagePrinterDeleteImpact: vi.fn(async (id: string) => ({
        target: { id, name: "Back office" },
        refusals: [],
        ends: [],
        removes: [],
      })),
      listPagePrinterSummaries: async () => [],
      listPagePrinters: vi.fn().mockResolvedValue(OFFICE_ROWS),
      updatePagePrinter:
        state === "rename refused by the server"
          ? vi.fn().mockRejectedValue({ code: "page_printer.not_found" })
          : vi.fn().mockResolvedValue(undefined),
      printPagePrinterTestPage: vi.fn((id: string) =>
        state === "a row refusal alongside a read alert" && id === "pp2"
          ? Promise.reject({ code: "page_printer.not_found" })
          : Promise.resolve({ id: "tp1", status: "waiting" }),
      ),
    } as Partial<DashboardApi>);
    Object.assign(api, {
      background: {
        readPagePrinterTestPage:
          state === "test page read failed" || state === "a row refusal alongside a read alert"
            ? vi.fn().mockRejectedValue({ code: "connection.failed" })
            : vi.fn().mockResolvedValue(testPage ?? null),
      },
    });
    const { el, host } = await mountWidget<PrintersScreen>(
      "dashboard-printers-screen",
      {
        api,
        canManage: state !== "without hardware.manage",
        testPagePollMs: 1,
      } as Partial<PrintersScreen>,
      theme,
    );
    await flush(el);
    q(el, "wt-tabs")!
      .shadowRoot!.querySelector<HTMLButtonElement>('[data-key="printers"]')!
      .click();
    await flush(el);
    expect(q(el, "[data-test=printer-row-pp2]")).not.toBeNull();
    if (state === "menu open at phone width") {
      const row = q(el, "[data-test=printer-row-pp2]")!.closest("tr")!;
      (row.querySelector("dashboard-row-actions") as unknown as WtRowActions).show();
      await flush(el);
    }
    if (state.startsWith("rename") || state.startsWith("test page")) {
      printerRowLink(el, "pp2").click();
      await flush(el);
    }
    if (state.startsWith("rename")) {
      q(el, "[data-test=edit-page-printer-details]")!.click();
      await flush(el);
    }
    if (state === "rename refused blank" || state === "rename refused by the server") {
      const name = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        'wt-input[name="printer-detail-name"]',
      )!;
      const input = name.shadowRoot!.querySelector("input")!;
      await userEvent.fill(
        page.elementLocator(input),
        state === "rename refused blank" ? " " : "Upstairs",
      );
      await flush(el);
      const save = q(el, "[data-test=save-printer-details]")!;
      const actions = save.closest("wt-form-actions")!;
      save.click();
      if (state === "rename refused blank") {
        await expect.poll(() => name.error).toBe(EMPTY_REQUIRED);
        await expect.poll(() => name.shadowRoot!.activeElement).toBe(input);
        expect(input.getAttribute("aria-invalid")).toBe("true");
        expect(actions.error).toBe("");
      } else {
        await expect.poll(() => actions.error).not.toBe("");
      }
      await flush(el);
    }
    if (state.startsWith("test page")) {
      q(el, "[data-test=print-page-test-pp2]")!.click();
      await flush(el);
      const modal = q(el, "[data-test=printer-details-modal]")!;
      if (state === "test page read failed")
        await vi.waitFor(() =>
          expect(
            modal.querySelector("[data-test=printer-refresh-error] [data-first-read-failed]"),
          ).not.toBeNull(),
        );
      else
        await vi.waitFor(() =>
          expect(
            modal.querySelector("[data-test=page-printer-test-page-pp2]")?.textContent?.trim(),
          ).toBe(
            {
              "test page printing": t("printers.test_page_printing"),
              "test page held": fill("printers.test_page_held", {
                reason: t("printers.test_page_hold_output_full"),
              }),
              "test page printed": t("printers.test_page_printed"),
              "test page failed": fill("printers.test_page_failed", {
                reason: t("printers.test_page_reason_unreachable"),
              }),
            }[state as string],
          ),
        );
      await flush(el);
    }
    if (state === "delete confirmation") {
      q(el, "[data-test=delete-page-printer-pp2]")!.click();
      await flush(el);
      expect(q(el, "[data-test=delete-confirm]")).not.toBeNull();
    }
    if (state === "a row refusal alongside a read alert") {
      // pp1's page goes out and its re-read fails; pp2's is refused from the row menu.
      q(el, "[data-test=print-test-page-pp1]")!.click();
      await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toHaveLength(1));
      q(el, "[data-test=print-test-page-pp2]")!.click();
      await vi.waitFor(() => {
        const refusal = q(el, '#printers-table wt-banner[variant="floating-dismissible"]');
        expect(refusal?.getAttribute("role")).toBe("alert");
        expect(refusal?.shadowRoot?.querySelector(".message")?.textContent?.trim()).toBe(
          codeMessage("page_printer.not_found"),
        );
      });
      expect(readPanels(el.shadowRoot!)).toEqual([
        q(el, "[slot=printers] [data-test=printer-refresh-error] [data-first-read-failed]"),
      ]);
    }
    await expectNoA11yViolations(host);
  });
});

describe("printers-screen a11y — the numeric match", () => {
  // Read off the inner <button>: wt-button forwards `aria-label` into its shadow root.
  it("names every number button, not just labels it with the digits", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(true),
    });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);

    const names = Array.from(el.shadowRoot!.querySelectorAll("[data-choice]")).map((b) =>
      b.shadowRoot!.querySelector("button")!.getAttribute("aria-label"),
    );
    expect(names).toEqual(
      CHOICES.map((n) => t("printers.join_choice_label", "es-ES").replace("{number}", n)),
    );
  });

  // Real key events, not synthetic clicks.
  it("opens the dialog and accepts a number from the keyboard alone", async () => {
    const api = stubApi(true);
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    q(el, "[data-test=join-review-j1]")!.focus();
    await userEvent.keyboard("{Enter}");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=join-dialog]")).toBeTruthy();

    q(el, '[data-choice="47"]')!.focus();
    await userEvent.keyboard("{Enter}");
    await flush(el);

    expect(api.acceptPrintAgentJoinRequest).toHaveBeenCalledWith("j1", { choice: "47" });
  });
});
