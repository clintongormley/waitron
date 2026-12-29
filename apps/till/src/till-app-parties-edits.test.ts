import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { waitForTableExit } from "../test/open-test-table.js";
import {
  openPartyMenu,
  openTableMenu,
} from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { describe, expect, it, vi } from "vitest";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import { page, userEvent } from "vitest/browser";
import { TillApp } from "./till-app.js";
import { t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCloseWithoutPaying } from "./widgets/close-without-paying-screen.js";
import type { CloseWithoutPayingView } from "./api/client.js";
import { billLabel } from "./state/bill-state.js";
import {
  table,
  seated,
  table4,
  table7,
  table9,
  tabBill,
  checkBill,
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
  openPartyTable,
  held,
  NO_BILLS,
  oneBill,
} from "../test/party-app-fixture.js";

function idleActivity() {
  return {
    configure: vi.fn(),
    noteInteraction: vi.fn(),
    reacquire: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

const signOutIdle = (activity: ReturnType<typeof idleActivity>) =>
  (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();

const updateBar = (el: TillApp) => el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]");

describe("till-app: a box update while a bill request still waits for the server", () => {
  it("shows the bar instead of reloading after an idle sign-out", async () => {
    const activity = idleActivity();
    const reload = vi.fn();
    const requestBill = vi.fn(() => new Promise(() => {}));
    const { el } = await mountApp({ requestBill }, { reload, sessionActivity: activity as never });
    emit(await openPartyTable(el), "request-bill", { requested: true });
    await flush(el);
    expect(requestBill).toHaveBeenCalledOnce();

    signOutIdle(activity);
    await flush(el, 6);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });

  it("shows the bar instead of reloading while Close without paying waits, after an idle sign-out", async () => {
    const activity = idleActivity();
    const reload = vi.fn();
    const closeWithoutPaying = vi.fn(() => new Promise(() => {}));
    const { el } = await mountApp(
      { readCloseWithoutPaying: vi.fn().mockResolvedValue(closeView), closeWithoutPaying },
      { reload, sessionActivity: activity as never },
    );
    emit(await openPartyTable(el), "close-without-paying", { workingOrderId: "wo-4" });
    await flush(el, 5);
    closeScreen(el)!.shadowRoot!.querySelector<HTMLElement>("[data-close-confirm]")!.click();
    await flush(el);
    expect(closeWithoutPaying).toHaveBeenCalledOnce();

    signOutIdle(activity);
    await flush(el, 6);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });

  it("finishes the table as Finish leaves it when Close without paying closes it", async () => {
    const { el } = await mountApp({
      readCloseWithoutPaying: vi.fn().mockResolvedValue(closeView),
      closeWithoutPaying: vi.fn().mockResolvedValue({ state: "closed", departures: [] }),
    });
    emit(await openPartyTable(el), "close-without-paying", { workingOrderId: "wo-4" });
    await flush(el, 5);
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;
    closeScreen(el)!.shadowRoot!.querySelector<HTMLElement>("[data-close-confirm]")!.click();
    await flush(el, 5);

    expect(api.closeWithoutPaying).toHaveBeenCalledOnce();
    expect(closeScreen(el)).toBeNull();
    expect(tableOrder(el)).toBeNull();
    expect(api.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
  });
});

describe("till-app: bill composition editing observations", () => {
  const edits = [
    { billId: "wo-4", editorVersion: 7, draftId: null, draftRevision: null },
    { billId: "wo-check", editorVersion: 3, draftId: null, draftRevision: null },
  ];
  const commands = [
    {
      name: "mergeBills",
      event: "merge-bills",
      detail: { fromBillId: "wo-check" },
      method: "mergeBills",
      newBill: false,
    },
    {
      name: "moveDishes to Bill 2",
      event: "move-dishes",
      detail: { lineIds: ["line-1"], toBillId: "wo-check" },
      method: "moveDishes",
      newBill: false,
    },
    {
      name: "moveDishes to a new bill",
      event: "move-dishes",
      detail: { lineIds: ["line-1"], toBillId: null },
      method: "moveDishes",
      newBill: true,
    },
  ] as const;

  function observations(missing?: string) {
    return vi.fn(async () => ({
      drafts: [],
      billEdits: [...edits, { ...edits[0]!, billId: "unrelated", editorVersion: 99 }]
        .filter((edit) => edit.billId !== missing)
        .reverse()
        .map((edit) => ({ ...edit, editorId: null, editorName: null })),
    }));
  }

  it.each(commands)("$name sends only the affected bill observations", async (command) => {
    const { el } = await mountApp({ listDrafts: observations() });
    const order = await openPartyTable(el);
    emit(order, command.event, command.detail);
    await flush(el);
    const call = vi.mocked(api[command.method]).mock.calls[0]!;
    expect(call.at(-1)).toEqual({
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdits: command.newBill ? [edits[0]] : edits,
    });
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  for (const outcome of ["success", "refusal"] as const) {
    it.each(commands)("$name refreshes editing metadata after " + outcome, async (command) => {
      const listDrafts = observations();
      const sending = vi.fn(async () => {
        if (outcome === "refusal") throw { code: "bill.presented" };
        return { billId: "wo-check" };
      });
      const { el } = await mountApp({ listDrafts, [command.method]: sending });
      const order = await openPartyTable(el);
      const reads = listDrafts.mock.calls.length;
      emit(order, command.event, command.detail);
      await flush(el, 5);
      expect(sending).toHaveBeenCalledOnce();
      expect(listDrafts.mock.calls.length).toBeGreaterThan(reads);
      expect(drafts.saveDraft).not.toHaveBeenCalled();
      expect(drafts.takeOverDraft).not.toHaveBeenCalled();
    });
  }

  it.each(commands)("$name refuses a missing affected observation", async (command) => {
    const missing = command.newBill ? "wo-4" : "wo-check";
    const { el } = await mountApp({ listDrafts: observations(missing) });
    const order = await openPartyTable(el);
    emit(order, command.event, command.detail);
    await flush(el);
    expect(api[command.method]).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
  });

  it.each(commands.filter((command) => command.method !== "mergeBills"))(
    "$name over the different-people limit refuses a missing affected observation before asking",
    async (command) => {
      const { el } = await mountApp({
        listDrafts: observations(command.newBill ? "wo-4" : "wo-check"),
        getPartyBills: vi.fn().mockResolvedValue([{ ...tabBill, total: "3500.00" }, checkBill]),
      });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).toBeNull();
      expect(api[command.method]).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    },
  );

  it.each(commands.filter((command) => command.method !== "mergeBills"))(
    "$name keeps the shown observation while the different-people confirmation is open",
    async (command) => {
      let newer = false;
      const read = observations();
      const listDrafts = vi.fn(async () => {
        const answer = await read();
        if (newer) answer.billEdits.find((edit) => edit.billId === "wo-4")!.editorVersion = 8;
        return answer;
      });
      const { el } = await mountApp({
        listDrafts,
        getPartyBills: vi.fn().mockResolvedValue([{ ...tabBill, total: "3500.00" }, checkBill]),
      });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).not.toBeNull();
      newer = true;
      const reads = listDrafts.mock.calls.length;
      window.dispatchEvent(new Event("focus"));
      await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(reads);
      await flush(el);
      await userEvent.click(
        el.shadowRoot!.querySelector<HTMLElement>(
          "[data-confirm-different-people] [data-confirm]",
        )!,
      );
      await flush(el);
      expect(api[command.method]).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    },
  );

  for (const outcome of ["success", "refusal"] as const) {
    it.each(commands)("$name ignores a replaced API's late " + outcome, async (command) => {
      let resolve!: (value: { billId: string }) => void;
      let reject!: (reason: unknown) => void;
      const pending = new Promise<{ billId: string }>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      const sending = vi.fn(() => pending);
      const { el } = await mountApp({ listDrafts: observations(), [command.method]: sending });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await expect.poll(() => sending.mock.calls.length).toBe(1);
      const replacement = stubApi();
      el.api = replacement;
      await flush(el);
      const error = banner(el)?.textContent ?? null;
      const active = tableOrder(el)?.orderId ?? null;
      const tables = vi.mocked(replacement.getTablesState).mock.calls.length;
      const bills = vi.mocked(replacement.getPartyBills).mock.calls.length;
      if (outcome === "success") resolve({ billId: "wo-check" });
      else reject({ code: "bill.presented" });
      await pending.catch(() => undefined);
      await flush(el, 5);
      expect(banner(el)?.textContent ?? null).toEqual(error);
      expect(tableOrder(el)?.orderId ?? null).toBe(active);
      expect(replacement.getTablesState).toHaveBeenCalledTimes(tables);
      expect(replacement.getPartyBills).toHaveBeenCalledTimes(bills);
    });
  }
});

describe("till-app: split-table editing observations", () => {
  const edit = { billId: "wo-check", editorVersion: 5, draftId: null, draftRevision: null };
  const guests = { staying: 2, leaving: 1 };
  const atTwo = seated({}, { tableIds: ["t4", "t5"] });
  const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });

  function observations(missing = false) {
    return vi.fn(async () => ({
      drafts: [],
      billEdits: [
        { billId: "wo-4", editorVersion: 8, draftId: null, draftRevision: null },
        ...(missing ? [] : [edit]),
      ].map((value) => ({ ...value, editorId: null, editorName: null })),
    }));
  }

  it.each(["wo-check", null])("sends exactly the moved bill observation for %s", async (billId) => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7]),
      listDrafts: observations(),
    });
    emit(await openPartyTable(el), "split-table", {
      tableId: "t5",
      selection: billId === null ? NO_BILLS : oneBill(billId),
      guestCounts: guests,
    });
    await flush(el);
    expect(api.splitTable).toHaveBeenCalledExactlyOnceWith(
      "v1",
      "t5",
      billId === null ? NO_BILLS : oneBill(billId),
      3,
      billId === null ? [] : [edit],
      guests,
    );
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it("refuses to move a bill whose editing observation is missing", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7]),
      listDrafts: observations(true),
    });
    emit(await openPartyTable(el), "split-table", {
      tableId: "t5",
      selection: oneBill("wo-check"),
      guestCounts: guests,
    });
    await flush(el);
    expect(api.splitTable).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
  });

  it.each(["success", "refusal"])("refreshes bill editing metadata after %s", async (outcome) => {
    const listDrafts = observations();
    const splitTable = vi.fn(async () => {
      if (outcome === "refusal") throw { code: "draft.out_of_date", billId: "wo-check" };
      return { partyId: "v-split", billIds: ["wo-check"] };
    });
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7]),
      listDrafts,
      splitTable,
    });
    const order = await openPartyTable(el);
    const reads = listDrafts.mock.calls.length;
    emit(order, "split-table", {
      tableId: "t5",
      selection: oneBill("wo-check"),
      guestCounts: guests,
    });
    await flush(el, 5);
    expect(splitTable).toHaveBeenCalledOnce();
    expect(listDrafts.mock.calls.length).toBeGreaterThan(reads);
    if (outcome === "refusal") {
      expect(banner(el)).toBeNull();
      expect(
        tableOrder(el)!.shadowRoot!.querySelector("[data-split-refusal]")!.textContent,
      ).toContain(t("table.split_changed").replace("{bill}", billLabel(checkBill)));
    }
  });

  for (const change of ["API", "bill", "party"] as const) {
    it.each(change === "bill" ? ["success"] : ["success", "refusal", "guest refusal"])(
      "ignores a late %s after changing " + change,
      async (outcome) => {
        const pending = held();
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7]),
          listDrafts: observations(),
          splitTable: pending.call,
        });
        emit(await openPartyTable(el), "split-table", {
          tableId: "t5",
          selection: oneBill("wo-check"),
          guestCounts: guests,
        });
        await expect.poll(() => pending.call.mock.calls.length).toBe(1);
        let current = api;
        if (change === "API") {
          current = stubApi();
          el.api = current;
        } else if (change === "bill") {
          emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
        } else {
          emit(tableOrder(el)!, "back-to-floor");
          await waitForTableExit(el);
          await flush(el);
          emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
        }
        await flush(el);
        const before = {
          bill: tableOrder(el)?.orderId,
          party: tableOrder(el)?.party?.id,
          error: banner(el)?.textContent ?? null,
          splitRefusal: tableOrder(el)?.splitRefusal,
          tables: vi.mocked(current.getTablesState).mock.calls.length,
          bills: vi.mocked(current.getPartyBills).mock.calls.length,
        };
        if (outcome === "success")
          pending.answer.settle({ partyId: "v-split", billIds: ["wo-check"] });
        else
          pending.answer.refuse(
            outcome === "guest refusal"
              ? { code: "management.request_invalid", field: "guestCounts.leaving" }
              : { code: "draft.out_of_date" },
          );
        await flush(el, 5);
        expect({
          bill: tableOrder(el)?.orderId,
          party: tableOrder(el)?.party?.id,
          error: banner(el)?.textContent ?? null,
          splitRefusal: tableOrder(el)?.splitRefusal,
          tables: vi.mocked(current.getTablesState).mock.calls.length,
          bills: vi.mocked(current.getPartyBills).mock.calls.length,
        }).toEqual(before);
      },
    );
  }

  it.each([
    {
      outcome: "refusal",
      refused: { code: "draft.out_of_date" },
      error: codeMessage("draft.out_of_date"),
      splitRefusal: null,
    },
    {
      outcome: "guest refusal",
      refused: { code: "management.request_invalid", field: "guestCounts.leaving" },
      error: null,
      splitRefusal: {
        tableId: "t5",
        selection: oneBill("wo-check"),
        staying: "2",
        leaving: "1",
        field: "leaving",
        message: t("seat.guest_count_invalid"),
      },
    },
  ])(
    "still says a late $outcome after changing bill, and a second press sends one request",
    async ({ refused, error, splitRefusal }) => {
      const pending = held();
      const { el } = await mountApp({
        getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7]),
        listDrafts: observations(),
        splitTable: pending.call,
      });
      const press = () =>
        emit(tableOrder(el)!, "split-table", {
          tableId: "t5",
          selection: oneBill("wo-check"),
          guestCounts: guests,
        });
      await openPartyTable(el);
      press();
      await expect.poll(() => pending.call.mock.calls.length).toBe(1);
      emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
      await flush(el);
      const seen = () => ({
        bill: tableOrder(el)?.orderId,
        party: tableOrder(el)?.party?.id,
        error: banner(el)?.textContent ?? null,
        splitRefusal: tableOrder(el)?.splitRefusal,
        tables: vi.mocked(api.getTablesState).mock.calls.length,
        bills: vi.mocked(api.getPartyBills).mock.calls.length,
      });
      const before = seen();

      pending.answer.refuse(refused);
      await flush(el, 5);

      expect(seen()).toEqual({ ...before, error, splitRefusal });

      press();
      await expect.poll(() => pending.call.mock.calls.length).toBe(2);
      await flush(el, 5);
      expect(pending.call).toHaveBeenCalledTimes(2);
      expect(pending.call).toHaveBeenLastCalledWith(
        "v1",
        "t5",
        oneBill("wo-check"),
        3,
        [edit],
        guests,
      );
    },
  );
});

