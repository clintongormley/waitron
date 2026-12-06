// Run: pnpm --filter @waitron/server exec tsx scripts/receipt-look.ts <out-dir> [--skip-a4-pictures]
//   --skip-a4-pictures  writes each A4 invoice as a PDF only, drawing no A4 page pictures
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { escPosCommands } from "@waitron/printing/src/testing/escpos-commands.js";
import type { EscSetting } from "@waitron/printing";
import { formatReceipt } from "../src/receipt-ticket.js";
import { renderInvoiceRaster } from "../src/invoice-raster.js";
import { renderInvoicePdf } from "../src/invoice-pdf.js";
import { FULL_INVOICE_DOCUMENT_FIXTURE } from "../src/testing/full-invoice-fixture.js";
import type { ReceiptDocumentInput } from "../src/receipt-document.js";
import type { BankAccount } from "@waitron/db";
import type { TillSaleResult } from "../src/till-sale.js";
import { BACKED_OUT, RESTATEMENTS } from "./receipt-look-restatements.js";

const { default: sharp } = await import("sharp");
const args = process.argv.slice(2);
const a4Pictures = !args.includes("--skip-a4-pictures");
const out = args.find((arg) => !arg.startsWith("--")) ?? "/tmp/a663-look";
mkdirSync(out, { recursive: true });

const aeatQr = (nif: string, number: string, date: string, amount: string): string =>
  `https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=${nif}&numserie=${number.replaceAll("/", "%2F")}&fecha=${date}&importe=${amount}`;

const PRINTERS: Record<string, EscSetting> = {
  "58mm-203": { paperWidth: "58mm", resolution: "203dpi" },
  "80mm-180": { paperWidth: "80mm", resolution: "180dpi" },
};

async function ticketPng(bytes: Uint8Array, file: string): Promise<void> {
  let leftMargin = 0;
  let areaDots: number | undefined;
  let alignment = 0;
  const images: { x: number; width: number; height: number; bits: Uint8Array }[] = [];
  for (const c of escPosCommands(bytes)) {
    const argument = (index: number) => bytes[c.offset + 2 + index]!;
    if (c.name === "GS L") leftMargin = argument(0) | (argument(1) << 8);
    else if (c.name === "GS W") areaDots = argument(0) | (argument(1) << 8);
    else if (c.name === "ESC a") alignment = argument(0) % 48;
    else if (c.name === "GS v 0") {
      const width = c.widthDots!;
      const spare = (areaDots ?? width) - width;
      images.push({
        x: leftMargin + (alignment === 1 ? Math.floor(spare / 2) : alignment === 2 ? spare : 0),
        width,
        height: c.heightDots!,
        bits: bytes.subarray(c.offset + 8, c.offset + c.length),
      });
    }
  }
  const width = Math.max(leftMargin + (areaDots ?? 0), ...images.map((i) => i.x + i.width));
  const height = images.reduce((sum, i) => sum + i.height, 0);
  const pixels = Buffer.alloc(width * height, 255);
  let top = 0;
  for (const image of images) {
    const stride = image.width / 8;
    for (let y = 0; y < image.height; y++)
      for (let x = 0; x < image.width; x++)
        if (image.bits[y * stride + (x >> 3)]! & (0x80 >> (x & 7)))
          pixels[(top + y) * width + image.x + x] = 0;
    top += image.height;
  }
  await sharp(pixels, { raw: { width, height, channels: 1 } })
    .png()
    .toFile(join(out, file));
}

const line = (
  quantity: string,
  name: string,
  gross: string,
  unit = "ea",
  sold: { unitPriceGross?: string; vatRate?: string } = {},
) => ({
  descriptions: { "es-ES": name },
  unitName: { en: unit },
  quantity,
  gross,
  ...sold,
});

const MOCKUP: ReceiptDocumentInput = {
  result: {
    locale: "es-ES",
    orderLabel: "Table 12",
    orderNumber: 112,
    invoiceNumber: "T-2026/000112",
    issuedAt: "2026-10-13T14:53:00.000Z",
    total: "407.00",
    vatBreakdown: [{ rate: "10.00", base: "370.00", tax: "37.00" }],
    lines: [
      line("1", "Bloody Mary", "15.00"),
      line("4", "Water, bread and olive oil", "24.00", "ea", { unitPriceGross: "6.00" }),
      line("4", "Tasting menu", "320.00", "ea", { unitPriceGross: "80.00" }),
      line("4", "Glass of red wine", "28.00", "ea", { unitPriceGross: "7.00" }),
      line("1", "Glass of white wine", "8.00"),
      line("1", "Double coffee", "4.00"),
      line("1", "Grape spirit", "8.00"),
    ],
    tender: { method: "cash", change: "13.00" },
    qr: aeatQr("B00000000", "T-2026/000112", "13-10-2026", "407.00"),
    qrText: FULL_INVOICE_DOCUMENT_FIXTURE.result.qrText,
  },
  issuer: { venueName: "Sample Deli Ltd", nif: "B00000000" },
  receiptHeader: { tradingName: "Sample Deli", printTradingName: true },
  receipt: { footerMessage: "Thank you for visiting!" },
  venueAddress: ["215 Sample Avenue, Ground floor", "08005 Barcelona"],
  invoiceLocale: "es-ES",
};

