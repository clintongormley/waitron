import { paidOrder } from "./order-detail-dialog.test-fixture.js";
import { getCountryPack } from "@waitron/country-packs";
import { page, userEvent } from "vitest/browser";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { formatRecentMinute } from "@waitron/shared";
import { LiveData, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { cleanupWidgets, expectNoA11yViolations, mountWidget, type Theme } from "./test-helpers.js";

import { codeMessage } from "../i18n/codes.js";
import { allergenLabel } from "../i18n/domain.js";
import { en, es } from "../i18n/strings.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { OrderDetailDto, OrderInvoiceReferenceDto, OrderRowDto } from "../api/orders-api.js";
import "./order-detail-dialog.js";
import type { OrderDetailDialog } from "./order-detail-dialog.js";

const detail: OrderDetailDto = {
  row: {
    kind: "bill",
    id: "bill-1",
    at: "2026-09-30T12:00:00Z",
    orderNumber: 12,
    label: null,
    partyId: "party-1",
    partyName: "Rosa",
    tables: ["Table 5"],
    counter: false,
    saleId: "sale-1",
    invoiceNumber: "A/12",
    invoiceType: "F2",
    correctives: ["R/2"],
    status: "left_without_paying",
    credited: "in_part",
    total: "30.00",
    stillOwed: "15.00",
    staff: [],
    departedAt: "2026-09-30T13:00:00Z",
  },
  timeZone: "UTC",
  guest: {},
  lines: [
    {
      lineNo: 1,
      name: "Soup",
      variantName: "Large",
      quantity: "1.000",
      total: "10.00",
      listUnitPrice: "12.00",
      creditedTo: "staff-id",
      creditedToName: "Ana",
      sentNutrition: null,
      sent: true,
    },
  ],
  invoices: [
    {
      kind: "invoice",
      number: "A/12",
      saleId: "00000000-0000-4000-8000-000000000001",
      issueDay: "2026-09-30",
      issuedAt: "2026-09-30T12:30:00Z",
      total: "30.00",
      rungBy: "Luis",
    },
    {
      kind: "corrective",
      number: "R/2",
      saleId: "00000000-0000-4000-8000-000000000002",
      issueDay: "2026-09-30",
      issuedAt: "2026-09-30T13:30:00Z",
      total: "-15.00",
      rungBy: "Luis",
    },
  ],
  tenders: [{ method: "cash", amount: "10.00", tip: "1.00" }],
  payments: [
    {
      method: "card",
      state: "received",
      applied: "5.00",
      tip: "0.00",
      createdAt: "2026-09-30T12:15:00Z",
      refunds: [
        {
          method: "card",
          applied: "2.00",
          tip: "0.00",
          state: "received",
          reason: "Wrong card",
          createdAt: "2026-09-30T12:20:00Z",
        },
      ],
    },
  ],
  party: {
    name: "Rosa",
    guestCount: 2,
    openedAt: "2026-09-30T12:00:00Z",
    closedAt: "2026-09-30T14:00:00Z",
    openedBy: "Ana",
    closedBy: "Luis",
    tables: ["Table 5"],
  },
  departure: {
    recordedAt: "2026-09-30T13:00:00Z",
    reason: "Forgot wallet",
    recordedBy: "Ana",
    authorizedBy: "Luis",
    amount: "30.00",
  },
  reprints: [
    {
      requestedAt: "2026-09-30T15:00:00Z",
      personId: "laura",
      personName: "Laura",
      printerName: "Bar printer",
    },
  ],
  deliveries: null,
  invoicePdfDownloads: [],
  reissue: null,
  discounts: [],
  takenOffByBox: [],
};

afterEach(() => {
  cleanupWidgets();
  setLocale(receivedLocale);
});

it("labels only the guest dish Online and leaves an unknown sender blank", async () => {
  setLocale("en-GB");
  const staff = detail.lines[0]!;
  const shown: OrderDetailDto = {
    ...detail,
    lines: [
      staff,
      { ...staff, lineNo: 2, name: "Fish", creditedTo: null, online: true },
      { ...staff, lineNo: 3, name: "Rice", creditedTo: null },
      { ...staff, lineNo: 4, name: "Bread", creditedTo: "unknown-id", creditedToName: null },
    ],
  };
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api: { getOrder: async () => shown, liveData: new LiveData() } as unknown as DashboardApi,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Fish"));
  const items = [...el.shadowRoot!.querySelectorAll("li")].map((row) => row.textContent);
  expect(items.filter((text) => text.includes("Online"))).toEqual([
    expect.stringContaining("Fish"),
  ]);
  expect(items.filter((text) => text.includes("Served by"))).toEqual([
    expect.stringMatching(/Soup.*Served by Ana/),
    expect.stringMatching(/Bread.*Served by Unknown person/),
  ]);
});

it.each([false, true])(
  "shows who opened and finished a guest party (day close %s)",
  async (dayClose) => {
    setLocale("en-GB");
    const shown: OrderDetailDto = {
      ...detail,
      party: {
        ...detail.party!,
        openedBy: null,
        openedByCustomer: true,
        closedBy: null,
        closedAutomatically: true,
        ...(dayClose ? { closedAtDayClose: true } : {}),
      },
      invoices: [{ ...detail.invoices[0]!, rungBy: null, closedByBox: true }],
    };
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api: { getOrder: async () => shown, liveData: new LiveData() } as unknown as DashboardApi,
      orderId: "bill-1",
    });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Rosa"));
    const party = [...el.shadowRoot!.querySelectorAll("h3")].find(
      (h) => h.textContent === t("orders.detail.party"),
    )!.parentElement!;
    expect(party.textContent).toContain("by Online. Closed:");
    expect(party.textContent!.trim()).toMatch(
      dayClose ? /14:00 when the day closed$/ : /by Online$/,
    );
  },
);

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "shows the table close time and who finished it independently of the receipt in %s",
  async (locale) => {
    setLocale(locale);
    for (const dayClose of [true, false]) {
      const shown: OrderDetailDto = {
        ...detail,
        party: {
          ...detail.party!,
          closedBy: "Anna",
          ...(dayClose ? { closedAtDayClose: true } : {}),
        },
      };
      const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
        api: { getOrder: async () => shown, liveData: new LiveData() } as unknown as DashboardApi,
        orderId: "bill-1",
      });
      await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Rosa"));
      const party = [...el.shadowRoot!.querySelectorAll("h3")].find(
        (h) => h.textContent === t("orders.detail.party"),
      )!.parentElement!;
      const closed = formatRecentMinute("2026-09-30T14:00:00Z", locale, { timeZone: "UTC" });
      const closing = dayClose
        ? fill("orders.detail.when_day_closed", { closed })
        : fill("orders.detail.closed_by", { closed, name: "Anna" });
      expect(party.textContent!.trim()).toContain("14:00");
      expect(party.textContent!.trim().endsWith(closing)).toBe(true);
      cleanupWidgets();
    }
  },
);

it("names the box only on the invoice it closed", async () => {
  setLocale("en-GB");
  const shown: OrderDetailDto = {
    ...detail,
    invoices: [
      { ...detail.invoices[0]!, rungBy: null, closedByBox: true },
      { ...detail.invoices[1]!, rungBy: null },
    ],
  };
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api: { getOrder: async () => shown, liveData: new LiveData() } as unknown as DashboardApi,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("R/2"));
  const rows = [...el.shadowRoot!.querySelectorAll("li")].map((row) => row.textContent);
  expect(rows.filter((text) => text.includes("The box, at the day close"))).toEqual([
    expect.stringContaining("A/12"),
  ]);
});

it("names the box on a bill the day close left unpaid", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  vi.setSystemTime(new Date("2026-10-05T12:00:00Z"));
  setLocale("en-GB");
  const shown: OrderDetailDto = {
    ...detail,
    departure: { ...detail.departure!, recordedBy: null, authorizedBy: null, closedByBox: true },
  };
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api: { getOrder: async () => shown, liveData: new LiveData() } as unknown as DashboardApi,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Copies"));
  const departure = [...el.shadowRoot!.querySelectorAll("h3")].find(
    (h) => h.textContent === t("orders.detail.departure"),
  )!.parentElement!;
  expect(departure.querySelector("p")!.textContent!.trim()).toBe(
    "30 Sep 13:00 · €30.00 · The box, at the day close",
  );
});

