import { party } from "../../test/draft-app-fixture.js";
import { slideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { mountWidget, cleanupWidgets, sizeActionsAsTheTill } from "./test-helpers.js";
import { TillApi } from "../api/client.js";
import { TillDepartmentTransfers } from "./department-transfers.js";
import type { DepartmentTransferDetail } from "../api/department-transfers-api.js";
import type { TableState, TableToday } from "../api/floor-api.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";

const request = {
  id: "incoming-1",
  tabId: "tab-1",
  sourceDepartmentId: "deli",
  destinationDepartmentId: "restaurant",
  senderId: "ana",
  resolvedBy: null,
  destinationZoneId: null,
  status: "pending" as const,
  reason: null,
  createdAt: "2026-10-07T09:00:00.000Z",
  resolvedAt: null,
  revision: 0,
};
const detail: DepartmentTransferDetail = {
  request,
  tab: {
    id: "tab-1",
    revision: 9,
    status: "placed",
    label: "Lunch",
    orderNumber: 12,
    deliveryTableId: null,
  },
  lines: [],
  outstandingWork: [],
};
const zones = [
  {
    id: "terrace",
    name: "Terrace",
    departmentId: "restaurant",
    departmentName: "Restaurant",
    serviceMode: "table_tab" as const,
  },
  {
    id: "deli-counter",
    name: "Deli",
    departmentId: "deli",
    departmentName: "Deli",
    serviceMode: "prepay" as const,
  },
];
afterEach(cleanupWidgets);
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

it.each([
  ["terrace", ""],
  ["bar", "zone:bar"],
  ["deli-counter", ""],
])(
  "opens the targeted request, pre-fills only its own counter (%s), and clears when closed",
  async (zoneId, expectedZone) => {
    const other = { ...request, id: "incoming-2", tabId: "tab-2" };
    const api = new TillApi("", async (url) => {
      if (String(url).endsWith("/tables/state")) return json([]);
      return json(
        String(url).endsWith(`/department-transfers/${other.id}`)
          ? { ...detail, request: other, tab: { ...detail.tab, id: other.tabId, label: "Dinner" } }
          : detail,
      );
    });
    const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
      api,
      serviceZones: [...zones, { ...zones[1]!, id: "bar", departmentId: "restaurant" }],
      open: true,
      snapshot: {
        incoming: [request, other],
        receivingAllowed: true,
        sent: [],
        notifications: [],
        error: undefined,
      },
      ...{ entry: { requestId: other.id, zoneId } },
    });
    const root = el.shadowRoot!;
    const heading = await vi.waitFor(() => {
      const heading = root.querySelector("[data-current-tab]");
      expect(heading?.textContent ?? "").toContain("Dinner");
      return heading!;
    });
    expect(heading.textContent).toContain("Dinner");
    expect(root.querySelector("[name=destination]")).not.toBeNull();
    expect(root.querySelector("[data-incoming]")).toBeNull();
    sizeActionsAsTheTill(el);
    const accept = root.querySelector("[data-save-transfer]")!;
    const decline = root.querySelector("[data-decline]")!;
    expect(accept.textContent?.trim()).toBe("Accept");
    expect(accept.getAttribute("variant")).toBe("primary");
    expect(decline.textContent?.trim()).toBe("Decline");
    const a = accept.getBoundingClientRect();
    const d = decline.getBoundingClientRect();
    expect([a.height, d.height]).toEqual([52, 52]);
    expect(a.top).toBe(d.top);
    expect(a.left).toBeGreaterThan(d.right);
    await el.updateComplete;
    expect(root.querySelector<HTMLElement & { value: string }>("[name=destination]")?.value).toBe(
      expectedZone,
    );
    click(el, "[data-decline]");
    await el.updateComplete;
    expect(root.querySelector("wt-step-sheet")!.closeLabel).toBe("");
    click(el, ".heading-back");
    await el.updateComplete;
    const closed = new Promise<void>((resolve) =>
      el.addEventListener("close-transfers", () => resolve(), { once: true }),
    );
    await userEvent.click(
      root.querySelector("wt-step-sheet")!.shadowRoot!.querySelector("wt-icon-button")!,
    );
    await closed;
    await el.updateComplete;
    expect(root.querySelector("[data-current-tab]")).toBeNull();
    expect(root.querySelector("[name=destination]")).toBeNull();
  },
);
async function mount(
  refusal?: string,
  tables: TableState[] = [],
  refusalParams: Record<string, unknown> = { field: "zoneId" },
  lines = detail.lines,
  paid = false,
  open = true,
) {
  const writes: { url: string; body: unknown }[] = [];
  const api = new TillApi("", async (url, init) => {
    if (String(url).endsWith("/incoming-1/allergy-preview")) {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(JSON.parse(String(init?.body))).toEqual({ tableId: "table-one" });
      return json({
        billId: request.tabId,
        tableId: "table-one",
        partyId: null,
        snapshot: null,
        dishes: [],
      });
    }
    if (init?.method === "POST") {
      writes.push({ url: String(url), body: JSON.parse(String(init.body)) });
      return refusal
        ? json({ error: { code: refusal, params: refusalParams } }, 409)
        : json({ ...request, status: String(url).endsWith("accept") ? "accepted" : "declined" });
    }
    if (String(url).endsWith("/tables/state")) return json(tables);
    return json({
      ...detail,
      lines,
      tab: paid ? { ...detail.tab, status: "settled" } : detail.tab,
    });
  });
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    snapshot: {
      incoming: [request],
      receivingAllowed: true,
      sent: [],
      notifications: [],
      error: undefined,
    },
    ...{ serviceZones: zones },
  });
  if (!open) return { el, writes };
  el.shadowRoot!.querySelector<HTMLElement>("[data-view]")!.click();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull());
  return { el, writes };
}
it("shows a placeholder while the detail loads and one empty message for an empty list", async () => {
  const { el } = await mount(undefined, [], undefined, [], false, false);
  const root = el.shadowRoot!;
  let answer!: (value: DepartmentTransferDetail) => void;
  const read = new Promise<DepartmentTransferDetail>((resolve) => (answer = resolve));
  const tables = vi.spyOn(el.api, "getTablesState");
  vi.spyOn(el.api, "getDepartmentTransfer").mockReturnValueOnce(read);
  click(el, "[data-view]");
  await vi.waitFor(() => expect(root.querySelector("wt-placeholder")).not.toBeNull());
  expect(root.querySelector("[data-save-transfer]")).toBeNull();
  expect(tables).toHaveBeenCalledOnce();
  answer(detail);
  await vi.waitFor(() => expect(root.querySelector("[data-current-tab]")).not.toBeNull());
  expect(root.querySelector("wt-placeholder")).toBeNull();
  const messages = () =>
    [...root.querySelectorAll(".empty-read-message")].map((row) => row.textContent);
  expect(messages()).toEqual([]);
  el.snapshot = { ...el.snapshot, incoming: [] };
  await el.updateComplete;
  expect(messages()).toContain(t("department_transfer.none_waiting"));
});

