/** Every check once the form's action was pressed; before that, only a typed amount's own. */
export function shownErrors<Field extends string>(
  own: ReadonlyMap<Field, string>,
  attempted: boolean,
  amountField: Field,
  amount: string,
): Map<Field, string> {
  if (attempted) return new Map(own);
  const error = own.get(amountField);
  return error === undefined || amount.trim() === "" ? new Map() : new Map([[amountField, error]]);
}
