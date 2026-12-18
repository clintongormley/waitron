import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { MAIN_SILENT_MS, ServerRouter } from "./api/server-router.js";
import { cleanupWidgets, mountWidget, startCounterBasket } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import {
  emit,
  flush,
  lock,
  resetBillPayDrafts,
  stubApi,
  till,
  zone,
} from "../test/bill-pay-app.js";

const BOX = "https://box.deli.test";
const UNREACHABLE = "Can't reach the box.";

let previous = currentLocale();
beforeEach(() => {
  previous = currentLocale();
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(previous);
});

/** A probe fetch that fails at the network level until `answering.box` is set. */
function boxFetch(answering: { box: boolean; acceptingSales?: boolean }) {
  return vi.fn(async () => {
    if (!answering.box) throw new TypeError("Failed to fetch");
    return Response.json({ acceptingSales: answering.acceptingSales ?? true, term: 1 });
  }) as unknown as typeof fetch;
}

function memoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

/** Every text node under `root`, open shadow roots included, joined with spaces. */
function deepText(root: Node): string {
  const parts: string[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) parts.push(node.textContent ?? "");
    if (node instanceof Element && node.shadowRoot) walk(node.shadowRoot);
    for (const child of Array.from(node.childNodes)) walk(child);
  };
  walk(root);
  return parts.join(" ").replace(/[ \t\r\n]+/g, " ");
}

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** Every `wt-button` under `root`, open shadow roots included. */
function deepButtons(root: Node): HTMLElement[] {
  const found: HTMLElement[] = [];
  const walk = (node: Node): void => {
    if (node instanceof HTMLElement && node.localName === "wt-button") found.push(node);
    if (node instanceof Element && node.shadowRoot) walk(node.shadowRoot);
    for (const child of Array.from(node.childNodes)) walk(child);
  };
  walk(root);
  return found;
}

/** Every no-box `wt-banner` under `root`, open shadow roots included. */
function deepBanners(root: Node): HTMLElement[] {
  const found: HTMLElement[] = [];
  const walk = (node: Node): void => {
    if (node instanceof HTMLElement && node.matches("wt-banner[data-no-box]")) found.push(node);
    if (node instanceof Element && node.shadowRoot) walk(node.shadowRoot);
    for (const child of Array.from(node.childNodes)) walk(child);
  };
  walk(root);
  return found;
}

/** The no-box notice's one action, found by the notice's hook and the banner's action part. */
const noBoxAction = (root: ParentNode) =>
  root
    .querySelector("wt-banner[data-no-box]")
    ?.shadowRoot?.querySelector<HTMLElement>("wt-button[part=action]") ?? null;

const failed = () => vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));

