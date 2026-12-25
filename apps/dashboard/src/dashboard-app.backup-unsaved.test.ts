import { SUPPORTED_LOCALES } from "@waitron/shared";
import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { LiveData } from "@waitron/dashboard-kit";
import type { RecoveryPackStatus } from "./api/backup-api.js";
import type { DashboardApi } from "./api/client.js";
import { DashboardApp } from "./dashboard-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { setLocale } from "./i18n/t.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
async function mount(
  path = "/backup",
  permissions = ["venue.view", "venue.configure", "system.manage"],
  more: Partial<DashboardApi> = {},
) {
  history.replaceState(null, "", path);
  let logouts = 0;
  const locales: string[] = [];
  const { el: app } = await mountWidget<DashboardApp>("dashboard-app", {
    api: {
      liveData: new LiveData(),
      getMe: async () => ({
        personId: "p1",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        onboardingIntent: "live",
        permissions,
        modules: [],
      }),
      forgetLocales: () => {},
      getLocales: async () => ({
        locales: [
          { code: "en-GB", label: "English" },
          { code: "es-ES", label: SUPPORTED_LOCALES[0].label },
        ],
        venueDefault: "en-GB",
        loginDefault: "en-GB",
        venueName: "Venue",
        onboardingIntent: "prepare",
      }),
      getGoogleConfig: async () => ({ configured: false }),
      getVenueTheme: async () => ({ hash: "waitron", css: "", logo: null }),
      getLegalAbout: async () => ({ release: null, build: "test" }),
      getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
      listAlerts: async () => ({ visible: false, alerts: [] }),
      getDiskStop: async () => ({ stopped: false, deleted: null }),
      passkeySignals: async () => ({
        rpId: "localhost",
        userId: "cDE",
        credentialIds: [],
        name: "ada@example.com",
        displayName: "Ada",
      }),
      getBackupStatus: async () => ({
        enabled: false,
        isPrimary: true,

        loadErrorCode: null,
        destinations: [],
        backupStatus: { configured: false },
        archiveUnderCurrentKey: false,
        recoveryKeySet: true,
        recoveryKeyTooShort: false,
      }),
      getStreamSettings: async () => ({
        isPrimary: true,
        configured: false,
        bucket: null,
        status: { state: "off" },
        recoveryKeySet: true,
        keyFingerprint: null,
      }),
      logout: async () => {
        logouts++;
      },
      putLocale: async (code: string) => {
        locales.push(code);
      },
      ...more,
    } as unknown as DashboardApi,
  });
  await expect.poll(() => app.shadowRoot!.querySelector("[data-test=account-menu]")).not.toBeNull();
  if (permissions.includes("system.manage"))
    expect(app.shadowRoot!.querySelector("[data-test=nav-backup]")).not.toBeNull();
  if (path.endsWith("backup") && permissions.includes("system.manage"))
    await expect
      .poll(() => backup(app)?.shadowRoot?.querySelector("[data-test=destination]"))
      .not.toBeNull();
  return { app, logouts: () => logouts, locales };
}
function backup(app: DashboardApp) {
  return app.shadowRoot!.querySelector("dashboard-backup-screen")!;
}

it.each([false, true])(
  "opens Backups and its recovery pack card only with system.manage=%s",
  async (allowed) => {
    const { app } = await mount(
      "/backup",
      allowed ? ["venue.view", "system.manage"] : ["venue.view"],
    );
    const screen = backup(app);
    if (!allowed) {
      expect(screen).toBeNull();
      expect(app.shadowRoot!.querySelector("[data-test=nav-backup]")).toBeNull();
      return;
    }
    expect(screen.canManage).toBe(true);
    await screen.updateComplete;
    expect(screen.shadowRoot!.querySelector("dashboard-recovery-pack-card") !== null).toBe(allowed);
  },
);
function field(app: DashboardApp, name: string) {
  const screen = backup(app).shadowRoot!;
  const inside = screen.querySelector("dashboard-backup-configuration-export")?.shadowRoot;
  const selector = `[data-test=${name}]`;
  return (screen.querySelector(selector) ??
    inside?.querySelector(selector) ??
    null) as HTMLElementTagNameMap["wt-input"];
}
async function enter(app: DashboardApp, name: string, value: string) {
  const input = field(app, name);
  await input.updateComplete;
  await userEvent.fill(input.shadowRoot!.querySelector("input")!, value);
  await backup(app).updateComplete;
  return input;
}
async function choose(app: DashboardApp, decision: "keep" | "discard") {
  const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => warning.open).toBe(true);
  await warning.updateComplete;
  await userEvent.click(
    warning
      .shadowRoot!.querySelector(`[data-choice=${decision}]`)!
      .shadowRoot!.querySelector("button")!,
  );
  await expect.poll(() => warning.open).toBe(false);
}

