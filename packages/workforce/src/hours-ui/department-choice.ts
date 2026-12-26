import { html } from "lit";
import "@waitron/ui/src/components/wt-choice-tile.js";

export function departmentChoice(
  departments: readonly { id: string; name: string }[],
  allLabel: string,
  selected: string | null | undefined,
  choose: (id: string | null) => void,
  disabled: boolean,
) {
  return [...departments, { id: null, name: allLabel }].map(
    ({ id, name }) =>
      html`<wt-choice-tile
        size="row"
        .label=${name}
        .selected=${selected === id}
        .disabled=${disabled}
        @click=${() => choose(id)}
      ></wt-choice-tile>`,
  );
}
