import { DatabaseSync } from "node:sqlite";
import { setImmediate as nextTurn } from "node:timers/promises";
import { sql, type SQL } from "drizzle-orm";
import { subscribeToChanges, type Database } from "@waitron/db";
import type { ModuleSearchSource } from "@waitron/module";
import { searchPhone, searchQuestion, searchWords } from "@waitron/shared";
import { numbered, type Numbered } from "./customer-search-numbers.js";
import { amountFigure, cardFigure, searchSources } from "./customer-search-sources.js";
import { visitsOf } from "./customer-search-visits.js";
import { amountSearchCents, idSet } from "./find-bill-transactions.js";
import type { ZoneScope } from "./zone-access.js";

const BATCH = 256;

export type CustomerSearchState = "preparing" | "ready" | "failed";

/** What a hit on a module's own row, a booking, gives: the visits it leads to; those and the row's
 * own id, for a caller that shows bookings; or nothing, for a person who may not see them. */
export type ModuleHits = "their_visits" | "own_ids_too" | "left_out";

interface Seen {
  readonly modules: ModuleHits;
  readonly zones: ZoneScope;
  readonly department: string | null;
}

/** Order ids, and the ids of sales that belong to no order, each under every way it was found. A
 * visit found stands in `amount`, in `withoutAmount` or in both. With `own_ids_too`, also the ids of
 * the modules' own rows. */
export interface CustomerSearchHits {
  /** By an order number typed in full. */
  readonly orderNumber: string[];
  /** By an invoice number typed in full, alone or after its series. */
  readonly invoiceNumber: string[];
  /** By amount. Callers matching totals and tenders directly need only refund visits for a single amount. */
  readonly amount: string[];
  /** Whether or not an amount matches too: by words, a phone, a card's digits or a number. */
  readonly withoutAmount: string[];
  readonly withoutCard?: string[];
}

export interface CustomerSearchList {
  /** The venue country's own, as the list reads phones. */
  readonly callingCode: string | undefined;
  /** The types a change names when it leaves something to write again. */
  readonly tables: readonly string[];
  state(): CustomerSearchState;
  /** Builds the list, or writes again what changed since. A failure throws the list away. */
  refresh(signal: AbortSignal): Promise<void>;
  /** The visits holding everything typed, in no order; undefined when the list cannot answer. With
   * `zones`, a module's row at a table outside them is left out until it has an order, and with
   * `department`, theirs, so is one at no table in another department. */
  find(
    text: string,
    modules?: ModuleHits,
    refundAmountsOnly?: boolean,
    zones?: ZoneScope,
    department?: string | null,
  ): Promise<CustomerSearchHits | undefined>;
  close(): void;
}

interface Line {
  /** Its row's number times the count of sources, plus its source's place among them. */
  readonly key: number;
  readonly id: string;
}

interface CopiedRow {
  readonly id: string;
  readonly figure: string | null;
}

/** The first `count` ids of a set, taken out of it. */
function take(ids: Set<string>, count: number): string[] {
  const taken = [...ids].slice(0, count);
  for (const id of taken) ids.delete(id);
  return taken;
}

interface Kept {
  readonly memory: DatabaseSync;
  /** For each source, the ids whose words may have changed. */
  readonly noted: readonly Set<string>[];
  /** For each of `touches`, the ids of that table's changed rows. */
  readonly touched: readonly Set<string>[];
  /** For each of `touches` with a `column`, what the lines hold of it, by its row's id. */
  readonly copied: readonly Map<string, string>[];
  readonly unsubscribe: () => void;
  readonly put: (key: number, row: CopiedRow, line: string) => void;
  readonly remove: (key: number) => void;
  readonly keysOf: (id: string) => number[];
  readonly holding: (words: string) => Line[];
  readonly refundsAt: (figure: string) => Line[];
  readonly withFigure: (figure: string) => Line[];
  ready: boolean;
}

/** Each word stands after two spaces, so that a quoted one or two letters, typed after two spaces
 * as well, make a three-letter piece only at the start of a word. */
