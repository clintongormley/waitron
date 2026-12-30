import { reportConflict, alreadySetAside, returnedBill } from "./returned-refund-alert.js";
import { packPayments, unpackPayments, fitsRows } from "./returned-money.js";
import { sendsLines, storeReturnedLines } from "./returned-lines.js";
import { correctionsAfterTargets, indexed, issueGroups, parentsOf } from "./returned-issues.js";
import type { ReturnedRecordsOwner } from "@waitron/module";
import { sql } from "drizzle-orm";
import {
  correctivesOf,
  allocateOrderNumber,
  COVERAGE_REFUSAL,
  foldForUniqueness,
  isTipUsed,
  liveBackupQuery,
  POST_SETTLEMENT_REFUSAL,
  refusalOn,
  REOPENED_BILL_PAYMENT_REFUSAL,
  RETURNED_ISSUE_REFUSAL,
  RETURNED_REISSUE_REFUSAL,
  returnedRows,
  returnedSaleBills,
  saleReissues,
  triggerRaised,
  UNIQUE_VIOLATION,
  workingOrders,
  withRecoverableWrite,
  type Transaction,
} from "@waitron/db";
import * as found from "./handover-return-found.js";
import { refundFigure, paymentFigures } from "./handover-return-figures.js";
import { checkFiscalChains } from "./handover-chain-check.js";
import type { ChainRange } from "./handover-unreturned.js";
import { openFilingCase, openAcceptedWithErrorsCase } from "./filing-cases.js";
import { closePutRightCases } from "./refused-versions.js";
import { AppError } from "@waitron/shared";
import { CLOCK_BEHIND_MARGIN_MS } from "./clock-behind.js";
import "./errors.js";
import { paperPerson, storePaper, withPapers } from "./returned-papers.js";
import { canonicalize } from "@waitron/membership";

export { readReturnedBatch } from "./returned-batches.js";

export type ReturnRow = Record<string, string | number | null>;
export interface ReturnedOriginals {
  records: ReturnRow[];
  sales: ReturnRow[];
  devices: ReturnRow[];
  staff: ReturnRow[];
  departments: ReturnRow[];
  deliveries: ReturnRow[];
  tenders: ReturnRow[];
  refunds: ReturnRow[];
  captures: ReturnRow[];
  orders: ReturnRow[];
  settlements: ReturnRow[];
  voids: ReturnRow[];
  reissues: ReturnRow[];
}

function refundStaffIds(refund: ReturnRow) {
  return [refund.requested_by, refund.authorized_by, refund.attested_by];
}

function staffIds(sales: ReturnRow[], voids: ReturnRow[], refunds: ReturnRow[]) {
  return new Set([
    ...sales.flatMap((row) => [row.operator_id, row.authorized_by, paperPerson(row)]),
    ...voids.map((row) => row.voided_by),
    ...refunds.flatMap(refundStaffIds),
  ]);
}

function departmentIds(sales: ReturnRow[]) {
  return new Set(sales.map((row) => row.receipt_department_id));
}

function selectedRecords(select: string | readonly ChainRange[]) {
  if (typeof select === "string") return sql`node_id = ${select}`;
  // CROSS JOIN keeps ranges in the outer loop.
  return sql`id in (select picked.id from json_each(${JSON.stringify(select)}) chosen
    cross join verifactu_records picked
      on picked.node_id = json_extract(chosen.value, '$.nodeId')
      and picked.sif_id = json_extract(chosen.value, '$.sifId')
      and picked.secuencia > json_extract(chosen.value, '$.after'))`;
}

// Identity rows survive takeover, so rowid orders installations even when clocks disagree.
// This order cannot tell which of two boxes trading at once filed first.
function inFilingOrder(tx: Transaction, records: ReturnRow[]): ReturnRow[] {
  const opened = new Map(
    tx
      .all<ReturnRow>(sql`select id from verifactu_identities order by rowid`)
      .map((row, index) => [row.id, index]),
  );
  return correctionsAfterTargets(
    [...records].sort(
      (a, b) =>
        opened.get(a.sif_id)! - opened.get(b.sif_id)! || Number(a.secuencia) - Number(b.secuencia),
    ),
  );
}

