import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { ReceiptElement } from "@waitron/shared";
import { applyTokens, registerIcons, DROPDOWN_ICONS } from "@waitron/ui";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  measured,
  mountWidget,
  pageAt,
  placeGlyphsFractionally,
  resetPage,
  textRects,
  usePhoneFont,
} from "../widgets/test-helpers.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import { TillTicketView } from "./till-ticket-view.js";

registerIcons(DROPDOWN_ICONS);
const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

for (const language of ["en-GB", "es-ES"])
  for (const theme of ["light", "dark"] as const)
    for (const width of [390, 1280])
      it(`Invoice printer row fits ${language} ${theme} ${width}`, async () => {
        const incoming = { width: window.innerWidth, height: window.innerHeight };
        try {
          await page.viewport(width, 1000);
          expect(window.innerWidth).toBe(width);
          setLocale(language);
          const office = equipmentItem("office", "Office printer beside the main dining room", {
            kind: "a4",
          });
          const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
          const { el } = await mountWidget<TillTicketView>(
            "till-ticket-view",
            {
              result: {
                receiptTrim: {},
                venueAddress: [],
                receiptSettings: { printAddress: false },
                orderLabel: "Table 6",
                orderNumber: 41,
                invoiceType: "F1",
                invoiceNumber: "A/1",
                issuedAt: "2026-08-05T12:34:56.000Z",
                total: "12.00",
                vatBreakdown: [],
                lines: [
                  {
                    descriptions: { en: "Coffee", es: "House blend" },
                    quantity: "2",
                    gross: "12.00",
                  },
                ],
                tender: { method: "cash", change: "0.00" },
                qr: "",
              },
              originalReceiptPrint: { status: "not_queued" },
              deliveries: {
                current: null,
                originalCompleted: false,
                originalPrinterId: null,
                history: [],
                actions: {
                  print: {
                    printers: [{ id: "office", name: office.name, kind: "a4" }],
                    designation: "original",
                  },
                  retryOriginal: null,
                  receiptInstead: null,
                  email: null,
                },
              },
              autoRefreshBillDelivery: true,
              invoicePrintersEnabled: true,
              invoiceEquipment: { ...roleOf("invoice", office, [office, bar]), default: office },
              receiptEquipment: { ...roleOf("receipt", bar, [bar]), default: bar },
            },
            theme,
          );
          await userEvent.click(
            el.shadowRoot!.querySelector<HTMLElement>("[data-test=document-print-toggle]")!,
          );
          await userEvent.click(
            el.shadowRoot!.querySelector<HTMLElement>("[data-test=document-invoice]")!,
          );
          await el.updateComplete;
          await document.fonts.ready;
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const row = el.shadowRoot!.querySelector<HTMLElement>("section.invoice-printer")!;
          const delivery = el.shadowRoot!.querySelector<HTMLElement>(".original-delivery")!;
          expect(row.getBoundingClientRect().width).toBeLessThanOrEqual(
            delivery.getBoundingClientRect().width + 1,
          );
          if (width === 390) {
            expect(row.getBoundingClientRect().left).toBeGreaterThan(0);
            expect(delivery.getBoundingClientRect().right).toBeLessThan(width);
          } else expect(getComputedStyle(el).paddingInlineStart).toBe("0px");
          expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
          for (const control of row.querySelectorAll<HTMLElement>("wt-button, wt-combobox")) {
            expect(control.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
            expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(width);
          }
          await page.screenshot({
            path: `../../__screenshots__/a790-invoice-printer/${language}-${theme}-${width}.png`,
          });
          await userEvent.click(
            el.shadowRoot!.querySelector<HTMLElement>("[data-test=document-back]")!,
          );
          await el.updateComplete;
          await page.screenshot({
            path: `../../__screenshots__/a790-invoice-printer/${language}-${theme}-${width}-documents.png`,
          });
          await userEvent.click(
            el.shadowRoot!.querySelector<HTMLElement>("[data-test=document-receipt]")!,
          );
          await el.updateComplete;
          expect(
            el.shadowRoot!.querySelector<HTMLElement>("[data-test=print-receipt]")!.textContent,
          ).toContain("Bar");
          expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
          await page.screenshot({
            path: `../../__screenshots__/a790-invoice-printer/${language}-${theme}-${width}-receipt.png`,
          });
        } finally {
          await page.viewport(incoming.width, incoming.height);
        }
      });

for (const language of ["en-GB", "es-ES"])
  it(`every action of a paid card sale fits a phone width in ${language}`, async () => {
    const incoming = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(390, 1000);
      setLocale(language);
      const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
        result: {
          receiptTrim: {},
          venueAddress: [],
          receiptSettings: { printAddress: false },
          orderLabel: "Table 6",
          orderNumber: 41,
          invoiceNumber: "A/1",
          issuedAt: "2026-08-05T12:34:56.000Z",
          total: "30.00",
          vatBreakdown: [],
          lines: [],
          tender: { method: "card", charged: "10.00", tip: "0.00", reference: null },
          qr: "",
        },
        originalReceiptAvailable: false,
      });
      await el.updateComplete;
      await document.fonts.ready;
      const buttons = el.shadowRoot!.querySelectorAll<HTMLElement>("wt-button");
      expect(
        [...buttons].map((button) => button.dataset.test ?? button.textContent!.trim()),
      ).toEqual(["reprint", "open-drawer", t("action.new_sale")]);
      for (const button of buttons) {
        expect(button.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
        expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(390);
      }
    } finally {
      await page.viewport(incoming.width, incoming.height);
    }
  });

