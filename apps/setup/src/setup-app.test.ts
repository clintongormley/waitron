import { es as setupEs } from "./i18n/strings.js";
import { EMPTY_REQUIRED, leaveCoordinatorFor } from "@waitron/ui";
import type { LitElement } from "lit";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyTokens } from "@waitron/ui";
import indexHtml from "../index.html?raw";
import type { WtWaitronLockup } from "@waitron/ui/src/components/wt-waitron-lockup.js";
import { JOIN_HANDLE_KEY, JOIN_PRIMARY_KEY, SetupApp, assembleBody } from "./setup-app.js";
import type { DeepPartial, Screen } from "./setup-app.js";
import {
  SetupApi,
  type ConfigurationPreview,
  type DriveFileChoice,
  type ProvisionBody,
  type SetupStatus,
} from "./api/client.js";
import type { WtFileInput } from "@waitron/ui";
import { chooseFiles } from "@waitron/ui/src/test-helpers.js";
import type { SetupLiveSourceScreen } from "./screens/live-source-screen.js";
import type { SetupCloudRestoreScreen } from "./screens/cloud-restore-screen.js";
import type { SetupRestoreBucketScreen } from "./screens/restore-bucket-screen.js";
import type { SetupRestoreScreen } from "./screens/restore-screen.js";
import type { SetupDoneScreen } from "./screens/done-screen.js";
import type { SetupReviewScreen } from "./screens/review-screen.js";
import type { BucketRestoreRequestDetail, BucketRestoreRequested } from "./events.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { shellEn, shellEs } from "./i18n/strings/shell.js";
import { wizardApi } from "../test/first-setup-browser.js";
import { FIRST_SETUP_SESSION_KEY } from "./first-setup-session.js";
import {
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  REVIEWED_BUCKET,
  chooseDriveFile,
  driveChoice,
  enterBucket,
  fakeDriveList,
  REVIEWED_CREDENTIALS,
  REVIEWED_PREVIEW,
  typeMasterKey,
  confirmCheckPage,
  fakeRecoveryBox,
  fakeFileRestoreApi,
  RESTORABLE_PREVIEW,
  actionRefusal,
  plain,
} from "./widgets/test-helpers.js";
import { MASTER_KEY_FIELD_WORDS } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import {
  APPROVED,
  JOIN_HANDLE,
  MAIN,
  WAITING,
  chooseTryAgain,
  finishJoining,
  finishRequested,
  forgetJoin,
  joinScreen,
  joinStubs,
} from "../test/join-browser.js";
import { encodeMasterKeyCode } from "@waitron/shared";

const MASTER_KEY = encodeMasterKeyCode(new Uint8Array(16).fill(7));

const mounted: HTMLElement[] = [];

beforeEach(() => sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY));
afterEach(() => {
  for (const host of mounted.splice(0)) host.remove();
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
  forgetJoin();
});

function stubApi(overrides: Partial<Record<keyof SetupApi, unknown>> = {}): SetupApi {
  return {
    firstSetupStatus: vi.fn().mockResolvedValue({ claimed: false }),
    firstSetupOfferings: vi.fn().mockResolvedValue({ modules: [] }),
    getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: false }),
    getStatus: vi.fn().mockResolvedValue({
      provisioned: false,
      environment: "preproduction",
      needs: ["venue"],
    } satisfies SetupStatus),
    provision: vi.fn().mockResolvedValue({ provisioned: true, restarting: true }),
    ...joinStubs(),
    restore: vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true }),
    listRestoreDrives: fakeDriveList(),
    uploadedBackup: vi.fn().mockResolvedValue(null),
    restoreFromBucket: vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true }),
    startCloudRecovery: vi.fn(),
    cloudRecoveryStatus: vi.fn(),
    startCloudRecoveryAgain: vi.fn(),
    restoreFromCloud: vi.fn(),
    stageConfiguration: vi.fn(),
    runFiscalTest: vi.fn().mockResolvedValue({ status: "accepted" }),
    resetIncompleteAdopt: vi.fn().mockResolvedValue({ resetStaged: true, restarting: true }),
    ...overrides,
  } as unknown as SetupApi;
}

async function mountSetupApp(api: SetupApi = stubApi()): Promise<SetupApp> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  applyTokens(host);
  mounted.push(host);

  const el = document.createElement("setup-app") as SetupApp;
  el.api = api;
  host.appendChild(el);
  await flush(el);
  return el;
}

/** Drains the microtask queue (settling the awaited boot promise) then Lit's render. */
async function flush(el: SetupApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const wizard = (el: SetupApp) => el.shadowRoot!.querySelector<HTMLElement>("main")!;

/** Awaits the screen's own render, which the shell awaiting its render does not. */
async function screenHost(el: SetupApp, screen: Screen): Promise<HTMLElement> {
  const host = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    `[data-test=screen-${screen}]`,
  )!;
  await host.updateComplete;
  return host;
}

/** TS-private is erased at runtime. */
const readDraft = (el: SetupApp) => (el as unknown as { draft: DeepPartial<ProvisionBody> }).draft;

function goto(el: SetupApp, screen: Screen): void {
  wizard(el).dispatchEvent(
    new CustomEvent("setup-goto", { detail: { screen }, bubbles: true, composed: true }),
  );
}

function patch(el: SetupApp, p: DeepPartial<ProvisionBody>): void {
  wizard(el).dispatchEvent(
    new CustomEvent("setup-patch", { detail: { patch: p }, bubbles: true, composed: true }),
  );
}

function advance(el: SetupApp): void {
  wizard(el).dispatchEvent(new CustomEvent("setup-advance", { bubbles: true, composed: true }));
}

function provisionRequest(el: SetupApp): void {
  wizard(el).dispatchEvent(
    new CustomEvent("provision-requested", { bubbles: true, composed: true }),
  );
}

function restoreRequest(
  el: SetupApp,
  request: {
    file: DriveFileChoice;
    masterKey: string;
    oldBoxGone?: boolean;
    selectedSourceId?: string;
  },
): void {
  wizard(el).dispatchEvent(
    new CustomEvent("restore-requested", {
      detail: {
        request: {
          oldBoxGone: false,
          selectedSourceId: REVIEWED_PREVIEW.sourceId,
          ...REVIEWED_CREDENTIALS,
          ...request,
        },
      },
      bubbles: true,
      composed: true,
    }),
  );
}

function bucketRequest(
  el: SetupApp,
  request: Partial<BucketRestoreRequestDetail> = {},
  answered?: BucketRestoreRequested["answered"],
): void {
  wizard(el).dispatchEvent(
    new CustomEvent("bucket-restore-requested", {
      detail: {
        request: {
          ...REVIEWED_BUCKET,
          oldBoxGone: false,
          venueConfirmed: null,
          ...REVIEWED_CREDENTIALS,
          ...request,
        },
        ...(answered === undefined ? {} : { answered }),
      },
      bubbles: true,
      composed: true,
    }),
  );
}

function cloudRecoveryAction(
  el: SetupApp,
  action: "start" | "status" | "start-again" | "restore",
  pointId?: string,
  oldBoxGone?: boolean,
): void {
  wizard(el).dispatchEvent(
    new CustomEvent("cloud-restore-action", {
      detail:
        action === "restore"
          ? {
              action,
              pointId,
              masterKey: REVIEWED_CREDENTIALS.nodeRecoverySecret,
              oldBoxGone: oldBoxGone ?? false,
              ...REVIEWED_CREDENTIALS,
            }
          : { action, pointId, oldBoxGone },
      bubbles: true,
      composed: true,
    }),
  );
}

/** The box's answers to a Cloud restore's Review, old-box check and clock steps. */
function cloudBox() {
  const { previewCloudRestore, checkRecoverySource, prepareRecovery } = fakeFileRestoreApi();
  return { previewCloudRestore, checkRecoverySource, prepareRecovery };
}
const cloudCheckOf = (el: SetupApp) =>
  el
    .shadowRoot!.querySelector("setup-cloud-restore-screen")
    ?.shadowRoot!.querySelector("setup-recovery-copy")
    ?.shadowRoot!.querySelector<LitElement>("setup-restore-check") ?? null;