export async function readReturnedOriginals(
  tx: Transaction,
  select: string | readonly ChainRange[],
): Promise<ReturnedOriginals> {
  const chosen = selectedRecords(select);
  const saleIds = sql`(with recursive parents(id) as (
    select sale_id from verifactu_records where ${chosen}
    union select s.corrects_sale_id from sales s join parents p on p.id = s.id
      where s.corrects_sale_id is not null
    union select s.credits_sale_id from sales s join parents p on p.id = s.id
      where s.credits_sale_id is not null
    union select s.repeats_sale_id from sales s join parents p on p.id = s.id
      where s.repeats_sale_id is not null
  ) select id from parents)`;
  // The box that takes over files a late refund this one had not filed.
  const refunds = tx
    .all<ReturnRow>(
      sql`select *, case when late_refund_of is not null and not exists
      (select 1 from invoice_correction_refunds l join invoice_corrections c
        on c.id = l.invoice_correction_id where l.tender_refund_id = refunds.id and c.state = 'filed')
      then 1 end as unfiled from refunds
    where sale_id in ${saleIds} and (state <> 'failed' or exists
      (select 1 from refunds late where late.late_refund_of=refunds.id))
    order by late_refund_of is not null, id`,
    )
    .map(({ unfiled, ...row }) => (unfiled ? { ...row, unfiled } : row));
  const captures = tx.all<ReturnRow>(sql`select p.* from payments p where exists (
    select 1 from refunds r where r.sale_id in ${saleIds}
      and r.state = 'pending' and r.provider = p.provider and r.provider_payment_ref = p.payment_ref
  ) order by p.id`);
  const orders = tx.all<ReturnRow>(sql`select * from working_orders where id in (
    select p.working_order_id from payments p join refunds r
      on r.provider = p.provider and r.provider_payment_ref = p.payment_ref
    where r.sale_id in ${saleIds} and r.state = 'pending'
  ) order by id`);
  const records = inFilingOrder(
    tx,
    tx.all<ReturnRow>(sql`select * from verifactu_records where ${chosen}`),
  );
  // A sale from another box is stored without its bill: returned_sale_bills names it when this box
  // held it, for the next box to link its own copy. A correction's bill is named by its reopening.
  const bills = new Map(
    tx
      .all<ReturnRow>(
        sql`select sale_id, working_order_id from returned_sale_bills where sale_id in ${saleIds}
          union all select corrective_sale_id, working_order_id from bill_reopenings
            where corrective_sale_id in ${saleIds}`,
      )
      .map((row) => [row.sale_id, row.working_order_id]),
  );
  const plainSales = tx
    .all<ReturnRow>(sql`select * from sales where id in ${saleIds} order by id`)
    .map((sale) => ({
      ...sale,
      working_order_id: sale.working_order_id ?? bills.get(sale.id) ?? null,
    }));
  const sales = withPapers(tx, plainSales);
  const dishes = indexed(
    tx.all<ReturnRow>(sql`select l.* from sale_lines l join sales s on s.id = l.sale_id
    where l.sale_id in ${saleIds} and ${sendsLines}
    order by l.sale_id, l.line_no`),
    "sale_id",
  );
  for (const sale of sales) {
    const lines = dishes.get(sale.id);
    if (lines) sale.lines = JSON.stringify(lines);
  }
  const devices = tx.all<ReturnRow>(sql`select * from devices where id in (
    select device_id from verifactu_records where ${chosen}
    union select device_id from sales where id in ${saleIds}
    union select device_id from refunds where sale_id in ${saleIds} and state <> 'failed'
    union select p.device_id from payments p join refunds r
      on r.provider = p.provider and r.provider_payment_ref = p.payment_ref
      where r.sale_id in ${saleIds} and r.state = 'pending'
    union select o.device_id from working_orders o join payments p on p.working_order_id = o.id
      join refunds r on r.provider = p.provider and r.provider_payment_ref = p.payment_ref
      where r.sale_id in ${saleIds} and r.state = 'pending'
  ) order by id`);
  const deliveries = tx.all<ReturnRow>(sql`select e.registro_id, e.estado, e.intentos,
    e.proximo_intento_en, e.incidencia, e.technical_incidence, e.csv, e.codigo_error,
    e.mensaje_error, e.enviado_en, e.confirmado_en, e.reconciled_resubmit_at
    from verifactu_submissions e
    join verifactu_records r on r.id = e.registro_id
    where ${chosen} order by e.registro_id`);
  const tenders = tx.all<ReturnRow>(
    sql`select * from tenders where sale_id in ${saleIds} order by id`,
  );
  const settlements = tx.all<ReturnRow>(
    sql`select * from sale_settlements where sale_id in ${saleIds} order by id`,
  );
  const voids = tx.all<ReturnRow>(
    sql`select * from sale_voids where sale_id in ${saleIds} order by id`,
  );
  const staff = tx.all<ReturnRow>(sql`
    select id, display_name as displayName from persons
    where id in (select value from json_each(${JSON.stringify([...staffIds(sales, voids, refunds)])}))
    order by id`);
  const departments = tx.all<ReturnRow>(sql`
    select id, name as departmentName from departments
    where id in (select value from json_each(${JSON.stringify([...departmentIds(sales)])}))
    order by id`);
  // The swap files the credit just before the full invoice, on one chain, so a return holding the
  // full invoice's record holds the credit's too, or the receiver already does.
  const reissues = tx.all<ReturnRow>(sql`select * from sale_reissues
    where invoice_sale_id in ${saleIds} order by id`);
  return {
    records,
    sales,
    devices,
    staff,
    departments,
    deliveries,
    tenders,
    refunds,
    captures,
    orders,
    settlements,
    voids,
    reissues,
  };
}

function withoutLines(row: ReturnRow) {
  const sale = { ...row };
  delete sale.lines;
  return sale;
}

async function insertRow(tx: Transaction, table: string, row: ReturnRow) {
  const entries = Object.entries(row);
  await tx.execute(sql`insert into ${sql.identifier(table)}
    (${sql.join(
      entries.map(([key]) => sql.identifier(key)),
      sql`, `,
    )})
    values (${sql.join(
      entries.map(([, value]) => sql`${value}`),
      sql`, `,
    )})`);
}

/** Inserts a row, and in `returned_rows` when it arrived. */
async function insertReturned(tx: Transaction, now: Date, table: string, row: ReturnRow) {
  await insertRow(tx, table, row);
  await tx.insert(returnedRows).values({ rowId: String(row.id), returnedAt: now.toISOString() });
}

