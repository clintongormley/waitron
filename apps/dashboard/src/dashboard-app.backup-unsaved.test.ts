import { SUPPORTED_LOCALES } from "@waitron/shared";
import { afterEach, expect, it, onTestFinished } from "vitest";
import { userEvent } from "vitest/browser";
import { LiveData } from "@waitron/dashboard-kit";
import type { RecoveryPackStatus } from "./api/backup-api.js";
import type { DashboardApi } from "./api/client.js";
import { DashboardApp } from "./dashboard-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { setLocale } from "./i18n/t.js";
import { STATES, frontReads } from "./testing/backup-answers-fixture.js";
import { deferred } from "./testing/backup-settings-evidence-fixture.js";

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
      listAlerts: async () => ({ visible: true, alerts: [] }),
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
      getRecoveryPackStatus: async () => packStatus,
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
  return { app, logouts: () => logouts, locales };
}
function backup(app: DashboardApp) {
  return app.shadowRoot!.querySelector("dashboard-backup-screen")!;
}

function front(app: DashboardApp) {
  return backup(app)?.shadowRoot?.querySelector("dashboard-backup-front")?.shadowRoot;
}
async function openRow(app: DashboardApp, name: string) {
  const row = () => front(app)?.querySelector(`[data-test=row-${name}]`);
  await expect.poll(row).toBeTruthy();
  const link = row()!.shadowRoot!.querySelector("a")!;
  expect(link.getAttribute("href")).toBe(`/backup/view/${name}`);
  link.click();
  await expect.poll(() => location.pathname).toBe(`/backup/view/${name}`);
}

