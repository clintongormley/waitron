import { retryPhoto } from "./guest-photo-retry.js";
import { watchKeyboardInsets } from "@waitron/ui/src/keyboard-inset.js";
import { billSheet } from "./guest-bill-choice.js";
import { orderBill } from "./guest-first-order.js";
import { formMessage } from "@waitron/ui-core/components/wt-form-actions";
import {
  legend,
  subheading,
  detailDeclarations,
  declarations,
  dishWarning,
  choiceRow,
} from "./customer-menu-page-declarations.js";
import type { TableCheckout } from "./table-checkout.js";
import * as guest from "./guest-table.js";
import * as placeCard from "./customer-menu-place.js";
import "@waitron/ui/src/components/wt-notice.js";
import { applyRefusal } from "./customer-menu-refusal.js";
import { basketRefresh } from "./customer-menu-page-basket.js";
import { GuestBasket } from "./guest-basket.js";
import { scrollSource, jumpToMenuHeading } from "@waitron/ui/src/menu-jump.js";
export { addMenuFont } from "./customer-menu-appearance.js";
import "./customer-menu-font.css";
import {
  ALLERGEN_CODES,
  DIETARY_LABELS,
  MEDIA_FILENAME,
  choiceRuleText,
  findGuestDish,
  formatMoney,
  guestMenuWords,
  reportContentUrl,
  type CustomerMenuPhotoSize,
  type GuestMember,
  type PublicGuestMenu,
} from "@waitron/shared";
import { registerIcons } from "@waitron/ui/src/components/wt-icon.js";
import { NUTRITION_ICONS } from "@waitron/ui/src/nutrition-icons.js";
import { applyTokens } from "@waitron/ui/src/tokens/index.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-input.js";
import { LitElement, html, nothing, type TemplateResult } from "lit";
import type { DirectiveResult } from "lit/directive.js";
import { styleMap } from "lit/directives/style-map.js";
import { html as staticHtml, literal, type StaticValue } from "lit/static-html.js";
import type { PreparedMenuAppearance } from "./customer-menu-snapshot.js";
import {
  declarationLabels,
  namedAllergenLabels,
  courseLabel,
  dishPrice,
  unitRate,
} from "./customer-menu-dish.js";
import { customerMenuPageStyles } from "./customer-menu-page-styles.js";
import { customElement, property, state } from "lit/decorators.js";
import { extraCaution, filterCustomerMenu, hasCautionedChoice } from "./customer-menu-filters.js";
registerIcons(NUTRITION_ICONS);

type Words = ReturnType<typeof guestMenuWords>;
type PageMember = { member: GuestMember; sectionId?: string };
type MenuEntry = Exclude<GuestMember, { kind: "section" }>;
type DetailMember = MenuEntry | { kind: "basket"; name: string };
type OpenDetail = { member: DetailMember; button?: HTMLElement; top: number; left: number };

function stripDepth(strip: HTMLElement): number {
  return strip.getBoundingClientRect().height + parseFloat(getComputedStyle(strip).marginBlockEnd);
}