function held(tx: Transaction, table: string, id: ReturnRow[string], key = "id") {
  return tx.all<ReturnRow>(sql`select * from ${sql.identifier(table)}
    where ${sql.identifier(key)} = ${id}`)[0];
}

function kept(tx: Transaction, table: string, id: ReturnRow[string]) {
  return held(tx, table, id) ? id! : null;
}

function matchesReturn(tx: Transaction, table: string, row: ReturnRow) {
  const own = held(tx, table, row.id);
  if (!own) return table === "refunds" && found.heldAnotherWay(tx, row);
  const pending = table === "refunds" && row.state === "pending";
  return (
    canonicalize(found.normalized(table, own, pending)) ===
    canonicalize(found.normalized(table, row, pending))
  );
}

function paymentComparison(
  tx: Transaction,
  sourceNodeId: string,
  returned: ReturnedOriginals,
  sale: ReturnRow,
  allowedIds: ReadonlySet<ReturnRow[string]>,
) {
  const forSale = (rows: ReturnRow[]) =>
    rows
      .filter((row) => row.sale_id === sale.id)
      .sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
  const incoming = {
    tenders: forSale(returned.tenders).map((row) => found.normalized("tenders", row)),
    settlements: forSale(returned.settlements),
    refunds: forSale(returned.refunds),
  };
  const own = {
    tenders: tx
      .all<ReturnRow>(sql`select * from tenders where sale_id = ${sale.id} order by id`)
      .map((row) => found.normalized("tenders", row)),
    settlements: tx.all<ReturnRow>(
      sql`select * from sale_settlements where sale_id = ${sale.id} order by id`,
    ),
    // The sender's failed cancellation travels separately from its invoice.
    refunds: tx.all<ReturnRow>(sql`select * from refunds where sale_id = ${sale.id}
      and not (state='failed' and node_id=${sourceNodeId} and method='card' and provider is 'sumup'
        and exists (select 1 from collection_schedule c where c.order_id=${sale.working_order_id}
          and c.cancelled_at=refunds.created_at)) order by id`),
  };
  const records = forSale(returned.records);
  const original =
    matchesReturn(tx, "sales", sale) &&
    records.length > 0 &&
    sale.node_id === sourceNodeId &&
    records.every((row) => row.node_id === sourceNodeId && allowedIds.has(row.id));
  const senderSale =
    original &&
    !forSale(returned.captures).length &&
    !returned.orders.some((row) => row.id === sale.working_order_id);
  const eligible =
    senderSale &&
    incoming.refunds.every((row) => row.state === "completed") &&
    own.refunds.every(
      (row) =>
        row.state === "completed" ||
        (row.state === "failed" &&
          incoming.refunds.some(
            (other) =>
              other.id === row.id &&
              other.tender_id === row.tender_id &&
              other.node_id === row.node_id,
          )),
    );
  return { incoming, own, senderSale, eligible, original };
}

async function restoreStaff(
  tx: Transaction,
  staff: ReturnRow[],
  id: ReturnRow[string],
  createdAt: string,
) {
  if (id === null || held(tx, "persons", id)) return;
  const name = staff.find((person) => person.id === id)?.displayName;
  if (typeof name !== "string" || name.length === 0)
    throw new AppError("fiscal.return_invalid", { reason: "missing staff metadata" });
  await insertRow(tx, "persons", {
    id,
    display_name: name,
    display_name_folded: foldForUniqueness(name),
    status: "suspended",
    created_at: createdAt,
  });
}

export async function receiveReturnedOriginals(
  tx: Transaction,
  sourceNodeId: string,
  returned: ReturnedOriginals,
  now: Date,
  owner: ReturnedRecordsOwner = { own: {} },
): Promise<{ complete: boolean; refusal?: "fiscal.return_record_clash" }> {
  return withRecoverableWrite(
    tx,
    () => storeBatch(tx, sourceNodeId, returned, now, owner),
    (error) => {
      if (
        triggerRaised(error, RETURNED_ISSUE_REFUSAL) ||
        triggerRaised(error, RETURNED_REISSUE_REFUSAL)
      )
        return { complete: false };
      throw error;
    },
  );
}

