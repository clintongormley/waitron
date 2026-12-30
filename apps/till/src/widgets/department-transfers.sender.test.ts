import { slideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { TillApi } from "../api/client.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { TillDepartmentTransfers } from "./department-transfers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";

const sent: DepartmentTransfer = {
  id: "sent-one",
  tabId: "tab-one",
  sourceDepartmentId: "deli",
  destinationDepartmentId: "restaurant",
  senderId: "ana",
  resolvedBy: null,
  destinationZoneId: null,
  status: "pending",
  reason: null,
  createdAt: "2026-10-07T09:00:00Z",
  resolvedAt: null,
  revision: 0,
};
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
afterEach(cleanupWidgets);
async function mount(
  rows: DepartmentTransfer[] = [],
  refused = false,
  silent?: (signal: AbortSignal | undefined) => void,
) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const api = new TillApi("", async (url, init) => {
    calls.push({
      url: String(url),
      method: String(init?.method),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    if (init?.method === "POST" && silent) {
      silent(init.signal ?? undefined);
      return new Promise<Response>(() => {});
    }
    if (init?.method === "POST")
      return refused
        ? json(
            {
              error: String(url).endsWith("withdraw")
                ? { code: "department_transfer.not_pending", params: { requestId: sent.id } }
                : {
                    code: "management.request_invalid",
                    params: { field: "destinationDepartmentId" },
                  },
            },
            409,
          )
        : json({ ...sent, status: String(url).endsWith("withdraw") ? "withdrawn" : "pending" });
    return json({ destinations: [{ id: "restaurant", name: "Restaurant" }] });
  });
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    currentTabId: "tab-one",
    currentTabLabel: "Tab 12 — Lunch",
    snapshot: {
      incoming: [],
      sent: rows,
      receivingAllowed: false,
      notifications: [],
      error: undefined,
    },
  });
  return { el, calls };
}
function click(el: TillDepartmentTransfers, selector: string) {
  const target = el.shadowRoot!.querySelector<HTMLElement>(selector);
  expect(target, selector).not.toBeNull();
  (target!.matches("wt-menu-row,wt-answer-row")
    ? target!.shadowRoot!.querySelector("button")!
    : target!
  ).click();
}
async function openWithdrawal(el: TillDepartmentTransfers) {
  await el.shadowRoot!.querySelector("wt-step-sheet")!.updateComplete;
  await slidIn(slideOf(el).sheet);
  click(el, "[data-sent=sent-one] wt-answer-row");
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 410));
}
const ask = "[data-ask=restaurant]";
async function begin(el: TillDepartmentTransfers) {
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(ask)).not.toBeNull());
  await new Promise((resolve) => setTimeout(resolve, 410));
}
it("ignores an opening tap then sends the selected order with one press", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(0);
  onTestFinished(() => {
    clock.mockRestore();
  });
  const { el, calls } = await mount();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-menu-row")?.label).toBe("Ask Restaurant"),
  );
  expect(el.shadowRoot!.textContent).toContain("Tab 12 — Lunch");
  expect(
    el.shadowRoot!.querySelector("[data-ask] wt-icon[slot=leading]")?.getAttribute("name"),
  ).toBe("menu-open");
  clock.mockReturnValue(399);
  click(el, ask);
  expect(calls.filter((c) => c.method === "POST")).toEqual([]);
  clock.mockReturnValue(400);
  click(el, ask);
  await vi.waitFor(() =>
    expect(calls.filter((c) => c.method === "POST")).toEqual([
      {
        url: "/api/working-orders/tab-one/department-transfers",
        method: "POST",
        body: { destinationDepartmentId: "restaurant" },
      },
    ]),
  );
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(ask)).toBeNull());
  expect(calls.filter((c) => c.method === "GET").map((c) => c.url)).toEqual([
    "/api/department-transfers/destinations",
  ]);
});
it("shows why no destination can be chosen", async () => {
  const { el } = await mount([sent]);
  const read = vi
    .spyOn(el.api, "listDepartmentTransferDestinations")
    .mockResolvedValue({ destinations: [] });
  el.currentTabId = "another";
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain("No other department can take it."),
  );
  expect(read).toHaveBeenCalledOnce();
  expect(el.shadowRoot!.querySelector(ask)).toBeNull();
  expect(deepActiveElement()?.localName).not.toBe("h3");
});
it.each([
  ["pending", "This order is already waiting for another department."],
  ["tab_unavailable", "This bill is no longer available for transfer."],
])("explains a refused transfer request (%s)", async (reason, message) => {
  const { el } = await mount();
  vi.spyOn(el.api, "requestDepartmentTransfer").mockRejectedValueOnce({
    code: `department_transfer.${reason}`,
    tabId: sent.tabId,
  });
  await begin(el);
  click(el, ask);
  await expect
    .poll(() => el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim())
    .toBe(message);
  const changed = vi.fn();
  el.addEventListener("transfer-changed", changed);
  el.snapshot = { ...el.snapshot, sent: [sent] };
  await el.updateComplete;
  expect(changed).not.toHaveBeenCalled();
});

