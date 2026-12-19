import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import {
  current,
  currentGroup,
  row,
} from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { pressTick } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { DRAFT_SAVE_DELAY_MS } from "./state/draft-sync.js";
import {
  draftRowLabel,
  draftRows,
  lastAddedCount,
  lastAddedStep,
  resized,
  cancelSelecting,
  showView,
  viewToggles,
} from "./screens/till-table-order-screen.test-helpers.js";
import type { OrderGroup } from "./api/kitchen-api.js";

import { spanishBeer } from "../test/i18n/till-app-text.js";
import {
  offer,
  zoneOffers,
  party,
  table,
  table4,
  table7,
  till,
  server,
  api,
  mountApp,
  flush,
  emit,
  lock,
  shell,
  floor,
  tableOrder,
  banner,
  browser,
  draft,
  rows,
  retainedCandidate,
  signIn,
  openTable,
  press,
  tap,
  act,
  back,
  savedLines,
  holdNextSave,
  relocatedBillReads,
  DEFAULT_FRAME,
} from "../test/draft-app-fixture.js";

describe("till-app: course placement follows what the table has ordered", () => {
  const placementCourses = [
    { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: ["z1"] },
    { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
    { id: "desserts", name: "Desserts", displayOrder: 2, fireNowZoneIds: [] },
  ];
  const placementGroup = (id: string, position: number, courseIds: string[]): OrderGroup => ({
    id,
    position,
    displayNumber: position,
    numberPartyId: "v1",
    courseIds,
    state: "held",
    firedAt: null,
    remindAt: null,
    lineIds: [],
    summary: id,
  });
  async function placementApp(
    hasGroups: boolean,
    groups: OrderGroup[] = [],
    retainedCourses = placementCourses,
    ungrouped: ReturnType<typeof row>[] = [],
  ) {
    const mounted = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till(), courses: placementCourses }),
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups, printProblems: [] }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups,
        nextDisplayNumber: Math.max(0, ...groups.map((g) => g.displayNumber)) + 1,
        retainedCourses,
        groups: groups.map((group) =>
          currentGroup(
            group.id,
            group.position,
            group.state,
            group.courseIds.map((courseId) =>
              row(`${group.id}-${courseId}`, courseId, "1", { courseId }),
            ),
          ),
        ),
        ungrouped,
        reminder: null,
      }),
    });
    await openTable(mounted.el);
    return mounted;
  }

  it.each([
    { story: "first drinks", hasGroups: false, groups: [], dish: "Beer", place: { kind: "fire" } },
    {
      story: "first main",
      hasGroups: false,
      groups: [],
      dish: "Steak",
      place: { kind: "fire" },
    },
    {
      story: "removed groups",
      hasGroups: true,
      groups: [],
      dish: "Steak",
      place: { kind: "fire" },
    },
    {
      story: "matching Mains with earlier Drinks unserved",
      earlier: "drinks",
      hasGroups: true,
      groups: [placementGroup("g-main", 2, ["mains"])],
      dish: "Steak",
      place: { kind: "join", groupId: "g-main" },
    },
    {
      story: "a drink beside held Mains",
      hasGroups: true,
      groups: [placementGroup("g-main", 2, ["mains"])],
      dish: "Beer",
      place: { kind: "fire" },
    },
    {
      story: "Desserts after Mains",
      hasGroups: true,
      groups: [placementGroup("g-main", 2, ["mains"])],
      dish: "Flan",
      place: { kind: "new", slot: 1 },
    },
    {
      story: "late main beside Desserts",
      hasGroups: true,
      groups: [placementGroup("g-dessert", 3, ["desserts"])],
      dish: "Steak",
      place: { kind: "fire" },
    },
    {
      story: "matching Desserts with earlier Mains unserved",
      earlier: "mains",
      hasGroups: true,
      groups: [placementGroup("g-dessert", 3, ["desserts"])],
      dish: "Flan",
      place: { kind: "join", groupId: "g-dessert" },
    },
  ])(
    "places a tapped dish using the server's table history: $story",
    async ({ hasGroups, groups, dish, place, earlier }) => {
      const ungrouped =
        earlier === undefined ? [] : [row("earlier", earlier, "1", { courseId: earlier })];
      const { el } = await placementApp(hasGroups, groups, undefined, ungrouped);
      await tap(el, dish);
      expect(draft(el).lines.map((line) => line.place)).toEqual([place]);
    },
  );

  it.each([
    ["Beer", "Steak"],
    ["Steak", "Beer"],
  ] as const)(
    "sends the earlier course and holds Mains in a later round when tapping %s then %s",
    async (first, second) => {
      const earlier = currentGroup("g-previous", 1, "fired", [
        row("served-beer", "Beer", "1", { courseId: "drinks", servedQuantity: "1" }),
      ]);
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till(), courses: placementCourses }),
        readCurrentOrders: vi.fn().mockResolvedValue({
          ...current({ groups: [earlier], revision: 3, hasGroups: true }),
        }),
      });
      await openTable(el);
      await tap(el, first);
      await tap(el, second);
      await act(el, "send-all");
      expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
        { release: "fire", lineIds: [first === "Beer" ? "line-2" : "line-3"] },
        { release: "hold", lineIds: [first === "Steak" ? "line-2" : "line-3"] },
      ]);
    },
  );

  it("sends the saved draft arrangement with its acquired bill observation", async () => {
    const { el } = await placementApp(false);
    await tap(el, "Flan");
    await tap(el, "Beer");
    await tap(el, "Steak");
    const sentStore = draft(el);
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2]).toEqual({
      dining: "eat_in",
      submissionId: expect.any(String),
      expectedPartyRevision: 3,
      draftRevision: 1,
      expectedEdit: { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
      groups: [
        { release: "fire", lineIds: ["line-3"] },
        { release: "hold", lineIds: ["line-4"] },
        { release: "hold", lineIds: ["line-2"] },
      ],
    });
    expect(sentStore.lines).toEqual([]);
    expect(tableOrder(el)).toBeNull();
    expect(server.drafts).toEqual([]);
  });

  it("keeps an inactive course in Fire now through the rendered Send and saved-line request", async () => {
    const inactive = zoneOffers("v1");
    inactive.offers[0]!.courseId = "retired";
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till(), courses: placementCourses }),
      listZoneOffers: vi.fn().mockResolvedValue(inactive),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(inactive),
    });
    await openTable(el);
    await tap(el, "Beer");
    expect(draft(el).lines[0]!.place).toEqual({ kind: "fire" });
    const sentStore = draft(el);
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2]).toEqual({
      dining: "eat_in",
      submissionId: expect.any(String),
      expectedPartyRevision: 3,
      draftRevision: 1,
      expectedEdit: { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
      groups: [{ release: "fire", lineIds: ["line-2"] }],
    });
    expect(sentStore.lines).toEqual([]);
    expect(tableOrder(el)).toBeNull();
    expect(server.drafts).toEqual([]);
  });

  it("sends only Desserts on hold when tapped before Mains", async () => {
    const { el } = await placementApp(false);
    await tap(el, "Flan");
    await tap(el, "Steak");
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "fire", lineIds: ["line-3"] },
      { release: "hold", lineIds: ["line-2"] },
    ]);
  });

  it("keeps Mains held after removing the only earlier dish", async () => {
    const { el } = await placementApp(false);
    await tap(el, "Steak");
    await tap(el, "Beer");
    expect(draft(el).lines[0]!.place).toEqual({ kind: "new", slot: 1 });
    draft(el).removeLine(1);
    await flush(el);
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "hold", lineIds: ["line-2"] },
    ]);
  });

  it("keeps a manual Fire now after saving, reopening and adding another dish", async () => {
    const { el } = await placementApp(false);
    await tap(el, "Steak");
    await tap(el, "Beer");
    draft(el).setLinePlaces([0], { kind: "fire" });
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    await tap(el, "Flan");
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "fire", lineIds: ["line-3", "line-2"] },
      { release: "hold", lineIds: ["line-4"] },
    ]);
  });

  it("holds Mains when the till cannot read the table's current orders", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till(), courses: placementCourses }),
      readCurrentOrders: vi.fn().mockRejectedValue(new TypeError("offline")),
    });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "fire", lineIds: ["line-2"] },
      { release: "hold", lineIds: ["line-3"] },
    ]);
  });

  it("uses retained course ordering when a held course is absent from the active course list", async () => {
    const { el } = await placementApp(
      true,
      [placementGroup("g-retained", 2, ["retained-starter"])],
      [{ id: "retained-starter", name: "Old starter", displayOrder: 0, fireNowZoneIds: [] }],
    );
    await tap(el, "Flan");
    expect(draft(el).lines[0]!.place).toEqual({ kind: "new", slot: 1 });
  });

  it("replaces only a changed line's destination and keeps manual placement across a table refresh", async () => {
    const { el } = await placementApp(false);
    await tap(el, "Steak");
    await tap(el, "Flan");
    await tap(el, "Beer");
    draft(el).setLinePlaces([1], { kind: "new", slot: 4 });
    draft(el).setLinePlaces([0], { kind: "fire" });
    draft(el).setLineCourse(0, "desserts");
    expect(draft(el).lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 4 },
      { kind: "new", slot: 4 },
      { kind: "fire" },
    ]);
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(draft(el).lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 4 },
      { kind: "new", slot: 4 },
      undefined,
    ]);
  });

  it("treats a restored draft as a first order when the table it opens has no group", async () => {
    const held: OrderGroup = {
      courseIds: [],
      id: "g-7",
      position: 1,
      displayNumber: 1,
      numberPartyId: "v1",
      state: "held",
      firedAt: null,
      remindAt: null,
      lineIds: ["l-1"],
      summary: "1 × Steak",
    };

    let answerGroups!: () => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      listGroups: vi.fn(async (partyId: string) => {
        if (partyId === "v7") return { revision: 9, groups: [held], printProblems: [] };
        await new Promise<void>((resolve) => (answerGroups = resolve));
        return { revision: 3, groups: [], printProblems: [] };
      }),
    });
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-beer",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    answerGroups();
    await flush(el);

    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(
      tableOrder(el)!.shadowRoot!.querySelector('[data-draft-action="send-all"]'),
    ).not.toBeNull();
  });
});

