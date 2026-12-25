import { html, nothing } from "lit";
import "../components/wt-dish-pick-row.js";
import "../components/wt-stepper.js";
import { dotParts } from "../dot-parts.js";

export function portionRow(options: {
  lineNo?: number;
  inMenu?: boolean;
  menuHeading?: boolean;
  displayOnly?: boolean;
  name: string;
  label: string;
  amount: string;
  details: readonly string[];
  units: number;
  remaining: number;
  busy: boolean;
  wholeFirst: boolean;
  portionLabel: string;
  portionAmount?: string;
  formatCount: (value: number, max: number) => string;
  decreaseLabel: (name: string) => string;
  increaseLabel: (name: string) => string;
  setCount: (count: number) => void;
}) {
  const { units, remaining, busy, details, setCount } = options;
  const stepping = !options.displayOnly && units > 0 && remaining > 1;
  return html`<wt-dish-pick-row
    name="line"
    data-pay-line=${options.lineNo ?? nothing}
    ?data-set-menu=${options.menuHeading}
    ?data-set-menu-dish=${options.inMenu}
    .displayOnly=${options.displayOnly ?? false}
    .label=${options.label}
    .amount=${options.amount}
    .checked=${units > 0}
    .indeterminate=${units > 0 && units < remaining}
    .disabled=${busy}
    .portionLabel=${stepping ? options.portionLabel : ""}
    .portionAmount=${stepping ? (options.portionAmount ?? "") : ""}
    @wt-change=${(event: Event) => {
      event.stopPropagation();
      setCount(units === 0 ? (options.wholeFirst ? remaining : 1) : 0);
    }}
  >
    ${details.length === 0 ? nothing : html`<span slot="details">${dotParts(details)}</span>`}
    ${
      stepping
        ? html`<wt-stepper
            slot="stepper"
            variant="portion"
            .label=${[options.name, ...details].join(" · ")}
            .value=${units}
            .min=${1}
            .max=${remaining}
            .disabled=${busy}
            .formatCount=${options.formatCount}
            .decreaseLabel=${options.decreaseLabel}
            .increaseLabel=${options.increaseLabel}
            @wt-change=${(event: CustomEvent<{ value: number }>) => {
              event.stopPropagation();
              setCount(event.detail.value);
            }}
          ></wt-stepper>`
        : nothing
    }
  </wt-dish-pick-row>`;
}