function click(el: TillDepartmentTransfers, selector: string) {
  const button = el.shadowRoot!.querySelector<HTMLElement>(selector);
  expect(button, selector).not.toBeNull();
  button!.click();
}
async function change(el: TillDepartmentTransfers, name: string, value: string) {
  const field = el.shadowRoot!.querySelector(`[name=${name}]`)!;
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
it.each([true, false])(
  "shows the paid order's destination before Save (receiving counter: %s)",
  async (pickup) => {
    const { el, writes } = await mount(undefined, [], undefined, [], true);
    if (pickup) el.serviceZones = [...zones, { ...zones[1]!, departmentId: "restaurant" }];
    await el.updateComplete;
    const fields = el.shadowRoot!.querySelectorAll("wt-combobox");
    expect(fields).toHaveLength(1);
    const field = fields[0]!;
    await expect.poll(() => field.disabled).toBe(false);
    expect(field.required).toBe(true);
    expect(field.value).toBe("");
    expect(field.options).toEqual(pickup ? [{ value: "zone:deli-counter", label: "Deli" }] : []);
    click(el, "[data-save-transfer]");
    await el.updateComplete;
    expect(field.error).toBe(EMPTY_REQUIRED);
    expect(writes).toEqual([]);
  },
);

it("keeps a table required for this transfer when the box refuses counter pickup", async () => {
  const code = "department_transfer.table_required";
  const { el } = await mount(code, [tableRow()], { field: "tableId" }, [], true);
  el.serviceZones = [...zones, { ...zones[1]!, departmentId: "restaurant" }];
  const root = el.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("[name=destination]")).toBeTruthy());
  await change(el, "destination", "zone:deli-counter");
  const table = root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=destination]")!;
  const save = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save-transfer]")!;
  expect(table.required).toBe(true);
  click(el, "[data-save-transfer]");
  await expect.poll(() => table.error).toBe(codeMessage(code));
  expect(table.required).toBe(true);
  expect(table.value).toBe("");
  expect(table.options.map((o) => o.value)).toEqual([tableRow().id]);
  expect(save.disabled).toBe(true);
  await change(el, "destination", tableRow().id);
  expect(table.error).toBe("");
  expect(table.required).toBe(true);
  expect(save.disabled).toBe(false);
});

it("opens on Destination and keeps the selected place on Back from Decline", async () => {
  const { el, writes } = await mount();
  el.snapshot = {
    ...el.snapshot,
    incoming: [{ ...request, counts: { ordered: 5, held: 3, ready: 2, unsent: 0, waiting: 0 } }],
  };
  await el.updateComplete;
  const root = el.shadowRoot!;
  const dialog = root.querySelector("wt-step-sheet")!;
  expect(dialog.querySelector("wt-disclosure")!.summary).toBe("3 held · 2 ready");
  expect(dialog.ariaLabel).toBe("Move request from Deli");
  await change(el, "destination", "zone:terrace");
  click(el, "[data-decline]");
  await el.updateComplete;
  expect(dialog.ariaLabel).toBe("Decline this order");
  expect(dialog.querySelector("[data-save-transfer]")?.getAttribute("variant")).toBe("primary");
  expect(dialog.querySelector("[slot=heading] [data-current-tab]")?.textContent).toContain(
    "Lunch · unpaid",
  );
  expect(root.querySelector("wt-textarea")).not.toBeNull();
  dialog.querySelector<HTMLElement>(".heading-back")!.click();
  await vi.waitFor(() => expect(root.querySelector("wt-combobox")?.value).toBe("zone:terrace"));
  expect(dialog.closeLabel).toBe("");
  dialog.querySelector<HTMLElement>(".heading-back")!.click();
  await vi.waitFor(() => expect(root.querySelector("[data-incoming]")).not.toBeNull());
  expect(writes).toEqual([]);
});

it("acceptance requires an explicit receiving zone and submits the displayed tab revision", async () => {
  const { el, writes } = await mount();
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
        ?.disabled,
    ).toBe(false),
  );
  click(el, "[data-save-transfer]");
  await el.updateComplete;
  expect(writes).toEqual([]);
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>("[name=destination]")!.error,
  ).toBe(EMPTY_REQUIRED);
  await change(el, "destination", "zone:terrace");
  click(el, "[data-save-transfer]");
  await vi.waitFor(() =>
    expect(writes).toEqual([
      {
        url: "/api/department-transfers/incoming-1/accept",
        body: { revision: 9, zoneId: "terrace", tableId: null },
      },
    ]),
  );
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-save-transfer]")).toBeNull());
});
it.each([false, true])(
  "declines without entering a reason, returning to the list only if others wait (%s)",
  async (others) => {
    const { el, writes } = await mount();
    const close = vi.fn();
    el.addEventListener("close-transfers", close);
    if (others)
      el.snapshot = {
        ...el.snapshot,
        incoming: [request, { ...request, id: "second", tabId: "tab-2" }],
      };
    click(el, "[data-decline]");
    await el.updateComplete;
    click(el, "[data-save-transfer]");
    await vi.waitFor(() =>
      expect(writes).toEqual([
        { url: "/api/department-transfers/incoming-1/decline", body: { reason: "" } },
      ]),
    );
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-save-transfer]")).toBeNull());
    expect(close).toHaveBeenCalledTimes(others ? 0 : 1);
    if (others) expect(el.shadowRoot!.querySelector("[data-incoming=second]")).not.toBeNull();
  },
);
it("preserves a decline reason after a refusal", async () => {
  const { el, writes } = await mount("department_transfer.not_pending");
  click(el, "[data-decline]");
  await el.updateComplete;
  await change(el, "reason", "  Closing soon  ");
  click(el, "[data-save-transfer]");
  await vi.waitFor(() =>
    expect(writes).toEqual([
      { url: "/api/department-transfers/incoming-1/decline", body: { reason: "Closing soon" } },
    ]),
  );
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-transfer-actions"),
    ).not.toBeNull(),
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { value: string }>("[name=reason]")!.value,
  ).toBe("  Closing soon  ");
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")!
        .disabled,
    ).toBe(false),
  );
});
it("a destination refusal marks the named field without disabling a valid retry", async () => {
  const { el, writes } = await mount("department_transfer.destination_invalid");
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
        ?.disabled,
    ).toBe(false),
  );
  await change(el, "destination", "zone:terrace");
  click(el, "[data-save-transfer]");
  await vi.waitFor(() => expect(writes).toHaveLength(1));
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>("[name=destination]")!.error,
    ).not.toBe(""),
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=destination]")!.error,
  ).toBe("That zone cannot receive the transfer.");
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.activeElement?.getAttribute("name")).toBe("destination"),
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")!
      .disabled,
  ).toBe(false);

  el.serviceZones = [...zones, { ...zones[0]!, id: "dining-room", name: "Dining room" }];
  await el.updateComplete;
  await change(el, "destination", "zone:dining-room");
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>("[name=destination]")!.error,
  ).toBe("");
});

it("keeps the acceptance visible while the receiving zone is being saved", async () => {
  const { el } = await mount();
  type Transfer = Awaited<ReturnType<TillApi["acceptDepartmentTransfer"]>>;
  let answer!: (transfer: Transfer) => void;
  const pending = new Promise<Transfer>((resolve) => (answer = resolve));
  const accept = vi.spyOn(el.api, "acceptDepartmentTransfer").mockReturnValue(pending);
  const root = el.shadowRoot!;
  await vi.waitFor(() =>
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save-transfer]")?.disabled,
    ).toBe(false),
  );
  await change(el, "destination", "zone:terrace");
  click(el, "[data-save-transfer]");
  await vi.waitFor(() => expect(accept).toHaveBeenCalledOnce());

  const modal = root.querySelector("wt-step-sheet")!;
  expect(modal.querySelector("wt-button[data-save-transfer]")?.hasAttribute("loading")).toBe(true);
  expect(await modal.requestClose("navigation")).toBe(false);
  expect(modal.open).toBe(true);
  expect(root.querySelector("[data-current-tab]")?.textContent).toContain("Lunch");
  expect(root.querySelector<HTMLElement & { value: string }>("[name=destination]")?.value).toBe(
    "zone:terrace",
  );

  answer({ ...request, status: "accepted" });
  await vi.waitFor(() => expect(root.querySelector("[data-save-transfer]")).toBeNull());
  const list = root.querySelector("wt-step-sheet")!;
  el.addEventListener("close-transfers", () => (el.open = false), { once: true });
  await list.requestClose("navigation");
  await el.updateComplete;
  expect(root.querySelector("wt-step-sheet")).toBeNull();
});

