import { endSlideOf } from "@waitron/ui/src/test-helpers.js";
import type { TillApp } from "./till-app.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import { openPartyMenu } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { appRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { deviceZonesFixture } from "../test/device-zones.js";
import type { WtInput, WtSelectingHeader } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import type { AllergySendTarget, PartyAllergyRead } from "@waitron/module";
import type { TillApi } from "./api/client.js";
import type { PrintProblem } from "./api/kitchen-api.js";
import { cleanupWidgets, pressTick } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { DRAFT_SAVE_DELAY_MS } from "./state/draft-sync.js";
import { leaveMenuSheet } from "./screens/till-table-order-screen.test-helpers.js";
import { hold, pointer } from "./screens/till-table-order-screen.drag.test-helpers.js";
import type { TillBasket } from "./widgets/basket.js";
import {
  server,
  api,
  mountApp,
  flush,
  emit,
  shell,
  floor,
  tableOrder,
  table4,
  table7,
  draft,
  openTable,
  signIn,
  addDish,
  dialog,
  allergyView,
  menu,
  party,
  table,
  till,
  closeKitchen,
  resetAllergyFixture,
} from "../test/allergy-app-fixture.js";
import { saleResult } from "../test/till-app-fixture.js";
const originalLocale = currentLocale();
usePressClock();
beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

