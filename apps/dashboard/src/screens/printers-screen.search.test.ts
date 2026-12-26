import { deep } from "../testing/department-receipt-app-fixture.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { navigationGuardFor, type WtInput } from "@waitron/ui";
import type { PrintJobRow } from "../api/printing-api.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { basquePrinters } from "../i18n/strings/printers-eu.js";
import { galicianPrinters } from "../i18n/strings/printers-gl.js";
import { cleanupWidgets, readPanels } from "../widgets/test-helpers.js";
import {
  kitchenAgent,
  mountPrinterApp,
  officePrinter,
  printerScreen,
  receiptPrinter,
} from "../testing/printer-settings-fixture.js";
import { printerSettingFields } from "../printer-setting-search.js";
const viewport: [number, number] = [window.innerWidth, window.innerHeight];
beforeEach(async () => {
  await page.viewport(1280, 800);
});
afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  vi.restoreAllMocks();
  await page.viewport(...viewport);
});
const queuedJob: PrintJobRow = {
  id: "j1",
  printerId: "p1",
  printerName: "Kitchen",
  status: "failed",
  canResend: true,
  attempts: 1,
  lastError: "printer offline",
  createdAt: "2026-12-05T11:00:00.000Z",
  deliveredAt: null,
  reprintRule: "own",
  reprintPrinterIds: [],
  stuck: false,
};
const path = (id: string, editor = "edit", step?: string) =>
  `/printers/view/printers/printer/${id}/editor/${editor}${step ? `/step/${step}` : ""}`;

it.each([
  ["gl-ES", galicianPrinters["printers.jobs_title"]],
  ["eu-ES", basquePrinters["printers.jobs_title"]],
] as const)("names the print queue in %s", async (locale, title) => {
  await mountPrinterApp({ path: "/printers/view/queue" });
  setLocale(locale);
  const queue = page.getByRole("tab", {
    name: title,
    exact: true,
  });
  await expect.element(queue).toHaveAttribute("aria-selected", "true");
});

it.each([
  ["gl-ES", galicianPrinters],
  ["eu-ES", basquePrinters],
] as const)("explains the first printer calibration step in %s", async (locale, words) => {
  const { app } = await mountPrinterApp({ path: path("p1", "calibrate", "1") });
  setLocale(locale);
  const heading = words["printers.calibrate_named"].replace("{name}", "Kitchen");
  const description = words["printers.calibration_progress"]
    .replace("{step}", "1")
    .replace("{name}", words["printers.calibration_layout"]);
  await expect.element(page.getByRole("dialog", { name: heading, exact: true })).toBeVisible();
  expect(
    printerScreen(app)
      .shadowRoot!.querySelector("[data-test=edit-printer-modal]")
      ?.getAttribute("description"),
  ).toBe(description);
});

it("names the printer editor in the Basque preview", async () => {
  await mountPrinterApp({ path: path("p1") });
  setLocale("eu-ES");
  await expect
    .element(
      page.getByRole("dialog", { name: basquePrinters["printers.edit_printer"], exact: true }),
    )
    .toBeVisible();
});

