import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import type { LitElement } from "lit";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { ServerRouter } from "./api/server-router.js";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  servedMenus,
  shadowStrength,
} from "./widgets/test-helpers.js";
import { emit, flush, lock, resetBillPayDrafts, stubApi } from "../test/bill-pay-app.js";
import { setLocale, t } from "./i18n/t.js";
import type { CounterWaitingOrder } from "./api/orders-api.js";

const PHONE = 390;

// The page's own padding reads the tokens from the document, where main.ts applies them.
let rootStyle: string | null = null;
beforeEach(async () => {
  resetBillPayDrafts();
  rootStyle = document.documentElement.getAttribute("style");
  applyTokens(document.documentElement);
  await pageAt(PHONE, 844);
});
afterEach(async () => {
  cleanupWidgets();
  if (rootStyle === null) document.documentElement.removeAttribute("style");
  else document.documentElement.setAttribute("style", rootStyle);
  await resetPage();
});

const zones = [
  {
    id: "zone-counter",
    name: "Bar",
    departmentId: "department",
    departmentName: "Restaurant",
    serviceMode: "prepay" as const,
  },
];
const offers = {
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
    zoneId: "zone-counter",
    serviceMode: "prepay",
    departmentId: "department",
    departmentName: "Restaurant",
  },
  zones,
  defaultMenuId: "menu",
  menus: servedMenus([{ id: "menu", name: "Drinks", isDefault: true, versionId: "v1" }], []),
  offers: [],
};
const failed = () => vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));

let probes = 0;
let boxTakesSales = false;

/** A phone signed in on the Counter of its one counter zone, both order lists failing. With
 * "waiting", the box answers but takes no sales. */
async function phoneCounter(
  boxAnswers: boolean | "waiting",
  smallScreen = true,
  orders?: CounterWaitingOrder[],
) {
  probes = 0;
  boxTakesSales = false;
  const router = new ServerRouter({
    origin: "https://box.deli.test",
    fetchImpl: (async () => {
      probes += 1;
      if (!boxAnswers && !boxTakesSales) throw new TypeError("Failed to fetch");
      return Response.json({ acceptingSales: boxAnswers === true || boxTakesSales, term: 1 });
    }) as unknown as typeof fetch,
    storage: { getItem: () => null, setItem: () => {} },
  });
  const api = stubApi({
    getDeviceZones: vi.fn().mockResolvedValue({
      profileId: "profile",
      snapshot: "scope",
      zones,
      selectedZoneIds: ["zone-counter"],
      startingZoneId: "zone-counter",
      startingZoneFrom: "device",
      adjusted: false,
      saved: true,
    }),
    listZones: vi.fn().mockResolvedValue(
      zones.map((zone) => ({
        ...zone,
        displayOrder: 0,
        active: true,
        closed: false,
        closesAt: null,
        hasPlan: false,
        layoutSetName: null,
        layoutDue: null,
      })),
    ),
    listDefaultZoneOffers: vi.fn().mockResolvedValue(offers),
    listZoneOffers: vi.fn().mockResolvedValue(offers),
    listWorkingOrders: orders === undefined ? failed() : vi.fn().mockResolvedValue([]),
    listCounterWaiting: orders === undefined ? failed() : vi.fn().mockResolvedValue(orders),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, router, smallScreen });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
  await flush(el);
  await router.probeNow();
  await flush(el, 6);
  return el;
}

function newOrderButton(el: TillApp): DOMRect {
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  const floor = counter.shadowRoot!.querySelector("till-counter-floor")!;
  return floor.shadowRoot!.querySelector(".new-order wt-button")!.getBoundingClientRect();
}

it("insets the both-lists notice on a 390 px phone Counter like the New order button below it", async () => {
  const el = await phoneCounter(true);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-refresh-notice=both][data-active]")).not.toBeNull(),
  );
  const notice = el
    .shadowRoot!.querySelector("[data-refresh-notice=both][data-active]")!
    .getBoundingClientRect();
  const button = newOrderButton(el);

  expect(notice.left).toBeCloseTo(button.left, 0);
  expect(notice.right).toBeCloseTo(button.right, 0);
});

