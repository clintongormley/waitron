import { decimal, sumDecimals } from "@waitron/shared";
import { type TemplateResult, html, nothing } from "lit";
import type { TableSetMenuBill } from "../state/table-set-menu-bill.js";
import type { OrderSelection } from "../state/order-selection.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import {
  draftFamilyHeader,
  groupDraftPortions,
  portionNeedsOwnRow,
  splitDraftLine,
} from "../widgets/draft-portions.js";
import { draftGrip } from "../widgets/draft-row.js";

interface TableDraftPortionRows {
  coursePrices?: TableSetMenuBill["draft"];
  store: WorkingOrderStore;
  section: readonly number[];
  place: string;
  openPortions: WeakMap<OrderLine, string>;
  selecting: boolean;
  selected: OrderSelection;
  tickOff: boolean;
  canToggle(): boolean;
  payFirst: boolean;
  canEdit(line: OrderLine): boolean;
  marked(line: OrderLine): boolean;
  mustShow(line: OrderLine): boolean;
  dragging(line: OrderLine): boolean;
  line(line: OrderLine, index: number, portion: boolean): TemplateResult | typeof nothing;
  tick(lines: readonly OrderLine[]): void;
  tickControl(line: OrderLine, index: number, ticked: boolean, toggle: () => void): TemplateResult;
  sheet(
    family: readonly OrderLine[],
    index: number,
    current: () => boolean,
  ): {
    open: () => void;
    wrap: (opener: TemplateResult) => TemplateResult;
  };
  update(): void;
}

export function tableDraftPortionRows(view: TableDraftPortionRows) {
  const indexes: number[] = [];
  const portions = new Map<number, "portion" | "folded">();
  const controls = [];
  const { store, section, place, openPortions, selecting } = view;
  const groups = groupDraftPortions(store, section, view.marked);
  for (const members of groups) {
    const first = members[0]!;
    const line = store.lines[first]!;
    const family = members.map((index) => store.lines[index]!);
    const open = family.some((member) => openPortions.get(member) === place);
    for (const member of family) {
      if (open) openPortions.set(member, place);
      else openPortions.delete(member);
    }
    if (members.length === 1) {
      indexes.push(first);
      controls.push(view.line(line, first, false));
      continue;
    }
    const mustShow = family.some(
      (member) => view.marked(member) || portionNeedsOwnRow(member) || view.mustShow(member),
    );
    const expanded = open || mustShow;
    const latest = members.find((index) => store.lines[index] === store.lastAdded);
    const allSelected = family.every((member) => view.selected.has(member));
    const current = () => family.every(view.canEdit);
    const choose = () => {
      if (current() && !view.tickOff) view.tick(family);
    };
    controls.push(
      draftFamilyHeader({
        family,
        coursePrices: view.coursePrices,
        indexes: members,
        dragging: family.some(view.dragging),
        expanded,
        keepsOpen: mustShow,
        lastAddedIndex: expanded ? undefined : latest,
        canToggle: () => view.canToggle() && current(),
        sheet: selecting ? undefined : view.sheet(family, first, current),
        toggle: () => {
          for (const member of family) {
            if (expanded) {
              openPortions.delete(member);
              if (!allSelected) view.selected.delete(member);
            } else {
              openPortions.set(member, place);
              splitDraftLine(store, member);
            }
          }
          view.update();
        },
        selecting: selecting
          ? { ticked: allSelected, disabled: view.tickOff, toggle: choose }
          : undefined,
        lead:
          expanded || store.editsLocked
            ? nothing
            : html` ${view.payFirst ? nothing : draftGrip(first, members)}
              ${view.tickControl(
                {
                  ...line,
                  quantity: sumDecimals(family.map((member) => decimal(member.quantity))),
                },
                first,
                allSelected,
                choose,
              )}`,
      }),
    );
    if (expanded) {
      for (const index of members) {
        indexes.push(index);
        portions.set(index, "portion");
        controls.push(view.line(store.lines[index]!, index, true));
      }
    } else {
      indexes.push(first);
      portions.set(first, "folded");
    }
  }
  return { indexes, portions, controls };
}