describe("A669 live table editor", () => {
  it("retains a send answer after exhausted network retries and resends its immutable command", async () => {
    const submit = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ submitDraft: submit });
    await openTable(el);
    await addDish(el);
    await userEvent.click(
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
    await vi.waitFor(() => expect(form.refusal).not.toBe(""), { timeout: 5000 });
    expect(dialog(el)).toBe(form);
    expect(draft(el).sending).toBe(true);
    expect(submit).toHaveBeenCalledTimes(3);
    expect(submit.mock.calls[2]![2]).toEqual(submit.mock.calls[0]![2]);
    submit.mockImplementation(server.submitDraft);
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(4));
    expect(submit.mock.calls[3]![2]).toEqual(submit.mock.calls[0]![2]);
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
  });

  it("a send refused for a stale party refreshes and reconfirms before using the new revision", async () => {
    let revision = 3;
    const preview = vi.fn().mockImplementation(async (_id: string, target: AllergySendTarget) => {
      const view = allergyView(null, target);
      return { ...view, snapshot: { ...view.snapshot, revision } };
    });
    const submit = vi
      .fn()
      .mockImplementationOnce(async () => {
        revision = 4;
        throw { code: "party.out_of_date" };
      })
      .mockImplementation(server.submitDraft);
    const { el } = await mountApp({ submitDraft: submit, previewPartyAllergy: preview });
    await openTable(el);
    await addDish(el);
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ revision: 4 }))]);
    api.listGroups!.mockResolvedValue({ revision: 4, groups: [], printProblems: [] });
    api.readCurrentOrders!.mockResolvedValue({
      revision: 4,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    });
    await userEvent.click(
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
    await vi.waitFor(() => expect(form.view.snapshot?.revision).toBe(4));
    expect(submit).toHaveBeenCalledOnce();
    expect(dialog(el)).toBe(form);
    await flush(el, 6);
    expect(draft(el).sending).toBe(true);
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-round-sending]")).toBeNull();
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit.mock.calls[1]![2]).toMatchObject({
      expectedPartyRevision: 4,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    });
    expect(submit.mock.calls[1]![2].submissionId).not.toBe(submit.mock.calls[0]![2].submissionId);
  });

  it("refreshes the full heading after an answer is saved together with a send", async () => {
    const submit = vi.fn(async (...args: Parameters<typeof server.submitDraft>) => {
      const result = await server.submitDraft(...args);
      api.readPartyAllergy!.mockResolvedValue({
        ...allergyView("none"),
        snapshot: { ...allergyView("none").snapshot, revision: 4 },
      });
      return result;
    });
    const { el } = await mountApp({
      submitDraft: submit,
      readPartyAllergy: vi.fn().mockResolvedValue(allergyView(null)),
    });
    const screen = await openTable(el);
    await addDish(el);
    await userEvent.click(
      screen.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(screen.allergyView?.snapshot.answer).toBe("none"));
  });

  it("refreshes a server-stale editor refusal before allowing a separate confirmation", async () => {
    const read = vi.fn().mockResolvedValue(allergyView("none"));
    const save = vi
      .fn()
      .mockImplementationOnce(async () => {
        read.mockResolvedValue({
          ...allergyView("none"),
          snapshot: { ...allergyView("none").snapshot, revision: 4 },
        });
        throw { code: "party.out_of_date" };
      })
      .mockResolvedValue({
        ...allergyView("allergies"),
        snapshot: { ...allergyView("allergies").snapshot, revision: 5 },
      });
    const { el } = await mountApp({ readPartyAllergy: read, savePartyAllergy: save });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ revision: 4 }))]);
    api.listGroups!.mockResolvedValue({ revision: 4, groups: [], printProblems: [] });
    api.readCurrentOrders!.mockResolvedValue({
      revision: 4,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    });
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(form.busy).toBe(false));
    await vi.waitFor(() => expect(form.view.snapshot?.revision).toBe(4));
    expect(save).toHaveBeenCalledOnce();
    expect(who.shadowRoot!.querySelector("input")!.value).toBe("Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]![1].expectedPartyRevision).toBe(4);
    expect(save.mock.calls[1]![1].submissionId).not.toBe(save.mock.calls[0]![1].submissionId);
  });

  it("a late allergy metadata read keeps the newer party, groups and current orders", async () => {
    const preview = vi.fn(async (_id: string, target: AllergySendTarget) => {
      const view = allergyView(null, target);
      return { ...view, snapshot: { ...view.snapshot, revision: 4 } };
    });
    const { el } = await mountApp({ previewPartyAllergy: preview });
    const screen = await openTable(el);
    await addDish(el);
    let answer!: () => void;
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ revision: 4 }))]);
    api.listGroups!.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ revision: 4, groups: [], printProblems: [] });
        }),
    );
    api.readCurrentOrders!.mockResolvedValue({
      revision: 4,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    });
    await userEvent.click(
      screen.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
    api.setPartyName = vi.fn().mockResolvedValue({ revision: 5 });
    api.getTablesState!.mockResolvedValue([
      table("t4", "4", party({ revision: 5, name: "Lunch" })),
    ]);
    api.listGroups!.mockResolvedValue({ revision: 5, groups: [], printProblems: [] });
    api.readCurrentOrders!.mockResolvedValue({
      revision: 5,
      hasGroups: false,
      nextDisplayNumber: 8,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    });
    emit(screen, "name-party", { name: "Lunch" });
    await vi.waitFor(() => expect(screen.party?.revision).toBe(5));
    await vi.waitFor(() => expect(screen.currentOrders?.nextDisplayNumber).toBe(8));
    answer();
    await flush(el, 6);
    expect(screen.party?.revision).toBe(5);
    expect(screen.party?.name).toBe("Lunch");
    expect(screen.currentOrders?.nextDisplayNumber).toBe(8);
    emit(screen, "name-party", { name: "Dinner" });
    await vi.waitFor(() => expect(api.setPartyName).toHaveBeenLastCalledWith("v1", "Dinner", 5));
  });

  it("shows the printing problems the refresh after a stale editor refusal reads with the groups", async () => {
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
    const read = vi.fn().mockResolvedValue(allergyView("none"));
    const save = vi.fn().mockImplementationOnce(async () => {
      read.mockResolvedValue({
        ...allergyView("none"),
        snapshot: { ...allergyView("none").snapshot, revision: 4 },
      });
      throw { code: "party.out_of_date" };
    });
    const { el } = await mountApp({ readPartyAllergy: read, savePartyAllergy: save });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    expect(screen.printProblems).toEqual([]);
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ revision: 4 }))]);
    api.listGroups!.mockResolvedValue({ revision: 4, groups: [], printProblems: problems });
    api.readCurrentOrders!.mockResolvedValue({
      revision: 4,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    });
    const groupReads = api.listGroups!.mock.calls.length;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(form.view.snapshot?.revision).toBe(4));
    await flush(el);
    expect(api.listGroups).toHaveBeenCalledTimes(groupReads + 1);
    expect(screen.printProblems).toEqual(problems);
  });

  it.each([
    ["a slower allergy refresh keeps a printing problem a newer read found", "reprint"],
    [
      "an allergy refresh that answers first leaves the newer read's printing problem showing",
      "allergy",
    ],
  ] as const)("%s", async (_name, answersFirst) => {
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
    const read = vi.fn().mockResolvedValue(allergyView("none"));
    const save = vi.fn().mockImplementationOnce(async () => {
      read.mockResolvedValue({
        ...allergyView("none"),
        snapshot: { ...allergyView("none").snapshot, revision: 4 },
      });
      throw { code: "party.out_of_date" };
    });
    let finishReprint!: () => void;
    const { el } = await mountApp({
      readPartyAllergy: read,
      savePartyAllergy: save,
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [], printProblems: problems }),
      reprintOrder: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finishReprint = resolve;
          }),
      ),
    });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    expect(screen.printProblems).toEqual(problems);
    await userEvent.click(
      screen.shadowRoot!.querySelector<HTMLElement>("[data-print-problem-reprint]")!,
    );
    await vi.waitFor(() => expect(finishReprint).toBeTypeOf("function"));
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ revision: 4 }))]);
    const newerProblems = [{ ...problems[0]!, workingOrderId: "wo-check", stationName: "Bar" }];
    let finishOlder!: () => void;
    api
      .listGroups!.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishOlder = () => resolve({ revision: 4, groups: [], printProblems: [] });
          }),
      )
      .mockResolvedValue({ revision: 4, groups: [], printProblems: newerProblems });
    api.readCurrentOrders!.mockResolvedValue({
      revision: 4,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    });
    const groupReads = api.listGroups!.mock.calls.length;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(finishOlder).toBeTypeOf("function"));
    if (answersFirst === "allergy") {
      finishOlder();
      await vi.waitFor(() => expect(form.view.snapshot?.revision).toBe(4));
      expect(screen.printProblems).toEqual([]);
    }
    finishReprint();
    await vi.waitFor(() => expect(api.listGroups).toHaveBeenCalledTimes(groupReads + 2));
    await flush(el, 6);
    expect(screen.printProblems).toEqual(newerProblems);
    if (answersFirst === "reprint") {
      finishOlder();
      await vi.waitFor(() => expect(form.view.snapshot?.revision).toBe(4));
    }
    await flush(el);
    expect(api.listGroups).toHaveBeenCalledTimes(groupReads + 2);
    expect(screen.shadowRoot!.querySelector("[data-print-problem]")).not.toBeNull();
    expect(screen.printProblems).toEqual(newerProblems);
  });

  it("a slower read after a Reprint keeps a printing problem a newer allergy refresh found", async () => {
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
    const read = vi.fn().mockResolvedValue(allergyView("none"));
    const save = vi.fn().mockImplementationOnce(async () => {
      read.mockResolvedValue({
        ...allergyView("none"),
        snapshot: { ...allergyView("none").snapshot, revision: 4 },
      });
      throw { code: "party.out_of_date" };
    });
    const { el } = await mountApp({
      readPartyAllergy: read,
      savePartyAllergy: save,
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [], printProblems: problems }),
      reprintOrder: vi.fn().mockResolvedValue(undefined),
    });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    expect(screen.printProblems).toEqual(problems);
    let finishOlder!: () => void;
    api.listGroups!.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOlder = () => resolve({ revision: 3, groups: [], printProblems: [] });
        }),
    );
    const groupReads = api.listGroups!.mock.calls.length;
    await userEvent.click(
      screen.shadowRoot!.querySelector<HTMLElement>("[data-print-problem-reprint]")!,
    );
    await vi.waitFor(() => expect(finishOlder).toBeTypeOf("function"));
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ revision: 4 }))]);
    const newerProblems = [{ ...problems[0]!, workingOrderId: "wo-check", stationName: "Bar" }];
    api.listGroups!.mockResolvedValue({ revision: 4, groups: [], printProblems: newerProblems });
    api.readCurrentOrders!.mockResolvedValue({
      revision: 4,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    });
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(form.view.snapshot?.revision).toBe(4));
    await vi.waitFor(() => expect(screen.printProblems).toEqual(newerProblems));
    finishOlder();
    await flush(el, 6);
    expect(api.listGroups).toHaveBeenCalledTimes(groupReads + 2);
    expect(screen.shadowRoot!.querySelector("[data-print-problem]")).not.toBeNull();
    expect(screen.printProblems).toEqual(newerProblems);
  });

  it("a slower read after a Reprint keeps the groups and current orders a newer allergy refresh read", async () => {
    const read = vi.fn().mockResolvedValue(allergyView("none"));
    const save = vi.fn().mockImplementationOnce(async () => {
      read.mockResolvedValue({
        ...allergyView("none"),
        snapshot: { ...allergyView("none").snapshot, revision: 4 },
      });
      throw { code: "party.out_of_date" };
    });
    const { el } = await mountApp({
      readPartyAllergy: read,
      savePartyAllergy: save,
      reprintOrder: vi.fn().mockResolvedValue(undefined),
    });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    const olderOrders = {
      revision: 3,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    };
    let finishOlder!: () => void;
    api.listGroups!.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOlder = () => resolve({ revision: 3, groups: [], printProblems: [] });
        }),
    );
    api.readCurrentOrders!.mockResolvedValueOnce(olderOrders);
    const groupReads = api.listGroups!.mock.calls.length;
    emit(screen, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
    await vi.waitFor(() => expect(finishOlder).toBeTypeOf("function"));
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ revision: 4 }))]);
    const newerGroup = {
      id: "g-newer",
      position: 1,
      displayNumber: 1,
      numberPartyId: "p4",
      state: "held" as const,
      firedAt: null,
      remindAt: null,
      lineIds: [],
      courseIds: [],
      summary: "",
    };
    api.listGroups!.mockResolvedValue({ revision: 4, groups: [newerGroup], printProblems: [] });
    api.readCurrentOrders!.mockResolvedValue({ ...olderOrders, revision: 4, nextDisplayNumber: 8 });
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(form.view.snapshot?.revision).toBe(4));
    await vi.waitFor(() => expect(screen.currentOrders?.nextDisplayNumber).toBe(8));
    expect(screen.groups.map((group) => group.id)).toEqual(["g-newer"]);
    finishOlder();
    await flush(el, 6);
    expect(api.listGroups).toHaveBeenCalledTimes(groupReads + 2);
    expect(screen.groups.map((group) => group.id)).toEqual(["g-newer"]);
    expect(screen.currentOrders?.nextDisplayNumber).toBe(8);
  });

  it("an allergy refresh that reads current orders clears their unread mark, and a slower older read does not set it back", async () => {
    const orders = {
      revision: 3,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    };
    const read = vi.fn().mockResolvedValue(allergyView("none"));
    const save = vi.fn().mockImplementationOnce(async () => {
      read.mockResolvedValue({
        ...allergyView("none"),
        snapshot: { ...allergyView("none").snapshot, revision: 4 },
      });
      throw { code: "party.out_of_date" };
    });
    const { el } = await mountApp({
      readPartyAllergy: read,
      savePartyAllergy: save,
      readCurrentOrders: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(orders),
      reprintOrder: vi.fn().mockResolvedValue(undefined),
    });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    expect(screen.currentOrdersUnread).toBe(true);
    let finishOlder!: () => void;
    api.listGroups!.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOlder = () => resolve({ revision: 3, groups: [], printProblems: [] });
        }),
    );
    api.readCurrentOrders!.mockRejectedValueOnce({ code: "server.internal" });
    const groupReads = api.listGroups!.mock.calls.length;
    emit(screen, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
    await vi.waitFor(() => expect(finishOlder).toBeTypeOf("function"));
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ revision: 4 }))]);
    api.listGroups!.mockResolvedValue({ revision: 4, groups: [], printProblems: [] });
    api.readCurrentOrders!.mockResolvedValue({ ...orders, revision: 4, nextDisplayNumber: 8 });
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(form.view.snapshot?.revision).toBe(4));
    await vi.waitFor(() => expect(screen.currentOrders?.nextDisplayNumber).toBe(8));
    finishOlder();
    await flush(el, 6);
    expect(api.listGroups).toHaveBeenCalledTimes(groupReads + 2);
    expect(screen.currentOrders?.nextDisplayNumber).toBe(8);
    expect(screen.currentOrdersUnread).toBe(false);
  });

  it("a held group an allergy refresh read can be fired after the table's first groups read failed", async () => {
    const read = vi.fn().mockResolvedValue(allergyView("none"));
    const save = vi.fn().mockImplementationOnce(async () => {
      read.mockResolvedValue({
        ...allergyView("none"),
        snapshot: { ...allergyView("none").snapshot, revision: 4 },
      });
      throw { code: "party.out_of_date" };
    });
    const { el } = await mountApp({
      readPartyAllergy: read,
      savePartyAllergy: save,
      listGroups: vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue({ revision: 3, groups: [], printProblems: [] }),
    });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    expect(api.listGroups).toHaveBeenCalledOnce();
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ revision: 4 }))]);
    const heldGroup = {
      id: "g-newer",
      position: 1,
      displayNumber: 1,
      numberPartyId: "p4",
      state: "held" as const,
      firedAt: null,
      remindAt: null,
      lineIds: [],
      courseIds: [],
      summary: "",
    };
    api.listGroups!.mockResolvedValue({ revision: 4, groups: [heldGroup], printProblems: [] });
    api.readCurrentOrders!.mockResolvedValue({
      revision: 4,
      hasGroups: true,
      nextDisplayNumber: 2,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    });
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(form.view.snapshot?.revision).toBe(4));
    await vi.waitFor(() => expect(screen.groups.map((group) => group.id)).toEqual(["g-newer"]));
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    api.previewPartyAllergy!.mockImplementation(async (_id: string, target: AllergySendTarget) => {
      const view = allergyView(null, target);
      return { ...view, snapshot: { ...view.snapshot, revision: 4 } };
    });
    emit(screen, "fire-group", { groupId: "g-newer" });
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
    await vi.waitFor(() => expect(api.fireGroup).toHaveBeenCalledOnce());
    expect(api.fireGroup.mock.calls[0]![0]).toBe("v1");
    expect(api.fireGroup.mock.calls[0]![1]).toBe("g-newer");
  });

  it("shows the open order once an allergy refresh reads the groups of the party the table now holds, before that party's slower first read answers", async () => {
    const second = (revision: number) => ({
      ...allergyView("none"),
      partyId: "v2",
      snapshot: { ...allergyView("none").snapshot, revision },
    });
    const read = vi.fn().mockResolvedValue(allergyView("none"));
    const save = vi.fn().mockImplementationOnce(async () => {
      read.mockResolvedValue(second(4));
      throw { code: "party.out_of_date" };
    });
    const { el } = await mountApp({
      readPartyAllergy: read,
      savePartyAllergy: save,
      setPartyName: vi.fn().mockResolvedValue({ revision: 4 }),
    });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    expect(screen.draftStore).not.toBeNull();
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ id: "v2" }))]);
    read.mockResolvedValue(second(3));
    let finishFirst!: () => void;
    api.listGroups!.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = () => resolve({ revision: 3, groups: [], printProblems: [] });
        }),
    );
    emit(screen, "name-party", { name: "Ana" });
    await vi.waitFor(() => expect(finishFirst).toBeTypeOf("function"));
    await vi.waitFor(() => expect(screen.allergyView?.partyId).toBe("v2"));
    expect(screen.draftStore).toBeNull();
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ id: "v2", revision: 4 }))]);
    api.listGroups!.mockResolvedValue({ revision: 4, groups: [], printProblems: [] });
    api.readCurrentOrders!.mockResolvedValue({
      revision: 4,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    });
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(form.view.snapshot?.revision).toBe(4));
    await vi.waitFor(() => expect(screen.draftStore).not.toBeNull());
    finishFirst();
    await flush(el, 6);
    expect(api.listGroups.mock.calls.map(([partyId]) => partyId)).toEqual(["v1", "v2", "v2"]);
    expect(tableOrder(el)).toBe(screen);
    expect(screen.draftStore).not.toBeNull();
  });

  it("shows a printing problem an older read answers after an allergy refresh whose groups read fails", async () => {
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
    const read = vi.fn().mockResolvedValue(allergyView("none"));
    const save = vi.fn().mockImplementationOnce(async () => {
      read.mockResolvedValue({
        ...allergyView("none"),
        snapshot: { ...allergyView("none").snapshot, revision: 4 },
      });
      throw { code: "party.out_of_date" };
    });
    const { el } = await mountApp({
      readPartyAllergy: read,
      savePartyAllergy: save,
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [], printProblems: [] }),
      reprintOrder: vi.fn().mockResolvedValue(undefined),
    });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    expect(screen.printProblems).toEqual([]);
    let finishOlder!: () => void;
    api.listGroups!.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOlder = () => resolve({ revision: 3, groups: [], printProblems: problems });
        }),
    );
    emit(screen, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
    await vi.waitFor(() => expect(finishOlder).toBeTypeOf("function"));
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ revision: 4 }))]);
    api.listGroups!.mockRejectedValueOnce(new Error("offline"));
    const groupReads = api.listGroups!.mock.calls.length;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(api.listGroups).toHaveBeenCalledTimes(groupReads + 1));
    await flush(el, 6);
    expect(save).toHaveBeenCalledOnce();
    expect(screen.printProblems).toEqual([]);
    finishOlder();
    await vi.waitFor(() => expect(screen.printProblems).toEqual(problems));
    expect(screen.shadowRoot!.querySelector("[data-print-problem]")).not.toBeNull();
  });

  it("cancels an editor opening read when navigation leaves its party", async () => {
    const read = vi.fn().mockResolvedValue(allergyView("none"));
    const { el } = await mountApp({ readPartyAllergy: read });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    let finish!: (view: PartyAllergyRead) => void;
    read.mockImplementationOnce(
      () =>
        new Promise<PartyAllergyRead>((resolve) => {
          finish = resolve;
        }),
    );
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    const signal = read.mock.calls[1]![1]?.signal as AbortSignal | undefined;
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(signal?.aborted).toBe(true);
    finish(allergyView("allergies"));
    await flush(el);
    expect(dialog(el)).toBeNull();
  });

  it("a hanging preview reaches its deadline and releases the frozen draft", async () => {
    const { el } = await mountApp({ previewPartyAllergy: vi.fn(() => new Promise(() => {})) });
    await openTable(el);
    await addDish(el);
    const nativeTimeout = window.setTimeout.bind(window);
    const { TABLE_REQUEST_LIMIT_MS } = await import("./state/draft-sync.js");
    const deadlines: (() => void)[] = [];
    const timeout = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      delay?: number,
      ...args: unknown[]
    ) => {
      if (delay === TABLE_REQUEST_LIMIT_MS && typeof handler === "function")
        deadlines.push(handler as () => void);
      return nativeTimeout(handler, delay, ...args);
    }) as typeof window.setTimeout);
    try {
      await userEvent.click(
        tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
      );
      await vi.waitFor(() => expect(api.previewPartyAllergy).toHaveBeenCalledOnce());
      deadlines.at(-1)!();
      await vi.waitFor(() => expect(draft(el).sending).toBe(false));
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(draft(el).lines).toHaveLength(1);
      expect(dialog(el)).toBeNull();
    } finally {
      timeout.mockRestore();
    }
  });

  it.each([false, true])(
    "binds the authoritative heading on a POS device (small screen %s)",
    async (smallScreen) => {
      const view = allergyView("allergies");
      view.snapshot.guests = [
        { id: "guest-1", position: 0, who: "Guest one", allergens: { milk: {} }, note: null },
      ];
      const { el } = await mountApp(
        { readPartyAllergy: vi.fn().mockResolvedValue(view) },
        undefined,
        undefined,
        smallScreen,
      );
      const screen = await openTable(el);
      await vi.waitFor(() =>
        expect(screen.shadowRoot!.querySelector("[data-allergy-heading]")?.textContent).toContain(
          "Guest one",
        ),
      );
      expect(screen.hasAttribute("embedded")).toBe(smallScreen);
    },
  );

  it("aborts an old party read and lets the next party read finish first", async () => {
    let resolveOld!: (view: PartyAllergyRead) => void;
    const read = vi.fn().mockImplementation((id: string) =>
      id === "v1"
        ? new Promise<PartyAllergyRead>((resolve) => {
            resolveOld = resolve;
          })
        : Promise.resolve({
            ...allergyView("none"),
            partyId: "v7",
            snapshot: { ...allergyView("none").snapshot, revision: 9 },
          }),
    );
    const { el } = await mountApp({ readPartyAllergy: read });
    await openTable(el);
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    const oldSignal = read.mock.calls[0]![1].signal as AbortSignal;
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(oldSignal.aborted).toBe(true);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await vi.waitFor(() => expect(tableOrder(el)?.allergyView?.partyId).toBe("v7"));
    resolveOld(allergyView("allergies"));
    await flush(el);
    expect(tableOrder(el)?.allergyView?.partyId).toBe("v7");
    expect(tableOrder(el)?.allergyView?.snapshot.answer).toBe("none");
  });

  it("polls after fifteen seconds without overlapping a pending read and ignores an older reply after Save", async () => {
    const nativeTimeout = window.setTimeout.bind(window);
    let poll!: () => void;
    const timeout = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      delay?: number,
      ...args: unknown[]
    ) => {
      if (delay === 15_000 && typeof handler === "function") poll = handler as () => void;
      return nativeTimeout(handler, delay, ...args);
    }) as typeof window.setTimeout);
    try {
      const read = vi.fn().mockResolvedValue(allergyView("none"));
      const { el } = await mountApp({ readPartyAllergy: read });
      const screen = await openTable(el);
      await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
      await vi.waitFor(() => expect(poll).toBeTypeOf("function"));
      let resolveRead!: (view: PartyAllergyRead) => void;
      read.mockImplementationOnce(
        () =>
          new Promise<PartyAllergyRead>((resolve) => {
            resolveRead = resolve;
          }),
      );
      const before = read.mock.calls.length;
      poll();
      window.dispatchEvent(new Event("focus"));
      expect(read).toHaveBeenCalledTimes(before + 1);
      emit(screen, "edit-party-allergy");
      await vi.waitFor(() => expect(dialog(el)?.mode).toBe("edit"));
      const form = dialog(el)!;
      await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
      const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
      await who.updateComplete;
      await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
      await userEvent.click(
        form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!,
      );
      await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
      await vi.waitFor(() => expect(dialog(el)).toBeNull());
      resolveRead(allergyView("none"));
      await flush(el);
      expect(screen.allergyView?.snapshot.revision).toBe(4);
    } finally {
      timeout.mockRestore();
    }
  });

  it("places an editor refusal beside the named guest field", async () => {
    const { el } = await mountApp({
      savePartyAllergy: vi
        .fn()
        .mockRejectedValue({ code: "allergy.invalid", field: "guests.0.who" }),
    });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(form.busy).toBe(false));
    expect(who.error).not.toBe("");
    expect(form.refusal).not.toBe("");
    expect(who.shadowRoot!.querySelector("input")!.value).toBe("Guest two");
  });

  it("keeps dirty input when a poll advances and requires a refreshed review before saving", async () => {
    const view = allergyView("allergies");
    view.snapshot.guests = [
      { id: "guest-1", position: 0, who: "Guest one", allergens: { milk: {} }, note: null },
    ];
    const read = vi.fn().mockResolvedValue(view);
    const { el } = await mountApp({ readPartyAllergy: read });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).toEqual(view));
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)?.mode).toBe("edit"));
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>('[data-edit="0"]')!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "My correction");
    const latest: PartyAllergyRead = {
      ...view,
      snapshot: {
        ...view.snapshot,
        revision: 4,
        guests: [
          ...view.snapshot.guests,
          {
            id: "guest-2",
            position: 1,
            who: "New guest elsewhere",
            allergens: { eggs: {} },
            note: null,
          },
        ],
      },
    };
    read.mockResolvedValue(latest);
    api.getTablesState!.mockResolvedValue([table("t4", "4", party({ revision: 4 }))]);
    api.listGroups!.mockResolvedValue({ revision: 4, groups: [], printProblems: [] });
    api.readCurrentOrders!.mockResolvedValue({
      revision: 4,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    });
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(screen.allergyView?.snapshot.revision).toBe(4));
    expect(who.shadowRoot!.querySelector("input")!.value).toBe("My correction");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await flush(el);
    expect(api.savePartyAllergy).not.toHaveBeenCalled();
    expect(dialog(el)).toBe(form);
    expect(form.refusal).not.toBe("");
    expect(form.shadowRoot!.textContent).toContain("New guest elsewhere");
    expect(who.shadowRoot!.querySelector("input")!.value).toBe("My correction");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(api.savePartyAllergy).toHaveBeenCalledOnce());
    expect(api.savePartyAllergy!.mock.calls[0]![1]).toMatchObject({
      expectedPartyRevision: 4,
      allergy: {
        party: {
          guests: [
            { id: "guest-1", who: "My correction", allergens: { milk: {} } },
            { id: "guest-2", who: "New guest elsewhere", allergens: { eggs: {} } },
          ],
        },
      },
    });
  });

  it("reuses an uncertain editor command on retry and closes before a failed refresh", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.unreachable" })
      .mockResolvedValue({
        ...allergyView("allergies"),
        snapshot: { ...allergyView("allergies").snapshot, revision: 4 },
      });
    const { el } = await mountApp({ savePartyAllergy: save });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).not.toBeNull());
    emit(screen, "edit-party-allergy");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(form.busy).toBe(false));
    expect(form.refusal).not.toBe("");
    api.readPartyAllergy!.mockRejectedValue({ code: "server.unreachable" });
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]![1]).toEqual(save.mock.calls[0]![1]);
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    expect(screen.allergyView?.snapshot.revision).toBe(4);
  });

  it("reads the full party view on opening and binds it independently of the order draft", async () => {
    const view = allergyView("allergies");
    view.snapshot.guests = [
      { id: "guest-1", position: 0, who: "Guest one", allergens: { milk: {} }, note: null },
    ];
    const { el } = await mountApp({ readPartyAllergy: vi.fn().mockResolvedValue(view) });
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView).toEqual(view));
    expect(screen.shadowRoot!.querySelector("[data-allergy-heading]")?.textContent).toContain(
      "Guest one",
    );
    await addDish(el);
    const store = draft(el);
    const lines = [...store.lines];
    const next = {
      ...view,
      snapshot: { ...view.snapshot, answer: "none" as const, guests: [], revision: 4 },
    };
    api.readPartyAllergy!.mockResolvedValue(next);
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(screen.allergyView?.snapshot.revision).toBe(4));
    expect(screen.party?.revision).toBe(3);
    expect(draft(el)).toBe(store);
    expect(store.lines).toEqual(lines);
    expect(
      api.readPartyAllergy!.mock.calls.every(
        ([id, options]) => id === "v1" && options.signal instanceof AbortSignal,
      ),
    ).toBe(true);
  });

  it("returns focus to the table menu entry when its allergy editor closes", async () => {
    const { el } = await mountApp();
    const screen = await openTable(el);
    await leaveMenuSheet(screen);
    const menu = screen.shadowRoot!.querySelector("[data-party-menu]")!;
    await openPartyMenu(screen);
    await userEvent.click(menu.querySelector<HTMLElement>('[data-action="allergy"]')!);
    await vi.waitFor(() => expect(dialog(el)?.mode).toBe("edit"));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    const bill = screen.shadowRoot!.querySelector("[data-table-menu]")!;
    await expect.poll(() => screen.shadowRoot!.activeElement).toBe(bill);
    expect(bill.shadowRoot!.activeElement).toBe(
      bill.shadowRoot!.querySelector("button[part=trigger]"),
    );
  });

  it("keeps the allergy summary editor over the order and, closed at phone width, hands focus to the menu sheet over Change on wide POS", async () => {
    await page.viewport(1280, 900);
    try {
      const { el } = await mountApp({
        readPartyAllergy: vi.fn().mockResolvedValue(allergyView("allergies")),
      });
      const screen = await openTable(el);
      const root = screen.shadowRoot!;
      await vi.waitFor(() => expect(screen.allergyView?.snapshot.answer).toBe("allergies"));
      const change = root.querySelector<HTMLElement>("[data-allergy-change]")!;
      await userEvent.click(change);
      await vi.waitFor(() => expect(dialog(el)?.mode).toBe("edit"));
      const editor = dialog(el)!;
      const sheet = editor.shadowRoot!.querySelector("wt-step-sheet")!;
      const bounds = () =>
        sheet
          .shadowRoot!.querySelector("wt-dialog")!
          .shadowRoot!.querySelector("dialog")!
          .getBoundingClientRect();
      const paneLeft = () => root.querySelector("[data-draft-pane]")!.getBoundingClientRect().left;
      await expect.poll(paneLeft).toBeGreaterThan(0);
      await expect.poll(() => Math.round(bounds().left)).toBe(Math.round(paneLeft()));
      expect(bounds().right).toBe(innerWidth);
      await expect.poll(() => bounds().bottom).toBe(innerHeight);
      const store = screen.draftStore;
      await page.viewport(820, 1180);
      await expect.poll(() => Math.round(bounds().left - paneLeft())).toBe(0);
      await page.viewport(390, 844);
      await expect.poll(() => [bounds().left, bounds().right]).toEqual([0, 390]);
      expect(tableOrder(el)).toBe(screen);
      expect(screen.draftStore).toBe(store);

      const closed = new Promise<void>((resolve) =>
        editor.addEventListener("allergy-cancel", () => resolve(), { once: true }),
      );
      await page.elementLocator(editor).getByRole("button", { name: "4", exact: true }).click();
      await closed;
      await el.updateComplete;
      expect(dialog(el)).toBeNull();
      expect(root.activeElement).toBe(root.querySelector("[data-menu-sheet]"));
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("opens Allergies from the table menu and saves an explicit answer with the reviewed revision", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1280, 900);
    const { el } = await mountApp();
    const screen = await openTable(el);
    await vi.waitFor(() => expect(screen.allergyView?.snapshot.answer).toBe("none"));
    await expect.poll(() => screen.wide).toBe(true);
    await screen.updateComplete;
    const menu = screen.shadowRoot!.querySelector("[data-party-menu]")!;
    await openPartyMenu(screen);
    await userEvent.click(menu.querySelector<HTMLElement>('[data-action="allergy"]')!);
    await vi.waitFor(() => expect(dialog(el)?.mode).toBe("edit"));
    const form = dialog(el)!;
    expect(
      form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")?.hasAttribute("disabled"),
    ).toBe(true);
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    const who = form.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await who.updateComplete;
    await userEvent.fill(who.shadowRoot!.querySelector("input")!, "Guest two");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
    await vi.waitFor(() => expect(api.savePartyAllergy).toHaveBeenCalledOnce());
    expect(api.savePartyAllergy!.mock.calls[0]!.slice(0, 2)).toEqual([
      "v1",
      {
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
        allergy: {
          party: {
            answer: "allergies",
            guests: [{ who: "Guest two", allergens: { milk: {} }, note: null }],
          },
          ticks: [],
        },
      },
    ]);
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    expect(screen.party?.revision).toBe(4);
    const bill = screen.shadowRoot!.querySelector("[data-table-menu]")!;
    await expect.poll(() => screen.shadowRoot!.activeElement).toBe(bill);
    expect(bill.shadowRoot!.activeElement).toBe(
      bill.shadowRoot!.querySelector("button[part=trigger]"),
    );
  });
});

