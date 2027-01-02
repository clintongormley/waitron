import type { ProductVariantAddress } from "../screens/product-variant-address.js";
import { html, nothing, type LitElement, type ReactiveController } from "lit";
import type { ContentLanguages } from "@waitron/shared";
import type { WtModal } from "@waitron/ui";
import type {
  CategoryInput,
  CategorySummary,
  ProductSaveBody,
  Unit,
  UnitInput,
} from "../api/catalog-api.js";
import type { Course } from "../api/kitchen-api.js";
import type { MenuSettingsAnswer } from "../api/menu-api.js";
import type {
  DashboardApi,
  ExtraList,
  ExtraListInput,
  OptionList,
  OptionListInput,
  OptionListSaveBody,
  Product,
  ProductEditorInput,
  ProductEditorValue,
} from "../api/client.js";
import { allergenRefusalText, codeMessage, codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { ProductChildCreate, type ProductChildKind } from "../state/product-child-create.js";
import { categoryRefusalErrors } from "./category-form.js";
import { refusalText } from "./delete-refusal.js";
import { productEditorField, type ProductEditor } from "./product-editor.js";
import { modifierKey, type ProductEditorDraft } from "./product-editor-model.js";
import type { CourseList } from "./course-list.js";
import { unitRefusalErrors, type UnitFormErrors } from "./unit-form.js";
import type { LiveDeclarationQuestion } from "./live-declarations-dialog.js";
import "./live-declarations-dialog.js";
import "./product-editor.js";
import "./course-list.js";
import "./category-create-form.js";
import "./extra-list-form.js";
import "./option-list-form.js";
import "./unit-form.js";

type EditorQuestion = LiveDeclarationQuestion & { fromVariant?: boolean };

export interface ProductEditorChoices {
  contentLanguages: ContentLanguages | null;
  menuSettings: MenuSettingsAnswer | null;
  products: Product[];
  categories: CategorySummary[];
  units: Unit[];
  courses: Course[];
  extraLists: ExtraList[];
  optionLists: OptionList[];
}

export type Choice = Exclude<ProductChildKind, "categories">;
export type ProductLookups = Pick<
  ProductEditorChoices,
  "units" | "courses" | "extraLists" | "optionLists"
>;

export async function readProductChoice(
  api: DashboardApi,
  kind: Choice,
): Promise<Partial<ProductLookups>> {
  if (kind === "unit") return { units: await api.listUnits() };
  if (kind === "extras") return { extraLists: await api.listExtraLists() };
  if (kind === "options") return { optionLists: await api.listOptionLists() };
  return { courses: await api.listCourses() };
}

export async function readProductChoices(
  api: DashboardApi,
  canReadCourses = true,
): Promise<ProductLookups> {
  const [units, courses, extraLists, optionLists] = await Promise.all([
    api.listUnits(),
    canReadCourses ? api.listCourses() : [],
    api.listExtraLists(),
    api.listOptionLists(),
  ]);
  return { units, courses, extraLists, optionLists };
}

interface Effects {
  api(): DashboardApi;
  reloadProducts?(): Promise<void>;
  variantAddress?(): ProductVariantAddress | undefined;
  variantLink?: ProductEditor["variantLink"];
  choices(): ProductEditorChoices;
  draftParent?(): object | undefined;
  canReadCourses?(): boolean;
  /** Whether the person holds `report.export`. */
  canExport?(): boolean;
  clearError(): void;
  readError(error: unknown, retry?: () => Promise<void>): void;
  unavailableFromAddress?(code: string): void;
  opened?(id: string, field: string): void;
  closed?(alreadyClosed: boolean): void;
  afterClose?(): void;
  saved(product: ProductEditorValue, created: boolean, current: () => boolean): Promise<void>;
  lateRefused?(product: ProductEditorValue | null, error: unknown): void;
  changeChoices(kind: Choice, current: () => boolean): Promise<void>;
}

/** The screen owns the address and its lookups; the editor owns the window and its related forms. */
export class ProductEditorDialog implements ReactiveController {
  open = false;
  value: ProductEditorValue | null = null;
  busy = false;
  reading = false;
  #initialField = "";
  #newName = "";
  #newCategoryId: string | null = null;
  #categorySeed = "";
  #categoryParent: string | null = null;
  #submittedCategoryParent: string | null = null;
  readonly #savedCategories = new Map<string, CategorySummary>();
  #editingList: { kind: "extras" | "options"; value: ExtraList | OptionList } | null = null;
  #fieldErrors: Record<string, string> = {};
  #editorGeneration = 0;
  #childRefusals: { error: unknown; errors: ChildRefusals } | null = null;
  #addedCourse: string | null = null;
  #closingCourses: number | null = null;
  #menus: LiveDeclarationQuestion["menus"] = [];
  #refreshing = false;
  #refreshError = "";
  #pendingDeclarations: EditorQuestion | null = null;
  #declarationQuestion: EditorQuestion | null = null;
  readonly #child: ProductChildCreate;

  constructor(
    private readonly host: LitElement,
    private readonly effects: Effects,
  ) {
    host.addController(this);
    this.#child = new ProductChildCreate(host, {
      accept: (kind, value) => {
        const edited = this.#editingList !== null;
        this.#editingList = null;
        if (edited) return;
        this.#editor()?.selectRelated(kind, value.id);
      },
      refresh: (kind) => this.#refreshRelated(kind),
      loadError: effects.readError,
      focus: (kind) => void this.#returnChildFocus(kind),
    });
  }

  get #api(): DashboardApi {
    return this.effects.api();
  }

  get background(): DashboardApi {
    const api = this.#api;
    return api.background ?? api;
  }

  async refreshChoice(kind: Choice, current: () => boolean, lists: ProductLookups) {
    const update = await readProductChoice(this.background, kind);
    if (!current()) return;
    Object.assign(lists, update);
    this.host.requestUpdate();
  }

  get active(): boolean {
    return (
      this.reading ||
      this.open ||
      this.busy ||
      this.#pendingDeclarations !== null ||
      this.#declarationQuestion !== null
    );
  }

  hostDisconnected(): void {
    this.close();
  }

  close(): void {
    this.#editorGeneration++;
    this.#menus = [];
    this.#refreshing = false;
    this.#pendingDeclarations = null;
    this.#declarationQuestion = null;
    this.#child.reset();
    this.#editingList = null;
    this.#refreshError = "";
    this.#fieldErrors = {};
    this.#addedCourse = null;
    this.#newCategoryId = null;
    this.#savedCategories.clear();
    this.#initialField = "";
    this.value = null;
    this.open = false;
    this.busy = false;
    this.reading = false;
  }

  openNew(categoryId: string | null, name = ""): void {
    this.close();
    this.#newName = name;
    this.effects.clearError();
    this.#newCategoryId = this.effects.choices().categories.some(({ id }) => id === categoryId)
      ? categoryId
      : null;
    this.open = true;
  }

  async openExisting(
    productId: string,
    initialField = "",
    options: {
      prepare?: (current: () => boolean) => Promise<void>;
      fromAddress?: boolean;
      retry?: boolean;
    } = {},
  ): Promise<void> {
    if (!knowsEditorProduct(this.effects.choices().products, productId)) {
      if (options.retry) {
        this.effects.clearError();
        if (options.fromAddress) this.effects.unavailableFromAddress?.("product.not_found");
        else this.effects.readError({ code: "product.not_found" });
      }
      return;
    }
    this.close();
    this.#initialField = initialField === "image" ? "image" : "";
    if (!options.retry) this.effects.clearError();
    const generation = this.#editorGeneration;
    const current = () => generation === this.#editorGeneration;
    this.reading = true;
    try {
      const [{ declarationMenus, ...value }] = await Promise.all([
        this.background.getProductEditor(productId),
        options.prepare?.(current),
      ]);
      if (!current()) return;
      if (options.retry) this.effects.clearError();
      if (!value.active) {
        if (options.fromAddress) this.effects.unavailableFromAddress?.("product.deleted");
        return;
      }
      this.#menus = declarationMenus ?? [];
      this.value = value;
      this.open = true;
      if (!options.fromAddress) this.effects.opened?.(productId, this.#initialField);
    } catch (error) {
      if (!current()) return;
      const code = codeOf(error);
      const status = (error as { status?: number } | null)?.status;
      if (
        code === "product.not_found" ||
        code === "authorization.not_permitted" ||
        status === 403
      ) {
        this.effects.clearError();
        if (options.fromAddress) this.effects.unavailableFromAddress?.(code);
        else this.effects.readError(error);
      } else
        this.effects.readError(error, () =>
          this.openExisting(productId, initialField, { ...options, retry: true }),
        );
    } finally {
      if (current()) {
        this.reading = false;
        this.host.requestUpdate();
      }
    }
  }

  async #save(
    event: CustomEvent<{ value: ProductEditorDraft; body: ProductSaveBody }>,
  ): Promise<void> {
    event.stopPropagation();
    if (this.busy || !this.open) return;
    this.busy = true;
    this.effects.clearError();
    this.#refreshError = "";
    this.#fieldErrors = {};
    this.host.requestUpdate();
    const editing = this.value;
    let generation = this.#editorGeneration;
    let saved: ProductEditorValue;
    let question: EditorQuestion | null = null;
    try {
      if (editing === null) saved = await this.#api.createProductEditor(event.detail.body);
      else {
        const updated = await this.#api.updateProductEditor(editing.id, event.detail.body);
        saved = updated;
        if (updated.declarationMenus?.length)
          question = {
            id: updated.id,
            menus: updated.declarationMenus,
            fromVariant: editing.parentId !== null,
          };
      }
    } catch (error) {
      if (generation === this.#editorGeneration) {
        this.#fieldErrors = this.#rejectedField(error, event.detail.value);
        const rate = (error as { params?: { rate?: unknown } }).params?.rate;
        if (
          codeOf(error) === "product.takeaway_vat_changed" &&
          Object.keys(this.#fieldErrors).length > 0 &&
          (typeof rate === "string" || rate === null)
        )
          this.#editor()?.takeRateInForce(rate);
        if (Object.keys(this.#fieldErrors).length === 0) {
          this.#fieldErrors = {
            _form: productSaveRefusalText(codeOf(error), (error as { params?: unknown }).params),
          };
        }
        this.busy = false;
        this.host.requestUpdate();
      } else if (this.host.isConnected) {
        this.effects.lateRefused?.(editing, error);
      }
      return;
    }
    if (!this.host.isConnected) return;
    if (generation === this.#editorGeneration) {
      this.#editor()?.closeSaved(event.detail.value);
      this.close();
      this.#pendingDeclarations = question;
      generation = this.#editorGeneration;
      this.busy = true;
      // Returning to the parent opens a new editor, which clears any unanswered question.
      if (!question?.fromVariant) this.effects.closed?.(false);
    }
    const current = () => generation === this.#editorGeneration;
    try {
      await this.effects.saved(saved, editing === null, current);
    } catch (error) {
      if (current()) this.effects.readError(error);
    } finally {
      if (current()) {
        this.busy = false;
        this.host.requestUpdate();
      }
    }
  }

  #cancel(event: Event): void {
    event.stopPropagation();
    const alreadyClosed = this.#editor()?.shadowRoot?.querySelector("wt-modal")?.open === false;
    this.close();
    this.effects.closed?.(alreadyClosed);
  }

  #afterClose(event: Event): void {
    if (event.composedPath()[0] !== this.#editor()?.shadowRoot?.querySelector("wt-modal")) return;
    if (this.open) return;
    if (this.#pendingDeclarations === null) this.effects.afterClose?.();
    else {
      this.#declarationQuestion = this.#pendingDeclarations;
      this.#pendingDeclarations = null;
      this.host.requestUpdate();
    }
  }

  readonly #askDeclarations = async (): Promise<void> => {
    if (!this.value || this.#refreshing || this.busy) return;
    const generation = this.#editorGeneration;
    const id = this.value.id;
    this.#refreshing = true;
    this.#refreshError = "";
    this.host.requestUpdate();
    try {
      const { declarationMenus } = await this.#api.getProductEditor(id);
      if (generation !== this.#editorGeneration) return;
      this.#menus = declarationMenus;
      if (declarationMenus.some((menu) => menu.live))
        this.#declarationQuestion = { id, menus: declarationMenus, fromEditor: true };
      else {
        this.host.requestUpdate();
        await this.host.updateComplete;
        if (generation === this.#editorGeneration) void this.#editor()?.focusField("name");
      }
    } catch (error) {
      if (generation === this.#editorGeneration) this.#refreshError = codeMessage(codeOf(error));
    } finally {
      if (generation === this.#editorGeneration) {
        this.#refreshing = false;
        this.host.requestUpdate();
      }
    }
  };

  readonly #closeDeclarations = (event: Event): void => {
    event.stopPropagation();
    const question = this.#declarationQuestion;
    this.#declarationQuestion = null;
    this.host.requestUpdate();
    if (question?.fromVariant) this.effects.closed?.(true);
    else if (!question?.fromEditor) this.effects.afterClose?.();
    else if (!this.#menus.length) void this.#editor()?.focusField("name");
  };

  readonly #correctDeclarations: DashboardApi["correctLiveDeclarations"] = async (id, queued) => {
    const question = this.#declarationQuestion;
    const result = await this.#api.correctLiveDeclarations(id, queued);
    if (question?.fromEditor && this.#declarationQuestion === question) this.#menus = [];
    return result;
  };

  #coursesWindow(): WtModal {
    return this.host.shadowRoot!.querySelector<WtModal>("[data-test=courses-dialog]")!;
  }

  #editor(): ProductEditor | null {
    return this.host.shadowRoot?.querySelector<ProductEditor>("dashboard-product-editor") ?? null;
  }
  /** Focus handed back before a nested form and its own dialog finish updating does not land: the
   * dialog may still be open. */
  async #returnChildFocus(kind: ProductChildKind): Promise<void> {
    const generation = this.#editorGeneration;
    const tag = CHILD_FORMS[kind];
    if (tag) {
      const form = this.host.shadowRoot!.querySelector<LitElement>(tag);
      await form?.updateComplete;
      await form?.shadowRoot!.querySelector<WtModal>("wt-modal")?.updateComplete;
    }
    if (generation === this.#editorGeneration) this.#editor()?.returnRelatedFocus(kind);
  }

  #rejectedField(error: unknown, submitted: ProductEditorInput): Record<string, string> {
    if (codeOf(error) === "allergen.kinds_required" || codeOf(error) === "allergen.invalid_kind")
      return { allergens: allergenRefusalText(error) };
    const params = (error as { params?: { field?: unknown; reason?: unknown } }).params ?? {};
    if (typeof params.field === "string") {
      const name = productEditorField(
        params.field,
        this.effects.choices().contentLanguages?.defaultLanguage ?? "",
      );
      if (name === null) return {};
      const code = codeOf(error);
      if (code === "product.invalid" && params.reason === "image.not_found")
        return { [name]: t("editor.photo_deleted") };
      if (code === "product.invalid" && params.reason === "list.not_found") {
        const ref = submitted.modifiers[Number(params.field.split(".")[1])];
        if (ref) return { [`modifier-${modifierKey(ref)}`]: t("editor.list_deleted") };
      }
      return {
        [name]: OWN_WORDS.has(code)
          ? productSaveRefusalText(code, params)
          : t("editor.field_rejected"),
      };
    }
    const code = codeOf(error);
    const name = MISSING_CHOICE.get(code);
    return name === undefined ? {} : { [name]: codeMessage(code) };
  }

  /** Empty while nothing has been refused: the create controller clears its error whenever a form
   * opens or is cancelled. */
  #childRefusalErrors(): ChildRefusals {
    const error = this.#child.error ?? null;
    if (this.#childRefusals?.error === error) return this.#childRefusals.errors;
    const errors: ChildRefusals = { unit: {}, lists: {}, category: {} };
    if (error !== null && this.#child.kind === "categories")
      errors.category = categoryRefusalErrors(error, this.#submittedCategoryParent);
    if (error !== null && this.#child.kind === "unit") errors.unit = unitRefusalErrors(error);
    if (error !== null && (this.#child.kind === "extras" || this.#child.kind === "options")) {
      // Keyed by the field path the server named, or `_form` when it names none.
      const params = (error as { params?: { field?: unknown } }).params ?? {};
      const field = typeof params.field === "string" ? params.field : "_form";
      errors.lists = { [field]: codeMessage(codeOf(error)) };
    }
    this.#childRefusals = { error, errors };
    return errors;
  }

  async #refreshRelated(kind: ProductChildKind): Promise<void> {
    if (kind === "categories") return;
    const generation = this.#editorGeneration;
    await this.effects.changeChoices(kind, () => generation === this.#editorGeneration);
  }

  /** Closing waits for the course list to settle, then brings the product's course in line. The
   * editor is not reseeded, so the product's unsaved edits survive. */
  async #closeCourses(): Promise<void> {
    const generation = this.#editorGeneration;
    if (this.#child.kind !== "courses" || this.#closingCourses === generation) return;
    const list = this.host.shadowRoot!.querySelector<CourseList>("dashboard-course-list")!;
    this.#closingCourses = generation;
    await list.settled();
    if (this.#closingCourses === generation) this.#closingCourses = null;
    if (generation !== this.#editorGeneration) return;
    // Unsaved work stays on screen, unless Escape has already shut the window.
    if (list.unsaved && this.#coursesWindow().open) return;
    const added = this.#addedCourse;
    this.#addedCourse = null;
    this.#child.cancel();
    try {
      await this.#refreshRelated("courses");
    } catch (error) {
      if (generation === this.#editorGeneration) this.effects.readError(error);
      return;
    }
    if (generation !== this.#editorGeneration) return;
    const editor = this.#editor()!;
    const exists = (id: string | null) =>
      this.effects.choices().courses.some((course) => course.id === id);
    if (added !== null && exists(added)) editor.selectRelated("courses", added);
    else if (!exists(editor.currentValue.courseId)) editor.clearCourse();
  }

  /** Every submission is a new refusal, even one the API answers with an identical error object. */
  #submitChild<T extends { id: string }>(
    write: () => Promise<T>,
    committed?: (value: T) => void,
  ): Promise<void> {
    this.#childRefusals = null;
    return this.#child.submit(write, committed);
  }

  #submitCategory = (event: CustomEvent<{ value: Required<CategoryInput> }>): void => {
    event.stopPropagation();
    const value = event.detail.value;
    const form = this.host.shadowRoot!.querySelector("dashboard-category-create-form")!;
    this.#submittedCategoryParent = value.parentId;
    void this.#submitChild(
      () => this.#api.createCategory(value),
      (saved) => {
        this.#savedCategories.set(saved.id, saved);
        form.closeSaved(value);
      },
    );
  };

  #submitUnit = (event: CustomEvent<{ value: UnitInput }>): void => {
    event.stopPropagation();
    const form = this.host.shadowRoot!.querySelector("dashboard-unit-form")!;
    void this.#submitChild(
      async () => {
        const value = await this.#api.createUnit(event.detail.value);
        return { id: value.id, name: value.name };
      },
      () => form.closeSaved(event.detail.value),
    );
  };

  #submitExtraList = (event: CustomEvent<{ value: ExtraListInput }>): void => {
    event.stopPropagation();
    const editing = this.#editingList?.kind === "extras" ? this.#editingList.value : null;
    const form = event.currentTarget as HTMLElementTagNameMap["dashboard-extra-list-form"];
    void this.#submitChild(
      async () =>
        editing
          ? await this.#api.updateExtraList(editing.id, event.detail.value)
          : await this.#api.createExtraList(event.detail.value),
      () => form.closeSaved(event.detail.value),
    );
  };

  #submitOptionList = (
    event: CustomEvent<{ value: OptionListInput; body: OptionListSaveBody }>,
  ): void => {
    event.stopPropagation();
    const editing = this.#editingList?.kind === "options" ? this.#editingList.value : null;
    const form = event.currentTarget as HTMLElementTagNameMap["dashboard-option-list-form"];
    void this.#submitChild(
      async () =>
        editing
          ? await this.#api.updateOptionList(editing.id, event.detail.body)
          : await this.#api.createOptionList(event.detail.value),
      () => form.closeSaved(event.detail.value),
    );
  };

  #editRelated = (event: CustomEvent<{ kind: ProductChildKind; id: string }>): void => {
    event.stopPropagation();
    const { kind, id } = event.detail;
    if (kind !== "extras" && kind !== "options") return;
    const lists: (ExtraList | OptionList)[] =
      kind === "extras" ? this.effects.choices().extraLists : this.effects.choices().optionLists;
    const value = lists.find((entry) => entry.id === id);
    if (!value) return;
    this.#editingList = { kind, value };
    this.#child.open(kind);
  };

  /**
   * Honoured only while a form of that KIND is the open one. A form that does not check its own
   * `open` sends a SECOND `wt-cancel` a task later (the closed `<dialog>`'s native `close`, which
   * `wt-dialog.ts` turns into `wt-close`), and by then a different form can be open. The same kind
   * reopened inside that task needs no check: `wt-dialog.ts` drops the late report for a dialog
   * that is open again.
   */
  #cancelChild(event: Event, kind: ProductChildKind): void {
    event.stopPropagation();
    if (this.#child.kind !== kind) return;
    this.#editingList = null;
    this.#child.cancel();
  }

  render(
    choices: ProductEditorChoices,
    busy = this.busy,
    readWarning: ReturnType<typeof html> | typeof nothing = nothing,
  ) {
    const locales = choices.contentLanguages?.languages ?? [];
    const variantAddress = this.effects.variantAddress?.();
    const refusals = this.#childRefusalErrors();
    const saved = this.#savedCategories;
    for (const { id } of saved.size ? choices.categories : []) saved.delete(id);
    const categories = saved.size ? [...choices.categories, ...saved.values()] : choices.categories;
    return html`
      <dashboard-product-editor
        @wt-close=${(event: Event) => this.#afterClose(event)}
        .open=${this.open}
        .draftParent=${this.effects.draftParent?.()}
        .canReadCourses=${this.effects.canReadCourses?.() ?? true}
        .busy=${busy}
        .childOpen=${this.#child.kind !== null || this.#refreshing}
        .declarations=${{ menus: this.#menus, error: this.#refreshError, refreshing: this.#refreshing, update: this.#askDeclarations }}
        .locales=${locales}
        .value=${this.value}
        .initialField=${this.#initialField}
        .variantAddress=${variantAddress}
        .variantLink=${this.effects.variantLink}
        .variantId=${variantAddress?.read(this.value?.id ?? null) ?? null}
        .takeawayVat=${choices.menuSettings?.takeawayVat ?? false}
        .vatRates=${choices.menuSettings?.vatRates ?? []}
        .defaultTakeawayVatRate=${choices.menuSettings?.defaultTakeawayVatRate ?? ""}
        .dineInVatRate=${choices.menuSettings?.dineInVatRate ?? ""}
        .takeawayVatToday=${choices.menuSettings?.takeawayVatToday ?? null}
        .defaultColor=${choices.menuSettings?.defaultColor ?? null}
        .newName=${this.#newName}
        .newCategoryId=${this.#newCategoryId}
        .readWarning=${readWarning}
        .fieldErrors=${this.#fieldErrors}
        .units=${choices.units}
        .categories=${categories}
        .colourPeers=${choices.products}
        .extraLists=${choices.extraLists}
        .optionLists=${choices.optionLists}
        .courses=${choices.courses}
        .api=${this.#api}
        .canExport=${this.effects.canExport?.() ?? false}
        @wt-submit=${(event: CustomEvent<{ value: ProductEditorDraft; body: ProductSaveBody }>) => void this.#save(event)}
        @wt-cancel=${(event: Event) => this.#cancel(event)}
        @wt-create-related=${(event: CustomEvent<{ kind: ProductChildKind; text?: string }>) => {
          event.stopPropagation();
          if (event.detail.kind === "categories" && this.#child.kind === null) {
            this.#categorySeed = event.detail.text ?? "";
            this.#categoryParent = this.#editor()!.currentValue.categoryId;
          }
          this.#child.open(event.detail.kind);
        }}
        @wt-edit-related=${this.#editRelated}
        @wt-open-product=${(event: CustomEvent<{ productId: string }>) => {
          event.stopPropagation();
          void this.openExisting(event.detail.productId);
        }}
      ></dashboard-product-editor>
      ${
        this.#declarationQuestion === null
          ? nothing
          : html`<dashboard-live-declarations-dialog
              .question=${this.#declarationQuestion}
              .correct=${this.#correctDeclarations}
              @wt-close=${this.#closeDeclarations}
            ></dashboard-live-declarations-dialog>`
      }
      <wt-modal
        size="standard"
        data-test="courses-dialog"
        .open=${this.#child.kind === "courses"}
        heading=${t("kitchen.courses_title")}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          void this.#closeCourses();
        }}
        @course-added=${(event: CustomEvent<{ id: string }>) => {
          event.stopPropagation();
          this.#addedCourse = event.detail.id;
        }}
      >
        ${
          this.#child.kind === "courses"
            ? html`<dashboard-course-list .api=${this.#api}></dashboard-course-list>`
            : nothing
        }
        <wt-form-actions slot="footer"
          ><wt-button
            slot="cancel"
            data-test="courses-done"
            @click=${() => void this.#closeCourses()}
            >${t("action.done")}</wt-button
          ></wt-form-actions
        >
      </wt-modal>
      <dashboard-category-create-form
        .open=${this.#child.kind === "categories"}
        .draftParent=${this.#editor() ?? undefined}
        .busy=${this.#child.busy}
        .seed=${this.#categorySeed}
        .parentId=${this.#categoryParent}
        .defaultColor=${choices.menuSettings?.defaultColor ?? null}
        .categories=${categories}
        .fieldErrors=${refusals.category}
        @wt-submit=${this.#submitCategory}
        @wt-cancel=${(event: Event) => this.#cancelChild(event, "categories")}
      ></dashboard-category-create-form>
      <dashboard-unit-form
        .open=${this.#child.kind === "unit"}
        .draftParent=${this.#editor() ?? undefined}
        .busy=${this.#child.busy}
        .locales=${locales}
        .fieldErrors=${refusals.unit}
        @wt-submit=${this.#submitUnit}
        @wt-cancel=${(event: Event) => this.#cancelChild(event, "unit")}
      ></dashboard-unit-form>
      ${
        // Both list forms carry translated name fields, so they wait for the content languages
        // rather than offering a field in a guessed language.
        choices.contentLanguages
          ? html`<dashboard-extra-list-form
                data-product-related
                .draftParent=${this.#editor() ?? undefined}
                .open=${this.#child.kind === "extras"}
                .busy=${this.#child.busy}
                .languages=${choices.contentLanguages}
                .value=${this.#editingList?.kind === "extras" ? (this.#editingList.value as ExtraList) : null}
                .api=${this.#api}
                .canReadCourses=${this.effects.canReadCourses?.() ?? true}
                .canCreateProduct=${!!this.effects.reloadProducts}
                .reloadProducts=${this.effects.reloadProducts}
                .products=${choices.products}
                .fieldErrors=${refusals.lists}
                @wt-submit=${this.#submitExtraList}
                @wt-cancel=${(event: Event) => this.#cancelChild(event, "extras")}
              ></dashboard-extra-list-form>
              <dashboard-option-list-form
                .api=${this.#api}
                data-product-related
                .draftParent=${this.#editor() ?? undefined}
                .open=${this.#child.kind === "options"}
                .busy=${this.#child.busy}
                .languages=${choices.contentLanguages}
                .value=${
                  this.#editingList?.kind === "options"
                    ? (this.#editingList.value as OptionList)
                    : null
                }
                .fieldErrors=${refusals.lists}
                @wt-submit=${this.#submitOptionList}
                @wt-cancel=${(event: Event) => this.#cancelChild(event, "options")}
              ></dashboard-option-list-form>`
          : nothing
      }
    `;
  }
}

const MISSING_CHOICE = new Map([
  ["category.not_found", "primary"],
  ["unit.not_found", "unit"],
  ["course.not_found", "product-course"],
]);

const OWN_WORDS = new Set([
  "product.deleted",
  "product.offered_as_extra",
  "product.name_taken",
  "product.takeaway_vat_changed",
  "product.takeaway_vat_history",
]);

const TAKEAWAY_VAT_REFUSALS = new Set([
  "product.takeaway_vat_changed",
  "product.takeaway_vat_history",
]);

/** A refused product save in words: a wait for the box's time says the product was not saved. */
export function productSaveRefusalText(code: string, params: unknown): string {
  if (
    code === "product.deleted" &&
    (params as { field?: string } | undefined)?.field?.startsWith("variants.")
  )
    return t("editor.variant_deleted");
  if (code === "clock.unconfirmed") return t("editor.clock_unconfirmed");
  if (TAKEAWAY_VAT_REFUSALS.has(code))
    return codeMessage(code, undefined, params as Parameters<typeof codeMessage>[2]);
  return refusalText(code, params);
}

export function knowsEditorProduct(products: Product[], productId: string): boolean {
  return products.some(
    ({ id, active, variants }) =>
      active &&
      (id === productId || variants.some((variant) => variant.active && variant.id === productId)),
  );
}

/** The nested forms that draw their own dialog; the courses window is the screen's own. */
const CHILD_FORMS: Partial<Record<ProductChildKind, string>> = {
  categories: "dashboard-category-create-form",
  unit: "dashboard-unit-form",
  extras: "dashboard-extra-list-form[data-product-related]",
  options: "dashboard-option-list-form[data-product-related]",
};

interface ChildRefusals {
  category: Record<string, string>;
  unit: UnitFormErrors;
  lists: Record<string, string>;
}
