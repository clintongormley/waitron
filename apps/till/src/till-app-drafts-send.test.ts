import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import {
  current,
  currentGroup,
  row,
} from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import { moveSheetShown } from "./screens/draft-move.test-helpers.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { partyBillOf, type DraftServer } from "./widgets/test-helpers.js";
import { SUBMIT_RETRY_PAUSE_MS, TillApp } from "./till-app.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { DRAFT_SAVE_DELAY_MS } from "./state/draft-sync.js";
import { WorkingOrderStore } from "./state/working-order.js";
import { cancelSelecting, showView } from "./screens/till-table-order-screen.test-helpers.js";
import type { TillApi } from "./api/client.js";
import type { TableState } from "./api/floor-api.js";
import type { OrderGroup, PrintProblem } from "./api/kitchen-api.js";

import {
  zoneOffers,
  table,
  table4,
  table7,
  till,
  server,
  api,
  billsAfterSplit,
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
  toggle,
  act,
  back,
  savedLines,
  holdNextSave,
  submitRecordingWho,
} from "../test/draft-app-fixture.js";
import {
  balanceOf,
  billOf,
  cash,
  invoiceOf,
  takenOf,
  skipGuestBill,
  typeCash,
  press as pressPayment,
} from "../test/bill-pay-app.js";
import { saleResult } from "../test/till-app-fixture.js";
import { holdNext } from "../test/clock-app.js";

