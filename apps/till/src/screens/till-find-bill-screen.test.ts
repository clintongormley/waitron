import { deferred } from "../../test/clock-app.js";
import { stalledRead } from "../../test/stalled-read.js";
import { formatRelativeDay } from "@waitron/shared";
import { actionSheetPart, slideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  loadPhoneFont,
  menuOpen,
  mountWidget,
  sizeActionsAsTheTill,
  pageAt,
  PHONE_FONT,
  resetPage,
  measured,
  textRects,
  tokenColour,
} from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import {
  billOptions,
  billRow,
  findBillApi,
  json,
  listPage,
  resolvedDates,
  foundBooking,
  transactionRow,
  upcomingBooking,
} from "../../test/find-bill-fixtures.js";
import type { TillApi } from "../api/client.js";
import type { BillRow, BillState, TransactionRow } from "../api/find-bill-types.js";
import {
  holdPressClock,
  pastEarlyPress,
  usePressClock,
} from "../widgets/early-press.test-helpers.js";

usePressClock();
const modules = import.meta.glob("./till-find-bill-screen.ts");
type Screen = HTMLElement & {
  permissions: string[];
  capabilities: string[];
  api: TillApi;
  active: boolean;
  busy: boolean;
  updateComplete: Promise<unknown>;
  requestUpdate(): void;
  readAgain(): void;
};
const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
  vi.useRealTimers();
  vi.restoreAllMocks();
});
async function mount(source = findBillApi(), language = "en-GB") {
  const load = modules["./till-find-bill-screen.ts"];
  expect(load, "Find a bill screen").toBeTypeOf("function");
  await load!();
  setLocale(language);
  const mounted = await mountWidget<Screen>("till-find-bill-screen", {
    api: source.api,
    active: true,
  });
  return { ...mounted, ...source };
}
function requests(fetcher: ReturnType<typeof findBillApi>["fetcher"], path = "/api/transactions") {
  return fetcher.mock.calls
    .map(([url]) => new URL(String(url), location.origin))
    .filter((url) => url.pathname === path);
}
const shown = (el: Screen) => [
  ...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button[data-transaction]"),
];
const row = (el: Screen, id = "sale-1") =>
  el.shadowRoot!.querySelector<HTMLButtonElement>(`button[data-transaction="${id}"]`)!;
const words = (node: Element | null | undefined) => node!.textContent!.replace(/\s+/g, " ").trim();
async function ready(el: Screen) {
  await vi.waitFor(() => {
    expect(el.shadowRoot!.querySelector("[data-list-loading]")).toBeNull();
    expect(shown(el).length).toBeGreaterThan(0);
  });
  return shown(el);
}
const topBar = (el: Screen) =>
  el.shadowRoot!.querySelector<
    HTMLElement & { heading: string; subtitle: string; backLabel: string }
  >("wt-top-bar")!;
const backButton = (el: Screen) =>
  topBar(el).shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!;
const searchField = (el: Screen) =>
  el.shadowRoot!.querySelector<HTMLElement>('wt-input[name="search"]')!;
async function type(el: Screen, value: string) {
  const field = searchField(el);
  await (field as unknown as { updateComplete: Promise<unknown> }).updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
}
const dateFilter = (el: Screen) => el.shadowRoot!.querySelector("wt-date-range-filter")!;
const daysMenu = (el: Screen) => dateFilter(el).shadowRoot!.querySelector("wt-row-actions")!;
async function choose(el: Screen, preset: string) {
  const menu = daysMenu(el);
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!);
  await vi.waitFor(() => expect(menuOpen(menu)).toBe(true));
  await userEvent.click(menu.querySelector<HTMLElement>(`[data-choice="${preset}"]`)!);
}
type Sheet = HTMLElement & { updateComplete: Promise<unknown> };
const sheetOf = (el: Screen, name: string) =>
  name === "days"
    ? daysMenu(el)
    : el.shadowRoot!.querySelector<Sheet>(`wt-row-actions[data-sheet="${name}"]`);
async function openSheet(el: Screen, name: string) {
  const menu = await vi.waitFor(() => {
    const found = sheetOf(el, name);
    expect(found).not.toBeNull();
    return found!;
  });
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!);
  await vi.waitFor(() => expect(menuOpen(menu)).toBe(true));
  await slidIn(actionSheetPart(menu.shadowRoot!));
  return menu;
}
const rowLabel = (button: Element) =>
  button.querySelector<HTMLElement & { label: string }>("wt-menu-row")!.label;
const menuRow = (button: Element) => {
  const row = button.querySelector<
    HTMLElement & { label: string; value: string | number; chevron: boolean }
  >("wt-menu-row")!;
  return { label: row.label, value: row.value, chevron: row.chevron };
};
async function pick(el: Screen, chip: string, choice: string) {
  const menu = await openSheet(el, chip);
  await userEvent.click(menu.querySelector<HTMLElement>(`[data-choice="${choice}"]`)!);
}
const answering = (rows: TransactionRow[], total = rows.length) =>
  findBillApi(async (url) =>
    json(
      url.pathname.endsWith("options")
        ? billOptions
        : url.pathname === "/api/bills"
          ? listPage([])
          : { ...listPage(rows, total), dates: resolvedDates },
    ),
  );

it.each(["ca-ES", "ca-ES-valencia"])(
  "shows Find a bill and its date choices in %s",
  async (language) => {
    const { el } = await mount(answering([transactionRow()]), language);
    await ready(el);
    const today = formatRelativeDay(0, language);
    expect(topBar(el).heading).toBe(t("find_bill.open", language));
    expect(topBar(el).heading).not.toBe(t("find_bill.open", "en-GB"));
    if (language === "ca-ES-valencia") {
      expect(topBar(el).heading).not.toBe(t("find_bill.open", "ca-ES"));
    }
    expect(topBar(el).subtitle).toBe("");
    expect(words(daysMenu(el).querySelector('[slot="trigger"]'))).toBe(today);
    const dates = await openSheet(el, "days");
    const todayRow = dates.querySelector('[data-choice="today"]')!;
    expect(rowLabel(todayRow)).toBe(today);
    await userEvent.click(todayRow);
    await pick(el, "kind", "corrective");
    expect(topBar(el).subtitle).toBe("");
  },
);

it("shows the Galician bill list and keeps staff names in the filter", async () => {
  const { el } = await mount(answering([transactionRow()]), "gl-ES");
  await ready(el);

  expect(topBar(el).heading).toBe("Busca unha conta ou tícket");
  const staff = await openSheet(el, "staff");
  expect(rowLabel(staff.querySelector('[data-choice="any"]')!)).toBe("Calquera persoa");
  expect(rowLabel(staff.querySelector('[data-choice="staff-2"]')!)).toBe("Former worker");
});

it("formats both lists in the venue time zone even when the browser uses another day", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-15T09:45:00.000Z"));
  const at = "2026-10-15T09:30:00.000Z";
  const left = "2026-10-14T09:30:00.000Z";
  const source = findBillApi(async (url) =>
    json(
      url.pathname.endsWith("options")
        ? { ...billOptions, timeZone: "Pacific/Honolulu" }
        : url.pathname === "/api/bills"
          ? listPage([billRow({ partyId: "party-1", departedAt: left })])
          : { ...listPage([transactionRow({ issuedAt: at })]), dates: resolvedDates },
    ),
  );
  const { el } = await mount(source);
  await ready(el);
  expect(words(row(el).querySelector("[data-time]"))).toBe("23:30");
  await vi.waitFor(() =>
    expect(words(sheetOf(el, "owed-strip")?.querySelector("[data-strip-detail]"))).toContain(
      "13 Oct 2026",
    ),
  );
});
it("leaves out the date of a bill left today and labels a refund opened today in the venue's zone", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-15T21:45:00.000Z"));
  const { el } = await mount(
    findBillApi(
      async (url) =>
        json(
          url.pathname.endsWith("options")
            ? billOptions
            : url.pathname === "/api/bills"
              ? listPage([departed], 1)
              : { ...listPage([transactionRow()]), dates: resolvedDates },
        ),
      [openCorrection()],
    ),
  );
  await ready(el);
  const strip = await openSheet(el, "owed-strip");
  expect(words(strip.querySelector("[data-strip-detail]"))).toBe(
    "T4 · Ana · €30.00 owed · Left without paying",
  );
  expect(rowLabel(el.shadowRoot!.querySelector('[data-bill="bill-owed"]')!)).toBe(
    "T4 · Ana · Left without paying",
  );
  await userEvent.keyboard("{Escape}");
  await openSheet(el, "refunds-strip");
  expect(rowLabel(el.shadowRoot!.querySelector('[data-correction="correction-1"]')!)).toBe(
    "T/0012 · Today 14:00 · Overcharged · Left to refund",
  );
});
it("writes a sale's and a refund's time of day on the 24-hour clock in English", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-15T21:30:00.000Z"));
  const { el } = await mount(
    findBillApi(
      async (url) =>
        json(
          url.pathname.endsWith("options")
            ? billOptions
            : url.pathname === "/api/bills"
              ? listPage([])
              : {
                  ...listPage([transactionRow({ issuedAt: "2026-10-15T20:58:00.000Z" })]),
                  dates: resolvedDates,
                },
        ),
      [openCorrection()],
    ),
  );
  await ready(el);
  setLocale("en");
  el.requestUpdate();
  await el.updateComplete;
  expect(words(row(el).querySelector("[data-time]"))).toBe("22:58");
  await openSheet(el, "refunds-strip");
  expect(rowLabel(el.shadowRoot!.querySelector('[data-correction="correction-1"]')!)).toBe(
    "T/0012 · Today 14:00 · Overcharged · Left to refund",
  );
});
it.each([
  ["2026-10-15T20:58:00.000Z", "22:58"],
  ["2026-10-14T20:58:00.000Z", "Yesterday"],
  ["2026-10-13T20:58:00.000Z", "13 Oct"],
  ["2026-10-09T20:58:00.000Z", "9 Oct"],
  ["2026-10-08T20:58:00.000Z", "8 Oct"],
])("a sale issued at %s shows %s as its time", async (issuedAt, time) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-15T21:30:00.000Z"));
  const { el } = await mount(answering([transactionRow({ issuedAt })]));
  await ready(el);
  expect(words(row(el).querySelector("[data-time]"))).toBe(time);
});
it("a declined Back leaves the page active and able to search again", async () => {
  const { el, fetcher } = await mount();
  await ready(el);
  const backs = vi.fn();
  el.addEventListener("find-bill-back", backs);
  await userEvent.click(backButton(el));
  expect(backs).toHaveBeenCalledTimes(1);
  expect(el.active).toBe(true);
  await type(el, "after Stay");
  await vi.waitFor(() =>
    expect(requests(fetcher).at(-1)?.searchParams.get("q")).toBe("after Stay"),
  );
});
it("debounces typed search once, preserves its trailing space and shows only that answer", async () => {
  const source = findBillApi(async (url) =>
    json(
      url.pathname.endsWith("options")
        ? billOptions
        : url.pathname === "/api/bills"
          ? listPage([])
          : {
              ...listPage(
                url.searchParams.get("q")
                  ? [transactionRow({ transactionId: "sale-9", tableName: "Matched" })]
                  : [transactionRow()],
                1,
              ),
              dates: resolvedDates,
            },
    ),
  );
  const { el, fetcher } = await mount(source);
  await ready(el);
  await type(el, "0");
  await type(el, "0091 ");
  await el.updateComplete;
  expect(requests(fetcher)).toHaveLength(1);
  await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(2));
  expect(requests(fetcher)[1]!.searchParams.get("q")).toBe("0091 ");
  await vi.waitFor(() => expect(shown(el).map((b) => b.dataset.transaction)).toEqual(["sale-9"]));
  expect(topBar(el).subtitle).toBe("1 found");
});
it("counts a search only once its own answer arrives, never while it waits or after it fails", async () => {
  const waiting: { resolve: (response: Response) => void }[] = [];
  const source = findBillApi(async (url) => {
    if (url.pathname.endsWith("options")) return json(billOptions);
    if (url.pathname === "/api/bills") return json(listPage([]));
    if (!url.searchParams.get("q"))
      return json({ ...listPage([transactionRow()], 125), dates: resolvedDates });
    return new Promise((resolve) => waiting.push({ resolve }));
  });
  const { el } = await mount(source);
  await ready(el);
  expect(topBar(el).subtitle).toBe("");
  await type(el, "fish");
  await el.updateComplete;
  expect(topBar(el).subtitle).toBe("");
  await vi.waitFor(() => expect(waiting).toHaveLength(1));
  await el.updateComplete;
  expect(topBar(el).subtitle).toBe("");
  waiting[0]!.resolve(json({ error: { code: "server.internal" } }, 500));
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-list-error]")).not.toBeNull());
  expect(topBar(el).subtitle).toBe("");
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLElement>("[data-list-error] [data-first-read-retry]")!,
  );
  await vi.waitFor(() => expect(waiting).toHaveLength(2));
  waiting[1]!.resolve(
    json({ ...listPage([transactionRow({ transactionId: "sale-9" })], 2), dates: resolvedDates }),
  );
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe("2 found"));
});
it("opens on today's finished sales, newest first, under a top bar and a search band", async () => {
  const { el, fetcher } = await mount();
  await ready(el);
  expect(requests(fetcher).map((url) => Object.fromEntries(url.searchParams))).toEqual([
    { q: "", page: "0", preset: "today" },
  ]);
  expect(el.shadowRoot!.querySelector("wt-data-table")).toBeNull();
  expect(el.shadowRoot!.querySelector("h1")).toBeNull();
  expect(
    el.shadowRoot!.querySelector("wt-full-screen-panel > [slot='header'] wt-top-bar"),
  ).not.toBeNull();
  expect(topBar(el).heading).toBe("Find a bill or receipt");
  expect(topBar(el).subtitle).toBe("");
  const field = searchField(el);
  expect(field.getAttribute("variant")).toBe("outlined");
  expect(field.shadowRoot!.querySelector("input")!.getAttribute("aria-label")).toBe(
    "Name, phone, number, table or amount",
  );
  expect(field.getAttribute("placeholder")).toBe("Name, phone, number, table or amount");
  expect(field.shadowRoot!.querySelector('wt-icon[name="menu-search"]')).not.toBeNull();
  expect(words(daysMenu(el).querySelector('[slot="trigger"]'))).toBe("Today");
  expect(words(el.shadowRoot!.querySelector("[data-order-label]"))).toBe("Newest first");
});
it.each([
  ["en-GB", "Back"],
  ["es-ES", "Atrás"],
])("at 390 px in %s, the back button reads %s whole on one line", async (language, shown) => {
  await pageAt(390, 844);
  try {
    const { el } = await mount();
    setLocale(language);
    await ready(el);
    await (topBar(el) as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    const label = topBar(el).shadowRoot!.querySelector<HTMLElement>('[part="back-label"]')!;
    expect(label.textContent).toBe(shown);
    expect(label.clientWidth).toBeGreaterThanOrEqual(label.scrollWidth);
    const lines = Array.from(textRects(label));
    expect(new Set(lines.map((line) => Math.round(line.top))).size).toBe(1);
    expect(lines.every((line) => line.right <= 390)).toBe(true);
    await expect.element(page.getByRole("button", { name: shown, exact: true })).toBeVisible();
  } finally {
    await resetPage();
  }
});
it.each([
  ["yesterday", "Yesterday", "Paid yesterday"],
  ["business-day", "This business day", "Paid this business day"],
  ["last-7-days", "Last 7 days", "Paid in the last 7 days"],
  ["this-month", "This month", "Paid this month"],
  ["any", "Any date", "Paid on any date"],
])("the Days sheet's %s reads the list again once", async (preset, chip, subtitle) => {
  const { el, fetcher } = await mount();
  await ready(el);
  await choose(el, preset);
  await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(2));
  await ready(el);
  expect(requests(fetcher)[1]!.searchParams.get("preset")).toBe(preset);
  expect(words(daysMenu(el).querySelector('[slot="trigger"]'))).toBe(chip);
  expect(topBar(el).subtitle).toBe(subtitle);
  expect(menuOpen(daysMenu(el))).toBe(false);
  const rows = [...daysMenu(el).querySelectorAll<HTMLElement>("[data-choice]")];
  expect(rows.map((r) => r.dataset.choice)).toEqual([
    "today",
    "yesterday",
    "business-day",
    "last-7-days",
    "this-month",
    "custom",
    "any",
  ]);
  expect(rows.filter((r) => r.getAttribute("aria-checked") === "true")).toHaveLength(1);
  const checked = rows.find((r) => r.dataset.choice === preset)!;
  expect(checked.getAttribute("aria-checked")).toBe("true");
  expect((checked.querySelector("wt-menu-row") as HTMLElement & { check: boolean }).check).toBe(
    true,
  );
  await choose(el, preset);
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(requests(fetcher)).toHaveLength(2);
});
it("aborts superseded reads and ignores answers delivered backwards", async () => {
  const pending: { resolve: (response: Response) => void; signal?: AbortSignal | null }[] = [];
  const source = findBillApi(async (url, signal) =>
    url.pathname.endsWith("options")
      ? json(billOptions)
      : url.pathname === "/api/bills"
        ? json(listPage([]))
        : new Promise((resolve) => pending.push({ resolve, signal })),
  );
  const answer = (tableName: string) =>
    json({ ...listPage([transactionRow({ tableName })]), dates: resolvedDates });
  const { el } = await mount(source);
  await vi.waitFor(() => expect(pending).toHaveLength(1));
  await choose(el, "yesterday");
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  expect(pending[0]!.signal!.aborted).toBe(true);
  pending[1]!.resolve(answer("Newest answer"));
  await ready(el);
  const obsolete = answer("Obsolete answer");
  let consumed = false;
  const read = obsolete.text.bind(obsolete);
  vi.spyOn(obsolete, "text").mockImplementation(async () => {
    const result = await read();
    consumed = true;
    return result;
  });
  pending[0]!.resolve(obsolete);
  await vi.waitFor(() => expect(consumed).toBe(true));
  el.requestUpdate();
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toContain("Newest answer");
  expect(el.shadowRoot!.textContent).not.toContain("Obsolete answer");
});
it("deactivation aborts reads and late responses cannot restore rows; a new visit reads afresh", async () => {
  let finish!: (response: Response) => void;
  let signal: AbortSignal | null | undefined;
  const source = findBillApi(async (url, current) =>
    url.pathname.endsWith("options")
      ? json(billOptions)
      : url.pathname === "/api/bills"
        ? json(listPage([]))
        : new Promise((resolve) => {
            finish = resolve;
            signal = current;
          }),
  );
  const { el, fetcher } = await mount(source);
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
  el.active = false;
  await el.updateComplete;
  expect(signal!.aborted).toBe(true);
  finish(json({ ...listPage([transactionRow()]), dates: resolvedDates }));
  await new Promise((resolve) => setTimeout(resolve, 30));
  await el.updateComplete;
  expect(shown(el)).toHaveLength(0);
  el.active = true;
  await el.updateComplete;
  await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(2));
});
it.each([
  ["4.00", "0.00", false, "46.00"],
  ["3.00", "1.00", false, "47.00"],
  ["1.00", "3.00", true, "49.00"],
] as const)("opens a Tip with the original payment and a cash reversal of %s", checkTipReversal);

async function checkTipReversal(
  returned: string,
  remaining: string,
  blocked: boolean,
  paid: string,
) {
  const keptAt = "2026-12-01T21:41:00Z";
  const tip = transactionRow({
    type: "tip",
    transactionId: "tip:order",
    workingOrderId: "order",
    saleId: null,
    billNumber: 3,
    invoiceNumber: "A/1043",
    amount: "4.00",
    issuedAt: keptAt,
    keptTips: [
      {
        paymentId: "card",
        amount: "4.00",
        remaining,
        refundable: blocked ? "0.00" : remaining,
        pending: "0.00",
        keptAt,
        keptBy: "Ana",
        refunds: [{ method: "cash", by: "Pat", at: "2026-12-02T09:05:00Z", amount: returned }],
      },
    ],
  });
  const { el } = await mount(
    findBillApi(async ({ pathname }) => {
      if (pathname.endsWith("options")) return json(billOptions);
      if (pathname === "/api/bills") return json(listPage([]));
      if (pathname === "/api/working-orders/order/payments")
        return json({
          total: "46.00",
          received: "46.00",
          outstanding: "0.00",
          tips: remaining,
          keeps: [{ at: keptAt, by: "Ana", amount: "4.00" }],
          status: "settled",
          payments: [
            {
              id: "card",
              method: "card",
              state: "received",
              applied: "46.00",
              tip: "4.00",
              by: "Ana",
              keptTip: "4.00",
              cardLast4: "4242",
              refunds: [
                {
                  id: "return",
                  paymentId: "card",
                  method: "cash",
                  by: "Pat",
                  appliedAmount: "0.00",
                  tipAmount: returned,
                  keptTipAmount: returned,
                  state: "completed",
                  createdAt: "2026-12-02T09:05:00Z",
                  completedAt: "2026-12-02T09:05:00Z",
                },
              ],
              receivedAt: "2026-12-01T21:38:00Z",
            },
          ],
        });
      return json({ ...listPage([tip]), dates: resolvedDates });
    }),
  );
  await ready(el);
  const button = row(el, "tip:order");
  expect(button.disabled).toBe(false);
  expect(words(button.querySelector("[data-amount]"))).toBe("€" + remaining);
  expect(words(button.querySelector("[data-place]"))).toBe("T3 · Bill 3");
  await userEvent.click(button);
  const sheet = () => el.shadowRoot!.querySelector("wt-step-sheet[data-tip]");
  const payment = () => sheet()?.querySelector("wt-menu-row");
  await vi.waitFor(() => expect(payment()?.label).toBe("Card ending 4242"));
  const history = [...sheet()!.querySelectorAll("wt-menu-row")];
  expect(history.map((r) => [r.label, r.description, r.value])).toEqual([
    ["Card ending 4242", expect.stringMatching(/^.+ 22:38 · by Ana$/), "€50.00"],
    ["€4.00 kept as tip", expect.stringMatching(/^.+ 22:41 · by Ana$/), ""],
    ["Tip refunded in cash", expect.stringMatching(/^.+ 10:05 · by Pat$/), "−€" + returned],
  ]);
  expect(sheet()!.querySelector("dl [data-last]")).toBeNull();
  expect(payment()?.value).toBe("€50.00");
  const text = words(sheet());
  for (const part of ["T3 · Bill 3", "A/1043", "€46.00", "Paid €" + paid])
    expect(text).toContain(part);
  expect(text).not.toContain("Keep as tip");
  if (blocked || remaining === "0.00") expect(text).not.toContain("Refund €");
  expect(words(sheet()?.querySelector("[data-pay-tip-total]"))).toContain("€" + remaining);
  expect(text).toContain("receipt A/1043");
  await userEvent.click(
    [...sheet()!.querySelectorAll("wt-button")].find((b) => words(b) === "Close")!,
  );
  await vi.waitFor(() => expect(sheet()).toBeNull());
}

it("Overpaid searches all dates for kept tips including bills without a receipt", async () => {
  const tip = transactionRow({
    transactionId: "tip:empty",
    type: "tip",
    workingOrderId: "empty",
    invoiceNumber: null,
    saleId: null,
    amount: "4.00",
    amountMatch: "amount",
    staff: { id: "staff", name: "Ana" },
    issuedAt: "2026-12-01T21:41:00Z",
  });
  const { el, fetcher } = await mount(
    findBillApi(async (url) =>
      json(
        url.pathname.endsWith("options")
          ? billOptions
          : url.pathname === "/api/bills"
            ? listPage([])
            : {
                ...listPage([url.searchParams.get("type") === "overpaid" ? tip : transactionRow()]),
                dates: resolvedDates,
              },
      ),
    ),
  );
  await ready(el);
  const menu = await openSheet(el, "kind");
  const option = menu.querySelector<HTMLElement>('[data-choice="overpaid"]');
  expect(option).not.toBeNull();
  expect(rowLabel(option!)).toBe("Overpaid");
  await userEvent.click(option!);
  await vi.waitFor(() => expect(row(el, "tip:empty")).toBeTruthy());
  expect(requests(fetcher)[1]!.searchParams.get("preset")).toBe("any");
  expect(words(daysMenu(el).querySelector('[slot="trigger"]'))).toBe("Any date");
  const result = row(el, "tip:empty");
  expect(words(result.querySelector('[data-tag][tone="neutral"]'))).toBe("Tip");
  expect(words(result.querySelector("[data-way]"))).toContain("Kept as tip by Ana");
  expect(words(result.querySelector("[data-amount]"))).toBe("€4.00");
  expect(words(result.querySelector("[data-amount] .hl"))).toBe("€4.00");
  await choose(el, "yesterday");
  await pick(el, "kind", "any");
  await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(4));
  expect(requests(fetcher)[3]!.searchParams.get("preset")).toBe("yesterday");
});