const FULL = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
FULL.result.orderLabel = "Table 6";
FULL.result.issuer!.venueName = "Sample Deli Ltd";
FULL.result.issuer!.domicile =
  "27 Original Registered Street, Market Square building, second floor, Madrid 28001";
FULL.result.recipient!.legalName = "Customer with a particularly long registered company name Ltd";
FULL.result.recipient!.address =
  "123 Original Customer Avenue, Station building, third floor, Madrid 28002";
FULL.result.lines[0]!.descriptions = { "es-ES": "Set menu with a particularly long name" };
FULL.result.lines[1]!.descriptions = { "es-ES": "Mineral water" };
FULL.receipt = {
  ...FULL.receipt,
  headerSubtitle: "Thank you for visiting",
  footerMessage: "See you soon",
};
FULL.receiptHeader = { tradingName: "Sample Deli", printTradingName: true };

FULL.result.lines[0]!.net!.rate = "21.00";
FULL.result.lines[1]!.net!.rate = "10.00";
FULL.result.vatBreakdown = [
  { rate: "21.00", base: "9.00", tax: "1.89" },
  { rate: "10.00", base: "8.00", tax: "0.80" },
];
for (const filed of FULL.result.lines) filed.unitName = { en: "ea" };

type SaleLine = ReceiptDocumentInput["result"]["lines"][number];
const filed = (
  quantity: string,
  name: string,
  gross: string,
  net: { unitPrice: string; base: string; tax: string; rate: string; priceQuantity?: string },
  extra: Partial<SaleLine> = {},
  unit?: string,
): SaleLine => ({
  ...line(quantity, name, gross, unit),
  net: { priceQuantity: "1.000", ...net },
  ...extra,
});
const BLOODY_MARY = filed("1", "Bloody Mary", "15.00", {
  unitPrice: "13.64",
  base: "13.64",
  tax: "1.36",
  rate: "10.00",
});
const WATER_DISCOUNTED = filed(
  "4",
  "Water, bread and olive oil",
  "21.60",
  { unitPrice: "4.91", base: "19.64", tax: "1.96", rate: "10.00" },
  {
    listGross: "24.00",
    listUnitPriceGross: "6.00",
    adjustments: [{ kind: "discount", percentBp: 1000, amount: "2.40" }],
  },
);
const WATER = filed(
  "4",
  "Water, bread and olive oil",
  "24.00",
  { unitPrice: "5.45", base: "21.82", tax: "2.18", rate: "10.00" },
  { unitPriceGross: "6.00" },
);
const HAM = filed(
  "0.35",
  "Iberian ham",
  "42.00",
  { unitPrice: "109.09", base: "38.18", tax: "3.82", rate: "10.00" },
  { unitPriceGross: "120.00" },
  "kg",
);
const VENUE_DOMICILE = "215 Sample Avenue, Ground floor, 08005 Barcelona";

function fullInvoice(
  lines: SaleLine[],
  vatBreakdown: { rate: string; base: string; tax: string }[],
  total: string,
  change: string,
  options: {
    domicile?: string;
    billAdjustments?: ReceiptDocumentInput["result"]["billAdjustments"];
  } = {},
): ReceiptDocumentInput {
  return {
    ...MOCKUP,
    result: {
      ...MOCKUP.result,
      invoiceType: "F1",
      invoiceNumber: "F-2026/000031",
      issuedOffsetMinutes: 120,
      issuer: {
        venueName: "Sample Deli Ltd",
        nif: "B00000000",
        domicile: options.domicile ?? VENUE_DOMICILE,
      },
      recipient: {
        legalName: "Sample Food Distribution Ltd",
        taxId: "B12345678",
        countryCode: "ES",
        address: "245 Customer Street, 08007 Barcelona",
      },
      lines,
      vatBreakdown,
      total,
      ...(options.billAdjustments ? { billAdjustments: options.billAdjustments } : {}),
      tender: { method: "cash", change },
    },
  };
}