describe("till-app: sending the draft", () => {
  describe("per-group draft destinations", () => {
    const held = (id: string, position: number): OrderGroup => ({
      id,
      position,
      displayNumber: position,
      numberPartyId: "v1",
      state: "held",
      firedAt: null,
      remindAt: null,
      courseIds: [],
      lineIds: [],
      summary: "1 × Fish",
    });
    const destinations = [held("g-mains", 1), held("g-desserts", 2)];

    async function arranged(overrides: Record<string, unknown> = {}) {
      const { el } = await mountApp({
        listGroups: vi
          .fn()
          .mockResolvedValue({ revision: 3, groups: destinations, printProblems: [] }),
        ...overrides,
      });
      await openTable(el);
      await tap(el, "Beer");
      await tap(el, "Steak");
      await tap(el, "Flan");
      const store = draft(el);
      store.setLinePlaces([0], { kind: "join", groupId: "g-mains" });
      store.setLinePlaces([1], { kind: "new", slot: 2, afterGroupId: "g-mains" });
      store.setLinePlaces([2], { kind: "join", groupId: "g-desserts" });
      const detail = {
        groups: [
          { release: "hold", lineIndexes: [2], joinGroupId: "g-desserts" },
          { release: "hold", lineIndexes: [0], joinGroupId: "g-mains" },
          { release: "hold", lineIndexes: [1], afterGroupId: "g-mains" },
        ],
        store,
        sent: [...store.lines],
        draft: { laterAddition: true },
      };
      return { el, store, detail };
    }

    it("sends each join and anchor with the saved ids of its own lines", async () => {
      const { el, detail } = await arranged();
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(api.submitDraft).toHaveBeenCalledOnce());
      await flush(el, 6);

      expect(api.submitDraft.mock.calls[0]![2]).toEqual({
        dining: "eat_in",
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
        draftRevision: 1,
        expectedEdit: { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
        groups: [
          { release: "hold", lineIds: ["line-4"], joinGroupId: "g-desserts" },
          { release: "hold", lineIds: ["line-2"], joinGroupId: "g-mains" },
          { release: "hold", lineIds: ["line-3"], afterGroupId: "g-mains" },
        ],
      });
      expect(server.drafts).toEqual([]);
    });

    it("starts only one per-group send when the event is delivered twice before either save", async () => {
      const { el, detail } = await arranged();
      const screen = tableOrder(el)!;
      emit(screen, "submit-draft", detail);
      emit(screen, "submit-draft", detail);
      await vi.waitFor(() => expect(server.drafts).toEqual([]));
      await flush(el, 6);

      expect(api.submitDraft).toHaveBeenCalledOnce();
    });

    it("allows a Fire request with no group target when group reads failed", async () => {
      const { el, store, detail } = await arranged({
        listGroups: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      });
      emit(tableOrder(el)!, "submit-draft", {
        ...detail,
        groups: [{ release: "fire", lineIndexes: [0] }],
        sent: [store.lines[1]!],
      });
      await vi.waitFor(() => expect(store.lineCount).toBe(2));

      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
        { release: "fire", lineIds: ["line-3"] },
      ]);
      expect(savedLines()).toEqual(["offer-beer ×1", "offer-flan ×1"]);
    });

    it("retains unselected rows and their manual placement after a partial send", async () => {
      const { el, store, detail } = await arranged();
      const beer = store.lines[0]!;
      const flan = store.lines[2]!;
      emit(tableOrder(el)!, "submit-draft", {
        ...detail,
        groups: [{ release: "hold", lineIndexes: [0], afterGroupId: "g-desserts" }],
        sent: [store.lines[1]!],
      });
      await vi.waitFor(() => expect(store.lineCount).toBe(2));

      expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
        { release: "hold", lineIds: ["line-3"], afterGroupId: "g-desserts" },
      ]);
      expect(store.lines).toEqual([beer, flan]);
      expect(store.lines[0]).toBe(beer);
      expect(store.lines[1]).toBe(flan);
      expect(server.drafts[0]!.lines.map((line) => line.joinGroupId)).toEqual([
        "g-mains",
        "g-desserts",
      ]);
    });

    it("keeps the entire arrangement on a non-target refusal", async () => {
      const { el, store, detail } = await arranged({
        submitDraft: vi.fn().mockRejectedValue({ code: "station.not_found", status: 404 }),
      });
      const before = [...store.lines];
      const places = structuredClone(before.map((line) => line.place));
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() =>
        expect(banner(el)?.textContent).toContain(codeMessage("station.not_found")),
      );

      expect(store.lines).toEqual(before);
      expect(store.lines.map((line) => line.place)).toEqual(places);
      expect(savedLines()).toEqual(["offer-beer ×1", "offer-steak ×1", "offer-flan ×1"]);
      expect(api.submitDraft).toHaveBeenCalledOnce();
    });

    it.each(["joinGroupId", "afterGroupId"] as const)(
      "sends nothing when a per-group %s names unread groups",
      async (target) => {
        const { el, store, detail } = await arranged({
          listGroups: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        });
        emit(tableOrder(el)!, "submit-draft", {
          ...detail,
          groups: [{ release: "hold", lineIndexes: [0], [target]: "g-mains" }],
          sent: [store.lines[0]!],
        });
        await flush(el, 6);
        expect(api.submitDraft).not.toHaveBeenCalled();
        expect(banner(el)?.textContent ?? "").toContain(t("table.error"));
        expect(store.lineCount).toBe(3);
      },
    );
  });

  describe("A773 raced draft targets", () => {
    const MAINS_CHANGED = "Mains changed. The affected dishes have been re-arranged.";
    const mains: OrderGroup = {
      id: "held-mains",
      position: 1,
      displayNumber: 7,
      numberPartyId: "v1",
      state: "held",
      firedAt: null,
      remindAt: null,
      courseIds: ["mains"],
      lineIds: [],
      summary: "1 × Fish",
    };
    const desserts: OrderGroup = {
      ...mains,
      id: "held-desserts",
      position: 2,
      displayNumber: 9,
      courseIds: ["desserts"],
      summary: "1 × Flan",
    };
    const current = {
      revision: 4,
      nextDisplayNumber: 10,
      groups: [],
      ungrouped: [],
      retainedCourses: [],
      hasGroups: true,
      reminder: null,
    };

    async function raced(
      when: "save" | "submit" | "party",
      overrides: Record<string, unknown> = {},
      gone: readonly OrderGroup[] = [mains],
    ) {
      const listGroups = vi
        .fn()
        .mockResolvedValue({ revision: 3, groups: [...gone, desserts], printProblems: [] });
      const { el } = await mountApp({
        listGroups,
        readCurrentOrders: vi.fn().mockResolvedValue(current),
        getTill: vi.fn().mockResolvedValue({
          ...till(),
          courses: [
            { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: ["z1"] },
            { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
            { id: "desserts", name: "Desserts", displayOrder: 2, fireNowZoneIds: [] },
          ],
        }),
        ...overrides,
      });
      await openTable(el);
      // Build the candidate in one turn so autosave cannot run between dishes.
      press(el, "Steak");
      press(el, "Beer");
      press(el, "Flan");
      const store = draft(el);
      store.setLinePlaces([0], { kind: "join", groupId: mains.id });
      store.setLinePlaces([1], { kind: "new", slot: 4, afterGroupId: mains.id });
      store.setLinePlaces([2], { kind: "new", slot: 8, afterGroupId: desserts.id });
      const before = [...store.lines];
      const refuse = () => {
        listGroups.mockResolvedValue({
          revision: 4,
          groups: [
            ...gone.map((group) => ({
              ...group,
              state: "fired",
              firedAt: "2026-10-17T12:00:00.000Z",
            })),
            desserts,
          ],
          printProblems: [],
        });
        api.getTablesState!.mockResolvedValue([
          { ...table4, party: { ...table4.party!, revision: 4 } },
          table7,
        ]);
        throw {
          code: when === "party" ? "party.out_of_date" : "group.not_held",
          status: 409,
          groupId: mains.id,
          partyId: "v1",
        };
      };
      if (when === "save") api.saveDraft!.mockImplementationOnce(refuse);
      else api.submitDraft!.mockImplementationOnce(refuse);
      const detail = {
        groups: [
          { release: "hold", lineIndexes: [0], joinGroupId: mains.id },
          { release: "hold", lineIndexes: [1], afterGroupId: mains.id },
          { release: "hold", lineIndexes: [2], afterGroupId: desserts.id },
        ],
        store,
        sent: [...store.lines],
      };
      return { el, store, before, detail, listGroups };
    }

    it.each(["save", "submit", "party"] as const)(
      "re-places only invalid joins and anchors after a %s refusal and waits for another press",
      async (when) => {
        const { el, store, before, detail } = await raced(when);
        emit(tableOrder(el)!, "submit-draft", detail);
        await vi.waitFor(() =>
          expect(store.lines.map((line) => line.place)).toEqual([
            { kind: "fire" },
            { kind: "fire" },
            { kind: "new", slot: 8, afterGroupId: "held-desserts" },
          ]),
        );
        await vi.waitFor(() =>
          expect(
            server.drafts[0]!.lines.map((line) => [line.slot, line.joinGroupId, line.afterGroupId]),
          ).toEqual([
            [0, null, null],
            [0, null, null],
            [8, null, "held-desserts"],
          ]),
        );
        expect(store.lines.every((line, index) => line === before[index])).toBe(true);
        expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
        expect(api.submitDraft).toHaveBeenCalledTimes(when === "save" ? 0 : 1);
        expect(tableOrder(el)!.orderId).toBe("wo-4");
        expect(tableOrder(el)!.party!.revision).toBe(4);
        expect(banner(el)?.textContent?.trim()).toBe(MAINS_CHANGED);
        await flush(el, 6);
        expect(api.submitDraft).toHaveBeenCalledTimes(when === "save" ? 0 : 1);
      },
    );

    const second: OrderGroup = { ...mains, id: "held-second", displayNumber: 8 };
    it.each([
      ["one course for two groups of it", "en", [mains, second], "Mains changed."],
      [
        "a course no longer on the menu",
        "en",
        [{ ...mains, courseIds: ["mains", "old-starters"] }],
        "Old starters, Mains changed.",
      ],
      ["a number when no course is known", "en", [{ ...mains, courseIds: [] }], "Group 7 changed."],
      ["the courses in Spanish", "es", [mains, second], "Cambios en Mains."],
    ])("names %s in the notice after a refused Send", async (_case, locale, gone, says) => {
      const read = vi.fn().mockResolvedValue({
        ...current,
        retainedCourses: [
          { id: "old-starters", name: "Old starters", displayOrder: 0, fireNowZoneIds: [] },
        ],
      });
      const { el, store, detail } = await raced("submit", { readCurrentOrders: read }, gone);
      store.setLinePlaces([1], { kind: "new", slot: 4, afterGroupId: gone.at(-1)!.id });
      read.mockResolvedValue(current);
      setLocale(locale);
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() =>
        expect(banner(el)?.textContent?.trim()).toBe(
          `${says} ${t("table.draft_replaced_groups").split(". ")[1]}`,
        ),
      );
    });

    it("names no course for a group this till never read", async () => {
      const { el, store, detail } = await raced("submit");
      store.setLinePlaces([0, 1], { kind: "join", groupId: "held-unread" });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() =>
        expect(banner(el)?.textContent?.trim()).toBe(
          "Held changed. The affected dishes have been re-arranged.",
        ),
      );
    });

    it("a course-place repair saved after a newer party read keeps that party and its orders", async () => {
      const { el, store, detail } = await raced("submit");
      let release!: () => void;
      let repairing = false;
      const saved = new Promise<void>((resolve) => (release = resolve));
      const save = server.saveDraft.getMockImplementation()!;
      api
        .saveDraft!.mockImplementationOnce(save)
        .mockImplementationOnce(async (...args: Parameters<TillApi["saveDraft"]>) => {
          repairing = true;
          await saved;
          return save(args[0], args[1]);
        });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(repairing).toBe(true));
      api.setPartyName = vi.fn().mockResolvedValue({ revision: 5 });
      api.getTablesState!.mockResolvedValue([
        { ...table4, party: { ...table4.party!, revision: 5, name: "Lunch" } },
        table7,
      ]);
      api.listGroups!.mockResolvedValue({ revision: 5, groups: [], printProblems: [] });
      api.readCurrentOrders!.mockResolvedValue({ ...current, revision: 5, nextDisplayNumber: 12 });
      emit(tableOrder(el)!, "name-party", { name: "Lunch" });
      await vi.waitFor(() => expect(tableOrder(el)!.party?.revision).toBe(5));
      await vi.waitFor(() => expect(tableOrder(el)!.currentOrders?.nextDisplayNumber).toBe(12));
      release();
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await flush(el, 6);
      expect(tableOrder(el)!.party?.revision).toBe(5);
      expect(tableOrder(el)!.party?.name).toBe("Lunch");
      expect(tableOrder(el)!.currentOrders?.nextDisplayNumber).toBe(12);
      expect(tableOrder(el)!.groups).toEqual([]);
    });

    it("shows the printing problems the recovery read with the groups", async () => {
      const problems: PrintProblem[] = [
        {
          workingOrderId: "wo-4",
          stationId: "st-1",
          stationName: "Cocina",
          printerIds: ["p-kitchen"],
          lineIds: [],
          since: "2026-09-27T10:00:00Z",
        },
      ];
      const { el, store, detail, listGroups } = await raced("submit");
      expect(tableOrder(el)!.printProblems).toEqual([]);
      api.submitDraft!.mockReset().mockImplementationOnce(() => {
        listGroups.mockResolvedValue({
          revision: 4,
          groups: [{ ...mains, state: "fired", firedAt: "2026-10-17T12:00:00.000Z" }, desserts],
          printProblems: problems,
        });
        api.getTablesState!.mockResolvedValue([
          { ...table4, party: { ...table4.party!, revision: 4 } },
          table7,
        ]);
        throw { code: "group.not_held", status: 409, groupId: mains.id };
      });
      const groupReads = listGroups.mock.calls.length;
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await vi.waitFor(() => expect(banner(el)?.textContent?.trim()).toBe(MAINS_CHANGED));
      expect(listGroups).toHaveBeenCalledTimes(groupReads + 1);
      expect(tableOrder(el)!.printProblems).toEqual(problems);
    });

    it("keeps a printing problem a newer read found when the recovery's groups read answers later", async () => {
      const problems: PrintProblem[] = [
        {
          workingOrderId: "wo-4",
          stationId: "st-1",
          stationName: "Cocina",
          printerIds: ["p-kitchen"],
          lineIds: [],
          since: "2026-09-27T10:00:00Z",
        },
      ];
      const reprintOrder = vi.fn().mockResolvedValue(undefined);
      const { el, store, detail, listGroups } = await raced("submit", { reprintOrder });
      const groups = [{ ...mains, state: "fired", firedAt: "2026-10-17T12:00:00.000Z" }, desserts];
      let finishOlder!: () => void;
      api.submitDraft!.mockReset().mockImplementationOnce(() => {
        listGroups
          .mockImplementationOnce(
            () =>
              new Promise((resolve) => {
                finishOlder = () => resolve({ revision: 4, groups, printProblems: [] });
              }),
          )
          .mockResolvedValue({ revision: 4, groups, printProblems: problems });
        api.getTablesState!.mockResolvedValue([
          { ...table4, party: { ...table4.party!, revision: 4 } },
          table7,
        ]);
        throw { code: "group.not_held", status: 409, groupId: mains.id };
      });
      const groupReads = listGroups.mock.calls.length;
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(finishOlder).toBeTypeOf("function"));
      emit(tableOrder(el)!, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
      await vi.waitFor(() => expect(tableOrder(el)!.printProblems).toEqual(problems));
      finishOlder();
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await vi.waitFor(() => expect(banner(el)?.textContent?.trim()).toBe(MAINS_CHANGED));
      await flush(el, 6);
      expect(reprintOrder).toHaveBeenCalledOnce();
      expect(listGroups).toHaveBeenCalledTimes(groupReads + 2);
      expect(tableOrder(el)!.printProblems).toEqual(problems);
    });

    it("keeps the groups and current orders the recovery read when an older read answers later", async () => {
      const reprintOrder = vi.fn().mockResolvedValue(undefined);
      const { el, store, detail, listGroups } = await raced("submit", { reprintOrder });
      let finishOlder!: () => void;
      listGroups.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishOlder = () =>
              resolve({ revision: 3, groups: [mains, desserts], printProblems: [] });
          }),
      );
      api.readCurrentOrders!.mockResolvedValueOnce({ ...current, nextDisplayNumber: 3 });
      const groupReads = listGroups.mock.calls.length;
      emit(tableOrder(el)!, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
      await vi.waitFor(() => expect(finishOlder).toBeTypeOf("function"));
      api.readCurrentOrders!.mockResolvedValue({ ...current, nextDisplayNumber: 12 });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await vi.waitFor(() => expect(banner(el)?.textContent?.trim()).toBe(MAINS_CHANGED));
      const recovered = [
        { ...mains, state: "fired", firedAt: "2026-10-17T12:00:00.000Z" },
        desserts,
      ];
      expect(tableOrder(el)!.groups).toEqual(recovered);
      expect(tableOrder(el)!.currentOrders?.nextDisplayNumber).toBe(12);
      finishOlder();
      await flush(el, 6);
      expect(reprintOrder).toHaveBeenCalledOnce();
      expect(listGroups).toHaveBeenCalledTimes(groupReads + 2);
      expect(tableOrder(el)!.groups).toEqual(recovered);
      expect(tableOrder(el)!.currentOrders?.nextDisplayNumber).toBe(12);
    });

    it.each([
      ["whose groups read fails", "submit"],
      ["that finds every target still held", "save"],
    ] as const)(
      "shows a printing problem an older read answers after a recovery %s",
      async (_ending, refused) => {
        const problems: PrintProblem[] = [
          {
            workingOrderId: "wo-4",
            stationId: "st-1",
            stationName: "Cocina",
            printerIds: ["p-kitchen"],
            lineIds: [],
            since: "2026-09-27T10:00:00Z",
          },
        ];
        const reprintOrder = vi.fn().mockResolvedValue(undefined);
        const { el, store, detail, listGroups } = await raced("submit", { reprintOrder });
        let finishOlder!: () => void;
        listGroups.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishOlder = () =>
                resolve({ revision: 3, groups: [mains, desserts], printProblems: problems });
            }),
        );
        emit(tableOrder(el)!, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
        await vi.waitFor(() => expect(finishOlder).toBeTypeOf("function"));
        const groupReads = listGroups.mock.calls.length;
        const refusal = { code: "group.not_held", status: 409, groupId: mains.id };
        if (refused === "submit") {
          listGroups.mockRejectedValueOnce(new Error("offline"));
          api.submitDraft!.mockReset().mockImplementationOnce(() => {
            throw refusal;
          });
        } else {
          store.setLinePlaces([1], { kind: "new", slot: 5, afterGroupId: mains.id });
          api.saveDraft!.mockImplementationOnce(() => {
            throw refusal;
          });
        }
        emit(tableOrder(el)!, "submit-draft", detail);
        await vi.waitFor(() => expect(store.sending).toBe(false));
        await vi.waitFor(() => expect(listGroups).toHaveBeenCalledTimes(groupReads + 1));
        await flush(el, 6);
        expect(api.submitDraft).toHaveBeenCalledTimes(refused === "submit" ? 1 : 0);
        expect(tableOrder(el)!.printProblems).toEqual([]);
        finishOlder();
        await vi.waitFor(() => expect(tableOrder(el)!.printProblems).toEqual(problems));
      },
    );

    it("keeps the Floor on the repair's newer floor when a floor read started before it answers last", async () => {
      const { el, detail, store } = await raced("submit");
      let answerOlder!: (tables: TableState[]) => void;
      api.getTablesState!.mockImplementationOnce(
        () => new Promise((resolve) => (answerOlder = resolve)),
      );
      const reads = api.getTablesState!.mock.calls.length;
      emit(floor(el)!, "floor-refresh", { poll: true });
      await flush(el);
      expect(api.getTablesState!.mock.calls.length).toBe(reads + 1);

      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await vi.waitFor(() => expect(banner(el)?.textContent?.trim()).toBe(MAINS_CHANGED));
      expect(api.getTablesState!.mock.calls.length).toBe(reads + 2);
      const t4Revision = () =>
        floor(el)!.tables.find((each) => each.id === "t4")?.party?.revision ?? null;
      expect(t4Revision()).toBe(4);

      answerOlder([table4, table7]);
      await flush(el, 6);
      expect(t4Revision()).toBe(4);
    });

    it.each(["getTablesState", "listGroups", "readCurrentOrders", "listDrafts"] as const)(
      "retains the candidate without another save or send when recovery %s fails",
      async (read) => {
        const { el, store, before, detail } = await raced("submit");
        const places = structuredClone(before.map((line) => line.place));
        api[read]!.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        emit(tableOrder(el)!, "submit-draft", detail);
        await vi.waitFor(() => expect(store.sending).toBe(false));
        await flush(el, 6);
        expect(api.submitDraft).toHaveBeenCalledOnce();
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(store.lines.map((line) => line.place)).toEqual(places);
        expect(store.lines.every((line, index) => line === before[index])).toBe(true);
        expect(banner(el)?.textContent).toContain(
          "Could not refresh the order. Your dishes are unchanged.",
        );
      },
    );

    it("keeps the dishes ready to send when the group recovery read never answers", async () => {
      const { el, store, before, detail } = await raced("submit");
      const places = structuredClone(before.map((line) => line.place));
      let reading = false;
      api.readCurrentOrders!.mockImplementationOnce(() => {
        reading = true;
        return new Promise(() => {});
      });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        emit(tableOrder(el)!, "submit-draft", detail);
        await flush(el, 6);
        expect(reading).toBe(true);
        expect(store.sending).toBe(true);

        await vi.advanceTimersByTimeAsync(150_000);
        await flush(el, 6);
        expect(store.sending).toBe(false);
        expect(store.lines.map((line) => line.place)).toEqual(places);
        expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
        expect(banner(el)?.textContent).toContain(
          "Could not refresh the order. Your dishes are unchanged.",
        );
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(api.submitDraft).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    });

    it.each(["missing-party", "older-party", "older-groups", "older-orders"] as const)(
      "keeps the saved candidate and waits when recovery returns %s",
      async (snapshot) => {
        const { el, store, before, detail } = await raced("submit");
        api.submitDraft!.mockReset().mockImplementationOnce(() => {
          api.getTablesState!.mockResolvedValue([
            {
              ...table4,
              party:
                snapshot === "missing-party"
                  ? null
                  : {
                      ...table4.party!,
                      revision: snapshot === "older-party" ? 2 : 4,
                    },
            },
            table7,
          ]);
          api.listGroups!.mockResolvedValue({
            revision: snapshot === "older-groups" ? 2 : 4,
            groups: [desserts],
            printProblems: [],
          });
          api.readCurrentOrders!.mockResolvedValue({
            ...current,
            revision: snapshot === "older-orders" ? 2 : 4,
          });
          throw { code: "group.not_held", status: 409, groupId: mains.id };
        });
        emit(tableOrder(el)!, "submit-draft", detail);
        await vi.waitFor(() => expect(store.sending).toBe(false));
        await flush(el, 6);
        expect(store.lines.map((line) => line.place)).toEqual([
          { kind: "join", groupId: "held-mains" },
          { kind: "new", slot: 4, afterGroupId: "held-mains" },
          { kind: "new", slot: 8, afterGroupId: "held-desserts" },
        ]);
        expect(store.lines.every((line, index) => line === before[index])).toBe(true);
        expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(api.submitDraft).toHaveBeenCalledOnce();
        expect(banner(el)?.textContent).toContain(codeMessage("party.out_of_date"));
      },
    );

    it("keeps restored held targets after a delayed group refusal", async () => {
      const { el, store, before, detail } = await raced("submit");
      api.submitDraft!.mockReset().mockImplementationOnce(() => {
        api.listGroups!.mockResolvedValue({
          revision: 4,
          groups: [mains, desserts],
          printProblems: [],
        });
        api.getTablesState!.mockResolvedValue([
          { ...table4, party: { ...table4.party!, revision: 4 } },
          table7,
        ]);
        throw { code: "group.not_held", status: 409, groupId: mains.id };
      });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await flush(el, 6);
      expect(store.lines.map((line) => line.place)).toEqual([
        { kind: "join", groupId: "held-mains" },
        { kind: "new", slot: 4, afterGroupId: "held-mains" },
        { kind: "new", slot: 8, afterGroupId: "held-desserts" },
      ]);
      expect(store.lines.every((line, index) => line === before[index])).toBe(true);
      expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(banner(el)).not.toBeNull();
    });

    it("sends no second save of the refused lines when a read lands while the send repairs their places", async () => {
      const { el, store, detail, listGroups } = await raced("save");
      const saves = api.saveDraft!.mock.calls.length;
      let answerGroups!: (groups: unknown) => void;
      listGroups.mockImplementationOnce(() => new Promise((resolve) => (answerGroups = resolve)));
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(answerGroups).toBeDefined());
      expect(api.saveDraft).toHaveBeenCalledTimes(saves + 1);

      window.dispatchEvent(new Event("focus"));
      await flush(el, 6);
      await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));

      expect(store.sending).toBe(true);
      expect(api.saveDraft).toHaveBeenCalledTimes(saves + 1);
      answerGroups({
        revision: 4,
        groups: [{ ...mains, state: "fired", firedAt: "2026-10-17T12:00:00.000Z" }, desserts],
        printProblems: [],
      });
      await vi.waitFor(() => expect(store.sending).toBe(false));
      expect(api.saveDraft).toHaveBeenCalledTimes(saves + 2);
      expect(
        server.drafts[0]!.lines.map((line) => [line.slot, line.joinGroupId, line.afterGroupId]),
      ).toEqual([
        [0, null, null],
        [0, null, null],
        [8, null, "held-desserts"],
      ]);
    });

    it("keeps corrected dishes locally when their recovery save goes offline", async () => {
      const { el, store, detail } = await raced("submit");
      api
        .saveDraft!.mockImplementationOnce(async (partyId, save) =>
          server.snapshot(server.save(partyId, save)),
        )
        .mockRejectedValueOnce(new TypeError("Failed to fetch"));
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await flush(el, 6);
      expect(retainedCandidate(el)?.lines.map((line) => line.place)).toEqual([
        { kind: "fire" },
        { kind: "fire" },
        { kind: "new", slot: 8, afterGroupId: "held-desserts" },
      ]);
      expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
      expect(draft(el).editsLocked).toBe(true);
      expect(server.drafts[0]!.lines[0]!.joinGroupId).toBe("held-mains");
      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(banner(el)?.textContent).toContain(t("table.draft_recovery_failed"));
    });

    it("retains corrected local lines separately when their save loses a revision race", async () => {
      const { el, store, before, detail } = await raced("submit");
      api
        .saveDraft!.mockImplementationOnce(async (partyId, save) =>
          server.snapshot(server.save(partyId, save)),
        )
        .mockImplementationOnce(() => {
          const own = server.drafts[0]!;
          own.revision++;
          own.lines = own.lines.map((line) => ({ ...line, quantity: "9" }));
          throw { code: "draft.out_of_date", status: 409 };
        });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await flush(el, 6);
      expect(rows(el)).toEqual(["Steak ×9", "Beer ×9", "Flan ×9"]);
      expect(draft(el).editsLocked).toBe(true);
      expect(
        retainedCandidate(el)?.lines.map((line) => [line.product.name, line.quantity]),
      ).toEqual([
        ["Steak", "1"],
        ["Beer", "1"],
        ["Flan", "1"],
      ]);
      expect(retainedCandidate(el)?.lines.map((line) => line.place)).toEqual([
        { kind: "fire" },
        { kind: "fire" },
        { kind: "new", slot: 8, afterGroupId: "held-desserts" },
      ]);
      expect(retainedCandidate(el)?.lines.map((line) => line.draftLineId)).toEqual(
        before.map((line) => line.draftLineId),
      );
      expect(server.drafts[0]!.lines.map((line) => line.quantity)).toEqual(["9", "9", "9"]);
      expect(api.saveDraft).toHaveBeenCalledTimes(2);
      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    });

    it("ignores a target recovery after another table replaced its draft", async () => {
      const { el, store, detail } = await raced("submit");
      let answer!: (value: unknown) => void;
      api.readCurrentOrders!.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
      emit(tableOrder(el)!, "back", {});
      await flush(el, 6);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el, 6);
      answer(current);
      await flush(el, 6);
      expect(tableOrder(el)!.orderId).toBe("wo-7");
      expect(rows(el)).toEqual([]);
      expect(store.lines.map((line) => line.place)).toEqual([
        { kind: "join", groupId: "held-mains" },
        { kind: "new", slot: 4, afterGroupId: "held-mains" },
        { kind: "new", slot: 8, afterGroupId: "held-desserts" },
      ]);
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(banner(el)).toBeNull();
    });

    it("retains the local candidate when the authoritative draft revision moved", async () => {
      const { el, store, before, detail } = await raced("submit");
      api.submitDraft!.mockReset().mockImplementationOnce(() => {
        api.listGroups!.mockResolvedValue({ revision: 4, groups: [desserts], printProblems: [] });
        const own = server.drafts[0]!;
        server.drafts = [
          {
            ...own,
            revision: own.revision + 1,
            lines: own.lines.map((line) => ({ ...line, quantity: "9" })),
          },
        ];
        throw { code: "group.not_held", status: 409, groupId: mains.id };
      });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await flush(el, 6);
      expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
      expect(store.lines.every((line, index) => line === before[index])).toBe(true);
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(server.drafts[0]!.revision).toBe(2);
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    });
  });

  it("says last orders have ended and sends nothing for a dish whose menu period is over", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const store = draft(el);
    emit(tableOrder(el)!, "submit-draft", {
      groups: [{ release: "fire", lineIndexes: [0] }],
      store,
      sent: [{ ...store.lines[0]!, blocked: "period_ended" }],
    });
    await flush(el, 6);
    expect(banner(el)!.textContent).toContain(t("menu.last_orders_ended"));
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it.each([undefined, "pay-and-send"] as const)(
    "shows the invoice a Send answers with and asks for no payment (intent %s)",
    async (intent) => {
      const { el } = await mountApp({
        submitDraft: vi.fn(async (...args: Parameters<DraftServer["apply"]>) => ({
          ...server.apply(...args),
          invoice: saleResult,
        })),
      });
      await openTable(el, "t4", ["payment.take"]);
      await tap(el, "Beer");
      const store = draft(el);
      emit(tableOrder(el)!, "submit-draft", {
        groups: [{ release: "fire", lineIndexes: [0] }],
        store,
        sent: [...store.lines],
        draft: { laterAddition: false },
        intent,
      });
      const paper = () => el.shadowRoot!.querySelector("till-settlement-document-dialog");
      await expect.poll(() => paper()?.result.invoiceNumber).toBe(saleResult.invoiceNumber);
      await flush(el, 8);
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
      expect(paper()).not.toBeNull();
    },
  );

  it("sends Drinks and holds Mains under the ids the save answered", async () => {
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        groups: [],
        ungrouped: [],
        reminder: null,
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");

    await act(el, "send-all");

    expect(api.submitDraft).toHaveBeenCalledOnce();
    const [partyId, draftId, submission] = api.submitDraft.mock.calls[0]!;
    expect([partyId, draftId]).toEqual(["v1", "draft-1"]);
    expect(submission).toEqual({
      dining: "eat_in",
      submissionId: expect.any(String),
      expectedPartyRevision: 3,
      draftRevision: 1,
      expectedEdit: { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
      groups: [
        { release: "fire", lineIds: ["line-2"] },
        { release: "hold", lineIds: ["line-3"] },
      ],
    });
    expect(
      server
        .sentGroups(api.submitDraft.mock.calls[0]![2])
        .map((group) => group.lines.map((line) => line.menuItemId)),
    ).toEqual([["offer-beer"], ["offer-steak"]]);
    expect(server.drafts).toEqual([]);
    expect(tableOrder(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
  });

  it("keeps the unsent lines in the draft, on the server too, after Fire selected now", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    const kept = draft(el).lines[1];

    await toggle(el, "Beer");
    await act(el, "fire-selected");

    expect(server.sentGroups(api.submitDraft.mock.calls[0]![2])).toEqual([
      {
        release: "fire",
        lines: [{ menuItemId: "offer-beer", menuVersionId: "v1", quantity: "1" }],
      },
    ]);
    expect(rows(el)).toEqual(["Steak ×1"]);
    expect(draft(el).lines[0]).toBe(kept);
    expect(savedLines()).toEqual(["offer-steak ×1"]);
    await back(el);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  it("moves a later addition into a held group and submits that saved per-group join", async () => {
    const held: OrderGroup = {
      courseIds: [],
      id: "g-mains",
      position: 1,
      displayNumber: 1,
      numberPartyId: "v1",
      state: "held",
      firedAt: null,
      remindAt: null,
      lineIds: ["l-9"],
      summary: "1 × Steak",
    };
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [held], printProblems: [] }),
      readCurrentOrders: vi.fn().mockResolvedValue(
        current({
          revision: 3,
          nextDisplayNumber: 2,
          reminder: null,
          groups: [
            currentGroup("g-mains", 1, "held", [
              row("l-9", "Steak", "1.000", {
                workingOrderId: "wo-4",
                released: false,
                kitchen: null,
                netAmount: "5.00",
              }),
            ]),
          ],
          ungrouped: [],
        }),
      ),
    });
    await openTable(el);
    await tap(el, "Flan");
    await expect.poll(() => tableOrder(el)!.billEdit?.draftRevision).toBe(1);
    await toggle(el, "Flan");
    const screen = tableOrder(el)!.shadowRoot!;
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);
    pastEarlyPress();
    await userEvent.click(screen.querySelector<HTMLElement>("[data-draft-move]")!);
    await flush(el);
    const dialog = screen.querySelector<HTMLElement>("[data-draft-move-sheet]")!;
    await moveSheetShown(screen);
    await userEvent.click(
      dialog.querySelector<HTMLElement>('[data-draft-move-to="join:g-mains"]')!,
    );
    await moveSheetShown(screen, false);
    await flush(el);
    expect(draft(el).lines[0]!.place).toEqual({ kind: "join", groupId: "g-mains" });
    await act(el, "send-all");

    expect(api.submitDraft.mock.calls[0]![2]).toEqual(
      expect.objectContaining({
        groups: [{ release: "hold", lineIds: ["line-2"], joinGroupId: "g-mains" }],
      }),
    );
  });

  it("sends the same request again when no answer comes, and takes the answer it then gets", async () => {
    const { el } = await mountApp({
      submitDraft: vi
        .fn(server.submitDraft)
        .mockRejectedValueOnce(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await tap(el, "Beer");

    await act(el, "fire-all");
    await vi.waitFor(() => expect(tableOrder(el)).toBeNull(), { timeout: 4000, interval: 50 });
    await flush(el);

    const calls = api.submitDraft.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
    expect(tableOrder(el)).toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("gives up after two more tries, reads the draft again and says to check the tab", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    const reads = api.listDrafts.mock.calls.length;

    await act(el, "fire-all");
    // Two pauses between the three tries run on real time; wait for the message they end in.
    await vi.waitFor(
      () => expect(banner(el)?.textContent).toContain(t("table.round_unconfirmed")),
      {
        timeout: 4000,
        interval: 50,
      },
    );
    await flush(el);

    const calls = api.submitDraft.mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[2]).toEqual(calls[0]);
    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
    expect(rows(el)).toEqual(["Beer ×1", "Steak ×1"]);
  });

  it.each(["cancel", "pay"])("retries Pay and send, then %s", async (action) => {
    const key = "waitron.orderStart." + JSON.stringify([location.origin, "till-dev"]);
    if (action === "pay") {
      localStorage.setItem(key, JSON.stringify({ start: "menu" }));
      onTestFinished(() => localStorage.removeItem(key));
    }
    const takeBillPayment = vi.fn(async () => {
      api.getPartyBills.mockResolvedValue([
        billOf({ status: "settled", total: "5.00", outstanding: "0.00", hasPayments: true }),
      ]);
      return takenOf(
        { applied: "5.00", tendered: "5.00" },
        { total: "5.00", received: "5.00", outstanding: "0.00", status: "settled" },
        invoiceOf("5.00"),
      );
    });
    const submitDraft = vi
      .fn(async (...args: Parameters<DraftServer["apply"]>) => ({
        ...server.apply(...args),
        groups: [],
      }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      ...(action === "pay"
        ? {
            getTill: vi.fn().mockResolvedValue({
              ...till(),
              capabilities: ["print-receipt", "take-cash", "take-orders"],
            }),
            getBillBalance: vi
              .fn()
              .mockResolvedValue(balanceOf({ total: "5.00", outstanding: "5.00" })),
            previewBillPayment: vi.fn().mockResolvedValue(cash("5.00", "0.00")),
            takeBillPayment,
            getReceiptPrintStatus: vi.fn().mockResolvedValue({
              status: "done",
              printerName: "Bar",
              jobId: "one",
              canRetry: false,
            }),
          }
        : {}),
      listZones: vi.fn().mockResolvedValue([
        {
          id: "z1",
          name: "Dining room",
          displayOrder: 0,
          active: true,
          serviceMode: "table_tab",
          tablePayFirst: true,
        },
      ]),
      submitDraft,
      getPartyBills: vi.fn(async (partyId: string) => {
        const owes = submitDraft.mock.calls.length > 1 ? "5.00" : "0.00";
        return [partyBillOf(partyId, "wo-4", 1, { total: owes, outstanding: owes })];
      }),
    });
    const order = await openTable(el, "t4", ["payment.take"]);
    await tap(el, "Beer");
    await showView(order, "order", { ifShown: true });
    await flush(el);
    const pay = order.shadowRoot!.querySelector<HTMLElement>(
      '[data-order-foot-bar] [data-foot="pay"]',
    )!;
    expect(pay.textContent).toContain("Pay and send");
    api.getTabLines.mockClear();
    pastEarlyPress();
    await userEvent.click(pay);
    const sheet = () => el.shadowRoot!.querySelector("till-bill-pay-dialog");
    await expect.poll(sheet, { timeout: 5000 }).not.toBeNull();
    expect(submitDraft).toHaveBeenCalledTimes(2);
    expect(submitDraft.mock.calls[0]![2]).toMatchObject({ intent: "pay-and-send" });
    expect(submitDraft.mock.calls[1]).toEqual(submitDraft.mock.calls[0]);
    expect(api.getTabLines).toHaveBeenCalledWith("wo-4");
    expect(api.getTabLines.mock.invocationCallOrder[0]).toBeGreaterThan(
      submitDraft.mock.invocationCallOrder[1]!,
    );
    if (action === "pay") {
      await skipGuestBill(el, flush);
      await typeCash(el, "5");
      await pressPayment(el, "[data-pay-continue]");
      await expect.poll(() => takeBillPayment.mock.calls.length).toBe(1);
      const next = () =>
        el
          .shadowRoot!.querySelector("till-settlement-document-dialog")
          ?.shadowRoot?.querySelector("till-paid-screen")
          ?.shadowRoot?.querySelector<HTMLElement>("[data-pay-next]");
      await expect.poll(() => next()?.textContent?.trim()).toBe("New sale");
      await userEvent.click(next()!);
      await expect
        .poll(() => el.shadowRoot!.querySelector("till-counter-screen")?.store.unplaced)
        .toBe(true);
      return;
    }
    emit(sheet()!, "bill-pay-close");
    await expect.poll(sheet).toBeNull();
    expect(tableOrder(el)!.activeTableId).toBe("t4");
    expect(rows(el)).toEqual([]);
  });

  it("shows the draft as the server holds it after a reply that never came", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn(async (...args: Parameters<DraftServer["apply"]>) => {
        server.apply(...args);
        throw new TypeError("Failed to fetch");
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    await toggle(el, "Beer");

    await act(el, "fire-selected");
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
    expect(rows(el)).toEqual(["Steak ×1"]);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
  });

  it("saves the lines under the new menu version, then sends them once under a new id", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn(server.submitDraft).mockRejectedValueOnce({
        code: "menu.version_changed",
        status: 409,
        menus: [{ menuId: "lunch", liveVersionId: "v2" }],
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    api.listZoneOffers.mockResolvedValue(zoneOffers("v2"));

    await act(el, "fire-all");

    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(api.saveDraft.mock.calls[1]![1].lines).toEqual([
      expect.objectContaining({ menuItemId: "offer-beer", menuVersionId: "v2" }),
    ]);
    const calls = api.submitDraft.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]![2].submissionId).not.toBe(calls[0]![2].submissionId);
    expect(server.sentGroups(api.submitDraft.mock.calls[1]![2])[0]!.lines).toEqual([
      { menuItemId: "offer-beer", menuVersionId: "v2", quantity: "1" },
    ]);
    expect(tableOrder(el)).toBeNull();
  });

  it("sends nothing more when the new version changed a price, and saves what is confirmed", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({
        code: "menu.version_changed",
        status: 409,
        menus: [{ menuId: "lunch", liveVersionId: "v2" }],
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    api.listZoneOffers.mockResolvedValue(zoneOffers("v2", { Beer: "6.00" }));

    await act(el, "fire-all");
    const dialog = el.shadowRoot!.querySelector("till-basket-refresh-dialog")!;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.click();
    await flush(el);
    await cancelSelecting(tableOrder(el)!);
    await back(el);

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(server.drafts[0]!.lines[0]!.menuVersionId).toBe("v2");
  });

  it("reads the draft again when another device changed it, and sends nothing", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "draft.out_of_date", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");
    const reads = api.listDrafts.mock.calls.length;

    await act(el, "fire-all");

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(banner(el)!.textContent).toContain(t("table.draft_changed_elsewhere"));
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("reads the draft again when someone took it over, and says so", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({
        code: "draft.taken_over",
        status: 409,
        ownerId: "p2",
        ownerName: "Sam",
      }),
    });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    server.drafts[0]!.ownerId = "p2";

    await act(el, "fire-all");

    expect(banner(el)!.textContent).toContain(
      t("table.draft_taken_over_unsent").replace("{name}", "Sam"),
    );
    expect(banner(el)!.textContent).not.toContain(codeMessage("draft.taken_over"));
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(api.submitDraft).toHaveBeenCalledOnce();
  });

  it("says someone else took it over when the refusal names no one", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "draft.taken_over", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await act(el, "fire-all");

    expect(banner(el)!.textContent).toContain(t("table.draft_taken_over_unsent_unnamed"));
  });

  it("reloads the draft, sends nothing and says so when the saved draft no longer lines up", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    draft(el).setLineExtras(0, { note: "cold" });
    await tap(el, "Beer");
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×1", "Beer ×1"]);
    // Held, so the edit is saved by Send and never first by its own timer.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    draft(el).setLineExtras(1, { note: "cold" });

    await act(el, "fire-all");

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.draft_recount"));
    expect(rows(el)).toEqual(["Beer ×2"]);
  });

  it("sends nothing for lines that are not in the party's draft", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const elsewhere = new WorkingOrderStore();

    emit(tableOrder(el)!, "submit-draft", {
      lines: [{ menuItemId: "offer-beer", quantity: "1" }],
      groups: [{ release: "fire", lineIndexes: [0] }],
      store: elsewhere,
      sent: elsewhere.lines,
    });
    await flush(el);

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it("says a failed save and sends nothing", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    // Held, so the edit is saved by Send and never first by its own timer.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");

    await act(el, "fire-all");

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)?.textContent ?? "").toContain(t("table.error"));
    expect(rows(el)).toEqual([]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(draft(el).editsLocked).toBe(true);
  });

  it("says a refused save and sends nothing", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "party.not_open", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await act(el, "fire-all");

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
  });

  it("says a save refused on a full disk and sends nothing", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await act(el, "fire-all");

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(codeMessage("storage.disk_full"));
  });

  it.each(["en-GB", "es-ES"])(
    "says a save refused while the start's time is unconfirmed can't be recorded, and sends nothing (%s)",
    async (locale) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till(), locale }),
        saveDraft: vi.fn().mockRejectedValue({ code: "clock.unconfirmed", status: 409 }),
      });
      expect(currentLocale()).toBe(locale);
      await openTable(el);
      await tap(el, "Beer");

      await act(el, "fire-all");

      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(banner(el)!.textContent).toContain(codeMessage("clock.unconfirmed", locale));
      expect(banner(el)!.textContent).not.toContain(codeMessage("server.internal", locale));
    },
  );
});