function configurationRequest(el: SetupApp, artifact: File, passphrase: string): void {
  wizard(el).dispatchEvent(
    new CustomEvent("configuration-requested", {
      detail: { request: { artifact, passphrase } },
      bubbles: true,
      composed: true,
    }),
  );
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Reads named private shell fields; used where the element is detached and renders nothing. */
function readState(el: SetupApp, keys: string[]): Record<string, unknown> {
  const state = el as unknown as Record<string, unknown>;
  return Object.fromEntries(keys.map((key) => [key, state[key]]));
}

async function screenText(el: SetupApp, screen: Screen, sel: string): Promise<string | null> {
  const host = await screenHost(el, screen);
  return host.shadowRoot!.querySelector<HTMLElement>(sel)?.textContent?.trim() ?? null;
}

/** The words for a setup request refused while the server holds a first setup this page does not. */
const FIRST_SETUP_HELD = {
  provision: [
    "This box has an unfinished first setup, so nothing else can be set up on it yet. Reload this page to see your choices for the unfinished setup.",
    setupEs["shell.provisioning.first_setup_held"],
  ],
  restore: [
    "This box has an unfinished first setup, so this backup wasn't restored. Reload this page to see your choices for the unfinished setup.",
    setupEs["shell.restore.first_setup_held"],
  ],
  reset: [
    "This box has an unfinished first setup, so it wasn't reset. Reload this page to see your choices for the unfinished setup.",
    setupEs["shell.reset.first_setup_held"],
  ],
} as const;
const SETUP_NOT_ACCEPTED = [
  "This box refused this request, because it didn't come from the box's own page over a secure connection. Open this box's own address, starting with https://, then try again.",
  setupEs["shell.setup_not_accepted"],
] as const;
const SETUP_CONFLICT = [
  "This request wasn't carried out. This setup may have changed after this page last read it. Reload this page to see how far this setup has got.",
  setupEs["shell.setup_conflict"],
] as const;
type HeldCode = "setup.owner_required" | "setup.attempt_uncertain" | "setup.attempt_conflict";
const firstSetupHeldWords = (code: HeldCode, kind: keyof typeof FIRST_SETUP_HELD, locale: string) =>
  (code === "setup.owner_required"
    ? SETUP_NOT_ACCEPTED
    : code === "setup.attempt_conflict"
      ? SETUP_CONFLICT
      : FIRST_SETUP_HELD[kind])[locale === "es-ES" ? 1 : 0];
/** What Reload leads to: owner_required comes from a server holding no first setup, the others from one holding one. */
const reloadAfter = (code: HeldCode) =>
  code === "setup.owner_required" ? reloadOntoFirstScreen() : reloadOntoHeldFirstSetup();
/**
 * The screen ends at the refusal and one button, Reload, which reloads the page.
 * Returns nothing: what a reload then shows is {@link reloadAfter}.
 */
async function expectEndsAtReload(
  el: SetupApp,
  screen: Screen,
  selector: string,
  sentence: string,
  locale: string,
): Promise<void> {
  const host = await screenHost(el, screen);
  const label = locale === "es-ES" ? "Recargar" : "Reload";
  expect(host.shadowRoot!.querySelector(selector)!.textContent!.replace(/\s+/g, " ").trim()).toBe(
    sentence,
  );
  expect(
    [...host.shadowRoot!.querySelectorAll("wt-button")].map((b) => b.textContent!.trim()),
  ).toEqual([label]);
  const reload = vi.fn();
  (host as HTMLElement & { reload: () => void }).reload = reload;
  host.shadowRoot!.querySelector<HTMLElement>("[data-test=reload]")!.click();
  expect(reload).toHaveBeenCalledOnce();
}
/** A fresh page on a server holding no first setup shows the first screen of setup, with nothing typed. */
async function reloadOntoFirstScreen(): Promise<void> {
  const el = await mountSetupApp(wizardApi({ claimed: false }).api);
  await expect.poll(() => el.shadowRoot!.querySelector("[data-test=screen-mode]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=screen-first-owner]")).toBeNull();
  expect(el.shadowRoot!.querySelector("setup-provisioning-screen")).toBeNull();
}
/** A fresh page on a server holding an unfinished first setup that the page does not hold: what Reload leads to. */
async function reloadOntoHeldFirstSetup(): Promise<void> {
  const el = await mountSetupApp(wizardApi({ claimed: true, resolution: false }).api);
  await expect
    .poll(() => el.shadowRoot!.querySelector("[data-test=screen-first-owner]"))
    .not.toBeNull();
  const owner = el.shadowRoot!.querySelector<HTMLElement>("[data-test=screen-first-owner]")!;
  const enabled = (name: string) =>
    (owner.querySelector(`[data-test=${name}]`) as (HTMLElement & { disabled: boolean }) | null)
      ?.disabled === false;
  await expect.poll(() => enabled("start-again")).toBe(true);
  expect(enabled("recover-backup")).toBe(true);
}

/** The message under the field `data-test` names: a shared field's own `error`, or else the
 * screen's `#<name>-error` paragraph. */
function messageUnder(screen: HTMLElement, name: string): string | null {
  const field = screen.shadowRoot!.querySelector<HTMLElement & { error: string }>(
    `:is(wt-file-input, setup-drive-backups, wt-master-key-input, wt-input, wt-textarea, wt-combobox)[data-test="${name}"]`,
  );
  if (field !== null) return field.error;
  return screen.shadowRoot!.querySelector(`#${name}-error`)?.textContent ?? null;
}

/** A shared field marks its own control inside its shadow root. */
async function expectBucketSharedFieldsUnmarked(screen: SetupRestoreBucketScreen): Promise<void> {
  expect(screen.shadowRoot!.querySelector("wt-master-key-input")!.error).toBe("");
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
  await screen.updateComplete;
  for (const [field, control] of [["prefix", "input"]] as const) {
    const box = screen.shadowRoot!.querySelector<
      HTMLElement & { error: string; invalid: boolean; updateComplete: Promise<unknown> }
    >(`[data-test=${field}]`)!;
    await box.updateComplete;
    expect({ field, error: box.error, invalid: box.invalid }).toEqual({
      field,
      error: "",
      invalid: false,
    });
    expect(box.shadowRoot!.querySelector(control)!.getAttribute("aria-invalid")).toBe("false");
  }
}

/** The one message above a screen's primary action, or "" when it shows none. */
async function bottomOf(host: HTMLElement): Promise<string> {
  const actions = host.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}

/** The stopped-partway message offers the reset in place of support, and nothing else. */
async function expectAdoptIncompleteWithReset(el: SetupApp): Promise<void> {
  expect(el.shadowRoot!.querySelector("[data-test=screen-connect]")).toBeNull();
  expect((await screenText(el, "provisioning", "[data-error]"))?.replace(/\s+/g, " ")).toBe(
    "An earlier attempt to join this box to a venue stopped partway and can't be finished. Press Reset this box, then join again.",
  );
  const host = await screenHost(el, "provisioning");
  expect(host.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
  expect(host.shadowRoot!.querySelector("[data-test=reload]")).toBeNull();
  expect(host.shadowRoot!.querySelector("[data-test=reset]")?.textContent?.trim()).toBe(
    "Reset this box",
  );
}

describe("setup-app", () => {
  it("draws text on the page itself, outside the app, at the 14px body size", () => {
    // In the app, tokens sit on <html> and index.html styles <body>; anything rendered straight into
    // the page rather than inside the app's own element inherits the body's size.
    const style = document.createElement("style");
    style.textContent = /<style>([\s\S]*?)<\/style>/.exec(indexHtml)![1]!;
    document.head.append(style);
    applyTokens(document.documentElement);
    try {
      expect(getComputedStyle(document.body).fontSize).toBe("14px");
    } finally {
      style.remove();
      document.documentElement.removeAttribute("data-wt-theme-root");
    }
  });

  it("draws text on the page itself at the theme's Normal weight", () => {
    const style = document.createElement("style");
    style.textContent = /<style>([\s\S]*?)<\/style>/.exec(indexHtml)![1]!;
    document.head.append(style);
    applyTokens(document.documentElement);
    document.documentElement.style.setProperty("--wt-font-weight-normal", "800");
    try {
      expect(getComputedStyle(document.body).fontWeight).toBe("800");
    } finally {
      style.remove();
      document.documentElement.style.removeProperty("--wt-font-weight-normal");
      document.documentElement.removeAttribute("data-wt-theme-root");
    }
  });

  it("draws its text at the 14px body size", async () => {
    const el = await mountSetupApp();
    expect(getComputedStyle(wizard(el)).fontSize).toBe("14px");
  });

  it("ignores an old failed boot read after a newer connection check succeeds", async () => {
    let rejectOld!: (error: Error) => void;
    const getStatus = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectOld = reject;
          }),
      )
      .mockResolvedValue({ environment: "production", needs: ["venue"] });
    const el = await mountSetupApp(stubApi({ getStatus }));
    const host = await screenHost(el, "connection");
    host.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
    await flush(el);
    rejectOld(new TypeError("old network failure"));
    await flush(el);
    goto(el, "connection");
    await flush(el);
    expect(actionRefusal(await screenHost(el, "connection"))).toBeNull();
  });

  it.each([true, false])(
    "releases a pending connection check when reattached before settlement: %s",
    async (reattachFirst) => {
      let settle!: (status: SetupStatus) => void;
      const status: SetupStatus = {
        provisioned: false,
        environment: "preproduction",
        needs: ["venue"],
      };
      const getStatus = vi
        .fn()
        .mockResolvedValueOnce(status)
        .mockImplementationOnce(
          () =>
            new Promise<SetupStatus>((resolve) => {
              settle = resolve;
            }),
        )
        .mockResolvedValue(status);
      const getDiscovery = vi.fn().mockResolvedValue({ caDownloadAvailable: true });
      const el = await mountSetupApp(stubApi({ getStatus, getDiscovery }));
      const parent = el.parentElement!;
      (await screenHost(el, "connection"))
        .shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!
        .click();
      await flush(el);
      el.remove();
      if (reattachFirst) parent.appendChild(el);
      settle(status);
      await flush(el);
      if (!reattachFirst) {
        parent.appendChild(el);
        await flush(el);
      }
      // The load's read, and, once the first page shows, that page's own.
      expect(getDiscovery).toHaveBeenCalledTimes(reattachFirst ? 2 : 1);
      expect(getStatus).toHaveBeenCalledTimes(2);
      if (!reattachFirst) {
        const control = (
          await screenHost(el, "connection")
        ).shadowRoot!.querySelector<HTMLButtonElement>("[data-test=continue]")!;
        expect(control.disabled).toBe(false);
        control.click();
        await flush(el);
      }
      expect(el.shadowRoot!.querySelector("[data-test=screen-mode]")).not.toBeNull();
    },
  );

  it("preserves the draft and opens connection help separately after a failed provision", async () => {
    const el = await mountSetupApp(
      stubApi({ provision: vi.fn().mockRejectedValue(new TypeError("network")) }),
    );
    patch(el, { venue: { legalName: "The Table" } });
    provisionRequest(el);
    await flush(el);
    const host = await screenHost(el, "provisioning");
    const link = host.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=trust-help]")!;
    expect(link.getAttribute("href")).toBe("/setup/trust");
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
    expect(readDraft(el).venue?.legalName).toBe("The Table");
  });

  it("starts certificate setup before collecting details on a box with its own CA", async () => {
    const getDiscovery = vi.fn().mockResolvedValue({ caDownloadAvailable: true });
    const el = await mountSetupApp(stubApi({ getDiscovery }));
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-mode]")).toBeNull();
    const host = await screenHost(el, "connection");
    expect(host.shadowRoot!.querySelector("[data-test=trust-help]")?.textContent?.trim()).toBe(
      "Install certificate",
    );
    host.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-mode]")).not.toBeNull();
  });

  it("shows progress while retrying discovery", async () => {
    const getDiscovery = vi
      .fn()
      .mockRejectedValueOnce(new TypeError())
      .mockReturnValue(new Promise(() => {}));
    const el = await mountSetupApp(stubApi({ getDiscovery }));
    const root = (await screenHost(el, "connection")).shadowRoot!;
    expect(root.querySelector("[data-stage=unreachable]")).not.toBeNull();
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await flush(el);
    expect(
      root.querySelector<HTMLElement & { loading: boolean }>("[data-first-read-retry]")?.loading,
    ).toBe(true);
  });
  it("keeps the connection step open when the check fails and allows a fresh check", async () => {
    const getStatus = vi.fn().mockRejectedValue(new TypeError("network"));
    const el = await mountSetupApp(
      stubApi({
        getStatus,
        getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: true }),
      }),
    );
    await flush(el);
    const host = await screenHost(el, "connection");
    host.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-mode]")).toBeNull();
    expect(actionRefusal(await screenHost(el, "connection"))?.textContent).toContain(
      "Can't reach the box.",
    );
    const retry = deferred<SetupStatus>();
    getStatus.mockReturnValue(retry.promise);
    host.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
    await flush(el);
    expect(actionRefusal(await screenHost(el, "connection"))).toBeNull();
    retry.resolve({ provisioned: false, environment: "preproduction", needs: ["venue"] });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-mode]")).not.toBeNull();
  });

  it("says Setup is unavailable at this address when its status route answers 404", async () => {
    const el = await mountSetupApp(
      stubApi({
        getStatus: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
        getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: true }),
      }),
    );
    await flush(el);
    const host = await screenHost(el, "connection");
    const body = host.shadowRoot!.textContent! + actionRefusal(host)!.textContent!;
    expect(actionRefusal(host)?.textContent).toBe(
      "Setup isn't available at this address. This box may already be set up, or this address may belong to another site. Check the address, then reload this page.",
    );
    expect(body).not.toContain("Can't reach the box.");
    expect(body).not.toContain("power");
    expect(host.shadowRoot!.querySelector("[data-test=continue]")).toBeNull();
  });

  it("says it could not reach the server when nothing answers at all", async () => {
    const el = await mountSetupApp(
      stubApi({
        getStatus: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: true }),
      }),
    );
    await flush(el);
    const host = await screenHost(el, "connection");
    const body = host.shadowRoot!.textContent!;
    expect(host.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent).toContain(
      "Can't reach the box.",
    );
    expect(body).not.toContain(
      "Setup isn't available at this address. This box may already be set up, or this address may belong to another site. Check the address, then reload this page.",
    );
    expect(host.shadowRoot!.querySelector("[data-test=continue]")).not.toBeNull();
  });

  /**
   * The connection screen hides its own Continue after the 404, so the shell is driven through the
   * `connection-continue` event it listens for rather than through a click.
   */
  it("never leaves the connection screen with neither a message nor an action", async () => {
    const getStatus = vi.fn().mockRejectedValue({ code: "server.internal", status: 404 });
    const el = await mountSetupApp(
      stubApi({
        getStatus,
        getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: true }),
      }),
    );
    await flush(el);
    const host = await screenHost(el, "connection");
    expect(actionRefusal(host)!.textContent).toContain(
      "Setup isn't available at this address. This box may already be set up, or this address may belong to another site. Check the address, then reload this page.",
    );
    expect(host.shadowRoot!.querySelector("[data-test=continue]")).toBeNull();

    // A check that has not answered yet: the previous outcome no longer applies, and the new one is
    // not known.
    getStatus.mockReturnValue(new Promise(() => {}));
    host.dispatchEvent(new CustomEvent("connection-continue"));
    await flush(el);

    const during = await screenHost(el, "connection");
    expect(during.shadowRoot!.textContent).not.toContain(
      "Setup isn't available at this address. This box may already be set up, or this address may belong to another site. Check the address, then reload this page.",
    );
    expect(actionRefusal(during)).toBeNull();
    expect(during.shadowRoot!.querySelector("[data-test=continue]")).not.toBeNull();
  });

  it("shows the standard request refusal when the setup status route answers with an unexplained error", async () => {
    const el = await mountSetupApp(
      stubApi({
        getStatus: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
        getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: true }),
      }),
    );
    await flush(el);
    const host = await screenHost(el, "connection");
    const body = host.shadowRoot!.textContent!;
    expect(body).not.toContain(
      "Setup isn't available at this address. This box may already be set up, or this address may belong to another site. Check the address, then reload this page.",
    );
    expect(body).toContain("This page couldn't check how far this setup has got. Try again.");
    expect(body).not.toContain("Can't reach the box.");
  });

  it("renders the four-choice onboarding screen on boot", async () => {
    const el = await mountSetupApp();
    expect(el.shadowRoot!.querySelector("[data-test=screen-mode]")).not.toBeNull();
    const mode = await screenHost(el, "mode");
    expect(mode.shadowRoot!.querySelector("h1")?.textContent).toContain("Set up this box");
  });

  it("routes Join or recover through its subchooser to the mirror connection form", async () => {
    const el = await mountSetupApp();
    const mode = await screenHost(el, "mode");
    mode.shadowRoot!.querySelector<HTMLElement>("[data-test=choose-existing]")!.click();
    await el.updateComplete;
    const subchooser = await screenHost(el, "role");
    subchooser.shadowRoot!.querySelector<HTMLElement>("[data-test=choose-mirror]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=screen-connect]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=screen-mode]")).toBeNull();
  });

  it.each([true, false])(
    "USB origin is applied on boot and replaced on the connection read (starts USB: %s)",
    async (usb) => {
      const status = { provisioned: false, environment: "preproduction", needs: ["venue"] };
      const getStatus = vi
        .fn()
        .mockResolvedValue({ ...status, ...(usb ? { installationOrigin: "usb" } : {}) });
      const el = await mountSetupApp(stubApi({ getStatus }));
      let mode = await screenHost(el, "mode");
      expect(mode.shadowRoot!.querySelector("[data-test=choose-demo]") === null).toBe(usb);
      getStatus.mockResolvedValue({ ...status, ...(!usb ? { installationOrigin: "usb" } : {}) });
      goto(el, "connection");
      await el.updateComplete;
      const connection = await screenHost(el, "connection");
      connection.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
      await flush(el);
      mode = await screenHost(el, "mode");
      expect(mode.shadowRoot!.querySelector("[data-test=choose-demo]") === null).toBe(!usb);
      expect(mode.shadowRoot!.querySelector("[data-test=choose-prepare]")).not.toBeNull();
    },
  );

  it("boot reads the box environment via getStatus and the mode screen offers a production box no practice choices", async () => {
    const getStatus = vi.fn().mockResolvedValue({
      provisioned: false,
      environment: "production",
      needs: ["venue"],
    } satisfies SetupStatus);
    const el = await mountSetupApp(stubApi({ getStatus }));
    await flush(el);
    expect(getStatus).toHaveBeenCalledOnce();
    const mode = await screenHost(el, "mode");
    expect(mode.shadowRoot!.querySelector("[data-test=choose-demo]")).toBeNull();
    expect(mode.shadowRoot!.querySelector("[data-test=choose-prepare]")).toBeNull();
    expect(mode.shadowRoot!.querySelector("[data-test=choose-live]")).not.toBeNull();
  });

  it("keeps automatic reports off across a reload before provisioning", async () => {
    const api = stubApi();
    const review = async () => {
      const el = await mountSetupApp(api);
      patch(el, { mode: "prepare" });
      goto(el, "review");
      await el.updateComplete;
      const screen = await screenHost(el, "review");
      return { el, box: screen.shadowRoot!.querySelector<HTMLInputElement>("#error-reports")! };
    };
    const first = await review();
    expect(first.box.checked).toBe(true);
    first.box.click();
    patch(first.el, { mode: "demo" });
    expect(assembleBody(readDraft(first.el))).not.toHaveProperty("errorReportsEnabled");
    patch(first.el, { mode: "prepare" });
    expect(readDraft(first.el).errorReportsEnabled).toBe(false);
    first.el.remove();
    const reloaded = await review();
    expect(reloaded.box.checked).toBe(false);
    reloaded.el.remove();
    vi.mocked(api.getStatus).mockResolvedValueOnce({
      environment: "preproduction",
      provisioned: false,
      needs: ["venue"],
      cloudSignInAvailable: true,
    });
    sessionStorage.setItem("waitron-setup-cloud-return", JSON.stringify({ mode: "prepare" }));
    sessionStorage.setItem("waitron-setup-cloud-result", "cancelled");
    const next = await review();
    expect(next.box.checked).toBe(false);
    provisionRequest(next.el);
    await flush(next.el);
    expect(vi.mocked(api.provision).mock.calls[0]?.[0]).toMatchObject({
      errorReportsEnabled: false,
    });
    next.el.remove();
    expect((await review()).box.checked).toBe(true);
  });

  it("passes the status's example error report to review, from boot and from a fresh check", async () => {
    const reviewExample = async (el: Awaited<ReturnType<typeof mountSetupApp>>) => {
      patch(el, { mode: "prepare" });
      goto(el, "review");
      await el.updateComplete;
      return ((await screenHost(el, "review")) as SetupReviewScreen).errorReportExample;
    };
    const status = { environment: "preproduction", needs: ["venue"] } as SetupStatus;
    const booted = await mountSetupApp(
      stubApi({
        getStatus: vi.fn().mockResolvedValue({ ...status, errorReportExample: "{}" }),
      }),
    );
    await flush(booted);
    expect(await reviewExample(booted)).toBe("{}");

    const getStatus = vi.fn().mockResolvedValue(status);
    const el = await mountSetupApp(
      stubApi({
        getStatus,
        getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: true }),
      }),
    );
    await flush(el);
    getStatus.mockResolvedValue({ ...status, errorReportExample: '{"count":2}' });
    (await screenHost(el, "connection"))
      .shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!
      .click();
    await flush(el);
    expect(await reviewExample(el)).toBe('{"count":2}');
  });

  it("still renders when boot's getStatus rejects (the try/catch is proven)", async () => {
    const getStatus = vi.fn().mockRejectedValue({ code: "server.internal" });
    const el = await mountSetupApp(stubApi({ getStatus }));
    await flush(el);
    const connection = await screenHost(el, "connection");
    expect(connection.shadowRoot!.querySelector("[data-test=continue]")).not.toBeNull();
    goto(el, "mode");
    await el.updateComplete;
    const mode = await screenHost(el, "mode");
    expect(mode.shadowRoot!.querySelector("[data-test=choose-demo]")).not.toBeNull();
    expect(mode.shadowRoot!.querySelector("[data-test=choose-prepare]")).not.toBeNull();
  });

  it("#goto flips the visible screen", async () => {
    const el = await mountSetupApp();
    goto(el, "review");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=screen-mode]")).toBeNull();
  });

  it("renders a screen for every state the machine can reach", async () => {
    const el = await mountSetupApp();
    const screens: Screen[] = [
      "connect",
      "restore",
      "live-source",
      "configuration-preview",
      "admin",
      "venue",
      "cert",
      "review",
      "provisioning",
      "done",
      "mode",
      "role",
    ];
    for (const screen of screens) {
      goto(el, screen);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector(`[data-test=screen-${screen}]`)).not.toBeNull();
    }
  });

  it("stages a preparation export and prefills the live venue draft", async () => {
    const preview = {
      venue: {
        country: "ES",
        taxId: "B12345678",
        legalName: "Prepared SL",
        id: "exported-id",
        name: "Prepared",
        invoiceLocales: ["es-ES"],
        fiscalTerritory: "ES-common",
        addressLine1: "Calle 1",
        addressLine2: null,
        postalCode: "28001",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "06:00",
        seriesCode: "F",
        correctiveSeriesCode: "R",
      },
      modules: ["core"],
      stationsWithoutOutput: [],
      reconnectModules: ["core"],
    };
    const stageConfiguration = vi.fn().mockResolvedValue(preview);
    const el = await mountSetupApp(stubApi({ stageConfiguration }));
    const artifact = new File(["encrypted"], "prepared.waitron-config");
    configurationRequest(el, artifact, "a strong passphrase");
    await flush(el);
    expect(stageConfiguration).toHaveBeenCalledWith(artifact, "a strong passphrase");
    expect(el.shadowRoot!.querySelector("[data-test=screen-configuration-preview]")).not.toBeNull();
    expect(readDraft(el)).toMatchObject({
      configurationImport: true,
      venue: { taxId: "B12345678", name: "Prepared" },
    });
    expect((readDraft(el).venue as Record<string, unknown>).id).toBeUndefined();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=screen-configuration-preview]")!
      .shadowRoot!.querySelector<HTMLElement>("wt-choice-row[data-test=same-tax-id]")!
      .click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-admin]")).not.toBeNull();
    expect(readDraft(el)).toMatchObject({ venue: { taxId: "B12345678" } });
    expect(readDraft(el).newTaxpayer).toBeUndefined();
  });

  describe("the taxpayer choice after staging a configuration", () => {
    const exported = {
      country: "ES",
      taxId: "B12345678",
      legalName: "Old Owner SL",
      taxpayerDomicile: "Calle Vieja 1, 28001 Madrid, Madrid",
      name: "Prepared",
      invoiceLocales: ["es-ES"],
      fiscalTerritory: "ES-common",
      addressLine1: "Calle 1",
      addressLine2: null,
      postalCode: "28001",
      city: "Madrid",
      province: "Madrid",
      timeZone: "Europe/Madrid",
      dayCutover: "06:00",
      seriesCode: "OLD",
      fullSeriesCode: "OLDF",
      correctiveSeriesCode: "OLDR",
      fullCorrectiveSeriesCode: "OLDFR",
    };
    const taxpayerFields = {
      taxId: "B12345678",
      legalName: "Old Owner SL",
      taxpayerDomicile: "Calle Vieja 1, 28001 Madrid, Madrid",
      seriesCode: "OLD",
      fullSeriesCode: "OLDF",
      correctiveSeriesCode: "OLDR",
      fullCorrectiveSeriesCode: "OLDFR",
    };
    const typed = {
      taxId: "A58818501",
      legalName: "New Owner SL",
      taxpayerDomicile: "Calle Nueva 2, 28002 Madrid, Madrid",
      seriesCode: "NEW",
      fullSeriesCode: "NEWF",
      correctiveSeriesCode: "NEWR",
      fullCorrectiveSeriesCode: "NEWFR",
    };

    async function staged(
      api: Partial<Record<keyof SetupApi, unknown>> = {},
      venue: ConfigurationPreview["venue"] = exported,
    ) {
      const stageConfiguration = vi
        .fn()
        .mockResolvedValue({ venue, modules: [], stationsWithoutOutput: [], reconnectModules: [] });
      const el = await mountSetupApp(stubApi({ stageConfiguration, ...api }));
      patch(el, { mode: "live" });
      configurationRequest(el, new File(["encrypted"], "old.waitron-config"), "passphrase");
      await flush(el);
      return el;
    }

    async function choose(el: SetupApp, newTaxpayer: boolean): Promise<void> {
      const preview = el.shadowRoot!.querySelector("[data-test=screen-configuration-preview]");
      (preview ?? wizard(el)).dispatchEvent(
        new CustomEvent("taxpayer-chosen", {
          detail: { newTaxpayer },
          bubbles: true,
          composed: true,
        }),
      );
      await flush(el);
    }

    function venueValue(venue: HTMLElement, key: string): string {
      return (venue.shadowRoot!.querySelector(`[data-test=${key}]`) as unknown as { value: string })
        .value;
    }

    it("asks afresh for a new taxpayer's details and sends them with newTaxpayer", async () => {
      const provision = vi.fn().mockResolvedValue({ provisioned: true, restarting: true });
      const el = await staged({ provision });
      await choose(el, true);
      expect(el.shadowRoot!.querySelector("[data-test=screen-admin]")).not.toBeNull();
      goto(el, "venue");
      await el.updateComplete;
      const venue = await screenHost(el, "venue");
      // The old registered address is dropped: an empty line opens as the venue's address.
      const fiscal = ["taxId", "legalName"];
      expect(
        venue.shadowRoot!.querySelector<HTMLElement & { checked: boolean }>(
          "[data-test=registeredSameAsVenue]",
        )!.checked,
      ).toBe(true);
      expect(
        venue.shadowRoot!.querySelector("[data-test=registeredStreet]")?.hasAttribute("hidden"),
      ).toBe(true);
      // Behind the switch, the parts hold nothing of the old taxpayer's registered address.
      venue.shadowRoot!.querySelector("[data-test=registeredSameAsVenue]")!.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { checked: false },
          bubbles: true,
          composed: true,
        }),
      );
      await (venue as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
      expect(
        Object.fromEntries(
          [
            "registeredStreet",
            "registeredLine2",
            "registeredPostalCode",
            "registeredCity",
            "registeredProvince",
          ].map((key) => [key, venueValue(venue, key)]),
        ),
      ).toEqual({
        registeredStreet: "",
        registeredLine2: "",
        registeredPostalCode: "",
        registeredCity: "",
        registeredProvince: "",
      });
      expect(Object.fromEntries(fiscal.map((key) => [key, venueValue(venue, key)]))).toEqual({
        taxId: "",
        legalName: "",
      });
      expect(venue.shadowRoot!.querySelector('[data-test$="seriesCode" i]')).toBeNull();
      expect(readDraft(el).venue).not.toHaveProperty("seriesCode");
      expect(venueValue(venue, "name")).toBe("Prepared");
      patch(el, { venue: typed });
      provisionRequest(el);
      await flush(el);
      const body = provision.mock.calls[0]![0] as ProvisionBody & { newTaxpayer?: boolean };
      expect(body.newTaxpayer).toBe(true);
      expect(body.configurationImport).toBe(true);
      expect(body.venue).toMatchObject({ ...typed, country: "ES" });
      expect(body.venue).toMatchObject({ name: "Prepared", city: "Madrid" });
    });

    it("keeps the exported taxpayer for the same tax ID, without newTaxpayer", async () => {
      const provision = vi.fn().mockResolvedValue({ provisioned: true, restarting: true });
      const el = await staged({ provision });
      await choose(el, false);
      expect(el.shadowRoot!.querySelector("[data-test=screen-admin]")).not.toBeNull();
      provisionRequest(el);
      await flush(el);
      const body = provision.mock.calls[0]![0] as ProvisionBody;
      expect(Object.hasOwn(body, "newTaxpayer")).toBe(false);
      expect(body.configurationImport).toBe(true);
      expect(body.venue).toMatchObject(taxpayerFields);
    });

    it("drafts an export's empty address fields as empty text, so the form shows them empty", async () => {
      const emptyAddress = { addressLine1: null, postalCode: null, city: null, province: null };
      const provision = vi.fn().mockResolvedValue({ provisioned: true, restarting: true });
      const el = await staged({ provision }, { ...exported, ...emptyAddress });
      expect(readDraft(el).venue).toMatchObject({
        name: "Prepared",
        taxId: "B12345678",
        addressLine1: "",
        postalCode: "",
        city: "",
        province: "",
      });
      await choose(el, false);
      goto(el, "venue");
      await el.updateComplete;
      const venue = await screenHost(el, "venue");
      expect(
        Object.fromEntries(Object.keys(emptyAddress).map((key) => [key, venueValue(venue, key)])),
      ).toEqual({ addressLine1: "", postalCode: "", city: "", province: "" });
      provisionRequest(el);
      await flush(el);
      const body = provision.mock.calls[0]![0] as ProvisionBody;
      const sent = body.venue as unknown as Record<string, unknown>;
      expect(Object.keys(emptyAddress).filter((key) => sent[key] === null)).toEqual([]);
      expect(body.venue.addressLine2).toBeNull();
    });

    it("clears an earlier export's address when the next export's address is empty", async () => {
      const emptyAddress = { addressLine1: null, postalCode: null, city: null, province: null };
      const stageConfiguration = vi
        .fn()
        .mockResolvedValueOnce({
          venue: exported,
          modules: [],
          stationsWithoutOutput: [],
          reconnectModules: [],
        })
        .mockResolvedValueOnce({
          venue: { ...exported, ...emptyAddress },
          modules: [],
          stationsWithoutOutput: [],
          reconnectModules: [],
        });
      const el = await staged({ stageConfiguration });
      expect(readDraft(el).venue).toMatchObject({ addressLine1: "Calle 1", city: "Madrid" });
      configurationRequest(el, new File(["encrypted"], "new.waitron-config"), "passphrase");
      await flush(el);
      const blank = { addressLine1: "", postalCode: "", city: "", province: "" };
      expect(readDraft(el).venue).toMatchObject(blank);
      await choose(el, false);
      goto(el, "venue");
      await el.updateComplete;
      const venue = await screenHost(el, "venue");
      expect(
        Object.fromEntries(Object.keys(blank).map((key) => [key, venueValue(venue, key)])),
      ).toEqual(blank);
    });

    it("sends no operation description from the export", async () => {
      const provision = vi.fn().mockResolvedValue({ provisioned: true, restarting: true });
      const el = await staged({ provision });
      await choose(el, false);
      provisionRequest(el);
      await flush(el);
      const body = provision.mock.calls[0]![0] as ProvisionBody;
      expect(Object.keys(body.venue)).not.toContain("operationDescription");
    });

    it("puts the exported taxpayer back when new is changed to same", async () => {
      const provision = vi.fn().mockResolvedValue({ provisioned: true, restarting: true });
      const el = await staged({ provision });
      await choose(el, true);
      patch(el, { venue: typed });
      await choose(el, false);
      provisionRequest(el);
      await flush(el);
      const body = provision.mock.calls[0]![0] as ProvisionBody;
      expect(Object.hasOwn(body, "newTaxpayer")).toBe(false);
      expect(body.venue).toMatchObject(taxpayerFields);
    });

    it("clears an earlier screen's refusal when the choice moves on", async () => {
      const provision = vi
        .fn()
        .mockRejectedValue({ code: "setup.request_invalid", params: { field: "taxId" } });
      const el = await staged({ provision });
      await choose(el, true);
      patch(el, { venue: { ...typed, taxId: "B12345678" } });
      provisionRequest(el);
      await flush(el);
      expect(readState(el, ["venueInvalidField"]).venueInvalidField).toBe("taxId");
      configurationRequest(el, new File(["encrypted"], "old.waitron-config"), "passphrase");
      await flush(el);
      await choose(el, true);
      expect(readState(el, ["screen", "venueInvalidField"])).toEqual({
        screen: "admin",
        venueInvalidField: undefined,
      });
    });

    it("forgets the choice when a configuration is staged again", async () => {
      const el = await staged();
      await choose(el, true);
      configurationRequest(el, new File(["encrypted"], "old.waitron-config"), "passphrase");
      await flush(el);
      expect(Object.hasOwn(readDraft(el), "newTaxpayer")).toBe(false);
      expect(readDraft(el).venue).toMatchObject(taxpayerFields);
    });

    it("forgets the choice when the mode switches to demo", async () => {
      const el = await staged();
      await choose(el, true);
      patch(el, { mode: "demo" });
      expect(Object.hasOwn(readDraft(el), "newTaxpayer")).toBe(false);
      expect(readDraft(el).configurationImport).toBeUndefined();
    });

    it("sends a refused new tax ID back to the venue form, marked and focused", async () => {
      const provision = vi
        .fn()
        .mockRejectedValue({ code: "setup.request_invalid", params: { field: "taxId" } });
      const el = await staged({ provision });
      await choose(el, true);
      patch(el, { venue: { ...typed, taxId: "B12345678" } });
      provisionRequest(el);
      await flush(el);
      const venue = await screenHost(el, "venue");
      const input = venue.shadowRoot!.querySelector<
        HTMLElement & { error: string; updateComplete: Promise<unknown> }
      >("wt-input[name=taxId]")!;
      await input.updateComplete;
      expect(input.hasAttribute("invalid")).toBe(true);
      expect(input.error).toBe("Check the tax ID. A new business needs its own.");
      await vi.waitFor(() => expect(venue.shadowRoot!.activeElement).toBe(input));
    });
  });

  it("stages the selected backup and advances to done", async () => {
    const restore = vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true });
    const el = await mountSetupApp(stubApi({ restore }));
    const request = {
      file: driveChoice(DRIVE_BACKUP),
      masterKey: "recovery-key",
    };
    restoreRequest(el, request);
    await flush(el);
    expect(restore).toHaveBeenCalledWith(
      request.file,
      request.masterKey,
      REVIEWED_PREVIEW.sourceId,
      false,
      REVIEWED_CREDENTIALS,
    );
    expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
  });

  it("routes a failed restore back to the restore form", async () => {
    const restore = vi.fn().mockRejectedValue({ code: "server.internal", params: {} });
    const el = await mountSetupApp(stubApi({ restore }));
    restoreRequest(el, {
      file: driveChoice(DRIVE_BACKUP),
      masterKey: "recovery-key",
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-restore]")).not.toBeNull();
    expect(await bottomOf(await screenHost(el, "restore"))).toBe(
      "Request unsuccessful, please try again.",
    );
  });

  it("shows Cloud approval and stages only the snapshot the operator confirmed", async () => {
    const requestId = "b6cbaee9-ee8b-4da5-b023-900547debb94";
    const pointId = "3a1d5560-c5bd-407a-b596-e63fbe2600d5";
    const pending = {
      requestId,
      code: "12345678",
      openCloudUrl: `https://cloud.example.test/recover#request=${requestId}`,
      expiresAt: "2026-09-24T12:00:00.000Z",
      state: "awaiting_owner",
    };
    const approved = {
      ...pending,
      state: "approved",
      point: {
        id: pointId,
        venueId: "a7f570e8-e510-49eb-b1a7-096ff72171f5",
        capturedAt: "2026-09-24T10:00:00.000Z",
        modules: { core: 1 },
      },
    };
    const startCloudRecovery = vi.fn().mockResolvedValue(pending);
    const cloudRecoveryStatus = vi.fn().mockResolvedValue(approved);
    const restoreFromCloud = vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true });
    const el = await mountSetupApp(
      stubApi({ startCloudRecovery, cloudRecoveryStatus, restoreFromCloud }),
    );
    goto(el, "cloud-restore");
    await flush(el);
    cloudRecoveryAction(el, "start");
    await flush(el);
    expect((await screenHost(el, "cloud-restore")).shadowRoot!.textContent).toContain("12345678");
    cloudRecoveryAction(el, "status");
    await flush(el);
    expect(
      (await screenHost(el, "cloud-restore")).shadowRoot!.querySelector(
        "time[datetime='2026-09-24T10:00:00.000Z']",
      ),
    ).not.toBeNull();
    cloudRecoveryAction(el, "restore", pointId);
    await flush(el);
    expect(restoreFromCloud).toHaveBeenCalledWith(
      pointId,
      REVIEWED_CREDENTIALS.nodeRecoverySecret,
      false,
      REVIEWED_CREDENTIALS,
    );
    expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
    const done = (await screenHost(el, "done")) as SetupDoneScreen;
    expect(done.restored).toBe("cloud");
    expect(done.shadowRoot!.querySelector("[data-test=device-steps]")).not.toBeNull();
  });

  it("retries a failed copy list without starting recovery again or selecting a copy", async () => {
    const view = { version: 2, state: "approved", requestId: "request" };
    const cloudRecoveryPoints = vi
      .fn()
      .mockRejectedValueOnce(new TypeError())
      .mockResolvedValue({ ...view, points: [] });
    const startCloudRecovery = vi.fn().mockResolvedValue(view);
    const selectCloudRecoveryPoint = vi.fn();
    const el = await mountSetupApp(
      stubApi({ startCloudRecovery, cloudRecoveryPoints, selectCloudRecoveryPoint }),
    );
    goto(el, "cloud-restore");
    await flush(el);
    cloudRecoveryAction(el, "start");
    await flush(el);
    const root = (await screenHost(el, "cloud-restore")).shadowRoot!;
    const list = deferred<typeof view & { points: never[] }>();
    cloudRecoveryPoints.mockReturnValueOnce(list.promise);
    expect(root.querySelector("[data-stage=unreachable]")).not.toBeNull();
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await expect.poll(() => root.querySelector("wt-placeholder")).not.toBeNull();
    expect(getComputedStyle(root.querySelector(".read-list-shapes")!).borderTopWidth).toBe("0px");
    expect(root.querySelector(".empty-read-message")).toBeNull();
    list.resolve({ ...view, points: [] });
    await flush(el);
    expect(root.querySelector(".empty-read-message")).not.toBeNull();
    expect(
      root.querySelector(".empty-read-message")!.getBoundingClientRect().width,
    ).toBeGreaterThan(1);
    expect(startCloudRecovery).toHaveBeenCalledTimes(1);
    expect(selectCloudRecoveryPoint).not.toHaveBeenCalled();
  });

  it("starts with the earlier copy named by Cloud and shows its capture time", async () => {
    const approved = {
      version: 2,
      state: "approved",
      requestId: "b6cbaee9-ee8b-4da5-b023-900547debb94",
      code: "12345678",
      openCloudUrl: "https://cloud.example.test/recover",
      expiresAt: "2026-09-24T12:00:00.000Z",
    };
    const newest = {
      id: "3a1d5560-c5bd-407a-b596-e63fbe2600d5",
      venueId: "a7f570e8-e510-49eb-b1a7-096ff72171f5",
      capturedAt: "2026-09-24T10:00:00.000Z",
      modules: { core: 1 },
    };
    const earlier = {
      ...newest,
      id: "dc0f49fe-28e4-4d59-b4ff-f58ae673657d",
      capturedAt: "2026-09-23T10:00:00.000Z",
    };
    const selectCloudRecoveryPoint = vi.fn().mockResolvedValue({ ...approved, point: newest });
    const cloudRecoveryPoints = vi
      .fn()
      .mockResolvedValue({ ...approved, points: [newest, earlier] });
    const el = await mountSetupApp(
      stubApi({
        cloudRecoveryStatus: vi
          .fn()
          .mockResolvedValueOnce({ ...approved, point: earlier })
          .mockResolvedValue(approved),
        cloudRecoveryPoints,
        selectCloudRecoveryPoint,
      }),
    );
    goto(el, "cloud-restore");
    await flush(el);
    cloudRecoveryAction(el, "status");
    await flush(el);
    const root = (await screenHost(el, "cloud-restore")).shadowRoot!;
    const selected = root.querySelector<HTMLInputElement>('input[type="radio"]:checked');
    expect(selected?.value).toBe(earlier.id);
    expect(selected?.closest("label")?.querySelector("time")?.dateTime).toBe(earlier.capturedAt);
    cloudRecoveryPoints.mockRejectedValueOnce(new TypeError());
    cloudRecoveryAction(el, "status");
    await flush(el);
    expect(root.querySelector<HTMLInputElement>("input:checked")?.value).toBe(earlier.id);
    const pending = deferred<typeof approved & { points: (typeof newest)[] }>();
    cloudRecoveryPoints.mockReturnValueOnce(pending.promise);
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await flush(el);
    expect(
      root.querySelector<HTMLElement & { loading: boolean }>("[data-first-read-retry]")?.loading,
    ).toBe(true);
    expect(root.querySelector<HTMLInputElement>("input:checked")?.value).toBe(earlier.id);
    pending.resolve({ ...approved, points: [newest, earlier] });
    await flush(el);
    expect(root.querySelectorAll("input[type=radio]")).toHaveLength(2);
    expect(selectCloudRecoveryPoint).not.toHaveBeenCalled();
  });

  it("selects the newest copy once, then resets confirmations when another copy is confirmed", async () => {
    const base = {
      requestId: "b6cbaee9-ee8b-4da5-b023-900547debb94",
      code: "12345678",
      openCloudUrl: "https://cloud.example.test/recover",
      expiresAt: "2026-09-24T12:00:00.000Z",
      state: "approved",
      version: 2,
    };
    const newest = {
      id: "3a1d5560-c5bd-407a-b596-e63fbe2600d5",
      venueId: "a7f570e8-e510-49eb-b1a7-096ff72171f5",
      capturedAt: "2026-09-24T10:00:00.000Z",
      modules: { core: 1 },
    };
    const older = {
      ...newest,
      id: "dc0f49fe-28e4-4d59-b4ff-f58ae673657d",
      capturedAt: "2026-09-23T10:00:00.000Z",
    };
    let finishSelection!: (view: unknown) => void;
    const selecting = new Promise((resolve) => {
      finishSelection = resolve;
    });
    const selectCloudRecoveryPoint = vi
      .fn()
      .mockResolvedValueOnce({ ...base, point: newest })
      .mockReturnValueOnce(selecting)
      .mockResolvedValueOnce({ ...base, points: [older], selectionNotice: "stale" })
      .mockResolvedValueOnce({ ...base, point: older })
      .mockResolvedValueOnce({ ...base, point: older })
      .mockResolvedValueOnce({ ...base, selectionNotice: "fixed" });
    const el = await mountSetupApp(
      stubApi({
        cloudRecoveryStatus: vi
          .fn()
          .mockResolvedValueOnce(base)
          .mockResolvedValue({ ...base, selectionNotice: "stale" }),
        cloudRecoveryPoints: vi.fn().mockResolvedValue({ ...base, points: [newest, older] }),
        selectCloudRecoveryPoint,
      }),
    );
    goto(el, "cloud-restore");
    await flush(el);
    cloudRecoveryAction(el, "status");
    await flush(el);
    const root = (await screenHost(el, "cloud-restore")).shadowRoot!;
    const [first, second] = root.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    expect(selectCloudRecoveryPoint).toHaveBeenCalledExactlyOnceWith(newest.id, newest.venueId);
    expect(first?.checked).toBe(true);
    const cloud = (await screenHost(el, "cloud-restore")) as SetupCloudRestoreScreen;
    await typeMasterKey(cloud, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    second!.click();
    await flush(el);
    const copy = root.querySelector("setup-recovery-copy")!;
    expect(root.querySelector("[data-test=review]")!.hasAttribute("disabled")).toBe(true);
    finishSelection({ ...base, selectionNotice: "approve_again" });
    await flush(el);
    expect(first?.checked).toBe(true);
    expect(await bottomOf(await screenHost(el, "cloud-restore"))).toBe(
      "The Waitron Cloud sign-in that approved this request is no longer valid, so this backup can't be chosen. Press Open Waitron Cloud and approve this request again, then press Check approval.",
    );
    expect(root.querySelector("setup-recovery-copy")).toBe(copy);
    expect(cloud.readConfirmation().masterKey).toBe(REVIEWED_CREDENTIALS.nodeRecoverySecret);
    second!.click();
    await flush(el);
    expect(root.querySelector("setup-recovery-copy")).toBeNull();
    expect(await bottomOf(await screenHost(el, "cloud-restore"))).toBe(
      "The list of backups changed after this page loaded it. Choose a backup again.",
    );
    const [refreshed] = root.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    expect(refreshed?.checked).toBe(false);
    expect(refreshed?.value).toBe(older.id);
    refreshed!.click();
    await flush(el);
    expect(selectCloudRecoveryPoint).toHaveBeenLastCalledWith(older.id, older.venueId);
    expect(refreshed?.checked).toBe(true);
    expect(cloud.readConfirmation().masterKey).toBe("");
    cloudRecoveryAction(el, "status");
    await flush(el);
    expect(selectCloudRecoveryPoint).toHaveBeenCalledTimes(4);
    expect(root.querySelector('input[type="radio"]:checked')).toBeNull();
    const [pickNewer, pickEarlier] = root.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    pickEarlier!.click();
    await flush(el);
    pickNewer!.focus();
    pickNewer!.click();
    await flush(el);
    expect(root.activeElement).toBe(root.querySelector("[data-test=open-cloud]"));
    expect(root.querySelector("fieldset")?.disabled).toBe(true);
    expect(pickEarlier?.checked).toBe(true);
    expect(await bottomOf(await screenHost(el, "cloud-restore"))).toBe(
      "This recovery request can only restore the backup that was chosen first.",
    );
  });

  it("submits one Cloud restore when the rendered button is clicked twice before the shell redraws", async () => {
    const pointId = "3a1d5560-c5bd-407a-b596-e63fbe2600d5";
    const approved = {
      requestId: "b6cbaee9-ee8b-4da5-b023-900547debb94",
      code: "12345678",
      openCloudUrl:
        "https://cloud.example.test/recover#request=b6cbaee9-ee8b-4da5-b023-900547debb94",
      expiresAt: "2026-09-24T12:00:00.000Z",
      state: "approved",
      point: {
        id: pointId,
        venueId: "a7f570e8-e510-49eb-b1a7-096ff72171f5",
        capturedAt: "2026-09-24T10:00:00.000Z",
        modules: { core: 1 },
      },
    };
    let finishRestore!: (value: { restoreStaged: true; restarting: true }) => void;
    const restorePending = new Promise<{ restoreStaged: true; restarting: true }>((resolve) => {
      finishRestore = resolve;
    });
    const restoreFromCloud = vi.fn().mockReturnValue(restorePending);
    const el = await mountSetupApp(
      stubApi({
        ...cloudBox(),
        cloudRecoveryStatus: vi.fn().mockResolvedValue(approved),
        restoreFromCloud,
      }),
    );
    goto(el, "cloud-restore");
    await flush(el);
    cloudRecoveryAction(el, "status");
    await flush(el);
    const screen = (await screenHost(el, "cloud-restore")) as SetupCloudRestoreScreen;
    await typeMasterKey(screen, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await screen.updateComplete;
    await confirmCheckPage(screen);
    cloudCheckOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
    await vi.waitFor(() => expect(restoreFromCloud).toHaveBeenCalled());
    await flush(el);
    expect(restoreFromCloud.mock.calls).toEqual([
      [
        pointId,
        REVIEWED_CREDENTIALS.nodeRecoverySecret,
        false,
        {
          recoveryOperation: {
            binding: {
              module: "fiscal-verifactu",
              action: "restore",
              eventId: expect.any(String),
              sourceId: RESTORABLE_PREVIEW.sourceId,
              targetNodeId: RESTORABLE_PREVIEW.nodeId,
            },
            input: expect.anything(),
          },
          nodeRecoverySecret: REVIEWED_CREDENTIALS.nodeRecoverySecret,
          recoveryContext: {
            selectedSourceId: RESTORABLE_PREVIEW.sourceId,
            oldBoxGone: true,
            soleRecovery: true,
          },
        },
      ],
    ]);
    finishRestore({ restoreStaged: true, restarting: true });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
  });

  it("names the unreachable box when Cloud recovery cannot start", async () => {
    const el = await mountSetupApp(
      stubApi({ startCloudRecovery: vi.fn().mockRejectedValue(new TypeError()) }),
    );
    goto(el, "cloud-restore");
    await flush(el);
    cloudRecoveryAction(el, "start");
    await flush(el);
    expect(await bottomOf(await screenHost(el, "cloud-restore"))).toBe("Can't reach the box.");
  });

  it("keeps the Cloud recovery screen available after a lost start reply", async () => {
    const startCloudRecovery = vi
      .fn()
      .mockRejectedValueOnce(new Error("lost reply"))
      .mockResolvedValue({
        requestId: "b6cbaee9-ee8b-4da5-b023-900547debb94",
        code: "12345678",
        openCloudUrl:
          "https://cloud.example.test/recover#request=b6cbaee9-ee8b-4da5-b023-900547debb94",
        expiresAt: "2026-09-24T12:00:00.000Z",
        state: "awaiting_owner",
      });
    const el = await mountSetupApp(stubApi({ startCloudRecovery }));
    goto(el, "cloud-restore");
    await flush(el);
    cloudRecoveryAction(el, "start");
    await flush(el);
    expect(await bottomOf(await screenHost(el, "cloud-restore"))).toContain(
      "couldn't complete this request to Waitron Cloud",
    );
    cloudRecoveryAction(el, "start");
    await flush(el);
    expect(startCloudRecovery).toHaveBeenCalledTimes(2);
    expect((await screenHost(el, "cloud-restore")).shadowRoot!.textContent).toContain("12345678");
  });

  it("routes a demo draft to review on setup-advance from venue", async () => {
    const el = await mountSetupApp();
    goto(el, "venue");
    patch(el, { mode: "demo" });
    advance(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=screen-cert]")).toBeNull();
  });

  it("routes a live ES-common draft to cert on setup-advance from venue", async () => {
    const el = await mountSetupApp();
    goto(el, "venue");
    patch(el, { mode: "live" });
    advance(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-cert]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).toBeNull();
  });

  it("skips certificate and fiscal services in the development onboarding target", async () => {
    const el = await mountSetupApp(
      stubApi({
        getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: false }),
        getStatus: vi.fn().mockResolvedValue({
          provisioned: false,
          environment: "preproduction",
          developmentMode: true,
          needs: ["venue"],
        }),
      }),
    );
    await flush(el);
    goto(el, "venue");
    patch(el, { mode: "live" });
    advance(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
  });

  it("routes a live non-ES-common draft to Email on setup-advance (both operands matter)", async () => {
    const el = await mountSetupApp();
    goto(el, "venue");
    patch(el, {
      mode: "live",
      venue: { fiscalTerritory: "ES-other" },
    } as unknown as DeepPartial<ProvisionBody>);
    advance(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-email]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=screen-cert]")).toBeNull();
  });

  it("ignores setup-advance when the current screen is not venue", async () => {
    const el = await mountSetupApp();
    goto(el, "review");
    await el.updateComplete;
    patch(el, { mode: "live" });
    advance(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=screen-cert]")).toBeNull();
  });

  it("clears a routed venue error when advancing forward off the venue screen", async () => {
    const provision = vi
      .fn()
      .mockRejectedValue({ code: "provisioning.territory_country_mismatch", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(await bottomOf(await screenHost(el, "venue"))).toContain("country must match");
    // The operator corrects and advances (demo → review): the stale message does not follow.
    patch(el, { mode: "demo" });
    advance(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
    goto(el, "venue");
    await el.updateComplete;
    expect(await bottomOf(await screenHost(el, "venue"))).toBe("");
  });

  it("#onPatch deep-merges a screen's slice into the draft, preserving seeded siblings", async () => {
    const el = await mountSetupApp();
    expect(readDraft(el).venue?.country).toBe("ES");
    expect(readDraft(el).venue?.timeZone).toBe("Europe/Madrid");

    patch(el, { mode: "live", venue: { taxId: "B12345678", city: "Madrid" } });

    const draft = readDraft(el);
    expect(draft.mode).toBe("live");
    expect(draft.venue?.taxId).toBe("B12345678");
    expect(draft.venue?.city).toBe("Madrid");
    expect(draft.venue?.timeZone).toBe("Europe/Madrid");
    expect(draft.venue?.fiscalTerritory).toBe("ES-common");
    expect(draft.venue?.country).toBe("ES");
  });

  it("#onPatch skips an explicit undefined so a partial re-emit never deletes a sibling", async () => {
    const el = await mountSetupApp();
    patch(el, { venue: { taxId: "B12345678" } });
    patch(el, { mode: "demo", venue: { taxId: undefined, legalName: "Deli SL" } });
    const draft = readDraft(el);
    expect(draft.venue?.taxId).toBe("B12345678");
    expect(draft.venue?.legalName).toBe("Deli SL");
    expect(draft.mode).toBe("demo");
  });

  it("#onPatch replaces an array wholesale rather than element-merging it", async () => {
    const el = await mountSetupApp();
    patch(el, { venue: { invoiceLocales: ["es-ES", "en-GB"] } });
    expect(readDraft(el).venue?.invoiceLocales).toEqual(["es-ES", "en-GB"]);
  });

  it("hands this box's own address from provisioning to the done screen's label", async () => {
    const el = await mountSetupApp(
      stubApi({
        provision: vi.fn().mockResolvedValue({
          provisioned: true,
          restarting: true,
          contactUrl: "https://box-7c21.waitron.local",
        }),
      }),
    );
    provisionRequest(el);
    await flush(el);
    const done = (await screenHost(el, "done")) as SetupDoneScreen;
    expect(done.contactUrl).toBe("https://box-7c21.waitron.local");
    await done.updateComplete;
    expect(done.shadowRoot!.querySelector("[data-test=main-label]")).not.toBeNull();
  });

  it("leaves opening hours off the completion page", async () => {
    const el = await mountSetupApp(
      stubApi({
        provision: vi.fn().mockResolvedValue({
          provisioned: true,
          restarting: true,
          openingHours: { departmentId: "first-department" },
        }),
      }),
    );
    provisionRequest(el);
    await flush(el);
    const done = await screenHost(el, "done");
    await (done as SetupDoneScreen).updateComplete;
    expect(done.shadowRoot!.querySelector("[data-test=opening-hours]")).toBeNull();
  });

  it("sends a Preparation setup's mode and ends on its Recovery pack step, with no box key", async () => {
    const provision = vi.fn().mockResolvedValue({
      provisioned: true,
      restarting: true,
      masterKey: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
      masterKeyName: "2026-11-23 · QZJV",
      recoveryPackPdf: btoa("%PDF-setup"),
    });
    const el = await mountSetupApp(stubApi({ provision }));
    patch(el, { mode: "prepare" });
    provisionRequest(el);
    await flush(el);
    expect(provision).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "prepare" }),
      "en-GB",
      "en-GB",
    );
    expect(await screenText(el, "done", "h1")).toBe("Recovery pack");
    const done = await screenHost(el, "done");
    expect(done.shadowRoot!.querySelector('[data-test^="break-glass"]')).toBeNull();
    expect(done.shadowRoot!.textContent).not.toMatch(/box key/i);
  });

  it("reaches the finished page when a retried Preparation setup succeeds", async () => {
    const provision = vi
      .fn()
      .mockRejectedValueOnce({ code: "setup.provision_failed", params: {} })
      .mockResolvedValue({
        provisioned: true,
        restarting: true,
      });
    const el = await mountSetupApp(stubApi({ provision }));
    patch(el, { mode: "prepare" });
    provisionRequest(el);
    await flush(el);
    const pending = await screenHost(el, "provisioning");
    pending.shadowRoot!.querySelector<HTMLElement>("[data-test=retry]")!.click();
    await flush(el);
    const done = await screenHost(el, "done");
    expect(done.shadowRoot!.querySelector("[data-test=links]")).not.toBeNull();
    expect(done.shadowRoot!.querySelector('[data-test^="break-glass"]')).toBeNull();
    expect(done.shadowRoot!.querySelector("[data-test=recovery-pack-replacement]")).toBeNull();
  });

  it("returns to secure connection setup when the server refuses to send the Preparation key", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "setup.connection_insecure", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    patch(el, { mode: "prepare" });
    provisionRequest(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-provisioning]")).toBeNull();
    const connection = await screenHost(el, "connection");
    expect(actionRefusal(connection)?.textContent).toBe(
      "This page isn't using a secure connection, so the box can't show your master key here. Set up the secure connection, then try again.",
    );
    expect(connection.shadowRoot!.querySelector("[data-test=trust-help]")).not.toBeNull();
  });

  it("provisions on provision-requested and, on the 200, advances to done", async () => {
    const provision = vi.fn().mockResolvedValue({
      provisioned: true,
      restarting: true,
    });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(provision).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
  });

  it.each(["prepare", "demo", "live"] as const)(
    "a %s setup ends with the Recovery pack step, showing the master key provisioning returned",
    async (mode) => {
      const provision = vi.fn().mockResolvedValue({
        provisioned: true,
        restarting: true,
        masterKey: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
        masterKeyName: "2026-11-23 · QZJV",
        recoveryPackPdf: btoa("%PDF-setup"),
      });
      const el = await mountSetupApp(stubApi({ provision }));
      patch(el, { mode });
      provisionRequest(el);
      await flush(el);
      expect(await screenText(el, "done", "h1")).toBe("Recovery pack");
      const box = (await screenHost(el, "done")).shadowRoot!.querySelector("wt-master-key-box")!;
      await box.updateComplete;
      const inBox = (sel: string) => box.shadowRoot!.querySelector(sel)?.textContent?.trim();
      expect(inBox("[data-test=master-key-name]")).toBe("Master key · generated on 23 Nov 2026");
      expect(inBox("[data-test=master-key]")).toBe("88DP 74BA YPVB RRM5 XFV2 WPQY B5M5");
      expect(inBox("[data-test=download]")).toBe("Download");
    },
  );

  it("threads demo intent through to the done screen", async () => {
    const el = await mountSetupApp(
      stubApi({
        provision: vi.fn().mockResolvedValue({ provisioned: true, restarting: true }),
      }),
    );
    patch(el, { mode: "demo" });
    provisionRequest(el);
    await flush(el);
    const host = await screenHost(el, "done");
    expect((host as unknown as { onboardingIntent: string }).onboardingIntent).toBe("demo");
  });

  it("does not treat a live provision as demo mode on the done screen", async () => {
    const el = await mountSetupApp(
      stubApi({
        provision: vi.fn().mockResolvedValue({ provisioned: true, restarting: true }),
      }),
    );
    patch(el, { mode: "live" });
    provisionRequest(el);
    await flush(el);
    const host = await screenHost(el, "done");
    expect((host as unknown as { onboardingIntent: string }).onboardingIntent).toBe("live");
  });

  it("does not treat a prepared provision as demo mode on the done screen", async () => {
    const el = await mountSetupApp(
      stubApi({
        provision: vi.fn().mockResolvedValue({ provisioned: true, restarting: true }),
      }),
    );
    patch(el, { mode: "prepare" });
    provisionRequest(el);
    await flush(el);
    const host = await screenHost(el, "done");
    expect((host as unknown as { onboardingIntent: string }).onboardingIntent).toBe("prepare");
  });

  it("shows the in-flight spinner without a provision control while the POST is pending", async () => {
    let resolveProvision!: (value: unknown) => void;
    const provision = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveProvision = resolve;
        }),
    );
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await el.updateComplete;
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-test=status]")).not.toBeNull();
    expect(host.shadowRoot!.querySelector("wt-spinner")).not.toBeNull();
    expect(host.shadowRoot!.querySelector("[data-test=provision]")).toBeNull();
    resolveProvision({ provisioned: true, restarting: true });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
  });

  it.each(["country", "holidayArea.country", "holidayArea.provinceCode", "holidayArea.areaKey"])(
    "maps setup.request_invalid %s back to review with a banner naming the field",
    async (field) => {
      const provision = vi
        .fn()
        .mockRejectedValue({ code: "setup.request_invalid", params: { field } });
      const el = await mountSetupApp(stubApi({ provision }));
      provisionRequest(el);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
      expect(actionRefusal(await screenHost(el, "review"))?.textContent).toContain(field);
    },
  );

  // Asserted on the form's own input, because a path the shell routes on but the form has no entry
  // for would land the operator on a form saying nothing at all.
  it.each([
    ["legalName", "legalName"],
    ["taxId", "taxId"],
  ])("sends a %s refusal back to the venue form with the field marked", async (field, key) => {
    const provision = vi
      .fn()
      .mockRejectedValue({ code: "setup.request_invalid", params: { field } });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).toBeNull();
    const venue = await screenHost(el, "venue");
    expect((venue as unknown as { invalidField?: string }).invalidField).toBe(field);
    const input = venue.shadowRoot!.querySelector(`[data-test=${key}]`)!;
    await (input as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(input.hasAttribute("invalid")).toBe(true);
    expect((input as unknown as { error: string }).error).not.toBe("");
    const next = venue.shadowRoot!.querySelector("[data-test=next]") as HTMLElement & {
      disabled: boolean;
    };
    expect(next.disabled).toBe(false);
  });

  it.each(["provisioning.duplicate_series_code", "setup.request_invalid"])(
    "keeps an internal series refusal (%s) on Review without exposing the code",
    async (code) => {
      const provision = vi.fn().mockRejectedValue({
        code,
        params: { field: "correctiveSeriesCode", code: "FS" },
        status: 400,
      });
      const el = await mountSetupApp(stubApi({ provision }));
      provisionRequest(el);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
      expect(actionRefusal(await screenHost(el, "review"))?.textContent).toBe(
        "This box didn't accept these details. Check them and try again.",
      );
    },
  );

  it("keeps a venue-data refusal naming a field the form does not show above Next", async () => {
    const provision = vi.fn().mockRejectedValue({
      code: "fiscal.operation_date_invalid",
      params: { field: "operationDate" },
      status: 400,
    });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    const venue = await screenHost(el, "venue");
    expect(venue.shadowRoot!.querySelector("[invalid]")).toBeNull();
    expect(await bottomOf(venue)).toContain("(fiscal.operation_date_invalid)");
  });

  it("sends a refused start-of-day time back to the venue form with the field explained", async () => {
    const provision = vi.fn().mockRejectedValue({
      code: "venue.detail_invalid",
      params: { field: "dayCutover", reason: "cutover" },
      status: 400,
    });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-provisioning]")).toBeNull();
    const venue = await screenHost(el, "venue");
    const input = venue.shadowRoot!.querySelector<
      HTMLElement & { error: string; updateComplete: Promise<unknown> }
    >("wt-input[name=dayCutover]")!;
    await input.updateComplete;
    expect(input.hasAttribute("invalid")).toBe(true);
    expect(input.error).toBe(
      "That is not a time of day. Enter one from 00:00 to 23:59, such as 04:00.",
    );
    const next = venue.shadowRoot!.querySelector("[data-test=next]") as HTMLElement & {
      disabled: boolean;
    };
    expect(next.disabled).toBe(false);
  });

  it("still routes a field the fiscal seat does not refuse to the review banner", async () => {
    const provision = vi
      .fn()
      .mockRejectedValue({ code: "setup.request_invalid", params: { field: "mode" } });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
    expect(actionRefusal(await screenHost(el, "review"))?.textContent).toBe(
      "This box didn't accept one of these details (mode). Correct it with Edit, then press Provision this box again.",
    );
  });

  it("drops the server's field mark when the operator navigates away and back", async () => {
    const provision = vi
      .fn()
      .mockRejectedValue({ code: "setup.request_invalid", params: { field: "legalName" } });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    const marked = await screenHost(el, "venue");
    expect((marked as unknown as { invalidField?: string }).invalidField).toBe("legalName");
    goto(el, "admin");
    await el.updateComplete;
    goto(el, "venue");
    await el.updateComplete;
    const venue = await screenHost(el, "venue");
    expect((venue as unknown as { invalidField?: string }).invalidField).toBeUndefined();
  });

  it("maps a fieldless setup.request_invalid to a generic review banner", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "setup.request_invalid", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
    expect(actionRefusal(await screenHost(el, "review"))?.textContent).toBe(
      "This box didn't accept these details. Check them and try again.",
    );
  });

  it("routes a server-rejected admin email back to review with the cause", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "person.email_invalid", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    patch(el, { mode: "prepare" });
    provisionRequest(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
    expect(actionRefusal(await screenHost(el, "review"))?.textContent).toBe(
      "This box didn't accept the operator's email address. Correct it with Edit, then press Provision this box again.",
    );
    const reason = actionRefusal(await screenHost(el, "review"))!;
    expect(reason.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
  });

  it("routes setup.provisioning_secret_required back to the cert screen", async () => {
    const provision = vi.fn().mockRejectedValue({
      code: "setup.provisioning_secret_required",
      params: { module: "verifactu" },
    });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-cert]")).not.toBeNull();
  });

  it("maps setup.already_provisioning to an in-progress message with a reload (no retry)", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "setup.already_provisioning", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).toContain(
      "busy with another setup step",
    );
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
    expect(host.shadowRoot!.querySelector("[data-test=reload]")?.textContent).toContain("Reload");
  });

  it("points at the certificate guide without promising a re-imaging section", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "server.internal", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    const host = await screenHost(el, "provisioning");
    const help = host.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=trust-help]")!;
    expect(help.getAttribute("href")).toBe("/setup/trust");
    expect(host.shadowRoot!.textContent).not.toContain("re-imaged");
  });

  it("maps a conflicting saved operation to a terminal recovery message", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "setup.operation_conflict", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).toContain("setup it has saved");
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
    expect(host.shadowRoot!.querySelector("[data-test=reload]")).not.toBeNull();
  });

  it("maps the fiscal 409 setup.already_provisioned to 'already set up' with a reload and NO retry", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "setup.already_provisioned", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).toContain("already set up");
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
    expect(host.shadowRoot!.querySelector("[data-test=reload]")?.textContent).toContain(
      "open Point of Sale",
    );
  });

  it.each(
    (
      [
        [
          "en-GB",
          "This box is set up for real sales, so Demo and Prepare your venue aren't available. Reload this page, then choose another option.",
          "Reload",
        ],
        ["es-ES", setupEs["shell.provision.throwaway_refused"], "Recargar"],
      ] as const
    ).flatMap(([locale, sentence, reload]) =>
      ["sif.throwaway_allocation_refused", "setup.mode_not_allowed"].map((code) => ({
        locale,
        sentence,
        reload,
        code,
      })),
    ),
  )(
    "Demo refusal $code offers Reload instead of Retry ($locale)",
    async ({ locale, sentence, reload, code }) => {
      try {
        const provision = vi.fn().mockRejectedValue({
          code,
          params: { environment: "production" },
          status: 400,
        });
        const el = await mountSetupApp(stubApi({ provision }));
        setLocale(locale);
        provisionRequest(el);
        await flush(el);
        expect(await screenText(el, "provisioning", "[data-error]")).toBe(sentence);
        const host = await screenHost(el, "provisioning");
        expect(host.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
        expect(host.shadowRoot!.querySelector("[data-test=reload]")?.textContent?.trim()).toBe(
          reload,
        );
      } finally {
        setLocale("en-GB");
      }
    },
  );

  it.each([
    [
      "en-GB",
      "Demo isn't available on a box installed from the Waitron USB drive. Reload this page, then choose another option.",
      "Reload",
    ],
    ["es-ES", setupEs["shell.provision.usb_demo_refused"], "Recargar"],
  ] as const)(
    "USB Demo refusal says Demo is unavailable and offers Reload (%s)",
    async (locale, sentence, reload) => {
      try {
        const provision = vi.fn().mockRejectedValue({
          code: "setup.mode_not_allowed",
          params: { installationOrigin: "usb" },
          status: 400,
        });
        const el = await mountSetupApp(stubApi({ provision }));
        setLocale(locale);
        provisionRequest(el);
        await flush(el);
        expect(await screenText(el, "provisioning", "[data-error]")).toBe(sentence);
        const host = await screenHost(el, "provisioning");
        expect(host.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
        expect(host.shadowRoot!.querySelector("[data-test=reload]")?.textContent?.trim()).toBe(
          reload,
        );
      } finally {
        setLocale("en-GB");
      }
    },
  );

  it("maps setup.not_ready to a not-ready message that CAN be retried", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "setup.not_ready", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).toContain("isn't ready");
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-test=retry]")).not.toBeNull();
  });

  it("maps server.internal (the real generic-crash code) to an in-place failure whose retry sends the same details", async () => {
    const provision = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal", params: {} })
      .mockReturnValueOnce(new Promise(() => {}));
    const el = await mountSetupApp(stubApi({ provision }));
    patch(el, { venue: { legalName: "The Table" } });
    provisionRequest(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).toBe(
      "Request unsuccessful, please try again.",
    );
    const host = await screenHost(el, "provisioning");
    host.shadowRoot!.querySelector<HTMLElement>("[data-test=retry]")!.click();
    await flush(el);
    expect(provision).toHaveBeenCalledTimes(2);
    expect(provision.mock.calls[1]![0]).toEqual(provision.mock.calls[0]![0]);
  });

  it("maps any unrecognised non-venue code through the default branch to a retryable failure", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "some.unexpected_code", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).toBe(
      "Request unsuccessful, please try again.",
    );
  });

  it.each([
    [
      "a dropped connection",
      async () => {
        throw new TypeError("network");
      },
      "The box didn't reply, so this page can't tell whether this step finished. Check that the box is switched on and connected to the network, then try again.",
    ],
    [
      "an unreadable reply",
      async () => new Response("<html>", { status: 200 }),
      "Request unsuccessful, please try again.",
    ],
  ])("shows a retryable refusal after %s", async (_label, reply, message) => {
    const rejections: PromiseRejectionEvent[] = [];
    const onReject = (e: PromiseRejectionEvent) => rejections.push(e);
    window.addEventListener("unhandledrejection", onReject);
    try {
      const fetchReply = vi.fn(reply);
      const api = new SetupApi("", fetchReply);
      const el = await mountSetupApp(stubApi({ provision: api.provision.bind(api) }));
      provisionRequest(el);
      await expect.poll(() => screenText(el, "provisioning", "[data-error]")).toBe(message);
      const host = await screenHost(el, "provisioning");
      expect(host.shadowRoot!.querySelector("[data-test=retry]")).not.toBeNull();
      expect(fetchReply).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("unhandledrejection", onReject);
    }
    expect(rejections).toEqual([]);
  });

  it("clears a routed venue error on a manual re-navigation so it doesn't reappear stale", async () => {
    const provision = vi
      .fn()
      .mockRejectedValue({ code: "provisioning.territory_country_mismatch", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-venue]")).not.toBeNull();
    expect(await bottomOf(await screenHost(el, "venue"))).toContain("country must match");
    goto(el, "admin");
    await el.updateComplete;
    goto(el, "venue");
    await el.updateComplete;
    expect(await bottomOf(await screenHost(el, "venue"))).toBe("");
  });

  it.each([
    ["provisioning.territory_country_mismatch", "country must match the fiscal territory"],
    ["provisioning.invalid_locales", "Choose the default receipt language."],
    ["fiscal.regime_not_implemented", "isn't supported yet"],
  ])(
    "routes venue-data code %s BACK to the venue form with its message",
    async (code, fragment) => {
      const provision = vi.fn().mockRejectedValue({ code, params: {} });
      const el = await mountSetupApp(stubApi({ provision }));
      provisionRequest(el);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=screen-venue]")).not.toBeNull();
      expect(await bottomOf(await screenHost(el, "venue"))).toContain(fragment);
    },
  );

  it("routes an unlisted provisioning.* code back to venue with a generic message naming the code", async () => {
    const provision = vi
      .fn()
      .mockRejectedValue({ code: "provisioning.invalid_country", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-venue]")).not.toBeNull();
    expect(await bottomOf(await screenHost(el, "venue"))).toContain("provisioning.invalid_country");
  });

  it("retries the POST when the provisioning screen's retry re-emits provision-requested", async () => {
    const provision = vi
      .fn()
      .mockRejectedValueOnce({ code: "setup.provision_failed", params: {} })
      .mockResolvedValue({ provisioned: true, restarting: true });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    const host = await screenHost(el, "provisioning");
    host.shadowRoot!.querySelector<HTMLElement>("[data-test=retry]")!.click();
    await flush(el);
    expect(provision).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
  });

  it("never posts a stale AEAT cert on a demo provision reached by reverting from live", async () => {
    const provision = vi.fn().mockResolvedValue({
      provisioned: true,
      restarting: true,
    });
    const el = await mountSetupApp(stubApi({ provision }));
    // live → cert (PFX filled) → … → back to mode → switch to Demo: the draft still holds the cert.
    patch(el, {
      mode: "live",
      aeatCert: { pfxBase64: "AAAA", passphrase: "x" },
    });
    patch(el, { mode: "demo" });
    expect(readDraft(el).aeatCert?.pfxBase64).toBe("AAAA");
    provisionRequest(el);
    await flush(el);
    expect(provision).toHaveBeenCalledOnce();
    const body = provision.mock.calls[0]![0] as Record<string, unknown>;
    expect(body.mode).toBe("demo");
    expect("aeatCert" in body).toBe(false);
  });

  it("mounts the real connect screen on the mirror path", async () => {
    const el = await mountSetupApp();
    goto(el, "connect");
    await el.updateComplete;
    const connect = await joinScreen(el);
    expect(connect.shadowRoot!.querySelector("h1")?.textContent).toContain("Join the main box");
  });

  it("keeps Join's handle and main box in this tab's session storage, and forgets both on No", async () => {
    const api = stubApi();
    const el = await mountSetupApp(api);
    goto(el, "connect");
    await el.updateComplete;
    const connect = await joinScreen(el);
    connect
      .shadowRoot!.querySelector("[data-test=primaryUrl]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: MAIN }, bubbles: true, composed: true }),
      );
    await (connect as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    connect.shadowRoot!.querySelector<HTMLElement>("[data-test=join]")!.click();
    await vi.waitFor(() => expect(sessionStorage.getItem(JOIN_HANDLE_KEY)).toBe(JOIN_HANDLE));
    expect(api.startJoin).toHaveBeenCalledExactlyOnceWith(MAIN, undefined);
    expect(sessionStorage.getItem(JOIN_PRIMARY_KEY)).toBe(MAIN);
    vi.mocked(api.startJoin).mockReturnValue(new Promise(() => {}));
    connect.shadowRoot!.querySelector<HTMLElement>("[data-test=no]")!.click();
    await vi.waitFor(() => expect(sessionStorage.getItem(JOIN_HANDLE_KEY)).toBeNull());
    expect(api.cancelJoin).toHaveBeenCalledExactlyOnceWith(JOIN_HANDLE);
    expect(sessionStorage.getItem(JOIN_PRIMARY_KEY)).toBeNull();
  });

  it("sends Join on the code to the server with the stored handle", async () => {
    const api = stubApi();
    vi.mocked(api.joinState).mockResolvedValue(WAITING);
    sessionStorage.setItem(JOIN_HANDLE_KEY, JOIN_HANDLE);
    const el = await mountSetupApp(api);
    goto(el, "connect");
    await el.updateComplete;
    const connect = await joinScreen(el);
    await vi.waitFor(() =>
      expect(connect.shadowRoot!.querySelector("[data-test=yes]")).not.toBeNull(),
    );
    connect.shadowRoot!.querySelector<HTMLElement>("[data-test=yes]")!.click();
    await expect.poll(() => vi.mocked(api.confirmJoin).mock.calls.length).toBe(1);
    expect(api.confirmJoin).toHaveBeenCalledExactlyOnceWith(JOIN_HANDLE);
  });

  it("sends the stored handle on the join's reads and on Finish joining, and keeps the main box a read names", async () => {
    const api = stubApi();
    vi.mocked(api.joinState)
      .mockResolvedValueOnce({ ...WAITING, primaryUrl: "https://main.example:8443" })
      .mockResolvedValue(APPROVED);
    sessionStorage.setItem(JOIN_HANDLE_KEY, JOIN_HANDLE);
    const el = await mountSetupApp(api);
    const requested = finishRequested(el);
    goto(el, "connect");
    await el.updateComplete;
    await requested;
    await flush(el);
    expect(api.joinState).toHaveBeenCalledWith(JOIN_HANDLE);
    expect(vi.mocked(api.joinState).mock.calls.every(([handle]) => handle === JOIN_HANDLE)).toBe(
      true,
    );
    expect(api.finishJoin).toHaveBeenCalledExactlyOnceWith(JOIN_HANDLE);
    const done = await screenHost(el, "done");
    await expect
      .poll(() => (done as SetupDoneScreen).serversUrl)
      .toBe("https://main.example:8443/servers");
  });

  it("forgets the tab's join once Finish joining succeeds, keeping the done screen's Servers link", async () => {
    const el = await mountSetupApp(stubApi());
    await finishJoining(el, "https://main.example:8443");
    await flush(el);
    const done = await screenHost(el, "done");
    expect(sessionStorage.getItem(JOIN_HANDLE_KEY)).toBeNull();
    expect(sessionStorage.getItem(JOIN_PRIMARY_KEY)).toBeNull();
    await expect
      .poll(() => (done as SetupDoneScreen).serversUrl)
      .toBe("https://main.example:8443/servers");
  });

  it("keeps the tab's join when Finish joining is refused, so it can be tried again", async () => {
    const finishJoin = vi
      .fn()
      .mockRejectedValue({ code: "mirror.vault_not_empty", params: {}, status: 409 });
    const el = await mountSetupApp(stubApi({ finishJoin }));
    await finishJoining(el);
    await joinScreen(el);
    expect(sessionStorage.getItem(JOIN_HANDLE_KEY)).toBe(JOIN_HANDLE);
    expect(sessionStorage.getItem(JOIN_PRIMARY_KEY)).toBe(MAIN);
  });

  it("posts Finish joining once by itself when the main box has added this box", async () => {
    const api = stubApi();
    sessionStorage.setItem(JOIN_HANDLE_KEY, JOIN_HANDLE);
    const el = await mountSetupApp(api);
    goto(el, "connect");
    await el.updateComplete;
    await expect.poll(() => vi.mocked(api.finishJoin).mock.calls.length).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.finishJoin).toHaveBeenCalledExactlyOnceWith(JOIN_HANDLE);
    await expect.poll(() => el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
  });

  it.each([
    ["https://waitron.local", "https://waitron.local/servers"],
    ["https://waitron.local:8443/setup", "https://waitron.local:8443/servers"],
  ])(
    "hands the done screen the Servers page of the typed address %s",
    async (primaryUrl, servers) => {
      const el = await mountSetupApp(stubApi());
      await finishJoining(el, primaryUrl);
      await flush(el);
      const done = (await screenHost(el, "done")) as SetupDoneScreen;
      await done.updateComplete;
      expect(done.serversUrl).toBe(servers);
    },
  );

  it("hands this box's own address from Finish joining to the done screen's label", async () => {
    const el = await mountSetupApp(
      stubApi({
        finishJoin: vi.fn().mockResolvedValue({
          adopted: true,
          restarting: true,
          contactUrl: "https://box-41aa.waitron.local",
        }),
      }),
    );
    await finishJoining(el);
    await flush(el);
    const done = (await screenHost(el, "done")) as SetupDoneScreen;
    expect(done.contactUrl).toBe("https://box-41aa.waitron.local");
    expect(done.mirrorJoin).toBe(true);
  });

  it("shows the in-flight provisioning state while the adopt POST is pending", async () => {
    let resolveAdopt!: (value: unknown) => void;
    const adopt = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAdopt = resolve;
        }),
    );
    const el = await mountSetupApp(stubApi({ finishJoin: adopt }));
    await finishJoining(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=screen-provisioning]")).not.toBeNull();
    resolveAdopt({ adopted: true, restarting: true });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
  });

  it.each([
    [
      "mirror.bundle_fetch_failed",
      502,
      "copy of the venue's data from the main box that passed its checks",
    ],
    ["setup.not_ready", 503, "isn't ready"],
    ["server.internal", 500, "Request unsuccessful, please try again."],
    ["some.unexpected_code", 400, "Request unsuccessful, please try again."],
  ])(
    "routes the Finish joining failure %s (HTTP %i) back to the join screen with its message",
    async (code, status, fragment) => {
      const adopt = vi.fn().mockRejectedValue({ code, params: {}, status });
      const el = await mountSetupApp(stubApi({ finishJoin: adopt }));
      await finishJoining(el);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=screen-connect]")).not.toBeNull();
      expect(await bottomOf(await joinScreen(el))).toContain(fragment);
    },
  );

  it.each([
    [
      "en-GB",
      "This box hasn't joined, because it holds saved keys for other services that could never be read again after joining. Nothing was changed.",
    ],
    ["es-ES", setupEs["shell.adopt.vault_not_empty"]],
  ] as const)(
    "explains why this box cannot join while it holds keys for other services (%s)",
    async (locale, sentence) => {
      try {
        const adopt = vi
          .fn()
          .mockRejectedValue({ code: "mirror.vault_not_empty", params: {}, status: 409 });
        const el = await mountSetupApp(stubApi({ finishJoin: adopt }));
        setLocale(locale);
        await finishJoining(el);
        await flush(el);
        expect(await bottomOf(await joinScreen(el))).toBe(sentence);
      } finally {
        setLocale("en-GB");
      }
    },
  );

  it.each([
    [
      "en-GB",
      "This box hasn't joined, because its WAITRON_CREDENTIALS_KEY setting is different from the main box's. Give it the main box's value, restart this box, then join again.",
    ],
    ["es-ES", setupEs["shell.adopt.vault_key_differs"]],
  ] as const)(
    "explains why this box cannot join with a different key setting (%s)",
    async (locale, sentence) => {
      try {
        const adopt = vi
          .fn()
          .mockRejectedValue({ code: "mirror.vault_key_differs", params: {}, status: 409 });
        const el = await mountSetupApp(stubApi({ finishJoin: adopt }));
        setLocale(locale);
        await finishJoining(el);
        await flush(el);
        expect(await bottomOf(await joinScreen(el))).toBe(sentence);
      } finally {
        setLocale("en-GB");
      }
    },
  );

  it.each([
    [
      "server.config_missing",
      { variable: "WAITRON_MANAGEMENT_RP_ID" },
      "en-GB",
      "This box hasn't joined, because its settings don't include WAITRON_MANAGEMENT_RP_ID, which it needs as a spare of this main box. Add that setting, restart this box, then join again.",
    ],
    [
      "server.config_missing",
      { variable: "WAITRON_MANAGEMENT_RP_ID" },
      "es-ES",
      "Este servidor no se ha unido, porque sus ajustes no incluyen WAITRON_MANAGEMENT_RP_ID, que necesita como reserva de este servidor principal. Añade ese ajuste, reinicia este servidor y vuelve a unirlo.",
    ],
    [
      "server.config_invalid",
      { variable: "WAITRON_MANAGEMENT_ORIGIN", reason: "not_an_origin" },
      "en-GB",
      "This box hasn't joined, because it wouldn't be able to restart with the current value of its WAITRON_MANAGEMENT_ORIGIN setting. Correct that setting, restart this box, then join again.",
    ],
    [
      "server.config_invalid",
      { variable: "WAITRON_MANAGEMENT_ORIGIN", reason: "not_an_origin" },
      "es-ES",
      "Este servidor no se ha unido, porque no podría volver a arrancar con el valor actual de su ajuste WAITRON_MANAGEMENT_ORIGIN. Corrige ese ajuste, reinicia este servidor y vuelve a unirlo.",
    ],
    [
      "server.unreleased_build",
      {},
      "en-GB",
      "This box hasn't joined, because it runs an unreleased version of Waitron and the main box takes real sales. Install a released version of Waitron on this box, then join again.",
    ],
    ["server.unreleased_build", {}, "es-ES", setupEs["shell.adopt.unreleased_build"]],
    [
      "mirror.environment_mismatch",
      { expected: "preproduction", actual: "production" },
      "en-GB",
      "This box hasn't joined, because one of the two boxes is set up for real sales and the other for testing. Change this box's WAITRON_ENV setting to match the main box, restart this box, then join again.",
    ],
    [
      "mirror.environment_mismatch",
      { expected: "preproduction", actual: "production" },
      "es-ES",
      setupEs["shell.adopt.environment_mismatch"],
    ],
  ] as const)(
    "says a server whose own settings it could not start with after joining cannot join (%s, %j, %s)",
    async (code, params, locale, sentence) => {
      try {
        const adopt = vi.fn().mockRejectedValue({ code, params, status: 409 });
        const el = await mountSetupApp(stubApi({ finishJoin: adopt }));
        setLocale(locale);
        await finishJoining(el);
        await flush(el);
        expect(await bottomOf(await joinScreen(el))).toBe(sentence);
      } finally {
        setLocale("en-GB");
      }
    },
  );

  describe("a refusal of Finish joining", () => {
    const refusedJoin = async (
      code: string,
      locale: string,
      params: Record<string, unknown> = {},
    ) => {
      const finishJoin = vi.fn().mockRejectedValue({ code, params, status: 409 });
      const el = await mountSetupApp(stubApi({ finishJoin }));
      setLocale(locale);
      await finishJoining(el);
      const connect = await joinScreen(el);
      return { el, finishJoin, connect };
    };

    it("shows the generic join failure for a refused module operation, whichever module it names", async () => {
      const { connect } = await refusedJoin("module.operation_invalid", "en-GB", {
        module: "fiscal-verifactu",
      });
      expect(await bottomOf(connect)).toBe("Request unsuccessful, please try again.");
    });

    it("rewords the refusal when the language changes after it", async () => {
      try {
        const { el, connect } = await refusedJoin("mirror.vault_not_empty", "en-GB");
        setLocale("es-ES");
        await flush(el);
        await (connect as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
        expect(await bottomOf(connect)).toBe(shellEs["shell.adopt.vault_not_empty"]);
      } finally {
        setLocale("en-GB");
      }
    });
  });
  it.each([
    [
      "a dropped connection",
      vi.fn().mockRejectedValue(new TypeError("network")),
      "The box didn't reply, so this page can't tell whether this step finished. Check that the box is switched on and connected to the network, then try again.",
    ],
    [
      "a reply whose body is not JSON",
      vi.fn().mockRejectedValue(new SyntaxError("Unexpected token < in JSON")),
      "Request unsuccessful, please try again.",
    ],
    [
      "an empty success reply",
      vi.fn().mockResolvedValue(undefined),
      "Request unsuccessful, please try again.",
    ],
  ])(
    "routes Finish joining back to the connect screen with its fallback message after %s",
    async (_label, adopt, message) => {
      const rejections: PromiseRejectionEvent[] = [];
      const onReject = (e: PromiseRejectionEvent) => rejections.push(e);
      window.addEventListener("unhandledrejection", onReject);
      try {
        const el = await mountSetupApp(stubApi({ finishJoin: adopt }));
        await finishJoining(el);
        await flush(el);
        expect(el.shadowRoot!.querySelector("[data-test=screen-connect]")).not.toBeNull();
        expect(await bottomOf(await joinScreen(el))).toBe(message);
      } finally {
        window.removeEventListener("unhandledrejection", onReject);
      }
      expect(rejections).toEqual([]);
    },
  );

  it("maps setup.already_provisioning on adopt to an in-progress message with a reload (no retry)", async () => {
    const adopt = vi.fn().mockRejectedValue({ code: "setup.already_provisioning", params: {} });
    const el = await mountSetupApp(stubApi({ finishJoin: adopt }));
    await finishJoining(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).toContain(
      "busy with another setup step",
    );
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
    expect(host.shadowRoot!.querySelector("[data-test=reload]")?.textContent).toContain("Reload");
  });

  it("maps the fiscal 409 setup.already_provisioned on adopt to 'already set up' with a bare reload and NO retry", async () => {
    const adopt = vi.fn().mockRejectedValue({ code: "setup.already_provisioned", params: {} });
    const el = await mountSetupApp(stubApi({ finishJoin: adopt }));
    await finishJoining(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).toContain("already set up");
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
    const reload = host.shadowRoot!.querySelector("[data-test=reload]");
    expect(reload?.textContent?.trim()).toBe("Reload");
    expect(reload?.textContent).not.toContain("dashboard");
  });

  it("maps setup.adopt_incomplete on adopt to a stopped-partway message that offers the reset, with NO retry", async () => {
    const adopt = vi.fn().mockRejectedValue({ code: "setup.adopt_incomplete", params: {} });
    const el = await mountSetupApp(stubApi({ finishJoin: adopt }));
    await finishJoining(el);
    await flush(el);
    await expectAdoptIncompleteWithReset(el);
  });

  it("maps setup.operation_conflict on adopt to the terminal saved-setup message with a reload (no retry)", async () => {
    const adopt = vi
      .fn()
      .mockRejectedValue({ code: "setup.operation_conflict", params: {}, status: 409 });
    const el = await mountSetupApp(stubApi({ finishJoin: adopt }));
    await finishJoining(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-connect]")).toBeNull();
    expect(await screenText(el, "provisioning", "[data-error]")).toContain("setup it has saved");
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
    expect(host.shadowRoot!.querySelector("[data-test=reset]")).toBeNull();
    expect(host.shadowRoot!.querySelector("[data-test=reload]")?.textContent?.trim()).toBe(
      "Reload",
    );
  });

  it("posts Finish joining again when it is chosen again after a routed-back failure", async () => {
    const adopt = vi
      .fn()
      .mockRejectedValueOnce({ code: "mirror.bundle_fetch_failed", params: {}, status: 502 })
      .mockResolvedValue({ adopted: true, restarting: true });
    const el = await mountSetupApp(stubApi({ finishJoin: adopt }));
    await finishJoining(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-connect]")).not.toBeNull();
    await chooseTryAgain(el);
    await flush(el);
    expect(adopt).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
  });

  describe("an adopt refusal read against the saved setup operation", () => {
    type SavedOperation = NonNullable<SetupStatus["operation"]>;
    const savedOperation = (kind: SavedOperation["kind"], phase: SavedOperation["phase"]) => ({
      id: "op-1",
      kind,
      phase,
      updatedAt: "2026-09-26T10:00:00.000Z",
    });
    const statusWith = (
      operation?: SavedOperation,
      interruptedAdopt?: SetupStatus["interruptedAdopt"],
    ) =>
      vi.fn().mockResolvedValue({
        provisioned: false,
        environment: "preproduction",
        needs: ["venue"],
        ...(operation === undefined ? {} : { operation }),
        ...(interruptedAdopt === undefined ? {} : { interruptedAdopt }),
      } satisfies SetupStatus);
    // ADOPT_STATUS in apps/server/src/setup-api-errors.ts sets the 409. The 500 comes from
    // packages/server-kit/src/error-boundary.ts.
    const answered = [
      ["setup.operation_conflict", 409],
      ["server.internal", 500],
    ] as const;

    async function expectAdoptIncomplete(el: SetupApp): Promise<void> {
      await expectAdoptIncompleteWithReset(el);
      expect(await screenText(el, "provisioning", "[data-error]")).not.toContain(
        "setup it has saved",
      );
    }

    async function expectConflictMessageOrConnectForm(el: SetupApp, code: string): Promise<void> {
      if (code === "setup.operation_conflict") {
        expect(await screenText(el, "provisioning", "[data-error]")).toContain(
          "setup it has saved",
        );
        const host = await screenHost(el, "provisioning");
        expect(host.shadowRoot!.querySelector("[data-test=reset]")).toBeNull();
      } else {
        expect(el.shadowRoot!.querySelector("[data-test=screen-connect]")).not.toBeNull();
        expect(await bottomOf(await joinScreen(el))).toBe(
          "Request unsuccessful, please try again.",
        );
      }
    }

    it.each([...answered, ["mirror.bundle_fetch_failed", 502] as const])(
      "shows the partly-set-up message for %s (HTTP %i) when the status reports an adopt stopped past its start",
      async (code, status) => {
        const adopt = vi.fn().mockRejectedValue({ code, params: {}, status });
        const operation = savedOperation("adopt", "venue_committed");
        const getStatus = statusWith(operation, {}).mockResolvedValueOnce({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          operation,
        } satisfies SetupStatus);
        const el = await mountSetupApp(stubApi({ finishJoin: adopt, getStatus }));
        await finishJoining(el);
        await flush(el);
        await expectAdoptIncomplete(el);
      },
    );

    it.each([
      ["no saved operation", undefined],
      ["an adopt still at its start", savedOperation("adopt", "started")],
      ["an adopt still writing", savedOperation("adopt", "venue_committed")],
      ["a completed adopt", savedOperation("adopt", "complete")],
      ["a provision past its start", savedOperation("provision", "venue_committed")],
      ["a restore past its start", savedOperation("restore", "venue_committed")],
    ])(
      "keeps the saved-setup message for a conflict and the connect form otherwise when the status reports %s",
      async (_label, operation) => {
        for (const [code, status] of answered) {
          const adopt = vi.fn().mockRejectedValue({ code, params: {}, status });
          const el = await mountSetupApp(
            stubApi({ finishJoin: adopt, getStatus: statusWith(operation) }),
          );
          await finishJoining(el);
          await flush(el);
          await expectConflictMessageOrConnectForm(el, code);
        }
      },
    );

    it.each(answered)(
      "keeps the saved-setup message for a conflict and the connect form otherwise for %s when the status read itself fails",
      async (code, status) => {
        const getStatus = statusWith();
        const adopt = vi.fn().mockRejectedValue({ code, params: {}, status });
        const el = await mountSetupApp(stubApi({ finishJoin: adopt, getStatus }));
        getStatus.mockRejectedValue(new TypeError("Failed to fetch"));
        await finishJoining(el);
        await flush(el);
        await expectConflictMessageOrConnectForm(el, code);
      },
    );

    // A dropped connection says nothing about the adopt, which may still be running on the server
    // at a phase past "started".
    it("sends a rejection with no HTTP status back to the connect form without reading the status", async () => {
      const getStatus = statusWith(savedOperation("adopt", "venue_committed"));
      const adopt = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const el = await mountSetupApp(stubApi({ finishJoin: adopt, getStatus }));
      const bootReads = getStatus.mock.calls.length;
      await finishJoining(el);
      await flush(el);
      expect(getStatus).toHaveBeenCalledTimes(bootReads);
      expect(el.shadowRoot!.querySelector("[data-test=screen-connect]")).not.toBeNull();
      expect(await bottomOf(await joinScreen(el))).toBe(
        "The box didn't reply, so this page can't tell whether this step finished. Check that the box is switched on and connected to the network, then try again.",
      );
    });

    it.each([
      ["setup.already_provisioning", 409, "busy with another setup step"],
      ["setup.already_provisioned", 400, "already set up"],
    ])("maps %s (HTTP %i) without reading the status", async (code, status, fragment) => {
      const getStatus = statusWith(savedOperation("adopt", "venue_committed"));
      const adopt = vi.fn().mockRejectedValue({ code, params: {}, status });
      const el = await mountSetupApp(stubApi({ finishJoin: adopt, getStatus }));
      const bootReads = getStatus.mock.calls.length;
      await finishJoining(el);
      await flush(el);
      expect(getStatus).toHaveBeenCalledTimes(bootReads);
      expect(await screenText(el, "provisioning", "[data-error]")).toContain(fragment);
    });
  });
});

