import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "lit";
import { currentHelpMode, setHelpMode, type WtHelpTooltip, type WtModal } from "@waitron/ui";
import {
  cleanupWidgets,
  expectLoneActionAtLeft,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
  servedMenus,
  showCounterMenu,
  startCounterBasket,
} from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { helpEn, helpEs } from "../i18n/help-strings.js";
import { deviceZonesFixture } from "../../test/device-zones.js";
import { helpBadge } from "./help-badge.js";
import { dialogOpenUnder } from "./track-dialog.js";
import "./guide-sheet.js";
import type { TillGuideSheet } from "./guide-sheet.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import "../till-app.js";
import type { TillApp } from "../till-app.js";
import type { TillApi } from "../api/client.js";
import type { ZoneOffers } from "../api/menu-api.js";
import { SessionActivity } from "../session-activity.js";

const originalLocale = currentLocale();

afterEach(() => {
  setHelpMode(false);
  cleanupWidgets();
  setLocale(originalLocale);
});

const HREF = "/help/en/products#nutrition-at-the-till";

const closed = (el: Element) =>
  new Promise<Event>((resolve) => el.addEventListener("guide-close", resolve, { once: true }));

const modalOf = (sheet: TillGuideSheet) => sheet.shadowRoot!.querySelector<WtModal>("wt-modal")!;
const dialogOf = (sheet: TillGuideSheet) =>
  modalOf(sheet).shadowRoot!.querySelector<HTMLDialogElement>("dialog")!;
/** The sheet's name, and the heading it shows. */
const titlesOf = (sheet: TillGuideSheet) => [
  dialogOf(sheet).getAttribute("aria-label"),
  sheet.shadowRoot!.querySelector("h2")?.textContent,
];

async function mountSheet(href = HREF): Promise<TillGuideSheet> {
  setLocale("en");
  const { el } = await mountWidget<TillGuideSheet>("till-guide-sheet", { href });
  await modalOf(el).updateComplete;
  return el;
}

const frameOf = (sheet: TillGuideSheet) => sheet.shadowRoot!.querySelector("iframe")!;

let pagesShown = 0;

/** Puts a same-origin page in the frame and waits until it has loaded; the frame's own
 * address, so the sheet's `href` stays as it was. */
async function showPage(frame: HTMLIFrameElement, body = "<p>Guide</p>"): Promise<Document> {
  const page = `page-${++pagesShown}`;
  frame.srcdoc = `<body tabindex="0" data-page="${page}">${body}</body>`;
  await vi.waitFor(() => {
    expect(frame.contentDocument?.body?.dataset.page).toBe(page);
    expect(frame.contentDocument!.readyState).toBe("complete");
  });
  return frame.contentDocument!;
}

const recordCloses = (el: Element) => {
  const closes: Event[] = [];
  el.addEventListener("guide-close", (event) => closes.push(event));
  return closes;
};

