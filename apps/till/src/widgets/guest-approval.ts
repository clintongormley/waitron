import { billNoticeText } from "../state/reopened-bill.js";
import { css, html, nothing, type TemplateResult } from "lit";
import { ref } from "lit/directives/ref.js";
import {
  guestMenuWords,
  allergenName,
  centsToDecimal,
  formatMoney,
  staffPresentationName,
} from "@waitron/shared";
import { MOVED_PRESS_GUARD_MS, holdPressesWhileBusy } from "@waitron/ui/src/busy-press.js";
import type { GuestOrder } from "../api/floor-api.js";
import { scrollingBox } from "@waitron/ui/src/popup-helpers.js";
import { currentLocale, countText, fill, t } from "../i18n/t.js";
import { billTotalPair } from "./bill-total-pair.js";
import { quantityText, sentExtraText } from "./dish-format.js";
import { quantityCell, rowMore, rowQuantity, rowTextStyles } from "./row-text.js";
import { containsList } from "./party-allergy-steps.js";
import { trackDialog } from "./track-dialog.js";

export const guestApprovalStyles = css`
  .guest-review [data-allergy] {
    color: var(--wt-color-danger);
    font-weight: var(--wt-font-weight-bold);
  }
  .guest-review .review-summary,
  .guest-review .review-line {
    font-size: var(--wt-font-size-till-action);
  }
  .guest-review .row-qty {
    ${quantityCell}
    font-weight: var(--wt-font-weight-bold);
  }
  .guest-review .review-line {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: var(--wt-space-3);
    padding-block: var(--wt-space-2);
    overflow-wrap: anywhere;
  }
  .guest-review dl {
    display: flex;
    justify-content: space-between;
    font-weight: var(--wt-font-weight-bold);
    font-size: var(--wt-font-size-lg);
    margin-block: var(--wt-space-3);
    padding-bottom: var(--wt-space-3);
    border-bottom: 1px solid var(--wt-color-border);
  }
  .guest-review dd {
    margin: 0;
  }
  .guest-review .review-summary {
    display: grid;
    gap: var(--wt-space-2);
    border-bottom: 1px solid var(--wt-color-border);
    position: sticky;
    top: 0;
    background: var(--wt-dialog-surface);
    z-index: 1;
    padding-block: var(--wt-space-2);
  }
  .guest-review {
    ${rowTextStyles}
  }
`;

// A clean break between dishes looks like the end of the order. Include the space
// we set aside in the next measurement so resizing never shortens the list twice.
function showMoreDishes() {
  let frame: number;
  let observer: ResizeObserver | undefined;
  return (list?: Element) => {
    cancelAnimationFrame(frame);
    observer?.disconnect();
    if (!(list instanceof HTMLElement)) return;
    frame = requestAnimationFrame(() => {
      const area = scrollingBox(list)!;
      const fit = () => {
        const edge =
          area.getBoundingClientRect().bottom +
          parseFloat(getComputedStyle(area).marginBottom) -
          area.scrollTop;
        let cut = 0;
        if (list.getBoundingClientRect().bottom > edge) {
          for (const dish of list.children) {
            const { top, height } = dish.getBoundingClientRect();
            if (top + height / 4 > edge) break;
            if (top + height * 0.75 >= edge) {
              cut = 0;
              break;
            }
            cut = edge - top - height / 2;
          }
        }
        area.style.marginBottom = cut + "px";
      };
      observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(fit);
      });
      observer.observe(area);
      observer.observe(list);
      fit();
    });
  };
}

function guard(element?: Element) {
  if (!(element instanceof HTMLElement)) return;
  const until = performance.now() + MOVED_PRESS_GUARD_MS;
  holdPressesWhileBusy(element, () => performance.now() < until);
}

