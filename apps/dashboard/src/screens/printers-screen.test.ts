import { setHelpMode, type WtFormActions } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  cleanupWidgets,
  dialogClosed,
  mountWidget,
  openDetailsEdit,
  cancelDetailsEdit,
  detailsEditButton,
  readPanels,
} from "../widgets/test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { TEXT_130_SHEET } from "@waitron/ui/test/venue-theme-fixture.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { DiscoveredPrinter, PrintAgentRow } from "../api/printing-api.js";
import type { JoinRequestRow } from "../api/devices-api.js";
import {
  AGENT_SCAN_LISTEN_MS,
  PrintersScreen,
  SCAN_LISTEN_MS,
  SCAN_POLL_MS,
} from "./printers-screen.js";
import { LiveData } from "@waitron/dashboard-kit";
import {
  mountSharedPrinter,
  pinPrinterDay,
  showWideTables,
  showOptionalPrinterColumns,
  agents,
  activeBarAgent,
  pageRow,
  printers,
  discovered,
  discoveredRegisteredNetwork,
  jobs,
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
  retryIn,
  unreachable,
  printerRowLink,
  pressCloseDetails,
  clickAndAwaitClose,
  text,
  timeSentence,
  timeWords,
  selectTab,
  openDiscovery,
  typeField,
  bottomOf,
  footerOf,
  topAlertOf,
  closeDetails,
} from "../testing/printers-screen.js";

beforeAll(() => page.viewport(1280, 900));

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
