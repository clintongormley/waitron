import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import { page, userEvent } from "vitest/browser";
import { formMessageOf, loadPhoneFont, PHONE_FONT } from "@waitron/ui/src/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import type { OwnProfile } from "../api/account-api.js";
import { codeMessage } from "../i18n/codes.js";
import { regionalDashboardCatalogues, type StringKey } from "../i18n/strings.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { FreshSignIn } from "./fresh-sign-in.js";
import type { FreshSignInDialog } from "./fresh-sign-in-dialog.js";
import "./fresh-sign-in-dialog.js";

afterEach(cleanupWidgets);
afterEach(() => vi.restoreAllMocks());
afterEach(() => setLocale("en-GB"));
const profile: OwnProfile = {
  displayName: "Marta",
  firstNames: "Marta",
  lastNames: "",
  telephone: null,
  email: "marta@example.test",
  pendingEmail: null,
  locale: null,
  hasPin: true,
  hasPassword: true,
  hasTotp: false,
  hasGoogle: false,
  passkeySignals: {
    rpId: "localhost",
    userId: "cHJvZmlsZQ",
    credentialIds: [],
    name: "profile@example.test",
    displayName: "Profile",
  },
  passkeys: [],
};
const shutdownProof = { allowRecoveryCode: false, passwordOnly: true as const };
const profileWithPasskey = {
  ...profile,
  passkeys: [{ id: "cred-mine", createdAt: "", lastUsedAt: null, worksHere: true, provider: null }],
};
async function open(ownProfile = profile, context?: Parameters<FreshSignInDialog["show"]>[1]) {
  const api = {
    getProfile: vi.fn(async () => ownProfile),
    freshSignInPasskeyOptions: vi.fn(),
    confirmFreshSignIn: vi.fn(async () => {}),
    requestPasswordReset: vi.fn(async () => {}),
    liveData: new LiveData(),
  };
  const { el } = await mountWidget<FreshSignInDialog>("dashboard-fresh-sign-in-dialog", {
    api: api as unknown as DashboardApi,
  });
  const stop = new AbortController();
  const result = el.show(stop.signal, context);
  await el.updateComplete;
  const signIn = el.shadowRoot!.querySelector<FreshSignIn>("dashboard-fresh-sign-in")!;
  expect(signIn).not.toBeNull();
  await vi.waitFor(() => expect(signIn.ways).not.toBeNull());
  return { el, api, stop, result, signIn };
}

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "draws the confirmation and its fields in %s",
  async (locale) => {
    setLocale(locale);
    const words: Partial<Record<StringKey, string>> = {
      ...regionalDashboardCatalogues["ca-ES"],
      ...regionalDashboardCatalogues[locale],
    };
    const { el, signIn, stop, result } = await open({ ...profile, hasTotp: true });
    expect(el.shadowRoot!.querySelector("wt-dialog")!.getAttribute("heading")).toBe(
      regionalDashboardCatalogues[locale]["fresh_sign_in.heading"],
    );
    expect(el.shadowRoot!.querySelector("wt-dialog > p")).toBeNull();
    const root = signIn.shadowRoot!;
    const field = (name: string) =>
      root.querySelector<HTMLElementTagNameMap["wt-input"]>(`wt-input[name=${name}]`)!;
    expect(field("current-password").label).toBe(words["fresh_sign_in.password"]);
    expect(field("totp").label).toBe(words["fresh_sign_in.code"]);
    stop.abort();
    expect(await result).toBe(false);
  },
);

it.each([true, false])(
  "offers only password proof for shutdown when hasPassword is %s",
  async (hasPassword) => {
    const { el, signIn, stop, result } = await open(
      { ...profileWithPasskey, hasPassword },
      shutdownProof,
    );
    el.onSetPassword = vi.fn();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=set-password]")).toBeNull();
    expect(signIn.shadowRoot!.querySelector("[data-test=use-passkey]")).toBeNull();
    expect(signIn.shadowRoot!.querySelector("wt-input[name=current-password]") !== null).toBe(
      hasPassword,
    );
    expect(el.shadowRoot!.querySelector("[data-test=confirm-proof]") !== null).toBe(hasPassword);
    if (!hasPassword) {
      expect(signIn.shadowRoot!.querySelector("[data-test=no-way-in]")?.textContent).toContain(
        t("box_status.shutdown.add_password"),
      );
    }
    stop.abort();
    expect(await result).toBe(false);
  },
);

