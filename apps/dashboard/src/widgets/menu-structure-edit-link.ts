import { html, nothing, type TemplateResult } from "lit";
import { leftToBrowser } from "../navigation.js";

export function structureEditLink(options: {
  test: string;
  href: string;
  ownClick?: boolean;
  disabled: boolean;
  swatchLabel?: string;
  draggable?: false;
  content: TemplateResult | string;
  icon?: string;
  open(): void;
}) {
  const {
    test,
    href,
    ownClick = true,
    disabled,
    swatchLabel,
    draggable,
    content,
    icon = "menu-edit",
    open,
  } = options;
  return html`<a
    data-test=${test}
    href=${href}
    ?data-own-click=${ownClick}
    aria-disabled=${disabled ? "true" : nothing}
    aria-label=${swatchLabel ?? nothing}
    part=${swatchLabel === undefined ? nothing : disabled ? "swatch-button media-link media-link-busy" : "swatch-button media-link"}
    draggable=${draggable ?? nothing}
    @auxclick=${
      disabled && swatchLabel !== undefined
        ? (event: MouseEvent) => event.preventDefault()
        : nothing
    }
    @click=${(event: MouseEvent) => {
      if (disabled) {
        event.preventDefault();
        return;
      }
      if (leftToBrowser(event)) return;
      event.preventDefault();
      open();
    }}
    >${
      typeof content === "string"
        ? html`<wt-icon name=${icon} size="lg"></wt-icon>${content}`
        : content
    }</a
  >`;
}

export function structureSourceLink(test: string, href: string, disabled: boolean, label: string) {
  return html`<a data-test=${test} href=${href} aria-disabled=${disabled ? "true" : nothing}
    ><wt-icon name="menu-open" size="lg"></wt-icon>${label}</a
  >`;
}

export function structureProductEditLink(options: {
  key: string;
  id: string;
  href?: string | null;
  inPlace: boolean;
  busy: boolean;
  label: string;
  open(): void;
}) {
  return structureEditLink({
    test: `edit-product-${options.key}`,
    href: options.href ?? `/products/product/${encodeURIComponent(options.id)}`,
    ownClick: options.inPlace,
    disabled: options.inPlace && options.busy,
    draggable: false,
    content: options.label,
    open: options.open,
  });
}