describe("till-app: a table open that another overtakes", () => {
  const beerLine = {
    slot: 0,
    joinGroupId: null,
    afterGroupId: null,
    menuItemId: "offer-beer",
    variantId: null,
    menuVersionId: "v1",
    options: [],
    extras: [],
    note: null,
    quantity: "1",
    courseId: null,
    noMerge: false,
  };

  it("keeps the next table's draft on screen when an earlier table's read answers late", async () => {
    let answerTable7!: () => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      listDrafts: vi.fn(async (partyId: string) => {
        if (partyId === "v7") await new Promise<void>((resolve) => (answerTable7 = resolve));
        return server.listDrafts(partyId);
      }),
    });
    server.save("v1", { billId: "wo-4", draftId: null, revision: 0, lines: [beerLine] });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×1"]);

    answerTable7();
    await flush(el);

    expect(browser(el)).not.toBeNull();
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(banner(el)).toBeNull();
  });

  it("gives no one the draft of a table opened by someone who has since signed out", async () => {
    let answerOffers!: () => void;
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)),
      getTill: vi.fn().mockResolvedValue(till()),
      listZoneOffers: vi.fn(async () => {
        await new Promise<void>((resolve) => (answerOffers = resolve));
        return zoneOffers("v1");
      }),
      smallScreen: true,
    });
    server.save("v1", { billId: "wo-4", draftId: null, revision: 0, lines: [beerLine] });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    answerOffers();
    await flush(el);
    await signIn(el, "p2", "Sam");

    expect(tableOrder(el)).toBeNull();
    expect(api.listDrafts).not.toHaveBeenCalled();
  });
});