describe("resetting a join that stopped partway", () => {
  async function offerReset(api: SetupApi): Promise<SetupApp> {
    const el = await mountSetupApp(api);
    await finishJoining(el);
    await flush(el);
    return el;
  }

  async function openReset(el: SetupApp): Promise<HTMLElement> {
    const host = await screenHost(el, "provisioning");
    host.shadowRoot!.querySelector<HTMLElement>("[data-test=reset]")!.click();
    await el.updateComplete;
    return screenHost(el, "reset");
  }

  async function submitReset(el: SetupApp): Promise<void> {
    const screen = await screenHost(el, "reset");
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=reset]")!.click();
    await flush(el);
  }

  const incomplete = () =>
    vi.fn().mockRejectedValue({ code: "setup.adopt_incomplete", params: {}, status: 409 });

  const setupStatus = {
    provisioned: false,
    environment: "preproduction",
    needs: ["venue"],
  } satisfies SetupStatus;
  const spareAddress = "https://box-5555.waitron.local:8443";
  const interrupted = { ...setupStatus, interruptedAdopt: { contactUrl: spareAddress } };

  it("shows the spare address and main Servers link after Finish joining fails and after reload", async () => {
    const getStatus = vi.fn().mockResolvedValueOnce(setupStatus).mockResolvedValue(interrupted);
    const api = stubApi({ finishJoin: incomplete(), getStatus });
    const main = "https://waitron.local:8443";
    const el = await mountSetupApp(api);
    await finishJoining(el, main);
    const first = await openReset(el);
    expect(
      first.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=servers-link]")?.href,
    ).toBe(`${main}/servers`);
    expect(first.shadowRoot!.textContent).toContain(spareAddress);
    expect(getStatus).toHaveBeenCalledTimes(2);

    el.remove();
    const reloaded = await mountSetupApp(api);
    await expectAdoptIncompleteWithReset(reloaded);
    const reset = await openReset(reloaded);
    expect(reset.shadowRoot!.textContent).toContain(spareAddress);
    expect(
      reset.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=servers-link]")?.href,
    ).toBe(`${main}/servers`);
  });

  it("offers a generic reset if the detail read for an explicit interrupted join fails", async () => {
    const getStatus = vi.fn().mockResolvedValueOnce(setupStatus).mockRejectedValue(new TypeError());
    const el = await offerReset(stubApi({ finishJoin: incomplete(), getStatus }));
    await expectAdoptIncompleteWithReset(el);
    expect(getStatus).toHaveBeenCalledTimes(2);
    const reset = await openReset(el);
    expect(reset.shadowRoot!.textContent).not.toContain(t("reset.find_address"));
  });

  it("opens the reset offer when the connection check finds the join stopped", async () => {
    const el = await mountSetupApp(
      stubApi({
        getStatus: vi.fn().mockResolvedValueOnce(setupStatus).mockResolvedValue(interrupted),
        getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: true }),
      }),
    );
    const connection = await screenHost(el, "connection");
    connection.dispatchEvent(new CustomEvent("connection-continue"));
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-provisioning]")).not.toBeNull();
    await expectAdoptIncompleteWithReset(el);
    const reset = (await openReset(el)).shadowRoot!;
    expect(reset.querySelector("[data-test=servers-link]")).toBeNull();
    expect(reset.textContent).toContain(
      "On the main box's Servers page, this box's row shows this address:",
    );
    expect(reset.querySelector('strong[translate="no"]')?.textContent).toBe(spareAddress);
  });

  it.each([
    ["the refusal names it", incomplete(), undefined],
    [
      "the saved setup shows it",
      vi.fn().mockRejectedValue({ code: "server.internal", params: {}, status: 500 }),
      vi.fn().mockResolvedValue({
        provisioned: false,
        environment: "preproduction",
        needs: ["venue"],
        interruptedAdopt: {},
        operation: {
          id: "op-1",
          kind: "adopt",
          phase: "membership_seeded",
          updatedAt: "2026-09-26T10:00:00.000Z",
        },
      } satisfies SetupStatus),
    ],
  ])(
    "offers the reset screen when %s, and Back returns to the message",
    async (_label, adopt, getStatus) => {
      const el = await offerReset(
        stubApi(getStatus === undefined ? { finishJoin: adopt } : { finishJoin: adopt, getStatus }),
      );
      await expectAdoptIncompleteWithReset(el);
      const screen = await openReset(el);
      expect(screen.shadowRoot!.querySelector("h1")!.textContent!.trim()).toBe("Reset this box");
      screen.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
      await el.updateComplete;
      await expectAdoptIncompleteWithReset(el);
    },
  );

  it.each([
    ["setup.operation_conflict", 409],
    ["server.internal", 500],
  ])("does not offer the reset after a provision refused with %s", async (code, status) => {
    const provision = vi.fn().mockRejectedValue({ code, params: {}, status });
    const el = await mountSetupApp(stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-error]")).not.toBeNull();
    expect(host.shadowRoot!.querySelector("[data-test=reset]")).toBeNull();
  });

  it("does not offer the reset after an adopt that stopped partway is followed by a fresh adopt refused otherwise", async () => {
    const adopt = incomplete();
    const el = await offerReset(stubApi({ finishJoin: adopt }));
    adopt.mockRejectedValue({ code: "setup.already_provisioning", params: {}, status: 409 });
    await finishJoining(el);
    await flush(el);
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-error]")!.textContent).toContain(
      "busy with another setup step",
    );
    expect(host.shadowRoot!.querySelector("[data-test=reset]")).toBeNull();
  });

  it("offers Try again, not the reset, when a provision fails after an adopt that stopped partway", async () => {
    const provision = vi
      .fn()
      .mockRejectedValue({ code: "server.internal", params: {}, status: 500 });
    const el = await offerReset(stubApi({ finishJoin: incomplete(), provision }));
    await expectAdoptIncompleteWithReset(el);
    provisionRequest(el);
    await flush(el);
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-error]")!.textContent).toBe(
      "Request unsuccessful, please try again.",
    );
    expect(host.shadowRoot!.querySelector("[data-test=retry]")).not.toBeNull();
    expect(host.shadowRoot!.querySelector("[data-test=reset]")).toBeNull();
  });

  it.each([
    [
      "a backup file",
      (el: SetupApp) =>
        restoreRequest(el, {
          file: driveChoice(DRIVE_BACKUP),
          masterKey: "k",
        }),
    ],
    ["the bucket", (el: SetupApp) => bucketRequest(el)],
  ])(
    "drops the reset offer when a restore from %s starts after an adopt that stopped partway",
    async (_label, request) => {
      const pending = deferred();
      const el = await offerReset(
        stubApi({
          finishJoin: incomplete(),
          restore: vi.fn().mockReturnValue(pending.promise),
          restoreFromBucket: vi.fn().mockReturnValue(pending.promise),
        }),
      );
      await expectAdoptIncompleteWithReset(el);
      request(el);
      await flush(el);
      expect(readState(el, ["provisionMessage", "provisionCanReset"])).toEqual({
        provisionMessage: undefined,
        provisionCanReset: false,
      });
      pending.resolve({ restoreStaged: true, restarting: true });
      await flush(el);
    },
  );

  it("posts the reset with nothing in it", async () => {
    const resetIncompleteAdopt = vi.fn().mockResolvedValue({ resetStaged: true, restarting: true });
    const el = await offerReset(stubApi({ finishJoin: incomplete(), resetIncompleteAdopt }));
    await openReset(el);
    await submitReset(el);
    expect(resetIncompleteAdopt).toHaveBeenCalledExactlyOnceWith();
  });

  it("forgets the tab's join once the reset succeeds", async () => {
    const el = await offerReset(stubApi({ finishJoin: incomplete() }));
    await openReset(el);
    await submitReset(el);
    expect(await screenText(el, "reset", "[data-test=reload]")).toBe("Reload");
    expect(sessionStorage.getItem(JOIN_HANDLE_KEY)).toBeNull();
    expect(sessionStorage.getItem(JOIN_PRIMARY_KEY)).toBeNull();
  });

  it("sends no handle when Join is chosen again after a reset", async () => {
    const api = stubApi({ finishJoin: incomplete() });
    const el = await offerReset(api);
    await openReset(el);
    await submitReset(el);
    vi.mocked(api.joinState).mockClear();
    goto(el, "connect");
    await el.updateComplete;
    const connect = await joinScreen(el);
    expect(api.joinState).toHaveBeenCalledExactlyOnceWith(undefined);
    connect
      .shadowRoot!.querySelector("[data-test=primaryUrl]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: MAIN }, bubbles: true, composed: true }),
      );
    await (connect as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    connect.shadowRoot!.querySelector<HTMLElement>("[data-test=join]")!.click();
    await vi.waitFor(() => expect(api.startJoin).toHaveBeenCalledOnce());
    expect(api.startJoin).toHaveBeenCalledExactlyOnceWith(MAIN, undefined);
  });

  it("keeps the tab's join when the reset is refused", async () => {
    const resetIncompleteAdopt = vi
      .fn()
      .mockRejectedValue({ code: "setup.reset_unavailable", params: {}, status: 409 });
    const el = await offerReset(stubApi({ finishJoin: incomplete(), resetIncompleteAdopt }));
    await openReset(el);
    await submitReset(el);
    expect(resetIncompleteAdopt).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(JOIN_HANDLE_KEY)).toBe(JOIN_HANDLE);
    expect(sessionStorage.getItem(JOIN_PRIMARY_KEY)).toBe(MAIN);
  });

  it("keeps reset-requested inside the wizard", async () => {
    const el = await offerReset(stubApi({ finishJoin: incomplete() }));
    const escaped: Event[] = [];
    el.parentElement!.addEventListener("reset-requested", (e) => escaped.push(e));
    await openReset(el);
    await submitReset(el);
    expect(escaped).toEqual([]);
  });

  it("shows Resetting… and sends one request while the reset is in flight", async () => {
    const pending = deferred();
    const resetIncompleteAdopt = vi.fn().mockReturnValue(pending.promise);
    const el = await offerReset(stubApi({ finishJoin: incomplete(), resetIncompleteAdopt }));
    const screen = await openReset(el);
    await submitReset(el);
    await (screen as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    const button = screen.shadowRoot!.querySelector<HTMLElement>("[data-test=reset]")!;
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.textContent!.trim()).toBe("Resetting…");
    screen.dispatchEvent(new CustomEvent("reset-requested", { bubbles: true, composed: true }));
    await flush(el);
    expect(resetIncompleteAdopt).toHaveBeenCalledTimes(1);
    pending.resolve({ resetStaged: true, restarting: true });
    await flush(el);
  });

  it("tells the operator to wait and reload once the reset is staged", async () => {
    const el = await offerReset(stubApi({ finishJoin: incomplete() }));
    await openReset(el);
    await submitReset(el);
    expect((await screenText(el, "reset", "[data-test=outcome]"))?.replace(/\s+/g, " ")).toBe(
      "This box is resetting and will restart. Wait a minute, then press Reload to start setup again. If this box still says that an earlier join stopped partway, the reset didn't run: press Reset this box again.",
    );
    expect(await screenText(el, "reset", "[data-test=reload]")).toBe("Reload");
  });

  it.each([
    [
      "setup.reset_unavailable",
      "This box has no unfinished join, so nothing was reset. Press Reload to see where this box is now.",
    ],
    [
      "setup.already_provisioning",
      "This box is busy with another setup step, so this request wasn't carried out. Wait for that step to finish, then reload this page.",
    ],
    ["setup.operation_conflict", "This box can't use the setup it has saved. Reload this page."],
  ])("ends at a Reload for %s", async (code, message) => {
    const resetIncompleteAdopt = vi.fn().mockRejectedValue({ code, params: {}, status: 409 });
    const el = await offerReset(stubApi({ finishJoin: incomplete(), resetIncompleteAdopt }));
    await openReset(el);
    await submitReset(el);
    const screen = await screenHost(el, "reset");
    const outcome = screen.shadowRoot!.querySelector("[data-error]")!;
    expect(outcome.getAttribute("role")).toBe("alert");
    expect(outcome.textContent!.replace(/\s+/g, " ").trim()).toBe(message);
    expect(await screenText(el, "reset", "[data-test=reload]")).toBe("Reload");
    expect(screen.shadowRoot!.querySelector("[data-test=reset]")).toBeNull();
  });

  it.each(["setup.owner_required", "setup.attempt_uncertain", "setup.attempt_conflict"] as const)(
    "a reset refused %s ends with Reload as the only action, and Reload shows what the server then holds, in both languages",
    async (code) => {
      for (const locale of ["en-GB", "es-ES"]) {
        try {
          const resetIncompleteAdopt = vi.fn().mockRejectedValue({ code, params: {}, status: 409 });
          const el = await offerReset(stubApi({ finishJoin: incomplete(), resetIncompleteAdopt }));
          setLocale(locale);
          await openReset(el);
          await submitReset(el);
          expect(resetIncompleteAdopt).toHaveBeenCalledOnce();
          await expectEndsAtReload(
            el,
            "reset",
            "[data-error]",
            firstSetupHeldWords(code, "reset", locale),
            locale,
          );
        } finally {
          setLocale("en-GB");
        }
      }
      await reloadAfter(code);
    },
  );

  it("shows the same general message again when a second reset fails the same way", async () => {
    const resetIncompleteAdopt = vi
      .fn()
      .mockRejectedValue({ code: "server.internal", params: {}, status: 500 });
    const el = await offerReset(stubApi({ finishJoin: incomplete(), resetIncompleteAdopt }));
    await openReset(el);
    await submitReset(el);
    await submitReset(el);
    expect(resetIncompleteAdopt).toHaveBeenCalledTimes(2);
    expect(await bottomOf(await screenHost(el, "reset"))).toBe(
      "Request unsuccessful, please try again.",
    );
  });

  it.each([
    [
      "setup.not_ready",
      503,
      "This box isn't ready for this step yet. Wait a minute, then try again.",
    ],
  ])("keeps the form with its own message for %s", async (code, status, message) => {
    const resetIncompleteAdopt = vi.fn().mockRejectedValue({ code, params: {}, status });
    const el = await offerReset(stubApi({ finishJoin: incomplete(), resetIncompleteAdopt }));
    await openReset(el);
    await submitReset(el);
    expect(await bottomOf(await screenHost(el, "reset"))).toBe(message);
    const screen = await screenHost(el, "reset");
    expect(screen.shadowRoot!.querySelector("[data-test=reset]")!.hasAttribute("disabled")).toBe(
      false,
    );
  });

  it.each([
    [
      "server.internal",
      { code: "server.internal", params: {}, status: 500 },
      "Request unsuccessful, please try again.",
    ],
    [
      "a dropped connection",
      new TypeError("Failed to fetch"),
      "The box didn't reply, so this page can't tell whether this step finished. Check that the box is switched on and connected to the network, then try again.",
    ],
    ["a rejection carrying nothing", undefined, "Request unsuccessful, please try again."],
  ])("keeps the form with the fallback message for %s", async (_label, error, message) => {
    const resetIncompleteAdopt = vi.fn().mockRejectedValue(error);
    const el = await offerReset(stubApi({ finishJoin: incomplete(), resetIncompleteAdopt }));
    await openReset(el);
    await submitReset(el);
    expect(await bottomOf(await screenHost(el, "reset"))).toBe(message);
    const screen = await screenHost(el, "reset");
    expect(screen.shadowRoot!.querySelector("[data-test=reset]")!.hasAttribute("disabled")).toBe(
      false,
    );
  });

  it("clears the last refusal when a new reset starts and when the operator steps away", async () => {
    const pending = deferred();
    const resetIncompleteAdopt = vi
      .fn()
      .mockRejectedValueOnce({ code: "setup.not_ready", params: {}, status: 503 })
      .mockRejectedValueOnce({ code: "server.internal", params: {}, status: 500 })
      .mockReturnValueOnce(pending.promise);
    const el = await offerReset(stubApi({ finishJoin: incomplete(), resetIncompleteAdopt }));
    await openReset(el);
    await submitReset(el);
    await submitReset(el);
    const screen = await screenHost(el, "reset");
    expect(await bottomOf(await screenHost(el, "reset"))).toBe(
      "Request unsuccessful, please try again.",
    );
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
    await el.updateComplete;
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=screen-provisioning]") !== null)
      .toBe(true);
    await openReset(el);
    expect(await bottomOf(await screenHost(el, "reset"))).toBe("");
    await submitReset(el);
    expect(await bottomOf(await screenHost(el, "reset"))).toBe("");
    pending.resolve({ resetStaged: true, restarting: true });
    await flush(el);
  });

  it.each([
    ["a staged reset", (d: ReturnType<typeof deferred>) => d.resolve({ resetStaged: true })],
    [
      "a refused reset",
      (d: ReturnType<typeof deferred>) =>
        d.reject({ code: "server.internal", params: {}, status: 500 }),
    ],
  ])("writes nothing for %s that answers after the element is detached", async (_label, settle) => {
    const pending = deferred();
    const resetIncompleteAdopt = vi.fn().mockReturnValue(pending.promise);
    const el = await offerReset(stubApi({ finishJoin: incomplete(), resetIncompleteAdopt }));
    await openReset(el);
    await submitReset(el);
    el.remove();
    settle(pending);
    await flush(el);
    expect(readState(el, ["resetOutcome", "resetError", "resetBusy"])).toEqual({
      resetOutcome: undefined,
      resetError: undefined,
      resetBusy: true,
    });
  });
});