describe("A669 table orchestration", () => {
  it.each(["send-all", "fire-selected"])(
    "asks before %s and sends saved ids and the editing observation with the answer",
    async (action) => {
      const { el } = await mountApp();
      await openTable(el);
      await addDish(el);
      draft(el).setLinePlaces([0], { kind: "new", slot: 1 });
      const screen = tableOrder(el)!;
      // Moving the line redraws its row, so a box found before then is gone by the key press.
      await screen.updateComplete;
      if (action === "fire-selected")
        await pressTick(screen.shadowRoot!.querySelector<HTMLElement>("[data-draft-select]")!);
      pastEarlyPress();
      await userEvent.click(
        screen.shadowRoot!.querySelector<HTMLElement>(`[data-draft-action="${action}"]`)!,
      );
      await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(draft(el).sending).toBe(true);
      const preview = api.previewPartyAllergy!.mock.calls[0]![1] as Extract<
        AllergySendTarget,
        { kind: "draft" }
      >;
      expect(preview).toEqual({
        kind: "draft",
        draftId: server.drafts[0]!.id,
        lineIds: [server.drafts[0]!.lines[0]!.id],
      });
      await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
      await vi.waitFor(() => expect(api.submitDraft).toHaveBeenCalledOnce());
      const packet = api.submitDraft!.mock.calls[0]![2];
      expect(packet).toMatchObject({
        expectedPartyRevision: 3,
        draftRevision: 1,
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
        groups: [{ release: action === "send-all" ? "hold" : "fire", lineIds: preview.lineIds }],
      });
      expect(packet.expectedEdit).toMatchObject({
        billId: "wo-4",
        draftId: preview.draftId,
        draftRevision: 1,
      });
    },
  );
  it("shows no sending status while the allergy question is read or open, and shows it once answered", async () => {
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    const submit = vi.fn(async (...args: Parameters<typeof server.submitDraft>) => {
      await answered;
      return server.submitDraft(...args);
    });
    let read!: () => void;
    const reading = new Promise<void>((resolve) => (read = resolve));
    const preview = vi.fn(async (_partyId: string, target: AllergySendTarget) => {
      await reading;
      return allergyView(null, target);
    });
    const { el } = await mountApp({ submitDraft: submit, previewPartyAllergy: preview });
    await openTable(el);
    await addDish(el);
    const screen = tableOrder(el)!;
    const store = draft(el);
    const status = () => screen.shadowRoot!.querySelector("[data-round-sending]");
    await userEvent.click(
      screen.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(preview).toHaveBeenCalledOnce());
    await flush(el, 6);
    expect(store.sending).toBe(true);
    expect(dialog(el)).toBeNull();
    expect(status()).toBeNull();

    read();
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await flush(el, 6);
    expect(draft(el).sending).toBe(true);
    expect(status()).toBeNull();
    expect(screen.shadowRoot!.querySelector("[data-round-controls]")!.hasAttribute("inert")).toBe(
      true,
    );

    await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    await flush(el);
    expect(status()?.textContent?.trim()).toBe("Sending the order…");

    release();
    await vi.waitFor(() => expect(store.sending).toBe(false));
    expect(submit.mock.calls[0]![2]).toMatchObject({
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    });
  });
  it("with no allergy question to ask, shows no sending status while the draft saves or the question is read, and shows it while the order is sent", async () => {
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    const submit = vi.fn(async (...args: Parameters<typeof server.submitDraft>) => {
      await answered;
      return server.submitDraft(...args);
    });
    let read!: () => void;
    const reading = new Promise<void>((resolve) => (read = resolve));
    const preview = vi.fn(async (_partyId: string, target: AllergySendTarget) => {
      await reading;
      return allergyView("none", target);
    });
    let save!: () => void;
    const saving = new Promise<void>((resolve) => (save = resolve));
    const saveDraft = vi.fn(async (...args: Parameters<typeof server.saveDraft>) => {
      await saving;
      return server.saveDraft(...args);
    });
    const { el } = await mountApp({ submitDraft: submit, previewPartyAllergy: preview, saveDraft });
    await openTable(el);
    await addDish(el);
    const screen = tableOrder(el)!;
    const store = draft(el);
    const status = () => screen.shadowRoot!.querySelector("[data-round-sending]");
    await userEvent.click(
      screen.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(saveDraft).toHaveBeenCalled());
    await flush(el, 6);
    expect(store.sending).toBe(true);
    expect(preview).not.toHaveBeenCalled();
    expect(status()).toBeNull();

    save();
    await vi.waitFor(() => expect(preview).toHaveBeenCalledOnce());
    await flush(el, 6);
    expect(status()).toBeNull();

    read();
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    await flush(el);
    expect(dialog(el)).toBeNull();
    expect(status()?.textContent?.trim()).toBe("Sending the order…");

    release();
    await vi.waitFor(() => expect(store.sending).toBe(false));
    expect(status()).toBeNull();
  });
  it.each(["send-all", "fire-selected"])(
    "spins %s while the draft saves and the allergy question is read, but not while the question is open or the order is sent",
    async (action) => {
      let release!: () => void;
      const answered = new Promise<void>((resolve) => (release = resolve));
      const submit = vi.fn(async (...args: Parameters<typeof server.submitDraft>) => {
        await answered;
        return server.submitDraft(...args);
      });
      let read!: () => void;
      const reading = new Promise<void>((resolve) => (read = resolve));
      const preview = vi.fn(async (_partyId: string, target: AllergySendTarget) => {
        await reading;
        return allergyView(null, target);
      });
      let save!: () => void;
      const saving = new Promise<void>((resolve) => (save = resolve));
      const saveDraft = vi.fn(async (...args: Parameters<typeof server.saveDraft>) => {
        await saving;
        return server.saveDraft(...args);
      });
      const { el } = await mountApp({
        submitDraft: submit,
        previewPartyAllergy: preview,
        saveDraft,
      });
      await openTable(el);
      await addDish(el);
      const screen = tableOrder(el)!;
      const store = draft(el);
      if (action === "fire-selected") {
        store.setLinePlaces([0], { kind: "new", slot: 1 });
        await screen.updateComplete;
        await pressTick(screen.shadowRoot!.querySelector<HTMLElement>("[data-draft-select]")!);
      }
      const sendButton = () =>
        screen.shadowRoot!.querySelector<HTMLElement & { loading: boolean }>(
          `[data-draft-action="${action}"]`,
        )!;
      const busy = () =>
        sendButton().shadowRoot!.querySelector("button")?.getAttribute("aria-busy") ?? null;
      pastEarlyPress();
      await userEvent.click(sendButton());
      await vi.waitFor(() => expect(saveDraft).toHaveBeenCalled());
      await flush(el, 6);
      expect(store.sending).toBe(true);
      expect(sendButton().loading).toBe(true);
      expect(busy()).toBe("true");

      save();
      await vi.waitFor(() => expect(preview).toHaveBeenCalledOnce());
      await flush(el, 6);
      expect(sendButton().loading).toBe(true);

      read();
      await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
      await flush(el, 6);
      expect(store.sending).toBe(true);
      expect(sendButton().loading).toBe(false);
      expect(busy()).toBeNull();

      await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
      await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
      await flush(el);
      expect(sendButton().loading).toBe(false);

      release();
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await flush(el);
      expect(sendButton()?.loading ?? false).toBe(false);
    },
  );
  it("with no allergy question to ask, spins Send while the draft saves and the question is read, and stops once the order is sent", async () => {
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    const submit = vi.fn(async (...args: Parameters<typeof server.submitDraft>) => {
      await answered;
      return server.submitDraft(...args);
    });
    let read!: () => void;
    const reading = new Promise<void>((resolve) => (read = resolve));
    const preview = vi.fn(async (_partyId: string, target: AllergySendTarget) => {
      await reading;
      return allergyView("none", target);
    });
    let save!: () => void;
    const saving = new Promise<void>((resolve) => (save = resolve));
    const saveDraft = vi.fn(async (...args: Parameters<typeof server.saveDraft>) => {
      await saving;
      return server.saveDraft(...args);
    });
    const { el } = await mountApp({ submitDraft: submit, previewPartyAllergy: preview, saveDraft });
    await openTable(el);
    await addDish(el);
    const screen = tableOrder(el)!;
    const store = draft(el);
    const sendButton = () =>
      screen.shadowRoot!.querySelector<HTMLElement & { loading: boolean }>('[data-foot="send"]')!;
    await userEvent.click(sendButton());
    await vi.waitFor(() => expect(saveDraft).toHaveBeenCalled());
    await flush(el, 6);
    expect(sendButton().loading).toBe(true);

    save();
    await vi.waitFor(() => expect(preview).toHaveBeenCalledOnce());
    await flush(el, 6);
    expect(sendButton().loading).toBe(true);

    read();
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    await flush(el);
    expect(dialog(el)).toBeNull();
    expect(store.sending).toBe(true);
    expect(screen.shadowRoot!.querySelector("[data-round-sending]")).not.toBeNull();
    expect(sendButton().loading).toBe(false);

    release();
    await vi.waitFor(() => expect(store.sending).toBe(false));
    await flush(el);
    expect(sendButton().loading).toBe(false);
  });
  it("after a cancelled allergy question, the next Send shows its sending status once answered", async () => {
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    const submit = vi.fn(async (...args: Parameters<typeof server.submitDraft>) => {
      await answered;
      return server.submitDraft(...args);
    });
    const { el } = await mountApp({ submitDraft: submit });
    await openTable(el);
    await addDish(el);
    const screen = tableOrder(el)!;
    const store = draft(el);
    const status = () => screen.shadowRoot!.querySelector("[data-round-sending]");
    const send = () =>
      userEvent.click(
        screen.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
      );
    await send();
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await endSlideOf(dialog(el)!);
    await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!);
    await vi.waitFor(() => expect(store.sending).toBe(false));
    await flush(el);

    await send();
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await flush(el, 6);
    expect(status()).toBeNull();
    await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    await flush(el);
    expect(status()?.textContent?.trim()).toBe("Sending the order…");

    release();
    await vi.waitFor(() => expect(store.sending).toBe(false));
  });
  it("shows a table's sending status while another table's Send still waits for its save", async () => {
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    const submit = vi.fn(async (...args: Parameters<typeof server.submitDraft>) => {
      await answered;
      return server.submitDraft(...args);
    });
    const saveDraft = vi.fn((...args: Parameters<typeof server.saveDraft>) =>
      args[0] === "v7" ? new Promise<never>(() => {}) : server.saveDraft(...args),
    );
    const preview = vi.fn(async (_partyId: string, target: AllergySendTarget) =>
      allergyView("none", target),
    );
    const { el } = await mountApp({ submitDraft: submit, saveDraft, previewPartyAllergy: preview });
    await openTable(el, "t7");
    await addDish(el);
    const seven = draft(el);
    await userEvent.click(
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(saveDraft.mock.calls.some(([id]) => id === "v7")).toBe(true));
    await flush(el);
    expect(seven.sending).toBe(true);

    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    expect(tableOrder(el)!.party?.id).toBe("v1");
    await addDish(el);
    const four = draft(el);
    expect(four).not.toBe(seven);
    const screen = tableOrder(el)!;
    await userEvent.click(
      screen.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    await flush(el);
    expect(seven.sending).toBe(true);
    expect(screen.shadowRoot!.querySelector("[data-round-sending]")?.textContent?.trim()).toBe(
      "Sending the order…",
    );

    release();
    await vi.waitFor(() => expect(four.sending).toBe(false));
  });
  /** Sends one of two dishes on a till whose first submit is refused for a menu change, with the
   * retry's save and read waiting for `go`, or its save refused. */
  async function sendAcrossMenuChange(retriedSave: "waits" | "refused") {
    let version = "v1";
    const held: { call: string; go: () => void }[] = [];
    let saveRefused = false;
    const retrying = () => version === "v2" && submit.mock.calls.length === 1 && !saveRefused;
    const pause = (call: string) =>
      retrying() ? new Promise<void>((go) => held.push({ call, go })) : Promise.resolve();
    const sent = { release: () => {} };
    const submit = vi.fn(async (...args: Parameters<typeof server.submitDraft>) => {
      if (submit.mock.calls.length === 1) {
        version = "v2";
        throw { code: "menu.version_changed", status: 409, menus: [] };
      }
      await new Promise<void>((resolve) => (sent.release = resolve));
      return server.submitDraft(...args);
    });
    const saveDraft = vi.fn(async (...args: Parameters<typeof server.saveDraft>) => {
      if (retriedSave === "refused" && retrying()) {
        saveRefused = true;
        throw { code: "menu_period.not_running" };
      }
      await pause("save");
      return server.saveDraft(...args);
    });
    const preview = vi.fn(async (_partyId: string, target: AllergySendTarget) => {
      await pause("read");
      const view = allergyView("none", target);
      const revision = tableOrder(el)!.party!.revision;
      return { ...view, snapshot: { ...view.snapshot, revision } };
    });
    const { el } = await mountApp({
      submitDraft: submit,
      saveDraft,
      previewPartyAllergy: preview,
      listZoneOffers: vi.fn(async () => menu(version)),
    });
    await openTable(el);
    await addDish(el);
    const store = draft(el);
    const steak = store.lines[0]!.product;
    store.addProduct(
      {
        ...steak,
        id: "product-offer-flan",
        productId: "product-offer-flan",
        menuItemId: "offer-flan",
        name: "Flan",
      },
      "1",
    );
    store.setLinePlaces([0, 1], { kind: "new", slot: 1 });
    await flush(el);
    const screen = tableOrder(el)!;
    await pressTick(screen.shadowRoot!.querySelector<HTMLElement>("[data-draft-select]")!);
    pastEarlyPress();
    await userEvent.click(
      screen.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="fire-selected"]')!,
    );
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    const status = () => screen.shadowRoot!.querySelector("[data-round-sending]");
    /** The next Send, on the same draft, shows its line once its order goes out. */
    const sendRest = async () => {
      expect(tableOrder(el)).toBe(screen);
      const calls = submit.mock.calls.length;
      pastEarlyPress();
      await userEvent.click(
        screen.shadowRoot!.querySelector<HTMLElement>(
          '[data-draft-action="send-all"], [data-draft-action="fire-selected"]',
        )!,
      );
      await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(calls + 1));
      await flush(el);
      expect(status()?.textContent?.trim()).toBe("Sending the order…");
      sent.release();
      await vi.waitFor(() => expect(store.sending).toBe(false));
    };
    return { el, store, submit, held, sent, status, sendRest };
  }
  it("after a Send refused for a menu change, shows no sending status while the retry saves or reads, and shows it once the retry and the next Send go out", async () => {
    const { el, store, submit, held, sent, status, sendRest } = await sendAcrossMenuChange("waits");
    for (const call of ["save", "read"]) {
      await vi.waitFor(() => expect(held.map((each) => each.call)).toEqual([call]));
      await flush(el, 6);
      expect(store.sending).toBe(true);
      expect(status()).toBeNull();
      held.shift()!.go();
    }
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(status()?.textContent?.trim()).toBe("Sending the order…");
    sent.release();
    await vi.waitFor(() => expect(store.sending).toBe(false));
    expect(status()).toBeNull();
    expect(store.lineCount).toBe(1);

    await sendRest();
  });
  it("after a Send refused for a menu change whose retried save is refused, the next Send shows its sending status", async () => {
    const { store, submit, held, sendRest } = await sendAcrossMenuChange("refused");
    await vi.waitFor(() => expect(store.sending).toBe(false));
    expect(submit).toHaveBeenCalledOnce();
    expect(held).toEqual([]);
    expect(store.lineCount).toBe(2);

    await sendRest();
  });
  it("cancels without sending or dropping the draft", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await addDish(el);
    await userEvent.click(
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await endSlideOf(dialog(el)!);
    await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!);
    await vi.waitFor(() => expect(draft(el).sending).toBe(false));
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(draft(el).lines).toHaveLength(1);
  });
  it("Send these asks about the ticked dish alone, and cancelling keeps it ticked and sends nothing", async () => {
    const { el } = await mountApp();
    const screen = await openTable(el);
    await addDish(el);
    const steak = draft(el).lines[0]!.product;
    draft(el).addProduct(
      {
        ...steak,
        id: "product-offer-flan",
        productId: "product-offer-flan",
        menuItemId: "offer-flan",
        name: "Flan",
      },
      "1",
    );
    draft(el).setLinePlaces([0, 1], { kind: "new", slot: 1 });
    await flush(el);
    const flanLine = draft(el).lines[1]!;
    const basket = [...screen.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find(
      (candidate) => candidate.lineIndexes?.includes(1),
    )!;
    const row = basket.shadowRoot!.querySelector<HTMLElement>('[data-draft-row="1"]')!;
    const at = await hold(row);
    pointer(window, "pointerup", at);
    vi.useRealTimers();
    row.click();
    await flush(el);
    const ticked = () =>
      [
        ...screen.shadowRoot!.querySelectorAll<HTMLElement>(
          '[data-draft-select][aria-checked="true"]',
        ),
      ].map((box) => box.dataset.draftSelect);
    const header = () =>
      screen.shadowRoot!.querySelector<WtSelectingHeader>("wt-selecting-header")!;
    expect(ticked()).toEqual(["1"]);
    const sendThese = () =>
      screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        '[data-selection-foot] [data-draft-action="fire-selected"]',
      )!;
    await userEvent.click(sendThese());
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const preview = api.previewPartyAllergy!.mock.calls[0]![1] as Extract<
      AllergySendTarget,
      { kind: "draft" }
    >;
    expect(preview.lineIds).toEqual([flanLine.draftLineId]);
    await endSlideOf(dialog(el)!);
    await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!);
    await vi.waitFor(() => expect(draft(el).sending).toBe(false));
    await flush(el);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(header().open).toBe(true);
    expect(ticked()).toEqual(["1"]);
    expect(sendThese().disabled).toBe(false);
    expect(draft(el).lines[1]).toBe(flanLine);
  });
  it("a failed preview blocks the send without inventing an answer", async () => {
    const { el } = await mountApp({
      previewPartyAllergy: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    await openTable(el);
    await addDish(el);
    await userEvent.click(
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(api.previewPartyAllergy).toHaveBeenCalledOnce());
    await flush(el);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(draft(el).sending).toBe(false);
    expect(appRefusal(el)?.textContent?.trim()).toBeTruthy();
  });
});