describe("till-app: an order that moves to a party whose groups answer late", () => {
  it("decides a later addition from the new party's groups, not the old party's", async () => {
    const held: OrderGroup = {
      courseIds: [],
      id: "g-9",
      position: 1,
      displayNumber: 1,
      numberPartyId: "v1",
      state: "held",
      firedAt: null,
      remindAt: null,
      lineIds: ["l-9"],
      summary: "1 × Steak",
    };
    let answerGroups!: () => void;
    const { el } = await mountApp({
      ...relocatedBillReads(),
      moveGuests: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
      listGroups: vi.fn(async (partyId: string) => {
        if (partyId !== "v9") return { revision: 3, groups: [], printProblems: [] };
        await new Promise<void>((resolve) => (answerGroups = resolve));
        return { revision: 1, groups: [held], printProblems: [] };
      }),
    });
    await openTable(el);
    server.save("v9", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-flan",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    api.getTablesState.mockResolvedValue([
      table("t4", "4", party({ id: "v9", revision: 1, tableIds: ["t4", "t7"] })),
      table7,
    ]);

    emit(tableOrder(el)!, "move-guests", { toTableId: "t7" });
    await flush(el, 6);
    answerGroups();
    await flush(el, 6);

    expect(rows(el)).toEqual(["Flan ×1"]);
    const order = tableOrder(el)!;
    await showView(order, "order", { ifShown: true });
    const root = order.shadowRoot!;
    const actions = () =>
      [...root.querySelectorAll("[data-draft-action]")].map((action) =>
        action.getAttribute("data-draft-action"),
      );
    expect(actions()).toEqual(["send-all"]);
    await pressTick(root.querySelector<HTMLElement>('[data-draft-select="0"]')!);
    expect(actions()).toEqual(["fire-selected"]);
    expect(
      tableOrder(el)!
        .shadowRoot!.querySelector("[data-draft-group]")!
        .getAttribute("data-draft-group"),
    ).toBe("fire");
    await cancelSelecting(order);
    expect(actions()).toEqual(["send-all"]);
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![0]).toBe("v9");
    expect(server.sentGroups(api.submitDraft.mock.calls[0]![2])).toEqual([
      {
        release: "fire",
        lines: [{ menuItemId: "offer-flan", menuVersionId: "v1", quantity: "1" }],
      },
    ]);
  });
});

describe("till-app: a table open that the session outlives", () => {
  it("leaves the next person on no table when the open answers after a sign-out", async () => {
    let answerOffers!: () => void;
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)),
      getTill: vi.fn().mockResolvedValue(till()),
      listZoneOffers: vi.fn(async () => {
        await new Promise<void>((resolve) => (answerOffers = resolve));
        return zoneOffers("v1");
      }),
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    answerOffers();
    await flush(el);
    await signIn(el, "p2", "Sam");

    expect(tableOrder(el)).toBeNull();
    expect(api.getTabLines).not.toHaveBeenCalledWith("wo-4");
  });
});

describe("till-app: seating a free table while something else happens", () => {
  const table9 = table("t9", "9", null);

  function seatingLater() {
    let answer!: () => void;
    const seatTable = vi.fn(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
    });
    return { seatTable, answer: () => answer() };
  }

  it("stays on the table opened after it when the seat answers late", async () => {
    const seat = seatingLater();
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9]),
      seatTable: seat.seatTable,
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);
    expect(seat.seatTable).toHaveBeenCalledTimes(1);
    // The order tab replaces the floor at once, so the waiter goes back to it to open the next.
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-7");

    seat.answer();
    await flush(el, 6);

    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(api.listDrafts).toHaveBeenLastCalledWith("v7", expect.anything());
  });

  it("leaves the next person on no table when the seat answers after a sign-out", async () => {
    const seat = seatingLater();
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9]),
      seatTable: seat.seatTable,
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    seat.answer();
    await flush(el, 6);
    await signIn(el, "p2", "Sam");

    expect(tableOrder(el)).toBeNull();
    expect(api.getTabLines).not.toHaveBeenCalledWith("wo-new");
  });
});

describe("till-app: Split quantity on a draft line", () => {
  it("saves the rows kept apart, and a later tap of the same dish as a line of its own", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Beer");
    await tap(el, "Beer");
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-split-draft-line="0"]')!.click();
    await flush(el);
    await tap(el, "Beer");

    await back(el);

    expect(
      server.drafts[0]!.lines.map((line) => [line.menuItemId, Number(line.quantity), line.noMerge]),
    ).toEqual([
      ["offer-beer", 1, true],
      ["offer-beer", 1, true],
      ["offer-beer", 1, true],
      ["offer-beer", 1, false],
    ]);
  });
});