it("draws the both-lists notice on a 390 px phone Counter as the danger panel with the warning icon, its Try again beside the words", async () => {
  const el = await phoneCounter(true);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-refresh-notice=both][data-active]")).not.toBeNull(),
  );
  const notice = el.shadowRoot!.querySelector<HTMLElement>(
    "[data-refresh-notice=both][data-active]",
  )!;
  el.style.setProperty("--wt-color-notice-danger-tint", "rgb(31, 32, 33)");
  el.style.setProperty("--wt-shadow-2", "rgb(41, 42, 43) 0px 8px 24px 0px");
  const painted = getComputedStyle(notice);
  expect(painted.backgroundColor).toBe("rgb(31, 32, 33)");
  expect(painted.boxShadow).toBe("rgb(41, 42, 43) 0px 8px 24px 0px");
  expect(painted.borderTopLeftRadius).toBe("10px");
  const message = notice.querySelector(".refresh-message")!;
  expect(getComputedStyle(message).fontWeight).toBe("600");
  expect(getComputedStyle(message).fontSize).toBe("16px");
  const retry = notice.querySelector<LitElement>("[data-refresh-retry]")!;
  await retry.updateComplete;
  expect(retry.textContent!.trim()).toBe(t("server.try_again"));
  const button = retry.shadowRoot!.querySelector("[part=button]")!.getBoundingClientRect();
  const countdown = notice.querySelector(".refresh-countdown")!.getBoundingClientRect();
  expect(button.height).toBe(44);
  expect(countdown.top).toBeGreaterThanOrEqual(message.getBoundingClientRect().bottom);
  expect(countdown.left).toBeCloseTo(message.getBoundingClientRect().left, 0);
  expect(button.left).toBeGreaterThan(
    Math.max(message.getBoundingClientRect().right, countdown.right),
  );
  expect(notice.getBoundingClientRect().right - button.right).toBeCloseTo(14, 0);
  const icon = notice.querySelector("svg[data-danger-icon]")!;
  expect(icon.querySelector("path")!.getAttribute("d")).toContain("M12 3 2 21h20L12 3Z");
  expect(icon.getBoundingClientRect().right).toBeLessThan(message.getBoundingClientRect().left);
});

it("ends the both-lists notice's words with its Try again, centred on them, on a wide Counter", async () => {
  await pageAt(1180, 820);
  const el = await phoneCounter(true);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-refresh-notice=both][data-active]")).not.toBeNull(),
  );
  const notice = el.shadowRoot!.querySelector<HTMLElement>(
    "[data-refresh-notice=both][data-active]",
  )!;
  const message = notice.querySelector(".refresh-message")!.getBoundingClientRect();
  const countdown = notice.querySelector(".refresh-countdown")!.getBoundingClientRect();
  const retry = notice.querySelector<LitElement>("[data-refresh-retry]")!;
  await retry.updateComplete;
  const button = retry.shadowRoot!.querySelector("[part=button]")!.getBoundingClientRect();
  const panel = notice.getBoundingClientRect();
  expect(countdown.top).toBeGreaterThanOrEqual(message.bottom);
  expect(button.left).toBeGreaterThan(Math.max(message.right, countdown.right));
  expect(panel.right - button.right).toBeCloseTo(14, 0);
  expect(button.top + button.height / 2).toBeCloseTo((message.top + countdown.bottom) / 2, 0);
});

it("insets the no-box notice on a 390 px phone Counter like the New order button it replaces", async () => {
  const el = await phoneCounter(false);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-banner[data-no-box]")).not.toBeNull(),
  );
  await flush(el);
  const notice = el.shadowRoot!.querySelector("wt-banner[data-no-box]")!.getBoundingClientRect();
  const floor = el
    .shadowRoot!.querySelector("till-counter-screen")!
    .shadowRoot!.querySelector("till-counter-floor")!;
  const place = floor.getBoundingClientRect();

  expect(newOrderButton(el).width).toBe(0);
  expect(notice.left).toBeCloseTo(place.left + 12, 0);
  expect(notice.right).toBeCloseTo(place.right - 12, 0);
});

