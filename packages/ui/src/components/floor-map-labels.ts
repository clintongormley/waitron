import { partyTablesName } from "@waitron/shared";

const collator = new Intl.Collator(undefined, { numeric: true });

/** The order the map names a merge's labels in, and so the order a waiter reads them. */
export const inNumberOrder = (a: string, b: string): number => collator.compare(a, b);

export const MAP_SEPARATOR = "+";

/** Names the labels in the order given. */
export const mapLabel = (labels: readonly string[], separator = MAP_SEPARATOR): string =>
  partyTablesName(labels, separator);

/** A merge's name when it has none for today: its labels in number order, then `mapLabel`. */
export const mergeLabel = (labels: readonly string[], separator = MAP_SEPARATOR): string =>
  mapLabel([...labels].sort(inNumberOrder), separator);

interface LabelledGroup {
  label: string;
  members: readonly { label: string; name?: string | undefined; groupName?: string | undefined }[];
}

/** A linked party's name: its groups' names in the order given where any of its tables is named,
 * otherwise all its tables' labels as one merge. */
export function linkedPartyLabel(
  groups: readonly LabelledGroup[],
  separator = MAP_SEPARATOR,
): string {
  const named = groups.some((g) =>
    g.members.some((m) => m.name !== undefined || m.groupName !== undefined),
  );
  return named
    ? mapLabel(
        groups.map((g) => g.label),
        separator,
      )
    : mergeLabel(
        groups.flatMap((g) => g.members.map((m) => m.label)),
        separator,
      );
}