it("shows the bill's items, invoices, payments, party, departure and copies", async () => {
  setLocale("en-GB");
  const api = {
    getOrder: vi.fn().mockResolvedValue({
      ...detail,
      tenders: [
        {
          ...detail.tenders[0]!,
          refunds: [{ ...detail.payments[0]!.refunds[0]!, method: "cash", reason: "Cold soup" }],
        },
      ],
      payments: [
        ...detail.payments,
        { ...detail.payments[0]!, method: "cash", applied: "10.00", tip: "1.00", refunds: [] },
      ],
    }),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
    mayReprint: () => true,
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  const words = el.shadowRoot!.textContent!;
  expect(words.replace(/\s/g, "")).toContain("Original€30.00Difference−\u2060€15.00Total€15.00");
  for (const value of [
    "Soup (Large)",
    "Ana",
    "A/12",
    "R/2",
    "Cash",
    "Wrong card",
    "Rosa",
    "Table 5",
    "Forgot wallet",
    "Luis",
    "Laura",
    "Bar printer",
  ])
    expect(words).toContain(value);
  expect(
    [...el.shadowRoot!.querySelectorAll("li")].some(
      (row) => row.textContent?.includes("Cash") && row.textContent.includes("Cold soup"),
    ),
  ).toBe(true);
  expect(api.getOrder).toHaveBeenCalledWith("bill-1");
});

it("reads a vegan dish's saved labels and a vegan extra's the same", async () => {
  const diets = [["vegan"], ["vegan", "vegetarian", "no_meat", "no_fish"]];
  const api = {
    getOrder: vi.fn().mockResolvedValue({
      ...detail,
      lines: diets.map((dietaryDeclarations, at) => ({
        ...detail.lines[0]!,
        lineNo: at + 1,
        sentNutrition: { allergens: {}, dietaryDeclarations },
      })),
    }),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  const labels = (["vegan", "vegetarian", "no_meat", "no_fish"] as const)
    .map((label) => t(`editor.diet.${label}`))
    .join(", ");
  expect(
    [...el.shadowRoot!.querySelectorAll("[data-sent-nutrition]")].map((node) =>
      node.lastElementChild!.textContent!.trim().replace(/\s+/g, " "),
    ),
  ).toEqual([`${t("product.dietary_info")}: ${labels}`, `${t("product.dietary_info")}: ${labels}`]);
});

it.each(["en-GB", "es-ES", "eu-ES"])(
  "shows saved declarations and their review state in %s",
  async (locale) => {
    setLocale(locale);
    const snapshots = [
      {
        allergens: { gluten: { kinds: ["wheat"] }, milk: {} },
        dietaryDeclarations: ["vegetarian"],
      },
      { allergens: {}, dietaryDeclarations: [] },
      { allergens: null, dietaryDeclarations: ["vegan"] },
      null,
    ];
    const api = {
      getOrder: vi.fn().mockResolvedValue({
        ...detail,
        lines: snapshots.map((sentNutrition, at) => ({
          ...detail.lines[0]!,
          lineNo: at + 1,
          sentNutrition,
        })),
      }),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el, host } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
    });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
    const nutrition = [...el.shadowRoot!.querySelectorAll("[data-sent-nutrition]")].map(
      (node) => node.textContent!,
    );
    expect(nutrition).toHaveLength(4);
    if (locale === "eu-ES") {
      expect(nutrition[0]).toContain("Glutena duten zerealak (Garia)");
      expect(nutrition[0]).toContain("Begetarianoa");
    }
    expect(nutrition[0]).toContain(t("orders.detail.recorded_when_sent"));
    expect(nutrition[0]).toContain(allergenLabel("gluten", { kinds: ["wheat"] }));
    expect(nutrition[0]).toContain(allergenLabel("milk", {}));
    expect(nutrition[0]).toContain(t("editor.diet.vegetarian"));
    expect(nutrition[1]).toContain(t("editor.nutrition.contains_none"));
    expect(nutrition[2]).toContain(t("editor.allergens_unreviewed"));
    expect(nutrition[2]).toContain(t("editor.diet.vegan"));
    expect(nutrition[3]).toContain(t("orders.detail.sent_not_recorded"));
    expect(nutrition[3]).not.toContain(t("orders.detail.recorded_when_sent"));
    const body = el
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector<HTMLElement>(".body")!;
    await vi.waitFor(() =>
      expect(body.tabIndex).toBe(body.scrollHeight > body.clientHeight ? 0 : -1),
    );
    await expectNoA11yViolations(host);
  },
);

it.each([
  ["R5", "en-GB", "Replacement receipt correction"],
  ["R4", "en-GB", "Replacement invoice correction"],
  ["R5", "es-ES", "Corrección de ticket por sustitución"],
  ["R4", "es-ES", "Corrección de factura por sustitución"],
  ["R5", "ca-ES", "Correcció de tiquet per substitució"],
  ["R4", "ca-ES-valencia", "Correcció de factura per substitució"],
] as const)(
  "names an %s replacement as Find a bill does, in %s",
  async (invoiceType, locale, words) => {
    setLocale(locale);
    const replacement: OrderDetailDto["invoices"][number] = {
      ...detail.invoices[0]!,
      kind: "replacement",
      invoiceType,
      number: "R/3",
      saleId: "00000000-0000-4000-8000-000000000003",
      issueDay: "2026-10-01",
    };
    const api = {
      getOrder: vi.fn().mockResolvedValue({
        ...detail,
        invoices: [detail.invoices[0]!, replacement],
      }),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
      canInspectInvoices: true,
    });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("R/3"));
    const invoices = [...el.shadowRoot!.querySelectorAll("li")]
      .map((item) => item.textContent!.replace(/\s+/g, " ").trim())
      .filter((text) => text.includes("R/3"));
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatch(new RegExp(`^${words} R/3 `));
    const link = [...el.shadowRoot!.querySelectorAll("a")].find(
      (item) => item.textContent === "R/3",
    );
    expect(link?.getAttribute("href")).toBe(
      "/invoices/from/2026-10-01/to/2026-10-01/invoice/00000000-0000-4000-8000-000000000003",
    );
  },
);

it.each(["en-GB", "es-ES"])(
  "names the full invoice a receipt was made into, its customer and its credit, in %s",
  async (locale) => {
    setLocale(locale);
    const strings = locale === "es-ES" ? es : en;
    const api = {
      getOrder: vi.fn().mockResolvedValue({
        ...detail,
        reissue: {
          invoice: { ...reissuedInvoice, number: "FF/12", customer: "Acme SL" },
          credit: { ...reissuedCredit, number: "FS/140", replacement: null },
        },
      }),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
    });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("FF/12"));
    const shown = [...el.shadowRoot!.querySelectorAll("li")]
      .map((item) => item.textContent!.replace(/\s+/g, " ").trim())
      .filter((text) => text.includes("FF/12"));
    expect(shown).toEqual([
      strings["orders.detail.reissued"]
        .replace("{invoice}", "FF/12")
        .replace("{customer}", "Acme SL")
        .replace("{credit}", "FS/140"),
    ]);
    expect(el.shadowRoot!.querySelector("[data-reissue] a")).toBeNull();
  },
);

const reissuedInvoice: OrderInvoiceReferenceDto = {
  number: "F/12",
  saleId: "00000000-0000-4000-8000-000000000012",
  issueDay: "2026-08-31",
};
const reissuedCredit: OrderInvoiceReferenceDto = {
  number: "R/140",
  saleId: "00000000-0000-4000-8000-000000000140",
  issueDay: "2026-09-01",
};
const creditReplacement: OrderInvoiceReferenceDto = {
  number: "R/7",
  saleId: "00000000-0000-4000-8000-000000000007",
  issueDay: "2026-10-01",
};

it("pairs both boxes’ invoices with their own credits, refund target last", async () => {
  const pair = (number: string, credit: string) => ({
    invoice: { ...reissuedInvoice, number, customer: "Acme SL" },
    credit: { ...reissuedCredit, number: credit, replacement: null },
  });
  const api = {
    getOrder: vi.fn().mockResolvedValue({
      ...detail,
      otherReissues: [pair("F/1", "FS/1")],
      reissue: pair("NX/1", "NS/1"),
    }),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("NX/1"));
  expect(
    [...el.shadowRoot!.querySelectorAll("[data-reissue]")].map((row) => row.textContent),
  ).toEqual([expect.stringMatching(/F\/1.*FS\/1/s), expect.stringMatching(/NX\/1.*NS\/1/s)]);
});

it.each(["en-GB", "es-ES"])(
  "names the credit's replacement beside the credit, in %s",
  async (locale) => {
    setLocale(locale);
    const strings = locale === "es-ES" ? es : en;
    const api = {
      getOrder: vi.fn().mockResolvedValue({
        ...detail,
        reissue: {
          invoice: { ...reissuedInvoice, number: "FF/12", customer: "<Acme SL>" },
          credit: { ...reissuedCredit, number: "FS/140", replacement: creditReplacement },
        },
      }),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
      canInspectInvoices: true,
    });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("FF/12"));
    const shown = [...el.shadowRoot!.querySelectorAll("li")]
      .map((item) => item.textContent!.replace(/\s+/g, " ").trim())
      .filter((text) => text.includes("FF/12"));
    expect(shown).toEqual([
      strings["orders.detail.reissued_credit_replaced"]
        .replace("{invoice}", "FF/12")
        .replace("{customer}", "<Acme SL>")
        .replace("{credit}", "FS/140")
        .replace("{replacement}", "R/7"),
    ]);
    const links = [...el.shadowRoot!.querySelectorAll("[data-reissue] a")];
    expect(links.map((link) => link.textContent)).toEqual(["FF/12", "FS/140", "R/7"]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/invoices/from/2026-08-31/to/2026-08-31/invoice/00000000-0000-4000-8000-000000000012",
      "/invoices/from/2026-09-01/to/2026-09-01/invoice/00000000-0000-4000-8000-000000000140",
      "/invoices/from/2026-10-01/to/2026-10-01/invoice/00000000-0000-4000-8000-000000000007",
    ]);
  },
);