const TARGET_LINES = [BLOODY_MARY, WATER_DISCOUNTED];
const TARGET_VAT = [{ rate: "10.00", base: "33.28", tax: "3.32" }];
const FULL_INVOICES: Record<string, ReceiptDocumentInput> = {
  "full-addresses-match": fullInvoice(TARGET_LINES, TARGET_VAT, "36.60", "3.40"),
  "full-addresses-differ": fullInvoice(TARGET_LINES, TARGET_VAT, "36.60", "3.40", {
    domicile: "100 Registered Street, 08008 Barcelona",
  }),
  "full-domicile-with-province": fullInvoice(TARGET_LINES, TARGET_VAT, "36.60", "3.40", {
    domicile: `${VENUE_DOMICILE} (Barcelona)`,
  }),
  "full-two-rates-bill-discount": fullInvoice(
    [
      filed(
        "1",
        "Aged red wine",
        "27.00",
        {
          unitPrice: "22.31",
          base: "22.31",
          tax: "4.69",
          rate: "21.00",
        },
        { listGross: "30.00", listUnitPriceGross: "30.00" },
      ),
      filed(
        "1",
        "Country bread",
        "2.25",
        {
          unitPrice: "2.05",
          base: "2.05",
          tax: "0.20",
          rate: "10.00",
        },
        { listGross: "2.50", listUnitPriceGross: "2.50" },
      ),
    ],
    [
      { rate: "21.00", base: "22.31", tax: "4.69" },
      { rate: "10.00", base: "2.05", tax: "0.20" },
    ],
    "29.25",
    "0.75",
    { billAdjustments: [{ kind: "discount", percentBp: 1000, amount: "3.25" }] },
  ),
  "full-set-menu": fullInvoice(
    [
      filed(
        "1",
        "Set menu",
        "9.00",
        {
          unitPrice: "8.18",
          base: "8.18",
          tax: "0.82",
          rate: "10.00",
        },
        {
          listGross: "10.00",
          listUnitPriceGross: "10.00",
          adjustments: [{ kind: "discount", percentBp: 1000, amount: "1.00" }],
        },
      ),
    ],
    [{ rate: "10.00", base: "8.18", tax: "0.82" }],
    "9.00",
    "1.00",
  ),
  "full-comped-weighed": fullInvoice(
    [
      BLOODY_MARY,
      filed(
        "0.350",
        "Iberian ham",
        "0.00",
        { unitPrice: "0.00", base: "0.00", tax: "0.00", rate: "10.00" },
        { listGross: "8.40", adjustments: [{ kind: "comp", amount: "8.40" }] },
        "kg",
      ),
    ],
    [{ rate: "10.00", base: "13.64", tax: "1.36" }],
    "15.00",
    "5.00",
  ),
  "full-extra-per-portion": fullInvoice(
    [
      filed("1", "Burger", "12.10", {
        unitPrice: "10.00",
        base: "10.00",
        tax: "2.10",
        rate: "21.00",
      }),
      filed(
        "0.100",
        "Extra cheese",
        "3.00",
        { unitPrice: "1.24", priceQuantity: "0.050", base: "2.48", tax: "0.52", rate: "21.00" },
        { parentLineNo: 1 },
        "kg",
      ),
    ],
    [{ rate: "21.00", base: "12.48", tax: "2.62" }],
    "15.10",
    "4.90",
  ),
  "full-weighed-and-counted": fullInvoice(
    [BLOODY_MARY, HAM, WATER],
    [{ rate: "10.00", base: "73.64", tax: "7.36" }],
    "81.00",
    "19.00",
  ),
  "full-weighed-own-discount": fullInvoice(
    [
      BLOODY_MARY,
      filed(
        "0.123",
        "Iberian ham",
        "2.65",
        { unitPrice: "19.62", base: "2.41", tax: "0.24", rate: "10.00" },
        {
          listGross: "2.95",
          listUnitPriceGross: "24.00",
          adjustments: [{ kind: "discount", percentBp: 1000, amount: "0.30" }],
        },
        "kg",
      ),
    ],
    [{ rate: "10.00", base: "16.05", tax: "1.60" }],
    "17.65",
    "2.35",
  ),
  "full-weighed-comped": fullInvoice(
    [
      BLOODY_MARY,
      filed(
        "0.123",
        "Iberian ham",
        "0.00",
        { unitPrice: "0.00", base: "0.00", tax: "0.00", rate: "10.00" },
        {
          listGross: "2.95",
          listUnitPriceGross: "24.00",
          adjustments: [{ kind: "comp", amount: "2.95" }],
        },
        "kg",
      ),
    ],
    [{ rate: "10.00", base: "13.64", tax: "1.36" }],
    "15.00",
    "5.00",
  ),
  "full-own-and-bill-discount": fullInvoice(
    [
      filed(
        "1",
        "Burger",
        "9.72",
        { unitPrice: "8.03", base: "8.03", tax: "1.69", rate: "21.00" },
        {
          listGross: "12.00",
          listUnitPriceGross: "12.00",
          adjustments: [{ kind: "discount", percentBp: 1000, amount: "1.20" }],
        },
      ),
      filed(
        "2",
        "Croquettes",
        "6.00",
        { unitPrice: "2.48", base: "4.96", tax: "1.04", rate: "21.00" },
        { listGross: "6.66", listUnitPriceGross: "3.33", dishFamily: 1 },
      ),
      filed(
        "0.123",
        "Iberian ham",
        "2.66",
        { unitPrice: "19.67", base: "2.42", tax: "0.24", rate: "10.00" },
        { listGross: "2.95", listUnitPriceGross: "24.00" },
        "kg",
      ),
      filed(
        "1",
        "Pizza",
        "8.09",
        { unitPrice: "6.69", base: "6.69", tax: "1.40", rate: "21.00" },
        { listGross: "9.00", listUnitPriceGross: "9.00" },
      ),
      filed(
        "1",
        "Olives",
        "1.36",
        { unitPrice: "1.12", base: "1.12", tax: "0.24", rate: "21.00" },
        { listGross: "1.50", listUnitPriceGross: "1.50", parentLineNo: 4 },
      ),
      filed(
        "1",
        "Croquettes",
        "2.99",
        { unitPrice: "2.47", base: "2.47", tax: "0.52", rate: "21.00" },
        { listGross: "3.33", listUnitPriceGross: "3.33", dishFamily: 1 },
      ),
    ],
    [
      { rate: "21.00", base: "23.27", tax: "4.89" },
      { rate: "10.00", base: "2.42", tax: "0.24" },
    ],
    "30.82",
    "9.18",
    { billAdjustments: [{ kind: "discount", percentBp: 1000, amount: "3.42" }] },
  ),
  "full-comp-and-bill-discount": fullInvoice(
    [
      filed(
        "1",
        "Aged red wine",
        "0.00",
        { unitPrice: "0.00", base: "0.00", tax: "0.00", rate: "21.00" },
        {
          listGross: "30.00",
          listUnitPriceGross: "30.00",
          adjustments: [{ kind: "comp", amount: "27.00" }],
        },
      ),
      filed(
        "1",
        "Country bread",
        "2.25",
        { unitPrice: "2.05", base: "2.05", tax: "0.20", rate: "10.00" },
        { listGross: "2.50", listUnitPriceGross: "2.50" },
      ),
    ],
    [
      { rate: "21.00", base: "0.00", tax: "0.00" },
      { rate: "10.00", base: "2.05", tax: "0.20" },
    ],
    "2.25",
    "2.75",
    { billAdjustments: [{ kind: "discount", percentBp: 1000, amount: "3.25" }] },
  ),
};