it.each([
  ["scheduled", "destination", "/mnt/edited"],
  ["export", "configuration-passphrase", "synthetic secret"],
])(
  "the actual dashboard sidebar and the link to Backups keep what was typed on %s until Discard",
  async (view, name, typed) => {
    const { app } = await mount(`/backup/view/${view}`);
    await expect.poll(() => field(app, name)).not.toBeNull();
    const screen = backup(app);
    const input = await enter(app, name, typed);
    app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
    await choose(app, "keep");
    expect(location.pathname).toBe(`/backup/view/${view}`);
    expect(input.value).toBe(typed);
    screen.shadowRoot!.querySelector<HTMLElement>("nav.parent-link a")!.click();
    await choose(app, "keep");
    expect(location.pathname).toBe(`/backup/view/${view}`);
    expect(input.value).toBe(typed);
    app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
    await choose(app, "discard");
    await expect.poll(() => location.pathname).toBe("/overview");
    expect(screen.isConnected).toBe(false);
    await screen.updateComplete;
    expect(input.value).not.toBe(typed);
  },
);
it("real Back keeps an export draft and accepted Back/Forward returns with empty credentials", async () => {
  const { app } = await mount("/overview");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-backup]")!.click();
  await expect.poll(() => field(app, "configuration-passphrase")).not.toBeNull();
  const secret = await enter(app, "configuration-passphrase", "synthetic secret");
  history.back();
  await choose(app, "keep");
  expect(location.pathname).toBe("/backup");
  expect(secret.value).toBe("synthetic secret");
  history.back();
  await choose(app, "discard");
  await expect.poll(() => location.pathname).toBe("/overview");
  history.forward();
  await expect.poll(() => location.pathname).toBe("/backup");
  await expect.poll(() => field(app, "configuration-passphrase")?.value).toBe("");
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
});
it("export drafts protect voluntary sign-out and language replacement before their requests", async () => {
  const { app, logouts, locales } = await mount("/backup/view/export");
  await expect.poll(() => field(app, "configuration-passphrase")).not.toBeNull();
  const secret = await enter(app, "configuration-passphrase", "synthetic secret");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
  await choose(app, "keep");
  expect(logouts()).toBe(0);
  app.shadowRoot!.querySelector("wt-language-chooser")!.dispatchEvent(
    new CustomEvent("wt-locale-selected", {
      detail: { code: "es-ES" },
      bubbles: true,
      composed: true,
    }),
  );
  await choose(app, "keep");
  expect(locales).toEqual([]);
  expect(secret.value).toBe("synthetic secret");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
  await choose(app, "discard");
  await expect.poll(logouts).toBe(1);
  await expect.poll(() => location.pathname).toBe("/");
});
it("forced expiry clears export credentials and cancels an unanswered leave decision", async () => {
  const { app, logouts } = await mount("/backup/view/export");
  await expect.poll(() => field(app, "configuration-passphrase")).not.toBeNull();
  const screen = backup(app);
  const secret = await enter(app, "configuration-passphrase", "synthetic secret");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => warning.open).toBe(true);
  await warning.updateComplete;
  const discard = warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "management_session.expired" } }),
  );
  await expect.poll(() => screen.isConnected).toBe(false);
  await screen.updateComplete;
  discard.click();
  expect(logouts()).toBe(0);
  expect(secret.value).toBe("");
  expect(location.pathname).toBe("/");
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
});
const packStatus: RecoveryPackStatus = {
  latest: null,
  cloudMissing: false,
  copiesChanged: false,
  keep: null,
  backupsUseOlderKey: false,
  masterKey: { name: "2026-09-02 · QZJV", pack: null },
  timeZone: "Europe/Madrid",
  backupKey: null,
};
async function openPackLink() {
  const { app } = await mount("/backup?recovery-pack=make", undefined, {
    getRecoveryPackStatus: async () => packStatus,
  });
  const dialog = packMaker(app);
  await expect.poll(() => dialog()?.open).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => dialog()?.open).toBe(false);
  await expect.poll(() => field(app, "configuration-passphrase")).not.toBeNull();
  return app;
}
function packCard(app: DashboardApp) {
  return backup(app)?.shadowRoot?.querySelector("dashboard-recovery-pack-card");
}
function packMaker(app: DashboardApp) {
  return () =>
    packCard(app)
      ?.shadowRoot?.querySelector("dashboard-recovery-pack-dialog")
      ?.shadowRoot?.querySelector("wt-dialog")
      ?.shadowRoot?.querySelector("dialog");
}
it("after the Recovery Pack link, leaving Backups with an unsaved export passphrase still asks", async () => {
  const app = await openPackLink();
  await enter(app, "configuration-passphrase", "synthetic secret");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await choose(app, "discard");
  await expect.poll(() => location.pathname).toBe("/overview");
});
it("after the Recovery Pack link, Overview drops the link's query and Backups does not reopen the pack maker", async () => {
  const app = await openPackLink();
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await expect.poll(() => location.pathname).toBe("/overview");
  expect(location.search).toBe("");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-backup]")!.click();
  await expect
    .poll(() => packCard(app)?.shadowRoot?.querySelector("[data-test=pack-status]"))
    .not.toBeNull();
  expect(packMaker(app)()?.open).toBe(false);
});
async function openPackLinkWithStatusHeld() {
  let arrive!: (status: RecoveryPackStatus) => void;
  const held = new Promise<RecoveryPackStatus>((resolve) => {
    arrive = resolve;
  });
  const { app } = await mount("/backup?recovery-pack=make", undefined, {
    getRecoveryPackStatus: () => held,
  });
  await expect.poll(() => field(app, "configuration-passphrase")).not.toBeNull();
  return { app, arrive };
}
it("a Recovery Pack status that arrives while the leave question is open neither opens the pack maker nor keeps the link's query", async () => {
  const { app, arrive } = await openPackLinkWithStatusHeld();
  await enter(app, "configuration-passphrase", "synthetic secret");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => warning.open).toBe(true);
  arrive(packStatus);
  await expect
    .poll(() => packCard(app)?.shadowRoot?.querySelector("[data-test=pack-status]"))
    .not.toBeNull();
  const card = packCard(app)!;
  await card.updateComplete;
  await card.shadowRoot!.querySelector("dashboard-recovery-pack-dialog")!.updateComplete;
  expect.soft(packMaker(app)()?.open).toBe(false);
  expect.soft(location.search).toBe("");
  await choose(app, "keep");
  expect(location.pathname).toBe("/backup");
  expect(location.search).toBe("");
  expect(packMaker(app)()?.open).toBe(false);
  expect(card.shadowRoot!.querySelector("[data-test=make-recovery-pack]")).not.toBeNull();
});
it("leaving Backups before the Recovery Pack status loads does not carry the link's query", async () => {
  const { app, arrive } = await openPackLinkWithStatusHeld();
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await expect.poll(() => location.pathname).toBe("/overview");
  expect(location.search).toBe("");
  arrive(packStatus);
});
it("a Recovery Pack status that arrives while Log out's unsaved-changes question is open does not open the pack maker", async () => {
  const { app, arrive } = await openPackLinkWithStatusHeld();
  await enter(app, "configuration-passphrase", "synthetic secret");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
  const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => warning.open).toBe(true);
  arrive(packStatus);
  await expect
    .poll(() => packCard(app)?.shadowRoot?.querySelector("[data-test=pack-status]"))
    .not.toBeNull();
  const card = packCard(app)!;
  await card.updateComplete;
  await card.shadowRoot!.querySelector("dashboard-recovery-pack-dialog")!.updateComplete;
  expect(packMaker(app)()?.open).toBe(false);
  await choose(app, "keep");
  expect(packMaker(app)()?.open).toBe(false);
});

it("moving from a page of Backups to the front asks about an unsaved change, and Back keeps the address", async () => {
  const { app } = await mount("/backup/view/export");
  await expect.poll(() => location.pathname).toBe("/backup/view/export");
  await expect.poll(() => field(app, "configuration-passphrase")).not.toBeNull();
  await enter(app, "configuration-passphrase", "synthetic secret");
  const back = () => backup(app).shadowRoot!.querySelector<HTMLElement>("nav.parent-link a")!;
  back().click();
  await choose(app, "keep");
  expect(location.pathname).toBe("/backup/view/export");
  expect(field(app, "configuration-passphrase").value).toBe("synthetic secret");
  back().click();
  await choose(app, "discard");
  await expect.poll(() => location.pathname).toBe("/backup");
  await expect.poll(() => field(app, "configuration-passphrase").value).toBe("");
});
