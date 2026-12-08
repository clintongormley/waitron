import { type NameSearch, foldCache } from "@waitron/shared";

const foldTrailing = foldCache<{ trailing?: string }>();

/** `search` over one run of options: those whose own text matches, closest first, then those that
 * match only with their trailing text added, closest first. `folded` gives an option's own text,
 * folded. */
export function searchOptions<T extends { trailing?: string }>(
  search: NameSearch,
  run: readonly T[],
  folded: (option: T) => string,
): T[] {
  const byText = search(run.map((option) => [option, folded(option)] as const));
  const found = new Set(byText);
  const rest = run.filter((option) => option.trailing && !found.has(option));
  const byTrailing = search(
    rest.map((option) => {
      const trailing = foldTrailing(option, option.trailing!);
      return [option, [folded(option), trailing]] as const;
    }),
  );
  return [...byText, ...byTrailing];
}