const SAMPLES: Record<string, ReceiptDocumentInput> = {
  "simplified-one-rate": { ...MOCKUP, guests: 4 },
  "simplified-two-rates": {
    ...MOCKUP,
    result: {
      ...MOCKUP.result,
      total: "83.10",
      vatBreakdown: [
        { rate: "10.00", base: "51.82", tax: "5.18" },
        { rate: "21.00", base: "21.57", tax: "4.53" },
      ],
      lines: [
        line("1", "Bloody Mary", "15.00", "ea", { vatRate: "10.00" }),
        line("0.35", "Iberian ham", "42.00", "kg", { vatRate: "10.00", unitPriceGross: "120.00" }),
        line("2", "Takeaway soft drink", "26.10", "ea", {
          vatRate: "21.00",
          unitPriceGross: "13.05",
        }),
      ],
      tender: { method: "cash", change: "6.90" },
    },
  },
  "simplified-big-total": {
    ...MOCKUP,
    result: {
      ...MOCKUP.result,
      total: "12345.67",
      vatBreakdown: [{ rate: "10.00", base: "11223.34", tax: "1122.33" }],
      lines: [line("1", "Wedding banquet", "12345.67")],
      tender: { method: "cash", change: "0.00" },
    },
  },
  "full-invoice": FULL,
  "simplified-full-comps": {
    ...MOCKUP,
    result: {
      ...MOCKUP.result,
      total: "0.00",
      vatBreakdown: [{ rate: "10.00", base: "0.00", tax: "0.00" }],
      lines: [
        {
          ...line("1", "Burger", "0.00"),
          listGross: "12.00",
          adjustments: [{ kind: "comp", amount: "12.00" }],
        },
        {
          ...line("1", "Aged red wine", "0.00"),
          listGross: "30.00",
          adjustments: [{ kind: "comp", amount: "30.00" }],
        },
        {
          ...line("1", "Country bread", "0.00"),
          listGross: "2.50",
          adjustments: [
            { kind: "discount", percentBp: 5000, amount: "1.25" },
            { kind: "comp", amount: "1.25" },
          ],
        },
      ],
      tender: { method: "cash", change: "0.00" },
    },
  },
  "full-invoice-comp-eu": {
    ...FULL,
    invoiceLocale: "eu-ES",
    result: {
      ...FULL.result,
      invoiceType: "F1",
      total: "8.80",
      vatBreakdown: [
        { rate: "21.00", base: "0.00", tax: "0.00" },
        { rate: "10.00", base: "8.00", tax: "0.80" },
      ],
      lines: [
        {
          ...FULL.result.lines[0]!,
          gross: "0.00",
          net: {
            unitPrice: "0.00",
            priceQuantity: "1.000",
            base: "0.00",
            tax: "0.00",
            rate: "21.00",
          },
          adjustments: [{ kind: "comp", amount: "12.10" }],
        },
        FULL.result.lines[1]!,
      ],
      tender: { method: "cash", change: "1.20" },
    },
  },
  "simplified-weighed-and-counted": {
    ...MOCKUP,
    result: {
      ...MOCKUP.result,
      lines: [BLOODY_MARY, HAM, WATER],
      vatBreakdown: [{ rate: "10.00", base: "73.64", tax: "7.36" }],
      total: "81.00",
      tender: { method: "cash", change: "19.00" },
    },
  },
  ...FULL_INVOICES,
};

for (const [name, input] of Object.entries(SAMPLES))
  for (const [paper, printer] of Object.entries(PRINTERS))
    await ticketPng(formatReceipt({ ...input, printer }), `${name}-${paper}.png`);

