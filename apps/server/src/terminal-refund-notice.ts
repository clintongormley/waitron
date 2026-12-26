import { eq } from "drizzle-orm";
import { persons, type Database, type Transaction } from "@waitron/db";
import { readBillBalance } from "./bill-balance.js";
import { optionalMoney } from "./bill-payments-api.js";

type Notice = { receipt: string; person: string; name: string; amount: string; until: number };
const active = new WeakMap<Database, Map<string, Notice>>();

export async function terminalNotice(
  db: Database,
  tx: Transaction,
  person: string,
  target: { bill: string } | { sale: string },
  value: unknown,
) {
  const receipt =
    "sale" in target
      ? target.sale
      : ((await readBillBalance(tx, target.bill, { now: null })).saleId ?? target.bill);
  const amount = value === null ? null : optionalMoney(value, "amount");
  const notices = active.get(db) ?? new Map<string, Notice>();
  active.set(db, notices);
  const key = receipt + ":" + person;
  const now = performance.now();
  for (const [id, entry] of notices) if (entry.until <= now) notices.delete(id);
  if (amount === null) notices.delete(key);
  else if (amount !== undefined) {
    const [staff] = await tx
      .select({ name: persons.displayName })
      .from(persons)
      .where(eq(persons.id, person));
    notices.set(key, { receipt, person, name: staff!.name, amount, until: now + 600_000 });
  }
  for (const entry of notices.values()) {
    if (entry.receipt === receipt && entry.person !== person)
      return { notice: { name: entry.name, amount: entry.amount } };
  }
  return { notice: null };
}
