import { deep, venueServiceModel } from "./testing/department-receipt-app-fixture.js";
// Folder Rename checks the Products side menu.
// itemEditLink tests cover Ctrl-, Cmd- and middle-click.
import { published } from "@waitron/customer-menu/testing";
import type { CustomerMenuStyle } from "@waitron/shared";
import { DEFAULT_CUSTOMER_MENU_PRINT, SUPPORTED_LOCALES } from "@waitron/shared";
import { WAITRON_CHOICES } from "@waitron/ui-core/theme";
import { deriveTheme } from "@waitron/ui-core/theme/waitron";
import { deferred } from "./testing/department-receipt-editor-fixture.js";
import { observeNavigation } from "@waitron/ui/src/navigation-guard.js";
import {
  chooseOption,
  formMessageOf,
  mediaTestReference,
  useMediaPresentations,
} from "@waitron/ui/src/test-helpers.js";
import { LiveData } from "@waitron/dashboard-kit";
import { render } from "lit";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { leaveCoordinatorFor, navigationGuardFor, type WtInput } from "@waitron/ui";
import type { DashboardApi, MenuPreview, Product, SetMenuDetails } from "./api/client.js";
import type { OwnProfile } from "./api/account-api.js";
import type { CategorySummary } from "./api/catalog-api.js";
import { codeMessage } from "./i18n/codes.js";
import { DashboardApp } from "./dashboard-app.js";
import { customerStylePath } from "./navigation.js";
import {
  menuProduct,
  menuProductApi,
  menuProductEditorValue,
  menuProductVariant,
} from "./testing/menu-product-fixture.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import type { MenuStructureTable } from "./widgets/menu-structure-table.js";
import "./widgets/menu-structure-table.js";
import { MenuPublicationsPanel } from "./widgets/menu-publications.js";
import { page, userEvent } from "vitest/browser";
import type { ProductEditor } from "./widgets/product-editor.js";
import { wineDetails } from "./widgets/set-menu-dishes.test-fixture.js";
import { productMedia } from "./widgets/product-media.js";
import {
  cleanupWidgets,
  firstInAlertRows,
  mountWidget,
  attachScheduleAction,
  documentProduct,
  menuDocument,
  menuReadFixture,
  closeReportsDelivered,
} from "./widgets/test-helpers.js";

const profile: OwnProfile = {
  displayName: "Ada",
  firstNames: "Ada",
  lastNames: "Lovelace",
  telephone: null,
  email: "ada@example.com",
  pendingEmail: null,
  locale: "en-GB",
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
useMediaPresentations();
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
  vi.restoreAllMocks();
});

async function mount(overrides: Partial<DashboardApi> = {}, request?: DashboardApp["request"]) {
  history.replaceState(null, "", "/profile");
  const { el: app } = await mountWidget<DashboardApp>("dashboard-app", {
    ...(request ? { request } : {}),
    api: {
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["staff"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: [],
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
      getProfile: async () => profile,
      getGoogleConfig: async () => ({ configured: false }),
      getMenuSettings: async () => ({
        defaultColor: null,
        dineInVatRate: "10.00",
      }),
      getVenueTheme: vi.fn().mockResolvedValue({ hash: "waitron", css: "", logo: null }),
      getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "test" }),
      getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
      getStaffRoster: async () => [{ personId: "p1", displayName: "Ada" }],
      listMyShifts: async () => [],
      listMySwaps: async () => [],
      listMyAbsences: async () => [],
      listOrderStaff: async () => ({ staff: [] }),
      listOrdersPage: async () => ({
        rows: [],
        total: 0,
        page: 0,
        pageSize: 50,
        from: null,
        to: null,
      }),
      listAlerts: async () => ({ visible: false, alerts: [] }),
      getDiskStop: async () => ({ stopped: false, deleted: null }),
      passkeySignals: async () => ({
        rpId: "localhost",
        userId: "cDE",
        credentialIds: [],
        name: "ada@example.com",
        displayName: "Ada",
      }),
      ...overrides,
    } as DashboardApi,
  });
  await expect
    .poll(() =>
      app
        .shadowRoot!.querySelector("dashboard-profile-screen")
        ?.shadowRoot?.querySelector("wt-tabs"),
    )
    .not.toBeNull();
  const screen = app.shadowRoot!.querySelector("dashboard-profile-screen")!;
  const outer = app.shadowRoot!.querySelector("wt-modal")!;
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-profile-details]")!.click();
  await screen.updateComplete;
  const inner = screen.shadowRoot!.querySelector("wt-modal")!;
  await inner.updateComplete;
  return { app, screen, outer, inner, question };
}
type Mounted = Awaited<ReturnType<typeof mount>>;
function change({ screen }: Mounted, value: string) {
  screen
    .shadowRoot!.querySelector("wt-input[name=telephone]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
}
function telephone({ screen }: Mounted) {
  return screen.shadowRoot!.querySelector<WtInput>("wt-input[name=telephone]")!.value;
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
async function choose({ question }: Mounted, decision: "keep" | "discard") {
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
  await expect.poll(() => question.open).toBe(false);
}

function pageDraft(m: Mounted) {
  const page = m.app.shadowRoot!.querySelector(".body")!.firstElementChild!;
  const input = document.createElement("wt-input") as WtInput;
  input.name = "departingPageDraft";
  input.value = "page saved";
  page.shadowRoot!.append(input);
  const scope = leaveCoordinatorFor(m.app)!.register({
    id: input,
    current: () => input.value,
    snapshot: (value) => value,
    equal: (a, b) => a === b,
    restore: (value) => {
      input.value = value;
    },
  });
  input.value = "page edited";
  scope.changed();
  return { input, scope };
}
function leave(m: Mounted, action: "logout" | "locale") {
  if (action === "logout")
    m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
  else
    m.app.shadowRoot!.querySelector("wt-language-chooser")!.dispatchEvent(
      new CustomEvent("wt-locale-selected", {
        detail: { code: "es-ES" },
        bubbles: true,
        composed: true,
      }),
    );
}
for (const action of ["logout", "locale"] as const) {
  it(`${action} asks before its API call, keeps actual profile inputs, then accepts Discard once`, async () => {
    const logout = vi.fn(async () => {});
    const putLocale = vi.fn(async () => {});
    const m = await mount({ logout, putLocale });
    const departing = action === "locale" ? pageDraft(m) : undefined;
    change(m, "123456");
    await m.screen.updateComplete;
    leave(m, action);
    await expect.poll(() => m.question.open).toBe(true);
    expect(logout).not.toHaveBeenCalled();
    expect(putLocale).not.toHaveBeenCalled();
    expect(telephone(m)).toBe("123456");
    expect(departing?.input.value).toBe(action === "locale" ? "page edited" : undefined);
    expect(m.screen.isConnected).toBe(true);
    expect(location.pathname).toBe("/profile");
    expect(currentLocale()).toBe("en-GB");
    leave(m, action === "logout" ? "locale" : "logout");
    await choose(m, "keep");
    expect(logout).not.toHaveBeenCalled();
    expect(putLocale).not.toHaveBeenCalled();
    expect(telephone(m)).toBe("123456");
    expect(unload()).toBe(true);
    leave(m, action);
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    if (action === "logout") {
      await expect
        .poll(() => m.app.shadowRoot!.querySelector("dashboard-login-screen"))
        .not.toBeNull();
      expect(logout).toHaveBeenCalledTimes(1);
      expect(putLocale).not.toHaveBeenCalled();
      expect(location.pathname).toBe("/");
      expect(m.screen.isConnected).toBe(false);
    } else {
      await expect.poll(currentLocale).toBe("es-ES");
      expect(putLocale.mock.calls).toEqual([["es-ES"]]);
      expect(logout).not.toHaveBeenCalled();
      expect(location.pathname).toBe("/profile");
      expect(telephone(m)).toBe("123456");
      expect(departing!.input.value).toBe("page saved");
      expect(departing!.input.isConnected).toBe(false);
    }
    expect(unload()).toBe(action === "locale");
  });
  it(`${action} directly accepts reverted inputs without warning`, async () => {
    const logout = vi.fn(async () => {});
    const putLocale = vi.fn(async () => {});
    const m = await mount({ logout, putLocale });
    const departing = action === "locale" ? pageDraft(m) : undefined;
    change(m, "123456");
    change(m, "");
    if (departing) {
      departing.input.value = "page saved";
      departing.scope.changed();
    }
    leave(m, action);
    await expect
      .poll(() => (action === "logout" ? logout.mock.calls.length : putLocale.mock.calls.length))
      .toBe(1);
    expect(m.question.open).toBe(false);
    expect(unload()).toBe(false);
  });
  it(`${action} cannot proceed from an old answer after forced expiry`, async () => {
    const logout = vi.fn(async () => {});
    const putLocale = vi.fn(async () => {});
    const m = await mount({ logout, putLocale });
    if (action === "locale") pageDraft(m);
    change(m, "123456");
    leave(m, action);
    await expect.poll(() => m.question.open).toBe(true);
    await m.question.updateComplete;
    const oldDiscard = m.question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    window.dispatchEvent(
      new CustomEvent("waitron-session-invalid", {
        detail: { code: "management_session.expired" },
      }),
    );
    await expect.poll(() => m.screen.isConnected).toBe(false);
    oldDiscard.click();
    expect(logout).not.toHaveBeenCalled();
    expect(putLocale).not.toHaveBeenCalled();
    expect(m.question.open).toBe(false);
    expect(unload()).toBe(false);
    expect(location.pathname).toBe("/");
  });
  it(`${action} cannot proceed after a coordinator reset retires its pending question`, async () => {
    const logout = vi.fn(async () => {});
    const putLocale = vi.fn(async () => {});
    const m = await mount({ logout, putLocale });
    if (action === "locale") pageDraft(m);
    change(m, "123456");
    leave(m, action);
    await expect.poll(() => m.question.open).toBe(true);
    await m.question.updateComplete;
    const oldDiscard = m.question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    const coordinator = leaveCoordinatorFor(m.app)!;
    coordinator.forceReset();
    await expect.poll(() => m.question.open).toBe(false);
    oldDiscard.click();
    expect(logout).not.toHaveBeenCalled();
    expect(putLocale).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/profile");
    expect(telephone(m)).toBe("123456");
  });
}
it("picking the current language persists the preference without discarding an edited form", async () => {
  const putLocale = vi.fn(async () => {});
  const m = await mount({ putLocale });
  change(m, "123456");
  m.app.shadowRoot!.querySelector("wt-language-chooser")!.dispatchEvent(
    new CustomEvent("wt-locale-selected", {
      detail: { code: "en-GB" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => putLocale.mock.calls).toEqual([["en-GB"]]);
  expect(m.question.open).toBe(false);
  expect(telephone(m)).toBe("123456");
  expect(unload()).toBe(true);
});

it("an accepted language write cannot repaint an expired session when its response arrives", async () => {
  let accept!: () => void;
  const putLocale = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        accept = resolve;
      }),
  );
  const m = await mount({ putLocale });
  pageDraft(m);
  change(m, "123456");
  leave(m, "locale");
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "discard");
  await expect.poll(() => putLocale.mock.calls.length).toBe(1);
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "management_session.expired" } }),
  );
  await expect.poll(() => m.screen.isConnected).toBe(false);
  accept();
  await m.app.updateComplete;
  await Promise.resolve();
  expect(currentLocale()).toBe("en-GB");
  expect(location.pathname).toBe("/");
  expect(m.app.shadowRoot!.querySelector("dashboard-login-screen")).not.toBeNull();
  expect(unload()).toBe(false);
});
for (const action of ["logout", "locale"] as const) {
  it(`${action} leaves no continuation after the shell disconnects with a question pending`, async () => {
    const logout = vi.fn(async () => {});
    const putLocale = vi.fn(async () => {});
    const m = await mount({ logout, putLocale });
    if (action === "locale") pageDraft(m);
    change(m, "123456");
    leave(m, action);
    await expect.poll(() => m.question.open).toBe(true);
    await m.question.updateComplete;
    const oldDiscard = m.question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    m.app.remove();
    oldDiscard.click();
    await m.screen.updateComplete;
    expect(logout).not.toHaveBeenCalled();
    expect(putLocale).not.toHaveBeenCalled();
    expect(unload()).toBe(false);
    expect(m.screen.shadowRoot!.querySelector("wt-input[name=telephone]")).toBeNull();
    expect(location.pathname).toBe("/profile");
  });
  it(`${action} cannot discard a successfully saved child from an older question`, async () => {
    let received: unknown;
    const logout = vi.fn(async () => {});
    const putLocale = vi.fn(async () => {});
    const m = await mount({
      logout,
      putLocale,
      saveProfile: async (body) => {
        received = body;
        return { emailVerificationSent: false };
      },
    });
    if (action === "locale") pageDraft(m);
    change(m, "123456");
    await m.screen.updateComplete;
    leave(m, action);
    await expect.poll(() => m.question.open).toBe(true);
    await m.question.updateComplete;
    const oldDiscard = m.question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    m.outer.querySelector<HTMLElement>("[data-test=save]")!.click();
    await expect.poll(() => m.screen.shadowRoot!.querySelector("[name=telephone]")).toBeNull();
    await expect.poll(() => m.question.open).toBe(action === "locale");
    oldDiscard.click();
    if (action === "locale") await expect.poll(currentLocale).toBe("es-ES");
    expect(received).toEqual({
      displayName: "Ada",
      firstNames: "Ada",
      lastNames: "Lovelace",
      telephone: "123456",
      email: "ada@example.com",
    });
    expect(logout).not.toHaveBeenCalled();
    expect(putLocale.mock.calls).toEqual(action === "locale" ? [["es-ES"]] : []);
    expect(location.pathname).toBe("/profile");
    expect(unload()).toBe(false);
  });
}

it("an old language response cannot repaint a reconnected shell", async () => {
  let accept!: () => void;
  const putLocale = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        accept = resolve;
      }),
  );
  const m = await mount({ putLocale });
  pageDraft(m);
  change(m, "123456");
  leave(m, "locale");
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "discard");
  await expect.poll(() => putLocale.mock.calls.length).toBe(1);
  const parent = m.app.parentElement!;
  m.app.remove();
  parent.append(m.app);
  await m.app.updateComplete;
  accept();
  await Promise.resolve();
  await m.app.updateComplete;
  expect(currentLocale()).toBe("en-GB");
  expect(unload()).toBe(false);
});

it("an old logout response cannot clear a newly authenticated session", async () => {
  let finish!: () => void;
  const logout = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const m = await mount({ logout });
  change(m, "123456");
  leave(m, "logout");
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "discard");
  await expect.poll(() => logout.mock.calls.length).toBe(1);
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "management_session.expired" } }),
  );
  await expect.poll(() => m.app.shadowRoot!.querySelector("dashboard-login-screen")).not.toBeNull();
  m.app
    .shadowRoot!.querySelector("dashboard-login-screen")!
    .dispatchEvent(new CustomEvent("logged-in", { bubbles: true, composed: true }));
  await expect.poll(() => m.app.shadowRoot!.querySelector("dashboard-login-screen")).toBeNull();
  expect(location.pathname).toBe("/my-schedule");
  finish();
  await Promise.resolve();
  await m.app.updateComplete;
  expect(m.app.shadowRoot!.querySelector("dashboard-login-screen")).toBeNull();
  expect(location.pathname).toBe("/my-schedule");
  expect(logout).toHaveBeenCalledTimes(1);
});

