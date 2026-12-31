/** One of a module's own tables that staff find a customer by. All names are SQL names, and the
 * rows of `table` are told apart by its `id` column. */
export interface ModuleSearchSource {
  readonly table: string;
  /** Columns holding text about the customer. */
  readonly words: readonly string[];
  /** Columns holding a phone number. */
  readonly phones: readonly string[];
  /** The column with the order the row became, empty until then. */
  readonly order: string;
  /** Each assignment links a module row (`row`) to a dining table (`place`). Until there is an
   * order, a table outside the profile's zones hides the whole row. */
  readonly places: { readonly table: string; readonly row: string; readonly place: string };
  /** The column with the department the row is for. Until the row has an order, a person limited to
   * another department finds nothing by its words or phones when it is at no table. */
  readonly department: string;
  /** The sales paid towards a row before it became an order: `row` holds the row's id, `sale` the
   * sale's. */
  readonly deposits: { readonly table: string; readonly row: string; readonly sale: string };
}