describe("assembleBody", () => {
  it.each(["prepare", "live"] as const)("keeps reporting off in %s", (mode) => {
    expect(assembleBody({ mode, errorReportsEnabled: false }).errorReportsEnabled).toBe(false);
  });
  it("omits the aeatCert key entirely for a demo draft (never null/empty)", () => {
    const body = assembleBody({ mode: "demo", venue: { taxId: "B1" } });
    expect("aeatCert" in body).toBe(false);
  });

  it("drops a stale certificate from a Prepare draft", () => {
    const body = assembleBody({
      mode: "prepare",
      aeatCert: { pfxBase64: "AAAA", passphrase: "x" },
    });
    expect("aeatCert" in body).toBe(false);
  });

  it("keeps a present certificate for a live draft", () => {
    const aeatCert = { pfxBase64: "AAAA", passphrase: "p" };
    const body = assembleBody({ mode: "live", venue: { taxId: "B1" }, aeatCert });
    expect(body.aeatCert).toEqual(aeatCert);
  });

  it("drops a stale certificate when the mode is demo, even with a present PFX", () => {
    const body = assembleBody({
      mode: "demo",
      aeatCert: { pfxBase64: "AAAA", passphrase: "x" },
    });
    expect("aeatCert" in body).toBe(false);
  });

  it("drops an aeatCert whose pfxBase64 is empty", () => {
    const body = assembleBody({
      mode: "live",
      aeatCert: { pfxBase64: "", passphrase: "" },
    });
    expect("aeatCert" in body).toBe(false);
  });
});

describe("the registered address parts in the draft", () => {
  const registeredAddress = {
    sameAsVenue: false,
    street: "Calle Fiscal 8",
    line2: "2º 1ª",
    postalCode: "28013",
    city: "Madrid",
    province: "Madrid",
  };

  it.each(["demo", "prepare", "live"] as const)("never sends them, in %s", (mode) => {
    const body = assembleBody({
      mode,
      registeredAddress,
      venue: { taxpayerDomicile: "Calle Fiscal 8, 2º 1ª, 28013 Madrid, Madrid" },
    });
    expect(body).not.toHaveProperty("registeredAddress");
    expect(body.venue.taxpayerDomicile).toBe("Calle Fiscal 8, 2º 1ª, 28013 Madrid, Madrid");
  });

  it("drops them on a switch to or from Demo, and keeps them between Prepare and Live", async () => {
    const el = await mountSetupApp();
    patch(el, { mode: "prepare", registeredAddress, venue: { name: "Calle Mayor" } });
    patch(el, { mode: "live" });
    expect(readDraft(el).registeredAddress).toEqual(registeredAddress);
    patch(el, { mode: "demo" });
    expect(readDraft(el)).not.toHaveProperty("registeredAddress");
  });
});

describe("A2 mode boundaries", () => {
  it.each(["prepare", "live"] as const)(
    "discards Demo business identity when switching to %s, keeping the operator and address",
    async (mode) => {
      const el = await mountSetupApp();
      patch(el, {
        mode: "demo",
        venue: {
          taxId: "B12345674",
          legalName: "Demo company",
          seriesCode: "FS",
          fullSeriesCode: "FF",
          correctiveSeriesCode: "FR",
          admin: { displayName: "Ada" },
          name: "Calle Mayor",
          addressLine1: "Calle Mayor 1",
          invoiceLocales: ["es-ES"],
          dayCutover: "04:00",
        },
      });
      patch(el, { mode });
      const draft = readDraft(el);
      expect(draft.venue?.taxId).toBeUndefined();
      expect(draft.venue?.legalName).toBeUndefined();
      expect(draft.venue?.seriesCode).toBeUndefined();
      expect(draft.venue?.fullSeriesCode).toBeUndefined();
      expect(draft.venue?.correctiveSeriesCode).toBeUndefined();
      expect(draft.venue?.admin?.displayName).toBe("Ada");
      expect(draft.venue?.addressLine1).toBe("Calle Mayor 1");
    },
  );
  it("sends no operation description from a fresh setup that passed the venue screen", async () => {
    const provision = vi.fn().mockResolvedValue({ provisioned: true, restarting: true });
    const el = await mountSetupApp(stubApi({ provision }));
    patch(el, {
      mode: "prepare",
      venue: {
        country: "ES",
        taxId: "B12345674",
        legalName: "Deli del Sol SL",
        taxpayerDomicile: "Calle Fiscal 8, 28013 Madrid, Madrid",
        name: "Calle Mayor",
        addressLine1: "Calle Mayor 1",
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
      },
    });
    goto(el, "venue");
    await flush(el);
    const venue = await screenHost(el, "venue");
    venue.shadowRoot!.querySelector<HTMLElement>("[data-test=next]")!.click();
    await flush(el);
    expect(readDraft(el).venue?.fiscalTerritory).toBe("ES-common");
    provisionRequest(el);
    await flush(el);
    const body = provision.mock.calls[0]![0] as ProvisionBody;
    expect(Object.keys(body.venue)).not.toContain("operationDescription");
  });
});

describe("page shell", () => {
  it("renders the wizard in a page rather than a modal", async () => {
    const el = await mountSetupApp();
    expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
    expect(wizard(el).querySelector("[data-test^=screen-]")).not.toBeNull();
  });

  it("centres the page in a 704px column in a wide window", async () => {
    const el = await mountSetupApp();
    const host = el.parentElement!;
    host.style.width = "2000px";
    await el.updateComplete;
    const hostBox = host.getBoundingClientRect();
    const pageBox = wizard(el).getBoundingClientRect();
    expect(pageBox.width).toBeLessThan(hostBox.width);
    expect(pageBox.width).toBe(704);
    expect(Math.abs(pageBox.left - hostBox.left - (hostBox.right - pageBox.right))).toBeLessThan(1);
  });

  const aboutInfo = (el: SetupApp) =>
    wizard(el).querySelector<HTMLElement & LitElement>(".header-controls > wt-button.about")!;
  const aboutSheet = (el: SetupApp) =>
    el.shadowRoot!.querySelector<HTMLElement & LitElement>("setup-about-sheet")!;
  const aboutModal = (el: SetupApp) =>
    aboutSheet(el).shadowRoot!.querySelector<HTMLElement & LitElement & { open: boolean }>(
      "wt-modal",
    )!;

  it.each([
    ["en-GB", shellEn],
    ["es-ES", shellEs],
  ] as const)("the header's ⓘ opens the declaration in a sheet (%s)", async (locale, words) => {
    try {
      const el = await mountSetupApp();
      setLocale(locale);
      await el.updateComplete;
      const controls = wizard(el).querySelector(".header-controls")!;
      const info = aboutInfo(el);
      expect(controls.firstElementChild).toBe(info);
      expect(info.getAttribute("variant")).toBe("ghost");
      expect(info.querySelector('span[aria-hidden="true"]')!.textContent).toBe("ⓘ");
      await expect
        .element(page.elementLocator(info.shadowRoot!.querySelector("button")!))
        .toHaveAccessibleName(words["shell.about.title"]);
      expect(aboutModal(el).open).toBe(false);

      await userEvent.click(info.shadowRoot!.querySelector("button")!);
      await el.updateComplete;
      await aboutSheet(el).updateComplete;
      await aboutModal(el).updateComplete;
      expect(aboutModal(el).open).toBe(true);
      expect(aboutSheet(el).shadowRoot!.querySelector("iframe")!.getAttribute("src")).toBe(
        "/legal/declaration",
      );
    } finally {
      setLocale("en-GB");
    }
  });

  it.each([
    [
      "Close",
      (el: SetupApp) =>
        userEvent.click(
          aboutSheet(el)
            .shadowRoot!.querySelector<HTMLElement & LitElement>('wt-button[slot="footer"]')!
            .shadowRoot!.querySelector("button")!,
        ),
    ],
    ["Escape", () => userEvent.keyboard("{Escape}")],
  ] as const)("%s closes the About sheet and returns focus to the ⓘ", async (_name, close) => {
    const el = await mountSetupApp();
    const info = aboutInfo(el);
    // A tap that does not focus the ⓘ, as Safari's does.
    info.shadowRoot!.querySelector("button")!.click();
    await el.updateComplete;
    await aboutSheet(el).updateComplete;
    await aboutModal(el).updateComplete;
    expect(aboutModal(el).open).toBe(true);

    const closed = new Promise((resolve) =>
      aboutSheet(el).addEventListener("about-close", resolve, { once: true }),
    );
    await close(el);
    await closed;
    await el.updateComplete;
    await aboutSheet(el).updateComplete;
    expect(aboutModal(el).open).toBe(false);
    expect(aboutSheet(el).shadowRoot!.querySelector("iframe")).toBeNull();
    expect(info.shadowRoot!.activeElement).toBe(info.shadowRoot!.querySelector("button"));
  });

  it.each([1280, 390])(
    "puts the language chooser at the trailing end of the card's header, beside the logo, %ipx wide",
    async (width) => {
      const before = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, 844);
      try {
        const el = await mountSetupApp();
        const header = wizard(el).querySelector<HTMLElement>(":scope > header")!;
        const chooser = header.querySelector<HTMLElement>("wt-language-chooser")!;
        expect(chooser).not.toBeNull();
        const logo = header.querySelector<HTMLElement>("[data-test=setup-logo]")!;
        expect(
          logo.compareDocumentPosition(chooser) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();

        const headerBox = header.getBoundingClientRect();
        const logoBox = logo.getBoundingClientRect();
        const trigger = chooser
          .shadowRoot!.querySelector("[data-test=lang-trigger]")!
          .getBoundingClientRect();
        expect(Math.abs(logoBox.left - headerBox.left)).toBeLessThan(1);
        expect(Math.abs(trigger.right - headerBox.right)).toBeLessThan(1);
        expect(trigger.left).toBeGreaterThan(logoBox.right);
        const middle = (box: DOMRect) => box.top + box.height / 2;
        expect(Math.abs(middle(trigger) - middle(logoBox))).toBeLessThan(1);
      } finally {
        await page.viewport(before.width, before.height);
      }
    },
  );

  it("draws the logo at full size where the header has room, shrinks it before wrapping, and keeps its narrowest width on a phone", async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(1280, 844);
      const el = await mountSetupApp();
      const header = wizard(el).querySelector<HTMLElement>(":scope > header")!;
      const logo = header.querySelector<HTMLElement>("[data-test=setup-logo]")!;
      const report = header.querySelector<HTMLElement>("setup-problem-report")!;
      const controls = header.querySelector<HTMLElement>(".header-controls")!;
      const space6 = parseFloat(getComputedStyle(header).getPropertyValue("--wt-space-6"));
      const gap = parseFloat(getComputedStyle(header).columnGap);

      let box = logo.getBoundingClientRect();
      expect(box.width).toBeCloseTo((space6 * 27) / 4, 0);
      expect(box.height).toBeCloseTo((space6 * 27) / 32, 0);

      const room = header.clientWidth - controls.getBoundingClientRect().width - 2 * gap;
      report.style.flex = `0 0 ${room - space6 * 5.5}px`;
      box = logo.getBoundingClientRect();
      expect(box.width).toBeCloseTo(space6 * 5.5, 0);
      expect(controls.getBoundingClientRect().top).toBe(report.getBoundingClientRect().top);

      await page.viewport(390, 844);
      report.style.flex = "";
      box = logo.getBoundingClientRect();
      expect(box.width).toBeCloseTo(space6 * 5, 0);
    } finally {
      await page.viewport(before.width, before.height);
    }
  });

  it.each([
    [1280, "English", "name", "English"],
    [390, "EN", "code", "EN English"],
  ] as const)(
    "at %ipx the chooser shows %s, and its trigger is named in full for a screen reader",
    async (width, shown, part, accessibleName) => {
      const before = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, 844);
      try {
        const el = await mountSetupApp();
        const trigger = el
          .shadowRoot!.querySelector("wt-language-chooser")!
          .shadowRoot!.querySelector<HTMLElement>("[data-test=lang-trigger]")!;
        const name = trigger.querySelector<HTMLElement>("[part=name]")!;
        const code = trigger.querySelector<HTMLElement>("[part=code]")!;
        const [visible, hidden] = part === "name" ? [name, code] : [code, name];
        expect(getComputedStyle(visible).display).not.toBe("none");
        expect(getComputedStyle(hidden).display).toBe("none");
        const drawn = part === "name" ? name : code.querySelector<HTMLElement>(".code-text")!;
        expect(drawn.textContent!.trim()).toBe(shown);
        await expect
          .element(page.elementLocator(trigger.shadowRoot!.querySelector("button")!))
          .toHaveAccessibleName(accessibleName);
      } finally {
        await page.viewport(before.width, before.height);
      }
    },
  );

  const screens: Screen[] = [
    "connection",
    "role",
    "connect",
    "restore",
    "restore-bucket",
    "cloud-restore",
    "live-source",
    "configuration-preview",
    "mode",
    "admin",
    "venue",
    "cert",
    "review",
    "provisioning",
    "reset",
    "done",
  ];

  it.each(screens)("shows the Waitron logo above the %s screen", async (screen) => {
    const el = await mountSetupApp();
    goto(el, screen);
    await el.updateComplete;
    const logo = wizard(el).querySelector<WtWaitronLockup>("[data-test=setup-logo]")!;
    const shown = wizard(el).querySelector(`[data-test=screen-${screen}]`)!;
    expect(logo.localName).toBe("wt-waitron-lockup");
    await logo.updateComplete;
    const drawing = logo.shadowRoot!.querySelector("svg")!;
    expect(drawing.getAttribute("role")).toBe("img");
    expect(drawing.getAttribute("aria-label")).toBe("Waitron");
    expect(logo.compareDocumentPosition(shown) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each(["light", "dark"] as const)(
    "paints the logo's near-black pieces in the text colour and keeps the W's blues (%s theme)",
    async (theme) => {
      const el = await mountSetupApp();
      const host = el.parentElement!;
      host.setAttribute("data-theme", theme);
      const probe = document.createElement("span");
      host.appendChild(probe);
      const colourOf = (token: string) => {
        probe.style.color = `var(${token})`;
        return getComputedStyle(probe).color;
      };
      const logo = wizard(el).querySelector<WtWaitronLockup>("[data-test=setup-logo]")!;
      expect(logo.localName).toBe("wt-waitron-lockup");
      await logo.updateComplete;
      const svg = logo.shadowRoot!.querySelector("svg")!;
      // Found by the brand file's own fills, not by position, so a reordered file fails here.
      const ink = svg.querySelector(':scope > .ink[fill="#231f20"]');
      const sky = svg.querySelector(':scope > .sky[fill="#71cfeb"]');
      const teal = svg.querySelector(':scope > .teal[fill="#007392"]');
      expect(getComputedStyle(ink!).fill).toBe(colourOf("--wt-color-text"));
      expect(getComputedStyle(sky!).fill).toBe("rgb(113, 207, 235)");
      expect(getComputedStyle(teal!).fill).toBe("rgb(0, 115, 146)");
    },
  );
});

describe("connection checks", () => {
  it("does not start a second check while one is still running", async () => {
    const getStatus = vi
      .fn()
      .mockResolvedValueOnce({ environment: "preproduction", needs: ["venue"] })
      .mockReturnValue(new Promise(() => {}));
    const el = await mountSetupApp(
      stubApi({
        getStatus,
        getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: true }),
      }),
    );
    const host = await screenHost(el, "connection");
    host.dispatchEvent(new CustomEvent("connection-continue"));
    host.dispatchEvent(new CustomEvent("connection-continue"));
    await flush(el);
    expect(getStatus).toHaveBeenCalledTimes(2);
  });

  it("Join or recover checks the server, then goes to the join-or-recover choice, not the mode screen", async () => {
    const getStatus = vi.fn().mockResolvedValue({ environment: "preproduction", needs: ["venue"] });
    const firstSetupStatus = vi.fn().mockResolvedValue({ claimed: false });
    const el = await mountSetupApp(
      stubApi({
        getStatus,
        firstSetupStatus,
        getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: true }),
      }),
    );
    const connection = await screenHost(el, "connection");
    connection.shadowRoot!.querySelector<HTMLElement>("[data-test=join]")!.click();
    await flush(el);
    await flush(el);
    expect(getStatus).toHaveBeenCalledTimes(2);
    expect(firstSetupStatus).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("[data-test=screen-role]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=screen-mode]")).toBeNull();
  });

  it.each(["continue", "join"])(
    "%s on a server whose first setup another page holds resumes it on the first-owner screen",
    async (button) => {
      let claimed = false;
      const { api } = wizardApi({
        claimed: false,
        intercept: (path, _body, headers) =>
          claimed && path.endsWith("/first-setup/status") && !headers.has("X-Waitron-Setup-Owner")
            ? Response.json({ claimed: true })
            : undefined,
      });
      const el = await mountSetupApp(api);
      await expect
        .poll(() => el.shadowRoot!.querySelector("[data-test=screen-mode]"))
        .not.toBeNull();
      goto(el, "connection");
      await el.updateComplete;
      claimed = true;
      const connection = await screenHost(el, "connection");
      connection.shadowRoot!.querySelector<HTMLElement>(`[data-test=${button}]`)!.click();
      await expect
        .poll(() => el.shadowRoot!.querySelector("[data-test=screen-first-owner]"))
        .not.toBeNull();
      const owner = el.shadowRoot!.querySelector<HTMLElement>("[data-test=screen-first-owner]")!;
      await expect
        .poll(
          () =>
            (owner.querySelector("[data-test=start-again]") as { disabled?: boolean } | null)
              ?.disabled,
        )
        .toBe(false);
      expect(el.shadowRoot!.querySelector("[data-test=screen-role]")).toBeNull();
    },
  );

  it("Join or recover stays on the connection screen with the reason when the server does not answer", async () => {
    const getStatus = vi
      .fn()
      .mockResolvedValueOnce({ environment: "preproduction", needs: ["venue"] })
      .mockRejectedValue(new TypeError("network down"));
    const el = await mountSetupApp(
      stubApi({
        getStatus,
        getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: true }),
      }),
    );
    const connection = await screenHost(el, "connection");
    connection.shadowRoot!.querySelector<HTMLElement>("[data-test=join]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-role]")).toBeNull();
    expect(actionRefusal(await screenHost(el, "connection"))).not.toBeNull();
  });

  it("ignores a boot read that answers after a newer check already succeeded", async () => {
    const boot = deferred<SetupStatus>();
    const getStatus = vi
      .fn()
      .mockReturnValueOnce(boot.promise)
      .mockResolvedValue({ environment: "preproduction", needs: ["venue"] });
    const el = await mountSetupApp(stubApi({ getStatus }));
    (await screenHost(el, "connection")).dispatchEvent(new CustomEvent("connection-continue"));
    await flush(el);
    boot.resolve({ provisioned: false, environment: "production", needs: ["venue"] });
    await flush(el);
    const mode = await screenHost(el, "mode");
    expect(mode.shadowRoot!.querySelector("[data-test=choose-demo]")).not.toBeNull();
  });

  it("writes nothing when the boot read answers after the element is detached", async () => {
    const boot = deferred<SetupStatus>();
    const el = await mountSetupApp(stubApi({ getStatus: vi.fn().mockReturnValue(boot.promise) }));
    el.remove();
    boot.resolve({ provisioned: false, environment: "production", needs: ["venue"] });
    await flush(el);
    expect(readState(el, ["screen", "environment"])).toEqual({
      screen: "connection",
      environment: undefined,
    });
  });
});

