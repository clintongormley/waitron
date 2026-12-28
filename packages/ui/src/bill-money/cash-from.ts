import { html } from "lit";
import "../components/wt-combobox.js";
import type { ComboboxOption } from "../components/wt-combobox.js";
import { billMoneyWords, fill } from "../i18n/bill-money-strings.js";

const key = "waitron-dashboard-document-printer:drawer";
let sessionDrawer: string | undefined;

type Drawer = { id: string; name: string };

export function readRefundDrawer(drawers: readonly Drawer[]) {
  let remembered = sessionDrawer;
  try {
    remembered ??= localStorage.getItem(key) || undefined;
  } catch {
    return null;
  }
  return drawers.find(({ id }) => id === remembered)?.id ?? null;
}

export function rememberRefundDrawer(id: string) {
  if (id === "none") return;
  try {
    localStorage.setItem(key, id);
    sessionDrawer = undefined;
  } catch {
    sessionDrawer = id;
  }
}

export function cashFrom({
  locale,
  drawers,
  value,
  busy,
  attempted,
  unavailable,
  outsideWaitron = false,
  drawersOnly,
  choose,
}: {
  locale: string;
  drawers: readonly Drawer[];
  value: string;
  busy: boolean;
  attempted: boolean;
  unavailable?: boolean;
  outsideWaitron?: boolean;
  drawersOnly?: true;
  choose: (id: string) => void;
}) {
  const words = billMoneyWords(locale);
  const label = words[outsideWaitron ? "give_back.money_from" : "give_back.cash_from"];
  const last = words[outsideWaitron ? "tender.outside_waitron" : "give_back.no_drawer"];
  if (outsideWaitron && !drawers.length && !unavailable)
    return html`<div class="refund-place">${label}</div>
      <strong>${last}</strong>`;
  const missing = attempted && !value;
  const options: ComboboxOption[] = drawers.map(({ id, name }) => ({
    value: id,
    label: fill(words["give_back.drawer"], { printer: name }),
  }));
  if (!drawersOnly) options.push({ value: "none", label: last, fixed: true });
  return html`<wt-combobox
    name="drawer"
    search="auto"
    required
    label=${label}
    .preserveOrder=${outsideWaitron}
    .options=${options}
    .value=${value}
    .disabled=${busy}
    .invalid=${missing && !outsideWaitron && !unavailable}
    .error=${missing && unavailable ? words["give_back.drawer_unavailable"] : missing && outsideWaitron ? words["give_back.choose_place"] : ""}
    @wt-change=${(e: CustomEvent<{ value: string }>) => choose(e.detail.value)}
  ></wt-combobox>`;
}