/** A request that gets no answer: it rejects only when the signal among its arguments is aborted. */
const noAnswer = (...args: unknown[]) =>
  new Promise<never>((_resolve, reject) => {
    const { signal } = args.at(-1) as { signal: AbortSignal };
    signal.addEventListener("abort", () =>
      reject(new DOMException("The operation was aborted.", "AbortError")),
    );
  });

const sending = (el: TillApp) =>
  tableOrder(el)!.shadowRoot!.querySelector("[data-round-sending]") !== null;
/** The round takes no edits while a Send is under way, before its status line shows too. */
const roundLocked = (el: TillApp) =>
  tableOrder(el)!.shadowRoot!.querySelector("[data-round-controls]")!.hasAttribute("inert");

describe("till-app: a refused save when the draft is sent", () => {
  it("sends the refused edits again at Send, and says the refusal", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "party.not_open", status: 409 }),
    });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await flush(el);
    expect(api.saveDraft).toHaveBeenCalledOnce();

    await act(el, "fire-all");

    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
    expect(tableOrder(el)).not.toBeNull();
  });

  it("says an ended session at Send", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "session.required", status: 401 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await act(el, "fire-all");

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(codeMessage("session.required"));
  });

  it("says a closed party in its own words when the submission is refused, and stays on the table", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "party.not_open", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");
    const floorReads = api.getTablesState.mock.calls.length;

    await act(el, "fire-all");

    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
    expect(tableOrder(el)).not.toBeNull();
    expect(api.getTablesState.mock.calls.length).toBe(floorReads);
    expect(rows(el)).toEqual(["Beer ×1"]);
  });
});