it("can return to the list during the reread after a refused acceptance", async () => {
  const { el } = await mount("working_order.out_of_date");
  let signal: AbortSignal | undefined;
  vi.spyOn(el.api, "getDepartmentTransfer").mockImplementationOnce((_id, options) => {
    signal = options?.signal;
    return new Promise(() => {});
  });
  const close = vi.fn();
  el.addEventListener("close-transfers", close);
  await change(el, "destination", "zone:terrace");
  click(el, "[data-save-transfer]");
  await vi.waitFor(() => expect(signal).toBeDefined());
  await el.shadowRoot!.querySelector("wt-step-sheet")!.requestClose("navigation");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-view]")).not.toBeNull());
  expect(close).not.toHaveBeenCalled();
  expect(signal!.aborted).toBe(true);
});

it("a never-answering table read is bounded and Back aborts it", async () => {
  let tableSignal: AbortSignal | undefined;
  const api = new TillApi("", async (url, init) => {
    if (String(url).endsWith("/tables/state")) {
      tableSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    }
    return json(detail);
  });
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    serviceZones: zones,
    snapshot: {
      incoming: [request],
      receivingAllowed: true,
      sent: [],
      notifications: [],
      error: undefined,
    },
  });
  vi.useFakeTimers();
  try {
    click(el, "[data-view]");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-save-transfer]")).toBeNull();
    await vi.advanceTimersByTimeAsync(25_001);
    await el.updateComplete;
    expect(tableSignal?.aborted).toBe(true);
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")!
        .disabled,
    ).toBe(false);
    expect(
      el.shadowRoot!.querySelector(".first-read-notice [data-first-read-retry]"),
    ).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
  const timedOut = tableSignal;
  click(el, ".first-read-notice [data-first-read-retry]");
  await el.updateComplete;
  await vi.waitFor(() => expect(tableSignal).not.toBe(timedOut));
  const retried = tableSignal!;
  expect(retried.aborted).toBe(false);
  let closes = 0;
  el.addEventListener("close-transfers", () => {
    closes++;
    el.open = false;
  });
  await el.shadowRoot!.querySelector("wt-step-sheet")!.requestClose("navigation");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-view]")).not.toBeNull());
  expect(closes).toBe(0);
  expect(retried.aborted).toBe(true);
});

it("losing receiving access clears both current work and staged actions", async () => {
  const { el, writes } = await mount();
  click(el, "[data-decline]");
  await el.updateComplete;
  await change(el, "reason", "Closing soon");
  const save = el.shadowRoot!.querySelector<HTMLElement>("[data-save-transfer]")!;
  el.snapshot = { ...el.snapshot, receivingAllowed: false };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-current-tab]")).toBeNull();
  save.click();
  expect(writes).toEqual([]);
});

it.each(["success", "refusal"])(
  "a late acceptance %s leaves the receiving form closed after access is lost",
  async (outcome) => {
    const { el } = await mount();
    type Transfer = Awaited<ReturnType<TillApi["acceptDepartmentTransfer"]>>;
    let answer!: (transfer: Transfer) => void;
    let refuse!: (error: unknown) => void;
    const pending = new Promise<Transfer>((resolve, reject) => {
      answer = resolve;
      refuse = reject;
    });
    const accept = vi.spyOn(el.api, "acceptDepartmentTransfer").mockReturnValue(pending);
    const changed = vi.fn();
    el.addEventListener("transfer-changed", changed);
    const root = el.shadowRoot!;
    await vi.waitFor(() =>
      expect(
        root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save-transfer]")?.disabled,
      ).toBe(false),
    );
    await change(el, "destination", "zone:terrace");
    click(el, "[data-save-transfer]");
    await vi.waitFor(() => expect(accept).toHaveBeenCalledOnce());

    el.snapshot = { ...el.snapshot, receivingAllowed: false };
    await el.updateComplete;
    expect(root.querySelector("[data-current-tab]")).toBeNull();
    if (outcome === "success") answer({ ...request, status: "accepted" });
    else refuse({ code: "department_transfer.not_pending" });
    await pending.catch(() => undefined);
    await el.updateComplete;

    expect(changed).not.toHaveBeenCalled();
    expect(root.querySelector("[data-save-transfer]")).toBeNull();
    expect(root.querySelector('[role="alert"]')).toBeNull();
  },
);

it("a table outside the chosen zone is refused locally beside the table field", async () => {
  const { el, writes } = await mount();
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
        ?.disabled,
    ).toBe(false),
  );
  await change(el, "destination", "zone:terrace");
  await change(el, "destination", "foreign-table");
  click(el, "[data-save-transfer]");
  await el.updateComplete;
  expect(writes).toEqual([]);
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>("[name=destination]")!.error,
  ).not.toBe("");
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")!
      .disabled,
  ).toBe(true);
});

async function acceptAtTable(label = "1") {
  const table = { ...tableRow(), id: "table-one", label, shortName: "1" };
  const { el, writes } = await mount(undefined, [table]);
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
        ?.disabled,
    ).toBe(false),
  );
  await change(el, "destination", "zone:terrace");
  const question = () =>
    vi.waitUntil(() => el.shadowRoot!.querySelector("till-party-allergy-dialog"));
  return { el, writes, question };
}

it.each([
  "table.needs_moving",
  "table.inactive",
  "tab.already_open",
  "party.out_of_date",
  "service_zone.closed",
])("shows %s under Destination when the box names no field", async (code) => {
  const { el } = await acceptAtTable();
  await change(el, "destination", "table-one");
  vi.spyOn(el.api, "previewTransferAllergy").mockRejectedValueOnce({ code });
  click(el, "[data-save-transfer]");
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("wt-combobox")!.error).toBe(codeMessage(code));
  expect(root.querySelector("wt-form-actions")!.error).toBe("");
});

it("acceptance sends a selected table in its chosen zone", async () => {
  const { el, writes, question } = await acceptAtTable("Table 1");
  const changed = vi.fn();
  el.addEventListener("transfer-changed", changed);
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { options: { value: string; label: string }[] }>(
      "[name=destination]",
    )!.options,
  ).toEqual([
    {
      value: "table-one",
      label: "Table 1",
      group: "Terrace",
      trailing: t("floor.free"),
      disabled: false,
    },
    { value: "zone:terrace", label: "Terrace, no table", group: "Terrace" },
  ]);
  await change(el, "destination", "table-one");
  click(el, "[data-save-transfer]");
  const first = await question();
  await userEvent.click(first.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!);
  await vi.waitFor(() => expect(first.isConnected).toBe(false));
  expect(writes).toEqual([]);
  const send = el.api.acceptDepartmentTransfer.bind(el.api);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => (release = resolve));
  vi.spyOn(el.api, "acceptDepartmentTransfer").mockImplementation(async (...args) => {
    const result = await send(...args);
    await wait;
    return result;
  });
  click(el, "[data-save-transfer]");
  const dialog = await question();
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await vi.waitFor(() =>
    expect(writes).toEqual([
      {
        url: "/api/department-transfers/incoming-1/accept",
        body: {
          revision: 9,
          zoneId: "terrace",
          tableId: "table-one",
          otherPartyId: null,
          allergy: { party: { answer: "none", guests: [] }, ticks: [] },
        },
      },
    ]),
  );
  try {
    expect(dialog.shadowRoot!.querySelector("[data-cancel]")!.hasAttribute("disabled")).toBe(true);
  } finally {
    release();
  }
  await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
  await vi.waitFor(() =>
    expect(changed).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.objectContaining({ confirmation: "No.\u00a012 · Lunch is at Table 1" }),
      }),
    ),
  );
});

