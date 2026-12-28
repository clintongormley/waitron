import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtCombobox, WtDialog, WtInput } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import { cleanupWidgets, dialogClosed, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { CODE_MESSAGES, codeMessage } from "../i18n/codes.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import { BoxWifiDialog } from "./box-wifi-dialog.js";

const networks = [
  { ssidHex: "426172", signal: 82, security: "wpa-psk" },
  { ssidHex: "43616665", signal: 64, security: "sae" },
  { ssidHex: "4775657374", signal: 42, security: "other" },
];
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
  vi.restoreAllMocks();
});
async function mount(locale = "en") {
  setLocale(locale);
  vi.spyOn(document, "URL", "get").mockReturnValue("https://box.example/box-status");
  const scanBoxNetwork = vi.fn().mockResolvedValue({ networks });
  const joinBoxNetwork = vi.fn().mockResolvedValue({});
  const { el } = await mountWidget<BoxWifiDialog>("dashboard-box-wifi-dialog", {
    api: { scanBoxNetwork, joinBoxNetwork, liveData: new LiveData() } as unknown as DashboardApi,
  });
  el.show(false);
  await expect.poll(() => el.shadowRoot?.querySelector("wt-combobox")).toBeTruthy();
  const dialog = el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  const choice = dialog.querySelector<WtCombobox>("wt-combobox")!;
  const password = dialog.querySelector<WtInput>("wt-input")!;
  const join = dialog.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=wifi-join]")!;
  return { el, dialog, choice, password, join, scanBoxNetwork, joinBoxNetwork };
}
async function type(password: WtInput, value: string) {
  password.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await password.updateComplete;
}

it("scans, keeps unsupported networks visible but disabled, and joins with unchanged bytes", async () => {
  const { el, dialog, choice, password, join, scanBoxNetwork, joinBoxNetwork } = await mount();
  expect(scanBoxNetwork).toHaveBeenCalledOnce();
  expect(choice.options.map((o) => [o.label, !!o.disabled])).toEqual([
    ["Bar · 82%", false],
    ["Cafe · 64%", false],
    ["Guest · 42% · Unsupported security", true],
  ]);
  expect(dialog.textContent).toContain("local screen");
  await chooseOption(choice, "43616665:sae");
  await type(password, " secret  ");
  const accepted = vi.fn();
  el.addEventListener("wifi-accepted", accepted);
  await userEvent.click(join);
  await expect.poll(() => accepted.mock.calls.length).toBe(1);
  expect(joinBoxNetwork).toHaveBeenCalledExactlyOnceWith({
    ssidHex: "43616665",
    keyMgmt: "sae",
    psk: " secret  ",
    hidden: false,
  });
  await expect.poll(() => dialog.open).toBe(false);
  expect(el.shadowRoot!.querySelector("wt-input")).toBeNull();
  expect(password.value).toBe("");
});

it("focuses the missing network and only disables Join after the first press", async () => {
  const { el, choice, password, join, joinBoxNetwork } = await mount();
  expect(join.disabled).toBe(false);
  await userEvent.click(join);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(choice);
  expect(choice.shadowRoot!.activeElement?.getAttribute("aria-invalid")).toBe("true");
  expect(choice.error).toBe(EMPTY_REQUIRED);
  expect(join.variant).toBe("primary");
  expect(password.error).toBe(EMPTY_REQUIRED);
  expect(join.disabled).toBe(true);
  expect(joinBoxNetwork).not.toHaveBeenCalled();
  await type(password, "password first");
  await el.updateComplete;
  expect(join.disabled).toBe(true);
  await type(password, "");
  await chooseOption(choice, "426172:wpa-psk");
  expect(choice.error).toBe("");
  expect(join.disabled).toBe(true);
  await type(password, "corrected");
  await el.updateComplete;
  expect(join.disabled).toBe(false);
});

it("marks the carried password refusal, clears it on edit and permits a retry", async () => {
  const { el, dialog, choice, password, join, joinBoxNetwork } = await mount();
  await chooseOption(choice, "426172:wpa-psk");
  joinBoxNetwork.mockRejectedValueOnce({
    code: "box_network.password_invalid",
    params: { field: "psk", keyMgmt: "wpa-psk" },
  });
  await userEvent.click(join);
  await expect.poll(() => password.error).toBe(EMPTY_REQUIRED);
  await expect
    .poll(() => password.shadowRoot!.activeElement)
    .toBe(password.shadowRoot!.querySelector("input"));
  expect(joinBoxNetwork).not.toHaveBeenCalled();
  await type(password, "short");
  await userEvent.click(join);
  await expect.poll(() => password.error).toContain("password");
  expect(password.error).toContain("8–63");
  expect(dialog.querySelector("wt-form-actions")?.error).toBe("");
  expect(dialog.open).toBe(true);
  await type(password, "corrected");
  await el.updateComplete;
  expect(password.error).toBe("");
  await userEvent.click(join);
  await expect.poll(() => dialog.open).toBe(false);
  expect(joinBoxNetwork).toHaveBeenCalledTimes(2);
});