describe("the Counter while no box answers", () => {
  async function counterApp(answering: { box: boolean }, api: Record<string, unknown>) {
    const fetchImpl = boxFetch(answering);
    const router = new ServerRouter({ origin: BOX, fetchImpl, storage: memoryStorage() });
    const { el } = await mountWidget<TillApp>("till-app", { api: stubApi(api), router });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    await startCounterBasket(el);
    await flush(el);
    return { el, router, fetchImpl };
  }

  it("shows one Can't reach the box notice with one Try again, and no list refresh notices", async () => {
    const { el, router } = await counterApp(
      { box: false },
      { listWorkingOrders: failed(), listCounterWaiting: failed() },
    );
    expect(el.shadowRoot!.querySelectorAll("[data-refresh-notice][data-active]")).toHaveLength(1);

    await router.probeNow();
    await flush(el);

    // The shared banner puts its message in two frames after it joins the page.
    await vi.waitFor(() => expect(deepText(el.shadowRoot!)).toContain(UNREACHABLE));
    const words = deepText(el.shadowRoot!);
    expect(occurrences(words, UNREACHABLE)).toBe(1);
    expect(words).not.toContain(t("refresh.held"));
    expect(words).not.toContain(t("refresh.waiting"));
    expect(el.shadowRoot!.querySelector("[data-refresh-notice][data-active]")).toBeNull();
    const tryAgain = deepButtons(el.shadowRoot!).filter(
      (button) => button.textContent!.trim() === t("server.try_again"),
    );
    expect(tryAgain).toHaveLength(1);
    expect(tryAgain[0]).toBe(noBoxAction(el.shadowRoot!));
  });

  it("Try again asks the boxes again and, once one answers, reads the lists again", async () => {
    const answering = { box: false };
    const listWorkingOrders = failed();
    const listCounterWaiting = failed();
    const { el, router, fetchImpl } = await counterApp(answering, {
      listWorkingOrders,
      listCounterWaiting,
    });
    await router.probeNow();
    await flush(el);
    const probes = vi.mocked(fetchImpl).mock.calls.length;
    const reads = listWorkingOrders.mock.calls.length;
    answering.box = true;
    listWorkingOrders.mockResolvedValue([]);
    listCounterWaiting.mockResolvedValue([]);

    noBoxAction(el.shadowRoot!)!.click();
    await vi.waitFor(() => expect(router.noBoxAnswering).toBe(false));
    await flush(el);

    expect(vi.mocked(fetchImpl).mock.calls.length).toBeGreaterThan(probes);
    expect(listWorkingOrders.mock.calls.length).toBeGreaterThan(reads);
    expect(el.shadowRoot!.querySelector("[data-no-box]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-refresh-notice][data-active]")).toBeNull();
  });

  it("still names the one list that failed while the box answers", async () => {
    const { el, router } = await counterApp(
      { box: true },
      { listWorkingOrders: failed(), listCounterWaiting: vi.fn().mockResolvedValue([]) },
    );
    await router.probeNow();
    await flush(el);

    const words = deepText(el.shadowRoot!);
    expect(words).toContain(t("refresh.held"));
    expect(words).not.toContain(t("refresh.waiting"));
    expect(words).not.toContain(UNREACHABLE);
    expect(el.shadowRoot!.querySelectorAll("[data-refresh-notice][data-active]")).toHaveLength(1);
  });

  it("names both lists in one notice when both fail while the box answers", async () => {
    const { el, router } = await counterApp(
      { box: true },
      { listWorkingOrders: failed(), listCounterWaiting: failed() },
    );
    await router.probeNow();
    await flush(el);

    const words = deepText(el.shadowRoot!);
    expect(occurrences(words, t("refresh.both"))).toBe(1);
    expect(words).not.toContain(t("refresh.held"));
    expect(words).not.toContain(t("refresh.waiting"));
    expect(words).not.toContain(UNREACHABLE);
    expect(el.shadowRoot!.querySelectorAll("[data-refresh-notice][data-active]")).toHaveLength(1);
    const tryAgainButtons = deepButtons(el.shadowRoot!).filter(
      (button) => button.textContent!.trim() === t("server.try_again"),
    );
    expect(tryAgainButtons).toHaveLength(1);
  });
});