it("offers the zone's tables in number order before no table", async () => {
  const table = (id: string, label: string): TableState => ({
    id,
    label,
    shortName: label,
    zoneId: "terrace",
    state: "free",
    hasOpenTab: false,
    condition: "free",
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    party: null,
    signals: [],
  });
  const { el } = await mount(undefined, [
    table("t1", "T1"),
    table("t10", "T10"),
    table("t2", "T2"),
    table("window", "Window"),
  ]);
  el.serviceZones = [...zones, { ...zones[1]!, departmentId: "restaurant" }];
  el.serviceZones = [{ ...zones[0]!, id: "hall", name: "Hall" }, ...el.serviceZones];
  el.floorZones = [
    { id: "terrace", closed: true },
    { id: "deli-counter", closed: true },
    { id: "hall", closed: false },
  ];
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
        ?.disabled,
    ).toBe(false),
  );
  expect(
    el
      .shadowRoot!.querySelector<HTMLElement & { options: { value: string }[] }>(
        "[name=destination]",
      )!
      .options.map((option) => option.value),
  ).toEqual(["zone:deli-counter", "t1", "t2", "t10", "window", "zone:terrace", "zone:hall"]);
  const picker = el.shadowRoot!.querySelector("wt-combobox")!;
  expect(picker.options[1]?.group).toBe("Terrace · Closed");
  picker.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await picker.updateComplete;
  expect(picker.shadowRoot!.querySelector("input")!.placeholder).toBe(
    t("floor.destination_search"),
  );
  expect(
    [...picker.shadowRoot!.querySelectorAll("[role=option]")].map((row) => row.textContent?.trim()),
  ).toEqual([
    "DeliClosed",
    "T1Free",
    "T2Free",
    "T10Free",
    "WindowFree",
    "Terrace, no table",
    "Hall, no table",
  ]);
});

const joinedFloor = (): TableState[] => {
  const row = (id: string, label: string, placed = false): TableState => ({
    id,
    label,
    shortName: label,
    zoneId: "terrace",
    state: "free",
    hasOpenTab: false,
    condition: "free",
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: {
      placement: placed ? { x: 0, y: 0, width: 4, height: 4, shape: "rect", rotation: 0 } : null,
      seats: 2,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
    },
    party: null,
    signals: [],
  });
  return [
    row("c3", "Counter 3"),
    row("c4", "Counter 4"),
    row("c5", "Counter 5"),
    row("long", "Long table", true),
    row("stool-2", "Stool 2"),
  ];
};

it("offers real tables under their own ids as destination tables", async () => {
  const { el } = await mount(undefined, joinedFloor());
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
        ?.disabled,
    ).toBe(false),
  );
  expect(
    el
      .shadowRoot!.querySelector<HTMLElement & { options: { value: string }[] }>(
        "[name=destination]",
      )!
      .options.map((option) => option.value),
  ).toEqual(["c3", "c4", "c5", "long", "stool-2", "zone:terrace"]);
});

it("allows clearing but disables moving and keeps the selected condition visible", async () => {
  const floor = joinedFloor().map((row) =>
    row.id === "stool-2"
      ? { ...row, today: { ...row.today!, needsMoving: true } }
      : row.id === "long"
        ? { ...row, condition: "needs_clearing" as const }
        : row,
  );
  floor.push({
    ...tableRow(),
    id: "taken",
    label: "Z",
    shortName: "Z",
    party: party({ name: "Marta" }),
    condition: "needs_clearing",
  });
  const { el } = await mount(undefined, floor);
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
        ?.disabled,
    ).toBe(false),
  );
  const picker =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=destination]")!;
  expect(picker.options.map((option) => option.value)).toEqual([
    "c3",
    "c4",
    "c5",
    "long",
    "stool-2",
    "taken",
    "zone:terrace",
  ]);
  expect(picker.options.slice(-4, -1)).toMatchObject([
    { trailing: t("floor.needs_clearing"), disabled: false },
    { trailing: t("floor.needs_moving"), disabled: true },
    { trailing: "Seated: Marta · Needs clearing", disabled: false },
  ]);
  await change(el, "destination", "long");
  await picker.updateComplete;
  expect(picker.shadowRoot!.querySelector(".trigger")!.textContent).toContain(
    t("floor.needs_clearing"),
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save-transfer]")!
      .disabled,
  ).toBe(false);
});

it.each(["removed", "moving"])("refuses a retained table now %s", async (state) => {
  const { el, writes } = await acceptAtTable();
  const preview = vi.spyOn(el.api, "previewTransferAllergy");
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { options: { value: string; label: string }[] }>(
      "[name=destination]",
    )!.options,
  ).toEqual([
    {
      value: "table-one",
      label: "1",
      group: "Terrace",
      trailing: t("floor.free"),
      disabled: false,
    },
    { value: "zone:terrace", label: "Terrace, no table", group: "Terrace" },
  ]);
  await change(el, "destination", "table-one");
  const save = el.shadowRoot!.querySelector<HTMLElement>("[data-save-transfer]")!;
  Object.assign(el, {
    tables:
      state === "removed"
        ? []
        : [
            {
              ...joinedFloor()[0]!,
              id: "table-one",
              today: { ...joinedFloor()[0]!.today!, needsMoving: true },
            },
          ],
  });
  await el.updateComplete;
  save.click();
  await el.updateComplete;
  expect(writes).toEqual([]);
  expect(preview).not.toHaveBeenCalled();
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { value: string; error: string }>(
      "[name=destination]",
    )!.value,
  ).toBe("table-one");
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>("[name=destination]")!.error,
  ).not.toBe("");
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")!
      .disabled,
  ).toBe(true);
});

it("refuses a retained accept action after the receiving zone is deleted", async () => {
  const { el, writes } = await mount();
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
        ?.disabled,
    ).toBe(false),
  );
  await change(el, "destination", "zone:terrace");
  el.serviceZones = zones.filter((zone) => zone.id !== "terrace");
  await el.updateComplete;
  click(el, "[data-save-transfer]");
  await el.updateComplete;
  expect(writes).toEqual([]);
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>("[name=destination]")!.error,
  ).not.toBe("");
});

it.each([false, true])("explains a vanished transfer (allergy %s)", async (asking) => {
  const { el, writes, question } = await acceptAtTable();
  const save = el.shadowRoot!.querySelector<HTMLElement>("[data-save-transfer]")!;
  if (asking) {
    await change(el, "destination", "table-one");
    save.click();
    await question();
  }
  el.snapshot = { ...el.snapshot, incoming: [], notifications: [] };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-current-tab]")).toBeNull();
  const message = () =>
    el.shadowRoot!.querySelector("wt-step-sheet > [role=alert]")?.textContent?.trim();
  await expect.poll(message).toBe("This transfer request is no longer pending.");
  save.click();
  expect(writes).toEqual([]);
});