it.each([false, true])(
  "opens Backups and its recovery pack card only with system.manage=%s",
  async (allowed) => {
    const { app } = await mount(
      "/backup/view/pack",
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
it.each([false, true])("explains excluded pay on export with pay access=%s", async (allowed) => {
  const permissions = ["venue.view", "venue.configure", "system.manage", "schedule.manage"];
  if (allowed) permissions.push("staff_pay.manage");
  const { app } = await mount("/backup/view/export", permissions);
  await expect.poll(() => field(app, "configuration-passphrase")).not.toBeNull();
  const text = backup(app).shadowRoot!.querySelector("dashboard-backup-configuration-export")!
    .shadowRoot!.textContent!;
  expect(text).toContain("Sales are not included.");
  expect(
    text.includes(
      "Staff pay isn't included in the configuration export, because you don't have permission to see it.",
    ),
  ).toBe(!allowed);
});

it("real Back keeps an export draft and accepted Back/Forward returns with empty credentials", async () => {
  const { app } = await mount("/overview");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-backup]")!.click();
  await openRow(app, "export");
  await expect.poll(() => field(app, "configuration-passphrase")).not.toBeNull();
  const secret = await enter(app, "configuration-passphrase", "synthetic secret");
  history.back();
  await choose(app, "keep");
  expect(location.pathname).toBe("/backup/view/export");
  expect(secret.value).toBe("synthetic secret");
  history.back();
  await choose(app, "discard");
  await expect.poll(() => location.pathname).toBe("/backup");
  await expect.poll(() => focused(app)).toBe("row-export");
  history.forward();
  await expect.poll(() => location.pathname).toBe("/backup/view/export");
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

/** What holds the focus on Backups: a row by its test name, else a title by its words. */
function focused(app: DashboardApp) {
  const at = backup(app).shadowRoot!.activeElement;
  const inner = at?.localName === "dashboard-backup-front" ? at.shadowRoot!.activeElement : at;
  return inner?.getAttribute("data-test") ?? inner?.textContent?.trim();
}
const linkBack = (app: DashboardApp) =>
  backup(app).shadowRoot!.querySelector<HTMLElement>("nav.parent-link a");

it.each([
  ["scheduled", "Scheduled backup"],
  ["continuous", "Live backup"],
  ["pack", "Recovery pack"],
  ["keys", "Keys and backup check"],
  ["export", "Configuration export"],
])("a press puts the focus on the title of %s, and returning on its row", async (name, title) => {
  const { app } = await mount("/backup", undefined, frontReads({}));
  for (const back of [() => linkBack(app)!.click(), () => history.back()]) {
    await openRow(app, name);
    await expect.poll(() => focused(app)).toBe(title);
    back();
    await expect.poll(() => focused(app)).toBe(`row-${name}`);
    expect(front(app)!.querySelector(`[data-test=row-${name}]`)!.checkVisibility()).toBe(true);
  }
});
it("returning from the Live backup page, with the copy still not configured, focuses Set up", async () => {
  const { app } = await mount("/backup", undefined, frontReads(STATES["cloud-connected"]));
  const setUp = () => front(app)?.querySelector("[data-test=mend]");
  await expect.poll(setUp).toBeTruthy();
  setUp()!.shadowRoot!.querySelector("a")!.click();
  await expect.poll(() => focused(app)).toBe("Live backup");
  linkBack(app)!.click();
  await expect.poll(() => focused(app)).toBe("mend");
  expect(setUp()!.shadowRoot!.activeElement?.getAttribute("href")).toBe("/backup/view/continuous");
});
it("returning from the Live backup page, opened by its row, focuses that row and not the Change location button above it", async () => {
  const { app } = await mount("/backup", undefined, frontReads(STATES["location-refused"]));
  await expect.poll(() => front(app)?.querySelector("[data-test=mend]")).toBeTruthy();
  await openRow(app, "continuous");
  linkBack(app)!.click();
  await expect.poll(() => focused(app)).toBe("row-continuous");
});
it.each(["/backup", "/backup/view/keys"])(
  "opening %s by its address moves no focus",
  async (at) => {
    const { app } = await mount(at, undefined, frontReads({}));
    await expect.poll(() => front(app)?.querySelector(".card") ?? packCard(app)).toBeTruthy();
    await backup(app).updateComplete;
    expect(document.activeElement).toBe(document.body);
  },
);
it("returning focuses the Backups title when the page has no row there", async () => {
  const listAlerts = async () => ({ visible: false, alerts: [] });
  const reads = { ...frontReads({}), listAlerts };
  const { app } = await mount("/backup/view/scheduled", undefined, reads);
  linkBack(app)!.click();
  await expect.poll(() => front(app)?.querySelector(".form-message")).toBeTruthy();
  expect(focused(app)).toBe("Backups");
});
it.each([
  ["reaches the row once it is drawn", false],
  ["stays where the person has moved it", true],
])("while Backups loads, its title holds the focus, which then %s", async (_what, moves) => {
  const elsewhere = document.body.appendChild(document.createElement("button"));
  onTestFinished(() => elsewhere.remove());
  const pack = deferred<RecoveryPackStatus>();
  const reads = { ...frontReads({}), getRecoveryPackStatus: () => pack.promise };
  const { app } = await mount("/backup/view/scheduled", undefined, reads);
  linkBack(app)!.click();
  await expect.poll(() => focused(app)).toBe("Backups");
  if (moves) elsewhere.focus();
  pack.resolve(packStatus);
  await expect.poll(() => front(app)!.querySelector("[data-test=row-scheduled]")).toBeTruthy();
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(focused(app)).toBe(moves ? undefined : "row-scheduled");
  expect(document.activeElement === elsewhere).toBe(moves);
});
it("Print puts the focus in its window, and closing that on the page's title", async () => {
  const { app } = await mount("/backup", undefined, frontReads(STATES["pack-old"]));
  await expect.poll(() => front(app)?.querySelector("[data-test=mend]")).toBeTruthy();
  front(app)!.querySelector("[data-test=mend]")!.shadowRoot!.querySelector("a")!.click();
  const dialog = packMaker(app);
  await expect.poll(() => dialog()?.open).toBe(true);
  await expect.poll(() => focused(app)).not.toBe("Recovery pack");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => dialog()?.open).toBe(false);
  await expect.poll(() => focused(app)).toBe("Recovery pack");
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
it.each([
  "/backup?recovery-pack=make",
  "/backup/view/pack?recovery-pack=make",
  "/backup/view/keys",
])("sends a make link at %s and the pack button to the phone without the action", async (base) => {
  document.documentElement.setAttribute("data-box-guides", "");
  onTestFinished(() => {
    document.documentElement.removeAttribute("data-box-guides");
    document.querySelector("[data-phone-dialog]")?.remove();
  });
  const { app } = await mount(base, undefined, { getPhoneHost: async () => "192.168.3.8" });
  const destination = new URL("/backup/view/pack", location.href);
  destination.hostname = "192.168.3.8";
  const phone = () => document.querySelector("[data-phone-dialog]");
  const keys = base.endsWith("/keys");
  const button = () =>
    packCard(app)?.shadowRoot?.querySelector<HTMLElement>(
      keys ? "[data-test=make-master-key]" : "[data-test=make-recovery-pack]",
    );
  if (keys) {
    await expect.poll(button).toBeTruthy();
    button()!.click();
  }
  for (const again of keys ? [false] : [true, false]) {
    await expect.poll(() => phone()?.querySelector("p")?.textContent).toBe(destination.href);
    expect(packMaker(app)()?.open).toBeFalsy();
    phone()!.querySelector<HTMLElement>("wt-button")!.click();
    await expect.poll(phone).toBeNull();
    if (again) button()!.click();
  }
});

async function openPackLink() {
  const { app } = await mount("/backup?recovery-pack=make");
  const dialog = packMaker(app);
  await expect.poll(() => dialog()?.open).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => dialog()?.open).toBe(false);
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
  backup(app).shadowRoot!.querySelector<HTMLElement>("nav.parent-link a")!.click();
  await openRow(app, "export");
  await expect.poll(() => field(app, "configuration-passphrase")).not.toBeNull();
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
  await openRow(app, "pack");
  await expect
    .poll(() => packCard(app)?.shadowRoot?.querySelector("[data-test=pack-status]"))
    .not.toBeNull();
  expect(packMaker(app)()?.open).toBe(false);
});
it("leaving Backups before the Recovery Pack status loads does not carry the link's query", async () => {
  const { app } = await mount("/backup?recovery-pack=make", undefined, {
    getRecoveryPackStatus: () => new Promise(() => undefined),
  });
  await expect.poll(() => packCard(app)).toBeTruthy();
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await expect.poll(() => location.pathname).toBe("/overview");
  expect(location.search).toBe("");
});