it("draws a 16 px no-box heading and a 44 px Try again on a 390 px phone Counter", async () => {
  const el = await phoneCounter(false);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-banner[data-no-box]")).not.toBeNull(),
  );
  const banner = el.shadowRoot!.querySelector<LitElement>("wt-banner[data-no-box]")!;
  await banner.updateComplete;
  const title = banner.shadowRoot!.querySelector("[data-danger-title]")!;
  expect(getComputedStyle(title).fontSize).toBe("16px");
  const action = banner.shadowRoot!.querySelector<LitElement>("wt-button[part=action]")!;
  await action.updateComplete;

  expect(action.shadowRoot!.querySelector("[part=button]")!.getBoundingClientRect().height).toBe(
    44,
  );
});

it.each([
  ["no box answering", false, "wt-banner[data-no-box]"],
  ["both lists failing", true, "[data-refresh-notice=both][data-active]"],
])(
  "puts the %s panel 10 px below the top of a 390 × 844 phone Counter",
  async (_name, boxAnswers, selector) => {
    const el = await phoneCounter(boxAnswers);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(selector)).not.toBeNull());
    await flush(el);

    expect(el.shadowRoot!.querySelector(selector)!.getBoundingClientRect().top).toBeCloseTo(10, 0);
  },
);

function newOrderShown(el: TillApp): boolean {
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  const floor = counter.shadowRoot!.querySelector("till-counter-floor")!;
  const button = floor.shadowRoot!.querySelector(".new-order wt-button")!;
  return button.checkVisibility({ visibilityProperty: true });
}

it.each([
  ["no box answering", false, "wt-banner[data-no-box]"],
  ["no box taking sales", "waiting" as const, "wt-banner[data-server-notice][variant=panel]"],
])(
  "hides New order under the floating %s panel on a 390 × 844 phone Counter, and shows it again once the box takes sales",
  async (_name, boxAnswers, selector) => {
    const el = await phoneCounter(boxAnswers);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(selector)).not.toBeNull());
    await flush(el);

    expect(newOrderShown(el)).toBe(false);

    boxTakesSales = true;
    await el.router!.probeNow();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(selector)).toBeNull());
    await flush(el);
    expect(newOrderShown(el)).toBe(true);
  },
);

it("shows New order under the order-lists notice on a 390 × 844 phone Counter", async () => {
  const el = await phoneCounter(true);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-refresh-notice=both][data-active]")).not.toBeNull(),
  );
  await flush(el);

  expect(newOrderShown(el)).toBe(true);
});

it("keeps the floating no-box panel's Try again clickable over a 390 × 844 phone Counter", async () => {
  const el = await phoneCounter(false);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-banner[data-no-box]")).not.toBeNull(),
  );
  await flush(el);
  const banner = el.shadowRoot!.querySelector<LitElement>("wt-banner[data-no-box]")!;
  await banner.updateComplete;
  const before = probes;

  await userEvent.click(banner.shadowRoot!.querySelector("wt-button[part=action]")!);

  await vi.waitFor(() => expect(probes).toBeGreaterThan(before));
});

it("keeps the no-box panel in the page, above an open Counter order on a 390 × 844 phone", async () => {
  const el = await phoneCounter(false);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-banner[data-no-box]")).not.toBeNull(),
  );
  el.shadowRoot!.querySelector("till-counter-screen")!
    .shadowRoot!.querySelector("till-counter-floor")!
    .shadowRoot!.querySelector<HTMLElement>(".new-order wt-button")!
    .click();
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  await vi.waitFor(() =>
    expect(counter.shadowRoot!.querySelector("till-counter-floor")).toBeNull(),
  );
  await flush(el);
  const banner = el.shadowRoot!.querySelector("wt-banner[data-no-box]")!.getBoundingClientRect();

  expect(banner.height).toBeGreaterThan(40);
  expect(counter.getBoundingClientRect().top).toBeGreaterThanOrEqual(banner.bottom);
});

