import { DatabaseSync } from "node:sqlite";
import { setImmediate as nextTurn } from "node:timers/promises";
import { sql, type SQL } from "drizzle-orm";
import { subscribeToChanges, type Database } from "@waitron/db";
import { searchQuestion, searchWords } from "@waitron/shared";

const BATCH = 256;

/** A table the list copies words from, one line for each of its rows that has any. */
interface SearchSource {
  readonly table: string;
  /** The column holding the id a line stands for. */
  readonly id: string;
  /** What a change to the table calls that id. */
  readonly namedAs: string;
  /** Read over one row of the table, each a text or null. */
  readonly words: readonly SQL[];
}

const ONLINE_GUESTS: SearchSource = {
  table: "collection_schedule",
  id: "order_id",
  namedAs: "working_orders",
  words: [sql`name`, sql`email`],
};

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

interface Kept {
  readonly memory: DatabaseSync;
  /** For each source, the ids whose words may have changed. */
  readonly noted: readonly Set<string>[];
  readonly unsubscribe: () => void;
  readonly put: (key: number, id: string, line: string) => void;
  readonly remove: (key: number) => void;
  readonly keysOf: (id: string) => number[];
  readonly holding: (word: string) => string[];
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
  const sources = [ONLINE_GUESTS];
  let kept: Kept | undefined;
  let failed = false;

  function begin(): Kept {
    const memory = open();
    memory.exec(`
      pragma temp_store = memory;
      create table lines (key integer primary key, id text not null);
      create index lines_id on lines (id);
      create virtual table search_words using fts5(line, tokenize = 'trigram case_sensitive 1');`);
    const removeLine = memory.prepare("delete from lines where key = ?");
    const removeWords = memory.prepare("delete from search_words where rowid = ?");
    const addLine = memory.prepare("insert into lines (key, id) values (?, ?)");
    const addWords = memory.prepare("insert into search_words (rowid, line) values (?, ?)");
    const keysOf = memory.prepare("select key from lines where id = ?");
    const holding = memory.prepare(
      `select id from search_words join lines on key = search_words.rowid
       where search_words match ?`,
    );
    const remove = (key: number) => {
      removeWords.run(key);
      removeLine.run(key);
    };
    const noted = sources.map(() => new Set<string>());
    // Runs inside the saver's own call, so it does nothing that can fail.
    const unsubscribe = subscribeToChanges(({ resources }) =>
      sources.forEach(({ table, namedAs }, index) => {
        if (!resources.some(({ type }) => type === table)) return;
        for (const { type, id } of resources)
          if (type === namedAs && id !== undefined) noted[index]!.add(id);
      }),
    );
    return {
      memory,
      noted,
      unsubscribe,
      put(key, id, line) {
        remove(key);
        addLine.run(key, id);
        addWords.run(key, line);
      },
      remove,
      keysOf: (id) => (keysOf.all(id) as { key: number }[]).map(({ key }) => key),
      holding: (word) => (holding.all(matchFor(word)) as { id: string }[]).map(({ id }) => id),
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

  /** Outside every transaction, so it reads what is saved by now and holds up no writer. */
  function copyRows(list: Kept, index: number, where: SQL): void {
    const { table, id, words } = sources[index]!;
    const rows = db.all<{ place: number; id: string; texts: string }>(
      sql`select rowid as place, ${sql.identifier(id)} as id,
          json_array(${sql.join([...words], sql`, `)}) as texts
        from ${sql.identifier(table)} where ${where}`,
    );
    for (const row of rows) {
      const line = lineOf(JSON.parse(row.texts) as (string | null)[]);
      // SQLite's own row number, which an in-place VACUUM may change. The server never runs one,
      // only VACUUM INTO, which writes a copy.
      if (line !== "") list.put(row.place * sources.length + index, row.id, line);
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
        write(list, () => copyRows(list, index, sql`rowid > ${after} and rowid <= ${last}`));
        after = last;
      }
    }
    return true;
  }

  /** False when it was told to stop while rows were still noted. */
  async function catchUp(list: Kept, goOn: () => boolean): Promise<boolean> {
    for (;;) {
      const index = list.noted.findIndex((ids) => ids.size > 0);
      if (index === -1) return true;
      const noted = list.noted[index]!;
      const ids = [...noted].slice(0, BATCH);
      for (const id of ids) noted.delete(id);
      write(list, () => {
        for (const id of ids)
          for (const key of list.keysOf(id)) if (key % sources.length === index) list.remove(key);
        const named = sql.join(
          ids.map((id) => sql`${id}`),
          sql`, `,
        );
        copyRows(list, index, sql`${sql.identifier(sources[index]!.id)} in (${named})`);
      });
      await pause();
      if (!goOn()) return false;
    }
  }

  function match(list: Kept, text: string): string[] {
    const found = searchQuestion(text, callingCode).flatMap(({ phone, words }) => {
      const held = phone === undefined ? [] : list.holding(phone);
      return held.length > 0 ? [held] : words.map(list.holding);
    });
    const [first = [], ...others] = found.map((ids) => new Set(ids));
    return [...first].filter((id) => others.every((ids) => ids.has(id)));
  }

  return {
    tables: sources.map(({ table }) => table),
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
