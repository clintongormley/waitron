import "@waitron/ui/src/components/wt-banner.js";
import { html, nothing, type TemplateResult } from "lit";
import { formMessage } from "@waitron/ui-core/components/wt-form-actions";
import {
  type guestMenuWords,
  centsToDecimal,
  grossOf,
  decimalToCents,
  stringToCents,
} from "@waitron/shared";

import { TableParty } from "./guest-table-party.js";
import type { GuestTable } from "./guest-table.js";
type Warnings = { key: string; allergens: string[] }[];
export type DishResult = string | { price: string; selection: string; warnings?: Warnings };

function selectionKey({ quantity, options, extras }: Record<string, unknown>) {
  return JSON.stringify([quantity, options, extras]);
}

export function editPrice(
  edit: DishEdit,
  selection: Record<string, unknown>,
  count: number,
  difference: number,
) {
  const quote = edit.result;
  if (typeof quote === "object" && quote.selection === selectionKey(selection))
    return { amount: centsToDecimal(stringToCents(quote.price)), revised: !quote.warnings };
  const saved = edit.unitPriceGross
    ? decimalToCents(grossOf(edit.unitPriceGross, String(count), edit.priceQuantity))
    : Math.round((stringToCents(edit.price) * count) / edit.quantity);
  return { amount: centsToDecimal(Math.max(0, saved + difference)), revised: false };
}

export function courseChoices(
  edit: DishEdit | undefined,
  radio: ReturnType<typeof import("./customer-menu-dish.js").choiceRadio>,
  text: ReturnType<typeof guestMenuWords>["text"],
  language: string,
) {
  if (!edit || !(edit.state === "held" || edit.moveTo?.length)) return;
  const initial = edit.state === "held" ? edit.currentCourse : "now";
  const rows: { courseId: string; name: string; lang?: string }[] = [
    { courseId: "now", name: text.collectNow!, lang: language },
    ...(edit.moveTo ?? []),
  ];
  return html`<ul class="choices" role="radiogroup" aria-label=${text.bringWith!}>
    ${rows.map(
      ({ courseId, name, lang }) =>
        html`<li role="none" lang=${lang ?? nothing}>
          <label
            >${radio(
              "course",
              name,
              (edit.selectedCourse ?? initial) === courseId,
              () => {
                edit.selectedCourse = courseId === initial ? undefined : courseId;
                if (edit.result === "course.sent") delete edit.result;
              },
              editLocked(edit),
            )}<span>${name}</span></label
          >
        </li>`,
    )}
  </ul>`;
}

export interface SavedDish {
  state?: string;
  currentCourse?: string | null;
  moveTo?: { courseId: string; name: string }[];
  price: string;
  unitPriceGross?: string;
  priceQuantity?: string;
  minimumCents?: number;
  lineId: string;
  menuItemId: string;
  variantId: string | null;
  options: { listId: string; labelId: string }[];
  extras: { listId: string; picks: { productId: string; quantity: number }[] }[];
  quantity: number;
}
export interface DishEdit extends SavedDish {
  selectedCourse?: string;
  billId: string;
  send: (request: DishRequest) => void;
  result?: DishResult;
  progress?: DishProgress;
}

export interface DishRequest {
  lineId: string;
  billId: string;
  change: { kind: "edit" | "cancel" } & Record<string, unknown>;
}

export class DishProgress {
  constructor(
    readonly request: DishRequest,
    readonly result: DishResult,
    readonly send: DishEdit["send"],
  ) {}
  get busy() {
    return this.result === "pending";
  }
  get locked() {
    return this.busy || this.result === "retry";
  }
  notice(
    text: ReturnType<typeof guestMenuWords>["text"],
    close?: () => void,
    money?: (value: string) => string,
  ) {
    if (this.busy || this.result === "saved") return nothing;
    const message =
      typeof this.result === "string"
        ? text[this.result]
        : this.result.warnings
          ? text.selectedAllergen
          : money && text.priceChanged!.replace("{price}", money(this.result.price));
    if (this.result === "retry")
      return html`<wt-foot-button-bar class="order-bar" data-dish-retry>
        ${formMessage(text.checkFailed!, "message")}
        <wt-button variant="primary" @click=${() => this.send(this.request)}
          >${text.tryAgain}</wt-button
        >
      </wt-foot-button-bar>`;
    return html`<wt-banner
      variant="floating-dismissible"
      tone="error"
      .closeLabel=${text.close!}
      @wt-close=${close}
      ><span slot="message">${message ?? text.checkFailed!}</span></wt-banner
    >`;
  }
}

