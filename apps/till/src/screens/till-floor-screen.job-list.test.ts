import { expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { seated, table, zone } from "../../test/party-app-fixture.js";
import type { TableSignal } from "@waitron/shared";
import { mountWidget } from "../widgets/test-helpers.js";
import type { TillFloorScreen } from "./till-floor-screen.js";

const now = Date.parse("2026-11-28T12:00:00Z");
const ready: TableSignal = {
  kind: "ready",
  byStation: [
    {
      stationId: "bar",
      stationName: "Bar",
      count: 2,
      oldestReadyAt: new Date(now - 120_000).toISOString(),
      readyWarningAfterMinutes: 3,
      collection: {
        dishes: [{ name: "Lager", quantity: "2.000" }],
        items: [{ lineId: "lager", quantity: "2.000" }],
      },
    },
  ],
};

it("keeps opening the table and collecting its dishes on separate keyboard targets", async () => {
  const markServed = vi.fn().mockResolvedValue({ revision: 4 });
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [seated({ signals: [ready] })],
    zones: [zone],
    useFloorFooter: true,
    canCollectFloorJobs: true,
    api: { markServed } as unknown as TillFloorScreen["api"],
    now,
  });
  const opened = vi.fn();
  el.addEventListener("open-table", opened);
  await expect.element(page.getByText("2 Lager")).toBeVisible();
  const row = page.getByRole("button", { name: /4.*2 Lager/ });
  (row.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  expect(opened).toHaveBeenCalledOnce();
  await userEvent.tab();
  await userEvent.keyboard(" ");
  expect(markServed).toHaveBeenCalledOnce();
  expect(opened).toHaveBeenCalledOnce();
});

it("ticks the minutes of a second job even when collection leads the same table", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(now);
  try {
    const bill: TableSignal = {
      kind: "bill_requested",
      requestedAt: new Date(now - 109_000).toISOString(),
    };
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      tables: [seated({ signals: [ready, bill] }), table({ id: "t5", label: "5" })],
      zones: [zone],
      useFloorFooter: true,
    });
    const pay = () => page.getByRole("button", { name: /wants to pay/i }).element();
    expect((await pay()).textContent).toContain("1 min");
    await vi.advanceTimersByTimeAsync(11_000);
    await el.updateComplete;
    expect((await pay()).textContent).toContain("2 min");
  } finally {
    vi.useRealTimers();
  }
});

it("paints a collection row with its own station’s warning once its wait reaches the limit", async () => {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [seated({ signals: [ready] })],
    zones: [zone],
    useFloorFooter: true,
    now,
  });
  const row = el.shadowRoot!.querySelector<HTMLElement>('[data-job="ready"]')!;
  const edge = () => getComputedStyle(row).borderInlineStartColor;
  expect(getComputedStyle(row).borderInlineStartWidth).toBe("6px");
  const fresh = edge();
  el.now = now + 60_000;
  await el.updateComplete;
  expect(edge()).not.toBe(fresh);
  expect(row.textContent).toContain("3 min");
});

it("uses the approved title size and clears with the warning colour", async () => {
  const clearing = table({
    id: "t6",
    label: "6",
    condition: "needs_clearing",
    signals: [{ kind: "needs_clearing", since: new Date(now - 180_000).toISOString() }],
  });
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [seated({ signals: [ready] }), clearing],
    zones: [zone],
    useFloorFooter: true,
    now: now + 60_000,
  });
  const root = el.shadowRoot!;
  const warning = root.querySelector('[data-job="ready"]')!;
  const clear = root.querySelector('[data-job="clearing"]')!;
  expect.soft(getComputedStyle(clear.querySelector(".floor-job-title")!).fontSize).toBe("16px");
  expect(getComputedStyle(clear).borderInlineStartColor).toBe(
    getComputedStyle(warning).borderInlineStartColor,
  );
});
