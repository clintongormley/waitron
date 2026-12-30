import { held, taxWindow, openedFile } from "../../test/certificate-window-fixtures.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController, applyTokens } from "@waitron/ui";
import { currentLocale, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { VERIFACTU_DASHBOARD } from "./index.js";
import type { CertificateCardView, InstallAnswerView } from "./client.js";
import type { AeatCertificateCard } from "./certificate-card.js";
import type { AeatCertificateDialog } from "./certificate-dialog.js";
import { t } from "./strings.js";

const card: CertificateCardView = {
  filing: true,
  revision: "rev-1",
  timeZone: "Europe/Madrid",
  installed: null,
};

const install = vi.fn<(signal?: AbortSignal) => Promise<InstallAnswerView | typeof openedFile>>(
  async () => openedFile,
);

class CertificateLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly panel = VERIFACTU_DASHBOARD.settingsPanels![0]!.create({
    taxWindow,
    request: ((
      _path: string,
      method: string,
      _body: unknown,
      options?: { signal?: AbortSignal },
    ) =>
      method === "GET"
        ? Promise.resolve(card)
        : _path.endsWith("/read")
          ? install(options?.signal)
          : Promise.resolve({ reason: "valid" })) as unknown as DashboardRequest,
  });
  override render() {
    return html`${this.panel.render(false)}
    ${this.leave.render({
      heading: "Unsaved changes",
      message: "Discard unsaved changes?",
      keepLabel: "Keep editing",
      discardLabel: "Discard changes",
    })}`;
  }
}
customElements.define("aeat-certificate-leave-test", CertificateLeaveApp);

let app: CertificateLeaveApp;
let locale = "";
beforeEach(() => {
  install.mockClear();
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  app?.remove();
  setLocale(locale);
});

async function open(details = false) {
  app = document.createElement("aeat-certificate-leave-test") as CertificateLeaveApp;
  applyTokens(app);
  document.body.append(app);
  await app.updateComplete;
  const el = app.shadowRoot!.querySelector(
    "dashboard-aeat-certificate-card",
  ) as AeatCertificateCard;
  await vi.waitFor(() =>
    expect(el.shadowRoot?.querySelector("[data-test=certificate-action]")).not.toBeNull(),
  );
  if (details) app.panel.changeTaxDetails!();
  else await userEvent.click(el.shadowRoot!.querySelector("[data-test=certificate-action]")!);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).not.toBeNull(),
  );
  const dialog = el.shadowRoot!.querySelector(
    "dashboard-aeat-certificate-dialog",
  ) as AeatCertificateDialog;
  await dialog.updateComplete;
  return { card: el, dialog };
}

async function choose(dialog: AeatCertificateDialog) {
  const input = dialog
    .shadowRoot!.querySelector("wt-file-input")!
    .shadowRoot!.querySelector<HTMLInputElement>("input")!;
  const data = new DataTransfer();
  data.items.add(new File([new Uint8Array([0x30, 0x82, 0x0d])], "bar-lucia-2026.p12"));
  input.files = data.files;
  input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  await dialog.updateComplete;
}

function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

async function question() {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  return q;
}

function closed(dialog: AeatCertificateDialog): Promise<Event> {
  return new Promise((resolve) => dialog.addEventListener("wt-close", resolve, { once: true }));
}

const cancel = (dialog: AeatCertificateDialog) =>
  userEvent.click(dialog.shadowRoot!.querySelector("[data-test=certificate-cancel]")!);

it("asks before Cancel throws away a chosen file, and Keep leaves the dialog and its file", async () => {
  const { card, dialog } = await open();
  await choose(dialog);
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(async () => expect((await question()).open).toBe(true));
  const q = await question();
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await vi.waitFor(async () => expect((await question()).open).toBe(false));
  await card.updateComplete;
  expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBe(dialog);
  expect(dialog.shadowRoot!.querySelector("wt-file-input")!.files).toHaveLength(1);

  const close = closed(dialog);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(async () => expect((await question()).open).toBe(true));
  (await question()).shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await close;
  await card.updateComplete;
  expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBeNull();
  expect(unload()).toBe(false);
});

it("closes an untouched dialog at once", async () => {
  const { card, dialog } = await open();
  expect(unload()).toBe(false);
  const close = closed(dialog);
  await cancel(dialog);
  await close;
  expect((await question()).open).toBe(false);
  await card.updateComplete;
  expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBeNull();
});