it.each([
  ["en-GB", null],
  ["es-ES", null],
  ["en-GB", "R/7"],
  ["es-ES", "R/7"],
])(
  "says a full invoice was invoiced to another customer, not made from a receipt, in %s (credit replaced by %s)",
  async (locale, replacement) => {
    setLocale(locale);
    const strings = locale === "es-ES" ? es : en;
    const api = {
      getOrder: vi.fn().mockResolvedValue({
        ...detail,
        reissue: {
          moved: true,
          invoice: { ...reissuedInvoice, customer: "Lighthouse Supplies SA" },
          credit: {
            ...reissuedCredit,
            replacement: replacement === null ? null : creditReplacement,
          },
        },
      }),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
    });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("F/12"));
    const shown = [...el.shadowRoot!.querySelectorAll("li")]
      .map((item) => item.textContent!.replace(/\s+/g, " ").trim())
      .filter((text) => text.includes("F/12"));
    const words =
      replacement === null
        ? strings["orders.detail.moved"]
        : strings["orders.detail.moved_credit_replaced"].replace("{replacement}", replacement);
    expect(shown).toEqual([
      words
        .replace("{invoice}", "F/12")
        .replace("{customer}", "Lighthouse Supplies SA")
        .replace("{credit}", "R/140"),
    ]);
  },
);

it.each([
  ["en-GB", null],
  ["es-ES", null],
  ["en-GB", "R/7"],
  ["es-ES", "R/7"],
])(
  "says a full invoice was invoiced again with its customer's corrected details, not moved, in %s (credit replaced by %s)",
  async (locale, replacement) => {
    setLocale(locale);
    const strings = locale === "es-ES" ? es : en;
    const api = {
      getOrder: vi.fn().mockResolvedValue({
        ...detail,
        reissue: {
          correctedDetails: true,
          invoice: { ...reissuedInvoice, customer: "Harbour Foods Ltd" },
          credit: {
            ...reissuedCredit,
            replacement: replacement === null ? null : creditReplacement,
          },
        },
      }),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
    });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("F/12"));
    const shown = [...el.shadowRoot!.querySelectorAll("li")]
      .map((item) => item.textContent!.replace(/\s+/g, " ").trim())
      .filter((text) => text.includes("F/12"));
    const words =
      replacement === null
        ? strings["orders.detail.details_corrected"]
        : strings["orders.detail.details_corrected_credit_replaced"].replace(
            "{replacement}",
            replacement,
          );
    expect(shown).toEqual([
      words
        .replace("{invoice}", "F/12")
        .replace("{customer}", "Harbour Foods Ltd")
        .replace("{credit}", "R/140"),
    ]);
  },
);

it("draws no full-invoice line for a receipt never made one", async () => {
  setLocale("en-GB");
  const api = {
    getOrder: vi.fn().mockResolvedValue(detail),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("A/12"));
  expect(el.shadowRoot!.textContent).not.toContain(en["orders.detail.reissued"].split(":")[0]!);
});