describe("provision refusals that need a fiscal test", () => {
  it("returns to Review with the refusal and lets the person retry Provision", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "setup.fiscal_test_required", params: {} });
    const el = await mountSetupApp(stubApi({ provision }));
    goto(el, "review");
    await flush(el);
    provisionRequest(el);
    await flush(el);
    const review = await screenHost(el, "review");
    expect(actionRefusal(review)?.textContent).toBe(
      "This box can't take real sales yet, because it couldn't confirm that the tax agency (AEAT) accepted a test invoice for this setup. Reload this page to see how to continue.",
    );
    expect(review.shadowRoot!.querySelector("[data-test=provision]")).not.toBeNull();
    goto(el, "venue");
    await el.updateComplete;
    goto(el, "review");
    await el.updateComplete;
    expect(actionRefusal(await screenHost(el, "review"))).toBeNull();
  });
});

describe("restore and configuration outcomes", () => {
  it("reports a failed restore when the refusal carries no code", async () => {
    const el = await mountSetupApp(
      stubApi({ restore: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) }),
    );
    restoreRequest(el, {
      file: driveChoice(DRIVE_BACKUP),
      masterKey: "recovery-key",
    });
    await flush(el);
    expect(await bottomOf(await screenHost(el, "restore"))).toBe(
      "Request unsuccessful, please try again.",
    );
  });

  it.each([
    ["en-GB", "This passphrase does not open the export."],
    ["es-ES", setupEs["shell.configuration.passphrase_invalid"]],
  ])("forwards a configuration passphrase refusal to its field (%s)", async (locale, message) => {
    const before = currentLocale();
    try {
      const el = await mountSetupApp(
        stubApi({
          stageConfiguration: vi
            .fn()
            .mockRejectedValue({ code: "recovery.passphrase_invalid", params: {}, status: 422 }),
        }),
      );
      setLocale(locale);
      configurationRequest(
        el,
        new File(["encrypted"], "prepared.waitron-config"),
        "wrong-passphrase",
      );
      await flush(el);
      const source = await screenHost(el, "live-source");
      const field = source.shadowRoot!.querySelector("wt-input")!;
      expect(field.error).toBe(message);
      expect(readDraft(el).configurationImport).toBeUndefined();
    } finally {
      setLocale(before);
    }
  });

  it.each([
    [
      "en-GB",
      "This file isn't a configuration export that Waitron can read. Choose the file you saved with Download configuration export.",
      "",
    ],
    ["es-ES", setupEs["shell.configuration.unreadable"], ""],
  ])(
    "puts an unreadable configuration export under its file field (%s)",
    async (locale, message, fixFields) => {
      const before = currentLocale();
      try {
        const el = await mountSetupApp(
          stubApi({
            stageConfiguration: vi.fn().mockRejectedValue({
              code: "setup.configuration_unreadable",
              params: {},
              status: 422,
            }),
          }),
        );
        setLocale(locale);
        configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
        await flush(el);
        const source = await screenHost(el, "live-source");
        const field = source.shadowRoot!.querySelector<HTMLElement & { error: string }>(
          "wt-file-input",
        )!;
        expect(field.error).toBe(message);
        expect(await bottomOf(source)).toBe(fixFields);
        expect(readDraft(el).configurationImport).toBeUndefined();
      } finally {
        setLocale(before);
      }
    },
  );

  describe("a refusal pressed away with fields incomplete stays gone when the language changes", () => {
    const pressedAway = async (
      el: SetupApp,
      screen: Screen,
      button: string,
      english: string,
      spanish: string,
    ) => {
      const before = currentLocale();
      try {
        const host = await screenHost(el, screen);
        expect(await bottomOf(host)).toContain(english);
        host.shadowRoot!.querySelector<HTMLElement>(`[data-test=${button}]`)!.click();
        await flush(el);
        expect(await bottomOf(host)).not.toContain(english);
        setLocale("es-ES");
        await flush(el);
        await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
        expect(await bottomOf(host)).not.toContain(spanish);
        expect(await bottomOf(host)).not.toBe("");
      } finally {
        setLocale(before);
      }
    };

    it("on the backup file restore screen's check page", async () => {
      setLocale("en-GB");
      const restore = vi
        .fn()
        .mockRejectedValue({ code: "restore.mystery", params: {}, status: 400 });
      const { el, form } = await fileRestoreApp(restore);
      await confirmCheckPage(form);
      const check = await returnedCheckPage(el, form);
      const english = "Request unsuccessful, please try again.";
      const spanish = setupEs["shell.provision.failed"];
      const before = currentLocale();
      try {
        await vi.waitFor(async () => expect(await bottomOf(check)).toContain(english));
        // One tick unticked, so the press leaves a field incomplete and sends nothing.
        check.shadowRoot!.querySelector<HTMLElement>("#restore-before-newer")!.click();
        await check.updateComplete;
        check.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
        await flush(el);
        expect(await bottomOf(check)).not.toContain(english);
        setLocale("es-ES");
        await flush(el);
        await check.updateComplete;
        expect(await bottomOf(check)).not.toContain(spanish);
        expect(await bottomOf(check)).not.toBe("");
        expect(restore).toHaveBeenCalledOnce();
      } finally {
        setLocale(before);
      }
    });

    it("on the bucket restore screen", async () => {
      setLocale("en-GB");
      const restoreFromBucket = vi
        .fn()
        .mockRejectedValue({ code: "backup.stream_restore_failed", params: {}, status: 502 });
      const el = await mountSetupApp(stubApi({ restoreFromBucket }));
      bucketRequest(el);
      await flush(el);
      await pressedAway(
        el,
        "restore-bucket",
        "review",
        "This box couldn't get this backup from the backup location. Check that this box is connected to the internet, then try again.",
        setupEs["shell.bucket.restore_failed"],
      );
    });

    it("on the venue screen", async () => {
      setLocale("en-GB");
      const provision = vi
        .fn()
        .mockRejectedValue({ code: "provisioning.mystery", params: {}, status: 400 });
      const el = await mountSetupApp(stubApi({ provision }));
      provisionRequest(el);
      await flush(el);
      await pressedAway(
        el,
        "venue",
        "next",
        "This box didn't accept these venue details (provisioning.mystery). Check them, then try again.",
        setupEs["shell.venue_error.other"].replace("{code}", "provisioning.mystery"),
      );
    });
  });

  const liveSourceOf = async (el: SetupApp) => {
    goto(el, "live-source");
    await flush(el);
    const source = el.shadowRoot!.querySelector<SetupLiveSourceScreen>("setup-live-source-screen")!;
    await source.updateComplete;
    return source;
  };
  const sourcePicker = (source: SetupLiveSourceScreen) =>
    source.shadowRoot!.querySelector<WtFileInput>("wt-file-input")!;
  const sourcePassphrase = (source: SetupLiveSourceScreen) =>
    source.shadowRoot!.querySelector<HTMLElement & { error: string; invalid: boolean }>(
      "wt-input",
    )!;
  const typeSourcePassphrase = async (source: SetupLiveSourceScreen, value: string) => {
    sourcePassphrase(source).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
    await source.updateComplete;
  };
  const sourceImport = (source: SetupLiveSourceScreen) =>
    source.shadowRoot!.querySelector<HTMLElement>("[data-test=import]")!;

  it.each([
    [
      "a replacement file",
      "setup.configuration_unreadable",
      (source: SetupLiveSourceScreen) =>
        chooseFiles(sourcePicker(source), new File(["other"], "other.waitron-config")),
    ],
    [
      "a retyped passphrase",
      "recovery.passphrase_invalid",
      (source: SetupLiveSourceScreen) => typeSourcePassphrase(source, "another-passphrase"),
    ],
  ] as const)(
    "does not mark %s with a refusal that answers the import sent before it",
    async (_what, code, change) => {
      const answer = deferred<ConfigurationPreview>();
      const el = await mountSetupApp(stubApi({ stageConfiguration: vi.fn(() => answer.promise) }));
      const source = await liveSourceOf(el);
      chooseFiles(sourcePicker(source), new File(["encrypted"], "prepared.waitron-config"));
      await typeSourcePassphrase(source, "the-first-passphrase");
      sourceImport(source).click();
      await flush(el);
      await change(source);
      await source.updateComplete;
      answer.reject({ code, params: {}, status: 422 });
      await flush(el);
      await source.updateComplete;
      expect(sourcePicker(source).invalid).toBe(false);
      expect(sourcePicker(source).error).toBe("");
      expect(sourcePassphrase(source).error).toBe("");
      expect(await bottomOf(source)).toBe("");
      expect(sourceImport(source).hasAttribute("disabled")).toBe(false);
    },
  );

  const UNREADABLE_EN =
    "This file isn't a configuration export that Waitron can read. Choose the file you saved with Download configuration export.";

  it("keeps an unreadable export's refusal cleared by a new file when the language changes", async () => {
    const before = currentLocale();
    try {
      setLocale("en-GB");
      const el = await mountSetupApp(
        stubApi({
          stageConfiguration: vi
            .fn()
            .mockRejectedValue({ code: "setup.configuration_unreadable", params: {}, status: 422 }),
        }),
      );
      const source = await liveSourceOf(el);
      chooseFiles(sourcePicker(source), new File(["encrypted"], "prepared.waitron-config"));
      await typeSourcePassphrase(source, "the-first-passphrase");
      sourceImport(source).click();
      await flush(el);
      await source.updateComplete;
      expect(sourcePicker(source).error).toBe(UNREADABLE_EN);
      chooseFiles(sourcePicker(source), new File(["other"], "other.waitron-config"));
      await source.updateComplete;
      expect(sourcePicker(source).error).toBe("");
      setLocale("es-ES");
      await flush(el);
      await source.updateComplete;
      expect(sourcePicker(source).error).toBe("");
      expect(sourcePicker(source).invalid).toBe(false);
      expect(await bottomOf(source)).toBe("");
    } finally {
      setLocale(before);
    }
  });

  it("shows the same unreadable-export refusal again when the same file is refused again", async () => {
    const stageConfiguration = vi
      .fn()
      .mockRejectedValue({ code: "setup.configuration_unreadable", params: {}, status: 422 });
    const el = await mountSetupApp(stubApi({ stageConfiguration }));
    const source = await liveSourceOf(el);
    chooseFiles(sourcePicker(source), new File(["encrypted"], "prepared.waitron-config"));
    await typeSourcePassphrase(source, "the-first-passphrase");
    for (const attempt of [1, 2]) {
      sourceImport(source).click();
      await flush(el);
      await source.updateComplete;
      expect(stageConfiguration).toHaveBeenCalledTimes(attempt);
      expect(sourcePicker(source).error).toBe(UNREADABLE_EN);
      expect(sourcePicker(source).invalid).toBe(true);
      expect(await bottomOf(source)).toBe("");
      expect(sourceImport(source).hasAttribute("disabled")).toBe(false);
    }
  });

  it.each([
    ["the box gives no cause", { code: "server.internal", status: 500 }],
    ["the request drops", new TypeError("Failed to fetch")],
  ])("uses the standard import refusal when %s", async (_case, failure) => {
    const el = await mountSetupApp(
      stubApi({ stageConfiguration: vi.fn().mockRejectedValue(failure) }),
    );
    configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
    await flush(el);
    expect(await bottomOf(await screenHost(el, "live-source"))).toBe(
      "Request unsuccessful, please try again.",
    );
    expect(readDraft(el).configurationImport).toBeUndefined();
  });

  const refusedWith = async (locale: string, refusal: { code: string; params: unknown }) => {
    const el = await mountSetupApp(
      stubApi({
        stageConfiguration: vi.fn().mockRejectedValue({ ...refusal, status: 400 }),
      }),
    );
    setLocale(locale);
    configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
    await flush(el);
    expect(readDraft(el).configurationImport).toBeUndefined();
    expect(el.shadowRoot!.querySelector("[data-test=screen-configuration-preview]")).toBeNull();
    return bottomOf(await screenHost(el, "live-source"));
  };

  it("explains overlapping contracts in a configuration export", async () => {
    expect(
      await refusedWith("en-GB", {
        code: "contract.overlaps",
        params: { startDate: "2025-01-01", endDate: "2026-01-01" },
      }),
    ).toBe(
      "This configuration export wasn't imported, because one person has two contracts with overlapping dates. Correct the dates on the original box, then download a new configuration export.",
    );
  });

  it.each([
    [
      "en-GB",
      "This configuration export wasn't imported, because it assigns tables to a counter. Move those tables on the original box, then download a new configuration export.",
    ],
    ["es-ES", setupEs["shell.configuration.counter_tables"]],
  ] as const)(
    "explains why an export assigning tables to a counter was refused (%s)",
    async (locale, sentence) => {
      try {
        expect(
          await refusedWith(locale, {
            code: "setup.request_invalid",
            params: { field: "floor_plan_tables.counter_zone" },
          }),
        ).toBe(sentence);
      } finally {
        setLocale("en-GB");
      }
    },
  );

  const PARTS_DIFFER_EN =
    "This box and the box that created the export have different parts of Waitron installed. Choose a compatible export.";
  const PARTS_DIFFER_ES = setupEs["shell.configuration.parts_differ"];

  it.each([
    ["en-GB", { exportOnly: ["fiscal-verifactu"], serverOnly: ["fiscal-none"] }, PARTS_DIFFER_EN],
    ["es-ES", { exportOnly: ["fiscal-verifactu"], serverOnly: ["fiscal-none"] }, PARTS_DIFFER_ES],
    ["en-GB", { exportOnly: ["bookings"], serverOnly: [] }, PARTS_DIFFER_EN],
    ["en-GB", { exportOnly: [], serverOnly: ["fiscal-verifactu"] }, PARTS_DIFFER_EN],
    ["en-GB", { exportOnly: ["fiscal-none"], serverOnly: ["fiscal-verifactu"] }, PARTS_DIFFER_EN],
    ["en-GB", { exportOnly: "fiscal-verifactu" }, PARTS_DIFFER_EN],
    ["en-GB", undefined, PARTS_DIFFER_EN],
    ["es-ES", { exportOnly: ["payments"], serverOnly: ["bookings"] }, PARTS_DIFFER_ES],
  ] as const)(
    "explains incompatible parts, whatever the lists name (%s, %j)",
    async (locale, params, sentence) => {
      try {
        expect(
          await refusedWith(locale, { code: "setup.configuration_parts_differ", params }),
        ).toBe(sentence);
      } finally {
        setLocale("en-GB");
      }
    },
  );

  it.each([
    [
      "en-GB",
      "This export comes from a newer version of Waitron. Update the software on this box then load the export again.",
    ],
    ["es-ES", setupEs["shell.configuration.newer"]],
  ] as const)("explains an export from newer software (%s)", async (locale, sentence) => {
    try {
      const el = await mountSetupApp(
        stubApi({
          stageConfiguration: vi
            .fn()
            .mockRejectedValue({ code: "setup.configuration_newer", params: {}, status: 400 }),
        }),
      );
      setLocale(locale);
      configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
      await flush(el);
      expect(await bottomOf(await screenHost(el, "live-source"))).toBe(sentence);
      expect(readDraft(el).configurationImport).toBeUndefined();
      expect(el.shadowRoot!.querySelector("[data-test=screen-configuration-preview]")).toBeNull();
    } finally {
      setLocale("en-GB");
    }
  });

  it.each([
    [
      "en-GB",
      "This configuration export uses an older format that this box can't import. Update Waitron on the original box, then download a new configuration export.",
    ],
    ["es-ES", setupEs["shell.configuration.outdated"]],
  ] as const)("explains the retired configuration format (%s)", async (locale, sentence) => {
    try {
      const el = await mountSetupApp(
        stubApi({
          stageConfiguration: vi
            .fn()
            .mockRejectedValue({ code: "setup.configuration_outdated", params: {}, status: 400 }),
        }),
      );
      setLocale(locale);
      configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
      await flush(el);
      expect(await bottomOf(await screenHost(el, "live-source"))).toBe(sentence);
      expect(readDraft(el).configurationImport).toBeUndefined();
      expect(el.shadowRoot!.querySelector("[data-test=screen-configuration-preview]")).toBeNull();
    } finally {
      setLocale("en-GB");
    }
  });

  it.each([
    [
      "artifact",
      "This box didn't accept this configuration export. Choose the file again, or download a new configuration export from the original box.",
    ],
    [
      "floor_zones.active",
      "This configuration export wasn't imported, because it contains a deleted service zone. Correct this on the original box, then download a new configuration export.",
    ],
    [
      "modules",
      "This configuration export wasn't imported, because this box didn't accept what it contains. Download a new configuration export from the original box, then try again.",
    ],
    [
      12,
      "This configuration export wasn't imported, because this box didn't accept what it contains. Download a new configuration export from the original box, then try again.",
    ],
    [
      undefined,
      "This configuration export wasn't imported, because this box didn't accept what it contains. Download a new configuration export from the original box, then try again.",
    ],
  ])("explains a refused configuration import request (%s)", async (field, message) => {
    const el = await mountSetupApp(
      stubApi({
        stageConfiguration: vi
          .fn()
          .mockRejectedValue({ code: "setup.request_invalid", params: { field }, status: 400 }),
      }),
    );
    configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
    await flush(el);
    expect(await bottomOf(await screenHost(el, "live-source"))).toBe(message);
  });

  it.each([
    ["en-GB", "privacyNoticeUrl", "web_address", "shell.configuration.privacy_notice_url_invalid"],
    ["en-GB", "privacyNoticeUrl", "length", "shell.configuration.privacy_notice_url_too_long"],
    ["en-GB", "privacyEmail", "email", "shell.configuration.privacy_email_invalid"],
    ["en-GB", "privacyEmail", "length", "shell.configuration.privacy_email_too_long"],
    ["en-GB", "privacyEmail", undefined, "shell.configuration.privacy_email_invalid"],
    ["es-ES", "privacyNoticeUrl", "web_address", "shell.configuration.privacy_notice_url_invalid"],
    ["es-ES", "privacyNoticeUrl", "length", "shell.configuration.privacy_notice_url_too_long"],
    ["es-ES", "privacyEmail", "email", "shell.configuration.privacy_email_invalid"],
    ["es-ES", "privacyEmail", "length", "shell.configuration.privacy_email_too_long"],
  ] as const)(
    "explains a refused privacy contact in a configuration export (%s, %s, %s)",
    async (locale, field, reason, key) => {
      try {
        const el = await mountSetupApp(
          stubApi({
            stageConfiguration: vi.fn().mockRejectedValue({
              code: "venue.detail_invalid",
              params: { field, reason },
              status: 400,
            }),
          }),
        );
        setLocale(locale);
        configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
        await flush(el);
        expect(await bottomOf(await screenHost(el, "live-source"))).toBe(
          (locale === "es-ES" ? shellEs : shellEn)[key],
        );
        expect(readDraft(el).configurationImport).toBeUndefined();
        expect(el.shadowRoot!.querySelector("[data-test=screen-configuration-preview]")).toBeNull();
      } finally {
        setLocale("en-GB");
      }
    },
  );

  it.each([
    [
      "en-GB",
      "category.name_taken",
      "This configuration export wasn't imported, because it has two categories named “Bebidas” in the same place. Rename one on the original box, then download a new configuration export.",
    ],
    [
      "en-GB",
      "product.name_taken",
      "This configuration export wasn't imported, because it has two active products or variants named “Bebidas”. Rename one on the original box, then download a new configuration export.",
    ],
    [
      "es-ES",
      "category.name_taken",
      setupEs["shell.configuration.category_name_taken"].replace("{name}", "Bebidas"),
    ],
    [
      "es-ES",
      "product.name_taken",
      setupEs["shell.configuration.product_name_taken"].replace("{name}", "Bebidas"),
    ],
  ] as const)(
    "names the duplicate when setup refuses a configuration export for it (%s, %s)",
    async (locale, code, sentence) => {
      try {
        const el = await mountSetupApp(
          stubApi({
            stageConfiguration: vi
              .fn()
              .mockRejectedValue({ code, params: { field: "name", name: "Bebidas" }, status: 409 }),
          }),
        );
        setLocale(locale);
        configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
        await flush(el);
        expect(await bottomOf(await screenHost(el, "live-source"))).toBe(sentence);
        expect(readDraft(el).configurationImport).toBeUndefined();
      } finally {
        setLocale("en-GB");
      }
    },
  );

  it.each([
    [
      "backup.artifact_invalid",
      422,
      "This file isn't a configuration export that Waitron can read. Choose the file you saved with Download configuration export.",
    ],
    [
      "backup.archive_invalid",
      422,
      "This file isn't a configuration export that Waitron can read. Choose the file you saved with Download configuration export.",
    ],
    [
      "image.invalid_metadata",
      400,
      "This configuration export wasn't imported, because Waitron doesn't accept the details of one of its images. Replace that image on the original box, then download a new configuration export.",
    ],
    [
      "content.language_invalid",
      400,
      "This configuration export wasn't imported, because Waitron doesn't accept one of its language settings. Correct it on the original box, then download a new configuration export.",
    ],
    [
      "content.languages_invalid",
      400,
      "This configuration export wasn't imported, because Waitron doesn't accept one of its language settings. Correct it on the original box, then download a new configuration export.",
    ],
    [
      "venue.detail_invalid",
      400,
      "This configuration export wasn't imported, because Waitron doesn't accept some of its venue details. Correct them on the original box, then download a new configuration export.",
    ],
    [
      "setup.not_ready",
      503,
      "This box isn't ready for this step yet. Wait a minute, then try again.",
    ],
    [
      "setup.already_provisioning",
      409,
      "This box is busy with another setup step, so this request wasn't carried out. Wait for that step to finish, then reload this page.",
    ],
    ["storage.disk_full", 507, "The box's disk is full."],
    [
      "restore.archive_resource_limit",
      507,
      "This configuration export wasn't imported, because it's too large for this box.",
    ],
  ] as const)(
    "explains why Setup refused the configuration import (%s, %i)",
    async (code, status, message) => {
      const el = await mountSetupApp(
        stubApi({
          stageConfiguration: vi.fn().mockRejectedValue({ code, params: {}, status }),
        }),
      );
      configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
      await flush(el);
      expect(await bottomOf(await screenHost(el, "live-source"))).toBe(message);
      expect(readDraft(el).configurationImport).toBeUndefined();
    },
  );

  it.each([
    [{ zoneId: "z-1" }],
    [{ zoneId: "z-1", zoneName: "Terraza", departmentName: "Comedor" }],
    [{ zoneId: "z-1", zoneName: "Terraza", departmentName: "Comedor", row: "category" }],
    [
      {
        zoneId: "z-1",
        zoneName: "Terraza",
        departmentName: "Comedor",
        row: "other",
        name: "Bebidas",
      },
    ],
    [{ zoneId: "z-1", zoneName: "Terraza", row: "all" }],
    [{ zoneId: "z-1", departmentName: "Comedor", row: "all" }],
    [{ zoneId: "z-1", zoneName: "", departmentName: "Comedor", row: "all" }],
    [{ zoneId: "z-1", zoneName: "Terraza", departmentName: "", row: "all" }],
    [{ zoneId: "z-1", zoneName: "Terraza", departmentName: "Comedor", row: "product", name: "" }],
  ])("reports the deleted department behind a refused routing choice (%o)", async (params) => {
    const el = await mountSetupApp(
      stubApi({
        stageConfiguration: vi
          .fn()
          .mockRejectedValue({ code: "service_zone.not_found", params, status: 400 }),
      }),
    );
    configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
    await flush(el);
    expect(await bottomOf(await screenHost(el, "live-source"))).toBe(
      "This configuration export wasn't imported, because it refers to a deleted department or service zone. Correct this on the original box, then download a new configuration export.",
    );
  });

  it("reports duplicate names even when the box did not provide the name", async () => {
    const el = await mountSetupApp(
      stubApi({
        stageConfiguration: vi
          .fn()
          .mockRejectedValue({ code: "product.name_taken", params: {}, status: 409 }),
      }),
    );
    configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
    await flush(el);
    expect(await bottomOf(await screenHost(el, "live-source"))).toBe(
      "This configuration export wasn't imported, because it contains duplicate names. Rename them on the original box, then download a new configuration export.",
    );
  });
});

describe("restore from my bucket", () => {
  const VENUE = { legalName: "Waitron SL", taxId: "89890001K", venueName: "Local" };

  async function refusedWith(error: unknown): Promise<SetupRestoreBucketScreen> {
    const el = await mountSetupApp(
      stubApi({ restoreFromBucket: vi.fn().mockRejectedValue(error) }),
    );
    bucketRequest(el);
    await flush(el);
    await flush(el);
    return (await screenHost(el, "restore-bucket")) as SetupRestoreBucketScreen;
  }

  it("stages a bucket rebuild and shows the rebuild outcome", async () => {
    const restoreFromBucket = vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true });
    const el = await mountSetupApp(stubApi({ restoreFromBucket }));
    bucketRequest(el);
    await flush(el);
    await flush(el);
    expect(restoreFromBucket).toHaveBeenCalledWith({
      ...REVIEWED_BUCKET,
      oldBoxGone: false,
      venueConfirmed: null,
      ...REVIEWED_CREDENTIALS,
    });
    const done = (await screenHost(el, "done")) as SetupDoneScreen;
    expect(done.restored).toBe("bucket");
  });

  it("shows the provisioning screen while the rebuild is staged, with no earlier failure on it", async () => {
    const pending = deferred();
    const el = await mountSetupApp(
      stubApi({
        provision: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        restoreFromBucket: vi.fn().mockReturnValue(pending.promise),
      }),
    );
    provisionRequest(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).not.toBeNull();
    bucketRequest(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).toBeNull();
    pending.resolve({ restoreStaged: true, restarting: true });
  });

  it("returns to the bucket screen asking about the old server when it looks alive", async () => {
    const screen = await refusedWith({
      code: "restore.stream_source_live",
      params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
      status: 409,
    });
    expect(screen.liveSince).toBe("2026-09-23T11:58:00.000Z");
    expect(screen.liveUnknown).toBe(false);
    expect(screen.errorMessage).toBeUndefined();
  });

  it("returns the request it sent, so the owner's entries are kept", async () => {
    const restoreFromBucket = vi.fn().mockRejectedValue({
      code: "restore.stream_source_live",
      params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
      status: 409,
    });
    const el = await mountSetupApp(stubApi({ restoreFromBucket }));
    bucketRequest(el, { oldBoxGone: true });
    await flush(el);
    await flush(el);
    const screen = (await screenHost(el, "restore-bucket")) as SetupRestoreBucketScreen;
    expect(screen.request).toEqual({
      ...REVIEWED_BUCKET,
      oldBoxGone: true,
      venueConfirmed: null,
    });
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
    await screen.updateComplete;
    expect(screen.shadowRoot!.querySelector<HTMLInputElement>("[data-test=prefix]")!.value).toBe(
      REVIEWED_BUCKET.bucket.prefix,
    );
  });

  it.each([[{ reason: "clock" }], [{ reason: "bucket" }]])(
    "asks the old-box question when whether the old server is writing could not be checked (%o)",
    async (params) => {
      const screen = await refusedWith({
        code: "restore.stream_source_unchecked",
        params,
        status: 409,
      });
      expect(screen.liveUnknown).toBe(true);
      expect(screen.liveSince).toBeUndefined();
    },
  );

  it("still asks the old-box question when the server gave no time the old server last wrote", async () => {
    const screen = await refusedWith({
      code: "restore.stream_source_live",
      params: {},
      status: 409,
    });
    expect(screen.liveUnknown).toBe(true);
  });

  // A refusal about a field the screen shows is told under that field.
  const FIELD_OF_BUCKET_REFUSAL: Record<string, string | undefined> = {
    "setup.request_invalid": "prefix",
  };
  it.each([
    [
      "restore.stream_pointer_missing",
      undefined,
      "No backup was found in this backup location. Check the location's details, then try again.",
    ],
    ["restore.manifest_invalid", undefined, shellEn["shell.restore.manifest_invalid"]],
    ["box_host.unavailable", undefined, shellEn["shell.disk_master_key.unavailable"]],
    [
      "restore.stream_pointer_unverified",
      { reason: "key_or_access" },
      shellEn["shell.bucket.key_or_access"],
    ],
    [
      "restore.stream_pointer_unverified",
      undefined,
      "This box couldn't verify this backup's signature, so nothing was restored. Choose another backup.",
    ],
    [
      "restore.stream_pointer_unverified",
      { reason: "signature" },
      "This box couldn't verify this backup's signature, so nothing was restored. Choose another backup.",
    ],
    [
      "backup.stream_pointer_invalid",
      { reason: "shape" },
      "The file that identifies the newest backup in this backup location is damaged, so nothing was restored. Choose another backup.",
    ],
    [
      "restore.stream_integrity_failed",
      undefined,
      "This backup didn't pass its checks after downloading, so nothing was restored. Try again, or choose another backup.",
    ],
    [
      "restore.stream_state_missing",
      { nodeId: "n1" },
      "This backup doesn't include the old box's encrypted settings, so it can't be restored. Choose another backup.",
    ],
    [
      "restore.identity_unknown",
      { nodeId: "n1" },
      "This backup doesn't say which business it belongs to, so nothing was restored. Choose another backup.",
    ],
    [
      "recovery.passphrase_invalid",
      undefined,
      "This live backup couldn't be opened: it's damaged, or this isn't its master key. Check the master key, then try again.",
    ],
    [
      "backup.artifact_invalid",
      { reason: "magic" },
      "This live backup couldn't be opened: it's damaged, or this isn't its master key. Check the master key, then try again.",
    ],
    [
      "backup.archive_invalid",
      { reason: "magic" },
      "This live backup couldn't be opened: it's damaged, or this isn't its master key. Check the master key, then try again.",
    ],
    [
      "backup.archive_key_invalid",
      { input: "backup_key" },
      "This live backup couldn't be opened: it's damaged, or this isn't its master key. Check the master key, then try again.",
    ],
    [
      "backup.stream_restore_failed",
      { exitCode: 1, diskFull: false },
      "This box couldn't get this backup from the backup location. Check that this box is connected to the internet, then try again.",
    ],
    [
      "backup.stream_request_failed",
      { operation: "get", key: "k", status: 403, name: "AccessDenied" },
      "This box didn't get a usable reply from the backup location. Check the location's details and keys, and that this box is connected to the internet, then try again.",
    ],
    [
      "provisioning.database_ahead",
      undefined,
      "This version of Waitron can't restore this backup from your backup location. Install the latest version of Waitron on this box and try again, or choose another backup.",
    ],
    [
      "restore.schema_too_new",
      { module: "core", backup: 9, target: 8 },
      "This version of Waitron can't restore this backup from your backup location. Install the latest version of Waitron on this box and try again, or choose another backup.",
    ],
    [
      "setup.already_provisioning",
      undefined,
      "This box is busy with another setup step, so this request wasn't carried out. Wait for that step to finish, then try again.",
    ],
    [
      "setup.not_ready",
      undefined,
      "This box isn't ready for this step yet. Wait a minute, then try again.",
    ],
    [
      "setup.operation_conflict",
      undefined,
      "This box can't use the setup it has saved. Reload this page.",
    ],
    [
      "setup.request_invalid",
      { field: "prefix" },
      "This box didn't accept these backup location details. Check every field, then try again.",
    ],
    [
      "restore.hook_failed",
      { module: "fiscal", code: "x.y" },
      "This backup wasn't restored (restore.hook_failed). If an earlier restore is still saved on this box, it will run the next time the box starts.",
    ],
    [
      "restore.administrator_password_missing",
      {},
      "This backup has no active administrator with a password, so nobody could sign in after restoring it. Choose another backup.",
    ],
  ])("explains %s (%o) and stays on the bucket screen", async (code, params, message) => {
    const screen = await refusedWith({ code, params, status: 400 });
    expect(screen.errorMessage).toBe(message);
    const field = FIELD_OF_BUCKET_REFUSAL[code];
    if (field === undefined) {
      expect(await bottomOf(screen)).toBe(message);
    } else {
      expect(messageUnder(screen, field)).toBe(message);
      expect(await bottomOf(screen)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
      const button = screen.shadowRoot!.querySelector(
        field === "prefix" ? "[data-test=find]" : "[data-test=review]",
      ) as HTMLElement & {
        disabled: boolean;
      };
      expect(button.disabled).toBe(false);
    }
  });

  it("explains a bucket copy that changed after review in Spanish", async () => {
    const previous = currentLocale();
    try {
      const el = await mountSetupApp(
        stubApi({
          restoreFromBucket: vi.fn().mockRejectedValue({
            code: "restore.copy_changed",
            status: 409,
          }),
        }),
      );
      setLocale("es-ES");
      bucketRequest(el);
      await flush(el);
      await flush(el);
      const screen = (await screenHost(el, "restore-bucket")) as SetupRestoreBucketScreen;
      expect(screen.errorMessage).toBe(setupEs["shell.remote.copy_changed"]);
    } finally {
      setLocale(previous);
    }
  });

  const answered = { liveSince: "2026-09-23T11:58:00.000Z", liveUnknown: false };
  const OLD_BOX_REFUSED = {
    code: "setup.request_invalid",
    params: { field: "oldBoxGone" },
    status: 400,
  };
  async function oldBoxAnswerRefused() {
    const el = await mountSetupApp(
      stubApi({ restoreFromBucket: vi.fn().mockRejectedValue(OLD_BOX_REFUSED) }),
    );
    bucketRequest(el, { oldBoxGone: true }, answered);
    await flush(el);
    await flush(el);
    const screen = (await screenHost(el, "restore-bucket")) as SetupRestoreBucketScreen;
    await screen.updateComplete;
    return screen;
  }

  it("explains a refused Main answer above Review and clears it on a new press", async () => {
    const screen = await oldBoxAnswerRefused();
    expect(await bottomOf(screen)).toBe(
      "This box didn't accept your answer about the old box, so nothing was restored. Answer that question again.",
    );
    expect(screen.shadowRoot!.querySelector("[aria-invalid=true]")).toBeNull();
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
    await screen.updateComplete;
    expect(await bottomOf(screen)).not.toBe(
      "This box didn't accept your answer about the old box, so nothing was restored. Answer that question again.",
    );
  });

  it.each([
    [
      "oldBoxGone",
      "This box didn't accept your answer about the old box, so nothing was restored. Answer that question again.",
    ],
    // The location page shows no field for the tax number it sends.
    ["venueConfirmed", "This box didn't accept these details. Check them, then try again."],
  ])(
    "explains the refused %s answer above Review backup when no tick box is there for it",
    async (field, message) => {
      const screen = await refusedWith({
        code: "setup.request_invalid",
        params: { field },
        status: 400,
      });
      expect(await bottomOf(screen)).toBe(message);
      expect(screen.shadowRoot!.querySelector("[aria-invalid=true]")).toBeNull();
      await expectBucketSharedFieldsUnmarked(screen);
    },
  );

  it("says the server rejected the details, naming no field, when its request check names none", async () => {
    const screen = await refusedWith({ code: "setup.request_invalid", params: {}, status: 400 });
    expect(await bottomOf(screen)).toBe(
      "This box didn't accept these details. Check them, then try again.",
    );
    expect(screen.shadowRoot!.querySelector("[aria-invalid=true]")).toBeNull();
    await expectBucketSharedFieldsUnmarked(screen);
  });

  it("shows the live restore space refusal above the buttons", async () => {
    const screen = await refusedWith({ code: "restore.archive_resource_limit", status: 507 });
    expect(await bottomOf(screen)).toBe(
      "The box does not have enough free space to restore this backup, or could not measure its free space.",
    );
  });

  // Review Focus 5, the wizard's half.
  it("says the disk filled during the download", async () => {
    const screen = await refusedWith({ code: "restore.stream_disk_full", status: 507 });
    expect(screen.errorMessage).toBe(
      "This box's disk filled while the copy was downloading. Nothing on this box was changed.",
    );
  });

  it("reports a failed restore and the earlier choice when nothing answered", async () => {
    const screen = await refusedWith(new TypeError("Failed to fetch"));
    expect(screen.errorMessage).toBe(
      "This box didn't confirm that it restored this backup. Try again. If an earlier restore is still saved on this box, it will run the next time the box starts.",
    );
  });

  it("does not stay on the provisioning screen when the rejection carries nothing", async () => {
    const screen = await refusedWith(undefined);
    expect(screen.errorMessage).toBe(
      "This box didn't confirm that it restored this backup. Try again. If an earlier restore is still saved on this box, it will run the next time the box starts.",
    );
  });

  it("forgets the bucket credentials once the rebuild is staged", async () => {
    const restoreFromBucket = vi
      .fn()
      .mockRejectedValueOnce({ code: "restore.stream_disk_full", status: 507 })
      .mockResolvedValueOnce({ restoreStaged: true, restarting: true });
    const el = await mountSetupApp(stubApi({ restoreFromBucket }));
    bucketRequest(el);
    await flush(el);
    expect(readState(el, ["bucketRequest"]).bucketRequest).not.toBeUndefined();
    bucketRequest(el);
    await flush(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
    expect(readState(el, ["bucketRequest"])).toEqual({ bucketRequest: undefined });
  });

  // An answer the server asked for belongs to the kit it checked; another copy is another copy.
  it("drops the old-server time it held for another copy, and for an answer given before Review", async () => {
    const live = {
      code: "restore.stream_source_live",
      params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
      status: 409,
    };
    const full = { code: "restore.stream_disk_full", status: 507 };
    const restoreFromBucket = vi
      .fn()
      .mockRejectedValueOnce(live)
      .mockRejectedValueOnce(full)
      .mockRejectedValueOnce(full)
      .mockRejectedValueOnce(live)
      .mockRejectedValueOnce(full)
      .mockRejectedValueOnce(live)
      .mockRejectedValueOnce(live);
    const el = await mountSetupApp(stubApi({ restoreFromBucket }));
    const asked = async () => {
      await flush(el);
      const screen = (await screenHost(el, "restore-bucket")) as SetupRestoreBucketScreen;
      return {
        liveSince: screen.liveSince,
        liveUnknown: screen.liveUnknown,
        answered: screen.answered,
      };
    };
    const none = { liveSince: undefined, liveUnknown: false, answered: undefined };
    const since = { ...none, liveSince: "2026-09-23T11:58:00.000Z" };
    bucketRequest(el, { selectedSourceId: "first" });
    expect(await asked()).toEqual(since);
    // Same copy: the question is kept, so the check page asks it again.
    bucketRequest(el, { selectedSourceId: "first", oldBoxGone: true });
    expect(await asked()).toEqual(since);
    bucketRequest(el, { selectedSourceId: "second" });
    expect(await asked()).toEqual(none);
    bucketRequest(el, { selectedSourceId: "second" });
    expect(await asked()).toEqual(since);
    bucketRequest(el, { selectedSourceId: "second", oldBoxGone: true }, answered);
    expect(await asked()).toEqual({ ...none, answered });
    bucketRequest(el, { selectedSourceId: "second", oldBoxGone: true }, answered);
    expect(await asked()).toEqual(since);
    expect(restoreFromBucket.mock.calls.map(([body]) => body.oldBoxGone)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
  });

  it.each([
    [
      [
        {
          code: "restore.stream_source_live",
          params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
        },
        { code: "restore.stream_source_unchecked", params: { reason: "clock" } },
      ],
      { liveSince: undefined, liveUnknown: true },
    ],
    [
      [
        { code: "restore.stream_source_unchecked", params: { reason: "clock" } },
        {
          code: "restore.stream_source_live",
          params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
        },
      ],
      { liveSince: "2026-09-23T11:58:00.000Z", liveUnknown: false },
    ],
  ])("shows only the latest old-server refusal (%o)", async ([first, second], expected) => {
    const restoreFromBucket = vi.fn().mockRejectedValueOnce(first).mockRejectedValueOnce(second);
    const el = await mountSetupApp(stubApi({ restoreFromBucket }));
    bucketRequest(el);
    await flush(el);
    bucketRequest(el);
    await flush(el);
    const screen = (await screenHost(el, "restore-bucket")) as SetupRestoreBucketScreen;
    expect({ liveSince: screen.liveSince, liveUnknown: screen.liveUnknown }).toEqual(expected);
  });

  it("forgets the refusal and the request once the owner leaves the screen", async () => {
    const restoreFromBucket = vi.fn().mockRejectedValue({
      code: "restore.stream_venue_unconfirmed",
      params: VENUE,
      status: 409,
    });
    const el = await mountSetupApp(stubApi({ restoreFromBucket }));
    bucketRequest(el, {}, answered);
    await flush(el);
    await flush(el);
    goto(el, "role");
    await flush(el);
    const warning = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
      "wt-unsaved-changes",
    )!;
    expect(warning.open).toBe(true);
    expect(el.shadowRoot!.querySelector("setup-restore-bucket-screen")).not.toBeNull();
    warning.dispatchEvent(
      new CustomEvent("wt-unsaved-choice", {
        detail: { decision: "discard" },
        bubbles: true,
        composed: true,
      }),
    );
    await vi.waitFor(() => expect((el as unknown as { screen: Screen }).screen).toBe("role"));
    goto(el, "restore-bucket");
    await flush(el);
    const screen = (await screenHost(el, "restore-bucket")) as SetupRestoreBucketScreen;
    expect({
      answered: screen.answered,
      errorMessage: screen.errorMessage,
      request: screen.request,
    }).toEqual({ answered: undefined, errorMessage: undefined, request: undefined });
  });
});

