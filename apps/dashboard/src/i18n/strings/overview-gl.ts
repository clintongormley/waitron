import { galicianOrders } from "./orders-gl.js";
import type { StringKey } from "../strings.js";

const billsClosed = "Contas pechadas";
const deferredPayment = galicianOrders["orders.detail.deferred_payment"];

export const galicianOverview = {
  "reports.by_department": "Por departamento",
  "reports.department": "Departamento",
  "reports.cash": galicianOrders["orders.detail.cash"],
  "reports.card": galicianOrders["orders.detail.card"],
  "reports.unallocated": "Sen asignar",
  "reports.inactive": "Inactivo",
  "reports.departments_empty": "Non hai cobramentos neste día.",
  "reports.department_note":
    "Cada conta queda no departamento que figura na factura. Os pagamentos sen factura aparecen como «Sen asignar» ata que se emita a factura. Os informes anteriores que sigan abertos tamén se actualizan. Os importes en efectivo e con tarxeta inclúen as propinas.",
  "overview.title": "Hoxe dunha ollada",
  "overview.sales_failed": "Non se puideron cargar as vendas.",
  "overview.overdue_failed": "Non se puideron cargar os pedidos que tardan de máis.",
  "overview.takings_title": "Cobramentos de hoxe",
  "overview.bills_closed": billsClosed,
  "overview.tender_total": "Total cobrado",
  "overview.deferred_payments": deferredPayment,
  "overview.tips": "Propinas",
  "overview.gross_total": "Total bruto",
  "overview.counts_title": "Rexistros de hoxe",
  "overview.sales": "Vendas",
  "overview.corrections": "Rectificacións",
  "overview.voids": "Anulacións",
  "overview.tables_title": "Mesas",
  "overview.open_tables": "Mesas abertas",
  "overview.top_sellers_title": "Máis vendidos",
  "overview.top_sellers_product": "Produto",
  "overview.quantity": "Cant.",
  "overview.total": "Total",
  "overview.empty_sellers": "Aínda non hai vendas hoxe",
  "overview.overdue_title": "Pedidos que tardan de máis",
  "overview.overdue_count": "{count} pedidos con atraso",
  "overview.overdue_count_one": "1 pedido con atraso",
  "overview.overdue_none": "Non hai pedidos con atraso",
  "overview.overdue_col_table": "Mesa",
  "overview.overdue_col_station": "Estación",
  "overview.overdue_col_minutes": "Minutos",
  "overview.overdue_col_band": "Estado",
  "overview.band_overdue": "Con atraso",
  "overview.band_forgotten": "Esquecido",
  "sales.deferred_payments": deferredPayment,
  "sales.bills_closed": billsClosed,
} satisfies Partial<Record<StringKey, string>>;