it.each([
  { kind: "lines", event: "send-lines", method: "sendLines" },
  { kind: "group", event: "fire-group", method: "fireGroup" },
  { kind: "held-line", event: "fire-held-line", method: "fireHeldLine" },
] as const)(
  "retries an unanswered $kind release under its original command and request signal",
  async ({ kind, event, method }) => {
    const release = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({ [method]: release });
    const screen = await openTable(el);
    emit(
      screen,
      event,
      kind === "lines"
        ? { lineNos: [2], expectedEdit: screen.billEdit }
        : kind === "group"
          ? { groupId: "held-group" }
          : { lineId: "held-line" },
    );
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
    await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(2));
    expect(release.mock.calls[1]).toEqual(release.mock.calls[0]);
    expect(release.mock.calls[1]!.at(-1).signal).toBe(release.mock.calls[0]!.at(-1).signal);
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
  },
);

it.each([
  { kind: "lines", event: "send-lines", method: "sendLines" },
  { kind: "group", event: "fire-group", method: "fireGroup" },
  { kind: "held-line", event: "fire-held-line", method: "fireHeldLine" },
] as const)(
  "a hanging $kind release retains its answer and retries the same command after its deadline",
  async ({ kind, event, method }) => {
    const release = vi.fn().mockImplementation(() => new Promise(() => {}));
    const { el } = await mountApp({ [method]: release });
    const screen = await openTable(el);
    emit(
      screen,
      event,
      kind === "lines"
        ? { lineNos: [2], expectedEdit: screen.billEdit }
        : kind === "group"
          ? { groupId: "held-group" }
          : { lineId: "held-line" },
    );
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const form = dialog(el)!;
    const { TABLE_REQUEST_LIMIT_MS } = await import("./state/draft-sync.js");
    const nativeTimeout = window.setTimeout.bind(window);
    const deadlines: (() => void)[] = [];
    const timeout = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      delay?: number,
      ...args: unknown[]
    ) => {
      if (delay === TABLE_REQUEST_LIMIT_MS && typeof handler === "function")
        deadlines.push(handler as () => void);
      return nativeTimeout(handler, delay, ...args);
    }) as typeof window.setTimeout);
    try {
      await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
      await vi.waitFor(() => expect(release).toHaveBeenCalledOnce());
      const first = release.mock.calls[0]!;
      for (const deadline of deadlines) deadline();
      await vi.waitFor(() => expect(form.busy).toBe(false));
      expect(dialog(el)).toBe(form);
      expect(form.refusal).not.toBe("");
      expect(first.at(-1).signal.aborted).toBe(true);
      release.mockResolvedValue({ revision: 4 });
      await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
      await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(2));
      expect(release.mock.calls[1]!.slice(0, -1)).toEqual(first.slice(0, -1));
      await vi.waitFor(() => expect(dialog(el)).toBeNull());
    } finally {
      timeout.mockRestore();
    }
  },
);

