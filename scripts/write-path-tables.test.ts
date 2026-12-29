import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "../packages/shared/src/source-comments.js";

/**
 * The tables whose writes live only in the files `write-path-tables.json` names: venue.db's `taxpayer`, `nodes` and
 * `deployment`, `settings`, `master_keys`, `activity_log`, `invoice_corrections`, `invoice_correction_refunds`, `invoice_series`, `advance_outcomes`, `advance_places`, `bill_advances`, `bill_discounts`, `booking_advances`, `roles`, `person_roles`, `product_takeaway_vat_rates`, `takeaway_vat_corrections`, `sale_reissues`, `copied_bill_answers`, `bill_reopenings`, `returned_sale_bills` and `returned_refund_matches`, and node.db's `box`, `node_pair_link`, `node_take_failures`,
 * `node_handover_operations`, `node_handover_events` and `node_handover_restriction`.
 *
 * `packages/db/src/settings.ts` saveSettings is the one settings writer: every document passes
 * its module’s checker and revision check. `removeSettings` there deletes a document outright,
 * with no revision check; only `removePackRecord` calls it.
 *
 * `packages/db/src/activity-log.ts` owns activity_log recording and pruning; new rows pass
 * through the kind registry (packages/db/src/activity-kinds.ts).
 *
 * `packages/db/src/master-keys.ts` insertMasterKey is the one master_keys writer.
 *
 * Only booking-advance.ts records the payment place alongside the new sale.
 *
 * NOTHING BUT THIS FILE REFUSES THEM. SQLite has no roles and no grants, so the rule survives only
 * as a convention over source text, and this guard is the whole of its enforcement.
 * Read the four hedges below before trusting it.
 *
 * It is about WHICH FILE does the write, not about being a request: a request may reach these
 * tables by calling into one of the files `write-path-tables.json` names, which is where such a
 * write is allowed to live.
 *
 * It is WEAKER than "no write path touches a forbidden table", in four ways:
 *
 * 1. **It reads TEXT.** A write assembled from a variable table name, or reached through a helper
 *    that names the table somewhere this reader does not look, is invisible to it. So is any
 *    spelling the detector below does not list — it knows `insert into`, `delete from`, `truncate`,
 *    `update … set`, each optionally schema-qualified, drizzle's three builder calls on a
 *    receiver whose name looks like a database handle, and `insertInChunks` (`@waitron/db`). Comment boundaries use the shared
 *    `blankComments` reader, including its documented guesses about regular expressions; the
 *    notes on `detector` name the write spellings it gives up.
 * 2. **It judges a FILE, not a call chain.** An allowed file is allowed outright, so a request path
 *    that calls into one of them writes through it unseen.
 * 3. **It reads `<member>/src` under `apps` and `packages` only**, minus `*.test.ts` and everything
 *    under a `testing/` directory, where fixtures seed `taxpayer` and `nodes` outright. Outside the
 *    walk entirely, and so unseen: a package's `test/` directory, `apps/<app>/scripts`, and
 *    anything at a package root.
 * 4. **It checks whole-table write placement only.** Operation-specific restrictions on other
 *    tables, and restrictions to particular columns, are outside this guard.
 */

const REPO_ROOT = join(import.meta.dirname, "..");

/**
 * table -> the files allowed to write it, repo-relative. Why each entry is allowed:
 *
 *   `packages/provisioning/src/venue-apply.ts`   creates taxpayer and node rows for setup, the CLI
 *                                                and the fiscal-readiness runner. It creates
 *                                                invoice series when no module owns them.
 *   `packages/provisioning/src/taxpayer-name.ts` changes the taxpayer's legal name or registered
 *                                                address, from the dashboard's legal-name and
 *                                                registered-address routes.
 *   `packages/db/src/node-identity.ts`           stamps a node's public key, from the setup-mode
 *                                                provision route.
 *   `packages/db/src/reserved-identity.ts`       writes dormant node rows for spare join and replaces
 *                                                invoice series for restore.
 *   `packages/fiscal-verifactu/src/allocation.ts`
 *       retires and opens series in one activation.
 *   `packages/db/src/deployment.ts`              stamps the environment.
 *   `packages/node-db/src/box.ts`                writes each box column group and sweeps abandoned
 *                                                rows. Its signing writer and sweep are public;
 *                                                this file cannot check their callers.
 */
