import { useLocale } from "./locale-setup.js";
import { LitElement, html } from "lit";
import { LeaveController, UrlStateController } from "@waitron/ui";
import { dashboardPath } from "../navigation.js";
import { page } from "vitest/browser";
import { afterEach, beforeEach, expect, onTestFinished, vi } from "vitest";
import { cleanupWidgets, dialogClosed, mountWidget } from "../widgets/test-helpers.js";
import { chooseOption as pickOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { currentLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type {
  DiscoveredPrinter,
  PagePrinterRow,
  PrintAgentRow,
  PrintJobRow,
  Printer,
  PrinterProfileOffer,
  PrinterStationName,
} from "../api/printing-api.js";
import type { JoinRequestRow } from "../api/devices-api.js";
import { PrintersScreen } from "../screens/printers-screen.js";

useLocale("es-ES");

class PrinterLeaveFixture extends LitElement {
  readonly leave = new LeaveController(this);
  readonly url = new UrlStateController(this, () => {}, {
    ...dashboardPath,
    leave: {
      isDirty: () => this.leave.coordinator.isDirty(),
      request: (proceed, signal) =>
        this.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed, signal }),
    },
  });
  override render() {
    return html`<slot></slot
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("printer-leave-fixture", PrinterLeaveFixture);
async function mountSharedPrinter(api: DashboardApi) {
  const { el: app } = await mountWidget<PrinterLeaveFixture>("printer-leave-fixture", {});
  const el = document.createElement("dashboard-printers-screen");
  el.api = api;
  app.append(el);
  await el.updateComplete;
  return { el, app };
}
function questionOf(el: PrintersScreen) {
  return (el.parentElement as PrinterLeaveFixture).shadowRoot!.querySelector("wt-unsaved-changes")!;
}
async function choosePrinter(el: PrintersScreen, choice: "keep" | "discard") {
  const question = questionOf(el);
  await expect.poll(() => question.open).toBe(true);
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
  await expect.poll(() => question.open).toBe(false);
}

function pinPrinterDay(): void {
  vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));
  onTestFinished(() => {
    vi.useRealTimers();
  });
}

async function showWideTables() {
  const { innerWidth, innerHeight } = window;
  await page.viewport(1280, 900);
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
}

function showOptionalPrinterColumns(...columns: ("agent" | "paper" | "pending")[]): void {
  localStorage.setItem(
    "waitron.printers.table:columns",
    JSON.stringify(Object.fromEntries(columns.map((column) => [column, true]))),
  );
}

beforeEach(() => {
  localStorage.removeItem("waitron.printers.agents.table:columns");
  localStorage.removeItem("waitron.printers.table:columns");
  localStorage.removeItem("waitron.printers.jobs.table:columns");
  localStorage.removeItem("waitron.printers.jobs.table:column-order");
  sessionStorage.removeItem("waitron.printers.agents.table");
  sessionStorage.removeItem("waitron.printers.table");
  sessionStorage.removeItem("waitron.printers.jobs.table");
});
afterEach(cleanupWidgets);
afterEach(() => vi.restoreAllMocks());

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
const activeBarAgent: PrintAgentRow = { ...agents[1]!, active: true };

const pageRow = (over: Partial<PagePrinterRow> = {}): PagePrinterRow => ({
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
    name: "Remote",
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

// One unregistered USB device, and one already registered, whose seen-status shows on p3's row.
const discovered: DiscoveredPrinter[] = [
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
    lastSeenAt: "2023-11-14T22:13:20.000Z",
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
    lastSeenAt: "2023-11-14T22:13:20.000Z",
  },
];

const discoveredNetwork: DiscoveredPrinter[] = [
  {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "network_tcp",
    host: "10.0.0.77",
    port: 9100,
    make: "Epson",
    model: "TM-m30",
    name: "Kitchen IP",
    seenNow: false,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2023-11-14T22:13:20.000Z",
  },
];

// A Scan result that is the registered printer p1: hidden from the results, and reported as seen on
// p1's row.
const discoveredRegisteredNetwork: DiscoveredPrinter[] = [
  {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "network_tcp",
    host: "10.0.0.5",
    port: 9100,
    name: "Counter",
    seenNow: false,
    alreadyRegistered: true,
    printerId: "p1",
    lastSeenAt: "2023-11-14T22:13:20.000Z",
  },
];

const jobs: PrintJobRow[] = [
  {
    id: "j1",
    printerId: "p1",
    printerName: "Kitchen",
    status: "failed",
    canResend: false,
    attempts: 2,
    lastError: "printer offline",
    createdAt: "2026-08-25T14:00:00.000Z",
    deliveredAt: null,
    reprintRule: "own",
    reprintPrinterIds: [],
    stuck: false,
  },
  {
    id: "j2",
    printerId: "p1",
    printerName: "Kitchen",
    status: "done",
    canResend: true,
    attempts: 1,
    lastError: null,
    createdAt: "2026-08-25T13:00:00.000Z",
    deliveredAt: "2026-08-25T13:00:05.000Z",
    reprintRule: "own",
    reprintPrinterIds: [],
    stuck: false,
  },
];

const printerProfiles: PrinterProfileOffer[] = [
  {
    printerId: "p1",
    profileId: "dp1",
    profileName: "Waitstaff",
    pagePrinterId: null,
    roles: ["receipt"],
    departmentId: null,
    departmentName: null,
  },
  {
    printerId: "p2",
    profileId: "dp1",
    profileName: "Waitstaff",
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

const pending: JoinRequestRow[] = [
  { id: "j1", kind: "print_agent", label: "kitchen-pi", createdAt: "2026-09-08T10:02:00.000Z" },
];

/** The dashboard is never told which number is real; the test knows, so it can check the pending list
 * never shows it. */
const CHOICES = ["12", "47", "83"];
const REAL_NUMBER = "47";

const SHUT = {
  open: false,
  openUntil: null,
  deviceAddress: "https://waitron.local",
  timeZone: "UTC",
};
const OPEN = {
  open: true,
  openUntil: "2026-09-08T10:20:00.000Z",
  deviceAddress: "https://waitron.local",
  timeZone: "UTC",
};

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listAgents: vi.fn().mockResolvedValue(agents),
    listPrinters: vi.fn().mockResolvedValue(printers),
    listRecentJobs: vi.fn().mockResolvedValue(jobs),
    resendPrintJob: vi.fn().mockResolvedValue({ jobId: "resent" }),
    updateAgent: vi.fn().mockResolvedValue(undefined),
    getPrintJobPreview: vi.fn().mockResolvedValue({
      widthDots: 512,
      columns: 42,
      text: "Receipt",
      qrData: [],
      blocks: [{ kind: "text", text: "Receipt" }],
      omittedGraphics: false,
      truncated: false,
      unsupported: false,
    }),
    revokeAgent: vi.fn().mockResolvedValue(undefined),
    allowAgent: vi.fn().mockResolvedValue(undefined),
    pairingMode: vi.fn().mockResolvedValue(SHUT),
    takePairingHold: vi.fn().mockResolvedValue({ holdId: "h1", openUntil: OPEN.openUntil }),
    renewPairingHold: vi.fn().mockResolvedValue({ openUntil: OPEN.openUntil }),
    releasePairingHold: vi.fn().mockResolvedValue(undefined),
    joinRequests: vi.fn().mockResolvedValue(pending),
    joinChallenge: vi.fn().mockResolvedValue({ choices: CHOICES }),
    denyJoinRequest: vi.fn().mockResolvedValue(undefined),
    acceptPrintAgentJoinRequest: vi.fn().mockResolvedValue(undefined),
    createPrinter: vi.fn().mockResolvedValue({ id: "p9" }),
    updatePrinter: vi.fn().mockResolvedValue(undefined),
    testPrinterDrawer: vi.fn().mockResolvedValue({ jobId: "drawer-test" }),
    testPrint: vi.fn().mockResolvedValue({ jobId: "j9" }),
    sampleReceipt: vi.fn().mockResolvedValue({ jobId: "j10" }),
    startPrinterDiscovery: vi.fn().mockResolvedValue({ discoveryUntil: Date.now() + 60_000 }),
    renewPrinterDiscovery: vi.fn().mockResolvedValue({ discoveryUntil: Date.now() + 180_000 }),
    listDiscoveredPrinters: vi.fn().mockResolvedValue([] as DiscoveredPrinter[]),
    listPrinterProfiles: vi.fn().mockResolvedValue(printerProfiles),
    listPrinterStationNames: vi.fn().mockResolvedValue([]),
    listPagePrinters: vi.fn().mockResolvedValue([] as PagePrinterRow[]),
    listPagePrinterSummaries: vi.fn().mockResolvedValue([]),
    getVenuePrinters: vi.fn().mockResolvedValue({
      receiptPrinterId: null,
      invoicePrinterId: null,
      revision: 0,
      departmentReceipts: [],
    }),
    registerPagePrinter: vi.fn().mockResolvedValue({ id: "pp9", outcome: "created" }),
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
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await el.updateComplete;
}
/** Checks a sentence sits inside a card's border, centred across it. */
function expectFramed(sentence: HTMLElement): void {
  let frame: Element | null = sentence;
  while (frame && getComputedStyle(frame).borderTopStyle !== "solid")
    frame = frame.assignedSlot ?? frame.parentElement ?? null;
  expect(frame, "a frame around the sentence").not.toBeNull();
  const tokens = document.createElement("div");
  tokens.style.cssText =
    "border: 1px solid var(--wt-color-border); border-radius: var(--wt-radius-lg)";
  sentence.parentElement!.append(tokens);
  const want = getComputedStyle(tokens);
  const got = getComputedStyle(frame!);
  expect([got.borderTopColor, got.borderTopLeftRadius]).toEqual([
    want.borderTopColor,
    want.borderTopLeftRadius,
  ]);
  tokens.remove();
  const [outer, inner] = [frame!, sentence].map((node) => node.getBoundingClientRect());
  // Nothing but the frame's own padding around the sentence, so a window's border does not count.
  expect(outer!.height - inner!.height).toBeLessThanOrEqual(34);
  expect(inner!.left - outer!.left).toBeGreaterThanOrEqual(16);
  expect(Math.abs(inner!.left - outer!.left - (outer!.right - inner!.right))).toBeLessThanOrEqual(
    1,
  );
  expect(getComputedStyle(sentence).textAlign).toBe("center");
}

/** How many of the join window's grey shapes a person can see. */
function numberShapesSeen(el: PrintersScreen): number {
  return [
    ...el.shadowRoot!.querySelectorAll("[data-test=join-numbers-loading] wt-placeholder"),
  ].filter((shape) => shape.checkVisibility({ visibilityProperty: true })).length;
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
const panelWords = (panel: Element | null | undefined) =>
  panel?.querySelector("[role=alert]")?.textContent?.trim();
/** The failed-load panel a table draws itself. */
const tablePanel = (el: PrintersScreen, table: string) =>
  q(el, `[data-test=${table}]`)?.shadowRoot!.querySelector<HTMLElement>("[data-first-read-failed]");
/** The failed-load panel at the top of the tab a person sees. */
const tabPanel = (el: PrintersScreen) =>
  q(el, "wt-tabs [data-test=printer-refresh-error] [data-first-read-failed]");
const retryIn = (panel: Element | null | undefined) =>
  panel?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]") ?? null;
const unreachable = (locale = currentLocale()) => readStateCopy(locale).unreachable;
/** A table words an unreachable box in the document's language, which these tests leave unset. */
const tableUnreachable = () => unreachable(document.documentElement.lang);
function printerRowLink(el: PrintersScreen, id: string): HTMLElement {
  return q(el, `[data-test="printer-row-${id}"]`)!
    .closest("tr")!
    .querySelector<HTMLElement>(".row-activate")!;
}

/** Closes the details window as a person would: its Close, or Escape while the form shows no
 * Close. Either may ask first; it does not wait for the window. */
function pressCloseDetails(el: PrintersScreen): void {
  const close = q(el, "[data-test=printer-details-close]");
  if (close) close.click();
  else
    void (
      q(el, "[data-test=printer-details-modal]") as HTMLElementTagNameMap["wt-modal"]
    ).requestClose("escape");
}
const detailsHeading = (el: PrintersScreen) =>
  q(el, "[data-test=printer-details-modal]")?.getAttribute("heading") ?? undefined;

async function clickAndAwaitClose(
  el: PrintersScreen,
  modal: string,
  button: string,
): Promise<void> {
  const closed = dialogClosed(q(el, `[data-test=${modal}]`)!);
  q(el, `[data-test=${button}]`)!.click();
  await closed;
}

type Dropdown = HTMLElement & { value: string };
const text = (el: PrintersScreen, sel: string) => q(el, sel)?.textContent?.trim();
const discoveredRefusal = (el: PrintersScreen) => bottomOf(el, footerOf("new-printer-modal"));
const jobsRefusal = (el: PrintersScreen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    '[data-test="jobs-table"] [slot=row-refusal] wt-banner',
  );
const listRefusal = (el: PrintersScreen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>("#printers-table wt-banner");
/** How many times `sentence` is drawn anywhere in the screen, nested shadow trees included. */
function timesShown(el: PrintersScreen, sentence: string): number {
  const texts: string[] = [];
  const walk = (root: Node): void => {
    for (const node of root.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) texts.push(node.textContent ?? "");
      if (node instanceof Element && node.shadowRoot) walk(node.shadowRoot);
      walk(node);
    }
  };
  walk(el.shadowRoot!);
  return texts.join("\n").split(sentence).length - 1;
}
/** A sentence holding a relative time, with the time standing as `{time}`, and the moment it shows. */
function timeSentence(sentence: Element | null): { text: string; at: string | null } {
  const copy = sentence!.cloneNode(true) as Element;
  copy.querySelector("wt-relative-time")?.replaceWith("{time}");
  return {
    text: copy.textContent!.replace(/\s+/g, " ").trim(),
    at: sentence!.querySelector("wt-relative-time")?.getAttribute("datetime") ?? null,
  };
}
function timeWords(container: Element | null): string | undefined {
  return container?.querySelector("wt-relative-time")?.shadowRoot?.querySelector("time")
    ?.textContent;
}
async function selectTab(el: PrintersScreen, key: string): Promise<void> {
  q(el, "wt-tabs")!.shadowRoot!.querySelector<HTMLButtonElement>(`[data-key="${key}"]`)!.click();
  await flush(el);
}
async function openPrinterDetails(el: PrintersScreen, id = "p1"): Promise<void> {
  if (!location.pathname.endsWith(`/printer/${id}`)) {
    if (q(el, "[data-test=printer-status]")) {
      pressCloseDetails(el);
      await flush(el);
    }
    await selectTab(el, "printers");
    printerRowLink(el, id).click();
    await flush(el);
  }
}
async function openPrinter(el: PrintersScreen, id = "p1"): Promise<void> {
  await openPrinterDetails(el, id);
  q(el, "[data-test=calibrate-printer-details]")!.click();
  await flush(el);
}
async function openCalibration(el: PrintersScreen, id = "p1"): Promise<void> {
  await selectTab(el, "printers");
  printerRowLink(el, id).click();
  await flush(el);
  q(el, "[data-test=calibrate-printer-details]")!.click();
  await flush(el);
}
async function openDiscovery(el: PrintersScreen): Promise<void> {
  await selectTab(el, "printers");
  q(el, "[data-test=open-add-printer]")!.click();
  await flush(el);
}

async function addDiscovered(el: PrintersScreen, button: HTMLElement): Promise<void> {
  if (!q(el, '[data-test="name-printer-modal"]')) {
    button.click();
    await flush(el);
  }
  q(el, '[data-test="confirm-add-printer"]')?.click();
}

function typeField(el: PrintersScreen, sel: string, value: string): void {
  q(el, sel)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

async function checkPrinterAddress(el: PrintersScreen, host: string): Promise<void> {
  await openDiscovery(el);
  q(el, "[data-test=probe-panel]")!.shadowRoot!.querySelector("button")!.click();
  typeField(el, "[data-test=probe-host]", host);
  q(el, "[data-test=probe-printer]")!.click();
  await flush(el);
}

async function closeAfterAddressCheck(el: PrintersScreen): Promise<void> {
  const closed = dialogClosed(q(el, "[data-test=new-printer-modal]")!);
  q(el, "[data-test=cancel-new-printer]")!.click();
  await flush(el);
  expect(questionOf(el).open).toBe(false);
  await closed;
  expect(q(el, "[data-test=new-printer-modal]")).toBeNull();
}

async function bottomOf(el: PrintersScreen, actions: string): Promise<string> {
  const row = q(el, actions) as HTMLElementTagNameMap["wt-form-actions"];
  return (await formMessageOf(row))?.textContent?.trim() ?? "";
}
/** The printer details form's one bottom message, above its Cancel and Save. */
const detailsBottom = (el: PrintersScreen): Promise<string> =>
  bottomOf(el, "[data-test=printer-details-modal] > wt-form-actions[slot=footer]");
/** The address check's one message, on its own line between its fields and Check address. */
const probeMessage = (el: PrintersScreen): string =>
  q(el, "[data-test=probe-actions]")!
    .shadowRoot!.querySelector("[data-error]")
    ?.textContent?.trim() ?? "";
/** A dialog's own action row, in its footer; the address check keeps a second row in the body. */
const footerOf = (modal: string): string => `[data-test=${modal}] > wt-form-actions[slot=footer]`;
/** A refusal paragraph at the top of a dialog. */
const topAlertOf = (el: PrintersScreen, modal: string) =>
  q(el, `[data-test=${modal}] p[role=alert]`);
const errorOf = (el: PrintersScreen, sel: string): string =>
  (q(el, sel) as unknown as { error: string }).error;
const isDisabled = (el: PrintersScreen, sel: string): boolean =>
  q(el, sel)!.hasAttribute("disabled");
const inputFocused = (el: PrintersScreen, sel: string): boolean => {
  const field = q(el, sel)!;
  return field.shadowRoot!.activeElement === field.shadowRoot!.querySelector("input");
};

function toggleSwitch(el: PrintersScreen, sel: string, checked: boolean): void {
  const field = q(el, sel)!;
  if (field.localName === "wt-segmented-control") {
    chooseSegment(el, sel, checked ? "yes" : "no");
    return;
  }
  const input = field.shadowRoot!.querySelector("input")!;
  input.checked = checked;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function chooseSegment(el: PrintersScreen, selector: string, value: string): void {
  q(el, selector)!.shadowRoot!.querySelector<HTMLButtonElement>(`[value="${value}"]`)!.click();
}

async function openMeasurement(el: PrintersScreen): Promise<void> {
  const panel = q(
    el,
    "[data-test=calibration-measurement]",
  ) as HTMLElementTagNameMap["wt-disclosure"];
  if (!panel.open) {
    panel.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
    await flush(el);
  }
}

function calibrationValue(el: PrintersScreen, field: "paper-width" | "resolution"): string {
  return (q(el, `[data-test=calibration-step-1] [name=printer-${field}]`) as Dropdown).value;
}

async function chooseOption(el: PrintersScreen, name: string, value: string): Promise<void> {
  if (name === "printer-ruler-number" || name === "printer-qr-square") await openMeasurement(el);
  await pickOption(q(el, `wt-combobox[name="${name}"]`)!, value);
  await flush(el);
}

const previewDialog = (el: PrintersScreen) =>
  q(el, "dashboard-print-job-preview") as HTMLElementTagNameMap["dashboard-print-job-preview"];

async function closeDetails(el: PrintersScreen): Promise<void> {
  const closed = dialogClosed(q(el, "[data-test=printer-details-modal]")!);
  q(el, "[data-test=printer-details-close]")!.click();
  await closed;
  await expect.poll(() => location.pathname).not.toContain("/printer/");
  await flush(el);
}

function detailsOpen(el: PrintersScreen): boolean {
  const modal = q(el, "[data-test=printer-details-modal]") as
    (HTMLElement & { open: boolean }) | null;
  return modal?.open === true;
}

function selectedTab(el: PrintersScreen): string {
  return (q(el, "wt-tabs") as HTMLElement & { value: string }).value;
}

async function checkBrowserClick(el: PrintersScreen, link: HTMLAnchorElement) {
  const address = location.pathname;
  const browser = vi.fn((event: Event) => {
    const available = !event.defaultPrevented;
    event.preventDefault();
    return available;
  });
  el.addEventListener("click", browser, { once: true });
  link.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, ctrlKey: true }),
  );
  await flush(el);
  expect(browser).toHaveReturnedWith(true);
  expect(location.pathname).toBe(address);
  expect(detailsOpen(el)).toBe(true);
}
const usedByStations: PrinterStationName[] = [
  { printerId: "p1", stationId: "s1", stationName: "Bar" },
  { printerId: "p2", stationId: "s2", stationName: "Grill" },
];

export {
  mountSharedPrinter,
  questionOf,
  choosePrinter,
  pinPrinterDay,
  showWideTables,
  showOptionalPrinterColumns,
  agents,
  activeBarAgent,
  pageRow,
  printers,
  discovered,
  discoveredNetwork,
  discoveredRegisteredNetwork,
  jobs,
  printerProfiles,
  pending,
  CHOICES,
  REAL_NUMBER,
  SHUT,
  OPEN,
  stubApi,
  settleTree,
  flush,
  expectFramed,
  numberShapesSeen,
  deepQuery,
  q,
  panelWords,
  tablePanel,
  tabPanel,
  retryIn,
  unreachable,
  tableUnreachable,
  printerRowLink,
  pressCloseDetails,
  detailsHeading,
  clickAndAwaitClose,
  type Dropdown,
  text,
  discoveredRefusal,
  jobsRefusal,
  listRefusal,
  timesShown,
  timeSentence,
  timeWords,
  selectTab,
  openPrinterDetails,
  openPrinter,
  openCalibration,
  openDiscovery,
  addDiscovered,
  typeField,
  checkPrinterAddress,
  closeAfterAddressCheck,
  bottomOf,
  detailsBottom,
  probeMessage,
  footerOf,
  topAlertOf,
  errorOf,
  isDisabled,
  inputFocused,
  toggleSwitch,
  chooseSegment,
  openMeasurement,
  calibrationValue,
  chooseOption,
  previewDialog,
  closeDetails,
  detailsOpen,
  selectedTab,
  checkBrowserClick,
  usedByStations,
};