async function storeBatch(
  tx: Transaction,
  sourceNodeId: string,
  returned: ReturnedOriginals,
  now: Date,
  owner: ReturnedRecordsOwner,
): Promise<{ complete: boolean; refusal?: "fiscal.return_record_clash" }> {
  const others = owner.others;
  if (!returnBatchFits(returned))
    throw new AppError("fiscal.return_invalid", { reason: "batch exceeds bounds" });
  returned = unpackPayments(returned);
  const { counted, refunds: split, unfiled } = found.splitRefunds(returned.refunds);
  // The payment a used tip made does not come back with its refund, so on a receipt of this box's own
  // bill, or of a payment taken off one, only this box's own use of the tip counts. A receipt that
  // came back names no bill, whenever it arrived.
  const refunds = split.filter(
    (row) =>
      !isTipUsed({ fingerprint: String(row.fingerprint) }) ||
      held(tx, "refunds", row.id) ||
      (!held(tx, "sales", row.sale_id)?.working_order_id && !row.kept_tip_amount),
  );
  returned = { ...returned, refunds };
  if (
    returned.refunds.some((row) => row.state !== "completed" && row.state !== "pending") ||
    returned.orders.some((row) => !workingOrders.status.enumValues.includes(row.status as never))
  )
    throw new AppError("fiscal.return_invalid", { reason: "invalid refund or order state" });
  for (const sale of returned.sales) {
    if (
      !held(tx, "nodes", sale.node_id) ||
      held(tx, "invoice_series", sale.series_id)?.node_id !== sale.node_id
    )
      throw new AppError("fiscal.return_invalid", { reason: "missing sale metadata" });
  }
  for (const record of returned.records) {
    if (
      others &&
      (record.node_id === sourceNodeId ||
        record.node_id === others.destinationNodeId ||
        held(tx, "verifactu_identities", record.sif_id)?.node_id !== record.node_id)
    )
      throw new AppError("fiscal.return_invalid", { reason: "another box's record metadata" });
    if (
      !others &&
      (record.node_id !== sourceNodeId ||
        held(tx, "verifactu_identities", record.sif_id)?.node_id !== sourceNodeId)
    )
      throw new AppError("fiscal.return_invalid", { reason: "missing record metadata" });
    const recordAt = String(record.fecha_hora_huso_gen_registro);
    if (Date.parse(recordAt) > now.getTime() + CLOCK_BEHIND_MARGIN_MS)
      throw new AppError("fiscal.return_clock_ahead", { recordAt, clockAt: now.toISOString() });
  }
  const allowed: ReturnRow[] = [];
  const allowedIds = new Set<ReturnRow[string]>();
  const allowedPositions = new Set<string>();
  const blocked = new Set<ReturnRow[string]>();
  const withheld = new Set<ReturnRow[string]>();
  for (const record of inFilingOrder(tx, returned.records)) {
    if (blocked.has(record.node_id) || withheld.has(record.node_id)) continue;
    const own = held(tx, "verifactu_records", record.id);
    const [collision] = tx.all<ReturnRow>(sql`select * from verifactu_records where
      (node_id = ${record.node_id} and secuencia = ${record.secuencia}) or
      (${record.corrects_registro_id} is not null and corrects_registro_id = ${record.corrects_registro_id}) or
      (${record.corrects_registro_id} is null and corrects_registro_id is null and
        id_emisor_factura = ${record.id_emisor_factura} and num_serie_factura = ${record.num_serie_factura}
        and fecha_expedicion_factura = ${record.fecha_expedicion_factura}
        and tipo_registro = ${record.tipo_registro}
        and (tipo_registro = 'alta' or node_id = ${record.node_id})) limit 1`);
    const conflict = own
      ? canonicalize(own) !== canonicalize(record)
        ? own
        : undefined
      : collision;
    const previous = Number(record.secuencia) - 1;
    // A clash in an earlier batch can leave a gap that would fail the chain check.
    const gap =
      others &&
      previous > 0 &&
      !allowedPositions.has(`${record.node_id}\n${previous}`) &&
      tx.all(sql`select 1 from verifactu_records
        where node_id = ${record.node_id} and secuencia = ${previous}`).length === 0;
    if (conflict || gap) blocked.add(record.node_id);
    else if (
      others &&
      record.corrects_registro_id !== null &&
      !allowedIds.has(record.corrects_registro_id) &&
      !held(tx, "verifactu_records", record.corrects_registro_id)
    )
      withheld.add(record.node_id);
    else {
      allowed.push(record);
      allowedIds.add(record.id);
      allowedPositions.add(`${record.node_id}\n${Number(record.secuencia)}`);
    }
  }
  const needed = new Set(allowed.map((row) => row.sale_id));
  for (const id of needed)
    for (const parent of parentsOf(returned.sales.find((row) => row.id === id))) needed.add(parent);
  for (const device of returned.devices) {
    if (held(tx, "devices", device.id)) continue;
    const [profile] = tx.all<ReturnRow>(sql`select id from device_profiles order by id limit 1`);
    await insertRow(tx, "devices", {
      id: device.id!,
      label: device.label!,
      device_profile_id: profile!.id!,
      token_hash: "",
      active: 0,
      deleted_at: now.toISOString(),
      enrolled_at: now.toISOString(),
    });
  }
  const inSavepoint = (write: (part: Transaction) => Promise<void>) => tx.transaction(write);
  const rejectedGroups = new Set<string>();
  const setAside = new Set<string>();
  const resolvedRefunds = new Set<ReturnRow>();
  let saleRowsDiffer = false;
  const ordered = salesInFilingOrder(returned.sales, allowed);
  const retried = new Set<ReturnRow>();
  for (const sale of ordered) {
    if (!held(tx, "sales", sale.id)) {
      const createdAt = now.toISOString();
      for (const person of [sale.operator_id, sale.authorized_by, paperPerson(sale)])
        await restoreStaff(tx, returned.staff, person, createdAt);
      const id = sale.receipt_department_id;
      if (id !== null && !held(tx, "departments", id)) {
        const name = returned.departments.find(
          (department) => department.id === id,
        )?.departmentName;
        if (typeof name !== "string" || typeof sale.receipt_trading_name !== "string")
          throw new AppError("fiscal.return_invalid", { reason: "missing department metadata" });
        await insertRow(tx, "departments", {
          id,
          name,
          trading_name: sale.receipt_trading_name,
          active: 0,
          is_default: 0,
          created_at: createdAt,
        });
      }
      const { paper, ...stored } = withoutLines(sale);
      await insertReturned(tx, now, "sales", { ...stored, working_order_id: null });
      if (paper) await storePaper(tx, { ...JSON.parse(String(paper)), saleId: sale.id });
      const billId = kept(tx, "working_orders", sale.working_order_id);
      if (billId !== null)
        await tx
          .insert(returnedSaleBills)
          .values({ saleId: String(sale.id), workingOrderId: String(billId) });
    }
    const recordDifference = owner.own?.recordDifference;
    const comparison =
      recordDifference && paymentComparison(tx, sourceNodeId, returned, sale, allowedIds);
    if (comparison?.original && alreadySetAside(tx, sale)) {
      setAside.add(String(sale.id));
      continue;
    }
    const disputedRefunds: [ReturnRow, ReturnRow?][] = [];
    const applyRefunds = async (paymentTx: Transaction, rows: ReturnRow[]) => {
      for (const refund of rows) {
        const existing = held(paymentTx, "refunds", refund.id);
        const first = counted.find((r) => r.id === refund.late_refund_of);
        if (!existing && found.lateHere(paymentTx, refund, first)) {
          resolvedRefunds.add(refund);
          continue;
        }
        const conflict =
          existing ??
          comparison?.own.refunds.find((row) => row.submission_id === refund.submission_id);
        if (
          comparison?.senderSale &&
          conflict &&
          conflict.sale_id === sale.id &&
          (comparison.eligible || (!existing && found.repeatedOffCard(paymentTx, refund)))
        ) {
          const bothDrawers =
            !existing &&
            refund.drawer_opened_at &&
            conflict.drawer_opened_at &&
            conflict.node_id !== refund.node_id;
          if (bothDrawers || !matchesReturn(paymentTx, "refunds", refund))
            disputedRefunds.push([refund, conflict]);
        } else if (!existing && !(await found.matchedHere(paymentTx, refund))) {
          for (const id of refundStaffIds(refund))
            await restoreStaff(paymentTx, returned.staff, id, now.toISOString());
          if (refund.late_refund_of) {
            if (!held(paymentTx, "refunds", refund.late_refund_of)) {
              if (first) {
                for (const id of refundStaffIds(first))
                  await restoreStaff(paymentTx, returned.staff, id, now.toISOString());
                await insertRow(paymentTx, "refunds", first);
              } else {
                disputedRefunds.push([refund]);
                refund.late_refund_of = null;
              }
            } else if (first?.provider_refund_ref)
              paymentTx.run(sql`update refunds set provider_refund_ref=${first.provider_refund_ref}, provider_status='pending'
                where id=${first.id} and state='failed' and provider_refund_ref is null and attested_by is not null`);
          }
          // A refund still under way counts when this box hears its answer.
          if (refund.state === "completed" && !unfiled.has(refund.id))
            await insertReturned(paymentTx, now, "refunds", refund);
          else await insertRow(paymentTx, "refunds", refund);
        }
      }
    };
    const reportRefunds = async () => {
      if (recordDifference)
        for (const [refund, local] of disputedRefunds) {
          resolvedRefunds.add(refund);
          await recordDifference({
            saleId: String(sale.id),
            differenceKey: `refund:${refund.id}`,
            oldBox: [refundFigure(refund)],
            newBox: local ? [refundFigure(local)] : [],
          });
        }
    };
    const rejectGroup = async () => {
      if (!recordDifference || !comparison?.eligible) return;
      const { incoming, own } = comparison;
      const shared = new Set(
        incoming.tenders.filter((row) => matchesReturn(tx, "tenders", row)).map((row) => row.id),
      );
      const disputed = incoming.refunds.filter((row) => !shared.has(row.tender_id));
      for (const row of disputed) resolvedRefunds.add(row);
      await applyRefunds(
        tx,
        incoming.refunds.filter((row) => shared.has(row.tender_id)),
      );
      const separate = (rows: ReturnRow[]) => rows.filter((row) => !shared.has(row.id));
      const oldBox = paymentFigures({ tenders: separate(incoming.tenders), refunds: disputed });
      const newBox = paymentFigures({
        tenders: separate(own.tenders),
        refunds: own.refunds.filter((row) => !shared.has(row.tender_id)),
      });
      if (oldBox.length || newBox.length)
        await recordDifference({
          saleId: String(sale.id),
          differenceKey: "payment",
          oldBox,
          newBox,
        });
      rejectedGroups.add(String(sale.id));
    };
    if (
      recordDifference &&
      comparison?.eligible &&
      (["tenders", "settlements"] as const).some((key) =>
        comparison.incoming[key].some(
          (row) =>
            comparison.own[key].some((local) => local.id === row.id) &&
            !matchesReturn(tx, key === "tenders" ? "tenders" : "sale_settlements", row),
        ),
      )
    ) {
      await rejectGroup();
      await reportRefunds();
      continue;
    }
    try {
      await inSavepoint(async (paymentTx) => {
        for (const tender of returned.tenders.filter((row) => row.sale_id === sale.id)) {
          if (!held(paymentTx, "tenders", tender.id))
            await insertReturned(paymentTx, now, "tenders", {
              ...tender,
              bill_payment_id: kept(paymentTx, "bill_payments", tender.bill_payment_id),
            });
        }
        for (const settlement of returned.settlements.filter((row) => row.sale_id === sale.id)) {
          if (!held(paymentTx, "sale_settlements", settlement.id)) {
            // Only an invoice sold on a bill closes one: a deposit's or a correction's does not.
            const closesBill = sale.working_order_id !== null && sale.corrects_sale_id === null;
            if (closesBill) await insertReturned(paymentTx, now, "sale_settlements", settlement);
            else await insertRow(paymentTx, "sale_settlements", settlement);
          }
        }
        for (const capture of returned.captures.filter((row) => row.sale_id === sale.id)) {
          const order = returned.orders.find((row) => row.id === capture.working_order_id)!;
          if (!held(paymentTx, "working_orders", capture.working_order_id)) {
            const party =
              paymentTx.all(sql`select 1 from working_orders
                where party_id = ${order.party_id} and bill_number = ${order.bill_number}`)
                .length === 0
                ? kept(paymentTx, "parties", order.party_id)
                : null;
            const context =
              held(paymentTx, "floor_zones", order.zone_id) &&
              held(paymentTx, "departments", order.department_id);
            await insertRow(paymentTx, "working_orders", {
              ...order,
              order_number: held(paymentTx, "working_orders", order.order_number, "order_number")
                ? await allocateOrderNumber(paymentTx)
                : order.order_number!,
              merged_into_bill_id: kept(paymentTx, "working_orders", order.merged_into_bill_id),
              party_id: party,
              bill_number: party === null ? null : order.bill_number!,
              delivery_table_id: kept(paymentTx, "dining_tables", order.delivery_table_id),
              editor_id: kept(paymentTx, "persons", order.editor_id),
              zone_id: context ? order.zone_id! : null,
              department_id: context ? order.department_id! : null,
              service_mode: context ? order.service_mode! : null,
              items_paid_from: kept(paymentTx, "working_orders", order.items_paid_from),
              // This copy only carries the refund, without the bill's dishes or kitchen tickets.
              status: "settled",
              settled_at: order.settled_at ?? capture.settled_at!,
              kitchen_ticketed: 0,
              // working_orders_reopened_from_insert refuses any inserted link.
              reopened_from: null,
            });
          }
          if (!held(paymentTx, "payments", capture.id))
            await insertRow(paymentTx, "payments", {
              ...capture,
              reader_id: kept(paymentTx, "card_readers", capture.reader_id),
              bill_payment_id: kept(paymentTx, "bill_payments", capture.bill_payment_id),
            });
        }
        await applyRefunds(
          paymentTx,
          returned.refunds.filter((row) => row.sale_id === sale.id),
        );
      });
    } catch (error) {
      if (comparison?.original && triggerRaised(error, COVERAGE_REFUSAL)) {
        // A credit may follow the sale in filing order but precede payment.
        if (!retried.has(sale)) {
          retried.add(sale);
          ordered.push(sale);
          continue;
        }
        if (!comparison.own.tenders.length && !comparison.own.settlements.length) {
          saleRowsDiffer = true;
          continue;
        }
      }
      const refundClash = refusalOn(error, UNIQUE_VIOLATION, {
        table: "refunds",
        columns: ["sale_id", "submission_id"],
      });
      if (
        !refusalOn(error, UNIQUE_VIOLATION, { table: "tenders", columns: ["bill_payment_id"] }) &&
        !refusalOn(error, UNIQUE_VIOLATION, {
          table: "sale_settlements",
          columns: ["sale_id"],
        }) &&
        !refundClash &&
        !triggerRaised(error, COVERAGE_REFUSAL) &&
        !(comparison?.original && triggerRaised(error, REOPENED_BILL_PAYMENT_REFUSAL)) &&
        !triggerRaised(error, POST_SETTLEMENT_REFUSAL)
      )
        throw error;
      if (triggerRaised(error, REOPENED_BILL_PAYMENT_REFUSAL)) {
        saleRowsDiffer = true;
        owner.paymentWaiting?.(returnedBill(tx, sale));
      } else if (recordDifference && comparison?.eligible && !refundClash) {
        await rejectGroup();
      } else if (
        comparison?.original &&
        (comparison.own.tenders.length || comparison.own.settlements.length) &&
        (await reportConflict(tx, sale, comparison.incoming, now, matchesReturn))
      )
        setAside.add(String(sale.id));
      else saleRowsDiffer = true;
    }
    await reportRefunds();
  }
  let inserted = false;
  for (const record of allowed) {
    if (held(tx, "verifactu_records", record.id)) continue;
    await insertRow(tx, "verifactu_records", record);
    inserted = true;
    const delivery = returned.deliveries.find((row) => row.registro_id === record.id);
    await insertRow(
      tx,
      "verifactu_submissions",
      delivery ?? {
        registro_id: record.id!,
        estado: "pendiente",
        proximo_intento_en: now.toISOString(),
      },
    );
    if (delivery?.estado === "rechazado")
      await openFilingCase(tx, {
        registroId: String(record.id),
        cause: "fiscal.registro_rechazado",
        evidence: {
          codigo: delivery.codigo_error === null ? null : Number(delivery.codigo_error),
          mensaje: delivery.mensaje_error as string | null,
          csv: delivery.csv as string | null,
        },
        now,
      });
    if (delivery?.estado === "aceptado_con_errores")
      await openAcceptedWithErrorsCase(tx, {
        registroId: String(record.id),
        codigo: delivery.codigo_error === null ? null : Number(delivery.codigo_error),
        mensaje: delivery.mensaje_error as string | null,
        csv: delivery.csv as string | null,
        now,
      });
    if (delivery?.estado === "retenido")
      await openFilingCase(tx, {
        registroId: String(record.id),
        cause: "fiscal.anulacion_retenida",
        evidence: { codigo: null, mensaje: null, csv: null },
        now,
      });
  }
  const cancelledHereToo = new Set<ReturnRow>();
  for (const row of returned.voids) {
    if (!needed.has(row.sale_id)) continue;
    const own = held(tx, "sale_voids", row.id);
    let conflict = own !== undefined && canonicalize(own) !== canonicalize(row);
    if (!own) {
      try {
        await inSavepoint(async (voidTx) => {
          await restoreStaff(voidTx, returned.staff, row.voided_by, now.toISOString());
          await insertReturned(voidTx, now, "sale_voids", row);
        });
      } catch (error) {
        if (!refusalOn(error, UNIQUE_VIOLATION, { table: "sale_voids", columns: ["sale_id"] }))
          throw error;
        // The sender's own cancellation can travel in a later batch, so it is not asked for here.
        const [another] = tx.all(sql`select 1 from verifactu_records where sale_id = ${row.sale_id}
          and tipo_registro = 'anulacion' and node_id <> ${sourceNodeId} limit 1`);
        if (another) cancelledHereToo.add(row);
        else conflict = true;
      }
    }
    if (conflict) saleRowsDiffer = true;
  }
  for (const row of returned.reissues) {
    if (!needed.has(row.invoice_sale_id)) continue;
    const own = held(tx, "sale_reissues", row.id);
    let conflict = own !== undefined && canonicalize(own) !== canonicalize(row);
    if (!own) {
      const { id, original_sale_id, credit_sale_id, invoice_sale_id, created_at } = row;
      if (
        typeof id !== "string" ||
        typeof original_sale_id !== "string" ||
        typeof credit_sale_id !== "string" ||
        typeof invoice_sale_id !== "string" ||
        typeof created_at !== "string"
      )
        throw new AppError("fiscal.return_invalid", { reason: "malformed batch" });
      try {
        await inSavepoint(async (reissueTx) => {
          await reissueTx.insert(saleReissues).values({
            id,
            originalSaleId: original_sale_id,
            creditSaleId: credit_sale_id,
            invoiceSaleId: invoice_sale_id,
            createdAt: created_at,
          });
        });
      } catch (error) {
        if (
          !["credit_sale_id", "invoice_sale_id"].some((column) =>
            refusalOn(error, UNIQUE_VIOLATION, { table: "sale_reissues", columns: [column] }),
          )
        )
          throw error;
        conflict = true;
      }
    }
    if (conflict) saleRowsDiffer = true;
  }
  for (const sale of new Set(ordered)) {
    if (sale.lines === undefined || !matchesReturn(tx, "sales", sale)) continue;
    const reason = await storeReturnedLines(tx, sale, insertRow);
    if (reason) owner.skippedLines?.(String(sale.id), reason);
  }
  // After the reissues, which join a receipt to the full invoice made from it.
  if (inserted) await closePutRightCases(tx, now);
  if (inserted) endCorrectionsFiledThere(tx, returned.refunds, now);
  if (inserted && (await checkFiscalChains(liveBackupQuery(tx))) !== "ok")
    throw new AppError("fiscal.return_invalid", { reason: "chain verification failed" });
  let missing = saleRowsDiffer && !others;
  for (const [table, rows] of [
    ["verifactu_records", returned.records],
    ["sales", returned.sales],
    ["tenders", returned.tenders],
    ["refunds", returned.refunds],
    ["payments", returned.captures],
    ["sale_settlements", returned.settlements],
    ["sale_voids", returned.voids],
    ["sale_reissues", returned.reissues],
  ] as const) {
    if (others && table !== "verifactu_records") continue;
    for (const row of rows) {
      if (
        ["tenders", "sale_settlements"].includes(table) &&
        rejectedGroups.has(String(row.sale_id))
      )
        continue;
      if (table === "refunds" && resolvedRefunds.has(row)) continue;
      if (cancelledHereToo.has(row)) continue;
      if (
        ["tenders", "sale_settlements", "refunds", "payments"].includes(table) &&
        setAside.has(String(row.sale_id))
      )
        continue;
      if (!matchesReturn(tx, table, row)) missing = true;
    }
  }
  return blocked.size
    ? { complete: false, refusal: "fiscal.return_record_clash" }
    : { complete: !missing };
}

