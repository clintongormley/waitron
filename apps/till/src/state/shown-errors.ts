/** Every check once the form's action was pressed; before that, only the amount's own, and only
 * once it holds something or the person has typed in it, so a field they cleared is marked while
 * one nobody touched stays quiet. */
export function shownErrors<Field extends string>(
  own: ReadonlyMap<Field, string>,
  attempted: boolean,
  amountField: Field,
  amount: string,
  typed: boolean,
): Map<Field, string> {
  if (attempted) return new Map(own);
  const error = own.get(amountField);
  return error === undefined || (!typed && amount.trim() === "")
    ? new Map()
    : new Map([[amountField, error]]);
}