const ALLOWED: Record<string, readonly string[]> = JSON.parse(
  readFileSync(join(REPO_ROOT, "scripts", "write-path-tables.json"), "utf8"),
);

/** `node_pair_link` -> `nodePairLink`: the drizzle object a write names, from the SQL table name. */
function schemaObject(table: string): string {
  return table.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

/**
 * How a write of `table` is spelled; `table` may be a non-capturing group of names.
 *
 * `UPDATE` must carry its `SET`: `nodes` and `deployment` are ordinary English words, and a
 * sentence about updating nodes would otherwise read as a write. The rest are shapes reviewers
 * proved slip past a narrower reader: a schema qualification, an alias between the table and its
 * `SET`, `TRUNCATE`, a space before a builder's parenthesis, a namespace or a cast inside it.
 *
 * The builder's receiver has to look like a database handle — a name ending in `db`, `tx`, `trx`,
 * `transaction`, `conn` or `client`, or nothing at all where the call opens its line as part of a
 * chain. Without that, `cache.delete(nodes)` on an ordinary `Set` is reported as a write to the
 * `nodes` table. The cost: a real write through a handle named something else, on a line that does
 * not start with the dot, is invisible here.
 */
function detector(table: string): string {
  const object = schemaObject(table);
  const named = String.raw`(?:"?[a-z_][\w$]*"?\s*\.\s*)?"?${table}"?`;
  const statement =
    String.raw`(?:insert\s+into|delete\s+from|truncate(?:\s+table)?(?:\s+only)?)\s+${named}\b` +
    `|` +
    String.raw`\bupdate\s+(?:only\s+)?${named}(?:\s+(?:as\s+)?[a-z_$][\w$]*)?\s+set\b`;
  const handle = String.raw`(?:^|[^\w$])[\w$]*(?:db|tx|trx|transaction|conn|client)\s*\.\s*|^\s*\.\s*`;
  const builder =
    String.raw`(?:${handle})(?:insert|update|delete)\s*\(\s*` +
    String.raw`(?:[A-Za-z_$][\w$]*\s*\.\s*){0,2}${object}\s*(?:as\s+[\w$]+\s*)?[,)]`;
  const chunked =
    String.raw`\binsertInChunks\s*\(\s*[\w$.]+\s*,\s*` +
    String.raw`(?:[A-Za-z_$][\w$]*\s*\.\s*){0,2}${object}\s*(?:as\s+[\w$]+\s*)?[,)]`;
  return `${statement}|${builder}|${chunked}`;
}

const TABLES = Object.keys(ALLOWED);
/** Built once. The combined form is a cheap reject: most files match none of the tables. */
const DETECTORS = new Map(TABLES.map((table) => [table, new RegExp(detector(table), "im")]));
const ANY_TABLE = new RegExp(detector(`(?:${TABLES.join("|")})`), "im");

/**
 * Does this source write `table`? A comment is not code, wherever on its line it starts. A table
 * the JSON does not list gets its detector built here, so the detector's own cases can name any.
 */
function writes(source: string, table: string): boolean {
  const found = DETECTORS.get(table) ?? new RegExp(detector(table), "im");
  return found.test(blankComments(source));
}

const SOURCE_EXTENSIONS = [".ts", ".mts", ".cts", ".tsx"];

/**
 * Production source under both roots: no suites, and nothing from a `testing/` directory.
 * Directories are pruned as the walk descends rather than filtered afterwards, because
 * `node_modules` is vast. A directory can vanish between listing its parent and reading it, so a
 * failed read is skipped rather than thrown.
 */
function sourceFiles(dir: string): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "testing" || entry.name === "node_modules" || entry.name.startsWith("."))
        continue;
      files.push(...sourceFiles(path));
      continue;
    }
    if (entry.name.includes(".test.")) continue;
    if (!SOURCE_EXTENSIONS.some((extension) => entry.name.endsWith(extension))) continue;
    // A screenshot DIRECTORY named like a source file is descended into above, so it never reaches
    // this line; a `statSync` here would throw on the race the read above is wrapped for.
    if (!entry.isFile()) continue;
    files.push(relative(REPO_ROOT, path));
  }
  return files;
}