function floorBar(el: TillApp): DOMRect {
  const shell = el.shadowRoot!.querySelector("till-shell")!;
  return shell.shadowRoot!.querySelector("[data-floor-bar]")!.getBoundingClientRect();
}

it.each([
  ["no box answering", false],
  ["both lists failing", true],
])(
  "keeps the Counter's bottom bar on a 390 × 844 phone screen with the %s notice above it",
  async (_name, boxAnswers) => {
    const el = await phoneCounter(boxAnswers);
    // index.html's #app, which holds the app at the page's full height.
    el.parentElement!.style.height = "100%";
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector(
          boxAnswers ? "[data-refresh-notice=both][data-active]" : "wt-banner[data-no-box]",
        ),
      ).not.toBeNull(),
    );
    await flush(el);

    expect(floorBar(el).bottom).toBeLessThanOrEqual(844);
  },
);

function counterFloorShapes(el: TillApp): NodeListOf<Element> {
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  const floor = counter.shadowRoot!.querySelector("till-counter-floor")!;
  return floor.shadowRoot!.querySelectorAll(".read-list-shapes wt-placeholder");
}

it.each([
  ["no box answers", false],
  ["a box answers but both lists fail", true],
])(
  "draws grey list shapes on a phone Counter when the first reads fail: %s",
  async (_case, boxAnswers) => {
    const el = await phoneCounter(boxAnswers);
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector(
          boxAnswers ? "[data-refresh-notice=both][data-active]" : "wt-banner[data-no-box]",
        ),
      ).not.toBeNull(),
    );
    await flush(el);

    await vi.waitFor(() => {
      const shapes = [...counterFloorShapes(el)].filter((shape) => shape.checkVisibility());
      expect(shapes).toHaveLength(4);
      for (const shape of shapes) expect(shape.getBoundingClientRect().height).toBeGreaterThan(0);
    });
  },
);

it("draws grey list shapes, with height, under Choose your name on a phone sign-in while staff are unread because no box answers", async () => {
  const offline = { code: "server.waiting_sales", status: 503 };
  const router = new ServerRouter({
    origin: "https://box.deli.test",
    fetchImpl: (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch,
    storage: { getItem: () => null, setItem: () => {} },
  });
  const api = stubApi({
    getTill: vi.fn().mockRejectedValue(offline),
    listStaff: vi.fn().mockRejectedValue(offline),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, router, smallScreen: true });
  await flush(el);
  await router.probeNow();
  await flush(el, 6);

  const shapes = [...lock(el).shadowRoot!.querySelectorAll(".read-list-shapes wt-placeholder")];
  expect(shapes).toHaveLength(4);
  for (const shape of shapes) expect(shape.getBoundingClientRect().height).toBeGreaterThan(0);
});

const listedOrders: CounterWaitingOrder[] = [1, 2].map((n) => ({
  items: [],
  id: `wo-${n}`,
  orderNumber: 10 + n,
  label: null,
  status: "settled",
  openedAt: "2026-10-01T10:00:00.000Z",
  settledAt: "2026-10-01T10:01:00.000Z",
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  total: "18.00",
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
  canHandOver: true,
  serviceMode: null,
  movableDishes: [],
}));

function counterListTop(el: TillApp): DOMRect {
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  const floor = counter.shadowRoot!.querySelector("till-counter-floor")!;
  return floor.shadowRoot!.querySelector(".list")!.getBoundingClientRect();
}

async function floatingPanel(el: TillApp, selector: string): Promise<DOMRect> {
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(selector)).not.toBeNull());
  await flush(el);
  const banner = el.shadowRoot!.querySelector<LitElement>(selector)!;
  await banner.updateComplete;
  return banner.shadowRoot!.querySelector(".panel")!.getBoundingClientRect();
}