it.each([
  { kind: "lines", event: "send-lines", method: "sendLines" },
  { kind: "group", event: "fire-group", method: "fireGroup" },
  { kind: "held-line", event: "fire-held-line", method: "fireHeldLine" },
] as const)(
  "asks before releasing $kind and attaches the explicit answer",
  async ({ kind, event, method }) => {
    const { el } = await mountApp();
    const screen = await openTable(el);
    const expectedEdit = screen.billEdit;
    emit(
      screen,
      event,
      kind === "lines"
        ? { lineNos: [2], expectedEdit }
        : kind === "group"
          ? { groupId: "held-group" }
          : { lineId: "held-line" },
    );
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    expect(api[method]).not.toHaveBeenCalled();
    await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
    await vi.waitFor(() => expect(api[method]).toHaveBeenCalledOnce());
    const command = api[method]!.mock.calls[0]![kind === "lines" ? 3 : 2];
    expect(command).toMatchObject({
      expectedPartyRevision: 3,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    });
    expect(command.submissionId).toEqual(expect.any(String));
    if (kind === "lines")
      expect(api[method]!.mock.calls[0]!.slice(0, 3)).toEqual(["wo-4", [2], expectedEdit]);
    else
      expect(api[method]!.mock.calls[0]!.slice(0, 2)).toEqual([
        "v1",
        kind === "group" ? "held-group" : "held-line",
      ]);
  },
);