it.each(["en-GB", "es-ES"])(
  "declarations equal mounted controls and labels in %s",
  async (locale) => {
    for (const [transport, portable] of [
      ["network_tcp", false],
      ["network_tcp", true],
      ["usb", false],
      ["a4", false],
    ] as const) {
      const id = transport === "a4" ? "pp1" : "p1";
      const { app } = await mountPrinterApp({
        locale,
        path: path(id),
        printers: [
          {
            ...receiptPrinter,
            hasCashDrawer: !portable,
            portable,
            transport: transport === "a4" ? "network_tcp" : transport,
          },
        ],
        pagePrinters: [officePrinter],
        respond: (url) =>
          url.endsWith("/test-drawer")
            ? Promise.resolve(new Response(JSON.stringify({ jobId: "drawer-test" })))
            : undefined,
      });
      const screen = printerScreen(app);
      await expect
        .poll(() => screen.shadowRoot!.querySelector("[name=printer-detail-name]"))
        .toBeTruthy();
      const actual = new Set<string>();
      const collect = (editor: string) => {
        for (const field of screen.shadowRoot!.querySelectorAll<HTMLElement & { label: string }>(
          "[name]",
        )) {
          const name = field.getAttribute("name")!;
          if (!name.startsWith("printer-") || name === "printer-drawer-result") continue;
          if (
            editor === "calibrate" &&
            actual.has(JSON.stringify([name, field.label, "edit", undefined]))
          )
            continue;
          const step = field
            .closest("[data-test^=calibration-step-]")
            ?.getAttribute("data-test")
            ?.slice(-1);
          actual.add(JSON.stringify([name, field.label, editor, step ? Number(step) : undefined]));
        }
      };
      collect("edit");
      if (transport !== "a4") {
        await navigationGuardFor(window)!.write(path(id, "calibrate", "measure") + "?keep=yes");
        await expect
          .poll(
            () =>
              screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
                "[data-test=calibration-measurement]",
              )?.open,
          )
          .toBe(true);
        expect(location.pathname).toBe(path(id, "calibrate", "1"));
        expect(location.search).toBe("?keep=yes");
        collect("calibrate");
      }
      const fields = printerSettingFields;
      const declared = fields
        .filter(({ rows }) => {
          if (transport === "a4") return rows === "all";
          if (rows === "network") return transport === "network_tcp";
          if (rows === "portable") return portable;
          if (rows === "fixed") return !portable;
          return true;
        })
        .map(
          (f: { name: string; labelKey: Parameters<typeof t>[0]; editor: string; step?: number }) =>
            JSON.stringify([f.name, t(f.labelKey), f.editor, f.step]),
        );
      expect(new Set(declared)).toEqual(actual);
      expect(declared).toHaveLength(new Set(declared).size);
      cleanupWidgets();
    }
  },
);
it("restores targets after delayed lists, Back/Forward and remount; closes and saves clean their addresses", async () => {
  let release!: (response: Response) => void;
  const { app } = await mountPrinterApp({
    path: path("p1") + "?keep=yes",
    respond: (url) =>
      url === "/management-api/printers"
        ? new Promise<Response>((r) => {
            release = r;
          })
        : undefined,
  });
  const screen = printerScreen(app);
  expect(screen.shadowRoot!.querySelector("[name=printer-detail-name]")).toBeNull();
  await expect.poll(() => release).toBeTypeOf("function");
  release(new Response(JSON.stringify([receiptPrinter])));
  await expect
    .poll(() => screen.shadowRoot!.querySelector("[name=printer-detail-name]"))
    .toBeTruthy();
  await navigationGuardFor(window)!.write(path("p1", "calibrate", "3") + "?keep=yes");
  await expect
    .poll(() =>
      screen.shadowRoot!.querySelector("[data-test=calibration-step-3]")?.hasAttribute("hidden"),
    )
    .toBe(false);
  expect(screen.shadowRoot!.querySelector("[name=printer-detail-name]")).toBeNull();
  history.back();
  await expect
    .poll(() => screen.shadowRoot!.querySelector("[name=printer-detail-name]"))
    .toBeTruthy();
  expect(screen.shadowRoot!.querySelector("[data-test=edit-printer-modal]")).toBeNull();
  history.forward();
  await expect
    .poll(() =>
      screen.shadowRoot!.querySelector("[data-test=calibration-step-3]")?.hasAttribute("hidden"),
    )
    .toBe(false);
  await userEvent.click(
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-edit-printer]")!,
  );
  await expect.poll(() => location.pathname).toBe("/printers/view/printers/printer/p1");
  expect(location.search).toBe("?keep=yes");
  cleanupWidgets();
  const fresh = await mountPrinterApp({ path: path("pp1"), pagePrinters: [officePrinter] });
  const name = () =>
    printerScreen(fresh.app).shadowRoot!.querySelector<WtInput>("[name=printer-detail-name]");
  await expect.poll(name).toBeTruthy();
  name()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Front office" } }));
  await userEvent.click(
    printerScreen(fresh.app).shadowRoot!.querySelector<HTMLElement>(
      "[data-test=save-printer-details]",
    )!,
  );
  await expect.poll(() => location.pathname).toBe("/printers/view/printers/printer/pp1");
  expect(name()).toBeNull();
});
it.each([
  ["pp1", "calibrate", "1"],
  ["p1", "edit", "3"],
  ["p1", "calibrate", "9"],
  ["p1", "unknown", undefined],
])("refuses unavailable target %s/%s/%s with Close", async (id, editor, step) => {
  const { app } = await mountPrinterApp({
    path: path(id!, editor!, step),
    pagePrinters: [officePrinter],
  });
  const screen = printerScreen(app);
  await expect
    .poll(
      async () =>
        (
          await formMessageOf(
            screen
              .shadowRoot!.querySelector("[data-test=printer-details-close]")!
              .closest("wt-form-actions")!,
          )
        )?.textContent,
    )
    .toContain(t("printers.setting_unavailable"));
  expect(
    screen.shadowRoot!.querySelector("[name=printer-detail-name], [name=printer-ruler-number]"),
  ).toBeNull();
  await userEvent.click(
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=printer-details-close]")!,
  );
  await expect.poll(() => location.pathname).toBe("/printers/view/printers");
});
it.each([[[]], [[{ ...kitchenAgent, active: false }]]])(
  "returns an unavailable agent address to the Agents list (%j)",
  async (agents) => {
    const { app } = await mountPrinterApp({
      path: "/printers/view/agents/agent/a1?keep=yes",
      respond: (url) =>
        url === "/management-api/print-agents" ? Promise.resolve(Response.json(agents)) : undefined,
    });
    const root = printerScreen(app).shadowRoot!;
    const refusal = () =>
      root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        '#agents-table wt-banner[variant="floating-dismissible"]',
      );
    await expect.poll(() => refusal()?.message).toBe("This print agent is no longer available.");
    expect(location.pathname).toBe("/printers/view/agents");
    expect(location.search).toBe("?keep=yes");
    expect(root.querySelector("[data-test=edit-agent-modal]")).toBeNull();
    await userEvent.click(root.querySelector<HTMLElement>('[data-test="open-add-agent"]')!);
    await expect.poll(refusal).toBeNull();
  },
);