/** Opens the till's own page, whose side padding is drawn only with the tokens on its root. */
const tillPageAt = async (width: number, scale: number) => {
  await usePhoneFont();
  applyTokens(document.documentElement);
  await pageAt(width, 1000, scale);
};
const closeTillPage = async () => {
  document.documentElement.removeAttribute("data-wt-theme-root");
  await resetPage();
};

/** A full invoice, after a sale or (`historical`) found again. */
const drawReceipt = (receiptPreview: readonly ReceiptElement[], historical = false) =>
  mountWidget<TillTicketView>("till-ticket-view", {
    historical,
    autoRefreshBillDelivery: true,
    result: {
      receiptTrim: {},
      venueAddress: [],
      receiptSettings: { printAddress: false },
      orderLabel: "Table 6",
      orderNumber: 41,
      invoiceNumber: "A/1",
      issuedAt: "2026-08-05T12:34:56.000Z",
      total: "30.00",
      vatBreakdown: [],
      lines: [],
      tender: { method: "cash", change: "0.00" },
      qr: "",
      receiptPreview,
    },
  });

/** {@link drawReceipt}, a found one drawn out to the window's sides as the shell does
 * (shell-edge.ts). */
const mountReceipt = async (receiptPreview: readonly ReceiptElement[], historical = false) => {
  const { el, host } = await drawReceipt(receiptPreview, historical);
  if (historical) host.style.marginInline = "calc(-1 * var(--wt-page-padding))";
  placeGlyphsFractionally(el.shadowRoot!);
  await document.fonts.ready;
  // Moving the glyphs can widen the amounts without resizing the card; only a redraw measures that.
  el.requestUpdate();
  await taxTableDrawn();
  return el.shadowRoot!.querySelector("article")!;
};

/** A card's new size is reported after a frame's callbacks, and its tax table drawn in the next. */
const taxTableDrawn = async () => {
  await measured();
  await measured();
};

const textRange = (node: Node, start: number, end: number) => {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  return range;
};

/** How many lines each word of `element` is drawn on. */
const wordLines = (element: Element) => {
  const found: [word: string, lines: number][] = [];
  const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (text.nextNode())
    for (const { 0: word, index } of text.currentNode.textContent!.matchAll(/\S+/g))
      found.push([
        word,
        textRange(text.currentNode, index, index + word.length).getClientRects().length,
      ]);
  return found;
};

