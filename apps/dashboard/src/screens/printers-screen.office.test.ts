import { EMPTY_REQUIRED } from "@waitron/ui";
import { type WtFormActions, WtCombobox } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { beforeAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanupWidgets, mountWidget, readPanels } from "../widgets/test-helpers.js";
import {
  chooseOption as pickOption,
  chooseOptions,
  formMessageOf,
} from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { en, es, type StringKey } from "../i18n/strings.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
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
  VenuePrintersView,
} from "../api/printing-api.js";
import { PrintersScreen, SCAN_POLL_MS } from "./printers-screen.js";
import { LiveData } from "@waitron/dashboard-kit";
import { type DeleteImpact } from "@waitron/shared";
import {
  mountSharedPrinter,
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
  stubApi,
  flush,
  deepQuery,
  q,
  panelWords,
  tablePanel,
  tabPanel,
  retryIn,
  unreachable,
  printerRowLink,
  pressCloseDetails,
  detailsHeading,
  clickAndAwaitClose,
  text,
  discoveredRefusal,
  listRefusal,
  timesShown,
  timeSentence,
  selectTab,
  openPrinterDetails,
  openDiscovery,
  typeField,
  checkPrinterAddress,
  closeAfterAddressCheck,
  bottomOf,
  footerOf,
  isDisabled,
  inputFocused,
  closeDetails,
  checkBrowserClick,
  usedByStations,
} from "../testing/printers-screen.js";

beforeAll(() => page.viewport(1280, 900));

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
      ends: [{ key: "print_jobs", count: 2, targets: [] }],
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
      t("printers.delete_jobs").replace("{count}", "2"),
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
      expect(getComputedStyle(note).paddingInlineStart).toBe("0px");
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
