import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { TillApi } from "../api/client.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { TillDepartmentTransfers } from "./department-transfers.js";
import { CODE_TABLES } from "../i18n/codes.js";
import {
  catalanScheduleAndTransfers,
  galicianScheduleAndTransfers,
} from "../i18n/strings/schedule-and-transfers.js";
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
async function mount(rows: DepartmentTransfer[] = [], refused = false) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const api = new TillApi("", async (url, init) => {
    calls.push({
      url: String(url),
      method: String(init?.method),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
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
  target!.click();
}
async function choose(el: TillDepartmentTransfers, value: string) {
  const field = el.shadowRoot!.querySelector("[name=destinationDepartmentId]")!;
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
async function begin(el: TillDepartmentTransfers) {
  click(el, "[data-request-transfer]");
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
        ?.disabled,
    ).toBe(false),
  );
}
it("requests the selected tab only after an explicit permitted destination choice", async () => {
  const { el, calls } = await mount();
  await begin(el);
  expect(el.shadowRoot!.textContent).toContain("Tab 12 — Lunch");
  click(el, "[data-save-transfer]");
  await el.updateComplete;
  expect(calls.filter((c) => c.method === "POST")).toEqual([]);
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>("[name=destinationDepartmentId]")!
      .error,
  ).toBe(EMPTY_REQUIRED);
  await choose(el, "unpermitted");
  expect(el.shadowRoot!.querySelector("wt-combobox")!.error).toBe(
    t("department_transfer.choose_department"),
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")!
      .disabled,
  ).toBe(true);
  await choose(el, "restaurant");
  click(el, "[data-save-transfer]");
  await vi.waitFor(() =>
    expect(calls.filter((c) => c.method === "POST")).toEqual([
      {
        url: "/api/working-orders/tab-one/department-transfers",
        method: "POST",
        body: { destinationDepartmentId: "restaurant" },
      },
    ]),
  );
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[name=destinationDepartmentId]")).toBeNull(),
  );
  expect(calls.filter((c) => c.method === "GET").map((c) => c.url)).toEqual([
    "/api/department-transfers/destinations",
  ]);
});
it("a heading takes focus neither when the window opens nor when Request transfer is pressed without taking focus", async () => {
  const { el } = await mount();
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  await dialog.updateComplete;
  await vi.waitFor(() => expect(dialog.shadowRoot!.querySelector("dialog")!.open).toBe(true));
  expect(deepActiveElement()?.localName).not.toBe("h3");
  await begin(el);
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
  await choose(el, "restaurant");
  click(el, "[data-save-transfer]");
  const actions =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
      "[data-transfer-actions]",
    )!;
  await expect.poll(() => actions.error).toBe(message);
});

it("explains when a transfer request disappears before withdrawal", async () => {
  const { el } = await mount([sent]);
  vi.spyOn(el.api, "withdrawDepartmentTransfer").mockRejectedValueOnce({
    code: "department_transfer.not_found",
    requestId: sent.id,
  });
  click(el, "[data-withdraw-transfer]");
  await expect
    .poll(() =>
      el
        .shadowRoot!.querySelector("wt-dialog")
        ?.shadowRoot?.querySelector(".footer > .form-message[role=alert]")
        ?.textContent?.trim(),
    )
    .toBe("This transfer request no longer exists.");
});

