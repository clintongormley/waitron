import type { StringKey } from "../strings.js";
import { catalanOrders } from "./orders.js";

const billsClosed = "Comptes tancats";
const deferredPayment = catalanOrders["orders.detail.deferred_payment"];

export const catalanOverview = {
  "reports.by_department": "Per departament",
  "reports.department": "Departament",
  "reports.cash": catalanOrders["orders.detail.cash"],
  "reports.card": catalanOrders["orders.detail.card"],
  "reports.unallocated": "Sense assignar",
  "reports.inactive": "Inactiu",
  "reports.departments_empty": "No hi ha cobraments per a aquest dia.",
  "reports.department_note":
    "Cada compte s’assigna al departament que consta a la factura. Els pagaments sense factura queden com a «Sense assignar» fins que s’emeti la factura. Els informes anteriors encara oberts també s’actualitzen. Els imports en efectiu i amb targeta inclouen les propines.",
  "overview.title": "Avui d’una ullada",
  "overview.sales_failed": "No s’han pogut carregar les vendes.",
  "overview.overdue_failed": "No s’han pogut carregar les comandes que triguen massa.",
  "overview.takings_title": "Cobraments d’avui",
  "overview.bills_closed": billsClosed,
  "overview.tender_total": "Total cobrat",
  "overview.deferred_payments": deferredPayment,
  "overview.tips": "Propines",
  "overview.gross_total": "Total brut",
  "overview.counts_title": "Registres d’avui",
  "overview.sales": "Vendes",
  "overview.corrections": "Rectificatius",
  "overview.voids": "Anul·lacions",
  "overview.tables_title": "Taules",
  "overview.open_tables": "Taules obertes",
  "overview.top_sellers_title": "Més venuts",
  "overview.top_sellers_product": "Producte",
  "overview.quantity": "Quant.",
  "overview.total": "Total",
  "overview.empty_sellers": "Encara no hi ha vendes avui",
  "overview.overdue_title": "Comandes que triguen massa",
  "overview.overdue_count": "{count} comandes amb retard",
  "overview.overdue_count_one": "1 comanda amb retard",
  "overview.overdue_none": "Cap comanda amb retard",
  "overview.overdue_col_table": "Taula",
  "overview.overdue_col_station": "Estació",
  "overview.overdue_col_minutes": "Minuts",
  "overview.overdue_col_band": "Estat",
  "overview.band_overdue": "Amb retard",
  "overview.band_forgotten": "Oblidada",
  "sales.deferred_payments": deferredPayment,
  "sales.bills_closed": billsClosed,
} satisfies Partial<Record<StringKey, string>>;

export const valencianOverview = {
  "overview.title": "Hui d’una ullada",
  "overview.sales_failed": "No s’han pogut carregar les vendes.",
  "overview.overdue_failed": "No s’han pogut carregar les comandes que tarden massa.",
  "overview.takings_title": "Cobraments de hui",
  "overview.counts_title": "Registres de hui",
  "overview.empty_sellers": "Encara no hi ha vendes hui",
  "reports.departments_empty": "No hi ha cobraments per a este dia.",
  "reports.department_note":
    "Cada compte s’assigna al departament que consta a la factura. Els pagaments sense factura queden com a «Sense assignar» fins que s’emeta la factura. Els informes anteriors encara oberts també s’actualitzen. Els imports en efectiu i amb targeta inclouen les propines.",
  "overview.overdue_title": "Comandes que tarden massa",
} satisfies Partial<Record<keyof typeof catalanOverview, string>>;