it("keeps the password confirmation usable when it replaces an open sign-in prompt", async () => {
  const { el, stop, result, api } = await open(profileWithPasskey);
  const shutdown = new AbortController();
  stop.abort();
  const confirmed = el.show(shutdown.signal, shutdownProof);
  try {
    expect(await result).toBe(false);
    const root = el.shadowRoot!;
    const submit = () =>
      root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=confirm-proof]");
    await expect.poll(() => submit()?.disabled).toBe(false);
    const signIn = root.querySelector<FreshSignIn>("dashboard-fresh-sign-in")!;
    const password = signIn.shadowRoot!.querySelector("wt-input[name=current-password]")!;
    password.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "correct password" } }));
    await userEvent.click(submit()!);
    expect(await confirmed).toBe(true);
    expect(api.confirmFreshSignIn).toHaveBeenCalledWith({
      method: "password",
      password: "correct password",
    });
  } finally {
    shutdown.abort();
  }
});
it("marks an empty password, then confirms and clears the typed password", async () => {
  const { el, api, result, signIn } = await open();
  const submit = () =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-proof]")!.click();
  submit();
  await vi.waitFor(() => expect(signIn.invalid).toBe(true));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  expect(api.confirmFreshSignIn).not.toHaveBeenCalled();
  const nativePassword = signIn
    .shadowRoot!.querySelector("wt-input")!
    .shadowRoot!.querySelector("input")!;
  await expect.poll(() => nativePassword.matches(":focus")).toBe(true);
  signIn
    .shadowRoot!.querySelector("wt-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "correct password" } }));
  await signIn.updateComplete;
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=confirm-proof]")!
        .disabled,
    ).toBe(false),
  );
  submit();
  expect(await result).toBe(true);
  expect(api.confirmFreshSignIn).toHaveBeenCalledWith({
    method: "password",
    password: "correct password",
  });
  expect(signIn.typed).toBe(false);
});
it("abort closes a typed prompt and ignores a late success", async () => {
  const { el, api, result, stop, signIn } = await open();
  let finish!: () => void;
  api.confirmFreshSignIn.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  signIn
    .shadowRoot!.querySelector("wt-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "correct password" } }));
  await signIn.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-proof]")!.click();
  await vi.waitFor(() => expect(api.confirmFreshSignIn).toHaveBeenCalledTimes(1));
  stop.abort();
  expect(await result).toBe(false);
  finish();
  expect(signIn.typed).toBe(false);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("dashboard-fresh-sign-in")).toBeNull();
});

it("keeps a wrong answer beside the password and Cancel clears it without retrying", async () => {
  const { el, api, result, signIn } = await open();
  api.confirmFreshSignIn.mockRejectedValue({ code: "password.invalid", status: 401 });
  const field = signIn.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    "wt-input[name=current-password]",
  )!;
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "wrong password" } }));
  await signIn.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-proof]")!.click();
  await expect.poll(() => field.error).not.toBe("");
  await expect
    .poll(
      () =>
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
          "[data-test=confirm-proof]",
        )!.disabled,
    )
    .toBe(false);
  el.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!.click();
  expect(await result).toBe(false);
  expect(api.confirmFreshSignIn).toHaveBeenCalledTimes(1);
  expect(signIn.typed).toBe(false);
});

it("keeps Continue disabled when the profile cannot be read after a passkey refusal", async () => {
  const { el, api, signIn, stop, result } = await open({
    ...profileWithPasskey,
    hasPassword: false,
  });
  api.freshSignInPasskeyOptions.mockRejectedValueOnce({
    code: "passkey.not_registered",
    status: 409,
  });
  api.getProfile.mockRejectedValueOnce({ code: "connection.failed" });
  const root = signIn.shadowRoot!;
  await userEvent.click(root.querySelector<HTMLElement>("[data-test=use-passkey]")!);
  await expect.poll(() => root.querySelector("[data-first-read-failed]")).not.toBeNull();
  const proceed = () =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=confirm-proof]");
  expect(proceed()?.disabled).toBe(true);
  await userEvent.click(root.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await expect.poll(() => proceed()?.disabled).toBe(false);
  expect(api.freshSignInPasskeyOptions).toHaveBeenCalledOnce();
  stop.abort();
  expect(await result).toBe(false);
});