function detailContent(
  tag: StaticValue,
  member: MenuEntry,
  words: Words,
  language: string,
  excluded: readonly string[],
  filtered: boolean,
  choices?: ReturnType<ReturnType<GuestBasket["view"]>["detail"]>,
  warning?: ReturnType<typeof dishWarning>,
  setChoices?: ReturnType<ReturnType<GuestBasket["view"]>["setDetail"]>,
) {
  const money = (value: string) => formatMoney(value, language);
  const heading = (name: string, lang?: string, min?: number, max?: number | null) =>
    subheading(
      tag,
      choices || setChoices?.possible
        ? html`${name}
            <small lang=${words.language}
              >${choiceRuleText((key) => words.text[key]!, min, max)}</small
            >`
        : name,
      lang,
    );
  const quantity = new Intl.NumberFormat(language, { maximumFractionDigits: 3 });
  const modifierRows = (
    groups: Extract<GuestMember, { kind: "product" }>["modifiers"],
    answers?: Pick<NonNullable<typeof choices>, "option" | "extra" | "missing" | "soldOut">,
    portion?: string,
  ) =>
    groups.map((group) => {
      if (group.kind === "options") {
        return group.labels.length
          ? html`${heading(group.name)}
            ${
              answers
                ? html`<ul
                    class="choices"
                    role="radiogroup"
                    tabindex=${answers.missing === group ? -1 : nothing}
                    aria-label=${portion ? portion + " · " + group.name : group.name}
                  >
                    ${group.labels.map(
                      (_, i) => html`<li role="none">${answers.option(group, i)}</li>`,
                    )}
                  </ul>`
                : html`<p class="description">${group.labels.join(" · ")}</p>`
            }`
          : nothing;
      }
      return group.items.length
        ? html`${heading(group.name, undefined, group.minPicks, group.maxPicks)}
            <ul
              class="choices"
              role=${answers ? "group" : "list"}
              tabindex=${answers?.missing === group ? -1 : nothing}
              aria-label=${answers ? (portion ? portion + " · " + group.name : group.name) : nothing}
            >
              ${group.items.map((value) => {
                const amount = Number(value.portion);
                let size = "";
                if (value.servingUnit !== undefined) {
                  if (amount !== 1) size = ` · ${quantity.format(amount)} × ${value.servingUnit}`;
                } else if (value.unit) {
                  size = ` · ${quantity.format(amount)} ${value.unit}`;
                }
                return choiceRow(
                  `${value.name}${size}`,
                  money(value.price),
                  value,
                  words,
                  excluded,
                  true,
                  answers?.extra(group, value),
                  answers?.soldOut(value),
                );
              })}
            </ul>`
        : nothing;
    });
  const extraAllergens = (groups: Extract<GuestMember, { kind: "product" }>["modifiers"]) =>
    groups.flatMap((group) =>
      group.kind === "extras"
        ? group.items.flatMap((item) => namedAllergenLabels(item, words))
        : [],
    );
  if (member.kind === "set_menu") {
    const allergens = member.lines.flatMap(({ choices }) =>
      choices.flatMap((choice) => [
        ...namedAllergenLabels(choice, words),
        ...extraAllergens(choice.modifiers ?? []),
      ]),
    );
    return html`<p class="set-price" lang=${words.language}>
        ${words.text.perPerson!.replace("{price}", money(member.price))}
      </p>
      ${filtered ? html`<p class="description" lang=${words.language}>${words.text.askAboutSetMenu}</p>` : nothing}
      ${member.lines.map(
        (line, index) =>
          html`${subheading(tag, courseLabel(line, language))}
          ${
            line.choices.length || setChoices
              ? html`<ul
                  class="choices"
                  role=${setChoices?.possible ? (line.count === 1 ? "radiogroup" : "group") : "list"}
                  aria-label=${setChoices ? courseLabel(line, language) : nothing}
                  tabindex=${setChoices?.possible && setChoices.missing === line ? -1 : nothing}
                >
                  ${line.choices.map(
                    (choice) =>
                      html`${choiceRow(
                        choice.name,
                        choice.price === "0.00" ? "" : `+${money(choice.price)}`,
                        choice,
                        words,
                        excluded,
                        true,
                        setChoices?.possible ? setChoices.control(index, choice) : undefined,
                        setChoices?.soldOut(choice),
                        extraCaution({ modifiers: choice.modifiers ?? [] }, excluded),
                      )}${
                        choice.modifiers?.length && setChoices?.possible
                          ? setChoices.answers(index, choice).map(
                              (answers, i) =>
                                html`<li class="portion" role="none">
                                  <div>
                                    ${line.count === 1 ? nothing : staticHtml`<${tag} class="portion-title">${choice.name} · ${i + 1}</${tag}>`}
                                    ${modifierRows(choice.modifiers!, answers, line.count === 1 ? choice.name : choice.name + " · " + (i + 1))}
                                  </div>
                                </li>`,
                            )
                          : nothing
                      }`,
                  )}
                </ul>`
              : nothing
          }`,
      )}
      ${detailDeclarations(tag, words.text.allergens!, allergens, words.language)}`;
  }
  const { allergens, diets } = declarationLabels(member, words);
  return html`
    <p class="set-price"><strong>${choices?.editTotal ?? dishPrice(member, language)}</strong></p>
    ${warning}
    ${member.description ? html`<p class="description">${member.description}</p>` : nothing}
    ${
      member.variants.length
        ? html`${heading(words.text.variants!, words.language)}
            <ul
              class="choices"
              role=${choices ? "radiogroup" : "list"}
              tabindex=${choices?.missingVariant ? "-1" : nothing}
              aria-label=${choices ? words.text.variants : nothing}
            >
              ${member.variants.map((value) =>
                choiceRow(
                  value.name,
                  `${money(value.price)}${unitRate(value.unit)}`,
                  value,
                  words,
                  excluded,
                  false,
                  choices?.variant(value),
                  choices?.soldOut(value),
                ),
              )}
            </ul>`
        : nothing
    }
    ${choices?.field} ${modifierRows(member.modifiers, choices)}
    ${choices?.courses ? html`${subheading(tag, words.text.bringWith!, words.language)}${choices.courses}` : nothing}
    ${detailDeclarations(tag, words.text.allergens!, [...allergens, ...extraAllergens(member.modifiers)], words.language)}
    ${detailDeclarations(tag, words.text.diet!, diets, words.language)}
  `;
}

@customElement("customer-menu-page")
export class CustomerMenuPage extends LitElement {
  static override styles = customerMenuPageStyles;