it("shows Issued for a custom period and leaves Today on the date button", async () => {
  const { el, fetcher } = await mount();
  await ready(el);
  await pick(el, "kind", "corrective");
  await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(2));
  await ready(el);
  expect(topBar(el).subtitle).toBe("");
  await choose(el, "custom");
  await el.updateComplete;
  for (const [name, value] of [
    ["from", "2026-10-25"],
    ["to", "2026-10-26"],
  ])
    dateFilter(el)
      .shadowRoot!.querySelector(`wt-input[name="${name}"]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
  await vi.waitFor(() =>
    expect(topBar(el).subtitle).toBe("Issued 25\u00a0– 26\u00a0Oct\u00a02026"),
  );
  await choose(el, "today");
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe(""));
  await pick(el, "kind", "any");
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe(""));
});
it.each([
  ["en-GB", "Refunded 25\u00a0– 26\u00a0Oct\u00a02026"],
  ["es-ES", "Devueltas 25\u201326\u00a0oct\u00a02026"],
] as const)("in %s, refunds show only a custom period under the title", async (language, range) => {
  const { el, fetcher } = await mount();
  setLocale(language);
  await ready(el);
  await pick(el, "kind", "refund");
  await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(2));
  await ready(el);
  expect(topBar(el).subtitle).toBe("");
  await choose(el, "custom");
  await el.updateComplete;
  for (const [name, value] of [
    ["from", "2026-10-25"],
    ["to", "2026-10-26"],
  ])
    dateFilter(el)
      .shadowRoot!.querySelector(`wt-input[name="${name}"]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe(range));
});
it("a row opens on a click only while the screen is active and not busy", async () => {
  const { el } = await mount();
  await ready(el);
  const opened = vi.fn();
  el.addEventListener("find-transaction-open", opened);
  el.busy = true;
  await el.updateComplete;
  expect(row(el).disabled).toBe(true);
  row(el).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  el.busy = false;
  await el.updateComplete;
  expect(row(el).disabled).toBe(false);
  el.active = false;
  await el.updateComplete;
  expect(row(el)?.disabled ?? true).toBe(true);
  expect(opened).not.toHaveBeenCalled();
});
it("custom dates show one field error and never query until a valid range is chosen", async () => {
  const { el, fetcher } = await mount();
  await ready(el);
  const announcement = el.shadowRoot!.querySelector('[role="status"].visually-hidden');
  expect(announcement?.textContent).toBe("");
  await choose(el, "custom");
  await el.updateComplete;
  const change = (name: string, value: string) =>
    dateFilter(el)
      .shadowRoot!.querySelector(`wt-input[name="${name}"]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
  const from = dateFilter(el).shadowRoot!.querySelector('wt-input[name="from"]')!.shadowRoot!;
  const to = dateFilter(el).shadowRoot!.querySelector('wt-input[name="to"]')!.shadowRoot!;
  const refusal = page.getByText("The date range is invalid.", { exact: true });
  const visibleRefusals = () =>
    refusal.all().filter((match) => match.element().getBoundingClientRect().width > 1);
  await vi.waitFor(() => expect(visibleRefusals()).toHaveLength(1));
  expect(announcement?.textContent).toBe("The date range is invalid.");
  expect(words(from.querySelector('[part="error"]'))).toBe("The date range is invalid.");
  expect(from.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
  expect(to.querySelector('[part="error"]')).toBeNull();
  expect(words(daysMenu(el).querySelector('[slot="trigger"]'))).toBe("From / To");
  change("from", "2026-10-25");
  change("to", "2026-10-01");
  await el.updateComplete;
  expect(requests(fetcher)).toHaveLength(1);
  await vi.waitFor(() => expect(to.querySelector('[part="error"]')).not.toBeNull());
  expect(visibleRefusals()).toHaveLength(1);
  expect(from.querySelector('[part="error"]')).toBeNull();
  expect(words(to.querySelector('[part="error"]'))).toBe("The date range is invalid.");
  expect(to.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
  change("to", "2026-10-26");
  await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(2));
  await expect.element(refusal).not.toBeInTheDocument();
  expect(announcement?.textContent).toBe("");
  expect(Object.fromEntries(requests(fetcher)[1]!.searchParams)).toMatchObject({
    preset: "custom",
    from: "2026-10-25",
    to: "2026-10-26",
    page: "0",
  });
  expect(topBar(el).subtitle).toBe("Paid 25\u00a0– 26\u00a0Oct\u00a02026");
  await dateFilter(el).updateComplete;
  expect(words(daysMenu(el).querySelector('[slot="trigger"]'))).toBe("25 – 26 Oct 2026");

  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(topBar(el).subtitle).toBe("Pagadas 25–26\u00a0oct\u00a02026");
  await dateFilter(el).updateComplete;
  expect(words(daysMenu(el).querySelector('[slot="trigger"]'))).toBe("25–26 oct 2026");
});
it("an error keeps the search and Days chip and Retry reads the same days again", async () => {
  let calls = 0;
  const source = findBillApi(async (url) =>
    url.pathname.endsWith("options")
      ? json(billOptions)
      : url.pathname === "/api/bills"
        ? json(listPage([]))
        : ++calls === 2
          ? json({ error: { code: "server.internal" } }, 500)
          : json({ ...listPage([transactionRow()]), dates: resolvedDates }),
  );
  const { el, fetcher } = await mount(source);
  await ready(el);
  await choose(el, "yesterday");
  await vi.waitFor(() =>
    expect(words(el.shadowRoot!.querySelector("[data-list-error] [role='alert']"))).toBe(
      "The list could not be loaded.",
    ),
  );
  expect(searchField(el)).not.toBeNull();
  expect(daysMenu(el)).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-list-error] [data-danger-icon]")).not.toBeNull();
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLElement>("[data-list-error] [data-first-read-retry]")!,
  );
  await ready(el);
  expect(requests(fetcher)).toHaveLength(3);
  expect(requests(fetcher)[2]!.searchParams.get("preset")).toBe("yesterday");
  expect(el.shadowRoot!.querySelector("[data-list-error]")).toBeNull();
});
it.each([390, 1280])(
  "a tapped row at %i emits the exact transaction once, and Back asks its parent to leave",
  async (width) => {
    const previous = { width: innerWidth, height: innerHeight };
    await page.viewport(width, 844);
    try {
      const { el, host } = await mount();
      await ready(el);
      const opened: unknown[] = [];
      host.addEventListener("find-transaction-open", (e) => opened.push((e as CustomEvent).detail));
      const time = row(el).querySelector("[data-time]")!.textContent;
      const place = row(el).querySelector("[data-place]")!.textContent;
      await userEvent.click(row(el));
      expect(opened).toEqual([{ row: transactionRow(), found: `${place} · ${time} · Alex` }]);
      const back = vi.fn(() => {
        el.active = false;
      });
      host.addEventListener("find-bill-back", back);
      await userEvent.click(backButton(el));
      expect(back).toHaveBeenCalledTimes(1);
      expect(el.active).toBe(false);
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  },
);
it("changing the API context drops old rows and reads the new context even for an identical query", async () => {
  const { el } = await mount();
  await ready(el);
  const replacement = answering([
    transactionRow({ transactionId: "sale-new", tableName: "New session bill" }),
  ]);
  el.api = replacement.api;
  await el.updateComplete;
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("New session bill"));
  expect(row(el, "sale-1")).toBeNull();
  expect(requests(replacement.fetcher)).toHaveLength(1);
  expect(requests(replacement.fetcher, "/api/find-bill/options")).toHaveLength(1);
});
it("reconnecting the retained page refreshes its rows without reloading its options", async () => {
  let calls = 0;
  const source = findBillApi(async (url) =>
    json(
      url.pathname.endsWith("options")
        ? billOptions
        : url.pathname === "/api/bills"
          ? listPage([])
          : {
              ...listPage([
                transactionRow({ tableName: ++calls === 1 ? "Before leaving" : "After returning" }),
              ]),
              dates: resolvedDates,
            },
    ),
  );
  const { el, host, fetcher } = await mount(source);
  await ready(el);
  el.remove();
  host.appendChild(el);
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("After returning"));
  expect(el.shadowRoot!.textContent).not.toContain("Before leaving");
  expect(requests(fetcher)).toHaveLength(2);
  expect(requests(fetcher, "/api/find-bill/options")).toHaveLength(1);
});
it("reconnecting during the options read requests fresh options and ignores the detached visit", async () => {
  let finishOld!: (response: Response) => void;
  let optionsCalls = 0;
  const source = findBillApi(async (url) =>
    url.pathname.endsWith("options")
      ? ++optionsCalls === 1
        ? new Promise((resolve) => {
            finishOld = resolve;
          })
        : json(billOptions)
      : url.pathname === "/api/bills"
        ? json(listPage([]))
        : json({
            ...listPage([transactionRow({ tableName: "Returned order" })]),
            dates: resolvedDates,
          }),
  );
  const { el, host, fetcher } = await mount(source);
  await vi.waitFor(() => expect(finishOld).toBeTypeOf("function"));
  el.remove();
  host.appendChild(el);
  await ready(el);
  finishOld(json(billOptions));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toContain("Returned order");
  expect(requests(fetcher, "/api/find-bill/options")).toHaveLength(2);
  expect(requests(fetcher)).toHaveLength(1);
});
it("removing the screen aborts options and a late options response cannot start a list request", async () => {
  let finish!: (response: Response) => void;
  let signal: AbortSignal | null | undefined;
  const source = findBillApi(async (url, current) =>
    url.pathname === "/api/bills"
      ? json(listPage([]))
      : new Promise((resolve) => {
          finish = resolve;
          signal = current;
        }),
  );
  const { el, fetcher } = await mount(source);
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
  el.remove();
  expect(signal!.aborted).toBe(true);
  finish(json(billOptions));
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(requests(fetcher)).toHaveLength(0);
});
it.each([
  ["en-GB", "Name, phone, number, table or amount"],
  ["es-ES", "Nombre, tel., número, mesa o importe"],
  ["ca-ES", t("find_page.transaction_search", "ca-ES")],
  ["ca-ES-valencia", t("find_page.transaction_search", "ca-ES-valencia")],
  ["gl-ES", "Nome, tel., número, mesa ou importe"],
])("shows the whole search hint at 390 px in %s", async (language, hint) => {
  const face = await loadPhoneFont();
  try {
    await pageAt(390, 844);
    const { el, host } = await mount();
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    setLocale(language);
    await ready(el);
    const field = searchField(el);
    await (field as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    const input = field.shadowRoot!.querySelector("input")!;
    expect(input.placeholder).toBe(hint);
    if (language.startsWith("ca-"))
      expect(input.placeholder).not.toBe(t("find_page.transaction_search", "en-GB"));
    const style = getComputedStyle(input);
    const placeholder = getComputedStyle(input, "::placeholder");
    expect(placeholder.fontSize).toBe("14px");
    expect(placeholder.fontFamily).toBe(PHONE_FONT);
    const pen = document.createElement("canvas").getContext("2d")!;
    pen.font = `${placeholder.fontWeight} ${placeholder.fontSize} ${placeholder.fontFamily}`;
    const room =
      input.getBoundingClientRect().width -
      parseFloat(style.paddingInlineStart) -
      parseFloat(style.paddingInlineEnd);
    expect(pen.measureText(hint).width).toBeLessThanOrEqual(room);
    expect(style.fontSize).toBe("16px");
  } finally {
    document.fonts.delete(face);
    await resetPage();
  }
});
it.each(["en-GB", "es-ES"])(
  "%s retries an unanswered GET for options and shows transactions",
  async (language) => {
    const source = findBillApi();
    source.fetcher.mockImplementationOnce((_, init) => stalledRead(init?.signal));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { el } = await mount(source, language);
    expect(el.shadowRoot!.querySelector('[role="status"]')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(25_000);
    vi.useRealTimers();
    const panel = el.shadowRoot!.querySelector("[data-options-error]");
    expect(panel?.textContent).toContain(
      language === "en-GB" ? "Can't reach the box." : "No se puede conectar con el servidor.",
    );
    const retry = panel!.querySelector<HTMLElement>("[data-first-read-retry]")!;
    expect(retry.textContent).toContain(language === "en-GB" ? "Try again" : "Reintentar");
    await userEvent.click(retry);
    await ready(el);
    expect(row(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-options-error]")).toBeNull();
  },
);

it("options can be retried without losing the full-page Back action", async () => {
  let calls = 0;
  const source = findBillApi(async (url) =>
    url.pathname.endsWith("options") && ++calls === 1
      ? json({ error: { code: "server.internal" } }, 500)
      : json(
          url.pathname.endsWith("options")
            ? billOptions
            : url.pathname === "/api/bills"
              ? listPage()
              : { ...listPage([transactionRow()]), dates: resolvedDates },
        ),
  );
  const { el } = await mount(source);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector('[role="alert"]')).not.toBeNull());
  expect(topBar(el).backLabel).toBe("Back");
  expect(el.shadowRoot!.querySelector("[data-options-error] [data-danger-icon]")).not.toBeNull();
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLElement>("[data-options-error] [data-first-read-retry]")!,
  );
  await ready(el);
  expect(topBar(el).backLabel).toBe("Back");
});
it("a late refused list cannot overwrite the successful replacement page", async () => {
  let rejectOld!: (response: Response) => void;
  let count = 0;
  const source = findBillApi(async (url) =>
    url.pathname.endsWith("options")
      ? json(billOptions)
      : url.pathname === "/api/bills"
        ? json(listPage([]))
        : ++count === 1
          ? new Promise((resolve) => {
              rejectOld = resolve;
            })
          : json({
              ...listPage([transactionRow({ tableName: "Current bill" })]),
              dates: resolvedDates,
            }),
  );
  const { el } = await mount(source);
  await vi.waitFor(() => expect(rejectOld).toBeTypeOf("function"));
  await choose(el, "yesterday");
  await ready(el);
  rejectOld(json({ error: { code: "server.internal" } }, 500));
  await new Promise((resolve) => setTimeout(resolve, 30));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-list-error]")).toBeNull();
  expect(el.shadowRoot!.textContent).toContain("Current bill");
});
it("draws each part of a card sale's row", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-15T21:30:00.000Z"));
  const { el } = await mount(
    answering([
      transactionRow({
        type: "sale",
        issuedAt: "2026-10-15T20:58:00.000Z",
        tableName: "Table 4",
        customerName: null,
        methods: [{ method: "card", last4: "4821" }],
        staff: { id: "staff-1", name: "Ana" },
        amount: "80.52",
        invoiceNumber: "T-0412",
      }),
    ]),
  );
  await ready(el);
  const sale = row(el);
  expect(sale.getAttribute("type")).toBe("button");
  expect(words(sale.querySelector("[data-time]"))).toBe("22:58");
  expect(words(sale.querySelector("[data-place]"))).toBe("Table 4");
  expect(sale.querySelector("[data-way] wt-icon")!.getAttribute("name")).toBe("card");
  expect(sale.querySelector("[data-way] wt-icon")!.getAttribute("size")).toBe("lg");
  expect(sale.querySelector("[data-tag]")).toBeNull();
  expect(words(sale.querySelector("[data-way]"))).toBe("Card ··4821 · Ana");
  expect(words(sale.querySelector("[data-amount]"))).toBe("€80.52");
  expect(words(sale.querySelector("[data-number]"))).toBe("T-0412");
  expect(sale.querySelector("[data-amount] .hl")).toBeNull();
});
it("sets a row's time on its first line beside the place, shows its label as a status badge and draws a 16 px Days chevron, as the frame does", async () => {
  const { el } = await mount(answering([transactionRow({ type: "full-invoice" })]));
  await ready(el);
  const sale = row(el);
  const middle = (part: Element) => {
    const rect = part.getBoundingClientRect();
    return (rect.top + rect.bottom) / 2;
  };
  const time = sale.querySelector("[data-time]")!;
  const place = sale.querySelector("[data-place]")!;
  expect(getComputedStyle(place).fontSize).toBe("16px");
  expect(getComputedStyle(sale.querySelector("[data-amount]")!).fontSize).toBe("16px");
  const way = sale.querySelector("[data-way]")!;
  expect(Math.abs(middle(time) - middle(place))).toBeLessThanOrEqual(1);
  expect(time.getBoundingClientRect().bottom).toBeLessThanOrEqual(way.getBoundingClientRect().top);
  const tag = sale.querySelector<HTMLElement & { tone?: string }>("[data-tag]")!;
  expect([tag.localName, tag.tone]).toEqual(["wt-lozenge", "neutral"]);
  const chevron = daysMenu(el)
    .querySelector('wt-icon[name="chevron-down"]')!
    .getBoundingClientRect();
  expect([chevron.width, chevron.height]).toEqual([16, 16]);
});
const LONG_NUMBER = "A-0CNNY/9007199254740993";
const overlap = (a: DOMRect, b: DOMRect) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
const box = (rect: DOMRect) => `${rect.left}–${rect.right} × ${rect.top}–${rect.bottom}`;
/** The words under `node` drawn across more than one line, which only a column too narrow for them causes. */
function brokenWords(node: Node): string[] {
  const broken: string[] = [];
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode())
    for (const word of text.textContent!.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      const tops = new Set(
        [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)),
      );
      if (tops.size > 1) broken.push(word[0]);
    }
  return broken;
}
/** The text under `node` on each line it is drawn across, top to bottom. */
function linesOf(node: Node): string[] {
  const lines = new Map<number, string>();
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode())
    for (let at = 0; at < text.textContent!.length; at++) {
      const range = document.createRange();
      range.setStart(text, at);
      range.setEnd(text, at + 1);
      const rect = [...range.getClientRects()].find((r) => r.width > 0);
      if (!rect) continue;
      const top = Math.round(rect.top);
      lines.set(top, (lines.get(top) ?? "") + text.textContent![at]);
    }
  return [...lines.entries()].sort(([a], [b]) => a - b).map(([, line]) => line);
}
it.each([
  [320, ["A-0CNNY/", "9007199254740993"], "2026-10-15T21:30:00.000Z"],
  [320, ["A-0CNNY/", "9007199254740993"], "2026-10-17T21:30:00.000Z"],
  [390, ["A-0CNNY/9007199254740993"], "2026-10-15T21:30:00.000Z"],
  [390, ["A-0CNNY/", "9007199254740993"], "2026-10-17T21:30:00.000Z"],
])(
  "at %i px in Spanish, a long receipt number breaks only after its series' slash, as %j, and never overlaps a row's place, amount, label or way paid, on a list from 15 October read at %s",
  async (width, numberLines, now) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
    const face = await loadPhoneFont();
    try {
      await pageAt(width, 844);
      const { el, host } = await mount(
        answering([
          transactionRow({
            transactionId: "refund:refund-1",
            refundId: "refund-1",
            type: "refund",
            invoiceNumber: LONG_NUMBER,
            tableName: "Terrace 3",
            amount: "-1234.50",
            methods: [{ method: "card", last4: "7710" }],
            staff: { id: "staff-1", name: "Marta" },
          }),
          transactionRow({
            transactionId: "sale-2",
            type: "full-correction",
            invoiceNumber: LONG_NUMBER,
            customerName: "Garcia Lopez SL",
          }),
          transactionRow({
            transactionId: "sale-3",
            type: "sale",
            invoiceNumber: LONG_NUMBER,
            customerName: null,
            methods: [{ method: "card", last4: "4821" }],
          }),
        ]),
      );
      host.style.setProperty("--wt-font-family", PHONE_FONT);
      setLocale("es-ES");
      await ready(el);
      await el.updateComplete;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(words(row(el, "refund:refund-1").querySelector("[data-tag]"))).toBe("Devolución");
      for (const sale of shown(el)) {
        expect(getComputedStyle(sale).fontFamily).toBe(PHONE_FONT);
        const number = sale.querySelector<HTMLElement>("[data-number]")!;
        const detail = sale.querySelector<HTMLElement>("[data-way] .detail")!;
        const parts = [
          sale.querySelector<HTMLElement>("[data-place]")!,
          sale.querySelector<HTMLElement>("[data-amount]")!,
          sale.querySelector<HTMLElement>("wt-icon"),
          sale.querySelector<HTMLElement>("[data-tag]"),
          detail,
        ].filter((part) => part !== null);
        const button = sale.getBoundingClientRect();
        expect(detail.getBoundingClientRect().width).toBeGreaterThan(0);
        expect(detail.scrollWidth, words(detail)).toBeLessThanOrEqual(detail.clientWidth);
        for (const part of parts) expect(brokenWords(part), part.className).toEqual([]);
        expect(linesOf(number)).toEqual(numberLines);
        for (const part of [...parts, number]) {
          const rect = part.getBoundingClientRect();
          expect(rect.left, `${part.className} ${box(rect)}`).toBeGreaterThanOrEqual(button.left);
          expect(rect.right, `${part.className} ${box(rect)}`).toBeLessThanOrEqual(button.right);
        }
        for (const text of textRects(number))
          for (const part of parts)
            for (const drawn of [part.getBoundingClientRect(), ...textRects(part)])
              expect(
                overlap(text, drawn),
                `number ${box(text)} and ${part.className || part.tagName} ${box(drawn)}`,
              ).toBe(false);
      }
    } finally {
      document.fonts.delete(face);
      await resetPage();
    }
  },
);
it("keeps an ordinary receipt number and way paid on one line each at 390 px", async () => {
  const face = await loadPhoneFont();
  try {
    await pageAt(390, 844);
    const { el, host } = await mount(
      answering([
        transactionRow({
          type: "sale",
          tableName: "Table 4",
          customerName: null,
          methods: [{ method: "card", last4: "4821" }],
          staff: { id: "staff-1", name: "Ana" },
          amount: "80.52",
          invoiceNumber: "T-0412",
        }),
      ]),
    );
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    await ready(el);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const lines = (node: Element) =>
      new Set(textRects(node).map((rect) => Math.round(rect.top))).size;
    expect(lines(row(el).querySelector("[data-number]")!)).toBe(1);
    expect(lines(row(el).querySelector("[data-way] .detail")!)).toBe(1);
  } finally {
    document.fonts.delete(face);
    await resetPage();
  }
});
it.each([390, 320])(
  "at %i px keeps the payment icon beside the first line of the words, long or short",
  async (width) => {
    const face = await loadPhoneFont();
    try {
      await pageAt(width, 844);
      const paid = {
        type: "sale",
        tableName: "Terrace 3",
        customerName: null,
        invoiceNumber: "A/1600",
      } as const;
      const { el, host } = await mount(
        answering([
          transactionRow({
            ...paid,
            transactionId: "long",
            guestName: "Marta Vidal",
            staff: { id: "staff-1", name: "Lucia Fernandez" },
          }),
          transactionRow({
            ...paid,
            transactionId: "short",
            methods: [{ method: "cash", last4: null }],
            staff: null,
          }),
        ]),
      );
      host.style.setProperty("--wt-font-family", PHONE_FONT);
      await ready(el);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const drawn = (id: string) => {
        const way = row(el, id).querySelector("[data-way]")!;
        const detail = way.querySelector(".detail")!;
        return {
          way: way.getBoundingClientRect(),
          icon: way.querySelector("wt-icon")!.getBoundingClientRect(),
          detail,
          lines: textRects(detail).sort((a, b) => a.top - b.top),
        };
      };
      const long = drawn("long");
      expect(words(long.detail)).toBe("Marta Vidal · Card ··0091 · Lucia Fernandez");
      expect(linesOf(long.detail).length).toBeGreaterThan(1);
      expect(brokenWords(long.detail)).toEqual([]);
      const short = drawn("short");
      expect(linesOf(short.detail)).toEqual(["Cash"]);
      expect(short.way.height).toBeCloseTo(short.icon.height, 1);
      const middle = (rect: DOMRect) => (rect.top + rect.bottom) / 2;
      for (const { icon, lines } of [long, short]) {
        expect(Math.abs(middle(icon) - middle(lines[0]!))).toBeLessThan(1);
        for (const line of lines) expect(line.left).toBeGreaterThanOrEqual(icon.right);
      }
    } finally {
      document.fonts.delete(face);
      await resetPage();
    }
  },
);
it("names a counter sale by its zone and order number, and a cash payment by its way", async () => {
  const { el } = await mount(
    answering([
      transactionRow({
        type: "sale",
        tableName: null,
        customerName: null,
        zoneName: "Bar",
        orderNumber: 44,
        methods: [{ method: "cash", last4: null }],
        staff: { id: "staff-2", name: "Luis" },
      }),
    ]),
  );
  await ready(el);
  expect(words(row(el).querySelector("[data-place]"))).toBe("Bar · No. 44");
  expect(row(el).querySelector("[data-way] wt-icon")!.getAttribute("name")).toBe("cash");
  expect(words(row(el).querySelector("[data-way]"))).toBe("Cash · Luis");
});
const foundRow = async (patch: Partial<TransactionRow>) => {
  const { el } = await mount(
    answering([transactionRow({ type: "sale", customerName: null, staff: null, ...patch })]),
  );
  await ready(el);
  return ["place", "way"].map((part) => words(row(el).querySelector(`[data-${part}]`)));
};
it("Terrace 3, then Marta Ruiz · Card ··0091", async () => {
  expect(
    await foundRow({
      tableName: "Marta Ruiz · Terrace 3",
      tables: "Terrace 3",
      guestName: "Marta Ruiz",
    }),
  ).toEqual(["Terrace 3", "Marta Ruiz · Card ··0091"]);
});
it("names an online order's guest under its order number", async () => {
  expect(
    await foundRow({
      tableName: null,
      zoneName: "Online",
      orderNumber: 1187,
      guestName: "Marta Ruiz",
    }),
  ).toEqual(["Online · No. 1187", "Marta Ruiz · Card ··0091"]);
});
it.each([
  ["Marta Ruiz", "Marta Ruiz"],
  ["Marta Ruiz · Counter", "Marta Ruiz"],
])("says a name once when there is no table: %s", async (tableName, guestName) => {
  expect(await foundRow({ tableName, guestName })).toEqual([tableName, "Card ··0091"]);
});
it("keeps a guest whose name is only part of the table's", async () => {
  expect(await foundRow({ tableName: "Ana's corner", guestName: "Ana" })).toEqual([
    "Ana's corner",
    "Ana · Card ··0091",
  ]);
});
it.each([
  ["Marta Ruiz Gil", "Marta Ruiz Gil"],
  ["MARTA RUIZ GIL", "MARTA RUIZ GIL"],
  ["Ruiz Gil, Marta", "Ruiz Gil, Marta"],
  ["Marta Ruiz", "Marta Ruiz"],
  ["Talleres Vega SL", "Marta Ruiz · Talleres Vega SL"],
  ["Marta Ruizgomez", "Marta Ruiz · Marta Ruizgomez"],
])("names a full invoice's guest only when its customer %s does not", async (customerName, way) => {
  expect(
    await foundRow({
      type: "full-invoice",
      tableName: "Terrace 5",
      tables: "Terrace 5",
      guestName: "Marta Ruiz",
      customerName,
    }),
  ).toEqual(["Terrace 5", way]);
});
it.each([
  ["Marta Vidal", "Marta · Marta Vidal"],
  ["Marta", "Marta · Marta"],
])("keeps a guest whose name is part of the staff member's: %s", async (name, way) => {
  expect(
    await foundRow({
      tableName: "Terrace 5",
      guestName: "Marta",
      methods: [],
      amount: "0.00",
      staff: { id: "staff-1", name },
    }),
  ).toEqual(["Terrace 5", way]);
});
it("labels a full invoice and shows its customer", async () => {
  const { el } = await mount(
    answering([transactionRow({ tableName: "Table 2", customerName: "Garcia Lopez SL" })]),
  );
  await ready(el);
  expect(words(row(el).querySelector("[data-place]"))).toBe("Table 2");
  expect(words(row(el).querySelector("[data-tag]"))).toBe("Full invoice");
  const tag = row(el).querySelector<HTMLElement & { tone?: string }>("[data-tag]")!;
  expect([tag.localName, tag.tone]).toEqual(["wt-lozenge", "neutral"]);
  expect(words(row(el).querySelector("[data-way]"))).toBe("Garcia Lopez SL");
});
it("keeps a refund row's identity, sign and the sale's number, under a Refund label", async () => {
  const refund = transactionRow({
    transactionId: "refund:refund-1",
    refundId: "refund-1",
    type: "refund",
    amount: "-13.75",
  });
  const { el } = await mount(answering([refund]));
  await ready(el);
  const drawn = row(el, "refund:refund-1");
  expect(drawn.querySelector("[data-kind] wt-icon")!.getAttribute("name")).toBe("undo");
  expect(words(drawn.querySelector("[data-tag]"))).toBe("Refund");
  const tag = drawn.querySelector<HTMLElement & { tone?: string }>("[data-tag]")!;
  expect([tag.localName, tag.tone]).toEqual(["wt-lozenge", "danger"]);
  expect(words(drawn.querySelector("[data-amount]"))).toBe("−\u2060€13.75");
  expect(words(drawn.querySelector("[data-number]"))).toBe("F/0012");
  const opened = vi.fn();
  el.addEventListener("find-transaction-open", opened);
  await userEvent.click(drawn);
  expect(opened.mock.calls[0]![0].detail.row).toEqual(refund);
  setLocale("es-ES");
  await el.updateComplete;
  expect(words(row(el, "refund:refund-1").querySelector("[data-amount]"))).toBe("−13,75 €");
});
it("names a refund given back outside Waitron", async () => {
  const { el } = await mount(
    answering([
      transactionRow({
        transactionId: "back",
        type: "refund",
        customerName: null,
        methods: [{ method: "outside_waitron", last4: null }],
        staff: { id: "staff-2", name: "Luis" },
      }),
    ]),
  );
  setLocale("en-GB");
  await ready(el);
  expect(words(row(el, "back").querySelector("[data-way] .detail"))).toBe("Outside Waitron · Luis");
});
it.each([
  ["en-GB", "Cash, card ··5502 · Luis", "Card ··4821, cash, voucher"],
  ["es-ES", "Efectivo, tarjeta ··5502 · Luis", "Tarjeta ··4821, efectivo, vale"],
] as const)(
  "in %s, writes a split payment's later ways of paying in lower case",
  async (language, cashFirst, cardFirst) => {
    const { el } = await mount(
      answering([
        transactionRow({
          transactionId: "split-1",
          type: "sale",
          customerName: null,
          methods: [
            { method: "cash", last4: null },
            { method: "card", last4: "5502" },
          ],
          staff: { id: "staff-2", name: "Luis" },
        }),
        transactionRow({
          transactionId: "split-2",
          type: "sale",
          customerName: null,
          methods: [
            { method: "card", last4: "4821" },
            { method: "cash", last4: null },
            { method: "voucher", last4: null },
          ],
          staff: null,
        }),
      ]),
    );
    setLocale(language);
    await ready(el);
    await el.updateComplete;
    expect(words(row(el, "split-1").querySelector("[data-way] .detail"))).toBe(cashFirst);
    expect(words(row(el, "split-2").querySelector("[data-way] .detail"))).toBe(cardFirst);
  },
);
it.each([
  ["en-GB", "Receipt correction", "Replacement receipt correction", "Invoice correction"],
  [
    "es-ES",
    "Corrección de ticket",
    "Corrección de ticket por sustitución",
    "Corrección de factura",
  ],
] as const)(
  "in %s, labels a corrective receipt %s, a replacement %s and a corrective invoice %s",
  async (language, correction, replacement, invoice) => {
    const { el } = await mount(
      answering([
        transactionRow({ transactionId: "c", type: "correction", amount: "-4.00" }),
        transactionRow({ transactionId: "r", type: "replacement" }),
        transactionRow({ transactionId: "f", type: "full-correction", amount: "-4.00" }),
      ]),
    );
    setLocale(language);
    await ready(el);
    await el.updateComplete;
    const tag = (id: string) => words(row(el, id).querySelector("[data-tag]"));
    expect([tag("c"), tag("r"), tag("f")]).toEqual([correction, replacement, invoice]);
  },
);
it.each([
  ["en-GB", "Replacement invoice correction", "Replacement receipt correction"],
  ["es-ES", "Corrección de factura por sustitución", "Corrección de ticket por sustitución"],
] as const)(
  "in %s, labels a full invoice's replacement %s and a receipt's replacement %s",
  async (language, invoice, receipt) => {
    const { el } = await mount(
      answering([
        transactionRow({ transactionId: "i", type: "full-replacement" }),
        transactionRow({ transactionId: "r", type: "replacement" }),
      ]),
    );
    setLocale(language);
    await ready(el);
    await el.updateComplete;
    const tag = (id: string) => words(row(el, id).querySelector("[data-tag]"));
    expect([tag("i"), tag("r")]).toEqual([invoice, receipt]);
  },
);
it.each([
  [100, "en-GB"],
  [100, "es-ES"],
  [130, "en-GB"],
  [130, "es-ES"],
] as const)(
  "at 320 px with text at %i percent in %s, draws every document kind's badge whole inside its row, paid or not, with any way-paid icon on its line",
  async (scale, language) => {
    const face = await loadPhoneFont();
    try {
      await pageAt(320, 844, scale);
      const kinds = [
        "full-invoice",
        "correction",
        "full-correction",
        "cancellation",
        "full-cancellation",
        "replacement",
        "full-replacement",
        "receipt-credit",
        "refund",
      ] as const;
      const ids = kinds.flatMap((type) => [type, `${type}-unpaid`]);
      const { el, host } = await mount(
        answering(
          kinds.flatMap((type) => [
            transactionRow({ transactionId: type, type }),
            transactionRow({ transactionId: `${type}-unpaid`, type, methods: [] }),
          ]),
        ),
      );
      host.style.setProperty("--wt-font-family", PHONE_FONT);
      setLocale(language);
      await ready(el);
      await el.updateComplete;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      for (const id of ids) {
        const sale = row(el, id);
        const badge = sale.querySelector<HTMLElement>("[data-tag]")!;
        const ground = badge.shadowRoot!.querySelector("span")!;
        const drawn = ground.getBoundingClientRect();
        const outer = badge.getBoundingClientRect();
        const line = sale.getBoundingClientRect();
        const name = `${id}: ${words(badge)} ${box(drawn)}`;
        expect(ground.scrollWidth, name).toBeLessThanOrEqual(ground.clientWidth);
        expect(ground.scrollHeight, name).toBeLessThanOrEqual(ground.clientHeight);
        for (const text of textRects(badge)) {
          expect(text.left, name).toBeGreaterThanOrEqual(drawn.left);
          expect(text.right, name).toBeLessThanOrEqual(drawn.right);
          expect(text.top, name).toBeGreaterThanOrEqual(drawn.top);
          expect(text.bottom, name).toBeLessThanOrEqual(drawn.bottom);
        }
        expect(drawn.right, name).toBeLessThanOrEqual(outer.right + 0.5);
        expect(outer.left, name).toBeGreaterThanOrEqual(line.left);
        expect(outer.right, name).toBeLessThanOrEqual(line.right);
        const icon = sale.querySelector("[data-kind] wt-icon")?.getBoundingClientRect();
        if (icon) {
          const middle = (icon.top + icon.bottom) / 2;
          expect(middle, `${name}, icon ${box(icon)}`).toBeGreaterThan(outer.top);
          expect(middle, `${name}, icon ${box(icon)}`).toBeLessThan(outer.bottom);
        }
      }
    } finally {
      document.fonts.delete(face);
      await resetPage();
    }
  },
);
it("at 320 px, sets a refund's arrow just before its Refund badge, with the way paid on the next line", async () => {
  const face = await loadPhoneFont();
  try {
    await pageAt(320, 844);
    const { el, host } = await mount(
      answering([
        transactionRow({
          transactionId: "refund:refund-1",
          refundId: "refund-1",
          type: "refund",
          amount: "-2.90",
          methods: [{ method: "cash", last4: null }],
          staff: { id: "staff-1", name: "Administrator" },
        }),
      ]),
    );
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    await ready(el);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const sale = row(el, "refund:refund-1");
    const arrow = sale.querySelector('wt-icon[name="undo"]')!.getBoundingClientRect();
    const badge = sale.querySelector("[data-tag]")!.getBoundingClientRect();
    const detail = sale.querySelector("[data-way] .detail")!;
    const shared = Math.min(arrow.bottom, badge.bottom) - Math.max(arrow.top, badge.top);
    expect(shared, `arrow ${box(arrow)}, badge ${box(badge)}`).toBeGreaterThan(0);
    expect(arrow.right, `arrow ${box(arrow)}, badge ${box(badge)}`).toBeLessThanOrEqual(badge.left);
    expect(words(detail)).toBe("Cash · Administrator");
    expect(detail.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      Math.max(arrow.bottom, badge.bottom),
    );
  } finally {
    document.fonts.delete(face);
    await resetPage();
  }
});
it("shows the customer, not Unpaid, on a full invoice's replacement, which takes no payment", async () => {
  const { el } = await mount(
    answering([
      transactionRow({
        transactionId: "i",
        type: "full-replacement",
        tableName: null,
        orderNumber: 1,
        zoneName: "Mostrador",
        customerName: "Acme SL",
        methods: [],
      }),
    ]),
  );
  await ready(el);
  await el.updateComplete;
  expect(words(row(el, "i").querySelector("[data-way] .detail"))).toBe("Acme SL");
});
it.each(["en-GB", "es-ES"] as const)(
  "in %s, shows no Unpaid on a replacement, which takes no payment, even when its customer is its place",
  async (language) => {
    const { el } = await mount(
      answering([
        transactionRow({
          transactionId: "full",
          type: "full-replacement",
          tableName: null,
          orderNumber: null,
          customerName: "Acme SL",
          methods: [],
          staff: null,
        }),
        transactionRow({
          transactionId: "receipt",
          type: "replacement",
          customerName: null,
          methods: [],
          staff: null,
        }),
      ]),
    );
    setLocale(language);
    await ready(el);
    await el.updateComplete;
    const unpaid = t("find_page.unpaid", language);
    for (const id of ["full", "receipt"])
      expect(words(row(el, id).querySelector("[data-way] .detail"))).not.toContain(unpaid);
    expect(words(row(el, "full").querySelector("[data-place]"))).toBe("Acme SL");
    expect(words(row(el, "full").querySelector("[data-way] .detail"))).toBe("");
    expect(words(row(el, "receipt").querySelector("[data-way] .detail"))).toBe("");
  },
);
it.each(["en-GB", "es-ES"] as const)(
  "in %s, shows no Unpaid on a correction, whose money back is on its own refund row",
  async (language) => {
    const { el } = await mount(
      answering([
        transactionRow({
          transactionId: "receipt",
          type: "correction",
          customerName: null,
          methods: [],
          staff: null,
          amount: "-4.00",
        }),
        transactionRow({
          transactionId: "invoice",
          type: "full-correction",
          customerName: "Acme SL",
          methods: [],
          staff: null,
          amount: "-4.00",
        }),
        transactionRow({
          transactionId: "placed",
          type: "full-correction",
          tableName: null,
          orderNumber: null,
          customerName: "Acme SL",
          methods: [],
          staff: null,
          amount: "-4.00",
        }),
      ]),
    );
    setLocale(language);
    await ready(el);
    await el.updateComplete;
    const detail = (id: string) => words(row(el, id).querySelector("[data-way] .detail"));
    expect(detail("receipt")).toBe("");
    expect(detail("invoice")).toBe("Acme SL");
    expect(detail("placed")).toBe("");
  },
);
it.each([
  ["en-GB", "Cancellation receipt", "Cancellation invoice"],
  ["es-ES", "Ticket de anulación", "Factura de anulación"],
] as const)(
  "in %s, labels a whole receipt's cancellation %s with no Unpaid, and a whole invoice's %s with its customer",
  async (language, receipt, invoice) => {
    const { el } = await mount(
      answering([
        transactionRow({
          transactionId: "receipt",
          type: "cancellation",
          customerName: null,
          methods: [],
          staff: null,
          amount: "-4.00",
        }),
        transactionRow({
          transactionId: "invoice",
          type: "full-cancellation",
          customerName: "Acme SL",
          methods: [],
          staff: null,
          amount: "-4.00",
        }),
      ]),
    );
    setLocale(language);
    await ready(el);
    await el.updateComplete;
    const tag = (id: string) => words(row(el, id).querySelector("[data-tag]"));
    const detail = (id: string) => words(row(el, id).querySelector("[data-way] .detail"));
    expect([tag("receipt"), tag("invoice")]).toEqual([receipt, invoice]);
    expect(detail("receipt")).toBe("");
    expect(detail("invoice")).toBe("Acme SL");
  },
);
it.each([
  ["en-GB", "Credit of a receipt"],
  ["es-ES", "Abono de un ticket"],
] as const)("in %s, labels a receipt's credit %s", async (language, credit) => {
  const { el } = await mount(
    answering([transactionRow({ transactionId: "k", type: "receipt-credit", amount: "-9.00" })]),
  );
  setLocale(language);
  await ready(el);
  await el.updateComplete;
  expect(words(row(el, "k").querySelector("[data-tag]"))).toBe(credit);
});
it.each(["en-GB", "es-ES"] as const)(
  "in %s, shows no payment on a receipt's credit, the receipt's card icon and the customer on its full invoice, and Unpaid on a positive sale but not a zero receipt or invoice",
  async (language) => {
    const { el } = await mount(
      answering([
        transactionRow({
          transactionId: "credit",
          type: "receipt-credit",
          customerName: null,
          methods: [],
          amount: "-9.00",
        }),
        transactionRow({
          transactionId: "invoice",
          type: "full-invoice",
          tableName: null,
          orderNumber: 1,
          zoneName: "Mostrador",
          customerName: "Acme SL",
          methods: [{ method: "card", last4: "4242" }],
          amount: "9.00",
        }),
        transactionRow({ transactionId: "unpaid", type: "sale", customerName: null, methods: [] }),
        transactionRow({ transactionId: "closing", type: "sale", amount: "0.00", methods: [] }),
        transactionRow({
          transactionId: "zeroInvoice",
          type: "full-invoice",
          tableName: "Alex Lee",
          customerName: "Alex Lee",
          amount: "0.00",
          methods: [],
        }),
      ]),
    );
    setLocale(language);
    await ready(el);
    await el.updateComplete;
    const detail = (id: string) => words(row(el, id).querySelector("[data-way] .detail"));
    expect(detail("credit")).toBe("Alex");
    expect(row(el, "invoice").querySelector("[data-kind] wt-icon")!.getAttribute("name")).toBe(
      "card",
    );
    expect(detail("invoice")).toBe("Acme SL");
    expect(detail("unpaid")).toBe(`${t("find_page.unpaid", language)} · Alex`);
    expect(detail("closing")).toBe("Alex");
    expect(detail("zeroInvoice")).toBe("Alex");
  },
);
it.each([
  ["en-GB", "Cancelled", "Cancelled", "Unpaid", "Cash"],
  ["es-ES", "Anulado", "Anulada", "Sin pagar", "Efectivo"],
  ["ca-ES", "Anul·lat", "Anul·lada", "Sense pagar", "Efectiu"],
  ["ca-ES-valencia", "Anul·lat", "Anul·lada", "Sense pagar", "Efectiu"],
  ["gl-ES", "Anulado", "Anulada", "Sen pagar", "Efectivo"],
  ["eu-ES", "Baliogabetuta", "Baliogabetuta", "Ordaindu gabe", null],
] as const)(
  "in %s, says %s on a receipt cancelled unpaid, %s on a full invoice, %s on one still unpaid, and how a paid one was paid",
  async (language, cancelled, invoice, unpaid, cash) => {
    const { el } = await mount(
      answering([
        transactionRow({ transactionId: "cancelled", type: "sale", methods: [], cancelled: true }),
        transactionRow({
          transactionId: "cancelZero",
          type: "sale",
          methods: [],
          amount: "0.00",
          cancelled: true,
        }),
        transactionRow({
          transactionId: "invoice",
          type: "full-invoice",
          customerName: null,
          methods: [],
          cancelled: true,
        }),
        transactionRow({ transactionId: "unpaid", type: "sale", methods: [] }),
        transactionRow({
          transactionId: "refunded",
          type: "sale",
          methods: [{ method: "cash", last4: null }],
          cancelled: true,
        }),
      ]),
    );
    setLocale(language);
    await ready(el);
    await el.updateComplete;
    const detail = (id: string) => words(row(el, id).querySelector("[data-way] .detail"));
    expect(detail("cancelled")).toBe(`${cancelled} · Alex`);
    expect(detail("cancelZero")).toBe(`${cancelled} · Alex`);
    expect(detail("invoice")).toBe(`${invoice} · Alex`);
    expect(detail("unpaid")).toBe(`${unpaid} · Alex`);
    expect(detail("refunded")).toBe(`${cash ?? t("find_page.cash", language)} · Alex`);
  },
);
it("sets the amount alone on a lifted background when the row matched by its amount", async () => {
  const source = answering([
    transactionRow({ transactionId: "amount", amountMatch: "amount", amount: "80.52" }),
    transactionRow({ transactionId: "payment", amountMatch: "payment", amount: "90.00" }),
  ]);
  const { el } = await mount(source);
  await ready(el);
  await type(el, "80.52");
  await vi.waitFor(() => expect(requests(source.fetcher)).toHaveLength(2));
  await ready(el);
  const highlight = row(el, "amount").querySelectorAll(".hl");
  expect(highlight).toHaveLength(1);
  expect(highlight[0]!.closest("[data-amount]")).not.toBeNull();
  expect(words(highlight[0]!)).toBe("€80.52");
  expect(row(el, "payment").querySelector(".hl")).toBeNull();
  const style = getComputedStyle(highlight[0]!);
  const probe = document.createElement("div");
  probe.style.background = "var(--wt-color-surface-lifted)";
  el.shadowRoot!.appendChild(probe);
  expect(style.backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
  probe.remove();
});
it.each([
  ["", [null], "Newest first"],
  ["Ana", [null, "amount"], "Newest first"],
  ["80.52", ["amount", null], "Matching the amount"],
] as const)("with %j typed, heads the rows %s", async (search, matches, heading) => {
  const { el, fetcher } = await mount(
    answering(
      matches.map((amountMatch, index) =>
        transactionRow({ transactionId: `sale-${index}`, amountMatch }),
      ),
    ),
  );
  await ready(el);
  if (search) {
    await type(el, search);
    await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(2));
    await ready(el);
  }
  expect(words(el.shadowRoot!.querySelector("[data-order-label]"))).toBe(heading);
});
it("says Best match first when a number typed puts an older sale above a newer one", async () => {
  const { el, fetcher } = await mount(
    answering([
      transactionRow({ transactionId: "yesterday", issuedAt: "2026-10-14T20:58:00.000Z" }),
      transactionRow({ transactionId: "today", issuedAt: "2026-10-15T07:42:00.000Z" }),
    ]),
  );
  await ready(el);
  await type(el, "1187");
  await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(2));
  await ready(el);
  expect(words(el.shadowRoot!.querySelector("[data-order-label]"))).toBe("Best match first");
});
const dateChip = (el: Screen) => words(daysMenu(el).querySelector('[slot="trigger"]'));
const anyDateWithWords = (more?: true) =>
  findBillApi(async (url) =>
    json(
      url.pathname.endsWith("options")
        ? billOptions
        : url.pathname === "/api/bills"
          ? listPage([])
          : url.searchParams.get("preset") === "unchosen"
            ? { ...listPage([transactionRow()], more ? 1001 : 1), dates: null, more }
            : { ...listPage([transactionRow()], 1), dates: resolvedDates },
    ),
  );
const presetsAsked = (fetcher: ReturnType<typeof findBillApi>["fetcher"]) =>
  requests(fetcher).map((url) => url.searchParams.get("preset"));

it("typing looks at any date, and clearing goes back to Today", async () => {
  const { el, fetcher } = await mount(anyDateWithWords());
  await ready(el);
  expect(dateChip(el)).toBe("Today");
  await type(el, "marta");
  await vi.waitFor(() => expect(dateChip(el)).toBe("Any date"));
  const checked = daysMenu(el).querySelectorAll<HTMLElement>('[data-choice][aria-checked="true"]');
  expect([...checked].map((choice) => choice.dataset.choice)).toEqual(["any"]);
  expect(topBar(el).subtitle).toBe("1 found");
  await type(el, "");
  await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(3));
  await ready(el);
  expect(dateChip(el)).toBe("Today");
  expect(topBar(el).subtitle).toBe("");
  expect(presetsAsked(fetcher)).toEqual(["today", "unchosen", "today"]);
});
it("the chip says Today while the box answers for Today only", async () => {
  const { el, fetcher } = await mount(answering([transactionRow()]));
  await ready(el);
  await type(el, "marta");
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe("1 found"));
  expect(presetsAsked(fetcher)).toEqual(["today", "unchosen"]);
  expect(dateChip(el)).toBe("Today");
});
it.each([
  ["yesterday", "Yesterday"],
  ["today", "Today"],
])("keeps a date somebody chose: %s", async (preset, chip) => {
  const { el, fetcher } = await mount(anyDateWithWords());
  await ready(el);
  await choose(el, preset);
  await ready(el);
  await type(el, "marta");
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe("1 found"));
  expect(presetsAsked(fetcher).at(-1)).toBe(preset);
  expect(presetsAsked(fetcher)).not.toContain("unchosen");
  expect(dateChip(el)).toBe(chip);
});
it("chooses Today over the any date that typed words brought", async () => {
  const { el, fetcher } = await mount(anyDateWithWords());
  await ready(el);
  await type(el, "marta");
  await vi.waitFor(() => expect(dateChip(el)).toBe("Any date"));
  await choose(el, "today");
  await vi.waitFor(() => expect(presetsAsked(fetcher)).toEqual(["today", "unchosen", "today"]));
  expect(dateChip(el)).toBe("Today");
});
it.each([
  ["en-GB", "1,000+ found"],
  ["es-ES", "1000+ encontradas"],
  ["ca-ES", "1.000+ resultats"],
])("says in %s that more were found than the box counts", async (language, count) => {
  const { el } = await mount(anyDateWithWords(true), language);
  await ready(el);
  await type(el, "terrace");
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe(count));
});
it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "widens the date column only when another day is listed, in %s",
  async (language) => {
    const face = await loadPhoneFont();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-15T21:30:00.000Z"));
    try {
      await pageAt(390, 844);
      const at = (transactionId: string, issuedAt: string, patch = {}) =>
        transactionRow({ transactionId, issuedAt, ...patch });
      const today = at("today", "2026-10-15T20:58:00.000Z");
      const tip = at("tip", "2026-10-01T12:00:00.000Z", { type: "tip", billNumber: 7 });
      const column = (el: Screen, id: string) =>
        row(el, id).querySelector("[data-time]")!.getBoundingClientRect().width;
      const first = await mount(answering([today, tip]), language);
      await ready(first.el);
      expect(column(first.el, "today")).toBe(48);
      const second = await mount(
        answering([
          today,
          at("yesterday", "2026-10-14T20:58:00.000Z"),
          at("year", "2025-11-28T20:58:00.000Z"),
        ]),
        language,
      );
      second.host.style.setProperty("--wt-font-family", PHONE_FONT);
      await ready(second.el);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      for (const id of ["today", "yesterday", "year"]) {
        expect(column(second.el, id)).toBe(88);
        const time = row(second.el, id).querySelector("[data-time]")!;
        expect(brokenWords(time), id).toEqual([]);
        // The Catalan month is written "de nov.", so only its year goes to a second line.
        expect(linesOf(time), id).toHaveLength(id === "year" && language.startsWith("ca") ? 2 : 1);
        for (const text of textRects(time)) expect(text.width, id).toBeLessThanOrEqual(88);
      }
      if (language.startsWith("ca"))
        expect(row(second.el, "year").getBoundingClientRect().height).toBe(
          row(second.el, "today").getBoundingClientRect().height,
        );
    } finally {
      document.fonts.delete(face);
      await resetPage();
    }
  },
);
it("hides the refunds under way and the owed bills while a search is typed", async () => {
  const { el } = await mount(
    findBillApi(
      async (url) =>
        json(
          url.pathname.endsWith("options")
            ? billOptions
            : url.pathname === "/api/bills"
              ? listPage([billRow({ partyId: "party-1" }), billRow({ workingOrderId: "c" })], 2)
              : { ...listPage([transactionRow()], 1), dates: resolvedDates },
        ),
      [openCorrection()],
    ),
  );
  await ready(el);
  const sections = () =>
    el.shadowRoot!.querySelectorAll("[data-corrections], [data-owed], [data-counter-orders]");
  await vi.waitFor(() => expect(sections()).toHaveLength(3));
  await type(el, "T3");
  await el.updateComplete;
  expect(sections()).toHaveLength(0);
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe("1 found"));
  await type(el, "");
  await el.updateComplete;
  expect(sections()).toHaveLength(3);
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe(""));
});
it("Show more appends the next page once, leaving out a sale it already shows", async () => {
  const first = Array.from({ length: 50 }, (_, index) =>
    transactionRow({ transactionId: `sale-${index + 1}` }),
  );
  const source = findBillApi(async (url) =>
    json(
      url.pathname.endsWith("options")
        ? billOptions
        : url.pathname === "/api/bills"
          ? listPage([])
          : {
              ...(url.searchParams.get("page") === "0"
                ? listPage(first, 52, 0)
                : listPage([first[49]!, transactionRow({ transactionId: "sale-51" })], 52, 1)),
              dates: resolvedDates,
            },
    ),
  );
  const { el, fetcher } = await mount(source);
  await ready(el);
  expect(shown(el)).toHaveLength(50);
  const more = el.shadowRoot!.querySelector<HTMLElement>("[data-list-more]")!;
  expect(words(more)).toBe("Show more");
  await userEvent.click(more);
  await vi.waitFor(() => expect(shown(el)).toHaveLength(51));
  expect(shown(el).map((b) => b.dataset.transaction)).toEqual([
    ...first.map((r) => r.transactionId),
    "sale-51",
  ]);
  expect(requests(fetcher).map((url) => url.searchParams.get("page"))).toEqual(["0", "1"]);
  expect(el.shadowRoot!.querySelector("[data-list-more]")).toBeNull();
});
it("leaves 16 px under Show more at the end of the scrolled list", async () => {
  try {
    await pageAt(390, 844);
    const { el, host } = await mount(answering([transactionRow()], 60));
    host.style.blockSize = "600px";
    await ready(el);
    const more = el.shadowRoot!.querySelector<HTMLElement>("[data-list-more]")!;
    const panel = el.shadowRoot!.querySelector("wt-full-screen-panel")!;
    const body = panel.shadowRoot!.querySelector<HTMLElement>(".body")!;
    const content = panel.shadowRoot!.querySelector<HTMLElement>(".content")!;
    body.scrollTop = body.scrollHeight;
    const end = Math.min(
      body.getBoundingClientRect().bottom,
      content.getBoundingClientRect().bottom,
    );
    const list = more.parentElement!.previousElementSibling!.getBoundingClientRect();
    const button = more.getBoundingClientRect();
    expect([button.left - list.left, button.top - list.bottom]).toEqual([16, 12]);
    expect(end - more.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(16);
  } finally {
    await resetPage();
  }
});
it("draws a line under every row of the Days sheet", async () => {
  const { el } = await mount();
  await ready(el);
  const menu = daysMenu(el);
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!);
  const rows = [...menu.querySelectorAll<HTMLElement>("[data-choice]")];
  expect(rows.length).toBeGreaterThan(1);
  expect(rows.map((row) => getComputedStyle(row).borderBottomWidth)).toEqual(rows.map(() => "1px"));
});
const pagedSale = (n: number) => transactionRow({ transactionId: `sale-${n}` });
/** Pages of two of six sales; page 1 repeats page 0's last sale, as an arrival between reads would. */
const pagedAnswer = (page: number) => ({
  rows:
    page === 0
      ? [pagedSale(1), pagedSale(2)]
      : page === 1
        ? [pagedSale(2), pagedSale(3)]
        : [pagedSale(4), pagedSale(5)],
  total: 6,
  page,
  pageSize: 2,
  dates: resolvedDates,
});
async function showMore(el: Screen, count: number) {
  const more = await vi.waitFor(() => {
    const found = el.shadowRoot!.querySelector<HTMLElement>("[data-list-more]");
    expect(found).not.toBeNull();
    expect(found!.hasAttribute("loading")).toBe(false);
    return found!;
  });
  await userEvent.click(more);
  await vi.waitFor(() => expect(shown(el)).toHaveLength(count));
}
it("a new visit after Show more reads every page shown again in turn, with the same search and days, without repeats", async () => {
  const source = findBillApi(async (url) =>
    json(
      url.pathname.endsWith("options")
        ? billOptions
        : url.pathname === "/api/bills"
          ? listPage([])
          : pagedAnswer(Number(url.searchParams.get("page"))),
    ),
  );
  const { el, fetcher } = await mount(source);
  await ready(el);
  await choose(el, "yesterday");
  await type(el, "fish");
  await vi.waitFor(() => expect(requests(fetcher).at(-1)!.searchParams.get("q")).toBe("fish"));
  await ready(el);
  await showMore(el, 3);
  await showMore(el, 5);
  const ids = ["sale-1", "sale-2", "sale-3", "sale-4", "sale-5"];
  expect(shown(el).map((b) => b.dataset.transaction)).toEqual(ids);
  expect(el.shadowRoot!.querySelector("[data-list-more]")).toBeNull();
  const before = requests(fetcher).length;
  const dates = requests(fetcher).at(-1)!.searchParams.get("preset");
  expect(dates).toBe("yesterday");
  el.active = false;
  await el.updateComplete;
  el.active = true;
  await el.updateComplete;
  await vi.waitFor(() => expect(requests(fetcher).length).toBe(before + 3));
  await new Promise((resolve) => setTimeout(resolve, 30));
  const again = requests(fetcher).slice(before);
  expect(again.map((url) => url.searchParams.get("page"))).toEqual(["0", "1", "2"]);
  for (const url of again) {
    expect(url.searchParams.get("q")).toBe("fish");
    expect(url.searchParams.get("preset")).toBe(dates);
  }
  await vi.waitFor(() => expect(shown(el).map((b) => b.dataset.transaction)).toEqual(ids));
  expect(el.shadowRoot!.querySelector("[data-list-more]")).toBeNull();
});
const lateRereadResults = ["success", "failure"] as const;
it.each(lateRereadResults)("a closed visit ignores a late %s", async (late) => {
  const pending: {
    page: number;
    resolve: (response: Response) => void;
    signal?: AbortSignal | null;
  }[] = [];
  let hold = false;
  const source = findBillApi(async (url, signal) => {
    if (url.pathname.endsWith("options")) return json(billOptions);
    if (url.pathname === "/api/bills") return json(listPage([]));
    const page = Number(url.searchParams.get("page"));
    if (!hold) return json(pagedAnswer(page));
    return new Promise((resolve) => pending.push({ page, resolve, signal }));
  });
  const { el, fetcher } = await mount(source);
  await ready(el);
  await showMore(el, 3);
  hold = true;
  el.active = false;
  await el.updateComplete;
  el.active = true;
  await el.updateComplete;
  await vi.waitFor(() => expect(pending).toHaveLength(1));
  pending[0]!.resolve(json(pagedAnswer(0)));
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  expect(pending[1]!.page).toBe(1);
  el.active = false;
  await el.updateComplete;
  expect(pending[1]!.signal!.aborted).toBe(true);
  pending[1]!.resolve(
    late === "success" ? json(pagedAnswer(1)) : json({ error: { code: "server.internal" } }, 500),
  );
  await new Promise((resolve) => setTimeout(resolve, 30));
  await el.updateComplete;
  expect(pending).toHaveLength(2);
  expect(shown(el)).toEqual([]);
  expect(el.shadowRoot!.querySelector("[data-list-error]")).toBeNull();
  hold = false;
  const before = requests(fetcher).length;
  el.active = true;
  await el.updateComplete;
  await vi.waitFor(() => expect(requests(fetcher).length).toBe(before + 2));
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(
    requests(fetcher)
      .slice(before)
      .map((url) => url.searchParams.get("page")),
  ).toEqual(["0", "1"]);
  await vi.waitFor(() =>
    expect(shown(el).map((b) => b.dataset.transaction)).toEqual(["sale-1", "sale-2", "sale-3"]),
  );
});
it.each([
  { failedPage: 0, pageName: "the first page", retained: [] },
  { failedPage: 1, pageName: "a later page", retained: ["sale-1", "sale-2"] },
])(
  "after a return fails on $pageName, keeps the earlier rows and retries that page",
  async ({ failedPage, retained }) => {
    let failRead = false;
    const { el, fetcher } = await mount(
      findBillApi(async (url) => {
        if (url.pathname.endsWith("options")) return json(billOptions);
        if (url.pathname === "/api/bills") return json(listPage([]));
        const page = Number(url.searchParams.get("page"));
        if (failRead && page === failedPage) throw new TypeError("Failed to fetch");
        return json(pagedAnswer(page));
      }),
    );
    const saleIds = () => shown(el).map((button) => button.dataset.transaction);
    await ready(el);
    await showMore(el, 3);

    el.active = false;
    await el.updateComplete;
    failRead = true;
    el.active = true;
    await el.updateComplete;

    const retry = await vi.waitFor(() => {
      const button = el.shadowRoot!.querySelector<HTMLElement>(
        "[data-list-error] [data-first-read-retry]",
      );
      expect(button).not.toBeNull();
      return button!;
    });
    expect(saleIds()).toEqual(retained);
    expect(words(el.shadowRoot!.querySelector('[data-list-error] [role="alert"]'))).toBe(
      "Can't reach the box.",
    );
    if (retained.length > 0) {
      const rows = el.shadowRoot!.querySelector<HTMLElement>("[data-transactions]")!;
      const panel = el.shadowRoot!.querySelector<HTMLElement>(
        "[data-list-error] [data-first-read-failed]",
      )!;
      const bounds = rows.getBoundingClientRect();
      const overlay = panel.getBoundingClientRect();
      expect([overlay.top, overlay.left, overlay.right]).toEqual([
        bounds.top,
        bounds.left,
        bounds.right,
      ]);
      expect(Number(getComputedStyle(rows).opacity)).toBeLessThan(1);
    }

    failRead = false;
    const before = requests(fetcher).length;
    await userEvent.click(retry);
    const recovered = failedPage === 0 ? ["sale-1", "sale-2"] : ["sale-1", "sale-2", "sale-3"];
    await expect
      .poll(() => (failedPage === 0 ? saleIds().slice(0, recovered.length) : saleIds()))
      .toEqual(recovered);
    expect(requests(fetcher)[before]?.searchParams.get("page")).toBe(String(failedPage));
    expect(el.shadowRoot!.querySelector("[data-list-error]")).toBeNull();
  },
);
const fiftyOne = Array.from({ length: 51 }, (_, index) => pagedSale(index + 1));
/** Fifty-one sales over two pages; `page1` answers the second page, when given. */
const fiftyOneSource = (page1?: () => Promise<Response>) =>
  findBillApi(async (url) => {
    if (url.pathname.endsWith("options")) return json(billOptions);
    if (url.pathname === "/api/bills") return json(listPage([]));
    if (url.searchParams.get("page") === "0")
      return json({ ...listPage(fiftyOne.slice(0, 50), 51, 0), dates: resolvedDates });
    return page1 ? page1() : json({ ...listPage(fiftyOne.slice(50), 51, 1), dates: resolvedDates });
  });
const scrollerOf = (el: Screen) =>
  el
    .shadowRoot!.querySelector("wt-full-screen-panel")!
    .shadowRoot!.querySelector<HTMLElement>(".body")!;
it("keeps Try again in view when Show more fails at the end of a long list", async () => {
  try {
    await pageAt(390, 844);
    let fail = true;
    const source = fiftyOneSource(async () => {
      if (fail) throw new TypeError("Failed to fetch");
      return json({ ...listPage(fiftyOne.slice(50), 51, 1), dates: resolvedDates });
    });
    const { el, host } = await mount(source);
    host.style.blockSize = "600px";
    await ready(el);
    const scroller = scrollerOf(el);
    const more = el.shadowRoot!.querySelector<HTMLElement>("[data-list-more]")!;
    more.scrollIntoView({ block: "end" });
    expect(scroller.scrollTop).toBeGreaterThan(1000);
    await userEvent.click(more);
    const retry = await vi.waitFor(() => {
      const button = el.shadowRoot!.querySelector<HTMLElement>(
        "[data-list-error] [data-first-read-retry]",
      );
      expect(button).not.toBeNull();
      return button!;
    });
    const area = scroller.getBoundingClientRect();
    const button = retry.getBoundingClientRect();
    expect(button.top).toBeGreaterThanOrEqual(area.top);
    expect(button.bottom).toBeLessThanOrEqual(area.bottom);
    expect(shown(el)).toHaveLength(50);
    fail = false;
    await userEvent.click(retry);
    await vi.waitFor(() => expect(shown(el)).toHaveLength(51));
  } finally {
    await resetPage();
  }
});

/** Where row `id` sits in the scroll area, and whether all of it is in view. */
function placed(el: Screen, id: string) {
  const scroller = scrollerOf(el);
  const view = scroller.getBoundingClientRect();
  const drawn = row(el, id).getBoundingClientRect();
  return {
    inView: drawn.top >= view.top && drawn.bottom <= view.bottom,
    seen: `scrollTop ${scroller.scrollTop}, view ${view.top}–${view.bottom}, row ${drawn.top}–${drawn.bottom}`,
  };
}
/** Shows all 51 sales in a 600 px screen and opens the last, scrolled into view to be tapped. */
async function openLastOfFiftyOne(source: ReturnType<typeof findBillApi>) {
  const mounted = await mount(source);
  mounted.host.style.blockSize = "600px";
  await ready(mounted.el);
  await showMore(mounted.el, 51);
  row(mounted.el, "sale-51").scrollIntoView({ block: "center" });
  expect(scrollerOf(mounted.el).scrollTop).toBeGreaterThan(1000);
  await userEvent.click(row(mounted.el, "sale-51"));
  return mounted;
}
async function leaveAndReturn(el: Screen, host: HTMLElement) {
  el.active = false;
  host.hidden = true;
  await el.updateComplete;
  el.active = true;
  host.hidden = false;
  await el.updateComplete;
}
it("keeps a search's count while Show more waits and after Show more fails", async () => {
  let release!: (response: Response) => void;
  const source = fiftyOneSource(() => new Promise<Response>((resolve) => (release = resolve)));
  const { el } = await mount(source);
  await type(el, "fish");
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe("51 found"));
  await userEvent.click(
    await vi.waitFor(() => el.shadowRoot!.querySelector<HTMLElement>("[data-list-more]")!),
  );
  await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  await el.updateComplete;
  expect(topBar(el).subtitle).toBe("51 found");
  release(json({ error: { code: "server.internal" } }, 500));
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-list-error]")).not.toBeNull());
  expect(words(el.shadowRoot!.querySelector("[data-list-error] [role='alert']"))).toBe(
    "More results could not be loaded.",
  );
  expect(shown(el)).toHaveLength(50);
  expect(topBar(el).subtitle).toBe("51 found");
});
it("a return from a sale opened after Show more brings that sale back into view, focused", async () => {
  const { el, host } = await openLastOfFiftyOne(fiftyOneSource());
  await leaveAndReturn(el, host);
  await vi.waitFor(() => expect(shown(el)).toHaveLength(51));
  await vi.waitFor(() => {
    const { inView, seen } = placed(el, "sale-51");
    expect(inView, seen).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(row(el, "sale-51"));
  });
});
it("readAgain keeps the rows, count, search and place in the list until every page shown has answered", async () => {
  const newest = transactionRow({ transactionId: "sale-new" });
  const held: (() => void)[] = [];
  let again = false;
  const source = findBillApi(async (url) => {
    if (url.pathname.endsWith("options")) return json(billOptions);
    if (url.pathname === "/api/bills") return json(listPage([]));
    const page = Number(url.searchParams.get("page"));
    const sales = again ? [newest, ...fiftyOne] : fiftyOne;
    if (again) await new Promise<void>((done) => held.push(done));
    const rows = sales.slice(page * 50, (page + 1) * 50);
    return json({ ...listPage(rows, sales.length, page), dates: resolvedDates });
  });
  const { el, host, fetcher } = await mount(source);
  host.style.blockSize = "600px";
  await type(el, "fish");
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe("51 found"));
  await showMore(el, 51);
  await userEvent.click(row(el, "sale-51"));
  row(el, "sale-20").scrollIntoView({ block: "start" });
  const scrolled = scrollerOf(el).scrollTop;
  expect(scrolled).toBeGreaterThan(500);
  const kept = () => {
    expect(shown(el)).toHaveLength(51);
    expect(topBar(el).subtitle).toBe("51 found");
    expect(scrollerOf(el).scrollTop).toBe(scrolled);
  };
  const before = requests(fetcher).length;
  again = true;

  el.readAgain();

  for (const page of [0, 1]) {
    await vi.waitFor(() => expect(held).toHaveLength(page + 1));
    await el.updateComplete;
    kept();
    held[page]!();
  }
  await vi.waitFor(() => expect(shown(el)).toHaveLength(52));
  expect(shown(el)[0]!.dataset.transaction).toBe("sale-new");
  expect(topBar(el).subtitle).toBe("52 found");
  await el.updateComplete;
  expect(placed(el, "sale-51").inView).toBe(false);
  expect(
    requests(fetcher)
      .slice(before)
      .map((url) => [url.searchParams.get("q"), url.searchParams.get("page")]),
  ).toEqual([
    ["fish", "0"],
    ["fish", "1"],
  ]);
});
it.each([
  { failedPage: 0, pageName: "the first page", retained: [], subtitle: "" },
  {
    failedPage: 1,
    rejected: true,
    pageName: "a rejected page",
    retained: ["sale-1", "sale-2"],
    subtitle: "6 found",
  },
  { failedPage: 1, pageName: "a later page", retained: ["sale-1", "sale-2"], subtitle: "6 found" },
])(
  "readAgain failing on $pageName shows only what it read, with Try again",
  async ({ failedPage, retained, subtitle, rejected = false }) => {
    let again = false;
    const { el } = await mount(
      findBillApi(async (url) => {
        if (url.pathname.endsWith("options")) return json(billOptions);
        if (url.pathname === "/api/bills") return json(listPage([]));
        const page = Number(url.searchParams.get("page"));
        if (again && page === failedPage && rejected)
          return json({ error: { code: "server.internal" } }, 500);
        if (again && page === failedPage) throw new TypeError("Failed to fetch");
        return json(pagedAnswer(page));
      }),
    );
    await type(el, "fish");
    await vi.waitFor(() => expect(topBar(el).subtitle).toBe("6 found"));
    await showMore(el, 3);
    again = true;

    el.readAgain();

    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector("[data-list-error] [data-first-read-retry]"),
      ).not.toBeNull(),
    );
    if (rejected)
      expect(words(el.shadowRoot!.querySelector("[data-list-error] [role='alert']"))).toBe(
        "More results could not be loaded.",
      );
    expect(shown(el).map((button) => button.dataset.transaction)).toEqual(retained);
    expect(topBar(el).subtitle).toBe(subtitle);
  },
);
it("shows shared shapes while waiting for the search options", async () => {
  const options = deferred<Response>();
  const { el } = await mount(
    findBillApi(async (url) => {
      if (url.pathname.endsWith("options")) return options.promise;
      if (url.pathname === "/api/bills") return json(listPage([]));
      return json(pagedAnswer(0));
    }),
  );
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector("[data-test=options-loading] wt-placeholder"),
    ).not.toBeNull(),
  );
  options.resolve(json(billOptions));
  await ready(el);
  expect(el.shadowRoot!.querySelector("[data-test=options-loading]")).toBeNull();
});

it("readAgain with no rows shown says the list is loading, not that it is empty", async () => {
  let release!: (response: Response) => void;
  let fail = true;
  const { el } = await mount(
    findBillApi(async (url) => {
      if (url.pathname.endsWith("options")) return json(billOptions);
      if (url.pathname === "/api/bills") return json(listPage([]));
      if (fail) throw new TypeError("Failed to fetch");
      return new Promise<Response>((done) => (release = done));
    }),
  );
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-list-error]")).not.toBeNull());
  fail = false;

  el.readAgain();

  await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-list-empty]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-list-loading]")).not.toBeNull();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-list-loading] wt-placeholder")).not.toBeNull(),
  );
  release(json(pagedAnswer(0)));
  await ready(el);
});
/** Six sales in pages of two, headed by a new sale once `fresh`; while `hold`, each read waits for
 * its release; the page `fail` names is refused. */
function heldPages() {
  const box = { fresh: false, hold: false, fail: null as number | null };
  const held: { page: string; release: () => void }[] = [];
  const source = findBillApi(async (url) => {
    if (url.pathname.endsWith("options")) return json(billOptions);
    if (url.pathname === "/api/bills") return json(listPage([]));
    const page = Number(url.searchParams.get("page"));
    if (box.hold) await new Promise<void>((release) => held.push({ page: `${page}`, release }));
    if (page === box.fail) throw new TypeError("Failed to fetch");
    const sales = [...(box.fresh ? [0] : []), 1, 2, 3, 4, 5, 6].map(pagedSale);
    const rows = sales.slice(page * 2, page * 2 + 2);
    return json({ rows, total: sales.length, page, pageSize: 2, dates: resolvedDates });
  });
  return { ...source, box, held };
}
const shownIds = (el: Screen) => shown(el).map((button) => button.dataset.transaction);
const pagesAsked = (fetcher: ReturnType<typeof findBillApi>["fetcher"], from: number) =>
  requests(fetcher)
    .slice(from)
    .map((url) => url.searchParams.get("page"));
/** Three pages of one sale, from every date for `any`, or for `unchosen` while `ready`. */
function rangedPages(ready: boolean) {
  const box = { ready };
  const source = findBillApi(async (url) => {
    if (url.pathname.endsWith("options")) return json(billOptions);
    if (url.pathname === "/api/bills") return json(listPage([]));
    const page = Number(url.searchParams.get("page"));
    const preset = url.searchParams.get("preset");
    const any = preset === "any" || (preset === "unchosen" && box.ready);
    const rows = [transactionRow({ transactionId: `${any ? "any" : "today"}-${page}` })];
    return json({ rows, total: 3, page, pageSize: 1, dates: any ? null : resolvedDates });
  });
  return { ...source, box };
}
async function searchRanged(el: Screen, fetcher: ReturnType<typeof findBillApi>["fetcher"]) {
  await ready(el);
  await type(el, "marta");
  await vi.waitFor(() => expect(presetsAsked(fetcher)).toEqual(["today", "unchosen"]));
  await ready(el);
}
it.each([
  ["today", "Today", false],
  ["any", "Any date", true],
])("Show more keeps to the dates the first page covered: %s", async (range, chip, searchReady) => {
  const { box, ...source } = rangedPages(searchReady);
  const { el, fetcher } = await mount(source);
  await searchRanged(el, fetcher);
  box.ready = !searchReady;
  await showMore(el, 2);
  await showMore(el, 3);
  expect(presetsAsked(fetcher)).toEqual(["today", "unchosen", range, range]);
  expect(shownIds(el)).toEqual([`${range}-0`, `${range}-1`, `${range}-2`]);
  expect(dateChip(el)).toBe(chip);
});
it("readAgain reads later pages over the dates its own first page covered", async () => {
  const { box, ...source } = rangedPages(false);
  const { el, fetcher } = await mount(source);
  await searchRanged(el, fetcher);
  await showMore(el, 2);
  box.ready = true;
  el.readAgain();
  await vi.waitFor(() => expect(shownIds(el)).toEqual(["any-0", "any-1"]));
  expect(presetsAsked(fetcher).slice(-2)).toEqual(["unchosen", "any"]);
  expect(dateChip(el)).toBe("Any date");
});
it("readAgain while Show more is reading a page reads that page again too", async () => {
  const { box, held, ...source } = heldPages();
  const { el, fetcher } = await mount(source);
  await type(el, "fish");
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe("6 found"));
  await showMore(el, 4);
  const before = requests(fetcher).length;
  box.hold = true;
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-list-more]")!);
  await vi.waitFor(() => expect(held).toHaveLength(1));
  box.fresh = true;
  box.hold = false;

  el.readAgain();
  held[0]!.release();

  await vi.waitFor(() =>
    expect(shownIds(el)).toEqual(["sale-0", "sale-1", "sale-2", "sale-3", "sale-4", "sale-5"]),
  );
  expect(topBar(el).subtitle).toBe("7 found");
  expect(pagesAsked(fetcher, before)).toEqual(["2", "0", "1", "2"]);
});
it("Show more pressed while readAgain is reading adds its page only once every refreshed page has answered", async () => {
  const { box, held, ...source } = heldPages();
  const { el, fetcher } = await mount(source);
  await type(el, "fish");
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe("6 found"));
  await showMore(el, 4);
  const before = requests(fetcher).length;
  box.fresh = true;
  box.hold = true;
  el.readAgain();
  await vi.waitFor(() => expect(held).toHaveLength(1));
  const more = el.shadowRoot!.querySelector<HTMLElement>("[data-list-more]")!;

  await userEvent.click(more);

  await vi.waitFor(() => expect(more.hasAttribute("loading")).toBe(true));
  for (const asked of [["0"], ["0", "1"], ["0", "1", "2"]]) {
    await vi.waitFor(() => expect(held.map((read) => read.page)).toEqual(asked));
    expect(shownIds(el)).toEqual(["sale-1", "sale-2", "sale-3", "sale-4"]);
    held.at(-1)!.release();
  }
  await vi.waitFor(() =>
    expect(shownIds(el)).toEqual(["sale-0", "sale-1", "sale-2", "sale-3", "sale-4", "sale-5"]),
  );
  expect(topBar(el).subtitle).toBe("7 found");
  expect(pagesAsked(fetcher, before)).toEqual(["0", "1", "2"]);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-list-more]")!.hasAttribute("loading")).toBe(false),
  );
});
async function failRereadOnSecondPage(el: Screen, box: ReturnType<typeof heldPages>["box"]) {
  await type(el, "fish");
  await vi.waitFor(() => expect(topBar(el).subtitle).toBe("6 found"));
  await showMore(el, 4);
  await showMore(el, 6);
  box.fail = 1;
  el.readAgain();
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector("[data-list-error] [data-first-read-retry]"),
    ).not.toBeNull(),
  );
  expect(shownIds(el)).toEqual(["sale-1", "sale-2"]);
  box.fail = null;
}
const allSix = ["sale-1", "sale-2", "sale-3", "sale-4", "sale-5", "sale-6"];
it("Try again after readAgain failed part-way through the sales reads every page it had left", async () => {
  const { box, ...source } = heldPages();
  const { el, fetcher } = await mount(source);
  await failRereadOnSecondPage(el, box);
  const before = requests(fetcher).length;

  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLElement>("[data-list-error] [data-first-read-retry]")!,
  );

  await vi.waitFor(() => expect(shownIds(el)).toEqual(allSix));
  expect(el.shadowRoot!.querySelector("[data-list-more], [data-list-error]")).toBeNull();
  expect(pagesAsked(fetcher, before)).toEqual(["1", "2"]);
});
it("readAgain while a part-way failure of the sales shows reads every page the failed read had left", async () => {
  const { box, ...source } = heldPages();
  const { el, fetcher } = await mount(source);
  await failRereadOnSecondPage(el, box);
  const before = requests(fetcher).length;

  el.readAgain();

  await vi.waitFor(() => expect(shownIds(el)).toEqual(allSix));
  expect(el.shadowRoot!.querySelector("[data-list-more], [data-list-error]")).toBeNull();
  expect(pagesAsked(fetcher, before)).toEqual(["0", "1", "2"]);
});
it("returning from a sale missing from the refreshed results shows the list without an error", async () => {
  let returning = false;
  const source = fiftyOneSource(async () =>
    json({
      ...listPage(returning ? [] : fiftyOne.slice(50), returning ? 50 : 51, 1),
      dates: resolvedDates,
    }),
  );
  const { el, host } = await openLastOfFiftyOne(source);
  const rejections: unknown[] = [];
  const onRejection = (event: PromiseRejectionEvent) => {
    rejections.push(event.reason);
    event.preventDefault();
  };
  window.addEventListener("unhandledrejection", onRejection);
  try {
    returning = true;
    await leaveAndReturn(el, host);
    await expect.poll(() => shown(el).at(-1)?.dataset.transaction).toBe("sale-50");
    expect(shown(el)).toHaveLength(50);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(rejections).toEqual([]);
  } finally {
    window.removeEventListener("unhandledrejection", onRejection);
  }
});
it("a return that finds staff already in the search field brings the sale into view and leaves focus there", async () => {
  let holding = false;
  let release!: () => void;
  const source = fiftyOneSource(async () => {
    const answer = json({ ...listPage(fiftyOne.slice(50), 51, 1), dates: resolvedDates });
    if (!holding) return answer;
    await new Promise<void>((resolve) => (release = resolve));
    return answer;
  });
  const { el, host } = await openLastOfFiftyOne(source);
  holding = true;
  await leaveAndReturn(el, host);
  await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  const input = searchField(el).shadowRoot!.querySelector("input")!;
  input.focus();
  expect(searchField(el).shadowRoot!.activeElement).toBe(input);
  release();
  await vi.waitFor(() => expect(shown(el)).toHaveLength(51));
  await vi.waitFor(() => {
    const { inView, seen } = placed(el, "sale-51");
    expect(inView, seen).toBe(true);
  });
  expect(el.shadowRoot!.activeElement).toBe(searchField(el));
  expect(searchField(el).shadowRoot!.activeElement).toBe(input);
});
it.each(["a new search", "a new API context"])(
  "a sale opened before %s is not brought back on a later return",
  async (afresh) => {
    const source = fiftyOneSource();
    const { el, host } = await openLastOfFiftyOne(source);
    const before = requests(source.fetcher).length;
    if (afresh === "a new search") await type(el, "fish");
    else el.api = fiftyOneSource().api;
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-list-more]")).not.toBeNull());
    if (afresh === "a new search")
      expect(requests(source.fetcher).at(-1)!.searchParams.get("q")).toBe("fish");
    else expect(requests(source.fetcher)).toHaveLength(before);
    await showMore(el, 51);
    scrollerOf(el).scrollTop = 0;
    await leaveAndReturn(el, host);
    await vi.waitFor(() => {
      expect(shown(el)).toHaveLength(51);
      expect(el.shadowRoot!.querySelector("[data-list-loading]")).toBeNull();
    });
    await el.updateComplete;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(scrollerOf(el).scrollTop).toBe(0);
    expect(el.shadowRoot!.activeElement).toBeNull();
  },
);
it.each([
  ["staff", "staffId", "staff-2", ["Any staff", "Former worker"], "Former worker"],
  [
    "kind",
    "type",
    "corrective",
    ["Any kind", "Sale", "Full invoice", "Correction or credit", "Refund", "Overpaid"],
    "Correction or credit",
  ],
])(
  "the %s chip's choice reads the list again once with it",
  async (chip, param, choice, labels, shownAs) => {
    const { el, fetcher } = await mount();
    await ready(el);
    expect(words(sheetOf(el, chip)!.querySelector('[slot="trigger"]'))).toBe(labels[0]);
    const rows = [...(await openSheet(el, chip)).querySelectorAll("[data-choice]")];
    expect(rows.map(rowLabel)).toEqual(labels);
    expect(rows.map((r) => r.getAttribute("aria-checked"))).toEqual(
      labels.map((_, index) => String(index === 0)),
    );
    await userEvent.click(rows.find((r) => r.getAttribute("data-choice") === choice)!);
    await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(2));
    await ready(el);
    expect(Object.fromEntries(requests(fetcher)[1]!.searchParams)).toEqual({
      q: "",
      page: "0",
      preset: "today",
      [param]: choice,
    });
    expect(words(sheetOf(el, chip)!.querySelector('[slot="trigger"]'))).toBe(shownAs);
    await pick(el, chip, choice);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(requests(fetcher)).toHaveLength(2);
    await pick(el, chip, "any");
    await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(3));
    expect(requests(fetcher)[2]!.searchParams.has(param)).toBe(false);
  },
);
it.each([
  ["no longer lists", [{ id: "staff-3", name: "New starter" }], null, "Any staff"],
  ["still lists", billOptions.transactionStaff, "staff-2", "Former worker"],
] as const)(
  "a new API context that %s the chosen staff member reads with the staff its chip shows",
  async (_, staff, staffId, chip) => {
    const { el, fetcher } = await mount();
    await ready(el);
    await pick(el, "staff", "staff-2");
    await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(2));
    expect(requests(fetcher)[1]!.searchParams.get("staffId")).toBe("staff-2");
    await ready(el);
    const next = findBillApi(async (url) =>
      json(
        url.pathname.endsWith("options")
          ? { ...billOptions, transactionStaff: staff }
          : url.pathname === "/api/bills"
            ? listPage([])
            : { ...listPage([transactionRow()]), dates: resolvedDates },
      ),
    );
    el.api = next.api;
    await vi.waitFor(() => expect(requests(next.fetcher)).toHaveLength(1));
    expect(requests(next.fetcher)[0]!.searchParams.get("staffId")).toBe(staffId);
    await ready(el);
    const sheet = sheetOf(el, "staff")!;
    await sheet.updateComplete;
    expect(words(sheet.querySelector('[slot="trigger"]'))).toBe(chip);
    expect(sheet.shadowRoot!.querySelector('[part="trigger"]')!.getAttribute("aria-label")).toBe(
      `${chip}, choose the staff`,
    );
  },
);
it("offers no Show more when every sale is shown, and says when nothing matches", async () => {
  const { el } = await mount(answering([transactionRow()], 1));
  await ready(el);
  expect(el.shadowRoot!.querySelector("[data-list-more]")).toBeNull();
  const empty = await mount(answering([], 0));
  await vi.waitFor(() =>
    expect(words(empty.el.shadowRoot!.querySelector("[data-list-empty]"))).toBe("No results"),
  );
  expect(
    empty.el.shadowRoot!.querySelector("[data-list-empty] .empty-read-message[role=status]"),
  ).not.toBeNull();
});

const noPlace = { tableName: null, orderNumber: null, zoneName: null, customerName: null };
const openCorrection = (patch: Record<string, unknown> = {}) => ({
  id: "correction-1",
  saleId: "sale-1",
  state: "open",
  gross: "6.05",
  moneyBack: "2.00",
  pending: "0.00",
  left: "4.05",
  reason: "Overcharged",
  openedAt: "2026-10-15T12:00:00Z",
  correctiveSaleId: null,
  legs: [],
  invoiceNumber: "T/0012",
  ...noPlace,
  ...patch,
});

it("lists the refunds under way in a lifted strip whose sheet opens the one chosen", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
  const correction = {
    id: "correction-1",
    saleId: "sale-1",
    state: "open",
    gross: "6.05",
    moneyBack: "2.00",
    pending: "0.00",
    left: "4.05",
    reason: "Overcharged",
    openedAt: "2026-10-15T12:00:00Z",
    correctiveSaleId: null,
    legs: [],
    invoiceNumber: "T/0012",
  };
  const waiting = openCorrection({ id: "correction-2", invoiceNumber: "T/0013", pending: "15.00" });
  const { el, fetcher } = await mount(findBillApi(undefined, [waiting, correction]));
  await ready(el);
  const strip = await vi.waitFor(() => {
    const found = sheetOf(el, "refunds-strip");
    expect(found).not.toBeNull();
    return found!;
  });
  expect(words(strip.querySelector("[data-strip-title]"))).toBe("2 refunds under way");
  expect(words(strip.querySelector("[data-strip-detail]"))).toBe(
    "T/0013 · €15.00 waiting for the card company",
  );
  const chevron = strip.querySelector('[slot="trigger"] wt-icon')!;
  expect([chevron.getAttribute("name"), chevron.getAttribute("size")]).toEqual([
    "chevron-right",
    "lg",
  ]);
  expect(strip.getAttribute("sheet-heading")).toBe("Refunds under way");
  await strip.updateComplete;
  expect(strip.shadowRoot!.querySelector('[part="trigger"]')!.getAttribute("aria-label")).toBe(
    "2 refunds under way, T/0013 · €15.00 waiting for the card company, open the list",
  );
  expect(requests(fetcher, "/api/invoice-corrections")).toHaveLength(1);
  await openSheet(el, "refunds-strip");
  const button = el.shadowRoot!.querySelector<HTMLElement>('[data-correction="correction-1"]')!;
  expect(menuRow(button)).toEqual({
    label: "T/0012 · 15 Oct 14:00 · Overcharged · Left to refund",
    value: "€4.05",
    chevron: true,
  });
  expect(menuRow(el.shadowRoot!.querySelector('[data-correction="correction-2"]')!)).toEqual({
    label: "T/0013 · 15 Oct 14:00 · Overcharged · Waiting for the card company",
    value: "€15.00",
    chevron: true,
  });
  const opened = vi.fn();
  el.addEventListener("find-refund-open", opened);
  await userEvent.click(button);
  expect(opened.mock.calls[0]![0].detail).toEqual({ saleId: "sale-1" });
  expect(menuOpen(strip)).toBe(false);
});

const waitingRefund = (patch: Record<string, unknown> = {}) => ({
  id: "refund-1",
  saleId: "sale-20",
  tenderId: "tender-20",
  state: "pending",
  appliedAmount: "10.00",
  tipAmount: "1.50",
  createdAt: "2026-10-16T08:30:00Z",
  completedAt: null,
  invoiceNumber: "T/0020",
  ...noPlace,
  ...patch,
});

it("counts card refunds still waiting beside the corrections, and a refund's row opens its sale", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
  const { el } = await mount(findBillApi(undefined, [openCorrection()], [waitingRefund()]));
  await ready(el);
  const strip = await vi.waitFor(() => {
    const found = sheetOf(el, "refunds-strip");
    expect(found).not.toBeNull();
    return found!;
  });
  expect(words(strip.querySelector("[data-strip-title]"))).toBe("2 refunds under way");
  await openSheet(el, "refunds-strip");
  const row = el.shadowRoot!.querySelector<HTMLElement>('[data-refund="refund-1"]')!;
  expect(menuRow(row)).toEqual({
    label: "T/0020 · 16 Oct 10:30 · Waiting for the card company",
    value: "€11.50",
    chevron: true,
  });
  const opened = vi.fn();
  el.addEventListener("find-refund-open", opened);
  await userEvent.click(row);
  expect(opened.mock.calls[0]![0].detail).toEqual({ saleId: "sale-20" });
});

it("says one card refund waits, in Spanish too, when no correction is under way", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
  const { el } = await mount(findBillApi(undefined, [], [waitingRefund()]));
  await ready(el);
  const strip = await vi.waitFor(() => {
    const found = sheetOf(el, "refunds-strip");
    expect(found).not.toBeNull();
    return found!;
  });
  expect(words(strip.querySelector("[data-strip-title]"))).toBe("1 refund under way");
  expect(words(strip.querySelector("[data-strip-detail]"))).toBe(
    "T/0020 · €11.50 waiting for the card company",
  );
  setLocale("es-ES");
  await el.updateComplete;
  await openSheet(el, "refunds-strip");
  expect(menuRow(el.shadowRoot!.querySelector('[data-refund="refund-1"]')!)).toEqual({
    label: "T/0020 · 16 oct 10:30 · Pendiente de la tarjeta",
    value: "11,50\u00a0€",
    chevron: true,
  });
});

it("lists corrections and waiting card refunds as one list, oldest first, the strip naming the first", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
  const today = openCorrection({
    pending: "15.00",
    openedAt: "2026-10-20T09:00:00Z",
    tableName: "Table 9",
  });
  const yesterdays = waitingRefund({
    id: "refund-yesterday",
    createdAt: "2026-10-19T20:30:00Z",
    orderNumber: 44,
    zoneName: "Bar",
  });
  const later = waitingRefund({ id: "refund-later", createdAt: "2026-10-20T10:30:00Z" });
  const { el } = await mount(findBillApi(undefined, [today], [yesterdays, later]));
  await ready(el);
  const strip = await vi.waitFor(() => {
    const found = sheetOf(el, "refunds-strip");
    expect(found).not.toBeNull();
    return found!;
  });
  expect(words(strip.querySelector("[data-strip-detail]"))).toBe(
    "Bar · No. 44 · €11.50 waiting for the card company",
  );
  await openSheet(el, "refunds-strip");
  const order = [...strip.querySelectorAll<HTMLElement>("[data-row-choice]")].map(
    (row) => row.dataset.refund ?? row.dataset.correction,
  );
  expect(order).toEqual(["refund-yesterday", "correction-1", "refund-later"]);
});

it.each([
  [
    "a table",
    { tableName: "Table 9" },
    "Table 9 · €15.00 waiting for the card company",
    "Table 9 · 15,00 € pendientes de la tarjeta",
  ],
  [
    "a counter order",
    { orderNumber: 44 },
    "No. 44 · €15.00 waiting for the card company",
    "N.º 44 · 15,00 € pendientes de la tarjeta",
  ],
  [
    "a customer alone",
    { customerName: "Garcia Lopez SL" },
    "Garcia Lopez SL · €15.00 waiting for the card company",
    "Garcia Lopez SL · 15,00 € pendientes de la tarjeta",
  ],
  [
    "no place",
    {},
    "T/0013 · €15.00 waiting for the card company",
    "T/0013 · 15,00 € pendientes de la tarjeta",
  ],
] as const)(
  "names the place of a refund at %s in the strip",
  async (_, place, english, spanish) => {
    const { el } = await mount(
      findBillApi(undefined, [
        openCorrection({ invoiceNumber: "T/0013", pending: "15.00", ...place }),
      ]),
    );
    await ready(el);
    const strip = await vi.waitFor(() => {
      const found = sheetOf(el, "refunds-strip");
      expect(found).not.toBeNull();
      return found!;
    });
    expect(words(strip.querySelector("[data-strip-detail]"))).toBe(english);
    setLocale("es-ES");
    await el.updateComplete;
    expect(words(strip.querySelector("[data-strip-detail]"))).toBe(spanish);
  },
);

it("says one refund under way and what is left to refund", async () => {
  const { el } = await mount(findBillApi(undefined, [openCorrection()]));
  await ready(el);
  const strip = await vi.waitFor(() => {
    const found = sheetOf(el, "refunds-strip");
    expect(found).not.toBeNull();
    return found!;
  });
  expect(words(strip.querySelector("[data-strip-title]"))).toBe("1 refund under way");
  expect(words(strip.querySelector("[data-strip-detail]"))).toBe("T/0012 · €4.05 left to refund");
});

it("says in Spanish, in a short line, that a refund waits for the card company", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
  const { el } = await mount(
    findBillApi(undefined, [openCorrection({ invoiceNumber: "T/0013", pending: "15.00" })]),
  );
  setLocale("es-ES");
  await ready(el);
  const strip = await vi.waitFor(() => {
    const found = sheetOf(el, "refunds-strip");
    expect(found).not.toBeNull();
    return found!;
  });
  await el.updateComplete;
  expect(words(strip.querySelector("[data-strip-detail]"))).toBe(
    "T/0013 · 15,00 € pendientes de la tarjeta",
  );
  await openSheet(el, "refunds-strip");
  expect(menuRow(el.shadowRoot!.querySelector('[data-correction="correction-1"]')!)).toEqual({
    label: "T/0013 · 15 oct 14:00 · Overcharged · Pendiente de la tarjeta",
    value: "15,00\u00a0€",
    chevron: true,
  });
});

it("shows no corrections section when none is under way", async () => {
  const { el, fetcher } = await mount();
  await ready(el);
  await vi.waitFor(() => expect(requests(fetcher, "/api/invoice-corrections")).toHaveLength(1));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-corrections]")).toBeNull();
});

it("writes a reason exactly as typed, even one holding replacement patterns", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
  const reason = "Paid $& twice {left}";
  const { el } = await mount(findBillApi(undefined, [openCorrection({ reason })]));
  await ready(el);
  await openSheet(el, "refunds-strip");
  expect(rowLabel(el.shadowRoot!.querySelector('[data-correction="correction-1"]')!)).toBe(
    `T/0012 · 15 Oct 14:00 · ${reason} · Left to refund`,
  );
});

it("draws the strip 12 px in on the lifted surface, and the sheet's rows whole at phone width", async () => {
  const previous = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  try {
    const long = openCorrection({
      id: "correction-2",
      reason: "Dish sent back cold, customer asked for the whole table's mains refunded",
    });
    const { el } = await mount(findBillApi(undefined, [openCorrection(), long]));
    await ready(el);
    const strip = await openSheet(el, "refunds-strip");
    const trigger = strip.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!;
    const style = getComputedStyle(trigger);
    const probe = document.createElement("div");
    probe.style.background = "var(--wt-color-surface-lifted)";
    el.parentElement!.append(probe);
    const lifted = getComputedStyle(probe).backgroundColor;
    probe.remove();
    expect([style.borderRadius, style.backgroundColor]).toEqual(["10px", lifted]);
    const title = getComputedStyle(strip.querySelector("[data-strip-title]")!);
    const detail = getComputedStyle(strip.querySelector("[data-strip-detail]")!);
    expect([title.fontSize, title.fontWeight, detail.fontSize]).toEqual(["14px", "600", "14px"]);
    expect(trigger.getBoundingClientRect().height).toBeCloseTo(58, 0);
    expect(detail.color).toBe(tokenColour(el.shadowRoot!, "--wt-color-text-muted"));
    const box = trigger.getBoundingClientRect();
    const panel = el.getBoundingClientRect();
    expect([box.left - panel.left, panel.right - box.right]).toEqual([12, 12]);
    const sheet = actionSheetPart(strip.shadowRoot!, "sheet").getBoundingClientRect();
    const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-correction]")];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const drawn = row.getBoundingClientRect();
      expect([drawn.left - sheet.left, sheet.right - drawn.right]).toEqual([1, 1]);
    }
    const text = rows[1]!
      .querySelector("wt-menu-row")!
      .shadowRoot!.querySelector<HTMLElement>(".label")!;
    expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
    expect(text.getBoundingClientRect().height).toBeGreaterThan(
      rows[0]!
        .querySelector("wt-menu-row")!
        .shadowRoot!.querySelector(".label")!
        .getBoundingClientRect().height,
    );
  } finally {
    await page.viewport(previous.width, previous.height);
  }
});

const unbroken = "RestauranteGarciaLopezEventos".repeat(3);
it.each([
  ["refunds-strip", "customer", { customerName: unbroken }, {}],
  ["refunds-strip", "table", { tableName: unbroken }, {}],
  ["owed-strip", "table", {}, { tables: [unbroken] as string[] }],
  ["owed-strip", "customer", {}, { label: unbroken }],
] as const)(
  "keeps the %s and its chevron inside a 390 px screen when a %s name is one long word",
  async (name, _, place, bill) => {
    const previous = { width: innerWidth, height: innerHeight };
    await page.viewport(390, 844);
    try {
      const { el } = await mount(
        findBillApi(
          async (url) =>
            json(
              url.pathname.endsWith("options")
                ? billOptions
                : url.pathname === "/api/bills"
                  ? listPage([billRow(bill)], 1)
                  : { ...listPage([transactionRow()]), dates: resolvedDates },
            ),
          [openCorrection(place)],
        ),
      );
      await ready(el);
      const strip = await vi.waitFor(() => {
        const found = sheetOf(el, name);
        expect(found).not.toBeNull();
        return found!;
      });
      await strip.updateComplete;
      expect(words(strip.querySelector("[data-strip-detail]"))).toContain(unbroken);
      const trigger = strip.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!;
      const chevron = strip.querySelector('wt-icon[name="chevron-right"]')!;
      const box = trigger.getBoundingClientRect();
      expect([el.getBoundingClientRect().right - box.right, box.right]).toEqual([12, 378]);
      expect(chevron.getBoundingClientRect().right).toBeLessThanOrEqual(box.right);
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  },
);

it("offers Retry when the corrections cannot be read, still loading the bills", async () => {
  let fail = true;
  const source = findBillApi(async (url) =>
    json(
      url.pathname.endsWith("options")
        ? billOptions
        : url.pathname === "/api/bills"
          ? listPage()
          : { ...listPage([transactionRow()]), dates: resolvedDates },
    ),
  );
  const answer = source.fetcher.getMockImplementation()!;
  source.fetcher.mockImplementation(async (url, init) =>
    new URL(String(url), location.origin).pathname === "/api/invoice-corrections"
      ? fail
        ? json({ error: { code: "server.internal" } }, 500)
        : json({ corrections: [openCorrection()], waitingRefunds: [] })
      : answer(url, init),
  );
  const { el, fetcher } = await mount(source);
  const bills = await ready(el);
  expect(bills).toHaveLength(1);
  const section = () => el.shadowRoot!.querySelector("[data-corrections]")!;
  await vi.waitFor(() =>
    expect(words(section().querySelector('[role="alert"]'))).toBe("The list could not be loaded."),
  );
  fail = false;
  await userEvent.click(
    section().querySelector<HTMLElement>("[data-corrections-error] [data-first-read-retry]")!,
  );
  await vi.waitFor(() =>
    expect(section().querySelector('[data-correction="correction-1"]')).not.toBeNull(),
  );
  expect(section().querySelector('[role="alert"]')).toBeNull();
  expect(requests(fetcher, "/api/invoice-corrections")).toHaveLength(2);
});

const untilAborted = (signal?: AbortSignal | null) =>
  new Promise<Response>((_, reject) =>
    signal?.addEventListener("abort", () => reject(signal.reason)),
  );
const owedSource = (rows: unknown[], fail = () => false) =>
  findBillApi(async (url) =>
    url.pathname === "/api/bills" && fail()
      ? json({ error: { code: "server.internal" } }, 500)
      : json(
          url.pathname.endsWith("options")
            ? billOptions
            : url.pathname === "/api/bills"
              ? listPage(rows, rows.length)
              : { ...listPage([transactionRow()]), dates: resolvedDates },
        ),
  );
const departed = billRow({
  workingOrderId: "bill-owed",
  partyId: "party-1",
  partyName: "Ana",
  tables: ["T4"],
  label: null,
  orderStatus: "placed",
  state: "unpaid",
  paid: "0.00",
  stillOwed: "30.00",
  invoiceNumber: "A/12",
  departedAt: "2026-10-15T21:30:00Z",
  collectionStatus: "left_without_paying",
});
const counterRow = (state: BillState) =>
  billRow({
    workingOrderId: `counter-${state}`,
    tables: [],
    label: "Riley",
    state,
    orderStatus:
      state === "held" ? "open" : state === "paid-not-handed-over" ? "settled" : "placed",
  });

it("shows one list of finished sales with no tabs, and reads unpaid bills and counter orders once", async () => {
  const { el, fetcher } = await mount(owedSource([]));
  await ready(el);
  expect(el.shadowRoot!.querySelector("wt-tabs")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-data-table")).toBeNull();
  expect(shown(el)).toHaveLength(1);
  await vi.waitFor(() => expect(requests(fetcher, "/api/bills")).toHaveLength(1));
  expect(Object.fromEntries(requests(fetcher, "/api/bills")[0]!.searchParams)).toEqual({
    q: "",
    page: "0",
    sort: "openedAt",
    direction: "descending",
    owed: "true",
    counter: "true",
  });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-owed]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-counter-orders]")).toBeNull();
});

it.each([
  [
    "a bill guests left owing",
    departed,
    "[data-owed]",
    "Unpaid bills",
    "T4 · Ana · €30.00 owed · Left without paying on 15 Oct 2026",
    { label: "T4 · Ana · Left without paying on 15 Oct 2026", value: "€30.00", chevron: true },
  ],
  [
    "a parked counter order",
    counterRow("held"),
    "[data-counter-orders]",
    "Counter orders",
    "#42 · Counter · Riley · €25.10 · Parked",
    { label: "#42 · Riley · Parked", value: "€25.10", chevron: true },
  ],
  [
    "a presented counter order",
    counterRow("unpaid"),
    "[data-counter-orders]",
    "Counter orders",
    "#42 · Counter · Riley · €25.10 · Unpaid",
    { label: "#42 · Riley · Unpaid", value: "€25.10", chevron: true },
  ],
  [
    "a counted counter order awaiting a card answer",
    { ...counterRow("unpaid"), countedPending: true, stillOwed: "0.00" },
    "[data-counter-orders]",
    "Counter orders",
    "#42 · Counter · Riley · €25.10 · Pending: no answer yet",
    { label: "#42 · Riley · Pending: no answer yet", value: "€25.10", chevron: true },
  ],
  [
    "a paid counter order not handed over",
    counterRow("paid-not-handed-over"),
    "[data-counter-orders]",
    "Counter orders",
    "#42 · Counter · Riley · €25.10 · Paid, not handed over",
    { label: "#42 · Riley · Paid, not handed over", value: "€25.10", chevron: true },
  ],
] as const)(
  "lists %s in the bills strip above the sales and opens it as a bill from its sheet",
  async (_, row, section, heading, words, sheetRow) => {
    const { el } = await mount(owedSource([row]));
    await ready(el);
    const strip = await openSheet(el, "owed-strip");
    expect(strip.querySelector("[data-strip-title]")!.textContent).toBe("1 bill still open");
    expect(strip.querySelector("[data-strip-detail]")!.textContent).toBe(words);
    const button = el.shadowRoot!.querySelector<HTMLElement>(
      `${section} [data-bill="${row.workingOrderId}"]`,
    )!;
    expect(el.shadowRoot!.querySelector(section)!.getAttribute("aria-label")).toBe(heading);
    expect(menuRow(button)).toEqual(sheetRow);
    const opened = vi.fn();
    el.addEventListener("find-bill-open", opened);
    el.busy = true;
    await el.updateComplete;
    expect((button as HTMLElement & { disabled: boolean }).disabled).toBe(true);
    el.busy = false;
    await el.updateComplete;
    await userEvent.click(button);
    expect(opened).toHaveBeenCalledOnce();
    expect(opened.mock.calls[0]![0].detail).toEqual({ row });
    expect(menuOpen(strip)).toBe(false);
  },
);

it.each([
  ["owed-strip", "[data-bill]"],
  ["refunds-strip", "[data-correction]"],
])("paints the %s sheet's rows muted and untappable while the till is busy", async (name, rows) => {
  const { el } = await mount(
    findBillApi(
      async (url) =>
        json(
          url.pathname.endsWith("options")
            ? billOptions
            : url.pathname === "/api/bills"
              ? listPage([departed], 1)
              : { ...listPage([transactionRow()]), dates: resolvedDates },
        ),
      [openCorrection()],
    ),
  );
  await ready(el);
  await openSheet(el, name);
  const button = el.shadowRoot!.querySelector<HTMLButtonElement>(rows)!;
  el.busy = true;
  await el.updateComplete;
  expect(button.disabled).toBe(true);
  await userEvent.hover(button, { force: true });
  await expect.poll(() => button.matches(":hover")).toBe(true);
  expect(button.matches(":hover")).toBe(true);
  const style = getComputedStyle(button);
  expect([style.color, style.backgroundColor, style.cursor]).toEqual([
    tokenColour(el.shadowRoot!, "--wt-color-text-muted"),
    "rgba(0, 0, 0, 0)",
    "not-allowed",
  ]);
  el.busy = false;
  await el.updateComplete;
  expect(getComputedStyle(button).color).toBe(tokenColour(el.shadowRoot!, "--wt-color-text"));
});

it.each([
  ["held", "Aparcado"],
  ["part-paid", "Pagado en parte"],
  ["paid-not-handed-over", "Pagado, sen entregar"],
] as const)("shows the Galician status of a %s counter order", async (state, status) => {
  const { el } = await mount(owedSource([counterRow(state)]), "gl-ES");
  await ready(el);
  const strip = await openSheet(el, "owed-strip");
  expect(rowLabel(strip.querySelector("[data-counter-orders] [data-bill]")!)).toBe(
    `#42 · Riley · ${status}`,
  );
});

