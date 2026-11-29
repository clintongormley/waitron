import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Page } from "playwright";
import type { BrowserCommand } from "vitest/node";

export const printMenuPdf: BrowserCommand<[string]> = async (context, html) => {
  const { page } = context as unknown as { page: Page };
  const documentPage = await page.context().newPage();
  try {
    // Keep the preview's origin so the copied document can load the same fonts.
    const printUrl = new URL("/__print-menu", page.url()).href;
    await documentPage.route(printUrl, (route) =>
      route.fulfill({ contentType: "text/html; charset=utf-8", body: html }),
    );
    await documentPage.goto(printUrl);
    await documentPage.evaluate(() => document.fonts.ready);
    const bytes = await documentPage.pdf({ preferCSSPageSize: true });
    const task = getDocument({ data: new Uint8Array(bytes) });
    try {
      const pdf = await task.promise;
      return await Promise.all(
        Array.from({ length: pdf.numPages }, async (_, index) => {
          const page = await pdf.getPage(index + 1);
          const text = await page.getTextContent();
          return text.items.flatMap((item) => ("str" in item ? [item.str] : [])).join(" ");
        }),
      );
    } finally {
      await task.destroy();
    }
  } finally {
    await documentPage.close();
  }
};
