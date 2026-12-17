import { html, nothing } from "lit";
import { assertQuantityPrecision } from "@waitron/menu/src/unit-validation.js";
import type { TillProduct } from "../api/menu-api.js";
import { t } from "../i18n/t.js";
import { refreshProductDeclarations } from "../state/menu-refresh.js";
import { needsModifierPicker } from "../state/order-line.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { amountEntry, type AmountFeedback } from "./till-amount-entry.js";
import { leavingSheet } from "./leaving-sheet.js";
import { lineProductName, productUnit, soldByTheUnit, unitName } from "./product-name.js";
import { sayEditRefused } from "./order-edit-refused.js";
import "./modifier-picker.js";
import type { ModifierConfirmDetail } from "./modifier-picker.js";
import type { View, TillTenderPay } from "./tender-pay.js";

export type WeighedDishDraft = { product: TillProduct; quantity: string };
export interface WeighedDishOptions {
  host: TillTenderPay;
  feedback: AmountFeedback;
  getView: () => View;
  setView: (value: View) => void;
  getEntry: () => string;
  setEntry: (value: string) => void;
  getSelected: () => TillProduct | undefined;
  setSelected: (value: TillProduct | undefined) => void;
  getModifierDraft: () => WeighedDishDraft | undefined;
  setModifierDraft: (value: WeighedDishDraft | undefined) => void;
  requestNavigation: (proceed: () => void) => void;
  finishEntry: () => void;
  entryChanged: () => void;
  requestCancel: () => void;
  cancelBlocked: () => boolean;
  onFormKey: (event: KeyboardEvent) => void;
  button: (selector: string) => HTMLElement | null;
}

function quantityBlocked({ host }: WeighedDishOptions): boolean {
  return (host.busy && !host.held) || host.store.sending || host.store.editsLocked;
}

export function selectWeighedDish(options: WeighedDishOptions, product: TillProduct): void {
  const { host } = options;
  const canOpen = () =>
    host.isConnected &&
    host.counterFoot?.openMenu === undefined &&
    !quantityBlocked(options) &&
    options.getView() !== "card_outcome" &&
    options.getView() !== "collecting";
  if (soldByTheUnit(product) || !canOpen()) return;
  const select = () => {
    if (!canOpen()) return;
    options.finishEntry();
    options.feedback.reset();
    options.setSelected(product);
    options.setEntry("");
    options.setView("weighing");
    if (!host.weighOnly)
      requestAnimationFrame(() => {
        if (
          host.isConnected &&
          options.getView() === "weighing" &&
          options.getSelected() === product
        )
          host.scrollIntoView({ block: "nearest" });
      });
  };
  options.requestNavigation(select);
}

export function refreshWeighedDish(options: WeighedDishOptions): void {
  const selected = options.getSelected();
  if (selected) options.setSelected(withDeclarationsNow(options.host, selected));
  const draft = options.getModifierDraft();
  if (draft)
    options.setModifierDraft({
      ...draft,
      product: withDeclarationsNow(options.host, draft.product),
    });
}

function withDeclarationsNow(host: TillTenderPay, product: TillProduct): TillProduct {
  const { menuItemId } = product;
  return refreshProductDeclarations(
    product,
    host.products.find((offered) => offered.menuItemId === menuItemId),
  );
}

function onPadChange(options: WeighedDishOptions, event: Event): void {
  event.stopPropagation();
  const pad = event.currentTarget as HTMLElement;
  if (!options.host.isConnected || !pad.isConnected || quantityBlocked(options)) return;
  const { value } = (event as CustomEvent<{ value: string }>).detail;
  options.setEntry(/^\d+,$/.test(value) ? value.replace(",", ".") : value);
  options.entryChanged();
}

/** Single-flight, so two rapid clicks before Lit re-renders ring the line ONCE: the view is
 * flipped to `"idle"` first, so the second synchronous call sees `view !== "weighing"` and
 * returns. */
function addWeight(options: WeighedDishOptions, product: TillProduct): void {
  const { host } = options;
  if (!host.isConnected || quantityBlocked(options) || options.getView() !== "weighing") return;
  const quantity = quantityEntry(options);
  if (!quantityFitsUnit(options.getEntry(), product, quantity))
    return options.feedback.refuse(host.shadowRoot!);
  options.finishEntry();
  options.setSelected(undefined);
  options.setEntry("");
  options.setView("idle");
  if (needsModifierPicker(product)) {
    options.setModifierDraft({ product, quantity });
  } else {
    host.store.addProduct(product, quantity);
  }
}

function quantityFitsUnit(entry: string, product: TillProduct, quantity: string): boolean {
  const { precision } = productUnit(product);
  if (precision === 0 && !/^\d+$/.test(entry)) return false;
  try {
    assertQuantityPrecision(quantity, precision, { positive: true });
    return true;
  } catch {
    return false;
  }
}

function quantityEntry(options: WeighedDishOptions): string {
  return options.getEntry().replace(/^(\d+)\.$/, "$1");
}

export function renderWeighing(options: WeighedDishOptions) {
  // `view === "weighing"` is only ever entered with a product set (see selectWeighedDish).
  const product = options.getSelected() as TillProduct;
  const quantity = quantityEntry(options);
  const invalid = !quantityFitsUnit(options.getEntry(), product, quantity);
  const blocked = quantityBlocked(options);
  const error = options.feedback.error(invalid ? t("line.quantity_invalid") : "");
  const canAdd = !error && !blocked;
  const weight = amountEntry({
    name: "quantity",
    label: lineProductName(product),
    unit: unitName(product),
    value: options.getEntry(),
    placeholder: " ",
    required: true,
    error,
    reserveError: t("line.quantity_invalid"),
    disabled: blocked,
    change: (event) => onPadChange(options, event),
    keydown: (event) => options.onFormKey(event),
    enter: () => pressIfEnabled(options.button(".add")),
    escape: () => pressIfEnabled(options.button(".cancel")),
  });
  return html`
    ${weight.field} ${weight.pad} ${options.host.weighMessage}
    <div class="actions">
      <wt-button
        class="add"
        variant=${canAdd ? "primary" : "secondary"}
        size="lg"
        ?disabled=${!canAdd}
        @click=${() => addWeight(options, product)}
      >
        ${t("action.add")}
      </wt-button>
      <wt-button
        class="cancel"
        variant="secondary"
        ?disabled=${options.cancelBlocked()}
        @click=${() => options.requestCancel()}
      >
        ${t("action.cancel")}
      </wt-button>
    </div>
  `;
}

export function renderWeighedDishOptions(options: WeighedDishOptions): unknown {
  const { host } = options;
  const draft = options.getModifierDraft();
  return leavingSheet(
    draft
      ? html`<till-modifier-picker
          .product=${draft.product}
          .filters=${host.filters}
          .quantity=${draft.quantity}
          .orderSheetInsets=${host.readOrderSheetInsets?.()}
          @wt-modifier-confirm=${(event: CustomEvent<ModifierConfirmDetail>) => {
            event.stopPropagation();
            const currentDraft = options.getModifierDraft();
            if (!currentDraft) return;
            const quantity = currentDraft.quantity;
            options.setModifierDraft(undefined);
            // The detail IS the selection: it extends `LineSelection`, note included.
            host.store.addProduct(event.detail.product, quantity, event.detail);
            sayEditRefused(host, host.store);
          }}
          @wt-modifier-cancel=${(event: Event) => {
            event.stopPropagation();
            options.setModifierDraft(undefined);
          }}
        ></till-modifier-picker>`
      : nothing,
  );
}
