import { afterEach, expect, it, onTestFinished } from "vitest";
import { DashboardApi } from "../api/client.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { CloudServicesScreen } from "./cloud-services-screen.js";

afterEach(cleanupWidgets);

it.each([
  ["remote-access", "remote-off-confirm", "disconnect"],
  ["stop-access", "confirm-stop", "gateway"],
  ["remote-access", "remote-off-confirm", "interrupted"],
  ["stop-access", "confirm-stop", "refused"],
])("reports only what is known after %s from outside (%s, %s)", async (row, confirm, reply) => {
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  setLocale("en");
  const api = new DashboardApi("", async (url) => {
    if (url.endsWith("/status"))
      return Response.json({
        state: "complete",
        configured: true,
        isPrimary: true,
        isRemote: true,
        remoteAccessEnabled: true,
        installation: { state: "active", revision: 1, services: [] },
      });
    if (url.endsWith("/remote-access") || url.endsWith("/revoke")) {
      if (reply === "disconnect") throw new TypeError("Lost connection");
      if (reply === "interrupted")
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new TypeError("Connection closed during reply"));
            },
          }),
        );
      if (reply === "gateway") return new Response("Bad gateway", { status: 502 });
      return Response.json({ error: { code: "cloud.busy" } }, { status: 409 });
    }
    return Response.json(null);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  const root = el.shadowRoot!;
  await expect.poll(() => root.getElementById(row)).not.toBeNull();
  if (row === "stop-access") {
    const more = root.querySelector("wt-disclosure")!;
    more.open = true;
    await more.updateComplete;
  }
  root
    .getElementById(row)!
    .shadowRoot!.querySelector<HTMLElement>(row === "remote-access" ? "input" : "button")!
    .click();
  await el.updateComplete;
  const button = root.getElementById(confirm)!;
  const warning = button.closest("wt-modal")!.getAttribute("description");
  button.click();
  await expect
    .poll(() => root.querySelector("[data-test=cloud-error]")?.textContent?.trim())
    .toBe(reply === "refused" ? codeMessage("cloud.busy") : "The connection has closed.");
  expect(warning).toContain("This page will lose its connection.");
});