it("keeps the historical declaration block off an unsent line", async () => {
  const api = {
    getOrder: vi
      .fn()
      .mockResolvedValue({ ...detail, lines: [{ ...detail.lines[0]!, sent: false }] }),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  expect(el.shadowRoot!.querySelector("[data-sent-nutrition]")).toBeNull();
});

it("keeps the deferred amount on a reopened bill beside its actual payment", async () => {
  setLocale("en-GB");
  const order = {
    ...detail,
    row: { ...detail.row, status: "open" },
    tenders: [{ method: "deferred", amount: "25.00", tip: "0.00" }],
  };
  const api = {
    liveData: new LiveData(),
    getOrder: async () => order,
    getOrderMoney: async () => ({ ...paidOrder().balance, received: "30.00", payments: [] }),
  } as unknown as DashboardApi;
  vi.spyOn(api, "getOrderMoney");
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  expect(api.getOrderMoney).not.toHaveBeenCalled();
  expect(el.shadowRoot!.textContent).toContain("Deferred payment €25.00");
  expect(el.shadowRoot!.textContent).toContain("Card €5.00");
});

it("names a deferred closure as still to be paid, with no card and no tip", async () => {
  setLocale("en-GB");
  const closed = {
    ...detail,
    row: { ...detail.row, status: "deferred_payment" as const, stillOwed: null },
    tenders: [{ method: "deferred", amount: "30.00", tip: "0.00" }],
    payments: [],
  };
  const api = {
    getOrder: vi.fn().mockResolvedValue(closed),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  const payments = [...el.shadowRoot!.querySelectorAll("section")].find(
    (section) => section.querySelector("h3")?.textContent === "Payments",
  )!;
  const words = payments.textContent!.replace(/\s+/g, " ").trim();
  expect(words).toContain("Deferred payment");
  expect(words).not.toContain("Card");
  expect(words).not.toContain("Tip");
});

it.each([
  ["en-GB", "Full invoice", "Customer"],
  ["es-ES", "Factura completa", "Cliente"],
])("shows a filed F1's saved recipient in %s", async (locale, label, customer) => {
  setLocale(locale);
  const filed = {
    ...detail,
    invoices: [
      {
        ...detail.invoices[0]!,
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Mary Sample",
          countryCode: "ES",
          address: "2 Main Street, 08860 Castelldefels, Barcelona, Spain",
        },
      },
    ],
  };
  const api = {
    getOrder: vi.fn().mockResolvedValue(filed),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("A/12"));
  const words = el.shadowRoot!.textContent!;
  for (const value of [
    label,
    customer,
    "Mary Sample",
    "12345678Z",
    "2 Main Street, 08860 Castelldefels, Barcelona, Spain",
  ])
    expect(words).toContain(value);
});

it.each([
  ["en-GB", "Issuer address"],
  ["es-ES", "Domicilio fiscal del emisor"],
])("shows a filed F1's saved taxpayer domicile in %s", async (locale, label) => {
  setLocale(locale);
  const filed = {
    ...detail,
    invoices: [
      {
        ...detail.invoices[0]!,
        invoiceType: "F1" as const,
        taxpayerDomicile: "8 Market Street, 28014 Madrid, Madrid, Spain",
      },
    ],
  };
  const api = {
    getOrder: vi.fn().mockResolvedValue(filed),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("A/12"));
  expect(el.shadowRoot!.textContent).toContain(label);
  expect(el.shadowRoot!.textContent).toContain("8 Market Street, 28014 Madrid, Madrid, Spain");
});

it.each([
  ["en-GB", "Payments", "Card", /Tip\s€0\.50/],
  ["es-ES", "Pagos", "Tarjeta", /Propina\s0,50\s€/],
])("shows a bill payment's tip beside its amount in %s", async (locale, heading, card, tip) => {
  setLocale(locale);
  const tipped = {
    ...detail,
    payments: [{ ...detail.payments[0]!, applied: "5.00", tip: "0.50" }],
  };
  const api = {
    getOrder: vi.fn().mockResolvedValue(tipped),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  const payments = [...el.shadowRoot!.querySelectorAll("section")].find(
    (section) => section.querySelector("h3")?.textContent === heading,
  )!;
  const line = [...payments.querySelectorAll("li")].find((item) =>
    item.textContent!.includes(card),
  )!;
  expect(line.textContent!.replace(/\s+/g, " ")).toMatch(tip);
});

it.each([
  ["en-GB", "cash", "Payments", /^Booking payment\s€500\.00 · /],
  ["es-ES", "outside_waitron", "Pagos", /^Pago de la reserva\s500,00\s€ · /],
] as const)(
  "names a booking payment taken off the bill as one, in %s and paid by %s",
  async (locale, method, heading, label) => {
    setLocale(locale);
    const booked = {
      ...detail,
      payments: [{ ...detail.payments[0]!, method, booking: true, applied: "500.00", refunds: [] }],
    };
    const api = {
      getOrder: vi.fn().mockResolvedValue(booked),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
    });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
    const payments = [...el.shadowRoot!.querySelectorAll("section")].find(
      (section) => section.querySelector("h3")?.textContent === heading,
    )!;
    const lines = [...payments.querySelectorAll("li")].map((item) =>
      item.textContent!.replace(/\s+/g, " ").trim(),
    );
    expect(lines.at(-1)).toMatch(label);
  },
);

it.each([
  [
    "en-GB",
    "Payments",
    /Refund\s€5\.00 · Tip refunded\s€0\.50 · Refund completed · Dish never served/,
  ],
  [
    "es-ES",
    "Pagos",
    /Devolución\s5,00\s€ · Propina devuelta\s0,50\s€ · Devolución completada · Dish never served/,
  ],
])("shows a refund's returned tip beside its amount in %s", async (locale, heading, refund) => {
  setLocale(locale);
  const refunded = {
    ...detail,
    payments: [
      {
        ...detail.payments[0]!,
        applied: "5.00",
        tip: "0.50",
        refunds: [
          {
            method: "card",
            applied: "5.00",
            tip: "0.50",
            state: "completed",
            reason: "Dish never served",
            createdAt: "2026-09-30T12:20:00Z",
          },
        ],
      },
    ],
  };
  const api = {
    getOrder: vi.fn().mockResolvedValue(refunded),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  const payments = [...el.shadowRoot!.querySelectorAll("section")].find(
    (section) => section.querySelector("h3")?.textContent === heading,
  )!;
  const line = [...payments.querySelectorAll("li div")].find((item) =>
    item.textContent!.includes("Dish never served"),
  )!;
  expect(line.textContent!.replace(/\s+/g, " ")).toMatch(refund);
});

it.each([
  ["en-GB", "bill", "card", /Card\s€15\.00/, /Refunded in cash\s€5\.00/],
  ["es-ES", "bill", "card", /Tarjeta\s15,00\s€/, /Devuelto en efectivo\s5,00\s€/],
  ["en-GB", "sale", "card", /Card\s€15\.00/, /Refunded in cash\s€5\.00/],
  ["en-GB", "bill", "cash", /Cash\s€15\.00/, /Refund\s€5\.00/],
  ["en-GB", "bill", "cash", /Booking payment\s€15\.00/, /Refunded in cash\s€5\.00/, true],
  ["en-GB", "bill", "outside_waitron", /Booking payment\s€15/, /Refunded in cash\s€5\.00/, true],
] as const)(
  "shows a cash payout in %s for a %s paid by %s",
  async (locale, source, method, charge, payout, booking = undefined) => {
    setLocale(locale);
    const payment: OrderDetailDto["payments"][number] = {
      ...detail.payments[0]!,
      method,
      booking,
      applied: "15.00",
      refunds: [
        {
          ...detail.payments[0]!.refunds[0]!,
          method: "cash",
          applied: "5.00",
          state: "completed",
          reason: "Dish removed",
        },
      ],
    };
    const order: OrderDetailDto = {
      ...detail,
      tenders:
        source === "sale"
          ? [{ method, amount: payment.applied, tip: payment.tip, refunds: payment.refunds }]
          : [],
      payments: source === "bill" ? [payment] : [],
    };
    const api = {
      getOrder: vi.fn().mockResolvedValue(order),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
    });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
    const line = [...el.shadowRoot!.querySelectorAll("li")].find((item) =>
      item.textContent!.includes("Dish removed"),
    )!;
    expect(line?.textContent).toMatch(charge);
    expect(line.querySelector("div")!.textContent).toMatch(payout);
  },
);

// The refunds as the server's finish-party-advances.test.ts reads them for such an order.
it("shows a booking's payment given back partly outside Waitron and partly in cash", async () => {
  setLocale("en-GB");
  const back = { tip: "0.00", state: "completed", reason: "Overpaid", createdAt: "2026-09-30" };
  const order: OrderDetailDto = {
    ...detail,
    payments: [
      {
        ...detail.payments[0]!,
        method: "outside_waitron",
        booking: true,
        note: "Transfer 34",
        applied: "10.00",
        refunds: [
          { ...back, method: "outside_waitron", applied: "8.00" },
          { ...back, method: "cash", applied: "2.00" },
        ],
      },
    ],
  };
  const api = {
    getOrder: vi.fn().mockResolvedValue(order),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Booking payment"));
  const line = [...el.shadowRoot!.querySelectorAll("li")].find((item) =>
    item.textContent!.includes("Booking payment"),
  )!;
  expect(line.textContent).toContain("Note: Transfer 34");
  expect(
    [...line.querySelectorAll("div")].map((row) => row.textContent!.trim().split(/\s*·/)[0]),
  ).toEqual(["Refunded outside Waitron €8.00", "Refunded in cash €2.00"]);
});

it("explains when a bill outside the session's scope cannot be opened", async () => {
  setLocale("en-GB");
  const api = {
    getOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "old-bill",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("That bill was not found"));
});

it("shows the old unit price only when it differs from the charged price", async () => {
  setLocale("en-GB");
  const same = { ...detail, lines: [{ ...detail.lines[0]!, listUnitPrice: "10.00" }] };
  const api = {
    getOrder: vi.fn().mockResolvedValue(same),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  expect(el.shadowRoot!.textContent).not.toContain("was €10.00");
});

const heldDiscount: OrderDetailDto["discounts"][number] = {
  id: "discount-1",
  lines: [],
  target: { kind: "bill" },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  takes: "1.20",
  holds: "yes",
  origin: "given",
  reasonName: "Guest complaint",
};

async function shownDiscounts(shown: OrderDetailDto) {
  const api = {
    getOrder: vi.fn().mockResolvedValue(shown),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  return [...el.shadowRoot!.querySelectorAll("[data-pending-discount]")].map((item) =>
    item.textContent!.replace(/\s+/g, " ").trim(),
  );
}

const heldComp: OrderDetailDto["discounts"][number] = {
  ...heldDiscount,
  id: "discount-2",
  target: { kind: "line", lineId: "line-1" },
  lines: [{ lineId: "line-1", takes: "4.50" }],
  action: "comp",
  percentBp: null,
  takes: "4.50",
};

it("lists an open bill's pending discounts with their names and what they take off", async () => {
  const discounts = [heldDiscount, heldComp];
  setLocale("en-GB");
  expect(await shownDiscounts({ ...detail, discounts })).toEqual([
    "Discount: Guest complaint −\u2060€1.20",
    "Discount: Guest complaint −\u2060€4.50",
  ]);
  cleanupWidgets();
  setLocale("es-ES");
  expect(await shownDiscounts({ ...detail, discounts })).toEqual([
    "Descuento: Guest complaint −1,20 €",
    "Descuento: Guest complaint −4,50 €",
  ]);
});

it("lists nothing beside the items of a bill holding no pending discount", async () => {
  setLocale("en-GB");
  expect(await shownDiscounts(detail)).toEqual([]);
});

it("explains payment states and an unnamed party in Spanish", async () => {
  setLocale("es-ES");
  const translated = {
    ...detail,
    party: { ...detail.party!, name: null },
    payments: [
      {
        ...detail.payments[0]!,
        refunds: [{ ...detail.payments[0]!.refunds[0]!, state: "completed" }],
      },
    ],
  };
  const api = {
    getOrder: vi.fn().mockResolvedValue(translated),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  const words = el.shadowRoot!.textContent!;
  for (const value of [
    "Tarjeta",
    "Pago recibido",
    "Devolución completada",
    "Grupo sin nombre",
    "Comensales: 2",
    "por Luis",
  ])
    expect(words).toContain(value);
  expect(words).not.toContain(" · received");
});

it("shows shapes and retries only the current order after a failed read", async () => {
  setLocale("en-GB");
  let reject!: (error: unknown) => void;
  const getOrder = vi
    .fn()
    .mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      }),
    )
    .mockResolvedValue(detail);
  const api = { getOrder, liveData: new LiveData() } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("wt-placeholder")).toBeTruthy();
  expect(root.querySelector(".first-content-read")!.getBoundingClientRect().width).toBeGreaterThan(
    220,
  );
  reject({ code: "server.internal" });
  await expect.poll(() => root.textContent).toContain("Order details could not be loaded.");
  root.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  const windowRoot = root.querySelector("wt-dialog")!.shadowRoot!;
  await expect.poll(() => windowRoot.activeElement?.matches("h2, [role=heading]")).toBe(true);
  await expect.poll(() => root.textContent).toContain("Soup");
  expect(getOrder).toHaveBeenCalledTimes(2);
  expect(getOrder).toHaveBeenLastCalledWith("bill-1");
});

it("retries the order and list together when only the list is offline", async () => {
  const liveData = new LiveData();
  const getOrder = vi
    .fn()
    .mockResolvedValueOnce(detail)
    .mockRejectedValue({ code: "server.internal" });
  const api = { liveData, getOrder } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.textContent).toContain("Soup");
  const retry = vi.fn().mockResolvedValue(undefined);
  el.listFailure = { unreachable: true, message: "Orders could not be loaded.", retry };
  liveData.refresh();
  const panels = () => root.querySelectorAll("[data-first-read-failed]");
  await expect.poll(() => getOrder.mock.calls.length).toBe(2);
  await el.updateComplete;
  expect(panels()).toHaveLength(1);
  expect(panels()[0]!.textContent).toContain("Can't reach the box.");
  root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(() => getOrder.mock.calls.length).toBe(3);
  expect(retry).toHaveBeenCalledTimes(1);
});

it("clears a failed load's message once the server answers again", async () => {
  setLocale("en-GB");
  const liveData = new LiveData();
  const getOrder = vi.fn().mockRejectedValue({ code: "connection.failed" });
  const api = { getOrder, liveData } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
      "Can't reach the box.",
    ),
  );
  getOrder.mockResolvedValue(detail);
  liveData.refresh();
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});

it.each([
  ["en-GB", "Hake\u00a00.35\u00a0kg"],
  ["es-ES", "Hake\u00a00,35\u00a0kg"],
])("puts counts and measured quantities after the item name in %s", async (locale, measured) => {
  setLocale(locale);
  const first = detail.lines[0]!;
  const fish = { ...first, name: "Hake", variantName: null, unitName: { es: "kg" } };
  const waitronKg = { ...fish, hardwareUnit: "kg" as const };
  const saved = {
    ...detail,
    lines: [
      { ...first, quantity: "2.000" },
      { ...fish, lineNo: 2, quantity: "0.350" },
      { ...fish, lineNo: 3, quantity: "1.000" },
      { ...waitronKg, lineNo: 4, quantity: "0.350" },
    ],
  };
  const api = { getOrder: async () => saved, liveData: new LiveData() } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => {
    const labels = [...el.shadowRoot!.querySelectorAll("section:first-of-type li")].map(
      (line) => line.textContent!.split(" — ")[0],
    );
    expect(labels).toEqual([
      "Soup (Large)\u00a0×\u00a02",
      measured,
      "Hake\u00a01\u00a0kg",
      "Hake\u00a0350\u00a0g",
    ]);
  });
});

