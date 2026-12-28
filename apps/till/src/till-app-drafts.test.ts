import { chooseRoom } from "../test/floor-navigation.js";
import { waitForTableExit } from "../test/open-test-table.js";
import { invoiceOf } from "../test/bill-pay-app.js";
import { describe, expect, it, vi } from "vitest";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import { type WtInput } from "@waitron/ui";
import { commands, page, userEvent } from "vitest/browser";
import {
  openAllZones,
  cleanupWidgets,
  expectNoA11yViolations,
  floorPartyBills,
  lineNoteBox,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { currentLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { DRAFT_SAVE_DELAY_MS } from "./state/draft-sync.js";
import { orderBackButton, openDraftLine } from "./screens/till-table-order-screen.test-helpers.js";
import type { TillProfileDialog } from "./widgets/profile-dialog.js";
import type { TableState } from "./api/floor-api.js";

import { spanishDiscardQuestion } from "../test/i18n/till-app-text.js";
import {
  party,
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
  revealTable4,
  openTable,
  press,
  tap,
  act,
  back,
  savedLines,
  lateSaveLiveFloor,
  settle,
  holdNextSave,
  unsentMark,
  relocatedBillReads,
  DEFAULT_FRAME,
} from "../test/draft-app-fixture.js";

describe("W69 unassigned table draft", () => {
  async function opening(
    overrides: Record<string, unknown> = {},
    activity?: TillApp["sessionActivity"],
    theme?: "light" | "dark",
  ) {
    const mounted = await mountApp(
      {
        getTablesState: vi.fn().mockResolvedValue([table4, table("t9", "9", null)]),
        ...overrides,
      },
      activity,
      theme,
    );
    await openTable(mounted.el, "t9");
    return mounted;
  }
  function unloadCancelled() {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }
  async function question(el: TillApp) {
    await flush(el);
    const warning =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
        "wt-unsaved-changes",
      )!;
    await warning.updateComplete;
    return warning;
  }
  async function decide(el: TillApp, decision: "keep" | "discard") {
    emit(await question(el), "wt-unsaved-choice", { decision });
    await flush(el, 6);
  }

  it("retains carried dishes for review when the newly seated bill cannot be read", async () => {
    const { el } = await opening({
      seatTable: vi.fn(async () => {
        api.getTablesState.mockResolvedValue([
          table4,
          table("t9", "9", party({ id: "v-new", openingBillId: "wo-new", tableIds: ["t9"] })),
        ]);
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
    });
    await tap(el, "Beer");
    await back(el);
    api.listDrafts.mockRejectedValueOnce(new TypeError("offline after seating"));
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el, 6);
    expect(tableOrder(el)!.draftStore).toBeNull();
    expect(api.saveDraft).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    expect(
      tableOrder(el)!.shadowRoot!.querySelector("[data-draft-candidate]")?.textContent ?? "",
    ).toContain("Beer");
    expect(draft(el).editsLocked).toBe(true);
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  it.each([false, true])("places carried courses on seating (Drinks: %s)", async (withDrinks) => {
    const { el } = await opening({
      getTill: vi.fn().mockResolvedValue({
        ...till(),
        courses: [
          { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: ["z1"] },
          { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
          { id: "desserts", name: "Desserts", displayOrder: 2, fireNowZoneIds: [] },
        ],
      }),
      seatTable: vi.fn(async () => {
        api.getTablesState!.mockResolvedValue([
          table4,
          table(
            "t9",
            "9",
            party({ id: "v-new", openingBillId: "wo-new", revision: 0, tableIds: ["t9"] }),
          ),
        ]);
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
    });
    await tap(el, "Flan");
    await tap(el, "Steak");
    if (withDrinks) await tap(el, "Beer");
    expect(draft(el).lines.map((line) => line.place)).toEqual(
      withDrinks ? [undefined, undefined, undefined] : [undefined, undefined],
    );
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el, 6);

    expect(draft(el).lines.map((line) => [line.product.name, line.place])).toEqual([
      ["Flan", { kind: "new", slot: withDrinks ? 2 : 1 }],
      ["Steak", withDrinks ? { kind: "new", slot: 1 } : { kind: "fire" }],
      ...(withDrinks ? [["Beer", { kind: "fire" }]] : []),
    ]);
    await back(el);
    expect(server.drafts).toHaveLength(1);
    expect(
      server.drafts[0]!.lines.map(({ menuItemId, slot, joinGroupId, afterGroupId }) => [
        menuItemId,
        slot,
        joinGroupId,
        afterGroupId,
      ]),
    ).toEqual([
      ["offer-flan", withDrinks ? 2 : 1, null, null],
      ["offer-steak", withDrinks ? 1 : 0, null, null],
      ...(withDrinks ? [["offer-beer", 0, null, null]] : []),
    ]);
  });

  it("protects memory-only lines and clears unload protection when the edit is reverted", async () => {
    const { el } = await opening();
    expect(unloadCancelled()).toBe(false);
    await tap(el, "Beer");
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(unloadCancelled()).toBe(true);
    draft(el).removeLine(0);
    await flush(el);
    expect(unloadCancelled()).toBe(false);
    expect(server.saveDraft).not.toHaveBeenCalled();
  });

  it("retains its memory-only lines through tabs, but asks before another table replaces them", async () => {
    const { el } = await opening();
    await tap(el, "Beer");
    const original = draft(el);
    await back(el);
    expect((await question(el)).open).toBe(false);
    expect(original.lines.map((line) => line.quantity)).toEqual(["1"]);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    expect((await question(el)).open).toBe(true);
    expect(unloadCancelled()).toBe(true);
    await decide(el, "keep");
    expect(original.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(tableOrder(el)).toBeNull();
    expect(server.listDrafts).not.toHaveBeenCalled();
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await decide(el, "discard");
    expect(rows(el)).toEqual([]);
    expect(server.listDrafts).toHaveBeenCalledTimes(1);
    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(unloadCancelled()).toBe(false);
  });

  it("asks before voluntary signout; Keep retains lines and Discard sends only logout", async () => {
    const { el } = await opening();
    await tap(el, "Beer");
    const original = draft(el);
    emit(shell(el), "logout");
    expect((await question(el)).open).toBe(true);
    await decide(el, "keep");
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(api.logout).not.toHaveBeenCalled();
    emit(shell(el), "logout");
    await decide(el, "discard");
    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(api.logout).toHaveBeenCalledWith(undefined, { signOutDashboard: true });
    expect(lock(el)).not.toBeNull();
    expect(original.lines).toEqual([]);
    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(server.submitDraft).not.toHaveBeenCalled();
    expect(unloadCancelled()).toBe(false);
  });

  it.each(["clean", "reverted"])("%s draft opens another table directly", async (state) => {
    const { el } = await opening();
    if (state === "reverted") {
      await tap(el, "Beer");
      draft(el).removeLine(0);
      await flush(el);
    }
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    expect((await question(el)).open).toBe(false);
    expect(rows(el)).toEqual([]);
    expect(server.listDrafts).toHaveBeenCalledTimes(1);
    expect(unloadCancelled()).toBe(false);
  });

  it("a refused table read after Discard keeps the memory-only draft unload-protected", async () => {
    const { el } = await opening({
      getTablesState: vi
        .fn()
        .mockResolvedValue([{ ...table4, zoneId: "z2" }, table("t9", "9", null)]),
    });
    await tap(el, "Beer");
    const original = draft(el);
    await back(el);
    api.listZoneOffers!.mockRejectedValueOnce({ code: "connection.failed" });
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await decide(el, "discard");
    expect(tableOrder(el)).toBeNull();
    expect(original.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(unloadCancelled()).toBe(true);
    expect(server.listDrafts).not.toHaveBeenCalled();
    expect(server.saveDraft).not.toHaveBeenCalled();
  });

  it("a changed course invalidates an old replacement answer, while a display notification does not", async () => {
    const { el } = await opening();
    await tap(el, "Beer");
    const original = draft(el);
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    const q = await question(el);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    original.emit("changed");
    await flush(el);
    expect(q.open).toBe(true);
    original.setLineCourse(0, "desserts");
    await flush(el);
    expect(q.open).toBe(false);
    oldDiscard.click();
    await flush(el);
    expect(original.lines[0]!.courseId).toBe("desserts");
    expect(server.listDrafts).not.toHaveBeenCalled();
    expect(tableOrder(el)).toBeNull();
    expect(unloadCancelled()).toBe(true);
  });

  it("disconnect cancels a pending table replacement and removes unload protection", async () => {
    const { el } = await opening();
    await tap(el, "Beer");
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    el.remove();
    await flush(el);
    expect(q.open).toBe(false);
    expect(unloadCancelled()).toBe(false);
    oldDiscard.click();
    await flush(el);
    expect(server.listDrafts).not.toHaveBeenCalled();
  });

  it("inactivity lock clears the unassigned draft and cancels its question without waiting", async () => {
    const activity = {
      configure: vi.fn(),
      noteInteraction: vi.fn(),
      reacquire: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const { el } = await opening({}, activity as never);
    await tap(el, "Beer");
    const original = draft(el);
    emit(shell(el), "logout");
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    const config = activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void };
    config.onIdle();
    await flush(el);
    expect(q.open).toBe(false);
    expect(lock(el)).not.toBeNull();
    expect(original.lines).toEqual([]);
    expect(unloadCancelled()).toBe(false);
    oldDiscard.click();
    await flush(el);
    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(api.logout).toHaveBeenCalledWith();
    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(server.submitDraft).not.toHaveBeenCalled();
  });

  it("party drafts still save automatically and leave without a form warning", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    expect(unloadCancelled()).toBe(false);
    await back(el);
    expect((await question(el)).open).toBe(false);
    await expect.poll(savedLines).toEqual(["offer-beer ×1"]);
    expect(unloadCancelled()).toBe(false);
  });

  for (const locale of ["en-GB", "es-ES"])
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`native table replacement Escape/Keep/Discard, ${locale}, ${theme}, ${width}`, async () => {
          const size = { width: window.innerWidth, height: window.innerHeight };
          await page.viewport(width, 900);
          try {
            const { el } = await opening(
              { getTill: vi.fn().mockResolvedValue({ ...till(), locale }) },
              undefined,
              theme,
            );
            await tap(el, "Beer");
            const original = draft(el);
            await back(el);
            await chooseRoom(el, "z1");
            const target = await revealTable4(el, width === 390);
            await userEvent.click(target);
            const q = await question(el);
            expect(q.open).toBe(true);
            const keep = q
              .shadowRoot!.querySelector("[data-choice=keep]")!
              .shadowRoot!.querySelector("button")!;
            await expect.poll(() => keep.matches(":focus")).toBe(true);
            expect(q.heading).toBe(
              locale === "en-GB" ? "Discard unsaved changes?" : spanishDiscardQuestion,
            );
            await commands.parkPointer();
            await expectNoA11yViolations(q);
            await page.screenshot({
              path: `__screenshots__/w69-partyless-look/${locale}-${theme}-${width}-warning.png`,
            });
            await userEvent.keyboard("{Escape}");
            await expect.poll(() => q.open).toBe(false);
            expect(original.lines.map((line) => line.product.name)).toEqual(["Beer"]);
            await expect.poll(() => target.matches(":focus")).toBe(true);
            await userEvent.click(target);
            await expect.poll(() => q.open).toBe(true);
            await userEvent.click(keep);
            await expect.poll(() => q.open).toBe(false);
            expect(server.listDrafts).not.toHaveBeenCalled();
            await page.screenshot({
              path: `__screenshots__/w69-partyless-look/${locale}-${theme}-${width}-kept.png`,
            });
            await userEvent.click(target);
            await expect.poll(() => q.open).toBe(true);
            await userEvent.click(
              q
                .shadowRoot!.querySelector("[data-choice=discard]")!
                .shadowRoot!.querySelector("button")!,
            );
            await expect.poll(() => tableOrder(el)).not.toBeNull();
            expect(rows(el)).toEqual([]);
            expect(server.listDrafts).toHaveBeenCalledTimes(1);
            expect(server.saveDraft).not.toHaveBeenCalled();
            expect(unloadCancelled()).toBe(false);
          } finally {
            cleanupWidgets();
            await page.viewport(size.width, size.height);
          }
        });
});

it("asks where a refused line edit should be made and retries with the chosen station", async () => {
  const updateOrderLine = vi
    .fn()
    .mockRejectedValueOnce({ code: "station.no_replacement" })
    .mockResolvedValueOnce({ revision: 1, party: { id: "v1", revision: 4 } });
  const askSaleDeadEnds = vi.fn().mockResolvedValue({
    sends: true,
    deadEnds: [
      {
        key: "0",
        name: "Beer",
        quantity: "2",
        stationId: "bar",
        stationName: "Upstairs bar",
        why: "switched_off",
      },
    ],
    stations: [{ id: "kitchen", name: "Kitchen", open: true }],
  });
  const { el } = await mountApp({ updateOrderLine, askSaleDeadEnds });
  const order = await openTable(el);
  emit(order, "change-line", {
    lineNo: 1,
    lineName: "Beer",
    patch: { quantity: "2" },
    revision: 0,
    saleLine: { menuItemId: "offer-beer", quantity: "2" },
  });
  await flush(el);
  expect(askSaleDeadEnds).toHaveBeenCalledWith(
    [{ menuItemId: "offer-beer", quantity: "2" }],
    "wo-4",
  );
  const dialog = el.shadowRoot!.querySelector<HTMLElement>("[data-edit-dead-ends]")!;
  expect(dialog).not.toBeNull();
  const section = dialog.querySelector<HTMLElement>("till-dead-ends-section")!;
  section.dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
  await flush(el);
  dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!.click();
  await flush(el);
  expect(updateOrderLine).toHaveBeenLastCalledWith(
    "wo-4",
    1,
    { quantity: "2", makeAt: "kitchen" },
    0,
    tableOrder(el)!.billEdit,
    undefined,
  );
});

it.each(["light", "dark"] as const)(
  "marks Make at only after Confirm and restores Confirm when a station is chosen (%s theme)",
  async (theme) => {
    const { el } = await mountApp(
      {
        updateOrderLine: vi.fn().mockRejectedValueOnce({ code: "station.no_replacement" }),
        askSaleDeadEnds: vi.fn().mockResolvedValue({
          sends: true,
          deadEnds: [
            {
              key: "0",
              name: "Beer",
              quantity: "2",
              stationId: "bar",
              stationName: "Upstairs bar",
              why: "switched_off",
            },
          ],
          stations: [{ id: "kitchen", name: "Kitchen", open: true }],
        }),
      },
      undefined,
      theme,
    );
    const order = await openTable(el);
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Beer",
      patch: { quantity: "2" },
      revision: 0,
      saleLine: { menuItemId: "offer-beer", quantity: "2" },
    });
    await flush(el);
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("[data-edit-dead-ends]")!;
    const confirm = dialog.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-edit-dead-ends-retry]",
    )!;
    const fill = (host: Element) =>
      getComputedStyle(host.shadowRoot!.querySelector("button")!).backgroundColor;
    const cancelFill = fill(dialog.querySelector("[data-edit-dead-ends-cancel]")!);
    await confirm.updateComplete;
    const section = dialog.querySelector("till-dead-ends-section")!;
    const field = section.shadowRoot!.querySelector("wt-combobox")!;
    expect(field.invalid).toBe(false);
    expect(confirm.disabled).toBe(false);
    expect(fill(confirm)).not.toBe(cancelFill);
    confirm.focus();
    confirm.click();
    await flush(el);
    await expect.poll(() => section.shadowRoot!.activeElement).toBe(field);
    expect(field.invalid).toBe(true);
    expect(confirm.hasAttribute("disabled")).toBe(true);
    expect(confirm.getAttribute("variant")).toBe("secondary");
    expect(fill(confirm)).toBe(cancelFill);
    dialog
      .querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
    await flush(el);
    await confirm.updateComplete;
    expect(field.invalid).toBe(false);
    expect(confirm.hasAttribute("disabled")).toBe(false);
    expect(confirm.getAttribute("variant")).toBe("primary");
    expect(fill(confirm)).not.toBe(cancelFill);
  },
);

describe("dead-end questions with no timely answer", () => {
  it("shows the original edit refusal after a stalled station question", async () => {
    const { el } = await mountApp({
      updateOrderLine: vi.fn().mockRejectedValue({ code: "station.no_replacement" }),
      askSaleDeadEnds: vi.fn(() => new Promise(() => {})),
    });
    const order = await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Beer",
      patch: { quantity: "2" },
      revision: 0,
      saleLine: { menuItemId: "offer-beer", quantity: "2" },
    });
    await flush(el);
    expect(api.askSaleDeadEnds).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2_999);
    await flush(el);
    expect(banner(el)).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it("keeps direct Send available through a timed-out automatic check and ignores its late answer", async () => {
    let answer!: (value: unknown) => void;
    const askDraftDeadEnds = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { el } = await mountApp({ askDraftDeadEnds });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await flush(el);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
    await flush(el);
    await vi.advanceTimersByTimeAsync(400);
    await flush(el);
    expect(askDraftDeadEnds).toHaveBeenCalledOnce();
    const savedId = server.drafts[0]!.lines[0]!.id;
    const screen = tableOrder(el)!;
    const send = () =>
      screen.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        '[data-draft-action="send-all"]',
      )!;
    expect(send().disabled).toBe(false);
    await vi.advanceTimersByTimeAsync(2_999);
    await flush(el);
    expect(send().disabled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await flush(el);
    expect(send().disabled).toBe(false);
    answer({
      sends: true,
      deadEnds: [
        {
          key: savedId,
          name: "Beer",
          quantity: "1",
          stationId: "bar",
          stationName: "Upstairs bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    await flush(el);
    expect(screen.shadowRoot!.querySelector("till-dead-ends-section")).toBeNull();
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(rows(el)).toEqual(["Beer ×1"]);
  });
});

it("saves an automatic-warning station choice on the matching live draft line", async () => {
  const askDraftDeadEnds = vi.fn(async (_partyId: string, _draftId: string, lineIds: string[]) => ({
    sends: true,
    deadEnds: [
      {
        key: lineIds[0]!,
        name: "Beer",
        quantity: "1",
        stationId: "bar",
        stationName: "Upstairs bar",
        why: "closed" as const,
      },
    ],
    stations: [{ id: "kitchen", name: "Kitchen", open: true }],
  }));
  const { el } = await mountApp({ askDraftDeadEnds });
  await openTable(el);
  await tap(el, "Beer");
  await tap(el, "Steak");
  await expect.poll(() => askDraftDeadEnds.mock.calls.length, { timeout: 2000 }).toBe(1);
  const screen = tableOrder(el)!;
  expect(askDraftDeadEnds).toHaveBeenCalledWith(
    "v1",
    server.drafts[0]!.id,
    server.drafts[0]!.lines.map((line) => line.id),
    expect.any(Object),
  );
  expect(screen.shadowRoot!.querySelector("[data-draft-routing-warning]")).not.toBeNull();
  expect(api.submitDraft).not.toHaveBeenCalled();
  screen
    .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
    .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
  await flush(el);
  await act(el, "send-all");
  expect(api.saveDraft.mock.calls.at(-1)![1].lines[0].makeAt).toBe("kitchen");
  expect(api.submitDraft).toHaveBeenCalledOnce();
});

it("refreshes inline routing and keeps the outbox after a direct Send station refusal", async () => {
  const askDraftDeadEnds = vi
    .fn()
    .mockResolvedValueOnce({ sends: true, deadEnds: [], stations: [] })
    .mockImplementationOnce(async (_partyId: string, _draftId: string, ids: string[]) => ({
      sends: true,
      deadEnds: [
        {
          key: ids[0],
          name: "Beer",
          quantity: "1",
          stationId: "bar",
          stationName: "Upstairs bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    }));
  const submitDraft = vi.fn().mockRejectedValueOnce({ code: "station.no_replacement" });
  const { el } = await mountApp({ askDraftDeadEnds, submitDraft });
  await openTable(el);
  await tap(el, "Beer");
  await expect.poll(() => askDraftDeadEnds.mock.calls.length, { timeout: 2000 }).toBe(1);
  await act(el, "send-all");
  await expect.poll(() => askDraftDeadEnds.mock.calls.length).toBe(2);
  await flush(el);
  expect(submitDraft).toHaveBeenCalledOnce();
  expect(askDraftDeadEnds).toHaveBeenCalledTimes(2);
  expect(tableOrder(el)!.shadowRoot!.querySelector("till-dead-ends-section")).not.toBeNull();
  expect(
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      '[data-draft-action="send-all"]',
    )!.disabled,
  ).toBe(true);
  expect(rows(el)).toEqual(["Beer ×1"]);
  expect(savedLines()).toEqual(["offer-beer ×1"]);
});

it("keeps direct Send available when the automatic station question fails", async () => {
  const askDraftDeadEnds = vi.fn().mockRejectedValue(new TypeError("offline"));
  const { el } = await mountApp({ askDraftDeadEnds });
  await openTable(el);
  await tap(el, "Beer");
  await expect.poll(() => askDraftDeadEnds.mock.calls.length, { timeout: 2000 }).toBe(1);
  await flush(el);
  const screen = tableOrder(el)!;
  expect(screen.shadowRoot!.querySelector("till-dead-ends-section")).toBeNull();
  expect(
    screen.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      '[data-draft-action="send-all"]',
    )!.disabled,
  ).toBe(false);
  await act(el, "send-all");
  expect(api.submitDraft).toHaveBeenCalledOnce();
});

describe("till-app: a table's draft is kept on the server", () => {
  async function moveToSeven(splitDraft: ReturnType<typeof vi.fn>) {
    const { el } = await mountApp({ ...relocatedBillReads(), splitDraft });
    const order = await openTable(el);
    await tap(el, "Beer");
    const prompt = {};
    const ready = vi.fn();
    emit(order, "table-relocation-open", { verb: "move-dishes", table: table7, prompt, ready });
    await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
    emit(order, "move-dishes", {
      lineIds: [],
      draftLines: [draft(el).lines[0]!],
      toBillId: null,
      toTableId: "t7",
      prompt,
    });
    await vi.waitFor(() => expect(splitDraft).toHaveBeenCalledOnce());
    return el;
  }

  it("names the destination table that needs moving", async () => {
    const el = await moveToSeven(
      vi.fn().mockRejectedValue({ code: "table.needs_moving", tableId: "t7", status: 409 }),
    );
    await expect.poll(() => banner(el)?.textContent).toContain("7 needs moving.");
  });

  it("names the changed destination after an unsent table move is refused", async () => {
    const el = await moveToSeven(
      vi.fn().mockRejectedValue({
        code: "party.out_of_date",
        partyId: "v7",
        revision: 10,
        status: 409,
      }),
    );
    await expect
      .poll(() => banner(el)?.textContent)
      .toContain(t("party.changed").replace("{table}", "7"));
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it.each(["agree", "cancel"])("unsent table move to a closed zone (%s)", async (answer) => {
    const splitDraft = vi
      .fn()
      .mockRejectedValueOnce({
        code: "service_zone.closed",
        status: 409,
        zoneId: "z2",
        closedZoneName: "Terrace",
        closesAt: "22:00",
      })
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockImplementationOnce(async () => {
        const saved = server.drafts[0]!;
        saved.billId = "new-at-seven";
        saved.partyId = "v7";
        return {
          billId: saved.billId,
          revision: 4,
          source: { ...server.snapshot(null, "wo-4"), invoice: invoiceOf("8.00") },
          destination: server.snapshot(saved),
        };
      });
    const el = await moveToSeven(splitDraft);
    const shown = vi.spyOn(tableOrder(el)!, "orderId", "set");
    const command = splitDraft.mock.calls[0]![2];
    expect(command).toMatchObject({
      toTableId: "t7",
      otherPartyId: "v7",
      expectedOtherPartyRevision: 9,
      expectedEdits: [{ billId: "wo-7" }],
      submissionId: expect.any(String),
    });
    expect(command.destinationEdit).toBeUndefined();
    const dialog = () => el.shadowRoot!.querySelector("till-late-send-dialog")?.shadowRoot;
    const selector = answer === "agree" ? "[data-late-agreed]" : 'wt-button[slot="cancel"]';
    await vi.waitFor(() => expect(dialog()?.querySelector(selector)).toBeTruthy());
    expect(draft(el).sending).toBe(false);
    await userEvent.click(dialog()!.querySelector<HTMLElement>(selector)!);
    await expect.poll(() => draft(el).sending).toBe(false);
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    if (answer === "cancel") {
      expect(splitDraft).toHaveBeenCalledOnce();
      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(banner(el)).toBeNull();
      return;
    }
    expect(shown).not.toHaveBeenCalledWith("new-at-seven");
    const confirmed = { ...command, closedZoneId: "z2" };
    expect(splitDraft.mock.calls.slice(1).map((call) => call[2])).toEqual([confirmed, confirmed]);
    expect(rows(el)).toEqual([]);
    expect(
      el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result.invoiceNumber,
    ).toBe("F-0007");
  });

  it.each(["wo-check", null])(
    "reads the moved dish on the destination and shows the original receipt for %s",
    async (toBillId) => {
      const splitDraft = vi.fn(async () => {
        const saved = server.drafts[0]!;
        saved.billId = "wo-check";
        return {
          billId: "wo-check",
          revision: 4,
          source: { ...server.snapshot(null, "wo-4"), invoice: invoiceOf("8.00") },
          destination: server.snapshot(saved),
        };
      });
      const { el } = await mountApp({
        splitDraft,
        getPartyBills: floorPartyBills(undefined, () => ["wo-check"]),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      emit(order, "move-dishes", { lineIds: [], draftLines: [draft(el).lines[0]!], toBillId });
      await flush(el);
      expect(splitDraft).toHaveBeenCalledOnce();
      expect(api.splitDraft.mock.calls[0]![2].destinationEdit).toEqual(
        toBillId === null
          ? undefined
          : { billId: toBillId, draftId: null, draftRevision: null, editorVersion: 0 },
      );
      expect(tableOrder(el)!.orderId).toBe(toBillId === null ? "wo-check" : "wo-4");
      expect(rows(el)).toEqual(toBillId === null ? ["Beer ×1"] : []);
      await expect
        .poll(
          () =>
            el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result.invoiceNumber,
        )
        .toBe("F-0007");
    },
  );

  it.each(["order.payment_in_flight", "tab.not_open"] as const)(
    "explains a refused unsent move for %s",
    async (code) => {
      const { el } = await mountApp({
        getPartyBills: floorPartyBills(undefined, () => ["wo-check"]),
        splitDraft: vi.fn().mockRejectedValue({ code, workingOrderId: "wo-check", status: 409 }),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      emit(order, "move-dishes", {
        lineIds: [],
        draftLines: [draft(el).lines[0]!],
        toBillId: "wo-check",
      });
      await flush(el);
      expect(banner(el)?.textContent).toContain(
        code === "tab.not_open" ? t("table.move_bill_gone") : "Bill 2: " + codeMessage(code),
      );
    },
  );

  it("saves the unfolded second portion before moving it to a new bill", async () => {
    const splitDraft = vi.fn().mockRejectedValue({ code: "draft.out_of_date" });
    const { el } = await mountApp({ splitDraft });
    const order = await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Beer");
    draft(el).splitLine(0);
    const second = draft(el).lines[1]!;
    expect(second.quantity).toBe("1");
    emit(order, "move-dishes", { lineIds: [], draftLines: [second], toBillId: null });
    await flush(el);
    expect(splitDraft).toHaveBeenCalledOnce();
    const saved = server.drafts[0]!;
    expect(splitDraft.mock.calls[0]!.slice(0, 3)).toEqual([
      saved.partyId,
      saved.id,
      expect.objectContaining({
        expectedEdit: expect.objectContaining({ billId: "wo-4", draftId: saved.id }),
        lineIds: [saved.lines[1]!.id],
      }),
    ]);
  });

  it.each(["offline", "refused"])(
    "sends no move if the new dish cannot be saved (%s)",
    async (failure) => {
      const splitDraft = vi.fn();
      const { el } = await mountApp({ splitDraft });
      const order = await openTable(el);
      await tap(el, "Beer");
      api.saveDraft.mockRejectedValue(
        failure === "offline"
          ? new TypeError("offline")
          : { code: "tab.portions_too_many", status: 400 },
      );
      emit(order, "move-dishes", {
        lineIds: [],
        draftLines: [draft(el).lines[0]!],
        toBillId: null,
      });
      await flush(el);
      expect(api.saveDraft).toHaveBeenCalled();
      expect(splitDraft).not.toHaveBeenCalled();
      if (failure === "refused") {
        expect(banner(el)?.textContent).toContain(codeMessage("tab.portions_too_many"));
        return;
      }
      expect(retainedCandidate(el)?.lines).toMatchObject([
        { product: { name: "Beer" }, quantity: "1" },
      ]);
      expect(draft(el).editsLocked).toBe(true);
    },
  );

  it("keeps each bill's draft separate when switching and returning", async () => {
    const { el } = await mountApp();
    const order = await openTable(el);
    await tap(el, "Beer");

    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    expect(server.drafts.map((each) => [each.billId, each.lines.length])).toEqual([["wo-4", 1]]);
    expect(rows(el)).toEqual([]);
    await tap(el, "Steak");
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-4" });
    await flush(el);

    expect(server.drafts.map((each) => [each.billId, each.lines[0]!.menuItemId])).toEqual([
      ["wo-4", "offer-beer"],
      ["wo-check", "offer-steak"],
    ]);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("waits for the old bill's save before showing the next bill's draft", async () => {
    const { el } = await mountApp();
    const order = await openTable(el);
    await tap(el, "Beer");
    let answer!: () => void;
    api.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });

    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    answer();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(rows(el)).toEqual([]);
    expect(server.drafts[0]!.billId).toBe("wo-4");
  });

  it("retains the current bill and edits when its draft save gets no answer", async () => {
    const { el } = await mountApp();
    const order = await openTable(el);
    await tap(el, "Beer");
    api.saveDraft.mockRejectedValue(new TypeError("offline"));

    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(rows(el)).toEqual([]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(banner(el)!.textContent).toContain(t("table.draft_save_failed"));
    expect(api.submitDraft).not.toHaveBeenCalled();
    api.saveDraft.mockImplementation(async (partyId, save) =>
      server.snapshot(server.save(partyId, save)),
    );
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(server.drafts[0]!.billId).toBe("wo-4");
  });

  it("ignores a late draft response from the bill left behind", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    let answer!: () => void;
    api.listDrafts.mockImplementationOnce(async (partyId) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.listDrafts(partyId);
    });

    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(tableOrder(el)!.draftStore).toBeNull();
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-4" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(tableOrder(el)!.draftStore).not.toBeNull();
    expect(rows(el)).toEqual(["Beer ×1"]);
    answer();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(banner(el)).toBeNull();
  });

  it("saves an edit made during the bill switch to the original bill", async () => {
    const { el } = await mountApp();
    const order = await openTable(el);
    await tap(el, "Beer");
    let answer!: () => void;
    api.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });

    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await tap(el, "Steak");
    answer();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(rows(el)).toEqual([]);
    expect(
      server.drafts.map((each) => [each.billId, each.lines.map((line) => line.menuItemId)]),
    ).toEqual([["wo-4", ["offer-beer", "offer-steak"]]]);
  });

  it("saves the draft on leaving the table, and sends nothing to the kitchen", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    expect(api.saveDraft).not.toHaveBeenCalled();

    await back(el);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(savedLines()).toEqual(["offer-beer ×1", "offer-steak ×1"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(api.submitGroups).not.toHaveBeenCalled();
    expect(tableOrder(el)).toBeNull();
  });

  it("shows Table 4 on the floor with an unsent-order mark once the save has landed", async () => {
    const { el } = await mountApp(lateSaveLiveFloor());
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");

    await back(el);
    await chooseRoom(el, "z1");
    await settle(el);

    expect(await unsentMark(el, "t4")).toBe("Not sent: Bill 1 · Your unsent order: 2 items");
    expect(await unsentMark(el, "t7")).toBeUndefined();
  });

  it("shows the mark when the Order tab is left for the floor, once the save has landed", async () => {
    const { el } = await mountApp({
      ...lateSaveLiveFloor(),
      getTill: vi.fn().mockResolvedValue(till()),
      smallScreen: true,
    });
    await openTable(el);
    await tap(el, "Flan");

    emit(shell(el), "screen-select", { screen: "floor" });
    await settle(el);

    expect(await unsentMark(el, "t4")).toBe("Not sent: Bill 1 · Your unsent order: 1 item");
  });

  it("reopens the person's unsent dishes on a second bill from the table's Not sent row", async () => {
    const { el } = await mountApp({
      ...lateSaveLiveFloor(),
      getPartyBills: floorPartyBills(undefined, () => ["wo-check"]),
    });
    const order = await openTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await tap(el, "Beer");
    await back(el);
    await chooseRoom(el, "z1");
    await settle(el);
    expect(server.drafts.map(({ billId, lines }) => [billId, lines.length])).toEqual([
      ["wo-check", 1],
    ]);

    floor(el)!
      .shadowRoot!.querySelector<HTMLElement>('[data-job-table="t4"][data-job="not-sent"] button')!
      .click();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("reopens the person's unsent dishes on a second bill when a late dish leads the table's row", async () => {
    const { el } = await mountApp({
      ...lateSaveLiveFloor({ timingBand: "overdue" }),
      getPartyBills: floorPartyBills(undefined, () => ["wo-check"]),
    });
    const order = await openTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await tap(el, "Beer");
    await back(el);
    await chooseRoom(el, "z1");
    await settle(el);
    const row = floor(el)!.shadowRoot!.querySelector<HTMLElement>('[data-job-table="t4"]')!;
    expect(row.dataset["job"]).toBe("overdue");
    expect(row.querySelector('.floor-job-marks wt-icon[name="floor-unsent"]')).not.toBeNull();

    row.querySelector<HTMLElement>("button.floor-job-open")!.click();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  /** A 1024 px till whose table 4 holds the signed-in person's Beer, unsent, on a second bill. */
  async function wideFloorWithUnsentSecondBill(placed: boolean, table4: Partial<TableState> = {}) {
    await page.viewport(1024, 768);
    const { el } = await mountApp({
      ...lateSaveLiveFloor({
        ...table4,
        today: {
          placement: placed
            ? { x: 1, y: 1, width: 2, height: 2, shape: "round", rotation: 0 }
            : null,
          seats: 4,
          fixed: false,
          takenOff: false,
          joinId: null,
          joinSeats: null,
          zoneRevision: 0,
        },
      }),
      listZones: vi.fn().mockResolvedValue([
        {
          id: "z1",
          name: "Comedor",
          displayOrder: 0,
          active: true,
          serviceMode: "table_tab",
          hasPlan: true,
        },
      ]),
      getPartyBills: floorPartyBills(undefined, () => ["wo-check"]),
    });
    const order = await openTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await tap(el, "Beer");
    await back(el);
    await chooseRoom(el, "z1");
    await settle(el);
    expect(floor(el)!.wideFloor).toBe(true);
    return el;
  }

  async function openFromDetailsSheet(el: TillApp): Promise<void> {
    await flush(el);
    const sheet = floor(el)!.shadowRoot!.querySelector("till-table-details-sheet")!;
    await sheet.updateComplete;
    sheet.shadowRoot!.querySelector<HTMLElement>("wt-button.table-menu-primary")!.click();
    await flush(el);
  }

  it("reopens the person's unsent dishes on a second bill from a Map tap on a 1024 px till", async () => {
    try {
      const el = await wideFloorWithUnsentSecondBill(true);

      emit(floor(el)!.shadowRoot!.querySelector("wt-floor-map")!, "wt-table-tap", {
        tableId: "t4",
      });
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-check");
      expect(rows(el)).toEqual(["Beer ×1"]);
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });

  it("reopens the person's unsent dishes on a second bill from a held table's Open the order on a 1024 px till", async () => {
    try {
      const el = await wideFloorWithUnsentSecondBill(true);

      emit(floor(el)!.shadowRoot!.querySelector("wt-floor-map")!, "wt-table-details", {
        tableId: "t4",
      });
      await openFromDetailsSheet(el);

      expect(tableOrder(el)!.orderId).toBe("wo-check");
      expect(rows(el)).toEqual(["Beer ×1"]);
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });

  it("reopens the person's unsent dishes on a second bill from a tray table's tap on a 1024 px till", async () => {
    try {
      const el = await wideFloorWithUnsentSecondBill(false);

      floor(el)!.shadowRoot!.querySelector<HTMLElement>('[data-tray-table="t4"]')!.click();
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-check");
      expect(rows(el)).toEqual(["Beer ×1"]);
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });

  it("reopens the person's unsent dishes on a second bill from a held tray table's Open the order on a 1024 px till", async () => {
    try {
      const el = await wideFloorWithUnsentSecondBill(false);

      floor(el)!
        .shadowRoot!.querySelector('[data-tray-table="t4"]')!
        .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true }));
      await openFromDetailsSheet(el);

      expect(tableOrder(el)!.orderId).toBe("wo-check");
      expect(rows(el)).toEqual(["Beer ×1"]);
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });

  const barItems = [{ lineId: "lager", quantity: "1.000" }];
  const readyAtBar: Partial<TableState> = {
    readyToServe: 1,
    signals: [
      {
        kind: "ready",
        byStation: [
          {
            stationId: "bar",
            stationName: "Bar",
            count: 1,
            oldestReadyAt: null,
            readyWarningAfterMinutes: 3,
            collection: {
              dishes: [{ name: "Lager", quantity: "1.000" }],
              items: barItems,
              stationItems: barItems,
            },
          },
        ],
      },
    ],
  };

  it.each(["tap", "hold"] as const)(
    "reopens the person's unsent dishes on a second bill from a %s on the table's To collect row on a 1024 px till",
    async (press) => {
      try {
        const el = await wideFloorWithUnsentSecondBill(true, readyAtBar);

        const row = floor(el)!.shadowRoot!.querySelector<HTMLElement>(
          '[data-job="ready"][data-job-table="t4"] button',
        )!;
        if (press === "tap") {
          row.click();
          await flush(el);
        } else {
          row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true }));
          await openFromDetailsSheet(el);
        }

        expect(tableOrder(el)!.orderId).toBe("wo-check");
        expect(rows(el)).toEqual(["Beer ×1"]);
      } finally {
        await page.viewport(...DEFAULT_FRAME);
      }
    },
  );

  it.each(["tap", "hold"] as const)(
    "reopens the person's unsent dishes on a second bill from a %s on the table's row on its station's To collect screen on a 1024 px till",
    async (press) => {
      try {
        const el = await wideFloorWithUnsentSecondBill(true, readyAtBar);
        await openAllZones(shell(el));
        await page.getByRole("button", { name: /^Bar Collect/ }).click();
        await flush(el);

        const row = floor(el)!.shadowRoot!.querySelector<HTMLElement>(
          '.station-collection [data-job="ready"][data-job-table="t4"] button',
        )!;
        if (press === "tap") {
          row.click();
          await flush(el);
        } else {
          row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true }));
          await openFromDetailsSheet(el);
        }

        expect(tableOrder(el)!.orderId).toBe("wo-check");
        expect(rows(el)).toEqual(["Beer ×1"]);
      } finally {
        await page.viewport(...DEFAULT_FRAME);
      }
    },
  );

  it("restores the draft from the server on coming back to the table", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await back(el);

    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    expect(api.listDrafts).toHaveBeenLastCalledWith("v1", expect.anything());
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("restores the draft after the till is reloaded", async () => {
    const first = await mountApp();
    await openTable(first.el);
    await tap(first.el, "Beer");
    await tap(first.el, "Flan");
    await back(first.el);
    cleanupWidgets();
    const saves = server.saveDraft.mock.calls.length;

    const { el } = await mountApp();
    await openTable(el);

    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(server.saveDraft.mock.calls.length).toBe(saves);
  });

  it("saves three taps on Beer as one line, Beer ×3, in one save once the taps stop", async () => {
    const { el } = await mountApp();
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await tap(el, "Beer");
    await tap(el, "Beer");
    expect(rows(el)).toEqual(["Beer ×3"]);

    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await flush(el);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(savedLines()).toEqual(["offer-beer ×3"]);
    await back(el);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  it("saves the draft before opening another table", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    await tap(el, "Steak");

    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    expect(server.drafts.map((each) => [each.partyId, each.lines.length])).toEqual([
      ["v1", 1],
      ["v7", 1],
    ]);
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("saves the draft when the Order tab is left for the floor", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      smallScreen: true,
    });
    await openTable(el);
    await tap(el, "Flan");

    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);

    expect(savedLines()).toEqual(["offer-flan ×1"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it.each(["counter", "floor"])("asks before leaving a staged line for %s", async (destination) => {
    const handheld = destination === "floor";
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      smallScreen: handheld,
    });
    const order = await openTable(el);
    await tap(el, "Beer");
    const store = draft(el);
    const picker = await openDraftLine(order, 0);
    await picker.shadowRoot!.querySelector<WtInput>('[data-test="line-note"]')!.updateComplete;
    const note = lineNoteBox(picker);
    await userEvent.fill(note, "No onions");
    await picker.updateComplete;
    const bar = shell(el) as import("./widgets/till-shell.js").TillShell;
    const leave = () => {
      if (handheld) orderBackButton(order).click();
      else emit(bar, "screen-select", { screen: "counter", counterFloor: true });
    };
    leave();
    await flush(el);
    const warning =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
        "wt-unsaved-changes",
      )!;
    await warning.updateComplete;
    expect(warning.open).toBe(true);
    expect(bar.activeScreen).not.toBe(destination);
    emit(warning, "wt-unsaved-choice", { decision: "keep" });
    await flush(el);
    expect(tableOrder(el)).toBe(order);
    expect(draft(el)).toBe(store);
    expect(note.value).toBe("No onions");
    expect(store.lines.map((line) => [line.product.name, line.quantity, line.note])).toEqual([
      ["Beer", "1", undefined],
    ]);
    leave();
    await flush(el);
    expect(warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "discard" });
    await waitForTableExit(el);
    await flush(el, 6);
    expect(bar.activeScreen).toBe(destination);
    expect(tableOrder(el)).toBeNull();
    expect(store.lines.map((line) => [line.product.name, line.quantity, line.note])).toEqual([
      ["Beer", "1", undefined],
    ]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("saves a line’s course override with the draft", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Flan");
    const order = tableOrder(el)!;
    order.draftStore!.setLineCourse(
      0,
      "mains",
      order.courses.find(({ id }) => id === "mains"),
    );
    await flush(el);
    await back(el);

    expect(server.drafts[0]!.lines.map((line) => line.courseId)).toEqual(["mains"]);
  });

  it("keeps unsent dishes on their original bill when a sent dish moves to a new bill", async () => {
    const { el } = await mountApp({
      getPartyBills: billsAfterSplit(),
      moveDishes: vi.fn().mockResolvedValue({ billId: "wo-check" }),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [
          {
            id: "line-1",
            groupId: null,
            lineNo: 1,
            productId: "product-offer-beer",
            quantity: "1.000",
            unitPriceGross: "5.00",
            servedAt: null,
            courseId: null,
            sentAt: null,
            firedAt: null,
            state: null,
            note: null,
            listId: null,
            menuItemId: null,
            parentProductId: null,
          },
        ],
        revision: 0,
      }),
    });
    const order = await openTable(el);
    await tap(el, "Beer");
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(browser(el)).not.toBeNull();
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-draft-action]")).not.toBeNull();
    expect(rows(el)).toEqual([]);
    expect(server.drafts.map((each) => [each.billId, each.lines[0]!.menuItemId])).toEqual([
      ["wo-4", "offer-beer"],
    ]);
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-4" });
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×1"]);
  });
});

describe("till-app: an order that moves to another party", () => {
  it("retains local edits without saving to the old party, then reads the relocated bill", async () => {
    const { el } = await mountApp({
      ...relocatedBillReads(),
      moveGuests: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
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
    await tap(el, "Beer");
    api.getTablesState.mockResolvedValue([
      table("t4", "4", party({ id: "v9", revision: 1, tableIds: ["t4", "t7"] })),
      table7,
    ]);

    emit(tableOrder(el)!, "move-guests", { toTableId: "t7" });
    await flush(el, 6);

    expect(server.drafts.map((each) => [each.partyId, each.lines.length])).toEqual([["v9", 1]]);
    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(api.listDrafts).toHaveBeenLastCalledWith("v9", expect.anything());
    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(retainedCandidate(el)).toMatchObject({ personId: "p1", partyId: "v1", billId: "wo-4" });
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(draft(el).editsLocked).toBe(true);
  });
});

describe("till-app: signing out with a draft", () => {
  it("shows the box-update bar instead of reloading while the draft's earlier save is still out", async () => {
    const answer = holdNextSave();
    const reload = vi.fn();
    const { el } = await mountApp();
    el.reload = reload;
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.logout).not.toHaveBeenCalled();
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]")).not.toBeNull();
    answer();
    await flush(el);
    expect(api.logout).toHaveBeenCalledOnce();
  });

  it("shows the box-update bar instead of reloading while a sent order still waits for the server after an idle sign-out", async () => {
    const activity = {
      configure: vi.fn(),
      noteInteraction: vi.fn(),
      reacquire: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const reload = vi.fn();
    const submitDraft = vi.fn(() => new Promise(() => {}));
    const { el } = await mountApp({ submitDraft }, activity as never);
    el.reload = reload;
    await openTable(el);
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(submitDraft).toHaveBeenCalledOnce();

    (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
    await flush(el, 6);
    expect(api.logout).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]")).not.toBeNull();
  });

  it("reloads only once the earlier save is answered, when Reload was pressed while it was out", async () => {
    const answer = holdNextSave();
    const reload = vi.fn();
    const { el } = await mountApp();
    el.reload = reload;
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    emit(tableOrder(el)!, "logout");
    await flush(el);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    await userEvent.click(
      el
        .shadowRoot!.querySelector("wt-banner[data-test=update-bar]")!
        .shadowRoot!.querySelector("wt-button")!
        .shadowRoot!.querySelector("button")!,
    );
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    answer();
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("ends the session without starting a save and retains its person's local candidate", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");

    emit(tableOrder(el)!, "logout");
    await flush(el);

    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(api.logout).toHaveBeenCalledOnce();
    expect(lock(el)).not.toBeNull();
    await signIn(el, "p2", "Sam");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(retainedCandidate(el)).toBeNull();
    expect(rows(el)).toEqual([]);
    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(rows(el)).toEqual([]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  it("never sends one person's queued save after another has signed in", async () => {
    let answer!: () => void;
    const { el } = await mountApp();
    await openTable(el);
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      const sentBy = server.personId;
      await new Promise<void>((resolve) => (answer = resolve));
      const now = server.personId;
      server.personId = sentBy;
      const saved = server.save(partyId, save);
      server.personId = now;
      return server.snapshot(saved);
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await tap(el, "Steak");
    expect(api.saveDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(server.drafts.map((each) => [each.ownerId, each.lines.length])).toEqual([["p1", 1]]);
    // Sam's session is live now: ending Ana's would end his.
    expect(api.logout).not.toHaveBeenCalled();
  });
});

describe("till-app: switching the device's profile with a table order open", () => {
  const profiles = {
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
      profileId: "pr-counter",
      approvedProfiles: [
        { id: "pr-counter", name: "Counter till" },
        { id: "pr-bar", name: "Bar till" },
      ],
    }),
  };
  const profileDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillProfileDialog>("till-profile-dialog");

  async function askToSwitch(el: TillApp): Promise<void> {
    emit(shell(el), "open-profile");
    await flush(el);
    emit(profileDialog(el)!, "profile-switch", { profileId: "pr-bar" });
    await flush(el, 6);
  }

  function switchStub() {
    return vi.fn().mockResolvedValue({
      activeProfileId: "pr-bar",
    });
  }

  it("sends no switch, and keeps the line, when the draft's last change cannot be saved", async () => {
    const switchDeviceProfile = switchStub();
    const { el } = await mountApp({
      ...profiles,
      switchDeviceProfile,
      saveDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await tap(el, "Beer");

    await askToSwitch(el);

    expect(switchDeviceProfile).not.toHaveBeenCalled();
    expect(profileDialog(el)!.notice).toBe("draft_unsaved");
    expect(rows(el)).toEqual([]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(draft(el).editsLocked).toBe(true);
  });

  it("saves a change still waiting to be saved before the switch is sent", async () => {
    const switchDeviceProfile = switchStub();
    const { el } = await mountApp({ ...profiles, switchDeviceProfile });
    await openTable(el);
    press(el, "Beer");

    await askToSwitch(el);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(switchDeviceProfile).toHaveBeenCalledOnce();
    expect(api.saveDraft.mock.invocationCallOrder[0]!).toBeLessThan(
      switchDeviceProfile.mock.invocationCallOrder[0]!,
    );
    expect(savedLines()).toHaveLength(1);
  });

  it("holds the dialog open over the screen until the order's draft is opened again, so no edit lands in the draft being replaced", async () => {
    let answerTill: (value: unknown) => void = () => {};
    const switchDeviceProfile = switchStub();
    const { el } = await mountApp({
      ...profiles,
      switchDeviceProfile,
      getTill: vi
        .fn()
        .mockResolvedValueOnce(till())
        .mockImplementationOnce(() => new Promise((resolve) => (answerTill = resolve))),
    });
    await openTable(el);

    await askToSwitch(el);

    expect(switchDeviceProfile).toHaveBeenCalledOnce();
    const dialog = profileDialog(el);
    expect(dialog).not.toBeNull();
    expect(dialog!.busy).toBe(true);
    const native = dialog!
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!;
    expect(native.matches(":modal")).toBe(true);

    answerTill(till());
    await flush(el, 6);

    expect(profileDialog(el)).toBeNull();
  });

  it("keeps the dialog open over the screen when Escape is pressed while the switch is out", async () => {
    let answerTill: (value: unknown) => void = () => {};
    const { el } = await mountApp({
      ...profiles,
      switchDeviceProfile: switchStub(),
      getTill: vi
        .fn()
        .mockResolvedValueOnce(till())
        .mockImplementationOnce(() => new Promise((resolve) => (answerTill = resolve))),
    });
    await openTable(el);
    await askToSwitch(el);
    const dialog = profileDialog(el)!;
    const native = dialog
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!;
    expect(native.matches(":modal")).toBe(true);

    await userEvent.keyboard("{Escape}");
    await flush(el);

    expect(dialog.busy).toBe(true);
    expect(native.matches(":modal")).toBe(true);

    answerTill(till());
    await flush(el, 6);

    expect(profileDialog(el)).toBeNull();
  });

  it("says the order's change was refused and replaced, not that it could not be saved, when the switch's save is refused", async () => {
    const switchDeviceProfile = switchStub();
    const { el } = await mountApp({
      ...profiles,
      switchDeviceProfile,
      saveDraft: vi.fn(server.saveDraft).mockRejectedValueOnce({
        code: "draft.out_of_date",
        status: 409,
      }),
    });
    await openTable(el);
    press(el, "Beer");

    await askToSwitch(el);

    expect(switchDeviceProfile).not.toHaveBeenCalled();
    expect(profileDialog(el)!.notice).toBe("draft_replaced");
    expect(rows(el)).toEqual([]);
  });

  describe("with another person holding the bill", () => {
    /** Alex's draft on Table 4, saved straight into the server from another till. */
    function alexHoldsTheBill(): void {
      const [signedIn, name] = [server.personId, server.personName];
      server.personId = "p-alex";
      server.personName = "Alex";
      server.save("v1", {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        lines: [
          {
            slot: 0,
            joinGroupId: null,
            afterGroupId: null,
            menuItemId: "offer-steak",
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
      server.personId = signedIn;
      server.personName = name;
    }

    it("switches when the person is only viewing the other person's draft, having nothing of their own to lose", async () => {
      const switchDeviceProfile = switchStub();
      alexHoldsTheBill();
      const { el } = await mountApp({ ...profiles, switchDeviceProfile });
      await openTable(el);

      await askToSwitch(el);

      expect(profileDialog(el)?.notice ?? null).toBeNull();
      expect(switchDeviceProfile).toHaveBeenCalledOnce();
      expect(api.saveDraft).not.toHaveBeenCalled();
      expect(profileDialog(el)).toBeNull();
    });

    it("sends no switch, and says so, when the person has an edit of their own waiting and the same refusal comes back", async () => {
      const switchDeviceProfile = switchStub();
      const { el } = await mountApp({
        ...profiles,
        switchDeviceProfile,
        saveDraft: vi.fn(server.saveDraft).mockRejectedValueOnce({
          code: "draft.taken_over",
          status: 409,
          ownerName: "Alex",
        }),
      });
      await openTable(el);
      press(el, "Beer");

      await askToSwitch(el);

      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(switchDeviceProfile).not.toHaveBeenCalled();
      expect(profileDialog(el)!.notice).toBe("draft_replaced");
      expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    });
  });

  it("refuses to switch while an order with no party holds lines, which are never saved", async () => {
    const switchDeviceProfile = switchStub();
    const unseated = table("t9", "9", null);
    const { el } = await mountApp({
      ...profiles,
      switchDeviceProfile,
      getTablesState: vi.fn().mockResolvedValue([table4, table7, unseated]),
    });
    await openTable(el, "t9");
    await tap(el, "Beer");
    expect(rows(el)).toEqual(["Beer ×1"]);

    await askToSwitch(el);

    expect(switchDeviceProfile).not.toHaveBeenCalled();
    expect(profileDialog(el)!.notice).toBe("order_open");
    expect(rows(el)).toEqual(["Beer ×1"]);
  });
});

describe("till-app: a save the server refuses", () => {
  it("shows the draft another device saved, says so, and does not save over it", async () => {
    const { el } = await mountApp();
    await openTable(el);
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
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
        },
      ],
    });
    await tap(el, "Beer");

    await back(el);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(savedLines()).toEqual(["offer-steak ×2"]);
    expect(banner(el)!.textContent).toContain(t("table.draft_changed_elsewhere"));
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(rows(el)).toEqual(["Steak ×2"]);
  });

  it("re-reads the drafts after a save refused as taken over, and says who took it and that the change was not saved", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn(server.saveDraft).mockRejectedValueOnce({
        code: "draft.taken_over",
        status: 409,
        ownerId: "p2",
        ownerName: "Sam",
      }),
    });
    await openTable(el);
    const reads = api.listDrafts.mock.calls.length;
    await tap(el, "Beer");

    await back(el);

    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(banner(el)!.textContent).toContain(
      "Sam has taken over this order. Your last change was not saved.",
    );
  });

  it("says a closed party in its own words", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "party.not_open", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await back(el);

    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
  });

  it("says a full disk in its own words", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await back(el);

    expect(banner(el)!.textContent).toContain(codeMessage("storage.disk_full"));
  });

  it.each(["en-GB", "es-ES"])(
    "says a save refused while the start's time is unconfirmed can't be recorded (%s)",
    async (locale) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till(), locale }),
        saveDraft: vi.fn().mockRejectedValue({ code: "clock.unconfirmed", status: 409 }),
      });
      expect(currentLocale()).toBe(locale);
      await openTable(el);
      await tap(el, "Beer");

      await back(el);

      expect(banner(el)!.textContent).toContain(codeMessage("clock.unconfirmed", locale));
      expect(banner(el)!.textContent).not.toContain(codeMessage("server.internal", locale));
    },
  );

  it("says nothing when the session had already ended", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "session.required", status: 401 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await back(el);

    expect(banner(el)).toBeNull();
  });
});
