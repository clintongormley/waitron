/** A table offers its search, filters and column chooser from this many rows: past about eight. */
export const TABLE_TOOLS_FROM_ROWS = 9;

export function showsTableTools(rowCount: number): boolean {
  return rowCount >= TABLE_TOOLS_FROM_ROWS;
}
