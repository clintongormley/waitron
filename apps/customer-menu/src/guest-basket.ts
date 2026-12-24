import {
  lineFor,
  orderable,
  restoreBasket,
  type DishEntry,
  type SavedEntry,
} from "./customer-menu-basket.js";
import {
  collectionValue,
  retryUntil,
  saveCollectionValue,
  sendCollection,
} from "./collection-send.js";
import type { DishEdit, SavedDish, DishRequest } from "./guest-dish.js";
import type { CustomerMenuPage } from "./customer-menu-page.js";
import { findSet, SetSelection, type GuestSet } from "./guest-set-menu.js";
import { courseLabel } from "./customer-menu-dish.js";
import { choiceCaution, extraCaution } from "./customer-menu-filters.js";
import { defaults, pickKey, type Picks, type Group } from "./guest-modifiers.js";
import {
  decimal,
  findGuestDish,
  formatMoney,
  grossOf,
  isValidEmail,
  sumDecimals,
  toScale,
  type GuestMember,
  type PublicGuestMenu,
  type guestMenuWords,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-stepper.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import { formMessage } from "@waitron/ui-core/components/wt-form-actions";
import { html, nothing } from "lit";

type Dish = Extract<GuestMember, { kind: "product" }>;

type SubmittedRow = {
  id: string;
  dish: Dish | GuestSet;
  description: string;
  selection: object;
  entry: DishEntry | { picks: SetSelection["picks"] };
};

type Pause = { state: "paused"; opensAt: string | null };

export function basketRefresh(
  page: Pick<
    CustomerMenuPage,
    "collection" | "orderState" | "lostTime" | "onCollectionSent" | "menuChanged" | "requestUpdate"
  >,
  onEmpty: () => void,
) {
  return (empty?: boolean, change?: string | Pause) => {
    if (typeof change === "object" && page.collection) {
      page.collection = { ...page.collection, ordering: change };
      page.orderState = "closed";
    }
    if (change === "timeUnavailable" || change === "time_full")
      page.lostTime = change === "time_full" ? "full" : "closed";
    if (change === "time_closed" || change === "ordering.not_open") page.orderState = "closed";
    if (change === "not_on_menu") page.menuChanged = true;
    if (change === "submitted" || change === "unanswered") page.onCollectionSent?.(change);
    if (empty) onEmpty();
    page.requestUpdate();
  };
}

type Quote = {
  differences: { what: string; key: string | null }[];
  lines: { key: string; price: string }[];
};

async function changedOrder(error: unknown): Promise<Quote | Pause> {
  if (!(error instanceof Response) || ![400, 409].includes(error.status)) throw error;
  const {
    error: { code, params },
  } = (await error.json()) as { error: { code: string; params: Quote | Pause } };
  if (code === "ordering.not_open" && "state" in params && params.state === "paused") return params;
  if (code === "ordering.not_open" || code === "request.invalid")
    return { differences: [{ what: code, key: null }], lines: [] };
  if (code !== "order.changed" || "state" in params) throw error;
  return params;
}

export class GuestBasket {
  readonly #counts = new Map<string, DishEntry | SetSelection>();
  #nextSet = 0;
  #selection?: SetSelection;
  #draft?: { dish: Dish; picks: Picks; count: number };
  #editing?: string;
  #inOrder = false;

  constructor(
    public edition: string,
    private readonly refresh: (empty?: boolean, change?: string | Pause) => void,
    menu: PublicGuestMenu,
    private readonly standalone: boolean,
    collecting = false,
  ) {
    const storageKey = this.storageKey;
    if (!storageKey) return;
    try {
      if (collecting) {
        const saved = JSON.parse(collectionValue("collection-contact") ?? "null") as {
          name: string;
          email: string;
        } | null;
        if (saved) this.#contact = saved;
      }
      const entries = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]") as SavedEntry[];
      this.#nextSet = restoreBasket(menu, entries, this.#counts);
    } catch {
      this.#counts.clear();
    }
    if (!collecting) return;
    try {
      const last = JSON.parse(localStorage.getItem("collection-last") ?? "null");
      if (Array.isArray(last?.entries)) {
        this.#last = last;
        if (
          !collectionValue("collection-contact") &&
          typeof last.name === "string" &&
          typeof last.email === "string"
        )
          this.#contact = { name: last.name, email: last.email };
      }
    } catch {
      return;
    }
  }

  #last?: { name: string; email: string; entries: SavedEntry[] };
  #removed = false;
  #previous = new Map<string, { dish: Dish | GuestSet; description: string; selection: object }>();
  private get storageKey() {
    return this.#key(this.edition);
  }

  #key(edition: string) {
    return this.standalone && location.pathname.startsWith("/_order/")
      ? JSON.stringify(["guest-basket", location.pathname.split("/dish/")[0], edition])
      : undefined;
  }

  currentMember(menu: PublicGuestMenu, member: GuestMember) {
    if (member.kind === "product" && member.menuItemId)
      return findGuestDish(menu.members, (dish) => dish.menuItemId === member.menuItemId);
    if (member.kind === "set_menu" && member.setMenuId)
      return findSet(menu.members, member.setMenuId);
  }

  changeEdition(edition: string) {
    const previousKey = this.storageKey;
    this.edition = edition;
    this.#selection = this.#draft = undefined;
    this.#rejected.clear();
    this.#save(previousKey);
  }

  #rejected = new Set<string>();
  #check?: {
    what: string;
    key?: string | null;
    priceChanged?: boolean;
    lines?: { key: string; price: string }[];
  };

  #contact = { name: "", email: "" };
  #validate = false;

  get sending() {
    return this.#collectionAt !== undefined && this.#check?.what === "checking";
  }

  resumeRefusal(response: Response) {
    // Refusals index the original rows, including dishes absent from the current menu.
    const { rows, edition } = JSON.parse(collectionValue("collection-contact") ?? "{}") as {
      rows?: SubmittedRow[];
      edition?: string;
    };
    if (rows && edition) {
      this.#counts.clear();
      for (const row of rows) {
        const { id, entry, dish } = row;
        if ("offer" in entry) this.#counts.set(id, entry);
        else if (dish.kind === "set_menu") {
          this.#counts.set(id, new SetSelection(dish, entry.picks));
          this.#nextSet = Math.max(this.#nextSet, Number(id.slice(4)));
        }
        this.#previous.set(id, row);
      }
      this.#save(edition === this.edition ? undefined : this.#key(edition));
    }
    void this.#verify(undefined, [...this.#counts.keys()], response, true);
  }

  async #verify(pass: string | undefined, ids: string[], body: object, pay: boolean) {
    const current = (this.#check = { ...this.#check, what: "checking" });
    this.refresh();
    try {
      let quote: Quote | Pause;
      if (body instanceof Response) quote = await changedOrder(body);
      else if (pay) {
        try {
          await sendCollection(body);
          this.refresh(false, "submitted");
          return;
        } catch (error) {
          quote = await changedOrder(error);
        }
      } else {
        const response = await fetch("/_order/api/check", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(pass ? { Authorization: "Bearer " + pass } : {}),
          },
          body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error();
        quote = (await response.json()) as Quote;
      }
      if (this.#check !== current) return;
      if ("state" in quote) {
        this.#check = undefined;
        this.refresh(false, quote);
        return;
      }
      for (const { key, what } of quote.differences) {
        const id = key === null ? undefined : ids[Number(key)];
        if (id && ["sold_out", "choice", "not_on_menu", "time_closed"].includes(what))
          this.#rejected.add(id);
      }
      const first = quote.differences[0];
      if (!pass && first?.key === null && first.what === "time_closed")
        Object.assign(current, {
          what: "timeUnavailable",
          key: null,
        });
      else Object.assign(current, first ?? { what: "checked", key: null });
      if (quote.lines.length) Object.assign(current, { lines: quote.lines });
      if (pay)
        Object.assign(current, {
          priceChanged: quote.differences.some(({ what }) => what === "price"),
        });
    } catch {
      if (pay && collectionValue("collection-pending")) {
        this.refresh(false, "unanswered");
        return;
      }
      current.what = "failed";
    }
    if (this.#check !== current) return;
    this.refresh(false, this.#check.key ? undefined : current.what);
  }

  #entries(ids: Iterable<string>) {
    return Array.from(ids, (id): SavedEntry => {
      const entry = this.#counts.get(id)!;
      return entry instanceof SetSelection
        ? { set: entry.menu.setMenuId!, picks: entry.picks }
        : entry;
    });
  }

  #save(previousKey?: string) {
    this.#check = undefined;
    if (!this.storageKey) return;
    try {
      if (!this.#counts.size) sessionStorage.removeItem(this.storageKey);
      else {
        const entries = this.#entries(this.#counts.keys());
        sessionStorage.setItem(this.storageKey, JSON.stringify(entries));
      }
      if (previousKey) sessionStorage.removeItem(previousKey);
    } catch {
      // Browsers can deny storage.
    }
  }

  #set(id: string, count: number, offer = id, picks: Picks = { answers: {}, extras: {} }) {
    if (count) this.#counts.set(id, { offer, picks, count });
    else {
      this.#rejected.delete(id);
      this.#counts.delete(id);
      this.#previous.delete(id);
      this.#editing = undefined;
    }
    this.#save();
    this.refresh(this.#counts.size === 0);
  }

  #collectionAt?: string | null;
  view(
    openOrder: (event: MouseEvent) => void,
    openDish: (dish: Dish, event: MouseEvent) => void,
    menu: PublicGuestMenu,
    { text, language }: ReturnType<typeof guestMenuWords>,
    closed: boolean,
    pass?: string,
    collectionAt?: string | null,
    summary?: string,
  ) {
    if (collectionAt !== this.#collectionAt) {
      this.#collectionAt = collectionAt;
      if (!this.#check?.lines?.length) this.#check = undefined;
      if (collectionAt !== undefined) this.#rejected.clear();
    }
    const soldOut = (item: { productId?: string; variantId?: string | null }) =>
      !!menu.ordering!.soldOut?.some((id) => id === item.productId || id === item.variantId);
    const labelSoldOut = (id: string) => !!menu.ordering!.soldOutLabels?.includes(id);
    const exhausted = (groups: Group[]) =>
      groups.some((group) =>
        group.kind === "options"
          ? group.labelIds?.every(labelSoldOut)
          : group.items.reduce(
              (n, item) => n + (soldOut(item) ? 0 : (item.maxQuantity ?? Infinity)),
              0,
            ) < (group.minPicks ?? 0),
      );
    const dishSoldOut = (dish: Dish) =>
      soldOut(dish) ||
      (dish.variants.length > 0 && dish.variants.every(soldOut)) ||
      exhausted(dish.modifiers);
    const unavailable = (groups: Group[], picks: Picks, clear = false) => {
      const names: string[] = [];
      for (const group of groups) {
        if (group.kind === "options") {
          const id = group.listId!;
          if (picks.answers[id] && labelSoldOut(picks.answers[id])) {
            names.push(group.labels[group.labelIds!.indexOf(picks.answers[id])]!);
            if (clear) delete picks.answers[id];
          }
        } else
          for (const item of group.items) {
            const key = pickKey(group, item.productId!);
            if (picks.extras[key] && soldOut(item)) {
              names.push(item.name);
              if (clear) delete picks.extras[key];
            }
          }
      }
      return names;
    };
    const unavailableLines = new Map<string, string[]>();
    const lines: {
      id: string;
      selection: object;
      dish: Dish | GuestSet;
      count: number;
      description: string;
      amount: ReturnType<typeof sumDecimals>;
    }[] = [];
    const last =
      collectionAt !== undefined && !closed && !this.#counts.size && !this.#removed
        ? this.#last
        : undefined;
    const counts = last ? new Map<string, DishEntry | SetSelection>() : this.#counts;
    let nextSet = 0;
    if (last) {
      try {
        nextSet = restoreBasket(menu, last.entries, counts, true);
      } catch {
        counts.clear();
      }
    }
    for (const [id, entry] of counts) {
      if (entry instanceof SetSelection) {
        const set = findSet(menu.members, entry.menu.setMenuId!);
        const line =
          set &&
          set.lines.length === entry.picks.length &&
          set.lines.every((course, i) => course.count === entry.picks[i]!.length) &&
          entry.line(set);
        if (line && set) {
          lines.push({ ...line, id });
          const names = set.lines.flatMap((course, index) =>
            course.choices.flatMap((item) =>
              entry
                .forItem(index, item)
                .flatMap((pick) =>
                  soldOut(item) ? [item.name] : unavailable(item.modifiers ?? [], pick.answers),
                ),
            ),
          );
          if (names.length) unavailableLines.set(id, names);
        }
      } else {
        const dish = findGuestDish(menu.members, (d) => d.menuItemId === entry.offer);
        const current = dish && orderable(dish) && lineFor(dish, entry.picks, entry.count);
        if (dish && current && !current.missing && current.id === id) {
          lines.push(current);
          const names = unavailable(dish.modifiers, entry.picks);
          const variant = dish.variants.find((v) => v.variantId === entry.picks.variant);
          if (variant && soldOut(variant)) names.push(variant.name);
          if (names.length)
            current.description = current.names.filter((name) => !names.includes(name)).join(", ");
          if (soldOut(dish) || names.length) unavailableLines.set(id, names);
        }
      }
      if (last) continue;
      const latest = lines.at(-1);
      if (latest?.id === id) this.#previous.set(id, latest);
      else {
        const previous = this.#previous.get(id);
        if (previous) {
          lines.push({ ...previous, id, count: entry.count, amount: sumDecimals([]) });
          unavailableLines.set(id, []);
        }
      }
    }
    const repeat = last ? lines.splice(0).filter(({ id }) => !unavailableLines.has(id)) : [];
    if (last) unavailableLines.clear();
    const money = (amount: string) => formatMoney(amount, menu.language);
    const result = closed ? undefined : this.#check;
    for (const id of this.#rejected) if (!unavailableLines.has(id)) unavailableLines.set(id, []);
    const availableLines = lines.filter(({ id }) => !unavailableLines.has(id));
    const prices = new Map(this.#check?.lines?.map(({ key, price }) => [key, decimal(price)]));
    const price = (line: (typeof lines)[number]) =>
      prices.get(String(lines.indexOf(line))) ?? line.amount;
    const sameBasket =
      prices.size === availableLines.length &&
      availableLines.every((line) => prices.has(String(lines.indexOf(line))));
    const expectedTotal = toScale(sumDecimals(availableLines.map(price)), 2);
    const total = money(expectedTotal);
    const pay = collectionAt !== undefined;
    const name = this.#contact.name.trim();
    const email = this.#contact.email.trim();
    const invalid = !name ? "name" : !isValidEmail(email) ? "email" : undefined;
    const contactField = (field: "name" | "email", label: string, error: string) =>
      html` <wt-input
        required
        ?readonly=${result?.what === "checking"}
        name=${field}
        autocomplete=${field}
        type=${field === "email" ? "email" : "text"}
        .maxlength=${field === "email" ? 320 : 80}
        label=${label}
        .value=${this.#contact[field]}
        .error=${this.#validate ? error : ""}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          this.#contact[field] = event.detail.value;
          if (this.storageKey)
            saveCollectionValue("collection-contact", JSON.stringify(this.#contact));
          this.refresh();
        }}
      ></wt-input>`;
    const message =
      result?.what === "request.invalid"
        ? text.orderRejected
        : result?.what === "failed"
          ? text.checkFailed
          : sameBasket && (result?.what === "price" || result?.priceChanged)
            ? text.priceChanged!.replace("{price}", total)
            : result &&
                ((!result.key && ["sold_out", "choice"].includes(result.what)) ||
                  (result.key && result.what === "time_closed"))
              ? text.choiceChanged
              : "";
    const quantity = availableLines.reduce((n, line) => n + line.count, 0);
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
            closed || dish.kind === "set_menu" || unavailableLines.has(id)
              ? count
              : menu.ordering!.maxQuantity,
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
    const controls = (picks: Picks, excluded: readonly string[], prefix: string) => ({
      soldOut,
      option: (group: Extract<Group, { kind: "options" }>, i: number) => {
        const id = group.listId!,
          answer = group.labelIds![i]!;
        const disabled = labelSoldOut(answer);
        return html`<label
            >${radio(
              prefix + id,
              group.labels[i]!,
              picks.answers[id] === answer,
              () => {
                picks.answers[id] = answer;
              },
              disabled,
            )}<span>${group.labels[i]}</span></label
          >${disabled ? html`<strong class="choice-caution" lang=${language}>${text.soldOut}</strong>` : nothing}`;
      },
      extra: (
        group: Extract<Group, { kind: "extras" }>,
        item: Extract<Group, { kind: "extras" }>["items"][number],
      ) => {
        const key = pickKey(group, item.productId!);
        const cautioned = soldOut(item) || !!choiceCaution(item, excluded);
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
            for (const other of group.items) delete picks.extras[pickKey(group, other.productId!)];
          picks.extras[key] = value;
          this.refresh();
        };
        if (group.maxPicks === 1 && group.minPicks === 1)
          return radio(prefix + group.listId!, "", !!n, () => update(1), cautioned);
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
    });
    type SetChoice = GuestSet["lines"][number]["choices"][number];
    const choiceSoldOut = (item: SetChoice) => soldOut(item) || exhausted(item.modifiers ?? []);
    const available = (item: SetChoice, excluded: readonly string[]) =>
      !choiceSoldOut(item) &&
      !choiceCaution(item, excluded) &&
      !extraCaution({ modifiers: item.modifiers ?? [] }, excluded);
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
        for (const item of line.choices) {
          for (const pick of selection.forItem(index, item))
            unavailable(item.modifiers ?? [], pick.answers, true);
          if (!available(item, excluded) && selection.portions(index, item))
            selection.select(index, item, 0);
        }
      });
      const missing = selection.missing();
      const unanswered = missing ? undefined : selection.unanswered();
      const line = selection.line(set);
      const remaining = remainingFor(set);
      const possible = canChoose(set, excluded);
      return {
        missing,
        answers: (index: number, item: SetChoice) =>
          selection.forItem(index, item).map((pick, i) => ({
            ...controls(
              pick.answers,
              excluded,
              JSON.stringify([index, item.menuItemId, item.variantId, i]),
            ),
            missing: unanswered?.pick === pick ? unanswered.group : undefined,
          })),
        soldOut: choiceSoldOut,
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
                ?disabled=${!remaining || unanswered?.excess !== undefined || (!line && !missing && !unanswered)}
                @click=${(event: MouseEvent) => {
                  if (!remaining) return;
                  if (missing || unanswered) return jump(event);
                  if (!line) return;
                  for (let i = 0; i < selection.quantity; i++) {
                    const serving = new SetSelection(set, selection.picks);
                    this.#counts.set("set-" + ++this.#nextSet, serving);
                  }
                  this.#save();
                  this.#selection = undefined;
                  this.refresh();
                  close();
                }}
                >${
                  !remaining
                    ? text.maximumDish!.replace("{count}", String(menu.ordering!.maxQuantity))
                    : missing
                      ? text.chooseDish!.replace("{dish}", courseLabel(missing, menu.language))
                      : unanswered?.excess !== undefined
                        ? text.maximumDish!.replace("{count}", String(unanswered.excess))
                        : unanswered
                          ? unanswered.group.name.trimEnd().endsWith("?")
                            ? unanswered.group.name
                            : text.chooseDish!.replace("{dish}", unanswered.group.name)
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
    const detail = (
      dish: Dish | undefined,
      excluded: readonly string[],
      close: () => void,
      edit?: DishEdit,
    ) => {
      if (!dish || !orderable(dish) || dishSoldOut(dish)) {
        this.#draft = undefined;
        return;
      }
      if (this.#draft?.dish !== dish)
        this.#draft = {
          dish,
          picks: edit
            ? {
                variant: edit.variantId ?? undefined,
                answers: Object.fromEntries(edit.options.map((o) => [o.listId, o.labelId])),
                extras: Object.fromEntries(
                  edit.extras.flatMap((g) =>
                    g.picks.map((p) => [g.listId + "/" + p.productId, p.quantity]),
                  ),
                ),
              }
            : defaults(
                dish.modifiers,
                dish.variants.find((v) => !soldOut(v) && !choiceCaution(v, excluded))?.variantId,
              ),
          count: edit?.quantity ?? 1,
        };
      const draft = this.#draft;
      const { picks } = draft;
      unavailable(dish.modifiers, picks, true);
      if (soldOut({ variantId: picks.variant })) delete picks.variant;
      const line = lineFor(dish, picks, draft.count);
      const current = this.#counts.get(line.id)?.count ?? 0;
      const remaining = edit?.quantity ?? menu.ordering!.maxQuantity - current;
      const pending = edit?.result === "pending";
      const submit = (change: DishRequest["change"]) => {
        if (!edit || pending) return;
        edit.result = "pending";
        this.refresh();
        edit.send({ lineId: edit.lineId, billId: edit.billId, change });
      };
      const missingVariant = dish.variants.length > 0 && !picks.variant;
      const blocked = line.excess !== undefined || (!line.missing && draft.count > remaining);
      const prompt = missingVariant
        ? text["modifier.rule_one"]
        : line.excess !== undefined
          ? text.maximumDish!.replace("{count}", String(line.excess))
          : line.missing
            ? line.missing.name.trimEnd().endsWith("?")
              ? line.missing.name
              : text.chooseDish!.replace("{dish}", line.missing.name)
            : draft.count > remaining
              ? text.maximumDish!.replace("{count}", String(menu.ordering!.maxQuantity))
              : undefined;
      return {
        missingVariant,
        missing: line.missing,
        variant: (item: Dish["variants"][number]) =>
          radio(
            "variant",
            item.name,
            picks.variant === item.variantId,
            () => {
              picks.variant = item.variantId;
            },
            !!edit || soldOut(item) || !!choiceCaution(item, excluded),
          ),
        ...controls(picks, excluded, ""),
        cancel: edit
          ? html`<wt-button
                lang=${language}
                ?disabled=${pending}
                @click=${() => submit({ kind: "cancel" })}
                >${text.cancelDish}</wt-button
              >
              ${formMessage(edit.result && !pending ? (text[edit.result] ?? text.checkFailed!) : "")}`
          : nothing,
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
            ?disabled=${blocked || pending}
            @click=${(event: MouseEvent) => {
              if (blocked) return;
              if (missingVariant || line.missing) {
                jump(event);
                return;
              }
              if (edit)
                return submit({
                  kind: "edit",
                  quantity: draft.count,
                  options: line.selection.options,
                  extras: line.selection.extras,
                  expectedPrice: line.amount,
                  courseId: null,
                });
              this.#set(line.id, current + draft.count, dish.menuItemId, picks);
              this.#draft = undefined;
              close();
            }}
            >${prompt ?? html`<span class="order-summary"><span>${edit ? text.save : text.add}</span> <span>${money(line.amount)}</span></span>`}</wt-button
          >
        </wt-foot-button-bar>`,
      };
    };
    const missing = this.#removed
      ? html`<wt-notice duration="0" lang=${language}>${text.dishesMissing}</wt-notice>`
      : nothing;
    return {
      again:
        last && repeat.length
          ? html`<button
              class="set-menu order-again"
              lang=${language}
              @click=${(event: MouseEvent) => {
                this.#nextSet = nextSet;
                for (const { id } of repeat) this.#counts.set(id, counts.get(id)!);
                this.#removed = this.#counts.size !== last.entries.length;
                saveCollectionValue("collection-contact", JSON.stringify(this.#contact));
                this.#save();
                this.refresh();
                if (this.#counts.size) openOrder(event);
              }}
            >
              <span
                ><strong>${text.orderAgain}</strong
                ><span class="description"
                  >${repeat.map(({ count, dish }) => (count > 1 ? count + " × " + dish.name : dish.name)).join(", ")}</span
                ></span
              >
              <strong class="set-price"
                >${money(toScale(sumDecimals(repeat.map((line) => line.amount)), 2))}</strong
              >
            </button>`
          : this.#counts.size
            ? nothing
            : missing,
      changeButton:
        (open: (dish: Dish, event: MouseEvent, line: SavedDish) => void) => (line: SavedDish) => {
          const dish = findGuestDish(menu.members, (item) => item.menuItemId === line.menuItemId);
          if (!dish || !orderable(dish) || dishSoldOut(dish)) return;
          return html`<wt-button
            lang=${language}
            aria-label=${text.changeDish!.replace("{dish}", () => dish.name)}
            @click=${(event: MouseEvent) => open(dish, event, line)}
            >${text.change}</wt-button
          >`;
        },
      detail,
      setDetail,
      canChoose,
      soldOut: dishSoldOut,
      control,
      editing: (dish: Dish) =>
        !this.#inOrder && !!dish.menuItemId && dish.menuItemId === this.#editing,
      bar: lines.length
        ? html`<wt-foot-button-bar class="order-bar" lang=${language}>
            <wt-button
              variant="primary"
              @click=${(event: MouseEvent) => {
                this.#removed = false;
                this.#editing = undefined;
                openOrder(event);
              }}
              ><span class="order-summary"
                ><span>${text.viewOrder} (${quantity})</span> <span>${total}</span></span
              ></wt-button
            >
          </wt-foot-button-bar>`
        : nothing,
      order: html`${missing}
        <section class="guest-order">
          ${lines.map((line, i) => {
            const { id, dish, description } = line;
            const missing = unavailableLines.get(id);
            return html`<div class="order-line" ?data-sold-out=${!!missing}>
              ${this.sending ? line.count : control(dish, id, description)}<span
                >${dish.name}${description ? html`<span class="description">${description}</span>` : nothing}
                ${missing?.length ? html`<span class="description">${[...new Set(missing)].join(", ")}: ${text.soldOut}</span>` : nothing}</span
              >${missing ? html`<strong lang=${language}>${text.soldOut}</strong>` : html`<span>${money(price(line))}</span>`}
              ${missing && result?.key === String(i) ? html`<span class="order-announcement" role="status">${dish.name}: ${text.soldOut}</span>` : nothing}
            </div>`;
          })}
          <strong class="order-summary"
            ><span lang=${language}>${text.orderTotal}</span>${total}</strong
          >
          ${
            pay
              ? html`${contactField("name", text.collectionName!, name ? "" : text.nameRequired!)}
                ${contactField("email", text.receiptEmail!, isValidEmail(email) ? "" : text.invalidEmail!)}`
              : nothing
          }
          ${!pay && !pass && message ? formMessage(message) : nothing}
        </section>
        ${
          (pass || collectionAt !== undefined) && !closed && availableLines.length
            ? html`<wt-foot-button-bar class="order-bar" lang=${language}>
                ${!pay && sameBasket && result?.what === "checked" ? html`<wt-notice slot="message" duration="0">${text.orderChecked}</wt-notice>` : formMessage(message ?? "", "message")}
                <wt-button
                  variant="primary"
                  ?loading=${result?.what === "checking"}
                  ?disabled=${pay && this.#validate && !!invalid}
                  @click=${(event: MouseEvent) => {
                    if (pay && invalid) {
                      this.#validate = true;
                      ((event.currentTarget as HTMLElement).getRootNode() as ShadowRoot)
                        .querySelector<HTMLElement>(`wt-input[name="${invalid}"]`)
                        ?.focus();
                      this.refresh();
                      return;
                    }
                    if (pay && !collectionValue("collection-pending")) {
                      // A reload can bring back a different menu while this order still awaits a reply.
                      if (
                        !saveCollectionValue(
                          "collection-contact",
                          JSON.stringify({
                            name,
                            email,
                            total,
                            summary,
                            until: retryUntil(),
                            draftKey: this.storageKey,
                            entries: this.#entries(availableLines.map((line) => line.id)),
                            edition: this.edition,
                            rows: lines.map(({ id, dish, description, selection }) => {
                              const entry = this.#counts.get(id)!;
                              return {
                                id,
                                dish,
                                description,
                                selection,
                                entry:
                                  entry instanceof SetSelection ? { picks: entry.picks } : entry,
                              } satisfies SubmittedRow;
                            }),
                            dishes: availableLines.map(({ count, dish, description }) =>
                              [count + " × " + dish.name, description].filter(Boolean).join(" · "),
                            ),
                          }),
                        )
                      ) {
                        this.#check = { ...this.#check, what: "failed" };
                        this.refresh();
                        return;
                      }
                    }
                    void this.#verify(
                      pass,
                      lines.map(({ id }) => id),
                      {
                        ...(collectionAt !== undefined
                          ? {
                              collection: {
                                at: collectionAt,
                                language,
                                name,
                                email,
                              },
                            }
                          : {}),
                        menuVersionId: this.edition,
                        expectedTotal,
                        dishes: availableLines.map((line) => ({
                          ...line.selection,
                          key: String(lines.indexOf(line)),
                        })),
                      },
                      pay,
                    );
                  }}
                  >${pay ? text.payTotal!.replace("{price}", total) : text.checkOrder}</wt-button
                >
              </wt-foot-button-bar>`
            : nothing
        }`,
    };
  }
}

export function dishWarning(
  words: ReturnType<typeof guestMenuWords>,
  soldOut?: boolean,
  measured?: boolean,
) {
  return soldOut || measured
    ? html`<strong class="choice-caution" lang=${words.language}
        >${soldOut ? words.text.soldOut : words.text.measuredUnavailable}</strong
      >`
    : nothing;
}