function productionSources(): string[] {
  const files: string[] = [];
  for (const root of ["apps", "packages"]) {
    let members: string[];
    try {
      members = readdirSync(join(REPO_ROOT, root));
    } catch {
      continue;
    }
    for (const member of members) {
      files.push(...sourceFiles(join(REPO_ROOT, root, member, "src")));
    }
  }
  return files.sort();
}

const SOURCES = productionSources();
const ALLOWANCES = new Map(TABLES.map((table) => [table, new Set(ALLOWED[table])]));

describe("no source writes a listed table outside the files the JSON names", () => {
  it("finds no forbidden write", () => {
    const offenders: string[] = [];
    for (const file of SOURCES) {
      const text = blankComments(readFileSync(join(REPO_ROOT, file), "utf8"));
      if (!ANY_TABLE.test(text)) continue;
      for (const table of TABLES) {
        if (ALLOWANCES.get(table)!.has(file)) continue;
        if (DETECTORS.get(table)!.test(text)) offenders.push(`${file} writes ${table}`);
      }
    }
    expect(
      offenders,
      "This guard is the ONLY thing refusing this write: SQLite has no roles, so nothing at runtime will stop it. " +
        "A write of these tables lives only in the files scripts/write-path-tables.json names. " +
        "Move the write into one of them, or add the file to the JSON only if it is where such a write belongs, " +
        "and say why in this file's header:\n  " +
        offenders.join("\n  "),
    ).toEqual([]);
  });

  it("keeps every table whose writes live only in named files", () => {
    expect(TABLES.slice().sort()).toEqual([
      "activity_log",
      "advance_outcomes",
      "advance_places",
      "bill_advances",
      "bill_discounts",
      "bill_reopenings",
      "booking_advances",
      "box",
      "copied_bill_answers",
      "deployment",
      "invoice_correction_refunds",
      "invoice_corrections",
      "invoice_series",
      "master_keys",
      "node_handover_events",
      "node_handover_operations",
      "node_handover_restriction",
      "node_pair_link",
      "node_take_failures",
      "nodes",
      "person_roles",
      "product_takeaway_vat_rates",
      "returned_refund_matches",
      "returned_sale_bills",
      "roles",
      "sale_reissues",
      "settings",
      "takeaway_vat_corrections",
      "taxpayer",
    ]);
  });

  // Non-vacuity, end to end, and deliberately NOT a count of how many files were read: every
  // allowance must still be a file that really writes its table. If the reader broke — a regex that
  // matches nothing, a walk that returns nothing — these go quiet together and this case fails.
  it("still sees a write in every file it allows", () => {
    const silent: string[] = [];
    const found = new Set(SOURCES);
    for (const [table, allowed] of Object.entries(ALLOWED)) {
      for (const file of allowed) {
        if (!found.has(file)) silent.push(`${file} is not a production source file`);
        else if (!writes(readFileSync(join(REPO_ROOT, file), "utf8"), table)) {
          silent.push(`${file} no longer writes ${table} — delete the allowance`);
        }
      }
    }
    expect(silent).toEqual([]);
  });

  // Every allowance is under `packages/`, so the `apps/` half of the walk could return nothing and
  // every other case here would still pass.
  it("reaches both roots, and reads a whole tree rather than a corner of one", () => {
    for (const root of ["apps", "packages"]) {
      expect(SOURCES.some((file) => file.startsWith(`${root}${sep}`))).toBe(true);
    }
    // A lower bound, not a count: it fires only when the walk has genuinely stopped descending.
    expect(SOURCES.length).toBeGreaterThan(500);
  });

  it("leaves everything under a testing directory out of scope, and there is some", () => {
    expect(SOURCES.filter((file) => file.split(sep).includes("testing"))).toEqual([]);
    expect(
      readdirSync(join(REPO_ROOT, "packages", "db", "src", "testing")).some((name) =>
        name.endsWith(".ts"),
      ),
    ).toBe(true);
  });
});

