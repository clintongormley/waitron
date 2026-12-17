/** A CSS string that shows `texts` one under another. Each text's own line breaks would end the
 * string, and "\n" would start a line here where the row shows a space. */
export const rowQuantitiesText = (texts: readonly string[]) => {
  const lines = [...new Set(texts)]
    .sort()
    .map((text) =>
      text
        .replaceAll("\n", " ")
        .replace(/["\\\r\f]/gu, (char) => `\\${char.codePointAt(0)!.toString(16)} `),
    );
  return `"${lines.join("\\a ")}"`;
};