it("shows a scan refusal and an empty scan, and scans again only on request", async () => {
  const { el, dialog, join, scanBoxNetwork } = await mount();
  const again = dialog.querySelector<HTMLElement>("[data-test=wifi-scan-again]")!;
  scanBoxNetwork.mockRejectedValueOnce({ code: "box_network.no_wifi" });
  await userEvent.click(again);
  await expect
    .poll(() => dialog.querySelector("[data-first-read-failed]")?.textContent)
    .toContain("Wi-Fi networks could not be loaded. No Wi-Fi adapter");
  expect(el.shadowRoot!.activeElement).toBe(dialog.querySelector("[data-first-read-retry]"));
  scanBoxNetwork.mockResolvedValueOnce({ networks: [] });
  expect(dialog.querySelector("[data-test=wifi-scan-again]")).toBeNull();
  await userEvent.click(dialog.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await expect
    .poll(() => dialog.querySelector(".empty-read-message")?.textContent)
    .toContain("No networks found");
  expect(dialog.querySelector("[data-first-read-failed]")).toBeNull();
  expect(join.disabled).toBe(true);
  expect(scanBoxNetwork).toHaveBeenCalledTimes(3);
  el.remove();
});

it.each([{ code: "connection.failed" }, { code: "server.internal" }, new Error("lost")])(
  "keeps an uncertain Join outcome unknown without resending (%s)",
  async (error) => {
    const { dialog, choice, password, join, joinBoxNetwork } = await mount();
    await chooseOption(choice, "426172:wpa-psk");
    await type(password, "secret password");
    joinBoxNetwork.mockRejectedValue(error);
    await userEvent.click(join);
    await expect.poll(() => dialog.querySelector("wt-form-actions")?.error).toContain("unknown");
    expect(dialog.open).toBe(true);
    expect(joinBoxNetwork).toHaveBeenCalledOnce();
  },
);

it.each(["en", "ca-ES-valencia"] as const)(
  "never collects or sends a password from HTTP, even on localhost (%s)",
  async (locale) => {
    setLocale(locale);
    const joinBoxNetwork = vi.fn();
    const { el } = await mountWidget<BoxWifiDialog>("dashboard-box-wifi-dialog", {
      api: { joinBoxNetwork } as unknown as DashboardApi,
    });
    expect(new URL(document.URL).protocol).toBe("http:");
    el.show(false);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-input[type=password]")).toBeNull();
    const refusal = el.shadowRoot!.querySelector("wt-form-actions")?.error;
    expect(refusal).toBe(CODE_MESSAGES["box_network.join_connection_insecure"][locale]);
    expect(refusal).toContain("HTTPS");
    expect(joinBoxNetwork).not.toHaveBeenCalled();
  },
);
it("shows a failed first scan without claiming an empty successful scan", async () => {
  vi.spyOn(document, "URL", "get").mockReturnValue("https://box.example/box-status");
  const scan = deferred<never>();
  const { el } = await mountWidget<BoxWifiDialog>("dashboard-box-wifi-dialog", {
    api: {
      scanBoxNetwork: () => scan.promise,
    } as unknown as DashboardApi,
  });
  el.show(false);
  await el.updateComplete;
  const height = () => el.shadowRoot!.querySelector(".fields")!.getBoundingClientRect().height;
  const before = height();
  await expect.poll(() => el.shadowRoot!.querySelector("wt-placeholder")).not.toBeNull();
  expect(el.shadowRoot!.querySelectorAll("wt-placeholder")).toHaveLength(1);
  expect(height()).toBeCloseTo(before, 0);
  await expect
    .poll(() => el.shadowRoot!.querySelector("[data-stage=waiting]")?.checkVisibility(), {
      timeout: 7000,
    })
    .toBe(true);
  scan.reject({ code: "box_network.no_wifi" });
  await expect
    .poll(() => el.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent)
    .toContain("No Wi-Fi adapter");
  expect(el.shadowRoot!.textContent).not.toContain("No networks found");
});

it("explains the SAE password format at the password field", async () => {
  const { choice, password, join, joinBoxNetwork } = await mount();
  await chooseOption(choice, "43616665:sae");
  await type(password, "not accepted");
  joinBoxNetwork.mockRejectedValue({
    code: "box_network.password_invalid",
    params: { field: "psk", keyMgmt: "sae" },
  });
  await userEvent.click(join);
  await expect.poll(() => password.error).toContain("256 UTF-8 bytes");
});
it("holds an open dialog while another change runs, then accepts Enter once", async () => {
  const { el, dialog, choice, password, join, scanBoxNetwork, joinBoxNetwork } = await mount();
  await chooseOption(choice, "426172:wpa-psk");
  await type(password, "secret password");
  el.blocked = true;
  await el.updateComplete;
  expect(join.hasAttribute("disabled")).toBe(true);
  const again = dialog.querySelector<HTMLElement>("[data-test=wifi-scan-again]")!;
  expect(again.hasAttribute("disabled")).toBe(true);
  await userEvent.click(join);
  await userEvent.click(again);
  expect(joinBoxNetwork).not.toHaveBeenCalled();
  expect(scanBoxNetwork).toHaveBeenCalledOnce();
  el.blocked = false;
  await el.updateComplete;
  password.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => dialog.open).toBe(false);
  expect(joinBoxNetwork).toHaveBeenCalledOnce();
});
it("Cancel clears a staged password without sending Join", async () => {
  const { dialog, password, joinBoxNetwork } = await mount();
  await type(password, "secret");
  const closed = dialogClosed(dialog);
  await userEvent.click(dialog.querySelector<HTMLElement>("[slot=cancel]")!);
  await closed;
  expect(dialog.open).toBe(false);
  expect(password.value).toBe("");
  expect(joinBoxNetwork).not.toHaveBeenCalled();
});

