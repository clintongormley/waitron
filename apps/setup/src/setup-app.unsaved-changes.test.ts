import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { leaveCoordinatorFor, type WtFileInput } from "@waitron/ui";
import { SetupApp, type DeepPartial, type Screen } from "./setup-app.js";
import type { ConfigurationPreview, ProvisionBody, SetupApi } from "./api/client.js";
import type { SetupLiveSourceScreen } from "./screens/live-source-screen.js";
import type { SetupAdminScreen } from "./screens/admin-screen.js";
import type { WtInput } from "@waitron/ui/src/components/wt-input.js";
import type { WtUnsavedChanges } from "@waitron/ui/src/components/wt-unsaved-changes.js";
import { chooseFiles, drawnFileName } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { setLocale } from "./i18n/t.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

const initialAdmin = {
  firstNames: "Alba",
  lastNames: "Ramos",
  displayName: "Alba R.",
  email: "alba@example.com",
  password: "initial password",
  pin: "1234",
};
type AdminField = keyof typeof initialAdmin;
type State = { screen: Screen; draft: DeepPartial<ProvisionBody> };

async function mountOnMode() {
  const api = {
    firstSetupStatus: vi.fn().mockResolvedValue({ claimed: false }),
    firstSetupOfferings: vi.fn().mockResolvedValue({ modules: [] }),
    getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: false }),
    getStatus: vi.fn().mockResolvedValue({ environment: "preproduction", needs: ["venue"] }),
    provision: vi.fn().mockResolvedValue({ provisioned: true, restarting: true }),
  } as unknown as SetupApi;
  const { el, host } = await mountWidget<SetupApp>("setup-app", { api });
  await vi.waitFor(() => expect((el as unknown as State).screen).toBe("mode"));
  return { el, api, host };
}

async function mount() {
  const { el, api, host } = await mountOnMode();
  Object.assign(el, {
    draft: { mode: "prepare", venue: { admin: { ...initialAdmin } } },
    screen: "admin",
  });
  await el.updateComplete;
  const admin = el.shadowRoot!.querySelector<SetupAdminScreen>("setup-admin-screen")!;
  await admin.updateComplete;
  return { el, admin, api, host };
}
const field = (admin: SetupAdminScreen, key: AdminField) =>
  admin.shadowRoot!.querySelector<WtInput>(`[data-test=${key}]`)!;
async function edit(admin: SetupAdminScreen, key: AdminField, value: string) {
  field(admin, key).dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value },
      bubbles: true,
      composed: true,
    }),
  );
  await admin.updateComplete;
}
const warning = (el: SetupApp) =>
  el.shadowRoot!.querySelector<WtUnsavedChanges>("wt-unsaved-changes")!;
