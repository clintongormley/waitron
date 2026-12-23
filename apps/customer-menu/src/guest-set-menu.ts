import { decimal, formatQuantityName, sumDecimals, type GuestMember } from "@waitron/shared";

export type GuestSet = Extract<GuestMember, { kind: "set_menu" }>;
type Course = GuestSet["lines"][number];
type Choice = Course["choices"][number];
type SetPick = Pick<Choice, "menuItemId" | "variantId">;

export function findSet(members: GuestMember[], id: string): GuestSet | undefined {
  for (const member of members) {
    if (member.kind === "set_menu" && member.setMenuId === id) return member;
    if (member.kind === "section") {
      const match = findSet(member.members, id);
      if (match) return match;
    }
  }
}

function samePick(a: SetPick, b: SetPick) {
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

  portions(index: number, item: Choice) {
    return this.picks[index]!.filter((pick) => samePick(pick, item)).length;
  }

  select(index: number, { menuItemId, variantId }: Choice, quantity: number) {
    const pick = { menuItemId, variantId };
    const others =
      this.menu.lines[index]!.count === 1
        ? []
        : this.picks[index]!.filter((value) => !samePick(value, pick));
    this.picks[index] = [...others, ...Array<SetPick>(quantity).fill(pick)];
  }

  missing() {
    return this.menu.lines.find((line, i) => line.count !== this.picks[i]!.length);
  }

  line(menu: GuestSet) {
    if (this.missing()) return;
    const selected: Choice[] = [];
    const counts = new Map<Choice, number>();
    for (const [lineIndex, picks] of this.picks.entries()) {
      for (const pick of picks) {
        const choice = menu.lines[lineIndex]?.choices.find((item) => samePick(pick, item));
        if (!choice) return;
        selected.push(choice);
        counts.set(choice, (counts.get(choice) ?? 0) + 1);
      }
    }
    return {
      dish: menu,
      count: 1,
      description: [...counts]
        .map(([choice, n]) => (n === 1 ? choice.name : formatQuantityName(String(n), choice.name)))
        .join(", "),
      amount: sumDecimals([
        decimal(menu.price),
        ...selected.map((choice) => decimal(choice.price)),
      ]),
    };
  }
}