it.each(["Cancel", "Escape"])("%s stops an unfinished read", async (action) => {
  const read = held<typeof openedFile>();
  install.mockReturnValueOnce(read.promise);
  const { dialog } = await open();
  await choose(dialog);
  const root = dialog.shadowRoot!;
  root
    .querySelector("wt-input")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "secret" }, bubbles: true, composed: true }),
    );
  const advance = () => userEvent.click(root.querySelector("[data-test=certificate-save]")!);
  await advance();
  await vi.waitFor(() => expect(install).toHaveBeenCalledOnce());
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=certificate-cancel]")!
      .disabled,
  ).toBe(false);
  if (action === "Cancel") {
    const close = closed(dialog);
    await cancel(dialog);
    await close;
    expect(install.mock.calls[0]![0]?.aborted).toBe(true);
    read.resolve(openedFile);
    expect(unload()).toBe(false);
    return;
  }
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(async () => expect((await question()).open).toBe(true));
  expect(install.mock.calls[0]![0]?.aborted).toBe(true);
  read.resolve(openedFile);
  await userEvent.click((await question()).shadowRoot!.querySelector("[data-choice=keep]")!);
  await vi.waitFor(async () => expect((await question()).open).toBe(false));
  expect(root.querySelector("wt-file-input")!.files[0]?.name).toBe("bar-lucia-2026.p12");
  expect(root.querySelector("wt-input")!.value).toBe("secret");
  await advance();
  await vi.waitFor(() => expect(root.querySelector("[name=validUntil]")).not.toBeNull());
  expect(install).toHaveBeenCalledTimes(2);
});

it("after a successful install nothing is asked", async () => {
  const { dialog } = await open();
  await choose(dialog);
  dialog
    .shadowRoot!.querySelector("wt-input")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "secret" }, bubbles: true, composed: true }),
    );
  await dialog.updateComplete;
  expect(unload()).toBe(true);
  const atInstall: boolean[] = [];
  dialog.addEventListener("venue-identity-changed", () => {
    atInstall.push(unload(), app.leave.coordinator.isDirty());
  });
  const advance = () =>
    userEvent.click(dialog.shadowRoot!.querySelector("[data-test=certificate-save]")!);
  await advance();
  await vi.waitFor(() =>
    expect(dialog.shadowRoot!.querySelector("[name=validUntil]")).not.toBeNull(),
  );
  await advance();
  await vi.waitFor(() =>
    expect(dialog.shadowRoot!.querySelector("[role=status]")?.textContent).toContain("Valid"),
  );
  const close = closed(dialog);
  await userEvent.click(dialog.shadowRoot!.querySelector("[data-test=certificate-save]")!);
  await close;
  expect(atInstall).toEqual([false, false]);
  const proceed = vi.fn();
  expect(
    await app.leave.coordinator.request({ scopes: [app], reason: "navigation", proceed }),
  ).toBe("proceeded");
  expect(proceed).toHaveBeenCalledOnce();
  expect((await question()).open).toBe(false);
});

it.each(["en", "es"])(
  "%s: after a refused check, Keep retains the draft and Discard closes without another submission",
  async (language) => {
    setLocale(language);
    install.mockResolvedValueOnce({ outcome: "refused", reason: "check_failed" });
    const { card, dialog } = await open();
    await choose(dialog);
    const password = dialog.shadowRoot!.querySelector("wt-input")!;
    password.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "secret" }, bubbles: true, composed: true }),
    );
    await dialog.updateComplete;
    await userEvent.click(dialog.shadowRoot!.querySelector("[data-test=certificate-save]")!);
    await vi.waitFor(() =>
      expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
        t("aeat_certificate.refused.check_failed"),
      ),
    );
    expect(install).toHaveBeenCalledTimes(1);
    expect(unload()).toBe(true);

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(async () => expect((await question()).open).toBe(true));
    await userEvent.click((await question()).shadowRoot!.querySelector("[data-choice=keep]")!);
    await vi.waitFor(async () => expect((await question()).open).toBe(false));
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBe(dialog);
    expect(dialog.shadowRoot!.querySelector("wt-file-input")!.files[0]?.name).toBe(
      "bar-lucia-2026.p12",
    );
    expect(password.shadowRoot!.querySelector<HTMLInputElement>("input")!.value).toBe("secret");
    expect(install).toHaveBeenCalledTimes(1);
    expect(unload()).toBe(true);

    const close = closed(dialog);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(async () => expect((await question()).open).toBe(true));
    await userEvent.click((await question()).shadowRoot!.querySelector("[data-choice=discard]")!);
    await close;
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBeNull();
    expect(install).toHaveBeenCalledTimes(1);
    expect(unload()).toBe(false);
  },
);

it.each([
  ["legalName", "Different", "Bar"],
  ["taxId", "B87654323", openedFile.holder.taxId],
])("protects the %s draft when Change opens directly on Details", async (field, typed, saved) => {
  const { dialog } = await open(true);
  const input = dialog
    .shadowRoot!.querySelector(`wt-input[name=${field}]`)!
    .shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, typed);
  expect(unload()).toBe(true);
  await userEvent.fill(input, saved);
  expect(unload()).toBe(false);
});

it("Cancel stops a pending Save from Business Change", async () => {
  const { dialog } = await open(true);
  const pending = held<void>();
  const save = vi.spyOn(dialog.taxWindow, "save").mockReturnValue(pending.promise);
  const root = dialog.shadowRoot!;
  await userEvent.fill(
    root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
    "Different",
  );
  await userEvent.click(root.querySelector("[data-test=certificate-save]")!);
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  const close = closed(dialog);
  await userEvent.click(root.querySelector("[slot=cancel]")!);
  expect(save.mock.calls[0]![1].aborted).toBe(true);
  pending.resolve();
  await close;
  expect(unload()).toBe(false);
});