describe("the sign-in screen while no box answers", () => {
  const offline = { code: "server.waiting_sales", status: 503 };

  async function signInApp(
    answering: { box: boolean; acceptingSales?: boolean },
    api: Record<string, unknown>,
  ) {
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: boxFetch(answering),
      storage: memoryStorage(),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api: stubApi(api), router });
    await flush(el);
    await router.probeNow();
    await flush(el);
    await lock(el).updateComplete;
    return { el, router };
  }

  it("shows the one Can't reach the box notice and its one button instead of the load failures", async () => {
    const { el } = await signInApp(
      { box: false },
      {
        getTill: vi.fn().mockRejectedValue(offline),
        listStaff: vi.fn().mockRejectedValue(offline),
      },
    );

    // The shared banner puts its message in two frames after it joins the page.
    await vi.waitFor(() => expect(deepText(el.shadowRoot!)).toContain(UNREACHABLE));
    const words = deepText(el.shadowRoot!);
    expect(occurrences(words, UNREACHABLE)).toBe(1);
    expect(words).not.toContain(t("boot.error"));
    expect(words).not.toContain(t("login.load_failed"));
    expect(noBoxAction(lock(el).shadowRoot!)!.textContent!.trim()).toBe(t("server.try_again"));
    const tryAgain = deepButtons(el.shadowRoot!).filter(
      (button) => button.textContent!.trim() === t("server.try_again"),
    );
    expect(tryAgain).toEqual([noBoxAction(lock(el).shadowRoot!)]);
  });

  const nameShapes = (el: TillApp) =>
    lock(el).shadowRoot!.querySelectorAll(
      "header:has(h1) ~ .first-content-read .read-list-shapes wt-placeholder",
    );

  it("draws grey list shapes under the heading where the names go while staff are unread because no box answers", async () => {
    const { el } = await signInApp(
      { box: false },
      {
        getTill: vi.fn().mockRejectedValue(offline),
        listStaff: vi.fn().mockRejectedValue(offline),
      },
    );
    await vi.waitFor(() => expect(deepText(el.shadowRoot!)).toContain(UNREACHABLE));

    expect(nameShapes(el)).toHaveLength(4);
  });

  it.each([
    [
      "the staff read failed while the box answers",
      { box: true },
      vi.fn().mockRejectedValue({ code: "server.internal" }),
    ],
    [
      "staff loaded before the box stopped answering",
      { box: false },
      vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ana" }]),
    ],
  ])("draws no list shapes when %s", async (_case, answering, listStaff) => {
    const { el } = await signInApp(answering, {
      getTill: vi.fn().mockResolvedValue(till),
      listStaff,
    });

    expect(nameShapes(el)).toHaveLength(0);
  });

  it.each([
    [true, true],
    [false, true],
    [true, false],
  ] as const)(
    "keeps the load failures when the box answers, taking sales %s, roster failed %s",
    async (acceptingSales, rosterFailed) => {
      const getTill = vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(till);
      const listStaff = vi.fn().mockResolvedValue([]);
      if (rosterFailed) listStaff.mockRejectedValueOnce({ code: "server.internal" });
      const { el } = await signInApp({ box: true, acceptingSales }, { getTill, listStaff });

      const words = deepText(el.shadowRoot!);
      expect(words).toContain(t("boot.error"));
      expect(words.includes(t("login.load_failed"))).toBe(rosterFailed);
      expect(words).not.toContain(UNREACHABLE);
      const panels = () => lock(el).shadowRoot!.querySelectorAll("[data-first-read-failed]");
      expect(panels()).toHaveLength(1);
      expect(panels()[0]!.textContent).toContain(t("boot.error"));
      const retry = panels()[0]!.querySelector<HTMLElement>("[data-first-read-retry]")!;
      retry.focus();
      retry.click();
      await flush(el);
      expect(getTill).toHaveBeenCalledTimes(2);
      expect(listStaff).toHaveBeenCalledTimes(rosterFailed ? 2 : 1);
      expect(panels()).toHaveLength(0);
      await expect.poll(() => lock(el).shadowRoot!.activeElement?.localName).toBe("h1");
    },
  );

  it.each([
    ["Try again", (el: TillApp) => noBoxAction(lock(el).shadowRoot!)!.click()],
    ["the router's own next check", (_el: TillApp, router: ServerRouter) => void router.probeNow()],
  ])(
    "reads the till and its staff again once a box answers after %s",
    async (_how, recheck: (el: TillApp, router: ServerRouter) => void) => {
      const answering = { box: false };
      const getTill = vi.fn().mockRejectedValue(offline);
      const listStaff = vi.fn().mockRejectedValue(offline);
      const { el, router } = await signInApp(answering, { getTill, listStaff });
      expect(router.salesWait).toBeUndefined();
      const reads = { till: getTill.mock.calls.length, staff: listStaff.mock.calls.length };
      answering.box = true;
      getTill.mockResolvedValue(till);
      listStaff.mockResolvedValue([{ personId: "p1", displayName: "Ana" }]);

      recheck(el, router);
      await vi.waitFor(() => expect(router.noBoxAnswering).toBe(false));
      await flush(el);
      await vi.waitFor(() => expect(deepText(lock(el).shadowRoot!)).toContain("Ana"));

      expect(getTill.mock.calls.length).toBeGreaterThan(reads.till);
      expect(listStaff.mock.calls.length).toBeGreaterThan(reads.staff);
      const words = deepText(el.shadowRoot!);
      expect(words).not.toContain(t("boot.error"));
      expect(words).not.toContain(t("login.load_failed"));
      expect(words).not.toContain(UNREACHABLE);
    },
  );

  it("keeps a loaded roster quiet after one unanswered round", async () => {
    const { el } = await signInApp(
      { box: false },
      {
        listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ana" }]),
        getTill: vi.fn().mockResolvedValue(till),
      },
    );

    const words = deepText(el.shadowRoot!);
    expect(words).toContain("Ana");
    expect(words).not.toContain(UNREACHABLE);
  });
});

