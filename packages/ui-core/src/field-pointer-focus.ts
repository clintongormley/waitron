// Text controls can match :focus-visible after a pointer press because they accept typing.
// This function also runs inline on box forms, so it only closes over its own state.
export function trackFieldPointerFocus(): void {
  let pointerField: HTMLInputElement | HTMLTextAreaElement | undefined;
  const clear = () => {
    pointerField?.removeAttribute("data-pointer-focus");
    pointerField?.removeEventListener("blur", clear);
    pointerField = undefined;
  };
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.composedPath()[0];
      if (!(target instanceof Element)) return;
      const field = target.closest("label")?.control ?? target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
      clear();
      pointerField = field;
      field.setAttribute("data-pointer-focus", "");
      field.addEventListener("blur", clear);
    },
    true,
  );
  document.addEventListener("keydown", clear, true);
}
