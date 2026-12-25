import { DatabaseSync } from "node:sqlite";
import { setImmediate as nextTurn } from "node:timers/promises";
import { sql, type SQL } from "drizzle-orm";
import { subscribeToChanges, type Database } from "@waitron/db";
import type { ModuleSearchSource } from "@waitron/module";
import { searchPhone, searchQuestion, searchWords } from "@waitron/shared";
import { numbered } from "./customer-search-numbers.js";
import { amountFigure, cardFigure, searchSources } from "./customer-search-sources.js";
import { visitsOf } from "./customer-search-visits.js";
import { amountSearchCents, idSet } from "./find-bill-transactions.js";

const BATCH = 256;

export type CustomerSearchState = "preparing" | "ready" | "failed";

/** Order ids, and the ids of sales that belong to no order, each under every way it was found. A
 * visit found stands in `amount`, in `withoutAmount` or in both. */
export interface CustomerSearchHits {
  /** By an order number typed in full. */
  readonly orderNumber: string[];
  /** By an invoice number typed in full, alone or after its series. */
  readonly invoiceNumber: string[];
  /** By an amount. */
  readonly amount: string[];
  /** Whether or not an amount matches too: by words, a phone, a card's digits or a number. */
  readonly withoutAmount: string[];
}

export interface CustomerSearchList {
  /** The tables whose changes leave something to write again. */
  readonly tables: readonly string[];
  state(): CustomerSearchState;
  /** Builds the list, or writes again what changed since. A failure throws the list away. */
  refresh(signal: AbortSignal): Promise<void>;
  /** The visits holding everything typed, in no order; undefined when the list cannot answer. */
  find(text: string): Promise<CustomerSearchHits | undefined>;
  close(): void;
}

interface Line {
  /** Its row's number times the count of sources, plus its source's place among them. */
  readonly key: number;
  readonly id: string;
}

interface CopiedRow {
  readonly id: string;
  readonly copied: string | null;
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
  readonly unsubscribe: () => void;
  readonly put: (key: number, row: CopiedRow, line: string) => void;
  readonly remove: (key: number) => void;
  readonly keysOf: (id: string) => number[];
  /** The lines that copied words from the row `id` of the table their source `copies`. */
  readonly copiesOf: (id: string) => Line[];
  readonly holding: (words: string) => Line[];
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
  /** Each other table a source's lines copy words from; without `lines`, the lines say so. */
  const touches = sources.flatMap(({ touchedBy = [], copies }, index) => [
    ...touchedBy.map(({ table, lines }) => ({ index, table, lines })),
    ...(copies === undefined ? [] : [{ index, table: copies.table, lines: undefined }]),
  ]);
  let kept: Kept | undefined;
  let failed = false;