const A4: Record<string, ReceiptDocumentInput> = { "full-invoice": { ...FULL, guests: 4 } };
for (const [name, input] of Object.entries(FULL_INVOICES)) A4[name] = input;
for (const [name, input] of Object.entries(A4)) {
  const pages = a4Pictures ? await renderInvoiceRaster(input, 300) : [];
  for (const [index, page] of pages.entries())
    await sharp(page.pixels, { raw: { width: page.width, height: page.height, channels: 1 } })
      .png()
      .toFile(join(out, `${name}-a4-page${index + 1}.png`));
  writeFileSync(join(out, `${name}-a4.pdf`), await renderInvoicePdf(input));
}

const LOCALES = ["es-ES", "en-GB", "ca-ES", "gl-ES", "eu-ES"] as const;
const ACCOUNT: BankAccount = { iban: "ES9121000418450200051332", bankName: "OPENBANK" };
const LOGO_SIZE = 160;
const logoBits = new Uint8Array((LOGO_SIZE / 8) * LOGO_SIZE);
for (let y = 0; y < LOGO_SIZE; y++)
  for (let x = 0; x < LOGO_SIZE; x++) {
    const distance = Math.hypot(x - LOGO_SIZE / 2, y - LOGO_SIZE / 2);
    if (distance < LOGO_SIZE / 2 && (distance > LOGO_SIZE / 3 || Math.abs(x - y) < 12))
      logoBits[y * (LOGO_SIZE / 8) + (x >> 3)]! |= 0x80 >> (x & 7);
  }
const LOGO = { widthDots: LOGO_SIZE, heightDots: LOGO_SIZE, bits: logoBits };

const fixture = (locale = "es-ES"): ReceiptDocumentInput => ({
  ...structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE),
  invoiceLocale: locale,
  logo: LOGO,
});
const deferred = (
  input: ReceiptDocumentInput,
  account: BankAccount | null,
): ReceiptDocumentInput => ({
  ...input,
  result: { ...input.result, tender: { method: "deferred" }, owed: input.result.total },
  deferredPayment: { account },
});
// An R1 by differences, as filed after an earlier correction by differences: it gives back the two
// waters, and a corrective records no tender.
const correctiveIn = (locale: string): ReceiptDocumentInput => {
  const input = fixture(locale);
  const water = input.result.lines[1]!;
  input.result = {
    ...input.result,
    invoiceType: "R1",
    invoiceNumber: "FR/1",
    issuedAt: "2026-08-19T10:15:00.000Z",
    corrects: { invoiceNumber: "FF/1", issuedAt: "2026-08-17T22:34:00.000Z" },
    lines: [
      {
        ...water,
        quantity: "-2",
        gross: "-8.80",
        net: { ...water.net!, base: "-8.00", tax: "-0.80" },
      },
    ],
    vatBreakdown: [{ rate: "10", base: "-8.00", tax: "-0.80" }],
    total: "-8.80",
    tender: { method: "unpaid" },
    qr: aeatQr("B12345678", "FR/1", "19-08-2026", "-8.80"),
  };
  return input;
};
const corrective = correctiveIn("es-ES");
const simplifiedReplacement: ReceiptDocumentInput = {
  ...MOCKUP,
  logo: LOGO,
  result: {
    ...MOCKUP.result,
    invoiceType: "R5",
    invoiceNumber: "TR/1",
    corrects: {
      invoiceNumber: "T-2026/000112",
      issuedAt: "2026-10-13T14:53:00.000Z",
      inFull: true,
    },
  },
};
const threePages = fixture();
const water = threePages.result.lines[1]!;
threePages.result.lines = [
  ...threePages.result.lines,
  ...Array.from({ length: 70 }, () => structuredClone(water)),
];
threePages.result.total = (19.69 + 70 * 8.8).toFixed(2);
threePages.result.vatBreakdown = [
  { rate: "21", base: "9.00", tax: "1.89" },
  { rate: "10", base: (8 + 70 * 8).toFixed(2), tax: (0.8 + 70 * 0.8).toFixed(2) },
];
const noLogo = fixture();
noLogo.logo = null;

const A1566: Record<string, ReceiptDocumentInput> = {
  "a1566-paid": fixture(),
  "a1566-deferred-no-account": deferred(fixture(), null),
  "a1566-deferred-no-bank-name": deferred(fixture(), { ...ACCOUNT, bankName: null }),
  "a1566-corrective": corrective,
  "a1566-corrective-en-GB": correctiveIn("en-GB"),
  "a1566-simplified-replacement": simplifiedReplacement,
  "a1566-simplified": { ...MOCKUP, logo: LOGO },
  "a1566-simplified-deferred": deferred({ ...MOCKUP, logo: LOGO }, ACCOUNT),
  "a1566-three-pages": threePages,
  "a1566-three-pages-deferred": deferred(threePages, ACCOUNT),
  "a1566-no-logo": noLogo,
};
for (const locale of LOCALES) {
  A1566[`a1566-paid-${locale}`] = fixture(locale);
  A1566[`a1566-deferred-${locale}`] = deferred(fixture(locale), ACCOUNT);
}
for (const [name, input] of Object.entries(A1566)) {
  const pages = a4Pictures ? await renderInvoiceRaster(input, 300) : [];
  for (const [index, page] of pages.entries())
    await sharp(page.pixels, { raw: { width: page.width, height: page.height, channels: 1 } })
      .png()
      .toFile(join(out, `${name}-a4-page${index + 1}.png`));
  writeFileSync(join(out, `${name}-a4.pdf`), await renderInvoicePdf(input));
}
for (const locale of LOCALES)
  for (const [paper, printer] of Object.entries(PRINTERS)) {
    const simplified = deferred({ ...MOCKUP, invoiceLocale: locale }, ACCOUNT);
    await ticketPng(
      formatReceipt({ ...simplified, printer }),
      `a1566-deferred-${locale}-${paper}.png`,
    );
  }
