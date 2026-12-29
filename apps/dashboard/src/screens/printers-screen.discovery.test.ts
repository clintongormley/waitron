import { EMPTY_REQUIRED } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { beforeAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  dialogClosed,
  mountWidget,
  openDetailsEdit,
  saveDetailsEdit,
  cancelDetailsEdit,
  detailsEditButton,
  readPanels,
} from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { DiscoveredPrinter, PrintAgentRow } from "../api/printing-api.js";
import { PrintersScreen, SCAN_LISTEN_MS, SCAN_POLL_MS } from "./printers-screen.js";
import { LiveData } from "@waitron/dashboard-kit";
import {
  mountSharedPrinter,
  questionOf,
  choosePrinter,
  showWideTables,
  showOptionalPrinterColumns,
  agents,
  printers,
  discovered,
  discoveredNetwork,
  discoveredRegisteredNetwork,
  stubApi,
  flush,
  q,
  panelWords,
  unreachable,
  clickAndAwaitClose,
  text,
  timesShown,
  timeSentence,
  openPrinterDetails,
  openPrinter,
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
} from "../testing/printers-screen.js";

beforeAll(() => page.viewport(1280, 900));

describe("printers-screen", () => {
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