export function guestApproval(
  order: Extract<GuestOrder, { alert: boolean }>,
  busy: "accept" | "decline" | "allow" | undefined,
  gone: boolean,
  error: string | TemplateResult,
  answer: (kind: "accept" | "decline") => void,
  close: () => void,
) {
  const locale = currentLocale();
  const allergies = order.allergies ?? [];
  const money = (cents: number) => formatMoney(centsToDecimal(cents), locale);
  const { previous, reasons } = order;
  return html`<wt-dialog
    ${trackDialog()}
    class="guest-review"
    ${ref(guard)}
    .dismissOnBackdrop=${!busy}
    .open=${true}
    .heading=${order.table}
    fixed-heading
    description-subtitle
    .description=${[order.room, order.guests == null ? "" : countText(order.guests, "table.menu_guests", "table.menu_guest")].filter(Boolean).join(" · ")}
    @wt-close=${close}
  >
    <div class="review-summary">
      ${order.unavailable ? (order.unavailable.length ? html`<div>${billNoticeText({ kind: "unavailable", dishes: order.unavailable }, false)}</div>` : html`<strong>${order.priceChanged ? guestMenuWords(locale, "en").text.priceChanged!.replace("{price}", money(order.cents)) : t("station.order_changed")}</strong>`) : nothing}
      ${reasons.includes("first") ? html`<div><strong>${t("table.first_online")}</strong></div>` : nothing}
      ${reasons.includes("every") ? html`<div><strong>${t("table.every_online")}</strong></div>` : nothing}
      ${reasons.includes("paid_table") ? html`<div><strong>${t("table.paid_table")}</strong></div>` : nothing}
      ${reasons.includes("dishes") ? html`<div><strong>${previous.dishes ? fill(countText(previous.dishes, "table.more_items", "table.more_item"), { before: String(previous.dishes), now: String(order.dishes) }) : fill(countText(order.dishes, "table.this_items", "table.this_item"), { now: String(order.dishes) })}</strong></div>` : nothing}
      ${reasons.includes("cents") ? html`<div><strong>${previous.cents ? fill(t("table.more_money"), { before: money(previous.cents), now: money(order.cents) }) : fill(t("table.this_money"), { now: money(order.cents) })}</strong></div>` : nothing}
      ${allergies.length ? html`<div data-allergy>${fill(t("allergy.guest_line"), { who: t("allergy.allergic_to"), list: allergies.map((code) => allergenName(code, locale).toLocaleLowerCase(locale)).join(", ") })}</div>` : nothing}
    </div>
    <div ${ref(showMoreDishes())}>
      ${order.lines.map((line) => {
        const matches = allergies.filter((code) => Object.hasOwn(line.allergens, code));
        return html`<div class="review-line">
          ${rowQuantity(quantityText(String(line.quantity), line), false)}
          <div>
            ${staffPresentationName({ name: line.name, variantName: line.variant })}
            ${rowMore([...line.extras.map(({ name, quantity }) => sentExtraText({ name, perDish: quantity })), ...line.options])}
            ${matches.length ? html`<div data-allergy>${containsList(line.allergens, matches)}</div>` : nothing}
          </div>
          <span>${line.price === null ? nothing : formatMoney(line.price, locale)}</span>
        </div>`;
      })}
    </div>
    <wt-form-actions slot="footer" .error=${error}>
      <dl slot="above">${billTotalPair(t("table.this_order"), centsToDecimal(order.cents))}</dl>
      ${
        gone
          ? html`<wt-button slot="cancel" variant="secondary" @click=${close}
              >${t("table.submitted_close")}</wt-button
            >`
          : html`<wt-button
                slot="cancel"
                variant="secondary"
                data-answer=${busy ? nothing : "decline"}
                @click=${busy ? close : () => answer("decline")}
                >${busy ? t("table.submitted_close") : t("table.decline_order")}</wt-button
              >
              <wt-button
                variant="primary"
                data-answer="accept"
                ?disabled=${busy === "decline"}
                ?loading=${busy === "accept"}
                @click=${() => answer("accept")}
                >${t("table.accept_order")}</wt-button
              >`
      }
    </wt-form-actions></wt-dialog
  >`;
}