for (const locale of ["en-GB", "es-ES"]) {
  for (const theme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      it(`identifies each recorded Single variant in ${locale}/${theme}/${width}`, async () => {
        await page.viewport(width, 900);
        try {
          setLocale(locale);
          const saved = {
            ...detail,
            lines: ["Seagrams Gin", "London Gin"].map((name, index) => ({
              ...detail.lines[0]!,
              lineNo: index + 1,
              name,
              variantName: "Single",
            })),
          };
          const api = {
            getOrder: async () => saved,
            liveData: new LiveData(),
          } as unknown as DashboardApi;
          const { el, host } = await mountWidget<OrderDetailDialog>(
            "dashboard-order-detail-dialog",
            { api, orderId: "bill-1", mayReprint: () => true },
            theme,
          );
          await vi.waitFor(() => {
            const labels = [...el.shadowRoot!.querySelectorAll("section:first-of-type li")].map(
              (line) => line.textContent!.split(" — ")[0],
            );
            expect(labels).toEqual(["Seagrams Gin (Single)", "London Gin (Single)"]);
          });
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `../../__screenshots__/a357/order-detail-${locale}-${theme}-${width}.png`,
          });
        } finally {
          await page.viewport(1280, 768);
        }
      });
    }
  }
}

it("shows a name holding a replacement pattern as it is", async () => {
  setLocale("en-GB");
  const api = {
    getOrder: vi.fn().mockResolvedValue({
      ...detail,
      party: { ...detail.party!, openedBy: "{closed} $& $1" },
    }),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
    mayReprint: () => true,
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  expect(el.shadowRoot!.textContent).toMatch(/by \{closed\} \$& \$1\. Closed: \S/);
});

it("shows a departure reason holding a later placeholder or a replacement pattern as it is", async () => {
  setLocale("en-GB");
  const api = {
    getOrder: vi.fn().mockResolvedValue({
      ...detail,
      departure: { ...detail.departure!, reason: "{recorder} $& $1" },
    }),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
    mayReprint: () => true,
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  expect(el.shadowRoot!.textContent).toContain(
    ": {recorder} $& $1. Recorded by Ana, authorised by Luis.",
  );
});

it("shows a reprinting person's name holding a later placeholder as it is", async () => {
  setLocale("en-GB");
  const api = {
    getOrder: vi.fn().mockResolvedValue({
      ...detail,
      reprints: [{ ...detail.reprints[0]!, personName: "Person {printer}" }],
    }),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
    mayReprint: () => true,
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  expect(el.shadowRoot!.textContent).toContain("copy printed by Person {printer} on Bar printer");
});

it.each(["en-GB", "es-ES"])(
  "shows the separate recipient country on the %s detail screen",
  async (locale) => {
    setLocale(locale);
    const filed = {
      ...detail,
      invoices: [
        {
          ...detail.invoices[0]!,
          invoiceType: "F1",
          recipient: {
            taxId: "B12345674",
            legalName: "Customer Ltd",
            countryCode: "ES",
            address: "2 Main Street, 28013 Madrid, Madrid",
          },
        },
      ],
    };
    const api = {
      getOrder: vi.fn().mockResolvedValue(filed),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
    });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Customer Ltd"));
    expect(el.shadowRoot!.textContent).toContain(getCountryPack("ES")!.countryNames![locale]!);
    expect(el.shadowRoot!.textContent).toContain("2 Main Street, 28013 Madrid");
    expect(el.shadowRoot!.textContent).not.toContain("28013 Madrid, Madrid");
  },
);

it.each(["en-GB", "es-ES"])(
  "shows a French snapshot country in the %s screen language",
  async (locale) => {
    setLocale(locale);
    const filed = {
      ...detail,
      invoices: [
        {
          ...detail.invoices[0]!,
          invoiceType: "F1",
          recipient: {
            taxId: "Passport 123",
            legalName: "Alex Guest",
            countryCode: "FR",
            address: "2 Main Street, Paris",
          },
        },
      ],
    };
    const api = {
      getOrder: vi.fn().mockResolvedValue(filed),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
    });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Alex Guest"));
    expect(el.shadowRoot!.textContent).toContain(
      new Intl.DisplayNames([locale], { type: "region" }).of("FR")!,
    );
    expect(el.shadowRoot!.textContent).toContain("2 Main Street, Paris");
  },
);

it.each([
  ["en-GB", "Passport"],
  ["es-ES", "Pasaporte"],
])("labels a foreign identifier using screen language %s", async (locale, label) => {
  setLocale(locale);
  const filed = {
    ...detail,
    invoices: [
      {
        ...detail.invoices[0]!,
        invoiceType: "F1",
        recipient: {
          taxId: " Ab-09 /xy ",
          identifierType: "passport",
          identifierCountryCode: "FR",
          legalName: "Guest",
          countryCode: "ES",
          address: "2 Main Street, Madrid",
        },
      },
    ],
  };
  const api = {
    getOrder: vi.fn().mockResolvedValue(filed),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain(`${label}:  Ab-09 /xy `));
});

const receivedLocale = currentLocale();

it.each([
  ["F2", "R5", "en-GB", false, "Receipt correction"],
  ["F2", "R1", "en-GB", false, "Invoice correction"],
  ["F1", "R1", "en-GB", false, "Invoice correction"],
  ["F2", "R5", "es-ES", false, "Corrección de ticket"],
  ["F2", "R1", "es-ES", false, "Corrección de factura"],
  ["F2", "R5", "ca-ES", false, "Correcció de tiquet"],
  ["F2", "R1", "ca-ES", false, "Correcció de factura"],
  ["F2", "R5", "en-GB", true, "Cancellation receipt"],
  ["F2", "R1", "en-GB", true, "Cancellation invoice"],
  ["F1", "R1", "en-GB", true, "Cancellation invoice"],
  ["F2", "R5", "es-ES", true, "Ticket de anulación"],
  ["F2", "R1", "es-ES", true, "Factura de anulación"],
  ["F2", "R5", "ca-ES", true, "Tiquet d’anul·lació"],
  ["F2", "R1", "ca-ES", true, "Factura d’anul·lació"],
] as const)(
  "names an %s's corrective by its own type %s in %s (cancellation: %s)",
  async (baseType, invoiceType, locale, cancellation, named) => {
    setLocale(locale);
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api: {
        getOrder: vi.fn().mockResolvedValue({
          ...detail,
          invoices: [
            { ...detail.invoices[0]!, invoiceType: baseType },
            {
              ...detail.invoices[1]!,
              invoiceType,
              ...(cancellation ? { total: "-30.00", cancellation: true } : {}),
            },
          ],
        }),
        liveData: new LiveData(),
      } as unknown as DashboardApi,
      orderId: "bill-1",
    });
    const corrective = () =>
      [...el.shadowRoot!.querySelectorAll("li")].find((item) => item.textContent!.includes("R/2"));
    await vi.waitFor(() => expect(corrective()).toBeDefined());
    expect(corrective()!.textContent!.trim().replace(/\s+/g, " ")).toMatch(
      new RegExp(`^${named} R/2 `),
    );
  },
);

it.each([
  ["F2", "en-GB", "Receipt", "Rung by Luis"],
  ["F2", "es-ES", "Ticket", "por Luis"],
  ["F2", "ca-ES", "Tiquet", "per Luis"],
  ["F1", "en-GB", "Full invoice", "Rung by Luis"],
  ["F1", "es-ES", "Factura completa", "por Luis"],
  ["F1", "ca-ES", "Factura completa", "per Luis"],
] as const)(
  "names the order's own %s document in %s and who rang it up",
  async (invoiceType, locale, named, rungBy) => {
    setLocale(locale);
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api: {
        getOrder: vi.fn().mockResolvedValue({
          ...detail,
          invoices: [{ ...detail.invoices[0]!, invoiceType }],
        }),
        liveData: new LiveData(),
      } as unknown as DashboardApi,
      orderId: "bill-1",
    });
    const own = () =>
      [...el.shadowRoot!.querySelectorAll("li")].find((item) => item.textContent!.includes("A/12"));
    await vi.waitFor(() => expect(own()).toBeDefined());
    const text = own()!.textContent!.trim().replace(/\s+/g, " ");
    expect(text).toMatch(new RegExp(`^${named} A/12 · .* · ${rungBy}$`));
  },
);