  @property({ attribute: false }) menu?: PublicGuestMenu;
  @property({ type: Boolean, reflect: true }) standalone = false;
  @property({ attribute: false }) publicMenuPath?: string;
  @property({ attribute: false }) cloudOrigin?: string;
  @property({ attribute: false }) onDishChange?: (dishId?: string) => void;
  @property({ attribute: false }) photoSource?: (
    image: string,
    use: "list" | "detail" | "logo",
  ) => string | DirectiveResult | undefined;
  @property({ reflect: true }) photos: CustomerMenuPhotoSize = "large";
  @property({ attribute: false }) defaultLanguage = "en";
  @property({ attribute: false }) appearance?: PreparedMenuAppearance;
  orderPass?: string;
  onVisitEnded?: () => void;
  onTableChange?: (showOrder: boolean, startOwn?: boolean) => void;
  waitingOrder?: import("./guest-table-send.js").Pending["summary"];
  awaitingPayment = false;
  waitingRefusal?: string;
  resolveOrder?: (message?: string, refusal?: string) => void;
  @state() withdrawAction?: TemplateResult;
  @state() seatingRefused = false;
  showOrder = false;
  orderAnnouncement?: HTMLElement;
  @state() orderOutcome?: string;
  @state() orderRefusal?: string;
  recoveredBody?: string;
  onCollectionSent?: (state: "submitted" | "unanswered") => void;
  lostTime?: "full" | "closed";
  collectionVenue?: string;
  collectionKeys?: import("./collection-page.js").CollectionKeys;
  collectionAt?: string | null;
  collection?: placeCard.CollectionAvailability;
  @state() choosingTime = false;
  chooseTime?: (at: string | null) => void;
  @property({ attribute: false }) place?: string;
  checkout?: TableCheckout;
  @property({ attribute: false }) table?: guest.GuestTable;
  @state() billDraft?: string;
  @state() billInvalid = false;
  #stopKeyboard?: () => void;
  @state() chooseBill = false;
  @property({ attribute: false }) area?: string;
  @property({ attribute: false }) orderState: "pending" | "failed" | "open" | "closed" = "open";
  @property({ attribute: false }) menuChanged = false;
  #basket?: GuestBasket;
  get sendingCollection() {
    return this.#basket?.sending ?? false;
  }
  showBasket(response?: Response | string | import("./customer-menu-basket.js").CollectionLines) {
    if (!this.#basket || (this.orderState !== "open" && !this.#basket.returnRow)) return;
    const { text } = guestMenuWords(this.menu!.language, this.defaultLanguage);
    if (Array.isArray(response)) this.#basket.restoreCollection(this.menu!, response);
    else if (response) applyRefusal(this, this.#basket, response, text);
    void this.#showDetail({ kind: "basket", name: text.yourOrder! });
  }
  sendDish?: (request: guest.DishRequest) => void;
  @state() private edit?: guest.DishEdit;
  @state() private progress?: guest.DishProgress;
  dishResult(result: guest.DishResult, request = this.progress?.request) {
    this.progress = request && new guest.DishProgress(request, result, this.sendDish!);
    if (!this.edit) return;
    if (result === "course.sent" && this.edit.moveTo) {
      this.edit.moveTo = this.edit.moveTo.filter((c) => c.courseId !== request?.change.courseId);
      delete this.edit.selectedCourse;
    }
    if (result === "saved" && this.detail) this.#returnToMenu(this.detail);
    else this.edit = { ...this.edit, result, progress: this.progress };
  }
  @state() private query = "";
  @state() private excluded: string[] = [];
  @state() private diet = "";
  @state() private filtersOpen = false;
  @state() detail?: OpenDetail;
  #dishOpener?: HTMLElement;
  #scrollRestoration?: ScrollRestoration;
  #source?: Element | Document;
  #jumpedAt?: number;
  #resize = new ResizeObserver(() => this.#watchScroll());

  override connectedCallback(): void {
    super.connectedCallback();
    this.#resize.observe(this);
    if (this.parentElement) this.#resize.observe(this.parentElement);
    if (this.publicMenuPath) {
      this.#scrollRestoration = history.scrollRestoration;
      history.scrollRestoration = "manual";
      window.addEventListener("popstate", this.#syncLocation);
      this.#syncLocation();
    }
  }

  override disconnectedCallback(): void {
    if (this.#scrollRestoration !== undefined) {
      window.removeEventListener("popstate", this.#syncLocation);
      history.scrollRestoration = this.#scrollRestoration;
      this.#scrollRestoration = undefined;
    }
    this.#basket?.cancelCheck();
    this.#stopKeyboard?.();
    this.#stopKeyboard = undefined;
    this.#resize.disconnect();
    this.#source?.removeEventListener("scroll", this.#markSection);
    this.#source = undefined;
    super.disconnectedCallback();
  }

  #watchScroll(): void {
    const source = scrollSource(this);
    if (source !== this.#source) {
      this.#source?.removeEventListener("scroll", this.#markSection);
      this.#source = source;
      this.#jumpedAt = undefined;
      source.addEventListener("scroll", this.#markSection, { passive: true });
    }
    this.#markSection();
  }

  #heading(link: HTMLAnchorElement) {
    return this.shadowRoot!.getElementById(link.hash.slice(1))!;
  }

  #markSection = (): void => {
    if (this.detail) return;
    const strip = this.renderRoot.querySelector("nav");
    if (!strip) return;
    const links = Array.from(strip.querySelectorAll("a"));
    const scroller = this.#scroller();
    if (this.#jumpedAt !== undefined && this.#jumpedAt === scroller?.scrollTop) return;
    this.#jumpedAt = undefined;
    const edge = strip.getBoundingClientRect().top + stripDepth(strip) + 1;
    const end = scroller ? scroller.scrollHeight - scroller.clientHeight : 0;
    let current = links[0]!;
    if (scroller && end > 1 && scroller.scrollTop >= end - 1) current = links.at(-1)!;
    else {
      for (const link of links) {
        if (this.#heading(link).getBoundingClientRect().top > edge) break;
        current = link;
      }
    }
    this.#selectLink(strip, current);
  };

  #selectLink(strip: HTMLElement, current: HTMLAnchorElement): void {
    const previous = strip.querySelector("[aria-current]");
    if (previous === current) return;
    previous?.removeAttribute("aria-current");
    current.setAttribute("aria-current", "location");
    const stripLeft = strip.getBoundingClientRect().left;
    const { left, right } = current.getBoundingClientRect();
    const stripRight = stripLeft + strip.clientWidth;
    strip.scrollLeft += left < stripLeft ? left - stripLeft : Math.max(0, right - stripRight);
  }

  #scroller() {
    return this.#source instanceof Document ? this.#source.scrollingElement : this.#source;
  }
  #jump(event: MouseEvent): void {
    event.preventDefault();
    const link = event.currentTarget as HTMLAnchorElement;
    const heading = this.#heading(link);
    const strip = link.parentElement!;
    const scroller = this.#scroller();
    jumpToMenuHeading(heading, scroller, stripDepth(strip));
    // Keep the chosen link when a jump clamps at the end.
    this.#jumpedAt = scroller?.scrollTop;
    this.#selectLink(strip, link);
  }

  #syncLocation = (): void => {
    if (this.inert && this.edit && !history.state?.customerMenuEdit)
      history.pushState({ customerMenuEdit: true }, "");
    if (this.sendingCollection || this.inert) return;
    const path = location.pathname + (this.publicMenuPath?.includes("#") ? location.hash : "");
    const prefix = `${this.publicMenuPath}/dish/`;
    const basket = history.state?.customerMenuBasket;
    if (path.startsWith(prefix) && this.menu) {
      const dishId = path.slice(prefix.length);
      const dish = findGuestDish(this.menu.members, (item) => item.dishId === dishId);
      if (dish) {
        const opener = this.#dishOpener;
        void this.#showDetail(dish, opener?.getAttribute("href") === path ? opener : undefined);
        return;
      }
      history.replaceState(null, "", this.publicMenuPath);
      void this.#closeDetail();
    } else if (basket && this.menu && this.detail?.button?.matches(".edit-dish")) {
      if (this.#basket?.isEmpty()) return history.back();
      const { text } = guestMenuWords(this.menu.language, this.defaultLanguage);
      void this.#showDetail({ kind: "basket", name: text.yourOrder! });
    } else if (this.detail) void this.#closeDetail(this.detail);
  };

  #openDetail(member: DetailMember, event: MouseEvent, path: string | undefined): void {
    const button = event.currentTarget as HTMLElement;
    if (path) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      event.preventDefault();
      history.pushState({ customerMenuDish: path }, "", path);
      this.#dishOpener = button;
    } else if (this.publicMenuPath && this.edit) {
      history.pushState({ customerMenuEdit: true }, "");
    } else if (this.publicMenuPath && (member.kind !== "product" || this.#basket?.returnRow)) {
      // No address of its own: the box and Cloud's gateway serve only menu and dish pages.
      history.pushState(
        member.kind === "basket" ? { customerMenuBasket: true } : { customerMenuSetMenu: true },
        "",
      );
    }
    if (member.kind === "basket" && this.table) this.#basket?.cancelCheck();
    void this.#showDetail(member, button, event.detail === 0);
  }