describe("the guide sheet", () => {
  it("opens full-screen with the guide in a frame and a Close button", async () => {
    const sheet = await mountSheet();
    const modal = modalOf(sheet);
    expect(modal.open).toBe(true);
    expect(modal.size).toBe("full");
    expect(titlesOf(sheet)).toEqual([helpEn["help.guide_title"], helpEn["help.guide_title"]]);
    const frame = sheet.shadowRoot!.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toBe(HREF);
    expect(frame.title).toBe(helpEn["help.guide_title"]);
    const dialog = dialogOf(sheet).getBoundingClientRect();
    expect(dialog.width).toBeGreaterThan(innerWidth * 0.9);
    expect(dialog.height).toBeGreaterThan(innerHeight * 0.9);
    expect(frame.getBoundingClientRect().height).toBeGreaterThan(innerHeight / 2);
    const close = sheet.shadowRoot!.querySelector<HTMLElement>('[slot="footer"] wt-button')!;
    expect(close.textContent!.trim()).toBe(helpEn["help.guide_close"]);
  });

  it("a heading replaces the guide title in the heading, the frame's title and the modal's name", async () => {
    setLocale("en");
    const { el: sheet } = await mountWidget<TillGuideSheet>("till-guide-sheet", {
      href: HREF,
      heading: "About Waitron · 1.2.3",
    });
    await modalOf(sheet).updateComplete;
    expect(titlesOf(sheet)).toEqual(["About Waitron · 1.2.3", "About Waitron · 1.2.3"]);
    expect(frameOf(sheet).title).toBe("About Waitron · 1.2.3");
  });

  it("is closed while it has no guide to show", async () => {
    const sheet = await mountSheet("");
    expect(modalOf(sheet).open).toBe(false);
    expect(sheet.shadowRoot!.querySelector("iframe")).toBeNull();
  });

  it("Close and Escape close it and tell the shell", async () => {
    const sheet = await mountSheet();
    let done = closed(sheet);
    const button = sheet.shadowRoot!.querySelector<HTMLElement>('[slot="footer"] wt-button')!;
    await userEvent.click(button.shadowRoot!.querySelector("button")!);
    const event = await done;
    expect(event.bubbles && event.composed).toBe(true);
    expect(dialogOf(sheet).open).toBe(false);

    sheet.href = "";
    await sheet.updateComplete;
    sheet.href = HREF;
    await sheet.updateComplete;
    await modalOf(sheet).updateComplete;
    expect(dialogOf(sheet).open).toBe(true);
    done = closed(sheet);
    await userEvent.keyboard("{Escape}");
    await done;
    expect(dialogOf(sheet).open).toBe(false);
  });

  it.each([1, 2])(
    "Escape pressed inside the guide's page closes it the way Close does (page %i of the frame)",
    async (pages) => {
      const sheet = await mountSheet();
      const frame = frameOf(sheet);
      let page = await showPage(frame);
      if (pages === 2) {
        const next = await showPage(frame);
        expect(next).not.toBe(page);
        page = next;
      }
      const closes = recordCloses(sheet);
      page.body.focus();
      expect(sheet.shadowRoot!.activeElement).toBe(frame);
      expect(page.activeElement).toBe(page.body);

      await userEvent.keyboard("{Escape}");

      await vi.waitFor(() => expect(closes).toHaveLength(1));
      expect(dialogOf(sheet).open).toBe(false);
    },
  );

  it("opens a page from another origin, which it cannot reach into, without an error", async () => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.error);
    window.addEventListener("error", onError);
    try {
      const sheet = await mountSheet("data:text/html,<p>Elsewhere</p>");
      const frame = frameOf(sheet);
      await new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
      expect(frame.contentDocument).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(errors).toEqual([]);
      expect(dialogOf(sheet).open).toBe(true);
    } finally {
      window.removeEventListener("error", onError);
    }
  });

  it.each(["Close", "its address is cleared", "it leaves the page"])(
    "a touch or a key inside the guide's page reaches the till as its own, on every page, until %s",
    async (ending) => {
      const sheet = await mountSheet();
      const seen: string[] = [];
      for (const type of ["pointerdown", "keydown"])
        sheet.addEventListener(type, (event) => {
          if (event.bubbles && event.composed) seen.push(event.type);
        });
      const frame = frameOf(sheet);
      const pages = [await showPage(frame)];
      const touchAndKey = async (page: Document) => {
        page.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        page.body.focus();
        await userEvent.keyboard("{ArrowDown}");
      };
      await touchAndKey(pages[0]!);
      expect(seen).toEqual(["pointerdown", "keydown"]);

      pages.push(await showPage(frame));
      seen.length = 0;
      await touchAndKey(pages[1]!);
      expect(seen).toEqual(["pointerdown", "keydown"]);

      if (ending === "Close") {
        const closes = recordCloses(sheet);
        const button = sheet.shadowRoot!.querySelector<HTMLElement>('[slot="footer"] wt-button')!;
        await userEvent.click(button.shadowRoot!.querySelector("button")!);
        await vi.waitFor(() => expect(closes).toHaveLength(1));
      } else if (ending === "its address is cleared") {
        sheet.href = "";
        await sheet.updateComplete;
        expect(sheet.shadowRoot!.querySelector("iframe")).toBeNull();
      } else {
        sheet.remove();
      }
      seen.length = 0;
      for (const page of pages) {
        page.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        page.body.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
      }
      expect(seen).toEqual([]);
    },
  );

  it("counts as an open dialog for the till while it is open, and not once it closes", async () => {
    const sheet = await mountSheet();
    const host = sheet.parentElement!;
    expect(dialogOpenUnder(host)).toBe(true);

    sheet.href = "";
    await sheet.updateComplete;
    await modalOf(sheet).updateComplete;
    expect(dialogOf(sheet).open).toBe(false);
    expect(dialogOpenUnder(host)).toBe(false);
  });
});