async function choose(el: SetupApp, decision: "keep" | "discard") {
  warning(el).dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
}
function goto(el: SetupApp, screen: Screen) {
  el.shadowRoot!.querySelector("main")!.dispatchEvent(
    new CustomEvent("setup-goto", {
      detail: { screen },
      bubbles: true,
      composed: true,
    }),
  );
}
function back(admin: SetupAdminScreen) {
  admin.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("setup administrator unsaved changes", () => {
  it.each<AdminField>(["firstNames", "lastNames", "displayName", "email", "password", "pin"])(
    "keeps the edited %s on Back, then discards only after approval",
    async (key) => {
      const { el, admin, api } = await mount();
      await edit(admin, key, `changed ${key}`);
      back(admin);
      await expect.poll(() => warning(el).open).toBe(true);
      expect((el as unknown as State).screen).toBe("admin");
      expect(admin.isConnected).toBe(true);
      expect(field(admin, key).value).toBe(`changed ${key}`);
      expect((el as unknown as State).draft.venue!.admin).toEqual(initialAdmin);
      await choose(el, "keep");
      expect((el as unknown as State).screen).toBe("admin");
      expect(field(admin, key).value).toBe(`changed ${key}`);
      back(admin);
      await expect.poll(() => warning(el).open).toBe(true);
      await choose(el, "discard");
      await expect.poll(() => (el as unknown as State).screen).toBe("mode");
      expect((el as unknown as State).draft.venue!.admin).toEqual(initialAdmin);
      expect(api.provision).not.toHaveBeenCalled();
      expect(unload()).toBe(false);
    },
  );

  it("lets clean and reverted values go Back without asking", async () => {
    const { el, admin } = await mount();
    expect(unload()).toBe(false);
    await edit(admin, "password", "changed password");
    expect(unload()).toBe(true);
    await edit(admin, "password", initialAdmin.password);
    expect(unload()).toBe(false);
    back(admin);
    await expect.poll(() => (el as unknown as State).screen).toBe("mode");
    expect(warning(el).open).toBe(false);
  });

  it("Next patches the exact values without asking and commits the child", async () => {
    const { el, admin, api } = await mount();
    const submitted = {
      ...initialAdmin,
      email: "new@example.com",
      password: "  kept spaces  ",
      pin: "9876",
    };
    await edit(admin, "email", submitted.email);
    await edit(admin, "password", submitted.password);
    await edit(admin, "pin", submitted.pin);
    expect(unload()).toBe(true);
    admin.shadowRoot!.querySelector<HTMLElement>("[data-test=next]")!.click();
    await expect.poll(() => (el as unknown as State).screen).toBe("venue");
    expect((el as unknown as State).draft.venue!.admin).toEqual(submitted);
    expect(warning(el).open).toBe(false);
    expect(api.provision).not.toHaveBeenCalled();
  });

  it("invalid Next retains the typed values and Back still asks", async () => {
    const { el, admin } = await mount();
    await edit(admin, "password", "");
    admin.shadowRoot!.querySelector<HTMLElement>("[data-test=next]")!.click();
    await admin.updateComplete;
    expect((el as unknown as State).screen).toBe("admin");
    expect(warning(el).open).toBe(false);
    back(admin);
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "keep");
    expect(field(admin, "password").value).toBe("");
  });

  it("does not change the pending destination on a repeated route request", async () => {
    const { el, admin } = await mount();
    await edit(admin, "email", "changed@example.com");
    back(admin);
    await expect.poll(() => warning(el).open).toBe(true);
    goto(el, "role");
    await choose(el, "discard");
    await expect.poll(() => (el as unknown as State).screen).toBe("mode");
  });

  it("a new edit invalidates an unanswered Back question", async () => {
    const { el, admin } = await mount();
    await edit(admin, "password", "first edit");
    back(admin);
    await expect.poll(() => warning(el).open).toBe(true);
    const oldWarning = warning(el);
    await edit(admin, "password", "newer edit");
    await expect.poll(() => warning(el).open).toBe(false);
    oldWarning.dispatchEvent(
      new CustomEvent("wt-unsaved-choice", {
        detail: { decision: "discard" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    expect((el as unknown as State).screen).toBe("admin");
    expect(field(admin, "password").value).toBe("newer edit");
  });

  it("background draft updates and reconnect retain the original child baseline", async () => {
    const { el, admin, host } = await mount();
    await edit(admin, "email", "edited@example.com");
    (el as unknown as State).draft = {
      mode: "prepare",
      venue: { admin: { ...initialAdmin, email: "background@example.com" } },
    };
    await el.updateComplete;
    expect(field(admin, "email").value).toBe("edited@example.com");
    el.remove();
    expect(unload()).toBe(false);
    host.append(el);
    await el.updateComplete;
    await admin.updateComplete;
    expect(leaveCoordinatorFor(admin)!.isDirty()).toBe(true);
    back(admin);
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "keep");
    expect(field(admin, "email").value).toBe("edited@example.com");
  });

  it("same-step navigation keeps the edited child without asking", async () => {
    const { el, admin } = await mount();
    await edit(admin, "email", "edited@example.com");
    goto(el, "admin");
    await el.updateComplete;
    expect(warning(el).open).toBe(false);
    expect(admin.isConnected).toBe(true);
    expect(field(admin, "email").value).toBe("edited@example.com");
  });
  it("Escape on the native warning retains the administrator and returns focus to Back", async () => {
    const { el, admin } = await mount();
    const input = field(admin, "password").shadowRoot!.querySelector("input")!;
    await userEvent.fill(input, "native edited password");
    await userEvent.click(page.getByRole("button", { name: "Back", exact: true }));
    await expect.poll(() => warning(el).open).toBe(true);
    const nativeWarning = warning(el)
      .shadowRoot!.querySelector("wt-modal")!
      .shadowRoot!.querySelector("dialog")!;
    await expect.poll(() => nativeWarning.open).toBe(true);
    const closed = new Promise((resolve) =>
      warning(el)
        .shadowRoot!.querySelector("wt-modal")!
        .addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await expect.poll(() => warning(el).open).toBe(false);
    await expect.poll(() => nativeWarning.open).toBe(false);
    expect((el as unknown as State).screen).toBe("admin");
    expect(input.value).toBe("native edited password");
    const backButton = admin
      .shadowRoot!.querySelector("[data-test=back]")!
      .shadowRoot!.querySelector("button")!;
    const focused = () => {
      let active = document.activeElement;
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
      return active;
    };
    await expect.poll(focused).toBe(backButton);
  });

  it.each([false, true])(
    "Next invalidates an unanswered Back before moving the committed child into venue (repeated route: %s)",
    async (repeat) => {
      const { el, admin } = await mount();
      await edit(admin, "email", "submitted@example.com");
      back(admin);
      await expect.poll(() => warning(el).open).toBe(true);
      if (repeat) {
        goto(el, "role");
        await el.updateComplete;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      admin.shadowRoot!.querySelector<HTMLElement>("[data-test=next]")!.click();
      await expect.poll(() => (el as unknown as State).screen).toBe("venue");
      await expect.poll(() => warning(el).open).toBe(false);
      await choose(el, "discard");
      expect((el as unknown as State).screen).toBe("venue");
      expect((el as unknown as State).draft.venue!.admin).toEqual({
        ...initialAdmin,
        email: "submitted@example.com",
      });
    },
  );

  it("disconnect aborts the warning and ignores departed fields", async () => {
    const { el, admin } = await mount();
    await edit(admin, "password", "retained edit");
    back(admin);
    await expect.poll(() => warning(el).open).toBe(true);
    el.remove();
    await expect.poll(() => warning(el).open).toBe(false);
    await edit(admin, "password", "departed input");
    await choose(el, "discard");
    expect((el as unknown as State).screen).toBe("admin");
    expect(field(admin, "password").value).toBe("retained edit");
    expect(unload()).toBe(false);
  });
});

function patchRoot(el: SetupApp, patch: DeepPartial<ProvisionBody>) {
  el.shadowRoot!.querySelector("main")!.dispatchEvent(
    new CustomEvent("setup-patch", { detail: { patch }, bubbles: true, composed: true }),
  );
}
function submitRoot(el: SetupApp) {
  el.shadowRoot!.querySelector("main")!.dispatchEvent(
    new CustomEvent("provision-requested", { bubbles: true, composed: true }),
  );
}
async function nextEditedAdmin() {
  const mounted = await mount();
  await edit(mounted.admin, "email", "submitted@example.com");
  mounted.admin.shadowRoot!.querySelector<HTMLElement>("[data-test=next]")!.click();
  await expect.poll(() => (mounted.el as unknown as State).screen).toBe("venue");
  return mounted;
}

async function modeDraft(mode: "demo" | "prepare" | "live" = "prepare") {
  const mounted = await mount();
  (mounted.el as unknown as State).draft.mode = mode;
  await edit(mounted.admin, "email", "submitted@example.com");
  mounted.admin.shadowRoot!.querySelector<HTMLElement>("[data-test=next]")!.click();
  await expect
    .poll(() => (mounted.el as unknown as State).screen)
    .toBe(mode === "live" ? "cert" : "venue");
  patchRoot(mounted.el, {
    venue: {
      legalName: "Casa Alba",
      taxId: "B12345674",
      seriesCode: "SALE",
      correctiveSeriesCode: "CREDIT",
      dayCutover: "04:00",
      invoiceLocales: ["es-ES", "en-GB"],
    },
  });
  goto(mounted.el, "mode");
  await expect.poll(() => (mounted.el as unknown as State).screen).toBe("mode");
  const modeScreen = mounted.el.shadowRoot!.querySelector("setup-mode-screen")!;
  await modeScreen.updateComplete;
  return { ...mounted, modeScreen };
}

function modeChoice(modeScreen: HTMLElement, choice: string) {
  modeScreen.shadowRoot!.querySelector<HTMLElement>(`[data-test=${choice}]`)!.click();
}

function authoredDraft(mode: "demo" | "prepare" | "live"): DeepPartial<ProvisionBody> {
  return {
    mode,
    venue: {
      admin: { ...initialAdmin, email: "submitted@example.com" },
      legalName: "Casa Alba",
      taxId: "B12345674",
      seriesCode: "SALE",
      correctiveSeriesCode: "CREDIT",
      dayCutover: "04:00",
      invoiceLocales: ["es-ES", "en-GB"],
    },
  };
}

describe("setup mode leaves the root draft", () => {
  it.each([
    ["prepare", "demo"],
    ["demo", "prepare"],
  ] as const)("asks before %s becomes %s and clears any root values", async (from, to) => {
    const { el, modeScreen, api } = await modeDraft(from);
    modeChoice(modeScreen, `choose-${to}`);
    await expect.poll(() => warning(el).open).toBe(true);
    expect((el as unknown as State).screen).toBe("mode");
    expect((el as unknown as State).draft).toEqual(authoredDraft(from));
    await choose(el, "keep");
    expect((el as unknown as State).draft).toEqual(authoredDraft(from));
    expect(modeScreen.isConnected).toBe(true);
    expect(unload()).toBe(true);
    modeChoice(modeScreen, `choose-${to}`);
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "discard");
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect((el as unknown as State).draft).toEqual({
      mode: to,
      venue: { admin: initialAdmin },
    });
    expect(api.provision).not.toHaveBeenCalled();
  });

  it("Join or recover asks before abandoning a root draft", async () => {
    const { el, modeScreen, api } = await modeDraft();
    modeChoice(modeScreen, "choose-existing");
    await expect.poll(() => warning(el).open).toBe(true);
    expect((el as unknown as State).screen).toBe("mode");
    expect((el as unknown as State).draft).toEqual(authoredDraft("prepare"));
    await choose(el, "keep");
    expect((el as unknown as State).screen).toBe("mode");
    expect(unload()).toBe(true);
    modeChoice(modeScreen, "choose-existing");
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "discard");
    await expect.poll(() => (el as unknown as State).screen).toBe("role");
    expect((el as unknown as State).draft).toEqual({
      mode: "prepare",
      venue: { admin: initialAdmin },
    });
    expect(unload()).toBe(false);
    expect(api.provision).not.toHaveBeenCalled();
  });

  it.each([
    ["choose-join-spare", "connect"],
    ["choose-recover", "role"],
  ] as const)(
    "with another box found, %s asks before abandoning a root draft, then opens %s",
    async (choice, destination) => {
      const { el, modeScreen, api } = await modeDraft();
      Object.assign(el, { otherBoxFound: true });
      await el.updateComplete;
      await modeScreen.updateComplete;
      modeChoice(modeScreen, choice);
      await expect.poll(() => warning(el).open).toBe(true);
      expect((el as unknown as State).screen).toBe("mode");
      await choose(el, "keep");
      expect((el as unknown as State).screen).toBe("mode");
      expect((el as unknown as State).draft).toEqual(authoredDraft("prepare"));
      modeChoice(modeScreen, choice);
      await expect.poll(() => warning(el).open).toBe(true);
      await choose(el, "discard");
      await expect.poll(() => (el as unknown as State).screen).toBe(destination);
      expect(unload()).toBe(false);
      expect(api.provision).not.toHaveBeenCalled();
    },
  );

  it("the connection screen's Join or recover asks before abandoning a root draft", async () => {
    const { el, api } = await modeDraft();
    goto(el, "connection");
    await expect.poll(() => (el as unknown as State).screen).toBe("connection");
    const connection = el.shadowRoot!.querySelector("setup-connection-screen")!;
    await connection.updateComplete;
    connection.shadowRoot!.querySelector<HTMLElement>("[data-test=join]")!.click();
    await expect.poll(() => warning(el).open).toBe(true);
    expect((el as unknown as State).screen).toBe("connection");
    await choose(el, "keep");
    expect((el as unknown as State).screen).toBe("connection");
    expect((el as unknown as State).draft).toEqual(authoredDraft("prepare"));
    connection.shadowRoot!.querySelector<HTMLElement>("[data-test=join]")!.click();
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "discard");
    await expect.poll(() => (el as unknown as State).screen).toBe("role");
    expect(api.provision).not.toHaveBeenCalled();
  });

  it("the Live safety confirmation asks before replacing a Demo draft", async () => {
    const { el, modeScreen } = await modeDraft("demo");
    modeChoice(modeScreen, "choose-live");
    await modeScreen.updateComplete;
    expect(warning(el).open).toBe(false);
    modeScreen
      .shadowRoot!.querySelector("[data-test=understand]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { checked: true }, bubbles: true, composed: true }),
      );
    await modeScreen.updateComplete;
    modeChoice(modeScreen, "confirm-live");
    await expect.poll(() => warning(el).open).toBe(true);
    expect((el as unknown as State).draft).toEqual(authoredDraft("demo"));
    await choose(el, "keep");
    expect(modeScreen.shadowRoot!.querySelector("[data-test=live-warning]")).not.toBeNull();
    expect((el as unknown as State).draft).toEqual(authoredDraft("demo"));
    modeChoice(modeScreen, "confirm-live");
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "discard");
    await expect.poll(() => (el as unknown as State).screen).toBe("live-source");
    expect((el as unknown as State).draft).toEqual({
      mode: "live",
      venue: { admin: initialAdmin },
    });
  });

  it("repeated mode choices cannot replace the pending destination", async () => {
    const { el, modeScreen } = await modeDraft();
    modeChoice(modeScreen, "choose-demo");
    await expect.poll(() => warning(el).open).toBe(true);
    modeChoice(modeScreen, "choose-existing");
    modeChoice(modeScreen, "choose-prepare");
    await el.updateComplete;
    expect((el as unknown as State).screen).toBe("mode");
    expect((el as unknown as State).draft).toEqual(authoredDraft("prepare"));
    await choose(el, "discard");
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect((el as unknown as State).draft.mode).toBe("demo");
  });

  it("unchanged mode and Prepare to Live retain the root without asking", async () => {
    const { el, modeScreen } = await modeDraft();
    modeChoice(modeScreen, "choose-prepare");
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect((el as unknown as State).draft).toEqual(authoredDraft("prepare"));
    expect(warning(el).open).toBe(false);
    goto(el, "mode");
    await expect.poll(() => (el as unknown as State).screen).toBe("mode");
    const nextMode = el.shadowRoot!.querySelector("setup-mode-screen")!;
    await nextMode.updateComplete;
    modeChoice(nextMode, "choose-live");
    await nextMode.updateComplete;
    nextMode
      .shadowRoot!.querySelector("[data-test=understand]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { checked: true }, bubbles: true, composed: true }),
      );
    await nextMode.updateComplete;
    modeChoice(nextMode, "confirm-live");
    await expect.poll(() => (el as unknown as State).screen).toBe("live-source");
    expect((el as unknown as State).draft).toEqual(authoredDraft("live"));
    expect(warning(el).open).toBe(false);
    expect(unload()).toBe(true);
  });

  it("leaving the connection screen invalidates its Join question before restoring root values", async () => {
    const { el } = await modeDraft();
    goto(el, "connection");
    await expect.poll(() => (el as unknown as State).screen).toBe("connection");
    const connection = el.shadowRoot!.querySelector("setup-connection-screen")!;
    await connection.updateComplete;
    connection.shadowRoot!.querySelector<HTMLElement>("[data-test=join]")!.click();
    await expect.poll(() => warning(el).open).toBe(true);
    Object.assign(el, { screen: "mode" });
    await el.updateComplete;
    expect(connection.isConnected).toBe(false);
    await expect.poll(() => warning(el).open).toBe(false);
    await choose(el, "discard");
    expect((el as unknown as State).screen).toBe("mode");
    expect((el as unknown as State).draft).toEqual(authoredDraft("prepare"));
    expect(unload()).toBe(true);
  });

  it("replacing the mode screen invalidates its question before restoring root values", async () => {
    const { el, modeScreen } = await modeDraft();
    modeChoice(modeScreen, "choose-demo");
    await expect.poll(() => warning(el).open).toBe(true);
    Object.assign(el, { screen: "role" });
    await el.updateComplete;
    expect(modeScreen.isConnected).toBe(false);
    await expect.poll(() => warning(el).open).toBe(false);
    await choose(el, "discard");
    expect((el as unknown as State).screen).toBe("role");
    expect((el as unknown as State).draft).toEqual(authoredDraft("prepare"));
    expect(unload()).toBe(true);
  });

  it("cancelling the Live stage invalidates its unanswered mode choice", async () => {
    const { el, modeScreen } = await modeDraft("demo");
    modeChoice(modeScreen, "choose-live");
    await modeScreen.updateComplete;
    modeScreen
      .shadowRoot!.querySelector("[data-test=understand]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { checked: true }, bubbles: true, composed: true }),
      );
    await modeScreen.updateComplete;
    modeChoice(modeScreen, "confirm-live");
    await expect.poll(() => warning(el).open).toBe(true);
    modeChoice(modeScreen, "live-cancel");
    await expect.poll(() => warning(el).open).toBe(false);
    await choose(el, "discard");
    expect((el as unknown as State).screen).toBe("mode");
    expect((el as unknown as State).draft).toEqual(authoredDraft("demo"));
    expect(modeScreen.shadowRoot!.querySelector("[data-test=choose-demo]")).not.toBeNull();
  });

  it("native warning Escape keeps root values and returns focus to the mode choice", async () => {
    const { el, modeScreen } = await modeDraft();
    const row = modeScreen.shadowRoot!.querySelector<HTMLElement>("[data-test=choose-demo]")!;
    const button = row.shadowRoot!.querySelector("button")!;
    await userEvent.click(button);
    await expect.poll(() => warning(el).open).toBe(true);
    const modal = warning(el).shadowRoot!.querySelector("wt-modal")!;
    await expect.poll(() => modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    const closed = new Promise((resolve) =>
      warning(el)
        .shadowRoot!.querySelector("wt-modal")!
        .addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await expect.poll(() => warning(el).open).toBe(false);
    expect((el as unknown as State).draft).toEqual(authoredDraft("prepare"));
    expect((el as unknown as State).screen).toBe("mode");
    await expect.poll(() => row.shadowRoot!.activeElement).toBe(button);
  });

  it("clean mode choices do not ask or invent a draft", async () => {
    const { el } = await mount();
    goto(el, "mode");
    await expect.poll(() => (el as unknown as State).screen).toBe("mode");
    const modeScreen = el.shadowRoot!.querySelector("setup-mode-screen")!;
    await modeScreen.updateComplete;
    modeChoice(modeScreen, "choose-existing");
    await expect.poll(() => (el as unknown as State).screen).toBe("role");
    expect(warning(el).open).toBe(false);
    expect((el as unknown as State).draft).toEqual({
      mode: "prepare",
      venue: { admin: initialAdmin },
    });
    expect(unload()).toBe(false);
  });

  it("selecting Demo again retains authored Demo values without asking", async () => {
    const { el, modeScreen } = await modeDraft("demo");
    modeChoice(modeScreen, "choose-demo");
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect((el as unknown as State).draft).toEqual(authoredDraft("demo"));
    expect(warning(el).open).toBe(false);
    expect(unload()).toBe(true);
  });

  it("Live to Prepare retains authored values without asking", async () => {
    const { el, modeScreen } = await modeDraft("live");
    modeChoice(modeScreen, "choose-prepare");
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect((el as unknown as State).draft).toEqual(authoredDraft("prepare"));
    expect(warning(el).open).toBe(false);
    expect(unload()).toBe(true);
  });

  it("a changed root invalidates an unanswered mode choice without discarding newer values", async () => {
    const { el, modeScreen } = await modeDraft();
    modeChoice(modeScreen, "choose-demo");
    await expect.poll(() => warning(el).open).toBe(true);
    patchRoot(el, { venue: { legalName: "Newer restaurant" } });
    await expect.poll(() => warning(el).open).toBe(false);
    await choose(el, "discard");
    expect((el as unknown as State).screen).toBe("mode");
    expect((el as unknown as State).draft).toEqual({
      ...authoredDraft("prepare"),
      venue: { ...authoredDraft("prepare").venue, legalName: "Newer restaurant" },
    });
    expect(unload()).toBe(true);
  });

  it("disconnect and reconnect cannot apply a departed mode answer", async () => {
    const { el, modeScreen, host } = await modeDraft();
    modeChoice(modeScreen, "choose-demo");
    await expect.poll(() => warning(el).open).toBe(true);
    el.remove();
    await expect.poll(() => warning(el).open).toBe(false);
    host.appendChild(el);
    await el.updateComplete;
    await choose(el, "discard");
    expect((el as unknown as State).screen).toBe("mode");
    expect((el as unknown as State).draft).toEqual(authoredDraft("prepare"));
    expect(unload()).toBe(true);
    modeChoice(modeScreen, "choose-demo");
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "discard");
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
  });
});

describe("setup root draft unsaved changes", () => {
  it("Next transfers protection to the root, and Back retains the accepted administrator", async () => {
    const { el } = await nextEditedAdmin();
    expect(unload()).toBe(true);
    goto(el, "admin");
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect(warning(el).open).toBe(false);
    const admin = el.shadowRoot!.querySelector<SetupAdminScreen>("setup-admin-screen")!;
    await admin.updateComplete;
    expect(field(admin, "email").value).toBe("submitted@example.com");
    expect(unload()).toBe(true);
  });

  it("unchanged patches and value reverts release root unload protection", async () => {
    const { el } = await mount();
    patchRoot(el, { venue: { admin: { email: initialAdmin.email } } });
    expect(unload()).toBe(false);
    patchRoot(el, { venue: { admin: { email: "changed@example.com" } } });
    expect(unload()).toBe(true);
    patchRoot(el, { venue: { admin: { email: initialAdmin.email } } });
    expect(unload()).toBe(false);
  });

  it("unchanged nested values stay clean but invoice language order remains significant", async () => {
    const { el } = await mount();
    patchRoot(el, { venue: { invoiceLocales: ["es-ES", "en-GB"] } });
    expect(unload()).toBe(true);
    await el.updateComplete;
    submitRoot(el);
    await expect.poll(() => (el as unknown as State).screen).toBe("done");
    expect(unload()).toBe(false);
    patchRoot(el, {
      venue: { admin: { pin: "1234", password: "initial password", email: initialAdmin.email } },
    });
    expect(unload()).toBe(false);
    patchRoot(el, { venue: { invoiceLocales: ["en-GB", "es-ES"] } });
    expect(unload()).toBe(true);
    patchRoot(el, { venue: { invoiceLocales: ["es-ES", "en-GB"] } });
    expect(unload()).toBe(false);
  });

  it("pending provisioning keeps protection and success commits the exact submitted body", async () => {
    const { el, api } = await nextEditedAdmin();
    let accept!: () => void;
    vi.mocked(api.provision).mockImplementation(
      () =>
        new Promise((resolve) => {
          accept = () => resolve({ provisioned: true, restarting: true });
        }),
    );
    submitRoot(el);
    await expect.poll(() => (el as unknown as State).screen).toBe("provisioning");
    expect(warning(el).open).toBe(false);
    expect(unload()).toBe(true);
    expect(api.provision).toHaveBeenCalledExactlyOnceWith(
      {
        mode: "prepare",
        venue: { admin: { ...initialAdmin, email: "submitted@example.com" } },
      },
      undefined,
      "en-GB",
    );
    accept();
    await expect.poll(() => (el as unknown as State).screen).toBe("done");
    expect(unload()).toBe(false);
  });

  it("a provisioning refusal preserves the accepted draft and its unload protection", async () => {
    const { el, api } = await nextEditedAdmin();
    vi.mocked(api.provision).mockRejectedValue({ code: "setup.not_ready" });
    submitRoot(el);
    await expect
      .poll(
        () =>
          (
            el.shadowRoot!.querySelector("setup-provisioning-screen") as
              (HTMLElement & { canRetry?: boolean }) | null
          )?.canRetry,
      )
      .toBe(true);
    expect(api.provision).toHaveBeenCalledOnce();
    await el.updateComplete;
    expect((el as unknown as State).draft.venue!.admin!.email).toBe("submitted@example.com");
    expect(unload()).toBe(true);
  });

  it("successful provisioning commits the captured request, keeping any newer patch dirty", async () => {
    const { el, api } = await nextEditedAdmin();
    let accept!: () => void;
    vi.mocked(api.provision).mockImplementation(
      () =>
        new Promise((resolve) => {
          accept = () => resolve({ provisioned: true, restarting: true });
        }),
    );
    submitRoot(el);
    patchRoot(el, { venue: { admin: { email: "newer@example.com" } } });
    accept();
    await expect.poll(() => (el as unknown as State).screen).toBe("done");
    expect(unload()).toBe(true);
    expect((el as unknown as State).draft.venue!.admin!.email).toBe("newer@example.com");
    patchRoot(el, { venue: { admin: { email: "submitted@example.com" } } });
    expect(unload()).toBe(false);
  });

  it("disconnect releases root protection, and reconnect retains its original baseline", async () => {
    const { el, host } = await nextEditedAdmin();
    expect(unload()).toBe(true);
    el.remove();
    expect(unload()).toBe(false);
    host.appendChild(el);
    await el.updateComplete;
    expect(unload()).toBe(true);
    patchRoot(el, { venue: { admin: { email: initialAdmin.email } } });
    expect(unload()).toBe(false);
  });

  it("a departed patch cannot alter the root, and a departed success cannot commit its baseline", async () => {
    const { el, host, api } = await nextEditedAdmin();
    let accept!: () => void;
    vi.mocked(api.provision).mockImplementation(
      () =>
        new Promise((resolve) => {
          accept = () => resolve({ provisioned: true, restarting: true });
        }),
    );
    submitRoot(el);
    el.remove();
    patchRoot(el, { venue: { admin: { email: "departed@example.com" } } });
    expect((el as unknown as State).draft.venue!.admin!.email).toBe("submitted@example.com");
    accept();
    await Promise.resolve();
    host.appendChild(el);
    await el.updateComplete;
    expect((el as unknown as State).screen).toBe("provisioning");
    expect(unload()).toBe(true);
  });
});

const importedConfiguration: ConfigurationPreview = {
  venue: {
    country: "ES",
    taxId: "B12345678",
    legalName: "Prepared SL",
    taxpayerDomicile: null,
    seriesCode: "F",
    fullSeriesCode: "C",
    correctiveSeriesCode: "R",
    fullCorrectiveSeriesCode: "CR",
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
  },
  modules: ["core"],
  stationsWithoutOutput: [],
  reconnectModules: ["core"],
};
function importConfiguration(el: SetupApp, api: SetupApi) {
  const stage = vi.fn().mockResolvedValue(importedConfiguration);
  api.stageConfiguration = stage;
  const artifact = new File(["encrypted"], "prepared.waitron-config");
  el.shadowRoot!.querySelector("main")!.dispatchEvent(
    new CustomEvent("configuration-requested", {
      detail: { request: { artifact, passphrase: "import proof" } },
      bubbles: true,
      composed: true,
    }),
  );
  return { stage, artifact };
}

describe("setup root lifecycle and import", () => {
  it("an accepted configuration preview stays dirty until provisioning succeeds", async () => {
    const { el, api } = await mount();
    goto(el, "live-source");
    await expect.poll(() => (el as unknown as State).screen).toBe("live-source");
    const { stage, artifact } = importConfiguration(el, api);
    await expect.poll(() => (el as unknown as State).screen).toBe("configuration-preview");
    expect(stage).toHaveBeenCalledExactlyOnceWith(artifact, "import proof");
    expect(unload()).toBe(true);
    const importedVenue = importedConfiguration.venue;
    expect((el as unknown as State).draft).toEqual({
      mode: "prepare",
      configurationImport: true,
      venue: {
        ...importedVenue,
        admin: initialAdmin,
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
      },
    });
    goto(el, "review");
    await expect.poll(() => (el as unknown as State).screen).toBe("review");
    expect(warning(el).open).toBe(false);
    expect(unload()).toBe(true);
    submitRoot(el);
    await expect.poll(() => (el as unknown as State).screen).toBe("done");
    expect(unload()).toBe(false);
  });

  it.each(["success", "refusal"])(
    "a %s from an earlier connection cannot update the reconnected wizard",
    async (outcome) => {
      const { el, host, api } = await nextEditedAdmin();
      let finish!: () => void;
      vi.mocked(api.provision).mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            finish =
              outcome === "success"
                ? () => resolve({ provisioned: true, restarting: true })
                : () => reject({ code: "setup.request_invalid", params: { field: "legalName" } });
          }),
      );
      submitRoot(el);
      el.remove();
      host.appendChild(el);
      await el.updateComplete;
      finish();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await el.updateComplete;
      expect((el as unknown as State).screen).toBe("provisioning");
      expect(unload()).toBe(true);
      expect((el as unknown as State).draft.venue!.admin!.email).toBe("submitted@example.com");
    },
  );
});

