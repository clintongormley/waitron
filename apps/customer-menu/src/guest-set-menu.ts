import { defaults, evaluate, type Picks } from "./guest-modifiers.js";
import { decimal, formatQuantityName, sumDecimals, type GuestMember } from "@waitron/shared";

export type GuestSet = Extract<GuestMember, { kind: "set_menu" }>;
type Course = GuestSet["lines"][number];
type Choice = Course["choices"][number];
type Identity = Pick<Choice, "menuItemId" | "variantId">;

export function findSet(members: GuestMember[], id: string): GuestSet | undefined {
  for (const member of members) {
    if (member.kind === "set_menu" && member.setMenuId === id) return member;
    if (member.kind === "section") {
      const match = findSet(member.members, id);
      if (match) return match;
    }
  }
}

type SetPick = Identity & { answers: Picks };
function samePick(a: Identity, b: Identity) {
  return a.menuItemId === b.menuItemId && a.variantId === b.variantId;
}

export class SetSelection {
  readonly count = 1;
  quantity = 1;
  readonly picks: SetPick[][];

  constructor(
    readonly menu: GuestSet,
    picks?: SetPick[][],
  ) {
    this.picks = picks ? structuredClone(picks) : menu.lines.map(() => []);
  }

  forItem(index: number, item: Choice) {
    return this.picks[index]!.filter((pick) => samePick(pick, item));
  }

  portions(index: number, item: Choice) {
    return this.forItem(index, item).length;
  }

  select(index: number, item: Choice, quantity: number) {
    const previous = this.forItem(index, item);
    const others =
      this.menu.lines[index]!.count === 1
        ? []
        : this.picks[index]!.filter((pick) => !samePick(pick, item));
    this.picks[index] = [
      ...others,
      ...Array.from(
        { length: quantity },
        (_, i) =>
          previous[i] ?? {
            menuItemId: item.menuItemId,
            variantId: item.variantId,
            answers: defaults(item.modifiers ?? []),
          },
      ),
    ];
  }

  unanswered() {
    for (const [index, line] of this.menu.lines.entries()) {
      for (const item of line.choices) {
        if (!item.modifiers?.length) continue;
        for (const pick of this.forItem(index, item)) {
          const { missing } = evaluate(item.modifiers, pick.answers);
          if (missing) return { pick, group: missing };
        }
      }
    }
  }

  missing() {
    return this.menu.lines.find((line, i) => line.count !== this.picks[i]!.length);
  }

  line(menu: GuestSet) {
    if (this.missing()) return;
    const amounts = [decimal(menu.price)];
    const counts = new Map<Choice, number>();
    for (const [lineIndex, picks] of this.picks.entries()) {
      for (const pick of picks) {
        const choice = menu.lines[lineIndex]?.choices.find((item) => samePick(pick, item));
        if (!choice) return;
        const { names, amounts: extras, missing } = evaluate(choice.modifiers ?? [], pick.answers);
        if (missing) return;
        amounts.push(decimal(choice.price), ...extras);
        const entry = names.length
          ? { ...choice, name: choice.name + " (" + names.join(", ") + ")" }
          : choice;
        counts.set(entry, (counts.get(entry) ?? 0) + 1);
      }
    }
    return {
      dish: menu,
      count: 1,
      description: [...counts]
        .map(([choice, n]) => (n === 1 ? choice.name : formatQuantityName(String(n), choice.name)))
        .join(", "),
      amount: sumDecimals(amounts),
    };
  }
}
