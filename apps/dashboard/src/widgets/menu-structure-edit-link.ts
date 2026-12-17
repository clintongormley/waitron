import { html, nothing } from "lit";
import { itemEditLink } from "@waitron/ui";

export function structureSourceLink(test: string, href: string, disabled: boolean, label: string) {
  return html`<a data-test=${test} href=${href} aria-disabled=${disabled ? "true" : nothing}
    ><wt-icon name="menu-open" size="lg"></wt-icon>${label}</a
  >`;
}

export function structureProductEditLink(options: {
  key: string;
  id: string;
  href?: string | null;
  draggable?: boolean;
  inPlace: boolean;
  busy: boolean;
  label: string;
  open(): void;
}) {
  return itemEditLink({
    test: `edit-product-${options.key}`,
    href: options.href ?? `/products/product/${encodeURIComponent(options.id)}`,
    ownClick: options.inPlace,
    disabled: options.inPlace && options.busy,
    ...(options.draggable ? {} : { draggable: false as const }),
    content: options.label,
    open: options.open,
  });
}
