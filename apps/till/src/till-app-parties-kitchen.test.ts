import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import { NFC_EQUIPMENT } from "../test/equipment-nfc.js";
import type { TillNoticeStrip } from "./widgets/notice-strip.js";
import { liveReadFixture } from "../test/live-connection.js";
import { openTestTable, waitForTableExit } from "../test/open-test-table.js";
import type { TillSentOrders } from "./widgets/sent-orders.js";
import { showView } from "./screens/till-table-order-screen.test-helpers.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { withCurrentKitchenStamps } from "../test/kitchen-stamps.js";
import { describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtRowActions } from "@waitron/ui";
import { type DraftServer } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { grossOf } from "@waitron/shared";
import { t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import { WorkingOrderStore } from "./state/working-order.js";
import type { PartyBill } from "./api/floor-api.js";
import type { CurrentOrders, OrderGroup, PrintProblem, TabLine } from "./api/kitchen-api.js";
import type { TillProduct } from "./api/menu-api.js";
import {
  table,
  seated,
  table4,
  table7,
  table9,
  tabBill,
  checkBill,
  tabLine,
  till,
  api,
  drafts,
  mountApp,
  flush,
  emit,
  lock,
  shell,
  tabGrid,
  floor,
  tableOrder,
  banner,
  toFloor,
  openPartyTable,
  held,
  onlyNewPartyBills,
  partyDraft,
  cancelAnswer,
  cancelLine,
  GIVE_UP_MS,
  untilUnconfirmed,
  phone,
  onTablet,
  embeddedOrderCard,
  floorThat,
} from "../test/party-app-fixture.js";

type SubmitArgs = Parameters<DraftServer["apply"]>;

/** A draft submission the server takes, answering `value` about the groups it placed. */
const answering = (value: object) =>
  vi.fn(async (...args: SubmitArgs) => ({ ...drafts.apply(...args), ...value }));

async function heldGroupsList(el: TillApp) {
  const order = tableOrder(el)!;
  await showView(order, "order", { ifShown: true });
  await flush(el);
  const panel = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  const groups = [...order.groups].sort((a, b) => a.position - b.position);
  expect(
    [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-held-group]")].map(
      (group) => group.dataset.heldGroup,
    ),
  ).toEqual(groups.filter((group) => group.state === "held").map((group) => group.id));
  const dish = (row: Element) =>
    row.querySelector(".row-name")!.textContent!.replace(/\s+/g, " ").trim();
  return groups.map((group) => {
    const held = panel.shadowRoot!.querySelector(`[data-held-group="${group.id}"]`);
    if (order.currentOrders !== null) expect(held !== null).toBe(group.state === "held");
    return {
      state: group.state,
      summary: group.summary,
      lines:
        held !== null
          ? [...held.querySelectorAll("[data-held-line], [data-companion]")].map(dish)
          : group.lineIds.map((id) => {
              const row = panel.shadowRoot!.querySelector(
                `[data-${group.state === "held" ? "held" : "fired"}-line="${id}"]`,
              );
              expect(row, `Sent dish ${id}`).not.toBeNull();
              return dish(row!);
            }),
    };
  });
}

