import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { receiptLabelsFor } from "@waitron/country-packs";
import { formatMoney } from "../src/receipt-money.js";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";
import { expect, it } from "vitest";

it("renders English sample identities and dishes while retaining the Spanish invoice presentation", async () => {
  const out = mkdtempSync(join(tmpdir(), "waitron-receipt-look-"));
  try {
    execFileSync(
      process.execPath,
      ["--import", "tsx", "scripts/receipt-look.ts", out, "--skip-a4-pictures"],
      {
        cwd: new URL("..", import.meta.url),
        timeout: 90_000,
        stdio: "pipe",
      },
    );
    const files = readdirSync(out);
    const texts: Record<string, string> = {};
    for (const file of files.filter((name) => name.endsWith(".pdf"))) {
      const loading = getDocument({ data: Uint8Array.from(readFileSync(join(out, file))) });
      try {
        const pdf = await loading.promise;
        const pages: string[] = [];
        for (let number = 1; number <= pdf.numPages; number++) {
          const page = await pdf.getPage(number);
          const content = await page.getTextContent();
          pages.push(content.items.flatMap((item) => ("str" in item ? [item.str] : [])).join(" "));
        }
        texts[file] = pages.join(" ").replace(/\s+/g, " ");
      } finally {
        await loading.destroy();
      }
    }
    expect(Object.keys(texts)).toHaveLength(49);
    const spanish = receiptLabelsFor("es-ES");
    for (const locale of ["es-ES", "en-GB", "ca-ES", "gl-ES", "eu-ES"] as const) {
      const labels = receiptLabelsFor(locale);
      expect(texts[`reissued-${locale}-a4.pdf`]).toContain(labels.replacesSimplifiedInvoice);
      expect(texts[`credit-${locale}-a4.pdf`]).toContain(labels.creditsSimplifiedInvoice);
    }
    for (const [locale, change, reduction, back] of [
      ["es-ES", "−33,00 €", "−55,00", "22,00"],
      ["en-GB", "−€33.00", "−55.00", "22.00"],
    ] as const) {
      const labels = receiptLabelsFor(locale);
      const backedOut = texts[`backed-out-${locale}-a4.pdf`]!;
      const advance = labels.advanceNoLongerTakenOff.replace("{number}", "S/90");
      expect(backedOut).toContain(
        `${labels.rectificationAmount}: ${change} (${labels.reduction.toLocaleLowerCase(locale)} ${reduction}; ${advance} +${back})`,
      );
      expect(backedOut.split("S/90")).toHaveLength(2);
      expect(backedOut).not.toContain(labels.paymentOnAccount);
    }
    const deferredEs = texts["a1566-deferred-es-ES-a4.pdf"]!;
    expect(deferredEs).toContain(`${spanish.iban}: ES91 2100 0418 4502 0005 1332`);
    expect(deferredEs).not.toContain(spanish.paid);
    expect(texts["full-weighed-and-counted-a4.pdf"]).toContain("Bloody Mary 1 ");
    expect(texts["full-weighed-and-counted-a4.pdf"]).toContain("0,35 kg");
    const target = texts["full-addresses-match-a4.pdf"]!;
    for (const text of [
      "Water, bread and olive oil",
      "Sample Food Distribution Ltd",
      "215 Sample Avenue",
      "245 Customer Street",
      "36,60",
      "B12345678",
    ])
      expect(target).toContain(text);
    const fixture = texts["full-invoice-a4.pdf"]!;
    for (const text of [
      "Sample Deli Ltd",
      "Customer with a particularly long registered company name Ltd",
      "Set menu with a particularly long name",
      "Mineral water",
      "Mineral water 2 ",
      "19,69",
    ])
      expect(fixture).toContain(text);
    for (const locale of ["es-ES", "en-GB"] as const) {
      const labels = receiptLabelsFor(locale);
      const restated = texts[`restated-${locale}-a4.pdf`]!;
      for (const text of [
        labels.replacesInvoiceInFull,
        "FF/1",
        labels.rectificationAmount,
        locale === "es-ES" ? "15,29" : "15.29",
      ])
        expect(restated).toContain(text);
      expect(restated).not.toContain(locale === "es-ES" ? "19,69" : "19.69");
      // As the live reader prints a restatement: both waters kept, the one given back a discount.
      const money = (amount: string) => formatMoney(amount, locale, "a4");
      const water = locale === "es-ES" ? "Agua mineral" : "Mineral water";
      const rate = locale === "es-ES" ? "10 %" : "10%";
      expect(restated).toContain(
        `${water} 2 ${money("4.00")} ${money("8.00")} ${rate} ${money("8.80")} ${labels.discount} ${money("-4.00")} ${rate} ${money("-4.40")}`,
      );
    }
    const restatedAgain = texts["restated-transfer-es-ES-a4.pdf"]!;
    for (const text of [
      spanish.replacesInvoiceInFull,
      "FR/1",
      "10,89",
      "ES91 2100 0418 4502 0005 1332",
    ])
      expect(restatedAgain).toContain(text);
    expect(restatedAgain).toContain(
      `Agua mineral 2 4,00 € 8,00 € 10 % 8,80 € ${spanish.discount} 100 % −8,00 € 10 % −8,80 €`,
    );
    const correctiveR1 = texts["a1566-corrective-a4.pdf"]!;
    for (const text of ["FR/1", "FF/1", "B11223344", "−8,80"]) expect(correctiveR1).toContain(text);
    for (const text of ["19,69", spanish.change]) expect(correctiveR1).not.toContain(text);
    const allText = Object.values(texts).join(" ");
    for (const dish of [
      "Iberian ham",
      "Extra cheese",
      "Burger",
      "Country bread",
      "Olives",
      "Croquettes",
      "Set menu",
    ])
      expect(allText).toContain(dish);
    for (const text of ["FACTURA", "VERI*FACTU", "TOTAL"]) expect(target).toContain(text);
    for (const file of files.filter((name) => name.endsWith(".png"))) {
      const metadata = await sharp(join(out, file)).metadata();
      expect(metadata.width).toBeGreaterThan(100);
      expect(metadata.height).toBeGreaterThan(100);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