it("says who is unknown and leaves out what a bill never recorded", async () => {
  setLocale("en-GB");
  const unknown = t("orders.staff_unknown");
  const api = {
    getOrder: vi.fn().mockResolvedValue({
      ...detail,
      lines: [{ ...detail.lines[0]!, creditedTo: null }],
      invoices: [{ ...detail.invoices[0]!, rungBy: null }],
      party: {
        ...detail.party!,
        tables: [],
        guestCount: null,
        openedBy: null,
        closedAt: null,
        closedBy: null,
      },
      departure: { ...detail.departure!, recordedBy: null, authorizedBy: null },
      reprints: [{ ...detail.reprints[0]!, personName: null }],
    } satisfies OrderDetailDto),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
    mayReprint: () => true,
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  const section = (heading: string) =>
    [...el.shadowRoot!.querySelectorAll("section")].find(
      (s) => s.querySelector("h3")?.textContent === t(heading as never),
    )!.textContent!;
  const words = el.shadowRoot!.textContent!;
  expect(words).not.toContain("Served by");
  expect(words).not.toContain("Rung by");
  expect(words).not.toContain("Luis");
  expect(section("orders.detail.party")).not.toContain("Table 5");
  expect(section("orders.detail.party")).not.toContain("Guests:");
  expect(section("orders.detail.party")).toContain(`by ${unknown}`);
  expect(section("orders.detail.party")).toContain("Opened: ");
  expect(section("orders.detail.party")).not.toMatch(/closed|—/i);
  expect(section("orders.detail.departure").split(unknown).length - 1).toBe(2);
  expect(section("orders.detail.copies")).toContain(unknown);
});

it("says who closed a party when the closer was not recorded", async () => {
  setLocale("en-GB");
  const api = {
    getOrder: vi.fn().mockResolvedValue({
      ...detail,
      party: { ...detail.party!, closedBy: null },
    } satisfies OrderDetailDto),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
    mayReprint: () => true,
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  expect(el.shadowRoot!.textContent).toContain(`14:00 by ${t("orders.staff_unknown")}`);
});

it.each(["ready", "copied", "pending refund", "failed read"])(
  "shows a reopened bill's payments once and only the applicable refund control: %s",
  async (mode) => {
    setLocale("en-GB");
    const { balance } = paidOrder();
    const cash = { ...balance.payments[0]!, method: "cash", applied: "4.30" };
    const payments = mode === "failed read" ? [cash, { ...cash, id: "second" }] : [cash];
    let resolve!: (value: unknown) => void;
    const read = new Promise((done) => {
      resolve = done;
    });
    const api = {
      liveData: new LiveData(),
      getOrder: async () => ({
        ...detail,
        row: { ...detail.row, status: "open", total: "2.50" },
        tenders: payments.map(() => ({ method: "cash", amount: "4.30", tip: "0.00" })),
        payments,
      }),
      getOrderMoney: async () => {
        if (mode === "failed read") throw new Error();
        return read;
      },
    } as unknown as DashboardApi;
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
      permissionContinuation: {
        takeHandOver: () => undefined,
      } as unknown as import("@waitron/dashboard-kit").DashboardPermissionContinuation,
    });
    const root = el.shadowRoot!;
    await expect.poll(() => root.textContent).toContain("Soup");
    const cashRows = () =>
      [...root.querySelectorAll("li")].filter((row) => row.textContent?.includes("Cash"));
    expect.soft(cashRows()).toHaveLength(payments.length);
    expect(root.textContent).not.toContain("Paid before the invoice");
    if (mode === "failed read") {
      await expect.poll(() => root.querySelector("[data-first-read-failed]")).not.toBeNull();
      expect(cashRows()).toHaveLength(2);
      return;
    }
    const pending = {
      id: "pending",
      state: "pending",
      appliedAmount: "1.80",
      tipAmount: "0.00",
      createdAt: detail.row.at,
    };
    resolve({
      ...balance,
      unansweredCopy: mode === "copied",
      total: "2.50",
      refundDestinations: {
        overpaid: [{ method: "cash", paymentId: cash.id, maximum: "1.80", available: true }],
      },
      received: "4.30",
      overpaid: "1.80",
      payments:
        mode !== "pending refund"
          ? payments
          : [{ ...balance.payments[0], applied: "4.30", refunds: [pending] }],
    });
    if (mode === "pending refund") {
      await expect
        .poll(() => root.querySelector("[data-pay-refunding] dd")?.textContent)
        .toBe("−\u2060€1.80");
      expect(root.querySelector("[data-pay-overpaid]")).toBeNull();
    } else {
      await expect
        .poll(() => root.querySelector("[data-pay-overpaid]")?.textContent)
        .toContain("1.80");
    }
    expect(root.querySelector("wt-dialog")!.description).toContain(" · Reopened · ");
    if (mode !== "pending refund") {
      const rows = root.querySelectorAll("wt-menu-row[data-history]");
      expect(rows).toHaveLength(1);
      expect(rows[0]!.shadowRoot!.textContent).toContain("4.30");
    } else expect(root.querySelector("[data-refund-state=pending]")).not.toBeNull();
    expect(root.querySelector("[data-keep-tip]")).toBeNull();
    if (mode === "ready")
      expect(root.querySelector("[data-refund-card]")?.textContent).toContain("Refund €1.80");
    else {
      expect(root.querySelector("[data-refund-card]")).toBeNull();
      if (mode === "pending refund")
        expect(root.querySelector("wt-form-actions")?.textContent).toContain("Check again");
    }
  },
);

it("starts a paid bill with its balance and one payment history and clears both on switching orders", async () => {
  setLocale("en-GB");
  const api = {
    liveData: new LiveData(),
    getOrder: async (id: string) =>
      id === "bill-1"
        ? { ...detail, timeZone: "Europe/Madrid", row: { ...detail.row, status: "paid" } }
        : { ...detail, timeZone: "Europe/Madrid", row: { ...detail.row, id, saleId: null } },
    getOrderMoney: async (id: string) => {
      const { balance } = paidOrder();
      const card = balance.payments[0]!;
      return {
        ...balance,
        timeZone: "Europe/Madrid",
        overpaid: id === "bill-1" ? "5.00" : "0.00",
        payments: [
          {
            ...card,
            cardLast4: "0007",
            refunds: [
              {
                reason: es["sales.overpaid"],
                state: "completed",
                appliedAmount: "2.00",
                tipAmount: "0.00",
                createdAt: detail.row.at,
                completedAt: detail.row.at,
              },
              {
                reason: "Cold soup",
                state: "completed",
                appliedAmount: "1.00",
                tipAmount: "0.00",
                createdAt: detail.row.at,
                completedAt: detail.row.at,
              },
            ],
          },
          {
            ...card,
            id: "booking",
            method: "cash",
            booking: true,
            entry: null,
            note: "Transfer 34",
          },
          { ...card, id: "failed", state: "declined", receivedAt: null },
        ],
      };
    },
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  const root = el.shadowRoot!;
  await expect
    .poll(() => root.querySelector("[data-pay-overpaid]")?.textContent ?? "")
    .toContain("5.00");
  expect(root.querySelector("section [data-history]")?.closest("section")).toBe(
    root.querySelector("section"),
  );
  expect(root.querySelector(".payments h3")?.textContent).toBe("Payments");
  expect(root.querySelector("wt-menu-row")?.label).toContain("0007");
  const booking = [...root.querySelectorAll("wt-menu-row")].find(
    (row) => row.label === "Booking payment",
  );
  expect(booking?.shadowRoot?.textContent).toContain("Note: Transfer 34");
  expect
    .soft(
      [...root.querySelectorAll("wt-menu-row")].some((row) =>
        String(row.description).includes("Reason: Cold soup"),
      ),
    )
    .toBe(true);
  expect.soft(root.querySelector(".payments ul")?.textContent).not.toContain(es["sales.overpaid"]);
  expect.soft(root.querySelector("wt-dialog")!.descriptionSubtitle).toBe(true);
  expect.soft(getComputedStyle(root.querySelector(".payments h3")!).marginTop).toBe("16px");
  expect.soft(root.querySelector('[data-refund-state="declined"]')).toBeTruthy();
  expect(root.querySelector("wt-dialog")!.description).toContain("14:00");
  expect(root.textContent).not.toContain("Wrong card");
  el.orderId = "bill-2";
  await expect.poll(() => root.textContent).toContain("Wrong card");
  expect(root.textContent).toContain("Paid before the invoice");
  expect(root.querySelector("[data-pay-balance], [data-history]")).toBeNull();
});

it("lists the tip a closed bill used and still holds, and offers no way to use it", async () => {
  setLocale("en");
  const paid = paidOrder();
  const at = paid.detail.row.at;
  const [card] = paid.balance.payments;
  const api = {
    liveData: new LiveData(),
    getOrder: async () => paid.detail,
    getOrderMoney: async () => ({
      ...paid.balance,
      overpaid: "0.00",
      received: "28.00",
      tips: "2.00",
      outstanding: "2.00",
      tipToUse: "2.00",
      tipsUsed: [{ id: "used", at, by: "Pat", amount: "1.00" }],
      refundDestinations: undefined,
      payments: [{ ...card!, applied: "28.00", tip: "2.00" }],
    }),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
    permissionContinuation: {
      snapshot: () => ({ permissions: ["payment.take"] }),
      takeHandOver: () => undefined,
    } as unknown as DashboardPermissionContinuation,
  });
  const root = el.shadowRoot!;
  const rows = () => [...root.querySelectorAll("wt-menu-row")].map((row) => row.label);
  await expect.poll(rows).toContain("€1.00 of the tip used for the bill");
  expect(root.querySelector("[data-pay-outstanding] dd")?.textContent).toBe("€2.00");
  const buttons = [...root.querySelectorAll("wt-button")].map((button) =>
    button.textContent?.trim(),
  );
  expect(buttons).toEqual(["Close"]);
});

