import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { leaveCoordinatorFor, type WtButton, type WtReportDialog } from "@waitron/ui";
import { createInstrumentedFetch, type TrailEvent } from "@waitron/diagnostics";
import { diag } from "./diagnostics.js";
import { SetupApi } from "./api/client.js";
import type { Screen, SetupApp } from "./setup-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { setLocale } from "./i18n/t.js";
import "./setup-app.js";

afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setLocale("en-GB");
});

it.each(["pending", "refused", "offline"])(
  "offers reporting over plain HTTP while discovery is %s",
  async (state) => {
    vi.stubGlobal("isSecureContext", false);
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
    let finish!: (value: { caDownloadAvailable: boolean }) => void;
    const discovery = new Promise<{ caDownloadAvailable: boolean }>((resolve) => {
      finish = resolve;
    });
    const api = {
      getStatus: async () => ({
        provisioned: false,
        environment: "preproduction",
        needs: ["venue"],
      }),
      getDiscovery: () =>
        state === "pending"
          ? discovery
          : state === "refused"
            ? Promise.reject({ status: 503, code: "setup.not_ready" })
            : Promise.resolve({ caDownloadAvailable: false }),
      firstSetupStatus: async () => ({ claimed: false }),
    } as unknown as SetupApi;
    const { el: app } = await mountWidget<SetupApp>("setup-app", {
      api,
      browserLanguages: ["en-GB"],
    });
    if (state === "refused")
      await expect
        .poll(
          () =>
            (
              app.shadowRoot!.querySelector("setup-connection-screen") as HTMLElement & {
                errorMessage: string;
              }
            ).errorMessage,
        )
        .toBe("This page couldn't check how far this setup has got. Try again.");
    if (state === "offline")
      await expect.poll(() => app.shadowRoot!.querySelector("setup-mode-screen")).not.toBeNull();
    if (state === "offline") vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const report = app.shadowRoot!.querySelector<HTMLElementTagNameMap["setup-problem-report"]>(
      "header > setup-problem-report",
    );
    expect(report).not.toBeNull();
    await report!.updateComplete;
    const trigger = report!.shadowRoot!.querySelector<WtButton>("[data-report-problem]")!;
    await trigger.updateComplete;
    await expect
      .element(trigger.shadowRoot!.querySelector("button")!)
      .toHaveAccessibleName("Report a problem");
    await userEvent.click(trigger);
    await report!.updateComplete;
    const dialog = report!.shadowRoot!.querySelector<WtReportDialog>("wt-report-dialog")!;
    await dialog.updateComplete;
    expect(dialog.open).toBe(true);
    const reportData = JSON.parse(dialog.preview.split("```json\n")[1]!.split("\n```")[0]!);
    expect(reportData.client.online).toBe(state !== "offline");
    expect(reportData.id).toMatch(
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
    );
    finish({ caDownloadAvailable: false });
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.restoreAllMocks();
  },
);