describe("till-app: the draft beside browsing, or on its own Order view", () => {
  const visible = (el: TillApp, selector: string) =>
    tableOrder(el)!.shadowRoot!.querySelector(selector)?.checkVisibility() ?? false;

  it("on a 390 px phone, goes from Order to Menu, where the menu was scrolled", async () => {
    await page.viewport(390, 844);
    try {
      const long = zoneOffers("v1");
      const tapas = Array.from({ length: 40 }, (_, n) => offer(`offer-tapa-${n}`, `Tapa ${n}`));
      long.offers = [...long.offers, ...tapas];
      long.menus[0]!.structure.members.push(
        ...tapas.map((each) => ({
          kind: "product" as const,
          menuItemId: each.id,
          productId: each.productId,
        })),
      );
      const { el } = await mountApp({
        listZoneOffers: vi.fn().mockResolvedValue(long),
        getTill: vi.fn().mockResolvedValue(till()),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "phone-1",
          name: "Phone",
          formFactor: "pos",
        }),
        smallScreen: true,
      });
      await openTable(el);
      await tap(el, "Beer");
      const tile = () =>
        [...browser(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")].find(
          (button) => button.querySelector(".name")?.textContent === "Tapa 30",
        )!;
      const sheet = tableOrder(el)!.shadowRoot!.querySelector("[data-menu-sheet]")!;
      await Promise.all(sheet.getAnimations({ subtree: true }).map((rise) => rise.finished));
      tile().scrollIntoView({ block: "center" });
      await flush(el);
      const where = tile().getBoundingClientRect().top;
      const menuTop = browser(el)!.getBoundingClientRect().top;
      expect(where - menuTop).toBeGreaterThan(844);

      await showView(tableOrder(el)!, "order", { scripted: true });
      await flush(el);
      pastEarlyPress();
      await showView(tableOrder(el)!, "menu", { scripted: true });
      await flush(el);
      await Promise.all(sheet.getAnimations({ subtree: true }).map((rise) => rise.finished));

      expect(Math.round(tile().getBoundingClientRect().top)).toBe(Math.round(where));
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });

  it("on a 1280 px till, shows browsing and the draft together, with no Order", async () => {
    await page.viewport(1280, 720);
    try {
      const { el } = await mountApp();
      await resized(await openTable(el));
      await tap(el, "Beer");

      expect(visible(el, "[data-browsing]")).toBe(true);
      expect(visible(el, "[data-draft-pane]")).toBe(true);
      expect(viewToggles()).toEqual([]);
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });
});

describe("till-app: the next person after an ordinary sign-out", () => {
  it("finds the table left open with its menu and their own draft on it", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      smallScreen: true,
    });
    server.personId = "p2";
    server.personName = "Sam";
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-flan",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    await openTable(el);
    await tap(el, "Beer");
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el, 6);

    await signIn(el, "p2", "Sam");
    await page.getByRole("button", { name: /Not sent/ }).click({ timeout: 2000 });
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(browser(el)).not.toBeNull();
    expect(rows(el)).toEqual(["Flan ×1"]);
  });
});

describe("till-app: the last-added bar across a save", () => {
  const bar = (el: TillApp) =>
    tableOrder(el)!
      .shadowRoot!.querySelector("till-last-added")
      ?.shadowRoot!.querySelector<HTMLElement>("[data-last-added]")
      ?.textContent?.replace(/\s+/g, " ")
      .trim();

  it("still shows the line after the save answers, and + on it is saved", async () => {
    const { el } = await mountApp();
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await flush(el);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(bar(el)).toContain("Beer");
    expect(await lastAddedCount(tableOrder(el)!.shadowRoot!)).toBe("2");

    (await lastAddedStep(tableOrder(el)!.shadowRoot!, 1)).click();
    await back(el);

    expect(savedLines()).toEqual(["offer-beer ×3"]);
  });

  it("follows its line when the save's answer replaces the lines", async () => {
    const { el } = await mountApp();
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    draft(el).setLineExtras(0, { note: "no ice" });
    await tap(el, "Beer");
    draft(el).setLineExtras(1, { note: "no ice" });
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×1", "Beer ×1"]);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×2"]);
    expect(bar(el)).toContain("Beer");
    expect(await lastAddedCount(tableOrder(el)!.shadowRoot!)).toBe("2");

    (await lastAddedStep(tableOrder(el)!.shadowRoot!, 1)).click();
    await back(el);

    expect(savedLines()).toEqual(["offer-beer ×3"]);
  });
});

describe("till-app: two table opens overlapping", () => {
  const table9 = table("t9", "9", null);
  const state = (el: TillApp) => {
    const own = el as unknown as { activeTableId?: string; activeTabId?: string };
    return {
      orderId: tableOrder(el)!.orderId,
      tableId: own.activeTableId,
      tabId: own.activeTabId,
      party: tableOrder(el)!.party?.id,
    };
  };

  it("ends on the newest table alone when a seat answers while the newer open reads its lines", async () => {
    let answerSeat!: () => void;
    let answerLines!: () => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9]),
      seatTable: vi.fn(async () => {
        await new Promise<void>((resolve) => (answerSeat = resolve));
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
      getTabLines: vi.fn(async (tabId: string) => {
        if (tabId === "wo-7") await new Promise<void>((resolve) => (answerLines = resolve));
        return { lines: [], revision: 0 };
      }),
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);
    expect(api.seatTable).toHaveBeenCalledTimes(1);
    // The order tab replaces the floor at once, so the waiter goes back to it to open the next.
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    answerSeat();
    await flush(el, 6);
    answerLines();
    await flush(el, 6);

    expect(state(el)).toEqual({ orderId: "wo-7", tableId: "t7", tabId: "wo-7", party: "v7" });
    expect(api.listDrafts).toHaveBeenLastCalledWith("v7", expect.anything());
  });
});