const expectTextInside = (article: HTMLElement) => {
  const { left, right } = article.getBoundingClientRect();
  const { paddingLeft, paddingRight, borderLeftWidth: border } = getComputedStyle(article);
  for (const box of textRects(article)) {
    expect(box.left).toBeGreaterThanOrEqual(
      left + parseFloat(border) + parseFloat(paddingLeft) - 0.5,
    );
    expect(box.right).toBeLessThanOrEqual(
      right - parseFloat(border) - parseFloat(paddingRight) + 0.5,
    );
  }
};

const contentWidth = (article: HTMLElement) => {
  const { paddingLeft, paddingRight } = getComputedStyle(article);
  return article.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
};

const taxTable = (rate: string, base: string, tax: string, total: string): ReceiptElement => ({
  kind: "taxTable",
  header: { rate: "Rate", base: "Base", tax: "VAT", total: "Total" },
  rows: [{ rate, base, tax, total }],
});
const everydayTax = taxTable("10\u00a0%", "35,12", "3,51", "38,63");
const fiveFigureTax = taxTable("A 10,5\u00a0%", "12.345,67", "1.234,57", "13.580,24");
const sixFigureTax = taxTable("A 10,5\u00a0%", "123.456,78", "123.456,78", "123.456,78");

/** Tells whether a frame has begun since this was called. */
const nextFrame = () => {
  let begun = false;
  requestAnimationFrame(() => (begun = true));
  return () => begun;
};

/** Whether the tax table is on one line, and the space left of its figures and between them. */
const taxTableLook = (article: HTMLElement) => {
  const lines = [...article.querySelectorAll("table:last-child tr")];
  const cells = lines.map((line) => [...line.children].map((cell) => textRects(cell)));
  for (const cell of cells.flat()) expect(cell).toHaveLength(1);
  const oneLine = cells.map(([rate, base]) => Math.abs(rate![0]!.top - base![0]!.top) < 1);
  expect(new Set(oneLine).size).toBe(1);
  const columns = [0, 1, 2, 3].map((at) => {
    const boxes = cells.map((line) => line[at]![0]!);
    if (at > 0) for (const box of boxes) expect(box.right).toBeCloseTo(boxes[0]!.right, 0);
    return {
      left: Math.min(...boxes.map(({ left }) => left)),
      right: Math.max(...boxes.map(({ right }) => right)),
    };
  });
  const card = article.getBoundingClientRect();
  const inset = (card.width - contentWidth(article)) / 2;
  // A browser's own table cell has 1 px of padding.
  expect(Math.abs(columns[0]!.left - card.left - inset)).toBeLessThan(1.5);
  expect(Math.abs(card.right - inset - columns[3]!.right)).toBeLessThan(1.5);
  return {
    oneLine: oneLine[0]!,
    lead: columns[1]!.left - card.left - inset,
    gaps: [1, 2, 3].map((at) => columns[at]!.left - columns[at - 1]!.right),
  };
};

const overlong = "Pneumonoultramicroscopicsilicovolcanoconiosis";
const header = { units: "Units", item: "Contents", price: "Price", amount: "Amount" };
const tableRoles = [
  ["table", "table"],
  ["thead, tbody", "rowgroup"],
  ["tr", "row"],
  ['[scope="col"]', "columnheader"],
  ['[scope="row"]', "rowheader"],
  ["td", "cell"],
] as const;

