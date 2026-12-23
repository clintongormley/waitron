import { html, nothing } from "lit";
import "./components/wt-choice-tile.js";

export function guestAllergyQuestion(options: {
  none: string;
  allergies: string;
  no: () => void;
  yes: () => void;
  answer?: "none" | "allergies" | null;
  returned?: boolean;
  standalone?: boolean;
  disableNone?: boolean;
  disableAllergies?: boolean;
}) {
  const { standalone, answer } = options;
  return html`<div class="answers">
    <wt-choice-tile
      ?data-none=${standalone}
      ?data-allergy-none=${!standalone}
      ?data-sheet-start=${standalone}
      size=${standalone ? "large" : nothing}
      check-position=${standalone ? "none" : nothing}
      .label=${options.none}
      .selected=${answer === "none"}
      ?disabled=${options.disableNone}
      @click=${options.no}
    ></wt-choice-tile>
    <wt-choice-tile
      ?data-allergies=${standalone}
      ?data-allergy-add=${!standalone}
      ?data-sheet-start=${options.returned}
      size=${standalone ? "large" : nothing}
      check-position=${standalone ? "none" : nothing}
      .label=${options.allergies}
      .selected=${answer === "allergies"}
      ?disabled=${options.disableAllergies}
      @click=${options.yes}
    ></wt-choice-tile>
  </div>`;
}