describe("till-app: a table open whose last wait outlives the session", () => {
  const table9 = table("t9", "9", null);

  it("leaves the next person on their floor when the table's lines answer after a sign-out", async () => {
    let answerLines!: () => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      getTabLines: vi.fn(async () => {
        await new Promise<void>((resolve) => (answerLines = resolve));
        return { lines: [], revision: 0 };
      }),
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    answerLines();
    await flush(el, 6);

    expect(floor(el)).not.toBeNull();
    expect(tableOrder(el)).toBeNull();
  });

  it("leaves the next person on their floor when a seated table's read answers after a sign-out", async () => {
    let answerLines!: () => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9]),
      seatTable: vi
        .fn()
        .mockResolvedValue({ partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 }),
      getTabLines: vi.fn(async (tabId: string) => {
        if (tabId === "wo-new") await new Promise<void>((resolve) => (answerLines = resolve));
        return { lines: [], revision: 0 };
      }),
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    answerLines();
    await flush(el, 6);

    expect(floor(el)).not.toBeNull();
    expect(tableOrder(el)).toBeNull();
  });
});

describe("till-app: another device's save arriving while the draft is shown", () => {
  // Pre-save reads keep their opening snapshot so the conflict is answered by Save.
  async function mountBeforeSave() {
    const read = server.listDrafts.getMockImplementation()!;
    const save = server.saveDraft.getMockImplementation()!;
    const opening = await read("v1");
    let saving = false;
    return mountApp({
      listDrafts: vi.fn((...args: Parameters<typeof read>) =>
        saving ? read(...args) : Promise.resolve(structuredClone(opening)),
      ),
      saveDraft: vi.fn((...args: Parameters<typeof save>) => {
        saving = true;
        return save(...args);
      }),
    });
  }

  const steakLine = {
    slot: 1,
    joinGroupId: null,
    afterGroupId: null,
    menuItemId: "offer-steak",
    variantId: null,
    menuVersionId: "v1",
    options: [],
    extras: [],
    note: null,
    quantity: "2",
    courseId: null,
    noMerge: false,
  };
  const visible = (el: TillApp, selector: string) =>
    tableOrder(el)!.shadowRoot!.querySelector(selector)?.checkVisibility() ?? false;
  const bar = (el: TillApp) =>
    tableOrder(el)!
      .shadowRoot!.querySelector("till-last-added")
      ?.shadowRoot!.querySelector<HTMLElement>("[data-last-added]")
      ?.textContent?.replace(/\s+/g, " ")
      .trim();
  const displayedLines = (el: TillApp) => draftRows(tableOrder(el)!.shadowRoot!).map(draftRowLabel);
  const saveWait = () => vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);

  it("on Order, shows the server's draft there, says so, and sends nothing again", async () => {
    const { el } = await mountBeforeSave();
    await openTable(el);
    server.save("v1", { billId: "wo-4", draftId: null, revision: 0, lines: [steakLine] });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);

    await saveWait();
    await flush(el, 6);

    expect(banner(el)!.textContent).toContain(t("table.draft_changed_elsewhere"));
    expect(visible(el, "[data-draft-pane]")).toBe(true);
    expect(displayedLines(el)).toEqual(["Steak × 2"]);
    expect(tableOrder(el)!.shadowRoot!.querySelectorAll("[data-draft-select]")).toHaveLength(0);
    expect(bar(el)).toBeUndefined();
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("keeps the bar on the dish tapped when the server's draft still orders it", async () => {
    const { el } = await mountBeforeSave();
    await openTable(el);
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [{ ...steakLine, slot: 0 }],
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Steak");
    expect(bar(el)).toContain("Steak");
    expect(await lastAddedCount(tableOrder(el)!.shadowRoot!)).toBe("1");

    await saveWait();
    await flush(el, 6);

    expect(banner(el)!.textContent).toContain(t("table.draft_changed_elsewhere"));
    expect(rows(el)).toEqual(["Steak ×2"]);
    expect(bar(el)).toContain("Steak");
    expect(await lastAddedCount(tableOrder(el)!.shadowRoot!)).toBe("2");
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });
});

