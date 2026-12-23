import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import { moveSheetShown } from "./screens/draft-move.test-helpers.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { leaveCoordinatorFor, type WtCombobox } from "@waitron/ui";
import type { TillDeadEndsSection } from "./widgets/dead-ends-section.js";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { userEvent } from "vitest/browser";
import { panelBackButton, pickerCancel } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { DRAFT_SAVE_DELAY_MS } from "./state/draft-sync.js";
import { showView } from "./screens/till-table-order-screen.test-helpers.js";
import type { TillApi } from "./api/client.js";
import type { FreshDraftLineInput } from "./api/drafts-api.js";
import type { ZoneOffers } from "./api/menu-api.js";

import {
  unit,
  zoneOffers,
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
  floor,
  tableOrder,
  banner,
  browser,
  draft,
  rows,
  openTable,
  tap,
  toggle,
  act,
} from "../test/draft-app-fixture.js";

describe("till-app: a menu published while a table's draft is open (D9)", () => {
  const state = (versionId: string, soldOut: string[] = []) => ({
    service: {
      open: true,
      zoneOpen: true,
      periodName: null,
      periodOccurrenceKey: null,
      keepOpen: null,
      closedZoneName: null,
    },
    menus: [{ menuId: "lunch", versionId, orderable: true, endedPeriodName: null }],
    unavailable: { products: soldOut, optionLabels: [] },
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  async function poll(el: TillApp): Promise<void> {
    vi.advanceTimersByTime(15_000);
    await flush(el, 6);
  }

  /** Lets a debounced save go out and answer. */
  async function saved(el: TillApp): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);
  }

  const refresh = (el: TillApp) => el.shadowRoot!.querySelector("till-basket-refresh-dialog");
  const refreshText = (el: TillApp) => refresh(el)!.shadowRoot!.textContent!.replace(/\s+/g, " ");
  const versions = () =>
    server.drafts.flatMap((each) =>
      each.lines.map((line) => `${line.menuItemId} ${line.menuVersionId}`),
    );

  async function publish(el: TillApp, prices: Record<string, string> = {}): Promise<void> {
    api.listZoneOffers.mockResolvedValue(zoneOffers("v2", prices));
    api.menuState.mockResolvedValue(state("v2"));
    await poll(el);
  }

  async function answerRefresh(el: TillApp, button: "confirm" | "cancel"): Promise<void> {
    refresh(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-${button}]`)!.click();
    await flush(el);
  }

  it("shows a price the publish changed in the draft and waits; Confirm saves the lines under the new version", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);

    await publish(el, { Beer: "6.00" });

    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
    expect(refreshText(el)).not.toContain("Flan");
    expect(versions()).toEqual(["offer-beer v1", "offer-flan v1"]);
    await answerRefresh(el, "confirm");
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v2", "offer-flan v2"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it.each(["publication", "period change"])(
    "reviews the price when the main menu takes over a dish after a %s",
    async (change) => {
      const live = zoneOffers("v1");
      const lunch = live.menus[0]!;
      const beer = {
        ...live.offers[0]!,
        id: "evening-beer",
        menuId: "evening",
        menuName: "Evening",
        unitPrice: "8.00",
      };
      const evening = {
        ...lunch,
        id: "evening",
        name: "Evening",
        versionId: "v2",
        structure: {
          members: [{ kind: "product" as const, menuItemId: beer.id, productId: beer.productId }],
        },
      };
      const switching = change === "period change";
      const original = {
        ...live,
        menus: [lunch, { ...evening, isDefault: false }],
        offers: [...live.offers, beer],
      };
      const next = state("v1");
      next.menus.push({ ...next.menus[0]!, menuId: evening.id, versionId: evening.versionId });
      const before = switching
        ? original
        : {
            ...live,
            menus: [
              { ...lunch, isDefault: false },
              { ...evening, versionId: "old", structure: { members: [] } },
            ],
            defaultMenuId: evening.id,
          };
      const { el } = await mountApp({
        menuState: vi.fn().mockResolvedValue({
          ...next,
          menus: before.menus.map(({ id, versionId }) => ({
            ...next.menus[0]!,
            menuId: id,
            versionId,
          })),
        }),
        listZoneOffers: vi.fn().mockResolvedValue(before),
      });
      await openTable(el);
      emit(tableOrder(el)!, "menu-selected", { id: lunch.id });
      await flush(el);
      await tap(el, "Beer");
      await saved(el);

      const service = switching
        ? { ...live.service, periodName: "Evening", periodOccurrenceKey: "evening" }
        : live.service;
      api.listZoneOffers.mockResolvedValue({
        ...original,
        service,
        defaultMenuId: evening.id,
        menus: [{ ...lunch, isDefault: false }, evening],
      });
      api.menuState.mockResolvedValue({ ...next, service });
      await poll(el);

      expect(refresh(el)).not.toBeNull();
      expect(refreshText(el)).toContain("Beer €5.00 → €8.00");
      expect(versions()).toEqual(["offer-beer v1"]);
      await answerRefresh(el, "confirm");
      await saved(el);
      expect(versions()).toEqual(["evening-beer v2"]);
      expect(api.submitDraft).not.toHaveBeenCalled();
    },
  );

  it("takes the new version without asking, and saves it, when nothing in the draft changed", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);

    await publish(el, { Steak: "12.00" });
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v2"]);
  });

  it("keeps the draft as it was on Cancel, and a later poll does not ask again", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    await publish(el, { Beer: "6.00" });

    await answerRefresh(el, "cancel");
    await saved(el);
    await poll(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v1"]);
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("asks nothing while a send is out, and asks at the next poll once it has answered", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);
    let answer!: () => void;
    const take = server.submitDraft.getMockImplementation()!;
    server.submitDraft.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return take(...args);
    });
    await toggle(el, "Flan");
    await act(el, "fire-selected");

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    answer();
    await flush(el, 6);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(refresh(el)).toBeNull();

    await poll(el);
    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
  });

  it("asks nothing while a save is out, and asks at the next poll once it has answered", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    let answer!: () => void;
    const keep = server.saveDraft.getMockImplementation()!;
    server.saveDraft.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return keep(...args);
    });
    await tap(el, "Beer");
    await saved(el);

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    answer();
    await flush(el);
    await poll(el);

    expect(refreshText(el)).toContain("Beer €10.00 → €12.00");
  });

  it("asks nothing while Move to is open, and asks at the next poll once it is closed", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await userEvent.click(
      [...browser(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")].find(
        (button) => button.querySelector(".name")?.textContent === "Beer",
      )!,
    );
    await flush(el);
    await saved(el);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(refresh(el)).toBeNull();
    const screen = tableOrder(el)!.shadowRoot!;
    await toggle(el, "Beer");
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);
    pastEarlyPress();
    await userEvent.click(screen.querySelector<HTMLElement>("[data-draft-move]")!);
    await flush(el);
    expect(
      screen.querySelector<HTMLElement & { open: boolean }>("[data-draft-move-sheet]")!.open,
    ).toBe(true);

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    const dialog = screen.querySelector<HTMLElement>("[data-draft-move-sheet]")!;
    const closed = new Promise((resolve) =>
      dialog.addEventListener("wt-step-sheet-dismiss", resolve, { once: true }),
    );
    await moveSheetShown(screen);
    await userEvent.keyboard("{Escape}");
    await closed;
    await flush(el);
    await poll(el);

    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
  });

  it("offers no repricing of another editor's saved bill before or after cancelling takeover", async () => {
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
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    const screen = tableOrder(el)!.shadowRoot!;
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);
    screen.querySelector<HTMLElement>("[data-take-over]")!.click();
    await flush(el);

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    screen.querySelector<HTMLElement>("[data-take-over-cancel]")!.click();
    await flush(el);
    await poll(el);

    expect(refresh(el)).toBeNull();
    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  it("asks nothing while a dish's choices are open in the table's menu, and asks at the next poll once they are closed", async () => {
    const withChoices = (each: ZoneOffers): ZoneOffers => ({
      ...each,
      offers: each.offers.map((dish) =>
        dish.name !== "Steak"
          ? dish
          : {
              ...dish,
              offeredModifiers: [
                {
                  kind: "options" as const,
                  id: "list-cooked",
                  name: "Cooked",
                  customerName: null,
                  kitchenName: null,
                  defaultLabelId: null,
                  publishedDefaultLabelId: null,
                  labels: [
                    {
                      id: "rare",
                      name: "Rare",
                      customerName: null,
                      kitchenName: null,
                      available: true,
                    },
                  ],
                },
              ],
            },
      ),
    });
    const { el } = await mountApp({
      menuState: vi.fn().mockResolvedValue(state("v1")),
      listZoneOffers: vi.fn().mockResolvedValue(withChoices(zoneOffers("v1"))),
    });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    await tap(el, "Steak");
    const picker = () => browser(el)!.shadowRoot!.querySelector("till-modifier-picker");
    expect(picker()).not.toBeNull();

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    pickerCancel(picker()!).click();
    await flush(el);
    await poll(el);

    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
  });

  it("asks nothing while another card on the order's tab has a dialog open, and asks at the next poll once it is closed", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till(),
        capabilities: [...till().capabilities, "take-orders"],
      }),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table("t9", "9", null)]),
      menuState: vi.fn().mockResolvedValue(state("v1")),
    });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    floor(el)!.shadowRoot!.querySelector<HTMLElement>('[data-table="t9"]')!.click();
    await flush(el);
    const seat = floor(el)!.shadowRoot!.querySelector("till-seat-dialog");
    expect(seat).not.toBeNull();

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    panelBackButton(seat!.renderRoot.querySelector("wt-top-bar")!).click();
    await flush(el);
    await poll(el);

    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
  });

  it("asks nothing while a take-over is out, and asks at the next poll once it has answered", async () => {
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
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    let answer!: () => void;
    const take = server.takeOverDraft.getMockImplementation()!;
    server.takeOverDraft.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return take(...args);
    });
    const screen = tableOrder(el)!.shadowRoot!;
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);
    screen.querySelector<HTMLElement>("[data-take-over]")!.click();
    await flush(el);
    screen.querySelector<HTMLElement>("[data-take-over-confirm]")!.click();
    await flush(el, 6);

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    answer();
    await flush(el, 6);
    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(refresh(el)).toBeNull();

    await poll(el);
    expect(refreshText(el)).not.toContain("Beer");
    expect(refreshText(el)).toContain("Flan €5.00");
  });

  it("still asks at the next poll when the publish's own offers read was overtaken by another read", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    let answerPollRead!: (offers: ZoneOffers) => void;
    api.listZoneOffers.mockImplementationOnce(
      () => new Promise<ZoneOffers>((resolve) => (answerPollRead = resolve)),
    );
    api.menuState.mockResolvedValue(state("v2"));
    await poll(el);
    api.listZoneOffers.mockResolvedValue(zoneOffers("v2", { Beer: "6.00" }));
    api.submitDraft.mockRejectedValueOnce({
      code: "product.unavailable",
      status: 409,
      productId: "product-offer-flan",
    });
    await act(el, "fire-all");
    answerPollRead(zoneOffers("v2", { Beer: "6.00" }));
    await flush(el);

    await poll(el);

    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
  });

  /** Beer saved on Table 4 under v0, a version this till never read. */
  function savedUnderV0(): void {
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
          menuVersionId: "v0",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
  }

  it("asks nothing about a line saved under another version while the offers cannot be read again, and asks at the next poll", async () => {
    savedUnderV0();
    const { el } = await mountApp({
      menuState: vi.fn().mockResolvedValue(state("v1")),
      listZoneOffers: vi
        .fn()
        .mockResolvedValueOnce(zoneOffers("v1"))
        .mockRejectedValueOnce({ code: "server.internal", status: 500 })
        .mockResolvedValue(zoneOffers("v1")),
    });

    await openTable(el);
    expect(api.listZoneOffers).toHaveBeenCalledTimes(2);
    expect(refresh(el)).toBeNull();

    await poll(el);
    expect(api.listZoneOffers).toHaveBeenCalledTimes(3);
    expect(refreshText(el)).toContain("Beer €5.00");
  });

  it("reads the offers once when a poll comes while the read for a line saved under another version is out", async () => {
    savedUnderV0();
    let answer!: (offers: ZoneOffers) => void;
    const { el } = await mountApp({
      menuState: vi.fn().mockResolvedValue(state("v1")),
      listZoneOffers: vi
        .fn()
        .mockResolvedValueOnce(zoneOffers("v1"))
        .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve))),
    });
    await openTable(el);

    await poll(el);
    expect(api.listZoneOffers).toHaveBeenCalledTimes(2);
    answer(zoneOffers("v1"));
    await flush(el);

    expect(refreshText(el)).toContain("Beer €5.00");
  });

  it("does not ask again at the next poll about a price Send found changed and the person put aside", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    api.listZoneOffers.mockResolvedValue(zoneOffers("v2", { Beer: "6.00" }));
    api.submitDraft.mockRejectedValueOnce({
      code: "menu.version_changed",
      status: 409,
      menus: [{ menuId: "lunch", liveVersionId: "v2" }],
    });
    await act(el, "fire-all");
    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
    await answerRefresh(el, "cancel");
    api.menuState.mockResolvedValue(state("v2"));

    await poll(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v1"]);
  });

  it("says a send adding too many of one dish is refused in its own words, not the generic table error", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    api.submitDraft.mockRejectedValueOnce({ code: "tab.portions_too_many", status: 400 });

    await act(el, "fire-all");
    await flush(el);

    expect(banner(el)?.textContent).toContain(codeMessage("tab.portions_too_many"));
    expect(banner(el)?.textContent).not.toContain(t("table.error"));
  });

  it("says a saved draft adding too many of one dish is refused in its own words, not the generic table error", async () => {
    const { el } = await mountApp();
    await openTable(el);
    api.saveDraft.mockRejectedValueOnce({ code: "tab.portions_too_many", status: 400 });

    await tap(el, "Beer");
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 20));
    await flush(el, 6);

    expect(banner(el)?.textContent).toContain(codeMessage("tab.portions_too_many"));
    expect(banner(el)?.textContent).not.toContain(t("table.error"));
  });

  it("adopts nothing onto another line when the server's draft replaced the lines while it asked", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);
    await publish(el, { Beer: "6.00" });
    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      const answer = server.flagged(structuredClone(server.save(partyId, save)));
      answer.lines.reverse();
      return server.snapshot(answer);
    });
    draft(el).setLineQuantity(1, "2");
    await saved(el);
    expect(rows(el)).toEqual(["Flan ×2", "Beer ×1"]);

    await answerRefresh(el, "confirm");

    expect(rows(el)).toEqual(["Flan ×2", "Beer ×1"]);
    expect(draft(el).lines.map((line) => line.product.menuVersionId)).toEqual(["v1", "v1"]);
  });

  it("asks nothing, and keeps the draft as it was, when the new offers cannot be read", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    api.listZoneOffers.mockRejectedValue({ code: "server.internal", status: 500 });
    api.menuState.mockResolvedValue(state("v2"));

    await poll(el);
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v1"]);
  });

  it("does not ask again about a line put aside when a publish's offers cannot be read", async () => {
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
          menuVersionId: "v0",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await answerRefresh(el, "cancel");
    api.listZoneOffers.mockRejectedValue({ code: "server.internal", status: 500 });
    api.menuState.mockResolvedValue(state("v2"));

    await poll(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v0"]);
  });

  it("heads a line the publish took off the menu as staying unsent", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Flan");
    await saved(el);
    const v2 = zoneOffers("v2");
    api.listZoneOffers.mockResolvedValue({
      ...v2,
      offers: v2.offers.filter((each) => each.id !== "offer-flan"),
    });
    api.menuState.mockResolvedValue(state("v2"));

    await poll(el);

    expect(refreshText(el)).toContain(t("basket_refresh.blocked_send"));
    expect(refreshText(el)).toContain("Flan is no longer on this menu");
  });

  it("flags a line the publish took off the menu once its offers are read, even with the question put aside", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);
    const v2 = zoneOffers("v2");
    api.listZoneOffers.mockResolvedValue({
      ...v2,
      offers: v2.offers.filter((each) => each.id !== "offer-flan"),
    });
    api.menuState.mockResolvedValue(state("v2"));
    await poll(el);

    await answerRefresh(el, "cancel");

    expect(draft(el).lines.map((line) => line.blocked)).toEqual([undefined, "removed"]);
  });

  it("never re-prices another person's draft", async () => {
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
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);

    await publish(el, { Beer: "6.00" });
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(versions()).toEqual(["offer-beer v1"]);
  });
});

describe("till-app: a draft read from the server with a line on an earlier menu version", () => {
  async function saved(el: TillApp): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);
  }

  function savedAt(version: string, ...menuItemIds: string[]): void {
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: menuItemIds.map((menuItemId) => ({
        slot: 0,
        joinGroupId: null,
        afterGroupId: null,
        menuItemId,
        variantId: null,
        menuVersionId: version,
        options: [],
        extras: [],
        note: null,
        quantity: "1",
        courseId: null,
        noMerge: false,
      })),
    });
  }

  const refresh = (el: TillApp) => el.shadowRoot!.querySelector("till-basket-refresh-dialog");
  const changedLines = (el: TillApp) =>
    [...refresh(el)!.shadowRoot!.querySelectorAll("[data-changed] li")].map((line) =>
      line.textContent!.replace(/\s+/g, " ").trim(),
    );

  it("asks to confirm the line at its new price alone, and saves it under the live version on Confirm", async () => {
    savedAt("v1", "offer-beer");
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockResolvedValue(zoneOffers("v2", { Beer: "6.00" })),
    });

    await openTable(el);

    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(changedLines(el)).toEqual(["Beer €6.00"]);
    refresh(el)!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.click();
    await flush(el);
    await saved(el);
    expect(server.drafts[0]!.lines.map((line) => line.menuVersionId)).toEqual(["v2"]);
  });

  it("reads the offers again, and asks nothing, when a line names a version newer than the one this till read", async () => {
    savedAt("v2", "offer-beer");
    const { el } = await mountApp({
      listZoneOffers: vi
        .fn()
        .mockResolvedValueOnce(zoneOffers("v1"))
        .mockResolvedValue(zoneOffers("v2", { Beer: "6.00" })),
    });

    await openTable(el);
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(server.drafts[0]!.lines.map((line) => line.menuVersionId)).toEqual(["v2"]);
    expect(
      draft(el).lines.map((line) => [
        line.product.menuVersionId,
        line.product.unitPrice,
        line.earlierPriceUnknown,
      ]),
    ).toEqual([["v2", "6.00", undefined]]);
  });

  it("asks nothing, and saves nothing, when every line is on the live version", async () => {
    savedAt("v1", "offer-beer");
    const { el } = await mountApp();

    await openTable(el);
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  it("asks again at Send, rather than sending, when the question was put aside", async () => {
    savedAt("v1", "offer-beer");
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockResolvedValue(zoneOffers("v2")),
      submitDraft: vi.fn(server.submitDraft).mockRejectedValueOnce({
        code: "menu.version_changed",
        status: 409,
        menus: [{ menuId: "lunch", liveVersionId: "v2" }],
      }),
    });
    await openTable(el);
    refresh(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!.click();
    await flush(el);

    await act(el, "fire-all");

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(changedLines(el)).toEqual(["Beer €5.00"]);
    expect(rows(el)).toEqual(["Beer ×1"]);
  });
});

describe("till-app: a draft line that cannot be sold now", () => {
  const state = (soldOut: string[]) => ({
    service: {
      open: true,
      zoneOpen: true,
      periodName: null,
      periodOccurrenceKey: null,
      keepOpen: null,
      closedZoneName: null,
    },
    menus: [{ menuId: "lunch", versionId: "v1", orderable: true, endedPeriodName: null }],
    unavailable: { products: soldOut, optionLabels: [] },
  });

  async function saved(el: TillApp): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);
  }

  const screen = (el: TillApp) => tableOrder(el)!.shadowRoot!;
  const flagText = (el: TillApp) =>
    [...screen(el).querySelectorAll("till-basket")]
      .flatMap((basket) => [
        ...basket.shadowRoot!.querySelectorAll("[data-draft-row] .row-name .not-offered"),
      ])
      .map((marker) => marker.textContent!.trim());
  const sentNames = (call = 0) =>
    server
      .sentGroups(api.submitDraft.mock.calls[call]![2])
      .flatMap((group) => group.lines.map((line) => line.menuItemId));

  it("shows the server refusal on the line and the foot's Send leaves it out, sending the rest", async () => {
    server.unavailable.add("offer-flan");
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);

    expect(flagText(el)).toEqual([t("basket.blocked.server")]);
    expect(screen(el).querySelector('[data-flag-remove="1"]')).not.toBeNull();
    await act(el, "send-all");

    expect(sentNames()).toEqual(["offer-beer"]);
    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(server.drafts[0]!.lines.map((line) => line.menuItemId)).toEqual(["offer-flan"]);
  });

  it("shows a line the till's own poll flags, and selected Fire leaves it out", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const { el } = await mountApp({
        menuState: vi.fn().mockResolvedValue(state(["product-offer-flan"])),
      });
      await openTable(el);
      await tap(el, "Beer");
      await tap(el, "Flan");
      vi.advanceTimersByTime(15_000);
      await flush(el, 6);

      expect(flagText(el)).toEqual([t("basket.blocked.unavailable")]);
      expect(screen(el).querySelector('[data-flag-remove="1"]')).not.toBeNull();
      await act(el, "fire-all");

      expect(sentNames()).toEqual(["offer-beer"]);
      expect(rows(el)).toEqual(["Flan ×1"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("flags a line of a draft read from the server that the table's offers say is sold out", async () => {
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: ["offer-beer", "offer-flan"].map((menuItemId) => ({
        slot: 0,
        joinGroupId: null,
        afterGroupId: null,
        menuItemId,
        variantId: null,
        menuVersionId: "v1",
        options: [],
        extras: [],
        note: null,
        quantity: "1",
        courseId: null,
        noMerge: false,
      })),
    });
    const offers = zoneOffers("v1");
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockResolvedValue({
        ...offers,
        offers: offers.offers.map((each) =>
          each.id === "offer-flan" ? { ...each, available: false } : each,
        ),
      }),
    });

    await openTable(el);

    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(flagText(el)).toEqual([t("basket.blocked.unavailable")]);
  });

  describe("a draft line with an extra, read from the server", () => {
    function savedBeerWithLemon(): void {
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
            extras: [{ listId: "beer-extras", picks: [{ productId: "p-lemon", quantity: 1 }] }],
            note: null,
            quantity: "1",
            courseId: null,
            noMerge: false,
          },
        ],
      });
    }

    /** Beer offers a lemon extra, and is sold in a measure when `measured`. */
    function beerWithLemon(measured: boolean): ZoneOffers {
      const offers = zoneOffers("v1");
      return {
        ...offers,
        offers: offers.offers.map((each) =>
          each.id !== "offer-beer"
            ? each
            : {
                ...each,
                unit: measured ? { ...unit, measure: true as const } : unit,
                offeredModifiers: [
                  {
                    kind: "extras" as const,
                    id: "beer-extras",
                    name: "Extras",
                    customerName: null,
                    kitchenName: null,
                    minPicks: 0,
                    maxPicks: null,
                    items: [
                      {
                        portion: "1",
                        unit,
                        presentation: {
                          name: "Lemon",
                          customerName: null,
                          kitchenName: null,
                          variantName: null,
                          variantCustomerName: null,
                          variantKitchenName: null,
                        },
                        productId: "p-lemon",
                        name: "Lemon",
                        customerName: null,
                        kitchenName: null,
                        price: "0.50",
                        maxQuantity: 1,
                        preselected: false,
                        addAllergens: null,
                        suitableFor: [],
                        image: null,
                        available: true,
                      },
                    ],
                  },
                ],
              },
        ),
      };
    }

    it("is flagged, and not sent, once its dish is sold in a measure", async () => {
      savedBeerWithLemon();
      const { el } = await mountApp({
        listZoneOffers: vi.fn().mockResolvedValue(beerWithLemon(true)),
      });

      await openTable(el);

      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(flagText(el)).toEqual([t("basket.blocked.extra")]);
      await act(el, "send-all");
      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(flagText(el)).toEqual([t("basket.blocked.extra")]);
      expect(api.submitDraft).not.toHaveBeenCalled();
    });

    it("is not flagged while its dish is not sold in a measure", async () => {
      savedBeerWithLemon();
      const { el } = await mountApp({
        listZoneOffers: vi.fn().mockResolvedValue(beerWithLemon(false)),
      });

      await openTable(el);

      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(flagText(el)).toEqual([]);
    });
  });

  describe("a line whose dish is now sold only as an extra", () => {
    const onlyFlanAsExtra = (): ZoneOffers => {
      const offers = zoneOffers("v1");
      return {
        ...offers,
        offers: offers.offers.map((each) =>
          each.id === "offer-flan" ? { ...each, ordering: "not_sold_separately" as const } : each,
        ),
      };
    };

    function savedBeerAndFlan(): void {
      server.save("v1", {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        lines: ["offer-beer", "offer-flan"].map((menuItemId) => ({
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId,
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        })),
      });
    }

    it("is shown flagged in words for why, and Remove takes it out and saves that", async () => {
      savedBeerAndFlan();
      const { el } = await mountApp({
        listZoneOffers: vi.fn().mockResolvedValue(onlyFlanAsExtra()),
      });
      await openTable(el);

      expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
      expect(flagText(el)).toEqual([t("basket.blocked.not_sold_separately")]);

      screen(el).querySelector<HTMLElement>('[data-flag-remove="1"]')!.click();
      await saved(el);

      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(server.drafts[0]!.lines.map((line) => line.menuItemId)).toEqual(["offer-beer"]);
    });

    it("keeps its flag when a later poll finds nothing sold out", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      try {
        savedBeerAndFlan();
        server.unavailable.add("offer-flan");
        const { el } = await mountApp({
          listZoneOffers: vi.fn().mockResolvedValue(onlyFlanAsExtra()),
          menuState: vi.fn().mockResolvedValue(state([])),
        });
        await openTable(el);
        vi.advanceTimersByTime(15_000);
        await flush(el, 6);

        expect(flagText(el)).toEqual([t("basket.blocked.not_sold_separately")]);
        await act(el, "send-all");
        expect(sentNames()).toEqual(["offer-beer"]);
        expect(rows(el)).toEqual(["Flan ×1"]);
        expect(flagText(el)).toEqual([t("basket.blocked.not_sold_separately")]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("says a save refused for it in the refusal's own words", async () => {
      const { el } = await mountApp({
        saveDraft: vi
          .fn()
          .mockRejectedValue({ code: "product.not_sold_separately", status: 409, productId: "x" }),
      });
      await openTable(el);
      await tap(el, "Beer");
      await saved(el);

      expect(banner(el)!.textContent).toContain(codeMessage("product.not_sold_separately"));
    });

    it("reads the table's offers again after such a refused save, and flags the line", async () => {
      const { el } = await mountApp({
        saveDraft: vi
          .fn(server.saveDraft)
          .mockRejectedValueOnce({ code: "product.not_sold_separately", status: 409 }),
      });
      await openTable(el);
      api.listZoneOffers.mockResolvedValue(onlyFlanAsExtra());
      await tap(el, "Flan");
      await saved(el);

      expect(flagText(el)).toEqual([t("basket.blocked.not_sold_separately")]);
    });
  });

  it("takes a flagged line out on Remove, and saves that", async () => {
    server.unavailable.add("offer-flan");
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);

    screen(el).querySelector<HTMLElement>('[data-flag-remove="1"]')!.click();
    await saved(el);

    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(server.drafts[0]!.lines.map((line) => line.menuItemId)).toEqual(["offer-beer"]);
  });

  it("keeps a flagged line on Keep, still flagged and not sent, and sends it once it can be sold again", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const { el } = await mountApp({
        menuState: vi.fn().mockResolvedValue(state(["product-offer-flan"])),
      });
      await openTable(el);
      await tap(el, "Beer");
      await tap(el, "Flan");
      vi.advanceTimersByTime(15_000);
      await flush(el, 6);
      screen(el).querySelector<HTMLElement>('[data-flag-keep="1"]')!.click();
      await flush(el);
      await act(el, "fire-all");
      expect(sentNames(0)).toEqual(["offer-beer"]);
      expect(flagText(el)).toEqual([t("basket.blocked.unavailable")]);

      api.menuState.mockResolvedValue(state([]));
      vi.advanceTimersByTime(15_000);
      await flush(el, 6);
      expect(flagText(el)).toEqual([]);
      await act(el, "fire-all");

      expect(sentNames(1)).toEqual(["offer-flan"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a flag only the server gave once a later poll finds the dish can be sold", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      server.unavailable.add("offer-flan");
      const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state([])) });
      await openTable(el);
      await tap(el, "Flan");
      await saved(el);
      expect(flagText(el)).toEqual([t("basket.blocked.server")]);

      server.unavailable.clear();
      vi.advanceTimersByTime(15_000);
      await flush(el, 6);

      expect(flagText(el)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("flags the line again, and sends nothing, when a poll dropped the server's flag and the send is then refused as sold out", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      server.unavailable.add("offer-flan");
      const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state([])) });
      await openTable(el);
      await tap(el, "Beer");
      await tap(el, "Flan");
      await saved(el);
      vi.advanceTimersByTime(15_000);
      await flush(el, 6);
      expect(flagText(el)).toEqual([]);
      const offers = zoneOffers("v1");
      api.listZoneOffers.mockResolvedValue({
        ...offers,
        offers: offers.offers.map((each) =>
          each.id === "offer-flan" ? { ...each, available: false } : each,
        ),
      });
      api.submitDraft.mockRejectedValueOnce({
        code: "product.unavailable",
        status: 409,
        productId: "product-offer-flan",
      });

      await act(el, "fire-all");

      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
      expect(server.drafts[0]!.lines.map((line) => line.menuItemId)).toEqual([
        "offer-beer",
        "offer-flan",
      ]);
      expect(flagText(el)).toEqual([t("basket.blocked.unavailable")]);
      expect(screen(el).querySelector('[data-flag-remove="0"]')).toBeNull();
      expect(screen(el).querySelector('[data-flag-remove="1"]')).not.toBeNull();
      expect(screen(el).querySelector('[data-flag-keep="1"]')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends nothing, and says why, when every line is flagged", async () => {
    server.unavailable.add("offer-flan");
    server.unavailable.add("offer-beer");
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);

    expect(flagText(el)).toEqual([t("basket.blocked.server"), t("basket.blocked.server")]);
    expect(
      screen(el).querySelector<HTMLElement & { disabled: boolean }>(
        '[data-draft-action="send-all"]',
      )!.disabled,
    ).toBe(true);
    await act(el, "send-all");
    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(screen(el).querySelector("[data-draft-preview]")).toBeNull();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  describe("a line kept while its menu was off the zone", () => {
    const menuOff = (): ZoneOffers => ({
      ...zoneOffers("v1"),
      menus: [],
      offers: [],
      defaultMenuId: null,
    });
    const at = (versionId: string) => ({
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
    const refresh = (el: TillApp) => el.shadowRoot!.querySelector("till-basket-refresh-dialog");

    function savedBeer(over: Partial<FreshDraftLineInput> = {}): void {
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
            ...over,
          },
        ],
      });
    }

    async function answerRefresh(el: TillApp, button: "confirm" | "cancel"): Promise<void> {
      refresh(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-${button}]`)!.click();
      await flush(el);
    }

    /** Opens Table 4 while the zone offers no menu; the question that raises is still open. */
    async function openWithMenuOff(): Promise<TillApp> {
      const { el } = await mountApp({ listZoneOffers: vi.fn().mockResolvedValue(menuOff()) });
      await openTable(el);
      expect(draft(el).lines.map((line) => line.notOffered)).toEqual([true]);
      expect(refresh(el)).not.toBeNull();
      return el;
    }

    async function poll(el: TillApp, offers: ZoneOffers, version: string): Promise<void> {
      api.listZoneOffers.mockResolvedValue(offers);
      api.menuState.mockResolvedValue(at(version));
      vi.advanceTimersByTime(15_000);
      await flush(el, 8);
    }

    /** Opens Table 4 while the zone offers no menu, puts that question aside, and then lets a poll
     * find `back` offered. */
    async function menuComesBack(back: ZoneOffers, version: string): Promise<TillApp> {
      const el = await openWithMenuOff();
      await answerRefresh(el, "cancel");
      await poll(el, back, version);
      expect(tableOrder(el)!.products.map((product) => product.name)).toContain("Beer");
      return el;
    }

    const changedLines = (el: TillApp) =>
      [...refresh(el)!.shadowRoot!.querySelectorAll("[data-changed] li")].map((line) =>
        line.textContent!.replace(/\s+/g, " ").trim(),
      );

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    });
    it("names it and sends it as saved, asking nothing, when the menu is back under the version it was saved at", async () => {
      savedBeer({ quantity: "2", note: "no ice", courseId: "mains" });
      const el = await menuComesBack(zoneOffers("v1"), "v1");

      expect(rows(el)).toEqual(["Beer ×2"]);
      expect(flagText(el)).toEqual([]);
      expect(refresh(el)).toBeNull();
      await act(el, "fire-all");

      expect(
        server.sentGroups(api.submitDraft.mock.calls[0]![2]).flatMap((group) => group.lines),
      ).toEqual([
        {
          menuItemId: "offer-beer",
          quantity: "2",
          menuVersionId: "v1",
          note: "no ice",
          courseId: "mains",
        },
      ]);
    });

    it("asks its price when the menu is back under a newer version, and sends it under that version once confirmed", async () => {
      savedBeer();
      const el = await menuComesBack(zoneOffers("v2", { Beer: "6.00" }), "v2");

      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(changedLines(el)).toEqual(["Beer €6.00"]);
      await answerRefresh(el, "confirm");
      await saved(el);
      await act(el, "fire-all");

      expect(sentNames()).toEqual(["offer-beer"]);
      expect(server.sentGroups(api.submitDraft.mock.calls[0]![2])[0]!.lines[0]!.menuVersionId).toBe(
        "v2",
      );
    });

    it("asks its price at the next poll when the menu came back under a newer version while the question raised at opening was still open", async () => {
      savedBeer();
      const el = await openWithMenuOff();
      await poll(el, zoneOffers("v2", { Beer: "6.00" }), "v2");
      expect(rows(el)).toEqual(["Beer ×1"]);

      await answerRefresh(el, "cancel");
      await poll(el, zoneOffers("v2", { Beer: "6.00" }), "v2");

      expect(changedLines(el)).toEqual(["Beer €6.00"]);
    });

    it("stays flagged, and is not sent, when an extra it was saved with is no longer offered with the dish", async () => {
      savedBeer({
        extras: [{ listId: "toppings", picks: [{ productId: "p-olives", quantity: 1 }] }],
      });
      const el = await menuComesBack(zoneOffers("v1"), "v1");

      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(flagText(el)).toEqual([t("basket.blocked.extra")]);
      await toggle(el, "Beer");
      expect(
        screen(el).querySelector<HTMLElement & { disabled: boolean }>(
          '[data-draft-action="fire-selected"]',
        )!.disabled,
      ).toBe(true);
      await act(el, "fire-selected");
      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(flagText(el)).toEqual([t("basket.blocked.extra")]);
      expect(api.submitDraft).not.toHaveBeenCalled();
    });
  });
});