it("names the unpaid bills and counter orders in Spanish", async () => {
  const { el } = await mount(owedSource([departed, counterRow("held")]));
  setLocale("es-ES");
  await ready(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-counter-orders]")).not.toBeNull(),
  );
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-owed]")!.getAttribute("aria-label")).toBe(
    "Cuentas sin pagar",
  );
  expect(el.shadowRoot!.querySelector("[data-counter-orders]")!.getAttribute("aria-label")).toBe(
    "Pedidos de mostrador",
  );
  expect(el.shadowRoot!.querySelector("[data-strip-title]")!.textContent).toBe(
    "2 cuentas abiertas",
  );
  const strip = sheetOf(el, "owed-strip")!;
  await strip.updateComplete;
  expect(strip.shadowRoot!.querySelector('[part="trigger"]')!.getAttribute("aria-label")).toBe(
    "2 cuentas abiertas, T4 · Ana · Debe 30,00\u00a0€ · Se fueron sin pagar el 15 oct 2026, abrir la lista",
  );
});

it.each([
  ["en-GB", "Unpaid bills", "Counter orders", "Unpaid bills and counter orders"],
  [
    "es-ES",
    "Cuentas sin pagar",
    "Pedidos de mostrador",
    "Cuentas sin pagar y pedidos de mostrador",
  ],
])(
  "heads the bills sheet's table rows and counter rows each with its own small capitals (%s)",
  async (language, unpaid, counter, sheetName) => {
    const { el } = await mount(owedSource([departed, counterRow("held")]));
    setLocale(language);
    await ready(el);
    const strip = await openSheet(el, "owed-strip");
    const sheet = actionSheetPart(strip.shadowRoot!, "sheet");
    expect(sheet.querySelector("h2")).toBeNull();
    expect(sheet.getAttribute("aria-label")).toBe(sheetName);
    for (const [section, heading] of [
      ["[data-owed]", unpaid],
      ["[data-counter-orders]", counter],
    ] as const) {
      const group = el.shadowRoot!.querySelector(section)!;
      const shown = group.querySelector<HTMLElement>("[data-section-heading]")!;
      expect(words(shown)).toBe(heading);
      expect(getComputedStyle(shown).textTransform).toBe("uppercase");
      expect(shown.getBoundingClientRect().height).toBeGreaterThan(0);
      expect(shown.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        group.querySelector("[data-bill]")!.getBoundingClientRect().top,
      );
      expect(group.getAttribute("aria-label")).toBe(heading);
    }
  },
);