/**
 * The shell on the backup file's page with a file and master key entered; its recovery requests
 * answer as `fakeFileRestoreApi`'s box does, and `restore` answers the send.
 */
async function fileRestoreApp(restore: ReturnType<typeof vi.fn>, masterKey = MASTER_KEY) {
  const box = fakeFileRestoreApi();
  const el = await mountSetupApp(
    stubApi({
      restore,
      previewRestore: box.previewRestore,
      stageRecovery: box.stageRecovery,
      checkRecoverySource: box.checkRecoverySource,
      prepareRecovery: box.prepareRecovery,
      discardStagedRecovery: box.discardStagedRecovery,
      listRestoreDrives: fakeDriveList(DRIVE_BACKUP),
    }),
  );
  goto(el, "restore");
  await flush(el);
  const form = (await screenHost(el, "restore")) as SetupRestoreScreen;
  chooseDriveFile(form, driveChoice(DRIVE_BACKUP));
  await typeMasterKey(form, masterKey);
  await form.updateComplete;
  return { el, form, ...box };
}

/** The check page of the backup file's page the shell shows now, once drawn. */
function fileCheckPage(el: SetupApp): LitElement | null {
  return (
    el
      .shadowRoot!.querySelector("[data-test=screen-restore]")
      ?.shadowRoot!.querySelector("setup-recovery-copy")
      ?.shadowRoot!.querySelector<LitElement>("setup-restore-check") ?? null
  );
}

/** Waits for the check page a refused send returns to: a new restore screen's, once drawn. */
async function returnedCheckPage(el: SetupApp, before: HTMLElement): Promise<LitElement> {
  await vi.waitFor(() => {
    expect(el.shadowRoot!.querySelector("[data-test=screen-restore]")).not.toBe(before);
    expect(fileCheckPage(el)).not.toBeNull();
  });
  const check = fileCheckPage(el)!;
  await check.updateComplete;
  return check;
}

describe("restoring a backup file whose old server may still be running", () => {
  const backup = {
    file: driveChoice(DRIVE_BACKUP),
    masterKey: "k",
  };

  it("at a phone's height shows the write time and both choices above Back before Restore is available", async () => {
    const previous = [innerWidth, innerHeight];
    try {
      await page.viewport(390, 844);
      const restore = vi.fn().mockRejectedValueOnce({
        code: "restore.stream_source_live",
        params: { lastChangeAt: new Date(2026, 11, 12, 20, 14).toISOString() },
        status: 409,
      });
      const { el, form } = await fileRestoreApp(restore);
      await confirmCheckPage(form);
      const screen = await returnedCheckPage(el, form);
      const root = screen.shadowRoot!;
      await vi.waitFor(() =>
        expect(root.activeElement).toBe(root.querySelector("[data-test=successor-heading]")),
      );
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const heading = root.querySelector<HTMLElement>("[data-test=successor-heading]")!;
      expect(root.activeElement).toBe(heading);
      const actions = root.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
        "wt-form-actions",
      )!;
      await actions.updateComplete;
      const row = actions.getBoundingClientRect();
      expect(actions.shadowRoot!.querySelector("[data-error]")).toBeNull();
      const reason = root.querySelector("[data-test=old-box-reason]")!.getBoundingClientRect();
      const block = root.querySelector("[data-test=main]")!.getBoundingClientRect();
      expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
      expect(reason.top).toBeGreaterThanOrEqual(heading.getBoundingClientRect().bottom);
      expect(reason.bottom).toBeLessThanOrEqual(row.top);
      expect(block.bottom).toBeLessThanOrEqual(row.top);
      expect(row.bottom).toBeLessThanOrEqual(innerHeight);

      expect(root.querySelector("[data-test=restore]")).toBeNull();
      expect(
        root.querySelector("[data-test=spare]")!.getBoundingClientRect().bottom,
      ).toBeLessThanOrEqual(row.top);
    } finally {
      await page.viewport(previous[0]!, previous[1]!);
    }
  });

  it.each([
    [
      {
        code: "restore.stream_source_live",
        params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
        status: 409,
      },
      { liveSince: "2026-09-23T11:58:00.000Z", liveUnknown: false },
    ],
    [
      { code: "restore.stream_source_unchecked", params: { reason: "bucket" }, status: 409 },
      { liveSince: undefined, liveUnknown: true },
    ],
  ])(
    "returns to the archive screen asking about the old server (%o)",
    async (refusal, expected) => {
      const restore = vi
        .fn()
        .mockRejectedValueOnce(refusal)
        .mockResolvedValueOnce({ restoreStaged: true, restarting: true });
      const el = await mountSetupApp(stubApi({ restore }));
      restoreRequest(el, backup);
      await flush(el);
      await flush(el);
      const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
      expect({ liveSince: screen.liveSince, liveUnknown: screen.liveUnknown }).toEqual(expected);
      expect(screen.errorMessage).toBeUndefined();
      expect(screen.request).toEqual({
        ...backup,
        selectedSourceId: REVIEWED_PREVIEW.sourceId,
        oldBoxGone: false,
      });
      // A fresh check can succeed without using the answer.
      restoreRequest(el, { ...backup, oldBoxGone: true });
      await flush(el);
      await flush(el);
      expect(restore).toHaveBeenLastCalledWith(
        backup.file,
        "k",
        REVIEWED_PREVIEW.sourceId,
        false,
        REVIEWED_CREDENTIALS,
      );
      expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
    },
  );

  it.each([
    [
      "recovery.passphrase_invalid",
      {},
      "file",
      "This box didn't accept this backup file. Choose the file again, or choose another one.",
    ],
    [
      "restore.drive_file_unreadable",
      {},
      "file",
      "This box couldn't read this backup file. Check that the USB drive is still plugged into the box, then choose the file again.",
    ],
    [
      "setup.request_invalid",
      { field: "file" },
      "file",
      "This box didn't accept this backup file. Choose the file again, or choose another one.",
    ],
    [
      "setup.request_invalid",
      { field: "masterKey" },
      "masterKey",
      "This box didn't accept this master key. Check it, then try again.",
    ],
    [
      "promotion.break_glass_invalid",
      { masterKeyId: "13b5f8e1798205df", keyNumber: 2, keyName: "2026-11-02 · QZJV" },
      "masterKey",
      "Wrong master key. The expected key is dated 2026-11-02 · QZJV.",
    ],
  ])(
    "returns the archive refusal %s %o under the %s field, leaving Review backup working",
    async (code, params, field, message) => {
      const el = await mountSetupApp(
        stubApi({ restore: vi.fn().mockRejectedValue({ code, params, status: 400 }) }),
      );
      restoreRequest(el, backup);
      await flush(el);
      const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
      expect(screen.invalidField).toBe(field);
      const id = field === "masterKey" ? "master-key" : field;
      expect(messageUnder(screen, id)).toBe(message);
      expect(await bottomOf(screen)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
      const button = screen.shadowRoot!.querySelector("[data-test=review]") as HTMLElement & {
        disabled: boolean;
      };
      expect(button.disabled).toBe(false);
    },
  );

  it("explains a backup file that changed after review above Restore, marking no field", async () => {
    const el = await mountSetupApp(
      stubApi({
        restore: vi
          .fn()
          .mockRejectedValue({ code: "restore.copy_changed", params: {}, status: 409 }),
      }),
    );
    restoreRequest(el, backup);
    await flush(el);
    const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
    expect(screen.invalidField).toBeUndefined();
    expect(await bottomOf(screen)).toBe(
      "This backup file isn't the one you reviewed, or it changed after you reviewed it, so nothing was restored. Check this backup's details again before you restore it.",
    );
  });

  it("shows a refused authorisation that names no key under the one master-key field when that key was the authorisation", async () => {
    const el = await mountSetupApp(
      stubApi({
        restore: vi
          .fn()
          .mockRejectedValue({ code: "promotion.break_glass_invalid", params: {}, status: 400 }),
      }),
    );
    restoreRequest(el, { ...backup, masterKey: REVIEWED_CREDENTIALS.nodeRecoverySecret });
    await flush(el);
    const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
    expect(screen.invalidField).toBe("masterKey");
    expect(messageUnder(screen, "master-key")).toBe(
      "This box didn't accept this master key. Check it, then try again.",
    );
  });

  it("sends a refusal naming the copy's current master key, with no key number, to a second key field, leaving the file's key field clear", async () => {
    const el = await mountSetupApp(
      stubApi({
        restore: vi.fn().mockRejectedValue({
          code: "promotion.break_glass_invalid",
          params: { keyName: "2026-11-02 · QZJV" },
          status: 400,
        }),
      }),
    );
    restoreRequest(el, { ...backup, masterKey: REVIEWED_CREDENTIALS.nodeRecoverySecret });
    await flush(el);
    const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
    expect(screen.invalidField).toBe("nodeRecoverySecret");
    expect(screen.errorMessage).toBe(
      "Wrong master key. The expected key is dated 2026-11-02 · QZJV.",
    );
    expect(messageUnder(screen, "master-key")).toBe("");
  });

  it("a backup file whose send is refused naming the copy's current master key returns to the check page asking for that key at once, and sends it as nodeRecoverySecret beside the file's key", async () => {
    const fileKey = MASTER_KEY;
    const copyKey = REVIEWED_CREDENTIALS.nodeRecoverySecret;
    const named = "Wrong master key. The expected key is dated 2026-11-02 · QZJV.";
    const namedRefusal = {
      code: "promotion.break_glass_invalid",
      params: { keyName: "2026-11-02 · QZJV" },
      status: 400,
    };
    const restore = vi
      .fn()
      .mockRejectedValueOnce(namedRefusal)
      .mockResolvedValueOnce({ restoreStaged: true, restarting: true });
    const { el, form } = await fileRestoreApp(restore, fileKey);
    await confirmCheckPage(form);
    await vi.waitFor(() => expect(restore).toHaveBeenCalledTimes(1));
    expect(restore.mock.calls[0]![4].nodeRecoverySecret).toBe(fileKey);
    const check = await returnedCheckPage(el, form);
    const root = check.shadowRoot!;
    expect(await bottomOf(check)).toBe("1 field is not valid.");
    expect(
      el
        .shadowRoot!.querySelector("[data-test=screen-restore]")!
        .shadowRoot!.querySelector("[data-test=master-key]"),
    ).toBeNull();
    const secondKey = root.querySelector<LitElement>("[data-test=other-key]")!;
    await secondKey.updateComplete;
    const secondField = secondKey.shadowRoot!.querySelector<LitElement & { error: string }>(
      '[name="master-key"]',
    )!;
    await secondField.updateComplete;
    expect(plain(secondField.error)).toBe(named);
    await typeMasterKey(check, copyKey);
    await check.updateComplete;
    root.querySelector<HTMLElement>("[data-test=restore]")!.click();
    await vi.waitFor(() => expect(restore).toHaveBeenCalledTimes(2));
    const [, masterKey, , , credentials] = restore.mock.calls[1]!;
    expect(masterKey).toBe(fileKey);
    expect(credentials).toMatchObject({
      nodeRecoverySecret: copyKey,
      recoveryContext: {
        selectedSourceId: RESTORABLE_PREVIEW.sourceId,
        oldBoxGone: true,
        soleRecovery: true,
      },
    });
    expect(credentials.nodeRecoverySecret).not.toBe(masterKey);
  });

  it.each([
    ["restore.schema_too_new", { module: "core", backup: 207, target: 1 }],
    ["provisioning.database_ahead", { set: "core", unknownMigrations: ["0123abcd"] }],
  ])("words a backup file from another version of Waitron (%s)", async (code, params) => {
    const el = await mountSetupApp(
      stubApi({ restore: vi.fn().mockRejectedValue({ code, params, status: 409 }) }),
    );
    restoreRequest(el, backup);
    await flush(el);
    const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
    expect(screen.invalidField).toBeUndefined();
    expect(await bottomOf(screen)).toBe(
      "This version of Waitron can't restore this backup file. Install the latest version of Waitron on this box and try again, or choose another backup.",
    );
  });

  it.each([
    [
      "en-GB",
      "This backup has no active administrator with a password, so nobody could sign in after restoring it. Choose another backup.",
    ],
    ["es-ES", t("shell.restore.administrator_password_missing", "es-ES")],
  ])("explains a backup with no administrator password in %s", async (locale, message) => {
    try {
      const el = await mountSetupApp(
        stubApi({
          restore: vi.fn().mockRejectedValue({
            code: "restore.administrator_password_missing",
            params: {},
            status: 400,
          }),
        }),
      );
      setLocale(locale!);
      restoreRequest(el, backup);
      await flush(el);
      const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
      expect(screen.invalidField).toBeUndefined();
      expect(await bottomOf(screen)).toBe(message);
    } finally {
      setLocale("en-GB");
    }
  });

  it("keeps an archive refusal of a field the form does not show, above Restore", async () => {
    const el = await mountSetupApp(
      stubApi({
        restore: vi
          .fn()
          .mockRejectedValue({ code: "setup.request_invalid", params: { field: "oldBoxGone" } }),
      }),
    );
    restoreRequest(el, backup);
    await flush(el);
    const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
    expect(screen.invalidField).toBeUndefined();
    expect(await bottomOf(screen)).toBe("Request unsuccessful, please try again.");
  });

  it("does not stay on the provisioning screen when the rejection carries nothing", async () => {
    const el = await mountSetupApp(stubApi({ restore: vi.fn().mockRejectedValue(undefined) }));
    restoreRequest(el, backup);
    await flush(el);
    expect(await bottomOf(await screenHost(el, "restore"))).toBe(
      "Request unsuccessful, please try again.",
    );
  });

  it("forgets the backup and key once the restore is staged", async () => {
    const restore = vi
      .fn()
      .mockRejectedValueOnce({
        code: "restore.stream_source_unchecked",
        params: { reason: "clock" },
      })
      .mockResolvedValueOnce({ restoreStaged: true, restarting: true });
    const el = await mountSetupApp(stubApi({ restore }));
    restoreRequest(el, backup);
    await flush(el);
    expect(readState(el, ["restoreRequest"]).restoreRequest).not.toBeUndefined();
    restoreRequest(el, { ...backup, oldBoxGone: true });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
    expect(readState(el, ["restoreRequest"])).toEqual({ restoreRequest: undefined });
    const done = (await screenHost(el, "done")) as SetupDoneScreen;
    expect(done.restored).toBe("archive");
    expect(done.shadowRoot!.querySelector("[data-test=device-steps]")).not.toBeNull();
  });

  it("drops the old-server question it held for another backup file and its reviewed copy", async () => {
    const restore = vi
      .fn()
      .mockRejectedValueOnce({
        code: "restore.stream_source_live",
        params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
      })
      .mockRejectedValueOnce({ code: "server.internal" });
    const el = await mountSetupApp(stubApi({ restore }));
    restoreRequest(el, backup);
    await flush(el);
    restoreRequest(el, {
      ...backup,
      file: driveChoice(OLDER_DRIVE_BACKUP),
      selectedSourceId: "older-reviewed-copy",
    });
    await flush(el);
    const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
    expect({ liveSince: screen.liveSince, liveUnknown: screen.liveUnknown }).toEqual({
      liveSince: undefined,
      liveUnknown: false,
    });
  });

  it("drops the old-server question for another reviewed copy at the same drive path", async () => {
    const restore = vi
      .fn()
      .mockRejectedValueOnce({
        code: "restore.stream_source_live",
        params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
      })
      .mockRejectedValueOnce({ code: "server.internal" });
    const el = await mountSetupApp(stubApi({ restore }));
    restoreRequest(el, backup);
    await flush(el);
    restoreRequest(el, { ...backup, selectedSourceId: "another-reviewed-copy" });
    await flush(el);
    const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
    expect({ liveSince: screen.liveSince, liveUnknown: screen.liveUnknown }).toEqual({
      liveSince: undefined,
      liveUnknown: false,
    });
  });

  it("keeps the old-server question for the same reviewed copy sent again", async () => {
    const restore = vi
      .fn()
      .mockRejectedValueOnce({
        code: "restore.stream_source_live",
        params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
      })
      .mockRejectedValue({ code: "server.internal" });
    const el = await mountSetupApp(stubApi({ restore }));
    restoreRequest(el, backup);
    await flush(el);
    restoreRequest(el, { ...backup, file: driveChoice(backup.file) });
    await flush(el);
    const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
    expect(screen.liveSince).toBe("2026-09-23T11:58:00.000Z");
    restoreRequest(el, { ...backup, oldBoxGone: true });
    await flush(el);
    expect(((await screenHost(el, "restore")) as SetupRestoreScreen).liveSince).toBeUndefined();
  });

  it("a refused restore keeps the chosen drive file", async () => {
    const el = await mountSetupApp(
      stubApi({
        restore: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
        listRestoreDrives: fakeDriveList(DRIVE_BACKUP, OLDER_DRIVE_BACKUP),
      }),
    );
    restoreRequest(el, { ...backup, file: driveChoice(OLDER_DRIVE_BACKUP) });
    await flush(el);
    const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
    expect(screen.request?.file).toEqual(driveChoice(OLDER_DRIVE_BACKUP));
    const list = screen.shadowRoot!.querySelector<HTMLElement & { file?: DriveFileChoice }>(
      "[data-test=file]",
    )!;
    expect(list.file).toEqual(driveChoice(OLDER_DRIVE_BACKUP));
  });

  it("shows only the latest old-server refusal on the archive path", async () => {
    const restore = vi
      .fn()
      .mockRejectedValueOnce({
        code: "restore.stream_source_live",
        params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
      })
      .mockRejectedValueOnce({
        code: "restore.stream_source_unchecked",
        params: { reason: "bucket" },
      });
    const el = await mountSetupApp(stubApi({ restore }));
    restoreRequest(el, backup);
    await flush(el);
    restoreRequest(el, backup);
    await flush(el);
    const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
    expect({ liveSince: screen.liveSince, liveUnknown: screen.liveUnknown }).toEqual({
      liveSince: undefined,
      liveUnknown: true,
    });
  });

  it("forgets the old-server question once the owner leaves the screen", async () => {
    const restore = vi.fn().mockRejectedValue({
      code: "restore.stream_source_unchecked",
      params: { reason: "clock" },
      status: 409,
    });
    const el = await mountSetupApp(stubApi({ restore }));
    restoreRequest(el, backup);
    await flush(el);
    await flush(el);
    goto(el, "role");
    await flush(el);
    const warning = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
      "wt-unsaved-changes",
    )!;
    expect(warning.open).toBe(true);
    expect(el.shadowRoot!.querySelector("setup-restore-screen")).not.toBeNull();
    warning.dispatchEvent(
      new CustomEvent("wt-unsaved-choice", {
        detail: { decision: "discard" },
        bubbles: true,
        composed: true,
      }),
    );
    await vi.waitFor(() => expect((el as unknown as { screen: Screen }).screen).toBe("role"));
    goto(el, "restore");
    await flush(el);
    const screen = (await screenHost(el, "restore")) as SetupRestoreScreen;
    expect({ liveUnknown: screen.liveUnknown, request: screen.request }).toEqual({
      liveUnknown: false,
      request: undefined,
    });
  });
});