describe("till-app: a draft that cannot be saved or read", () => {
  it("says a change that could not be saved when the table is left", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await tap(el, "Beer");

    await back(el);

    expect(banner(el)!.textContent).toContain(t("table.draft_save_failed"));
  });

  it("shows no draft over the saved one when it cannot be read, and says so", async () => {
    const { el } = await mountApp({
      listDrafts: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);

    expect(tableOrder(el)).not.toBeNull();
    expect(browser(el)).toBeNull();
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-draft-action]")).toBeNull();
    expect(banner(el)!.textContent).toContain(t("table.draft_read_failed"));
  });
});

describe("till-app: signing out while a save is out", () => {
  it("starts no save after sign-out begins", async () => {
    let answer!: () => void;
    const { el } = await mountApp();
    await openTable(el);
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await tap(el, "Steak");
    // The second save is queued behind the first, which is still out.
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);

    emit(tableOrder(el)!, "logout");
    await flush(el);
    answer();
    await flush(el);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.logout).toHaveBeenCalledOnce();
  });

  it("sends the sign-out only once the save answers, with the next person's sign-in under way", async () => {
    let answer!: () => void;
    const { el } = await mountApp({
      listStaff: vi.fn().mockResolvedValue([
        { personId: "p1", displayName: "Ana" },
        { personId: "p2", displayName: "Sam" },
      ]),
      login: vi.fn(() => new Promise<never>(() => {})),
    });
    await openTable(el);
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);

    localStorage.removeItem("waitron.lastOperator.till-dev");
    emit(tableOrder(el)!, "logout");
    await flush(el);
    const signingIn = lock(el);
    const nextPerson = () => signingIn.shadowRoot!.querySelector<HTMLElement>('[data-person="p2"]');
    await vi.waitFor(() => expect(nextPerson()).not.toBeNull());
    nextPerson()!.click();
    await signingIn.updateComplete;
    emit(signingIn.shadowRoot!.querySelector("till-numeric-pad")!, "wt-change", { value: "5555" });
    await signingIn.updateComplete;
    signingIn.shadowRoot!.querySelector<HTMLElement>(".submit")!.click();
    await flush(el);
    expect(api.login).toHaveBeenCalledWith("p2", "5555");
    expect(api.logout).not.toHaveBeenCalled();

    answer();
    await flush(el);

    expect(api.logout).toHaveBeenCalledOnce();
    expect(api.logout).toHaveBeenCalledWith(undefined, { signOutDashboard: true });
  });

  it("sends one sign-out after a second sign-in on a tab with no sign-out between them", async () => {
    const { el } = await mountApp();
    await openTable(el);
    emit(shell(el), "device-unauthorized");
    await flush(el);
    await signIn(el, "p2", "Sam");

    emit(shell(el), "logout");
    await flush(el);

    expect(api.logout).toHaveBeenCalledOnce();
    expect(api.logout).toHaveBeenCalledWith(undefined, { signOutDashboard: true });
  });

  it("leaves the next person in when the save is refused for its person after sign-out", async () => {
    let refuse!: () => void;
    const { el } = await mountApp();
    await openTable(el);
    server.saveDraft.mockImplementationOnce(
      () =>
        new Promise<never>((_resolve, reject) => {
          refuse = () => reject({ code: "session.person_not_signed_in", status: 409 });
        }),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");

    refuse();
    await flush(el, 6);

    expect(lock(el)).toBeNull();
    expect(shell(el)).not.toBeNull();
    expect(api.logout).not.toHaveBeenCalled();
  });

  describe("and the save gets no answer", () => {
    async function settleTimers(el: TillApp, ms: number): Promise<void> {
      await vi.advanceTimersByTimeAsync(ms);
      for (let i = 0; i < 3; i++) {
        await vi.advanceTimersByTimeAsync(0);
        await el.updateComplete;
      }
    }

    async function signOutWithSaveUnanswered(el: TillApp): Promise<void> {
      await openTable(el);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      press(el, "Beer");
      await settleTimers(el, DRAFT_SAVE_DELAY_MS);
      expect(api.saveDraft).toHaveBeenCalledOnce();
      emit(tableOrder(el)!, "logout");
      await settleTimers(el, 0);
      expect(lock(el)).not.toBeNull();
    }

    it("locks at once and tells the server only when the save's 150-second limit has passed", async () => {
      const { el } = await mountApp({ saveDraft: vi.fn(noAnswer) });
      await signOutWithSaveUnanswered(el);

      await settleTimers(el, 150_000 - DRAFT_SAVE_DELAY_MS - 1);
      expect(api.logout).not.toHaveBeenCalled();
      await settleTimers(el, DRAFT_SAVE_DELAY_MS + 1);

      expect(api.logout).toHaveBeenCalledOnce();
    });

    // The same person is the case that matters: the old sign-out names them, so it would end their
    // new session.
    it.each([
      ["the next person", "p2", "Sam"],
      ["the same person", "p1", "Ana"],
    ])("lets %s in at once, and never sends the old sign-out", async (_who, id, name) => {
      const { el } = await mountApp({ saveDraft: vi.fn(noAnswer) });
      await signOutWithSaveUnanswered(el);

      await settleTimers(el, 1_000);
      server.personId = id;
      server.personName = name;
      emit(lock(el), "logged-in", { personId: id, displayName: name, permissions: [] });
      await settleTimers(el, 0);
      expect(lock(el)).toBeNull();
      expect(shell(el)).not.toBeNull();

      await settleTimers(el, 150_000);

      expect(api.logout).not.toHaveBeenCalled();
      expect(lock(el)).toBeNull();
    });
  });
});