describe("the Floor while no box answers", () => {
  const offline = { code: "server.waiting_sales", status: 503 };

  async function floorApp(getTablesState = vi.fn().mockRejectedValue(offline)) {
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: boxFetch({ box: false }),
      storage: memoryStorage(),
    });
    const api = stubApi({ getTablesState, listZones: vi.fn().mockRejectedValue(offline) });
    const { el } = await mountWidget<TillApp>("till-app", { api, router });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    await router.probeNow();
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el, 10);
    return el;
  }

  it("says once, on the shared notice, that the box cannot be reached when its first read failed for that cause", async () => {
    const el = await floorApp();

    await vi.waitFor(() => expect(deepText(el.shadowRoot!)).toContain(UNREACHABLE));
    const words = deepText(el.shadowRoot!);
    expect(occurrences(words, "reach the box")).toBe(1);
    expect(words).not.toContain(t("offline.title"));
    const banners = deepBanners(el.shadowRoot!);
    expect(banners).toHaveLength(1);
    expect(banners[0]!.getAttribute("message")).toBe(UNREACHABLE);
    expect(el.shadowRoot!.querySelector("[data-refresh-notice][data-active]")).toBeNull();
  });

  it("reads the Floor again from the notice's one Try again", async () => {
    const getTablesState = vi.fn().mockRejectedValue(offline);
    const el = await floorApp(getTablesState);
    const banner = deepBanners(el.shadowRoot!)[0]!;
    await (banner as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    const action = banner.shadowRoot!.querySelector<HTMLElement>("wt-button[part=action]")!;
    expect(action.textContent!.trim()).toBe(t("server.try_again"));
    const reads = getTablesState.mock.calls.length;

    action.click();

    await vi.waitFor(() => expect(getTablesState.mock.calls.length).toBeGreaterThan(reads));
  });
});