/** Ends as filed each correction open here whose refund is among `refunds`, completed on the box that
 * sent them, once that box's own correction for it is here: the refund counts once on its bill. */
function endCorrectionsFiledThere(tx: Transaction, refunds: ReturnRow[], now: Date) {
  const completed = refunds.filter(({ state }) => state === "completed").map(({ id }) => id);
  const theirs = sql`(select min(s.id) from sales s join returned_rows b on b.row_id = s.id
    where ${correctivesOf(sql`s`, sql`invoice_corrections.original_sale_id`)}
      and s.total = -invoice_corrections.gross
      and not exists (select 1 from invoice_corrections f where f.corrective_sale_id = s.id))`;
  tx.run(sql`update invoice_corrections
    set state = 'filed', corrective_sale_id = ${theirs}, ended_at = ${now.toISOString()}
    where state = 'open' and ${theirs} is not null and exists (
      select 1 from invoice_correction_refunds l where l.invoice_correction_id = invoice_corrections.id
        and l.tender_refund_id in (select value from json_each(${JSON.stringify(completed)})))`);
}

/** Readers use sale rowids as filing order. Store unfiled parents before their children. */
function salesInFilingOrder(sales: ReturnRow[], records: ReturnRow[]): ReturnRow[] {
  const remaining = new Map(sales.map((sale) => [sale.id, sale]));
  const ordered: ReturnRow[] = [];
  function visit(id: ReturnRow[string] | undefined) {
    const sale = remaining.get(id!);
    if (!sale) return;
    remaining.delete(sale.id);
    for (const parent of parentsOf(sale)) visit(parent);
    ordered.push(sale);
  }
  for (const record of records) visit(record.sale_id);
  return ordered;
}