describe("line-edit unsaved station choice", () => {
  async function opening(sessionActivity?: TillApp["sessionActivity"]) {
    const updateOrderLine = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } });
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Beer",
          quantity: "2",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const mounted = await mountApp({ updateOrderLine, askSaleDeadEnds }, sessionActivity);
    const { el } = mounted;
    const order = await openTable(el);
    const change = () =>
      emit(order, "change-line", {
        lineNo: 1,
        lineName: "Beer",
        patch: { quantity: "2" },
        revision: 0,
        saleLine: { menuItemId: "offer-beer", quantity: "2" },
      });
    change();
    await flush(el);
    const dialog =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>("[data-edit-dead-ends]")!;
    const section = dialog.querySelector<TillDeadEndsSection>("till-dead-ends-section")!;
    const choose = async (value = "kitchen") => {
      await section.updateComplete;
      const field = section.shadowRoot!.querySelector<WtCombobox>("wt-combobox")!;
      await chooseOption(field, value);
      await flush(el);
      return field;
    };
    const cancel = () => dialog.querySelector<HTMLElement>("[data-edit-dead-ends-cancel]")!.click();
    return { ...mounted, dialog, section, choose, cancel, change, updateOrderLine };
  }
  function unload() {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }
  async function question(el: TillApp) {
    await flush(el);
    const q =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
        "wt-unsaved-changes",
      )!;
    await q.updateComplete;
    return q;
  }
  for (const route of ["Escape"]) {
    it(`${route} retains station choice until explicit discard without retrying`, async () => {
      const { el, dialog, section, choose, updateOrderLine } = await opening();
      const field = await choose();
      field.focus();
      await userEvent.keyboard("{Escape}");
      const q = await question(el);
      expect(q.open).toBe(true);
      expect(dialog.shadowRoot!.querySelector("dialog")!.open).toBe(true);
      expect(section.choices.get("0")).toBe("kitchen");
      expect(updateOrderLine).toHaveBeenCalledTimes(1);
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
      await expect.poll(() => q.open).toBe(false);
      expect(section.choices.get("0")).toBe("kitchen");
      expect(unload()).toBe(true);
      await userEvent.keyboard("{Escape}");
      await question(el);
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await expect.poll(() => el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
      expect(updateOrderLine).toHaveBeenCalledTimes(1);
      expect(unload()).toBe(false);
    });
  }
  it("untouched and reverted choices close directly without retrying", async () => {
    const { el, choose, cancel, updateOrderLine } = await opening();
    await choose();
    expect(unload()).toBe(true);
    await choose("");
    expect(unload()).toBe(false);
    cancel();
    await expect.poll(() => el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
    expect((await question(el)).open).toBe(false);
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it("untouched choice closes directly", async () => {
    const { el, cancel, updateOrderLine } = await opening();
    expect(unload()).toBe(false);
    cancel();
    await expect.poll(() => el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
    expect((await question(el)).open).toBe(false);
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it.each(["own", "other"])(
    "keeps the original line-edit observation after %s bill metadata changes",
    async (which) => {
      const { el, dialog, choose, updateOrderLine } = await opening();
      const { billId, editorVersion, draftId, draftRevision } = server.edit("wo-4");
      const original = { billId, editorVersion, draftId, draftRevision };
      const refreshed = await server.listDrafts("v1");
      const target = which === "own" ? "wo-4" : "wo-7";
      api.listDrafts.mockResolvedValue({
        ...refreshed,
        billEdits: refreshed.billEdits.map((edit) =>
          edit.billId === target ? { ...edit, editorVersion: edit.editorVersion + 2 } : edit,
        ),
      });
      window.dispatchEvent(new Event("focus"));
      await flush(el, 6);
      await choose();
      dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!.click();
      await flush(el, 6);
      if (which === "own") {
        expect(updateOrderLine).toHaveBeenCalledOnce();
        expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
      } else {
        expect(updateOrderLine).toHaveBeenCalledTimes(2);
        expect(updateOrderLine).toHaveBeenLastCalledWith(
          "wo-4",
          1,
          { quantity: "2", makeAt: "kitchen" },
          0,
          original,
          undefined,
        );
      }
      expect(api.saveDraft).not.toHaveBeenCalled();
      expect(api.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  it("retires the selected routing retry when its API is replaced", async () => {
    const { el, dialog, choose, updateOrderLine } = await opening();
    await choose();
    const retry = dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!;
    el.api = { ...api } as unknown as TillApi;
    await flush(el, 6);
    retry.click();
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
  });

  it("Confirm accepts the existing exact retry and invalidates pending discard", async () => {
    const { el, dialog, choose, updateOrderLine } = await opening();
    await choose();
    void dialog.requestClose("escape");
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!.click();
    await flush(el);
    expect(q.open).toBe(false);
    expect(unload()).toBe(false);
    expect(updateOrderLine).toHaveBeenCalledTimes(2);
    expect(updateOrderLine).toHaveBeenLastCalledWith(
      "wo-4",
      1,
      { quantity: "2", makeAt: "kitchen" },
      0,
      tableOrder(el)!.billEdit,
      undefined,
    );
    oldDiscard.click();
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledTimes(2);
  });
  it("a child close report cannot clear the selected station", async () => {
    const { el, dialog, section, choose, updateOrderLine } = await opening();
    await choose();
    section.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBe(dialog);
    expect(section.choices.get("0")).toBe("kitchen");
    expect(unload()).toBe(true);
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it("disconnect invalidates a pending answer and unregisters unload", async () => {
    const { el, dialog, choose, updateOrderLine } = await opening();
    await choose();
    void dialog.requestClose("escape");
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    el.remove();
    await expect.poll(() => q.open).toBe(false);
    expect(unload()).toBe(false);
    oldDiscard.click();
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it("ancestor leave includes the choice but Keep does not run the continuation", async () => {
    const { el, section, choose, updateOrderLine } = await opening();
    await choose();
    const proceed = vi.fn();
    const result = leaveCoordinatorFor(el)!.request({
      scopes: [el],
      reason: "navigation",
      proceed,
    });
    const q = await question(el);
    expect(q.open).toBe(true);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    expect(await result).toBe("kept");
    expect(proceed).not.toHaveBeenCalled();
    expect(section.choices.get("0")).toBe("kitchen");
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it("replacement entry rejects departed choices, close reports and Confirm", async () => {
    const { el, dialog, section, choose, change, updateOrderLine } = await opening();
    await choose();
    void dialog.requestClose("escape");
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    const oldCancel = dialog.querySelector<HTMLElement>("[data-edit-dead-ends-cancel]")!;
    const oldConfirm = dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!;
    updateOrderLine.mockRejectedValueOnce({ code: "station.no_replacement" });
    change();
    await flush(el);
    const replacement =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>("[data-edit-dead-ends]")!;
    expect(replacement).not.toBe(dialog);
    expect(q.open).toBe(false);
    expect(unload()).toBe(false);
    oldDiscard.click();
    oldCancel.click();
    oldConfirm.click();
    section.dispatchEvent(
      new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }),
    );
    dialog.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBe(replacement);
    expect(
      replacement.querySelector<TillDeadEndsSection>("till-dead-ends-section")!.choices.size,
    ).toBe(0);
    expect(updateOrderLine).toHaveBeenCalledTimes(2);
    expect(unload()).toBe(false);
  });
  it("reconnect retires the choice when history restores a route outside its order", async () => {
    const { el, host, dialog, section, choose, updateOrderLine } = await opening();
    await choose();
    const oldConfirm = dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!;
    el.remove();
    expect(unload()).toBe(false);
    history.replaceState(null, "", "/app/tabs/floor");
    host.append(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
    expect(unload()).toBe(false);
    section.dispatchEvent(
      new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }),
    );
    oldConfirm.click();
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it("operator lock cancels the warning and immediately discards only the local station choice", async () => {
    const activity = {
      configure: vi.fn(),
      noteInteraction: vi.fn(),
      reacquire: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const { el, dialog, choose, updateOrderLine } = await opening(activity as never);
    await choose();
    void dialog.requestClose("escape");
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    const config = activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void };
    config.onIdle();
    await flush(el);
    expect(q.open).toBe(false);
    expect(lock(el)).not.toBeNull();
    expect(unload()).toBe(false);
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
    oldDiscard.click();
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
    expect(api.logout).toHaveBeenCalledOnce();
  });
});

// The split response carries a party revision; the new draft references arrive on the following read.
