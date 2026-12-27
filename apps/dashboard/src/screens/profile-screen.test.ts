import { useLocale } from "../testing/locale-setup.js";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget, expectNoA11yViolations } from "../widgets/test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import type { OwnProfile } from "../api/account-api.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import {
  authenticatorQuestionExpectedText,
  setupExpiredExpectedText,
} from "../i18n/authenticator-app-expected-words.js";
import type { ProfileScreen } from "./profile-screen.js";
import "./profile-screen.js";

useLocale("es-ES");

// Stub the hardware boundary so the real library can be imported in any order.
beforeEach(() => {
  vi.spyOn(navigator.credentials, "create").mockResolvedValue({
    id: "new-credential",
    rawId: new Uint8Array([1]).buffer,
    type: "public-key",
    authenticatorAttachment: "platform",
    response: {
      clientDataJSON: new Uint8Array([2]).buffer,
      attestationObject: new Uint8Array([3]).buffer,
      getTransports: () => ["internal"],
    },
    getClientExtensionResults: () => ({}),
    toJSON: vi.fn(),
  } as PublicKeyCredential);
});
let signalAll: MockInstance<typeof PublicKeyCredential.signalAllAcceptedCredentials>;
let signalDetails: MockInstance<typeof PublicKeyCredential.signalCurrentUserDetails>;
// The browser's own methods, replaced so no real password manager is told anything.
beforeEach(() => {
  signalAll = vi
    .spyOn(PublicKeyCredential, "signalAllAcceptedCredentials")
    .mockResolvedValue(undefined);
  signalDetails = vi
    .spyOn(PublicKeyCredential, "signalCurrentUserDetails")
    .mockResolvedValue(undefined);
});
afterEach(cleanupWidgets);
afterEach(() => vi.restoreAllMocks());