it("warns about queued jobs before adding a saved print agent again in Basque", async () => {
  const { app } = await mountPrinterApp({
    path: "/printers/view/agents",
    respond: (url) =>
      url === "/management-api/print-agents"
        ? Promise.resolve(Response.json([{ ...kitchenAgent, active: false }]))
        : undefined,
  });
  setLocale("eu-ES");
  const root = printerScreen(app).shadowRoot!;
  await userEvent.click(root.querySelector<HTMLElement>('[data-test="open-add-agent"]')!);
  const warning = () => deep(document.body, "[data-test=retained-agents] p");
  await expect.poll(warning).not.toBeNull();
  expect(warning()!.textContent).toBe(basquePrinters["printers.add_agent_retained_hint"]);
});

it("keeps the agent address for Retry when its list read fails", async () => {
  let unavailable = true;
  const target = "/printers/view/agents/agent/a1";
  const { app } = await mountPrinterApp({
    path: target,
    respond: (url) =>
      url === "/management-api/print-agents"
        ? Promise.resolve(
            unavailable
              ? Response.json({ code: "connection.failed" }, { status: 500 })
              : Response.json([kitchenAgent]),
          )
        : undefined,
  });
  const root = printerScreen(app).shadowRoot!;
  const readError = () =>
    root
      .querySelector("#agents-table")
      ?.shadowRoot?.querySelector<HTMLElement>("[data-first-read-failed]");
  await expect.poll(readError).toBeTruthy();
  expect(root.querySelector(".error[role=alert]")).toBeNull();
  expect(location.pathname).toBe(target);
  expect(root.querySelector("[data-test=edit-agent-modal]")).toBeNull();

  unavailable = false;
  await userEvent.click(readError()!.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await expect
    .poll(() => root.querySelector<WtInput>("[data-test=edit-agent-name]")?.value)
    .toBe("Kitchen box");
});

async function mountAgentsWithFailingRefresh() {
  let refuseRefresh = false;
  const { app, api } = await mountPrinterApp({
    path: "/printers/view/agents",
    respond: (url) =>
      url === "/management-api/print-agents"
        ? Promise.resolve(
            refuseRefresh
              ? Response.json({ code: "connection.failed" }, { status: 500 })
              : Response.json([kitchenAgent]),
          )
        : undefined,
  });
  const screen = printerScreen(app);
  const root = screen.shadowRoot!;
  const row = () =>
    root.querySelector("#agents-table")?.shadowRoot?.querySelector<HTMLElement>("a.row-activate");
  await expect.poll(row).toBeTruthy();
  return {
    screen,
    row: row()!,
    name: () => root.querySelector<WtInput>("[data-test=edit-agent-name]"),
    async failRefresh() {
      refuseRefresh = true;
      api.liveData.invalidate([{ type: "print_agents", id: "a1" }]);
      await api.liveData.refresh();
      await expect.poll(() => readPanels(root).length, { message: "the failed read" }).toBe(1);
    },
  };
}

it("opens a listed agent immediately when its list refresh has failed", async () => {
  const { row, name, failRefresh } = await mountAgentsWithFailingRefresh();
  await failRefresh();

  await userEvent.click(row);
  expect(location.pathname).toBe("/printers/view/agents/agent/a1");
  await expect.poll(() => name()?.value).toBe("Kitchen box");
});

it("keeps the Forward address and leaves the agent editor closed while the read is failing", async () => {
  const { screen, row, name, failRefresh } = await mountAgentsWithFailingRefresh();
  await userEvent.click(row);
  await expect.poll(() => name()?.value).toBe("Kitchen box");
  history.back();
  await expect.poll(name).toBeNull();
  await failRefresh();

  history.forward();
  await expect.poll(() => location.pathname).toBe("/printers/view/agents/agent/a1");
  await screen.updateComplete;
  expect(name()).toBeNull();
});

it("retains unsaved agent typing when the saved row is refreshed", async () => {
  let deliveredName = "Kitchen box";
  const { app, api } = await mountPrinterApp({
    path: "/printers/view/agents/agent/a1",
    respond: (url) =>
      url === "/management-api/print-agents"
        ? Promise.resolve(Response.json([{ ...kitchenAgent, name: deliveredName }]))
        : undefined,
  });
  const root = printerScreen(app).shadowRoot!;
  const name = () => root.querySelector<WtInput>("[data-test=edit-agent-name]");
  await expect.poll(() => name()?.value).toBe("Kitchen box");
  name()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "My draft" } }));
  deliveredName = "Another manager's name";
  api.liveData.invalidate([{ type: "print_agents", id: "a1" }]);
  await api.liveData.refresh();
  await expect
    .poll(
      () =>
        root.querySelector("#agents-table")?.shadowRoot?.querySelector("[data-test=agent-name-a1]")
          ?.textContent,
    )
    .toBe(deliveredName);
  expect(name()?.value).toBe("My draft");
});
it("step changes and live reads retain calibration edits; a guarded target change asks Keep/Discard", async () => {
  const { app, api } = await mountPrinterApp({ path: path("p1", "calibrate", "1") });
  const screen = printerScreen(app);
  const qr = () =>
    screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=printer-qr-square]",
    );
  await expect.poll(qr).toBeTruthy();
  qr()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "203dpi" } }));
  const replaced = vi.spyOn(history, "replaceState");
  await userEvent.click(
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=calibration-next]")!,
  );
  await expect.poll(() => location.pathname).toBe(path("p1", "calibrate", "2"));
  expect(replaced).toHaveBeenCalled();
  await userEvent.click(
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=calibration-back]")!,
  );
  expect(location.pathname).toBe(path("p1", "calibrate", "1"));
  expect(qr()!.value).toBe("203dpi");
  await userEvent.click(
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=calibration-next]")!,
  );
  api.liveData.invalidate([{ type: "printers", id: "p1" }]);
  await api.liveData.refresh();
  expect(qr()!.value).toBe("203dpi");
  const navigate = () => navigationGuardFor(window)!.write(path("p1", "calibrate", "3"));
  let pending = navigate();
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await pending;
  expect(location.pathname).toBe(path("p1", "calibrate", "2"));
  expect(qr()!.value).toBe("203dpi");
  pending = navigate();
  await expect.poll(() => question.open).toBe(true);
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await pending;
  await expect
    .poll(() =>
      screen.shadowRoot!.querySelector("[data-test=calibration-step-3]")?.hasAttribute("hidden"),
    )
    .toBe(false);
  expect(qr()!.value).toBe("180dpi");
});