const lineOf = (words: readonly string[]) => words.map((word) => `  ${word}`).join("");

/** The ids that stand in every one of `lists`, each once. */
function inAll(lists: readonly (readonly string[])[]): string[] {
  const [first = [], ...others] = lists.map((ids) => new Set(ids));
  return [...first].filter((id) => others.every((ids) => ids.has(id)));
}

/** For one word, or for several in a row as `lineOf` writes them. */
const matchFor = (words: string) => `"${[...words].length < 3 ? "  " : ""}${words}"`;

/** The words by which staff find a customer, in memory only and apart from the venue's database.
 * A sale only leaves the ids it changed here, after it is saved. */
export function createCustomerSearchList(deps: {
  db: Database;
  /** What the modules in use bring to be searched. */
  moduleSources: readonly ModuleSearchSource[];
  /** The venue country's own, which a typed phone may or may not start with. */
  callingCode: string | undefined;
  /** A search could not be answered and the list is gone; the next `refresh` builds another. */
  searchFailed: (error: unknown) => void;
  open?: () => DatabaseSync;
  pause?: () => Promise<unknown>;
}): CustomerSearchList {
  const { db, callingCode, open = () => new DatabaseSync(":memory:"), pause = nextTurn } = deps;
  const sources = searchSources(deps.moduleSources);
  const ofModule = ({ key }: Line) =>
    key % sources.length >= sources.length - deps.moduleSources.length;
  /** Each other table a source's lines copy words from. */
  const touches = sources.flatMap(({ touchedBy = [] }, index) =>
    touchedBy.map((touching) => ({ index, ...touching })),
  );
  let kept: Kept | undefined;
  let failed = false;

  function begin(): Kept {
    const memory = open();
    try {
      return setUp(memory);
    } catch (error) {
      memory.close();
      throw error;
    }
  }

  const readColumn = (table: string, column: string, where = sql`1`) =>
    db.all<{ id: string; value: string }>(
      sql`select id, ${sql.identifier(column)} as value from ${sql.identifier(table)}
        where ${where}`,
    );

  function setUp(memory: DatabaseSync): Kept {
    memory.exec(`
      pragma temp_store = memory;
      create table lines (key integer primary key, id text not null, figure text);
      create index lines_id on lines (id);
      create index lines_figure on lines (figure) where figure is not null;
      create virtual table search_words using fts5(line, tokenize = 'trigram case_sensitive 1');`);
    const removeLine = memory.prepare("delete from lines where key = ?");
    const removeWords = memory.prepare("delete from search_words where rowid = ?");
    const addLine = memory.prepare("insert into lines (key, id, figure) values (?, ?, ?)");
    const addWords = memory.prepare("insert into search_words (rowid, line) values (?, ?)");
    const keysOf = memory.prepare("select key from lines where id = ?");
    const refundsAt = memory.prepare("select key,id from lines where figure=? and key % ? = ?");
    const withFigure = memory.prepare("select key, id from lines where figure = ?");
    const holding = memory.prepare(
      `select key, id from search_words join lines on key = search_words.rowid
       where search_words match ?`,
    );
    const remove = (key: number) => {
      removeWords.run(key);
      removeLine.run(key);
    };
    const noted = sources.map(() => new Set<string>());
    const touched = touches.map(() => new Set<string>());
    const copied = touches.map(
      ({ table, column }) =>
        new Map(
          column === undefined ? [] : readColumn(table, column).map(({ id, value }) => [id, value]),
        ),
    );
    const setsOf = new Map<string, Set<string>[]>();
    const follow = (table: string, ids: Set<string>) =>
      setsOf.set(table, [...(setsOf.get(table) ?? []), ids]);
    sources.forEach(({ table }, index) => follow(table, noted[index]!));
    touches.forEach(({ table }, index) => follow(table, touched[index]!));
    // Runs inside the saver's own call, so it does nothing that can fail.
    const unsubscribe = subscribeToChanges(({ resources }) => {
      for (const { type, id } of resources)
        if (id !== undefined) for (const ids of setsOf.get(type) ?? []) ids.add(id);
    });
    return {
      memory,
      noted,
      touched,
      copied,
      unsubscribe,
      put(key, { id, figure }, line) {
        remove(key);
        addLine.run(key, id, figure);
        if (line !== "") addWords.run(key, line);
      },
      remove,
      keysOf: (id) => (keysOf.all(id) as { key: number }[]).map(({ key }) => key),
      holding: (words) => holding.all(matchFor(words)) as unknown as Line[],
      refundsAt: (figure) =>
        refundsAt.all(
          figure,
          sources.length,
          sources.findIndex((source) => source.table === "refunds"),
        ) as unknown as Line[],
      withFigure: (figure) => withFigure.all(figure) as unknown as Line[],
      ready: false,
    };
  }

  function discard(list: Kept): void {
    list.unsubscribe();
    if (list.memory.isOpen) list.memory.close();
    if (kept === list) kept = undefined;
  }

  /** One step: whatever `work` writes. A failed step needs no rollback, as it ends the list. */
  function write(list: Kept, work: () => void): void {
    list.memory.exec("begin");
    work();
    list.memory.exec("commit");
  }

  /** Outside every transaction, so it reads what is saved by now and holds up no writer. `where`
   * is over the row's number and the source's own id column. */
  function copyRows(list: Kept, index: number, where: (place: SQL, id: SQL) => SQL): void {
    const {
      table,
      from = sql.identifier(table),
      row = table,
      id,
      words,
      phones = [],
      figure,
    } = sources[index]!;
    const place = sql`${sql.identifier(row)}.rowid`;
    const own = sql`${sql.identifier(row)}.${sql.identifier(id)}`;
    const texts = (columns: readonly SQL[]) => sql`json_array(${sql.join([...columns], sql`, `)})`;
    const rows = db.all<CopiedRow & { place: number; words: string; phones: string }>(
      sql`select ${place} as place, ${own} as id, ${figure ?? sql`null`} as figure,
          ${texts(words)} as words, ${texts(phones)} as phones
        from ${from} where ${where(place, own)}`,
    );
    for (const row of rows) {
      const saved = (column: string) =>
        (JSON.parse(column) as (string | null)[]).filter((text) => text !== null);
      const digits = saved(row.phones).map((phone) => searchPhone(phone, callingCode));
      const line = lineOf([
        ...saved(row.words).flatMap(searchWords),
        ...digits.filter((phone) => phone !== ""),
      ]);
      // SQLite's own row number, which an in-place VACUUM may change. The server never runs one,
      // only VACUUM INTO, which writes a copy.
      if (line !== "" || row.figure !== null)
        list.put(row.place * sources.length + index, row, line);
    }
  }

  /** False when it was told to stop before the last row. */
  async function copyAll(list: Kept, goOn: () => boolean): Promise<boolean> {
    for (const [index, { table }] of sources.entries()) {
      const name = sql.identifier(table);
      let after = 0;
      for (;;) {
        await pause();
        if (!goOn()) return false;
        const last = db.get<{ place: number | null }>(
          sql`select max(rowid) as place from
            (select rowid from ${name} where rowid > ${after} order by rowid limit ${BATCH})`,
        )?.place;
        if (last == null) break;
        // So that `copied` holds what these rows are about to copy.
        while (noteTouched(list));
        write(list, () =>
          copyRows(list, index, (place) => sql`${place} > ${after} and ${place} <= ${last}`),
        );
        after = last;
      }
    }
    return true;
  }

  /** Notes the lines that copy words from the other tables' changed rows; false when there were none. */
  function noteTouched(list: Kept): boolean {
    const place = list.touched.findIndex((ids) => ids.size > 0);
    if (place === -1) return false;
    const { index, table, column, lines } = touches[place]!;
    let ids = take(list.touched[place]!, BATCH);
    if (column !== undefined) {
      const copied = list.copied[place]!;
      const changed = readColumn(table, column, sql`id in ${idSet(ids)}`).filter(
        ({ id, value }) => copied.get(id) !== value,
      );
      for (const { id, value } of changed) copied.set(id, value);
      ids = changed.map(({ id }) => id);
    }
    if (ids.length > 0)
      for (const { id } of db.all<{ id: string }>(lines(idSet(ids)))) list.noted[index]!.add(id);
    return true;
  }

  /** False when it was told to stop after one of its steps, the last included. */
  async function catchUp(list: Kept, goOn: () => boolean): Promise<boolean> {
    for (;;) {
      while (noteTouched(list));
      const index = list.noted.findIndex((ids) => ids.size > 0);
      if (index === -1) return true;
      const ids = take(list.noted[index]!, BATCH);
      write(list, () => {
        for (const id of ids)
          for (const key of list.keysOf(id)) if (key % sources.length === index) list.remove(key);
        copyRows(list, index, (_, id) => sql`${id} in ${idSet(ids)}`);
      });
      await pause();
      if (!goOn()) return false;
    }
  }

  /** The visits that the lines, orders and sales belong to, by the links saved at this moment. */
  function visits(lines: readonly Line[], orders: SQL[] = [], sales: SQL[] = []): string[] {
    const [ofOrders, ofSales] = [[...orders], [...sales]];
    sources.forEach((source, index) => {
      const ids = lines.filter(({ key }) => key % sources.length === index).map(({ id }) => id);
      if (ids.length === 0) return;
      if (source.orders) ofOrders.push(source.orders(idSet(ids)));
      if (source.sales) ofSales.push(source.sales(idSet(ids)));
    });
    if (ofOrders.length + ofSales.length === 0) return [];
    const all = (selects: SQL[]) =>
      selects.length === 0 ? idSet([]) : sql`(${sql.join(selects, sql` union `)})`;
    return db.all<{ id: string }>(visitsOf(all(ofOrders), all(ofSales))).map(({ id }) => id);
  }

  /** What the lines holding `words` give, by the caller's choice of modules and what it may see. */
  function linesWith(list: Kept, words: string, { modules, zones, department }: Seen): Line[] {
    const lines = list.holding(words);
    if (modules === "left_out") return lines.filter((line) => !ofModule(line));
    if (zones === null) return lines;
    const hidden = new Set(
      sources
        .flatMap((source, index) => {
          const ids = lines.filter(({ key }) => key % sources.length === index).map(({ id }) => id);
          return source.hidden && ids.length > 0
            ? db.all<{ id: string }>(source.hidden(idSet(ids), idSet([...zones]), department))
            : [];
        })
        .map(({ id }) => id),
    );
    return lines.filter((line) => !ofModule(line) || !hidden.has(line.id));
  }
  const visitsWith = (lines: readonly Line[], { modules }: Seen, more?: Numbered) => [
    ...visits(lines, more?.orders, more?.sales),
    ...(modules === "own_ids_too" ? lines.filter(ofModule).map(({ id }) => id) : []),
  ];

  const visitsAt = (list: Kept, cents: number, refundAmountsOnly: boolean) =>
    visits(
      refundAmountsOnly
        ? list.refundsAt(amountFigure(cents))
        : list.withFigure(amountFigure(cents)),
    );

  /** What was typed between two spaces, by each way it can be found. */
  function matchPiece(
    list: Kept,
    typed: string,
    phone: readonly Line[],
    seen: Seen,
    refundAmountsOnly = false,
  ): CustomerSearchHits {
    const { orders, invoices, startingWith } = numbered(db, typed);
    const orderNumber = visits([], orders);
    const invoiceNumber = visits([], [], invoices);
    const cents = amountSearchCents(typed)?.cents;
    const card = /^\d{4}$/.test(typed) ? list.withFigure(cardFigure(typed)) : [];
    const words = searchWords(typed);
    // An email is looked for whole: nearly every online guest's line holds its last words.
    const together = typed.includes("@") ? [lineOf(words)] : words;
    const byWords = inAll(together.map((held) => visitsWith(linesWith(list, held, seen), seen)));
    const others = visitsWith(phone, seen, startingWith);
    const withoutCard = [...new Set([...orderNumber, ...invoiceNumber, ...byWords, ...others])];
    return {
      orderNumber,
      invoiceNumber,
      amount: cents === undefined ? [] : visitsAt(list, cents, refundAmountsOnly),
      withoutAmount: card.length ? [...new Set([...withoutCard, ...visits(card)])] : withoutCard,
      ...(card.length ? { withoutCard } : {}),
    };
  }

  /** The visits that hold every one of `pieces`. */
  function allOf(pieces: readonly CustomerSearchHits[]): CustomerSearchHits {
    const found = new Set(
      inAll(pieces.map(({ amount, withoutAmount }) => [...amount, ...withoutAmount])),
    );
    const by = (way: "orderNumber" | "invoiceNumber" | "amount") => [
      ...new Set(pieces.flatMap((piece) => piece[way]).filter((id) => found.has(id))),
    ];
    return {
      orderNumber: by("orderNumber"),
      invoiceNumber: by("invoiceNumber"),
      amount: by("amount"),
      withoutAmount: inAll(pieces.map(({ withoutAmount }) => withoutAmount)),
    };
  }

  function match(
    list: Kept,
    text: string,
    seen: Seen,
    refundAmountsOnly: boolean,
  ): CustomerSearchHits {
    const question = searchQuestion(text, callingCode);
    const parts = question.map(({ typed, phone }) => {
      const held = phone === undefined ? [] : linesWith(list, phone, seen);
      if (typed.length === 1)
        return matchPiece(list, typed[0]!, held, seen, refundAmountsOnly && question.length === 1);
      const apart = allOf(typed.map((piece) => matchPiece(list, piece, [], seen)));
      return {
        ...apart,
        withoutAmount: [...new Set([...apart.withoutAmount, ...visitsWith(held, seen)])],
      };
    });
    if (parts.length === 1 && /^\d{4}$/.test(text)) return parts[0]!;
    const hits = allOf(parts);
    // "1 234,50" is one amount, though its pieces are two. What holds each piece, "1187 43.21" say,
    // was found by more than that amount.
    const whole =
      question.flatMap(({ typed }) => typed).length > 1 ? amountSearchCents(text) : null;
    if (whole === null) return hits;
    return {
      ...hits,
      amount: visitsAt(list, whole.cents, refundAmountsOnly),
      withoutAmount: [...new Set([...hits.amount, ...hits.withoutAmount])],
    };
  }

  return {
    callingCode,
    tables: [...new Set([...sources, ...touches].map(({ table }) => table))],
    state: () => (kept?.ready ? "ready" : kept === undefined && failed ? "failed" : "preparing"),
    async refresh(signal) {
      let list = kept;
      try {
        if (!list?.ready) list = kept = begin();
        const current = list;
        const goOn = () => !signal.aborted && kept === current;
        if (!current.ready) {
          if (!((await copyAll(current, goOn)) && (await catchUp(current, goOn)))) {
            discard(current);
            return;
          }
          current.ready = true;
          failed = false;
        } else await catchUp(current, goOn);
      } catch (error) {
        if (list) discard(list);
        failed = true;
        throw error;
      }
    },
    async find(
      text,
      modules = "their_visits",
      refundAmountsOnly = false,
      zones = null,
      department = null,
    ) {
      const list = kept;
      if (!list?.ready) return undefined;
      try {
        return (await catchUp(list, () => kept === list))
          ? match(list, text, { modules, zones, department }, refundAmountsOnly)
          : undefined;
      } catch (error) {
        discard(list);
        failed = true;
        deps.searchFailed(error);
        return undefined;
      }
    },
    close() {
      if (kept) discard(kept);
      failed = false;
    },
  };
}