describe("till-app: a Send the session outlives", () => {
  it("sends nothing as the next person when Send was waiting on a save at sign-out", async () => {
    const sentBy: string[] = [];
    const { el } = await mountApp({ submitDraft: submitRecordingWho(sentBy) });
    await openTable(el);
    const answer = holdNextSave();
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(api.saveDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el, 8);

    expect(sentBy).toEqual([]);
    expect(server.drafts.map((each) => [each.ownerId, each.lines.length])).toEqual([["p1", 1]]);
    expect(banner(el)).toBeNull();
  });

  it("does not send again as the next person a Send whose reply was lost after sign-out", async () => {
    let lose!: () => void;
    const sentBy: string[] = [];
    const { el } = await mountApp({
      submitDraft: submitRecordingWho(sentBy, (resolve) => (lose = resolve)),
    });
    await openTable(el);
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(sentBy).toEqual(["p1"]);

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    const reads = api.listDrafts.mock.calls.length;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    lose();
    await vi.advanceTimersByTimeAsync(2 * SUBMIT_RETRY_PAUSE_MS);
    vi.useRealTimers();
    await flush(el);

    expect(sentBy).toEqual(["p1"]);
    expect(api.listDrafts.mock.calls.length).toBe(reads);
    expect(banner(el)).toBeNull();
  });

  it("says nothing to the next person when the read after a lost reply answers after sign-out", async () => {
    let answer!: () => void;
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    const read = server.listDrafts.getMockImplementation()!;
    server.listDrafts.mockImplementationOnce(async (partyId: string) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return read(partyId);
    });
    await tap(el, "Beer");
    await act(el, "fire-all");
    // Two pauses between the three tries run on real time; wait for the read they end in.
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"), { timeout: 4000, interval: 50 });
    await flush(el);
    expect(api.submitDraft).toHaveBeenCalledTimes(3);

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el, 6);

    expect(banner(el)).toBeNull();
  });

  it("says nothing to the next person when the floor read after a party changed elsewhere answers after sign-out", async () => {
    let answer!: () => void;
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
    });
    await openTable(el);
    api.getTablesState.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return [table4, table7];
    });
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(api.submitDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el, 6);

    expect(banner(el)).toBeNull();
  });

  it("asks the next person nothing when the offers read after a newer menu version answers after sign-out", async () => {
    let answer!: () => void;
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({
        code: "menu.version_changed",
        status: 409,
        menus: [{ menuId: "lunch", liveVersionId: "v2" }],
      }),
    });
    await openTable(el);
    api.listZoneOffers.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return zoneOffers("v2", { Beer: "6.00" });
    });
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(api.submitDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el, 6);

    expect(el.shadowRoot!.querySelector("till-basket-refresh-dialog")).toBeNull();
    expect(banner(el)).toBeNull();
    expect(api.submitDraft).toHaveBeenCalledOnce();
  });

  const refuseSend = (code: string) => api.submitDraft.mockRejectedValue({ code, status: 409 });

  it.each([
    [
      "the draft read after a save that lost a dish",
      () => {
        api.saveDraft.mockImplementationOnce(async (partyId, save) =>
          server.snapshot(server.save(partyId, { ...save, lines: [] })),
        );
        return holdNext(api.listDrafts);
      },
    ],
    [
      "the draft read after a refused Send",
      () => {
        refuseSend("draft.out_of_date");
        return holdNext(api.listDrafts);
      },
    ],
    [
      "the order read after its group was gone",
      () => {
        refuseSend("group.not_held");
        return holdNext(api.getTabLines);
      },
    ],
  ])("says nothing to the next person when %s answers after sign-out", async (_, hold) => {
    const { el } = await mountApp();
    await openTable(el);
    const read = hold();
    press(el, "Beer");
    const store = draft(el);
    emit(tableOrder(el)!, "submit-draft", {
      groups: [{ release: "fire", lineIndexes: [0] }],
      store,
      sent: [...store.lines],
    });
    await read.asked;
    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    read.release();
    await flush(el, 8);
    expect(banner(el)).toBeNull();
  });

  it.each([
    ["sent to another bill", "signs out", true],
    ["left unanswered", "signs out", false],
    ["sent to another bill", "opens table 7", true],
  ] as const)(
    "does not move the bill on screen after a Send %s when the sender %s before the floor is read",
    async (_, leaves, answered) => {
      const { el } = await mountApp({
        submitDraft: vi.fn(async (...args: Parameters<DraftServer["apply"]>) => {
          if (!answered) throw new TypeError("Failed to fetch");
          return { ...server.apply(...args), tabId: "wo-new" };
        }),
        getPartyBills: vi.fn(async (partyId: string) =>
          (partyId === "v1" ? ["wo-4", "wo-new"] : ["wo-7"]).map((id) => partyBillOf(partyId, id)),
        ),
      });
      await openTable(el);
      await tap(el, "Beer");
      const read = holdNext(api.getTablesState);
      const store = draft(el);
      emit(tableOrder(el)!, "submit-draft", {
        groups: [{ release: "fire", lineIndexes: [0] }],
        billId: "wo-new",
        store,
        sent: [...store.lines],
      });
      await read.asked;
      const next = leaves === "signs out" ? "t4" : "t7";
      if (leaves === "signs out") {
        emit(tableOrder(el)!, "logout");
        await flush(el);
        await signIn(el, "p2", "Sam");
      }
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: next, seated: true });
      await flush(el);
      const shown = next === "t4" ? "wo-4" : "wo-7";
      expect(tableOrder(el)!.orderId).toBe(shown);
      read.release();
      await flush(el, 8);
      expect(tableOrder(el)!.orderId).toBe(shown);
      expect(api.getTabLines).not.toHaveBeenCalledWith("wo-new");
    },
  );

  it("leaves the next person where they are when the reads after a Send answer after sign-out", async () => {
    let answer!: () => void;
    const { el } = await mountApp();
    await openTable(el);
    api.getTabLines.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return { lines: [], revision: 0 };
    });
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(api.submitDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el, 6);

    expect(floor(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
  });
});