describe("a signed-in till while the main box stays silent", () => {
  const SPARE = "https://spare.deli.test";
  const servers = [
    { url: BOX, nodeId: "main", label: "Main", standing: "serving-primary" as const },
    { url: SPARE, nodeId: "spare", label: "Spare", standing: "serving-secondary" as const },
  ];
  const offline = { code: "server.waiting_sales", status: 503 };

  afterEach(() => vi.useRealTimers());

  /** Signed in on the Counter, the main box silent past MAIN_SILENT_MS; the spare answers only if asked. */
  async function prolongedOutage(spareAnswers: boolean) {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      if (spareAnswers && String(input).startsWith(SPARE))
        return Response.json({ acceptingSales: false, term: 1, nodeId: "spare" });
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const router = new ServerRouter({
      origin: "https://venue.deli.test",
      fetchImpl,
      storage: memoryStorage(),
    });
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({ ...till, servers }),
      getTablesState: vi.fn().mockRejectedValue(offline),
      listZones: vi.fn().mockRejectedValue(offline),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api, router });
    await flush(el);
    router.setServers(servers);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    await startCounterBasket(el);
    await flush(el);
    const started = Date.now();
    await router.probeNow();
    vi.setSystemTime(new Date(Math.max(started, router.mainSilentSince!) + MAIN_SILENT_MS + 1000));
    await router.checkNow();
    el.requestUpdate();
    await flush(el);
    expect(router.noBoxAnswering).toBe(!spareAnswers);
    expect(el.shadowRoot!.querySelector("till-main-server-strip")).not.toBeNull();
    return { el, router, fetchImpl };
  }

  const tryAgainButtons = (el: TillApp) =>
    deepButtons(el.shadowRoot!).filter(
      (button) => button.textContent!.trim() === t("server.try_again"),
    );

  it("keeps the switch to the spare on the Floor after its first read found no box", async () => {
    const { el } = await prolongedOutage(true);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el, 10);

    const strip = el.shadowRoot!.querySelector("till-main-server-strip");
    expect(strip).not.toBeNull();
    expect(strip!.shadowRoot!.querySelector("[data-switch-to-spare]")).not.toBeNull();
    // The shared banner puts its message in two frames after it joins the page.
    await vi.waitFor(() => expect(deepText(el.shadowRoot!)).toContain(UNREACHABLE));
    const words = deepText(el.shadowRoot!);
    expect(occurrences(words, UNREACHABLE)).toBe(1);
    expect(occurrences(words, "reach the box")).toBe(1);
  });

  it("shows Can't reach the box once on the Floor while neither the main box nor the spare answers", async () => {
    const { el } = await prolongedOutage(false);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el, 10);
    const floorNotice = () =>
      el
        .shadowRoot!.querySelector("till-floor-screen")
        ?.shadowRoot!.querySelector("wt-banner[data-no-box]");
    await vi.waitFor(() => expect(floorNotice()).toBeTruthy());

    // The Floor's own notice stays in the page, under the strip's full-screen dialog.
    const strip = el.shadowRoot!.querySelector("till-main-server-strip")!;
    expect(strip.shadowRoot!.querySelector("dialog")!.matches(":modal")).toBe(true);
    expect(occurrences(deepText(strip.shadowRoot!), UNREACHABLE)).toBe(1);
    const box = floorNotice()!.getBoundingClientRect();
    expect(
      el.shadowRoot!.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
    ).toBe(strip);
    expect(
      tryAgainButtons(el).filter((button) => button.getRootNode() === strip.shadowRoot),
    ).toHaveLength(1);
  });

  it("offers one Try again on the Counter while neither box answers, which asks the boxes again", async () => {
    const { el, fetchImpl } = await prolongedOutage(false);

    const tryAgain = tryAgainButtons(el);
    expect(tryAgain).toHaveLength(1);
    const strip = el.shadowRoot!.querySelector("till-main-server-strip")!;
    expect(tryAgain[0]!.getRootNode()).toBe(strip.shadowRoot);
    expect(occurrences(deepText(el.shadowRoot!), UNREACHABLE)).toBe(1);

    const probes = vi.mocked(fetchImpl).mock.calls.length;
    tryAgain[0]!.click();
    await vi.waitFor(() => expect(vi.mocked(fetchImpl).mock.calls.length).toBeGreaterThan(probes));
  });

  it("offers no Try again in the strip while the spare answers", async () => {
    const { el } = await prolongedOutage(true);
    expect(tryAgainButtons(el)).toHaveLength(0);
  });
});