describe("the no-box panel on a 390 × 844 phone Counter, whatever its words wrap to", () => {
  afterEach(() => setLocale("en-GB"));

  it.each(
    (
      [
        ["no box answering", false, "wt-banner[data-no-box]"],
        ["no box taking sales", "waiting", "wt-banner[data-server-notice][variant=panel]"],
      ] as const
    ).flatMap(([name, boxAnswers, selector]) =>
      ["en-GB", "es-ES"].flatMap((locale) =>
        [false, true].map((listed) => [name, locale, listed, boxAnswers, selector] as const),
      ),
    ),
  )(
    "starts the list below the %s panel in %s (open orders listed: %s), the panel 10 px from the top",
    async (_name, locale, listed, boxAnswers, selector) => {
      const orders = listed ? listedOrders : boxAnswers === false ? undefined : [];
      const el = await phoneCounter(boxAnswers, true, orders);
      setLocale(locale);
      await flush(el);
      const panel = await floatingPanel(el, selector);
      const message = el.shadowRoot!.querySelector(selector)!.getAttribute("message");
      expect(message).toBe(
        t(boxAnswers === false ? "server.none_answering" : "server.waiting_sales", locale),
      );
      const list = counterListTop(el);

      expect(panel.top).toBeCloseTo(10, 0);
      expect(list.top).toBeGreaterThanOrEqual(panel.bottom);
      const banner = el.shadowRoot!.querySelector(selector)!;
      expect(el.shadowRoot!.elementFromPoint(list.left + 4, list.top + 4)).not.toBe(banner);
    },
  );

  it("draws the panel with its shadow, above the list", async () => {
    const el = await phoneCounter(false);
    await floatingPanel(el, "wt-banner[data-no-box]");
    const banner = el.shadowRoot!.querySelector<LitElement>("wt-banner[data-no-box]")!;

    expect(getComputedStyle(banner.shadowRoot!.querySelector(".panel")!).boxShadow).not.toBe(
      "none",
    );
    expect(getComputedStyle(banner).zIndex).toBe("1");
  });

  it.each([
    ["no box answering", false, "wt-banner[data-no-box]", undefined],
    ["no box taking sales", "waiting" as const, "wt-banner[data-server-notice][variant=panel]", []],
  ])(
    "darkens the %s panel's shadow in dark theme so it floats, and keeps the shared shadow alone in light",
    async (_name, boxAnswers, selector, orders) => {
      const el = await phoneCounter(boxAnswers, true, orders);
      await floatingPanel(el, selector);
      const banner = el.shadowRoot!.querySelector<LitElement>(selector)!;
      const shadow = () =>
        shadowStrength(getComputedStyle(banner.shadowRoot!.querySelector(".panel")!).boxShadow);
      el.parentElement!.setAttribute("data-theme", "light");
      const light = shadow();
      el.parentElement!.setAttribute("data-theme", "dark");
      const dark = shadow();

      expect(light.painted).toEqual(["rgba(0, 0, 0, 0.16) 0px 8px 24px 0px"]);
      expect(dark.alpha).toBeGreaterThanOrEqual(0.45);
    },
  );
});

it.each([
  ["no box answering", false, "wt-banner[data-no-box]", undefined],
  ["no box answering", false, "wt-banner[data-no-box]", listedOrders],
  [
    "no box taking sales",
    "waiting" as const,
    "wt-banner[data-server-notice][variant=panel]",
    listedOrders,
  ],
])(
  "draws the %s panel no wider than the list under it on a 1024 px Counter",
  async (_name, boxAnswers, selector, orders) => {
    await pageAt(1024, 768);
    const el = await phoneCounter(boxAnswers, false, orders);
    const panel = await floatingPanel(el, selector);
    const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
    const floor = counter.shadowRoot!.querySelector("till-counter-floor")!;
    const list = floor.shadowRoot!.querySelector(".list")!.getBoundingClientRect();
    const place = floor.getBoundingClientRect();

    expect(panel.left).toBeGreaterThanOrEqual(list.left - 0.5);
    expect(panel.right).toBeLessThanOrEqual(list.right + 0.5);
    expect(panel.left).toBeCloseTo(place.left + 12, 0);
    expect(panel.right).toBeCloseTo(place.right - 12, 0);
  },
);

