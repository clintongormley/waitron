import { DialogEntryHistory, encodePathSegment, type UrlStateController } from "@waitron/ui";
import type { UnitWithProductCount } from "../api/catalog-api.js";
import { t } from "../i18n/t.js";
import { structureEditLink } from "../widgets/menu-structure-edit-link.js";

export type UnitWindow = "unit" | "view";

export function unitAddress(window: UnitWindow, id: string): string {
  return `/units/${window}/${encodePathSegment(id)}`;
}

const otherWord = { unit: "view", view: "unit" } as const;

export class UnitsAddress {
  readonly #entries: Record<UnitWindow, DialogEntryHistory>;

  constructor(private readonly url: UrlStateController) {
    this.#entries = {
      unit: new DialogEntryHistory(url, "unit"),
      view: new DialogEntryHistory(url, "view"),
    };
  }

  get onList(): boolean {
    return this.url.read("dashboard") === "units";
  }

  get target(): { window: UnitWindow; id: string } | null {
    if (!this.onList) return null;
    const unit = this.url.read("unit");
    if (unit !== null) return { window: "unit", id: unit };
    const view = this.url.read("view");
    return view === null ? null : { window: "view", id: view };
  }

  open(window: UnitWindow, id: string): Promise<void> {
    return this.#entries[window].push(id, [otherWord[window]]);
  }

  close(window: UnitWindow, id: string) {
    return this.#entries[window].close(id, [otherWord[window]]);
  }

  clear() {
    return this.url.write({ unit: null, view: null }, true);
  }
}

export function unitMenuOpener(control: HTMLElement | null): HTMLElement | null {
  return control?.closest("wt-row-actions")?.shadowRoot?.querySelector("button") ?? null;
}

export function unitOpener(
  root: ShadowRoot | null,
  id: string,
  window: UnitWindow,
): HTMLElement | null {
  const row = root
    ?.querySelector("wt-data-table")
    ?.shadowRoot?.querySelector(`tr[data-row-key="${CSS.escape(id)}"]`);
  return window === "unit"
    ? (row?.querySelector<HTMLElement>(".row-activate") ?? null)
    : unitMenuOpener(row?.querySelector(`[data-test="products-${CSS.escape(id)}"]`) ?? null);
}

export function unitMenuLinks(
  unit: UnitWithProductCount,
  disabled: boolean,
  open: (window: UnitWindow) => void,
) {
  return [
    structureEditLink({
      test: `edit-${unit.id}`,
      href: unitAddress("unit", unit.id),
      disabled,
      content: t("action.edit"),
      open: () => open("unit"),
    }),
    structureEditLink({
      test: `products-${unit.id}`,
      href: unitAddress("view", unit.id),
      disabled,
      icon: "menu-list",
      content: t("units.products_action").replace("{count}", String(unit.productCount)),
      open: () => open("view"),
    }),
  ];
}