describe("setup root import connection generation", () => {
  it.each(["success", "refusal"])(
    "ignores an import %s received after reconnecting",
    async (outcome) => {
      const { el, host, api } = await mount();
      goto(el, "live-source");
      await expect.poll(() => (el as unknown as State).screen).toBe("live-source");
      let finish!: () => void;
      api.stageConfiguration = vi.fn().mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            finish =
              outcome === "success"
                ? () => resolve(importedConfiguration)
                : () => reject({ code: "setup.request_invalid" });
          }),
      );
      const source = el.shadowRoot!.querySelector("main")!;
      source.dispatchEvent(
        new CustomEvent("configuration-requested", {
          detail: {
            request: {
              artifact: new File(["encrypted"], "old.waitron-config"),
              passphrase: "old proof",
            },
          },
          bubbles: true,
          composed: true,
        }),
      );
      el.remove();
      host.appendChild(el);
      goto(el, "mode");
      await expect.poll(() => (el as unknown as State).screen).toBe("mode");
      finish();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await el.updateComplete;
      expect((el as unknown as State).screen).toBe("mode");
      expect((el as unknown as State).draft).toEqual({
        mode: "prepare",
        venue: { admin: initialAdmin },
      });
      expect(unload()).toBe(false);
    },
  );
});

async function liveSource() {
  const mounted = await mount();
  goto(mounted.el, "live-source");
  await expect.poll(() => (mounted.el as unknown as State).screen).toBe("live-source");
  const source = mounted.el.shadowRoot!.querySelector<SetupLiveSourceScreen>(
    "setup-live-source-screen",
  )!;
  await source.updateComplete;
  return { ...mounted, source };
}
async function sourcePassphrase(source: SetupLiveSourceScreen, value: string) {
  source
    .shadowRoot!.querySelector<WtInput>("wt-input")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
  await source.updateComplete;
}
const sourcePicker = (source: SetupLiveSourceScreen) =>
  source.shadowRoot!.querySelector<WtFileInput>("wt-file-input")!;