const registrationOptions = {
  challenge: "AQID",
  rp: { name: "Waitron", id: "localhost" },
  user: { id: "BAUG", name: "alex@example.com", displayName: "Alex" },
  pubKeyCredParams: [{ type: "public-key", alg: -7 }],
};
const PASSKEY_SIGNALS = {
  rpId: "localhost",
  userId: "BAUG",
  credentialIds: ["credential", "new-credential"],
  name: "alex@example.com",
  displayName: "Alex",
};
function apiStub(overrides: Record<string, unknown> = {}) {
  return {
    getProfile: vi.fn().mockResolvedValue({
      displayName: "Alex",
      firstNames: "Alex",
      lastNames: "Rivera",
      telephone: "+34 600 000 000",
      email: "alex@example.com",
      pendingEmail: null,
      locale: "en-GB",
      hasPin: true,
      hasPassword: true,
      hasTotp: false,
      hasGoogle: false,
      passkeySignals: PASSKEY_SIGNALS,
      passkeys: [
        {
          id: "credential",
          createdAt: "2026-09-09T12:00:00Z",
          lastUsedAt: null,
          worksHere: true,
          provider: null,
        },
      ],
    }),
    getGoogleConfig: vi.fn().mockResolvedValue({
      configured: true,
      privacyNoticeUrl: "https://restaurant.example/privacy",
    }),
    beginGoogleLink: vi.fn().mockResolvedValue({
      authorizationUrl: "https://accounts.google.test/link",
    }),
    saveProfile: vi.fn().mockResolvedValue({ emailVerificationSent: false }),
    confirmProfileEmail: vi.fn().mockResolvedValue({ email: "new@example.com" }),
    changePassword: vi.fn().mockResolvedValue(undefined),
    changePin: vi.fn().mockResolvedValue(undefined),
    beginTotp: vi.fn().mockResolvedValue({
      enrollmentId: "11111111-1111-4111-8111-111111111111",
      secret: "SECRET",
      uri: "otpauth://totp/Waitron:test",
      expiresAt: "2026-09-09T12:10:00Z",
    }),
    finishTotp: vi
      .fn()
      .mockResolvedValue({ codes: Array.from({ length: 10 }, (_, i) => `CODE-${i}`) }),
    regenerateRecoveryCodes: vi.fn().mockResolvedValue({ codes: ["NEW-CODE"] }),
    removePasskey: vi.fn().mockResolvedValue(undefined),
    passkeyRegisterOptions: vi
      .fn()
      .mockResolvedValue({ challengeHandle: "handle", options: registrationOptions }),
    passkeyRegisterVerify: vi.fn().mockResolvedValue({ credentialId: "new-credential" }),
    passkeySignals: vi.fn().mockResolvedValue(PASSKEY_SIGNALS),
    disableTotp: vi.fn().mockResolvedValue(undefined),
    unlinkGoogle: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}
async function flush(el: ProfileScreen) {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}
async function mount(overrides: Record<string, unknown> = {}) {
  const api = apiStub(overrides);
  const { el, host } = await mountWidget<ProfileScreen>("dashboard-profile-screen", {
    api: api as unknown as DashboardApi,
    navigate: vi.fn(),
  });
  await flush(el);
  return { el, host, api };
}
async function click(el: ProfileScreen, action: string) {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${action}]`)!.click();
  await flush(el);
}
// The Edit button lives in dashboard-app.ts, so the tests call the entry point it uses.
async function editDetails(el: ProfileScreen) {
  el.editDetails();
  await flush(el);
}
/** The modal's one message about a failed submission; "" when there is none. */
async function bottomOf(el: ProfileScreen): Promise<string> {
  const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}
/** The message under Passkeys; "" when there is none. */
function passkeyRefusal(el: ProfileScreen): string {
  return el.shadowRoot!.querySelector("[data-test=start-error-passkey]")?.textContent?.trim() ?? "";
}
function input(el: ProfileScreen, name: string, value: string) {
  el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>(
    `wt-input[name=${name}]`,
  )!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
}

describe("your profile", () => {
  it.each(["ca-ES", "ca-ES-valencia"])(
    "matches the spoken data-copy action in %s",
    async (locale) => {
      setLocale(locale);
      const { el } = await mount();
      const button = el.shadowRoot!.querySelector('[data-test="download-data-copy"]')!;
      const label = t("profile.data_copy_download");
      await expect.element(page.getByRole("button", { name: label, exact: true })).toBeVisible();
      expect(label.startsWith(button.textContent!.trim() + " ")).toBe(true);
    },
  );

  it("shows missing names before Edit, marks missing fields on the first edited save, then saves them", async () => {
    const profile = await apiStub().getProfile();
    const { el, api } = await mount({
      getProfile: vi.fn().mockResolvedValue({ ...profile, firstNames: null, lastNames: " " }),
    });
    expect(el.shadowRoot!.querySelector("wt-modal")?.open).toBeFalsy();
    el.style.setProperty("--wt-color-warning", "rgb(17, 22, 33)");
    const names = [...el.shadowRoot!.querySelectorAll(".row .field-value")].slice(0, 2);
    for (const name of names)
      expect(getComputedStyle(name.firstElementChild!).color).toBe("rgb(17, 22, 33)");
    expect(names.map((name) => name.textContent?.trim())).toEqual([
      t("profile.missing"),
      t("profile.missing"),
    ]);
    await editDetails(el);
    for (const name of ["firstNames", "lastNames"]) {
      const field = el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>(
        `wt-input[name=${name}]`,
      )!;
      expect(field.error).toBe("");
      expect(field.required).toBe(true);
    }
    expect(
      el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>("wt-input[name=displayName]")!
        .error,
    ).toBe("");
    expect(
      el.shadowRoot!.querySelector<import("@waitron/ui").WtButton>("[data-test=save]")!.disabled,
    ).toBe(true);
    input(el, "displayName", "Alex R.");
    await flush(el);
    expect(
      el.shadowRoot!.querySelector<import("@waitron/ui").WtButton>("[data-test=save]")!.disabled,
    ).toBe(false);
    await click(el, "save");
    expect(
      el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>("[name=firstNames]")!.error,
    ).toBe(t("form.first_names_required"));
    expect(
      el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>("[name=lastNames]")!.error,
    ).toBe(t("form.last_names_required"));
    expect(api.saveProfile).not.toHaveBeenCalled();
    input(el, "firstNames", "Alex");
    input(el, "lastNames", "Rivera");
    await click(el, "save");
    expect(api.saveProfile).toHaveBeenCalledWith(
      expect.objectContaining({ firstNames: "Alex", lastNames: "Rivera" }),
    );
    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
  });

  it("renders your details and passkeys accessibly", async () => {
    const { el, host } = await mount();
    expect(el.shadowRoot!.textContent).toContain("alex@example.com");
    expect(el.shadowRoot!.querySelector('[data-test="add-passkey"]')).not.toBeNull();
    expect(el.shadowRoot!.querySelector('[data-test="close-profile"]')).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLAnchorElement>('[data-test="privacy-notice"]')!.href,
    ).toBe("https://restaurant.example/privacy");
    await expectNoA11yViolations(host);
  });

  it("shows Add passkey in Security and hides it with the panel", async () => {
    const { el } = await mount();
    const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
    expect(el.shadowRoot!.querySelector('[data-test="add-passkey"]')!.checkVisibility()).toBe(
      false,
    );
    tabs.shadowRoot!.querySelector<HTMLElement>('[role="tab"][data-key="security"]')!.click();
    await flush(el);
    expect(tabs.querySelector('[slot="actions"] [data-test="add-passkey"]')).toBeNull();
    expect(tabs.querySelector('[slot="security"] [data-test="add-passkey"]')).not.toBeNull();
    expect(el.shadowRoot!.querySelector('[data-test="add-passkey"]')!.checkVisibility()).toBe(true);
  });

  it.each([
    { locale: "en-GB", width: 310 },
    { locale: "en-GB", width: 390 },
    { locale: "es-ES", width: 310 },
    { locale: "es-ES", width: 390 },
  ])(
    "keeps the Passkeys heading level with Add passkey on a $width px screen, its whole tab in view ($locale)",
    async ({ locale, width }) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const { el, host } = await mount();
        host.style.width = `${width}px`;
        const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
        tabs.shadowRoot!.querySelector<HTMLElement>('[role="tab"][data-key="security"]')!.click();
        await flush(el);
        await tabs.updateComplete;
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const strip = tabs.shadowRoot!.querySelector("[role=tablist]")!.getBoundingClientRect();
        const selected = tabs
          .shadowRoot!.querySelector('[aria-selected="true"]')!
          .getBoundingClientRect();
        const add = tabs.querySelector('[slot="security"] [data-test="add-passkey"]')!;
        const action = add.getBoundingClientRect();
        const heading = add
          .closest(".action-row")!
          .querySelector(".field-label")!
          .getBoundingClientRect();
        expect(selected.left).toBeGreaterThanOrEqual(strip.left - 1);
        expect(selected.width).toBeLessThanOrEqual(strip.width);
        expect(selected.right).toBeLessThanOrEqual(strip.right + 1);
        expect(
          Math.abs(action.top + action.height / 2 - (heading.top + heading.height / 2)),
        ).toBeLessThanOrEqual(1);
      } finally {
        setLocale(before);
      }
    },
  );

  it("shows shapes while waiting and retries both failed reads from the account window", async () => {
    let refuse!: (reason: unknown) => void;
    const pending = new Promise<OwnProfile>((_, reject) => {
      refuse = reject;
    });
    const stub = apiStub();
    const down = { code: "connection.failed" };
    const api = apiStub({
      getProfile: vi.fn().mockReturnValueOnce(pending).mockImplementation(stub.getProfile),
      getGoogleConfig: vi.fn().mockRejectedValueOnce(down).mockImplementation(stub.getGoogleConfig),
    });
    const { el: modal } = await mountWidget<HTMLElementTagNameMap["wt-modal"]>("wt-modal", {
      heading: t("profile.title"),
      open: true,
    });
    const el = document.createElement("dashboard-profile-screen");
    el.api = api as unknown as DashboardApi;
    modal.append(el);
    const root = el.shadowRoot!;
    await vi.waitFor(() => expect(root.querySelector("wt-placeholder")).not.toBeNull());
    refuse({ code: "server.internal", status: 500 });
    await flush(el);
    expect(root.querySelector("wt-placeholder")).toBeNull();
    expect(root.querySelectorAll("[data-first-read-failed]")).toHaveLength(1);
    expect(root.textContent).toContain(readStateCopy(currentLocale()).unreachable);
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(modal.shadowRoot!.activeElement?.localName).toBe("h2"));
    expect(root.textContent).toContain("alex@example.com");
    expect(api.getProfile).toHaveBeenCalledTimes(2);
    expect(api.getGoogleConfig).toHaveBeenCalledTimes(2);
  });
  it("names the failed profile read", async () => {
    const { el } = await mount({
      getProfile: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
    });
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("profile.load_failed"));
  });
  it.each(["change-password", "remove-passkey"])(
    "retries Google settings alone inside %s without losing the action",
    async (action) => {
      const { el, api } = await mount({
        getGoogleConfig: vi
          .fn()
          .mockRejectedValueOnce({ code: "server.internal", status: 500 })
          .mockResolvedValue({ configured: true }),
      });
      const root = el.shadowRoot!;
      expect(root.textContent).toContain(t("profile.google_load_failed"));
      await click(el, action);
      if (action === "change-password") input(el, "password", "draft-value");
      const modal =
        action === "remove-passkey"
          ? root.querySelector("wt-delete-dialog")!.shadowRoot!.querySelector("wt-modal")!
          : root.querySelector("wt-modal")!;
      root.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
      await userEvent.keyboard("{Enter}");
      await vi.waitFor(() => expect(modal.shadowRoot!.activeElement?.localName).toBe("h2"));
      expect(api.getGoogleConfig).toHaveBeenCalledTimes(2);
      expect(api.getProfile).toHaveBeenCalledTimes(1);
      expect(root.querySelector("[data-first-read-failed]")).toBeNull();
      if (action === "remove-passkey")
        expect(root.querySelector("wt-delete-dialog")!.open).toBe(true);
      else
        expect(root.querySelector("wt-input[name=password]")).toHaveProperty(
          "value",
          "draft-value",
        );
    },
  );
  it("keeps the initial auxiliary-read refusal without opening incomplete details", async () => {
    const profile = await apiStub().getProfile();
    const { el } = await mount({
      getProfile: vi.fn().mockResolvedValue({ ...profile, firstNames: null }),
      getGoogleConfig: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
    expect(el.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent).toContain(
      readStateCopy(currentLocale()).unreachable,
    );
  });
  it("replaces the details rows with Edit inside the current tab", async () => {
    const { el } = await mount();
    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    expect(modal.open).toBe(false);
    await editDetails(el);
    expect(modal.open).toBe(false);
    expect(el.shadowRoot!.querySelector("[slot=details] [name=email]")).toHaveProperty(
      "value",
      "alex@example.com",
    );
    expect(el.shadowRoot!.querySelector("[data-test=change-pin]")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-tabs")).not.toBeNull();
    await click(el, "cancel");
    expect(modal.open).toBe(false);
  });
  it("a stale close from the previous modal leaves the passkey confirmation open", async () => {
    // The late "close" is dispatched by hand, so the race does not depend on timing.
    const { el } = await mount();
    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    await click(el, "change-password");
    // Both clicks land before Lit renders either transition, so Cancel's own "close" has not fired.
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=remove-passkey]")!.click();
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    const heading = t("profile.remove_passkey").replace(
      "{name}",
      t("profile.passkey_number").replace("{number}", "1"),
    );
    expect(question.open).toBe(true);
    expect(question.copy?.heading).toBe(heading);
    // The delayed "close" this Cancel caused, arriving only now — it must not undo "remove".
    modal.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await flush(el);
    expect(question.open).toBe(true);
    expect(question.copy?.heading).toBe(heading);
  });
  it("keeps the reset-password hint for a Google-only account that cannot confirm", async () => {
    const { el } = await mount({
      getProfile: vi.fn().mockResolvedValue({
        ...(await apiStub().getProfile()),
        hasPassword: false,
        hasGoogle: true,
        passkeys: [],
      }),
    });
    expect(el.shadowRoot!.querySelector("[data-test=change-password]")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("profile.password_recovery"));
  });
  it("keeps a passkey from another address listed without offering Add password", async () => {
    const own = await apiStub().getProfile();
    const passkeys = [{ ...own.passkeys[0], worksHere: false }];
    const { el } = await mount({
      getProfile: vi.fn().mockResolvedValue({ ...own, hasPassword: false, passkeys }),
    });
    expect(el.shadowRoot!.querySelector("[data-test=remove-passkey]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=change-password]")).toBeNull();
  });

  it("lets a passwordless account set a password through confirmation", async () => {
    const { el, api, host } = await mount({
      getProfile: vi
        .fn()
        .mockResolvedValue({ ...(await apiStub().getProfile()), hasPassword: false }),
    });
    expect(el.shadowRoot!.querySelector('[data-test="change-password"]')).not.toBeNull();

    expect(el.shadowRoot!.textContent).toContain(t("login.password"));
    await click(el, "change-password");
    expect(el.shadowRoot!.querySelector("wt-modal")!.heading).toBe(t("profile.add_password"));
    input(el, "password", "replacement password");
    input(el, "confirmPassword", "replacement password");
    await click(el, "save");
    expect(api.changePassword).toHaveBeenCalledWith({ password: "replacement password" });
    await expectNoA11yViolations(host);
  });
  it("labels a passkey by its provider, or a localised number when the provider is unknown", async () => {
    const { el, api } = await mount();
    const profile = await api.getProfile();
    Object.assign(el, {
      profile: {
        ...profile,
        passkeys: [
          { ...profile.passkeys[0], provider: "iCloud Keychain" },
          { ...profile.passkeys[0], id: "other", provider: null },
        ],
      },
    });
    await flush(el);
    const labels = [...el.shadowRoot!.querySelectorAll(".passkey-text")].map(
      (row) => row.textContent,
    );
    const key = el.shadowRoot!.querySelector(".passkey-text")!;
    const value = el.shadowRoot!.querySelector(".field-value")!;
    expect(getComputedStyle(key).fontWeight).toBe(getComputedStyle(value).fontWeight);
    expect(getComputedStyle(key).color).toBe(getComputedStyle(value).color);
    expect(labels[0]).toContain("iCloud Keychain");
    expect(labels[1]).toContain("Llave de acceso 2");
    const buttons = [...el.shadowRoot!.querySelectorAll("[data-test=remove-passkey]")];
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      t("profile.remove_passkey_name").replace("{name}", "iCloud Keychain"),
      t("profile.remove_passkey_name").replace("{name}", "Llave de acceso 2"),
    ]);
  });
  it("names a passkey's Remove button by a name holding a replacement pattern as written", async () => {
    const { el, api } = await mount();
    const profile = await api.getProfile();
    Object.assign(el, {
      profile: { ...profile, passkeys: [{ ...profile.passkeys[0], provider: "Laptop $&" }] },
    });
    await flush(el);
    expect(
      el.shadowRoot!.querySelector("[data-test=remove-passkey]")!.getAttribute("aria-label"),
    ).toBe(t("profile.remove_passkey_name").split("{name}").join("Laptop $&"));
  });
  describe("each passkey's provider and last use", () => {
    beforeEach(() => vi.setSystemTime(new Date("2026-10-01T12:00:00Z")));
    afterEach(() => vi.useRealTimers());

    const used = {
      id: "used",
      createdAt: "2026-09-09T12:00:00Z",
      lastUsedAt: "2026-09-28T08:30:00Z",
      provider: "Google Password Manager",
    };
    const neverUsed = {
      id: "never",
      createdAt: "2026-09-10T12:00:00Z",
      lastUsedAt: null,
      provider: null,
    };
    async function rows(passkeys: unknown[]): Promise<string[]> {
      const profile = await apiStub().getProfile();
      const { el } = await mount({
        getProfile: vi.fn().mockResolvedValue({ ...profile, passkeys }),
      });
      return [...el.shadowRoot!.querySelectorAll(".passkey-item")].map((row) => row.textContent!);
    }

    it.each([
      ["en-GB", "Last used 28 Sep 08:30"],
      ["es-ES", "Último uso: 28 sep 08:30"],
    ])("says when a passkey last signed in, or that it never has (%s)", async (locale, text) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const [first, second] = await rows([used, neverUsed]);
        expect(first).toContain(text);
        expect(first).not.toContain(t("profile.passkey_never_used"));
        expect(second).toContain(t("profile.passkey_never_used"));
      } finally {
        setLocale(before);
      }
    });

    it.each([
      ["en-GB", "Last used Yesterday 09:05", "Last used Yesterday 17:40"],
      ["es-ES", "Último uso: Ayer 09:05", "Último uso: Ayer 17:40"],
    ])(
      "tells apart two passkeys from one password manager used on the same day (%s)",
      async (locale, morning, evening) => {
        const before = currentLocale();
        setLocale(locale);
        try {
          const sameDay = {
            createdAt: "2026-09-30T08:00:00Z",
            provider: "Google Password Manager",
          };
          const [first, second] = await rows([
            { ...sameDay, id: "replaced", lastUsedAt: "2026-09-30T09:05:00Z" },
            { ...sameDay, id: "current", lastUsedAt: "2026-09-30T17:40:00Z" },
          ]);
          expect(first).toContain("Google Password Manager");
          expect(first).toContain(morning);
          expect(second).toContain("Google Password Manager");
          expect(second).toContain(evening);
          expect(first).not.toContain(evening);
          expect(second).not.toContain(morning);
        } finally {
          setLocale(before);
        }
      },
    );

    it.each([
      ["en-GB", "Last used Yesterday 17:40"],
      ["es-ES", "Último uso: Ayer 17:40"],
    ])("keeps the last-use phrase on one line at phone width (%s)", async (locale, phrase) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const profile = await apiStub().getProfile();
        const { el, host } = await mount({
          getProfile: vi.fn().mockResolvedValue({
            ...profile,
            passkeys: [{ ...used, lastUsedAt: "2026-09-30T17:40:00Z" }],
          }),
        });
        host.style.width = "390px";
        const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
        tabs.shadowRoot!.querySelector<HTMLElement>("[role=tab][data-key=security]")!.click();
        await flush(el);
        const meta = el.shadowRoot!.querySelector(".passkey-item")!;
        const range = document.createRange();
        const walker = document.createTreeWalker(meta, NodeFilter.SHOW_TEXT);
        let found = false;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const at = node.textContent!.indexOf(phrase);
          if (at === -1) continue;
          range.setStart(node, at);
          range.setEnd(node, at + phrase.length);
          found = true;
        }
        expect(found).toBe(true);
        expect(new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size).toBe(
          1,
        );
        expect(meta.getBoundingClientRect().height).toBeGreaterThan(
          range.getBoundingClientRect().height,
        );
      } finally {
        setLocale(before);
      }
    });

    it("names the password manager once when known, and none it does not know", async () => {
      const [first, second] = await rows([used, neverUsed]);
      expect(first).toContain("Google Password Manager");
      expect(second).not.toContain("Google Password Manager");
      expect(first!.split("Google Password Manager")).toHaveLength(2);
    });
  });

  it.each([true, false])(
    "keeps Remove only for linked Google accounts and shows authenticator status (enabled %s)",
    async (enabled) => {
      const { el } = await mount({
        getProfile: vi.fn().mockResolvedValue({
          ...(await apiStub().getProfile()),
          hasGoogle: enabled,
          hasTotp: enabled,
        }),
        getGoogleConfig: vi.fn().mockResolvedValue({ configured: false }),
      });
      const signIn = el.shadowRoot!.querySelector('[slot="security"]')!;
      expect(signIn.querySelector("[data-test=setup-google]")).toBeNull();
      expect(!!signIn.querySelector("[data-test=unlink-google]")).toBe(enabled);
      const action = signIn.querySelector(
        enabled ? "[data-test=recovery-codes]" : "[data-test=setup-authenticator]",
      )!;
      expect(
        action.closest(".action-row")!.querySelector(".field-value")!.textContent?.trim(),
      ).toBe(t(enabled ? "profile.authenticator_enabled" : "profile.authenticator_hint"));
    },
  );

  it("starts Google linking when the installation is configured", async () => {
    const { el, api } = await mount();
    await click(el, "setup-google");
    expect(api.beginGoogleLink).toHaveBeenCalledWith({});
    expect(el.navigate as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(
      "https://accounts.google.test/link",
    );
  });
  it("validates details and lets you cancel edits without saving", async () => {
    const { el, api } = await mount();
    await editDetails(el);
    input(el, "displayName", "");
    input(el, "email", "bad");
    await click(el, "save");
    expect(api.saveProfile).not.toHaveBeenCalled();
    expect(
      el.shadowRoot!.querySelector("wt-input[name=displayName]")!.getAttribute("error"),
    ).toBeTruthy();
    expect(
      el.shadowRoot!.querySelector("wt-input[name=email]")!.getAttribute("error"),
    ).toBeTruthy();
    await click(el, "cancel");
    expect(el.shadowRoot!.textContent).toContain("alex@example.com");
    await editDetails(el);
    input(el, "displayName", "Alex Updated");
    await click(el, "save");
    expect(api.saveProfile).toHaveBeenCalledWith({
      displayName: "Alex Updated",
      firstNames: "Alex",
      lastNames: "Rivera",
      telephone: "+34 600 000 000",
      email: "alex@example.com",
    });
  });
  it("holds the phone field to the same width as the inputs above it in the edit modal on a wide window", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(1280, 800);
    try {
      const { el } = await mount();
      await editDetails(el);
      const probe = document.createElement("div");
      probe.style.width = "var(--wt-form-max-width)";
      el.shadowRoot!.appendChild(probe);
      const form = probe.getBoundingClientRect().width;
      const body = el.shadowRoot!.querySelector("[slot=details]")!;
      expect(body.clientWidth).toBeGreaterThan(form);
      for (const selector of ["wt-input[name=firstNames]", "wt-input[name=telephone]"]) {
        const width = el.shadowRoot!.querySelector(selector)!.getBoundingClientRect().width;
        expect(width, selector).toBeCloseTo(form, 0);
      }
    } finally {
      await page.viewport(width, height);
    }
  });
  it("saves an email change through the shared confirmation without an inline password", async () => {
    const { el, api, host } = await mount();
    await editDetails(el);
    input(el, "email", "new@example.com");
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-input[name=currentPassword]")).toBeNull();
    await click(el, "save");
    expect(api.saveProfile).toHaveBeenCalledWith(
      expect.objectContaining({ email: "new@example.com" }),
    );
    expect(api.saveProfile.mock.calls[0]![0]).not.toHaveProperty("currentPassword");
    await expectNoA11yViolations(host);
  });
  it("shows a pending replacement address and confirms its emailed code", async () => {
    const { el, api } = await mount({
      getProfile: vi.fn().mockResolvedValue({
        displayName: "Alex",
        firstNames: "Alex",
        lastNames: "Rivera",
        telephone: null,
        email: "alex@example.com",
        pendingEmail: "new@example.com",
        passkeySignals: PASSKEY_SIGNALS,
        locale: "en-GB",
        hasPassword: true,
        hasTotp: false,
        hasGoogle: false,
        passkeys: [],
      }),
    });
    expect(el.shadowRoot!.textContent).toContain("new@example.com");
    const phone = el
      .shadowRoot!.querySelector("[data-test=confirm-email]")!
      .closest(".action-row")!.nextElementSibling!;
    expect(getComputedStyle(phone).borderTopWidth).toBe("1px");
    await click(el, "confirm-email");
    input(el, "setupCode", "123456");
    await click(el, "save");
    expect(api.confirmProfileEmail).toHaveBeenCalledWith("123456");
  });
  it("shows each new password independently and reopens with both fields masked", async () => {
    const { el, api } = await mount();
    await click(el, "change-password");
    input(el, "password", "replacement password");
    input(el, "confirmPassword", "replacement password");
    await el.updateComplete;
    const native = (name: string) =>
      el.shadowRoot!.querySelector(`wt-input[name=${name}]`)!.shadowRoot!.querySelector("input")!;
    await page.getByRole("button", { name: "Mostrar contraseña", exact: true }).click();
    expect(native("password").type).toBe("text");
    expect(native("confirmPassword").type).toBe("password");
    expect(api.changePassword).not.toHaveBeenCalled();

    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    const closed = new Promise<void>((resolve) =>
      modal.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    await click(el, "cancel");
    await closed;
    await click(el, "change-password");
    for (const name of ["password", "confirmPassword"]) {
      expect([native(name).type, native(name).value]).toEqual(["password", ""]);
    }
  });

  it("validates matching new passwords before the shared confirmation", async () => {
    const { el, api } = await mount();
    await click(el, "change-password");
    input(el, "password", "replacement password");
    input(el, "confirmPassword", "different");
    await click(el, "save");
    expect(api.changePassword).not.toHaveBeenCalled();
    input(el, "confirmPassword", "replacement password");
    await click(el, "save");
    expect(api.changePassword).toHaveBeenCalledWith({ password: "replacement password" });
  });
  it("changes the PIN after confirming the current login", async () => {
    const { el, api } = await mount();
    await click(el, "change-pin");

    input(el, "pin", "4321");
    input(el, "confirmPin", "4321");
    await click(el, "save");
    expect(api.changePin).toHaveBeenCalledWith({ pin: "4321" });
  });
  it.each([true, false])(
    "shows PIN status in details and password status in Sign-in (PIN set %s)",
    async (hasPin) => {
      const { el } = await mount({
        getProfile: vi.fn().mockResolvedValue({ ...(await apiStub().getProfile()), hasPin }),
      });
      const details = el.shadowRoot!.querySelector('[slot="details"]')!;
      expect(details.querySelectorAll(".row .field-value")[4]!.textContent!.trim()).toBe(
        "+34 600 000 000",
      );
      const pin = details.querySelector("[data-test=change-pin]");
      expect(pin).not.toBeNull();
      expect(pin!.parentElement!.querySelector(".field-value")!.textContent).toBe(
        t(hasPin ? "profile.pin_set" : "profile.pin_unset"),
      );
      const signIn = el.shadowRoot!.querySelector('[slot="security"]')!;
      expect(signIn.querySelector("[data-test=change-pin]")).toBeNull();
      expect(signIn.querySelector(".field-value")!.textContent).toBe(t("profile.password_set"));
    },
  );

  it("offers no PIN change where tillPin is off, keeping the password and passkeys", async () => {
    const { el } = await mount();
    expect(el.shadowRoot!.querySelector("[data-test=change-pin]")).not.toBeNull();
    el.tillPin = false;
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=change-pin]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=change-password]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=add-passkey]")).not.toBeNull();
  });
  it("adds a passkey for this session and confirms removal with current credentials", async () => {
    const warn = vi.spyOn(console, "warn");
    const { el, api } = await mount();
    await click(el, "add-passkey");
    await flush(el);
    expect(api.passkeyRegisterOptions).toHaveBeenCalledWith({});
    // The library warns if optionsJSON is omitted and its deprecated call shape is used.
    expect(warn).not.toHaveBeenCalled();
    expect(navigator.credentials.create).toHaveBeenCalledExactlyOnceWith({
      publicKey: {
        ...registrationOptions,
        challenge: new Uint8Array([1, 2, 3]).buffer,
        user: { ...registrationOptions.user, id: new Uint8Array([4, 5, 6]).buffer },
        excludeCredentials: undefined,
      },
      signal: expect.any(AbortSignal),
    });
    expect(api.passkeyRegisterVerify).toHaveBeenCalledWith({
      challengeHandle: "handle",
      response: {
        id: "new-credential",
        rawId: "AQ",
        type: "public-key",
        authenticatorAttachment: "platform",
        clientExtensionResults: {},
        response: {
          clientDataJSON: "Ag",
          attestationObject: "Aw",
          transports: ["internal"],
          publicKeyAlgorithm: undefined,
          publicKey: undefined,
          authenticatorData: undefined,
        },
      },
    });
    await click(el, "remove-passkey");
    el.shadowRoot!.querySelector("wt-delete-dialog")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!
      .click();
    await flush(el);
    expect(api.removePasskey).toHaveBeenCalledWith("credential", {});
  });
  it("tells the browser's password manager which passkeys are accepted after adding one and after removing one", async () => {
    const { el, api } = await mount();
    await click(el, "add-passkey");
    await flush(el);
    await flush(el);
    expect(api.getProfile).toHaveBeenCalledTimes(2);
    expect(api.passkeySignals).not.toHaveBeenCalled();
    expect(signalAll).toHaveBeenCalledExactlyOnceWith({
      rpId: "localhost",
      userId: "BAUG",
      allAcceptedCredentialIds: ["credential", "new-credential"],
    });
    expect(signalDetails).toHaveBeenCalledExactlyOnceWith({
      rpId: "localhost",
      userId: "BAUG",
      name: "alex@example.com",
      displayName: "Alex",
    });
    const profile = await apiStub().getProfile();
    api.getProfile.mockResolvedValue({
      ...profile,
      passkeySignals: { ...PASSKEY_SIGNALS, credentialIds: [] },
    });
    await click(el, "remove-passkey");
    el.shadowRoot!.querySelector("wt-delete-dialog")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!
      .click();
    await flush(el);
    expect(api.getProfile).toHaveBeenCalledTimes(3);
    expect(api.passkeySignals).not.toHaveBeenCalled();
    expect(signalAll).toHaveBeenCalledTimes(2);
    expect(signalAll).toHaveBeenLastCalledWith({
      rpId: "localhost",
      userId: "BAUG",
      allAcceptedCredentialIds: [],
    });
  });
  it.each(["details", "email", "auxiliary failure"])(
    "sends the reloaded profile after %s without a second signals read",
    async (change) => {
      const before = await apiStub().getProfile();
      const signals = {
        ...PASSKEY_SIGNALS,
        rpId: "configured.example.test",
        name: "confirmed@example.test",
        displayName: "Saved name",
        credentialIds: ["c2F2ZWQ"],
      };
      let answer!: (profile: OwnProfile) => void;
      const reloaded = new Promise<OwnProfile>((resolve) => {
        answer = resolve;
      });
      const liveData = new LiveData();
      const { el, api } = await mount({
        liveData,
        getProfile: vi
          .fn()
          .mockResolvedValueOnce({ ...before, pendingEmail: "new@example.com" })
          .mockReturnValue(reloaded),
      });
      try {
        if (change === "email") {
          await click(el, "confirm-email");
          input(el, "setupCode", "123456");
        } else {
          await editDetails(el);
          input(el, "displayName", "Saved name");
        }
        if (change === "auxiliary failure")
          api.getGoogleConfig.mockRejectedValue({ code: "connection.failed" });
        const updated = new Promise<void>((resolve) =>
          el.addEventListener("profile-updated", () => resolve(), { once: true }),
        );
        await click(el, "save");
        await vi.waitFor(() => expect(api.getProfile).toHaveBeenCalledTimes(2));
        expect(signalDetails).not.toHaveBeenCalled();
        expect(signalAll).not.toHaveBeenCalled();
        answer({ ...before, passkeySignals: signals });
        await updated;
        expect(signalDetails).toHaveBeenCalledExactlyOnceWith({
          rpId: signals.rpId,
          userId: signals.userId,
          name: signals.name,
          displayName: signals.displayName,
        });
        expect(signalAll).toHaveBeenCalledExactlyOnceWith({
          rpId: signals.rpId,
          userId: signals.userId,
          allAcceptedCredentialIds: signals.credentialIds,
        });
        expect(api.passkeySignals).not.toHaveBeenCalled();
        expect(api.getProfile).toHaveBeenCalledTimes(2);
      } finally {
        answer({ ...before, passkeySignals: signals });
        el.remove();
      }
    },
  );
  it("tells the password manager nothing when adding a passkey fails or another setting changes", async () => {
    const { el, api } = await mount({
      passkeyRegisterVerify: vi.fn().mockRejectedValue({ code: "passkey.challenge_expired" }),
    });
    await click(el, "add-passkey");
    await flush(el);
    await click(el, "change-pin");

    input(el, "pin", "4321");
    input(el, "confirmPin", "4321");
    await click(el, "save");
    await flush(el);
    expect(api.changePin).toHaveBeenCalledOnce();
    expect(api.passkeySignals).not.toHaveBeenCalled();
    expect(signalAll).not.toHaveBeenCalled();
    expect(signalDetails).not.toHaveBeenCalled();
  });
  it("sizes authenticator setup to its remaining contents", async () => {
    const { el } = await mount();
    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    await editDetails(el);
    expect(modal.hasAttribute("height")).toBe(false);
    await click(el, "cancel");
    await click(el, "setup-authenticator");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=authenticator-qr]")).not.toBeNull();
    expect(modal.getAttribute("size")).toBe("standard");
    expect(modal.hasAttribute("height")).toBe(false);
  });
  it.each(Object.entries(authenticatorQuestionExpectedText))(
    "links to an authenticator app in both shops in %s",
    async (locale, question) => {
      setLocale(locale);
      const { el, host } = await mount();
      expect(el.shadowRoot!.querySelector("[data-test=authenticator-apps]")).toBeNull();
      await click(el, "setup-authenticator");
      await flush(el);
      const line = el.shadowRoot!.querySelector("[data-test=authenticator-apps]")!;
      expect(line).not.toBeNull();
      expect(line.textContent!.replace(/\s+/g, " ").trim()).toBe(
        `${question} Google Authenticator: App Store · Google Play`,
      );
      const links = [...line.querySelectorAll("a")];
      expect(links.map((a) => [a.textContent, a.href, a.target, a.rel])).toEqual([
        [
          "App Store",
          "https://apps.apple.com/app/google-authenticator/id388497605",
          "_blank",
          "noopener noreferrer",
        ],
        [
          "Google Play",
          "https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2",
          "_blank",
          "noopener noreferrer",
        ],
      ]);
      const { innerWidth, innerHeight } = window;
      await page.viewport(390, 844);
      try {
        const [appStore, googlePlay] = links.map((link) => link.getBoundingClientRect());
        expect(appStore!.top).toBe(googlePlay!.top);
        for (const box of [appStore!, googlePlay!]) {
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
        }
      } finally {
        await page.viewport(innerWidth, innerHeight);
      }
      for (const link of links) {
        await expect.element(page.elementLocator(link)).toHaveAccessibleName(
          fill("customer_menu.link_new_tab", {
            label: `Google Authenticator: ${link.textContent}`,
          }),
        );
      }
      await expectNoA11yViolations(host);
    },
  );
  it("sets up an authenticator and shows recovery codes once", async () => {
    const { el, api } = await mount();
    await click(el, "setup-authenticator");
    await flush(el);
    expect(api.beginTotp).toHaveBeenCalledWith({});
    const qr = el.shadowRoot!.querySelector<HTMLImageElement>("[data-test=authenticator-qr]")!;
    expect(qr.src).toMatch(/^data:image\/png;base64,/);
    expect(qr.alt).toBe(t("profile.authenticator_qr_alt"));
    const dialog = el.shadowRoot!.querySelector("wt-modal")!;
    const fallback = dialog.querySelector("wt-disclosure")!;
    expect(fallback.open).toBe(false);
    await expect
      .element(page.elementLocator(fallback.shadowRoot!.querySelector("button")!))
      .toHaveAccessibleName(t("profile.authenticator_cannot_scan"));
    expect(fallback.textContent).toContain("SECRET");
    input(el, "setupCode", "123456");
    await click(el, "save");
    expect(api.finishTotp).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", "123456");
    expect(el.shadowRoot!.querySelector("[data-test=recovery-code-list]")?.textContent).toContain(
      "CODE-0",
    );
  });

  it("disables an authenticator and unlinks Google only after current credentials", async () => {
    const api = apiStub({
      getProfile: vi.fn().mockResolvedValue({
        displayName: "Alex",
        firstNames: "Alex",
        lastNames: "Rivera",
        telephone: null,
        email: "alex@example.com",
        locale: "en-GB",
        hasPassword: true,
        hasTotp: true,
        hasGoogle: true,
        passkeys: [],
      }),
    });
    const { el } = await mountWidget<ProfileScreen>("dashboard-profile-screen", {
      api: api as unknown as DashboardApi,
      navigate: vi.fn(),
    });
    await flush(el);
    await click(el, "disable-authenticator");

    input(el, "totp", "123456");
    await click(el, "save");
    expect(api.disableTotp).toHaveBeenCalledWith({ totp: "123456" });

    await click(el, "unlink-google");
    expect(el.shadowRoot!.querySelector("[data-test=save]")!.textContent?.trim()).toBe(
      t("action.remove"),
    );

    input(el, "totp", "123456");
    await click(el, "save");
    expect(api.unlinkGoogle).toHaveBeenCalledWith({ totp: "123456" });
  });

  it.each([
    ["en-GB", "Remove"],
    ["es-ES", "Eliminar"],
  ])("offers Remove for the Google login in %s when no code is asked", async (locale, text) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const profile = await apiStub().getProfile();
      const { el, api } = await mount({
        getProfile: vi.fn().mockResolvedValue({ ...profile, hasTotp: false, hasGoogle: true }),
      });
      const button = () =>
        el.shadowRoot!.querySelector<import("@waitron/ui").WtButton>("[data-test=save]")!;
      await click(el, "unlink-google");
      expect(el.shadowRoot!.querySelector("wt-input[name=totp]")).toBeNull();
      expect(button().textContent?.trim()).toBe(text);
      expect(button().variant).toBe("primary");
      await click(el, "save");
      expect(api.unlinkGoogle).toHaveBeenCalledExactlyOnceWith({});
    } finally {
      setLocale(previous);
    }
  });

  it("labels the field 'Display name' and requires it under its own message", async () => {
    const { el } = await mount();
    const label = el.shadowRoot!.querySelectorAll(".row .field-label")[2]!;
    expect(label.textContent).toBe(t("person.display_name"));
    await editDetails(el);
    const displayName = el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>(
      "wt-input[name=displayName]",
    )!;
    expect(displayName.label).toBe(t("person.display_name"));
    input(el, "displayName", "");
    await click(el, "save");
    expect(displayName.error).toBe(t("form.display_name_required"));
  });

  it("regenerates the display name from first and last names until it is customised", async () => {
    const { el } = await mount({
      getProfile: vi.fn().mockResolvedValue({
        displayName: "Ada Lovelace",
        firstNames: "Ada",
        lastNames: "Lovelace",
        telephone: null,
        email: "ada@example.com",
        pendingEmail: null,
        locale: "en-GB",
        hasPassword: true,
        hasTotp: false,
        hasGoogle: false,
        passkeys: [],
      }),
    });
    await editDetails(el);
    const displayName = () =>
      el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>("wt-input[name=displayName]")!
        .value;
    // A first-name change while the display name still equals the generated one regenerates it.
    input(el, "firstNames", "Grace");
    await flush(el);
    expect(displayName()).toBe("Grace Lovelace");
    // Customising the display name pins it: a later last-name change leaves it alone.
    input(el, "displayName", "Nick");
    await flush(el);
    input(el, "lastNames", "Hopper");
    await flush(el);
    expect(displayName()).toBe("Nick");
    // Clearing it makes the next name change regenerate again.
    input(el, "displayName", "");
    await flush(el);
    input(el, "lastNames", "Byron");
    await flush(el);
    expect(displayName()).toBe("Grace Byron");
  });

  it.each(["12345", "512 345 678"])("blocks profile telephone %s", async (phone) => {
    const { el, api } = await mount();
    el.venueCountry = "ES";
    await editDetails(el);
    input(el, "telephone", phone);
    await click(el, "save");
    expect(api.saveProfile).not.toHaveBeenCalled();
    expect(
      el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>("wt-input[name=telephone]")!
        .error,
    ).toBe(codeMessage("person.telephone_invalid"));
  });

  it("shows the already-registered message when the device holds a passkey, without verifying", async () => {
    const { el, api } = await mount();
    vi.mocked(navigator.credentials.create).mockRejectedValueOnce(
      new DOMException("already registered", "InvalidStateError"),
    );
    await click(el, "add-passkey");
    await flush(el);
    expect(api.passkeyRegisterVerify).not.toHaveBeenCalled();
    expect(passkeyRefusal(el)).toBe(codeMessage("passkey.already_registered"));
    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
  });

  it("puts the already-registered message in the Add passkey dialog's footer, above its buttons, not in the body", async () => {
    const profile = await apiStub().getProfile();
    const { el } = await mount({
      getProfile: vi.fn().mockResolvedValue({ ...profile, hasTotp: true }),
    });
    vi.mocked(navigator.credentials.create).mockRejectedValueOnce(
      new DOMException("already registered", "InvalidStateError"),
    );
    await click(el, "add-passkey");
    input(el, "totp", "123456");
    await flush(el);
    await click(el, "save");
    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    await modal.updateComplete;
    const body = modal.shadowRoot!.querySelector<HTMLElement>(".body")!;
    const footer = modal.shadowRoot!.querySelector<HTMLElement>(".footer")!;
    const message = footer.querySelector<HTMLElement>(":scope > [data-error]");
    expect(message?.textContent).toBe(codeMessage("passkey.already_registered"));
    expect(message!.getAttribute("role")).toBe("alert");
    expect(footer.firstElementChild).toBe(message);
    expect(body.querySelector("[data-error]")).toBeNull();
    const lastField = modal.querySelector(".fields")!.getBoundingClientRect();
    const box = message!.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(lastField.bottom);
    for (const button of modal.querySelectorAll("wt-form-actions wt-button")) {
      expect(box.bottom).toBeLessThanOrEqual(button.getBoundingClientRect().top);
    }
    expect(
      modal.querySelector("wt-form-actions")!.shadowRoot!.querySelector("[data-error]"),
    ).toBeNull();
  });

  it("shows a passkey-specific message, not the generic banner, for any other ceremony failure", async () => {
    const { el, api } = await mount();
    // The library wraps this in a WebAuthnError whose `.code` must not reach codeOf, or the generic
    // banner shows instead.
    vi.mocked(navigator.credentials.create).mockRejectedValueOnce(
      new DOMException("authenticator failed", "UnknownError"),
    );
    await click(el, "add-passkey");
    await flush(el);
    expect(api.passkeyRegisterVerify).not.toHaveBeenCalled();
    const refusal = passkeyRefusal(el);
    expect(refusal).toContain(codeMessage("passkey.verification_failed"));
    expect(refusal).not.toContain(codeMessage("__unmapped__"));
    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
  });

  it("stays quiet when the passkey prompt is cancelled", async () => {
    const { el } = await mount();
    vi.mocked(navigator.credentials.create).mockRejectedValueOnce(
      new DOMException("cancelled", "NotAllowedError"),
    );
    await click(el, "add-passkey");
    await flush(el);
    expect(passkeyRefusal(el)).toBe("");
    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
  });

  it("still surfaces a specific server verify failure for a passkey", async () => {
    const { el } = await mount({
      passkeyRegisterVerify: vi.fn().mockRejectedValue({ code: "passkey.challenge_expired" }),
    });
    await click(el, "add-passkey");
    await flush(el);
    expect(passkeyRefusal(el)).toBe(codeMessage("passkey.challenge_expired"));
  });
});

it("refreshes displayed profile data after an external change", async () => {
  const liveData = new LiveData();
  const api = Object.assign(apiStub(), { liveData });
  const { el } = await mountWidget<ProfileScreen>("dashboard-profile-screen", {
    api: api as unknown as DashboardApi,
  });
  await vi.waitFor(() => expect((el as unknown as { profile: unknown }).profile).not.toBeNull());
  const value = await api.getProfile();
  api.getProfile.mockResolvedValue({ ...value, displayName: "Elsewhere" });
  liveData.invalidate([{ type: "persons", id: "person" }]);
  await vi.waitFor(() =>
    expect((el as unknown as { profile: { displayName: string } }).profile.displayName).toBe(
      "Elsewhere",
    ),
  );
});

it("clears the failed refresh panel while editing details once the server answers again", async () => {
  const liveData = new LiveData();
  const api = Object.assign(apiStub(), { liveData });
  const { el } = await mountWidget<ProfileScreen>("dashboard-profile-screen", {
    api: api as unknown as DashboardApi,
  });
  await vi.waitFor(() => expect((el as unknown as { profile: unknown }).profile).not.toBeNull());
  await editDetails(el);
  const value = await api.getProfile();
  api.getProfile.mockRejectedValue({ code: "connection.failed" });
  liveData.refresh();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent).toContain(
      readStateCopy(currentLocale()).unreachable,
    ),
  );
  api.getProfile.mockResolvedValue({ ...value, displayName: "Back again" });
  liveData.refresh();
  await vi.waitFor(() =>
    expect((el as unknown as { profile: { displayName: string } }).profile.displayName).toBe(
      "Back again",
    ),
  );
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
  expect(await bottomOf(el)).toBe("");
});

it("fills in the details of a screen opened while the server could not be reached, once it answers again", async () => {
  const liveData = new LiveData();
  const down = { code: "connection.failed" };
  const stub = apiStub();
  const api = Object.assign(
    apiStub({
      getProfile: vi.fn().mockRejectedValueOnce(down).mockImplementation(stub.getProfile),
      getGoogleConfig: vi.fn().mockRejectedValueOnce(down).mockImplementation(stub.getGoogleConfig),
    }),
    { liveData },
  );
  const { el } = await mountWidget<ProfileScreen>("dashboard-profile-screen", {
    api: api as unknown as DashboardApi,
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent).toContain(
      readStateCopy(currentLocale()).unreachable,
    ),
  );
  liveData.refresh();
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("alex@example.com"));
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});

describe("your profile — validation, refusals and the remaining actions", () => {
  async function baseProfile(overrides: Record<string, unknown> = {}) {
    return { ...(await apiStub().getProfile()), ...overrides };
  }
  function field(el: ProfileScreen, name: string) {
    return el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>(`wt-input[name=${name}]`)!;
  }
  async function pressEnter(el: ProfileScreen, name: string) {
    const input = field(el, name);
    await input.updateComplete;
    input.shadowRoot!.querySelector("input")!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  }

  it("navigates the page itself to Google when no navigate hook is given", async () => {
    const api = apiStub({
      beginGoogleLink: vi.fn().mockResolvedValue({ authorizationUrl: "#google-link-probe" }),
    });
    const { el } = await mountWidget<ProfileScreen>("dashboard-profile-screen", {
      api: api as unknown as DashboardApi,
    });
    await flush(el);
    await click(el, "setup-google");
    expect(location.hash).toBe("#google-link-probe");
  });

  it("ignores an Edit request before the profile has loaded, and retries only Profile", async () => {
    const profile = await baseProfile();
    const { el, api } = await mount({
      getProfile: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(profile),
    });
    el.editDetails();
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("wt-button")!.click();
    await flush(el);
    expect(api.getProfile).toHaveBeenCalledTimes(2);
    expect(api.getGoogleConfig).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.textContent).toContain("alex@example.com");
    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
  });

  it("keeps language out of details and Edit even without a saved language", async () => {
    const profile = await baseProfile({ lastNames: null, email: null, locale: null });
    const { el } = await mount({
      getProfile: vi.fn().mockResolvedValue(profile),
    });
    const values = [...el.shadowRoot!.querySelectorAll(".row")].map((row) => [
      row.querySelector(".field-label")!.textContent,
      row.querySelector(".field-value")!.textContent!.trim(),
    ]);
    expect(values).toContainEqual([t("person.last_names"), t("profile.missing")]);
    expect(values).toContainEqual([t("login.email"), "—"]);
    expect(values.map(([label]) => label)).toEqual([
      t("person.first_names"),
      t("person.last_names"),
      t("person.display_name"),
      t("login.email"),
      t("staff.field_telephone"),
    ]);
    await editDetails(el);
    expect(field(el, "lastNames").value).toBe("");
    expect(field(el, "lastNames").error).toBe("");
    expect(field(el, "email").value).toBe("");
    expect(field(el, "email").error).toBe("");
    expect(el.shadowRoot!.querySelector("[name=locale]")).toBeNull();
  });

  it("keeps the old telephone when editing the display name", async () => {
    const profile = await apiStub().getProfile();
    const telephone = "512 345 678";
    const { el, api } = await mount({
      getProfile: vi.fn().mockResolvedValue({ ...profile, telephone }),
    });
    el.venueCountry = "ES";
    await editDetails(el);
    input(el, "displayName", "Ada Lovelace");
    await click(el, "save");
    expect(api.saveProfile).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: "Ada Lovelace", telephone }),
    );
  });

  it("sends a cleared telephone as null", async () => {
    const { el, api } = await mount();
    await editDetails(el);
    input(el, "telephone", "   ");
    await click(el, "save");
    expect(api.saveProfile).toHaveBeenCalledWith(expect.objectContaining({ telephone: null }));
  });

  it("saves on Enter in a field, once, even when Save is clicked straight after", async () => {
    let finish!: () => void;
    const { el, api } = await mount({
      changePin: vi.fn().mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      ),
    });
    await click(el, "change-pin");

    input(el, "pin", "4321");
    input(el, "confirmPin", "4321");
    await flush(el);
    await pressEnter(el, "confirmPin");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    finish();
    await flush(el);
    expect(api.changePin).toHaveBeenCalledExactlyOnceWith({
      pin: "4321",
    });
  });

  it("asks for the authenticator code as well when the account has one", async () => {
    const { el, api } = await mount({
      getProfile: vi.fn().mockResolvedValue(await baseProfile({ hasTotp: true })),
    });
    await click(el, "change-pin");

    input(el, "pin", "4321");
    input(el, "confirmPin", "4321");
    await click(el, "save");
    expect(api.changePin).not.toHaveBeenCalled();
    expect(field(el, "totp").error).toBe(t("profile.code_required"));
  });

  it("names each missing or short new-password field", async () => {
    const { el, api } = await mount();
    await click(el, "change-password");
    input(el, "password", "replacement password");
    await click(el, "save");
    expect(field(el, "confirmPassword").error).toBe(t("form.confirm_password_required"));
    input(el, "password", "");
    await flush(el);
    expect(field(el, "password").error).toBe(t("form.password_required"));
    input(el, "password", "short");
    input(el, "confirmPassword", "short");
    await click(el, "save");
    expect(field(el, "password").error).toBe(codeMessage("password.too_short"));
    expect(field(el, "confirmPassword").error).toBe("");
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it("names each missing, short or mismatched PIN field", async () => {
    const { el, api } = await mount();
    await click(el, "change-pin");
    input(el, "confirmPin", "4321");
    await click(el, "save");
    expect(field(el, "pin").error).toBe(t("form.pin_required"));
    input(el, "confirmPin", "");
    await flush(el);
    expect(field(el, "confirmPin").error).toBe(t("form.pin_required"));
    input(el, "pin", "12");
    input(el, "confirmPin", "13");
    await click(el, "save");
    expect(field(el, "pin").error).toBe(codeMessage("pin.too_short"));
    expect(field(el, "confirmPin").error).toBe(t("account.pin_mismatch"));
    expect(api.changePin).not.toHaveBeenCalled();
  });

  it.each([
    ["en-GB", "Enter the code from your email"],
    ["es-ES", "Introduce el código de tu correo"],
  ])(
    "marks the emailed code as required when it is cleared after a refused attempt (%s)",
    async (locale, text) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const { el, api } = await mount({
          getProfile: vi
            .fn()
            .mockResolvedValue(await baseProfile({ pendingEmail: "new@example.com" })),
          confirmProfileEmail: vi.fn().mockRejectedValue({ code: "account_action.invalid" }),
        });
        await click(el, "confirm-email");
        input(el, "setupCode", "000000");
        await click(el, "save");
        input(el, "setupCode", "");
        await flush(el);
        expect(api.confirmProfileEmail).toHaveBeenCalledOnce();
        expect(field(el, "setupCode").error).toBe(text);
      } finally {
        setLocale(before);
      }
    },
  );

  it("marks the authenticator's code as required when it is cleared after a refused attempt", async () => {
    const { el, api } = await mount({
      finishTotp: vi.fn().mockRejectedValue({ code: "totp.invalid" }),
    });
    await click(el, "setup-authenticator");
    await flush(el);
    input(el, "setupCode", "000000");
    await click(el, "save");
    input(el, "setupCode", "");
    await flush(el);
    expect(api.finishTotp).toHaveBeenCalledOnce();
    expect(field(el, "setupCode").error).toBe(t("profile.code_required"));
  });

  it("shows replacement codes for hand copying without Download on the box", async () => {
    document.documentElement.setAttribute("data-box-guides", "");
    try {
      const { el } = await mount({
        getProfile: vi.fn().mockResolvedValue(await baseProfile({ hasTotp: true })),
      });
      await click(el, "recovery-codes");
      input(el, "totp", "123456");
      await click(el, "save");
      expect(el.shadowRoot!.querySelector("[data-test=recovery-code-list]")!.textContent).toBe(
        "NEW-CODE",
      );
      expect(el.shadowRoot!.querySelector("[data-test=download-recovery-codes]")).toBeNull();
      await click(el, "cancel");
      expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
    } finally {
      document.documentElement.removeAttribute("data-box-guides");
    }
  });

  it("replaces the recovery codes after current credentials and offers them as a download", async () => {
    const { el, api } = await mount({
      getProfile: vi.fn().mockResolvedValue(await baseProfile({ hasTotp: true })),
    });
    await click(el, "recovery-codes");
    expect(el.shadowRoot!.querySelector("wt-modal")!.heading).toBe(
      t("profile.replace_recovery_codes"),
    );

    input(el, "totp", "123456");
    await click(el, "save");
    expect(api.regenerateRecoveryCodes).toHaveBeenCalledExactlyOnceWith({
      totp: "123456",
    });
    expect(el.shadowRoot!.querySelector("[data-test=recovery-code-list]")!.textContent).toBe(
      "NEW-CODE",
    );

    const blobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return "blob:recovery-codes";
    });
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const links: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      links.push(this);
    });
    await click(el, "download-recovery-codes");
    expect(await blobs[0]!.text()).toBe("NEW-CODE\n");
    expect(blobs[0]!.type).toBe("text/plain");
    expect(links.map((link) => [link.getAttribute("href"), link.download])).toEqual([
      ["blob:recovery-codes", "waitron-recovery-codes.txt"],
    ]);
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:recovery-codes");
  });

  it("does not report an update when the screen was removed while saving", async () => {
    let finish!: (value: unknown) => void;
    const { el } = await mount({
      saveProfile: vi.fn().mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        }),
      ),
    });
    const updates: Event[] = [];
    el.addEventListener("profile-updated", (event) => updates.push(event));
    await editDetails(el);
    input(el, "displayName", "Alex R");
    await click(el, "save");
    el.remove();
    finish({ emailVerificationSent: false });
    await flush(el);
    await flush(el);
    expect(updates).toEqual([]);
    expect((el as unknown as { saved: boolean }).saved).toBe(false);
  });

  it.each([
    ["an authenticator code", "totp.invalid", "totp"],
    ["an email address", "person.email_taken", "email"],
    ["an email format", "person.email_invalid", "email"],
    ["a new password", "password.too_short", "password"],
    ["a new PIN", "pin.too_short", "pin"],
  ])("puts a server refusal of %s beside its field", async (_what, code, fieldName) => {
    const reject = vi.fn().mockRejectedValue({ code });
    const { el } = await mount({
      getProfile: vi.fn().mockResolvedValue(await baseProfile({ hasTotp: fieldName === "totp" })),
      disableTotp: reject,
      saveProfile: reject,
      changePassword: reject,
      changePin: reject,
    });
    if (fieldName === "totp") {
      await click(el, "disable-authenticator");
      input(el, "totp", "000000");
    } else if (fieldName === "email") {
      await editDetails(el);
      input(el, "email", "taken@example.com");
      await flush(el);
    } else if (fieldName === "password") {
      await click(el, "change-password");
      input(el, "password", "long enough password");
      input(el, "confirmPassword", "long enough password");
    } else {
      await click(el, "change-pin");
      input(el, "pin", "4321");
      input(el, "confirmPin", "4321");
    }

    await click(el, "save");
    expect(reject).toHaveBeenCalledTimes(1);
    expect(field(el, fieldName).error).toBe(codeMessage(code));
  });

  it("puts a taken display name beside its field and clears the field when it is edited", async () => {
    const saveProfile = vi.fn().mockRejectedValue({ code: "person.display_name_taken" });
    const { el } = await mount({ saveProfile });
    await editDetails(el);
    input(el, "displayName", "Alex R");
    await flush(el);
    await click(el, "save");
    expect(saveProfile).toHaveBeenCalledTimes(1);
    const message = codeMessage("person.display_name_taken");
    expect(field(el, "displayName").error).toBe(message);
    expect(field(el, "email").error).toBe("");
    expect(await bottomOf(el)).toBe("");

    input(el, "displayName", "Alex Rivera");
    await flush(el);
    expect(field(el, "displayName").error).toBe("");
  });

  it("announces the Security tab when it is chosen, and ignores a change event from inside a panel", async () => {
    const { el } = await mount();
    const announced: unknown[] = [];
    el.addEventListener("profile-tab-change", (event) =>
      announced.push((event as CustomEvent).detail),
    );
    const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
    el.shadowRoot!.querySelector("[slot=details]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "security" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(announced).toEqual([]);
    expect(tabs.value).toBe("details");
    tabs.shadowRoot!.querySelector<HTMLElement>("[role=tab][data-key=security]")!.click();
    await flush(el);
    expect(announced).toEqual([{ tab: "security", ready: true }]);
    expect(tabs.value).toBe("security");
  });

  it("offers passkey removal on an account without a password", async () => {
    const { el } = await mount({
      getProfile: vi.fn().mockResolvedValue(await baseProfile({ hasPassword: false })),
    });
    expect(el.shadowRoot!.querySelector(".passkey-item")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=remove-passkey]")).not.toBeNull();
  });

  it("stays open when a close event bubbles up from inside the modal", async () => {
    const { el } = await mount();
    await click(el, "change-password");
    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    el.shadowRoot!.querySelector("wt-form-actions")!.dispatchEvent(
      new CustomEvent("wt-close", { bubbles: true, composed: true }),
    );
    await flush(el);
    expect(modal.open).toBe(true);
    expect(field(el, "password")).not.toBeNull();
  });
});

describe("your profile — field errors and request refusals", () => {
  function field(el: ProfileScreen, name: string) {
    return el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>(`wt-input[name=${name}]`)!;
  }
  const save = (el: ProfileScreen) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
  const focused = (el: ProfileScreen, name: string) =>
    field(el, name).shadowRoot!.activeElement ===
    field(el, name).shadowRoot!.querySelector("input");
  const nativeSaveDisabled = async (el: ProfileScreen): Promise<boolean> => {
    const button = save(el) as ReturnType<typeof save> & { updateComplete: Promise<unknown> };
    await button.updateComplete;
    return button.shadowRoot!.querySelector("button")!.disabled;
  };

  it("says nothing until Save, then marks each field, focuses the first and waits for them", async () => {
    const { el, api } = await mount();
    await click(el, "change-pin");
    expect(field(el, "pin").error).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect([save(el).variant, save(el).disabled]).toEqual(["secondary", true]);

    input(el, "pin", "12");
    await click(el, "save");
    expect(api.changePin).not.toHaveBeenCalled();
    expect(field(el, "pin").error).toBe(codeMessage("pin.too_short"));
    expect(field(el, "pin").value).toBe("12");
    expect(await bottomOf(el)).toBe("");
    expect(save(el).disabled).toBe(true);
    await vi.waitFor(() => expect(focused(el, "pin")).toBe(true));

    input(el, "pin", "4321");
    input(el, "confirmPin", "4321");
    await flush(el);
    expect(field(el, "pin").error).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(save(el).disabled).toBe(false);

    input(el, "confirmPin", "4322");
    await flush(el);
    expect(field(el, "confirmPin").error).toBe(t("account.pin_mismatch"));
    expect(await bottomOf(el)).toBe("");
    expect(save(el).disabled).toBe(true);
  });

  it("focuses the field a refusal names and leaves Save working until that field changes", async () => {
    const changePassword = vi.fn().mockRejectedValue({ code: "password.too_short" });
    const { el } = await mount({ changePassword });
    await click(el, "change-password");

    input(el, "password", "replacement password");
    input(el, "confirmPassword", "replacement password");
    await click(el, "save");
    expect(changePassword).toHaveBeenCalledTimes(1);
    expect(field(el, "password").error).toBe(codeMessage("password.too_short"));
    expect(await bottomOf(el)).toBe("");
    expect(await nativeSaveDisabled(el)).toBe(false);
    await vi.waitFor(() => expect(focused(el, "password")).toBe(true));

    input(el, "password", "another replacement");
    input(el, "confirmPassword", "another replacement");
    await flush(el);
    expect(await bottomOf(el)).toBe("");
    expect(save(el).disabled).toBe(false);
  });

  it.each([
    ["person.email_taken", undefined, "email"],
    ["person.telephone_invalid", undefined, "telephone"],
    ["profile.invalid", "lastNames", "lastNames"],
  ])(
    "puts a refused %s on your details under its field, leaving Save working",
    async (code, paramsField, name) => {
      const saveProfile = vi
        .fn()
        .mockRejectedValue({ code, params: paramsField ? { field: paramsField } : {} });
      const { el } = await mount({ saveProfile });
      await editDetails(el);
      input(el, "email", "new@example.com");
      await flush(el);

      await click(el, "save");
      expect(saveProfile).toHaveBeenCalledTimes(1);
      expect(field(el, name).error).toBe(codeMessage(code));
      expect(await bottomOf(el)).toBe("");
      expect(await nativeSaveDisabled(el)).toBe(false);
      await vi.waitFor(() => expect(focused(el, name)).toBe(true));
    },
  );

  it("keeps a refusal whose params name a field the form does not show in the bottom message", async () => {
    const saveProfile = vi
      .fn()
      .mockRejectedValue({ code: "profile.invalid", params: { field: "pin" } });
    const { el } = await mount({ saveProfile });
    await editDetails(el);
    input(el, "displayName", "Alex R");
    await click(el, "save");
    expect(await bottomOf(el)).toBe(codeMessage("profile.invalid"));
    expect(await nativeSaveDisabled(el)).toBe(false);
  });

  it("keeps a passkey refusal naming a field beside Add passkey", async () => {
    const { el } = await mount({
      passkeyRegisterVerify: vi
        .fn()
        .mockRejectedValue({ code: "profile.invalid", params: { field: "displayName" } }),
    });
    await click(el, "add-passkey");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[name=passkeyName]")).toBeNull();
    expect(passkeyRefusal(el)).toBe(codeMessage("profile.invalid"));
  });

  it("puts a refused authenticator code under the new authenticator's code field, leaving Save working", async () => {
    const { el } = await mount({
      finishTotp: vi.fn().mockRejectedValue({ code: "totp.invalid" }),
    });
    await click(el, "setup-authenticator");
    await flush(el);
    input(el, "setupCode", "000000");
    await click(el, "save");
    expect(field(el, "setupCode").error).toBe(codeMessage("totp.invalid"));
    expect(await bottomOf(el)).toBe("");
    expect(await nativeSaveDisabled(el)).toBe(false);

    input(el, "setupCode", "123456");
    await flush(el);
    expect(field(el, "setupCode").error).toBe("");
    expect(await bottomOf(el)).toBe("");
  });

  it.each(Object.entries(setupExpiredExpectedText))(
    "says in %s that the authenticator setup has expired, blaming no code",
    async (locale, words) => {
      setLocale(locale);
      const { el } = await mount({
        finishTotp: vi.fn().mockRejectedValue({ code: "totp.setup_expired" }),
      });
      await click(el, "setup-authenticator");
      await flush(el);
      input(el, "setupCode", "123456");
      await click(el, "save");
      expect(await bottomOf(el)).toBe(words);
      expect(field(el, "setupCode").error).toBe("");
    },
  );

  it("keeps Save waiting on a field emptied while a request was out, even when the refusal names it", async () => {
    let reject!: (error: unknown) => void;
    const changePassword = vi.fn(
      () =>
        new Promise<void>((_resolve, fail) => {
          reject = fail;
        }),
    );
    const { el } = await mount({ changePassword });
    await click(el, "change-password");

    input(el, "password", "replacement password");
    input(el, "confirmPassword", "replacement password");
    await click(el, "save");
    input(el, "password", "");
    await flush(el);
    reject({ code: "password.too_short" });
    await flush(el);
    expect(field(el, "password").error).toBe(codeMessage("password.too_short"));
    expect(await nativeSaveDisabled(el)).toBe(true);

    input(el, "password", "replacement password");
    await flush(el);
    expect(await nativeSaveDisabled(el)).toBe(false);
  });

  it("puts a refused emailed code under the code field until that field changes, leaving Save working", async () => {
    const profile = await apiStub().getProfile();
    const { el } = await mount({
      getProfile: vi.fn().mockResolvedValue({ ...profile, pendingEmail: "new@example.com" }),
      confirmProfileEmail: vi.fn().mockRejectedValue({ code: "account_action.invalid" }),
    });
    await click(el, "confirm-email");
    input(el, "setupCode", "123456");
    await click(el, "save");
    // The code's own sentence speaks of a link; under a code field the screen says code.
    expect(field(el, "setupCode").error).toBe("Este código no es correcto o ya no es válido.");
    expect(await bottomOf(el)).toBe("");
    expect(await nativeSaveDisabled(el)).toBe(false);
    await vi.waitFor(() => expect(focused(el, "setupCode")).toBe(true));

    input(el, "setupCode", "654321");
    await flush(el);
    expect(field(el, "setupCode").error).toBe("");
    expect(await bottomOf(el)).toBe("");
  });

  it("keeps an unchanged incomplete profile quiet and disabled", async () => {
    const profile = await apiStub().getProfile();
    const { el } = await mount({
      getProfile: vi.fn().mockResolvedValue({ ...profile, firstNames: null }),
    });
    await editDetails(el);
    expect(field(el, "firstNames").error).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(await nativeSaveDisabled(el)).toBe(true);
  });

  it.each(["firstNames", "lastNames"])(
    "drops a taken generated display name when %s changes it",
    async (name) => {
      const profile = await apiStub().getProfile();
      const { el } = await mount({
        getProfile: vi.fn().mockResolvedValue({ ...profile, displayName: "Alex Rivera" }),
        saveProfile: vi.fn().mockRejectedValue({ code: "person.display_name_taken" }),
      });
      await editDetails(el);
      input(el, "telephone", "+34 611 222 333");
      await click(el, "save");
      expect(field(el, "displayName").error).toBe(codeMessage("person.display_name_taken"));
      input(el, name, name === "firstNames" ? "Sam" : "Taylor");
      await flush(el);
      expect(field(el, "displayName").value).toBe(
        name === "firstNames" ? "Sam Rivera" : "Alex Taylor",
      );
      expect(field(el, "displayName").error).toBe("");
      expect(await bottomOf(el)).toBe("");
    },
  );

  it("keeps a taken customised display name when a given name changes", async () => {
    const { el } = await mount({
      saveProfile: vi.fn().mockRejectedValue({ code: "person.display_name_taken" }),
    });
    await editDetails(el);
    input(el, "displayName", "Captain");
    await click(el, "save");
    input(el, "firstNames", "Sam");
    await flush(el);
    expect(field(el, "displayName").value).toBe("Captain");
    expect(field(el, "displayName").error).toBe(codeMessage("person.display_name_taken"));
  });

  it("re-checks a refused field once it changes", async () => {
    const { el } = await mount({
      saveProfile: vi.fn().mockRejectedValue({ code: "person.display_name_taken" }),
    });
    await editDetails(el);
    input(el, "displayName", "Alex R");
    await click(el, "save");
    expect(field(el, "displayName").error).toBe(codeMessage("person.display_name_taken"));
    input(el, "displayName", "");
    await flush(el);
    expect(field(el, "displayName").error).toBe(t("form.display_name_required"));
    expect(save(el).disabled).toBe(true);
  });

  it("leaves Save working after a refusal that names no field, and drops it on the next Save", async () => {
    let finish!: () => void;
    const changePin = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const { el } = await mount({ changePin });
    await click(el, "change-pin");

    input(el, "pin", "4321");
    input(el, "confirmPin", "4321");
    await click(el, "save");
    expect(await bottomOf(el)).toBe(codeMessage("server.internal"));
    expect(save(el).disabled).toBe(false);
    for (const name of ["pin", "confirmPin"]) expect(field(el, name).error).toBe("");

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("");
    finish();
    await flush(el);
  });

  it("keeps a request refusal visible when a field breaks after it", async () => {
    const { el } = await mount({
      changePin: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    await click(el, "change-pin");

    input(el, "pin", "4321");
    input(el, "confirmPin", "4321");
    await click(el, "save");
    input(el, "pin", "");
    await flush(el);
    expect(field(el, "pin").error).toBe(t("form.pin_required"));
    expect(await bottomOf(el)).toBe(codeMessage("server.internal"));
    expect(save(el).disabled).toBe(true);
  });

  it("starts again when the form is reopened", async () => {
    const { el } = await mount();
    await click(el, "change-pin");
    input(el, "pin", "12");
    await click(el, "save");
    expect(await bottomOf(el)).toBe("");
    await click(el, "cancel");
    await click(el, "change-pin");
    expect(field(el, "pin").error).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect([save(el).variant, save(el).disabled]).toEqual(["secondary", true]);
  });

  it("asks nothing of the authenticator code until the code step's own Save", async () => {
    const { el } = await mount();
    await click(el, "setup-authenticator");
    await flush(el);
    expect(field(el, "setupCode").error).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect([save(el).variant, save(el).disabled]).toEqual(["secondary", true]);
  });
});

describe("your profile — a save's message across an outage", () => {
  async function mountLive() {
    const liveData = new LiveData();
    const api = Object.assign(apiStub(), { liveData });
    const { el } = await mountWidget<ProfileScreen>("dashboard-profile-screen", {
      api: api as unknown as DashboardApi,
    });
    await vi.waitFor(() => expect((el as unknown as { profile: unknown }).profile).not.toBeNull());
    const value = await api.getProfile();
    return { el, api, liveData, value };
  }
  const displayName = (el: ProfileScreen) =>
    (el as unknown as { profile: { displayName: string } }).profile.displayName;

  it("keeps a save's connection failure when the reads recover", async () => {
    const { el, api, liveData, value } = await mountLive();
    await click(el, "change-pin");

    input(el, "pin", "4321");
    input(el, "confirmPin", "4321");
    api.getProfile.mockRejectedValue({ code: "connection.failed" });
    liveData.refresh();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent).toContain(
        readStateCopy(currentLocale()).unreachable,
      ),
    );
    api.changePin.mockRejectedValueOnce({ code: "connection.failed" });
    await click(el, "save");
    expect(api.changePin).toHaveBeenCalledTimes(1);
    const before = api.getProfile.mock.calls.length;
    liveData.refresh();
    await vi.waitFor(() => expect(api.getProfile.mock.calls.length).toBeGreaterThan(before));
    await flush(el);
    api.getProfile.mockResolvedValue({ ...value, displayName: "Back again" });
    liveData.refresh();
    await vi.waitFor(() => expect(displayName(el)).toBe("Back again"));
    expect(await bottomOf(el)).toBe(codeMessage("connection.failed"));
  });

  it("keeps a passkey's refusal when a later read fails and recovers", async () => {
    const { el, api, liveData, value } = await mountLive();
    vi.mocked(navigator.credentials.create).mockRejectedValueOnce(
      new DOMException("already registered", "InvalidStateError"),
    );
    await click(el, "add-passkey");
    await flush(el);
    expect(passkeyRefusal(el)).toBe(codeMessage("passkey.already_registered"));
    api.getProfile.mockRejectedValue({ code: "connection.failed" });
    const before = api.getProfile.mock.calls.length;
    liveData.refresh();
    await vi.waitFor(() => expect(api.getProfile.mock.calls.length).toBeGreaterThan(before));
    await flush(el);
    expect(passkeyRefusal(el)).toBe(codeMessage("passkey.already_registered"));
    api.getProfile.mockResolvedValue({ ...value, displayName: "Back again" });
    liveData.refresh();
    await vi.waitFor(() => expect(displayName(el)).toBe("Back again"));
    expect(passkeyRefusal(el)).toBe(codeMessage("passkey.already_registered"));
  });
});

describe("A403 passkey controls", () => {
  it("offers Add after the authenticator code without asking for a passkey name", async () => {
    const profile = await apiStub().getProfile();
    const { el } = await mount({
      getProfile: vi.fn().mockResolvedValue({ ...profile, hasTotp: true }),
    });
    await click(el, "add-passkey");
    expect(el.shadowRoot!.querySelector("wt-input[name=passkeyName]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=save]")!.textContent!.trim()).toBe(
      t("action.add"),
    );

    input(el, "totp", "123456");
    await flush(el);
    await click(el, "save");
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
  });

  it.each([0, 1])("keeps Add on the Passkeys heading with %s registered keys", async (count) => {
    const profile = await apiStub().getProfile();
    const { el } = await mount({
      getProfile: vi
        .fn()
        .mockResolvedValue({ ...profile, passkeys: profile.passkeys.slice(0, count) }),
    });
    const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
    tabs.shadowRoot!.querySelector<HTMLElement>('[role="tab"][data-key="security"]')!.click();
    await flush(el);
    const add =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=add-passkey]")!;
    const row = add.closest(".action-row");
    expect(row?.textContent).toContain(t("profile.passkeys"));
    expect(add.variant).toBe("secondary");
    expect(add.checkVisibility()).toBe(true);
    const heading = row!.querySelector(".text")!.getBoundingClientRect();
    const button = add.getBoundingClientRect();
    expect(
      Math.abs(button.top + button.height / 2 - (heading.top + heading.height / 2)),
    ).toBeLessThanOrEqual(1);
    if (count === 0) {
      const hint = row!.querySelector<HTMLElement>(".field-value")!;
      expect(row!.contains(hint)).toBe(true);
      expect(hint.getBoundingClientRect().top).toBeLessThan(button.bottom);
      expect(hint.getBoundingClientRect().right).toBeLessThan(button.left);
      const bottom = row!.getBoundingClientRect().bottom - hint.getBoundingClientRect().bottom;
      expect(bottom).toBeGreaterThanOrEqual(12);
    }
  });

  it.each([
    ["en-GB", "Added Today"],
    ["es-ES", "Añadida (Hoy)"],
  ])("labels the added date in %s", async (locale, expected) => {
    vi.setSystemTime(new Date("2026-09-09T12:00:00Z"));
    const before = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mount();
      expect(el.shadowRoot!.querySelector(".passkey-item")!.textContent).toContain(expected);
    } finally {
      setLocale(before);
      vi.useRealTimers();
    }
  });
});

describe("profile confirmation delivery messages", () => {
  for (const locale of ["en-GB", "es-ES"]) {
    it.each([
      { result: { emailVerificationSent: true, delivery: "queued" }, key: "profile.email_sent" },
      {
        result: { emailVerificationSent: true, delivery: "captured" },
        key: "profile.email_captured",
      },
      {
        result: { emailVerificationSent: false, problem: "email.unconfigured", uncertain: false },
        key: "profile.email_unconfigured",
      },
    ] as const)(
      `keeps the profile saved and reports ${locale} confirmation: $key`,
      async ({ result, key }) => {
        const previous = currentLocale();
        setLocale(locale);
        try {
          const { el } = await mount({ saveProfile: vi.fn().mockResolvedValue(result) });
          await editDetails(el);
          input(el, "email", "new@example.com");
          await flush(el);

          await click(el, "save");
          await vi.waitFor(() =>
            expect(
              el.shadowRoot!.querySelector("[data-test=email-status-text]")?.textContent?.trim(),
            ).toBe(t(key)),
          );
          expect(el.shadowRoot!.textContent).toContain(t("profile.saved"));
          expect(
            el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>("wt-modal")!.open,
          ).toBe(false);
        } finally {
          setLocale(previous);
        }
      },
    );
  }

  it("offers the existing administrator sign-in event when captured mail cannot be read", async () => {
    const { el } = await mount({
      saveProfile: vi.fn().mockResolvedValue({ emailVerificationSent: true, delivery: "captured" }),
    });
    await editDetails(el);
    input(el, "email", "new@example.com");
    await flush(el);

    await click(el, "save");
    const signin = vi.fn();
    el.addEventListener("admin-sign-in", signin);
    const button = el.shadowRoot!.querySelector<HTMLElement>("[data-test=email-admin-sign-in]");
    expect(button).not.toBeNull();
    button!.click();
    expect(signin).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("[data-test=email-settings-link]")).toBeNull();
  });

  it("offers an administrator the existing mail page for a definite send failure", async () => {
    const { el } = await mount({
      saveProfile: vi.fn().mockResolvedValue({
        emailVerificationSent: false,
        problem: "email.unconfigured",
        uncertain: false,
      }),
    });
    el.canAdminister = true;
    await editDetails(el);
    input(el, "email", "new@example.com");
    await flush(el);

    await click(el, "save");
    expect(
      el.shadowRoot!.querySelector("[data-test=email-settings-link]")?.getAttribute("href"),
    ).toBe("/email");
    expect(el.shadowRoot!.querySelector("[data-test=email-admin-sign-in]")).toBeNull();
    const reference = document.createElement("span");
    reference.style.color = "var(--wt-color-primary-text)";
    el.shadowRoot!.append(reference);
    expect(
      getComputedStyle(el.shadowRoot!.querySelector("[data-test=email-settings-link]")!).color,
    ).toBe(getComputedStyle(reference).color);
    reference.remove();
  });

  it("retains the successful save and mail outcome when its refresh fails", async () => {
    const profile = await apiStub().getProfile();
    const { el } = await mount({
      getProfile: vi
        .fn()
        .mockResolvedValueOnce(profile)
        .mockRejectedValue({ error: { code: "connection.failed" } }),
      saveProfile: vi.fn().mockResolvedValue({
        emailVerificationSent: false,
        problem: "email.unconfigured",
        uncertain: false,
      }),
    });
    await editDetails(el);
    input(el, "email", "new@example.com");
    await flush(el);

    const updated = new Promise<void>((resolve) =>
      el.addEventListener("profile-updated", () => resolve(), { once: true }),
    );
    await click(el, "save");
    await updated;
    expect(signalAll).not.toHaveBeenCalled();
    expect(signalDetails).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("[data-test=email-status-text]")?.textContent?.trim()).toBe(
      t("profile.email_unconfigured"),
    );
    expect(el.shadowRoot!.textContent).toContain(t("profile.saved"));
    expect(el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>("wt-modal")!.open).toBe(
      false,
    );
  });

  it("does not apply a departed profile's late email result after reconnecting", async () => {
    let finish!: (value: { emailVerificationSent: boolean; delivery: "captured" }) => void;
    const pending = new Promise<{ emailVerificationSent: boolean; delivery: "captured" }>(
      (resolve) => {
        finish = resolve;
      },
    );
    const { el, host, api } = await mount({ saveProfile: vi.fn().mockReturnValue(pending) });
    await editDetails(el);
    input(el, "email", "new@example.com");
    await flush(el);

    await click(el, "save");
    await vi.waitFor(() => expect(api.saveProfile).toHaveBeenCalledOnce());
    el.remove();
    host.append(el);
    await flush(el);
    finish({ emailVerificationSent: true, delivery: "captured" });
    await pending;
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=email-status-text]")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain(t("profile.saved"));
  });

  it("clears the mail status after the new address is confirmed", async () => {
    const view = await apiStub().getProfile();
    const { el, api } = await mount({
      getProfile: vi
        .fn()
        .mockResolvedValueOnce(view)
        .mockResolvedValueOnce({ ...view, pendingEmail: "new@example.com" })
        .mockResolvedValue({ ...view, email: "new@example.com", pendingEmail: null }),
      saveProfile: vi.fn().mockResolvedValue({ emailVerificationSent: true, delivery: "queued" }),
    });
    await editDetails(el);
    input(el, "email", "new@example.com");
    await flush(el);

    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    await click(el, "save");
    await expect.poll(() => el.shadowRoot!.querySelector("[name=email]")).toBeNull();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=email-status-text]")?.textContent?.trim()).toBe(
      t("profile.email_sent"),
    );
    await click(el, "confirm-email");
    input(el, "setupCode", "123456");
    const confirmed = new Promise<void>((resolve) =>
      modal.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    await click(el, "save");
    await confirmed;
    await flush(el);
    expect(api.confirmProfileEmail).toHaveBeenCalledExactlyOnceWith("123456");
    expect(el.shadowRoot!.querySelector("[data-test=email-status-text]")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain("new@example.com");
  });

  it("shows no delivery diagnosis when saving unchanged email details", async () => {
    const { el } = await mount();
    await editDetails(el);
    input(el, "firstNames", "Alexander");
    await click(el, "save");
    expect(el.shadowRoot!.textContent).toContain(t("profile.saved"));
    expect(el.shadowRoot!.querySelector("[data-test=email-status-text]")).toBeNull();
  });
});