it("opens unpaid bills below the search field at 1024 px", async () => {
  await pageAt(1024, 800);
  try {
    const { el } = await mount(owedSource([departed]));
    await ready(el);
    const band = el.shadowRoot!.querySelector<HTMLElement>(".band")!;
    const stripHost = sheetOf(el, "owed-strip")!;
    expect(stripHost.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      band.getBoundingClientRect().bottom,
    );
    const strip = await openSheet(el, "owed-strip");
    await vi.waitFor(() => {
      const panel = actionSheetPart(strip.shadowRoot!, "sheet").getBoundingClientRect();
      expect(panel.height).toBeGreaterThan(0);
      expect(panel.top).toBeGreaterThanOrEqual(strip.getBoundingClientRect().bottom);
      expect(panel.bottom).toBeLessThanOrEqual(innerHeight);
    });
  } finally {
    await resetPage();
  }
});

it("keeps the Counter orders heading at the top of the long bills sheet's scroll area while its rows show", async () => {
  await pageAt(390, 844);
  try {
    const unpaid = Array.from({ length: 12 }, (_, index) =>
      billRow({ ...departed, workingOrderId: `owed-${index + 1}`, tables: [`T${index + 1}`] }),
    );
    const counter = Array.from({ length: 20 }, (_, index) => counterOrder(index + 1));
    const { el } = await mount(owedSource([...unpaid, ...counter]));
    await ready(el);
    const strip = await openSheet(el, "owed-strip");
    const scroller = actionSheetPart(strip.shadowRoot!, "rows");
    const heading = el.shadowRoot!.querySelector<HTMLElement>(
      "[data-counter-orders] [data-section-heading]",
    )!;
    scroller.scrollTop = scroller.scrollHeight;
    await vi.waitFor(() =>
      expect(scroller.scrollTop).toBe(scroller.scrollHeight - scroller.clientHeight),
    );
    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(heading.getBoundingClientRect().top).toBeCloseTo(
      scroller.getBoundingClientRect().top,
      1,
    );
    expect(getComputedStyle(heading).backgroundColor).toBe(
      tokenColour(el.shadowRoot!, "--wt-color-surface"),
    );
    const box = heading.getBoundingClientRect();
    expect(el.shadowRoot!.elementFromPoint(box.left + box.width / 2, box.bottom - 1)).toBe(heading);
  } finally {
    await resetPage();
  }
});