const shellProps: Partial<TillShell> = {
  formFactor: "till",
  activeScreen: "counter",
  operatorName: "Ana",
  affordances: [],
};

async function mountShellWithBadge(lang: string) {
  setLocale(lang);
  setHelpMode(true);
  const { el } = await mountWidget<TillShell>("till-shell", shellProps);
  const screen = document.createElement("div");
  screen.style.position = "relative";
  screen.style.padding = "40px";
  render(
    helpBadge("help.menu.dishes", "Search", { guide: "products.nutrition-at-the-till" }),
    screen,
  );
  el.append(screen);
  const badge = screen.querySelector<WtHelpTooltip>("wt-help-tooltip")!;
  await badge.updateComplete;
  return { el, badge };
}

async function openGuide(shell: TillShell, badge: WtHelpTooltip) {
  await userEvent.click(badge.shadowRoot!.querySelector("button")!);
  const link = badge.shadowRoot!.querySelector<HTMLAnchorElement>('[part="guide"]')!;
  const clicks: MouseEvent[] = [];
  link.addEventListener("click", (event) => clicks.push(event), { capture: true });
  await userEvent.click(link);
  await shell.updateComplete;
  const sheet = shell.shadowRoot!.querySelector<TillGuideSheet>("till-guide-sheet")!;
  await sheet.updateComplete;
  await modalOf(sheet).updateComplete;
  return { clicks, sheet };
}

describe("a guide link on the till", () => {
  it.each([
    { lang: "en", href: "/help/en/products#nutrition-at-the-till", text: helpEn },
    { lang: "es", href: "/help/es/products#nutrition-at-the-till", text: helpEs },
  ])(
    "a guide link in a badge opens the sheet, not a new tab ($lang; in Spanish it opens the Spanish page)",
    async ({ lang, href, text }) => {
      const { el, badge } = await mountShellWithBadge(lang);
      const { clicks, sheet } = await openGuide(el, badge);
      expect(clicks).toHaveLength(1);
      expect(clicks[0]!.defaultPrevented).toBe(true);
      expect(modalOf(sheet).open).toBe(true);
      expect(titlesOf(sheet)).toEqual([text["help.guide_title"], text["help.guide_title"]]);
      expect(sheet.shadowRoot!.querySelector("iframe")!.src.endsWith(href)).toBe(true);
    },
  );

  it("closing the sheet puts focus back on the badge", async () => {
    const { el, badge } = await mountShellWithBadge("en");
    const { sheet } = await openGuide(el, badge);
    const done = closed(sheet);
    const button = sheet.shadowRoot!.querySelector<HTMLElement>('[slot="footer"] wt-button')!;
    await userEvent.click(button.shadowRoot!.querySelector("button")!);
    await done;
    await el.updateComplete;
    expect(badge.shadowRoot!.activeElement).toBe(badge.shadowRoot!.querySelector("button"));
    expect(sheet.href).toBe("");
    expect(modalOf(sheet).open).toBe(false);
  });

  it("Escape pressed inside the guide's page puts focus back on the badge too", async () => {
    const { el, badge } = await mountShellWithBadge("en");
    const { sheet } = await openGuide(el, badge);
    const page = await showPage(frameOf(sheet));
    const closes = recordCloses(sheet);
    page.body.focus();

    await userEvent.keyboard("{Escape}");

    await vi.waitFor(() => expect(closes).toHaveLength(1));
    await el.updateComplete;
    expect(badge.shadowRoot!.activeElement).toBe(badge.shadowRoot!.querySelector("button"));
    expect(sheet.href).toBe("");
    expect(modalOf(sheet).open).toBe(false);
  });
});

