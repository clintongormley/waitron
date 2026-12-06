import { render } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { en, type StringKey } from "../i18n/strings.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { CounterListRefresh } from "./counter-list-refresh.js";

let previous = currentLocale();
beforeEach(() => {
  previous = currentLocale();
  setLocale("en");
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  setLocale(previous);
});

function refresher(api: {
  listWorkingOrders: () => Promise<unknown>;
  listCounterWaiting: () => Promise<unknown>;
}) {
  const host = document.createElement("div");
  const refresh: CounterListRefresh = new CounterListRefresh({
    api: () => api as never,
    operatorSession: () => 1,
    installWaiting: () => {},
    installHeld: () => {},
    requestUpdate: () => render(refresh.renderRefreshNotices(), host),
  });
  render(refresh.renderRefreshNotices(), host);
  return { refresh, host };
}

const failing = () => vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));

function active(host: HTMLElement): HTMLElement[] {
  return Array.from(host.querySelectorAll<HTMLElement>("[data-refresh-notice][data-active]"));
}

describe("the Counter's list refresh notices", () => {
  it("says in one notice that both lists could not refresh, with one Try now that retries both", async () => {
    const listWorkingOrders = failing();
    const listCounterWaiting = failing();
    const { refresh, host } = refresher({ listWorkingOrders, listCounterWaiting });
    await refresh.refreshAfterWrite("held", "refresh.held");
    await refresh.refreshAfterWrite("waiting", "refresh.waiting");

    expect(active(host)).toHaveLength(1);
    expect(host.textContent).toContain(t("refresh.both"));
    expect(host.textContent).not.toContain(t("refresh.held"));
    expect(host.textContent).not.toContain(t("refresh.waiting"));
    const buttons = host.querySelectorAll<HTMLElement>("[data-refresh-retry]");
    expect(buttons).toHaveLength(1);

    listWorkingOrders.mockResolvedValue([]);
    listCounterWaiting.mockResolvedValue([]);
    buttons[0]!.click();
    await vi.waitFor(() => expect(active(host)).toHaveLength(0));
    expect(listWorkingOrders).toHaveBeenCalledTimes(2);
    expect(listCounterWaiting).toHaveBeenCalledTimes(2);
  });

  it("keeps a list's own notice when only that list failed", async () => {
    const { refresh, host } = refresher({
      listWorkingOrders: vi.fn().mockResolvedValue([]),
      listCounterWaiting: failing(),
    });
    await refresh.refreshAfterWrite("held", "refresh.held");
    await refresh.refreshAfterWrite("waiting", "refresh.waiting_after_place");

    expect(active(host).map((notice) => notice.dataset.refreshNotice)).toEqual(["waiting"]);
    expect(host.textContent).toContain(t("refresh.waiting_after_place"));
  });

  it("shows the sooner of the two countdowns", async () => {
    const { refresh, host } = refresher({
      listWorkingOrders: failing(),
      listCounterWaiting: failing(),
    });
    await refresh.refreshAfterWrite("held", "refresh.held");
    await vi.advanceTimersByTimeAsync(2000);
    await refresh.refreshAfterWrite("waiting", "refresh.waiting");

    expect(host.querySelector(".refresh-countdown")!.textContent).toContain(
      t("refresh.retry_in").replace("{n}", "3"),
    );
  });

  // The held list's action is named when it has one, else the waiting list's: either happened.
  const merged: [StringKey, StringKey, StringKey][] = [
    ["refresh.held_after_park", "refresh.waiting", "refresh.both_after_park"],
    ["refresh.held_after_sale", "refresh.waiting_after_sale", "refresh.both_after_sale"],
    ["refresh.held_after_move", "refresh.waiting", "refresh.both_after_bill_move"],
    ["refresh.held", "refresh.waiting_after_place", "refresh.both_after_place"],
    ["refresh.held", "refresh.waiting_after_hand_over", "refresh.both_after_hand_over"],
    ["refresh.held", "refresh.waiting_after_move", "refresh.both_after_dishes_move"],
    ["refresh.held_after_park", "refresh.waiting_after_place", "refresh.both_after_park"],
  ];
  it.each(merged)("after %s and %s says %s", async (heldKey, waitingKey, expected) => {
    const { refresh, host } = refresher({
      listWorkingOrders: failing(),
      listCounterWaiting: failing(),
    });
    await refresh.refreshAfterWrite("held", heldKey);
    await refresh.refreshAfterWrite("waiting", waitingKey);

    expect(host.querySelector("[data-active] .refresh-message")!.textContent).toBe(t(expected));
  });

  it("words the merged notices in English", () => {
    expect(en["refresh.both"]).toBe("The lists of parked and waiting orders could not refresh.");
    expect(en["refresh.both_after_sale"]).toBe(
      "The sale was recorded, but the lists of parked and waiting orders could not refresh.",
    );
  });
});