describe.each(
  [320, 390, 1024].flatMap((width) =>
    [100, 130].flatMap((scale) =>
      [false, true].map((historical) => ({ width, scale, historical })),
    ),
  ),
)("the receipt at $width px, $scale% text, found again: $historical", (at) => {
  const { width, scale, historical } = at;
  beforeEach(() => tillPageAt(width, scale));
  afterEach(closeTillPage);

  it("draws the card as wide as its column", async () => {
    const article = await mountReceipt([{ kind: "text", text: "Fish", indent: 0 }], historical);
    expect(article.getBoundingClientRect().width).toBe(
      width === 1024 ? 352 : width - (historical ? 32 : 48),
    );
  });

  it.each([false, true])(
    "keeps figures, headings and a dish's words whole, with a VAT column: %s",
    async (withRate) => {
      const rate = "10\u00a0%";
      const article = await mountReceipt(
        [
          {
            kind: "table",
            table: {
              header: withRate ? { ...header, rate: "VAT" } : header,
              withRate,
              rows: [
                {
                  units: "2",
                  item: "Strawberries with cream",
                  price: "9,09",
                  amount: "18,18",
                  rate,
                },
                { units: "0,35 kg", item: "Fish", price: "26,00", amount: "1.234,56", rate },
                { units: "1", item: overlong, itemIndent: 2, price: "0,91", amount: "0,91", rate },
              ],
            },
          },
          {
            kind: "taxTable",
            header: { rate: "Rate", base: "Base", tax: "VAT", total: "Total" },
            rows: [{ rate: `A ${rate}`, base: "1.234,56", tax: "123,46", total: "1.358,02" }],
          },
        ],
        historical,
      );
      expectTextInside(article);
      for (const [part, role] of tableRoles)
        for (const element of article.querySelectorAll(part))
          expect(element.getAttribute("role"), part).toBe(role);
      for (const cell of article.querySelectorAll("thead th, td, table:last-child tbody th"))
        expect(textRects(cell), cell.textContent!).toHaveLength(1);
      const names = [...article.querySelectorAll("table:first-child tbody th")];
      for (const [word, lines] of wordLines(names[0]!)) expect(lines, word).toBe(1);
      expect(textRects(names[2]!).length).toBeGreaterThan(1);
      expect(textRects(names[2]!)[0]!.left).toBeGreaterThan(textRects(names[0]!)[0]!.left + 5);

      const lines = [...article.querySelectorAll("table:first-child tr")];
      const stacked = width === 320 || scale === 130;
      const columns = (withRate ? [1, 3, 4, 5] : [1, 3, 4]).map((column) => {
        const boxes = lines.map(
          (line) => textRects(line.querySelector(`:nth-child(${column})`)!)[0]!,
        );
        for (const { right } of boxes) expect(right).toBeCloseTo(boxes[0]!.right, 0);
        return { left: Math.min(...boxes.map(({ left }) => left)), right: boxes[0]!.right };
      });
      const card = article.getBoundingClientRect();
      const inset = (card.width - contentWidth(article)) / 2;
      // A browser's own table cell has 1 px of padding.
      expect(Math.abs(columns[0]!.left - card.left - inset)).toBeLessThan(1.5);
      if (stacked)
        for (const [at, { left }] of columns.entries())
          if (at > 1) expect(left - columns[at - 1]!.right).toBeGreaterThanOrEqual(12);

      for (const line of lines) {
        const heading = line.querySelector("[data-label], [scope=row]")!;
        const { bottom } = textRects(heading).at(-1)!;
        const tops = [...line.children].slice(2).map((cell) => textRects(cell)[0]!.top);
        for (const top of tops) expect(top, line.textContent!).toBeCloseTo(tops[0]!, 0);
        expect(bottom <= tops[0]!, line.textContent!).toBe(stacked);
        const [units, name] = [...line.children].map((cell) => textRects(cell));
        expect(units![0]!.top, line.textContent!).toBeCloseTo(name![0]!.top, 0);
        for (const { left } of name!) {
          expect(left, line.textContent!).toBeCloseTo(name![0]!.left, 0);
          expect(left, line.textContent!).toBeGreaterThan(units![0]!.right + (stacked ? 7 : 3));
        }
      }
      if (!stacked) return;
      const wrapped = textRects(names[2]!);
      const lineHeight = wrapped[1]!.top - wrapped[0]!.top;
      for (const [index, line] of lines.entries()) {
        const [, name, price] = [...line.children].map((cell) => textRects(cell));
        expect(price![0]!.top - name!.at(-1)!.top, line.textContent!).toBeCloseTo(lineHeight, 0);
        const next = lines[index + 1];
        if (next)
          expect(
            textRects(next.children[1]!)[0]!.top - price![0]!.top,
            line.textContent!,
          ).toBeGreaterThanOrEqual(lineHeight + 11);
      }
    },
  );

  it("draws an everyday tax table on one line, its figures spread across the card", async () => {
    const article = await mountReceipt([everydayTax], historical);
    const { oneLine, gaps } = taxTableLook(article);
    expect(oneLine).toBe(true);
    for (const gap of gaps) expect(gap).toBeGreaterThan(16);
  });

  // At 320 px and 130% text these amounts alone are wider than a found receipt's card.
  it.skipIf(width === 320 && scale === 130 && historical)(
    "gives a tax rate its own line only where five-figure amounts do not fit beside it",
    async () => {
      const article = await mountReceipt([fiveFigureTax], historical);
      const { oneLine, lead, gaps } = taxTableLook(article);
      expect(oneLine).toBe(scale === 130 ? width > 320 && !historical : width > 320 || !historical);
      if (oneLine) return;
      for (const gap of gaps.slice(1)) expect(gap).toBeGreaterThanOrEqual(lead);
    },
  );

  it("parts whole prices from amounts in the narrow form, and sets the line under the dishes in", async () => {
    const rows = [{ units: "0,35 kg", item: "Fish", price: "1.234,56", amount: "12.345,60" }];
    const article = await mountReceipt(
      [
        { kind: "table", table: { header, withRate: false, rows } },
        { kind: "text", text: "    Prices exclude VAT", indent: 4 },
      ],
      historical,
    );
    for (const cell of article.querySelectorAll("td"))
      expect(textRects(cell), cell.textContent!).toHaveLength(1);
    const [price, amount, note] = ["td:nth-child(3)", "td:nth-child(4)", ".receipt-line"].map(
      (part) => textRects(article.querySelector(part)!)[0]!,
    );
    if (width === 320 || scale === 130)
      expect(amount!.left - price!.right).toBeGreaterThanOrEqual(12);
    expect(note!.left).toBeGreaterThan(article.getBoundingClientRect().left + 25);
  });

  it("keeps a long unit, wide figures and a VAT column inside the card", async () => {
    const figures = { price: "12.345,67", amount: "12.345,67", rate: "10,5\u00a0%" };
    const article = await mountReceipt(
      [
        {
          kind: "table",
          table: {
            header: { ...header, item: "Description", amount: "Amount due", rate: "VAT" },
            withRate: true,
            rows: [
              { units: "12 tasting menu portions", item: "Strawberries", ...figures },
              { units: "1", item: overlong, ...figures },
            ],
          },
        },
        {
          kind: "taxTable",
          header: { rate: "Rate", base: "Base", tax: "VAT", total: "Total" },
          rows: [
            { rate: "A 10,5\u00a0%", base: "12.345,67", tax: "12.345,67", total: "12.345,67" },
          ],
        },
      ],
      historical,
    );
    expectTextInside(article);
    // At 320 px and 130% text this row of figures is wider than a found receipt's card.
    if (!(width === 320 && scale === 130 && historical))
      for (const figure of article.querySelectorAll("table:first-child td:nth-child(n + 3)"))
        expect(textRects(figure), figure.textContent!).toHaveLength(1);
    const units = article.querySelector("td")!;
    const price = article.querySelector("td:nth-child(3)")!;
    const nameLines = textRects(article.querySelector("tbody th")!);
    const unitLines = textRects(units);
    for (const line of unitLines) expect(line.right).toBeLessThan(nameLines[0]!.left - 3);
    if (width === 320 || scale === 130) {
      expect(nameLines).toHaveLength(1);
      const wrapped = textRects(article.querySelectorAll("tbody th")[1]!);
      const lineHeight = wrapped[1]!.top - wrapped[0]!.top;
      expect(textRects(price)[0]!.top - unitLines.at(-1)!.top).toBeCloseTo(lineHeight, 0);
    } else
      for (const line of unitLines)
        expect(line.right).toBeLessThanOrEqual(textRects(price)[0]!.left);
    expect(units.textContent).toBe("12\u00a0tasting menu portions");
    const text = document.createTreeWalker(units, NodeFilter.SHOW_TEXT).nextNode()!;
    expect(textRange(text, 0, "12 tasting".length).getClientRects()).toHaveLength(1);
  });

  it.each([
    ["2  ", "0,35 kg  "],
    ["2 × ", "0,35 kg "],
  ])("starts a weighed dish where a counted one starts: %j, %j", async (counted, weighed) => {
    const name = "Grilled wild fish of the day with roasted seasonal vegetables and lemon sauce";
    const article = await mountReceipt(
      [
        ...[counted, weighed].map((after) => ({
          kind: "amount" as const,
          caption: `${after}${name}`,
          amount: "9,10",
          indent: { after },
        })),
        { kind: "text", text: "26,00 € / kg", indent: weighed.length },
      ],
      historical,
    );
    const [countedLines, weighedLines] = [
      ...article.querySelectorAll(".receipt-amount > span:first-child"),
    ].map(textRects);
    const start = article.querySelector(".receipt-amount")!.getBoundingClientRect().left;
    expect(countedLines![0]!.left).toBeCloseTo(start, 0);
    expect(weighedLines![0]!.left).toBeCloseTo(start, 0);
    const [unitPrice] = textRects(article.querySelector(".receipt-line:last-child span")!);
    const second = weighedLines!.find(({ top }) => top > weighedLines![0]!.bottom - 1)!;
    expect(second.left).toBeCloseTo(unitPrice!.left, 0);
    expect(second.left).toBeGreaterThan(countedLines!.at(-1)!.left);
  });
});