export function makeReturnedBatches(snapshot: ReturnedOriginals): ReturnedOriginals[] {
  const empty = (): ReturnedOriginals => ({
    records: [],
    sales: [],
    devices: [],
    staff: [],
    departments: [],
    deliveries: [],
    tenders: [],
    refunds: [],
    captures: [],
    orders: [],
    settlements: [],
    voids: [],
    reissues: [],
  });
  const sales = new Map(snapshot.sales.map((row) => [row.id, row]));
  const devices = new Map(snapshot.devices.map((row) => [row.id, row]));
  const staff = new Map(snapshot.staff.map((row) => [row.id, row]));
  const departments = new Map(snapshot.departments.map((row) => [row.id, row]));
  const tenders = indexed(snapshot.tenders, "sale_id");
  const refunds = indexed(snapshot.refunds, "sale_id");
  const settlements = indexed(snapshot.settlements, "sale_id");
  const voids = indexed(snapshot.voids, "sale_id");
  const reissues = indexed(snapshot.reissues, "invoice_sale_id");
  const deliveries = indexed(snapshot.deliveries, "registro_id");
  const batches: ReturnedOriginals[] = [];
  const sent = new Set<ReturnRow[string]>();
  let current = empty();
  for (const group of issueGroups(snapshot)) {
    const ids = new Set(group.map((r) => r.sale_id));
    for (const id of ids) {
      for (const parent of parentsOf(sales.get(id))) ids.add(parent);
    }
    const unit = empty();
    unit.records = group;
    unit.sales = [...ids]
      .filter((id) => !sent.has(id) && sales.has(id))
      .map((id) => sales.get(id)!);
    const newIds = new Set(unit.sales.map((row) => row.id));
    unit.tenders = [...newIds].flatMap((id) => tenders.get(id) ?? []);
    unit.refunds = [...newIds].flatMap((id) => refunds.get(id) ?? []);
    unit.captures = snapshot.captures.filter((row) => newIds.has(row.sale_id));
    unit.orders = snapshot.orders.filter((row) =>
      unit.captures.some((capture) => capture.working_order_id === row.id),
    );
    unit.settlements = [...newIds].flatMap((id) => settlements.get(id) ?? []);
    unit.voids = [...newIds].flatMap((id) => voids.get(id) ?? []);
    unit.reissues = [...newIds].flatMap((id) => reissues.get(id) ?? []);
    const deviceIds = new Set([
      ...group.map((r) => r.device_id),
      ...unit.sales.map((row) => row.device_id),
      ...unit.refunds.map((row) => row.device_id),
      ...unit.captures.map((row) => row.device_id),
      ...unit.orders.map((row) => row.device_id),
    ]);
    unit.devices = [...deviceIds].filter((id) => devices.has(id)).map((id) => devices.get(id)!);
    unit.staff = [...staffIds(unit.sales, unit.voids, unit.refunds)]
      .filter((id) => staff.has(id))
      .map((id) => staff.get(id)!);
    unit.departments = [...departmentIds(unit.sales)]
      .filter((id) => departments.has(id))
      .map((id) => departments.get(id)!);
    unit.deliveries = group.flatMap((r) => deliveries.get(r.id) ?? []);
    packPayments(unit);
    if (!returnBatchFits(unit)) {
      // A receipt outside the requested range can already be on the receiving box.
      const issued = new Set(group.map((record) => record.sale_id));
      unit.sales = unit.sales.map((sale) => (issued.has(sale.id) ? sale : withoutLines(sale)));
    }
    if (!returnBatchFits(unit)) {
      unit.sales = unit.sales.map(withoutLines);
    }
    if (!returnBatchFits(unit))
      throw new AppError("fiscal.return_invalid", {
        reason:
          group.length > 1
            ? "credit and invoice exceed batch bounds"
            : "sale/payment unit exceeds batch bounds",
      });
    const merged = empty();
    for (const key of Object.keys(merged) as (keyof ReturnedOriginals)[]) {
      merged[key] = [
        ...new Map(
          [...current[key], ...unit[key]].map((row) => [
            row.id ?? row.node_id ?? row.registro_id,
            row,
          ]),
        ).values(),
      ];
    }
    if (!returnBatchFits(merged)) {
      batches.push(current);
      current = unit;
    } else current = merged;
    for (const id of newIds) sent.add(id);
  }
  if (current.records.length || batches.length === 0) batches.push(current);
  return batches;
}

function returnBatchFits(batch: ReturnedOriginals) {
  return fitsRows(batch) && Buffer.byteLength(JSON.stringify(batch)) <= 256 * 1024;
}
