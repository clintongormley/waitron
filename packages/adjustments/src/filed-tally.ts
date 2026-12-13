import { filedRowKey } from "./filed-rows.js";

export interface TallyMember<R> {
  row: R;
  quantity: number;
}

/** A dish as the tally counts it: the dish and the extras it files with. */
export interface TalliedDish<R> {
  dish: TallyMember<R>;
  extras: readonly TallyMember<R>[];
}

/** The keys {@link groupFiledRows} is given, and what a filed row costs. */
export interface TallyParts<R> {
  dishKey: (dish: TallyMember<R>) => string | null;
  extraKey: (extra: TallyMember<R>) => string;
  /** What a filed row of `quantity` at `row`'s price costs. */
  cost: (row: R, quantity: number) => number;
}

/** A filed row: how many dishes it stands for, their quantity, and its prices. Every dish with
 * one key has the same prices and the same extras, so the first dish's stand for them all. */
interface TallyRow<R> {
  count: number;
  quantity: number;
  dish: R;
  extras: readonly TallyMember<R>[];
  /** What the row costs, once a change has needed it. */
  cost?: number;
}

/**
 * The rows dishes and their extras file as, counted by key, so moving a few dishes re-costs only
 * their rows. Its changes, summed from empty, are what {@link groupFiledRows} rows of the same
 * dishes cost.
 */
export class FiledTally<R extends object> {
  readonly #parts: TallyParts<R>;
  readonly #rows = new Map<string, TallyRow<R>>();
  readonly #held = new Map<R, { key: string; quantity: number }>();
  #alone = 0;

  constructor(parts: TallyParts<R>) {
    this.#parts = parts;
  }

  /** What the rows' cost changes by once `leaving`, dishes counted here, leave their rows and
   * `joining` join theirs. */
  costChange(leaving: Iterable<R>, joining: readonly TalliedDish<R>[]): number {
    let change = 0;
    this.#change([...leaving], joining).rows.forEach((row, key) => {
      const had = this.#rows.get(key);
      change += this.#cost(row) - (had === undefined ? 0 : (had.cost ??= this.#cost(had)));
    });
    return change;
  }

  /** Makes that change. */
  move(leaving: Iterable<R>, joining: readonly TalliedDish<R>[]): void {
    const gone = [...leaving];
    const { rows, keys } = this.#change(gone, joining);
    for (const dish of gone) this.#held.delete(dish);
    joining.forEach(({ dish }, at) =>
      this.#held.set(dish.row, { key: keys[at]!, quantity: dish.quantity }),
    );
    rows.forEach((row, key) =>
      row.count === 0 ? this.#rows.delete(key) : this.#rows.set(key, row),
    );
  }

  #cost({ count, quantity, dish, extras }: TallyRow<R>): number {
    const { cost } = this.#parts;
    return extras.reduce(
      (sum, extra) => sum + cost(extra.row, count * extra.quantity),
      cost(dish, quantity),
    );
  }

  #change(leaving: readonly R[], joining: readonly TalliedDish<R>[]) {
    const rows = new Map<string, TallyRow<R>>();
    const changing = (key: string, { count, quantity, dish, extras }: TallyRow<R>) => {
      const copy = { count, quantity, dish, extras };
      rows.set(key, copy);
      return copy;
    };
    const rowAt = (key: string, { dish, extras }: TalliedDish<R>) =>
      rows.get(key) ??
      changing(
        key,
        this.#rows.get(key) ?? {
          count: 0,
          quantity: 0,
          dish: { ...dish.row },
          extras: extras.map(({ row, quantity }) => ({ row: { ...row }, quantity })),
        },
      );
    for (const dish of leaving) {
      const held = this.#held.get(dish);
      if (held === undefined) throw new RangeError("a dish leaving the tally is not counted in it");
      const { key, quantity } = held;
      const row = rows.get(key) ?? changing(key, this.#rows.get(key)!);
      row.count -= 1;
      row.quantity -= quantity;
    }
    const { dishKey, extraKey } = this.#parts;
    const keys = joining.map((joined) => {
      const own = dishKey(joined.dish);
      const key =
        own === null
          ? `alone:${(this.#alone += 1)}`
          : filedRowKey(own, joined.extras.map(extraKey));
      const row = rowAt(key, joined);
      row.count += 1;
      row.quantity += joined.dish.quantity;
      return key;
    });
    return { rows, keys };
  }
}