describe("the receipt's tax table, as its room changes", () => {
  beforeEach(() => tillPageAt(390, 100));
  afterEach(closeTillPage);

  it("moves the rate to its own line and back when the window turns, reporting no resize loop", async () => {
    const reported: string[] = [];
    const report = ({ message }: ErrorEvent) => reported.push(message);
    window.addEventListener("error", report);
    onTestFinished(() => window.removeEventListener("error", report));
    const article = await mountReceipt([fiveFigureTax], true);
    expect(taxTableLook(article).oneLine).toBe(true);
    await page.viewport(320, 1000);
    await taxTableDrawn();
    expect(taxTableLook(article).oneLine).toBe(false);
    await page.viewport(390, 1000);
    await taxTableDrawn();
    expect(taxTableLook(article).oneLine).toBe(true);
    expect(reported).toEqual([]);
  });

  it.each([2, 0.1])(
    "moves the rate to its own line on a card %d px narrower than the row, and back",
    async (short) => {
      const article = await mountReceipt([fiveFigureTax], true);
      const table = article.querySelector("table")!;
      table.style.inlineSize = "min-content";
      const row = table.getBoundingClientRect().width;
      table.style.inlineSize = "";
      article.style.boxSizing = "content-box";
      const oneLineIn = async (room: number) => {
        article.style.width = `${room}px`;
        await taxTableDrawn();
        return taxTableLook(article).oneLine;
      };
      expect(await oneLineIn(row)).toBe(true);
      expect(await oneLineIn(row - short)).toBe(false);
      expect(await oneLineIn(row)).toBe(true);
    },
  );

  it("moves the rate to its own line when the text grows", async () => {
    const article = await mountReceipt([fiveFigureTax], true);
    expect(taxTableLook(article).oneLine).toBe(true);
    await pageAt(390, 1000, 130);
    await taxTableDrawn();
    expect(taxTableLook(article).oneLine).toBe(false);
  });

  it("gives the rate its own line before the receipt's first paint", async () => {
    await page.viewport(320, 1000);
    const painted = nextFrame();
    const { el } = await drawReceipt([sixFigureTax]);
    const { oneLine } = taxTableLook(el.shadowRoot!.querySelector("article")!);
    expect(painted()).toBe(false);
    expect(oneLine).toBe(false);
  });

  it("measures again before the next paint when another receipt takes its place", async () => {
    await page.viewport(320, 1000);
    const article = await mountReceipt([everydayTax], true);
    const view = (article.getRootNode() as ShadowRoot).host as TillTicketView;
    const show = async (element: ReceiptElement) => {
      const painted = nextFrame();
      view.result = { ...view.result, receiptPreview: [element] };
      await view.updateComplete;
      const { oneLine } = taxTableLook(view.shadowRoot!.querySelector("article")!);
      expect(painted()).toBe(false);
      await taxTableDrawn();
      expect(taxTableLook(view.shadowRoot!.querySelector("article")!).oneLine).toBe(oneLine);
      return oneLine;
    };
    expect(await show(sixFigureTax)).toBe(false);
    expect(await show(everydayTax)).toBe(true);
  });

  it("keeps the page scrolled to its end when the receipt is drawn again", async () => {
    await page.viewport(320, 200);
    const article = await mountReceipt([sixFigureTax]);
    const view = (article.getRootNode() as ShadowRoot).host as TillTicketView;
    const scroller = document.scrollingElement as HTMLElement;
    // Chromium would otherwise put back a position that WebKit loses.
    scroller.style.overflowAnchor = "none";
    onTestFinished(() => void scroller.style.removeProperty("overflow-anchor"));
    scroller.scrollTop = scroller.scrollHeight;
    const end = scroller.scrollTop;
    expect(end).toBeGreaterThan(0);
    expect(end).toBeCloseTo(scroller.scrollHeight - scroller.clientHeight, 0);
    view.requestUpdate();
    await view.updateComplete;
    await taxTableDrawn();
    expect(taxTableLook(article).oneLine).toBe(false);
    expect(scroller.scrollTop).toBe(end);
    expect(article.style.blockSize).toBe("");
  });

  it("fits a receipt drawn while hidden once it is shown", async () => {
    await page.viewport(320, 1000);
    const article = await mountReceipt([everydayTax], true);
    const view = (article.getRootNode() as ShadowRoot).host as TillTicketView;
    view.style.display = "none";
    await taxTableDrawn();
    view.result = { ...view.result, receiptPreview: [sixFigureTax] };
    await view.updateComplete;
    await taxTableDrawn();
    view.style.display = "";
    await taxTableDrawn();
    expect(taxTableLook(view.shadowRoot!.querySelector("article")!).oneLine).toBe(false);
  });
});

