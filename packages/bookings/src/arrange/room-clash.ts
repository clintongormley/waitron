export interface Stay {
  from: number;
  until: number;
}
export interface Occupation extends Stay {
  tableIds: readonly string[];
}
export function overlap(a: Stay, b: Stay): boolean {
  return a.from < b.until && b.from < a.until;
}
export function clash(a: Occupation, b: Occupation): boolean {
  return overlap(a, b) && a.tableIds.some((id) => b.tableIds.includes(id));
}