it.each(["edit-cancel", "calibration-save", "calibration-escape"] as const)(
  "%s clears only editor words on completion",
  async (completion) => {
    const edit = completion === "edit-cancel";
    const { app } = await mountPrinterApp({
      path: path("p1", edit ? "edit" : "calibrate", edit ? undefined : "3") + "?keep=yes",
    });
    const screen = printerScreen(app);
    await expect
      .poll(() =>
        screen.shadowRoot!.querySelector(
          edit ? "[name=printer-detail-name]" : "[name=printer-portable]",
        ),
      )
      .toBeTruthy();
    if (completion === "calibration-save") {
      screen
        .shadowRoot!.querySelector("[name=printer-portable]")!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "yes" } }));
      await userEvent.click(
        screen.shadowRoot!.querySelector<HTMLElement>("[data-test=save-printer-p1]")!,
      );
    } else if (completion === "calibration-escape") await userEvent.keyboard("{Escape}");
    else
      await userEvent.click(
        screen.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-printer-details]")!,
      );
    await expect.poll(() => location.pathname).toBe("/printers/view/printers/printer/p1");
    expect(location.search).toBe("?keep=yes");
    expect(
      screen.shadowRoot!.querySelector("[name=printer-detail-name], [name=printer-ruler-number]"),
    ).toBeNull();
  },
);