it.each([768, 1024])("runs the Counter list and its foot to the edges at %s px", async (width) => {
  await pageAt(width, 640);
  const el = await phoneCounter(true, false, listedOrders);
  const list = counterListTop(el);
  const floor = el
    .shadowRoot!.querySelector("till-counter-screen")!
    .shadowRoot!.querySelector("till-counter-floor")!;
  const foot = floor.shadowRoot!.querySelector(".new-order")!.getBoundingClientRect();

  const bar = floor.shadowRoot!.querySelector("wt-top-bar")!.getBoundingClientRect();
  expect.soft(bar.top).toBeCloseTo(0, 0);
  expect.soft(list.top).toBeCloseTo(bar.bottom, 0);
  expect.soft(list.left).toBeCloseTo(0, 0);
  expect.soft(list.right).toBeCloseTo(width, 0);
  expect.soft(foot.left).toBeCloseTo(0, 0);
  expect.soft(foot.right).toBeCloseTo(width, 0);
});

it("keeps unread Counter counts out of the three placeholder columns", async () => {
  await pageAt(1024, 768);
  const el = await phoneCounter(false, false);
  const floor = el
    .shadowRoot!.querySelector("till-counter-screen")!
    .shadowRoot!.querySelector("till-counter-floor")!;
  const root = floor.shadowRoot!.querySelector("till-counter-sections")!.shadowRoot!;
  expect(root.querySelectorAll("h2")).toHaveLength(3);
  expect(root.querySelectorAll("h2 span")).toHaveLength(0);
  for (const section of root.querySelectorAll("section")) {
    expect(section.querySelector(".read-list-shapes")).not.toBeNull();
  }
});

it.each([390, 1024])(
  "dims the loaded Counter orders and takes their buttons out of focus at %s px when no box answers",
  async (width) => {
    await pageAt(width, 844);
    const el = await phoneCounter(false, width === 390, listedOrders);
    await floatingPanel(el, "wt-banner[data-no-box]");
    const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
    const floor = counter.shadowRoot!.querySelector("till-counter-floor")!;
    const list = floor.shadowRoot!.querySelector("till-counter-waiting")!;
    await list.updateComplete;
    const row = list.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;

    expect.soft(getComputedStyle(list).opacity).toBe("0.55");
    row.focus();
    expect(list.shadowRoot!.activeElement).toBeNull();

    boxTakesSales = true;
    await el.router!.probeNow();
    await flush(el);
    expect(getComputedStyle(list).opacity).toBe("1");
    row.focus();
    expect(list.shadowRoot!.activeElement).toBe(row);
  },
);

it.each([true, false])(
  "offers Try again on a new 390 px phone when the box answers: %s",
  async (answers) => {
    localStorage.removeItem(
      "waitron.orderStart." + JSON.stringify(["https://box.deli.test", "till-dev"]),
    );
    const el = await phoneCounter(answers, true, answers ? undefined : listedOrders);
    const retry = answers
      ? el.shadowRoot!.querySelector<LitElement>(
          "[data-refresh-notice=both][data-active] [data-refresh-retry]",
        )
      : el
          .shadowRoot!.querySelector("wt-banner[data-no-box]")
          ?.shadowRoot?.querySelector<LitElement>("wt-button[part=action]");
    expect(retry?.textContent?.trim()).toBe(t("server.try_again"));
    const attempts = () =>
      answers ? vi.mocked(el.api.listCounterWaiting).mock.calls.length : probes;
    const before = attempts();
    await userEvent.click(retry!, { timeout: 1500 });
    await vi.waitFor(() => expect(attempts()).toBeGreaterThan(before));
  },
);