describe("till-app: leaving a draft while a save is out, then signing out", () => {
  const table9 = table("t9", "9", null);

  /** Beer's save is held, and Steak is an edit waiting behind it, so the next save queues. */
  async function editBehindHeldSave(el: TillApp): Promise<() => void> {
    const answer = holdNextSave();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await tap(el, "Steak");
    expect(api.saveDraft).toHaveBeenCalledOnce();
    return answer;
  }

  /** Resolves to how many floor reads there had been when the held save answered. */
  async function signOutAndInAsSam(el: TillApp, answer: () => void): Promise<number> {
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    const floorReads = api.getTablesState.mock.calls.length;
    answer();
    await flush(el, 8);
    return floorReads;
  }

  /** Every list, seat and read call so far, with who was signed in when it was sent. */
  function recordingWho() {
    const calls: string[] = [];
    const wrap =
      <A extends unknown[], R>(name: string, call: (...args: A) => R) =>
      (...args: A): R => {
        calls.push(`${name}(${String(args[0])}) as ${server.personId}`);
        return call(...args);
      };
    return { calls, wrap };
  }

  it("seats a free table for the first waiter at once while the left draft saves, and nothing for the next person", async () => {
    const who = recordingWho();
    const { el } = await mountApp({
      listDrafts: vi.fn(who.wrap("listDrafts", server.listDrafts)),
      getTill: vi.fn().mockResolvedValue(till()),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9]),
      seatTable: vi.fn().mockResolvedValue({
        partyId: "v-new",
        tabId: "wo-new",
        revision: 0,
        orderNumber: 12,
      }),
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const answer = await editBehindHeldSave(el);
    const offerReads = api.listZoneOffers.mock.calls.length;
    const tabReads = api.getTabLines.mock.calls.length;
    who.calls.length = 0;
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);

    expect(api.seatTable.mock.calls).toEqual([["t9", 2]]);
    expect(api.getTabLines.mock.calls.slice(tabReads)).toEqual([["wo-new"]]);
    expect(api.listZoneOffers.mock.calls.length).toBe(offerReads);
    expect(who.calls).toEqual(["listDrafts(v-new) as p1"]);
    who.calls.length = 0;
    const seatCalls = api.seatTable.mock.calls.length;
    const tabCalls = api.getTabLines.mock.calls.length;

    await signOutAndInAsSam(el, answer);

    expect(api.seatTable.mock.calls.length).toBe(seatCalls);
    expect(api.getTabLines.mock.calls.length).toBe(tabCalls);
    expect(api.listZoneOffers.mock.calls.length).toBe(offerReads);
    expect(who.calls).toEqual([]);
    expect(tableOrder(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-counter-screen")).not.toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("opens a seated table for the first waiter at once while the left draft saves, and nothing for the next person", async () => {
    const who = recordingWho();
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      listDrafts: vi.fn(who.wrap("listDrafts", server.listDrafts)),
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const answer = await editBehindHeldSave(el);
    const tabReads = api.getTabLines.mock.calls.length;
    const offerReads = api.listZoneOffers.mock.calls.length;
    who.calls.length = 0;
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    expect(api.getTabLines.mock.calls.slice(tabReads)).toEqual([["wo-7"]]);
    expect(who.calls).toEqual(["listDrafts(v7) as p1"]);
    expect(api.listZoneOffers.mock.calls.length).toBe(offerReads);
    const tabCalls = api.getTabLines.mock.calls.length;
    who.calls.length = 0;

    await signOutAndInAsSam(el, answer);

    expect(api.getTabLines.mock.calls.length).toBe(tabCalls);
    expect(api.listZoneOffers.mock.calls.length).toBe(offerReads);
    expect(who.calls).toEqual(["listDrafts(v7) as p2"]);
    expect(tableOrder(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-counter-screen")).not.toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("says nothing to the next person when Back to floor waited on a save at sign-out", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const answer = await editBehindHeldSave(el);
    await back(el);

    const floorReads = await signOutAndInAsSam(el, answer);

    expect(banner(el)).toBeNull();
    expect(api.getTablesState.mock.calls.length).toBe(floorReads);
  });

  it("says nothing to the next person when choosing another tab waited on a save at sign-out", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const answer = await editBehindHeldSave(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);

    const floorReads = await signOutAndInAsSam(el, answer);

    expect(banner(el)).toBeNull();
    expect(api.getTablesState.mock.calls.length).toBe(floorReads);
  });

  describe("when the next person has split a bill off before the save answers", () => {
    const splitting = () => ({
      moveDishes: vi.fn().mockResolvedValue({ billId: "wo-check" }),
      mergeBills: vi.fn().mockResolvedValue(undefined),
      getPartyBills: billsAfterSplit(),
    });

    async function samSplitsBeforeTheSaveAnswers(
      el: TillApp,
      answer: () => void,
      floorTab: string,
    ): Promise<void> {
      emit(shell(el), "logout");
      await flush(el);
      await signIn(el, "p2", "Sam");
      emit(shell(el), "screen-select", { screen: floorTab });
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el);
      emit(tableOrder(el)!, "move-dishes", { lineIds: ["line-1"], toBillId: null });
      await flush(el);
      expect(api.moveDishes).toHaveBeenCalledOnce();
      expect(tableOrder(el)!.orderId).toBe("wo-check");
      answer();
      await flush(el, 8);
    }

    it("keeps Sam on the split-off bill when Back to floor waited on the save and merges nothing back", async () => {
      const { el } = await mountApp(splitting());
      await openTable(el);
      const answer = await editBehindHeldSave(el);
      await back(el);

      await samSplitsBeforeTheSaveAnswers(el, answer, "floor");

      expect(api.mergeBills).not.toHaveBeenCalled();
      expect(banner(el)).toBeNull();
      expect(tableOrder(el)!.orderId).toBe("wo-check");
    });

    it("keeps Sam on the split-off bill when choosing another tab waited on the save and merges nothing back", async () => {
      const { el } = await mountApp(splitting());
      await openTable(el);
      const answer = await editBehindHeldSave(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);

      await samSplitsBeforeTheSaveAnswers(el, answer, "floor");

      expect(api.mergeBills).not.toHaveBeenCalled();
      expect(banner(el)).toBeNull();
      expect(tableOrder(el)!.orderId).toBe("wo-check");
    });

    it("keeps Sam on the split-off bill when opening another table waited on the save and merges nothing back", async () => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue(till()),
        ...splitting(),
      });
      await flush(el);
      await signIn(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
      await flush(el);
      const answer = await editBehindHeldSave(el);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el);

      await samSplitsBeforeTheSaveAnswers(el, answer, "floor");

      expect(api.mergeBills).not.toHaveBeenCalled();
      expect(banner(el)).toBeNull();
      expect(tableOrder(el)!.orderId).toBe("wo-check");
    });
  });
});