for (const locale of ["es-ES", "en-GB"])
  for (const [paper, printer] of Object.entries(PRINTERS))
    await ticketPng(
      formatReceipt({ ...correctiveIn(locale), printer }),
      `a1566-corrective-${locale}-${paper}.png`,
    );
await ticketPng(
  formatReceipt({ ...deferred(MOCKUP, null), printer: PRINTERS["58mm-203"]! }),
  "a1566-deferred-no-account-58mm-203.png",
);

// A receipt made a full invoice on a later day: the full invoice and the credit cancelling it.
const reissuedIn = (locale: string): ReceiptDocumentInput => {
  const input = fixture(locale);
  input.result = {
    ...input.result,
    invoiceNumber: "FF/12",
    issuedAt: "2026-08-20T09:15:00.000Z",
    saleDay: "2026-08-17",
    replaces: { invoiceNumber: "FS/123", issuedAt: "2026-08-17T20:00:00.000Z" },
    qr: aeatQr("B12345678", "FF/12", "20-08-2026", "19.69"),
  };
  return input;
};
const negated = (lines: TillSaleResult["lines"]): TillSaleResult["lines"] =>
  lines.map((sold) => {
    const credited = { ...sold, quantity: `-${sold.quantity}`, gross: `-${sold.gross}` };
    delete credited.unitPriceGross;
    delete credited.listUnitPriceGross;
    return credited;
  });
const creditIn = (locale: string): ReceiptDocumentInput => ({
  ...MOCKUP,
  invoiceLocale: locale,
  logo: LOGO,
  result: {
    ...MOCKUP.result,
    invoiceType: "F2",
    invoiceNumber: "FS/124",
    issuedAt: "2026-08-20T09:15:00.000Z",
    credits: { invoiceNumber: "FS/123", issuedAt: "2026-08-17T20:00:00.000Z", oneLine: "service" },
    total: "-407.00",
    vatBreakdown: [{ rate: "10.00", base: "-370.00", tax: "-37.00" }],
    lines: negated(MOCKUP.result.lines),
    tender: { method: "unpaid" },
    qr: aeatQr("B00000000", "FS/124", "20-08-2026", "-407.00"),
  },
});
for (const locale of LOCALES)
  for (const [name, input] of [
    ["reissued", reissuedIn(locale)],
    ["credit", creditIn(locale)],
  ] as const) {
    const pages = a4Pictures ? await renderInvoiceRaster(input, 300) : [];
    for (const [index, page] of pages.entries())
      await sharp(page.pixels, { raw: { width: page.width, height: page.height, channels: 1 } })
        .png()
        .toFile(join(out, `${name}-${locale}-a4-page${index + 1}.png`));
    writeFileSync(join(out, `${name}-${locale}-a4.pdf`), await renderInvoicePdf(input));
    for (const [paper, printer] of Object.entries(PRINTERS))
      await ticketPng(formatReceipt({ ...input, printer }), `${name}-${locale}-${paper}.png`);
  }

// A full invoice credited to zero by differences: an R4 when the sale went ahead (another cause),
// an R1 when it was undone (art. 80); neither replaces the invoice in full.
const toZeroIn = (locale: string, invoiceType: "R1" | "R4"): ReceiptDocumentInput => {
  const input = fixture(locale);
  const minus = (value: string) => (value.startsWith("-") ? value.slice(1) : `-${value}`);
  input.result = {
    ...input.result,
    invoiceType,
    invoiceNumber: "FR/2",
    issuedAt: "2026-08-19T10:15:00.000Z",
    corrects: { invoiceNumber: "FF/1", issuedAt: "2026-08-17T22:34:00.000Z", oneLine: "service" },
    lines: input.result.lines.map((sold) => ({
      ...sold,
      quantity: minus(sold.quantity),
      gross: minus(sold.gross),
      ...(sold.listGross === undefined ? {} : { listGross: minus(sold.listGross) }),
      ...(sold.adjustments === undefined
        ? {}
        : {
            adjustments: sold.adjustments.map((adjustment) => ({
              ...adjustment,
              amount: minus(adjustment.amount),
            })),
          }),
      ...(sold.net === undefined
        ? {}
        : {
            net: {
              ...sold.net,
              base: minus(sold.net.base),
              ...(sold.net.tax === undefined ? {} : { tax: minus(sold.net.tax) }),
            },
          }),
    })),
    vatBreakdown: input.result.vatBreakdown.map(({ rate, base, tax }) => ({
      rate,
      base: minus(base),
      tax: minus(tax),
    })),
    total: minus(input.result.total),
    tender: { method: "unpaid" },
    qr: aeatQr("B12345678", "FR/2", "19-08-2026", minus(input.result.total)),
  };
  return input;
};
for (const locale of ["es-ES", "en-GB"])
  for (const invoiceType of ["R4", "R1"] as const) {
    const input = toZeroIn(locale, invoiceType);
    const name = `to-zero-${invoiceType}-${locale}`;
    const pages = a4Pictures ? await renderInvoiceRaster(input, 300) : [];
    for (const [index, page] of pages.entries())
      await sharp(page.pixels, { raw: { width: page.width, height: page.height, channels: 1 } })
        .png()
        .toFile(join(out, `${name}-a4-page${index + 1}.png`));
    for (const [paper, printer] of Object.entries(PRINTERS))
      await ticketPng(formatReceipt({ ...input, printer }), `${name}-${paper}.png`);
  }

