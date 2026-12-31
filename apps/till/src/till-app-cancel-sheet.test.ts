import { deferred } from "../test/clock-app.js";
import { stalledBox } from "../test/stalled-read.js";
import { sheetRefusal } from "./widgets/test-helpers.js";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { PendingDiscountView } from "@waitron/shared";
import type { WtStepSheet } from "@waitron/ui";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { scrollersOf } from "@waitron/ui/src/components/step-sheet-measure.js";
import {
  api,
  banner,
  checkBill,
  emit,
  flush,
  mountApp,
  openPartyTable,
  saleResult,
  shell,
  tabBill,
  tabLine,
} from "../test/party-app-fixture.js";
import { openSentDetails, sentFacts } from "../test/open-sent-row.js";
import type { CancellationRead } from "./api/line-cancel-types.js";
import type { AdjustmentReason } from "./api/payments-api.js";
import { codeMessage } from "./i18n/codes.js";
import { t } from "./i18n/t.js";
import type { CancelItemDetail } from "./screens/item-cancellation.js";
import {
  adjustmentStubs,
  cancellationStubs,
  cancelReason,
  expectSlidesAway,
  pageAt,
  resetPage,
} from "./widgets/test-helpers.js";
import { row } from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import type { TillApp } from "./till-app.js";
import type { TillCancelSheet } from "./widgets/cancel-sheet.js";
import type { TillSentOrders } from "./widgets/sent-orders.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import {
  approvalIn,
  chooseApprover,
  expectApprovalStepFollowsTheScreen,
  shownRefusal,
  typeApproverPin,
} from "./widgets/approval-step.test-helpers.js";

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
  el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet:not([inert])");
const stepSheet = (el: TillApp) =>
  cancelSheet(el)!.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!;
const orderColumn = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-table-order-screen")!
    .shadowRoot!.querySelector("[data-draft-pane]")!;
const expectLeftOfLine = async (el: TillApp, step: string, panel: Element) => {
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const box = panel.getBoundingClientRect();
  const line = orderColumn(el).getBoundingClientRect().left;
  expect(box.width, step).toBeGreaterThan(0);
  expect(box.right, `${step}: ${JSON.stringify({ box, line })}`).toBeLessThanOrEqual(line);
};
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
/** The cancel read of a row, one kitchen component for each portion it names, its bill's state
 * from `billStatus` when given. */
