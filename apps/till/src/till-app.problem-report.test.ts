import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseTheme, leaveCoordinatorFor, type WtButton, type WtTextarea } from "@waitron/ui";
import { clockApp, deferred, signIn, working } from "../test/clock-app.js";
import type { TillApi } from "./api/client.js";
import { cleanupWidgets, openTillMore, pageAt, resetPage } from "./widgets/test-helpers.js";
import { dialogOpenUnder } from "./widgets/track-dialog.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { setReportBuild } from "./diagnostics.js";

const locale = currentLocale();
afterEach(async () => {
  cleanupWidgets();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setLocale(locale);
  chooseTheme("device");
  await resetPage();
});

import {
  reportOf,
  dialogOf,
  preview,
  data,
  openStrip,
  editReport,
  closed,
} from "../test/problem-report.js";

it.each([
  ["lock", {}],
  ["enrolment", { frontDoor: "enrol" }],
  ["chooser", { frontDoor: "chooser", devDevices: { devices: [], devMode: true } }],
  ["clock", { clockPage: "in" }],
  ["attendance", { attendancePage: true }],
] as const)("opens a report from %s", async (_name, state) => {
  const { el } = await clockApp();
  Object.assign(el, state);
  await el.updateComplete;
  if (_name === "lock") expect(reportOf(el).triggerVisible).toBe(false);
  const dialog = await openStrip(el);
  expect(dialog.shadowRoot!.querySelector("[data-save]")).toBeNull();
  expect(data(preview(dialog)).app).toBe("till");
  expect(dialogOpenUnder(el)).toBe(true);
});

it.each(["till", "phone-portrait"] as const)(
  "opens from the %s More menu without leaving the working screen",
  async (formFactor) => {
    const narrow = formFactor === "phone-portrait";
    await pageAt(narrow ? 390 : 1280, 844);
    const { el } = await clockApp({ enabled: false });
    await signIn(el);
    await working(el);
    Object.assign(el, { formFactor });
    await el.updateComplete;
    const shell = el.shadowRoot!.querySelector("till-shell")!;
    const menu = await openTillMore(shell, "phone");
    expect(menu.closest("[data-floor-bar]")).not.toBeNull();
    expect(menu.querySelector("[data-report-problem]")).not.toBeNull();
    await page.getByRole("button", { name: t("problem_report.title"), exact: true }).click();
    await expect.poll(() => dialogOf(el).open).toBe(true);
    const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    expect(menu.shadowRoot!.querySelector("button")!.getAttribute("aria-expanded")).toBe("false");
    await expect.poll(() => popup.matches(":popover-open")).toBe(false);
    expect([popup.inert, popup.hasAttribute("data-leaving")]).toEqual([false, false]);
    expect(el.shadowRoot!.querySelector("till-shell")).toBe(shell);
    const dialog = dialogOf(el);
    expect(data(preview(dialog)).app).toBe("till");
    const didClose = closed(dialog);
    await userEvent.click(dialog.shadowRoot!.querySelector<WtButton>('[slot="cancel"]')!);
    await didClose;
    expect(menu.shadowRoot!.activeElement).toBe(menu.shadowRoot!.querySelector("button"));
  },
);

it.each([true, false])(
  "offers local saving without Cloud only when online (%s)",
  async (online) => {
    await pageAt(390, 844);
    const saveProblemReport = vi.fn().mockResolvedValue(undefined);
    const { el } = await clockApp({
      enabled: false,
      api: { saveProblemReport, previewProblemReport: async () => ({ available: false }) },
    });
    await signIn(el);
    await working(el);
    const menu = await openTillMore(el.shadowRoot!.querySelector("till-shell")!, "phone");
    const connection = vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
    await userEvent.click(menu.querySelector<WtButton>("[data-report-problem]")!);
    const dialog = dialogOf(el);
    const root = dialog.shadowRoot!;
    const save = root.querySelector<WtButton>("[data-save]");
    expect(root.querySelector<WtButton>("[data-download]")?.disabled).toBe(false);
    if (!online) {
      expect(save).toBeNull();
      expect(root.textContent).toContain(t("problem_report.scope"));
      connection.mockReturnValue(true);
      window.dispatchEvent(new Event("online"));
      await expect.poll(() => root.querySelector("[data-save]")).not.toBeNull();
      return;
    }
    expect(root.querySelector("wt-form-actions")?.stacked).toBe(true);
    expect(save?.variant).toBe("primary");
    expect(root.textContent).toContain(t("problem_report.readers"));
    await userEvent.click(save!);
    await expect
      .poll(() => root.querySelector("wt-modal")?.heading)
      .toBe(t("problem_report.saved"));
    expect(root.querySelector("[data-save], [data-send]")).toBeNull();
    expect(root.querySelector("wt-form-actions")?.stacked).toBe(false);
    expect(saveProblemReport).toHaveBeenCalledOnce();
    expect(root.activeElement).toBe(root.querySelector('[slot="cancel"]'));
    expect(root.querySelector('[aria-live="polite"]')?.textContent).toBe(t("problem_report.saved"));
    connection.mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    reportOf(el).requestUpdate();
    await reportOf(el).updateComplete;
    await dialog.updateComplete;
    expect(root.querySelector("wt-modal")?.heading).toBe(t("problem_report.saved"));
  },
);

