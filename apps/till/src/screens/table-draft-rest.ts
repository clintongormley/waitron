import type { OrderLine } from "../state/working-order.js";
import type { SubmitDraftDetail } from "./till-table-order-screen.js";

/** `detail` sending only `kept` of its sent lines, each in its own group; a group left with none
 * is dropped. */
export function restOfDraft(
  detail: Partial<SubmitDraftDetail> & Pick<SubmitDraftDetail, "sent" | "groups">,
  kept: readonly OrderLine[],
): Partial<SubmitDraftDetail> {
  const positions = new Map<number, number>();
  detail.sent.forEach((line, index) => {
    if (kept.includes(line)) positions.set(index, positions.size);
  });
  const keeps = (_: unknown, index: number) => positions.has(index);
  return {
    ...detail,
    ...(detail.lines === undefined ? {} : { lines: detail.lines.filter(keeps) }),
    sent: detail.sent.filter(keeps),
    groups: detail.groups.flatMap((group) => {
      const lineIndexes = group.lineIndexes.flatMap((index) => positions.get(index) ?? []);
      return lineIndexes.length === 0 ? [] : [{ ...group, lineIndexes }];
    }),
  };
}