describe("the detector itself", () => {
  it("ignores a multiline block comment that opens after code", () => {
    const source = "const n = 1; /*\nawait tx.insert(taxpayer).values(row);\n*/";
    expect(writes(source, "taxpayer")).toBe(false);
  });

  it.each(["/*", "//"])("reads a write after a string containing %s", (marker) => {
    const source = `const marker = "${marker}"; await tx.insert(taxpayer).values(row);`;
    expect(writes(source, "taxpayer")).toBe(true);
  });

  it("reads a write after a template line beginning with a block opener", () => {
    const source = "const marker = `\n/*\n`;\nawait tx.insert(taxpayer).values(row);";
    expect(writes(source, "taxpayer")).toBe(true);
  });

  it("reports an insert, an update, a delete and a truncate written as SQL", () => {
    expect(writes("insert into taxpayer (id) values (1)", "taxpayer")).toBe(true);
    expect(writes("update nodes set name = 'x'", "nodes")).toBe(true);
    expect(writes("delete from mirror_config where id = 1", "mirror_config")).toBe(true);
    expect(writes("truncate table taxpayer", "taxpayer")).toBe(true);
  });

  it("reports a schema-qualified write and one that aliases the table", () => {
    expect(writes("delete from public.taxpayer where id = 1", "taxpayer")).toBe(true);
    expect(writes("update deployment as d set mode = 'primary' where d.id = 1", "deployment")).toBe(
      true,
    );
    expect(writes("update nodes n set name = 'x'", "nodes")).toBe(true);
  });

  it("reports the drizzle builder, through a namespace and across a space", () => {
    expect(writes("await tx.insert(taxpayer).values(row)", "taxpayer")).toBe(true);
    expect(writes("await tx.update(schema.mirrorConfig).set(row)", "mirror_config")).toBe(true);
    expect(writes("await tx.delete(deployment)", "deployment")).toBe(true);
    expect(writes("await tx.update (deployment).set(row)", "deployment")).toBe(true);
  });

  it("reports a write through insertInChunks, across lines and through a namespace", () => {
    expect(writes("await insertInChunks(tx, taxpayer, rows);", "taxpayer")).toBe(true);
    expect(
      writes("await insertInChunks(\n  tx,\n  schema.taxpayer,\n  rows,\n);", "taxpayer"),
    ).toBe(true);
    expect(writes("await insertInChunks(tx, taxpayerNames, rows);", "taxpayer")).toBe(false);
    expect(writes("await insertInChunks(tx, saleLines, taxpayer);", "taxpayer")).toBe(false);
  });

  it("says nothing about a read", () => {
    expect(writes("select legal_name from taxpayer where id = 1", "taxpayer")).toBe(false);
    expect(writes("await tx.select().from(taxpayer)", "taxpayer")).toBe(false);
  });

  it("says nothing about prose that happens to contain the table's name", () => {
    expect(writes("update nodes in the tree before painting", "nodes")).toBe(false);
    expect(writes("await tx.insert(nodeMembership).values(row)", "nodes")).toBe(false);
  });

  it("says nothing about a comment describing a write that lives somewhere else", () => {
    expect(writes("/** stampDeployment writes via db.insert(deployment). */", "deployment")).toBe(
      false,
    );
    expect(writes("  // ... db.insert(deployment) stamps the row", "deployment")).toBe(false);
    expect(
      writes(
        "/**\n * `insert into taxpayer` happens in the provisioner\n */\nconst x = 1;",
        "taxpayer",
      ),
    ).toBe(false);
  });

  it("still reads a line of code that carries a trailing comment", () => {
    expect(
      writes("await tx.insert(taxpayer).values(row); // see the provisioner", "taxpayer"),
    ).toBe(true);
  });

  // A string literal holding a comment opener must not take the code beneath it with it.
  it("does not treat a comment opener inside a string as a comment", () => {
    const source = [
      'const start = "/*";',
      "await tx.insert(taxpayer).values(row);",
      'const end = "*/";',
    ].join("\n");
    expect(writes(source, "taxpayer")).toBe(true);
  });

  // A continuation line of an arithmetic expression starts with `*`; it is not inside a comment.
  it("reads a line that begins with an operator", () => {
    expect(writes("const n = a\n  * b;\nawait tx.insert(taxpayer).values(row);", "taxpayer")).toBe(
      true,
    );
  });

  // Each of these would otherwise fail a push that had nothing to do with a database.
  it("says nothing about a comment that follows code on its line", () => {
    expect(writes("const x = 1; // update nodes when set", "nodes")).toBe(false);
    expect(writes("const x = 1; /* insert into taxpayer (id) values (1) */", "taxpayer")).toBe(
      false,
    );
    expect(writes("function f(/* insert into taxpayer */ a) {}", "taxpayer")).toBe(false);
  });

  // `nodes` and `deployment` are names an ordinary variable carries, so a builder call is only read
  // as a write when its receiver looks like a database handle, or the call opens its own line.
  it("says nothing about a collection that happens to be called nodes", () => {
    expect(writes("this.cache.delete(nodes);", "nodes")).toBe(false);
    expect(writes("seen.delete(deployment);", "deployment")).toBe(false);
    expect(writes("await deps.ownerDb.insert(nodes).values(row);", "nodes")).toBe(true);
    expect(writes("  .insert(mirrorConfig)\n  .values(row)", "mirror_config")).toBe(true);
  });

  it("reports a namespaced or cast builder argument", () => {
    expect(writes("await tx.insert(schema.core.taxpayer).values(row)", "taxpayer")).toBe(true);
    expect(writes("await tx.insert(taxpayer as never).values(row)", "taxpayer")).toBe(true);
  });

  it("reports a write qualified by a schema that is not public", () => {
    expect(writes("insert into sync.taxpayer (id) values (1)", "taxpayer")).toBe(true);
  });

  // The reader keeps a URL's `//` rather than cutting the line there: a write can follow it.
  it("does not read a URL inside a string as a comment", () => {
    expect(
      writes('const url = "https://x/y"; await tx.insert(taxpayer).values(row);', "taxpayer"),
    ).toBe(true);
  });
});

describe("the combined table detector", () => {
  it("accepts every listed SQL and builder name", () => {
    for (const table of TABLES) {
      expect(ANY_TABLE.test(blankComments(`INSERT INTO ${table}`)), table).toBe(true);
      expect(
        ANY_TABLE.test(blankComments(`database()\n  .insert(${schemaObject(table)})`)),
        table,
      ).toBe(true);
    }
  });

  it("refuses prose, other names, ordinary collection calls, reads and comments", () => {
    for (const source of [
      "update nodes in the tree before painting",
      "await tx.insert(nodeMembership).values(row)",
      "this.cache.delete(nodes);",
      "select legal_name from taxpayer where id = 1",
      "  // ... db.insert(deployment) stamps the row",
    ]) {
      expect(ANY_TABLE.test(blankComments(source)), source).toBe(false);
    }
  });
});
