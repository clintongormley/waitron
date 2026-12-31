import type { DraftLine } from "./order-drafts.js";
import type { GroupLine } from "./order-group-submission.js";
import { RETAINED_COURSE } from "./retained-course.js";
import { SET_MENU_DRAFT_LINE } from "./set-menu-bill.js";
import { STORED_CUSTOM } from "./custom-item.js";

export function draftPricingLine(line: DraftLine, position: number): GroupLine {
  return {
    ...(line.custom === undefined
      ? {}
      : { [STORED_CUSTOM]: line.custom, makeAt: line.makeAt ?? null }),
    [RETAINED_COURSE]: true,
    ...(line.setMenuId === undefined
      ? {}
      : {
          [SET_MENU_DRAFT_LINE]: {
            draftLineId: line.id,
            position,
            setMenuId: line.setMenuId,
          },
        }),
    menuItemId: line.menuItemId,
    quantity: line.quantity,
    options: line.options,
    extras: line.extras,
    ...(line.variantId === null ? {} : { variantId: line.variantId }),
    ...(line.menuVersionId === null ? {} : { menuVersionId: line.menuVersionId }),
    ...(line.courseId === null ? {} : { courseId: line.courseId }),
    ...(line.makeAt == null ? {} : { makeAt: line.makeAt }),
    ...(line.note === null ? {} : { note: line.note }),
  };
}