it("changing language retains the profile draft when no departing page is dirty", async () => {
  const putLocale = vi.fn(async () => {});
  const m = await mount({ putLocale });
  change(m, "123456");
  leave(m, "locale");
  await expect.poll(() => putLocale.mock.calls.length).toBe(1);
  expect(m.question.open).toBe(false);
  expect(telephone(m)).toBe("123456");
  expect(m.screen.isConnected).toBe(true);
  expect(unload()).toBe(true);
});

function selectOrders(m: Mounted) {
  m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-orders]")!.click();
}

it("sidebar navigation keeps the profile and URL until Discard accepts one destination", async () => {
  const m = await mount();
  change(m, "123456");
  await m.screen.updateComplete;
  const push = vi.spyOn(history, "pushState");
  selectOrders(m);
  await expect.poll(() => m.question.open).toBe(true);
  expect(location.pathname).toBe("/profile");
  expect(telephone(m)).toBe("123456");
  expect(m.screen.isConnected).toBe(true);
  await choose(m, "keep");
  expect(location.pathname).toBe("/profile");
  expect(push).not.toHaveBeenCalled();
  expect(telephone(m)).toBe("123456");
  selectOrders(m);
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "discard");
  await expect.poll(() => location.pathname).toBe("/orders");
  await expect.poll(() => m.screen.isConnected).toBe(false);
  expect(unload()).toBe(false);
});

it("reverted profile input lets sidebar navigation close the profile directly", async () => {
  const m = await mount();
  change(m, "123456");
  change(m, "");
  selectOrders(m);
  await expect.poll(() => location.pathname).toBe("/orders");
  await expect.poll(() => m.screen.isConnected).toBe(false);
  expect(m.question.open).toBe(false);
  expect(unload()).toBe(false);
});

it("forced expiry invalidates a pending sidebar destination before an old Discard answer", async () => {
  const m = await mount();
  change(m, "123456");
  selectOrders(m);
  await expect.poll(() => m.question.open).toBe(true);
  await m.question.updateComplete;
  const oldDiscard = m.question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", {
      detail: { code: "management_session.expired" },
    }),
  );
  await expect.poll(() => location.pathname).toBe("/");
  oldDiscard.click();
  await m.app.updateComplete;
  expect(location.pathname).toBe("/");
  expect(m.app.shadowRoot!.querySelector("dashboard-login-screen")).not.toBeNull();
  expect(unload()).toBe(false);
});

async function reopenedProfile(m: Mounted): Promise<Mounted> {
  await expect
    .poll(() =>
      m.app
        .shadowRoot!.querySelector("dashboard-profile-screen")
        ?.shadowRoot?.querySelector("wt-tabs"),
    )
    .not.toBeNull();
  const screen = m.app.shadowRoot!.querySelector("dashboard-profile-screen")!;
  m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-profile-details]")!.click();
  await screen.updateComplete;
  const inner = screen.shadowRoot!.querySelector("wt-modal")!;
  await inner.updateComplete;
  return { ...m, screen, inner };
}

for (const direction of ["back", "forward"] as const) {
  it(`dashboard ${direction} restores the edited profile for Keep and closes it only for Discard`, async () => {
    let m = await mount();
    selectOrders(m);
    await expect.poll(() => m.screen.isConnected).toBe(false);
    if (direction === "back") {
      m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=profile]")!.click();
    } else {
      history.back();
    }
    await expect.poll(() => location.pathname).toBe("/profile");
    m = await reopenedProfile(m);
    change(m, "123456");
    await m.screen.updateComplete;
    history[direction]();
    await expect.poll(() => m.question.open).toBe(true);
    expect(location.pathname).toBe("/profile");
    expect(telephone(m)).toBe("123456");
    await choose(m, "keep");
    expect(location.pathname).toBe("/profile");
    expect(m.screen.isConnected).toBe(true);
    history[direction]();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe("/orders");
    await expect.poll(() => m.screen.isConnected).toBe(false);
    expect(unload()).toBe(false);
  });
}

it("opening and closing Account settings retains the edited main page without a warning", async () => {
  const m = await mount();
  const departing = pageDraft(m);
  m.outer.querySelector<HTMLElement>("[data-test=cancel]")!.click();
  await expect
    .poll(() => m.app.shadowRoot!.querySelector("[data-test=close-profile]"))
    .not.toBeNull();
  m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=close-profile]")!.click();
  await expect.poll(() => location.pathname).toBe("/my-schedule");
  expect(m.question.open).toBe(false);
  m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=profile]")!.click();
  await expect.poll(() => location.pathname).toBe("/profile");
  expect(m.question.open).toBe(false);
  expect(departing.input.isConnected).toBe(true);
  expect(departing.input.value).toBe("page edited");
  expect(unload()).toBe(true);
});

it.each([
  ["/orders?keep=1#orders", "/orders"],
  ["/?keep=1#orders", "/my-schedule"],
])(
  "an ordinary same-app anchor %s from a child shadow root asks before its default navigation",
  async (href, destination) => {
    const m = await mount();
    change(m, "123456");
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.textContent = "Orders";
    m.screen.shadowRoot!.append(anchor);
    let reachedBrowser = false;
    const blockDefault = (event: MouseEvent) => {
      reachedBrowser = !event.defaultPrevented;
      event.preventDefault();
    };
    document.addEventListener("click", blockDefault, { once: true });
    anchor.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
    );
    document.removeEventListener("click", blockDefault);
    expect(reachedBrowser).toBe(false);
    await expect.poll(() => m.question.open).toBe(true);
    expect(location.pathname).toBe("/profile");
    await choose(m, "keep");
    expect(telephone(m)).toBe("123456");
    document.addEventListener("click", blockDefault, { once: true });
    anchor.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
    );
    document.removeEventListener("click", blockDefault);
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe(destination);
    expect(location.search).toBe("?keep=1");
    expect(location.hash).toBe("#orders");
    expect(unload()).toBe(false);
  },
);

it("a guarded product deep link accepts the product and screen in one history stop", async () => {
  const m = await mount({
    getMe: async () => ({
      personId: "p1",
      displayName: "Ada",
      email: "ada@example.com",
      roleIds: ["manager"],
      locale: "en-GB",
      venueLocale: "en-GB",
      sessionDefault: "en-GB",
      venueName: "Venue",
      permissions: ["product.manage", "venue.view"],
      modules: [],
    }),
  });
  change(m, "123456");
  const pushed = vi.spyOn(history, "pushState");
  const request = () =>
    m.app.shadowRoot!.querySelector(".body")!.firstElementChild!.dispatchEvent(
      new CustomEvent("wt-edit-product", {
        detail: { productId: "product-1" },
        bubbles: true,
        composed: true,
      }),
    );
  request();
  await expect.poll(() => m.question.open).toBe(true);
  expect(location.pathname).toBe("/profile");
  await choose(m, "keep");
  expect(telephone(m)).toBe("123456");
  request();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "discard");
  await expect.poll(() => location.pathname).toBe("/products/product/product-1");
  expect(pushed).toHaveBeenCalledTimes(1);
  expect(m.app.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();
  expect(unload()).toBe(false);
});

it.each([
  "ctrl",
  "meta",
  "shift",
  "alt",
  "middle",
  "download",
  "new-tab",
  "external",
  "other-app",
] as const)(
  "%s links keep browser handling without discarding edited profile input",
  async (kind) => {
    const m = await mount();
    change(m, "123456");
    const anchor = document.createElement("a");
    anchor.href =
      kind === "external"
        ? "https://example.invalid/orders"
        : kind === "other-app"
          ? "/setup/"
          : "/orders";
    if (kind === "download") anchor.download = "orders";
    if (kind === "new-tab") anchor.target = "_blank";
    m.screen.shadowRoot!.append(anchor);
    let reachedBrowser = false;
    const blockDefault = (event: MouseEvent) => {
      reachedBrowser = !event.defaultPrevented;
      event.preventDefault();
    };
    document.addEventListener("click", blockDefault, { once: true });
    anchor.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        composed: true,
        cancelable: true,
        ctrlKey: kind === "ctrl",
        metaKey: kind === "meta",
        shiftKey: kind === "shift",
        altKey: kind === "alt",
        button: kind === "middle" ? 1 : 0,
      }),
    );
    document.removeEventListener("click", blockDefault);
    await m.app.updateComplete;
    expect(reachedBrowser).toBe(true);
    expect(m.question.open).toBe(false);
    expect(location.pathname).toBe("/profile");
    expect(telephone(m)).toBe("123456");
    expect(unload()).toBe(true);
  },
);

it.each([
  ["plain", false],
  ["shift", true],
] as const)(
  "a %s click on a same-app anchor two shadow roots deep is handled like one a single root deep",
  async (kind, toBrowser) => {
    const m = await mount();
    const cell = document.createElement("div");
    cell.attachShadow({ mode: "open" });
    const anchor = document.createElement("a");
    anchor.href = "/orders";
    cell.shadowRoot!.append(anchor);
    m.screen.shadowRoot!.append(cell);
    let reachedBrowser = false;
    const blockDefault = (event: MouseEvent) => {
      reachedBrowser = !event.defaultPrevented;
      event.preventDefault();
    };
    document.addEventListener("click", blockDefault, { once: true });
    anchor.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        composed: true,
        cancelable: true,
        shiftKey: kind === "shift",
      }),
    );
    document.removeEventListener("click", blockDefault);
    expect(reachedBrowser).toBe(toBrowser);
    if (toBrowser) expect(location.pathname).toBe("/profile");
    else await expect.poll(() => location.pathname).toBe("/orders");
  },
);

it("an encoded Account settings link retains the edited underlying page", async () => {
  const m = await mount();
  const departing = pageDraft(m);
  m.outer.querySelector<HTMLElement>("[data-test=cancel]")!.click();
  await expect
    .poll(() => m.app.shadowRoot!.querySelector("[data-test=close-profile]"))
    .not.toBeNull();
  m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=close-profile]")!.click();
  await expect.poll(() => location.pathname).toBe("/my-schedule");
  const anchor = document.createElement("a");
  anchor.href = "/%70rofile";
  (departing.input.getRootNode() as ShadowRoot).append(anchor);
  const blockDefault = (event: MouseEvent) => event.preventDefault();
  document.addEventListener("click", blockDefault, { once: true });
  anchor.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
  );
  document.removeEventListener("click", blockDefault);
  await expect.poll(() => location.pathname).toBe("/%70rofile");
  expect(m.question.open).toBe(false);
  expect(departing.input.isConnected).toBe(true);
  expect(departing.input.value).toBe("page edited");
  expect(unload()).toBe(true);
});

it("a malformed route segment still asks before discarding the profile and falls back safely", async () => {
  const m = await mount();
  change(m, "123456");
  const anchor = document.createElement("a");
  anchor.href = "/%ZZ";
  m.screen.shadowRoot!.append(anchor);
  const blockDefault = (event: MouseEvent) => event.preventDefault();
  document.addEventListener("click", blockDefault, { once: true });
  anchor.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
  );
  document.removeEventListener("click", blockDefault);
  await expect.poll(() => m.question.open).toBe(true);
  expect(location.pathname).toBe("/profile");
  await choose(m, "discard");
  await expect.poll(() => location.pathname).toBe("/my-schedule");
  expect(m.screen.isConnected).toBe(false);
  expect(unload()).toBe(false);
});

it.each(["same-app", "device"] as const)(
  "the actual demo bar %s link respects the edited profile's leave route",
  async (destination) => {
    const m = await mount({
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["person.admin", "system.manage", "person.manage"],
        modules: [],
        onboardingIntent: "demo",
      }),
      getEmailInbox: async () => ({ mode: "unconfigured", count: 0, messages: [] }),
    });
    change(m, "123456");
    await m.screen.updateComplete;
    const bar = m.app.shadowRoot!.querySelector("wt-demo-bar")!;
    await bar.updateComplete;
    const link = bar.shadowRoot!.querySelector<HTMLAnchorElement>(
      destination === "device" ? 'a[href="/app/"]' : 'a[href="/email"]',
    )!;
    expect(link).not.toBeNull();
    let browserDefault = false;
    const blockNavigation = (event: MouseEvent) => {
      browserDefault = !event.defaultPrevented;
      event.preventDefault();
    };
    const click = () => {
      document.addEventListener("click", blockNavigation, { once: true });
      try {
        link.dispatchEvent(
          new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
        );
      } finally {
        document.removeEventListener("click", blockNavigation);
      }
    };
    click();
    if (destination === "device") {
      expect(browserDefault).toBe(true);
      expect(m.question.open).toBe(false);
      expect(telephone(m)).toBe("123456");
      expect(unload()).toBe(true);
      expect(location.pathname).toBe("/profile");
      return;
    }
    await expect.poll(() => m.question.open).toBe(true);
    expect(browserDefault).toBe(false);
    expect(location.pathname).toBe("/profile");
    await choose(m, "keep");
    expect(telephone(m)).toBe("123456");
    expect(unload()).toBe(true);
    click();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe("/email");
    expect(m.screen.isConnected).toBe(false);
    expect(unload()).toBe(false);
  },
);