it("offers a table renamed for today by its name, sorted by it", async () => {
  const [, counter4, , , stool2] = joinedFloor();
  const window = {
    ...counter4!,
    today: { ...counter4!.today!, name: "Window" },
  };
  const { el } = await mount(undefined, [window, stool2!]);
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
        ?.disabled,
    ).toBe(false),
  );
  await change(el, "destination", "zone:terrace");
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { options: { value: string; label: string }[] }>(
      "[name=destination]",
    )!.options,
  ).toEqual([
    {
      value: "stool-2",
      label: "Stool 2",
      group: "Terrace",
      trailing: t("floor.free"),
      disabled: false,
    },
    { value: "c4", label: "Window", group: "Terrace", trailing: t("floor.free"), disabled: false },
    { value: "zone:terrace", label: "Terrace, no table", group: "Terrace" },
  ]);
});

it("titles tables named by digits alone and keeps them in their own names' number order", async () => {
  const numbered = (id: string, label: string): TableState => ({
    id,
    label,
    shortName: label,
    zoneId: "terrace",
    state: "free",
    hasOpenTab: false,
    condition: "free",
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    party: null,
    signals: [],
  });
  const { el } = await mount(undefined, [
    numbered("t10", "10"),
    numbered("t12a", "12A"),
    numbered("t9", "9"),
    numbered("t2", "2"),
  ]);
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
        ?.disabled,
    ).toBe(false),
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { options: { value: string; label: string }[] }>(
      "[name=destination]",
    )!.options,
  ).toEqual([
    { value: "t2", label: "2", group: "Terrace", trailing: t("floor.free"), disabled: false },
    { value: "t9", label: "9", group: "Terrace", trailing: t("floor.free"), disabled: false },
    { value: "t10", label: "10", group: "Terrace", trailing: t("floor.free"), disabled: false },
    { value: "t12a", label: "12A", group: "Terrace", trailing: t("floor.free"), disabled: false },
    { value: "zone:terrace", label: "Terrace, no table", group: "Terrace" },
  ]);
});

it("gives a free Destination table the booking of a table it is joined to", async () => {
  const listed = (label: string, joinId: string | null, time?: string): TableState => {
    const today: TableToday = {
      placement: null,
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId,
      joinSeats: joinId === null ? null : 6,
      zoneRevision: 0,
    };
    return {
      id: `t${label}`,
      label,
      shortName: label,
      zoneId: "terrace",
      state: "free",
      hasOpenTab: false,
      condition: "free",
      pendingDeliveries: 0,
      pendingToServe: 0,
      readyToServe: 0,
      timingBand: "fresh",
      nextReservation: time === undefined ? null : { time },
      today,
      party: null,
      signals: [],
    };
  };
  const { el } = await mount(undefined, [
    listed("2", "j1", "21:00"),
    listed("3", "j1"),
    listed("5", null),
  ]);
  const trailings = () =>
    el
      .shadowRoot!.querySelector<HTMLElement & { options: { label: string; trailing?: string }[] }>(
        "[name=destination]",
      )!
      .options.map((option) => [option.label, option.trailing]);
  await vi.waitFor(() => expect(trailings()).toHaveLength(4));
  expect(trailings()).toEqual([
    ["2", "Booked for 21:00"],
    ["3", "Booked for 21:00"],
    ["5", "Free"],
    ["Terrace, no table", undefined],
  ]);
});

const notice = (el: TillDepartmentTransfers) =>
  el.shadowRoot!.querySelector<HTMLElement>(".first-read-notice[data-first-read-failed]");

it("a failed table read shows the shared failed-load panel and its Retry reads the tables again", async () => {
  let tableReads = 0;
  const api = new TillApi("", async (url) => {
    if (String(url).endsWith("/tables/state"))
      return ++tableReads === 1
        ? json({ error: { code: "server.internal", params: {} } }, 500)
        : json([
            {
              id: "t1",
              label: "T1",
              shortName: "T1",
              zoneId: "terrace",
              state: "free",
              hasOpenTab: false,
              condition: "free",
              pendingDeliveries: 0,
              pendingToServe: 0,
              readyToServe: 0,
              timingBand: "fresh",
              nextReservation: null,
              today: null,
              party: null,
              signals: [],
            },
          ]);
    return json(detail);
  });
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    serviceZones: zones,
    snapshot: {
      incoming: [request],
      receivingAllowed: true,
      sent: [],
      notifications: [],
      error: undefined,
    },
  });
  click(el, "[data-view]");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull());
  await vi.waitFor(() =>
    expect(notice(el)?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      t("floor.read_failed"),
    ),
  );
  click(el, ".first-read-notice [data-first-read-retry]");
  await vi.waitFor(() => expect(notice(el)).toBeNull());
  expect(tableReads).toBe(2);
  expect(
    el
      .shadowRoot!.querySelector<HTMLElement & { options: { value: string }[] }>(
        "[name=destination]",
      )!
      .options.map((option) => option.value),
  ).toEqual(["t1", "zone:terrace"]);
});

it("a failed transfer detail read shows the shared failed-load panel and its Retry shows the tab", async () => {
  let reads = 0;
  const api = new TillApi("", async (url) =>
    String(url).endsWith("/tables/state")
      ? json([])
      : ++reads === 1
        ? json({ error: { code: "department_transfer.tab_unavailable", params: {} } }, 409)
        : json(detail),
  );
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    serviceZones: zones,
    snapshot: {
      incoming: [
        {
          ...request,
          summary: {
            orderNumber: 12,
            tabLabel: "Lunch",
            sourceDepartmentName: "Deli",
            destinationDepartmentName: "Restaurant",
          },
        },
      ],
      receivingAllowed: true,
      sent: [],
      notifications: [],
      error: undefined,
    },
  });
  click(el, "[data-view]");
  await vi.waitFor(() =>
    expect(notice(el)?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      t("department_transfer.tab_read_failed"),
    ),
  );
  expect(el.shadowRoot!.querySelector("[data-save-transfer]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[slot=heading]")?.textContent).toContain("Lunch");
  expect(notice(el)?.textContent).toContain("This order could not be loaded.");
  click(el, ".first-read-notice [data-first-read-retry]");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-current-tab]")?.textContent).toContain("Lunch"),
  );
  expect(notice(el)).toBeNull();
  expect(reads).toBe(2);
});

it("a transfer detail read that cannot reach the box shows the shared no-connection panel", async () => {
  let reads = 0;
  const api = new TillApi("", async (url) => {
    if (String(url).endsWith("/tables/state")) return json([]);
    if (++reads === 1) throw new TypeError("offline");
    return json(detail);
  });
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    serviceZones: zones,
    snapshot: {
      incoming: [request],
      receivingAllowed: true,
      sent: [],
      notifications: [],
      error: undefined,
    },
  });
  click(el, "[data-view]");
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector('[data-stage="unreachable"] [data-first-read-retry]'),
    ).not.toBeNull(),
  );
  click(el, '[data-stage="unreachable"] [data-first-read-retry]');
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull());
  expect(el.shadowRoot!.querySelector('[data-stage="unreachable"]')).toBeNull();
});