it("explains when a transfer request disappears before withdrawal", async () => {
  const { el } = await mount([sent]);
  vi.spyOn(el.api, "withdrawDepartmentTransfer").mockRejectedValueOnce({
    code: "department_transfer.not_found",
    requestId: sent.id,
  });
  await openWithdrawal(el);
  click(el, "[data-withdraw-transfer]");
  await expect
    .poll(() => el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim())
    .toBe("This transfer request no longer exists.");
});

it("a refused request keeps the destination available to retry", async () => {
  const { el, calls } = await mount([], true);
  await begin(el);
  click(el, ask);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim()).toBeTruthy(),
  );
  expect(el.shadowRoot!.querySelector("wt-menu-row")?.disabled).toBe(false);
  click(el, ask);
  await vi.waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(2));
});
it("pending sender history allows withdrawal and prevents another request for that tab", async () => {
  const { el, calls } = await mount([sent]);
  expect(el.shadowRoot!.querySelector(ask)).toBeNull();
  await openWithdrawal(el);
  click(el, ".heading-back");
  await el.updateComplete;
  expect(calls).toEqual([]);
  let changed = 0;
  el.addEventListener("transfer-changed", () => changed++);
  await openWithdrawal(el);
  click(el, "[data-withdraw-transfer]");
  await vi.waitFor(() => expect(changed).toBe(1));
  expect(calls).toEqual([
    { url: "/api/department-transfers/sent-one/withdraw", method: "POST", body: null },
  ]);
  el.snapshot = { ...el.snapshot, sent: [{ ...sent, status: "declined", reason: "Closing soon" }] };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-withdraw-transfer]")).toBeNull();
  el.currentTabId = undefined;
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toContain("Closing soon");
  el.currentTabId = "tab-one";
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(ask)).not.toBeNull());
});
it("changing the current tab retires request controls so a departed row cannot submit", async () => {
  const { el, calls } = await mount();
  await begin(el);
  const save = el.shadowRoot!.querySelector<HTMLElement>(ask)!;
  Object.assign(el, { currentTabId: "tab-two", currentTabLabel: "Tab 13" });
  await el.updateComplete;
  save.shadowRoot!.querySelector("button")!.click();
  expect(calls.filter((c) => c.method === "POST")).toEqual([]);
  expect(el.shadowRoot!.querySelector(ask)).toBeNull();
});

it("a successful request stays pending locally while its durable queue refresh is still outstanding", async () => {
  const { el, calls } = await mount();
  await begin(el);
  click(el, ask);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(ask)).toBeNull());
  expect(el.shadowRoot!.querySelector("wt-answer-row")?.label).toContain("Transfer pending");
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  el.open = false;
  el.snapshot = { ...el.snapshot, sent: [{ ...sent, status: "declined" }] };
  await el.updateComplete;
  el.snapshot = { ...el.snapshot, sent: [] };
  el.open = true;
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(ask)).not.toBeNull());
});

it("an earlier tab's late transfer leaves the next tab's request open", async () => {
  const { el } = await mount();
  let answer!: (row: DepartmentTransfer) => void;
  const request = vi
    .spyOn(el.api, "requestDepartmentTransfer")
    .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const changed = vi.fn();
  el.addEventListener("transfer-changed", changed);
  await begin(el);
  click(el, ask);
  expect(request).toHaveBeenCalledOnce();
  Object.assign(el, { currentTabId: "tab-two", currentTabLabel: "Tab 13" });
  await el.updateComplete;
  await begin(el);
  answer(sent);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(ask)).not.toBeNull();
  expect(changed).not.toHaveBeenCalled();
});

