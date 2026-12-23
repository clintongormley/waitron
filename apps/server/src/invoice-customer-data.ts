import { setImmediate as nextTurn } from "node:timers/promises";
import { type SQL, and, asc, eq, inArray, sql } from "drizzle-orm";
import { formatInvoiceNumber } from "@waitron/core";
import {
  invoiceTaxIdForSearch,
  type RecipientIdentifier,
  normaliseInvoiceTaxId,
  type RecipientIdentifierType,
} from "@waitron/country-packs";
import { refundsOfPayments } from "./closed-bill-money.js";
import { payments } from "@waitron/payments";
import {
  billPayments,
  collectionSchedule,
  workingOrders,
  invoiceDeliveries,
  invoiceSeries,
  sales,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { jsonFile, type PersonalDataFile } from "@waitron/module";
import { centsToDecimal, isValidEmail, saleId as brandSaleId } from "@waitron/shared";
import { rowAttempt } from "./invoice-delivery-status.js";
import { readInvoiceDocument } from "./invoice-document.js";
import { renderInvoicePdf } from "./invoice-pdf.js";
import { storedRecipientIdentifier } from "./invoice-selection.js";
import { invoicePdfFileName } from "./orders-invoice-pdf.js";
import type { Logger } from "./logger.js";
import { SALE_LOOKUP_CHUNK } from "./personal-data-actions.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import type { TradingContext } from "./trading-context.js";

export const INVOICE_CUSTOMER_FILE = "invoices.json";

export interface InvoiceCustomerSale {
  saleId: string;
  invoice: string;
  code: string;
  number: number;
  issuedAt: string;
  name: string;
  taxId: string;
  identifierType?: RecipientIdentifierType;
  identifierCountryCode?: string;
  countryCode: string;
  address: string;
  total: string;
}

export async function findInvoiceCustomerSales(
  tx: Transaction,
  taxId: string,
  options?: {
    chunk?: number;
    identifierType?: RecipientIdentifierType;
    identifierCountryCode?: string;
  },
): Promise<InvoiceCustomerSale[]> {
  return matchingSales(
    tx,
    (row) =>
      options?.identifierType === undefined
        ? row.counterparty_identifier_type === null &&
          row.counterparty_identifier_country_code === null &&
          normaliseInvoiceTaxId(row.counterparty_tax_id) === taxId
        : row.counterparty_identifier_type === options.identifierType &&
          row.counterparty_identifier_country_code === options.identifierCountryCode &&
          row.counterparty_tax_id === taxId,
    options?.chunk,
  );
}

function literal(text: string) {
  return '"' + text.replaceAll('"', '""') + '"';
}

const originalEmail = and(
  eq(invoiceDeliveries.medium, "email"),
  eq(invoiceDeliveries.designation, "original"),
  eq(invoiceDeliveries.madeByRetry, false),
);

const CUSTOMER_LIMIT = 50;

type Hit = {
  requestedAt: string | null;
  cursor: number;
  kind: string;
  sourceId: string;
  saleId: string | null;
  recipient: string | null;
  taxId: string | null;
  identifierType: RecipientIdentifierType | null;
  country: string | null;
};

// Use the same link when counting groups and when loading the selected orders.
// Once issued, only the original guest delivery identifies the payer.
const collectionPayments = sql`
  from ${payments} p
  join bill_payments b on b.id=p.bill_payment_id and b.working_order_id=p.working_order_id
  join collection_schedule c on c.order_id=p.working_order_id
  left join sales issued on issued.id=p.sale_id and issued.working_order_id=c.order_id
  left join invoice_deliveries original on original.sale_id=issued.id
    and original.request_key=b.id and original.person_id is null
    and original.designation='original' and not original.made_by_retry and original.medium='email'
  where b.source='customer' and (
    (p.sale_id is null and b.receipt_email=c.email) or
    (issued.counterparty_tax_id is null and original.recipient=c.email))`;

// A page counts people and separate recipients, not individual invoice or retry rows.
function pageHits(tx: Transaction, query: SQL, page: number, email?: string) {
  const seen = new Set<string>();
  const hits: Hit[] = [];
  // Only a whole address can span pages. Keep the early stop for broad fragments.
  let cursor = 0;
  let offset = 0;
  for (;;) {
    const rows = tx.all<Hit>(sql`
      select f.rowid as cursor, f.kind, f.source_id as sourceId,
        case when s.counterparty_tax_id is null and d.id is not null then
          (select max(attempt.created_at) from invoice_deliveries attempt
           where attempt.sale_id=d.sale_id and attempt.recipient=d.recipient and attempt.medium='email')
        end as requestedAt, d.sale_id as saleId, d.recipient, s.counterparty_tax_id as taxId,
        s.counterparty_identifier_type as identifierType, s.counterparty_identifier_country_code as country
      from customer_search f
      left join invoice_deliveries d on f.kind='delivery' and d.id=f.source_id
      left join sales s on s.id=case when f.kind='sale' then f.source_id
        when d.designation='original' and not d.made_by_retry then d.sale_id end
      where ${query} and f.rowid > ${cursor}
        ${email === undefined ? sql`` : sql`and f.email = ${email} collate nocase`}
        and (d.id is null or (d.designation='original' and not d.made_by_retry) or not exists (
          select 1 from invoice_deliveries original where original.sale_id=d.sale_id
            and original.recipient=d.recipient and original.designation='original'
            and not original.made_by_retry))
        and (f.kind!='payment' or exists (
          select 1 from bill_payments b join ${payments} p on p.bill_payment_id=b.id
          where b.id=f.source_id and p.working_order_id=b.working_order_id and p.sale_id is null))
        and (f.kind not in ('payment','delivery') or not exists (
          select 1 ${collectionPayments}
          and p.bill_payment_id=case when f.kind='payment' then f.source_id else d.request_key end
          and (f.kind='payment' or original.id=d.id)))
      ${
        email === undefined
          ? sql`order by f.rowid limit 128`
          : sql`
        order by coalesce(
          case when s.counterparty_tax_id is not null then (
            select latest from (
              select counterparty_tax_id as number, counterparty_identifier_type as kind,
                counterparty_identifier_country_code as country, max(issued_at) as latest
              from sales where counterparty_tax_id is not null group by 1, 2, 3
            ) as customer where customer.number=s.counterparty_tax_id
              and customer.kind is s.counterparty_identifier_type
              and customer.country is s.counterparty_identifier_country_code
          ) end, requestedAt,
          (select wanted_at from collection_schedule where f.kind='collection' and order_id=f.source_id),
          (select created_at from ${payments} where f.kind='payment' and bill_payment_id=f.source_id)
        ) desc, f.rowid limit 128 offset ${offset}`
      }`);
    for (const row of rows) {
      if (email === undefined) cursor = row.cursor;
      else offset++;
      const key =
        row.taxId !== null
          ? JSON.stringify(
              invoiceIdentity({
                taxId: row.taxId,
                ...storedRecipientIdentifier(row.identifierType, row.country),
              }),
            )
          : row.saleId
            ? JSON.stringify([row.saleId, row.recipient])
            : row.kind + ":" + row.sourceId;
      if (seen.has(key)) continue;
      seen.add(key);
      if (seen.size <= page * CUSTOMER_LIMIT) continue;
      if (hits.length === CUSTOMER_LIMIT) return { hits, nextPage: page + 1 };
      hits.push(row);
    }
    if (rows.length < 128) return { hits };
  }
}

export async function findInvoiceCustomers(tx: Transaction, input: string, page = 0) {
  return (await customerPage(tx, input, page))?.customers ?? null;
}

function customerQuery(text: string) {
  const compact = text.replace(/\s/gu, "");
  const taxId = invoiceTaxIdForSearch(compact);
  const terms = [literal(text)];
  if (compact !== text) terms.push("document:" + literal(compact));
  if (taxId && taxId !== compact) terms.push("tax:" + literal(taxId));
  const words = text.split(/\s+/u);
  const fragments = words.filter((word) => [...word].length >= 3);
  if (words.length < 2 || !fragments.length || text.includes("@")) {
    return sql`customer_search match ${terms.join(" OR ")}`;
  }

  const name = "name:(" + fragments.map(literal).join(" AND ") + ")";
  const short = words.filter((word) => [...word].length < 3);
  const candidates = sql`customer_search match ${[...terms, name].join(" OR ")}`;
  if (!short.length) return candidates;

  // Trigrams cannot match a short word. Check it on name candidates only,
  // leaving spaced document numbers eligible through the literal search.
  return sql`${candidates} and (
    not exists (select 1 from json_each(${JSON.stringify(short)}) word
      where waitron_search_rank(word.value, f.name) is null)
    or exists (select 1 from customer_search where rowid=f.rowid
      and customer_search match ${terms.join(" OR ")}))`;
}

export async function customerPage(tx: Transaction, input: string, page = 0) {
  const text = input.trim();
  const query = customerQuery(text);
  let matches = pageHits(tx, query, 0);
  // Broad fragments can hold up sales even when one page contains only 50 groups.
  if (matches.nextPage !== undefined) {
    if (!isValidEmail(text)) return null;
    matches = pageHits(tx, query, page, text);
    if (!matches.hits.length) return null;
  } else if (page !== 0) return null;
  const { hits, nextPage } = matches;
  const ids = (kind: string) => hits.filter((hit) => hit.kind === kind).map((hit) => hit.sourceId);
  const saleIds = hits.flatMap((hit) => (hit.taxId !== null ? [hit.saleId ?? hit.sourceId] : []));
  const groups = saleIds.length ? await invoiceMatches(tx, saleIds) : [];
  const orders = await collectionMatches(tx, ids("collection"));
  const links = orders.length
    ? tx.all<{
        orderId: string;
        paymentId: string;
        saleId: string | null;
        recipient: string | null;
      }>(sql`
    select c.order_id as orderId, b.id as paymentId, p.sale_id as saleId, original.recipient
    ${collectionPayments} and p.working_order_id in ${selectedIds(ids("collection"))}`)
    : [];
  const { recipients, namedReceipts } = await deliveryMatches(
    tx,
    [
      ...hits.filter((hit) => hit.kind === "delivery" && hit.taxId === null),
      ...links.filter((link) => link.saleId !== null),
    ],
    groups.flatMap((group) => group.sales.map((sale) => sale.saleId)),
  );
  const invoices = groups.map((group) => {
    const receipts = group.sales.flatMap((sale) => namedReceipts.get(sale.saleId) ?? []);
    return receipts.length ? { ...group, receipts } : group;
  });
  const pending = await paymentMatches(tx, [
    ...ids("payment"),
    ...links.filter((link) => link.saleId === null).map((link) => link.paymentId),
  ]);
  const separate = new Set(recipients);
  const collections = orders.map((order) => {
    const linked = links.filter((link) => link.orderId === order.sourceId);
    const issued = recipients.find((row) =>
      linked.some(
        (link) => link.saleId === row.receipts[0]!.saleId && link.recipient === row.identity.email,
      ),
    );
    if (issued) separate.delete(issued);
    const payments = linked.flatMap((link) => {
      const row = pending.get(link.paymentId);
      if (!row) return [];
      pending.delete(link.paymentId);
      return [row.payment];
    });
    payments.push(...(issued?.payments ?? []));
    return {
      ...order,
      ...(issued ? { receipts: issued.receipts } : {}),
      ...(payments.length ? { payments } : {}),
    };
  });
  const payers = [...pending].flatMap(([sourceId, { email, saleId, payment }]) =>
    email && saleId === null
      ? [{ sourceId, identity: { email }, sales: [], payments: [payment] }]
      : [],
  );
  const requested = new Map(
    hits.map((hit) => [JSON.stringify([hit.saleId, hit.recipient]), hit.requestedAt]),
  );
  const customers = [
    ...invoices.map((group) => ({ group, at: group.sales[0]!.issuedAt })),
    ...[...separate].map((group) => ({
      group,
      at: requested.get(JSON.stringify([group.receipts[0]!.saleId, group.identity.email]))!,
    })),
    ...collections.map((group) => ({ group, at: group.orders[0]!.wantedAt })),
    ...payers.map((group) => ({ group, at: group.payments[0]!.createdAt })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(({ group }) => group);
  return { customers, nextPage };
}

async function paymentMatches(tx: Transaction, ids: string[]) {
  const rows =
    ids.length === 0
      ? []
      : await tx
          .select({
            id: billPayments.id,
            saleId: payments.saleId,
            orderId: workingOrders.id,
            email: billPayments.receiptEmail,
            orderNumber: workingOrders.orderNumber,
            amount: payments.amount,
            createdAt: payments.createdAt,
            state: payments.state,
          })
          .from(billPayments)
          .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
          .innerJoin(
            payments,
            and(
              eq(payments.billPaymentId, billPayments.id),
              eq(payments.workingOrderId, workingOrders.id),
            ),
          )
          .where(
            and(inArray(billPayments.id, selectedIds(ids)), eq(billPayments.source, "customer")),
          )
          .orderBy(asc(payments.createdAt));
  const totals = new Map<string, number>();
  for (let start = 0; start < rows.length; start += SALE_LOOKUP_CHUNK) {
    const chunk = rows.slice(start, start + SALE_LOOKUP_CHUNK);
    for (const refund of await refundsOfPayments(
      tx,
      chunk.map((row) => row.id),
    )) {
      if (refund.state !== "completed") continue;
      const { paymentId, appliedAmount, tipAmount } = refund;
      totals.set(paymentId, (totals.get(paymentId) ?? 0) + appliedAmount + tipAmount);
    }
  }
  return new Map(
    rows.map(
      ({ id, email, saleId, orderId, amount, ...details }) =>
        [
          id,
          {
            email,
            saleId,
            orderId,
            payment: {
              ...details,
              ...(saleId ? { saleId } : {}),
              amount: centsToDecimal(amount),
              refunded: centsToDecimal(totals.get(id) ?? 0),
            },
          },
        ] as const,
    ),
  );
}

function selectedIds(ids: string[]) {
  return sql`(select value from json_each(${JSON.stringify(ids)}))`;
}

async function collectionMatches(tx: Transaction, ids: string[]) {
  if (!ids.length) return [];
  const rows = await tx
    .select({
      sourceId: collectionSchedule.orderId,
      name: collectionSchedule.name,
      email: collectionSchedule.email,
      wantedAt: collectionSchedule.wantedAt,
      orderNumber: workingOrders.orderNumber,
      status: workingOrders.status,
    })
    .from(collectionSchedule)
    .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
    .where(inArray(collectionSchedule.orderId, selectedIds(ids)))
    .orderBy(asc(workingOrders.orderNumber));
  return rows.map(({ sourceId, name, email, ...order }) => ({
    sourceId,
    identity: { name, email },
    sales: [],
    orders: [order],
  }));
}

type Receipt = {
  saleId: string;
  invoice: string;
  status: typeof invoiceDeliveries.$inferSelect.status;
  sentAt: string | null;
};

async function deliveryMatches(
  tx: Transaction,
  selected: Pick<Hit, "saleId" | "recipient">[],
  saleIds: string[],
) {
  const namedReceipts = new Map<string, (Receipt & { email: string })[]>();
  if (!selected.length && !saleIds.length) return { recipients: [], namedReceipts };
  const hits = new Set(selected.map((hit) => JSON.stringify([hit.saleId, hit.recipient])));
  const deliveries = await tx
    .select({
      delivery: invoiceDeliveries,
      code: invoiceSeries.code,
      number: sales.invoiceNumber,
      orderId: sales.workingOrderId,
      taxId: sales.counterpartyTaxId,
    })
    .from(invoiceDeliveries)
    .innerJoin(sales, eq(sales.id, invoiceDeliveries.saleId))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(
      and(
        eq(invoiceDeliveries.medium, "email"),
        inArray(
          invoiceDeliveries.saleId,
          selectedIds([...selected.map((hit) => hit.saleId!), ...saleIds]),
        ),
      ),
    )
    .orderBy(asc(invoiceDeliveries.generation));
  const receipts = new Map<string, { email: string; named: boolean; receipt: Receipt }>();
  const originals = new Map<string, string>();
  const candidates = await paymentMatches(
    tx,
    deliveries.flatMap(({ delivery }) =>
      delivery.designation === "original" && !delivery.madeByRetry && delivery.personId === null
        ? [delivery.requestKey]
        : [],
    ),
  );
  for (const { delivery, code, number, taxId, orderId } of deliveries) {
    const { saleId, recipient } = delivery;
    if (!recipient) continue;
    const key = JSON.stringify([saleId, recipient]);
    const payer = candidates.get(delivery.requestKey);
    if (
      payer?.saleId === saleId &&
      payer.orderId === orderId &&
      delivery.personId === null &&
      delivery.designation === "original" &&
      !delivery.madeByRetry
    )
      originals.set(key, delivery.requestKey);
    const prior = receipts.get(key);
    const named =
      prior?.named ||
      (taxId !== null && delivery.designation === "original" && !delivery.madeByRetry);
    if (!named && !hits.has(key)) continue;
    const attempt = rowAttempt(delivery);
    const sentAt = attempt.lateSuccess
      ? delivery.reportedAt
      : attempt.status === "sent"
        ? attempt.at
        : null;
    const receipt =
      prior?.receipt.sentAt && (!sentAt || prior.receipt.sentAt >= sentAt)
        ? prior.receipt
        : {
            saleId,
            invoice: formatInvoiceNumber(code, number),
            status: sentAt ? ("sent" as const) : attempt.status,
            sentAt,
          };
    receipts.set(key, { email: recipient, named, receipt });
  }
  for (const { named, email, receipt } of receipts.values()) {
    if (!named) continue;
    const rows = namedReceipts.get(receipt.saleId) ?? [];
    rows.push({ ...receipt, email });
    namedReceipts.set(receipt.saleId, rows);
  }
  const recipients = [...receipts]
    .filter(([, row]) => !row.named)
    .map(([key, { email, receipt }]) => {
      const request = originals.get(key);
      const payer = request && candidates.get(request);
      return {
        identity: { email },
        sales: [],
        receipts: [receipt],
        ...(payer ? { payments: [payer.payment] } : {}),
      };
    });
  return { recipients, namedReceipts };
}

function invoiceIdentity({
  taxId,
  identifierType,
  identifierCountryCode,
}: RecipientIdentifier): RecipientIdentifier {
  return identifierType && identifierCountryCode
    ? { taxId, identifierType, identifierCountryCode }
    : { taxId: normaliseInvoiceTaxId(taxId) };
}

async function invoiceMatches(tx: Transaction, ids: string[]) {
  // A name can change between invoices. Expand only the exact issuing country, kind and number.
  const rows = await invoiceRows(tx, [
    sql`sales.counterparty_tax_id is not null and
      (sales.counterparty_tax_id, ifnull(sales.counterparty_identifier_type,''), ifnull(sales.counterparty_identifier_country_code,'')) in (
        select counterparty_tax_id, ifnull(counterparty_identifier_type,''), ifnull(counterparty_identifier_country_code,'')
        from sales where id in ${selectedIds(ids)}
      )`,
  ]);
  const groups = new Map<string, { identity: RecipientIdentifier; sales: InvoiceCustomerSale[] }>();
  for (const sale of rows.reverse()) {
    const identity = invoiceIdentity(sale);
    const key = JSON.stringify(identity);
    const group = groups.get(key);
    if (group) group.sales.push(sale);
    else groups.set(key, { identity, sales: [sale] });
  }
  return [...groups.values()];
}

type NamedSale = {
  id: string;
  counterparty_tax_id: string;
  counterparty_identifier_type: string | null;
  counterparty_identifier_country_code: string | null;
};

async function matchingSales(
  tx: Transaction,
  matches: (row: NamedSale) => boolean,
  chunk = SALE_LOOKUP_CHUNK,
) {
  // No ORDER BY: ordering by issued_at walks the issue-time index and fetches every row by
  // position, slower than the plain scan (plan decision 6).
  const named = tx.all<NamedSale>(
    sql`select id, counterparty_tax_id, counterparty_identifier_type, counterparty_identifier_country_code from sales where counterparty_tax_id is not null`,
  );
  const matched = named.filter(matches).map((row) => row.id);
  const filters = [];
  for (let start = 0; start < matched.length; start += chunk) {
    filters.push(inArray(sales.id, matched.slice(start, start + chunk)));
  }
  return invoiceRows(tx, filters);
}

async function invoiceRows(tx: Transaction, filters: SQL[]) {
  const found: InvoiceCustomerSale[] = [];
  for (const filter of filters) {
    const rows = await tx
      .select({
        id: sales.id,
        code: invoiceSeries.code,
        number: sales.invoiceNumber,
        issuedAt: sales.issuedAt,
        name: sales.counterpartyLegalName,
        taxId: sales.counterpartyTaxId,
        identifierType: sales.counterpartyIdentifierType,
        identifierCountryCode: sales.counterpartyIdentifierCountryCode,
        countryCode: sales.counterpartyCountryCode,
        address: sales.counterpartyAddress,
        total: sales.total,
      })
      .from(sales)
      .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
      .where(filter);
    for (const row of rows)
      found.push({
        saleId: row.id,
        invoice: formatInvoiceNumber(row.code, row.number),
        code: row.code,
        number: row.number,
        issuedAt: row.issuedAt,
        name: row.name ?? "",
        taxId: row.taxId ?? "",
        ...storedRecipientIdentifier(row.identifierType, row.identifierCountryCode),
        countryCode: row.countryCode ?? "",
        address: row.address ?? "",
        total: centsToDecimal(row.total),
      });
  }
  return found.sort((a, b) => {
    if (a.issuedAt !== b.issuedAt) return a.issuedAt < b.issuedAt ? -1 : 1;
    return a.saleId < b.saleId ? -1 : 1;
  });
}

export interface InvoiceCustomerFilesDeps {
  db: Database;
  backend: FiscalBackend;
  tradingContext: TradingContext;
  log: Logger;
  /** Default `renderInvoicePdf`; a test passes a stub. */
  render?: (document: ReceiptDocumentInput) => Promise<Uint8Array>;
  /** Default `readInvoiceDocument`; a test passes one that throws. */
  readDocument?: typeof readInvoiceDocument;
}

/** Decision 8: an invoice whose file name an earlier one holds takes the first free `-2`, `-3`, …
 * before `.pdf`; a suffixed name can be another invoice's own, so each is checked. Names are
 * compared ignoring letter case, because a case-insensitive disk unpacks `fa-1.pdf` and
 * `FA-1.pdf` as one file. */
export function uniquePdfPath(taken: Set<string>, code: string, number: number): string {
  const stem = invoicePdfFileName(code, number).slice(0, -".pdf".length);
  let path = `invoices/${stem}.pdf`;
  for (let suffix = 2; taken.has(path.toLowerCase()); suffix++) {
    path = `invoices/${stem}-${suffix}.pdf`;
  }
  taken.add(path.toLowerCase());
  return path;
}

interface InvoiceRead {
  sale: InvoiceCustomerSale;
  pdf: string;
  document: ReceiptDocumentInput;
  taxRecord: boolean;
  emails: {
    to: string;
    requestedAt: string;
    status: (typeof invoiceDeliveries.$inferSelect)["status"];
    sentAt: string | null;
    reportedOutcome: (typeof invoiceDeliveries.$inferSelect)["reportedOutcome"];
    reportedAt: string | null;
  }[];
}

export async function buildInvoiceCustomerFiles(
  deps: InvoiceCustomerFilesDeps,
  taxId: string,
  sales: readonly InvoiceCustomerSale[],
): Promise<{ files: PersonalDataFile[]; anyTaxRecord: boolean; anyEmail: boolean }> {
  const readDocument = deps.readDocument ?? readInvoiceDocument;
  const render = deps.render ?? renderInvoicePdf;
  // A plain Error, so the boundary answers an opaque 500 rather than the reader's own AppError;
  // a full disk stays findable in the cause chain.
  async function made<T>(saleId: string, step: () => Promise<T>): Promise<T> {
    try {
      return await step();
    } catch (cause) {
      deps.log("error", "invoice_customer.pdf_failed", { saleId });
      throw new Error("an invoice customer's invoice could not be made", { cause });
    }
  }
  // Lock turns read through the database itself, not `withTransaction`: nothing is written, and
  // its closing change-log drain is a write a full disk refuses.
  const tx = deps.db;
  const read: InvoiceRead[] = [];
  const taken = new Set<string>();
  for (const sale of sales) {
    read.push(
      await made(sale.saleId, () =>
        deps.db.withWriteLock(async () => {
          const document = await readDocument(deps.backend, tx, deps.tradingContext, sale.saleId);
          // Decision 11: a filed record is what the box sends to the tax authority. A regime
          // that kept records without sending them would make this flag, and the README's line
          // it gates, wrong.
          const taxRecord =
            (await deps.backend.filedReceiptFor(tx, brandSaleId(sale.saleId))) !== undefined;
          const deliveries = await tx
            .select({
              recipient: invoiceDeliveries.recipient,
              createdAt: invoiceDeliveries.createdAt,
              status: invoiceDeliveries.status,
              completedAt: invoiceDeliveries.completedAt,
              reportedOutcome: invoiceDeliveries.reportedOutcome,
              reportedAt: invoiceDeliveries.reportedAt,
            })
            .from(invoiceDeliveries)
            .where(
              and(
                eq(invoiceDeliveries.saleId, sale.saleId),
                eq(invoiceDeliveries.medium, "email"),
                inArray(
                  invoiceDeliveries.recipient,
                  tx
                    .select({ recipient: invoiceDeliveries.recipient })
                    .from(invoiceDeliveries)
                    .where(and(eq(invoiceDeliveries.saleId, sale.saleId), originalEmail)),
                ),
              ),
            )
            .orderBy(asc(invoiceDeliveries.createdAt), asc(invoiceDeliveries.id));
          return {
            sale,
            pdf: uniquePdfPath(taken, sale.code, sale.number),
            document: { ...document, duplicate: true },
            taxRecord,
            emails: deliveries.map((row) => ({
              to: row.recipient!,
              requestedAt: row.createdAt,
              status: row.status,
              sentAt: row.completedAt,
              // Can say "sent" where `status` does not: a late report on an attempt a newer one replaced.
              reportedOutcome: row.reportedOutcome,
              reportedAt: row.reportedAt,
            })),
          };
        }),
      ),
    );
    await nextTurn();
  }
  const pdfs: PersonalDataFile[] = [];
  for (const invoice of read) {
    pdfs.push({
      name: invoice.pdf,
      content: await made(invoice.sale.saleId, () => render(invoice.document)),
    });
    await nextTurn();
  }
  const file = {
    taxId,
    invoices: read.map(({ sale, pdf, taxRecord, emails }) => ({
      invoice: sale.invoice,
      issuedAt: sale.issuedAt,
      name: sale.name,
      taxId: sale.taxId,
      ...(sale.identifierType === undefined
        ? {}
        : {
            identifierType: sale.identifierType,
            identifierCountryCode: sale.identifierCountryCode,
          }),
      countryCode: sale.countryCode,
      address: sale.address,
      total: sale.total,
      pdf,
      taxRecord,
      emails,
    })),
  };
  return {
    files: [jsonFile(INVOICE_CUSTOMER_FILE, file), ...pdfs],
    anyTaxRecord: read.some((invoice) => invoice.taxRecord),
    anyEmail: read.some((invoice) => invoice.emails.length > 0),
  };
}
