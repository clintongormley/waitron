import { dishChange, orderBar, type More, type MoreEdit } from "./guest-dish-more.js";
import { cutLabel, basketDraft, removeCut, amountField, type DishDraft } from "./guest-amount.js";
import {
  basketKey,
  readDraft,
  mergeCollection,
  saveDraft,
  type CollectionLines,
  lineFor,
  currentLine,
  dishPrompt,
  savedPicks,
  orderable,
  restoreBasket,
  savedEntries,
  takeMissing,
  type DishEntry,
  type SavedEntry,
  type BasketLine,
} from "./customer-menu-basket.js";
import {
  collectionValue,
  retryUntil,
  saveCollectionValue,
  sendCollection,
} from "./collection-send.js";
import {
  courseChoices,
  editControls,
  editWarning,
  editLocked,
  type DishProgress,
  type SavedDish,
} from "./guest-dish.js";
import { TableParty } from "./guest-table-party.js";
import { orderPayments, type GuestTable } from "./guest-table.js";
import * as checks from "./customer-menu-page-basket.js";
import { findSet, SetSelection, type GuestSet } from "./guest-set-menu.js";
import * as display from "./customer-menu-dish.js";
import { choiceCaution, extraCaution } from "./customer-menu-filters.js";
import { defaults, availability, jump, type Picks } from "./guest-modifiers.js";
import {
  decimal,
  decimalToCents,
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

const { choiceRadio, choiceControls, countedName, courseLabel, editDishRow, dishText } = display;
type Dish = Extract<GuestMember, { kind: "product" }>;

export class GuestBasket {
  #counts = new Map<string, DishEntry | SetSelection>();
  isEmpty = () => !this.#counts.size;
  #payMenu?: PublicGuestMenu;
  #lost: string[] = [];
  #nextSet = 0;
  #selection?: SetSelection;
  #draft?: DishDraft;
  #editing?: string;
  returnRow?: string;
  focusRow(root: ParentNode) {
    const row = root.querySelector<HTMLElement>("[data-return] .edit-dish");
    this.returnRow = undefined;
    if (row) checks.focusStepper(row);
    return row;
  }
  constructor(
    public edition: string,
    private readonly refresh: (empty?: boolean, change?: string | checks.Pause) => void,
    menu: PublicGuestMenu,
    private readonly standalone: boolean,
    private readonly keys?: import("./collection-page.js").CollectionKeys,
  ) {
    const storageKey = this.storageKey;
    if (!storageKey) return;
    const saved = readDraft(storageKey, this.keys, menu, this.#counts, this.#lost);
    this.#nextSet = saved.nextSet;
    this.#last = saved.last;
    if (saved.contact) this.#contact = saved.contact;
  }

  #last?: { name: string; email: string; entries: SavedEntry[] };
  #removed = false;
  #recheck: boolean | string = false;
  #previous = new Map<string, { dish: Dish | GuestSet; description: string; selection: object }>();
  private get storageKey() {
    return this.#key(this.edition);
  }

  #key(edition: string) {
    return this.standalone && (this.keys || location.pathname.startsWith("/_order/"))
      ? basketKey(edition, this.keys?.departmentId)
      : undefined;
  }

  currentMember(menu: PublicGuestMenu, member: GuestMember) {
    if (member.kind === "product" && member.menuItemId)
      return findGuestDish(menu.members, (dish) => dish.menuItemId === member.menuItemId);
    if (member.kind === "set_menu" && member.setMenuId)
      return findSet(menu.members, member.setMenuId);
  }

  changeEdition(edition: string, menu: PublicGuestMenu) {
    const previousKey = this.storageKey;
    this.edition = edition;
    this.#selection = this.#draft = undefined;
    this.#rejected.clear();
    this.#save(previousKey);
    if (!this.#payMenu) return;
    const entries = takeMissing(menu, this.#payMenu, this.#counts);
    restoreBasket(menu, entries, this.#counts, false, this.#lost);
  }

  #rejected = new Set<string>();
  #check?: checks.BasketCheck;
  #needsWaiter?: boolean;
  #contact = { name: "", email: "" };
  #validate = false;

  get sending() {
    return this.#collectionAt !== undefined && this.#check?.what === "checking";
  }
  focusSend = () => this.refresh(false, "focusSend");
  restoreParty = (body: string, refusal?: string) => this.#party.restore(body, refusal);

  resumeRefusal(response: Response) {
    // Refusals index the original rows, including dishes absent from the current menu.
    const { rows, edition } = JSON.parse(collectionValue(this.keys!.contact) ?? "{}") as {
      rows?: checks.SubmittedRow[];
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

  async #verify(
    pass: string | undefined,
    ids: string[],
    body: object,
    pay: boolean,
    language?: string,
    send = false,
  ) {
    const current = (this.#check = { ...this.#check, what: "checking" });
    this.refresh(false, send ? "sendingTable" : undefined);
    try {
      let quote: checks.Quote | checks.Pause;
      if (body instanceof Response) quote = await checks.changedOrder(body);
      else if (pay) {
        try {
          await sendCollection(body, undefined, this.keys);
          this.refresh(false, "submitted");
          return;
        } catch (error) {
          quote = await checks.changedOrder(error);
        }
      } else {
        const isCurrent = () => this.#check === current;
        const checked = await checks.checkBasket(body, pass, language, send, isCurrent);
        if (checked === "sent") {
          this.#counts.clear();
          this.#party = new TableParty();
          this.#save();
          this.refresh(true, "showTableOrder");
          return;
        }
        quote = checked;
      }
      if (this.#check !== current) return;
      if ("state" in quote) {
        this.#check = undefined;
        this.refresh(false, quote);
        return;
      }
      checks.applyQuote(current, quote, ids, this.#rejected, pass, pay);
      this.#needsWaiter = this.#check.needsWaiter;
    } catch (error) {
      if ((pay && collectionValue(this.keys!.pending)) || (send && checks.pendingTableOrder())) {
        this.refresh(false, "unanswered");
        return;
      }
      current.key = null;
      current.what = language ? await checks.tableRefusal(error) : "failed";
    }
    if (this.#check !== current) return;
    this.#party.checked(current.warnings, send && ["checked", "price"].includes(current.what));
    this.refresh(false, this.#check.key ? undefined : current.what);
  }
  restoreCollection(menu: PublicGuestMenu, lines: CollectionLines) {
    const key = collectionValue(this.keys!.order);
    const paid =
      this.isEmpty() &&
      key &&
      (JSON.parse(collectionValue("collection-change:" + key) ?? "null") as { paid: string } | null)
        ?.paid;
    ({ nextSet: this.#nextSet, removed: this.#removed } = mergeCollection(
      menu,
      lines,
      this.#counts,
      this.#nextSet,
    ));
    if (this.storageKey && this.#counts.size)
      saveCollectionValue("collection-changed:" + this.storageKey, "1");
    this.#save();
    this.#recheck = (!this.#removed && paid) || true;
    if (key) {
      sessionStorage.removeItem("collection-change:" + key);
      sessionStorage.removeItem(this.keys!.order);
    }
  }
  #save(previousKey?: string) {
    this.#recheck = !!this.#recheck;
    this.#lost = [];
    this.#check = undefined;
    saveDraft(this.storageKey, this.#counts, previousKey, this.#payMenu);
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
    this.refresh(this.isEmpty());
  }
  get rejectedExtra() {
    return this.#rejected.size ? this.#check?.what : undefined;
  }

  seed(id: string, entry: DishEntry) {
    this.#counts.clear();
    this.#counts.set(id, entry);
  }
  #party = new TableParty();
  #scheduled?: ReturnType<typeof setTimeout>;
  #request?: string;
  cancelCheck() {
    if (this.#check?.what === "checking" && !this.sending) this.#check = undefined;
    clearTimeout(this.#scheduled);
    this.#request = undefined;
  }
  #collectionAt?: string | null;
  view(
    openOrder: (event: MouseEvent) => void,
    openDish: (dish: Dish | GuestSet, event: MouseEvent) => void,
    menu: PublicGuestMenu,
    words: ReturnType<typeof guestMenuWords>,
    closed: boolean,
    pass?: string,
    collectionAt?: string | null,
    timing?: { summary?: string; departmentId?: string },
    target?: ReturnType<typeof import("./guest-first-order.js").orderBill>,
    table?: GuestTable,
    refusalCode?: string,
    more?: More,
  ) {
    this.#payMenu = table?.payFirst ? menu : undefined;
    if (pass && table) this.#party.resume(pass);
    const { text, language } = words;
    if (collectionAt !== this.#collectionAt) {
      this.#collectionAt = collectionAt;
      if (!this.#check?.lines?.length) this.#check = undefined;
      if (collectionAt !== undefined) this.#rejected.clear();
    }
    const { soldOut, labelSoldOut, exhausted, dishSoldOut, unavailable } = availability(menu);
    const unavailableLines = new Map<string, string[]>();
    const lines: BasketLine[] = [];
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
        const current = dish && currentLine(dish, entry, id);
        if (dish && current) {
          const names = unavailable(dish.modifiers, entry.picks);
          const variant = dish.variants.find((v) => v.variantId === entry.picks.variant);
          if (variant && soldOut(variant)) names.push(variant.name);
          if (names.length)
            current.description = current.names.filter((name) => !names.includes(name)).join(", ");
          lines.push(
            entry.unitId
              ? { ...current, count: 1, cut: cutLabel(dish, entry, language).name }
              : current,
          );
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
    const unavailableRow = this.returnRow && unavailableLines.get(this.returnRow)?.length === 0;
    for (const id of this.#rejected) if (!unavailableLines.has(id)) unavailableLines.set(id, []);
    const availableLines = lines.filter(({ id }) => !unavailableLines.has(id));
    const prices = new Map(this.#check?.lines?.map(({ key, price }) => [key, decimal(price)]));
    const price = (line: (typeof lines)[number]) =>
      prices.get(String(lines.indexOf(line))) ?? line.amount;
    const sameBasket =
      prices.size === availableLines.length &&
      availableLines.every((line) => prices.has(String(lines.indexOf(line))));
    const expectedTotal = toScale(sumDecimals(availableLines.map(price)), 2);
    const basket = {
      menuVersionId: this.edition,
      expectedTotal,
      dishes: availableLines.map((line) => ({
        ...line.selection,
        key: String(lines.indexOf(line)),
      })),
      ...(target ? { table: { bill: target, party: this.#party.answers(table) } } : {}),
    };
    const ids = lines.map(({ id }) => id);
    const request =
      target && pass && availableLines.length && availableLines.length <= 50
        ? JSON.stringify([pass, menu.language, this.edition, basket.table, basket.dishes])
        : undefined;
    if (this.#request !== request) {
      this.#request = request;
      clearTimeout(this.#scheduled);
      if (request || this.#check?.what === "checking") this.#check = undefined;
      if (request)
        this.#scheduled = setTimeout(() => {
          void this.#verify(pass, ids, basket, false, menu.language);
        }, 200);
    }
    const departmentId = timing?.departmentId;
    const collection = { at: collectionAt, language: menu.language, departmentId };
    if (this.#recheck && collectionAt !== undefined && availableLines.length && !closed) {
      if (typeof this.#recheck === "string" && !unavailableLines.size)
        basket.expectedTotal = decimal(this.#recheck);
      this.#recheck = false;
      void this.#verify(undefined, ids, { ...basket, collection }, false);
    }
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
            saveCollectionValue(this.keys!.contact, JSON.stringify(this.#contact));
          this.refresh();
        }}
      ></wt-input>`;
    const warned = target && (result?.warnings ?? this.#party.remaining)?.length && table;
    const refusal =
      refusalCode === "order.changed"
        ? unavailableLines.size
          ? text.choiceChanged
          : undefined
        : refusalCode && text[refusalCode];
    const combined = more && money(sumDecimals([more.amount, expectedTotal]));
    const message =
      refusal ?? checks.basketMessage(result, sameBasket, combined ?? total, !!target, text);
    const quantity = availableLines.reduce((n, line) => n + line.count, 0);
    const stepper = (
      id: string,
      name: string,
      count: number,
      change?: (n: number) => void,
      min = 0,
      max = menu.ordering!.maxQuantity,
      locked = false,
    ) =>
      html`<wt-stepper
        ?disabled=${locked}
        .min=${min}
        .max=${max}
        .label=${name}
        .value=${count}
        .decreaseLabel=${(label: string) => text.decreaseDish!.replace("{dish}", label)}
        .increaseLabel=${(label: string) => text.increaseDish!.replace("{dish}", label)}
        @wt-change=${(event: CustomEvent<{ value: number }>) => {
          event.stopPropagation();
          if (change) return change(event.detail.value);
          const row = (event.currentTarget as HTMLElement).closest(".dish");
          this.#set(id, event.detail.value);
          if (!event.detail.value)
            requestAnimationFrame(() =>
              row?.querySelector<HTMLElement>(".add-dish")?.focus({ preventScroll: true }),
            );
        }}
      ></wt-stepper>`;
    const control = (dish: Dish) => {
      if (!orderable(dish)) return nothing;
      const id = dish.menuItemId!;
      const count = this.#counts.get(id)?.count;
      if (count && id === this.#editing)
        return html`<span class="adjust">${stepper(id, dish.name, count)}</span>`;
      return html`<wt-button
        class="add-dish"
        shape="round"
        icon=${count ? "" : "menu-add"}
        variant=${count ? "primary" : "secondary"}
        aria-label=${count ? `${dish.name} (${count})` : text.addDish!.replace("{dish}", dish.name)}
        @click=${(event: MouseEvent) => {
          if (dish.measure || dish.variants.length || dish.modifiers.length)
            return openDish(dish, event);
          this.#editing = count ? id : undefined;
          if (count) {
            const row = (event.currentTarget as HTMLElement).closest(".dish");
            this.refresh();
            requestAnimationFrame(() => checks.focusStepper(row));
          } else this.#set(id, 1);
        }}
        >${count ?? nothing}</wt-button
      >`;
    };
    const openRow = ({ id, dish }: BasketLine, event: MouseEvent) => {
      const entry = this.#counts.get(id)!;
      this.returnRow = id;
      if (dish.kind === "set_menu" && entry instanceof SetSelection)
        this.#selection = new SetSelection(dish, entry.picks, id);
      else if (dish.kind === "product" && !(entry instanceof SetSelection))
        this.#draft = basketDraft(dish, entry, language, id);
      openDish(dish, event);
    };
    const remove = (close: () => void) => (id: string) => {
      if (this.#counts.size === 1) this.returnRow = undefined;
      this.#set(id, 0);
      close();
    };
    const locked = (id?: string) => !!id && (closed || unavailableRow);
    const radio = choiceRadio(this.refresh);
    const controls = choiceControls(words, radio, stepper, soldOut, labelSoldOut, this.refresh);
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
        if (selection.id) return;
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
      const remaining = selection.id ? 1 : remainingFor(set);
      const possible = canChoose(set, excluded);
      const hide = !possible && !selection.id;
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
        foot: hide
          ? nothing
          : html`<wt-foot-button-bar class="order-bar" layout="row" lang=${language}>
              ${
                selection.id
                  ? removeCut({ id: selection.id, dish: set }, text, remove(close))
                  : stepper(
                      "",
                      set.name,
                      selection.quantity,
                      (n) => {
                        selection.quantity = n;
                        this.refresh();
                      },
                      1,
                      remaining,
                    )
              }
              <wt-button
                variant="primary"
                ?disabled=${!possible || locked(selection.id) || !remaining || unanswered?.excess !== undefined || (!line && !missing && !unanswered)}
                @click=${(event: MouseEvent) => {
                  if (!remaining) return;
                  if (missing || unanswered) return jump(event);
                  if (!line) return;
                  for (let i = 0; i < selection.quantity; i++) {
                    const id = selection.id ?? "set-" + ++this.#nextSet;
                    this.#rejected.delete(id);
                    this.#counts.set(id, new SetSelection(set, selection.picks));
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
                              ><span>${selection.id ? text.save : text.add}</span>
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
      edit?: MoreEdit,
    ) => {
      if (!dish || !orderable(dish) || (!edit && !this.#draft?.id && dishSoldOut(dish))) {
        this.#draft = undefined;
        return;
      }
      if (this.#draft?.dish !== dish)
        this.#draft = {
          dish,
          picks: edit
            ? savedPicks(edit)
            : defaults(
                dish.modifiers,
                dish.variants.find((v) => !soldOut(v) && !choiceCaution(v, excluded))?.variantId,
              ),
          count: edit?.quantity ?? 1,
        };
      const draft = this.#draft;
      const { picks } = draft;
      if (!edit && !draft.id) {
        unavailable(dish.modifiers, picks, true);
        if (soldOut({ variantId: picks.variant })) delete picks.variant;
      }
      const pending = editLocked(edit);
      const measured = amountField(draft, language, text, this.refresh, edit?.quantity, pending);
      const visit = closed || measured ? undefined : pass;
      const price =
        edit &&
        dishChange(edit, draft, measured?.value ?? draft.count, this.refresh, menu, table, visit);
      const count = measured?.value ?? draft.count;
      const line = lineFor(dish, picks, count);
      if (price) line.amount = price.amount;
      const revised = !!price?.revised && !measured?.prompt;
      const editTotal = measured?.prompt ? "\u00a0" : money(line.amount);
      const current = draft.id === line.id ? 0 : (this.#counts.get(line.id)?.count ?? 0);
      const remaining = edit
        ? edit.quantity + (price?.allow ? menu.ordering!.maxQuantity : 0)
        : menu.ordering!.maxQuantity - current;
      const missingVariant = dish.variants.length > 0 && !picks.variant;
      const removing = !!(edit || draft.id) && !count;
      const exceeds = line.excess !== undefined || (!line.missing && draft.count > remaining);
      const blocked = !removing && (locked(draft.id) || exceeds);
      const prompt =
        measured?.prompt ??
        dishPrompt(text, line, missingVariant, draft.count, remaining, menu.ordering!.maxQuantity);
      const setCount = (n: number) => {
        draft.count = n;
        this.refresh();
      };
      const min = edit || draft.id ? 0 : 1;
      const max = locked(draft.id) ? draft.count : remaining;
      const counter = measured
        ? undefined
        : stepper(line.id, dish.name, draft.count, setCount, min, max, pending);
      const disabled = pending || decimalToCents(line.amount) < (edit?.minimumCents ?? 0);
      const controlsForEdit =
        edit && editControls(edit, text, counter, editTotal, revised, () => price!.submit(true));
      const extra =
        edit && price?.allow && count > edit.quantity && !line.missing && !exceeds
          ? price.extra(words, controlsForEdit!, disabled, close)
          : undefined;
      return {
        field: measured?.field,
        warning: edit && table && editWarning(edit, table, dish.name, text, this.refresh),
        courses: courseChoices(extra ? undefined : edit, radio, text, language),
        editTotal: measured && price && editTotal,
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
        ...controls(picks, excluded, "", pending || !!extra),
        foot:
          edit?.result === "retry"
            ? edit.progress?.notice(text)
            : (extra ??
              orderBar(
                language,
                true,
                edit ? controlsForEdit : measured ? removeCut(draft, text, remove(close)) : counter,
                html`<wt-button
                  variant="primary"
                  ?loading=${edit?.progress?.busy && (removing || edit.progress.request.change.kind === "edit")}
                  ?disabled=${measured?.invalid || blocked || disabled}
                  @click=${(event: MouseEvent) => {
                    if (blocked) return;
                    if (removing) return draft.id ? remove(close)(draft.id) : price!.submit(true);
                    if (measured && !measured.value) return measured.focus(event);
                    if (missingVariant || line.missing) {
                      jump(event);
                      return;
                    }
                    if (edit) return price!.submit();
                    if (draft.id) this.#rejected.delete(draft.id);
                    if (measured) {
                      this.#counts.set(draft.id ?? crypto.randomUUID(), {
                        offer: dish.menuItemId!,
                        picks,
                        count: measured.value!,
                        unitId: measured.unitId,
                      });
                      this.#save();
                      this.refresh();
                    } else {
                      if (draft.id) {
                        this.returnRow = line.id;
                        const rows = [...this.#counts];
                        for (const row of rows) if (row[0] === draft.id) row[0] = line.id;
                        this.#counts = new Map(rows);
                      }
                      this.#set(line.id, current + draft.count, dish.menuItemId, picks);
                    }
                    this.#draft = undefined;
                    close();
                  }}
                  >${removing ? text.removeDishAtZero : (prompt ?? html`<span class="order-summary"><span>${edit || draft.id ? text.save : text.add}</span> <span>${money(line.amount)}</span></span>`)}</wt-button
                >`,
                price?.shortage && !edit?.result && count === edit?.quantity
                  ? formMessage(text[price.shortage]!, "message")
                  : nothing,
              )),
      };
    };
    const missing = this.#removed
      ? html`<wt-notice duration="0" lang=${language}>${text.dishesMissing}</wt-notice>`
      : nothing;
    const warning = this.#party.sheet === "warning" && warned;
    const sheet = warning || (this.#party.sheet === "questions" && table?.askGuests && table);
    const ask = target && table?.askGuests && !sheet;
    const retry =
      target && (result?.what === "failed" || (!sameBasket && result?.what.startsWith("bill.")));
    const incomplete = table?.askGuests && !basket.table?.party;
    const needsCheck = !retry && (!sameBasket || !this.#check);
    const button = html`
      <wt-button
        variant="primary"
        ?loading=${!ask && result?.what === "checking"}
        ?disabled=${more?.disabled || (target ? !request || (!ask && (needsCheck || incomplete)) : pay && this.#validate && !!invalid)}
        @click=${(event: MouseEvent) => {
          if (ask || (warned && !warning)) {
            this.#party.sheet = ask ? "questions" : "warning";
            this.refresh();
            return;
          }
          if (retry) {
            void this.#verify(pass, ids, basket, false, menu.language);
            return;
          }
          this.#party.sheet = undefined;
          if (pay && invalid) {
            this.#validate = true;
            ((event.currentTarget as HTMLElement).getRootNode() as ShadowRoot)
              .querySelector<HTMLElement>(`wt-input[name="${invalid}"]`)
              ?.focus();
            this.refresh();
            return;
          }
          if (target) {
            const rows = availableLines.map((line) => {
              const { count, dish, description } = line;
              return { count, name: line.cut ?? dish.name, description, price: price(line) };
            });
            if (
              !saveCollectionValue(
                "table-summary",
                JSON.stringify({
                  table: table?.table,
                  rows,
                  total: expectedTotal,
                  ...checks.tablePayment(table?.payFirst, result),
                  draftKey: this.storageKey ?? basketKey(this.edition),
                  more: !!more,
                }),
              )
            ) {
              this.#check = { ...this.#check, what: "failed" };
              this.refresh();
              return;
            }
          } else if (pay && !collectionValue(this.keys!.pending)) {
            // A reload can bring back a different menu while this order still awaits a reply.
            if (
              !saveCollectionValue(
                this.keys!.contact,
                JSON.stringify({
                  name,
                  email,
                  total,
                  summary: timing?.summary,
                  until: retryUntil(),
                  draftKey: this.storageKey,
                  draft: JSON.stringify(savedEntries(this.#counts)),
                  entries: savedEntries(this.#counts, undefined, availableLines),
                  edition: this.edition,
                  rows: lines.map(({ id, dish, description, selection }) => {
                    const entry = this.#counts.get(id)!;
                    return {
                      id,
                      dish,
                      description,
                      selection,
                      entry: entry instanceof SetSelection ? { picks: entry.picks } : entry,
                    } satisfies checks.SubmittedRow;
                  }),
                  dishes: availableLines.map(({ count, dish, description, cut }) =>
                    [cut ?? countedName(count, dish), description].filter(Boolean).join(" · "),
                  ),
                }),
              )
            ) {
              this.#check = { ...this.#check, what: "failed" };
              this.refresh();
              return;
            }
          }
          const shown =
            warning &&
            result?.warnings?.filter(({ key }) => basket.dishes.some((dish) => dish.key === key));
          if (shown && shown.length && basket.table)
            Object.assign(basket.table, { warnings: shown });
          const body = pay ? { ...basket, collection: { ...collection, name, email } } : basket;
          void this.#verify(pass, ids, body, pay, target ? menu.language : undefined, !!target);
        }}
        >${combined && !sheet ? html`<span class="order-summary"><span>${text.save}</span> <span>${combined}</span></span>` : result?.owed === "0.00" ? text.sendKitchen : pay || (table?.payFirst && this.#needsWaiter === false) ? text.payTotal!.replace("{price}", money(result?.owed ?? expectedTotal)) : table?.payFirst ? text.sendOrder : target ? text.sendKitchen : text.checkOrder}</wt-button
      >
    `;
    const hasFoot =
      !!(pass || pay) && !closed && availableLines.length > 0 && result?.what !== "noBill";
    const foot =
      hasFoot || more
        ? sheet
          ? this.#party.renderSheet(
              sheet,
              text,
              warning ? undefined : this.#party.questions(sheet, text, this.refresh, stepper),
              button,
              message ?? "",
              this.refresh,
              lines,
              result?.warnings ?? this.#party.remaining,
              more?.remove ?? ((id) => this.#set(id, 0)),
            )
          : orderBar(
              language,
              !!more,
              more?.counter,
              button,
              !target && !pay && sameBasket && result?.what === "checked"
                ? html`<wt-notice slot="message" duration="0">${text.orderChecked}</wt-notice>`
                : formMessage(message ?? "", "message"),
            )
        : nothing;
    return {
      foot,
      hasFoot,
      refusal,
      again:
        last && repeat.length
          ? html`<button
              class="set-menu order-again"
              lang=${language}
              @click=${(event: MouseEvent) => {
                this.#nextSet = nextSet;
                for (const { id } of repeat) this.#counts.set(id, counts.get(id)!);
                this.#removed = this.#counts.size !== last.entries.length;
                saveCollectionValue(this.keys!.contact, JSON.stringify(this.#contact));
                this.#save();
                this.refresh();
                if (this.#counts.size) openOrder(event);
              }}
            >
              <span
                ><strong>${text.orderAgain}</strong
                ><span class="description"
                  >${repeat.map(({ count, dish, cut }) => cut ?? countedName(count, dish)).join(", ")}</span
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
        (open: (dish: Dish, event: MouseEvent, line: SavedDish) => void, progress?: DishProgress) =>
        (line: SavedDish, description: string) => {
          const dish = findGuestDish(menu.members, (item) => item.menuItemId === line.menuItemId);
          if (!dish || !orderable(dish)) return;
          const busy = progress?.busy && progress.request.lineId === line.lineId;
          const show = (event: MouseEvent) => open(dish, event, line);
          const disabled = progress?.locked;
          return editDishRow(words, dish.name, show, { disabled, busy, description });
        },
      detail,
      setDetail,
      canChoose,
      soldOut: dishSoldOut,
      control,
      editing: (dish: Dish) => !!dish.menuItemId && dish.menuItemId === this.#editing,
      bar: lines.length
        ? html`<wt-foot-button-bar class="order-bar" lang=${language}>
            <wt-button
              variant="primary"
              @click=${(event: MouseEvent) => {
                this.#removed = false;
                this.#editing = undefined;
                if (request && this.#check && this.#check.what !== "checking")
                  void this.#verify(pass, ids, basket, false, menu.language);
                openOrder(event);
              }}
              ><span class="order-summary"
                ><span>${text.viewOrder} (${quantity})</span> <span>${total}</span></span
              ></wt-button
            >
          </wt-foot-button-bar>`
        : nothing,
      lost: this.#lost,
      order: html`${this.storageKey && collectionValue("collection-changed:" + this.storageKey) ? html`<div class="order-waiting" lang=${language}>${text.notOrdered}</div>` : nothing}${missing}
        <section class="guest-order">
          ${lines.map((line, i) => {
            const { id, dish, description } = line;
            const item = counts.get(id)!;
            const missing = unavailableLines.get(id);
            const name =
              line.cut ?? dishText({ name: dish.name, quantity: line.count }, language, true);
            return html`<div
              class="order-line basket-line"
              ?data-return=${id === this.returnRow}
              ?data-sold-out=${!!missing}
            >
              <span
                >${display.guestDishRow(name, description, this.sending ? nothing : editDishRow(words, dish.name, (event) => openRow(line, event), { description: [name, description].filter(Boolean).join(", ") }))}
                ${"limited" in item && item.limited ? html`<span class="description">${text.maximumDish!.replace("{count}", String(item.limited))}</span>` : nothing}
                ${missing?.length ? html`<span class="description">${[...new Set(missing)].join(", ")}: ${text.soldOut}</span>` : nothing}</span
              >${missing ? html`<strong class="line-price" lang=${language}>${text.soldOut}</strong>` : html`<span class="line-price">${money(price(line))}</span>`}
              ${missing && result?.key === String(i) ? html`<span class="order-announcement" role="status">${dish.name}: ${text.soldOut}</span>` : nothing}
            </div>`;
          })}
          ${result?.paid && sameBasket ? orderPayments({ total: expectedTotal, paid: result.paid, owed: result.owed }, language, text.toReturn!) : lines.length || !this.#lost.length ? html`<strong class="order-summary"><span lang=${language}>${text.orderTotal}</span>${total}</strong>` : nothing}
          ${
            pay
              ? html`${contactField("name", text.collectionName!, name ? "" : text.nameRequired!)}
                ${contactField("email", text.receiptEmail!, isValidEmail(email) ? "" : text.invalidEmail!)}`
              : nothing
          }
          ${!pay && !pass && !refusal && message ? formMessage(message) : nothing}
        </section>
        ${foot}`,
    };
  }
}
