import { searchControls } from "./search.js";

export function removeFilterLabel(language: string, filter: string): string {
  return `${searchControls(language).removeFilter} ${filter}`;
}
