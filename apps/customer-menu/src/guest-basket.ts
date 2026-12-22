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
  #open = false;

  constructor(
    readonly edition: string,
    private readonly refresh: () => void,
  ) {}

  #set(id: string, count: number) {
    if (count) this.#counts.set(id, count);
    else {
      this.#counts.delete(id);
      this.#editing = undefined;
      if (!this.#counts.size) this.#open = false;
    }
    this.refresh();
  }

  view(menu: PublicGuestMenu, { text, language }: ReturnType<typeof guestMenuWords>) {
    const lines = [...this.#counts].flatMap(([id, count]) => {
      const dish = findGuestDish(menu.members, (d) => d.offerId === id);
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
          this.#set(id, event.detail.value);
        }}
      ></wt-stepper>`;
    const toggle = () => {
      this.#open = !this.#open;
      this.#editing = undefined;
      this.refresh();
    };
    return {
      open: this.#open && quantity > 0,
      control: (dish: Dish) => {
        const id = dish.offerId;
        if (!id || dish.variants.length || dish.modifiers.length || dish.unit) return nothing;
        const count = this.#counts.get(id);
        if (count && id === this.#editing)
          return html`<span class="adjust">${stepper(id, dish.name, count)}</span>`;
        return html`<wt-button
          class="add-dish"
          shape="round"
          variant=${count ? "primary" : "secondary"}
          aria-label=${count ? `${dish.name} (${count})` : text.addDish!.replace("{dish}", dish.name)}
          @click=${() => {
            this.#editing = count ? id : undefined;
            if (count) this.refresh();
            else this.#set(id, 1);
          }}
          >${count ?? "+"}</wt-button
        >`;
      },
      bar: quantity
        ? html`<wt-foot-button-bar class="order-bar" lang=${language}>
            <wt-button variant="primary" @click=${toggle}
              ><span class="order-summary"
                ><span>${text.viewOrder} (${quantity})</span> <span>${total}</span></span
              ></wt-button
            >
          </wt-foot-button-bar>`
        : nothing,
      order:
        this.#open && quantity
          ? html`<section class="guest-order">
              <wt-button variant="ghost" lang=${language} @click=${toggle}
                >${text.backToMenu}</wt-button
              >
              <h2 class="menu-title" lang=${language}>${text.yourOrder}</h2>
              ${lines.map(
                ({ id, count, dish, amount }) =>
                  html`<div class="order-line">
                    <strong>${dish.name}</strong><span>${money(amount)}</span>
                    ${stepper(id, dish.name, count)}
                  </div>`,
              )}
              <strong class="order-summary"
                ><span lang=${language}>${text.orderTotal}</span>${total}</strong
              >
            </section>`
          : nothing,
    };
  }
}