it("a refused request retains the destination and marks the field with a valid retry enabled", async () => {
  const { el, calls } = await mount([], true);
  await begin(el);
  await choose(el, "restaurant");
  click(el, "[data-save-transfer]");
  await vi.waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(1));
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "[name=destinationDepartmentId]",
      )!.error,
    ).not.toBe(""),
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { value: string }>("[name=destinationDepartmentId]")!
      .value,
  ).toBe("restaurant");
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")!
      .disabled,
  ).toBe(false);
});
it("pending sender history allows withdrawal and prevents another request for that tab", async () => {
  const { el, calls } = await mount([sent]);
  expect(el.shadowRoot!.querySelector("[data-request-transfer]")).toBeNull();
  let changed = 0;
  el.addEventListener("transfer-changed", () => changed++);
  click(el, "[data-withdraw-transfer]");
  await vi.waitFor(() => expect(changed).toBe(1));
  expect(calls).toEqual([
    { url: "/api/department-transfers/sent-one/withdraw", method: "POST", body: null },
  ]);
  el.snapshot = { ...el.snapshot, sent: [{ ...sent, status: "declined", reason: "Closing soon" }] };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-withdraw-transfer]")).toBeNull();
  expect(el.shadowRoot!.textContent).toContain("Closing soon");
  expect(el.shadowRoot!.querySelector("[data-request-transfer]")).not.toBeNull();
});
it("changing the current tab retires request controls so a departed Save cannot submit", async () => {
  const { el, calls } = await mount();
  await begin(el);
  await choose(el, "restaurant");
  const save = el.shadowRoot!.querySelector<HTMLElement>("[data-save-transfer]")!;
  Object.assign(el, { currentTabId: "tab-two", currentTabLabel: "Tab 13" });
  await el.updateComplete;
  save.click();
  expect(calls.filter((c) => c.method === "POST")).toEqual([]);
  expect(el.shadowRoot!.querySelector("[name=destinationDepartmentId]")).toBeNull();
});

it("a successful request stays pending locally while its durable queue refresh is still outstanding", async () => {
  const { el, calls } = await mount();
  await begin(el);
  await choose(el, "restaurant");
  click(el, "[data-save-transfer]");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-save-transfer]")).toBeNull());
  expect(el.shadowRoot!.querySelector("[data-request-transfer]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-sent=sent-one]")?.textContent).toContain(
    "Transfer pending",
  );
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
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
  await choose(el, "restaurant");
  click(el, "[data-save-transfer]");
  expect(request).toHaveBeenCalledOnce();
  Object.assign(el, { currentTabId: "tab-two", currentTabLabel: "Tab 13" });
  await el.updateComplete;
  await begin(el);
  answer(sent);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[name=destinationDepartmentId]")).not.toBeNull();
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
  click(el, "[data-request-transfer]");
  await el.updateComplete;
  click(el, "[data-cancel-transfer]");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[name=destinationDepartmentId]")).toBeNull(),
  );
  expect(signal?.aborted).toBe(true);
  await begin(el);
  answer(json({ destinations: [{ id: "departed", name: "Departed department" }] }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { options: unknown[] }>(
      "[name=destinationDepartmentId]",
    )!.options,
  ).toEqual([{ value: "restaurant", label: "Restaurant" }]);
});
it("a refused withdrawal keeps the pending request actionable and displays its refusal", async () => {
  const { el, calls } = await mount([sent], true);
  click(el, "[data-withdraw-transfer]");
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  await expect
    .poll(() =>
      el
        .shadowRoot!.querySelector("wt-dialog")
        ?.shadowRoot?.querySelector(".footer > .form-message[role=alert]")
        ?.textContent?.trim(),
    )
    .toBe("This transfer request is no longer pending.");
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-withdraw-transfer]")!
      .disabled,
  ).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-sent=sent-one]")?.textContent).toContain(
    "Transfer pending",
  );
});

const transferDepartmentLabel = catalanScheduleAndTransfers["department_transfer.department"];
const transferCodeMessages = CODE_TABLES.CODE_MESSAGES as Record<string, Record<string, string>>;
const missingReceivingDesk = transferCodeMessages["department_transfer.desk_unavailable"]!;
const galicianTransferDepartmentLabel =
  galicianScheduleAndTransfers["department_transfer.department"];