describe("restoring a Cloud snapshot whose old server may still be running", () => {
  const pointId = "3a1d5560-c5bd-407a-b596-e63fbe2600d5";
  const approved = (id = pointId) => ({
    requestId: "b6cbaee9-ee8b-4da5-b023-900547debb94",
    code: "12345678",
    openCloudUrl: "https://cloud.example.test/recover#request=b6cbaee9-ee8b-4da5-b023-900547debb94",
    expiresAt: "2026-09-24T12:00:00.000Z",
    state: "approved" as const,
    point: {
      id,
      venueId: "a7f570e8-e510-49eb-b1a7-096ff72171f5",
      capturedAt: "2026-09-24T10:00:00.000Z",
      modules: { core: 1 },
    },
  });
  const live = {
    code: "restore.stream_source_live",
    params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
    status: 409,
  };
  const unchecked = {
    code: "restore.stream_source_unchecked",
    params: { reason: "bucket" },
    status: 409,
  };

  async function approvedCloudApp(overrides: Partial<Record<keyof SetupApi, unknown>>) {
    const el = await mountSetupApp(
      stubApi({ cloudRecoveryStatus: vi.fn().mockResolvedValue(approved()), ...overrides }),
    );
    goto(el, "cloud-restore");
    await flush(el);
    cloudRecoveryAction(el, "status");
    await flush(el);
    return el;
  }

  async function cloudScreen(el: SetupApp): Promise<SetupCloudRestoreScreen> {
    return (await screenHost(el, "cloud-restore")) as SetupCloudRestoreScreen;
  }

  const whileChecking = ["retry", "recheck", "pass", "change", "lost", "manual", "leave", "return"];
  const refusals = ["fixed", "failure", "restore", "stale"];
  it.each([...whileChecking, ...refusals])("monthly check: %s", async (action) => {
    const { point: day, ...approval } = approved("day");
    const base = { ...approval, version: 2, expiresAt: new Date(0).toISOString() };
    const month = { ...day, id: "month", capturedAt: "2026-08-01T10:00:00Z" };
    const other = { ...day, id: "other", capturedAt: "2026-09-10T00:00:00Z" };
    const daily = { ...base, points: [day, other] };
    const list = (status: string) => ({ ...daily, monthsToCheck: [{ ...month, status }] });
    const passed = { ...base, points: [day, other, { ...month, kind: "monthly" }] };
    const recheck = action === "recheck" || action === "retry";
    const poll = deferred<unknown>();
    const cloudRecoveryPoints = vi.fn().mockResolvedValueOnce(recheck ? passed : list("unchecked"));
    if (action === "retry") cloudRecoveryPoints.mockRejectedValueOnce(new TypeError());
    if (recheck) cloudRecoveryPoints.mockResolvedValueOnce(list("checking"));
    cloudRecoveryPoints.mockReturnValueOnce(poll.promise).mockResolvedValue(list("failed"));
    const selectCloudRecoveryPoint = vi
      .fn()
      .mockResolvedValueOnce({ ...base, point: day })
      .mockResolvedValueOnce({ ...base, checking: month.id })
      .mockResolvedValue({ ...base, point: month });
    const cloudRecoveryStatus = vi.fn().mockResolvedValue(base);
    const el = await approvedCloudApp({
      cloudRecoveryStatus,
      cloudRecoveryPoints,
      selectCloudRecoveryPoint,
      restoreFromCloud: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const refusal = async () => bottomOf(await cloudScreen(el));
    const root = (await cloudScreen(el)).shadowRoot!;
    const rows = () => root.querySelectorAll<HTMLInputElement>("input[type=radio]");
    expect(rows()).toHaveLength(3);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      rows()[2]!.click();
      await flush(el);
      if (action === "retry") {
        root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
        await flush(el);
        expect(selectCloudRecoveryPoint).toHaveBeenCalledTimes(2);
      }
      expect(root.textContent).toContain("Checking the copy");
      expect(rows()[0]?.checked).toBe(true);
      await vi.advanceTimersByTimeAsync(10000);
      expect(cloudRecoveryPoints).toHaveBeenCalledTimes(action === "retry" ? 4 : recheck ? 3 : 2);
      if (["change", "stale", "restore"].includes(action))
        selectCloudRecoveryPoint.mockResolvedValueOnce({ ...base, point: other });
      if (action === "fixed")
        selectCloudRecoveryPoint.mockResolvedValueOnce({ ...base, selectionNotice: "fixed" });
      if (action === "failure") selectCloudRecoveryPoint.mockRejectedValueOnce(new TypeError());
      if (["change", "fixed", "failure", "restore", "stale"].includes(action)) rows()[1]!.click();
      if (action === "manual") {
        cloudRecoveryPoints.mockResolvedValueOnce(passed);
        cloudRecoveryAction(el, "status");
      }
      if (action === "leave" || action === "return") goto(el, "restore");
      if (action === "pass") rows()[0]!.focus();
      await flush(el);
      expect(selectCloudRecoveryPoint).toHaveBeenCalledTimes(2);
      if (action === "lost") poll.reject(new TypeError());
      else poll.resolve(passed);
      await flush(el);
      if (action === "leave" || action === "return") {
        if (action === "return") cloudRecoveryPoints.mockResolvedValueOnce(passed);
        goto(el, "cloud-restore");
        await flush(el);
        expect(selectCloudRecoveryPoint).toHaveBeenCalledTimes(2);
        const reopened = (await cloudScreen(el)).shadowRoot!;
        expect(reopened.querySelector<HTMLInputElement>("input:checked")?.value).toBe(day.id);
        if (action === "leave")
          expect(reopened.textContent).toContain(
            "Waitron Cloud couldn't finish checking this backup, so it can't be restored yet. Choose this backup again to repeat the check, or choose another backup.",
          );
      } else if (action === "fixed") {
        await vi.advanceTimersByTimeAsync(5000);
        expect(root.querySelector("fieldset")?.disabled).toBe(true);
        goto(el, "restore");
        await flush(el);
        goto(el, "cloud-restore");
        await flush(el);
        expect(await refusal()).toContain("can only restore the backup that was chosen first");
      } else if (action === "failure") {
        cloudRecoveryPoints.mockResolvedValueOnce(passed);
        await vi.advanceTimersByTimeAsync(5000);
        expect(await refusal()).toContain("reach the box");
        expect(selectCloudRecoveryPoint).toHaveBeenCalledTimes(3);
      } else if (action === "restore") {
        cloudRecoveryAction(el, "restore", other.id, false);
        await flush(el);
        expect(await refusal()).toContain("couldn't be restored from Waitron Cloud");
      } else if (action === "stale") {
        cloudRecoveryStatus.mockResolvedValueOnce({ ...base, selectionNotice: "stale" });
        cloudRecoveryAction(el, "status");
        await flush(el);
        expect(root.querySelector("input:checked")).toBeNull();
      } else if (action === "lost") {
        await vi.advanceTimersByTimeAsync(5000);
        expect(root.textContent).toContain(
          "Waitron Cloud couldn't finish checking this backup, so it can't be restored yet. Choose this backup again to repeat the check, or choose another backup.",
        );
      } else if (action === "change") {
        cloudRecoveryPoints.mockResolvedValueOnce(list("checking"));
        cloudRecoveryAction(el, "status");
        await flush(el);
        expect(rows()[1]?.checked).toBe(true);
        await vi.advanceTimersByTimeAsync(5000);
        expect(root.textContent).toContain(
          "Waitron Cloud couldn't finish checking this backup, so it can't be restored yet. Choose this backup again to repeat the check, or choose another backup.",
        );
        expect(rows()[1]?.checked).toBe(true);
      } else {
        expect(selectCloudRecoveryPoint).toHaveBeenCalledTimes(2);
        expect(rows()[0]?.checked).toBe(true);
        expect(root.querySelector("[role=status]")?.textContent).toContain("Copy checked");
        if (action === "pass") expect(root.activeElement).toBe(rows()[0]);
        rows()[2]!.click();
        await flush(el);
        expect(selectCloudRecoveryPoint).toHaveBeenLastCalledWith(month.id, day.venueId);
        expect(rows()[2]?.checked).toBe(true);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    [{ masterKeyId: "13b5f8e1798205df" }, "masterKey"],
    [{ keyName: "2026-11-02 · QZJV" }, "masterKey"],
  ] as const)(
    "shows a Cloud key refusal under the page's one key field (%j)",
    async (params, field) => {
      const el = await approvedCloudApp({
        restoreFromCloud: vi
          .fn()
          .mockRejectedValue({ code: "promotion.break_glass_invalid", params }),
      });
      wizard(el).dispatchEvent(
        new CustomEvent("cloud-restore-action", {
          detail: {
            action: "restore",
            pointId,
            oldBoxGone: false,
            masterKey: MASTER_KEY,
            ...REVIEWED_CREDENTIALS,
          },
          bubbles: true,
          composed: true,
        }),
      );
      await flush(el);
      expect((await cloudScreen(el)).invalidField).toBe(field);
    },
  );

  it("shows a second Cloud refusal after the first was pressed away by an incomplete Review", async () => {
    const unavailable =
      "This box couldn't complete this request to Waitron Cloud. Check that this box is connected to the internet, then try again.";
    const el = await approvedCloudApp({
      cloudRecoveryStatus: vi
        .fn()
        .mockResolvedValueOnce(approved())
        .mockRejectedValue({ code: "server.internal", params: {}, status: 500 }),
    });
    cloudRecoveryAction(el, "status");
    await flush(el);
    const screen = await cloudScreen(el);
    expect(
      screen.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")!.textContent,
    ).toBe(unavailable);
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
    await flush(el);
    expect(screen.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
    expect(await bottomOf(screen)).toBe("");
    expect(screen.shadowRoot!.querySelector("wt-master-key-input")!.error).toBe(EMPTY_REQUIRED);
    cloudRecoveryAction(el, "status");
    await flush(el);
    await screen.updateComplete;
    expect(
      screen.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")!.textContent,
    ).toContain(unavailable);
  });

  it("keeps a Cloud refusal pressed away by an incomplete Review gone when the language changes", async () => {
    const before = currentLocale();
    try {
      setLocale("en-GB");
      const el = await approvedCloudApp({
        cloudRecoveryStatus: vi
          .fn()
          .mockResolvedValueOnce(approved())
          .mockRejectedValue({ code: "server.internal", params: {}, status: 500 }),
      });
      cloudRecoveryAction(el, "status");
      await flush(el);
      const screen = await cloudScreen(el);
      expect(
        screen.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")!.textContent,
      ).not.toBe("");
      expect(
        screen.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")!.textContent,
      ).not.toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
      screen.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
      await flush(el);
      expect(screen.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
      expect(await bottomOf(screen)).toBe("");
      expect(screen.shadowRoot!.querySelector("wt-master-key-input")!.error).toBe(EMPTY_REQUIRED);
      setLocale("es-ES");
      await flush(el);
      await screen.updateComplete;
      expect(await bottomOf(screen)).toBe("");
      expect(screen.shadowRoot!.querySelector("wt-master-key-input")!.error).toBe(EMPTY_REQUIRED);
    } finally {
      setLocale(before);
    }
  });

  it("shows the provisioning screen while the restore is staged, with no earlier failure on it", async () => {
    const pending = deferred();
    const el = await mountSetupApp(
      stubApi({
        provision: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        cloudRecoveryStatus: vi.fn().mockResolvedValue(approved()),
        restoreFromCloud: vi.fn().mockReturnValue(pending.promise),
      }),
    );
    provisionRequest(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).not.toBeNull();
    goto(el, "cloud-restore");
    await flush(el);
    cloudRecoveryAction(el, "status");
    await flush(el);
    cloudRecoveryAction(el, "restore", pointId, false);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-provisioning]")).not.toBeNull();
    expect(await screenText(el, "provisioning", "[data-error]")).toBeNull();
    pending.resolve({ restoreStaged: true, restarting: true });
  });

  /** Types the key and confirms the check page, as the person does, up to the send. */
  async function sendCloud(el: SetupApp): Promise<SetupCloudRestoreScreen> {
    const screen = await cloudScreen(el);
    await typeMasterKey(screen, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await screen.updateComplete;
    await confirmCheckPage(screen);
    return screen;
  }
  async function cloudBack(
    el: SetupApp,
    sent: SetupCloudRestoreScreen,
  ): Promise<SetupCloudRestoreScreen> {
    await vi.waitFor(() => {
      const now = el.shadowRoot!.querySelector("setup-cloud-restore-screen");
      expect(now).not.toBeNull();
      expect(now).not.toBe(sent);
    });
    return cloudScreen(el);
  }
  const inCloudCheck = (el: SetupApp, selector: string) =>
    cloudCheckOf(el)!.shadowRoot!.querySelector<HTMLInputElement>(selector)!;
  async function chooseCloudMain(el: SetupApp) {
    await vi.waitFor(() => expect(inCloudCheck(el, "[data-test=main]")).not.toBeNull());
    expect(inCloudCheck(el, "[data-test=restore]")).toBeNull();
    await userEvent.click(
      inCloudCheck(el, "[data-test=main]").shadowRoot!.querySelector("button")!,
    );
  }
  const cloudTicks = (el: SetupApp) =>
    ["newer", "alone"].map((id) => inCloudCheck(el, `#restore-before-${id}`).checked);

  it.each([
    ["server.internal", false],
    ["restore.stream_source_unchecked", true],
    ["setup.request_invalid", false],
  ] as const)(
    "asks for the native Cloud safety confirmations again after a deferred %s refusal, unless it returns to the check page (%s)",
    async (code, toCheckPage) => {
      let refuse!: (reason: unknown) => void;
      const restoreFromCloud = vi
        .fn()
        .mockRejectedValueOnce({
          code: "restore.stream_source_live",
          params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
        })
        .mockRejectedValueOnce(unchecked)
        .mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              refuse = reject;
            }),
        )
        .mockResolvedValueOnce({ restoreStaged: true, restarting: true });
      const el = await approvedCloudApp({ ...cloudBox(), restoreFromCloud });
      const first = await sendCloud(el);
      const second = await cloudBack(el, first);
      await chooseCloudMain(el);
      expect(cloudTicks(el)).toEqual([true, true]);
      await userEvent.click(inCloudCheck(el, "[data-test=restore]"));
      await vi.waitFor(() => expect(restoreFromCloud).toHaveBeenCalledTimes(3));
      refuse({
        code,
        status: 409,
        params: code === "setup.request_invalid" ? { field: "oldBoxGone" } : {},
      });
      const returned = await cloudBack(el, second);
      expect(returned.readConfirmation().masterKey).toBe(REVIEWED_CREDENTIALS.nodeRecoverySecret);
      if (!toCheckPage) {
        expect(cloudCheckOf(el)).toBeNull();
        await userEvent.click(
          returned.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!,
        );
      }
      await chooseCloudMain(el);
      expect(cloudTicks(el)).toEqual([toCheckPage, toCheckPage]);
      if (!toCheckPage)
        for (const id of ["newer", "alone"])
          await userEvent.click(inCloudCheck(el, `#restore-before-${id}`));
      await userEvent.click(inCloudCheck(el, "[data-test=restore]"));
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull(),
      );
      expect(restoreFromCloud.mock.calls.map((call) => call.slice(0, 3))).toEqual([
        [pointId, REVIEWED_CREDENTIALS.nodeRecoverySecret, false],
        [pointId, REVIEWED_CREDENTIALS.nodeRecoverySecret, false],
        [pointId, REVIEWED_CREDENTIALS.nodeRecoverySecret, true],
        [pointId, REVIEWED_CREDENTIALS.nodeRecoverySecret, false],
      ]);
    },
  );

  it("carries no key, refusal or tick from a refused Restore backup to another copy", async () => {
    const first = approved();
    const older = approved("dc0f49fe-28e4-4d59-b4ff-f58ae673657d").point;
    const points = [first.point, older];
    const selectCloudRecoveryPoint = vi.fn().mockResolvedValue({ ...first, point: older });
    const box = cloudBox();
    const el = await approvedCloudApp({
      ...box,
      cloudRecoveryStatus: vi.fn().mockResolvedValue({ ...first, points }),
      selectCloudRecoveryPoint,
      restoreFromCloud: vi
        .fn()
        .mockRejectedValue({ code: "restore.successor_unconfirmed", status: 409 }),
    });
    const screen = await cloudBack(el, await sendCloud(el));
    await vi.waitFor(() => expect(cloudCheckOf(el)).not.toBeNull());
    expect(inCloudCheck(el, "[data-test=restore]")).toBeNull();
    await chooseCloudMain(el);
    expect(cloudTicks(el)).toEqual([true, true]);
    await userEvent.click(inCloudCheck(el, "[data-test=back]"));
    expect(inCloudCheck(el, "[data-test=spare]")).not.toBeNull();
    await userEvent.click(inCloudCheck(el, "[data-test=back]"));
    await vi.waitFor(() => expect(cloudCheckOf(el)).toBeNull());
    await screen.updateComplete;
    const key = () => screen.shadowRoot!.querySelector("wt-master-key-input")!;
    const keyText = () =>
      key()
        .shadowRoot!.querySelector('[name="master-key"]')!
        .shadowRoot!.querySelector<HTMLInputElement>("input")!.value;
    await vi.waitFor(() => expect(keyText()).toBe(REVIEWED_CREDENTIALS.nodeRecoverySecret));
    expect(await bottomOf(screen)).toBe(t("shell.restore.successor_unconfirmed"));

    const second = screen.shadowRoot!.querySelectorAll<HTMLInputElement>("[name=backup-copy]")[1]!;
    await userEvent.click(second);
    await vi.waitFor(() => expect(screen.view?.point?.id).toBe(older.id));
    await flush(el);
    expect(selectCloudRecoveryPoint.mock.calls).toEqual([[older.id, older.venueId]]);
    expect(second.checked).toBe(true);
    await vi.waitFor(() => expect(keyText()).toBe(""));
    expect(await bottomOf(screen)).toBe("");

    box.previewCloudRestore.mockClear();
    await typeMasterKey(screen, MASTER_KEY);
    await screen.updateComplete;
    await userEvent.click(screen.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!);
    await vi.waitFor(() => expect(cloudCheckOf(el)).not.toBeNull());
    expect(box.previewCloudRestore.mock.calls).toEqual([[older.id, MASTER_KEY]]);
    await chooseCloudMain(el);
    expect(cloudTicks(el)).toEqual([false, false]);
  });

  it.each([false, true])(
    "clears the returned Cloud confirmation after leaving (refresh=%s)",
    async (refresh) => {
      const el = await approvedCloudApp({
        ...cloudBox(),
        restoreFromCloud: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
      });
      await cloudBack(el, await sendCloud(el));
      if (refresh) {
        cloudRecoveryAction(el, "status");
        await flush(el);
      }
      const retained = await cloudScreen(el);
      expect(retained.readConfirmation().masterKey).toBe(REVIEWED_CREDENTIALS.nodeRecoverySecret);
      await userEvent.click(retained.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!);
      const warning = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
        "wt-unsaved-changes",
      )!;
      expect(warning.open).toBe(true);
      warning.dispatchEvent(
        new CustomEvent("wt-unsaved-choice", {
          detail: { decision: "discard" },
          bubbles: true,
          composed: true,
        }),
      );
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=screen-restore]")).not.toBeNull(),
      );
      goto(el, "cloud-restore");
      await flush(el);
      const returned = await cloudScreen(el);
      expect(returned.readConfirmation()).toMatchObject({ masterKey: "", sourceId: undefined });
      expect(returned.retryConfirmation).toBeUndefined();
      expect(cloudCheckOf(el)).toBeNull();
    },
  );

  it.each(["departed", "reconnected"])(
    "does not restore confirmation from a %s Cloud attempt's late refusal",
    async (lifetime) => {
      let refuse!: (reason: unknown) => void;
      const el = await approvedCloudApp({
        ...cloudBox(),
        restoreFromCloud: vi.fn().mockImplementation(
          () =>
            new Promise((_, reject) => {
              refuse = reject;
            }),
        ),
      });
      await sendCloud(el);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=screen-provisioning]")).not.toBeNull(),
      );
      if (lifetime === "departed") goto(el, "restore");
      else {
        const parent = el.parentElement!;
        el.remove();
        parent.append(el);
      }
      await flush(el);
      refuse(live);
      await flush(el);
      expect(
        el.shadowRoot!.querySelector(
          lifetime === "departed"
            ? "[data-test=screen-restore]"
            : "[data-test=screen-provisioning]",
        ),
      ).not.toBeNull();
      goto(el, "cloud-restore");
      await flush(el);
      const returned = await cloudScreen(el);
      expect(returned.readConfirmation().masterKey).toBe("");
      expect(returned.retryConfirmation).toBeUndefined();
      expect(returned.liveSince).toBeUndefined();
      expect(cloudCheckOf(el)).toBeNull();
      expect(returned.errorMessage).toBeUndefined();
    },
  );

  it.each([[{ code: "server.internal", status: 500 }], [undefined]])(
    "keeps the Cloud-unavailable sentence for any other refusal of the restore (%o)",
    async (refusal) => {
      const el = await approvedCloudApp({
        restoreFromCloud: vi.fn().mockRejectedValue(refusal),
      });
      cloudRecoveryAction(el, "restore", pointId, false);
      await flush(el);
      const screen = await cloudScreen(el);
      expect({ liveSince: screen.liveSince, liveUnknown: screen.liveUnknown }).toEqual({
        liveSince: undefined,
        liveUnknown: false,
      });
      expect(screen.errorMessage).toBe(
        "This backup couldn't be restored from Waitron Cloud. Try again. If an earlier restore is still saved on this box, it will run the next time the box starts.",
      );
    },
  );

  const cloudOtherVersion =
    "This version of Waitron can't restore this backup from Waitron Cloud. Install the latest version of Waitron on this box and try again, or choose another backup.";
  const cloudUnopenable =
    "This backup couldn't be opened: it's damaged, or the key that Waitron Cloud holds for it is the wrong one. Choose another backup.";
  it.each([
    ["restore.schema_too_new", 409, cloudOtherVersion],
    ["provisioning.database_ahead", 409, cloudOtherVersion],
    ["recovery.passphrase_invalid", 422, cloudUnopenable],
    ["backup.artifact_invalid", 422, cloudUnopenable],
    ["backup.archive_invalid", 422, cloudUnopenable],
    ["backup.archive_key_invalid", 422, cloudUnopenable],
    [
      "restore.environment_mismatch",
      409,
      "This backup and this box don't match: one is for real sales and the other for testing. Choose a backup that matches this box.",
    ],
    [
      "restore.administrator_password_missing",
      400,
      "This backup has no active administrator with a password, so nobody could sign in after restoring it. Choose another backup.",
    ],
  ])(
    "explains what needs to change after Cloud refuses a restore with %s",
    async (code, status, sentence) => {
      const el = await approvedCloudApp({
        restoreFromCloud: vi.fn().mockRejectedValue({ code, params: {}, status }),
      });
      cloudRecoveryAction(el, "restore", pointId, false);
      await flush(el);
      const screen = await cloudScreen(el);
      expect(screen.errorMessage).toBe(sentence);
      expect({ liveSince: screen.liveSince, liveUnknown: screen.liveUnknown }).toEqual({
        liveSince: undefined,
        liveUnknown: false,
      });
    },
  );

  it.each([
    ["setup.clock_step_unsaved", 500, {}, shellEn["shell.clock_step_unsaved"]],
    ["storage.disk_full", 507, {}, shellEn["shell.first_setup.disk_full_restart_unknown"]],
  ])(
    "a Cloud restore refused with %s says what happened",
    async (code, status, params, sentence) => {
      const el = await approvedCloudApp({
        restoreFromCloud: vi.fn().mockRejectedValue({ code, params, status }),
      });
      cloudRecoveryAction(el, "restore", pointId, false);
      await flush(el);
      expect((await cloudScreen(el)).errorMessage).toBe(sentence);
    },
  );

  const unavailable =
    "This box couldn't complete this request to Waitron Cloud. Check that this box is connected to the internet, then try again.";

  it("explains the refused snapshot above Review backup when the server names the point", async () => {
    const el = await approvedCloudApp({
      restoreFromCloud: vi.fn().mockRejectedValue({
        code: "setup.request_invalid",
        params: { field: "pointId" },
        status: 400,
      }),
    });
    cloudRecoveryAction(el, "restore", pointId, false);
    await flush(el);
    const screen = await cloudScreen(el);
    expect(await bottomOf(screen)).toBe(
      "This box didn't accept the backup that was approved. Press Check approval, then choose a backup again.",
    );
    expect(screen.shadowRoot!.querySelector("[aria-invalid=true]")).toBeNull();
    expect(screen.shadowRoot!.querySelector("p.error[id$='-error']")).toBeNull();
    expect(screen.shadowRoot!.textContent).not.toContain(unavailable);
    const button = screen.shadowRoot!.querySelector("[data-test=review]") as HTMLElement & {
      disabled: boolean;
    };
    expect(button.disabled).toBe(false);
  });

  it("shows the old-server refusal again when the next Restore is refused the same way", async () => {
    const refusal = {
      code: "setup.request_invalid",
      params: { field: "oldBoxGone" },
      status: 400,
    };
    const restoreFromCloud = vi
      .fn()
      .mockRejectedValueOnce(unchecked)
      .mockRejectedValueOnce(refusal)
      .mockRejectedValueOnce(refusal);
    const el = await approvedCloudApp({ restoreFromCloud });
    cloudRecoveryAction(el, "restore", pointId, false);
    await flush(el);
    cloudRecoveryAction(el, "restore", pointId, true);
    await flush(el);
    let screen = await cloudScreen(el);
    const sentence =
      "This box didn't accept your answer about the old box, so nothing was restored. Answer that question again.";
    expect(await bottomOf(screen)).toBe(sentence);
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
    await flush(el);
    expect(await bottomOf(screen)).toBe("");
    expect(screen.shadowRoot!.querySelector("wt-master-key-input")!.error).toBe(EMPTY_REQUIRED);
    cloudRecoveryAction(el, "restore", pointId, true);
    await flush(el);
    expect(restoreFromCloud).toHaveBeenCalledTimes(3);
    screen = await cloudScreen(el);
    expect(await bottomOf(screen)).toBe(sentence);
  });

  it("leaves no old-server refusal behind once the server accepts the next Restore", async () => {
    const restoreFromCloud = vi
      .fn()
      .mockRejectedValueOnce(unchecked)
      .mockRejectedValueOnce({
        code: "setup.request_invalid",
        params: { field: "oldBoxGone" },
        status: 400,
      })
      .mockResolvedValueOnce({ restoreStaged: true, restarting: true });
    const el = await approvedCloudApp({ restoreFromCloud });
    cloudRecoveryAction(el, "restore", pointId, false);
    await flush(el);
    cloudRecoveryAction(el, "restore", pointId, true);
    await flush(el);
    expect(await bottomOf(await cloudScreen(el))).toBe(
      "This box didn't accept your answer about the old box, so nothing was restored. Answer that question again.",
    );
    cloudRecoveryAction(el, "restore", pointId, true);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-done]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=screen-cloud-restore]")).toBeNull();
    expect(readState(el, ["cloudRecoveryError", "cloudInvalidField"])).toEqual({
      cloudRecoveryError: undefined,
      cloudInvalidField: undefined,
    });
  });

  it("shows a full disk on the Cloud restore page", async () => {
    const el = await approvedCloudApp({
      restoreFromCloud: vi
        .fn()
        .mockRejectedValue({ code: "restore.stream_disk_full", status: 507 }),
    });
    cloudRecoveryAction(el, "restore", pointId, true);
    await flush(el);
    expect(await bottomOf(await cloudScreen(el))).toBe(shellEn["shell.restore.space"]);
  });

  it.each([[{}], [{ field: "kit" }], [{ field: 5 }]])(
    "says the server rejected the details when its request check names no field, or one other than oldBoxGone or pointId (%o)",
    async (params) => {
      const el = await approvedCloudApp({
        restoreFromCloud: vi
          .fn()
          .mockRejectedValue({ code: "setup.request_invalid", params, status: 400 }),
      });
      cloudRecoveryAction(el, "restore", pointId, false);
      await flush(el);
      const screen = await cloudScreen(el);
      expect(await bottomOf(screen)).toBe(
        "This box didn't accept these details. Check them, then try again.",
      );
      expect(screen.shadowRoot!.querySelector("[aria-invalid=true]")).toBeNull();
      expect(screen.shadowRoot!.querySelector("p.error[id$='-error']")).toBeNull();
    },
  );

  describe("in Spanish", () => {
    afterEach(() => setLocale("en-GB"));

    it.each([
      [{ field: "pointId" }, setupEs["cloud_restore.check.point"]],
      [{ field: "oldBoxGone" }, setupEs["cloud_restore.check.old_box"]],
      [{}, setupEs["shell.cloud.request_invalid"]],
    ])("says above Restore what the request check refused (%o)", async (params, sentence) => {
      const el = await approvedCloudApp({
        restoreFromCloud: vi
          .fn()
          .mockRejectedValue({ code: "setup.request_invalid", params, status: 400 }),
      });
      setLocale("es-ES");
      cloudRecoveryAction(el, "restore", pointId, false);
      await flush(el);
      expect(await bottomOf(await cloudScreen(el))).toBe(sentence);
    });
  });

  it("shows only the latest old-server refusal on the Cloud path", async () => {
    const restoreFromCloud = vi
      .fn()
      .mockRejectedValueOnce(live)
      .mockRejectedValueOnce(unchecked)
      .mockRejectedValueOnce(unchecked)
      .mockRejectedValueOnce(live);
    const el = await approvedCloudApp({ restoreFromCloud });
    cloudRecoveryAction(el, "restore", pointId, false);
    await flush(el);
    cloudRecoveryAction(el, "restore", pointId, true);
    await flush(el);
    let screen = await cloudScreen(el);
    expect({ liveSince: screen.liveSince, liveUnknown: screen.liveUnknown }).toEqual({
      liveSince: undefined,
      liveUnknown: true,
    });
    cloudRecoveryAction(el, "restore", pointId, true);
    await flush(el);
    screen = await cloudScreen(el);
    expect({ liveSince: screen.liveSince, liveUnknown: screen.liveUnknown }).toEqual({
      liveSince: "2026-09-23T11:58:00.000Z",
      liveUnknown: false,
    });
  });

  it("keeps the question while the same snapshot is approved and drops it for another", async () => {
    const cloudRecoveryStatus = vi
      .fn()
      .mockResolvedValueOnce(approved())
      .mockResolvedValueOnce(approved())
      .mockResolvedValueOnce(approved("3a1d5560-c5bd-407a-b596-e63fbe2600d6"));
    const el = await approvedCloudApp({
      cloudRecoveryStatus,
      restoreFromCloud: vi.fn().mockRejectedValue(unchecked),
    });
    cloudRecoveryAction(el, "restore", pointId, false);
    await flush(el);
    cloudRecoveryAction(el, "status");
    await flush(el);
    expect((await cloudScreen(el)).liveUnknown).toBe(true);
    cloudRecoveryAction(el, "status");
    await flush(el);
    const screen = await cloudScreen(el);
    expect({ liveSince: screen.liveSince, liveUnknown: screen.liveUnknown }).toEqual({
      liveSince: undefined,
      liveUnknown: false,
    });
  });

  it("forgets the old-server question once the owner leaves the screen", async () => {
    const el = await approvedCloudApp({ restoreFromCloud: vi.fn().mockRejectedValue(live) });
    cloudRecoveryAction(el, "restore", pointId, false);
    await flush(el);
    goto(el, "restore");
    await flush(el);
    goto(el, "cloud-restore");
    await flush(el);
    const screen = await cloudScreen(el);
    expect({ liveSince: screen.liveSince, liveUnknown: screen.liveUnknown }).toEqual({
      liveSince: undefined,
      liveUnknown: false,
    });
  });

  it("clears a cloud-recovery error message once the owner leaves the screen", async () => {
    const el = await approvedCloudApp({
      restoreFromCloud: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
    });
    cloudRecoveryAction(el, "restore", pointId, false);
    await flush(el);
    expect(await bottomOf(await screenHost(el, "cloud-restore"))).toBe(
      "This backup couldn't be restored from Waitron Cloud. Try again. If an earlier restore is still saved on this box, it will run the next time the box starts.",
    );
    goto(el, "restore");
    await flush(el);
    goto(el, "cloud-restore");
    await flush(el);
    expect(await bottomOf(await screenHost(el, "cloud-restore"))).toBe("");
  });

  it("writes nothing for an old-server refusal that arrives after the element is detached", async () => {
    const pending = deferred();
    const el = await approvedCloudApp({
      restoreFromCloud: vi.fn().mockReturnValue(pending.promise),
    });
    cloudRecoveryAction(el, "restore", pointId, false);
    await el.updateComplete;
    el.remove();
    pending.reject(live);
    await flush(el);
    expect(readState(el, ["screen", "cloudLiveSince", "cloudRecoveryError"])).toEqual({
      screen: "provisioning",
      cloudLiveSince: undefined,
      cloudRecoveryError: undefined,
    });
  });
});

describe("an answer that arrives after the element is detached", () => {
  const backup = {
    file: driveChoice(DRIVE_BACKUP),
    masterKey: "recovery-key",
  };
  const configFile = new File(["encrypted"], "prepared.waitron-config");
  const preview = {
    venue: { legalName: "Prepared SL", name: "Prepared" },
    modules: [],
    stationsWithoutOutput: [],
    reconnectModules: [],
  };

  it.each([
    {
      name: "a provision success",
      method: "provision",
      fire: provisionRequest,
      settle: (d: ReturnType<typeof deferred>) =>
        d.resolve({ provisioned: true, restarting: true }),
      unchanged: { screen: "provisioning" },
    },
    {
      name: "a provision refusal",
      method: "provision",
      fire: provisionRequest,
      settle: (d: ReturnType<typeof deferred>) =>
        d.reject({ code: "setup.request_invalid", params: {} }),
      unchanged: { screen: "provisioning", reviewError: undefined },
    },
    {
      name: "an adopt success",
      method: "finishJoin",
      fire: (el: SetupApp) => finishJoining(el),
      settle: (d: ReturnType<typeof deferred>) =>
        d.resolve({
          adopted: true,
          contactUrl: "https://box-41aa.waitron.local",
          restarting: true,
        }),
      unchanged: { screen: "provisioning", contactUrl: undefined, mirrorJoin: false },
    },
    {
      name: "an adopt refusal",
      method: "finishJoin",
      fire: (el: SetupApp) => finishJoining(el),
      settle: (d: ReturnType<typeof deferred>) =>
        d.reject({ code: "mirror.bundle_fetch_failed", params: {} }),
      unchanged: { screen: "provisioning", connectError: undefined },
    },
    {
      name: "a restore success",
      method: "restore",
      fire: (el: SetupApp) => restoreRequest(el, backup),
      settle: (d: ReturnType<typeof deferred>) =>
        d.resolve({ restoreStaged: true, restarting: true }),
      unchanged: { screen: "provisioning", restored: undefined },
    },
    {
      name: "a restore refusal",
      method: "restore",
      fire: (el: SetupApp) => restoreRequest(el, backup),
      settle: (d: ReturnType<typeof deferred>) => d.reject({ code: "server.internal", params: {} }),
      unchanged: { screen: "provisioning", restoreError: undefined },
    },
    {
      name: "a bucket restore success",
      method: "restoreFromBucket",
      fire: (el: SetupApp) => bucketRequest(el),
      settle: (d: ReturnType<typeof deferred>) =>
        d.resolve({ restoreStaged: true, restarting: true }),
      unchanged: { screen: "provisioning", restored: undefined },
    },
    {
      name: "a bucket restore refusal",
      method: "restoreFromBucket",
      fire: (el: SetupApp) => bucketRequest(el),
      settle: (d: ReturnType<typeof deferred>) =>
        d.reject({ code: "restore.stream_source_live", params: { lastChangeAt: "x" } }),
      unchanged: {
        screen: "provisioning",
        bucketLiveSince: undefined,
        bucketRestoreError: undefined,
      },
    },
    {
      name: "a staged configuration",
      method: "stageConfiguration",
      fire: (el: SetupApp) => configurationRequest(el, configFile, "passphrase"),
      settle: (d: ReturnType<typeof deferred>) => d.resolve(preview),
      unchanged: { screen: "live-source", configurationPreview: undefined },
    },
    {
      name: "a configuration refusal",
      method: "stageConfiguration",
      fire: (el: SetupApp) => configurationRequest(el, configFile, "passphrase"),
      settle: (d: ReturnType<typeof deferred>) => d.reject({ code: "server.internal", params: {} }),
      unchanged: { screen: "live-source", configurationError: undefined },
    },
  ])("writes nothing for $name", async ({ method, fire, settle, unchanged }) => {
    const pending = deferred();
    const el = await mountSetupApp(stubApi({ [method]: vi.fn().mockReturnValue(pending.promise) }));
    goto(el, "live-source");
    await flush(el);
    await fire(el);
    await el.updateComplete;
    el.remove();
    settle(pending);
    await flush(el);
    expect(readState(el, Object.keys(unchanged))).toEqual(unchanged);
    if (method === "stageConfiguration") expect(readDraft(el).configurationImport).toBeUndefined();
  });

  it("writes nothing for a saved-setup read that answers an adopt refusal", async () => {
    const getStatus = vi.fn().mockResolvedValue({
      provisioned: false,
      environment: "preproduction",
      needs: ["venue"],
    } satisfies SetupStatus);
    const adopt = vi
      .fn()
      .mockRejectedValue({ code: "setup.operation_conflict", params: {}, status: 409 });
    const el = await mountSetupApp(stubApi({ finishJoin: adopt, getStatus }));
    const bootReads = getStatus.mock.calls.length;
    const pending = deferred<SetupStatus>();
    getStatus.mockReturnValue(pending.promise);
    await finishJoining(el);
    await flush(el);
    expect(getStatus).toHaveBeenCalledTimes(bootReads + 1);
    el.remove();
    pending.resolve({
      provisioned: false,
      environment: "preproduction",
      needs: ["venue"],
      operation: {
        id: "op-1",
        kind: "adopt",
        phase: "venue_committed",
        updatedAt: "2026-09-26T10:00:00.000Z",
      },
    });
    await flush(el);
    expect(readState(el, ["screen", "provisionMessage", "connectError"])).toEqual({
      screen: "provisioning",
      provisionMessage: undefined,
      connectError: undefined,
    });
  });
});

describe("screen fallback", () => {
  it("shows the four-choice screen for a screen name outside the wizard's list", async () => {
    const getStatus = vi.fn().mockResolvedValue({
      provisioned: false,
      environment: "production",
      needs: ["venue"],
    } satisfies SetupStatus);
    const el = await mountSetupApp(stubApi({ getStatus }));
    goto(el, "no-such-screen" as Screen);
    await el.updateComplete;
    const mode = await screenHost(el, "mode");
    expect(mode.shadowRoot!.querySelector("[data-test=choose-demo]")).toBeNull();
    expect(mode.shadowRoot!.querySelector("[data-test=choose-live]")).not.toBeNull();
  });
});

describe("the wizard's language", () => {
  afterEach(() => {
    setLocale("en-GB");
  });

  const unreachable = () => stubApi({ getStatus: vi.fn().mockRejectedValue(new TypeError()) });

  async function mountWithBrowserLanguages(
    languages: readonly string[],
    api: SetupApi,
  ): Promise<SetupApp> {
    const host = document.createElement("div");
    document.body.appendChild(host);
    mounted.push(host);
    const el = document.createElement("setup-app") as SetupApp;
    el.api = api;
    el.browserLanguages = languages;
    host.appendChild(el);
    await flush(el);
    return el;
  }

  async function choose(el: SetupApp, code: string): Promise<void> {
    const chooser = el.shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("wt-language-chooser")!;
    chooser.shadowRoot!.querySelector<HTMLElement>("[data-test=lang-trigger]")!.click();
    await new Promise((resolve) => setTimeout(resolve));
    await chooser.updateComplete;
    chooser.shadowRoot!.querySelector<HTMLElement>(`[data-test=lang-${code}]`)!.click();
    await flush(el);
  }

  it("speaks the browser's language when nothing has been chosen", async () => {
    const el = await mountWithBrowserLanguages(["fr-FR", "es-MX"], unreachable());
    expect(document.documentElement.lang).toBe("es-ES");
    expect(document.title).toBe("Waitron — configura tu servidor");
    expect(
      (await screenHost(el, "connection")).shadowRoot!.querySelector(
        "[data-first-read-failed] [role=alert]",
      )?.textContent,
    ).toBe("No se puede conectar con el servidor.");
  });

  it("speaks British English when the browser names no language the wizard speaks", async () => {
    await mountWithBrowserLanguages(["fr-FR"], unreachable());
    expect(document.documentElement.lang).toBe("en-GB");
    expect(document.title).toBe("Waitron — set up your box");
  });

  it("names the chosen language on the chooser once the page switches to it", async () => {
    const el = await mountWithBrowserLanguages(["en-GB"], unreachable());
    const trigger = () =>
      el
        .shadowRoot!.querySelector("wt-language-chooser")!
        .shadowRoot!.querySelector("[data-test=lang-trigger] [part=name]")!
        .textContent!.trim();
    expect(trigger()).toBe("English");
    await choose(el, "es-ES");
    expect(trigger()).toBe("Español");
  });

  it("offers the language chooser, and a choice re-words the message already on screen", async () => {
    const el = await mountWithBrowserLanguages(["en-GB"], unreachable());
    expect(
      (await screenHost(el, "connection")).shadowRoot!.querySelector(
        "[data-first-read-failed] [role=alert]",
      )?.textContent,
    ).toBe("Can't reach the box.");
    await choose(el, "es-ES");
    expect(document.documentElement.lang).toBe("es-ES");
    expect(document.title).toBe("Waitron — configura tu servidor");
    expect(
      (await screenHost(el, "connection")).shadowRoot!.querySelector(
        "[data-first-read-failed] [role=alert]",
      )?.textContent,
    ).toBe("No se puede conectar con el servidor.");
  });

  it("keeps the operator's choice when the wizard is attached again", async () => {
    const el = await mountWithBrowserLanguages(["en-GB"], stubApi());
    await choose(el, "es-ES");
    const host = el.parentElement!;
    el.remove();
    host.appendChild(el);
    await flush(el);
    expect(currentLocale()).toBe("es-ES");
  });

  it("re-words a review refusal after a switch", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "person.email_invalid", params: {} });
    const el = await mountWithBrowserLanguages(["en-GB"], stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    await choose(el, "es-ES");
    expect(actionRefusal(await screenHost(el, "review"))?.textContent).toBe(
      setupEs["shell.review.email_invalid"],
    );
  });

  it("re-words a provisioning outcome and its reload label after a switch", async () => {
    const provision = vi.fn().mockRejectedValue({ code: "setup.already_provisioned", params: {} });
    const el = await mountWithBrowserLanguages(["en-GB"], stubApi({ provision }));
    provisionRequest(el);
    await flush(el);
    await choose(el, "es-ES");
    expect(await screenText(el, "provisioning", "[data-error]")).toBe(
      setupEs["shell.already_provisioned"],
    );
    expect(await screenText(el, "provisioning", "[data-test=reload]")).toBe(
      setupEs["shell.reload_open_till"],
    );
  });

  it("sends a chosen language with the provision, for the admin account", async () => {
    const provision = vi.fn().mockResolvedValue({ provisioned: true, restarting: true });
    const el = await mountWithBrowserLanguages(["en-GB"], stubApi({ provision }));
    await choose(el, "es-ES");
    provisionRequest(el);
    await flush(el);
    expect(provision).toHaveBeenCalledOnce();
    expect(provision.mock.calls[0]![1]).toBe("es-ES");
  });

  it.each(["prepare", "demo"] as const)(
    "sends the English shown to a French browser for the %s administrator",
    async (mode) => {
      const fetchImpl = vi
        .fn()
        .mockResolvedValue(Response.json({ provisioned: true, restarting: true }));
      const client = new SetupApi("", fetchImpl);
      const el = await mountWithBrowserLanguages(
        ["fr-FR"],
        stubApi({ provision: client.provision.bind(client) }),
      );
      patch(el, { mode });
      await flush(el);
      expect(document.documentElement.lang).toBe("en-GB");
      provisionRequest(el);
      await flush(el);
      expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
        "/setup-api/provision",
        expect.objectContaining({
          headers: expect.objectContaining({
            "accept-language": "en-GB",
            "x-waitron-recovery-pack-locale": "en-GB",
          }),
        }),
      );
    },
  );

  it("leaves direct Live setup to the browser when no language was chosen", async () => {
    const provision = vi.fn().mockResolvedValue({ provisioned: true, restarting: true });
    const el = await mountWithBrowserLanguages(["fr-FR"], stubApi({ provision }));
    patch(el, { mode: "live" });
    await flush(el);
    provisionRequest(el);
    await flush(el);
    expect(provision).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ mode: "live" }),
      undefined,
      "en-GB",
    );
  });

  it.each(["demo", "prepare"] as const)(
    "sends the visible Valencian language for the administrator and completion pack in %s mode",
    async (mode) => {
      const provision = vi.fn().mockResolvedValue({ provisioned: true, restarting: true });
      const el = await mountWithBrowserLanguages(["en-GB"], stubApi({ provision }));
      const previous = currentLocale();
      try {
        setLocale("ca-ES-valencia");
        patch(el, { mode });
        provisionRequest(el);
        await flush(el);
        expect(provision).toHaveBeenCalledWith(
          expect.objectContaining({ mode }),
          "ca-ES-valencia",
          "ca-ES-valencia",
        );
      } finally {
        setLocale(previous);
      }
    },
  );
});