describe("a handheld whose zones could not be read because no box answers", () => {
  const offline = { code: "server.waiting_sales", status: 503 };

  async function handheldApp(
    floor: Record<string, unknown>,
    answering: { box: boolean; acceptingSales?: boolean } = { box: false },
  ) {
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: boxFetch(answering),
      storage: memoryStorage(),
    });
    const api = stubApi({ getDeviceZones: failed(), ...floor });
    const { el } = await mountWidget<TillApp>("till-app", { api, router, smallScreen: true });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    await router.probeNow();
    await flush(el, 10);
    return { el, router, answering };
  }

  it("shows only the box's waiting notice while it answers and Tables are still stale", async () => {
    const answering = { box: false, acceptingSales: false };
    const { el, router } = await handheldApp({}, answering);
    await vi.waitFor(() => expect(deepText(el.shadowRoot!)).toContain(UNREACHABLE));

    answering.box = true;
    await router.probeNow();
    await flush(el);
    await vi.waitFor(() => expect(deepText(el.shadowRoot!)).toContain(t("server.waiting_sales")));
    const words = deepText(el.shadowRoot!);
    expect(words).not.toContain(UNREACHABLE);
    expect(words).toContain(t("floor.last_read").split("{time}")[0]!.trim());
  });

  const zoneRetries = (el: TillApp) =>
    deepButtons(el.shadowRoot!).filter(
      (button) =>
        button.matches("[data-reload-empty-zones]") ||
        button.textContent!.trim() === t("find_page.retry") ||
        (button.matches("[data-first-read-retry]") &&
          button.closest(".zone-recovery-actions, [data-device-zones-empty]") !== null),
    );

  it.each([
    ["nor its tables", { getTablesState: vi.fn().mockRejectedValue(offline) }, false],
    ["while its tables show", {}, false],
    [
      "in place of a Floor with no table zone",
      { listZones: vi.fn().mockResolvedValue([{ ...zone, serviceMode: "prepay" }]) },
      true,
    ],
  ])(
    "says only Can't reach the box, %s, and the zones notice returns once a box answers",
    async (_, floor, replacesFloor) => {
      const { el, router, answering } = await handheldApp(floor);

      await vi.waitFor(() => expect(deepText(el.shadowRoot!)).toContain(UNREACHABLE));
      const words = deepText(el.shadowRoot!);
      expect(occurrences(words, "reach the box")).toBe(1);
      expect(words).not.toContain(t("device_zones.read_failed"));
      expect(zoneRetries(el)).toHaveLength(0);

      answering.box = true;
      await router.probeNow();
      await flush(el, 10);

      await vi.waitFor(() =>
        expect(deepText(el.shadowRoot!)).toContain(t("device_zones.read_failed")),
      );
      expect(zoneRetries(el)).toHaveLength(1);
      expect(el.shadowRoot!.querySelector("[data-device-zones-empty]") !== null).toBe(
        replacesFloor,
      );
    },
  );
});

it.each([
  ["with a retained Floor,", {}],
  ["before the first tables read,", { getTablesState: failed() }],
])(
  "a handheld's Try again, %s reads its zones again once a box answers",
  async (_case, failing) => {
    const answering = { box: false };
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: boxFetch(answering),
      storage: memoryStorage(),
    });
    const getDeviceZones = failed();
    const { el } = await mountWidget<TillApp>("till-app", {
      api: stubApi({ getDeviceZones, ...failing }),
      router,
      smallScreen: true,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    await router.probeNow();
    await flush(el, 10);
    const tryAgain = () =>
      deepButtons(el.shadowRoot!).filter((b) => b.textContent!.trim() === t("server.try_again"));
    await vi.waitFor(() => expect(tryAgain()).toHaveLength(1));
    const reads = getDeviceZones.mock.calls.length;
    answering.box = true;
    getDeviceZones.mockResolvedValue(deviceZonesFixture(undefined, ["z1"]));

    tryAgain()[0]!.click();

    await vi.waitFor(() => expect(getDeviceZones.mock.calls.length).toBeGreaterThan(reads));
    await flush(el, 10);
    expect(deepText(el.shadowRoot!)).not.toContain(t("device_zones.read_failed"));
  },
);