describe("till-app: Split a table's list of tables", () => {
  const atTwo = seated({}, { tableIds: ["t4", "t5"] });
  const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });

  it("the list of tables closes, and the order keeps drawing, when a read finds the party has gone", async () => {
    const floor = { left: false };
    let answerMerge = () => {};
    const { el } = await mountApp({
      getTablesState: vi.fn(async () =>
        floor.left
          ? [table({ state: "open-tab", hasOpenTab: true }), table({ id: "t5", label: "5" })]
          : [atTwo, table5],
      ),
      mergeBills: vi.fn(() => new Promise<void>((resolve) => (answerMerge = resolve))),
    });
    const order = await openPartyTable(el);
    emit(order, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    await openPartyMenu(order);
    await userEvent.click(
      order.shadowRoot!.querySelector<HTMLElement>('[data-action="split-table"]')!,
    );
    await flush(el);
    expect(order.shadowRoot!.querySelector("[data-split-table]")).not.toBeNull();

    floor.left = true;
    answerMerge();
    await flush(el, 5);

    expect(order.party).toBeNull();
    await order.updateComplete;
    expect(order.shadowRoot!.querySelector("[data-split-table]")).toBeNull();
    order.requestUpdate();
    await order.updateComplete;
  });

  it("the list of tables closes, sending nothing, when a read leaves the party on one table", async () => {
    const floor = { left: false };
    let answerMerge = () => {};
    const { el } = await mountApp({
      getTablesState: vi.fn(async () =>
        floor.left
          ? [seated({}, { tableIds: ["t4"] }), table({ id: "t5", label: "5" })]
          : [atTwo, table5],
      ),
      mergeBills: vi.fn(() => new Promise<void>((resolve) => (answerMerge = resolve))),
    });
    const order = await openPartyTable(el);
    emit(order, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    await openPartyMenu(order);
    await userEvent.click(
      order.shadowRoot!.querySelector<HTMLElement>('[data-action="split-table"]')!,
    );
    await flush(el);
    expect(order.shadowRoot!.querySelector("[data-split-table]")).not.toBeNull();

    floor.left = true;
    answerMerge();
    await flush(el, 5);

    expect(order.party?.tableIds).toEqual(["t4"]);
    await order.updateComplete;
    expect(order.shadowRoot!.querySelector("[data-split-table]")).toBeNull();
    expect(api.splitTable).not.toHaveBeenCalled();
  });
});