it.each([
  {
    use: { kind: "department_receipt", id: "bar", name: "Restaurant", active: true },
    path: "/venue-operations/department/bar/view/receipt",
  },
  {
    use: { kind: "section", id: "section-one", internalName: "Lunch", ownerMenuId: "menu-one" },
    path: "/menus/menu/menu-one/view/structure",
  },
  {
    use: {
      kind: "product",
      id: "product-one",
      menuId: "menu-one",
      name: "Staff bread",
      active: true,
    },
    path: "/products/product/product-one",
  },
  { use: { kind: "included-menu" }, path: "/menus/menu/menu-two/view/structure" },
  { use: { kind: "menu-preview" }, path: "/menus/menu/menu-one/view/preview" },
  { use: { kind: "routing-device" }, path: "/devices/device/station-display" },
] as const)(
  "the rendered $use.kind link asks before leaving actual edited profile input",
  async ({ use, path }) => {
    const image = {
      id: "image-one",
      filename: mediaTestReference("one.png"),
      names: { en: "Bread" },
      createdAt: "2026-10-06T10:00:00Z",
      updatedAt: "2026-10-06T10:00:00Z",
      usageCount: 1,
      framing: { x: 5000, y: 5000, zoom: 100 },
      revision: 1,
      sourceFilename: mediaTestReference("one.png"),
      originalFilename: null,
    };
    const m = await mount(
      {
        getMe: async () => ({
          personId: "p1",
          displayName: "Ada",
          email: "ada@example.com",
          roleIds: ["manager"],
          locale: "en-GB",
          venueLocale: "en-GB",
          sessionDefault: "en-GB",
          venueName: "Venue",
          permissions: [
            "menu.manage",
            "venue.view",
            "venue.configure",
            "product.manage",
            "venue.configure",
            "hardware.manage",
          ],
          modules: ["media", "venue-service"],
        }),
        listMenus: async () => [
          {
            id: "menu-one",
            name: "Lunch",
            active: true,
            kind: "menu",
            setPrice: null,
          },
          {
            id: "menu-two",
            name: "Dinner",
            active: true,
            kind: "menu",
            setPrice: null,
          },
        ],
        listLibraryProducts: async () => [],
        listProducts: async () => [],
        listCategories: async () => [],
        getMenuStatuses: async () => ({
          "menu-one": {
            state: "changed",
            clashes: 0,
            version: 1,
            publishedAt: "2026-10-06T10:00:00Z",
            hash: "menu-hash",
          },
        }),
        getMenuStatus: async () => ({
          state: "changed",
          clashes: 0,
          version: 1,
          publishedAt: "2026-10-06T10:00:00Z",
          hash: "menu-hash",
        }),
        getMenuStructure: async () => ({
          rootSectionId: "root",
          root: {
            id: "root",
            internalName: "Lunch",
            names: {},
            image: null,
            color: null,
            members: [],
          },
          nodes: [],
          placeableSetMenus: [],
          includable: [],
          includedBy: [{ id: "menu-two", name: "Dinner" }],
        }),
        getMenuRead(id, parts) {
          return menuReadFixture(this as DashboardApi, id, parts);
        },
        getProductEditor: async () => {
          throw { code: "product.not_found" };
        },
        getVenueDefaults: async () => ({
          defaultTakeawayVatRate: "10.00",
          takeawayVat: false,
          vatRates: ["0.00", "4.00", "10.00", "21.00"],
        }),
        getVenuePrivacy: async () => ({ privacyNoticeUrl: null, privacyEmail: null }),
        getVenueDepartments: async () => [
          { id: "bar", name: "Restaurant", active: true, isDefault: true },
        ],
        getDepartmentReceipt: async () => ({
          receipt: { operationDescription: "Meals" },
          policy: { printTradingName: true },
          receiptLanguage: "en-GB",
          operationDescriptionRequired: true,
          languages: ["en-GB"],
          warningLanguages: [],
          venueAddress: [],
          receiptPrinter: { id: null, choices: [], venue: null },
        }),
      },
      async (url) => {
        if (url === "/management-api/images/image-one") return { image, uses: [use] } as never;
        if (url.startsWith("/management-api/images?"))
          return { images: [image], total: 1 } as never;
        if (url === "/management-api/venue-service/departments-and-zones")
          return {
            departments: [
              {
                id: "bar",
                name: "Restaurant",
                active: true,
                tradingName: null,
                orderStart: "counter",
                paidWhen: "prepay",
                printTradingName: true,
                collectionNumber: "none",
              },
            ],
            zones: [],
            floorZones: [],
            profiles: [],
          } as never;
        if (url === "/management-api/venue-service/routing")
          return {
            zones: [],
            periods: [],
            categories: [],
            products: [],
            cells: [],
            canMakeDefault: false,
            defaultStationId: "bar",
            stations: [{ id: "bar", name: "Bar", active: true }],
            stationTimes: [],
            todayEnds: { timeOfDay: "06:00", tomorrow: true },
            clockReadable: true,
          } as never;
        if (url === "/management-api/stations")
          return [
            {
              id: "bar",
              name: "Bar",
              active: true,
              isDefault: true,
              displayOrder: 0,
              warmAfterMinutes: 5,
              overdueAfterMinutes: 10,
              forgottenAfterMinutes: 15,
              showsRestOfOrder: false,
            },
          ] as never;
        if (url === "/management-api/devices")
          return [
            {
              id: "station-display",
              label: "Bar display",
              kind: "kds",
              active: true,
              madeHereStationIds: [],
              approvedProfileIds: [],
              lastSeenAt: null,
              enrolledAt: "2026-10-06T10:00:00Z",
              deviceProfileId: null,
              profileRetired: false,
              receiptPrinterId: null,
              paymentSlipPrinterId: null,
              cashDrawerPrinterId: null,
              equipment: [],
              batteryLevel: null,
              batteryCharging: null,
              batteryReportedAt: null,
              kitchenScreens: [
                {
                  kind: "station",
                  available: true,
                  everyStation: true,
                  everyZone: true,
                  stations: [{ id: "bar", name: "Bar", available: true }],
                  zones: null,
                  showNonPassStations: true,
                },
              ],
            },
          ] as never;
        if (url === "/management-api/stations/pass-coverage") return [] as never;
        if (
          [
            "/management-api/categories",
            "/management-api/zones",
            "/management-api/products",
            "/management-api/printers",
            "/management-api/stations/bar/printers",
          ].includes(url)
        )
          return [] as never;
        throw new Error(`Unexpected request: ${url}`);
      },
    );
    let link: HTMLAnchorElement;
    if (use.kind === "routing-device") {
      await navigationGuardFor(window)!.write("/prep-stations/view/stations");
      const stations = () =>
        m.app
          .shadowRoot!.querySelector("dashboard-prep-stations-screen")
          ?.shadowRoot?.querySelector("prep-station-table")
          ?.shadowRoot?.querySelector("wt-data-table") ?? null;
      await expect.poll(stations).not.toBeNull();
      const table = stations()!;
      await expect.poll(() => table.shadowRoot!.querySelector(`a[href="${path}"]`)).not.toBeNull();
      link = table.shadowRoot!.querySelector<HTMLAnchorElement>(`a[href="${path}"]`)!;
    } else if (use.kind === "included-menu") {
      await navigationGuardFor(window)!.write("/menus/menu/menu-one/view/structure");
      await expect
        .poll(() => m.app.shadowRoot!.querySelector("dashboard-menus-screen"))
        .not.toBeNull();
      const menus = m.app.shadowRoot!.querySelector("dashboard-menus-screen")!;
      const selector = "[data-test=included-by] a";
      await expect.poll(() => menus.shadowRoot!.querySelector(selector)).not.toBeNull();
      link = menus.shadowRoot!.querySelector<HTMLAnchorElement>(selector)!;
    } else if (use.kind === "menu-preview") {
      await navigationGuardFor(window)!.write("/menus");
      await expect
        .poll(() => m.app.shadowRoot!.querySelector("dashboard-menus-screen"))
        .not.toBeNull();
      const menus = m.app.shadowRoot!.querySelector("dashboard-menus-screen")!;
      const changes = () =>
        menus
          .shadowRoot!.querySelector("wt-data-table")
          ?.shadowRoot?.querySelector<HTMLAnchorElement>("[data-test=changes-menu-one]");
      await expect.poll(changes).toBeTruthy();
      link = changes()!;
    } else {
      await navigationGuardFor(window)!.write("/images");
      await expect
        .poll(() => m.app.shadowRoot!.querySelector("dashboard-image-library"))
        .not.toBeNull();
      const library = m.app.shadowRoot!.querySelector("dashboard-image-library")!;
      await expect
        .poll(() => library.shadowRoot!.querySelector("[data-test=preview-image-one]"))
        .not.toBeNull();
      library.shadowRoot!.querySelector<HTMLElement>("[data-test=preview-image-one]")!.click();
      await expect.poll(() => library.shadowRoot!.querySelector("wt-modal .uses a")).not.toBeNull();
      link = library.shadowRoot!.querySelector<HTMLAnchorElement>("wt-modal .uses a")!;
    }
    const source = m.app.shadowRoot!.querySelector(".body")!.firstElementChild!;
    expect(link.pathname).toBe(path);
    m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=profile]")!.click();
    await expect
      .poll(() =>
        m.app
          .shadowRoot!.querySelector("dashboard-profile-screen")
          ?.shadowRoot?.querySelector("wt-tabs"),
      )
      .not.toBeNull();
    const screen = m.app.shadowRoot!.querySelector("dashboard-profile-screen")!;
    m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-profile-details]")!.click();
    await screen.updateComplete;
    const field = screen.shadowRoot!.querySelector<WtInput>("wt-input[name=telephone]")!;
    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "654321" } }));
    await screen.updateComplete;
    const click = () =>
      link.dispatchEvent(
        new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
      );
    click();
    await expect.poll(() => m.question.open).toBe(true);
    expect(location.pathname).toBe(
      use.kind === "included-menu"
        ? "/profile/view/structure"
        : use.kind === "routing-device"
          ? "/profile/view/stations"
          : "/profile",
    );
    await choose(m, "keep");
    expect(field.value).toBe("654321");
    expect(source.isConnected).toBe(true);
    expect(unload()).toBe(true);
    click();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe(path);
    expect(screen.isConnected).toBe(false);
    expect(unload()).toBe(false);
  },
);