// Tickets backed out to zero: the restaurant one, a takeaway one at two rates, and one with an
// advance taken off the bill, which stays its own row.
const backOut = (
  locale: string,
  sale: Pick<TillSaleResult, "lines" | "vatBreakdown" | "total"> & {
    oneLine: "service" | "takeaway";
  },
): ReceiptDocumentInput => ({
  ...MOCKUP,
  invoiceLocale: locale,
  logo: LOGO,
  result: {
    ...MOCKUP.result,
    invoiceType: "R5",
    invoiceNumber: "TR/2",
    issuedAt: "2026-10-13T16:05:00.000Z",
    corrects: {
      invoiceNumber: "T-2026/000112",
      issuedAt: "2026-10-13T14:53:00.000Z",
      oneLine: sale.oneLine,
    },
    lines: sale.lines,
    vatBreakdown: sale.vatBreakdown,
    total: sale.total,
    tender: { method: "unpaid" },
    qr: aeatQr("B00000000", "TR/2", "13-10-2026", sale.total),
  },
});
const BACK_OUTS: Record<string, (locale: string) => ReceiptDocumentInput> = {
  "back-out-R5": (locale) =>
    backOut(locale, {
      oneLine: "service",
      lines: negated(MOCKUP.result.lines),
      vatBreakdown: [{ rate: "10.00", base: "-370.00", tax: "-37.00" }],
      total: "-407.00",
    }),
  "back-out-takeaway": (locale) =>
    backOut(locale, {
      oneLine: "takeaway",
      lines: negated([
        line("2", "Seafood paella", "24.00", "ea", { vatRate: "10.00" }),
        line("2", "Bottle of cava", "18.15", "ea", { vatRate: "21.00" }),
      ]),
      vatBreakdown: [
        { rate: "10.00", base: "-21.82", tax: "-2.18" },
        { rate: "21.00", base: "-15.00", tax: "-3.15" },
      ],
      total: "-42.15",
    }),
  "back-out-advance": (locale) =>
    backOut(locale, {
      oneLine: "service",
      lines: [
        line("-1", "Rice for two", "-71.50", "ea", { vatRate: "10.00" }),
        {
          descriptions: { "es-ES": "Payment on account" },
          quantity: "1",
          gross: "22.00",
          vatRate: "10.00",
          net: {
            unitPrice: "20.00",
            priceQuantity: "1.000",
            base: "20.00",
            tax: "2.00",
            rate: "10.00",
          },
          advance: { invoiceNumber: "S/90", issuedOn: "2026-03-19", base: "20.00", tax: "2.00" },
        },
      ],
      vatBreakdown: [{ rate: "10.00", base: "-45.00", tax: "-4.50" }],
      total: "-49.50",
    }),
};
// The advance kept on a full invoice's corrective, where its own figures print across the roll.
BACK_OUTS["back-out-advance-full"] = (locale) => {
  const { result: sale } = BACK_OUTS["back-out-advance"]!(locale);
  const input = fixture(locale);
  return {
    ...input,
    result: {
      ...input.result,
      invoiceType: "R1",
      invoiceNumber: "FR/3",
      issuedAt: sale.issuedAt,
      corrects: { invoiceNumber: "FF/2", issuedAt: "2026-10-13T14:53:00.000Z", oneLine: "service" },
      lines: sale.lines,
      vatBreakdown: sale.vatBreakdown,
      total: sale.total,
      tender: { method: "unpaid" },
      qr: aeatQr("B12345678", "FR/3", "13-10-2026", sale.total),
    },
  };
};
for (const locale of ["es-ES", "en-GB"])
  for (const [name, inLocale] of Object.entries(BACK_OUTS))
    for (const [paper, printer] of Object.entries(PRINTERS))
      await ticketPng(
        formatReceipt({ ...inLocale(locale), printer }),
        `${name}-${locale}-${paper}.png`,
      );

