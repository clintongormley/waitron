import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtStepSheet } from "@waitron/ui";
import { flush, mountApp, openPartyTable, tabLine } from "../test/party-app-fixture.js";
import { openSentDetails } from "../test/open-sent-row.js";
import type { AdjustmentReason } from "./api/payments-api.js";
import { codeMessage } from "./i18n/codes.js";
import { adjustmentStubs, cancellationStubs, cancelReason } from "./widgets/test-helpers.js";
import { row } from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import type { TillApp } from "./till-app.js";
import type { TillCancelSheet } from "./widgets/cancel-sheet.js";
import type { TillSentOrders } from "./widgets/sent-orders.js";

const fired = "2026-09-28T19:50:00.000Z";
const sentWine = {
  ...tabLine,
  stationId: "kitchen",
  sentAt: fired,
  firedAt: fired,
  state: "queued" as const,
};
const orders = {
  hasGroups: false,
  nextDisplayNumber: 1,
  retainedCourses: [],
  revision: 1,
  reminder: null,
  groups: [],
  ungrouped: [
    row("line-1", "Vino", "1.000", {
      kitchen: { stationId: "kitchen", movable: true, state: "queued", firedAt: fired },
    }),
  ],
};

async function tableWithSentWine(overrides: Record<string, unknown> = {}) {
  const { el } = await mountApp({
    getTabLines: vi.fn().mockResolvedValue({ lines: [sentWine], revision: 1 }),
    readCurrentOrders: vi.fn().mockResolvedValue(orders),
    ...cancellationStubs(),
    ...adjustmentStubs(),
    ...overrides,
  });
  await openPartyTable(el);
  await flush(el);
  return el;
}

const panelOf = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-table-order-screen")!
    .shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
const cancelSheet = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet");
const stepSheet = (el: TillApp) =>
  cancelSheet(el)!.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!;
const dishSheetOpen = (el: TillApp) =>
  panelOf(el)
    .shadowRoot!.querySelector("li[data-open] [data-sent-more]")
    ?.shadowRoot!.querySelector("[popover]")
    ?.matches(":popover-open") === true;