it.each(["staff", "kind"])(
  "draws the short %s sheet's rows 52 px tall with --wt-space-5 under the last one and nothing to scroll",
  async (chip) => {
    await pageAt(390, 844);
    try {
      const { el } = await mount();
      await ready(el);
      const menu = await openSheet(el, chip);
      const sheet = actionSheetPart(menu.shadowRoot!, "sheet");
      const scroller = actionSheetPart(menu.shadowRoot!, "rows");
      const rows = [...menu.querySelectorAll<HTMLElement>("[data-choice]")];
      for (const row of rows) expect(row.getBoundingClientRect().height).toBeCloseTo(52, 1);
      expect(
        sheet.getBoundingClientRect().bottom - rows.at(-1)!.getBoundingClientRect().bottom,
      ).toBeCloseTo(24, 1);
      expect(scroller.scrollHeight).toBeLessThanOrEqual(scroller.clientHeight);
    } finally {
      await resetPage();
    }
  },
);

it("draws the bills strip's line whole at 390 px in Spanish, wrapping it rather than cutting the amount", async () => {
  const face = await loadPhoneFont();
  try {
    await pageAt(390, 844);
    const long = billRow({
      ...departed,
      tables: ["Terrace 12"],
      partyName: "The Ruiz Fernandez family",
      stillOwed: "1234.50",
    });
    const { el, host } = await mount(owedSource([long]));
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    setLocale("es-ES");
    await ready(el);
    const detail = await vi.waitFor(() => {
      const found = sheetOf(el, "owed-strip")?.querySelector<HTMLElement>("[data-strip-detail]");
      expect(found).toBeTruthy();
      return found!;
    });
    await el.updateComplete;
    expect(words(detail)).toBe(
      "Terrace 12 · The Ruiz Fernandez family · Debe 1234,50 € · Se fueron sin pagar el 15 oct 2026",
    );
    expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth);
    expect(new Set(textRects(detail).map((rect) => Math.round(rect.top))).size).toBeGreaterThan(1);
  } finally {
    document.fonts.delete(face);
    await resetPage();
  }
});

it.each([
  ["en-GB", "Unpaid bills and counter orders", "The list could not be loaded."],
  ["es-ES", "Cuentas sin pagar y pedidos de mostrador", "No se pudo cargar la lista."],
])(
  "offers one Retry under one heading when the unpaid bills and counter orders cannot be read (%s)",
  async (language, heading, words) => {
    let fail = true;
    const { el, fetcher } = await mount(owedSource([departed, counterRow("held")], () => fail));
    setLocale(language);
    expect(await ready(el)).toHaveLength(1);
    const alerts = () => el.shadowRoot!.querySelectorAll('[data-owed-error] [role="alert"]');
    await vi.waitFor(() => expect(alerts()).toHaveLength(1));
    await el.updateComplete;
    expect(alerts()[0]!.textContent?.trim()).toBe(words);
    expect(el.shadowRoot!.querySelector("[data-owed-error] [data-danger-icon]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-owed-error] h2")!.textContent).toBe(heading);
    expect(
      el.shadowRoot!.querySelectorAll("[data-owed-error] [data-first-read-retry]"),
    ).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("[data-owed]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-counter-orders]")).toBeNull();
    fail = false;
    await userEvent.click(
      el.shadowRoot!.querySelector<HTMLElement>("[data-owed-error] [data-first-read-retry]")!,
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector('[data-owed] [data-bill="bill-owed"]')).not.toBeNull(),
    );
    expect(
      el.shadowRoot!.querySelector('[data-counter-orders] [data-bill="counter-held"]'),
    ).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-owed-error]")).toBeNull();
    expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
    expect(requests(fetcher, "/api/bills")).toHaveLength(2);
  },
);

it("shows no earlier row once a refresh of the unpaid bills and counter orders fails, nor while its Retry waits", async () => {
  let bills: "answer" | "fail" | "wait" = "answer";
  const { el } = await mount(
    findBillApi(async (url, signal) => {
      if (url.pathname === "/api/bills" && bills === "fail")
        return json({ error: { code: "server.internal" } }, 500);
      if (url.pathname === "/api/bills" && bills === "wait") return untilAborted(signal);
      return json(
        url.pathname.endsWith("options")
          ? billOptions
          : url.pathname === "/api/bills"
            ? listPage([departed, counterRow("held")], 2)
            : { ...listPage([transactionRow()]), dates: resolvedDates },
      );
    }),
  );
  await ready(el);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll("[data-bill]")).toHaveLength(2));
  bills = "fail";
  el.active = false;
  await el.updateComplete;
  el.active = true;
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-owed-error]")).not.toBeNull());
  expect(el.shadowRoot!.querySelectorAll("[data-bill]")).toHaveLength(0);
  expect(el.shadowRoot!.querySelectorAll("[data-owed-error] [data-first-read-retry]")).toHaveLength(
    1,
  );
  bills = "wait";
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLElement>("[data-owed-error] [data-first-read-retry]")!,
  );
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-owed-error]")).toBeNull();
  expect(el.shadowRoot!.querySelectorAll("[data-bill]")).toHaveLength(0);
});

it("shows none of the old API's rows once the API is replaced, while the new reads wait or fail", async () => {
  const { el } = await mount(
    findBillApi(
      async (url) =>
        json(
          url.pathname.endsWith("options")
            ? billOptions
            : url.pathname === "/api/bills"
              ? listPage([departed, counterRow("held")], 2)
              : { ...listPage([transactionRow()]), dates: resolvedDates },
        ),
      [openCorrection()],
    ),
  );
  await ready(el);
  await vi.waitFor(() => {
    expect(el.shadowRoot!.querySelectorAll("[data-bill]")).toHaveLength(2);
    expect(el.shadowRoot!.querySelectorAll("[data-correction]")).toHaveLength(1);
  });
  const next = findBillApi(async (url, signal) =>
    url.pathname === "/api/bills"
      ? untilAborted(signal)
      : json(
          url.pathname.endsWith("options")
            ? billOptions
            : { ...listPage([transactionRow()]), dates: resolvedDates },
        ),
  );
  const answer = next.fetcher.getMockImplementation()!;
  next.fetcher.mockImplementation(async (url, init) =>
    new URL(String(url), location.origin).pathname === "/api/invoice-corrections"
      ? json({ error: { code: "server.internal" } }, 500)
      : answer(url, init),
  );
  el.api = next.api;
  await vi.waitFor(() => {
    expect(requests(next.fetcher, "/api/bills")).toHaveLength(1);
    expect(
      el.shadowRoot!.querySelector("[data-corrections-error] [data-first-read-retry]"),
    ).not.toBeNull();
  });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelectorAll("[data-bill]")).toHaveLength(0);
  expect(el.shadowRoot!.querySelectorAll("[data-correction]")).toHaveLength(0);
});

