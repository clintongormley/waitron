import { WtCombobox } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import {
  beforeAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
  type Mock,
} from "vitest";
import {
  streamsOver,
  cleanupWidgets,
  mountWidget,
  openDetailsEdit,
  readPanels,
} from "../widgets/test-helpers.js";
import {
  chooseOptions,
  expectRowMenusOnScreen,
  loadPhoneFont,
  PHONE_FONT,
  rowBlankSpot,
  tableSearchInput,
} from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { es } from "../i18n/strings.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { guideHref } from "../help-guide.js";
import { jobStatusName } from "../i18n/domain.js";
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
import { PrintersScreen, SCAN_LISTEN_MS, SCAN_POLL_MS } from "./printers-screen.js";
import { LiveData } from "@waitron/dashboard-kit";
import {
  pinPrinterDay,
  showWideTables,
  showOptionalPrinterColumns,
  agents,
  pageRow,
  printers,
  discovered,
  discoveredRegisteredNetwork,
  jobs,
  printerProfiles,
  REAL_NUMBER,
  stubApi,
  flush,
  q,
  panelWords,
  tablePanel,
  tabPanel,
  retryIn,
  unreachable,
  tableUnreachable,
  printerRowLink,
  detailsHeading,
  clickAndAwaitClose,
  text,
  timesShown,
  timeSentence,
  selectTab,
  openPrinterDetails,
  openPrinter,
  openCalibration,
  openDiscovery,
  addDiscovered,
  typeField,
  previewDialog,
  closeDetails,
  detailsOpen,
} from "../testing/printers-screen.js";

beforeAll(() => page.viewport(1280, 900));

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