async function openCancelSheet(el: TillApp) {
  await openSentDetails(panelOf(el), "line-1");
  await flush(el);
  await userEvent.click(
    panelOf(el).shadowRoot!.querySelector<HTMLElement>("li[data-open] [data-sent-line-void]")!,
  );
  await expect.poll(() => cancelSheet(el)).not.toBeNull();
  await cancelSheet(el)!.updateComplete;
}
async function tapInSheet(el: TillApp, selector: string) {
  await cancelSheet(el)!.updateComplete;
  const control = cancelSheet(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
  expect(control, selector).not.toBeNull();
  await userEvent.click(control!);
  await flush(el);
}

afterEach(async () => {
  await page.viewport(1280, 900);
});

describe("a table's sent dish cancels in a step sheet", () => {
  it("opens from Cancel… in the dish's ⋮ sheet, named for the dish, and Back reopens the ⋮ sheet", async () => {
    await page.viewport(1280, 800);
    const el = await tableWithSentWine();
    await openSentDetails(panelOf(el), "line-1");
    await flush(el);
    await userEvent.click(
      panelOf(el).shadowRoot!.querySelector<HTMLElement>("li[data-open] [data-sent-line-void]")!,
    );
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await cancelSheet(el)!.updateComplete;
    expect(el.shadowRoot!.querySelector("till-cancel-item-dialog")).toBeNull();
    expect(cancelSheet(el)!.backLabel).toBe("Vino");
    expect(cancelSheet(el)!.anchor).toBe(
      panelOf(el).shadowRoot!.querySelector("li[data-open] [data-sent-more]"),
    );
    await expect.poll(() => dishSheetOpen(el)).toBe(false);

    await userEvent.click(stepSheet(el).shadowRoot!.querySelector<HTMLElement>("[part='back']")!);
    await flush(el);
    expect(cancelSheet(el)).toBeNull();
    await expect.poll(() => dishSheetOpen(el)).toBe(true);
    expect(
      panelOf(el).shadowRoot!.querySelector("li[data-open] [data-sent-line-void]"),
    ).not.toBeNull();
  });

  it("asks no started question after Cancel it instead…, and Back reopens the dish's ⋮ sheet", async () => {
    await page.viewport(1280, 800);
    const el = await tableWithSentWine();
    // What Cancel it instead… on the Change dish window's started step sends, the dish's row open.
    await openSentDetails(panelOf(el), "line-1");
    el.shadowRoot!.querySelector("till-table-order-screen")!.dispatchEvent(
      new CustomEvent("cancel-item", {
        detail: { lineId: "line-1", preparationStarted: true },
        bubbles: true,
        composed: true,
      }),
    );
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    const sheet = cancelSheet(el)!;
    await sheet.updateComplete;
    expect(sheet.preparationStarted).toBe(true);
    expect(sheet.shadowRoot!.querySelector("[data-started]")).toBeNull();
    expect(sheet.shadowRoot!.querySelector('[data-answer="table.sent_not_started"]')).toBeNull();
    expect(
      [...sheet.shadowRoot!.querySelectorAll("[data-answer]")].map((one) =>
        one.getAttribute("data-answer"),
      ),
    ).toEqual(["cancel.started_charge", "cancel.started_no_charge"]);

    await userEvent.click(stepSheet(el).shadowRoot!.querySelector<HTMLElement>("[part='back']")!);
    await flush(el);
    expect(cancelSheet(el)).toBeNull();
    await expect.poll(() => dishSheetOpen(el)).toBe(true);
  });

  it("closes on Escape, cancelling nothing", async () => {
    const el = await tableWithSentWine();
    await openSentDetails(panelOf(el), "line-1");
    await userEvent.click(
      panelOf(el).shadowRoot!.querySelector<HTMLElement>("li[data-open] [data-sent-line-void]")!,
    );
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await cancelSheet(el)!.updateComplete;
    await userEvent.keyboard("{Escape}");
    await flush(el);
    expect(cancelSheet(el)).toBeNull();
  });

  it.each(["before", "after"] as const)(
    "sends No reason tapped while the reasons load, the list arriving %s the refusal",
    async (order) => {
      let release!: (reasons: AdjustmentReason[]) => void;
      const listAdjustmentReasons = vi.fn(
        () => new Promise<AdjustmentReason[]>((resolve) => (release = resolve)),
      );
      let refuse!: (error: unknown) => void;
      const cancelItem = vi.fn<(...args: unknown[]) => Promise<unknown>>(
        () => new Promise((_resolve, reject) => (refuse = reject)),
      );
      const el = await tableWithSentWine({ listAdjustmentReasons, cancelItem });
      await openCancelSheet(el);
      await tapInSheet(el, '[data-answer="cancel.started_charge"]');
      await expect.poll(() => listAdjustmentReasons.mock.calls.length).toBe(1);
      await tapInSheet(el, "[data-no-reason]");

      await expect.poll(() => cancelItem.mock.calls.length).toBe(1);
      expect(cancelItem.mock.calls[0]![2]).toMatchObject({ outcome: "keep_charge" });
      expect(cancelItem.mock.calls[0]![2]).not.toHaveProperty("reasonId");
      if (order === "before") release([cancelReason]);
      refuse({ code: "server.internal" });
      await flush(el);
      if (order === "after") release([cancelReason]);
      await flush(el);
      await cancelSheet(el)!.updateComplete;
      expect(stepSheet(el).message).toBe(codeMessage("server.internal"));
      expect(stepSheet(el).busy).toBe(false);
      const sheet = cancelSheet(el)!.shadowRoot!;
      expect(sheet.querySelector("[data-reasons-retry]")!.hasAttribute("busy")).toBe(false);
      expect(sheet.querySelector("[data-no-reason]")!.hasAttribute("busy")).toBe(false);
    },
  );

  it("shows no amount once a changed read replaces the one the amounts were worked out against", async () => {
    const cancelItem = vi.fn().mockRejectedValue({ code: "tab.cancel_context_changed" });
    const read = cancellationStubs().getCancellation;
    let reads = 0;
    const getCancellation = vi.fn(async (...args: [unknown, string]) => {
      reads += 1;
      return { ...(await read(...args)), revision: 2 + reads, billRevision: reads };
    });
    const el = await tableWithSentWine({ cancelItem, getCancellation });
    await openCancelSheet(el);
    const amount = () =>
      cancelSheet(el)!
        .shadowRoot!.querySelector('[data-answer="cancel.started_no_charge"]')!
        .getAttribute("amount");
    expect(amount()).toMatch(/^−€\d/);

    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => stepSheet(el).message).toBe(codeMessage("tab.cancel_context_changed"));
    await cancelSheet(el)!.updateComplete;
    expect(amount()).toBe("");
  });
});