it("a failed transfer list read shows the shared failed-load panel and its Retry asks for a refresh", async () => {
  const snapshot = {
    incoming: [request],
    receivingAllowed: true,
    sent: [],
    notifications: [],
    error: { code: "server.internal" } as unknown,
  };
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api: new TillApi("", async () => json(detail)),
    open: true,
    serviceZones: zones,
    snapshot,
  });
  expect(notice(el)?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
    t("department_transfer.read_failed"),
  );
  const refreshes = vi.fn();
  el.addEventListener("refresh-transfers", refreshes);
  click(el, ".first-read-notice [data-first-read-retry]");
  expect(refreshes).toHaveBeenCalledTimes(1);
  el.snapshot = { ...snapshot, error: undefined };
  await el.updateComplete;
  expect(notice(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-incoming=incoming-1]")).not.toBeNull();
});

const tableRow = (): TableState => ({
  id: "t1",
  label: "T1",
  shortName: "T1",
  zoneId: "terrace",
  state: "free",
  hasOpenTab: false,
  condition: "free",
  pendingDeliveries: 0,
  pendingToServe: 0,
  readyToServe: 0,
  timingBand: "fresh",
  nextReservation: null,
  today: null,
  party: null,
  signals: [],
});

function listFailing(api: TillApi, error: unknown) {
  return mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    serviceZones: zones,
    snapshot: {
      incoming: [request],
      receivingAllowed: true,
      sent: [],
      notifications: [],
      error,
    },
  });
}

it("a tab read that cannot reach the box, under a list that cannot either, shares the list's one panel", async () => {
  let reads = 0;
  const api = new TillApi("", async (url) => {
    if (String(url).endsWith("/tables/state")) return json([]);
    if (++reads === 1) throw new TypeError("offline");
    return json(detail);
  });
  const { el } = await listFailing(api, new TypeError("offline"));
  click(el, "[data-view]");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[role=status][aria-label]")).not.toBeNull();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[role=status][aria-label]")).toBeNull(),
  );
  expect(reads).toBe(1);
  expect(el.shadowRoot!.querySelectorAll(".first-read-notice")).toHaveLength(1);
  const refreshes = vi.fn();
  el.addEventListener("refresh-transfers", refreshes);
  click(el, '[data-stage="unreachable"] [data-first-read-retry]');
  expect(refreshes).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull());
  expect(reads).toBe(2);
});

it("a choices read that cannot reach the box, under a list that cannot either, shares the list's one panel", async () => {
  let tableReads = 0;
  const api = new TillApi("", async (url) => {
    if (String(url).endsWith("/tables/state")) {
      if (++tableReads === 1) throw new TypeError("offline");
      return json([tableRow()]);
    }
    return json(detail);
  });
  const { el } = await listFailing(api, new TypeError("offline"));
  click(el, "[data-view]");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull());
  const saveDisabled = () =>
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")!
      .disabled;
  await vi.waitFor(() => expect(saveDisabled()).toBe(false));
  expect(tableReads).toBe(1);
  expect(el.shadowRoot!.querySelectorAll(".first-read-notice")).toHaveLength(1);
  const refreshes = vi.fn();
  el.addEventListener("refresh-transfers", refreshes);
  click(el, '[data-stage="unreachable"] [data-first-read-retry]');
  expect(refreshes).toHaveBeenCalledTimes(1);
  await el.updateComplete;
  expect(saveDisabled()).toBe(true);
  await vi.waitFor(() => expect(saveDisabled()).toBe(false));
  expect(tableReads).toBe(2);
  expect(
    el
      .shadowRoot!.querySelector<HTMLElement & { options: { value: string }[] }>(
        "[name=destination]",
      )!
      .options.map((option) => option.value),
  ).toEqual(["t1", "zone:terrace"]);
});

it("a tab read refused for its own reason keeps its own panel under a list that cannot reach the box", async () => {
  const api = new TillApi("", async () =>
    json({ error: { code: "department_transfer.tab_unavailable", params: {} } }, 409),
  );
  const { el } = await listFailing(api, new TypeError("offline"));
  click(el, "[data-view]");
  await vi.waitFor(() =>
    expect(
      [...el.shadowRoot!.querySelectorAll(".first-read-notice [role=alert]")].map((alert) =>
        alert.textContent?.trim(),
      ),
    ).toEqual([t("server.none_answering"), t("department_transfer.tab_read_failed")]),
  );
});

const retryLoading = (el: TillDepartmentTransfers) =>
  [
    ...el.shadowRoot!.querySelectorAll<HTMLElement & { loading: boolean }>(
      "[data-first-read-retry]",
    ),
  ].map((button) => button.loading);

it("a tab panel uncovered while its read is still running shows its Try again as running", async () => {
  let reads = 0;
  let answer = (): void => {};
  const api = new TillApi("", async (url) => {
    if (String(url).endsWith("/tables/state")) return json([]);
    if (++reads === 1) throw new TypeError("offline");
    await new Promise<void>((resolve) => (answer = resolve));
    return json(detail);
  });
  const offline = new TypeError("offline");
  const { el } = await listFailing(api, offline);
  click(el, "[data-view]");
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[role=status][aria-label]")).toBeNull(),
  );
  click(el, '[data-stage="unreachable"] [data-first-read-retry]');
  await vi.waitFor(() => expect(reads).toBe(2));
  el.snapshot = { ...el.snapshot, error: undefined };
  await el.updateComplete;
  expect(retryLoading(el)).toEqual([true]);
  answer();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull());
});

it("viewing an already failed tab again shows its Try again as running", async () => {
  let reads = 0;
  let answer = (): void => {};
  const api = new TillApi("", async (url) => {
    if (String(url).endsWith("/tables/state")) return json([]);
    if (++reads === 1) throw new TypeError("offline");
    await new Promise<void>((resolve) => (answer = resolve));
    return json(detail);
  });
  const { el } = await listFailing(api, undefined);
  click(el, "[data-view]");
  await vi.waitFor(() => expect(retryLoading(el)).toEqual([false]));
  click(el, "[data-first-read-retry]");
  await vi.waitFor(() => expect(reads).toBe(2));
  await el.updateComplete;
  expect(retryLoading(el)).toEqual([true]);
  answer();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull());
});

it("a choices panel uncovered while its read is still running shows its Try again as running", async () => {
  let tableReads = 0;
  let answer = (): void => {};
  const api = new TillApi("", async (url) => {
    if (String(url).endsWith("/tables/state")) {
      if (++tableReads === 1) throw new TypeError("offline");
      await new Promise<void>((resolve) => (answer = resolve));
      return json([tableRow()]);
    }
    return json(detail);
  });
  const { el } = await listFailing(api, new TypeError("offline"));
  click(el, "[data-view]");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull());
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")!
        .disabled,
    ).toBe(false),
  );
  click(el, '[data-stage="unreachable"] [data-first-read-retry]');
  await vi.waitFor(() => expect(tableReads).toBe(2));
  el.snapshot = { ...el.snapshot, error: undefined };
  await el.updateComplete;
  expect(retryLoading(el)).toEqual([true]);
  answer();
  await vi.waitFor(() => expect(retryLoading(el)).toEqual([]));
});

