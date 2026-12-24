import { getCountryPack } from "@waitron/country-packs";
import { page, userEvent } from "vitest/browser";
import { afterEach, expect, it, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

import { allergenLabel } from "../i18n/domain.js";
import { en, es } from "../i18n/strings.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { OrderDetailDto, OrderInvoiceReferenceDto } from "../api/orders-api.js";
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

it("shows the bill's items, invoices, payments, party, departure and copies", async () => {
  setLocale("en-GB");
  const api = {
    getOrder: vi.fn().mockResolvedValue(detail),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
    mayReprint: () => true,
  });
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Soup"));
  const words = el.shadowRoot!.textContent!;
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

it.each(["en-GB", "es-ES"])(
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
  ["en-GB", "Payments", /^Booking payment\s€500\.00 · /],
  ["es-ES", "Pagos", /^Pago de la reserva\s500,00\s€ · /],
])(
  "names a booking payment taken off the bill as one, not as a card, in %s",
  async (locale, heading, label) => {
    setLocale(locale);
    const booked = {
      ...detail,
      payments: [
        { ...detail.payments[0]!, method: "booking_advance", applied: "500.00", refunds: [] },
      ],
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
])(
  "shows a cash payout in %s for a %s paid by %s",
  async (locale, source, method, charge, payout) => {
    setLocale(locale);
    const payment: OrderDetailDto["payments"][number] = {
      ...detail.payments[0]!,
      method,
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
  const saved = {
    ...detail,
    lines: [
      { ...first, quantity: "2.000" },
      { ...fish, lineNo: 2, quantity: "0.350" },
      { ...fish, lineNo: 3, quantity: "1.000" },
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
    expect(labels).toEqual(["Soup (Large)\u00a0×\u00a02", measured, "Hake\u00a01\u00a0kg"]);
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

it("shows a name holding another placeholder or a replacement pattern as it is", async () => {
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
  expect(el.shadowRoot!.textContent).toMatch(/by \{closed\} \$& \$1; closed \S/);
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
  expect(section("orders.detail.party")).toContain("—");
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
  expect(el.shadowRoot!.textContent).toContain(
    fill("orders.detail.closed_by", { name: t("orders.staff_unknown") }),
  );
});

it("starts a paid bill with its balance and one payment history and clears both on switching orders", async () => {
  setLocale("en-GB");
  const api = {
    liveData: new LiveData(),
    getOrder: async (id: string) =>
      id === "bill-1"
        ? { ...detail, row: { ...detail.row, status: "paid" } }
        : { ...detail, row: { ...detail.row, id } },
    getOrderMoney: async (id: string) => ({
      total: "30.00",
      received: "35.00",
      tips: "0.00",
      outstanding: "0.00",
      reserved: "0.00",
      overpaid: id === "bill-1" ? "5.00" : "0.00",
      payments: [
        {
          id: "p",
          method: "card",
          entry: "reader",
          state: "received",
          cardLast4: "0007",
          applied: "35.00",
          tip: "0.00",
          refunds: [],
          createdAt: detail.row.at,
          receivedAt: detail.row.at,
        },
      ],
    }),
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
  expect(root.textContent).not.toContain("Wrong card");
  el.orderId = "bill-2";
  await expect.poll(() => root.textContent).toContain("Wrong card");
  expect(root.querySelector("[data-pay-balance], [data-history]")).toBeNull();
});

it("clears a failed balance read when a kept tip arrives without a new order read", async () => {
  const liveData = new LiveData();
  const api = {
    liveData,
    getOrder: async () => ({ ...detail, row: { ...detail.row, status: "paid" } }),
    getOrderMoney: vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue({
      total: "30.00",
      received: "30.00",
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
  liveData.invalidate([{ type: "bill_kept_tips", id: "tip" }]);
  await expect.poll(() => root.querySelector("[data-pay-tip-total]")).not.toBeNull();
  expect(failure()).toBeNull();
});

it.each(["allowed", "sign in", "remount", "stop", "changed"])(
  "keeps the displayed excess once with payment.take: %s",
  async (mode) => {
    setLocale("en");
    const balance = {
      total: "30.00",
      received: "35.00",
      tips: "0.00",
      reserved: "0.00",
      outstanding: "0.00",
      overpaid: "5.00",
      payments: [],
    };
    const settled = { ...balance, received: "30.00", tips: "5.00", overpaid: "0.00" };
    const keepOrderOverpayment = vi.fn(async () => {
      if (mode === "changed") throw Object.assign(new Error(), { code: "bill.overpaid_changed" });
      return settled;
    });
    const api = {
      liveData: new LiveData(),
      getOrder: async () => ({ ...detail, row: { ...detail.row, status: "paid" } }),
      getOrderMoney: async () => (keepOrderOverpayment.mock.calls.length ? settled : balance),
      keepOrderOverpayment,
    } as unknown as DashboardApi;
    let allowed = mode === "allowed";
    let saved: unknown;
    const signIn = vi.fn(async ({ handOver }: { handOver: { value: unknown } }) => {
      if (mode === "stop") return "stopped";
      saved = handOver.value;
      allowed = true;
      if (mode === "remount") el.remove();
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
    if (mode === "allowed") expect(signIn).not.toHaveBeenCalled();
    else
      expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ permission: "payment.take" }));
    if (mode === "stop") {
      await expect.poll(() => button()?.hasAttribute("disabled")).toBe(false);
      expect(keepOrderOverpayment).not.toHaveBeenCalled();
      return;
    }
    if (mode === "changed") {
      await expect
        .poll(() => el.shadowRoot!.querySelector("wt-form-actions")?.error)
        .toContain("has changed");
      expect(button()).toBeNull();
      expect(actions()).toHaveLength(1);
      expect(actions()[0]?.slot).toBe("cancel");
      return;
    }
    if (mode === "remount") ({ el } = await open());
    await expect.poll(() => el.shadowRoot!.querySelector("[data-pay-tip-total]")).not.toBeNull();
    expect(button()).toBeNull();
    expect(keepOrderOverpayment).toHaveBeenCalledExactlyOnceWith(
      "bill-1",
      expect.any(String),
      "5.00",
    );
    if (mode !== "allowed")
      expect(keepOrderOverpayment.mock.calls[0]).toContain(
        (signIn.mock.calls[0]![0].handOver.value as { submissionId: string }).submissionId,
      );
  },
);

it.each(["dashboard", "till"])("refreshes a pending %s refund", async (source) => {
  const dashboard = source === "dashboard";
  let tillCompleted = false;
  setLocale("en");
  const resolveOrderRefund = vi.fn(async () => ({ outcome: "completed" }));
  const api = {
    liveData: new LiveData(),
    getOrder: async () => ({ ...detail, row: { ...detail.row, status: "paid" } }),
    getOrderMoney: async () => {
      const done = tillCompleted || resolveOrderRefund.mock.calls.length > 0;
      return {
        total: "30.00",
        received: done ? "30.00" : "35.00",
        tips: "0.00",
        outstanding: "0.00",
        reserved: "0.00",
        overpaid: done ? "0.00" : "5.00",
        payments: [
          {
            id: "p",
            method: "card",
            entry: "reader",
            state: "received",
            applied: "35.00",
            tip: "0.00",
            createdAt: detail.row.at,
            receivedAt: detail.row.at,
            refunds: [
              {
                id: "refund-2",
                ...(dashboard && { dashboard: true }),
                state: done ? "completed" : "pending",
                appliedAmount: "5.00",
                tipAmount: "0.00",
                createdAt: detail.row.at,
                completedAt: done ? detail.row.at : null,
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
      snapshot: () => ({ permissions: ["payment.take"] }),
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
  await expect.poll(() => root.textContent).not.toContain("Waiting for the card provider");
  if (dashboard) expect(resolveOrderRefund).toHaveBeenCalledExactlyOnceWith("bill-1", "refund-2");
  else expect(resolveOrderRefund).not.toHaveBeenCalled();
  expect(root.querySelector("wt-form-actions")?.textContent).not.toContain("Check again");
});

async function openCardRefund(entry = "reader", split = false) {
  setLocale("en");
  const balance = {
    billNumber: 2,
    total: "30.00",
    received: "35.00",
    tips: "0.00",
    outstanding: "0.00",
    reserved: "0.00",
    overpaid: "5.00",
    payments: [
      {
        id: "p",
        method: "card",
        entry,
        state: "received",
        applied: "35.00",
        tip: "0.00",
        createdAt: detail.row.at,
        receivedAt: detail.row.at,
        refunds: [],
      },
    ],
    refundDestinations: {
      overpaid: [{ method: "card", paymentId: "p", maximum: "35.00", available: true }],
    },
  };
  if (split) {
    const payment = balance.payments[0]!;
    payment.applied = "3.00";
    balance.payments.push({ ...payment, id: "q", applied: "32.00" });
    const first = balance.refundDestinations.overpaid[0]!;
    first.maximum = "3.00";
    balance.refundDestinations.overpaid.push({ ...first, paymentId: "q", maximum: "2.00" });
  }
  const refundOrderOverpayment = vi.fn(async () => ({ balance: { ...balance, overpaid: "0.00" } }));
  let saved: unknown;
  const signIn = vi.fn(async ({ handOver }: { handOver: { value: unknown } }) => {
    saved = handOver.value;
    return "signed-in";
  });
  const api = {
    refundOrderOverpayment,
    liveData: new LiveData(),
    getOrder: async () => ({ ...detail, row: { ...detail.row, status: "paid" } }),
    getOrderMoney: async () => ({ ...balance }),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    orderId: "bill-1",
    permissionContinuation: {
      snapshot: () => ({ permissions: saved ? ["sale.refund"] : ["payment.take"] }),
      signIn,
      takeHandOver: () => {
        const value = saved;
        saved = undefined;
        return value;
      },
    } as unknown as import("@waitron/dashboard-kit").DashboardPermissionContinuation,
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-keep-tip]")).toBeTruthy();
  const refund = root.querySelector<HTMLElement>("[data-refund-card]");
  expect(refund?.textContent?.trim()).toBe("Refund €5.00");
  refund!.click();
  await el.updateComplete;
  return { el, root, refundOrderOverpayment, balance, signIn };
}

it("lets staff stay with a changed refund amount or discard it and return to the bill", async () => {
  const { createLeaveCoordinator } = await import("@waitron/ui-core/unsaved-changes");

  const coordinator = createLeaveCoordinator(async () => "keep", window);
  const answer = (event: Event) =>
    (event as CustomEvent<{ accept(value: typeof coordinator): void }>).detail.accept(coordinator);
  document.body.addEventListener("wt-leave-coordinator", answer);
  try {
    const { el, root } = await openCardRefund();
    expect(coordinator.isDirty()).toBe(false);
    const field = root.querySelector("wt-price-input")!;
    expect(field.value).toBe("5.00");
    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2.00" } }));
    await el.updateComplete;
    expect(root.textContent).toContain("€3.00 left to refund.");
    expect(coordinator.isDirty()).toBe(true);
    const dialog = field.closest("wt-dialog")!;
    expect(root.querySelector("[data-keep-tip]")).toBeTruthy();
    expect(await dialog.requestClose("escape")).toBe(false);
    expect(root.querySelector("wt-price-input")?.value).toBe("2.00");
    dialog.querySelector<HTMLElement>('wt-button[slot="cancel"]')!.click();
    await expect.poll(() => root.querySelector("wt-price-input")).toBeNull();
    expect(root.querySelector("[data-keep-tip]")).toBeTruthy();
    expect(coordinator.isDirty()).toBe(false);
  } finally {
    document.body.removeEventListener("wt-leave-coordinator", answer);
    coordinator.dispose();
  }
});

it("retries the same card refund after a lost reply", async () => {
  const { root, el, refundOrderOverpayment } = await openCardRefund();
  refundOrderOverpayment.mockRejectedValueOnce(new Error());
  root
    .querySelector("wt-price-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2.00" } }));
  await el.updateComplete;
  const send = root.querySelector<HTMLElement>("[data-send-card]");
  expect(send?.textContent?.trim()).toBe("Refund €2.00");
  send!.click();
  await expect
    .poll(
      () =>
        root.querySelector("wt-price-input")?.closest("wt-dialog")?.querySelector("wt-form-actions")
          ?.error,
    )
    .toBe("Request unsuccessful, please try again.");
  send!.click();
  await expect.poll(() => root.querySelector("wt-price-input")).toBeNull();
  expect(refundOrderOverpayment).toHaveBeenCalledTimes(2);
  expect(refundOrderOverpayment).toHaveBeenCalledWith("bill-1", "p", {
    submissionId: expect.any(String),
    appliedAmount: "2.00",
    reason: "Overpaid",
  });
  expect(refundOrderOverpayment.mock.calls[1]).toEqual(refundOrderOverpayment.mock.calls[0]);
});

it("requires confirmation on the separate terminal before recording the refund", async () => {
  const { root, el, refundOrderOverpayment, signIn } = await openCardRefund("manual");
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await el.updateComplete;
  const record = root.querySelector<HTMLElement>("[data-record]")!;
  record.click();
  await el.updateComplete;
  expect(root.querySelector("[data-terminal-error]")).toBeTruthy();
  expect(refundOrderOverpayment).not.toHaveBeenCalled();
  root
    .querySelector("wt-switch")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  await el.updateComplete;
  record.click();
  await expect.poll(() => root.querySelector("[data-record]")).toBeNull();
  expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ permission: "sale.refund" }));
  expect(refundOrderOverpayment).toHaveBeenCalledExactlyOnceWith("bill-1", "p", {
    submissionId: expect.any(String),
    appliedAmount: "5.00",
    reason: "Overpaid",
    manualConfirmed: true,
  });
});

it("leaves only Close when the excess changes under an open card refund", async () => {
  const { root, el, balance, refundOrderOverpayment } = await openCardRefund();
  balance.overpaid = "6.00";
  el.api.liveData.invalidate([{ type: "refunds" }]);
  await expect
    .poll(() => root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error)
    .toContain("has changed");
  expect(root.querySelector("[data-send-card]")).toBeNull();
  expect(root.querySelector("[data-keep-tip]")).toBeNull();
  const notice = root.querySelectorAll("wt-dialog")[1]!;
  expect(notice.heading).toBe("Refund a payment");
  expect(notice.querySelectorAll("wt-button")).toHaveLength(1);
  const close = notice.querySelector("wt-button")!;
  expect(close.textContent?.trim()).toBe("Close");
  close.click();
  await expect.poll(() => root.querySelectorAll("wt-dialog").length).toBe(1);
  expect(root.querySelector(".payments")?.textContent).toContain("€6.00");
  expect(root.querySelector("wt-form-actions")?.error).toBe("");
  expect(refundOrderOverpayment).not.toHaveBeenCalled();
});

it("stops a card refund when the excess changes during sign-in", async () => {
  const { root, el, balance, refundOrderOverpayment, signIn } = await openCardRefund("manual");
  const complete = signIn.getMockImplementation()!;
  signIn.mockImplementationOnce(async (input) => {
    balance.overpaid = "6.00";
    el.api.liveData.invalidate([{ type: "refunds" }]);
    await expect.poll(() => root.querySelector(".payments")?.textContent).toContain("€6.00");
    return complete(input);
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await el.updateComplete;
  root
    .querySelector("wt-switch")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  await el.updateComplete;
  root.querySelector<HTMLElement>("[data-record]")!.click();
  await expect.poll(() => root.querySelector("[data-record]")).toBeNull();
  expect(refundOrderOverpayment).not.toHaveBeenCalled();
  expect(root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error).toContain(
    "has changed",
  );
});

it("retires the draft if a live balance change arrives before a failed refund reply", async () => {
  const { root, el, balance, refundOrderOverpayment } = await openCardRefund();
  refundOrderOverpayment.mockImplementationOnce(async () => {
    balance.overpaid = "3.00";
    el.api.liveData.invalidate([{ type: "refunds" }]);
    await expect.poll(() => root.querySelector(".payments")?.textContent).toContain("€3.00");
    throw new Error();
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect
    .poll(() => root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error)
    .toContain("has changed");
  expect(root.querySelector("[data-send-card]")).toBeNull();
  expect(root.querySelector("[data-keep-tip]")).toBeNull();
});

it("stacks both settlement buttons across the bill and sizes the refund separately", async () => {
  const size = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(1280, 844);
    const { root } = await openCardRefund("reader", true);
    const widths = () =>
      Array.from(
        root.querySelectorAll("wt-dialog"),
        (d) => d.shadowRoot!.querySelector("dialog")!.getBoundingClientRect().width,
      );
    await expect.poll(widths).toEqual([576, 480]);
    expect(root.querySelector("wt-dialog")!.description).toContain("Table 5 · Bill 2 · ");
    expect(root.querySelectorAll("wt-dialog")[1]!.heading).toBe("Refund €5.00 overpaid on Bill 2");
    const choices = root.querySelector("[data-how]")!;
    expect(getComputedStyle(choices).borderTopWidth).toBe("0px");
    const paymentWidth = root.querySelector(".payments")!.getBoundingClientRect().width;
    for (const selector of ["[data-refund-card]", "[data-keep-tip]"])
      expect(root.querySelector(selector)!.getBoundingClientRect().width).toBe(paymentWidth);
  } finally {
    await page.viewport(...size);
  }
});