it.each([
  { exit: "sidebar", source: "preview" },
  { exit: "alert", source: "dirty editor" },
])("Back from a $source use, then $exit", async ({ exit, source }) => {
  const orderId = "e518d75c-cecf-41c3-9919-48e1dc522d0d";
  const image = {
    id: "bread",
    filename: mediaTestReference("bread.png"),
    sourceFilename: mediaTestReference("bread.png"),
    originalFilename: "bread.png",
    names: { en: "Bread" },
    createdAt: "2026-10-06T10:00:00Z",
    updatedAt: "2026-10-06T10:00:00Z",
    usageCount: 1,
    framing: { x: 5000, y: 5000, zoom: 100 },
    revision: 1,
    width: 600,
    height: 400,
  };
  const queries: URLSearchParams[] = [];
  const mounted = await mount(
    {
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["menu.manage", "venue.view", "product.manage"],
        modules: ["media"],
      }),
      getProductEditor: async () => {
        throw { code: "product.not_found" };
      },
      getOrder: () => new Promise(() => undefined),
      listAlerts: async () => ({
        visible: true,
        alerts: [
          {
            key: "invoice_delivery.undelivered:sale",
            kind: "ongoing",
            code: "invoice_delivery.uncertain",
            params: { invoice: "FF-16", orderId },
            severity: "error",
            since: null,
            area: "invoice_delivery",
            screen: "orders",
          },
        ],
      }),
    },
    async (url) => {
      if (url === "/management-api/images/bread") {
        return {
          image,
          uses: [{ kind: "product", id: "bread", menuId: "menu", name: "Bread", active: true }],
        } as never;
      }
      if (url.startsWith("/management-api/images?")) {
        queries.push(new URL(url, location.origin).searchParams);
        return { images: [image], total: 30, unusedTotal: 0 } as never;
      }
      throw new Error(`Unexpected request ${url}`);
    },
  );
  const { app } = mounted;
  await navigationGuardFor(window)!.write("/images");
  const library = () => app.shadowRoot!.querySelector("dashboard-image-library")?.shadowRoot;
  const root = () => library()!;
  const lastQuery = () => Object.fromEntries(queries.at(-1) ?? []);
  await expect.poll(() => root()?.querySelector("article")).toBeTruthy();
  const change = (name: string, value: string) =>
    root()
      .querySelector(`[name="${name}"]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
  change("image-search", "bread");
  change("image-show", "low_resolution");
  change("image-sort", "name-desc");
  await expect.poll(lastQuery).toMatchObject({
    search: "bread",
    show: "low_resolution",
    sort: "name",
    direction: "desc",
    offset: "0",
  });
  const pageTwo = {
    search: "bread",
    show: "low_resolution",
    sort: "name",
    direction: "desc",
    offset: "24",
  };
  [...root().querySelectorAll<HTMLElement>("nav wt-button")].at(-1)!.click();
  await expect.poll(lastQuery).toMatchObject(pageTwo);
  root().querySelector<HTMLElement>("[data-test=preview-bread]")!.click();
  const use = () => root().querySelector<HTMLAnchorElement>('a[href="/products/product/bread"]');
  await expect.poll(use).toBeTruthy();
  if (source === "dirty editor") {
    root().querySelector<HTMLElement>("[data-test=edit-preview]")!.click();
    await expect.poll(() => root().querySelector("[name=name-en]")).toBeTruthy();
    change("name-en", "Unsaved");
    history.back();
    await expect.poll(() => mounted.question.open).toBe(true);
    await choose(mounted, "keep");
    expect(location.pathname).toBe("/images/photo/bread/view/edit");
    use()!.click();
    await expect.poll(() => mounted.question.open).toBe(true);
    await choose(mounted, "keep");
    expect(location.pathname).toBe("/images/photo/bread/view/edit");
    expect(root().querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-en]")?.value).toBe(
      "Unsaved",
    );
    use()!.click();
    await expect.poll(() => mounted.question.open).toBe(true);
    await choose(mounted, "discard");
  } else use()!.click();
  await expect.poll(() => location.pathname).toBe("/products/product/bread");
  const beforeBack = queries.length;
  history.back();
  await expect.poll(() => location.pathname).toBe("/images");
  await expect.poll(() => queries.length).toBeGreaterThan(beforeBack);
  expect(lastQuery()).toMatchObject(pageTwo);
  change("image-show", "all");
  await expect.poll(lastQuery).toMatchObject({ search: "bread", offset: "0" });
  history.forward();
  await expect.poll(() => location.pathname).toBe("/products/product/bread");
  const beforeSecondBack = queries.length;
  history.back();
  await expect.poll(() => location.pathname).toBe("/images");
  await expect.poll(() => queries.length).toBeGreaterThan(beforeSecondBack);
  expect(queries.at(-1)!.get("show")).toBeNull();
  expect(lastQuery()).toMatchObject({ search: "bread", offset: "0" });
  if (exit === "alert") {
    const goToOrder = () => {
      const bell = app.shadowRoot!.querySelector("dashboard-alerts-bell")?.shadowRoot;
      return bell ? firstInAlertRows(bell, "[data-test=alert-go-to]") : undefined;
    };
    await expect.poll(goToOrder).toBeTruthy();
    goToOrder()!.click();
    await expect.poll(() => location.pathname).toBe(`/orders/order/${orderId}`);
  } else {
    app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-orders]")!.click();
    await expect.poll(() => location.pathname).toBe("/orders");
  }
  expect(location.search).toBe("");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-images]")!.click();
  await expect.poll(lastQuery).toMatchObject({ search: "", sort: "relevance", offset: "0" });
  expect(queries.at(-1)!.get("show")).not.toBe("low_resolution");
  await expect
    .poll(
      () =>
        root()?.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=image-show]")
          ?.value,
    )
    .toBe("all");
});

describe("a product swatch link under the app's link router", () => {
  async function swatch(busy: boolean, open?: () => void) {
    const m = await mount({
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["product.manage", "venue.view"],
        modules: [],
      }),
    });
    const host = document.createElement("div");
    host.attachShadow({ mode: "open" });
    m.screen.shadowRoot!.append(host);
    render(
      productMedia({
        key: "probe",
        name: "Probe",
        image: null,
        color: null,
        busy,
        ...(open ? { open } : {}),
      }),
      host.shadowRoot!,
    );
    const anchor = host.shadowRoot!.querySelector("a")!;
    let leaked = false;
    anchor.addEventListener("click", (event) => {
      if (event.defaultPrevented) return;
      leaked = true;
      event.preventDefault();
    });
    const write = vi.spyOn(navigationGuardFor(window)!, "write");
    const event = new MouseEvent("click", { bubbles: true, composed: true, cancelable: true });
    anchor.querySelector("span")!.dispatchEvent(event);
    return { m, event, write, leaked: () => leaked };
  }

  it("does nothing when busy: the browser does not follow it and the app does not route it", async () => {
    const { event, write, leaked } = await swatch(true);
    expect(event.defaultPrevented).toBe(true);
    expect(leaked()).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/profile");
  });

  it("opens the product's Edit in place when the list gives it a way to, without routing", async () => {
    const open = vi.fn();
    const { event, write, leaked } = await swatch(false, open);
    expect(open).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(leaked()).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/profile");
  });

  it("is routed in the app to the product's Edit when nothing opens it in place", async () => {
    const { event, write, leaked } = await swatch(false);
    expect(event.defaultPrevented).toBe(true);
    expect(leaked()).toBe(false);
    expect(write).toHaveBeenCalled();
    const url = new URL(String(write.mock.calls[0]![0]));
    expect(`${url.pathname}${url.search}`).toBe("/products/product/probe?field=image");
    await expect.poll(() => location.pathname).toBe("/products/product/probe");
  });
});

it("keeps a changed menu when asked and returns to the list on Discard from its parent link", async () => {
  const m = await mountMenuList();
  const address = "/menus/menu/menu-one/view/structure";
  await navigationGuardFor(window)!.write(address);
  await userEvent.click(page.getByRole("button", { name: "Actions: Burger" }));
  await userEvent.click(page.getByRole("button", { name: "Remove", exact: true }));
  const back = page
    .getByRole("navigation", { name: "Path to this menu" })
    .getByRole("link", { name: "Menus", exact: true });

  await back.click();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "keep");
  expect(location.pathname).toBe(address);
  await expect
    .element(page.getByRole("button", { name: "Actions: Burger" }))
    .not.toBeInTheDocument();

  await back.click();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "discard");
  await expect.poll(() => location.pathname).toBe("/menus");
});

it.each(["structure", "home"] as const)(
  "waits for a sent %s Save before asking to discard or leaving the menu",
  async (view) => {
    type Result = Awaited<ReturnType<DashboardApi["saveMenuHome"]>>;
    type Read = Awaited<ReturnType<DashboardApi["getMenuRead"]>>;
    let answer!: (result: Result) => void;
    let refuse!: (error: unknown) => void;
    let finishRefresh!: (result: Read) => void;
    const refused = new Promise<Result>((_resolve, reject) => {
      refuse = reject;
    });
    const accepted = new Promise<Result>((resolve) => {
      answer = resolve;
    });
    const refresh = new Promise<Read>((resolve) => {
      finishRefresh = resolve;
    });
    const save = vi
      .fn<() => Promise<Result>>()
      .mockReturnValueOnce(refused)
      .mockReturnValueOnce(accepted);
    const fixture = menuProductApi();
    const home = { homeSectionId: "home", shortcuts: [], order: "home_first" as const };
    const getMenuRead = vi.fn(fixture.getMenuRead!);
    const m = await mount({
      ...fixture,
      getMenuRead,
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["menu.manage", "venue.view"],
        modules: [],
      }),
      saveMenuStructure: save,
      saveMenuHome: save,
      getMenuHome: async () => home,
    });
    const guard = navigationGuardFor(window)!;
    const address = "/menus/menu/menu-one/view/" + view;
    await guard.write(address);
    const screen = m.app.shadowRoot!.querySelector("dashboard-menus-screen")!;
    if (view === "structure") {
      await userEvent.click(page.getByRole("button", { name: "Actions: Burger" }));
      await userEvent.click(page.getByRole("button", { name: "Remove", exact: true }));
    } else {
      await userEvent.click(page.getByRole("radio", { name: "Full menu" }));
    }
    const button = screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      `[data-test="${view}-save"]`,
    )!;

    try {
      await userEvent.click(button);
      expect(save).toHaveBeenCalledTimes(1);
      const first = guard.write("/menus");
      await m.question.updateComplete;
      expect(m.question.open).toBe(false);
      expect(location.pathname).toBe(address);
      refuse({ code: "connection.failed" });
      await expect.poll(() => m.question.open).toBe(true);
      await choose(m, "keep");
      expect(await first).toBe("kept");
      expect(location.pathname).toBe(address);

      await userEvent.click(button);
      expect(save).toHaveBeenCalledTimes(2);
      const second = guard.write("/menus");
      await m.question.updateComplete;
      expect(m.question.open).toBe(false);
      expect(location.pathname).toBe(address);
      getMenuRead.mockReturnValueOnce(refresh);
      answer({ ...home, order: "menu_first", dropped: [] });
      await expect.poll(() => location.pathname).toBe("/menus");
      expect(await second).toBe("proceeded");
      expect(getMenuRead.mock.results.at(-1)?.value).toBe(refresh);
      expect(m.question.open).toBe(false);
    } finally {
      refuse({ code: "connection.failed" });
      answer({ ...home, order: "menu_first", dropped: [] });
      finishRefresh({});
    }
  },
);

it.each(["back", "cancel", "save"] as const)(
  "keeps the staged Structure change when closing a section editor with %s",
  async (close) => {
    const fixture = menuProductApi();
    const m = await mount({
      ...fixture,
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["menu.manage", "venue.view"],
        modules: [],
      }),
      getMenuStructure: async (id) => {
        const structure = await fixture.getMenuStructure!(id);
        return {
          ...structure,
          nodes: [
            ...structure.nodes,
            {
              memberId: "m-drinks",
              ref: { kind: "section", sectionId: "s-drinks" },
              internalName: "Drinks",
              names: {},
              image: null,
              color: null,
              ownerMenuId: "menu-one",
              children: [],
            },
          ],
        };
      },
    });
    const address = "/menus/menu/menu-one/view/structure";
    await navigationGuardFor(window)!.write(address);
    const screen = m.app.shadowRoot!.querySelector("dashboard-menus-screen")!;
    const form = () =>
      screen.shadowRoot!.querySelector<HTMLElementTagNameMap["dashboard-section-details-form"]>(
        '[data-test="section-form"]',
      )!;
    await userEvent.click(page.getByRole("button", { name: "Actions: Burger" }));
    await userEvent.click(page.getByRole("button", { name: "Remove", exact: true }));
    await userEvent.click(page.getByRole("button", { name: "Actions: Drinks" }));
    await userEvent.click(page.getByRole("link", { name: "Edit…", exact: true }));
    const editorAddress = `${address}/edit-section/s-drinks`;
    await expect.poll(() => location.pathname).toBe(editorAddress);
    expect(m.question.open).toBe(false);
    if (close !== "cancel") {
      const field = form().shadowRoot!.querySelector<WtInput>('wt-input[name="internalName"]')!;
      await userEvent.fill(field.shadowRoot!.querySelector("input")!, "Cold drinks");
    }
    if (close === "back") {
      history.back();
      await expect.poll(() => m.question.open).toBe(true);
      await choose(m, "keep");
      await expect.poll(() => location.pathname).toBe(editorAddress);
      expect(form().open).toBe(true);
      history.back();
      await expect.poll(() => m.question.open).toBe(true);
      await choose(m, "discard");
    } else {
      await userEvent.click(
        form().shadowRoot!.querySelector<HTMLElement>(`[data-test="${close}"]`)!,
      );
    }
    await expect.poll(() => location.pathname).toBe(address);
    await expect.poll(() => form().open).toBe(false);
    expect(m.question.open).toBe(false);
    const save = screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      '[data-test="structure-save"]',
    )!;
    expect(save.disabled).toBe(false);
    expect(page.getByRole("button", { name: "Actions: Burger" }).elements()).toHaveLength(0);
    await expect
      .element(
        page.getByRole("button", {
          name: close === "save" ? "Actions: Cold drinks" : "Actions: Drinks",
        }),
      )
      .toBeVisible();
  },
);

it("asks about an edited placement on Back while keeping the staged Structure change", async () => {
  const fixture = menuProductApi();
  const m = await mount({
    ...fixture,
    getMe: async () => ({
      personId: "p1",
      displayName: "Ada",
      email: "ada@example.com",
      roleIds: ["manager"],
      locale: "en-GB",
      venueLocale: "en-GB",
      sessionDefault: "en-GB",
      venueName: "Venue",
      permissions: ["menu.manage", "venue.view"],
      modules: [],
    }),
    getMenuStructure: async (id) => {
      const structure = await fixture.getMenuStructure!(id);
      if (id === "wine")
        return {
          ...structure,
          rootSectionId: "s-wine",
          root: {
            id: "s-wine",
            internalName: "Wine",
            names: {},
            image: null,
            color: null,
            members: [],
          },
          nodes: [],
        };
      return {
        ...structure,
        includable: [{ id: "wine", name: "Wine", rootSectionId: "s-wine" }],
        nodes: [
          ...structure.nodes,
          {
            memberId: "m-drinks",
            ref: { kind: "section", sectionId: "s-drinks" },
            internalName: "Drinks",
            names: {},
            image: null,
            color: null,
            includedMenuId: "drinks",
            ownerMenuId: "drinks",
            folder: { showAsFolder: true, overrides: { names: { en: "Drinks list" } } },
            children: [],
          },
        ],
      };
    },
  });
  const address = "/menus/menu/menu-one/view/structure";
  const editor = `${address}/edit-placement/m-drinks`;
  await navigationGuardFor(window)!.write(address);
  await userEvent.click(page.getByRole("button", { name: "Actions: Burger" }));
  await userEvent.click(page.getByRole("button", { name: "Remove", exact: true }));
  const open = async () => {
    await userEvent.click(page.getByRole("button", { name: "Actions: Menu: Drinks" }));
    await userEvent.click(page.getByRole("link", { name: "Edit…", exact: true }));
    await expect.poll(() => location.pathname).toBe(editor);
  };
  await open();
  history.back();
  await expect.poll(() => location.pathname).toBe(address);
  expect(m.question.open).toBe(false);

  await open();
  const screen = m.app.shadowRoot!.querySelector("dashboard-menus-screen")!;
  const form = screen.shadowRoot!.querySelector("dashboard-include-folder-form")!;
  const field = form.shadowRoot!.querySelector<WtInput>('wt-input[name="names-en"]')!;
  await userEvent.fill(field.shadowRoot!.querySelector("input")!, "Cold drinks");
  history.back();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "keep");
  await expect.poll(() => location.pathname).toBe(editor);
  expect(field.value).toBe("Cold drinks");
  history.back();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "discard");
  await expect.poll(() => location.pathname).toBe(address);
  await expect.poll(() => form.open).toBe(false);
  expect(page.getByRole("button", { name: "Actions: Burger" }).elements()).toHaveLength(0);
  expect(
    screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      '[data-test="structure-save"]',
    )!.disabled,
  ).toBe(false);
  await userEvent.click(page.getByRole("button", { name: "Actions: Lunch", exact: true }));
  await userEvent.click(page.getByRole("button", { name: "Include a menu…" }));
  await userEvent.click(page.getByRole("combobox", { name: "Include a menu" }));
  await userEvent.click(page.getByRole("option", { name: "Wine", exact: true }));
  await userEvent.click(page.getByRole("button", { name: "Actions: Menu: Wine" }));
  await userEvent.click(page.getByRole("button", { name: "Edit…", exact: true }));
  await userEvent.fill(field.shadowRoot!.querySelector("input")!, "Wine by the glass");

  history.forward();
  await expect.poll(() => m.question.open).toBe(true);
  expect(field.value).toBe("Wine by the glass");
  await choose(m, "discard");
  await expect.poll(() => location.pathname).toBe(editor);
  await expect.poll(() => field.value).toBe("Drinks list");
  history.back();
  await expect.poll(() => location.pathname).toBe(address);

  expect(page.getByRole("button", { name: "Actions: Menu: Wine" }).query()).not.toBeNull();
  await userEvent.click(page.getByRole("button", { name: "Actions: Menu: Drinks" }));
  await userEvent.click(page.getByRole("button", { name: "Remove", exact: true }));
  history.forward();
  await expect.element(page.getByText("This menu placement is no longer available.")).toBeVisible();
  expect(location.pathname).toBe(address);
  expect(form.open).toBe(false);
});

describe("a Structure tab product row's Edit product link under the app's link router", () => {
  it.each(["product", "variant"] as const)(
    "asks about the edited %s while keeping staged work in Menu Structure",
    async (edited) => {
      const parent = { ...menuProduct, variants: [menuProductVariant] };
      const fixture = menuProductApi(parent);
      const m = await mount({
        ...fixture,
        listLibraryProducts: async () => [parent, { ...menuProduct, id: "p-salad", name: "Salad" }],
        getMe: async () => ({
          personId: "p1",
          displayName: "Ada",
          email: "ada@example.com",
          roleIds: ["manager"],
          locale: "en-GB",
          venueLocale: "en-GB",
          sessionDefault: "en-GB",
          venueName: "Venue",
          permissions: ["menu.manage", "venue.view", "product.manage"],
          modules: [],
        }),
        getMenuStructure: async (id) => {
          const structure = await fixture.getMenuStructure!(id);
          return {
            ...structure,
            nodes: [
              ...structure.nodes,
              {
                memberId: "m-salad",
                ref: { kind: "product", productId: "p-salad" },
              },
            ],
          };
        },
      });
      const address = "/menus/menu/menu-one/view/structure";
      const productAddress = `${address}/edit-product/p-burger`;
      await navigationGuardFor(window)!.write(address);
      const root = m.app.shadowRoot!.querySelector("dashboard-menus-screen")!.shadowRoot!;
      const editor = () => root.querySelector<ProductEditor>("dashboard-product-editor")!;
      const salad = page.getByRole("button", { name: "Actions: Salad" });
      await userEvent.click(salad);
      await userEvent.click(page.getByRole("button", { name: "Remove", exact: true }));
      const open = async () => {
        await userEvent.click(page.getByRole("button", { name: "Actions: Burger" }));
        await userEvent.click(page.getByRole("link", { name: "Edit product" }));
        await expect.poll(() => location.pathname).toBe(productAddress);
        await expect.poll(() => editor().open).toBe(true);
      };
      await open();
      history.back();
      await expect.poll(() => location.pathname).toBe(address);
      await expect.poll(() => editor().open).toBe(false);
      expect(m.question.open).toBe(false);
      await open();
      const childAddress = `${productAddress}/edit-variant/half`;
      const child = () => editor().shadowRoot!.querySelector("dashboard-variant-form")!;
      const edit = edited === "variant";
      const nameField = (root: ShadowRoot) =>
        root.querySelector<WtInput>('wt-input[name="name"]')!.shadowRoot!.querySelector("input")!;
      await userEvent.fill(nameField(editor().shadowRoot!), "Edited Burger");
      if (edit) {
        const table = editor().shadowRoot!.querySelector("dashboard-variant-table")!;
        table.shadowRoot!.querySelector<HTMLElement>('[data-test="edit-row-0"]')!.click();
        await expect.poll(() => location.pathname).toBe(childAddress);
        await expect.poll(() => child().open).toBe(true);
        await userEvent.fill(nameField(child().shadowRoot!), "Edited Half");
      }
      history.back();
      await expect.poll(() => m.question.open).toBe(true);
      await choose(m, "keep");
      await expect.poll(() => location.pathname).toBe(edit ? childAddress : productAddress);
      expect(editor().currentValue.name).toBe("Edited Burger");
      if (edit) expect(nameField(child().shadowRoot!).value).toBe("Edited Half");
      history.back();
      await expect.poll(() => m.question.open).toBe(true);
      await choose(m, "discard");
      await expect.poll(() => location.pathname).toBe(edit ? productAddress : address);
      await expect.poll(() => editor().open).toBe(edit);
      if (edit) {
        await expect.poll(() => child().open).toBe(false);
        expect(editor().currentValue.name).toBe("Edited Burger");
        expect(editor().currentValue.variants[0]?.name).toBe("Half portion");
        expect(m.question.open).toBe(false);
        history.forward();
        await expect.poll(() => child().open).toBe(true);
        await userEvent.fill(nameField(child().shadowRoot!), "Discarded Half");
        await userEvent.click(
          child().shadowRoot!.querySelector<HTMLElement>('[data-test="variant-cancel"]')!,
        );
        await expect.poll(() => location.pathname).toBe(productAddress);
        expect(child().open).toBe(false);
        expect(editor().currentValue.variants[0]?.name).toBe("Half portion");
        expect(m.question.open).toBe(false);
      }
      expect(salad.elements()).toHaveLength(0);
      expect(
        root.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="structure-save"]')!
          .disabled,
      ).toBe(false);
    },
  );

  it("is routed in the app to that product's editor", async () => {
    const m = await mount({
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["product.manage", "venue.view"],
        modules: [],
      }),
    });
    const host = document.createElement("div");
    host.attachShadow({ mode: "open" });
    m.screen.shadowRoot!.append(host);
    const tree = document.createElement("dashboard-menu-structure-table") as MenuStructureTable;
    tree.nodes = [{ memberId: "m-burger", ref: { kind: "product", productId: "p-burger" } }];
    tree.products = [{ id: "p-burger", name: "Burger", image: null, available: true } as Product];
    tree.menuName = "Lunch";
    host.shadowRoot!.append(tree);
    await tree.updateComplete;
    const table = tree.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const menu = table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      '[data-test="actions-m-burger"]',
    )!;
    menu.show();
    const link = menu.querySelector<HTMLAnchorElement>('a[data-test="edit-product-m-burger"]')!;
    let leaked = false;
    link.addEventListener("click", (event) => {
      if (event.defaultPrevented) return;
      leaked = true;
      event.preventDefault();
    });
    const write = vi.spyOn(navigationGuardFor(window)!, "write");
    const event = new MouseEvent("click", { bubbles: true, composed: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(leaked).toBe(false);
    expect(write).toHaveBeenCalled();
    expect(new URL(String(write.mock.calls[0]![0])).pathname).toBe("/products/product/p-burger");
    await expect.poll(() => location.pathname).toBe("/products/product/p-burger");
    expect(m.app.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();
  });
});

it("keeps or discards a booking draft on Back and returns focus to Edit", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  onTestFinished(() => page.viewport(viewport.width, viewport.height));
  await page.viewport(1280, 900);
  const day = new Date().toISOString().slice(0, 10);
  const address = `/bookings/date/${day}/booking/bk-late`;
  const booking = {
    id: "bk-late",
    bookingDate: day,
    bookingTime: "20:00:00",
    partySize: 4,
    contactName: "Morgan",
    contactPhone: null,
    notes: null,
    tables: [],
    tabId: null,
    status: "booked",
    createdBy: "p1",
    createdAt: "2026-08-19T10:00:00.000Z",
    payments: [],
  };
  const m = await mount(
    {
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["booking.manage", "venue.view"],
        modules: ["bookings"],
      }),
    },
    async <T>(url: string) =>
      (url.startsWith("/management-api/bookings?")
        ? [booking]
        : url === "/management-api/bookings/preview"
          ? {
              tables: [],
              until: "22:00",
              problem: null,
              alsoBooked: [],
              lostUntil: null,
              evening: null,
              past: false,
            }
          : []) as T,
  );
  await navigationGuardFor(window)!.write("/bookings");
  const root = m.app.shadowRoot!.querySelector("dashboard-bookings-screen")!.shadowRoot!;
  const rows = () => root.querySelector("wt-data-table")?.shadowRoot;
  const edit = () => rows()?.querySelector<HTMLElement>('a[aria-label="Edit: Morgan"]') ?? null;
  await expect.poll(edit).not.toBeNull();
  await userEvent.click(edit()!);
  await expect.poll(() => location.pathname).toBe(address);
  const form = root.querySelector("dashboard-booking-form")!;
  await expect.poll(() => form.open).toBe(true);
  const name = form.shadowRoot!.querySelector<WtInput>('[name="contact-name"]')!;
  await userEvent.fill(name.shadowRoot!.querySelector("input")!, "Morgan and guests");
  history.back();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "keep");
  expect(location.pathname).toBe(address);
  expect(form.open).toBe(true);
  expect(name.value).toBe("Morgan and guests");
  history.back();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "discard");
  await expect.poll(() => location.pathname).toBe("/bookings");
  await expect.poll(() => form.open).toBe(false);
  await expect.poll(() => rows()?.activeElement).toBe(edit());
});

describe("Options browser history", () => {
  async function editOption() {
    const base = "/options/list/cooking";
    const option = {
      id: "rare",
      name: "Rare",
      kitchenName: "RAR",
      customerName: { en: "Pink inside" },
      available: true,
    };
    const m = await mount({
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["menu.manage", "venue.view"],
        modules: [],
      }),
      listOptionLists: async () => [
        {
          id: "cooking",
          name: "Cooking",
          customerName: { en: "How cooked?" },
          kitchenName: "COOK",
          active: true,
          defaultLabelId: "rare",
          labels: [option],
          usage: { products: 2 },
        },
      ],
    });
    await navigationGuardFor(window)!.write(base);
    const form = () =>
      m.app
        .shadowRoot!.querySelector("dashboard-modifiers-screen")
        ?.shadowRoot?.querySelector("dashboard-option-list-form");
    await expect.poll(() => form()?.open).toBe(true);
    const list = form()!;
    const parentName = list.shadowRoot!.querySelector<WtInput>('wt-input[name="name"]')!;
    parentName.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Edited list" } }));
    await list.updateComplete;
    list.shadowRoot!.querySelector<HTMLElement>('[data-test="open-label-0"]')!.click();
    const childAddress = `${base}/edit-option/rare`;
    await expect.poll(() => location.pathname).toBe(childAddress);
    const child = list.shadowRoot!.querySelector("dashboard-option-label-form")!;
    await expect.poll(() => child.open).toBe(true);
    const optionName = child.shadowRoot!.querySelector<WtInput>('wt-input[name="label-name"]')!;
    optionName.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Edited option" } }));
    await child.updateComplete;
    return { ...m, base, childAddress, child, optionName, parentName };
  }

  it("asks on Back about the edited option and preserves the dirty list", async () => {
    const m = await editOption();
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    expect(location.pathname).toBe(m.childAddress);
    await choose(m, "keep");
    expect(m.child.open).toBe(true);
    expect(m.optionName.value).toBe("Edited option");
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe(m.base);
    expect(m.child.open).toBe(false);
    expect(m.parentName.value).toBe("Edited list");
  });

  it("asks once when Escape closes an edited option over its dirty list", async () => {
    const m = await editOption();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe(m.base);
    expect(m.child.open).toBe(false);
    expect(m.question.open).toBe(false);
    expect(m.parentName.value).toBe("Edited list");
  });
});

describe("Set menu variants browser history", () => {
  const base = "/set-menus/menu/daily";
  const address = `${base}/variants/wine-item`;

  async function onSetMenu(path: string, saveSetMenuVariantChoices = vi.fn()) {
    const m = await mount({
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["menu.manage", "venue.view"],
        modules: [],
      }),
      listMenus: async () => [
        {
          id: "daily",
          name: "Daily menu",
          kind: "set_menu",
          active: true,
          setPrice: "14.00",
          heldBy: [],
        },
      ],
      readSetMenu: async () => wineDetails,
      saveSetMenuVariantChoices,
    });
    await navigationGuardFor(window)!.write(path);
    const dialog = page.getByRole("dialog", { name: "Variants for Wine" });
    const bottle = page.getByRole("switch", { name: "Include Bottle" });
    const choices = () =>
      page.elementLocator(
        m.app
          .shadowRoot!.querySelector("dashboard-set-menus-screen")!
          .shadowRoot!.querySelector("dashboard-set-menu-editor")!
          .shadowRoot!.querySelector("dashboard-set-menu-dishes")!
          .shadowRoot!.querySelector("dashboard-set-menu-dish-choices")!,
      );
    return {
      ...m,
      dialog,
      bottle,
      choices,
      open: () => page.getByRole("link", { name: "Edit variants for Wine" }).click(),
      change: async () => {
        await expect.element(dialog).toBeVisible();
        expect(location.pathname).toBe(address);
        (bottle.element() as HTMLElement).focus();
        await userEvent.keyboard(" ");
        await expect.element(bottle).not.toBeChecked();
      },
      save: () => choices().getByRole("button", { name: "Save", exact: true }).click(),
    };
  }

  it("keeps unsaved terms while variants open and close, asking only about the variants", async () => {
    const m = await onSetMenu(base);
    const name = page.getByRole("textbox", { name: "Name", exact: true });
    await name.fill("Edited menu");
    await m.open();
    await expect.element(m.dialog).toBeVisible();
    expect(m.question.open).toBe(false);
    history.back();
    await expect.poll(() => location.pathname).toBe(base);
    await expect.element(m.dialog).not.toBeInTheDocument();
    expect(m.question.open).toBe(false);

    await m.open();
    await m.change();
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "keep");
    expect(location.pathname).toBe(address);
    await expect.element(m.bottle).not.toBeChecked();
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe(base);
    await expect.element(m.dialog).not.toBeInTheDocument();
    await expect.element(name).toHaveValue("Edited menu");

    await page.getByRole("link", { name: "Set menus", exact: true }).last().click();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "keep");
    expect(location.pathname).toBe(base);
    await expect.element(name).toHaveValue("Edited menu");
  });

  it.each(["saved", "refused"])(
    "holds Back during Save until the write finishes, and asks nothing: %s",
    async (outcome) => {
      const write = deferred<SetMenuDetails>();
      const m = await onSetMenu(base, vi.fn().mockReturnValue(write.promise));
      await m.open();
      await m.change();
      await m.save();
      const popped = new Promise<void>((resolve) =>
        window.addEventListener("popstate", () => resolve(), { once: true }),
      );
      history.back();
      await popped;
      await expect.poll(() => navigationGuardFor(window)!.hasPendingNavigation).toBe(false);
      expect(location.pathname).toBe(address);
      expect(m.question.open).toBe(false);
      await expect.element(m.dialog).toBeVisible();
      if (outcome === "saved") {
        write.resolve(wineDetails);
        await expect.poll(() => location.pathname).toBe(base);
        await expect.element(m.dialog).not.toBeInTheDocument();
      } else {
        write.reject({ code: "set_menu.not_found" });
        await expect
          .element(m.choices().getByRole("alert"))
          .toMatchTextContent("That set menu could not be found.");
        expect(location.pathname).toBe(address);
      }
      expect(m.question.open).toBe(false);
    },
  );

  it("goes back one step when the save finishes while Back is being held", async () => {
    const write = deferred<SetMenuDetails>();
    const m = await onSetMenu(base, vi.fn().mockReturnValue(write.promise));
    await m.open();
    await m.change();
    const opened = navigationGuardFor(window)!.position;
    const choices = m.choices().element();
    await m.save();
    const back = vi.spyOn(history, "back");
    const go = history.go.bind(history);
    // The variants window is removed before the guard has put its address back.
    vi.spyOn(history, "go").mockImplementationOnce((delta) => {
      write.resolve(wineDetails);
      void expect
        .poll(() => choices.isConnected)
        .toBe(false)
        .then(() => go(delta));
    });
    history.back();
    await expect.element(m.dialog).not.toBeInTheDocument();
    await expect.poll(() => navigationGuardFor(window)!.hasPendingNavigation).toBe(false);
    // Time for any second step back to land.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(back).toHaveBeenCalledOnce();
    expect(navigationGuardFor(window)!.position).toEqual({ ...opened, index: opened.index - 1 });
    expect(location.pathname).toBe(base);
  });

  it("clears a fresh variants address after Save, asking nothing", async () => {
    const m = await onSetMenu(address, vi.fn().mockResolvedValue(wineDetails));
    await m.change();
    await m.save();
    await expect.poll(() => location.pathname).toBe(base);
    await expect.element(m.dialog).not.toBeInTheDocument();
    expect(m.question.open).toBe(false);
  });

  it("clears the variants address when selecting Set menus again", async () => {
    const m = await onSetMenu(address);
    await expect.element(m.dialog).toBeVisible();
    m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-set-menus]")!.click();
    await expect.poll(() => location.pathname).toBe("/set-menus");
  });

  it("clears a customer style address when selecting Set menus again", async () => {
    const m = await onSetMenu(customerStylePath("set-menus", "daily", "terrace", true));
    m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-set-menus]")!.click();
    await expect.poll(() => location.pathname).toBe("/set-menus");
  });
});

describe.each([
  { list: "menus", tab: "/menus/menu/menu-one/view/customer-menu" },
  { list: "set-menus", tab: "/set-menus/menu/daily/view/customer" },
] as const)("Customer menu style browser history on $list", ({ list, tab }) => {
  const saved = (id: string, name: string): CustomerMenuStyle => ({
    id,
    name,
    isDefault: id === "default",
    appearance: {},
    affectedMenus: [],
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const change = page.getByRole("link", { name: "Change…", exact: true });
  const shows = (name: string) =>
    expect
      .element(page.getByRole("combobox", { name: `Style ${name}`, exact: true }))
      .toBeVisible();

  async function onTab(overrides: Partial<DashboardApi> = {}) {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1280, 900);
    const m = await mountMenuList({
      listMenus: async () => [
        { id: "menu-one", name: "Lunch", active: true, kind: "menu", setPrice: null },
        { id: "daily", name: "Daily", active: true, kind: "set_menu", setPrice: "14.00" },
      ],
      readSetMenu: async () => wineDetails,
      getCustomerSettings: async () => ({
        styleId: null,
        online: { enabled: false, address: "lunch", photos: "large" },
        print: DEFAULT_CUSTOMER_MENU_PRINT,
      }),
      getCustomerMenuCloudStatus: async () => ({ status: "unavailable" }),
      getCustomerStyles: async () => [saved("default", "Default"), saved("terrace", "Terrace")],
      getCustomerPreview: async () => ({ state: "unpublished" }),
      ...overrides,
    });
    await navigationGuardFor(window)!.write(tab);
    const inTab = (selector: string) =>
      m.app
        .shadowRoot!.querySelector(`dashboard-${list}-screen`)
        ?.shadowRoot?.querySelector<HTMLElement & { value: string }>(selector);
    const dialog = () => inTab("dashboard-menu-customer-style-dialog")!.shadowRoot!;
    const pick = (selector: string, value: string) =>
      inTab(selector)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    const orientation = '[name="customer-print-orientation"]';
    await expect.element(change).toHaveAttribute("href");
    return {
      ...m,
      inTab,
      dialog,
      open: async () => {
        await change.click();
        await shows("Use venue default");
        expect(location.pathname).toBe(`${tab}/style/venue-default`);
      },
      choose: async (id: string) => {
        await chooseOption(dialog().querySelector('[name="customer-menu-style"]')!, id);
        await expect.poll(() => location.pathname).toBe(`${tab}/style/${id}`);
      },
      rename: () => page.getByRole("link", { name: "Rename…", exact: true }).click(),
      cancel: () => page.elementLocator(dialog().querySelector("[data-style-cancel]")!).click(),
      gone: async () => {
        // The browser's own address shows the tab before the guard has finished with Back.
        await expect.poll(() => new URL(navigationGuardFor(window)!.href).pathname).toBe(tab);
        await expect.poll(() => dialog().querySelector("wt-modal")).toBeNull();
      },
      editTab: async () => {
        if (list === "menus") pick('[name="customer-menu-mode"]', "print");
        await expect.poll(() => inTab(orientation)?.value).toBe("portrait");
        pick(orientation, "landscape");
        await expect.poll(() => inTab(orientation)?.value).toBe("landscape");
      },
      tabStillEdited: async () => {
        expect(inTab(orientation)?.value).toBe("landscape");
        expect(m.question.open).toBe(false);
        expect(unload()).toBe(true);
      },
    };
  }

  it("with unsaved Customer menu settings, opening the style window, choosing another style, Rename…, its Cancel, and closing ask nothing and keep the settings", async () => {
    const m = await onTab();
    await m.editTab();
    await m.open();
    await m.choose("terrace");
    await m.rename();
    await expect.poll(() => location.pathname).toBe(`${tab}/style/terrace/edit/rename`);
    await m.cancel();
    await expect.poll(() => location.pathname).toBe(`${tab}/style/terrace`);
    await shows("Terrace");
    await m.cancel();
    await m.gone();
    await m.tabStillEdited();
    history.forward();
    await shows("Terrace");
    history.back();
    await m.gone();
    await m.tabStillEdited();
  });

  it("Use style closes the window, asks nothing and leaves the picked style unsaved on the tab", async () => {
    const m = await onTab();
    await m.open();
    await m.choose("terrace");
    expect(unload()).toBe(false);
    await button("Use style").click();
    await m.gone();
    expect(m.question.open).toBe(false);
    expect(unload()).toBe(true);
    await expect.element(change).toHaveAttribute("href", `${tab}/style/terrace`);
  });

  it.each([1280, 390])(
    "a style that has gone floats under the Style line at %i px, moves nothing, and goes with the next choice or ✕",
    async (width) => {
      const { menu } = published();
      const m = await onTab({ getCustomerPreview: async () => ({ state: "published", menu }) });
      await page.viewport(width, 900);
      const roots = () => [
        m.inTab(".customer-menu-editor")!,
        m.dialog(),
        m.inTab("dashboard-menu-online-preview")!.shadowRoot!,
      ];
      const find = (selector: string) =>
        roots().flatMap((root) => [...root.querySelectorAll<HTMLElement>(selector)]);
      const box = () => find("wt-banner")[0];
      const place = (selector: string) =>
        JSON.stringify(find(selector)[0]?.getBoundingClientRect());
      const above = [
        ...(list === "menus" ? ['[name="customer-menu-mode"]'] : []),
        ".style-card",
        ".style-card wt-button",
      ];
      const below = [".online-workspace", '[name="customer-preview-language"]'];
      const fixed = [...above, '[name="customer-menu-view"]', ...below];
      // Paper is refitted a moment after Preview shows it, which moves what is below.
      const paperFitted = () =>
        find(".paper-viewport").every(
          (paper) =>
            m.inTab("dashboard-menu-online-preview")!.offsetWidth <= 1 ||
            parseFloat(paper.style.width) > 100,
        );
      const name = list === "menus" ? "Lunch" : "Daily";
      const heading = page.getByRole("heading", { name, exact: true, level: 1 });
      const steps = [
        ...(list === "menus" ? [["mode", "print"]] : []),
        ...(width === 390 ? [["view", "preview"]] : []),
        ["language", "es"],
      ].map(([control, value]) => [
        `[name="customer-${control === "language" ? "preview" : "menu"}-${control}"]`,
        value!,
      ]);
      for (const [selector, value] of [...steps, []]) {
        await expect.poll(() => find('[name="customer-preview-language"]').length).toBe(1);
        await expect.poll(paperFitted).toBe(true);
        const before = fixed.map(place);
        await navigationGuardFor(window)!.write(`${tab}/style/gone`);
        await expect.poll(box).toBeDefined();
        expect(fixed.map(place)).toEqual(before);
        const toolbar = find(".customer-menu-toolbar")[0]!.getBoundingClientRect();
        const { left, right, top, bottom } = box()!.getBoundingClientRect();
        expect([left, right]).toEqual([toolbar.left, toolbar.right]);
        expect(top).toBeCloseTo(toolbar.bottom + 12, 0);
        for (const selector of above)
          expect(find(selector)[0]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(top);
        expect(bottom).toBeGreaterThan(find(".online-workspace")[0]!.getBoundingClientRect().top);
        if (selector) await chooseOption(find(selector)[0]!, value!);
        else await button("Close").click();
        await expect.poll(box).toBeUndefined();
        if (!selector) expect(fixed.map(place)).toEqual(before);
      }
      // A phone's Print preview hides Change….
      const next = (width === 390 ? heading : change).element();
      await expect.poll(() => next.matches(":focus")).toBe(true);
    },
  );

  it("Back with a changed style asks only about the style", async () => {
    const m = await onTab();
    await m.editTab();
    await m.open();
    const capitals = page.getByRole("radio", { name: "CAPITALS", exact: true });
    await capitals.click();
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "keep");
    expect(location.pathname).toBe(`${tab}/style/venue-default`);
    await expect.element(capitals).toBeChecked();
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await m.gone();
    await m.tabStillEdited();
  });

  it.each(["Rename", "Save style", "Make default", "Delete"])(
    "Back while a style is saving leaves the window open and asks nothing: %s",
    async (action) => {
      const write = deferred<never>();
      const send = vi.fn(() => write.promise);
      const m = await onTab({ saveCustomerStyle: send, manageCustomerStyle: send });
      await m.open();
      await m.choose("terrace");
      if (action === "Rename") {
        await m.rename();
        await page.getByRole("textbox", { name: "Style name", exact: true }).fill("Garden");
      } else if (action === "Save style")
        await page.getByRole("radio", { name: "CAPITALS", exact: true }).click();
      else await button(action === "Delete" ? "Delete…" : action).click();
      const address = `${tab}/style/terrace${action === "Rename" ? "/edit/rename" : ""}`;
      await expect.poll(() => location.pathname).toBe(address);
      await button(action).click();
      await expect.poll(() => send.mock.calls.length).toBe(1);
      const popped = new Promise((done) => addEventListener("popstate", done, { once: true }));
      history.back();
      await popped;
      await expect.poll(() => navigationGuardFor(window)!.hasPendingNavigation).toBe(false);
      expect(location.pathname).toBe(address);
      expect(m.question.open).toBe(false);
      write.reject({ code: "connection.failed" });
      await expect.element(button(action)).toBeEnabled();
      expect(location.pathname).toBe(address);
      expect(m.question.open).toBe(false);
    },
  );
});

describe("Products browser history", () => {
  async function onProducts(address = "/products", options: Partial<DashboardApi> = {}) {
    const products = menuProductApi();
    const m = await mount({
      ...products,
      listProducts: async () => [menuProduct],
      getFolderRouting: async () => {
        throw { code: "authorization.not_permitted" };
      },
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["product.manage", "venue.view"],
        modules: [],
      }),
      ...options,
    });
    await navigationGuardFor(window)!.write(address);
    const screen = () => m.app.shadowRoot!.querySelector("dashboard-products-screen")!;
    const editor = () =>
      screen().shadowRoot!.querySelector<ProductEditor>("dashboard-product-editor")!;
    await expect
      .poll(() => screen()?.shadowRoot?.querySelector("dashboard-product-browser")?.tableHidden)
      .toBe(false);
    return { ...m, products: screen, editor };
  }

  it("clears folder Rename when selecting Products again", async () => {
    const m = await onProducts("/products/rename-folder/drinks", {
      listCategories: async () => [{ id: "drinks", name: "Drinks", parentId: null, color: null }],
    });
    expect(location.pathname).toBe("/products/rename-folder/drinks");
    m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-products]")!.click();
    await expect.poll(() => location.pathname).toBe("/products");
  });

  it("clears a category's colour address when selecting Products again", async () => {
    const m = await onProducts("/products/folder-color/drinks", {
      listCategories: async () => [{ id: "drinks", name: "Drinks", parentId: null, color: null }],
    });
    expect(location.pathname).toBe("/products/folder-color/drinks");
    m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-products]")!.click();
    await expect.poll(() => location.pathname).toBe("/products");
  });

  describe("a category's colour window", () => {
    const drinks = { id: "drinks", name: "Drinks", parentId: null, color: null };
    async function changedColour(address: string, options: Partial<DashboardApi> = {}) {
      localStorage.setItem("waitron.products.view", "tree");
      const m = await onProducts(address, { listCategories: async () => [drinks], ...options });
      const browser = m.products().shadowRoot!.querySelector("dashboard-product-browser")!;
      const form = browser.shadowRoot!.querySelector("dashboard-category-color-form")!;
      if (!address.includes("folder-color"))
        browser
          .shadowRoot!.querySelector("dashboard-product-list")!
          .shadowRoot!.querySelector("wt-data-table")!
          .shadowRoot!.querySelector<HTMLElement>('[data-test="color-drinks"]')!
          .click();
      await expect.poll(() => form.open).toBe(true);
      expect(location.pathname).toBe("/products/folder-color/drinks");
      await form.updateComplete;
      const chooser = form.shadowRoot!.querySelector("wt-colour-chooser")!;
      chooser.show();
      chooser.shadowRoot!.querySelector<HTMLElement>('[data-value="blue"]')!.click();
      await form.updateComplete;
      let asked = 0;
      const questions = new MutationObserver(() => {
        if (m.question.open) asked++;
      });
      questions.observe(m.question.shadowRoot!, {
        subtree: true,
        childList: true,
        attributes: true,
      });
      onTestFinished(() => questions.disconnect());
      return { ...m, form, chooser, asked: () => asked };
    }

    it("Back with a changed colour asks once", async () => {
      const m = await changedColour("/products");
      history.back();
      await expect.poll(() => m.question.open).toBe(true);
      await choose(m, "keep");
      expect(m.form.open).toBe(true);
      expect(m.chooser.value).toBe("blue");
      expect(location.pathname).toBe("/products/folder-color/drinks");

      history.back();
      await expect.poll(() => m.question.open).toBe(true);
      await choose(m, "discard");
      await expect.poll(() => location.pathname).toBe("/products");
      await expect.poll(() => m.form.open).toBe(false);
      expect(m.question.open).toBe(false);
    });

    it("Save on a fresh colour address clears the address and asks nothing", async () => {
      const updateCategory = vi.fn().mockResolvedValue({ ...drinks, color: "blue" });
      const m = await changedColour("/products/folder-color/drinks", { updateCategory });
      m.form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
      await expect.poll(() => m.form.open).toBe(false);
      await expect.poll(() => location.pathname).toBe("/products");
      expect(updateCategory).toHaveBeenCalledExactlyOnceWith("drinks", { color: "blue" });
      expect(m.asked()).toBe(0);
    });

    it.each(["saved", "refused"])(
      "holds Back during Save until the write finishes, and asks nothing: %s",
      async (outcome) => {
        const save = deferred<CategorySummary>();
        const updateCategory = vi.fn().mockReturnValue(save.promise);
        const m = await changedColour("/products", { updateCategory });
        m.form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
        await expect.poll(() => updateCategory.mock.calls.length).toBe(1);
        const popped = new Promise<void>((resolve) =>
          window.addEventListener("popstate", () => resolve(), { once: true }),
        );
        history.back();
        await popped;
        await expect.poll(() => location.pathname).toBe("/products/folder-color/drinks");
        await expect.poll(() => navigationGuardFor(window)!.hasPendingNavigation).toBe(false);
        await m.question.updateComplete;
        expect(m.form.open).toBe(true);
        expect(m.asked()).toBe(0);

        if (outcome === "saved") {
          save.resolve({ ...drinks, color: "blue" });
          await expect.poll(() => m.form.open).toBe(false);
          await expect.poll(() => location.pathname).toBe("/products");
        } else {
          save.reject({ code: "category.not_found", status: 404 });
          await expect
            .poll(() => m.form.shadowRoot!.querySelector("wt-form-actions")!.error)
            .toBe(codeMessage("category.not_found"));
          expect(m.form.open).toBe(true);
          expect(m.form.heading).toBe("Colour of Drinks");
          expect(location.pathname).toBe("/products/folder-color/drinks");
        }
        expect(m.asked()).toBe(0);
      },
    );

    it("leaves the step back to a held Back when the save finishes before the address is restored", async () => {
      const save = deferred<CategorySummary>();
      const updateCategory = vi.fn().mockReturnValue(save.promise);
      const m = await changedColour("/products", { updateCategory });
      const guard = navigationGuardFor(window)!;
      const opened = guard.position;
      m.form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
      await expect.poll(() => updateCategory.mock.calls.length).toBe(1);
      const back = vi.spyOn(history, "back");
      onTestFinished(() => back.mockRestore());
      window.addEventListener("popstate", () => save.resolve({ ...drinks, color: "blue" }), {
        once: true,
      });
      history.back();
      await expect.poll(() => m.form.open).toBe(false);
      await expect.poll(() => guard.hasPendingNavigation).toBe(false);
      // Time for any second step back to land.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(back).toHaveBeenCalledOnce();
      expect(location.pathname).toBe("/products");
      expect(guard.position).toEqual({ ...opened, index: opened.index - 1 });
      expect(m.form.open).toBe(false);
      expect(m.asked()).toBe(0);
    });

    it("a category deleted elsewhere leaves an open colour window as it is, and asks nothing", async () => {
      const liveData = new LiveData();
      const listCategories = vi.fn().mockResolvedValue([drinks]);
      const m = await changedColour("/products/folder-color/drinks", { liveData, listCategories });
      listCategories.mockResolvedValue([]);
      liveData.invalidate([{ type: "categories" }]);
      const browser = () => m.products().shadowRoot!.querySelector("dashboard-product-browser")!;
      await expect.poll(() => browser().categories).toEqual([]);
      await m.products().updateComplete;
      await m.form.updateComplete;
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(m.form.open).toBe(true);
      expect(m.form.heading).toBe("Colour of Drinks");
      expect(m.chooser.value).toBe("blue");
      expect(location.pathname).toBe("/products/folder-color/drinks");
      expect(m.asked()).toBe(0);
      expect(browser().shadowRoot!.querySelector('[slot="row-refusal"] wt-banner')).toBeNull();
    });

    it.each(["refused", "saved"])(
      "a rename %s behind another category's colour window keeps or closes its box as it does alone",
      async (outcome) => {
        localStorage.setItem("waitron.products.view", "tree");
        const save = deferred<CategorySummary>();
        const updateCategory = vi.fn().mockReturnValue(save.promise);
        const m = await onProducts("/products/rename-folder/drinks", {
          listCategories: async () => [drinks, { ...drinks, id: "food", name: "Food" }],
          updateCategory,
        });
        const browser = m.products().shadowRoot!.querySelector("dashboard-product-browser")!;
        const form = browser.shadowRoot!.querySelector("dashboard-category-color-form")!;
        const table = browser
          .shadowRoot!.querySelector("dashboard-product-list")!
          .shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
        const box = () => table.querySelector<WtInput>('wt-input[name="category-name"]');
        await expect.poll(() => box() !== null && table.activeElement === box()).toBe(true);
        await userEvent.keyboard("Food");
        await userEvent.click(table.querySelector<HTMLElement>('[data-test="color-food"]')!);
        await expect.poll(() => form.open).toBe(true);
        expect(updateCategory).toHaveBeenCalledExactlyOnceWith("drinks", { name: "Food" });
        expect(box()?.value).toBe("Food");
        if (outcome === "saved") {
          save.resolve({ ...drinks, name: "Food" });
          await expect.poll(box).toBeNull();
        } else {
          save.reject({
            code: "category.name_taken",
            params: { field: "name", name: "Food" },
            status: 409,
          });
          await expect.poll(() => box()?.error).toBe(codeMessage("category.name_taken"));
        }
        expect(form.open).toBe(true);
        expect(form.heading).toBe("Colour of Food");
        expect(location.pathname).toBe("/products/folder-color/food");

        form.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
        await expect.poll(() => location.pathname).toBe("/products");
        await expect.poll(() => form.open).toBe(false);
        await browser.updateComplete;
        expect(box()?.value).toBe(outcome === "saved" ? undefined : "Food");
      },
    );
  });

  async function editBurger(m: Awaited<ReturnType<typeof onProducts>>) {
    m.products()
      .shadowRoot!.querySelector("dashboard-product-browser")!
      .dispatchEvent(
        new CustomEvent("edit-product", { detail: { productId: "p-burger" }, bubbles: true }),
      );
    await changeProductName(m.editor, "Edited Burger");
  }

  async function changeProductName(editor: () => ProductEditor, value: string) {
    await expect.poll(() => editor().open).toBe(true);
    const name = editor().shadowRoot!.querySelector<WtInput>('wt-input[name="name"]')!;
    name.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await editor().updateComplete;
    expect(editor().currentValue.name).toBe(value);
  }

  it.each([
    { code: "connection.failed", table: true },
    { code: "server.internal", status: 404, table: true },
    { code: "server.waiting_for_clock", status: 503, table: false },
  ])(
    "keeps an edited product when returning to the tab during $code",
    async ({ table, ...failure }) => {
      const liveData = new LiveData();
      const m = await onProducts("/products", { liveData });
      await editBurger(m);
      const editor = m.editor();
      const address = location.pathname;
      const check = vi.spyOn(m.app.api, "getMe").mockRejectedValueOnce(failure);
      const read = vi
        .spyOn(m.app.api, table ? "listProducts" : "listUnits")
        .mockRejectedValueOnce(failure);
      liveData.refresh();
      document.dispatchEvent(new Event("visibilitychange"));
      expect(check).toHaveBeenCalledOnce();
      const alert = () => deep(m.products().shadowRoot!, "[data-first-read-failed] [role=alert]");
      const subject = table ? "Products could not be loaded." : "Units could not be loaded.";
      await expect
        .poll(() => alert()?.textContent?.trim())
        .toBe(failure.status ? subject : "Can't reach the box.");
      expect(location.pathname).toBe(address);
      expect(m.editor()).toBe(editor);
      expect(editor.currentValue.name).toBe("Edited Burger");
      const message = () => formMessageOf(editor.shadowRoot!.querySelector("wt-form-actions")!);
      expect(await message()).toBeNull();
      const retry = editor.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
      expect(retry?.textContent?.trim()).toBe("Try again");
      expect(editor.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
        alert()?.textContent?.trim(),
      );
      if (failure.status === 404) liveData.refresh();
      else {
        retry!.focus();
        retry!.click();
        await expect
          .poll(
            () =>
              editor.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.activeElement?.localName,
          )
          .toBe("h2");
      }
      await expect.poll(() => alert()).toBeNull();
      expect(await message()).toBeNull();
      expect(read).toHaveBeenCalledTimes(2);
      await changeProductName(m.editor, "Burger after reconnect");
    },
  );

  it("opens and revisits a variant Edit link over an unsaved Products editor", async () => {
    const product = { ...menuProduct, variants: [menuProductVariant] };
    const m = await onProducts("/products", {
      ...menuProductApi(product),
      listProducts: async () => [product],
    });
    await editBurger(m);
    const address = "/products/product/p-burger/edit-variant/half";
    const table = () => m.editor().shadowRoot!.querySelector("dashboard-variant-table")!;
    const child = () => m.editor().shadowRoot!.querySelector("dashboard-variant-form");
    const row = table().shadowRoot!.querySelector<HTMLElement>('[data-test="edit-row-0"]')!;
    const push = vi.spyOn(history, "pushState");
    row.click();
    await expect.poll(() => location.pathname).toBe(address);
    expect(push).toHaveBeenCalledOnce();
    push.mockRestore();
    await expect.poll(() => child()?.open).toBe(true);
    history.back();
    await expect.poll(() => child()?.open).toBe(false);
    history.forward();
    await expect.poll(() => child()?.open).toBe(true);
    expect(m.question.open).toBe(false);
    expect(m.editor().currentValue.name).toBe("Edited Burger");
    const form = child()!;
    await userEvent.fill(
      form
        .shadowRoot!.querySelector<WtInput>('wt-input[name="name"]')!
        .shadowRoot!.querySelector("input")!,
      "Edited Half",
    );
    await userEvent.click(
      form.shadowRoot!.querySelector<HTMLElement>('[data-test="variant-save"]')!,
    );
    await expect.poll(() => location.pathname).toBe("/products/product/p-burger");
    expect(form.open).toBe(false);
    expect(m.editor().currentValue.variants[0]?.name).toBe("Edited Half");
    expect(m.question.open).toBe(false);
  });

  it("steps off a variant's old Forward entry when it has been removed in the Products draft", async () => {
    const product = { ...menuProduct, variants: [menuProductVariant] };
    const m = await onProducts("/products", {
      ...menuProductApi(product),
      listProducts: async () => [product],
    });
    await editBurger(m);
    const parent = "/products/product/p-burger";
    const childAddress = `${parent}/edit-variant/half`;
    const editorRoot = m.editor().shadowRoot!;
    const table = editorRoot.querySelector("dashboard-variant-table")!;
    const child = () => editorRoot.querySelector("dashboard-variant-form");
    table.shadowRoot!.querySelector<HTMLElement>('[data-test="edit-row-0"]')!.click();
    await expect.poll(() => location.pathname).toBe(childAddress);
    await expect.poll(() => child()?.open).toBe(true);
    history.back();
    await expect.poll(() => child()?.open).toBe(false);
    const actions = table.shadowRoot!.querySelector("wt-row-actions")!;
    actions.show();
    await userEvent.click(actions.querySelector<HTMLElement>('[data-test="remove-0"]')!);
    await expect.poll(() => m.editor().currentValue.variants[0]?.active).toBe(false);
    const accepted: string[] = [];
    onTestFinished(observeNavigation(window, () => accepted.push(location.pathname)));
    history.forward();
    await expect.poll(() => accepted).toEqual([childAddress, parent]);
    expect(editorRoot.querySelector('wt-banner[variant="floating-dismissible"]')).toBeNull();
    expect(m.editor().currentValue.name).toBe("Edited Burger");
    expect(child()?.open).toBe(false);
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe("/products");
    expect(m.editor().open).toBe(false);
  });

  it("keeps the draft on Keep editing and returns to Products on Discard", async () => {
    const m = await onProducts();
    await editBurger(m);
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    expect(location.pathname).toBe("/products/product/p-burger");
    await choose(m, "keep");
    expect(m.editor().currentValue.name).toBe("Edited Burger");
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe("/products");
    await expect.poll(() => m.editor().open).toBe(false);
  });

  it("asks before discarding an Add product draft on Back", async () => {
    const m = await onProducts();
    await userEvent.click(page.getByRole("button", { name: "Add product", exact: true }));
    await changeProductName(m.editor, "New Burger");
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    expect(location.pathname).toBe("/products/editor/new");
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe("/products");
    await expect.poll(() => m.editor().open).toBe(false);
    history.back();
    await expect.poll(() => location.pathname).toBe("/profile");
  });

  it("cancels edits directly and lets the next Back leave Products", async () => {
    const m = await onProducts();
    await editBurger(m);
    await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
    await expect.poll(() => location.pathname).toBe("/products");
    expect(m.question.open).toBe(false);
    history.back();
    await expect.poll(() => location.pathname).toBe("/profile");
  });

  it("closes a linked product onto the Products list", async () => {
    const m = await onProducts("/products/product/p-burger?field=image");
    await expect.poll(() => m.editor().open).toBe(true);
    await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
    await expect.poll(() => location.pathname).toBe("/products");
    expect(location.search).toBe("");
    await expect.poll(() => m.editor().open).toBe(false);
  });

  it("keeps the saved-product notice when Back arrives before the list refresh", async () => {
    const saved = { ...menuProductEditorValue, name: "Edited Burger" };
    let updated = false;
    let finishRefresh!: () => void;
    const refresh = new Promise<void>((resolve) => (finishRefresh = resolve));
    const m = await onProducts("/products", {
      listProducts: async () => {
        if (!updated) return [{ ...menuProduct, name: "Original Burger" }];
        await refresh;
        return [{ ...menuProduct, name: saved.name }];
      },
      updateProductEditor: async () => {
        updated = true;
        return { ...saved, declarationMenus: [] };
      },
    });
    const search = m
      .products()
      .shadowRoot!.querySelector("dashboard-product-browser")!
      .shadowRoot!.querySelector('[name="menu-search"]')!;
    search.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Original Burger" } }));
    await editBurger(m);
    const save = m
      .editor()
      .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
    expect(save.disabled).toBe(false);
    const back = vi.spyOn(history, "back");
    save.click();
    await expect.poll(() => location.pathname).toBe("/products");
    expect(back).toHaveBeenCalledOnce();
    finishRefresh();
    await expect
      .element(page.getByText("Edited Burger was saved and is hidden by your search or filters."))
      .toBeVisible();
    history.back();
    await expect.poll(() => location.pathname).toBe("/profile");
  });

  it("offers Add to menus after saving a new product opened from its address", async () => {
    const m = await onProducts("/products/editor/new", {
      createProductEditor: async () => menuProductEditorValue,
      getMenuStructures: async () => [],
    });
    await expect.poll(() => m.editor().open).toBe(true);
    const name = m.editor().shadowRoot!.querySelector<WtInput>('wt-input[name="name"]')!;
    name.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Burger" } }));
    const price = m.editor().shadowRoot!.querySelector('wt-price-input[name="unit-price"]')!;
    price.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "8.50" } }));
    await m.editor().updateComplete;
    const save = m
      .editor()
      .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
    expect(save.disabled).toBe(false);
    save.click();
    await expect.poll(() => location.pathname).toBe("/products");
    await expect
      .poll(() => m.products().shadowRoot!.querySelector("dashboard-add-to-menus")?.open)
      .toBe(true);
  });
});

describe("allergen warning product links with a dirty schedule", () => {
  it.each(["bread", "large"])("keeps the date draft, then discards it and opens %s", async (id) => {
    const m = await mount({
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["product.manage", "venue.view"],
        modules: [],
      }),
      listMenus: async () => [],
      listProducts: async () => [],
      listLibraryProducts: async () => [],
      listCategories: async () => [],
      getProductEditor: async () => {
        throw { code: "product.not_found" };
      },
    });
    m.outer.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    await closeReportsDelivered();
    const schedule = vi.fn();
    const panel = document.createElement("dashboard-menu-publications") as MenuPublicationsPanel;
    panel.menuId = "lunch";
    panel.menuName = "Lunch";
    panel.api = {
      getMenuPublications: async () => ({ timeZone: "Europe/Madrid", live: null, editions: [] }),
      scheduleMenuPublication: schedule,
    } as unknown as DashboardApi;
    panel.preview = {
      setMenuProblems: [],
      hash: "draft",
      changes: [],
      clashes: [],
      live: null,
      status: { state: "unpublished", clashes: 0 },
      document: menuDocument([], {}),
      warnings: [
        {
          kind: "allergens_unreviewed",
          products: [
            { id: "bread", name: "Staff bread", parentName: null },
            { id: "large", name: "Staff large", parentName: "Staff soup" },
          ],
        },
      ],
    } satisfies MenuPreview;
    attachScheduleAction(panel);
    m.screen.shadowRoot!.append(panel);
    await panel.updateComplete;
    const q = (selector: string) => panel.shadowRoot!.querySelector<HTMLElement>(selector)!;
    await expect.poll(() => q('[data-test="schedule-open"]')).not.toBeNull();
    await userEvent.click(q('[data-test="schedule-open"]'));
    await panel.updateComplete;
    for (const [name, value] of [
      ["date", "2030-01-01"],
      ["time", "12:00"],
    ]) {
      const field = q(`wt-input[name="${name}"]`) as WtInput;
      field.value = value!;
      field.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    }
    await panel.updateComplete;
    await userEvent.click(q('[data-test="schedule-submit"]'));
    await panel.updateComplete;
    expect(schedule).not.toHaveBeenCalled();
    expect(unload()).toBe(true);
    const link = q(`a[href="/products/product/${id}"]`);
    expect(link).not.toBeNull();
    const pushed = vi.spyOn(history, "pushState");
    await userEvent.click(link);
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "keep");
    expect(location.pathname).toBe("/profile");
    expect(pushed).not.toHaveBeenCalled();
    expect((q('wt-input[name="date"]') as WtInput).value).toBe("2030-01-01");
    await userEvent.click(link);
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe(`/products/product/${id}`);
    expect(pushed).toHaveBeenCalledTimes(1);
    expect(schedule).not.toHaveBeenCalled();
    expect(unload()).toBe(false);
  });
});

async function mountMenuList(
  overrides: Partial<DashboardApi> = {},
  permissions = ["menu.manage", "venue.view"],
) {
  return mount({
    ...menuProductApi(),
    ...overrides,
    getMe: async () => ({
      personId: "p1",
      displayName: "Ada",
      email: "ada@example.com",
      roleIds: ["manager"],
      locale: "en-GB",
      venueLocale: "en-GB",
      sessionDefault: "en-GB",
      venueName: "Venue",
      permissions,
      modules: [],
    }),
  });
}

async function editMenuName(m: Mounted) {
  const address = "/menus/rename/menu-one";
  await navigationGuardFor(window)!.write("/menus");
  await navigationGuardFor(window)!.write(address);
  const field = () =>
    m.app
      .shadowRoot!.querySelector("dashboard-menus-screen")
      ?.shadowRoot?.querySelector('[data-test="menu-form"]')
      ?.shadowRoot?.querySelector('[name="internalName"]')
      ?.shadowRoot?.querySelector("input");
  await expect.poll(() => field()?.value).toBe("Lunch");
  await userEvent.fill(field()!, "New lunch");
  return { address, field };
}

it("blocks Back during a Rename save until the write finishes", async () => {
  let finish!: () => void;
  const save = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const m = await mountMenuList({ updateMenuDetails: save });
  const { address } = await editMenuName(m);
  const form = m.app
    .shadowRoot!.querySelector("dashboard-menus-screen")!
    .shadowRoot!.querySelector('[data-test="menu-form"]')!;
  await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!);
  await expect.poll(() => save.mock.calls.length).toBe(1);
  const popped = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  history.back();
  await popped;
  await expect.poll(() => location.pathname).toBe(address);
  await m.question.updateComplete;
  expect(m.question.open).toBe(false);
  finish();
  await expect.poll(() => location.pathname).toBe("/menus");
});

it("keeps a Rename draft on Back, discards it and reopens saved details on Forward", async () => {
  const m = await mountMenuList();
  const { address, field } = await editMenuName(m);
  history.back();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "keep");
  expect(location.pathname).toBe(address);
  expect(field()?.value).toBe("New lunch");
  history.back();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "discard");
  await expect.poll(() => location.pathname).toBe("/menus");
  history.forward();
  await expect.poll(() => location.pathname).toBe(address);
  await expect.poll(() => field()?.value).toBe("Lunch");
});

async function stagePatch(patchLiveMenu = vi.fn()) {
  const soup = menuDocument([documentProduct("mi-soup", "p-soup")], { "p-soup": "Soup" });
  const m = await mountMenuList({
    getMenuPublications: async () => ({ timeZone: "Europe/Madrid", live: null, editions: [] }),
    getLiveMenu: async () => ({
      versionId: "v-3",
      number: 3,
      since: "2026-10-27T09:00:00.000Z",
      document: soup,
    }),
    patchLiveMenu,
  });
  const address = "/menus/patch/menu-one/item/offer%3Ami-soup";
  await navigationGuardFor(window)!.write("/menus");
  await navigationGuardFor(window)!.write("/menus/patch/menu-one");
  const dialog = () =>
    m.app
      .shadowRoot!.querySelector("dashboard-menus-screen")
      ?.shadowRoot?.querySelector("dashboard-menu-patch-dialog");
  const inDialog = (selector: string) =>
    dialog()?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;
  await expect.poll(() => inDialog('[data-test="tree"] a')).not.toBeNull();
  await userEvent.click(inDialog('[data-test="tree"] a')!);
  const price = () =>
    inDialog("wt-price-input")?.shadowRoot?.querySelector<HTMLInputElement>("input");
  await expect.poll(() => price()).toBeTruthy();
  await userEvent.fill(price()!, "5.50");
  expect(location.pathname).toBe(address);
  expect(m.question.open).toBe(false);
  return { m, address, dialog, inDialog, price };
}

it("Back with a staged change asks once, and Stay keeps the window, its item and the change", async () => {
  const { m, address, dialog, price } = await stagePatch();
  history.back();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "keep");
  expect(location.pathname).toBe(address);
  expect(dialog()!.open).toBe(true);
  expect(price()!.value).toBe("5.50");
  history.back();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "discard");
  await expect.poll(() => location.pathname).toBe("/menus");
  await expect.poll(() => dialog()!.open).toBe(false);
  expect(m.question.open).toBe(false);
});

it("Back while Put live is sending leaves the window open and asks nothing", async () => {
  const sent = deferred<never>();
  const patchLiveMenu = vi.fn(() => sent.promise);
  const { m, address, dialog, inDialog, price } = await stagePatch(patchLiveMenu);
  await userEvent.click(inDialog('[data-test="review"]')!);
  await userEvent.click(inDialog('[data-test="put-live"]')!);
  await expect.poll(() => patchLiveMenu.mock.calls.length).toBe(1);
  const popped = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  history.back();
  await popped;
  await expect.poll(() => location.pathname).toBe(address);
  await m.question.updateComplete;
  expect(m.question.open).toBe(false);
  expect(dialog()!.open).toBe(true);
  sent.reject({ code: "connection.failed" });
  await userEvent.click(inDialog('[data-test="keep-editing"]')!);
  await expect.poll(() => price()?.value).toBe("5.50");
});

it("pressing Menus in the menu clears the live menu window's words", async () => {
  const m = await mountMenuList();
  await navigationGuardFor(window)!.write("/menus/patch/menu-one/item/offer%3Ami-soup");
  const menus = () => m.app.shadowRoot!.querySelector("dashboard-menus-screen")?.shadowRoot;
  await expect
    .poll(() => menus()?.querySelector("dashboard-menu-patch-dialog")?.open ?? false)
    .toBe(true);
  m.app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-menus]")!.click();
  await expect.poll(() => location.pathname).toBe("/menus");
  await expect.poll(() => menus()?.querySelector("dashboard-menu-patch-dialog")?.open).toBe(false);
});

const floorPlansPage = "/venue-operations/department/bar/view/floor-plans";
async function editFloorPlanName(save = async () => {}) {
  const m = await mount(
    {
      getMe: async () => ({
        personId: "p1",
        displayName: "Ada",
        email: "ada@example.com",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Venue",
        permissions: ["venue.view", "venue.configure"],
        modules: ["venue-service"],
      }),
    },
    async (url, method) => {
      if (url === "/management-api/zones") return [] as never;
      if (url === "/management-api/venue-service")
        return venueServiceModel(undefined, [
          {
            id: "inside",
            name: "Inside",
            departmentId: "bar",
            departmentName: "Bar",
            serviceMode: "table_tab",
          },
        ]) as never;
      if (url === "/management-api/venue-service/floor-plan-sets")
        return {
          departments: [
            {
              id: "bar",
              name: "Bar",
              zones: [{ id: "inside", name: "Inside", tableCount: 1 }],
              sets: [
                {
                  id: "one",
                  name: "Lunch",
                  isDefault: true,
                  usedBy: [],
                  layouts: [{ zoneId: "inside", onPlan: 1, spare: 0 }],
                },
              ],
            },
          ],
        } as never;
      if (method === "PATCH" && url.endsWith("/floor-plan-sets/one"))
        return (await save()) as never;
      throw new Error(url);
    },
  );
  const address = floorPlansPage + "/rename/one";
  await navigationGuardFor(window)!.write(floorPlansPage);
  await navigationGuardFor(window)!.write(address);
  const form = () =>
    deep(m.app.shadowRoot!, "dashboard-floor-plans-screen")?.shadowRoot?.querySelector(
      "dashboard-floor-plan-set-dialog",
    )?.shadowRoot;
  const field = () => form()?.querySelector('[name="name"]')?.shadowRoot?.querySelector("input");
  await expect.poll(() => field()?.value).toBe("Lunch");
  await userEvent.fill(field()!, "New lunch");
  return { m, address, field, form };
}

it.each(["saved", "refused"])(
  "blocks Back while saving a floor plan set name (%s)",
  async (outcome) => {
    const pending = deferred<void>();
    const save = vi.fn(() => pending.promise);
    const { m, address, form, field } = await editFloorPlanName(save);
    await userEvent.click(form()!.querySelector<HTMLElement>('[data-test="save-set"]')!);
    await expect.poll(() => save.mock.calls.length).toBe(1);
    const popped = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => resolve(), { once: true }),
    );
    history.back();
    await popped;
    await expect.poll(() => location.pathname).toBe(address);
    await m.question.updateComplete;
    expect(m.question.open).toBe(false);
    if (outcome === "refused") {
      pending.reject(new Error("save failed"));
      await expect.poll(() => m.question.open).toBe(true);
      await choose(m, "keep");
      expect(location.pathname).toBe(address);
      expect(field()?.value).toBe("New lunch");
      expect(form()?.querySelector("wt-form-actions")?.error).toBe(
        "Request unsuccessful, please try again.",
      );
    } else {
      pending.resolve();
      await expect.poll(() => location.pathname).toBe(floorPlansPage);
    }
  },
);

it("keeps a floor plan name on Back, discards it and restores the saved name on Forward", async () => {
  const { m, address, field } = await editFloorPlanName();
  history.back();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "keep");
  expect(location.pathname).toBe(address);
  expect(field()?.value).toBe("New lunch");
  history.back();
  await expect.poll(() => m.question.open).toBe(true);
  await choose(m, "discard");
  await expect.poll(() => location.pathname).toBe(floorPlansPage);
  history.forward();
  await expect.poll(() => location.pathname).toBe(address);
  await expect.poll(() => field()?.value).toBe("Lunch");
});

describe("a theme's name window over Appearance", () => {
  const choices = WAITRON_CHOICES;
  const theme = { id: "t-0", name: "Christmas", updatedAt: "", choices, ...deriveTheme(choices) };
  const renamed = { ...theme, name: "Holiday" };
  const address = "/appearance/rename/t-0";
  const popped = () => new Promise((done) => addEventListener("popstate", done, { once: true }));

  async function onAppearance(renameTheme = vi.fn<DashboardApi["renameTheme"]>()) {
    const listThemes = async () => ({ themes: [theme], inUse: null });
    const api: Partial<DashboardApi> = { liveData: new LiveData(), listThemes, renameTheme };
    const permissions = ["venue.view", "venue.configure"];
    const m = await mountMenuList({ ...api, background: api as DashboardApi }, permissions);
    await navigationGuardFor(window)!.write("/appearance");
    const inScreen = (tag: string) =>
      m.app.shadowRoot!.querySelector("dashboard-appearance-screen")?.shadowRoot?.querySelector(tag)
        ?.shadowRoot;
    const cardRoot = () => inScreen("dashboard-themes-card");
    const row = () =>
      cardRoot()
        ?.querySelector("wt-data-table")
        ?.shadowRoot?.querySelector('tr[data-row-key="t-0"] wt-row-actions');
    await expect.poll(row).toBeTruthy();
    const name = () => cardRoot()!.querySelector("dashboard-theme-name-dialog")!;
    const field = () =>
      name().shadowRoot!.querySelector('wt-input[name="name"]')?.shadowRoot?.querySelector("input");
    const press = async (kind: "edit" | "rename" | "copy") => {
      await userEvent.click(row()!.shadowRoot!.querySelector("button")!);
      await userEvent.click(row()!.querySelector(`[data-test="${kind}-t-0"]`)!);
    };
    const typeName = async () => {
      await press("rename");
      await expect.poll(() => location.pathname).toBe(address);
      await expect.poll(() => field()?.value).toBe("Christmas");
      await userEvent.fill(field()!, "Holiday");
    };
    const save = () =>
      userEvent.click(name().shadowRoot!.querySelector('[data-test="name-save"]')!);
    return { m, inScreen, name, field, press, typeName, save };
  }

  async function saving() {
    const write = deferred<typeof renamed>();
    const found = await onAppearance(vi.fn(() => write.promise));
    await found.typeName();
    await found.save();
    return { ...found, write };
  }

  it("Rename over an unsaved theme asks nothing and keeps the theme's changes", async () => {
    const { m, inScreen, name, field, press, save } = await onAppearance(
      vi.fn(async () => renamed),
    );
    const editing = "/appearance/theme/t-0";
    await press("edit");
    await expect.poll(() => location.pathname).toBe(editing);
    const choice = () => inScreen("dashboard-look-card")!.querySelector("wt-segmented-control")!;
    await expect.poll(choice).toBeTruthy();
    const before = choice().value;
    await userEvent.click(choice().shadowRoot!.querySelectorAll("button")[1]!);
    const changed = choice().value;
    expect(changed).not.toBe(before);
    for (const how of ["back", "save"]) {
      await press("rename");
      await expect.poll(() => location.pathname).toBe(`${editing}/rename/t-0`);
      await expect.poll(() => field()?.value).toBe("Christmas");
      expect(m.question.open).toBe(false);
      if (how === "back") history.back();
      else {
        await userEvent.fill(field()!, "Holiday");
        await save();
      }
      await expect.poll(() => location.pathname).toBe(editing);
      await expect.poll(() => name().open).toBe(false);
      expect(m.question.open).toBe(false);
    }
    expect(choice().value).toBe(changed);
    expect(leaveCoordinatorFor(m.app)!.isDirty()).toBe(true);
  });

  it("Back with a half-typed theme name asks about the name only; Keep keeps it, Discard closes it", async () => {
    const { m, name, field, typeName } = await onAppearance();
    await typeName();
    const asked = vi.spyOn(leaveCoordinatorFor(m.app)!, "request");
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    expect(asked.mock.lastCall![0].scopes).toEqual([name()]);
    await choose(m, "keep");
    expect(location.pathname).toBe(address);
    expect(field()?.value).toBe("Holiday");
    history.back();
    await expect.poll(() => m.question.open).toBe(true);
    await choose(m, "discard");
    await expect.poll(() => location.pathname).toBe("/appearance");
    await expect.poll(() => name().open).toBe(false);
  });

  it("Forward to a rename keeps a copy's typed name and asks nothing", async () => {
    const { m, field, press } = await onAppearance();
    await press("rename");
    await expect.poll(() => location.pathname).toBe(address);
    history.back();
    await expect.poll(() => field()).toBeFalsy();
    await press("copy");
    await expect.poll(() => field()?.value).toBe("Christmas (copy)");
    await userEvent.fill(field()!, "Easter");
    history.forward();
    await popped();
    await expect.poll(() => location.pathname).toBe("/appearance");
    expect(m.question.open).toBe(false);
    expect(field()?.value).toBe("Easter");
  });

  it.each(["saved", "refused"])(
    "blocks Back while a theme name is being saved (%s)",
    async (outcome) => {
      const { m, name, field, write } = await saving();
      history.back();
      await popped();
      await expect.poll(() => navigationGuardFor(window)!.hasPendingNavigation).toBe(false);
      expect(location.pathname).toBe(address);
      expect(m.question.open).toBe(false);
      if (outcome === "saved") {
        write.resolve(renamed);
        await expect.poll(() => location.pathname).toBe("/appearance");
        expect(name().open).toBe(false);
        return;
      }
      write.reject({ code: "theme.not_found" });
      await expect.poll(() => field()?.disabled).toBe(false);
      expect(field()?.value).toBe("Holiday");
      history.back();
      await expect.poll(() => m.question.open).toBe(true);
      await choose(m, "keep");
      expect(location.pathname).toBe(address);
    },
  );

  it("a session ending while a theme name is being saved leaves no rename address", async () => {
    const { m, write } = await saving();
    const code = "management_session.expired";
    window.dispatchEvent(new CustomEvent("waitron-session-invalid", { detail: { code } }));
    const signIn = () => m.app.shadowRoot!.querySelector("dashboard-login-screen");
    await expect.poll(signIn).toBeTruthy();
    await expect.poll(() => location.pathname).toBe("/");
    write.resolve(renamed);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await m.app.updateComplete;
    expect(signIn()).toBeTruthy();
    expect(location.pathname).toBe("/");
  });

  it("goes back one step when the name is saved while Back is being held", async () => {
    const { name, write } = await saving();
    const opened = navigationGuardFor(window)!.position;
    const go = history.go.bind(history);
    // The window closes before the guard has put its address back.
    vi.spyOn(history, "go").mockImplementationOnce((delta) => {
      write.resolve(renamed);
      void expect
        .poll(() => name().open)
        .toBe(false)
        .then(() => go(delta));
    });
    const back = vi.spyOn(history, "back");
    history.back();
    await expect.poll(() => location.pathname).toBe("/appearance");
    await expect.poll(() => navigationGuardFor(window)!.hasPendingNavigation).toBe(false);
    expect(back).toHaveBeenCalledOnce();
    expect(navigationGuardFor(window)!.position.index).toBe(opened.index - 1);
  });
});
