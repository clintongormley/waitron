import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { NavigationGuard, type WtDataTable } from "@waitron/ui";
import { LiveData, tableNoMatches } from "@waitron/dashboard-kit";
import {
  cleanupWidgets,
  dateFilter,
  dateFilterField,
  mountWidget,
  openCustomDates,
} from "../widgets/test-helpers.js";
import { es } from "../i18n/strings.js";
import { setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type {
  OrderDeliveryAttempt,
  OrderRowDto,
  OrdersPageDto,
  OrdersPageQuery,
} from "../api/orders-api.js";
import type { OrderReprintDialog } from "../widgets/order-reprint-dialog.js";
import "./orders-screen.js";
import type { OrdersScreen } from "./orders-screen.js";

const ROW: OrderRowDto = {
  kind: "bill",
  id: "0f8fad5b-d9cb-469f-a165-70867728950e",
  at: "2026-09-30T12:00:00.000Z",
  orderNumber: 12,
  label: "Lunch",
  partyId: null,
  partyName: null,
  tables: ["Table 5"],
  counter: false,
  saleId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  invoiceNumber: "A/12",
  invoiceType: "F2",
  correctives: ["R/2"],
  status: "left_without_paying",
  credited: "in_part",
  total: "30.00",
  stillOwed: "15.00",
  staff: [{ id: "person-1", name: "Ana" }],
  departedAt: "2026-09-30T13:00:00.000Z",
};
const PAGE: OrdersPageDto = {
  rows: [ROW],
  total: 101,
  page: 0,
  pageSize: 50,
  from: "2026-09-30",
  to: "2026-09-30",
};

function stubApi(overrides: Record<string, unknown> = {}): DashboardApi {
  const api = {
    listOrdersPage: vi.fn().mockResolvedValue(PAGE),
    listOrderStaff: vi.fn().mockResolvedValue({ staff: [{ id: "person-1", name: "Ana" }] }),
    getOrder: vi.fn().mockResolvedValue({
      row: ROW,
      lines: [],
      timeZone: "UTC",
      guest: {},
      discounts: [],
      takenOffByBox: [],
      invoices: [],
      tenders: [],
      payments: [],
      party: null,
      departure: null,
      reprints: [],
    }),
    getOrderPrinters: vi.fn().mockResolvedValue([{ id: "printer-1", name: "Bar printer" }]),
    reprintOrder: vi.fn().mockResolvedValue({ jobId: "job-1", invoiceNumber: ROW.invoiceNumber }),
    liveData: new LiveData(),
    ...overrides,
  };
  return {
    ...api,
    background: {
      ...api,
      listOrdersPage: vi
        .fn()
        .mockImplementation(async (query: OrdersPageQuery) => ({ ...PAGE, page: query.page })),
      getOrder: vi.fn().mockResolvedValue({
        row: ROW,
        lines: [],
        timeZone: "UTC",
        guest: {},
        discounts: [],
        takenOffByBox: [],
        invoices: [],
        tenders: [],
        payments: [],
        party: null,
        departure: null,
        reprints: [],
      }),
    },
  } as unknown as DashboardApi;
}

/** A full invoice's detail whose original went to the A4 printer, listed second. */
function fullDetail(row: OrderRowDto) {
  return {
    row,
    lines: [],
    timeZone: "UTC",
    guest: {},
    discounts: [],
    takenOffByBox: [],
    invoices: [],
    tenders: [],
    payments: [],
    party: null,
    departure: null,
    reprints: [],
    invoicePdfDownloads: [],
    deliveries: {
      current: null,
      originalCompleted: true,
      originalPrinterId: "page-1",
      actions: {
        retryOriginal: null,
        print: {
          printers: [
            { id: "printer-1", name: "Bar printer", kind: "receipt" },
            { id: "page-1", name: "Office printer", kind: "a4" },
          ],
          designation: "duplicate",
        },
        receiptInstead: null,
        email: null,
      },
      history: [],
    },
  };
}

async function loaded(api = stubApi()) {
  const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", { api });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-data-table")?.rows).toHaveLength(1),
  );
  return { el, api };
}

const windowOpen = (picker: OrderReprintDialog) =>
  picker.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!.open;

/** Prints on the only printer offered, and waits for the print window to close. */
async function printReceipt(picker: OrderReprintDialog) {
  await vi.waitFor(() =>
    expect(picker.shadowRoot!.querySelector("wt-combobox")?.value).toBe("printer-1"),
  );
  expect(windowOpen(picker)).toBe(true);
  await userEvent.click(picker.shadowRoot!.querySelector<HTMLElement>("[data-test=print]")!);
  await expect.poll(() => windowOpen(picker)).toBe(false);
}

/** What the notice drawn directly in `parent` says. */
const shownNotice = (parent: ParentNode) =>
  [...parent.children]
    .find((child) => child.matches("wt-toast"))
    ?.shadowRoot!.querySelector('[role="status"]')
    ?.textContent?.trim();

beforeEach(() => {
  setLocale("en-GB");
  history.replaceState(null, "", "/orders");
  sessionStorage.removeItem("waitron.orders.table");
  localStorage.removeItem("waitron.orders.table:columns");
});
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