const sourcePicked = (source: SetupLiveSourceScreen): File[] => sourcePicker(source).files;
async function sourceDrawn(source: SetupLiveSourceScreen): Promise<string | null> {
  await source.updateComplete;
  await sourcePicker(source).updateComplete;
  return drawnFileName(sourcePicker(source));
}
function sourceFile(source: SetupLiveSourceScreen, file?: File) {
  chooseFiles(sourcePicker(source), ...(file ? [file] : []));
}
function startEmpty(source: SetupLiveSourceScreen) {
  source.shadowRoot!.querySelector<HTMLElement>("[data-test=empty]")!.click();
}

async function liveSourceThroughModeScreen() {
  const { el } = await mountOnMode();
  const modeScreen = el.shadowRoot!.querySelector("setup-mode-screen")!;
  modeChoice(modeScreen, "choose-live");
  await modeScreen.updateComplete;
  modeScreen
    .shadowRoot!.querySelector("[data-test=understand]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { checked: true }, bubbles: true, composed: true }),
    );
  await modeScreen.updateComplete;
  modeChoice(modeScreen, "confirm-live");
  await expect.poll(() => (el as unknown as State).screen).toBe("live-source");
  const source = el.shadowRoot!.querySelector<SetupLiveSourceScreen>("setup-live-source-screen")!;
  await source.updateComplete;
  return { el, source };
}

