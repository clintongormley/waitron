import { LitElement, html } from "lit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LeaveController, applyTokens } from "@waitron/ui";
import { currentLocale, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { VERIFACTU_DASHBOARD } from "./index.js";
import { held, permission, savedCard, taxWindow } from "../../test/certificate-window-fixtures.js";
import { AeatCertificateClient } from "./client.js";
import type { AeatCertificateDialog } from "./certificate-dialog.js";
const auth = permission();
const requests: { path: string; body: unknown }[] = [];
class CertificateAccountApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly handle = VERIFACTU_DASHBOARD.settingsPanels![0]!.create({
    taxWindow,
    permissionContinuation: auth.hook,
    request: (async (path: string, method: string, body: unknown) => {
      requests.push({ path, body });
      if (method === "GET") return savedCard;
      return { outcome: "refused", reason: "check_failed" };
    }) as DashboardRequest,
  });
  override render() {
    return html`${this.handle.render(false)}${this.leave.render({ heading: "Unsaved changes", message: "Discard unsaved changes?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("certificate-account-app", CertificateAccountApp);
let app: CertificateAccountApp;
let locale = "";
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
  requests.length = 0;
  app = new CertificateAccountApp();
  applyTokens(app);
  document.body.append(app);
});
afterEach(() => {
  vi.restoreAllMocks();
  auth.change();
  app.remove();
  setLocale(locale);
});
const query = <T extends Element = HTMLElement>(el: Element, s: string) =>
  el.shadowRoot!.querySelector<T>(s)!;
async function editor() {
  await app.updateComplete;
  const card = query(app, "dashboard-aeat-certificate-card");
  await vi.waitFor(() => expect(query(card, "[data-test=certificate-action]")).not.toBeNull());
  await userEvent.click(query(card, "[data-test=certificate-action]"));
  const dialog = query<AeatCertificateDialog>(card, "dashboard-aeat-certificate-dialog");
  await dialog.updateComplete;
  return dialog;
}
async function fill(dialog: AeatCertificateDialog) {
  const file = query<HTMLElementTagNameMap["wt-file-input"]>(dialog, "wt-file-input");
  await file.updateComplete;
  const data = new DataTransfer();
  data.items.add(new File([new Uint8Array([1, 2, 3])], "PRIVATE_FILE.p12"));
  const native = query<HTMLInputElement>(file, "input");
  native.files = data.files;
  native.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  await dialog.updateComplete;
  const pass = query<HTMLElementTagNameMap["wt-input"]>(dialog, "wt-input");
  await pass.updateComplete;
  await userEvent.fill(query(pass, "input"), "PRIVATE_PASSPHRASE");
  await dialog.updateComplete;
}
it("a second Continue after a refusal sends the same file, and leaving still asks", async () => {
  const dialog = await editor();
  await fill(dialog);
  await userEvent.click(query(dialog, "[data-test=certificate-save]"));
  await vi.waitFor(() =>
    expect(
      query<HTMLElementTagNameMap["wt-form-actions"]>(dialog, "wt-form-actions").error,
    ).not.toBe(""),
  );
  expect(query<HTMLElementTagNameMap["wt-input"]>(dialog, "wt-input").value).toBe(
    "PRIVATE_PASSPHRASE",
  );
  expect(
    query<HTMLElementTagNameMap["wt-file-input"]>(dialog, "wt-file-input").files[0]!.name,
  ).toBe("PRIVATE_FILE.p12");
  const installs = requests.filter(
    (r) => r.path === "/management-api/fiscal-certificate/read" && r.body,
  );
  expect(installs).toHaveLength(1);
  await userEvent.click(query(dialog, "[data-test=certificate-save]"));
  await vi.waitFor(() =>
    expect(
      requests.filter((r) => r.path === "/management-api/fiscal-certificate/read" && r.body),
    ).toHaveLength(2),
  );
  expect(requests.at(-1)!.body).toEqual({
    pfxBase64: "AQID",
    passphrase: "PRIVATE_PASSPHRASE",
  });
  const proceed = vi.fn();
  const leaving = app.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed });
  await vi.waitFor(() =>
    expect(query<HTMLElementTagNameMap["wt-unsaved-changes"]>(app, "wt-unsaved-changes").open).toBe(
      true,
    ),
  );
  expect(proceed).not.toHaveBeenCalled();
  query(app, "wt-unsaved-changes").dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision: "keep" },
      bubbles: true,
      composed: true,
    }),
  );
  expect(await leaving).toBe("kept");
});
it("authentication epoch discards native editor secrets and its old draft snapshot", async () => {
  const dialog = await editor();
  await fill(dialog);
  auth.change();
  await dialog.updateComplete;
  const file = query<HTMLElementTagNameMap["wt-file-input"]>(dialog, "wt-file-input");
  const pass = query<HTMLElementTagNameMap["wt-input"]>(dialog, "wt-input");
  await file.updateComplete;
  await pass.updateComplete;
  expect(file.files).toEqual([]);
  expect(query<HTMLInputElement>(file, "input").files!.length).toBe(0);
  expect(pass.value).toBe("");
  expect(query<HTMLInputElement>(pass, "input").value).toBe("");
  expect(
    await app.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed() {} }),
  ).toBe("proceeded");
});

it.each(["account", "detach"] as const)(
  "a delayed editor file read never installs after %s",
  async (mode) => {
    const dialog = await editor();
    await fill(dialog);
    const file = query<HTMLElementTagNameMap["wt-file-input"]>(dialog, "wt-file-input").files[0]!;
    const bytes = held<ArrayBuffer>();
    vi.spyOn(file, "arrayBuffer").mockReturnValue(bytes.promise);
    await userEvent.click(query(dialog, "[data-test=certificate-save]"));
    if (mode === "account") auth.change();
    else dialog.remove();
    bytes.resolve(new Uint8Array([1, 2, 3]).buffer);
    await Promise.resolve();
    await Promise.resolve();
    await dialog.updateComplete;
    expect(
      requests.filter((r) => r.path === "/management-api/fiscal-certificate/read" && r.body),
    ).toHaveLength(0);
  },
);

it("a new account can choose its own file while the previous account's request is pending", async () => {
  const dialog = await editor();
  await fill(dialog);
  const reply = held<never>();
  const request = vi.fn(() => reply.promise);
  dialog.client = new AeatCertificateClient(request);
  await userEvent.click(query(dialog, "[data-test=certificate-save]"));
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
  auth.change();
  await dialog.updateComplete;
  const file = query<HTMLElementTagNameMap["wt-file-input"]>(dialog, "wt-file-input");
  expect.soft(file.disabled).toBe(false);
  reply.reject(new Error("previous account"));
  await reply.promise.catch(() => undefined);
  await dialog.updateComplete;
  expect(file.disabled).toBe(false);
  expect(query<HTMLElementTagNameMap["wt-form-actions"]>(dialog, "wt-form-actions").error).toBe("");
});

it("asks again when Continue loses permission and carries no file or password", async () => {
  const dialog = await editor();
  const signIn = vi.spyOn(auth.hook, "signIn");
  dialog.client = new AeatCertificateClient(async () => {
    throw { code: "authorization.not_permitted", params: { permission: "system.manage" } };
  });
  await fill(dialog);
  await userEvent.click(query(dialog, "[data-test=certificate-save]"));
  await vi.waitFor(() => expect(signIn).toHaveBeenCalledOnce());
  const attempt = signIn.mock.calls[0]![0];
  expect(attempt.permission).toBe("system.manage");
  expect(attempt.handOver?.value).toBe("file");
  expect(query<HTMLElementTagNameMap["wt-input"]>(dialog, "wt-input").value).toBe(
    "PRIVATE_PASSPHRASE",
  );
});

it("asks for venue configuration to save a name alone", async () => {
  await app.updateComplete;
  app.handle.changeTaxDetails!();
  const card = query(app, "dashboard-aeat-certificate-card");
  const signIn = vi.spyOn(auth.hook, "signIn");
  await vi.waitFor(() => expect(query(card, "dashboard-aeat-certificate-dialog")).not.toBeNull());
  const dialog = query(card, "dashboard-aeat-certificate-dialog");
  await userEvent.fill(query(query(dialog, "wt-input"), "input"), "Other");
  await userEvent.click(query(dialog, "[data-test=certificate-save]"));
  expect(signIn.mock.calls[0]?.[0]).toMatchObject({
    permission: "venue.configure",
    title: "permission_sign_in.save",
    handOver: { value: { edits: { legalName: "Other" } } },
  });
  const handed = signIn.mock.calls[0]![0].handOver!;
  app.remove();
  vi.spyOn(auth.hook, "takeHandOver").mockImplementation((key) =>
    key === handed.key ? handed.value : undefined,
  );
  app = new CertificateAccountApp();
  document.body.append(app);
  await expect
    .poll(
      () =>
        app.shadowRoot
          ?.querySelector("dashboard-aeat-certificate-card")
          ?.shadowRoot?.querySelector("dashboard-aeat-certificate-dialog")
          ?.shadowRoot?.querySelector("wt-input")?.value,
    )
    .toBe("Other");
});