describe("till-app: how long a send may take", () => {
  /** Settles answers and renders under fake timers. */
  async function settle(el: TillApp): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
    }
  }

  async function confirmFireAll(el: TillApp): Promise<void> {
    await showView(tableOrder(el)!, "order", { ifShown: true, scripted: true });
    for (const row of tableOrder(el)!.shadowRoot!.querySelectorAll<HTMLElement>(
      '[data-draft-select][aria-checked="false"]',
    ))
      row.click();
    await settle(el);
    pastEarlyPress();
    tableOrder(el)!
      .shadowRoot!.querySelector<HTMLElement>('[data-draft-action="fire-selected"]')!
      .click();
    await settle(el);
  }

  it("cuts a send with no answer off at 150 seconds, not before, and does not send it again", async () => {
    const { el } = await mountApp({ submitDraft: vi.fn(noAnswer) });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await confirmFireAll(el);
    const [, , , options] = api.submitDraft.mock.calls[0] as [
      string,
      string,
      unknown,
      { signal: AbortSignal },
    ];

    await vi.advanceTimersByTimeAsync(149_999);
    await settle(el);
    expect(options.signal.aborted).toBe(false);
    expect(sending(el)).toBe(true);

    await vi.advanceTimersByTimeAsync(1);
    await settle(el);
    expect(options.signal.aborted).toBe(true);
    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(sending(el)).toBe(false);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("waits a moment before sending again after a quick failure", async () => {
    const { el } = await mountApp({
      submitDraft: vi
        .fn(server.submitDraft)
        .mockRejectedValueOnce(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await confirmFireAll(el);
    expect(api.submitDraft).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS - 1);
    expect(api.submitDraft).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    await settle(el);
    expect(api.submitDraft).toHaveBeenCalledTimes(2);
  });

  it("unlocks the draft at the limit when the save before the send gets no answer", async () => {
    const { el } = await mountApp();
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
    await settle(el);
    api.saveDraft.mockImplementation(noAnswer);
    draft(el).setLineCourse(0, "mains");
    await settle(el);
    await confirmFireAll(el);

    await vi.advanceTimersByTimeAsync(149_999);
    await settle(el);
    expect(roundLocked(el)).toBe(true);
    expect(sending(el)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await settle(el);

    expect(roundLocked(el)).toBe(false);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it("unlocks the draft 150 seconds after Send even when a save was already out", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const saveDraft = vi.fn(server.saveDraft).mockImplementationOnce(async (...args) => {
      await held;
      return server.saveDraft(...args);
    });
    const { el } = await mountApp({ saveDraft });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(100_000);
    press(el, "Steak");
    await settle(el);
    release();
    await settle(el);
    api.saveDraft.mockImplementation(noAnswer);
    draft(el).setLineCourse(0, "mains");
    await settle(el);
    await confirmFireAll(el);

    await vi.advanceTimersByTimeAsync(149_999);
    await settle(el);
    expect(roundLocked(el)).toBe(true);
    expect(sending(el)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await settle(el);

    expect(roundLocked(el)).toBe(false);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("does not send again when the limit ends a pause between tries", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn(
        () =>
          new Promise((_resolve, reject) =>
            setTimeout(() => reject(new TypeError("Failed to fetch")), 149_800),
          ),
      ),
    });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await confirmFireAll(el);

    await vi.advanceTimersByTimeAsync(150_000);
    await settle(el);

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(sending(el)).toBe(false);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
  });

  it("unlocks the draft at the limit when the read after a lost reply gets no answer", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    api.listDrafts.mockImplementation(noAnswer);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await confirmFireAll(el);
    await vi.advanceTimersByTimeAsync(2 * SUBMIT_RETRY_PAUSE_MS);
    await settle(el);
    expect(api.submitDraft).toHaveBeenCalledTimes(3);
    expect(sending(el)).toBe(true);

    await vi.advanceTimersByTimeAsync(150_000);
    await settle(el);

    expect(sending(el)).toBe(false);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
  });
});
