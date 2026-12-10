import { css, html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import {
  pinnedRowLink,
  itemEditLink,
  rowActionTail,
  rowActivate,
  type ReorderController,
} from "@waitron/ui";
import { reasonHref } from "./reasons-address.js";
import type { AdjustmentReason, ReasonKind } from "./client.js";
import { perLocale } from "./per-locale.js";
import { t, tf } from "./strings.js";

export const reasonTableStyles = css`
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    margin-block: var(--wt-space-3);
  }
  .toolbar wt-input[name="search"] {
    flex: 1 1 auto;
  }
  thead th {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .table-wrap {
    background: var(--wt-color-surface);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-lg);
  }
  .handle-cell,
  td.actions-cell {
    width: 1%;
    padding-inline: 0;
    white-space: nowrap;
  }
  .handle-cell {
    padding-inline: var(--wt-space-2) var(--wt-space-1);
  }
  td.actions-cell {
    text-align: end;
  }
  .actions-cell {
    position: sticky;
    inset-inline-end: 0;
    background: var(--wt-color-surface);
  }
  .actions-cell::before {
    content: "";
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    border-inline-start: 1px solid var(--wt-color-border);
  }
  .reason-list + .reason-list {
    margin-top: var(--wt-space-6);
  }
  .reason-list header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-2);
  }
  .reason-list h2,
  .limit h2 {
    margin: 0;
    font-size: var(--wt-font-size-lg);
  }
  .reason-detail {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .name-cell {
    overflow-wrap: anywhere;
  }
  .reason-name {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--wt-space-2);
    /* Adds back the badge's negative block margin, so a wrapped badge sits a full gap below. */
    row-gap: calc(var(--wt-space-2) + var(--wt-space-1));
  }
  .reason-name wt-lozenge {
    /* Cancels the badge's block padding so it does not make the name's line taller. */
    margin-block: calc(-1 * var(--wt-space-1));
  }
  .reason-name + .reason-detail {
    /* Room for the badge's negative block margin, given in every row so a badged row is no taller. */
    margin-top: var(--wt-space-1);
  }
  .approval-column {
    width: 260px;
  }
  .add-short,
  .approval-inline {
    display: none;
  }
  @container (width <= 600px) {
    .add-full,
    .approval-column {
      display: none;
    }
    .add-short,
    .approval-inline {
      display: revert;
    }
  }
`;

const percentFormat = perLocale(
  (locale) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
);
const listFormat = perLocale(
  (locale) => new Intl.ListFormat(locale === "en" ? "en-GB" : locale, { type: "disjunction" }),
);

export function alwaysNeedsApproval(reason: AdjustmentReason): boolean {
  return reason.maxPercentBp === 0 || (reason.maxAmount !== null && Number(reason.maxAmount) === 0);
}

function approvalLines(reason: AdjustmentReason): string[] {
  if (alwaysNeedsApproval(reason)) return [t("adjustments.approval.always_summary")];
  const locale = currentLocale();
  const lines: string[] = [];
  if (reason.maxPercentBp !== null) {
    const percent = percentFormat(locale).format(reason.maxPercentBp / 100);
    lines.push(tf("adjustments.limit_percent", { percent }));
  }
  if (reason.maxAmount !== null) {
    lines.push(tf("adjustments.limit_amount", { amount: formatMoney(reason.maxAmount, locale) }));
  }
  return lines.length ? lines : [t("adjustments.no_limit")];
}

function methods(reason: AdjustmentReason): string {
  const labels = (["comp", "discount_percent", "discount_amount"] as const)
    .filter((action) => reason.actions.includes(action))
    .map((action) => t(`adjustments.method.${action}`));
  const locale = currentLocale();
  const text = listFormat(locale).format(labels);
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

function reasonMenu(
  reason: AdjustmentReason,
  href: string,
  busy: boolean,
  open: (opener: HTMLElement) => void,
  remove: (opener: HTMLElement) => void,
) {
  const run = (action: (opener: HTMLElement) => void, target: HTMLElement) => {
    const menu = target.closest("wt-row-actions")!;
    menu.hide();
    action(menu);
  };
  return html`<wt-row-actions
    align="end"
    label=${`${t("adjustments.column.actions")}: ${reason.name}`}
  >
    ${itemEditLink({
      test: `edit-${reason.id}`,
      href,
      draggable: false,
      disabled: busy,
      content: t("adjustments.edit_dialog"),
      open: (link) => run(open, link),
    })}
    ${rowActionTail(true, [
      html`<wt-button
        icon="menu-delete"
        variant="danger"
        data-test=${`delete-${reason.id}`}
        ?disabled=${busy}
        @click=${(event: Event) => run(remove, event.currentTarget as HTMLElement)}
        >${t("adjustments.delete_dialog")}</wt-button
      >`,
    ])}
  </wt-row-actions>`;
}

export function reasonTable({
  kind,
  rows,
  searching,
  reorder,
  add,
  refusal,
  remove,
  open,
  busy,
}: {
  kind: ReasonKind;
  rows: readonly AdjustmentReason[];
  searching: boolean;
  reorder: ReorderController;
  add: TemplateResult;
  refusal: TemplateResult | typeof nothing;
  remove: (reason: AdjustmentReason, opener: HTMLElement) => void;
  open: (reason: AdjustmentReason, opener: HTMLElement) => void;
  busy: boolean;
}) {
  const heading = t(`adjustments.list.${kind}`);
  const discount = kind === "comp";
  const row = (reason: AdjustmentReason) => {
    const limits = discount ? approvalLines(reason) : [];
    const href = reasonHref(reason.id);
    return html`<tr data-reason=${reason.id}>
      <td class="handle-cell">${reorder.handle(reason.id)}</td>
      <td class="name-cell">
        ${rowActivate({
          label: `${t("adjustments.edit")}: ${reason.name}`,
          href,
          draggable: false,
          onClick: (opener) => open(reason, opener),
          disabled: busy,
          test: `open-${reason.id}`,
        })}
        <div class="reason-name">
          <strong>${reason.name}</strong>
          ${reason.noteRequired ? html`<wt-lozenge>${t("adjustments.note_required")}</wt-lozenge>` : nothing}
        </div>
        ${
          discount
            ? html`<div class="reason-detail">${methods(reason)}</div>
                <div class="reason-detail approval-inline">${limits.join(" · ")}</div>`
            : nothing
        }
      </td>
      ${discount ? html`<td class="approval-column">${limits.map((limit) => html`<div>${limit}</div>`)}</td>` : nothing}
      <td class="actions-cell">
        ${pinnedRowLink(href, (opener) => open(reason, opener), { draggable: false, disabled: busy })}
        ${reasonMenu(
          reason,
          href,
          busy,
          (opener) => open(reason, opener),
          (opener) => remove(reason, opener),
        )}
      </td>
    </tr>`;
  };
  return html`<section class="reason-list" data-kind=${kind}>
    <header>
      <h2>${heading}</h2>
      ${add}
    </header>
    ${refusal}
    ${
      rows.length
        ? html`<div
            class="table-wrap"
            tabindex="0"
            role="region"
            aria-label=${heading}
            data-test="reasons"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col" class="handle-cell">
                    <span class="visually-hidden">${t("adjustments.reorder")}</span>
                  </th>
                  <th scope="col">${t("adjustments.column.name")}</th>
                  ${discount ? html`<th scope="col" class="approval-column">${t("adjustments.column.approval")}</th>` : nothing}
                  <th scope="col" class="actions-cell">
                    <span class="visually-hidden">${t("adjustments.column.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                ${repeat(rows, (reason) => reason.id, row)}
              </tbody>
            </table>
          </div>`
        : html`<p role="status" data-test=${searching ? "no-matches" : "empty"}>
            ${t(searching ? "adjustments.no_matches" : "adjustments.empty")}
          </p>`
    }
    ${
      rows.length || searching
        ? html`<p class="hint">
            ${t(searching ? "adjustments.order_note_searching" : "adjustments.order_note")}
            ${searching ? nothing : t(discount ? "adjustments.discount_rule" : "adjustments.void_rule")}
          </p>`
        : nothing
    }
    ${reorder.liveRegion()}
  </section>`;
}