describe("till-app: the order's groups", () => {
  const coffee: TillProduct = {
    id: "cafe",
    menuItemId: "menu-item-cafe",
    menuId: "cat-default",
    name: "Coffee",
    pricingUnit: "each",
    unitPrice: "1.50",
    category: null,
    allergens: null,
  };

  function groupOf(id: string, position: number, state: OrderGroup["state"]): OrderGroup {
    return {
      courseIds: [],
      id,
      position,
      displayNumber: position,
      numberPartyId: "v1",
      state,
      firedAt: state === "fired" ? "2026-09-27T10:00:00.000Z" : null,
      remindAt: null,
      lineIds: [],
      summary: "",
    };
  }

  /** The server's side of D19 for a fire: refused unless it carries the party's current revision,
   * which each fire moves on by one. */
  function chainedFire(start: number) {
    let current = start;
    return vi.fn(
      async (_partyId: string, _groupId: string, command: { expectedPartyRevision: number }) => {
        if (command.expectedPartyRevision !== current)
          throw { code: "party.out_of_date", partyId: "v1" };
        current += 1;
        return { revision: current };
      },
    );
  }

  const roundLines = [
    { menuItemId: "flan", quantity: "1" },
    { menuItemId: "pan", quantity: "2", courseId: "entrantes" },
  ];
  const roundDish = (menuItemId: string): TillProduct => ({
    id: menuItemId,
    menuItemId,
    menuId: "cat-default",
    name: menuItemId,
    pricingUnit: "each",
    unitPrice: "5.00",
    category: null,
    allergens: null,
  });

  /** Rings {@link roundLines} into the party's draft, as taps and a course pick would. */
  async function ringRound(el: TillApp, order: TillTableOrderScreen): Promise<void> {
    const draft = partyDraft(order);
    draft.addProduct(roundDish("flan"), "1");
    draft.addProduct(roundDish("pan"), "2");
    draft.setLineCourse(draft.lineCount - 1, "entrantes");
    await flush(el);
  }

  function roundDetail(
    order: TillTableOrderScreen,
    groups: { release: "fire" | "hold"; lineIndexes: number[] }[],
    count = roundLines.length,
  ) {
    const draft = partyDraft(order);
    return {
      lines: roundLines.slice(0, count),
      groups,
      store: draft,
      sent: draft.lines.slice(0, count),
    };
  }

  it("reads the party's groups with the order's lines and gives them to the screen", async () => {
    const groups = [groupOf("g1", 1, "held")];
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups, printProblems: [] }),
    });
    const order = await openPartyTable(el);
    expect(api.listGroups).toHaveBeenCalledWith("v1");
    expect(order.groups).toEqual(groups);
  });

  it("gives the party's groups to an order shown as a card too", async () => {
    const groups = [groupOf("g1", 1, "held")];
    const { el } = await mountApp({
      ...onTablet(),
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups, printProblems: [] }),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(embeddedOrderCard(el)!.groups).toEqual(groups);
  });

  it("sends a round to the party as its groups in one submission, with the revision the screen showed", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
    });
    const order = await openPartyTable(el);
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;

    await ringRound(el, order);
    emit(
      order,
      "submit-draft",
      roundDetail(order, [
        { release: "fire", lineIndexes: [1] },
        { release: "hold", lineIndexes: [0] },
      ]),
    );
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft).toHaveBeenCalledWith(
      "v1",
      "draft-1",
      {
        dining: "eat_in",
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
        draftRevision: 1,
        expectedEdit: { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
        groups: [
          { release: "fire", lineIds: [expect.any(String)] },
          { release: "hold", lineIds: [expect.any(String)] },
        ],
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(drafts.sentGroups(vi.mocked(api.submitDraft).mock.calls[0]![2])).toEqual([
      { release: "fire", lines: [roundLines[1]] },
      { release: "hold", lines: [roundLines[0]] },
    ]);
    expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
  });

  it("sends a round with the bill's own way, whatever the table's department says (A1522)", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
      getPartyBills: vi.fn().mockResolvedValue([{ ...tabBill, dining: "takeaway" }, checkBill]),
      zonePolicy: { dining: { policy: "eat_in", startsAs: "eat_in" } },
    });
    const order = await openPartyTable(el);

    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, [{ release: "fire", lineIndexes: [0] }]));
    await flush(el);

    expect(vi.mocked(api.submitDraft).mock.calls[0]![2].dining).toBe("takeaway");
  });

  it("sends each round under a submission id of its own", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
    });
    const order = await openPartyTable(el);
    const groups = [{ release: "fire" as const, lineIndexes: [0, 1] }];
    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, groups));
    await flush(el);
    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, groups));
    await flush(el);
    const [first, second] = vi
      .mocked(api.submitDraft)
      .mock.calls.map((call) => call[2].submissionId);
    expect(first).not.toBe(second);
  });

  it("says so when the floor cannot be read after a Change and a sent round reads the bills first", async () => {
    const { el } = await mountApp({
      updateOrderLine: vi.fn().mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } }),
      submitDraft: answering({ tabId: "wo-4", revision: 5, groups: [] }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    vi.mocked(api.getTablesState).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    let answerBills!: (bills: PartyBill[]) => void;
    vi.mocked(api.getPartyBills).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerBills = resolve;
        }),
    );
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Hamburguesa",
      patch: { extras: [{ listId: "toppings", picks: [{ productId: "cheese", quantity: 1 }] }] },
      revision: 0,
    });
    await flush(el);
    emit(tableOrder(el)!, "submit-draft", {
      ...roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0] }], 1),
      draft: { laterAddition: false },
    });
    await flush(el);
    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(tableOrder(el)).not.toBeNull();

    answerBills([tabBill, checkBill]);
    await flush(el);

    expect(banner(el)!.textContent).toContain(t("table.reread_failed"));
  });

  it("refuses this bill's round after a refresh shows it presented, without sending to another open bill", async () => {
    let finish!: (value: unknown) => void;
    const { el } = await mountApp({
      updateOrderLine: vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      ),
      submitDraft: answering({ tabId: "wo-4", revision: 6, groups: [] }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Wine",
      patch: { note: "note" },
      revision: 0,
    });
    await flush(el);
    vi.mocked(api.getTablesState).mockResolvedValue([seated({}, { revision: 5 }), table7, table9]);
    vi.mocked(api.getPartyBills).mockResolvedValue([{ ...tabBill, status: "placed" }, checkBill]);
    finish({ revision: 1, party: { id: "v1", revision: 4 } });
    await flush(el);
    expect(order.bills[0]!.status).toBe("placed");
    order.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!.click();
    await flush(el);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(order.orderId).toBe("wo-4");
    expect(partyDraft(order).lines.map((line) => [line.product.id, line.quantity])).toEqual([
      ["flan", "1"],
      ["pan", "2"],
    ]);
    expect(order.bills[1]!.workingOrderId).toBe("wo-check");
    expect(order.bills[1]!.status).toBe("open");
  });

  it("sends the revision the submission answered with on the party's next command", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]));
    await flush(el);

    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
      expectedPartyRevision: 4,
      otherPartyId: null,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
  });

  it("follows the round onto the party's next tab after its tab was paid", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-next", revision: 5, groups: [] }),
      getPartyBills: vi.fn(async () =>
        vi.mocked(api.submitDraft).mock.calls.length === 0
          ? [tabBill, checkBill]
          : [
              { ...tabBill, status: "settled", outstanding: "0.00" },
              checkBill,
              {
                ...tabBill,
                workingOrderId: "wo-next",
                billNumber: 3,
                total: "0.00",
                outstanding: "0.00",
              },
            ],
      ),
    });
    const order = await openPartyTable(el);
    const reads = vi.mocked(api.getTablesState).mock.calls.length;

    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, [{ release: "fire", lineIndexes: [0] }], 1));
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-next");
    expect(api.getTabLines).toHaveBeenLastCalledWith("wo-next");
    expect(api.getTablesState).toHaveBeenCalledTimes(reads + 1);
  });

  it("reloads the table and says so when another device changed the party first, keeping the round", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
    });
    const order = await openPartyTable(el);
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;
    const round = partyDraft(order);
    round.addProduct(coffee, "1");

    emit(order, "submit-draft", {
      lines: [{ menuItemId: "menu-item-cafe", quantity: "1" }],
      groups: [{ release: "fire", lineIndexes: [0] }],
      store: round,
      sent: round.lines,
    });
    await flush(el);

    expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
    expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
    expect(round.lineCount).toBe(1);
  });

  it("sends nothing, and says so, for an order with no party to put the round on", async () => {
    // As above: an order has no party only once its party has left the table.
    const reads = floorThat(
      [table4, table9],
      [table({ state: "open-tab", hasOpenTab: true }), table9],
    );
    const { el } = await mountApp({ getTablesState: reads.getTablesState });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    const detail = roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]);
    reads.other.acted = true;
    emit(order, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.party).toBeNull();
    emit(tableOrder(el)!, "submit-draft", detail);
    await flush(el);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it("takes the party's revision from the floor read after a round that got no answer", async () => {
    let landed = false;
    const { el } = await mountApp({
      getTablesState: vi.fn(async () => [
        landed ? seated({}, { revision: 4 }) : table4,
        table7,
        table9,
      ]),
      submitDraft: vi.fn(async () => {
        landed = true;
        throw new TypeError("offline");
      }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]));
    // The retries wait real time, which a loaded machine stretches past a fixed sleep; the poll
    // returns once the message shows.
    await expect
      .poll(() => banner(el)?.textContent ?? "", { timeout: 10_000 })
      .toContain(t("table.round_unconfirmed"));
    await flush(el);

    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
      expectedPartyRevision: 4,
      otherPartyId: null,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
  });

  it("keeps another party's revision when a round's answer arrives after the screen opened its table", async () => {
    let answer: (value: { tabId: string; revision: number; groups: [] }) => void = () => {};
    const { el } = await mountApp({
      submitDraft: vi.fn(
        (...args: SubmitArgs) =>
          new Promise((resolve) => {
            answer = (value) => resolve({ ...drafts.apply(...args), ...value });
          }),
      ),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]));
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-7");

    answer({ tabId: "wo-4", revision: 12, groups: [] });
    await flush(el);
    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(api.moveGuests).toHaveBeenCalledWith("v7", "t9", {
      expectedPartyRevision: 9,
      otherPartyId: null,
      expectedEdits: [{ billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null }],
    });
  });

  it("sends the party's draft from a bill split off Bill 1, naming no bill unless one is chosen", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
    });
    const order = await openPartyTable(el);
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    const onCheck = tableOrder(el)!;
    await ringRound(el, onCheck);

    emit(onCheck, "submit-draft", roundDetail(onCheck, [{ release: "fire", lineIndexes: [0, 1] }]));
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(vi.mocked(api.submitDraft).mock.calls[0]![2]).not.toHaveProperty("billId");
    expect(banner(el)).toBeNull();
  });

  it("sends an order to the bill the waiter chose", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-check", revision: 4, groups: [] }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);

    emit(order, "submit-draft", {
      ...roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]),
      billId: "wo-check",
    });
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledWith(
      "v1",
      expect.any(String),
      expect.objectContaining({ billId: "wo-check" }),
      { signal: expect.any(AbortSignal) },
    );
  });

  it("shows the chosen bill when a send to it got no answer", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);

    emit(order, "submit-draft", {
      ...roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]),
      billId: "wo-check",
    });
    // Two pauses between the three tries run on real time; wait for the message they end in.
    await vi.waitFor(
      () => expect(banner(el)?.textContent).toContain(t("table.round_unconfirmed")),
      {
        timeout: 4000,
        interval: 50,
      },
    );
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledTimes(3);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
    expect(tableOrder(el)!.orderId).toBe("wo-check");
  });

  it("keeps the party and the bill sent from on screen, not the older copy on the kept floor, when a send from another bill got no answer and the floor cannot be read", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openPartyTable(el);
    emit(order, "fire-group", { groupId: "g3" });
    await flush(el);
    expect(tableOrder(el)!.party?.revision).toBe(4);
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));
    await ringRound(el, tableOrder(el)!);

    emit(
      tableOrder(el)!,
      "submit-draft",
      roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0, 1] }]),
    );
    // Two pauses between the three tries run on real time; wait for the message they end in.
    await vi.waitFor(
      () => expect(banner(el)?.textContent).toContain(t("table.round_unconfirmed")),
      {
        timeout: 4000,
        interval: 50,
      },
    );
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledTimes(3);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(tableOrder(el)!.party).toEqual({ ...table4.party, revision: 4 });
    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
      expectedPartyRevision: 4,
      otherPartyId: null,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
      ],
    });
  });

  it("takes the party from the floor read after a send from another bill landed on Bill 1, when the floor has it at a later revision", async () => {
    let landed = false;
    const later = seated({}, { revision: 6, name: "Ana" });
    const { el } = await mountApp({
      getTablesState: vi.fn(async () => [landed ? later : table4, table7, table9]),
      submitDraft: vi.fn(async (...args: SubmitArgs) => {
        landed = true;
        return { ...drafts.apply(...args), tabId: "wo-4", revision: 4, groups: [] };
      }),
    });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await ringRound(el, tableOrder(el)!);

    emit(
      tableOrder(el)!,
      "submit-draft",
      roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0, 1] }]),
    );
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(tableOrder(el)!.party).toEqual(later.party);
  });

  it("shows a refusal of the chosen bill in its own words", async () => {
    const { el } = await mountApp({
      submitDraft: vi
        .fn()
        .mockRejectedValue({ code: "bill.presented", workingOrderId: "wo-check" }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);

    emit(order, "submit-draft", {
      ...roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]),
      billId: "wo-check",
    });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("bill.presented"));
  });

  it("shows a chosen bill merged away meanwhile in its own words", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "tab.not_open", tabId: "wo-check" }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);

    emit(order, "submit-draft", {
      ...roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]),
      billId: "wo-check",
    });
    await flush(el);

    const text = banner(el)!.textContent!;
    expect(text).toContain(codeMessage("tab.not_open"));
    expect(text).not.toContain(t("table.error"));
  });

  it("sends a round from a party just seated when the floor could not be read after seating", async () => {
    drafts.bills.add("wo-new");
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValueOnce([table4, table7, table9])
        .mockRejectedValue(new TypeError("Failed to fetch")),
      getPartyBills: onlyNewPartyBills(),
      submitDraft: answering({ tabId: "wo-new", revision: 1, groups: [] }),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-new");

    await ringRound(el, tableOrder(el)!);
    emit(
      tableOrder(el)!,
      "submit-draft",
      roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0, 1] }]),
    );
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledWith(
      "v-new",
      expect.any(String),
      expect.objectContaining({ expectedPartyRevision: 0 }),
      expect.anything(),
    );
    expect(banner(el)).toBeNull();
  });

  it("keeps the higher revision when two answers about the party arrive out of order", async () => {
    const answers: ((value: object) => void)[] = [];
    const later = () =>
      new Promise((resolve) => {
        answers.push(resolve);
      });
    const { el } = await mountApp({ cancelItem: vi.fn(later), updateOrderLine: vi.fn(later) });
    const order = await openPartyTable(el);
    await cancelLine(el, order);
    emit(order, "change-line", {
      lineNo: 2,
      lineName: "Wine",
      patch: { note: "no ice" },
      revision: 0,
    });
    await flush(el);
    expect(answers).toHaveLength(2);

    answers[1]!({ revision: 1, party: { id: "v1", revision: 5 } });
    await flush(el);
    answers[0]!(cancelAnswer({ id: "v1", revision: 4 }));
    await flush(el);

    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
      expectedPartyRevision: 5,
      otherPartyId: null,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
  });

  describe("editing held groups", () => {
    const at = "2026-09-27T10:00:00.000Z";
    function dish(
      id: string,
      lineNo: number,
      name: string,
      quantity: string,
      groupId: string,
      fired = false,
    ): TabLine {
      return {
        ...tabLine,
        id,
        lineNo,
        name,
        productId: id,
        quantity,
        unitPrecision: 0,
        groupId,
        state: "queued",
        sentAt: fired ? at : null,
        firedAt: fired ? at : null,
      };
    }

    /** The server's side of the held groups: every command is refused unless it carries the party's
     * current revision, which it moves on by one; a group that has fired refuses `group.not_held`, and
     * a group whose last line moved out is removed. Beer has fired; Croquettes, Steak ×`steaks` with
     * Fish, and Flan are held groups 2, 3 and 4. */
    function editServer(steaks = "2.000") {
      let revision = 3;
      let lineNos = 5;
      const lines = [
        dish("line-beer", 1, "Beer", "1.000", "g1", true),
        dish("line-croq", 2, "Croquettes", "1.000", "g2"),
        dish("line-steak", 3, "Steak", steaks, "g3"),
        dish("line-fish", 4, "Fish", "1.000", "g3"),
        dish("line-flan", 5, "Flan", "1.000", "g4"),
      ];
      const groups: Pick<
        OrderGroup,
        "id" | "position" | "displayNumber" | "numberPartyId" | "state"
      >[] = [
        { id: "g1", position: 1, displayNumber: 1, numberPartyId: "v1", state: "fired" },
        { id: "g2", position: 2, displayNumber: 2, numberPartyId: "v1", state: "held" },
        { id: "g3", position: 3, displayNumber: 3, numberPartyId: "v1", state: "held" },
        { id: "g4", position: 4, displayNumber: 4, numberPartyId: "v1", state: "held" },
      ];
      const listed = (): OrderGroup[] =>
        groups
          .filter((group) => lines.some((line) => line.groupId === group.id))
          .sort((a, b) => a.position - b.position)
          .map((group) => {
            const own = lines.filter((line) => line.groupId === group.id);
            return {
              ...group,
              firedAt: group.state === "fired" ? at : null,
              remindAt: null,
              lineIds: own.map((line) => line.id),
              courseIds: [],
              summary: own.map((line) => `${Number(line.quantity)} × ${line.name}`).join(", "),
            };
          });
      const check = (command: { expectedPartyRevision: number }) => {
        if (command.expectedPartyRevision !== revision)
          throw { code: "party.out_of_date", partyId: "v1" };
      };
      const held = (id: string) => {
        const group = groups.find((each) => each.id === id)!;
        if (group.state !== "held") throw { code: "group.not_held" };
        return group;
      };
      return {
        lines,
        groups,
        getTablesState: vi.fn(async () => [seated({}, { revision }), table7, table9]),
        getTabLines: vi.fn(async () => ({
          lines: lines.map((line) => ({ ...line })),
          revision: 0,
        })),
        listGroups: vi.fn(async () => ({ revision, groups: listed(), printProblems: [] })),
        readCurrentOrders: vi.fn(async (): Promise<CurrentOrders> => ({
          revision,
          hasGroups: listed().length > 0,
          nextDisplayNumber: Math.max(0, ...groups.map((group) => group.displayNumber)) + 1,
          retainedCourses: [],
          reminder: null,
          ungrouped: [],
          groups: listed().map((group) => ({
            ...group,
            sentAt: at,
            sentBy: "Ana",
            rows: lines
              .filter((line) => line.groupId === group.id)
              .map((line) => ({
                billStatus: "open",
                netAmount: grossOf(line.unitPriceGross, line.quantity),
                readyAt: null,
                requestedAt: group.state === "fired" ? line.firedAt : null,
                firedAt: line.firedAt,
                lineId: line.id,
                workingOrderId: "wo-4",
                lineNo: line.lineNo,
                courseId: line.courseId,
                name: line.name!,
                quantity: line.quantity,
                unitPrecision: line.unitPrecision!,
                servedQuantity: "0.000",
                servedAt: line.servedAt,
                released: group.state === "fired",
                kitchen:
                  line.state === null
                    ? null
                    : withCurrentKitchenStamps({
                        stationId: line.stationId,
                        movable: line.movable,
                        state: line.state,
                        firedAt: line.firedAt,
                      }),
                note: line.note,
                extras: [],
              })),
          })),
        })),
        fireGroup: vi.fn(
          async (_partyId: string, groupId: string, command: { expectedPartyRevision: number }) => {
            check(command);
            held(groupId).state = "fired";
            return { revision: ++revision };
          },
        ),
        reorderGroups: vi.fn(
          async (_partyId: string, ids: string[], command: { expectedPartyRevision: number }) => {
            check(command);
            const positions = ids.map((id) => held(id).position).sort((a, b) => a - b);
            ids.forEach((id, index) => (held(id).position = positions[index]!));
            return { revision: ++revision };
          },
        ),
        splitHeldLineIntoUnits: vi.fn(
          async (
            _partyId: string,
            lineId: string,
            command: { submissionId: string; expectedPartyRevision: number },
          ) => {
            check(command);
            const line = lines.find((each) => each.id === lineId)!;
            held(line.groupId!);
            const count = Number(line.quantity);
            line.quantity = "1.000";
            for (let unit = 1; unit < count; unit += 1) {
              lines.splice(lines.indexOf(line) + 1, 0, {
                ...line,
                id: `line-${++lineNos}`,
                lineNo: lineNos,
              });
            }
            return { revision: ++revision };
          },
        ),
        moveLinesToGroup: vi.fn(
          async (
            _partyId: string,
            moves: { lineId: string; quantity: string }[],
            target: { groupId: string } | "new",
            command: { submissionId: string; expectedPartyRevision: number },
          ) => {
            check(command);
            let targetId: string;
            if (target === "new") {
              targetId = `g${groups.length + 1}`;
              groups.push({
                id: targetId,
                position: groups.length + 1,
                displayNumber: groups.length + 1,
                numberPartyId: "v1",
                state: "held",
              });
            } else targetId = held(target.groupId).id;
            for (const { lineId, quantity } of moves) {
              const line = lines.find((each) => each.id === lineId)!;
              held(line.groupId!);
              if (Number(quantity) === Number(line.quantity)) {
                line.groupId = targetId;
                continue;
              }
              line.quantity = (Number(line.quantity) - Number(quantity)).toFixed(3);
              const part = {
                ...line,
                id: `line-${++lineNos}`,
                lineNo: lineNos,
                quantity: Number(quantity).toFixed(3),
                groupId: targetId,
              };
              lines.splice(lines.indexOf(line) + 1, 0, part);
            }
            return { revision: ++revision };
          },
        ),
      };
    }

    async function openGroups(el: TillApp): Promise<TillTableOrderScreen> {
      return openPartyTable(el);
    }

    async function press(el: TillApp, selector: string): Promise<void> {
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
      await flush(el);
    }

    async function openSent(el: TillApp) {
      const order = tableOrder(el)!;
      await showView(order, "order", { ifShown: true });
      await flush(el);
      const panel = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
      await panel.updateComplete;
      return panel;
    }

    async function fireFromSent(el: TillApp, id: string) {
      const panel = await openSent(el);
      await userEvent.click(
        panel.shadowRoot!.querySelector<HTMLElement>(`[data-group-fire="${id}"]`)!,
      );
      await flush(el);
    }

    async function groupMenu(el: TillApp, id: string) {
      const panel = await openSent(el);
      const more = panel.shadowRoot!.querySelector<WtRowActions>(`[data-group-more="${id}"]`)!;
      await more.updateComplete;
      await userEvent.click(more.shadowRoot!.querySelector<HTMLButtonElement>("button")!);
      return more;
    }

    async function reorderFromSent(el: TillApp, id: string, direction: "earlier" | "later") {
      const more = await groupMenu(el, id);
      await userEvent.click(more.querySelector<HTMLElement>(`[data-group-${direction}]`)!);
      await flush(el);
    }

    async function requestHeldMove(
      el: TillApp,
      lineId: string,
      quantity: string,
      target: { groupId: string } | "new",
    ) {
      const screen = tableOrder(el)!;
      emit(screen, "move-group-line", {
        lineId,
        quantity,
        target,
        expectedEdits: screen.billEdit === null ? null : [{ ...screen.billEdit }],
      });
      await flush(el);
    }
    function requestHeldSplit(el: TillApp, quantity: string) {
      emit(tableOrder(el)!, "split-group-line", {
        lineId: "line-steak",
        groupId: "g3",
        quantity,
      });
    }

    const command = (revision: number) => ({
      submissionId: expect.any(String),
      expectedPartyRevision: revision,
    });

    it("fires a held group once the waiter confirms, then reads the order again and carries its revision on", async () => {
      const server = editServer();
      const { el } = await mountApp(server);
      await openGroups(el);
      const lineReads = server.getTabLines.mock.calls.length;
      const groupReads = server.listGroups.mock.calls.length;

      await fireFromSent(el, "g3");
      expect(server.fireGroup).not.toHaveBeenCalled();
      await press(el, "[data-fire-confirm]");

      expect(server.fireGroup.mock.calls).toEqual([
        ["v1", "g3", command(3), { signal: expect.any(AbortSignal) }],
      ]);
      expect(server.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
      expect(server.listGroups).toHaveBeenCalledTimes(groupReads + 1);
      expect((await heldGroupsList(el)).map((group) => group.state)).toEqual([
        "fired",
        "held",
        "fired",
        "held",
      ]);
      expect(banner(el)).toBeNull();

      emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
      await flush(el);
      expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
        expectedPartyRevision: 4,
        otherPartyId: null,
        expectedEdits: [
          { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      });
    });

    it("moves a held group down by sending the whole held order, then shows the order the server kept", async () => {
      const server = editServer();
      const { el } = await mountApp(server);
      await openGroups(el);

      await reorderFromSent(el, "g2", "later");

      expect(server.reorderGroups.mock.calls).toEqual([["v1", ["g3", "g2", "g4"], command(3)]]);
      expect((await heldGroupsList(el)).map((group) => group.summary)).toEqual([
        "1 × Beer",
        "2 × Steak, 1 × Fish",
        "1 × Croquettes",
        "1 × Flan",
      ]);
    });

    it("the retained move command moves a whole line to another held group", async () => {
      const server = editServer();
      const { el } = await mountApp(server);
      await openGroups(el);

      await requestHeldMove(el, "line-flan", "1.000", { groupId: "g2" });

      expect(server.moveLinesToGroup.mock.calls).toEqual([
        [
          "v1",
          [{ lineId: "line-flan", quantity: "1.000" }],
          { groupId: "g2" },
          {
            ...command(3),
            expectedEdits: [
              { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            ],
          },
        ],
      ]);
      expect((await heldGroupsList(el)).map((group) => group.lines)).toEqual([
        ["Beer"],
        ["Croquettes", "Flan"],
        ["Steak × 2", "Fish"],
      ]);
    });

    it("the retained move command moves a whole line into a new held group at the end", async () => {
      const server = editServer();
      const { el } = await mountApp(server);
      await openGroups(el);

      await requestHeldMove(el, "line-fish", "1.000", "new");

      expect(server.moveLinesToGroup.mock.calls).toEqual([
        [
          "v1",
          [{ lineId: "line-fish", quantity: "1.000" }],
          "new",
          {
            ...command(3),
            expectedEdits: [
              { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            ],
          },
        ],
      ]);
      expect((await heldGroupsList(el)).map((group) => group.lines)).toEqual([
        ["Beer"],
        ["Croquettes"],
        ["Steak × 2"],
        ["Flan"],
        ["Fish"],
      ]);
    });

    it.each([2, 3, 4])(
      "the retained split command splits Steak ×%s once and keeps the resulting rows separate",
      async (quantity) => {
        const server = editServer(`${quantity}.000`);
        const { el } = await mountApp(server);
        await openGroups(el);
        requestHeldSplit(el, `${quantity}.000`);
        await flush(el);
        expect(server.splitHeldLineIntoUnits.mock.calls).toEqual([
          [
            "v1",
            "line-steak",
            {
              ...command(3),
              expectedEdit: {
                billId: "wo-4",
                editorVersion: 0,
                draftId: null,
                draftRevision: null,
              },
            },
          ],
        ]);
        expect(server.moveLinesToGroup).not.toHaveBeenCalled();
        expect((await heldGroupsList(el))[2]!.lines).toEqual([
          ...Array<string>(quantity).fill("Steak"),
          "Fish",
        ]);
        expect(tableOrder(el)!.shadowRoot!.querySelector("[data-split-group-line]")).toBeNull();
        expect(banner(el)).toBeNull();
        await reorderFromSent(el, "g3", "earlier");
        expect((await heldGroupsList(el))[1]!.lines).toEqual([
          ...Array<string>(quantity).fill("Steak"),
          "Fish",
        ]);
        emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
        await flush(el);
        expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
          expectedPartyRevision: 5,
          otherPartyId: null,
          expectedEdits: [
            { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        });
      },
    );

    it("a refused split keeps the whole line, reads the order again, says so and sends no more", async () => {
      const server = editServer("4.000");
      const split = server.splitHeldLineIntoUnits;
      split.mockRejectedValueOnce({ code: "group.not_held" });
      const { el } = await mountApp(server);
      await openGroups(el);
      const lineReads = server.getTabLines.mock.calls.length;
      requestHeldSplit(el, "4.000");
      await flush(el);
      expect(split.mock.calls).toEqual([
        [
          "v1",
          "line-steak",
          {
            ...command(3),
            expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          },
        ],
      ]);
      expect(server.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
      expect((await heldGroupsList(el))[2]!.lines).toEqual(["Steak × 4", "Fish"]);
      expect(banner(el)!.textContent).toContain(codeMessage("group.not_held"));
    });

    it("a group another device already fired: reads the order and its groups again, then says so", async () => {
      const server = editServer();
      server.fireGroup.mockRejectedValueOnce({ code: "group.not_held" });
      const { el } = await mountApp(server);
      await openGroups(el);
      const lineReads = server.getTabLines.mock.calls.length;
      const groupReads = server.listGroups.mock.calls.length;

      await fireFromSent(el, "g3");
      await press(el, "[data-fire-confirm]");

      expect(server.fireGroup).toHaveBeenCalledOnce();
      expect(server.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
      expect(server.listGroups).toHaveBeenCalledTimes(groupReads + 1);
      expect(banner(el)!.textContent).toContain(codeMessage("group.not_held"));
      expect(codeMessage("group.not_held")).not.toMatch(/reload the table and try again/i);
    });

    it("takes the party's revision from the floor read after a fire that got no answer", async () => {
      let landed = false;
      const { el } = await mountApp({
        ...editServer(),
        getTablesState: vi.fn(async () => [
          landed ? seated({}, { revision: 4 }) : table4,
          table7,
          table9,
        ]),
        fireGroup: vi.fn(async () => {
          landed = true;
          throw new TypeError("offline");
        }),
      });
      const order = await openPartyTable(el);

      emit(order, "fire-group", { groupId: "g3" });
      await flush(el);
      await vi.waitFor(() => expect(banner(el)?.textContent).toContain(t("table.error")), {
        timeout: 5000,
      });
      emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
      await flush(el);

      expect(api.fireGroup).toHaveBeenCalledTimes(3);
      expect(vi.mocked(api.fireGroup).mock.calls[1]).toEqual(
        vi.mocked(api.fireGroup).mock.calls[0],
      );
      expect(vi.mocked(api.fireGroup).mock.calls[2]).toEqual(
        vi.mocked(api.fireGroup).mock.calls[0],
      );
      expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
        expectedPartyRevision: 4,
        otherPartyId: null,
        expectedEdits: [
          { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      });
    });

    it("a split whose reply is lost reads the whole result and carries the server's revision", async () => {
      const server = editServer("4.000");
      const split = server.splitHeldLineIntoUnits;
      const landed = split.getMockImplementation()!;
      split.mockImplementationOnce(async (...args) => {
        await landed(...args);
        throw new TypeError("offline");
      });
      const { el } = await mountApp(server);
      await openGroups(el);
      const floorReads = server.getTablesState.mock.calls.length;
      requestHeldSplit(el, "4.000");
      await flush(el);
      expect(split.mock.calls).toEqual([
        [
          "v1",
          "line-steak",
          {
            ...command(3),
            expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          },
        ],
      ]);
      expect(server.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
      expect(banner(el)!.textContent).toContain(t("table.error"));
      expect((await heldGroupsList(el))[2]!.lines).toEqual([
        "Steak",
        "Steak",
        "Steak",
        "Steak",
        "Fish",
      ]);
      emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
      await flush(el);
      expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
        expectedPartyRevision: 4,
        otherPartyId: null,
        expectedEdits: [
          { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      });
    });

    it("a stale split leaves the whole line, reloads the table, says so and never sends again", async () => {
      const server = editServer("4.000");
      const split = server.splitHeldLineIntoUnits;
      split.mockRejectedValueOnce({ code: "party.out_of_date", partyId: "v1" });
      const { el } = await mountApp(server);
      await openGroups(el);
      const floorReads = server.getTablesState.mock.calls.length;
      const lineReads = server.getTabLines.mock.calls.length;
      requestHeldSplit(el, "4.000");
      await flush(el);
      expect(split.mock.calls).toEqual([
        [
          "v1",
          "line-steak",
          {
            ...command(3),
            expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          },
        ],
      ]);
      expect(server.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
      expect(server.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
      expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
      expect((await heldGroupsList(el))[2]!.lines).toEqual(["Steak × 4", "Fish"]);
    });

    it("two presses of Move earlier in one turn move the group once, and show no message", async () => {
      const server = editServer();
      const { el } = await mountApp(server);
      await openGroups(el);
      const more = await groupMenu(el, "g4");
      const up = more.querySelector<HTMLElement>("[data-group-earlier]")!;

      up.click();
      up.click();
      await flush(el);

      expect(server.reorderGroups.mock.calls).toEqual([["v1", ["g2", "g4", "g3"], command(3)]]);
      expect(banner(el)).toBeNull();
      expect((await heldGroupsList(el)).map((group) => group.summary)).toEqual([
        "1 × Beer",
        "1 × Croquettes",
        "1 × Flan",
        "2 × Steak, 1 × Fish",
      ]);
    });

    it("keeps a late Reorder refusal off the next table's order", async () => {
      const { call: reorderGroups, answer } = held();
      const { el } = await mountApp({ ...editServer(), reorderGroups });
      const order = await openGroups(el);
      await reorderFromSent(el, "g4", "earlier");
      expect(reorderGroups).toHaveBeenCalledExactlyOnceWith("v1", ["g2", "g4", "g3"], command(3));

      emit(order, "back-to-floor");
      await waitForTableExit(el);
      openTestTable(el, "t7");
      await expect.poll(() => tableOrder(el)?.party?.id).toBe("v7");
      expect(tableOrder(el)!.groupCommandBusy).toBe(true);

      answer.refuse({ code: "group.not_held" });
      await expect.poll(() => tableOrder(el)?.groupCommandBusy).toBe(false);

      expect(tableOrder(el)!.party?.id).toBe("v7");
      expect(banner(el)?.textContent).toBeUndefined();
    });

    it.each(["switching bills", "reopening the table"])(
      "refreshes the party's reordered groups after %s",
      async (action) => {
        const server = editServer();
        const pending = held();
        const reorder = server.reorderGroups.getMockImplementation()!;
        server.reorderGroups.mockImplementationOnce(async (...args) => {
          await pending.call();
          return reorder(...args);
        });
        const { el } = await mountApp(server);
        const order = await openGroups(el);
        await reorderFromSent(el, "g4", "earlier");
        expect(pending.call).toHaveBeenCalledOnce();

        const billId = action === "switching bills" ? "wo-check" : "wo-4";
        if (action === "switching bills") {
          await switchToBill(order, billId);
        } else {
          emit(order, "back-to-floor");
          await waitForTableExit(el);
          openTestTable(el);
        }
        await expect.poll(() => tableOrder(el)?.orderId).toBe(billId);
        await expect
          .poll(() => tableOrder(el)?.groups.map((group) => group.id))
          .toEqual(["g1", "g2", "g3", "g4"]);
        pending.answer.settle(undefined);
        await expect.poll(() => tableOrder(el)?.groupCommandBusy).toBe(false);

        expect(tableOrder(el)!.orderId).toBe(billId);
        expect(tableOrder(el)!.groups.map((group) => group.id)).toEqual(["g1", "g2", "g4", "g3"]);
      },
    );

    it("shows a late Reorder refusal after reopening its own table", async () => {
      const { call: reorderGroups, answer } = held();
      const { el } = await mountApp({ ...editServer(), reorderGroups });
      const order = await openGroups(el);
      await reorderFromSent(el, "g4", "earlier");
      expect(reorderGroups).toHaveBeenCalledOnce();

      emit(order, "back-to-floor");
      await waitForTableExit(el);
      openTestTable(el);
      await expect.poll(() => tableOrder(el)?.party?.id).toBe("v1");
      expect(tableOrder(el)!.groupCommandBusy).toBe(true);

      answer.refuse({ code: "group.not_held" });
      await expect.poll(() => tableOrder(el)?.groupCommandBusy).toBe(false);

      expect(banner(el)?.textContent ?? "").toContain(codeMessage("group.not_held"));
    });

    it("two retained split commands in one turn split the line once, and show no message", async () => {
      const server = editServer("3.000");
      const { el } = await mountApp(server);
      await openGroups(el);
      requestHeldSplit(el, "3.000");
      requestHeldSplit(el, "3.000");
      await flush(el);

      expect(server.splitHeldLineIntoUnits.mock.calls).toEqual([
        [
          "v1",
          "line-steak",
          {
            ...command(3),
            expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          },
        ],
      ]);
      expect(banner(el)).toBeNull();
      expect((await heldGroupsList(el))[2]!.lines).toEqual(["Steak", "Steak", "Steak", "Fish"]);
    });

    const handheldOrder = (el: TillApp) =>
      tabGrid(el)?.shadowRoot?.querySelector<TillTableOrderScreen>("till-table-order-screen") ??
      null;

    it.each([
      [
        "the till's table screen",
        {},
        async (el: TillApp) => (await openGroups(el), tableOrder(el)!),
      ],
      [
        "a handheld's order card",
        {
          smallScreen: true,
          getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phone }),
          getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        },
        async (el: TillApp) => {
          await flush(el);
          emit(lock(el), "logged-in", {
            personId: "p1",
            displayName: "Ana",
            permissions: [],
          });
          await flush(el);
          emit(shell(el), "open-table", { tableId: "t4", seated: true });
          await flush(el);
          return handheldOrder(el)!;
        },
      ],
    ] as const)(
      "%s disables the group controls while a group command waits for its answer",
      async (_mount, over, open) => {
        const server = editServer();
        let answer!: () => void;
        const reorder = server.reorderGroups.getMockImplementation()!;
        server.reorderGroups.mockImplementationOnce(async (...args) => {
          await new Promise<void>((resolve) => (answer = resolve));
          return reorder(...args);
        });
        const { el } = await mountApp({ ...server, ...over });
        const order = await open(el);
        await groupMenu(el, "g4");
        const disabled = () => {
          const panel = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
          return [
            panel.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
              '[data-group-more="g4"] [data-group-earlier]',
            )!.disabled,
            panel.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
              '[data-group-fire="g4"]',
            )!.disabled,
            panel.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
              'li:has([data-sent-row="line-flan"]) [data-sent-dish-sheet]',
            )!.disabled,
          ];
        };
        expect(disabled()).toEqual([false, false, false]);

        const more = await groupMenu(el, "g2");
        await userEvent.click(more.querySelector<HTMLElement>("[data-group-later]")!);
        await flush(el);
        expect(disabled()).toEqual([true, true, true]);

        answer();
        await flush(el);
        expect(server.reorderGroups).toHaveBeenCalledOnce();
        expect(disabled()).toEqual([false, false, false]);
      },
    );

    const commands = [
      ["fire-group", { groupId: "g3" }, "fireGroup"],
      ["reorder-groups", { heldGroupIds: ["g3", "g2", "g4"] }, "reorderGroups"],
      [
        "move-group-line",
        {
          lineId: "line-flan",
          quantity: "1.000",
          target: { groupId: "g2" },
          expectedEdits: [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }],
        },
        "moveLinesToGroup",
      ],
      [
        "split-group-line",
        { lineId: "line-steak", groupId: "g3", quantity: "2.000" },
        "splitHeldLineIntoUnits",
      ],
    ] as const;

    it.each(commands)(
      "%s refused because another device changed the party reloads the table, says so and never sends again",
      async (type, detail, method) => {
        const refused = vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" });
        const { el } = await mountApp({ ...editServer(), [method]: refused });
        const order = await openPartyTable(el);
        const lineReads = vi.mocked(api.getTabLines).mock.calls.length;
        const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

        emit(order, type, detail);
        await flush(el);

        expect(refused).toHaveBeenCalledOnce();
        expect(refused.mock.calls[0]!.at(type === "fire-group" ? -2 : -1)).toEqual(
          type === "split-group-line"
            ? {
                ...command(3),
                expectedEdit: {
                  billId: "wo-4",
                  editorVersion: 0,
                  draftId: null,
                  draftRevision: null,
                },
              }
            : type === "move-group-line"
              ? {
                  ...command(3),
                  expectedEdits: [
                    { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
                  ],
                }
              : command(3),
        );
        expect(api.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
        expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
        expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
      },
    );

    it.each(commands)(
      "%s sends nothing, says so and reads the groups again while they could not be read",
      async (type, detail, method) => {
        const listGroups = vi.fn().mockRejectedValue(new TypeError("offline"));
        const { el } = await mountApp({ ...editServer(), listGroups });
        const order = await openPartyTable(el);
        const groupReads = listGroups.mock.calls.length;

        emit(order, type, detail);
        await flush(el);

        expect(
          (api as unknown as Record<string, ReturnType<typeof vi.fn>>)[method],
        ).not.toHaveBeenCalled();
        expect(banner(el)!.textContent).toContain(t("table.error"));
        expect(listGroups).toHaveBeenCalledTimes(groupReads + 1);
      },
    );

    it.each(commands)(
      "%s sends nothing, and says so, for an order with no party",
      async (type, detail, method) => {
        const { el } = await mountApp({
          ...editServer(),
          getTablesState: vi.fn().mockResolvedValue([seated({ party: null }), table7, table9]),
        });
        const order = await openPartyTable(el);

        emit(order, type, detail);
        await flush(el);

        expect(
          (api as unknown as Record<string, ReturnType<typeof vi.fn>>)[method],
        ).not.toHaveBeenCalled();
        expect(banner(el)!.textContent).toContain(t("table.error"));
      },
    );

    it("reads the groups again after refusing a fire, so pressing Fire again fires the group", async () => {
      const server = editServer();
      const listGroups = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("offline"))
        .mockImplementation(server.listGroups);
      const { el } = await mountApp({ ...server, listGroups });
      const order = await openPartyTable(el);
      emit(order, "fire-group", { groupId: "g3" });
      await flush(el);
      expect(server.fireGroup).not.toHaveBeenCalled();

      emit(tableOrder(el)!, "fire-group", { groupId: "g3" });
      await flush(el);

      expect(server.fireGroup.mock.calls).toEqual([
        ["v1", "g3", command(3), { signal: expect.any(AbortSignal) }],
      ]);
      expect(banner(el)).toBeNull();
    });

    it("a draft refused joining a held group another device fired reads the groups again, then says so", async () => {
      const { el } = await mountApp({
        ...editServer(),
        submitDraft: vi.fn().mockRejectedValue({ code: "group.not_held" }),
      });
      const order = await openPartyTable(el);
      const groupReads = vi.mocked(api.listGroups).mock.calls.length;
      const round = partyDraft(order);
      round.addProduct(coffee, "1");

      emit(order, "submit-draft", {
        lines: [{ menuItemId: "menu-item-cafe", quantity: "1" }],
        groups: [{ release: "hold", lineIndexes: [0] }],
        joinGroupId: "g2",
        store: round,
        sent: round.lines,
      });
      await flush(el);

      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(api.listGroups).toHaveBeenCalledTimes(groupReads + 1);
      expect(banner(el)!.textContent).toContain(codeMessage("group.not_held"));
      expect(round.lineCount).toBe(1);
    });

    const withGroups = (over: Record<string, unknown> = {}) => ({
      ...editServer(),
      fireGroup: chainedFire(3),
      sendLines: vi.fn().mockResolvedValue(undefined),
      ...over,
    });

    describe("after a void or a change, which move the party on", () => {
      /** The server's side of D19 for a submission: refused unless it carries `current`. */
      const submitAt = (current: number) =>
        vi.fn(async (...args: SubmitArgs) => {
          if (args[2].expectedPartyRevision !== current)
            throw { code: "party.out_of_date", partyId: "v1" };
          return { ...drafts.apply(...args), tabId: "wo-4", revision: current + 1, groups: [] };
        });

      it("a round sent after a void carries the revision the void answered", async () => {
        const { el } = await mountApp(
          withGroups({
            cancelItem: vi.fn().mockResolvedValue(cancelAnswer({ id: "v1", revision: 4 })),
            submitDraft: submitAt(4),
          }),
        );
        const order = await openPartyTable(el);

        await cancelLine(el, order);
        await ringRound(el, tableOrder(el)!);
        emit(
          tableOrder(el)!,
          "submit-draft",
          roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0, 1] }]),
        );
        await flush(el);

        expect(api.cancelItem).toHaveBeenCalledWith(
          "v1",
          "line-beer",
          expect.objectContaining({ outcome: "remove_charge" }),
          expect.anything(),
        );
        expect(vi.mocked(api.submitDraft).mock.calls[0]![2].expectedPartyRevision).toBe(4);
        expect(banner(el)).toBeNull();
      });

      it("a Fire after a saved change carries the revision the change answered", async () => {
        const { el } = await mountApp(
          withGroups({
            updateOrderLine: vi
              .fn()
              .mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } }),
            fireGroup: chainedFire(4),
          }),
        );
        const order = await openPartyTable(el);

        emit(order, "change-line", {
          lineNo: 3,
          lineName: "Wine",
          patch: { note: "no ice" },
          revision: 0,
        });
        await flush(el);
        emit(tableOrder(el)!, "fire-group", { groupId: "g3" });
        await flush(el);

        expect(vi.mocked(api.fireGroup).mock.calls).toEqual([
          [
            "v1",
            "g3",
            { submissionId: expect.any(String), expectedPartyRevision: 4 },
            { signal: expect.any(AbortSignal) },
          ],
        ]);
        expect(banner(el)).toBeNull();
      });

      /** The floor reads the party at revision 3 until `landed`, and at 4 after. */
      function floorMovedBy(request: string) {
        let landed = false;
        return {
          getTablesState: vi.fn(async () => [
            landed ? seated({}, { revision: 4 }) : table4,
            table7,
            table9,
          ]),
          [request]: vi.fn(async () => {
            landed = true;
            throw new TypeError("offline");
          }),
        };
      }

      it(
        "a round sent after a void that got no answer carries the floor's revision",
        { timeout: 2 * GIVE_UP_MS },
        async () => {
          const { el } = await mountApp(
            withGroups({ ...floorMovedBy("cancelItem"), submitDraft: submitAt(4) }),
          );
          const order = await openPartyTable(el);

          await cancelLine(el, order);
          await untilUnconfirmed(el);
          await flush(el);
          await ringRound(el, tableOrder(el)!);
          emit(
            tableOrder(el)!,
            "submit-draft",
            roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0, 1] }]),
          );
          await flush(el);

          expect(vi.mocked(api.submitDraft).mock.calls[0]![2].expectedPartyRevision).toBe(4);
          expect(banner(el)).toBeNull();
        },
      );

      it("a move after a line change that got no answer carries the floor's revision", async () => {
        const { el } = await mountApp(withGroups(floorMovedBy("updateOrderLine")));
        const order = await openPartyTable(el);

        emit(order, "change-line", {
          lineNo: 3,
          lineName: "Wine",
          patch: { note: "no ice" },
          revision: 0,
        });
        await flush(el);
        emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
        await flush(el);

        expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
          expectedPartyRevision: 4,
          otherPartyId: null,
          expectedEdits: [
            { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        });
      });

      /** The floor lists the party at revision 3, and cannot be read once `request` has been
       * answered once: its second call gets no answer and takes the floor offline with it. */
      function offlineAfterOneAnswer(
        request: string,
        answer: object,
        take: (...args: SubmitArgs) => object = () => ({}),
      ) {
        let offline = false;
        return {
          getTablesState: vi.fn(async () => {
            if (offline) throw new TypeError("offline");
            return [table4, table7, table9];
          }),
          [request]: vi
            .fn()
            .mockImplementationOnce(async (...args: SubmitArgs) => ({
              ...take(...args),
              ...answer,
            }))
            .mockImplementation(async () => {
              offline = true;
              throw new TypeError("offline");
            }),
        };
      }

      it(
        "a void that got no answer, with the floor unread, keeps the revision an earlier void answered",
        { timeout: 2 * GIVE_UP_MS },
        async () => {
          const { el } = await mountApp(
            withGroups(
              offlineAfterOneAnswer("cancelItem", cancelAnswer({ id: "v1", revision: 4 })),
            ),
          );
          const order = await openPartyTable(el);

          await cancelLine(el, order);
          await cancelLine(el, tableOrder(el)!, tableOrder(el)!.lines[1]!.id);
          await untilUnconfirmed(el);
          await flush(el);
          emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
          await flush(el);

          // A resend after no answer keeps its cancel's submission id, so two ids are two cancels.
          const cancels = vi
            .mocked(api.cancelItem)
            .mock.calls.map(([, , command]) => command.submissionId);
          expect(new Set(cancels).size).toBe(2);
          expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
            expectedPartyRevision: 4,
            otherPartyId: null,
            expectedEdits: [
              { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
              { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
            ],
          });
        },
      );

      it("a round that got no answer, with the floor unread, keeps the revision an earlier round answered", async () => {
        const { el } = await mountApp(
          withGroups(
            offlineAfterOneAnswer(
              "submitDraft",
              { tabId: "wo-4", revision: 4, groups: [] },
              drafts.apply,
            ),
          ),
        );
        const order = await openPartyTable(el);
        const groups = [{ release: "fire" as const, lineIndexes: [0, 1] }];

        await ringRound(el, order);
        emit(order, "submit-draft", roundDetail(order, groups));
        await flush(el);
        await ringRound(el, tableOrder(el)!);
        emit(tableOrder(el)!, "submit-draft", roundDetail(tableOrder(el)!, groups));
        await flush(el);
        emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
        await flush(el);

        // A retry after no answer keeps its round's submission id, so two ids are two rounds.
        const rounds = vi.mocked(api.submitDraft).mock.calls.map((call) => call[2].submissionId);
        expect(new Set(rounds).size).toBe(2);
        expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
          expectedPartyRevision: 4,
          otherPartyId: null,
          expectedEdits: [
            { billId: "wo-4", editorVersion: 3, draftId: "draft-4", draftRevision: 1 },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        });
      });

      it.each([
        ["no party", null],
        ["another party", { id: "v7", revision: 10 }],
      ])("a Change answering %s leaves the revision the screen showed", async (_name, answered) => {
        const { el } = await mountApp(
          withGroups({
            updateOrderLine: vi.fn().mockResolvedValue({ revision: 1, party: answered }),
          }),
        );
        const order = await openPartyTable(el);

        emit(order, "change-line", {
          lineNo: 1,
          lineName: "Beer",
          patch: { note: "No ice", portionLineNos: [] },
          revision: order.revision,
        });
        await flush(el);
        emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
        await flush(el);

        expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
          expectedPartyRevision: 3,
          otherPartyId: null,
          expectedEdits: [
            { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        });
      });
    });
  });
});