it("clears a failed balance read when a kept tip arrives without a new order read", async () => {
  const liveData = new LiveData();
  const api = {
    liveData,
    getOrder: async () => ({ ...detail, row: { ...detail.row, status: "paid" } }),
    getOrderMoney: vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue({
        total: "30.00",
        received: "30.00",
        keeps: [{ at: detail.row.at, amount: "5.00", by: "Ana" }],
        tips: "5.00",
        reserved: "0.00",
        outstanding: "0.00",
        overpaid: "0.00",
        payments: [],
      }),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  const root = el.shadowRoot!;
  const failure = () => root.querySelector("[data-first-read-failed]");
  await expect.poll(failure).not.toBeNull();
  expect(root.textContent).toContain("Order details could not be loaded.");
  liveData.invalidate([{ type: "bill_kept_tips", id: "tip" }]);
  await expect.poll(() => root.querySelector("[data-pay-tip-total]")).not.toBeNull();
  expect(root.querySelector("[data-history]")?.closest("ul")).toBeTruthy();
  expect(failure()).toBeNull();
});

it.each([
  "allowed",
  "advance",
  "own part",
  "sign in",
  "remount",
  "reopened",
  "stop",
  "changed",
  "confirmed",
  "no answer",
])("keeps the displayed excess once with payment.take: %s", async (mode) => {
  setLocale("en");
  const direct = ["allowed", "own part", "advance", "no answer"].includes(mode);
  const balance = {
    ...paidOrder().balance,
    ...(mode === "own part" && {
      overpaid: "9.00",
      overpaidInAdvances: "4.00",
      keepAsTip: "5.00",
    }),
    ...(mode === "advance" && { overpaidInAdvances: "5.00", keepAsTip: "5.00" }),
    payments: [],
    refundDestinations: undefined,
  };
  const inAdvances = mode === "own part" ? "4.00" : "0.00";
  const settled = {
    ...balance,
    received: "30.00",
    tips: "5.00",
    overpaid: inAdvances,
    overpaidInAdvances: inAdvances,
    keepAsTip: "0.00",
  };
  const keepOrderOverpayment = vi.fn(async () => {
    if (mode === "confirmed")
      throw { code: "bill.refund_confirmed", params: { provider: "sumup", money: "8.50" } };
    if (mode === "changed") throw Object.assign(new Error(), { code: "bill.overpaid_changed" });
    if (mode === "no answer") throw { code: "connection.timed_out" };
    return settled;
  });
  const api = {
    liveData: new LiveData(),
    getOrder: async () => ({
      ...detail,
      row: { ...detail.row, status: mode === "reopened" && allowed ? "open" : "paid" },
    }),
    getOrderMoney: async () => (keepOrderOverpayment.mock.calls.length ? settled : balance),
    keepOrderOverpayment,
  } as unknown as DashboardApi;
  let allowed = direct;
  let saved: unknown;
  const signIn = vi.fn(async ({ handOver }: { handOver: { value: unknown } }) => {
    if (mode === "stop") return "stopped";
    saved = handOver.value;
    allowed = true;
    if (mode === "remount" || mode === "reopened") el.remove();
    return "signed-in";
  });
  const permissionContinuation = {
    snapshot: () => ({ permissions: allowed ? ["payment.take"] : [] }),
    signIn,
    takeHandOver: (key: string) => {
      if (key !== "orders.settlement") return;
      const value = saved;
      saved = undefined;
      return value;
    },
  };
  const open = () =>
    mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
      mayReprint: () => true,
      permissionContinuation:
        permissionContinuation as unknown as import("@waitron/dashboard-kit").DashboardPermissionContinuation,
    });
  let { el } = await open();
  const button = () => el.shadowRoot!.querySelector<HTMLElement>("[data-keep-tip]");
  await expect.poll(() => button()?.textContent?.trim()).toMatch(/Keep .*5\.00.* as tip/);
  const actions = () => el.shadowRoot!.querySelectorAll("wt-form-actions wt-button");
  expect(actions()).toHaveLength(2);
  button()!.click();
  await el.updateComplete;
  if (direct) expect(signIn).not.toHaveBeenCalled();
  else
    expect(signIn).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "permission_sign_in.keep_tip",
        permission: "payment.take",
      }),
    );
  if (mode === "stop") {
    await expect.poll(() => button()?.hasAttribute("disabled")).toBe(false);
    expect(keepOrderOverpayment).not.toHaveBeenCalled();
    return;
  }
  if (mode === "confirmed") {
    await expect
      .poll(() => el.shadowRoot!.querySelector("wt-form-actions")?.error)
      .toContain("SumUp confirmed the refund of €8.50.");
    return;
  }
  if (mode === "changed") {
    await expect
      .poll(() => el.shadowRoot!.querySelector("wt-form-actions")?.error)
      .toContain("has changed");
    expect(button()).toBeNull();
    expect(actions()).toHaveLength(2);
    expect(actions()[1]?.textContent?.trim()).toBe(t("orders.print_document.title_dialog"));
    expect(actions()[0]?.slot).toBe("cancel");
    return;
  }
  if (mode === "reopened") {
    ({ el } = await open());
    await expect.poll(() => el.shadowRoot!.querySelector(".payments")).not.toBeNull();
    expect(saved).toBeUndefined();
    expect(keepOrderOverpayment).not.toHaveBeenCalled();
    return;
  }
  if (mode === "remount") ({ el } = await open());
  await expect.poll(() => el.shadowRoot!.querySelector("[data-pay-tip-total]")).not.toBeNull();
  expect(button()).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-form-actions")?.error).toBe("");
  expect(keepOrderOverpayment).toHaveBeenCalledExactlyOnceWith(
    "bill-1",
    expect.any(String),
    "5.00",
  );
  if (!direct)
    expect(keepOrderOverpayment.mock.calls[0]).toContain(
      (signIn.mock.calls[0]![0].handOver.value as { submissionId: string }).submissionId,
    );
});

const refundSources = [
  "dashboard",
  "till",
  "failed",
  "sign-in",
  "reopened",
  "unanswered",
  "timed out",
];
it.each(refundSources)("checks a pending %s refund", async (source) => {
  const dashboard = source !== "till";
  const outcome = source === "failed" ? "failed" : "completed";
  const signIn = vi.fn();
  let tillCompleted = false;
  setLocale("en");
  const resolveOrderRefund = vi.fn(async () => {
    if (source === "unanswered") throw { code: "server.internal", status: 502 };
    if (source === "timed out") throw { code: "connection.timed_out" };
    return { outcome };
  });
  const api = {
    liveData: new LiveData(),
    getOrder: async () => ({
      ...detail,
      row: { ...detail.row, status: source === "reopened" ? "open" : "paid" },
    }),
    getOrderMoney: async () => {
      const done = tillCompleted || resolveOrderRefund.mock.calls.length > 0;
      const { balance } = paidOrder();
      const completed = done && outcome === "completed";
      return {
        ...balance,
        received: completed ? "30.00" : "35.00",
        overpaid: completed ? "0.00" : "5.00",
        payments: [
          {
            ...balance.payments[0],
            refunds: [
              {
                id: "refund-2",
                ...(dashboard && { dashboard: true }),
                state: done ? outcome : "pending",
                appliedAmount: "5.00",
                tipAmount: "0.00",
                createdAt: detail.row.at,
                completedAt: completed ? detail.row.at : null,
              },
            ],
          },
        ],
      };
    },
    resolveOrderRefund,
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
    mayReprint: () => true,
    permissionContinuation: {
      snapshot: () => ({ permissions: source === "sign-in" ? [] : ["payment.take"] }),
      signIn,
      takeHandOver: () => undefined,
    } as unknown as import("@waitron/dashboard-kit").DashboardPermissionContinuation,
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.textContent).toContain("Waiting for the card provider");
  expect(root.querySelector("[data-keep-tip]")).toBeNull();
  const check = root.querySelector<HTMLElement>("wt-form-actions wt-button:last-child");
  expect(check?.textContent?.trim()).toBe("Check again");
  tillCompleted = !dashboard;
  check!.click();
  if (source === "sign-in") {
    expect(signIn).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "permission_sign_in.check_payment",
        permission: "payment.take",
      }),
    );
    return;
  }
  await expect.poll(() => root.textContent).not.toContain("Waiting for the card provider");
  expect(root.querySelector("wt-dialog")!.description.includes(" · Reopened · ")).toBe(
    source === "reopened",
  );
  if (dashboard) expect(resolveOrderRefund).toHaveBeenCalledExactlyOnceWith("bill-1", "refund-2");
  else expect(resolveOrderRefund).not.toHaveBeenCalled();
  expect(root.querySelector("wt-form-actions")?.textContent).not.toContain("Check again");
  expect(root.querySelector("wt-form-actions")?.error).toBe(
    source === "unanswered"
      ? codeMessage("server.internal")
      : source === "timed out"
        ? "The box did not answer."
        : outcome === "failed"
          ? "The refund failed. No money was refunded by this attempt."
          : "",
  );
});

const PAID_MONEY = {
  timeZone: "Europe/Madrid",
  billNumber: null,
  total: "30.00",
  received: "30.00",
  overpaid: "0.00",
  tips: "0.00",
  reserved: "0.00",
  outstanding: "0.00",
  payments: [],
};
const COLLECTION = {
  name: "Bo Li",
  email: "bo.li@terrace.example.com",
  wantedAt: "2026-12-02T19:15:00Z",
};
const BOOKING = {
  contactName: "Marta Ruiz",
  contactPhone: "612 345 678",
  partySize: 4,
  bookingDate: "2027-01-08",
  bookingTime: "21:00:00",
  status: "completed",
} as const;
const ONLINE_ROW: OrderRowDto = {
  ...detail.row,
  status: "paid",
  at: "2026-12-02T18:32:00Z",
  orderNumber: 1042,
  counter: true,
  tables: [],
};

async function shownGuest(shown: Partial<OrderDetailDto>, theme?: Theme) {
  setLocale("en-GB");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T13:10:00Z") });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const api = {
    getOrder: async () => ({
      ...detail,
      timeZone: "Europe/Madrid",
      row: { ...detail.row, status: "paid" },
      ...shown,
    }),
    getOrderMoney: async () => PAID_MONEY,
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el, host } = await mountWidget<OrderDetailDialog>(
    "dashboard-order-detail-dialog",
    { api, orderId: "bill-1" },
    theme,
  );
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector(".payments")).toBeTruthy();
  await expect.poll(() => root.querySelector("wt-dialog")!.description).not.toBe("");
  return { root, host, dialog: root.querySelector("wt-dialog")! };
}