function portionReads(billStatus?: () => "open" | "settled") {
  const read = cancellationStubs().getCancellation;
  return async (target: unknown, lineId: string, options?: { lineIds?: string[] }) => {
    const one = await read(target, lineId);
    return {
      ...one,
      context: {
        ...one.context,
        ...(billStatus === undefined ? {} : { billStatus: billStatus() }),
        components: (options?.lineIds ?? [lineId]).map((id, i) => ({
          ...one.context.components[0]!,
          id: `kitchen-${i + 1}`,
          lineId: id,
        })),
      },
    };
  };
}
/** What a screen's `cancel-item` event sends, from the table order screen. */
function emitCancelItem(el: TillApp, detail: CancelItemDetail) {
  el.shadowRoot!.querySelector("till-table-order-screen")!.dispatchEvent(
    new CustomEvent("cancel-item", { detail, bubbles: true, composed: true }),
  );
}
async function tapInSheet(el: TillApp, selector: string) {
  await cancelSheet(el)!.updateComplete;
  const control = cancelSheet(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
  expect(control, selector).not.toBeNull();
  pastEarlyPress();
  await userEvent.click(control!);
  await flush(el);
}

usePressClock();
it.each(["comp", "void"] as const)(
  "holds the dish for %s and ignores a dismissed reply",
  async (action) => {
    const discount = action === "comp";
    const failed = deferred<never>();
    const late = deferred<unknown>();
    const read = vi.fn().mockReturnValueOnce(failed.promise).mockReturnValueOnce(late.promise);
    const el = await tableWithSentWine({
      [discount ? "listAdjustmentReasons" : "getCancellation"]: read,
    });
    await openSentDetails(panelOf(el), "line-1");
    const button = () =>
      panelOf(el).shadowRoot!.querySelector<HTMLButtonElement>(
        `li[data-open] [data-sent-line-${action}]`,
      )!;
    await userEvent.click(button());
    await flush(el);
    expect(dishSheetOpen(el)).toBe(true);
    expect(button().getAttribute("aria-busy")).toBe("true");
    expect(button().querySelector("wt-menu-row")!.busy).toBe(true);
    button().click();
    expect(read).toHaveBeenCalledOnce();
    failed.reject(new TypeError("offline"));
    await flush(el);
    expect(button().closest("wt-row-actions")!.textContent).toContain(
      discount ? t("adjust.reasons_error") : codeMessage("server.internal"),
    );
    expect(banner(el)).toBeNull();
    expect(button().hasAttribute("aria-busy")).toBe(false);
    await userEvent.click(button());
    expect(read).toHaveBeenCalledTimes(2);
    button().closest("wt-row-actions")!.hide();
    await expect.poll(() => dishSheetOpen(el)).toBe(false);
    late.resolve(
      discount ? [cancelReason] : await cancellationStubs().getCancellation("v1", "line-1"),
    );
    await flush(el);
    expect(cancelSheet(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-discount-sheet:not([inert])")).toBeNull();
  },
);

it("lets Cancel retry while the dismissed read is still pending", async () => {
  const late = deferred<unknown>();
  const read = vi
    .fn()
    .mockReturnValueOnce(late.promise)
    .mockImplementation(cancellationStubs().getCancellation);
  const el = await tableWithSentWine({ getCancellation: read });
  async function pressCancel() {
    await openSentDetails(panelOf(el), "line-1");
    const button = panelOf(el).shadowRoot!.querySelector<HTMLElement>(
      "li[data-open] [data-sent-line-void]",
    )!;
    await userEvent.click(button);
    return button.closest("wt-row-actions")!;
  }
  const sheet = await pressCancel();
  expect(read).toHaveBeenCalledOnce();
  sheet.hide();
  await expect.poll(() => dishSheetOpen(el)).toBe(false);
  await pressCancel();
  expect(read).toHaveBeenCalledTimes(2);
  await expect.poll(() => cancelSheet(el)).not.toBeNull();
  late.reject(new TypeError("offline"));
  await flush(el);
  expect(banner(el)).toBeNull();
});

afterEach(async () => {
  await page.viewport(1280, 900);
});

describe("a table's sent dish cancels in a step sheet", () => {
  it("opens from Cancel dish in the dish's ⋮ sheet, named for the dish, and Back reopens the ⋮ sheet", async () => {
    await page.viewport(1280, 800);
    const el = await tableWithSentWine();
    await openSentDetails(panelOf(el), "line-1");
    await flush(el);
    const facts = sentFacts(panelOf(el));
    expect(facts.getAttribute("heading")).toBe("Vino");
    expect(facts.querySelector("wt-stepper")!.value).toBe(1);
    await userEvent.click(
      panelOf(el).shadowRoot!.querySelector<HTMLElement>("li[data-open] [data-sent-line-void]")!,
    );
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await cancelSheet(el)!.updateComplete;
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

  it("comes back under the order column when the window narrows from 1280 × 800 to 390 × 844", async () => {
    await page.viewport(1280, 800);
    const el = await tableWithSentWine();
    await openCancelSheet(el);
    const inset = () =>
      cancelSheet(el)!.style.getPropertyValue("--wt-row-actions-sheet-inline-inset").trim();
    const orderLeft = Math.round(orderColumn(el).getBoundingClientRect().left);
    expect(orderLeft).toBeGreaterThan(0);
    expect(inset()).toMatch(new RegExp(`^${orderLeft}(\\.\\d+)?px 0px$`));

    await page.viewport(390, 844);
    await expect.poll(inset).toBe("0px 0px");
  });

  it("cancels the whole remaining measure after a charged cancellation", async () => {
    const getCancellation = async (target: unknown, lineId: string) => {
      const read = await cancellationStubs().getCancellation(target, lineId);
      Object.assign(read.context.components[0]!, {
        quantity: "250.000",
        kitchenQuantity: "250.000",
        cancelledQuantity: "50.000",
      });
      return read;
    };
    const cancelItem = vi.fn().mockResolvedValue({ revision: 2 });
    const el = await tableWithSentWine({
      getCancellation,
      cancelItem,
      getTabLines: vi.fn().mockResolvedValue({
        lines: [
          { ...sentWine, quantity: "250.000", countsWholePortions: false, unitName: { en: "ml" } },
        ],
        revision: 1,
      }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        ...orders,
        ungrouped: [{ ...orders.ungrouped[0], quantity: "250.000", countsWholePortions: false }],
      }),
    });
    await openCancelSheet(el);
    const root = cancelSheet(el)!.shadowRoot!;
    expect(root.querySelector("wt-count-row")).toBeNull();
    expect(root.querySelector("[data-whole-quantity]")?.textContent).toContain("200 ml");
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect
      .poll(() => cancelItem.mock.calls[0]?.[2])
      .toMatchObject({ quantity: "200.000", outcome: "keep_charge" });
  });

  it("asks no started question after Cancel dish, and Back reopens the dish's ⋮ sheet", async () => {
    await page.viewport(1280, 800);
    const el = await tableWithSentWine();
    // What Cancel dish on the Change dish window's started step sends, the dish's row open.
    await openSentDetails(panelOf(el), "line-1");
    emitCancelItem(el, { lineId: "line-1", preparationStarted: true });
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

  it("keeps a tall step above the order's Pay and Send at 1280 × 800", async () => {
    await page.viewport(1280, 800);
    const reasons = ["Entry error", "Sold out", "Guest changed", "Not served", "Other"].map(
      (name, i) => ({ ...cancelReason, id: `reason-${i}`, name }),
    );
    const el = await tableWithSentWine({
      listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
    });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await expect
      .poll(() => cancelSheet(el)!.shadowRoot!.querySelectorAll("[data-reason]").length)
      .toBe(5);
    const foot = el
      .shadowRoot!.querySelector("till-table-order-screen")!
      .shadowRoot!.querySelector("[data-order-foot-bar]")!;
    const panel = stepSheet(el).shadowRoot!.querySelector(".sheet")!;
    // From the reasons arriving to their placement a frame later, and after it.
    for (let frame = 0; frame < 4; frame += 1) {
      expect(panel.getBoundingClientRect().bottom, `frame ${frame}`).toBeLessThanOrEqual(
        foot.getBoundingClientRect().top,
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });

  it.each([800, 560])("keeps every Cancel step off the dish's row at 1280 × %i", async (height) => {
    await page.viewport(1280, height);
    const reasons = ["Entry error", "Sold out", "Guest changed", "Not served", "Other"].map(
      (name, i) => ({ ...cancelReason, id: `reason-${i}`, name }),
    );
    const el = await tableWithSentWine({
      listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
    });
    const foot = el
      .shadowRoot!.querySelector("till-table-order-screen")!
      .shadowRoot!.querySelector("[data-order-foot-bar]")!;
    const dishRow = () => panelOf(el).shadowRoot!.querySelector("li[data-open]")!;
    const expectOffRow = async (step: string, panel: Element) => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const box = panel.getBoundingClientRect();
      const row = dishRow().getBoundingClientRect();
      const off = box.bottom <= row.top || box.top >= row.bottom || box.right <= row.left;
      expect(off, `${step}: ${JSON.stringify({ box, row })}`).toBe(true);
      expect(box.bottom, step).toBeLessThanOrEqual(foot.getBoundingClientRect().top);
    };
    await openSentDetails(panelOf(el), "line-1");
    await userEvent.click(
      panelOf(el).shadowRoot!.querySelector<HTMLElement>("li[data-open] [data-sent-line-void]")!,
    );
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await cancelSheet(el)!.updateComplete;
    const panel = stepSheet(el).shadowRoot!.querySelector(".sheet")!;
    await expectOffRow("answers", panel);
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await expect
      .poll(() => cancelSheet(el)!.shadowRoot!.querySelectorAll("[data-reason]").length)
      .toBe(5);
    await expectOffRow("why", panel);
  });

  it("ends every Cancel step left of the order column's dividing line at 1280 × 800", async () => {
    await page.viewport(1280, 800);
    const reasons = ["Entry error", "Sold out", "Guest changed", "Not served", "Other"].map(
      (name, i) => ({ ...cancelReason, id: `reason-${i}`, name }),
    );
    const el = await tableWithSentWine({
      listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
    });
    await openSentDetails(panelOf(el), "line-1");
    await userEvent.click(
      panelOf(el).shadowRoot!.querySelector<HTMLElement>("li[data-open] [data-sent-line-void]")!,
    );
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await cancelSheet(el)!.updateComplete;
    const panel = stepSheet(el).shadowRoot!.querySelector(".sheet")!;
    await expectLeftOfLine(el, "answers", panel);
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await expect
      .poll(() => cancelSheet(el)!.shadowRoot!.querySelectorAll("[data-reason]").length)
      .toBe(5);
    await expectLeftOfLine(el, "why", panel);
  });

  // line-3 is a middle row, line-9 a low row whose every step would also fit above it.
  it.each(["line-3", "line-9"])(
    "opens every Cancel step of %s to its left, at one left edge, at 1280 × 800",
    async (opened) => {
      await page.viewport(1280, 800);
      const reasons = ["Entry error", "Sold out", "Guest changed", "Not served", "Other"].map(
        (name, i) => ({ ...cancelReason, id: `reason-${i}`, name }),
      );
      const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `line-${n}`);
      const el = await tableWithSentWine({
        getTabLines: vi.fn().mockResolvedValue({
          lines: ids.map((id, i) => ({ ...sentWine, id, lineNo: i + 1 })),
          revision: 1,
        }),
        readCurrentOrders: vi.fn().mockResolvedValue({
          ...orders,
          ungrouped: ids.map((id, i) =>
            row(id, "Vino", "1.000", {
              lineNo: i + 1,
              kitchen: { stationId: "kitchen", movable: true, state: "queued", firedAt: fired },
            }),
          ),
        }),
        listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
      });
      const foot = el
        .shadowRoot!.querySelector("till-table-order-screen")!
        .shadowRoot!.querySelector("[data-order-foot-bar]")!;
      const lefts: number[] = [];
      const expectLeft = async (step: string, panel: Element) => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const box = panel.getBoundingClientRect();
        const dish = panelOf(el)
          .shadowRoot!.querySelector("li[data-open]")!
          .getBoundingClientRect();
        expect(box.right, `${step}: ${JSON.stringify({ box, dish })}`).toBeLessThanOrEqual(
          dish.left,
        );
        expect(box.bottom, step).toBeLessThanOrEqual(foot.getBoundingClientRect().top);
        lefts.push(box.left);
      };
      await openSentDetails(panelOf(el), opened);
      await userEvent.click(
        panelOf(el).shadowRoot!.querySelector<HTMLElement>("li[data-open] [data-sent-line-void]")!,
      );
      await expect.poll(() => cancelSheet(el)).not.toBeNull();
      await cancelSheet(el)!.updateComplete;
      const panel = stepSheet(el).shadowRoot!.querySelector(".sheet")!;
      await expectLeft("answers", panel);
      await tapInSheet(el, '[data-answer="cancel.started_charge"]');
      await expect
        .poll(() => cancelSheet(el)!.shadowRoot!.querySelectorAll("[data-reason]").length)
        .toBe(5);
      await expectLeft("why", panel);
      expect(new Set(lefts).size, JSON.stringify(lefts)).toBe(1);
    },
  );

  // line-1 sits high in the order, line-9 low; twelve reasons make Why? taller than the room left.
  it.each(["line-1", "line-9"])(
    "keeps %s whole above every Cancel step on a 390 × 844 phone, the rows scrolling inside it",
    async (opened) => {
      await page.viewport(390, 844);
      const reasons = [
        "Entry error",
        "Sold out",
        "Guest changed",
        "Not served",
        "Too slow",
        "Wrong table",
        "Spilt",
        "Cold",
        "Duplicate",
        "Allergy",
        "Late",
        "Other",
      ].map((name, i) => ({ ...cancelReason, id: `reason-${i}`, name }));
      const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `line-${n}`);
      const el = await tableWithSentWine({
        getTabLines: vi.fn().mockResolvedValue({
          lines: ids.map((id, i) => ({ ...sentWine, id, lineNo: i + 1 })),
          revision: 1,
        }),
        readCurrentOrders: vi.fn().mockResolvedValue({
          ...orders,
          ungrouped: ids.map((id, i) =>
            row(id, "Vino", "1.000", {
              lineNo: i + 1,
              kitchen: { stationId: "kitchen", movable: true, state: "queued", firedAt: fired },
            }),
          ),
        }),
        listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
      });
      const expectRowAbove = async (step: string, panel: Element) => {
        const seen = async () => {
          await Promise.all(panel.getAnimations().map((animation) => animation.finished));
          const box = panel.getBoundingClientRect();
          const dish = panelOf(el)
            .shadowRoot!.querySelector("li[data-open]")!
            .getBoundingClientRect();
          return { box, dish };
        };
        await expect
          .poll(async () => {
            const { box, dish } = await seen();
            return dish.bottom <= box.top;
          })
          .toBe(true)
          .catch(async (error) => {
            throw new Error(`${step}: ${JSON.stringify(await seen())}`, { cause: error });
          });
        const { box, dish } = await seen();
        expect(dish.top, step).toBeGreaterThanOrEqual(0);
        expect(Math.round(box.bottom), step).toBe(844);
      };
      await openSentDetails(panelOf(el), opened);
      await userEvent.click(
        panelOf(el).shadowRoot!.querySelector<HTMLElement>("li[data-open] [data-sent-line-void]")!,
      );
      await expect.poll(() => cancelSheet(el)).not.toBeNull();
      await cancelSheet(el)!.updateComplete;
      const panel = stepSheet(el).shadowRoot!.querySelector(".sheet")!;
      await expectRowAbove("answers", panel);
      await tapInSheet(el, '[data-answer="cancel.started_charge"]');
      await expect
        .poll(() => cancelSheet(el)!.shadowRoot!.querySelectorAll("[data-reason]").length)
        .toBe(12);
      await expectRowAbove("why", panel);
      const rows = stepSheet(el).shadowRoot!.querySelector<HTMLElement>(".rows")!;
      expect(rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
    },
  );

  it("opens Cancel where it first opened again after an earlier sheet on the dish moved up for Why?", async () => {
    await page.viewport(1280, 600);
    const reasons = ["Entry error", "Sold out", "Guest changed", "Not served", "Other"].map(
      (name, i) => ({ ...cancelReason, id: `reason-${i}`, name }),
    );
    const el = await tableWithSentWine({
      listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
    });
    const top = () =>
      stepSheet(el).shadowRoot!.querySelector(".sheet")!.getBoundingClientRect().top;
    const rowTop = () =>
      panelOf(el)
        .shadowRoot!.querySelector("li[data-open] [data-row-clear]")!
        .getBoundingClientRect().top;
    await openCancelSheet(el);
    await expect.poll(() => top() - rowTop()).toBeCloseTo(0, 0);
    const first = top();
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await expect
      .poll(() => cancelSheet(el)!.shadowRoot!.querySelectorAll("[data-reason]").length)
      .toBe(5);
    await expect.poll(top).toBeLessThan(first);
    await userEvent.click(stepSheet(el).shadowRoot!.querySelector<HTMLElement>("[part='back']")!);
    await expect
      .poll(() => cancelSheet(el)!.shadowRoot!.querySelector("[data-answer]"))
      .not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => cancelSheet(el)).toBeNull();

    await openCancelSheet(el);
    await expect.poll(top).toBeCloseTo(first, 0);
  });

  it("fits the dish sheet inside the order column and over the bottom of the order", async () => {
    await page.viewport(1280, 800);
    const el = await tableWithSentWine();
    const sheet = await openSentDetails(panelOf(el), "line-1");
    const bounds = sheet
      .shadowRoot!.querySelector("wt-step-sheet")!
      .shadowRoot!.querySelector(".sheet")!
      .getBoundingClientRect();
    const column = orderColumn(el).getBoundingClientRect();
    expect(bounds.left).toBeCloseTo(column.left, 0);
    expect(bounds.right).toBeCloseTo(column.right, 0);
    const bar = shell(el).shadowRoot!.querySelector("[data-floor-bar]")!.getBoundingClientRect();
    expect(bounds.bottom).toBeCloseTo(bar.bottom, 0);
    expect(bar.bottom).toBeCloseTo(innerHeight, 0);
  });

  it.each(["bill", "cancellation"] as const)(
    "after a cancel the box no longer finds, asks and says nothing more once staff open table 7 before the %s read answers",
    async (held) => {
      const read = cancellationStubs().getCancellation;
      let refused = false;
      let release: (() => void) | undefined;
      const answer = async <T>(name: typeof held, value: T): Promise<T> => {
        if (refused && name === held && release === undefined)
          await new Promise<void>((resolve) => (release = resolve));
        return value;
      };
      const getCancellation = vi.fn(async (...args: [unknown, string]) => {
        const one: CancellationRead = await read(...args);
        if (!refused) return one;
        const components = one.context.components.map((component) => ({
          ...component,
          cancelledQuantity: component.quantity,
        }));
        return answer("cancellation", {
          ...one,
          saleId: "sale-1",
          context: { ...one.context, billStatus: "settled" as const, components },
        });
      });
      const getRefundableTenders = vi.fn();
      const el = await tableWithSentWine({
        getCancellation,
        getRefundableTenders,
        getTabLines: vi.fn(() => answer("bill", { lines: [sentWine], revision: 1 })),
        cancelItem: vi.fn(async () => {
          refused = true;
          throw { code: "tab.line_not_found" };
        }),
      });
      await openCancelSheet(el);
      await tapInSheet(el, '[data-answer="cancel.started_charge"]');
      await tapInSheet(el, "[data-no-reason]");
      await expect.poll(() => release).toBeTypeOf("function");
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
        tableId: "t7",
        seated: true,
      });
      await flush(el);
      release!();
      await flush(el, 8);
      expect(getCancellation).toHaveBeenCalledTimes(held === "bill" ? 1 : 2);
      expect(getRefundableTenders).not.toHaveBeenCalled();
      expect(cancelSheet(el)).toBeNull();
      expect(banner(el)).toBeNull();
    },
  );

  it("asks the box to print the receipt when a cancel answered after staff left the table closed the bill", async () => {
    let answer!: (value: unknown) => void;
    const cancelItem = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const el = await tableWithSentWine({ cancelItem });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => cancelItem.mock.calls.length).toBe(1);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
    answer({ revision: 2, invoice: saleResult });
    await flush(el);
    expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", {
      ifOwed: true,
      signal: expect.any(AbortSignal),
    });
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
  });

  it("closes on the box's answer, then slides away", async () => {
    const el = await tableWithSentWine();
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    const sheet = cancelSheet(el)!;
    const step = stepSheet(el);
    el.style.setProperty("--wt-duration-move", "9s");
    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => step.open).toBe(false);
    await expectSlidesAway(sheet);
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
      expect(sheetRefusal(stepSheet(el))).toBe(codeMessage("server.internal"));
      expect(stepSheet(el).busy).toBe(false);
      const sheet = cancelSheet(el)!.shadowRoot!;
      expect(sheet.querySelector("[data-reasons-retry]")!.hasAttribute("busy")).toBe(false);
      expect(sheet.querySelector("[data-no-reason]")!.hasAttribute("busy")).toBe(false);
    },
  );

  it("keeps choices unpriced after a changed read", async () => {
    let changed = false;
    const cancelItem = vi.fn(async () => {
      changed = true;
      throw { code: "tab.cancel_context_changed" };
    });
    const getTabLines = vi.fn(async () => ({
      lines: [{ ...sentWine, unitPriceGross: changed ? "24.00" : "30.00" }],
      revision: changed ? 2 : 1,
    }));
    const read = cancellationStubs().getCancellation;
    let reads = 0;
    const getCancellation = vi.fn(async (...args: [unknown, string]) => {
      reads += 1;
      return { ...(await read(...args)), revision: 2 + reads, billRevision: reads };
    });
    const getPartyBills = vi.fn(async () => [{ ...tabBill, revision: changed ? 2 : 1 }, checkBill]);
    const el = await tableWithSentWine({ cancelItem, getCancellation, getTabLines, getPartyBills });
    await openCancelSheet(el);
    const amount = () =>
      cancelSheet(el)!
        .shadowRoot!.querySelector('[data-answer="cancel.started_no_charge"]')!
        .getAttribute("amount");
    expect(amount()).toBeNull();

    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect
      .poll(() => sheetRefusal(stepSheet(el)))
      .toBe(codeMessage("tab.cancel_context_changed"));
    await cancelSheet(el)!.updateComplete;
    expect(cancelSheet(el)!.consent!.billRevision).toBe(2);
    expect(amount()).toBeNull();
  });

  it("shows no prices under a whole-bill percentage", async () => {
    const tenPercent: PendingDiscountView = {
      id: "d-10",
      lines: [],
      target: { kind: "bill" },
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
      takes: "3.00",
      holds: "yes",
      origin: "given",
      reasonName: "Regular",
    };
    const read = cancellationStubs().getCancellation;
    const el = await tableWithSentWine({
      getCancellation: vi.fn(async (...args: [unknown, string]) => ({
        ...(await read(...args)),
        billRevision: 1,
      })),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([{ ...tabBill, revision: 1, discounts: [tenPercent] }, checkBill]),
    });
    await openCancelSheet(el);
    expect(
      cancelSheet(el)!
        .shadowRoot!.querySelector('[data-answer="cancel.started_no_charge"]')!
        .getAttribute("amount"),
    ).toBeNull();
  });

  it("shows no amount on opening while the bill's summary is not held", async () => {
    const el = await tableWithSentWine({
      getPartyBills: vi.fn(async () => {
        throw { code: "server.internal" };
      }),
    });
    await openCancelSheet(el);
    const answer = cancelSheet(el)!.shadowRoot!.querySelector(
      '[data-answer="cancel.started_no_charge"]',
    )!;
    expect(answer.getAttribute("amount")).toBeNull();
  });

  it("shows no amount on opening while the bill's summary held is older than its lines", async () => {
    const el = await tableWithSentWine({
      getTabLines: vi.fn().mockResolvedValue({ lines: [sentWine], revision: 2 }),
      getPartyBills: vi.fn().mockResolvedValue([{ ...tabBill, revision: 1 }, checkBill]),
    });
    await openCancelSheet(el);
    const answer = cancelSheet(el)!.shadowRoot!.querySelector(
      '[data-answer="cancel.started_no_charge"]',
    )!;
    expect(answer.getAttribute("amount")).toBeNull();
  });

  it("shows no amount on opening when the cancel reads a later revision than the bill's lines and summary", async () => {
    const read = cancellationStubs().getCancellation;
    const el = await tableWithSentWine({
      getPartyBills: vi.fn().mockResolvedValue([{ ...tabBill, revision: 1 }, checkBill]),
      getCancellation: vi.fn(async (...args: [unknown, string]) => ({
        ...(await read(...args)),
        billRevision: 2,
      })),
    });
    await openCancelSheet(el);
    const answer = cancelSheet(el)!.shadowRoot!.querySelector(
      '[data-answer="cancel.started_no_charge"]',
    )!;
    expect(answer.getAttribute("amount")).toBeNull();
  });

  it("opens no sheet, saying the dish changed, when the dish's cancel read finds it on another bill", async () => {
    const read = cancellationStubs().getCancellation;
    const getCancellation = vi.fn(async (...args: [unknown, string]) => ({
      ...(await read(...args)),
      billId: "wo-check",
    }));
    const el = await tableWithSentWine({ getCancellation });
    await openSentDetails(panelOf(el), "line-1");
    await flush(el);
    await userEvent.click(
      panelOf(el).shadowRoot!.querySelector<HTMLElement>("li[data-open] [data-sent-line-void]")!,
    );
    await expect.poll(() => getCancellation.mock.calls.length).toBe(1);
    await flush(el);
    expect(cancelSheet(el)).toBeNull();
    expect(
      panelOf(el).shadowRoot!.querySelector("li[data-open] [role=alert]")?.textContent,
    ).toContain(codeMessage("tab.cancel_context_changed"));
    expect(banner(el)).toBeNull();
  });

  it("shows no amount for a dish in a set menu", async () => {
    const setMenus = {
      copies: [
        {
          id: "copy-1",
          setMenuId: "set-menu-1",
          versionId: "v1",
          name: "Set menu",
          priceCents: 1200,
          lines: [],
        },
      ],
      recorded: {},
      setMenus: [{ lineId: "sm-1", copyId: "copy-1", lineNo: 3 }],
      dishes: [
        {
          lineId: "line-1",
          setMenuLineId: "sm-1",
          place: 0,
          productId: "wine",
          variantId: null,
          priceCents: 600,
          countsAsCourseId: "starters",
          movable: false,
        },
      ],
      exact: true,
    } as unknown as NonNullable<(typeof tabBill)["setMenus"]>;
    const read = cancellationStubs().getCancellation;
    const el = await tableWithSentWine({
      getCancellation: vi.fn(async (...args: [unknown, string]) => ({
        ...(await read(...args)),
        billRevision: 1,
      })),
      getPartyBills: vi.fn().mockResolvedValue([{ ...tabBill, revision: 1, setMenus }, checkBill]),
    });
    await openCancelSheet(el);
    expect(
      cancelSheet(el)!
        .shadowRoot!.querySelector('[data-answer="cancel.started_no_charge"]')!
        .getAttribute("amount"),
    ).toBeNull();
  });

  // After the change the cancel reads revision 3; an edit landing between the reads leaves the
  // bill's lines or its summary at revision 2.
  it.each([
    ["the bill's summary cannot be read again", 3, "fails"],
    ["the bill's lines were read before a later edit", 2, 3],
    ["the bill's summary was read before a later edit", 3, 2],
  ] as const)("shows no amount after a changed read when %s", async (_, linesRevision, bills) => {
    let changed = false;
    const cancelItem = vi.fn(async () => {
      changed = true;
      throw { code: "tab.cancel_context_changed" };
    });
    const getTabLines = vi.fn(async () => ({
      lines: [{ ...sentWine, unitPriceGross: changed ? "24.00" : "30.00" }],
      revision: changed ? linesRevision : 1,
    }));
    const getPartyBills = vi.fn(async () => {
      if (changed && bills === "fails") throw { code: "server.internal" };
      return [{ ...tabBill, revision: changed ? bills : 1 }, checkBill];
    });
    const read = cancellationStubs().getCancellation;
    let reads = 0;
    const getCancellation = vi.fn(async (...args: [unknown, string]) => {
      reads += 1;
      return {
        ...(await read(...args)),
        revision: 2 + reads,
        billRevision: reads === 1 ? 1 : 3,
      };
    });
    const el = await tableWithSentWine({
      cancelItem,
      getCancellation,
      getTabLines,
      getPartyBills,
    });
    await openCancelSheet(el);
    const amount = () =>
      cancelSheet(el)!
        .shadowRoot!.querySelector('[data-answer="cancel.started_no_charge"]')!
        .getAttribute("amount");
    expect(amount()).toBeNull();

    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect
      .poll(() => sheetRefusal(stepSheet(el)))
      .toBe(codeMessage("tab.cancel_context_changed"));
    await cancelSheet(el)!.updateComplete;
    expect(getCancellation).toHaveBeenCalledTimes(2);
    expect(amount()).toBeNull();
  });

  it.each(["still lists every portion of the row", "cannot be read again"] as const)(
    "keeps the row as it was on a refusal of its lines when the bill %s, saying only that the request failed",
    async (after) => {
      const line2 = { ...sentWine, id: "line-2", lineNo: 2 };
      let refused = false;
      const unread = () => refused && after === "cannot be read again";
      const getTabLines = vi.fn(async () => {
        if (unread()) throw { code: "server.internal" };
        return { lines: [sentWine, line2], revision: 1 };
      });
      const readCurrentOrders = vi.fn(async () => {
        if (unread()) throw { code: "server.internal" };
        return {
          ...orders,
          ungrouped: [...orders.ungrouped, row("line-2", "Vino", "1.000", { lineNo: 2 })],
        };
      });
      const cancelItem = vi.fn(async () => {
        refused = true;
        throw { code: "management.request_invalid", field: "lineIds" };
      });
      const getCancellation = vi.fn(portionReads());
      const el = await tableWithSentWine({
        getTabLines,
        readCurrentOrders,
        getCancellation,
        cancelItem,
      });
      emitCancelItem(el, { lineId: "line-1", lineIds: ["line-1", "line-2"] });
      await expect.poll(() => cancelSheet(el)).not.toBeNull();
      await tapInSheet(el, '[data-answer="cancel.started_charge"]');
      await tapInSheet(el, "[data-no-reason]");

      await expect.poll(() => sheetRefusal(stepSheet(el))).toBe(codeMessage("server.internal"));
      expect(readCurrentOrders.mock.calls.length).toBeGreaterThan(1);
      expect(getCancellation).toHaveBeenCalledTimes(1);
      const sheet = cancelSheet(el)!;
      await sheet.updateComplete;
      expect(stepSheet(el).busy).toBe(false);
      expect(sheet.lineId).toBe("line-1");
      expect(sheet.lineIds).toEqual(["line-1", "line-2"]);
      expect(sheet.shadowRoot!.querySelector("[data-no-reason]")).not.toBeNull();
    },
  );

  it("leaves out a portion moved to another bill when it reads a refused row again", async () => {
    const line2 = { ...sentWine, id: "line-2", lineNo: 2 };
    const line3 = { ...sentWine, id: "line-3", lineNo: 3 };
    let moved = false;
    const getTabLines = vi.fn(async () => ({
      lines: moved ? [sentWine, line2] : [sentWine, line2, line3],
      revision: moved ? 2 : 1,
    }));
    const readCurrentOrders = vi.fn(async () => ({
      ...orders,
      ungrouped: [
        ...orders.ungrouped,
        row("line-2", "Vino", "1.000", { lineNo: 2 }),
        row("line-3", "Vino", "1.000", {
          lineNo: moved ? 1 : 3,
          workingOrderId: moved ? "wo-check" : "wo-4",
        }),
      ],
    }));
    const cancelItem = vi.fn(async () => {
      moved = true;
      throw { code: "management.request_invalid", field: "lineIds" };
    });
    const getCancellation = vi.fn(portionReads());
    const el = await tableWithSentWine({
      getTabLines,
      readCurrentOrders,
      getCancellation,
      cancelItem,
    });
    emitCancelItem(el, { lineId: "line-1", lineIds: ["line-1", "line-2", "line-3"] });
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");

    await expect
      .poll(() => sheetRefusal(stepSheet(el)))
      .toBe(codeMessage("tab.cancel_context_changed"));
    expect(getCancellation).toHaveBeenLastCalledWith(expect.anything(), "line-1", {
      signal: expect.any(AbortSignal),
      lineIds: ["line-1", "line-2"],
    });
    expect(cancelSheet(el)!.lineIds).toEqual(["line-1", "line-2"]);
  });

  it("takes a refusal of a row's lines as the dish having changed when the bill lists fewer of its portions, and offers what is left afresh", async () => {
    const line2 = { ...sentWine, id: "line-2", lineNo: 2 };
    let cancelledElsewhere = false;
    const getTabLines = vi.fn(async () => ({
      lines: cancelledElsewhere ? [line2] : [sentWine, line2],
      revision: cancelledElsewhere ? 2 : 1,
    }));
    const getCancellation = vi.fn(portionReads());
    const cancelItem = vi.fn(async () => {
      cancelledElsewhere = true;
      throw { code: "management.request_invalid", field: "lineIds" };
    });
    const el = await tableWithSentWine({
      getTabLines,
      getCancellation,
      cancelItem,
      readCurrentOrders: vi.fn(async () => ({
        ...orders,
        ungrouped: [
          ...(cancelledElsewhere ? [] : orders.ungrouped),
          row("line-2", "Vino", "1.000", { lineNo: 2 }),
        ],
      })),
    });
    emitCancelItem(el, { lineId: "line-1", lineIds: ["line-1", "line-2"] });
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await cancelSheet(el)!.updateComplete;
    expect(cancelSheet(el)!.shadowRoot!.querySelector("wt-count-row")!.max).toBe(2);

    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect
      .poll(() => sheetRefusal(stepSheet(el)))
      .toBe(codeMessage("tab.cancel_context_changed"));
    expect(getCancellation).toHaveBeenLastCalledWith(expect.anything(), "line-2", {
      signal: expect.any(AbortSignal),
    });
    const sheet = cancelSheet(el)!;
    await sheet.updateComplete;
    expect(sheet.lineId).toBe("line-2");
    expect(sheet.lineIds).toBeUndefined();
    expect(sheet.shadowRoot!.querySelector("wt-count-row")).toBeNull();
    expect(sheet.shadowRoot!.querySelector('[data-answer="cancel.started_charge"]')).not.toBeNull();
  });

  it("closes on a refusal of a row's lines once none of its dishes is left, saying the dish changed", async () => {
    const line2 = { ...sentWine, id: "line-2", lineNo: 2 };
    let cancelledElsewhere = false;
    const getTabLines = vi.fn(async () => ({
      lines: cancelledElsewhere ? [] : [sentWine, line2],
      revision: cancelledElsewhere ? 2 : 1,
    }));
    const cancelItem = vi.fn(async () => {
      cancelledElsewhere = true;
      throw { code: "management.request_invalid", field: "lineIds" };
    });
    const { getCancellation } = cancellationStubs();
    const el = await tableWithSentWine({
      getTabLines,
      getCancellation,
      cancelItem,
      readCurrentOrders: vi.fn(async () => ({
        ...orders,
        ungrouped: cancelledElsewhere
          ? []
          : [...orders.ungrouped, row("line-2", "Vino", "1.000", { lineNo: 2 })],
      })),
    });
    emitCancelItem(el, { lineId: "line-1", lineIds: ["line-1", "line-2"] });
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => cancelSheet(el)).toBeNull();
    expect(banner(el)?.textContent).toContain(codeMessage("tab.cancel_context_changed"));
    expect(getCancellation).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a changed read", { code: "tab.cancel_context_changed" }],
    ["a free dish coming back with it", { code: "tab.free_item_with_dish", reason: "not_listed" }],
  ])(
    "closes, saying the dish changed, when the dish read again after %s is on another bill",
    async (_, refusal) => {
      const read = cancellationStubs().getCancellation;
      let moved = false;
      const getCancellation = vi.fn(async (...args: [unknown, string]) => {
        const one: CancellationRead = await read(...args);
        return moved ? { ...one, billId: "wo-check" } : one;
      });
      const el = await tableWithSentWine({
        getCancellation,
        cancelItem: vi.fn(async () => {
          moved = true;
          throw refusal;
        }),
      });
      await openCancelSheet(el);
      await tapInSheet(el, '[data-answer="cancel.started_charge"]');
      await tapInSheet(el, "[data-no-reason]");
      await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
      await flush(el);
      expect(cancelSheet(el)).toBeNull();
      expect(banner(el)?.textContent).toContain(codeMessage("tab.cancel_context_changed"));
    },
  );

  it("closes, saying the dish changed, when the dish read again after a changed read has nothing left to cancel", async () => {
    const read = cancellationStubs().getCancellation;
    let cancelledElsewhere = false;
    const getCancellation = vi.fn(async (...args: [unknown, string]) => {
      const one: CancellationRead = await read(...args);
      if (!cancelledElsewhere) return one;
      return {
        ...one,
        context: {
          ...one.context,
          components: one.context.components.map((component) => ({
            ...component,
            cancelledQuantity: component.quantity,
          })),
        },
      };
    });
    const el = await tableWithSentWine({
      getCancellation,
      cancelItem: vi.fn(async () => {
        cancelledElsewhere = true;
        throw { code: "tab.cancel_context_changed" };
      }),
    });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
    await flush(el);
    expect(cancelSheet(el)).toBeNull();
    expect(banner(el)?.textContent).toContain(codeMessage("tab.cancel_context_changed"));
  });

  it("reads the dish again and closes, saying the dish changed, when the box no longer finds it", async () => {
    const read = cancellationStubs().getCancellation;
    let gone = false;
    const getCancellation = vi.fn(async (...args: [unknown, string]) => {
      if (gone) throw { code: "tab.line_not_found" };
      return read(...args);
    });
    const el = await tableWithSentWine({
      getCancellation,
      cancelItem: vi.fn(async () => {
        gone = true;
        throw { code: "tab.line_not_found" };
      }),
    });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
    await flush(el);
    expect(cancelSheet(el)).toBeNull();
    expect(banner(el)?.textContent?.trim()).toBe(codeMessage("tab.cancel_context_changed"));
  });

  it("opens afresh on what is left, saying the dish changed, when the box no longer finds the dish but its read again lists it", async () => {
    const getCancellation = vi.fn(cancellationStubs().getCancellation);
    const el = await tableWithSentWine({
      getCancellation,
      cancelItem: vi.fn().mockRejectedValue({ code: "tab.line_not_found" }),
    });
    await openCancelSheet(el);
    const first = cancelSheet(el)!.consent;
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
    await flush(el);
    await expect.poll(() => cancelSheet(el)?.consent).not.toBe(first);
    await cancelSheet(el)!.updateComplete;
    expect(sheetRefusal(stepSheet(el))).toBe(codeMessage("tab.cancel_context_changed"));
    expect(cancelSheet(el)!.busy).toBe(false);
  });

  it.each([
    ["no longer finds it", { code: "tab.line_not_found" }],
    ["finds it on another table's bill", { code: "bill.other_party", status: 409 }],
    ["finds its bill gone", { code: "tab.not_open", status: 409 }],
    ["finds nothing left to cancel", "all cancelled"],
  ] as const)(
    "reads the dish again and closes, saying the dish changed, when someone else changed the order and the read again %s",
    async (_, after) => {
      const read = cancellationStubs().getCancellation;
      let changed = false;
      const getCancellation = vi.fn(async (...args: [unknown, string]) => {
        const one: CancellationRead = await read(...args);
        if (!changed) return one;
        if (after !== "all cancelled") throw after;
        return {
          ...one,
          context: {
            ...one.context,
            components: one.context.components.map((component) => ({
              ...component,
              cancelledQuantity: component.quantity,
            })),
          },
        };
      });
      const previewAdjustment = vi.fn(async () => {
        changed = true;
        throw { code: "working_order.out_of_date", status: 409 };
      });
      const el = await tableWithSentWine({ getCancellation, previewAdjustment });
      await openCancelSheet(el);
      await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
      await tapInSheet(el, "[data-reason]");
      expect(previewAdjustment).toHaveBeenCalledTimes(1);
      await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
      await flush(el);
      expect(cancelSheet(el)).toBeNull();
      expect(banner(el)?.textContent?.trim()).toBe(codeMessage("tab.cancel_context_changed"));
    },
  );

  it("spins on retry, keeps it while no box takes sales and clears the old reason on another choice", async () => {
    let reject!: (error: unknown) => void;
    const wait = new Promise<never>((_, fail) => {
      reject = fail;
    });
    const previewAdjustment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError())
      .mockReturnValueOnce(wait)
      .mockResolvedValueOnce({ needsApproval: null, reduction: "5.00" })
      .mockRejectedValue({ code: "order.not_open" });
    const cancelItem = vi.fn();
    const el = await tableWithSentWine({
      previewAdjustment,
      cancelItem,
      listAdjustmentReasons: vi
        .fn()
        .mockResolvedValue([cancelReason, { ...cancelReason, id: "r-second", name: "Other" }]),
    });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, `[data-reason="${cancelReason.id}"]`);
    expect(cancelSheet(el)!.busy).toBe(false);
    const root = cancelSheet(el)!.shadowRoot!;
    await tapInSheet(el, "[data-first-read-retry]");
    expect.soft(root.querySelector("[data-first-read-retry][loading]")).not.toBeNull();
    reject({ code: "server.waiting_sales" });
    await flush(el);
    expect(
      composedContains(root.querySelector("[data-first-read-retry]")!, deepActiveElement()),
    ).toBe(true);
    await tapInSheet(el, "[data-first-read-retry]");
    expect(previewAdjustment).toHaveBeenCalledTimes(3);
    const first = previewAdjustment.mock.calls[0]!;
    expect(previewAdjustment.mock.calls.slice(1)).toEqual([first, first]);
    expect(root.querySelector("[data-reason][current]")?.getAttribute("data-reason")).toBe(
      first[1].reasonId,
    );
    expect(cancelItem).not.toHaveBeenCalled();
    await tapInSheet(el, '[data-reason="r-second"]');
    expect(root.querySelector(`[data-reason="${cancelReason.id}"][current]`)).toBeNull();
    expect(previewAdjustment.mock.calls.at(-1)![1].reasonId).toBe("r-second");
  });

  it("releases Back after a silent box during the cancellation preview", async () => {
    const box = stalledBox();
    const cancelItem = vi.fn();
    const el = await tableWithSentWine({
      listAdjustmentReasons: vi
        .fn()
        .mockResolvedValue([cancelReason, { ...cancelReason, id: "second", name: "Other" }]),
      previewAdjustment: vi
        .fn()
        .mockImplementationOnce(box.api.previewAdjustment.bind(box.api))
        .mockReturnValueOnce(new Promise(() => {})),
      cancelItem,
    });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    pastEarlyPress();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      cancelSheet(el)!.shadowRoot!.querySelector<HTMLElement>("[data-reason]")!.click();
      await vi.advanceTimersByTimeAsync(25_000);
    } finally {
      vi.useRealTimers();
    }
    expect(box.aborted()).toBe(true);
    await userEvent.click(stepSheet(el).shadowRoot!.querySelector<HTMLElement>("[part='back']")!);
    await expect
      .poll(() => cancelSheet(el)!.shadowRoot!.querySelector("[data-answer]"))
      .not.toBeNull();
    el.requestUpdate();
    await flush(el);
    expect(cancelSheet(el)!.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, '[data-reason="second"]');
    expect(cancelSheet(el)!.busy).toBe(true);
    expect(cancelSheet(el)!.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    expect(cancelItem).not.toHaveBeenCalled();
  });

  it("closes, saying someone else changed the order, when the order changed and reading the dish again fails", async () => {
    const read = cancellationStubs().getCancellation;
    let changed = false;
    const getCancellation = vi.fn(async (...args: [unknown, string]) => {
      if (changed) throw { code: "server.internal", status: 500 };
      return read(...args);
    });
    const previewAdjustment = vi.fn(async () => {
      changed = true;
      throw { code: "working_order.out_of_date", status: 409 };
    });
    const el = await tableWithSentWine({ getCancellation, previewAdjustment });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, "[data-reason]");
    expect(previewAdjustment).toHaveBeenCalledTimes(1);
    await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
    await flush(el);
    expect(cancelSheet(el)).toBeNull();
    expect(banner(el)?.textContent?.trim()).toBe("Someone else changed this order.");
  });

  it("opens afresh on the dish, saying someone else changed the order, when the order changed but the dish read again is all there", async () => {
    const read = cancellationStubs().getCancellation;
    let reads = 0;
    const getCancellation = vi.fn(async (...args: [unknown, string]) => {
      reads += 1;
      return { ...(await read(...args)), revision: 2 + reads, billRevision: reads };
    });
    const el = await tableWithSentWine({
      getCancellation,
      previewAdjustment: vi
        .fn()
        .mockRejectedValue({ code: "working_order.out_of_date", status: 409 }),
    });
    await openCancelSheet(el);
    const first = cancelSheet(el)!.consent;
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, "[data-reason]");
    await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
    await flush(el);
    await expect.poll(() => cancelSheet(el)?.consent).not.toBe(first);
    await cancelSheet(el)!.updateComplete;
    expect(sheetRefusal(stepSheet(el))).toBe(codeMessage("working_order.out_of_date"));
    expect(cancelSheet(el)!.busy).toBe(false);
    expect(
      cancelSheet(el)!.shadowRoot!.querySelector('[data-answer="cancel.started_no_charge"]'),
    ).not.toBeNull();
  });

  it("closes, saying the dish changed, when a free dish coming back with it leaves nothing to cancel on the dish read again", async () => {
    const read = cancellationStubs().getCancellation;
    let cancelledElsewhere = false;
    const getCancellation = vi.fn(async (...args: [unknown, string]) => {
      const one: CancellationRead = await read(...args);
      if (!cancelledElsewhere) return one;
      return {
        ...one,
        context: {
          ...one.context,
          components: one.context.components.map((component) => ({
            ...component,
            cancelledQuantity: component.quantity,
          })),
        },
      };
    });
    const el = await tableWithSentWine({
      getCancellation,
      cancelItem: vi.fn(async () => {
        cancelledElsewhere = true;
        throw { code: "tab.free_item_with_dish", reason: "not_listed" };
      }),
    });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, '[data-reason="' + cancelReason.id + '"]');
    await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
    await flush(el);
    expect(cancelSheet(el)).toBeNull();
    expect(banner(el)?.textContent).toContain(codeMessage("tab.cancel_context_changed"));
  });

  it("closes, saying a free dish comes back with it, when the dish cannot be read again after that refusal", async () => {
    const read = cancellationStubs().getCancellation;
    let refused = false;
    const getCancellation = vi.fn(async (...args: [unknown, string]) => {
      if (refused) throw new Error("offline");
      return read(...args);
    });
    const el = await tableWithSentWine({
      getCancellation,
      cancelItem: vi.fn(async () => {
        refused = true;
        throw { code: "tab.free_item_with_dish", reason: "not_listed" };
      }),
    });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, '[data-reason="' + cancelReason.id + '"]');
    await expect.poll(() => cancelSheet(el)).toBeNull();
    expect(getCancellation).toHaveBeenCalledTimes(2);
    expect(banner(el)?.textContent).toContain(
      codeMessage("tab.free_item_with_dish", undefined, { reason: "not_listed" }),
    );
  });

  it("closes, saying the dish changed, when a free dish coming back with a row leaves none of its dishes on the bill", async () => {
    const line2 = { ...sentWine, id: "line-2", lineNo: 2 };
    let cancelledElsewhere = false;
    const getTabLines = vi.fn(async () => ({
      lines: cancelledElsewhere ? [] : [sentWine, line2],
      revision: cancelledElsewhere ? 2 : 1,
    }));
    const { getCancellation } = cancellationStubs();
    const el = await tableWithSentWine({
      getTabLines,
      getCancellation,
      cancelItem: vi.fn(async () => {
        cancelledElsewhere = true;
        throw { code: "tab.free_item_with_dish", reason: "not_listed" };
      }),
      readCurrentOrders: vi.fn(async () => ({
        ...orders,
        ungrouped: cancelledElsewhere
          ? []
          : [...orders.ungrouped, row("line-2", "Vino", "1.000", { lineNo: 2 })],
      })),
    });
    emitCancelItem(el, { lineId: "line-1", lineIds: ["line-1", "line-2"] });
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, '[data-reason="' + cancelReason.id + '"]');
    await expect.poll(() => cancelSheet(el)).toBeNull();
    expect(banner(el)?.textContent).toContain(codeMessage("tab.cancel_context_changed"));
    expect(getCancellation).toHaveBeenCalledTimes(1);
  });

  it("keeps a paid bill's dish on a changed read, though the bill's lines cannot be read", async () => {
    const read = cancellationStubs().getCancellation;
    const getCancellation = vi.fn(async (...args: [unknown, string]) => {
      const one = await read(...args);
      return { ...one, context: { ...one.context, billStatus: "settled" as const } };
    });
    const el = await tableWithSentWine({
      getTabLines: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      getCancellation,
      cancelItem: vi.fn().mockRejectedValue({ code: "tab.cancel_context_changed" }),
    });
    emitCancelItem(el, { lineId: "line-1" });
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect
      .poll(() => sheetRefusal(stepSheet(el)))
      .toBe(codeMessage("tab.cancel_context_changed"));
    expect(getCancellation).toHaveBeenCalledTimes(2);
    expect(getCancellation).toHaveBeenLastCalledWith(expect.anything(), "line-1", {
      signal: expect.any(AbortSignal),
    });
    expect(cancelSheet(el)!.lineId).toBe("line-1");
  });

  it("keeps every dish of a row on a changed read once its bill is paid, when only Current orders can be read", async () => {
    let paid = false;
    const getTabLines = vi.fn(async () => {
      if (paid) throw new TypeError("Failed to fetch");
      return { lines: [sentWine, { ...sentWine, id: "line-2", lineNo: 2 }], revision: 1 };
    });
    const getCancellation = vi.fn(portionReads(() => (paid ? "settled" : "open")));
    const el = await tableWithSentWine({
      getTabLines,
      getCancellation,
      cancelItem: vi.fn(async () => {
        paid = true;
        throw { code: "tab.cancel_context_changed" };
      }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        ...orders,
        ungrouped: [...orders.ungrouped, row("line-2", "Vino", "1.000", { lineNo: 2 })],
      }),
    });
    emitCancelItem(el, { lineId: "line-1", lineIds: ["line-1", "line-2"] });
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect
      .poll(() => sheetRefusal(stepSheet(el)))
      .toBe(codeMessage("tab.cancel_context_changed"));
    expect(getCancellation).toHaveBeenLastCalledWith(expect.anything(), "line-1", {
      signal: expect.any(AbortSignal),
      lineIds: ["line-1", "line-2"],
    });
    expect(cancelSheet(el)!.lineIds).toEqual(["line-1", "line-2"]);
  });

  it("keeps a paid row's dishes on a changed read when Current orders cannot be read again", async () => {
    let paid = false;
    const getTabLines = vi.fn(async () => {
      if (paid) throw new TypeError("Failed to fetch");
      return { lines: [sentWine, { ...sentWine, id: "line-2", lineNo: 2 }], revision: 1 };
    });
    const twoDishes = {
      ...orders,
      ungrouped: [...orders.ungrouped, row("line-2", "Vino", "1.000", { lineNo: 2 })],
    };
    const getCancellation = vi.fn(portionReads(() => (paid ? "settled" : "open")));
    const el = await tableWithSentWine({
      getTabLines,
      getCancellation,
      cancelItem: vi.fn(async () => {
        paid = true;
        throw { code: "tab.cancel_context_changed" };
      }),
      readCurrentOrders: vi.fn(async () => {
        if (paid) throw { code: "server.internal" };
        return twoDishes;
      }),
    });
    emitCancelItem(el, { lineId: "line-1", lineIds: ["line-1", "line-2"] });
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await tapInSheet(el, '[data-answer="cancel.started_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect
      .poll(() => sheetRefusal(stepSheet(el)))
      .toBe(codeMessage("tab.cancel_context_changed"));
    expect(getCancellation).toHaveBeenLastCalledWith(expect.anything(), "line-1", {
      signal: expect.any(AbortSignal),
      lineIds: ["line-1", "line-2"],
    });
    expect(cancelSheet(el)!.lineIds).toEqual(["line-1", "line-2"]);
  });
});