it("keeps the Set password refusal close to the title in a window wide enough for the sentence", async () => {
  setLocale("en-GB");
  // Wide enough for the dialog's compact width, which holds the sentence on one line in the phone
  // font.
  const viewport = [innerWidth, innerHeight] as const;
  const font = await loadPhoneFont();
  onTestFinished(async () => {
    document.fonts.delete(font);
    await page.viewport(...viewport);
  });
  await page.viewport(1024, 768);
  const { el, api, stop, result } = await open({ ...profileWithPasskey, hasTotp: true });
  el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
  el.onSetPassword = vi.fn();
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  const native = dialog.shadowRoot!.querySelector("dialog")!;
  await expect.poll(() => native.open).toBe(true);
  await document.fonts.ready;
  const signInWidth = native.getBoundingClientRect().width;

  api.getProfile.mockResolvedValue({ ...profile, hasPassword: false });
  api.liveData.invalidate([{ type: "persons" }]);
  await expect.poll(() => dialog.querySelector("[data-test=set-password]")).not.toBeNull();
  const row = dialog.querySelector("wt-form-actions")!;
  const refusal = await formMessageOf(row);
  expect(refusal?.textContent?.trim()).toBe("Your account has no password or passkey.");
  const title = dialog.shadowRoot!.querySelector("h2")!.getBoundingClientRect();
  const sentence = refusal!.getBoundingClientRect();
  const words = document.createRange();
  words.selectNodeContents(refusal!.querySelector(":scope > span")!);
  expect.soft(sentence.top - title.bottom).toBeCloseTo(16, 0);
  expect.soft(native.getBoundingClientRect().width).toBeGreaterThanOrEqual(signInWidth);
  expect.soft(words.getClientRects()).toHaveLength(1);

  stop.abort();
  expect(await result).toBe(false);
});

async function openSetPassword() {
  const opened = await open({ ...profile, hasPassword: false });
  const { el } = opened;
  const onSetPassword = vi.fn();
  el.onSetPassword = onSetPassword;
  const button = () =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=set-password]");
  await expect.poll(button).not.toBeNull();
  const message = async () =>
    (await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!))?.textContent?.trim();
  return { ...opened, onSetPassword, button, message };
}

it("a refused Set password keeps the window, the focus and a second try", async () => {
  const { el, api, result, onSetPassword, button, message } = await openSetPassword();
  const refused = "This box cannot send email. The temporary password was not sent.";
  api.requestPasswordReset.mockRejectedValueOnce({ code: "account_action.delivery_unavailable" });
  button()!.shadowRoot!.querySelector("button")!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(message).toBe(refused);
  expect(onSetPassword).not.toHaveBeenCalled();
  expect(el.shadowRoot!.activeElement).toBe(button());
  expect(button()!.loading).toBe(false);

  let accept!: () => void;
  api.requestPasswordReset.mockReturnValueOnce(new Promise<void>((done) => (accept = done)));
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => button()!.loading).toBe(true);
  expect(await message()).toBe("Your account has no password or passkey.");
  expect(el.shadowRoot!.querySelector("wt-button[slot=cancel]")!.matches("[disabled]")).toBe(false);
  accept();
  expect(await result).toBe(false);
  expect(onSetPassword).toHaveBeenCalledExactlyOnceWith("marta@example.test");
});

it("a refused passkey gives way to the missing password once the account has no way in", async () => {
  const { el, api, signIn, stop, result } = await open({
    ...profileWithPasskey,
    hasPassword: false,
  });
  el.onSetPassword = vi.fn();
  api.freshSignInPasskeyOptions.mockRejectedValueOnce({
    code: "passkey.not_registered",
    status: 409,
  });
  api.getProfile.mockResolvedValue({ ...profile, hasPassword: false });
  await userEvent.click(signIn.shadowRoot!.querySelector("[data-test=use-passkey]")!);
  await expect.poll(() => el.shadowRoot!.querySelector("[data-test=set-password]")).not.toBeNull();
  const line = await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!);
  expect(line?.textContent?.trim()).toBe("Your account has no password or passkey.");
  stop.abort();
  expect(await result).toBe(false);
});

