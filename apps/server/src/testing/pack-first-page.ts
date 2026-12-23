export async function firstPageText(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loading = getDocument({ data: new Uint8Array(bytes).slice(), useSystemFonts: false });
  try {
    const content = await (await (await loading.promise).getPage(1)).getTextContent();
    return content.items
      .flatMap((item) => ("str" in item ? [item.str] : []))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  } finally {
    await loading.destroy();
  }
}
