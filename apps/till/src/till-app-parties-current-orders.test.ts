import { waitForTableExit } from "../test/open-test-table.js";
import type { TillSentOrders } from "./widgets/sent-orders.js";
import type { WtToast } from "@waitron/ui/src/components/wt-toast.js";
import { showView, shownView } from "./screens/till-table-order-screen.test-helpers.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtDialog, WtRowActions } from "@waitron/ui";
import { cleanupWidgets, expectNoA11yViolations } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { es } from "./i18n/strings.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { CurrentOrders, OrderGroup, TabLine } from "./api/kitchen-api.js";
import {
  seated,
  table4,
  table9,
  tabLine,
  till,
  api,
  stubApi,
  drafts,
  mountApp,
  flush,
  emit,
  lock,
  shell,
  floor,
  tableOrder,
  banner,
  toFloor,
  openPartyTable,
  onTablet,
  embeddedOrderCard,
  floorThat,
} from "../test/party-app-fixture.js";
import {
  openSentDetails,
  openSentRow,
  sentServeButton,
  serveSentRow,
  undoServedCount,
} from "../test/open-sent-row.js";
import { countButton, countShown } from "./widgets/count-row.test-helpers.js";

describe("till-app: Current orders", () => {
  const noCurrentOrders = () => ({
    readCurrentOrders: vi.fn().mockResolvedValue({
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      revision: 3,
      reminder: null,
      groups: [],
      ungrouped: [],
    }),
  });
  const orders: CurrentOrders = {
    hasGroups: true,
    nextDisplayNumber: 2,
    retainedCourses: [],
    revision: 3,
    reminder: { groupId: "g2", dueAt: "2026-09-28T20:15:00.000Z" },
    groups: [
      {
        id: "g1",
        position: 1,
        displayNumber: 1,
        numberPartyId: "v1",
        state: "fired",
        firedAt: "2026-09-28T19:50:00.000Z",
        remindAt: null,
        sentAt: "2026-09-28T19:50:00.000Z",
        sentBy: "Luis",
        rows: [
          {
            billStatus: "open",
            netAmount: "30.00",
            readyAt: null,
            requestedAt: "2026-09-28T19:50:00.000Z",
            firedAt: "2026-09-28T19:50:00.000Z",
            lineId: "line-1",
            workingOrderId: "wo-4",
            lineNo: 1,
            courseId: null,
            name: "Wine",
            quantity: "1.000",
            unitPrecision: 0,
            servedQuantity: "0.000",
            servedAt: null,
            released: true,
            kitchen: null,
            note: null,
            extras: [],
          },
        ],
      },
    ],
    ungrouped: [],
  };

  it("reads the party's Current orders with its order and hands them to the screen", async () => {
    const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(orders) });
    const order = await openPartyTable(el);

    expect(api.readCurrentOrders).toHaveBeenCalledWith("v1");
    expect(order.currentOrders).toEqual(orders);
  });

  it.each([
    ["wo-4", 0],
    ["wo-check", 8],
  ] as const)(
    "splits a held party dish using its own bill %s observation",
    async (billId, editorVersion) => {
      const current = structuredClone(orders);
      current.groups[0]!.state = "held";
      current.groups[0]!.rows[0]!.workingOrderId = billId;
      const split = vi.fn().mockResolvedValue({ revision: 4 });
      const { el } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue(current),
        splitHeldLineIntoUnits: split,
        listDrafts: vi.fn(async (partyId: string) => {
          const snapshot = await drafts.listDrafts(partyId);
          snapshot.billEdits.find((edit) => edit.billId === "wo-check")!.editorVersion = 8;
          return snapshot;
        }),
      });
      const order = await openPartyTable(el);
      emit(order, "split-group-line", { lineId: "line-1" });
      await flush(el);
      expect(split).toHaveBeenCalledExactlyOnceWith("v1", "line-1", {
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
        expectedEdit: { billId, editorVersion, draftId: null, draftRevision: null },
      });
      expect(order.orderId).toBe("wo-4");
      expect(drafts.saveDraft).not.toHaveBeenCalled();
      expect(drafts.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  describe("a held dish's split refused for its person", () => {
    /** A held dish on the bill on screen, whose split stays out until `refuse` is called. */
    async function splitOut() {
      const current = structuredClone(orders);
      current.groups[0]!.state = "held";
      current.groups[0]!.rows[0]!.workingOrderId = "wo-4";
      let refuse!: () => void;
      const split = vi.fn(
        () =>
          new Promise<never>((_resolve, reject) => {
            refuse = () => reject({ code: "session.person_not_signed_in", status: 409 });
          }),
      );
      const { el } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue(current),
        splitHeldLineIntoUnits: split,
      });
      emit(await openPartyTable(el), "split-group-line", { lineId: "line-1" });
      await flush(el);
      expect(split).toHaveBeenCalledOnce();
      return { el, refuse: () => refuse() };
    }

    it("locks the screen with no message, ending no server session and sending no read", async () => {
      const { el, refuse } = await splitOut();
      const reads = vi.mocked(api.listDrafts).mock.calls.length;

      refuse();
      await flush(el, 6);

      expect(lock(el)).not.toBeNull();
      expect(shell(el)).toBeNull();
      expect(banner(el)).toBeNull();
      expect(api.logout).not.toHaveBeenCalled();
      expect(vi.mocked(api.listDrafts).mock.calls.length).toBe(reads);
    });

    it("leaves the same person signed in when the refusal lands after a sign-out", async () => {
      const { el, refuse } = await splitOut();
      emit(shell(el), "logout");
      await flush(el, 6);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el, 6);

      refuse();
      await flush(el, 6);

      expect(lock(el)).toBeNull();
      expect(shell(el)).not.toBeNull();
      expect(banner(el)).toBeNull();
    });

    it.each([
      ["the next person", "p2", "Luis"],
      ["the same person", "p1", "Ana"],
    ])(
      "leaves %s signed in when the refusal lands after a restart with no sign-out",
      async (_who, id, name) => {
        const { el, refuse } = await splitOut();
        emit(shell(el), "device-unauthorized");
        await flush(el, 6);
        emit(lock(el), "logged-in", { personId: id, displayName: name, permissions: [] });
        await flush(el, 6);

        refuse();
        await flush(el, 6);

        expect(lock(el)).toBeNull();
        expect(shell(el)).not.toBeNull();
        expect(banner(el)).toBeNull();
      },
    );
  });

  it.each(["editor version", "draft identity", "draft revision", "API replacement"])(
    "does not renew a held split's observation after %s while its kitchen note saves",
    async (changed) => {
      const current = structuredClone(orders);
      current.groups[0]!.state = "held";
      if (changed === "draft identity" || changed === "draft revision")
        drafts.save("v1", {
          billId: "wo-4",
          draftId: null,
          revision: 0,
          lines: [
            {
              menuItemId: "retired-offer",
              quantity: "1",
              variantId: null,
              menuVersionId: null,
              courseId: null,
              makeAt: null,
              slot: 0,
              joinGroupId: null,
              afterGroupId: null,
              note: null,
              options: [],
              extras: [],
              noMerge: false,
            },
          ],
        });
      let changeObservation = false;
      const listDrafts = vi.fn(async (partyId: string) => {
        const snapshot = await drafts.listDrafts(partyId);
        if (changeObservation) {
          const edit = snapshot.billEdits.find((row) => row.billId === "wo-4")!;
          if (changed === "editor version") edit.editorVersion = 2;
          if (changed === "draft identity") {
            snapshot.drafts[0]!.id = "new-draft";
            edit.draftId = "new-draft";
            edit.editorVersion += 1;
          }
          if (changed === "draft revision") {
            snapshot.drafts[0]!.revision = 5;
            edit.draftRevision = 5;
          }
        }
        return snapshot;
      });
      let finish!: () => void;
      const split = vi.fn().mockResolvedValue({ revision: 5 });
      const setKitchenNote = vi.fn(
        () =>
          new Promise((resolve) => {
            finish = () =>
              resolve({
                scope: { partyId: "v1" },
                revision: 1,
                ownerRevision: 4,
                note: "Together",
              });
          }),
      );
      const { el } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue(current),
        splitHeldLineIntoUnits: split,
        listDrafts,
        setKitchenNote,
      });
      const order = await openPartyTable(el);
      const editor = order.shadowRoot!.querySelector("till-order-kitchen-note")!;
      emit(editor, "save-kitchen-note", {
        scopeKey: "party:v1",
        revision: 0,
        visit: editor.visit,
        note: "Together",
      });
      await flush(el);
      expect(setKitchenNote).toHaveBeenCalledOnce();
      emit(order, "split-group-line", { lineId: "line-1" });
      await flush(el);
      expect(split).not.toHaveBeenCalled();
      try {
        if (changed === "API replacement") el.api = stubApi({ ...api });
        else {
          changeObservation = true;
          const reads = listDrafts.mock.calls.length;
          window.dispatchEvent(new Event("focus"));
          await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(reads);
        }
        await flush(el, 6);
        if (changed === "editor version") expect(order.billEdit?.editorVersion).toBe(2);
        if (changed === "draft identity") expect(order.billEdit?.draftId).toBe("new-draft");
        if (changed === "draft revision") expect(order.billEdit?.draftRevision).toBe(5);
      } finally {
        finish();
      }
      await flush(el, 6);
      expect(split).not.toHaveBeenCalled();
      expect(order.groupCommandBusy).toBe(false);
      expect(order.orderId).toBe("wo-4");
      expect(drafts.saveDraft).not.toHaveBeenCalled();
      expect(drafts.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  it("keeps the held split's original bill observation when only another bill changes", async () => {
    const current = structuredClone(orders);
    current.groups[0]!.state = "held";
    let changed = false;
    let finish!: () => void;
    const listDrafts = vi.fn(async (partyId: string) => {
      const snapshot = await drafts.listDrafts(partyId);
      if (changed) snapshot.billEdits.find((row) => row.billId === "wo-check")!.editorVersion = 8;
      return snapshot;
    });
    const split = vi.fn().mockResolvedValue({ revision: 5 });
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue(current),
      splitHeldLineIntoUnits: split,
      listDrafts,
      setKitchenNote: vi.fn(
        () =>
          new Promise((resolve) => {
            finish = () =>
              resolve({
                scope: { partyId: "v1" },
                revision: 1,
                ownerRevision: 4,
                note: "Together",
              });
          }),
      ),
    });
    const order = await openPartyTable(el);
    const editor = order.shadowRoot!.querySelector("till-order-kitchen-note")!;
    emit(editor, "save-kitchen-note", {
      scopeKey: "party:v1",
      revision: 0,
      visit: editor.visit,
      note: "Together",
    });
    await flush(el);
    emit(order, "split-group-line", { lineId: "line-1" });
    await flush(el);
    expect(split).not.toHaveBeenCalled();
    try {
      changed = true;
      const reads = listDrafts.mock.calls.length;
      window.dispatchEvent(new Event("focus"));
      await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(reads);
      await flush(el, 6);
    } finally {
      finish();
    }
    await flush(el, 6);
    expect(split).toHaveBeenCalledExactlyOnceWith("v1", "line-1", {
      submissionId: expect.any(String),
      expectedPartyRevision: 4,
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
    });
    expect(order.groupCommandBusy).toBe(false);
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it("keeps another bill's newer observation when a refresh reports a lower version", async () => {
    const current = structuredClone(orders);
    current.groups[0]!.rows[0]!.workingOrderId = "wo-check";
    let reads = 0;
    const listDrafts = vi.fn(async (partyId: string) => {
      const snapshot = await drafts.listDrafts(partyId);
      snapshot.billEdits.find((edit) => edit.billId === "wo-check")!.editorVersion =
        ++reads === 1 ? 8 : 2;
      return snapshot;
    });
    const split = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue(current),
      splitHeldLineIntoUnits: split,
      listDrafts,
    });
    const order = await openPartyTable(el);
    window.dispatchEvent(new Event("focus"));
    await flush(el);
    expect(listDrafts).toHaveBeenCalledTimes(2);
    emit(order, "split-group-line", { lineId: "line-1" });
    await flush(el);
    expect(split).toHaveBeenCalledExactlyOnceWith("v1", "line-1", {
      submissionId: expect.any(String),
      expectedPartyRevision: 3,
      expectedEdit: { billId: "wo-check", editorVersion: 8, draftId: null, draftRevision: null },
    });
  });

  it("sends no split without an observation for the dish's bill", async () => {
    const current = structuredClone(orders);
    current.groups[0]!.rows[0]!.workingOrderId = "wo-missing";
    const split = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue(current),
      splitHeldLineIntoUnits: split,
    });
    const order = await openPartyTable(el);
    emit(order, "split-group-line", { lineId: "line-1" });
    await flush(el);
    expect(split).not.toHaveBeenCalled();
    expect(order.orderId).toBe("wo-4");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it("opens the order with no Current orders when their read fails", async () => {
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const order = await openPartyTable(el);

    expect(order.currentOrders).toBeNull();
    expect(order.lines).toEqual([tabLine]);
    expect(banner(el)).toBeNull();
  });

  it("hands them to the embedded order card too", async () => {
    const { el } = await mountApp({
      ...onTablet(),
      readCurrentOrders: vi.fn().mockResolvedValue(orders),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    expect(embeddedOrderCard(el)!.currentOrders).toEqual(orders);
  });

  it("tells the embedded order card when Current orders could not be read", async () => {
    const { el } = await mountApp({
      ...onTablet(),
      readCurrentOrders: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    expect(embeddedOrderCard(el)!.currentOrdersUnread).toBe(true);
  });

  it.each([
    [
      "serve-lines",
      { items: [{ lineId: "line-1", quantity: "1" }] },
      "markServed",
      [[{ lineId: "line-1", quantity: "1" }]],
    ],
    [
      "unserve-lines",
      { items: [{ lineId: "line-1", quantity: "1" }] },
      "unmarkServed",
      [[{ lineId: "line-1", quantity: "1" }]],
    ],
    ["serve-group", { groupId: "g1" }, "markGroupServed", ["g1"]],
    ["snooze-group", { groupId: "g2", minutes: 5 }, "snoozeGroup", ["g2", 5]],
    ["unsnooze-group", { groupId: "g2" }, "unsnoozeGroup", ["g2"]],
  ] as const)(
    "%s goes to the party under a fresh submission id at the revision shown, then reads Current orders again",
    async (type, detail, method, args) => {
      const { el } = await mountApp(noCurrentOrders());
      const order = await openPartyTable(el);
      const reads = vi.mocked(api.readCurrentOrders).mock.calls.length;

      emit(order, type, detail);
      await flush(el);
      emit(order, type, detail);
      await flush(el);

      const sent = (api as unknown as Record<string, ReturnType<typeof vi.fn>>)[method]!;
      const command = { submissionId: expect.any(String), expectedPartyRevision: 3 };
      expect(sent.mock.calls[0]).toEqual(["v1", ...args, command]);
      // The second press carries the revision the first one answered, under an id of its own.
      expect(sent.mock.calls[1]).toEqual(["v1", ...args, { ...command, expectedPartyRevision: 4 }]);
      expect(sent.mock.calls[1]![args.length + 1].submissionId).not.toBe(
        sent.mock.calls[0]![args.length + 1].submissionId,
      );
      expect(api.readCurrentOrders).toHaveBeenCalledTimes(reads + 2);
      expect(banner(el)).toBeNull();
    },
  );

  it("reloads Current orders and says what changed when another device changed the party first, never sending the press again", async () => {
    const markServed = vi
      .fn()
      .mockRejectedValueOnce({ code: "party.out_of_date", partyId: "v1", revision: 5 })
      .mockResolvedValue({ revision: 6 });
    const { other, getTablesState } = floorThat(
      [table4, table9],
      [seated({}, { revision: 5 }), table9],
    );
    const { el } = await mountApp({ ...noCurrentOrders(), markServed, getTablesState });
    const order = await openPartyTable(el);
    other.acted = true;
    const reads = vi.mocked(api.readCurrentOrders).mock.calls.length;
    const items = [{ lineId: "line-1", quantity: "1" }];

    emit(order, "serve-lines", { items });
    await flush(el);

    expect(markServed).toHaveBeenCalledOnce();
    expect(api.readCurrentOrders).toHaveBeenCalledTimes(reads + 1);
    const text = banner(el)!.textContent!;
    expect(text).toContain(t("party.changed").replace("{table}", "4"));
    expect(text).toContain(t("party.changed_other"));
    expect(text).not.toContain("Check it and try again.");

    emit(tableOrder(el)!, "serve-lines", { items });
    await flush(el);
    expect(markServed).toHaveBeenLastCalledWith("v1", items, {
      submissionId: expect.any(String),
      expectedPartyRevision: 5,
    });
  });

  it("tells the screen when Current orders could not be read, and when they could", async () => {
    const readCurrentOrders = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(orders);
    const { el } = await mountApp({ readCurrentOrders });
    const order = await openPartyTable(el);
    expect(order.currentOrdersUnread).toBe(true);

    emit(order, "serve-lines", { items: [{ lineId: "line-1", quantity: "1" }] });
    await flush(el);

    expect(tableOrder(el)!.currentOrdersUnread).toBe(false);
    expect(tableOrder(el)!.currentOrders).toEqual(orders);
  });

  it("offers Undo only after serving succeeds and reverses the exact confirmed quantities", async () => {
    let accept!: (answer: { revision: number }) => void;
    const markServed = vi.fn(
      () =>
        new Promise<{ revision: number }>((resolve) => {
          accept = resolve;
        }),
    );
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue(orders),
      markServed,
    });
    const order = await openPartyTable(el);
    const items = [{ lineId: "line-1", quantity: "0.5" }];
    const notice = () => el.shadowRoot!.querySelector<WtToast>("[data-served-toast]");

    emit(order, "serve-lines", { items });
    await flush(el);
    expect(markServed).toHaveBeenCalledOnce();
    expect(notice()?.open ?? false).toBe(false);
    // The caller's array is not the command receipt.
    items[0]!.quantity = "9";
    accept({ revision: 4 });
    await flush(el);

    expect(notice()?.open).toBe(true);
    expect(notice()?.message).toContain("Wine");
    notice()!.querySelector<HTMLElement>("[data-undo-served]")!.click();
    await flush(el);
    expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith(
      "v1",
      [{ lineId: "line-1", quantity: "0.5" }],
      { submissionId: expect.any(String), expectedPartyRevision: 4 },
    );
    expect(notice()?.open ?? false).toBe(false);
  });

  it("names each served dish once, in the order first served", async () => {
    const state = structuredClone(orders);
    const line = state.groups[0]!.rows[0]!;
    state.groups[0]!.rows = [
      { ...line, lineId: "line-1", name: "Bravas" },
      { ...line, lineId: "line-2", lineNo: 2, name: "Croquettes" },
      { ...line, lineId: "line-3", lineNo: 3, name: "Croquettes" },
    ];
    const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(state) });
    const notice = () => el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")!;

    emit(await openPartyTable(el), "serve-lines", {
      items: [
        { lineId: "line-2", quantity: "1" },
        { lineId: "line-3", quantity: "1" },
      ],
    });
    await flush(el);
    expect(notice().message).toBe("Croquettes · Served");

    emit(tableOrder(el)!, "serve-lines", {
      items: [
        { lineId: "line-1", quantity: "1" },
        { lineId: "line-2", quantity: "1" },
        { lineId: "line-3", quantity: "1" },
      ],
    });
    await flush(el);
    expect(notice().message).toBe("Bravas · Croquettes · Served");
  });

  describe("native sent rows integration", () => {
    for (const presentation of ["wide", "narrow"] as const) {
      it.each(["row", "all", "fire"] as const)(
        `native ${presentation} POS repeated Sent %s presses wait for the accepted reply`,
        async (action) => {
          const state = structuredClone(orders);
          state.reminder = null;
          state.groups[0]!.rows[0]!.quantity = "2.000";
          state.groups[0]!.rows[0]!.servedQuantity = "1.000";
          state.groups.push({
            ...state.groups[0]!,
            id: "g2",
            position: 2,
            displayNumber: 2,
            state: action === "fire" ? "held" : "fired",
            firedAt: action === "fire" ? null : state.groups[0]!.firedAt,
            rows: [
              {
                ...state.groups[0]!.rows[0]!,
                lineId: "line-2",
                lineNo: 2,
                name: "Steak",
                quantity: action === "fire" ? "2.000" : "3.000",
                servedQuantity: action === "fire" ? "0.000" : "1.000",
                firedAt: action === "fire" ? null : state.groups[0]!.firedAt,
                released: action !== "fire",
              },
            ],
          });
          let accept!: () => void;
          const pending = new Promise<{ revision: number }>((resolve) => {
            accept = () => {
              state.revision = 4;
              if (action === "fire") {
                state.groups[1]!.state = "fired";
                state.groups[1]!.rows[0]!.released = true;
              } else {
                state.groups[0]!.rows[0]!.servedQuantity = "2.000";
              }
              resolve({ revision: 4 });
            };
          });
          const send = vi.fn(() => pending);
          const { el } = await mountApp({
            getTill: vi.fn().mockResolvedValue(till),
            readCurrentOrders: vi.fn(async () => structuredClone(state)),
            listGroups: vi.fn(async () => ({
              revision: state.revision,
              groups: state.groups.map((group) => ({
                ...group,
                courseIds: [],
                lineIds: group.rows.map((row) => row.lineId),
                summary: group.rows[0]!.name,
              })),
              printProblems: [],
            })),
            [action === "fire" ? "fireGroup" : "markServed"]: send,
            smallScreen: presentation === "narrow",
          });
          const order = await openPartyTable(el);
          const panel = await visiblePanel(order);
          const before = structuredClone(order.currentOrders);
          const control = (selector: string) =>
            panel.shadowRoot!.querySelector<HTMLElement>(selector)!;
          const native = (element: HTMLElement) =>
            element instanceof HTMLButtonElement
              ? element
              : element.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
          const lineOneServe = 'li:has([data-sent-row="line-1"]) [data-sent-serve="one"]';
          let rowServe: HTMLButtonElement | undefined;
          if (action === "row") {
            await openSentRow(panel, "line-1");
            expect(panel.renderRoot.querySelectorAll(lineOneServe)).toHaveLength(1);
            rowServe = native(control(lineOneServe));
          }
          try {
            let target: HTMLButtonElement;
            if (action === "fire") {
              await userEvent.click(control('[data-group-fire="g2"]'));
              await flush(el);
              expect(send).not.toHaveBeenCalled();
              target = native(order.shadowRoot!.querySelector<HTMLElement>("[data-fire-confirm]")!);
            } else {
              target = native(
                control(
                  action === "row" ? lineOneServe : '[data-sent-section="g1"] [data-serve-all]',
                ),
              );
            }
            if (action === "fire") {
              // The confirm's first press closes its dialog, so a double click's second press
              // lands on whatever the layout puts under it: the press repeated is Fire's own.
              await userEvent.click(target);
              await flush(el);
              await userEvent.click(native(control('[data-group-fire="g2"]')), { force: true });
              await flush(el);
              expect(order.shadowRoot!.querySelector<WtDialog>("[data-fire-dialog]")!.open).toBe(
                false,
              );
            } else await userEvent.dblClick(target);
            await flush(el);
            expect(send).toHaveBeenCalledExactlyOnceWith(
              "v1",
              action === "fire" ? "g2" : [{ lineId: "line-1", quantity: "1" }],
              { submissionId: expect.any(String), expectedPartyRevision: 3 },
              ...(action === "fire" ? [{ signal: expect.any(AbortSignal) }] : []),
            );
            expect(order.currentOrders).toEqual(before);
            expect(
              el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")?.open ?? false,
            ).toBe(false);
            for (const button of panel.shadowRoot!.querySelectorAll<HTMLElement>(
              "[data-sent-serve],[data-serve-all],[data-group-fire]",
            )) {
              expect(native(button).disabled).toBe(true);
            }
            rowServe?.click();
            await flush(el);
            expect(send).toHaveBeenCalledOnce();
            expect(api.fireGroup).toHaveBeenCalledTimes(action === "fire" ? 1 : 0);
            expect(api.markServed).toHaveBeenCalledTimes(action === "fire" ? 0 : 1);

            accept();
            await flush(el, 6);
            expect(order.currentOrders!.revision).toBe(4);
            expect(order.currentOrders!.groups).toEqual(state.groups);
            if (action === "all") {
              const toast = el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")!;
              expect(toast.open).toBe(true);
              await userEvent.click(toast.querySelector<HTMLElement>("[data-undo-served]")!);
              await flush(el);
              expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith(
                "v1",
                [{ lineId: "line-1", quantity: "1" }],
                { submissionId: expect.any(String), expectedPartyRevision: 4 },
              );
            }
            const mark = vi.mocked(api.markServed);
            mark.mockResolvedValue({ revision: 5 });
            // Line 2 has two portions left: Serve 2 sends both.
            if (action === "all")
              await userEvent.click(native(control('[data-sent-section="g2"] [data-serve-all]')));
            else {
              if (panel.renderRoot.querySelector("[data-sent-more][data-open]"))
                await userEvent.keyboard("{Escape}");
              await serveSentRow(panel, "line-2", "rest");
            }
            await flush(el);
            expect(mark).toHaveBeenCalledTimes(action === "fire" ? 1 : 2);
            expect(mark).toHaveBeenLastCalledWith("v1", [{ lineId: "line-2", quantity: "2" }], {
              submissionId: expect.any(String),
              expectedPartyRevision: 4,
            });
            expect(banner(el)).toBeNull();
            expect(drafts.saveDraft).not.toHaveBeenCalled();
            expect(drafts.takeOverDraft).not.toHaveBeenCalled();
          } finally {
            accept();
            await flush(el);
          }
        },
      );
    }

    describe.each(["light", "dark"] as const)("native Undo served in %s", (theme) => {
      it.each([
        ["en", 390],
        ["es", 390],
        ["en", 1280],
        ["es", 1280],
      ] as const)(
        "the how-many window's buttons are touch-sized and on screen in %s at %i",
        async (locale, width) => {
          const oldWidth = innerWidth,
            oldHeight = innerHeight;
          await page.viewport(width, 900);
          const state = structuredClone(orders);
          state.reminder = null;
          const row = state.groups[0]!.rows[0]!;
          row.quantity = "4.000";
          row.servedQuantity = "3.000";
          const unmarkServed = vi.fn(async () => {
            row.servedQuantity = "1.000";
            state.revision = 4;
            return { revision: 4 };
          });
          try {
            const { el, host } = await mountApp({
              getTill: vi.fn().mockResolvedValue({
                ...till,
                formFactor: width === 390 ? "phone-portrait" : "till",
              }),
              readCurrentOrders: vi.fn(async () => structuredClone(state)),
              unmarkServed,
            });
            host.setAttribute("data-theme", theme);
            await toFloor(el);
            setLocale(locale);
            await flush(el);
            emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
            await flush(el);
            const order = tableOrder(el)!;
            await expect.poll(() => shownView(order) === "order").toBe(width === 390);
            const panel = await visiblePanel(order);
            await openSentDetails(panel, "line-1");
            await flush(el);
            await userEvent.click(
              panel.shadowRoot!.querySelector<HTMLElement>("[data-sent-line-unserve]")!,
            );
            await flush(el);
            const dialog = order.shadowRoot!.querySelector<HTMLElement>("[data-serve-dialog]")!;
            const count = () => countShown(undoServedCount(order));
            const control = (name: string) => {
              if (name === "inc" || name === "dec") {
                return countButton(undoServedCount(order), name === "inc" ? 1 : -1);
              }
              return dialog
                .querySelector<HTMLElement>(`[data-serve-${name}]`)!
                .shadowRoot!.querySelector<HTMLButtonElement>("button")!;
            };
            expect(innerWidth).toBe(width);
            expect(dialog.hasAttribute("open")).toBe(true);
            expect(count()).toBe("3");
            expect(control("inc").disabled).toBe(true);
            for (const name of ["inc", "dec", "dismiss", "confirm"]) {
              const button = control(name);
              const rect = button.getBoundingClientRect();
              expect(button.checkVisibility()).toBe(true);
              expect(rect.width).toBeGreaterThanOrEqual(44);
              expect(rect.height).toBeGreaterThanOrEqual(44);
              expect(rect.left).toBeGreaterThanOrEqual(0);
              expect(rect.right).toBeLessThanOrEqual(width);
            }
            await userEvent.click(control("dec"));
            await flush(el);
            expect(count()).toBe("2");
            expect(control("inc").disabled).toBe(false);
            await expect
              .element(control("confirm"))
              .toHaveAccessibleName(locale === "es" ? "Deshacer 2" : "Undo 2");
            await expectNoA11yViolations(dialog);
            // One press: the dialog closes on it, so a second would land on whatever lies beneath.
            await userEvent.click(control("confirm"));
            await expect.poll(() => unmarkServed.mock.calls.length).toBe(1);
            expect(unmarkServed).toHaveBeenCalledExactlyOnceWith(
              "v1",
              [{ lineId: "line-1", quantity: "2" }],
              { submissionId: expect.any(String), expectedPartyRevision: 3 },
            );
          } finally {
            cleanupWidgets();
            setLocale("en");
            await page.viewport(oldWidth, oldHeight);
          }
        },
      );
    });

    describe("serving from the opened row", () => {
      /** Table 4 with a fired dish, of three unless given, none served, whose list follows each
       * serve. */
      async function openThree(
        locale: "en" | "es",
        quantity = "3.000",
        over: Parameters<typeof mountApp>[0] = {},
      ) {
        const state = structuredClone(orders);
        state.reminder = null;
        const row = state.groups[0]!.rows[0]!;
        row.quantity = quantity;
        const served = () => Number(row.servedQuantity);
        const markServed = vi.fn(async (_party: string, items: { quantity: string }[]) => {
          row.servedQuantity = (served() + Number(items[0]!.quantity)).toFixed(3);
          state.revision += 1;
          return { revision: state.revision };
        });
        const unmarkServed = vi.fn(async (_party: string, items: { quantity: string }[]) => {
          row.servedQuantity = (served() - Number(items[0]!.quantity)).toFixed(3);
          state.revision += 1;
          return { revision: state.revision };
        });
        const { el } = await mountApp({
          readCurrentOrders: vi.fn(async () => structuredClone(state)),
          markServed,
          unmarkServed,
          ...over,
        });
        await toFloor(el);
        setLocale(locale);
        await flush(el);
        emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
        await flush(el);
        const panel = await visiblePanel(tableOrder(el)!);
        const box = await openSentRow(panel, "line-1");
        const split = () => {
          const root = panel.shadowRoot!;
          return ["fired", "served"].map(
            (state) =>
              root
                .querySelector(`[data-${state}-line="line-1"] .row-name`)
                ?.textContent?.replace(/\s+/g, " ")
                .trim() ?? null,
          );
        };
        const serveOne = () => box.querySelector<HTMLButtonElement>('[data-sent-serve="one"]')!;
        return { el, panel, box, split, serveOne, markServed, unmarkServed };
      }

      afterEach(() => setLocale("en"));

      it("serves two of three by Serve 1 twice, one request a press, and Undo takes back the last", async () => {
        const { el, panel, box, split, serveOne, markServed, unmarkServed } = await openThree("en");
        expect(split()).toEqual(["Wine × 3", null]);
        const serves = [...box.querySelectorAll<HTMLButtonElement>("[data-sent-serve]")];
        expect(serves.map((button) => button.textContent!.trim())).toEqual(["Serve 1", "Serve 3"]);
        for (const button of serves) {
          expect(button.checkVisibility()).toBe(true);
          expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
          expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
        }

        await userEvent.click(serveOne());
        await flush(el, 6);
        expect(markServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 3 },
        );
        await expect.poll(split).toEqual(["Wine × 2", "Wine"]);

        await userEvent.click(serveOne());
        await flush(el, 6);
        expect(markServed).toHaveBeenCalledTimes(2);
        expect(markServed).toHaveBeenLastCalledWith("v1", [{ lineId: "line-1", quantity: "1" }], {
          submissionId: expect.any(String),
          expectedPartyRevision: 4,
        });
        await expect.poll(split).toEqual(["Wine", "Wine × 2"]);
        expect(
          [...box.querySelectorAll("[data-sent-serve]")].map((b) => b.textContent!.trim()),
        ).toEqual(["Serve 1"]);

        const toast = el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")!;
        expect(toast.open).toBe(true);
        if (panel.renderRoot.querySelector("[data-sent-more][data-open]"))
          await userEvent.keyboard("{Escape}");
        await userEvent.click(toast.querySelector<HTMLElement>("[data-undo-served]")!);
        await flush(el, 6);
        expect(unmarkServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 5 },
        );
        await expect.poll(split).toEqual(["Wine × 2", "Wine"]);
        expect(markServed).toHaveBeenCalledTimes(2);
        expect(toast.open).toBe(false);
      });

      /** The dishes whose sheet covers the order, sliding away included. */
      const openSheets = (panel: TillSentOrders) =>
        [...panel.renderRoot.querySelectorAll<WtRowActions>("[data-sent-dish-sheet]")]
          .filter((sheet) => sheet.shadowRoot!.querySelector("[popover]:popover-open") !== null)
          .map((sheet) => sheet.querySelector<HTMLElement>("[data-sent-row]")!.dataset.sentRow);
      const serveIn = (panel: TillSentOrders, kind: "one" | "rest") =>
        panel.renderRoot.querySelector<HTMLElement>(`li[data-open] [data-sent-serve="${kind}"]`)!;

      it.each([390, 1280])(
        "at %i wide, serving a dish's one portion closes its sheet, and Undo can be pressed",
        async (width) => {
          const { innerWidth: oldWidth, innerHeight: oldHeight } = window;
          onTestFinished(() => page.viewport(oldWidth, oldHeight));
          await page.viewport(width, 844);
          const { el, panel, split, serveOne, unmarkServed } = await openThree("en", "1.000", {
            smallScreen: width === 390,
          });
          await userEvent.click(serveOne());
          await expect.poll(split).toEqual([null, "Wine"]);
          await expect.poll(() => openSheets(panel)).toEqual([]);
          await userEvent.click(
            el.shadowRoot!.querySelector<HTMLElement>("[data-served-toast] [data-undo-served]")!,
          );
          await expect.poll(split).toEqual(["Wine", null]);
          expect(unmarkServed).toHaveBeenCalledOnce();
          expect(openSheets(panel)).toEqual([]);
        },
      );

      it("serving all that is left closes the sheet, and the served dish's own sheet then opens", async () => {
        const { panel, split } = await openThree("en");
        await userEvent.click(serveIn(panel, "rest"));
        await expect.poll(split).toEqual([null, "Wine × 3"]);
        await expect.poll(() => openSheets(panel)).toEqual([]);
        const sheet = await openSentDetails(panel, "line-1", "served");
        await panel.updateComplete;
        expect(openSheets(panel)).toEqual(["line-1"]);
        expect(sheet.querySelector("[data-sent-facts]")).toBeVisible();
      });

      it("keeps the sheet and its Serve buttons when the box refuses the serve", async () => {
        const { el, panel, split, serveOne } = await openThree("en", "1.000", {
          markServed: vi.fn().mockRejectedValue({ code: "server.internal" }),
        });
        await userEvent.click(serveOne());
        await flush(el, 6);
        expect(split()).toEqual(["Wine", null]);
        expect(openSheets(panel)).toHaveLength(1);
        expect(serveIn(panel, "one")).toBeVisible();
      });

      it("identifies the separate served portion in Spanish", async () => {
        const { el, panel, split, serveOne } = await openThree("es");
        expect(split()).toEqual(["Wine × 3", null]);
        expect(serveOne().textContent!.trim()).toBe(es["table.row_serve_n"].replace("{n}", "1"));
        await userEvent.click(serveOne());
        await flush(el, 6);
        await expect.poll(split).toEqual(["Wine × 2", "Wine"]);
        const served = panel.shadowRoot!.querySelector(
          '[data-served-line="line-1"] [data-sent-row]',
        );
        expect(served).toHaveAccessibleName(expect.stringContaining(es["table.row_served"]));
      });

      it("serves one of three by unfolding the row and opening one dish", async () => {
        const { el, panel, markServed } = await openThree("en");
        const root = panel.shadowRoot!;
        const row = root.querySelector<HTMLElement>(
          'li:not([data-sent-portion]) [data-sent-row="line-1"]',
        )!;
        expect(row.getAttribute("aria-expanded")).toBe("true");
        await userEvent.keyboard("{Escape}");
        await userEvent.click(root.querySelector<HTMLElement>('[data-sent-unfold="line-1"]')!);
        await panel.updateComplete;
        const portions = () => [...root.querySelectorAll<HTMLElement>("li[data-sent-portion]")];
        expect(portions()).toHaveLength(3);
        await userEvent.click(portions()[1]!.querySelector<HTMLElement>("[data-sent-row]")!);
        await panel.updateComplete;
        const open = root.querySelector<HTMLElement>("li[data-open]")!;
        expect(open.hasAttribute("data-sent-portion")).toBe(true);
        // Nothing of it served yet, so the dish's second line draws no count, as its closed row.
        expect(open.querySelector(".row-more")).toBeNull();
        expect(
          [...open.querySelectorAll("[data-sent-serve]")].map((each) => each.textContent!.trim()),
        ).toEqual(["Serve 1"]);
        expect(open.querySelector("[data-sent-more]")).not.toBeNull();
        await userEvent.click(open.querySelector<HTMLElement>('[data-sent-serve="one"]')!);
        await flush(el, 6);
        expect(markServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 3 },
        );
        await expect.poll(() => portions().length).toBe(2);
        expect(
          root
            .querySelector('[data-served-line="line-1"]:not([data-sent-portion]) .row-name')
            ?.textContent?.replace(/\s+/g, " ")
            .trim(),
        ).toBe("Wine");
        expect(
          root.querySelector('[data-sent-unfold="line-1"]')?.getAttribute("aria-expanded"),
        ).toBe("true");
      });

      /** Table 4's dish of three sent as three one-portion lines, the first served. Serving a line
       * makes it no longer movable, in its kitchen record as on its bill line, and the bill's lines
       * are read back at once but the current orders `late` ms later, as the app can draw them, so
       * for that time the served line would stand apart from the rest. With `served` 0 none is
       * served yet. */
      async function threeLines(late = 50, served = 1) {
        const state = structuredClone(orders);
        state.reminder = null;
        const first = state.groups[0]!.rows[0]!;
        const lineIds = ["line-1", "line-2", "line-3"];
        state.groups[0]!.rows = lineIds.map((lineId, index) => ({
          ...first,
          lineId,
          lineNo: index + 1,
          servedQuantity: index < served ? "1.000" : "0.000",
          servedAt: index < served ? "2026-09-28T19:55:00.000Z" : null,
          kitchen: {
            state: "queued",
            phase: "waiting",
            requestedAt: first.requestedAt,
            firedAt: first.firedAt,
            stationId: null,
            movable: index >= served,
          },
        }));
        const lines: TabLine[] = state.groups[0]!.rows.map((row) => ({
          ...tabLine,
          id: row.lineId,
          lineNo: row.lineNo,
          portion: true,
          priceQuantity: "1.000",
          unitPrecision: 0,
          sentAt: row.firedAt,
          firedAt: row.firedAt,
          state: row.kitchen!.state,
          servedAt: row.servedAt,
          movable: row.kitchen!.movable,
        }));
        let ordersLate = false;
        const markServed = vi.fn(async (_party: string, items: { lineId: string }[]) => {
          for (const { lineId } of items) {
            const row = state.groups[0]!.rows.find((each) => each.lineId === lineId)!;
            row.servedQuantity = "1.000";
            row.servedAt = "2026-09-28T20:00:00.000Z";
            row.kitchen!.movable = false;
            Object.assign(
              lines.find((line) => line.id === lineId)!,
              {
                servedAt: row.servedAt,
                movable: false,
              },
            );
          }
          state.revision += 1;
          ordersLate = true;
          return { revision: state.revision };
        });
        let billReply: Promise<void> | undefined;
        /** Another till's Undo of the first line's serve, whose bill's lines this till reads only
         * once `reply` settles. */
        const undoFirstOnPeer = (reply: Promise<void>) => {
          billReply = reply;
          const row = state.groups[0]!.rows[0]!;
          Object.assign(row, { servedAt: null, servedQuantity: "0.000" });
          row.kitchen!.movable = true;
          Object.assign(lines[0]!, { servedAt: null, movable: true });
          state.revision += 1;
        };
        /** What another till or the kitchen did to a dish: the bill's lines wait for `reply`. */
        const elsewhere = (
          lineId: string,
          row: Partial<CurrentOrders["ungrouped"][number]>,
          line: Partial<TabLine>,
          reply?: Promise<void>,
        ) => {
          billReply = reply;
          Object.assign(
            state.groups[0]!.rows.find((each) => each.lineId === lineId)!,
            row,
          );
          Object.assign(
            lines.find((each) => each.id === lineId)!,
            line,
          );
          state.revision += 1;
        };
        const { el } = await mountApp({
          getTabLines: vi.fn(async () => {
            await billReply;
            return { lines: structuredClone(lines), revision: 0 };
          }),
          readCurrentOrders: vi.fn(async () => {
            const read = structuredClone(state);
            if (ordersLate) await new Promise((resolve) => setTimeout(resolve, late));
            return read;
          }),
          markServed,
        });
        const order = await openPartyTable(el);
        const panel = await visiblePanel(order);
        return { el, order, panel, markServed, undoFirstOnPeer, elsewhere, state };
      }

      it("keeps an opened served portion open through another till's Undo when the current orders are read before the bill's lines", async () => {
        const { el, order, panel, undoFirstOnPeer } = await threeLines();
        const root = panel.shadowRoot!;
        await userEvent.click(root.querySelector<HTMLElement>('[data-sent-unfold="line-2"]')!);
        await panel.updateComplete;
        const served = await openSentRow(panel, "line-1", "served");
        const open = () =>
          root.querySelector("li[data-open] [data-sent-row]")?.getAttribute("data-sent-row") ??
          null;
        expect(open()).toBe("line-1");
        expect(served.querySelector("[data-sent-row]")).toHaveAccessibleName(
          expect.stringContaining("Served"),
        );
        let answerBill = () => {};
        undoFirstOnPeer(new Promise<void>((resolve) => (answerBill = resolve)));
        const between: (string | null)[] = [];
        try {
          window.dispatchEvent(new Event("focus"));
          await expect.poll(() => order.currentOrders?.revision).toBe(4);
          await flush(el);
          await panel.updateComplete;
          expect(panel.lines.find((line) => line.id === "line-1")?.servedAt).not.toBeNull();
          between.push(open());
        } finally {
          answerBill();
        }
        await expect
          .poll(() => panel.lines.find((line) => line.id === "line-1")?.servedAt)
          .toBeNull();
        await panel.updateComplete;
        expect({
          between,
          agreed: open(),
          portions: root.querySelectorAll("li[data-sent-portion]").length,
        }).toEqual({ between: ["line-1"], agreed: "line-1", portions: 3 });
      });

      it("keeps a row of three one-portion lines open after Serve 1 when the bill's lines are read before its current orders", async () => {
        const { el, order, panel, markServed } = await threeLines();
        const box = await openSentRow(panel, "line-2");
        const openRows = () =>
          [...panel.shadowRoot!.querySelectorAll<HTMLElement>("li[data-open]")].map((li) => [
            li.querySelector("[data-sent-row]")!.getAttribute("data-sent-row"),
            li.querySelector(".row-name")?.textContent!.replace(/\s+/g, " ").trim(),
            [...li.querySelectorAll("[data-sent-serve]")].map((b) => b.textContent!.trim()),
          ]);
        expect(openRows()).toEqual([["line-2", "Wine × 2", ["Serve 1", "Serve 2"]]]);

        await userEvent.click(box.querySelector<HTMLButtonElement>('[data-sent-serve="one"]')!);
        await expect.poll(() => order.currentOrders?.revision).toBe(4);
        await flush(el);
        await panel.updateComplete;
        expect(markServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-2", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 3 },
        );
        expect(openRows()).toEqual([["line-3", "Wine", ["Serve 1"]]]);
      });

      type Lines = Awaited<ReturnType<typeof threeLines>>;
      const servedAt = "2026-09-28T19:59:00.000Z";
      const servedElsewhere = ({ elsewhere }: Lines, lineId: string, reply?: Promise<void>) =>
        elsewhere(
          lineId,
          { servedAt, servedQuantity: "1.000" },
          { servedAt, movable: false },
          reply,
        );
      const readyInKitchen = ({ elsewhere, state }: Lines, lineId: string) => {
        const { kitchen } = state.groups[0]!.rows.find((each) => each.lineId === lineId)!;
        elsewhere(
          lineId,
          { readyAt: servedAt, kitchen: { ...kitchen!, state: "ready", movable: false } },
          { state: "ready", movable: false },
        );
      };
      const readAgain = async ({ el, order, panel, state }: Lines) => {
        window.dispatchEvent(new Event("focus"));
        await expect.poll(() => order.currentOrders?.revision).toBe(state.revision);
        await flush(el);
        await panel.updateComplete;
      };
      const openSheet = ({ panel }: Lines) => {
        const sheet = panel.renderRoot.querySelector("li[data-open] [data-sent-more][data-open]");
        return {
          dish: sheet?.getAttribute("sheet-label"),
          filled: sheet?.querySelector("[data-sent-facts]") != null,
          serves: [...(sheet?.querySelectorAll("[data-sent-serve]") ?? [])].map((button) =>
            button.textContent!.trim(),
          ),
        };
      };
      const oneLeft = { dish: "Wine", filled: true, serves: ["Serve 1"] };

      it("keeps the sheet filled when the orders are read again while Serve 1 is being sent", async () => {
        const view = await threeLines();
        const { panel, markServed } = view;
        const serve = markServed.getMockImplementation()!;
        let answer = () => {};
        const answered = new Promise<void>((resolve) => (answer = resolve));
        markServed.mockImplementationOnce(async (...sent) => {
          const result = await serve(...sent);
          await answered;
          return result;
        });
        await openSentRow(panel, "line-2");
        try {
          await userEvent.click(serveIn(panel, "one"));
          await readAgain(view);
          expect({ busy: panel.busy, ...openSheet(view) }).toEqual({ busy: true, ...oneLeft });
        } finally {
          answer();
        }
        await expect.poll(() => panel.busy).toBe(false);
        expect(openSheet(view)).toEqual(oneLeft);
      });

      it("keeps the sheet filled after Serve 1 while the bill is read before the orders", async () => {
        const view = await threeLines(500);
        const { el, order, panel } = view;
        await openSentRow(panel, "line-2");
        await userEvent.click(serveIn(panel, "one"));
        await expect
          .poll(() => panel.lines.find((line) => line.id === "line-2")?.servedAt)
          .not.toBeNull();
        await flush(el);
        await panel.updateComplete;
        expect(order.currentOrders?.revision).toBe(3);
        expect(openSheet(view).filled).toBe(true);
        await expect.poll(() => order.currentOrders?.revision).toBe(4);
        await flush(el);
        expect(openSheet(view)).toEqual(oneLeft);
      });

      it.each([
        ["another till serves the second dish", (view: Lines) => servedElsewhere(view, "line-3")],
        ["the kitchen readies the first dish", (view: Lines) => readyInKitchen(view, "line-2")],
      ])("keeps the sheet filled with the dish left in its row when %s", async (_what, change) => {
        const view = await threeLines();
        await openSentRow(view.panel, "line-2");
        change(view);
        await readAgain(view);
        expect(openSheet(view)).toEqual(oneLeft);
      });

      it("follows a joined twin when another till serves the original dish, and closes once the twin is served", async () => {
        const view = await threeLines();
        readyInKitchen(view, "line-2");
        await readAgain(view);
        await openSentRow(view.panel, "line-2");
        expect(openSheet(view)).toEqual(oneLeft);
        readyInKitchen(view, "line-3");
        await readAgain(view);
        expect(openSheet(view)).toEqual({
          dish: expect.stringMatching(/^Wine\s×\s2$/),
          filled: true,
          serves: ["Serve 1", "Serve 2"],
        });
        servedElsewhere(view, "line-2");
        await readAgain(view);
        expect(openSheet(view)).toEqual(oneLeft);
        servedElsewhere(view, "line-3");
        await readAgain(view);
        expect(view.panel.renderRoot.querySelector("li[data-open]")).toBeNull();
      });

      it.each([
        ["the joined twin", "line-3", true],
        ["the opened dish", "line-2", true],
        ["a twin there from the start", "line-3", false],
      ])(
        "closes once the opened dish is served after %s was given a note",
        async (_who, noted, joins) => {
          const view = await threeLines();
          if (joins) {
            readyInKitchen(view, "line-2");
            await readAgain(view);
          }
          await openSentRow(view.panel, "line-2");
          if (joins) {
            readyInKitchen(view, "line-3");
            await readAgain(view);
          }
          view.elsewhere(noted, {}, { note: "no ice" });
          await readAgain(view);
          expect(openSheet(view)).toEqual(oneLeft);
          servedElsewhere(view, "line-2");
          await readAgain(view);
          expect(view.panel.renderRoot.querySelector("li[data-open]")).toBeNull();
        },
      );

      it("keeps the sheet filled when the row of three splits twice, its orders read before the bill", async () => {
        const view = await threeLines(50, 0);
        const { el, panel } = view;
        await openSentRow(panel, "line-1");
        let answerBill = () => {};
        const reply = new Promise<void>((resolve) => (answerBill = resolve));
        servedElsewhere(view, "line-3", reply);
        view.elsewhere("line-2", {}, { note: "no ice" }, reply);
        try {
          await readAgain(view);
          expect(openSheet(view).filled).toBe(true);
        } finally {
          answerBill();
        }
        await expect
          .poll(() => panel.lines.find((line) => line.id === "line-2")?.note)
          .toBe("no ice");
        await flush(el);
        await panel.updateComplete;
        expect(openSheet(view)).toEqual(oneLeft);
      });

      it("fills the sheet again once the orders can be read after a read of them failed", async () => {
        const view = await threeLines();
        const { el, order, panel } = view;
        await openSentRow(panel, "line-2");
        order.currentOrdersUnread = true;
        await flush(el);
        await panel.updateComplete;
        order.currentOrdersUnread = false;
        await flush(el);
        await panel.updateComplete;
        expect(openSheet(view)).toEqual({
          dish: expect.stringMatching(/^Wine\s×\s2$/),
          filled: true,
          serves: ["Serve 1", "Serve 2"],
        });
      });

      it("asks once for a dish the screen does not take, however often it is drawn", async () => {
        const view = await threeLines();
        const { panel } = view;
        await openSentRow(panel, "line-2");
        const refuse = vi.fn((event: Event) => event.stopImmediatePropagation());
        panel.addEventListener("sent-line-info", refuse, true);
        servedElsewhere(view, "line-3");
        await readAgain(view);
        for (let draw = 0; draw < 5; draw += 1) {
          panel.requestUpdate();
          await panel.updateComplete;
        }
        expect(refuse).toHaveBeenCalledOnce();
      });

      it.each([
        {
          said: "cancels both dishes when an identical one joins the open row",
          served: 0,
          action: "void",
          event: "cancel-item",
          sent: { lineId: "line-2", lineIds: ["line-2", "line-3"] },
        },
        {
          said: "keeps the which-part step when an identical dish joins the open row, and discounts both",
          served: 1,
          action: "comp",
          then: '[data-sent-part="unserved"]',
          event: "adjust",
          sent: { target: { lineIds: ["line-2", "line-3"] } },
        },
      ])("$said", async ({ served, then, action, event, sent }) => {
        const view = await threeLines(50, served);
        const { el, order, panel } = view;
        const press = async (selector: string) => {
          await userEvent.click(panel.renderRoot.querySelector(`li[data-open] ${selector}`)!);
          await flush(el);
          await panel.updateComplete;
        };
        readyInKitchen(view, "line-2");
        await readAgain(view);
        await openSentRow(panel, "line-2");
        if (then) await press(`[data-sent-line-${action}]`);
        readyInKitchen(view, "line-3");
        await readAgain(view);
        expect(openSheet(view).dish).toMatch(/^Wine\s×\s2$/);
        const sentOn: unknown[] = [];
        order.addEventListener(event, (raised) =>
          sentOn.push((raised as CustomEvent<unknown>).detail),
        );
        await press(then ?? `[data-sent-line-${action}]`);
        expect(sentOn).toMatchObject([sent]);
      });

      it.each(["pointer", "keyboard"] as const)(
        "by %s, Serve 1 keeps the sheet while another line's portion is left, and closes it on the last",
        async (by) => {
          const { panel, markServed } = await threeLines();
          await openSentRow(panel, "line-2");
          const serve = async () => {
            if (by === "pointer") return userEvent.click(serveIn(panel, "one"));
            serveIn(panel, "one").focus();
            await userEvent.keyboard("{Enter}");
          };
          await serve();
          await expect.poll(() => panel.busy).toBe(false);
          await expect
            .poll(() =>
              panel.renderRoot
                .querySelector("li[data-open] [data-sent-row]")
                ?.getAttribute("data-sent-row"),
            )
            .toBe("line-3");
          await panel.updateComplete;
          expect(openSheets(panel)).toHaveLength(1);
          expect(serveIn(panel, "one")).toBeVisible();

          await serve();
          await expect.poll(() => markServed.mock.calls.length).toBe(2);
          await expect.poll(() => openSheets(panel)).toEqual([]);
          await expect.poll(() => panel.busy).toBe(false);
          const row = panel.renderRoot.querySelector<HTMLElement>("[data-served] [data-sent-row]")!;
          expect(row).toHaveAccessibleName(/^Wine\s×\s3 /);
          expect(openSheets(panel)).toEqual([]);
          if (by === "keyboard")
            await expect.poll(() => (panel.renderRoot as ShadowRoot).activeElement).toBe(row);
        },
      );

      it("closes the sheet of one portion served from an unfolded row", async () => {
        const { panel } = await threeLines();
        const root = panel.renderRoot;
        await userEvent.click(root.querySelector<HTMLElement>('[data-sent-unfold="line-2"]')!);
        await panel.updateComplete;
        await userEvent.click(
          root.querySelector<HTMLElement>('[data-sent-portion] [data-sent-row="line-3"]')!,
        );
        await panel.updateComplete;
        await userEvent.click(serveIn(panel, "one"));
        await expect.poll(() => openSheets(panel)).toEqual([]);
        await expect.poll(() => panel.busy).toBe(false);
        expect(root.querySelector('[data-served-line="line-1"] .row-name')!.textContent).toContain(
          "2",
        );
        expect(openSheets(panel)).toEqual([]);
      });

      it("paints an unfolded dish's box in every frame between Serve 1 and its current orders", async () => {
        // Long enough for the test browser, whose frames come 13 to 120 ms apart, to draw several.
        const { el, order, panel } = await threeLines(500);
        const root = panel.shadowRoot!;
        await userEvent.click(root.querySelector<HTMLElement>('[data-sent-unfold="line-2"]')!);
        await panel.updateComplete;
        const serving = () =>
          root
            .querySelector<HTMLElement>('[data-sent-portion] [data-sent-row="line-3"]')
            ?.closest("li");
        await userEvent.click(serving()!.querySelector<HTMLElement>("[data-sent-row]")!);
        await panel.updateComplete;
        await userEvent.click(
          root.querySelector<HTMLElement>('li[data-open] [data-sent-serve="one"]')!,
        );
        // What is drawn at an animation frame is what that frame paints: sample each frame until
        // the current orders arrive, and keep those drawn from the new lines and the old orders.
        const between: [boolean, boolean | undefined][] = [];
        for (let frame = 0; frame < 600 && order.currentOrders?.revision === 3; frame += 1) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const served = panel.lines.find((line) => line.id === "line-3")?.servedAt ?? null;
          if (served !== null && order.currentOrders?.revision === 3)
            between.push([
              serving()?.hasAttribute("data-open") === true,
              serving()?.querySelector<HTMLButtonElement>('[data-sent-serve="one"]')?.disabled,
            ]);
        }
        expect(between.length).toBeGreaterThan(0);
        // Drawn, its Serve 1 disabled while the list is busy with the serve.
        expect(between).toEqual(between.map(() => [true, true]));
        await expect.poll(() => order.currentOrders?.revision).toBe(4);
        await flush(el);
        await panel.updateComplete;
        await expect.poll(() => openSheets(panel)).toEqual([]);
        expect(root.querySelector("li[data-open]")).toBeNull();
        const served = root.querySelector("[data-served-line]:not([data-sent-portion])")!;
        expect(served.querySelector("[data-sent-row]")).toHaveAccessibleName(
          /^Wine\s×\s2 .*Served/,
        );
      });
    });

    async function visiblePanel(order: TillTableOrderScreen): Promise<TillSentOrders> {
      await order.updateComplete;
      await showView(order, "order", { ifShown: true });
      const panel = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
      await panel.updateComplete;
      return panel;
    }
    it.each(["till", "phone-portrait"] as const)(
      "a native %s held-heading reorder sends every bill's groups once and refreshes their positions",
      async (formFactor) => {
        let moved = false;
        const held = (id: string, position: number, displayNumber: number, billId: string) => ({
          ...orders.groups[0]!,
          id,
          position,
          displayNumber,
          state: "held" as const,
          firedAt: null,
          rows: orders.groups[0]!.rows.map((row) => ({
            ...row,
            lineId: `${id}-food`,
            workingOrderId: billId,
            released: false,
            requestedAt: null,
            firedAt: null,
          })),
        });
        const read = (): CurrentOrders => ({
          ...orders,
          revision: moved ? 4 : 3,
          reminder: null,
          nextDisplayNumber: 32,
          groups: [
            held("g2", moved ? 3 : 2, 12, "wo-4"),
            held("g3", moved ? 2 : 3, 31, "wo-check"),
            held("g4", 4, 4, "wo-4"),
          ],
        });
        const { el } = await mountApp({
          getTill: vi.fn().mockResolvedValue(till),
          readCurrentOrders: vi.fn(async () => read()),
          listGroups: vi.fn(async () => ({
            revision: read().revision,
            groups: read().groups.map((group) => ({
              ...group,
              courseIds: [],
              lineIds: group.rows.map((row) => row.lineId),
              summary: group.rows[0]!.name,
            })),
            printProblems: [],
          })),
          reorderGroups: vi.fn(async () => {
            moved = true;
            return { revision: 4 };
          }),
          smallScreen: formFactor === "phone-portrait",
        });
        const order = await openPartyTable(el);
        const panel = await visiblePanel(order);
        const more = panel.shadowRoot!.querySelector<
          HTMLElement & { updateComplete: Promise<unknown> }
        >('[data-group-more="g2"]')!;
        await more.updateComplete;
        await userEvent.click(more.shadowRoot!.querySelector<HTMLButtonElement>("button")!);
        await userEvent.click(more.querySelector<HTMLElement>("[data-group-later]")!);
        await flush(el);
        expect(api.reorderGroups).toHaveBeenCalledExactlyOnceWith("v1", ["g3", "g2", "g4"], {
          submissionId: expect.any(String),
          expectedPartyRevision: 3,
        });
        expect(tableOrder(el)!.currentOrders!.revision).toBe(4);
        expect(
          tableOrder(el)!.groups.map((group) => [group.id, group.position, group.displayNumber]),
        ).toEqual([
          ["g2", 3, 12],
          ["g3", 2, 31],
          ["g4", 4, 4],
        ]);
        expect(banner(el)).toBeNull();
      },
    );
    it.each(["till", "phone-portrait"] as const)(
      "a native %s opened row's Serve 1 serves once and Undo sends that accepted quantity",
      async (formFactor) => {
        const { el } = await mountApp({
          getTill: vi.fn().mockResolvedValue(till),
          readCurrentOrders: vi.fn().mockResolvedValue(orders),
          smallScreen: formFactor === "phone-portrait",
        });
        const order = await openPartyTable(el);
        const panel = await visiblePanel(order);
        const target = await sentServeButton(panel, "line-1", "one");
        expect(target.checkVisibility()).toBe(true);
        await userEvent.click(target);
        await flush(el);
        expect(api.markServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 3 },
        );
        const toast = el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")!;
        expect(toast.open).toBe(true);
        if (panel.renderRoot.querySelector("[data-sent-more][data-open]"))
          await userEvent.keyboard("{Escape}");
        await userEvent.click(toast.querySelector<HTMLElement>("[data-undo-served]")!);
        await flush(el);
        expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 4 },
        );
        expect(toast.open).toBe(false);
      },
    );
    it("a held-group native Fire reaches the API only after its table confirmation", async () => {
      const held = {
        ...orders.groups[0]!,
        id: "g2",
        state: "held" as const,
        firedAt: null,
        rows: orders.groups[0]!.rows.map((row) => ({
          ...row,
          released: false,
          requestedAt: null,
          firedAt: null,
        })),
      };
      const group: OrderGroup = { ...held, courseIds: [], lineIds: ["line-1"], summary: "Wine ×1" };
      const { el } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue({ ...orders, reminder: null, groups: [held] }),
        listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [group], printProblems: [] }),
      });
      const order = await openPartyTable(el);
      const panel = await visiblePanel(order);
      await userEvent.click(
        panel.shadowRoot!.querySelector<HTMLElement>('[data-group-fire="g2"]')!,
      );
      await flush(el);
      expect(api.fireGroup).not.toHaveBeenCalled();
      const dialog = order.shadowRoot!.querySelector<HTMLElement>("[data-fire-dialog]")!;
      expect(dialog.hasAttribute("open")).toBe(true);
      expect(dialog.textContent).toContain("Wine ×1");
      await userEvent.click(dialog.querySelector<HTMLElement>("[data-fire-confirm]")!);
      await flush(el);
      expect(api.fireGroup).toHaveBeenCalledExactlyOnceWith(
        "v1",
        "g2",
        {
          submissionId: expect.any(String),
          expectedPartyRevision: 3,
        },
        { signal: expect.any(AbortSignal) },
      );
    });
    it("shows ready food on its row, and again on re-entering the same bill", async () => {
      const ready = {
        ...orders,
        reminder: null,
        groups: orders.groups.map((group) => ({
          ...group,
          rows: group.rows.map((row) => ({ ...row, readyAt: "2026-09-28T20:14:00Z" })),
        })),
      };
      const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(ready) });
      const first = await openPartyTable(el);
      const panel = await visiblePanel(first);
      const readyOn = (sent: TillSentOrders) =>
        sent.shadowRoot!.querySelector<HTMLElement>('[data-fired-line="line-1"] .row-ready');
      expect(readyOn(panel)!.checkVisibility()).toBe(true);
      expect(readyOn(panel)!.textContent!.trim()).toMatch(/^Ready /);
      expect(panel.shadowRoot!.querySelectorAll('[aria-expanded="false"]').length).toBeGreaterThan(
        0,
      );
      expect(panel.shadowRoot!.querySelector('[aria-expanded="true"], [data-open]')).toBeNull();
      emit(first, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
      await flush(el);
      const reopened = tableOrder(el)!;
      await reopened.updateComplete;
      const next = reopened.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
      await next.updateComplete;
      expect(readyOn(next)!.checkVisibility()).toBe(true);
      expect(readyOn(next)!.textContent!.trim()).toMatch(/^Ready /);
      expect(next.shadowRoot!.querySelectorAll('[aria-expanded="false"]').length).toBeGreaterThan(
        0,
      );
      expect(next.shadowRoot!.querySelector('[aria-expanded="true"], [data-open]')).toBeNull();
      expect(api.markServed).not.toHaveBeenCalled();
    });
  });

  describe("serve Undo", () => {
    const notice = (el: TillApp) => el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")!;
    const undo = (el: TillApp) => notice(el).querySelector<HTMLElement>("[data-undo-served]")!;
    const items = [{ lineId: "line-1", quantity: "1" }];
    async function served(over: Record<string, unknown> = {}) {
      const { el, host } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue(orders),
        ...over,
      });
      const order = await openPartyTable(el);
      emit(order, "serve-lines", { items });
      await flush(el);
      expect(notice(el).open).toBe(true);
      return { el, order, host };
    }

    it("never offers success feedback for a refused serve", async () => {
      const { el } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue(orders),
        markServed: vi
          .fn()
          .mockRejectedValue({ code: "party.out_of_date", partyId: "v1", revision: 4 }),
      });
      const order = await openPartyTable(el);
      emit(order, "serve-lines", { items });
      await flush(el);
      expect(api.markServed).toHaveBeenCalledOnce();
      expect(notice(el).open).toBe(false);
      expect(banner(el)?.textContent).toContain(t("party.changed").replace("{table}", "4"));
      expect(api.unmarkServed).not.toHaveBeenCalled();
    });

    it("preserves the accepted receipt when its refresh fails", async () => {
      const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(orders) });
      const order = await openPartyTable(el);
      vi.mocked(api.readCurrentOrders).mockRejectedValue(new TypeError("offline"));
      emit(order, "serve-lines", { items });
      await flush(el);
      expect(api.markServed).toHaveBeenCalledOnce();
      expect(tableOrder(el)!.currentOrdersUnread).toBe(true);
      expect(notice(el).open).toBe(true);
      undo(el).click();
      await flush(el);
      expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith("v1", items, {
        submissionId: expect.any(String),
        expectedPartyRevision: 4,
      });
    });

    it("undoes a multi-line command once and cannot reuse its retained button", async () => {
      const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(orders) });
      const order = await openPartyTable(el);
      const all = [
        { lineId: "line-1", quantity: "0.5" },
        { lineId: "line-9", quantity: "2" },
      ];
      emit(order, "serve-lines", { items: all });
      await flush(el);
      expect(notice(el).open).toBe(true);
      const button = undo(el);
      button.click();
      button.click();
      await flush(el);
      button.click();
      await flush(el);
      expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith("v1", all, {
        submissionId: expect.any(String),
        expectedPartyRevision: 4,
      });
      expect(notice(el).open).toBe(false);
    });

    it("retains a refused Undo for retry while the receipt is still current", async () => {
      const unmarkServed = vi
        .fn()
        .mockRejectedValueOnce({ code: "party.out_of_date", partyId: "v1", revision: 5 })
        .mockResolvedValue({ revision: 6 });
      const { el } = await served({ unmarkServed });
      undo(el).click();
      await flush(el);
      expect(unmarkServed).toHaveBeenCalledOnce();
      expect(notice(el).open).toBe(true);
      expect(banner(el)?.textContent).toContain(t("party.changed").replace("{table}", "4"));
      undo(el).click();
      await flush(el);
      expect(unmarkServed).toHaveBeenCalledTimes(2);
      expect(notice(el).open).toBe(false);
    });

    it("expires after five seconds, including a stale button held beyond the deadline", async () => {
      vi.useFakeTimers();
      try {
        const { el } = await served();
        const button = undo(el);
        await vi.advanceTimersByTimeAsync(4_999);
        await el.updateComplete;
        expect(notice(el).open).toBe(true);
        await vi.advanceTimersByTimeAsync(1);
        await el.updateComplete;
        expect(notice(el).open).toBe(false);
        button.click();
        await flush(el);
        expect(api.unmarkServed).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("a later accepted serve replaces both the command and the deadline", async () => {
      vi.useFakeTimers();
      try {
        const { el, order } = await served();
        const old = undo(el);
        await vi.advanceTimersByTimeAsync(3_000);
        emit(order, "serve-lines", { items: [{ lineId: "line-1", quantity: "0.25" }] });
        await flush(el);
        old.click();
        await flush(el);
        expect(api.unmarkServed).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(2_000);
        await el.updateComplete;
        expect(notice(el).open).toBe(true);
        undo(el).click();
        await flush(el);
        expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "0.25" }],
          {
            submissionId: expect.any(String),
            expectedPartyRevision: 4,
          },
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it.each(["floor", "bill", "api", "detach"] as const)(
      "cannot undo after leaving through %s",
      async (where) => {
        const { el, order } = await served();
        const button = undo(el);
        const original = api;
        if (where === "floor") {
          emit(order, "back-to-floor");
          await waitForTableExit(el);
        } else if (where === "bill") emit(order, "take-payment", { workingOrderId: "wo-check" });
        else if (where === "api") el.api = stubApi();
        else el.remove();
        await flush(el);
        button.click();
        await flush(el);
        expect(original.unmarkServed).not.toHaveBeenCalled();
        expect(notice(el)?.open ?? false).toBe(false);
      },
    );

    it.each(["floor", "bill", "api", "logout", "detach"] as const)(
      "does not publish a late successful serve after %s",
      async (where) => {
        let accept!: (answer: { revision: number }) => void;
        const markServed = vi.fn(
          () =>
            new Promise<{ revision: number }>((resolve) => {
              accept = resolve;
            }),
        );
        const { el } = await mountApp({
          readCurrentOrders: vi.fn().mockResolvedValue(orders),
          markServed,
        });
        const order = await openPartyTable(el);
        emit(order, "serve-lines", { items });
        await flush(el);
        expect(markServed).toHaveBeenCalledOnce();
        if (where === "floor") {
          emit(order, "back-to-floor");
          await waitForTableExit(el);
        } else if (where === "bill") emit(order, "take-payment", { workingOrderId: "wo-check" });
        else if (where === "api") el.api = stubApi();
        else if (where === "logout") emit(order, "logout");
        else el.remove();
        await flush(el);
        accept({ revision: 44 });
        await flush(el);
        expect(notice(el)?.open ?? false).toBe(false);
        expect(order.party?.revision).not.toBe(44);
      },
    );

    it("cannot undo through an API replaced during its pre-command wait", async () => {
      const { el } = await served();
      const original = api;
      undo(el).click();
      const replacement = stubApi();
      el.api = replacement;
      await flush(el);
      expect(original.unmarkServed).not.toHaveBeenCalled();
      expect(replacement.unmarkServed).not.toHaveBeenCalled();
      expect(notice(el).open).toBe(false);
    });

    it("offers Undo as the only action after serving", async () => {
      const { el } = await served();
      expect(notice(el).shadowRoot!.querySelector("button")).toBeNull();
      await expect.element(undo(el)).toHaveAccessibleName("Undo");
    });

    describe.each(["light", "dark"] as const)("accessibility in %s", (theme) => {
      it.each([
        ["en", 390],
        ["es", 390],
        ["en", 1280],
        ["es", 1280],
      ] as const)("uses readable controls and a native Undo in %s at %s", async (locale, width) => {
        const oldWidth = innerWidth,
          oldHeight = innerHeight;
        await page.viewport(width, 844);
        try {
          const { el, host } = await served();
          host.setAttribute("data-theme", theme);
          document.body.style.background = getComputedStyle(host).backgroundColor;
          document.documentElement.style.background = getComputedStyle(host).backgroundColor;
          setLocale(locale);
          await flush(el);
          const toast = notice(el);
          await toast.updateComplete;
          const native = toast.querySelector<HTMLButtonElement>("button[data-undo-served]")!;
          const bar = toast.shadowRoot!.querySelector<HTMLElement>('[part="toast"]')!;
          expect(innerWidth).toBe(width);
          expect(getComputedStyle(bar).backgroundColor).toBe("rgb(35, 31, 32)");
          expect(getComputedStyle(native).color).toBe("rgb(127, 211, 234)");
          await expect.element(native).toHaveAccessibleName(locale === "es" ? "Deshacer" : "Undo");
          expect(toast.message).toBe(locale === "es" ? "Wine · Servido" : "Wine · Served");
          const rect = toast.getBoundingClientRect();
          expect(rect.left).toBeGreaterThanOrEqual(0);
          expect(rect.right).toBeLessThanOrEqual(width);
          expect(native.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
          expect(native.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
          await expectNoA11yViolations(toast);
          await userEvent.click(native);
          await flush(el);
          expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith("v1", items, {
            submissionId: expect.any(String),
            expectedPartyRevision: 4,
          });
          expect(notice(el).open).toBe(false);
        } finally {
          setLocale("en");
          await page.viewport(oldWidth, oldHeight);
        }
      });
    });

    it("does not serve through an API replaced during the pre-command wait", async () => {
      const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(orders) });
      const order = await openPartyTable(el);
      const original = api;
      emit(order, "serve-lines", { items });
      const replacement = stubApi();
      el.api = replacement;
      await flush(el);
      expect(original.markServed).not.toHaveBeenCalled();
      expect(replacement.markServed).not.toHaveBeenCalled();
      expect(notice(el).open).toBe(false);
    });
  });

  it("the retained held-line command uses the source bill after switching to it", async () => {
    const heldOnCheck: CurrentOrders = {
      hasGroups: true,
      nextDisplayNumber: 2,
      retainedCourses: [],
      revision: 3,
      reminder: null,
      groups: [
        {
          id: "g1",
          position: 1,
          displayNumber: 1,
          numberPartyId: "v1",
          state: "held",
          firedAt: null,
          remindAt: null,
          sentAt: "2026-09-28T20:02:00.000Z",
          sentBy: "Ana",
          rows: [
            {
              billStatus: "open",
              netAmount: "12.00",
              readyAt: null,
              requestedAt: null,
              firedAt: null,
              lineId: "line-9",
              workingOrderId: "wo-check",
              lineNo: 1,
              courseId: null,
              name: "Pulpo",
              quantity: "1.000",
              unitPrecision: 0,
              servedQuantity: "0.000",
              servedAt: null,
              released: false,
              kitchen: null,
              note: null,
              extras: [],
            },
          ],
        },
      ],
      ungrouped: [],
    };
    const moveLinesToGroup = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue(heldOnCheck),
      listGroups: vi.fn().mockResolvedValue({
        revision: 3,
        groups: [
          {
            courseIds: [],
            id: "g1",
            position: 1,
            displayNumber: 1,
            numberPartyId: "v1",
            state: "held",
            firedAt: null,
            remindAt: null,
            lineIds: ["line-9"],
            summary: "1 × Pulpo",
          },
        ],
        printProblems: [],
      }),
      moveLinesToGroup,
    });
    let order = await openPartyTable(el);

    expect(order.shadowRoot!.querySelector('[data-move-line="line-9"]')).toBeNull();
    await switchToBill(order, "wo-check");
    await flush(el);
    order = tableOrder(el)!;
    expect(order.orderId).toBe("wo-check");
    const reads = vi.mocked(api.readCurrentOrders).mock.calls.length;
    expect(order.shadowRoot!.querySelector('[data-move-line="line-9"]')).toBeNull();
    emit(order, "move-group-line", {
      lineId: "line-9",
      quantity: "1.000",
      target: "new",
      expectedEdits: [{ ...order.billEdit! }],
    });
    await flush(el);

    expect(moveLinesToGroup).toHaveBeenCalledExactlyOnceWith(
      "v1",
      [{ lineId: "line-9", quantity: "1.000" }],
      "new",
      {
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
        expectedEdits: [
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      },
    );
    expect(api.readCurrentOrders).toHaveBeenCalledTimes(reads + 1);
    expect(banner(el)).toBeNull();
  });

  it("says a refused serve in its own words and reads Current orders again", async () => {
    const { el } = await mountApp({
      ...noCurrentOrders(),
      markGroupServed: vi.fn().mockRejectedValue({ code: "group.line_held" }),
    });
    const order = await openPartyTable(el);
    const reads = vi.mocked(api.readCurrentOrders).mock.calls.length;

    emit(order, "serve-group", { groupId: "g1" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("group.line_held"));
    expect(api.readCurrentOrders).toHaveBeenCalledTimes(reads + 1);
  });

  it("says a snooze refused for a group that is not the one waiting in its own words, and reads Current orders again", async () => {
    const { el } = await mountApp({
      ...noCurrentOrders(),
      snoozeGroup: vi.fn().mockRejectedValue({ code: "group.not_waiting" }),
    });
    const order = await openPartyTable(el);
    const reads = vi.mocked(api.readCurrentOrders).mock.calls.length;

    emit(order, "snooze-group", { groupId: "g2", minutes: 5 });
    await flush(el);

    expect(banner(el)!.textContent).toContain("Only the next group to fire can be snoozed.");
    expect(api.readCurrentOrders).toHaveBeenCalledTimes(reads + 1);
  });
});

