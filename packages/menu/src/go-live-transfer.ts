/** The import empties tables in the opposite order to filling them, and emptying `section_members`
 * writes a row for each named folder, so this table is emptied after it. */
export const MENU_BOX_TRANSFER = {
  tables: [{ name: "translation_sources", before: ["section_members"] }],
} as const;