describe("a table's dish cancel", () => {
  type Component = CancellationRead["context"]["components"][number];
  function waitingReads(firedAt: string | null = null) {
    const read = portionReads();
    return async (target: unknown, lineId: string, options?: { lineIds?: string[] }) => {
      const one = await read(target, lineId, options);
      return {
        ...one,
        context: {
          ...one.context,
          stage: "not_started" as const,
          components: one.context.components.map((component: Component) => ({
            ...component,
            state: "queued" as const,
            firedAt,
          })),
        },
      };
    };
  }
  const approval = (el: TillApp) => approvalIn(el);
  const sentBody = (cancelItem: { mock: { calls: unknown[][] } }, call: number) =>
    cancelItem.mock.calls[call]![2] as Record<string, unknown>;

  it.each([
    ["wo-check", "Bill 2: This order already has a card payment in progress."],
    ["wo-unlisted", "Another bill: This order already has a card payment in progress."],
    ["wo-4", "This order already has a card payment in progress."],
  ])("names the bill a cancel waits for when it is another one: %s", async (named, said) => {
    const cancelItem = vi
      .fn()
      .mockRejectedValueOnce({
        code: "order.payment_in_flight",
        status: 409,
        workingOrderId: named,
      })
      .mockRejectedValue({ code: "tab.portions_too_many", status: 409 });
    const el = await tableWithSentWine({ getCancellation: vi.fn(waitingReads()), cancelItem });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.off_bill"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => sheetRefusal(stepSheet(el))).toBe(said);

    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => sheetRefusal(stepSheet(el))).toBe(codeMessage("tab.portions_too_many"));
  });

  it.each([
    "bill.below_advances",
    "bill.dish_holds_goodwill",
    "bill.closed_at_zero",
    "invoice_correction.already_open",
  ] as const)("offers keeping the charge after %s on a phone", async (code) => {
    await page.viewport(390, 844);
    const cancelItem = vi.fn().mockRejectedValue({
      code,
      status: 409,
      advances: "10.00",
    });
    const el = await tableWithSentWine({ getCancellation: vi.fn(waitingReads()), cancelItem });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.off_bill"]');
    await tapInSheet(el, "[data-no-reason]");
    const sheet = stepSheet(el);
    await expect
      .poll(() => sheetRefusal(sheet))
      .toBe(codeMessage(code, "en", { advances: "10.00" }));
    const message = sheet.querySelector<HTMLElement>('[role="alert"]')!;
    const choice = sheet.querySelector('[data-answer="cancel.off_bill"]')!;
    expect(message.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      choice.getBoundingClientRect().bottom,
    );
    expect(message.scrollWidth).toBeLessThanOrEqual(message.clientWidth);
    expect(message.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
    expect(choice).toMatchObject({ disabled: true });
    await tapInSheet(el, '[data-answer="cancel.paid_still_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    expect(sentBody(cancelItem, 1)).toMatchObject({ outcome: "keep_charge", quantity: "1" });
  });

  it("offers keeping an unstarted charge only for the quantity the box refused", async () => {
    const el = await tableWithSentWine({
      getCancellation: vi.fn(waitingReads(fired)),
      cancelItem: vi
        .fn()
        .mockRejectedValue({ code: "bill.below_advances", status: 409, advances: "10.00" }),
    });
    emitCancelItem(el, { lineId: "line-1", lineIds: ["line-1", "line-2"] });
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    const sheet = stepSheet(el);
    const count = sheet.querySelector("wt-count-row")!;
    const keep = () => sheet.querySelector('[data-answer="cancel.not_started_charge"]');
    expect(keep()).toBeNull();
    emit(count, "wt-count-change", { value: 2 });
    await tapInSheet(el, '[data-answer="table.sent_not_started"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => sheetRefusal(sheet)).toContain("10.00");
    expect(keep()).toMatchObject({ disabled: false });
    expect(sheet.querySelector('[data-answer="cancel.started_charge"]')).toMatchObject({
      disabled: false,
    });
    expect(sheet.querySelector('[data-answer="cancel.started_no_charge"]')).toMatchObject({
      disabled: true,
    });
    emit(count, "wt-count-change", { value: 1 });
    await flush(el);
    expect(keep()).toBeNull();
    expect(sheet.querySelector('[data-answer="table.sent_not_started"]')).toMatchObject({
      disabled: false,
    });
    expect(sheetRefusal(sheet)).toBe("");
  });

  it("sends once when the box takes the cancel", async () => {
    const cancelItem = vi.fn().mockResolvedValue({ revision: 2 });
    const el = await tableWithSentWine({ getCancellation: vi.fn(waitingReads()), cancelItem });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.off_bill"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => cancelSheet(el)).toBeNull();
    expect(cancelItem).toHaveBeenCalledTimes(1);
  });

  it("sends the cancel once with the manager who gave a PIN", async () => {
    const previewAdjustment = vi.fn().mockResolvedValue({
      reduction: "1.00",
      nominalValue: "1.00",
      needsApproval: { by: "served", permission: "adjustment.approve" },
      billTotal: { before: "8.50", after: "7.50" },
      lines: [],
    });
    const listApprovers = vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]);
    const cancelItem = vi.fn().mockResolvedValue({ revision: 2 });
    const el = await tableWithSentWine({ previewAdjustment, listApprovers, cancelItem });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, `[data-reason="${cancelReason.id}"]`);
    await expect.poll(() => approval(el)).not.toBeNull();
    expect(approval(el)!.shadowRoot!.textContent).toContain(
      "This needs the PIN of someone who can approve it.",
    );
    emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "5678" });
    await flush(el);
    await expect.poll(() => cancelSheet(el)).toBeNull();
    expect(cancelItem).toHaveBeenCalledOnce();
    expect(sentBody(cancelItem, 0)).toMatchObject({
      outcome: "remove_charge",
      approver: { personId: "m-1", pin: "5678" },
    });

    expect(previewAdjustment).toHaveBeenCalledOnce();
    expect(listApprovers).toHaveBeenCalledOnce();
    expect(approval(el)).toBeNull();
  });

  const needsPin = () =>
    vi.fn().mockResolvedValue({
      reduction: "1.00",
      nominalValue: "1.00",
      needsApproval: { by: "served", permission: "adjustment.approve" },
      billTotal: { before: "8.50", after: "7.50" },
      lines: [],
    });
  const martaOnly = () => vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]);
  /** Chooses Marta, types `pin` and presses Authorise on the step, as a person does. */
  async function authorise(el: TillApp, pin: string) {
    const step = approval(el)!;
    await chooseApprover(step, "m-1");
    await typeApproverPin(step, pin);
    await userEvent.click(step.shadowRoot!.querySelector<HTMLElement>(".authorize")!);
    await flush(el);
  }
  async function selectedWineAndWater(
    cancelItems: ReturnType<typeof vi.fn>,
    change?: (water: CancellationRead) => void | Promise<void>,
    status: "open" | "settled" = "open",
  ) {
    const read = portionReads(() => status);
    const el = await tableWithSentWine({
      getCancellation: vi.fn(async (target, lineId, options) => {
        const one = await read(target, lineId, options);
        one.billRevision = 1;
        if (lineId === "water") await change?.(one);
        return one;
      }),
      getPartyBills: vi.fn().mockResolvedValue([
        {
          ...tabBill,
          revision: 1,
          status,
          ...(status === "settled" ? { hasPayments: true, outstanding: "0.00" } : {}),
        },
        checkBill,
      ]),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [sentWine, { ...sentWine, id: "water", lineNo: 2, name: "Water" }],
        revision: 1,
      }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        ...orders,
        ungrouped: [...orders.ungrouped, row("water", "Water", "1.000", { lineNo: 2 })],
      }),
      listApprovers: martaOnly(),
      cancelItems,
    });
    const panel = panelOf(el);
    for (const id of ["line-1", "water"]) {
      panel.shadowRoot!.querySelector<HTMLElement>('[data-sent-select="' + id + '"]')!.click();
      await flush(el);
    }
    const foot = el.shadowRoot!.querySelector("till-table-order-screen")!.shadowRoot!;
    const cancel = foot.querySelector<HTMLElement>("[data-selected-cancel]");
    expect(cancel?.textContent?.trim()).toBe("Cancel 2");
    pastEarlyPress();
    await userEvent.click(cancel!);
    await flush(el);
    return { el, foot };
  }

  it.each(["bill revision", "party revision", "different bill", "settled bill", "cancelled dish"])(
    "keeps all ticks and refuses the second read with a %s",
    async (kind) => {
      const { el, foot } = await selectedWineAndWater(vi.fn(), (water) => {
        if (kind === "bill revision") water.billRevision++;
        if (kind === "party revision") water.revision++;
        if (kind === "different bill") water.billId = "wo-check";
        if (kind === "settled bill") water.context.billStatus = "settled";
        if (kind === "cancelled dish") water.context.components[0]!.cancelledQuantity = "1.000";
      });
      expect(cancelSheet(el)).toBeNull();
      expect(foot.querySelector("[data-selected-cancel]")?.textContent?.trim()).toBe("Cancel 2");
      expect(foot.querySelector("[data-selection-foot] [role=alert]")?.textContent).toContain(
        "The dishes changed before they could be cancelled.",
      );
    },
  );

  it("drops the read if a dish is unticked while the sheet opens", async () => {
    let resume!: () => void;
    const pending = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const { el, foot } = await selectedWineAndWater(vi.fn(), () => pending);
    panelOf(el).shadowRoot!.querySelector<HTMLElement>('[data-sent-select="water"]')!.click();
    resume();
    await flush(el);
    expect(foot.querySelector("[data-selected-cancel]")?.textContent?.trim()).toBe("Cancel dish");
    expect(cancelSheet(el)).toBeNull();
  });

  it.each([
    ["working_order.out_of_date", codeMessage("working_order.out_of_date")],
    ["tab.cancel_context_changed", "The dishes changed before they could be cancelled."],
  ])(
    "keeps the selection and explains %s after the box refuses cancellation",
    async (code, message) => {
      const cancelItems = vi.fn().mockRejectedValue({ code });
      const { el, foot } = await selectedWineAndWater(cancelItems);
      await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
      await tapInSheet(el, '[data-reason="' + cancelReason.id + '"]');
      await expect.poll(() => cancelSheet(el)).toBeNull();
      expect(foot.querySelector("[data-selection-foot] [role=alert]")?.textContent).toContain(
        message,
      );
      expect(foot.querySelector("[data-selected-cancel]")?.textContent?.trim()).toBe("Cancel 2");
      expect(cancelItems).toHaveBeenCalledOnce();
    },
  );

  it("names the bill the selection's cancel waits for when it is another one", async () => {
    const { el } = await selectedWineAndWater(
      vi.fn().mockRejectedValue({
        code: "order.payment_in_flight",
        status: 409,
        workingOrderId: "wo-check",
      }),
    );
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, '[data-reason="' + cancelReason.id + '"]');
    await expect
      .poll(() => sheetRefusal(stepSheet(el)))
      .toBe("Bill 2: This order already has a card payment in progress.");
  });

  it("returns from the reason to a single keep option for a started and an unsent dish the box refuses to take off", async () => {
    const cancelItems = vi
      .fn()
      .mockRejectedValueOnce({ code: "bill.dish_holds_goodwill", status: 409 })
      .mockResolvedValue({ revision: 4 });
    const { el } = await selectedWineAndWater(cancelItems, (water) => {
      water.context.stage = "not_started";
      water.context.components[0]!.state = "queued";
      water.context.components[0]!.firedAt = null;
    });
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, '[data-reason="' + cancelReason.id + '"]');
    await expect
      .poll(() => sheetRefusal(stepSheet(el)))
      .toBe(codeMessage("bill.dish_holds_goodwill"));
    await tapInSheet(el, '[data-answer="cancel.paid_still_charge"]');
    await tapInSheet(el, "[data-no-reason]");
    expect(cancelItems.mock.calls[1]![1]).toMatchObject({ outcome: "keep_charge" });
    expect(cancelItems.mock.calls[1]![2]).toHaveLength(2);
  });

  it("names the missing free dish on a refused paid selection", async () => {
    const cancelItems = vi
      .fn()
      .mockRejectedValue({ code: "tab.free_item_with_dish", reason: "not_listed" });
    const { el, foot } = await selectedWineAndWater(cancelItems, undefined, "settled");
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, '[data-reason="' + cancelReason.id + '"]');
    await expect
      .poll(() => foot.querySelector("[data-selection-foot] [role=alert]")?.textContent)
      .toContain("This dish can only be cancelled together with the free dish.");
  });

  it("offers only cancellation for two ticked dishes on a settled bill", async () => {
    const cancelItems = vi.fn().mockResolvedValue({ revision: 4 });
    const { el, foot } = await selectedWineAndWater(cancelItems, undefined, "settled");
    expect(foot.querySelector("[data-selected-station]")).toBeNull();
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, '[data-reason="' + cancelReason.id + '"]');
    await expect.poll(() => cancelItems.mock.calls.length).toBe(1);
    expect(cancelItems.mock.calls[0]![2].map((d: { lineId: string }) => d.lineId)).toEqual([
      "line-1",
      "water",
    ]);
  });

  it("gets one PIN for the selection and sends the same two dishes once", async () => {
    const cancelItems = vi
      .fn()
      .mockRejectedValueOnce({ code: "adjustment.approval_required", approval: "served" })
      .mockResolvedValue({ revision: 4, invoice: saleResult });
    const { el, foot } = await selectedWineAndWater(cancelItems);
    expect(stepSheet(el).heading).toBe("Cancel 2 dishes");
    expect(
      stepSheet(el)
        .querySelector('[data-answer="cancel.started_no_charge"]')
        ?.getAttribute("description"),
    ).toBe("");
    expect(stepSheet(el).backLabel).toBe("");
    expect(stepSheet(el).textContent).toContain("Vino · Water");
    expect(stepSheet(el).querySelector("wt-stepper")).toBeNull();
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, '[data-reason="' + cancelReason.id + '"]');
    await expect.poll(() => approval(el)).not.toBeNull();
    expect(
      cancelSheet(el)!.shadowRoot!.querySelector("[data-approval-what]")!.textContent?.trim(),
    ).toBe("Cancel 2 dishes · Vino · Water · Mistake");
    expect(api.listApprovers).toHaveBeenCalledWith("adjustment.approve", expect.anything());
    await authorise(el, "5678");
    await expect.poll(() => cancelSheet(el)).toBeNull();
    const [party, approved, dishes] = cancelItems.mock.calls[1]!;
    expect(party).toBe("v1");
    expect(approved).toMatchObject({
      expectedEdit: { billId: "wo-4" },
      expectedPartyRevision: 3,
      expectedBillRevision: 1,
      reasonId: cancelReason.id,
      approver: { personId: "m-1", pin: "5678" },
    });
    expect(dishes.map((d: { lineId: string }) => d.lineId)).toEqual(["line-1", "water"]);
    expect(cancelItems).toHaveBeenCalledTimes(2);
    expect(foot.querySelector("[data-selected-cancel]")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll("till-settlement-document-dialog")).toHaveLength(1);
  });

  const stepSheetOf = (sheet: Element) => sheet.shadowRoot!.querySelector("wt-step-sheet")!;
  async function askedForPin(el: TillApp) {
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await tapInSheet(el, `[data-reason="${cancelReason.id}"]`);
    await expect.poll(() => approval(el)).not.toBeNull();
  }

  it("shows the keys 1 to 6 whole after a wrong PIN on a phone held sideways", async () => {
    await pageAt(844, 390);
    onTestFinished(resetPage);
    const el = await tableWithSentWine({
      previewAdjustment: needsPin(),
      listApprovers: martaOnly(),
      cancelItem: vi.fn().mockRejectedValue({ code: "pin.invalid" }),
    });
    await askedForPin(el);
    await authorise(el, "0000");
    await expect.poll(() => shownRefusal(approval(el)!)).toBe(t("override.pin_invalid"));
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    const step = approval(el)!;
    const keys = [
      ...step
        .shadowRoot!.querySelector("till-numeric-pad")!
        .shadowRoot!.querySelectorAll<HTMLElement>("[data-key]"),
    ];
    const rows = scrollersOf(keys[0]!).at(-1)!;
    const top = rows.getBoundingClientRect().top;
    const edge = step.shadowRoot!.querySelector(".step-actions")!.getBoundingClientRect().top;
    const whole = keys.flatMap((key) => {
      const box = key.getBoundingClientRect();
      return box.top >= top - 0.5 && box.bottom <= edge + 0.5 ? [key.dataset.key] : [];
    });
    const at = JSON.stringify({
      top,
      edge,
      scrollTop: rows.scrollTop,
      keys: keys.map((key) => [key.dataset.key, key.getBoundingClientRect().top]),
    });
    expect(whole, at).toEqual(expect.arrayContaining(["1", "2", "3", "4", "5", "6"]));
    const words = document.createRange();
    words.selectNodeContents(step.shadowRoot!.querySelector(".pin-line")!);
    expect(words.getBoundingClientRect().top, at).toBeGreaterThanOrEqual(top - 0.5);
  });

  it("closes on the box's answer to a manager's PIN, and slides away still showing the PIN step", async () => {
    const el = await tableWithSentWine({
      previewAdjustment: needsPin(),
      listApprovers: martaOnly(),
      cancelItem: vi.fn().mockResolvedValue({ revision: 2 }),
    });
    await askedForPin(el);
    const sheet = cancelSheet(el)!;
    expect(stepSheet(el).nameDetail).toContain(" · −\u2060€1.00 · Mistake");
    const pin = approval(el)!;
    const height = () =>
      stepSheetOf(sheet).shadowRoot!.querySelector(".sheet")!.getBoundingClientRect().height;
    const { heading } = stepSheetOf(sheet);
    const shown = height();
    el.style.setProperty("--wt-duration-move", "9s");
    await authorise(el, "5678");
    await expect.poll(() => cancelSheet(el)).toBeNull();
    expect(pin.isConnected).toBe(true);
    expect(stepSheetOf(sheet).heading).toBe(heading);
    expect(height()).toBe(shown);
    await expectSlidesAway(sheet);
  });

  it("stays on the PIN step saying Wrong PIN., then sends the same cancel with the next PIN", async () => {
    const listApprovers = martaOnly();
    const cancelItem = vi
      .fn()
      .mockRejectedValueOnce({ code: "pin.invalid" })
      .mockResolvedValue({ revision: 2 });
    const el = await tableWithSentWine({
      previewAdjustment: needsPin(),
      listApprovers,
      cancelItem,
    });
    await askedForPin(el);
    await authorise(el, "5678");
    const step = approval(el)!;
    await expect
      .poll(() => step.shadowRoot!.querySelector('[role="alert"]')?.textContent?.trim())
      .toBe("Wrong PIN.");
    expect(stepSheet(el).heading).toBe(t("override.title"));
    await typeApproverPin(step, "1234");
    pastEarlyPress();
    await userEvent.click(step.shadowRoot!.querySelector<HTMLElement>(".authorize")!);
    await expect.poll(() => cancelItem.mock.calls.length).toBe(2);
    expect(sentBody(cancelItem, 1)).toEqual({
      ...sentBody(cancelItem, 0),
      approver: { personId: "m-1", pin: "1234" },
      submissionId: expect.any(String),
    });
    expect(listApprovers).toHaveBeenCalledOnce();
  });

  /** Chooses Marta and types `pin` with taps, then taps Authorise; the box refuses `refusal` a
   * moment later, as over a network. */
  async function tappedRefusal(refusal: Record<string, unknown>) {
    const cancelItem = vi.fn(
      () => new Promise((_, reject) => setTimeout(() => reject(refusal), 30)),
    );
    const el = await tableWithSentWine({
      previewAdjustment: needsPin(),
      listApprovers: martaOnly(),
      cancelItem,
    });
    await askedForPin(el);
    const step = approval(el)!;
    await userEvent.click(page.getByRole("combobox", { name: /Who approves/ }));
    await userEvent.click(page.getByRole("option", { name: "Marta", exact: true }));
    for (const digit of "19")
      await userEvent.click(
        step
          .shadowRoot!.querySelector("till-numeric-pad")!
          .shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!,
      );
    await userEvent.click(step.shadowRoot!.querySelector<HTMLElement>(".authorize")!);
    await expect.poll(() => cancelItem.mock.calls.length).toBe(1);
    await expect.poll(() => step.shadowRoot!.querySelector('[role="alert"]')).not.toBeNull();
    // The browser drops focus from a control disabled under it only when it next draws.
    for (let frame = 0; frame < 3; frame++)
      await new Promise((resolve) => requestAnimationFrame(resolve));
    return { el, step };
  }

  it("keeps focus on the pad after a wrong PIN sent by tapping Authorise, so Escape still closes the sheet", async () => {
    const { el, step } = await tappedRefusal({ code: "pin.invalid" });
    expect(
      composedContains(step.shadowRoot!.querySelector("till-numeric-pad")!, deepActiveElement()),
    ).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => cancelSheet(el)).toBeNull();
  });

  it("puts focus on Who approves after a tapped Authorise makes the approver wait, so Escape still closes the sheet", async () => {
    const { el, step } = await tappedRefusal({ code: "pin.throttled", retryAfterSeconds: 30 });
    expect(
      composedContains(step.shadowRoot!.querySelector("wt-combobox")!, deepActiveElement()),
    ).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => cancelSheet(el)).toBeNull();
  });

  it("on a sideways phone scrolls the wrong PIN's line and red dots into view, cutting no key row with the buttons", async () => {
    await page.viewport(844, 390);
    try {
      const { el, step } = await tappedRefusal({ code: "pin.invalid" });
      await frames();
      const rows = stepSheet(el).shadowRoot!.querySelector<HTMLElement>(".rows")!;
      const view = rows.getBoundingClientRect();
      const line = step.shadowRoot!.querySelector(".pin-line")!.getBoundingClientRect();
      const dots = step.shadowRoot!.querySelector(".pin-dots")!.getBoundingClientRect();
      const { actions, keys } = stepBoxes(el);
      const at = JSON.stringify({ view, line, dots, actions, keys, scrollTop: rows.scrollTop });
      expect(
        step.shadowRoot!.querySelectorAll(".pin-dots[data-wrong] [data-pin-dot]"),
      ).toHaveLength(2);
      expect(rows.scrollTop, at).toBeGreaterThan(0);
      expect(line.top, at).toBeGreaterThanOrEqual(view.top - 0.5);
      expect(dots.bottom, at).toBeLessThanOrEqual(actions.top + 0.5);
      for (const key of keys)
        expect(key.bottom <= actions.top + 0.5 || key.top >= actions.top - 0.5, at).toBe(true);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it.each([
    [1280, 800],
    [1280, 720],
    [390, 844],
    [844, 390],
  ])(
    "at %i × %i cuts no key row with the buttons while the approver waits out too many wrong PINs",
    async (width, height) => {
      await page.viewport(width, height);
      try {
        const { el, step } = await tappedRefusal({ code: "pin.throttled", retryAfterSeconds: 30 });
        await frames();
        const rows = stepSheet(el).shadowRoot!.querySelector<HTMLElement>(".rows")!;
        const { actions, keys } = stepBoxes(el);
        const at = JSON.stringify({ actions, keys, scrollTop: rows.scrollTop });
        if (width === 1280) expect(stepSheet(el).hasAttribute("data-sheet-panel")).toBe(true);
        expect(shownRefusal(step), at).toMatch(/ 30 s$/);
        for (const key of keys)
          expect(key.bottom <= actions.top + 0.5 || key.top >= actions.top - 0.5, at).toBe(true);
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  it.each([
    ["while the approver waits", { code: "pin.throttled", retryAfterSeconds: 30 }],
    ["after a wrong PIN", { code: "pin.invalid" }],
  ])(
    "cuts no key row with the buttons when the till turns to a sideways phone %s",
    async (_, refusal) => {
      await page.viewport(1280, 800);
      try {
        const { el, step } = await tappedRefusal(refusal);
        await frames();
        expect(stepSheet(el).hasAttribute("data-sheet-panel")).toBe(true);
        await page.viewport(844, 390);
        await expect.poll(() => stepSheet(el).hasAttribute("data-sheet-panel")).toBe(false);
        const panel = stepSheet(el).shadowRoot!.querySelector(".sheet")!;
        await Promise.all(panel.getAnimations().map((animation) => animation.finished));
        await frames(4);
        const rows = stepSheet(el).shadowRoot!.querySelector<HTMLElement>(".rows")!;
        const { actions, keys } = stepBoxes(el);
        const at = JSON.stringify({ actions, keys, scrollTop: rows.scrollTop });
        expect(step.shadowRoot!.querySelector('[role="alert"]')!.textContent, at).not.toBe("");
        for (const key of keys)
          expect(key.bottom <= actions.top + 0.5 || key.top >= actions.top - 0.5, at).toBe(true);
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  it("leaves the rows where the person scrolled them when the till resizes after a typed digit cleared the wrong PIN", async () => {
    await page.viewport(844, 390);
    try {
      const { el, step } = await tappedRefusal({ code: "pin.invalid" });
      await frames();
      await typeApproverPin(step, "5");
      expect(step.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
      const rows = stepSheet(el).shadowRoot!.querySelector<HTMLElement>(".rows")!;
      const before = stepBoxes(el);
      const key = before.keys.find(({ bottom }) => bottom > before.actions.top) ?? before.keys[0]!;
      rows.scrollTop += key.top + key.height / 2 - before.actions.top;
      await frames();
      const scrolled = rows.scrollTop;
      const height = rows.clientHeight;
      await page.viewport(844, 396);
      await frames(4);
      expect(rows.clientHeight).not.toBe(height);
      const { actions, keys } = stepBoxes(el);
      const at = JSON.stringify({ actions, keys, scrolled, scrollTop: rows.scrollTop });
      expect(
        keys.some(({ top, bottom }) => top < actions.top && bottom > actions.top),
        at,
      ).toBe(true);
      expect(rows.scrollTop, at).toBe(scrolled);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("on a 390 × 844 phone leaves room under what is approved, the dish row whole above the step", async () => {
    await page.viewport(390, 844);
    try {
      const el = await tableWithSentWine({
        previewAdjustment: needsPin(),
        listApprovers: martaOnly(),
      });
      await askedForPin(el);
      const panel = stepSheet(el).shadowRoot!.querySelector(".sheet")!;
      await Promise.all(panel.getAnimations().map((animation) => animation.finished));
      await frames(4);
      const dish = panelOf(el).shadowRoot!.querySelector("li[data-open]")!.getBoundingClientRect();
      const sheet = panel.getBoundingClientRect();
      const what = cancelSheet(el)!
        .shadowRoot!.querySelector("[data-approval-what]")!
        .getBoundingClientRect();
      const who = approval(el)!.shadowRoot!.querySelector("wt-combobox")!.getBoundingClientRect();
      const at = JSON.stringify({ dish, sheet, what, who });
      expect(dish.top, at).toBeGreaterThanOrEqual(0);
      expect(dish.bottom, at).toBeLessThanOrEqual(sheet.top);
      expect(who.top - what.bottom, at).toBeGreaterThanOrEqual(8);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  /** The step's parts, where they are drawn now. */
  function stepBoxes(el: TillApp) {
    const sheetRoot = stepSheet(el).shadowRoot!;
    const root = approval(el)!.shadowRoot!;
    const pad = root.querySelector("till-numeric-pad")!.shadowRoot!;
    return {
      sheet: sheetRoot.querySelector(".sheet")!.getBoundingClientRect(),
      heading: sheetRoot.querySelector("h2")!.getBoundingClientRect(),
      actions: root.querySelector(".step-actions")!.getBoundingClientRect(),
      bar: root.querySelector("wt-foot-button-bar")!.getBoundingClientRect(),
      who: root.querySelector("wt-combobox")!.getBoundingClientRect(),
      pad: pad.querySelector<HTMLElement>(".pad")!,
      keys: [...pad.querySelectorAll("[data-key]")].map((key) => key.getBoundingClientRect()),
    };
  }
  const frames = async (count = 2) => {
    for (let frame = 0; frame < count; frame++)
      await new Promise((resolve) => requestAnimationFrame(resolve));
  };

  it("at 1280 × 800 keeps the step nobody can approve in the side panel, at the Why? step's left edge", async () => {
    await page.viewport(1280, 800);
    const el = await tableWithSentWine({
      previewAdjustment: needsPin(),
      listApprovers: vi.fn().mockResolvedValue([]),
    });
    await openCancelSheet(el);
    await tapInSheet(el, '[data-answer="cancel.started_no_charge"]');
    await frames();
    expect(stepSheet(el).hasAttribute("data-sheet-panel")).toBe(true);
    const sheetBox = () =>
      stepSheet(el).shadowRoot!.querySelector(".sheet")!.getBoundingClientRect();
    const whyLeft = sheetBox().left;
    await tapInSheet(el, `[data-reason="${cancelReason.id}"]`);
    await expect.poll(() => approval(el)).not.toBeNull();
    await expect
      .poll(() =>
        approval(el)!.shadowRoot!.querySelector(".empty-read-message")?.textContent?.trim(),
      )
      .toBe(t("override.no_supervisors"));
    await frames(4);
    expect(stepSheet(el).hasAttribute("data-sheet-panel")).toBe(true);
    expect(sheetBox().left).toBe(whyLeft);
  });

  it("moves the step to the bottom when the till turns to a sideways phone and back beside the dish when it turns back", async () => {
    await page.viewport(1280, 800);
    try {
      const el = await tableWithSentWine({
        previewAdjustment: needsPin(),
        listApprovers: martaOnly(),
      });
      await askedForPin(el);
      await expectApprovalStepFollowsTheScreen(cancelSheet(el)!);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("draws what is being approved in the muted colour of the sheets' other muted lines", async () => {
    const el = await tableWithSentWine({
      previewAdjustment: needsPin(),
      listApprovers: martaOnly(),
    });
    await askedForPin(el);
    const what = cancelSheet(el)!.shadowRoot!.querySelector("[data-approval-what]")!;
    const muted = document.createElement("span");
    muted.style.color = "var(--wt-color-text-muted)";
    cancelSheet(el)!.shadowRoot!.append(muted);
    try {
      expect(getComputedStyle(what).color).toBe(getComputedStyle(muted).color);
      expect(getComputedStyle(what).color).not.toBe(getComputedStyle(stepSheet(el)).color);
    } finally {
      muted.remove();
    }
  });

  it("on a sideways phone keeps the buttons at the sheet's foot with nothing below them, Who approves clear of the heading", async () => {
    await page.viewport(844, 390);
    try {
      const el = await tableWithSentWine({
        previewAdjustment: needsPin(),
        listApprovers: martaOnly(),
      });
      await askedForPin(el);
      const step = approval(el)!;
      await userEvent.click(page.getByRole("combobox", { name: /Who approves/ }));
      await userEvent.click(page.getByRole("option", { name: "Marta", exact: true }));
      await typeApproverPin(step, "19");
      await frames();
      const shown = stepBoxes(el);
      const at = JSON.stringify(shown);
      expect(Math.abs(shown.actions.bottom - shown.sheet.bottom), at).toBeLessThanOrEqual(1);
      expect(shown.who.top, at).toBeGreaterThanOrEqual(shown.heading.bottom);

      const rows = stepSheet(el).shadowRoot!.querySelector<HTMLElement>(".rows")!;
      expect(rows.scrollHeight, "the step scrolls").toBeGreaterThan(rows.clientHeight);
      rows.scrollTop = rows.scrollHeight;
      await frames();
      const end = stepBoxes(el);
      const atEnd = JSON.stringify(end);
      expect(Math.abs(end.actions.bottom - end.sheet.bottom), atEnd).toBeLessThanOrEqual(1);
      for (const key of end.keys) expect(key.bottom, atEnd).toBeLessThanOrEqual(end.actions.top);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ] as const)
    it(`draws the whole of the pad's focus ring above the button row at ${width} × ${height}`, async () => {
      await page.viewport(width, height);
      try {
        const el = await tableWithSentWine({
          previewAdjustment: needsPin(),
          listApprovers: martaOnly(),
        });
        await askedForPin(el);
        await expect.poll(() => approval(el)!.matches(":focus-within")).toBe(true);
        await userEvent.keyboard("{ArrowDown}");
        await expect.element(page.getByRole("option", { name: "Marta" })).toBeVisible();
        await userEvent.keyboard("{Enter}");
        await frames();
        const { pad, bar, keys } = stepBoxes(el);
        expect(pad.matches(":focus-visible")).toBe(true);
        const ring = getComputedStyle(pad);
        expect(parseFloat(ring.outlineWidth)).toBeGreaterThan(0);
        const ringBottom =
          pad.getBoundingClientRect().bottom +
          parseFloat(ring.outlineOffset) +
          parseFloat(ring.outlineWidth);
        expect(ringBottom).toBeLessThanOrEqual(bar.top);
        for (const key of keys) expect(key.height).toBeCloseTo(52, 0);
        expect(keys[3]!.top - keys[0]!.bottom).toBeCloseTo(8, 0);
      } finally {
        await page.viewport(1280, 900);
      }
    });

  it("closes the sheet on Escape at the PIN step with nothing typed, sending nothing, focus back on the order", async () => {
    const cancelItem = vi.fn().mockResolvedValue({ revision: 2 });
    const el = await tableWithSentWine({
      previewAdjustment: needsPin(),
      listApprovers: martaOnly(),
      cancelItem,
    });
    await askedForPin(el);
    await expect.poll(() => approval(el)!.matches(":focus-within")).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => cancelSheet(el)).toBeNull();
    expect(cancelItem).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false).toBe(false);
    await expect.poll(() => panelOf(el).matches(":focus-within")).toBe(true);
  });

  it("lets an approver be chosen and a PIN typed and sent on a sideways phone", async () => {
    await page.viewport(844, 390);
    try {
      const cancelItem = vi.fn().mockResolvedValue({ revision: 2 });
      const el = await tableWithSentWine({
        previewAdjustment: needsPin(),
        listApprovers: martaOnly(),
        cancelItem,
      });
      await askedForPin(el);
      const step = approval(el)!;
      await expect.poll(() => stepSheet(el).hasAttribute("data-sheet-panel")).toBe(false);
      await userEvent.click(page.getByRole("combobox", { name: /Who approves/ }));
      await userEvent.click(page.getByRole("option", { name: "Marta", exact: true }));
      for (const digit of "5678")
        await userEvent.click(
          step
            .shadowRoot!.querySelector("till-numeric-pad")!
            .shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!,
        );
      await userEvent.click(step.shadowRoot!.querySelector<HTMLElement>(".authorize")!);
      await expect.poll(() => cancelItem.mock.calls.length).toBe(1);
      expect(sentBody(cancelItem, 0)).toMatchObject({ approver: { personId: "m-1", pin: "5678" } });
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("sends one of a row's dishes, naming every line of the row", async () => {
    const twoDishes = {
      ...orders,
      ungrouped: [...orders.ungrouped, row("line-2", "Vino", "1.000", { lineNo: 2 })],
    };
    const cancelItem = vi.fn().mockResolvedValue({ revision: 2 });
    const el = await tableWithSentWine({
      getTabLines: vi.fn().mockResolvedValue({
        lines: [sentWine, { ...sentWine, id: "line-2", lineNo: 2 }],
        revision: 1,
      }),
      readCurrentOrders: vi.fn().mockResolvedValue(twoDishes),
      getCancellation: vi.fn(waitingReads()),
      cancelItem,
    });
    emitCancelItem(el, { lineId: "line-1", lineIds: ["line-1", "line-2"] });
    await expect.poll(() => cancelSheet(el)).not.toBeNull();
    await tapInSheet(el, '[data-answer="cancel.off_bill"]');
    await tapInSheet(el, "[data-no-reason]");
    await expect.poll(() => cancelSheet(el)).toBeNull();
    expect(sentBody(cancelItem, 0)).toMatchObject({
      lineIds: ["line-1", "line-2"],
      quantity: "1",
    });
    expect(cancelItem).toHaveBeenCalledOnce();
    expect(cancelItem.mock.calls[0]![1]).toBe("line-1");
  });
});