export async function sendDish(
  pass: string,
  language: string,
  signal: AbortSignal,
  request: DishRequest | undefined,
  saved: string | null,
  started?: (request: DishRequest) => void,
) {
  const key = "guest-dish:" + pass;
  const deadline = new AbortController();
  const timer = window.setTimeout(() => deadline.abort(), 10_000);
  try {
    const entry =
      saved ??
      JSON.stringify({
        lineId: request!.lineId,
        body: JSON.stringify({
          submissionId: crypto.randomUUID(),
          billId: request!.billId,
          change: request!.change,
        }),
      });
    if (!saved) sessionStorage.setItem(key, entry);
    const { lineId, body } = JSON.parse(entry) as { lineId: string; body: string };
    started?.({ lineId, ...(JSON.parse(body) as Pick<DishRequest, "billId" | "change">) });
    const reply = await fetch("/_order/api/dishes/" + encodeURIComponent(lineId), {
      method: "POST",
      headers: {
        Authorization: "Bearer " + pass,
        "Accept-Language": language,
        "Content-Type": "application/json",
      },
      body,
      signal: AbortSignal.any([signal, deadline.signal]),
    });
    const result = (await reply.json()) as {
      table?: unknown;
      error?: {
        code: string;
        params?: {
          warnings?: Warnings;
          stale?: boolean;
          differences?: { what: string; key: string; now: string }[];
        };
      };
    };
    if (
      reply.ok
        ? !result.table
        : !result.error || ![400, 401, 403, 404, 409, 410, 413].includes(reply.status)
    )
      return "retry";
    if (sessionStorage.getItem(key) === entry) sessionStorage.removeItem(key);
    if (result.error?.code === "bill.payment_in_progress") return "dish.started";
    if (result.error?.code === "ordering.not_open") return "ordersClosed";
    if (result.error?.code === "order.changed") {
      if (result.error.params?.stale) return "dish.changed";
      if (result.error.params?.differences?.some((d) => d.what === "time_closed"))
        return "ordersClosed";
      if (
        result.error.params?.differences?.some((d) => d.what === "choice" || d.what === "sold_out")
      )
        return "dish.choice";
      const price = result.error.params?.differences?.find(
        (d) => d.what === "price" && d.key === lineId,
      )?.now;
      const warnings = result.error.params?.warnings;
      if (warnings?.length) {
        const { change } = JSON.parse(body) as { change: DishRequest["change"] };
        return { warnings, price: String(change.expectedPrice), selection: selectionKey(change) };
      }
      if (price)
        return {
          price,
          selection: selectionKey((JSON.parse(body) as { change: Record<string, unknown> }).change),
        };
    }
    return reply.ok ? "saved" : result.error!.code;
  } catch {
    return sessionStorage.getItem(key) ? "retry" : "failed";
  } finally {
    window.clearTimeout(timer);
  }
}

export function editControls(
  edit: DishEdit,
  text: ReturnType<typeof guestMenuWords>["text"],
  count: TemplateResult | undefined,
  total: string,
  revised: boolean,
  cancel: () => void,
) {
  const { result, progress, quantity } = edit;
  const message = revised
    ? text.priceChanged!.replace("{price}", total)
    : typeof result === "string" && result !== "pending"
      ? (text[result] ?? text.checkFailed!)
      : "";
  return html`<div slot="message" class="order-summary">
      <span>${quantity > 1 ? count : nothing}</span><strong>${total}</strong>
    </div>
    ${formMessage(message, "message")}
    <wt-button
      variant="secondary"
      ?loading=${progress?.busy && progress.request.change.kind === "cancel"}
      ?disabled=${editLocked(edit) || (edit.minimumCents ?? 0) > 0}
      @click=${cancel}
      >${!count || quantity === 1 ? text.cancelDish : text.cancelDishes!.replace("{n}", String(quantity))}</wt-button
    >`;
}

export function editLocked(edit?: DishEdit) {
  return (
    typeof edit?.result === "string" &&
    [
      "pending",
      "retry",
      "dish.started",
      "dish.paid",
      "dish.gone",
      "bill.closed",
      "dish.changed",
      "ordersClosed",
    ].includes(edit.result)
  );
}

export function editWarning(
  edit: DishEdit,
  table: GuestTable,
  name: string,
  text: Record<string, string>,
  refresh: (empty: boolean, change: string) => void,
) {
  const { result, progress } = edit;
  if (typeof result !== "object" || !result.warnings?.length || !progress) return nothing;
  const { warnings } = result;
  const { request } = progress;
  const save = () => edit.send({ ...request, change: { ...request.change, warnings } });
  return new TableParty().renderSheet(
    table,
    text,
    undefined,
    html`<wt-button variant="primary" @click=${save}>${text.save}</wt-button>`,
    "",
    () => {
      result.warnings = [];
      refresh(false, "dismissSheet");
    },
    [{ id: edit.lineId, dish: { name }, description: "" }],
    warnings,
  );
}
