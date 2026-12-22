import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { createDiagnosticsLog } from "@waitron/diagnostics";
import { LeaveController } from "./leave-controller.js";
import type { WtButton } from "./components/wt-button.js";
import type { ReportDialogCloud, WtReportDialog } from "./components/wt-report-dialog.js";
import { chooseTheme } from "./theme-choice.js";
import { cleanup, mount } from "./test-helpers.js";
import {
  ProblemReportController,
  reportAvailable,
  staffProblemReportCopy,
} from "./problem-report.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateColorScheme: (colorScheme: "light" | "dark" | null) => Promise<void>;
  }
}

const diag = createDiagnosticsLog();
const description = "The bill is hard to read.";
const copy = staffProblemReportCopy((key) => key);

class ReportHost extends LitElement {
  build = "v1.3.0";
  locale = "en-GB";
  cloud?: ReportDialogCloud;
  readonly report = new ProblemReportController(this, () => ({
    app: "dashboard",
    build: this.build,
    locale: this.locale,
    trail: diag.snapshot(),
  }));

  override render() {
    return html`<button
        @click=${(event: Event) => this.report.show(event.currentTarget as HTMLElement)}
      >
        Report a problem
      </button>
      ${this.report.renderDialog(copy, this.cloud)}`;
  }
}
customElements.define("test-problem-report", ReportHost);

class ReportLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<test-problem-report></test-problem-report> ${this.leave.render({
        heading: "Unsaved changes",
        message: "Discard this edit?",
        keepLabel: "Keep",
        discardLabel: "Discard",
      })}`;
  }
}
customElements.define("report-leave-test-app", ReportLeaveApp);

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  chooseTheme("device");
  await commands.emulateColorScheme(null);
});

async function open(report: ReportHost) {
  const trigger = report.shadowRoot!.querySelector("button")!;
  await userEvent.click(trigger);
  await report.updateComplete;
  const dialog = report.shadowRoot!.querySelector("wt-report-dialog");
  expect(dialog?.open, "Report a problem opens the shared dialog").toBe(true);
  await dialog!.updateComplete;
  return { dialog: dialog!, trigger };
}

async function fixture(beforeOpen?: (report: ReportHost) => void) {
  const app = (await mount("<report-leave-test-app></report-leave-test-app>")) as ReportLeaveApp;
  const report = app.shadowRoot!.querySelector<ReportHost>("test-problem-report")!;
  await report.updateComplete;
  beforeOpen?.(report);
  return { app, report, ...(await open(report)) };
}

async function describeProblem(dialog: WtReportDialog, value: string) {
  const field = dialog.shadowRoot!.querySelector("wt-textarea")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("textarea")!;
  input.value = value;
  input.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true }));
  await expect.poll(() => dialog.description).toBe(value);
}
function download(dialog: WtReportDialog) {
  return dialog.shadowRoot!.querySelector<WtButton>("wt-button[data-download]")!;
}
function preview(dialog: WtReportDialog) {
  return dialog.shadowRoot!.querySelector("wt-text-preview")!.text;
}
function data(text: string) {
  return JSON.parse(text.split("```json\n")[1]!.split("\n```")[0]!);
}
function question(app: ReportLeaveApp) {
  return app.shadowRoot!.querySelector("wt-unsaved-changes")!;
}
async function choose(app: ReportLeaveApp, choice: "keep" | "discard") {
  await expect.poll(() => question(app).open).toBe(true);
  await userEvent.click(question(app).shadowRoot!.querySelector(`[data-choice=${choice}]`)!);
}
function underlyingDraft(app: ReportLeaveApp) {
  let value = "Saved title";
  const scope = app.leave.coordinator.register({
    id: {},
    current: () => value,
    snapshot: (v) => v,
    equal: (a, b) => a === b,
    restore: (v) => {
      value = v;
    },
  });
  scope.commit(value);
  value = "Unfinished menu title";
  scope.changed();
  return { scope, value: () => value };
}

it("freezes the opening activity and facts while description edits update the preview", async () => {
  const { dialog } = await fixture((report) => {
    report.build = "v1.4.0";
    report.locale = "es-ES";
    diag.record("info", "api", {
      phase: "end",
      method: "GET",
      path: "/management-api/session/me",
      status: 200,
    });
  });
  const opened = data(preview(dialog));
  expect(opened.client).toMatchObject({ build: "v1.4.0", locale: "es" });
  expect(opened.trail).toContainEqual(
    expect.objectContaining({ fields: expect.objectContaining({ method: "GET" }) }),
  );
  diag.record("info", "api", {
    phase: "end",
    method: "DELETE",
    path: "/later-private-route",
    status: 403,
  });
  await describeProblem(dialog, "The bill is hard to read.");
  const edited = data(preview(dialog));
  expect(edited.description).toBe("The bill is hard to read.");
  expect({
    id: edited.id,
    openedAt: edited.openedAt,
    trail: edited.trail,
    client: edited.client,
  }).toEqual({
    id: opened.id,
    openedAt: opened.openedAt,
    trail: opened.trail,
    client: opened.client,
  });
  expect(
    edited.trail.some((row: { fields: { method?: string } }) => row.fields.method === "DELETE"),
  ).toBe(false);
});

it("downloads exactly the visible file, releases its URL and makes no network or storage write", async () => {
  const { app, report, dialog } = await fixture();
  const underlying = underlyingDraft(app);
  await describeProblem(dialog, description);
  const visible = preview(dialog);
  const create = vi.spyOn(URL, "createObjectURL");
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const files: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    files.push(this.download);
  });
  const fetch = vi.fn(() => {
    throw new Error("Reporting must not use the network");
  });
  vi.stubGlobal("fetch", fetch);
  const storage = vi.spyOn(Storage.prototype, "setItem");
  await userEvent.click(download(dialog));
  const url = create.mock.results[0]!.value as string;
  expect(await (create.mock.calls[0]![0] as Blob).text()).toBe(visible);
  expect((create.mock.calls[0]![0] as Blob).type).toBe("text/markdown;charset=utf-8");
  expect(files).toEqual([`problem-report-${data(visible).id}.md`]);
  expect(revoke).toHaveBeenCalledWith(url);
  expect(document.querySelector(`a[href="${url}"]`)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(storage).not.toHaveBeenCalled();
  await expect.poll(() => dialog.open).toBe(false);
  expect(question(app).open).toBe(false);
  expect(underlying.scope.isDirty()).toBe(true);
  expect(underlying.value()).toBe("Unfinished menu title");
  const reopened = await open(report);
  expect(reopened.dialog.description).toBe("");
  expect(data(preview(reopened.dialog)).id).not.toBe(data(visible).id);
});

it("retains the editable description after a failed download and retries without a new snapshot", async () => {
  const { dialog } = await fixture();
  await describeProblem(dialog, "The bill is hard to read.");
  const visible = preview(dialog),
    realURL = URL.createObjectURL.bind(URL);
  vi.spyOn(URL, "createObjectURL")
    .mockImplementationOnce(() => {
      throw new Error("Download refused");
    })
    .mockImplementation(realURL);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const button = download(dialog);
  await userEvent.click(button);
  await dialog.updateComplete;
  expect(dialog.open).toBe(true);
  expect(dialog.description).toBe("The bill is hard to read.");
  expect(dialog.downloadError).toBe("problem_report.download_failed");
  expect(button.disabled).toBe(false);
  expect(preview(dialog)).toBe(visible);
  await describeProblem(dialog, "The screen was slow.");
  expect(dialog.downloadError).toBe("");
  expect(data(preview(dialog)).id).toBe(data(visible).id);
  await userEvent.click(button);
  await expect.poll(() => dialog.open).toBe(false);
});

it.each([
  ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "firefox"],
  [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
    "safari",
  ],
  ["Mozilla/5.0 (compatible; Kiosk/1.0)", "other"],
  [
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
    "chromium",
  ],
] as const)("names the browser in the report from its user agent %#", async (agent, browser) => {
  vi.spyOn(Navigator.prototype, "userAgent", "get").mockReturnValue(agent);
  const { dialog } = await fixture();
  expect(data(preview(dialog)).client.browser).toBe(browser);
});

it("reports the chosen theme, and the device's dark preference when the device decides", async () => {
  try {
    chooseTheme("dark");
    const chosen = await fixture();
    expect(data(preview(chosen.dialog)).client.theme).toBe("dark");
    cleanup();
    chooseTheme("device");
    await commands.emulateColorScheme("dark");
    const device = await fixture();
    expect(data(preview(device.dialog)).client.theme).toBe("dark");
  } finally {
    chooseTheme("device");
  }
});

it("keeps the open report and its description when a script clicks the entry behind the open dialog", async () => {
  const { report, dialog, trigger } = await fixture();
  await describeProblem(dialog, "The bill is hard to read.");
  const opened = data(preview(dialog));
  trigger.click();
  await report.updateComplete;
  await dialog.updateComplete;
  expect(dialog.description).toBe("The bill is hard to read.");
  expect(data(preview(dialog)).id).toBe(opened.id);
});

it("updates a polite announcement while the description keeps focus", async () => {
  const { dialog } = await fixture();
  const field = dialog.shadowRoot!.querySelector("wt-textarea")!;
  const input = field.shadowRoot!.querySelector("textarea")!;
  const notice = dialog.shadowRoot!.querySelector('[aria-live="polite"]');
  input.focus();
  const focused = vi.fn();
  input.addEventListener("focus", focused);
  await describeProblem(dialog, "Bell \u0007 rang");
  expect(field.shadowRoot!.activeElement).toBe(input);
  expect(focused).not.toHaveBeenCalled();
  expect(dialog.validationError).not.toBe("");
  expect(notice?.textContent).toBe(dialog.validationError);
  await describeProblem(dialog, "Bell rang");
  expect(notice?.textContent).toBe("");
});

it("downloads nothing for a scripted download request while the description is not valid, which the dialog never sends", async () => {
  const { dialog } = await fixture();
  await describeProblem(dialog, "Bell \u0007 rang");
  expect(dialog.validationError).not.toBe("");
  expect(dialog.shadowRoot!.querySelector("wt-text-preview")).toBeNull();
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const createUrl = vi.spyOn(URL, "createObjectURL");
  dialog.dispatchEvent(
    new CustomEvent("wt-report-download", {
      detail: { description: "Bell \u0007 rang", preview: dialog.preview },
      bubbles: true,
      composed: true,
    }),
  );
  await dialog.updateComplete;
  expect(createUrl).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
  expect(dialog.open).toBe(true);
});

it("Escape keeps the report or discards only its draft", async () => {
  const { app, dialog } = await fixture();
  const underlying = underlyingDraft(app);
  await describeProblem(dialog, description);
  await userEvent.keyboard("{Escape}");
  await choose(app, "keep");
  await expect.poll(() => question(app).open).toBe(false);
  expect(dialog.open).toBe(true);
  expect(dialog.description).toBe(description);
  await userEvent.keyboard("{Escape}");
  await choose(app, "discard");
  await expect.poll(() => dialog.open).toBe(false);
  expect(underlying.scope.isDirty()).toBe(true);
  expect(underlying.value()).toBe("Unfinished menu title");
});

it.each(["", "Temporary description", description])(
  "Cancel closes without asking (%j)",
  async (text) => {
    const { app, dialog } = await fixture();
    const underlying = underlyingDraft(app);
    if (text) await describeProblem(dialog, text);
    if (text === "Temporary description") await describeProblem(dialog, "");
    await userEvent.click(dialog.shadowRoot!.querySelector('wt-button[slot="cancel"]')!);
    await expect.poll(() => dialog.open).toBe(false);
    expect(question(app).open).toBe(false);
    expect(underlying.scope.isDirty()).toBe(true);
    expect(underlying.value()).toBe("Unfinished menu title");
    underlying.scope.dispose();
    expect(app.leave.coordinator.isDirty()).toBe(false);
  },
);

it("disconnect releases the report draft and reconnect opens a fresh report", async () => {
  const { app, report, dialog } = await fixture();
  await describeProblem(dialog, description);
  const oldId = data(preview(dialog)).id;
  expect(app.leave.coordinator.isDirty()).toBe(true);
  report.remove();
  expect(app.leave.coordinator.isDirty()).toBe(false);
  app.shadowRoot!.append(report);
  await report.updateComplete;
  const reopened = await open(report);
  expect(reopened.dialog.description).toBe("");
  expect(data(preview(reopened.dialog)).id).not.toBe(oldId);
});

it("lets staff reports open from a secure loopback page", () => {
  vi.stubGlobal("isSecureContext", true);
  expect(reportAvailable()).toBe(true);
  vi.stubGlobal("isSecureContext", false);
  expect(reportAvailable()).toBe(false);
});

it("marks only the description sent to Cloud as saved while the report stays editable", async () => {
  type Receipt = { delivery: "queued"; description: "queued" };
  let finish!: (receipt: Receipt) => void;
  const result = new Promise<Receipt>((resolve) => {
    finish = resolve;
  });
  const send = vi.fn<ReportDialogCloud["sendProblemReport"]>().mockReturnValue(result);
  const { app, dialog } = await fixture((report) => {
    report.cloud = {
      async previewProblemReport() {
        return { available: true, id: "preview", attachment: "{}" };
      },
      sendProblemReport: send,
    };
  });
  const draft = app.leave.coordinator;
  await describeProblem(dialog, description);
  const sendButton = () => dialog.shadowRoot!.querySelector("wt-button[data-send]");
  await expect.poll(sendButton).not.toBeNull();
  expect(sendButton()?.textContent?.trim()).toBe("problem_report.send");
  await userEvent.click(sendButton()!);
  expect(send).toHaveBeenCalledWith("preview", expect.any(AbortSignal), description);
  await describeProblem(dialog, "The bill and the receipt are hard to read.");
  finish({ delivery: "queued", description: "queued" });
  await expect
    .poll(() => dialog.shadowRoot!.querySelector('[role="status"]')?.textContent)
    .toContain("problem_report.description_queued");
  expect(draft.isDirty()).toBe(true);
  await describeProblem(dialog, description);
  expect(draft.isDirty()).toBe(false);
});

it("opens a blank report naming an English locale, a light device, and the window's size", async () => {
  chooseTheme("device");
  await commands.emulateColorScheme("light");
  const { dialog } = await fixture();
  expect(dialog.description).toBe("");
  expect(dialog.downloadError).toBe("");
  expect(data(preview(dialog)).client).toMatchObject({
    locale: "en",
    theme: "light",
    viewport: { width: innerWidth, height: innerHeight },
  });
});

it("keeps the report's own events inside it", async () => {
  const { app, dialog } = await fixture((report) => {
    report.cloud = {
      async previewProblemReport() {
        return { available: true, id: "preview", attachment: "{}" };
      },
      async sendProblemReport() {
        return { delivery: "queued", description: "queued" };
      },
    };
  });
  const escaped: string[] = [];
  for (const type of [
    "wt-description-change",
    "wt-description-saved",
    "wt-report-download",
    "wt-close",
  ])
    app.addEventListener(type, () => escaped.push(type));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  await describeProblem(dialog, description);
  const sendButton = () => dialog.shadowRoot!.querySelector("wt-button[data-send]");
  await expect.poll(sendButton).not.toBeNull();
  await userEvent.click(sendButton()!);
  await expect.poll(() => app.leave.coordinator.isDirty()).toBe(false);
  await userEvent.click(download(dialog));
  await expect.poll(() => dialog.open).toBe(false);
  await open(app.shadowRoot!.querySelector<ReportHost>("test-problem-report")!);
  await userEvent.click(dialog.shadowRoot!.querySelector('wt-button[slot="cancel"]')!);
  await expect.poll(() => dialog.open).toBe(false);
  expect(escaped).toEqual([]);
});

it("Cancel after a failed download leaves nothing behind for the next report", async () => {
  const { report, dialog } = await fixture();
  await describeProblem(dialog, description);
  const first = data(preview(dialog)).id;
  vi.spyOn(URL, "createObjectURL").mockImplementationOnce(() => {
    throw new Error("Download refused");
  });
  await userEvent.click(download(dialog));
  await expect.poll(() => dialog.downloadError).toBe("problem_report.download_failed");
  await userEvent.click(dialog.shadowRoot!.querySelector('wt-button[slot="cancel"]')!);
  await expect.poll(() => dialog.open).toBe(false);
  const reopened = await open(report);
  expect(reopened.dialog.description).toBe("");
  expect(reopened.dialog.downloadError).toBe("");
  expect(data(preview(reopened.dialog)).id).not.toBe(first);
});

it("signing out and discarding clears the open report's description and its error", async () => {
  const { app, dialog } = await fixture();
  await describeProblem(dialog, description);
  vi.spyOn(URL, "createObjectURL").mockImplementationOnce(() => {
    throw new Error("Download refused");
  });
  await userEvent.click(download(dialog));
  await expect.poll(() => dialog.downloadError).toBe("problem_report.download_failed");
  const leaving = app.leave.coordinator.request({ scopes: "all", reason: "signout", proceed() {} });
  await choose(app, "discard");
  expect(await leaving).toBe("proceeded");
  await expect.poll(() => dialog.description).toBe("");
  expect(dialog.downloadError).toBe("");
});

it("takes each of the dialog's sentences from its own translation key", () => {
  expect(staffProblemReportCopy((key) => key)).toEqual({
    validationError: "problem_report.description_invalid",
    downloadFailed: "problem_report.download_failed",
    heading: "problem_report.title",
    scope: "problem_report.scope",
    warning: "problem_report.warning",
    description: "problem_report.description",
    preview: "problem_report.preview",
    cancel: "action.cancel",
    download: "problem_report.download",
    cloud: {
      scope: "problem_report.cloud_scope",
      descriptionReview: "problem_report.description_review",
      descriptionDirect: "problem_report.description_direct",
      waiting: "problem_report.description_waiting",
      descriptionQueued: "problem_report.description_queued",
      preview: "problem_report.cloud_preview",
      send: "problem_report.send",
      sent: "problem_report.sent",
      queued: "problem_report.queued",
      refused: "problem_report.refused",
      descriptionRefused: "problem_report.description_refused",
    },
  });
});

it("Escape closes a report nobody has written in without asking", async () => {
  const { app, dialog } = await fixture();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => dialog.open).toBe(false);
  expect(question(app).open).toBe(false);
});