it("previews and fires the same held portions", async () => {
  const { el } = await mountApp();
  const screen = await openTable(el);
  const selection = { lineId: "held-a", lineIds: ["held-a", "held-b", "held-c"] };
  emit(screen, "fire-held-line", selection);
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  expect(api.previewPartyAllergy.mock.calls[0]?.[1]).toEqual({ kind: "held-line", ...selection });
  await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await vi.waitFor(() => expect(api.fireHeldLine).toHaveBeenCalledOnce());
  expect(api.fireHeldLine.mock.calls[0]?.[2]).toMatchObject({ lineIds: selection.lineIds });
});

it("refreshes party metadata before using a newer allergy revision without replacing the draft", async () => {
  const getTablesState = vi.fn().mockResolvedValue([table4]);
  const listGroups = vi.fn().mockResolvedValue({ revision: 5, groups: [], printProblems: [] });
  const readCurrentOrders = vi.fn().mockResolvedValue({
    revision: 5,
    hasGroups: false,
    nextDisplayNumber: 1,
    retainedCourses: [],
    groups: [],
    ungrouped: [],
    reminder: null,
  });
  const previewPartyAllergy = vi
    .fn()
    .mockImplementation(async (_id: string, target: AllergySendTarget) => ({
      ...allergyView(null, target),
      snapshot: { ...allergyView(null).snapshot, revision: 5 },
    }));
  const { el } = await mountApp({
    getTablesState,
    listGroups,
    readCurrentOrders,
    previewPartyAllergy,
  });
  await openTable(el);
  await addDish(el);
  const store = draft(el);
  const loadsBefore = server.listDrafts.mock.calls.length;
  getTablesState.mockResolvedValue([table("t4", "4", party({ revision: 5 }))]);
  const floorReads = getTablesState.mock.calls.length;
  await userEvent.click(
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
  );
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  expect(getTablesState.mock.calls.length).toBeGreaterThan(floorReads);
  expect(tableOrder(el)!.party?.revision).toBe(5);
  expect(draft(el)).toBe(store);
  expect(server.listDrafts.mock.calls.length).toBe(loadsBefore);
  expect(api.submitDraft).not.toHaveBeenCalled();
  await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await vi.waitFor(() => expect(api.submitDraft).toHaveBeenCalledOnce());
  expect(api.submitDraft!.mock.calls[0]![2].expectedPartyRevision).toBe(5);
});