// The till-app harness of till-app.help-mode.test.ts, cut to what a counter sign-in needs.
const counterTill = {
  locale: "en",
  invoiceLocale: "es-ES",
  venueName: "Pete's Bar",
  nif: "B12345678",
  orderFlow: "prepay" as const,
  courses: [],
  cardProvider: "none" as const,
  tipsEnabled: false,
  formFactor: "pos" as const,
  capabilities: [],
  inactivityTimeoutSeconds: null,
  nodeId: "n1",
  servers: [],
};

const counterOffers: ZoneOffers = {
  service: {
    open: true,
    zoneOpen: true,
    periodName: null,
    periodOccurrenceKey: null,
    keepOpen: null,
    closedZoneName: null,
  },
  context: {
    dining: null,
    departmentName: "Restaurant",
    zoneId: "zone-counter",
    departmentId: "department-default",
    serviceMode: "prepay",
  },
  defaultMenuId: "cat-default",
  menus: servedMenus(
    [{ id: "cat-default", name: "Main menu", isDefault: true, versionId: "v1" }],
    [],
  ),
  offers: [],
};

function stubApi(): TillApi {
  return {
    getTill: vi.fn().mockResolvedValue(counterTill),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi
      .fn()
      .mockResolvedValue({ deviceId: "till-dev", name: "Till 1", formFactor: "pos" }),
    reportBattery: vi.fn().mockResolvedValue(undefined),
    listStaff: vi.fn().mockResolvedValue([]),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: "Spanish" },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "es-ES",
      loginDefault: "es-ES",
    }),
    joinStatus: vi.fn().mockResolvedValue({ status: "pending" }),
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, [])),
    getDeviceStationScreen: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    listDefaultZoneOffers: vi.fn().mockResolvedValue(counterOffers),
    listZoneOffers: vi.fn().mockResolvedValue(counterOffers),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    getTablesState: vi.fn().mockResolvedValue([]),
    listZones: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
    logout: vi.fn().mockResolvedValue(undefined),
  } as unknown as TillApi;
}

function deepFind<T extends Element>(root: ParentNode, selector: string): T | null {
  const found = root.querySelector<T>(selector);
  if (found) return found;
  for (const node of root.querySelectorAll("*")) {
    const inner = node.shadowRoot ? deepFind<T>(node.shadowRoot, selector) : null;
    if (inner) return inner;
  }
  return null;
}

