import { html, type TemplateResult } from "lit";
import { partyTablesName } from "@waitron/shared";
import "@waitron/ui/src/components/wt-choice-tile.js";
import { fill, t } from "../i18n/t.js";
import { awaitingClearing } from "../state/table-precedence.js";
import { needsMovingToday, shownName, shownUnder, tablesTitle } from "../state/floor-today.js";
import type { TableActionRevisions, TableParty, TableState } from "../api/floor-api.js";

/** The party a picker showed seated at a table, which a move sends as what it read there; null for
 * a table it showed free. */
export type SeatedRead = Pick<TableParty, "id" | "revision"> | null;

export function seatedRead(table: TableState): SeatedRead {
  return table.party === null ? null : { id: table.party.id, revision: table.party.revision };
}

/** What a move or join sends of who it read at its target table: that party and its revision, null
 * for a table read free, and nothing for a table of the acting party itself. */
export function otherPartyRead(
  seated: SeatedRead,
  ownPartyId: string | null,
): Pick<TableActionRevisions, "otherPartyId" | "expectedOtherPartyRevision"> {
  if (seated === null) return { otherPartyId: null };
  if (seated.id === ownPartyId) return {};
  return { otherPartyId: seated.id, expectedOtherPartyRevision: seated.revision };
}

/** The shown names of the tables `ids` names that `tables` lists, a named group's once
 * (`partyTableLabels`, `packages/db/src/party-table-labels.ts`). */
export function shownTableNames(ids: readonly string[], tables: readonly TableState[]): string[] {
  const listedGroups = new Set<string>();
  return ids.flatMap((id) => {
    const table = tables.find((each) => each.id === id);
    if (table === undefined) return [];
    const joinId = table.today?.joinId ?? null;
    if (joinId !== null && table.today?.joinName != null) {
      if (listedGroups.has(joinId)) return [];
      listedGroups.add(joinId);
    }
    return shownUnder(table);
  });
}

export function partyTablesLabel(party: TableParty, tables: readonly TableState[]): string {
  return partyTablesName(shownTableNames(party.tableIds, tables));
}

export function tablesLabel(ids: readonly string[], tables: readonly TableState[]): string {
  return tablesTitle(shownTableNames(ids, tables));
}

/** The party's own name, else its tables as one list ("4 and 5"); paper keeps `displayName`'s "4, 5". */
export function partyTitle(party: TableParty, tables: readonly TableState[]): string {
  if (party.name !== null) return party.name;
  const names = shownTableNames(party.tableIds, tables);
  return names.length === 0 ? party.displayName : tablesTitle(names);
}

export function partyHeadingName(party: TableParty, tables: readonly TableState[]): string {
  const labels = tablesLabel(party.tableIds, tables);
  return party.name === null
    ? labels
    : fill(t("table.party_scope"), { name: party.name, tables: labels });
}

export function tableChoice(
  table: TableState,
  hint: string,
  pick: (event: Event) => void,
  disabled = false,
  label = shownName(table),
): TemplateResult {
  return html`<wt-choice-tile
    check-position="none"
    data-target=${table.id}
    .label=${label}
    .hint=${hint}
    .disabled=${disabled}
    @click=${(event: Event) => {
      if (!disabled) pick(event);
    }}
  ></wt-choice-tile>`;
}

export function tableTargetHint(
  table: TableState,
  ownPartyId?: string,
  occupiedHint?: string,
): string {
  if (awaitingClearing(table)) return t("floor.needs_clearing");
  if (needsMovingToday(table)) return t("floor.needs_moving");
  const held = table.party;
  if (held === null)
    return table.nextReservation === null
      ? t("floor.free")
      : fill(t("seat.booked_for"), { time: table.nextReservation.time });
  if (held.id === ownPartyId) return t("table.this_party");
  return (
    occupiedHint ??
    (held.name === null ? t("floor.status_seated") : fill(t("table.held_by"), { party: held.name }))
  );
}

/** One table a person may name, with its condition. A table that needs clearing or moving is
 * listed but cannot be chosen. `ownPartyId` names the acting party, whose tables read
 * as theirs. */
export function tableTarget(
  table: TableState,
  ownPartyId: string | undefined,
  pick: (table: TableState) => void,
  zoneClosed = false,
  occupiedHint?: string,
): TemplateResult {
  const blocked = awaitingClearing(table) || needsMovingToday(table);
  const condition = tableTargetHint(table, ownPartyId, occupiedHint);
  const state = zoneClosed ? `${condition} · ${t("floor.closed")}` : condition;
  return tableChoice(table, state, () => pick(table), blocked);
}
