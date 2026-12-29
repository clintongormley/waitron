import { type WtButton } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dialogClosed,
  dialogMessageOf,
  mountWidget,
  openDetailsEdit,
  cancelDetailsEdit,
  readPanels,
} from "../widgets/test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type {
  DiscoveredPrinter,
  PagePrinterRow,
  PrintJobRow,
  Printer,
} from "../api/printing-api.js";
import { PrintersScreen } from "./printers-screen.js";
import { LiveData } from "@waitron/dashboard-kit";
import { type DeleteImpact } from "@waitron/shared";
import {
  mountSharedPrinter,
  questionOf,
  showWideTables,
  printers,
  discovered,
  stubApi,
  flush,
  q,
  panelWords,
  tabPanel,
  unreachable,
  clickAndAwaitClose,
  text,
  listRefusal,
  selectTab,
  openPrinterDetails,
  openPrinter,
  openDiscovery,
  addDiscovered,
  typeField,
} from "../testing/printers-screen.js";

beforeAll(() => page.viewport(1280, 900));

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