describe("till-app: table relocation editing observations", () => {
  const sourceEdits = [
    { billId: "wo-4", editorVersion: 7, draftId: null, draftRevision: null },
    { billId: "wo-check", editorVersion: 3, draftId: null, draftRevision: null },
  ];
  const destinationEdits = [
    { billId: "wo-7", editorVersion: 5, draftId: null, draftRevision: null },
    { billId: "wo-empty", editorVersion: 2, draftId: null, draftRevision: null },
  ];
  const commands = [
    { event: "move-guests", method: "moveGuests", detail: { toTableId: "t7" } },
    { event: "join-tables", method: "joinTables", detail: { tableId: "t7" } },
    {
      event: "move-bill",
      method: "moveBill",
      detail: { to: { tableId: "t7", seated: { id: "v7", revision: 9 } } },
    },
  ] as const;

  function observations(missing?: string) {
    return vi.fn(async (partyId: string) => ({
      drafts: [],
      billEdits: (partyId === "v7"
        ? destinationEdits
        : [
            ...sourceEdits,
            { billId: "unrelated", editorVersion: 99, draftId: null, draftRevision: null },
          ]
      )
        .filter((edit) => edit.billId !== missing)
        .reverse()
        .map((edit) => ({ ...edit, editorId: null, editorName: null })),
    }));
  }

  it.each(commands)(
    "$method includes the complete affected set, including empty destinations",
    async (command) => {
      const listDrafts = observations();
      const { el } = await mountApp({ listDrafts });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await flush(el, 6);
      expect(api[command.method]).toHaveBeenCalledOnce();
      expect(vi.mocked(api[command.method]).mock.calls[0]!.at(-1)).toEqual({
        expectedPartyRevision: 3,
        ...(command.method === "moveBill" ? { partyId: "v1" } : {}),
        otherPartyId: "v7",
        expectedOtherPartyRevision: 9,
        expectedEdits:
          command.method === "moveBill"
            ? [sourceEdits[0], ...destinationEdits]
            : [sourceEdits[0], destinationEdits[0], sourceEdits[1], destinationEdits[1]],
      });
      expect(listDrafts).toHaveBeenCalledWith("v7");
      expect(drafts.saveDraft).not.toHaveBeenCalled();
      expect(drafts.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  it("keeps a failed Join destination read beside the choices", async () => {
    const read = observations();
    const { el } = await mountApp({
      listDrafts: async (partyId: string) => {
        if (partyId === "v7") throw new Error("Destination unavailable");
        return read(partyId);
      },
    });
    const order = await openPartyTable(el);
    const root = order.shadowRoot!;
    await openPartyMenu(order);
    await userEvent.click(root.querySelector<HTMLElement>('[data-action="join"]')!);
    await userEvent.click(root.querySelector<HTMLElement>('[data-target="t7"]')!);

    await expect
      .poll(() => root.querySelector("[data-action-panel] [role=alert]")?.textContent?.trim())
      .toBe(t("table.reread_failed"));
    expect(banner(el)).toBeNull();
    expect(api.joinTables).not.toHaveBeenCalled();
  });

  const destinationConflict = {
    billId: "wo-7",
    editorId: "luis",
    editorName: "Luis",
    editorVersion: 6,
    draftId: "draft-luis",
    draftRevision: 4,
  };
  const destinationRefusal = {
    code: "draft.taken_over",
    status: 409,
    billId: destinationConflict.billId,
    draftId: destinationConflict.draftId,
    ownerId: destinationConflict.editorId,
    ownerName: destinationConflict.editorName,
    edit: destinationConflict,
    conflicts: [destinationConflict],
  };

  it.each(commands)("$method offers the other party's draft from its refusal", async (command) => {
    const { billId } = destinationConflict;
    const send = vi.fn().mockRejectedValue(destinationRefusal);
    const takeOverDraft = vi.fn().mockRejectedValue({ code: "draft.not_found", status: 404 });
    const { el } = await mountApp({
      listDrafts: observations(),
      [command.method]: send,
      takeOverDraft,
    });
    emit(await openPartyTable(el), command.event, command.detail);
    const dialog = () => el.shadowRoot!.querySelector("till-bill-edit-conflicts-dialog");
    await vi.waitFor(() => expect(dialog()).not.toBeNull());
    const root = dialog()!.shadowRoot!;
    await userEvent.click(root.querySelector<HTMLElement>('[data-split-take-over="wo-7"]')!);
    await userEvent.click(root.querySelector<HTMLElement>("[data-confirm-take-over]")!);
    expect(takeOverDraft).toHaveBeenCalledExactlyOnceWith(
      "v7",
      "draft-luis",
      {
        revision: 4,
        expectedEdit: { billId, editorVersion: 6, draftId: "draft-luis", draftRevision: 4 },
        submissionId: expect.any(String),
      },
      { signal: expect.any(AbortSignal) },
    );
    const line = await formMessageOf(root.querySelector("wt-form-actions")!);
    expect(line?.getAttribute("role")).toBe("alert");
    expect(line?.textContent).toBe(t("table.take_over_changed"));
  });

  it.each(["switches bills", "signs out"] as const)(
    "retires the conflict dialog if the waiter %s while take-over answers",
    async (action) => {
      const joinTables = vi.fn().mockRejectedValue(destinationRefusal);
      let refuse!: (error: unknown) => void;
      const takeOverDraft = vi.fn(
        () =>
          new Promise((_, reject) => {
            refuse = reject;
          }),
      );
      const { el } = await mountApp({ listDrafts: observations(), joinTables, takeOverDraft });
      emit(await openPartyTable(el), "join-tables", { tableId: "t7" });
      const dialog = () => el.shadowRoot!.querySelector("till-bill-edit-conflicts-dialog");
      await vi.waitFor(() => expect(dialog()).not.toBeNull());
      const root = dialog()!.shadowRoot!;
      await userEvent.click(root.querySelector<HTMLElement>('[data-split-take-over="wo-7"]')!);
      await userEvent.click(root.querySelector<HTMLElement>("[data-confirm-take-over]")!);
      expect(takeOverDraft).toHaveBeenCalledOnce();

      if (action === "switches bills")
        emit(tableOrder(el)!, "switch-bill", { workingOrderId: "wo-check" });
      else emit(tableOrder(el)!, "logout");
      await vi.waitFor(() => expect(dialog()).toBeNull());
      refuse({ code: "draft.not_found", status: 404 });
      await flush(el, 6);

      if (action === "switches bills")
        emit(tableOrder(el)!, "switch-bill", { workingOrderId: "wo-4" });
      else {
        emit(lock(el), "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
        await flush(el, 6);
        emit(shell(el), "screen-select", { screen: "floor" });
        await flush(el);
        emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
      }
      await flush(el, 6);
      expect(tableOrder(el)?.orderId).toBe("wo-4");
      expect(dialog()).toBeNull();
      expect(joinTables).toHaveBeenCalledOnce();
    },
  );

  it("offers the draft on the bill being merged", async () => {
    const conflict = {
      billId: "wo-check",
      editorId: "luis",
      editorName: "Luis",
      editorVersion: 4,
      draftId: "draft-luis",
      draftRevision: 3,
    };
    const mergeBills = vi.fn().mockRejectedValue({
      code: "draft.taken_over",
      status: 409,
      billId: conflict.billId,
      draftId: conflict.draftId,
      ownerId: conflict.editorId,
      ownerName: conflict.editorName,
      edit: conflict,
      conflicts: [conflict],
    });
    const { el } = await mountApp({ mergeBills, listDrafts: observations() });
    emit(await openPartyTable(el), "merge-bills", { fromBillId: "wo-check" });
    await vi.waitFor(() =>
      expect(
        el
          .shadowRoot!.querySelector("till-bill-edit-conflicts-dialog")
          ?.shadowRoot?.querySelector('[data-split-take-over="wo-check"]'),
      ).toBeTruthy(),
    );
  });

  it.each(commands)("$method refuses missing source metadata", async (command) => {
    const { el } = await mountApp({ listDrafts: observations("wo-4") });
    const order = await openPartyTable(el);
    emit(order, command.event, command.detail);
    await flush(el, 6);
    expect(api[command.method]).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
  });

  it.each(commands)(
    "$method refuses an unreadable destination without sending",
    async (command) => {
      const read = observations();
      const { el } = await mountApp({
        listDrafts: vi.fn(async (partyId: string) => {
          if (partyId === "v7") throw new Error("offline");
          return read(partyId);
        }),
      });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await flush(el, 6);
      expect(api[command.method]).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(t("table.reread_failed"));
    },
  );

  it.each(["on the table", "in the picker"] as const)(
    "refuses a move %s when both table reads name the same bill",
    async (surface) => {
      const read = observations();
      const { el } = await mountApp({
        listDrafts: vi.fn(async (partyId: string) => {
          const result = await read(partyId);
          if (partyId !== "v7") return result;
          return {
            ...result,
            billEdits: [
              ...result.billEdits,
              { ...sourceEdits[0]!, editorId: null, editorName: null },
            ],
          };
        }),
      });
      const order = await openPartyTable(el);
      if (surface === "in the picker") {
        await relocationPrompt(el, "move-bill");
        await expect
          .poll(
            () =>
              order.shadowRoot!.querySelector('[data-action-panel] [role="alert"]')?.textContent ??
              "",
          )
          .toContain(codeMessage("draft.out_of_date"));
      } else {
        emit(order, "move-bill", { to: { tableId: "t7", seated: { id: "v7", revision: 9 } } });
        await expect
          .poll(() => banner(el)?.textContent ?? "")
          .toContain(codeMessage("draft.out_of_date"));
      }
      expect(api.moveBill).not.toHaveBeenCalled();
    },
  );

  it("Move bill to the counter sends only that bill's observation", async () => {
    const { el } = await mountApp({ listDrafts: observations() });
    const order = await openPartyTable(el);
    emit(order, "move-bill", { to: { counter: true } });
    await flush(el, 6);
    expect(api.moveBill).toHaveBeenCalledWith(
      "wo-4",
      { counter: { zoneId: "z1" } },
      {
        expectedPartyRevision: 3,
        partyId: "v1",
        expectedEdits: [sourceEdits[0]],
      },
    );
  });

  for (const outcome of ["success", "refusal"] as const) {
    it.each(commands)("$method ignores a replaced API's late " + outcome, async (command) => {
      let resolve!: (value: object) => void;
      let reject!: (reason: unknown) => void;
      const pending = new Promise<object>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      const sending = vi.fn(() => pending);
      const { el } = await mountApp({ listDrafts: observations(), [command.method]: sending });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await expect.poll(() => sending.mock.calls.length).toBe(1);
      const original = api;
      const replacement = stubApi({ listDrafts: observations() });
      el.api = replacement;
      await flush(el, 6);
      const floorReads = vi.mocked(replacement.getTablesState).mock.calls.length;
      const billReads = vi.mocked(replacement.getPartyBills).mock.calls.length;
      if (outcome === "success")
        resolve({ partyId: "v7", billId: "wo-7", billIds: ["wo-7", "wo-4"] });
      else reject({ code: "draft.taken_over" });
      await pending.catch(() => undefined);
      await flush(el, 6);
      expect(original[command.method]).toHaveBeenCalledOnce();
      expect(replacement.getTablesState).toHaveBeenCalledTimes(floorReads);
      expect(replacement.getPartyBills).toHaveBeenCalledTimes(billReads);
      expect(tableOrder(el)?.orderId).toBe("wo-4");
      expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("draft.taken_over"));
    });
  }
  /** Picks Table 7 for `verb` through the screen, which asks no bill question. */
  async function relocationPrompt(el: TillApp, verb: string): Promise<void> {
    const order = tableOrder(el)!;
    if (verb === "move-bill") await openTableMenu(order);
    else await openPartyMenu(order);
    for (const selector of [`[data-action="${verb}"]`, '[data-target="t7"]']) {
      await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>(selector)!);
      await flush(el);
    }
    expect(
      [...order.shadowRoot!.querySelectorAll("*")].filter((node) =>
        /^till-.+-dialog$/.test(node.localName),
      ),
    ).toEqual([]);
  }

  it("Move this bill shows a destination read failure in the picker", async () => {
    const read = observations();
    const { el } = await mountApp({
      listDrafts: vi.fn(async (partyId: string) => {
        if (partyId === "v7") throw new Error("offline");
        return read(partyId);
      }),
    });
    const order = await openPartyTable(el);
    await relocationPrompt(el, "move-bill");
    await flush(el, 6);
    const panel = order.shadowRoot!.querySelector("[data-action-panel]")!;
    await expect
      .element(page.elementLocator(panel).getByRole("alert"))
      .toMatchTextContent("Could not read the destination's bills.");
    const message = panel.querySelector('[role="alert"]')!;
    const frame = message.closest("wt-full-screen-panel")!;
    expect(frame.getBoundingClientRect().bottom - message.getBoundingClientRect().bottom).toBe(16);
    expect(api.moveBill).not.toHaveBeenCalled();
  });

  const verbs = [
    { verb: "move", method: "moveGuests" },
    { verb: "join", method: "joinTables" },
    { verb: "move-bill", method: "moveBill" },
  ] as const;

  it.each(verbs)(
    "$method keeps its source observation while the destination is read",
    async ({ verb, method }) => {
      let changed = false;
      let destinationRead: (() => void) | undefined;
      const read = observations();
      const listDrafts = vi.fn(async (partyId: string) => {
        if (partyId === "v7" && destinationRead === undefined)
          await new Promise<void>((resolve) => (destinationRead = resolve));
        const snapshot = await read(partyId);
        if (changed && partyId === "v1")
          snapshot.billEdits.find((edit) => edit.billId === "wo-4")!.editorVersion = 8;
        return snapshot;
      });
      const { el } = await mountApp({ listDrafts });
      await openPartyTable(el);
      await relocationPrompt(el, verb);
      expect(destinationRead).toBeDefined();
      changed = true;
      window.dispatchEvent(new Event("focus"));
      await flush(el, 6);
      destinationRead!();
      await flush(el, 6);
      expect(api[method]).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    },
  );

  it.each(verbs)(
    "$method sends the destination observation read when the table was picked",
    async ({ verb, method }) => {
      const listDrafts = observations();
      let readsAtSend = -1;
      const sending = vi.fn(async () => {
        readsAtSend = listDrafts.mock.calls.filter(([id]) => id === "v7").length;
        return { partyId: "v1", billId: "wo-7", billIds: ["wo-4", "wo-7"] };
      });
      const { el } = await mountApp({ listDrafts, [method]: sending });
      await openPartyTable(el);
      const before = listDrafts.mock.calls.filter(([id]) => id === "v7").length;
      await relocationPrompt(el, verb);
      expect(listDrafts).toHaveBeenCalledWith("v7");
      await flush(el, 6);
      expect(api[method]).toHaveBeenCalledOnce();
      expect(readsAtSend).toBe(before + 1);
      expect(vi.mocked(api[method]).mock.calls[0]!.at(-1)).toMatchObject({
        expectedEdits:
          method === "moveBill"
            ? [sourceEdits[0], ...destinationEdits]
            : [sourceEdits[0], destinationEdits[0], sourceEdits[1], destinationEdits[1]],
      });
    },
  );
  for (const code of ["draft.taken_over", "draft.out_of_date"] as const) {
    it.each(commands)(
      "$method preserves the " + code + " refusal and refreshes editing metadata",
      async (command) => {
        const listDrafts = observations();
        const sending = vi.fn().mockRejectedValue({ code });
        const { el } = await mountApp({ listDrafts, [command.method]: sending });
        const order = await openPartyTable(el);
        const reads = listDrafts.mock.calls.filter(([id]) => id === "v1").length;
        emit(order, command.event, command.detail);
        await flush(el, 6);
        expect(sending).toHaveBeenCalledOnce();
        expect(banner(el)?.textContent).toContain(codeMessage(code));
        expect(listDrafts.mock.calls.filter(([id]) => id === "v1").length).toBeGreaterThan(reads);
        expect(drafts.saveDraft).not.toHaveBeenCalled();
        expect(drafts.takeOverDraft).not.toHaveBeenCalled();
      },
    );
  }

  it.each(commands)(
    "$method cannot send after switching bill while reading the destination",
    async (command) => {
      const read = observations();
      let resolve!: () => void;
      const pending = new Promise<void>((done) => {
        resolve = done;
      });
      let started = false;
      const listDrafts = vi.fn(async (partyId: string) => {
        if (partyId === "v7") {
          started = true;
          await pending;
        }
        return read(partyId);
      });
      const { el } = await mountApp({ listDrafts });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await expect.poll(() => started).toBe(true);
      emit(order, "take-payment", { workingOrderId: "wo-check" });
      await flush(el, 6);
      expect(tableOrder(el)!.orderId).toBe("wo-check");
      resolve();
      await pending;
      await flush(el, 6);
      expect(api[command.method]).not.toHaveBeenCalled();
      expect(tableOrder(el)!.orderId).toBe("wo-check");
    },
  );

  for (const refused of [null, undefined]) {
    it.each(commands)(
      "$method preserves a generic relocation refusal for " + String(refused),
      async (command) => {
        const { el } = await mountApp({
          listDrafts: observations(),
          [command.method]: vi.fn().mockRejectedValue(refused),
        });
        const order = await openPartyTable(el);
        emit(order, command.event, command.detail);
        await flush(el, 6);
        expect(api[command.method]).toHaveBeenCalledOnce();
        expect(banner(el)?.textContent).toContain(t("table.error"));
      },
    );
  }
});

const closeScreen = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCloseWithoutPaying>("till-close-without-paying");

const closeView: CloseWithoutPayingView = {
  ending: "unpaid",
  receipt: null,
  served: {
    total: "14.00",
    dishes: [{ lineId: "l1", name: "Paella", quantity: "1", amount: "14.00", chargeKept: false }],
  },
  sent: { total: "0.00", dishes: [], cancelSlip: false },
  held: { total: "0.00", dishes: [], cancelSlip: false },
  payments: [],
  paid: "0.00",
  tips: "0.00",
  unpaid: "14.00",
  correctedReceiptPrints: false,
  needs: [],
  refusal: null,
  shown: "shown-1",
};

describe("till-app: closing editing observations", () => {
  const edits: import("./api/order-types.js").BillEditExpected[] = [
    { billId: "wo-4", editorVersion: 7, draftId: null, draftRevision: null },
    { billId: "wo-check", editorVersion: 3, draftId: null, draftRevision: null },
  ];
  function observations(missing?: string) {
    return vi.fn(async () => ({
      drafts: [],
      billEdits: [...edits, { ...edits[0]!, billId: "unrelated", editorVersion: 99 }]
        .filter((edit) => edit.billId !== missing)
        .reverse()
        .map((edit) => ({ ...edit, editorId: null, editorName: null })),
    }));
  }
  async function mountClosing(overrides: Record<string, unknown> = {}) {
    return mountApp({
      readCloseWithoutPaying: vi.fn().mockResolvedValue(closeView),
      closeWithoutPaying: vi.fn().mockResolvedValue({ state: "closed", departures: [] }),
      ...overrides,
    });
  }
  async function openClose(el: TillApp) {
    emit(tableOrder(el)!, "close-without-paying", { workingOrderId: "wo-4" });
    await flush(el, 5);
    return closeScreen(el);
  }
  async function confirmClose(el: TillApp) {
    closeScreen(el)!.shadowRoot!.querySelector<HTMLElement>("[data-close-confirm]")!.click();
    await flush(el, 5);
  }
  const sentBody = {
    submissionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    ending: "unpaid",
    shown: "shown-1",
    expectedPartyRevision: 3,
    expectedEdits: edits,
  };

  it("Finish sends every family bill observation in bill-ID order, including settled bills", async () => {
    const { el } = await mountClosing({
      listDrafts: observations(),
      getPartyBills: vi.fn().mockResolvedValue([
        { ...checkBill, billNumber: 1 },
        { ...tabBill, billNumber: 2, status: "settled" },
      ]),
    });
    const order = await openPartyTable(el);
    emit(order, "finish-table", {});
    await flush(el);
    expect(api.finishTable).toHaveBeenCalledExactlyOnceWith("v1", 3, edits);
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it("Close without paying sends the shown family's observations without saving or taking over", async () => {
    const { el } = await mountClosing({ listDrafts: observations() });
    await openPartyTable(el);
    expect(await openClose(el)).not.toBeNull();
    await confirmClose(el);
    expect(api.closeWithoutPaying).toHaveBeenCalledWith(
      "wo-4",
      sentBody,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it.each(["finish-table", "close-without-paying"])(
    "%s refuses missing metadata for another bill",
    async (event) => {
      const { el } = await mountClosing({ listDrafts: observations("wo-check") });
      const order = await openPartyTable(el);
      emit(order, event, event === "close-without-paying" ? { workingOrderId: "wo-4" } : {});
      await flush(el);
      expect(api.finishTable).not.toHaveBeenCalled();
      expect(closeScreen(el)).toBeNull();
      expect(api.readCloseWithoutPaying).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    },
  );

  it.each(["editorVersion", "draftRevision"] as const)(
    "Close without paying keeps its opening %s after a focus refresh, and reads the bill again instead of sending",
    async (field) => {
      let changed = false;
      const read = observations();
      const listDrafts = vi.fn(async () => {
        const snapshot = await read();
        if (changed) snapshot.billEdits.find((edit) => edit.billId === "wo-4")![field] = 9;
        return snapshot;
      });
      const { el } = await mountClosing({ listDrafts });
      await openPartyTable(el);
      await openClose(el);
      changed = true;
      const reads = listDrafts.mock.calls.length;
      window.dispatchEvent(new Event("focus"));
      await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(reads);
      await flush(el);
      await confirmClose(el);
      expect(api.closeWithoutPaying).not.toHaveBeenCalled();
      expect(api.readCloseWithoutPaying).toHaveBeenCalledTimes(2);
    },
  );

  it("does not hold Close without paying back when another bill’s editor changes", async () => {
    let changed = false;
    const read = observations();
    const listDrafts = vi.fn(async () => {
      const snapshot = await read();
      if (changed) snapshot.billEdits.find((edit) => edit.billId === "wo-check")!.editorVersion = 9;
      return snapshot;
    });
    const { el } = await mountClosing({
      listDrafts,
      closeWithoutPaying: vi.fn().mockResolvedValue({ state: "open", departures: [] }),
    });
    await openPartyTable(el);
    await openClose(el);
    changed = true;
    const reads = listDrafts.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(reads);
    await flush(el);
    await confirmClose(el);
    expect(api.closeWithoutPaying).toHaveBeenCalledWith(
      "wo-4",
      expect.objectContaining({ expectedEdits: edits }),
      expect.anything(),
    );
    expect(tableOrder(el)).not.toBeNull();
  });

  it("Close without paying keeps its opening party revision after a guest-count update", async () => {
    let changed = false;
    const { el } = await mountClosing({
      listDrafts: observations(),
      getTablesState: vi.fn(async () => [
        changed ? seated({}, { revision: 4 }) : table4,
        table7,
        table9,
      ]),
    });
    await openPartyTable(el);
    await openClose(el);
    changed = true;
    emit(tableOrder(el)!, "guests-party", { guestCount: 4 });
    await flush(el);
    expect(tableOrder(el)!.party!.revision).toBe(4);
    await confirmClose(el);
    expect(api.closeWithoutPaying).toHaveBeenCalledWith(
      "wo-4",
      sentBody,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it.each(["success", "refusal"] as const)(
    "Finish ignores a late %s after API replacement",
    async (outcome) => {
      const pending = held();
      const { el } = await mountClosing({ listDrafts: observations(), finishTable: pending.call });
      emit(await openPartyTable(el), "finish-table", {});
      await flush(el);
      const replacement = stubApi({ listDrafts: observations(), closeWithoutPaying: vi.fn() });
      el.api = replacement;
      await flush(el);
      const reads = vi.mocked(replacement.getTablesState).mock.calls.length;
      if (outcome === "success") pending.answer.settle({ state: "closed" });
      else pending.answer.refuse({ code: "draft.taken_over" });
      await flush(el);
      expect(tableOrder(el)?.party?.id).toBe("v1");
      expect(replacement.getTablesState).toHaveBeenCalledTimes(reads);
      expect(banner(el)).toBeNull();
    },
  );

  it("Close without paying sends nothing on a confirmation after API replacement", async () => {
    const { el } = await mountClosing({ listDrafts: observations() });
    await openPartyTable(el);
    await openClose(el);
    const replacement = stubApi({ listDrafts: observations(), closeWithoutPaying: vi.fn() });
    el.api = replacement;
    await flush(el);
    await confirmClose(el);
    expect(api.closeWithoutPaying).not.toHaveBeenCalled();
    expect(replacement.closeWithoutPaying).not.toHaveBeenCalled();
  });

  it.each(["success", "refusal"] as const)(
    "Close without paying ignores a late %s after API replacement",
    async (outcome) => {
      const pending = held();
      const { el } = await mountClosing({
        listDrafts: observations(),
        closeWithoutPaying: pending.call,
      });
      await openPartyTable(el);
      await openClose(el);
      await confirmClose(el);
      expect(pending.call).toHaveBeenCalledOnce();
      const replacement = stubApi({ listDrafts: observations(), closeWithoutPaying: vi.fn() });
      el.api = replacement;
      await flush(el);
      const reads = vi.mocked(replacement.getTablesState).mock.calls.length;
      if (outcome === "success") pending.answer.settle({ state: "closed", departures: [] });
      else pending.answer.refuse({ code: "draft.taken_over" });
      await flush(el);
      expect(tableOrder(el)?.party?.id).toBe("v1");
      expect(replacement.getTablesState).toHaveBeenCalledTimes(reads);
      expect(banner(el)).toBeNull();
      expect(closeScreen(el)!.busy).toBe(true);
      expect(closeScreen(el)!.refusal).toBeNull();
    },
  );
  it.each(["success", "refusal"] as const)(
    "Close without paying ignores a late approver-read %s after API replacement",
    async (outcome) => {
      const authorizers = held();
      const { el } = await mountClosing({
        listDrafts: observations(),
        readCloseWithoutPaying: vi.fn().mockResolvedValue({ ...closeView, needs: ["sale.void"] }),
        listApprovers: authorizers.call,
      });
      await openPartyTable(el);
      await openClose(el);
      await confirmClose(el);
      expect(authorizers.call).toHaveBeenCalledOnce();
      el.api = stubApi({ listDrafts: observations(), closeWithoutPaying: vi.fn() });
      await flush(el);
      if (outcome === "success")
        authorizers.answer.settle([{ personId: "sup-1", displayName: "Luis" }]);
      else authorizers.answer.refuse(new Error("Read failed"));
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-close-approval]")).toBeNull();
      expect(closeScreen(el)!.busy).toBe(true);
      expect(closeScreen(el)!.refusal).toBeNull();
    },
  );
  for (const code of ["draft.out_of_date", "draft.taken_over"] as const) {
    it.each(["finish", "close without paying"] as const)(
      "%s retains the " + code + " refusal while refreshing bill metadata",
      async (command) => {
        let changed = false;
        const read = observations();
        const listDrafts = vi.fn(async () => {
          const snapshot = await read();
          if (changed) snapshot.billEdits.find((edit) => edit.billId === "wo-4")!.editorVersion = 9;
          return snapshot;
        });
        const sending = vi.fn<(...args: unknown[]) => Promise<never>>(async () => {
          changed = true;
          throw { code, status: 409 };
        });
        const { el } = await mountClosing({
          listDrafts,
          [command === "finish" ? "finishTable" : "closeWithoutPaying"]: sending,
        });
        const order = await openPartyTable(el);
        if (command !== "finish") await openClose(el);
        const reads = listDrafts.mock.calls.length;
        if (command === "finish") emit(order, "finish-table", {});
        else await confirmClose(el);
        await flush(el, 5);
        expect(sending).toHaveBeenCalledOnce();
        expect(listDrafts.mock.calls.length).toBeGreaterThan(reads);
        if (command === "finish") expect(banner(el)?.textContent).toContain(codeMessage(code));
        else {
          expect(closeScreen(el)!.refusal).toBe(code);
          expect(
            closeScreen(el)!.shadowRoot!.querySelector("[slot=message]")?.textContent?.trim(),
          ).toBe(codeMessage(code));
          expect(closeScreen(el)!.busy).toBe(false);
          await confirmClose(el);
          expect(sending).toHaveBeenCalledTimes(2);
          expect(sending).toHaveBeenLastCalledWith(
            "wo-4",
            expect.objectContaining({
              expectedEdits: [{ ...edits[0]!, editorVersion: 9 }, edits[1]],
            }),
            expect.anything(),
          );
        }
        expect(drafts.saveDraft).not.toHaveBeenCalled();
        expect(drafts.takeOverDraft).not.toHaveBeenCalled();
      },
    );
  }
});
