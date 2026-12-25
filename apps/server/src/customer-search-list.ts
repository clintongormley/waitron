import { DatabaseSync } from "node:sqlite";
import { setImmediate as nextTurn } from "node:timers/promises";
import { sql, type SQL } from "drizzle-orm";
import { subscribeToChanges, type Database } from "@waitron/db";
import { searchQuestion, searchWords } from "@waitron/shared";
import { SEARCH_SOURCES as sources } from "./customer-search-sources.js";
import { visitsOf } from "./customer-search-visits.js";
import { idSet } from "./find-bill-transactions.js";

const BATCH = 256;

/** Each other table a source's lines copy words from; without `lines`, the lines say so. */
const TOUCHES = sources.flatMap(({ touchedBy = [], copies }, index) => [
  ...touchedBy.map(({ table, lines }) => ({ index, table, lines })),
  ...(copies === undefined ? [] : [{ index, table: copies.table, lines: undefined }]),
]);

export type CustomerSearchState = "preparing" | "ready" | "failed";

export interface CustomerSearchList {
  /** The tables whose changes leave something to write again. */
  readonly tables: readonly string[];
  state(): CustomerSearchState;
  /** Builds the list, or writes again what changed since. A failure throws the list away. */
  refresh(signal: AbortSignal): Promise<void>;
  /** The orders holding every typed word, in no order; undefined when the list cannot answer. */
  find(text: string): Promise<string[] | undefined>;
  close(): void;
}

interface Line {
  /** Its row's number times the count of sources, plus its source's place among them. */
  readonly key: number;
  readonly id: string;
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
  /** For each of `TOUCHES`, the ids of that table's changed rows. */
  readonly touched: readonly Set<string>[];
  readonly unsubscribe: () => void;
  readonly put: (key: number, id: string, copied: string | null, line: string) => void;
  readonly remove: (key: number) => void;
  readonly keysOf: (id: string) => number[];
  /** The lines that copied words from the row `id` of the table their source `copies`. */
  readonly copiesOf: (id: string) => Line[];
  readonly holding: (word: string) => Line[];
  ready: boolean;
}

/** Each word stands after two spaces, so that a quoted one or two letters, typed after two spaces
 * as well, make a three-letter piece only at the start of a word. */
const lineOf = (texts: readonly (string | null)[]) =>
  texts
    .flatMap((text) => searchWords(text ?? ""))
    .map((word) => `  ${word}`)
    .join("");

const matchFor = (word: string) => `"${[...word].length < 3 ? "  " : ""}${word}"`;

/** The words by which staff find a customer, in memory only and apart from the venue's database.
 * A sale only leaves the ids it changed here, after it is saved. */
export function createCustomerSearchList(deps: {
  db: Database;
  /** The venue country's own, which a typed phone may or may not start with. */
  callingCode: string | undefined;
  /** A search could not be answered and the list is gone; the next `refresh` builds another. */
  searchFailed: (error: unknown) => void;
  open?: () => DatabaseSync;
  pause?: () => Promise<unknown>;
}): CustomerSearchList {
  const { db, callingCode, open = () => new DatabaseSync(":memory:"), pause = nextTurn } = deps;
  let kept: Kept | undefined;
  let failed = false;

  function begin(): Kept {
    const memory = open();
    memory.exec(`
      pragma temp_store = memory;
      create table lines (key integer primary key, id text not null, copied text);
      create index lines_id on lines (id);
      create index lines_copied on lines (copied) where copied is not null;
      create virtual table search_words using fts5(line, tokenize = 'trigram case_sensitive 1');`);
    const removeLine = memory.prepare("delete from lines where key = ?");
    const removeWords = memory.prepare("delete from search_words where rowid = ?");
    const addLine = memory.prepare("insert into lines (key, id, copied) values (?, ?, ?)");
    const addWords = memory.prepare("insert into search_words (rowid, line) values (?, ?)");
    const keysOf = memory.prepare("select key from lines where id = ?");
    const copiesOf = memory.prepare("select key, id from lines where copied = ?");
    const holding = memory.prepare(
      `select key, id from search_words join lines on key = search_words.rowid
       where search_words match ?`,
    );
    const remove = (key: number) => {
      removeWords.run(key);
      removeLine.run(key);
    };
    const noted = sources.map(() => new Set<string>());
    const touched = TOUCHES.map(() => new Set<string>());
    // Runs inside the saver's own call, so it does nothing that can fail.
    const unsubscribe = subscribeToChanges(({ resources }) => {
      const note = (ids: Set<string>, named: string) => {
        for (const { type, id } of resources) if (type === named && id !== undefined) ids.add(id);
      };
      sources.forEach(({ table, namedAs = table }, index) => {
        if (resources.some(({ type }) => type === table)) note(noted[index]!, namedAs);
      });
      TOUCHES.forEach(({ table }, index) => note(touched[index]!, table));
    });
    return {
      memory,
      noted,
      touched,
      unsubscribe,
      put(key, id, copied, line) {
        remove(key);
        addLine.run(key, id, copied);
        addWords.run(key, line);
      },
      remove,
      keysOf: (id) => (keysOf.all(id) as { key: number }[]).map(({ key }) => key),
      copiesOf: (id) => copiesOf.all(id) as unknown as Line[],
      holding: (word) => holding.all(matchFor(word)) as unknown as Line[],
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
    const { table, from = sql.identifier(table), row = table, id, words, copies } = sources[index]!;
    const place = sql`${sql.identifier(row)}.rowid`;
    const own = sql`${sql.identifier(row)}.${sql.identifier(id)}`;
    const rows = db.all<{ place: number; id: string; copied: string | null; texts: string }>(
      sql`select ${place} as place, ${own} as id, ${copies?.id ?? sql`null`} as copied,
          json_array(${sql.join([...words], sql`, `)}) as texts
        from ${from} where ${where(place, own)}`,
    );
    for (const row of rows) {
      const line = lineOf(JSON.parse(row.texts) as (string | null)[]);
      // SQLite's own row number, which an in-place VACUUM may change. The server never runs one,
      // only VACUUM INTO, which writes a copy.
      if (line !== "") list.put(row.place * sources.length + index, row.id, row.copied, line);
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
    const { index, lines } = TOUCHES[place]!;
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

  /** The visits the lines belong to, by the links saved at this moment. */
  function visitsWith(lines: readonly Line[]): string[] {
    const orders = sources.flatMap((source, index) => {
      const ids = lines.filter(({ key }) => key % sources.length === index).map(({ id }) => id);
      return ids.length === 0 ? [] : [source.orders(idSet(ids))];
    });
    if (orders.length === 0) return [];
    return db
      .all<{ id: string }>(visitsOf(sql`(${sql.join(orders, sql` union `)})`))
      .map(({ id }) => id);
  }

  function match(list: Kept, text: string): string[] {
    const found = searchQuestion(text, callingCode).flatMap(({ phone, words }) => {
      const held = phone === undefined ? [] : list.holding(phone);
      return held.length > 0 ? [held] : words.map(list.holding);
    });
    const [first = [], ...others] = found.map((lines) => new Set(visitsWith(lines)));
    return [...first].filter((id) => others.every((ids) => ids.has(id)));
  }

  return {
    tables: [...new Set([...sources, ...TOUCHES].map(({ table }) => table))],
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