it("downloads the visible edited preview, without a request or storage write", async () => {
  const { el } = await clockApp();
  const dialog = await openStrip(el);
  const first = data(preview(dialog));
  const field = dialog.shadowRoot!.querySelector<WtTextarea>("wt-textarea")!;
  await field.updateComplete;
  await userEvent.fill(
    field.shadowRoot!.querySelector("textarea")!,
    "The screen stopped responding.",
  );
  await expect.poll(() => dialog.description).toBe("The screen stopped responding.");
  const shown = preview(dialog);
  expect(data(shown).id).toBe(first.id);
  const blobs: Blob[] = [];
  const create = URL.createObjectURL.bind(URL);
  const urls: string[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    blobs.push(blob as Blob);
    const url = create(blob);
    urls.push(url);
    return url;
  });
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const filenames: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    filenames.push(this.download);
  });
  const fetch = vi.fn(() => {
    throw new Error("Reporting must stay in this browser");
  });
  vi.stubGlobal("fetch", fetch);
  const storage = vi.spyOn(Storage.prototype, "setItem");
  await userEvent.click(dialog.shadowRoot!.querySelector<WtButton>("[data-download]")!);
  await expect.poll(() => dialog.open).toBe(false);
  expect(await blobs[0]!.text()).toBe(shown);
  expect(filenames).toEqual([`problem-report-${first.id}.md`]);
  expect(revoke).toHaveBeenCalledWith(urls[0]);
  expect(document.querySelector(`a[href="${urls[0]}"]`)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(storage).not.toHaveBeenCalled();
  expect(dialogOpenUnder(el)).toBe(false);
});

it("hides both entry points without a secure context", async () => {
  vi.stubGlobal("isSecureContext", false);
  const { el } = await clockApp({ enabled: false });
  expect(reportOf(el)?.shadowRoot?.querySelector("[data-report-problem]") ?? null).toBeNull();
  await signIn(el);
  await working(el);
  const shell = el.shadowRoot!.querySelector("till-shell")!;
  await shell.updateComplete;
  expect(shell.shadowRoot!.querySelector("[data-report-problem]")).toBeNull();
});

it("keeps the opening locale and theme in the file while the open dialog follows the chosen language", async () => {
  const { el } = await clockApp();
  chooseTheme("dark");
  const dialog = await openStrip(el);
  const opening = data(preview(dialog));
  expect(opening.client.locale).toBe("en");
  expect(opening.client.theme).toBe("dark");
  chooseTheme("light");
  setLocale("es-ES");
  await expect.poll(() => dialog.copy?.heading).toBe("Informar de un problema");
  await editReport(dialog, "The screen was slow.");
  expect(data(preview(dialog)).client).toEqual(opening.client);
});

it("records Galician in the problem report opened from a Galician till", async () => {
  const { el } = await clockApp();
  setLocale("gl-ES");
  await reportOf(el).updateComplete;
  const dialog = await openStrip(el);
  expect(data(preview(dialog)).client.locale).toBe("gl");
});

// Last in the file: the build cannot be unset, so every later case would see it.
it("leaves the build empty until setReportBuild gives it one, then names it in the report", async () => {
  const before = await openStrip((await clockApp()).el);
  expect(data(preview(before)).client.build).toBeNull();
  cleanupWidgets();
  setReportBuild("v1.4.0");
  const after = await openStrip((await clockApp()).el);
  expect(data(preview(after)).client.build).toBe("v1.4.0");
});