it.each(["printers", "queue"])(
  "a missing saved printer shows the refusal above the %s rows",
  async (view) => {
    const { app } = await mountPrinterApp({ path: `/printers/view/${view}/printer/missing` });
    const root = printerScreen(app).shadowRoot!;
    const table = view === "printers" ? "#printers-table" : '[data-test="jobs-table"]';
    const refusal = () =>
      root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        `${table} wt-banner[variant="floating-dismissible"]`,
      );
    await expect.poll(() => refusal()?.message).toBe("This printer is no longer available.");
    expect(location.pathname).toBe(`/printers/view/${view}`);
    expect(root.querySelector("[data-test=printer-details-modal]")).toHaveProperty("open", false);
    expect(root.querySelector("[data-test=printer-setting-unavailable]")).toBeNull();
    if (view === "printers") {
      await navigationGuardFor(window)!.write("/printers/view/printers/printer/p1");
      const details = root.querySelector<HTMLElementTagNameMap["wt-modal"]>(
        "[data-test=printer-details-modal]",
      )!;
      await expect.poll(() => details.open).toBe(true);
      await details.requestClose("cancel");
    } else {
      refusal()!.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    }
    await expect.poll(refusal).toBeNull();
  },
);

it.each([
  { rows: "with no rows read", kept: false, width: 1280 },
  { rows: "with rows kept", kept: true, width: 1280 },
  { rows: "with rows kept on a phone", kept: true, width: 390 },
])(
  "keeps the saved printer refusal and Try again together when the print queue read fails, $rows",
  async ({ kept, width }) => {
    await page.viewport(width, 800);
    let failing = !kept;
    const { app, api } = await mountPrinterApp({
      path: "/printers/view/queue/printer/missing",
      respond: (url) =>
        url === "/management-api/print-jobs?moveOffers=1"
          ? Promise.resolve(
              failing
                ? Response.json({ code: "connection.failed" }, { status: 503 })
                : Response.json({ jobs: [queuedJob], moveOffers: [] }),
            )
          : undefined,
    });
    const root = printerScreen(app).shadowRoot!;
    const table = () => root.querySelector<HTMLElement>('[data-test="jobs-table"]');
    const refusal = () =>
      table()?.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      );
    const panel = () =>
      (kept
        ? root.querySelector("[slot=queue] [data-test=printer-refresh-error]")
        : table()?.shadowRoot
      )?.querySelector<HTMLElement>("[data-first-read-failed]") ?? null;
    await expect.poll(() => refusal()?.message).toBe("This printer is no longer available.");
    if (kept) {
      failing = true;
      await api.liveData.refresh();
    }
    await expect.poll(panel).not.toBeNull();
    expect(readPanels(root)).toEqual([panel()]);
    expect(refusal()?.message).toBe("This printer is no longer available.");
    expect(table()!.shadowRoot!.querySelectorAll("tbody tr").length > 0).toBe(kept);
    await expect.element(page.getByRole("button", { name: "Try again" })).toBeVisible();

    const refused = refusal()!.shadowRoot!.querySelector(".bar.panel")!.getBoundingClientRect();
    const failed = panel()!.getBoundingClientRect();
    expect(refused.height).toBeGreaterThan(0);
    expect(failed.height).toBeGreaterThan(0);
    if (kept) {
      const top = table()!.getBoundingClientRect().top;
      expect(failed.bottom).toBeLessThanOrEqual(top);
      expect(refused.top).toBeGreaterThanOrEqual(top);
      expect(getComputedStyle(table()!.shadowRoot!.querySelector("tbody")!).opacity).toBe("1");
    } else expect(refused.top).toBeGreaterThanOrEqual(failed.bottom);
    expect(location.pathname).toBe("/printers/view/queue");
  },
);

