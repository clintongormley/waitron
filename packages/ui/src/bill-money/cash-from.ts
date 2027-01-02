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

/** The drawer a form starts on: the only one, or the last one used, or "" for none. */
export const startingDrawer = (drawers: readonly Drawer[]) =>
  drawers.length === 1 ? drawers[0]!.id : (readRefundDrawer(drawers) ?? "");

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
  drawerLabel,
  choose,
}: {
  locale: string;
  drawers: readonly Drawer[];
  value: string;
  busy: boolean;
  attempted: boolean;
  unavailable?: boolean;
  drawerLabel?: string;
  choose: (id: string) => void;
}) {
  const words = billMoneyWords(locale);
  const label = drawerLabel ?? words["give_back.cash_from"];
  const missing = attempted && !value;
  const options: ComboboxOption[] = drawers.map(({ id, name }) => ({
    value: id,
    label: fill(words["give_back.drawer"], { printer: name }),
  }));
  return html`<wt-combobox
    name="drawer"
    search="auto"
    required
    label=${label}
    .preserveOrder=${!!drawerLabel}
    .options=${options}
    .value=${value}
    .disabled=${busy}
    .invalid=${missing && !unavailable}
    .error=${missing && unavailable ? words["give_back.drawer_unavailable"] : ""}
    @wt-change=${(e: CustomEvent<{ value: string }>) => choose(e.detail.value)}
  ></wt-combobox>`;
}