it("a tab retry that succeeds moves keyboard focus to the tab", async () => {
  let reads = 0;
  const api = new TillApi("", async (url) => {
    if (String(url).endsWith("/tables/state")) return json([]);
    if (++reads === 1) throw new TypeError("offline");
    return json(detail);
  });
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    serviceZones: zones,
    snapshot: {
      incoming: [request],
      receivingAllowed: true,
      sent: [],
      notifications: [],
      error: undefined,
    },
  });
  click(el, "[data-view]");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull(),
  );
  expect(
    getComputedStyle(el.shadowRoot!.querySelector("section > .first-read-notice")!).marginTop,
  ).toBe("0px");
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  const heading = await vi.waitFor(() => {
    const heading = el.shadowRoot!.querySelector("[data-current-tab]");
    expect(heading).not.toBeNull();
    return heading;
  });
  expect(reads).toBe(2);
  expect(el.shadowRoot!.activeElement).toBe(heading);
});

it("a tab retry that succeeds leaves focus the person moved while it waited", async () => {
  let reads = 0;
  let answer = (): void => {};
  const api = new TillApi("", async (url) => {
    if (String(url).endsWith("/tables/state")) return json([]);
    if (++reads === 1) throw new TypeError("offline");
    await new Promise<void>((resolve) => (answer = resolve));
    return json(detail);
  });
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    serviceZones: zones,
    snapshot: {
      incoming: [request],
      receivingAllowed: true,
      sent: [],
      notifications: [],
      error: undefined,
    },
  });
  click(el, "[data-view]");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull(),
  );
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(reads).toBe(2));
  const back = el.shadowRoot!.querySelector<HTMLElement>(".heading-back")!;
  back.focus();
  answer();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull());
  expect(back.getRootNode()).toBe(el.shadowRoot);
  expect(composedContains(back, deepActiveElement())).toBe(true);
});

it("a choices retry that succeeds moves keyboard focus to the form's first field", async () => {
  let tableReads = 0;
  const api = new TillApi("", async (url) => {
    if (String(url).endsWith("/tables/state")) {
      if (++tableReads === 1) throw new TypeError("offline");
      return json([tableRow()]);
    }
    return json(detail);
  });
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api,
    open: true,
    serviceZones: zones,
    snapshot: {
      incoming: [request],
      receivingAllowed: true,
      sent: [],
      notifications: [],
      error: undefined,
    },
  });
  click(el, "[data-view]");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull());
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull(),
  );
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(notice(el)).toBeNull());
  expect(tableReads).toBe(2);
  expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("[name=destination]"));
});

it("a list that recovers while its Try again has focus moves focus to the list's first heading", async () => {
  const snapshot = {
    incoming: [request],
    receivingAllowed: true,
    sent: [],
    notifications: [],
    error: { code: "server.internal" } as unknown,
  };
  const { el } = await listFailing(new TillApi("", async () => json(detail)), snapshot.error);
  await slidIn(slideOf(el).sheet);
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  el.snapshot = { ...snapshot, error: undefined };
  await el.updateComplete;
  expect(notice(el)).toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("wt-step-sheet > h3"));
  expect(el.shadowRoot!.activeElement?.textContent).toBe(t("department_transfer.to_answer"));
});

it("a heading that took focus after Try again stops being focusable once focus leaves it", async () => {
  const snapshot = {
    incoming: [request],
    receivingAllowed: true,
    sent: [],
    notifications: [],
    error: { code: "server.internal" } as unknown,
  };
  const { el } = await listFailing(new TillApi("", async () => json(detail)), snapshot.error);
  await slidIn(slideOf(el).sheet);
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  el.snapshot = { ...snapshot, error: undefined };
  await el.updateComplete;
  const heading = el.shadowRoot!.querySelector("wt-step-sheet > h3")!;
  expect(el.shadowRoot!.activeElement).toBe(heading);
  el.shadowRoot!.querySelector("wt-answer-row")!.focus();
  expect(heading.hasAttribute("tabindex")).toBe(false);
});

it("opening the window never puts focus on a heading", async () => {
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api: new TillApi("", async () => json(detail)),
    open: true,
    snapshot: {
      incoming: [request],
      receivingAllowed: true,
      sent: [],
      notifications: [],
      error: undefined,
    },
  });
  const dialog = el
    .shadowRoot!.querySelector("wt-step-sheet")!
    .shadowRoot!.querySelector("wt-dialog")!;
  await dialog.updateComplete;
  await vi.waitFor(() => expect(dialog.shadowRoot!.querySelector("dialog")!.open).toBe(true));
  const focused = deepActiveElement();
  expect(composedContains(dialog, focused)).toBe(true);
  expect(focused?.localName).not.toBe("h3");
});

it("an acceptance keeps Save enabled after its tables failed to load, since the table is optional", async () => {
  const api = new TillApi("", async (url) =>
    String(url).endsWith("/tables/state")
      ? json({ error: { code: "server.internal", params: {} } }, 500)
      : json(detail),
  );
  const { el } = await listFailing(api, undefined);
  click(el, "[data-view]");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull());
  await vi.waitFor(() =>
    expect(notice(el)?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      t("floor.read_failed"),
    ),
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")!
      .disabled,
  ).toBe(false);
});

it.each(["allergy.invalid", "party.out_of_date", "offline"])(
  "keeps the guest after %s on Accept",
  async (code) => {
    const { el, writes, question } = await acceptAtTable();
    const error = code === "offline" ? new TypeError() : { code, field: "guests.0.who" };
    vi.spyOn(el.api, "acceptDepartmentTransfer").mockRejectedValueOnce(error);
    await change(el, "destination", "table-one");
    click(el, "[data-save-transfer]");
    const dialog = await question();
    const root = dialog.shadowRoot!;
    const press = (selector: string) => userEvent.click(root.querySelector<HTMLElement>(selector)!);
    await press("[data-allergies]");
    const who = () => root.querySelector("wt-input")!;
    await userEvent.fill(who().shadowRoot!.querySelector("input")!, "Sam");
    await press('[data-code="milk"]');
    await press("[data-primary]");
    await vi.waitFor(() => expect(dialog.refusal).not.toBe(""));
    expect(dialog.isConnected).toBe(true);
    expect(who().value).toBe("Sam");
    if (code === "allergy.invalid") {
      expect(root.querySelector("wt-form-actions")!.error).toBe(dialog.refusal);
      expect(who().error).toBe("");
    }
    await press("[data-primary]");
    await vi.waitFor(() =>
      expect(writes[0]?.body).toMatchObject({
        allergy: { party: { guests: [{ who: "Sam", allergens: { milk: {} } }] } },
      }),
    );
  },
);

it("shows the receiving zone after accepting a long transfer", async () => {
  const lines = Array.from({ length: 25 }, (_, i) => ({
    id: String(i),
    name: "Soup",
    variantName: null,
    quantity: "1.000",
    unitPriceGross: "2.80",
    note: null,
    parentLineId: null,
  }));
  const { el } = await mount(undefined, [], undefined, lines);
  const root = el.shadowRoot!;
  const dishes = root.querySelector("wt-disclosure")!;
  expect(dishes?.heading).toBe("25 items");
  expect(dishes.open).toBe(false);
  await userEvent.click(dishes.shadowRoot!.querySelector("button")!);
  await dishes.whenSettled();
  expect(dishes.querySelector("[data-current-lines]")?.textContent).toContain("Soup");
  expect(dishes.querySelector(".empty-read-message")).toBeNull();
  await userEvent.click(root.querySelector("[data-save-transfer]")!);
  await vi.waitFor(() => {
    const field = root.querySelector("[name=destination]")!.getBoundingClientRect();
    expect(field.top).toBeGreaterThanOrEqual(0);
    expect(field.bottom).toBeLessThanOrEqual(innerHeight);
  });
});