it("the drawer guidance opens an operable Edit from Delete in printer details", async () => {
  const { app, fetchImpl } = await mountPrinterApp({
    path: "/printers/view/printers/printer/p1",
    respond: (url) =>
      url === "/management-api/printers/p1/delete-impact"
        ? Promise.resolve(
            new Response(
              JSON.stringify({
                target: { id: "p1", name: "Kitchen" },
                refusals: [],
                ends: [],
                removes: [],
                drawerClose: { devices: [], needsDrawerSetting: true },
              }),
            ),
          )
        : undefined,
  });
  const root = printerScreen(app).shadowRoot!;
  const remove = () => root.querySelector<HTMLElement>("[data-test=delete-printer-detail]");
  await expect.poll(remove).toBeTruthy();
  await userEvent.click(remove()!);
  const deletion = root.querySelector<HTMLElementTagNameMap["wt-delete-dialog"]>(
    "[data-test=delete-printer-dialog]",
  )!;
  const link = () =>
    deletion.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=delete-guidance] a");
  await expect
    .element(
      page.getByRole("dialog", {
        name: fill("printers.delete_named", { name: "Kitchen" }),
      }),
    )
    .toBeVisible();
  await expect.poll(link).toBeTruthy();
  await userEvent.click(link()!);
  await expect.poll(() => location.pathname).toBe(path("p1"));
  await expect.poll(() => deletion.open).toBe(false);
  await expect.poll(() => root.activeElement?.getAttribute("name")).toBe("printer-detail-name");
  const drawer = root.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "wt-switch[name=printer-cash-drawer]",
  )!;
  await userEvent.click(drawer.shadowRoot!.querySelector("input")!);
  expect(drawer.checked).toBe(true);
  expect(fetchImpl.mock.calls.filter(([, init]) => init.method !== "GET")).toEqual([]);
});