it.each([
  {
    name: "shows a refund once and includes live changes on a reopened order",
    credited: "in_part" as const,
    change: { givenBack: true, total: "-15.00" },
    total: "20.00",
    expected: "Original€30.00Refund−\u2060€15.00Increase€5.00Total€20.00",
  },
  {
    name: "shows an increase on an open order without a credit mark",
    credited: null,
    change: { total: "20.00" },
    total: "50.00",
    expected: "Original€30.00Increase€20.00Total€50.00",
  },
])("$name", async ({ credited, change, total, expected }) => {
  setLocale("en-GB");
  const order = {
    ...detail,
    row: { ...detail.row, status: "open", credited, total },
    invoices: [detail.invoices[0]!, { ...detail.invoices[1]!, ...change }],
  };
  const api = { getOrder: async () => order, liveData: new LiveData() } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector(".payments")).toBeTruthy();
  const amounts = root.querySelector(".payments")!.textContent!.replace(/\s/g, "");
  expect(amounts).toBe(expected);
});

it("shows the original and the refund above the corrected total", async () => {
  const { root } = await shownGuest({
    invoices: [
      { ...detail.invoices[0]!, total: "10.00", orderAmount: "30.00" },
      { ...detail.invoices[1]!, total: "0.00", number: "R/0" },
      { ...detail.invoices[1]!, total: "20.00", number: "R/1" },
      { ...detail.invoices[1]!, total: "-5.00", number: "R/3" },
      { ...detail.invoices[1]!, givenBack: true },
    ],
  });
  expect(root.querySelector(".payments")!.textContent!.replace(/\s/g, "")).toContain(
    "Original€30.00Increase€20.00Difference−\u2060€5.00Refund−\u2060€15.00Total€30.00",
  );
});

it("lists a booking payment's invoice and its correction first, outside the bill's sums", async () => {
  const [invoice, corrective] = [detail.invoices[0]!, detail.invoices[1]!];
  const recipient = { taxId: "B1", legalName: "Acme SL", countryCode: "ES", address: "Calle 1" };
  const correction = { ...corrective, number: "FR/1", total: "-3.00", rungBy: null };
  const { root } = await shownGuest({
    invoices: [
      { ...invoice, total: "5.00", orderAmount: "15.00" },
      { ...corrective, total: "-8.00" },
    ],
    advanceInvoices: [
      { ...invoice, number: "F/2", total: "10.00", invoiceType: "F1", recipient, rungBy: null },
      { ...correction, undelivered: true },
      { ...correction, number: "FR/2", total: "-1.00" },
    ],
  });
  const list = [...root.querySelectorAll("section")].find(
    (section) => section.querySelector("h3")?.textContent === "Invoices",
  )!;
  const lines = [...list.querySelectorAll("li")].map((li) => li.textContent!.replace(/\s+/g, " "));
  expect(lines).toEqual([
    expect.stringMatching(/^ Full invoice F\/2 · .* · €10\.00.*Acme SL · B1/),
    expect.stringMatching(/^ Invoice correction FR\/1 · .* · −\u2060?€3\.00 ?Not delivered\. $/),
    expect.stringMatching(/^ Invoice correction FR\/2 · .* · −\u2060?€1\.00 $/),
    expect.stringContaining("A/12"),
    expect.stringContaining("R/2"),
  ]);
  expect(root.querySelector("dl.balance")!.textContent!.replace(/\s/g, "")).toBe(
    "Original€15.00Difference−\u2060€8.00",
  );
});

const guestHeadings = (root: ShadowRoot) =>
  [...root.querySelectorAll("section:has(> dl.details) > h3")].map((h) => h.textContent);
const guestFacts = (root: ShadowRoot) =>
  [...root.querySelectorAll("dl.details > div")].map((row) => [
    row.querySelector("dt")!.textContent,
    row.querySelector("dd")!.textContent,
  ]);

it("an online order names its guest and its number, and no longer says Counter", async () => {
  // This browser is on UTC; the venue is an hour ahead.
  const { root, dialog } = await shownGuest({ row: ONLINE_ROW, guest: { collection: COLLECTION } });
  expect(dialog.description).toBe("Online order 1042 · 2 Dec 19:32");
  expect(guestHeadings(root)).toEqual(["Collection"]);
  expect(guestFacts(root)).toEqual([
    ["Name", "Bo Li"],
    ["Email", "bo.li@terrace.example.com"],
    ["Time", "2 Dec 20:15"],
  ]);
  const guest = root.querySelector("dl.details")!;
  const money = root.querySelector(".payments")!;
  expect(guest.compareDocumentPosition(money)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

it.each(["open", "cancelled"] as const)(
  "shows the times of an online order that is %s in the venue's zone",
  async (status) => {
    setLocale("en-GB");
    // Vitest pins this browser to UTC, an hour behind the venue.
    expect(new Date(COLLECTION.wantedAt).getHours()).toBe(19);
    const shown: OrderDetailDto = {
      ...detail,
      timeZone: "Europe/Madrid",
      row: { ...ONLINE_ROW, status },
      guest: { collection: COLLECTION },
      reprints: [
        {
          requestedAt: "2026-12-02T18:32:00Z",
          personId: "p1",
          personName: "Anna",
          printerName: "Receipt printer",
        },
      ],
    };
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api: { getOrder: async () => shown, liveData: new LiveData() } as unknown as DashboardApi,
      orderId: "bill-1",
    });
    const root = el.shadowRoot!;
    await expect.poll(() => guestFacts(root).at(-1)?.[1]).toMatch(/^2 Dec.* 20:15$/);
    expect(root.textContent).toMatch(/2 Dec[^:]* 19:32/);
  },
);

it("keeps Counter for a counter bill that took over an online order", async () => {
  const { root, dialog } = await shownGuest({
    row: ONLINE_ROW,
    guest: { collection: { ...COLLECTION, takenOver: true } },
  });
  expect(dialog.description).toBe("Counter · No. 1042 · 2 Dec 19:32");
  expect(guestHeadings(root)).toEqual(["Collection"]);
});

it("shows no guest for a plain table", async () => {
  const { root, dialog } = await shownGuest({});
  expect(guestHeadings(root)).toEqual([]);
  expect(guestFacts(root)).toEqual([]);
  expect(dialog.description).toBe("Table 5 · No. 12 · 30 Sep 14:00");
});

it("keeps Counter for a counter order that nobody placed online", async () => {
  const { dialog } = await shownGuest({ row: ONLINE_ROW });
  expect(dialog.description).toBe("Counter · No. 1042 · 2 Dec 19:32");
});

it("keeps the table under the title of a bill that took over an online order", async () => {
  const { root, dialog } = await shownGuest({ guest: { collection: COLLECTION } });
  expect(dialog.description).toBe("Table 5 · No. 12 · 30 Sep 14:00");
  expect(guestHeadings(root)).toEqual(["Collection"]);
});

it("shows who booked, and keeps the table under the title", async () => {
  const { root, dialog } = await shownGuest({ guest: { booking: BOOKING } });
  expect(dialog.description).toBe("Table 5 · No. 12 · 30 Sep 14:00");
  expect(guestHeadings(root)).toEqual(["Booking"]);
  expect(guestFacts(root)).toEqual([
    ["Name", "Marta Ruiz"],
    ["Phone", "612 345 678"],
    ["Date", "8 Jan 2027"],
    ["Time", "21:00"],
    ["Party size", "4"],
  ]);
});

it("shows both bookings of a bill joined from two booked parties, its own first", async () => {
  const { root } = await shownGuest({
    guest: {
      booking: BOOKING,
      moreBookings: [{ ...BOOKING, contactName: "Bo Li" }],
      collection: COLLECTION,
    },
  });
  expect(guestHeadings(root)).toEqual(["Booking", "Booking", "Collection"]);
  const names = guestFacts(root).filter(([label]) => label === "Name");
  expect(names.map(([, name]) => name)).toEqual(["Marta Ruiz", "Bo Li", "Bo Li"]);
});

it("leaves the phone out of a booking without one", async () => {
  const { root } = await shownGuest({ guest: { booking: { ...BOOKING, contactPhone: null } } });
  expect(guestFacts(root).map(([label]) => label)).toEqual(["Name", "Date", "Time", "Party size"]);
});

it.each([
  ["cancelled", "Cancelled"],
  ["no_show", "No-show"],
] as const)("says that a booking was %s", async (status, word) => {
  const { root } = await shownGuest({ guest: { booking: { ...BOOKING, status } } });
  expect(guestFacts(root).at(-1)).toEqual(["Status", word]);
});

it.each(["light", "dark"] as const)(
  "keeps a long guest inside its column at 390 px in %s",
  async (theme) => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    onTestFinished(() => page.viewport(width, height));
    await page.viewport(390, 844);
    const { root, host } = await shownGuest(
      {
        row: ONLINE_ROW,
        guest: {
          booking: { ...BOOKING, contactName: "Maximiliana Featherstonehaugh ".repeat(5).trim() },
          collection: { ...COLLECTION, email: `${"bo.li".repeat(12)}@terrace.example.com` },
        },
      },
      theme,
    );
    expect(guestHeadings(root)).toEqual(["Booking", "Collection"]);
    const body = root.querySelector("dl.details")!.getBoundingClientRect();
    const values = [...root.querySelectorAll<HTMLElement>("dl.details dd")];
    for (const value of values) {
      expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
      expect(value.getBoundingClientRect().right).toBeLessThanOrEqual(body.right + 0.5);
    }
    expect(body.right).toBeLessThan(390);
    await expectNoA11yViolations(host);
  },
);
