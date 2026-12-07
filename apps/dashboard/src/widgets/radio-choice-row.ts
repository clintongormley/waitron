import { type TemplateResult, css, html, nothing } from "lit";

interface RadioChoice {
  value: string;
  label: string;
  hint: string;
  test?: string;
  details?: TemplateResult;
}

export const radioChoiceStyles = css`
  .radio-choice {
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-2);
    min-block-size: var(--wt-tap-min);
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-md);
  }
  .radio-choice input {
    flex-shrink: 0;
    inline-size: calc(var(--wt-space-4) + var(--wt-space-1));
    block-size: calc(var(--wt-space-4) + var(--wt-space-1));
    margin: 0;
  }
  @media (forced-colors: none) {
    .radio-choice input {
      appearance: none;
      box-sizing: border-box;
      border: var(--wt-field-line-width-active) solid var(--wt-color-field-line);
      border-radius: var(--wt-radius-full);
    }
    .radio-choice input:checked {
      border: calc(var(--wt-space-2) - var(--wt-field-line-width-active)) solid
        var(--wt-color-primary);
      background-color: var(--wt-color-paper);
    }
    .radio-choice input:disabled {
      opacity: var(--wt-opacity-disabled);
    }
  }
  .radio-choice .hint {
    display: block;
  }
  .radio-choice.boxed {
    gap: var(--wt-space-3);
    padding: var(--wt-space-3) var(--wt-space-4);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    overflow-wrap: anywhere;
  }
  .radio-choice.boxed .hint {
    margin: 0;
    font-size: var(--wt-font-size-sm);
  }
  .radio-choice.boxed:has(:checked) {
    border-color: var(--wt-color-primary);
  }
`;

export function renderRadioChoices({
  name,
  selected,
  choices,
  errorId,
  boxed = false,
  disabled = false,
  required = false,
  onChoice,
  onReselect,
}: {
  name: string;
  selected: string;
  choices: readonly RadioChoice[];
  errorId?: string;
  boxed?: boolean;
  disabled?: boolean;
  required?: boolean;
  onChoice: (value: string) => void;
  onReselect?: (value: string) => void;
}): TemplateResult[] {
  const selectedIndex = choices.findIndex(({ value }) => value === selected);
  return choices.map(({ value, label, hint, test, details }, index) => {
    const checked = index === selectedIndex;
    const invalid = errorId !== undefined && index === Math.max(0, selectedIndex);
    const hintId = `${name}-${index}-hint`;
    return html`<label class=${boxed ? "radio-choice boxed" : "radio-choice"}>
        <input
          type="radio"
          name=${name}
          data-test=${test ?? nothing}
          value=${value}
          .checked=${checked}
          ?disabled=${disabled}
          ?required=${required}
          aria-invalid=${invalid ? "true" : nothing}
          aria-describedby=${invalid ? `${hintId} ${errorId}` : hintId}
          @click=${checked && onReselect ? () => onReselect(value) : nothing}
          @change=${checked ? nothing : () => onChoice(value)}
        />
        <span>${label} <span class="hint" id=${hintId}>${hint}</span></span> </label
      >${details ?? nothing}`;
  });
}