it.each(["placed", "settled"] as const)(
  "rereads a changed order and keeps only a valid destination when now %s",
  async (status) => {
    const { el, writes } = await mount();
    const root = el.shadowRoot!;
    const save = () =>
      root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save-transfer]");
    await vi.waitFor(() => expect(save()?.disabled).toBe(false));
    await change(el, "destination", "zone:terrace");
    vi.spyOn(el.api, "acceptDepartmentTransfer").mockRejectedValueOnce({
      code: "working_order.out_of_date",
    });
    vi.spyOn(el.api, "getDepartmentTransfer").mockResolvedValueOnce({
      ...detail,
      tab: { ...detail.tab, revision: 10, label: "Dinner", status },
    });
    click(el, "[data-save-transfer]");
    await vi.waitFor(() =>
      expect(root.querySelector("[data-current-tab]")?.textContent).toContain(
        status === "placed" ? "Dinner · unpaid" : "Dinner · paid",
      ),
    );
    await vi.waitFor(() => expect(save()?.disabled).toBe(false));
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("[data-transfer-actions]")
        ?.error,
    ).toBe("Not accepted: someone else changed this order.");
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=destination]")?.value,
    ).toBe(status === "placed" ? "zone:terrace" : "");
    click(el, "[data-save-transfer]");
    if (status === "placed")
      await vi.waitFor(() =>
        expect(writes[0]?.body).toMatchObject({ revision: 10, zoneId: "terrace" }),
      );
    else expect(writes).toEqual([]);
  },
);

it.each([
  ["accept", "declined", undefined, "No.\u00a012 · Lunch was already declined."],
  ["decline", "accepted", undefined, "No.\u00a012 · Lunch was already accepted."],
  ["accept", "accepted", undefined, "No.\u00a012 · Lunch was already accepted."],
  ["accept", "accepted", "Table 4", "No.\u00a012 · Lunch was already accepted: Table 4."],
  ["decline", "declined", undefined, "No.\u00a012 · Lunch was already declined."],
] as const)(
  "rereads after server.internal on %s, keeps the choice and reports %s (%s) on retry",
  async (action, outcome, tableLabel, message) => {
    const { el } = await mount("department_transfer.not_pending", [], {
      requestId: request.id,
      outcome,
      tableLabel,
    });
    const method = action === "accept" ? "acceptDepartmentTransfer" : "declineDepartmentTransfer";
    vi.spyOn(el.api, method).mockRejectedValueOnce({ code: "server.internal" });
    const refresh = vi.fn();
    el.addEventListener("refresh-transfers", refresh);
    const field = action === "accept" ? "destination" : "reason";
    const value = action === "accept" ? "zone:terrace" : "Closing soon";
    if (action === "decline") {
      click(el, "[data-decline]");
      await el.updateComplete;
    }
    await change(el, field, value);
    click(el, "[data-save-transfer]");
    await expect
      .poll(() => el.shadowRoot!.querySelector("wt-form-actions")?.error)
      .toBe("Request unsuccessful, please try again.");
    expect(refresh).toHaveBeenCalledOnce();
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { value: string }>(`[name=${field}]`)?.value,
    ).toBe(value);

    const closed = vi.fn();
    const changed = vi.fn();
    el.addEventListener("close-transfers", closed);
    el.addEventListener("transfer-changed", changed);
    click(el, "[data-save-transfer]");
    if (!outcome.startsWith(action)) {
      await expect
        .poll(() => el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim())
        .toBe(message);
      expect(changed).not.toHaveBeenCalled();
      return;
    }
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(changed).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ detail: expect.objectContaining({ confirmation: message }) }),
    );
  },
);

it("confirms the chosen table once when the allergy retry finds the acceptance", async () => {
  const { el, question } = await acceptAtTable("Table 1");
  const changed = vi.fn();
  el.addEventListener("transfer-changed", changed);
  vi.spyOn(el.api, "acceptDepartmentTransfer")
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockRejectedValueOnce({
      code: "department_transfer.not_pending",
      requestId: request.id,
      outcome: "accepted",
      tableLabel: "Table 1",
    });
  await change(el, "destination", "table-one");
  click(el, "[data-save-transfer]");
  const dialog = await question();
  const confirm = () =>
    userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await confirm();
  await vi.waitFor(() => expect(dialog.retryOnly).toBe(true));
  await confirm();
  await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
  expect(changed).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      detail: expect.objectContaining({ confirmation: "No.\u00a012 · Lunch is at Table 1" }),
    }),
  );
});

it.each([false, true])("explains an ended request under More (pressed: %s)", async (pressed) => {
  const answer = { requestId: request.id, outcome: "withdrawn" };
  const { el } = await mount("department_transfer.not_pending", [], answer);
  if (pressed) {
    click(el, "[data-decline]");
    await el.updateComplete;
    click(el, "[data-save-transfer]");
  } else {
    vi.spyOn(el.api, "getDepartmentTransfer").mockRejectedValueOnce({
      code: "department_transfer.not_pending",
      ...answer,
    });
    el.snapshot = { ...el.snapshot, incoming: [] };
  }
  const root = el.shadowRoot!;
  await expect
    .poll(() =>
      root
        .querySelector("wt-step-sheet > [role=alert], wt-step-sheet > p[role=status]:last-child")
        ?.textContent?.trim(),
    )
    .toBe("Deli withdrew its request for No.\u00a012 · Lunch.");
  expect(root.querySelector("wt-step-sheet > [role=alert]") !== null).toBe(pressed);
  expect(root.querySelector("[data-current-tab]")).toBeNull();
});

it.each([false, true])(
  "closes a targeted request with the actual table (pressed: %s)",
  async (pressed) => {
    const answer = { requestId: request.id, outcome: "accepted", tableLabel: "Window" };
    const { el } = await mount("department_transfer.not_pending", [], answer, [], false, false);
    el.entry = { requestId: request.id };
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull(),
    );
    const close = vi.fn();
    el.addEventListener("close-transfers", close);
    if (pressed) {
      await change(el, "destination", "zone:terrace");
      click(el, "[data-save-transfer]");
    } else {
      vi.spyOn(el.api, "getDepartmentTransfer").mockRejectedValueOnce({
        code: "department_transfer.not_pending",
        ...answer,
      });
      el.snapshot = { ...el.snapshot, incoming: [] };
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-current-tab]")).not.toBeNull();
    }
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(close.mock.calls[0]![0].detail).toMatchObject({
      message: "No.\u00a012 · Lunch was already accepted: Window.",
      refused: pressed,
    });
  },
);

it("reads the outcome once when a direct request ends during the allergy question", async () => {
  const { el } = await mount(
    undefined,
    [{ ...tableRow(), id: "table-one" }],
    undefined,
    [],
    false,
    false,
  );
  el.entry = { requestId: request.id };
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-save-transfer]")).not.toBeNull(),
  );
  await change(el, "destination", "table-one");
  click(el, "[data-save-transfer]");
  await vi.waitUntil(() => el.shadowRoot!.querySelector("till-party-allergy-dialog"));
  const read = vi.spyOn(el.api, "getDepartmentTransfer").mockRejectedValue({
    code: "department_transfer.not_pending",
    requestId: request.id,
    outcome: "withdrawn",
  });
  const close = vi.fn();
  el.addEventListener("close-transfers", close);
  el.snapshot = { ...el.snapshot, incoming: [] };
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(read).toHaveBeenCalledOnce();
});