it("a destination read can be cancelled and a late reply cannot repopulate a reopened request", async () => {
  let answer!: (response: Response) => void;
  let signal: AbortSignal | undefined;
  let reads = 0;
  const api = new TillApi("", async (_, init) => {
    if (++reads === 1) {
      signal = init?.signal ?? undefined;
      return new Promise<Response>((resolve) => {
        answer = resolve;
      });
    }
    return json({ destinations: [{ id: "restaurant", name: "Restaurant" }] });
  });
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    currentTabId: "tab-one",
    snapshot: {
      incoming: [],
      sent: [],
      notifications: [],
      receivingAllowed: false,
      error: undefined,
    },
  });
  await el.updateComplete;
  el.addEventListener("close-transfers", () => {
    el.open = false;
  });
  click(el, ".heading-back");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(ask)).toBeNull());
  expect(signal?.aborted).toBe(true);
  el.open = true;
  await begin(el);
  answer(json({ destinations: [{ id: "departed", name: "Departed department" }] }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect([...el.shadowRoot!.querySelectorAll("wt-menu-row")].map((row) => row.label)).toEqual([
    "Ask Restaurant",
  ]);
});
it("a refused withdrawal keeps the pending request actionable and displays its refusal", async () => {
  const { el, calls } = await mount([sent], true);
  const refresh = vi.fn();
  el.addEventListener("refresh-transfers", refresh);
  await openWithdrawal(el);
  click(el, "[data-withdraw-transfer]");
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  await expect
    .poll(() => el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim())
    .toBe("This transfer request is no longer pending.");
  expect(refresh).toHaveBeenCalledOnce();
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-withdraw-transfer]")!
      .disabled,
  ).toBe(false);
  click(el, ".heading-back");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-answer-row")?.label).toContain("Transfer pending");
});

it.each([
  ["en", "restaurant", "Restaurant cannot take this order."],
  ["en", "deli", "That department has no usable receiving desk."],
  ...["ca-ES", "ca-ES-valencia", "gl-ES"].map(
    (locale) => [locale, "restaurant", undefined] as const,
  ),
] as const)("shows a desk refusal in %s for %s", async (locale, departmentId, message) => {
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  setLocale(locale);
  const api = new TillApi("", async (_, init) =>
    init?.method === "POST"
      ? json(
          { error: { code: "department_transfer.desk_unavailable", params: { departmentId } } },
          409,
        )
      : json({ destinations: [{ id: "restaurant", name: "Restaurant" }] }),
  );
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    currentTabId: "tab-one",
    snapshot: {
      incoming: [],
      sent: [],
      notifications: [],
      receivingAllowed: false,
      error: undefined,
    },
  });
  await begin(el);
  click(el, ask);
  await expect
    .poll(() => el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim())
    .toBe(message ?? t("department_transfer.cannot_receive").replace("{department}", "Restaurant"));
  expect(el.shadowRoot!.querySelector("wt-menu-row")?.label).toContain("Restaurant");
});
it("disconnecting clears a local request acknowledgement before the widget is reused", async () => {
  const { el } = await mount();
  await begin(el);
  click(el, ask);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-sent=sent-one]")).not.toBeNull(),
  );
  const parent = el.parentElement!;
  el.remove();
  parent.appendChild(el);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-sent=sent-one]")).toBeNull();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(ask)).not.toBeNull());
});

it("withdraws a just-sent request before polling and immediately permits a new destination", async () => {
  const { el } = await mount();
  await begin(el);
  click(el, ask);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-sent=sent-one]")).not.toBeNull(),
  );
  expect(el.snapshot.sent).toEqual([]);
  expect(el.shadowRoot!.querySelector(ask)).toBeNull();
  await openWithdrawal(el);
  click(el, "[data-withdraw-transfer]");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(ask)).not.toBeNull());
  expect(el.shadowRoot!.querySelector("[data-withdraw-transfer]")).toBeNull();
});

it("a failed destination read shows the shared failed-load panel and its Retry offers the destinations", async () => {
  let reads = 0;
  const api = new TillApi("", async () =>
    ++reads === 1
      ? json({ error: { code: "server.internal", params: {} } }, 500)
      : json({ destinations: [{ id: "restaurant", name: "Restaurant" }] }),
  );
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    currentTabId: "tab-one",
    currentTabLabel: "Tab 12 — Lunch",
    snapshot: {
      incoming: [],
      sent: [],
      receivingAllowed: false,
      notifications: [],
      error: undefined,
    },
  });
  const notice = () =>
    el.shadowRoot!.querySelector<HTMLElement>(".first-read-notice[data-first-read-failed]");
  await vi.waitFor(() =>
    expect(notice()?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      t("department_transfer.destinations_read_failed"),
    ),
  );
  click(el, ".first-read-notice [data-first-read-retry]");
  await vi.waitFor(() => expect(notice()).toBeNull());
  expect(reads).toBe(2);
  expect(el.shadowRoot!.querySelector("wt-menu-row")?.label).toBe("Ask Restaurant");
});