describe("a floor read started before the metadata re-read and answering after it", () => {
  const unsentOn7 = (ownerId: string, ownerName: string) =>
    table(
      "t7",
      "7",
      party({
        id: "v7",
        revision: 9,
        openingBillId: "wo-7",
        tableIds: ["t7"],
        unsentDrafts: [
          {
            billId: "wo-7",
            billNumber: 1,
            ownerId,
            ownerName,
            lineCount: 1,
            savedAt: "2026-10-26T12:00:00.000Z",
          },
        ],
      }),
    );
  const newerParty = {
    listGroups: vi.fn().mockResolvedValue({ revision: 5, groups: [], printProblems: [] }),
    readCurrentOrders: vi.fn().mockResolvedValue({
      revision: 5,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    }),
    previewPartyAllergy: vi
      .fn()
      .mockImplementation(async (_id: string, target: AllergySendTarget) => ({
        ...allergyView(null, target),
        snapshot: { ...allergyView(null).snapshot, revision: 5 },
      })),
  };
  const sendAll = (el: Parameters<typeof tableOrder>[0]) =>
    userEvent.click(
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );

  it.each([
    ["equal to the list shown before", [table4, table7]],
    ["different from the list shown before", [table4, unsentOn7("p1", "Ana")]],
  ])(
    "leaves the till's Floor on the re-read's newer list when the older answer is %s",
    async (_, older) => {
      const before = [table4, table7];
      const getTablesState = vi.fn().mockResolvedValue(before);
      const { el } = await mountApp({ getTablesState, ...newerParty });
      await openTable(el);
      await addDish(el);
      let answerOlder!: (tables: typeof before) => void;
      getTablesState
        .mockImplementationOnce(() => new Promise((resolve) => (answerOlder = resolve)))
        .mockResolvedValue([table("t4", "4", party({ revision: 5 })), table7]);
      const reads = getTablesState.mock.calls.length;
      emit(floor(el)!, "floor-refresh", { poll: true });
      await flush(el);
      expect(getTablesState.mock.calls.length).toBe(reads + 1);

      await sendAll(el);
      await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
      expect(getTablesState.mock.calls.length).toBe(reads + 2);
      const t4Revision = () =>
        floor(el)!.tables.find((each) => each.id === "t4")?.party?.revision ?? null;
      expect(t4Revision()).toBe(5);

      answerOlder(older);
      await flush(el, 6);
      expect(t4Revision()).toBe(5);
    },
  );

  it("keeps the newer draft owner after a late floor response", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    onTestFinished(() => page.viewport(viewport.width, viewport.height));
    await page.viewport(1280, 900);
    const formFactor = "pos" as const;
    const getTablesState = vi.fn().mockResolvedValue([table4, table7]);
    const { el } = await mountApp(
      {
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
        getTill: vi.fn().mockResolvedValue(till(formFactor)),
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValue({ deviceId: "device-1", name: "Device 1", formFactor }),
        getTablesState,
        ...newerParty,
      },
      undefined,
      undefined,
      true,
    );
    const draftOwner = () =>
      (floor(el) ?? tableOrder(el))!.tables.find((each) => each.id === "t7")?.party?.unsentDrafts[0]
        ?.ownerId;
    await openTable(el, "t7");
    await addDish(el);
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    const anasOn7 = [table4, unsentOn7("p1", "Ana")];
    getTablesState.mockResolvedValue(anasOn7);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(draftOwner()).toBe("p1");

    let answerOlder!: (tables: typeof anasOn7) => void;
    getTablesState
      .mockImplementationOnce(() => new Promise((resolve) => (answerOlder = resolve)))
      .mockResolvedValue([table("t4", "4", party({ revision: 5 })), unsentOn7("p2", "Sam")]);
    const reads = getTablesState.mock.calls.length;
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    expect(tableOrder(el)!.party?.id).toBe("v1");
    expect(getTablesState.mock.calls.length).toBe(reads + 1);
    await addDish(el);

    await sendAll(el);
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    expect(getTablesState.mock.calls.length).toBe(reads + 2);

    answerOlder(anasOn7);
    await flush(el, 6);
    expect(draftOwner()).toBe("p2");
  });
});

it("keeps the answer and permits retry after the server refuses an allergy write", async () => {
  const submitDraft = vi
    .fn<TillApi["submitDraft"]>()
    .mockRejectedValueOnce({ code: "allergy.unanswered" })
    .mockImplementation((id, did, packet) => server.submitDraft(id, did, packet));
  const { el } = await mountApp({ submitDraft });
  await openTable(el);
  await addDish(el);
  await userEvent.click(
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
  );
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  const form = dialog(el)!;
  await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await vi.waitFor(() => expect(form.busy).toBe(false));
  expect(form.refusal).not.toBe("");
  expect(dialog(el)).toBe(form);
  expect(draft(el).sending).toBe(true);
  await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledTimes(2));
  expect(submitDraft.mock.calls[1]![2].allergy).toEqual({
    party: { answer: "none", guests: [] },
    ticks: [],
  });
});

it("does not spend the network deadline while the waiter is answering", async () => {
  const { el } = await mountApp();
  await openTable(el);
  await addDish(el);
  const timers = vi.spyOn(window, "setTimeout");
  const cleared = vi.spyOn(window, "clearTimeout");
  try {
    await userEvent.click(
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const { TABLE_REQUEST_LIMIT_MS } = await import("./state/draft-sync.js");
    const requestTimers = timers.mock.calls.flatMap(([, delay], index) =>
      delay === TABLE_REQUEST_LIMIT_MS ? [timers.mock.results[index]!.value] : [],
    );
    expect(requestTimers.length).toBeGreaterThan(0);
    for (const timer of requestTimers) expect(cleared.mock.calls.flat()).toContain(timer);
  } finally {
    timers.mockRestore();
    cleared.mockRestore();
  }
});

async function markedSheet(el: TillApp) {
  await openTable(el);
  await addDish(el);
  closeKitchen(el);
  await userEvent.click(
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
  );
  const check = () => el.shadowRoot!.querySelector("till-late-send-dialog");
  await vi.waitFor(() => expect(check()).not.toBeNull());
  const sheet = check()!.shadowRoot!;
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-late-agreed]")!);
  return sheet;
}

it("returns a refused guest to the editor with the marked dish and name intact", async () => {
  const submitDraft = vi
    .fn()
    .mockRejectedValueOnce({ code: "allergy.invalid", field: "guests.0.who" })
    .mockImplementation(server.submitDraft);
  const { el } = await mountApp({ submitDraft });
  const sheet = await markedSheet(el);
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-allergy-add]")!);
  const form = sheet.querySelector("till-party-allergy-dialog")!.shadowRoot!;
  await userEvent.fill(
    form.querySelector('wt-input[name="guest-0-who"]')!.shadowRoot!.querySelector("input")!,
    "Blue shirt",
  );
  await userEvent.click(form.querySelector<HTMLElement>('[data-code="milk"]')!);
  await userEvent.click(form.querySelector<HTMLElement>("[data-primary]")!);
  await userEvent.click(form.querySelector<HTMLElement>("[data-primary]")!);
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-confirm]")!);
  await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledOnce());
  const who = () => form.querySelector<WtInput>('wt-input[name="guest-0-who"]');
  await vi.waitFor(() => expect(who()?.error).toBeTruthy());
  expect(who()!.value).toBe("Blue shirt");
  await userEvent.fill(who()!.shadowRoot!.querySelector("input")!, "Red shirt");
  await userEvent.click(form.querySelector<HTMLElement>("[data-primary]")!);
  await userEvent.click(form.querySelector<HTMLElement>("[data-primary]")!);
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-confirm]")!);
  await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledTimes(2));
  expect(submitDraft.mock.calls[1]![2]).toMatchObject({
    allergy: { party: { guests: [{ who: "Red shirt" }] } },
    lateSend: { menuIds: ["lunch"], stationIds: ["st-kitchen"] },
  });
});