  async #showDetail(
    member: DetailMember,
    button?: HTMLElement,
    focusVisible = false,
  ): Promise<void> {
    const scroller = this.#scroller();
    const detail = {
      member,
      button,
      top: scroller?.scrollTop ?? 0,
      left: scroller?.scrollLeft ?? 0,
    };
    this.detail = detail;
    this.onDishChange?.(member.kind === "product" ? member.dishId : undefined);
    if (this.publicMenuPath) this.ownerDocument.title = member.name;
    await this.updateComplete;
    if (this.detail !== detail || !this.isConnected) return;
    if (member.kind === "basket" && this.#basket?.focusRow(this.renderRoot)) return;
    const heading = this.renderRoot.querySelector<HTMLElement>(".detail .menu-title")!;
    const content = this.#scroller();
    if (content) {
      const edge = this.#source instanceof Document ? 0 : content.getBoundingClientRect().top;
      content.scrollTop += heading.parentElement!.getBoundingClientRect().top - edge;
      content.scrollLeft = 0;
    }
    // A pointer click on the already-focused button can leave its keyboard focus ring visible.
    const question =
      this.seatingRefused && this.renderRoot.querySelector<HTMLElement>(".bill-question");
    (question || heading).focus({ preventScroll: true, focusVisible });
  }

  #returnToMenu(detail: OpenDetail): void {
    if (!this.publicMenuPath && this.#basket?.returnRow) return this.showBasket();
    if (this.edit && history.state?.customerMenuEdit) return history.back();
    if (
      this.publicMenuPath &&
      (history.state?.customerMenuSetMenu || history.state?.customerMenuBasket)
    )
      return history.back();
    if (this.publicMenuPath && detail.member.kind === "product" && detail.member.dishId) {
      if (history.state?.customerMenuDish === this.#dishPath(detail.member)) return history.back();
      history.replaceState(null, "", this.publicMenuPath);
    }
    void this.#closeDetail(detail);
  }

  async #closeDetail(detail?: OpenDetail): Promise<void> {
    if (!this.progress?.locked) this.progress = undefined;
    this.edit = undefined;
    this.detail = undefined;
    this.onDishChange?.();
    if (this.publicMenuPath && this.menu) this.ownerDocument.title = this.menu.name;
    await this.updateComplete;
    if (this.detail || !this.isConnected) return;
    if (this.showOrder && detail?.member.kind === "basket")
      return guest.focusOrder(this.renderRoot);
    const button = detail?.button;
    if (!detail || !button?.getClientRects().length) {
      this.#scroller()?.scrollTo(0, 0);
      this.renderRoot
        .querySelector<HTMLElement>("header .menu-title")
        ?.focus({ preventScroll: true });
      return;
    }
    this.#scroller()?.scrollTo(detail.left, detail.top);
    const box = button.getBoundingClientRect();
    const hit = this.shadowRoot!.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    if (!button.contains(hit)) button.scrollIntoView({ block: "center", inline: "nearest" });
    button.focus({ preventScroll: true });
  }

  #dishPath(member?: MenuEntry): string | undefined {
    return this.publicMenuPath && member?.kind === "product" && member.dishId
      ? `${this.publicMenuPath}/dish/${member.dishId}`
      : undefined;
  }

  #reportLink({ language, text }: Words, member?: MenuEntry) {
    const path = this.#dishPath(member) ?? this.publicMenuPath;
    if (!this.cloudOrigin || !path) return nothing;
    // `_top`: Cloud refuses to be framed, and a venue can embed this menu in its own website.
    return html`<a
      class="report-link"
      lang=${language}
      href=${reportContentUrl(this.cloudOrigin, location.origin + path, language)}
      target="_top"
      >${text.reportContent}</a
    >`;
  }

  #entryName(member: MenuEntry, context?: { words: Words; declarationsId: string }) {
    const hasDeclarations =
      member.kind === "product" &&
      context &&
      (member.dietary.length || Object.keys(member.allergens ?? {}).length);
    const finalWord = hasDeclarations ? member.name.match(/\S+$/) : null;
    const path = this.#dishPath(member);
    const tag = path ? literal`a` : literal`button`;
    return staticHtml`<${tag}
      class="entry-name"
      href=${path ?? nothing}
      type=${path ? nothing : "button"}
      aria-label=${finalWord ? member.name : nothing}
      aria-describedby=${finalWord && context ? context.declarationsId : nothing}
      @click=${(event: MouseEvent) => this.#openDetail(member, event, path)}
    >
      ${
        finalWord && member.kind === "product" && context
          ? html`${member.name.slice(0, finalWord.index)}<span class="entry-tail"
                >${finalWord[0]}
                ${declarations(member, context.words, context.declarationsId)}</span
              >`
          : member.name
      }
    </${tag}>`;
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>) {
    if (changed.get("withdrawAction") && !this.withdrawAction) this.#basket = undefined;
    if (this.seatingRefused && orderBill(this.table, this.orderPass) && this.table?.bills.length)
      this.seatingRefused = false;
    if (!this.detail || !this.#basket) return;
    const { member } = this.detail;
    const changedMenu = this.#basket.edition !== this.menu?.ordering?.edition;
    if (changedMenu && this.#basket.returnRow && member.kind !== "basket")
      return this.#returnToMenu(this.detail);
    if (!this.place || !this.menu?.ordering || (!this.menuChanged && changedMenu)) {
      if (member.kind === "set_menu" || member.kind === "basket") this.#returnToMenu(this.detail);
    } else if (changedMenu && member.kind !== "basket") {
      const current = this.#basket.currentMember(this.menu, member);
      if (current) this.detail = { ...this.detail, member: current };
      else this.#returnToMenu(this.detail);
    }
  }

  protected override updated(changed: Map<PropertyKey, unknown>): void {
    if (guest.showNoticeAtTop(this, changed)) this.#scroller()?.scrollTo(0, 0);
    const root = this.renderRoot.querySelector<HTMLElement>("article");
    if (root && !root.hasAttribute("data-wt-theme-root")) applyTokens(root);
    if (root?.querySelector(".detail wt-price-input, .detail > wt-input, .bill-sheet wt-input"))
      this.#stopKeyboard ??= watchKeyboardInsets(window, root);
    else if (this.#stopKeyboard) {
      this.#stopKeyboard();
      this.#stopKeyboard = undefined;
      root?.style.removeProperty("--wt-keyboard-inset");
      root?.style.removeProperty("--wt-keyboard-top");
    }
    this.#jumpedAt = undefined;
    this.#watchScroll();
  }

  #filterDialog({ language, text }: Words) {
    return html`<wt-dialog
      .open=${this.filtersOpen}
      heading=${text.filters!}
      lang=${language}
      @wt-close=${() => {
        this.filtersOpen = false;
      }}
    >
      <div class="filter-fields">
        <wt-combobox
          name="exclude-allergens"
          label=${text.excludeAllergens!}
          multiple
          stable-width
          search="never"
          .values=${this.excluded}
          .options=${ALLERGEN_CODES.map((value) => ({ value, label: text[value]! }))}
          @wt-change=${(event: CustomEvent<{ values: string[] }>) => {
            event.stopPropagation();
            this.excluded = event.detail.values;
          }}
        ></wt-combobox>
        <wt-combobox
          name="diet"
          label=${text.chooseDiet!}
          search="never"
          show-empty-option
          .value=${this.diet}
          .options=${[
            { value: "", label: text.anyDiet! },
            ...DIETARY_LABELS.map((value) => ({ value, label: text[value]! })),
          ]}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.diet = event.detail.value;
          }}
        ></wt-combobox>
      </div>
      <div slot="footer" class="filter-actions">
        <wt-button
          variant="secondary"
          ?disabled=${!this.excluded.length && !this.diet}
          @click=${() => {
            this.excluded = [];
            this.diet = "";
          }}
          >${text.clearFilters}</wt-button
        >
        <wt-button
          variant="primary"
          @click=${() => {
            this.filtersOpen = false;
          }}
          >${text.closeFilters}</wt-button
        >
      </div>
    </wt-dialog>`;
  }

  #photo(reference: string | null, use: "list" | "detail") {
    if (this.photos !== "none" && reference && MEDIA_FILENAME.test(reference))
      return this.photoSource?.(reference, use);
    return undefined;
  }

  protected override render() {
    const { menu, detail, menuChanged, waitingOrder } = this;
    if (!menu) return nothing;
    if (this.querySelector(".collection-status")) return placeCard.statusPage(this);
    const table = detail && this.table ? { ...this.table, call: undefined } : this.table;
    const titleTag = this.standalone ? literal`h1` : literal`h2`;
    const subtitleTag = this.standalone ? literal`h2` : literal`h3`;
    const words = guestMenuWords(menu.language, this.defaultLanguage);
    const edition = this.place ? menu.ordering?.edition : undefined;
    if (edition !== this.#basket?.edition) {
      if (edition !== undefined && this.#basket && menuChanged && !waitingOrder)
        this.#basket.changeEdition(edition, menu);
      else {
        this.#basket?.cancelCheck();
        const refresh = basketRefresh(this, () => {
          if (this.detail?.member.kind === "basket") this.#returnToMenu(this.detail);
        });
        this.#basket =
          edition === undefined
            ? undefined
            : new GuestBasket(edition, refresh, menu, this.standalone, this.collectionKeys);
      }
    }
    const closed = this.orderState === "closed" || guest.tableClosed(this.table);
    const available = !this.withdrawAction && !closed && this.orderState === "open";
    const timing = placeCard.collectionLabel(this, words);
    const choice = available ? orderBill(table, this.orderPass) : undefined;
    const target = this.orderRefusal === "orderRejected" && choice?.newBill ? undefined : choice;
    const order = this.#basket?.view(
      (event) =>
        this.#openDetail({ kind: "basket", name: words.text.yourOrder! }, event, undefined),
      (dish, event) => this.#openDetail(dish, event, undefined),
      menu,
      words,
      !available,
      table && !target ? undefined : this.orderPass,
      this.lostTime ? undefined : this.collectionAt,
      timing,
      this.isConnected && !this.edit ? target : undefined,
      this.table,
      this.orderRefusal,
    );
    const basket = available ? order : undefined;
    const hasQuery = this.query.trim() !== "";
    const refusal = order ? order.refusal : this.orderRefusal && words.text[this.orderRefusal];
    const message = (value: string) =>
      html`<wt-notice duration="0" lang=${words.language}>${value}</wt-notice>`;
    const changed = menuChanged ? message(words.text.menuChanged!) : nothing;
    const notice = [
      refusal && !(detail?.member.kind === "basket" && order?.hasFoot)
        ? formMessage(refusal)
        : changed,
      order?.lost.map((name) => message(`${name} · ${words.text.unavailableOne}`)),
    ];
    const place = order
      ? placeCard.orderPlace(
          this,
          words,
          timing,
          detail?.member.kind === "basket" && available ? guest.orderTable(table) : table,
        )
      : nothing;
    const { entries: visible, dishes } = filterCustomerMenu(
      menu.members,
      this.query,
      this.diet,
      this.excluded,
    );
    const sections = visible.filter(({ member }) => member.kind === "section");
    const filtered = this.excluded.length > 0 || this.diet !== "";
    const noResults = (filtered && dishes === 0) || (!filtered && hasQuery && visible.length === 0);
    const emptyMessage = !filtered
      ? words.text.noDishes
      : hasQuery
        ? words.text.noDishesSearchAndFilters
        : words.text.noFilteredDishes;
    const money = (value: string) => formatMoney(value, menu.language);
    let firstPhoto = true;
    let dishIndex = 0;
    const members = (items: PageMember[], level: number): TemplateResult =>
      html` <div class="members">
        ${items === visible && !hasQuery && !filtered ? basket?.again : nothing}
        ${items.map(({ member, sectionId }) => {
          switch (member.kind) {
            case "section":
              return html`<section>
                <div
                  class="section-title"
                  role="heading"
                  aria-level=${Math.min(6, level)}
                  id=${sectionId ?? nothing}
                  tabindex=${sectionId ? "-1" : nothing}
                >
                  ${member.name}
                </div>
                ${members(
                  member.members.map((child) => ({ member: child })),
                  level + 1,
                )}
              </section>`;
            case "set_menu":
              return html`<div class="set-menu">
                <div>
                  ${this.#entryName(member)}
                  ${filtered ? html`<p class="description" lang=${words.language}>${words.text.askAboutSetMenu}</p>` : nothing}
                  ${
                    member.lines.length
                      ? html`<p class="description">
                          ${member.lines.map((line) => courseLabel(line, menu.language)).join(", ")}
                        </p>`
                      : nothing
                  }
                  ${member.setMenuId && basket && !basket.canChoose(member, []) ? html`<strong class="choice-caution" lang=${words.language}>${words.text.soldOut}</strong>` : nothing}
                </div>
                <strong class="set-price">${money(member.price)}</strong>
                ${
                  basket?.canChoose(member, this.excluded)
                    ? html`<wt-button
                        class="add-dish"
                        shape="round"
                        icon="menu-add"
                        variant="secondary"
                        aria-label=${words.text.addDish!.replace("{dish}", member.name)}
                        @click=${(event: MouseEvent) => this.#openDetail(member, event, undefined)}
                      ></wt-button>`
                    : nothing
                }
              </div>`;
            case "product": {
              const image = this.#photo(member.image, "list");
              const eager = firstPhoto && image !== undefined;
              if (image !== undefined) firstPhoto = false;
              const soldOut = basket?.soldOut(member);
              const control = soldOut ? nothing : basket?.control(member);
              const onPhoto = image !== undefined && !basket?.editing(member);
              return html`<div class="dish" ?data-sold-out=${soldOut}>
                <div>
                  <div class="dish-heading">
                    <div class="dish-name">
                      ${this.#entryName(member, { words, declarationsId: `dish-declarations-${dishIndex++}` })}
                    </div>
                    ${member.description ? html`<p class="description">${member.description}</p>` : nothing}
                    ${hasCautionedChoice(member, this.excluded) ? html`<p class="description" lang=${words.language}>${words.text.checkChoices}</p>` : nothing}
                    <p class="price">${dishPrice(member, menu.language)}</p>
                    ${dishWarning(words, soldOut, basket && member.counted === false && !member.measure)}
                  </div>
                  ${onPhoto ? nothing : control}
                </div>
                ${
                  image === undefined
                    ? nothing
                    : html`<span class="dish-photo"
                        ><img
                          src=${image}
                          @error=${this.standalone ? retryPhoto : nothing}
                          alt=""
                          loading=${eager ? nothing : "lazy"}
                          fetchpriority=${eager ? "high" : nothing}
                        />${onPhoto ? control : nothing}</span
                      >`
                }
              </div>`;
            }
          }
        })}
      </div>`;
    const fromOrder = detail?.member.kind !== "basket" && this.#basket?.returnRow;
    const editor = fromOrder ? order : basket;
    const back = this.edit ? words.text.ourOrder : fromOrder ? words.text.yourOrder : undefined;
    const choices = editor?.detail(
      detail?.member.kind === "product" ? detail.member : undefined,
      this.excluded,
      () => this.#returnToMenu(detail!),
      this.edit,
    );
    const setChoices = editor?.setDetail(
      detail?.member.kind === "set_menu" ? detail.member : undefined,
      this.excluded,
      () => this.#returnToMenu(detail!),
    );
    const photo = detail?.member.kind === "product" ? detail.member.image : null;
    const detailSoldOut = detail?.member.kind === "product" && basket?.soldOut(detail.member);
    const detailImage = this.#photo(photo, "detail");
    const logoImage = this.appearance?.logoImage;
    const logo =
      logoImage && MEDIA_FILENAME.test(logoImage)
        ? this.photoSource?.(logoImage, "logo")
        : undefined;
    const venue = logo
      ? html`<img class="menu-logo" src=${logo} alt=${menu.name} fetchpriority="high" />`
      : menu.name;
    const bill = this.table?.bill;
    const waiting = this.withdrawAction && waitingOrder;
    const change =
      bill && basket && this.sendDish
        ? basket.changeButton((dish, event, line) => {
            this.progress = undefined;
            this.edit = { ...line, billId: bill.billId, send: this.sendDish! };
            this.#openDetail(dish, event, undefined);
          }, this.progress)
        : undefined;
    const search = html`<search lang=${words.language}>
      <wt-input
        name="dish-search"
        .value=${this.query}
        type="search"
        variant="outlined"
        clear-label=${words.text.clearSearch!}
        hide-label
        label=${words.text.searchDishes!}
        placeholder=${words.text.searchDishes!}
        autocapitalize="none"
        autocorrect="off"
        spellcheck="false"
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          this.query = event.detail.value;
        }}
      ></wt-input>
      <wt-button
        class="filter-button"
        variant=${filtered ? "primary" : "secondary"}
        aria-haspopup="dialog"
        aria-expanded=${String(this.filtersOpen)}
        @click=${() => {
          this.filtersOpen = true;
        }}
        >${words.text.filters}</wt-button
      >
    </search>`;
    const list = html`${
        sections.length
          ? html`<nav
              ?data-ordering=${basket !== undefined}
              lang=${words.language}
              aria-label=${words.text.menuSections!}
            >
              ${sections.map(
                ({ member, sectionId }) =>
                  html`<a href=${`#${sectionId}`} lang=${menu.language} @click=${this.#jump}
                    >${member.name}</a
                  >`,
              )}
            </nav>`
          : nothing
      }
      <div role="status" lang=${words.language} class=${noResults ? "no-results" : nothing}>
        ${noResults ? emptyMessage : nothing}
      </div>
      ${members(visible, this.standalone ? 2 : 3)} ${legend(subtitleTag, words)}
      ${this.#reportLink(words)} ${this.#filterDialog(words)}`;
    const allergenNotice = html`<p class="description allergen-notice" lang=${words.language}>
      ${words.text.askAboutAllergens}
    </p>`;
    return html`<article
      lang=${menu.language}
      data-theme=${this.appearance?.scheme ?? "light"}
      ?data-uppercase-names=${this.appearance?.uppercaseNames === true}
      ?data-dish-lines=${this.appearance?.dishLines === true}
      style=${styleMap(this.appearance?.tokens ?? {})}
    >
      ${
        detail
          ? html`<div class="detail" data-detail ?data-sold-out=${detailSoldOut}>
              <div class="detail-lead">
                <div class="detail-controls">
                  <wt-button
                    class="back"
                    ?disabled=${this.sendingCollection}
                    variant=${detailImage ? "secondary" : "ghost"}
                    icon="chevron-left"
                    lang=${words.language}
                    aria-label=${back ?? words.text.backToMenu!}
                    @click=${() => this.#returnToMenu(detail)}
                    >${back ?? words.text.menu}</wt-button
                  >
                  ${
                    detail.member.kind === "product" && detail.member.dishId
                      ? html`<slot name="header-actions"></slot>`
                      : nothing
                  }
                </div>
                ${detailImage ? html`<img @error=${this.standalone ? retryPhoto : nothing} src=${detailImage} alt="" />` : nothing}
              </div>
              ${staticHtml`<${titleTag} class="menu-title" tabindex="-1">${detail.member.name}</${titleTag}>`}
              ${detail.member.kind === "basket" ? html`${place}${notice}${order?.order}${placeCard.timeFoot(this, words)}` : html`${this.orderState === "closed" ? place : nothing}${notice[0]}${detailContent(subtitleTag, detail.member, words, menu.language, this.excluded, filtered, choices, dishWarning(words, detailSoldOut, basket && detail.member.kind === "product" && detail.member.counted === false && !detail.member.measure), setChoices)}${allergenNotice}${this.#reportLink(words, detail.member)}`}
              ${choices?.foot ?? setChoices?.foot}${choices?.warning}
            </div>`
          : nothing
      }
      <div ?hidden=${detail !== undefined || this.checkout?.active}>
        <header>
          <div class="title-row">
            ${staticHtml`<${titleTag} class="menu-title" tabindex=${this.publicMenuPath ? "-1" : nothing}>${
              venue
            }</${titleTag}>`}
            ${detail || this.checkout?.paid ? nothing : html`<slot name="header-actions"></slot>`}
          </div>
          ${place}${detail ? nothing : notice} ${bill || waiting ? nothing : search}
        </header>
        ${bill || waiting ? placeCard.tableOrders(this, words, money, html`${search}${list}`, change) : list}
        <div class="table-foot">
          ${waiting || this.table?.ordering.state === "declined" ? nothing : order?.bar}${guest.callBar(this.table, words, this.checkout, this.withdrawAction)}
          ${detail ? nothing : this.progress?.notice(words.text, () => (this.progress = undefined), money)}
        </div>
      </div>
      ${this.checkout?.view(words, venue, this.table?.table.name, this.orderOutcome, menu.language)}
      ${guest.callStatus(this.table, words)} ${placeCard.collectionSheet(this, words)}
      ${billSheet(this, words)}
    </article>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "customer-menu-page": CustomerMenuPage;
  }
}
