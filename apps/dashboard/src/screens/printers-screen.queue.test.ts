import { type WtFormActions, WtCombobox } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { dialogMessageOf, mountWidget, readPanels } from "../widgets/test-helpers.js";
import {
  chooseOption as pickOption,
  chooseOptions,
  formMessageOf,
  tableSearchInput,
} from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { jobStatusName } from "../i18n/domain.js";
import type { DashboardApi } from "../api/client.js";
import type { PrintJobRow, Printer } from "../api/printing-api.js";
import { PrintersScreen } from "./printers-screen.js";
import { LiveData } from "@waitron/dashboard-kit";
import type { PrintJobReprintDialog } from "../widgets/print-job-reprint-dialog.js";
import {
  mountSharedPrinter,
  showWideTables,
  printers,
  jobs,
  stubApi,
  flush,
  q,
  panelWords,
  tablePanel,
  tabPanel,
  retryIn,
  text,
  jobsRefusal,
  timesShown,
  timeSentence,
  timeWords,
  selectTab,
  previewDialog,
} from "../testing/printers-screen.js";

beforeAll(() => page.viewport(1280, 900));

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
  const sample = {
    ...office,
    pageDocument: "test_page",
    printout: { kind: "test_page" },
    canResend: false,
  };
  const printedSample = { ...sample, id: "printed-sample", status: "done" };
  const failedSample = {
    ...sample,
    id: "failed-sample",
    status: "failed",
    lastError: "printer_refused",
  };
  const uncertain = { ...office, id: "uncertain-page", status: "unknown", printerHold: null };
  const liveData = new LiveData();
  const listRecentJobs = vi
    .fn()
    .mockResolvedValue([
      held,
      cover,
      queued,
      printing,
      failed,
      switched,
      uncertain,
      printedSample,
      failedSample,
    ]);
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
    api: stubApi({ liveData, listRecentJobs }),
  });
  await flush(el);
  expect(timesShown(el, "Test page")).toBe(2);
  expect(text(el, "[data-test=job-status-printed-sample]")).toBe("Done");
  expect(text(el, "[data-test=job-status-failed-sample]")).toBe("Failed");
  const reason = getComputedStyle(q(el, "[data-test=job-error-failed-sample]")!);
  const hold = getComputedStyle(q(el, "[data-test=job-wait-held-page]")!);
  expect.soft(reason.fontSize).toBe(hold.fontSize);
  expect.soft(reason.color).toBe(hold.color);
  expect(text(el, "[data-test=job-error-failed-sample]")).toBe("The printer refused it.");
  for (const id of ["printed-sample", "failed-sample"]) {
    expect(q(el, `[data-test=view-job-${id}]`)).toBeNull();
    expect(q(el, `[data-test=resend-job-${id}]`)).toBeNull();
  }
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
  expect(text(el, "[data-test=job-error-failed-page]")).toBe("The printer refused it.");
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