it("a Set password refusal stays through later profile reads and goes when the window closes", async () => {
  const { el, api, signIn, stop, result, button, message } = await openSetPassword();
  const refused = "This box cannot send email. The temporary password was not sent.";
  api.requestPasswordReset.mockRejectedValueOnce({ code: "account_action.delivery_unavailable" });
  await userEvent.click(button()!);
  await expect.poll(message).toBe(refused);
  api.liveData.invalidate([{ type: "persons" }]);
  await expect.poll(() => api.getProfile.mock.calls.length).toBe(2);
  await expect.poll(message).toBe(refused);
  api.getProfile.mockRejectedValueOnce({ code: "connection.failed" });
  api.liveData.invalidate([{ type: "persons" }]);
  await expect.poll(() => signIn.ways).toBeNull();
  await userEvent.click(signIn.shadowRoot!.querySelector("[data-first-read-retry]")!);
  await expect.poll(button).not.toBeNull();
  expect(await message()).toBe(refused);
  stop.abort();
  expect(await result).toBe(false);
  const again = new AbortController();
  const reopened = el.show(again.signal);
  await expect.poll(button).not.toBeNull();
  expect(await message()).toBe("Your account has no password or passkey.");
  again.abort();
  expect(await reopened).toBe(false);
});

it("a Set password refusal follows a change of language", async () => {
  const { api, stop, result, button, message } = await openSetPassword();
  const code = "account_action.delivery_unavailable";
  api.requestPasswordReset.mockRejectedValueOnce({ code });
  await userEvent.click(button()!);
  const english = "This box cannot send email. The temporary password was not sent.";
  await expect.poll(message).toBe(english);
  setLocale("es-ES");
  const spanish = codeMessage(code);
  expect(spanish).not.toBe(english);
  await expect.poll(message).toBe(spanish);
  stop.abort();
  expect(await result).toBe(false);
});

it.each(["cancel", "escape"] as const)(
  "closing by %s wins over a Set password request accepted just after",
  async (reason) => {
    const { el, api, result, onSetPassword, button } = await openSetPassword();
    let accept!: () => void;
    api.requestPasswordReset.mockReturnValueOnce(new Promise<void>((done) => (accept = done)));
    button()!.click();
    await expect.poll(() => button()!.loading).toBe(true);
    if (reason === "cancel")
      el.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!.click();
    else expect(await el.shadowRoot!.querySelector("wt-dialog")!.requestClose(reason)).toBe(true);
    accept();
    expect(await result).toBe(false);
    expect(onSetPassword).not.toHaveBeenCalled();
  },
);

it("two quick presses on Set password ask for one email", async () => {
  const { api, result, onSetPassword, button } = await openSetPassword();
  button()!.click();
  button()!.click();
  expect(await result).toBe(false);
  expect(api.requestPasswordReset).toHaveBeenCalledExactlyOnceWith("marta@example.test");
  expect(onSetPassword).toHaveBeenCalledOnce();
});

it.each(["accepted", "refused"])(
  "a window opened again ignores the earlier Set password being %s",
  async (answer) => {
    const { el, api, stop, result, onSetPassword, button, message } = await openSetPassword();
    let settle!: () => void;
    api.requestPasswordReset.mockReturnValueOnce(
      new Promise<void>((resolve, reject) => {
        settle = answer === "accepted" ? resolve : () => reject({ code: "connection.failed" });
      }),
    );
    button()!.click();
    stop.abort();
    expect(await result).toBe(false);
    const again = new AbortController();
    const reopened = el.show(again.signal);
    await expect.poll(button).not.toBeNull();
    settle();
    await new Promise((done) => setTimeout(done, 0));
    expect(onSetPassword).not.toHaveBeenCalled();
    expect(await message()).toBe("Your account has no password or passkey.");
    again.abort();
    expect(await reopened).toBe(false);
  },
);

function stubPasskey() {
  vi.spyOn(navigator.credentials, "get").mockResolvedValue({
    id: "cred-mine",
    rawId: new Uint8Array([1]).buffer,
    type: "public-key",
    authenticatorAttachment: "platform",
    response: {
      clientDataJSON: new Uint8Array([2]).buffer,
      authenticatorData: new Uint8Array([3]).buffer,
      signature: new Uint8Array([4]).buffer,
      userHandle: null,
    },
    getClientExtensionResults: () => ({}),
  } as unknown as PublicKeyCredential);
}