describe("dashboard Orders", () => {
  it("uses the shared panel and tags to filter an empty Orders table", async () => {
    history.replaceState(null, "", "/orders/dates/any/q/Lunch");
    const empty = { ...PAGE, rows: [], total: 0 };
    const staffId = "aef3c6b5-ade2-4507-8cb7-a7fe17757686";
    const api = stubApi({
      listOrdersPage: vi.fn().mockResolvedValue(empty),
      listOrderStaff: vi.fn().mockResolvedValue({ staff: [{ id: staffId, name: "Ana" }] }),
    });
    const read = vi.mocked(api.background.listOrdersPage).mockResolvedValue(empty);
    const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", { api });
    await expect.element(page.getByText(tableNoMatches("en-GB"), { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Filters", exact: true }).click({ timeout: 1000 });
    const choose = async (field: string, value: string) => {
      const combo = el.shadowRoot!.querySelector(`wt-combobox[name=${field}]`)!;
      await page.elementLocator(combo.shadowRoot!.querySelector(".trigger")!).click();
      await page.getByRole("option", { name: value, exact: true }).click();
    };
    await choose("status", "Open");
    await page.getByRole("switch", { name: "Only credited" }).click();
    await choose("staff", "Ana");
    await page.getByRole("textbox", { name: "Table", exact: true }).fill("Table 5");
    await expect
      .poll(() => read.mock.lastCall?.[0])
      .toMatchObject({
        anyDate: true,
        credited: true,
        staff: staffId,
        status: "open",
        table: "Table 5",
        q: "Lunch",
        page: 0,
      });
    await page.getByRole("button", { name: "Close filters" }).click();
    await expect.element(page.getByRole("button", { name: "Filters 4" })).toBeVisible();
    for (const tag of ["Status: Open", "Status: Only credited", "Staff: Ana", "Table: Table 5"])
      await expect.element(page.getByText(tag, { exact: true })).toBeVisible();

    const staffTag = page.getByRole("button", { name: /Staff: Ana/ });
    await staffTag.click();
    await expect.element(staffTag).not.toBeInTheDocument();
    await expect
      .poll(() => read.mock.lastCall?.[0])
      .toMatchObject({ status: "open", staff: undefined });

    await openCustomDates(el);
    dateFilterField(el, "from").dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "2026-09-01" } }),
    );
    await page.getByRole("button", { name: "Clear all" }).click();
    await expect
      .poll(() => read.mock.lastCall?.[0])
      .toMatchObject({
        anyDate: true,
        q: "Lunch",
        status: "all",
        credited: false,
        staff: undefined,
        table: undefined,
      });
    await expect.element(page.getByRole("button", { name: "Filters", exact: true })).toBeVisible();
    expect(dateFilterField(el, "from").value).toBe("2026-09-01");
    expect(dateFilterField(el, "to").value).toBe("");
  });

  it("draws Loading orders until the first page answers", async () => {
    let finish!: (value: OrdersPageDto) => void;
    const first = new Promise<OrdersPageDto>((resolve) => {
      finish = resolve;
    });
    const api = stubApi({ listOrdersPage: vi.fn().mockReturnValue(first) });
    const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", { api });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await vi.waitFor(() => expect(api.listOrdersPage).toHaveBeenCalledTimes(1));
    expect(table.shadowRoot!.textContent).toContain("Loading orders");
    finish(PAGE);
    await vi.waitFor(() => expect(table.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(1));
    expect(table.shadowRoot!.textContent).not.toContain("Loading orders");
  });

  it("clears the historical bounds for Any date and restores the preset through Back and Forward", async () => {
    history.replaceState(null, "", "/orders/from/2026-08-01/to/2026-08-29");
    const { api } = await loaded();
    const read = vi.mocked(api.background.listOrdersPage);
    const choose = async (choice: string) => {
      await page.getByRole("button", { name: /^Opened:/ }).click({ timeout: 1000 });
      await page.getByRole("menuitemradio", { name: choice }).click();
    };
    await choose("Any date");
    expect(location.pathname).toBe("/orders/dates/any");
    await expect.poll(() => read.mock.lastCall?.[0]).toMatchObject({ anyDate: true });
    expect(read.mock.lastCall?.[0].from).toBeUndefined();
    expect(read.mock.lastCall?.[0].to).toBeUndefined();

    history.back();
    await expect.element(page.getByRole("button", { name: /^Opened:.*Aug/ })).toBeVisible();
    history.forward();
    await expect.element(page.getByRole("button", { name: "Opened: Any date" })).toBeVisible();
    await choose("This business day");
    expect(location.pathname).toBe("/orders");
    await expect.poll(() => read.mock.lastCall?.[0]).toMatchObject({ anyDate: false });
    expect(read.mock.lastCall?.[0].from).toBeUndefined();
    expect(read.mock.lastCall?.[0].to).toBeUndefined();
  });

  it.each([
    ["the business day", "/orders", "2026-09-30"],
    ["Any date", "/orders/dates/any", ""],
  ])(
    "applies a custom range from %s as soon as both dates are present",
    async (_mode, address, from) => {
      history.replaceState(null, "", address);
      const { el, api } = await loaded();
      const read = vi.mocked(api.background.listOrdersPage);
      await openCustomDates(el);
      expect(dateFilterField(el, "from").value).toBe(from);
      dateFilterField(el, "to").dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "2026-10-05" } }),
      );
      if (!from) {
        expect(location.pathname).toBe("/orders/dates/any");
        dateFilterField(el, "from").dispatchEvent(
          new CustomEvent("wt-change", { detail: { value: "2026-09-30" } }),
        );
      }
      await expect
        .poll(() => read.mock.lastCall?.[0])
        .toMatchObject({
          from: "2026-09-30",
          to: "2026-10-05",
          anyDate: false,
        });
      expect(location.pathname).toBe("/orders/from/2026-09-30/to/2026-10-05");
    },
  );

  it.each([390, 1280])("keeps Filters beside the date chip at %i px", async (width) => {
    const viewport = [innerWidth, innerHeight] as const;
    await page.viewport(width, 800);
    onTestFinished(() => page.viewport(...viewport));
    const { el } = await loaded();
    const trigger = page.getByRole("button", { name: /^Opened:/ });
    const before = trigger.element().getBoundingClientRect();
    await openCustomDates(el);
    const after = trigger.element().getBoundingClientRect();
    const from = dateFilterField(el, "from").getBoundingClientRect();
    const filters = page.getByRole("button", { name: "Filters", exact: true });
    const filterBox = filters.element().getBoundingClientRect();
    const search = el.shadowRoot!.querySelector("wt-input[name=q]")!.getBoundingClientRect();
    expect(filterBox.top).toBeCloseTo(after.top);
    expect(filterBox.left).toBeGreaterThan(after.right);
    if (width === 390) expect(search.top).toBeGreaterThan(from.bottom);
    else expect(search.top).toBeCloseTo(after.top);
    expect(after.top).toBeCloseTo(before.top);
    expect(after.left).toBeCloseTo(before.left);
    expect(from.top).toBeGreaterThan(after.bottom);
  });

  it("keeps Any date and Only credited when the staff filter returns to Anyone", async () => {
    const { el, api } = await loaded(
      stubApi({
        listOrderStaff: vi.fn().mockResolvedValue({
          staff: [{ id: "aef3c6b5-ade2-4507-8cb7-a7fe17757686", name: null }],
        }),
      }),
    );
    const read = vi.mocked(api.background.listOrdersPage);
    await page.getByRole("button", { name: /^Opened:/ }).click();
    await page.getByRole("menuitemradio", { name: "Any date" }).click();
    await expect.poll(() => read.mock.lastCall?.[0].anyDate).toBe(true);
    expect(dateFilter(el).shadowRoot!.querySelector("wt-input")).toBeNull();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByRole("switch", { name: "Only credited" }).click();
    const staff = el.shadowRoot!.querySelector("wt-combobox[name=staff]")!;
    await page.elementLocator(staff.shadowRoot!.querySelector(".trigger")!).click();
    await page.getByRole("option", { name: "Unknown person", exact: true }).click();
    await expect
      .poll(() => read.mock.lastCall?.[0])
      .toMatchObject({
        anyDate: true,
        credited: true,
        staff: "aef3c6b5-ade2-4507-8cb7-a7fe17757686",
      });
    await page.elementLocator(staff.shadowRoot!.querySelector(".trigger")!).click();
    await page.getByRole("option", { name: "Anyone", exact: true }).click();
    await expect
      .poll(() => read.mock.lastCall?.[0])
      .toMatchObject({
        anyDate: true,
        credited: true,
        staff: undefined,
      });
  });

  it("finds the bills the box closed, on the last night until somebody chooses dates", async () => {
    const api = stubApi();
    const read = vi.mocked(api.background.listOrdersPage);
    let answer = () => {};
    const waits = new Promise<void>((resolve) => (answer = resolve));
    read.mockImplementation(async ({ from, to }) => {
      await waits;
      return { ...PAGE, from: from ?? "2026-09-29", to: to ?? "2026-09-29" };
    });
    const { el } = await loaded(api);
    await expect.element(page.getByText("30 Sep 2026", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    const box = page.getByRole("switch", { name: "Closed by the box" });
    await box.click();
    await expect
      .element(page.getByRole("button", { name: "Closed: Previous business day" }))
      .toBeVisible();
    // Today's date is not shown as the last night's while the list loads.
    expect(dateFilter(el).textContent).not.toContain("30 Sep 2026");
    answer();
    await expect.element(page.getByText("29 Sep 2026", { exact: true })).toBeVisible();
    const place = (name: string) =>
      el.shadowRoot!.querySelector(`wt-switch[name=${name}]`)!.getBoundingClientRect();
    expect(place("closedByBox").top).toBeGreaterThanOrEqual(place("credited").bottom);
    expect(location.pathname).toBe("/orders/closed/box");
    expect(read.mock.lastCall?.[0]).toMatchObject({ closedByBox: true, anyDate: false });
    expect(read.mock.lastCall?.[0].from).toBeUndefined();
    await expect
      .element(page.getByText("Status: Closed by the box", { exact: true }))
      .toBeVisible();

    await openCustomDates(el);
    expect(dateFilterField(el, "from")).toMatchObject({ label: "From", value: "2026-09-29" });
    expect(dateFilterField(el, "to").label).toBe("To");
    dateFilterField(el, "from").dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "2026-09-01" } }),
    );
    expect(location.pathname).toBe("/orders/closed/box/from/2026-09-01/to/2026-09-29");
    await page.getByRole("button", { name: "Clear all" }).click();
    expect(location.pathname).toBe("/orders/from/2026-09-01/to/2026-09-29");
    await expect.element(box).not.toBeChecked();
  });

  it("keeps Any date when the box's bills are chosen, and when they no longer are", async () => {
    history.replaceState(null, "", "/orders/dates/any");
    await loaded();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByRole("switch", { name: "Closed by the box" }).click();
    await expect.element(page.getByRole("button", { name: "Closed: Any date" })).toBeVisible();
    expect(location.pathname).toBe("/orders/closed/box/dates/any");
    await page.getByRole("button", { name: "Close filters" }).click();
    await page.getByRole("button", { name: /Status: Closed by the box/ }).click();
    await expect.element(page.getByRole("button", { name: "Opened: Any date" })).toBeVisible();
    expect(location.pathname).toBe("/orders/dates/any");
  });

  it("shows a counter bill by its label when it has no order number or table", async () => {
    const row: OrderRowDto = {
      ...ROW,
      orderNumber: null,
      label: "Lunch takeaway",
      tables: [],
      counter: true,
      invoiceNumber: null,
      invoiceType: null,
      staff: [{ id: "person-1", name: null }],
    };
    await loaded(stubApi({ listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [row] }) }));
    const order = page.getByRole("row").filter({ hasText: "Lunch takeaway" });
    await expect
      .element(order.getByRole("cell", { name: "Lunch takeaway", exact: true }))
      .toBeVisible();
    await expect.element(order.getByRole("cell", { name: "Counter", exact: true })).toBeVisible();
    await expect
      .element(order.getByRole("cell", { name: "Unknown person", exact: true }))
      .toBeVisible();
  });

  it("shows a fully credited paid bill and keeps the recorded departure visible", async () => {
    const row: OrderRowDto = { ...ROW, status: "paid", credited: "in_full", stillOwed: null };
    await loaded(stubApi({ listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [row] }) }));
    const order = page.getByRole("row").filter({ hasText: "A/12" });
    await expect.element(order.getByText("Credited in full", { exact: true })).toBeVisible();
    await expect.element(order.getByText(/^Left without paying \(/)).toBeVisible();
  });

  it("leaves Bill and Table blank for an invoice issued without an order", async () => {
    const row: OrderRowDto = {
      ...ROW,
      kind: "sale",
      orderNumber: null,
      label: null,
      tables: [],
      status: "paid",
      credited: null,
      stillOwed: null,
      departedAt: null,
    };
    await loaded(stubApi({ listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [row] }) }));
    const order = page.getByRole("row").filter({ hasText: "A/12" });
    const cells = order.getByRole("cell");
    await expect.element(cells.nth(1)).toMatchTextContent(/^\s*$/);
    await expect.element(cells.nth(2)).toMatchTextContent(/^\s*$/);
  });

  it("keeps the status and staff choices readable in the Filters panel", async () => {
    const { el } = await loaded();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    for (const name of ["status", "staff"]) {
      const choice = el.shadowRoot!.querySelector<HTMLElement>(`wt-combobox[name=${name}]`)!;
      expect(choice.getBoundingClientRect().width).toBeGreaterThan(140);
    }
  });

  it("draws the staff filter's Anyone choice as a value", async () => {
    const { el } = await loaded();
    const staff = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      'wt-combobox[name="staff"]',
    )!;
    await staff.updateComplete;
    const shown = staff.shadowRoot!.querySelector<HTMLElement>(".trigger .value")!;
    expect(shown.textContent).toBe("Anyone");
    expect(shown.classList.contains("placeholder")).toBe(false);
    expect(getComputedStyle(shown).fontStyle).toBe("normal");
  });

  it("shows a debt's status, credit mark and still owed, with the row menu pinned", async () => {
    const { el } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.columns.find((column) => column.key === "actions")?.pinned).toBe("end");
    expect.soft(table.columns.find((column) => column.key === "total")?.numeric).toBe(true);
    expect.soft(table.columns.find((column) => column.key === "owed")?.numeric).toBe(true);
    expect(table.shadowRoot!.textContent).toContain("Left without paying");
    expect(table.shadowRoot!.textContent).toContain("Credited in part");
    expect(table.shadowRoot!.textContent).toContain("€15.00");
  });

  it("places each corrective below its invoice number", async () => {
    const { el } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const invoice = table.shadowRoot!.querySelectorAll("tbody tr td")[3]!;
    expect(invoice.textContent).toContain("A/12");
    expect(
      [...invoice.querySelectorAll("span[part=mark]")].map((mark) => mark.textContent),
    ).toEqual(["R/2"]);
  });

  it.each([
    ["F1", "Full invoice"],
    ["F2", "Receipt"],
  ])("labels a filed %s beside its number", async (invoiceType, label) => {
    const api = stubApi({
      listOrdersPage: vi.fn().mockResolvedValue({
        ...PAGE,
        rows: [{ ...ROW, invoiceType }],
      }),
    });
    const { el } = await loaded(api);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const invoice = table.shadowRoot!.querySelectorAll("tbody tr td")[3]!;
    expect(invoice.textContent).toContain("A/12");
    expect(invoice.textContent).toContain(label);
  });

  it("keeps dates when choosing Unpaid and writes them into the address", async () => {
    const { el, api } = await loaded();
    const choose = (name: string, value: string) =>
      (el.shadowRoot!.querySelector(`[name=${name}]`) ?? dateFilterField(el, name)).dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    await openCustomDates(el);
    choose("from", "2026-09-01");
    choose("to", "2026-09-02");
    choose("status", "unpaid");
    await vi.waitFor(() =>
      expect(location.pathname).toBe("/orders/status/unpaid/from/2026-09-01/to/2026-09-02"),
    );
    expect(
      (api.background.listOrdersPage as ReturnType<typeof vi.fn>).mock.lastCall?.[0],
    ).toMatchObject({
      status: "unpaid",
      from: "2026-09-01",
      to: "2026-09-02",
    });
  });

  it("does not send an empty date after one end of a range is cleared", async () => {
    history.replaceState(null, "", "/orders/from/2026-09-01/to/2026-09-02");
    const { el, api } = await loaded();
    const choose = (name: string, value: string) =>
      (el.shadowRoot!.querySelector(`[name=${name}]`) ?? dateFilterField(el, name)).dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    choose("from", "");
    choose("status", "paid");
    await vi.waitFor(() => expect(api.background.listOrdersPage).toHaveBeenCalled());
    expect(
      (api.background.listOrdersPage as ReturnType<typeof vi.fn>).mock.lastCall?.[0],
    ).toMatchObject({
      status: "paid",
      from: undefined,
      to: undefined,
    });
  });

  it("accepts a paid status from the address and asks the server to apply session scope", async () => {
    history.replaceState(null, "", "/orders/status/paid");
    const { el, api } = await loaded();
    const status = el.shadowRoot!.querySelector<
      HTMLElement & { options: { value: string }[]; value: string }
    >("wt-combobox[name=status]")!;
    expect(status.options.map((option) => option.value)).toContain("paid");
    expect(status.value).toBe("paid");
    expect((api.listOrdersPage as ReturnType<typeof vi.fn>).mock.lastCall?.[0].status).toBe("paid");
  });

  it("requests only the next page and resets it when a filter changes", async () => {
    const { el, api } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    table.dispatchEvent(new CustomEvent("wt-page-change", { detail: { page: 1 } }));
    await vi.waitFor(() =>
      expect(vi.mocked(api.background.listOrdersPage).mock.lastCall?.[0].page).toBe(1),
    );
    expect(api.listOrdersPage).toHaveBeenCalledTimes(1);
    el.shadowRoot!.querySelector("[name=status]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "paid" } }),
    );
    await vi.waitFor(() =>
      expect(vi.mocked(api.background.listOrdersPage).mock.lastCall?.[0]).toMatchObject({
        page: 0,
        status: "paid",
      }),
    );
    expect(table.serverPaging).toMatchObject({ total: 101, pageSize: 50 });
  });

  it("restores the header sort before the first read and sends only supported sorts", async () => {
    sessionStorage.setItem(
      "waitron.orders.table",
      JSON.stringify({ sortKey: "total", sortDirection: "descending" }),
    );
    const { el, api } = await loaded();
    expect(vi.mocked(api.listOrdersPage).mock.calls).toHaveLength(1);
    expect(vi.mocked(api.listOrdersPage).mock.lastCall?.[0]).toMatchObject({
      page: 0,
      sortKey: "total",
      sortDirection: "descending",
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(table.columns.filter((column) => column.sortValue).map((column) => column.key)).toEqual([
      "opened",
      "invoice",
      "total",
    ]);
    table.dispatchEvent(
      new CustomEvent("wt-query-change", {
        detail: { search: "ignored", filters: {}, sortKey: "opened", sortDirection: "ascending" },
      }),
    );
    await vi.waitFor(() =>
      expect(vi.mocked(api.background.listOrdersPage).mock.lastCall?.[0]).toMatchObject({
        sortKey: "opened",
        sortDirection: "ascending",
        q: undefined,
      }),
    );
  });

  it("retries only the failed Orders read with the same filters and restores keyboard focus", async () => {
    history.replaceState(null, "", "/orders/table/Terrace");
    const api = stubApi({
      listOrdersPage: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
    });
    const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", { api });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = table.shadowRoot!;
    await vi.waitFor(() =>
      expect(root.querySelector("[data-first-read-failed]")?.textContent).toContain(
        "Orders could not be loaded.",
      ),
    );
    expect(root.querySelector(".empty")).toBeNull();
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(table.rows).toHaveLength(1));
    expect(api.background.listOrdersPage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ table: "Terrace", page: 0 }),
    );
    expect(api.listOrderStaff).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1")),
    );
  });

  it.each(["connection.failed", "server.internal"])(
    "shares %s in the order window and returns remaining failures on close",
    async (code) => {
      history.replaceState(null, "", "/orders/order/" + ROW.id);
      const offline = { code };
      let failStaff!: () => void;
      const staff = vi
        .fn()
        .mockRejectedValueOnce(offline)
        .mockReturnValueOnce(
          new Promise((_, reject) => {
            failStaff = () => reject(offline);
          }),
        );
      const api = stubApi({
        getOrder: vi.fn().mockRejectedValue(offline),
        listOrdersPage: vi.fn().mockRejectedValue(offline),
        listOrderStaff: staff,
      });
      const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", { api });
      const root = el.shadowRoot!;
      const table = root.querySelector("wt-data-table")!;
      const dialog = root.querySelector("dashboard-order-detail-dialog")!.shadowRoot!;
      const retry = () => dialog.querySelector<HTMLElement>("[data-first-read-retry]");
      await expect.poll(retry).toBeTruthy();
      expect(table.shadowRoot!.textContent).not.toContain(
        "Nothing matches your search or filters.",
      );
      expect(table.readError).toBeUndefined();
      expect(root.querySelector("[data-first-read-failed]")).toBeNull();
      retry()!.focus();
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => table.rows).toHaveLength(1);
      expect(api.background.getOrder).toHaveBeenCalledTimes(1);
      expect(api.background.listOrdersPage).toHaveBeenCalledTimes(1);
      expect(staff).toHaveBeenCalledTimes(2);
      expect(retry()?.hasAttribute("loading")).toBe(true);
      await userEvent.keyboard("{Escape}");
      await expect
        .poll(() => root.querySelector(".staff-failure [data-first-read-retry]"))
        .toBeTruthy();
      expect(retry()).toBeNull();
      const pageRetry = () => root.querySelector(".staff-failure [data-first-read-retry]");
      expect(pageRetry()?.hasAttribute("loading")).toBe(true);
      failStaff();
      await expect.poll(() => pageRetry()?.hasAttribute("loading")).toBe(false);
    },
  );

  it.each(["connection.failed", "server.internal"])(
    "retries both failed Orders reads together after %s, then only the staff still missing",
    async (code) => {
      const offline = { code: "connection.failed" };
      const staff = vi
        .fn()
        .mockRejectedValueOnce(offline)
        .mockRejectedValueOnce(offline)
        .mockResolvedValue({ staff: [] });
      const api = stubApi({
        listOrderStaff: staff,
        listOrdersPage: vi.fn().mockRejectedValue({ code }),
      });
      const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", { api });
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      const retry = () => table.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!;
      await vi.waitFor(() => expect(table.readError?.unreachable).toBe(true));
      retry().focus();
      await userEvent.keyboard("{Enter}");
      await vi.waitFor(() => expect(table.rows).toHaveLength(1));
      expect(staff).toHaveBeenCalledTimes(2);
      expect(table.readError).toBeUndefined();
      const staffRetry = el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!;
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(staffRetry));
      expect(staffRetry.getBoundingClientRect().bottom).toBeLessThan(
        table.getBoundingClientRect().top,
      );
      await userEvent.keyboard("{Enter}");
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull(),
      );
      expect(staff).toHaveBeenCalledTimes(3);
      expect(api.background.listOrdersPage).toHaveBeenCalledTimes(1);
    },
  );

  it("hides the old rows and pager when a new filter fails, then retries its first page", async () => {
    const { el, api } = await loaded();
    const read = vi
      .mocked(api.background.listOrdersPage)
      .mockRejectedValueOnce({ code: "server.internal" });
    history.pushState(null, "", "/orders/status/paid");
    window.dispatchEvent(new PopStateEvent("popstate"));
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await vi.waitFor(() => expect(table.readError).toBeDefined());
    await table.updateComplete;
    expect(table.rows).toHaveLength(0);
    expect(table.shadowRoot!.textContent).not.toContain("1–50 of 101");
    await userEvent.click(table.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() => expect(table.rows).toHaveLength(1));
    expect(read.mock.calls.map(([q]) => [q.status, q.page])).toEqual([
      ["paid", 0],
      ["paid", 0],
    ]);
  });

  it.each(["next", "retry", "next after a search refusal"])(
    "%s re-sends the requested page and accepts the page returned by the server",
    async (action) => {
      const { el, api } = await loaded();
      const read = vi.mocked(api.background.listOrdersPage);
      read
        .mockRejectedValueOnce(
          action === "next after a search refusal"
            ? { code: "management.request_invalid", params: { field: "q" } }
            : { code: "orders.failed" },
        )
        .mockResolvedValue({ ...PAGE, page: 0, total: 1 });
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      const next = () =>
        table.dispatchEvent(new CustomEvent("wt-page-change", { detail: { page: 1 } }));
      next();
      if (action === "next after a search refusal")
        await vi.waitFor(() =>
          expect(
            el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=q]")
              ?.error,
          ).toContain("100"),
        );
      else
        await vi.waitFor(() =>
          expect(table.readError?.message).toContain("Orders could not be loaded."),
        );
      expect(table.rows).toHaveLength(1);
      if (action !== "retry") next();
      else
        await userEvent.click(
          table.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!,
        );
      await vi.waitFor(() =>
        expect(read.mock.calls.map((call) => call[0].page)).toEqual([1, 1, 0]),
      );
      await vi.waitFor(() => expect(table.serverPaging).toMatchObject({ page: 0, total: 1 }));
      expect(table.errorMessage).toBe("");
      expect(table.readError).toBeUndefined();
    },
  );

  it("drops a table edit still waiting to be sent when Back restores an earlier search", async () => {
    history.replaceState(null, "", "/orders/table/Restored");
    history.pushState(null, "", "/orders/table/Current");
    const { el, api } = await loaded();
    const read = vi.mocked(api.background.listOrdersPage);
    const table =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=table]")!;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      table.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Pending" } }));
      const back = new Promise<void>((resolve) =>
        window.addEventListener("popstate", () => resolve(), { once: true }),
      );
      history.back();
      await back;
      vi.advanceTimersByTime(400);
      await el.updateComplete;
    } finally {
      vi.useRealTimers();
    }
    const reads = [...vi.mocked(api.listOrdersPage).mock.calls, ...read.mock.calls];
    expect(reads.map((call) => call[0].table)).toEqual(["Current", "Restored"]);
    expect(table.value).toBe("Restored");
    expect(location.pathname).toBe("/orders/table/Restored");
  });

  it("empties the Table field when Back changes only the status during the field's wait", async () => {
    history.pushState(null, "", "/orders/status/open");
    const { el, api } = await loaded();
    const read = vi.mocked(api.background.listOrdersPage);
    const table =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=table]")!;
    const input = table.shadowRoot!.querySelector("input")!;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      input.value = "4";
      input.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true }));
      await el.updateComplete;
      const back = new Promise<void>((resolve) =>
        window.addEventListener("popstate", () => resolve(), { once: true }),
      );
      history.back();
      await back;
      vi.advanceTimersByTime(400);
      await el.updateComplete;
      await table.updateComplete;
    } finally {
      vi.useRealTimers();
    }
    expect(location.pathname).toBe("/orders");
    expect(table.value).toBe("");
    expect(input.value).toBe("");
    const reads = [...vi.mocked(api.listOrdersPage).mock.calls, ...read.mock.calls];
    expect(reads.map((call) => [call[0].status, call[0].table])).toEqual([
      ["open", undefined],
      ["all", undefined],
    ]);
  });

  it("keeps a table edit still waiting to be sent when another filter changes the address first", async () => {
    const guard = new NavigationGuard(window, {
      isDirty: () => false,
      request: async (proceed) => {
        await proceed();
        return "proceeded";
      },
    });
    onTestFinished(() => guard.dispose());
    const { el, api } = await loaded();
    const read = vi.mocked(api.background.listOrdersPage);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      el.shadowRoot!.querySelector("wt-input[name=table]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "Terrace 4" } }),
      );
      el.shadowRoot!.querySelector("[name=status]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "open" } }),
      );
      vi.advanceTimersByTime(400);
      await el.updateComplete;
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() =>
      expect(read.mock.lastCall?.[0]).toMatchObject({ status: "open", table: "Terrace 4" }),
    );
    expect(location.pathname).toBe("/orders/status/open/table/Terrace%204");
  });

  it("restarts an identical corrected date query after releasing a backwards range", async () => {
    history.replaceState(null, "", "/orders/from/2026-09-01/to/2026-09-02");
    const { el, api } = await loaded();
    const choose = (value: string) =>
      dateFilterField(el, "to").dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    choose("2026-08-01");
    await vi.waitFor(() => expect(dateFilterField(el, "to").error).not.toBe(""));
    choose("2026-09-02");
    await vi.waitFor(() => expect(api.background.listOrdersPage).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(dateFilterField(el, "to").error).toBe(""));
  });

  it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "eu-ES"])(
    "keeps the full search hint visible on a phone in %s",
    async (locale) => {
      const viewport = [innerWidth, innerHeight] as const;
      await page.viewport(390, 800);
      try {
        setLocale(locale);
        const { el } = await loaded();
        el.style.marginInline = "12px";
        const field = el.shadowRoot!.querySelector("wt-input[name=q]")!;
        const input = field.shadowRoot!.querySelector("input")!;
        await document.fonts.ready;
        const style = getComputedStyle(input);
        const metrics = document.createElement("canvas").getContext("2d")!;
        metrics.font = style.font;
        const available =
          input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        expect(available).toBeGreaterThanOrEqual(metrics.measureText(input.placeholder).width);
      } finally {
        await page.viewport(...viewport);
      }
    },
  );

  it("uses one 200 ms search timer, flushes Enter and replaces search-only history", async () => {
    const { el, api } = await loaded();
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    const search =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=q]")!;
    expect(search.shadowRoot!.querySelector("input")!.type).toBe("search");
    const read = vi.mocked(api.background.listOrdersPage);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      search.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "q" } }));
      search.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "quokka " } }));
      await vi.advanceTimersByTimeAsync(199);
      expect(read).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(read).toHaveBeenCalledTimes(1);
      expect(read.mock.lastCall?.[0].q).toBe("quokka ");
      search.value = "quokka";
      search.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "quokka" } }));
      search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      await vi.advanceTimersByTimeAsync(0);
      expect(read).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1000);
      expect(read).toHaveBeenCalledTimes(2);
      expect(push).not.toHaveBeenCalled();
      expect(replace).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
      push.mockRestore();
      replace.mockRestore();
    }
  });

  it("retains rows while a query loads and ignores its late answer after a newer filter", async () => {
    const { el, api } = await loaded();
    let finish!: (value: OrdersPageDto) => void;
    const late = new Promise<OrdersPageDto>((resolve) => {
      finish = resolve;
    });
    const read = vi.mocked(api.background.listOrdersPage);
    read.mockReturnValueOnce(late).mockResolvedValue({ ...PAGE, rows: [{ ...ROW, id: "newer" }] });
    const status = el.shadowRoot!.querySelector("[name=status]")!;
    const choose = (value: string) =>
      status.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    const table = el.shadowRoot!.querySelector<WtDataTable<OrderRowDto>>("wt-data-table")!;
    const header = table.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="total"]')!;
    await userEvent.click(header);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    expect(table.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(header.isConnected).toBe(true);
    expect(table.shadowRoot!.activeElement).toBe(header);
    expect(table.rows.map((row) => row.id)).toEqual([ROW.id]);
    choose("open");
    await vi.waitFor(() => expect(table.rows.map((row) => row.id)).toEqual(["newer"]));
    finish({ ...PAGE, rows: [{ ...ROW, id: "stale" }] });
    await late;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(table.rows.map((row) => row.id)).toEqual(["newer"]);
  });

  it("keeps live refreshes on the page returned after the server clamps it", async () => {
    const { el, api } = await loaded();
    const read = vi.mocked(api.background.listOrdersPage);
    let total = 101;
    read.mockImplementation(async (query) => ({
      ...PAGE,
      total,
      page: Math.min(query.page, Math.ceil(total / 50) - 1),
    }));
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    table.dispatchEvent(new CustomEvent("wt-page-change", { detail: { page: 2 } }));
    await vi.waitFor(() => expect(table.serverPaging?.page).toBe(2));
    total = 1;
    api.liveData.refresh();
    await vi.waitFor(() => expect(table.serverPaging?.page).toBe(0));
    await vi.waitFor(() => expect(read.mock.lastCall?.[0].page).toBe(0));
    total = 101;
    api.liveData.refresh();
    await vi.waitFor(() =>
      expect(read.mock.calls.map((call) => call[0].page)).toEqual([2, 2, 0, 0]),
    );
    expect(table.serverPaging?.page).toBe(0);
  });

  it("opens a bill's detail when its row is chosen", async () => {
    const { el, api } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("tbody .row-activate")!.click();
    await vi.waitFor(() =>
      expect(api.getOrder as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(ROW.id),
    );
    expect(el.shadowRoot!.querySelector("dashboard-order-detail-dialog")?.orderId).toBe(ROW.id);
  });

  it("View details shares the filtered row link and leaves modified clicks to the browser", async () => {
    history.replaceState(null, "", "/orders/status/paid/q/gin%20");
    const { el } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const menu = table.shadowRoot!.querySelector("wt-row-actions")!;
    const trigger = menu.shadowRoot!.querySelector<HTMLButtonElement>('button[part="trigger"]')!;
    await userEvent.click(trigger);
    const view = menu.querySelector<HTMLAnchorElement>("a[href]");
    expect(view?.pathname).toBe(`/orders/order/${ROW.id}/status/paid/q/gin%20`);
    const detail = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
    await userEvent.click(view!, { modifiers: ["ControlOrMeta"] });
    expect(location.pathname).toBe("/orders/status/paid/q/gin%20");
    expect(detail.orderId).not.toBe(ROW.id);
    if (!view!.getClientRects().length) await userEvent.click(trigger);
    await userEvent.click(view!);
    await expect.poll(() => detail.orderId).toBe(ROW.id);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => menu.shadowRoot!.activeElement).toBe(trigger);
  });

  it("A1844 drags a named order link and opens it on click with Back and Forward", async () => {
    const list = "/orders/status/paid/q/gin%20";
    const address = `/orders/order/${ROW.id}/status/paid/q/gin%20`;
    history.replaceState(null, "", list);
    const guard = new NavigationGuard(window, {
      isDirty: () => false,
      request: async (proceed) => {
        await proceed();
        return "proceeded";
      },
    });
    onTestFinished(() => guard.dispose());
    const { el } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const links = [
      ...table.shadowRoot!.querySelectorAll<HTMLAnchorElement>(
        'tbody a[href]:not([aria-hidden="true"], wt-row-actions a)',
      ),
    ];
    expect(links.map((link) => [link.pathname, link.getAttribute("aria-label")])).toEqual([
      [address, "View details: A/12"],
    ]);
    const link = links[0]!;
    const detail = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
    const modal = () =>
      detail.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
    let draggedUrl: string | undefined;
    link.addEventListener("dragstart", (event) => {
      draggedUrl = event.dataTransfer?.getData("text/uri-list");
    });
    await userEvent.dragAndDrop(link, link, {
      sourcePosition: { x: 8, y: 12 },
      targetPosition: { x: 32, y: 12 },
    });
    await el.updateComplete;
    expect(draggedUrl).toBe(new URL(address, location.origin).href);
    expect(location.pathname).toBe(list);
    expect(modal().open).toBe(false);

    await userEvent.click(link, { position: { x: 8, y: 12 } });
    await expect.poll(() => modal().open).toBe(true);
    expect(location.pathname).toBe(address);
    expect(guard.position.index).toBe(1);

    history.back();
    await expect.poll(() => modal().open).toBe(false);
    expect(location.pathname).toBe(list);
    await expect.poll(() => table.shadowRoot!.activeElement).toBe(link);

    const filter =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=table]")!;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      filter.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Terrace 4" } }));
      const forward = new Promise<void>((resolve) =>
        window.addEventListener("popstate", () => resolve(), { once: true }),
      );
      history.forward();
      await forward;
      vi.advanceTimersByTime(400);
    } finally {
      vi.useRealTimers();
    }
    await expect.poll(() => modal().open).toBe(true);
    expect(location.pathname).toBe(address);
    expect(filter.value).toBe("");
    expect(guard.position.index).toBe(1);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => location.pathname).toBe(list);
    expect(guard.position.index).toBe(0);
  });

  it("A1844 closes a direct entry in place and focuses the Orders heading", async () => {
    history.replaceState(null, "", `/orders/order/${ROW.id}/status/paid/q/gin%20`);
    const { el } = await loaded();
    const detail = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
    const modal = detail
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!;
    await expect.poll(() => modal.open).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => location.pathname).toBe("/orders/status/paid/q/gin%20");
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
  });

  it("returns to the filtered Orders list when Close is pressed", async () => {
    history.replaceState(null, "", `/orders/order/${ROW.id}/status/paid/q/gin%20`);
    const { el } = await loaded();
    const detail = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
    const dialog = detail
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!;
    await expect.poll(() => dialog.open).toBe(true);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect.poll(() => location.pathname).toBe("/orders/status/paid/q/gin%20");
    expect(dialog.open).toBe(false);
  });

  it("A1844 commits a pending Table filter before opening and keeps an unfinished date", async () => {
    history.replaceState(null, "", "/orders/dates/any");
    const { el, api } = await loaded();
    await openCustomDates(el);
    expect(dateFilterField(el, "from").value).toBe("");
    expect(dateFilterField(el, "to").value).toBe("");
    const pick = (name: string, value: string) =>
      (el.shadowRoot!.querySelector(`[name=${name}]`) ?? dateFilterField(el, name)).dispatchEvent(
        new CustomEvent("wt-change", { detail: { value } }),
      );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const to = dateFilterField(el, "to");
    pick("to", "2026-10-12");
    pick("table", "Terrace 4");
    table.shadowRoot!.querySelector<HTMLElement>("tbody .row-activate")!.click();
    expect(location.pathname).toBe(`/orders/order/${ROW.id}/dates/any/table/Terrace%204`);
    await expect.poll(() => to.value).toBe("2026-10-12");

    await expect
      .poll(() => vi.mocked(api.background.listOrdersPage).mock.lastCall?.[0])
      .toMatchObject({ table: "Terrace 4", anyDate: true, from: undefined, to: undefined });
    history.back();
    await expect.poll(() => location.pathname).toBe("/orders/dates/any/table/Terrace%204");
    await expect
      .poll(() => el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!.orderId)
      .toBeNull();
    expect(dateFilterField(el, "to").value).toBe("2026-10-12");
  });

  it("A1844 Back closes the detail and its printer picker, while closing only the picker keeps the order", async () => {
    const { el } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const row = table.shadowRoot!.querySelector<HTMLElement>("tbody .row-activate")!;
    await userEvent.click(row, { position: { x: 8, y: 12 } });
    const address = `/orders/order/${ROW.id}`;
    expect(location.pathname).toBe(address);
    const detail = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
    const print = page.getByRole("button", { name: "Print…", exact: true });
    const open = () => print.click();
    const picker = el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!;
    const native = (host: HTMLElement) =>
      host.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
    await open();
    await expect.poll(() => native(picker).open).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => native(picker).open).toBe(false);
    expect(native(detail).open).toBe(true);
    expect(location.pathname).toBe(address);

    await open();
    await expect.poll(() => native(picker).open).toBe(true);
    history.back();
    await expect.poll(() => [native(detail).open, native(picker).open]).toEqual([false, false]);
    expect(location.pathname).toBe("/orders");
    await expect.poll(() => table.shadowRoot!.activeElement).toBe(row);
  });

  it("A1844 keeps the order open when email is dismissed with Escape", async () => {
    const address = `/orders/order/${ROW.id}/status/paid`;
    history.replaceState(null, "", address);
    const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", {
      api: stubApi(),
      canExport: true,
    });
    const detail = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
    await detail.updateComplete;
    const email = detail.shadowRoot!.querySelector("dashboard-invoice-email-dialog")!;
    await email.updateComplete;
    const form = email.shadowRoot!.querySelector("wt-invoice-email-dialog")!;
    email.show(ROW.id);
    await expect.poll(() => form.open).toBe(true);
    email.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    expect(location.pathname).toBe(address);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => form.open).toBe(false);
    expect(location.pathname).toBe(address);
    expect(detail.orderId).toBe(ROW.id);
  });

  it.each(["page", "open"])("clears a missing order refusal on %s", async (action) => {
    history.replaceState(null, "", "/orders/order/missing/status/paid/q/gin%20");
    const api = stubApi();
    vi.mocked(api.getOrder).mockRejectedValueOnce({ code: "working_order.not_found" });
    const { el } = await loaded(api);
    await expect.poll(() => location.pathname).toBe("/orders/status/paid/q/gin%20");
    const detail = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
    expect(detail.orderId).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      )?.message,
    ).toBe("This order is no longer available.");
    expect(vi.mocked(api.listOrdersPage).mock.lastCall?.[0]).toMatchObject({
      status: "paid",
      q: "gin ",
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    if (action === "page") {
      await userEvent.click(table.shadowRoot!.querySelector<HTMLElement>("[data-next-page]")!);
      await expect
        .poll(() => table.shadowRoot!.querySelector('.pagination [role="status"]')?.textContent)
        .toContain("51");
    } else {
      history.replaceState(null, "", `/orders/order/${ROW.id}/status/paid/q/gin%20`);
      window.dispatchEvent(new PopStateEvent("popstate"));
      await expect.poll(() => detail.orderId).toBe(ROW.id);
    }
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      ),
    ).toBeNull();
  });

  it("A1844 returns from an unavailable row without adding a copy of the list", async () => {
    const guard = new NavigationGuard(window, {
      isDirty: () => false,
      request: async (proceed) => {
        await proceed();
        return "proceeded";
      },
    });
    onTestFinished(() => guard.dispose());
    const api = stubApi({
      getOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
    });
    const { el } = await loaded(api);
    const detail = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
    let showedDetailError = false;
    const watchDetail = new MutationObserver(() => {
      showedDetailError ||= detail.shadowRoot!.querySelector("[data-test=read-failed]") !== null;
    });
    watchDetail.observe(detail.shadowRoot!, { childList: true, subtree: true });
    onTestFinished(() => watchDetail.disconnect());
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("tbody .row-activate")!.click();
    await expect
      .poll(
        () =>
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
            'wt-banner[variant="floating-dismissible"]',
          )?.message,
      )
      .toBe("This order is no longer available.");
    await expect.poll(() => guard.position.index).toBe(0);
    expect(location.pathname).toBe("/orders");
    expect(detail.orderId).toBeNull();
    expect(showedDetailError).toBe(false);
  });

  it.each([false, true])(
    "tells the bill's detail whether the session may download its PDF (%s)",
    async (canExport) => {
      const api = stubApi();
      const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", {
        api,
        canExport,
      });
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("wt-data-table")?.rows).toHaveLength(1),
      );
      expect(el.shadowRoot!.querySelector("dashboard-order-detail-dialog")?.mayExport).toBe(
        canExport,
      );
    },
  );

  it("keeps a refused filter when the staff choices also fail", async () => {
    let rejectStaff!: (error: unknown) => void;
    const staff = new Promise<never>((_, reject) => {
      rejectStaff = reject;
    });
    const api = stubApi({
      listOrderStaff: vi.fn().mockReturnValue(staff),
      listOrdersPage: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", params: { field: "table" } }),
    });
    const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", { api });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await vi.waitFor(() => expect(table.errorMessage).toContain("100"));
    rejectStaff({ code: "connection.failed" });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull(),
    );
    expect(table.errorMessage).toContain("100");
  });

  it("keeps a table-filter refusal visible with Filters closed and beside the field when open", async () => {
    const api = stubApi({
      listOrdersPage: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", params: { field: "table" } }),
    });
    const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", {
      api,
    });
    const root = el.shadowRoot!;
    const table = root.querySelector("wt-data-table")!;
    const field = root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=table]")!;
    await vi.waitFor(() => expect(field.error).toContain("100"));
    const refusal = page.elementLocator(table.shadowRoot!.querySelector(".message[role=alert]")!);
    await expect.element(refusal).toMatchTextContent(/^The table name is longer than 100/);
    await page.getByRole("button", { name: "Filters", exact: true }).click({ timeout: 2000 });
    await expect.element(page.elementLocator(field), { timeout: 2000 }).toBeVisible();
    await page.getByRole("button", { name: "Close filters" }).click({ timeout: 2000 });
    await expect.element(refusal, { timeout: 2000 }).toBeVisible();
  });

  it.each([
    ["table", "5"],
    ["q", "Lunch"],
  ] as const)(
    "leaves the %s filter unapplied on an Enter that confirms an input method's text (key code 229), and applies it on the next Enter",
    async (name, typed) => {
      const { el, api } = await loaded();
      // Reads after the first go through the passive API.
      const calls = vi.mocked(api.background.listOrdersPage).mock.calls;
      const before = calls.length;
      const box = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
        `wt-input[name=${name}]`,
      )!;
      box.value = typed;
      const enter = (keyCode?: number) => {
        const event = new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          composed: true,
          cancelable: true,
        });
        if (keyCode !== undefined) Object.defineProperty(event, "keyCode", { value: keyCode });
        box.shadowRoot!.querySelector("input")!.dispatchEvent(event);
      };
      enter(229);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await el.updateComplete;
      expect(calls).toHaveLength(before);
      enter();
      await vi.waitFor(() => expect(calls.at(-1)![0][name]).toBe(typed));
    },
  );

  it("refreshes changed bills through the passive API", async () => {
    const { api } = await loaded();
    api.liveData.invalidate([{ type: "working_orders", id: ROW.id }]);
    await vi.waitFor(() => expect(api.background.listOrdersPage).toHaveBeenCalled());
    expect(api.listOrdersPage).toHaveBeenCalledTimes(1);
  });

  it("opens a printer picker from a bill's detail", async () => {
    const { el, api } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("tbody .row-activate")!.click();
    await page.getByRole("button", { name: "Print…", exact: true }).click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")?.row?.id).toBe(ROW.id),
    );
    expect(api.getOrderPrinters).toHaveBeenCalled();
  });

  it("keeps an open printer picker when a refresh removes the bill from the list", async () => {
    const { el, api } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table
      .shadowRoot!.querySelector("wt-row-actions")!
      .querySelector<HTMLElement>('wt-button[icon="menu-print"]')!
      .click();
    const picker = el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!;
    await vi.waitFor(() =>
      expect(picker.shadowRoot!.querySelector("wt-combobox")?.value).toBe("printer-1"),
    );
    (api.background.listOrdersPage as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...PAGE,
      rows: [],
    });
    api.liveData.invalidate([{ type: "working_orders", id: ROW.id }]);
    await vi.waitFor(() => expect(table.rows).toHaveLength(0));
    expect(picker.row?.id).toBe(ROW.id);
    expect(picker.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
  });

  it("closes the print window after a receipt from the row's menu and keeps the sent confirmation when a refresh replaces the bill object", async () => {
    const { el, api } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const menu = table.shadowRoot!.querySelector("wt-row-actions")!;
    const trigger = menu.shadowRoot!.querySelector<HTMLButtonElement>('button[part="trigger"]')!;
    await userEvent.click(trigger);
    await userEvent.click(menu.querySelector<HTMLElement>('wt-button[icon="menu-print"]')!);
    const picker = el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!;
    await printReceipt(picker);
    const sent = `Receipt ${ROW.invoiceNumber} queued for Bar printer.`;
    await expect.poll(() => shownNotice(el.shadowRoot!)).toBe(sent);
    await expect.poll(() => menu.shadowRoot!.activeElement).toBe(trigger);
    const refreshed = { ...ROW };
    (api.background.listOrdersPage as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...PAGE,
      rows: [refreshed],
    });
    api.liveData.invalidate([{ type: "working_orders", id: ROW.id }]);
    await vi.waitFor(() => expect(api.background.listOrdersPage).toHaveBeenCalled());
    await vi.waitFor(() => expect(table.rows[0]).toBe(refreshed));
    expect(shownNotice(el.shadowRoot!)).toBe(sent);
    expect(windowOpen(picker)).toBe(false);
    expect(api.getOrderPrinters).toHaveBeenCalledTimes(1);
  });

  it("closes the print window after a receipt from the details and says so inside them", async () => {
    const { el } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    await userEvent.click(table.shadowRoot!.querySelector<HTMLElement>("tbody .row-activate")!);
    const details = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
    const print = await vi.waitFor(() => {
      const found = details.shadowRoot!.querySelector<HTMLElement>(
        "wt-form-actions wt-button:not([slot])",
      );
      expect(found?.textContent?.trim()).toBe("Print…");
      return found!;
    });
    await userEvent.click(print);
    await printReceipt(el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!);
    await expect
      .poll(() => shownNotice(details))
      .toBe(`Receipt ${ROW.invoiceNumber} queued for Bar printer.`);
    expect(details.orderId).toBe(ROW.id);
    await expect.poll(() => details.shadowRoot!.activeElement).toBe(print);
  });

  it.each([
    ["a simplified invoice", "F2", ["View details", "Print…"]],
    ["a full invoice", "F1", ["View details", "Print…"]],
  ] as const)("offers the row menu's own print action for %s", async (_name, type, labels) => {
    const row = { ...ROW, invoiceType: type };
    const viewOnly = {
      ...row,
      id: "11111111-1111-4111-8111-111111111111",
      invoiceNumber: null,
      invoiceType: null,
    };
    const api = stubApi({
      listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [row, viewOnly] }),
    });
    const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", { api });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await vi.waitFor(() => expect(table.rows).toHaveLength(2));
    await table.updateComplete;
    const actions = table.shadowRoot!.querySelector("wt-row-actions")!;
    expect(
      [...actions.querySelectorAll("a[href], wt-button")].map((button) =>
        button.textContent?.trim(),
      ),
    ).toEqual(labels);
    expect(
      table.shadowRoot!.querySelector('thead [data-actions] wt-icon[name="kebab"]'),
    ).not.toBeNull();
    await actions.updateComplete;
    const trigger = actions
      .shadowRoot!.querySelector('button[part="trigger"]')!
      .getBoundingClientRect();
    const marker = table
      .shadowRoot!.querySelector('[part="row-link-chevron"]')!
      .getBoundingClientRect();
    expect(marker.x + marker.width / 2).toBeCloseTo(trigger.x + trigger.width / 2, 0);
  });

  it("opens a full invoice's printer list from its detail, in invoice mode, with no Reprint receipt", async () => {
    const full = { ...ROW, invoiceType: "F1" as const };
    const detail = {
      row: full,
      lines: [],
      timeZone: "UTC",
      guest: {},
      discounts: [],
      takenOffByBox: [],
      invoices: [],
      tenders: [],
      payments: [],
      party: null,
      departure: null,
      reprints: [],
      invoicePdfDownloads: [],
      deliveries: {
        current: null,
        originalCompleted: true,
        originalPrinterId: "page-1",
        actions: {
          retryOriginal: null,
          print: {
            printers: [
              { id: "printer-1", name: "Bar printer", kind: "receipt" },
              { id: "page-1", name: "Office printer", kind: "a4" },
            ],
            designation: "duplicate",
          },
          receiptInstead: null,
          email: null,
        },
        history: [],
      },
    };
    const api = stubApi({
      listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [full] }),
      getOrder: vi.fn().mockResolvedValue(detail),
    });
    const { el } = await loaded(api);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("tbody .row-activate")!.click();
    const opened = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
    await vi.waitFor(() =>
      expect(opened.shadowRoot!.querySelector("[data-test=print-invoice]")).not.toBeNull(),
    );
    expect(
      [...opened.shadowRoot!.querySelectorAll("wt-form-actions wt-button")].map((button) =>
        button.textContent?.trim(),
      ),
    ).toEqual(["Close", "Print…"]);
    opened.shadowRoot!.querySelector<HTMLElement>("[data-test=print-invoice]")!.click();
    const picker = el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!;
    await vi.waitFor(() => expect(picker.row?.id).toBe(ROW.id));
    expect(picker.mode).toBe("choose");
    await vi.waitFor(() =>
      expect(picker.shadowRoot!.querySelector("[name=document]")).not.toBeNull(),
    );
    expect(api.getOrderPrinters).not.toHaveBeenCalled();
  });

  it.each(["en-GB", "es-ES"] as const)(
    "opens a full invoice's printer list in invoice mode from its row menu (%s)",
    async (locale) => {
      setLocale(locale);
      const full = { ...ROW, invoiceType: "F1" as const };
      const api = stubApi({
        listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [full] }),
        getOrder: vi.fn().mockResolvedValue(fullDetail(full)),
      });
      const { el } = await loaded(api);
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      const print = table
        .shadowRoot!.querySelector("wt-row-actions")!
        .querySelector<HTMLElement>('wt-button[icon="menu-print"]')!;
      expect(print.textContent?.trim()).toBe(locale === "en-GB" ? "Print…" : "Imprimir…");
      print.click();
      const picker = el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!;
      await vi.waitFor(() => expect(picker.row?.id).toBe(ROW.id));
      expect(picker.mode).toBe("choose");
      await vi.waitFor(() =>
        expect(picker.shadowRoot!.querySelector("[name=document]")).not.toBeNull(),
      );
      expect(api.getOrderPrinters).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["eu-ES", "menu", "A/12 faktura inprimatzeko ilaran dago (Office printer)."],
    ["eu-ES", "linked", "A/12 fakturaren kopia inprimatzeko ilaran dago (Office printer)."],
    ["en-GB", "menu", "Invoice A/12 queued for Office printer."],
    ["en-GB", "linked", "Copy of invoice A/12 queued for Office printer."],
    [
      "es-ES",
      "details",
      es["orders.print_invoice.copy_queued"]
        .replace("{invoice}", "A/12")
        .replace("{printer}", "Office printer"),
    ],
  ] as const)(
    "confirms a full invoice queued from Orders (%s, %s)",
    async (locale, via, message) => {
      setLocale(locale);
      const full = { ...ROW, invoiceType: "F1" as const };
      const next = { ...full, id: "next-bill", invoiceNumber: "B/13" };
      if (via === "linked") history.replaceState(null, "", `/orders/order/${full.id}`);
      const guard = new NavigationGuard(window, {
        isDirty: () => false,
        request: async (proceed) => {
          await proceed();
          return "proceeded";
        },
      });
      onTestFinished(() => guard.dispose());
      const api = stubApi({
        listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [full, next] }),
        getOrder: vi
          .fn()
          .mockImplementation(async (id) => fullDetail(id === full.id ? full : next)),
        requestOrderPrintDelivery: vi.fn().mockResolvedValue({
          id: "delivery-1",
          medium: "a4",
          designation: via === "menu" ? "original" : "duplicate",
          status: "queued",
          failureCode: null,
          requestedAt: ROW.at,
          at: null,
          personId: null,
          personName: null,
          printerHold: null,
          lateSuccess: false,
          invoiceNumber: full.invoiceNumber!,
        } satisfies OrderDeliveryAttempt & { invoiceNumber: string }),
      });
      const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", { api });
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await expect.poll(() => table.rows).toHaveLength(2);
      const details = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
      if (via !== "menu") {
        if (via === "details")
          table.shadowRoot!.querySelector<HTMLElement>("tbody .row-activate")!.click();
        await expect
          .poll(() => details.shadowRoot!.querySelector("[data-test=print-invoice]"))
          .not.toBeNull();
        details.shadowRoot!.querySelector<HTMLElement>("[data-test=print-invoice]")!.click();
      } else {
        table
          .shadowRoot!.querySelector("wt-row-actions")!
          .querySelector<HTMLElement>('wt-button[icon="menu-print"]')!
          .click();
      }
      const picker = el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!;
      const choose = (name: string, value: string) =>
        picker
          .shadowRoot!.querySelector(`[name=${name}]`)!
          .dispatchEvent(
            new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
          );
      await expect.poll(() => picker.shadowRoot!.querySelector("[name=document]")).not.toBeNull();
      choose("document", "invoice");
      await expect.poll(() => picker.shadowRoot!.querySelector("[name=printerId]")).not.toBeNull();
      choose("printerId", "page-1");
      await picker.updateComplete;
      picker.shadowRoot!.querySelector<HTMLElement>("[data-test=print]")!.click();
      const modal = picker.shadowRoot!.querySelector("wt-dialog")!;
      await expect.poll(() => modal.shadowRoot!.querySelector("dialog")!.open).toBe(false);
      const notice = el.shadowRoot!.querySelector("wt-toast")!;
      await expect
        .poll(() => notice.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim())
        .toBe(message);
      expect(details.orderId).toBe(via === "menu" ? null : full.id);
      if (via === "details") {
        await userEvent.click(notice.shadowRoot!.querySelector<HTMLButtonElement>("button.close")!);
        expect(details.orderId).toBe(full.id);
        return;
      }
      if (via === "linked") {
        const closed = new Promise<void>((resolve) =>
          details.addEventListener("wt-close", () => resolve(), { once: true }),
        );
        await userEvent.keyboard("{Escape}");
        await closed;
        await expect
          .poll(() => {
            const pageNotice = el.shadowRoot!.querySelector("wt-toast");
            return pageNotice?.parentNode === el.shadowRoot
              ? pageNotice.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim()
              : null;
          })
          .toBe(message);
        await guard.write(`/orders/order/${next.id}`);
      } else
        table
          .shadowRoot!.querySelectorAll("wt-row-actions")[1]!
          .querySelector<HTMLAnchorElement>("a[href]")!
          .click();
      await expect.poll(() => details.orderId).toBe(next.id);
      expect(details.querySelector("wt-toast")!.open).toBe(false);
    },
  );

  it.each([
    ["a full invoice's Print a copy", "F1", "[data-test=print-invoice]", "choose"],
    [
      "a simplified invoice's Reprint receipt",
      "F2",
      "wt-form-actions wt-button:not([slot])",
      "receipt",
    ],
  ] as const)(
    "opens %s from the detail after a refresh took the bill off the list",
    async (_name, type, button, mode) => {
      const shown = { ...ROW, invoiceType: type };
      const detail =
        type === "F1"
          ? fullDetail(shown)
          : {
              row: shown,
              lines: [],
              timeZone: "UTC",
              guest: {},
              discounts: [],
              takenOffByBox: [],
              invoices: [],
              tenders: [],
              payments: [],
              party: null,
              departure: null,
              reprints: [],
              invoicePdfDownloads: [],
              deliveries: null,
            };
      const api = stubApi({
        listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [shown] }),
        getOrder: vi.fn().mockResolvedValue(detail),
      });
      (api.background.getOrder as ReturnType<typeof vi.fn>).mockResolvedValue(detail);
      const { el } = await loaded(api);
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      table.shadowRoot!.querySelector<HTMLElement>("tbody .row-activate")!.click();
      const opened = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
      await vi.waitFor(() => expect(opened.shadowRoot!.querySelector(button)).not.toBeNull());
      (api.background.listOrdersPage as ReturnType<typeof vi.fn>).mockResolvedValue({
        ...PAGE,
        rows: [],
      });
      api.liveData.invalidate([{ type: "working_orders", id: ROW.id }]);
      await vi.waitFor(() => expect(table.rows).toHaveLength(0));
      opened.shadowRoot!.querySelector<HTMLElement>(button)!.click();
      const picker = el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!;
      await vi.waitFor(() => expect(picker.row?.id).toBe(ROW.id));
      expect(picker.row?.invoiceNumber).toBe(ROW.invoiceNumber);
      expect(picker.mode).toBe(mode);
      expect(picker.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
    },
  );

  it("opens a simplified invoice's reprint in receipt mode", async () => {
    const { el } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table
      .shadowRoot!.querySelector("wt-row-actions")!
      .querySelector<HTMLElement>('wt-button[icon="menu-print"]')!
      .click();
    const picker = el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!;
    await vi.waitFor(() => expect(picker.row?.id).toBe(ROW.id));
    expect(picker.mode).toBe("receipt");
  });

  it.each([
    ["receipt", "F2", "receipt"],
    ["full invoice", "F1", "choose"],
  ] as const)(
    "offers View details and Print on the row of a %s with no order",
    async (_name, invoiceType, mode) => {
      const row: OrderRowDto = { ...ROW, kind: "sale", id: "sale-only", invoiceType };
      const { el } = await loaded(
        stubApi({ listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [row] }) }),
      );
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      const menu = table.shadowRoot!.querySelector("wt-row-actions")!;
      expect(menu.querySelector("[data-test=view-order]")).not.toBeNull();
      menu.querySelector<HTMLElement>('wt-button[icon="menu-print"]')!.click();
      const picker = el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!;
      await vi.waitFor(() => expect(picker.row?.id).toBe("sale-only"));
      expect(picker.mode).toBe(mode);
    },
  );

  it("does not offer reprint for a bill without an invoice", async () => {
    const row = { ...ROW, invoiceNumber: null, invoiceType: null };
    const api = stubApi({ listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [row] }) });
    const { el } = await loaded(api);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
    expect(
      table.shadowRoot!.querySelector('td:last-child wt-icon[name="chevron-right"]'),
    ).not.toBeNull();
  });

  it("prints the receipt of a sale with no order from its window, naming only its invoice", async () => {
    const row: OrderRowDto = {
      ...ROW,
      kind: "sale",
      id: "sale-only",
      saleId: "sale-only",
      orderNumber: null,
      label: null,
      invoiceType: "F2",
    };
    const getOrder = vi.fn().mockResolvedValue({ ...fullDetail(row), deliveries: null });
    const api = stubApi({
      listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [row] }),
      getOrder,
    });
    api.background.getOrder = getOrder;
    const { el } = await loaded(api);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("tbody a")!.click();
    const opened = el.shadowRoot!.querySelector("dashboard-order-detail-dialog")!;
    const print = () =>
      [...opened.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")].find(
        (button) => button.textContent!.trim() === t("orders.print_document.title_dialog"),
      );
    await vi.waitFor(() => expect(print()).toBeDefined());

    print()!.click();

    const picker = el.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!;
    await vi.waitFor(() => expect(picker.row?.id).toBe("sale-only"));
    expect(picker.mode).toBe("receipt");
    expect(picker.shadowRoot!.querySelector("wt-dialog > p")!.textContent!.trim()).toBe(
      row.invoiceNumber,
    );
    const send = () => picker.shadowRoot!.querySelector<HTMLElement>("[data-test=print]")!;
    await vi.waitFor(() => expect(send().hasAttribute("disabled")).toBe(false));
    send().click();
    await vi.waitFor(() => expect(api.reprintOrder).toHaveBeenCalledWith("sale-only", "printer-1"));
  });

  it.each([390, 1440])(
    "keeps Orders rows equally compact with and without Print at %i px",
    async (width) => {
      const viewport = [innerWidth, innerHeight] as const;
      await page.viewport(width, 800);
      onTestFinished(() => page.viewport(...viewport));
      const invoiced = { ...ROW, correctives: [] };
      const rows: OrderRowDto[] = [
        { ...invoiced, id: "order-only", invoiceNumber: null, invoiceType: null, credited: null },
        invoiced,
        { ...invoiced, id: "invoice-only", kind: "sale" },
      ];
      const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", {
        api: stubApi({ listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows }) }),
      });
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await expect.poll(() => table.shadowRoot!.querySelectorAll("tbody tr").length).toBe(3);
      const root = table.shadowRoot!;
      expect(root.querySelectorAll('tbody [part="row-link-chevron"]')).toHaveLength(1);
      const menu = root.querySelector("tbody wt-row-actions")!;
      const trigger = menu.shadowRoot!.querySelector('button[part="trigger"]')!;
      const renderedRows = [...root.querySelectorAll<HTMLTableRowElement>("tbody tr")];
      const heights = renderedRows.map((row) => row.getBoundingClientRect().height);
      expect(
        Math.max(...heights) - Math.min(...heights),
        JSON.stringify(heights),
      ).toBeLessThanOrEqual(1);
      expect(Math.max(...heights)).toBeLessThan(55);
      expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      for (const row of renderedRows) {
        const opened = [...row.cells[0]!.childNodes].find(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        );
        const openedText = document.createRange();
        openedText.selectNodeContents(opened!);
        const text = openedText.getBoundingClientRect();
        const bounds = row.getBoundingClientRect();
        const offset = text.top + text.height / 2 - (bounds.top + bounds.height / 2);
        expect(
          Math.abs(offset),
          `Opened text offset for ${row.dataset.rowKey}`,
        ).toBeLessThanOrEqual(2);
      }
    },
  );

  it("shows statuses and table headings in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await loaded();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.textContent).toContain("Se fueron sin pagar");
    expect(table.shadowRoot!.textContent).toContain("Pendiente");
  });

  it.each(["en-GB", "es-ES"])(
    "says the dashboard's one no-matches sentence when the search and filters find no bill (%s)",
    async (locale) => {
      setLocale(locale);
      const empty = { ...PAGE, rows: [], total: 0 };
      const api = stubApi({ listOrdersPage: vi.fn().mockResolvedValue(empty) });
      const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", { api });
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await vi.waitFor(() =>
        expect(table.shadowRoot!.querySelector(".empty .message")?.textContent).toBe(
          tableNoMatches(locale),
        ),
      );
    },
  );

  it("waits for a pause before searching a table name", async () => {
    const { el, api } = await loaded();
    el.shadowRoot!.querySelector("wt-input[name=table]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Table 5" }, bubbles: true, composed: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(el.shadowRoot!.querySelector("wt-data-table")?.externalFilterTags).toHaveLength(0);
    expect(api.listOrdersPage).toHaveBeenCalledTimes(1);
    expect(api.background.listOrdersPage).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(
        (api.background.listOrdersPage as ReturnType<typeof vi.fn>).mock.lastCall?.[0].table,
      ).toBe("Table 5"),
    );
  });

  it("sends a search with its trailing space, and spaces alone as no search", async () => {
    const { el, api } = await loaded();
    const type = (value: string) =>
      el
        .shadowRoot!.querySelector("wt-input[name=q]")!
        .dispatchEvent(
          new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
        );
    const lastQ = () =>
      (api.background.listOrdersPage as ReturnType<typeof vi.fn>).mock.lastCall?.[0].q;
    type("gin ");
    await vi.waitFor(() => expect(lastQ()).toBe("gin "));
    type("   ");
    await vi.waitFor(() => {
      expect(
        (api.background.listOrdersPage as ReturnType<typeof vi.fn>).mock.calls.length,
      ).toBeGreaterThan(1);
      expect(lastQ()).toBeUndefined();
    });
  });

  it("removes tags while a backwards date range is refused", async () => {
    const address = "/orders/status/open/from/2026-09-10/to/2026-09-20/credited/yes/table/Terrace";
    history.replaceState(null, "", address);
    const { el, api } = await loaded();
    const choose = (name: string, value: string) =>
      (el.shadowRoot!.querySelector(`[name=${name}]`) ?? dateFilterField(el, name)).dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    await openCustomDates(el);
    choose("to", "2026-09-01");
    await vi.waitFor(() =>
      expect(dateFilterField(el, "to").error).toBe("The final date is before the first date."),
    );
    expect(el.shadowRoot!.querySelector("wt-data-table")?.errorMessage).toBe("");
    expect(location.pathname).toBe(address);
    for (const [action, count] of [
      [/Status: Open/, "Filters 2"],
      ["Clear all", "Filters"],
    ] as const) {
      await page.getByRole("button", { name: action }).click();
      await expect
        .element(page.getByRole("button", { name: count, exact: true }), { timeout: 1000 })
        .toBeVisible();
    }
    const filters = page.getByRole("button", { name: "Filters", exact: true });
    await filters.click();
    await page.getByRole("textbox", { name: "Table", exact: true }).fill("B");
    await expect.element(filters, { timeout: 1000 }).toBeVisible();
    expect(dateFilterField(el, "to").value).toBe("2026-09-01");
    expect(location.pathname).toBe(address);
    expect(api.background.listOrdersPage).not.toHaveBeenCalled();
  });

  it("keeps a paid bill's earlier departure visible", async () => {
    vi.setSystemTime(new Date("2026-09-30T20:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const paid = { ...ROW, status: "paid" as const, stillOwed: null };
    const api = stubApi({ listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [paid] }) });
    const { el } = await loaded(api);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.textContent).toContain("Left without paying (Today)");
  });

  it("redraws an open order list at midnight without another query", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date(2026, 8, 30, 23, 59, 59));
    onTestFinished(() => {
      cleanupWidgets();
      vi.useRealTimers();
    });
    const paid = {
      ...ROW,
      at: new Date(2026, 8, 30, 12).toISOString(),
      departedAt: new Date(2026, 8, 30, 13).toISOString(),
      status: "paid" as const,
      stillOwed: null,
    };
    const { el, api } = await loaded(
      stubApi({ listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [paid] }) }),
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.textContent).toContain("Today 12:00");
    expect(table.shadowRoot!.textContent).toContain("Left without paying (Today)");
    const before = vi.mocked(api.listOrdersPage).mock.calls.length;

    await vi.advanceTimersByTimeAsync(1000);
    await el.updateComplete;
    await table.updateComplete;
    expect(table.shadowRoot!.textContent).toContain("Yesterday 12:00");
    expect(table.shadowRoot!.textContent).toContain("Left without paying (Yesterday)");
    expect(api.listOrdersPage).toHaveBeenCalledTimes(before);
    expect(api.background.listOrdersPage).not.toHaveBeenCalled();
  });

  it("names a bill closed as a deferred payment and keeps its earlier departure visible", async () => {
    const closed = { ...ROW, status: "deferred_payment" as const, stillOwed: null };
    const api = stubApi({ listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [closed] }) });
    const { el } = await loaded(api);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.textContent).toContain("Deferred payment");
    expect(table.shadowRoot!.textContent).toContain("Left without paying (");
  });

  it("opens an uninvoiced order from its chevron and names the link by its label or time", async () => {
    vi.setSystemTime(new Date("2026-09-30T20:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const labelled: OrderRowDto = {
      ...ROW,
      id: "11111111-1111-4111-8111-111111111111",
      orderNumber: null,
      label: "Lunch takeaway",
      invoiceNumber: null,
      invoiceType: null,
    };
    const bare: OrderRowDto = {
      ...labelled,
      id: "22222222-2222-4222-8222-222222222222",
      label: null,
    };
    const { el } = await mountWidget<OrdersScreen>("dashboard-orders-screen", {
      api: stubApi({
        listOrdersPage: vi.fn().mockResolvedValue({ ...PAGE, rows: [labelled, bare] }),
      }),
    });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-data-table")?.rows).toHaveLength(2),
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
    expect(
      table.shadowRoot!.querySelector('thead [data-actions] wt-icon[name="kebab"]'),
    ).toBeNull();
    const markers = [
      ...table.shadowRoot!.querySelectorAll('tbody td:last-child wt-icon[name="chevron-right"]'),
    ];
    expect(markers.map((marker) => marker.closest("td")?.querySelector("a")?.pathname)).toEqual([
      `/orders/order/${labelled.id}`,
      `/orders/order/${bare.id}`,
    ]);
    const marker = markers[0]!;
    marker.scrollIntoView({ block: "nearest", inline: "nearest" });
    const box = marker.getBoundingClientRect();
    const hit = table.shadowRoot!.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    expect(hit).toBe(marker.closest("td")?.querySelector("a"));
    await userEvent.click(hit!);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("dashboard-order-detail-dialog")?.orderId).toBe(
        labelled.id,
      ),
    );
    const links = [
      ...table.shadowRoot!.querySelectorAll<HTMLAnchorElement>(
        'tbody a[href]:not([aria-hidden="true"], wt-row-actions a)',
      ),
    ];
    expect(links.map((link) => link.getAttribute("aria-label"))).toEqual([
      "View details: Lunch takeaway",
      "View details: Today 12:00",
    ]);
  });
});