it("shows a password refusal other than a wrong password beside the password field", async () => {
  const { dialog, choice, password, join, joinBoxNetwork } = await mount();
  await chooseOption(choice, "426172:wpa-psk");
  await type(password, "secret password");
  joinBoxNetwork.mockRejectedValue({ code: "box_network.not_saved", params: { field: "psk" } });
  await userEvent.click(join);
  await expect.poll(() => password.error).toBe(codeMessage("box_network.not_saved"));
  expect(dialog.querySelector("wt-form-actions")?.error).toBe("");
});

it.each([
  ["an unrecognised refusal", { code: "box_network.mystery" }, "unknown"],
  ["a busy box", { code: "box_host.busy" }, codeMessage("box_host.busy")],
  ["a rejection carrying nothing", null, "unknown"],
])("rereads the box's state after %s on Join", async (_case, error, wording) => {
  const { el, dialog, choice, password, join, joinBoxNetwork } = await mount();
  const refresh = vi.spyOn(el.api.liveData, "refresh");
  await chooseOption(choice, "426172:wpa-psk");
  await type(password, "secret password");
  joinBoxNetwork.mockRejectedValue(error);
  await userEvent.click(join);
  await expect.poll(() => dialog.querySelector("wt-form-actions")?.error).toContain(wording);
  expect(refresh).toHaveBeenCalledOnce();
  expect(password.error).toBe("");
});

it("shows a missing Wi-Fi adapter refusal without rereading the box's state", async () => {
  const { el, dialog, choice, password, join, joinBoxNetwork } = await mount();
  const refresh = vi.spyOn(el.api.liveData, "refresh");
  await chooseOption(choice, "426172:wpa-psk");
  await type(password, "secret password");
  joinBoxNetwork.mockRejectedValue({ code: "box_network.no_wifi" });
  await userEvent.click(join);
  await expect
    .poll(() => dialog.querySelector("wt-form-actions")?.error)
    .toBe(codeMessage("box_network.no_wifi"));
  expect(refresh).not.toHaveBeenCalled();
});

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "shows the regional Join refusal and leaves Join available (%s)",
  async (locale) => {
    const { dialog, choice, password, join, joinBoxNetwork } = await mount(locale);
    const code = "box_host.unavailable";
    await chooseOption(choice, "426172:wpa-psk");
    await type(password, "secret password");
    joinBoxNetwork.mockRejectedValue({ code });
    await userEvent.click(join);
    await expect
      .poll(() => dialog.querySelector("wt-form-actions")?.error)
      .toBe(CODE_MESSAGES[code][locale]);
    expect(join.disabled).toBe(false);
  },
);

it("marks a missing Wi-Fi password in Valencian", async () => {
  const { choice, password, join } = await mount("ca-ES-valencia");
  await chooseOption(choice, "426172:wpa-psk");
  await userEvent.click(join);
  await expect.poll(() => password.error).toBe(EMPTY_REQUIRED);
});