describe("setup Start empty and import draft", () => {
  it("Start empty on an untouched screen reached through Live goes on without asking", async () => {
    const { el, source } = await liveSourceThroughModeScreen();
    expect(unload()).toBe(false);
    startEmpty(source);
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect(warning(el).open).toBe(false);
    expect((el as unknown as State).draft.mode).toBe("live");
    expect((el as unknown as State).draft.configurationImport).toBe(false);
    expect(unload()).toBe(false);
  });

  it("Start empty after Live still asks when the root holds authored values", async () => {
    const { el, source } = await liveSourceThroughModeScreen();
    patchRoot(el, { venue: { legalName: "Authored restaurant" } });
    const original = structuredClone((el as unknown as State).draft);
    expect(unload()).toBe(true);
    startEmpty(source);
    await expect.poll(() => warning(el).open).toBe(true);
    expect((el as unknown as State).screen).toBe("live-source");
    expect((el as unknown as State).draft).toEqual(original);
    await choose(el, "discard");
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect((el as unknown as State).draft.mode).toBe("live");
    expect((el as unknown as State).draft.venue?.legalName).toBeUndefined();
    expect((el as unknown as State).draft.configurationImport).toBe(false);
    expect(unload()).toBe(false);
  });

  it("an untouched Live choice changed to Demo goes on without asking", async () => {
    const { el, source } = await liveSourceThroughModeScreen();
    source.shadowRoot!.querySelector<HTMLElement>(".actions wt-button")!.click();
    await expect.poll(() => (el as unknown as State).screen).toBe("mode");
    const modeScreen = el.shadowRoot!.querySelector("setup-mode-screen")!;
    await modeScreen.updateComplete;
    modeChoice(modeScreen, "choose-demo");
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect(warning(el).open).toBe(false);
    expect((el as unknown as State).draft.mode).toBe("demo");
    expect(unload()).toBe(false);
  });

  it("Start empty asks before changing an authored root and Keep preserves it", async () => {
    const { el, source } = await liveSource();
    patchRoot(el, { configurationImport: true, venue: { legalName: "Authored restaurant" } });
    const original = structuredClone((el as unknown as State).draft);
    startEmpty(source);
    await el.updateComplete;
    expect((el as unknown as State).draft).toEqual(original);
    expect((el as unknown as State).screen).toBe("live-source");
    expect(warning(el).open).toBe(true);
    await choose(el, "keep");
    expect((el as unknown as State).draft).toEqual(original);
    expect((el as unknown as State).screen).toBe("live-source");
    expect(unload()).toBe(true);
    startEmpty(source);
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "discard");
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect((el as unknown as State).draft).toEqual({
      mode: "prepare",
      configurationImport: false,
      venue: { admin: initialAdmin },
    });
    expect(unload()).toBe(false);
  });

  it.each(["empty", "back"] as const)(
    "%s preserves file identity and passphrase until child discard is approved",
    async (route) => {
      const { el, source } = await liveSource();
      const artifact = new File(["encrypted"], "authored.waitron-config");
      sourceFile(source, artifact);
      await sourcePassphrase(source, "authored passphrase");
      const original = structuredClone((el as unknown as State).draft);
      const leave = () =>
        route === "empty"
          ? startEmpty(source)
          : source.shadowRoot!.querySelector<HTMLElement>(".actions wt-button")!.click();
      leave();
      await expect.poll(() => warning(el).open).toBe(true);
      expect((el as unknown as State).screen).toBe("live-source");
      expect((el as unknown as State).draft).toEqual(original);
      await choose(el, "keep");
      expect(sourcePicked(source)[0]).toBe(artifact);
      expect(await sourceDrawn(source)).toBe("authored.waitron-config");
      expect(source.shadowRoot!.querySelector<WtInput>("wt-input")!.value).toBe(
        "authored passphrase",
      );
      expect(unload()).toBe(true);
      leave();
      await expect.poll(() => warning(el).open).toBe(true);
      await choose(el, "discard");
      await expect
        .poll(() => (el as unknown as State).screen)
        .toBe(route === "empty" ? "admin" : "mode");
      expect(sourcePicked(source).length).toBe(0);
      expect(await sourceDrawn(source)).toBeNull();
      expect(source.shadowRoot!.querySelector<WtInput>("wt-input")!.value).toBe("");
      expect((el as unknown as State).draft).toEqual(
        route === "empty" ? { ...original, configurationImport: false } : original,
      );
    },
  );

  it("a clean or reverted import draft starts empty without a warning", async () => {
    const { el, source } = await liveSource();
    sourceFile(source, new File(["encrypted"], "selected.waitron-config"));
    await sourcePassphrase(source, "temporary");
    expect(unload()).toBe(true);
    sourceFile(source);
    await sourcePassphrase(source, "");
    expect(unload()).toBe(false);
    startEmpty(source);
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect(warning(el).open).toBe(false);
    expect((el as unknown as State).draft.configurationImport).toBe(false);
  });

  it("Import submits without a discard question and a refusal keeps the child dirty", async () => {
    const { el, source, api } = await liveSource();
    const artifact = new File(["encrypted"], "refused.waitron-config");
    const stage = vi.fn().mockRejectedValue({ code: "configuration.invalid" });
    api.stageConfiguration = stage;
    sourceFile(source, artifact);
    await sourcePassphrase(source, "authored passphrase");
    source.shadowRoot!.querySelector<HTMLElement>("[data-test=import]")!.click();
    await expect.poll(() => stage.mock.calls.length).toBe(1);
    await expect.poll(() => source.errorMessage).toBeTruthy();
    expect(stage).toHaveBeenCalledExactlyOnceWith(artifact, "authored passphrase");
    expect(warning(el).open).toBe(false);
    expect(unload()).toBe(true);
    expect(source.shadowRoot!.querySelector<WtInput>("wt-input")!.value).toBe(
      "authored passphrase",
    );
    expect(sourcePicked(source)[0]).toBe(artifact);
    expect(await sourceDrawn(source)).toBe("refused.waitron-config");
  });
});