describe("where the receipt's figures move below their dishes", () => {
  afterEach(closeTillPage);

  it("keeps the columns after a sale on a 390 px phone with 10 px to spare", async () => {
    await tillPageAt(390, 100);
    const rows = [{ units: "2", item: "Fish", price: "9,09", amount: "18,18" }];
    const article = await mountReceipt([
      { kind: "table", table: { header, withRate: false, rows } },
    ]);
    article.style.marginInlineEnd = "10px";
    expect(article.getBoundingClientRect().width).toBe(390 - 48 - 10);
    const [, name, price] = [...article.querySelectorAll("tbody :is(td, th)")].map(textRects);
    expect(price![0]!.top).toBeCloseTo(name![0]!.top, 0);
  });

  it("keeps a dish's words whole beside a VAT column, found again on a 344 px phone", async () => {
    await tillPageAt(344, 100);
    const figures = { price: "319,48", amount: "1.118,18", rate: "10\u00a0%" };
    const rows = [{ units: "3,50 kg", item: "Mediterranean prawns", ...figures }];
    const article = await mountReceipt(
      [{ kind: "table", table: { header: { ...header, rate: "VAT" }, withRate: true, rows } }],
      true,
    );
    expectTextInside(article);
    for (const [word, lines] of wordLines(article.querySelector("tbody th")!))
      expect(lines, word).toBe(1);
  });
});
