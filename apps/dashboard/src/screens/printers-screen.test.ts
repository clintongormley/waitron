import { EMPTY_REQUIRED } from "@waitron/ui";
import { useLocale } from "../testing/locale-setup.js";
import { LitElement, html } from "lit";
import {
  LeaveController,
  navigationGuardFor,
  setHelpMode,
  UrlStateController,
  type WtButton,
  type WtFormActions,
  WtCombobox,
} from "@waitron/ui";
import { dashboardPath } from "../navigation.js";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi, type Mock } from "vitest";
import {
  streamsOver,
  cleanupWidgets,
  dialogClosed,
  dialogMessageOf,
  mountWidget,
  openDetailsEdit,
  saveDetailsEdit,
  cancelDetailsEdit,
  detailsEditButton,
  readPanels,
} from "../widgets/test-helpers.js";
import {
  chooseOption as pickOption,
  chooseOptions,
  expectRowMenusOnScreen,
  formMessageOf,
  loadPhoneFont,
  PHONE_FONT,
  rowBlankSpot,
  tableSearchInput,
} from "@waitron/ui/src/test-helpers.js";
import { TEXT_130_SHEET } from "@waitron/ui/test/venue-theme-fixture.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { codeMessage } from "../i18n/codes.js";
import { en, es, type StringKey } from "../i18n/strings.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { guideHref } from "../help-guide.js";
import { jobStatusName } from "../i18n/domain.js";
import type { DashboardApi } from "../api/client.js";
import type {
  BluetoothFailureReason,
  DiscoveredPrinter,
  OfficePrinterReport,
  PagePrinterRow,
  PageTestPage,
  PrintAgentRow,
  PrintJobRow,
  Printer,
  PrinterProfileOffer,
  PrinterStationName,
  VenuePrintersView,
} from "../api/printing-api.js";
import type { JoinRequestRow } from "../api/devices-api.js";
import {
  AGENT_SCAN_LISTEN_MS,
  PrintersScreen,
  SCAN_LISTEN_MS,
  SCAN_POLL_MS,
} from "./printers-screen.js";
import { LiveData } from "@waitron/dashboard-kit";
import { formatEquipmentCode, type DeleteImpact } from "@waitron/shared";
import { decodeQrImage } from "../testing/decode-qr.js";
import type { PrintJobReprintDialog } from "../widgets/print-job-reprint-dialog.js";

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

describe("guided printer calibration", () => {
  async function openCalibration(api: DashboardApi, id = "p1"): Promise<PrintersScreen> {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, id).click();
    await flush(el);
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    return el;
  }

  it("opens on the width step and has three steps, the last one saving", async () => {
    const before = currentLocale();
    try {
      for (const locale of ["en", "es-ES"] as const) {
        setLocale(locale);
        const el = await openCalibration(stubApi());
        const title = q(el, "h1")!;
        expect(title).not.toBeNull();
        const size = (token: string) => {
          const probe = document.createElement("span");
          probe.style.fontSize = `var(${token})`;
          el.shadowRoot!.append(probe);
          const value = getComputedStyle(probe).fontSize;
          probe.remove();
          return value;
        };
        expect(getComputedStyle(title).fontSize).toBe(size("--wt-font-size-xl"));
        const progress = () => q(el, "[data-test=edit-printer-modal]")?.getAttribute("description");
        expect(q(el, "[data-test=calibration-step-1]")?.checkVisibility()).toBe(true);
        const heading = q(el, "[data-test=edit-printer-modal]")!.shadowRoot!.querySelector("h2")!;
        expect(getComputedStyle(heading).fontSize).toBe(size("--wt-font-size-lg"));
        expect(text(el, "[data-test=print-ruler-p1]")).toBe(t("printers.ruler_print"));
        expect(q(el, 'wt-combobox[name="printer-ruler-number"]')?.checkVisibility()).toBe(false);
        expect(progress()).toBe(
          locale === "en"
            ? "Step 1 of 3 · Paper and print size"
            : "Paso 1 de 3 · Papel y tamaño de impresión",
        );
        q(el, "[data-test=calibration-next]")!.click();
        await flush(el);
        expect(q(el, "[data-test=calibration-step-2]")?.checkVisibility()).toBe(true);
        const back = q(el, "[data-test=calibration-back]")!;
        expect(back.parentElement!.localName).toBe("wt-form-actions");
        expect(back.slot).toBe("cancel");
        expect(q(el, "[data-test=print-sample-receipt-p1]")?.checkVisibility()).toBe(true);
        expect(text(el, "[data-test=calibration-step-2]")).not.toMatch(/euro/i);
        q(el, "[data-test=calibration-next]")!.click();
        await flush(el);
        expect(q(el, "[data-test=calibration-step-3]")?.checkVisibility()).toBe(true);
        expect(progress()).toBe(
          locale === "en"
            ? "Step 3 of 3 · Portable or cash drawer"
            : "Paso 3 de 3 · Uso portátil o cajón portamonedas",
        );
        expect(q(el, "[data-test=calibration-next]")).toBeNull();
        expect(q(el, "[data-test=save-printer-p1]")).not.toBeNull();
        expect(q(el, "[data-test=calibration-step-4]")).toBeNull();
        cleanupWidgets();
      }
    } finally {
      setLocale(before);
    }
  });

  it("replaces the details window and restores its Calibrate button on return", async () => {
    const el = await openCalibration(stubApi());
    const details = () =>
      q(el, "[data-test=printer-details-modal]")!.shadowRoot!.querySelector("dialog")!;
    expect(details().open).toBe(false);
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await expect.poll(() => details().open).toBe(true);
    await expect
      .poll(() => el.shadowRoot!.activeElement?.getAttribute("data-test"))
      .toBe("calibrate-printer-details");
    const row = printerRowLink(el, "p1");
    await clickAndAwaitClose(el, "printer-details-modal", "printer-details-close");
    await expect.poll(() => (row.getRootNode() as ShadowRoot).activeElement).toBe(row);
  });

  it("gives both paper settings a full row in the Spanish Edit form on a phone", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    const locale = currentLocale();
    onTestFinished(async () => {
      setLocale(locale);
      await page.viewport(...viewport);
    });
    setLocale("es-ES");
    await page.viewport(390, 844);
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await openPrinterDetails(el, "p1");
    openDetailsEdit(el);
    await flush(el);
    const paper = q(el, "[name=printer-paper-width]")!.getBoundingClientRect();
    const resolution = q(el, "[name=printer-resolution]")!.getBoundingClientRect();
    expect(paper.bottom).toBeLessThan(resolution.top);
    expect(paper.width).toBeCloseTo(resolution.width);
  });

  it("returns from a poor sample to the open measurement with the paper settings intact", async () => {
    const api = stubApi();
    const el = await openCalibration(api);
    const measurement = () =>
      q(el, "[data-test=calibration-measurement]") as HTMLElementTagNameMap["wt-disclosure"] | null;
    expect(measurement()?.open).toBe(false);
    await chooseOption(el, "printer-paper-width", "58mm");
    await chooseOption(el, "printer-resolution", "203dpi");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect(api.testPrint).not.toHaveBeenCalled();
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);
    expect(api.sampleReceipt).toHaveBeenCalledExactlyOnceWith("p1", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
    const answer = q(el, "[data-test=calibration-sample-no]")!;
    expect(getComputedStyle(answer.closest("fieldset")!).borderTopWidth).toBe("0px");
    answer.click();
    await flush(el);
    expect(measurement()?.open).toBe(true);
    expect((q(el, "[name=printer-paper-width]") as Dropdown).value).toBe("58mm");
    expect((q(el, "[name=printer-resolution]") as Dropdown).value).toBe("203dpi");
  });

  it("hides the drawer when made portable and saves both changed settings", async () => {
    const api = stubApi({
      listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, hasCashDrawer: true }]),
    });
    const el = await openStepThree(api);
    const choice = q(el, "wt-segmented-control[name=printer-portable]");
    expect(choice).not.toBeNull();
    choice!.shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="radio"]')[0]!.click();
    await flush(el);
    expect(q(el, "[name=printer-cash-drawer]")).toBeNull();
    expect(q(el, "[name=printer-pickup-roles]")?.checkVisibility()).toBe(true);
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", {
      hasCashDrawer: false,
      portable: true,
    });
  });

  it("starts at paper settings again after closing a later calibration step", async () => {
    const el = await openCalibration(stubApi());
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect(q(el, "[data-test=calibration-step-2]")!.checkVisibility()).toBe(true);
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    expect(q(el, "[data-test=calibration-step-1]")!.checkVisibility()).toBe(true);
  });

  it("keeps the printer's saved paper width and resolution when calibration is run again", async () => {
    const api = stubApi({
      listPrinters: vi
        .fn()
        .mockResolvedValue([{ ...printers[0]!, paperWidth: "58mm", resolution: "203dpi" }]),
    });
    const el = await openCalibration(api);
    expect(calibrationValue(el, "paper-width")).toBe("58mm");
    expect((q(el, 'wt-combobox[name="printer-qr-square"]') as Dropdown).value).toBe("203dpi");
    expect((q(el, 'wt-combobox[name="printer-ruler-number"]') as Dropdown).value).toBe("");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);
    expect(api.sampleReceipt).toHaveBeenCalledExactlyOnceWith("p1", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect(isDisabled(el, "[data-test=save-printer-p1]")).toBe(true);
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("asks the width step's questions and shows its two results", async () => {
    const api = stubApi({
      listPrinters: vi
        .fn()
        .mockResolvedValue([{ ...printers[0]!, paperWidth: "58mm", resolution: "203dpi" }]),
    });
    const el = await openCalibration(api);
    type Combobox = HTMLElement & {
      options: { value: string; label: string }[];
      value: string;
      label: string;
      placeholder: string;
    };
    const ruler = q(el, 'wt-combobox[name="printer-ruler-number"]') as Combobox;
    const resolution = q(el, 'wt-combobox[name="printer-qr-square"]') as Combobox;
    expect(ruler.label).toBe(t("printers.ruler_last_number"));
    expect(ruler.placeholder).toBe(t("printers.test_answer_choose"));
    expect(ruler.options).toEqual([
      { value: "", label: t("printers.test_answer_choose") },
      { value: "360", label: "360" },
      { value: "384", label: "384" },
      { value: "512", label: "512" },
      { value: "576", label: "576" },
    ]);
    expect(ruler.value).toBe("");
    expect(resolution.label).toBe(t("printers.qr_square"));
    expect(resolution.options).toEqual([
      { value: "180dpi", label: t("printers.test_qr_45") },
      { value: "203dpi", label: t("printers.test_qr_40") },
    ]);
    expect(resolution.value).toBe("203dpi");
    expect(text(el, "[data-test=print-ruler-p1]")).toBe(t("printers.ruler_print"));
    expect(q(el, "[data-test=calibration-qr-question]")).toBeNull();
    expect(calibrationValue(el, "paper-width")).toBe("58mm");
    expect(calibrationValue(el, "resolution")).toBe("203dpi");
    expect(q(el, "[data-test=calibration-results]")).toBeNull();

    await chooseOption(el, "printer-ruler-number", "512");
    expect(calibrationValue(el, "paper-width")).toBe("80mm");
    expect(ruler.value).toBe("512");
    await chooseOption(el, "printer-qr-square", "180dpi");
    expect(resolution.value).toBe("180dpi");
    expect(calibrationValue(el, "paper-width")).toBe("80mm");
    expect(calibrationValue(el, "resolution")).toBe("180dpi");
    expect(text(el, "[data-test=calibration-results] strong")).toContain(
      t("printers.paper_width_80"),
    );
  });

  it.each([
    ["360", "180dpi", "58mm"],
    ["384", "203dpi", "58mm"],
    ["512", "180dpi", "80mm"],
    ["576", "203dpi", "80mm"],
  ])(
    "derives layout settings from the ruler and QR answers (%s)",
    async (rulerNumber, resolution, paperWidth) => {
      const api = stubApi();
      const el = await openCalibration(api);
      await chooseOption(el, "printer-ruler-number", rulerNumber!);
      await chooseOption(el, "printer-qr-square", resolution!);
      expect(calibrationValue(el, "paper-width")).toBe(paperWidth);
      expect(calibrationValue(el, "resolution")).toBe(resolution);
      expect(q(el, "[data-test=ruler-disagrees]")).toBeNull();
      q(el, "[data-test=calibration-next]")!.click();
      await flush(el);
      q(el, "[data-test=print-sample-receipt-p1]")!.click();
      await flush(el);
      expect(api.sampleReceipt).toHaveBeenCalledExactlyOnceWith("p1", { paperWidth, resolution });
    },
  );

  it("says when the ruler's number and the chosen paper width and resolution disagree, without stopping the save", async () => {
    const api = stubApi();
    const el = await openCalibration(api);
    expect(q(el, "[data-test=ruler-disagrees]")).toBeNull();
    // Saved 80 mm at 180 dpi draws 512 dots.
    await chooseOption(el, "printer-ruler-number", "576");
    const line = q(el, "[data-test=ruler-disagrees]")!;
    expect(line.getAttribute("role")).toBe("status");
    expect(line.textContent!.trim()).toBe(
      "La regla muestra 576 puntos, pero este ancho de papel y esta resolución imprimen 512 puntos.",
    );
    await chooseOption(el, "printer-qr-square", "203dpi");
    expect(q(el, "[data-test=ruler-disagrees]")).toBeNull();
    await chooseOption(el, "printer-ruler-number", "512");
    expect(text(el, "[data-test=ruler-disagrees]")).toBe(
      "La regla muestra 512 puntos, pero este ancho de papel y esta resolución imprimen 576 puntos.",
    );
    expect(isDisabled(el, "[data-test=calibration-next]")).toBe(false);
    for (let step = 1; step < 3; step++) {
      q(el, "[data-test=calibration-next]")!.click();
      await flush(el);
    }
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", { resolution: "203dpi" });
  });

  it("leaves the paper width alone when the ruler's answer is set back to Choose", async () => {
    const el = await openCalibration(stubApi());
    await chooseOption(el, "printer-ruler-number", "360");
    await chooseOption(el, "printer-ruler-number", "");
    expect(calibrationValue(el, "paper-width")).toBe("58mm");
    expect(q(el, "[data-test=ruler-disagrees]")).toBeNull();
  });

  it("offers direct paper settings and fills them from the ruler", async () => {
    const el = await openCalibration(stubApi());
    const names = [
      ...q(el, "[data-test=calibration-step-1]")!.querySelectorAll<HTMLElement & { name: string }>(
        "wt-combobox",
      ),
    ].map((combobox) => combobox.name);
    expect(names).toEqual([
      "printer-paper-width",
      "printer-resolution",
      "printer-ruler-number",
      "printer-qr-square",
    ]);
    expect(calibrationValue(el, "paper-width")).toBe("80mm");
    await chooseOption(el, "printer-ruler-number", "360");
    expect(calibrationValue(el, "paper-width")).toBe("58mm");
  });

  it("does not continue or save when Enter is pressed on a wizard step that has no text field", async () => {
    const api = stubApi();
    const el = await openCalibration(api);
    q(el, 'wt-combobox[name="printer-ruler-number"]')!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
    );
    await flush(el);
    expect(q(el, "[data-test=calibration-step-1]")?.checkVisibility()).toBe(true);
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("has no character set or printer table setting in the printer's dialog", async () => {
    const el = await openCalibration(stubApi());
    for (const name of [
      "printer-character-set",
      "printer-character-table",
      "printer-table-block",
      "printer-matching-code",
      "printer-width-line",
    ])
      expect(q(el, `[name="${name}"]`)).toBeNull();
    expect(q(el, "[data-test=advanced-character-settings]")).toBeNull();
    expect(q(el, "[data-test=print-character-tables-p1]")).toBeNull();
  });

  it("puts the width test above the ruler and QR answers, with confirmation below", async () => {
    const el = await openCalibration(stubApi());
    await chooseOption(el, "printer-ruler-number", "512");
    const box = (selector: string) => q(el, selector)!.getBoundingClientRect();
    expect(box("[data-test=print-ruler-p1]").bottom).toBeLessThan(
      box("[name=printer-ruler-number]").top,
    );
    expect(box("[name=printer-ruler-number]").bottom).toBeLessThan(
      box("[name=printer-qr-square]").top,
    );
    expect(box("[name=printer-qr-square]").bottom).toBeLessThan(
      box("[data-test=calibration-results]").top,
    );
  });

  it("gives the sample and drawer test secondary buttons and the segments 44 px tap targets", async () => {
    const locale = currentLocale();
    setLocale("es-ES");
    onTestFinished(() => setLocale(locale));
    const el = await openCalibration(stubApi());
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    const sample = q(
      el,
      "[data-test=print-sample-receipt-p1]",
    ) as HTMLElementTagNameMap["wt-button"];
    expect(sample.variant).toBe("secondary");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    const drawer = q(el, "[data-test=test-printer-drawer]") as HTMLElementTagNameMap["wt-button"];
    expect(drawer.variant).toBe("secondary");
    const drawerQuestion = q(el, 'wt-segmented-control[name="printer-cash-drawer"]')!.shadowRoot!;
    const labelText = document.createRange();
    labelText.selectNodeContents(drawerQuestion.querySelector('[part="label"]')!);
    expect(labelText.getClientRects()).toHaveLength(1);
    const choices = [...drawerQuestion.querySelectorAll("[role=radio]")].map((choice) =>
      choice.getBoundingClientRect(),
    );
    expect(choices[0]!.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(choices[0]!.width - choices[1]!.width)).toBeLessThan(1);
  });

  it("keeps the width step's rows inside the dialog body on a Spanish phone screen", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    const before = currentLocale();
    setLocale("es-ES");
    await page.viewport(390, 844);
    try {
      const el = await openCalibration(stubApi());
      await chooseOption(el, "printer-ruler-number", "512");
      const body = q(el, "[data-test=edit-printer-modal]")!
        .shadowRoot!.querySelector(".body")!
        .getBoundingClientRect();
      const rows = [
        q(el, "[data-test=print-ruler-p1]")!.parentElement!,
        q(el, 'wt-combobox[name="printer-ruler-number"]')!.parentElement!,
        q(el, "[data-test=calibration-results]")!,
      ];
      for (const row of rows) {
        const box = row.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(0);
        expect(box.right).toBeLessThanOrEqual(body.right);
        expect(box.left).toBeGreaterThanOrEqual(body.left);
        for (const child of row.children) {
          expect(child.getBoundingClientRect().right).toBeLessThanOrEqual(body.right);
        }
      }
    } finally {
      setLocale(before);
      await page.viewport(width, height);
    }
  });

  async function openStepThree(api: DashboardApi): Promise<PrintersScreen> {
    const el = await openCalibration(api);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    return el;
  }

  it("opens the drawer only on an explicit test and records the operator's observation", async () => {
    let complete!: () => void;
    const api = stubApi({
      testPrinterDrawer: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              complete = () => resolve({ jobId: "drawer-test" });
            }),
        )
        .mockResolvedValueOnce({ jobId: "drawer-retest" }),
    });
    const el = await openStepThree(api);
    expect(q(el, "[data-test=test-printer-drawer]")).toBeNull();
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    expect(api.testPrinterDrawer).not.toHaveBeenCalled();
    q(el, "[data-test=calibration-back]")!.click();
    await flush(el);
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);
    expect(api.testPrinterDrawer).not.toHaveBeenCalled();
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    const button = q(el, "[data-test=test-printer-drawer]")!;
    button.click();
    button.click();
    expect(api.testPrinterDrawer).toHaveBeenCalledExactlyOnceWith("p1");
    expect(q(el, '[name="printer-drawer-result"]')).toBeNull();
    complete();
    await flush(el);
    chooseSegment(el, '[name="printer-drawer-result"]', "closed");
    await flush(el);
    expect(q(el, '[data-test="calibration-step-3"]')!.textContent).toContain(
      t("printers.drawer_check_cable"),
    );
    const instructions = q(el, ".calibration-checks > p")!;
    expect(instructions.querySelector("strong")?.textContent).toBe(t("printers.drawer_test"));
    expect(instructions.textContent?.trim().endsWith(":")).toBe(true);
    chooseSegment(el, '[name="printer-drawer-result"]', "opened");
    await flush(el);
    expect(q(el, '[data-test="calibration-step-3"]')!.textContent).not.toContain(
      t("printers.drawer_check_cable"),
    );
    chooseSegment(el, '[name="printer-drawer-result"]', "closed");
    await flush(el);
    toggleSwitch(el, '[name="printer-cash-drawer"]', false);
    await flush(el);
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    expect(q(el, '[name="printer-drawer-result"], .calibration-checks')).toBeNull();
    q(el, "[data-test=test-printer-drawer]")!.click();
    await flush(el);
    chooseSegment(el, '[name="printer-drawer-result"]', "closed");
    await flush(el);
    q(el, "[data-test=calibration-back]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect((q(el, '[name="printer-cash-drawer"]') as Dropdown).value).toBe("yes");
    expect((q(el, '[name="printer-drawer-result"]') as Dropdown).value).toBe("closed");
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", { hasCashDrawer: true });
  });

  it("shows a drawer test refusal and allows attachment to be turned off", async () => {
    const api = stubApi({
      listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, hasCashDrawer: true }]),
      testPrinterDrawer: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    const el = await openStepThree(api);
    expect((q(el, '[name="printer-cash-drawer"]') as Dropdown).value).toBe("yes");
    q(el, "[data-test=test-printer-drawer]")!.click();
    await flush(el);
    expect(await bottomOf(el, footerOf("edit-printer-modal"))).toBe(
      codeMessage("printer.not_found"),
    );
    expect(topAlertOf(el, "edit-printer-modal")).toBeNull();
    expect(q(el, '[name="printer-drawer-result"]')).toBeNull();
    toggleSwitch(el, '[name="printer-cash-drawer"]', false);
    await flush(el);
    expect(q(el, "[data-test=test-printer-drawer]")).toBeNull();
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", { hasCashDrawer: false });
  });

  it.each(["resolve", "reject"] as const)(
    "ignores a drawer test that finishes after calibration closes (%s)",
    async (outcome) => {
      let resolve!: (value: { jobId: string }) => void;
      let reject!: (error: unknown) => void;
      const api = stubApi({
        listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, hasCashDrawer: true }]),
        testPrinterDrawer: vi.fn().mockReturnValue(
          new Promise((done, fail) => {
            resolve = done;
            reject = fail;
          }),
        ),
      });
      const el = await openStepThree(api);
      q(el, "[data-test=test-printer-drawer]")!.click();
      await flush(el);
      await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
      await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
      await openPrinter(el);
      if (outcome === "resolve") resolve({ jobId: "late" });
      else reject({ code: "printer.not_found" });
      await flush(el);
      expect(q(el, '[name="printer-drawer-result"]')).toBeNull();
      expect(q(el, "[data-test=edit-printer-modal] [role=alert]")).toBeNull();
      expect(await bottomOf(el, footerOf("edit-printer-modal"))).toBe("");
    },
  );

  it("does not write unchanged calibration settings", async () => {
    const api = stubApi();
    const el = await openStepThree(api);
    expect(isDisabled(el, "[data-test=save-printer-p1]")).toBe(true);
    expect(api.updatePrinter).not.toHaveBeenCalled();
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("turns off autocorrect, the capital first letter and spellcheck on a printer's host and probe address", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p1").click();
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    const host = q(el, '[name="printer-detail-host"]') as import("@waitron/ui").WtInput;
    await host.updateComplete;
    expect(
      ["autocapitalize", "autocorrect", "spellcheck"].map((name) =>
        host.shadowRoot!.querySelector("input")!.getAttribute(name),
      ),
    ).toEqual(["none", "off", "false"]);
    const { el: adding } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(adding);
    q(adding, "[data-test=open-add-printer]")!.click();
    await flush(adding);
    q(adding, "[data-test=probe-panel]")!.shadowRoot!.querySelector("button")!.click();
    await flush(adding);
    const probe = q(adding, "[data-test=probe-host]") as import("@waitron/ui").WtInput;
    await probe.updateComplete;
    expect(
      ["autocapitalize", "autocorrect", "spellcheck"].map((name) =>
        probe.shadowRoot!.querySelector("input")!.getAttribute(name),
      ),
    ).toEqual(["none", "off", "false"]);
  });

  it("does not resend detail edits when finishing calibration", async () => {
    let stored = { ...printers[0]! };
    const api = stubApi({
      listPrinters: vi.fn().mockImplementation(async () => [stored]),
      updatePrinter: vi.fn().mockImplementation(async (_id, patch) => {
        stored = { ...stored, ...patch };
      }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p1").click();
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "Updated kitchen");
    saveDetailsEdit(el);
    await vi.waitFor(() => expect(api.updatePrinter).toHaveBeenCalledTimes(1));
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-host"]', "10.0.0.88");
    typeField(el, '[name="printer-detail-port"]', "9101");
    saveDetailsEdit(el);
    await vi.waitFor(() => expect(api.updatePrinter).toHaveBeenCalledTimes(2));
    await flush(el);
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    toggleSwitch(el, '[name="printer-portable"]', true);
    await flush(el);
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledTimes(3);
    expect(api.updatePrinter).toHaveBeenNthCalledWith(1, "p1", { name: "Updated kitchen" });
    expect(api.updatePrinter).toHaveBeenNthCalledWith(2, "p1", { host: "10.0.0.88", port: 9101 });
    expect(api.updatePrinter).toHaveBeenNthCalledWith(3, "p1", { portable: true });
    expect(stored).toMatchObject({
      name: "Updated kitchen",
      host: "10.0.0.88",
      port: 9101,
      active: true,
      portable: true,
    });
  });

  it.each(["https://agent.local:9110/", "http://192.168.10.81:9110/"])(
    "shows the agent host as text even with a reported setup page %s",
    async (setupUrl) => {
      const api = stubApi({
        listAgents: vi.fn().mockResolvedValue([{ ...agents[0]!, host: "Kitchen box", setupUrl }]),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      expect(text(el, "[data-test=agent-location-a1]")).toBe("Kitchen box");
      expect(
        q(el, '[data-test="agents-table"]')!.shadowRoot!.querySelector('a[target="_blank"]'),
      ).toBeNull();
    },
  );

  it("renders unsupported agent URLs as plain host text", async () => {
    const api = stubApi({
      listAgents: vi
        .fn()
        .mockResolvedValue([
          { ...agents[0]!, host: "Kitchen box", setupUrl: "javascript:alert(1)" },
        ]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    expect(
      q(el, '[data-test="agents-table"]')!.shadowRoot!.querySelector('a[target="_blank"]'),
    ).toBeNull();
    expect(q(el, '[data-test="agents-table"]')!.shadowRoot!.textContent).toContain("Kitchen box");
  });

  it("retries only the failed printer purpose and keeps the selected profile", async () => {
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
      listDeviceProfiles: vi
        .fn()
        .mockResolvedValue([{ id: "till", name: "Till", formFactor: "pos" }]),
      listStations: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue([{ id: "pass", name: "Pass" }]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api,
      canManageStationPrinters: true,
    });
    await flush(el);
    await openDiscovery(el);
    q(el, "[data-test='register-a1:SN-1']")!.click();
    await flush(el);
    const panel = () => q(el, ".printer-purpose [data-first-read-failed]");
    expect(panel()).toBeNull();
    q(el, 'input[name="print-receipts"]')!.click();
    await flush(el);
    const profiles = () => q(el, 'wt-combobox[name="profileIds"]') as WtCombobox;
    await chooseOptions(profiles(), ["till"]);
    q(el, 'input[name="print-kitchen-tickets"]')!.click();
    await flush(el);
    expect(panelWords(panel())).toContain(unreachable());
    retryIn(panel())!.click();
    await vi.waitFor(() =>
      expect((q(el, 'wt-combobox[name="stationIds"]') as WtCombobox)?.options).toEqual([
        { value: "pass", label: "Pass" },
      ]),
    );
    expect(panel()).toBeNull();
    expect(profiles().values).toEqual(["till"]);
    expect(api.listDeviceProfiles).toHaveBeenCalledTimes(1);
    expect(api.createPrinter).not.toHaveBeenCalled();
  });

  it("opens calibration after adding, and saves the tested draft", async () => {
    await page.viewport(1280, 900);
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
      createPrinter: vi.fn().mockResolvedValue({ id: "p9", outcome: "created" }),
      listDeviceProfiles: vi.fn().mockResolvedValue([
        { id: "till", name: "Till", formFactor: "pos" },
        { id: "kitchen", name: "Kitchen", formFactor: "kds" },
      ]),
      listStations: vi.fn().mockResolvedValue([{ id: "pass", name: "Pass" }]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api,
      canManageStationPrinters: true,
    });
    await flush(el);
    await openDiscovery(el);
    const found = q(el, "[data-test=new-printer-modal]")!.shadowRoot!.querySelector("dialog")!;
    const width = found.getBoundingClientRect().width;
    q(el, "[data-test='register-a1:SN-1']")!.click();
    await flush(el);
    const setup = q(el, "[data-test=name-printer-modal]")!.shadowRoot!.querySelector("dialog")!;
    expect(found.open).toBe(false);
    expect(setup.getBoundingClientRect().width).toBeCloseTo(width);
    const nameField = q(el, "[data-test=name-printer-modal] wt-input[name=new-printer-name]")!;
    const choices = q(el, "[data-test=name-printer-modal] fieldset")!;
    expect(
      [...choices.querySelectorAll("label")].map((label) => label.textContent!.trim()),
    ).toEqual([t("printers.purpose_receipts"), t("printers.purpose_kitchen")]);
    expect(q(el, "[data-test=name-printer-modal]")!.textContent).not.toContain(
      "Next: calibrate it",
    );
    expect(nameField.getBoundingClientRect().right).toBeCloseTo(
      choices.getBoundingClientRect().right,
    );
    expect(api.createPrinter).not.toHaveBeenCalled();
    q(el, 'input[name="print-receipts"]')!.click();
    await flush(el);
    expect(isDisabled(el, "[data-test=confirm-add-printer]")).toBe(false);
    q(el, "[data-test=confirm-add-printer]")!.click();
    await flush(el);
    expect(api.createPrinter).not.toHaveBeenCalled();
    expect(isDisabled(el, "[data-test=confirm-add-printer]")).toBe(true);
    const profiles = q(el, 'wt-combobox[name="profileIds"]') as WtCombobox;
    expect(profiles.invalid).toBe(true);
    await expect.poll(() => profiles.matches(":focus-within")).toBe(true);
    expect(profiles.options).toEqual([{ value: "till", label: "Till" }]);
    await chooseOptions(profiles, ["till"]);
    q(el, 'input[name="print-kitchen-tickets"]')!.click();
    await flush(el);
    const stations = q(el, 'wt-combobox[name="stationIds"]') as WtCombobox;
    expect(stations.label).not.toMatch(/^printers\./);
    await chooseOptions(stations, ["pass"]);
    await flush(el);
    q(el, "[data-test=confirm-add-printer]")!.click();
    await vi.waitFor(() =>
      expect(api.createPrinter).toHaveBeenCalledExactlyOnceWith({
        name: "EPSON TM-T20",
        transport: "usb",
        localKey: "SN-1",
        profileIds: ["till"],
        stationIds: ["pass"],
      }),
    );
    await vi.waitFor(() =>
      expect(q(el, "[data-test=calibration-step-1]")?.checkVisibility()).toBe(true),
    );
    expect(q(el, "[data-test=new-printer-modal]")).toBeNull();
    q(el, "[data-test=print-ruler-p9]")!.click();
    await flush(el);
    expect(api.testPrint).toHaveBeenCalledExactlyOnceWith("p9");
    await chooseOption(el, "printer-ruler-number", "384");
    await chooseOption(el, "printer-qr-square", "203dpi");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect(q(el, "[data-test=calibration-step-2]")?.checkVisibility()).toBe(true);
    q(el, "[data-test=print-sample-receipt-p9]")!.click();
    await flush(el);
    expect(api.sampleReceipt).toHaveBeenCalledWith("p9", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    expect(api.updatePrinter).not.toHaveBeenCalled();
    q(el, "[data-test=save-printer-p9]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledWith("p9", {
      paperWidth: "58mm",
      resolution: "203dpi",
      hasCashDrawer: true,
    });
  });
});

describe("printer configuration tabs", () => {
  it("keeps Add a printer beside the title on every tab and Add an agent inside its tab", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    expect(
      q(el, "h1")!.parentElement?.querySelector('[data-test="open-add-printer"]') ?? null,
    ).not.toBeNull();
    for (const tab of ["printers", "queue", "agents"]) {
      await selectTab(el, tab);
      expect(q(el, '[data-test="open-add-printer"]')!.checkVisibility()).toBe(true);
    }
    expect(q(el, '[slot="agents"] [data-test="open-add-agent"]')!.checkVisibility()).toBe(true);
  });

  it("keeps a single Add printer in the heading above the empty table", async () => {
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    expect(el.shadowRoot!.querySelectorAll('[data-test="open-add-printer"]')).toHaveLength(1);
    const button = q(el, 'h1 + [data-test="open-add-printer"]')!;
    expect(button.textContent!.trim()).toBe(t("printers.add_printer"));
    button.click();
    await flush(el);
    expect(q(el, "[data-test=new-printer-modal]")).not.toBeNull();
    expect(api.startPrinterDiscovery).toHaveBeenCalledOnce();
  });

  it("explains adding a printer in a help bubble that links to the guide", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await openDiscovery(el);
    const tooltip = q(el, "[data-test=new-printer-modal] wt-help-tooltip")!;
    expect(tooltip.getAttribute("mode")).toBe("help-mode");
    expect(tooltip.getAttribute("aria-label")).toBe(
      fill("help.badge_label", { part: t("printers.add_printer") }),
    );
    expect(tooltip.textContent!.trim()).toBe(t("printers.add_help"));
    expect(tooltip.getAttribute("guide-href")).toBe(guideHref("printers.add-printer"));
    expect(tooltip.getAttribute("guide-label")).toBe(t("help.guide_link"));
  });

  it("explains calibration in a help bubble that links to the guide", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await openCalibration(el);
    expect(q(el, "[data-test=calibration-step-1]")!.checkVisibility()).toBe(true);
    const tooltip = q(el, "[data-test=edit-printer-modal] wt-help-tooltip")!;
    expect(tooltip.getAttribute("mode")).toBe("help-mode");
    expect(tooltip.getAttribute("aria-label")).toBe(
      fill("help.badge_label", { part: t("printers.calibrate") }),
    );
    expect(tooltip.textContent!.trim()).toBe(t("printers.calibration_help"));
    expect(tooltip.getAttribute("guide-href")).toBe(guideHref("printers.calibrate"));
    expect(tooltip.getAttribute("guide-label")).toBe(t("help.guide_link"));
  });

  it("explains the details in a help bubble that links to the guide", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await openPrinterDetails(el);
    const name = q(el, "[data-test=printer-details-modal]")!.getAttribute("heading")!;
    expect(name).not.toBe("");
    const tooltip = q(el, "[data-test=printer-details-modal] wt-help-tooltip")!;
    expect(tooltip.getAttribute("slot")).toBe("help");
    expect(tooltip.getAttribute("mode")).toBe("help-mode");
    expect(tooltip.getAttribute("aria-label")).toBe(fill("help.badge_label", { part: name }));
    expect(tooltip.textContent!.trim()).toBe(t("printers.details_help"));
    expect(tooltip.getAttribute("guide-href")).toBe(guideHref("printers.printer-details"));
    expect(tooltip.getAttribute("guide-label")).toBe(t("help.guide_link"));
    openDetailsEdit(el);
    await flush(el);
    expect(q(el, "[data-test=printer-details-modal] wt-help-tooltip")).toBeNull();
  });

  it("puts Add agent under the empty agent table's sentence, opening the same pairing", async () => {
    const api = stubApi({ listAgents: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");
    const table = q(el, '[data-test="agents-table"]')!;
    const button = table.querySelector<HTMLElement>(":scope > [slot=empty-action]")!;
    expect(button.assignedSlot).not.toBeNull();
    expect(button.textContent!.trim()).toBe(t("printers.add_agent"));
    button.click();
    await flush(el);
    expect(q(el, "[data-test=new-agent-modal]")).not.toBeNull();
    expect(api.takePairingHold).toHaveBeenCalledOnce();
  });

  it("Add agent opens a standard-width modal at the medium height", async () => {
    const api = stubApi({ listAgents: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");
    await pressEmptyAction(el, "agents-table");
    const modal = q(el, "[data-test=new-agent-modal]")!;
    expect(modal.getAttribute("size")).toBe("standard");
    expect(modal.getAttribute("height")).toBe("medium");
  });

  async function pressAddPrinter(el: PrintersScreen): Promise<HTMLElement> {
    const button = q(el, 'h1 + [data-test="open-add-printer"]')!;
    button.focus();
    button.click();
    await flush(el);
    return button;
  }

  /** Focuses and presses the empty table's Add button, as a person's click leaves it. */
  async function pressEmptyAction(el: PrintersScreen, tableId: string): Promise<HTMLElement> {
    const button = q(el, `[data-test="${tableId}"]`)!.querySelector<HTMLElement>(
      ":scope > [slot=empty-action]",
    )!;
    button.focus();
    button.click();
    await flush(el);
    return button;
  }

  it("returns focus to the heading's Add printer after the first printer is made", async () => {
    let rows: Printer[] = [];
    const api = stubApi({
      listPrinters: vi.fn(() => Promise.resolve(rows)),
      listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
      createPrinter: vi.fn(() => {
        rows = [{ ...printers[0]!, id: "p9" }];
        return Promise.resolve({ id: "p9", outcome: "created" as const });
      }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    const button = await pressAddPrinter(el);
    await addDiscovered(el, q(el, "[data-test='register-a1:SN-1']")!);
    await flush(el);
    await vi.waitFor(() =>
      expect(q(el, "[data-test=calibration-step-1]")?.checkVisibility()).toBe(true),
    );
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
    await flush(el);
    expect(el.shadowRoot!.activeElement).toBe(button);
  });

  it("opens the added printer's detail editor from its row menu", async () => {
    let rows: Printer[] = [];
    const api = stubApi({
      listPrinters: vi.fn(() => Promise.resolve(rows)),
      listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
      createPrinter: vi.fn(() => {
        rows = [{ ...printers[0]!, id: "p9" }];
        return Promise.resolve({ id: "p9", outcome: "created" as const });
      }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    await pressAddPrinter(el);
    await addDiscovered(el, q(el, "[data-test='register-a1:SN-1']")!);
    await expect.poll(() => q(el, "[data-test=cancel-edit-printer]")).not.toBeNull();
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
    await flush(el);

    const edit = q(el, "a[data-test=edit-printer-p9]")!;
    expect(edit?.getAttribute("href")).toBe("/printers/view/printers/printer/p9/editor/edit");
    const menu = edit.closest("dashboard-row-actions")!;
    const trigger = menu.shadowRoot!.querySelector("button")!;
    await userEvent.click(trigger);
    await userEvent.keyboard("{Tab}{Enter}");
    await flush(el);
    expect(location.pathname).toBe("/printers/view/printers/printer/p9/editor/edit");
    expect(q(el, '[name="printer-detail-name"]')).not.toBeNull();
  });

  it("returns focus to the heading's Add printer after Close", async () => {
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    const button = await pressAddPrinter(el);
    await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
    await flush(el);
    expect(el.shadowRoot!.activeElement).toBe(button);
  });

  it("returns focus to the tab's Add agent after the first agent joins from the empty table", async () => {
    let rows: PrintAgentRow[] = [];
    const api = stubApi({
      listAgents: vi.fn(() => Promise.resolve(rows)),
      acceptPrintAgentJoinRequest: vi.fn(() => {
        rows = agents;
        return Promise.resolve(undefined);
      }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");
    expect(el.shadowRoot!.querySelectorAll("[data-test=open-add-agent]")).toHaveLength(1);
    const button = await pressEmptyAction(el, "agents-table");
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await flush(el);
    await vi.waitFor(() => expect(button.getAttribute("slot")).toBe("toolbar-end"));
    await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
    await vi.waitFor(() => expect(q(el, "[data-test=new-agent-modal]")).toBeNull());
    await flush(el);
    expect(el.shadowRoot!.activeElement).toBe(
      q(el, '[data-test="open-add-agent"][slot="toolbar-end"]'),
    );
  });

  it("returns focus to the empty agent table's Add agent after Close", async () => {
    const api = stubApi({ listAgents: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");
    expect(el.shadowRoot!.querySelectorAll("[data-test=open-add-agent]")).toHaveLength(1);
    const button = await pressEmptyAction(el, "agents-table");
    await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
    await vi.waitFor(() => expect(q(el, "[data-test=new-agent-modal]")).toBeNull());
    await flush(el);
    expect(el.shadowRoot!.activeElement).toBe(button);
  });

  it("uses a single toolbar Add action for agents once they have rows", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    for (const id of ["printers-table", "agents-table"])
      expect(q(el, `[data-test="${id}"]`)!.querySelector("[slot=empty-action]")).toBeNull();
    const buttons = el.shadowRoot!.querySelectorAll("[data-test=open-add-agent]");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.getAttribute("slot")).toBe("toolbar-end");
  });

  it.each([
    [[], [], "agents"],
    [[{ ...agents[0]!, active: false }], printers, "agents"],
    [agents, [], "printers"],
    [agents, printers.map((p) => ({ ...p, active: false })), "printers"],
    [agents, printers, "printers"],
  ])("selects the useful first tab for setup %#", async (agentRows, printerRows, selected) => {
    const api = stubApi({
      listAgents: vi.fn().mockResolvedValue(agentRows),
      listPrinters: vi.fn().mockResolvedValue(printerRows),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    const tabs = q(el, "wt-tabs");
    expect(tabs).toBeTruthy();
    expect(
      tabs!.shadowRoot!.querySelector('[aria-selected="true"]')?.getAttribute("data-key"),
    ).toBe(selected);
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(t("printers.title"));
    expect(t("printers.title", "en-GB")).toBe("Printers");
  });

  it("keeps the selected tab after a live update and hides the other panels", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    const tabs = q(el, "wt-tabs")!;
    tabs.shadowRoot!.querySelector<HTMLButtonElement>('[data-key="printers"]')!.click();
    await flush(el);
    expect(q(el, "[data-test=open-add-printer]")!.checkVisibility()).toBe(true);
    expect(q(el, "[data-test=open-add-agent]")!.checkVisibility()).toBe(false);
    vi.mocked(api.listPrinters).mockResolvedValue([]);
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(tabs.shadowRoot!.querySelector('[aria-selected="true"]')?.getAttribute("data-key")).toBe(
      "printers",
    );
  });

  it("opens pairing automatically and closes it with the agent modal", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    expect(api.takePairingHold).toHaveBeenCalledOnce();
    expect(api.releasePairingHold).not.toHaveBeenCalled();
    expect(q(el, "[data-test=pairing-open]")).toBeNull();
    expect(q(el, "[data-test=refresh-joins]")).toBeNull();
    expect(
      q(el, "[data-test=scan-agents]")!
        .shadowRoot!.querySelector("button")!
        .getAttribute("aria-busy"),
    ).toBe("true");
    await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
    await flush(el);
    expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("h1");
  });

  it("offers one printer scan action without a redundant refresh", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS);
      await el.updateComplete;
      expect(q(el, "[data-test=scan-printers]")).not.toBeNull();
      expect(q(el, "[data-test=refresh-discovered]")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["ca-ES", "Afegeix una impressora"],
    ["ca-ES-valencia", "Afig una impressora"],
  ] as const)("shows the printer discovery controls in %s", async (locale, addPrinter) => {
    const previous = currentLocale();
    setLocale(locale);
    onTestFinished(() => setLocale(previous));
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await openDiscovery(el);

    expect.soft(text(el, "h1")).toBe("Impressores");
    expect.soft(text(el, "[data-test=open-add-printer]")).toBe(addPrinter);
    expect(q(el, "[data-test=new-printer-modal]")?.getAttribute("heading")).toBe(addPrinter);
  });
});

describe("the Printers tab at phone width", () => {
  it("shows all three Spanish tab labels on a 390 px phone", async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const { el, host } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    const font = await loadPhoneFont();
    onTestFinished(() => {
      document.fonts.delete(font);
    });
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    el.style.marginInline = "var(--wt-space-2)";
    await flush(el);

    const tabs = q(el, "wt-tabs")!.shadowRoot!;
    const bar = tabs.querySelector<HTMLElement>('[role="tablist"]')!;
    const agentsTab = tabs.querySelector<HTMLElement>('[data-key="agents"]')!;
    expect.soft(agentsTab.querySelector(".label > span")!.textContent).toBe("Agentes");
    const visible = bar.getBoundingClientRect();
    for (const tab of bar.querySelectorAll('[role="tab"]')) {
      const bounds = tab.getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(visible.left);
      expect(bounds.right).toBeLessThanOrEqual(visible.right);
    }
  });

  it.each([
    [320, "ca-ES", "Aquesta impressora està desactivada a Waitron."],
    [390, "ca-ES-valencia", "Esta impressora està desactivada a Waitron."],
  ] as const)(
    "fits printer status and the full disabled-printer hint at %d px in %s",
    async (width, locale, wording) => {
      const previous = currentLocale();
      const { innerWidth, innerHeight } = window;
      setLocale(locale);
      try {
        await page.viewport(width, 844);
        const { el, host } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
          api: stubApi(),
        });
        if (width === 320) host.style.setProperty("--wt-font-size-md", "var(--wt-font-size-xl)");
        await flush(el);
        await selectTab(el, "printers");
        await document.fonts.ready;

        const hint = q(el, "[data-test=printer-add-again-p2]")!;
        expect.soft(hint.textContent?.trim()).toBe(wording);
        const textRange = document.createRange();
        const bounds = q(el, "[data-test=printers-table]")!.getBoundingClientRect();
        const unused = q(el, '[data-test="printer-row-p1"]')!
          .closest("tr")!
          .querySelector('[part="phone-row-end"]')!;
        expect(unused.textContent?.trim()).toBe(t("printers.list_unused"));
        for (const element of [hint, unused]) {
          textRange.selectNodeContents(element);
          const text = textRange.getBoundingClientRect();
          expect(text.left).toBeGreaterThanOrEqual(bounds.left);
          expect(text.right).toBeLessThanOrEqual(bounds.right);
        }
      } finally {
        setLocale(previous);
        await page.viewport(innerWidth, innerHeight);
      }
    },
  );

  const phonePrinters: Printer[] = [
    {
      ...printers[0]!,
      name: "Receipt ticket printer in the busy kitchen",
      pendingJobs: 3,
      lastPrintAt: "2026-08-25T14:00:00.000Z",
      lastPrintAgentId: "a1",
    },
    ...printers.slice(1),
  ];
  it.each(
    [390, 360, 320].flatMap((phoneWidth) =>
      ["en-GB", "es-ES"].flatMap((locale) =>
        [false, true].flatMap((scaled) =>
          ["default", "Verdana"].map((font) => ({ phoneWidth, locale, scaled, font })),
        ),
      ),
    ),
  )(
    "keeps every printer row's menu on screen and uncovered without sideways scrolling ($phoneWidth px, $locale, larger text: $scaled, font: $font)",
    async ({ phoneWidth, locale, scaled, font }) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      const before = currentLocale();
      try {
        setLocale(locale);
        await page.viewport(phoneWidth, 844);
        expect(window.innerWidth).toBe(phoneWidth);
        const { el, host } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
          api: stubApi({ listPrinters: vi.fn().mockResolvedValue(phonePrinters) }),
        });
        el.style.marginInline = "var(--wt-space-4)";
        if (scaled) {
          host.style.setProperty("--wt-font-size-sm", "var(--wt-font-size-lg)");
          host.style.setProperty("--wt-font-size-md", "var(--wt-font-size-xl)");
        }
        if (font === "Verdana") {
          const family = getComputedStyle(host).getPropertyValue("--wt-font-family");
          expect(family).not.toBe("");
          host.style.setProperty("--wt-font-family", `Verdana, ${family}`);
        }
        await flush(el);
        await selectTab(el, "printers");
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(phoneWidth);
        const table = q(el, '[data-test="printers-table"]')!;
        const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
        expect(scroll.scrollWidth).toBe(scroll.clientWidth);
        expect(scroll.scrollLeft).toBe(0);
        const menus = [...table.shadowRoot!.querySelectorAll("dashboard-row-actions")];
        expect(menus).toHaveLength(phonePrinters.length);
        for (const [index, menu] of menus.entries()) {
          const button = menu.shadowRoot!.querySelector("button")!;
          button.scrollIntoView({ block: "nearest", inline: "nearest" });
          expect(scroll.scrollLeft, `row ${index}`).toBe(0);
          const box = scroll.getBoundingClientRect();
          const at = button.getBoundingClientRect();
          expect(at.right, `row ${index}`).toBeLessThanOrEqual(box.right);
          expect(at.left, `row ${index}`).toBeGreaterThanOrEqual(box.left);
          expect(at.right, `row ${index} against the screen`).toBeLessThanOrEqual(
            window.innerWidth,
          );
          // Anything painted over the button, such as a cell scrolling under the menu's column,
          // is what this hit test finds instead.
          const hit = menu.shadowRoot!.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2);
          expect(hit !== null && button.contains(hit), `row ${index} is covered`).toBe(true);
        }
      } finally {
        setLocale(before);
        await page.viewport(width, height);
      }
    },
  );
});

describe("the Print queue tab at phone width", () => {
  it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"])(
    "shows a failed job and its actions in one row (390 px, %s)",
    async (locale) => {
      const { innerWidth, innerHeight } = window;
      const previous = currentLocale();
      const font = await loadPhoneFont();
      const resizeErrors: string[] = [];
      const recordResizeError = (event: ErrorEvent) => {
        if (event.message.startsWith("ResizeObserver loop")) resizeErrors.push(event.message);
      };
      window.addEventListener("error", recordResizeError);
      try {
        setLocale(locale);
        await page.viewport(390, 844);
        const { el, host } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
          canManage: true,
          api: stubApi({
            listRecentJobs: vi.fn().mockResolvedValue([
              {
                ...jobs[0]!,
                canResend: true,
                lastError: "print_job.could_not_connect",
                printout: { kind: "kitchen_ticket", detail: "Table 12" },
                reprintPrinterIds: ["p2"],
              },
              jobs[1]!,
            ]),
          }),
        });
        host.style.setProperty("--wt-font-family", PHONE_FONT);
        el.style.marginInline = "var(--wt-space-2)";
        await flush(el);
        await selectTab(el, "queue");
        const subject = q(el, "[data-test=jobs-table]")!;
        await expect.poll(() => subject.hasAttribute("phone-rows")).toBe(true);
        const table = subject.shadowRoot!;
        const row = table.querySelector('[data-row-key="j1"]')!;
        expect(row.querySelector('[part="phone-row-title"]')?.textContent).toContain("Table 12");
        const end = row.querySelector('[part="phone-row-end"]')!;
        expect.soft(end.textContent?.trim()).toBe(jobStatusName("failed"));
        expect(end.querySelector("dashboard-status-dot")).not.toBeNull();
        const detail = row.querySelector('[part="phone-row-detail"]')!;
        expect(detail.querySelector('[data-test="job-printer-j1"]')?.textContent?.trim()).toBe(
          "Kitchen",
        );
        expect.soft(detail.querySelector('[data-test="job-printer-j1"]')?.localName).toBe("span");
        const delivered = table.querySelector(
          '[data-row-key="j2"] [part="phone-row-detail"] wt-relative-time[datetime="2026-08-25T13:00:05.000Z"]',
        );
        expect(delivered).not.toBeNull();
        expect
          .soft(delivered?.closest('[part="job-date"]')?.textContent)
          .toContain(`${t("printers.delivered_label").replaceAll(" ", "\u00a0")}:`);
        const deliveryDetail = delivered
          ?.closest('[part="phone-row-detail"]')
          ?.textContent?.replaceAll("\u00a0", " ");
        for (const key of [
          "printers.preview_queued_at",
          "printers.preview_delivered_at",
        ] as const) {
          expect.soft(deliveryDetail).toContain(`${t(key).split("·")[0]!.trim()}:`);
        }
        expect(row.querySelector('[data-test="job-attempts-j1"]')).toBeNull();
        const date = document.createRange();
        date.selectNodeContents(
          table
            .querySelector("tbody tr [part=job-date] wt-relative-time")!
            .shadowRoot!.querySelector("time")!,
        );
        expect.soft(date.getClientRects()).toHaveLength(1);
        const scroll = table.querySelector<HTMLElement>(".scroll")!;
        const status = q(el, "[data-test=job-status-j1]")!;
        const frame = scroll.getBoundingClientRect();
        expect(frame.right).toBeLessThanOrEqual(390);
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
        expect.soft(resizeErrors).toEqual([]);
        expect.soft(status.getBoundingClientRect().right).toBeLessThanOrEqual(frame.right);
        const details = q(el, "[data-test=job-send-attempts-j1]")!;
        expect.soft(details.getBoundingClientRect().width).toBeGreaterThanOrEqual(160);

        const menuSelector = "[data-test=print-job-actions-j2]";
        expectRowMenusOnScreen(subject, 1, menuSelector, false);
        const menu = q(el, menuSelector)!;
        const statusContent = document.createRange();
        statusContent.selectNodeContents(status);
        expect
          .soft(statusContent.getBoundingClientRect().right)
          .toBeLessThanOrEqual(menu.closest("td")!.getBoundingClientRect().left);
        const moveButton = q(el, "[data-test=move-printout-j1]")!.shadowRoot!.querySelector(
          "button",
        )!;
        const bounds = moveButton.getBoundingClientRect();
        expect(bounds.left).toBeGreaterThanOrEqual(frame.left);
        expect(bounds.right).toBeLessThanOrEqual(menu.closest("td")!.getBoundingClientRect().left);
        await userEvent.click(moveButton);
        await vi.waitFor(() => expect(q(el, "dashboard-print-job-reprint-dialog")).not.toBeNull());
        q(el, "[data-test=reprint-cancel]")!.click();
        await vi.waitFor(() => expect(q(el, "dashboard-print-job-reprint-dialog")).toBeNull());
        await userEvent.click(menu.shadowRoot!.querySelector("button")!);
        for (const action of ["view-job-j2", "resend-job-j2"]) {
          expect(q(el, `[data-test=${action}]`)!.getBoundingClientRect().width).toBeGreaterThan(0);
        }
      } finally {
        window.removeEventListener("error", recordResizeError);
        document.fonts.delete(font);
        setLocale(previous);
        await page.viewport(innerWidth, innerHeight);
      }
    },
  );
});

it("keeps the failed job and its reason visible without a Move button for a viewer on a phone", async () => {
  const { innerWidth, innerHeight } = window;
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    canManage: false,
    api: stubApi({
      listRecentJobs: vi.fn().mockResolvedValue([
        {
          ...jobs[0]!,
          attempts: 0,
          canResend: true,
          reprintPrinterIds: ["p2"],
          lastError: "print_job.could_not_connect",
        },
      ]),
    }),
  });
  await flush(el);
  await selectTab(el, "queue");
  const table = q(el, "[data-test=jobs-table]")!;
  await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
  expect(q(el, "[data-test=job-printer-j1]")?.checkVisibility()).toBe(true);
  expect(q(el, '[part="phone-row-detail"] [data-test=job-error-j1]')?.textContent?.trim()).toBe(
    codeMessage("print_job.could_not_connect"),
  );
  expect(q(el, "[data-test=move-printout-j1]")).toBeNull();
});

it.each(["en-GB", "es-ES", "ca-ES"])(
  "fits Queue times, table names and both actions on a 1440 px dashboard in %s",
  async (locale) => {
    const { innerWidth, innerHeight } = window;
    const previous = currentLocale();
    const tableName = "Table 12";
    setLocale(locale);
    vi.setSystemTime(new Date("2026-08-25T14:50:00Z"));
    await page.viewport(1440, 960);
    onTestFinished(async () => {
      vi.useRealTimers();
      setLocale(previous);
      await page.viewport(innerWidth, innerHeight);
    });
    const { el, host } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      canManage: true,
      api: stubApi({
        listRecentJobs: vi.fn().mockResolvedValue([
          {
            ...jobs[0]!,
            lastError: "print_job.connection_refused",
            canResend: true,
            reprintPrinterIds: ["p2"],
            printout: { kind: "kitchen_ticket", detail: tableName },
          },
          { ...jobs[1]!, printout: { kind: "receipt", detail: "R/142" } },
        ]),
      }),
    });
    const font = await loadPhoneFont();
    onTestFinished(() => {
      document.fonts.delete(font);
    });
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    // The dashboard shell leaves the Queue 1,060 px of a 1,440 px window.
    el.style.maxInlineSize = "1060px";
    await flush(el);
    await selectTab(el, "queue");

    const table = q(el, "[data-test=jobs-table]")!;
    expect(table.hasAttribute("phone-rows")).toBe(false);
    const delivered = table.shadowRoot!.querySelector('[data-row-key="j2"]')!;
    const times = delivered.querySelectorAll("[part=job-date] wt-relative-time");
    expect(times).toHaveLength(2);
    for (const relativeTime of times) {
      const time = relativeTime.shadowRoot!.querySelector("time")!;
      expect.soft(time.textContent).toMatch(/1 h (49|50) min/);
      const range = document.createRange();
      range.selectNodeContents(time);
      expect.soft(range.getClientRects(), time.textContent!).toHaveLength(1);
      expect
        .soft(range.getBoundingClientRect().right)
        .toBeLessThanOrEqual(relativeTime.closest("td")!.getBoundingClientRect().right);
    }
    const printout =
      table.shadowRoot!.querySelector<HTMLTableRowElement>('[data-row-key="j1"]')!.cells[0]!;
    const text = document.createTreeWalker(printout, NodeFilter.SHOW_TEXT);
    let name = text.nextNode();
    while (name && !name.textContent?.includes(tableName)) name = text.nextNode();
    expect(name).not.toBeNull();
    const start = name!.textContent!.indexOf(tableName);
    const nameRange = document.createRange();
    nameRange.setStart(name!, start);
    nameRange.setEnd(name!, start + tableName.length);
    expect.soft(nameRange.getClientRects(), tableName).toHaveLength(1);
    const move = q(el, "[data-test=move-printout-j1]")!;
    expect(move.getBoundingClientRect().right).toBeLessThanOrEqual(
      move.closest("tr")!.cells[move.closest("tr")!.cells.length - 1]!.getBoundingClientRect().left,
    );
    const menuSelector = "[data-test=print-job-actions-j2]";
    expectRowMenusOnScreen(table, 1, menuSelector, false);
    await userEvent.click(q(el, menuSelector)!.shadowRoot!.querySelector("button")!);
    for (const action of ["view-job-j2", "resend-job-j2"]) {
      expect(q(el, `[data-test=${action}]`)!.getBoundingClientRect().width).toBeGreaterThan(0);
    }
  },
);

describe("the Agents tab at phone width", () => {
  const phoneAgents: PrintAgentRow[] = [
    {
      ...agents[0]!,
      name: "Kitchen print agent for the large kitchen",
      spare: { address: "waitron-spare.local" },
      bluetooth: "no_controller",
    },
    ...agents.slice(1).map((agent) => ({ ...agent, active: true })),
  ];
  it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"])(
    "puts the agent location, check-in and actions in one row (390 px, %s)",
    async (locale) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      const before = currentLocale();
      const font = await loadPhoneFont();
      try {
        setLocale(locale);
        await page.viewport(390, 844);
        expect(window.innerWidth).toBe(390);
        const { el, host } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
          api: stubApi({ listAgents: vi.fn().mockResolvedValue(phoneAgents) }),
        });
        host.style.setProperty("--wt-font-family", PHONE_FONT);
        el.style.marginInline = "var(--wt-space-2)";
        await flush(el);
        await selectTab(el, "agents");

        const table = q(el, "[data-test=agents-table]")!;
        await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
        const root = table.shadowRoot!;
        const scroll = root.querySelector<HTMLElement>(".scroll")!;
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
        const phoneRow = root.querySelector('[data-row-key="a1"]')!;
        expect(phoneRow.querySelector('[part="phone-row-title"]')?.textContent?.trim()).toBe(
          phoneAgents[0]!.name,
        );
        expect(phoneRow.querySelector('[part="phone-row-end"]')).toBeNull();
        const detail = phoneRow.querySelector('[part="phone-row-detail"]')!;
        expect(detail.textContent).toContain("waitron-spare.local");
        expect(
          detail.querySelector('[part="agent-bluetooth-reason"]')?.textContent?.trim(),
        ).toMatch(/^\(.+[^.]\)$/);
        expect(
          detail.querySelector('wt-relative-time[datetime="2026-08-25T14:30:00.000Z"]'),
        ).not.toBeNull();
        expectRowMenusOnScreen(table, phoneAgents.length, "dashboard-row-actions", false);
        const boxTag = q(el, "[data-test=agent-main-a2]")!;
        const mainDetails = boxTag.closest('[part="phone-row-detail"]')!;
        expect(mainDetails.textContent).toContain(t("printers.agent_this_box"));
        expect(mainDetails.textContent.replaceAll("\u00a0", " ")).not.toContain(
          t("printers.agent_printers"),
        );
        expect(mainDetails.textContent).not.toContain("Bluetooth");
        const tagText = document.createRange();
        tagText.selectNodeContents(boxTag);
        expect(tagText.getClientRects()).toHaveLength(1);
        const mainRow = boxTag.closest("tr")!;
        const menu = mainRow
          .querySelector("dashboard-row-actions")!
          .shadowRoot!.querySelector("button")!;
        await userEvent.click(menu);
        expect
          .soft(getComputedStyle(boxTag.shadowRoot!.querySelector("span")!).backgroundColor)
          .not.toBe(getComputedStyle(boxTag.closest("td")!).backgroundColor);

        const address = detail.querySelector('[part="agent-host"]');
        expect.soft(address?.textContent).toBe("waitron-spare.local");
        if (address) {
          const addressText = document.createRange();
          addressText.selectNodeContents(address);
          expect(addressText.getClientRects()).toHaveLength(1);
        }
      } finally {
        document.fonts.delete(font);
        setLocale(before);
        await page.viewport(width, height);
      }
    },
  );
});

describe("printers-screen", () => {
  it("updates a printer and its recent jobs after a data event while keeping a name draft in the details form", async () => {
    pinPrinterDay();
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountSharedPrinter(api);
    await flush(el);
    printerRowLink(el, "p1").click();
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "Unsaved name");
    await flush(el);
    const saveBefore = detailsEditButton<import("@waitron/ui").WtButton>(el, "save")!;
    const saveDisabledBefore = saveBefore.disabled;
    vi.mocked(api.listPrinters).mockResolvedValue(
      printers.map((printer) =>
        printer.id === "p1"
          ? { ...printer, pendingJobs: 7, lastPrintAt: "2026-09-11T12:34:00.000Z" }
          : printer,
      ),
    );
    vi.mocked(api.listRecentJobs).mockResolvedValue([]);

    liveData.invalidate([
      { type: "printers", id: "p1" },
      { type: "print_jobs", id: "j1" },
    ]);
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
    await flush(el);
    expect((q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput).value).toBe(
      "Unsaved name",
    );
    expect(detailsEditButton<import("@waitron/ui").WtButton>(el, "save")!.disabled).toBe(
      saveDisabledBefore,
    );
    expect(api.listRecentJobs).toHaveBeenCalledTimes(2);
    expect(api.listPrinterProfiles).toHaveBeenCalledTimes(1);
    cancelDetailsEdit(el);
    await flush(el);
    await flush(el);
    const status = q(el, "[data-test=printer-section-status]")!;
    expect(status.textContent).toContain("7");
    expect(timeSentence(q(el, "[data-test=printer-section-status]")).at).toBe(
      "2026-09-11T12:34:00.000Z",
    );
    pressCloseDetails(el);
    await flush(el);
    const row = q(el, "[data-test=printer-row-p1]")!.closest("tr")!;
    expect(
      row.querySelector('[data-column="pending"]')?.textContent?.trim() ?? row.textContent,
    ).toContain("7");
    expect(timeSentence(row.querySelector('[part="printer-last-printed"]')).at).toBe(
      "2026-09-11T12:34:00.000Z",
    );
    await selectTab(el, "queue");
    expect(q(el, "[data-test=job-row-j1]")).toBeNull();
  });
  it("loads agents, printers and jobs on connect and renders a row for each", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    expect(api.listAgents).toHaveBeenCalledTimes(1);
    expect(api.listPrinters).toHaveBeenCalledTimes(1);
    expect(api.listRecentJobs).toHaveBeenCalledTimes(1);
    expect(q(el, "[data-test=agent-row-a1]")).toBeTruthy();
    expect(q(el, "[data-test=agent-row-a2]")).toBeNull();
    expect(q(el, "[data-test=printer-row-p1]")).toBeTruthy();
    expect(q(el, "[data-test=printer-row-p2]")).not.toBeNull();
    expect(q(el, "[data-test=job-row-j1]")).toBeTruthy();
    expect(q(el, "[data-test=job-row-j2]")).toBeTruthy();
  });

  it.each([
    ["2026-08-25T14:30:00.000Z", "25 ago"],
    ["2026-12-05T12:00:05.000Z", "Ahora"],
  ])(
    "shows a check-in at %s as %s and keeps Never for a never-seen agent",
    async (lastSeenAt, expected) => {
      pinPrinterDay();
      const api = stubApi({
        listAgents: vi.fn().mockResolvedValue([
          { ...agents[0]!, lastSeenAt },
          { ...agents[1]!, active: true },
        ]),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);

      expect(text(el, "[data-test=agent-name-a1]")).toBe("Kitchen agent");
      expect(timeWords(q(el, "[data-test=agent-last-seen-a1]"))).toBe(expected);
      expect(text(el, "[data-test=agent-last-seen-a2]")).toBe(
        t("printers.last_seen_never", "es-ES"),
      );
    },
  );

  it("opens the explanation from the Print agents toolbar without an introduction", async () => {
    setLocale("en-GB");
    setHelpMode(false);
    onTestFinished(() => setHelpMode(false));
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await selectTab(el, "agents");
    expect(el.shadowRoot!.textContent).not.toContain(
      "Print agents connect Waitron to your printers.",
    );
    expect(q(el, ".print-agents-intro")).toBeNull();
    expect(
      el.shadowRoot!.querySelector("wt-tabs")!.getBoundingClientRect().top -
        el.shadowRoot!.querySelector(".page-heading")!.getBoundingClientRect().bottom,
    ).toBeGreaterThan(0);
    const help = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-help-tooltip"]>(
      "#agents-table > wt-help-tooltip[slot=toolbar-start]",
    )!;
    expect(getComputedStyle(help).display).toBe("none");
    setHelpMode(true);
    await help.updateComplete;
    await userEvent.click(help.shadowRoot!.querySelector("button")!);
    await expect.poll(() => help.shadowRoot!.querySelector(":popover-open")).not.toBeNull();
    expect(help.textContent).toContain(
      "The main box and any spare box already have one, so most venues never add one.",
    );
    expect(help.textContent).toContain("Any agent can reach a network receipt printer.");
    expect(help.shadowRoot!.querySelector("[part=guide]")?.getAttribute("href")).toBe(
      "/help/en/printers#print-agents",
    );
  });

  it.each([
    { width: 390, locale: "es-ES" },
    { width: 1280, locale: "en-GB" },
  ])("opens Help from the Print agents toolbar at $width px", async ({ width, locale }) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(width, 844);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    setLocale(locale);
    setHelpMode(true);
    onTestFinished(() => setHelpMode(false));
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    el.style.marginInline = "var(--wt-space-4)";
    await flush(el);
    await selectTab(el, "agents");
    const table = q(el, "#agents-table")!;
    const help = table.querySelector("wt-help-tooltip")!;
    await help.updateComplete;
    const trigger = help.shadowRoot!.querySelector("button")!;
    const badge = trigger.getBoundingClientRect();
    const toolbar = table.shadowRoot!.querySelector("[part=toolbar]")!.getBoundingClientRect();
    expect(badge.left).toBeGreaterThanOrEqual(toolbar.left);
    expect(badge.right).toBeLessThanOrEqual(toolbar.right);
    expect(badge.top).toBeGreaterThanOrEqual(toolbar.top);
    expect(badge.bottom).toBeLessThanOrEqual(toolbar.bottom);
    await userEvent.click(trigger);
    const popup = help.shadowRoot!.querySelector(":popover-open")!;
    expect(popup.getBoundingClientRect().top).toBeGreaterThan(badge.bottom);
    if (locale === "es-ES") {
      expect(help.textContent).toContain("del ordenador o la tableta donde está conectada");
    }
  });

  it("distinguishes agent and printer check-in labels", async () => {
    setLocale("en-GB");
    showOptionalPrinterColumns("agent");
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered) }),
    });
    await flush(el);
    await selectTab(el, "agents");
    const table = q(el, "[data-test=agents-table]")!;
    const headings = [...table.shadowRoot!.querySelectorAll("th")].map((cell) =>
      cell.textContent?.trim(),
    );
    expect(headings).toContain("Last heard from");
    await userEvent.click(q(el, 'a[aria-label="Edit: Kitchen agent"]')!);
    await flush(el);
    const editor = q(el, "[data-test=edit-agent-modal]")!;
    expect(editor.textContent).toContain("Last heard from:");
    expect(timeSentence(editor).at).toBe(agents[0]!.lastSeenAt);
    await clickAndAwaitClose(el, "edit-agent-modal", "cancel-edit-agent");
    await selectTab(el, "printers");
    expect(timeSentence(q(el, "[data-test=printer-last-seen-p3]"))).toEqual({
      text: "Seen on Kitchen agent · {time}",
      at: "2023-11-14T22:13:20.000Z",
    });
  });

  it("updates elapsed times in the three printer tables without losing saved columns or reading again", async () => {
    setLocale("en-GB");
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date(2026, 11, 5, 23, 59, 59));
    onTestFinished(() => {
      cleanupWidgets();
      vi.useRealTimers();
    });
    const at = new Date(2026, 11, 5, 23, 59).toISOString();
    const savedColumns = "waitron.printers.jobs.table:columns";
    localStorage.setItem(savedColumns, JSON.stringify({ attempts: false }));
    const api = stubApi({
      listAgents: vi.fn().mockResolvedValue([{ ...agents[0]!, lastSeenAt: at }]),
      listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, lastPrintAt: at }]),
      listRecentJobs: vi.fn().mockResolvedValue([{ ...jobs[1]!, createdAt: at, deliveredAt: at }]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await vi.advanceTimersByTimeAsync(0);
    await settleTree(el.shadowRoot!);

    const body = (table: string) =>
      q(el, `[data-test=${table}]`)!.shadowRoot!.querySelector("tbody")!;
    const times = () =>
      ["agents-table", "printers-table", "jobs-table"].map((table) =>
        [...body(table).querySelectorAll("td")]
          .map(timeWords)
          .filter((words) => words !== undefined),
      );
    expect(times()).toEqual([["Now"], ["0 min ago"], ["0 min ago", "0 min ago"]]);
    await vi.advanceTimersByTimeAsync(1000);
    await settleTree(el.shadowRoot!);
    expect(times()).toEqual([["Yesterday"], ["1 min ago"], ["1 min ago", "1 min ago"]]);
    const jobsRoot = q(el, "[data-test=jobs-table]")!.shadowRoot!;
    expect(jobsRoot.querySelector<HTMLInputElement>("input[data-column=attempts]")?.checked).toBe(
      false,
    );
    expect(localStorage.getItem(savedColumns)).toBe(JSON.stringify({ attempts: false }));
    expect(api.listAgents).toHaveBeenCalledTimes(1);
    expect(api.listPrinters).toHaveBeenCalledTimes(1);
    expect(api.listRecentJobs).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      tab: "agents",
      table: "agents-table",
      viewKey: "waitron.printers.agents.table",
      choices: ["host", "printers", "bluetooth", "lastSeen"],
      hide: "host",
      label: () => t("printers.agent_runs_on"),
    },
    {
      tab: "printers",
      table: "printers-table",
      viewKey: "waitron.printers.table",
      choices: ["prints", "reachedThrough", "paper", "agent", "pending", "lastPrint"],
      hide: "lastPrint",
      label: () => t("printers.list_last_printed"),
    },
    {
      tab: "queue",
      table: "jobs-table",
      viewKey: "waitron.printers.jobs.table",
      choices: ["status", "attempts", "queued", "delivered"],
      hide: "attempts",
      label: () => t("printers.job_attempts"),
    },
  ])(
    "offers the $tab table's columns but the name and the actions in a translated column chooser, and remembers a hidden one",
    async ({ tab, table: testId, viewKey, choices, hide, label }) => {
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
        api: stubApi(),
      });
      await flush(el);
      await selectTab(el, tab);
      const table = q(el, `[data-test="${testId}"]`) as HTMLElement & {
        updateComplete: Promise<unknown>;
      };
      const root = table.shadowRoot!;
      expect(root.querySelector(".columns-trigger")?.getAttribute("aria-label")).toBe(
        t("table.customise_columns"),
      );
      expect(
        [...root.querySelectorAll<HTMLInputElement>("input[data-column]")].map((box) => [
          box.dataset.column,
          box.checked,
        ]),
      ).toEqual(choices.map((key) => [key, !["paper", "agent", "pending"].includes(key)]));
      const headerLabels = () =>
        [...root.querySelectorAll("thead th")].map((th) =>
          th.textContent!.replace(/[▲▼]/g, "").trim(),
        );
      const before = headerLabels();
      expect(before).toContain(label());
      const box = root.querySelector<HTMLInputElement>(`input[data-column="${hide}"]`)!;
      box.checked = false;
      box.dispatchEvent(new Event("change"));
      await table.updateComplete;
      expect(headerLabels()).toEqual(before.filter((text) => text !== label()));
      expect(JSON.parse(localStorage.getItem(`${viewKey}:columns`)!)).toEqual({ [hide]: false });
    },
  );

  it("renders each printer's transport and derived connection mode", async () => {
    showOptionalPrinterColumns("agent");
    const api = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    expect(text(el, "[data-test=printer-agent-p1]")).toBe("—");
    expect(text(el, "[data-test=printer-agent-p2]")).toBe("—");
    printerRowLink(el, "p1").click();
    await flush(el);
    expect(text(el, "[data-test=printer-transport-p1]")).toBe("Red · 10.0.0.9");
    expect(text(el, "[data-test=printer-detail-connected-through]")).toBe("—");
    await closeDetails(el);
    printerRowLink(el, "p2").click();
    await flush(el);
    expect(text(el, "[data-test=printer-transport-p2]")).toBe("Sondeo en la nube · poll-1");
    expect(text(el, "[data-test=printer-detail-connected-through]")).toBe("Directa (sin agente)");
    await closeDetails(el);
    printerRowLink(el, "p3").click();
    await flush(el);
    expect(text(el, "[data-test=printer-detail-connected-through]")).toBe("Kitchen agent (USB)");
  });

  it("ignores saved sort and filter settings for removed printer columns", async () => {
    sessionStorage.setItem(
      "waitron.printers.table",
      JSON.stringify({
        sortKey: "connection",
        sortDirection: "descending",
        filters: { address: "10.0.0.9", status: "" },
      }),
    );
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await selectTab(el, "printers");
    for (const id of ["p1", "p2", "p3"])
      expect(q(el, `[data-test=printer-row-${id}]`)).not.toBeNull();
    expect(
      q(el, '[data-test="printers-table"]')!.shadowRoot!.querySelector('[name="status-filter"]'),
    ).toBeNull();
    expect(
      (q(el, "[data-test=printers-table]") as import("@waitron/ui").WtDataTable).sortKey,
    ).not.toBe("connection");
  });

  it("renders each job's status, attempts, resolved printer and last error", async () => {
    await showWideTables();
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    expect(text(el, "[data-test=job-status-j1]")).toBe(
      codeMessage("print_job.delivery_failed", "es-ES"),
    );
    expect(text(el, "[data-test=job-attempts-j1]")).toContain("2");
    expect(text(el, "[data-test=job-printer-j1]")).toBe("Kitchen"); // resolved from the printer list
    expect(text(el, "[data-test=job-error-j1]")).toBe(codeMessage("print_job.delivery_failed"));
    expect(text(el, "[data-test=job-send-attempts-j1]")).toBe(
      "La impresión falló en Kitchen. Se ha intentado 2 veces.",
    );
    expect(q(el, "[data-test=job-error-j2]")).toBeNull();
  });

  it("shows the empty placeholders when there are no agents, printers or jobs", async () => {
    const api = stubApi({
      listAgents: vi.fn().mockResolvedValue([]),
      listPrinters: vi.fn().mockResolvedValue([]),
      listRecentJobs: vi.fn().mockResolvedValue([]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    expect(
      (q(el, "[data-test=agents-table]") as import("@waitron/ui").WtDataTable).emptyMessage,
    ).toBe(t("printers.no_agents", "es-ES"));
    expect(q(el, "[data-test=printers-table]")).toBeTruthy();
    expect(
      (q(el, "[data-test=jobs-table]") as import("@waitron/ui").WtDataTable).emptyMessage,
    ).toBe(t("printers.no_jobs", "es-ES"));
  });

  it("shows a localised error banner when the initial load is rejected (and never rejects)", async () => {
    const api = stubApi({ listPrinters: vi.fn().mockRejectedValue({ code: "server.internal" }) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    expect(panelWords(tablePanel(el, "printers-table"))).toBe(
      t("printers.refresh_failed", "es-ES"),
    );
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
  });

  // ── Agents: the pairing window ───────────────────────────────────────────────────────────────────

  it("loads the pairing window and the print-agent join queue on connect", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    expect(api.pairingMode).toHaveBeenCalledTimes(1);
    expect(api.joinRequests).toHaveBeenCalledWith("print_agent");
  });

  it("opens the window automatically and shows when it lapses", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    expect(q(el, ".setup-steps")!.previousElementSibling?.matches("p.hint")).not.toBe(true);
    expect(api.takePairingHold).toHaveBeenCalledOnce();
    expect(timeSentence(q(el, "[data-test=pairing-until]"))).toEqual({
      text: t("printers.pairing_closes", "es-ES"),
      at: "2026-09-08T10:20:00.000Z",
    });
    expect(q(el, "[data-test=pairing-open]")).toBeNull();
    expect(q(el, "[data-test=pairing-extend]")).toBeNull();
    expect(q(el, "[data-test=pairing-close]")).toBeNull();
  });

  it("says in the session's language how soon the window closes, with the exact time on hand", async () => {
    const before = currentLocale();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-09-08T10:15:30.000Z"));
    try {
      for (const [locale, sentence, exact] of [
        ["en-GB", "Open: closes in 4 minutes", "8 Sep 2026 10:20"],
        ["es-ES", "Abierto: se cierra dentro de 4 minutos", "8 sep 2026 10:20"],
      ] as const) {
        setLocale(locale);
        const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
          api: stubApi(),
        });
        await flush(el);
        q(el, "[data-test=open-add-agent]")!.click();
        await flush(el);
        const until = q(el, "[data-test=pairing-until]")!;
        const time = until.querySelector("wt-relative-time")!;
        await time.updateComplete;
        expect(time.future).toBe(true);
        const words = time.shadowRoot!.querySelector("time")!.textContent!.trim();
        expect(timeSentence(until).text.replace("{time}", words)).toBe(sentence);
        const button = time.shadowRoot!.querySelector("button")!;
        const tip = time.shadowRoot!.getElementById(button.getAttribute("aria-describedby")!)!;
        expect(tip.textContent!.trim()).toBe(exact);
        button.click();
        expect(tip.matches(":popover-open")).toBe(true);
        cleanupWidgets();
      }
    } finally {
      vi.useRealTimers();
      setLocale(before);
    }
  });

  it("gives the window's closing time in the venue's time zone, not the browser's", async () => {
    const before = currentLocale();
    try {
      setLocale("en-GB");
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
        api: stubApi({
          pairingMode: vi.fn().mockResolvedValue({ ...SHUT, timeZone: "Pacific/Auckland" }),
        }),
      });
      await flush(el);
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);
      const time = q(el, "[data-test=pairing-until]")!.querySelector("wt-relative-time")!;
      await time.updateComplete;
      const button = time.shadowRoot!.querySelector("button")!;
      const tip = time.shadowRoot!.getElementById(button.getAttribute("aria-describedby")!)!;
      // In UTC the same instant reads "8 Sep 2026 10:20".
      expect(tip.textContent!.trim()).toBe("8 Sep 2026 22:20");
    } finally {
      setLocale(before);
    }
  });

  it("shows an error banner when opening the window is rejected", async () => {
    const api = stubApi({
      takePairingHold: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    expect((el as unknown as { errorKey: string | null }).errorKey).toBe(
      "authorization.not_permitted",
    );
  });

  // ── Agents: the join queue ───────────────────────────────────────────────────────────────────────

  it("lists a waiting agent by the name it asked for, and shows the setup-page hint with this origin", async () => {
    pinPrinterDay();
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    expect(text(el, "[data-test=join-label-j1]")).toBe("kitchen-pi");
    const asked = q(el, "[data-test=join-asked-j1]");
    expect(asked?.textContent?.trim()).toBe("Solicitó");
    expect(timeWords(asked)).toBe("hace 88 días");
    expect(text(el, "[data-test=join-origin]")).toBe(window.location.origin);
  });

  it.each(["en", "es-ES", "ca-ES", "ca-ES-valencia"] as const)(
    "shows a previously denied agent below new requests in %s",
    async (locale) => {
      const previous = currentLocale();
      setLocale(locale);
      onTestFinished(() => setLocale(previous));
      const label = t("printers.join_previously_denied", locale);
      const api = stubApi({
        joinRequests: vi.fn().mockResolvedValue([
          {
            id: "new",
            kind: "print_agent",
            label: "Counter agent",
            createdAt: "2026-09-08T10:02:00Z",
          },
          {
            id: "denied",
            kind: "print_agent",
            label: "Kitchen agent",
            createdAt: "2026-09-08T10:01:00Z",
            previouslyDenied: true,
          },
        ]),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);
      const rows = [...q(el, "[data-test=join-panel]")!.querySelectorAll("li")];
      expect(rows.map((row) => row.dataset.test)).toEqual(["join-row-new", "join-row-denied"]);
      expect(rows[0]!.textContent).not.toContain(label);
      expect(rows[1]!.textContent).toContain(label);
      expect(text(el, "[data-test=join-review-denied]")).toBe(t("devices.pair", locale));
    },
  );

  it("never renders the request's verification number in the pending list", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    const panel = q(el, "[data-test=join-panel]")!;
    expect(panel.textContent).toContain("kitchen-pi");
    expect(panel.textContent).not.toContain(REAL_NUMBER);
    expect(panel.querySelectorAll("[data-choice]")).toHaveLength(0);
    expect(api.joinChallenge).not.toHaveBeenCalled();
  });

  it("shows the empty placeholder when nothing is waiting to join", async () => {
    const api = stubApi({ joinRequests: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    expect(text(el, "[data-test=no-join-requests]")).toBe(t("printers.join_none", "es-ES"));
    expect(text(el, "[data-test=no-join-requests] .empty-read-message")).toBe(
      t("printers.join_none", "es-ES"),
    );
  });

  it("frames the sentence when nothing is waiting to join", async () => {
    const api = stubApi({ joinRequests: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    expectFramed(q(el, "[data-test=no-join-requests] .empty-read-message")!);
  });

  it.each([
    ["one agent asking", () => Promise.resolve(pending), "[data-test=join-row-j1]"],
    ["nothing asking", () => Promise.resolve([]), "[data-test=no-join-requests]"],
    ["the list loading", () => new Promise<never>(() => {}), ".read-list-shapes"],
  ])("leaves a gap above Scan with %s", async (_state, joinRequests, above) => {
    const api = stubApi({ joinRequests });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    const held = `[data-test=join-panel] ${above}`;
    await vi.waitFor(() => expect(q(el, held)).not.toBeNull());
    const gap =
      q(el, "[data-test=scan-agents]")!.getBoundingClientRect().top -
      q(el, held)!.getBoundingClientRect().bottom;
    expect(gap).toBeCloseTo(12, 0);
  });

  it("does not say nothing is asking to pair before the list is first read", async () => {
    let answer!: (rows: JoinRequestRow[]) => void;
    const read = new Promise<JoinRequestRow[]>((resolve) => {
      answer = resolve;
    });
    const api = stubApi({ joinRequests: vi.fn().mockReturnValue(read) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    expect(q(el, "[data-test=no-join-requests]")).toBeNull();
    expect(q(el, "[data-test=join-requests-loading]")).not.toBeNull();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=join-requests-loading] wt-placeholder")).not.toBeNull(),
    );

    answer([]);
    await flush(el);
    expect(text(el, "[data-test=no-join-requests] .empty-read-message")).toBe(
      t("printers.join_none", "es-ES"),
    );
    expect(q(el, "[data-test=join-requests-loading]")).toBeNull();
  });

  it("draws no grey shapes for the waiting agents beside the window's failed read", async () => {
    const api = stubApi({ joinRequests: vi.fn().mockRejectedValue({ code: "connection.failed" }) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    // Longer than the wait before the shapes are drawn.
    await new Promise((resolve) => setTimeout(resolve, 600));
    await flush(el);

    expect(panelWords(q(el, "[data-test=new-agent-modal] [data-first-read-failed]"))).toBe(
      unreachable("es-ES"),
    );
    expect(q(el, "[data-test=no-join-requests]")).toBeNull();
    expect(q(el, "[data-test=join-requests-loading] wt-placeholder")).toBeNull();
  });

  it("draws the waiting agents again when the window's own scan answers after the page's read failed", async () => {
    const api = stubApi({
      joinRequests: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(pending),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    expect(q(el, "[data-test=join-row-j1]")).not.toBeNull();
  });

  it("keeps the waiting list drawn while the page reads again after Add", async () => {
    const retained = { ...agents[0]!, active: false };
    const api = stubApi({
      listAgents: vi.fn().mockResolvedValue([retained, agents[1]!]),
      allowAgent: vi.fn(async () => {
        vi.mocked(api.joinRequests).mockReturnValue(new Promise(() => {}));
      }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    const reads = vi.mocked(api.joinRequests).mock.calls.length;
    const closed = dialogClosed(q(el, "[data-test=new-agent-modal]")!);
    q(el, "[data-test=allow-agent-a1]")!.click();
    await closed;
    await vi.waitFor(() =>
      expect(vi.mocked(api.joinRequests).mock.calls.length).toBeGreaterThan(reads),
    );
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    expect(q(el, "[data-test=join-row-j1]")).not.toBeNull();
    expect(q(el, "[data-test=join-requests-loading]")).toBeNull();
  });

  it("offers full-size Deny then Pair on the waiting print agent", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    const buttons = [...q(el, "[data-test=join-row-j1]")!.querySelectorAll("wt-button")];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(["Rechazar", "Emparejar"]);
    expect(buttons.map((button) => button.variant)).toEqual(["secondary", "primary"]);
    for (const button of buttons)
      expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  });

  it("denies only on the confirming second click, then reloads the queue", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    q(el, "[data-test=join-deny-j1]")!.click();
    await el.updateComplete;
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
    expect(text(el, "[data-test=join-deny-j1]")).toBe(t("printers.join_deny_confirm", "es-ES"));

    q(el, "[data-test=join-deny-j1]")!.click();
    await flush(el);
    expect(api.denyJoinRequest).toHaveBeenCalledWith("j1");
    expect(api.joinRequests).toHaveBeenCalledTimes(3);
  });

  // ── Agents: the accept dialog ────────────────────────────────────────────────────────────────────

  it("opens a row and renders the three numbers as buttons, immediately tappable", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);

    expect(api.joinChallenge).toHaveBeenCalledWith("j1");
    const buttons = Array.from(el.shadowRoot!.querySelectorAll("[data-choice]"));
    expect(buttons.map((b) => b.getAttribute("data-choice"))).toEqual(CHOICES);
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(CHOICES);
    expect(
      (q(el, `[data-choice="${REAL_NUMBER}"]`) as import("@waitron/ui").WtButton).disabled,
    ).toBe(false);
  });

  it("accepts with the tapped number, then closes the dialog and reloads the queue and agents", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);

    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await flush(el);

    expect(api.acceptPrintAgentJoinRequest).toHaveBeenCalledWith("j1", { choice: REAL_NUMBER });
    expect(q(el, "[data-test=join-dialog]")).toBeNull();
    expect(api.listAgents).toHaveBeenCalledTimes(2);
    expect(api.joinRequests).toHaveBeenCalledTimes(3);
  });

  it.each([
    [320, "default"],
    [320, "130%"],
    [390, "default"],
    [390, "130%"],
  ] as const)(
    "shows the tapped number as sending, and holds the other numbers, until the accept answers, at %i px with %s text",
    async (width, textSize) => {
      const text130 = textSize === "130%";
      const { innerWidth, innerHeight } = window;
      onTestFinished(async () => {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
          (sheet) => sheet !== TEXT_130_SHEET,
        );
        await page.viewport(innerWidth, innerHeight);
      });
      await page.viewport(width, 844);
      if (text130) document.adoptedStyleSheets = [...document.adoptedStyleSheets, TEXT_130_SHEET];
      let answer!: () => void;
      const api = stubApi({
        acceptPrintAgentJoinRequest: vi.fn().mockReturnValue(
          new Promise<void>((resolve) => {
            answer = resolve;
          }),
        ),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);
      q(el, "[data-test=join-review-j1]")!.click();
      await flush(el);

      const choice = (number: string) =>
        q(el, `[data-choice="${number}"]`) as import("@waitron/ui").WtButton;
      const boxes = () =>
        CHOICES.map((number) => {
          const { left, top, width, height } = choice(number).getBoundingClientRect();
          return { left, top, width, height };
        });
      const before = boxes();
      const modal = q(el, "[data-test=join-dialog]")!
        .shadowRoot!.querySelector("dialog")!
        .getBoundingClientRect();
      expect(before[0]!.left).toBeGreaterThan(modal.left);
      expect(before[2]!.left + before[2]!.width).toBeLessThan(modal.right);
      // The digits' ink: the text's own box is taller than the line it is drawn on.
      const digits = () => {
        const range = document.createRange();
        range.selectNodeContents(choice(REAL_NUMBER));
        const { left, right, top } = range.getBoundingClientRect();
        const { fontWeight, fontSize, fontFamily } = getComputedStyle(
          choice(REAL_NUMBER).shadowRoot!.querySelector("button")!,
        );
        const pen = document.createElement("canvas").getContext("2d")!;
        pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
        const ink = pen.measureText(REAL_NUMBER);
        const baseline = top + ink.fontBoundingBoxAscent;
        return {
          left,
          right,
          top: baseline - ink.actualBoundingBoxAscent,
          bottom: baseline + ink.actualBoundingBoxDescent,
        };
      };
      q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
      await flush(el);
      expect(choice(REAL_NUMBER).loading).toBe(true);
      const spinner = choice(REAL_NUMBER)
        .shadowRoot!.querySelector("wt-spinner")!
        .getBoundingClientRect();
      expect(boxes()).toEqual(before);
      const button = choice(REAL_NUMBER).getBoundingClientRect();
      const clear = 4;
      for (const [name, part] of Object.entries({ spinner, digits: digits() })) {
        expect(part.left, name).toBeGreaterThanOrEqual(button.left + clear);
        expect(part.right, name).toBeLessThanOrEqual(button.right - clear);
        expect(part.top, name).toBeGreaterThanOrEqual(button.top + clear);
        expect(part.bottom, name).toBeLessThanOrEqual(button.bottom - clear);
      }
      for (const other of CHOICES.filter((number) => number !== REAL_NUMBER)) {
        expect(choice(other).loading).toBe(false);
        expect(choice(other).disabled).toBe(true);
      }
      answer();
      await flush(el);
      expect(q(el, "[data-test=join-dialog]")).toBeNull();
    },
  );

  it.each(["approval", "denial"])(
    "lets an in-flight agent %s finish before releasing the pairing hold",
    async (decision) => {
      let answer!: () => void;
      const pending = new Promise<void>((resolve) => {
        answer = resolve;
      });
      const api = stubApi({
        acceptPrintAgentJoinRequest: vi.fn().mockReturnValue(pending),
        denyJoinRequest: vi.fn().mockReturnValue(pending),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      await selectTab(el, "agents");
      try {
        await userEvent.click(q(el, "[data-test=open-add-agent]")!);
        await flush(el);
        if (decision === "approval") {
          await userEvent.click(q(el, "[data-test=join-review-j1]")!);
          await flush(el);
          await userEvent.click(q(el, `[data-choice="${REAL_NUMBER}"]`)!);
          expect(api.acceptPrintAgentJoinRequest).toHaveBeenCalledOnce();
          await userEvent.click(q(el, "[data-test=join-cancel]")!);
          await flush(el);
        } else {
          await userEvent.click(q(el, "[data-test=join-deny-j1]")!);
          await flush(el);
          await userEvent.click(q(el, "[data-test=join-deny-j1]")!);
          expect(api.denyJoinRequest).toHaveBeenCalledOnce();
        }
        await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
        expect(api.releasePairingHold).not.toHaveBeenCalled();
      } finally {
        answer();
        await flush(el);
      }
      expect(api.releasePairingHold).toHaveBeenCalledOnce();
    },
  );

  // A wrong tap has already denied the request server-side.
  it("treats a mismatch as terminal: the row goes, and the banner says the number did not match", async () => {
    const api = stubApi({
      acceptPrintAgentJoinRequest: vi.fn().mockRejectedValue({ code: "device.join_mismatch" }),
      joinRequests: vi
        .fn()
        .mockResolvedValueOnce(pending)
        .mockResolvedValueOnce(pending)
        .mockResolvedValue([]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);

    q(el, '[data-choice="12"]')!.click();
    await flush(el);

    expect(q(el, "[data-test=join-row-j1]")).toBeNull();
    expect(q(el, "[data-test=join-dialog]")).toBeNull();
    const banner = q(el, "[role=alert]")?.textContent;
    expect(banner).toContain(codeMessage("device.join_mismatch", "es-ES"));
    expect(banner).not.toContain("device.join_mismatch");
    expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe(
      codeMessage("device.join_mismatch", "es-ES"),
    );
    expect(topAlertOf(el, "new-agent-modal")).toBeNull();
  });

  it("keeps the dialog open on a recoverable accept fault", async () => {
    const api = stubApi({
      acceptPrintAgentJoinRequest: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);

    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await flush(el);

    expect(q(el, "[data-test=join-dialog]")).toBeTruthy();
    expect(await bottomOf(el, footerOf("join-dialog"))).toBe(
      codeMessage("server.internal", "es-ES"),
    );
    expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe("");
  });

  it("clears an accept refusal when the join window is opened again", async () => {
    const api = stubApi({
      acceptPrintAgentJoinRequest: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await flush(el);
    expect(await bottomOf(el, footerOf("join-dialog"))).toBe(
      codeMessage("server.internal", "es-ES"),
    );
    q(el, "[data-test=join-cancel]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    expect(await bottomOf(el, footerOf("join-dialog"))).toBe("");
  });

  /** Opens Add a print agent with its poll held: each `pollJoins` is one read. */
  async function openPolledAgentModal(api: DashboardApi): Promise<PrintersScreen> {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => {
      el.remove();
      vi.useRealTimers();
    });
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    return el;
  }
  async function pollJoins(el: PrintersScreen): Promise<void> {
    const reads = vi.mocked(el.api.joinRequests).mock.calls.length;
    await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
    expect(el.api.joinRequests).toHaveBeenCalledTimes(reads + 1);
    await flush(el);
  }

  it("keeps the join window and its refusal when the request then leaves the waiting list", async () => {
    const api = stubApi({
      acceptPrintAgentJoinRequest: vi.fn().mockRejectedValue({ code: "join_request.not_found" }),
    });
    const el = await openPolledAgentModal(api);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await flush(el);
    const refusal = codeMessage("join_request.not_found", "es-ES");
    expect(await bottomOf(el, footerOf("join-dialog"))).toBe(refusal);

    vi.mocked(api.joinRequests).mockResolvedValue([]);
    await pollJoins(el);

    expect(q(el, "[data-test=join-row-j1]")).toBeNull();
    expect(q(el, "[data-test=join-dialog]")).not.toBeNull();
    expect(await bottomOf(el, footerOf("join-dialog"))).toBe(refusal);

    q(el, "[data-test=join-cancel]")!.click();
    await flush(el);
    expect(q(el, "[data-test=join-dialog]")).toBeNull();
    expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe("");
  });

  it("shows an accept refusal in the join window when the request left the waiting list while the number was sent", async () => {
    let refuse!: (error: unknown) => void;
    const api = stubApi({
      acceptPrintAgentJoinRequest: vi.fn().mockReturnValue(
        new Promise<void>((_, reject) => {
          refuse = reject;
        }),
      ),
    });
    const el = await openPolledAgentModal(api);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await flush(el);
    vi.mocked(api.joinRequests).mockResolvedValue([]);
    await pollJoins(el);
    expect(q(el, "[data-test=join-row-j1]")).toBeNull();

    refuse({ code: "join_request.not_found" });
    await flush(el);

    expect(q(el, "[data-test=join-dialog]")).not.toBeNull();
    expect(await bottomOf(el, footerOf("join-dialog"))).toBe(
      codeMessage("join_request.not_found", "es-ES"),
    );
  });

  it("shows a numbers refusal in the join window when the request left the waiting list while they were read", async () => {
    let refuse!: (error: unknown) => void;
    const api = stubApi({
      joinChallenge: vi.fn().mockReturnValue(
        new Promise((_, reject) => {
          refuse = reject;
        }),
      ),
    });
    const el = await openPolledAgentModal(api);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    vi.mocked(api.joinRequests).mockResolvedValue([]);
    await pollJoins(el);
    expect(q(el, "[data-test=join-row-j1]")).toBeNull();

    refuse({ code: "join_request.not_found" });
    await flush(el);

    expect(q(el, "[data-test=join-dialog]")).not.toBeNull();
    expect(await bottomOf(el, footerOf("join-dialog"))).toBe(
      codeMessage("join_request.not_found", "es-ES"),
    );
  });

  describe("a number's late answer for one agent while another agent's join window is open", () => {
    const second: JoinRequestRow = { ...pending[0]!, id: "j2", label: "Second agent" };

    async function sendThenOpenSecond() {
      let accept!: () => void;
      let refuse!: (error: unknown) => void;
      const api = stubApi({
        joinRequests: vi.fn().mockResolvedValue([...pending, second]),
        acceptPrintAgentJoinRequest: vi.fn().mockReturnValue(
          new Promise<void>((resolve, reject) => {
            accept = resolve;
            refuse = reject;
          }),
        ),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);
      q(el, "[data-test=join-review-j1]")!.click();
      await flush(el);
      q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
      await flush(el);
      q(el, "[data-test=join-cancel]")!.click();
      await flush(el);
      q(el, "[data-test=join-review-j2]")!.click();
      await flush(el);
      expect(text(el, "[data-test=join-dialog-label]")).toBe("Second agent");
      vi.mocked(api.joinRequests).mockResolvedValue([second]);
      return { el, accept, refuse };
    }

    it("keeps the second window open when the first agent's number is accepted", async () => {
      const { el, accept } = await sendThenOpenSecond();

      accept();
      await flush(el);

      expect(q(el, "[data-test=join-row-j1]")).toBeNull();
      expect(text(el, "[data-test=join-dialog-label]")).toBe("Second agent");
      expect(el.shadowRoot!.querySelectorAll("[data-choice]")).toHaveLength(3);
    });

    it("keeps the second window open when the first agent's number was wrong, and says so at Add a print agent's foot", async () => {
      const { el, refuse } = await sendThenOpenSecond();

      refuse({ code: "device.join_mismatch" });
      await flush(el);

      expect(q(el, "[data-test=join-row-j1]")).toBeNull();
      expect(text(el, "[data-test=join-dialog-label]")).toBe("Second agent");
      expect(await bottomOf(el, footerOf("join-dialog"))).toBe("");
      expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe(
        codeMessage("device.join_mismatch", "es-ES"),
      );
    });

    it("keeps another refusal of the first agent's number out of the second window", async () => {
      const { el, refuse } = await sendThenOpenSecond();

      refuse({ code: "server.internal" });
      await flush(el);

      expect(text(el, "[data-test=join-dialog-label]")).toBe("Second agent");
      expect(await bottomOf(el, footerOf("join-dialog"))).toBe("");
      expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe(
        codeMessage("server.internal", "es-ES"),
      );
    });
  });

  it.each(["accepted", "wrong"])(
    "closes a join window reopened for the same request once its number is %s",
    async (answered) => {
      let accept!: () => void;
      let refuse!: (error: unknown) => void;
      const api = stubApi({
        acceptPrintAgentJoinRequest: vi.fn().mockReturnValue(
          new Promise<void>((resolve, reject) => {
            accept = resolve;
            refuse = reject;
          }),
        ),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);
      q(el, "[data-test=join-review-j1]")!.click();
      await flush(el);
      q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
      await flush(el);
      q(el, "[data-test=join-cancel]")!.click();
      await flush(el);
      q(el, "[data-test=join-review-j1]")!.click();
      await flush(el);
      expect(q(el, "[data-test=join-dialog]")).not.toBeNull();

      if (answered === "accepted") accept();
      else refuse({ code: "device.join_mismatch" });
      await flush(el);

      expect(q(el, "[data-test=join-dialog]")).toBeNull();
    },
  );

  describe("Add a print agent's poll fails", () => {
    const refreshError = (el: PrintersScreen) =>
      panelWords(
        q(
          el,
          "[data-test=new-agent-modal] [data-test=printer-refresh-error] [data-first-read-failed]",
        ),
      );
    const failure = (code: string) =>
      code === "connection.failed" ? unreachable("es-ES") : t("printers.refresh_failed", "es-ES");

    it("takes its failure back when a later poll answers", async () => {
      const api = stubApi();
      const el = await openPolledAgentModal(api);
      vi.mocked(api.joinRequests).mockRejectedValue({ code: "connection.failed" });
      await pollJoins(el);
      expect(refreshError(el)).toBe(failure("connection.failed"));

      vi.mocked(api.joinRequests).mockResolvedValue([]);
      await pollJoins(el);

      expect(q(el, "[data-test=no-join-requests]")).not.toBeNull();
      expect(readPanels(el.shadowRoot!)).toEqual([]);
    });

    it.each(["connection.failed", "server.internal"])(
      "keeps a page read's earlier %s failure when the poll answers again",
      async (pageCode) => {
        const api = stubApi({ listAgents: vi.fn().mockRejectedValue({ code: pageCode }) });
        const el = await openPolledAgentModal(api);
        expect(refreshError(el)).toBe(failure(pageCode));
        vi.mocked(api.joinRequests).mockRejectedValue({ code: "connection.failed" });
        await pollJoins(el);
        expect(refreshError(el)).toBe(failure("connection.failed"));

        vi.mocked(api.joinRequests).mockResolvedValue([]);
        await pollJoins(el);

        expect(refreshError(el)).toBe(failure(pageCode));
      },
    );

    it("keeps a page read's failure that came after the poll's with the same code", async () => {
      let failPage!: (error: unknown) => void;
      const api = stubApi({
        listAgents: vi.fn().mockReturnValue(
          new Promise((_, reject) => {
            failPage = reject;
          }),
        ),
      });
      const el = await openPolledAgentModal(api);
      vi.mocked(api.joinRequests).mockRejectedValue({ code: "connection.failed" });
      await pollJoins(el);
      failPage({ code: "connection.failed" });
      await flush(el);

      vi.mocked(api.joinRequests).mockResolvedValue([]);
      await pollJoins(el);

      expect(refreshError(el)).toBe(failure("connection.failed"));
    });

    it("draws no grey shapes beside its failure while the page's own read is still out", async () => {
      const api = stubApi({
        joinRequests: vi
          .fn()
          .mockReturnValueOnce(new Promise(() => {}))
          .mockRejectedValue({ code: "connection.failed" }),
      });
      const el = await openPolledAgentModal(api);
      expect(refreshError(el)).toBe(failure("connection.failed"));
      // Longer than the wait before the shapes are drawn.
      await new Promise((resolve) => setTimeout(resolve, 600));
      await flush(el);

      expect(q(el, "[data-test=join-requests-loading]")).not.toBeNull();
      expect(q(el, "[data-test=join-requests-loading] wt-placeholder")).toBeNull();
    });

    it("leaves no failure of its own on the page once the window closes", async () => {
      const api = stubApi();
      const el = await openPolledAgentModal(api);
      vi.mocked(api.joinRequests).mockRejectedValue({ code: "connection.failed" });
      await pollJoins(el);
      expect(refreshError(el)).toBe(failure("connection.failed"));

      await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
      await flush(el);

      expect(readPanels(el.shadowRoot!)).toEqual([]);
    });

    it("takes its failure back when Try again reads the page again", async () => {
      const api = stubApi();
      const el = await openPolledAgentModal(api);
      vi.mocked(api.joinRequests).mockRejectedValue({ code: "connection.failed" });
      await pollJoins(el);
      expect(refreshError(el)).toBe(failure("connection.failed"));
      vi.mocked(api.joinRequests).mockResolvedValue(pending);

      q(el, "[data-test=new-agent-modal] [data-first-read-retry]")!.click();
      await flush(el);

      expect(readPanels(el.shadowRoot!)).toEqual([]);
    });

    describe.each(["the window's own poll", "the page's live read"])("%s fails later", (which) => {
      const saysNone = (el: PrintersScreen) =>
        text(el, "[data-test=join-panel]")!.includes(t("printers.join_none", "es-ES"));
      async function openThenFail(listed: JoinRequestRow[]) {
        const api = Object.assign(stubApi({ joinRequests: vi.fn().mockResolvedValue(listed) }), {
          liveData: new LiveData(),
        });
        const el = await openPolledAgentModal(api);
        const saidNone = saysNone(el);
        vi.mocked(api.joinRequests).mockRejectedValue({ code: "connection.failed" });
        if (which === "the window's own poll") await pollJoins(el);
        else {
          api.liveData.invalidate([{ type: "join_requests" }]);
          await vi.waitFor(() => expect(refreshError(el)).toBe(failure("connection.failed")));
          await flush(el);
        }
        expect(refreshError(el)).toBe(failure("connection.failed"));
        return { el, api, saidNone };
      }

      it("stops saying nothing is asking to pair until a read answers", async () => {
        const { el, api, saidNone } = await openThenFail([]);
        expect(saidNone).toBe(true);
        const panel = () => q(el, "[data-test=join-panel]")!;
        expect(saysNone(el)).toBe(false);
        expect(panel().querySelector("wt-card")).toBeNull();
        expect(text(el, "#join-waiting-title")).toBe(t("printers.join_waiting_title", "es-ES"));
        expect(panel().querySelector("[data-test=scan-agents]")).not.toBeNull();

        let answer!: (rows: JoinRequestRow[]) => void;
        vi.mocked(api.joinRequests).mockReturnValueOnce(
          new Promise((resolve) => {
            answer = resolve;
          }),
        );
        const reads = vi.mocked(api.joinRequests).mock.calls.length;
        const retry = () => retryIn(q(el, "[data-test=new-agent-modal]"))!;
        retry().click();
        await vi.waitFor(() => expect(api.joinRequests).toHaveBeenCalledTimes(reads + 1));
        await flush(el);
        expect(retry().loading).toBe(true);
        expect(saysNone(el)).toBe(false);

        answer([]);
        await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
        expect(saysNone(el)).toBe(true);
      });

      it("keeps the agents already listed", async () => {
        const { el } = await openThenFail(pending);
        expect(q(el, "[data-test=join-review-j1]")).not.toBeNull();
      });
    });

    describe("in the window opened again after its poll failed", () => {
      async function failCloseReopen(listed: JoinRequestRow[]) {
        const api = stubApi({ joinRequests: vi.fn().mockResolvedValue(listed) });
        const el = await openPolledAgentModal(api);
        vi.mocked(api.joinRequests).mockRejectedValue({ code: "connection.failed" });
        await pollJoins(el);
        expect(refreshError(el)).toBe(failure("connection.failed"));
        await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
        await flush(el);

        let answer!: (rows: JoinRequestRow[]) => void;
        vi.mocked(api.joinRequests).mockReturnValue(
          new Promise((resolve) => {
            answer = resolve;
          }),
        );
        q(el, "[data-test=open-add-agent]")!.click();
        await flush(el);
        expect(readPanels(el.shadowRoot!)).toEqual([]);
        return { el, answer };
      }

      it("does not say nothing is asking to pair until a read answers", async () => {
        const { el, answer } = await failCloseReopen([]);
        expect(q(el, "[data-test=no-join-requests]")).toBeNull();
        expect(q(el, "[data-test=join-requests-loading]")).not.toBeNull();

        answer([]);
        await flush(el);
        expect(text(el, "[data-test=no-join-requests]")).toBe(t("printers.join_none", "es-ES"));
      });

      it("still lists the agents listed before", async () => {
        const { el } = await failCloseReopen(pending);
        expect(q(el, "[data-test=join-review-j1]")).not.toBeNull();
      });
    });

    describe("while the page's first read of the same requests is still out", () => {
      async function openWithReadOut() {
        let answerFirst!: (rows: JoinRequestRow[]) => void;
        const api = Object.assign(
          stubApi({
            joinRequests: vi
              .fn()
              .mockReturnValueOnce(
                new Promise((resolve) => {
                  answerFirst = resolve;
                }),
              )
              .mockRejectedValue({ code: "connection.failed" }),
          }),
          { liveData: new LiveData() },
        );
        const el = await openPolledAgentModal(api);
        expect(refreshError(el)).toBe(failure("connection.failed"));
        return { el, api, answerFirst };
      }

      it("keeps its failure when that earlier read answers, until a live read sent since does", async () => {
        const { el, api, answerFirst } = await openWithReadOut();
        answerFirst(pending);
        await flush(el);
        expect(q(el, "[data-test=join-review-j1]")).not.toBeNull();
        expect(refreshError(el)).toBe(failure("connection.failed"));
        expect(readPanels(el.shadowRoot!)).toHaveLength(1);

        vi.mocked(api.joinRequests).mockResolvedValue(pending);
        api.liveData.invalidate([{ type: "join_requests" }]);
        await flush(el);
        expect(readPanels(el.shadowRoot!)).toEqual([]);
      });

      it("takes its failure back when Try again's read answers", async () => {
        const { el, api } = await openWithReadOut();
        vi.mocked(api.joinRequests).mockResolvedValue(pending);
        retryIn(q(el, "[data-test=new-agent-modal]"))!.click();
        await flush(el);
        expect(readPanels(el.shadowRoot!)).toEqual([]);
      });
    });
  });

  it("clears an accept refusal while another tapped number is being sent", async () => {
    const api = stubApi({
      acceptPrintAgentJoinRequest: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockReturnValue(new Promise(() => {})),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await flush(el);
    expect(await bottomOf(el, footerOf("join-dialog"))).not.toBe("");

    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await flush(el);

    expect(api.acceptPrintAgentJoinRequest).toHaveBeenCalledTimes(2);
    expect(await bottomOf(el, footerOf("join-dialog"))).toBe("");
  });

  it("shows an accept refusal at Add a print agent's foot once the join window has closed", async () => {
    let refuse!: (error: unknown) => void;
    const api = stubApi({
      acceptPrintAgentJoinRequest: vi.fn().mockReturnValue(
        new Promise<void>((_, reject) => {
          refuse = reject;
        }),
      ),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await flush(el);
    q(el, "[data-test=join-cancel]")!.click();
    await flush(el);

    refuse({ code: "server.internal" });
    await flush(el);

    expect(q(el, "[data-test=join-dialog]")).toBeNull();
    expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe(
      codeMessage("server.internal", "es-ES"),
    );
  });

  it("shows a failed list read after an accepted number at Add a print agent's foot", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    vi.mocked(api.listAgents).mockRejectedValue({ code: "connection.failed" });

    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await flush(el);

    expect(q(el, "[data-test=join-dialog]")).toBeNull();
    expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe(
      codeMessage("connection.failed", "es-ES"),
    );
  });

  it("reopens a row without re-fetching its numbers — the set is fixed server-side", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    q(el, "[data-test=join-cancel]")!.click();
    await el.updateComplete;
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);

    expect(api.joinChallenge).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.querySelectorAll("[data-choice]")).toHaveLength(3);
  });

  it("shows an error banner when the challenge fetch is rejected", async () => {
    const api = stubApi({
      joinChallenge: vi.fn().mockRejectedValue({ code: "join_request.not_found" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);

    expect(q(el, "[data-test=join-dialog]")).not.toBeNull();
    expect(await bottomOf(el, footerOf("join-dialog"))).toBe(
      codeMessage("join_request.not_found", "es-ES"),
    );
    expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe("");
    expect(q(el, "[data-test=join-numbers-loading]")).toBeNull();
  });

  it.each([false, true])("draws grey number shapes with list failure %s", async (failed) => {
    const api = stubApi({ joinChallenge: vi.fn().mockReturnValue(new Promise(() => {})) });
    if (failed) vi.mocked(api.listAgents).mockRejectedValue({ code: "connection.failed" });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);

    expect(readPanels(q(el, "[data-test=join-dialog]")!)).toHaveLength(failed ? 1 : 0);
    expect(q(el, "[data-test=join-dialog] [data-test=join-numbers-loading]")).not.toBeNull();
    await vi.waitFor(() => expect(numberShapesSeen(el)).toBe(3));
    expect(q(el, "[data-test=join-numbers-loading] [role=group]")).toBeNull();
    expect(q(el, "[data-test=join-numbers-loading] [aria-labelledby]")).toBeNull();
  });

  it.each([
    [390, "en-GB"],
    [1280, "en-GB"],
    [390, "es-ES"],
    [1280, "es-ES"],
  ])(
    "keeps the join window one size from opening to its numbers at %i px in %s",
    async (width, locale) => {
      const before = currentLocale();
      const { innerWidth, innerHeight } = window;
      setLocale(locale);
      await page.viewport(width, 800);
      onTestFinished(async () => {
        vi.useRealTimers();
        setLocale(before);
        await page.viewport(innerWidth, innerHeight);
      });
      let answer!: (value: { choices: string[] }) => void;
      const api = stubApi({
        joinChallenge: () => new Promise((resolve) => (answer = resolve)),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);

      const drawn = async () => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await el.updateComplete;
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      };
      const prompt = () =>
        [...q(el, "[data-test=join-dialog]")!.querySelectorAll("p")].find(
          (line) => line.textContent === t("printers.join_match_prompt"),
        );
      const measure = () => {
        const box = q(el, "[data-test=join-dialog]")!
          .shadowRoot!.querySelector("dialog")!
          .getBoundingClientRect();
        const line = prompt()!.getBoundingClientRect();
        return { width: box.width, height: box.height, promptTop: line.top - box.top };
      };
      const expectSame = (now: ReturnType<typeof measure>, then: ReturnType<typeof measure>) => {
        for (const side of ["width", "height", "promptTop"] as const)
          expect(Math.abs(now[side] - then[side]), side).toBeLessThanOrEqual(1);
      };

      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      q(el, "[data-test=join-review-j1]")!.click();
      await drawn();
      expect(numberShapesSeen(el)).toBe(0);
      expect(prompt()).toBeDefined();
      const quiet = measure();

      vi.advanceTimersByTime(300);
      await drawn();
      expect(numberShapesSeen(el)).toBe(3);
      const shapes = measure();
      const shapeBoxes = [
        ...q(el, "[data-test=join-numbers-loading]")!.querySelectorAll("wt-placeholder"),
      ].map((shape) => shape.getBoundingClientRect());

      vi.advanceTimersByTime(4_700);
      await drawn();
      expect(
        text(el, "[data-test=join-numbers-loading] [data-stage=waiting] [role=status]"),
      ).not.toBe("");
      const notice = q(
        el,
        "[data-test=join-numbers-loading] [data-stage=waiting]",
      )!.getBoundingClientRect();
      for (const shape of shapeBoxes) {
        expect(notice.top).toBeLessThanOrEqual(shape.top);
        expect(notice.bottom).toBeGreaterThanOrEqual(shape.bottom);
      }
      expect(numberShapesSeen(el)).toBe(0);
      const waiting = measure();

      vi.useRealTimers();
      answer({ choices: ["12", "47", "83"] });
      await flush(el);
      const numbers = measure();
      const buttons = [...el.shadowRoot!.querySelectorAll("[data-choice]")].map((button) =>
        button.getBoundingClientRect(),
      );
      expect(buttons).toHaveLength(3);

      expectSame(quiet, numbers);
      expectSame(shapes, numbers);
      expectSame(waiting, numbers);
      shapeBoxes.forEach((shape, index) => {
        for (const side of ["left", "top", "width", "height"] as const)
          expect(Math.abs(shape[side] - buttons[index]![side]), side).toBeLessThanOrEqual(1);
      });
      // devices-screen.test.ts pins Devices' numbers to the same sizes.
      for (const button of buttons) {
        expect(button.width).toBeCloseTo(width === 390 ? 108 : 120, 0);
        expect(button.height).toBeCloseTo(96, 0);
      }
      const number = q(el, "[data-choice]")!.shadowRoot!.querySelector("button")!;
      expect(getComputedStyle(number).fontSize).toBe("44px");
      const body = q(el, "[data-test=join-dialog-label]")!.getBoundingClientRect();
      expect(buttons[0]!.left - body.left).toBeCloseTo(body.right - buttons[2]!.right, 0);
    },
  );

  describe.each([390, 1280])("the join window at %i px", (width) => {
    const gone = { code: "join_request.not_found" };
    const internal = { code: "server.internal" };
    const down = { code: "connection.failed" };
    const refusalShown = async (el: PrintersScreen) =>
      expect(await bottomOf(el, footerOf("join-dialog"))).not.toBe("");

    it.each<[string, Partial<DashboardApi>, (el: PrintersScreen) => void | Promise<void>]>([
      [
        "its numbers load",
        { joinChallenge: () => new Promise(() => {}) },
        (el) => expect(numberShapesSeen(el)).toBe(3),
      ],
      [
        "its numbers show",
        {},
        (el) => expect(el.shadowRoot!.querySelectorAll("[data-choice]")).toHaveLength(3),
      ],
      [
        "the box cannot be reached",
        { joinChallenge: vi.fn().mockRejectedValue(down) },
        (el) => expect(q(el, "[data-test=join-dialog] [data-stage=unreachable]")).not.toBeNull(),
      ],
      [
        "the numbers cannot be loaded",
        { joinChallenge: vi.fn().mockRejectedValue(internal) },
        (el) => expect(q(el, "[data-test=join-dialog] [data-stage=failed]")).not.toBeNull(),
      ],
      ["the numbers are refused", { joinChallenge: vi.fn().mockRejectedValue(gone) }, refusalShown],
      [
        "the tapped number is refused",
        { acceptPrintAgentJoinRequest: vi.fn().mockRejectedValue(internal) },
        async (el) => {
          q(el, `[data-choice="${REAL_NUMBER}"]`)?.click();
          await refusalShown(el);
        },
      ],
    ])("is as wide as Devices' and fits its content when %s", async (_state, over, shown) => {
      const { innerWidth, innerHeight } = window;
      await page.viewport(width, 800);
      onTestFinished(() => page.viewport(innerWidth, innerHeight));
      const { el, host } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
        api: stubApi(over),
      });
      await flush(el);
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);
      q(el, "[data-test=join-review-j1]")!.click();
      await vi.waitFor(() => shown(el));

      // devices-screen.test.ts pins Devices' number step to this size.
      const standard = document.createElement("wt-modal");
      standard.size = "standard";
      standard.open = true;
      host.append(standard);
      await standard.updateComplete;
      const bounds = (modal: HTMLElement) =>
        modal.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
      const join = bounds(q(el, "[data-test=join-dialog]")!);
      expect(join.width).toBeGreaterThan(300);
      expect(join.width).toBeCloseTo(bounds(standard).width, 0);
      expect(join.height).toBeLessThan(500);
    });
  });

  it("gives the join window's Cancel the outline Add an agent's Close has, in line with the title", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);

    const button = (test: string) =>
      q(el, `[data-test=${test}]`)!.shadowRoot!.querySelector("button")!;
    const outline = (test: string) => {
      const { borderTopColor, borderTopStyle, borderTopWidth } = getComputedStyle(button(test));
      return { borderTopColor, borderTopStyle, borderTopWidth };
    };
    expect(outline("join-cancel")).toEqual(outline("cancel-new-agent"));
    expect(text(el, "[data-test=join-cancel]")).toBe(t("action.cancel", "es-ES"));
    expect(
      q(el, "[data-test=join-dialog]")!.querySelectorAll("wt-form-actions > wt-button"),
    ).toHaveLength(1);
    const label = q(el, "[data-test=join-dialog-label]")!.getBoundingClientRect();
    expect(button("join-cancel").getBoundingClientRect().left).toBeCloseTo(label.left, 0);
  });

  it.each<[string, (el: PrintersScreen) => unknown]>([
    ["Cancel", (el) => userEvent.click(q(el, "[data-test=join-cancel]")!)],
    ["Escape", () => userEvent.keyboard("{Escape}")],
    ["a wrong number", (el) => userEvent.click(q(el, '[data-choice="12"]')!)],
  ])(
    "hides Add an agent behind the join window, and shows it again after %s",
    async (_way, leave) => {
      const api = stubApi({
        acceptPrintAgentJoinRequest: vi.fn().mockRejectedValue({ code: "device.join_mismatch" }),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);
      const behind = q(el, "[data-test=new-agent-modal]")!.shadowRoot!.querySelector("dialog")!;
      const seen = () => ({
        open: behind.open,
        opacity: getComputedStyle(behind).opacity,
        scrim: getComputedStyle(behind, "::backdrop").backgroundColor,
      });
      const alone = seen();
      expect(alone).toMatchObject({ open: true, opacity: "1" });
      expect(alone.scrim).not.toBe("rgba(0, 0, 0, 0)");

      await userEvent.click(q(el, "[data-test=join-review-j1]")!);
      await vi.waitFor(() => expect(q(el, `[data-choice="${REAL_NUMBER}"]`)).not.toBeNull());
      expect(seen()).toEqual({ open: true, opacity: "0", scrim: "rgba(0, 0, 0, 0)" });

      await leave(el);
      await vi.waitFor(() => expect(q(el, "[data-test=join-dialog]")).toBeNull());
      await vi.waitFor(() => expect(seen()).toEqual(alone));
    },
  );

  it("closes only the join window on Escape and puts focus back on the request's Pair", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    await userEvent.click(q(el, "[data-test=join-review-j1]")!);
    await vi.waitFor(() => expect(q(el, `[data-choice="${REAL_NUMBER}"]`)).not.toBeNull());

    await userEvent.keyboard("{Escape}");

    await vi.waitFor(() => expect(q(el, "[data-test=join-dialog]")).toBeNull());
    expect(q(el, "[data-test=new-agent-modal]")).not.toBeNull();
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=join-review-j1]")),
    );
  });

  it("combines a list outage with the numbers, keeping recovered choices when only the list still fails", async () => {
    const api = stubApi();
    vi.mocked(api.listAgents).mockRejectedValue({ code: "connection.failed" });
    vi.mocked(api.joinChallenge).mockRejectedValueOnce({ code: "server.internal" });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    expect(q(el, "[data-test=join-dialog] [data-stage=unreachable]")).not.toBeNull();
    q(el, "[data-test=join-dialog] [data-first-read-retry]")!.click();
    await flush(el);
    expect(api.listAgents).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelectorAll("[data-choice]")).toHaveLength(3);
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    vi.mocked(api.listAgents).mockResolvedValue(agents);
    q(el, "[data-test=join-dialog] [data-first-read-retry]")!.click();
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toHaveLength(0);
    expect(api.joinChallenge).toHaveBeenCalledTimes(2);
    expect(api.acceptPrintAgentJoinRequest).not.toHaveBeenCalled();
  });

  it("draws the numbers' failed read as the panel in the join window, and Try again reads them", async () => {
    const api = stubApi({
      joinChallenge: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue({ choices: CHOICES }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);

    expect(q(el, "[data-test=join-dialog] [data-stage=unreachable]")).not.toBeNull();
    expect(q(el, "[data-test=join-numbers-loading]")).toBeNull();
    expect(await bottomOf(el, footerOf("join-dialog"))).toBe("");
    expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe("");

    q(el, "[data-test=join-dialog] [data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelectorAll("[data-choice]")).toHaveLength(3),
    );
    expect(api.joinChallenge).toHaveBeenCalledTimes(2);
    expect(q(el, "[data-test=join-dialog] [data-first-read-failed]")).toBeNull();
    const dialog = q(el, "[data-test=join-dialog]")!;
    await vi.waitFor(() =>
      expect(dialog.shadowRoot!.activeElement?.textContent?.trim()).toBe(
        t("printers.join_dialog_title", "es-ES"),
      ),
    );
  });

  it("draws grey shapes in place of the panel while Try again reads the numbers", async () => {
    const api = stubApi({
      joinChallenge: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockReturnValue(new Promise(() => {})),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    q(el, "[data-test=join-dialog] [data-first-read-retry]")!.click();

    await vi.waitFor(() => expect(numberShapesSeen(el)).toBe(3));
    expect(q(el, "[data-test=join-dialog] [data-first-read-failed]")).toBeNull();
  });

  it("draws a numbers read that fails with server.internal as the panel, not a red line", async () => {
    const api = stubApi({
      joinChallenge: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);

    expect(text(el, "[data-test=join-dialog] [data-first-read-failed] [role=alert]")).toBe(
      t("devices.numbers_load_failed", "es-ES"),
    );
    expect(await bottomOf(el, footerOf("join-dialog"))).toBe("");
    expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe("");
  });

  it("drops a numbers refusal that arrives after the join window closed", async () => {
    let refuse!: (error: unknown) => void;
    const api = stubApi({
      joinChallenge: vi.fn().mockReturnValue(
        new Promise((_, reject) => {
          refuse = reject;
        }),
      ),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    q(el, "[data-test=join-cancel]")!.click();
    await flush(el);

    refuse({ code: "join_request.not_found" });
    await flush(el);

    const { errorKey, joinError } = el as unknown as {
      errorKey: string | null;
      joinError: string | null;
    };
    expect({ errorKey, joinError }).toEqual({ errorKey: null, joinError: null });
    expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe("");
  });

  it.each([
    ["panel", "connection.failed"],
    ["red line", "join_request.not_found"],
  ])(
    "drops the first numbers read's late %s once the join window is opened again for the same request",
    async (_drawn, code) => {
      let refuseFirst!: (error: unknown) => void;
      let answerSecond!: (value: { choices: string[] }) => void;
      const api = stubApi({
        joinChallenge: vi
          .fn()
          .mockReturnValueOnce(
            new Promise((_, reject) => {
              refuseFirst = reject;
            }),
          )
          .mockReturnValueOnce(
            new Promise((resolve) => {
              answerSecond = resolve;
            }),
          ),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);
      q(el, "[data-test=join-review-j1]")!.click();
      await flush(el);
      q(el, "[data-test=join-cancel]")!.click();
      await flush(el);
      q(el, "[data-test=join-review-j1]")!.click();
      await flush(el);
      expect(api.joinChallenge).toHaveBeenCalledTimes(2);

      refuseFirst({ code });
      await flush(el);

      expect(q(el, "[data-test=join-dialog] [data-first-read-failed]")).toBeNull();
      expect(await bottomOf(el, footerOf("join-dialog"))).toBe("");
      expect(q(el, "[data-test=join-numbers-loading]")).not.toBeNull();

      answerSecond({ choices: CHOICES });
      await flush(el);
      expect(el.shadowRoot!.querySelectorAll("[data-choice]")).toHaveLength(3);
    },
  );

  it("keeps the numbers already shown in place when the first read answers after the second", async () => {
    const answers: ((value: { choices: string[] }) => void)[] = [];
    const api = stubApi({
      joinChallenge: vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            answers.push(resolve);
          }),
      ),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    q(el, "[data-test=join-cancel]")!.click();
    await flush(el);
    q(el, "[data-test=join-review-j1]")!.click();
    await flush(el);
    const shown = () =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-choice]")].map(
        (button) => button.dataset.choice,
      );

    answers[1]!({ choices: CHOICES });
    await flush(el);
    expect(shown()).toEqual(CHOICES);

    answers[0]!({ choices: [...CHOICES].reverse() });
    await flush(el);
    expect(shown()).toEqual(CHOICES);
  });

  it("shows none of the retired generate-code controls", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    expect(q(el, "[data-test=agent-label]")).toBeNull();
    expect(q(el, "[data-test=generate-code]")).toBeNull();
    expect(q(el, "[data-test=code-panel]")).toBeNull();
    expect(q(el, "[data-test=copy-code]")).toBeNull();
  });

  it("Deletes an agent only after confirmation, then Adds its trusted identity with the saved name", async () => {
    const retained = { ...agents[0]!, active: false };
    let finishReload!: () => void;
    const api = stubApi({
      listAgents: vi.fn().mockResolvedValue(agents),
      revokeAgent: vi.fn(async () => {
        vi.mocked(api.listAgents).mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishReload = () => resolve([retained, agents[1]!]);
            }),
        );
      }),
      allowAgent: vi.fn(async () => {
        vi.mocked(api.listAgents).mockResolvedValue(agents);
      }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");
    expect(q(el, "[data-test=agent-row-a2]")).toBeNull();
    expect(
      q(el, "[data-test=agents-table]")!.shadowRoot!.querySelector('[name="status-filter"]'),
    ).toBeNull();
    q(el, "[data-test=revoke-agent-a1]")!.click();
    await flush(el);
    expect(api.revokeAgent).not.toHaveBeenCalled();
    expect(q(el, "[data-test=delete-agent-modal]")!.shadowRoot!.textContent).toContain(
      "pendientes",
    );
    expect(q(el, "[data-test=delete-cancel]")).not.toBeNull();
    q(el, "[data-test=delete-confirm]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=delete-agent-modal]")).toBeNull());
    expect(api.revokeAgent).toHaveBeenCalledExactlyOnceWith("a1");
    await vi.waitFor(() => expect(finishReload).toBeTypeOf("function"));
    try {
      expect(el.shadowRoot!.activeElement).toBe(
        q(el, '[data-test="open-add-agent"][slot="toolbar-end"]'),
      );
    } finally {
      finishReload();
    }
    await vi.waitFor(() => expect(q(el, "[data-test=agent-row-a1]")).toBeNull());
    const emptyAdd = q(el, '[data-test="open-add-agent"][slot="empty-action"]');
    expect(emptyAdd).not.toBeNull();
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(emptyAdd);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    expect(text(el, "[data-test=retained-agent-a1]")).toContain("Kitchen agent");
    expect(q(el, "[data-test=allow-agent-a2]")).not.toBeNull();
    expect(q(el, "[data-test=allow-agent-a1]")!.getAttribute("variant")).toBe("primary");
    const added = dialogClosed(q(el, "[data-test=new-agent-modal]")!);
    q(el, "[data-test=allow-agent-a1]")!.click();
    await vi.waitFor(() => expect(api.allowAgent).toHaveBeenCalledExactlyOnceWith("a1"));
    await added;
    await vi.waitFor(() => expect(q(el, "[data-test=retained-agent-a1]")).toBeNull());
    await expect.poll(() => text(el, "[data-test=agent-name-a1]")).toBe("Kitchen agent");
  });

  it.each([
    { locale: "en", del: "Delete", title: "Delete Kitchen agent?", add: "Add" },
    { locale: "es-ES", del: "Eliminar", title: "¿Eliminar Kitchen agent?", add: "Añadir" },
  ])("words agent Delete and Add in $locale", async ({ locale, del, title, add }) => {
    const before = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
        api: stubApi(),
      });
      await flush(el);
      expect(text(el, "[data-test=revoke-agent-a1]")).toBe(`${del}…`);
      q(el, "[data-test=revoke-agent-a1]")!.click();
      await flush(el);
      expect(
        deepQuery(q(el, "[data-test=delete-agent-modal]")!.shadowRoot!, "h2")!.textContent,
      ).toBe(title);
      expect(
        q(el, "[data-test=delete-agent-modal]")!.shadowRoot!.querySelector("[data-target]"),
      ).toBeNull();
      await clickAndAwaitClose(el, "delete-agent-modal", "delete-cancel");
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);
      expect(text(el, "[data-test=allow-agent-a2]")).toBe(add);
    } finally {
      setLocale(before);
    }
  });

  it("cancels an agent Delete without changing it", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=revoke-agent-a1]")!.click();
    await flush(el);
    await clickAndAwaitClose(el, "delete-agent-modal", "delete-cancel");
    expect(api.revokeAgent).not.toHaveBeenCalled();
    expect(q(el, "[data-test=agent-row-a1]")).not.toBeNull();
  });

  it("shows an error and keeps the list when an agent's Delete is rejected", async () => {
    const api = stubApi({
      revokeAgent: vi.fn().mockRejectedValue({ code: "agent.not_found" }),
      listDiscoveredPrinters: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    q(el, "[data-test=revoke-agent-a1]")!.click();
    await flush(el);
    expect(q(el, "[data-test=delete-confirm]")!.shadowRoot!.querySelector("button")!.disabled).toBe(
      false,
    );
    q(el, "[data-test=delete-confirm]")!.click();
    await flush(el);

    expect(q(el, "[data-test=delete-agent-modal]")).not.toBeNull();
    expect(q(el, "[data-test=agent-row-a1]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector('p.error[role="alert"]')).toBeNull();
    const message = await formMessageOf(
      q(el, "[data-test=delete-agent-modal]")!.shadowRoot!.querySelector<WtFormActions>(
        "wt-form-actions",
      )!,
    );
    expect(message?.textContent).toContain(codeMessage("agent.not_found", "es-ES"));
    await clickAndAwaitClose(el, "delete-agent-modal", "delete-cancel");
    expect(el.shadowRoot!.querySelector('p.error[role="alert"]')).toBeNull();
  });

  it("shows where agents run and searches by the location shown", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listAgents: vi.fn().mockResolvedValue([
          { ...agents[0]!, host: "kitchen.local" },
          activeBarAgent,
          {
            ...activeBarAgent,
            id: "a3",
            onThisBox: false,
            spare: { address: "spare.local:8443" },
          },
          { ...agents[1]!, id: "a4", active: false, onThisBox: false, spare: { address: null } },
        ]),
      }),
    });
    await flush(el);
    await selectTab(el, "agents");

    expect(text(el, "[data-test=agent-location-a1]")).toBe("kitchen.local");
    expect(q(el, "[data-test=agent-main-a1]")).toBeNull();
    expect(text(el, "[data-test=agent-location-a2]")).toContain(t("printers.agent_this_box"));
    expect(q(el, "[data-test=agent-main-a2]")?.getAttribute("tone")).toBe("current");
    expect(text(el, "[data-test=agent-location-a3]")).toContain(t("printers.agent_spare_box"));
    expect(text(el, "[data-test=agent-location-a3]")).toContain("spare.local:8443");
    expect(q(el, "[data-test=agent-main-a3]")).toBeNull();

    const table = q(el, "[data-test=agents-table]") as HTMLElement & {
      columns: { key: string; searchValue?: (row: PrintAgentRow) => string }[];
      rows: PrintAgentRow[];
    };
    const host = table.columns.find(({ key }) => key === "host")!;
    expect(host.searchValue!(table.rows[0]!)).toBe("kitchen.local");
    expect(host.searchValue!(table.rows[1]!)).toBe(t("printers.agent_this_box"));
    expect(host.searchValue!(table.rows[2]!)).toContain(t("printers.agent_spare_box"));
    expect(host.searchValue!(table.rows[2]!)).toContain("spare.local:8443");

    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    const retained = text(el, "[data-test=retained-agent-a4]");
    expect(retained).toContain(t("printers.agent_spare_box"));
    expect(retained).not.toContain(t("printers.agent_this_box"));
  });

  it("shows the saved printers each agent reaches and its reported Bluetooth status", async () => {
    await showWideTables();
    const office = pageRow({
      name: "Accounts",
      host: "office.local",
      resourcePath: "/ipp/accounts",
    });
    const bluetooth: DiscoveredPrinter = {
      ...discovered[1]!,
      printerId: "p4",
      localKey: "00:11:22:33:44:55",
      transport: "bluetooth",
      lastSeenAt: "2026-09-11T12:31:00Z",
    };
    const api = stubApi({
      listAgents: vi.fn().mockResolvedValue([
        { ...agents[0]!, bluetooth: "available" },
        { ...activeBarAgent, bluetooth: "no_controller" },
        { ...agents[0]!, id: "a3", name: "Third agent" },
      ]),
      listPrinters: vi.fn().mockResolvedValue([
        { ...printers[0]!, lastPrintAgentId: "a2" },
        {
          ...printers[0]!,
          id: "off",
          name: "Switched-off printer",
          lastPrintAgentId: "a2",
          active: false,
        },
        { ...printers[2]!, active: true },
        {
          ...printers[2]!,
          id: "p4",
          name: "Terrace belt",
          transport: "bluetooth",
          localKey: bluetooth.localKey!,
          active: true,
        },
      ]),
      listDiscoveredPrinters: vi
        .fn()
        .mockResolvedValue([
          discovered[1],
          { ...discovered[1]!, agentId: "a2", lastSeenAt: "2026-09-11T12:30:00Z", seenNow: false },
          { ...discoveredRegisteredNetwork[0]!, agentId: "a1" },
          { ...bluetooth, agentId: "a2", agentName: "Bar agent" },
          { ...bluetooth, agentId: "a1", lastSeenAt: "2026-09-11T12:30:00Z" },
          { ...bluetooth, agentId: "a3", lastSeenAt: "2026-09-11T12:30:00Z", seenNow: false },
        ]),
      listPagePrinters: vi.fn().mockResolvedValue([
        office,
        {
          ...office,
          id: "pp2",
          name: "Office labels",
          resourcePath: "/ipp/labels",
          agentId: "a2",
          agentName: "Bar agent",
        },
      ]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");

    expect(text(el, "[data-test=agent-printers-a1]")).toBe(
      "Bar USB (USB), Terrace belt (Bluetooth), Accounts",
    );
    expect(text(el, "[data-test=agent-printers-a2]")).toBe(
      "Kitchen, Terrace belt (Bluetooth), Office labels",
    );
    expect(text(el, "[data-test=agent-printers-a3]")).toBe("—");
    expect(text(el, "[data-test=agent-bluetooth-a1]")).toBe(t("printers.agent_bluetooth_on"));
    expect(text(el, "[data-test=agent-bluetooth-a2]")).toContain(t("printers.agent_bluetooth_off"));
    expect(text(el, "[data-test=agent-bluetooth-a3]")).toBe("—");
    await selectTab(el, "printers");
    const reached = q(el, "[data-test=printer-row-p4]")!
      .closest("tr")!
      .querySelector("[part=printer-reached-through]");
    expect(reached?.textContent?.trim()).toBe(
      fill("printers.name_with_transport", {
        name: "Bar agent",
        transport: "Bluetooth",
      }),
    );
  });

  it("shows only the reported reason below Bluetooth Off", async () => {
    await showWideTables();
    const reasons = [
      ["no_controller", "printers.bluetooth_unavailable.no_controller"],
      ["bluez_not_answering", "printers.bluetooth_unavailable.not_enabled"],
      ["failed", "printers.bluetooth_unavailable.failed"],
      ["dbus_unreachable", "printers.bluetooth_unavailable.dbus_unreachable"],
    ] as const;
    const api = stubApi({
      listAgents: vi.fn().mockResolvedValue(
        reasons.map(([bluetooth]) => ({
          ...agents[0]!,
          id: bluetooth,
          name: bluetooth,
          bluetooth,
        })),
      ),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");

    for (const [reason, key] of reasons) {
      const state = q(el, `[data-test=agent-bluetooth-${reason}]`)!;
      expect(state.innerText.split("\n")).toEqual([t("printers.agent_bluetooth_off"), t(key)]);
    }
  });

  it("Adds this box's retained agent and closes before its list reload finishes", async () => {
    let finishReload!: (rows: PrintAgentRow[]) => void;
    const reload = new Promise<PrintAgentRow[]>((resolve) => {
      finishReload = resolve;
    });
    const api = stubApi({
      listAgents: vi.fn().mockResolvedValueOnce(agents).mockReturnValueOnce(reload),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    expect(text(el, "[data-test=retained-agent-a2]")).toContain(t("printers.agent_this_box"));
    expect(q(el, "[data-test=allow-agent-a1]")).toBeNull();
    try {
      let didClose = false;
      const closed = dialogClosed(q(el, "[data-test=new-agent-modal]")!).then(() => {
        didClose = true;
      });
      q(el, "[data-test=allow-agent-a2]")!.click();
      await vi.waitFor(() => expect(api.listAgents).toHaveBeenCalledTimes(2));
      expect(didClose).toBe(true);
      await closed;
      expect(q(el, "[data-test=new-agent-modal]")).toBeNull();
      expect(api.allowAgent).toHaveBeenCalledExactlyOnceWith("a2");
    } finally {
      finishReload(agents);
    }
  });

  it("shows an error and keeps the list when an agent's Add is rejected", async () => {
    const api = stubApi({ allowAgent: vi.fn().mockRejectedValue({ code: "agent.not_found" }) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    q(el, "[data-test=allow-agent-a2]")!.click();
    await flush(el);
    expect(q(el, "[data-test=retained-agent-a2]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector('p.error[role="alert"]')).toBeNull();
    const message = await formMessageOf(
      q(el, "[data-test=new-agent-modal] wt-form-actions")! as WtFormActions,
    );
    expect(message?.textContent).toContain(codeMessage("agent.not_found", "es-ES"));
    await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
    expect(el.shadowRoot!.querySelector('p.error[role="alert"]')).toBeNull();
  });

  // ── Printers: discovered-device registration ───────────────────────────────────────────────────────

  it("Enter checks the address once while pending and allows retry after rejection", async () => {
    let reject!: (reason: unknown) => void;
    const probePrinterAddress = vi.fn().mockImplementation(
      () =>
        new Promise((_, fail) => {
          reject = fail;
        }),
    );
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ probePrinterAddress }),
    });
    await flush(el);
    q(el, "[data-test=open-add-printer]")!.click();
    await flush(el);
    const probePanel = q(el, "[data-test=probe-panel]") as HTMLElementTagNameMap["wt-disclosure"];
    expect(probePanel.open).toBe(false);
    q(el, "[data-test=probe-panel]")!.shadowRoot!.querySelector("button")!.click();
    await flush(el);
    const control = q(el, "[data-test=probe-host]") as import("@waitron/ui").WtInput;
    await control.updateComplete;
    const input = control.shadowRoot!.querySelector("input")!;
    input.value = "192.168.20.247";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    input.focus();
    await userEvent.keyboard("{Enter}");
    expect(probePrinterAddress).toHaveBeenCalledTimes(1);
    await userEvent.keyboard("{Enter}");
    q(el, "[data-test=probe-printer]")!.click();
    expect(probePrinterAddress).toHaveBeenCalledExactlyOnceWith({
      host: "192.168.20.247",
      port: 9100,
    });
    expect(
      q(el, "[data-test=probe-printer]")!.shadowRoot!.querySelector("button")!.ariaDisabled,
    ).toBe("true");
    reject({ code: "printer.probe_busy" });
    await flush(el);
    input.focus();
    await userEvent.keyboard("{Enter}");
    expect(probePrinterAddress).toHaveBeenCalledTimes(2);
    reject({ code: "printer.probe_busy" });
    await flush(el);
  });

  it("checks an explicit printer address while automatic discovery is running, then offers Add", async () => {
    setLocale("en-GB");
    onTestFinished(() => setLocale("es-ES"));
    const requestedAt = Date.now();
    const device: DiscoveredPrinter = {
      agentId: "a1",
      agentName: "Kitchen agent",
      transport: "network_tcp",
      host: "192.168.20.247",
      port: 9200,
      seenNow: false,
      alreadyRegistered: false,
      printerId: null,
      lastSeenAt: new Date(requestedAt).toISOString(),
    };
    const probePrinterAddress = vi.fn().mockResolvedValue({
      host: device.host,
      port: device.port,
      requestedAt,
      expiresAt: requestedAt + 30000,
    });
    const api = stubApi({ probePrinterAddress });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-printer]")!.click();
    await flush(el);
    const address = q(el, "[data-test=probe-host]");
    expect(address).not.toBeNull();
    address!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "192.168.20.247" },
        bubbles: true,
        composed: true,
      }),
    );
    q(el, "[data-test=probe-port]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "9200" }, bubbles: true, composed: true }),
    );
    (api.listDiscoveredPrinters as ReturnType<typeof vi.fn>).mockResolvedValue([device]);
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    expect(probePrinterAddress).toHaveBeenCalledWith({ host: "192.168.20.247", port: 9200 });
    expect(text(el, "[data-test=probe-status]")).toContain(t("printers.probe_found"));
    expect(t("printers.probe_found")).toBe("Printer reachable.");
    expect(api.createPrinter).not.toHaveBeenCalled();
    await addDiscovered(el, q(el, "[data-test='register-a1:192.168.20.247:9200']")!);
    await flush(el);
    expect(api.createPrinter).toHaveBeenCalledWith({
      name: "192.168.20.247",
      transport: "network_tcp",
      host: "192.168.20.247",
      port: 9200,
    });
    expect(text(el, "[data-test=probe-status]")).toContain(t("printers.probe_registered"));
  });

  it("explains that a checked address is an office printer instead of reporting it found", async () => {
    const requestedAt = Date.now();
    const device: DiscoveredPrinter = {
      agentId: "a1",
      agentName: "Kitchen agent",
      transport: "network_tcp",
      host: "192.168.20.56",
      port: 9100,
      name: "HP LaserJet",
      pagePrinter: true,
      seenNow: false,
      alreadyRegistered: false,
      printerId: null,
      lastSeenAt: new Date(requestedAt).toISOString(),
    };
    const probePrinterAddress = vi.fn().mockResolvedValue({
      host: device.host,
      port: device.port,
      requestedAt,
      expiresAt: requestedAt + 30000,
    });
    const api = stubApi({ probePrinterAddress });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-printer]")!.click();
    await flush(el);
    typeField(el, "[data-test=probe-host]", "192.168.20.56");
    typeField(el, "[data-test=probe-port]", "9100");
    (api.listDiscoveredPrinters as ReturnType<typeof vi.fn>).mockResolvedValue([device]);
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    // Fails if #setDiscovered still maps an addable office printer to "found".
    const status = text(el, "[data-test=probe-status]");
    expect(status).toBe(t("printers.probe_page_printer"));
    expect(status).not.toBe(t("printers.probe_found"));
    expect(q(el, "[data-test='register-a1:192.168.20.56:9100']")).toBeNull();
  });

  describe("closing after checking a printer address", () => {
    async function checkedReceipt({
      stale = false,
      registered = false,
      liveData,
    }: { stale?: boolean; registered?: boolean; liveData?: LiveData } = {}) {
      history.replaceState(null, "", "/printers/view/printers");
      const source = registered ? discoveredRegisteredNetwork[0]! : discoveredNetwork[0]!;
      const requestedAt = Date.now();
      const freshReport = { ...source, lastSeenAt: new Date(requestedAt).toISOString() };
      const probePrinterAddress = vi.fn().mockResolvedValue({
        host: source.host,
        port: 9100,
        requestedAt,
        expiresAt: requestedAt + 30_000,
      });
      const api = stubApi({
        liveData,
        probePrinterAddress,
        listDiscoveredPrinters: vi
          .fn()
          .mockResolvedValue([
            stale
              ? { ...source, lastSeenAt: new Date(requestedAt - 1).toISOString() }
              : freshReport,
            discovered[0]!,
          ]),
      });
      const { el } = await mountSharedPrinter(api);
      await checkPrinterAddress(el, source.host!);
      return { api, el, freshReport };
    }

    it.each([
      [false, "printers.probe_found"],
      [true, "printers.probe_registered"],
    ] as const)(
      "closes after a receipt printer answers before any Add (already added: %s)",
      async (registered, status) => {
        const { api, el } = await checkedReceipt({ registered });
        expect(text(el, "[data-test=probe-status]")).toContain(t(status));
        await closeAfterAddressCheck(el);
        expect(api.createPrinter).not.toHaveBeenCalled();
      },
    );

    it.each([false, true])(
      "keeps the discard prompt for an unchecked address (stale report: %s)",
      async (stale) => {
        const { el } = await checkedReceipt({ stale });
        expect(text(el, "[data-test=probe-status]")).toContain(
          t(stale ? "printers.probe_waiting" : "printers.probe_found"),
        );
        if (!stale) typeField(el, "[data-test=probe-port]", "9200");
        const closed = dialogClosed(q(el, "[data-test=new-printer-modal]")!);
        q(el, "[data-test=cancel-new-printer]")!.click();
        await choosePrinter(el, "discard");
        await closed;
      },
    );

    it("finishes Close when a fresh printer report resolves the pending address question", async () => {
      const liveData = new LiveData();
      const { api, el, freshReport } = await checkedReceipt({ stale: true, liveData });
      expect(text(el, "[data-test=probe-status]")).toContain(t("printers.probe_waiting"));
      for (const field of ["probe-host", "probe-port"])
        expect(q(el, `[data-test=${field}]`)!.shadowRoot!.querySelector("input")!.disabled).toBe(
          true,
        );

      const closed = vi.fn();
      q(el, "[data-test=new-printer-modal]")!.addEventListener("wt-close", closed);
      q(el, "[data-test=cancel-new-printer]")!.click();
      await expect.poll(() => questionOf(el).open).toBe(true);

      vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([freshReport]);
      liveData.invalidate([{ type: "printer_discovery" }]);
      await expect.poll(() => questionOf(el).open).toBe(false);
      await expect.poll(() => closed.mock.calls.length).toBe(1);
      expect(q(el, "[data-test=new-printer-modal]")).toBeNull();
    });

    it("closes Add a printer and opens calibration after adding a different receipt printer", async () => {
      const { api, el } = await checkedReceipt();
      expect(text(el, "[data-test=probe-status]")).toContain(t("printers.probe_found"));
      const closed = dialogClosed(q(el, "[data-test=new-printer-modal]")!);
      await addDiscovered(el, q(el, "[data-test='register-a1:SN-1']")!);
      await vi.waitFor(() =>
        expect(api.createPrinter).toHaveBeenCalledWith(
          expect.objectContaining({ transport: "usb", localKey: "SN-1" }),
        ),
      );
      await vi.waitFor(() =>
        expect(q(el, "[data-test=calibration-step-1]")?.checkVisibility()).toBe(true),
      );
      expect(q(el, "[data-test=new-printer-modal]")).toBeNull();
      await closed;
    });
  });

  it("marks the missing address and explains an invalid port after Check address", async () => {
    await showWideTables();
    const probePrinterAddress = vi.fn();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ probePrinterAddress }),
    });
    await flush(el);
    q(el, "[data-test=open-add-printer]")!.click();
    await flush(el);
    q(el, "[data-test=probe-panel]")!.shadowRoot!.querySelector("button")!.click();
    await flush(el);
    expect(q(el, "[data-test=probe-printer]")).not.toBeNull();
    q(el, "[data-test=probe-port]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "70000" }, bubbles: true, composed: true }),
    );
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    expect(probePrinterAddress).not.toHaveBeenCalled();
    expect((q(el, "[data-test=probe-host]") as unknown as { error: string }).error).toBe(
      EMPTY_REQUIRED,
    );
    expect((q(el, "[data-test=probe-port]") as unknown as { error: string }).error).toBe(
      t("printers.port_invalid"),
    );
    const host = q(el, "[data-test=probe-host]")!.getBoundingClientRect();
    const port = q(el, "[data-test=probe-port]")!.getBoundingClientRect();
    expect(host.width).toBeGreaterThan(0);
    expect(host.top).toBeCloseTo(port.top, 0);
    expect(probeMessage(el)).toBe("");
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(true);
  });

  it("ignores old inventory, times out, and accepts a fresh report on retry through passive polling", async () => {
    const requestedAt = Date.now() + 60_000; // The server's clock need not match the browser.
    const target = {
      host: "192.168.20.247",
      port: 9100,
      requestedAt,
      expiresAt: requestedAt + 30_000,
    };
    const device: DiscoveredPrinter = {
      ...discoveredNetwork[0]!,
      host: target.host,
      port: target.port,
      lastSeenAt: new Date(requestedAt - 1).toISOString(),
    };
    const list = vi.fn().mockResolvedValue([device]);
    const passive = vi.fn().mockResolvedValue([device]);
    const probe = vi.fn().mockResolvedValue(target);
    const api = stubApi({
      listDiscoveredPrinters: list,
      probePrinterAddress: probe,
      background: stubApi({ listDiscoveredPrinters: passive }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      q(el, "[data-test=probe-host]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: target.host } }),
      );
      q(el, "[data-test=probe-printer]")!.click();
      await flush(el);
      expect(text(el, "[data-test=probe-status]")).toContain(t("printers.probe_waiting"));
      await vi.advanceTimersByTimeAsync(30_000);
      await el.updateComplete;
      expect(text(el, "[data-test=probe-status]")).toContain(t("printers.probe_missing"));
      expect(passive).toHaveBeenCalled();
      passive.mockResolvedValue([{ ...device, lastSeenAt: new Date(requestedAt).toISOString() }]);
      q(el, "[data-test=probe-printer]")!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await el.updateComplete;
      expect(probe).toHaveBeenCalledTimes(2);
      expect(text(el, "[data-test=probe-status]")).toContain(t("printers.probe_found"));
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("maps a refused address to its field and ignores a late refusal after reopening", async () => {
    const probe = vi
      .fn()
      .mockRejectedValue({ code: "management.request_invalid", params: { field: "host" } });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ probePrinterAddress: probe }),
    });
    await flush(el);
    await openDiscovery(el);
    const change = () =>
      q(el, "[data-test=probe-host]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "10.0.0.49" } }),
      );
    change();
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    expect((q(el, "[data-test=probe-host]") as unknown as { error: string }).error).toBe(
      t("printers.probe_host_invalid"),
    );
    expect(probeMessage(el)).toBe("");
    let reject!: (error: unknown) => void;
    probe.mockImplementationOnce(
      () =>
        new Promise((_, r) => {
          reject = r;
        }),
    );
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
    await flush(el);
    await openDiscovery(el);
    reject({ code: "printer.probe_busy" });
    await flush(el);
    expect(q(el, "[data-test=new-printer-modal]")!.textContent).not.toContain(
      codeMessage("printer.probe_busy"),
    );
    expect(text(el, "[data-test=probe-status]")).toBe("");
  });

  it("starts new polling while an old discovery read is pending without releasing the new read's gate", async () => {
    const target = {
      host: "192.168.20.247",
      port: 9100,
      requestedAt: Date.now(),
      expiresAt: Date.now() + 30000,
    };
    let finishOld!: (rows: DiscoveredPrinter[]) => void;
    let finishNew!: (rows: DiscoveredPrinter[]) => void;
    const passive = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<DiscoveredPrinter[]>((resolve) => {
            finishOld = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<DiscoveredPrinter[]>((resolve) => {
            finishNew = resolve;
          }),
      )
      .mockResolvedValue([]);
    const api = stubApi({
      probePrinterAddress: vi.fn().mockResolvedValue(target),
      background: stubApi({ listDiscoveredPrinters: passive }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(passive).toHaveBeenCalledTimes(1);
      q(el, "[data-test=probe-host]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: target.host } }),
      );
      q(el, "[data-test=probe-printer]")!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(passive).toHaveBeenCalledTimes(2);
      finishOld(discoveredNetwork);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(passive).toHaveBeenCalledTimes(2);
      finishNew([]);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(passive).toHaveBeenCalledTimes(3);
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it.each([true, false])(
    "recognizes a registered address (active=%s) and preserves Enable",
    async (active) => {
      const row = { ...printers[0]!, active };
      const target = {
        host: row.host!,
        port: row.port!,
        requestedAt: Date.now(),
        expiresAt: Date.now() + 30000,
      };
      const device: DiscoveredPrinter = {
        ...discoveredNetwork[0]!,
        host: target.host,
        port: target.port,
        lastSeenAt: new Date(target.requestedAt).toISOString(),
        seenNow: false,
        alreadyRegistered: true,
        printerId: row.id,
      };
      const api = stubApi({
        listPrinters: vi.fn().mockResolvedValue([row]),
        listDiscoveredPrinters: vi.fn().mockResolvedValue([device]),
        probePrinterAddress: vi.fn().mockResolvedValue(target),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      await openDiscovery(el);
      q(el, "[data-test=probe-host]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: target.host } }),
      );
      q(el, "[data-test=probe-printer]")!.click();
      await flush(el);
      expect(text(el, "[data-test=probe-status]")).toContain(
        t(active ? "printers.probe_registered" : "printers.probe_found"),
      );
      const add = q(el, `[data-test='register-a1:${target.host}:${target.port}']`);
      if (active) expect(add).toBeNull();
      else {
        expect(add!.textContent).toContain(t("action.add"));
        await addDiscovered(el, add!);
        await flush(el);
        expect(api.createPrinter).toHaveBeenCalledWith({
          name: row.name,
          transport: row.transport,
          host: row.host,
          port: row.port,
        });
        expect(api.updatePrinter).not.toHaveBeenCalled();
      }
    },
  );

  it("keeps Enable for a disabled registration even when the agent marks it an office printer", async () => {
    const row = { ...printers[0]!, active: false };
    const target = {
      host: row.host!,
      port: row.port!,
      requestedAt: Date.now(),
      expiresAt: Date.now() + 30000,
    };
    const device: DiscoveredPrinter = {
      ...discoveredNetwork[0]!,
      host: target.host,
      port: target.port,
      pagePrinter: true,
      lastSeenAt: new Date(target.requestedAt).toISOString(),
      seenNow: false,
      alreadyRegistered: true,
      printerId: row.id,
    };
    const api = stubApi({
      listPrinters: vi.fn().mockResolvedValue([row]),
      listDiscoveredPrinters: vi.fn().mockResolvedValue([device]),
      probePrinterAddress: vi.fn().mockResolvedValue(target),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    const key = `${target.host}:${target.port}`;
    // The retained registration stays re-addable (conventions-ui.md): no office-printer treatment.
    expect(q(el, `[data-test='page-printer-a1:${key}']`)).toBeNull();
    expect(q(el, `[data-test='discovered-row-a1:${key}']`)!.getAttribute("part")).toBe(
      "discovered-details",
    );

    q(el, "[data-test=probe-host]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: target.host } }),
    );
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    expect(text(el, "[data-test=probe-status]")).toContain(t("printers.probe_found"));
    const add = q(el, `[data-test='register-a1:${key}']`);
    expect(add!.textContent).toContain(t("action.add"));
    await addDiscovered(el, add!);
    await flush(el);
    expect(api.createPrinter).toHaveBeenCalledWith({
      name: row.name,
      transport: row.transport,
      host: row.host,
      port: row.port,
    });
  });

  it("shows a refresh error without claiming the address failed to respond", async () => {
    const api = stubApi({
      probePrinterAddress: vi
        .fn()
        .mockResolvedValue({ host: "10.0.0.1", port: 9100, requestedAt: 0, expiresAt: 30000 }),
      background: stubApi({
        listDiscoveredPrinters: vi.fn().mockRejectedValue({ code: "management_session.expired" }),
      }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      q(el, "[data-test=probe-host]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "10.0.0.1" } }),
      );
      q(el, "[data-test=probe-printer]")!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await el.updateComplete;
      expect(q(el, "[data-test=new-printer-modal]")!.textContent).toContain(
        codeMessage("management_session.expired"),
      );
      expect(text(el, "[data-test=probe-status]")).not.toContain(t("printers.probe_missing"));
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("registers a discovered IP printer with its name, host and port only", async () => {
    const api = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue(discoveredNetwork) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    expect(api.startPrinterDiscovery).not.toHaveBeenCalled();
    await openDiscovery(el);
    expect(api.startPrinterDiscovery).toHaveBeenCalledOnce();
    expect(q(el, "[data-test=new-transport]")).toBeNull();
    expect(q(el, "[data-test=new-host]")).toBeNull();
    await addDiscovered(el, q(el, '[data-test="register-a1:10.0.0.77:9100"]')!);
    await flush(el);
    expect(api.createPrinter).toHaveBeenCalledWith({
      name: "Kitchen IP",
      transport: "network_tcp",
      host: "10.0.0.77",
      port: 9100,
    });
    const arg = vi.mocked(api.createPrinter).mock.calls[0]![0];
    expect(arg).not.toHaveProperty("agentId");
    expect(arg).not.toHaveProperty("localKey");
    expect(arg).not.toHaveProperty("pollId");
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
  });

  it("Scan shows a busy indicator and keeps re-reading the discovered list for the listen period", async () => {
    // Agents see the open window on their next poll and post results on the one after, so a single
    // read right after opening it sees nothing.
    vi.useFakeTimers();
    try {
      const api = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue(discoveredNetwork) });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;

      vi.mocked(api.listDiscoveredPrinters).mockClear();
      const button = () => q(el, "[data-test=scan-printers]")!;
      q(el, "[data-test=open-add-printer]")!.click();
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(api.startPrinterDiscovery).toHaveBeenCalledTimes(1);
      expect(api.listDiscoveredPrinters).toHaveBeenCalledTimes(1);
      expect(q(el, "[data-test=searching-printers] wt-spinner")).not.toBeNull();
      expect(button()).toBeNull();

      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(api.listDiscoveredPrinters).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS);
      await el.updateComplete;
      expect(api.listDiscoveredPrinters).toHaveBeenCalledTimes(SCAN_LISTEN_MS / SCAN_POLL_MS + 1);
      expect(api.startPrinterDiscovery).toHaveBeenCalledTimes(1);
      expect(q(el, "[data-test=searching-printers]")).toBeNull();
      expect(button().textContent?.trim()).toBe(t("printers.scan"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaving the page while Scan is listening stops the re-reads", async () => {
    vi.useFakeTimers();
    try {
      const api = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue(discoveredNetwork) });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      vi.mocked(api.listDiscoveredPrinters).mockClear();
      q(el, "[data-test=open-add-printer]")!.click();
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(api.listDiscoveredPrinters).toHaveBeenCalledTimes(2);

      el.remove();
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS);
      expect(api.listDiscoveredPrinters).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a Scan whose window opens after the page was left reads nothing", async () => {
    vi.useFakeTimers();
    try {
      let open!: (v: { discoveryUntil: number }) => void;
      const api = stubApi({
        startPrinterDiscovery: vi.fn(
          () => new Promise<{ discoveryUntil: number }>((r) => (open = r)),
        ),
        listDiscoveredPrinters: vi.fn().mockResolvedValue(discoveredNetwork),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      vi.mocked(api.listDiscoveredPrinters).mockClear();
      q(el, "[data-test=open-add-printer]")!.click();
      el.remove();
      open({ discoveryUntil: Date.now() + 60_000 });
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS);
      expect(api.listDiscoveredPrinters).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaving the page while the first read is in flight starts no listen", async () => {
    vi.useFakeTimers();
    try {
      let deliver!: (v: DiscoveredPrinter[]) => void;
      const api = stubApi({
        listDiscoveredPrinters: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockImplementation(() => new Promise<DiscoveredPrinter[]>((r) => (deliver = r))),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      vi.mocked(api.listDiscoveredPrinters).mockClear();
      q(el, "[data-test=open-add-printer]")!.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(api.listDiscoveredPrinters).toHaveBeenCalledTimes(1);

      el.remove();
      deliver(discoveredNetwork);
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS);
      expect(api.listDiscoveredPrinters).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a slow read still outstanding at the next tick is not overlapped by another", async () => {
    vi.useFakeTimers();
    try {
      let deliver!: (v: DiscoveredPrinter[]) => void;
      const api = stubApi({
        listDiscoveredPrinters: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce(discoveredNetwork)
          .mockImplementationOnce(() => new Promise<DiscoveredPrinter[]>((r) => (deliver = r)))
          .mockResolvedValue(discoveredNetwork),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      vi.mocked(api.listDiscoveredPrinters).mockClear();
      q(el, "[data-test=open-add-printer]")!.click();
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(api.listDiscoveredPrinters).toHaveBeenCalledTimes(2); // the slow one is outstanding

      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(api.listDiscoveredPrinters).toHaveBeenCalledTimes(2); // tick skipped, not overlapped
      deliver(discoveredNetwork);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(api.listDiscoveredPrinters).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  // ── Printers: register a discovered USB / Bluetooth device ─────────────────────────────────────────

  it("does not direct Bluetooth pairing to the removed setup-page controls", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    q(el, "[data-test=open-add-printer]")!.click();
    await el.updateComplete;
    expect(q(el, "[data-test=new-printer-modal]")!.textContent).not.toContain("9110");
  });

  it("registers a discovered USB printer using its advertised name", async () => {
    const api = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    await openDiscovery(el);
    expect(api.listDiscoveredPrinters).toHaveBeenCalled();
    expect(q(el, "[data-test='discovered-row-a1:SN-1']")).toBeTruthy();

    await el.updateComplete;
    await addDiscovered(el, q(el, "[data-test='register-a1:SN-1']")!);
    await flush(el);

    expect(api.createPrinter).toHaveBeenCalledWith({
      name: "EPSON TM-T20",
      transport: "usb",
      localKey: "SN-1",
    });
    const arg = vi.mocked(api.createPrinter).mock.calls[0]![0];
    expect(arg).not.toHaveProperty("agentId");
    expect(arg).not.toHaveProperty("host");
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
  });

  it("uses make and model when a discovered device has no name", async () => {
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([{ ...discovered[0], name: null }]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    await addDiscovered(el, q(el, "[data-test='register-a1:SN-1']")!);
    await flush(el);
    expect(api.createPrinter).toHaveBeenCalledWith({
      name: "Epson TM-T20",
      transport: "usb",
      localKey: "SN-1",
    });
  });

  it("greys out a discovered office printer with no report of its own with an explanation and no Add, beside a receipt printer that keeps its Add", async () => {
    const office: DiscoveredPrinter = {
      agentId: "a1",
      agentName: "Kitchen agent",
      transport: "network_tcp",
      host: "10.0.0.56",
      port: 9100,
      make: "HP",
      model: "LaserJet Pro M404",
      name: "HP LaserJet",
      pagePrinter: true,
      seenNow: false,
      alreadyRegistered: false,
      printerId: null,
      lastSeenAt: "2023-11-14T22:13:20.000Z",
    };
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([...discoveredNetwork, office]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);

    // Fails if the receipt-printer path learns to hide or disable ordinary devices.
    const receiptAdd = q(el, "[data-test='register-a1:10.0.0.77:9100']");
    expect(receiptAdd).not.toBeNull();
    expect(receiptAdd!.hasAttribute("disabled")).toBe(false);
    expect(q(el, "[data-test='page-printer-a1:10.0.0.77:9100']")).toBeNull();

    // Fails if #renderNewPrinter filters office printers out of the table instead of greying them.
    const officeRow = q(el, "[data-test='discovered-row-a1:10.0.0.56:9100']");
    expect(officeRow).not.toBeNull();
    // Fails if the Add button is still rendered for a pagePrinter device.
    expect(q(el, "[data-test='register-a1:10.0.0.56:9100']")).toBeNull();
    // Fails if the explanation is not rendered beside the device.
    expect(text(el, "[data-test='page-printer-a1:10.0.0.56:9100']")).toBe(
      t("printers.page_printer_no_answer"),
    );
    // Fails if the muted styling is dropped or applied through a class a table cell cannot see.
    const muted = getComputedStyle(officeRow!).color;
    expect(muted).not.toBe(
      getComputedStyle(q(el, "[data-test='discovered-row-a1:10.0.0.77:9100']")!).color,
    );
    const table = q(el, "[data-test=discovered-table]") as import("@waitron/ui").WtDataTable;
    expect((table.rows as DiscoveredPrinter[]).map((row) => row.host)).toEqual([
      "10.0.0.77",
      "10.0.0.56",
    ]);
  });

  it("hides active registered USB devices and shows their seen-status on the printer", async () => {
    showOptionalPrinterColumns("agent");
    const api = stubApi({
      listPrinters: vi
        .fn()
        .mockResolvedValue(printers.map((printer) => ({ ...printer, active: true }))),
      listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    await openDiscovery(el);

    expect(q(el, "[data-test='discovered-row-a1:SN-2']")).toBeNull();
    expect(q(el, "[data-test='register-a1:SN-2']")).toBeNull();
    expect(timeSentence(q(el, "[data-test=printer-last-seen-p3]"))).toEqual({
      text: fill("printers.seen_at", { agent: "Kitchen agent" }),
      at: "2023-11-14T22:13:20.000Z",
    });
    expect(q(el, "[data-test='register-a1:SN-1']")).toBeTruthy();
    expect(q(el, "[data-test=discovered-registered-SN-1]")).toBeNull();
  });

  it("keeps one agent's row for a USB printer two agents see when the other agent's report drops", async () => {
    const seenOnBoth = (agentId: string, agentName: string): DiscoveredPrinter => ({
      ...discovered[0]!,
      agentId,
      agentName,
    });
    const both = [seenOnBoth("a1", "Kitchen agent"), seenOnBoth("a2", "Bar agent")];
    const passive = vi.fn().mockResolvedValue(both);
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue(both),
      background: stubApi({ listDiscoveredPrinters: passive }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      const table = q(el, "[data-test=discovered-table]")!;
      const rows = () => [...table.shadowRoot!.querySelectorAll<HTMLElement>("tbody tr")];
      // Fails if the row key leaves out the agent: both rows share one key.
      expect(new Set(rows().map((row) => row.dataset.rowKey)).size).toBe(2);
      const barAgent = rows().find((row) => row.textContent!.includes("Bar agent"))!;

      passive.mockResolvedValue([both[1]]);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);

      // Fails if the row is told apart only by its position: the drawn row that was the first
      // agent's would be handed to the second, and the second's own row removed.
      expect(rows()).toHaveLength(1);
      expect(rows()[0]).toBe(barAgent);
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  describe("a network printer two agents see", () => {
    const seenBy = (
      agentId: string,
      agentName: string,
      overrides: Partial<DiscoveredPrinter> = {},
    ): DiscoveredPrinter => ({ ...discoveredNetwork[0]!, agentId, agentName, ...overrides });
    const tableRows = (el: PrintersScreen) =>
      (q(el, "[data-test=discovered-table]") as import("@waitron/ui").WtDataTable)
        .rows as DiscoveredPrinter[];
    async function mountSeen(
      devices: DiscoveredPrinter[],
      listAgents: PrintAgentRow[] = agents,
    ): Promise<PrintersScreen> {
      const api = stubApi({
        listDiscoveredPrinters: vi.fn().mockResolvedValue(devices),
        listAgents: vi.fn().mockResolvedValue(listAgents),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      await openDiscovery(el);
      return el;
    }

    it.each(["en-GB", "es-ES"] as const)(
      "is one row that names no agent, beside a USB and a Bluetooth printer's row for each (%s)",
      async (locale) => {
        const before = currentLocale();
        setLocale(locale);
        try {
          const usb = discovered[0]!;
          const bluetooth: DiscoveredPrinter = {
            ...usb,
            transport: "bluetooth",
            localKey: "00:11:22:33:44:55",
            name: "POS-58",
            printerLike: true,
          };
          const bar = { agentId: "a2", agentName: "Bar agent" };
          const el = await mountSeen([
            seenBy("a1", "Kitchen agent"),
            seenBy("a2", "Bar agent"),
            usb,
            { ...usb, ...bar },
            bluetooth,
            { ...bluetooth, ...bar },
          ]);
          expect(tableRows(el).map((d) => [d.transport, d.agentId])).toEqual([
            ["network_tcp", "a1"],
            ["usb", "a1"],
            ["usb", "a2"],
            ["bluetooth", "a1"],
            ["bluetooth", "a2"],
          ]);
          const network = text(el, "[data-test='discovered-row-a1:10.0.0.77:9100']")!;
          expect(network).toContain("10.0.0.77");
          expect(network).not.toContain("Kitchen agent");
          expect(network).not.toContain("Bar agent");
          const usbWords = locale === "es-ES" ? "Detectada por" : "Found by";
          for (const [agentId, agentName] of [
            ["a1", "Kitchen agent"],
            ["a2", "Bar agent"],
          ]) {
            expect(text(el, `[data-test='discovered-row-${agentId}:SN-1']`)).toContain(
              `${usbWords} ${agentName}`,
            );
            const bluetooth = text(el, `[data-test='discovered-row-${agentId}:00:11:22:33:44:55']`);
            const words = locale === "es-ES" ? "se empareja con" : "pairs with";
            expect(bluetooth).toContain(`${words} ${agentName}`);
            expect(bluetooth).not.toContain(`${usbWords} ${agentName}`);
            expect(bluetooth).not.toContain("00:11:22:33:44:55");
          }
        } finally {
          setLocale(before);
        }
      },
    );

    it.each([
      ["this box's agent", true, true, "a2"],
      ["the lower id while this box's agent is off", true, false, "a1"],
      ["the lower id with no agent on this box", false, true, "a1"],
    ])("stands for %s", async (_, onThisBox, active, agentId) => {
      const el = await mountSeen(
        [seenBy("a2", "Bar agent"), seenBy("a1", "Kitchen agent")],
        [agents[0]!, { ...agents[1]!, onThisBox, active }],
      );
      expect(tableRows(el).map((d) => d.agentId)).toEqual([agentId]);
    });

    it("prefers a working agent to one switched off", async () => {
      const el = await mountSeen(
        [seenBy("a1", "Kitchen agent"), seenBy("a2", "Bar agent")],
        [
          { ...agents[0]!, active: false },
          { ...agents[1]!, onThisBox: false, active: true },
        ],
      );
      expect(tableRows(el).map((d) => d.agentId)).toEqual(["a2"]);
    });

    it("keeps two printers at one address apart by port, and two addresses apart", async () => {
      const el = await mountSeen([
        seenBy("a1", "Kitchen agent"),
        seenBy("a2", "Bar agent", { port: 9101 }),
        seenBy("a2", "Bar agent", { host: "10.0.0.78" }),
      ]);
      expect(tableRows(el).map((d) => `${d.host}:${d.port}`)).toEqual([
        "10.0.0.77:9100",
        "10.0.0.77:9101",
        "10.0.0.78:9100",
      ]);
    });

    it("reads a missing port as the default and a host in any case", async () => {
      const el = await mountSeen([
        seenBy("a1", "Kitchen agent", { host: "Printer.local" }),
        seenBy("a2", "Bar agent", { host: "printer.local", port: null }),
      ]);
      expect(tableRows(el)).toHaveLength(1);
    });

    it("is left out once added, whichever agent saw it, and the list says everything found is added", async () => {
      const saved = { alreadyRegistered: true, printerId: "p1" };
      const el = await mountSeen([
        seenBy("a1", "Kitchen agent", saved),
        seenBy("a2", "Bar agent", saved),
      ]);
      expect(tableRows(el)).toEqual([]);
      expect(
        (q(el, "[data-test=discovered-table]") as import("@waitron/ui").WtDataTable).emptyMessage,
      ).toBe(t("printers.discovered_all_added"));
    });

    it.each([
      ["at the same address", "10.0.0.77"],
      ["with its host in another case", "PRINTER.local"],
    ])(
      "keeps its row, and the focus on its Add, when the agent it stood for stops reporting it and the other reports it %s",
      async (_, host) => {
        const both = [
          seenBy("a1", "Kitchen agent", { host }),
          seenBy("a2", "Bar agent", { host: host.toLowerCase() }),
        ];
        const passive = vi.fn().mockResolvedValue(both);
        const api = stubApi({
          listDiscoveredPrinters: vi.fn().mockResolvedValue(both),
          background: stubApi({ listDiscoveredPrinters: passive }),
        });
        const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
        await flush(el);
        vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
        try {
          await openDiscovery(el);
          const table = q(el, "[data-test=discovered-table]")!;
          const add = q(el, `[data-test='register-a1:${host.toLowerCase()}:9100']`)!;
          add.focus();
          expect(table.shadowRoot!.activeElement).toBe(add);
          passive.mockResolvedValue([both[1]]);
          await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
          await flush(el);
          expect(tableRows(el).map((d) => d.agentId)).toEqual(["a2"]);
          expect(q(el, `[data-test='register-a2:${host.toLowerCase()}:9100']`)).toBe(add);
          expect(table.shadowRoot!.activeElement).toBe(add);
        } finally {
          el.remove();
          vi.useRealTimers();
        }
      },
    );
  });

  it.each([
    ["10.0.0.77", "10.0.0.77"],
    ["Printer.local", "printer.local"],
  ])(
    "registers a network printer two agents see, as %s and %s, once, and offers no Add for it afterwards",
    async (host, otherHost) => {
      const seenOnBoth = (agentId: string, agentName: string, host: string): DiscoveredPrinter => ({
        ...discoveredNetwork[0]!,
        agentId,
        agentName,
        host,
      });
      const both = [
        seenOnBoth("a1", "Kitchen agent", host),
        seenOnBoth("a2", "Bar agent", otherHost),
      ];
      const api = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue(both) });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      try {
        await openDiscovery(el);
        const table = q(el, "[data-test=discovered-table]")!;
        const addButtons = () =>
          table.shadowRoot!.querySelectorAll<HTMLElement>("[data-test^=register-]");
        expect(addButtons()).toHaveLength(1);
        // The naming dialog reports its close while the Add dialog, and its table, are still open.
        const offeredAfterAdd: number[] = [];
        el.shadowRoot!.addEventListener("wt-close", (event) => {
          if ((event.target as HTMLElement).dataset.test === "name-printer-modal")
            offeredAfterAdd.push(addButtons().length);
        });
        await addDiscovered(el, addButtons()[0]!);
        await flush(el);

        expect(api.createPrinter).toHaveBeenCalledOnce();
        expect(api.createPrinter).toHaveBeenCalledWith({
          name: "Kitchen IP",
          transport: "network_tcp",
          host,
          port: 9100,
        });
        // Fails if both the registered set and the reports' registered flag are keyed by agent.
        expect(offeredAfterAdd).toEqual([0]);
      } finally {
        el.remove();
      }
    },
  );

  it("shows the empty discovery message after scanning finishes", async () => {
    vi.useFakeTimers();
    try {
      const api = stubApi();
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      vi.mocked(api.listDiscoveredPrinters).mockClear();
      q(el, "[data-test=open-add-printer]")!.click();
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS);
      await el.updateComplete;
      expect(
        (q(el, "[data-test=discovered-table]") as import("@waitron/ui").WtDataTable).emptyMessage,
      ).toBe(t("printers.no_discovered", "es-ES"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("says no printers are found yet while Scan's spinner runs", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      expect(q(el, "[data-test=searching-printers] wt-spinner")).not.toBeNull();
      const table = q(el, "[data-test=discovered-table]") as import("@waitron/ui").WtDataTable;
      expect(table.emptyMessage).toBe(t("printers.scan_empty", "es-ES"));
      expect(table.shadowRoot!.textContent).not.toContain(t("printers.scan_loading", "es-ES"));
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("keeps Scan's spinner on for 30 seconds, not less", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      const searching = () => q(el, "[data-test=searching-printers] wt-spinner");
      await vi.advanceTimersByTimeAsync(29_000);
      await el.updateComplete;
      expect(searching()).not.toBeNull();
      await vi.advanceTimersByTimeAsync(1_000);
      await el.updateComplete;
      expect(searching()).toBeNull();
      expect(q(el, "[data-test=scan-printers]")).not.toBeNull();
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("renews the discovery window in the background while Add a printer stays open, and stops once it closes", async () => {
    const background = stubApi();
    const api = stubApi({ background });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      expect(background.renewPrinterDiscovery).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS);
      // A second Scan opens the window again by hand and must not add a second renewal timer.
      q(el, "[data-test=scan-printers]")!.click();
      await flush(el);
      expect(api.startPrinterDiscovery).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(4 * 60_000 - SCAN_LISTEN_MS);
      expect(background.renewPrinterDiscovery).toHaveBeenCalledTimes(4);
      expect(api.renewPrinterDiscovery).not.toHaveBeenCalled();

      await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
      await flush(el);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(background.renewPrinterDiscovery).toHaveBeenCalledTimes(4);
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("stops renewing the discovery window when the Printers screen goes away", async () => {
    const background = stubApi();
    const api = stubApi({ background });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(background.renewPrinterDiscovery).toHaveBeenCalledOnce();
      el.remove();
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(background.renewPrinterDiscovery).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not renew a discovery window the server refused to open", async () => {
    const background = stubApi();
    const api = stubApi({
      background,
      startPrinterDiscovery: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(background.renewPrinterDiscovery).not.toHaveBeenCalled();
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("keeps renewing after one renewal fails, and shows no error for it", async () => {
    const background = stubApi({
      renewPrinterDiscovery: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue({ discoveryUntil: Date.now() + 180_000 }),
    });
    const api = stubApi({ background });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await vi.advanceTimersByTimeAsync(60_000);
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(background.renewPrinterDiscovery).toHaveBeenCalledTimes(2);
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("registers Bluetooth devices from the same discovered table", async () => {
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([
        {
          ...discovered[0],
          transport: "bluetooth",
          localKey: "AA:BB",
          name: "Bar printer",
          printerLike: true,
          paired: true,
        },
      ]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    await addDiscovered(el, q(el, '[data-test="register-a1:AA:BB"]')!);
    await flush(el);
    expect(api.createPrinter).toHaveBeenCalledWith({
      name: "Bar printer",
      transport: "bluetooth",
      localKey: "AA:BB",
    });
  });

  it("shows an error banner when registering a discovered device is rejected", async () => {
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
      createPrinter: vi.fn().mockRejectedValue({ code: "printer.already_registered" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    await openDiscovery(el);
    await el.updateComplete;
    await addDiscovered(el, q(el, "[data-test='register-a1:SN-1']")!);
    await flush(el);

    const banner = q(el, "[role=alert]")?.textContent;
    expect(banner).toContain(codeMessage("printer.already_registered", "es-ES"));
    expect(banner).not.toContain("printer.already_registered");
    expect(await bottomOf(el, footerOf("name-printer-modal"))).toBe(
      codeMessage("printer.already_registered", "es-ES"),
    );
    expect(topAlertOf(el, "name-printer-modal")).toBeNull();
    expect(topAlertOf(el, "new-printer-modal")).toBeNull();
    expect(await bottomOf(el, footerOf("new-printer-modal"))).toBe("");
  });

  it("shows an error banner when reading the discovered list is rejected", async () => {
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    await openDiscovery(el);
    expect(panelWords(q(el, "[data-test=new-printer-modal] [data-first-read-failed]"))).toBe(
      t("printers.refresh_failed", "es-ES"),
    );
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    expect(await bottomOf(el, footerOf("new-printer-modal"))).toBe(
      codeMessage("server.internal", "es-ES"),
    );
    expect(topAlertOf(el, "new-printer-modal")).toBeNull();
  });

  it("shows an error banner when Scan (opening the discovery window) is rejected", async () => {
    const api = stubApi({
      startPrinterDiscovery: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    q(el, "[data-test=open-add-printer]")!.click();
    await flush(el);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe(
      "authorization.not_permitted",
    );
  });

  // ── Printers: edit / deactivate / test-print ─────────────────────────────────────────────────────

  it("saves a network printer's host and port without identity fields, then reloads", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinterDetails(el, "p1");
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-host"]', "10.0.0.20");
    typeField(el, '[name="printer-detail-port"]', "9300");
    expect(q(el, '[name="printer-detail-local-key"]')).toBeNull();
    expect(q(el, '[name="printer-detail-poll-id"]')).toBeNull();
    saveDetailsEdit(el);
    await flush(el);

    expect(api.updatePrinter).toHaveBeenCalledWith("p1", { host: "10.0.0.20", port: 9300 });
    const [, patch] = vi.mocked(api.updatePrinter).mock.calls[0]!;
    expect(patch).not.toHaveProperty("localKey");
    expect(patch).not.toHaveProperty("pollId");
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
  });

  it("rejects an emptied required network host in printer details", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p1").click();
    await flush(el);
    openDetailsEdit(el);
    await flush(el);

    typeField(el, '[name="printer-detail-host"]', "");
    typeField(el, '[name="printer-detail-port"]', "");
    await flush(el);
    expect(errorOf(el, '[name="printer-detail-host"]')).toBe("");
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(false);
    saveDetailsEdit(el);
    await expect.poll(() => inputFocused(el, '[name="printer-detail-host"]')).toBe(true);
    await flush(el);

    expect(api.updatePrinter).not.toHaveBeenCalled();
    expect((q(el, '[name="printer-detail-host"]') as import("@waitron/ui").WtInput).error).toBe(
      EMPTY_REQUIRED,
    );
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(true);
    expect(await detailsBottom(el)).toBe("");
  });

  it("renames a USB printer without changing its read-only identity", async () => {
    const usb: Printer = {
      id: "p3",
      name: "USB",
      transport: "usb",
      host: null,
      port: null,
      localKey: "SN-1",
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
    };
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue([usb]) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinterDetails(el, "p3");
    expect(text(el, "[data-test=printer-transport-p3]")).toBe("USB · SN-1");
    expect(q(el, '[name="printer-detail-local-key"]')).toBeNull();
    expect(q(el, '[name="printer-detail-host"]')).toBeNull();
    expect(q(el, '[name="printer-detail-poll-id"]')).toBeNull();
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "USB 2");
    saveDetailsEdit(el);
    await flush(el);

    expect(api.updatePrinter).toHaveBeenCalledWith("p3", { name: "USB 2" });
    const [, patch] = vi.mocked(api.updatePrinter).mock.calls[0]!;
    expect(patch).not.toHaveProperty("localKey");
    expect(patch).not.toHaveProperty("host");
    expect(patch).not.toHaveProperty("port");
    expect(patch).not.toHaveProperty("pollId");
  });

  it("does not accept changes to the displayed USB device ID", async () => {
    const usb: Printer = {
      id: "p3",
      name: "USB",
      transport: "usb",
      host: null,
      port: null,
      localKey: "SN-1",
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
    };
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue([usb]) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p3").click();
    await flush(el);

    expect(text(el, "[data-test=printer-transport-p3]")).toBe("USB · SN-1");
    expect(q(el, '[name="printer-detail-local-key"]')).toBeNull();
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "USB 2");
    saveDetailsEdit(el);
    await flush(el);

    expect(api.updatePrinter).toHaveBeenCalledWith("p3", { name: "USB 2" });
    const [, patch] = vi.mocked(api.updatePrinter).mock.calls[0]!;
    expect(patch).not.toHaveProperty("localKey");
  });

  it("renames a cloud_poll printer without sending identity fields", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p2").click();
    await flush(el);

    // p2 is cloud_poll + inactive: host/port/localKey are empty, pollId is "poll-1".
    expect(text(el, "[data-test=printer-transport-p2]")).toBe("Sondeo en la nube · poll-1");
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "Updated cloud");
    saveDetailsEdit(el);
    await vi.waitFor(() => expect(api.updatePrinter).toHaveBeenCalledOnce());

    expect(api.updatePrinter).toHaveBeenCalledWith("p2", {
      name: "Updated cloud",
    });
    const [, patch] = vi.mocked(api.updatePrinter).mock.calls[0]!;
    expect(patch).not.toHaveProperty("host");
    expect(patch).not.toHaveProperty("port");
    expect(patch).not.toHaveProperty("localKey");
    expect(patch).not.toHaveProperty("pollId");
  });

  it("shows the cloud poll ID as read-only and omits it from updates", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p2").click();
    await flush(el);

    expect(text(el, "[data-test=printer-transport-p2]")).toBe("Sondeo en la nube · poll-1");
    expect(q(el, '[name="printer-detail-poll-id"]')).toBeNull();
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "Remote 2");
    saveDetailsEdit(el);
    await flush(el);

    expect(api.updatePrinter).toHaveBeenCalledWith("p2", { name: "Remote 2" });
    const [, patch] = vi.mocked(api.updatePrinter).mock.calls[0]!;
    expect(patch).not.toHaveProperty("pollId");
  });

  it("shows a connection refusal while leaving its Save available for retry", async () => {
    const api = stubApi({
      updatePrinter: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinterDetails(el, "p1");
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-host"]', "10.0.0.20");
    saveDetailsEdit(el);
    await flush(el);

    expect(await detailsBottom(el)).toBe(codeMessage("printer.not_found", "es-ES"));
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(false);
  });

  it("enqueues a test print for a printer and reloads the jobs", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    await openPrinter(el);
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    expect(api.testPrint).toHaveBeenCalledWith("p1");
    expect(api.listRecentJobs).toHaveBeenCalledTimes(2);
  });

  it("shows an error banner when a test print is rejected", async () => {
    const api = stubApi({ testPrint: vi.fn().mockRejectedValue({ code: "printer.not_found" }) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    await openPrinter(el);
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    expect((el as unknown as { testError: string | null }).testError).toBe("printer.not_found");
  });

  it("registers as a custom element", () => {
    expect(customElements.get("dashboard-printers-screen")).toBe(PrintersScreen);
  });
});

it("Enter guards a pending details save and allows retry after rejection", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  let reject!: (reason: unknown) => void;
  const pending = new Promise((_, fail) => {
    reject = fail;
  });
  const request = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(null);
  const api = stubApi({ updatePrinter: request });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);

  const control = (q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput)!;
  await control.updateComplete;
  const input = control.shadowRoot!.querySelector("input")!;
  input.value = "Updated";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  input.focus();
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard("{Enter}");
  saveDetailsEdit(el);
  expect(request).toHaveBeenCalledTimes(1);
  expect(detailsEditButton(el, "save")!.shadowRoot!.querySelector("button")!.disabled).toBe(true);
  reject({ code: "management.request_invalid" });
  await flush(el);
  input.focus();
  await userEvent.keyboard("{Enter}");
  await flush(el);
  expect(request).toHaveBeenCalledTimes(2);
  expect(q(el, "[data-test=edit-printer-modal]")).toBeNull();
});

describe("printer settings table layout", () => {
  it("draws a printer's name as ordinary table text and underlines its queue link", async () => {
    await showWideTables();
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue(printers) });
    const { el, host } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-color-primary-text", "rgb(4, 5, 6)");
    host.style.setProperty("--wt-color-text", "rgb(7, 8, 9)");
    expect(getComputedStyle(q(el, "[data-test=printer-row-p1]")!).color).toBe("rgb(7, 8, 9)");
    await selectTab(el, "queue");
    const style = getComputedStyle(q(el, "a[data-test=job-printer-j1]")!);
    expect(style.color).toBe("rgb(4, 5, 6)");
    expect.soft(style.textDecorationLine).toBe("underline");
    expect.soft(style.fontWeight).toBe("400");
  });

  it("shows agents, printers and recent jobs in three named tables", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("wt-data-table")).toHaveLength(3);
    expect(q(el, "[data-test=open-add-agent]")).toBeTruthy();
    expect(q(el, "[data-test=open-add-printer]")).toBeTruthy();
    expect(q(el, "[data-test=new-printer-modal]")).toBeNull();
    expect(q(el, "[data-test=till-receipt-printer-t1]")).toBeNull();
    expect(q(el, "[data-test=station-toggle-p1-s1]")).toBeNull();
  });

  it("keeps the Printers tab available before an agent has registered", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ listAgents: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    expect(q(el, "[data-test=printers-table]")).toBeTruthy();
    expect(q(el, "[data-test=open-add-printer]")).toBeTruthy();
    expect(q(el, "[data-test=jobs-table]")).toBeTruthy();
  });

  it("opens discovery in a modal and cancels it", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    const modal = q(el, "[data-test=new-printer-modal]")!;
    expect(modal.shadowRoot!.querySelector("dialog")!.matches(":modal")).toBe(true);
    expect(q(el, "[data-test=cancel-new-printer]")!.closest("wt-form-actions")?.slot).toBe(
      "footer",
    );
    await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
    await flush(el);
    expect(q(el, "[data-test=new-printer-modal]")).toBeNull();
    expect(api.createPrinter).not.toHaveBeenCalled();
  });
});

it("scans every printer type on opening Add printer and shows one discovery table", async () => {
  const api = stubApi({
    listDiscoveredPrinters: vi.fn().mockResolvedValue([...discovered, ...discoveredNetwork]),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=open-add-printer]")!.click();
  await flush(el);
  expect(api.startPrinterDiscovery).toHaveBeenCalledOnce();
  expect(q(el, "[data-test=new-transport]")).toBeNull();
  expect(q(el, "[data-test=discovered-table]")).toBeTruthy();
});

it("closing Add printer while its discovery window opens starts no reads", async () => {
  vi.useFakeTimers();
  try {
    let open!: (value: { discoveryUntil: number }) => void;
    const api = stubApi({
      startPrinterDiscovery: vi.fn(
        () =>
          new Promise<{ discoveryUntil: number }>((resolve) => {
            open = resolve;
          }),
      ),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    vi.mocked(api.listDiscoveredPrinters).mockClear();
    q(el, "[data-test=open-add-printer]")!.click();
    await el.updateComplete;
    q(el, "[data-test=cancel-new-printer]")!.click();
    await el.updateComplete;
    open({ discoveryUntil: Date.now() + 60_000 });
    await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS);
    expect(api.listDiscoveredPrinters).not.toHaveBeenCalled();
    expect(
      q(el, "[data-test=new-printer-modal]")?.shadowRoot!.querySelector("dialog")!.open ?? false,
    ).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps a successfully added printer registered when refreshing discovery fails", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const api = stubApi({
      listDiscoveredPrinters: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce(discoveredNetwork)
        .mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    await addDiscovered(el, q(el, '[data-test="register-a1:10.0.0.77:9100"]')!);
    await flush(el);
    expect(api.createPrinter).toHaveBeenCalledOnce();
    expect(q(el, '[data-test="name-printer-modal"]')).toBeNull();
    await vi.waitFor(() =>
      expect(text(el, '[data-test="printer-refresh-error"]')).toContain(
        t("printers.refresh_failed"),
      ),
    );
    expect(q(el, "[data-test=calibration-step-1]")?.checkVisibility()).toBe(true);
    expect(q(el, '[data-test="register-a1:10.0.0.77:9100"]')).toBeNull();
    expect(q(el, '[data-test="discovered-row-a1:10.0.0.77:9100"]')).toBeNull();
    vi.mocked(api.listDiscoveredPrinters).mockResolvedValue(discoveredNetwork);
    vi.mocked(api.listDiscoveredPrinters).mockClear();
    await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
    await flush(el);
    expect(api.listDiscoveredPrinters).not.toHaveBeenCalled();
    expect(q(el, '[data-test="register-a1:10.0.0.77:9100"]')).toBeNull();
    expect(q(el, '[data-test="discovered-row-a1:10.0.0.77:9100"]')).toBeNull();
    expect(api.createPrinter).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("cancel discards printer name and connection edits and reopening restores saved values", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const api = stubApi();
  const { el } = await mountSharedPrinter(api);
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', "Unsaved");
  cancelDetailsEdit(el);
  await flush(el);
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-host"]', "10.0.0.100");
  cancelDetailsEdit(el);
  await flush(el);
  await flush(el);
  expect(api.updatePrinter).not.toHaveBeenCalled();
  openDetailsEdit(el);
  await flush(el);
  expect((q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput).value).toBe(
    "Kitchen",
  );
  expect((q(el, '[name="printer-detail-host"]') as import("@waitron/ui").WtInput).value).toBe(
    "10.0.0.9",
  );
});

it("clears optional network port while preserving required host", async () => {
  const api = stubApi();
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await openPrinterDetails(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-port"]', "");
  saveDetailsEdit(el);
  await flush(el);
  expect(api.updatePrinter).toHaveBeenCalledWith("p1", { host: "10.0.0.9", port: null });
});

it("validates an agent name then saves the renamed agent", async () => {
  const api = stubApi();
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=edit-agent-a1]")!.click();
  await flush(el);
  typeField(el, "[data-test=edit-agent-name]", " ");
  await el.updateComplete;
  q(el, "[data-test=save-agent]")!.click();
  await flush(el);
  expect(api.updateAgent).not.toHaveBeenCalled();
  expect((q(el, "[data-test=edit-agent-name]") as import("@waitron/ui").WtInput).invalid).toBe(
    true,
  );
  typeField(el, "[data-test=edit-agent-name]", "  Kitchen box  ");
  await el.updateComplete;
  q(el, "[data-test=save-agent]")!.click();
  await flush(el);
  expect(api.updateAgent).toHaveBeenCalledWith("a1", { name: "Kitchen box" });
  expect(q(el, "[data-test=edit-agent-modal]")).toBeNull();
});

it("shows a failed agent rename and lets Cancel discard the draft", async () => {
  const api = stubApi({ updateAgent: vi.fn().mockRejectedValue({ code: "agent.not_found" }) });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=edit-agent-a1]")!.click();
  await flush(el);
  typeField(el, "[data-test=edit-agent-name]", "Unsaved");
  await el.updateComplete;
  q(el, "[data-test=save-agent]")!.click();
  await flush(el);
  expect(text(el, "[role=alert]")).toContain(codeMessage("agent.not_found", "es-ES"));
  expect(await bottomOf(el, footerOf("edit-agent-modal"))).toBe(
    codeMessage("agent.not_found", "es-ES"),
  );
  expect(topAlertOf(el, "edit-agent-modal")).toBeNull();
  await clickAndAwaitClose(el, "edit-agent-modal", "cancel-edit-agent");
  await flush(el);
  q(el, "[data-test=edit-agent-a1]")!.click();
  await flush(el);
  expect((q(el, "[data-test=edit-agent-name]") as import("@waitron/ui").WtInput).value).toBe(
    "Kitchen agent",
  );
});

const previewDialog = (el: PrintersScreen) =>
  q(el, "dashboard-print-job-preview") as HTMLElementTagNameMap["dashboard-print-job-preview"];

it("keeps a linked printout alone when the saved queue filter hides it", async () => {
  history.replaceState(null, "", "/printers/view/queue");
  const api = stubApi();
  const first = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(first.el);
  const table = q(first.el, "[data-test=jobs-table]") as import("@waitron/ui").WtDataTable;
  table.chooseFilter("status", ["done"]);
  await flush(first.el);
  first.el.remove();
  history.replaceState(null, "", "/printers/view/queue/printout/j1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  expect(
    (q(el, "[data-test=jobs-table]") as import("@waitron/ui").WtDataTable).shownKeys(),
  ).toEqual(["j2"]);
  expect(previewDialog(el).job?.id).toBe("j1");
  expect(previewDialog(el).next).toBe(false);
  expect(previewDialog(el).previous).toBe(false);
});

it("leaves a linked printout closed after Back during the first read", async () => {
  history.replaceState(null, "", "/printers/view/queue");
  const api = stubApi();
  const sample = await api.getPrintJobPreview("sample");
  let finish!: () => void;
  vi.mocked(api.getPrintJobPreview)
    .mockClear()
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve(sample);
      }),
    );
  const { el } = await mountSharedPrinter(api);
  await flush(el);
  const menu = q(el, "[data-test=print-job-actions-j1]")!;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  await userEvent.click(trigger);
  q(el, "[data-test=view-job-j1]")!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => vi.mocked(api.getPrintJobPreview).mock.calls).toEqual([["j1"]]);
  history.back();
  await expect.poll(() => location.pathname).toBe("/printers/view/queue");
  finish();
  await flush(el);
  expect(previewDialog(el).open).toBe(false);
  expect(trigger.matches(":focus")).toBe(true);
});

it("drops a linked printout when access to the queue is refused", async () => {
  history.replaceState(null, "", "/printers/view/queue/printout/j2/page/2");
  const api = stubApi({
    listRecentJobs: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  expect(location.pathname).toBe("/printers/view/queue");
  expect(api.getPrintJobPreview).not.toHaveBeenCalled();
  expect(tablePanel(el, "jobs-table")).toBeTruthy();
});

it("follows Forward to a linked printout while an older page loads", async () => {
  history.replaceState(null, "", "/printers/view/queue");
  const api = stubApi();
  let finish!: () => void;
  const older = new Promise<typeof jobs>((resolve) => {
    finish = () => resolve([]);
  });
  const delivered = Array.from({ length: 100 }, (_, i) => ({ ...jobs[1]!, id: String(i) }));
  let showLinked!: () => void;
  const linked = new Promise<typeof jobs>((resolve) => {
    showLinked = () => resolve(delivered);
  });
  vi.mocked(api.listRecentJobs)
    .mockResolvedValue(delivered)
    .mockResolvedValueOnce(delivered)
    .mockReturnValueOnce(older)
    .mockReturnValueOnce(linked);
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=view-job-0]")!.click();
  await flush(el);
  history.back();
  await expect.poll(() => previewDialog(el).open).toBe(false);
  q(el, "[data-test=older-print-jobs]")!.click();
  await expect.poll(() => vi.mocked(api.listRecentJobs).mock.calls).toEqual([[], [1]]);
  history.forward();
  await expect.poll(() => location.pathname).toBe("/printers/view/queue/printout/0");
  finish();
  await flush(el);
  q(el, "[data-test=older-print-jobs]")!.click();
  showLinked();
  await flush(el);
  expect(vi.mocked(api.listRecentJobs).mock.calls).toEqual([[], [1], []]);
  expect(previewDialog(el).job?.id).toBe("0");
});

it("returns to the queue when the next linked printout has disappeared", async () => {
  history.replaceState(null, "", "/printers/view/queue/printout/j1");
  const api = stubApi();
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  vi.mocked(api.getPrintJobPreview).mockRejectedValueOnce({ code: "print_job.not_found" });
  q(el, "[data-test=preview-next]")!.click();
  await flush(el);
  expect(previewDialog(el).open).toBe(false);
  expect(location.pathname).toBe("/printers/view/queue");
  expect(jobsRefusal(el)?.message).toContain(codeMessage("print_job.not_found"));
});

it("loads the linked page first on retry and closes on that page", async () => {
  const path = "/printers/view/queue/printout/j2/page/3";
  history.replaceState(null, "", path);
  const api = stubApi();
  vi.mocked(api.listRecentJobs).mockRejectedValueOnce({ code: "connection.failed" });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  expect(vi.mocked(api.listRecentJobs).mock.calls).toEqual([[3]]);
  expect(api.getPrintJobPreview).not.toHaveBeenCalled();
  expect(location.pathname).toBe(path);
  retryIn(tablePanel(el, "jobs-table"))!.click();
  await flush(el);
  expect(vi.mocked(api.listRecentJobs).mock.calls).toEqual([[3], [3]]);
  expect(vi.mocked(api.getPrintJobPreview).mock.calls).toEqual([["j2"]]);
  expect(previewDialog(el).open).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => location.pathname).toBe("/printers/view/queue");
  await flush(el);
  expect(previewDialog(el).open).toBe(false);
  expect(q(el, "a[data-test=view-job-j2]")?.getAttribute("href")).toBe(path);
  expect(q(el, "a[data-test=view-job-j1]")?.getAttribute("href")).toBe(
    "/printers/view/queue/printout/j1",
  );
  q(el, "[data-test=view-job-j2]")!.click();
  await flush(el);
  expect(location.pathname).toBe(path);
  q(el, "[data-test=preview-previous]")!.click();
  await flush(el);
  expect(location.pathname).toBe("/printers/view/queue/printout/j1");
  q(el, "[data-test=preview-next]")!.click();
  await flush(el);
  expect(location.pathname).toBe(path);
});

it.each(["missing", "drawer", "print_job.not_found", "authorization.not_permitted"])(
  "cleans the linked printout address on %s",
  async (reason) => {
    history.replaceState(null, "", "/printers/view/queue/printout/j2/page/2");
    const api = stubApi();
    const skip = reason === "missing" || reason === "drawer";
    if (skip)
      vi.mocked(api.listRecentJobs).mockResolvedValue(
        reason === "missing" ? [jobs[0]!] : [{ ...jobs[1]!, kind: "drawer" }],
      );
    else vi.mocked(api.getPrintJobPreview).mockRejectedValue({ code: reason });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    expect(location.pathname).toBe("/printers/view/queue");
    expect(previewDialog(el).open).toBe(false);
    expect(api.getPrintJobPreview).toHaveBeenCalledTimes(skip ? 0 : 1);
    expect(jobsRefusal(el)?.message).toContain(
      skip
        ? t(reason === "missing" ? "printers.printout_missing" : "printers.no_printout", "es-ES")
        : codeMessage(reason, "es-ES"),
    );
  },
);

it("opens the selected job preview and closes it", async () => {
  history.replaceState(null, "", "/printers/view/queue");
  const api = stubApi();
  const { el } = await mountSharedPrinter(api);
  await flush(el);
  const link = q(el, "a[data-test=view-job-j1]");
  expect(link?.getAttribute("href")).toBe("/printers/view/queue/printout/j1");
  expect(link?.textContent?.trim()).toBe(t("printers.view_job"));
  const push = vi.spyOn(history, "pushState");
  link!.click();
  await flush(el);
  expect(api.listRecentJobs).toHaveBeenCalledTimes(1);
  expect(push).toHaveBeenCalledTimes(1);
  expect(location.pathname).toBe("/printers/view/queue/printout/j1");
  expect(api.getPrintJobPreview).toHaveBeenCalledTimes(1);
  expect(api.getPrintJobPreview).toHaveBeenCalledWith("j1");
  const preview = q(
    el,
    "dashboard-print-job-preview",
  ) as import("../widgets/print-job-preview.js").PrintJobPreviewDialog;
  expect(preview.open).toBe(true);
  expect(preview.preview?.kind === undefined && preview.preview?.text).toBe("Receipt");
  q(el, "[data-test=preview-close]")!.click();
  await flush(el);
  expect(preview.open).toBe(false);
  await expect.poll(() => location.pathname).toBe("/printers/view/queue");
  history.forward();
  await expect.poll(() => preview.open).toBe(true);
  history.back();
  await expect.poll(() => preview.open).toBe(false);
});

it("steps through the sorted and filtered queue, skipping jobs without a printout", async () => {
  const first = jobs[1]!;
  const failed = jobs[0]!;
  const drawer = { ...first, id: "drawer", kind: "drawer", createdAt: "2026-08-25T13:30:00Z" };
  const hidden = { ...first, id: "hidden", printerId: "p2", createdAt: "2026-08-25T13:45:00Z" };
  const invoice = {
    ...first,
    id: "invoice",
    kind: "a4",
    pageDocument: "invoice",
    printout: { kind: "full_invoice" as const, detail: "F/1" },
    createdAt: "2026-08-25T15:00:00Z",
  };
  const api = stubApi({
    listRecentJobs: vi.fn().mockResolvedValue([invoice, failed, hidden, drawer, first]),
  });
  const getPreview = vi.mocked(api.getPrintJobPreview);
  const receipt = await getPreview("j2");
  getPreview
    .mockClear()
    .mockImplementation(async (id) => (id === "invoice" ? { kind: "a4", pages: [] } : receipt));
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  const table = q(el, "[data-test=jobs-table]") as import("@waitron/ui").WtDataTable;
  table.chooseFilter("printer", ["p1"]);
  table.shadowRoot!.querySelector<HTMLButtonElement>("button[data-sort=queued]")!.click();
  await flush(el);
  expect(table.shownKeys()).toEqual(["j2", "drawer", "j1", "invoice"]);
  const push = vi.spyOn(history, "pushState");
  q(el, "[data-test=view-job-j2]")!.click();
  await flush(el);

  expect(location.pathname).toBe("/printers/view/queue/printout/j2");
  const previous = q(el, "[data-test=preview-previous]") as HTMLElementTagNameMap["wt-icon-button"];
  const next = q(el, "[data-test=preview-next]") as HTMLElementTagNameMap["wt-icon-button"];
  expect(previous?.disabled).toBe(true);
  expect(timeSentence(q(el, "[data-test=preview-time]")).at).toBe(first.deliveredAt);
  await userEvent.click(next.shadowRoot!.querySelector("button")!);
  await flush(el);
  expect(text(el, "[data-test=preview-status]")).toBe(jobStatusName("failed"));
  expect(text(el, "[data-test=preview-reason]")).toBe(codeMessage("print_job.delivery_failed"));
  expect(timeSentence(q(el, "[data-test=preview-time]")).at).toBe(failed.createdAt);
  expect(q(el, "[data-test=preview-reprint]")).toBeNull();

  next.dispatchEvent(
    new KeyboardEvent("keydown", { key: "ArrowRight", repeat: true, bubbles: true }),
  );
  await flush(el);
  expect(getPreview).toHaveBeenLastCalledWith("j1");
  await userEvent.keyboard("{ArrowRight}");
  await flush(el);
  expect(location.pathname).toBe("/printers/view/queue/printout/invoice");
  expect(push).toHaveBeenCalledTimes(1);
  expect(next.disabled).toBe(true);
  expect(text(el, "[data-test=preview-printout]")).toBe(`${t("printers.job_full_invoice")} · F/1`);
  expect(text(el, "[data-test=preview-printer]")).not.toContain("F/1");
  await userEvent.keyboard("{ArrowRight}{ArrowLeft}");
  await flush(el);
  expect(vi.mocked(api.getPrintJobPreview).mock.calls).toEqual([
    ["j2"],
    ["j1"],
    ["invoice"],
    ["j1"],
  ]);
});

it.each([false, true])(
  "ignores a late printout answer after stepping (refused: %s)",
  async (refused) => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const getPreview = vi.mocked(api.getPrintJobPreview);
    const sample = await api.getPrintJobPreview("sample");
    let finish!: () => void;
    const late = new Promise<Awaited<typeof sample>>((resolve, reject) => {
      finish = () => (refused ? reject({ code: "printer.not_visible" }) : resolve(sample));
    });
    getPreview
      .mockResolvedValueOnce(sample)
      .mockReturnValueOnce(late)
      .mockRejectedValueOnce({ code: "server.internal" });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=view-job-j1]")!.click();
    await flush(el);
    const next = q(el, "[data-test=preview-next]");
    expect(next).not.toBeNull();
    next!.click();
    await flush(el);
    expect(q(el, "dashboard-print-job-preview")!.shadowRoot!.querySelector(".paper")).toBeNull();
    q(el, "[data-test=preview-previous]")!.click();
    await flush(el);
    finish();
    vi.mocked(api.listRecentJobs).mockResolvedValue([
      { ...jobs[0]!, status: "printing" },
      jobs[1]!,
    ]);
    liveData.invalidate([{ type: "print_jobs", id: "j1" }]);
    await vi.waitFor(() =>
      expect(text(el, "[data-test=preview-status]")).toBe(jobStatusName("printing")),
    );
    const panel = q(el, "[data-test=preview-error] [data-first-read-failed]");
    expect(panel?.querySelector("[role=alert]")?.textContent?.trim()).toBe(
      t("printers.preview_failed"),
    );
    expect(panel?.querySelector("[data-first-read-retry]")).not.toBeNull();
    expect(q(el, "dashboard-print-job-preview")!.shadowRoot!.querySelector(".paper")).toBeNull();
    next!.click();
    await flush(el);
    expect(q(el, "[data-test=preview-error]")).toBeNull();
    expect(
      (q(el, "dashboard-print-job-preview") as HTMLElementTagNameMap["dashboard-print-job-preview"])
        .preview,
    ).toEqual(sample);
  },
);

it("reprints the selected preview and returns the keyboard to the printout", async () => {
  const api = stubApi();
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=view-job-j1]")!.click();
  await flush(el);
  const next = q(el, "[data-test=preview-next]");
  expect(next).not.toBeNull();
  next!.click();
  await flush(el);
  await userEvent.click(q(el, "[data-test=preview-reprint]")!.shadowRoot!.querySelector("button")!);
  await flush(el);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(q(el, "dashboard-print-job-reprint-dialog")).toBeNull());
  expect(q(el, "[data-test=preview-reprint]")!.shadowRoot!.activeElement?.tagName).toBe("BUTTON");

  await userEvent.click(q(el, "[data-test=preview-reprint]")!.shadowRoot!.querySelector("button")!);
  await flush(el);
  await userEvent.click(q(el, "[data-test=reprint-send]")!.shadowRoot!.querySelector("button")!);
  await flush(el);
  expect(api.resendPrintJob).toHaveBeenCalledExactlyOnceWith("j2", "p1");
  const dialog = q(el, "dashboard-print-job-preview")!;
  const notice = dialog.querySelector("[data-test=reprint-sent]");
  expect(notice?.textContent?.trim()).toBe(
    fill("printers.reprint_sent", { printer: printers[0]!.name }),
  );
  expect(notice?.checkVisibility()).toBe(true);
  await userEvent.keyboard("{ArrowLeft}");
  await flush(el);
  expect(api.getPrintJobPreview).toHaveBeenLastCalledWith("j1");
});

it("shows a late reprint refusal inside the preview after stepping to another job", async () => {
  vi.setSystemTime(new Date("2026-08-26T14:00:00.000Z"));
  onTestFinished(() => {
    vi.useRealTimers();
  });
  let fail!: (error: unknown) => void;
  const api = stubApi({
    resendPrintJob: vi.fn().mockImplementation(() => new Promise((_, reject) => (fail = reject))),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=view-job-j2]")!.click();
  await flush(el);
  q(el, "[data-test=preview-reprint]")!.click();
  await flush(el);
  q(el, "[data-test=reprint-send]")!.click();
  await flush(el);
  q(el, "[data-test=reprint-cancel]")!.click();
  await vi.waitFor(() => expect(q(el, "dashboard-print-job-reprint-dialog")).toBeNull());
  q(el, "[data-test=preview-previous]")!.click();
  await flush(el);
  expect(text(el, "[data-test=preview-status]")).toBe(jobStatusName("failed"));

  fail({ code: "print_job.not_resendable" });
  await flush(el);
  const preview = q(el, "dashboard-print-job-preview")!;
  const actions = preview.shadowRoot!.querySelector<WtFormActions>("wt-form-actions[slot=footer]")!;
  const alert = await formMessageOf(actions);
  expect.soft(alert?.textContent).toContain(codeMessage("print_job.not_resendable"));
  expect.soft(timeSentence(alert).text).toContain("({time})");
  expect(timeWords(alert)).toBe("hace 1 día");
  q(el, "[data-test=preview-close]")!.click();
  await flush(el);
  q(el, "[data-test=view-job-j1]")!.click();
  await flush(el);
  expect(await formMessageOf(actions)).toBeNull();
});

it("opens the preview with the panel when the first View fails for an unknown reason", async () => {
  const api = stubApi({
    getPrintJobPreview: vi.fn().mockRejectedValue({ code: "server.internal" }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=view-job-j1]")!.click();
  await flush(el);
  expect(previewDialog(el).open).toBe(true);
  expect(text(el, "[data-test=preview-error] [data-first-read-failed] [role=alert]")).toBe(
    t("printers.preview_failed", "es-ES"),
  );
  expect(el.shadowRoot!.querySelector("p.error[role=alert]")).toBeNull();
});

it("opens the preview with the panel when the first View cannot reach the box, and Try again draws the printout", async () => {
  const api = stubApi();
  vi.mocked(api.getPrintJobPreview).mockRejectedValueOnce({ code: "connection.failed" });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=view-job-j1]")!.click();
  await flush(el);
  const preview = previewDialog(el);
  expect(preview.open).toBe(true);
  expect(q(el, "[data-test=preview-error] [data-stage=unreachable]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("p.error[role=alert]")).toBeNull();
  q(el, "[data-test=preview-error] [data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await flush(el);
  expect(vi.mocked(api.getPrintJobPreview).mock.calls).toEqual([["j1"], ["j1"]]);
  expect(preview.shadowRoot!.querySelector(".paper")).not.toBeNull();
  expect(q(el, "[data-test=preview-error]")).toBeNull();
  expect(preview.next).toBe(true);
});

it("keeps the window shut and shows the page's line when the first View is refused for its own reason", async () => {
  const api = stubApi({
    getPrintJobPreview: vi.fn().mockRejectedValue({ code: "printer.not_visible" }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await selectTab(el, "queue");
  q(el, "[data-test=view-job-j1]")!.click();
  await flush(el);
  expect(previewDialog(el).open).toBe(false);
  expect(jobsRefusal(el)?.message).toContain(codeMessage("printer.not_visible", "es-ES"));
});

it("keeps the preview retry busy until the last list answers and returns focus to the window heading", async () => {
  const api = stubApi();
  let finish!: (rows: Printer[]) => void;
  vi.mocked(api.listPrinters)
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
  vi.mocked(api.getPrintJobPreview).mockRejectedValueOnce({ code: "server.internal" });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await selectTab(el, "queue");
  q(el, "[data-test=view-job-j1]")!.click();
  await flush(el);
  const root = previewDialog(el).shadowRoot!;
  expect(readPanels(el.shadowRoot!)).toHaveLength(1);
  const button = () =>
    root.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-stage=unreachable] [data-first-read-retry]",
    )!;
  button().focus();
  await userEvent.keyboard("{Enter}");
  await flush(el);
  expect(root.querySelector(".paper")).not.toBeNull();
  expect(button().loading).toBe(true);
  expect(button().matches(":focus-within")).toBe(true);
  finish(printers);
  await flush(el);
  const modal = root.querySelector("wt-modal")!;
  await vi.waitFor(() =>
    expect(modal.shadowRoot!.activeElement).toBe(modal.shadowRoot!.querySelector("h2")),
  );
  expect(readPanels(el.shadowRoot!)).toHaveLength(0);
  expect(api.resendPrintJob).not.toHaveBeenCalled();
});

it("returns a list failure to the queue when a successful preview closes", async () => {
  const api = stubApi({ listAgents: vi.fn().mockRejectedValue({ code: "server.internal" }) });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await selectTab(el, "queue");
  q(el, "[data-test=view-job-j1]")!.click();
  await flush(el);
  expect(readPanels(previewDialog(el).shadowRoot!)).toHaveLength(1);
  expect(readPanels(el.shadowRoot!)).toHaveLength(1);
  q(el, "[data-test=preview-close]")!.click();
  await flush(el);
  expect(q(el, "[data-test=printer-refresh-error]")).not.toBeNull();
  expect(readPanels(el.shadowRoot!)).toHaveLength(1);
});

it("moves focus to the preview's heading once Try again has read the printout", async () => {
  const api = stubApi();
  const getPreview = vi.mocked(api.getPrintJobPreview);
  const sample = await getPreview("sample");
  getPreview
    .mockClear()
    .mockResolvedValueOnce(sample)
    .mockRejectedValueOnce({ code: "server.internal" });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=view-job-j1]")!.click();
  await flush(el);
  q(el, "[data-test=preview-next]")!.click();
  await flush(el);
  q(el, "[data-test=preview-error] [data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await flush(el);
  expect(getPreview.mock.calls).toEqual([["j1"], ["j2"], ["j2"]]);
  const preview = previewDialog(el);
  expect(preview.shadowRoot!.querySelector(".paper")).not.toBeNull();
  const modal = preview.shadowRoot!.querySelector("wt-modal")!;
  await vi.waitFor(() =>
    expect(modal.shadowRoot!.activeElement).toBe(modal.shadowRoot!.querySelector("h2")),
  );
});

it("guards repeated Add presses while pending, allows Test Print, and permits retry after failure", async () => {
  let reject!: (reason: unknown) => void;
  const pending = new Promise<{ id: string }>((_, fail) => {
    reject = fail;
  });
  const createPrinter = vi.fn().mockReturnValueOnce(pending).mockResolvedValue({ id: "p9" });
  const api = stubApi({
    createPrinter,
    listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await openDiscovery(el);
  await addDiscovered(el, q(el, "[data-test='register-a1:SN-1']")!);
  await flush(el);
  await addDiscovered(el, q(el, "[data-test='register-a1:SN-1']")!);
  expect(createPrinter).toHaveBeenCalledOnce();
  await openPrinter(el);
  q(el, "[data-test=print-ruler-p1]")!.click();
  await flush(el);
  expect(api.testPrint).toHaveBeenCalledExactlyOnceWith("p1");
  await addDiscovered(el, q(el, "[data-test='register-a1:SN-1']")!);
  expect(createPrinter).toHaveBeenCalledOnce();
  expect(
    q(el, "[data-test='register-a1:SN-1']")!.shadowRoot!.querySelector("button")!.disabled,
  ).toBe(true);
  reject({ code: "management.request_invalid" });
  await flush(el);
  await addDiscovered(el, q(el, "[data-test='register-a1:SN-1']")!);
  await flush(el);
  expect(createPrinter).toHaveBeenCalledTimes(2);
});

it.each([
  [1280, 900],
  [390, 844],
  [844, 390],
])(
  "keeps each discovered printer's Add button visible within the modal at %i × %i",
  async (width, height) => {
    await page.viewport(width, height);
    try {
      const api = stubApi({
        listDiscoveredPrinters: vi.fn().mockResolvedValue([...discovered, ...discoveredNetwork]),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      q(el, "[data-test=open-add-printer]")!.click();
      await flush(el);
      const modal = q(el, "[data-test=new-printer-modal]")!;
      const bounds = modal.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
      expect(
        getComputedStyle(q(el, '[data-test="discovered-row-a1:10.0.0.77:9100"]')!).overflowWrap,
      ).toBe("anywhere");
      const add = q(el, '[data-test="register-a1:10.0.0.77:9100"]')!.getBoundingClientRect();
      expect(add.right).toBeLessThan(bounds.right);
      expect(add.left).toBeGreaterThan(bounds.left);
    } finally {
      await page.viewport(1280, 900);
    }
  },
);

it("hides a scan result that is already registered and shows when it was seen against that printer", async () => {
  showOptionalPrinterColumns("agent");
  const api = stubApi({
    listDiscoveredPrinters: vi.fn().mockResolvedValue(discoveredRegisteredNetwork),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  expect(timeSentence(q(el, "[data-test=printer-last-seen-p1]"))).toEqual({
    text: fill("printers.seen_at", { agent: "Kitchen agent" }),
    at: "2023-11-14T22:13:20.000Z",
  });
  expect(q(el, "[data-test=printer-last-seen-p2]")).toBeNull();

  q(el, "[data-test=open-add-printer]")!.click();
  await flush(el);
  expect(q(el, '[data-test="discovered-row-a1:10.0.0.5:9100"]')).toBeNull();
  expect(q(el, "[data-test=add-result-0]")).toBeNull();
});

it("shows no seen-status when the reporting agent's row is gone", async () => {
  showOptionalPrinterColumns("agent");
  const api = stubApi({
    listDiscoveredPrinters: vi
      .fn()
      .mockResolvedValue([{ ...discoveredRegisteredNetwork[0]!, agentName: null }]),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  expect(q(el, "[data-test=printer-last-seen-p1]")).toBeNull();
});

it.each([
  ["open-add-agent", "new-agent-modal", "cancel-new-agent"],
  ["open-add-printer", "new-printer-modal", "cancel-new-printer"],
  ["edit-agent-a1", "edit-agent-modal", "cancel-edit-agent"],
])(
  "closing %s runs the dialog close event and restores keyboard focus",
  async (opener, modalId, closer) => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    const trigger = document.createElement("button");
    el.before(trigger);
    try {
      trigger.focus();
      q(el, `[data-test=${opener}]`)!.click();
      await flush(el);
      const modal = q(el, `[data-test=${modalId}]`)!;
      const closed = vi.fn();
      modal.addEventListener("wt-close", closed);
      (q(el, `[data-test=${closer}]`) ??
        modal.querySelector<HTMLElement>("wt-form-actions wt-button"))!.click();
      await flush(el);
      await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
      expect(document.activeElement).toBe(trigger);
    } finally {
      trigger.remove();
    }
  },
);

it("opens the details form from a printer row's Edit action", async () => {
  history.replaceState(null, "", "/printers/view/printers");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api: stubApi() });
  await flush(el);
  await selectTab(el, "printers");
  const edit = q(el, "a[data-test=edit-printer-p1]")!;
  expect(edit?.getAttribute("href")).toBe("/printers/view/printers/printer/p1/editor/edit");
  const menu = edit.closest("dashboard-row-actions")!;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  await userEvent.click(trigger);
  await userEvent.keyboard("{Tab}{Enter}");
  await flush(el);
  expect(location.pathname).toBe("/printers/view/printers/printer/p1/editor/edit");
  expect(q(el, '[name="printer-detail-name"]')).not.toBeNull();
  expect(inputFocused(el, '[name="printer-detail-name"]')).toBe(true);
  expect(q(el, "[data-test=edit-printer-modal]")).toBeNull();
  history.back();
  await expect.poll(() => location.pathname).toBe("/printers/view/printers");
  await expect.poll(() => detailsOpen(el)).toBe(false);
  await expect.poll(() => trigger.matches(":focus")).toBe(true);
});

it("shows system-switched-off printers without manual on/off controls", async () => {
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api: stubApi() });
  await flush(el);
  await selectTab(el, "printers");
  for (const id of ["p1", "p2", "p3"])
    expect(q(el, `[data-test="printer-row-${id}"]`)).not.toBeNull();
  expect(
    q(el, '[data-test="printer-row-p2"]')!.closest("tr")!.querySelector('[part~="job-status"]')
      ?.parentElement?.textContent,
  ).toContain(t("printers.list_off"));
  expect(q(el, '[data-test^="deactivate-printer-"]')).toBeNull();
  expect(q(el, '[data-test="printer-add-again-p2"]')?.parentElement?.textContent).toContain(
    t("printers.list_off"),
  );
  expect(q(el, '[data-test="printer-add-again-p1"]')).toBeNull();
  await openPrinterDetails(el);
  expect(q(el, '[name="printer-detail-active"]')).toBeNull();
});

it.each(["usb", "bluetooth", "network_tcp"] as const)(
  "Add restores a retained %s printer with its saved name",
  async (transport) => {
    let restored = false;
    const stored = {
      ...printers[2]!,
      name: "Saved kitchen name",
      transport,
      host: transport === "network_tcp" ? "10.0.0.88" : null,
      port: 9100,
      localKey: transport === "network_tcp" ? null : "SN-2",
    };
    const device = {
      ...discovered[1]!,
      transport,
      host: stored.host,
      port: stored.port,
      localKey: stored.localKey ?? undefined,
      retainedName: stored.name,
      seenNow: false,
      alreadyRegistered: false,
      printerId: null,
      ...(transport === "bluetooth" ? { printerLike: true as const, paired: true as const } : {}),
    };
    const api = stubApi({
      listPrinters: vi
        .fn()
        .mockImplementation(async () => (restored ? [{ ...stored, active: true }] : [])),
      listDiscoveredPrinters: vi.fn().mockResolvedValue([device]),
      createPrinter: vi.fn().mockImplementation(async () => {
        restored = true;
        return { id: stored.id };
      }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    const key = stored.localKey ?? "10.0.0.88:9100";
    const add = q(el, `[data-test="register-a1:${key}"]`)!;
    expect(add).not.toBeNull();
    expect(add.textContent).toContain(t("action.add"));
    add.click();
    await flush(el);
    const field = q(el, 'wt-input[name="new-printer-name"]') as HTMLElementTagNameMap["wt-input"];
    expect(field.value).toBe("Saved kitchen name");
    expect(field.readonly).toBe(true);
    expect(q(el, "[data-test=name-printer-modal]")!.textContent).not.toContain(
      "Next: calibrate it",
    );
    expect(api.createPrinter).not.toHaveBeenCalled();
    q(el, "[data-test=confirm-add-printer]")!.click();
    await vi.waitFor(() => expect(api.createPrinter).toHaveBeenCalledOnce());
    expect(api.updatePrinter).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(q(el, "[data-test=name-printer-modal]")).toBeNull());
    expect(q(el, `[data-test="register-a1:${key}"]`)).toBeNull();
    await vi.waitFor(() =>
      expect(text(el, "[data-test=printer-row-p3]")).toContain("Saved kitchen name"),
    );
    expect(q(el, "[data-test=calibration-step-1]")).toBeNull();
  },
);

it("keeps a disabled printer available when adding it again fails", async () => {
  const api = stubApi({
    listDiscoveredPrinters: vi.fn().mockResolvedValue([discovered[1]!]),
    createPrinter: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await openDiscovery(el);
  await addDiscovered(el, q(el, "[data-test='register-a1:SN-2']")!);
  await flush(el);
  expect(api.createPrinter).toHaveBeenCalledOnce();
  expect(q(el, "[data-test='register-a1:SN-2']")).not.toBeNull();
  expect(text(el, "[role=alert]")).toContain(codeMessage("printer.not_found"));
  expect(await bottomOf(el, footerOf("new-printer-modal"))).toBe(codeMessage("printer.not_found"));
  expect(topAlertOf(el, "new-printer-modal")).toBeNull();
});

it.each(["printers", "queue"] as const)(
  "opens printer details then the details form from %s",
  async (view) => {
    await showWideTables();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await selectTab(el, view);
    const opener =
      view === "printers" ? printerRowLink(el, "p1") : q(el, "[data-test=job-printer-j1]")!;
    opener.click();
    await flush(el);
    expect(q(el, "[data-test=printer-status]")?.checkVisibility()).toBe(true);
    expect(q(el, "[data-test=edit-printer-modal]")).toBeNull();
    expect(text(el, "[data-test=printer-status]")).not.toContain("10.0.0.9:9100");
    openDetailsEdit(el);
    await flush(el);
    expect(q(el, "[data-test=edit-printer-modal]")).toBeNull();
    expect((q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput)?.value).toBe(
      "Kitchen",
    );
  },
);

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

it("opens a draggable printer row link and Close returns to its tab", async () => {
  history.replaceState(null, "", "/devices");
  history.pushState(null, "", "/printers/view/printers");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  const row = q(el, "[data-test=printer-row-p1]")!.closest("tr")!;
  const links = [
    ...row.querySelectorAll<HTMLAnchorElement>(
      'a[href]:not([aria-hidden="true"], dashboard-row-actions a)',
    ),
  ];
  expect(links.map((link) => [link.pathname, link.getAttribute("aria-label")])).toEqual([
    ["/printers/view/printers/printer/p1", `${t("printers.open")}: Kitchen`],
  ]);
  const link = links[0]!;
  const push = vi.spyOn(history, "pushState");
  expect(link.draggable).toBe(true);
  await userEvent.click(link, { position: { x: 8, y: 12 } });
  await expect.poll(() => detailsOpen(el)).toBe(true);
  expect(selectedTab(el)).toBe("printers");
  expect(location.pathname).toBe(link.pathname);
  expect(push).toHaveBeenCalledTimes(1);
  await closeDetails(el);
  await expect.poll(() => location.pathname).toBe("/printers/view/printers");
  expect(detailsOpen(el)).toBe(false);
  await expect.poll(() => link.matches(":focus")).toBe(true);
  history.back();
  await expect.poll(() => location.pathname).toBe("/devices");
});

it("returns focus to the row link when browser Back closes the printer details", async () => {
  history.replaceState(null, "", "/devices");
  history.pushState(null, "", "/printers/view/printers");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api: stubApi() });
  await flush(el);
  const link = printerRowLink(el, "p1");
  await userEvent.click(link, { position: { x: 8, y: 12 } });
  await expect.poll(() => detailsOpen(el)).toBe(true);
  history.back();
  await expect.poll(() => detailsOpen(el)).toBe(false);
  await expect.poll(() => link.matches(":focus")).toBe(true);
});

it("opens the details from the print queue and closes back to the queue", async () => {
  await showWideTables();
  history.replaceState(null, "", "/printers/view/queue");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  const link = q(el, "a[data-test=job-printer-j1]") as HTMLAnchorElement | null;
  expect(link?.pathname).toBe("/printers/view/queue/printer/p1");

  const browserDefault = vi.fn((event: Event) => {
    const available = !event.defaultPrevented;
    event.preventDefault();
    return available;
  });
  el.addEventListener("click", browserDefault, { once: true });
  link!.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, ctrlKey: true }),
  );
  await flush(el);
  expect(browserDefault).toHaveReturnedWith(true);
  expect(detailsOpen(el)).toBe(false);
  expect(location.pathname).toBe("/printers/view/queue");

  await userEvent.click(link!);
  await flush(el);
  expect(detailsOpen(el)).toBe(true);
  expect(selectedTab(el)).toBe("queue");
  expect(location.pathname).toBe(link!.pathname);
  expect(q(el, "[data-test=job-printer-j1]")).not.toBeNull();
  await closeDetails(el);
  expect(selectedTab(el)).toBe("queue");
  expect(location.pathname).toBe("/printers/view/queue");
  expect(q(el, "[data-test=job-printer-j1]")!.matches(":focus-within")).toBe(true);
});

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

it.each(["printers", "queue"])("opens the details from a printer address on %s", async (view) => {
  history.replaceState(null, "", `/printers/view/${view}/printer/p1`);
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  expect(detailsOpen(el)).toBe(true);
  expect(q(el, "[data-test=printer-details-modal]")!.getAttribute("heading")).toBe("Kitchen");
  expect(selectedTab(el)).toBe(view);
  const edit = q(el, "[data-test=edit-printer-details]")!.shadowRoot!.querySelector("a");
  const address = location.pathname;
  expect(edit?.pathname).toBe(`${address}/editor/edit`);
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  await checkBrowserClick(el, edit!);
  expect(q(el, '[name="printer-detail-name"]')).toBeNull();
  await userEvent.click(edit!);
  await flush(el);
  expect(q(el, '[name="printer-detail-name"]')!.matches(":focus-within")).toBe(true);
  expect(location.pathname).toBe(address);
  expect(push).not.toHaveBeenCalled();
  q(el, "[data-test=cancel-printer-details]")!.click();
  await flush(el);
  expect(q(el, "[data-test=edit-printer-details]")!.matches(":focus-within")).toBe(true);
});

it("links calibration from Details in the queue", async () => {
  history.replaceState(null, "", "/printers/view/queue/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api: stubApi() });
  await flush(el);
  const link = q(el, "[data-test=calibrate-printer-details]")!.shadowRoot!.querySelector("a");
  expect(link?.pathname).toBe("/printers/view/queue/printer/p1/editor/calibrate/step/1");
  await checkBrowserClick(el, link!);
  expect(q(el, "[data-test=edit-printer-modal]")).toBeNull();
  await userEvent.click(link!);
  await flush(el);
  expect(q(el, "[data-test=edit-printer-modal]")).not.toBeNull();
});

it("says a printer named in the address does not exist, once both lists are read", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/nope");
  let release: (rows: Printer[]) => void = () => {};
  const listing = new Promise<Printer[]>((resolve) => {
    release = resolve;
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({ listPrinters: vi.fn().mockReturnValue(listing) }),
  });
  await flush(el);
  expect(detailsOpen(el)).toBe(true);
  expect(q(el, "[data-test=printer-details-loading]")).not.toBeNull();
  await vi.waitFor(() =>
    expect(
      q(el, "[data-test=printer-details-loading]")!.querySelector("wt-placeholder"),
    ).not.toBeNull(),
  );
  expect(text(el, "[data-test=printer-details-modal]")).not.toContain(t("printers.table_loading"));
  release(printers);
  await flush(el);
  expect(detailsOpen(el)).toBe(false);
  expect(location.pathname).toBe("/printers/view/printers");
  await expect
    .element(page.getByText(t("printers.link_unavailable"), { exact: true }))
    .toBeVisible();
});

it("returns from Forward to a deleted printer without leaving two list entries", async () => {
  history.replaceState(null, "", "/devices");
  history.pushState(null, "", "/printers/view/printers");
  const liveData = new LiveData();
  const api = stubApi({ liveData } as Partial<DashboardApi>);
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  printerRowLink(el, "p1").click();
  await expect.poll(() => location.pathname).toBe("/printers/view/printers/printer/p1");
  history.back();
  await expect.poll(() => location.pathname).toBe("/printers/view/printers");
  vi.mocked(api.listPrinters).mockResolvedValue(printers.slice(1));
  liveData.invalidate([{ type: "printers", id: "p1" }]);
  await expect.poll(() => q(el, "[data-test=printer-row-p1]")).toBeNull();

  history.forward();
  await expect
    .element(page.getByText(t("printers.link_unavailable"), { exact: true }))
    .toBeVisible();
  await expect.poll(() => location.pathname).toBe("/printers/view/printers");
  expect(detailsOpen(el)).toBe(false);
  history.back();
  await expect.poll(() => location.pathname).toBe("/devices");
});

it("closes the details of a printer deleted from another tab and says so", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const liveData = new LiveData();
  const api = stubApi({ liveData } as Partial<DashboardApi>);
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  expect(detailsOpen(el)).toBe(true);
  vi.mocked(api.listPrinters).mockResolvedValue(printers.slice(1));
  liveData.invalidate([{ type: "printers", id: "p1" }]);
  await vi.waitFor(() => expect(detailsOpen(el)).toBe(false));
  await flush(el);
  expect(location.pathname).not.toContain("/printer/p1");
  await expect
    .element(page.getByText(t("printers.link_unavailable"), { exact: true }))
    .toBeVisible();
});

it("closing the details returns to the tab they were opened from", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1?keep=yes");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  expect(detailsHeading(el)).toContain("Kitchen");
  await closeDetails(el);
  expect(location.search).toBe("?keep=yes");
  expect(location.pathname).toBe("/printers/view/printers");
  expect(q(el, "[data-test=printers-table]")!.checkVisibility()).toBe(true);
});

it("does not rewrite a route outside Printers while a name draft is open", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', "Changed printer");
  history.pushState(null, "", "/devices");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  expect(location.pathname).toBe("/devices");
});

it("shows each detail once, with the status summary above Prints, Connection and Paper and drawer", async () => {
  await page.viewport(1280, 800);
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  const modal = q(el, "[data-test=printer-details-modal]")!;
  expect(modal.querySelector("wt-disclosure")).toBeNull();
  expect([...modal.querySelectorAll("h3")].map((h) => h.textContent!.trim())).toEqual([
    t("printers.list_unused"),
    "Imprime",
    t("printers.connection"),
    t("printers.details_paper"),
  ]);
  expect(modal.querySelector("h1")).toBeNull();
  const connection = q(el, "[data-test=printer-section-connection]")!;
  expect([...connection.querySelectorAll("dt")].map((label) => label.textContent?.trim())).toEqual([
    "Conectada por",
    t("printers.list_reached_through"),
  ]);
  expect(connection.textContent).toContain("Red · 10.0.0.9");
  expect(modal.textContent).not.toContain(t("printers.status_active"));
  const value = connection.querySelector("dd")!;
  const label = value.previousElementSibling as HTMLElement;
  expect(
    Math.abs(label.getBoundingClientRect().top - value.getBoundingClientRect().top),
  ).toBeLessThanOrEqual(2);
  expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(
    value.getBoundingClientRect().left,
  );
});

it("keeps the missing-agent explanation separate from the last successful print", async () => {
  vi.setSystemTime(new Date(2026, 11, 5, 22));
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const lastPrintAt = new Date(2026, 11, 5, 20, 52).toISOString();
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({
      listPrinters: vi.fn().mockResolvedValue([
        {
          ...printers[0],
          transport: "usb",
          localKey: "usb-printer",
          host: null,
          port: null,
          lastPrintAt,
        },
      ]),
    }),
  });
  await flush(el);
  expect(timeSentence(q(el, "[data-test=printer-section-status] p"))).toEqual({
    text: `Ningún agente de impresión la detecta. ${t("printers.list_last_printed")} {time}.`,
    at: lastPrintAt,
  });
});

it("keeps a refused queue jump from changing the next close", async () => {
  history.replaceState(null, "", "/printers/view/printers");
  const { el, app } = await mountSharedPrinter(
    stubApi({
      listPrinters: vi.fn().mockResolvedValue([{ ...printers[0], pendingJobs: 1 }]),
    }),
  );
  await flush(el);
  await openPrinterDetails(el);
  let name = "Kitchen";
  const draft = app.leave.coordinator.register({
    id: {},
    current: () => name,
    snapshot: (value) => value,
    equal: Object.is,
    restore: (value) => {
      name = value;
    },
  });
  name = "Edited";
  draft.changed();
  q(el, "[data-test=see-waiting-print-jobs]")!.click();
  await choosePrinter(el, "keep");
  expect(location.pathname).toBe("/printers/view/printers/printer/p1");
  pressCloseDetails(el);
  await choosePrinter(el, "discard");
  await expect.poll(() => location.pathname).toBe("/printers/view/printers");
  expect(selectedTab(el)).toBe("printers");
});

it("describes the named delivery failure and last success in sentences", async () => {
  vi.setSystemTime(new Date(2026, 11, 5, 22));
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const lastPrintAt = new Date(2026, 11, 5, 20, 52).toISOString();
  const lastDeliveryFailureAt = new Date(2026, 11, 5, 21, 4).toISOString();
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({
      listPrinters: vi.fn().mockResolvedValue([
        {
          ...printers[0],
          pendingJobs: 3,
          lastPrintAt,
          lastDeliveryFailureAt,
          lastDeliveryFailure: "print_job.connection_refused",
        },
      ]),
    }),
  });
  await flush(el);
  const summary = q(el, "[data-test=printer-section-status]");
  expect(summary?.querySelector("h3")?.textContent?.trim()).toBe(t("printers.list_unreachable"));
  expect(summary?.textContent?.replace(/\s*\.\s*/g, ". ")).toContain(
    `La impresora rechazó la conexión. ${t("printers.list_last_printed")}.`,
  );
  expect(
    [...summary!.querySelectorAll("wt-relative-time")].map((time) => time.getAttribute("datetime")),
  ).toEqual([lastDeliveryFailureAt, lastPrintAt]);
  expect(summary?.textContent).toContain("Hay 3 tickets en espera.");
  expect(summary?.querySelector("[data-test=see-waiting-print-jobs]")?.textContent?.trim()).toBe(
    "Hay 3 tickets en espera.",
  );
});

it("names the box in a working printer's last print and shows the compact paper rows", async () => {
  vi.setSystemTime(new Date(2026, 11, 5, 22));
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const lastPrintAt = new Date(2026, 11, 5, 20, 52).toISOString();
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({
      listAgents: vi.fn().mockResolvedValue([{ ...agents[0], name: "Servidor", onThisBox: true }]),
      listPrinters: vi.fn().mockResolvedValue([
        {
          ...printers[0],
          lastPrintAt,
          lastPrintAgentId: "a1",
        },
      ]),
    }),
  });
  await flush(el);
  expect(timeSentence(q(el, "[data-test=printer-section-status] p"))).toEqual({
    text: `${t("printers.list_last_printed")} {time} a través del servidor.`,
    at: lastPrintAt,
  });
  expect(q(el, "[data-test=printer-drawer]")?.previousElementSibling?.textContent?.trim()).toBe(
    "Cajón portamonedas",
  );
  expect(text(el, "[data-test=printer-drawer]")).toBe("Ninguno");
  expect(q(el, "[data-test=printer-portable]")?.previousElementSibling?.textContent?.trim()).toBe(
    "Portátil",
  );
});

it("opens the selected printer’s jobs from its details and restores the saved queue filters on Back", async () => {
  history.replaceState(null, "", "/printers/view/printers");
  const printing = { ...jobs[0], id: "waiting", status: "queued", lastError: null };
  const other = { ...printing, id: "other", printerId: "p2", printerName: "Remote" };
  const api = stubApi({
    listPrinters: vi.fn().mockResolvedValue([{ ...printers[0], pendingJobs: 1 }, printers[1]]),
    listRecentJobs: vi.fn().mockResolvedValue([printing, other, jobs[1]]),
  });
  const { el } = await mountSharedPrinter(api);
  await flush(el);
  await selectTab(el, "queue");
  const table = () => q(el, "[data-test=jobs-table]") as import("@waitron/ui").WtDataTable;
  table().chooseFilter("status", ["done"]);
  const search = tableSearchInput(table().shadowRoot!);
  search.value = "Remote";
  search.dispatchEvent(new Event("input"));
  await flush(el);
  expect(table().shownKeys()).toEqual([]);
  await selectTab(el, "printers");
  printerRowLink(el, "p1").click();
  await expect.poll(() => location.pathname).toBe("/printers/view/printers/printer/p1");
  await flush(el);
  const see = q(el, "[data-test=see-waiting-print-jobs]");
  expect(see).not.toBeNull();
  expect(see!.textContent?.trim()).toBe(t("printers.summary_waiting_one"));
  const detailPosition = navigationGuardFor(window)!.position;
  see!.click();
  await expect.poll(() => detailsOpen(el)).toBe(false);
  await expect.poll(() => table().shownKeys()).toEqual(["waiting", "j2"]);
  expect(location.pathname).toBe("/printers/view/queue");
  expect(navigationGuardFor(window)!.position).toEqual(detailPosition);
  history.back();
  await expect.poll(() => location.pathname).toBe("/printers/view/printers");
  await expect.poll(() => selectedTab(el)).toBe("printers");
  await selectTab(el, "queue");
  expect(table().shownKeys()).toEqual(["j2"]);
});

it("fits the printer window to its details", async () => {
  await showWideTables();
  history.replaceState(null, "", "/printers/view/queue/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({ listPrinters: vi.fn().mockResolvedValue([{ ...printers[0], pendingJobs: 1 }]) }),
  });
  await flush(el);

  const modal = q(el, "[data-test=printer-details-modal]")!;
  const body = modal.shadowRoot!.querySelector<HTMLElement>('[part="body"]')!;
  const content = q(el, "[data-test=printer-details-body]")!;
  const spaceBelowContent =
    body.getBoundingClientRect().bottom - content.getBoundingClientRect().bottom;
  expect(spaceBelowContent).toBeCloseTo(parseFloat(getComputedStyle(body).paddingBottom), 0);
});

it("links from the Print queue help badge to its guide section", async () => {
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api: stubApi() });
  await flush(el);
  await selectTab(el, "queue");
  const help = q(el, 'wt-help-tooltip[data-test="queue-help"]');
  expect(help?.getAttribute("mode")).toBe("help-mode");
  expect(help?.getAttribute("guide-href")).toMatch(/#print-queue$/);
  expect(help?.slot).toBe("toolbar-start");
  expect(el.shadowRoot!.textContent).not.toContain(
    "Tickets and receipts waiting to print, and recent ones.",
  );
});

it.each(["en", "es-ES"] as const)(
  "names the agent a USB or Bluetooth printer is connected through (%s)",
  async (locale) => {
    const before = currentLocale();
    setLocale(locale);
    try {
      const api = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered) });
      history.replaceState(null, "", "/printers/view/printers/printer/p3");
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      const row = q(el, "[data-test=printer-detail-connected-through]")!;
      expect(row.textContent!.trim()).toBe("Kitchen agent (USB)");
      expect((row.previousElementSibling as HTMLElement).textContent!.trim()).toBe(
        locale === "en" ? "Reached through" : "Conexión a través de",
      );
      expect(el.shadowRoot!.textContent).not.toMatch(
        /Can roam between agents|Puede cambiar de agente/,
      );
      vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([]);
      cleanupWidgets();
      history.replaceState(null, "", "/printers/view/printers/printer/p3");
      const again = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(again.el);
      expect(text(again.el, "[data-test=printer-detail-connected-through]")).toBe("—");
    } finally {
      setLocale(before);
    }
  },
);

it.each([
  ["usb", "SN-2", "USB · SN-2"],
  ["bluetooth", "11:22:33:44:55:66", "Bluetooth · 11:22:33:44:55:66"],
  ["bluetooth", null, "Bluetooth"],
] as const)(
  "shows the saved %s identifier %s without a discovery report",
  async (transport, localKey, label) => {
    history.replaceState(null, "", "/printers/view/printers/printer/p3");
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listPrinters: vi.fn().mockResolvedValue([{ ...printers[2], transport, localKey }]),
        listDiscoveredPrinters: vi.fn().mockResolvedValue([]),
      }),
    });
    await flush(el);
    expect(text(el, "[data-test=printer-transport-p3]")).toBe(label);
  },
);

it("distinguishes a receipt printer on a nonstandard port in Connection", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({ listPrinters: vi.fn().mockResolvedValue([{ ...printers[0], port: 19109 }]) }),
  });
  await flush(el);
  expect(text(el, "[data-test=printer-transport-p1]")).toContain("10.0.0.9:19109");
});

it("shows the network address with the last successful agent and keeps the port in Edit", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({
      listPrinters: vi
        .fn()
        .mockResolvedValue([
          { ...printers[0], lastPrintAt: "2026-09-11T12:34:00Z", lastPrintAgentId: "a1" },
        ]),
    }),
  });
  await flush(el);
  expect(text(el, "[data-test=printer-transport-p1]")).toBe("Red · 10.0.0.9");
  expect(text(el, "[data-test=printer-detail-connected-through]")).toBe("Kitchen agent");
  expect(text(el, "[data-test=printer-section-connection]")).not.toContain(":9100");
  openDetailsEdit(el);
  await flush(el);
  expect(q(el, '[name="printer-detail-host"]')).toHaveProperty("value", "10.0.0.9");
  expect(q(el, '[name="printer-detail-port"]')).toHaveProperty("value", "9100");
});

it("shows the elapsed time since the last send to a receipt printer", async () => {
  pinPrinterDay();
  const lastPrintAt = "2026-12-05T11:00:00.000Z";
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({
      listAgents: vi.fn().mockResolvedValue([{ ...agents[0], name: "Kitchen {time} agent" }]),
      listPrinters: vi
        .fn()
        .mockResolvedValue([{ ...printers[0], lastPrintAt, lastPrintAgentId: "a1" }]),
      listDiscoveredPrinters: vi.fn().mockResolvedValue([
        {
          ...discovered[0],
          printerId: "p1",
          agentId: "a2",
          agentName: "Bar agent",
          lastSeenAt: new Date().toISOString(),
        },
      ]),
    }),
  });
  await flush(el);
  const shown = q(el, "[data-test=printer-section-status]");
  expect(timeWords(shown)).toBe("hace 1 h");
  expect(
    shown?.querySelector("wt-relative-time")?.shadowRoot?.querySelector('[role="tooltip"]')
      ?.textContent,
  ).toBe("5 dic 2026 11:00");
  expect(timeSentence(shown!.querySelector("p")).text).toBe(
    `${t("printers.list_last_printed")} {time} a través de Kitchen {time} agent.`,
  );
  expect(shown?.textContent).not.toContain("Bar agent");
});

it("starts calibration from printer details at the paper settings step", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  q(el, "[data-test=calibrate-printer-details]")!.click();
  await flush(el);
  expect(q(el, "[data-test=calibration-step-1]")?.checkVisibility()).toBe(true);
  expect(q(el, "[data-test=printer-name-p1]")).toBeNull();
});

it("offers detail edits and calibration without a second general printer editor", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);

  const footer = "[data-test=printer-details-modal] > wt-form-actions[slot=footer]";
  expect(q(el, `${footer} [data-test=edit-printer-details]`)).not.toBeNull();
  expect(q(el, `${footer} [data-test=calibrate-printer-details]`)).not.toBeNull();
  expect(q(el, "[data-test=printer-section-connection]")).not.toBeNull();
  expect(q(el, "[data-test=printer-section-calibration]")).not.toBeNull();
  expect(q(el, "[data-test=edit-printer-name]")).toBeNull();
  expect(q(el, "[data-test=edit-printer-connection]")).toBeNull();
});

it("closes calibration for the previous printer when browser navigation selects another", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  q(el, "[data-test=calibrate-printer-details]")!.click();
  await flush(el);
  expect(q(el, "[data-test=edit-printer-modal]")).not.toBeNull();

  history.pushState(null, "", "/printers/view/printers/printer/p2");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);

  expect(detailsHeading(el)).toContain("Remote");
  expect(q(el, "[data-test=edit-printer-modal]")).toBeNull();
});

it("edits a printer name on its details page without opening the calibration wizard", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  let stored = { ...printers[0]! };
  const api = stubApi({
    listPrinters: vi.fn().mockImplementation(async () => [stored]),
    updatePrinter: vi.fn().mockImplementation(async (_id, patch) => {
      stored = { ...stored, ...patch };
    }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  expect(q(el, "[data-test=edit-printer-modal]")).toBeNull();
  typeField(el, '[name="printer-detail-name"]', "Kitchen receipt");
  saveDetailsEdit(el);
  await vi.waitFor(() =>
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", { name: "Kitchen receipt" }),
  );
  await flush(el);
  expect(detailsHeading(el)).toBe("Kitchen receipt");
  expect(q(el, '[name="printer-detail-name"]')).toBeNull();
});

it("saves the details form when Enter is pressed in the name field", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const api = stubApi();
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', "Kitchen receipt");
  await flush(el);
  const input = q(el, '[name="printer-detail-name"]')!.shadowRoot!.querySelector("input")!;
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
  );
  await vi.waitFor(() =>
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", { name: "Kitchen receipt" }),
  );
});

it("saves the details form when Enter is pressed in the address field", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const api = stubApi();
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-host"]', "10.0.0.20");
  await flush(el);
  const input = q(el, '[name="printer-detail-host"]')!.shadowRoot!.querySelector("input")!;
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
  );
  await vi.waitFor(() =>
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", { host: "10.0.0.20", port: 9100 }),
  );
});

it("focuses the printer name when Edit opens the details form", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  expect(inputFocused(el, '[name="printer-detail-name"]')).toBe(true);
});

it("marks the printer name as required in the details form", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  const field = q(el, '[name="printer-detail-name"]')!;
  expect(field.shadowRoot!.querySelector("input")!.required).toBe(true);
  expect(field.shadowRoot!.querySelector("[data-required]")?.textContent).toBe("*");
});

it("shows a refused details save below the form and leaves Save available", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const api = stubApi({
    updatePrinter: vi.fn().mockRejectedValueOnce({ code: "connection.failed" }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', "Kitchen receipt");
  saveDetailsEdit(el);
  await vi.waitFor(async () =>
    expect(await detailsBottom(el)).toBe(codeMessage("connection.failed")),
  );
  expect((q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput).error).toBe("");
  expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(false);
  saveDetailsEdit(el);
  await vi.waitFor(() => expect(api.updatePrinter).toHaveBeenCalledTimes(2));
});

it("locks the details name while its save is pending and unlocks it on refusal", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  let refuse!: (reason: unknown) => void;
  const api = stubApi({
    updatePrinter: vi.fn().mockReturnValue(
      new Promise<void>((_resolve, reject) => {
        refuse = reject;
      }),
    ),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', "Kitchen receipt");
  saveDetailsEdit(el);
  await flush(el);
  const field = q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput;
  expect(field.shadowRoot!.querySelector("input")!.disabled).toBe(true);
  refuse({ code: "connection.failed" });
  await vi.waitFor(() => expect(field.shadowRoot!.querySelector("input")!.disabled).toBe(false));
  expect(await detailsBottom(el)).toBe(codeMessage("connection.failed"));
});

it("keeps the next printer's name draft when an earlier save finishes", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  let finishSave!: () => void;
  const api = stubApi({
    updatePrinter: vi.fn().mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishSave = resolve;
      }),
    ),
  });
  const { el } = await mountSharedPrinter(api);
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', "Receipt desk");
  saveDetailsEdit(el);
  await vi.waitFor(() =>
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", { name: "Receipt desk" }),
  );

  history.pushState(null, "", "/printers/view/printers/printer/p2");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  expect((q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput).value).toBe(
    "Receipt desk",
  );
  await choosePrinter(el, "discard");
  history.pushState(null, "", "/printers/view/printers/printer/p2");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  expect(detailsHeading(el)).toContain("Remote");
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', "Cloud copy");

  finishSave();
  await flush(el);
  expect((q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput).value).toBe(
    "Cloud copy",
  );
});

it("asks before leaving a printer with an unsaved name through All printers", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountSharedPrinter(stubApi());
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', "Unsaved kitchen");
  pressCloseDetails(el);
  await flush(el);
  expect(location.pathname).toBe("/printers/view/printers/printer/p1");
  expect(q(el, '[name="printer-detail-name"]')).not.toBeNull();
  await expect.poll(() => questionOf(el).open).toBe(true);
  await choosePrinter(el, "discard");
  await flush(el);
  expect(location.pathname).toBe("/printers/view/printers");
});

it("keeps an unsaved printer name when browser Back first leaves its details", async () => {
  history.replaceState(null, "", "/printers/view/printers");
  history.pushState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountSharedPrinter(stubApi());
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', "Unsaved kitchen");

  const firstPop = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  history.back();
  await firstPop;
  await flush(el);
  expect(location.pathname).toBe("/printers/view/printers/printer/p1");
  expect((q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput).value).toBe(
    "Unsaved kitchen",
  );
  await expect.poll(() => questionOf(el).open).toBe(true);

  await choosePrinter(el, "discard");
  await vi.waitFor(() => expect(location.pathname).toBe("/printers/view/printers"));
  await flush(el);
  expect(q(el, "[data-test=printer-status]")).toBeNull();
});

it("still asks on browser Back after keeping an unsaved name on Close", async () => {
  history.replaceState(null, "", "/printers/view/printers");
  history.pushState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountSharedPrinter(stubApi());
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', "Unsaved kitchen");
  pressCloseDetails(el);
  await flush(el);
  await expect.poll(() => questionOf(el).open).toBe(true);

  await choosePrinter(el, "keep");

  const firstPop = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  history.back();
  await firstPop;
  await flush(el);
  expect(location.pathname).toBe("/printers/view/printers/printer/p1");
  expect((q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput).value).toBe(
    "Unsaved kitchen",
  );
});

it("keeps an unsaved printer connection when browser Back first leaves its details", async () => {
  history.replaceState(null, "", "/printers/view/printers");
  history.pushState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountSharedPrinter(stubApi());
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-host"]', "10.0.0.88");

  const firstPop = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  history.back();
  await firstPop;
  await flush(el);
  expect(location.pathname).toBe("/printers/view/printers/printer/p1");
  expect((q(el, '[name="printer-detail-host"]') as import("@waitron/ui").WtInput).value).toBe(
    "10.0.0.88",
  );
  await expect.poll(() => questionOf(el).open).toBe(true);

  await choosePrinter(el, "discard");
  await vi.waitFor(() => expect(location.pathname).toBe("/printers/view/printers"));
  await flush(el);
  expect(q(el, "[data-test=printer-status]")).toBeNull();
});

it("marks an empty printer name without a sentence", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', " ");
  await flush(el);
  expect(errorOf(el, '[name="printer-detail-name"]')).toBe("");
  expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(false);
  saveDetailsEdit(el);
  await flush(el);
  expect((q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput).error).toBe(
    EMPTY_REQUIRED,
  );
  expect(await detailsBottom(el)).toBe("");
  expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(true);
});

it("saves network connection edits from printer details", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  let stored = { ...printers[0]! };
  const api = stubApi({
    listPrinters: vi.fn().mockImplementation(async () => [stored]),
    updatePrinter: vi.fn().mockImplementation(async (_id, patch) => {
      stored = { ...stored, ...patch };
    }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-host"]', "10.0.0.88");
  typeField(el, '[name="printer-detail-port"]', "9101");
  saveDetailsEdit(el);
  await vi.waitFor(() =>
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", { host: "10.0.0.88", port: 9101 }),
  );
  await flush(el);
  await expect.poll(() => q(el, '[name="printer-detail-port"]')).toBeNull();
  openDetailsEdit(el);
  await flush(el);
  expect(q(el, '[name="printer-detail-host"]')).toHaveProperty("value", "10.0.0.88");
  expect(q(el, '[name="printer-detail-port"]')).toHaveProperty("value", "9101");
});

it("marks an invalid network port beside the field and keeps Save disabled", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const api = stubApi();
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-port"]', "65536");
  await flush(el);
  saveDetailsEdit(el);
  await flush(el);
  expect((q(el, '[name="printer-detail-port"]') as import("@waitron/ui").WtInput).error).toBe(
    t("printers.port_invalid"),
  );
  expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(true);
  expect(api.updatePrinter).not.toHaveBeenCalled();
});

it("keeps a refused network connection edit available to retry", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const api = stubApi({
    updatePrinter: vi.fn().mockRejectedValueOnce({ code: "connection.failed" }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-host"]', "10.0.0.88");
  saveDetailsEdit(el);
  await vi.waitFor(async () =>
    expect(await detailsBottom(el)).toContain(codeMessage("connection.failed")),
  );
  expect((q(el, '[name="printer-detail-host"]') as import("@waitron/ui").WtInput).value).toBe(
    "10.0.0.88",
  );
  saveDetailsEdit(el);
  await vi.waitFor(() => expect(api.updatePrinter).toHaveBeenCalledTimes(2));
});

it("locks network fields while their save is pending and unlocks them on refusal", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  let refuse!: (reason: unknown) => void;
  const api = stubApi({
    updatePrinter: vi.fn().mockReturnValue(
      new Promise<void>((_resolve, reject) => {
        refuse = reject;
      }),
    ),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-host"]', "10.0.0.88");
  saveDetailsEdit(el);
  await flush(el);
  const fields = ['[name="printer-detail-host"]', '[name="printer-detail-port"]'];
  for (const selector of fields)
    expect(q(el, selector)!.shadowRoot!.querySelector("input")!.disabled).toBe(true);
  refuse({ code: "connection.failed" });
  await vi.waitFor(() =>
    expect(q(el, fields[0]!)!.shadowRoot!.querySelector("input")!.disabled).toBe(false),
  );
  for (const selector of fields)
    expect(q(el, selector)!.shadowRoot!.querySelector("input")!.disabled).toBe(false);
  expect(await detailsBottom(el)).toContain(codeMessage("connection.failed"));
});

it("keeps the next printer's connection draft when an earlier save finishes", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const second = { ...printers[0]!, id: "p2", name: "Second network printer" };
  let finishFirst!: () => void;
  const api = stubApi({
    listPrinters: vi.fn().mockResolvedValue([printers[0]!, second]),
    updatePrinter: vi.fn().mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishFirst = resolve;
      }),
    ),
  });
  const { el } = await mountSharedPrinter(api);
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-host"]', "10.0.0.88");
  saveDetailsEdit(el);
  await vi.waitFor(() =>
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", { host: "10.0.0.88", port: 9100 }),
  );

  history.pushState(null, "", "/printers/view/printers/printer/p2");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  await expect.poll(() => questionOf(el).open).toBe(true);
  await choosePrinter(el, "discard");
  history.pushState(null, "", "/printers/view/printers/printer/p2");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-host"]', "10.0.0.99");
  finishFirst();
  await flush(el);

  expect((q(el, '[name="printer-detail-host"]') as import("@waitron/ui").WtInput).value).toBe(
    "10.0.0.99",
  );
  saveDetailsEdit(el);
  await vi.waitFor(() =>
    expect(api.updatePrinter).toHaveBeenLastCalledWith("p2", { host: "10.0.0.99", port: 9100 }),
  );
});

it("asks before leaving a printer with a changed network connection", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountSharedPrinter(stubApi());
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-host"]', "10.0.0.88");
  pressCloseDetails(el);
  await flush(el);
  expect(q(el, '[name="printer-detail-host"]')).not.toBeNull();
  await expect.poll(() => questionOf(el).open).toBe(true);
  expect(questionOf(el).message).toBe(t("unsaved.message"));
  await choosePrinter(el, "keep");
  expect(location.pathname).toBe("/printers/view/printers/printer/p1");
  expect((q(el, '[name="printer-detail-host"]') as import("@waitron/ui").WtInput).value).toBe(
    "10.0.0.88",
  );
  pressCloseDetails(el);
  await choosePrinter(el, "discard");
  await flush(el);
  expect(location.pathname).toBe("/printers/view/printers");
});

it("shows the saved drawer independently of the profiles offering it, and the delivering agent without discovery", async () => {
  showOptionalPrinterColumns("agent");
  const api = stubApi({
    listPrinters: vi.fn().mockResolvedValue([
      {
        ...printers[0]!,
        hasCashDrawer: true,
        lastPrintAgentId: "a1",
        lastPrintAt: "2026-09-26T14:00:00.000Z",
      },
    ]),
    listPrinterProfiles: vi.fn().mockResolvedValue([]),
    listPrinterStationNames: vi.fn().mockResolvedValue([]),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api,
    canManage: true,
  });
  await flush(el);
  await selectTab(el, "printers");
  expect(text(el, "[data-test=printer-agent-p1]")).toBe("Kitchen agent");
  printerRowLink(el, "p1").click();
  await flush(el);
  expect(text(el, "[data-test=printer-drawer]")).toBe(t("printers.yes"));
  expect(text(el, "[data-test=printer-used-by-nothing]")).toBe(t("printers.used_by_nothing"));
  expect(timeSentence(q(el, "[data-test=printer-section-status]")).at).toBe(
    "2026-09-26T14:00:00.000Z",
  );
  expect(text(el, "[data-test=printer-detail-connected-through]")).toBe("Kitchen agent");
});

it("lists the profiles that offer a printer, following their changes but not a device's", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await selectTab(el, "printers");
  printerRowLink(el, "p1").click();
  await flush(el);
  const profilesField = q(el, "[data-test=printer-prints-receipt]")!;
  expect(text(el, "[data-test=printer-prints-receipt]")).toBe("Waitstaff, Counter");
  expect(profilesField.previousElementSibling!.textContent!.trim()).toBe(t("printers.use_receipt"));
  // A device's heartbeat changes `devices`; the offers do not read it.
  liveData.invalidate([{ type: "devices", id: "seen" }]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(api.listPrinterProfiles).toHaveBeenCalledTimes(1);
  vi.mocked(api.listPrinterProfiles).mockResolvedValue([printerProfiles[0]!]);
  liveData.invalidate([{ type: "device_profiles", id: "changed" }]);
  await vi.waitFor(() => expect(text(el, "[data-test=printer-prints-receipt]")).toBe("Waitstaff"));
});

const usedByProfiles: PrinterProfileOffer[] = [
  {
    printerId: "p1",
    pagePrinterId: null,
    profileId: "~",
    profileName: "Waitstaff",
    roles: ["receipt", "cash_drawer"],
    departmentId: "d1",
    departmentName: "Dining room",
  },
  {
    printerId: "p1",
    pagePrinterId: null,
    profileId: "dp2",
    profileName: "Counter",
    roles: ["receipt", "payment_slip", "invoice"],
    departmentId: "d1",
    departmentName: "Dining room",
  },
  {
    printerId: "p1",
    pagePrinterId: null,
    profileId: "dp3",
    profileName: "Kitchen screen",
    roles: ["receipt"],
    departmentId: null,
    departmentName: null,
  },
  {
    printerId: "p2",
    pagePrinterId: null,
    profileId: "dp4",
    profileName: "Terrace",
    roles: ["receipt"],
    departmentId: "d2",
    departmentName: "Terrace",
  },
];

const usedByStations: PrinterStationName[] = [
  { printerId: "p1", stationId: "s1", stationName: "Bar" },
  { printerId: "p2", stationId: "s2", stationName: "Grill" },
];

async function openUsedBy(
  canOpen: (screen: string) => boolean,
  profiles: PrinterProfileOffer[] = usedByProfiles,
  stations: PrinterStationName[] = usedByStations,
  canChangeProfiles = canOpen("device-profiles"),
): Promise<PrintersScreen> {
  history.replaceState(null, "", "/printers");
  const api = stubApi({
    listPrinterProfiles: vi.fn().mockResolvedValue(profiles),
    listPrinterStationNames: vi.fn().mockResolvedValue(stations),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api,
    canOpen,
    canChangeProfiles,
    canManage: true,
  });
  await flush(el);
  await selectTab(el, "printers");
  printerRowLink(el, "p1").click();
  await flush(el);
  return el;
}

it("says which profiles use the printer and for what, which departments they belong to, and which stations print to it", async () => {
  const el = await openUsedBy(() => false);
  const section = q(el, "[data-test=printer-section-used-by]")!;
  expect(section.querySelector("h3")!.textContent!.trim()).toBe(t("printers.list_prints"));
  expect([...section.querySelectorAll("dt")].map((label) => label.textContent!.trim())).toEqual([
    t("printers.list_kitchen_tickets"),
    t("printers.use_receipt"),
    t("printers.use_payment_slip"),
    t("printers.use_invoice"),
    t("printers.use_cash_drawer"),
  ]);
  expect(text(el, "[data-test=printer-prints-receipt]")).toBe(
    "Waitstaff, Counter, Kitchen screen, Dining room",
  );
  expect(text(el, "[data-test=printer-prints-payment_slip]")).toBe("Counter, Dining room");
  expect(text(el, "[data-test=printer-prints-invoice]")).toBe("Counter, Dining room");
  expect(text(el, "[data-test=printer-prints-cash_drawer]")).toBe("Waitstaff, Dining room");
  expect(text(el, "[data-test=printer-used-by-stations]")).toBe("Bar");
  expect(q(el, "[data-test=printer-used-by-nothing]")).toBeNull();
  expect(section.querySelector("a")).toBeNull();
});

const printsLinks = (el: PrintersScreen) =>
  Object.fromEntries(
    [...q(el, "[data-test=printer-section-used-by]")!.querySelectorAll("a")].map((link) => [
      link.textContent!.trim(),
      link.getAttribute("href"),
    ]),
  );

it("links each name to its screen only where the person may open it", async () => {
  const el = await openUsedBy((screen) => screen === "venue-operations");
  expect(printsLinks(el)).toEqual({ "Dining room": "/venue-operations/department/d1" });
  expect(text(el, "[data-test=printer-prints-receipt]")).toBe(
    "Waitstaff, Counter, Kitchen screen, Dining room",
  );
  expect(text(el, "[data-test=printer-used-by-stations]")).toBe("Bar");
  cleanupWidgets();

  const all = await openUsedBy(() => true);
  expect(printsLinks(all)).toEqual({
    Waitstaff: "/device-profiles/profile/%7E",
    Counter: "/device-profiles/profile/dp2",
    "Kitchen screen": "/device-profiles/profile/dp3",
    "Dining room": "/venue-operations/department/d1",
    Bar: "/prep-stations/view/stations/station/s1",
  });
});

it("leaves profile names unlinked for a person who can open Device profiles but not load its profiles", async () => {
  const el = await openUsedBy(() => true, usedByProfiles, usedByStations, false);
  expect(printsLinks(el)).toEqual({
    "Dining room": "/venue-operations/department/d1",
    Bar: "/prep-stations/view/stations/station/s1",
  });
  expect(text(el, "[data-test=printer-prints-receipt]")).toBe(
    "Waitstaff, Counter, Kitchen screen, Dining room",
  );
});

it.each([
  [1280, 800],
  [390, 844],
])(
  "gives each Prints link a full-height touch target no other link covers at %ix%i",
  async (w, h) => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(w, h);
    try {
      const el = await openUsedBy(() => true);
      const links = [...q(el, "[data-test=printer-section-used-by]")!.querySelectorAll("a")];
      expect(links).toHaveLength(11);
      for (const link of links) {
        link.scrollIntoView({ block: "center" });
        const box = link.getBoundingClientRect();
        const x = (box.left + box.right) / 2;
        const middle = (box.top + box.bottom) / 2;
        for (const y of [middle - 21, middle + 21]) {
          const hit = el.shadowRoot!.elementFromPoint(x, y);
          expect(
            hit !== null && link.contains(hit),
            `${link.textContent!} at ${y} hit ${hit?.textContent}`,
          ).toBe(true);
        }
      }
    } finally {
      await page.viewport(width, height);
    }
  },
);

it("says nothing uses a printer that no profile or station names", async () => {
  const el = await openUsedBy(
    () => true,
    usedByProfiles.filter(({ printerId }) => printerId !== "p1"),
    usedByStations.filter(({ printerId }) => printerId !== "p1"),
  );
  const section = q(el, "[data-test=printer-section-used-by]")!;
  expect(section.querySelector("h3")!.textContent!.trim()).toBe(t("printers.list_prints"));
  expect(section.querySelector("dl dt")).toBeNull();
  expect(text(el, "[data-test=printer-used-by-nothing]")).toBe(t("printers.used_by_nothing"));
  expect(text(el, "[data-test=printer-used-by-nothing] .empty-read-message")).toBe(
    t("printers.used_by_nothing"),
  );
  expectFramed(q(el, "[data-test=printer-used-by-nothing] .empty-read-message")!);
});

async function openUsedByWith(api: DashboardApi): Promise<PrintersScreen> {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api,
    canManage: true,
  });
  await flush(el);
  expect(q(el, "[data-test=printer-section-used-by]")).not.toBeNull();
  return el;
}

it("does not say nothing uses a printer while the stations are still being read", async () => {
  let answer!: (stations: PrinterStationName[]) => void;
  const el = await openUsedByWith(
    stubApi({
      listPrinterProfiles: vi.fn().mockResolvedValue([]),
      listPrinterStationNames: () => new Promise((resolve) => (answer = resolve)),
    }),
  );
  expect(q(el, "[data-test=printer-used-by-nothing]")).toBeNull();
  answer([{ printerId: "p1", stationId: "s1", stationName: "Bar" }]);
  await flush(el);
  expect(text(el, "[data-test=printer-used-by-stations]")).toBe("Bar");
  expect(q(el, "[data-test=printer-used-by-nothing]")).toBeNull();
});

it("says nothing uses a printer only once the profiles have answered too", async () => {
  let answer!: (profiles: PrinterProfileOffer[]) => void;
  const el = await openUsedByWith(
    stubApi({
      listPrinterProfiles: () => new Promise((resolve) => (answer = resolve)),
      listPrinterStationNames: vi.fn().mockResolvedValue([]),
    }),
  );
  expect(q(el, "[data-test=printer-used-by-nothing]")).toBeNull();
  answer([]);
  await flush(el);
  expect(text(el, "[data-test=printer-used-by-nothing]")).toBe(t("printers.used_by_nothing"));
});

it.each(["listPrinterProfiles", "listPrinterStationNames"] as const)(
  "does not say nothing uses a printer when %s fails",
  async (failing) => {
    const el = await openUsedByWith(
      stubApi({
        listPrinterProfiles: vi.fn().mockResolvedValue([]),
        listPrinterStationNames: vi.fn().mockResolvedValue([]),
        [failing]: vi.fn().mockRejectedValue({ code: "server.internal" }),
      }),
    );
    expect(q(el, "[data-test=printer-refresh-error]")).not.toBeNull();
    expect(q(el, "[data-test=printer-used-by-nothing]")).toBeNull();
  },
);

describe.each([
  { read: "listPrinterProfiles", resource: "device_profiles" },
  { read: "listPrinterStationNames", resource: "kitchen_stations" },
] as const)("a later failure of $read while a printer's window is open", ({ read, resource }) => {
  async function openThenFail(id: string, overrides: Partial<DashboardApi> = {}) {
    history.replaceState(null, "", `/printers/view/printers/printer/${id}`);
    const api = Object.assign(
      stubApi({
        listPagePrinters: vi.fn().mockResolvedValue([pageRow()]),
        listPrinterProfiles: vi.fn().mockResolvedValue([]),
        listPrinterStationNames: vi.fn().mockResolvedValue([]),
        ...overrides,
      }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api,
      canManage: true,
    });
    await flush(el);
    const prints = () => text(el, "[data-test=printer-section-used-by]")!;
    const before = prints();
    const panel = () =>
      q(
        el,
        "[data-test=printer-details-body] [data-test=printer-refresh-error] [data-first-read-failed]",
      );
    vi.mocked(api[read]).mockRejectedValue({ code: "connection.failed" });
    api.liveData.invalidate([{ type: resource }]);
    await vi.waitFor(() => expect(panelWords(panel())).toBe(unreachable()));
    await flush(el);
    return { el, api, prints, before, panel };
  }

  const barPrints = (): Partial<DashboardApi> => ({
    listPrinterStationNames: vi
      .fn()
      .mockResolvedValue([{ printerId: "p1", stationId: "s1", stationName: "Bar" }]),
  });

  it.each([
    ["a receipt printer", "p1"],
    ["an A4 printer", "pp1"],
  ])("stops saying nothing uses %s until the read answers", async (_kind, id) => {
    const { el, api, prints, before, panel } = await openThenFail(id);
    expect(before).toContain(t("printers.used_by_nothing"));
    expect(prints()).not.toContain(t("printers.used_by_nothing"));
    expect(prints()).toContain(t("printers.list_prints"));

    let answer!: (rows: never[]) => void;
    vi.mocked(api[read]).mockReturnValueOnce(
      new Promise<never[]>((resolve) => {
        answer = resolve;
      }),
    );
    const reads = vi.mocked(api[read]).mock.calls.length;
    retryIn(panel())!.click();
    await vi.waitFor(() => expect(api[read]).toHaveBeenCalledTimes(reads + 1));
    await flush(el);
    expect(retryIn(panel())!.loading).toBe(true);
    expect(prints()).not.toContain(t("printers.used_by_nothing"));

    answer([]);
    await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
    expect(prints()).toContain(t("printers.used_by_nothing"));
  });

  it("keeps what the printer prints already listed", async () => {
    const { prints, before } = await openThenFail("p1", barPrints());
    expect(before).toContain("Bar");
    expect(before).toContain(t("printers.prints_no_tills"));
    if (read === "listPrinterStationNames") expect(prints()).toBe(before);
    else
      expect(prints().split(/\s{2,}/)).toEqual([
        t("printers.list_prints"),
        t("printers.list_kitchen_tickets"),
        "Bar",
      ]);
  });

  if (read === "listPrinterProfiles")
    it("stops saying no till prints receipts on it until the read answers", async () => {
      const { el, api, prints, before, panel } = await openThenFail("p1", barPrints());
      expect(before).toContain(t("printers.prints_no_tills"));
      expect(prints()).not.toContain(t("printers.prints_no_tills"));

      vi.mocked(api[read]).mockResolvedValue([]);
      retryIn(panel())!.click();
      await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
      expect(prints()).toBe(before);
    });
});

it("reopens printer status from its URL and reflects a saved drawer choice", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1?keep=yes");
  let stored = { ...printers[0]! };
  const api = stubApi({
    listPrinters: vi.fn().mockImplementation(async () => [stored]),
    updatePrinter: vi.fn().mockImplementation(async (_id, patch) => {
      stored = { ...stored, ...patch };
    }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  expect(text(el, "[data-test=printer-drawer]")).toBe("Ninguno");
  q(el, "[data-test=calibrate-printer-details]")!.click();
  await flush(el);
  q(el, "[data-test=calibration-next]")!.click();
  await flush(el);
  q(el, "[data-test=calibration-next]")!.click();
  await flush(el);
  toggleSwitch(el, '[name="printer-cash-drawer"]', true);
  await flush(el);
  q(el, "[data-test=save-printer-p1]")!.click();
  await flush(el);
  expect(q(el, "[data-test=edit-printer-modal]")).toBeNull();
  expect(text(el, "[data-test=printer-drawer]")).toBe(t("printers.yes"));
  pressCloseDetails(el);
  await flush(el);
  expect(location.pathname).toBe("/printers/view/printers");
  expect(location.search).toBe("?keep=yes");
  expect(q(el, "[data-test=printers-table]")!.checkVisibility()).toBe(true);
  printerRowLink(el, "p1").click();
  await flush(el);
  expect(location.pathname).toBe("/printers/view/printers/printer/p1");
  history.replaceState(null, "", "/printers/view/printers");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  expect(q(el, "[data-test=printer-status]")).toBeNull();
});

it("keeps printer status live without replacing a name draft in the details form", async () => {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  openDetailsEdit(el);
  await flush(el);
  typeField(el, '[name="printer-detail-name"]', "Unsaved name");
  await flush(el);
  const saveDisabledBefore = detailsEditButton<import("@waitron/ui").WtButton>(
    el,
    "save",
  )!.disabled;
  vi.mocked(api.listPrinters).mockResolvedValue([
    {
      ...printers[0]!,
      name: "Updated printer",
      lastPrintAgentId: "a1",
      lastPrintAt: "2026-09-26T16:00:00.000Z",
    },
  ]);
  liveData.invalidate([{ type: "print_jobs", id: "j1" }]);
  await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
  await flush(el);
  expect((q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput).value).toBe(
    "Unsaved name",
  );
  expect(detailsEditButton<import("@waitron/ui").WtButton>(el, "save")!.disabled).toBe(
    saveDisabledBefore,
  );
  cancelDetailsEdit(el);
  await flush(el);
  expect(text(el, "[data-test=printer-section-status]")).toContain("Kitchen agent");
  expect(timeSentence(q(el, "[data-test=printer-section-status]")).at).toBe(
    "2026-09-26T16:00:00.000Z",
  );
});

it("clears unknown printer settings from the address and keeps unrelated query values", async () => {
  history.replaceState(
    null,
    "",
    "/printers/view/printers/printer/missing/editor/calibrate/step/2?keep=1",
  );
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api: stubApi() });
  await flush(el);
  await expect
    .element(page.getByText(t("printers.link_unavailable"), { exact: true }))
    .toBeVisible();
  expect(detailsOpen(el)).toBe(false);
  expect(location.pathname + location.search).toBe("/printers/view/printers?keep=1");
  expect(q(el, "[data-test=printer-row-p1]")).not.toBeNull();
});

it("shows the newest observing agent even when discovery entries arrive out of order", async () => {
  showOptionalPrinterColumns("agent");
  pinPrinterDay();
  const device = discovered[1]!;
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([
        {
          ...device,
          agentId: "a2",
          agentName: "Bar agent",
          lastSeenAt: "2026-09-26T13:00:00.000Z",
        },
        device,
      ]),
    }),
  });
  await flush(el);
  expect(text(el, "[data-test=printer-agent-p3]")).toBe("Bar agent");
  expect(timeSentence(q(el, "[data-test=printer-last-seen-p3]")).at).toBe(
    "2026-09-26T13:00:00.000Z",
  );
});

it("keeps the move column named for assistive technology while hiding its label", async () => {
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
    canManage: true,
  });
  await flush(el);
  await selectTab(el, "queue");
  const heading = page.getByRole("columnheader", { name: t("printers.move_one"), exact: true });
  const label = heading.element().querySelector('[part="column-heading-move"]')!;
  expect(label.getBoundingClientRect().width).toBeLessThanOrEqual(1);
});

it("keeps View printout and Reprint distinct in the pinned menu", async () => {
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api: stubApi() });
  await flush(el);
  await selectTab(el, "queue");
  const menu = q(el, "[data-test=print-job-actions-j2]")!;
  expect(menu).not.toBeNull();
  expect(menu.closest("td")?.dataset.pinned).toBe("end");
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  const view = q(el, "[data-test=view-job-j2]")!;
  const reprint = q(el, "[data-test=resend-job-j2]")!;
  expect(reprint.textContent?.trim()).toBe("Reimprimir");
  expect(reprint.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    view.getBoundingClientRect().bottom,
  );
});

it.each([
  ["en-GB", "Kitchen", ["kitchen_ticket"], "1 kitchen ticket is stuck on Kitchen.", "Print it on…"],
  [
    "en-GB",
    "Kitchen",
    ["kitchen_ticket", "kitchen_ticket", "kitchen_ticket"],
    "3 kitchen tickets are stuck on Kitchen.",
    "Print all 3 on…",
  ],
  [
    "es-ES",
    "Cocina",
    ["kitchen_ticket"],
    "Hay 1 comanda de cocina atascada en Cocina.",
    "Imprimir en…",
  ],
  [
    "es-ES",
    "Cocina",
    ["kitchen_ticket", "kitchen_ticket"],
    "Hay 2 comandas de cocina atascadas en Cocina.",
    "Imprimir 2 en…",
  ],
  [
    "es-ES",
    "Cocina",
    ["kitchen_ticket", "receipt"],
    "Hay 2 impresiones atascadas en Cocina.",
    "Imprimir 2 en…",
  ],
  [
    "en-GB",
    "Office",
    ["corrective_invoice"],
    "1 invoice correction is stuck on Office.",
    "Print it on…",
  ],
  [
    "en-GB",
    "Bar",
    ["corrective_receipt", "corrective_receipt"],
    "2 receipt corrections are stuck on Bar.",
    "Print all 2 on…",
  ],
  [
    "en-GB",
    "Office",
    ["cancellation_invoice"],
    "1 cancellation invoice is stuck on Office.",
    "Print it on…",
  ],
  [
    "en-GB",
    "Bar",
    ["cancellation_receipt", "cancellation_receipt"],
    "2 cancellation receipts are stuck on Bar.",
    "Print all 2 on…",
  ],
  [
    "en-GB",
    "Office",
    ["replacement_invoice"],
    "1 replacement invoice correction is stuck on Office.",
    "Print it on…",
  ],
  [
    "en-GB",
    "Office",
    ["replacement_invoice", "replacement_invoice"],
    "2 replacement invoice corrections are stuck on Office.",
    "Print all 2 on…",
  ],
  [
    "es-ES",
    "Bar",
    ["corrective_receipt", "corrective_receipt"],
    "Hay 2 correcciones de ticket atascadas en Bar.",
    "Imprimir 2 en…",
  ],
  [
    "es-ES",
    "Office",
    ["cancellation_invoice"],
    "Hay 1 factura de anulación atascada en Office.",
    "Imprimir en…",
  ],
  [
    "es-ES",
    "Bar",
    ["cancellation_receipt"],
    "Hay 1 ticket de anulación atascado en Bar.",
    "Imprimir en…",
  ],
  [
    "es-ES",
    "Office",
    ["replacement_invoice"],
    "Hay 1 corrección de factura por sustitución atascada en Office.",
    "Imprimir en…",
  ],
  [
    "es-ES",
    "Office",
    ["replacement_invoice", "replacement_invoice"],
    "Hay 2 correcciones de factura por sustitución atascadas en Office.",
    "Imprimir 2 en…",
  ],
  [
    "ca-ES",
    "Bar",
    ["corrective_receipt", "corrective_receipt"],
    "Hi ha 2 correccions de tiquet encallades a Bar.",
    "Imprimeix 2 a…",
  ],
  [
    "ca-ES",
    "Bar",
    ["cancellation_receipt"],
    "Hi ha 1 tiquet d’anul·lació encallat a Bar.",
    "Imprimeix a…",
  ],
  [
    "ca-ES",
    "Office",
    ["replacement_invoice"],
    "Hi ha 1 correcció de factura per substitució encallada a Office.",
    "Imprimeix a…",
  ],
  [
    "ca-ES",
    "Office",
    ["replacement_invoice", "replacement_invoice"],
    "Hi ha 2 correccions de factura per substitució encallades a Office.",
    "Imprimeix 2 a…",
  ],
  [
    "en-GB",
    "Bar",
    ["replacement_receipt"],
    "1 replacement receipt correction is stuck on Bar.",
    "Print it on…",
  ],
  [
    "en-GB",
    "Bar",
    ["replacement_receipt", "replacement_receipt"],
    "2 replacement receipt corrections are stuck on Bar.",
    "Print all 2 on…",
  ],
  [
    "es-ES",
    "Bar",
    ["replacement_receipt"],
    "Hay 1 corrección de ticket por sustitución atascada en Bar.",
    "Imprimir en…",
  ],
  [
    "es-ES",
    "Bar",
    ["replacement_receipt", "replacement_receipt"],
    "Hay 2 correcciones de ticket por sustitución atascadas en Bar.",
    "Imprimir 2 en…",
  ],
  [
    "ca-ES",
    "Bar",
    ["replacement_receipt"],
    "Hi ha 1 correcció de tiquet per substitució encallada a Bar.",
    "Imprimeix a…",
  ],
  [
    "ca-ES",
    "Bar",
    ["replacement_receipt", "replacement_receipt"],
    "Hi ha 2 correccions de tiquet per substitució encallades a Bar.",
    "Imprimeix 2 a…",
  ],
  ["en-GB", "Bar", ["receipt_credit"], "1 credit of a receipt is stuck on Bar.", "Print it on…"],
  [
    "en-GB",
    "Bar",
    ["receipt_credit", "receipt_credit"],
    "2 credits of receipts are stuck on Bar.",
    "Print all 2 on…",
  ],
  ["es-ES", "Bar", ["receipt_credit"], "Hay 1 abono de un ticket atascado en Bar.", "Imprimir en…"],
  [
    "es-ES",
    "Bar",
    ["receipt_credit", "receipt_credit"],
    "Hay 2 abonos de tickets atascados en Bar.",
    "Imprimir 2 en…",
  ],
  [
    "ca-ES",
    "Bar",
    ["receipt_credit"],
    "Hi ha 1 abonament d’un tiquet encallat a Bar.",
    "Imprimeix a…",
  ],
  [
    "ca-ES",
    "Bar",
    ["receipt_credit", "receipt_credit"],
    "Hi ha 2 abonaments de tiquets encallats a Bar.",
    "Imprimeix 2 a…",
  ],
  [
    "ca-ES-valencia",
    "Bar",
    ["corrective_receipt"],
    "Hi ha 1 correcció de tiquet encallada a Bar.",
    "Imprimix en…",
  ],
  [
    "ca-ES-valencia",
    "Bar",
    ["corrective_receipt", "corrective_receipt"],
    "Hi ha 2 correccions de tiquet encallades a Bar.",
    "Imprimix 2 en…",
  ],
] as const)(
  "names the offered printouts in the queue banner (%s, %j)",
  async (locale, printer, kinds, title, action) => {
    const before = currentLocale();
    setLocale(locale);
    onTestFinished(() => setLocale(before));
    const offered = kinds.map((kind, index): PrintJobRow => ({
      ...jobs[0]!,
      id: `stuck-${index}`,
      printerName: printer,
      status: "queued",
      lastError: null,
      printout: { kind },
      stuck: true,
      canResend: true,
      reprintRule: "wide_enough",
      reprintPrinterIds: ["p2"],
    }));
    const offer = {
      sourcePrinterId: "p1",
      printerName: printer,
      jobIds: offered.map(({ id }) => id),
      targetPrinterIds: ["p2"],
      ownOnlyCount: 0,
    };
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listRecentJobs: vi.fn().mockResolvedValue(Object.assign(offered, { moveOffers: [offer] })),
      }),
      canManage: true,
    });
    await flush(el);
    await selectTab(el, "queue");
    expect(text(el, "[data-test=move-stuck-summary] strong")).toBe(title);
    expect(text(el, "[data-test=move-stuck-summary]")).toBe(title);
    expect(q(el, "[data-test=move-stuck-p1]")?.getAttribute("action-label")).toBe(action);
  },
);

it.each([
  ["print_job.connection_refused", "Kitchen refused the connection."],
  ["print_job.stopped_answering", "Kitchen stopped answering."],
] as const)(
  "names the printer on both waiting and failed tickets (%s)",
  async (failure, reason) => {
    const before = currentLocale();
    setLocale("en-GB");
    onTestFinished(() => setLocale(before));
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listRecentJobs: vi.fn().mockResolvedValue([
          {
            ...jobs[0],
            id: "waiting",
            status: "queued",
            lastError: null,
            stuck: true,
            waitReason: failure,
          },
          { ...jobs[0], attempts: 3, lastError: failure },
        ]),
      }),
    });
    await flush(el);
    await selectTab(el, "queue");
    const waiting = q(el, "[data-test=job-wait-waiting]")!;
    const failed = q(el, "[data-test=job-send-attempts-j1]")!;
    expect.soft(waiting.textContent?.trim()).toBe(reason);
    expect.soft(failed.textContent?.trim().replace(/\s+/gu, " ")).toBe(`${reason} Tried 3 times.`);
    expect.soft(getComputedStyle(waiting).fontSize).toBe(getComputedStyle(failed).fontSize);
    expect.soft(getComputedStyle(waiting).color).toBe(getComputedStyle(failed).color);
    expect(Number(getComputedStyle(q(el, "[data-test=job-status-waiting]")!).fontWeight)).toBe(600);
  },
);

it.each(
  (
    [
      ["print_job.could_not_connect", "Waitron couldn't connect to Kitchen."],
      ["print_job.connection_refused", "Kitchen refused the connection."],
      ["print_job.stopped_answering", "Kitchen stopped answering."],
    ] as const
  ).flatMap(([failure, reason]) => [390, 1280].map((width) => [failure, width, reason] as const)),
)(
  "says once why a failed receipt waits for another try (%s at %ipx)",
  async (failure, width, reason) => {
    const before = currentLocale();
    setLocale("en-GB");
    onTestFinished(() => setLocale(before));
    await showWideTables();
    await page.viewport(width, 900);
    const between = {
      ...jobs[0]!,
      printout: { kind: "receipt" },
      attempts: 1,
      lastError: failure,
      stuck: true,
    };
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listRecentJobs: vi.fn().mockResolvedValue([
          { ...between, id: "same", waitReason: failure },
          { ...between, id: "different", waitReason: "printer.not_visible" },
        ]),
      }),
    });
    await flush(el);
    await selectTab(el, "queue");
    const table = q(el, "[data-test=jobs-table]")!;
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
    const row = q(el, "[data-test=job-send-attempts-same]")!.closest("tr, li")!;
    expect.soft(row.textContent!.split(reason)).toHaveLength(2);
    expect(text(el, "[data-test=job-wait-different]")).toBe(
      "No print agent currently sees this printer.",
    );
  },
);

it.each(["single", "group"])(
  "moves the whole offered set and clears its result when the %s picker reopens",
  async (nextPicker) => {
    const waiting = {
      ...jobs[0]!,
      status: "queued" as const,
      stuck: true,
      canResend: true,
      reprintPrinterIds: ["p2", "p3"],
    };
    const exhausted = {
      ...waiting,
      id: "j3",
      status: "failed" as const,
      stuck: false,
      reprintPrinterIds: ["p3"],
    };
    const offer = {
      sourcePrinterId: waiting.printerId,
      printerName: waiting.printerName,
      jobIds: [waiting.id, exhausted.id],
      targetPrinterIds: ["p3"],
      ownOnlyCount: 1,
    };
    const listRecentJobs = vi
      .fn()
      .mockResolvedValueOnce(Object.assign([waiting, exhausted, jobs[1]], { moveOffers: [offer] }))
      .mockRejectedValue({ code: "connection.failed" });
    const moveStuckPrintJobs = vi.fn().mockResolvedValue({ moved: 1, skipped: 1 });
    const api = stubApi({
      listRecentJobs,
      moveStuckPrintJobs,
      listPrinters: vi
        .fn()
        .mockResolvedValue(printers.map((p) => (p.id === "p3" ? { ...p, active: true } : p))),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api,
      canManage: true,
    });
    await flush(el);
    await selectTab(el, "queue");
    const action = `[data-test=move-stuck-${waiting.printerId}]`;
    expect(q(el, action)).not.toBeNull();
    expect(text(el, "[data-test=move-stuck-summary]")).toContain("1");
    const table = q(el, "[data-test=jobs-table]")!.shadowRoot!;
    const search = tableSearchInput(table);
    search.value = "no matching printout";
    search.dispatchEvent(new Event("input"));
    await flush(el);
    expect(table.querySelectorAll("tr[data-row-key]")).toHaveLength(0);
    q(el, action)!.shadowRoot!.querySelector("wt-button")!.click();
    await flush(el);
    const dialog = q(el, "dashboard-print-job-reprint-dialog")!.shadowRoot!.querySelector(
      "wt-dialog",
    )!;
    expect.soft(dialog.getAttribute("heading")).toBe("Imprimir en otra impresora");
    expect.soft(text(el, "[data-test=reprint-send]")).toBe("Imprimir");
    const choice = q(el, "wt-combobox[name=printerId]") as WtCombobox;
    expect(choice.options.map(({ value }) => value)).toEqual(["p3"]);
    expect(choice.value).toBe("");
    await pickOption(choice, "p3");
    q(el, "[data-test=reprint-send]")!.click();
    await vi.waitFor(() => expect(text(el, "[data-test=move-stuck-result]")).toMatch(/1.*1/u));
    expect(moveStuckPrintJobs).toHaveBeenCalledExactlyOnceWith(waiting.printerId, "p3", [
      waiting.id,
      exhausted.id,
    ]);
    expect(q(el, "dashboard-print-job-reprint-dialog")).toBeNull();
    expect(listRecentJobs).toHaveBeenCalledTimes(2);
    search.value = "";
    search.dispatchEvent(new Event("input"));
    await flush(el);
    const individual = q(el, "[data-test=move-printout-j3]")!;
    expect(q(el, "[data-test=move-printout-j2]")).toBeNull();
    if (nextPicker === "single") individual.click();
    else q(el, action)!.shadowRoot!.querySelector("wt-button")!.click();
    await flush(el);
    const nextChoice = q(el, "wt-combobox[name=printerId]") as WtCombobox;
    expect(nextChoice.options.map(({ value }) => value)).toEqual(["p3"]);
    expect(nextChoice.value).toBe("");
    expect(text(el, "[data-test=reprint-send]")).toBe("Imprimir");
    expect(q(el, "[data-test=move-stuck-result]")).toBeNull();
  },
);

it("offers resend for eligible jobs and enqueues the selected document only once while pending", async () => {
  let resolve!: (value: { jobId: string }) => void;
  const api = stubApi({
    resendPrintJob: vi.fn().mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    ),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  expect(q(el, "[data-test=resend-job-j1]")).toBeNull();
  q(el, "[data-test=resend-job-j2]")!.click();
  await flush(el);
  expect((q(el, "wt-combobox[name=printerId]") as import("@waitron/ui").WtCombobox).value).toBe(
    "p1",
  );
  const send = q(el, "[data-test=reprint-send]")!;
  expect(send.textContent?.trim()).toBe("Reimprimir");
  send.click();
  send.click();
  await flush(el);
  expect(api.resendPrintJob).toHaveBeenCalledExactlyOnceWith("j2", "p1");
  resolve({ jobId: "resent" });
  await flush(el);
  expect(api.listRecentJobs).toHaveBeenCalledTimes(2);
  expect(q(el, "dashboard-print-job-reprint-dialog")).toBeNull();
  expect(text(el, "[data-test=reprint-sent]")).toBe(
    fill("printers.reprint_sent", { printer: printers[0]!.name }),
  );
});

it("a reprint still being sent cannot be sent again by closing and reopening its dialog", async () => {
  let resolve!: (value: { jobId: string }) => void;
  const api = stubApi({
    resendPrintJob: vi.fn().mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    ),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=resend-job-j2]")!.click();
  await flush(el);
  q(el, "[data-test=reprint-send]")!.click();
  await flush(el);
  q(el, "[data-test=reprint-cancel]")!.click();
  await vi.waitFor(() => expect(q(el, "dashboard-print-job-reprint-dialog")).toBeNull());
  const row = q(el, "[data-test=resend-job-j2]") as import("@waitron/ui").WtButton;
  expect(row.loading).toBe(true);
  row.click();
  await flush(el);
  q(el, "[data-test=reprint-send]")?.click();
  await flush(el);
  expect(api.resendPrintJob).toHaveBeenCalledOnce();
  resolve({ jobId: "resent" });
  await flush(el);
  expect(row.loading).toBe(false);
  expect(text(el, "[data-test=reprint-sent]")).toBe(
    fill("printers.reprint_sent", { printer: printers[0]!.name }),
  );
});

it("shows a reprint's refusal on the screen when it arrives after the dialog closed", async () => {
  let refuse!: (reason: unknown) => void;
  const api = stubApi({
    resendPrintJob: vi.fn().mockReturnValue(
      new Promise((_, fail) => {
        refuse = fail;
      }),
    ),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await selectTab(el, "queue");
  q(el, "[data-test=resend-job-j2]")!.click();
  await flush(el);
  q(el, "[data-test=reprint-send]")!.click();
  await flush(el);
  q(el, "[data-test=reprint-cancel]")!.click();
  await vi.waitFor(() => expect(q(el, "dashboard-print-job-reprint-dialog")).toBeNull());
  refuse({ code: "print_job.not_resendable" });
  await flush(el);
  expect(jobsRefusal(el)?.message).toBe(codeMessage("print_job.not_resendable"));
  await userEvent.fill(tableSearchInput(q(el, "[data-test=jobs-table]")!.shadowRoot!), "Kitchen");
  expect(jobsRefusal(el)).toBeNull();
});

it("a closed dialog's late reprint answer leaves another job's open Reprint dialog open", async () => {
  let resolve!: (value: { jobId: string }) => void;
  const api = stubApi({
    listRecentJobs: vi.fn().mockResolvedValue([...jobs, { ...jobs[1]!, id: "j3" }]),
    resendPrintJob: vi.fn().mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    ),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=resend-job-j2]")!.click();
  await flush(el);
  q(el, "[data-test=reprint-send]")!.click();
  await flush(el);
  q(el, "[data-test=reprint-cancel]")!.click();
  await vi.waitFor(() => expect(q(el, "dashboard-print-job-reprint-dialog")).toBeNull());
  q(el, "[data-test=resend-job-j3]")!.click();
  await flush(el);
  resolve({ jobId: "resent" });
  await flush(el);
  expect(
    (q(el, "dashboard-print-job-reprint-dialog") as PrintJobReprintDialog | null)?.job?.id,
  ).toBe("j3");
});

describe("the open Reprint dialog follows the job's live row", () => {
  const active = printers.map((printer) => ({ ...printer, active: true }));
  const row: PrintJobRow = {
    ...jobs[1]!,
    reprintRule: "wide_enough",
    reprintPrinterIds: ["p2", "p3"],
  };
  const choice = (el: PrintersScreen) =>
    q(el, "wt-combobox[name=printerId]") as import("@waitron/ui").WtCombobox;
  const offered = (el: PrintersScreen) => choice(el).options.map((option) => option.value);
  async function openOn(rows: PrintJobRow[]) {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        listPrinters: vi.fn().mockResolvedValue(active),
        listRecentJobs: vi.fn().mockResolvedValue(rows),
      }),
      { liveData },
    );
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=resend-job-j2]")!.click();
    await flush(el);
    return { el, api, liveData };
  }
  async function deliver(
    el: PrintersScreen,
    api: DashboardApi,
    liveData: LiveData,
    rows: PrintJobRow[],
  ) {
    vi.mocked(api.listRecentJobs).mockResolvedValue(rows);
    liveData.invalidate([{ type: "print_jobs", id: "j2" }]);
    await vi.waitFor(() => expect(api.listRecentJobs).toHaveBeenCalledTimes(2));
    await flush(el);
  }

  it("drops a printer the server no longer offers, keeping a choice still offered", async () => {
    const { el, api, liveData } = await openOn([row]);
    expect(offered(el)).toEqual(["p1", "p3", "p2"]);
    choice(el).dispatchEvent(new CustomEvent("wt-change", { detail: { value: "p3" } }));
    await flush(el);
    await deliver(el, api, liveData, [{ ...row, reprintPrinterIds: ["p3"] }]);
    expect(offered(el)).toEqual(["p1", "p3"]);
    expect(choice(el).value).toBe("p3");
  });

  it("falls back to the job's own printer when the chosen one is no longer offered", async () => {
    const { el, api, liveData } = await openOn([row]);
    choice(el).dispatchEvent(new CustomEvent("wt-change", { detail: { value: "p2" } }));
    await flush(el);
    await deliver(el, api, liveData, [{ ...row, reprintPrinterIds: ["p3"] }]);
    expect(offered(el)).toEqual(["p1", "p3"]);
    expect(choice(el).value).toBe("p1");
  });

  it("keeps a send in flight when the row refreshes", async () => {
    let resolve!: (value: { jobId: string }) => void;
    const { el, api, liveData } = await openOn([row]);
    vi.mocked(api.resendPrintJob).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    q(el, "[data-test=reprint-send]")!.click();
    await flush(el);
    await deliver(el, api, liveData, [{ ...row, attempts: 2 }]);
    const send = q(el, "[data-test=reprint-send]") as import("@waitron/ui").WtButton;
    expect(send.loading).toBe(true);
    send.click();
    await flush(el);
    expect(api.resendPrintJob).toHaveBeenCalledOnce();
    resolve({ jobId: "resent" });
    await flush(el);
    expect(q(el, "dashboard-print-job-reprint-dialog")).toBeNull();
  });

  it("keeps the last row it had when the job leaves the list", async () => {
    const { el, api, liveData } = await openOn([row]);
    await deliver(el, api, liveData, []);
    expect(q(el, "dashboard-print-job-reprint-dialog")).not.toBeNull();
    expect(offered(el)).toEqual(["p1", "p3", "p2"]);
  });

  it("closes the Reprint dialog when its printout's printer is deleted while it is open", async () => {
    const ownOnly = { ...row, reprintRule: "own" as const, reprintPrinterIds: [] };
    const { el, api, liveData } = await openOn([ownOnly]);
    vi.mocked(api.listPrinters).mockResolvedValue(active.filter(({ id }) => id !== "p1"));
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
    await deliver(el, api, liveData, [{ ...ownOnly, canResend: false }]);
    expect(q(el, "dashboard-print-job-reprint-dialog")).toBeNull();
  });

  it("keeps the Reprint dialog open on a printout left stuck on its switched-off printer", async () => {
    const ownOnly = { ...row, reprintRule: "own" as const, reprintPrinterIds: [] };
    const { el, api, liveData } = await openOn([ownOnly]);
    vi.mocked(api.listPrinters).mockResolvedValue(
      active.map((printer) => (printer.id === "p1" ? { ...printer, active: false } : printer)),
    );
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
    await deliver(el, api, liveData, [{ ...ownOnly, canResend: false, stuck: true }]);
    const dialog = q(el, "dashboard-print-job-reprint-dialog");
    expect(
      dialog?.shadowRoot?.querySelector("[data-test=reprint-nowhere]")?.textContent?.trim(),
    ).toBe(fill("printers.reprint_original_off", { printer: row.printerName }));
  });

  it("keeps a dialog whose send is still awaiting its answer open when the row stops offering Reprint", async () => {
    let resolve!: (value: { jobId: string }) => void;
    const { el, api, liveData } = await openOn([row]);
    vi.mocked(api.resendPrintJob).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    q(el, "[data-test=reprint-send]")!.click();
    await flush(el);
    await deliver(el, api, liveData, [{ ...row, canResend: false }]);
    expect(q(el, "dashboard-print-job-reprint-dialog")).not.toBeNull();
    resolve({ jobId: "resent" });
    await flush(el);
    expect(q(el, "dashboard-print-job-reprint-dialog")).toBeNull();
    expect(text(el, "[data-test=reprint-sent]")).toBe(
      fill("printers.reprint_sent", { printer: printers[0]!.name }),
    );
  });
});

it("shows a localized resend failure and permits another attempt", async () => {
  const api = stubApi({
    resendPrintJob: vi.fn().mockRejectedValue({ code: "print_job.not_resendable" }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=resend-job-j2]")!.click();
  await flush(el);
  q(el, "[data-test=reprint-send]")!.click();
  await flush(el);
  const dialog = q(el, "dashboard-print-job-reprint-dialog")!.shadowRoot!.querySelector(
    "wt-dialog",
  )!;
  expect(await dialogMessageOf(dialog)).toBe(codeMessage("print_job.not_resendable", "es-ES"));
  expect((q(el, "[data-test=reprint-send]") as import("@waitron/ui").WtButton).disabled).toBe(
    false,
  );
  expect(api.listRecentJobs).toHaveBeenCalledTimes(1);
});

it("words a job moved to another printer and shows no attempts for it", async () => {
  await showWideTables();
  const moved: PrintJobRow = {
    ...jobs[0]!,
    id: "j40",
    attempts: 5,
    lastError: "print_job.moved",
  };
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({ listRecentJobs: vi.fn().mockResolvedValue([moved]) }),
  });
  await flush(el);
  expect(text(el, "[data-test=job-error-j40]")).toBe(codeMessage("print_job.moved", "es-ES"));
  expect(text(el, "[data-test=job-attempts-j40]")).toBe("—");
});

it("words an original receipt a later payment could not be added to and shows no attempts for it", async () => {
  await showWideTables();
  const outOfDate: PrintJobRow = {
    ...jobs[0]!,
    id: "j41",
    attempts: 5,
    lastError: "receipt.out_of_date",
  };
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({ listRecentJobs: vi.fn().mockResolvedValue([outOfDate]) }),
  });
  await flush(el);
  expect(text(el, "[data-test=job-error-j41]")).toBe(codeMessage("receipt.out_of_date", "es-ES"));
  expect(codeMessage("receipt.out_of_date", "es-ES")).not.toBe("receipt.out_of_date");
  expect(text(el, "[data-test=job-attempts-j41]")).toBe("—");
});

it("keeps pairing open, polls passively, and makes Scan usable again after listening", async () => {
  const background = {
    joinRequests: vi.fn().mockResolvedValue(pending),
    renewPairingHold: vi.fn().mockResolvedValue({ openUntil: OPEN.openUntil }),
  };
  const api = stubApi({ background: background as unknown as DashboardApi });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  vi.useFakeTimers();
  try {
    q(el, "[data-test=open-add-agent]")!.click();
    await vi.advanceTimersByTimeAsync(AGENT_SCAN_LISTEN_MS);
    await el.updateComplete;
    await settleTree(el.shadowRoot!);
    expect(background.joinRequests).toHaveBeenCalledWith("print_agent");
    expect(q(el, "[data-test=scan-agents]")!.shadowRoot!.querySelector("button")!.disabled).toBe(
      false,
    );
    await vi.advanceTimersByTimeAsync(60_000);
    expect(background.renewPairingHold).toHaveBeenCalledWith("h1");
    expect(api.renewPairingHold).not.toHaveBeenCalled();
    const scans = background.joinRequests.mock.calls.length;
    el.remove();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("h1");
    expect(background.joinRequests).toHaveBeenCalledTimes(scans);
  } finally {
    vi.useRealTimers();
  }
});

it("releases a hold whose take answers after the modal is dismissed", async () => {
  let resolve!: (value: { holdId: string; openUntil: string }) => void;
  const api = stubApi({
    takePairingHold: vi.fn().mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    ),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=open-add-agent]")!.click();
  await flush(el);
  await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
  await flush(el);
  expect(api.releasePairingHold).not.toHaveBeenCalled();
  resolve({ holdId: "late", openUntil: OPEN.openUntil });
  await flush(el);
  expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("late");
  expect(q(el, "[data-test=new-agent-modal]")).toBeNull();
});

it("shows nothing when a hold's release fails after dismissing the modal, since the hold lapses on its own", async () => {
  const api = stubApi({
    releasePairingHold: vi.fn().mockRejectedValue({ code: "server.internal" }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=open-add-agent]")!.click();
  await flush(el);
  await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
  await flush(el);
  expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("h1");
  expect(q(el, "[role=alert]")).toBeNull();
  expect((el as unknown as { errorKey: string | null }).errorKey).toBeNull();
});

// At 1280px wide, neither standard modal is capped by the viewport.
it.each([
  ["agent", 672],
  ["printer", 672],
])("sizes the Add %s modal to its size's full width on desktop", async (kind, width) => {
  await page.viewport(1280, 900);
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi(),
  });
  await flush(el);
  q(el, `[data-test=open-add-${kind}]`)!.click();
  await flush(el);
  const dialog = q(el, `[data-test=new-${kind}-modal]`)!.shadowRoot!.querySelector("dialog")!;
  expect(dialog.getBoundingClientRect().width).toBeCloseTo(width, 0);
});

it("keeps the current Print Queue after an older page fails and clears the warning on retry", async () => {
  const delivered = Array.from({ length: 100 }, (_, i) => ({
    ...jobs[1]!,
    id: `recent-${i}`,
    status: "done" as const,
  }));
  const older = { ...delivered[0]!, id: "older" };
  let showOlder!: (items: (typeof delivered)[number][]) => void;
  const olderPage = new Promise<typeof delivered>((resolve) => {
    showOlder = resolve;
  });
  const listRecentJobs = vi
    .fn()
    .mockResolvedValueOnce(delivered)
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockReturnValueOnce(olderPage)
    .mockResolvedValueOnce(delivered);
  history.replaceState(null, "", "/printers/view/queue/printer/missing");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({ listRecentJobs }),
  });
  await flush(el);
  const refusal = page.getByText(t("printers.link_unavailable"), { exact: true });
  await expect.element(refusal).toBeVisible();
  expect(location.pathname).toBe("/printers/view/queue");
  const olderJobs = q(el, "[data-test=older-print-jobs]");
  expect(olderJobs).not.toBeNull();
  olderJobs!.click();
  await vi.waitFor(() => expect(panelWords(tabPanel(el))).toBe(t("printers.refresh_failed")));
  expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);
  await expect.element(refusal).not.toBeInTheDocument();
  expect(q(el, "[data-test=resend-job-recent-0]")).not.toBeNull();
  expect(q(el, "[data-test=resend-job-older]")).toBeNull();

  const retry = q(el, "[data-test=older-print-jobs]")!;
  retry.focus();
  expect(el.shadowRoot!.activeElement).toBe(retry);
  const jobsTable = q(el, "[data-test=jobs-table]")!.shadowRoot!;
  const search = tableSearchInput(jobsTable);
  try {
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(listRecentJobs).toHaveBeenCalledTimes(3));
    await userEvent.keyboard("{Enter}");
    expect(listRecentJobs).toHaveBeenCalledTimes(3);
    search.focus();
    expect(jobsTable.activeElement?.shadowRoot?.activeElement).toBe(search);
  } finally {
    showOlder([older]);
  }
  await vi.waitFor(() => expect(q(el, "[data-test=resend-job-older]")).not.toBeNull());
  await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
  expect(q(el, "[data-test=resend-job-recent-0]")).toBeNull();
  expect(listRecentJobs).toHaveBeenLastCalledWith(1);
  expect(jobsTable.activeElement?.shadowRoot?.activeElement).toBe(search);

  q(el, "[data-test=newer-print-jobs]")!.click();
  await vi.waitFor(() => expect(q(el, "[data-test=resend-job-recent-0]")).not.toBeNull());
  expect(q(el, "[data-test=resend-job-older]")).toBeNull();
  expect(listRecentJobs).toHaveBeenLastCalledWith();
});

it("shows office printer holds and allows viewing uncertain invoice pages", async () => {
  await showWideTables();
  const before = currentLocale();
  onTestFinished(() => setLocale(before));
  setLocale("en");
  const office = {
    ...jobs[0]!,
    printerId: "office",
    printerName: "Back office",
    kind: "a4" as const,
    pageDocument: "invoice" as const,
    lastError: null,
  };
  const held = { ...office, id: "held-page", status: "printing", printerHold: "paper_out" };
  const cover = { ...held, id: "cover-open-page", printerHold: "cover_open" };
  const queued = { ...held, id: "queued-page", status: "queued" };
  const printing = { ...held, id: "printing-page", printerHold: null };
  const failed = { ...office, id: "failed-page", status: "failed", lastError: "printer_refused" };
  const switched = { ...failed, id: "switched-page", lastError: "switched" };
  const uncertain = { ...office, id: "uncertain-page", status: "unknown", printerHold: null };
  const liveData = new LiveData();
  const listRecentJobs = vi
    .fn()
    .mockResolvedValue([held, cover, queued, printing, failed, switched, uncertain]);
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({ liveData, listRecentJobs }),
  });
  await flush(el);
  expect(text(el, "[data-test=job-wait-held-page]")).toBe(
    "Back office is out of paper. The job will print when paper is available.",
  );
  expect(text(el, "[data-test=job-wait-cover-open-page]")).toBe(
    "Waiting at Back office (a cover is open). It will print when ready.",
  );
  expect(text(el, "[data-test=job-status-held-page]")).toBe("Held");
  expect(text(el, "[data-test=job-status-queued-page]")).toBe("Held");
  expect(text(el, "[data-test=job-status-printing-page]")).toBe("Printing");
  const dot = (id: string) =>
    getComputedStyle(q(el, `[data-test=job-status-${id}] dashboard-status-dot`)!).backgroundColor;
  expect(dot("held-page")).not.toBe(dot("printing-page"));
  expect(dot("held-page")).toBe(dot("uncertain-page"));
  const table = q(el, "[data-test=jobs-table]")!;
  const search = tableSearchInput(table.shadowRoot!);
  search.value = "Held";
  search.dispatchEvent(new Event("input"));
  await flush(el);
  expect(q(el, "[data-test=job-row-held-page]")).not.toBeNull();
  expect(q(el, "[data-test=job-row-printing-page]")).toBeNull();
  search.value = "";
  search.dispatchEvent(new Event("input"));
  const filter = table.shadowRoot!.querySelector<HTMLElement>('[data-filter="status"]')!;
  await chooseOptions(filter, ["held"]);
  await flush(el);
  expect(q(el, "[data-test=job-row-queued-page]")).not.toBeNull();
  expect(q(el, "[data-test=job-row-printing-page]")).toBeNull();
  await chooseOptions(filter, []);
  await flush(el);
  expect(text(el, "[data-test=job-status-uncertain-page]")).toBe("May have printed");
  expect(text(el, "[data-test=job-error-failed-page]")).toBe("the printer refused it");
  expect(text(el, "[data-test=job-error-switched-page]")).toBe("Switched to a receipt printer");
  expect(text(el, "[data-test=job-attempts-failed-page]")).toBe("—");
  expect(q(el, "[data-test=view-job-held-page]")).not.toBeNull();
  expect(q(el, "[data-test=view-job-uncertain-page]")).not.toBeNull();
  expect(q(el, "[data-test=resend-job-uncertain-page]")).toBeNull();
  expect(q(el, "[data-test=resend-job-held-page]")).toBeNull();

  listRecentJobs.mockResolvedValue([
    { ...held, status: "done", printerHold: null },
    failed,
    switched,
    uncertain,
  ]);
  liveData.invalidate([{ type: "print_jobs", id: "held-page" }]);
  await vi.waitFor(() => expect(text(el, "[data-test=job-status-held-page]")).toBe("Done"));
  expect(q(el, "[data-test=job-wait-held-page]")).toBeNull();
});

it("offers a printout for a document beside a drawer command without a preview", async () => {
  const drawer = { ...jobs[0]!, id: "drawer", kind: "drawer" as const };
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({ listRecentJobs: vi.fn().mockResolvedValue([jobs[1], drawer]) }),
  });
  await flush(el);
  expect(q(el, "[data-test=job-row-drawer]")).not.toBeNull();
  expect(q(el, "[data-test=view-job-j2]")).not.toBeNull();
  expect(q(el, "[data-test=view-job-drawer]")).toBeNull();
});

it("distinguishes job statuses with coloured dots and words the failed send", async () => {
  const allJobs = (["queued", "printing", "done", "failed"] as const).map((status) => ({
    ...jobs[0]!,
    id: status,
    status,
    lastError: status === "failed" || status === "done" ? "print_job.could_not_connect" : null,
  }));
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({ listRecentJobs: vi.fn().mockResolvedValue(allJobs) }),
  });
  await flush(el);
  const colors = allJobs.map((job) => {
    const status = q(el, `[data-test=job-status-${job.id}]`)!;
    expect(status.textContent).toBe(
      job.status === "failed"
        ? codeMessage("print_job.could_not_connect")
        : jobStatusName(job.status),
    );
    return getComputedStyle(status.querySelector("dashboard-status-dot")!).backgroundColor;
  });
  expect(q(el, "[data-test=job-error-done]")).toBeNull();
  expect(new Set(colors).size).toBe(4);
  expect(colors).not.toContain("rgba(0, 0, 0, 0)");
  expect(text(el, "[data-test=job-send-attempts-failed]")).toBe(
    `${fill("printers.job_connect_details", { printer: "Kitchen" })} ${fill("printers.job_tries", { count: "2" })}`,
  );
});

it("lines a job's status text up with the text beside it in its row", async () => {
  await showWideTables();
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({
      listRecentJobs: vi.fn().mockResolvedValue([{ ...jobs[0]!, status: "failed" }]),
    }),
  });
  await flush(el);
  const job = jobs[0]!.id;
  const textBottom = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().bottom;
  };
  const status = textBottom(q(el, `[data-test=job-status-${job}]`)!);
  const attempts = textBottom(q(el, `[data-test=job-attempts-${job}]`)!);
  expect(Math.abs(status - attempts)).toBeLessThanOrEqual(1);
});

it("restores printer tabs from the URL and browser navigation", async () => {
  history.replaceState(null, "", "/printers/view/agents?keep=yes");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api: stubApi() });
  await flush(el);
  expect(
    q(el, "wt-tabs")!.shadowRoot!.querySelector("[aria-selected=true]")?.getAttribute("data-key"),
  ).toBe("agents");
  await selectTab(el, "printers");
  expect(location.pathname).toBe("/printers/view/printers");
  expect(location.search).toBe("?keep=yes");
  history.back();
  await vi.waitFor(() => expect(location.pathname).toBe("/printers/view/agents"));
  await flush(el);
  expect(
    q(el, "wt-tabs")!.shadowRoot!.querySelector("[aria-selected=true]")?.getAttribute("data-key"),
  ).toBe("agents");
});

it("ignores an old agent scan after closing and reopening the modal", async () => {
  let finishOld!: (rows: JoinRequestRow[]) => void;
  const oldRead = new Promise<JoinRequestRow[]>((resolve) => {
    finishOld = resolve;
  });
  const api = stubApi({
    joinRequests: vi
      .fn()
      .mockResolvedValueOnce([])
      .mockReturnValueOnce(oldRead)
      .mockResolvedValue([]),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=open-add-agent]")!.click();
  await flush(el);
  await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
  await flush(el);
  q(el, "[data-test=open-add-agent]")!.click();
  await flush(el);
  finishOld([{ ...pending[0]!, id: "old-request" }]);
  await flush(el);
  expect(q(el, "[data-test=join-row-old-request]")).toBeNull();
});

it("starts a fresh agent read immediately after reopening, without overlapping its new read", async () => {
  let finishOld!: (rows: JoinRequestRow[]) => void;
  let finishNew!: (rows: JoinRequestRow[]) => void;
  const oldRead = new Promise<JoinRequestRow[]>((resolve) => {
    finishOld = resolve;
  });
  const newRead = new Promise<JoinRequestRow[]>((resolve) => {
    finishNew = resolve;
  });
  const api = stubApi({
    joinRequests: vi
      .fn()
      .mockResolvedValueOnce([])
      .mockReturnValueOnce(oldRead)
      .mockReturnValueOnce(newRead)
      .mockResolvedValue([]),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    expect(api.joinRequests).toHaveBeenCalledTimes(3);
    finishOld([{ ...pending[0]!, id: "old-request" }]);
    await flush(el);
    await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 2);
    expect(api.joinRequests).toHaveBeenCalledTimes(3);
    finishNew([{ ...pending[0]!, id: "new-request" }]);
    await flush(el);
    expect(q(el, "[data-test=join-row-new-request]")).not.toBeNull();
    expect(q(el, "[data-test=join-row-old-request]")).toBeNull();
  } finally {
    el.remove();
    vi.useRealTimers();
  }
});

it("releases the hold when the screen leaves before the take answers", async () => {
  const api = stubApi();
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  q(el, "[data-test=open-add-agent]")!.click();
  el.remove();
  await vi.waitFor(() => expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("h1"));
  expect(api.takePairingHold).toHaveBeenCalledOnce();
  expect(api.renewPairingHold).not.toHaveBeenCalled();
});

it("ignores a previous opening's pairing failure while the reopened dialog scans", async () => {
  let rejectOld!: (error: unknown) => void;
  const api = stubApi({
    takePairingHold: vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectOld = reject;
          }),
      )
      .mockImplementation(() => new Promise(() => {})),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await selectTab(el, "agents");
  q(el, "[data-test=open-add-agent]")!.click();
  await flush(el);
  await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
  await flush(el);
  q(el, "[data-test=open-add-agent]")!.click();
  await flush(el);
  rejectOld({ code: "printer.not_found" });
  await flush(el);
  expect(q(el, "[role=alert]")).toBeNull();
  expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe("");
  expect(q(el, "[data-test=scan-agents]")!.shadowRoot!.querySelector("button")!.ariaDisabled).toBe(
    "true",
  );
});

it("does not show a previous pairing deadline after reopening before the next open completes", async () => {
  const api = stubApi({
    takePairingHold: vi
      .fn()
      .mockResolvedValueOnce({ holdId: "h1", openUntil: OPEN.openUntil })
      .mockImplementation(() => new Promise(() => {})),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await selectTab(el, "agents");
  q(el, "[data-test=open-add-agent]")!.click();
  await flush(el);
  expect(q(el, "[data-test=pairing-until]")).not.toBeNull();
  await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
  await flush(el);
  q(el, "[data-test=open-add-agent]")!.click();
  await flush(el);
  expect(q(el, "[data-test=pairing-until]")).toBeNull();
});

describe("printer layout settings", () => {
  it("saves changed paper width and resolution through calibration alone", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinter(el, "p1");
    expect(calibrationValue(el, "paper-width")).toBe("80mm");
    await chooseOption(el, "printer-ruler-number", "384");
    await chooseOption(el, "printer-qr-square", "203dpi");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
  });

  it("uses explicit width and resolution, and prints a sample from the calibration draft", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p1").click();
    await flush(el);
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    expect(q(el, "[data-test=calibration-step-1]")!.checkVisibility()).toBe(true);
    await chooseOption(el, "printer-ruler-number", "384");
    await chooseOption(el, "printer-qr-square", "203dpi");
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    expect(api.testPrint).toHaveBeenCalledExactlyOnceWith("p1");
    expect(q(el, '[name="printer-test-line-fits"]')).toBeNull();
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);
    expect(api.sampleReceipt).toHaveBeenCalledWith("p1", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
  });
});

describe("printer setup refinements", () => {
  it("filters the printer list by status and agent and hides redundant tab headings", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ listPrinters: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const filterKeys = (name: string) =>
      (
        q(el, `[data-test="${name}"]`) as HTMLElement & {
          columns: { key: string; filter?: unknown }[];
        }
      ).columns
        .filter((column) => column.filter !== undefined)
        .map((column) => column.key);
    expect(filterKeys("printers-table")).toEqual(["printerStatus", "paper", "agent"]);
    expect(filterKeys("agents-table")).toEqual([]);
    expect(el.shadowRoot!.querySelectorAll("wt-tabs h2").length).toBe(0);
  });

  it("puts the Main badge in Runs on and removes row test printing", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listAgents: vi.fn().mockResolvedValue(agents.map((agent) => ({ ...agent, active: true }))),
      }),
    });
    await flush(el);

    const marker = q(el, '[data-test="agent-main-a2"]')!;
    const cell = marker.closest("td")!;
    expect(cell.cellIndex).toBe(1);
    expect(q(el, '[data-test="test-print-p1"]')).toBeNull();
  });

  it("offers a prefilled name and validates it before adding", async () => {
    const api = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    q(el, '[data-test="register-a1:SN-1"]')!.click();
    await flush(el);
    expect(api.createPrinter).not.toHaveBeenCalled();
    expect(q(el, '[data-test="name-printer-modal"]')).not.toBeNull();
    const field = q(el, '[data-test="discovered-name-SN-1"]') as import("@waitron/ui").WtInput;
    expect(field.value).toBe("EPSON TM-T20");
    typeField(el, '[data-test="discovered-name-SN-1"]', "");
    q(el, '[data-test="confirm-add-printer"]')?.click();
    await flush(el);
    expect(api.createPrinter).not.toHaveBeenCalled();
    expect(field.invalid).toBe(true);
    typeField(el, '[data-test="discovered-name-SN-1"]', "  Kitchen  ");
    q(el, '[data-test="confirm-add-printer"]')?.click();
    await flush(el);
    expect(api.createPrinter).toHaveBeenCalledWith({
      name: "Kitchen",
      transport: "usb",
      localKey: "SN-1",
    });
  });

  it("keeps device identity read-only and omits it from updates", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinterDetails(el, "p3");
    expect(text(el, "[data-test=printer-transport-p3]")).toBe("USB · SN-2");
    expect(q(el, '[name="printer-detail-local-key"]')).toBeNull();
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "Bar USB 2");
    saveDetailsEdit(el);
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledWith("p3", { name: "Bar USB 2" });
    expect(vi.mocked(api.updatePrinter).mock.calls[0]![1]).not.toHaveProperty("localKey");
  });

  it("cancels calibration without saving its draft", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p1").click();
    await flush(el);
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    await chooseOption(el, "printer-ruler-number", "360");
    expect(calibrationValue(el, "paper-width")).toBe("58mm");
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await flush(el);
    expect(api.updatePrinter).not.toHaveBeenCalled();
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    expect(calibrationValue(el, "paper-width")).toBe("80mm");
  });
});

it("keeps a reopened calibration independent of a pending earlier print", async () => {
  let rejectOld!: (reason: unknown) => void;
  const api = stubApi({
    testPrint: vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectOld = reject;
          }),
      )
      .mockResolvedValue({ jobId: "j-new", calibrationLocale: "es-ES" }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await openPrinter(el);
  q(el, '[data-test="print-ruler-p1"]')!.click();
  await flush(el);
  q(el, '[data-test="print-ruler-p1"]')!.click();
  expect(api.testPrint).toHaveBeenCalledOnce();
  await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
  await flush(el);
  await openPrinter(el);
  q(el, '[data-test="print-ruler-p1"]')!.click();
  await flush(el);
  expect(api.testPrint).toHaveBeenCalledTimes(2);
  rejectOld({ code: "printer.not_found" });
  await flush(el);
  expect(q(el, '[data-test="edit-printer-modal"]')!.textContent).not.toContain(
    codeMessage("printer.not_found"),
  );
});

describe("printers-screen agent joining edges", () => {
  beforeEach(() => {
    history.replaceState(null, "", "/");
  });

  async function openAgentModal(api: DashboardApi): Promise<PrintersScreen> {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    return el;
  }

  async function openJoinDialog(api: DashboardApi): Promise<PrintersScreen> {
    const el = await openAgentModal(api);
    q(el, "[data-test=join-review-j1]")!.click();
    await vi.waitFor(() => expect(q(el, `[data-choice="${REAL_NUMBER}"]`)).not.toBeNull());
    return el;
  }

  const bodyRowTexts = (table: HTMLElement): string[] =>
    Array.from(table.shadowRoot!.querySelectorAll("tbody tr")).map((row) =>
      row.querySelector("td")!.textContent!.trim(),
    );

  it("closes the accept dialog when the dialog itself is dismissed", async () => {
    const el = await openJoinDialog(stubApi());

    q(el, "[data-test=join-dialog]")!.shadowRoot!.querySelector("dialog")!.close();

    await vi.waitFor(() => expect(q(el, "[data-test=join-dialog]")).toBeNull());
    expect(q(el, "[data-test=join-row-j1]")).not.toBeNull();
  });

  it("closes the open accept dialog when that same request is denied", async () => {
    const api = stubApi();
    const el = await openJoinDialog(api);

    q(el, "[data-test=join-deny-j1]")!.click();
    await el.updateComplete;
    q(el, "[data-test=join-deny-j1]")!.click();

    await vi.waitFor(() => expect(api.denyJoinRequest).toHaveBeenCalledWith("j1"));
    await vi.waitFor(() => expect(q(el, "[data-test=join-dialog]")).toBeNull());
    expect(q(el, "[data-test=join-row-j1]")).not.toBeNull();
  });

  it("shows a localized alert and keeps the request when a deny is rejected", async () => {
    const api = stubApi({
      denyJoinRequest: vi.fn().mockRejectedValue({ code: "join_request.not_found" }),
    });
    const el = await openAgentModal(api);
    const calls = vi.mocked(api.joinRequests).mock.calls.length;

    q(el, "[data-test=join-deny-j1]")!.click();
    await el.updateComplete;
    q(el, "[data-test=join-deny-j1]")!.click();

    await vi.waitFor(async () =>
      expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe(
        codeMessage("join_request.not_found"),
      ),
    );
    expect(topAlertOf(el, "new-agent-modal")).toBeNull();
    expect(q(el, "[data-test=join-row-j1]")).not.toBeNull();
    expect(api.joinRequests).toHaveBeenCalledTimes(calls);
  });

  it("sends one accept when a number is tapped twice before the first answer", async () => {
    let release!: () => void;
    const answer = new Promise<void>((resolve) => {
      release = resolve;
    });
    const api = stubApi({ acceptPrintAgentJoinRequest: vi.fn().mockReturnValueOnce(answer) });
    const el = await openJoinDialog(api);
    const number = q(el, `[data-choice="${REAL_NUMBER}"]`)!;

    number.click();
    number.click();
    release();

    await vi.waitFor(() => expect(q(el, "[data-test=join-dialog]")).toBeNull());
    expect(api.acceptPrintAgentJoinRequest).toHaveBeenCalledTimes(1);
  });

  it("reports the queue reload's own failure after a mismatch closes the dialog", async () => {
    const api = stubApi({
      acceptPrintAgentJoinRequest: vi.fn().mockRejectedValue({ code: "device.join_mismatch" }),
    });
    const el = await openJoinDialog(api);
    vi.mocked(api.joinRequests).mockRejectedValue({ code: "connection.failed" });

    q(el, '[data-choice="12"]')!.click();

    await vi.waitFor(() => expect(q(el, "[data-test=join-dialog]")).toBeNull());
    await vi.waitFor(async () =>
      expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe(
        codeMessage("connection.failed"),
      ),
    );
    expect(topAlertOf(el, "new-agent-modal")).toBeNull();
  });

  it("opens pairing once when Add agent is pressed twice", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    const add = q(el, "[data-test=open-add-agent]")!;

    add.click();
    add.click();

    await vi.waitFor(() => expect(q(el, "[data-test=pairing-until]")).not.toBeNull());
    expect(api.takePairingHold).toHaveBeenCalledOnce();
  });

  it("ignores Scan while an agent scan is still listening, and rescans once it has finished", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);
      expect(api.takePairingHold).toHaveBeenCalledOnce();
      const reads = vi.mocked(api.joinRequests).mock.calls.length;

      q(el, "[data-test=scan-agents]")!.click();
      await flush(el);
      expect(api.joinRequests).toHaveBeenCalledTimes(reads);

      await vi.advanceTimersByTimeAsync(AGENT_SCAN_LISTEN_MS + SCAN_POLL_MS);
      await flush(el);
      const afterListening = vi.mocked(api.joinRequests).mock.calls.length;
      q(el, "[data-test=scan-agents]")!.click();
      await flush(el);
      expect(api.joinRequests).toHaveBeenCalledTimes(afterListening + 1);
      expect(api.takePairingHold).toHaveBeenCalledOnce();
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("reports a failed agent-queue read inside the modal and stops the busy scan", async () => {
    const api = stubApi({
      joinRequests: vi
        .fn()
        .mockResolvedValueOnce(pending)
        .mockRejectedValue({ code: "management_session.expired" }),
    });
    const el = await openAgentModal(api);

    await vi.waitFor(() =>
      expect(text(el, "[data-test=new-agent-modal] [data-test=printer-refresh-error]")).toContain(
        codeMessage("management_session.expired"),
      ),
    );
    expect(
      q(el, "[data-test=scan-agents]")!
        .shadowRoot!.querySelector("button")!
        .getAttribute("aria-busy"),
    ).not.toBe("true");
  });

  it("ignores an old agent-queue failure after the modal was closed and reopened", async () => {
    let failOld!: (reason: unknown) => void;
    const oldRead = new Promise<JoinRequestRow[]>((_, reject) => {
      failOld = reject;
    });
    const api = stubApi({
      joinRequests: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockReturnValueOnce(oldRead)
        .mockResolvedValue([]),
    });
    const el = await openAgentModal(api);
    await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);

    failOld({ code: "management_session.expired" });
    await flush(el);

    expect(readPanels(el.shadowRoot!)).toEqual([]);
  });

  it("opens the window before the first pairing read arrives, and a close before the open finishes leaves no deadline", async () => {
    let finishOpen!: (value: { holdId: string; openUntil: string }) => void;
    const api = stubApi({
      pairingMode: vi.fn().mockReturnValue(new Promise(() => {})),
      takePairingHold: vi
        .fn()
        .mockReturnValueOnce(
          new Promise((resolve) => {
            finishOpen = resolve;
          }),
        )
        .mockResolvedValue({ holdId: "h2", openUntil: OPEN.openUntil }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    expect(q(el, "[data-test=pairing-until]")).toBeNull();
    expect(q(el, "[data-test=pairing-refused]")).toBeNull();
    await clickAndAwaitClose(el, "new-agent-modal", "cancel-new-agent");
    await flush(el);
    finishOpen({ holdId: "h1", openUntil: OPEN.openUntil });
    await flush(el);
    await vi.waitFor(() => expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("h1"));

    q(el, "[data-test=open-add-agent]")!.click();
    await vi.waitFor(() =>
      expect(timeSentence(q(el, "[data-test=pairing-until]"))).toEqual({
        text: t("printers.pairing_closes"),
        at: "2026-09-08T10:20:00.000Z",
      }),
    );
    expect(q(el, "[data-test=pairing-refused]")).toBeNull();
  });

  it("saves a renamed agent when Enter is pressed in its name field", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=edit-agent-a1]")!.click();
    await flush(el);
    typeField(el, "[data-test=edit-agent-name]", "Kitchen Pi");
    await flush(el);

    q(el, "[data-test=edit-agent-name]")!
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );

    await vi.waitFor(() =>
      expect(api.updateAgent).toHaveBeenCalledWith("a1", { name: "Kitchen Pi" }),
    );
  });

  it("does nothing when a Save from a closed agent editor is pressed", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=edit-agent-a1]")!.click();
    await flush(el);
    typeField(el, "[data-test=edit-agent-name]", "Kitchen Pi");
    await flush(el);
    const staleSave = q(el, "[data-test=save-agent]")!;
    await clickAndAwaitClose(el, "edit-agent-modal", "cancel-edit-agent");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-agent-modal]")).toBeNull());

    staleSave.click();
    await flush(el);

    expect(api.updateAgent).not.toHaveBeenCalled();
    expect(q(el, "[role=alert]")).toBeNull();
  });

  it("sorts the agents by name and by last seen", async () => {
    const rows: PrintAgentRow[] = [
      { ...agents[0]!, id: "a-z", name: "Zeta", lastSeenAt: "2026-08-01T00:00:00.000Z" },
      { ...agents[0]!, id: "a-a", name: "Alpha", lastSeenAt: "2026-08-30T00:00:00.000Z" },
      { ...agents[0]!, id: "a-m", name: "Mid", lastSeenAt: "2026-08-15T00:00:00.000Z" },
    ];
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ listAgents: vi.fn().mockResolvedValue(rows) }),
    });
    await flush(el);
    const table = q(el, "[data-test=agents-table]")!;
    const sortBy = async (key: string) => {
      table.shadowRoot!.querySelector<HTMLButtonElement>(`button[data-sort=${key}]`)!.click();
      await flush(el);
    };

    await sortBy("name");
    expect(bodyRowTexts(table)).toEqual(["Alpha", "Mid", "Zeta"]);
    await sortBy("lastSeen");
    expect(bodyRowTexts(table)).toEqual(["Zeta", "Mid", "Alpha"]);
  });
});

describe("printers-screen tabs, tables and refresh edges", () => {
  beforeEach(() => {
    history.replaceState(null, "", "/");
  });

  const selectedTab = (el: PrintersScreen) =>
    q(el, "wt-tabs")!.shadowRoot!.querySelector("[aria-selected=true]")?.getAttribute("data-key");

  const bodyRowTexts = (table: HTMLElement): string[] =>
    Array.from(table.shadowRoot!.querySelectorAll("tbody tr")).map((row) =>
      row.querySelector("td")!.textContent!.trim(),
    );

  async function sortBy(el: PrintersScreen, table: HTMLElement, key: string): Promise<void> {
    table.shadowRoot!.querySelector<HTMLButtonElement>(`button[data-sort=${key}]`)!.click();
    await flush(el);
  }

  it("records the chosen first tab in the address when the printers page opened without one", async () => {
    history.replaceState(null, "", "/printers");
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);

    expect(selectedTab(el)).toBe("printers");
    expect(location.pathname).toBe("/printers/view/printers");
  });

  it("replaces an unknown tab in the address with the useful first tab, before and after loading", async () => {
    history.replaceState(null, "", "/printers/view/bogus");
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ listPrinters: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    expect(selectedTab(el)).toBe("printers");
    expect(location.pathname).toBe("/printers/view/printers");

    await selectTab(el, "agents");
    history.pushState(null, "", "/printers/view/other-bogus");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush(el);

    expect(selectedTab(el)).toBe("printers");
    expect(location.pathname).toBe("/printers/view/printers");
  });

  it("shows the printers table loading, not 'No printers yet', while its list is read", async () => {
    const before = currentLocale();
    try {
      for (const locale of ["en", "es-ES"] as const) {
        setLocale(locale);
        history.replaceState(null, "", "/printers/view/printers");
        let answer!: (rows: Printer[]) => void;
        const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
          api: stubApi({
            listPrinters: vi.fn(() => new Promise<Printer[]>((resolve) => (answer = resolve))),
          }),
        });
        await flush(el);
        const table = () => q(el, "[data-test=printers-table]")!.shadowRoot!.textContent!;
        expect(table()).toContain(t("printers.table_loading"));
        expect(table()).not.toContain(t("printers.no_printers"));

        answer([]);
        await flush(el);
        expect(table()).toContain(t("printers.no_printers"));
        expect(table()).not.toContain(t("printers.table_loading"));
        cleanupWidgets();
      }
    } finally {
      setLocale(before);
    }
  });

  it.each([
    {
      read: "listPrinters",
      tab: "printers",
      table: "printers-table",
      empty: "printers.no_printers",
    },
    {
      read: "listPagePrinters",
      tab: "printers",
      table: "printers-table",
      empty: "printers.no_printers",
    },
    { read: "listAgents", tab: "agents", table: "agents-table", empty: "printers.no_agents" },
    { read: "listRecentJobs", tab: "queue", table: "jobs-table", empty: "printers.no_jobs" },
  ] as const)(
    "says a failed $read read once, in $table's own panel, and never says $empty",
    async ({ read, tab, table: testId, empty }) => {
      const api = stubApi({
        listPrinters: vi.fn().mockResolvedValue([]),
        listPagePrinters: vi.fn().mockResolvedValue([]),
        listAgents: vi.fn().mockResolvedValue([]),
        listRecentJobs: vi.fn().mockResolvedValue([]),
        [read]: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      await selectTab(el, tab);
      const panel = tablePanel(el, testId);
      expect(panel?.dataset.stage).toBe("unreachable");
      expect(panelWords(panel)).toBe(tableUnreachable());
      expect(panel!.querySelector("[data-first-read-retry]")).not.toBeNull();
      expect(readPanels(el.shadowRoot!)).toHaveLength(1);
      expect(timesShown(el, tableUnreachable()!)).toBe(1);
      expect(q(el, "[data-test=printer-refresh-error]")).toBeNull();
      expect(timesShown(el, t(empty))).toBe(0);
    },
  );

  it("shows queue Help only after the jobs can be read", async () => {
    const api = stubApi({
      listRecentJobs: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue([]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "queue");
    expect(panelWords(tablePanel(el, "jobs-table"))).toBe(tableUnreachable());
    expect(q(el, "[data-test=queue-help]")).toBeNull();

    q(el, "[data-test=jobs-table]")!
      .shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!
      .click();
    await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
    await flush(el);
    expect(q(el, "[data-test=jobs-table]")!.shadowRoot!.textContent).toContain(
      t("printers.no_jobs"),
    );
    expect(q(el, "[data-test=jobs-table] > [data-test=queue-help]")).not.toBeNull();
  });

  it("says the lists that did read are empty when only another list's read failed", async () => {
    const api = stubApi({
      listPrinters: vi.fn().mockResolvedValue([]),
      listPagePrinters: vi.fn().mockResolvedValue([]),
      listAgents: vi.fn().mockResolvedValue([]),
      listRecentJobs: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "agents");
    expect(q(el, "[data-test=agents-table]")!.shadowRoot!.textContent).toContain(
      t("printers.no_agents"),
    );
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    const notice = q(el, "[data-test=printer-refresh-error] [data-stage=unreachable]")!;
    expect(panelWords(notice)).toBe(unreachable());
    expect(notice.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      q(el, "[data-test=agents-table]")!.getBoundingClientRect().top,
    );
  });

  it("says a later failed read of an empty printers table once, in the table's own panel, and shows its rows again once a read answers", async () => {
    history.replaceState(null, "", "/printers/view/printers");
    const api = Object.assign(stubApi({ listPrinters: vi.fn().mockResolvedValue([]) }), {
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    const table = () => q(el, "[data-test=printers-table]")?.shadowRoot!.textContent ?? null;
    expect(table()).toContain(t("printers.no_printers"));

    vi.mocked(api.listPrinters).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() =>
      expect(panelWords(tablePanel(el, "printers-table"))).toBe(tableUnreachable()),
    );
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    expect(timesShown(el, tableUnreachable()!)).toBe(1);
    expect(
      tablePanel(el, "printers-table")!.querySelector("[data-first-read-retry]"),
    ).not.toBeNull();
    expect(q(el, "[data-test=printer-refresh-error]")).toBeNull();
    expect(timesShown(el, t("printers.no_printers"))).toBe(0);

    vi.mocked(api.listPrinters).mockResolvedValue(printers);
    api.liveData.refresh();
    await vi.waitFor(() => expect(q(el, "[data-test=printer-row-p1]")).not.toBeNull());
    expect(readPanels(el.shadowRoot!)).toEqual([]);
    expect(timesShown(el, tableUnreachable()!)).toBe(0);
  });

  it("says an empty printers table is empty again once its read answers, while another list's read still fails", async () => {
    history.replaceState(null, "", "/printers/view/printers");
    const api = Object.assign(stubApi({ listPrinters: vi.fn().mockResolvedValue([]) }), {
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    const table = () => q(el, "[data-test=printers-table]")?.shadowRoot!.textContent ?? null;
    vi.mocked(api.listPrinters).mockRejectedValue({ code: "connection.failed" });
    vi.mocked(api.listRecentJobs).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(tablePanel(el, "printers-table")).toBeTruthy());
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    expect(table()).not.toContain(t("printers.no_printers"));

    vi.mocked(api.listPrinters).mockResolvedValue([]);
    api.liveData.refresh();
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(3));
    await flush(el);
    expect(q(el, "[data-test=printer-refresh-error] [data-first-read-failed]")).not.toBeNull();
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    expect(table()).toContain(t("printers.no_printers"));
  });

  it("moves the one panel into an empty printers table whose read fails with the code the tab already shows", async () => {
    history.replaceState(null, "", "/printers/view/printers");
    const api = Object.assign(
      stubApi({
        listPrinters: vi.fn().mockResolvedValue([]),
        listRecentJobs: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    expect(q(el, "[data-test=printer-refresh-error] [data-first-read-failed]")).not.toBeNull();
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    expect(q(el, "[data-test=printers-table]")!.shadowRoot!.textContent).toContain(
      t("printers.no_printers"),
    );

    vi.mocked(api.listPrinters).mockRejectedValue({ code: "connection.failed" });
    api.liveData.invalidate([{ type: "printers" }]);
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(api.listRecentJobs).toHaveBeenCalledTimes(2);
    expect(panelWords(tablePanel(el, "printers-table"))).toBe(tableUnreachable());
    expect(q(el, "[data-test=printer-refresh-error]")).toBeNull();
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    expect(timesShown(el, t("printers.no_printers"))).toBe(0);
    expect(timesShown(el, tableUnreachable()!)).toBe(1);
  });

  it("keeps the panel while Try again reads again, and moves focus to the heading once they answer", async () => {
    let answer!: (rows: Printer[]) => void;
    const api = stubApi({
      listPrinters: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockReturnValueOnce(
          new Promise<Printer[]>((resolve) => {
            answer = resolve;
          }),
        ),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    const table = () => q(el, "[data-test=printers-table]")!.shadowRoot!.textContent!;
    const retry = () =>
      tablePanel(el, "printers-table")?.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-first-read-retry]",
      );
    expect(retry()!.loading).toBe(false);

    retry()!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(panelWords(tablePanel(el, "printers-table"))).toBe(tableUnreachable());
    expect(retry()!.loading).toBe(true);
    expect(table()).not.toContain(t("printers.no_printers"));
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);

    answer([]);
    await flush(el);
    await flush(el);
    expect(table()).toContain(t("printers.no_printers"));
    expect(readPanels(el.shadowRoot!)).toEqual([]);
    expect(api.listPrinters).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
  });

  it("draws a tab's own failed read as its table's panel, and Try again repeats every failed read", async () => {
    history.replaceState(null, "", "/printers/view/printers");
    const api = stubApi({
      listPrinters: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(printers),
      listRecentJobs: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(jobs),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toEqual([tablePanel(el, "printers-table")]);
    expect(q(el, "[data-test=printer-refresh-error]")).toBeNull();

    tablePanel(el, "printers-table")!
      .querySelector<HTMLElement>("[data-first-read-retry]")!
      .focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
    await vi.waitFor(() => expect(q(el, "[data-test=printer-row-p1]")).not.toBeNull());
    expect(api.listPrinters).toHaveBeenCalledTimes(2);
    expect(api.listRecentJobs).toHaveBeenCalledTimes(2);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1")),
    );
  });

  it("moves the one panel to the tab a person opens, inside its table when its own read failed", async () => {
    history.replaceState(null, "", "/printers/view/printers");
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listPrinters: vi.fn().mockRejectedValue({ code: "connection.failed" }),
        listRecentJobs: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      }),
    });
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toEqual([tablePanel(el, "printers-table")]);
    await selectTab(el, "queue");
    expect(readPanels(el.shadowRoot!)).toEqual([tablePanel(el, "jobs-table")]);
    await selectTab(el, "agents");
    expect(readPanels(el.shadowRoot!)).toEqual([
      q(el, "[slot=agents] [data-test=printer-refresh-error] [data-first-read-failed]"),
    ]);
  });

  it.each([
    {
      read: "listPrinters",
      tab: "printers",
      table: "printers-table",
      press: "[data-test=delete-printer-p1]",
      opens: "[data-test=delete-confirm]",
    },
    {
      read: "listPagePrinters",
      tab: "printers",
      table: "printers-table",
      press: "[data-test=delete-printer-p1]",
      opens: "[data-test=delete-confirm]",
    },
    {
      read: "listRecentJobs",
      tab: "queue",
      table: "jobs-table",
      press: "[data-test=resend-job-j2]",
      opens: "[data-test=reprint-send]",
    },
  ] as const)(
    "puts a later failed $read read above the rows $table keeps, which stay usable",
    async ({ read, tab, table: testId, press, opens }) => {
      history.replaceState(null, "", `/printers/view/${tab}`);
      const api = Object.assign(stubApi(), { liveData: new LiveData() });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      const table = q(el, `[data-test=${testId}]`)!;
      const rows = table.shadowRoot!.querySelectorAll("tbody tr").length;
      expect(rows).toBeGreaterThan(0);

      vi.mocked(api[read]).mockRejectedValue({ code: "connection.failed" });
      api.liveData.refresh();
      await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toHaveLength(1));
      await flush(el);
      const panel = tabPanel(el)!;
      expect(readPanels(el.shadowRoot!)).toEqual([panel]);
      expect(panelWords(panel)).toBe(unreachable());
      expect(panel.getBoundingClientRect().height).toBeGreaterThan(0);
      expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        table.getBoundingClientRect().top,
      );
      expect(table.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(rows);
      expect(getComputedStyle(table.shadowRoot!.querySelector("tbody")!).opacity).toBe("1");

      const action = q(el, press)!;
      const menu = action.closest("dashboard-row-actions");
      if (menu) await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      await userEvent.click(action);
      await vi.waitFor(() => expect(q(el, opens)).not.toBeNull());
    },
  );

  it("keeps the panel above the kept printers while the lists are read again after a test page is sent", async () => {
    history.replaceState(null, "", "/printers/view/printers");
    const api = Object.assign(
      stubApi({ printTestPage: vi.fn().mockResolvedValue({ jobId: "j9" }) }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.mocked(api.listPrinters).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(tabPanel(el)).not.toBeNull());

    vi.mocked(api.listPrinters).mockReturnValue(new Promise(() => {}));
    const reads = vi.mocked(api.listPrinters).mock.calls.length;
    q(el, "[data-test=print-test-page-p1]")!.click();
    await vi.waitFor(() =>
      expect(vi.mocked(api.listPrinters).mock.calls.length).toBeGreaterThan(reads),
    );
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);
    expect(panelWords(tabPanel(el))).toBe(unreachable());
  });

  it.each([
    { first: "listPrinters", then: "listRecentJobs" },
    { first: "listRecentJobs", then: "listPrinters" },
  ] as const)(
    "keeps one panel above the kept printers when two reads failed and $first answers first",
    async ({ first, then }) => {
      history.replaceState(null, "", "/printers/view/printers");
      const api = Object.assign(stubApi(), { liveData: new LiveData() });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      const answers = { listPrinters: printers, listRecentJobs: jobs };
      vi.mocked(api.listPrinters).mockRejectedValue({ code: "connection.failed" });
      vi.mocked(api.listRecentJobs).mockRejectedValue({ code: "connection.failed" });
      api.liveData.refresh();
      await vi.waitFor(() => expect(tabPanel(el)).not.toBeNull());
      expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);

      (vi.mocked(api[first]) as Mock).mockResolvedValue(answers[first]);
      api.liveData.refresh();
      await vi.waitFor(() => expect(api[first]).toHaveBeenCalledTimes(3));
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);
      expect(q(el, "[data-test=printer-row-p1]")).not.toBeNull();

      (vi.mocked(api[then]) as Mock).mockResolvedValue(answers[then]);
      api.liveData.refresh();
      await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
    },
  );

  it("shows another list's failed read once, at the top of the tab, while this tab's table reads", async () => {
    history.replaceState(null, "", "/printers/view/agents");
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listAgents: vi.fn().mockResolvedValue([]),
        listRecentJobs: vi.fn().mockRejectedValue({ code: "server.internal" }),
      }),
    });
    await flush(el);
    const wrapper = q(el, "[slot=agents] [data-test=printer-refresh-error]")!;
    const panel = wrapper.querySelector<HTMLElement>("[data-first-read-failed]")!;
    expect(panelWords(panel)).toBe(t("printers.refresh_failed"));
    expect(readPanels(el.shadowRoot!)).toEqual([panel]);
    expect(wrapper.parentElement!.firstElementChild).toBe(wrapper);
    const box = panel.getBoundingClientRect();
    const tabs = q(el, "wt-tabs")!.shadowRoot!.querySelector("[role=tablist]")!;
    expect(box.height).toBeGreaterThan(0);
    expect(box.top).toBeGreaterThanOrEqual(tabs.getBoundingClientRect().bottom);
    const table = q(el, "[data-test=agents-table]")!;
    expect(box.bottom).toBeLessThanOrEqual(table.getBoundingClientRect().top);
    expect(table.shadowRoot!.textContent).toContain(t("printers.no_agents"));
  });

  it("keeps the page's failed read drawn behind Delete agent", async () => {
    history.replaceState(null, "", "/printers/view/agents");
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=revoke-agent-a1]")!.click();
    await flush(el);
    expect(q(el, "[data-test=delete-agent-modal]")).not.toBeNull();

    vi.mocked(api.listPrinterProfiles).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toHaveLength(1));
    expect(q(el, "[data-test=delete-agent-modal]")).not.toBeNull();
    expect(readPanels(el.shadowRoot!)[0]!.closest("[slot=agents]")).not.toBeNull();
  });

  it("reads the older jobs page again from Try again after that page failed", async () => {
    history.replaceState(null, "", "/printers/view/queue");
    const delivered = Array.from({ length: 100 }, (_, i) => ({
      ...jobs[1]!,
      id: `recent-${i}`,
      status: "done" as const,
    }));
    const listRecentJobs = vi
      .fn()
      .mockResolvedValueOnce(delivered)
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue([{ ...delivered[0]!, id: "older" }]);
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ listRecentJobs }),
    });
    await flush(el);
    q(el, "[data-test=older-print-jobs]")!.click();
    await vi.waitFor(() => expect(tabPanel(el)).not.toBeNull());
    expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);

    tabPanel(el)!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=resend-job-older]")).not.toBeNull());
    expect(listRecentJobs.mock.calls).toEqual([[], [1], [1]]);
    await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
  });

  it("does not switch tabs for a change event raised by a control inside a tab", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await selectTab(el, "printers");
    const path = location.pathname;

    q(el, "[data-test=printers-table]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "agents" }, bubbles: true, composed: true }),
    );
    await flush(el);

    expect(selectedTab(el)).toBe("printers");
    expect(location.pathname).toBe(path);
  });

  it("retries a failed list load from Try again", async () => {
    const api = stubApi({
      listPrinters: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(printers),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    expect(panelWords(tablePanel(el, "printers-table"))).toBe(tableUnreachable());

    tablePanel(el, "printers-table")!
      .querySelector<HTMLElement>("[data-first-read-retry]")!
      .click();

    await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
    expect(q(el, "[data-test=printer-row-p1]")).not.toBeNull();
  });

  describe("while Try again reads again", () => {
    const later = <T>() => {
      let answer!: (value: T) => void;
      let fail!: (error: unknown) => void;
      const read = new Promise<T>((resolve, reject) => {
        answer = resolve;
        fail = reject;
      });
      return { read, answer, fail };
    };
    const mounted = async (overrides: Partial<DashboardApi>, tab = "printers") => {
      history.replaceState(null, "", `/printers/view/${tab}`);
      const api = Object.assign(stubApi(overrides), { liveData: new LiveData() });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      return { el, api };
    };
    const onlyRetry = (el: PrintersScreen) => {
      const panels = readPanels(el.shadowRoot!);
      expect(panels).toHaveLength(1);
      return retryIn(panels[0])!;
    };

    it.each(["server.internal", "connection.failed"])(
      "keeps a read's newer %s failure when the retry's other reads answer",
      async (code) => {
        const stations = later<PrinterStationName[]>();
        const { el, api } = await mounted({
          listPrinterProfiles: vi
            .fn()
            .mockRejectedValueOnce({ code: "connection.failed" })
            .mockResolvedValueOnce(printerProfiles)
            .mockRejectedValue({ code }),
          listPrinterStationNames: vi
            .fn()
            .mockResolvedValueOnce([])
            .mockReturnValueOnce(stations.read)
            .mockResolvedValue([]),
        });
        onlyRetry(el).click();
        await flush(el);
        expect(api.listPrinterProfiles).toHaveBeenCalledTimes(2);
        api.liveData.invalidate([{ type: "device_profiles" }]);
        await vi.waitFor(() => expect(api.listPrinterProfiles).toHaveBeenCalledTimes(3));
        stations.answer([]);
        await flush(el);
        await flush(el);

        expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);
        expect(panelWords(tabPanel(el))).toBe(
          code === "connection.failed" ? unreachable() : t("printers.refresh_failed"),
        );
        expect(retryIn(tabPanel(el))!.loading).toBe(false);
        vi.mocked(api.listPrinterProfiles).mockResolvedValue(printerProfiles);
        api.liveData.invalidate([{ type: "device_profiles" }]);
        await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
      },
    );

    it("keeps the failure of a search for printers made since the press when the retry's reads answer", async () => {
      const profiles = later<PrinterProfileOffer[]>();
      const stations = later<PrinterStationName[]>();
      const passive = vi.fn().mockResolvedValueOnce([]);
      const { el, api } = await mounted({
        listPrinterProfiles: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockReturnValueOnce(profiles.read),
        listPrinterStationNames: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockReturnValueOnce(stations.read),
        background: stubApi({ listDiscoveredPrinters: passive }) as DashboardApi["background"],
      });
      Object.assign(api.background!, {
        listPrinterProfiles: api.listPrinterProfiles,
        listPrinterStationNames: api.listPrinterStationNames,
      });
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      onTestFinished(() => {
        el.remove();
        vi.useRealTimers();
      });
      await openDiscovery(el);
      onlyRetry(el).click();
      await flush(el);
      expect(passive).toHaveBeenCalledOnce();
      passive.mockRejectedValueOnce({ code: "connection.failed" });
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(passive).toHaveBeenCalledTimes(2);
      await flush(el);
      profiles.answer(printerProfiles);
      await flush(el);
      stations.answer([]);
      await flush(el);
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([
        q(
          el,
          "[data-test=new-printer-modal] [data-test=printer-refresh-error] [data-first-read-failed]",
        ),
      ]);
      expect(onlyRetry(el).loading).toBe(false);
    });

    it("holds the panel of a failed search for printers, with the keyboard on it, until the last read answers", async () => {
      const stations = later<PrinterStationName[]>();
      const passive = vi.fn().mockRejectedValueOnce({ code: "connection.failed" });
      const profiles = vi.fn().mockRejectedValueOnce({ code: "connection.failed" });
      const background = stubApi({
        listDiscoveredPrinters: passive,
        listPrinterProfiles: profiles,
        listPrinterStationNames: vi.fn().mockReturnValue(stations.read),
      }) as DashboardApi["background"];
      const { el, api } = await mounted({ background });
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      onTestFinished(() => {
        el.remove();
        vi.useRealTimers();
      });
      await openDiscovery(el);
      api.liveData.invalidate([{ type: "device_profiles" }]);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(passive).toHaveBeenCalledOnce();
      profiles.mockResolvedValue(printerProfiles);
      passive.mockResolvedValue([]);
      api.liveData.invalidate([{ type: "device_profiles" }]);
      await vi.waitFor(() => expect(profiles).toHaveBeenCalledTimes(2));
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([
        q(
          el,
          "[data-test=new-printer-modal] [data-test=printer-refresh-error] [data-first-read-failed]",
        ),
      ]);
      expect(q(el, "[data-test=discovered-table]")).toBeNull();

      onlyRetry(el).focus();
      await userEvent.keyboard("{Enter}");
      await flush(el);
      expect(passive).toHaveBeenCalledTimes(2);
      expect(onlyRetry(el).loading).toBe(true);
      expect(onlyRetry(el).matches(":focus-within")).toBe(true);
      stations.answer([]);
      await flush(el);
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([]);
      expect(q(el, "[data-test=new-printer-modal]")!.shadowRoot!.activeElement?.textContent).toBe(
        t("printers.add_printer"),
      );
    });

    const tabs = [
      { tab: "printers", own: "listPrinters", other: "listRecentJobs", table: "printers-table" },
      { tab: "queue", own: "listRecentJobs", other: "listPrinters", table: "jobs-table" },
      { tab: "agents", own: "listAgents", other: "listPrinters", table: "agents-table" },
    ] as const;

    it.each(tabs.flatMap((tab) => [true, false].map((ownFirst) => ({ ...tab, ownFirst }))))(
      "keeps one busy panel with the keyboard on it on $tab, its own list answering first: $ownFirst",
      async ({ tab, own, other, table, ownFirst }) => {
        const reads = { own: later<never[]>(), other: later<never[]>() };
        const { el, api } = await mounted(
          {
            [own]: vi
              .fn()
              .mockRejectedValueOnce({ code: "connection.failed" })
              .mockReturnValueOnce(reads.own.read),
            [other]: vi
              .fn()
              .mockRejectedValueOnce({ code: "server.internal" })
              .mockReturnValueOnce(reads.other.read),
          },
          tab,
        );
        expect(readPanels(el.shadowRoot!)).toEqual([tablePanel(el, table)]);
        retryIn(tablePanel(el, table))!.focus();
        await userEvent.keyboard("{Enter}");
        await flush(el);
        reads[ownFirst ? "own" : "other"].answer([]);
        await flush(el);

        expect(readPanels(el.shadowRoot!)).toEqual([
          ownFirst ? tabPanel(el) : tablePanel(el, table),
        ]);
        expect(onlyRetry(el).loading).toBe(true);
        expect(onlyRetry(el).matches(":focus-within")).toBe(true);
        onlyRetry(el).click();
        await flush(el);
        expect(api[own]).toHaveBeenCalledTimes(2);

        reads[ownFirst ? "other" : "own"].answer([]);
        await flush(el);
        await flush(el);
        expect(readPanels(el.shadowRoot!)).toEqual([]);
        expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
      },
    );

    it("holds the panel and its busy Try again, with the keyboard on it, until the last read answers", async () => {
      const stations = later<PrinterStationName[]>();
      const { el } = await mounted({
        listPrinterProfiles: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue(printerProfiles),
        listPrinterStationNames: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockReturnValueOnce(stations.read),
      });
      onlyRetry(el).focus();
      await userEvent.keyboard("{Enter}");
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);
      expect(onlyRetry(el).loading).toBe(true);
      expect(onlyRetry(el).matches(":focus-within")).toBe(true);
      stations.answer([]);
      await flush(el);
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([]);
      expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
    });

    it("stays busy, with the keyboard on it, until an action's reload of the lists answers too", async () => {
      const sent = later<{ jobId: string }>();
      const reload = later<PrinterProfileOffer[]>();
      const { el, api } = await mounted({ printTestPage: vi.fn().mockReturnValue(sent.read) });
      q(el, "[data-test=print-test-page-p1]")!.click();
      vi.mocked(api.listPrinterProfiles)
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockReturnValueOnce(new Promise(() => {}))
        .mockReturnValueOnce(reload.read);
      const reads = vi.mocked(api.listPrinterProfiles).mock.calls.length;
      api.liveData.invalidate([{ type: "device_profiles" }]);
      await vi.waitFor(() => expect(tabPanel(el)).not.toBeNull());
      onlyRetry(el).focus();
      await userEvent.keyboard("{Enter}");
      await flush(el);
      sent.answer({ jobId: "j9" });
      await vi.waitFor(() => expect(api.listPrinterProfiles).toHaveBeenCalledTimes(reads + 3));
      await flush(el);
      await flush(el);
      expect(onlyRetry(el).loading).toBe(true);
      expect(onlyRetry(el).matches(":focus-within")).toBe(true);

      reload.answer(printerProfiles);
      await flush(el);
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([]);
      expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
    });

    it.each(["agents", "queue"])("carries a busy tab retry into the %s window", async (tab) => {
      const stations = later<PrinterStationName[]>();
      const { el } = await mounted(
        {
          listPrinterStationNames: vi
            .fn()
            .mockRejectedValueOnce({ code: "connection.failed" })
            .mockReturnValueOnce(stations.read),
        },
        tab,
      );
      onlyRetry(el).click();
      await flush(el);
      if (tab === "agents") {
        q(el, "[data-test=open-add-agent]")!.click();
        await flush(el);
        q(el, "[data-test=join-review-j1]")!.click();
      } else q(el, "[data-test=view-job-j1]")!.click();
      await flush(el);
      const window =
        tab === "agents" ? q(el, "[data-test=join-dialog]")! : previewDialog(el).shadowRoot!;
      expect(window.querySelector("[data-first-read-retry]")).toBe(onlyRetry(el));
      expect(onlyRetry(el).loading).toBe(true);
      stations.answer([]);
      await flush(el);
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toHaveLength(0);
    });

    it("draws Try again busy in a printer's naming window opened over Add a printer, and frees both at the end", async () => {
      const stations = later<PrinterStationName[]>();
      const { el, api } = await mounted({
        listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
      });
      await openDiscovery(el);
      vi.mocked(api.listPrinterProfiles).mockRejectedValue({ code: "connection.failed" });
      api.liveData.invalidate([{ type: "device_profiles" }]);
      await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toHaveLength(1));
      vi.mocked(api.listPrinterStationNames).mockReturnValueOnce(stations.read);
      onlyRetry(el).click();
      await flush(el);
      q(el, '[data-test^="register-"]')!.click();
      await flush(el);
      const drawn = () =>
        readPanels(el.shadowRoot!).map((panel) => ({
          in: panel.closest("wt-modal")?.dataset.test,
          shown: panel.checkVisibility(),
          busy: retryIn(panel)!.loading,
        }));
      const bothBusy = (busy: boolean) =>
        expect.arrayContaining([
          { in: "new-printer-modal", shown: false, busy },
          { in: "name-printer-modal", shown: true, busy },
        ]);
      expect(drawn()).toHaveLength(2);
      expect(drawn()).toEqual(bothBusy(true));
      stations.answer([]);
      await flush(el);
      await flush(el);
      expect(drawn()).toHaveLength(2);
      expect(drawn()).toEqual(bothBusy(false));
    });

    it("stays busy after one read fails again until the others answer", async () => {
      const second = later<PrintJobRow[]>();
      const { el } = await mounted({
        listPrinters: vi.fn().mockRejectedValue({ code: "connection.failed" }),
        listRecentJobs: vi.fn().mockResolvedValueOnce(jobs).mockReturnValueOnce(second.read),
      });
      onlyRetry(el).focus();
      await userEvent.keyboard("{Enter}");
      await flush(el);
      expect(onlyRetry(el).loading).toBe(true);
      second.answer(jobs);
      await flush(el);
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([tablePanel(el, "printers-table")]);
      expect(onlyRetry(el).loading).toBe(false);
      expect(onlyRetry(el).matches(":focus-within")).toBe(true);
    });

    it("leaves the keyboard on Try again at the top of the tab when only another list fails again", async () => {
      const { el } = await mounted({
        listPrinters: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue(printers),
        listRecentJobs: vi
          .fn()
          .mockResolvedValueOnce(jobs)
          .mockRejectedValue({ code: "server.internal" }),
      });
      retryIn(tablePanel(el, "printers-table"))!.focus();
      await userEvent.keyboard("{Enter}");
      await flush(el);
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);
      expect(onlyRetry(el).loading).toBe(false);
      expect(onlyRetry(el).matches(":focus-within")).toBe(true);
    });

    it("draws the panel busy in another tab's table, starts no second retry there, and frees it at the end", async () => {
      const own = later<Printer[]>();
      const { el, api } = await mounted({
        listPrinters: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockReturnValueOnce(own.read)
          .mockResolvedValue(printers),
        listRecentJobs: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      });
      onlyRetry(el).click();
      await flush(el);
      await selectTab(el, "queue");
      expect(readPanels(el.shadowRoot!)).toEqual([tablePanel(el, "jobs-table")]);
      expect(onlyRetry(el).loading).toBe(true);
      onlyRetry(el).click();
      await flush(el);
      expect(api.listRecentJobs).toHaveBeenCalledTimes(2);

      own.answer(printers);
      await flush(el);
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([tablePanel(el, "jobs-table")]);
      expect(onlyRetry(el).loading).toBe(false);
      vi.mocked(api.listRecentJobs).mockResolvedValue(jobs);
      onlyRetry(el).click();
      await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
    });

    it.each([
      { who: "a person who never had the keyboard on Try again", to: null },
      { who: "a person who went on to another control", to: "open-add-printer" },
    ])("does not move the focus of $who when the panel moves", async ({ to }) => {
      const own = later<Printer[]>();
      const other = later<PrintJobRow[]>();
      const { el } = await mounted({
        listPrinters: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockReturnValueOnce(own.read),
        listRecentJobs: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockReturnValueOnce(other.read),
      });
      if (to) {
        onlyRetry(el).focus();
        await userEvent.keyboard("{Enter}");
        q(el, `[data-test=${to}]`)!.focus();
      } else onlyRetry(el).click();
      const expectUnmoved = () =>
        to
          ? expect(q(el, `[data-test=${to}]`)!.matches(":focus-within")).toBe(true)
          : expect(document.activeElement).toBe(document.body);
      await flush(el);
      own.answer([]);
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);
      expectUnmoved();
      other.answer([]);
      await flush(el);
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([]);
      expectUnmoved();
    });
  });

  it("draws one panel, in Add a printer, while an action's reload is out and neither the found printers nor the list behind it could be read", async () => {
    history.replaceState(null, "", "/printers/view/printers");
    let sent!: (answer: { jobId: string }) => void;
    const api = Object.assign(
      stubApi({
        listDiscoveredPrinters: vi.fn().mockResolvedValue([]),
        printTestPage: vi.fn().mockReturnValue(
          new Promise((resolve) => {
            sent = resolve;
          }),
        ),
      }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=print-test-page-p1]")!.click();
    vi.mocked(api.listPrinters).mockResolvedValue([]);
    api.liveData.refresh();
    await vi.waitFor(() => expect(q(el, "[data-test=printer-row-p1]")).toBeNull());
    await openDiscovery(el);
    vi.mocked(api.listPrinters).mockRejectedValue({ code: "connection.failed" });
    vi.mocked(api.listDiscoveredPrinters).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toHaveLength(1));

    vi.mocked(api.listPrinters).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.listDiscoveredPrinters).mockReturnValue(new Promise(() => {}));
    const reads = vi.mocked(api.listPrinters).mock.calls.length;
    sent({ jobId: "j9" });
    await vi.waitFor(() =>
      expect(vi.mocked(api.listPrinters).mock.calls.length).toBeGreaterThan(reads),
    );
    await flush(el);
    expect(
      readPanels(el.shadowRoot!).map((panel) => {
        const root = panel.getRootNode() as ShadowRoot;
        return (root === el.shadowRoot ? panel : root.host).closest<HTMLElement>("wt-modal")
          ?.dataset.test;
      }),
    ).toEqual(["new-printer-modal"]);
  });

  it("shows a failed list load once, on the page, while no printer's details are open", async () => {
    const api = stubApi({
      listPrinters: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    expect(tablePanel(el, "printers-table")).toBeTruthy();
    expect(q(el, "[data-test=printer-details-modal] [data-first-read-failed]")).toBeNull();
  });

  it("shows a failed list load once, in Add printer, when browser navigation opens a printer's details beneath it", async () => {
    history.replaceState(null, "", "/printers/view/printers");
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-printer]")!.click();
    await flush(el);
    history.pushState(null, "", "/printers/view/printers/printer/p1");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush(el);
    expect(detailsHeading(el)).toContain("Kitchen");
    expect(q(el, "[data-test=new-printer-modal]")).not.toBeNull();

    vi.mocked(api.listPrinters).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() =>
      expect(
        q(el, "[data-test=new-printer-modal] [data-test=printer-refresh-error]"),
      ).not.toBeNull(),
    );
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("[data-test=printer-refresh-error]")).toHaveLength(1);
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    expect(q(el, "[data-test=printer-details-modal] [data-test=printer-refresh-error]")).toBeNull();
  });

  it("clears a failed refresh's message once the server answers again", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.mocked(api.listPrinters).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(tabPanel(el)?.dataset.stage).toBe("unreachable"));
    expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);
    vi.mocked(api.listPrinters).mockResolvedValue(
      printers.map((printer) =>
        printer.id === "p1" ? { ...printer, name: "Kitchen 2" } : printer,
      ),
    );
    api.liveData.refresh();
    await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
    await flush(el);
    expect(text(el, "[data-test=printer-row-p1]")).toBe("Kitchen 2");
  });

  it("shows discovery last-seen details after a failed printer-list read recovers", async () => {
    showOptionalPrinterColumns("agent");
    const api = Object.assign(
      stubApi({
        listPrinters: vi.fn().mockRejectedValue({ code: "connection.failed" }),
        listDiscoveredPrinters: vi.fn().mockResolvedValue(discoveredRegisteredNetwork),
      }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    expect(tablePanel(el, "printers-table")?.dataset.stage).toBe("unreachable");
    expect(api.listDiscoveredPrinters).toHaveBeenCalledOnce();
    vi.mocked(api.listPrinters).mockResolvedValue(printers);
    api.liveData.refresh();
    await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
    await flush(el);
    expect(timeSentence(q(el, "[data-test=printer-last-seen-p1]"))).toEqual({
      text: fill("printers.seen_at", { agent: "Kitchen agent" }),
      at: "2023-11-14T22:13:20.000Z",
    });
  });

  it("keeps a network printer's host and empty port available in Edit", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, port: null }]),
      }),
    });
    await flush(el);
    await selectTab(el, "printers");

    printerRowLink(el, "p1").click();
    await flush(el);
    expect(text(el, "[data-test=printer-transport-p1]")).toBe("Red · 10.0.0.9");
    openDetailsEdit(el);
    await flush(el);
    expect(q(el, '[name="printer-detail-host"]')).toHaveProperty("value", "10.0.0.9");
    expect(q(el, '[name="printer-detail-port"]')).toHaveProperty("value", "");
  });

  it("sorts the printers by name, pending jobs and last print", async () => {
    showOptionalPrinterColumns("pending");
    const rows: Printer[] = [
      {
        ...printers[0]!,
        id: "p-b",
        name: "Bravo",
        pendingJobs: 3,
        lastPrintAt: "2026-08-01T00:00:00.000Z",
      },
      {
        ...printers[0]!,
        id: "p-c",
        name: "Charlie",
        pendingJobs: 1,
        lastPrintAt: "2026-08-20T00:00:00.000Z",
      },
      {
        ...printers[0]!,
        id: "p-a",
        name: "Alpha",
        pendingJobs: 2,
        lastPrintAt: "2026-08-10T00:00:00.000Z",
      },
    ];
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ listPrinters: vi.fn().mockResolvedValue(rows) }),
    });
    await flush(el);
    await selectTab(el, "printers");
    const table = q(el, "[data-test=printers-table]")!;

    expect(bodyRowTexts(table)).toEqual(["Alpha", "Bravo", "Charlie"]);
    await sortBy(el, table, "pending");
    expect(bodyRowTexts(table)).toEqual(["Charlie", "Alpha", "Bravo"]);
    await sortBy(el, table, "lastPrint");
    expect(bodyRowTexts(table)).toEqual(["Bravo", "Alpha", "Charlie"]);
  });

  it("sorts the recent jobs by attempts, queued time and delivered time", async () => {
    const rows: PrintJobRow[] = [
      {
        ...jobs[1]!,
        id: "jb",
        printerId: "p1",
        attempts: 3,
        createdAt: "2026-08-25T12:00:00.000Z",
        deliveredAt: "2026-08-25T12:30:00.000Z",
      },
      {
        ...jobs[1]!,
        id: "jc",
        printerId: "p2",
        attempts: 1,
        createdAt: "2026-08-25T14:00:00.000Z",
        deliveredAt: "2026-08-25T14:01:00.000Z",
      },
      {
        ...jobs[1]!,
        id: "ja",
        printerId: "p3",
        attempts: 2,
        createdAt: "2026-08-25T13:00:00.000Z",
        deliveredAt: "2026-08-25T15:00:00.000Z",
      },
    ];
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ listRecentJobs: vi.fn().mockResolvedValue(rows) }),
    });
    await flush(el);
    const table = q(el, "[data-test=jobs-table]")!;
    const printerNames = () =>
      Array.from(table.shadowRoot!.querySelectorAll('tbody [data-test^="job-printer-"]'), (cell) =>
        cell.textContent!.trim(),
      );

    await sortBy(el, table, "attempts");
    expect(printerNames()).toEqual(["Remote", "Bar USB", "Kitchen"]);
    await sortBy(el, table, "queued");
    expect(printerNames()).toEqual(["Kitchen", "Bar USB", "Remote"]);
    await sortBy(el, table, "delivered");
    expect(printerNames()).toEqual(["Kitchen", "Remote", "Bar USB"]);
  });
});

describe("printers-screen discovery and add edges", () => {
  beforeEach(() => {
    history.replaceState(null, "", "/");
  });

  async function mountWithDiscovered(
    devices: DiscoveredPrinter[],
    overrides: Partial<DashboardApi> = {},
  ) {
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue(devices),
      ...overrides,
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    return { el, api };
  }

  it("maps a refused port to the port field", async () => {
    const probe = vi
      .fn()
      .mockRejectedValue({ code: "management.request_invalid", params: { field: "port" } });
    const { el } = await mountWithDiscovered([], { probePrinterAddress: probe });
    typeField(el, "[data-test=probe-host]", "10.0.0.49");
    typeField(el, "[data-test=probe-port]", "9100");

    q(el, "[data-test=probe-printer]")!.click();

    await vi.waitFor(() =>
      expect((q(el, "[data-test=probe-port]") as unknown as { error: string }).error).toBe(
        t("printers.port_invalid"),
      ),
    );
    expect((q(el, "[data-test=probe-host]") as unknown as { error: string }).error).toBe("");
    expect(probeMessage(el)).toBe("");
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(false);
    expect(q(el, "[data-test=new-printer-modal] [role=alert]")).toBeNull();
    expect(await bottomOf(el, footerOf("new-printer-modal"))).toBe("");
  });

  it("says a failed read of the discovered printers once, in Add printer's alert, and draws no list saying 'No printers found'", async () => {
    const api = Object.assign(
      stubApi({ listDiscoveredPrinters: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    await flush(el);
    const panel = q(
      el,
      "[data-test=new-printer-modal] [data-test=printer-refresh-error] [data-stage=unreachable]",
    );
    expect(panelWords(panel)).toBe(unreachable());
    expect(timesShown(el, unreachable()!)).toBe(1);
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    expect(panel!.querySelector("[data-first-read-retry]")).not.toBeNull();
    expect(q(el, "[data-test=discovered-table]")).toBeNull();
    expect(timesShown(el, t("printers.no_discovered"))).toBe(0);
    expect(timesShown(el, t("printers.scan_empty"))).toBe(0);

    vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([]);
    api.liveData.refresh();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=discovered-table]")!.shadowRoot!.textContent).toContain(
        t("printers.no_discovered"),
      ),
    );
    expect(readPanels(el.shadowRoot!)).toEqual([]);
    expect(timesShown(el, unreachable()!)).toBe(0);
  });

  it("ignores a listen re-read that fails after Add printer was closed", async () => {
    let failRead!: (reason: unknown) => void;
    const passive = vi.fn().mockImplementation(
      () =>
        new Promise((_, reject) => {
          failRead = reject;
        }),
    );
    const api = stubApi({ background: stubApi({ listDiscoveredPrinters: passive }) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(passive).toHaveBeenCalledOnce();
      await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
      await flush(el);

      failRead({ code: "management_session.expired" });
      await flush(el);

      expect(readPanels(el.shadowRoot!)).toEqual([]);
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("offers and registers a network printer that reported no port on the default port", async () => {
    const device: DiscoveredPrinter = { ...discoveredNetwork[0]!, port: null };
    const { el, api } = await mountWithDiscovered([device]);
    const key = "10.0.0.77:9100";
    expect(text(el, `[data-test='discovered-row-a1:${key}']`)).toContain("10.0.0.77");

    q(el, `[data-test='register-a1:${key}']`)!.click();
    await flush(el);
    expect(q(el, "[data-test=name-printer-modal]")).toHaveProperty(
      "description",
      `${t("devices.receipt_printer_now")} · ${t("printers.purpose_network")} · 10.0.0.77`,
    );
    q(el, "[data-test=confirm-add-printer]")!.click();

    await vi.waitFor(() =>
      expect(api.createPrinter).toHaveBeenCalledWith({
        name: "Kitchen IP",
        transport: "network_tcp",
        host: "10.0.0.77",
        port: 9100,
      }),
    );
  });

  it("omits the found-by line for a discovered device no agent name is known for", async () => {
    const { el } = await mountWithDiscovered([{ ...discovered[0]!, agentName: null }]);

    const row = text(el, "[data-test='discovered-row-a1:SN-1']")!;
    expect(row).toContain("EPSON TM-T20");
    expect(row).not.toContain(t("printers.discovered_found_by").replace("{agent}", "").trim());
  });

  it("adds the named printer when Enter is pressed in the name field", async () => {
    const { el, api } = await mountWithDiscovered(discovered);
    q(el, "[data-test='register-a1:SN-1']")!.click();
    await flush(el);

    q(el, "[data-test=discovered-name-SN-1]")!
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );

    await vi.waitFor(() =>
      expect(api.createPrinter).toHaveBeenCalledWith({
        name: "EPSON TM-T20",
        transport: "usb",
        localKey: "SN-1",
      }),
    );
  });

  it("ignores another device's Add while a registration is in flight", async () => {
    let release!: () => void;
    const create = vi.fn().mockReturnValueOnce(
      new Promise((resolve) => {
        release = () => resolve({ id: "p9" });
      }),
    );
    const { el, api } = await mountWithDiscovered([...discovered, ...discoveredNetwork], {
      createPrinter: create,
    });
    q(el, "[data-test='register-a1:SN-1']")!.click();
    await flush(el);
    q(el, "[data-test=confirm-add-printer]")!.click();
    await el.updateComplete;

    q(el, "[data-test='register-a1:10.0.0.77:9100']")!.click();
    await el.updateComplete;

    expect(q(el, "[data-test=discovered-name-SN-1]")).not.toBeNull();
    expect(q(el, "[data-test='discovered-name-10.0.0.77:9100']")).toBeNull();
    release();
    await vi.waitFor(() => expect(q(el, "[data-test=name-printer-modal]")).toBeNull());
    expect(api.createPrinter).toHaveBeenCalledOnce();
  });

  it("still reloads without an error when the name dialog was cancelled while its add was in flight", async () => {
    let release!: () => void;
    const create = vi.fn().mockReturnValueOnce(
      new Promise((resolve) => {
        release = () => resolve({ id: "p9" });
      }),
    );
    const { el, api } = await mountWithDiscovered(discovered, { createPrinter: create });
    q(el, "[data-test='register-a1:SN-1']")!.click();
    await flush(el);
    q(el, "[data-test=confirm-add-printer]")!.click();
    await el.updateComplete;
    await clickAndAwaitClose(el, "name-printer-modal", "cancel-printer-name");
    await vi.waitFor(() => expect(q(el, "[data-test=name-printer-modal]")).toBeNull());

    release();

    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(q(el, "[data-test=calibration-step-1]")?.checkVisibility()).toBe(true);
    expect(q(el, "[data-test=new-printer-modal] [role=alert]")).toBeNull();
    expect(await bottomOf(el, footerOf("edit-printer-modal"))).toBe("");
  });
});

describe("printers-screen printer editor edges", () => {
  beforeEach(() => {
    history.replaceState(null, "", "/");
  });

  it("keeps a late change from a closed details form out of the next printer's draft", async () => {
    history.replaceState(null, "", "/printers/view/printers/printer/p1");
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    const staleName = q(el, '[name="printer-detail-name"]')!;
    cancelDetailsEdit(el);
    await flush(el);
    history.pushState(null, "", "/printers/view/printers/printer/p3");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "New bar");
    await flush(el);

    staleName.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Leaked" }, bubbles: true, composed: true }),
    );
    saveDetailsEdit(el);

    await vi.waitFor(() =>
      expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p3", { name: "New bar" }),
    );
  });

  it("does nothing when Save from a closed details form is pressed", async () => {
    history.replaceState(null, "", "/printers/view/printers/printer/p1");
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "Kitchen 2");
    await flush(el);
    const staleSave = detailsEditButton(el, "save")!;
    cancelDetailsEdit(el);
    await flush(el);

    staleSave.click();
    await flush(el);

    expect(api.updatePrinter).not.toHaveBeenCalled();
    expect(q(el, "[role=alert]")).toBeNull();
  });

  it("refuses a port outside 1 to 65535", async () => {
    history.replaceState(null, "", "/printers/view/printers/printer/p1");
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-port"]', "70000");
    saveDetailsEdit(el);
    await flush(el);

    expect(api.updatePrinter).not.toHaveBeenCalled();
    expect((q(el, '[name="printer-detail-port"]') as unknown as { error: string }).error).toBe(
      t("printers.port_invalid"),
    );
  });

  it("refuses exponent notation in a network port on printer details", async () => {
    history.replaceState(null, "", "/printers/view/printers/printer/p1");
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-port"]', "1e2");
    await flush(el);
    saveDetailsEdit(el);
    await flush(el);

    expect(errorOf(el, '[name="printer-detail-port"]')).toBe(t("printers.port_invalid"));
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(true);
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it.each([
    ["usb", { ...printers[2]!, localKey: null }, "printers.device_required"],
    [
      "bluetooth",
      { ...printers[2]!, transport: "bluetooth", localKey: "  " },
      "printers.device_required",
    ],
    ["cloud_poll", { ...printers[1]!, pollId: null }, "printers.poll_required"],
  ] as const)(
    "refuses to calibrate a %s printer with no device identity",
    async (_transport, row, message) => {
      history.replaceState(null, "", `/printers/view/printers/printer/${row.id}`);
      const api = stubApi({
        listPrinters: vi.fn().mockResolvedValue([row as Printer]),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      q(el, "[data-test=calibrate-printer-details]")!.click();
      await flush(el);

      q(el, "[data-test=calibration-next]")!.click();
      await flush(el);

      expect(api.updatePrinter).not.toHaveBeenCalled();
      expect(await bottomOf(el, "[data-test=edit-printer-modal] wt-form-actions")).toBe(t(message));
      expect(q(el, "[data-test=calibration-step-2]")!.checkVisibility()).toBe(false);
      expect(isDisabled(el, "[data-test=calibration-next]")).toBe(false);
    },
  );

  it("fits the calibration window to its content as the step changes", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1280, 900);
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await openCalibration(el);
    const modal = q(el, "[data-test=edit-printer-modal]")!;
    expect(modal.getAttribute("size")).toBe("standard");
    const dialog = modal.shadowRoot!.querySelector("dialog")!;
    const knownSize = dialog.getBoundingClientRect().height;
    await openMeasurement(el);
    await expect.poll(() => dialog.getBoundingClientRect().height).toBeGreaterThan(knownSize);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect(q(el, "[data-test=calibration-step-2]")!.checkVisibility()).toBe(true);
    expect(dialog.getBoundingClientRect().height).toBeLessThan(knownSize);
  });

  it("refuses a sample receipt while the printer has no name", async () => {
    const api = stubApi({
      listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, name: "  " }]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openCalibration(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);

    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);

    expect(api.sampleReceipt).not.toHaveBeenCalled();
    expect(await bottomOf(el, footerOf("edit-printer-modal"))).toBe(t("form.name_required"));
  });

  it("prints one sample receipt when the button is pressed twice", async () => {
    let release!: () => void;
    const api = stubApi({
      sampleReceipt: vi.fn().mockReturnValueOnce(
        new Promise((resolve) => {
          release = () => resolve({ jobId: "j10" });
        }),
      ),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openCalibration(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    const sample = q(el, "[data-test=print-sample-receipt-p1]")!;

    sample.click();
    sample.click();
    release();

    await vi.waitFor(() => expect(api.listRecentJobs).toHaveBeenCalledTimes(2));
    expect(api.sampleReceipt).toHaveBeenCalledOnce();
  });

  it("shows a localized alert in the editor when a sample receipt is rejected", async () => {
    const api = stubApi({
      sampleReceipt: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openCalibration(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);

    q(el, "[data-test=print-sample-receipt-p1]")!.click();

    await vi.waitFor(async () =>
      expect(await bottomOf(el, footerOf("edit-printer-modal"))).toBe(
        codeMessage("printer.not_found"),
      ),
    );
    expect(topAlertOf(el, "edit-printer-modal")).toBeNull();
  });

  it("does not adopt a width ruler's result after its dialog was cancelled", async () => {
    let release!: () => void;
    const api = stubApi({
      testPrinterDrawer: vi.fn().mockResolvedValue({ jobId: "drawer-test" }),
      testPrint: vi.fn().mockReturnValueOnce(
        new Promise((resolve) => {
          release = () => resolve({ jobId: "j9", calibrationLocale: "es-ES" });
        }),
      ),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openCalibration(el);
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());

    release();
    await flush(el);

    expect(api.listRecentJobs).toHaveBeenCalledOnce();
  });

  it("saves only the paper width the ruler's answer changed, leaving resolution alone", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openCalibration(el);
    await chooseOption(el, "printer-ruler-number", "360");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=save-printer-p1]")!.click();
    await vi.waitFor(() =>
      expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", { paperWidth: "58mm" }),
    );
  });
});

describe("printers-screen pairing renewal and stale scan edges", () => {
  beforeEach(() => {
    history.replaceState(null, "", "/");
  });

  it("renews the hold through the screen's own client when it has no background client", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers();
    try {
      q(el, "[data-test=open-add-agent]")!.click();
      await vi.advanceTimersByTimeAsync(60_000 + SCAN_POLL_MS);
      await el.updateComplete;

      expect(api.renewPairingHold).toHaveBeenCalledWith("h1");
      expect(q(el, "[data-test=new-agent-modal] [role=alert]")).toBeNull();
      expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe("");
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("shows the lapsed notice and takes a new hold on Start again", async () => {
    const api = stubApi({
      renewPairingHold: vi.fn().mockRejectedValue({ code: "device.pairing_hold_lapsed" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers();
    try {
      q(el, "[data-test=open-add-agent]")!.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(q(el, "[data-test=hold-lapsed]")).toBeNull();
      await vi.advanceTimersByTimeAsync(60_000);
      await el.updateComplete;

      const notice = q(el, "[data-test=new-agent-modal] [data-test=hold-lapsed]")!;
      expect(notice.getAttribute("role")).toBe("status");
      expect(notice.textContent).toContain(t("pairing.hold_lapsed"));
      expect(text(el, "[data-test=hold-restart]")).toBe(t("pairing.hold_restart"));
      // The lapsed hold's deadline is no longer this dialog's to show.
      expect(q(el, "[data-test=pairing-until]")).toBeNull();
      // The lapse is told, not a failure: the form's bottom message stays empty.
      expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe("");
      // It never takes a new hold on its own.
      await vi.advanceTimersByTimeAsync(180_000);
      expect(api.takePairingHold).toHaveBeenCalledOnce();
      expect(api.renewPairingHold).toHaveBeenCalledOnce();

      q(el, "[data-test=hold-restart]")!.click();
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(api.takePairingHold).toHaveBeenCalledTimes(2);
      expect(q(el, "[data-test=hold-lapsed]")).toBeNull();
      expect(timeSentence(q(el, "[data-test=pairing-until]"))).toEqual({
        text: t("printers.pairing_closes"),
        at: "2026-09-08T10:20:00.000Z",
      });
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("stops renewing after the login ends, says why, and no longer shows the window's deadline", async () => {
    const api = stubApi({
      pairingMode: vi.fn().mockResolvedValue(OPEN),
      renewPairingHold: vi.fn().mockRejectedValue({ code: "management_session.expired" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers();
    try {
      q(el, "[data-test=open-add-agent]")!.click();
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(q(el, "[data-test=pairing-until]")).not.toBeNull();
      await vi.advanceTimersByTimeAsync(180_000);
      await el.updateComplete;

      expect(api.renewPairingHold).toHaveBeenCalledOnce();
      expect(q(el, "[data-test=pairing-until]")).toBeNull();
      expect(q(el, "[data-test=hold-restart]")).not.toBeNull();
      expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe(
        codeMessage("management_session.expired"),
      );
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("a failed take can be retried and its message survives Scan", async () => {
    const api = stubApi({
      takePairingHold: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue({ holdId: "h2", openUntil: OPEN.openUntil }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      q(el, "[data-test=open-add-agent]")!.click();
      await flush(el);
      const notice = q(el, "[data-test=new-agent-modal] [data-test=hold-lapsed]")!;
      expect(notice.textContent).toContain(t("pairing.hold_lapsed"));
      expect(q(el, "[data-test=hold-restart]")).not.toBeNull();
      expect(q(el, "[data-test=pairing-until]")).toBeNull();
      expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe(
        codeMessage("connection.failed"),
      );

      await vi.advanceTimersByTimeAsync(AGENT_SCAN_LISTEN_MS + SCAN_POLL_MS);
      await flush(el);
      const reads = vi.mocked(api.joinRequests).mock.calls.length;
      q(el, "[data-test=scan-agents]")!.click();
      await flush(el);
      expect(api.joinRequests).toHaveBeenCalledTimes(reads + 1);
      expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe(
        codeMessage("connection.failed"),
      );
      expect(q(el, "[data-test=hold-lapsed]")).not.toBeNull();

      q(el, "[data-test=hold-restart]")!.click();
      await flush(el);
      expect(api.takePairingHold).toHaveBeenCalledTimes(2);
      expect(q(el, "[data-test=hold-lapsed]")).toBeNull();
      expect(await bottomOf(el, footerOf("new-agent-modal"))).toBe("");
      expect(timeSentence(q(el, "[data-test=pairing-until]"))).toEqual({
        text: t("printers.pairing_closes"),
        at: "2026-09-08T10:20:00.000Z",
      });
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it.each([
    [
      "the window's read, when it lapses later than the taken hold",
      "2026-09-08T10:23:00.000Z",
      "10:23",
    ],
    ["the taken hold's, when the window's read is older", "2026-09-08T10:18:00.000Z", "10:20"],
  ])("shows the later deadline while the dialog holds the window: %s", async (_, read, shown) => {
    const api = stubApi({
      pairingMode: vi.fn().mockResolvedValue({ ...OPEN, openUntil: read }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-agent]")!.click();
    await flush(el);
    expect(timeSentence(q(el, "[data-test=pairing-until]"))).toEqual({
      text: t("printers.pairing_closes"),
      at: `2026-09-08T${shown}:00.000Z`,
    });
  });

  it("opens the window and shows its lapse time before the first pairing read has arrived", async () => {
    const api = stubApi({ pairingMode: vi.fn().mockReturnValue(new Promise(() => {})) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);

    q(el, "[data-test=open-add-agent]")!.click();

    await vi.waitFor(() =>
      expect(timeSentence(q(el, "[data-test=pairing-until]"))).toEqual({
        text: t("printers.pairing_closes"),
        at: "2026-09-08T10:20:00.000Z",
      }),
    );
    expect(q(el, "[data-test=pairing-refused]")).toBeNull();
  });

  it("does not start listening when Scan is pressed on an Add printer dialog that has closed", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    let staleScan: HTMLElement;
    try {
      await openDiscovery(el);
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS);
      await el.updateComplete;
      staleScan = q(el, "[data-test=scan-printers]")!;
    } finally {
      vi.useRealTimers();
    }
    await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
    const reads = vi.mocked(api.listDiscoveredPrinters).mock.calls.length;

    staleScan.click();
    await vi.waitFor(() => expect(api.startPrinterDiscovery).toHaveBeenCalledTimes(2));
    await flush(el);

    expect(api.listDiscoveredPrinters).toHaveBeenCalledTimes(reads);
  });
});

describe("printers-screen field errors and request refusals", () => {
  async function mounted(overrides: Partial<DashboardApi> = {}) {
    const api = stubApi(overrides);
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    return { el, api };
  }
  const agentActions = "[data-test=edit-agent-modal] wt-form-actions";
  const nameActions = "[data-test=name-printer-modal] wt-form-actions";
  const probeActions = "[data-test=probe-actions]";

  it("says nothing about an agent name before the first Save, and Save works", async () => {
    const { el } = await mounted();
    q(el, "[data-test=edit-agent-a1]")!.click();
    await flush(el);
    typeField(el, "[data-test=edit-agent-name]", " ");
    await flush(el);
    expect(errorOf(el, "[data-test=edit-agent-name]")).toBe("");
    expect(await bottomOf(el, agentActions)).toBe("");
    expect(isDisabled(el, "[data-test=save-agent]")).toBe(false);
  });

  it("on an invalid agent Save focuses the name, disables Save and re-checks every change", async () => {
    const { el, api } = await mounted();
    q(el, "[data-test=edit-agent-a1]")!.click();
    await flush(el);
    typeField(el, "[data-test=edit-agent-name]", "");
    q(el, "[data-test=save-agent]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(inputFocused(el, "[data-test=edit-agent-name]")).toBe(true));
    expect(errorOf(el, "[data-test=edit-agent-name]")).toBe(EMPTY_REQUIRED);
    expect(await bottomOf(el, agentActions)).toBe("");
    expect(isDisabled(el, "[data-test=save-agent]")).toBe(true);

    typeField(el, "[data-test=edit-agent-name]", "Kitchen box");
    await flush(el);
    expect(errorOf(el, "[data-test=edit-agent-name]")).toBe("");
    expect(await bottomOf(el, agentActions)).toBe("");
    expect(isDisabled(el, "[data-test=save-agent]")).toBe(false);

    typeField(el, "[data-test=edit-agent-name]", " ");
    await flush(el);
    expect(errorOf(el, "[data-test=edit-agent-name]")).toBe(EMPTY_REQUIRED);
    expect(isDisabled(el, "[data-test=save-agent]")).toBe(true);
    expect(api.updateAgent).not.toHaveBeenCalled();
  });

  it("leaves the agent's Save working after a refusal that names no field", async () => {
    const { el, api } = await mounted({
      updateAgent: vi.fn().mockRejectedValue({ code: "agent.not_found" }),
    });
    q(el, "[data-test=edit-agent-a1]")!.click();
    await flush(el);
    typeField(el, "[data-test=edit-agent-name]", "Kitchen box");
    await flush(el);
    q(el, "[data-test=save-agent]")!.click();
    await flush(el);
    expect(isDisabled(el, "[data-test=save-agent]")).toBe(false);
    q(el, "[data-test=save-agent]")!.click();
    await flush(el);
    expect(api.updateAgent).toHaveBeenCalledTimes(2);
  });

  it("keeps the agent request refusal alongside an inline name error", async () => {
    const { el } = await mounted({
      updateAgent: vi.fn().mockRejectedValue({ code: "agent.not_found" }),
    });
    q(el, "[data-test=edit-agent-a1]")!.click();
    await flush(el);
    typeField(el, "[data-test=edit-agent-name]", "Kitchen box");
    await flush(el);
    q(el, "[data-test=save-agent]")!.click();
    await flush(el);
    expect(await bottomOf(el, agentActions)).toBe(codeMessage("agent.not_found"));
    typeField(el, "[data-test=edit-agent-name]", " ");
    await flush(el);
    expect(await bottomOf(el, agentActions)).toBe(codeMessage("agent.not_found"));
    expect(errorOf(el, "[data-test=edit-agent-name]")).toBe(EMPTY_REQUIRED);
    expect(isDisabled(el, "[data-test=save-agent]")).toBe(true);
  });

  it("starts the agent form again when it is reopened", async () => {
    const { el } = await mounted();
    q(el, "[data-test=edit-agent-a1]")!.click();
    await flush(el);
    typeField(el, "[data-test=edit-agent-name]", "");
    q(el, "[data-test=save-agent]")!.click();
    await flush(el);
    await clickAndAwaitClose(el, "edit-agent-modal", "cancel-edit-agent");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-agent-modal]")).toBeNull());
    q(el, "[data-test=edit-agent-a1]")!.click();
    await flush(el);
    typeField(el, "[data-test=edit-agent-name]", "");
    await flush(el);
    expect(errorOf(el, "[data-test=edit-agent-name]")).toBe("");
    expect(await bottomOf(el, agentActions)).toBe("");
    expect(isDisabled(el, "[data-test=save-agent]")).toBe(false);
  });

  it("marks an empty detail name on Save and keeps Save disabled until corrected", async () => {
    const { el } = await mounted();
    await openPrinterDetails(el, "p1");
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "");
    await flush(el);
    expect(errorOf(el, '[name="printer-detail-name"]')).toBe("");
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(false);
    saveDetailsEdit(el);
    await flush(el);
    expect(errorOf(el, '[name="printer-detail-name"]')).toBe(EMPTY_REQUIRED);
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(true);
    await flush(el);
    typeField(el, '[name="printer-detail-port"]', "70000");
    await flush(el);
    expect(errorOf(el, '[name="printer-detail-port"]')).not.toBe("");
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(true);
  });

  it("re-checks connection fields after an invalid Save and allows Save when both are valid", async () => {
    const { el, api } = await mounted();
    await openPrinterDetails(el, "p1");
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-host"]', "");
    typeField(el, '[name="printer-detail-port"]', "70000");
    await flush(el);
    expect(errorOf(el, '[name="printer-detail-host"]')).toBe("");
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(false);
    saveDetailsEdit(el);
    await flush(el);
    expect(errorOf(el, '[name="printer-detail-host"]')).toBe(EMPTY_REQUIRED);
    expect(await detailsBottom(el)).toBe("");
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(true);

    typeField(el, '[name="printer-detail-host"]', "10.0.0.9");
    await flush(el);
    expect(errorOf(el, '[name="printer-detail-host"]')).toBe("");
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(true);

    typeField(el, '[name="printer-detail-port"]', "9101");
    await flush(el);
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(false);
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("leaves the details Save working after a refusal that names no field", async () => {
    history.replaceState(null, "", "/printers/view/printers/printer/p1");
    const { el, api } = await mounted({
      updatePrinter: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "Kitchen 2");
    saveDetailsEdit(el);
    await flush(el);
    expect(await detailsBottom(el)).toBe(codeMessage("printer.not_found"));
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(false);
    saveDetailsEdit(el);
    await flush(el);
    expect(api.updatePrinter).toHaveBeenNthCalledWith(1, "p1", { name: "Kitchen 2" });
    expect(api.updatePrinter).toHaveBeenNthCalledWith(2, "p1", { name: "Kitchen 2" });
  });

  it("starts the details form afresh when it is reopened", async () => {
    history.replaceState(null, "", "/printers/view/printers/printer/p1");
    const { el } = await mountSharedPrinter(stubApi());
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', " ");
    await flush(el);
    expect(errorOf(el, '[name="printer-detail-name"]')).toBe("");
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(false);
    saveDetailsEdit(el);
    await flush(el);
    expect(errorOf(el, '[name="printer-detail-name"]')).toBe(EMPTY_REQUIRED);
    cancelDetailsEdit(el);
    await flush(el);
    await flush(el);
    expect(q(el, '[name="printer-detail-name"]')).toBeNull();

    openDetailsEdit(el);
    await flush(el);
    expect((q(el, '[name="printer-detail-name"]') as import("@waitron/ui").WtInput).value).toBe(
      "Kitchen",
    );
    expect(errorOf(el, '[name="printer-detail-name"]')).toBe("");
    expect(await detailsBottom(el)).toBe("");
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(true);
    typeField(el, '[name="printer-detail-name"]', "Kitchen 2");
    await flush(el);
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(false);
  });

  it("focuses an empty discovered printer name on Add and waits for a correction", async () => {
    const { el } = await mounted({
      listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
    });
    await openDiscovery(el);
    q(el, '[data-test="register-a1:SN-1"]')!.click();
    await flush(el);
    const name = '[data-test="discovered-name-SN-1"]';
    expect(errorOf(el, name)).toBe("");
    expect(isDisabled(el, '[data-test="confirm-add-printer"]')).toBe(false);
    typeField(el, name, "");
    await flush(el);
    expect(errorOf(el, name)).toBe("");
    expect(isDisabled(el, '[data-test="confirm-add-printer"]')).toBe(false);
    q(el, name)!.shadowRoot!.querySelector("input")!.blur();
    q(el, '[data-test="confirm-add-printer"]')!.click();
    await expect.poll(() => inputFocused(el, name)).toBe(true);
    expect(isDisabled(el, '[data-test="confirm-add-printer"]')).toBe(true);
    expect(errorOf(el, name)).toBe(EMPTY_REQUIRED);
    expect(await bottomOf(el, nameActions)).toBe("");
    typeField(el, name, "Kitchen");
    await flush(el);
    expect(errorOf(el, name)).toBe("");
    expect(await bottomOf(el, nameActions)).toBe("");
    expect(isDisabled(el, '[data-test="confirm-add-printer"]')).toBe(false);
  });

  it("says nothing about the address check before it is pressed, and Check address works", async () => {
    const { el } = await mounted();
    await openDiscovery(el);
    typeField(el, "[data-test=probe-port]", "70000");
    await flush(el);
    expect(errorOf(el, "[data-test=probe-port]")).toBe("");
    expect(probeMessage(el)).toBe("");
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(false);
  });

  it("focuses the first invalid address field and re-checks every change until Check address works again", async () => {
    const { el } = await mounted();
    await openDiscovery(el);
    q(el, "[data-test=probe-panel]")!.shadowRoot!.querySelector("button")!.click();
    typeField(el, "[data-test=probe-port]", "70000");
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(inputFocused(el, "[data-test=probe-host]")).toBe(true));

    typeField(el, "[data-test=probe-host]", "10.0.0.50");
    await flush(el);
    expect(errorOf(el, "[data-test=probe-host]")).toBe("");
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(true);

    typeField(el, "[data-test=probe-port]", "9100");
    await flush(el);
    expect(probeMessage(el)).toBe("");
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(false);

    typeField(el, "[data-test=probe-port]", "");
    await flush(el);
    expect(errorOf(el, "[data-test=probe-port]")).toBe(EMPTY_REQUIRED);
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(true);

    typeField(el, "[data-test=probe-port]", "9100");
    typeField(el, "[data-test=probe-host]", " ");
    await flush(el);
    expect(errorOf(el, "[data-test=probe-host]")).toBe(EMPTY_REQUIRED);
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(true);
  });

  it("blocks pasted non-IP addresses after Check address and accepts plain IPv4 and IPv6", async () => {
    const probe = vi.fn().mockRejectedValue({ code: "printer.probe_busy" });
    const { el } = await mounted({ probePrinterAddress: probe });
    await openDiscovery(el);
    q(el, "[data-test=probe-panel]")!.shadowRoot!.querySelector("button")!.click();
    const address = "[data-test=probe-host]";
    const check = "[data-test=probe-printer]";
    typeField(el, address, "https://10.0.0.50:9100/");
    await flush(el);
    expect(errorOf(el, address)).toBe("");
    expect(isDisabled(el, check)).toBe(false);
    q(el, check)!.click();
    await flush(el);
    expect(errorOf(el, address)).toBe(t("printers.probe_host_invalid"));
    expect(probeMessage(el)).toBe("");
    expect(isDisabled(el, check)).toBe(true);
    expect(probe).not.toHaveBeenCalled();

    for (const value of [
      "printer.local",
      "127.1",
      "01.2.3.4",
      "[2001:db8::1]",
      "fe80::1%en0",
      "::1]/[::2",
    ]) {
      typeField(el, address, value);
      await flush(el);
      expect(isDisabled(el, check), value).toBe(true);
    }
    for (const host of ["10.0.0.50", "2001:db8::1"]) {
      typeField(el, address, host);
      await flush(el);
      expect(errorOf(el, address)).toBe("");
      expect(isDisabled(el, check)).toBe(false);
      q(el, check)!.click();
      await flush(el);
      expect(probe).toHaveBeenLastCalledWith({ host, port: 9100 });
    }
  });

  it("keeps a refused address, with Check address working, until that field changes, focusing it when the refusal arrives", async () => {
    const { el } = await mounted({
      probePrinterAddress: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", params: { field: "host" } }),
    });
    await openDiscovery(el);
    q(el, "[data-test=probe-panel]")!.shadowRoot!.querySelector("button")!.click();
    typeField(el, "[data-test=probe-host]", "10.0.0.49");
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(inputFocused(el, "[data-test=probe-host]")).toBe(true));
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(false);

    typeField(el, "[data-test=probe-port]", "9101");
    await flush(el);
    expect(errorOf(el, "[data-test=probe-host]")).toBe(t("printers.probe_host_invalid"));
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(false);

    typeField(el, "[data-test=probe-host]", "10.0.0.50");
    await flush(el);
    expect(errorOf(el, "[data-test=probe-host]")).toBe("");
    expect(probeMessage(el)).toBe("");
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(false);
  });

  it("leaves Check address working after a refusal that names no field", async () => {
    const probe = vi.fn().mockRejectedValue({ code: "printer.probe_busy" });
    const { el } = await mounted({ probePrinterAddress: probe });
    await openDiscovery(el);
    typeField(el, "[data-test=probe-host]", "10.0.0.50");
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    expect(errorOf(el, "[data-test=probe-host]")).toBe("");
    expect(probeMessage(el)).toBe(codeMessage("printer.probe_busy"));
    expect(await bottomOf(el, footerOf("new-printer-modal"))).toBe("");
    expect(topAlertOf(el, "new-printer-modal")).toBeNull();
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(false);
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it.each([1280, 390])(
    "puts the address check's refusal on its own line at the panel's left edge, between the fields and Check address (%ipx)",
    async (width) => {
      const before = currentLocale();
      setLocale("es-ES");
      await page.viewport(width, 900);
      try {
        const { el } = await mounted({
          probePrinterAddress: vi.fn().mockRejectedValue({ code: "printer.probe_busy" }),
        });
        await openDiscovery(el);
        (q(el, "[data-test=probe-panel]") as HTMLElementTagNameMap["wt-disclosure"]).open = true;
        typeField(el, "[data-test=probe-host]", "10.0.0.50");
        q(el, "[data-test=probe-printer]")!.click();
        await flush(el);
        expect(probeMessage(el)).toBe(codeMessage("printer.probe_busy"));
        const message = q(el, probeActions)!.shadowRoot!.querySelector("[data-error]")!;
        const row = q(el, probeActions)!.parentElement!.getBoundingClientRect();
        const port = q(el, "[data-test=probe-port]")!.getBoundingClientRect();
        const button = q(el, "[data-test=probe-printer]")!.getBoundingClientRect();
        const box = message.getBoundingClientRect();
        expect(box.top).toBeGreaterThanOrEqual(port.bottom);
        expect(box.bottom).toBeLessThanOrEqual(button.top);
        expect(box.left).toBeCloseTo(row.left, 0);
        expect(box.right).toBeCloseTo(row.right, 0);
        expect(getComputedStyle(message).textAlign).toBe("start");
        expect(button.right).toBeCloseTo(row.right, 0);
      } finally {
        setLocale(before);
        await page.viewport(1280, 900);
      }
    },
  );

  it("starts the address check again when Add printer is reopened", async () => {
    const { el } = await mounted();
    await openDiscovery(el);
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
    await openDiscovery(el);
    typeField(el, "[data-test=probe-host]", " ");
    await flush(el);
    expect(errorOf(el, "[data-test=probe-host]")).toBe("");
    expect(probeMessage(el)).toBe("");
    expect(isDisabled(el, "[data-test=probe-printer]")).toBe(false);
  });
});

describe("printers-screen Bluetooth pairing", () => {
  const ADDRESS = "00:11:22:33:44:55";
  const OTHER = "66:77:88:99:AA:BB";
  const PIN = "8472";
  const barPrinter: DiscoveredPrinter = {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "bluetooth",
    localKey: ADDRESS,
    name: "Bar printer",
    printerLike: true,
    seenNow: true,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2023-11-14T22:13:20.000Z",
  };
  const headphones: DiscoveredPrinter = {
    ...barPrinter,
    localKey: OTHER,
    name: "Headphones",
    printerLike: undefined,
  };
  const btPrinter = (id: string, localKey: string, active: boolean): Printer => ({
    ...printers[2]!,
    id,
    name: `BT ${id}`,
    transport: "bluetooth",
    localKey,
    active,
  });
  /** How long the server says it keeps a pending command, in the 202 and on discovered rows. */
  const EXPIRES_MS = 120_000;
  const pendingCommand = (kind: "pair" | "forget", address = ADDRESS) => ({
    id: `${kind}-1`,
    kind,
    address,
    state: "pending" as const,
    expiresInMs: EXPIRES_MS,
  });
  const finishedCommand = (
    kind: "pair" | "forget",
    state: "succeeded" | "failed",
    extra: { id?: string; error?: string; reason?: BluetoothFailureReason } = {},
  ) => ({ id: `${kind}-1`, kind, address: ADDRESS, state, ...extra });
  const sel = (test: string) => `[data-test="${test}"]`;

  /** Ends a notice as its own timer would; `wt-notice.test.ts` holds the timing. */
  async function fadeNotice(el: PrintersScreen, test: string): Promise<void> {
    q(el, sel(test))!.dispatchEvent(
      new CustomEvent("wt-notice-gone", { bubbles: true, composed: true, detail: {} }),
    );
    await flush(el);
  }

  /** The data-test of every button in the table cell holding `test`, so a control added beside a
   * notice shows up whatever it is called. */
  const cellButtons = (el: PrintersScreen, test: string) =>
    [...q(el, sel(test))!.closest("td")!.querySelectorAll<HTMLElement>("wt-button")].map(
      (button) => button.dataset.test,
    );

  async function mountPairing(
    devices: DiscoveredPrinter[],
    overrides: Partial<DashboardApi> = {},
  ): Promise<{ el: PrintersScreen; api: DashboardApi }> {
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue(devices),
      pairBluetooth: vi.fn().mockResolvedValue({ command: pendingCommand("pair") }),
      ...overrides,
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    return { el, api };
  }

  async function openPair(el: PrintersScreen, address = ADDRESS): Promise<void> {
    q(el, sel(`pair-a1:${address}`))!.click();
    await flush(el);
  }

  const pinField = (el: PrintersScreen) =>
    q(el, sel("bluetooth-pin")) as HTMLElement & {
      value: string;
      error: string;
      required: boolean;
    };

  it("breaks a Bluetooth address only between its groups, at any width the details are given", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(390, 844);
    try {
      const { el } = await mountPairing([barPrinter, { ...barPrinter, localKey: OTHER }]);
      await openDiscovery(el);
      const address = q(el, sel(`discovered-row-a1:${ADDRESS}`))!.querySelector<HTMLElement>(
        "[part~=bluetooth-address]",
      )!;
      const lineEnds = (): string[] => {
        const chars: { ch: string; top: number }[] = [];
        const walker = document.createTreeWalker(address, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const value = node.textContent ?? "";
          for (let i = 0; i < value.length; i++) {
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            chars.push({ ch: value[i]!, top: Math.round(range.getBoundingClientRect().top) });
          }
        }
        expect(chars.map(({ ch }) => ch).join("")).toBe(ADDRESS);
        return chars
          .filter((c, i) => i < chars.length - 1 && chars[i + 1]!.top > c.top)
          .map(({ ch }) => ch);
      };
      // Where a line ends depends on the font, so every width a phone could leave is tried.
      let wrapped = 0;
      for (let px = 30; px <= 150; px++) {
        address.style.width = `${px}px`;
        const ends = lineEnds();
        if (ends.length > 0) wrapped++;
        expect(ends, `at ${px}px`).toEqual(ends.map(() => ":"));
      }
      expect(wrapped).toBeGreaterThan(0);
    } finally {
      await page.viewport(width, height);
    }
  });

  it.each([
    ["en-GB", false, "Pair and add"],
    ["en-GB", true, "Pair"],
    ["es-ES", false, "Emparejar y añadir"],
    ["es-ES", true, "Emparejar"],
  ] as const)(
    "names the printer to a screen reader on its pairing button (%s, already added: %s)",
    async (locale, isAdded, words) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountPairing(
          [{ ...barPrinter, ...(isAdded ? { alreadyRegistered: true, printerId: "p9" } : {}) }],
          { listPrinters: vi.fn().mockResolvedValue([btPrinter("p9", ADDRESS, true)]) },
        );
        await openDiscovery(el);
        expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(words);
        expect(q(el, sel(`pair-a1:${ADDRESS}`))!.getAttribute("aria-label")).toBe(
          `${words} Bar printer`,
        );
      } finally {
        setLocale(before);
      }
    },
  );

  it("names each discovered row by its agent too, so the same device seen by two agents acts on the row pressed", async () => {
    const onBar: DiscoveredPrinter = {
      ...barPrinter,
      agentId: "a2",
      agentName: "Bar agent",
    };
    const { el, api } = await mountPairing([barPrinter, onBar]);
    await openDiscovery(el);
    expect(text(el, sel(`discovered-row-a1:${ADDRESS}`))).toContain("Kitchen agent");
    expect(text(el, sel(`discovered-row-a2:${ADDRESS}`))).toContain("Bar agent");
    q(el, sel(`pair-a2:${ADDRESS}`))!.click();
    await flush(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(api.pairBluetooth).toHaveBeenCalledExactlyOnceWith("a2", ADDRESS, PIN);
  });

  it("offers Pair and add, not Add, for an unpaired printer-like device, and Add for a paired one", async () => {
    const paired: DiscoveredPrinter = { ...barPrinter, localKey: OTHER, paired: true };
    const { el } = await mountPairing([barPrinter, paired]);
    await openDiscovery(el);
    expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pair"));
    expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
    expect(text(el, sel(`register-a1:${OTHER}`))).toBe(t("action.add"));
    expect(q(el, sel(`pair-a1:${OTHER}`))).toBeNull();
    // Pressing Pair and add asks for the PIN first; no naming form until the pairing succeeds.
    expect(text(el, sel("bluetooth-note"))).toBe(t("printers.bluetooth_pair_note"));
    await openPair(el);
    expect(q(el, sel("name-printer-modal"))).toBeNull();
  });

  it("shows the one-line pairing note only while a Bluetooth printer is listed", async () => {
    const hidden = await mountPairing([headphones]);
    await openDiscovery(hidden.el);
    expect(q(hidden.el, sel("bluetooth-note"))).toBeNull();
    q(hidden.el, sel("show-all-bluetooth"))!.click();
    await flush(hidden.el);
    expect(text(hidden.el, sel("bluetooth-note"))).toBe(t("printers.bluetooth_pair_note"));
    hidden.el.remove();
    const { el } = await mountPairing([barPrinter]);
    await openDiscovery(el);
    expect(text(el, sel("bluetooth-note"))).toBe(t("printers.bluetooth_pair_note"));
  });

  it("says nothing about Bluetooth when no Bluetooth device was found", async () => {
    const { el } = await mountPairing(discovered);
    await openDiscovery(el);
    expect(q(el, sel("bluetooth-note"))).toBeNull();
    expect(q(el, sel("show-all-bluetooth"))).toBeNull();
  });

  describe("says why an agent cannot look for Bluetooth printers", () => {
    const reasonKey = {
      no_controller: "printers.bluetooth_unavailable.no_controller",
      bluez_not_answering: "printers.bluetooth_unavailable.not_enabled",
      failed: "printers.bluetooth_unavailable.failed",
      dbus_unreachable: "printers.bluetooth_unavailable.dbus_unreachable",
    } as const satisfies Record<string, StringKey>;
    const mountWithAgents = (rows: PrintAgentRow[]) =>
      mountPairing(discovered, { listAgents: vi.fn().mockResolvedValue(rows) });
    const unavailableLines = (el: PrintersScreen) =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-test^=bluetooth-unavailable-]")].map(
        (line) => [line.dataset.test, line.textContent!.trim()],
      );

    for (const [reason, key] of Object.entries(reasonKey)) {
      it(`names the agent and why for ${reason}, under the searching line`, async () => {
        const { el } = await mountWithAgents([
          { ...agents[0]!, bluetooth: reason as keyof typeof reasonKey },
        ]);
        await openDiscovery(el);
        expect(unavailableLines(el)).toEqual([
          [
            "bluetooth-unavailable-a1",
            fill("printers.bluetooth_unavailable", { agent: "Kitchen agent", reason: t(key) }),
          ],
        ]);
        const modal = q(el, "[data-test=new-printer-modal]")!;
        const dialog = modal.shadowRoot!.querySelector("dialog")!;
        expect(dialog.querySelector("[part=description]")).toBeNull();
        expect(modal.querySelector("p.hint")?.getAttribute("data-test")).toBe(
          "bluetooth-unavailable-a1",
        );
      });
    }

    it("gives a reason this dashboard does not know the not-enabled wording", async () => {
      const { el } = await mountWithAgents([
        { ...agents[0]!, bluetooth: "adapter_on_fire" as PrintAgentRow["bluetooth"] },
      ]);
      await openDiscovery(el);
      expect(unavailableLines(el)).toEqual([
        [
          "bluetooth-unavailable-a1",
          fill("printers.bluetooth_unavailable", {
            agent: "Kitchen agent",
            reason: t("printers.bluetooth_unavailable.not_enabled"),
          }),
        ],
      ]);
    });

    it("says nothing for an agent that can use Bluetooth, one with no recent report, or an inactive one", async () => {
      const { el } = await mountWithAgents([
        { ...agents[0]!, id: "a1", bluetooth: "available" },
        { ...agents[0]!, id: "a3", bluetooth: null },
        { ...agents[1]!, id: "a2", active: false, bluetooth: "no_controller" },
      ]);
      await openDiscovery(el);
      expect(unavailableLines(el)).toEqual([]);
    });

    it("says nothing for an active agent whose row has no Bluetooth field at all", async () => {
      const withoutField: Partial<PrintAgentRow> = { ...agents[0]! };
      delete withoutField.bluetooth;
      const { el } = await mountWithAgents([withoutField as PrintAgentRow]);
      await openDiscovery(el);
      expect(unavailableLines(el)).toEqual([]);
    });

    it("gives each active agent its own line", async () => {
      const { el } = await mountWithAgents([
        { ...agents[0]!, bluetooth: "dbus_unreachable" },
        { ...agents[1]!, active: true, bluetooth: "no_controller" },
      ]);
      await openDiscovery(el);
      expect(unavailableLines(el)).toEqual([
        [
          "bluetooth-unavailable-a1",
          fill("printers.bluetooth_unavailable", {
            agent: "Kitchen agent",
            reason: t("printers.bluetooth_unavailable.dbus_unreachable"),
          }),
        ],
        [
          "bluetooth-unavailable-a2",
          fill("printers.bluetooth_unavailable", {
            agent: "Bar agent",
            reason: t("printers.bluetooth_unavailable.no_controller"),
          }),
        ],
      ]);
    });

    it("uses the owner's words in both languages", () => {
      expect(en["printers.bluetooth_unavailable"]).toBe("{agent}: {reason}");
      expect(es["printers.bluetooth_unavailable"]).toBe("{agent}: {reason}");
      expect(en["printers.bluetooth_unavailable.no_controller"]).toBe(
        "No Bluetooth adapter found.",
      );
      expect(es["printers.bluetooth_unavailable.no_controller"]).toBe(
        "No se ha encontrado ningún adaptador Bluetooth.",
      );
      expect(en["printers.bluetooth_unavailable.not_enabled"]).toBe("Bluetooth not enabled.");
      expect(es["printers.bluetooth_unavailable.not_enabled"]).toBe("Bluetooth no activado.");
    });
  });

  it("asks for the PIN, checks it beside the field, then pairs through the named agent", async () => {
    const { el, api } = await mountPairing([barPrinter]);
    await openDiscovery(el);
    await openPair(el);
    const modal = sel("pair-printer-modal");
    expect(q(el, modal)).not.toBeNull();
    expect(pinField(el).getAttribute("name")).toBe("pin");
    expect(pinField(el).required).toBe(true);
    expect(text(el, `${modal} .hint`)).toContain("Bar printer");
    expect((pinField(el) as unknown as { hint: string }).hint).toBe(
      t("printers.bluetooth_pin_hint"),
    );
    // Silent until the first submission.
    expect(pinField(el).error).toBe("");
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe("");

    typeField(el, sel("bluetooth-pin"), "12 34");
    await flush(el);
    expect(pinField(el).error).toBe("");
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(api.pairBluetooth).not.toHaveBeenCalled();
    expect(pinField(el).error).toBe(t("printers.bluetooth_pin_invalid"));
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe("");
    expect(isDisabled(el, sel("confirm-pair"))).toBe(true);
    expect(inputFocused(el, sel("bluetooth-pin"))).toBe(true);

    for (const bad of ["12 34", "12345678901234567", "ñ123"]) {
      typeField(el, sel("bluetooth-pin"), bad);
      await flush(el);
      expect(pinField(el).error).toBe(t("printers.bluetooth_pin_invalid"));
    }
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    expect(pinField(el).error).toBe("");
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe("");
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);

    pinField(el)
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await vi.waitFor(() => expect(q(el, modal)).toBeNull());
    expect(api.pairBluetooth).toHaveBeenCalledExactlyOnceWith("a1", ADDRESS, PIN);
    expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pairing"));
    // Pending: a second Pair waits for the outcome.
    expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(true);
    expect(api.createPrinter).not.toHaveBeenCalled();
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("shows a refusal naming the PIN under the field and one naming no field above the action, never disabling Pair", async () => {
    const pair = vi
      .fn()
      .mockRejectedValueOnce({ code: "management.request_invalid", params: { field: "pin" } })
      .mockRejectedValueOnce({
        code: "printer.bluetooth_not_discovered",
        params: { address: ADDRESS },
      });
    const { el } = await mountPairing([barPrinter], { pairBluetooth: pair });
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(pinField(el).error).toBe(t("printers.bluetooth_pin_invalid"));
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe("");
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
    expect(inputFocused(el, sel("bluetooth-pin"))).toBe(true);

    typeField(el, sel("bluetooth-pin"), "0000");
    await flush(el);
    expect(pinField(el).error).toBe("");
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(pinField(el).error).toBe("");
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe(
      codeMessage("printer.bluetooth_not_discovered"),
    );
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
    expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
  });

  it("shows the running action and expiry when another Bluetooth operation refuses Pair", async () => {
    const { el } = await mountPairing([barPrinter], {
      pairBluetooth: vi.fn().mockRejectedValue({
        code: "printer.bluetooth_command_busy",
        params: { kind: "forget", seconds: 87 },
      }),
    });
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    const message = await bottomOf(el, footerOf("pair-printer-modal"));
    expect(message).toBe(
      "La desvinculación sigue en curso. La solicitud vence en unos 87 segundos.",
    );
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
  });

  it("never keeps the PIN once the dialog closes", async () => {
    let answer!: (value: unknown) => void;
    const pair = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountPairing([barPrinter], { pairBluetooth: pair });
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
    await vi.waitFor(() => expect(q(el, sel("pair-printer-modal"))).toBeNull());
    await openPair(el);
    expect(pinField(el).value).toBe("");
    expect(pinField(el).error).toBe("");

    // Cancelled while its request is out: the command was sent, so its status still shows.
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(pair).toHaveBeenCalledOnce();
    await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
    await vi.waitFor(() => expect(q(el, sel("pair-printer-modal"))).toBeNull());
    answer({ command: pendingCommand("pair") });
    await flush(el);
    expect(q(el, sel("pair-printer-modal"))).toBeNull();
    expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pairing"));
    expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(true); // Pair waits while pending
  });

  it("ignores a refusal that arrives after its dialog closed", async () => {
    let refuse!: (error: unknown) => void;
    const pair = vi.fn().mockImplementation(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    const { el } = await mountPairing([barPrinter], { pairBluetooth: pair });
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
    await vi.waitFor(() => expect(q(el, sel("pair-printer-modal"))).toBeNull());
    await openPair(el);
    refuse({ code: "management.request_invalid", params: { field: "pin" } });
    await flush(el);
    expect(pinField(el).error).toBe("");
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe("");
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
    expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
  });

  it("tracks no pairing whose Add printer dialog closed before the request answered", async () => {
    let answer!: (value: unknown) => void;
    const pair = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountPairing([barPrinter], { pairBluetooth: pair });
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
    await vi.waitFor(() => expect(q(el, sel("pair-printer-modal"))).toBeNull());
    await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
    answer({ command: pendingCommand("pair") });
    await flush(el);
    await openDiscovery(el);
    expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
    expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
  });

  it("shows no error for a status read that fails after Add printer closed", async () => {
    let fail!: (error: unknown) => void;
    const passive = vi
      .fn()
      .mockResolvedValueOnce([barPrinter])
      .mockImplementation(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          }),
      );
    const { el } = await mountPairing([barPrinter], {
      background: stubApi({ listDiscoveredPrinters: passive }),
    });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      // Let the scan's listen end, so only the status poll is reading.
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
      await openPair(el);
      typeField(el, sel("bluetooth-pin"), PIN);
      await flush(el);
      q(el, sel("confirm-pair"))!.click();
      await flush(el);
      const reads = passive.mock.calls.length;
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(passive).toHaveBeenCalledTimes(reads + 1);
      await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
      await flush(el);
      await flush(el);
      fail({ code: "connection.failed" });
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([]);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 3);
      expect(passive).toHaveBeenCalledTimes(reads + 1);
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("shows pairing success and offers Add on the now-paired device's row", async () => {
    const background = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([
        {
          ...barPrinter,
          paired: true,
          bluetoothCommand: finishedCommand("pair", "succeeded"),
        },
      ]),
    });
    const { el } = await mountPairing([barPrinter], { background });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await openPair(el);
      typeField(el, sel("bluetooth-pin"), PIN);
      await flush(el);
      q(el, sel("confirm-pair"))!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_paired"),
      );
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("shows the general sentence for a failed pairing that sent no code, with no Dismiss, until the next pairing", async () => {
    const background = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([
        {
          ...barPrinter,
          bluetoothCommand: finishedCommand("pair", "failed", { error: "Authentication Failed" }),
        },
      ]),
    });
    const { el } = await mountPairing([barPrinter], { background });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await openPair(el);
      typeField(el, sel("bluetooth-pin"), PIN);
      await flush(el);
      q(el, sel("confirm-pair"))!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        codeMessage("server.internal"),
      );
      expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
      expect(cellButtons(el, `discovered-command-a1:${ADDRESS}`)).toEqual([`pair-a1:${ADDRESS}`]);
      const notice = q(el, sel(`discovered-command-a1:${ADDRESS}`)) as HTMLElement & {
        duration: number;
      };
      expect(notice.tagName).toBe("WT-NOTICE");
      expect(notice.duration).toBe(0);
      await vi.advanceTimersByTimeAsync(EXPIRES_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        codeMessage("server.internal"),
      );
      await submitPair(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_pairing"),
      );
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it.each([
    ["en-GB", "wrong_pin", "Pairing failed: the PIN is not correct"],
    ["es-ES", "wrong_pin", "No se pudo emparejar: el PIN no es correcto"],
    ["en-GB", "pairing_refused", "The printer refused to pair. It may still remember another box."],
    [
      "es-ES",
      "pairing_refused",
      "La impresora rechazó el emparejamiento. Puede que aún recuerde otro servidor.",
    ],
    ...(["from_a_newer_agent" as BluetoothFailureReason, undefined] as const).flatMap((reason) => [
      ["en-GB", reason, "Request unsuccessful, please try again."] as const,
      ["es-ES", reason, "No se pudo completar la solicitud. Inténtalo de nuevo."] as const,
    ]),
  ] as const)(
    "words a failed pairing's reason code %s (%s), never the agent's own text",
    async (locale, reason, expected) => {
      const before = currentLocale();
      setLocale(locale);
      const background = stubApi({
        listDiscoveredPrinters: vi.fn().mockResolvedValue([
          {
            ...barPrinter,
            bluetoothCommand: finishedCommand("pair", "failed", {
              error: "Authentication Failed",
              ...(reason === undefined ? {} : { reason }),
            }),
          },
        ]),
      });
      const { el } = await mountPairing([barPrinter], { background });
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      try {
        await openDiscovery(el);
        await submitPair(el);
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(expected);
        expect(timesShown(el, "Authentication Failed")).toBe(0);
      } finally {
        el.remove();
        vi.useRealTimers();
        setLocale(before);
      }
    },
  );

  it("wraps a long failure reason beside Pair, keeping it in view on a phone-width list", async () => {
    // The longest reason the screen words.
    const before = currentLocale();
    setLocale("es-ES");
    const reason = t("printers.bluetooth_reason.bluetooth_unavailable");
    const background = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([
        {
          ...barPrinter,
          bluetoothCommand: finishedCommand("pair", "failed", {
            error: "No default controller available",
            reason: "bluetooth_unavailable",
          }),
        },
      ]),
    });
    const { el } = await mountPairing([barPrinter], { background });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await openPair(el);
      typeField(el, sel("bluetooth-pin"), PIN);
      await flush(el);
      q(el, sel("confirm-pair"))!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      const status = q(el, sel(`discovered-command-a1:${ADDRESS}`))!;
      expect(status.textContent).toContain(reason);
      const scroll = q(el, sel("discovered-table"))!.shadowRoot!.querySelector(".scroll")!;
      const view = scroll.getBoundingClientRect();
      expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
      expect(cellButtons(el, `discovered-command-a1:${ADDRESS}`)).toEqual([`pair-a1:${ADDRESS}`]);
      expect(status.getBoundingClientRect().right).toBeLessThanOrEqual(view.right);
    } finally {
      el.remove();
      vi.useRealTimers();
      setLocale(before);
    }
  });

  it("drops a pairing's status when Add printer closes", async () => {
    const { el } = await mountPairing([barPrinter]);
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).not.toBeNull();
    await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
    await openDiscovery(el);
    expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
    expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
  });

  async function submitPair(el: PrintersScreen, address = ADDRESS): Promise<void> {
    await openPair(el, address);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
  }

  it("keeps a pairing's status in view after its device drops out of the scan, a failure included", async () => {
    const stillFound = { ...barPrinter, localKey: OTHER };
    const background = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue([stillFound]) });
    const { el } = await mountPairing([barPrinter], { background });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      const row = sel(`discovered-row-a1:${ADDRESS}`);
      expect(text(el, row)).toContain("Bar printer");
      expect(text(el, row)).toContain(ADDRESS);
      expect(text(el, sel(`discovered-row-a1:${OTHER}`))).toContain(OTHER);
      expect(text(el, row)).toContain(t("printers.bluetooth_not_seen"));
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_pairing"),
      );
      // Pairing needs the device in range, so a device the scan lost offers no Pair.
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
      await vi.advanceTimersByTimeAsync(EXPIRES_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_no_answer"),
      );
      expect(cellButtons(el, `discovered-command-a1:${ADDRESS}`)).toEqual([]);
      await vi.advanceTimersByTimeAsync(EXPIRES_MS);
      await flush(el);
      expect(text(el, row)).toContain(t("printers.bluetooth_not_seen"));
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("returns a lost device's row to Pair when the scan finds it again", async () => {
    const passive = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValue([
        { ...barPrinter, bluetoothCommand: finishedCommand("pair", "failed", { error: "Busy" }) },
      ]);
    const { el } = await mountPairing([barPrinter], {
      background: stubApi({ listDiscoveredPrinters: passive }),
    });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      // Let the scan's listen end, so only the status poll is reading.
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
      passive.mockClear();
      passive.mockResolvedValueOnce([]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-row-a1:${ADDRESS}`))).toContain(
        t("printers.bluetooth_not_seen"),
      );
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-row-a1:${ADDRESS}`))).not.toContain(
        t("printers.bluetooth_not_seen"),
      );
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        codeMessage("server.internal"),
      );
      expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("keeps a lost device's pairing status in view on a phone-width list", async () => {
    await page.viewport(390, 844);
    const background = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue([]) });
    const { el } = await mountPairing([barPrinter], { background });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(EXPIRES_MS + SCAN_POLL_MS);
      await flush(el);
      const status = q(el, sel(`discovered-command-a1:${ADDRESS}`))!;
      expect(status.textContent).toBe(t("printers.bluetooth_no_answer"));
      const scroll = q(el, sel("discovered-table"))!.shadowRoot!.querySelector(".scroll")!;
      const view = scroll.getBoundingClientRect();
      expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
      expect(status.getBoundingClientRect().width).toBeGreaterThan(0);
      expect(status.getBoundingClientRect().right).toBeLessThanOrEqual(view.right);
    } finally {
      el.remove();
      vi.useRealTimers();
      await page.viewport(1280, 900);
    }
  });

  it("keeps showing a device with a pairing status after Hide other devices", async () => {
    const { el } = await mountPairing([barPrinter, headphones], {
      pairBluetooth: vi.fn().mockResolvedValue({ command: pendingCommand("pair", OTHER) }),
    });
    await openDiscovery(el);
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    await submitPair(el, OTHER);
    await vi.waitFor(() => expect(q(el, sel("pair-printer-modal"))).toBeNull());
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    expect(text(el, sel("show-all-bluetooth"))).toBe(t("printers.bluetooth_show_all"));
    expect(text(el, sel(`discovered-command-a1:${OTHER}`))).toBe(t("printers.bluetooth_pairing"));
    // Its ordinary row, not a lost device's: Pair stays, waiting on the outcome.
    expect(isDisabled(el, sel(`pair-a1:${OTHER}`))).toBe(true);
    expect(text(el, sel(`discovered-row-a1:${OTHER}`))).not.toContain(
      t("printers.bluetooth_not_seen"),
    );
  });

  it("hides a device that does not look like a printer until Show all devices, and hides it again on reopening", async () => {
    const { el } = await mountPairing([barPrinter, headphones]);
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).toBeNull();
    expect(text(el, sel("show-all-bluetooth"))).toBe(t("printers.bluetooth_show_all"));
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).not.toBeNull();
    expect(text(el, sel(`pair-a1:${OTHER}`))).toBe(t("printers.bluetooth_pair"));
    expect(text(el, sel("show-all-bluetooth"))).toBe(t("printers.bluetooth_hide_others"));
    await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).toBeNull();
    expect(text(el, sel("show-all-bluetooth"))).toBe(t("printers.bluetooth_show_all"));
  });

  it("lists a Bluetooth device its agent reports paired without Show all devices", async () => {
    const device: DiscoveredPrinter = {
      ...headphones,
      name: "BlueTooth Printer",
      paired: true,
    };
    const { el } = await mountPairing([device]);
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).not.toBeNull();
    expect(text(el, sel(`register-a1:${OTHER}`))).toBe(t("action.add"));
  });

  it("lists a paired device its agent says is a printer, with no scan's mark", async () => {
    const device: DiscoveredPrinter = {
      ...headphones,
      name: "BlueTooth Printer",
      paired: true,
      printerLike: true,
    };
    const { el } = await mountPairing([device]);
    await openDiscovery(el);
    expect(text(el, sel(`register-a1:${OTHER}`))).toBe(t("action.add"));
  });

  it("hides a paired device its agent says is not a printer until Show all devices", async () => {
    const device: DiscoveredPrinter = { ...headphones, paired: true, printerLike: false };
    const { el } = await mountPairing([device]);
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).toBeNull();
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    expect(text(el, sel(`register-a1:${OTHER}`))).toBe(t("action.add"));
  });

  it("hides the same Bluetooth device, not paired, until Show all devices", async () => {
    const device: DiscoveredPrinter = { ...headphones, name: "BlueTooth Printer" };
    const { el } = await mountPairing([device]);
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).toBeNull();
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).not.toBeNull();
  });

  it("keeps a wrongly-described registered printer reachable in its printer row and through Show all", async () => {
    const stored = btPrinter("p4", OTHER, false);
    const device: DiscoveredPrinter = {
      ...headphones,
      paired: true,
      seenNow: false,
      alreadyRegistered: true,
      printerId: "p4",
    };
    const { el, api } = await mountPairing([device], {
      listPrinters: vi.fn().mockResolvedValue([...printers, stored]),
    });
    await selectTab(el, "printers");
    expect(q(el, sel("printer-row-p4"))).not.toBeNull();
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).not.toBeNull();
    expect(text(el, sel(`register-a1:${OTHER}`))).toBe(t("action.add"));
    await addDiscovered(el, q(el, sel(`register-a1:${OTHER}`))!);
    await flush(el);
    expect(api.createPrinter).toHaveBeenCalledWith({
      name: stored.name,
      transport: stored.transport,
      localKey: stored.localKey,
    });
  });

  it("a registered, switched-off printer, not paired and not marked as a printer, is reachable through Show all with Pair", async () => {
    const stored = btPrinter("p4", OTHER, false);
    const device: DiscoveredPrinter = {
      ...headphones,
      seenNow: false,
      alreadyRegistered: true,
      printerId: "p4",
    };
    const { el } = await mountPairing([device], {
      listPrinters: vi.fn().mockResolvedValue([...printers, stored]),
    });
    await selectTab(el, "printers");
    expect(q(el, sel("printer-row-p4"))).not.toBeNull();
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).toBeNull();
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    expect(text(el, sel(`pair-a1:${OTHER}`))).toBe(t("printers.bluetooth_pair"));
    expect(q(el, sel(`register-a1:${OTHER}`))).toBeNull();
  });

  it("offers Delete for paired and unpaired Bluetooth printers regardless of whether they are switched on", async () => {
    const rows = [
      btPrinter("p4", ADDRESS, false),
      btPrinter("p5", "11:11:11:11:11:11", false),
      btPrinter("p6", "22:22:22:22:22:22", true),
      btPrinter("p7", "33:33:33:33:33:33", false),
    ];
    const reported = (printerId: string, localKey: string, paired?: true): DiscoveredPrinter => ({
      ...barPrinter,
      localKey,
      paired,
      seenNow: false,
      alreadyRegistered: true,
      printerId,
    });
    const { el } = await mountPairing(
      [
        reported("p4", ADDRESS, true),
        reported("p6", "22:22:22:22:22:22", true),
        reported("p7", "33:33:33:33:33:33"),
        { ...discovered[1]!, printerId: "p3" },
      ],
      { listPrinters: vi.fn().mockResolvedValue([...printers, ...rows]) },
    );
    await selectTab(el, "printers");
    for (const { id } of rows) {
      expect(q(el, sel(`delete-printer-${id}`)), id).not.toBeNull();
      expect(q(el, sel(`forget-pairing-${id}`)), id).toBeNull();
    }
  });

  it("offers Pair and add for a switched-off added printer no agent reports paired, and its pairing restores the registration", async () => {
    const stored = btPrinter("p9", ADDRESS, false);
    const device: DiscoveredPrinter = { ...barPrinter, alreadyRegistered: true, printerId: "p9" };
    const passive = vi
      .fn<() => Promise<DiscoveredPrinter[]>>()
      .mockResolvedValue([{ ...device, bluetoothCommand: finishedCommand("pair", "succeeded") }]);
    const { el, api } = await mountPairing([device], {
      listPrinters: vi.fn().mockResolvedValue([...printers, stored]),
      background: stubApi({ listDiscoveredPrinters: passive }),
    });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pair"));
      await submitPair(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_pairing"),
      );
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(api.createPrinter).toHaveBeenCalledOnce();
      expect(q(el, sel("name-printer-modal"))).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  describe("an added printer that is switched on", () => {
    const added = btPrinter("p8", ADDRESS, true);
    const reported: DiscoveredPrinter = {
      ...barPrinter,
      paired: true,
      seenNow: false,
      alreadyRegistered: true,
      printerId: "p8",
    };
    describe("once it loses its pairing", () => {
      const unpaired: DiscoveredPrinter = {
        ...barPrinter,
        seenNow: false,
        alreadyRegistered: true,
        printerId: "p8",
      };

      afterEach(() => {
        vi.useRealTimers();
      });

      it("offers Pair for it in Add a printer, which pairs it again without adding or changing it", async () => {
        const passive = vi.fn<() => Promise<DiscoveredPrinter[]>>().mockResolvedValue([unpaired]);
        const listPrinters = vi.fn().mockResolvedValue([...printers, added]);
        const { el, api } = await mountPairing([unpaired], {
          listPrinters,
          background: stubApi({ listPrinters, listDiscoveredPrinters: passive }),
        });
        vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
        await openDiscovery(el);
        expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pair_only"));
        expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
        await openPair(el);
        expect(text(el, sel("confirm-pair"))).toBe(t("printers.bluetooth_pair_only"));
        typeField(el, sel("bluetooth-pin"), PIN);
        await flush(el);
        q(el, sel("confirm-pair"))!.click();
        await flush(el);
        expect(api.pairBluetooth).toHaveBeenCalledExactlyOnceWith("a1", ADDRESS, PIN);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_pairing"),
        );
        expect(q(el, sel(`progress-discovered-command-a1:${ADDRESS}`))?.tagName).toBe("WT-SPINNER");
        expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(true);

        // The outcome can arrive before the agent's own paired report does.
        passive.mockResolvedValue([
          { ...unpaired, bluetoothCommand: finishedCommand("pair", "succeeded") },
        ]);
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_paired"),
        );
        expect(q(el, sel("name-printer-modal"))).toBeNull();
        expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
        expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
        passive.mockResolvedValue([reported]);
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_paired"),
        );
        expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
        expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
        await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
        await vi.waitFor(() => expect(q(el, sel("new-printer-modal"))).toBeNull());
        expect(api.createPrinter).not.toHaveBeenCalled();
        expect(api.updatePrinter).not.toHaveBeenCalled();
      });

      it("names the button Emparejar in Spanish and Pair in English, and says only Emparejando… and Pairing… while it pairs", async () => {
        const before = currentLocale();
        const mountForgotten = () =>
          mountPairing([unpaired], {
            listPrinters: vi.fn().mockResolvedValue([...printers, added]),
          });
        try {
          setLocale("es-ES");
          const { el } = await mountForgotten();
          await openDiscovery(el);
          expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe("Emparejar");
          await submitPair(el);
          expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe("Emparejando…");
          el.remove();
          setLocale("en");
          const english = await mountForgotten();
          await openDiscovery(english.el);
          expect(text(english.el, sel(`pair-a1:${ADDRESS}`))).toBe("Pair");
          await submitPair(english.el);
          expect(text(english.el, sel(`discovered-command-a1:${ADDRESS}`))).toBe("Pairing…");
        } finally {
          setLocale(before);
        }
      });

      it("keeps saying Pairing… and opens no form while its pairing is pending, once its agent reports it paired before the outcome", async () => {
        const passive = vi.fn<() => Promise<DiscoveredPrinter[]>>().mockResolvedValue([unpaired]);
        const { el } = await mountPairing([unpaired], {
          listPrinters: vi.fn().mockResolvedValue([...printers, added]),
          background: stubApi({ listDiscoveredPrinters: passive }),
        });
        vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
        await openDiscovery(el);
        await submitPair(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_pairing"),
        );
        // The paired flag and the command's outcome are separate fields, so the paired report can
        // arrive while the command still reads pending.
        passive.mockResolvedValue([reported]);
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_pairing"),
        );
        expect(q(el, sel("name-printer-modal"))).toBeNull();
      });

      it("keeps Pair, to try again, when a pairing that succeeded has faded and its agent never reports it paired", async () => {
        const passive = vi
          .fn<() => Promise<DiscoveredPrinter[]>>()
          .mockResolvedValue([
            { ...unpaired, bluetoothCommand: finishedCommand("pair", "succeeded") },
          ]);
        const { el, api } = await mountPairing([unpaired], {
          listPrinters: vi.fn().mockResolvedValue([...printers, added]),
          background: stubApi({ listDiscoveredPrinters: passive }),
        });
        vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
        await openDiscovery(el);
        await submitPair(el);
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_paired"),
        );
        await fadeNotice(el, `discovered-command-a1:${ADDRESS}`);
        expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
        expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
        await vi.advanceTimersByTimeAsync(EXPIRES_MS + SCAN_POLL_MS);
        await flush(el);
        expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
        await submitPair(el);
        expect(api.pairBluetooth).toHaveBeenCalledTimes(2);
        expect(q(el, sel("name-printer-modal"))).toBeNull();
      });

      it("offers Pair for it without Show all devices, though its agent does not call it a printer", async () => {
        const { el } = await mountPairing([{ ...unpaired, printerLike: undefined }], {
          listPrinters: vi.fn().mockResolvedValue([...printers, added]),
        });
        await openDiscovery(el);
        expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pair_only"));
        expect(q(el, sel("show-all-bluetooth"))).toBeNull();
      });
    });

    it("offers no Pair for it in Add a printer while another agent reports it paired", async () => {
      const { el } = await mountPairing(
        [
          reported,
          {
            ...barPrinter,
            agentId: "a2",
            agentName: "Bar agent",
            seenNow: false,
            alreadyRegistered: true,
            printerId: "p8",
          },
        ],
        { listPrinters: vi.fn().mockResolvedValue([...printers, added]) },
      );
      await openDiscovery(el);
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
      expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
    });

    it("offers no Pair, nor Add, for it in Add a printer while its agent reports it paired", async () => {
      const { el } = await mountPairing([reported], {
        listPrinters: vi.fn().mockResolvedValue([...printers, added]),
      });
      await openDiscovery(el);
      expect(q(el, sel(`discovered-row-a1:${ADDRESS}`))).toBeNull();
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
      expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
    });
  });

  describe("Pair and add", () => {
    const second: DiscoveredPrinter = { ...barPrinter, localKey: OTHER, name: "Kitchen printer" };
    const succeeded = (paired?: true): DiscoveredPrinter => ({
      ...barPrinter,
      ...(paired && { paired }),
      bluetoothCommand: finishedCommand("pair", "succeeded"),
    });
    const nameField = (el: PrintersScreen, address = ADDRESS) =>
      q(el, sel(`discovered-name-${address}`)) as (HTMLElement & { value: string }) | null;

    /** Mounts with the scan's listen already over, so only the status poll reads `passive`. */
    async function mountQuiet(listed: DiscoveredPrinter[], overrides: Partial<DashboardApi> = {}) {
      const passive = vi.fn<() => Promise<DiscoveredPrinter[]>>().mockResolvedValue(listed);
      const mounted = await mountPairing(listed, {
        background: stubApi({ listDiscoveredPrinters: passive }),
        ...overrides,
      });
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      await openDiscovery(mounted.el);
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
      passive.mockClear();
      return { ...mounted, passive };
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it("names the row's button Emparejar y añadir in Spanish and Pair and add in English", async () => {
      const before = currentLocale();
      try {
        setLocale("es-ES");
        const { el } = await mountPairing([barPrinter]);
        await openDiscovery(el);
        expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe("Emparejar y añadir");
        el.remove();
        setLocale("en");
        const english = await mountPairing([barPrinter]);
        await openDiscovery(english.el);
        expect(text(english.el, sel(`pair-a1:${ADDRESS}`))).toBe("Pair and add");
      } finally {
        setLocale(before);
      }
    });

    it("says only Pairing…, beside a spinner, until the outcome", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValueOnce([{ ...barPrinter, bluetoothCommand: pendingCommand("pair") }]);
      passive.mockResolvedValue([succeeded(true)]);
      await submitPair(el);
      const status = text(el, sel(`discovered-command-a1:${ADDRESS}`));
      expect(status).toBe(t("printers.bluetooth_pairing"));
      expect(status).toBe("Emparejando…");
      expect(t("printers.bluetooth_pairing", "en")).toBe("Pairing…");
      expect(q(el, sel(`progress-discovered-command-a1:${ADDRESS}`))?.tagName).toBe("WT-SPINNER");
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_pairing"),
      );
      expect(q(el, sel(`progress-discovered-command-a1:${ADDRESS}`))).not.toBeNull();
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_paired"),
      );
      expect(q(el, sel(`progress-discovered-command-a1:${ADDRESS}`))).toBeNull();
    });

    it("pairs and then opens the form to add the device, which adds it with no second click on its row", async () => {
      const { el, api, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded(true)]);
      await submitPair(el);
      expect(q(el, sel("name-printer-modal"))).toBeNull();
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(q(el, sel("name-printer-modal"))).not.toBeNull();
      expect(nameField(el)?.value).toBe("Bar printer");
      q(el, sel("confirm-add-printer"))!.click();
      await vi.waitFor(() => expect(q(el, sel("new-printer-modal"))).toBeNull());
      expect(api.createPrinter).toHaveBeenCalledExactlyOnceWith({
        name: "Bar printer",
        transport: "bluetooth",
        localKey: ADDRESS,
      });
      expect(q(el, sel("name-printer-modal"))).toBeNull();
    });

    it.each([
      [
        "failed",
        {
          ...barPrinter,
          bluetoothCommand: finishedCommand("pair", "failed", { error: "Authentication Failed" }),
        },
        () => codeMessage("server.internal"),
      ],
      ["went unanswered", barPrinter, () => t("printers.bluetooth_no_answer")],
    ] as const)(
      "opens no form to add a device whose pairing %s, and keeps the reason in its row",
      async (_, report, message) => {
        const { el, passive } = await mountQuiet([barPrinter]);
        passive.mockResolvedValue([report]);
        await submitPair(el);
        await vi.advanceTimersByTimeAsync(EXPIRES_MS + SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(message());
        expect(q(el, sel("name-printer-modal"))).toBeNull();
        expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
      },
    );

    it("opens no form to add a device whose Add printer dialog closed before its pairing finished", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded(true)]);
      await submitPair(el);
      await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
      await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 2);
      await flush(el);
      expect(q(el, sel("name-printer-modal"))).toBeNull();
      q(el, "[data-test=open-add-printer]")!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 2);
      await flush(el);
      expect(q(el, sel("name-printer-modal"))).toBeNull();
    });

    it("opens no form in a reopened Add printer dialog when an earlier opening's pairing answers late", async () => {
      let answer!: (value: { command: ReturnType<typeof pendingCommand> }) => void;
      const { el, passive } = await mountQuiet([barPrinter], {
        pairBluetooth: vi.fn(
          () =>
            new Promise<{ command: ReturnType<typeof pendingCommand> }>((resolve) => {
              answer = resolve;
            }),
        ),
      });
      passive.mockResolvedValue([succeeded(true)]);
      await submitPair(el);
      await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
      await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
      q(el, "[data-test=open-add-printer]")!.click();
      await flush(el);
      answer({ command: pendingCommand("pair") });
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 2);
      await flush(el);
      expect(q(el, sel("new-printer-modal"))).not.toBeNull();
      expect(q(el, sel("name-printer-modal"))).toBeNull();
    });

    it("leaves an open form to add another printer alone when a pairing finishes, offering Add in the paired row", async () => {
      const paired: DiscoveredPrinter = { ...second, paired: true };
      const { el, passive } = await mountQuiet([barPrinter, paired]);
      passive.mockResolvedValue([succeeded(), paired]);
      await submitPair(el);
      q(el, sel(`register-a1:${OTHER}`))!.click();
      await flush(el);
      expect(nameField(el, OTHER)).not.toBeNull();
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_paired"),
      );
      expect(nameField(el, OTHER)).not.toBeNull();
      expect(nameField(el)).toBeNull();
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
    });

    it("leaves an open Pair and add dialog alone when another pairing finishes, offering Add in the paired row", async () => {
      const { el, passive } = await mountQuiet([barPrinter, second]);
      passive.mockResolvedValue([succeeded(), second]);
      await submitPair(el);
      await openPair(el, OTHER);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_paired"),
      );
      expect(q(el, sel("pair-printer-modal"))).not.toBeNull();
      expect(q(el, sel("name-printer-modal"))).toBeNull();
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
    });

    it("offers Add, not Pair and add, once a pairing succeeds, before the agent reports the device paired", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded()]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
    });

    it("leaves the device paired when Back returns to the found list", async () => {
      const { el, passive, api } = await mountQuiet([barPrinter]);
      passive
        .mockResolvedValueOnce([succeeded()])
        .mockResolvedValue([{ ...barPrinter, paired: true }]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel("cancel-printer-name"))).toBe(t("action.back"));
      await clickAndAwaitClose(el, "name-printer-modal", "cancel-printer-name");
      expect(api.createPrinter).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(q(el, sel("name-printer-modal"))).toBeNull());
      const table = q(el, sel("discovered-table"))!;
      await vi.waitFor(() =>
        expect(table.shadowRoot!.activeElement).toBe(q(el, sel(`register-a1:${ADDRESS}`))),
      );
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
      expect(q(el, sel(`forget-device-a1:${ADDRESS}`))).toBeNull();
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      expect(q(el, sel(`forget-device-a1:${ADDRESS}`))).toBeNull();
    });

    it("puts Pairing… to the right of Pair on a wide screen", async () => {
      await page.viewport(1280, 900);
      const { el, api } = await mountQuiet([{ ...barPrinter, paired: true }, second]);
      el.style.setProperty("--wt-font-family", "Verdana, sans-serif");
      vi.mocked(api.pairBluetooth).mockResolvedValue({ command: pendingCommand("pair", OTHER) });
      await submitPair(el, OTHER);
      const pair = q(el, sel(`pair-a1:${OTHER}`))!.getBoundingClientRect();
      const status = q(el, sel(`discovered-command-a1:${OTHER}`))!.getBoundingClientRect();
      expect(status.left).toBeGreaterThan(pair.right);
      expect(status.top).toBeGreaterThanOrEqual(pair.top);
      expect(status.bottom).toBeLessThanOrEqual(pair.bottom);
    });

    it("wraps Pairing… onto its own line at phone width in Spanish", async () => {
      const before = currentLocale();
      setLocale("es-ES");
      await page.viewport(390, 844);
      try {
        const { el, api } = await mountQuiet([{ ...barPrinter, paired: true }, second]);
        const add = q(el, sel(`register-a1:${ADDRESS}`))!.getBoundingClientRect();
        vi.mocked(api.pairBluetooth).mockResolvedValue({ command: pendingCommand("pair", OTHER) });
        await submitPair(el, OTHER);
        const pair = q(el, sel(`pair-a1:${OTHER}`))!.getBoundingClientRect();
        const status = q(el, sel(`discovered-command-a1:${OTHER}`))!.getBoundingClientRect();
        expect(status.top).toBeGreaterThanOrEqual(pair.bottom);
        // "Emparejar y añadir" keeps its label on one line.
        expect(pair.height).toBe(add.height);
        const scroll = q(el, sel("discovered-table"))!.shadowRoot!.querySelector(".scroll")!;
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
      } finally {
        setLocale(before);
        await page.viewport(1280, 900);
      }
    });

    it("keeps reading after a pairing succeeds until the agent reports the device paired, then stops", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive
        .mockResolvedValueOnce([succeeded()])
        .mockResolvedValueOnce([succeeded()])
        .mockResolvedValue([{ ...barPrinter, paired: true }]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 3);
      await flush(el);
      expect(passive).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(passive).toHaveBeenCalledTimes(3);
    });

    it("stops reading for the paired report when the pairing's own deadline passes", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded()]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 3);
      expect(passive).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(EXPIRES_MS);
      await flush(el);
      const calls = passive.mock.calls.length;
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(passive).toHaveBeenCalledTimes(calls);
    });

    it("keeps Add and the reads for the paired report after a pairing's Paired status has faded", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded()]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      await clickAndAwaitClose(el, "name-printer-modal", "cancel-printer-name");
      await vi.waitFor(() => expect(q(el, sel("name-printer-modal"))).toBeNull());
      await fadeNotice(el, `discovered-command-a1:${ADDRESS}`);
      expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
      passive
        .mockResolvedValueOnce([barPrinter])
        .mockResolvedValue([{ ...barPrinter, paired: true }]);
      const calls = passive.mock.calls.length;
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 2);
      await flush(el);
      expect(passive).toHaveBeenCalledTimes(calls + 2);
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(passive).toHaveBeenCalledTimes(calls + 2);
    });

    it("opens the form for the next device whose pairing succeeded when the first can no longer be added", async () => {
      const { el, api, passive } = await mountQuiet([barPrinter, second]);
      vi.mocked(api.pairBluetooth).mockImplementation(async (_agent, address) => ({
        command: { ...pendingCommand("pair", address), id: address },
      }));
      await submitPair(el);
      await submitPair(el, OTHER);
      passive.mockResolvedValue([
        {
          ...succeeded(true),
          seenNow: false,
          alreadyRegistered: true,
          printerId: "p9",
          bluetoothCommand: { ...finishedCommand("pair", "succeeded"), id: ADDRESS },
        },
        {
          ...second,
          paired: true,
          bluetoothCommand: {
            ...finishedCommand("pair", "succeeded"),
            id: OTHER,
            address: OTHER,
          },
        },
      ]);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(nameField(el, OTHER)).not.toBeNull();
      expect(nameField(el)).toBeNull();
    });

    it("opens no form when the device was registered elsewhere by the time its pairing succeeds", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([{ ...succeeded(true), alreadyRegistered: true, printerId: "p9" }]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_paired"),
      );
      expect(q(el, sel("name-printer-modal"))).toBeNull();
    });

    it("starts no read for the paired report once the pairing's own deadline has passed", async () => {
      const { el, api, passive } = await mountQuiet([barPrinter]);
      vi.mocked(api.pairBluetooth).mockResolvedValue({
        command: { ...pendingCommand("pair"), expiresInMs: 5_000 },
      });
      const started = Date.now();
      const reads: number[] = [];
      passive.mockImplementation(async () => {
        reads.push(Date.now() - started);
        return [succeeded()];
      });
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(reads).toEqual([SCAN_POLL_MS, SCAN_POLL_MS * 2]);
    });

    it("keeps reading for another pending command after a succeeded pairing's deadline passes", async () => {
      const { el, api, passive } = await mountQuiet([barPrinter, second]);
      vi.mocked(api.pairBluetooth).mockImplementation(async (_agent, address) => ({
        command: {
          ...pendingCommand("pair", address),
          id: address,
          ...(address === ADDRESS && { expiresInMs: 5_000 }),
        },
      }));
      passive.mockResolvedValue([
        {
          ...succeeded(),
          bluetoothCommand: { ...finishedCommand("pair", "succeeded"), id: ADDRESS },
        },
        second,
      ]);
      await submitPair(el);
      await submitPair(el, OTHER);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(passive).toHaveBeenCalledTimes(5);
      expect(text(el, sel(`discovered-command-a1:${OTHER}`))).toBe(t("printers.bluetooth_pairing"));
    });

    it("takes a failed status read's panel away when the page's own read of the found printers answers", async () => {
      const liveData = new LiveData();
      const { el, passive } = await mountQuiet([barPrinter], { liveData });
      await submitPair(el);
      passive.mockRejectedValue({ code: "connection.failed" });
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(readPanels(el.shadowRoot!).map(panelWords)).toEqual([unreachable()]);

      passive.mockResolvedValue([barPrinter]);
      const reads = passive.mock.calls.length;
      liveData.invalidate([{ type: "printer_discovery" }]);
      await vi.waitFor(() => expect(passive).toHaveBeenCalledTimes(reads + 1));
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([]);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_pairing"),
      );
    });

    it("stops reading for a succeeded pairing's paired report when Add a printer closes, and offers Pair and add on reopening", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded()]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(passive).toHaveBeenCalledTimes(1);
      await clickAndAwaitClose(el, "name-printer-modal", "cancel-printer-name");
      await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
      await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(passive).toHaveBeenCalledTimes(1);
      passive.mockResolvedValue([barPrinter]);
      q(el, "[data-test=open-add-printer]")!.click();
      await flush(el);
      expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pair"));
      expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
    });
  });

  describe("Pair again", () => {
    const off = btPrinter("p9", ADDRESS, false);
    const found: DiscoveredPrinter = { ...barPrinter, alreadyRegistered: true, printerId: "p9" };
    const looking = () => fill("printers.pair_again_looking", { printer: off.name });
    const missing = () => fill("printers.pair_again_missing", { printer: off.name });
    const restore = { name: off.name, transport: "bluetooth", localKey: ADDRESS };

    /** Mounts with `off` listed; the scan's own reads answer `scan`, the status poll's `passive`. */
    async function mountOff(
      scan: DiscoveredPrinter[],
      overrides: Partial<DashboardApi> & { liveData?: LiveData } = {},
    ) {
      const passive = vi.fn<() => Promise<DiscoveredPrinter[]>>().mockResolvedValue(scan);
      const mounted = await mountPairing(scan, {
        listPrinters: vi.fn().mockResolvedValue([...printers, off]),
        background: stubApi({ listDiscoveredPrinters: passive }),
        ...overrides,
      });
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      await selectTab(mounted.el, "printers");
      return { ...mounted, passive };
    }

    async function pairAgain(el: PrintersScreen, from = "") {
      q(el, `${from} ${sel("pair-again-p9")}`)!.click();
      await flush(el);
    }

    async function typePin(el: PrintersScreen): Promise<void> {
      typeField(el, sel("bluetooth-pin"), PIN);
      await flush(el);
      q(el, sel("confirm-pair"))!.click();
      await flush(el);
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it("offers Pair again on a disabled Bluetooth printer no agent reports paired, and not on a paired or an active one", async () => {
      const { el } = await mountPairing([{ ...found, paired: true, printerId: "p8" }], {
        listPrinters: vi
          .fn()
          .mockResolvedValue([
            ...printers,
            off,
            btPrinter("p8", ADDRESS, false),
            btPrinter("p5", OTHER, true),
          ]),
      });
      await selectTab(el, "printers");
      expect(text(el, sel("pair-again-p9"))).toBe(t("printers.pair_again_dialog"));
      expect(q(el, sel("pair-again-p8"))).toBeNull();
      expect(q(el, sel("pair-again-p5"))).toBeNull();
      await openPrinterDetails(el, "p9");
      expect(text(el, `${sel("printer-section-connection")} ${sel("pair-again-p9")}`)).toBe(
        t("printers.pair_again"),
      );
      await openPrinterDetails(el, "p5");
      expect(q(el, `${sel("printer-section-connection")} ${sel("pair-again-p5")}`)).toBeNull();
    });

    it.each(["the row menu", "the details"] as const)(
      "pairs a disabled Bluetooth printer again on the same record and switches it on, from %s",
      async (place) => {
        const { el, api, passive } = await mountOff([found]);
        if (place === "the details") await openPrinterDetails(el, "p9");
        await pairAgain(el, place === "the details" ? sel("printer-section-connection") : "");
        expect(q(el, sel("pair-again-modal"))).not.toBeNull();
        expect(text(el, sel("confirm-pair"))).toBe(t("printers.bluetooth_pair_only"));
        passive.mockResolvedValue([
          { ...found, paired: true, bluetoothCommand: finishedCommand("pair", "succeeded") },
        ]);
        await typePin(el);
        expect(api.pairBluetooth).toHaveBeenCalledExactlyOnceWith("a1", ADDRESS, PIN);
        expect(api.createPrinter).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        await vi.waitFor(() => expect(q(el, sel("pair-again-modal"))).toBeNull());
        expect(api.createPrinter).toHaveBeenCalledExactlyOnceWith(restore);
        expect(api.updatePrinter).not.toHaveBeenCalled();
        expect(text(el, sel("pair-again-done"))).toBe(
          fill("printers.pair_again_done", { printer: off.name }),
        );
        expect(q(el, sel("pair-printer-modal"))).toBeNull();
        expect(q(el, sel("name-printer-modal"))).toBeNull();
        expect(q(el, sel("edit-printer-modal"))).toBeNull();
      },
    );

    it("says the printer was not found when the scan ends, and looks again on request", async () => {
      const { el, api, passive } = await mountOff([]);
      await pairAgain(el);
      expect(text(el, sel("pair-again-status"))).toBe(looking());
      expect(q(el, `${sel("pair-again-status")} wt-spinner`)).not.toBeNull();
      expect(q(el, sel("pair-again-look"))).toBeNull();
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel("pair-again-status"))).toBe(missing());
      expect(text(el, sel("pair-again-look"))).toBe(t("printers.pair_again_look"));
      expect(q(el, sel("pair-printer-modal"))).toBeNull();
      vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([found]);
      passive.mockResolvedValue([found]);
      q(el, sel("pair-again-look"))!.click();
      await flush(el);
      expect(api.startPrinterDiscovery).toHaveBeenCalledTimes(2);
      expect(q(el, sel("pair-printer-modal"))).not.toBeNull();
    });

    describe("when a later read of the search fails", () => {
      const panel = (el: PrintersScreen) =>
        q(
          el,
          `${sel("pair-again-modal")} ${sel("printer-refresh-error")} [data-first-read-failed]`,
        );
      async function failLaterRead(
        overrides?: Parameters<typeof mountOff>[1],
        whileLooking?: (el: PrintersScreen, api: DashboardApi) => Promise<void>,
      ) {
        const mounted = await mountOff([], overrides);
        const { el, api, passive } = mounted;
        await pairAgain(el);
        expect(text(el, sel("pair-again-status"))).toBe(looking());
        await whileLooking?.(el, api);
        passive.mockRejectedValue({ code: "connection.failed" });
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(panelWords(panel(el))).toBe(unreachable());
        return mounted;
      }

      it("does not say the printer was not found until a read answers", async () => {
        const { el, api, passive } = await failLaterRead();
        expect(text(el, sel("pair-again-modal"))).not.toContain(missing());
        expect(q(el, sel("pair-again-status"))).toBeNull();
        expect(text(el, sel("pair-again-look"))).toBe(t("printers.pair_again_look"));

        passive.mockResolvedValue([]);
        vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([]);
        retryIn(panel(el))!.click();
        await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
        await flush(el);
        expect(text(el, sel("pair-again-status"))).toBe(missing());
      });

      it("says the printer was not found in a window opened afterwards, once its own search ends", async () => {
        const { el, passive } = await failLaterRead();
        await clickAndAwaitClose(el, "pair-again-modal", "cancel-pair-again");
        await flush(el);
        passive.mockResolvedValue([]);
        await pairAgain(el);
        expect(text(el, sel("pair-again-status"))).toBe(looking());
        await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel("pair-again-status"))).toBe(missing());
      });

      it("keeps the panel, and the sentence out, when another list that failed the same way answers", async () => {
        const liveData = new LiveData();
        const readProfiles = async (el: PrintersScreen, api: DashboardApi) => {
          const { listPrinterProfiles } = api.background!;
          const reads = vi.mocked(listPrinterProfiles).mock.calls.length;
          liveData.invalidate([{ type: "device_profiles" }]);
          await vi.waitFor(() => expect(listPrinterProfiles).toHaveBeenCalledTimes(reads + 1));
          await flush(el);
        };
        const { el, api } = await failLaterRead({ liveData }, async (el, api) => {
          vi.mocked(api.background!.listPrinterProfiles).mockRejectedValueOnce({
            code: "connection.failed",
          });
          await readProfiles(el, api);
          expect(panelWords(panel(el))).toBe(unreachable());
        });
        await readProfiles(el, api);
        expect(panelWords(panel(el))).toBe(unreachable());
        expect(text(el, sel("pair-again-modal"))).not.toContain(missing());
      });

      it("takes the panel away and says the printer was not found when the page's own read answers without it", async () => {
        const liveData = new LiveData();
        const { el, passive } = await failLaterRead({ liveData });
        passive.mockResolvedValue([]);
        const reads = passive.mock.calls.length;
        liveData.invalidate([{ type: "printer_discovery" }]);
        await vi.waitFor(() => expect(passive).toHaveBeenCalledTimes(reads + 1));
        await flush(el);
        expect(text(el, sel("pair-again-status"))).toBe(missing());
        expect(readPanels(el.shadowRoot!)).toEqual([]);

        await clickAndAwaitClose(el, "pair-again-modal", "cancel-pair-again");
        await flush(el);
        expect(q(el, sel("pair-again-modal"))).toBeNull();
        expect(readPanels(el.shadowRoot!)).toEqual([]);
      });

      it("says what Try again's own read failed with, not what the search failed with", async () => {
        const { el, api } = await failLaterRead();
        vi.mocked(api.listDiscoveredPrinters).mockRejectedValue({ code: "server.internal" });
        vi.mocked(api.background!.listDiscoveredPrinters).mockRejectedValue({
          code: "server.internal",
        });
        retryIn(panel(el))!.click();
        await vi.waitFor(() => expect(panelWords(panel(el))).toBe(t("printers.refresh_failed")));
        await flush(el);
        expect(retryIn(panel(el))!.loading).toBe(false);
        expect(text(el, sel("pair-again-modal"))).not.toContain(missing());
      });
    });

    it("stops saying the printer was not found while the page's own read of the found printers is failing", async () => {
      const liveData = new LiveData();
      const { el, passive } = await mountOff([], { liveData });
      await pairAgain(el);
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel("pair-again-status"))).toBe(missing());

      passive.mockRejectedValue({ code: "connection.failed" });
      liveData.invalidate([{ type: "printer_discovery" }]);
      await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toHaveLength(1));
      await flush(el);
      expect(panelWords(q(el, `${sel("pair-again-modal")} [data-first-read-failed]`))).toBe(
        unreachable(),
      );
      expect(q(el, sel("pair-again-status"))).toBeNull();

      passive.mockResolvedValue([]);
      liveData.invalidate([{ type: "printer_discovery" }]);
      await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
      await flush(el);
      expect(text(el, sel("pair-again-status"))).toBe(missing());
    });

    it("leaves a gap between the looking spinner and its words", async () => {
      const { el } = await mountOff([]);
      await pairAgain(el);
      const status = q(el, sel("pair-again-status"))!;
      const spinner = status.querySelector("wt-spinner")!.getBoundingClientRect();
      const words = [...status.childNodes].find(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "",
      )!;
      const range = document.createRange();
      range.selectNodeContents(words);
      const first = [...range.getClientRects()].find((rect) => rect.width > 0)!;
      const glyph = document.createRange();
      const offset = words.textContent!.search(/\S/);
      glyph.setStart(words, offset);
      glyph.setEnd(words, offset + 1);
      expect(glyph.getBoundingClientRect().left - spinner.right).toBeGreaterThan(first.height / 8);
    });

    it("stops looking when the Pair again window closes", async () => {
      const { el, api, passive } = await mountOff([found]);
      await pairAgain(el);
      passive.mockResolvedValue([{ ...found, bluetoothCommand: pendingCommand("pair") }]);
      await typePin(el);
      expect(q(el, sel("pair-printer-modal"))).toBeNull();
      await clickAndAwaitClose(el, "pair-again-modal", "cancel-pair-again");
      await flush(el);
      const reads = () =>
        vi.mocked(api.listDiscoveredPrinters).mock.calls.length + passive.mock.calls.length;
      const before = reads();
      // Past the scan's window and the pending command's own deadline, so every read either
      // would have made has had its turn.
      await vi.advanceTimersByTimeAsync(EXPIRES_MS + SCAN_POLL_MS);
      await flush(el);
      expect(reads()).toBe(before);
      expect(api.createPrinter).not.toHaveBeenCalled();
      expect(api.updatePrinter).not.toHaveBeenCalled();
    });

    it("shows a failed pair's reason and lets the person try again", async () => {
      const { el, api, passive } = await mountOff([found]);
      await pairAgain(el);
      passive.mockResolvedValue([
        {
          ...found,
          bluetoothCommand: finishedCommand("pair", "failed", { error: "Authentication Failed" }),
        },
      ]);
      await typePin(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel("pair-again-command"))).toBe(codeMessage("server.internal"));
      expect(q(el, sel("pair-printer-modal"))).toBeNull();
      q(el, sel("pair-again-look"))!.click();
      await flush(el);
      expect(pinField(el).value).toBe("");
      await typePin(el);
      expect(api.pairBluetooth).toHaveBeenCalledTimes(2);
      expect(api.createPrinter).not.toHaveBeenCalled();
      expect(api.updatePrinter).not.toHaveBeenCalled();
    });

    it("leaves a reopened Pair again window and its PIN alone when an earlier opening's pairing answers late", async () => {
      const { el, api, passive } = await mountOff([found]);
      let answer!: (value: { command: ReturnType<typeof pendingCommand> }) => void;
      vi.mocked(api.pairBluetooth).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      await pairAgain(el);
      await typePin(el);
      await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
      await clickAndAwaitClose(el, "pair-again-modal", "cancel-pair-again");
      await pairAgain(el);
      typeField(el, sel("bluetooth-pin"), "1234");
      await flush(el);
      passive.mockResolvedValue([
        { ...found, bluetoothCommand: finishedCommand("pair", "succeeded") },
      ]);
      answer({ command: pendingCommand("pair") });
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 2);
      await flush(el);
      expect(api.createPrinter).not.toHaveBeenCalled();
      expect(api.updatePrinter).not.toHaveBeenCalled();
      expect(q(el, sel("pair-again-modal"))).not.toBeNull();
      expect(pinField(el).value).toBe("1234");
      expect(q(el, sel("pair-again-done"))).toBeNull();
    });

    it("switches on a printer the scan finds already paired, so Look again after a failed switch-on asks for no PIN", async () => {
      const { el, api, passive } = await mountOff([found]);
      vi.mocked(api.createPrinter).mockRejectedValueOnce({ code: "storage.disk_full" });
      await pairAgain(el);
      passive.mockResolvedValue([
        { ...found, paired: true, bluetoothCommand: finishedCommand("pair", "succeeded") },
      ]);
      await typePin(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(q(el, sel("pair-again-modal"))).not.toBeNull();
      expect(await bottomOf(el, `${sel("pair-again-modal")} wt-form-actions`)).toBe(
        codeMessage("storage.disk_full"),
      );
      vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([{ ...found, paired: true }]);
      q(el, sel("pair-again-look"))!.click();
      await flush(el);
      expect(q(el, sel("pair-printer-modal"))).toBeNull();
      await vi.waitFor(() => expect(q(el, sel("pair-again-modal"))).toBeNull());
      expect(api.createPrinter).toHaveBeenCalledTimes(2);
      expect(api.createPrinter).toHaveBeenLastCalledWith(restore);
      expect(api.updatePrinter).not.toHaveBeenCalled();
      expect(api.pairBluetooth).toHaveBeenCalledOnce();
      expect(text(el, sel("pair-again-done"))).toBe(
        fill("printers.pair_again_done", { printer: off.name }),
      );
      expect(jobsRefusal(el)?.message).toBeUndefined();
    });

    it("says it is switching on a printer the scan finds already paired, and sends no second switch-on while it does", async () => {
      const { el, api } = await mountOff([found]);
      let answer!: (created: { id: string; outcome: "enabled" }) => void;
      vi.mocked(api.createPrinter).mockImplementationOnce(
        () =>
          new Promise<{ id: string; outcome: "enabled" }>((resolve) => {
            answer = resolve;
          }),
      );
      vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([{ ...found, paired: true }]);
      await pairAgain(el);
      expect(api.createPrinter).toHaveBeenCalledExactlyOnceWith(restore);
      expect(text(el, sel("pair-again-status"))).toBe(
        fill("printers.pair_again_switching_on", { printer: off.name }),
      );
      expect(q(el, `${sel("pair-again-status")} wt-spinner`)).not.toBeNull();
      const look = q(el, sel("pair-again-look")) as WtButton;
      expect(look.loading).toBe(true);
      look.shadowRoot!.querySelector("button")!.click();
      look.click();
      await flush(el);
      expect(api.createPrinter).toHaveBeenCalledOnce();
      expect(api.startPrinterDiscovery).toHaveBeenCalledOnce();
      answer({ id: "p9", outcome: "enabled" });
      await vi.waitFor(() => expect(q(el, sel("pair-again-modal"))).toBeNull());
      expect(api.createPrinter).toHaveBeenCalledOnce();
      expect(api.updatePrinter).not.toHaveBeenCalled();
      expect(text(el, sel("pair-again-done"))).toBe(
        fill("printers.pair_again_done", { printer: off.name }),
      );
    });
  });
});

describe("Bluetooth calibration transport outcomes", () => {
  const TRANSPORT_FAILURE = "print_job.delivery_failed";
  const bluetoothPrinter: Printer = {
    ...printers[0]!,
    id: "p5",
    name: "Bar Bluetooth",
    transport: "bluetooth",
    host: null,
    port: null,
    localKey: "5A:4A:45:D4:FB:BB",
  };
  const job = (over: Partial<PrintJobRow>): PrintJobRow => ({
    id: "j11",
    printerId: "p5",
    printerName: "Bar Bluetooth",
    status: "queued",
    canResend: false,
    attempts: 0,
    lastError: null,
    createdAt: "2026-09-29T17:00:00.000Z",
    deliveredAt: null,
    reprintRule: "own",
    reprintPrinterIds: [],
    stuck: false,
    ...over,
  });
  const ended = job({
    status: "failed",
    canResend: true,
    attempts: 5,
    lastError: TRANSPORT_FAILURE,
  });

  async function mountWith(
    overrides: Partial<DashboardApi> = {},
    theme: "light" | "dark" = "light",
  ) {
    const api = stubApi({
      listPrinters: vi.fn().mockResolvedValue([...printers, bluetoothPrinter]),
      ...overrides,
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api }, theme);
    await flush(el);
    return { el, api };
  }

  const calibrationAlert = (el: PrintersScreen) =>
    formMessageOf(
      q(el, footerOf("edit-printer-modal")) as HTMLElementTagNameMap["wt-form-actions"],
    );

  it("shows the transport reason for a failed calibration print", async () => {
    const { el } = await mountWith({
      testPrint: vi.fn().mockResolvedValue({ jobId: "j11" }),
      listRecentJobs: vi.fn().mockResolvedValueOnce([]).mockResolvedValue([ended]),
    });
    await openPrinter(el, "p5");
    expect(await calibrationAlert(el)).toBeNull();

    q(el, "[data-test=print-ruler-p5]")!.click();
    await flush(el);

    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      t("printers.calibration_job_failed").replace("{reason}", codeMessage(TRANSPORT_FAILURE)),
    );
    expect((await calibrationAlert(el))!.getAttribute("role")).toBe("alert");
  });

  it("uses safe wording for an unrecognised calibration failure", async () => {
    const offline = job({ id: "j9", printerId: "p1", status: "failed", lastError: "offline" });
    const { el } = await mountWith({
      listRecentJobs: vi.fn().mockResolvedValueOnce([]).mockResolvedValue([offline]),
    });
    await openPrinter(el, "p1");
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);

    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      fill("printers.calibration_job_failed", { reason: codeMessage("print_job.delivery_failed") }),
    );
  });

  it("says nothing about a calibration print while it waits or once it printed, nor about one another dialog sent", async () => {
    const rows = vi
      .fn()
      .mockResolvedValueOnce([ended])
      .mockResolvedValueOnce([job({ id: "j10", status: "queued" }), ended])
      .mockResolvedValueOnce([job({ id: "j10", status: "done" }), ended])
      .mockResolvedValue([job({ id: "j10", status: "failed", lastError: "paper out" }), ended]);
    const { el } = await mountWith({ listRecentJobs: rows });
    await openPrinter(el, "p5");
    // A failed job this dialog did not send is not its print.
    expect(await calibrationAlert(el)).toBeNull();
    q(el, "[data-test=print-sample-receipt-p5]")!.click();
    await flush(el);
    expect(await calibrationAlert(el)).toBeNull();
    q(el, "[data-test=print-sample-receipt-p5]")!.click();
    await flush(el);
    expect(await calibrationAlert(el)).toBeNull();
    q(el, "[data-test=print-sample-receipt-p5]")!.click();
    await flush(el);
    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      fill("printers.calibration_job_failed", { reason: codeMessage("print_job.delivery_failed") }),
    );
  });

  it("keeps the latest calibration print when an earlier one's reply arrives after it", async () => {
    let releaseFirst!: () => void;
    const { el } = await mountWith({
      testPrint: vi.fn().mockReturnValueOnce(
        new Promise((resolve) => {
          releaseFirst = () => resolve({ jobId: "j9" });
        }),
      ),
      sampleReceipt: vi.fn().mockResolvedValue({ jobId: "j10" }),
      listRecentJobs: vi
        .fn()
        .mockResolvedValue([
          job({ id: "j9", printerId: "p1", status: "failed", lastError: "FIRST" }),
          job({ id: "j10", printerId: "p1", status: "done" }),
        ]),
    });
    await openPrinter(el, "p1");
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);

    releaseFirst();
    await flush(el);

    expect(await calibrationAlert(el)).toBeNull();
  });

  it("shows an earlier calibration print's reply when a later print was refused", async () => {
    const firstReason = "print_job.connection_refused";
    const secondReason = "print_job.stopped_answering";
    let releaseSecond!: () => void;
    const { el } = await mountWith({
      testPrint: vi
        .fn()
        .mockResolvedValueOnce({ jobId: "j8" })
        .mockReturnValueOnce(
          new Promise((resolve) => {
            releaseSecond = () => resolve({ jobId: "j9" });
          }),
        ),
      sampleReceipt: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
      listRecentJobs: vi
        .fn()
        .mockResolvedValue([
          job({ id: "j8", printerId: "p1", status: "failed", lastError: firstReason }),
          job({ id: "j9", printerId: "p1", status: "failed", lastError: secondReason }),
        ]),
    });
    await openPrinter(el, "p1");
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      fill("printers.calibration_job_failed", {
        reason: codeMessage(firstReason),
      }),
    );
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);

    releaseSecond();
    await flush(el);

    const failed = fill("printers.calibration_job_failed", { reason: codeMessage(secondReason) });
    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      `${codeMessage("printer.not_found")} ${failed}`,
    );
  });

  it("does not show raw diagnostics with replacement patterns in calibration", async () => {
    const reason = "write failed: $& cost $$5 $' $`";
    const { el } = await mountWith({
      listRecentJobs: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValue([
          job({ id: "j9", printerId: "p1", status: "failed", lastError: reason }),
        ]),
    });
    await openPrinter(el, "p1");
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);

    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      fill("printers.calibration_job_failed", { reason: codeMessage("print_job.delivery_failed") }),
    );
  });

  it("forgets the calibration print when the dialog closes", async () => {
    const { el } = await mountWith({
      listRecentJobs: vi.fn().mockResolvedValue([job({ ...ended, id: "drawer-test" })]),
    });
    await openPrinter(el, "p5");
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await flush(el);
    await openPrinter(el, "p5");
    for (let step = 1; step < 3; step++) {
      q(el, "[data-test=calibration-next]")!.click();
      await flush(el);
    }
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    q(el, "[data-test=test-printer-drawer]")!.click();
    await flush(el);
    expect(await calibrationAlert(el)).not.toBeNull();

    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await flush(el);
    await openPrinter(el, "p5");
    expect(await calibrationAlert(el)).toBeNull();
  });

  it("does not say on Bluetooth printer details or during calibration that printing is unavailable", async () => {
    const { el } = await mountWith();
    await selectTab(el, "printers");
    printerRowLink(el, "p5").click();
    await flush(el);
    expect(q(el, "[data-test=printer-section-calibration]")).not.toBeNull();
    expect(q(el, "[data-test=bluetooth-printing-unavailable]")).toBeNull();
    await flush(el);
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    expect(q(el, "[data-test=calibration-next]")).not.toBeNull();
    expect(q(el, "[data-test=bluetooth-printing-unavailable]")).toBeNull();
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await flush(el);

    await openPrinter(el, "p1");
    expect(q(el, "[data-test=bluetooth-printing-unavailable]")).toBeNull();
  });

  it("does not say on a Bluetooth printer's row in the printers list that printing to it is unavailable", async () => {
    const before = currentLocale();
    setLocale("en");
    try {
      const { el } = await mountWith();
      await selectTab(el, "printers");
      expect(q(el, "[data-test=printer-row-p5]")).not.toBeNull();
      expect(q(el, "[data-test=printer-bluetooth-unavailable-p5]")).toBeNull();
      expect(q(el, "[data-test=printer-bluetooth-unavailable-p1]")).toBeNull();
    } finally {
      setLocale(before);
    }
  });

  for (const theme of ["light", "dark"] as const)
    for (const locale of ["en", "es-ES"] as const) {
      it.each([390, 1280])(
        `explains drawer expiry and invisible printer waits in ${locale} ${theme} at %ipx`,
        async (width) => {
          const before = currentLocale();
          setLocale(locale);
          await page.viewport(width, 900);
          try {
            const { el } = await mountWith(
              {
                listRecentJobs: vi.fn().mockResolvedValue([
                  job({
                    id: "closed",
                    status: "failed",
                    attempts: 5,
                    lastError: "print_job.day_closed",
                    canResend: true,
                    reprintPrinterIds: ["p1"],
                  }),
                  job({
                    id: "retry",
                    printout: { kind: "kitchen_ticket" },
                    attempts: 6,
                    stuck: true,
                    lastError: "print_job.connection_refused",
                    waitReason: "print_job.connection_refused",
                  }),
                  job({ id: "expired", status: "failed", lastError: "print_job.drawer_expired" }),
                  job({
                    id: "unknown",
                    status: "failed",
                    lastError: "print_job.drawer_outcome_unknown",
                  }),
                  job({
                    id: "waiting",
                    status: "failed",
                    attempts: 1,
                    lastError: "paper out",
                    waitReason: "printer.not_visible",
                  }),
                ]),
              },
              theme,
            );
            await selectTab(el, "queue");
            const table = q(el, "[data-test=jobs-table]")!;
            await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
            expect(text(el, "[data-test=job-error-closed]")).toBe(
              locale === "en"
                ? "The business day ended. This job won’t be retried."
                : codeMessage("print_job.day_closed"),
            );
            expect(q(el, "[data-test=move-printout-closed]")).toBeNull();
            if (width === 1280) expect(text(el, "[data-test=job-attempts-closed]")).toBe("—");
            expect(text(el, "[data-test=job-status-retry]")).toBe(jobStatusName("queued"));
            expect(text(el, "[data-test=job-send-attempts-retry]")).toBe(
              `${fill("printers.job_connection_refused_details", { printer: "Bar Bluetooth" })} ${fill("printers.job_tries", { count: "6" })}`,
            );
            expect(q(el, "[data-test=job-wait-retry]")).toBeNull();
            expect(text(el, "[data-test=job-error-expired]")).toBe(
              locale === "en"
                ? "The drawer command expired before it was sent."
                : codeMessage("print_job.drawer_expired"),
            );
            expect(text(el, "[data-test=job-error-unknown]")).toBe(
              locale === "en"
                ? "No result was reported. The drawer may have opened. This command will not be retried."
                : codeMessage("print_job.drawer_outcome_unknown"),
            );
            expect(text(el, "[data-test=job-wait-waiting]")).toBe(
              locale === "en"
                ? "No print agent currently sees this printer."
                : codeMessage("printer.not_visible"),
            );
            expect(text(el, "[data-test=job-error-expired]")).not.toBe("print_job.drawer_expired");
            expect(text(el, "[data-test=job-error-unknown]")).not.toBe(
              "print_job.drawer_outcome_unknown",
            );
            expect(text(el, "[data-test=job-wait-waiting]")).not.toBe("printer.not_visible");
            if (width === 390) {
              expect(text(el, "[data-test=job-status-waiting]")).toBe(jobStatusName("failed"));
              expect(text(el, "[data-test=job-send-attempts-waiting]")).toContain(
                fill("printers.job_failed_details", { printer: "Bar Bluetooth" }),
              );
              expect(q(el, "[data-test=job-attempts-expired]")).toBeNull();
              expect(q(el, "[data-test=job-attempts-unknown]")).toBeNull();
            } else {
              expect(text(el, "[data-test=job-error-waiting]")).toBe(
                codeMessage("print_job.delivery_failed"),
              );
              expect(text(el, "[data-test=job-attempts-expired]")).toBe("0");
              expect(text(el, "[data-test=job-attempts-unknown]")).toBe("0");
            }
            expect(q(el, "[data-test=resend-job-expired]")).toBeNull();
            expect(q(el, "[data-test=resend-job-unknown]")).toBeNull();
          } finally {
            setLocale(before);
            await page.viewport(1280, 900);
          }
        },
      );
    }

  it("shows a transport failure and its actual attempt count", async () => {
    await showWideTables();
    const { el } = await mountWith({
      listRecentJobs: vi.fn().mockResolvedValue([ended, { ...jobs[0], attempts: 1 }]),
    });

    expect(text(el, "[data-test=job-error-j11]")).toBe(codeMessage(TRANSPORT_FAILURE));
    expect(text(el, "[data-test=job-attempts-j11]")).toBe("5");
    expect(text(el, "[data-test=job-send-attempts-j11]")).toBe(
      "La impresión falló en Bar Bluetooth. Se ha intentado 5 veces.",
    );
    expect(text(el, "[data-test=job-attempts-j1]")).toBe("1");
    expect(text(el, "[data-test=job-send-attempts-j1]")).toBe(
      `La impresión falló en Kitchen. ${t("printers.job_one_try")}`,
    );
  });
  for (const theme of ["light", "dark"] as const) {
    for (const locale of ["en", "es-ES"] as const) {
      it.each([390, 1280])(
        `shows a transport failure in ${locale} ${theme} at %ipx`,
        async (width) => {
          const before = currentLocale();
          await page.viewport(width, 900);
          setLocale(locale);
          try {
            const { el } = await mountWith(
              {
                listRecentJobs: vi.fn().mockResolvedValue([ended]),
              },
              theme,
            );
            await selectTab(el, "queue");
            const table = q(el, "[data-test=jobs-table]")!;
            await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
            if (width === 390) {
              expect(text(el, "[data-test=job-status-j11]")).toBe(jobStatusName("failed"));
              expect(q(el, "[data-test=job-attempts-j11]")).toBeNull();
              expect(text(el, "[data-test=job-send-attempts-j11]")).toContain(
                fill("printers.job_tries", { count: "5" }),
              );
            } else {
              expect(text(el, "[data-test=job-error-j11]")).toBe(codeMessage(TRANSPORT_FAILURE));
              expect(text(el, "[data-test=job-attempts-j11]")).toBe("5");
            }
            await page.screenshot({
              path: `__screenshots__/a984-jobs-${theme}-${locale}-${width}.png`,
            });
          } finally {
            setLocale(before);
            await page.viewport(1280, 900);
          }
        },
      );
    }
  }
});

describe("Print test page in a printer's row menu", () => {
  const sel = (test: string) => `[data-test="${test}"]`;
  const isDisabled = (el: PrintersScreen, test: string) =>
    q(el, sel(test))!.hasAttribute("disabled");

  async function mounted(overrides: Partial<DashboardApi> = {}) {
    const api = stubApi(overrides);
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    return { api, el };
  }

  it("sits after Edit and prints the page for that printer at once", async () => {
    const { api, el } = await mounted({
      printTestPage: vi.fn().mockResolvedValue({ jobId: "page-1" }),
    });
    const menu = q(el, sel("print-test-page-p1"))!.closest("dashboard-row-actions")!;
    expect(
      [...menu.querySelectorAll<HTMLElement>("a[href], wt-button")].map(
        (action) => action.dataset.test,
      ),
    ).toEqual(["edit-printer-p1", "print-test-page-p1", "delete-printer-p1"]);
    expect(text(el, sel("print-test-page-p1"))).toBe(t("printers.print_test_page"));
    expect(isDisabled(el, "print-test-page-p1")).toBe(false);

    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    expect(api.printTestPage).toHaveBeenCalledExactlyOnceWith("p1");
    expect(q(el, "wt-modal[open], wt-dialog[open]")).toBeNull();
  });

  it("is shown disabled for a switched-off printer, and pressing it sends nothing", async () => {
    const { api, el } = await mounted({ printTestPage: vi.fn() });
    expect(isDisabled(el, "print-test-page-p2")).toBe(true);
    q(el, sel("print-test-page-p2"))!.click();
    await flush(el);
    expect(api.printTestPage).not.toHaveBeenCalled();
  });

  it("cannot be pressed a second time while the first request is on its way", async () => {
    let answer!: (value: { jobId: string }) => void;
    const { api, el } = await mounted({
      printTestPage: vi.fn().mockReturnValue(
        new Promise<{ jobId: string }>((resolve) => {
          answer = resolve;
        }),
      ),
    });
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    expect(q(el, sel("print-test-page-p1"))!.hasAttribute("loading")).toBe(true);
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    expect(api.printTestPage).toHaveBeenCalledOnce();

    answer({ jobId: "page-1" });
    await flush(el);
    expect(q(el, sel("print-test-page-p1"))!.hasAttribute("loading")).toBe(false);
    expect(isDisabled(el, "print-test-page-p1")).toBe(false);
  });

  it("says the page was sent to the printer in a notice that fades", async () => {
    const { el } = await mounted({
      printTestPage: vi.fn().mockResolvedValue({ jobId: "page-1" }),
    });
    expect(q(el, sel("print-test-page-notice"))).toBeNull();
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);

    const notice = q(el, sel("print-test-page-notice")) as HTMLElement & { duration: number };
    expect(notice.localName).toBe("wt-notice");
    expect(notice.textContent!.trim()).toBe(
      t("printers.test_page_sent").replace("{name}", "Kitchen"),
    );
    expect(notice.duration).toBeGreaterThan(0);
    expect(q(el, "[role=alert]")).toBeNull();

    notice.dispatchEvent(
      new CustomEvent("wt-notice-gone", { bubbles: true, composed: true, detail: {} }),
    );
    await flush(el);
    expect(q(el, sel("print-test-page-notice"))).toBeNull();
  });

  it("gives a second success a notice of its own, which counts its time afresh", async () => {
    const { el } = await mounted({
      printTestPage: vi.fn().mockResolvedValue({ jobId: "page-1" }),
    });
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    const first = q(el, sel("print-test-page-notice"));
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    const second = q(el, sel("print-test-page-notice"));
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
  });

  it("shows a test page refusal on the first tab when the agent read fails", async () => {
    const api = stubApi({
      listAgents: vi.fn().mockRejectedValue({ code: "server.internal" }),
      printTestPage: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    expect(listRefusal(el)?.message).toBe(codeMessage("printer.not_found"));
  });

  it("shows a refusal's own message as an alert, not as a notice that fades", async () => {
    const { el } = await mounted({
      printTestPage: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    expect(listRefusal(el)?.getAttribute("role")).toBe("alert");
    expect(listRefusal(el)?.message).toBe(codeMessage("printer.not_found", currentLocale()));
    expect(q(el, sel("print-test-page-notice"))).toBeNull();
    expect(isDisabled(el, "print-test-page-p1")).toBe(false);
  });

  it("shows a row-menu test page refusal that arrives after switching to Jobs", async () => {
    let reject!: (error: unknown) => void;
    const { el } = await mounted({
      printTestPage: vi.fn().mockReturnValue(new Promise((_, fail) => (reject = fail))),
    });
    q(el, sel("print-test-page-p1"))!.click();
    await selectTab(el, "queue");
    reject({ code: "printer.not_found" });
    await flush(el);
    expect(jobsRefusal(el)?.message).toBe(codeMessage("printer.not_found"));
    const jobsTable = q(el, "[data-test=jobs-table]")!;
    await userEvent.fill(tableSearchInput(jobsTable.shadowRoot!), "Kitchen");
    expect(jobsRefusal(el)?.message).toBe(codeMessage("printer.not_found"));

    await selectTab(el, "printers");
    expect(listRefusal(el)?.message).toBe(codeMessage("printer.not_found"));
    expect(listRefusal(el)?.getAttribute("role")).toBe("group");
    expect(jobsRefusal(el)?.message).toBeUndefined();
  });

  it.each(["en-GB", "es-ES"] as const)(
    "is named differently from the calibration wizard's ruler button (%s)",
    (locale) => {
      const before = currentLocale();
      try {
        setLocale(locale);
        expect(t("printers.print_test_page")).not.toBe(t("printers.ruler_print"));
      } finally {
        setLocale(before);
      }
    },
  );
});

describe("portable printers, their QR label and their NFC sticker", () => {
  const PORTABLE_ID = "0b3f6c1e-2a4d-4e8f-9a1b-7c6d5e4f3a2b";
  const portable: Printer = {
    ...printers[0]!,
    id: PORTABLE_ID,
    name: "Floor handheld",
    portable: true,
    holder: { deviceId: "d7", deviceName: "Mobile 2", personName: "Ana" },
  };

  async function openDetails(api: DashboardApi, id: string): Promise<PrintersScreen> {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinterDetails(el, id);
    return el;
  }

  it("the portable switch saves", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinter(el, "p1");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    toggleSwitch(el, '[name="printer-portable"]', true);
    await flush(el);
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", { portable: true });
  });

  async function openLastStep(api: DashboardApi): Promise<PrintersScreen> {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinter(el, "p1");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    return el;
  }

  it("asks about portability first, without a hint", async () => {
    const el = await openLastStep(stubApi());
    const portable = q(
      el,
      "wt-segmented-control[name=printer-portable]",
    ) as HTMLElementTagNameMap["wt-segmented-control"];
    expect(portable.label).toBe(t("printers.portable_question"));
    expect(portable.hint).toBe("");
    expect(portable.value).toBe("no");
    const drawer = q(el, "wt-segmented-control[name=printer-cash-drawer]")!;
    expect(
      portable.compareDocumentPosition(drawer) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    expect(q(el, "[data-test=test-printer-drawer]")?.checkVisibility()).toBe(true);
  });

  it("shows Portable on the printer's details", async () => {
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue([portable, printers[1]]) });
    const el = await openDetails(api, PORTABLE_ID);
    const label = q(el, "[data-test=printer-portable]")!.previousElementSibling!;
    expect(label.textContent!.trim()).toBe(t("printers.details_portable"));
  });

  it("the detail says a printer is carried by one device at a time, and which device has it", async () => {
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue([portable, printers[1]]) });
    const el = await openDetails(api, PORTABLE_ID);
    expect(text(el, "[data-test=printer-portable]")).toBe(t("printers.yes"));
    expect(text(el, "[data-test=printer-holder]")).toBe(
      t("equipment.holder_with_person").replace("{device}", "Mobile 2").replace("{person}", "Ana"),
    );
  });

  it("a portable printer nobody carries says so, and the details of neither kind offer a label", async () => {
    const free = { ...portable, holder: null };
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue([free, printers[1]]) });
    const el = await openDetails(api, PORTABLE_ID);
    expect(text(el, "[data-test=printer-holder]")).toBe(t("equipment.holder_none"));
    expect(q(el, "[data-test=printer-status]")!.querySelector("[data-test*=label]")).toBeNull();
    const fixed = await openDetails(stubApi(), "p1");
    expect(text(fixed, "[data-test=printer-portable]")).toBe(t("printers.no"));
    expect(q(fixed, "[data-test=printer-holder]")).toBeNull();
  });

  const menuOf = (el: PrintersScreen, id: string) =>
    [
      ...q(el, `[data-test="print-test-page-${id}"]`)!
        .closest("dashboard-row-actions")!
        .querySelectorAll<HTMLElement>("a[href], wt-button"),
    ].map((action) => action.dataset["test"]!.replace(`-${id}`, ""));
  async function mountPrinters(rows: Printer[]): Promise<PrintersScreen> {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ listPrinters: vi.fn().mockResolvedValue(rows) }),
    });
    await flush(el);
    await selectTab(el, "printers");
    return el;
  }
  async function pressMenu(el: PrintersScreen, key: string): Promise<HTMLButtonElement> {
    const action = q(el, `[data-test="${key}-${PORTABLE_ID}"]`)!;
    const opener = action
      .closest("dashboard-row-actions")!
      .shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    await userEvent.click(page.elementLocator(opener));
    await userEvent.click(page.elementLocator(action.shadowRoot!.querySelector("button")!));
    await flush(el);
    return opener;
  }
  async function closedBackTo(el: PrintersScreen, close: string, opener: Element) {
    q(el, `[data-test=${close}]`)!.click();
    await vi.waitFor(() => expect(q(el, `[data-test=${close}]`)).toBeNull());
    await vi.waitFor(() => {
      let focused = document.activeElement;
      while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
      expect(focused).toBe(opener);
    });
  }

  it("the menu offers a portable printer its QR label, and an NFC sticker where the browser can write one", async () => {
    vi.stubGlobal("NDEFReader", undefined);
    try {
      let el = await mountPrinters([portable, printers[1]!]);
      expect(menuOf(el, PORTABLE_ID)).toEqual([
        "edit-printer",
        "print-test-page",
        "qr-label",
        "delete-printer",
      ]);
      expect(menuOf(el, printers[1]!.id)).toEqual([
        "edit-printer",
        "print-test-page",
        "delete-printer",
      ]);
      vi.stubGlobal("NDEFReader", class {});
      el = await mountPrinters([portable, printers[1]!]);
      expect(menuOf(el, PORTABLE_ID)).toEqual([
        "edit-printer",
        "print-test-page",
        "qr-label",
        "nfc-sticker",
        "delete-printer",
      ]);
      expect(text(el, `[data-test="qr-label-${PORTABLE_ID}"]`)).toBe(
        t("equipment.qr_label_dialog"),
      );
      expect(text(el, `[data-test="nfc-sticker-${PORTABLE_ID}"]`)).toBe(
        t("equipment.nfc_sticker_dialog"),
      );
      expect((q(el, `[data-test="qr-label-${PORTABLE_ID}"]`) as WtButton).icon).toBe(
        "menu-equipment-label",
      );
      expect((q(el, `[data-test="nfc-sticker-${PORTABLE_ID}"]`) as WtButton).icon).toBe(
        "menu-nfc-sticker",
      );
      expect(menuOf(el, printers[1]!.id)).toEqual([
        "edit-printer",
        "print-test-page",
        "delete-printer",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("the label modal shows the exact code text formatEquipmentCode gives for this printer, and its QR image decodes to that text", async () => {
    const el = await mountPrinters([portable, printers[1]!]);
    const opener = await pressMenu(el, "qr-label");
    await vi.waitFor(() => expect(q(el, "[data-test=equipment-label-qr]")).not.toBeNull());
    q(el, "[data-test=show-equipment-code]")!.click();
    await flush(el);
    const code = formatEquipmentCode("printer", PORTABLE_ID);
    expect(text(el, "[data-test=equipment-label-code]")).toBe(code);
    expect(text(el, "[data-test=equipment-label-name]")).toBe("Floor handheld");
    const qr = q(el, "[data-test=equipment-label-qr]") as HTMLImageElement;
    expect(await decodeQrImage(qr.src)).toBe(code);
    expect(q(el, "dashboard-equipment-nfc-sticker")).toBeNull();
    await closedBackTo(el, "close-equipment-label", opener);
  });

  it("prints the label: its QR, its code and the printer's name", async () => {
    const el = await mountPrinters([portable, printers[1]!]);
    await pressMenu(el, "qr-label");
    await vi.waitFor(() => expect(q(el, "[data-test=equipment-label-qr]")).not.toBeNull());
    await vi.waitFor(() =>
      expect(q(el, "[data-test=print-label-on-this-computer]")).not.toBeNull(),
    );
    const label = q(el, "dashboard-equipment-qr-label") as HTMLElement & {
      print: (label: { qr: string; code: string; name: string }) => void;
    };
    const print = vi.fn();
    label.print = print;
    q(el, "[data-test=print-label-on-this-computer]")!.click();
    expect(print).toHaveBeenCalledExactlyOnceWith({
      qr: (q(el, "[data-test=equipment-label-qr]") as HTMLImageElement).src,
      code: formatEquipmentCode("printer", PORTABLE_ID),
      name: "Floor handheld",
    });
  });

  it("NFC sticker writes at once, while the menu press still counts as the person's own act", async () => {
    const writes: { data: string; active: boolean }[] = [];
    vi.stubGlobal(
      "NDEFReader",
      class {
        scan = () => Promise.resolve();
        write(message: { records: { data: string }[] }) {
          writes.push({
            data: message.records[0]!.data,
            active: navigator.userActivation.isActive,
          });
          return new Promise<void>(() => {});
        }
      },
    );
    try {
      const el = await mountPrinters([portable, printers[1]!]);
      const opener = await pressMenu(el, "nfc-sticker");
      expect(writes).toEqual([{ data: formatEquipmentCode("printer", PORTABLE_ID), active: true }]);
      expect(text(el, "[data-test=equipment-nfc-message]")).toBe(t("equipment.nfc_ready"));
      expect(q(el, "dashboard-equipment-qr-label")).toBeNull();
      await closedBackTo(el, "close-equipment-nfc", opener);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe.each(["en", "es-ES"] as const)("printer page actions (%s)", (locale) => {
  it.each([
    [390, 310],
    [641, 561],
    [800, 420],
    [1280, 900],
  ])("keeps the actions clear of the tabs at %i px", async (viewport, width) => {
    const before = currentLocale();
    await page.viewport(viewport, 900);
    setLocale(locale);
    try {
      const { el, host } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
        api: stubApi(),
      });
      host.style.width = `${width}px`;
      await flush(el);
      const tabs = q(el, "wt-tabs")!.shadowRoot!;
      const strip = tabs.querySelector("[role=tablist]")!.getBoundingClientRect();
      const add = q(el, "[data-test=open-add-printer]")!;
      const bounds = add.getBoundingClientRect();
      const title = q(el, "h1")!.getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(title.right);
      expect(bounds.right).toBeLessThanOrEqual(host.getBoundingClientRect().right);
      expect(bounds.bottom).toBeLessThanOrEqual(strip.top);
      await selectTab(el, "agents");
      const agent = q(el, "[data-test=open-add-agent]")!;
      expect(agent.getBoundingClientRect().top).toBeGreaterThanOrEqual(strip.bottom);
      expect(agent.getBoundingClientRect().right).toBeLessThanOrEqual(
        host.getBoundingClientRect().right,
      );
      await selectTab(el, "queue");
      expect(agent.checkVisibility()).toBe(false);
      expect(add.checkVisibility()).toBe(true);
    } finally {
      setLocale(before);
      await page.viewport(1280, 900);
    }
  });
});

describe("Deleting a printer", () => {
  type Dialog = HTMLElementTagNameMap["wt-delete-dialog"];
  const impactOf = (id: string, name: string, extra: Partial<DeleteImpact> = {}): DeleteImpact => ({
    target: { id, name },
    refusals: [],
    ends: [],
    removes: [],
    ...extra,
  });
  // The shape `printerDeleteRules` (apps/server/src/printer-delete.ts) answers for a portable
  // drawer printer that a handheld chooses, a till inherits through its profile's defaults, and a
  // station prints to.
  const kitchenImpact = impactOf("p1", "Kitchen", {
    ends: [
      { key: "print_jobs", count: 3, targets: [] },
      { key: "invoice_receipts", count: 1, targets: [] },
      { key: "portable_holder", count: 1, targets: [{ id: "d-ana", name: "Handheld Ana" }] },
    ],
    removes: [
      { key: "device_cash_drawer", count: 1, targets: [{ id: "d-ana", name: "Handheld Ana" }] },
      { key: "profile_cash_drawer", count: 1, targets: [{ id: "dp1", name: "Waitstaff" }] },
      { key: "profile_cash_drawer_default", count: 1, targets: [{ id: "dp1", name: "Waitstaff" }] },
      { key: "device_cash_drawer_default", count: 1, targets: [{ id: "d-bar", name: "Bar till" }] },
      { key: "station_printers", count: 1, targets: [{ id: "s1", name: "Grill" }] },
    ],
  });
  type Deferred<T> = {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (error: unknown) => void;
  };
  function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  }
  const dialogOf = (el: PrintersScreen) =>
    el.shadowRoot!.querySelector<Dialog>("wt-delete-dialog[data-test=delete-printer-dialog]");
  const confirmOf = (el: PrintersScreen) =>
    dialogOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!;
  const linesOf = (el: PrintersScreen) =>
    [...dialogOf(el)!.shadowRoot!.querySelectorAll("li")].map((li) => li.textContent!.trim());
  const refusalShown = (el: PrintersScreen) => [
    ...[...el.shadowRoot!.querySelectorAll("p.error[role=alert]")].map((p) =>
      p.textContent!.trim(),
    ),
    ...[
      ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-banner"]>(
        "#printers-table wt-banner",
      ),
    ].map((banner) => banner.message),
  ];

  beforeEach(() => {
    history.replaceState(null, "", "/printers");
  });

  async function mounted(overrides: Partial<DashboardApi> = {}) {
    const api = stubApi({
      getPrinterDeleteImpact: vi.fn(async (id: string) =>
        id === "p1" ? kitchenImpact : impactOf(id, printers.find((p) => p.id === id)!.name),
      ),
      deletePrinter: vi.fn(async (id: string) => impactOf(id, "")),
      ...overrides,
    });
    const { el } = await mountSharedPrinter(api);
    await flush(el);
    await selectTab(el, "printers");
    return { api, el };
  }

  async function openDelete(el: PrintersScreen, id: string): Promise<void> {
    q(el, `[data-test="delete-printer-${id}"]`)!.click();
    await flush(el);
  }

  async function cancelDelete(el: PrintersScreen): Promise<void> {
    const closed = dialogClosed(dialogOf(el)!);
    dialogOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-cancel]")!.click();
    await closed;
    await flush(el);
  }

  it("offers Delete for both a switched-on and a system-switched-off printer", async () => {
    const { el } = await mounted();
    for (const id of ["p1", "p2"]) {
      const menu = q(el, `[data-test="delete-printer-${id}"]`)!.closest("dashboard-row-actions")!;
      expect(menu.querySelector(`[data-test="deactivate-printer-${id}"]`)).toBeNull();
      expect(q(el, `[data-test="delete-printer-${id}"]`)!.hasAttribute("disabled")).toBe(false);
    }
    expect(q(el, "[data-test=delete-printer-dialog]")?.hasAttribute("open") ?? false).toBe(false);
  });

  it("opens on the printer with Delete quiet and disabled until its impact is read, then danger", async () => {
    const read = deferred<DeleteImpact>();
    const { api, el } = await mounted({ getPrinterDeleteImpact: vi.fn(() => read.promise) });
    await openDelete(el, "p1");

    expect(api.getPrinterDeleteImpact).toHaveBeenCalledWith("p1");
    expect(dialogOf(el)!.open).toBe(true);
    expect(dialogOf(el)!.loading).toBe(true);
    expect(dialogOf(el)!.shadowRoot!.querySelector("wt-modal")!.heading).toBe("¿Eliminar Kitchen?");
    expect(confirmOf(el).getAttribute("variant")).toBe("secondary");
    expect(confirmOf(el).hasAttribute("disabled")).toBe(true);

    read.resolve(kitchenImpact);
    await flush(el);
    expect(dialogOf(el)!.loading).toBe(false);
    expect(confirmOf(el).getAttribute("variant")).toBe("danger");
    expect(confirmOf(el).hasAttribute("disabled")).toBe(false);
  });

  it("summarises printer assignments and ends only the pending jobs", async () => {
    const { el } = await mounted();
    await openDelete(el, "p1");
    const root = dialogOf(el)!.shadowRoot!;
    expect(linesOf(el)).toEqual(["3 trabajos de impresión pendientes"]);
    expect(root.textContent).toContain(
      "Se quitará de Handheld Ana, de Bar till, del perfil Waitstaff y de la estación Grill.",
    );
    expect(root.querySelector("[data-target], [data-irreversible]")).toBeNull();
  });

  it.each([
    {
      devices: [{ id: "d-bar", name: "Bar till" }],
      locale: "en-GB",
      warning: "This drawer has a balance or an unfinished count.",
    },
    { devices: [], locale: "es-ES", warning: "Este cajón tiene saldo o un recuento pendiente." },
  ] as const)(
    "shows Close first guidance immediately for a printer with an unfinished drawer",
    async ({ devices, locale, warning }) => {
      setLocale(locale);
      const { el, api } = await mounted({
        getPrinterDeleteImpact: vi.fn(async () => ({
          ...kitchenImpact,
          drawerClose: { devices: [...devices] },
        })),
      });
      await openDelete(el, "p1");
      const root = dialogOf(el)!.shadowRoot!;
      expect(confirmOf(el).textContent?.trim()).toBe(t("printers.drawer_delete_anyway"));
      expect(root.querySelector("[data-test=delete-cancel]")?.textContent?.trim()).toBe(
        t("printers.drawer_delete_stop"),
      );
      const guidance = root.querySelector('[data-test="delete-guidance"]')!;
      expect(guidance.previousElementSibling?.textContent?.trim()).toBe(warning);
      expect(guidance.textContent).toContain(t("printers.drawer_delete_close_first"));
      expect(root.querySelector("[data-test=delete-alternative]")).toBeNull();
      if (devices.length > 0) {
        expect(guidance.textContent).toContain("Bar till");
      } else {
        expect(guidance.querySelector("a")?.getAttribute("href")).toBe("/devices");
      }
      expect(api.deletePrinter).not.toHaveBeenCalled();
    },
  );

  it("says the drawer setting is off and links to Edit under Close first", async () => {
    const { el } = await mounted({
      getPrinterDeleteImpact: vi.fn(async () => ({
        ...kitchenImpact,
        drawerClose: { devices: [], needsDrawerSetting: true as const },
      })),
    });
    await openDelete(el, "p1");
    const root = dialogOf(el)!.shadowRoot!;
    const guidance = root.querySelector('[data-test="delete-guidance"]')!;
    expect(guidance.textContent).toContain(t("printers.drawer_delete_close_first"));
    expect(guidance.textContent).toContain(t("printers.drawer_delete_attach"));
    expect(guidance.querySelector("a")?.getAttribute("href")).toBe(
      "/printers/view/printers/printer/p1/editor/edit",
    );
  });

  it("draws a target's name as text, not markup", async () => {
    const { el } = await mounted({
      getPrinterDeleteImpact: vi.fn(async () =>
        impactOf("p1", "Kitchen", {
          removes: [
            { key: "station_printers", count: 1, targets: [{ id: "s1", name: "<b>Grill</b>" }] },
          ],
        }),
      ),
    });
    await openDelete(el, "p1");
    const root = dialogOf(el)!.shadowRoot!;
    expect(root.textContent).toContain("Se quitará de la estación <b>Grill</b>.");
    expect(root.querySelector("b")).toBeNull();
  });

  it("a double press sends one delete", async () => {
    const sent = deferred<DeleteImpact>();
    const { api, el } = await mounted({ deletePrinter: vi.fn(() => sent.promise) });
    await openDelete(el, "p1");
    confirmOf(el).click();
    confirmOf(el).click();
    await flush(el);
    confirmOf(el).click();
    expect(api.deletePrinter).toHaveBeenCalledTimes(1);
    expect(api.deletePrinter).toHaveBeenCalledWith("p1");
    sent.resolve(kitchenImpact);
    await flush(el);
  });

  it("a confirmation naming another printer than the dialog's sends nothing", async () => {
    const { api, el } = await mounted();
    await openDelete(el, "p1");
    dialogOf(el)!.dispatchEvent(
      new CustomEvent("wt-delete-confirm", {
        detail: { id: "p2" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(api.deletePrinter).not.toHaveBeenCalled();
    expect(dialogOf(el)!.submitting).toBe(false);
  });

  it("a delete that succeeds closes the dialog and the row, then reads the lists again", async () => {
    const { api, el } = await mounted();
    await openDelete(el, "p1");
    vi.mocked(api.listPrinters).mockResolvedValue(printers.filter((p) => p.id !== "p1"));
    const reads = vi.mocked(api.listPrinters).mock.calls.length;
    confirmOf(el).click();
    await flush(el);

    expect(dialogOf(el)?.open ?? false).toBe(false);
    expect(q(el, "[data-test=delete-printer-p1]")).toBeNull();
    expect(api.listPrinters).toHaveBeenCalledTimes(reads + 1);
    expect(q(el, "[data-test=printer-row-p1]")).toBeNull();
  });

  it("keeps the first Bluetooth deletion warning after another printer is deleted", async () => {
    const bluetooth: Printer[] = printers.slice(0, 2).map((printer, index) => ({
      ...printer,
      transport: "bluetooth",
      localKey: `00:11:22:33:44:0${index}`,
    }));
    const { api, el } = await mounted({
      listPrinters: vi.fn(async () => bluetooth),
      deletePrinter: vi.fn(async (id: string) => ({
        ...impactOf(id, bluetooth.find((printer) => printer.id === id)!.name),
        bluetoothUnpair: {
          commands: [],
          warnings: [{ agentName: id === "p1" ? "Bar box" : "Kitchen box" }],
        },
      })),
    });
    for (const [index, printer] of bluetooth.entries()) {
      await openDelete(el, printer.id);
      vi.mocked(api.listPrinters).mockResolvedValue(bluetooth.slice(index + 1));
      confirmOf(el).click();
      await flush(el);
      expect(text(el, "[data-test=bluetooth-delete-warning]") ?? "", printer.id).toContain(
        "Bar box",
      );
    }
    expect(text(el, "[data-test=bluetooth-delete-warning]:last-child")).toContain("Kitchen box");
  });

  it.each(["failed", "unanswered", "page left"] as const)(
    "follows an unpair after Delete (%s)",
    async (outcome) => {
      const address = "00:11:22:33:44:55";
      const command = {
        id: "remove-bt",
        kind: "forget" as const,
        address,
        state: "pending" as const,
        expiresInMs: 9_000,
      };
      const reported = {
        agentId: "a1",
        agentName: "Kitchen box",
        localKey: address,
        transport: "bluetooth" as const,
        seenNow: true,
        alreadyRegistered: true,
        printerId: "p1",
        paired: true as const,
        lastSeenAt: "2026-11-20T18:00:00.000Z",
      };
      const removed = { ...reported, alreadyRegistered: false, printerId: null };
      const failed = (id: string): DiscoveredPrinter[] => [
        { ...removed, bluetoothCommand: { ...command, id, state: "failed" } },
      ];
      const discover = vi.fn(async (): Promise<DiscoveredPrinter[]> => [reported]);
      const { api, el } = await mounted({
        listPrinters: vi.fn(async (): Promise<Printer[]> => [
          { ...printers[0]!, transport: "bluetooth", localKey: address },
        ]),
        listDiscoveredPrinters: discover,
        deletePrinter: vi.fn(async () => ({
          ...kitchenImpact,
          bluetoothUnpair: {
            commands: [{ agentId: "a1", agentName: "Kitchen box", command }],
            warnings: [],
          },
        })),
      });
      await openDelete(el, "p1");
      vi.mocked(api.listPrinters).mockResolvedValue([]);
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      try {
        confirmOf(el).click();
        await flush(el);
        discover.mockResolvedValue([removed]);
        q(el, "[data-test=open-add-printer]")!.click();
        await flush(el);
        expect(q(el, '[data-test="forget-device-a1:00:11:22:33:44:55"]')).toBeNull();
        await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");

        if (outcome === "failed") {
          discover.mockRejectedValueOnce({ code: "connection.failed" });
          await vi.advanceTimersByTimeAsync(3000);
          await flush(el);
          expect(q(el, "[data-test=printer-refresh-error]")).not.toBeNull();
        }

        discover.mockResolvedValue(failed("older"));
        await vi.advanceTimersByTimeAsync(3000);
        await flush(el);
        expect(q(el, "[data-test=bluetooth-delete-warning]")).toBeNull();

        if (outcome === "page left") {
          const reads = discover.mock.calls.length;
          el.remove();
          await vi.advanceTimersByTimeAsync(3000);
          expect(discover).toHaveBeenCalledTimes(reads);
          return;
        }

        if (outcome === "failed") {
          expect(readPanels(el.shadowRoot!)).toEqual([]);
          discover.mockResolvedValue(failed(command.id));
          await vi.advanceTimersByTimeAsync(3000);
        } else {
          const stalled = deferred<DiscoveredPrinter[]>();
          discover.mockReturnValue(stalled.promise);
          await vi.advanceTimersByTimeAsync(9000);
          expect(q(el, "[data-test=bluetooth-delete-warning]")).not.toBeNull();
          stalled.resolve([]);
        }
        await flush(el);
        expect(text(el, "[data-test=bluetooth-delete-warning]")).toContain("Kitchen box");
        expect(q(el, "[data-test=printer-row-p1]")).toBeNull();
      } finally {
        el.remove();
        vi.useRealTimers();
      }
    },
  );

  it("a refresh that fails after the delete shows the failed read and offers no second Delete", async () => {
    const { api, el } = await mounted();
    await openDelete(el, "p1");
    vi.mocked(api.listPrinters).mockRejectedValue(
      Object.assign(new Error("x"), { code: "connection.failed" }),
    );
    confirmOf(el).click();
    await flush(el);

    expect(dialogOf(el)?.open ?? false).toBe(false);
    expect(panelWords(tabPanel(el))).toBe(unreachable());
    expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);
    expect(q(el, "[data-test=delete-printer-p1]")).toBeNull();
    expect(api.deletePrinter).toHaveBeenCalledTimes(1);
  });

  it("a refused delete keeps the dialog with its message, and Delete itself tries again", async () => {
    const deletePrinter = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("x"), { code: "connection.failed" }))
      .mockResolvedValueOnce(kitchenImpact);
    const { el } = await mounted({ deletePrinter });
    await openDelete(el, "p1");
    confirmOf(el).click();
    await flush(el);

    expect(dialogOf(el)!.open).toBe(true);
    expect(dialogOf(el)!.actionError).toBe(codeMessage("connection.failed"));
    expect(dialogOf(el)!.submitting).toBe(false);
    expect(confirmOf(el).hasAttribute("disabled")).toBe(false);
    confirmOf(el).click();
    await flush(el);
    expect(deletePrinter).toHaveBeenCalledTimes(2);
    expect(dialogOf(el)?.open ?? false).toBe(false);
  });

  it("a delete answered not-found closes the dialog and says the printer no longer exists", async () => {
    const { el } = await mounted({
      deletePrinter: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("x"), { code: "printer.not_found" })),
    });
    await openDelete(el, "p1");
    confirmOf(el).click();
    await flush(el);
    expect(dialogOf(el)?.open ?? false).toBe(false);
    const table =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>("#printers-table")!;
    const panel = () =>
      table.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        "wt-banner[variant=floating-dismissible]",
      );
    expect(panel()?.message).toBe(codeMessage("printer.not_found"));
    const search =
      table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input.table-search")!;
    await search.updateComplete;
    await userEvent.fill(search.shadowRoot!.querySelector("input")!, "Other printer");
    await flush(el);
    expect(panel()).toBeNull();
  });

  it("an impact read answered not-found closes the dialog with the same refusal", async () => {
    const { api, el } = await mounted({
      getPrinterDeleteImpact: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("x"), { code: "printer.not_found" })),
    });
    await openDelete(el, "p1");
    expect(dialogOf(el)?.open ?? false).toBe(false);
    expect(refusalShown(el)).toContain(codeMessage("printer.not_found"));
    expect(api.deletePrinter).not.toHaveBeenCalled();
  });

  it("a failed read offers Retry, which reads again and clears it", async () => {
    const getPrinterDeleteImpact = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("x"), { code: "connection.failed" }))
      .mockResolvedValueOnce(kitchenImpact);
    const { el } = await mounted({ getPrinterDeleteImpact });
    await openDelete(el, "p1");
    expect(dialogOf(el)!.readError).toBe("No se puede conectar con el servidor.");
    expect(confirmOf(el).hasAttribute("disabled")).toBe(true);

    dialogOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await flush(el);
    expect(getPrinterDeleteImpact).toHaveBeenCalledTimes(2);
    expect(dialogOf(el)!.readError).toBe("");
    expect(confirmOf(el).hasAttribute("disabled")).toBe(false);
  });

  it("a device change re-reads the impact in the background, leaving Delete usable and a refused delete's message shown", async () => {
    const liveData = new LiveData();
    const getPrinterDeleteImpact = vi.fn().mockResolvedValue(kitchenImpact);
    const { el } = await mounted({
      liveData,
      getPrinterDeleteImpact,
      deletePrinter: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("x"), { code: "connection.failed" })),
    } as Partial<DashboardApi>);
    await openDelete(el, "p1");
    confirmOf(el).click();
    await flush(el);
    expect(dialogOf(el)!.actionError).toBe(codeMessage("connection.failed"));
    const reads = getPrinterDeleteImpact.mock.calls.length;

    const reread = deferred<DeleteImpact>();
    getPrinterDeleteImpact.mockReturnValueOnce(reread.promise);
    liveData.invalidate([{ type: "devices", id: "d-bar" }]);
    await vi.waitFor(() => expect(getPrinterDeleteImpact).toHaveBeenCalledTimes(reads + 1));
    await flush(el);
    expect(dialogOf(el)!.loading).toBe(false);
    expect(dialogOf(el)!.impact).toBe(kitchenImpact);
    expect(confirmOf(el).getAttribute("variant")).toBe("danger");
    expect(confirmOf(el).hasAttribute("disabled")).toBe(false);
    expect(dialogOf(el)!.actionError).toBe(codeMessage("connection.failed"));

    const moved = {
      ...kitchenImpact,
      target: { ...kitchenImpact.target, name: "Kitchen pass" },
      removes: kitchenImpact.removes.slice(0, -2),
    };
    reread.resolve(moved);
    await vi.waitFor(() => expect(dialogOf(el)!.impact).toBe(moved));
    await flush(el);
    expect(dialogOf(el)!.shadowRoot!.querySelector("wt-modal")!.heading).toBe(
      "¿Eliminar Kitchen pass?",
    );
    expect(confirmOf(el).hasAttribute("disabled")).toBe(false);
    expect(dialogOf(el)!.actionError).toBe(codeMessage("connection.failed"));
  });

  it("a live read after a refused delete clears only a read's failure", async () => {
    const liveData = new LiveData();
    const getPrinterDeleteImpact = vi.fn().mockResolvedValue(kitchenImpact);
    const { el } = await mounted({
      liveData,
      getPrinterDeleteImpact,
      deletePrinter: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("x"), { code: "connection.failed" })),
    } as Partial<DashboardApi>);
    await openDelete(el, "p1");
    confirmOf(el).click();
    await flush(el);
    expect(dialogOf(el)!.actionError).toBe(codeMessage("connection.failed"));

    getPrinterDeleteImpact.mockRejectedValueOnce(
      Object.assign(new Error("x"), { code: "server.unavailable" }),
    );
    liveData.invalidate([{ type: "print_jobs", id: "j9" }]);
    await vi.waitFor(() => expect(dialogOf(el)!.readError).toBe(t("action.delete_preview_error")));
    expect(dialogOf(el)!.actionError).toBe(codeMessage("connection.failed"));

    liveData.invalidate([{ type: "print_jobs", id: "j9" }]);
    await vi.waitFor(() => expect(dialogOf(el)!.readError).toBe(""));
    expect(dialogOf(el)!.actionError).toBe(codeMessage("connection.failed"));
  });

  it("a read for an earlier printer never lands on the next one's dialog", async () => {
    const reads = new Map<string, Deferred<DeleteImpact>>();
    const { api, el } = await mounted({
      getPrinterDeleteImpact: vi.fn((id: string) => {
        const read = deferred<DeleteImpact>();
        reads.set(id, read);
        return read.promise;
      }),
    });
    await openDelete(el, "p1");
    await cancelDelete(el);
    await openDelete(el, "p2");
    expect(dialogOf(el)!.open).toBe(true);
    expect(dialogOf(el)!.loading).toBe(true);

    reads.get("p1")!.resolve(kitchenImpact);
    await flush(el);
    expect(dialogOf(el)!.impact).toBeNull();
    expect(dialogOf(el)!.loading).toBe(true);
    expect(confirmOf(el).hasAttribute("disabled")).toBe(true);

    reads.get("p2")!.resolve(impactOf("p2", "Remote"));
    await flush(el);
    expect(dialogOf(el)!.impact?.target.id).toBe("p2");
    confirmOf(el).click();
    await flush(el);
    expect(api.deletePrinter).toHaveBeenCalledExactlyOnceWith("p2");
  });

  it("a failed read for an earlier printer leaves the next one's dialog alone", async () => {
    const first = deferred<DeleteImpact>();
    const { el } = await mounted({
      getPrinterDeleteImpact: vi
        .fn()
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(impactOf("p2", "Remote")),
    });
    await openDelete(el, "p1");
    await cancelDelete(el);
    await openDelete(el, "p2");
    first.reject(Object.assign(new Error("x"), { code: "printer.not_found" }));
    await flush(el);
    expect(dialogOf(el)!.open).toBe(true);
    expect(dialogOf(el)!.readError).toBe("");
    expect(refusalShown(el)).not.toContain(codeMessage("printer.not_found"));
    expect(confirmOf(el).hasAttribute("disabled")).toBe(false);
  });

  it("reopening the same printer while its first read is pending applies only the newer read", async () => {
    const first = deferred<DeleteImpact>();
    const second = deferred<DeleteImpact>();
    const { el } = await mounted({
      getPrinterDeleteImpact: vi
        .fn()
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise),
    });
    await openDelete(el, "p1");
    await cancelDelete(el);
    await openDelete(el, "p1");
    first.resolve(kitchenImpact);
    await flush(el);
    expect(dialogOf(el)!.impact).toBeNull();
    second.resolve(impactOf("p1", "Kitchen"));
    await flush(el);
    expect(dialogOf(el)!.impact).toEqual(impactOf("p1", "Kitchen"));
  });

  it("a delete still out when its dialog was torn down does not touch the next printer's dialog", async () => {
    const liveData = new LiveData();
    const sent = deferred<DeleteImpact>();
    const { api, el } = await mounted({
      liveData,
      deletePrinter: vi
        .fn()
        .mockReturnValueOnce(sent.promise)
        .mockResolvedValue(impactOf("p2", "Remote")),
    } as Partial<DashboardApi>);
    await openDelete(el, "p1");
    confirmOf(el).click();
    await flush(el);
    vi.mocked(api.listPrinters).mockResolvedValue(printers.filter((p) => p.id !== "p1"));
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() => expect(dialogOf(el)?.open ?? false).toBe(false));
    await flush(el);
    expect(refusalShown(el)).not.toContain(codeMessage("printer.not_found"));

    await openDelete(el, "p2");
    sent.reject(Object.assign(new Error("x"), { code: "connection.failed" }));
    await flush(el);
    expect(dialogOf(el)!.impact?.target.id).toBe("p2");
    expect(dialogOf(el)!.actionError).toBe("");
    expect(dialogOf(el)!.submitting).toBe(false);
    confirmOf(el).click();
    await flush(el);
    expect(api.deletePrinter).toHaveBeenLastCalledWith("p2");
  });

  function focused(): Element | null {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return at;
  }

  it("opens from a row menu with the keyboard, and Escape hands focus back to that menu's button", async () => {
    const { el } = await mounted();
    const menu = q(el, "[data-test=delete-printer-p1]")!.closest("dashboard-row-actions")!;
    const trigger = menu.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    trigger.focus();
    await userEvent.keyboard("{Enter}{Tab}{Tab}{Tab}");
    const del = q(el, "[data-test=delete-printer-p1]")!;
    expect(focused()).toBe(del.shadowRoot!.querySelector("button"));
    await userEvent.keyboard("{Enter}");
    await flush(el);
    expect(dialogOf(el)!.open).toBe(true);
    await expect
      .poll(focused)
      .toBe(
        dialogOf(el)!
          .shadowRoot!.querySelector("[data-test=delete-cancel]")!
          .shadowRoot!.querySelector("button"),
      );

    const closed = dialogClosed(dialogOf(el)!);
    await userEvent.keyboard("{Escape}");
    await closed;
    await flush(el);
    expect(dialogOf(el)!.open).toBe(false);
    expect(focused()).toBe(trigger);
  });

  it("opened from the details window, Escape hands focus back to the details' Delete", async () => {
    const { el } = await mounted();
    await openPrinterDetails(el, "p1");
    const del = q(el, "[data-test=delete-printer-detail]")!;
    del.shadowRoot!.querySelector("button")!.focus();
    await userEvent.keyboard("{Enter}");
    await flush(el);
    expect(dialogOf(el)!.open).toBe(true);
    const closed = dialogClosed(dialogOf(el)!);
    await userEvent.keyboard("{Escape}");
    await closed;
    await flush(el);
    expect(focused()).toBe(del.shadowRoot!.querySelector("button"));
  });

  it.each(["row", "page"] as const)(
    "after a delete from the %s, focus lands on the list's Add printer, which still exists",
    async (from) => {
      history.replaceState(null, "", "/devices");
      history.pushState(null, "", "/printers/view/printers");
      const { api, el } = await mounted();
      vi.mocked(api.listPrinters).mockResolvedValue(printers.filter((p) => p.id !== "p1"));
      if (from === "page") {
        await openPrinterDetails(el, "p1");
        q(el, "[data-test=delete-printer-detail]")!.click();
      } else q(el, "[data-test=delete-printer-p1]")!.click();
      await flush(el);
      confirmOf(el).click();
      await expect.poll(() => dialogOf(el)!.open).toBe(false);
      await flush(el);
      const add = el.shadowRoot!.querySelector<HTMLElement>(
        '[data-test="open-add-printer"]:not([slot])',
      )!;
      await expect.poll(focused).toBe(add.shadowRoot!.querySelector("button"));
      expect(add.isConnected).toBe(true);
      await expect.poll(() => location.pathname).toBe("/printers/view/printers");
      history.back();
      await expect.poll(() => location.pathname).toBe("/devices");
    },
  );

  it("Retry after a refused delete and a failed live read keeps the delete's refusal", async () => {
    const liveData = new LiveData();
    const getPrinterDeleteImpact = vi.fn().mockResolvedValue(kitchenImpact);
    const { el } = await mounted({
      liveData,
      getPrinterDeleteImpact,
      deletePrinter: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("x"), { code: "connection.failed" })),
    } as Partial<DashboardApi>);
    await openDelete(el, "p1");
    confirmOf(el).click();
    await flush(el);
    getPrinterDeleteImpact.mockRejectedValueOnce(
      Object.assign(new Error("x"), { code: "server.unavailable" }),
    );
    liveData.invalidate([{ type: "print_jobs", id: "j9" }]);
    await vi.waitFor(() => expect(dialogOf(el)!.readError).not.toBe(""));
    await flush(el);

    dialogOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(dialogOf(el)!.readError).toBe(""));
    expect(dialogOf(el)!.actionError).toBe(codeMessage("connection.failed"));
    const actions = dialogOf(el)!.shadowRoot!.querySelector("wt-form-actions")!;
    expect((await formMessageOf(actions))?.textContent?.trim()).toBe(
      codeMessage("connection.failed"),
    );
  });

  it("offers Delete last on a print agent's row", async () => {
    const { el } = await mounted();
    await selectTab(el, "agents");
    const table = q(el, "[data-test=agents-table]")!;
    const menus = [...table.shadowRoot!.querySelectorAll("dashboard-row-actions")];
    expect(menus.length).toBeGreaterThan(0);
    for (const menu of menus) {
      expect(
        [...menu.querySelectorAll("a[href], wt-button")].map((b) => b.textContent?.trim()),
      ).toEqual([t("action.edit_dialog"), t("action.delete_dialog")]);
    }
  });

  it("with live data, a read for an earlier printer never lands on the next one's dialog", async () => {
    const liveData = new LiveData();
    const reads = new Map<string, Deferred<DeleteImpact>>();
    const { api, el } = await mounted({
      liveData,
      getPrinterDeleteImpact: vi.fn((id: string) => {
        const read = deferred<DeleteImpact>();
        reads.set(id, read);
        return read.promise;
      }),
    } as Partial<DashboardApi>);
    await openDelete(el, "p1");
    await cancelDelete(el);
    await openDelete(el, "p2");
    expect(dialogOf(el)!.loading).toBe(true);

    reads.get("p1")!.resolve(kitchenImpact);
    await flush(el);
    expect(dialogOf(el)!.impact).toBeNull();
    expect(dialogOf(el)!.loading).toBe(true);
    expect(confirmOf(el).hasAttribute("disabled")).toBe(true);

    reads.get("p2")!.resolve(impactOf("p2", "Remote"));
    await flush(el);
    expect(dialogOf(el)!.impact?.target.id).toBe("p2");
    confirmOf(el).click();
    await flush(el);
    expect(api.deletePrinter).toHaveBeenCalledExactlyOnceWith("p2");
  });

  it("Delete is offered in the details' footer, not while editing", async () => {
    const { api, el } = await mounted();
    await openPrinterDetails(el, "p1");
    const footer = q(el, "[data-test=printer-details-modal] > wt-form-actions[slot=footer]")!;
    expect(footer.querySelector("[data-test=delete-printer-detail]")).not.toBeNull();
    const status = q(el, "[data-test=printer-section-status]")!;
    expect(status.querySelector("[data-test=delete-printer-detail]")).toBeNull();
    expect(status.querySelector('[name="printer-detail-active"]')).toBeNull();

    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "Unsaved name");
    await flush(el);
    expect(q(el, "[data-test=delete-printer-detail]")).toBeNull();
    cancelDetailsEdit(el);
    await flush(el);
    expect(api.getPrinterDeleteImpact).not.toHaveBeenCalled();

    q(el, "[data-test=delete-printer-detail]")!.click();
    await flush(el);
    expect(dialogOf(el)!.open).toBe(true);
    expect(q(el, '[name="printer-detail-name"]')).toBeNull();

    confirmOf(el).click();
    await flush(el);
    expect(api.deletePrinter).toHaveBeenCalledWith("p1");
    await vi.waitFor(() => expect(location.pathname).not.toContain("/printer/p1"));
    expect(q(el, "[data-test=printer-status]")).toBeNull();
  });

  it("a printer deleted in another tab closes its open page, calibration and label without asking", async () => {
    const liveData = new LiveData();
    const portable = { ...printers[0]!, portable: true };
    const { api, el } = await mounted({
      liveData,
      listPrinters: vi.fn().mockResolvedValue([portable, ...printers.slice(1)]),
    } as Partial<DashboardApi>);
    await openPrinter(el, "p1");
    expect(q(el, "[data-test=edit-printer-modal]")).not.toBeNull();

    vi.mocked(api.listPrinters).mockResolvedValue(printers.slice(1));
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
    await flush(el);
    expect(questionOf(el).open).toBe(false);
    await expect.poll(() => location.pathname).toBe("/printers/view/printers");
    expect(listRefusal(el)?.message).toBe(codeMessage("printer.not_found"));
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("a printer deleted in another tab closes its QR label", async () => {
    const liveData = new LiveData();
    const portable = { ...printers[0]!, portable: true };
    const { api, el } = await mounted({
      liveData,
      listPrinters: vi.fn().mockResolvedValue([portable, ...printers.slice(1)]),
    } as Partial<DashboardApi>);
    await selectTab(el, "printers");
    q(el, '[data-test="qr-label-p1"]')!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-equipment-qr-label")).not.toBeNull();

    vi.mocked(api.listPrinters).mockResolvedValue(printers.slice(1));
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("dashboard-equipment-qr-label")).toBeNull(),
    );
    vi.mocked(api.listPrinters).mockResolvedValue([portable, ...printers.slice(1)]);
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(3));
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-equipment-qr-label")).toBeNull();
  });

  it("does not re-read receipt printer impact while Delete is answering", async () => {
    const liveData = new LiveData();
    const sent = deferred<DeleteImpact>();
    const getPrinterDeleteImpact = vi.fn().mockResolvedValue(kitchenImpact);
    const { api, el } = await mounted({
      liveData,
      getPrinterDeleteImpact,
      deletePrinter: vi.fn(() => sent.promise),
    } as Partial<DashboardApi>);
    await openDelete(el, "p1");
    confirmOf(el).click();
    await flush(el);
    const listReads = vi.mocked(api.listPrinters).mock.calls.length;
    getPrinterDeleteImpact.mockRejectedValue(
      Object.assign(new Error("x"), { code: "printer.not_found" }),
    );
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(listReads + 1));
    await flush(el);
    expect(dialogOf(el)!.open).toBe(true);
    expect(dialogOf(el)!.submitting).toBe(true);
    expect(getPrinterDeleteImpact).toHaveBeenCalledExactlyOnceWith("p1");

    vi.mocked(api.listPrinters).mockResolvedValue(printers.slice(1));
    sent.resolve(kitchenImpact);
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(listReads + 2));
    await flush(el);
    expect(dialogOf(el)?.open ?? false).toBe(false);
    expect(q(el, "[data-test=printer-row-p1]")).toBeNull();
    expect(refusalShown(el)).not.toContain(codeMessage("printer.not_found"));
  });

  it("the details' Delete opens at once when nothing in the details is edited", async () => {
    const { api, el } = await mounted();
    await openPrinterDetails(el, "p1");
    q(el, "[data-test=delete-printer-detail]")!.click();
    await flush(el);
    expect(questionOf(el).open).toBe(false);
    expect(dialogOf(el)!.open).toBe(true);
    expect(api.getPrinterDeleteImpact).toHaveBeenCalledExactlyOnceWith("p1");
  });

  it("a printer deleted in another tab closes the delete dialog open on it", async () => {
    const liveData = new LiveData();
    const { api, el } = await mounted({ liveData } as Partial<DashboardApi>);
    await openDelete(el, "p1");
    vi.mocked(api.listPrinters).mockResolvedValue(printers.slice(1));
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() => expect(dialogOf(el)?.open ?? false).toBe(false));
    expect(api.deletePrinter).not.toHaveBeenCalled();
  });

  it.each([
    ["es", "La impresora se eliminó, así que este trabajo no se volverá a intentar."],
    ["en", "The printer was deleted, so this job will not be retried."],
  ])(
    "a job a deletion ended keeps its printer's old name and says why, with no resend (%s)",
    async (locale, reason) => {
      await showWideTables();
      const before = currentLocale();
      setLocale(locale);
      try {
        const ended: PrintJobRow = {
          id: "j30",
          printerId: "p-gone",
          printerName: "Old counter",
          status: "failed",
          canResend: false,
          attempts: 5,
          lastError: "printer.deleted",
          createdAt: "2026-10-09T17:00:00.000Z",
          deliveredAt: null,
          reprintRule: "own",
          reprintPrinterIds: [],
          stuck: false,
        };
        const { el } = await mounted({ listRecentJobs: vi.fn().mockResolvedValue([ended]) });
        await selectTab(el, "queue");
        expect(text(el, "[data-test=job-printer-j30]")).toBe("Old counter");
        expect(text(el, "[data-test=job-error-j30]")).toBe(reason);
        expect(text(el, "[data-test=job-attempts-j30]")).toBe("—");
        expect(q(el, "[data-test=resend-job-j30]")).toBeNull();
      } finally {
        setLocale(before);
      }
    },
  );

  it("a live discovery answer is not replaced by a scan read that started before it", async () => {
    const liveData = new LiveData();
    const stale = deferred<DiscoveredPrinter[]>();
    const fresh: DiscoveredPrinter = {
      ...discovered[1]!,
      seenNow: false,
      alreadyRegistered: false,
      printerId: null,
    };
    const listDiscoveredPrinters = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValue([fresh]);
    const { el } = await mounted({
      liveData,
      listPrinters: vi.fn().mockResolvedValue(printers.filter((p) => p.id !== "p3")),
      listDiscoveredPrinters,
    } as Partial<DashboardApi>);
    await openDiscovery(el);
    expect(listDiscoveredPrinters).toHaveBeenCalledTimes(2);

    liveData.invalidate([{ type: "printer_discovery" }]);
    await vi.waitFor(() => expect(q(el, "[data-test='register-a1:SN-2']")).not.toBeNull());
    stale.resolve([discovered[1]!]);
    await flush(el);
    expect(q(el, "[data-test='register-a1:SN-2']")).not.toBeNull();
  });

  it.each([1280, 390])(
    "at %ipx a job's Spanish deletion reason wraps inside the jobs table",
    async (width) => {
      await page.viewport(width, 900);
      try {
        const ended: PrintJobRow = {
          id: "j31",
          printerId: "p-gone",
          printerName: "Old counter",
          status: "failed",
          canResend: false,
          attempts: 5,
          lastError: "printer.deleted",
          createdAt: "2026-10-09T17:00:00.000Z",
          deliveredAt: null,
          reprintRule: "own",
          reprintPrinterIds: [],
          stuck: false,
        };
        const { el } = await mounted({ listRecentJobs: vi.fn().mockResolvedValue([ended]) });
        await selectTab(el, "queue");
        const table = q(el, "[data-test=jobs-table]")!.getBoundingClientRect();
        const reason = q(el, "[data-test=job-error-j31]")!;
        const box = reason.getBoundingClientRect();
        expect(box.width).toBeLessThanOrEqual(table.width);
        expect(reason.scrollWidth).toBeLessThanOrEqual(reason.clientWidth);
        if (width === 1280) expect(box.right).toBeLessThanOrEqual(table.right);
        expect(box.height).toBeGreaterThanOrEqual(
          2 * parseFloat(getComputedStyle(reason).fontSize),
        );
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  it("a deleted printer found again is offered Add, which makes a new printer", async () => {
    const found: DiscoveredPrinter = {
      ...discovered[1]!,
      seenNow: false,
      alreadyRegistered: false,
      printerId: null,
    };
    const { api, el } = await mounted({
      listPrinters: vi.fn().mockResolvedValue(printers.filter((p) => p.id !== "p3")),
      listDiscoveredPrinters: vi.fn().mockResolvedValue([found]),
    });
    await openDiscovery(el);
    const add = q(el, "[data-test='register-a1:SN-2']");
    expect(add).not.toBeNull();
    await addDiscovered(el, add!);
    expect(api.createPrinter).toHaveBeenCalled();
    expect(api.updatePrinter).not.toHaveBeenCalledWith("p3", expect.anything());
  });
});

describe("office printers in discovery", () => {
  beforeEach(() => {
    history.replaceState(null, "", "/");
  });

  const queue = { port: 631, resourcePath: "/ipp/print" };
  const printable: OfficePrinterReport = {
    ...queue,
    printable: true,
    documentFormat: "application/pdf",
    media: "iso_a4_210x297mm",
    resolutionDpi: 600,
    supportedFormats: ["application/pdf"],
  };
  const office = (overrides: Partial<DiscoveredPrinter> = {}): DiscoveredPrinter => ({
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "network_tcp",
    host: "10.0.0.56",
    port: 9100,
    name: "HP LaserJet",
    pagePrinter: true,
    office: printable,
    seenNow: false,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2023-11-14T22:13:20.000Z",
    ...overrides,
  });
  const added: PagePrinterRow = {
    id: "pp1",
    name: "Back office",
    host: "10.0.0.56",
    port: 631,
    resourcePath: "/ipp/print",
    documentFormat: "application/pdf",
    supportedFormats: ["application/pdf"],
    media: "iso_a4_210x297mm",
    resolutionDpi: 600,
    active: true,
    agentId: "a1",
    agentName: "Kitchen agent",
  };

  async function mountWith(devices: DiscoveredPrinter[], overrides: Partial<DashboardApi> = {}) {
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue(devices),
      ...overrides,
    });
    const { el, host } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    return { el, host, api };
  }

  const sharedOffice = (path: string, name: string) =>
    office({
      host: "192.168.1.20",
      port: 631,
      name,
      ippOnly: true,
      serverName: "Back-office PC",
      ipp: { port: 631, resourcePath: path },
      office: { ...printable, resourcePath: path },
    });

  it("closes without a discard prompt after checking and adding an office printer", async () => {
    const requestedAt = Date.now();
    const device = office({ lastSeenAt: new Date(requestedAt).toISOString() });
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([device]),
      probePrinterAddress: vi.fn().mockResolvedValue({
        host: "10.0.0.56",
        port: 9100,
        requestedAt,
        expiresAt: requestedAt + 30_000,
      }),
    });
    const { el } = await mountSharedPrinter(api);
    await checkPrinterAddress(el, "10.0.0.56");
    expect(text(el, "[data-test=probe-status]")).toBe(t("printers.probe_page_printer"));
    q(el, "[data-test='add-page-printer-a1:10.0.0.56:9100']")!.click();
    await flush(el);
    await clickAndAwaitClose(el, "page-printer-add-modal", "confirm-add-page-printer");
    expect(api.registerPagePrinter).toHaveBeenCalledExactlyOnceWith({
      agentId: "a1",
      host: "10.0.0.56",
      port: 631,
      path: "/ipp/print",
      name: "HP LaserJet",
    });
    await closeAfterAddressCheck(el);
  });

  it("A576 a raw receipt row with IPP metadata still shows its raw print address", async () => {
    const { el } = await mountWith([
      office({
        host: "192.168.1.31",
        port: 9100,
        name: "Counter",
        pagePrinter: undefined,
        office: undefined,
        ipp: { port: 631, resourcePath: "/ipp/print" },
      }),
    ]);
    const details = text(el, "[data-test='discovered-row-a1:192.168.1.31:9100']")!;
    expect(details).toContain("192.168.1.31:9100");
    expect(details).not.toContain("192.168.1.31:631/ipp/print");
    expect(q(el, "[data-test='register-a1:192.168.1.31:9100']")).not.toBeNull();
  });

  it("A576 gives two queues independent rows and Add payloads with their advertised server name", async () => {
    const kitchen = sharedOffice("/printers/kitchen", "Kitchen A4");
    const reception = sharedOffice("/printers/reception", "Reception A4");
    const { el, api } = await mountWith([kitchen, reception]);
    const table = q(el, "[data-test=discovered-table]")!;
    const details = () => [
      ...table.shadowRoot!.querySelectorAll<HTMLElement>("[data-test^=discovered-row-]"),
    ];
    expect(details().map((r) => r.querySelector("strong")!.textContent)).toEqual([
      "Kitchen A4 (Back-office PC)",
      "Reception A4 (Back-office PC)",
    ]);
    expect(new Set(details().map((r) => r.dataset.test)).size).toBe(2);
    expect(details()[0]!.textContent).toContain("192.168.1.20:631/printers/kitchen");
    for (const [index, path] of ["/printers/kitchen", "/printers/reception"].entries()) {
      const actions = [
        ...table.shadowRoot!.querySelectorAll<HTMLElement>("[data-test^=add-page-printer-]"),
      ];
      actions[index]!.click();
      await flush(el);
      typeField(
        el,
        "[data-test=page-printer-add-modal] wt-input[name=name]",
        index === 0 ? "Kitchen" : "Reception",
      );
      q(el, "[data-test=confirm-add-page-printer]")!.click();
      await flush(el);
      expect(api.registerPagePrinter).toHaveBeenLastCalledWith({
        agentId: "a1",
        host: "192.168.1.20",
        port: 631,
        path,
        name: index === 0 ? "Kitchen" : "Reception",
      });
      expect(q(el, "[data-test=page-printer-add-modal]")).toBeNull();
    }
  });

  it("A576 keeps one queue's pending Repoint and refusal separate from its sibling's Repoint", async () => {
    let rejectKitchen!: (reason: unknown) => void;
    const waiting = new Promise<never>((_, reject) => {
      rejectKitchen = reject;
    });
    const registerPagePrinter = vi.fn((entry: { path: string }) =>
      entry.path === "/printers/kitchen"
        ? waiting
        : Promise.resolve({ id: "pp2", outcome: "repointed" as const }),
    );
    const { el } = await mountWith(
      [
        sharedOffice("/printers/kitchen", "Kitchen A4"),
        sharedOffice("/printers/reception", "Reception A4"),
      ],
      {
        registerPagePrinter,
        listPagePrinters: vi.fn().mockResolvedValue([
          { ...added, host: "192.168.1.20", resourcePath: "/printers/kitchen", agentId: "a2" },
          {
            ...added,
            id: "pp2",
            host: "192.168.1.20",
            resourcePath: "/printers/reception",
            agentId: "a2",
          },
        ]),
      },
    );
    const table = q(el, "[data-test=discovered-table]")!;
    const enable = table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test^=repoint-page-printer-]",
    )!;
    const repoint = table.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
      "[data-test^=repoint-page-printer-]",
    )[1]!;
    enable.click();
    await flush(el);
    expect(enable.loading).toBe(true);
    expect(repoint.loading).toBe(false);
    repoint.click();
    await flush(el);
    expect(registerPagePrinter.mock.calls.map(([entry]) => entry.path)).toEqual([
      "/printers/kitchen",
      "/printers/reception",
    ]);
    rejectKitchen({ code: "page_printer.not_printable", params: {} });
    await flush(el);
    expect(timesShown(el, codeMessage("page_printer.not_printable"))).toBe(1);
    expect(await discoveredRefusal(el)).toContain("Kitchen A4");
  });

  it("A576 an IPP-only queue never inherits a disabled raw printer and falls back to its routing host", async () => {
    const { el } = await mountWith(
      [
        sharedOffice("/printers/kitchen", "Kitchen A4"),
        {
          ...sharedOffice("/printers/reception", "Reception A4"),
          serverName: undefined,
          printerId: "p1",
          seenNow: false,
          alreadyRegistered: true,
        },
      ],
      { listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, id: "p1", active: false }]) },
    );
    await flush(el);
    const table = q(el, "[data-test=discovered-table]")!;
    expect(table.shadowRoot!.textContent).toContain("Reception A4 (192.168.1.20)");
    expect(table.shadowRoot!.querySelectorAll("[data-test^=add-page-printer-]")).toHaveLength(2);
    expect(table.shadowRoot!.querySelector("[data-test^=enable-printer-]")).toBeNull();
  });

  // Verdana is about as wide as CI's Linux system font, which widened this list past the phone's
  // width where macOS's narrower one fitted.
  it.each(
    (["en", "es-ES"] as const).flatMap((locale) =>
      (["default", "Verdana"] as const).map((font) => [locale, font] as const),
    ),
  )(
    "keeps every office row's action in view on a phone-width list in %s, %s font",
    async (locale, font) => {
      const before = currentLocale();
      setLocale(locale);
      await page.viewport(390, 844);
      try {
        const { el, host } = await mountWith(
          [
            office(),
            office({ host: "10.0.0.57" }),
            office({ host: "10.0.0.58", agentId: "a2", agentName: "Bar agent" }),
            office({ host: "10.0.0.59" }),
            office({ host: "10.0.0.60", officeLent: true }),
          ],
          {
            listPagePrinters: vi.fn().mockResolvedValue([
              { ...added, host: "10.0.0.57" },
              { ...added, id: "pp2", host: "10.0.0.58" },
            ]),
          },
        );
        expect(q(el, "[data-test='add-page-printer-a1:10.0.0.56:9100']")).not.toBeNull();
        expect(q(el, "[data-test='discovered-row-a1:10.0.0.57:9100']")).toBeNull();
        expect(q(el, "[data-test='repoint-page-printer-a2:10.0.0.58:9100']")).not.toBeNull();
        expect(q(el, "[data-test='add-page-printer-a1:10.0.0.59:9100']")).not.toBeNull();
        if (font === "Verdana") {
          const family = getComputedStyle(host).getPropertyValue("--wt-font-family");
          expect(family).not.toBe("");
          host.style.setProperty("--wt-font-family", `Verdana, ${family}`);
          await new Promise(requestAnimationFrame);
        }
        const scroll = q(el, "[data-test=discovered-table]")!.shadowRoot!.querySelector(".scroll")!;
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
        const kind = q(
          el,
          "[data-test='discovered-row-a1:10.0.0.56:9100'] wt-lozenge",
        )!.shadowRoot!.querySelector("span")!;
        expect(kind.scrollWidth).toBeLessThanOrEqual(kind.clientWidth);
      } finally {
        setLocale(before);
        await page.viewport(1280, 900);
      }
    },
  );

  it("offers Add for a printable office printer, the reason for one that is not, and keeps a receipt printer's Add", async () => {
    const { el } = await mountWith([
      ...discoveredNetwork,
      office(),
      office({
        host: "10.0.0.57",
        office: {
          ...queue,
          printable: false,
          reason: "unsupported_media",
          supportedFormats: ["application/pdf"],
        },
      }),
      // An IPP-only device whose capability query failed: never a receipt printer.
      office({
        host: "10.0.0.58",
        port: 631,
        pagePrinter: undefined,
        ippOnly: true,
        office: { ...queue, printable: false, reason: "invalid_reply", supportedFormats: [] },
      }),
      // Marked an office printer by another agent's report, with no report of its own.
      office({ host: "10.0.0.59", office: undefined }),
      // The receipt-printer marks never hide an office printer's row.
      office({ host: "10.0.0.60", alreadyRegistered: true, printerId: "p1" }),
      office({
        host: "10.0.0.61",
        retainedName: "Old kitchen",
        seenNow: false,
        alreadyRegistered: false,
        printerId: null,
      }),
    ]);
    expect(q(el, "[data-test='register-a1:10.0.0.77:9100']")).not.toBeNull();
    expect(text(el, "[data-test='add-page-printer-a1:10.0.0.56:9100']")).toBe(t("action.add"));
    expect(q(el, "[data-test='add-page-printer-a1:10.0.0.60:9100']")).not.toBeNull();
    expect(q(el, "[data-test='add-page-printer-a1:10.0.0.61:9100']")).not.toBeNull();
    expect(q(el, "[data-test='register-a1:10.0.0.61:9100']")).toBeNull();
    for (const key of ["10.0.0.56:9100", "10.0.0.57:9100", "10.0.0.58:631", "10.0.0.59:9100"]) {
      // Fails if an office printer's row falls through to the receipt Add.
      expect(q(el, `[data-test='register-a1:${key}']`)).toBeNull();
    }
    expect(text(el, "[data-test='page-printer-a1:10.0.0.57:9100']")).toBe(
      t("printers.page_printer_unsupported_media"),
    );
    expect(
      text(
        el,
        "[data-test='page-printer-a1:ipp:%5B%2210.0.0.58%22%2C631%2C%22%2Fipp%2Fprint%22%5D']",
      ),
    ).toBe(t("printers.page_printer_no_answer"));
    expect(text(el, "[data-test='page-printer-a1:10.0.0.59:9100']")).toBe(
      t("printers.page_printer_no_answer"),
    );
    expect(q(el, "[data-test='add-page-printer-a1:10.0.0.57:9100']")).toBeNull();
    const greyed = getComputedStyle(q(el, "[data-test='discovered-row-a1:10.0.0.57:9100']")!).color;
    expect(greyed).not.toBe(
      getComputedStyle(q(el, "[data-test='discovered-row-a1:10.0.0.56:9100']")!).color,
    );
    const table = q(el, "[data-test=discovered-table]") as import("@waitron/ui").WtDataTable;
    // Rows that cannot be added sort after those that can.
    expect((table.rows as DiscoveredPrinter[]).map((row) => row.host)).toEqual([
      "10.0.0.77",
      "10.0.0.56",
      "10.0.0.60",
      "10.0.0.61",
      "10.0.0.57",
      "10.0.0.58",
      "10.0.0.59",
    ]);
  });

  it("puts an agent name holding a replacement pattern into a printer's row as written", async () => {
    const agentName = "Kitchen $& agent";
    const { el } = await mountWith([{ ...discovered[0]!, agentName }]);
    expect(text(el, "[data-test='discovered-row-a1:SN-1']")).toContain(
      t("printers.discovered_found_by").split("{agent}").join(agentName),
    );
  });

  describe("one row for the two agents that see an A4 printer", () => {
    const bar = { agentId: "a2", agentName: "Bar agent" };
    const rows = (el: PrintersScreen) =>
      (
        (q(el, "[data-test=discovered-table]") as import("@waitron/ui").WtDataTable)
          .rows as DiscoveredPrinter[]
      ).map((d) => [d.agentId, d.host]);
    const unprintable = {
      ...queue,
      printable: false as const,
      reason: "invalid_reply" as const,
      supportedFormats: [],
    };

    it("adds it through the agent the row stands for", async () => {
      const { el, api } = await mountWith([office(bar), office()]);
      expect(rows(el)).toEqual([["a1", "10.0.0.56"]]);
      expect(text(el, "[data-test='discovered-row-a1:10.0.0.56:9100']")).not.toContain("agent");
      q(el, "[data-test='add-page-printer-a1:10.0.0.56:9100']")!.click();
      await flush(el);
      q(el, "[data-test=confirm-add-page-printer]")!.click();
      await flush(el);
      expect(api.registerPagePrinter).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ agentId: "a1", host: "10.0.0.56", path: "/ipp/print" }),
      );
    });

    it("stands for the agent that can add it, over one that got no usable answer", async () => {
      const { el } = await mountWith([office({ office: unprintable }), office(bar)]);
      expect(rows(el)).toEqual([["a2", "10.0.0.56"]]);
      expect(q(el, "[data-test='add-page-printer-a2:10.0.0.56:9100']")).not.toBeNull();
    });

    it.each(["first", "last"])(
      "joins one agent's port-9100 report, listed %s, to another's of the same A4 queue alone",
      async (place) => {
        const raw = office({ ...bar, host: "192.168.1.20" });
        const queues = [
          sharedOffice("/ipp/print", "HP LaserJet"),
          sharedOffice("/ipp/other", "Second queue"),
        ];
        const { el } = await mountWith(place === "first" ? [raw, ...queues] : [...queues, raw]);
        const listed = (q(el, "[data-test=discovered-table]") as import("@waitron/ui").WtDataTable)
          .rows as DiscoveredPrinter[];
        expect(listed.map((d) => [d.agentId, d.office?.resourcePath])).toEqual([
          ["a1", "/ipp/print"],
          ["a1", "/ipp/other"],
        ]);
      },
    );

    it("keeps an A4 queue apart from a switched-off receipt printer waiting at the same address", async () => {
      const { el } = await mountWith(
        [
          sharedOffice("/ipp/print", "HP LaserJet"),
          office({ ...bar, host: "192.168.1.20", printerId: "p1", alreadyRegistered: true }),
        ],
        { listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, id: "p1", active: false }]) },
      );
      expect(rows(el)).toHaveLength(2);
    });

    it("leaves an added printer out when the other agent could not check it", async () => {
      const { el } = await mountWith([office({ ...bar, office: unprintable }), office()], {
        listPagePrinters: vi.fn().mockResolvedValue([added]),
      });
      expect(rows(el)).toEqual([]);
    });

    it("names the agent on the row that offers to move the printer to it", async () => {
      const { el } = await mountWith([office(), office(bar)], {
        listPagePrinters: vi.fn().mockResolvedValue([added]),
      });
      expect(rows(el)).toEqual([["a2", "10.0.0.56"]]);
      expect(text(el, "[data-test='discovered-row-a2:10.0.0.56:9100']")).toContain(
        t("printers.discovered_found_by").replace("{agent}", "Bar agent"),
      );
    });

    it("offers one move when the agent it prints through is gone and two others see it", async () => {
      const { el } = await mountWith([office(bar), office()], {
        listPagePrinters: vi.fn().mockResolvedValue([{ ...added, agentId: null, agentName: null }]),
      });
      expect(rows(el)).toEqual([["a1", "10.0.0.56"]]);
    });

    const atQueue = (path: string, overrides: Partial<DiscoveredPrinter> = {}) =>
      office({
        ipp: { ...queue, resourcePath: path },
        office: { ...printable, resourcePath: path },
        ...overrides,
      });

    it("keeps two queues at one address apart, each with its own Add", async () => {
      const { el } = await mountWith([atQueue("/queue-a"), atQueue("/queue-b", bar)]);
      expect(rows(el)).toHaveLength(2);
      expect(q(el, "[data-test='add-page-printer-a1:10.0.0.56:9100']")).not.toBeNull();
      expect(q(el, "[data-test='add-page-printer-a2:10.0.0.56:9100']")).not.toBeNull();
    });

    it("lists one queue once, whichever raw port each agent reports for it", async () => {
      const { el } = await mountWith([office({ ...bar, port: 9101 }), office()]);
      expect(rows(el)).toEqual([["a1", "10.0.0.56"]]);
    });

    it("keeps one queue's path exact, and apart from the same path on another port", async () => {
      const { el } = await mountWith([
        atQueue("/queue-a"),
        atQueue("/Queue-A", bar),
        office({
          ...bar,
          port: 9101,
          ipp: { port: 632, resourcePath: "/queue-a" },
          office: { ...printable, port: 632, resourcePath: "/queue-a" },
        }),
      ]);
      expect(rows(el)).toHaveLength(3);
    });

    it("keeps two announced queues at one address apart when neither agent's check was answered", async () => {
      const { el } = await mountWith([
        atQueue("/queue-a", { office: undefined }),
        atQueue("/queue-b", { ...bar, office: undefined }),
      ]);
      expect(rows(el)).toHaveLength(2);
    });

    describe.each(["first", "last"])(
      "with the report of the queue guessed at /ipp/print listed %s",
      (place) => {
        const announced = atQueue("/ipp/port1");
        const guess = office(bar);
        const listing = (...others: DiscoveredPrinter[]) =>
          place === "first" ? [guess, ...others] : [...others, guess];

        it("lists the printer once, at the queue announced at that address", async () => {
          const { el } = await mountWith(listing(announced));
          expect(rows(el)).toEqual([["a1", "10.0.0.56"]]);
        });

        it.each([
          ["announced", { resourcePath: "/ipp/port1" }],
          ["guessed", { agentId: "a2", agentName: "Bar agent" }],
        ])("offers no second Add once the %s queue is added", async (_, over) => {
          const { el } = await mountWith(listing(announced), {
            listPagePrinters: vi.fn().mockResolvedValue([{ ...added, ...over }]),
          });
          expect(rows(el)).toEqual([]);
        });

        it("lists the printer once when a third agent names no queue", async () => {
          const unnamed = office({ agentId: "a3", agentName: "Office agent", office: undefined });
          const { el } = await mountWith(listing(announced, unnamed));
          expect(rows(el)).toEqual([["a1", "10.0.0.56"]]);
        });

        it.each(["first", "last"])(
          "joins it to /ipp/print itself when that too is announced, its announcement listed %s",
          async (own) => {
            const named = atQueue("/ipp/print", { agentId: "a3", agentName: "Office agent" });
            const { el } = await mountWith(
              listing(...(own === "first" ? [named, announced] : [announced, named])),
              {
                listPagePrinters: vi.fn().mockResolvedValue([{ ...added, agentId: "a3" }]),
              },
            );
            const listed = q(
              el,
              "[data-test=discovered-table]",
            ) as import("@waitron/ui").WtDataTable;
            expect(
              (listed.rows as DiscoveredPrinter[])
                .map((d) => [d.agentId, d.office?.resourcePath])
                .sort(),
            ).toEqual([
              ["a1", "/ipp/port1"],
              ["a2", "/ipp/print"],
            ]);
          },
        );

        it("keeps its own queue when the one announced is at another raw port", async () => {
          const { el } = await mountWith(listing({ ...announced, port: 9101 }));
          expect(rows(el)).toHaveLength(2);
        });

        it("keeps its own queue beside one reported alone at its address", async () => {
          const { el } = await mountWith(
            listing({ ...announced, ippOnly: true, port: 631 }).map((d) =>
              d === guess ? { ...guess, port: 631 } : d,
            ),
          );
          expect(rows(el)).toHaveLength(2);
        });
      },
    );

    it.each(["first", "last"])(
      "joins a report naming no queue, listed %s, to a queue reported at its own address",
      async (place) => {
        const unnamed = office({ ...bar, host: "PRINTER.local", office: undefined });
        const queues = ["/queue-a", "/queue-b"].map((path) =>
          atQueue(path, { host: "printer.local" }),
        );
        const { el } = await mountWith(
          place === "first" ? [unnamed, ...queues] : [...queues, unnamed],
        );
        expect(rows(el)).toEqual([
          ["a1", "printer.local"],
          ["a1", "printer.local"],
        ]);
      },
    );

    it.each([
      ["guessed", office()],
      ["reported alone", atQueue("/queue-a", { port: 631, ippOnly: true })],
    ])("joins a report naming no queue to a queue %s at its own address", async (_, named) => {
      const { el } = await mountWith([
        office({ ...bar, port: named.port, office: undefined }),
        named,
      ]);
      expect(rows(el)).toEqual([["a1", "10.0.0.56"]]);
    });

    it("lists reports naming no queue once for their address, apart from a queue elsewhere", async () => {
      const unnamed = { office: undefined, host: "10.0.0.57" };
      const { el } = await mountWith([office({ ...bar, ...unnamed }), office(unnamed), office()]);
      expect(rows(el)).toEqual([
        ["a1", "10.0.0.56"],
        ["a1", "10.0.0.57"],
      ]);
    });

    /** Mounts with the passive reads answered by the returned mock, under a paused poll. */
    async function mountPolled(
      devices: DiscoveredPrinter[],
      overrides: Partial<DashboardApi> = {},
    ) {
      const passive = vi.fn().mockResolvedValue(devices);
      const mounted = await mountWith([], {
        listDiscoveredPrinters: vi.fn().mockResolvedValue(devices),
        background: stubApi({ listDiscoveredPrinters: passive }),
        ...overrides,
      });
      const poll = async (next: DiscoveredPrinter[]) => {
        passive.mockResolvedValue(next);
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(mounted.el);
      };
      return { ...mounted, poll };
    }

    it("keeps its row, and the focus on its Add, when a report of the queue alone takes over", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      try {
        const alone = sharedOffice("/ipp/print", "HP LaserJet");
        const { el, poll } = await mountPolled([
          office({ host: "192.168.1.20" }),
          { ...alone, ...bar },
        ]);
        const table = q(el, "[data-test=discovered-table]")!;
        const add = q(el, "[data-test='add-page-printer-a1:192.168.1.20:9100']")!;
        add.focus();
        await poll([{ ...alone, ...bar }]);
        expect(rows(el)).toEqual([["a2", "192.168.1.20"]]);
        expect(table.shadowRoot!.querySelector("[data-test^=add-page-printer-]")).toBe(add);
        expect(table.shadowRoot!.activeElement).toBe(add);
      } finally {
        cleanupWidgets();
        vi.useRealTimers();
      }
    });

    it("stays busy, sends one move and shows its refusal when another agent's report takes the row over", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      try {
        let refuse!: (error: unknown) => void;
        const registerPagePrinter = vi.fn(
          () => new Promise<never>((_, reject) => (refuse = reject)),
        );
        const { el, poll } = await mountPolled([office(), office(bar)], {
          registerPagePrinter,
          listPagePrinters: vi
            .fn()
            .mockResolvedValue([{ ...added, agentId: null, agentName: null }]),
        });
        q(el, "[data-test='repoint-page-printer-a1:10.0.0.56:9100']")!.click();
        await poll([office(bar)]);
        const move = q(
          el,
          "[data-test='repoint-page-printer-a2:10.0.0.56:9100']",
        ) as HTMLElementTagNameMap["wt-button"];
        expect(move.loading).toBe(true);
        move.click();
        await flush(el);
        expect(registerPagePrinter).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ agentId: "a1" }),
        );
        refuse({ code: "page_printer.not_found" });
        await flush(el);
        expect(move.loading).toBe(false);
        expect(await discoveredRefusal(el)).toContain(codeMessage("page_printer.not_found"));
      } finally {
        cleanupWidgets();
        vi.useRealTimers();
      }
    });

    it.each([
      ["one that can be added", true, "printers.probe_page_printer"],
      ["one that cannot be added", false, "printers.probe_page_printer"],
      ["nothing else", null, "printers.probe_registered"],
    ] as const)(
      "answers a checked address holding an added queue first and %s",
      async (_, canAdd, answer) => {
        const requestedAt = Date.now();
        const seen = { lastSeenAt: new Date(requestedAt).toISOString() };
        const other =
          canAdd === null
            ? []
            : [
                atQueue("/queue-b", {
                  ...bar,
                  ...seen,
                  ...(canAdd ? {} : { office: { ...unprintable, resourcePath: "/queue-b" } }),
                }),
              ];
        const { el } = await mountWith([atQueue("/ipp/print", seen), ...other], {
          listPagePrinters: vi.fn().mockResolvedValue([added]),
          probePrinterAddress: vi.fn().mockResolvedValue({
            host: "10.0.0.56",
            port: 9100,
            requestedAt,
            expiresAt: requestedAt + 30000,
          }),
        });
        typeField(el, "[data-test=probe-host]", "10.0.0.56");
        typeField(el, "[data-test=probe-port]", "9100");
        q(el, "[data-test=probe-printer]")!.click();
        await flush(el);
        expect(rows(el)).toHaveLength(other.length);
        expect(text(el, "[data-test=probe-status]")).toBe(t(answer));
      },
    );

    it("keeps a switched-off receipt printer's row apart from an A4 queue at its raw address, and answers a check of it with the one to add", async () => {
      const requestedAt = Date.now();
      const seen = { lastSeenAt: new Date(requestedAt).toISOString() };
      const { el } = await mountWith(
        [
          office({ ...seen, office: unprintable }),
          office({ ...bar, ...seen, printerId: "p1", alreadyRegistered: true }),
        ],
        {
          listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, id: "p1", active: false }]),
          probePrinterAddress: vi.fn().mockResolvedValue({
            host: "10.0.0.56",
            port: 9100,
            requestedAt,
            expiresAt: requestedAt + 30000,
          }),
        },
      );
      expect(rows(el)).toEqual([
        ["a2", "10.0.0.56"],
        ["a1", "10.0.0.56"],
      ]);
      typeField(el, "[data-test=probe-host]", "10.0.0.56");
      q(el, "[data-test=probe-printer]")!.click();
      await flush(el);
      expect(text(el, "[data-test=probe-status]")).toBe(t("printers.probe_found"));
    });

    it("answers a checked address with the row shown for it, whichever agent answered", async () => {
      const requestedAt = Date.now();
      const { el } = await mountWith(
        [
          office({ ...bar, office: unprintable, lastSeenAt: new Date(requestedAt).toISOString() }),
          office(),
        ],
        {
          listPagePrinters: vi.fn().mockResolvedValue([added]),
          probePrinterAddress: vi.fn().mockResolvedValue({
            host: "10.0.0.56",
            port: 9100,
            requestedAt,
            expiresAt: requestedAt + 30000,
          }),
        },
      );
      typeField(el, "[data-test=probe-host]", "10.0.0.56");
      typeField(el, "[data-test=probe-port]", "9100");
      q(el, "[data-test=probe-printer]")!.click();
      await flush(el);
      expect(text(el, "[data-test=probe-status]")).toBe(t("printers.probe_registered"));
    });
  });

  it.each(["en-GB", "es-ES"] as const)(
    "says Add on a receipt and an A4 printer's row alike, each naming its printer to a screen reader (%s)",
    async (locale) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountWith([...discoveredNetwork, office()]);
        const word = locale === "es-ES" ? "Añadir" : "Add";
        for (const [selector, name] of [
          ["register-a1:10.0.0.77:9100", "Kitchen IP"],
          ["add-page-printer-a1:10.0.0.56:9100", "HP LaserJet"],
        ]) {
          expect(text(el, `[data-test='${selector}']`)).toBe(word);
          expect(q(el, `[data-test='${selector}']`)!.getAttribute("aria-label")).toBe(
            `${word} ${name}`,
          );
        }
      } finally {
        setLocale(before);
      }
    },
  );

  it.each(["en-GB", "es-ES"] as const)(
    "names the printer to a screen reader on Use this agent, under the same words as before (%s)",
    async (locale) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountWith([office({ agentId: "a2", agentName: "Bar agent" })], {
          listPagePrinters: vi.fn().mockResolvedValue([added]),
        });
        const words = locale === "es-ES" ? "Usar este agente" : "Use this agent";
        const move = "[data-test='repoint-page-printer-a2:10.0.0.56:9100']";
        expect(text(el, move)).toBe(words);
        expect(q(el, move)!.getAttribute("aria-label")).toBe(`${words} HP LaserJet`);
      } finally {
        setLocale(before);
      }
    },
  );

  it("reports the saved name when Add restores an A4 printer", async () => {
    const listPagePrinters = vi.fn().mockResolvedValue([]);
    const registerPagePrinter = vi.fn(async () => {
      listPagePrinters.mockResolvedValue([added]);
      return { id: added.id, outcome: "enabled" as const };
    });
    const { el, api } = await mountWith([office()], { listPagePrinters, registerPagePrinter });
    q(el, "[data-test='add-page-printer-a1:10.0.0.56:9100']")!.click();
    await flush(el);
    const field = q(
      el,
      "[data-test=page-printer-add-modal] wt-input[name=name]",
    ) as HTMLElementTagNameMap["wt-input"];
    typeField(el, "[data-test=page-printer-add-modal] wt-input[name=name]", "New label");
    await flush(el);
    q(el, "[data-test=confirm-add-page-printer]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=page-printer-add-modal]")).toBeNull());
    expect(api.registerPagePrinter).toHaveBeenCalledWith({
      agentId: "a1",
      host: "10.0.0.56",
      port: 631,
      path: "/ipp/print",
      name: "New label",
    });
    await vi.waitFor(() =>
      expect(text(el, "[data-test=printer-added]")).toBe(
        t("printers.added").replace("{name}", "Back office"),
      ),
    );
    expect(field.label).toBe(t("printers.page_printer_new_name"));
  });

  it("shows one slow printer purpose field and retries office profiles without registering", async () => {
    let fail!: (error: unknown) => void;
    const { el, api } = await mountWith([office()], {
      listPagePrinters: vi.fn().mockResolvedValue([]),
      listDeviceProfiles: vi
        .fn()
        .mockReturnValueOnce(
          new Promise((_, reject) => {
            fail = reject;
          }),
        )
        .mockResolvedValue([{ id: "till", name: "Till", formFactor: "pos" }]),
    });
    el.canManageStationPrinters = true;
    q(el, "[data-test='add-page-printer-a1:10.0.0.56:9100']")!.click();
    await flush(el);
    q(el, 'input[name="print-invoices"]')!.click();
    const choices = q(el, ".printer-purpose")!;
    await vi.waitFor(() => expect(choices.querySelectorAll("wt-placeholder")).toHaveLength(1));
    const height = choices.getBoundingClientRect().height;
    fail({ code: "server.error" });
    await vi.waitFor(() => expect(panelWords(choices)).toContain(t("device_profiles.load_failed")));
    retryIn(choices)!.click();
    await vi.waitFor(() =>
      expect((q(el, 'wt-combobox[name="profileIds"]') as WtCombobox)?.options).toEqual([
        { value: "till", label: "Till" },
      ]),
    );
    expect(choices.getBoundingClientRect().height).toBeCloseTo(height);
    expect(api.registerPagePrinter).not.toHaveBeenCalled();
  });

  it("names a new A4 printer in a dialog whose Add is ready with the discovered name, then adds it from the row's discovery entry", async () => {
    const listPagePrinters = vi.fn().mockResolvedValue([]);
    const { el, api } = await mountWith([office()], {
      listPagePrinters,
      listDeviceProfiles: vi
        .fn()
        .mockResolvedValue([{ id: "till", name: "Till", formFactor: "pos" }]),
    });
    el.canManageStationPrinters = true;
    q(el, "[data-test='add-page-printer-a1:10.0.0.56:9100']")!.click();
    await flush(el);
    expect(q(el, "[data-test=new-printer-modal]")!.shadowRoot!.querySelector("dialog")!.open).toBe(
      false,
    );
    const field = q(el, "[data-test=page-printer-add-modal] wt-input[name=name]") as unknown as {
      required: boolean;
      error: string;
      value: string;
    };
    expect(field.required).toBe(true);
    expect(field.value).toBe("HP LaserJet");
    expect(api.registerPagePrinter).not.toHaveBeenCalled();
    expect(q(el, 'input[name="print-kitchen-tickets"]')).toBeNull();
    q(el, 'input[name="print-invoices"]')!.click();
    await flush(el);
    expect(isDisabled(el, "[data-test=confirm-add-page-printer]")).toBe(false);
    q(el, "[data-test=confirm-add-page-printer]")!.click();
    await flush(el);
    expect(api.registerPagePrinter).not.toHaveBeenCalled();
    expect(isDisabled(el, "[data-test=confirm-add-page-printer]")).toBe(true);
    const profiles = q(el, 'wt-combobox[name="profileIds"]') as WtCombobox;
    expect(profiles.invalid).toBe(true);
    await expect.poll(() => profiles.matches(":focus-within")).toBe(true);
    expect(profiles.options).toEqual([{ value: "till", label: "Till" }]);
    await chooseOptions(profiles, ["till"]);
    typeField(el, "[data-test=page-printer-add-modal] wt-input[name=name]", "Back office");
    await flush(el);
    listPagePrinters.mockResolvedValue([{ ...added, agentId: "a1" }]);
    q(el, "[data-test=confirm-add-page-printer]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=page-printer-add-modal]")).toBeNull());
    expect(api.registerPagePrinter).toHaveBeenCalledWith({
      agentId: "a1",
      host: "10.0.0.56",
      port: 631,
      path: "/ipp/print",
      name: "Back office",
      profileIds: ["till"],
    });
    await flush(el);
    expect(q(el, "[data-test='discovered-row-a1:10.0.0.56:9100']")).toBeNull();
    expect(text(el, "[data-test=printer-added]")).toBe(
      t("printers.added").replace("{name}", "Back office"),
    );
    expect(q(el, "[data-test=new-printer-modal]")).not.toBeNull();
    expect(q(el, "[data-test=equipment-profile-picker]")).toBeNull();
  });

  it.each([
    ["en-GB", true],
    ["es-ES", true],
    ["en-GB", false],
  ] as const)(
    "confirms the main-box add until reopening (%s, spare can print: %s)",
    async (locale, spareCanPrint) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const confirmation =
          locale === "es-ES"
            ? es["printers.page_printer_added_here"]
            : "Added through the main box";
        const listPagePrinters = vi.fn().mockResolvedValue([]);
        const local = { ...agents[0]!, onThisBox: true };
        const spare = { ...agents[1]!, active: true, onThisBox: false };
        const { el } = await mountWith(
          [
            office(),
            ...(spareCanPrint ? [office({ agentId: spare.id, agentName: spare.name })] : []),
            ...discoveredNetwork,
          ],
          {
            listAgents: vi.fn().mockResolvedValue([local, spare]),
            listPagePrinters,
            registerPagePrinter: vi.fn(async () => {
              listPagePrinters.mockResolvedValue([{ ...added, name: "HP LaserJet" }]);
              return { id: added.id, outcome: "created" as const };
            }),
          },
        );
        q(el, "[data-test='add-page-printer-a1:10.0.0.56:9100']")!.click();
        await flush(el);
        await clickAndAwaitClose(el, "page-printer-add-modal", "confirm-add-page-printer");
        const hpRow = "[data-test^=discovered-row-][data-test$=':10.0.0.56:9100']";
        const row = q(el, hpRow);
        expect(row).not.toBeNull();
        expect(row!.textContent).toContain("HP LaserJet");
        expect(row!.textContent).toContain(confirmation);
        expect(row!.textContent).not.toContain(spare.name);
        expect(row!.closest("tr")!.querySelector("wt-button")).toBeNull();
        const kitchenAdd = "[data-test='register-a1:10.0.0.77:9100']";
        expect(q(el, kitchenAdd)).not.toBeNull();

        await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
        await openDiscovery(el);
        expect(q(el, kitchenAdd)).not.toBeNull();
        if (spareCanPrint) {
          const move =
            locale === "es-ES" ? es["printers.page_printer_use_agent"] : "Use this agent";
          expect(text(el, "[data-test='repoint-page-printer-a2:10.0.0.56:9100']")).toBe(move);
          expect(text(el, hpRow)).not.toContain(confirmation);
        } else {
          expect(q(el, hpRow)).toBeNull();
        }
      } finally {
        setLocale(before);
      }
    },
  );

  it("keeps the dialog and the name when the server refuses the add, with Add still pressable", async () => {
    const registerPagePrinter = vi.fn().mockRejectedValue({ code: "page_printer.not_printable" });
    const { el } = await mountWith([office({ agentName: null })], { registerPagePrinter });
    const found = q(el, "[data-test=new-printer-modal]")!.shadowRoot!.querySelector("dialog")!;
    const width = found.getBoundingClientRect().width;
    q(el, "[data-test='add-page-printer-a1:10.0.0.56:9100']")!.click();
    await flush(el);
    const setup = q(el, "[data-test=page-printer-add-modal]") as HTMLElementTagNameMap["wt-modal"];
    expect(found.open).toBe(false);
    expect(setup.shadowRoot!.querySelector("dialog")!.getBoundingClientRect().width).toBeCloseTo(
      width,
    );
    expect(setup.heading).toBe(fill("printers.purpose_setup", { device: "HP LaserJet" }));
    expect(setup.description).toBe(
      `${t("printers.purpose_office_kind")} · ${t("printers.purpose_network")} · 10.0.0.56`,
    );
    typeField(el, "[data-test=page-printer-add-modal] wt-input[name=name]", "Back office");
    await flush(el);
    q(el, "[data-test=confirm-add-page-printer]")!.click();
    await flush(el);
    expect(registerPagePrinter).toHaveBeenCalledOnce();
    expect(q(el, "[data-test=page-printer-add-modal]")).not.toBeNull();
    expect(
      (
        q(el, "[data-test=page-printer-add-modal] wt-input[name=name]") as unknown as {
          value: string;
        }
      ).value,
    ).toBe("Back office");
    expect(await bottomOf(el, footerOf("page-printer-add-modal"))).toBe(
      codeMessage("page_printer.not_printable"),
    );
    expect(isDisabled(el, "[data-test=confirm-add-page-printer]")).toBe(false);
  });

  it("offers Use this agent on another agent's row at an added printer's queue, and moves the printer to that agent", async () => {
    const listPagePrinters = vi.fn().mockResolvedValue([added]);
    const { el, api } = await mountWith(
      [office(), office({ agentId: "a2", agentName: "Bar agent" })],
      { listPagePrinters },
    );
    // The recorded agent's own row is already added, so the scan leaves it out.
    expect(q(el, "[data-test='discovered-row-a1:10.0.0.56:9100']")).toBeNull();
    const repoint = q(el, "[data-test='repoint-page-printer-a2:10.0.0.56:9100']")!;
    expect(repoint.textContent!.trim()).toBe(t("printers.page_printer_use_agent"));
    listPagePrinters.mockResolvedValue([{ ...added, agentId: "a2", agentName: "Bar agent" }]);
    await userEvent.click(repoint);
    await flush(el);
    expect(api.registerPagePrinter).toHaveBeenCalledWith({
      agentId: "a2",
      host: "10.0.0.56",
      port: 631,
      path: "/ipp/print",
    });
    expect(q(el, "[data-test='discovered-row-a2:10.0.0.56:9100']")).toBeNull();
    expect(q(el, "[data-test='repoint-page-printer-a1:10.0.0.56:9100']")).not.toBeNull();
  });

  it("answers that a checked office printer already added through the same agent is added, without pointing at a row", async () => {
    const requestedAt = Date.now();
    const device: DiscoveredPrinter = {
      agentId: "a1",
      agentName: "Kitchen agent",
      transport: "network_tcp",
      host: "10.0.0.56",
      port: 9100,
      name: "HP LaserJet",
      pagePrinter: true,
      office: printable,
      seenNow: false,
      alreadyRegistered: false,
      printerId: null,
      lastSeenAt: new Date(requestedAt).toISOString(),
    };
    const probePrinterAddress = vi.fn().mockResolvedValue({
      host: device.host,
      port: device.port,
      requestedAt,
      expiresAt: requestedAt + 30000,
    });
    const api = stubApi({
      probePrinterAddress,
      listPagePrinters: vi.fn().mockResolvedValue([added]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-printer]")!.click();
    await flush(el);
    typeField(el, "[data-test=probe-host]", "10.0.0.56");
    typeField(el, "[data-test=probe-port]", "9100");
    (api.listDiscoveredPrinters as ReturnType<typeof vi.fn>).mockResolvedValue([device]);
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    expect(text(el, "[data-test=probe-status]")).toBe(t("printers.probe_registered"));
    expect(q(el, "[data-test='discovered-row-a1:10.0.0.56:9100']")).toBeNull();
  });

  it("stops pointing a checked office printer at its row once a live update shows it added through that agent", async () => {
    const requestedAt = Date.now();
    const device = office({ lastSeenAt: new Date(requestedAt).toISOString() });
    const probePrinterAddress = vi.fn().mockResolvedValue({
      host: device.host,
      port: device.port,
      requestedAt,
      expiresAt: requestedAt + 30000,
    });
    const liveData = new LiveData();
    const listPagePrinters = vi.fn().mockResolvedValue([]);
    const api = Object.assign(stubApi({ probePrinterAddress, listPagePrinters }), { liveData });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-printer]")!.click();
    await flush(el);
    typeField(el, "[data-test=probe-host]", "10.0.0.56");
    typeField(el, "[data-test=probe-port]", "9100");
    (api.listDiscoveredPrinters as ReturnType<typeof vi.fn>).mockResolvedValue([device]);
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    expect(text(el, "[data-test=probe-status]")).toBe(t("printers.probe_page_printer"));
    expect(q(el, "[data-test='discovered-row-a1:10.0.0.56:9100']")).not.toBeNull();
    listPagePrinters.mockResolvedValue([added]);
    liveData.invalidate([{ type: "printers", id: "pp1" }]);
    await vi.waitFor(() => expect(listPagePrinters).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(q(el, "[data-test='discovered-row-a1:10.0.0.56:9100']")).toBeNull();
    expect(text(el, "[data-test=probe-status]")).toBe(t("printers.probe_registered"));
  });

  it("answers a checked address with the move row an agent still shows, not the hidden added one", async () => {
    const requestedAt = Date.now();
    const seen = { lastSeenAt: new Date(requestedAt).toISOString() };
    const probePrinterAddress = vi.fn().mockResolvedValue({
      host: "10.0.0.56",
      port: 9100,
      requestedAt,
      expiresAt: requestedAt + 30000,
    });
    const api = stubApi({
      probePrinterAddress,
      listPagePrinters: vi.fn().mockResolvedValue([added]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-printer]")!.click();
    await flush(el);
    typeField(el, "[data-test=probe-host]", "10.0.0.56");
    typeField(el, "[data-test=probe-port]", "9100");
    (api.listDiscoveredPrinters as ReturnType<typeof vi.fn>).mockResolvedValue([
      office(seen),
      office({ ...seen, agentId: "a2", agentName: "Bar agent" }),
    ]);
    q(el, "[data-test=probe-printer]")!.click();
    await flush(el);
    expect(text(el, "[data-test=probe-status]")).toBe(t("printers.probe_page_printer"));
    expect(q(el, "[data-test='repoint-page-printer-a2:10.0.0.56:9100']")).not.toBeNull();
  });

  it("offers a plain Add for an office printer whose A4 registration is switched off, whichever agent it was on", async () => {
    const { el } = await mountWith([office(), office({ host: "10.0.0.57" })], {
      listPagePrinters: vi.fn().mockResolvedValue([
        { ...added, active: false },
        { ...added, id: "pp2", host: "10.0.0.57", agentId: "a2", active: false },
      ]),
    });
    for (const host of ["10.0.0.56", "10.0.0.57"]) {
      expect(q(el, `[data-test='add-page-printer-a1:${host}:9100']`)).not.toBeNull();
      expect(q(el, `[data-test='repoint-page-printer-a1:${host}:9100']`)).toBeNull();
      expect(text(el, `[data-test='discovered-row-a1:${host}:9100']`)).not.toContain(
        t("printers.page_printer_other_agent"),
      );
    }
  });

  const notAPrinter = (): DiscoveredPrinter => ({
    ...office(),
    transport: "bluetooth",
    host: undefined,
    localKey: "AA:BB:CC:DD:EE:01",
    name: "Headphones",
    pagePrinter: undefined,
    office: undefined,
    printerLike: false,
  });

  it("says every printer found is already added when the scan found only added ones", async () => {
    const { el } = await mountWith([office(), notAPrinter()], {
      listPagePrinters: vi.fn().mockResolvedValue([added]),
    });
    const table = q(el, "[data-test=discovered-table]") as import("@waitron/ui").WtDataTable;
    expect(table.emptyMessage).toBe(t("printers.discovered_all_added"));
  });

  it("keeps the nothing-found message when the scan found only devices that are not printers", async () => {
    const { el } = await mountWith([notAPrinter()]);
    const table = q(el, "[data-test=discovered-table]") as import("@waitron/ui").WtDataTable;
    expect([t("printers.scan_empty"), t("printers.no_discovered")]).toContain(table.emptyMessage);
  });

  it("leaves out an office printer already added through the agent that reports it, and keeps one to move from a gone agent", async () => {
    const { el } = await mountWith(
      [office(), office({ host: "10.0.0.57" }), office({ host: "10.0.0.58" })],
      {
        listPagePrinters: vi
          .fn()
          .mockResolvedValue([
            added,
            { ...added, id: "pp2", host: "10.0.0.57", agentId: null, agentName: null },
          ]),
      },
    );
    expect(q(el, "[data-test='discovered-row-a1:10.0.0.56:9100']")).toBeNull();
    expect(q(el, "[data-test='repoint-page-printer-a1:10.0.0.57:9100']")).not.toBeNull();
    expect(text(el, "[data-test='discovered-row-a1:10.0.0.57:9100']")).toContain(
      t("printers.page_printer_no_agent"),
    );
    expect(q(el, "[data-test='add-page-printer-a1:10.0.0.58:9100']")).not.toBeNull();
  });

  it("keeps a live list delivered while a move's own re-read is still out", async () => {
    let answerReread!: (rows: PagePrinterRow[]) => void;
    const moved = { ...added, agentId: "a2", agentName: "Bar agent" };
    const listPagePrinters = vi.fn().mockResolvedValue([added]);
    const liveData = new LiveData();
    const { el } = await mountWith([office(), office({ agentId: "a2", agentName: "Bar agent" })], {
      listPagePrinters,
      liveData,
    } as Partial<DashboardApi>);
    listPagePrinters.mockImplementationOnce(
      () => new Promise<PagePrinterRow[]>((resolve) => (answerReread = resolve)),
    );
    await userEvent.click(q(el, "[data-test='repoint-page-printer-a2:10.0.0.56:9100']")!);
    await vi.waitFor(() => expect(listPagePrinters).toHaveBeenCalledTimes(2));
    listPagePrinters.mockResolvedValue([moved]);
    liveData.invalidate([{ type: "printers", id: "pp1" }]);
    await vi.waitFor(() => expect(listPagePrinters).toHaveBeenCalledTimes(3));
    await flush(el);
    expect(q(el, "[data-test='discovered-row-a2:10.0.0.56:9100']")).toBeNull();
    // The re-read began before the live delivery, so its older answer must not replace it.
    answerReread([added]);
    await flush(el);
    expect(q(el, "[data-test='discovered-row-a2:10.0.0.56:9100']")).toBeNull();
    expect(q(el, "[data-test='repoint-page-printer-a1:10.0.0.56:9100']")).not.toBeNull();
  });

  it("sends one move however often it is pressed while the first is out", async () => {
    let answer!: (value: { id: string; outcome: "repointed" }) => void;
    const registerPagePrinter = vi
      .fn()
      .mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { el } = await mountWith([office({ agentId: "a2", agentName: "Bar agent" })], {
      listPagePrinters: vi.fn().mockResolvedValue([added]),
      registerPagePrinter,
    });
    const repoint = q(el, "[data-test='repoint-page-printer-a2:10.0.0.56:9100']")!;
    repoint.click();
    repoint.click();
    await flush(el);
    expect(registerPagePrinter).toHaveBeenCalledOnce();
    answer({ id: "pp1", outcome: "repointed" });
    await flush(el);
  });

  it("reports a failed re-read after a successful move as a load failure, not a refused move", async () => {
    const listPagePrinters = vi.fn().mockResolvedValue([added]);
    const { el, api } = await mountWith([office({ agentId: "a2", agentName: "Bar agent" })], {
      listPagePrinters,
    });
    listPagePrinters.mockRejectedValue({ code: "network.unreachable" });
    await userEvent.click(q(el, "[data-test='repoint-page-printer-a2:10.0.0.56:9100']")!);
    await flush(el);
    expect(api.registerPagePrinter).toHaveBeenCalledOnce();
    expect(q(el, "[data-test=printer-refresh-error]")).not.toBeNull();
    expect(await discoveredRefusal(el)).toBe("");
  });

  it("adds through the agent whose own report it is, not the one it was lent to", async () => {
    const { el, api } = await mountWith([
      office(),
      office({ agentId: "a2", agentName: "Bar agent", officeLent: true }),
    ]);
    expect(q(el, "[data-test='add-page-printer-a1:10.0.0.56:9100']")).not.toBeNull();
    expect(q(el, "[data-test='add-page-printer-a2:10.0.0.56:9100']")).toBeNull();
    expect(q(el, "[data-test='repoint-page-printer-a2:10.0.0.56:9100']")).toBeNull();
    expect(q(el, "[data-test='register-a1:10.0.0.56:9100']")).toBeNull();
    const rows = (q(el, "[data-test=discovered-table]") as import("@waitron/ui").WtDataTable)
      .rows as DiscoveredPrinter[];
    expect(rows.map((row) => row.agentId)).toEqual(["a1"]);
    expect(api.registerPagePrinter).not.toHaveBeenCalled();
  });

  it("offers nothing on a lent report at an added printer recorded for another agent", async () => {
    const { el } = await mountWith(
      [office({ agentId: "a2", agentName: "Bar agent", officeLent: true })],
      { listPagePrinters: vi.fn().mockResolvedValue([added]) },
    );
    expect(q(el, "[data-test='repoint-page-printer-a2:10.0.0.56:9100']")).toBeNull();
    expect(text(el, "[data-test='page-printer-a2:10.0.0.56:9100']")).toBe(
      t("printers.page_printer_lent"),
    );
  });

  it("sends another row's Use this agent while one row's request is out, and keeps the first row busy", async () => {
    let answer!: (value: { id: string; outcome: "enabled" }) => void;
    const registerPagePrinter = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      .mockResolvedValue({ id: "pp1", outcome: "repointed" });
    const { el } = await mountWith(
      [office(), office({ host: "10.0.0.66", agentId: "a2", agentName: "Bar agent" })],
      {
        listPagePrinters: vi.fn().mockResolvedValue([
          { ...added, agentId: "a2" },
          { ...added, id: "pp2", host: "10.0.0.66" },
        ]),
        registerPagePrinter,
      },
    );
    const enable = "[data-test='repoint-page-printer-a1:10.0.0.56:9100']";
    const repoint = "[data-test='repoint-page-printer-a2:10.0.0.66:9100']";
    q(el, enable)!.click();
    await flush(el);
    expect(q(el, enable)!.hasAttribute("loading")).toBe(true);
    expect(q(el, repoint)!.hasAttribute("loading")).toBe(false);
    expect(isDisabled(el, repoint)).toBe(false);
    q(el, repoint)!.click();
    await flush(el);
    expect(registerPagePrinter).toHaveBeenCalledTimes(2);
    expect(registerPagePrinter).toHaveBeenLastCalledWith({
      agentId: "a2",
      host: "10.0.0.66",
      port: 631,
      path: "/ipp/print",
    });
    expect(q(el, enable)!.hasAttribute("loading")).toBe(true);
    answer({ id: "pp1", outcome: "enabled" });
    await flush(el);
  });

  it.each([
    ["es-ES", es["printers.page_printer_no_agent"]],
    ["ca-ES", "Afegida. Ja no té cap agent d’impressió."],
    ["ca-ES-valencia", "Afegida. Ja no té cap agent d’impressió."],
  ] as const)(
    "says no agent is recorded and offers Use this agent in %s",
    async (locale, wording) => {
      const previous = currentLocale();
      setLocale(locale);
      onTestFinished(() => setLocale(previous));
      const { el } = await mountWith([office()], {
        listPagePrinters: vi.fn().mockResolvedValue([{ ...added, agentId: null, agentName: null }]),
      });
      expect(text(el, "[data-test='discovered-row-a1:10.0.0.56:9100']")).toContain(wording);
      expect(text(el, "[data-test='discovered-row-a1:10.0.0.56:9100']")).not.toContain(
        t("printers.page_printer_other_agent"),
      );
      expect(q(el, "[data-test='repoint-page-printer-a1:10.0.0.56:9100']")).not.toBeNull();
    },
  );

  it("shows a refused move above Close and keeps the row and its action", async () => {
    const registerPagePrinter = vi.fn().mockRejectedValue({ code: "page_printer.not_found" });
    const { el } = await mountWith([office({ agentId: "a2", agentName: "Bar agent" })], {
      listPagePrinters: vi.fn().mockResolvedValue([added]),
      registerPagePrinter,
    });
    await userEvent.click(q(el, "[data-test='repoint-page-printer-a2:10.0.0.56:9100']")!);
    await flush(el);
    expect(registerPagePrinter).toHaveBeenCalledOnce();
    expect(await discoveredRefusal(el)).toContain(codeMessage("page_printer.not_found"));
    expect(q(el, "[data-test='discovered-row-a2:10.0.0.56:9100']")).not.toBeNull();
    expect(isDisabled(el, "[data-test='repoint-page-printer-a2:10.0.0.56:9100']")).toBe(false);
    registerPagePrinter.mockResolvedValue({ id: "pp1", outcome: "repointed" });
    await userEvent.click(q(el, "[data-test='repoint-page-printer-a2:10.0.0.56:9100']")!);
    await flush(el);
    expect(registerPagePrinter).toHaveBeenCalledTimes(2);
    expect(await discoveredRefusal(el)).toBe("");
  });
});

describe("one table for every printer", () => {
  beforeEach(() => {
    history.replaceState(null, "", "/");
  });
  afterEach(() => {
    sessionStorage.removeItem("waitron.printers.table");
    localStorage.removeItem("waitron.printers.table:columns");
    localStorage.removeItem("waitron.printers.table:column-order");
  });

  const PAGE_ROWS = [
    pageRow(),
    pageRow({ id: "pp2", name: "Back office", host: "10.0.0.57" }),
    pageRow({
      id: "pp3",
      name: "Old laser",
      host: "10.0.0.58",
      active: true,
      agentId: null,
      agentName: null,
      media: "na_letter_8.5x11in",
    }),
  ];
  const narrow: Printer = { ...printers[0]!, id: "p5", name: "Bar 58", paperWidth: "58mm" };

  async function mountTable(overrides: Partial<DashboardApi> = {}, canManage = true) {
    const api = stubApi({
      listPrinters: vi.fn().mockResolvedValue([...printers, narrow]),
      listPagePrinters: vi.fn().mockResolvedValue(PAGE_ROWS),
      updatePagePrinter: vi.fn().mockResolvedValue(undefined),
      printPagePrinterTestPage: vi
        .fn<(id: string) => Promise<PageTestPage>>()
        .mockResolvedValue({ id: "tp1", status: "waiting" }),
      getPagePrinterDeleteImpact: vi.fn(async (id: string) => ({
        target: { id, name: "Back office" },
        refusals: [],
        ends: [],
        removes: [],
      })),
      deletePagePrinter: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    } as Partial<DashboardApi>);
    // Live re-reads go through the passive client, so it answers with the same stubs.
    const background = {
      ...api,
      readPagePrinterTestPage: vi
        .fn<(id: string) => Promise<PageTestPage | null>>()
        .mockResolvedValue({ id: "tp1", status: "sent" }),
    };
    Object.assign(api, { background });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api,
      canManage,
      testPagePollMs: 1,
    } as Partial<PrintersScreen>);
    await flush(el);
    await selectTab(el, "printers");
    return { el, api, background };
  }
  type Table = HTMLElement & {
    rows: unknown[];
    columns: { key: string; pinned?: string; label: string }[];
    emptyMessage: string;
    updateComplete: Promise<unknown>;
  };
  const table = (el: PrintersScreen) => q(el, "[data-test=printers-table]") as unknown as Table;
  const headers = (el: PrintersScreen) =>
    [...table(el).shadowRoot!.querySelectorAll("thead th")].map((th) =>
      th.textContent!.replace(/[▲▼]/g, "").trim(),
    );
  const textOf = (el: PrintersScreen, sel: string) =>
    q(el, sel)?.textContent?.replace(/\s+/g, " ").trim();
  const rowOf = (el: PrintersScreen, id: string) =>
    q(el, `[data-test=printer-row-${id}]`)!.closest("tr")!;
  const cellOf = (el: PrintersScreen, id: string, key: string) => {
    const heading = table(el).shadowRoot!.querySelector<HTMLTableCellElement>(
      `th[part="column-${key}"]`,
    );
    return heading ? rowOf(el, id).cells[heading.cellIndex] : undefined;
  };
  const menuIn = (el: PrintersScreen, id: string) =>
    rowOf(el, id).querySelector("dashboard-row-actions") as
      (HTMLElement & { label: string }) | null;
  const menuLabels = (el: PrintersScreen, id: string) =>
    [...menuIn(el, id)!.querySelectorAll("a[href], wt-button")].map((b) => b.textContent!.trim());
  const modal = (el: PrintersScreen) => q(el, "[data-test=printer-details-modal]")!;
  const inDetails = (el: PrintersScreen, sel: string) => deepQuery(modal(el), sel);

  it("shows printer purposes and the item link in one phone row", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    const locale = currentLocale();
    onTestFinished(async () => {
      setLocale(locale);
      await page.viewport(...viewport);
    });
    setLocale("en");
    await page.viewport(390, 844);
    const { el } = await mountTable({
      listPrinters: vi
        .fn()
        .mockResolvedValue([{ ...printers[0], lastPrintAt: "2026-11-25T18:00:00Z" }]),
      listPrinterProfiles: vi.fn().mockResolvedValue([
        { ...printerProfiles[0], roles: ["receipt", "payment_slip", "cash_drawer", "invoice"] },
        { ...printerProfiles[1], printerId: null, pagePrinterId: "pp1", roles: ["invoice"] },
      ]),
      listPrinterStationNames: vi.fn().mockResolvedValue(usedByStations),
    });
    const row = rowOf(el, "p1");
    expect(row.querySelector('[part="phone-row-detail"]')?.textContent?.trim()).toBe(
      "Receipts, payment slips\u00a0· kitchen tickets\u00a0· full invoices\u00a0· cash drawer",
    );
    expect(rowOf(el, "pp1").querySelector('[part="phone-row-detail"]')?.textContent?.trim()).toBe(
      "Full invoices (A4)",
    );
    expect(row.querySelector("a[href]")?.getAttribute("href")).toBe(
      "/printers/view/printers/printer/p1",
    );
    expect(menuIn(el, "p1")).toBeVisible();
    const status = row.querySelector('[part="phone-row-end"]')!;
    const dot = status.querySelector("dashboard-status-dot")!;
    expect(dot).toBeVisible();
    expect(dot.getAttribute("aria-hidden")).toBe("true");
    expect(status.textContent?.trim()).toBe("Working");
  });

  it.each([390, 1440])("keeps the printers' green and amber dots at %i px", async (width) => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(width, 900);
    const working = { ...printers[0]!, lastPrintAt: "2026-11-25T18:00:00Z" };
    const failed = { ...working, id: "failed", lastDeliveryFailure: "print_job.delivery_failed" };
    const { el } = await mountTable({
      listPrinters: vi.fn().mockResolvedValue([working, failed]),
    });
    expect(table(el).hasAttribute("phone-rows")).toBe(width === 390);
    const dotColour = (id: string) =>
      getComputedStyle(rowOf(el, id).querySelector("dashboard-status-dot")!).backgroundColor;

    el.parentElement!.dataset.theme = "light";
    expect.soft(dotColour(working.id)).toBe("rgb(45, 147, 75)");
    expect.soft(dotColour(failed.id)).toBe("rgb(201, 138, 0)");

    el.parentElement!.dataset.theme = "dark";
    expect.soft(dotColour(working.id)).toBe("rgb(74, 192, 141)");
    expect.soft(dotColour(failed.id)).toBe("rgb(242, 178, 76)");
  });

  it("opens with the frame's columns and describes what each printer prints", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1280, 900);
    const before = currentLocale();
    setLocale("en");
    try {
      const { el } = await mountTable({
        listPrinters: vi
          .fn()
          .mockResolvedValue([
            { ...printers[0], hasCashDrawer: true },
            { ...printers[1], active: true },
            printers[2],
            { ...narrow, hasCashDrawer: true },
          ]),
        listPrinterProfiles: vi.fn().mockResolvedValue([
          { ...printerProfiles[0], roles: ["receipt", "payment_slip", "cash_drawer"] },
          { ...printerProfiles[1], printerId: null, pagePrinterId: "pp1", roles: ["invoice"] },
          { ...printerProfiles[2], printerId: "p2", roles: ["invoice"] },
          { ...printerProfiles[2], printerId: "p5", roles: ["cash_drawer"] },
        ]),
        listPrinterStationNames: vi.fn().mockResolvedValue(usedByStations),
      });
      expect.soft(t("printers.summary_printed")).toBe("Last sent {time}.");
      expect(headers(el)).toEqual([
        "Name",
        "Status",
        "Prints",
        "Reached through",
        "Last sent",
        "Actions",
      ]);
      expect(
        cellOf(el, "p1", "printerStatus")?.querySelector("dashboard-status-dot"),
      ).toBeVisible();
      const uses = (id: string) => cellOf(el, id, "prints")?.textContent?.trim();
      expect([...cellOf(el, "p1", "prints")!.children].map((line) => line.textContent)).toEqual([
        "Receipts, payment slips: Waitstaff",
        "Kitchen tickets: Bar",
        "Cash drawer: Waitstaff",
      ]);
      expect(uses("p2")).toMatch(/Full invoices: Counter/);
      expect(uses("p5")).toBe("Cash drawer: Counter");
      expect(uses("pp1")).toBe("Full invoices (A4): Waitstaff");
      expect(uses("p3")).toBe("Nothing yet");
    } finally {
      setLocale(before);
    }
  });

  describe("what the venue's printers print", () => {
    const noUses = {
      listPrinterProfiles: vi.fn().mockResolvedValue([]),
      listPrinterStationNames: vi.fn().mockResolvedValue([]),
    };
    const venue = (
      receiptPrinterId: string | null,
      invoicePrinterId: string | null,
      departmentReceipts: VenuePrintersView["departmentReceipts"] = [],
    ) => ({
      getVenuePrinters: vi
        .fn()
        .mockResolvedValue({ receiptPrinterId, invoicePrinterId, revision: 1, departmentReceipts }),
    });
    const lines = (el: PrintersScreen, id: string) =>
      [...cellOf(el, id, "prints")!.querySelectorAll('[part="printer-prints"]')].map(
        (line) => line.textContent,
      );
    let locale: string;
    let viewport: [number, number];
    beforeEach(() => {
      locale = currentLocale();
      viewport = [innerWidth, innerHeight];
      setLocale("en");
    });
    afterEach(async () => {
      setLocale(locale);
      await page.viewport(...viewport);
    });

    it("lists the Dashboard's receipts and invoices on the printers the venue chose", async () => {
      await page.viewport(1280, 900);
      const { el } = await mountTable({ ...noUses, ...venue("p3", "pp2") });
      await expect.poll(() => lines(el, "p3")).toEqual(["Dashboard receipts: Booking payments"]);
      expect(lines(el, "pp2")).toEqual(["Dashboard invoices: Booking payments"]);
      expect(cellOf(el, "pp1", "prints")!.textContent!.trim()).toBe("Nothing yet");
    });

    it("lists both on a printer chosen for both", async () => {
      await page.viewport(1280, 900);
      const { el } = await mountTable({ ...noUses, ...venue("p3", "p3") });
      await expect
        .poll(() => lines(el, "p3"))
        .toEqual(["Dashboard receipts: Booking payments", "Dashboard invoices: Booking payments"]);
    });

    it("names both in a phone row", async () => {
      await page.viewport(390, 844);
      const { el } = await mountTable({ ...noUses, ...venue("p3", "p3") });
      await expect
        .poll(() => rowOf(el, "p3").textContent)
        .toContain("Dashboard receipts\u00a0· dashboard invoices");
      expect(rowOf(el, "p3").textContent).not.toContain("Prints nothing yet");
    });

    it("names every department whose receipts a printer prints", async () => {
      await page.viewport(1280, 900);
      const departments = [
        { departmentName: "Dining room", printerId: "p3" },
        { departmentName: "Garden", printerId: "p3" },
        { departmentName: "Terrace", printerId: "p1" },
      ];
      const { el } = await mountTable({ ...noUses, ...venue("p3", null, departments) });
      await expect
        .poll(() => lines(el, "p3"))
        .toEqual([
          "Dashboard receipts: Booking payments",
          "Department receipts: Dining room, Garden",
        ]);
      expect(lines(el, "p1")).toEqual(["Department receipts: Terrace"]);
      await page.viewport(390, 844);
      await expect.poll(() => rowOf(el, "p1").textContent).toContain("Department receipts");
      expect(rowOf(el, "p1").textContent).not.toContain("Prints nothing yet");
    });

    it("never says a printer prints nothing to a person who cannot read the venue's choices", async () => {
      await page.viewport(1280, 900);
      const getVenuePrinters = vi.fn();
      const { el, api } = await mountTable({ ...noUses, getVenuePrinters }, false);
      await expect.poll(() => cellOf(el, "p3", "prints")?.textContent?.trim()).toBe("—");
      expect(api.getVenuePrinters).not.toHaveBeenCalled();
      await page.viewport(390, 844);
      await expect.poll(() => rowOf(el, "p3").textContent).not.toContain("nothing yet");
    });
  });

  it("shows the last delivering network agent, reporting local agents and the registered office agent", async () => {
    const { el } = await mountTable({
      listPrinters: vi
        .fn()
        .mockResolvedValue([
          { ...printers[0], lastPrintAgentId: "a1", lastPrintAt: "2026-11-25T18:00:00Z" },
          { ...printers[1] },
          { ...printers[2] },
          { ...printers[2], id: "belt", name: "Belt", transport: "bluetooth", localKey: "belt" },
          { ...printers[2], id: "lost", name: "Lost USB", localKey: "lost", active: true },
        ]),
      listDiscoveredPrinters: vi.fn().mockResolvedValue([
        {
          ...discoveredRegisteredNetwork[0],
          agentId: "a2",
          agentName: "Scanner",
          lastSeenAt: "2026-11-25T18:01:00Z",
        },
        discovered[1],
        { ...discovered[1], printerId: "belt", transport: "bluetooth", localKey: "belt" },
        { ...discovered[1], printerId: "lost", localKey: "lost", seenNow: false },
      ]),
    });
    const via = (id: string) => cellOf(el, id, "reachedThrough")?.textContent?.trim();
    expect(via("p1")).toBe("Kitchen agent");
    expect(via("p3")).toBe("Kitchen agent (USB)");
    expect(via("belt")).toBe("Kitchen agent (Bluetooth)");
    expect(via("pp1")).toBe("Kitchen agent");
    expect(via("pp3")).toBe("—");
    expect(via("p2")).toBe("—");
    expect(via("lost")).toBe("—");
  });

  it("puts printers needing attention first and can show only those rows", async () => {
    const { el } = await mountTable({
      listPrinters: vi.fn().mockResolvedValue([
        { ...printers[0]!, id: "second", name: "Beta", lastPrintAt: "2026-11-25T18:00:00Z" },
        { ...printers[0]!, id: "working", name: "Alpha", lastPrintAt: "2026-11-25T18:00:00Z" },
        {
          ...printers[0]!,
          id: "failed",
          name: "Aardvark",
          pendingJobs: 2,
          lastDeliveryFailure: "print_job.delivery_failed",
          lastDeliveryFailureAt: "2026-11-25T18:01:00Z",
        },
        {
          ...printers[0]!,
          id: "unreachable",
          name: "Zulu",
          lastDeliveryFailure: "print_job.could_not_connect",
        },
      ]),
      listPagePrinters: vi.fn().mockResolvedValue([]),
    });
    const shown = () =>
      [...table(el).shadowRoot!.querySelectorAll('[data-test^="printer-row-"]')].map((row) =>
        row.textContent!.trim(),
      );
    expect.soft(shown()).toEqual(["Zulu", "Aardvark", "Alpha", "Beta"]);
    const nameHeading = table(el).shadowRoot!.querySelector('[part="column-name"]')!;
    expect(nameHeading.getAttribute("aria-sort")).toBeNull();
    expect(nameHeading.textContent).not.toMatch(/[▲▼]/);
    const banner = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      "[data-test=printer-attention]",
    )!;
    const showOnly = banner.shadowRoot!.querySelector("wt-button")!;
    const target = showOnly.shadowRoot!.querySelector("button")!.getBoundingClientRect();
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    await userEvent.click(showOnly);
    await expect.poll(() => shown().sort()).toEqual(["Aardvark", "Zulu"]);
    await expect.poll(() => banner.shadowRoot!.querySelector("wt-button")).toBeNull();
  });

  it("says the print agent isn't answering in the row, the count and the details until it answers again", async () => {
    const liveData = new LiveData();
    const lastPrintAt = "2026-11-25T18:00:00Z";
    const unreachable = t("printers.list_unreachable");
    const silent = t("printers.list_agent_silent");
    const working = t("printers.list_working");
    const waiting = fill("printers.list_waiting", { count: "1" });
    const { el, api } = await mountTable({
      liveData,
      listAgents: vi.fn().mockResolvedValue([{ ...agents[0]!, answering: false }]),
      listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, pendingJobs: 1, lastPrintAt }]),
      listPagePrinters: vi.fn().mockResolvedValue([]),
    });
    const row = () => rowOf(el, "p1").textContent;
    const attention = () => q(el, "[data-test=printer-attention]")?.textContent;
    expect(row()).toContain(unreachable);
    expect(row()).toContain(`${silent}\u00a0· ${waiting}`);
    expect(attention()).toContain(t("printers.list_attention_one"));
    await openPrinterDetails(el);
    const summary = () => q(el, "[data-test=printer-section-status]")!;
    expect(summary().dataset.tone).toBe("danger");
    expect(summary().querySelector("h3")?.textContent?.trim()).toBe(unreachable);
    const sentence = timeSentence(summary().querySelector("p"));
    expect(sentence.text.startsWith(`${silent}. ${t("printers.summary_printed")}`)).toBe(true);
    expect(sentence.at).toBe(lastPrintAt);

    vi.mocked(api.listAgents).mockResolvedValue([{ ...agents[0]!, answering: true }]);
    liveData.invalidate([{ type: "print_agents", id: "a1" }]);
    await expect.poll(row).toContain(working);
    expect(row()).toContain(waiting);
    expect(row()).not.toContain(silent);
    expect(attention()).toBeUndefined();
    expect(summary().querySelector("h3")?.textContent?.trim()).toBe(working);
    expect(summary().textContent).not.toContain(silent);
  });

  it("does not call the print agent silent when the agents could not be read", async () => {
    const { el } = await mountTable({
      listAgents: vi.fn().mockRejectedValue({ code: "server.internal" }),
      listPrinters: vi
        .fn()
        .mockResolvedValue([
          { ...printers[0]!, pendingJobs: 1, lastPrintAt: "2026-11-25T18:00:00Z" },
        ]),
    });
    expect(rowOf(el, "p1").textContent).toContain(t("printers.list_working"));
    expect(rowOf(el, "p1").textContent).not.toContain(t("printers.list_agent_silent"));
  });

  it("does not call the print agent silent before the agents have been read", async () => {
    const { el } = await mountTable({
      listAgents: vi.fn(() => new Promise<PrintAgentRow[]>(() => {})),
      // Another list failing opens the page before the agents answer.
      listPrinterProfiles: vi.fn().mockRejectedValue({ code: "server.internal" }),
      listPrinters: vi
        .fn()
        .mockResolvedValue([
          { ...printers[0]!, pendingJobs: 1, lastPrintAt: "2026-11-25T18:00:00Z" },
        ]),
    });
    expect(rowOf(el, "p1").textContent).toContain(t("printers.list_working"));
    expect(rowOf(el, "p1").textContent).not.toContain(t("printers.list_agent_silent"));
  });

  it("keeps the failed attempt in a network printer's details while no print agent answers", async () => {
    const { el } = await mountTable({
      listAgents: vi.fn().mockResolvedValue([{ ...agents[0]!, answering: false }]),
      listPrinters: vi.fn().mockResolvedValue([
        {
          ...printers[0]!,
          pendingJobs: 1,
          lastDeliveryFailure: "print_job.could_not_connect",
          lastDeliveryFailureAt: "2026-11-25T18:00:00Z",
        },
      ]),
    });
    await openPrinterDetails(el);
    const summary = q(el, "[data-test=printer-section-status]")!;
    expect(summary.querySelector("h3")?.textContent?.trim()).toBe(t("printers.list_unreachable"));
    expect(summary.textContent).toContain(t("printers.summary_could_not_connect"));
    expect(summary.textContent).not.toContain(t("printers.list_agent_silent"));
  });

  it("keeps calling the print agent silent when a later read of the agents fails", async () => {
    const liveData = new LiveData();
    const { el, api } = await mountTable({
      liveData,
      listAgents: vi.fn().mockResolvedValue([{ ...agents[0]!, answering: false }]),
      listPrinters: vi
        .fn()
        .mockResolvedValue([
          { ...printers[0]!, pendingJobs: 1, lastPrintAt: "2026-11-25T18:00:00Z" },
        ]),
    });
    const row = () => rowOf(el, "p1").textContent;
    expect(row()).toContain(t("printers.list_agent_silent"));
    const reads = vi.mocked(api.listAgents).mock.calls.length;
    vi.mocked(api.listAgents).mockRejectedValue({ code: "server.internal" });
    liveData.invalidate([{ type: "print_agents", id: "a1" }]);
    await expect.poll(() => vi.mocked(api.listAgents).mock.calls.length).toBeGreaterThan(reads);
    await new Promise((resolve) => setTimeout(resolve)); // the refusal has reached the screen
    await el.updateComplete;
    expect(row()).toContain(t("printers.list_agent_silent"));
    expect(row()).not.toContain(t("printers.list_working"));
  });

  it("keeps the name and status wide when desktop filters open", async () => {
    const before = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...before));
    await page.viewport(1280, 900);
    const { el } = await mountTable({
      listPrinters: vi.fn().mockResolvedValue([
        {
          ...printers[0]!,
          name: "Kitchen",
          lastDeliveryFailure: "print_job.could_not_connect",
          lastDeliveryFailureAt: "2026-11-25T18:01:00Z",
        },
      ]),
    });
    el.style.maxWidth = "880px";
    const root = table(el).shadowRoot!;
    const scroll = root.querySelector(".scroll")!;
    const closedWidth = scroll.clientWidth;
    await userEvent.click(root.querySelector(".filters-trigger")!);
    await expect.poll(() => scroll.clientWidth).toBeLessThan(closedWidth);
    const name = root.querySelector('[part="column-name"]')!;
    const status = root.querySelector('[part="column-printerStatus"]')!;
    expect(root.querySelector(".filters-panel")!.checkVisibility()).toBe(true);
    expect(name.getBoundingClientRect().width).toBeGreaterThanOrEqual(160);
    expect(status.getBoundingClientRect().width).toBeGreaterThanOrEqual(192);
  });

  it.each([
    [
      "en-GB",
      1,
      "Print failed",
      "Last print failed · {time}",
      "1 printer needs attention. Shown first.",
    ],
    [
      "es-ES",
      1,
      "No se pudo imprimir",
      "La última impresión falló · {time}",
      "1 impresora necesita atención. Aparece primero.",
    ],
    [
      "es-ES",
      2,
      "No se pudo imprimir",
      "La última impresión falló · {time}",
      "2 impresoras necesitan atención. Aparecen primero.",
    ],
  ] as const)(
    "shows the print failure and attention banner in %s for %i printers",
    async (locale, count, label, detail, banner) => {
      const before = currentLocale();
      try {
        setLocale(locale);
        vi.setSystemTime(new Date(2026, 10, 26, 12));
        onTestFinished(() => {
          vi.useRealTimers();
        });
        const failed = {
          ...printers[0]!,
          lastDeliveryFailure: "print_job.delivery_failed",
          lastDeliveryFailureAt: new Date(2026, 10, 25, 18, 11).toISOString(),
        };
        const { el } = await mountTable({
          listPrinters: vi
            .fn()
            .mockResolvedValue(
              count === 1 ? [failed] : [failed, { ...failed, id: "second", name: "Station" }],
            ),
          listPagePrinters: vi.fn().mockResolvedValue([]),
        });
        const status = rowOf(el, failed.id).querySelector('[part~="printer-list-status"]')!;
        expect.soft(status.textContent).toBe(label);
        expect
          .soft(status.querySelector("dashboard-status-dot")?.getAttribute("tone"))
          .toBe("warning");
        expect
          .soft(timeSentence(status.nextElementSibling))
          .toEqual({ text: detail, at: failed.lastDeliveryFailureAt });
        expect(
          el.shadowRoot!.querySelector("[data-test=printer-attention]")?.textContent,
        ).toContain(banner);
      } finally {
        setLocale(before);
      }
    },
  );

  it.each([390, 360, 320])("fits Name and Status beside the row menu at %i px", async (width) => {
    const before = [innerWidth, innerHeight] as const;
    await page.viewport(width, 844);
    try {
      const { el } = await mountTable({
        listPrinters: vi.fn().mockResolvedValue([
          {
            ...printers[0]!,
            name: "Kitchen service counter",
            pendingJobs: 12,
            lastDeliveryFailure: "print_job.delivery_failed",
            lastDeliveryFailureAt: "2026-11-25T18:01:00Z",
          },
        ]),
      });
      expect(innerWidth).toBe(width);
      el.style.marginInline = "var(--wt-space-4)";
      const row = rowOf(el, "p1");
      const menu = row.querySelector('[data-pinned="end"]')!;
      const name = row.querySelector('[part="printer-name"]')!;
      const status = row.querySelector('[part~="job-status"]')!;
      const detail = row.querySelector('[part~="printer-status-detail"]')!;
      const tableRoot = table(el).shadowRoot!;
      const filter = tableRoot.querySelector(".filters-trigger")!.getBoundingClientRect();
      const search = tableRoot.querySelector('wt-input[name="search"]')!.getBoundingClientRect();
      expect(search.top).toBeLessThan(filter.bottom);
      expect(status.textContent).toBe(t("printers.list_failed"));
      expect(detail.textContent).toContain("12");
      expect(menu.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
      for (const text of [name, status, detail]) {
        expect(text.getBoundingClientRect().right, text.textContent!).toBeLessThanOrEqual(
          menu.getBoundingClientRect().left,
        );
      }
    } finally {
      await page.viewport(...before);
    }
  });

  it("wraps the Spanish printer name before the status on a 390 px phone", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    const locale = currentLocale();
    onTestFinished(async () => {
      setLocale(locale);
      await page.viewport(...viewport);
    });
    setLocale("es-ES");
    await page.viewport(390, 844);
    const { el } = await mountTable({
      listPrinters: vi
        .fn()
        .mockResolvedValue([
          { ...printers[0], name: "Printer for the terrace delicatessen counter" },
        ]),
    });
    el.style.marginInline = "var(--wt-space-4)";
    const row = rowOf(el, "p1");
    const title = row.querySelector('[part="printer-name"]')!;
    const status = row.querySelector('[part~="printer-list-status"]')!;
    await document.fonts.ready;
    expect(textLines(title).length).toBeGreaterThan(1);
    const label = document.createRange();
    label.selectNode(status.lastChild!);
    expect(label.getClientRects()).toHaveLength(1);
  });

  function textLines(element: Element): DOMRect[] {
    const range = document.createRange();
    range.selectNodeContents(element);
    return [...range.getClientRects()];
  }

  it("keeps long assignment names out of the phone row while showing pending jobs", async () => {
    const before = [innerWidth, innerHeight] as const;
    const locale = currentLocale();
    setLocale("en");
    await page.viewport(390, 844);
    try {
      const { el } = await mountTable({
        listPrinters: vi.fn().mockResolvedValue([
          { ...printers[0], name: "Deli", pendingJobs: 3 },
          { ...printers[0], id: "bar", name: "Bar", pendingJobs: 3 },
        ]),
        listPagePrinters: vi.fn().mockResolvedValue([]),
        listPrinterProfiles: vi
          .fn()
          .mockResolvedValue([
            { ...printerProfiles[0], profileName: "Delicatessen counter and takeaway terrace" },
          ]),
      });
      el.style.marginInline = "var(--wt-space-4)";
      const detail = rowOf(el, "p1").querySelector('[part="phone-row-detail"]')!;
      expect(detail.textContent).not.toContain("Delicatessen counter and takeaway terrace");
      expect(detail.textContent).toContain("3\u00a0waiting");
      expect(rowOf(el, "bar").textContent).toContain("Prints nothing yet");
      expect(rowOf(el, "p1").getBoundingClientRect().height).toBeCloseTo(
        rowOf(el, "bar").getBoundingClientRect().height,
        0,
      );
    } finally {
      setLocale(locale);
      await page.viewport(...before);
    }
  });

  it("keeps Spanish printer facts readable with room above the desktop row divider", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1280, 900);
    const before = currentLocale();
    setLocale("es-ES");
    try {
      const { el } = await mountTable({
        listPrinters: vi.fn().mockResolvedValue([
          {
            ...printers[0],
            name: "Delicatessen counter",
            pendingJobs: 3,
            lastDeliveryFailure: "print_job.could_not_connect",
            lastDeliveryFailureAt: "2026-12-05T18:11:00Z",
          },
          { ...printers[2], name: "Terrace", active: true, transport: "bluetooth" },
        ]),
        listDiscoveredPrinters: vi
          .fn()
          .mockResolvedValue([{ ...discovered[1], transport: "bluetooth", agentName: "Servidor" }]),
        listPagePrinters: vi.fn().mockResolvedValue([pageRow()]),
        listPrinterProfiles: vi.fn().mockResolvedValue([
          {
            ...printerProfiles[0],
            profileName: "Main delicatessen checkout and outside takeaway collection counter",
          },
          { ...printerProfiles[1], printerId: null, pagePrinterId: "pp1", roles: ["invoice"] },
          {
            ...printerProfiles[2],
            printerId: "p3",
            profileName: "Terrace handheld",
            roles: ["receipt", "payment_slip"],
          },
        ]),
      });
      el.style.width = "1108px";
      el.style.setProperty("--wt-font-family", "Verdana, sans-serif");
      const root = table(el).shadowRoot!;
      const heading = root.querySelector('[part="column-heading-lastPrint"]')!;
      const agent = cellOf(el, "p3", "reachedThrough")!;
      const detail = rowOf(el, "p1").querySelector('[part~="printer-status-detail"]')!;
      const assignment = cellOf(el, "p1", "prints")!.firstElementChild!;
      const divider = rowOf(el, "p1").getBoundingClientRect().bottom;
      expect.soft(textLines(heading)).toHaveLength(1);
      const lastHeadingLine = textLines(heading)[0]!;
      const pinnedMenu = root.querySelector('[part="column-actions"]')!;
      expect.soft(lastHeadingLine.right).toBeLessThan(pinnedMenu.getBoundingClientRect().left);
      expect.soft(textLines(assignment).length).toBeGreaterThan(1);
      expect.soft(agent.textContent).toContain("Servidor (Bluetooth)");
      expect.soft(new Set(textLines(agent).map((rect) => rect.y)).size).toBe(1);
      expect.soft(detail.textContent).toContain("3\u00a0en\u00a0espera");
      const fragments = textLines(detail);
      expect.soft(new Set(fragments.map(({ top }) => top)).size).toBe(1);
      expect(divider - Math.max(...fragments.map(({ bottom }) => bottom))).toBeGreaterThanOrEqual(
        10,
      );
    } finally {
      setLocale(before);
    }
  });

  it.each([948, 1100])(
    "leaves room below every two-line status in a list %i px wide",
    async (width) => {
      const viewport = [innerWidth, innerHeight] as const;
      const locale = currentLocale();
      onTestFinished(async () => {
        setLocale(locale);
        await page.viewport(...viewport);
      });
      setLocale("es-ES");
      await page.viewport(1280, 900);
      const { el } = await mountTable({
        listAgents: vi.fn().mockResolvedValue([agents[0]!, activeBarAgent]),
        listPrinters: vi.fn().mockResolvedValue([
          {
            ...printers[0]!,
            id: "tried",
            pendingJobs: 1,
            lastDeliveryFailure: "print_job.could_not_connect",
            lastDeliveryFailureAt: "2026-12-05T18:11:00Z",
          },
          { ...printers[2]!, id: "unseen", active: true, localKey: "unseen" },
          { ...printers[0]!, id: "waiting", pendingJobs: 1, lastPrintAt: "2026-12-05T18:11:00Z" },
        ]),
        listPagePrinters: vi
          .fn()
          .mockResolvedValue([pageRow({ id: "silent", agentId: activeBarAgent.id })]),
      });
      el.style.width = `${width}px`;
      await document.fonts.ready;
      const list = el.shadowRoot!.querySelector(".printer-list")!;
      expect(list.getBoundingClientRect().width).toBe(width);
      expect(rowOf(el, "silent").textContent).toContain(t("printers.list_agent_silent"));
      expect(rowOf(el, "unseen").textContent).toContain(t("printers.list_no_agent_sees"));
      for (const id of ["tried", "unseen", "waiting", "silent"]) {
        const row = rowOf(el, id);
        const detail = row.querySelector('[part~="printer-status-detail"]')!;
        const gap = row.getBoundingClientRect().bottom - detail.getBoundingClientRect().bottom;
        expect.soft(gap, id).toBeGreaterThanOrEqual(12);
        expect.soft(gap, id).toBeLessThan(13);
        const name = textLines(row.querySelector('[part="printer-name"]')!)[0]!;
        const status = textLines(row.querySelector('[part~="printer-list-status"]')!).at(-1)!;
        expect.soft(status.top, id).toBeCloseTo(name.top, 0);
      }
    },
  );

  it("lists receipt and A4 printers together and shows their chosen optional columns", async () => {
    const { el } = await mountTable();
    const root = table(el).shadowRoot!;
    await userEvent.click(root.querySelector<HTMLElement>(".columns-trigger")!);
    for (const key of ["paper", "agent", "pending"]) {
      const box = root.querySelector<HTMLInputElement>(`input[data-column="${key}"]`)!;
      await userEvent.click(box.closest("label")!);
    }
    expect(q(el, "[data-test=page-printers-table]")).toBeNull();
    expect(table(el).closest("[slot=printers]")).not.toBeNull();
    for (const id of ["p1", "p2", "p3", "p5", "pp1", "pp2", "pp3"])
      expect(q(el, `[data-test=printer-row-${id}]`), id).not.toBeNull();
    expect(headers(el)).toContain(t("printers.invoice_printer_paper"));
    expect(textOf(el, "[data-test=printer-paper-p1]")).toBe(t("printers.paper_roll_80"));
    expect(textOf(el, "[data-test=printer-paper-p5]")).toBe(t("printers.paper_roll_58"));
    expect(textOf(el, "[data-test=page-printer-paper-pp1]")).toBe(t("printers.invoice_printer_a4"));
    expect(textOf(el, "[data-test=page-printer-paper-pp3]")).toBe(
      t("printers.invoice_printer_letter"),
    );
    const cells = table(el).shadowRoot!.textContent!;
    for (const marker of ["Invoice printer (A4)", "Impresora de facturas (A4)"])
      expect(cells).not.toContain(marker);
    expect(q(el, "[data-test^=page-printer-kind-]")).toBeNull();
    for (const title of ["A4 printers", "Impresoras A4"])
      expect(el.shadowRoot!.textContent).not.toContain(title);
    expect(textOf(el, "[data-test=printer-row-pp1]")).toBe("Office");
    expect(textOf(el, "[data-test=page-printer-agent-pp1]")).toBe("Kitchen agent");
    expect(textOf(el, "[data-test=page-printer-agent-pp3]")).toBe(
      t("printers.invoice_printer_agent_gone"),
    );
    expect(textOf(el, "[data-test=page-printer-pending-pp1]")).toBe("—");
    expect(textOf(el, "[data-test=page-printer-last-print-pp1]")).toBe("—");
  });

  it("names the Paper column and its words in English and Spanish", async () => {
    const { el } = await mountTable();
    const title = t("printers.invoice_printer_paper");
    expect([en["printers.invoice_printer_paper"], es["printers.invoice_printer_paper"]]).toContain(
      title,
    );
    expect(table(el).columns.find(({ key }) => key === "paper")?.label).toBe(title);
    const words = {
      "printers.invoice_printer_paper": ["Paper", "Papel"],
      "printers.paper_roll_58": ["58 mm roll", "Rollo de 58 mm"],
      "printers.paper_roll_80": ["80 mm roll", "Rollo de 80 mm"],
      "printers.invoice_printer_a4": ["A4", "A4"],
      "printers.invoice_printer_letter": ["Letter", "Carta"],
      "printers.discovered_all_added": [
        "Every printer found is already added.",
        "Todas las impresoras encontradas ya están añadidas.",
      ],
    } as const;
    for (const [key, [english, spanish]] of Object.entries(words)) {
      expect(en[key as StringKey], key).toBe(english);
      expect(es[key as StringKey], key).toBe(spanish);
    }
    for (const gone of [
      "printers.invoice_printers_title",
      "printers.invoice_printer_rename",
      "printers.invoice_printer_rename_heading",
      "printers.page_printer_added",
      "printers.page_printer_add",
    ])
      expect(gone in en, gone).toBe(false);
  });

  it("opens the same details window from an A4 row and a receipt row", async () => {
    const { el } = await mountTable();
    expect(printerRowLink(el, "pp2")).toHaveAttribute(
      "href",
      "/printers/view/printers/printer/pp2",
    );
    printerRowLink(el, "pp2").click();
    await flush(el);
    expect(location.pathname).toMatch(/\/printer\/pp2$/);
    expect(detailsHeading(el)).toBe("Back office");
    expect(inDetails(el, "[data-test=page-printer-detail-address]")?.textContent?.trim()).toBe(
      "10.0.0.57:631/ipp/print",
    );
    pressCloseDetails(el);
    await flush(el);
    printerRowLink(el, "p1").click();
    await flush(el);
    expect(detailsHeading(el)).toBe("Kitchen");
    expect(q(el, "[data-test=printer-details-modal]")).toBe(modal(el));
    expect(inDetails(el, "[data-test=printer-status]")).not.toBeNull();
  });

  it("opens an existing office printer from its Print Queue row", async () => {
    await showWideTables();
    const officePrinter = { ...PAGE_ROWS[1]!, id: "pp/2" };
    const officeJob = {
      ...jobs[0]!,
      id: "office-job",
      printerId: officePrinter.id,
      printerName: "Old name",
      kind: "a4" as const,
      pageDocument: "invoice" as const,
    };
    const { el } = await mountTable({
      listPagePrinters: vi.fn().mockResolvedValue([officePrinter]),
      listRecentJobs: vi
        .fn()
        .mockResolvedValue([officeJob, { ...officeJob, id: "removed-job", printerId: "removed" }]),
    });
    await selectTab(el, "queue");
    expect(textOf(el, "[data-test=job-printer-office-job]")).toBe("Back office");
    expect(textOf(el, "[data-test=job-printer-removed-job]")).toBe("Old name");
    expect(q(el, "[data-test=job-printer-removed-job]")!.localName).toBe("span");
    const link = q(el, "a[data-test=job-printer-office-job]") as HTMLAnchorElement | null;
    expect(link?.pathname).toBe("/printers/view/queue/printer/pp%2F2");
    await userEvent.click(link!);
    await vi.waitFor(() => expect(detailsHeading(el)).toBe("Back office"));
    await expect.poll(() => location.pathname).toBe(link!.pathname);
    const action = q(el, "[data-test=edit-page-printer-details]")!;
    expect(action.getAttribute("variant")).toBe("primary");
    const edit = action.shadowRoot!.querySelector("a");
    expect(edit?.pathname).toBe("/printers/view/queue/printer/pp%2F2/editor/edit");
    await checkBrowserClick(el, edit!);
    expect(detailsHeading(el)).toBe("Back office");
    await userEvent.click(edit!);
    await flush(el);
    expect(detailsHeading(el)).toBe(t("printers.edit_printer"));
    expect(location.pathname).toBe(link!.pathname);
  });

  it("refreshes the office printer totals after a job changes without re-reading its record", async () => {
    showOptionalPrinterColumns("pending");
    const liveData = new LiveData();
    vi.setSystemTime(new Date(2026, 10, 26, 12));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const lastPrintAt = new Date(2026, 10, 25, 18, 15, 24).toISOString();
    const listPagePrinterSummaries = vi.fn().mockResolvedValue([
      {
        ...PAGE_ROWS[0],
        pendingJobs: 1,
        lastPrintAt: null,
        lastDeliveryFailure: null,
        lastDeliveryFailureAt: null,
        printerHold: null,
      },
    ]);
    const { el, api } = await mountTable({ liveData, listPagePrinterSummaries });
    const pending = () => textOf(el, "[data-test=page-printer-pending-pp1]");
    const printed = () => textOf(el, "[data-test=page-printer-last-print-pp1]");
    expect(pending()).toBe("1");
    expect(printed()).toBe(t("printers.last_seen_never"));
    const reads = vi.mocked(api.listPagePrinters).mock.calls.length;
    listPagePrinterSummaries.mockResolvedValue([
      {
        ...PAGE_ROWS[0],
        pendingJobs: 0,
        lastPrintAt,
        printerHold: null,
        lastDeliveryFailure: "print_job.delivery_failed",
        lastDeliveryFailureAt: new Date(2026, 10, 25, 18, 17).toISOString(),
      },
    ]);
    liveData.invalidate([{ type: "print_jobs", id: "a4-job" }]);
    await vi.waitFor(() => expect(pending()).toBe("0"));
    await vi.waitFor(() =>
      expect(timeSentence(q(el, "[data-test=page-printer-last-print-pp1]")).at).toBe(lastPrintAt),
    );
    const status = rowOf(el, "pp1").querySelector('[part~="printer-list-status"]')!;
    expect(status.textContent).toBe(t("printers.list_failed"));
    expect(timeSentence(status.nextElementSibling)).toEqual({
      text: "La última impresión falló · {time}",
      at: new Date(2026, 10, 25, 18, 17).toISOString(),
    });
    expect(api.listPagePrinters).toHaveBeenCalledTimes(reads);
  });

  it.each([
    ["pending", "pp1", "pp2"],
    ["lastPrint", "pp2", "pp1"],
  ] as const)(
    "sorts office printers by %s when some totals are still missing",
    async (column, first, second) => {
      showOptionalPrinterColumns("pending");
      const { el } = await mountTable({
        listPagePrinters: vi
          .fn()
          .mockResolvedValue(PAGE_ROWS.map((row) => ({ ...row, agentId: "a1" }))),
        listPagePrinterSummaries: vi.fn().mockResolvedValue([
          {
            ...PAGE_ROWS[0],
            pendingJobs: 2,
            lastPrintAt: "2026-11-25T14:00:00Z",
            lastDeliveryFailure: null,
            lastDeliveryFailureAt: null,
            printerHold: null,
          },
          {
            ...PAGE_ROWS[1],
            pendingJobs: 8,
            lastPrintAt: "2026-11-24T14:00:00Z",
            lastDeliveryFailure: null,
            lastDeliveryFailureAt: null,
            printerHold: null,
          },
        ]),
      });
      const sort = table(el).shadowRoot!.querySelector<HTMLButtonElement>(
        `button[data-sort=${column}]`,
      )!;
      await userEvent.click(sort);
      const shown = () =>
        [
          ...table(el).shadowRoot!.querySelectorAll(
            '[data-test="printer-row-pp1"], [data-test="printer-row-pp2"], [data-test="printer-row-pp3"]',
          ),
        ].map((row) => row.getAttribute("data-test"));
      await vi.waitFor(() =>
        expect(shown()).toEqual([
          `printer-row-${first}`,
          `printer-row-${second}`,
          "printer-row-pp3",
        ]),
      );
      await userEvent.click(sort);
      await vi.waitFor(() =>
        expect(shown()).toEqual([
          `printer-row-${second}`,
          `printer-row-${first}`,
          "printer-row-pp3",
        ]),
      );
      expect(textOf(el, "[data-test=page-printer-pending-pp3]")).toBe("—");
    },
  );

  it("keeps the row menu in a pinned actions column for both kinds", async () => {
    const { el } = await mountTable();
    expect(table(el).columns.at(-1)).toMatchObject({ key: "actions", pinned: "end" });
    expect(menuIn(el, "p1")).not.toBeNull();
    expect(menuIn(el, "pp1")).not.toBeNull();
  });

  it("draws a saved column view that holds the old column keys", async () => {
    showOptionalPrinterColumns("paper", "agent");
    localStorage.setItem(
      "waitron.printers.table:column-order",
      JSON.stringify(["lastPrint", "status", "pending", "agent"]),
    );
    const { el } = await mountTable();
    expect(headers(el)).toEqual([
      t("printers.name"),
      t("printers.status"),
      t("printers.list_prints"),
      t("printers.list_reached_through"),
      t("printers.invoice_printer_paper"),
      t("printers.list_last_printed"),
      t("printers.last_seen_by"),
      t("printers.actions"),
    ]);
    for (const id of ["p1", "pp1"])
      expect(q(el, `[data-test=printer-row-${id}]`), id).not.toBeNull();
  });

  it.each([true, false])(
    "shows the watched office printers in the table, with A4 actions only when allowed (%s)",
    async (canManage) => {
      const { el } = await mountTable({}, canManage);
      expect(q(el, "[data-test=printer-row-pp1]")).not.toBeNull();
      expect(table(el).closest("[slot=printers]")).not.toBeNull();
      expect(menuIn(el, "pp1") !== null).toBe(canManage);
      expect(menuIn(el, "p1")).not.toBeNull();
      expect(
        table(el).shadowRoot!.querySelector('thead [data-actions] wt-icon[name="kebab"]'),
      ).not.toBeNull();
    },
  );

  it.each([
    ["en-GB", "View"],
    ["es-ES", "Ver"],
  ] as const)("names the office-only desktop column in %s", async (locale, label) => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1440, 900);
    setLocale(locale);
    const { el } = await mountTable({ listPrinters: vi.fn().mockResolvedValue([]) }, false);
    const subject = table(el);
    await vi.waitFor(() => expect(subject.hasAttribute("phone-rows")).toBe(false));
    const heading = subject.shadowRoot!.querySelector('thead [data-pinned="end"]')!;
    expect(heading.querySelector('[part="column-heading-view"]')?.textContent).toBe(label);
    const cell = printerRowLink(el, "pp1").closest("tr")!.querySelector("td:last-child")!;
    expect(cell.querySelector('[part="row-link-chevron"]')).not.toBeNull();
    expect(cell.hasAttribute("data-actions")).toBe(false);
    expect(getComputedStyle(cell).paddingInlineEnd).toBe("12px");
  });

  it("lets a view-only role open an office printer from a 44 px target on the phone list", async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 844);
    const { el } = await mountTable({ listPrinters: vi.fn().mockResolvedValue([]) }, false);
    const subject = table(el);
    await vi.waitFor(() => expect(subject.hasAttribute("phone-rows")).toBe(true));
    for (const id of ["pp1", "pp2", "pp3"]) expect(menuIn(el, id), id).toBeNull();
    expect(
      subject.shadowRoot!.querySelector('thead [data-actions] wt-icon[name="kebab"]'),
    ).toBeNull();
    const cell = printerRowLink(el, "pp1").closest("tr")!.querySelector("td:last-child")!;
    expect(cell.querySelector('wt-icon[name="chevron-right"]')).not.toBeNull();
    const endLink = cell.querySelector("a.pinned-row-link")!;
    expect(endLink.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(endLink.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(endLink);
    await flush(el);
    expect(inDetails(el, "[data-test=edit-page-printer-details]")).toBeNull();
  });

  it("offers a manager no choice of a printer for A4 invoices, and marks no row as it", async () => {
    const { el } = await mountTable();
    expect(
      [...table(el).shadowRoot!.querySelectorAll("wt-combobox")].map((box) =>
        box.getAttribute("name"),
      ),
    ).toEqual(["printerStatus-filter", "paper-filter", "agent-filter"]);
    expect(q(el, "[data-test=save-invoice-printer]")).toBeNull();
    expect(q(el, "[data-test^=page-printer-chosen-]")).toBeNull();
    expect(table(el).shadowRoot!.textContent).not.toContain("Printer for A4 invoices");
    expect(table(el).shadowRoot!.textContent).not.toContain("Prints the A4 invoices");
  });

  it("shows the empty message only when there are neither receipt nor A4 printers", async () => {
    const onlyA4 = await mountTable({ listPrinters: vi.fn().mockResolvedValue([]) });
    expect(table(onlyA4.el).rows).toHaveLength(3);
    expect(q(onlyA4.el, "[data-test=printer-row-pp1]")).not.toBeNull();
    expect(q(onlyA4.el, "[slot=empty-action]")).toBeNull();
    cleanupWidgets();
    const none = await mountTable(
      {
        listPrinters: vi.fn().mockResolvedValue([]),
        listPagePrinters: vi.fn().mockResolvedValue([]),
      },
      true,
    );
    expect(table(none.el).rows).toHaveLength(0);
    expect(table(none.el).emptyMessage).toBe(t("printers.no_printers"));
    expect(q(none.el, "[slot=empty-action]")).toBeNull();
  });

  it("puts an A4 printer name holding a replacement pattern into its menu as written, with Edit, Print test page and Delete", async () => {
    const name = "Office $& 2";
    const { el } = await mountTable({
      listPagePrinters: vi.fn().mockResolvedValue([pageRow({ name })]),
    });
    expect(menuIn(el, "pp1")!.label).toBe(t("printers.row_actions").split("{name}").join(name));
    expect(menuLabels(el, "pp1")).toEqual([
      t("action.edit_dialog"),
      t("printers.print_test_page"),
      t("action.delete_dialog"),
    ]);
  });

  it("opens an A4 printer's details in edit mode from the row menu's Edit", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1440, 1000);
    const { el } = await mountTable({
      listPagePrinters: vi.fn().mockResolvedValue([pageRow({ id: "pp/2", name: "Back office" })]),
    });
    const edit = q(el, 'a[data-test="edit-page-printer-pp/2"]')!;
    const href = "/printers/view/printers/printer/pp%2F2/editor/edit";
    expect(edit?.getAttribute("href")).toBe(href);
    edit.click();
    await flush(el);
    expect(location.pathname).toBe(href);
    expect(detailsHeading(el)).toBe(t("printers.edit_printer"));
    const field = inDetails(
      el,
      "wt-input[name=printer-detail-name]",
    ) as unknown as HTMLElementTagNameMap["wt-input"];
    expect(field.value).toBe("Back office");
    const form = inDetails(el, "[data-test=printer-details-form]")!;
    expect(field.getBoundingClientRect().right).toBeCloseTo(form.getBoundingClientRect().right);
  });

  it("deletes an A4 printer through the impact dialog and keeps a refused Delete retryable", async () => {
    const impact: DeleteImpact = {
      target: { id: "pp2", name: "Back office" },
      refusals: [],
      ends: [{ key: "invoice_a4", count: 2, targets: [] }],
      removes: [
        { key: "profile_invoice_default", count: 1, targets: [{ id: "dp1", name: "Waitstaff" }] },
      ],
    };
    const listPagePrinters = vi.fn().mockResolvedValue(PAGE_ROWS);
    const deletePagePrinter = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(impact);
    const { el, api } = await mountTable({
      listPagePrinters,
      deletePagePrinter,
      getPagePrinterDeleteImpact: vi.fn().mockResolvedValue(impact),
    } as Partial<DashboardApi>);
    expect(q(el, "[data-test=disable-page-printer-pp2]")).toBeNull();
    q(el, "[data-test=delete-page-printer-pp2]")!.click();
    await flush(el);
    const dialog = q(
      el,
      "[data-test=delete-printer-dialog]",
    ) as HTMLElementTagNameMap["wt-delete-dialog"];
    expect(api.getPagePrinterDeleteImpact).toHaveBeenCalledWith("pp2");
    expect(dialog.impact).toEqual(impact);
    expect(dialog.shadowRoot!.textContent).toContain(
      t("printers.delete_invoice_a4").replace("{count}", "2"),
    );
    expect(dialog.shadowRoot!.querySelector("wt-modal")!.heading).toBe("¿Eliminar Back office?");
    expect(dialog.shadowRoot!.textContent).toContain("Se quitará del perfil Waitstaff.");
    expect(dialog.shadowRoot!.querySelector("[data-irreversible]")).toBeNull();
    const confirm = () =>
      dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!;
    confirm().click();
    await flush(el);
    expect(dialog.open).toBe(true);
    expect(dialog.actionError).toBe(codeMessage("connection.failed"));
    listPagePrinters.mockResolvedValue(PAGE_ROWS.filter((row) => row.id !== "pp2"));
    confirm().click();
    await flush(el);
    expect(deletePagePrinter).toHaveBeenCalledTimes(2);
    expect(dialog.open).toBe(false);
    expect(q(el, "[data-test=printer-row-pp2]")).toBeNull();
  });

  it("does not re-read A4 printer impact while Delete is answering", async () => {
    const liveData = new LiveData();
    let finish!: (impact: DeleteImpact) => void;
    const sent = new Promise<DeleteImpact>((resolve) => {
      finish = resolve;
    });
    const { el, api } = await mountTable({ liveData, deletePagePrinter: vi.fn(() => sent) });
    q(el, "[data-test=delete-page-printer-pp2]")!.click();
    await flush(el);
    const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    q(el, "[data-test=delete-confirm]")!.click();
    await flush(el);
    const listReads = vi.mocked(api.listPagePrinters).mock.calls.length;
    vi.mocked(api.getPagePrinterDeleteImpact).mockRejectedValue({ code: "page_printer.not_found" });
    liveData.invalidate([{ type: "printers", id: "pp2" }]);
    await vi.waitFor(() => expect(api.listPagePrinters).toHaveBeenCalledTimes(listReads + 1));
    await flush(el);
    expect(api.getPagePrinterDeleteImpact).toHaveBeenCalledExactlyOnceWith("pp2");

    vi.mocked(api.listPagePrinters).mockResolvedValue(PAGE_ROWS.filter((row) => row.id !== "pp2"));
    finish(dialog.impact!);
    await vi.waitFor(() => expect(api.listPagePrinters).toHaveBeenCalledTimes(listReads + 2));
    await flush(el);
    expect(dialog.open).toBe(false);
    expect(q(el, "[data-test=printer-row-pp2]")).toBeNull();
  });

  it("A576 saved queues on one host display their own paths and retain independent ids", async () => {
    const { el, api } = await mountTable({
      listPagePrinters: vi
        .fn()
        .mockResolvedValue([
          pageRow({ resourcePath: "/printers/kitchen" }),
          pageRow({ id: "pp2", resourcePath: "/printers/reception" }),
        ]),
    });
    printerRowLink(el, "pp1").click();
    await flush(el);
    expect(inDetails(el, "[data-test=page-printer-detail-address]")?.textContent?.trim()).toBe(
      "10.0.0.56:631/printers/kitchen",
    );
    pressCloseDetails(el);
    await flush(el);
    printerRowLink(el, "pp2").click();
    await flush(el);
    expect(inDetails(el, "[data-test=page-printer-detail-address]")?.textContent?.trim()).toBe(
      "10.0.0.56:631/printers/reception",
    );
    pressCloseDetails(el);
    await flush(el);
    q(el, "[data-test=print-test-page-pp2]")!.click();
    await flush(el);
    expect(api.printPagePrinterTestPage).toHaveBeenCalledWith("pp2");
  });

  it.each([390, 1280])(
    "shows a test page printed from an A4 printer's menu at %i px",
    async (width) => {
      const viewport = [innerWidth, innerHeight] as const;
      onTestFinished(() => page.viewport(...viewport));
      await page.viewport(width, 844);
      const { el, api } = await mountTable();
      q(el, "[data-test=print-test-page-pp2]")!.click();
      await flush(el);
      expect(api.printPagePrinterTestPage).toHaveBeenCalledWith("pp2");
      await vi.waitFor(() =>
        expect(textOf(el, "[data-test=page-printer-test-page-pp2]")).toBe(
          t("printers.test_page_printed"),
        ),
      );
      const row = rowOf(el, "pp2");
      const note = q(el, "[data-test=page-printer-test-page-pp2]")!;
      expect(row.contains(note)).toBe(true);
      if (width === 390) expect(note.closest('[part="phone-row-detail"]')).not.toBeNull();
    },
  );

  it("shows a refused A4 test page in the list panel when sent from its row", async () => {
    const { el } = await mountTable({
      printPagePrinterTestPage: vi.fn().mockRejectedValue({ code: "page_printer.not_found" }),
    });
    q(el, "[data-test=print-test-page-pp2]")!.click();
    await flush(el);
    expect(listRefusal(el)?.message).toBe(codeMessage("page_printer.not_found"));
  });

  it("shows a pending A4 row refusal in its open details without showing it again on Close", async () => {
    let reject!: (error: unknown) => void;
    const { el } = await mountTable({
      printPagePrinterTestPage: vi.fn().mockReturnValue(new Promise((_, fail) => (reject = fail))),
    });
    q(el, "[data-test=print-test-page-pp2]")!.click();
    printerRowLink(el, "pp2").click();
    await flush(el);
    reject({ code: "page_printer.not_found" });
    await flush(el);
    const footer = inDetails(el, "wt-form-actions") as HTMLElementTagNameMap["wt-form-actions"];
    expect((await formMessageOf(footer))?.textContent?.trim()).toBe(
      codeMessage("page_printer.not_found"),
    );

    await closeDetails(el);
    expect(listRefusal(el)).toBeNull();
  });

  const refreshError = (el: PrintersScreen) => {
    const panels = readPanels(el.shadowRoot!);
    expect(panels.length).toBeLessThanOrEqual(1);
    expect(panels[0] ?? null).toBe(tabPanel(el));
    return panelWords(panels[0]);
  };
  const listFailed = unreachable("es-ES");

  it("leaves a failed list refresh's message in place when a test page's read succeeds", async () => {
    const listPagePrinters = vi.fn().mockResolvedValue(PAGE_ROWS);
    const { el, background } = await mountTable({ listPagePrinters });
    listPagePrinters.mockRejectedValueOnce({ code: "connection.failed" });
    let answer!: (page: PageTestPage) => void;
    background.readPagePrinterTestPage.mockReturnValueOnce(
      new Promise<PageTestPage>((resolve) => {
        answer = resolve;
      }),
    );
    q(el, "[data-test=print-test-page-pp1]")!.click();
    await vi.waitFor(() => expect(background.readPagePrinterTestPage).toHaveBeenCalled());
    q(el, "[data-test=delete-page-printer-pp2]")!.click();
    await flush(el);
    q(el, "[data-test=delete-confirm]")!.click();
    await vi.waitFor(() => expect(refreshError(el)).toBe(listFailed));

    answer({ id: "tp1", status: "sent" });
    await vi.waitFor(() =>
      expect(textOf(el, "[data-test=page-printer-test-page-pp1]")).toBe(
        t("printers.test_page_printed"),
      ),
    );
    await flush(el);
    expect(refreshError(el)).toBe(listFailed);
  });

  it("keeps a list refresh's failure that lands after a test page's failed read, when that page's next read succeeds", async () => {
    const listPagePrinters = vi.fn().mockResolvedValue(PAGE_ROWS);
    const { el, background } = await mountTable({ listPagePrinters });
    let failRead!: (error: unknown) => void;
    let answerRead!: (page: PageTestPage) => void;
    background.readPagePrinterTestPage
      .mockReturnValueOnce(
        new Promise<PageTestPage>((_, reject) => {
          failRead = reject;
        }),
      )
      .mockReturnValueOnce(
        new Promise<PageTestPage>((resolve) => {
          answerRead = resolve;
        }),
      );
    let failList!: (error: unknown) => void;
    listPagePrinters.mockReturnValueOnce(
      new Promise<PagePrinterRow[]>((_, reject) => {
        failList = reject;
      }),
    );
    const reads = listPagePrinters.mock.calls.length;

    q(el, "[data-test=print-test-page-pp1]")!.click();
    await vi.waitFor(() => expect(background.readPagePrinterTestPage).toHaveBeenCalledTimes(1));
    q(el, "[data-test=delete-page-printer-pp2]")!.click();
    await flush(el);
    q(el, "[data-test=delete-confirm]")!.click();
    await vi.waitFor(() => expect(listPagePrinters.mock.calls.length).toBeGreaterThan(reads));
    failRead({ code: "page_printer.not_found" });
    await vi.waitFor(() =>
      expect(refreshError(el)).toBe(
        `${t("printers.refresh_failed")} ${codeMessage("page_printer.not_found")}`,
      ),
    );
    expect(tabPanel(el)!.dataset.stage).toBe("failed");
    failList({ code: "connection.failed" });
    await vi.waitFor(() => expect(refreshError(el)).toBe(listFailed));
    await vi.waitFor(() => expect(background.readPagePrinterTestPage).toHaveBeenCalledTimes(2));

    answerRead({ id: "tp1", status: "sent" });
    await vi.waitFor(() =>
      expect(textOf(el, "[data-test=page-printer-test-page-pp1]")).toBe(
        t("printers.test_page_printed"),
      ),
    );
    await flush(el);
    expect(refreshError(el)).toBe(listFailed);
  });

  it("draws one panel, in the table, when an A4 test page's read fails and then the lists with no rows do", async () => {
    const listPagePrinters = vi.fn().mockResolvedValue(PAGE_ROWS);
    const { el, background, api } = await mountTable({
      listPagePrinters,
      listPrinters: vi.fn().mockResolvedValue([]),
      liveData: new LiveData(),
    } as Partial<DashboardApi>);
    background.readPagePrinterTestPage.mockRejectedValue({ code: "page_printer.not_found" });
    q(el, "[data-test=print-test-page-pp1]")!.click();
    await vi.waitFor(() =>
      expect(refreshError(el)).toContain(codeMessage("page_printer.not_found")),
    );

    listPagePrinters.mockResolvedValue([]);
    api.liveData!.refresh();
    await vi.waitFor(() => expect(q(el, "[data-test=printer-row-pp1]")).toBeNull());
    listPagePrinters.mockRejectedValue({ code: "connection.failed" });
    api.liveData!.refresh();
    await vi.waitFor(() => expect(tablePanel(el, "printers-table")).toBeTruthy());
    const reads = background.readPagePrinterTestPage.mock.calls.length;
    await vi.waitFor(() =>
      expect(background.readPagePrinterTestPage.mock.calls.length).toBeGreaterThan(reads),
    );
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toEqual([tablePanel(el, "printers-table")]);
  });
});

describe("an A4 printer's details", () => {
  const pagePrinter: PagePrinterRow = {
    id: "pp1",
    name: "Back office",
    host: "10.0.0.56",
    port: 631,
    resourcePath: "/ipp/print",
    documentFormat: "application/pdf",
    supportedFormats: ["application/pdf"],
    media: "iso_a4_210x297mm",
    resolutionDpi: 600,
    active: true,
    agentId: "a1",
    agentName: "Kitchen agent",
  };
  it("opens the A4 invoice reprint picker and sends to the selected receipt printer", async () => {
    const row: PrintJobRow = {
      ...jobs[1]!,
      id: "printed-invoice",
      kind: "a4",
      pageDocument: "invoice",
      printerId: pagePrinter.id,
      printerName: pagePrinter.name,
      reprintRule: "any",
      reprintPrinterIds: ["p1"],
    };
    const api = stubApi({
      listPagePrinters: vi.fn().mockResolvedValue([pagePrinter]),
      listRecentJobs: vi
        .fn()
        .mockResolvedValue([
          row,
          { ...row, id: "receipt-page", pageDocument: "receipt", canResend: false },
        ]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "queue");
    expect(q(el, "[data-test=view-job-receipt-page]")).toBeNull();
    const open = q(el, "[data-test=resend-job-printed-invoice]");
    expect(open).not.toBeNull();
    open!.click();
    await flush(el);
    const picker = q(el, "wt-combobox[name=printerId]") as import("@waitron/ui").WtCombobox;
    expect(picker.options).toEqual([
      { label: "Back office", trailing: "A4", value: pagePrinter.id },
      { label: "Kitchen", trailing: "80 mm", value: "p1" },
    ]);
    expect(picker.value).toBe(pagePrinter.id);
    await pickOption(picker, "p1");
    q(el, "[data-test=reprint-send]")!.click();
    await vi.waitFor(() =>
      expect(api.resendPrintJob).toHaveBeenCalledExactlyOnceWith(row.id, "p1"),
    );
  });

  const invoiceProfiles: PrinterProfileOffer[] = [
    ...printerProfiles,
    {
      printerId: null,
      pagePrinterId: "pp1",
      profileId: "dp3",
      profileName: "Office",
      roles: ["invoice"],
      departmentId: null,
      departmentName: null,
    },
    {
      printerId: null,
      pagePrinterId: "pp2",
      profileId: "dp4",
      profileName: "Terrace",
      roles: ["invoice"],
      departmentId: null,
      departmentName: null,
    },
  ];

  async function openA4(overrides: Partial<DashboardApi> = {}, canManage = true, id = "pp1") {
    history.replaceState(null, "", `/printers/view/printers/printer/${id}`);
    const api = stubApi({
      listPagePrinters: vi.fn().mockResolvedValue([pagePrinter]),
      listPrinterProfiles: vi.fn().mockResolvedValue(invoiceProfiles),
      updatePagePrinter: vi.fn().mockResolvedValue(undefined),
      printPagePrinterTestPage: vi
        .fn<(id: string) => Promise<PageTestPage>>()
        .mockResolvedValue({ id: "tp1", status: "waiting" }),
      ...overrides,
    } as Partial<DashboardApi>);
    // Live re-reads go through the passive client, so it answers with the same stubs.
    const background = {
      ...api,
      readPagePrinterTestPage: vi.fn<(id: string) => Promise<PageTestPage | null>>(),
    };
    Object.assign(api, { background });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api,
      canManage,
      testPagePollMs: 1,
    } as Partial<PrintersScreen>);
    await flush(el);
    return { el, api, background };
  }
  const modal = (el: PrintersScreen) => q(el, "[data-test=printer-details-modal]")!;
  const inDetails = (el: PrintersScreen, sel: string) => deepQuery(modal(el), sel);
  const detailText = (el: PrintersScreen, sel: string) =>
    inDetails(el, sel)?.textContent?.replace(/\s+/g, " ").trim();
  it("opens an A4 printer's details with its agent, address, paper and full-invoice profiles, and no calibration", async () => {
    const { el } = await openA4();
    expect(detailsHeading(el)).toBe("Back office");
    expect((modal(el) as unknown as { open: boolean }).open).toBe(true);
    expect(detailText(el, "[data-test=page-printer-detail-agent]")).toBe("Kitchen agent");
    expect(detailText(el, "[data-test=page-printer-detail-address]")).toBe(
      "10.0.0.56:631/ipp/print",
    );
    expect(detailText(el, "[data-test=page-printer-detail-paper]")).toBe(
      t("printers.invoice_printer_a4"),
    );
    expect(inDetails(el, '[name="page-printer-detail-active"]')).toBeNull();
    expect(detailText(el, "[data-test=printer-prints-invoice]")).toBe("Office");
    for (const absent of [
      "calibrate-printer-details",
      "delete-printer-detail",
      "edit-printer-details",
      "printer-detail-paper-width",
      "printer-detail-pending",
    ])
      expect(inDetails(el, `[data-test=${absent}]`), absent).toBeNull();
    expect(inDetails(el, "[data-test=print-page-test-pp1]")).not.toBeNull();
    expect(inDetails(el, "[data-test=edit-page-printer-details]")).not.toBeNull();
  });

  it("names a Letter printer's paper, and an agent that has gone", async () => {
    const { el } = await openA4({
      listPagePrinters: vi
        .fn()
        .mockResolvedValue([
          { ...pagePrinter, media: "na_letter_8.5x11in", agentId: null, agentName: null },
        ]),
    });
    expect(detailText(el, "[data-test=page-printer-detail-paper]")).toBe(
      t("printers.invoice_printer_letter"),
    );
    expect(detailText(el, "[data-test=page-printer-detail-agent]")).toBe(
      t("printers.invoice_printer_agent_gone"),
    );
  });

  it("prints an A4 test page from its details and follows it", async () => {
    const { el, api, background } = await openA4();
    background.readPagePrinterTestPage
      .mockResolvedValueOnce({ id: "tp1", status: "printing" })
      .mockResolvedValue({ id: "tp1", status: "sent" });
    const print = inDetails(
      el,
      "[data-test=print-page-test-pp1]",
    ) as HTMLElementTagNameMap["wt-button"];
    expect(print.textContent?.trim()).toBe(t("printers.print_test_page"));
    expect(print.getAttribute("slot")).toBe("secondary");
    print.click();
    await flush(el);
    expect(api.printPagePrinterTestPage).toHaveBeenCalledWith("pp1");
    await vi.waitFor(() =>
      expect(detailText(el, "[data-test=page-printer-test-page-pp1]")).toBe(
        t("printers.test_page_printed"),
      ),
    );
    const note = inDetails(el, "[data-test=page-printer-test-page-pp1]")!;
    expect(note.getAttribute("role")).toBe("status");
    expect(note.closest("[slot=footer]")).not.toBeNull();
    expect(note.closest("wt-form-actions")).toBeNull();
    expect(background.readPagePrinterTestPage).toHaveBeenCalledWith("pp1");
    // The table's row follows the same page rather than reading it again.
    const table = q(el, "[data-test=printers-table]")!;
    expect(
      deepQuery(table.shadowRoot!, "[data-test=page-printer-test-page-pp1]")?.textContent?.trim(),
    ).toBe(t("printers.test_page_printed"));
    const reads = background.readPagePrinterTestPage.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(background.readPagePrinterTestPage).toHaveBeenCalledTimes(reads);
    expect(reads).toBe(2);
  });

  it("shows a refused A4 test page in its details and leaves the button usable", async () => {
    const { el } = await openA4({
      printPagePrinterTestPage: vi.fn().mockRejectedValueOnce({ code: "page_printer.not_found" }),
    });
    const actions = inDetails(el, "wt-form-actions") as HTMLElementTagNameMap["wt-form-actions"];
    expect(await formMessageOf(actions)).toBeNull();
    inDetails(el, "[data-test=print-page-test-pp1]")!.click();
    await flush(el);
    expect((await formMessageOf(actions))?.textContent?.trim()).toBe(
      codeMessage("page_printer.not_found"),
    );
    expect(timesShown(el, codeMessage("page_printer.not_found"))).toBe(1);
    expect(
      (inDetails(el, "[data-test=print-page-test-pp1]") as HTMLElementTagNameMap["wt-button"])
        .disabled,
    ).toBe(false);
    inDetails(el, "[data-test=print-page-test-pp1]")!.click();
    await flush(el);
    expect(await formMessageOf(actions)).toBeNull();
  });

  const windowPanel = (el: PrintersScreen) =>
    inDetails(el, "[data-test=printer-refresh-error] [data-first-read-failed]");

  it("shows a failed test-page read as the window's one panel, and Try again reads it at once", async () => {
    const { el, api, background } = await openA4();
    let answer!: (page: PageTestPage) => void;
    background.readPagePrinterTestPage
      .mockImplementationOnce(() => {
        el.testPagePollMs = 60_000;
        return Promise.reject({ code: "connection.failed" });
      })
      .mockReturnValueOnce(
        new Promise<PageTestPage>((resolve) => {
          answer = resolve;
        }),
      );
    inDetails(el, "[data-test=print-page-test-pp1]")!.click();
    await vi.waitFor(() => expect(windowPanel(el)).not.toBeNull());
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toEqual([windowPanel(el)]);
    expect(panelWords(windowPanel(el))).toBe(unreachable());
    expect(windowPanel(el)!.closest("[slot=footer]")).toBeNull();
    const note = inDetails(el, "[data-test=page-printer-test-page-pp1]")!;
    expect(note.textContent!.trim()).toBe(t("printers.test_page_waiting"));
    expect(note.closest(".test-page-note")!.querySelector("[role=alert]")).toBeNull();
    const rows = inDetails(el, "[data-test=printer-details-body]")!;
    expect(rows.firstElementChild).toBe(windowPanel(el)!.parentElement);

    const lists = vi.mocked(api.listPagePrinters).mock.calls.length;
    const retry = () =>
      windowPanel(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]");
    retry()!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(background.readPagePrinterTestPage).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(vi.mocked(api.listPagePrinters).mock.calls.length).toBe(lists + 1),
    );
    await flush(el);
    expect(retry()!.loading).toBe(true);

    answer({ id: "tp1", status: "sent" });
    await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
    expect(detailText(el, "[data-test=page-printer-test-page-pp1]")).toBe(
      t("printers.test_page_printed"),
    );
  });

  it("says why a test page's read was refused, in the window's one panel", async () => {
    const { el, background } = await openA4();
    background.readPagePrinterTestPage.mockRejectedValue({ code: "page_printer.not_found" });
    inDetails(el, "[data-test=print-page-test-pp1]")!.click();
    await vi.waitFor(() =>
      expect(panelWords(windowPanel(el))).toBe(
        `${t("printers.refresh_failed")} ${codeMessage("page_printer.not_found")}`,
      ),
    );
    expect(windowPanel(el)!.dataset.stage).toBe("failed");
    expect(readPanels(el.shadowRoot!)).toEqual([windowPanel(el)]);
  });

  it("keeps the panel, and the keyboard on its Try again, when the test page's read fails again before the lists answer", async () => {
    const { el, api, background } = await openA4();
    background.readPagePrinterTestPage.mockImplementation(() => {
      el.testPagePollMs = 60_000;
      return Promise.reject({ code: "connection.failed" });
    });
    inDetails(el, "[data-test=print-page-test-pp1]")!.click();
    await vi.waitFor(() => expect(windowPanel(el)).not.toBeNull());
    await flush(el);
    let answer!: (rows: PagePrinterRow[]) => void;
    vi.mocked(api.listPagePrinters).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    windowPanel(el)!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(background.readPagePrinterTestPage).toHaveBeenCalledTimes(2));
    await flush(el);
    answer([{ ...pagePrinter }]);
    await flush(el);
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toEqual([windowPanel(el)]);
    const retry =
      windowPanel(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-first-read-retry]",
      )!;
    expect(retry.loading).toBe(false);
    expect(retry.matches(":focus-within")).toBe(true);
  });

  it("repeats a test page's read once when Try again is pressed in the window and then on the tab, and keeps its second failure", async () => {
    const { el, api, background } = await openA4();
    let fail!: (error: unknown) => void;
    background.readPagePrinterTestPage
      .mockImplementationOnce(() => {
        el.testPagePollMs = 60_000;
        return Promise.reject({ code: "connection.failed" });
      })
      .mockReturnValueOnce(
        new Promise((_, reject) => {
          fail = reject;
        }),
      );
    inDetails(el, "[data-test=print-page-test-pp1]")!.click();
    await vi.waitFor(() => expect(windowPanel(el)).not.toBeNull());
    await flush(el);
    const lists = vi.mocked(api.listPagePrinters).mock.calls.length;
    retryIn(windowPanel(el))!.click();
    await vi.waitFor(() => expect(background.readPagePrinterTestPage).toHaveBeenCalledTimes(2));
    pressCloseDetails(el);
    await vi.waitFor(() => expect(tabPanel(el)).not.toBeNull());
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);
    expect(retryIn(tabPanel(el))!.loading).toBe(true);

    retryIn(tabPanel(el))!.click();
    await flush(el);
    expect(background.readPagePrinterTestPage).toHaveBeenCalledTimes(2);
    expect(api.listPagePrinters).toHaveBeenCalledTimes(lists + 1);
    fail({ code: "connection.failed" });
    await flush(el);
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toEqual([tabPanel(el)]);
    expect(retryIn(tabPanel(el))!.loading).toBe(false);
  });

  it("takes the panel back when a new read answers after the page was left while its retry was out", async () => {
    const { el, background } = await openA4();
    let answer!: (page: PageTestPage) => void;
    background.readPagePrinterTestPage
      .mockImplementationOnce(() => {
        el.testPagePollMs = 60_000;
        return Promise.reject({ code: "connection.failed" });
      })
      .mockReturnValueOnce(new Promise(() => {}))
      .mockReturnValueOnce(
        new Promise<PageTestPage>((resolve) => {
          answer = resolve;
        }),
      );
    inDetails(el, "[data-test=print-page-test-pp1]")!.click();
    await vi.waitFor(() => expect(windowPanel(el)).not.toBeNull());
    await flush(el);
    retryIn(windowPanel(el))!.click();
    await vi.waitFor(() => expect(background.readPagePrinterTestPage).toHaveBeenCalledTimes(2));
    await flush(el);
    const parent = el.parentElement!;
    el.remove();
    el.testPagePollMs = 1;
    parent.append(el);
    await vi.waitFor(() => expect(background.readPagePrinterTestPage).toHaveBeenCalledTimes(3));
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    answer({ id: "tp1", status: "sent" });
    await flush(el);
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toEqual([]);
  });

  it("a later list clears the load failure", async () => {
    const listPagePrinters = vi.fn().mockImplementation(async () => [pagePrinter]);
    const liveData = new LiveData();
    const { el, background } = await openA4({
      listPagePrinters,
      liveData,
    } as Partial<DashboardApi>);
    // The read after the failed one stays out, so only the new list can clear the message.
    background.readPagePrinterTestPage
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockReturnValue(new Promise(() => {}));
    inDetails(el, "[data-test=print-page-test-pp1]")!.click();
    await vi.waitFor(() => expect(windowPanel(el)).not.toBeNull());
    const reads = listPagePrinters.mock.calls.length;
    liveData.invalidate([{ type: "printers", id: "pp1" }]);
    await vi.waitFor(() => expect(listPagePrinters.mock.calls.length).toBeGreaterThan(reads));
    await flush(el);
    expect(readPanels(el.shadowRoot!)).toEqual([]);
  });

  it("offers no A4 actions without printer.manage", async () => {
    const { el } = await openA4({}, false);
    expect(detailsHeading(el)).toBe("Back office");
    expect(inDetails(el, "[data-test=print-page-test-pp1]")).toBeNull();
    expect(inDetails(el, "[data-test=edit-page-printer-details]")).toBeNull();
    expect(inDetails(el, '[name="page-printer-detail-active"]')).toBeNull();
    expect(inDetails(el, "[data-test=printer-details-close]")).not.toBeNull();
  });

  const nameField = (el: PrintersScreen) =>
    inDetails(el, "wt-input[name=printer-detail-name]") as unknown as
      HTMLElementTagNameMap["wt-input"] | null;
  const saveButton = (el: PrintersScreen) =>
    inDetails(
      el,
      "[data-test=save-printer-details]",
    ) as unknown as HTMLElementTagNameMap["wt-button"];
  const editActions = (el: PrintersScreen) =>
    saveButton(el).closest("wt-form-actions") as unknown as WtFormActions;
  async function clickIn(el: PrintersScreen, sel: string) {
    inDetails(el, sel)!.click();
    await flush(el);
  }
  async function openEdit(el: PrintersScreen) {
    await clickIn(el, "[data-test=edit-page-printer-details]");
  }
  async function typeName(el: PrintersScreen, value: string) {
    const field = nameField(el)!;
    await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
    await flush(el);
  }

  it("renames a printer in a dialog whose Save waits for a change, then reads the list again", async () => {
    const listPagePrinters = vi.fn().mockResolvedValue([pagePrinter]);
    const { el, api } = await openA4({ listPagePrinters });
    await openEdit(el);
    const field = nameField(el)!;
    expect(field.required).toBe(true);
    expect(field.value).toBe("Back office");
    const save = saveButton(el);
    expect(save.disabled).toBe(true);
    expect(save.variant).toBe("secondary");
    await typeName(el, "  Upstairs ");
    expect(save.disabled).toBe(false);
    expect(save.variant).toBe("primary");
    const reads = listPagePrinters.mock.calls.length;
    await clickIn(el, "[data-test=save-printer-details]");
    expect(api.updatePagePrinter).toHaveBeenCalledWith("pp1", { name: "Upstairs" });
    await vi.waitFor(() => expect(listPagePrinters).toHaveBeenCalledTimes(reads + 1));
    await vi.waitFor(() => expect(nameField(el)).toBeNull());
  });

  it("shows the rename's Save as sending, with Cancel held, until the save answers", async () => {
    let answer!: () => void;
    const { el } = await openA4({
      updatePagePrinter: vi.fn().mockReturnValue(
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
      ),
    });
    await openEdit(el);
    await typeName(el, "Upstairs");
    await clickIn(el, "[data-test=save-printer-details]");
    const cancel = inDetails(
      el,
      "[data-test=cancel-printer-details]",
    ) as unknown as HTMLElementTagNameMap["wt-button"];
    expect(saveButton(el).loading).toBe(true);
    expect(cancel.loading).toBe(false);
    expect(cancel.disabled).toBe(true);
    answer();
    await vi.waitFor(() => expect(nameField(el)).toBeNull());
  });

  it("a press that reaches an untouched rename Save's handler sends nothing and marks nothing", async () => {
    const { el, api } = await openA4();
    await openEdit(el);
    await clickIn(el, "[data-test=save-printer-details]");
    expect(api.updatePagePrinter).not.toHaveBeenCalled();
    expect(nameField(el)!.invalid).toBe(false);
  });

  it("marks an empty name without a sentence, and sends nothing", async () => {
    const { el, api } = await openA4();
    await openEdit(el);
    await typeName(el, "   ");
    expect(nameField(el)!.error).toBe("");
    expect(saveButton(el).disabled).toBe(false);
    nameField(el)!.shadowRoot!.querySelector("input")!.blur();
    await clickIn(el, "[data-test=save-printer-details]");
    await expect.poll(() => inputFocused(el, '[name="printer-detail-name"]')).toBe(true);
    expect(api.updatePagePrinter).not.toHaveBeenCalled();
    expect(nameField(el)!.error).toBe(EMPTY_REQUIRED);
    expect(await formMessageOf(editActions(el))).toBeNull();
    expect(saveButton(el).disabled).toBe(true);
  });

  it("keeps a refused rename open with the refusal at the bottom and Save still usable", async () => {
    const listPagePrinters = vi.fn().mockResolvedValue([pagePrinter]);
    const { el } = await openA4({
      listPagePrinters,
      updatePagePrinter: vi.fn().mockRejectedValueOnce({ code: "page_printer.not_found" }),
    });
    const reads = listPagePrinters.mock.calls.length;
    await openEdit(el);
    await typeName(el, "Upstairs");
    await clickIn(el, "[data-test=save-printer-details]");
    await flush(el);
    expect((await formMessageOf(editActions(el)))?.textContent?.trim()).toBe(
      codeMessage("page_printer.not_found"),
    );
    expect(nameField(el)).not.toBeNull();
    expect(saveButton(el).disabled).toBe(false);
    expect(listPagePrinters).toHaveBeenCalledTimes(reads);
  });

  it("puts a refusal that names the name field under it and allows retry", async () => {
    const { el, api } = await openA4({
      updatePagePrinter: vi.fn().mockRejectedValue({
        code: "management.request_invalid",
        params: { field: "name" },
      }),
    });
    await openEdit(el);
    await typeName(el, "Upstairs");
    await clickIn(el, "[data-test=save-printer-details]");
    await flush(el);
    const field = nameField(el)!;
    expect(field.error).toBe(codeMessage("management.request_invalid"));
    expect(await formMessageOf(editActions(el))).toBeNull();
    expect(saveButton(el).disabled).toBe(false);
    await clickIn(el, "[data-test=save-printer-details]");
    expect(api.updatePagePrinter).toHaveBeenCalledTimes(2);
    await typeName(el, "Upstairs 2");
    expect(field.error).toBe("");
  });

  it("saves a rename on Enter", async () => {
    const { el, api } = await openA4();
    await openEdit(el);
    await typeName(el, "Upstairs");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(api.updatePagePrinter).toHaveBeenCalledWith("pp1", { name: "Upstairs" }),
    );
  });

  it("a rename whose re-read fails closes the dialog and shows a load failure", async () => {
    const listPagePrinters = vi.fn().mockResolvedValue([pagePrinter]);
    const { el } = await openA4({ listPagePrinters });
    const reads = listPagePrinters.mock.calls.length;
    listPagePrinters.mockRejectedValueOnce({ code: "connection.failed" });
    await openEdit(el);
    await typeName(el, "Upstairs");
    await clickIn(el, "[data-test=save-printer-details]");
    await vi.waitFor(() => expect(listPagePrinters).toHaveBeenCalledTimes(reads + 1));
    await flush(el);
    const panel = inDetails(el, "[data-test=printer-refresh-error] [data-stage=unreachable]");
    expect(panelWords(panel)).toBe(unreachable());
    expect(readPanels(el.shadowRoot!)).toHaveLength(1);
    expect(nameField(el)).toBeNull();
  });
});

describe("literal translated printer labels", () => {
  for (const [locale, actions, sent, added, seen, foundBy] of [
    ["en-GB", "Actions for", "Test page sent to", "Added", "Seen on", "Found by"],
    [
      "es-ES",
      "Acciones de",
      "Página de prueba enviada a",
      "Se ha añadido",
      "Detectada en",
      "Detectada por",
    ],
  ] as const) {
    describe(locale, () => {
      const name = "A $& {time}";
      let before: string;
      beforeEach(() => {
        before = currentLocale();
        setLocale(locale);
      });
      afterEach(() => setLocale(before));
      async function mounted() {
        const api = stubApi({
          listAgents: vi.fn().mockResolvedValue([{ ...agents[0]!, name }]),
          listPrinters: vi.fn().mockResolvedValue([
            { ...printers[0]!, name },
            { ...printers[2]!, active: true },
          ]),
          listDiscoveredPrinters: vi
            .fn()
            .mockResolvedValue(discovered.map((device) => ({ ...device, agentName: name }))),
          printTestPage: vi.fn().mockResolvedValue({ jobId: "literal-page" }),
        });
        const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
        await flush(el);
        return el;
      }
      it("keeps the agent name literal in its action label", async () => {
        const el = await mounted();
        expect(
          q(el, "[data-test=edit-agent-a1]")!
            .closest("dashboard-row-actions")!
            .shadowRoot!.querySelector("button")!
            .getAttribute("aria-label"),
        ).toBe(`${actions} ${name}`);
      });
      it("keeps the printer name literal in its action label", async () => {
        const el = await mounted();
        await selectTab(el, "printers");
        expect(
          q(el, "[data-test=edit-printer-p1]")!
            .closest("dashboard-row-actions")!
            .shadowRoot!.querySelector("button")!
            .getAttribute("aria-label"),
        ).toBe(`${actions} ${name}`);
      });
      it("keeps the printer name literal in the sent notice", async () => {
        const el = await mounted();
        await selectTab(el, "printers");
        q(el, "[data-test=print-test-page-p1]")!.click();
        await flush(el);
        expect(text(el, "[data-test=print-test-page-notice]")).toBe(`${sent} ${name}`);
      });
      it("keeps the agent's placeholder text separate from the observed time", async () => {
        showOptionalPrinterColumns("agent");
        const el = await mounted();
        await selectTab(el, "printers");
        expect(timeSentence(q(el, "[data-test=printer-last-seen-p3]"))).toEqual({
          text: `${seen} ${name} · {time}`,
          at: "2023-11-14T22:13:20.000Z",
        });
      });
      it("keeps the discovered agent name literal", async () => {
        const el = await mounted();
        await openDiscovery(el);
        expect(text(el, "[data-test='discovered-row-a1:SN-1']")).toContain(`${foundBy} ${name}`);
      });
      it("keeps the ruler answer literal in the disagreement sentence", async () => {
        const el = await mounted();
        await openPrinter(el);
        typeField(el, 'wt-combobox[name="printer-ruler-number"]', "A $& {setting}");
        await flush(el);
        const expected =
          locale === "en-GB"
            ? "The ruler shows A $& {setting} dots, but this paper width and resolution print 512 dots."
            : "La regla muestra A $& {setting} puntos, pero este ancho de papel y esta resolución imprimen 512 puntos.";
        expect(text(el, "[data-test=ruler-disagrees]")).toBe(expected);
      });
      it("keeps the added printer name literal", async () => {
        const el = await mounted();
        await openDiscovery(el);
        q(el, "[data-test='register-a1:SN-1']")!.click();
        await flush(el);
        typeField(el, "[data-test=discovered-name-SN-1]", name);
        q(el, "[data-test=confirm-add-printer]")!.click();
        await flush(el);
        expect(text(el, "[data-test=printer-added]")).toBe(`${added} ${name}.`);
      });
    });
  }
});

describe("the Add a printer dialog's discovered rows", () => {
  const officePrinter: DiscoveredPrinter = {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "network_tcp",
    host: "192.168.10.30",
    port: 631,
    name: "HP Color LaserJet MFP M181fw",
    pagePrinter: true,
    ipp: { port: 631, resourcePath: "/ipp/print" },
    office: {
      port: 631,
      resourcePath: "/ipp/print",
      printable: true,
      documentFormat: "application/pdf",
      media: "iso_a4_210x297mm",
      resolutionDpi: 600,
      supportedFormats: ["application/pdf"],
    },
    seenNow: false,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2023-11-14T22:13:20.000Z",
  };
  const pairedBluetooth: DiscoveredPrinter = {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "bluetooth",
    localKey: "00:11:22:33:44:55",
    name: "BlueTooth Printer",
    printerLike: true,
    paired: true,
    seenNow: false,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2023-11-14T22:13:20.000Z",
  };

  async function mountRows(liveData?: LiveData): Promise<PrintersScreen> {
    const api = stubApi({
      liveData,
      listDiscoveredPrinters: vi.fn().mockResolvedValue([officePrinter, pairedBluetooth]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    return el;
  }
  const detailRows = (el: PrintersScreen) => [
    ...q(el, "[data-test=discovered-table]")!.shadowRoot!.querySelectorAll<HTMLElement>(
      "[data-test^=discovered-row-]",
    ),
  ];
  const middle = (box: DOMRect) => box.top + box.height / 2;

  afterEach(async () => {
    await page.viewport(1280, 900);
  });

  it("draws a long discovered name and its printer kind on one line at desktop width", async () => {
    await page.viewport(1280, 800);
    const el = await mountRows();
    el.style.setProperty("--wt-font-family", "Verdana, sans-serif");
    const row = detailRows(el).find((row) =>
      row.textContent?.includes("HP Color LaserJet MFP M181fw"),
    )!;
    const name = row.querySelector("strong")!;
    const kind = row.querySelector("wt-lozenge")!;
    const text = document.createRange();
    text.selectNodeContents(name);
    expect(text.getClientRects()).toHaveLength(1);
    expect(
      Math.abs(middle(name.getBoundingClientRect()) - middle(kind.getBoundingClientRect())),
    ).toBeLessThanOrEqual(2);
  });

  it("lines each discovered row's details up with its buttons", async () => {
    await page.viewport(1280, 800);
    const el = await mountRows();
    const rows = detailRows(el);
    expect(rows).toHaveLength(2);
    const buttons = rows.map((row) => {
      const button = row.closest("tr")!.querySelector("wt-button")!;
      const bounds = button.getBoundingClientRect();
      expect(Math.abs(middle(row.getBoundingClientRect()) - middle(bounds))).toBeLessThanOrEqual(2);
      return bounds;
    });
    expect(buttons[0]!.right).toBeCloseTo(buttons[1]!.right);
  });

  it("keeps the discovered list inside the dialog at phone width", async () => {
    await page.viewport(390, 844);
    const el = await mountRows();
    const table = q(el, "[data-test=discovered-table]")!;
    const modal = q(el, "[data-test=new-printer-modal]")!;
    const body = modal.shadowRoot!.querySelector<HTMLElement>(".body, [part=body]")!;
    expect(body).not.toBeNull();
    expect(table.getBoundingClientRect().right).toBeLessThanOrEqual(
      body.getBoundingClientRect().right,
    );
  });

  it.each([
    [390, 844, "receipt", "register-", "name-printer-modal", "cancel-printer-name"],
    [1280, 900, "receipt", "register-", "name-printer-modal", "cancel-printer-name"],
    [390, 844, "office", "add-page-printer-", "page-printer-add-modal", "cancel-add-page-printer"],
    [1280, 900, "office", "add-page-printer-", "page-printer-add-modal", "cancel-add-page-printer"],
  ])(
    "holds the Add window's top at %ipx × %ipx through %s setup and Back",
    async (width, height, _, add, setup, back) => {
      await page.viewport(width, height);
      const liveData = new LiveData();
      const el = await mountRows(liveData);
      const top = (name: string) => {
        const dialog = q(el, `[data-test=${name}]`)!.shadowRoot!.querySelector("dialog")!;
        expect(dialog.open).toBe(true);
        return dialog.getBoundingClientRect().top;
      };

      const found = "new-printer-modal";
      const openSetup = q(el, `[data-test^=${add}]`)!;
      const before = top(found);
      openSetup.click();
      await flush(el);
      const during = top(setup);
      vi.mocked(el.api.listDiscoveredPrinters).mockResolvedValue([
        officePrinter,
        pairedBluetooth,
        discovered[0]!,
      ]);
      liveData.invalidate([{ type: "printer_discovery" }]);
      await expect.poll(() => detailRows(el).length).toBe(3);
      await clickAndAwaitClose(el, setup, back);
      await flush(el);
      const after = top(found);

      expect(during).toBeCloseTo(before, 0);
      expect(after).toBeCloseTo(before, 0);
    },
  );

  it("keeps the Spanish office printer kind on one line beside a phone-width action", async () => {
    const before = currentLocale();
    setLocale("es-ES");
    try {
      await page.viewport(390, 844);
      const el = await mountRows();
      const office = detailRows(el)[0]!;
      const kind = office.querySelector("wt-lozenge")!;
      expect(kind.textContent).toContain("Impresora de oficina (A4)");
      const text = document.createRange();
      text.selectNodeContents(kind);
      expect([...text.getClientRects()].filter(({ width }) => width > 0)).toHaveLength(1);
    } finally {
      setLocale(before);
    }
  });
});

describe("the name dialogs open with the found name filled in and selected", () => {
  const network = (overrides: Partial<DiscoveredPrinter>): DiscoveredPrinter => ({
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "network_tcp",
    host: "192.168.10.30",
    port: 9100,
    seenNow: false,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2023-11-14T22:13:20.000Z",
    ...overrides,
  });
  async function mountWith(devices: DiscoveredPrinter[]) {
    const api = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue(devices) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    return { el, api };
  }
  const nativeInput = (field: Element) =>
    (field as HTMLElementTagNameMap["wt-input"]).shadowRoot!.querySelector("input")!;
  const wholeSelected = (field: Element) => {
    const input = nativeInput(field);
    return input.selectionStart === 0 && input.selectionEnd === input.value.length;
  };

  it("opens the receipt printer's name dialog with the discovered name selected, so typing replaces it", async () => {
    // Not IPP-only: an IPP-only device is offered as an A4 printer, never a receipt printer.
    const { el } = await mountWith([network({ name: "HP Color LaserJet MFP M181fw" })]);
    q(el, "[data-test^=register-]")!.click();
    await flush(el);
    const field = q(el, "[data-test=name-printer-modal] wt-input[name=new-printer-name]")!;
    expect((field as HTMLElementTagNameMap["wt-input"]).value).toBe("HP Color LaserJet MFP M181fw");
    expect(isDisabled(el, "[data-test=confirm-add-printer]")).toBe(false);
    await vi.waitFor(() => expect(wholeSelected(field)).toBe(true));
    await userEvent.keyboard("Bar");
    await flush(el);
    expect((field as HTMLElementTagNameMap["wt-input"]).value).toBe("Bar");
  });

  it("fills the name with the address when discovery found nothing else", async () => {
    const { el } = await mountWith([network({ host: "192.168.10.81" })]);
    q(el, "[data-test^=register-]")!.click();
    await flush(el);
    const field = q(el, "[data-test=name-printer-modal] wt-input[name=new-printer-name]")!;
    expect((field as HTMLElementTagNameMap["wt-input"]).value).toBe("192.168.10.81");
  });

  it("opens the A4 printer's name dialog with the discovered name filled in and Add ready", async () => {
    const { el, api } = await mountWith([
      network({
        host: "192.168.10.30",
        port: 631,
        name: "HP Color LaserJet MFP M181fw",
        ippOnly: true,
        serverName: "DE0887",
        pagePrinter: true,
        ipp: { port: 631, resourcePath: "/ipp/print" },
        office: {
          port: 631,
          resourcePath: "/ipp/print",
          printable: true,
          documentFormat: "application/pdf",
          media: "iso_a4_210x297mm",
          resolutionDpi: 600,
          supportedFormats: ["application/pdf"],
        },
      }),
    ]);
    q(el, "[data-test^=add-page-printer-]")!.click();
    await flush(el);
    const field = q(el, "[data-test=page-printer-add-modal] wt-input[name=name]")!;
    expect((field as HTMLElementTagNameMap["wt-input"]).value).toBe(
      "HP Color LaserJet MFP M181fw (DE0887)",
    );
    await vi.waitFor(() => expect(wholeSelected(field)).toBe(true));
    expect(isDisabled(el, "[data-test=confirm-add-page-printer]")).toBe(false);
    q(el, "[data-test=confirm-add-page-printer]")!.click();
    await vi.waitFor(() =>
      expect(api.registerPagePrinter).toHaveBeenCalledWith({
        agentId: "a1",
        host: "192.168.10.30",
        port: 631,
        path: "/ipp/print",
        name: "HP Color LaserJet MFP M181fw (DE0887)",
      }),
    );
  });
});

describe("the printer details' footer and its one Edit form", () => {
  const footer = "[data-test=printer-details-modal] > wt-form-actions[slot=footer]";
  async function details(id = "p1", overrides: Partial<DashboardApi> = {}) {
    history.replaceState(null, "", `/printers/view/printers/printer/${id}`);
    const api = stubApi(overrides);
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    return { el, api };
  }
  /** The action row's slot a button sits in, itself or through its group; "" is the default slot. */
  const slotOf = (button: Element): string => {
    const holder = button.closest("[slot]");
    return holder === null || holder.localName === "wt-form-actions"
      ? ""
      : holder.getAttribute("slot")!;
  };
  const saveButton = (el: PrintersScreen) =>
    q(el, "[data-test=save-printer-details]") as HTMLElementTagNameMap["wt-button"] | null;
  const pressEdit = async (el: PrintersScreen) => {
    q(el, "[data-test=edit-printer-details]")!.click();
    await flush(el);
  };
  const fieldValue = (el: PrintersScreen, name: string) =>
    (q(el, `[name="${name}"]`) as HTMLElementTagNameMap["wt-input"] | null)?.value;

  it("puts Delete, Calibrate and Edit together at the bottom of the details", async () => {
    const { el } = await details();
    const actions = q(el, footer)!;
    const del = actions.querySelector("[data-test=delete-printer-detail]")!;
    const calibrate = actions.querySelector("[data-test=calibrate-printer-details]")!;
    const edit = actions.querySelector("[data-test=edit-printer-details]")!;
    expect(slotOf(del)).toBe("cancel");
    expect(del.textContent?.trim()).toBe(t("action.delete_dialog"));
    expect(slotOf(calibrate)).toBe("secondary");
    expect(slotOf(edit)).toBe("");
    expect(edit.getAttribute("variant")).toBe("primary");
    const buttons: Element[] = [...actions.querySelectorAll("wt-button")];
    expect(buttons.at(-1)).toBe(edit);
    expect(buttons.indexOf(actions.querySelector("[data-test=printer-details-close]")!)).toBe(
      buttons.indexOf(del) - 1,
    );
    expect(q(el, "[data-test=printer-details-body] [data-test=delete-printer-detail]")).toBeNull();
  });

  it.each([1280, 390])(
    "at %ipx the details' footer reads Close, Delete, then Calibrate and Edit on the right",
    async (width) => {
      await page.viewport(width, 900);
      try {
        const { el } = await details();
        const box = (test: string) =>
          q(el, `${footer} [data-test=${test}]`)!.getBoundingClientRect();
        const close = box("printer-details-close");
        const del = box("delete-printer-detail");
        const calibrate = box("calibrate-printer-details");
        const edit = box("edit-printer-details");
        const sameLine = (a: DOMRect, b: DOMRect) => a.top < b.bottom && b.top < a.bottom;
        expect(sameLine(close, del) ? del.left > close.right : del.top >= close.bottom).toBe(true);
        expect(edit.right).toBeGreaterThanOrEqual(Math.max(calibrate.right, del.right));
        expect(sameLine(calibrate, edit) ? edit.left > calibrate.right : true).toBe(true);
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  it("Edit turns the details into a form of name and address, Save quiet until a change", async () => {
    let stored = { ...printers[0]! };
    const { el, api } = await details("p1", {
      listPrinters: vi.fn().mockImplementation(async () => [stored, ...printers.slice(1)]),
      updatePrinter: vi.fn().mockImplementation(async (_id, patch) => {
        stored = { ...stored, ...patch };
      }),
    });
    await pressEdit(el);
    expect(fieldValue(el, "printer-detail-name")).toBe("Kitchen");
    expect(fieldValue(el, "printer-detail-host")).toBe("10.0.0.9");
    expect(fieldValue(el, "printer-detail-port")).toBe("9100");
    expect(q(el, "[data-test=printer-section-status]")).toBeNull();
    expect(q(el, "[data-test=printer-section-connection]")).toBeNull();
    expect(q(el, "[data-test=printer-section-calibration]")).toBeNull();
    expect(saveButton(el)!.disabled).toBe(true);
    typeField(el, '[name="printer-detail-port"]', "9101");
    await flush(el);
    expect(saveButton(el)!.disabled).toBe(false);
    saveButton(el)!.click();
    await vi.waitFor(() => expect(api.updatePrinter).toHaveBeenCalledTimes(1));
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", { host: "10.0.0.9", port: 9101 });
    await vi.waitFor(() => expect(q(el, '[name="printer-detail-port"]')).toBeNull());
    await flush(el);
    expect(q(el, "[data-test=edit-printer-details]")).not.toBeNull();
    await pressEdit(el);
    expect(fieldValue(el, "printer-detail-port")).toBe("9101");
  });

  it("Edit holds only the name for a USB, Bluetooth or polling printer", async () => {
    const bluetooth: Printer = {
      ...printers[2]!,
      id: "p8",
      name: "Bar BT",
      transport: "bluetooth",
    };
    for (const id of ["p2", "p3", "p8"]) {
      const { el } = await details(id, {
        listPrinters: vi.fn().mockResolvedValue([...printers, bluetooth]),
      } as Partial<DashboardApi>);
      await pressEdit(el);
      expect(q(el, '[name="printer-detail-name"]')).not.toBeNull();
      expect(q(el, '[name="printer-detail-host"]')).toBeNull();
      expect(q(el, '[name="printer-detail-port"]')).toBeNull();
      el.remove();
    }
  });

  it("marks the emptied name and sends nothing", async () => {
    const { el, api } = await details();
    await pressEdit(el);
    typeField(el, '[name="printer-detail-name"]', "  ");
    await flush(el);
    expect(errorOf(el, '[name="printer-detail-name"]')).toBe("");
    expect(detailsEditButton(el, "save")!.hasAttribute("disabled")).toBe(false);
    saveDetailsEdit(el);
    await flush(el);
    expect(errorOf(el, '[name="printer-detail-name"]')).toBe(EMPTY_REQUIRED);
    expect(await bottomOf(el, footer)).toBe("");
    expect(saveButton(el)!.disabled).toBe(true);
    saveButton(el)!.click();
    await flush(el);
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("keeps a refused save in the form with the refusal at the bottom and Save usable", async () => {
    const { el, api } = await details("p1", {
      updatePrinter: vi.fn().mockRejectedValue({ code: "printer.invalid_config" }),
    });
    await pressEdit(el);
    typeField(el, '[name="printer-detail-name"]', "Kitchen 2");
    await flush(el);
    saveButton(el)!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el, footer)).toBe(codeMessage("printer.invalid_config")),
    );
    expect(fieldValue(el, "printer-detail-name")).toBe("Kitchen 2");
    expect(errorOf(el, '[name="printer-detail-name"]')).toBe("");
    expect(saveButton(el)!.disabled).toBe(false);
    saveButton(el)!.click();
    await vi.waitFor(() => expect(api.updatePrinter).toHaveBeenCalledTimes(2));
  });

  it("opens the details in edit mode from the row menu's Edit, with the name focused", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await selectTab(el, "printers");
    const edit = q(el, "a[data-test=edit-printer-p1]")!;
    expect(edit?.getAttribute("href")).toBe("/printers/view/printers/printer/p1/editor/edit");
    edit.click();
    await flush(el);
    expect(location.pathname).toBe("/printers/view/printers/printer/p1/editor/edit");
    expect(q(el, "[data-test=save-printer-details]")).not.toBeNull();
    expect(q(el, "[data-test=printer-section-status]")).toBeNull();
    expect(inputFocused(el, '[name="printer-detail-name"]')).toBe(true);
  });

  it("offers no Delete while editing", async () => {
    const { el } = await details();
    await pressEdit(el);
    expect(q(el, "[data-test=delete-printer-detail]")).toBeNull();
    expect(q(el, "[data-test=calibrate-printer-details]")).toBeNull();
    const actions = q(el, footer)!;
    expect(slotOf(actions.querySelector("[data-test=cancel-printer-details]")!)).toBe("cancel");
    expect(slotOf(actions.querySelector("[data-test=save-printer-details]")!)).toBe("");
  });
});

it("draws Check address level with the address fields beside it", async () => {
  const before = [innerWidth, innerHeight] as const;
  await page.viewport(1280, 900);
  try {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    q(el, "[data-test=open-add-printer]")!.click();
    await flush(el);
    q(el, "[data-test=probe-panel]")!.shadowRoot!.querySelector("button")!.click();
    await flush(el);
    const port = q(el, "[data-test=probe-port]")!.getBoundingClientRect();
    const check = q(el, "[data-test=probe-printer]")!.getBoundingClientRect();
    expect(check.left).toBeGreaterThan(port.right);
    expect(check.bottom).toBeCloseTo(port.bottom, 0);
  } finally {
    await page.viewport(...before);
  }
});

describe("searching and filtering the printer tables", () => {
  function tableOf(el: PrintersScreen, name: string): HTMLElement {
    return q(el, `[data-test="${name}"]`)!;
  }
  async function searchTable(el: PrintersScreen, name: string, value: string): Promise<void> {
    const search = tableSearchInput(tableOf(el, name).shadowRoot!);
    search.value = value;
    search.dispatchEvent(new Event("input"));
    await flush(el);
  }
  function filterOf(el: PrintersScreen, name: string, key: string): HTMLElement {
    return tableOf(el, name).shadowRoot!.querySelector<HTMLElement>(
      `wt-combobox[data-filter="${key}"]`,
    )!;
  }
  function rowKeys(el: PrintersScreen, name: string): string[] {
    return [...tableOf(el, name).shadowRoot!.querySelectorAll("tr[data-row-key]")].map((row) =>
      row.getAttribute("data-row-key")!,
    );
  }
  const activeAgents: PrintAgentRow[] = [
    agents[0]!,
    { ...agents[1]!, id: "a3", name: "Terrace agent", active: true, host: "10.0.0.20" },
  ];
  const officePrinter = pageRow({
    name: "Back office",
    resolutionDpi: 600,
    agentId: "a3",
    agentName: "Terrace agent",
  });
  const barJob: PrintJobRow = {
    ...jobs[0]!,
    id: "j3",
    printerId: "p3",
    printerName: "Bar USB",
    status: "queued",
    lastError: null,
  };

  async function mountTables(overrides: Partial<DashboardApi> = {}): Promise<PrintersScreen> {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listAgents: vi.fn().mockResolvedValue(activeAgents),
        listPrinters: vi
          .fn()
          .mockResolvedValue(
            printers.map((p) => (p.id === "p3" ? { ...p, paperWidth: "58mm" as const } : p)),
          ),
        listPagePrinters: vi.fn().mockResolvedValue([officePrinter]),
        listRecentJobs: vi.fn().mockResolvedValue([...jobs, barJob]),
        ...overrides,
      }),
    });
    await flush(el);
    return el;
  }

  it("narrows the agents to those whose name or address matches the search", async () => {
    const el = await mountTables();
    await selectTab(el, "agents");
    await searchTable(el, "agents-table", "terrace");
    expect(rowKeys(el, "agents-table")).toEqual(["a3"]);
    await searchTable(el, "agents-table", "10.0.0.20");
    expect(rowKeys(el, "agents-table")).toEqual(["a3"]);
  });

  it("narrows the printers to those whose name or agent matches the search", async () => {
    const el = await mountTables();
    await searchTable(el, "printers-table", "bar usb");
    expect(rowKeys(el, "printers-table")).toEqual(["receipt:p3"]);
    await searchTable(el, "printers-table", "terrace");
    expect(rowKeys(el, "printers-table")).toEqual(["a4:pp1"]);
  });

  it("narrows the printers to the paper chosen", async () => {
    const el = await mountTables();
    await chooseOptions(filterOf(el, "printers-table", "paper"), ["58mm"]);
    await flush(el);
    expect(rowKeys(el, "printers-table")).toEqual(["receipt:p3"]);
  });

  it("narrows the printers to the agent chosen", async () => {
    const el = await mountTables();
    await chooseOptions(filterOf(el, "printers-table", "agent"), ["a3"]);
    await flush(el);
    expect(rowKeys(el, "printers-table")).toEqual(["a4:pp1"]);
  });

  it("offers two agents that share a name as two choices, each narrowing to its own printers", async () => {
    const twin: PagePrinterRow = {
      ...officePrinter,
      id: "pp2",
      name: "Upstairs office",
      host: "10.0.0.57",
      agentId: "a4",
    };
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listAgents: vi
          .fn()
          .mockResolvedValue([
            ...activeAgents,
            { ...activeAgents[1]!, id: "a4", host: "10.0.0.21" },
          ]),
        listPagePrinters: vi.fn().mockResolvedValue([officePrinter, twin]),
      }),
    });
    await flush(el);
    const filter = filterOf(el, "printers-table", "agent") as HTMLElement & {
      options: { value: string; label: string }[];
    };
    expect(
      filter.options
        .filter((o) => o.label.startsWith("Terrace agent"))
        .map((o) => [o.value, o.label]),
    ).toEqual([
      ["a3", "Terrace agent (10.0.0.20)"],
      ["a4", "Terrace agent (10.0.0.21)"],
    ]);
    await chooseOptions(filter, ["a4"]);
    await flush(el);
    expect(rowKeys(el, "printers-table")).toEqual(["a4:pp2"]);
  });

  it("keeps the agent chosen for printers no agent has seen when the language changes", async () => {
    const before = currentLocale();
    setLocale("en");
    try {
      const el = await mountTables();
      type AgentFilter = HTMLElement & { options: { value: string; label: string }[] };
      const unseen = (filterOf(el, "printers-table", "agent") as AgentFilter).options.find(
        (o) => o.label === "No agent recorded",
      )!;
      await chooseOptions(filterOf(el, "printers-table", "agent"), [unseen.value]);
      await flush(el);
      expect(rowKeys(el, "printers-table").sort()).toEqual(["receipt:p1", "receipt:p3"]);
      setLocale("es-ES");
      el.requestUpdate();
      await flush(el);
      const table = tableOf(el, "printers-table") as HTMLElement & {
        filterValues(key: string): string[];
      };
      expect(table.filterValues("agent")).toEqual([unseen.value]);
      expect(rowKeys(el, "printers-table").sort()).toEqual(["receipt:p1", "receipt:p3"]);
      expect(
        (filterOf(el, "printers-table", "agent") as AgentFilter).options.find(
          (o) => o.value === unseen.value,
        )?.label,
      ).toBe("Sin agente registrado");
    } finally {
      setLocale(before);
    }
  });

  it.each(["en", "es-ES"])(
    "narrows the print queue to the jobs whose shown status matches the search (%s)",
    async (locale) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const el = await mountTables();
        await selectTab(el, "queue");
        await searchTable(el, "jobs-table", jobStatusName("failed"));
        expect(rowKeys(el, "jobs-table")).toEqual(["j1"]);
        await searchTable(el, "jobs-table", jobStatusName("queued"));
        expect(rowKeys(el, "jobs-table")).toEqual(["j3"]);
      } finally {
        setLocale(before);
      }
    },
  );

  it("keeps a saved agent choice while the printers agents have seen are still being read", async () => {
    sessionStorage.setItem(
      "waitron.printers.table",
      JSON.stringify({ filters: { agent: ["a3"] } }),
    );
    let answer!: (devices: DiscoveredPrinter[]) => void;
    const seenLater = new Promise<DiscoveredPrinter[]>((resolve) => (answer = resolve));
    const el = await mountTables({
      listPagePrinters: vi.fn().mockResolvedValue([]),
      listDiscoveredPrinters: vi.fn().mockReturnValue(seenLater),
    });
    answer([{ ...discovered[1]!, agentId: "a3", agentName: "Terrace agent" }]);
    await flush(el);
    const table = tableOf(el, "printers-table") as HTMLElement & {
      filterValues(key: string): string[];
    };
    expect(table.filterValues("agent")).toEqual(["a3"]);
    expect(rowKeys(el, "printers-table")).toEqual(["receipt:p3"]);
    expect(JSON.parse(sessionStorage.getItem("waitron.printers.table")!).filters).toEqual({
      agent: ["a3"],
    });
  });

  it.each(["en", "es-ES"])(
    "narrows the print queue to the jobs whose shown reason matches the search (%s)",
    async (locale) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const el = await mountTables({
          listRecentJobs: vi
            .fn()
            .mockResolvedValue([
              ...jobs,
              barJob,
              { ...barJob, id: "j4", waitReason: "printer.not_visible" },
              { ...jobs[0]!, id: "j5", lastError: "print_job.drawer_expired" },
            ]),
        });
        await selectTab(el, "queue");
        await searchTable(el, "jobs-table", codeMessage("print_job.delivery_failed"));
        expect(rowKeys(el, "jobs-table")).toEqual(["j1"]);
        await searchTable(el, "jobs-table", codeMessage("printer.not_visible"));
        expect(rowKeys(el, "jobs-table")).toEqual(["j4"]);
        await searchTable(el, "jobs-table", codeMessage("print_job.drawer_expired"));
        expect(rowKeys(el, "jobs-table")).toEqual(["j5"]);
      } finally {
        setLocale(before);
      }
    },
  );

  it("explains why a restart and a missing result leave printouts uncertain", async () => {
    await showWideTables();
    const before = currentLocale();
    setLocale("en-GB");
    onTestFinished(() => setLocale(before));
    const el = await mountTables({
      listRecentJobs: vi.fn().mockResolvedValue([
        {
          ...jobs[0],
          id: "restarted",
          status: "unknown",
          lastError: "restart",
          printout: { kind: "kitchen_ticket" },
        },
        { ...jobs[0], id: "timed-out", status: "unknown", lastError: "timeout" },
      ]),
    });
    await selectTab(el, "queue");
    const queue = tableOf(el, "jobs-table").shadowRoot!;
    const restarted = queue.querySelector<HTMLTableRowElement>('[data-row-key="restarted"]')!;
    expect(restarted.cells[0]?.textContent?.trim()).toBe("Kitchen ticket");
    expect(restarted.textContent).toContain("The box restarted before it received a result.");
    expect(queue.querySelector('[data-row-key="timed-out"]')?.textContent).toContain(
      "No result was reported in time.",
    );
  });

  it.each([false, true])(
    "shows the Printout column first and searches its label (saved view: %s)",
    async (saved) => {
      await showWideTables();
      if (saved) {
        localStorage.setItem(
          "waitron.printers.jobs.table:column-order",
          JSON.stringify(["status", "queued"]),
        );
      }
      const before = currentLocale();
      setLocale("en-GB");
      try {
        const el = await mountTables({
          listRecentJobs: vi
            .fn()
            .mockResolvedValue([
              { ...jobs[0], printout: { kind: "kitchen_ticket", detail: "Table 12" } },
              barJob,
            ]),
        });
        await selectTab(el, "queue");
        const queue = tableOf(el, "jobs-table").shadowRoot!;
        expect(
          Array.from(queue.querySelectorAll("th"))
            .slice(0, 2)
            .map((th) => th.textContent?.trim()),
        ).toEqual(["Printout", "Printer"]);
        const firstCell = (id: string) =>
          q(el, `[data-test=job-row-${id}]`)?.closest("tr")?.cells[0]?.textContent?.trim();
        expect(firstCell("j1")).toBe("Kitchen ticket · Table 12");
        expect(firstCell(barJob.id)).toBe("Printout");
        await searchTable(el, "jobs-table", "Table 12");
        expect(rowKeys(el, "jobs-table")).toEqual(["j1"]);
      } finally {
        setLocale(before);
      }
    },
  );

  it("narrows the print queue to the jobs whose printer matches the search", async () => {
    const el = await mountTables();
    await selectTab(el, "queue");
    await searchTable(el, "jobs-table", "bar");
    expect(rowKeys(el, "jobs-table")).toEqual(["j3"]);
  });

  it("shows a renamed table on the open Print Queue's next timed read", async () => {
    const withPlace = (detail: string) => ({
      ...jobs[0]!,
      printout: { kind: "kitchen_ticket" as const, detail },
    });
    const api = Object.assign(
      stubApi({ listRecentJobs: vi.fn().mockResolvedValue([withPlace("Window")]) }),
      { liveData: new LiveData() },
    );
    api.liveData.setConnected(true);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      await selectTab(el, "queue");
      const printout = () => q(el, "[data-test=job-row-j1]")?.closest("tr")?.cells[0]?.textContent;
      vi.mocked(api.listRecentJobs).mockResolvedValue([withPlace("Terrace")]);
      api.liveData.invalidate([{ type: "dining_tables.today" }]);
      await flush(el);
      expect(printout()).toContain("Window");
      await vi.advanceTimersByTimeAsync(15_000);
      await vi.waitFor(() => expect(printout()).toContain("Terrace"));
    } finally {
      cleanupWidgets();
      vi.useRealTimers();
    }
  });

  // The tables keep each row's search text while their rows and column lists stay the same, and
  // these searches read a name from outside the row.
  it("finds a job by its printer's new name when only the printers are read again", async () => {
    const el = await mountTables();
    await selectTab(el, "queue");
    const found = tableOf(el, "jobs-table") as HTMLElement & { rows: unknown[] };
    await searchTable(el, "jobs-table", "bar");
    expect(rowKeys(el, "jobs-table")).toEqual(["j3"]);
    await searchTable(el, "jobs-table", "");
    const rows = found.rows;
    (el as unknown as { printers: Printer[] }).printers = printers.map((p) =>
      p.id === "p3" ? { ...p, name: "Terrace USB" } : p,
    );
    await flush(el);
    expect(found.rows).toBe(rows);
    expect(text(el, "[data-test=job-printer-j3]")).toBe("Terrace USB");
    await searchTable(el, "jobs-table", "terrace");
    expect(rowKeys(el, "jobs-table")).toEqual(["j3"]);
  });

  it("finds a printer by its agent's new name when only the agents are read again", async () => {
    showOptionalPrinterColumns("agent");
    const el = await mountTables({
      listPrinters: vi
        .fn()
        .mockResolvedValue(
          printers.map((p) =>
            p.id === "p3"
              ? { ...p, lastPrintAgentId: "a1", lastPrintAt: "2026-09-26T13:00:00.000Z" }
              : p,
          ),
        ),
    });
    await searchTable(el, "printers-table", "kitchen agent");
    expect(rowKeys(el, "printers-table")).toEqual(["receipt:p3"]);
    await searchTable(el, "printers-table", "");
    (el as unknown as { agents: PrintAgentRow[] }).agents = [
      { ...activeAgents[0]!, name: "Grill agent" },
      activeAgents[1]!,
    ];
    await flush(el);
    expect(text(el, "[data-test=printer-agent-p3]")).toBe("Grill agent");
    await searchTable(el, "printers-table", "grill agent");
    expect(rowKeys(el, "printers-table")).toEqual(["receipt:p3"]);
  });

  it("narrows the print queue to the printer chosen", async () => {
    const el = await mountTables();
    await selectTab(el, "queue");
    await chooseOptions(filterOf(el, "jobs-table", "printer"), ["p3"]);
    await flush(el);
    expect(rowKeys(el, "jobs-table")).toEqual(["j3"]);
  });

  it("narrows the print queue to the status chosen, offered in the order a job moves through", async () => {
    const el = await mountTables();
    await selectTab(el, "queue");
    const filter = filterOf(el, "jobs-table", "status") as HTMLElement & {
      options: { label: string }[];
    };
    expect(filter.options.map((o) => o.label)).toEqual([
      t("printers.filter_status_all"),
      jobStatusName("queued"),
      jobStatusName("printing"),
      jobStatusName("held"),
      jobStatusName("done"),
      jobStatusName("failed"),
      jobStatusName("unknown"),
    ]);
    await chooseOptions(filter, ["failed"]);
    await flush(el);
    expect(rowKeys(el, "jobs-table")).toEqual(["j1"]);
  });

  it("translates the queue's filter panel", async () => {
    const el = await mountTables();
    await selectTab(el, "queue");
    const filter = filterOf(el, "jobs-table", "status") as HTMLElement & {
      searchPlaceholder: string;
      noResultsLabel: string;
    };
    expect([filter.searchPlaceholder, filter.noResultsLabel]).toEqual([
      t("categories.combobox_search"),
      t("categories.combobox_no_results"),
    ]);
  });
});

it("starts one stream with discovery before the printer lists arrive", async () => {
  showOptionalPrinterColumns("agent");
  let finish!: (value: Printer[]) => void;
  const liveData = new LiveData();
  const { streams, liveUpdates } = streamsOver(liveData);
  const api = stubApi({
    liveData,
    listPrinters: vi.fn(
      () =>
        new Promise<Printer[]>((r) => {
          finish = r;
        }),
    ),
    listDiscoveredPrinters: vi.fn().mockResolvedValue(discoveredRegisteredNetwork),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  try {
    liveUpdates.start();
    await flush(el);
    expect(streams).toHaveLength(1);
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"printer_discovery"');
    finish(printers);
    await vi.waitFor(() =>
      expect(
        q(el, "[data-test=printer-last-seen-p1] wt-relative-time")?.getAttribute("datetime"),
      ).toBe("2023-11-14T22:13:20.000Z"),
    );
    expect(streams).toHaveLength(1);
    expect(streams[0]!.close).not.toHaveBeenCalled();
  } finally {
    el.remove();
    liveUpdates.stop();
  }
});

it("chooses its default view after discovery fails and recovers without reloading printer lists", async () => {
  history.replaceState(null, "", "/printers");
  const liveData = new LiveData();
  const api = stubApi({
    liveData,
    listDiscoveredPrinters: vi.fn().mockRejectedValue({ code: "connection.failed" }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await vi.waitFor(() => expect(location.pathname).toBe("/printers/view/printers"));
  await vi.waitFor(() =>
    expect(panelWords(q(el, "[data-test=printer-refresh-error] [data-stage=unreachable]"))).toBe(
      unreachable(),
    ),
  );
  vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([]);
  liveData.invalidate([{ type: "printer_discovery" }]);
  await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
  await flush(el);
  expect(api.listPrinters).toHaveBeenCalledOnce();
  expect(location.pathname).toBe("/printers/view/printers");
});

describe("stable printer column inputs", () => {
  type ColumnTable = HTMLElement & {
    columns: {
      key: string;
      label: string;
      filter?: { options: { value: string; label: string }[] };
    }[];
    updateComplete: Promise<unknown>;
  };
  const tableOf = (el: PrintersScreen, name: string) =>
    q(el, `[data-test="${name}"]`) as ColumnTable;
  const filtersOf = (found: ColumnTable) => [
    ...found.shadowRoot!.querySelectorAll<WtCombobox>("wt-combobox"),
  ];
  const seenBy = (lastPrintAt: string): Printer => ({
    ...printers[0]!,
    lastPrintAgentId: "a1",
    lastPrintAt,
  });

  it("keeps every table's columns and the filters' widths through ten redraws", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await selectTab(el, "printers");
    await flush(el);
    const tables = ["printers-table", "agents-table", "jobs-table"].map((name) =>
      tableOf(el, name),
    );
    expect(tables.map((found) => filtersOf(found).length)).toEqual([3, 0, 2]);
    const columns = tables.map((found) => found.columns);
    const widths = vi.spyOn(
      WtCombobox.prototype as unknown as { widthTexts(): string[] },
      "widthTexts",
    );
    try {
      for (let redraw = 0; redraw < 10; redraw++) {
        el.requestUpdate();
        await el.updateComplete;
        for (const found of tables) {
          await found.updateComplete;
          await Promise.all(filtersOf(found).map((filter) => filter.updateComplete));
        }
      }
      expect(
        tables.map(
          (found) =>
            widths.mock.contexts.filter((filter) => filtersOf(found).includes(filter as WtCombobox))
              .length,
        ),
      ).toEqual([0, 0, 0]);
    } finally {
      widths.mockRestore();
    }
    expect(tables.map((found, index) => found.columns === columns[index])).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("shows current printer data and agent choices, and translates, from kept columns", async () => {
    showOptionalPrinterColumns("agent");
    pinPrinterDay();
    const before = currentLocale();
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        listPrinters: vi
          .fn()
          .mockResolvedValue([seenBy("2026-09-26T13:00:00.000Z"), ...printers.slice(1)]),
      }),
      { liveData },
    );
    try {
      setLocale("en-GB");
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      await selectTab(el, "printers");
      await flush(el);
      const found = tableOf(el, "printers-table");
      const agentChoices = () =>
        found.columns
          .find((column) => column.key === "agent")!
          .filter!.options.map(({ value }) => value);
      expect(agentChoices()).toEqual(["a1", "unknown", "cloud"]);
      expect(timeSentence(q(el, "[data-test=printer-last-seen-p1]")).at).toBe(
        "2026-09-26T13:00:00.000Z",
      );
      const columns = found.columns;

      vi.mocked(api.listPrinters).mockResolvedValue([
        seenBy("2026-09-26T15:00:00.000Z"),
        ...printers.slice(1),
      ]);
      liveData.refresh();
      await vi.waitFor(() =>
        expect(timeSentence(q(el, "[data-test=printer-last-seen-p1]")).at).toBe(
          "2026-09-26T15:00:00.000Z",
        ),
      );
      expect(found.columns).toBe(columns);

      vi.mocked(api.listAgents).mockResolvedValue([
        ...agents,
        { ...agents[0]!, id: "a3", name: "Terrace agent" },
      ]);
      vi.mocked(api.listPrinters).mockResolvedValue([
        seenBy("2026-09-26T15:00:00.000Z"),
        printers[1]!,
        { ...printers[2]!, lastPrintAgentId: "a3", lastPrintAt: "2026-09-26T16:00:00.000Z" },
      ]);
      liveData.refresh();
      await vi.waitFor(() => expect(agentChoices()).toEqual(["a1", "a3", "cloud"]));
      expect(text(el, "[data-test=printer-agent-p3]")).toBe("Terrace agent");

      const jobs = tableOf(el, "jobs-table");
      const jobPrinterChoices = () =>
        jobs.columns
          .find((column) => column.key === "printer")!
          .filter!.options.map(({ label }) => label);
      expect(jobPrinterChoices()).toEqual(["Kitchen"]);
      vi.mocked(api.listPrinters).mockResolvedValue([
        { ...seenBy("2026-09-26T15:00:00.000Z"), name: "Grill" },
        ...printers.slice(1),
      ]);
      liveData.refresh();
      await vi.waitFor(() => expect(jobPrinterChoices()).toEqual(["Grill"]));

      expect(found.columns[0]!.label).toBe("Name");
      setLocale("es-ES");
      el.requestUpdate();
      await flush(el);
      expect(found.columns[0]!.label).toBe("Nombre");
      expect(tableOf(el, "agents-table").columns[0]!.label).toBe("Nombre");
      expect(jobs.columns[0]!.label).toBe("Documento impreso");
      expect(jobs.columns[1]!.label).toBe(es["printers.job_printer"]);
    } finally {
      setLocale(before);
    }
  });
});

describe("Putting a printer on every station", () => {
  type Dialog = HTMLElementTagNameMap["wt-dialog"];
  const sel = (test: string) => `[data-test="${test}"]`;
  const bar: Printer = { ...printers[0]!, id: "p5", name: "Bar" };
  const dialogOf = (el: PrintersScreen) => q(el, sel("every-station-dialog")) as Dialog;
  const confirmOf = (el: PrintersScreen) => q(el, sel("every-station-confirm")) as WtButton;
  const noticeOf = (el: PrintersScreen) => q(el, sel("every-station-notice"));

  function focused(): Element | null {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return at;
  }

  async function mounted(overrides: Partial<DashboardApi> = {}, canManageStationPrinters = true) {
    const liveData = new LiveData();
    const api = stubApi({
      liveData,
      listPrinters: vi.fn().mockResolvedValue([...printers, bar]),
      putPrinterOnEveryStation: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api,
      canManage: true,
      canManageStationPrinters,
    } as Partial<PrintersScreen>);
    await flush(el);
    await selectTab(el, "printers");
    return { api, el, liveData };
  }

  async function openFor(el: PrintersScreen, id = "p1"): Promise<void> {
    q(el, sel(`every-station-${id}`))!.click();
    await flush(el);
  }

  async function confirm(el: PrintersScreen): Promise<void> {
    confirmOf(el).click();
    await flush(el);
  }

  async function listChanges(
    api: DashboardApi,
    liveData: LiveData,
    el: PrintersScreen,
    next: Printer[],
  ): Promise<void> {
    vi.mocked(api.listPrinters).mockResolvedValue(next);
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() => expect(dialogOf(el).open).toBe(false));
    await flush(el);
  }

  /** Holds the next read of the printers until the returned function answers it. */
  function pendingList(api: DashboardApi): (rows: Printer[]) => void {
    let answer!: (rows: Printer[]) => void;
    vi.mocked(api.listPrinters).mockReturnValueOnce(
      new Promise<Printer[]>((resolve) => {
        answer = resolve;
      }),
    );
    return (rows) => answer(rows);
  }

  function pendingAnswer() {
    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<void>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  }

  it("sits after Print test page in the row menu", async () => {
    const { el } = await mounted();
    const menu = q(el, sel("every-station-p1"))!.closest("dashboard-row-actions")!;
    expect(
      [...menu.querySelectorAll<HTMLElement>("a[href], wt-button")].map(
        (action) => action.dataset.test,
      ),
    ).toEqual(["edit-printer-p1", "print-test-page-p1", "every-station-p1", "delete-printer-p1"]);
    expect(text(el, sel("every-station-p1"))).toBe(t("printers.every_station_dialog"));
  });

  it("is not offered without both permissions the Prep stations editor requires", async () => {
    const { el } = await mounted({}, false);
    expect(q(el, sel("print-test-page-p1"))).not.toBeNull();
    expect(q(el, sel("every-station-p1"))).toBeNull();
  });

  it("asks first, naming the printer, and sends nothing until confirmed", async () => {
    const { api, el } = await mounted();
    expect(dialogOf(el).open).toBe(false);
    await openFor(el);
    expect(dialogOf(el).open).toBe(true);
    expect(dialogOf(el).heading).toBe(fill("printers.every_station_heading", { name: "Kitchen" }));
    expect(dialogOf(el).textContent).toContain(t("printers.every_station_body"));
    expect(confirmOf(el).textContent!.trim()).toBe(t("printers.every_station"));
    expect(api.putPrinterOnEveryStation).not.toHaveBeenCalled();
  });

  it("Cancel closes it, sends nothing and hands focus back to the row menu's button", async () => {
    const { api, el } = await mounted();
    const menu = q(el, sel("every-station-p5"))!.closest("dashboard-row-actions")!;
    const trigger = menu.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    (focused() as HTMLElement | null)?.blur();
    await openFor(el, "p5");
    expect(dialogOf(el).opener).toBe(trigger);
    const closed = dialogClosed(dialogOf(el));
    q(el, sel("every-station-cancel"))!.click();
    await closed;
    await flush(el);
    expect(dialogOf(el).open).toBe(false);
    expect(api.putPrinterOnEveryStation).not.toHaveBeenCalled();
    expect(noticeOf(el)).toBeNull();
    expect(focused()).toBe(trigger);
  });

  it("confirming sends once for that printer, closes, says so in a notice and reads the lists again", async () => {
    const { api, el } = await mounted();
    await openFor(el);
    const reads = vi.mocked(api.listPrinterStationNames).mock.calls.length;
    await confirm(el);
    expect(api.putPrinterOnEveryStation).toHaveBeenCalledExactlyOnceWith("p1");
    expect(dialogOf(el).open).toBe(false);
    const notice = noticeOf(el) as HTMLElement & { duration: number };
    expect(notice.localName).toBe("wt-notice");
    expect(notice.textContent!.trim()).toBe(
      fill("printers.every_station_done", { name: "Kitchen" }),
    );
    expect(notice.duration).toBeGreaterThan(0);
    expect(vi.mocked(api.listPrinterStationNames).mock.calls.length).toBeGreaterThan(reads);

    notice.dispatchEvent(
      new CustomEvent("wt-notice-gone", { bubbles: true, composed: true, detail: {} }),
    );
    await flush(el);
    expect(noticeOf(el)).toBeNull();
  });

  it("names the printer as it is now when it was renamed while the request was out", async () => {
    const answer = pendingAnswer();
    const { api, el, liveData } = await mounted({
      putPrinterOnEveryStation: vi.fn().mockReturnValue(answer.promise),
    });
    await openFor(el);
    await confirm(el);
    vi.mocked(api.listPrinters).mockResolvedValue([{ ...printers[0]!, name: "Pass" }, bar]);
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() =>
      expect(dialogOf(el).heading).toBe(fill("printers.every_station_heading", { name: "Pass" })),
    );

    answer.resolve();
    await flush(el);
    expect(noticeOf(el)!.textContent!.trim()).toBe(
      fill("printers.every_station_done", { name: "Pass" }),
    );
  });

  it("words the notice in the language in force when it is drawn", async () => {
    const before = currentLocale();
    setLocale("es-ES");
    try {
      const { el } = await mounted();
      await openFor(el);
      await confirm(el);
      const spanish = fill("printers.every_station_done", { name: "Kitchen" });
      expect(noticeOf(el)!.textContent!.trim()).toBe(spanish);

      setLocale("en-GB");
      el.requestUpdate();
      await flush(el);
      const english = fill("printers.every_station_done", { name: "Kitchen" });
      expect(english).not.toBe(spanish);
      expect(noticeOf(el)!.textContent!.trim()).toBe(english);
    } finally {
      setLocale(before);
    }
  });

  it("on printer.not_found closes and adds no message beside a printer still listed", async () => {
    const { api, el } = await mounted({
      putPrinterOnEveryStation: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    await openFor(el);
    const reads = vi.mocked(api.listPrinters).mock.calls.length;
    const answerList = pendingList(api);
    await confirm(el);
    await vi.waitFor(() => expect(dialogOf(el).open).toBe(false));
    await flush(el);
    expect(vi.mocked(api.listPrinters).mock.calls.length).toBeGreaterThan(reads);
    expect(q(el, "p.error")).toBeNull();
    expect(await dialogMessageOf(dialogOf(el))).toBe("");
    expect(noticeOf(el)).toBeNull();
    expect(q(el, sel("every-station-p1"))).not.toBeNull();

    answerList([{ ...printers[0]!, active: false }, bar]);
    await vi.waitFor(() =>
      expect(q(el, sel("every-station-p1"))!.hasAttribute("disabled")).toBe(true),
    );
    await flush(el);
    expect(q(el, "p.error")).toBeNull();
    expect(noticeOf(el)).toBeNull();
  });

  it("on printer.not_found says so once the list no longer has the printer", async () => {
    const { api, el } = await mounted({
      putPrinterOnEveryStation: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    await openFor(el);
    const answerList = pendingList(api);
    await confirm(el);
    await vi.waitFor(() => expect(dialogOf(el).open).toBe(false));
    await flush(el);
    expect(q(el, "p.error")).toBeNull();
    expect(q(el, sel("every-station-p1"))).not.toBeNull();

    answerList([bar]);
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
          "#printers-table wt-banner",
        )?.message,
      ).toBe(codeMessage("printer.not_found")),
    );
    expect(q(el, sel("every-station-p1"))).toBeNull();
    expect(noticeOf(el)).toBeNull();
  });

  it("drops that message when another printer's dialog opened during the reload", async () => {
    const { api, el } = await mounted({
      putPrinterOnEveryStation: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    await openFor(el);
    const answerList = pendingList(api);
    await confirm(el);
    await vi.waitFor(() => expect(dialogOf(el).open).toBe(false));
    await flush(el);
    await openFor(el, "p5");
    expect(dialogOf(el).open).toBe(true);

    answerList([bar]);
    await vi.waitFor(() => expect(q(el, sel("every-station-p1"))).toBeNull());
    await flush(el);
    expect(dialogOf(el).open).toBe(true);
    const closed = dialogClosed(dialogOf(el));
    q(el, sel("every-station-cancel"))!.click();
    await closed;
    await flush(el);
    expect(q(el, "p.error")).toBeNull();
  });

  it("opens without a refusal left on the page by the last attempt", async () => {
    const { api, el } = await mounted({
      putPrinterOnEveryStation: vi
        .fn()
        .mockRejectedValueOnce({ code: "printer.not_found" })
        .mockResolvedValueOnce(undefined),
    });
    await openFor(el);
    vi.mocked(api.listPrinters).mockResolvedValue([bar]);
    await confirm(el);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("#printers-table wt-banner")).not.toBeNull(),
    );
    await flush(el);

    await openFor(el, "p5");
    expect(q(el, "p.error")).toBeNull();
    await confirm(el);
    expect(noticeOf(el)!.textContent!.trim()).toBe(
      fill("printers.every_station_done", { name: "Bar" }),
    );
    expect(q(el, "p.error")).toBeNull();
  });

  it("keeps the dialog open on a refusal, shows its message once, and lets the person retry", async () => {
    const { api, el } = await mounted({
      putPrinterOnEveryStation: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValueOnce(undefined),
    });
    await openFor(el);
    await confirm(el);
    expect(dialogOf(el).open).toBe(true);
    expect(await dialogMessageOf(dialogOf(el))).toBe(codeMessage("connection.failed"));
    expect(q(el, "p.error[role=alert]")).toBeNull();
    expect(noticeOf(el)).toBeNull();
    expect(confirmOf(el).disabled).toBe(false);
    expect(confirmOf(el).loading).toBe(false);

    await confirm(el);
    expect(api.putPrinterOnEveryStation).toHaveBeenCalledTimes(2);
    expect(dialogOf(el).open).toBe(false);
    expect(noticeOf(el)).not.toBeNull();
  });

  it("opens without the last attempt's refusal", async () => {
    const { el } = await mounted({
      putPrinterOnEveryStation: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    await openFor(el);
    await confirm(el);
    const closed = dialogClosed(dialogOf(el));
    q(el, sel("every-station-cancel"))!.click();
    await closed;
    await flush(el);
    await openFor(el);
    expect(await dialogMessageOf(dialogOf(el))).toBe("");
  });

  it("sends once when pressed again while sending, and cannot be dismissed meanwhile", async () => {
    const answer = pendingAnswer();
    const { api, el } = await mounted({
      putPrinterOnEveryStation: vi.fn().mockReturnValue(answer.promise),
    });
    await openFor(el);
    await confirm(el);
    expect(confirmOf(el).loading).toBe(true);
    expect(dialogOf(el).dismissible).toBe(false);
    await confirm(el);
    q(el, sel("every-station-cancel"))!.click();
    await flush(el);
    expect(api.putPrinterOnEveryStation).toHaveBeenCalledOnce();
    expect(dialogOf(el).open).toBe(true);

    answer.resolve();
    await flush(el);
    expect(dialogOf(el).open).toBe(false);
  });

  it("is disabled for an inactive printer, and pressing it opens nothing", async () => {
    const { api, el } = await mounted();
    expect(q(el, sel("every-station-p2"))!.hasAttribute("disabled")).toBe(true);
    await openFor(el, "p2");
    expect(dialogOf(el).open).toBe(false);
    expect(api.putPrinterOnEveryStation).not.toHaveBeenCalled();
  });

  it("is not offered on an A4 printer's row", async () => {
    const { el } = await mounted({
      listPagePrinters: vi.fn().mockResolvedValue([
        {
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
        },
      ] satisfies PagePrinterRow[]),
    });
    expect(q(el, sel("delete-page-printer-pp1"))).not.toBeNull();
    expect(q(el, sel("every-station-pp1"))).toBeNull();
  });

  it("closes and says why when the printer leaves the live list", async () => {
    const { api, el, liveData } = await mounted();
    await openFor(el);
    await listChanges(api, liveData, el, [bar]);
    expect(api.putPrinterOnEveryStation).not.toHaveBeenCalled();
    expect(noticeOf(el)).toBeNull();
    expect(listRefusal(el)?.message).toBe(codeMessage("printer.not_found"));
    expect(q(el, sel("every-station-p1"))).toBeNull();
  });

  it("closes when the printer goes inactive in the live list", async () => {
    const { api, el, liveData } = await mounted();
    await openFor(el);
    await listChanges(api, liveData, el, [{ ...printers[0]!, active: false }, bar]);
    expect(q(el, sel("every-station-p1"))!.hasAttribute("disabled")).toBe(true);

    vi.mocked(api.listPrinters).mockResolvedValue([printers[0]!, bar]);
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() =>
      expect(q(el, sel("every-station-p1"))!.hasAttribute("disabled")).toBe(false),
    );
    await flush(el);
    expect(dialogOf(el).open).toBe(false);
  });

  it("stays closed when the printer comes back before the browser reports the close", async () => {
    const { api, el, liveData } = await mounted();
    await openFor(el);
    let answerInactive!: (rows: Printer[]) => void;
    let answerActive!: (rows: Printer[]) => void;
    const reads = vi.mocked(api.listPrinters).mock.calls.length;
    vi.mocked(api.listPrinters)
      .mockReturnValueOnce(
        new Promise<Printer[]>((resolve) => {
          answerInactive = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise<Printer[]>((resolve) => {
          answerActive = resolve;
        }),
      );
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(reads + 1));
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    let closeReports = 0;
    dialogOf(el).addEventListener("wt-close", () => closeReports++);

    answerInactive([{ ...printers[0]!, active: false }, bar]);
    for (let turn = 0; turn < 100 && dialogOf(el).open; turn++) await Promise.resolve();
    await dialogOf(el).updateComplete;
    expect(dialogOf(el).open).toBe(false);
    // The browser's close report is a task away, and everything up to here ran without yielding one.
    expect(closeReports).toBe(0);

    answerActive([printers[0]!, bar]);
    await flush(el);
    expect(q(el, sel("every-station-p1"))!.hasAttribute("disabled")).toBe(false);
    expect(q(el, "p.error")).toBeNull();
    expect(dialogOf(el).open).toBe(false);
  });

  it("ignores the answer for a printer whose dialog has since closed", async () => {
    const answer = pendingAnswer();
    const { api, el, liveData } = await mounted({
      putPrinterOnEveryStation: vi
        .fn()
        .mockReturnValueOnce(answer.promise)
        .mockResolvedValue(undefined),
    });
    await openFor(el);
    await confirm(el);
    await listChanges(api, liveData, el, [bar]);
    await openFor(el, "p5");
    expect(confirmOf(el).loading).toBe(false);

    answer.reject({ code: "connection.failed" });
    await flush(el);
    expect(dialogOf(el).open).toBe(true);
    expect(await dialogMessageOf(dialogOf(el))).toBe("");
    expect(noticeOf(el)).toBeNull();
  });
});

describe("the printers and print agents tables' row click", () => {
  const viewport: [number, number] = [window.innerWidth, window.innerHeight];
  beforeEach(async () => {
    await page.viewport(1280, 800);
  });
  afterEach(async () => {
    await page.viewport(...viewport);
  });
  async function mountOn(tab: "printers" | "agents", api = stubApi()) {
    history.replaceState(null, "", `/printers/view/${tab}`);
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    const table = q(el, `[data-test=${tab}-table]`)!;
    return { el, table, api };
  }
  function rowParts(table: HTMLElement, key: string) {
    const cell = table.shadowRoot!.querySelector<HTMLElement>(
      `tbody tr[data-row-key="${key}"] td:nth-child(2)`,
    )!;
    return rowBlankSpot(cell, (box) => ({ x: box.width - 6, y: 2 }));
  }
  function keepFocusOnClick(table: HTMLElement) {
    // Pointer activation can leave focus away from the row, so native dialog focus return can miss it.
    table.shadowRoot!.addEventListener("mousedown", (event) => event.preventDefault(), {
      capture: true,
    });
  }
  async function openRowMenuItem(el: PrintersScreen, item: string) {
    const action = q(el, `[data-test=${item}]`)!;
    action.closest("dashboard-row-actions")!.shadowRoot!.querySelector("button")!.click();
    await flush(el);
    action.click();
    await flush(el);
  }

  it("opens a printer's details from a later cell's blank space", async () => {
    const { el, table } = await mountOn("printers");
    const { button, click } = await rowParts(table, "receipt:p1");
    expect(button.getAttribute("aria-label")).toBe(`${t("printers.open")}: Kitchen`);
    const write = vi.spyOn(history, "pushState");
    onTestFinished(() => write.mockRestore());
    await click();
    await flush(el);
    expect(detailsOpen(el)).toBe(true);
    expect(location.pathname).toBe("/printers/view/printers/printer/p1");
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("leaves a printer's Print test page to print only", async () => {
    const { el, table, api } = await mountOn(
      "printers",
      stubApi({ printTestPage: vi.fn().mockResolvedValue({ jobId: "j9" }) }),
    );
    await rowParts(table, "receipt:p1");
    await openRowMenuItem(el, "print-test-page-p1");
    await vi.waitFor(() => expect(api.printTestPage).toHaveBeenCalledTimes(1));
    expect(detailsOpen(el)).toBe(false);
    expect(location.pathname).toBe("/printers/view/printers");
  });

  it("hands focus back to the printer row link when the details close, even if the click did not focus it", async () => {
    const { el, table } = await mountOn("printers");
    const { button, click } = await rowParts(table, "receipt:p1");
    keepFocusOnClick(table);
    await click();
    await flush(el);
    expect(detailsOpen(el)).toBe(true);
    expect(table.shadowRoot!.activeElement).not.toBe(button);
    await closeDetails(el);
    expect(table.shadowRoot!.activeElement).toBe(button);
  });

  it("opens a print agent's Edit dialog from a later cell's blank space", async () => {
    const { el, table } = await mountOn("agents");
    const { button, click } = await rowParts(table, "a1");
    expect(button.getAttribute("aria-label")).toBe(`${t("action.edit")}: Kitchen agent`);
    await click();
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("[data-test=edit-agent-modal]")).toHaveLength(1);
    expect(q(el, "[data-test=delete-agent-modal]")).toBeNull();
  });

  it("leaves a print agent's Delete to open only the delete question", async () => {
    const { el, table } = await mountOn("agents");
    await rowParts(table, "a1");
    await openRowMenuItem(el, "revoke-agent-a1");
    expect(q(el, "[data-test=delete-agent-modal]")).not.toBeNull();
    expect(q(el, "[data-test=edit-agent-modal]")).toBeNull();
  });

  it("returns focus to the clicked agent row link when Edit closes, even when the click did not focus it", async () => {
    const { el, table } = await mountOn("agents");
    const { button: link, click } = await rowParts(table, "a1");
    keepFocusOnClick(table);
    await click();
    await flush(el);
    expect(q(el, "[data-test=edit-agent-modal]")).not.toBeNull();
    expect(table.shadowRoot!.activeElement).not.toBe(link);
    await clickAndAwaitClose(el, "edit-agent-modal", "cancel-edit-agent");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-agent-modal]")).toBeNull());
    await flush(el);
    expect(table.shadowRoot!.activeElement).toBe(link);
  });
});