async function outside(
  enabled: boolean,
  remoteAccessEnabled: boolean,
  {
    isRemote = false,
    hasAuthenticator = true,
    admin = true,
    failSave = false,
    assigned = true,
  } = {},
) {
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  setLocale("en");
  const writes: boolean[] = [];
  const api = new DashboardApi("", async (url, options) => {
    if (url.endsWith("/status"))
      return Response.json({
        state: "complete",
        configured: true,
        isPrimary: true,
        isRemote,
        remoteAccessEnabled,
        outsideDashboardEnabled: enabled,
        outsideDashboardAddressAssigned: assigned,
        outsideDashboardHostname: enabled && assigned ? "staff.example.test" : undefined,
        installation: { state: "active", revision: 1, services: [] },
      });
    if (url.endsWith("/outside-dashboard/people"))
      return admin
        ? Response.json({ hasAuthenticator, withoutAuthenticator: ["Alex", "Sam"] })
        : Response.json(
            { error: { code: "authorization.not_permitted", params: { permission: "admin" } } },
            { status: 403 },
          );
    if (url.endsWith("/profile"))
      return Response.json({
        displayName: "Ana",
        email: "ana@example.test",
        hasTotp: false,
        passkeys: [],
      });
    if (url.endsWith("/totp/begin"))
      return Response.json({
        enrollmentId: "setup",
        secret: "SECRET",
        uri: "otpauth://totp/Waitron:test",
      });
    if (url.endsWith("/totp/finish")) {
      hasAuthenticator = true;
      return Response.json({ codes: ["RECOVERY"] });
    }
    if (url.endsWith("/outside-dashboard")) {
      if (failSave && isRemote) throw new TypeError("Connection closed");
      if (failSave)
        return Response.json({ error: { code: "cloud.tunnel_unavailable" } }, { status: 422 });
      enabled = JSON.parse(String(options?.body)).enabled;
      writes.push(enabled);
      return Response.json({ outsideDashboardEnabled: enabled, isRemote });
    }
    return Response.json(null);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  const root = el.shadowRoot!;
  await expect.poll(() => root.getElementById("remote-access")).not.toBeNull();
  const button = root.querySelector<HTMLElementTagNameMap["wt-switch"]>("#outside-dashboard");
  if (assigned || enabled) expect(button).not.toBeNull();
  return { root, button: button!, writes, el };
}

const unavailable = "The address for logging in from outside is not available.";

it.each([false, true])(
  "without an address only offers to turn access off (enabled %s)",
  async (enabled) => {
    const { root, button, writes } = await outside(enabled, true, { assigned: false });
    expect(root.textContent).toContain(unavailable);
    if (!enabled) expect(button).toBeNull();
    else {
      button.shadowRoot!.querySelector("input")!.click();
      await expect.poll(() => writes).toEqual([false]);
      await expect.poll(() => root.getElementById("outside-dashboard")).toBeNull();
    }
  },
);

it.each([true, false])(
  "locks the outside switch at %s with its reason while remote access is off",
  async (enabled) => {
    const { root, button, writes } = await outside(enabled, false);
    const input = button.shadowRoot!.querySelector("input")!;
    expect(input.disabled).toBe(true);
    expect(input.checked).toBe(enabled);
    expect(button.description).toBe("Remote access is off.");
    expect(root.textContent).toContain(button.description);
    expect(root.querySelector(".outside-address")).toBeNull();
    input.click();
    expect(writes).toEqual([]);
  },
);

it("shows people without an app before enabling, links the address and turns off locally without a question", async () => {
  const { root, button, writes } = await outside(false, true);
  const input = button.shadowRoot!.querySelector<HTMLInputElement>('[role="switch"]')!;
  expect(input?.ariaLabel).toBe("Dashboard outside the restaurant");
  input.click();
  await expect.poll(() => root.querySelector("#outside-confirm")).not.toBeNull();
  const confirm = root.getElementById("outside-confirm")!;
  expect(confirm.closest("wt-modal")!.textContent).toContain("No authenticator app yet:");
  expect(confirm.closest("wt-modal")!.textContent).toContain("Alex, Sam");
  expect(writes).toEqual([]);
  expect(input.checked).toBe(false);
  confirm.click();
  const link = () => root.querySelector<HTMLAnchorElement>('a[href="https://staff.example.test"]');
  await expect.poll(() => link()?.target).toBe("_blank");
  expect(link()?.textContent?.trim()).toBe("staff.example.test");
  expect(input.checked).toBe(true);
  await expect.poll(() => button.matches(":focus-within")).toBe(true);
  input.click();
  await expect.poll(() => writes).toEqual([true, false]);
  await expect.poll(link).toBeNull();
});

it("waits for the address and shows only the error if the read fails", async () => {
  const { root, button, el } = await outside(false, true);
  let fail!: (error: Error) => void;
  el.api.getCloudStatus = () =>
    new Promise((_, reject) => {
      fail = reject;
    });
  button.shadowRoot!.querySelector("input")!.click();
  await expect.poll(() => root.getElementById("outside-confirm")).not.toBeNull();
  root.getElementById("outside-confirm")!.click();
  await expect.poll(() => button.checked).toBe(true);
  expect.soft(root.textContent).not.toContain(unavailable);
  fail(new TypeError("Connection closed"));
  await expect.poll(() => root.querySelector(".form-message")?.textContent?.trim()).toBeTruthy();
  expect(root.textContent).not.toContain(unavailable);
});

it("starts on Cancel and returns focus to the outside switch", async () => {
  const { root, button } = await outside(false, true);
  button.focus();
  button.click();
  const cancel = () => root.querySelector<HTMLElement>("#outside-question [slot=cancel]");
  await expect.poll(() => cancel()?.matches(":focus-within")).toBe(true);
  cancel()!.click();
  expect(button.checked).toBe(false);
  await expect.poll(() => button.matches(":focus-within")).toBe(true);
});

it("asks before closing the Dashboard used from outside", async () => {
  const { root, button, writes, el } = await outside(true, true, { isRemote: true });
  button.click();
  await el.updateComplete;
  expect(button.checked).toBe(true);
  expect(writes).toEqual([]);
  const confirm = root.getElementById("outside-confirm")!;
  expect(confirm.closest("wt-modal")!.getAttribute("description")).toContain(
    "The Dashboard will close here.",
  );
  confirm.click();
  await expect.poll(() => writes).toEqual([false]);
});

it("requests administrator sign-in here before revealing names", async () => {
  const { root, button, el, writes } = await outside(false, true, { admin: false });
  let asked = false;
  el.addEventListener("admin-sign-in", () => {
    asked = true;
  });
  button.click();
  const signIn = () => root.getElementById("outside-sign-in");
  await expect.poll(() => signIn() || asked).toBeTruthy();
  expect(button.matches(":focus-within")).toBe(true);
  expect(asked).toBe(false);
  expect(root.textContent).toContain("Signing in as an administrator signs you out here first.");
  signIn()!.click();
  await expect.poll(() => asked).toBe(true);
  expect(root.textContent).not.toContain("Alex");
  expect(writes).toEqual([]);
});

it("returns from authenticator setup on cancel and after recovery codes without enabling automatically", async () => {
  const { root, button, writes } = await outside(false, true, { hasAuthenticator: false });
  button.click();
  const setup = () => root.getElementById("outside-setup");
  const account = () => root.querySelector("dashboard-profile-screen")?.shadowRoot;
  for (const save of [false, true]) {
    await expect.poll(setup).not.toBeNull();
    expect(root.getElementById("outside-confirm")).toBeNull();
    setup()!.click();
    const code = () => account()?.querySelector("wt-input[name=setupCode]");
    await expect.poll(code).toBeTruthy();
    expect(root.getElementById("outside-dashboard")).toBe(button);
    if (save) {
      code()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "123456" } }));
      await root.querySelector("dashboard-profile-screen")!.updateComplete;
      account()!.querySelector<HTMLElement>("[data-test=save]")!.click();
      await expect
        .poll(() => account()?.querySelector("[data-test=recovery-code-list]")?.textContent)
        .toContain("RECOVERY");
    }
    account()!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    await expect.poll(account).toBeUndefined();
  }
  await expect.poll(() => root.getElementById("outside-confirm")).not.toBeNull();
  expect(writes).toEqual([]);
});

it.each([true, false])("shows the switch error (closing %s)", async (closing) => {
  const { root, button } = await outside(closing, true, { isRemote: closing, failSave: true });
  button.click();
  const confirm = () => root.getElementById("outside-confirm");
  await expect.poll(confirm).not.toBeNull();
  confirm()!.click();
  const error = () =>
    root.getElementById("outside-question")?.querySelector("wt-form-actions")?.error;
  await expect.poll(error).toBe(closing ? "The connection has closed." : unavailable);
});