it("tells two unnamed counter orders apart by their order numbers", async () => {
  const unnamed = (orderNumber: number) =>
    billRow({
      workingOrderId: `counter-${orderNumber}`,
      orderNumber,
      tables: [],
      label: null,
      state: "held",
    });
  const { el } = await mount(owedSource([unnamed(41), unnamed(43)]));
  await ready(el);
  const texts = await vi.waitFor(() => {
    const found = [...el.shadowRoot!.querySelectorAll("[data-counter-orders] [data-bill]")];
    expect(found).toHaveLength(2);
    return found.map(rowLabel);
  });
  expect(texts).toEqual(["#41 · Parked", "#43 · Parked"]);
});

const counterOrder = (index: number) =>
  billRow({
    workingOrderId: `counter-${index}`,
    orderNumber: index,
    tables: [],
    label: null,
    state: "held",
  });
const pagedSource = (nextPage: () => boolean | Promise<boolean> = () => true) => {
  const first = Array.from({ length: 50 }, (_, index) => counterOrder(index + 1));
  const last = billRow({
    workingOrderId: "counter-51",
    orderNumber: 51,
    tables: [],
    label: null,
    state: "paid-not-handed-over",
    orderStatus: "settled",
  });
  return findBillApi(async (url) => {
    if (url.pathname.endsWith("options")) return json(billOptions);
    if (url.pathname !== "/api/bills")
      return json({ ...listPage([transactionRow()]), dates: resolvedDates });
    if (url.searchParams.get("page") === "0") return json(listPage(first, 51, 0));
    return (await nextPage())
      ? json(listPage([first[49], last], 51, 1))
      : json({ error: { code: "server.internal" } }, 500);
  });
};

it("reads the next page of unpaid bills and counter orders when more exist than are shown", async () => {
  let failMore = true;
  const { el, fetcher } = await mount(pagedSource(() => !failMore));
  await ready(el);
  const bills = () => el.shadowRoot!.querySelectorAll("[data-bill]");
  await vi.waitFor(() => expect(bills()).toHaveLength(50));
  expect(el.shadowRoot!.querySelector('[data-bill="counter-51"]')).toBeNull();
  const strip = await openSheet(el, "owed-strip");
  const more = el.shadowRoot!.querySelector<HTMLElement>("[data-owed-more]")!;
  expect(words(more)).toBe("Show more");
  await userEvent.click(more);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector('[role="alert"]')).not.toBeNull());
  expect(bills()).toHaveLength(50);
  expect(el.shadowRoot!.querySelector("[data-owed-error]")).toBeNull();
  failMore = false;
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-owed-retry]")!);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector('[data-bill="counter-51"]')).not.toBeNull(),
  );
  expect(bills()).toHaveLength(51);
  expect(el.shadowRoot!.querySelector("[data-owed-more]")).toBeNull();
  expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
  expect(menuOpen(strip)).toBe(true);
  expect(requests(fetcher, "/api/bills").map((url) => url.searchParams.get("page"))).toEqual([
    "0",
    "1",
    "1",
  ]);
});

it("draws Show more as a centred link in the brand text colour, 15 semibold, with no ›", async () => {
  const { el } = await mount(pagedSource());
  await ready(el);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll("[data-bill]")).toHaveLength(50));
  const strip = await openSheet(el, "owed-strip");
  const more = el.shadowRoot!.querySelector<HTMLElement>("[data-owed-more]")!;
  const style = getComputedStyle(more);
  expect([style.color, style.fontSize, style.fontWeight]).toEqual([
    tokenColour(el.shadowRoot!, "--wt-color-primary-text"),
    "15px",
    "600",
  ]);
  expect(more.querySelector("wt-icon, wt-menu-row")).toBeNull();
  const row = more.getBoundingClientRect();
  const sheet = actionSheetPart(strip.shadowRoot!, "sheet").getBoundingClientRect();
  // The sheet's own line runs down each side.
  expect([row.left - sheet.left, sheet.right - row.right]).toEqual([1, 1]);
  const [text] = textRects(more);
  expect(Math.abs(text!.left + text!.width / 2 - (row.left + row.width / 2))).toBeLessThanOrEqual(
    1,
  );
});

it("reaches Show more and Retry from the keyboard, keeping the sheet open and focus in it", async () => {
  let failMore = true;
  const { el, fetcher } = await mount(pagedSource(() => !failMore));
  await ready(el);
  const bills = () => el.shadowRoot!.querySelectorAll("[data-bill]");
  await vi.waitFor(() => expect(bills()).toHaveLength(50));
  const strip = await openSheet(el, "owed-strip");
  const focused = () => el.shadowRoot!.activeElement as HTMLElement | null;
  await vi.waitFor(() => expect(focused()?.dataset.bill).toBe("counter-1"));
  await userEvent.keyboard("{End}");
  expect(focused()!.hasAttribute("data-owed-more")).toBe(true);
  expect(focused()!.getAttribute("role")).toBe("menuitem");
  expect(words(focused()!)).toBe("Show more");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(focused()?.hasAttribute("data-owed-retry")).toBe(true));
  expect(focused()!.matches("[data-first-read-failed] [data-first-read-retry]")).toBe(true);
  expect(words(focused()!)).toBe("Try again");
  expect(menuOpen(strip)).toBe(true);
  expect(words(el.shadowRoot!.querySelector('[role="alert"]'))).toBe(
    "More results could not be loaded.",
  );
  const failed = focused()!.closest("[data-first-read-failed]")!;
  expect(
    actionSheetPart(strip.shadowRoot!, "sheet").getBoundingClientRect().bottom -
      failed.getBoundingClientRect().bottom,
  ).toBeGreaterThanOrEqual(8);
  await userEvent.keyboard("{Home}");
  expect(focused()?.dataset.bill).toBe("counter-1");
  await userEvent.keyboard("{End}");
  expect(focused()?.hasAttribute("data-owed-retry")).toBe(true);
  failMore = false;
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(focused()?.dataset.bill).toBe("counter-51"));
  expect(menuOpen(strip)).toBe(true);
  expect(el.shadowRoot!.querySelector("[data-owed-more], [data-owed-retry]")).toBeNull();
  expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
  expect(requests(fetcher, "/api/bills").map((url) => url.searchParams.get("page"))).toEqual([
    "0",
    "1",
    "1",
  ]);
});

const partyBill = (index: number) =>
  billRow({
    workingOrderId: `party-${index}`,
    partyId: `party-${index}`,
    partyName: "Ana",
    tables: ["T4"],
    label: null,
    state: "unpaid",
    departedAt: "2026-10-15T21:30:00Z",
  });
const firstFifty = Array.from({ length: 50 }, (_, index) => counterOrder(index + 1));
const pagesSource = (pages: Record<string, { rows: BillRow[]; total: number }>) =>
  findBillApi(async (url) => {
    if (url.pathname.endsWith("options")) return json(billOptions);
    if (url.pathname !== "/api/bills")
      return json({ ...listPage([transactionRow()]), dates: resolvedDates });
    const page = url.searchParams.get("page")!;
    return json(listPage(pages[page]!.rows, pages[page]!.total, Number(page)));
  });
async function pressPageRow(el: Screen, fetcher: ReturnType<typeof findBillApi>["fetcher"]) {
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-page-row]")).not.toBeNull());
  const strip = await openSheet(el, "owed-strip");
  const focused = () => el.shadowRoot!.activeElement as HTMLElement | null;
  await userEvent.keyboard("{End}");
  expect(focused()?.hasAttribute("data-page-row")).toBe(true);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(requests(fetcher, "/api/bills")).toHaveLength(2));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector('[data-page-row][aria-busy="true"]')).toBeNull(),
  );
  await el.updateComplete;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(menuOpen(strip)).toBe(true);
  return focused();
}
it("returns focus to Show more when the retried page only repeats bills and more remain", async () => {
  let failed = false;
  const { el, fetcher } = await mount(
    findBillApi(async (url) => {
      if (url.pathname.endsWith("options")) return json(billOptions);
      if (url.pathname !== "/api/bills")
        return json({ ...listPage([transactionRow()]), dates: resolvedDates });
      if (url.searchParams.get("page") === "0") return json(listPage(firstFifty, 101, 0));
      if (failed) return json(listPage(firstFifty.slice(48), 101, 1));
      failed = true;
      return json({ error: { code: "server.internal" } }, 500);
    }),
  );
  await ready(el);
  expect((await pressPageRow(el, fetcher))?.hasAttribute("data-first-read-retry")).toBe(true);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.activeElement?.hasAttribute("data-owed-more")).toBe(true),
  );
});
it.each([
  [
    "holding only bills already shown, while more remain, leaves focus on Show more",
    { 0: { rows: firstFifty, total: 101 }, 1: { rows: firstFifty.slice(48), total: 101 } },
    "[data-owed-more]",
  ],
  [
    "arriving while more remain focuses its first new bill as the sheet draws it",
    {
      0: { rows: firstFifty, total: 101 },
      1: { rows: [counterOrder(51), partyBill(1)], total: 101 },
    },
    '[data-bill="party-1"]',
  ],
  [
    "that is the last and holds only bills already shown focuses the last bill as the sheet draws it",
    {
      0: { rows: [...firstFifty.slice(0, 49), partyBill(1)], total: 51 },
      1: { rows: [partyBill(1)], total: 50 },
    },
    '[data-bill="counter-49"]',
  ],
])("a later page of bills %s", async (_, pages, target) => {
  const { el, fetcher } = await mount(pagesSource(pages));
  await ready(el);
  const focused = await pressPageRow(el, fetcher);
  expect(focused).toBe(el.shadowRoot!.querySelector(target));
});
it("keeps focus in the sheet when the last page of bills arrives while the till is busy", async () => {
  const { el, fetcher } = await mount(
    pagesSource({
      0: { rows: firstFifty, total: 51 },
      1: { rows: [firstFifty[49]!, counterOrder(51)], total: 51 },
    }),
  );
  await ready(el);
  el.busy = true;
  await el.updateComplete;
  const focused = await pressPageRow(el, fetcher);
  expect(el.shadowRoot!.querySelector("[data-page-row]")).toBeNull();
  expect(focused).toBe(el.shadowRoot!.querySelector('[data-sheet="owed-strip"] [role="menu"]'));
});
it.each([
  ["once Show more has read it", false],
  ["while Show more is reading it", true],
])(
  "readAgain reads the second page of bills again %s, and shows it with the first",
  async (_, reading) => {
    const counter = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, index) => counterOrder(from + index));
    let pages: Record<string, { rows: BillRow[]; total: number }> = {
      0: { rows: counter(1, 50), total: 52 },
      1: { rows: counter(51, 52), total: 52 },
    };
    let hold = false;
    const held: (() => void)[] = [];
    const { el, fetcher } = await mount(
      findBillApi(async (url) => {
        if (url.pathname.endsWith("options")) return json(billOptions);
        if (url.pathname !== "/api/bills")
          return json({ ...listPage([transactionRow()]), dates: resolvedDates });
        const page = url.searchParams.get("page")!;
        if (hold) await new Promise<void>((release) => held.push(release));
        return json(listPage(pages[page]!.rows, pages[page]!.total, Number(page)));
      }),
    );
    await ready(el);
    const bills = () =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-bill]")].map(
        (bill) => bill.dataset.bill,
      );
    await vi.waitFor(() => expect(bills()).toHaveLength(50));
    await openSheet(el, "owed-strip");
    hold = reading;
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-owed-more]")!);
    await vi.waitFor(() => expect(reading ? held : bills()).toHaveLength(reading ? 1 : 52));
    const before = requests(fetcher, "/api/bills").length;
    pages = { 0: { rows: counter(2, 51), total: 51 }, 1: { rows: counter(52, 52), total: 51 } };
    hold = false;

    el.readAgain();
    held.forEach((release) => release());

    await vi.waitFor(() =>
      expect(bills()).toEqual(counter(2, 52).map((bill) => bill.workingOrderId)),
    );
    expect(
      requests(fetcher, "/api/bills")
        .slice(before)
        .map((url) => url.searchParams.get("page")),
    ).toEqual(["0", "1"]);
  },
);
it("readAgain failing on the second page of bills shows the first, with Try again", async () => {
  let failSecond = false;
  const { el } = await mount(
    findBillApi(async (url) => {
      if (url.pathname.endsWith("options")) return json(billOptions);
      if (url.pathname !== "/api/bills")
        return json({ ...listPage([transactionRow()]), dates: resolvedDates });
      const page = Number(url.searchParams.get("page"));
      if (failSecond && page === 1) throw new TypeError("Failed to fetch");
      const rows = page === 0 ? firstFifty : [counterOrder(51)];
      return json(listPage(rows, 51, page));
    }),
  );
  await ready(el);
  const bills = () => el.shadowRoot!.querySelectorAll("[data-bill]");
  await vi.waitFor(() => expect(bills()).toHaveLength(50));
  await openSheet(el, "owed-strip");
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-owed-more]")!);
  await vi.waitFor(() => expect(bills()).toHaveLength(51));
  failSecond = true;

  el.readAgain();

  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-owed-retry]")).not.toBeNull());
  expect(bills()).toHaveLength(50);
  expect(el.shadowRoot!.querySelector("[data-owed-error]")).toBeNull();
});
/** Bills in pages of 50; `hold` keeps a page's answer back until released, `fail` refuses it. */
const heldBills = (total: number) => {
  const control = {
    total,
    hold: new Set<number>(),
    fail: new Set<number>(),
    held: [] as (() => void)[],
  };
  const api = findBillApi(async (url) => {
    if (url.pathname.endsWith("options")) return json(billOptions);
    if (url.pathname !== "/api/bills")
      return json({ ...listPage([transactionRow()]), dates: resolvedDates });
    const page = Number(url.searchParams.get("page"));
    if (control.hold.has(page)) await new Promise<void>((release) => control.held.push(release));
    if (control.fail.has(page)) throw new TypeError("Failed to fetch");
    const from = page * 50 + 1;
    const rows = Array.from({ length: Math.min(50, control.total - from + 1) }, (_, index) =>
      counterOrder(from + index),
    );
    return json(listPage(rows, control.total, page));
  });
  return { api, control };
};
it("Show more pressed while readAgain is reading the bills adds its page once the refresh answers", async () => {
  const { api, control } = heldBills(51);
  const { el, fetcher } = await mount(api);
  await ready(el);
  const bills = () => el.shadowRoot!.querySelectorAll("[data-bill]");
  await vi.waitFor(() => expect(bills()).toHaveLength(50));
  await openSheet(el, "owed-strip");
  control.hold.add(0);

  el.readAgain();
  await vi.waitFor(() => expect(control.held).toHaveLength(1));
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-owed-more]")!);
  control.hold.clear();
  control.held.forEach((release) => release());

  await vi.waitFor(() => expect(bills()).toHaveLength(51));
  expect(requests(fetcher, "/api/bills").map((url) => url.searchParams.get("page"))).toEqual([
    "0",
    "0",
    "1",
  ]);
});
it("readAgain bringing in the page Show more asked for from the keyboard focuses its first new bill", async () => {
  const { api, control } = heldBills(51);
  const { el } = await mount(api);
  await ready(el);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll("[data-bill]")).toHaveLength(50));
  const strip = await openSheet(el, "owed-strip");
  const focused = () => el.shadowRoot!.activeElement as HTMLElement | null;
  await vi.waitFor(() => expect(focused()?.dataset.bill).toBe("counter-1"));
  await userEvent.keyboard("{End}");
  expect(focused()?.hasAttribute("data-owed-more")).toBe(true);
  control.hold.add(1);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(control.held).toHaveLength(1));

  el.readAgain();
  await vi.waitFor(() => expect(control.held).toHaveLength(2));
  control.held.forEach((release) => release());

  await vi.waitFor(() => expect(focused()?.dataset.bill).toBe("counter-51"));
  expect(el.shadowRoot!.querySelector("[data-page-row]")).toBeNull();
  expect(menuOpen(strip)).toBe(true);
});
it("readAgain reading only the bills shown leaves focus on Show more", async () => {
  const { api, control } = heldBills(101);
  const { el, fetcher } = await mount(api);
  await ready(el);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll("[data-bill]")).toHaveLength(50));
  const strip = await openSheet(el, "owed-strip");
  const focused = () => el.shadowRoot!.activeElement as HTMLElement | null;
  await vi.waitFor(() => expect(focused()?.dataset.bill).toBe("counter-1"));
  await userEvent.keyboard("{End}");
  const more = focused();
  expect(more?.hasAttribute("data-owed-more")).toBe(true);
  control.total = 102;

  el.readAgain();

  await vi.waitFor(() => expect(words(strip.querySelector("[data-strip-title]"))).toMatch(/^102 /));
  expect(requests(fetcher, "/api/bills")).toHaveLength(2);
  await el.updateComplete;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(focused()).toBe(more);
});
it("Try again after readAgain failed part-way through the bills reads every page it had left", async () => {
  const { api, control } = heldBills(101);
  const { el, fetcher } = await mount(api);
  await ready(el);
  const bills = () => el.shadowRoot!.querySelectorAll("[data-bill]");
  await vi.waitFor(() => expect(bills()).toHaveLength(50));
  await openSheet(el, "owed-strip");
  for (const shown of [100, 101]) {
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-owed-more]")!);
    await vi.waitFor(() => expect(bills()).toHaveLength(shown));
  }
  control.fail.add(1);
  el.readAgain();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-owed-retry]")).not.toBeNull());
  expect(bills()).toHaveLength(50);
  const before = requests(fetcher, "/api/bills").length;
  control.fail.clear();

  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-owed-retry]")!);

  await vi.waitFor(() => expect(bills()).toHaveLength(101));
  expect(el.shadowRoot!.querySelector("[data-page-row]")).toBeNull();
  expect(
    requests(fetcher, "/api/bills")
      .slice(before)
      .map((url) => url.searchParams.get("page")),
  ).toEqual(["1", "2"]);
});
it("readAgain while a part-way failure of the bills shows reads every page the failed read had left", async () => {
  const { api, control } = heldBills(101);
  const { el, fetcher } = await mount(api);
  await ready(el);
  const bills = () => el.shadowRoot!.querySelectorAll("[data-bill]");
  await vi.waitFor(() => expect(bills()).toHaveLength(50));
  await openSheet(el, "owed-strip");
  for (const shown of [100, 101]) {
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-owed-more]")!);
    await vi.waitFor(() => expect(bills()).toHaveLength(shown));
  }
  control.fail.add(1);
  el.readAgain();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-owed-retry]")).not.toBeNull());
  const before = requests(fetcher, "/api/bills").length;
  control.fail.clear();

  el.readAgain();

  await vi.waitFor(() => expect(bills()).toHaveLength(101));
  expect(el.shadowRoot!.querySelector("[data-page-row]")).toBeNull();
  expect(
    requests(fetcher, "/api/bills")
      .slice(before)
      .map((url) => url.searchParams.get("page")),
  ).toEqual(["0", "1", "2"]);
});

it("offers no Show more when every unpaid bill and counter order is shown", async () => {
  const { el } = await mount(owedSource([departed, counterRow("held")]));
  await ready(el);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll("[data-bill]")).toHaveLength(2));
  expect(el.shadowRoot!.querySelector("[data-owed-more]")).toBeNull();
});

it("starts again at the first page of unpaid bills and counter orders on a refresh after Show more", async () => {
  const { el, fetcher } = await mount(pagedSource());
  await ready(el);
  const bills = () => el.shadowRoot!.querySelectorAll("[data-bill]");
  await vi.waitFor(() => expect(bills()).toHaveLength(50));
  await openSheet(el, "owed-strip");
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-owed-more]")!);
  await vi.waitFor(() => expect(bills()).toHaveLength(51));
  el.active = false;
  await el.updateComplete;
  el.active = true;
  await vi.waitFor(() => expect(requests(fetcher, "/api/bills")).toHaveLength(3));
  await vi.waitFor(() => expect(bills()).toHaveLength(50));
  expect(el.shadowRoot!.querySelector("[data-owed-more]")).not.toBeNull();
  expect(requests(fetcher, "/api/bills").map((url) => url.searchParams.get("page"))).toEqual([
    "0",
    "1",
    "0",
  ]);
});

it("marks Show more busy while unpaid bills and counter orders are read, and reads the next page once", async () => {
  let release!: () => void;
  const held = new Promise<boolean>((done) => (release = () => done(true)));
  const { el, fetcher } = await mount(pagedSource(() => held));
  await ready(el);
  const bills = () => el.shadowRoot!.querySelectorAll("[data-bill]");
  await vi.waitFor(() => expect(bills()).toHaveLength(50));
  await openSheet(el, "owed-strip");
  const more = el.shadowRoot!.querySelector<HTMLElement>("[data-owed-more]")!;
  expect(more.getAttribute("aria-busy")).toBe("false");
  await userEvent.click(more);
  await el.updateComplete;
  expect(more.getAttribute("aria-busy")).toBe("true");
  expect(more.getAttribute("aria-disabled")).toBe("true");
  more.click();
  more.click();
  release();
  await vi.waitFor(() => expect(bills()).toHaveLength(51));
  expect(requests(fetcher, "/api/bills").map((url) => url.searchParams.get("page"))).toEqual([
    "0",
    "1",
  ]);
});

it("keeps the unpaid bills and counter orders shown when the screen is moved while a read waits", async () => {
  let bills: "answer" | "wait" = "answer";
  const { el, fetcher } = await mount(
    findBillApi(async (url, signal) =>
      url.pathname === "/api/bills" && bills === "wait"
        ? untilAborted(signal)
        : json(
            url.pathname.endsWith("options")
              ? billOptions
              : url.pathname === "/api/bills"
                ? listPage([departed, counterRow("held")], 2)
                : { ...listPage([transactionRow()]), dates: resolvedDates },
          ),
    ),
  );
  await ready(el);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll("[data-bill]")).toHaveLength(2));
  bills = "wait";
  el.active = false;
  await el.updateComplete;
  el.active = true;
  await vi.waitFor(() => expect(requests(fetcher, "/api/bills")).toHaveLength(2));
  const parent = el.parentNode!;
  el.remove();
  await new Promise((done) => setTimeout(done));
  parent.appendChild(el);
  await vi.waitFor(() => expect(requests(fetcher, "/api/bills")).toHaveLength(3));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelectorAll("[data-bill]")).toHaveLength(2);
  expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
});

it("in Spanish, the Staff and Kind chips read a short word until something is chosen, while their sheets' clearing rows keep the long words", async () => {
  const { el } = await mount();
  setLocale("es-ES");
  await ready(el);
  await el.updateComplete;
  const chipText = (name: string) => words(sheetOf(el, name)!.querySelector('[slot="trigger"]'));
  expect(chipText("staff")).toBe("Personal");
  expect(chipText("kind")).toBe("Tipo");
  expect(sheetOf(el, "staff")!.getAttribute("label")).toBe("Personal, elegir la persona");
  expect(sheetOf(el, "kind")!.getAttribute("label")).toBe("Tipo, elegir el tipo");
  for (const [name, first] of [
    ["staff", "Cualquier persona"],
    ["kind", "Cualquier tipo"],
  ] as const) {
    const sheet = await openSheet(el, name);
    expect(rowLabel(sheet.querySelector("[data-choice]")!)).toBe(first);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(menuOpen(sheet)).toBe(false));
  }
  await pick(el, "kind", "sale");
  await vi.waitFor(() => expect(chipText("kind")).toBe("Venta"));
  expect(sheetOf(el, "kind")!.getAttribute("label")).toBe("Venta, elegir el tipo");
  await pick(el, "staff", "staff-2");
  await vi.waitFor(() => expect(chipText("staff")).toBe("Former worker"));
});

it("keeps the Days, Staff and Kind chips on one row at 390 px in Spanish", async () => {
  const face = await loadPhoneFont();
  try {
    await pageAt(390, 844);
    const { el, host } = await mount();
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    setLocale("es-ES");
    await ready(el);
    await el.updateComplete;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const chips = ["days", "staff", "kind"].map((name) => sheetOf(el, name)!);
    expect(getComputedStyle(chips[0]!).fontFamily).toBe(PHONE_FONT);
    expect(new Set(chips.map((chip) => Math.round(chip.getBoundingClientRect().top))).size).toBe(1);
  } finally {
    document.fonts.delete(face);
    await resetPage();
  }
});

it.each([
  ["its own Try again when the unpaid bills fail again", true],
  ["the screen's heading when the unpaid bills load", false],
])(
  "with corrections failed too, Enter on the unpaid bills' Try again leaves focus on %s",
  async (_case, failAgain) => {
    let bills = true;
    const source = owedSource([departed], () => bills);
    const answer = source.fetcher.getMockImplementation()!;
    source.fetcher.mockImplementation(async (url, init) =>
      new URL(String(url), location.origin).pathname === "/api/invoice-corrections"
        ? json({ error: { code: "server.internal" } }, 500)
        : answer(url, init),
    );
    const { el } = await mount(source);
    const root = el.shadowRoot!;
    const owedRetry = () =>
      root.querySelector<HTMLElement>("[data-owed-error] [data-first-read-retry]");
    await vi.waitFor(() => {
      expect(owedRetry()).not.toBeNull();
      expect(root.querySelector("[data-corrections-error] [data-first-read-retry]")).not.toBeNull();
    });
    bills = failAgain;
    owedRetry()!.focus();
    await userEvent.keyboard("{Enter}");
    if (failAgain) {
      await vi.waitFor(() => expect(requests(source.fetcher, "/api/bills")).toHaveLength(2));
      await vi.waitFor(() => expect(root.activeElement).toBe(owedRetry()));
    } else {
      const bar = topBar(el);
      await vi.waitFor(() =>
        expect(bar.shadowRoot!.activeElement).toBe(bar.shadowRoot!.querySelector("h2")),
      );
    }
  },
);

it("moves keyboard focus to the screen's heading once the retried search choices load", async () => {
  let calls = 0;
  const source = findBillApi(async (url) =>
    url.pathname.endsWith("options") && ++calls === 1
      ? json({ error: { code: "server.internal" } }, 500)
      : json(
          url.pathname.endsWith("options")
            ? billOptions
            : url.pathname === "/api/bills"
              ? listPage()
              : { ...listPage([transactionRow()]), dates: resolvedDates },
        ),
  );
  const { el } = await mount(source);
  const retry = () =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-options-error] [data-first-read-retry]");
  await vi.waitFor(() => expect(retry()).not.toBeNull());
  retry()!.focus();
  await userEvent.keyboard("{Enter}");
  const bar = topBar(el);
  await vi.waitFor(() =>
    expect(bar.shadowRoot!.activeElement).toBe(bar.shadowRoot!.querySelector("h2")),
  );
});