// A full invoice given back in part and restated in full (R1 "S"): one water given back, then, on
// the transfer sample, the second water given back from that restatement. As `readVersionLines`
// prints a restated line: its quantity kept, what was given back a discount beneath it, a comp once
// none of its price is left.
const restatedIn = (locale: string, transfer = false): ReceiptDocumentInput => {
  const input = transfer ? deferred(fixture(locale), ACCOUNT) : fixture(locale);
  const [menu, water] = input.result.lines as [SaleLine, SaleLine];
  const off = transfer ? "8.80" : "4.40";
  const left: SaleLine[] = [
    menu,
    {
      ...water,
      gross: transfer ? "0.00" : "4.40",
      listGross: water.gross,
      keepsUnitPrice: true,
      net: { ...water.net!, base: transfer ? "0.00" : "4.00", tax: transfer ? "0.00" : "0.40" },
      adjustments: [{ kind: transfer ? "comp" : "discount", amount: off }],
    },
  ];
  const total = transfer ? "10.89" : "15.29";
  const number = transfer ? "FR/2" : "FR/1";
  input.result = {
    ...input.result,
    invoiceType: "R1",
    invoiceNumber: number,
    issuedAt: transfer ? "2026-08-20T11:05:00.000Z" : "2026-08-19T10:15:00.000Z",
    corrects: {
      ...(transfer
        ? { invoiceNumber: "FR/1", issuedAt: "2026-08-19T10:15:00.000Z" }
        : { invoiceNumber: "FF/1", issuedAt: "2026-08-17T22:34:00.000Z" }),
      inFull: true,
      rectificationAmount: "-4.40",
    },
    lines: left,
    vatBreakdown: [
      { rate: "21", base: "9.00", tax: "1.89" },
      ...(transfer ? [] : [{ rate: "10", base: "4.00", tax: "0.40" }]),
    ],
    total,
    tender: { method: "unpaid" },
    qr: aeatQr("B12345678", number, transfer ? "20-08-2026" : "19-08-2026", total),
  };
  delete input.result.owed;
  return input;
};
for (const [name, input] of [
  ["restated-es-ES", restatedIn("es-ES")],
  ["restated-en-GB", restatedIn("en-GB")],
  ["restated-transfer-es-ES", restatedIn("es-ES", true)],
] as const) {
  const pages = a4Pictures ? await renderInvoiceRaster(input, 300) : [];
  for (const [index, page] of pages.entries())
    await sharp(page.pixels, { raw: { width: page.width, height: page.height, channels: 1 } })
      .png()
      .toFile(join(out, `${name}-a4-page${index + 1}.png`));
  writeFileSync(join(out, `${name}-a4.pdf`), await renderInvoicePdf(input));
  for (const [paper, printer] of Object.entries(PRINTERS))
    await ticketPng(formatReceipt({ ...input, printer }), `${name}-${paper}.png`);
}

// A1642: the restatements and a Q37 replacement, as the till prints them.
for (const [name, sample] of Object.entries(RESTATEMENTS)) {
  const [year, month, day] = sample.issuedAt.slice(0, 10).split("-");
  const ticket: TillSaleResult = {
    ...sample,
    qr: aeatQr(sample.issuer!.nif, sample.invoiceNumber, `${day}-${month}-${year}`, sample.total),
    qrText: FULL_INVOICE_DOCUMENT_FIXTURE.result.qrText,
  };
  for (const locale of ["es-ES", "en-GB"])
    for (const [paper, printer] of Object.entries(PRINTERS))
      await ticketPng(
        formatReceipt({
          result: ticket,
          issuer: ticket.issuer!,
          receipt: ticket.receiptTrim,
          venueAddress: ticket.receiptSettings?.printAddress === true ? ticket.venueAddress : [],
          venueAddressLine: ticket.venueAddressLine,
          invoiceLocale: locale,
          namesLocale: ticket.namesLocale ?? ticket.locale,
          printer,
        }),
        `restatement-${name}-${locale}-${paper}.png`,
      );
}

// A1885: SR/8, S/101 restated with its payment on account backed out, on paper, A4 and PDF.
for (const locale of ["es-ES", "en-GB"]) {
  const input: ReceiptDocumentInput = {
    result: {
      ...BACKED_OUT,
      qr: aeatQr("61000002T", "SR/8", "20-03-2026", BACKED_OUT.total),
      qrText: FULL_INVOICE_DOCUMENT_FIXTURE.result.qrText,
    },
    issuer: BACKED_OUT.issuer!,
    receipt: {},
    invoiceLocale: locale,
    namesLocale: locale,
  };
  const pages = a4Pictures ? await renderInvoiceRaster(input, 300) : [];
  for (const [index, page] of pages.entries())
    await sharp(page.pixels, { raw: { width: page.width, height: page.height, channels: 1 } })
      .png()
      .toFile(join(out, `backed-out-${locale}-a4-page${index + 1}.png`));
  writeFileSync(join(out, `backed-out-${locale}-a4.pdf`), await renderInvoicePdf(input));
  for (const [paper, printer] of Object.entries(PRINTERS))
    await ticketPng(formatReceipt({ ...input, printer }), `backed-out-${locale}-${paper}.png`);
}