it("records rendered wizard steps once in the downloadable report", async () => {
  const navRows = (trail: TrailEvent[]) => trail.filter((row) => row.event === "nav");
  const before = navRows(diag.snapshot()).length;
  let discovered!: (value: { caDownloadAvailable: boolean }) => void;
  const discovery = new Promise<{ caDownloadAvailable: boolean }>((resolve) => {
    discovered = resolve;
  });
  const { el: app } = await mountWidget<SetupApp>("setup-app", {
    browserLanguages: ["en-GB"],
    api: {
      getStatus: async () => ({
        provisioned: false,
        environment: "preproduction",
        needs: ["venue"],
      }),
      getDiscovery: () => discovery,
      firstSetupStatus: async () => ({ claimed: false }),
    } as unknown as SetupApi,
  });
  const report = app.shadowRoot!.querySelector("setup-problem-report")!;
  await report.updateComplete;
  const trigger = report.shadowRoot!.querySelector<WtButton>("[data-report-problem]")!;
  const dialog = report.shadowRoot!.querySelector<WtReportDialog>("wt-report-dialog")!;
  const screens = async () => {
    await userEvent.click(trigger);
    await report.updateComplete;
    await dialog.updateComplete;
    const json = JSON.parse(dialog.preview.split("```json\n")[1]!.split("\n```")[0]!);
    await userEvent.click(dialog.shadowRoot!.querySelector<WtButton>("[data-download]")!);
    await expect.poll(() => dialog.open).toBe(false);
    return navRows(json.trail)
      .slice(before)
      .map(({ fields }) => fields);
  };
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  expect(app.shadowRoot!.querySelector("setup-connection-screen")).not.toBeNull();
  const initial = await screens();
  discovered({ caDownloadAvailable: false });
  await expect.poll(() => app.shadowRoot!.querySelector("setup-mode-screen")).not.toBeNull();
  const mode = app.shadowRoot!.querySelector("setup-mode-screen")!;
  await mode.updateComplete;
  await userEvent.click(mode.shadowRoot!.querySelector<WtButton>("[data-test=choose-prepare]")!);
  await expect.poll(() => app.shadowRoot!.querySelector("setup-admin-screen")).not.toBeNull();
  const shell = app as unknown as { screen: Screen };
  shell.screen = "mode";
  shell.screen = "admin";
  await app.updateComplete;
  expect(await screens()).toEqual([
    { screen: "connection" },
    { screen: "mode" },
    { screen: "admin" },
  ]);
  expect(initial).toEqual([{ screen: "connection" }]);
});

it("downloading from the real setup shell preserves its unfinished venue details", async () => {
  const client = new SetupApi(
    "",
    createInstrumentedFetch(async () => Response.json({ caDownloadAvailable: false }), diag),
  );
  const { el: app } = await mountWidget<SetupApp>("setup-app", {
    browserLanguages: ["en-GB"],
    api: {
      getStatus: async () => ({
        provisioned: false,
        environment: "preproduction",
        needs: ["venue"],
      }),
      getDiscovery: () => client.getDiscovery(),
      firstSetupStatus: async () => ({ claimed: false }),
    } as unknown as SetupApi,
  });
  await expect.poll(() => app.shadowRoot!.querySelector("setup-mode-screen")).not.toBeNull();
  app.shadowRoot!.querySelector("main")!.dispatchEvent(
    new CustomEvent("setup-patch", {
      detail: { patch: { venue: { legalName: "Unfinished restaurant" } } },
      bubbles: true,
      composed: true,
    }),
  );
  await app.updateComplete;
  const report = app.shadowRoot!.querySelector("setup-problem-report")!;
  const coordinator = leaveCoordinatorFor(report)!;
  expect(coordinator.isDirty()).toBe(true);
  await report.updateComplete;
  await userEvent.click(report.shadowRoot!.querySelector<WtButton>("[data-report-problem]")!);
  await report.updateComplete;
  const dialog = report.shadowRoot!.querySelector<WtReportDialog>("wt-report-dialog")!;
  await dialog.updateComplete;
  const field = dialog.shadowRoot!.querySelector("wt-textarea")!;
  await field.updateComplete;
  await userEvent.fill(field.shadowRoot!.querySelector("textarea")!, "The wizard stalled.");
  await expect.poll(() => dialog.description).toBe("The wizard stalled.");
  const visible = dialog.shadowRoot!.querySelector("wt-text-preview")!.text;
  expect(visible).toContain("/setup-api/discovery");
  const reportId = JSON.parse(visible.split("```json\n")[1]!.split("\n```")[0]!).id;
  const create = vi.spyOn(URL, "createObjectURL");
  const files: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    files.push(this.download);
  });
  await userEvent.click(dialog.shadowRoot!.querySelector<WtButton>("[data-download]")!);
  await expect.poll(() => dialog.open).toBe(false);
  expect(await (create.mock.calls[0]![0] as Blob).text()).toBe(visible);
  expect(files).toEqual([`problem-report-${reportId}.md`]);
  expect(
    (app as unknown as { draft: { venue: { legalName: string } } }).draft.venue.legalName,
  ).toBe("Unfinished restaurant");
  expect(coordinator.isDirty()).toBe(true);
});
