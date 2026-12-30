import { html } from "lit";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { EVERYONE, type Layout } from "./rota-model.js";
import { t } from "./strings.js";

const key = "waitron.rota";
type Choice = { area: string; by: Layout };

export function rotaChoice(area: string | null, by: string | null): Choice {
  let saved: Partial<Choice> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    // The address still works when storage is disabled.
  }
  return {
    area: area ?? (typeof saved?.area === "string" ? saved.area : EVERYONE),
    by: by === "person" || by === "role" ? by : saved?.by === "person" ? "person" : "role",
  };
}

export function rememberChoice(choice: Choice) {
  try {
    localStorage.setItem(key, JSON.stringify(choice));
  } catch {
    // A browser can refuse storage.
  }
}

export function layoutSwitch(by: Layout, choose: (value: Layout) => void) {
  return html`<wt-segmented-control
    name="by"
    hide-label
    .label=${t("staffing.rota.by")}
    .value=${by}
    .options=${[
      { value: "person", label: t("staffing.shift.personId") },
      { value: "role", label: t("staffing.rota.role") },
    ]}
    @wt-change=${(e: CustomEvent<{ value: Layout }>) => choose(e.detail.value)}
  ></wt-segmented-control>`;
}
