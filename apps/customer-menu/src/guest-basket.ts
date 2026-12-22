import {
  findGuestDish,
  formatMoney,
  grossOf,
  sumDecimals,
  type GuestMember,
  type PublicGuestMenu,
  type guestMenuWords,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-stepper.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import { html, nothing } from "lit";

type Dish = Extract<GuestMember, { kind: "product" }>;

export class GuestBasket {
  readonly #counts = new Map<string, number>();
  #editing?: string;
  #inOrder = false;

  constructor(
    readonly edition: string,
    private readonly refresh: (empty?: boolean) => void,
  ) {}

  #set(id: string, count: number) {
    if (count) this.#counts.set(id, count);
    else {
      this.#counts.delete(id);
      this.#editing = undefined;
    }
    this.refresh(this.#counts.size === 0);
  }

  view(
    openOrder: (event: MouseEvent) => void,
    menu: PublicGuestMenu,
    { text, language }: ReturnType<typeof guestMenuWords>,
  ) {
    const lines = [...this.#counts].flatMap(([id, count]) => {
      const dish = findGuestDish(menu.members, (d) => d.menuItemId === id);
      return dish ? [{ id, count, dish, amount: grossOf(dish.price.min, String(count)) }] : [];
    });
    const money = (amount: string) => formatMoney(amount, menu.language);
    const total = money(sumDecimals(lines.map((line) => line.amount)));
    const quantity = lines.reduce((n, line) => n + line.count, 0);
    const stepper = (id: string, name: string, count: number) =>
      html`<wt-stepper
        .max=${menu.ordering!.maxQuantity}
        .label=${name}
        .value=${count}
        .decreaseLabel=${(label: string) => text.decreaseDish!.replace("{dish}", label)}
        .increaseLabel=${(label: string) => text.increaseDish!.replace("{dish}", label)}
        @wt-change=${(event: CustomEvent<{ value: number }>) => {
          event.stopPropagation();
          const row = (event.currentTarget as HTMLElement).closest(".dish, .order-line");
          const order = row?.closest(".guest-order");
          this.#set(id, event.detail.value);
          if (!event.detail.value)
            requestAnimationFrame(() =>
              (
                order?.querySelector<HTMLElement>(".add-dish") ??
                row?.querySelector<HTMLElement>(".add-dish")
              )?.focus({ preventScroll: true }),
            );
        }}
      ></wt-stepper>`;
    const control = (dish: Dish, inOrder = false) => {
      const id = dish.menuItemId;
      if (!id || dish.variants.length || dish.modifiers.length || !dish.counted) return nothing;
      const count = this.#counts.get(id);
      if (count && id === this.#editing && inOrder === this.#inOrder)
        return html`<span class="adjust">${stepper(id, dish.name, count)}</span>`;
      return html`<wt-button
        class="add-dish"
        shape="round"
        icon=${count ? "" : "menu-add"}
        variant=${count && !inOrder ? "primary" : "secondary"}
        aria-label=${count ? `${dish.name} (${count})` : text.addDish!.replace("{dish}", dish.name)}
        @click=${(event: MouseEvent) => {
          this.#inOrder = inOrder;
          this.#editing = count ? id : undefined;
          if (count) {
            const row = (event.currentTarget as HTMLElement).closest(".dish, .order-line");
            this.refresh();
            requestAnimationFrame(() =>
              row?.querySelector<HTMLElement>("wt-stepper")?.focus({ preventScroll: true }),
            );
          } else this.#set(id, 1);
        }}
        >${count ?? nothing}</wt-button
      >`;
    };
    return {
      control,
      editing: (dish: Dish) =>
        !this.#inOrder && !!dish.menuItemId && dish.menuItemId === this.#editing,
      bar: quantity
        ? html`<wt-foot-button-bar class="order-bar" lang=${language}>
            <wt-button
              variant="primary"
              @click=${(event: MouseEvent) => {
                this.#editing = undefined;
                openOrder(event);
              }}
              ><span class="order-summary"
                ><span>${text.viewOrder} (${quantity})</span> <span>${total}</span></span
              ></wt-button
            >
          </wt-foot-button-bar>`
        : nothing,
      order: html`<section class="guest-order">
        ${lines.map(
          ({ dish, amount }) =>
            html`<div class="order-line">
              ${control(dish, true)}<span>${dish.name}</span><span>${money(amount)}</span>
            </div>`,
        )}
        <strong class="order-summary"
          ><span lang=${language}>${text.orderTotal}</span>${total}</strong
        >
      </section>`,
    };
  }
}
