import { MovedItems } from "@waitron/ui/src/moved-press.js";

// The schedule slot sits between the two hours lists, so movement is measured across both roots.
export class ApprovalCards {
  readonly #moved = new MovedItems();
  #ids: string[] = [];
  #deciding?: string;

  sync(root: ShadowRoot, schedule: ShadowRoot | null, hours: ShadowRoot | null, deciding?: string) {
    const cards = [
      ...(hours?.querySelectorAll<HTMLElement>("article[data-approval]") ?? []),
      ...(schedule?.querySelectorAll<HTMLElement>("[data-approval]") ?? []),
      ...(hours?.querySelectorAll<HTMLElement>("li[data-approval]") ?? []),
    ];
    const ids = cards.map((card) => card.dataset.approval!);
    this.#moved.reorder(this.#ids, ids, "both");
    for (const card of cards)
      this.#moved.holdPresses(
        card,
        () => card.dataset.approval,
        () => this.#deciding !== undefined,
      );
    const all = hours?.querySelector<HTMLElement>("[data-approve-all]");
    if (all)
      this.#moved.holdPresses(
        all,
        () => hours?.querySelector<HTMLElement>("li[data-approval]")?.dataset.approval,
        () => this.#deciding !== undefined,
      );
    const modal = (schedule?.querySelector("wt-modal[data-decline-for]") ??
      root.querySelector("wt-modal[data-decline-for]")) as HTMLElementTagNameMap["wt-modal"] | null;
    const previous = modal?.dataset.declineFor ?? this.#deciding;
    if (previous && this.#ids.includes(previous) && !ids.includes(previous)) {
      const next = this.#ids.slice(this.#ids.indexOf(previous) + 1).find((id) => ids.includes(id));
      const card = cards[ids.indexOf(next ?? ids[0]!)];
      const target =
        card?.querySelector<HTMLElement>("[data-approval-name]") ?? root.querySelector("h1");
      if (modal) modal.opener = target;
      const focused =
        schedule?.activeElement ??
        hours?.activeElement ??
        root.activeElement ??
        document.activeElement;
      if (
        !focused ||
        focused === document.body ||
        focused.closest("[data-approval]")?.getAttribute("data-approval") === previous
      ) {
        target?.focus({ preventScroll: true });
      }
    }
    this.#ids = ids;
    this.#deciding = deciding;
  }
}
