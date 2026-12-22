import { findSet, SetSelection, type GuestSet } from "./guest-set-menu.js";
import { courseLabel } from "./customer-menu-dish.js";
import { choiceCaution } from "./customer-menu-filters.js";
import { validateOptionSelections } from "@waitron/menu/src/option-contract.js";
import { validateExtraSelections } from "@waitron/menu/src/extra-contract.js";
import {
  AppError,
  findGuestDish,
  formatMoney,
  formatQuantityName,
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

type Group = Dish["modifiers"][number];
type Picks = { variant?: string; answers: Record<string, string>; extras: Record<string, number> };
const pickKey = (group: Group, id: string) => group.listId + "/" + id;
function defaults(dish: Dish, excluded: readonly string[]): Picks {
  const picks: Picks = {
    variant: dish.variants.find((v) => !choiceCaution(v, excluded))?.variantId,
    answers: {},
    extras: {},
  };
  for (const group of dish.modifiers) {
    if (group.kind === "options") {
      if (group.defaultLabelId) picks.answers[group.listId!] = group.defaultLabelId;
    } else
      for (const item of group.items)
        if (item.preselected) picks.extras[pickKey(group, item.productId!)] = 1;
  }
  return picks;
}

function lineFor(dish: Dish, picks: Picks, count: number) {
  const variant = dish.variants.find((v) => v.variantId === picks.variant);
  const names = variant ? [variant.name] : [];
  const amounts = [grossOf(variant?.price ?? dish.price.min, String(count))];
  const options = [];
  const extras = [];
  let missing;
  let excess;
  for (const group of dish.modifiers) {
    const id = group.listId!;
    const list = { id, name: group.name, active: true, kitchenName: null, customerName: null };
    try {
      if (group.kind === "options") {
        const labelId = picks.answers[id];
        const labels = group.labelIds!.map((key, i) => ({
          ...list,
          id: key,
          name: group.labels[i]!,
          available: true,
        }));
        options.push(
          ...validateOptionSelections(
            [{ ...list, labels, defaultLabelId: group.defaultLabelId! }],
            labelId ? [{ listId: id, labelId }] : [],
          ),
        );
        names.push(group.labels[group.labelIds!.indexOf(labelId!)]!);
      } else {
        const items = group.items.map((item) => ({
          ...item,
          id: item.productId!,
          productId: item.productId!,
          maxQuantity: item.maxQuantity!,
        }));
        const selected = items.flatMap((item) => {
          const quantity = picks.extras[pickKey(group, item.productId)];
          if (!quantity) return [];
          names.push(quantity === 1 ? item.name : formatQuantityName(String(quantity), item.name));
          amounts.push(grossOf(item.price, String(quantity * count)));
          return [{ productId: item.productId, quantity }];
        });
        if (
          group.maxPicks != null &&
          selected.reduce((sum, pick) => sum + pick.quantity, 0) > group.maxPicks
        )
          excess ??= group.maxPicks;
        extras.push(
          ...validateExtraSelections(
            [{ ...list, items, minPicks: group.minPicks!, maxPicks: group.maxPicks! }],
            [{ listId: id, picks: selected }],
          ),
        );
      }
    } catch (error) {
      if (
        !(error instanceof AppError) ||
        (error.code !== "options.label_required" && error.code !== "extras.limit_exceeded")
      )
        throw error;
      missing ??= group;
    }
  }
  const id =
    variant || dish.modifiers.length
      ? JSON.stringify([dish.menuItemId, picks.variant, options, extras])
      : dish.menuItemId!;
  return {
    id,
    dish,
    count,
    amount: sumDecimals(amounts),
    description: names.join(", "),
    excess,
    missing,
  };
}

function orderable(dish: Dish) {
  return (
    dish.menuItemId &&
    dish.counted &&
    dish.variants.every((v) => v.variantId) &&
    dish.modifiers.every((g) => g.listId)
  );
}

export class GuestBasket {
  readonly #counts = new Map<
    string,
    { offer: string; count: number; picks: Picks } | SetSelection
  >();
  #nextSet = 0;
  #selection?: SetSelection;
  #draft?: { dish: Dish; picks: Picks; count: number };
  #editing?: string;
  #inOrder = false;

  constructor(
    readonly edition: string,
    private readonly refresh: (empty?: boolean) => void,
  ) {}

  #set(id: string, count: number, offer = id, picks: Picks = { answers: {}, extras: {} }) {
    if (count) this.#counts.set(id, { offer, picks, count });
    else {
      this.#counts.delete(id);
      this.#editing = undefined;
    }
    this.refresh(this.#counts.size === 0);
  }

  view(
    openOrder: (event: MouseEvent) => void,
    openDish: (dish: Dish, event: MouseEvent) => void,
    menu: PublicGuestMenu,
    { text, language }: ReturnType<typeof guestMenuWords>,
  ) {
    const lines: {
      id: string;
      dish: Dish | GuestSet;
      count: number;
      description: string;
      amount: ReturnType<typeof sumDecimals>;
    }[] = [];
    for (const [id, entry] of this.#counts) {
      if (entry instanceof SetSelection) {
        const set = findSet(menu.members, entry.menu.setMenuId!);
        const line = set && entry.line(set);
        if (line) lines.push({ ...line, id });
      } else {
        const dish = findGuestDish(menu.members, (d) => d.menuItemId === entry.offer);
        if (dish) lines.push(lineFor(dish, entry.picks, entry.count));
      }
    }
    const money = (amount: string) => formatMoney(amount, menu.language);
    const total = money(sumDecimals(lines.map((line) => line.amount)));
    const quantity = lines.reduce((n, line) => n + line.count, 0);
    const stepper = (
      id: string,
      name: string,
      count: number,
      change?: (n: number) => void,
      min = 0,
      max = menu.ordering!.maxQuantity,
    ) =>
      html`<wt-stepper
        .min=${min}
        .max=${max}
        .label=${name}
        .value=${count}
        .decreaseLabel=${(label: string) => text.decreaseDish!.replace("{dish}", label)}
        .increaseLabel=${(label: string) => text.increaseDish!.replace("{dish}", label)}
        @wt-change=${(event: CustomEvent<{ value: number }>) => {
          event.stopPropagation();
          if (change) return change(event.detail.value);
          const row = (event.currentTarget as HTMLElement).closest(".dish, .order-line");
          const order = row?.closest(".guest-order");
          const entry = this.#counts.get(id);
          if (entry && !(entry instanceof SetSelection))
            this.#set(id, event.detail.value, entry.offer, entry.picks);
          else this.#set(id, 0);
          if (!event.detail.value)
            requestAnimationFrame(() =>
              (
                order?.querySelector<HTMLElement>(".add-dish") ??
                row?.querySelector<HTMLElement>(".add-dish")
              )?.focus({ preventScroll: true }),
            );
        }}
      ></wt-stepper>`;
    const control = (dish: Dish | GuestSet, lineId?: string, description?: string) => {
      if (dish.kind === "product" && !orderable(dish)) return nothing;
      const name = description ? dish.name + ", " + description : dish.name;
      const inOrder = lineId !== undefined;
      const id = dish.kind === "set_menu" ? lineId! : (lineId ?? dish.menuItemId!);
      const count = dish.kind === "set_menu" ? 1 : this.#counts.get(id)?.count;
      if (count && id === this.#editing && inOrder === this.#inOrder)
        return html`<span class="adjust"
          >${stepper(
            id,
            name,
            count,
            undefined,
            0,
            dish.kind === "set_menu" ? 1 : menu.ordering!.maxQuantity,
          )}</span
        >`;
      return html`<wt-button
        class="add-dish"
        shape="round"
        icon=${count ? "" : "menu-add"}
        variant=${count && !inOrder ? "primary" : "secondary"}
        aria-label=${count ? `${name} (${count})` : text.addDish!.replace("{dish}", dish.name)}
        @click=${(event: MouseEvent) => {
          if (
            !inOrder &&
            dish.kind === "product" &&
            (dish.variants.length || dish.modifiers.length)
          )
            return openDish(dish, event);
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
    const radio = (
      name: string,
      label: string,
      checked: boolean,
      select: () => void,
      disabled = false,
    ) =>
      html`<input
          type="radio"
          ?disabled=${disabled}
          name=${name}
          aria-label=${label || nothing}
          .checked=${checked}
          @change=${() => {
            select();
            this.refresh();
          }}
        /><span class="choice-control-mark" aria-hidden="true"></span>`;
    const jump = (event: MouseEvent) => {
      const group = (event.currentTarget as HTMLElement)
        .closest(".detail")!
        .querySelector<HTMLElement>(".choices[tabindex]")!;
      group.focus({ preventScroll: true });
      group.scrollIntoView({ block: "center" });
    };
    type SetChoice = GuestSet["lines"][number]["choices"][number];
    const soldOut = (item: SetChoice) =>
      !!menu.ordering!.soldOut?.some((id) => id === item.productId || id === item.variantId);
    const available = (item: SetChoice, excluded: readonly string[]) =>
      !soldOut(item) && !choiceCaution(item, excluded);
    const canChoose = (set: GuestSet, excluded: readonly string[]) =>
      !!set.setMenuId &&
      set.lines.every((line) => line.choices.some((item) => available(item, excluded)));
    const remainingFor = (set: GuestSet) =>
      menu.ordering!.maxQuantity -
      lines.filter(({ dish }) => dish.kind === "set_menu" && dish.setMenuId === set.setMenuId)
        .length;
    const setDetail = (
      set: GuestSet | undefined,
      excluded: readonly string[],
      close: () => void,
    ) => {
      if (!set?.setMenuId) {
        this.#selection = undefined;
        return;
      }
      if (this.#selection?.menu !== set) this.#selection = new SetSelection(set);
      const selection = this.#selection;
      set.lines.forEach((line, index) => {
        for (const item of line.choices)
          if (!available(item, excluded) && selection.portions(index, item))
            selection.select(index, item, 0);
      });
      const missing = selection.missing();
      const line = selection.line(set);
      const remaining = remainingFor(set);
      const possible = canChoose(set, excluded);
      return {
        missing,
        soldOut,
        possible,
        control: (index: number, item: GuestSet["lines"][number]["choices"][number]) => {
          const n = selection.portions(index, item);
          const required = set.lines[index]!.count;
          const disabled = !available(item, excluded);
          if (required === 1)
            return radio(
              "course-" + index,
              "",
              !!n,
              () => selection.select(index, item, 1),
              disabled,
            );
          return stepper(
            "",
            item.name,
            n,
            (value) => {
              selection.select(index, item, value);
              this.refresh();
            },
            0,
            disabled ? 0 : required - selection.picks[index]!.length + n,
          );
        },
        foot: !possible
          ? nothing
          : html`<wt-foot-button-bar class="order-bar" layout="row" lang=${language}>
              ${stepper(
                "",
                set.name,
                selection.quantity,
                (n) => {
                  selection.quantity = n;
                  this.refresh();
                },
                1,
                remaining,
              )}
              <wt-button
                variant="primary"
                ?disabled=${!remaining || (!line && !missing)}
                @click=${(event: MouseEvent) => {
                  if (!remaining) return;
                  if (missing) return jump(event);
                  if (!line) return;
                  for (let i = 0; i < selection.quantity; i++) {
                    const serving = new SetSelection(set, selection.picks);
                    this.#counts.set("set-" + ++this.#nextSet, serving);
                  }
                  this.#selection = undefined;
                  this.refresh();
                  close();
                }}
                >${
                  !remaining
                    ? text.maximumDish!.replace("{count}", String(menu.ordering!.maxQuantity))
                    : missing
                      ? text.chooseDish!.replace("{dish}", courseLabel(missing, menu.language))
                      : html`<span class="order-summary"
                          ><span>${text.add}</span>
                          <span
                            >${line && money(grossOf(line.amount, String(selection.quantity)))}</span
                          ></span
                        >`
                }</wt-button
              >
            </wt-foot-button-bar>`,
      };
    };
    const detail = (dish: Dish | undefined, excluded: readonly string[], close: () => void) => {
      if (!dish || !orderable(dish)) {
        this.#draft = undefined;
        return;
      }
      if (this.#draft?.dish !== dish)
        this.#draft = { dish, picks: defaults(dish, excluded), count: 1 };
      const draft = this.#draft;
      const { picks } = draft;
      const line = lineFor(dish, picks, draft.count);
      const current = this.#counts.get(line.id)?.count ?? 0;
      const remaining = menu.ordering!.maxQuantity - current;
      const blocked =
        line.excess !== undefined ||
        (!line.missing && draft.count > remaining) ||
        (dish.variants.length > 0 && !picks.variant);
      const prompt =
        line.excess !== undefined
          ? text.maximumDish!.replace("{count}", String(line.excess))
          : line.missing
            ? line.missing.name.trimEnd().endsWith("?")
              ? line.missing.name
              : text.chooseDish!.replace("{dish}", line.missing.name)
            : draft.count > remaining
              ? text.maximumDish!.replace("{count}", String(menu.ordering!.maxQuantity))
              : undefined;
      return {
        missing: line.missing,
        variant: (item: Dish["variants"][number]) =>
          radio(
            "variant",
            item.name,
            picks.variant === item.variantId,
            () => {
              picks.variant = item.variantId;
            },
            !!choiceCaution(item, excluded),
          ),
        option: (group: Extract<Group, { kind: "options" }>, i: number) => {
          const id = group.listId!,
            answer = group.labelIds![i]!;
          return radio(id, group.labels[i]!, picks.answers[id] === answer, () => {
            picks.answers[id] = answer;
          });
        },
        extra: (
          group: Extract<Group, { kind: "extras" }>,
          item: Extract<Group, { kind: "extras" }>["items"][number],
        ) => {
          const key = pickKey(group, item.productId!);
          const cautioned = !!choiceCaution(item, excluded);
          const n = picks.extras[key] ?? 0;
          const used = group.items.reduce(
            (sum, v) => sum + (picks.extras[pickKey(group, v.productId!)] ?? 0),
            0,
          );
          const max = Math.min(
            item.maxQuantity ?? Infinity,
            group.maxPicks == null ? Infinity : group.maxPicks - used + n,
          );
          const update = (value: number) => {
            if (value && group.maxPicks === 1)
              for (const other of group.items)
                delete picks.extras[pickKey(group, other.productId!)];
            picks.extras[key] = value;
            this.refresh();
          };
          if (group.maxPicks === 1 && group.minPicks === 1)
            return radio(group.listId!, "", !!n, () => update(1), cautioned);
          return group.maxPicks === 1 || item.maxQuantity === 1
            ? html`<input
                  type="checkbox"
                  .checked=${!!n}
                  ?disabled=${!n && (cautioned || (group.maxPicks !== 1 && max <= 0))}
                  @change=${() => update(n ? 0 : 1)}
                /><span class="choice-control-mark" aria-hidden="true"
                  ><wt-icon name="choice-check"></wt-icon
                ></span>`
            : stepper(key, item.name, n, update, 0, cautioned ? 0 : max);
        },
        foot: html`<wt-foot-button-bar class="order-bar" layout="row" lang=${language}>
          ${stepper(
            line.id,
            dish.name,
            draft.count,
            (n) => {
              draft.count = n;
              this.refresh();
            },
            1,
            remaining,
          )}
          <wt-button
            variant="primary"
            ?disabled=${blocked}
            @click=${(event: MouseEvent) => {
              if (blocked) return;
              if (line.missing) {
                jump(event);
                return;
              }
              this.#set(line.id, current + draft.count, dish.menuItemId, picks);
              this.#draft = undefined;
              close();
            }}
            >${prompt ?? html`<span class="order-summary"><span>${text.add}</span> <span>${money(line.amount)}</span></span>`}</wt-button
          >
        </wt-foot-button-bar>`,
      };
    };
    return {
      detail,
      setDetail,
      canChoose: (set: GuestSet, excluded: readonly string[]) =>
        canChoose(set, excluded) && remainingFor(set) > 0,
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
          ({ id, dish, amount, description }) =>
            html`<div class="order-line">
              ${control(dish, id, description)}<span
                >${dish.name}${description ? html`<span class="description">${description}</span>` : nothing}</span
              ><span>${money(amount)}</span>
            </div>`,
        )}
        <strong class="order-summary"
          ><span lang=${language}>${text.orderTotal}</span>${total}</strong
        >
      </section>`,
    };
  }
}