describe("till-app: other people's drafts and taking one over", () => {
  const ALEX = "p-alex";
  const SAM = "p-sam";

  const line = (menuItemId: string, quantity = "1") => ({
    slot: 0,
    joinGroupId: null,
    afterGroupId: null,
    menuItemId,
    variantId: null,
    menuVersionId: "v1",
    options: [],
    extras: [],
    note: null,
    quantity,
    courseId: null,
    noMerge: false,
  });

  /** Saves a draft on Table 4's party straight into the server, as `personId` on another till. */
  function savedBy(personId: string, personName: string, ...menuItemIds: string[]) {
    const [signedIn, name] = [server.personId, server.personName];
    server.personId = personId;
    server.personName = personName;
    const saved = structuredClone(
      server.save("v1", {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        lines: menuItemIds.map((id) => line(id)),
      }),
    );
    server.personId = signedIn;
    server.personName = name;
    return saved;
  }

  async function openAs(el: TillApp, personId: string, name: string): Promise<void> {
    await flush(el);
    await signIn(el, personId, name);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
  }

  const screen = (el: TillApp) => tableOrder(el)!.shadowRoot!;
  const panels = (el: TillApp) => [
    ...screen(el).querySelectorAll<HTMLElement>("[data-other-draft]"),
  ];
  /** At the default frame the draft pane is on the Order view, so Order is opened to read a panel. */
  async function onOrder(el: TillApp): Promise<void> {
    if (screen(el).querySelector("[data-draft-pane]")!.checkVisibility()) return;
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);
  }

  /** Back from Order to Menu, where the dishes are tapped. */
  async function browsing(el: TillApp): Promise<void> {
    if (screen(el).querySelector("[data-browsing]")!.checkVisibility()) return;
    await showView(tableOrder(el)!, "menu", { scripted: true });
    await flush(el);
  }

  const panelOf = (el: TillApp) => {
    const [panel] = panels(el);
    if (!panel!.checkVisibility()) throw new Error("the panel read must be on screen");
    return {
      heading: panel!.querySelector(".other-draft-title")!.textContent!.trim(),
      lines: [...panel!.querySelectorAll("[data-other-draft-line]")].map((one) =>
        one.textContent!.replace(/\s+/g, " ").trim(),
      ),
      sends: panel!.querySelector("[data-draft-action]") !== null,
      takeOver: panel!.querySelector<HTMLElement>("[data-take-over]"),
    };
  };
  const dialogOpen = (el: TillApp) =>
    screen(el).querySelector<HTMLElement & { open: boolean }>("[data-take-over-dialog]")!.open;

  async function takeOver(el: TillApp): Promise<void> {
    await onOrder(el);
    panelOf(el).takeOver!.click();
    await flush(el);
    screen(el).querySelector<HTMLElement>("[data-take-over-confirm]")!.click();
    await flush(el, 6);
  }

  it("A773 Pay requires takeover before paying a colleague's bill", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({
        code: "bill.unsent_dishes",
        billId: "wo-4",
        owners: [{ personId: ALEX, name: "Alex", quantity: "2.000" }],
      }),
    });
    savedBy(ALEX, "Alex", "offer-beer", "offer-flan");
    await openAs(el, SAM, "Sam");
    emit(tableOrder(el)!, "pay-tab", { method: "cash", tendered: "3.00" });
    await flush(el, 6);
    expect(banner(el)?.textContent ?? "").toContain(
      t("table.draft_taken_over_unsaved").replace("{name}", "Alex"),
    );
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    await takeOver(el);
    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(panels(el)).toEqual([]);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(server.drafts.map((draft) => [draft.billId, draft.ownerId])).toEqual([["wo-4", SAM]]);
  });

  it("shows no read-only panel when only the person's own draft is on the party", async () => {
    const { el } = await mountApp();
    savedBy(SAM, "Sam", "offer-flan");
    await openAs(el, SAM, "Sam");

    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(panels(el)).toEqual([]);
  });

  it("two operators: Sam sees Alex's draft read-only, takes it over after confirming, and Alex then sees it taken over by Sam", async () => {
    const { el } = await mountApp();
    const alexs = savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");

    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    await onOrder(el);
    expect(panelOf(el)).toMatchObject({
      heading: "Alex has an unsent order",
      lines: ["Beer"],
      sends: false,
    });

    await onOrder(el);
    panelOf(el).takeOver!.click();
    await flush(el);
    expect(dialogOpen(el)).toBe(true);
    screen(el).querySelector<HTMLElement>("[data-take-over-cancel]")!.click();
    await flush(el);
    expect(dialogOpen(el)).toBe(false);
    expect(api.takeOverDraft).not.toHaveBeenCalled();

    await takeOver(el);

    expect(api.takeOverDraft).toHaveBeenCalledExactlyOnceWith(
      "v1",
      alexs.id,
      {
        revision: alexs.revision,
        expectedEdit: {
          billId: "wo-4",
          editorVersion: 1,
          draftId: alexs.id,
          draftRevision: alexs.revision,
        },
        submissionId: expect.any(String),
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(dialogOpen(el)).toBe(false);
    expect(panels(el)).toEqual([]);
    expect(rows(el)).toEqual(["Beer ×1"]);
    await browsing(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Flan");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenLastCalledWith(
      "v1",
      expect.objectContaining({ draftId: alexs.id, revision: alexs.revision + 1 }),
      expect.anything(),
    );
    expect(server.drafts.map(({ ownerId, lines }) => ({ ownerId, lines: lines.length }))).toEqual([
      { ownerId: SAM, lines: 2 },
    ]);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el, 6);
    await openAs(el, ALEX, "Alex");

    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    await onOrder(el);
    expect(panelOf(el)).toMatchObject({
      heading: "Taken over by Sam",
      lines: ["Beer", "Flan"],
      sends: false,
    });
    await onOrder(el);
    expect(panelOf(el).takeOver).not.toBeNull();
  });

  it("takes over this bill in place without absorbing the taker's other bill", async () => {
    const { el } = await mountApp();
    const alexs = savedBy(ALEX, "Alex", "offer-beer", "offer-flan");
    const sams = savedBy(SAM, "Sam", "offer-flan", "offer-steak");
    sams.billId = "wo-check";
    server.drafts.find((draft) => draft.id === sams.id)!.billId = "wo-check";
    const before = structuredClone(sams);
    await openAs(el, SAM, "Sam");
    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(draft(el).editsLocked).toBe(true);

    await takeOver(el);

    expect(api.takeOverDraft).toHaveBeenCalledExactlyOnceWith(
      "v1",
      alexs.id,
      {
        revision: alexs.revision,
        expectedEdit: {
          billId: "wo-4",
          editorVersion: 1,
          draftId: alexs.id,
          draftRevision: alexs.revision,
        },
        submissionId: expect.any(String),
      },
      expect.anything(),
    );
    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(server.drafts.find((draft) => draft.id === sams.id)).toEqual(before);
    expect(panels(el)).toEqual([]);
    await browsing(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Steak");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenLastCalledWith(
      "v1",
      expect.objectContaining({ draftId: alexs.id, revision: alexs.revision + 1 }),
      expect.anything(),
    );
    expect(server.drafts.find((draft) => draft.id === sams.id)).toEqual(before);
  });

  it("retains Alex's refused save separately and shows Sam's saved bill read-only", async () => {
    const { el } = await mountApp();
    await openAs(el, ALEX, "Alex");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    const alexs = structuredClone(server.drafts[0]!);
    server.personId = SAM;
    server.personName = "Sam";
    server.takeOver("v1", alexs.id, alexs.revision);
    server.personId = ALEX;
    server.personName = "Alex";

    await browsing(el);

    await tap(el, "Flan");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await flush(el);

    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(banner(el)!.textContent).toBe(
      "Sam has taken over this order. Your last change was not saved.",
    );
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer", "Flan"]);
    await onOrder(el);
    expect(panelOf(el)).toMatchObject({ heading: "Taken over by Sam", lines: ["Beer"] });
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenCalledTimes(2);

    await browsing(el);

    await tap(el, "Steak");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer", "Flan"]);
    expect(server.drafts).toHaveLength(1);
  });

  it("takes over only the saved bill without retrying Sam's retained failed save", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn(server.saveDraft).mockRejectedValueOnce(new TypeError("Failed to fetch")),
    });
    await openAs(el, SAM, "Sam");
    await tap(el, "Flan");
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el, 6);
    const alex = savedBy(ALEX, "Alex", "offer-beer");
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);

    await takeOver(el);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.takeOverDraft).toHaveBeenCalledOnce();
    expect(dialogOpen(el)).toBe(false);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Flan"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(server.drafts.find((draft) => draft.id === alex.id)?.ownerId).toBe(SAM);
    expect(server.drafts).toHaveLength(1);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("still says the change was not saved when the waiter leaves a bill taken over from under an edit", async () => {
    const { el } = await mountApp();
    await openAs(el, SAM, "Sam");
    await tap(el, "Flan");
    savedBy(ALEX, "Alex", "offer-beer");
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Flan"]);

    await back(el);

    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toBe(
      "Alex has taken over this order. Your last change was not saved.",
    );
  });

  it("shows a known takeover refusal without saving or merging the retained candidate", async () => {
    const { el } = await mountApp({
      takeOverDraft: vi.fn().mockRejectedValue({ code: "party.not_open", status: 409 }),
    });
    await openAs(el, SAM, "Sam");
    await tap(el, "Flan");
    const alex = savedBy(ALEX, "Alex", "offer-beer");
    const before = structuredClone(alex);
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);

    await takeOver(el);

    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(api.takeOverDraft).toHaveBeenCalledOnce();
    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Flan"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(server.drafts).toEqual([before]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("says a take-over that got no answer, having read the drafts again", async () => {
    const { el } = await mountApp({
      takeOverDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");
    const reads = api.listDrafts.mock.calls.length;

    await takeOver(el);

    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(banner(el)!.textContent).toContain(t("table.error"));
    expect(dialogOpen(el)).toBe(false);
  });

  it.each([
    ["draft.not_found", t("table.take_over_gone")],
    ["draft.already_submitted", t("table.take_over_sent")],
    ["draft.taken_over", t("table.take_over_changed")],
    ["party.not_open", codeMessage("party.not_open")],
  ])("says a take-over refused %s in words for what changed", async (code, words) => {
    const { el } = await mountApp({
      takeOverDraft: vi.fn().mockRejectedValue({ code, status: 409 }),
    });
    savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");

    await takeOver(el);

    expect(banner(el)!.textContent).toContain(words);
  });

  it("says nothing of a take-over that answers after Sam has signed out", async () => {
    let refuse!: (error: unknown) => void;
    const { el } = await mountApp({
      takeOverDraft: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    });
    savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");
    await takeOver(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el, 6);
    await signIn(el, ALEX, "Alex");

    refuse(new TypeError("Failed to fetch"));
    await flush(el, 6);

    expect(banner(el)).toBeNull();
  });

  it("locks the screen, ends no server session, and keeps Sam's lines for Sam, when a take-over is refused for Sam", async () => {
    let refuse!: (error: unknown) => void;
    const { el } = await mountApp({
      takeOverDraft: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    });
    await openAs(el, SAM, "Sam");
    await tap(el, "Flan");
    savedBy(ALEX, "Alex", "offer-beer");
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    await takeOver(el);
    expect(api.takeOverDraft).toHaveBeenCalledOnce();
    const reads = api.listDrafts.mock.calls.length;

    refuse({ code: "session.person_not_signed_in", status: 409 });
    await flush(el, 6);

    expect(lock(el)).not.toBeNull();
    expect(shell(el)).toBeNull();
    expect(banner(el)).toBeNull();
    expect(api.logout).not.toHaveBeenCalled();
    expect(api.listDrafts.mock.calls.length).toBe(reads);

    await openAs(el, "p-kim", "Kim");
    expect(retainedCandidate(el)).toBeNull();
    expect(banner(el)).toBeNull();
    emit(shell(el), "logout");
    await flush(el, 6);
    await openAs(el, SAM, "Sam");
    await flush(el, 6);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Flan"]);
  });

  it("sends no takeover as the next person when it was waiting on Sam's already-sent save at sign-out", async () => {
    const { el } = await mountApp();
    await openAs(el, SAM, "Sam");
    const answer = holdNextSave();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Flan");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    const alex = savedBy(ALEX, "Alex", "offer-beer");
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    emit(shell(el), "take-over-draft", { draftId: alex.id, revision: alex.revision });
    await flush(el, 6);
    expect(api.takeOverDraft).not.toHaveBeenCalled();

    emit(shell(el), "logout");
    await flush(el);
    await signIn(el, "p-kim", "Kim");
    answer();
    await flush(el, 8);

    expect(api.takeOverDraft).not.toHaveBeenCalled();
    expect(server.drafts.find((each) => each.id === alex.id)!.ownerId).toBe(ALEX);
    expect(banner(el)).toBeNull();
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.logout).not.toHaveBeenCalled();
  });

  it("answers a take-over asked for with no table's draft open, sending nothing", async () => {
    const { el } = await mountApp();
    await flush(el);
    await signIn(el, SAM, "Sam");

    emit(shell(el), "take-over-draft", { draftId: "draft-1", revision: 0 });
    await flush(el);

    expect(api.takeOverDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it.each([
    ["no name", { ownerName: "" }],
    ["nothing about who", {}],
  ])(
    "says someone else took it over, and the change was not saved, when the refusal carries %s",
    async (_case, carries) => {
      const { el } = await mountApp({
        saveDraft: vi.fn(server.saveDraft).mockRejectedValueOnce({
          code: "draft.taken_over",
          status: 409,
          ...carries,
        }),
      });
      await openAs(el, ALEX, "Alex");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await tap(el, "Beer");
      await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
      await flush(el);

      expect(banner(el)!.textContent).toBe(
        "Someone else has taken over this order. Your last change was not saved.",
      );
    },
  );

  it("says the change was not saved when Alex's Send finds the draft taken over by Sam", async () => {
    const { el } = await mountApp();
    await openAs(el, ALEX, "Alex");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    const alexs = structuredClone(server.drafts[0]!);
    server.personId = SAM;
    server.personName = "Sam";
    server.takeOver("v1", alexs.id, alexs.revision);
    server.personId = ALEX;
    server.personName = "Alex";
    await browsing(el);
    press(el, "Flan");

    await act(el, "fire-all");

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toBe(
      "Sam has taken over this order. Your last change was not saved.",
    );
    await onOrder(el);
    expect(panelOf(el).heading).toBe("Taken over by Sam");
  });

  it("shows other people's drafts on a tablet's Order screen, and takes one over there", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      smallScreen: true,
    });
    savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");
    await flush(el);

    await onOrder(el);

    expect(panelOf(el).heading).toBe("Alex has an unsent order");
    await takeOver(el);

    expect(dialogOpen(el)).toBe(false);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(panels(el)).toEqual([]);
  });

  it("names the other drafts' dishes again when the table's menu is published anew", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const state = (versionId: string) => ({
        service: {
          open: true,
          zoneOpen: true,
          periodName: null,
          periodOccurrenceKey: null,
          keepOpen: null,
          closedZoneName: null,
        },
        menus: [{ menuId: "lunch", versionId, orderable: true, endedPeriodName: null }],
        unavailable: { products: [], optionLabels: [] },
      });
      const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
      savedBy(ALEX, "Alex", "offer-beer");
      await openAs(el, SAM, "Sam");
      await onOrder(el);
      expect(panelOf(el).lines).toEqual(["Beer"]);
      const v2 = zoneOffers("v2");
      api.listZoneOffers.mockResolvedValue({
        ...v2,
        offers: v2.offers.map((each) =>
          each.id === "offer-beer" ? { ...each, name: spanishBeer } : each,
        ),
      });
      api.menuState.mockResolvedValue(state("v2"));

      vi.advanceTimersByTime(15_000);
      await flush(el, 6);

      await onOrder(el);

      expect(panelOf(el).lines).toEqual([spanishBeer]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads the drafts again and says so, sending nothing more, when Alex changed the draft before Sam's take-over", async () => {
    const { el } = await mountApp();
    const alexs = savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");
    server.personId = ALEX;
    server.save("v1", {
      billId: "wo-4",
      draftId: alexs.id,
      revision: alexs.revision,
      lines: [line("offer-beer", "2")],
    });
    server.personId = SAM;
    const reads = api.listDrafts.mock.calls.length;

    await takeOver(el);

    expect(api.takeOverDraft).toHaveBeenCalledOnce();
    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(banner(el)!.textContent).toContain(t("table.take_over_changed"));
    expect(dialogOpen(el)).toBe(false);
    await onOrder(el);
    expect(panelOf(el)).toMatchObject({ heading: "Alex has an unsent order", lines: ["Beer × 2"] });
    expect(rows(el)).toEqual(["Beer ×2"]);
    expect(draft(el).editsLocked).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    expect(api.takeOverDraft).toHaveBeenCalledOnce();
    expect(api.saveDraft).not.toHaveBeenCalled();
  });
});
