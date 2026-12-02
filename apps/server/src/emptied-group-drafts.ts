import { and, eq, inArray, or, sql } from "drizzle-orm";
import {
  nowIso,
  orderDraftLines,
  orderDrafts,
  orderGroups,
  statementChunks,
  type Transaction,
} from "@waitron/db";

type PlacedLine = {
  id: string;
  draftId: string;
  slot: number;
  joinGroupId: string | null;
  afterGroupId: string | null;
  beforeGroupId: string | null;
};

/**
 * Places again every open New order of the party that names one of these held groups, which have
 * just been removed for being empty, so it can still be sent: its dishes joined to a removed group
 * become a new held group where that group stood, and its groups placed before or after one are
 * placed after the held group before it, else before the held group after it, else at the end.
 * Each such New order's revision moves on once.
 */
export async function replaceRemovedGroupsInDrafts(
  tx: Transaction,
  partyId: string,
  removedIds: Iterable<string>,
): Promise<void> {
  const removed = new Set(removedIds);
  if (removed.size === 0) return;
  const named = [...removed];
  const naming = await tx
    .selectDistinct({ id: orderDraftLines.draftId })
    .from(orderDraftLines)
    .innerJoin(orderDrafts, eq(orderDrafts.id, orderDraftLines.draftId))
    .where(
      and(
        eq(orderDrafts.partyId, partyId),
        eq(orderDrafts.state, "open"),
        or(
          inArray(orderDraftLines.joinGroupId, named),
          inArray(orderDraftLines.afterGroupId, named),
          inArray(orderDraftLines.beforeGroupId, named),
        ),
      ),
    );
  if (naming.length === 0) return;
  const draftIds = naming.map(({ id }) => id);
  const groups = await tx
    .select({ id: orderGroups.id, position: orderGroups.position })
    .from(orderGroups)
    .where(
      and(
        eq(orderGroups.partyId, partyId),
        or(eq(orderGroups.state, "held"), inArray(orderGroups.id, named)),
      ),
    )
    .orderBy(orderGroups.position);
  const lines: PlacedLine[] = await tx
    .select({
      id: orderDraftLines.id,
      draftId: orderDraftLines.draftId,
      slot: orderDraftLines.slot,
      joinGroupId: orderDraftLines.joinGroupId,
      afterGroupId: orderDraftLines.afterGroupId,
      beforeGroupId: orderDraftLines.beforeGroupId,
    })
    .from(orderDraftLines)
    .where(inArray(orderDraftLines.draftId, draftIds));
  const changed = draftIds.flatMap((draftId) =>
    placeAgain(
      groups,
      removed,
      lines.filter((line) => line.draftId === draftId),
    ),
  );
  for (const chunk of statementChunks(orderDraftLines, changed)) {
    const values = sql.join(
      chunk.map(
        (line) =>
          sql`(${line.id}, ${line.slot}, ${line.joinGroupId}, ${line.afterGroupId}, ${line.beforeGroupId})`,
      ),
      sql`, `,
    );
    await tx.execute(sql`with placed(id, slot, join_group_id, after_group_id, before_group_id)
      as (values ${values})
      update order_draft_lines set slot = placed.slot, join_group_id = placed.join_group_id,
        after_group_id = placed.after_group_id, before_group_id = placed.before_group_id
      from placed where order_draft_lines.id = placed.id`);
  }
  await tx
    .update(orderDrafts)
    .set({ revision: sql`${orderDrafts.revision} + 1`, updatedAt: nowIso() })
    .where(inArray(orderDrafts.id, draftIds));
}

/**
 * One draft's lines whose place changes. Slots are renumbered in the order the till lays new groups
 * out (`placeAmongGroups` in the till's `draft-place.ts`), each removed group's dishes standing
 * where that group stood.
 */
function placeAgain(
  groups: readonly { id: string; position: number }[],
  removed: ReadonlySet<string>,
  lines: readonly PlacedLine[],
): PlacedLine[] {
  const held = groups.filter(({ id }) => !removed.has(id));
  const anchors = new Map(
    groups
      .filter(({ id }) => removed.has(id))
      .map(({ id, position }) => {
        const before = held.filter((group) => group.position < position).at(-1);
        const after = held.find((group) => group.position > position);
        const anchor =
          before !== undefined
            ? { afterGroupId: before.id, beforeGroupId: null }
            : { afterGroupId: null, beforeGroupId: after?.id ?? null };
        return [id, anchor] as const;
      }),
  );
  const known = new Set(groups.map(({ id }) => id));
  const slotsWhere = (test: (line: PlacedLine) => boolean) =>
    [...new Set(lines.filter((line) => line.slot > 0 && test(line)).map(({ slot }) => slot))].sort(
      (a, b) => a - b,
    );
  const order: (number | string)[] = [
    ...groups.flatMap(({ id }) => [
      ...slotsWhere((line) => line.beforeGroupId === id),
      ...(anchors.has(id) && lines.some((line) => line.joinGroupId === id) ? [id] : []),
      ...slotsWhere((line) => line.beforeGroupId === null && line.afterGroupId === id),
    ]),
    ...slotsWhere((line) => !known.has(line.beforeGroupId ?? line.afterGroupId ?? "")),
  ];
  const slotOf = (place: number | string) => order.indexOf(place) + 1;
  return lines.flatMap((line) => {
    const named = line.beforeGroupId ?? line.afterGroupId;
    const next =
      line.joinGroupId !== null && anchors.has(line.joinGroupId)
        ? {
            ...line,
            slot: slotOf(line.joinGroupId),
            joinGroupId: null,
            ...anchors.get(line.joinGroupId)!,
          }
        : line.slot === 0
          ? line
          : named !== null && anchors.has(named)
            ? { ...line, slot: slotOf(line.slot), joinGroupId: null, ...anchors.get(named)! }
            : { ...line, slot: slotOf(line.slot) };
    const same =
      next.slot === line.slot &&
      next.joinGroupId === line.joinGroupId &&
      next.afterGroupId === line.afterGroupId &&
      next.beforeGroupId === line.beforeGroupId;
    return same ? [] : [next];
  });
}