const tipActionCases = [
  "waiting",
  "balance",
  "pending",
  "pending refused",
  "pending offline",
  "cash only",
  "reader only",
  "manual only",
];
it.each(tipActionCases)(
  "limits kept tip actions on two cards and keeps the pending amount visible (%s)",
  async (mode) => {
    const keptAt = "2026-12-01T21:41:00Z";
    const ids = ["first", "second"];
    let readFailed = false;
    let waiting = mode === "waiting";
    const sent: string[] = [];
    const balance = () => ({
      refundDestinations:
        waiting || mode === "balance"
          ? undefined
          : {
              overpaid: [],
              keptTip: [
                {
                  method: "cash",
                  maximum: "2.00",
                  available: true,
                  reason: null,
                  shares: ids.map((paymentId) => ({ paymentId, amount: "1.00" })),
                },
                ...ids.map((paymentId) => ({
                  method: "card",
                  paymentId,
                  maximum: "1.00",
                  available: true,
                  reason: null,
                })),
              ],
            },
      total: "0.00",
      outstanding: "0.00",
      tips: "2.00",
      keeps: [{ at: keptAt, by: "Ana", amount: "2.00" }],
      status: "settled",
      payments: ids.map((id) => ({
        id,
        method: "card",
        cardLast4: id === "first" ? "4242" : "3721",
        entry: "reader",
        state: "received",
        receivedAt: keptAt,
        applied: "0.00",
        tip: "1.00",
        refunds:
          (waiting || mode === "balance") && id === "first"
            ? [
                {
                  id: "waiting",
                  state: "pending",
                  by: "Pat",
                  createdAt: "2026-12-01T21:45:00Z",
                  tipAmount: "1.00",
                  appliedAmount: "0.00",
                  keptTipAmount: "1.00",
                },
              ]
            : [],
      })),
    });
    const { el, fetcher } = await mount(
      findBillApi(async ({ pathname }) => {
        if (pathname.endsWith("options")) return json(billOptions);
        if (pathname === "/api/bills") return json(listPage([]));
        if (pathname.endsWith("/refunds")) {
          sent.push(pathname.split("/").at(-2)!);
          if (sent.length === 2 && mode !== "pending") {
            if (mode === "pending offline") throw new TypeError("Failed to fetch");
            return json({ error: { code: "server.waiting_sales" } }, 503);
          }
          waiting = true;
          return json({ refund: { state: "pending" }, balance: balance() });
        }
        if (pathname.endsWith("/payments")) return json(balance());
        if (readFailed) return json({}, 500);
        return json({
          ...listPage([
            transactionRow({
              type: "tip",
              transactionId: "tip:order",
              workingOrderId: "order",
              amount: "2.00",
              keptTips: ids.map((paymentId) => ({
                paymentId,
                keptAt,
                keptBy: "Ana",
                amount: "1.00",
                refunds: [],
                pending: waiting && paymentId === "first" ? "1.00" : "0.00",
                remaining: waiting && paymentId === "first" ? "0.00" : "1.00",
                refundable: waiting && paymentId === "first" ? "0.00" : "1.00",
              })),
            }),
          ]),
          dates: resolvedDates,
        });
      }),
    );
    el.capabilities =
      mode === "cash only"
        ? ["take-cash"]
        : mode === "reader only"
          ? ["integrated-card-payment"]
          : mode === "manual only"
            ? ["hand-keyed-card-payment"]
            : ["take-cash", "integrated-card-payment"];
    await ready(el);
    await userEvent.click(row(el, "tip:order"));
    const sheet = () => el.shadowRoot!.querySelector("wt-step-sheet[data-tip]");
    const actions = () =>
      [...sheet()!.querySelectorAll("wt-button")].filter((b) => words(b).startsWith("Refund €"));
    await vi.waitFor(() => expect(sheet()?.querySelector("wt-menu-row")).toBeTruthy());
    if (mode === "waiting") {
      expect(words(sheet()?.querySelector("dl"))).toContain("Tip €2.00 Paid €2.00");
      const pending = [...sheet()!.querySelectorAll("wt-menu-row")].at(-1)!;
      expect(pending.label).toBe("Refund of €1.00 to card 4242");
      expect(words(pending)).toContain("Waiting for the card provider");
      expect(words(pending.shadowRoot!.querySelector("small"))).toMatch(/22:45 · by Pat$/);
      expect(pending.value).toBe("");
      readFailed = true;
      pastEarlyPress();
      await userEvent.click(sheet()!.querySelector<HTMLElement>("[data-check-again]")!);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-list-error]")).toBeTruthy(),
      );
      expect(sheet()?.querySelector("[data-check-again]")).toBeTruthy();
    }
    if (mode.startsWith("pending")) {
      pastEarlyPress();
      await userEvent.click(actions()[0]!);
      await userEvent.click(sheet()!.querySelector<HTMLElement>('[data-way="first"]')!);
      expect(actions().map((b) => words(b))).toEqual(["Refund €1.00"]);
      pastEarlyPress();
      await userEvent.click(actions()[0]!);
      await vi.waitFor(() => expect(words(sheet())).toContain("€1.00 still waiting"));
      expect(words(sheet())).not.toContain("Nothing was refunded");
      expect(words(sheet())).toContain("€1.00 is waiting for the card company's answer.");
      expect([...sheet()!.querySelectorAll("wt-menu-row")].at(-1)?.label).toBe(
        "Refund of €1.00 to card 4242",
      );
      expect(words(sheet()?.querySelector("dl"))).toContain("Tip €2.00 Paid €2.00");
      expect(sent).toEqual(["first"]);
      expect(actions()).toEqual([]);
      const check = sheet()!.querySelector<HTMLElement>("[data-check-again]");
      expect(check?.closest("[slot=footer]")).toBeTruthy();
      expect(check?.getAttribute("variant")).toBe("primary");
      pastEarlyPress();
      await userEvent.click(check!);
      await vi.waitFor(() => expect(sent).toEqual(["first", "first"]));
      const bodies = fetcher.mock.calls
        .filter(([url]) => String(url).endsWith("/refunds"))
        .map(([, init]) => init?.body);
      expect(bodies[1]).toEqual(bodies[0]);
      if (mode === "pending refused") {
        await vi.waitFor(() =>
          expect(words(sheet())).toContain("No box is taking sales right now."),
        );
        expect(words(sheet())).toContain("€1.00 still waiting");
        expect(words(sheet())).not.toContain("Nothing was refunded");
      }
      if (mode === "pending offline") {
        const cancel = () => sheet()!.querySelector<HTMLElement>("[data-close]");
        await vi.waitFor(() => expect(cancel()).toBeTruthy());
        readFailed = true;
        await userEvent.click(cancel()!);
        await vi.waitFor(() => expect(sheet()?.querySelector(".form-message")).toBeTruthy());
        readFailed = false;
        pastEarlyPress();
        await userEvent.click(sheet()!.querySelector<HTMLElement>("[data-check-again]")!);
        await vi.waitFor(() => expect(words(sheet())).toContain("€1.00 still waiting"));
        expect(sheet()?.querySelector(".form-message")).toBeNull();
      }
    }
    expect(actions().map((b) => words(b))).toEqual(
      mode === "cash only" || mode === "reader only" ? ["Refund €2.00"] : [],
    );
  },
);

const manager = { personId: "manager", displayName: "Sam" };
const completedTip = {
  state: "completed",
  appliedAmount: "0.00",
  tipAmount: "2.00",
  createdAt: "2026-12-01T21:42:00Z",
  completedAt: "2026-12-01T21:42:00Z",
};
const amountField = (sheet: Element) =>
  sheet.querySelector<HTMLElementTagNameMap["wt-price-input"]>("wt-price-input[name=amount]");
/** Opens a €5.00 kept tip, or an overpayment, held by `shares` and presses its refund, by `method`, to the end,
 * typing a smaller amount on the keypad first when given `keys`. */
async function refundKeptTip(
  method: "card" | "cash",
  shares: { paymentId: string; amount: string; refunds?: object[] }[],
  answer: (paymentId: string, request: { submissionId: string }) => Response,
  overpaid = false,
  drawers: { id: string; name: string }[] | null = null,
  keys = "",
  openOnly = false,
) {
  const keptAt = "2026-12-01T21:41:00Z";
  const { el, fetcher } = await mount(
    findBillApi(async ({ pathname }, _signal, body) => {
      if (pathname.endsWith("options")) return json(billOptions);
      if (pathname === "/api/bills") return json(listPage([]));
      if (pathname === "/api/refund-authorizers") return json([manager]);
      if (pathname.endsWith("/refunds"))
        return answer(pathname.split("/").at(-2)!, JSON.parse(String(body)));
      if (pathname.endsWith("/payments"))
        return json({
          total: "125.00",
          outstanding: "0.00",
          tips: "5.00",
          ...(overpaid && { overpaid: "5.00" }),
          status: "settled",
          keeps: [{ at: keptAt, by: "Ana", amount: "5.00" }],
          refundDestinations: {
            overpaid: [],
            keptTip: [],
            [overpaid ? "overpaid" : "keptTip"]: [
              {
                method,
                ...(shares.length === 1 ? { paymentId: shares[0]!.paymentId } : { shares }),
                maximum: shares.reduce((sum, { amount }) => sum + Number(amount), 0).toFixed(2),
                available: true,
                reason: null,
              },
              ...(openOnly
                ? [{ method: "card", paymentId: "card", maximum: "2.00", available: true }]
                : []),
            ],
          },
          payments: shares.map(({ paymentId, amount, refunds = [] }, i) => ({
            id: paymentId,
            method: paymentId === "cash" ? "cash" : "card",
            entry: "reader",
            state: "received",
            receivedAt: keptAt,
            applied: i === 0 ? "125.00" : "0.00",
            tip: amount,
            keptTip: amount,
            refunds,
          })),
        });
      const tip = transactionRow({
        type: overpaid ? "overpaid" : "tip",
        transactionId: "tip:order",
        workingOrderId: "order",
        amount: "5.00",
        keptTips: shares.map(({ paymentId, amount }) => ({
          paymentId,
          keptAt,
          keptBy: "Ana",
          amount,
          refunds: [],
          pending: "0.00",
          remaining: amount,
          refundable: amount,
        })),
      });
      return json({ ...listPage([tip]), dates: resolvedDates });
    }),
  );
  if (drawers)
    vi.spyOn(el.api, "refundDrawers").mockResolvedValueOnce(drawers).mockResolvedValue([]);
  el.capabilities = ["take-cash", "integrated-card-payment"];
  await ready(el);
  await userEvent.click(row(el, "tip:order"));
  const sheet = () => el.shadowRoot!.querySelector("wt-step-sheet[data-tip]")!;
  let amount = "5.00";
  const refund = () =>
    [...sheet().querySelectorAll("wt-button")].find((b) => words(b) === `Refund €${amount}`)!;
  await vi.waitFor(() => expect(refund()).toBeTruthy());
  pastEarlyPress();
  await userEvent.click(refund());
  await vi.waitFor(() => expect(sheet().querySelector("[data-way]")).toBeTruthy());
  expect(amountField(sheet())).toMatchObject({ label: "Amount to refund", value: "5.00" });
  if (openOnly) return { sheet, fetcher, refund };
  if (keys) {
    const pad = sheet().querySelector("till-numeric-pad")!;
    const press = (key: string) =>
      userEvent.click(pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!);
    pastEarlyPress();
    pad.dispatchEvent(new CustomEvent("pad-enter"));
    await el.updateComplete;
    expect(sheet()).toHaveProperty("busy", false);
    await press("0");
    expect(amountField(sheet())).toMatchObject({ value: "0", error: "" });
    await userEvent.click(sheet().querySelector<HTMLElement>("[data-refund-continue]")!);
    await vi.waitFor(() => expect(amountField(sheet())!.matches(":focus-within")).toBe(true));
    expect(amountField(sheet())!.error).toBe("The amount must be over 0 and up to €5.00.");
    await press(keys);
    amount = `${keys}.00`;
    expect(sheet().querySelector("[data-left]")).toBeNull();
  }
  pastEarlyPress();
  await userEvent.click(refund());
  return { sheet, fetcher, refund };
}

it("says what is left of a kept tip only when the way chosen cannot give what was typed", async () => {
  const held = [{ paymentId: "card", amount: "5.00" }];
  const { sheet } = await refundKeptTip("cash", held, () => json({}), false, null, "", true);
  const left = () => words(sheet().querySelector("[data-left]"));
  await userEvent.click(sheet().querySelector<HTMLElement>('[data-way="card"]')!);
  await vi.waitFor(() => expect(left()).toBe("€3.00 left to refund."));
  const pad = sheet().querySelector("till-numeric-pad")!.shadowRoot!;
  await userEvent.click(pad.querySelector<HTMLElement>('[data-key="2"]')!);
  await vi.waitFor(() => expect(amountField(sheet())!.value).toBe("2"));
  expect(sheet().querySelector("[data-left]")).toBeNull();
});

it.each([640, 844, 800])("shows the amount and keys, unmoved, at %i px high", async (height) => {
  onTestFinished(resetPage);
  await pageAt(height === 800 ? 1280 : 390, height);
  const held = [{ paymentId: "card", amount: "5.00" }];
  const { sheet } = await refundKeptTip("cash", held, () => json({}), true, [], "", true);
  await vi.waitFor(() => expect(sheet().querySelector("[name=drawer]")).toBeTruthy());
  const pad = sheet().querySelector("till-numeric-pad")!;
  const places = async () => {
    await slidIn(slideOf(sheet()).sheet);
    await measured();
    const rows = sheet().shadowRoot!.querySelector("[part=rows]")!.getBoundingClientRect();
    const { top } = amountField(sheet())!.getBoundingClientRect();
    const { bottom } = pad.getBoundingClientRect();
    expect([top >= rows.top, bottom <= rows.bottom]).toEqual([true, true]);
    return [top, bottom];
  };
  const opened = await places();
  pad.shadowRoot!.querySelector<HTMLElement>('[data-key="2"]')!.click();
  await vi.waitFor(() => expect(words(sheet())).toContain("€3.00 left to refund."));
  expect(await places()).toEqual(opened);
});

const one = { card: "5.00" };
const two = { card: "2.00", cash: "3.00" };
it.each([
  ["2.00 by cash", "cash", one, null, "2", ["card 2.00"]],
  ["2.00 by card", "card", one, null, "2", ["card 2.00"]],
  ["4.00 of two payments", "cash", two, null, "4", ["cash 3.00", "card 1.00"]],
  ["3.00 of two from one drawer", "cash", two, [{ id: "bar", name: "Bar" }], "3", ["card 3.00"]],
] as const)(
  "sends only the part typed of a kept tip: %s",
  async (_, method, held, drawers, keys, sent) => {
    const key = "waitron-dashboard-document-printer:drawer";
    localStorage.setItem(key, "bar");
    onTestFinished(() => localStorage.removeItem(key));
    const { sheet, fetcher } = await refundKeptTip(
      method,
      Object.entries(held).map(([paymentId, amount]) => ({ paymentId, amount })),
      () => json({ refund: { state: "completed" } }),
      false,
      drawers && [...drawers],
      keys,
    );
    await vi.waitFor(() => expect(sheet().querySelector("[data-completed]")).toBeTruthy());
    const sends = fetcher.mock.calls.filter(([url]) => String(url).endsWith("/refunds"));
    expect(
      sends.map(
        ([url, init]) =>
          `${String(url).split("/").at(-2)} ${JSON.parse(String(init!.body)).tipAmount}`,
      ),
    ).toEqual(sent);
  },
);

it("asks for an amount up to the whole kept tip under its field, and offers no field after no answer", async () => {
  const { sheet, fetcher } = await refundKeptTip(
    "cash",
    [{ paymentId: "card", amount: "5.00" }],
    () => {
      throw new TypeError("disconnected");
    },
    false,
    [{ id: "bar", name: "Bar" }],
  );
  const type = async (value: string) => {
    const input = amountField(sheet())!.shadowRoot!.querySelector("input")!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await vi.waitFor(() => expect(amountField(sheet())!.value).toBe(value));
  };
  const drawer = sheet().querySelector("wt-combobox[name=drawer]")!;
  drawer.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  const button = () =>
    sheet().querySelector<HTMLElementTagNameMap["wt-button"]>("[data-refund-continue]")!;
  for (const bad of ["5.01", "0", ""]) {
    await type(bad);
    expect(amountField(sheet())!.error).toBe("The amount must be over 0 and up to €5.00.");
    expect(button().disabled).toBe(true);
    expect(words(button())).toBe("Refund");
  }
  await type("2");
  expect(amountField(sheet())!.error).toBe("");
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/refunds"))).toHaveLength(0);
  pastEarlyPress();
  await userEvent.click(button());
  await vi.waitFor(() => expect(sheet().querySelector("[data-lost]")).toBeTruthy());
  expect(amountField(sheet())).toBeNull();
});

it.each([
  ["listed on the bill gets a new number", true, "3.00"],
  ["not on the bill repeats its number", false, "5.00"],
] as const)("after a lost answer, a tip refund %s", async (_, saved, left) => {
  const held = { paymentId: "card", amount: "5.00", refunds: [] as { submissionId: string }[] };
  const ids: string[] = [];
  const { sheet } = await refundKeptTip(
    "card",
    [held],
    (_paymentId, { submissionId }) => {
      ids.push(submissionId);
      const replayed = held.refunds.some((refund) => refund.submissionId === submissionId);
      const reaches = saved || ids.length > 1;
      if (reaches && !replayed) {
        held.refunds.push({ submissionId, ...completedTip });
        held.amount = (Number(held.amount) - 2).toFixed(2);
      }
      if (ids.length === 1) throw new TypeError("disconnected");
      return json({ refund: { state: "completed" }, replayed });
    },
    false,
    null,
    "2",
  );
  const press = async (find: () => Element | null | undefined) => {
    await vi.waitFor(() => expect(find()).toBeTruthy());
    pastEarlyPress();
    await userEvent.click(find()!);
  };
  await press(() => sheet().querySelector("[data-close]"));
  await press(() =>
    [...sheet().querySelectorAll("wt-button")].find((b) => words(b) === `Refund €${left}`),
  );
  await press(() =>
    sheet().querySelector("till-numeric-pad")?.shadowRoot!.querySelector('[data-key="2"]'),
  );
  await press(() => sheet().querySelector("[data-refund-continue]"));
  await vi.waitFor(() => expect(sheet().querySelector("[data-completed]")).toBeTruthy());
  expect([ids.length, new Set(ids).size, held.refunds.length]).toEqual(
    saved ? [2, 2, 2] : [2, 1, 1],
  );
});

it("clears a vanished drawer when refunding an overpayment", async () => {
  const key = "waitron-dashboard-document-printer:drawer";
  localStorage.setItem(key, "bar");
  try {
    const { sheet } = await refundKeptTip(
      "cash",
      [{ paymentId: "card", amount: "5.00" }],
      () => json({ error: { code: "drawer.assignment_changed" } }, 409),
      true,
      [{ id: "bar", name: "Bar" }],
    );
    const field = () =>
      sheet().querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=drawer]");
    await vi.waitFor(() => expect(field()?.error).toBe("That drawer is unavailable."));
    await vi.waitFor(() => expect(field()?.matches(":focus-within")).toBe(true));
    expect(field()?.value).toBe("");
    expect(field()?.options.map((o) => o.value)).toEqual(["none"]);
  } finally {
    localStorage.removeItem(key);
  }
});

it("requires a drawer choice and sends a kept tip from two payments in one cash refund", async () => {
  const key = "waitron-dashboard-document-printer:drawer";
  localStorage.removeItem(key);
  try {
    const { sheet, fetcher, refund } = await refundKeptTip(
      "cash",
      [
        { paymentId: "first", amount: "2.00" },
        { paymentId: "second", amount: "3.00" },
      ],
      () => json({ refund: { state: "completed" } }),
      false,
      [{ id: "bar", name: "Bar" }],
    );
    const sends = () => fetcher.mock.calls.filter(([url]) => String(url).endsWith("/refunds"));
    expect(sends()).toHaveLength(0);
    const field = sheet().querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox[name=drawer]",
    )!;
    expect(field.error).toBe("Choose where the cash comes from.");
    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
    pastEarlyPress();
    await userEvent.click(refund());
    await vi.waitFor(() => expect(words(sheet())).toContain("Give the customer €5.00 in cash."));
    expect(sends()).toHaveLength(1);
    expect(String(sends()[0]![0])).toContain("/first/refunds");
    expect(JSON.parse(String(sends()[0]![1]!.body))).toMatchObject({
      drawer: "bar",
      split: true,
      keptTip: true,
      tipAmount: "5.00",
      cashInstead: true,
    });
    expect(localStorage.getItem(key)).toBe("bar");
  } finally {
    localStorage.removeItem(key);
  }
});

it("says what SumUp had already returned when a tip's card refund fails for that", async () => {
  const { sheet } = await refundKeptTip("card", [{ paymentId: "card", amount: "5.00" }], () =>
    json({ refund: { state: "failed", returned: "130.00" } }),
  );
  await vi.waitFor(() => expect(words(sheet())).toContain("SumUp shows €130.00 already refunded."));
  expect(words(sheet())).not.toContain("Nothing was refunded");
  expect(words(sheet())).not.toContain("No money was refunded");
});

const refusedElsewhere = () =>
  json({ error: { code: "tender.refunded_elsewhere", params: { money: "130.00" } } }, 409);

it("says only what SumUp had already returned when a tip's cash refund is refused for that", async () => {
  const { sheet } = await refundKeptTip(
    "cash",
    [{ paymentId: "card", amount: "5.00" }],
    refusedElsewhere,
  );
  await vi.waitFor(() => expect(words(sheet())).toContain("SumUp shows €130.00 already refunded."));
  expect(words(sheet())).not.toContain("Nothing was refunded");
  expect(sheet().querySelector(".form-message")).toBeNull();
});

it("says why a tip's cash refund was refused for anything else", async () => {
  const { sheet } = await refundKeptTip("cash", [{ paymentId: "card", amount: "5.00" }], () =>
    json({ error: { code: "server.waiting_sales" } }, 503),
  );
  await vi.waitFor(() => expect(words(sheet())).toContain("Nothing was refunded"));
  expect(words(sheet().querySelector(".form-message"))).toBe("No box is taking sales right now.");
});

it("keeps SumUp's refusal beside the cash to hand over when only part of a tip went back", async () => {
  const { sheet, fetcher } = await refundKeptTip(
    "cash",
    [
      { paymentId: "first", amount: "3.00" },
      { paymentId: "second", amount: "2.00" },
    ],
    (paymentId) =>
      paymentId === "first" ? json({ refund: { state: "completed" } }) : refusedElsewhere(),
  );
  await vi.waitFor(() => expect(words(sheet())).toContain("Give the customer €3.00 in cash."));
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/refunds"))).toHaveLength(2);
  expect(words(sheet().querySelector(".form-message"))).toBe(
    "SumUp shows €130.00 already refunded.",
  );
});

it("a tip refund the box refuses for want of the right asks for a manager again after Cancel, says a wrong PIN, and pays on the right one", async () => {
  const refuse = (code: string, status = 403) => json({ error: { code } }, status);
  const answers = [
    refuse("authorization.not_permitted"),
    refuse("authorization.not_permitted"),
    refuse("pin.invalid", 401),
    json({ refund: { state: "completed" } }),
  ];
  const { sheet, fetcher, refund } = await refundKeptTip(
    "cash",
    [{ paymentId: "card", amount: "5.00" }],
    () => answers.shift()!,
  );
  const approval = () =>
    (sheet().getRootNode() as ShadowRoot).querySelector("till-supervisor-override-dialog");
  await expect.poll(() => approval()?.authorizers).toEqual([manager]);
  approval()!.dispatchEvent(new CustomEvent("override-cancel"));
  await expect.poll(approval).toBeNull();
  pastEarlyPress();
  await userEvent.click(refund());
  await expect.poll(approval).not.toBeNull();
  const approve = (pin: string) =>
    approval()!.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "manager", pin } }),
    );
  approve("0000");
  await expect.poll(() => approval()!.shadowRoot!.textContent).toContain(t("override.pin_invalid"));
  approve("1234");
  await vi.waitFor(() => expect(words(sheet())).toContain("Give the customer €5.00 in cash."));
  expect(approval()).toBeNull();
  const pins = fetcher.mock.calls
    .filter(([url]) => String(url).endsWith("/refunds"))
    .map(([, init]) => JSON.parse(String(init!.body)).override?.pin);
  expect(pins).toEqual([undefined, undefined, "0000", "1234"]);
});

const give = (amount: string) => `Give the customer ${amount} in cash.`;
const check = (amount: string) => `Check that the customer has their ${amount} in cash.`;

/** `answers` holds the box's `replayed` for each send in turn, or "lost" for one whose answer never came. */
it.each<[string, "tip" | "overpaid", string[], (boolean | "lost")[], string[]]>([
  ["a tip paid at the first send", "tip", ["5.00"], [false], [give("€5.00")]],
  ["a tip the box had paid", "tip", ["5.00"], ["lost", true], [check("€5.00")]],
  ["an overpayment the box had paid", "overpaid", ["5.00"], ["lost", true], [check("€5.00")]],
  ["a tip the box had not paid", "tip", ["5.00"], ["lost", false], [give("€5.00")]],
  [
    "a first part it had paid and a new second",
    "tip",
    ["3.00", "2.00"],
    ["lost", true, false],
    [give("€2.00"), check("€3.00")],
  ],
  [
    "a new first part and a second it had paid",
    "overpaid",
    ["3.00", "2.00"],
    [false, "lost", true],
    [give("€3.00"), check("€2.00")],
  ],
])(
  "asks staff to hand over only the cash not already paid: %s",
  async (_name, type, amounts, answers, lines) => {
    const left = [...answers];
    const { sheet } = await refundKeptTip(
      "cash",
      amounts.map((amount, i) => ({ paymentId: `part-${i}`, amount })),
      () => {
        const replayed = left.shift();
        if (replayed === "lost") throw new TypeError("disconnected");
        return json({ replayed, refund: { state: "completed" } });
      },
      type === "overpaid",
    );
    if (answers.includes("lost")) {
      await vi.waitFor(() => expect(sheet().querySelector("[data-lost]")).toBeTruthy());
      pastEarlyPress();
      await userEvent.click(sheet().querySelector<HTMLElement>("[data-send-again]")!);
    }
    await vi.waitFor(() => expect(sheet().querySelector("[data-completed]")).toBeTruthy());
    expect(left).toEqual([]);
    expect(words(sheet()).match(/(Give|Check) .+? in cash\./g)).toEqual(lines);
  },
);