it.each([
  ["", { delivery: "queued" }, "Saved on this box. It will try sending again."],
  [
    "The menu froze.",
    { delivery: "queued", description: "waiting" },
    "Saved on this box. It will try sending again. Your description is waiting for an administrator to send it.",
  ],
] as const)(
  "shows the Cloud report status for description %j",
  async (description, result, status) => {
    const saveProblemReport = vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue(undefined);
    const sendProblemReport = vi.fn<TillApi["sendProblemReport"]>().mockResolvedValue(result);
    const { el } = await clockApp({
      enabled: false,
      api: {
        previewProblemReport: async () => ({
          available: true as const,
          id: "preview",
          attachment: '{"version":"1.2.3"}',
        }),
        saveProblemReport,
        sendProblemReport,
      },
    });
    await signIn(el);
    await working(el);
    const shell = el.shadowRoot!.querySelector("till-shell")!;
    const menu = await openTillMore(shell, "phone");
    await userEvent.click(menu.querySelector<WtButton>("[data-report-problem]")!);
    const dialog = dialogOf(el);
    if (description) await editReport(dialog, description);
    const leave = leaveCoordinatorFor(reportOf(el))!;
    expect(leave.isDirty()).toBe(Boolean(description));
    const root = dialog.shadowRoot!;
    const details = root.querySelector("wt-disclosure");
    await expect
      .poll(
        () =>
          details!.querySelector<HTMLElementTagNameMap["wt-text-preview"]>("[data-cloud-preview]")
            ?.text,
      )
      .toBe('{"version":"1.2.3"}');
    expect(root.textContent).toContain("After saving, you can send this summary");
    expect(details?.heading).toBe("Technical details");
    expect(details?.open).toBe(false);
    await userEvent.click(details!.shadowRoot!.querySelector("button")!);
    await expect.poll(() => details!.open).toBe(true);
    expect
      .soft(details!.querySelector("wt-text-preview"))
      .toBe(details!.querySelector("[data-cloud-preview]"));
    const text = preview(dialog);
    expect(root.querySelector("[data-send]")).toBeNull();
    const save = root.querySelector<WtButton>("[data-save]")!;
    await userEvent.click(save);
    await expect
      .poll(() => root.querySelector("wt-form-actions")?.error)
      .toBe(t("first_read.failed"));
    expect(preview(dialog)).toBe(text);
    expect(root.querySelector<WtButton>("[data-download]")!.disabled).toBe(false);
    await userEvent.click(save);
    await expect.poll(() => root.querySelector("wt-modal")?.heading).toBe("Report saved");
    expect(saveProblemReport).toHaveBeenCalledTimes(2);
    for (const [file] of saveProblemReport.mock.calls)
      expect(file).toEqual({ reportId: data(text).id, text, description });
    expect(leave.isDirty()).toBe(false);
    expect(sendProblemReport).not.toHaveBeenCalled();
    expect(root.querySelector("wt-textarea")).toBeNull();
    expect(root.textContent).toContain(description);
    expect(root.querySelector("wt-disclosure, wt-text-preview")).toBeNull();
    expect(root.textContent).not.toContain(t("problem_report.description_review"));
    await userEvent.click(dialog.shadowRoot!.querySelector<WtButton>("[data-send]")!);
    await expect
      .poll(() => dialog.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim())
      .toBe(status);
    expect(root.querySelector("[data-send]")).toBeNull();
    expect.soft(root.activeElement).toBe(root.querySelector('[slot="cancel"]'));
    expect.soft(getComputedStyle(root.querySelector('[role="status"]')!).marginBottom).toBe("12px");
    expect(root.querySelector('[role="status"]')?.closest("wt-form-actions")).toBeNull();
    expect(sendProblemReport).toHaveBeenCalledExactlyOnceWith(
      "preview",
      expect.any(AbortSignal),
      ...(description ? [description] : []),
    );
    expect(leave.isDirty()).toBe(false);
  },
);

it.each(["refused", "offline"])(
  "saves edited words as a new report after a lost reply (%s)",
  async (reason) => {
    const connection = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const pending = deferred<void>();
    const saveProblemReport = vi.fn().mockResolvedValue(undefined);
    if (reason === "offline") saveProblemReport.mockReturnValueOnce(pending.promise);
    else saveProblemReport.mockRejectedValueOnce(new Error());
    const { el } = await clockApp({
      enabled: false,
      api: { saveProblemReport, previewProblemReport: async () => ({ available: false }) },
    });
    await signIn(el);
    await working(el);
    const menu = await openTillMore(el.shadowRoot!.querySelector("till-shell")!, "phone");
    await userEvent.click(menu.querySelector<WtButton>("[data-report-problem]")!);
    const dialog = dialogOf(el);
    const root = dialog.shadowRoot!;
    const save = root.querySelector<WtButton>("[data-save]")!;
    const first = data(preview(dialog));
    await userEvent.click(save);
    if (reason === "offline") {
      connection.mockReturnValue(false);
      window.dispatchEvent(new Event("offline"));
      await expect.poll(() => root.querySelector("[data-save]")).toBeNull();
      expect(root.querySelector("wt-form-actions")?.error).toBe(t("first_read.failed"));
      pending.resolve();
      connection.mockReturnValue(true);
      window.dispatchEvent(new Event("online"));
      await expect.poll(() => root.querySelector("[data-save]")).not.toBeNull();
    } else
      await expect
        .poll(() => root.querySelector("wt-form-actions")?.error)
        .toBe(t("first_read.failed"));
    await editReport(dialog, "Printer jam");
    const edited = preview(dialog);
    expect(data(edited).id).not.toBe(first.id);
    expect(data(edited)).toEqual({ ...first, id: data(edited).id, description: "Printer jam" });
    await userEvent.click(root.querySelector<WtButton>("[data-save]")!);
    await expect
      .poll(() => root.querySelector("wt-modal")?.heading)
      .toBe(t("problem_report.saved"));
    expect(saveProblemReport.mock.calls[1]![0]).toEqual({
      reportId: data(edited).id,
      description: "Printer jam",
      text: edited,
    });
  },
);