describe("application unsaved changes renderer", () => {
  for (const locale of ["en-GB", "es-ES"] as const) {
    for (const decision of ["keep", "discard"] as const) {
      it(`${locale}: ${decision} uses the shell's single localized confirmation`, async () => {
        const el = await mountSetupApp();
        await flush(el);
        setLocale(locale);
        await el.updateComplete;
        const child = el.shadowRoot!.querySelector<HTMLElement>("div, main")!;
        const coordinator = leaveCoordinatorFor(child);
        expect(coordinator, "descendant resolves the application registry").toBeDefined();
        let draft = "Original";
        const scope = coordinator!.register({
          id: child,
          current: () => draft,
          snapshot: (value) => value,
          equal: (a, b) => a === b,
          restore: (value) => {
            draft = value;
          },
        });
        draft = "Edited";
        scope.changed();
        let left = 0;
        const pending = coordinator!.request({
          scopes: [scope.id],
          reason: "navigation",
          proceed() {
            left++;
          },
        });
        await el.updateComplete;
        const questions = el.shadowRoot!.querySelectorAll("wt-unsaved-changes");
        expect(questions).toHaveLength(1);
        const question = questions[0]!;
        await question.updateComplete;
        const modal = question.shadowRoot!.querySelector("wt-modal")!;
        await modal.updateComplete;
        expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
        expect(question.heading).toBe(
          locale === "en-GB" ? "Discard unsaved changes?" : setupEs["unsaved.heading"],
        );
        expect(question.message).toBe(
          locale === "en-GB"
            ? "Your changes have not been saved."
            : "Tus cambios no se han guardado.",
        );
        expect(question.keepLabel).toBe(locale === "en-GB" ? "Keep editing" : "Seguir editando");
        expect(question.discardLabel).toBe(
          locale === "en-GB" ? "Discard changes" : "Descartar cambios",
        );
        question.shadowRoot!.querySelector<HTMLElement>(`[data-choice="${decision}"]`)!.click();
        expect(await pending).toBe(decision === "keep" ? "kept" : "proceeded");
        expect(left).toBe(decision === "keep" ? 0 : 1);
        expect(draft).toBe(decision === "keep" ? "Edited" : "Original");
        scope.dispose();
      });
    }
  }
});

it.each([
  [
    "en-GB",
    "This configuration export wasn't imported, because it refers to a deleted department or service zone. Correct this on the original box, then download a new configuration export.",
  ],
  ["es-ES", setupEs["shell.configuration.department_deleted"]],
] as const)(
  "explains a deleted-department export refusal without staging it (%s)",
  async (locale, sentence) => {
    try {
      const el = await mountSetupApp(
        stubApi({
          stageConfiguration: vi.fn().mockRejectedValue({
            code: "setup.request_invalid",
            params: { field: "departments.active" },
            status: 400,
          }),
        }),
      );
      setLocale(locale);
      configurationRequest(el, new File(["encrypted"], "prepared.waitron-config"), "passphrase");
      await flush(el);
      expect(await bottomOf(await screenHost(el, "live-source"))).toBe(sentence);
      expect(readDraft(el).configurationImport).toBeUndefined();
    } finally {
      setLocale("en-GB");
    }
  },
);

describe("Prepare and Live email setup journey", () => {
  const email = {
    server: "smtp.example.com",
    port: 587,
    encryption: "starttls" as const,
    user: "venue",
    password: "secret",
    from: "invoices@example.com",
  };
  it("collects email after venue details outside the certificate territory", async () => {
    const el = await mountSetupApp();
    goto(el, "venue");
    patch(el, { mode: "live", venue: { fiscalTerritory: "ES-other" } });
    advance(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-email]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).toBeNull();
  });
  it.each(["ES-common", "ES-other"])(
    "Prepare visits Email and returns to venue in %s",
    async (fiscalTerritory) => {
      const el = await mountSetupApp();
      goto(el, "venue");
      patch(el, { mode: "prepare", venue: { fiscalTerritory } } as DeepPartial<ProvisionBody>);
      advance(el);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=screen-email]")).not.toBeNull();
      const screen = await screenHost(el, "email");
      screen.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=screen-venue]")).not.toBeNull();
      goto(el, "review");
      await flush(el);
      const review = await screenHost(el, "review");
      review.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=screen-email]")).not.toBeNull();
    },
  );
  it("development Prepare goes directly to review without an SMTP draft", async () => {
    const el = await mountSetupApp(
      stubApi({
        getStatus: vi.fn().mockResolvedValue({
          provisioned: false,
          environment: "preproduction",
          developmentMode: true,
          needs: ["venue"],
        }),
      }),
    );
    goto(el, "venue");
    patch(el, { mode: "prepare" });
    advance(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
    expect(assembleBody({ mode: "prepare" }).email).toBeUndefined();
  });
  it.each(["live", "prepare"] as const)(
    "tests the current draft and includes it in final %s provisioning",
    async (mode) => {
      const runEmailTest = vi.fn().mockResolvedValue({ accepted: true }),
        provision = vi.fn().mockResolvedValue({ provisioned: true, restarting: true });
      const el = await mountSetupApp(stubApi({ runEmailTest, provision }));
      patch(el, { mode, email, venue: { admin: { email: "admin@example.com" } } });
      goto(el, "email" as Screen);
      await flush(el);
      const screen = await screenHost(el, "email" as Screen);
      screen.shadowRoot!.querySelector<HTMLElement>("[data-test=test]")!.click();
      await flush(el);
      expect(runEmailTest).toHaveBeenCalledWith(email, "admin@example.com", mode);
      screen.shadowRoot!.querySelector<HTMLElement>("[data-test=next]")!.click();
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=screen-review]")).not.toBeNull();
      provisionRequest(el);
      await flush(el);
      expect(provision.mock.calls[0]![0].email).toEqual(email);
    },
  );
  it.each(["demo"] as const)("omits stale SMTP settings in %s", (mode) => {
    expect(assembleBody({ mode, email }).email).toBeUndefined();
  });
  it("routes a final required-email refusal back to Email", async () => {
    const el = await mountSetupApp(
      stubApi({
        provision: vi
          .fn()
          .mockRejectedValue({ code: "setup.email_required", params: { field: "email" } }),
      }),
    );
    patch(el, { mode: "prepare" });
    goto(el, "review");
    await flush(el);
    provisionRequest(el);
    await flush(el);
    const screen = await screenHost(el, "email" as Screen);
    expect(screen.shadowRoot!.querySelector("wt-form-actions")!.getAttribute("error")).toContain(
      "test message",
    );
  });
});

describe("first setup owner refusals", () => {
  it("explains an insecure recovery connection and ends at Reload", async () => {
    const restoreFromBucket = vi
      .fn()
      .mockRejectedValue({ code: "setup.connection_insecure", params: {}, status: 403 });
    const el = await mountSetupApp(stubApi({ restoreFromBucket }));
    bucketRequest(el);
    await flush(el);
    await flush(el);
    expect(restoreFromBucket).toHaveBeenCalledOnce();
    await expectEndsAtReload(
      el,
      "provisioning",
      "[data-error]",
      "This page isn't using a secure connection, so this box refused this request. Open this page at an address that starts with https://, then try again.",
      "en-GB",
    );
  });

  it.each(
    (
      [
        ["provision", "provision", (el: SetupApp) => provisionRequest(el)],
        ["finishJoin", "provision", (el: SetupApp) => finishJoining(el)],
        ["restoreFromBucket", "restore", (el: SetupApp) => bucketRequest(el)],
        [
          "restore",
          "restore",
          (el: SetupApp) =>
            restoreRequest(el, {
              file: driveChoice(DRIVE_BACKUP),
              masterKey: "k",
            }),
        ],
        [
          "startCloudRecovery",
          "restore",
          async (el: SetupApp) => {
            goto(el, "cloud-restore");
            await flush(el);
            cloudRecoveryAction(el, "start");
          },
        ],
      ] as const
    ).flatMap(([request, kind, send]) =>
      (
        [
          "setup.owner_required",
          "setup.attempt_uncertain",
          ...(kind === "restore" ? (["setup.attempt_conflict"] as const) : []),
        ] as const
      ).map((code) => [request, code, kind, send] as const),
    ),
  )(
    "%s refused %s ends with Reload as the only action, and Reload shows what the server then holds, in both languages",
    async (request, code, kind, send) => {
      for (const locale of ["en-GB", "es-ES"]) {
        try {
          const refused = vi.fn().mockRejectedValue({ code, params: {}, status: 409 });
          const el = await mountSetupApp(stubApi({ [request]: refused }));
          setLocale(locale);
          await send(el);
          await flush(el);
          await flush(el);
          expect(refused).toHaveBeenCalledOnce();
          await expectEndsAtReload(
            el,
            "provisioning",
            "[data-error]",
            firstSetupHeldWords(code, kind, locale),
            locale,
          );
        } finally {
          setLocale("en-GB");
        }
      }
      await reloadAfter(code);
    },
  );
  const cases = [
    ["setup.owner_required", ...SETUP_NOT_ACCEPTED],
    [
      "setup.attempt_conflict",
      "This request wasn't carried out. This setup may have changed after this page last read it. Reload this page to see how far this setup has got.",
      setupEs["shell.first_setup.attempt_conflict"],
    ],
    ["setup.attempt_uncertain", ...FIRST_SETUP_HELD.provision],
    [
      "setup.attempt_invalid",
      "This box couldn't read or save its record of this setup, so this step has stopped. Reload this page. If this message comes back, open this page in a new tab.",
      setupEs["shell.first_setup.attempt_invalid"],
    ],
  ] as const;
  it.each(cases)(
    "shows %s without an activation retry in both languages",
    async (code, english, spanish) => {
      for (const [locale, sentence] of [
        ["en-GB", english],
        ["es-ES", spanish],
      ]) {
        try {
          const el = await mountSetupApp(
            stubApi({ provision: vi.fn().mockRejectedValue({ code, params: {} }) }),
          );
          setLocale(locale!);
          provisionRequest(el);
          await flush(el);
          expect(await screenText(el, "provisioning", "[data-error]")).toBe(sentence);
          const screen = await screenHost(el, "provisioning");
          expect(screen.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
          expect(screen.shadowRoot!.querySelector("[data-test=reload]")).not.toBeNull();
        } finally {
          setLocale("en-GB");
        }
      }
    },
  );
  it.each([
    [
      "en-GB",
      "This box can no longer read the configuration export you imported, so this setup can't continue. Reload this page to see how to continue.",
      "Reload",
    ],
    ["es-ES", setupEs["shell.first_setup.configuration_unreadable"], "Recargar"],
  ] as const)(
    "says that provisioning cannot read the imported configuration export (%s)",
    async (locale, sentence, reload) => {
      try {
        const provision = vi
          .fn()
          .mockRejectedValue({ code: "setup.configuration_unreadable", params: {}, status: 422 });
        const el = await mountSetupApp(stubApi({ provision }));
        setLocale(locale);
        provisionRequest(el);
        await flush(el);
        expect(await screenText(el, "provisioning", "[data-error]")).toBe(sentence);
        const screen = await screenHost(el, "provisioning");
        expect(screen.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
        expect(screen.shadowRoot!.querySelector("[data-test=reload]")?.textContent?.trim()).toBe(
          reload,
        );
        expect(
          [...screen.shadowRoot!.querySelectorAll("wt-button")].map((b) =>
            b.getAttribute("data-test"),
          ),
        ).toEqual(["reload"]);
      } finally {
        setLocale("en-GB");
      }
    },
  );
  it("shows a stored series pick found taken at activation as a fault in Waitron, without a retry, in both languages", async () => {
    for (const [locale, sentence] of [
      [
        "en-GB",
        "Setup couldn't finish, because the name Waitron chose for this installation is already in use. This is a fault in Waitron. Reload this page to see how to continue.",
      ],
      ["es-ES", setupEs["shell.first_setup.series_minute_taken"]],
    ]) {
      try {
        const el = await mountSetupApp(
          stubApi({
            provision: vi.fn().mockRejectedValue({
              code: "sif.allocation_invalid",
              params: { reason: "minute_in_use" },
            }),
          }),
        );
        setLocale(locale!);
        provisionRequest(el);
        await flush(el);
        expect(await screenText(el, "provisioning", "[data-error]")).toBe(sentence);
        const screen = await screenHost(el, "provisioning");
        expect(screen.shadowRoot!.querySelector("[data-test=retry]")).toBeNull();
        expect(screen.shadowRoot!.querySelector("[data-test=reload]")).not.toBeNull();
      } finally {
        setLocale("en-GB");
      }
    }
  });
  it("keeps the general provisioning failure for another series refusal", async () => {
    const el = await mountSetupApp(
      stubApi({
        provision: vi.fn().mockRejectedValue({
          code: "sif.allocation_invalid",
          params: { reason: "second_clock_missing" },
        }),
      }),
    );
    provisionRequest(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).toBe(
      "Request unsuccessful, please try again.",
    );
  });
});

describe("a recovery request refused because another setup holds the server", () => {
  const fiscalPreview = {
    sourceId: "selected-copy",
    activationSourceId: "archive-digest",
    createdAt: "2026-10-17T12:30:00Z",
    environment: "production",
    nodeId: "node-1",
    nodeRecoveryKeyName: "Main box",
    taxpayer: { legalName: "Olive SL", taxId: "B12345674" },
    venueName: "Central",
    fiscalSelection: {
      module: "fiscal-verifactu",
      country: "ES",
      fiscalTerritory: "common",
      timeZone: "Europe/Madrid",
    },
  };
  const refusal = (code: string) => Response.json({ error: { code } }, { status: 409 });
  type Source = "archive" | "bucket" | "cloud";
  type Refused = "preview" | "stage" | "preparation";
  const cloudPoint = {
    requestId: "b6cbaee9-ee8b-4da5-b023-900547debb94",
    code: "12345678",
    openCloudUrl: "https://cloud.example.test/recover",
    expiresAt: "2026-09-24T12:00:00.000Z",
    state: "approved" as const,
    point: {
      id: "3a1d5560-c5bd-407a-b596-e63fbe2600d5",
      venueId: "a7f570e8-e510-49eb-b1a7-096ff72171f5",
      capturedAt: "2026-09-24T10:00:00.000Z",
      modules: { core: 1 },
    },
  };

  /** The setup app on a server whose recovery routes run through the real client and refuse `refused`. */
  async function recoveryApp(
    source: Source,
    refused: Refused,
    code = "setup.attempt_conflict",
    extra: Partial<Record<keyof SetupApi, unknown>> = {},
  ) {
    const conflict = () => refusal(code);
    const calls: string[] = [];
    const transport = vi.fn<typeof fetch>(async (url) => {
      const path = new URL(String(url), "http://box.test").pathname;
      calls.push(path);
      if (path.endsWith("/preview"))
        return refused === "preview" ? conflict() : Response.json(fiscalPreview);
      if (path.endsWith("/recovery/stage"))
        return refused === "stage"
          ? conflict()
          : Response.json({ stagedId: "5c1d6c43-4f61-4c4a-9e0b-0a8f2f8d9a11" });
      if (path.endsWith("/recovery/stage/discard")) return conflict();
      if (path.endsWith("/recovery/source-check")) return Response.json({ status: "clear" });
      if (path.endsWith("/recovery/preparation")) return conflict();
      throw new Error("unexpected URL " + path);
    });
    const recovery = new SetupApi("", transport);
    const real = (name: keyof SetupApi) =>
      (recovery[name] as (...args: unknown[]) => unknown).bind(recovery);
    const el = await mountSetupApp(
      stubApi({
        previewRestore: real("previewRestore"),
        previewBucketRestore: real("previewBucketRestore"),
        previewCloudRestore: real("previewCloudRestore"),
        stageRecovery: real("stageRecovery"),
        checkRecoverySource: real("checkRecoverySource"),
        prepareRecovery: real("prepareRecovery"),
        discardStagedRecovery: real("discardStagedRecovery"),
        cloudRecoveryStatus: vi.fn().mockResolvedValue(cloudPoint),
        ...extra,
      }),
    );
    const screen: Screen =
      source === "archive" ? "restore" : source === "bucket" ? "restore-bucket" : "cloud-restore";
    goto(el, screen);
    await flush(el);
    if (source === "cloud") {
      cloudRecoveryAction(el, "status");
      await flush(el);
    }
    const host = (await screenHost(el, screen)) as HTMLElement & Record<string, unknown>;
    if (source === "archive") {
      host.file = driveChoice(DRIVE_BACKUP);
      host.masterKey = "archive password";
    } else if (source === "bucket") await enterBucket(host);
    else await typeMasterKey(host, MASTER_KEY);
    await (host as unknown as LitElement).updateComplete;
    const copy = host.shadowRoot!.querySelector<LitElement>("setup-recovery-copy")!;
    await copy.updateComplete;
    return { el, host, copy, calls };
  }

  /** The check page, drawn once Review backup answers. */
  const checkOf = (copy: LitElement) =>
    copy.shadowRoot!.querySelector<LitElement>("setup-restore-check");

  /** Presses Review backup, then, unless that is refused, Restore backup on the check page. */
  async function pressUntil(host: HTMLElement, refused: Refused) {
    if (refused === "preview")
      host.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
    else await confirmCheckPage(host);
  }

  /** Confirms the check page and returns the fiscal module's entry it waits on. */
  async function checkEntry(host: HTMLElement, copy: LitElement) {
    await confirmCheckPage(host);
    await vi.waitFor(() =>
      expect(checkOf(copy)?.shadowRoot!.querySelector("vf-recovery-hour")).toBeTruthy(),
    );
    return checkOf(copy)!.shadowRoot!.querySelector<
      LitElement & { context: { boxAddress?: string } }
    >("vf-recovery-hour")!;
  }

  it("keeps the existing fiscal restore step when changing from Catalan to Valencian", async () => {
    const prepare = fakeRecoveryBox([92_000]);
    const { host, copy } = await recoveryApp("cloud", "preparation", undefined, {
      prepareRecovery: (_source: unknown, request: Parameters<typeof prepare>[0]) =>
        prepare(request),
    });
    const previous = currentLocale();
    try {
      setLocale("ca-ES");
      const entry = await checkEntry(host, copy);
      const recoveryEntry = () => checkOf(copy)?.shadowRoot?.querySelector("vf-recovery-hour");
      await vi.waitFor(() =>
        expect(entry.shadowRoot?.textContent).toContain("La restauració comença sola d’aquí a"),
      );
      setLocale("ca-ES-valencia");
      await vi.waitFor(() =>
        expect(entry.shadowRoot?.textContent).toContain("La restauració comença sola d’ací a"),
      );
      expect(recoveryEntry()).toBe(entry);
    } finally {
      setLocale(previous);
    }
  });

  it.each([
    ["archive", ["https://192.168.10.10", "https://10.0.0.5"], "https://192.168.10.10"],
    ["bucket", ["https://192.168.10.10"], "https://192.168.10.10"],
    ["cloud", ["https://192.168.10.10"], "https://192.168.10.10"],
    ["archive", [], "https://waitron.local"],
  ] as const)(
    "a %s recovery hands the fiscal form the address the setup discovery gave for this box (%j)",
    async (source, ipUrls, address) => {
      const getDiscovery = vi.fn().mockResolvedValue({
        caDownloadAvailable: false,
        hostnameUrl: "https://waitron.local",
        ipUrls,
      });
      // The check page's entry starts preparing at once; an answer that never comes keeps it on screen.
      const { host, copy } = await recoveryApp(source, "preparation", undefined, {
        getDiscovery,
        prepareRecovery: vi.fn(() => new Promise(() => {})),
      });
      expect((await checkEntry(host, copy)).context.boxAddress).toBe(address);
    },
  );
  it.each([
    ["archive", "preview"],
    ["bucket", "preview"],
    ["cloud", "preview"],
    ["archive", "stage"],
    ["archive", "preparation"],
    ["bucket", "preparation"],
    ["cloud", "preparation"],
  ] as const)(
    "a %s recovery whose %s request is refused ends with Reload as the only action, and Reload shows the setup in the way, in both languages",
    async (source, refused) => {
      for (const locale of ["en-GB", "es-ES"]) {
        try {
          const { el, host, calls } = await recoveryApp(source, refused);
          setLocale(locale);
          await pressUntil(host, refused);
          const route =
            refused === "preview"
              ? "/preview"
              : refused === "stage"
                ? "/recovery/stage"
                : "/recovery/preparation";
          await vi.waitFor(() =>
            expect(calls.filter((path) => path.endsWith(route))).toHaveLength(1),
          );
          await vi.waitFor(() =>
            expect(el.shadowRoot!.querySelector("[data-test=screen-provisioning]")).not.toBeNull(),
          );
          await flush(el);
          await expectEndsAtReload(
            el,
            "provisioning",
            "[data-error]",
            SETUP_CONFLICT[locale === "es-ES" ? 1 : 0],
            locale,
          );
        } finally {
          setLocale("en-GB");
        }
      }
      await reloadOntoHeldFirstSetup();
    },
  );
  /** Every `wt-master-key-input` drawn under `root`, through every shadow root. */
  const keyFields = (root: ParentNode): HTMLElement[] =>
    [...root.querySelectorAll<HTMLElement>("*")].flatMap((node) => [
      ...(node.localName === "wt-master-key-input" ? [node] : []),
      ...(node.shadowRoot ? keyFields(node.shadowRoot) : []),
    ]);
  it.each(["archive", "bucket", "cloud"] as const)(
    "a filing backup's %s restore asks for the master key once, on the page before, and the check page sends that key as nodeRecoverySecret",
    async (source) => {
      const prepareRecovery = vi.fn().mockRejectedValue({ code: "server.internal" });
      const { host, copy } = await recoveryApp(source, "preparation", "server.internal", {
        prepareRecovery,
      });
      await typeMasterKey(host, MASTER_KEY.replaceAll(" ", "").toLowerCase());
      await (host as unknown as LitElement).updateComplete;
      await copy.updateComplete;
      expect(keyFields(host.shadowRoot!)).toEqual([
        host.shadowRoot!.querySelector("[data-test=master-key]"),
      ]);
      const entry = await checkEntry(host, copy);
      await vi.waitFor(() => expect(prepareRecovery).toHaveBeenCalled());
      expect(entry.shadowRoot!.querySelectorAll("wt-master-key-input")).toHaveLength(0);
      expect(keyFields(host.shadowRoot!)).toEqual([]);
      for (const [preparedSource, request] of prepareRecovery.mock.calls) {
        if (source !== "archive") expect(preparedSource).toMatchObject({ masterKey: MASTER_KEY });
        expect((request as { nodeRecoverySecret: string }).nodeRecoverySecret).toBe(MASTER_KEY);
      }
    },
  );
  it.each([
    [
      "en-GB",
      "en",
      {
        code: "promotion.break_glass_invalid",
        params: { masterKeyId: "13b5f8e1798205df", keyNumber: 2, keyName: "2026-11-02 · QZJV" },
        status: 400,
      },
    ],
    [
      "es-ES",
      "es",
      {
        code: "promotion.break_glass_invalid",
        params: { masterKeyId: "13b5f8e1798205df", keyNumber: 2, keyName: "2026-11-02 · QZJV" },
        status: 400,
      },
    ],
    [
      "en-GB",
      "en",
      { code: "setup.request_invalid", params: { field: "nodeRecoverySecret" }, status: 400 },
    ],
  ] as const)(
    "a wrong master key on a filing backup's restore shows under the check page's one key field (%s, %s, %j)",
    async (locale, words, refusal) => {
      try {
        const prepareRecovery = vi.fn().mockRejectedValue(refusal);
        const { host, copy } = await recoveryApp("archive", "preparation", "server.internal", {
          prepareRecovery,
        });
        setLocale(locale);
        await typeMasterKey(host, MASTER_KEY.replaceAll(" ", "").toLowerCase());
        await (host as unknown as LitElement).updateComplete;
        await copy.updateComplete;
        await confirmCheckPage(host);
        await vi.waitFor(() => expect(prepareRecovery).toHaveBeenCalledTimes(1));
        const field = () =>
          checkOf(copy)?.shadowRoot!.querySelector<HTMLElement & { error: string }>(
            "[data-test=other-key]",
          );
        const expected =
          refusal.code === "promotion.break_glass_invalid"
            ? MASTER_KEY_FIELD_WORDS[words].wrongKey("2026-11-02 · QZJV")
            : t("restore.check.master_key");
        await vi.waitFor(() => expect(plain(field()?.error)).toBe(expected));
        expect(keyFields(host.shadowRoot!)).toEqual([field()]);
        // The waiting page and its fiscal form are gone, so no second line shows the refusal.
        expect(checkOf(copy)!.shadowRoot!.querySelector("vf-recovery-hour")).toBeNull();
      } finally {
        setLocale("en-GB");
      }
    },
  );
  /** A preparation route that answers the clock check and makes the series, after `refusals`. */
  function preparing(...refusals: unknown[]) {
    const instant = Date.now();
    return vi.fn(
      async (
        _source: unknown,
        request: { binding: unknown; nodeRecoverySecret: string; proposal: { action: string } },
      ) => {
        if (refusals.length > 0) throw refusals.shift();
        const action = request.proposal.action;
        if (action === "clock-challenge")
          return { id: "challenge", boxInstantMs: instant, expiresInMs: 5000 };
        if (action === "compare-clocks")
          return {
            id: "comparison",
            clock: {
              usable: ["box", "browser", "internet"].map((source) => ({
                source,
                lowerMs: instant,
                upperMs: instant,
              })),
              unavailable: [],
              secondClock: true,
              disagreement: false,
              releaseBlocked: false,
              rangeBlocked: false,
            },
          };
        return {
          status: "selected",
          identity: "0CSQW",
          binding: request.binding,
          input: {
            allocation: {
              installationIdentity: "0CSQW",
              series: [{ code: "A-0CSQW", purpose: "standard" }],
            },
          },
        };
      },
    );
  }
  const PAGE_KEY = encodeMasterKeyCode(new Uint8Array(16).fill(3));
  const NAMED = MASTER_KEY_FIELD_WORDS.en.wrongKey("2026-11-02 · QZJV");
  const NAMED_REFUSAL = {
    code: "promotion.break_glass_invalid",
    params: { keyName: "2026-11-02 · QZJV" },
    status: 400,
  };
  /** The fiscal form's own master-key field, once drawn, and the text field inside it. */
  async function entryKeyField(entry: LitElement) {
    await entry.updateComplete;
    const entryKey = entry.shadowRoot!.querySelector<LitElement>("wt-master-key-input");
    expect(entryKey).not.toBeNull();
    await entryKey!.updateComplete;
    const entryField = entryKey!.shadowRoot!.querySelector<LitElement & { error: string }>(
      '[name="master-key"]',
    )!;
    await entryField.updateComplete;
    return entryField;
  }
  /**
   * A filing backup's restore whose first preparation, sent with the file's master key, the server
   * refuses because the copy's current master key is another one; the fiscal form then draws its
   * own key field.
   */
  async function askedForAnotherKey() {
    const prepareRecovery = preparing(NAMED_REFUSAL);
    const restore = vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true });
    const { host, copy } = await recoveryApp("archive", "preparation", "server.internal", {
      prepareRecovery,
      restore,
    });
    await typeMasterKey(host, PAGE_KEY.replaceAll(" ", "").toLowerCase());
    await (host as unknown as LitElement).updateComplete;
    await copy.updateComplete;
    await confirmCheckPage(host);
    await vi.waitFor(() => expect(prepareRecovery).toHaveBeenCalledTimes(1));
    expect(prepareRecovery.mock.calls[0]![1].nodeRecoverySecret).toBe(PAGE_KEY);
    await vi.waitFor(() =>
      expect(checkOf(copy)!.shadowRoot!.querySelector("[data-test=other-key]")).not.toBeNull(),
    );
    const check = checkOf(copy)!;
    const entryField = await entryKeyField(check);
    return { host, copy, check, entryField, restore, prepareRecovery };
  }
  /** Types the copy's current master key into the check page's other-key field and presses Restore. */
  async function restoreWithOtherKey(check: LitElement) {
    await typeMasterKey(check, MASTER_KEY.replaceAll(" ", "").toLowerCase());
    await check.updateComplete;
    check.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
  }
  it("a filing backup whose preparation is refused naming the copy's current master key asks for that key on the check page, and Restore sends it as nodeRecoverySecret beside the file's master key", async () => {
    const { host, check, entryField, restore, prepareRecovery } = await askedForAnotherKey();
    expect(plain(entryField.error)).toBe(NAMED);
    expect(host.shadowRoot!.querySelector("[data-test=master-key]")).toBeNull();
    expect(keyFields(host.shadowRoot!)).toEqual([
      check.shadowRoot!.querySelector("[data-test=other-key]"),
    ]);
    await restoreWithOtherKey(check);
    await vi.waitFor(() => expect(restore).toHaveBeenCalledTimes(1));
    const [, masterKey, , , credentials] = restore.mock.calls[0]!;
    expect(masterKey).toBe(PAGE_KEY);
    expect(credentials.nodeRecoverySecret).toBe(MASTER_KEY);
    for (const [, request] of prepareRecovery.mock.calls.slice(1))
      expect((request as { nodeRecoverySecret: string }).nodeRecoverySecret).toBe(MASTER_KEY);
  });
  it("a refusal of the key the check page asked for itself shows under that page's field, not the restore screen's", async () => {
    const { host, copy, check, prepareRecovery } = await askedForAnotherKey();
    const calls = prepareRecovery.mock.calls.length;
    prepareRecovery.mockRejectedValueOnce({
      code: "promotion.break_glass_invalid",
      params: { keyName: "2026-11-09 · ABCD" },
      status: 400,
    });
    await restoreWithOtherKey(check);
    await vi.waitFor(() => expect(prepareRecovery).toHaveBeenCalledTimes(calls + 1));
    await vi.waitFor(async () =>
      expect(plain((await entryKeyField(checkOf(copy)!)).error)).toBe(
        MASTER_KEY_FIELD_WORDS.en.wrongKey("2026-11-09 · ABCD"),
      ),
    );
    check.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
    await check.updateComplete;
    expect(check.shadowRoot!.querySelector("[data-test=main]")).not.toBeNull();
    check.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
    await vi.waitFor(() =>
      expect(host.shadowRoot!.querySelector("[data-test=master-key]")).not.toBeNull(),
    );
    await (host as unknown as LitElement).updateComplete;
    const screenField = host.shadowRoot!.querySelector<HTMLElement & { error: string }>(
      "[data-test=master-key]",
    )!;
    expect(screenField.error).toBe("");
  });
  it.each([
    ["archive", "preview", "Request unsuccessful, please try again."],
    ["cloud", "preview", "Request unsuccessful, please try again."],
    ["archive", "stage", "Request unsuccessful, please try again."],
    ["bucket", "preparation", "Request unsuccessful, please try again."],
  ] as const)(
    "a %s recovery whose %s request is refused for another reason keeps the screen and its words",
    async (source, refused, words) => {
      const { el, host, calls } = await recoveryApp(source, refused, "server.internal");
      await pressUntil(host, refused);
      const errors = (root: ParentNode): string[] =>
        [...root.querySelectorAll("*")].flatMap((node) => [
          ...(node.shadowRoot ? errors(node.shadowRoot) : []),
          ...(node.localName === "wt-form-actions"
            ? [(node as HTMLElement & { error: string }).error]
            : []),
        ]);
      await vi.waitFor(() => expect(errors(host.shadowRoot!)).toContain(words));
      expect(
        calls.some((path) =>
          path.endsWith(
            refused === "stage"
              ? "/recovery/stage"
              : refused === "preview"
                ? "/preview"
                : "/recovery/preparation",
          ),
        ),
      ).toBe(true);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=screen-provisioning]")).toBeNull();
    },
  );
});

describe("a finish refused while a clock step's note is unsaved", () => {
  const unsaved = { code: "setup.clock_step_unsaved", params: {}, status: 500 };
  const diskFull = { code: "storage.disk_full", params: {}, status: 507 };
  afterEach(() => setLocale("en-GB"));

  it.each([
    [
      "en-GB",
      "This box's time was set from this device, but the record of that change couldn't be saved, so this step hasn't finished. Try again.",
    ],
    ["es-ES", setupEs["shell.clock_step_unsaved"]],
  ] as const)(
    "provision says what happened and offers Try again, in %s",
    async (locale, expected) => {
      const el = await mountSetupApp(stubApi({ provision: vi.fn().mockRejectedValue(unsaved) }));
      setLocale(locale);
      provisionRequest(el);
      await flush(el);
      expect(await screenText(el, "provisioning", "[data-error]")).toBe(expected);
      const host = await screenHost(el, "provisioning");
      expect(host.shadowRoot!.querySelector("[data-test=retry]")).not.toBeNull();
    },
  );

  it("provision on a full disk says the disk is full and offers Try again", async () => {
    const el = await mountSetupApp(stubApi({ provision: vi.fn().mockRejectedValue(diskFull) }));
    provisionRequest(el);
    await flush(el);
    expect(await screenText(el, "provisioning", "[data-error]")).toBe(
      shellEn["shell.first_setup.disk_full_restart_unknown"],
    );
    const host = await screenHost(el, "provisioning");
    expect(host.shadowRoot!.querySelector("[data-test=retry]")).not.toBeNull();
  });

  it.each([
    [
      { code: "box_host.failed", status: 502, params: { reason: "host_failed" } },
      shellEn["shell.disk_master_key.retry"],
    ],
    [unsaved, shellEn["shell.clock_step_unsaved"]],
    [diskFull, shellEn["shell.first_setup.disk_full_restart_unknown"]],
    [{ ...diskFull, params: { restartDeletesLogs: true } }, shellEn["shell.first_setup.disk_full"]],
  ])(
    "an archive restore refused %o stays on the restore form with its words",
    async (refusal, sentence) => {
      const el = await mountSetupApp(stubApi({ restore: vi.fn().mockRejectedValue(refusal) }));
      restoreRequest(el, {
        file: driveChoice(DRIVE_BACKUP),
        masterKey: "recovery-key",
      });
      await flush(el);
      expect(await bottomOf(await screenHost(el, "restore"))).toBe(sentence);
    },
  );

  it.each([
    [unsaved, shellEn["shell.clock_step_unsaved"]],
    [diskFull, shellEn["shell.first_setup.disk_full_restart_unknown"]],
  ])("a bucket restore refused %o stays on its form with its words", async (refusal, sentence) => {
    const el = await mountSetupApp(
      stubApi({ restoreFromBucket: vi.fn().mockRejectedValue(refusal) }),
    );
    bucketRequest(el);
    await flush(el);
    await flush(el);
    const screen = (await screenHost(el, "restore-bucket")) as SetupRestoreBucketScreen;
    expect(screen.errorMessage).toBe(sentence);
  });

  it.each([
    [unsaved, shellEn["shell.clock_step_unsaved"]],
    [diskFull, shellEn["shell.first_setup.disk_full_restart_unknown"]],
  ])(
    "an adopt refused %o goes back to the connect form with its words",
    async (refusal, sentence) => {
      const el = await mountSetupApp(stubApi({ finishJoin: vi.fn().mockRejectedValue(refusal) }));
      await finishJoining(el);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=screen-connect]")).not.toBeNull();
      const { connectError } = readState(el, ["connectError"]) as { connectError: () => string };
      expect(connectError()).toBe(sentence);
    },
  );
});

it("leaves no strip of scrolled content below a form's held action row in the wizard", async () => {
  const el = await mountSetupApp();
  const form = document.createElement("div");
  form.innerHTML =
    '<div style="height: 3000px">Fields</div><wt-form-actions><button>Save</button></wt-form-actions>';
  wizard(el).append(form);
  const row = form.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    "wt-form-actions",
  )!;
  await row.updateComplete;
  form.scrollIntoView({ block: "start" });
  try {
    const box = row.getBoundingClientRect();
    expect(box.top).toBeGreaterThan(0);
    expect(box.bottom).toBeCloseTo(document.documentElement.clientHeight, 0);
  } finally {
    scrollTo(0, 0);
  }
});

it("opts into native system text scaling where supported", () => {
  const page = new DOMParser().parseFromString(indexHtml, "text/html");
  expect(page.querySelector('meta[name="text-scale"]')?.getAttribute("content")).toBe("scale");
});