describe("till-app: submitting the draft", () => {
  usePressClock();
  const serviceCourses = [
    { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: [] },
    { id: "cold", name: "Cold starters", displayOrder: 1, fireNowZoneIds: [] },
    { id: "warm", name: "Warm starters", displayOrder: 2, fireNowZoneIds: [] },
    { id: "mains", name: "Mains", displayOrder: 3, fireNowZoneIds: [] },
    { id: "desserts", name: "Desserts", displayOrder: 4, fireNowZoneIds: [] },
  ];
  const dish = (id: string, name: string, courseId: string): TillProduct => ({
    id,
    menuItemId: `offer-${id}`,
    menuId: "cat-default",
    name,
    pricingUnit: "each",
    unitPrice: "5.00",
    category: null,
    allergens: null,
    courseId,
  });
  const beer = dish("beer", "Beer", "drinks");
  const salad = dish("salad", "Salad", "cold");
  const croquettes = dish("croquettes", "Croquettes", "warm");
  const steak = dish("steak", "Steak", "mains");
  const flan = dish("flan", "Flan", "desserts");

  /** The server's side of groups: each submission appends its groups at the end of the party's
   * sequence, or adds its lines to the held group it joins; each is refused unless it carries the
   * party's current revision, which it moves on by one. */
  function groupsServer(start = 3) {
    let revision = start;
    let lineIds = 0;
    const groups: OrderGroup[] = [];
    return {
      groups,
      /** The floor lists the party at the revision the server holds. */
      getTablesState: vi.fn(async () => [seated({}, { revision }), table7, table9]),
      listGroups: vi.fn(async () => ({
        revision,
        groups: groups.map((group) => ({ ...group })),
        printProblems: [],
      })),
      submitDraft: vi.fn(async (partyId: string, draftId: string, submission: SubmitArgs[2]) => {
        if (submission.expectedPartyRevision !== revision)
          throw { code: "party.out_of_date", partyId: "v1" };
        const taken = drafts.apply(partyId, draftId, submission);
        for (const [index, group] of drafts.sentGroups(submission).entries()) {
          const ids = group.lines.map(() => `line-${++lineIds}`);
          const joined = groups.find(
            (held) => held.id === (submission.groups[index]!.joinGroupId ?? submission.joinGroupId),
          );
          if (joined !== undefined) {
            joined.lineIds.push(...ids);
            continue;
          }
          groups.push({
            courseIds: [],
            id: `g${groups.length + 1}`,
            position: groups.length + 1,
            displayNumber: groups.length + 1,
            numberPartyId: "v1",
            state: group.release === "fire" ? "fired" : "held",
            firedAt: group.release === "fire" ? "2026-09-27T10:00:00.000Z" : null,
            remindAt: null,
            lineIds: ids,
            summary: group.lines.map((line) => `1 × ${line.menuItemId}`).join(", "),
          });
        }
        revision += 1;
        return { ...taken, tabId: "wo-4", revision, groups: [] };
      }),
    };
  }

  const withCourses = () => ({
    getTill: vi.fn().mockResolvedValue({ ...till, courses: serviceCourses }),
  });
  const firstOrderHistory = () => ({
    readCurrentOrders: vi
      .fn()
      .mockRejectedValue({ code: "server.internal" })
      .mockResolvedValueOnce({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [],
      }),
  });

  const draftOf = (order: TillTableOrderScreen) =>
    order.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!.store;

  async function ring(el: TillApp, order: TillTableOrderScreen, ...products: TillProduct[]) {
    for (const product of products) draftOf(order).addProduct(product, "1");
    await flush(el);
  }

  async function toggle(el: TillApp, order: TillTableOrderScreen, name: string): Promise<void> {
    pastEarlyPress();
    await showView(order, "order", { ifShown: true, scripted: true });
    [...order.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-select]")]
      .find((button) => button.getAttribute("aria-label")!.includes(name))!
      .click();
    await flush(el);
  }

  async function act(
    el: TillApp,
    order: TillTableOrderScreen,
    kind: "send-all" | "fire-selected",
  ): Promise<void> {
    pastEarlyPress();
    order.shadowRoot!.querySelector<HTMLElement>(`[data-draft-action="${kind}"]`)!.click();
    await flush(el);
  }

  async function fireAll(el: TillApp, order: TillTableOrderScreen): Promise<void> {
    await showView(order, "order", { ifShown: true, scripted: true });
    for (const tick of order.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-select]")) {
      if (tick.getAttribute("aria-checked") !== "true") tick.click();
    }
    await flush(el);
    await act(el, order, "fire-selected");
  }

  it("files the spec's five groups from one draft, then returns to the floor without a notice", async () => {
    const server = groupsServer();
    const { el } = await mountApp({ ...withCourses(), ...server, ...firstOrderHistory() });
    const order = await openPartyTable(el);
    await showView(order, "menu");
    await flush(el);
    await ring(el, order, beer, salad, croquettes, steak, flan);

    await toggle(el, order, "Beer");
    await act(el, order, "fire-selected");
    await toggle(el, tableOrder(el)!, "Salad");
    await act(el, tableOrder(el)!, "fire-selected");
    expect(tableOrder(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
    await act(el, tableOrder(el)!, "send-all");

    expect(
      server.groups.map((group) => ({
        position: group.position,
        state: group.state,
        summary: group.summary,
      })),
    ).toEqual([
      { position: 1, state: "fired", summary: "1 × offer-beer" },
      { position: 2, state: "fired", summary: "1 × offer-salad" },
      { position: 3, state: "held", summary: "1 × offer-croquettes" },
      { position: 4, state: "held", summary: "1 × offer-steak" },
      { position: 5, state: "held", summary: "1 × offer-flan" },
    ]);
    expect(api.submitDraft).toHaveBeenCalledTimes(3);
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();

    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(
      tableOrder(el)!.groups.map(({ displayNumber, state }) => ({
        position: `Group ${displayNumber}`,
        state,
      })),
    ).toEqual([
      { position: "Group 1", state: "fired" },
      { position: "Group 2", state: "fired" },
      { position: "Group 3", state: "held" },
      { position: "Group 4", state: "held" },
      { position: "Group 5", state: "held" },
    ]);
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-sent-unread]")!.textContent).toContain(
      t("table.current_orders_unread"),
    );
  });

  it("stays on the table after a partial submission, keeping the unchecked lines in the draft", async () => {
    const server = groupsServer();
    const { el } = await mountApp({ ...withCourses(), ...server });
    const order = await openPartyTable(el);
    await ring(el, order, beer, steak);
    const draft = draftOf(order);

    await toggle(el, order, "Beer");
    await act(el, order, "fire-selected");

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(tableOrder(el)).toBe(order);
    expect(draft.lines.map((line) => line.product.id)).toEqual(["steak"]);
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
  });

  describe("a partial submission after the bill the floor names changes", () => {
    const onRecordedBill = (over: Record<string, unknown> = {}) => ({
      ...withCourses(),
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
      ...over,
    });
    const partyOnNextBill = () =>
      vi
        .mocked(api.getTablesState)
        .mockResolvedValue([seated({}, { revision: 4, openingBillId: "wo-next" }), table7, table9]);
    const firedGroup = (id: string, summary: string): OrderGroup => ({
      courseIds: [],
      id,
      position: 1,
      displayNumber: 1,
      numberPartyId: "v1",
      state: "fired",
      firedAt: "2026-09-27T10:00:00Z",
      remindAt: null,
      lineIds: [],
      summary,
    });

    it("keeps the rest of a first order a first order, with its course choice and its count, on its recorded bill, though the party now has a group", async () => {
      const { el } = await mountApp(
        onRecordedBill({
          ...firstOrderHistory(),
          submitDraft: vi.fn(async (...args: SubmitArgs) => {
            vi.mocked(api.listGroups).mockResolvedValue({
              revision: 4,
              groups: [firedGroup("g1", "1 × Beer")],
              printProblems: [],
              nextPrintCheckInMs: null,
            });
            return { ...drafts.apply(...args), tabId: "wo-4", revision: 4, groups: [] };
          }),
        }),
      );
      const order = await openPartyTable(el);
      await ring(el, order, beer, steak);
      draftOf(order).setLineCourse(
        1,
        "desserts",
        order.courses.find(({ id }) => id === "desserts"),
      );
      await flush(el);
      partyOnNextBill();

      await toggle(el, order, "Beer");
      await act(el, order, "fire-selected");

      const next = tableOrder(el)!;
      expect(next.orderId).toBe("wo-4");
      expect(draftOf(next).lines.map((line) => line.product.id)).toEqual(["steak"]);
      expect(draftOf(next).lines[0]!.courseId).toBe("desserts");
      expect(next.shadowRoot!.querySelector('[data-draft-action="send-all"]')).not.toBeNull();
      expect(next.shadowRoot!.querySelector("[data-destination-choice]")).toBeNull();

      await act(el, tableOrder(el)!, "send-all");
      expect(drafts.sentGroups(vi.mocked(api.submitDraft).mock.calls[1]![2])).toEqual([
        {
          release: "hold",
          lines: [{ menuItemId: "offer-steak", quantity: "1", courseId: "desserts" }],
        },
      ]);
      expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
    });

    it("keeps a later addition's remaining Main held on its recorded bill when Current orders is unread", async () => {
      const prior = firedGroup("g-prior", "1 × Coffee");
      const { el } = await mountApp(
        onRecordedBill({
          listGroups: vi
            .fn()
            .mockResolvedValue({ revision: 3, groups: [prior], printProblems: [] }),
          readCurrentOrders: vi.fn().mockRejectedValue({ code: "server.internal" }),
        }),
      );
      const order = await openPartyTable(el);
      await ring(el, order, beer, steak);
      const heldPlace = { kind: "new", slot: 2 };
      expect(draftOf(order).lines[1]!.place).toEqual(heldPlace);
      partyOnNextBill();

      await toggle(el, order, "Beer");
      await act(el, order, "fire-selected");

      const next = tableOrder(el)!;
      expect(next.orderId).toBe("wo-4");
      expect(draftOf(next).lines.map((line) => line.product.id)).toEqual(["steak"]);
      expect(next.shadowRoot!.querySelector("[data-destination-choice]")).toBeNull();
      expect(draftOf(next).lines[0]!.place).toEqual(heldPlace);
    });

    it("keeps a later addition's chosen destination and held group for its rest", async () => {
      const held = (id: string, position: number): OrderGroup => ({
        ...firedGroup(id, `1 × ${id}`),
        position,
        displayNumber: position,
        numberPartyId: "v1",
        state: "held",
        firedAt: null,
      });
      const { el } = await mountApp(
        onRecordedBill({
          listGroups: vi.fn().mockResolvedValue({
            revision: 3,
            groups: [held("g-a", 1), held("g-b", 2)],
            printProblems: [],
          }),
        }),
      );
      const order = await openPartyTable(el);
      await ring(el, order, beer, steak);
      draftOf(order).setLinePlaces([0, 1], { kind: "join", groupId: "g-b" });
      await flush(el);
      partyOnNextBill();

      await toggle(el, order, "Beer");
      await act(el, order, "fire-selected");

      const next = tableOrder(el)!;
      expect(next.orderId).toBe("wo-4");
      expect(drafts.sentGroups(vi.mocked(api.submitDraft).mock.calls[0]![2])).toEqual([
        { release: "fire", lines: [{ menuItemId: "offer-beer", quantity: "1" }] },
      ]);
      expect(draftOf(next).lines.map((line) => [line.product.id, line.place])).toEqual([
        ["steak", { kind: "join", groupId: "g-b" }],
      ]);
    });
  });

  it("sends a fresh draft quietly after the last one was emptied by hand", async () => {
    const server = groupsServer();
    const { el } = await mountApp({ ...withCourses(), ...server });
    const order = await openPartyTable(el);
    await ring(el, order, beer, steak);
    await toggle(el, order, "Beer");
    await act(el, order, "fire-selected");
    draftOf(order).removeLines(draftOf(order).lines);
    await flush(el);

    await ring(el, order, flan);
    await act(el, order, "send-all");

    expect(server.groups).toHaveLength(2);
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
  });

  it("does not count a draft added to a held group as a new group", async () => {
    const server = groupsServer();
    const { el } = await mountApp({ ...withCourses(), ...server, ...firstOrderHistory() });
    let order = await openPartyTable(el);
    await ring(el, order, steak);
    await act(el, order, "send-all");
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    order = tableOrder(el)!;
    await ring(el, order, flan);
    draftOf(order).setLinePlaces([0], { kind: "join", groupId: "g1" });
    await flush(el);
    await act(el, order, "send-all");

    expect(vi.mocked(api.submitDraft).mock.calls[1]![2]).toEqual({
      dining: "eat_in",
      submissionId: expect.any(String),
      expectedPartyRevision: 4,
      draftRevision: expect.any(Number),
      expectedEdit: { billId: "wo-4", editorVersion: 3, draftId: "draft-3", draftRevision: 1 },
      groups: [{ release: "hold", lineIds: [expect.any(String)], joinGroupId: "g1" }],
    });
    expect(drafts.sentGroups(vi.mocked(api.submitDraft).mock.calls[1]![2])).toEqual([
      { release: "hold", lines: [{ menuItemId: "offer-flan", quantity: "1" }] },
    ]);
    expect(server.groups).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
  });

  it("keeps a handheld on its table after a complete submission", async () => {
    const server = groupsServer();
    const { el } = await mountApp({
      ...server,
      getTill: vi.fn().mockResolvedValue({ ...till, courses: serviceCourses, formFactor: phone }),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
      smallScreen: true,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(shell(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const card =
      tabGrid(el)!.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!;
    await ring(el, card, beer);
    await fireAll(el, card);

    expect((shell(el) as HTMLElement & { activeScreen?: string }).activeScreen).toBe("order");
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
    expect(
      tabGrid(el)!.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!
        .orderId,
    ).toBe("wo-4");
  });

  it("reloads and says so when another device changed the party first, and never sends again", async () => {
    const { el } = await mountApp({
      ...withCourses(),
      submitDraft: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
    });
    const order = await openPartyTable(el);
    await ring(el, order, beer);
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

    await fireAll(el, order);
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
    expect(api.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
    expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
    expect(draftOf(order).lineCount).toBe(1);
    expect(tableOrder(el)).toBe(order);
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
  });

  it("refuses to add to a held group while the groups could not be read, and reads them again", async () => {
    const listGroups = vi.fn().mockRejectedValue(new TypeError("offline"));
    const { el } = await mountApp({ ...withCourses(), listGroups });
    const order = await openPartyTable(el);
    const reads = listGroups.mock.calls.length;
    const round = new WorkingOrderStore();
    round.addProduct(flan, "1");

    emit(order, "submit-draft", {
      lines: [{ menuItemId: "offer-flan", quantity: "1" }],
      groups: [{ release: "hold", lineIndexes: [0] }],
      joinGroupId: "g1",
      store: round,
      sent: round.lines,
    });
    await flush(el);

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.error"));
    expect(listGroups).toHaveBeenCalledTimes(reads + 1);
    expect(round.lineCount).toBe(1);
  });

  it("still submits a first-order draft while the groups could not be read", async () => {
    const { el } = await mountApp({
      ...withCourses(),
      listGroups: vi.fn().mockRejectedValue(new TypeError("offline")),
    });
    const order = await openPartyTable(el);
    await ring(el, order, beer);
    await fireAll(el, order);
    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(banner(el)).toBeNull();
  });
});

describe("till-app: a party's kitchen tickets that have not printed", () => {
  const problems: PrintProblem[] = [
    {
      workingOrderId: "wo-4",
      stationId: "st-1",
      stationName: "Kitchen",
      printerIds: ["p-kitchen"],
      lineIds: [],
      since: "2026-09-27T10:00:00Z",
    },
    {
      workingOrderId: "wo-4",
      stationId: "st-2",
      stationName: "Bar",
      printerIds: ["p-bar"],
      lineIds: [],
      since: "2026-09-27T10:01:00Z",
    },
    {
      workingOrderId: "wo-check",
      stationId: "st-1",
      stationName: "Kitchen",
      printerIds: ["p-kitchen"],
      lineIds: [],
      since: "2026-09-27T10:02:00Z",
    },
  ];
  const groupsWith = (printProblems: PrintProblem[]) => ({
    revision: 3,
    groups: [],
    printProblems,
    nextPrintCheckInMs: null,
  });

  it("an open table checks for an overdue ticket on time and recovers from a missed read with live updates connected", async () => {
    const stream = liveReadFixture();
    const listGroups = vi.fn().mockResolvedValue({ ...groupsWith([]), nextPrintCheckInMs: 120 });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { el } = await mountApp({ listGroups, readLiveEvents: stream.read });
      await flush(el);
      stream.event("ready");
      const order = await openPartyTable(el);
      const reads = listGroups.mock.calls.length;
      listGroups.mockRejectedValueOnce(new TypeError("Temporary network failure"));
      listGroups.mockResolvedValue(groupsWith(problems));
      await vi.advanceTimersByTimeAsync(119);
      expect(listGroups).toHaveBeenCalledTimes(reads);
      await vi.advanceTimersByTimeAsync(1);
      await flush(el);
      expect(listGroups).toHaveBeenCalledTimes(reads + 1);
      expect(order.printProblems).toEqual([]);
      await vi.advanceTimersByTimeAsync(15_000);
      await flush(el);
      expect(listGroups).toHaveBeenCalledTimes(reads + 2);
      expect(order.printProblems).toEqual(problems);
      listGroups.mockResolvedValue({ ...groupsWith([]), nextPrintCheckInMs: null });
      stream.event("change", JSON.stringify([{ type: "print_jobs" }]));
      await flush(el);
      expect(order.printProblems).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the order and menu sheet hide only the matching printer notice", async () => {
    const printerNotice = (printerId: string) => ({
      owner: "box",
      key: `printer.ticket_failed:${printerId}`,
      code: "printer.ticket_failed",
      severity: "warning",
      params: { printer: "Kitchen", printerId },
    });
    const notices = [printerNotice("p-kitchen"), printerNotice("p-other")];
    const { el } = await mountApp({
      getDeviceEquipment: vi.fn().mockResolvedValue({ ...NFC_EQUIPMENT, notices }),
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems.slice(0, 1))),
    });
    const order = await openPartyTable(el);
    const visible = () =>
      el.shadowRoot!.querySelector<TillNoticeStrip>("till-notice-strip")!.notices;
    expect(visible()).toEqual([notices[1]]);
    await showView(order, "menu", { ifShown: true });
    expect(visible()).toEqual([notices[1]]);
    emit(order, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    expect(visible()).toEqual(notices);
  });

  it("takes them from the groups read and makes no separate printing-problems request", async () => {
    const listPrintProblems = vi.fn();
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems)),
      listPrintProblems,
    });
    const order = await openPartyTable(el);
    expect(api.listGroups).toHaveBeenCalledWith("v1");
    expect(listPrintProblems).not.toHaveBeenCalled();
    expect(order.printProblems).toEqual(problems);
  });

  it("gives them to an order shown as a card too", async () => {
    const { el } = await mountApp({
      ...onTablet(),
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems)),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(embeddedOrderCard(el)!.printProblems).toEqual(problems);
  });

  it("a failed read shows none, and the order still opens", async () => {
    const { el } = await mountApp({
      listPrintProblems: vi.fn().mockResolvedValue({ problems }),
      listGroups: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openPartyTable(el);
    expect(order.printProblems).toEqual([]);
    expect(order.orderId).toBe("wo-4");
  });

  it("Reprint reprints each bill through the kitchen reprint, then reads again, and the notice clears once none is left", async () => {
    const { el } = await mountApp({
      listGroups: vi
        .fn()
        .mockResolvedValueOnce(groupsWith(problems))
        .mockResolvedValue(groupsWith([])),
      reprintOrder: vi.fn().mockResolvedValue(undefined),
    });
    const order = await openPartyTable(el);
    expect(order.printProblems).toEqual(problems);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4", "wo-check"] });
    await flush(el);
    expect(vi.mocked(api.reprintOrder).mock.calls).toEqual([["wo-4"], ["wo-check"]]);
    expect(api.listGroups).toHaveBeenCalledTimes(2);
    expect(order.printProblems).toEqual([]);
    expect(banner(el)).toBeNull();
  });

  it("a refused Reprint says why and reads again", async () => {
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems)),
      reprintOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
    });
    const order = await openPartyTable(el);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4", "wo-check"] });
    await flush(el);
    expect(api.reprintOrder).toHaveBeenCalledOnce();
    expect(banner(el)!.textContent).toContain(codeMessage("working_order.not_found"));
    expect(api.listGroups).toHaveBeenCalledTimes(2);
  });

  const reprintButton = (order: TillTableOrderScreen) =>
    order.shadowRoot!.querySelector("[data-print-problem-reprint]");

  it("a second press while a Reprint runs sends nothing", async () => {
    let finish!: () => void;
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems)),
      reprintOrder: vi.fn(
        () => new Promise<void>((resolve) => (finish = () => resolve(undefined))),
      ),
    });
    const order = await openPartyTable(el);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
    await flush(el);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
    await flush(el);
    finish();
    await flush(el);
    expect(vi.mocked(api.reprintOrder).mock.calls).toEqual([["wo-4"]]);
  });

  it("shows the queued reprint after a press and after reopening the table", async () => {
    const resent = problems.map((problem) => ({ ...problem, reprinting: true as const }));
    const listGroups = vi
      .fn()
      .mockResolvedValueOnce(groupsWith(problems))
      .mockResolvedValue(groupsWith(resent));
    const { el } = await mountApp({
      listGroups,
      reprintOrder: vi.fn().mockResolvedValue(undefined),
    });
    const order = await openPartyTable(el);
    expect(reprintButton(order)).not.toBeNull();
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4", "wo-check"] });
    await flush(el);
    expect(order.printProblems).toEqual(resent);
    expect(reprintButton(order)).toBeNull();
    emit(order, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(reprintButton(tableOrder(el)!)).toBeNull();
    expect(tableOrder(el)!.printProblems).toEqual(resent);
  });

  it("a Reprint refused part way leaves the refused bill actionable", async () => {
    const partial = problems.map((problem) =>
      problem.workingOrderId === "wo-4" ? { ...problem, reprinting: true as const } : problem,
    );
    const { el } = await mountApp({
      listGroups: vi
        .fn()
        .mockResolvedValueOnce(groupsWith(problems))
        .mockResolvedValue(groupsWith(partial)),
      reprintOrder: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue({ code: "working_order.not_found" }),
    });
    const order = await openPartyTable(el);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4", "wo-check"] });
    await flush(el);
    expect(order.printProblems).toEqual(partial);
    expect(reprintButton(order)).not.toBeNull();
  });

  it("a Reprint that fails with no code says so in general words", async () => {
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems)),
      reprintOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openPartyTable(el);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
    await flush(el);
    expect(banner(el)!.textContent).toContain(codeMessage("server.internal"));
  });
});