it("keeps Remove disabled while a marked submission is unanswered and retries the same command", async () => {
  const submitDraft = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const { el } = await mountApp({ submitDraft });
  const sheet = await markedSheet(el);
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-allergy-none]")!);
  const send = () => userEvent.click(sheet.querySelector<HTMLElement>("[data-confirm]")!);
  await send();
  await vi.waitFor(() => expect(sheet.querySelector("wt-form-actions")?.error).toBeTruthy(), {
    timeout: 5000,
  });
  const remove =
    sheet.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>("[data-late-remove]")!;
  expect(remove.disabled).toBe(true);
  expect(draft(el).lines).toHaveLength(1);
  submitDraft.mockImplementation(server.submitDraft);
  await send();
  await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledTimes(4));
  expect(submitDraft.mock.calls[3]![2]).toEqual(submitDraft.mock.calls[0]![2]);
});

it("keeps a marked dish, and its sheet open, when Remove is heard while its send is out", async () => {
  const submitDraft = vi.fn(() => new Promise(() => {}));
  const { el } = await mountApp({ submitDraft });
  const sheet = await markedSheet(el);
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-allergy-none]")!);
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-confirm]")!);
  await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledOnce());
  emit(sheet.host, "wt-late-send-removed");
  await flush(el);
  expect(draft(el).lines).toHaveLength(1);
  expect(el.shadowRoot!.querySelector("till-late-send-dialog")).toBe(sheet.host);
});

it("shows the next person no invoice when a Send's sender signs out as its question slides away", async () => {
  let answer!: () => void;
  const submitDraft = vi.fn<TillApi["submitDraft"]>(async (...args) => {
    await new Promise<void>((resolve) => (answer = resolve));
    return { ...(await server.submitDraft(args[0], args[1], args[2])), invoice: saleResult };
  });
  const { el } = await mountApp({ submitDraft });
  await openTable(el);
  await addDish(el);
  await userEvent.click(
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
  );
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
  const question = dialog(el)!;
  const close = question.closeSaved.bind(question);
  let slidAway!: () => void;
  const sliding = new Promise<void>((resolve) => (slidAway = resolve));
  const closed = vi.spyOn(question, "closeSaved").mockImplementation(async (key) => {
    await close(key);
    await sliding;
  });
  answer();
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
  emit(shell(el), "logout");
  await flush(el);
  await signIn(el, "p2", "Sam");
  slidAway();
  await flush(el, 8);
  expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
});

it("removes the marked dish after a refused send without submitting again", async () => {
  const submitDraft = vi.fn().mockRejectedValue({ code: "allergy.out_of_date" });
  const { el } = await mountApp({ submitDraft });
  const sheet = await markedSheet(el);
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-allergy-none]")!);
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-confirm]")!);
  await vi.waitFor(() =>
    expect(sheet.querySelector("wt-form-actions")?.error).toBe(t("allergy.stale")),
  );
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-late-remove]")!);
  await vi.waitFor(() => expect(draft(el).sending).toBe(false));
  expect(draft(el).lines).toHaveLength(0);
  expect(submitDraft).toHaveBeenCalledOnce();
});

it("keeps the answer for the same party and dish when the closed station changes", async () => {
  const submitDraft = vi.fn(server.submitDraft);
  const { el } = await mountApp({ submitDraft });
  const sheet = await markedSheet(el);
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-allergy-none]")!);
  draft(el).setEndedPeriods(
    [{ menuId: "lunch", periodName: "Lunch", stationId: "bar", station: "Bar" }],
    false,
  );
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-confirm]")!);
  await flush(el, 6);
  expect(submitDraft).not.toHaveBeenCalled();
  const next = el.shadowRoot!.querySelector("till-late-send-dialog")!.shadowRoot!;
  await userEvent.click(next.querySelector<HTMLElement>("[data-late-agreed]")!);
  expect(next.querySelector("wt-button[data-confirm]")!.hasAttribute("disabled")).toBe(false);
  await userEvent.click(next.querySelector<HTMLElement>("[data-confirm]")!);
  await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledOnce());
  expect(submitDraft.mock.calls[0]![2]).toMatchObject({
    allergy: { party: { answer: "none" } },
    lateSend: { menuIds: ["lunch"], stationIds: ["bar"] },
  });
});

it.each(["allergy.out_of_date", "party.out_of_date"])(
  "asks again on the combined sheet after %s",
  async (code) => {
    const submitDraft = vi
      .fn()
      .mockRejectedValueOnce({ code })
      .mockImplementation(server.submitDraft);
    const { el } = await mountApp({ submitDraft });
    const sheet = await markedSheet(el);
    const answer = () => userEvent.click(sheet.querySelector<HTMLElement>("[data-allergy-none]")!);
    const send = () => userEvent.click(sheet.querySelector<HTMLElement>("[data-confirm]")!);
    await answer();
    await send();
    await vi.waitFor(() =>
      expect(sheet.querySelector("wt-form-actions")?.error).toBe(t("allergy.stale")),
    );
    expect(submitDraft).toHaveBeenCalledOnce();
    expect(sheet.querySelector("wt-button[data-confirm]")!.hasAttribute("disabled")).toBe(true);
    await answer();
    await send();
    await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledTimes(2));
    expect(submitDraft.mock.calls[1]![2].lateSend).toEqual({
      menuIds: ["lunch"],
      stationIds: ["st-kitchen"],
    });
  },
);

it("puts a server's guest field refusal on that guest and permits correction", async () => {
  const submitDraft = vi.fn().mockRejectedValue({ code: "allergy.invalid", field: "guests.0.who" });
  const { el } = await mountApp({ submitDraft });
  await openTable(el);
  await addDish(el);
  await userEvent.click(
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
  );
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  const form = dialog(el)!;
  await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-allergies]")!);
  await userEvent.fill(
    form
      .shadowRoot!.querySelector('wt-input[name="guest-0-who"]')!
      .shadowRoot!.querySelector("input")!,
    "Blue shirt",
  );
  await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
  await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
  await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
  await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(form.fieldRefusal).toMatchObject({ field: "who", guestIndex: 0 }));
  expect(form.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-0-who"]')!.error).not.toBe(
    "",
  );
});

it("never moves the shown party backwards to match an older allergy read", async () => {
  const getTablesState = vi.fn().mockResolvedValue([table("t4", "4", party({ revision: 5 }))]);
  const { el } = await mountApp({ getTablesState });
  await openTable(el);
  await addDish(el);
  getTablesState.mockResolvedValue([table4]);
  await userEvent.click(
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
  );
  await vi.waitFor(() => expect(api.previewPartyAllergy).toHaveBeenCalledOnce());
  await flush(el);
  expect(tableOrder(el)!.party!.revision).toBe(5);
  expect(dialog(el)).toBeNull();
  expect(api.submitDraft).not.toHaveBeenCalled();
});

it.each(["success", "refusal"] as const)(
  "does not apply a late %s submit to a replacement API's view",
  async (outcome) => {
    let resolve!: (value: Awaited<ReturnType<TillApi["submitDraft"]>>) => void;
    let reject!: (error: unknown) => void;
    const pending = new Promise<Awaited<ReturnType<TillApi["submitDraft"]>>>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    const submitDraft = vi.fn().mockReturnValue(pending);
    const { el } = await mountApp({
      submitDraft,
      previewPartyAllergy: vi
        .fn()
        .mockImplementation(async (_id: string, target: AllergySendTarget) =>
          allergyView("none", target),
        ),
    });
    await openTable(el);
    await addDish(el);
    await userEvent.click(
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledOnce());
    const [partyId, draftId, packet] = submitDraft.mock.calls[0]!;
    el.api = { ...api } as unknown as TillApi;
    await flush(el, 6);
    if (outcome === "success") resolve(server.apply(partyId, draftId, packet));
    else reject({ code: "party.out_of_date" });
    await flush(el, 6);
    expect(tableOrder(el)).not.toBeNull();
    expect(tableOrder(el)!.party!.revision).toBe(3);
    expect(appRefusal(el)?.textContent?.trim() ?? "").toBe("");
  },
);

it("keeps the newest release opening when older previews answer last", async () => {
  const answers: ((view: PartyAllergyRead) => void)[] = [];
  const previewPartyAllergy = vi.fn().mockImplementation(
    () =>
      new Promise<PartyAllergyRead>((resolve) => {
        answers.push(resolve);
      }),
  );
  const { el } = await mountApp({ previewPartyAllergy });
  const screen = await openTable(el);
  emit(screen, "send-lines", { lineNos: [2], expectedEdit: screen.billEdit });
  emit(screen, "send-lines", { lineNos: [2], expectedEdit: screen.billEdit });
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  const view = allergyView(null, { kind: "lines", orderId: "wo-4", lineNos: [2] });
  answers[1]!(view);
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  const key = dialog(el)!.scopeKey;
  answers[0]!(view);
  await flush(el, 6);
  expect(dialog(el)!.scopeKey).toBe(key);
  await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await vi.waitFor(() => expect(api.sendLines).toHaveBeenCalledOnce());
});

it("keeps a duplicate grouped submit frozen until the allergy confirmation finishes", async () => {
  const { el } = await mountApp();
  const screen = await openTable(el);
  await addDish(el);
  const store = draft(el);
  const detail = {
    groups: [{ release: "hold", joinGroupId: "held-group", lineIndexes: [0] }],
    sent: [store.lines[0]!],
    store,
  };
  emit(screen, "submit-draft", detail);
  emit(screen, "submit-draft", detail);
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el, 6);
  expect(store.sending).toBe(true);
  expect(api.submitDraft).not.toHaveBeenCalled();
  await userEvent.click(dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await vi.waitFor(() => expect(api.submitDraft).toHaveBeenCalledOnce());
});