const tipRefundScenarios = [
  "limited",
  "cash",
  "card",
  "manual",
  "approval",
  "approval-error",
  "retry",
  "lost",
  "ordinary",
  "refresh",
  "refused-list",
  "refused-balance",
  "cancel-lost",
  "offline-back",
  "offline-cancel",
  "server-lost",
  "gateway-lost",
  "expired",
  "stale",
];
it.each(tipRefundScenarios)(
  "refunds only the remaining kept shares grouped by payment (%s)",
  async (mode) => {
    const lostAnswer = mode === "lost" || mode === "server-lost" || mode === "gateway-lost";
    if (lostAnswer) await pageAt(1024, 844);
    if (mode === "cancel-lost") await pageAt(390, 844);
    const offline = mode.startsWith("offline");
    const manual = mode === "manual" || mode === "offline-back";
    const destination = manual || offline || mode === "card" ? "card" : "cash";
    let resume!: () => void;
    const sending = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const retrying =
      mode === "retry" || lostAnswer || mode === "cancel-lost" || mode.startsWith("refused");
    let failed = false;
    const keptAt = "2026-12-01T21:41:00Z";
    const share = (paymentId: string, refundable: string) => ({
      paymentId,
      amount: refundable,
      remaining: refundable,
      refundable,
      pending: "0.00",
      keptAt,
      keptBy: "Ana",
      refunds: [],
    });
    const twoCards = mode === "card";
    const limited = mode === "limited";
    const tip = transactionRow({
      type: "tip",
      transactionId: "tip:order",
      workingOrderId: "order",
      amount: "5.00",
      keptTips: twoCards
        ? [share("card", "5.00")]
        : [share("cash", "3.00"), share("card", "1.50"), share("card", "0.50")],
    });
    const { el, fetcher } = await mount(
      findBillApi(async ({ pathname }) => {
        if (pathname.endsWith("options")) return json(billOptions);
        if (pathname === "/api/bills") return json(listPage([]));
        if (pathname.startsWith("/api/adjustment-approvers"))
          return mode === "approval-error" ? json({}, 500) : json([manager]);
        if (
          failed &&
          (mode === "refused-list" ||
            (mode === "refused-balance" && pathname.endsWith("/payments")))
        )
          return json({}, 500);
        if (pathname.endsWith("/payments"))
          return json({
            outstanding: "0.00",
            tips: mode === "ordinary" ? "11.00" : "5.00",
            keeps: [{ at: keptAt, by: "Ana", amount: "5.00" }],
            total: twoCards ? "19.00" : "10.00",
            received: twoCards ? "24.00" : "10.00",
            refundDestinations: {
              overpaid: [],
              keptTip: [
                {
                  method: "cash",
                  maximum: failed ? "2.00" : limited ? "4.00" : "5.00",
                  available: true,
                  reason: null,
                  ...(failed || twoCards
                    ? { paymentId: "card" }
                    : {
                        shares: [
                          { paymentId: "cash", amount: "3.00" },
                          { paymentId: "card", amount: limited ? "1.00" : "2.00" },
                        ],
                      }),
                },
                {
                  method: "card",
                  paymentId: "card",
                  maximum: twoCards ? "5.00" : limited ? "1.00" : "2.00",
                  available: true,
                  reason: null,
                },
              ],
            },
            status: "settled",
            payments: (twoCards ? ["older", "card"] : ["cash", "card"]).map((id) => ({
              id,
              method: id === "cash" ? "cash" : "card",
              entry: id === "cash" ? null : manual ? "manual" : "reader",
              state: "received",
              refundNeeds: mode.startsWith("approval")
                ? { inCash: "sale.refund", tipInCash: "sale.refund" }
                : undefined,
              ...(id === "older"
                ? { keptTip: "0.00", applied: "12.00", tip: "0.00" }
                : id === "cash"
                  ? { keptTip: "3.00", applied: "0.00", tip: "3.00" }
                  : twoCards
                    ? { keptTip: "5.00", applied: "7.00", tip: "5.00" }
                    : {
                        keptTip: "2.00",
                        applied: "10.00",
                        tip: mode === "ordinary" ? "8.00" : "2.00",
                      }),
              receivedAt: id === "older" ? "2026-12-01T21:40:00Z" : keptAt,
              refunds: [],
            })),
          });
        if (offline && (failed || pathname.endsWith("/refunds")))
          throw new TypeError("disconnected");
        if (pathname.endsWith("/refunds") && mode === "expired")
          return json({ error: { code: "session.required" } }, 401);
        if (pathname.endsWith("/refunds") && mode === "stale")
          return json({ error: { code: "bill.refund_exceeds_payment" } }, 422);
        if (mode === "cash" && pathname.endsWith("/cash/refunds")) await sending;
        if (retrying && pathname.endsWith("/card/refunds") && !failed) {
          failed = true;
          tip.keptTips![0]!.refundable = "0.00";
          tip.keptTips![0]!.remaining = "0.00";
          if (mode === "gateway-lost") return json({ error: { code: "server.unavailable" } }, 503);
          if (mode === "server-lost") return json({ error: { code: "server.internal" } }, 500);
          if (mode === "lost" || mode === "cancel-lost") throw new TypeError("disconnected");
          return json({ refund: { state: "failed" } });
        }
        if (pathname.endsWith("/refunds")) {
          if (mode === "refresh") failed = true;
          return json({ refund: { state: "completed" } });
        }
        if (mode === "refresh" && failed) return json({}, 500);
        return json({ ...listPage([tip]), dates: resolvedDates });
      }),
    );
    el.capabilities = ["take-cash", "integrated-card-payment", "hand-keyed-card-payment"];
    sizeActionsAsTheTill(el);
    await ready(el);
    await userEvent.click(row(el, "tip:order"));
    const sheet = () => el.shadowRoot!.querySelector("wt-step-sheet[data-tip]");
    await vi.waitFor(() => expect(sheet()?.querySelector("wt-menu-row")).toBeTruthy());
    await slidIn(slideOf(sheet()!).sheet);
    expect(
      [...sheet()!.querySelectorAll("wt-menu-row")]
        .filter((r) => r.label === "€5.00 kept as tip")
        .map((r) => r.description),
    ).toEqual([expect.stringMatching(/^.+ 22:41 · by Ana$/)]);
    expect(words(sheet()?.querySelector("h2"))).toBe("T3");
    const logout = vi.fn();
    el.addEventListener("give-back-signed-out", logout);
    if (mode === "ordinary") {
      expect(words(sheet()?.querySelector(".bill-order-totals"))).toContain("€21.00");
      const [cash, card] = sheet()!.querySelectorAll("wt-menu-row");
      expect(card!.description).toContain("Includes €6.00 tip");
      expect(cash!.description).not.toContain("Includes");
    }
    expect(words(sheet()?.querySelector("[slot=footer]"))).toBe("Close Refund €5.00");
    expect(
      sheet()!.querySelector<HTMLElement>("[slot=footer] [variant=primary]")!.offsetHeight,
    ).toBe(52);
    holdPressClock();
    pastEarlyPress();
    await userEvent.click(sheet()!.querySelector<HTMLElement>("[slot=footer] [variant=primary]")!);
    expect(words(sheet()?.querySelector("h2"))).toBe("Refund method");
    expect(words(sheet()?.querySelector("[slot=heading]"))).toContain("Refund · €5.00");
    if (mode === "card") {
      await userEvent.click(
        sheet()!.querySelector<HTMLElement>("[slot=footer] [variant=primary]")!,
      );
      expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/refunds"))).toHaveLength(
        0,
      );
      expect(words(sheet()?.querySelector("h2"))).toBe("Refund method");
      pastEarlyPress();

      await userEvent.click(sheet()!.shadowRoot!.querySelector<HTMLElement>("[part=back]")!);
      await el.updateComplete;
      expect(words(sheet()?.querySelector("h2"))).toBe("T3");
      pastEarlyPress();
      await userEvent.click(
        sheet()!.querySelector<HTMLElement>("[slot=footer] [variant=primary]")!,
      );
    }
    const tiles = [...sheet()!.querySelectorAll<HTMLElement>("[data-way]")];
    expect(tiles.map((tile) => tile.dataset.way)).toEqual(["cash", "card"]);
    expect(tiles[0]).toHaveProperty("selected", true);
    expect(words(sheet())).not.toContain("A cash refund needs");
    expect(words(sheet())).toContain(limited ? "Refund €4.00" : "Refund €5.00");
    if (destination === "card") await userEvent.click(tiles[1]!);
    const label = limited
      ? "Refund €4.00"
      : destination === "cash" || twoCards
        ? "Refund €5.00"
        : "Refund €2.00";
    expect(words(sheet())).toContain(label);
    expect(words(sheet()?.querySelector("[slot=footer]"))).toContain(label);
    pastEarlyPress();
    await userEvent.click(
      [...sheet()!.querySelectorAll("wt-button")].find((b) => words(b) === label)!,
    );
    if (offline) {
      const leave = () =>
        sheet()!.querySelector<HTMLElement>(manual ? "[data-terminal-back]" : "[data-close]");
      await vi.waitFor(() => expect(leave()).toBeTruthy());
      expect.soft(leave()!.offsetHeight).toBe(52);
      failed = true;
      await userEvent.click(leave()!);
      await vi.waitFor(() =>
        expect(sheet()?.querySelector(".form-message")?.textContent).toContain(
          "The box did not answer.",
        ),
      );
      expect(leave()).toBeNull();
      expect(words(sheet())).not.toContain("Refund €");
      failed = false;
      pastEarlyPress();
      await userEvent.click(sheet()!.querySelector<HTMLElement>("[data-check-again]")!);
      await vi.waitFor(() => expect(words(sheet())).toContain("Refund €5.00"));
      pastEarlyPress();
      await userEvent.click(
        sheet()!.querySelector<HTMLElement>("[slot=footer] [variant=primary]")!,
      );
      await userEvent.click(sheet()!.querySelector<HTMLElement>('[data-way="card"]')!);
      expect(words(sheet())).toContain(label);
      expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/refunds"))).toHaveLength(
        manual ? 0 : 1,
      );
      return;
    }
    if (mode === "manual") {
      await vi.waitFor(() => expect(sheet()?.querySelector("[data-terminal]")).toBeTruthy());
      const record = () => sheet()!.querySelector<HTMLElement>("[data-record]")!;
      pastEarlyPress();
      await userEvent.click(record());
      expect(sheet()!.querySelector("[data-terminal-error]")).toBeTruthy();
      sheet()!
        .querySelector("wt-switch")!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
      await el.updateComplete;
      pastEarlyPress();
      await userEvent.click(record());
    }
    if (mode === "approval-error") {
      await expect
        .poll(() => sheet()?.querySelector("wt-form-actions")?.error)
        .toBe("Could not read who can approve this.");
      return;
    }
    if (mode === "approval") {
      const approval = () => el.shadowRoot!.querySelector("till-supervisor-override-dialog");
      await vi.waitFor(() => expect(approval()).toBeTruthy());
      expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/refunds"))).toHaveLength(
        0,
      );
      approval()!.dispatchEvent(
        new CustomEvent("override-confirm", { detail: { personId: "manager", pin: "1234" } }),
      );
    }
    if (mode === "cash") {
      try {
        expect(sheet()).toHaveProperty("busy", true);
        for (const button of sheet()!.querySelectorAll("wt-button"))
          expect(button).toHaveProperty("loading", words(button) === label);
      } finally {
        resume();
      }
    }
    if (mode === "expired") {
      await vi.waitFor(() => expect(logout).toHaveBeenCalledOnce());
      return;
    }
    if (mode === "stale") {
      await vi.waitFor(() => expect(words(sheet())).toContain("The refundable tip has changed."));
      expect(getComputedStyle(sheet()!.querySelector(".form-message")!).marginTop).toBe("16px");
      return;
    }
    if (mode.startsWith("refused")) {
      await vi.waitFor(() =>
        expect(words(sheet()?.querySelector(".form-message"))).toContain("The refund failed"),
      );
      expect(words(sheet())).toContain("Give the customer €3.00 in cash.");
      return;
    }
    if (mode === "cancel-lost") {
      await vi.waitFor(() => expect(sheet()?.querySelector("[data-lost]")).toBeTruthy());
      expect(sheet()?.querySelector("wt-form-actions")?.hasAttribute("stacked")).toBe(true);
      await userEvent.click(sheet()!.querySelector<HTMLElement>("[data-close]")!);
      await vi.waitFor(() => expect(words(sheet())).toContain("Give the customer €3.00 in cash."));
      return;
    }
    if (lostAnswer) {
      await vi.waitFor(() => expect(sheet()?.querySelector("[data-lost]")).toBeTruthy());
      expect(words(sheet()?.querySelector("[data-lost]"))).toContain("€2.00");
      expect(sheet()?.querySelector("wt-form-actions")).toHaveProperty(
        "error",
        expect.stringContaining("The box did not answer"),
      );
      expect(getComputedStyle(sheet()!.querySelector("[data-lost] .total")!).fontWeight).toBe(
        "600",
      );
      expect(sheet()?.querySelector("wt-form-actions")?.hasAttribute("stacked")).toBe(false);
      expect(requests(fetcher)).toHaveLength(1);
      pastEarlyPress();
      await userEvent.click(sheet()!.querySelector<HTMLElement>("[data-send-again]")!);
    } else if (retrying) {
      const retry = () =>
        [...sheet()!.querySelectorAll("wt-button")].find((b) => words(b) === "Refund €2.00");
      await vi.waitFor(() => expect(retry()).toBeTruthy());
      expect(words(sheet()?.querySelector("[data-outcome]"))).toContain("€3.00 refunded in cash");
      pastEarlyPress();
      await userEvent.click(retry()!);
      pastEarlyPress();
      await userEvent.click(retry()!);
    }
    await vi.waitFor(() => expect(requests(fetcher)).toHaveLength(mode === "retry" ? 3 : 2));
    await vi.waitFor(() => expect(sheet()?.querySelector("[data-completed]")).toBeTruthy());
    const outcome = words(sheet()?.querySelector("[data-outcome]"));
    if (destination === "cash")
      expect(outcome).toContain(
        `Give the customer ${mode === "retry" ? "€2.00" : limited ? "€4.00" : "€5.00"} in cash.`,
      );
    else
      expect(outcome).toContain(
        mode === "manual"
          ? "€2.00 refunded on the separate card terminal"
          : "€5.00 refunded on the card",
      );
    if (mode === "manual") {
      const notices = fetcher.mock.calls
        .filter(([url]) => String(url).endsWith("/terminal-refund"))
        .map(([, init]) => JSON.parse(String(init?.body)) as { amount?: string | null });
      expect(notices).toEqual(expect.arrayContaining([{ amount: "2.00" }, { amount: null }]));
    }
    const payouts = fetcher.mock.calls
      .filter(([url]) => String(url).endsWith("/refunds"))
      .map(([url, init]) => ({
        payment: String(url).split("/").at(-2),
        ...(JSON.parse(String(init?.body)) as Record<string, unknown>),
      }));
    for (const payout of payouts) expect(payout).toHaveProperty("keptTip", true);
    if (mode === "approval")
      for (const payout of payouts)
        expect(payout).toMatchObject({ override: { personId: "manager", pin: "1234" } });
    if (lostAnswer) expect(payouts[2]).toEqual(payouts[1]);
    if (mode === "manual") expect(payouts[0]).toHaveProperty("manualConfirmed", true);
    expect(payouts.map((p) => p.payment)).toEqual(
      retrying ? ["cash", "card", "card"] : destination === "cash" ? ["cash", "card"] : ["card"],
    );
    expect(payouts.at(-1)).toMatchObject({
      appliedAmount: "0.00",
      tipAmount: twoCards ? "5.00" : limited ? "1.00" : "2.00",
      submissionId: expect.any(String),
    });
    expect(payouts.at(-1)).toHaveProperty("payment", "card");
    if (destination === "cash") {
      expect(payouts[0]).toMatchObject({ appliedAmount: "0.00", tipAmount: "3.00" });
      expect(payouts[1]).toHaveProperty("cashInstead", true);
    } else expect(payouts[0]).not.toHaveProperty("cashInstead");
  },
);

/** What the row and the window's first line say of an open overpaid bill. */
async function openOverpaidWords(facts: Partial<TransactionRow> = {}) {
  const { el } = await mount(
    findBillApi(async ({ pathname }) => {
      if (pathname.endsWith("options")) return json(billOptions);
      if (pathname === "/api/bills") return json(listPage([]));
      if (pathname.endsWith("/payments"))
        return json({
          status: "placed",
          total: "10.00",
          overpaid: "5.00",
          tips: "0.00",
          payments: [
            {
              id: "cash",
              method: "cash",
              state: "received",
              receivedAt: "2026-11-30T21:41:00Z",
              applied: "15.00",
              tip: "0.00",
              entry: null,
              refundable: { applied: "15.00", tip: "0.00" },
              refunds: [],
              refundableWithoutOwing: "5.00",
            },
          ],
        });
      return json({
        ...listPage([
          transactionRow({
            type: "overpaid",
            transactionId: "overpaid:order",
            issuedAt: "2026-12-01T02:59:59.999Z",
            tableName: "T3",
            businessDay: "2026-11-30",
            invoiceNumber: "A/1022",
            workingOrderId: "order",
            amount: "5.00",
            ...facts,
          }),
        ]),
        dates: resolvedDates,
      });
    }),
  );
  await ready(el);
  const item = row(el, "overpaid:order");
  const rowWords = words(item.querySelector("[data-way]"));
  await userEvent.click(item);
  const line = () => el.shadowRoot!.querySelector("[data-tip] .bill-order-totals p");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-tip] dl")).toBeTruthy());
  return { row: rowWords, window: words(line()) };
}

it("says only Not decided, and names only the receipt, for an overpaid bill the day close did not issue", async () => {
  expect(await openOverpaidWords()).toEqual({
    row: "Mon 30 Nov · Not decided",
    window: "Mon 30 Nov · receipt A/1022",
  });
});

it("says only Not decided for an open overpaid bill whose receipt the day close issued, and says so in its window", async () => {
  expect(await openOverpaidWords({ issuedAtDayClose: true })).toEqual({
    row: "Mon 30 Nov · Not decided",
    window: "Mon 30 Nov · receipt A/1022, issued when the day closed",
  });
});

const decisionCases = [
  "Keep €5.00 as tip",
  "Refund €2.00",
  "beside an advance",
  "all in advances",
  "refused",
  "already refunded",
  "lost",
  "no permission",
  "on account",
  "partial",
  "no cash",
];
it.each(decisionCases)(
  "decides a day-closed overpayment separately from an ordinary tip: %s",
  async (label) => {
    const partial = label === "partial" || label === "no cash";
    const inAdvances = { "beside an advance": "4.00", "all in advances": "9.00" }[label];
    let gone = false;
    let kept = false;
    let answer!: (response: Response) => void;
    let loseAnswer!: (error: Error) => void;
    const { el, fetcher } = await mount(
      findBillApi(async ({ pathname }) => {
        if (pathname.endsWith("options")) return json(billOptions);
        if (pathname === "/api/bills") return json(listPage([]));
        if (pathname.endsWith("/payments"))
          return json({
            status: "settled",
            saleId: "sale-1",
            total: "10.00",
            overpaid: partial ? "3.00" : inAdvances ? "9.00" : "5.00",
            ...(inAdvances && { overpaidInAdvances: inAdvances }),
            refundDestinations: inAdvances !== "9.00" && {
              keptTip: [],
              overpaid: partial
                ? [
                    {
                      method: "cash",
                      paymentId: "cash",
                      maximum: "3.00",
                      available: true,
                      reason: null,
                    },
                  ]
                : [
                    {
                      method: "cash",
                      maximum: "5.00",
                      available: true,
                      reason: null,
                      shares: [
                        { paymentId: "cash", amount: "3.00" },
                        { paymentId: "card", amount: "2.00" },
                      ],
                    },
                    {
                      method: "card",
                      paymentId: "card",
                      maximum: "2.00",
                      available: true,
                      reason: null,
                    },
                  ],
            },
            tips: "1.00",
            payments: ["cash", "card"].map((method) => ({
              id: method,
              method,
              state: "received",
              receivedAt: "2026-12-01T21:41:00Z",
              applied: "5.00",
              hasTicket: label === "on account",
              held: method === "cash" ? "3.00" : "2.00",
              tip: method === "cash" ? "0.00" : "1.00",
              entry: method === "card" ? "reader" : null,
              refundable: { applied: "5.00", tip: method === "cash" ? "0.00" : "1.00" },
              refunds:
                partial && method === "card"
                  ? [
                      {
                        state: "completed",
                        appliedAmount: "2.00",
                        tipAmount: "0.00",
                        createdAt: "2026-12-01T21:42:00Z",
                        completedAt: "2026-12-01T21:43:00Z",
                        by: "Pat",
                      },
                    ]
                  : [],
              refundableWithoutOwing: partial && method === "card" ? "1.00" : "3.00",
            })),
          });
        if (pathname.endsWith("/keep-as-tip")) {
          if (label === "lost" || label === "refused" || label === "already refunded")
            return new Promise<Response>((resolve, reject) => {
              answer = resolve;
              loseAnswer = reject;
            });
          kept = true;
          return json({});
        }
        if (pathname.endsWith("/refunds")) return json({ refund: { state: "completed" } });
        if (gone) return json({ ...listPage([]), dates: resolvedDates });
        const type = kept ? "tip" : "overpaid";
        return json({
          ...listPage([
            transactionRow({
              type,
              ...(kept ? {} : { closedAtDayClose: true as const, issuedAtDayClose: true as const }),
              transactionId: type + ":order",
              issuedAt: "2026-12-01T02:59:59.999Z",
              tableName: partial ? null : "T3",
              businessDay: "2026-11-30",
              invoiceNumber: "A/1022",
              workingOrderId: "order",
              amount: partial ? "3.00" : "5.00",
            }),
          ]),
          dates: resolvedDates,
        });
      }),
    );
    el.permissions = label === "no permission" ? [] : ["payment.take"];
    el.capabilities = label === "no cash" ? [] : ["take-cash", "integrated-card-payment"];
    await ready(el);
    const item = row(el, "overpaid:order");
    expect(words(item.querySelector("[data-way]"))).toContain(
      "Not decided, closed at the end of the day",
    );
    expect(words(item.querySelector('[data-tag][tone="danger"]'))).toBe("Overpaid");
    await userEvent.click(item);
    const sheet = () => el.shadowRoot!.querySelector("wt-step-sheet[data-tip]");
    await vi.waitFor(() => expect(sheet()?.querySelector("dl")).toBeTruthy());
    const totals = words(sheet()!.querySelector("dl"));
    expect(totals).toContain("Tip €1.00");
    if (partial) {
      if (label === "no cash") expect(words(sheet())).toContain("This device cannot refund cash.");
      expect(totals).toContain("Paid €14.00");
      const returned = [...sheet()!.querySelectorAll("wt-menu-row")].at(-1)!;
      expect(returned.label).toBe("Refunded to the card");
      expect(returned.description).toMatch(/22:43 · by Pat$/);
      expect(returned.value).toBe("−€2.00");
      expect(words(sheet())).not.toContain("Not decided");
      return;
    }
    expect(words(sheet())).not.toContain("Not decided");
    expect(words(sheet())).toContain("€16.00");
    expect(words(sheet())).toContain("receipt A/1022, issued when the day closed");
    expect(words(item)).toContain("Mon 30 Nov");
    expect(words(sheet())).toContain("Mon 30 Nov");
    const keepButton = () =>
      sheet()?.querySelector<HTMLElement & { loading: boolean }>("[data-keep-as-tip]");
    if (inAdvances) {
      expect(totals).toContain("Overpaid €9.00");
      expect([...sheet()!.querySelectorAll(".tip-actions wt-button")].map(words)).toEqual(
        inAdvances === "4.00" ? ["Refund €5.00", "Keep €5.00 as tip"] : [],
      );
      return;
    }
    if (label === "no permission" || label === "on account") {
      expect(keepButton()).toBeNull();
      expect(words(sheet())).toContain("Refund €5.00");
      return;
    }
    if (label === "refused" || label === "lost" || label === "already refunded") {
      pastEarlyPress();
      await userEvent.click(keepButton()!);
      await vi.waitFor(() =>
        expect(requests(fetcher, "/api/working-orders/order/overpaid/keep-as-tip")).toHaveLength(1),
      );
      expect(keepButton()?.loading).toBe(true);
      if (label === "lost") {
        loseAnswer(new TypeError("Failed to fetch"));
        await vi.waitFor(() => expect(words(sheet())).toContain("Check again"));
        expect(words(sheet())).toContain("The box did not answer.");
        expect(keepButton()).toBeNull();
      } else if (label === "already refunded") {
        gone = true;
        answer(json({ error: { code: "working_order.not_open" } }, 409));
        await vi.waitFor(() =>
          expect(sheet()?.querySelector('.form-message[role="alert"]')?.textContent).toContain(
            "What this bill was paid over its total has changed.",
          ),
        );
        expect(sheet()!.querySelector(".tip-actions wt-button")).toBeNull();
        await userEvent.click(sheet()!.querySelector<HTMLElement>('[slot="cancel"]')!);
        await vi.waitFor(() => expect(sheet()).toBeNull());
      } else {
        answer(json({ error: { code: "bill.overpaid_changed" } }, 409));
        await vi.waitFor(() =>
          expect(requests(fetcher, "/api/working-orders/order/payments")).toHaveLength(2),
        );
        await vi.waitFor(() => expect(words(sheet())).toContain("Refund €5.00"));
        expect(words(sheet()!.querySelector('.form-message[role="alert"]'))).toContain(
          "What this bill was paid over its total has changed.",
        );
        expect(keepButton()).toBeTruthy();
      }
      return;
    }
    const actions = [...sheet()!.querySelectorAll(".tip-actions wt-button")];
    expect(getComputedStyle(sheet()!.querySelector(".tip-actions")!).rowGap).toBe("8px");
    expect(actions.map((button) => button.getBoundingClientRect().width)).toEqual(
      Array(2).fill(actions[0]!.getBoundingClientRect().width),
    );
    expect(words(sheet())).toContain("Refund €5.00");
    const keep = label.startsWith("Keep");
    if (!keep) {
      pastEarlyPress();
      await userEvent.click(sheet()!.querySelector<HTMLElement>(".tip-actions wt-button")!);
      await userEvent.click(sheet()!.querySelector<HTMLElement>('[data-way="card"]')!);
      expect(words(sheet()!.querySelector("[slot=footer] [data-left]"))).toContain("€3.00");
    }
    pastEarlyPress();
    await userEvent.click(
      [...sheet()!.querySelectorAll("wt-button")].find((b) => words(b) === label)!,
    );

    const suffix = keep ? "/order/overpaid/keep-as-tip" : "/card/refunds";
    const request = () => fetcher.mock.calls.find(([url]) => String(url).endsWith(suffix));
    await vi.waitFor(() => expect(request()).toBeTruthy());
    const body = JSON.parse(String(request()![1]?.body)) as Record<string, unknown>;
    if (keep) {
      expect(body.overpaid).toBe("5.00");
      await vi.waitFor(() =>
        expect(words(row(el, "tip:order").querySelector("[data-tag]"))).toBe("Tip"),
      );
      expect(sheet()).toBeNull();
    } else {
      expect(body).toMatchObject({ overpaid: true, appliedAmount: "2.00", tipAmount: "0.00" });
      expect(body).not.toHaveProperty("keptTip");
    }
  },
);

type BookingAnswer = { rows?: TransactionRow[]; upcoming?: unknown[]; total?: number };
async function searched(answer: (url: URL) => BookingAnswer, language = "en-GB") {
  const mounted = await mount(
    findBillApi(async (url) => {
      if (url.pathname.endsWith("options")) return json(billOptions);
      if (url.pathname === "/api/bookings/booking-1")
        return json({ booking: foundBooking(), authorizers: [] });
      if (url.pathname.endsWith("/cancel")) return new Response(null, { status: 204 });
      if (url.pathname === "/api/bills") return json(listPage([], 0));
      const { rows = [], upcoming, total = rows.length } = answer(url);
      return json({ ...listPage(rows, total), dates: null, ...(upcoming && { upcoming }) });
    }),
    language,
  );
  await vi.waitFor(() => expect(requests(mounted.fetcher)).toHaveLength(1));
  await type(mounted.el, "marta");
  await vi.waitFor(() =>
    expect(requests(mounted.fetcher).at(-1)!.searchParams.get("q")).toBe("marta"),
  );
  await vi.waitFor(() =>
    expect(mounted.el.shadowRoot!.querySelector("[data-list-loading]")).toBeNull(),
  );
  return mounted;
}
const bookingRows = (el: Screen) => [
  ...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button[data-booking]"),
];
const headings = (el: Screen) => [...el.shadowRoot!.querySelectorAll(".order")].map(words);

it("lists bookings to come above the bills, under Coming up and Past, and counts both", async () => {
  const { el } = await searched(() => ({
    rows: [transactionRow({ amountMatch: null })],
    upcoming: [
      upcomingBooking(),
      upcomingBooking({ id: "booking-2", partySize: 1, tableName: null }),
    ],
  }));
  expect(bookingRows(el).map((each) => [...each.children].map(words).filter(Boolean))).toEqual([
    ["Sat 9 Jan", "Marta Ruiz", "Booking · 21:00 · 4 guests", "Terrace 3"],
    ["Sat 9 Jan", "Marta Ruiz", "Booking · 21:00 · 1 guest"],
  ]);
  expect(headings(el)).toEqual(["Coming up", "Past"]);
  expect(topBar(el).subtitle).toBe("3 found");
  expect(bookingRows(el)[1]!.getBoundingClientRect().bottom).toBeLessThan(
    row(el).getBoundingClientRect().top,
  );
  const weight = (node: Element) => getComputedStyle(node.querySelector(".place")!).fontWeight;
  expect(weight(bookingRows(el)[0]!)).toBe(weight(row(el)));
});

it.each(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "words the bookings to come in %s",
  async (language) => {
    const { el } = await searched(
      () => ({ rows: [transactionRow()], upcoming: [upcomingBooking()] }),
      language,
    );
    expect(t("find_page.coming_up")).not.toBe(t("find_page.coming_up", "en-GB"));
    expect(headings(el)).toEqual([t("find_page.coming_up"), t("find_page.past")]);
    expect(words(bookingRows(el)[0]!.querySelector(".way"))).toBe(
      `${t("found_booking.title")} · 21:00 · ${t("floor.job_guests").replace("{n}", "4")}`,
    );
  },
);

it("shows bookings with no bill found, with neither a heading nor the empty message", async () => {
  const { el } = await searched(() => ({ upcoming: [upcomingBooking()] }));
  expect(bookingRows(el)).toHaveLength(1);
  expect(headings(el)).toEqual([]);
  expect(el.shadowRoot!.querySelector("[data-list-empty]")).toBeNull();
  expect(topBar(el).subtitle).toBe("1 found");
});

it("keeps Matching the amount over the bills when bookings are found too", async () => {
  const { el } = await searched(() => ({
    rows: [transactionRow({ amountMatch: "amount" })],
    upcoming: [upcomingBooking()],
  }));
  expect(headings(el)).toEqual(["Coming up", "Matching the amount"]);
});

it("keeps the bookings on Show more, and drops them with the next search", async () => {
  const { el } = await searched((url) => {
    if (url.searchParams.get("q") !== "marta") return { rows: [transactionRow()] };
    return url.searchParams.get("page") === "0"
      ? { rows: [transactionRow()], total: 51, upcoming: [upcomingBooking()] }
      : { rows: [transactionRow({ transactionId: "sale-2" })], total: 51 };
  });
  el.shadowRoot!.querySelector<HTMLElement>("[data-list-more]")!.click();
  await vi.waitFor(() => expect(shown(el)).toHaveLength(2));
  expect(bookingRows(el)).toHaveLength(1);
  await type(el, "ruiz");
  await vi.waitFor(() => expect(headings(el)).toEqual(["Newest first"]));
  expect(bookingRows(el)).toHaveLength(0);
});

it("opens a booking's window, and reads the results again once it was cancelled", async () => {
  let gone = false;
  const { el, fetcher } = await searched(() => ({
    rows: [transactionRow()],
    ...(!gone && { upcoming: [upcomingBooking()] }),
  }));
  bookingRows(el)[0]!.click();
  const dialog = await vi.waitFor(() => {
    const found = el.shadowRoot!.querySelector("till-found-booking-dialog");
    expect(found?.shadowRoot!.querySelector("dl")).toBeTruthy();
    return found!;
  });
  const reads = requests(fetcher).length;
  gone = true;
  pastEarlyPress();
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-booking-cancel]")!.click();
  await vi.waitFor(() => expect(bookingRows(el)).toHaveLength(0));
  expect(el.shadowRoot!.querySelector("till-found-booking-dialog")).toBeNull();
  expect(requests(fetcher)).toHaveLength(reads + 1);
  expect(shown(el)).toHaveLength(1);
});

it("shows a saved sale in Basque with its venue date and amount", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-16T08:00:00Z"));
  const { el } = await mount(
    answering([
      transactionRow({ type: "sale", amount: "43.50", issuedAt: "2026-10-14T22:30:00Z" }),
    ]),
    "eu-ES",
  );
  await ready(el);
  const sale = row(el);
  expect(words(sale.querySelector("[data-way]"))).toContain(t("find_page.card", "eu-ES"));
  expect(words(sale.querySelector("[data-way]"))).not.toContain(t("find_page.card", "en-GB"));
  expect(words(sale.querySelector("[data-time]"))).toBe(formatRelativeDay(1, "eu-ES"));
  expect(words(sale.querySelector("[data-amount]"))).toBe("43,50 €");
});