  function begin(): Kept {
    const memory = open();
    memory.exec(`
      pragma temp_store = memory;
      create table lines (key integer primary key, id text not null, copied text, figure text);
      create index lines_id on lines (id);
      create index lines_copied on lines (copied) where copied is not null;
      create index lines_figure on lines (figure) where figure is not null;
      create virtual table search_words using fts5(line, tokenize = 'trigram case_sensitive 1');`);
    const removeLine = memory.prepare("delete from lines where key = ?");
    const removeWords = memory.prepare("delete from search_words where rowid = ?");
    const addLine = memory.prepare(
      "insert into lines (key, id, copied, figure) values (?, ?, ?, ?)",
    );
    const addWords = memory.prepare("insert into search_words (rowid, line) values (?, ?)");
    const keysOf = memory.prepare("select key from lines where id = ?");
    const copiesOf = memory.prepare("select key, id from lines where copied = ?");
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
    // Runs inside the saver's own call, so it does nothing that can fail.
    const unsubscribe = subscribeToChanges(({ resources }) => {
      const note = (ids: Set<string>, named: string) => {
        for (const { type, id } of resources) if (type === named && id !== undefined) ids.add(id);
      };
      sources.forEach(({ table, namedAs = table }, index) => {
        if (resources.some(({ type }) => type === table)) note(noted[index]!, namedAs);
      });
      touches.forEach(({ table }, index) => note(touched[index]!, table));
    });
    return {
      memory,
      noted,
      touched,
      unsubscribe,
      put(key, { id, copied, figure }, line) {
        remove(key);
        addLine.run(key, id, copied, figure);
        if (line !== "") addWords.run(key, line);
      },
      remove,
      keysOf: (id) => (keysOf.all(id) as { key: number }[]).map(({ key }) => key),
      copiesOf: (id) => copiesOf.all(id) as unknown as Line[],
      holding: (words) => holding.all(matchFor(words)) as unknown as Line[],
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
      copies,
    } = sources[index]!;
    const place = sql`${sql.identifier(row)}.rowid`;
    const own = sql`${sql.identifier(row)}.${sql.identifier(id)}`;
    const texts = (columns: readonly SQL[]) => sql`json_array(${sql.join([...columns], sql`, `)})`;
    const rows = db.all<CopiedRow & { place: number; words: string; phones: string }>(
      sql`select ${place} as place, ${own} as id, ${copies?.id ?? sql`null`} as copied,
          ${figure ?? sql`null`} as figure, ${texts(words)} as words, ${texts(phones)} as phones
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
    const { index, lines } = touches[place]!;
    const ids = take(list.touched[place]!, BATCH);
    const touched =
      lines === undefined
        ? ids.flatMap(list.copiesOf).filter(({ key }) => key % sources.length === index)
        : db.all<{ id: string }>(lines(idSet(ids)));
    for (const { id } of touched) list.noted[index]!.add(id);
    return true;
  }

  /** False when it was told to stop while rows were still noted. */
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

  const visitsAt = (list: Kept, cents: number) => visits(list.withFigure(amountFigure(cents)));

  /** What was typed between two spaces, by each way it can be found. */
  function matchPiece(list: Kept, typed: string, phone: readonly Line[]): CustomerSearchHits {
    const { orders, invoices, startingWith } = numbered(db, typed);
    const orderNumber = visits([], orders);
    const invoiceNumber = visits([], [], invoices);
    const cents = amountSearchCents(typed)?.cents;
    const card = /^\d{4}$/.test(typed) ? list.withFigure(cardFigure(typed)) : [];
    const words = searchWords(typed);
    // Nearly every online guest's line holds an email's last words, so it is looked for whole first.
    const email = typed.includes("@") ? list.holding(lineOf(words)) : [];
    const byWords =
      email.length > 0 ? visits(email) : inAll(words.map((word) => visits(list.holding(word))));
    const others = visits([...phone, ...card], startingWith.orders, startingWith.sales);
    return {
      orderNumber,
      invoiceNumber,
      amount: cents === undefined ? [] : visitsAt(list, cents),
      withoutAmount: [...new Set([...orderNumber, ...invoiceNumber, ...byWords, ...others])],
    };
  }

  function match(list: Kept, text: string): CustomerSearchHits {
    const pieces = searchQuestion(text, callingCode).flatMap(({ typed, phone }) => {
      const held = phone === undefined ? [] : list.holding(phone);
      if (typed.length > 1 && held.length > 0)
        return [{ orderNumber: [], invoiceNumber: [], amount: [], withoutAmount: visits(held) }];
      return typed.map((piece) => matchPiece(list, piece, held));
    });
    const found = new Set(
      inAll(pieces.map(({ amount, withoutAmount }) => [...amount, ...withoutAmount])),
    );
    const by = (way: "orderNumber" | "invoiceNumber" | "amount") => [
      ...new Set(pieces.flatMap((piece) => piece[way]).filter((id) => found.has(id))),
    ];
    // "1 234,50" is one amount, though its pieces are two.
    const whole = pieces.length > 1 ? amountSearchCents(text) : null;
    return {
      orderNumber: by("orderNumber"),
      invoiceNumber: by("invoiceNumber"),
      amount: [
        ...new Set([...by("amount"), ...(whole === null ? [] : visitsAt(list, whole.cents))]),
      ],
      withoutAmount: inAll(pieces.map(({ withoutAmount }) => withoutAmount)),
    };
  }

  return {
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
    async find(text) {
      const list = kept;
      if (!list?.ready) return undefined;
      try {
        return (await catchUp(list, () => kept === list)) ? match(list, text) : undefined;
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
