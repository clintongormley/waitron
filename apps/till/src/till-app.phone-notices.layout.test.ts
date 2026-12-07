import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
} from "./widgets/test-helpers.js";
import { emit, flush, lock, resetBillPayDrafts, stubApi } from "../test/bill-pay-app.js";
import { t } from "./i18n/t.js";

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
async function phoneCounter(boxAnswers: boolean | "waiting", smallScreen = true) {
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
    listWorkingOrders: failed(),
    listCounterWaiting: failed(),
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

it("draws the both-lists notice on a 390 px phone Counter as the danger panel with the warning icon, its Try again wrapping under the words", async () => {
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
  expect(getComputedStyle(message).fontSize).toBe("15px");
  const retry = notice.querySelector<LitElement>("[data-refresh-retry]")!;
  await retry.updateComplete;
  expect(retry.textContent!.trim()).toBe(t("server.try_again"));
  const button = retry.shadowRoot!.querySelector("[part=button]")!.getBoundingClientRect();
  const countdown = notice.querySelector(".refresh-countdown")!.getBoundingClientRect();
  expect(button.height).toBe(44);
  expect(countdown.top).toBeGreaterThanOrEqual(message.getBoundingClientRect().bottom);
  expect(countdown.left).toBeCloseTo(message.getBoundingClientRect().left, 0);
  expect(button.top).toBeGreaterThanOrEqual(countdown.bottom);
  expect(button.left).toBeCloseTo(message.getBoundingClientRect().left, 0);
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

it("insets the no-box notice on a 390 px phone Counter like the New order button below it", async () => {
  const el = await phoneCounter(false);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-banner[data-no-box]")).not.toBeNull(),
  );
  const notice = el.shadowRoot!.querySelector("wt-banner[data-no-box]")!.getBoundingClientRect();
  const button = newOrderButton(el);

  expect(notice.left).toBeCloseTo(button.left, 0);
  expect(notice.right).toBeCloseTo(button.right, 0);
});

it("draws the no-box notice's Try again 44 px tall on a 390 px phone Counter", async () => {
  const el = await phoneCounter(false);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-banner[data-no-box]")).not.toBeNull(),
  );
  const banner = el.shadowRoot!.querySelector<LitElement>("wt-banner[data-no-box]")!;
  await banner.updateComplete;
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

it.each([
  ["no box answering", 390, false, "wt-banner[data-no-box]"],
  ["no box taking sales", 390, "waiting" as const, "wt-banner[data-server-notice][variant=panel]"],
  ["no box answering", 1024, false, "wt-banner[data-no-box]"],
])(
  "floats the %s panel over New order on a %i px wide Counter, leaving New order where it sits with no panel",
  async (_name, width, boxAnswers, selector) => {
    if (width !== PHONE) await pageAt(width, 768);
    const el = await phoneCounter(boxAnswers, width === PHONE);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(selector)).not.toBeNull());
    await flush(el);
    const banner = el.shadowRoot!.querySelector<LitElement>(selector)!;
    await banner.updateComplete;
    const panel = banner.shadowRoot!.querySelector(".panel")!.getBoundingClientRect();
    const button = newOrderButton(el);
    banner.style.display = "none";
    const unshown = newOrderButton(el);
    banner.style.display = "";

    expect(button.top).toBeCloseTo(unshown.top, 0);
    expect(panel.bottom).toBeGreaterThan(button.top + 1);
    const x = button.left + button.width / 2;
    const y = (Math.max(panel.top, button.top) + Math.min(panel.bottom, button.bottom)) / 2;
    expect(el.shadowRoot!.elementFromPoint(x, y)).toBe(banner);
  },
);

function newOrderShown(el: TillApp): boolean {
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  const floor = counter.shadowRoot!.querySelector("till-counter-floor")!;
  const button = floor.shadowRoot!.querySelector(".new-order wt-button")!;
  return getComputedStyle(button).visibility === "visible";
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
  ["no box answers", false, 4],
  ["a box answers but both lists fail", true, 0],
])(
  "draws grey list shapes under New order on a phone Counter only while the lists are unread because no box answers: %s",
  async (_case, boxAnswers, count) => {
    const el = await phoneCounter(boxAnswers);
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector(
          boxAnswers ? "[data-refresh-notice=both][data-active]" : "wt-banner[data-no-box]",
        ),
      ).not.toBeNull(),
    );
    await flush(el);

    const shapes = [...counterFloorShapes(el)];
    expect(shapes).toHaveLength(count);
    for (const shape of shapes) expect(shape.getBoundingClientRect().height).toBeGreaterThan(0);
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