describe("setup import draft lifecycle", () => {
  it("reconnect retains the original import baseline and protects its passphrase", async () => {
    const { el, source, host } = await liveSource();
    await sourcePassphrase(source, "authored passphrase");
    el.remove();
    expect(unload()).toBe(false);
    host.appendChild(el);
    await el.updateComplete;
    expect(unload()).toBe(true);
    expect(source.shadowRoot!.querySelector<WtInput>("wt-input")!.value).toBe(
      "authored passphrase",
    );
    await sourcePassphrase(source, "");
    expect(unload()).toBe(false);
  });

  it.each(["field", "root", "replacement", "disconnect"] as const)(
    "%s invalidates an unanswered Start empty without changing the wizard",
    async (change) => {
      const { el, source } = await liveSource();
      await sourcePassphrase(source, "original passphrase");
      startEmpty(source);
      await expect.poll(() => warning(el).open).toBe(true);
      const question = warning(el);
      if (change === "field") await sourcePassphrase(source, "newer passphrase");
      if (change === "root") patchRoot(el, { venue: { legalName: "Newer restaurant" } });
      if (change === "replacement") {
        (el as unknown as State).screen = "role";
        await el.updateComplete;
      }
      if (change === "disconnect") el.remove();
      question.dispatchEvent(
        new CustomEvent("wt-unsaved-choice", {
          detail: { decision: "discard" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect((el as unknown as State).screen).toBe(
        change === "replacement" ? "role" : "live-source",
      );
      expect((el as unknown as State).draft.configurationImport).toBeUndefined();
      if (change === "root")
        expect((el as unknown as State).draft.venue?.legalName).toBe("Newer restaurant");
      if (change === "field")
        expect(source.shadowRoot!.querySelector<WtInput>("wt-input")!.value).toBe(
          "newer passphrase",
        );
    },
  );

  it("a selected file alone is dirty, and changing its passphrase invalidates the old answer", async () => {
    const { el, source } = await liveSource();
    const artifact = new File(["encrypted"], "file-only.waitron-config");
    sourceFile(source, artifact);
    expect(unload()).toBe(true);
    startEmpty(source);
    await expect.poll(() => warning(el).open).toBe(true);
    await sourcePassphrase(source, "newer passphrase");
    await expect.poll(() => warning(el).open).toBe(false);
    expect(sourcePicked(source)[0]).toBe(artifact);
    expect(await sourceDrawn(source)).toBe("file-only.waitron-config");
    startEmpty(source);
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "keep");
    expect(source.shadowRoot!.querySelector<WtInput>("wt-input")!.value).toBe("newer passphrase");
  });
});

describe("setup import acceptance", () => {
  it("a successful import commits its submitted child while the preview keeps the root dirty", async () => {
    const { el, source, api } = await liveSource();
    const artifact = new File(["encrypted"], "accepted.waitron-config");
    api.stageConfiguration = vi.fn().mockResolvedValue(importedConfiguration);
    sourceFile(source, artifact);
    await sourcePassphrase(source, "accepted passphrase");
    source.shadowRoot!.querySelector<HTMLElement>("[data-test=import]")!.click();
    await expect.poll(() => (el as unknown as State).screen).toBe("configuration-preview");
    expect(warning(el).open).toBe(false);
    expect(unload()).toBe(true);
    expect((el as unknown as State).draft.configurationImport).toBe(true);
    expect(source.isConnected).toBe(false);
  });

  it("a newer passphrase remains protected when the submitted import succeeds", async () => {
    const { el, source, api } = await liveSource();
    let accept!: (value: ConfigurationPreview) => void;
    const stage = vi.fn().mockImplementation(
      () =>
        new Promise<ConfigurationPreview>((resolve) => {
          accept = resolve;
        }),
    );
    api.stageConfiguration = stage;
    const artifact = new File(["encrypted"], "submitted.waitron-config");
    sourceFile(source, artifact);
    await sourcePassphrase(source, "submitted passphrase");
    source.shadowRoot!.querySelector<HTMLElement>("[data-test=import]")!.click();
    await expect.poll(() => stage.mock.calls.length).toBe(1);
    await sourcePassphrase(source, "newer passphrase");
    accept(importedConfiguration);
    await expect.poll(() => warning(el).open).toBe(true);
    expect((el as unknown as State).screen).toBe("live-source");
    expect(source.shadowRoot!.querySelector<WtInput>("wt-input")!.value).toBe("newer passphrase");
    expect((el as unknown as State).draft.configurationImport).toBe(true);
    await choose(el, "keep");
    expect(source.shadowRoot!.querySelector<WtInput>("wt-input")!.value).toBe("newer passphrase");
    await sourcePassphrase(source, "submitted passphrase");
    source.shadowRoot!.querySelector<HTMLElement>(".actions wt-button")!.click();
    await expect.poll(() => (el as unknown as State).screen).toBe("mode");
    expect(warning(el).open).toBe(false);
    expect(unload()).toBe(true);
    expect(stage).toHaveBeenCalledExactlyOnceWith(artifact, "submitted passphrase");
  });

  it.each(["success", "refusal"] as const)(
    "a departed import's %s cannot replace the new step or its root values",
    async (result) => {
      const { el, source, api } = await liveSource();
      let finish!: () => void;
      const stage = vi.fn().mockImplementation(
        () =>
          new Promise<ConfigurationPreview>((resolve, reject) => {
            finish = () =>
              result === "success"
                ? resolve(importedConfiguration)
                : reject({ code: "configuration.invalid" });
          }),
      );
      api.stageConfiguration = stage;
      sourceFile(source, new File(["encrypted"], "departed.waitron-config"));
      await sourcePassphrase(source, "submitted passphrase");
      source.shadowRoot!.querySelector<HTMLElement>("[data-test=import]")!.click();
      await expect.poll(() => stage.mock.calls.length).toBe(1);
      startEmpty(source);
      await expect.poll(() => warning(el).open).toBe(true);
      await choose(el, "discard");
      await expect.poll(() => (el as unknown as State).screen).toBe("admin");
      patchRoot(el, { venue: { legalName: "Newer restaurant" } });
      const root = structuredClone((el as unknown as State).draft);
      finish();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await el.updateComplete;
      expect((el as unknown as State).screen).toBe("admin");
      expect((el as unknown as State).draft).toEqual(root);
    },
  );
});

function chooseTaxpayer(el: SetupApp, newTaxpayer: boolean) {
  el.shadowRoot!.querySelector("main")!.dispatchEvent(
    new CustomEvent("taxpayer-chosen", {
      detail: { newTaxpayer },
      bubbles: true,
      composed: true,
    }),
  );
}

describe("setup taxpayer choice", () => {
  it("New tax ID guards the page against unload when the staged root was clean", async () => {
    const { el } = await mount();
    const venue = importedConfiguration.venue;
    Object.assign(el, {
      draft: {
        mode: "live",
        configurationImport: true,
        venue: { ...venue, admin: initialAdmin },
      },
      configurationPreview: importedConfiguration,
      screen: "configuration-preview",
    });
    await el.updateComplete;
    expect(unload()).toBe(false);
    chooseTaxpayer(el, true);
    expect(unload()).toBe(true);
    await expect.poll(() => (el as unknown as State).screen).toBe("admin");
    expect((el as unknown as State).draft.newTaxpayer).toBe(true);
    expect(unload()).toBe(true);
  });

  it("a choice from a disconnected shell changes nothing", async () => {
    const { el, api, host } = await mount();
    goto(el, "live-source");
    await expect.poll(() => (el as unknown as State).screen).toBe("live-source");
    importConfiguration(el, api);
    await expect.poll(() => (el as unknown as State).screen).toBe("configuration-preview");
    const root = structuredClone((el as unknown as State).draft);
    el.remove();
    chooseTaxpayer(el, true);
    expect((el as unknown as State).screen).toBe("configuration-preview");
    expect((el as unknown as State).draft).toEqual(root);
    host.appendChild(el);
    await el.updateComplete;
    expect((el as unknown as State).screen).toBe("configuration-preview");
    expect(unload()).toBe(true);
  });
});

it("discard after import restores the accepted file in the picker", async () => {
  const { el, source, api } = await liveSource();
  let accept!: (preview: ConfigurationPreview) => void;
  const stage = vi.fn().mockImplementation(
    () =>
      new Promise<ConfigurationPreview>((resolve) => {
        accept = resolve;
      }),
  );
  api.stageConfiguration = stage;
  const submitted = new File(["original"], "same.waitron-config");
  const newer = new File(["replacement"], "same.waitron-config");
  sourceFile(source, submitted);
  await sourcePassphrase(source, "submitted passphrase");
  source.shadowRoot!.querySelector<HTMLElement>("[data-test=import]")!.click();
  await expect.poll(() => stage.mock.calls.length).toBe(1);
  sourceFile(source, newer);
  accept(importedConfiguration);
  await expect.poll(() => warning(el).open).toBe(true);
  expect(sourcePicked(source)[0]).toBe(newer);
  await choose(el, "discard");
  await expect.poll(() => (el as unknown as State).screen).toBe("configuration-preview");
  expect(sourcePicked(source)[0]).toBe(submitted);
  expect(await sourceDrawn(source)).toBe("same.waitron-config");
  expect(stage).toHaveBeenCalledExactlyOnceWith(submitted, "submitted passphrase");
  expect(unload()).toBe(true);
});

it("the actual Done links leave a successfully provisioned root without another warning", async () => {
  const { el, api } = await nextEditedAdmin();
  vi.mocked(api.provision).mockImplementation(async () => {
    vi.mocked(api.getStatus).mockRejectedValue({ code: "server.internal", status: 404 });
    return { provisioned: true, restarting: true };
  });
  api.getRecoveryStatus = async () => {
    throw { code: "server.internal", status: 404 };
  };
  api.getBoxHealth = async () => "ready";
  submitRoot(el);
  await expect.poll(() => (el as unknown as State).screen).toBe("done");
  const done = el.shadowRoot!.querySelector("setup-done-screen")!;
  await vi.waitFor(
    () => expect(done.shadowRoot!.querySelector("[data-test=link-till]")).not.toBeNull(),
    {
      timeout: 3000,
    },
  );
  expect(done.shadowRoot!.querySelector("[data-test=link-email]")).toBeNull();
  const links: [HTMLAnchorElement, string][] = [];
  for (const [id, path] of [
    ["till", "/app/"],
    ["dashboard", "/"],
  ]) {
    const choice = done.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-row"]>(
      `[data-test=link-${id}]`,
    )!;
    await choice.updateComplete;
    const link = choice.shadowRoot!.querySelector<HTMLAnchorElement>("a")!;
    links.push([link, path]);
  }
  for (const [link, path] of links) {
    expect(link.pathname).toBe(path);
    let browserDefault = false;
    const blockNavigation = (event: MouseEvent) => {
      browserDefault = !event.defaultPrevented;
      event.preventDefault();
    };
    document.addEventListener("click", blockNavigation, { once: true });
    try {
      link.dispatchEvent(
        new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
      );
    } finally {
      document.removeEventListener("click", blockNavigation);
    }
    expect(browserDefault).toBe(true);
    expect(warning(el).open).toBe(false);
    expect(unload()).toBe(false);
  }
  expect(api.provision).toHaveBeenCalledExactlyOnceWith(
    {
      mode: "prepare",
      venue: { admin: { ...initialAdmin, email: "submitted@example.com" } },
    },
    undefined,
    "en-GB",
  );
});