describe("the guide sheet and the lock", () => {
  it("the sheet closes when the till locks", async () => {
    const activity = {
      configure: vi.fn(),
      noteInteraction: vi.fn(),
      reacquire: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const { el } = await mountWidget<TillApp>("till-app", {
      api: stubApi(),
      sessionActivity: activity as never,
    });
    const lock = () => el.shadowRoot!.querySelector("till-lock-screen");
    const shell = () => el.shadowRoot!.querySelector<TillShell>("till-shell");
    const signIn = async () => {
      await vi.waitFor(() => expect(lock()).not.toBeNull());
      lock()!.dispatchEvent(
        new CustomEvent("logged-in", {
          detail: { personId: "p1", displayName: "Ana", permissions: [] },
          bubbles: true,
          composed: true,
        }),
      );
      await vi.waitFor(() => expect(shell()).not.toBeNull());
      await startCounterBasket(el);
    };
    await signIn();
    await showCounterMenu(el.shadowRoot!.querySelector("till-counter-screen")!);
    setHelpMode(true);
    const badge = await vi.waitFor(() => {
      const found = deepFind<WtHelpTooltip>(
        el.shadowRoot!,
        'wt-help-tooltip[guide-href]:not([guide-href=""])',
      );
      expect(found).not.toBeNull();
      return found!;
    });
    await badge.updateComplete;
    const { sheet } = await openGuide(shell()!, badge);
    expect(modalOf(sheet).open).toBe(true);

    (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
    await vi.waitFor(() => expect(lock()).not.toBeNull());
    expect(currentHelpMode()).toBe(false);
    await signIn();
    await shell()!.updateComplete;
    const open = [...el.shadowRoot!.querySelectorAll("till-shell")].flatMap((bar) => [
      ...bar.shadowRoot!.querySelectorAll<TillGuideSheet>("till-guide-sheet"),
    ]);
    expect(open.filter((found) => found.href !== "" || modalOf(found).open)).toEqual([]);
  });
});

describe("reading the guide and the idle logout", () => {
  it.each([
    { where: "nowhere", locks: true },
    { where: "the till", locks: false },
    { where: "the guide's page", locks: false },
  ])(
    "a touch in $where a second before a 60 s idle logout is due (locks: $locks)",
    async ({ where, locks }) => {
      let now = 0;
      let timer: (() => void) | undefined;
      const activity = new SessionActivity({
        now: () => now,
        setTimer: (fn) => {
          timer = fn;
          return 1;
        },
        clearTimer: () => {
          timer = undefined;
        },
      });
      const api = stubApi();
      api.getTill = vi.fn().mockResolvedValue({ ...counterTill, inactivityTimeoutSeconds: 60 });
      const { el } = await mountWidget<TillApp>("till-app", { api, sessionActivity: activity });
      const lock = () => el.shadowRoot!.querySelector("till-lock-screen");
      await vi.waitFor(() => expect(lock()).not.toBeNull());
      lock()!.dispatchEvent(
        new CustomEvent("logged-in", {
          detail: { personId: "p1", displayName: "Ana", permissions: [] },
          bubbles: true,
          composed: true,
        }),
      );
      await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-shell")).not.toBeNull());
      await startCounterBasket(el);
      await showCounterMenu(el.shadowRoot!.querySelector("till-counter-screen")!);
      setHelpMode(true);
      const badge = await vi.waitFor(() => {
        const found = deepFind<WtHelpTooltip>(
          el.shadowRoot!,
          'wt-help-tooltip[guide-href]:not([guide-href=""])',
        );
        expect(found).not.toBeNull();
        return found!;
      });
      await badge.updateComplete;
      const { sheet } = await openGuide(
        el.shadowRoot!.querySelector<TillShell>("till-shell")!,
        badge,
      );
      const page = await showPage(frameOf(sheet));

      now = 59_000;
      const target = where === "the till" ? el : where === "the guide's page" ? page.body : null;
      target?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
      now = 60_001;
      timer!();
      await el.updateComplete;

      expect(lock() !== null).toBe(locks);
      expect(sheet.isConnected).toBe(!locks);
    },
  );
});

it.each([390, 1024])(
  "puts the guide's lone Cerrar at the window's left on the shared row, at %i px",
  async (width) => {
    onTestFinished(resetPage);
    onTestFinished(() => setLocale("en"));
    await usePhoneFont();
    await pageAt(width, 844);
    const el = await mountSheet();
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    sizeActionsAsTheTill(el);
    const row = el.shadowRoot!.querySelector('wt-form-actions[slot="footer"]')!;
    expect(row).not.toBeNull();
    await vi.waitFor(() => expectLoneActionAtLeft(row, helpEs["help.guide_close"]), 5_000);
    expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("wt-button"));
  },
);

it("opens a guide in the supplied language outside the till", async () => {
  setLocale("en");
  const sheet = document.createElement("waitron-guide-sheet");
  Object.assign(sheet, { locale: "es-ES", href: HREF });
  document.body.append(sheet);
  onTestFinished(() => sheet.remove());
  await sheet.updateComplete;
  expect(sheet.shadowRoot?.querySelector("iframe")?.title).toBe(helpEs["help.guide_title"]);
  expect(sheet.shadowRoot?.querySelector("wt-button")?.textContent?.trim()).toBe(
    helpEs["help.guide_close"],
  );
});