describe("one held dish Fire now app command", () => {
  it("fires only the named dish and refreshes the party revision", async () => {
    const fireHeldLine = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({ fireHeldLine });
    const order = await openPartyTable(el);
    emit(order, "fire-held-line", { lineId: "line-steak" });
    await flush(el);
    expect(fireHeldLine).toHaveBeenCalledExactlyOnceWith(
      "v1",
      "line-steak",
      {
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(tableOrder(el)!.party?.revision).toBe(4);
    expect(banner(el)).toBeNull();
  });

  it("refreshes a raced party but never fires a second time", async () => {
    const fireHeldLine = vi.fn().mockRejectedValue({ code: "party.out_of_date" });
    const { el } = await mountApp({ fireHeldLine });
    const order = await openPartyTable(el);
    const reads = vi.mocked(api.getTablesState).mock.calls.length;
    emit(order, "fire-held-line", { lineId: "line-steak" });
    await flush(el);
    expect(fireHeldLine).toHaveBeenCalledOnce();
    expect(api.getTablesState).toHaveBeenCalledTimes(reads + 1);
    expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
  });

  it("says a dish cancelled in full has nothing to send", async () => {
    const fireHeldLine = vi.fn().mockRejectedValue({ code: "group.line_cancelled" });
    const { el } = await mountApp({ fireHeldLine });
    const order = await openPartyTable(el);
    emit(order, "fire-held-line", { lineId: "line-steak" });
    await flush(el);
    expect(fireHeldLine).toHaveBeenCalledOnce();
    expect(banner(el)!.textContent).toContain(codeMessage("group.line_cancelled"));
  });
});
