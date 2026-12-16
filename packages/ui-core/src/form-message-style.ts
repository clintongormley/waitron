/**
 * The look of a form's one message about a failed submission, as CSS text for a shadow root
 * (`formMessageStyles`) or a page drawn as a string: the warning sign, then the words, which wrap
 * beside it as one paragraph. A link in it that fits on a line moves to the next line whole rather
 * than breaking, at a hyphen or anywhere else; one longer than the line wraps within it, as does
 * any longer word. A container sets `--wt-form-message-margin` where its own spacing replaces the
 * line's 16 px above and 12 px below.
 */
export const FORM_MESSAGE_STYLE = `
  .form-message {
    --form-message-text: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    --form-message-sign: calc(1.25 * var(--form-message-text));
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-2);
    width: 100%;
    max-width: var(--wt-field-max-width);
    margin: var(--wt-form-message-margin, var(--wt-space-4) 0 var(--wt-space-3));
    color: var(--wt-color-danger);
    font-size: var(--form-message-text);
    font-weight: var(--wt-font-weight-bold);
    /* 1.35, to a whole pixel, so the line's height is whole and what scrolls past it lands on
       whole pixels. */
    line-height: round(up, calc(1.35 * var(--form-message-text)), 1px);
    text-align: start;
    text-wrap: pretty;
  }
  .form-message > [data-danger-icon] {
    flex: none;
    width: var(--form-message-sign);
    height: var(--form-message-sign);
    margin-block-start: max(0px, (1lh - var(--form-message-sign)) / 2);
  }
  .form-message > span {
    overflow-wrap: anywhere;
  }
  .form-message a {
    display: inline-block;
    overflow-wrap: anywhere;
  }
`;