const confirmations = [
  { way: "password", own: profile },
  { way: "passkey", own: profileWithPasskey },
] as const;

/** Presses the confirmation and holds the box's answer until `accept`. */
async function sendConfirmation({ way, own }: (typeof confirmations)[number]) {
  stubPasskey();
  const opened = await open(own);
  const { el, api, signIn } = opened;
  let accept!: () => void;
  api.confirmFreshSignIn.mockReturnValueOnce(new Promise<void>((done) => (accept = done)));
  api.freshSignInPasskeyOptions.mockResolvedValue({
    challengeHandle: "h1",
    options: { challenge: "AQID" },
  });
  if (way === "password")
    signIn
      .shadowRoot!.querySelector("wt-input[name=current-password]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "correct password" } }));
  await el.updateComplete;
  (way === "passkey"
    ? signIn.shadowRoot!.querySelector<HTMLElement>("[data-test=use-passkey]")!
    : el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-proof]")!
  ).click();
  await expect.poll(() => api.confirmFreshSignIn.mock.calls.length).toBe(1);
  return { ...opened, accept };
}

for (const reason of ["cancel", "escape"] as const)
  it.each(confirmations)(
    `a $way accepted just after closing by ${reason} does not carry on`,
    async (confirmation) => {
      const { el, result, accept } = await sendConfirmation(confirmation);
      if (reason === "cancel")
        el.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!.click();
      else expect(await el.shadowRoot!.querySelector("wt-dialog")!.requestClose(reason)).toBe(true);
      accept();
      expect(await result).toBe(false);
    },
  );

it.each(confirmations)("a $way accepted without Cancel carries on", async (confirmation) => {
  const { result, accept } = await sendConfirmation(confirmation);
  accept();
  expect(await result).toBe(true);
});

it.each(confirmations)(
  "a window opened again ignores the earlier $way being accepted",
  async (confirmation) => {
    const { el, stop, result, accept } = await sendConfirmation(confirmation);
    stop.abort();
    expect(await result).toBe(false);
    const again = new AbortController();
    const answered = vi.fn();
    const reopened = el.show(again.signal);
    void reopened.then(answered);
    accept();
    await new Promise((done) => setTimeout(done, 0));
    expect(answered).not.toHaveBeenCalled();
    again.abort();
    expect(await reopened).toBe(false);
  },
);

it("Enter on the passkey button confirms through the shared endpoint using the real browser library", async () => {
  stubPasskey();
  const { api, result, signIn } = await open(profileWithPasskey);
  api.freshSignInPasskeyOptions.mockResolvedValue({
    challengeHandle: "h1",
    options: { challenge: "AQID" },
  });
  const button = signIn
    .shadowRoot!.querySelector("[data-test=use-passkey]")!
    .shadowRoot!.querySelector("button")!;
  button.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => navigator.credentials.get).toHaveBeenCalledTimes(1);
  expect(await result).toBe(true);
  expect(api.confirmFreshSignIn).toHaveBeenCalledWith(
    expect.objectContaining({
      method: "passkey",
      challengeHandle: "h1",
      response: expect.objectContaining({ id: "cred-mine" }),
    }),
  );
});

it.each([
  [
    "en-GB",
    "Enter a current code from your authenticator app; recovery codes cannot be used to go live.",
  ],
  [
    "es-ES",
    "Introduce un código actual de tu app de autenticación; un código de recuperación no permite pasar a En vivo.",
  ],
] as const)("refuses a recovery code to go live in %s", async (locale, sentence) => {
  setLocale(locale);
  const { el, api, stop, signIn } = await open(
    { ...profile, hasTotp: true },
    { allowRecoveryCode: false, goLive: true },
  );
  const field = (name: string) =>
    signIn.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`wt-input[name=${name}]`)!;
  await userEvent.fill(field("current-password").shadowRoot!.querySelector("input")!, "secret");
  await userEvent.fill(field("totp").shadowRoot!.querySelector("input")!, "ab12-cd34");
  await userEvent.click(el.shadowRoot!.querySelector("[data-test=confirm-proof]")!);
  await vi.waitFor(() => expect(field("totp").error).toBe(sentence));
  expect(api.confirmFreshSignIn).not.toHaveBeenCalled();
  stop.abort();
});