it.each([
  ["en", "restaurant", "Destination department", "That department has no usable receiving desk."],
  ["en", "deli", "Destination department", "That department has no usable receiving desk."],
  ["ca-ES", "restaurant", transferDepartmentLabel, missingReceivingDesk["ca-ES"]],
  ["ca-ES-valencia", "restaurant", transferDepartmentLabel, missingReceivingDesk["ca-ES-valencia"]],
  ["gl-ES", "restaurant", galicianTransferDepartmentLabel, missingReceivingDesk["gl-ES"]],
  ["gl-ES", "deli", galicianTransferDepartmentLabel, missingReceivingDesk["gl-ES"]],
] as const)(
  "a department refusal names the chosen field in %s only when its carried id is %s",
  async (locale, departmentId, label, message) => {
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
    await choose(el, "restaurant");
    click(el, "[data-save-transfer]");
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")!
          .disabled,
      ).toBe(false),
    );
    const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=destinationDepartmentId]",
    )!;
    const actions = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
      "wt-form-actions[data-transfer-actions]",
    )!;
    const namesChoice = departmentId === "restaurant";
    await expect
      .poll(() => [field.error, actions.error])
      .toEqual(namesChoice ? [message, ""] : ["", message]);
    expect(field.label).toBe(label);
    expect(field.shadowRoot!.textContent).toContain("Restaurant");
    if (namesChoice && locale !== "en")
      expect(field.error).toContain(t("tab.counter").toLocaleLowerCase(locale));
  },
);

it("disconnecting clears a local request acknowledgement before the widget is reused", async () => {
  const { el } = await mount();
  await begin(el);
  await choose(el, "restaurant");
  click(el, "[data-save-transfer]");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-sent=sent-one]")).not.toBeNull(),
  );
  const parent = el.parentElement!;
  el.remove();
  parent.appendChild(el);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-sent=sent-one]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-request-transfer]")).not.toBeNull();
});

it("withdraws a just-sent request before polling and immediately permits a new destination", async () => {
  const { el } = await mount();
  await begin(el);
  await choose(el, "restaurant");
  click(el, "[data-save-transfer]");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-withdraw-transfer]")).not.toBeNull(),
  );
  expect(el.snapshot.sent).toEqual([]);
  expect(el.shadowRoot!.querySelector("[data-request-transfer]")).toBeNull();
  click(el, "[data-withdraw-transfer]");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-request-transfer]")).not.toBeNull(),
  );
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
  click(el, "[data-request-transfer]");
  await vi.waitFor(() =>
    expect(notice()?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      t("department_transfer.destinations_read_failed"),
    ),
  );
  click(el, ".first-read-notice [data-first-read-retry]");
  await vi.waitFor(() => expect(notice()).toBeNull());
  expect(reads).toBe(2);
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { options: unknown[] }>(
      "[name=destinationDepartmentId]",
    )!.options,
  ).toEqual([{ value: "restaurant", label: "Restaurant" }]);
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
  click(el, "[data-request-transfer]");
  await vi.waitFor(() => expect(reads).toBe(1));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[role=status][aria-label]")).toBeNull(),
  );
  return { el, button, reads: () => reads };
}

it("a request whose destinations failed to load keeps Save disabled until Try again loads them", async () => {
  const { el, button, reads } = await mountFailingDestinations(() =>
    json({ error: { code: "server.internal", params: {} } }, 500),
  );
  expect(el.shadowRoot!.querySelector(".empty-read-message")?.textContent).toBe(
    t("department_transfer.none_waiting"),
  );
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector(".first-read-notice[data-first-read-failed]"),
    ).not.toBeNull(),
  );
  expect(button("[data-save-transfer]").disabled).toBe(true);
  expect(button("[data-cancel-transfer]").disabled).toBe(false);
  click(el, ".first-read-notice [data-first-read-retry]");
  await vi.waitFor(() => expect(button("[data-save-transfer]").disabled).toBe(false));
  expect(reads()).toBe(2);
});

it("a request whose destinations cannot reach the box, under a list that cannot either, keeps Save disabled", async () => {
  const { el, button, reads } = await mountFailingDestinations(() => {
    throw new TypeError("offline");
  }, new TypeError("offline"));
  await vi.waitFor(() => expect(button("[data-first-read-retry]").loading).toBe(false));
  expect(el.shadowRoot!.querySelector(".empty-read-message")).toBeNull();
  expect(el.shadowRoot!.querySelectorAll(".first-read-notice")).toHaveLength(1);
  expect(button("[data-save-transfer]").disabled).toBe(true);
  expect(button("[data-cancel-transfer]").disabled).toBe(false);
  click(el, '[data-stage="unreachable"] [data-first-read-retry]');
  await vi.waitFor(() => expect(button("[data-save-transfer]").disabled).toBe(false));
  expect(reads()).toBe(2);
});