async function mountFailingDestinations(failure: () => Response, listError?: unknown) {
  let reads = 0;
  const api = new TillApi("", async () =>
    ++reads === 1 ? failure() : json({ destinations: [{ id: "restaurant", name: "Restaurant" }] }),
  );
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    currentTabId: "tab-one",
    currentTabLabel: "Tab 12 — Lunch",
    snapshot: {
      incoming: [],
      sent: [],
      receivingAllowed: false,
      notifications: [],
      error: listError,
    },
  });
  const button = (selector: string) =>
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(selector)!;
  await vi.waitFor(() => expect(reads).toBe(1));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[role=status][aria-label]")).toBeNull(),
  );
  return { el, button, reads: () => reads };
}

it("a request whose destinations failed to load offers no destination until Try again loads them", async () => {
  const { el, button, reads } = await mountFailingDestinations(() =>
    json({ error: { code: "server.internal", params: {} } }, 500),
  );
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector(".first-read-notice[data-first-read-failed]"),
    ).not.toBeNull(),
  );
  expect(button(ask)).toBeNull();
  expect(button(".heading-back").disabled).toBe(false);
  click(el, ".first-read-notice [data-first-read-retry]");
  await vi.waitFor(() => expect(button(ask).disabled).toBe(false));
  expect(reads()).toBe(2);
});

it("a request whose destinations cannot reach the box, under a list that cannot either, offers no destination", async () => {
  const { el, button, reads } = await mountFailingDestinations(() => {
    throw new TypeError("offline");
  }, new TypeError("offline"));
  await vi.waitFor(() => expect(button("[data-first-read-retry]").loading).toBe(false));
  expect(el.shadowRoot!.querySelector(".empty-read-message")).toBeNull();
  expect(el.shadowRoot!.querySelectorAll(".first-read-notice")).toHaveLength(1);
  expect(button(ask)).toBeNull();
  expect(button(".heading-back").disabled).toBe(false);
  click(el, '[data-stage="unreachable"] [data-first-read-retry]');
  await vi.waitFor(() => expect(button(ask).disabled).toBe(false));
  expect(reads()).toBe(2);
});

it.each(["send", "withdraw"])(
  "rereads after a silent %s and leaves the choice available",
  async (action) => {
    let signal: AbortSignal | undefined;
    const { el } = await mount(action === "send" ? [] : [sent], false, (received) => {
      signal = received;
    });
    const button = action === "send" ? ask : "[data-withdraw-transfer]";
    if (action === "send") await begin(el);
    else await openWithdrawal(el);
    const refresh = vi.fn();
    el.addEventListener("refresh-transfers", refresh);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      click(el, button);
      expect(signal).toBeInstanceOf(AbortSignal);
      await vi.advanceTimersByTimeAsync(150_000);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
        "The box did not answer.",
      );
      expect(signal?.aborted).toBe(true);
      expect(refresh).toHaveBeenCalledOnce();
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(button)?.disabled,
      ).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  },
);

it.each(["restaurant", "bar"])(
  "after a lost send reply confirms only the requested destination when %s is waiting",
  async (destinationDepartmentId) => {
    const { el } = await mount();
    await begin(el);
    const changed = vi.fn();
    el.addEventListener("transfer-changed", changed);
    const refresh = vi.fn();
    el.addEventListener("refresh-transfers", refresh);
    vi.spyOn(el.api, "requestDepartmentTransfer")
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockRejectedValueOnce({ code: "department_transfer.pending", tabId: sent.tabId });
    click(el, ask);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent).toContain(
        "The box did not answer.",
      ),
    );
    click(el, ask);
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    el.snapshot = { ...el.snapshot, sent: [{ ...sent, tabId: "other" }] };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(ask)).not.toBeNull();
    el.snapshot = { ...el.snapshot, sent: [{ ...sent, destinationDepartmentId }] };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(ask)).toBeNull();
    el.snapshot = { ...el.snapshot };
    await el.updateComplete;
    if (destinationDepartmentId === "restaurant") {
      expect(changed).toHaveBeenCalledOnce();
      expect(changed.mock.calls[0]![0].detail).toMatchObject({
        requestId: sent.id,
        sentTo: "Restaurant",
      });
    } else expect(changed).not.toHaveBeenCalled();
  },
);
