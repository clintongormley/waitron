import { EMPTY_REQUIRED } from "@waitron/ui";
import { navigationGuardFor } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  cleanupWidgets,
  mountWidget,
  openDetailsEdit,
  saveDetailsEdit,
  cancelDetailsEdit,
  detailsEditButton,
  readPanels,
} from "../widgets/test-helpers.js";
import { tableSearchInput } from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type {
  DiscoveredPrinter,
  Printer,
  PrinterProfileOffer,
  PrinterStationName,
} from "../api/printing-api.js";
import { PrintersScreen } from "./printers-screen.js";
import { LiveData } from "@waitron/dashboard-kit";
import {
  mountSharedPrinter,
  questionOf,
  choosePrinter,
  pinPrinterDay,
  showWideTables,
  showOptionalPrinterColumns,
  agents,
  pageRow,
  printers,
  discovered,
  jobs,
  printerProfiles,
  stubApi,
  flush,
  expectFramed,
  q,
  panelWords,
  retryIn,
  unreachable,
  printerRowLink,
  pressCloseDetails,
  detailsHeading,
  clickAndAwaitClose,
  text,
  timeSentence,
  timeWords,
  selectTab,
  openPrinterDetails,
  openPrinter,
  openCalibration,
  openDiscovery,
  addDiscovered,
  typeField,
  bottomOf,
  detailsBottom,
  footerOf,
  topAlertOf,
  errorOf,
  isDisabled,
  inputFocused,
  toggleSwitch,
  openMeasurement,
  chooseOption,
  closeDetails,
  detailsOpen,
  selectedTab,
  checkBrowserClick,
  usedByStations,
} from "../testing/printers-screen.js";

beforeAll(() => page.viewport(1280, 900));

describe("printers-screen", () => {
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

    // p2 is cloud_poll: host/port/localKey are empty, pollId is "poll-1".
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

it("lists every printer without on/off controls", async () => {
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api: stubApi() });
  await flush(el);
  await selectTab(el, "printers");
  for (const id of ["p1", "p2", "p3"])
    expect(q(el, `[data-test="printer-row-${id}"]`)).not.toBeNull();
  expect(
    q(el, '[data-test="printer-row-p2"]')!.closest("tr")!.querySelector('[part~="job-status"]')
      ?.parentElement?.textContent,
  ).toContain(t("printers.list_unused"));
  expect(q(el, '[data-test^="deactivate-printer-"]')).toBeNull();
  expect(q(el, '[data-test^="printer-add-again-"]')).toBeNull();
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

it("keeps a deleted printer available when adding it again fails", async () => {
  const stored = printers[2]!;
  const device: DiscoveredPrinter = {
    ...discovered[1]!,
    alreadyRegistered: false,
    printerId: null,
    retainedName: stored.name,
  };
  const api = stubApi({
    listPrinters: vi.fn().mockResolvedValue(printers.filter(({ id }) => id !== stored.id)),
    listDiscoveredPrinters: vi.fn().mockResolvedValue([device]),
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
  expect(await bottomOf(el, footerOf("name-printer-modal"))).toBe(codeMessage("printer.not_found"));
  expect(topAlertOf(el, "name-printer-modal")).toBeNull();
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
  expect(summary?.textContent).toContain("Hay 3 trabajos en espera.");
  expect(summary?.querySelector("[data-test=see-waiting-print-jobs]")?.textContent?.trim()).toBe(
    "Hay 3 trabajos en espera.",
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
