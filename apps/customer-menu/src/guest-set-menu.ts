import { centsToDecimal, fitSetMenus, stringToCents, type GuestMember } from "@waitron/shared";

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
  readonly picks: SetPick[][];

  constructor(readonly menu: GuestSet) {
    this.picks = menu.lines.map(() => []);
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

  // The till fits partial orders across diners. A guest adds one complete set at a time.
  line(menu: GuestSet) {
    if (this.missing()) return;
    const id = menu.setMenuId!;
    const selected: { choice: Choice; lineIndex: number }[] = [];
    for (const [lineIndex, picks] of this.picks.entries()) {
      for (const pick of picks) {
        const choice = menu.lines[lineIndex]?.choices.find((item) => samePick(pick, item));
        if (!choice) return;
        selected.push({ choice, lineIndex });
      }
    }
    const dishes = selected.map(({ choice }) => ({
      productId: choice.productId!,
      variantId: choice.variantId!,
      countsAsCourseId: choice.countsAsCourseId!,
      surchargeCents: stringToCents(choice.price),
    }));
    const fit = fitSetMenus({
      offers: [
        {
          id,
          priceCents: stringToCents(menu.price),
          lines: menu.lines.map(({ count, courseIds }) => ({ count, courseIds: courseIds! })),
          dishes: [
            ...new Map(dishes.map((d) => [JSON.stringify([d.productId, d.variantId]), d])).values(),
          ],
        },
      ],
      setMenus: [{ id, fixedOfferId: id }],
      dishes: dishes.map(({ productId, variantId }, i) => ({
        id: String(i),
        productId,
        variantId,
        pinnedTo: { setMenuId: id, lineIndex: selected[i]!.lineIndex },
      })),
      previous: null,
    });
    if (fit.kind !== "fitted") return;
    return {
      dish: menu,
      count: 1,
      description: selected.map(({ choice }) => choice.name).join(", "),
      amount: centsToDecimal(fit.totalCents),
    };
  }
}
