import { catalanSignInAndShell } from "./sign-in-shell.js";
import type { StringKey } from "../strings.js";

export const catalanHandoverIntervals = {
  "handover_intervals.title": catalanSignInAndShell["nav.handover_intervals"],
  "handover_intervals.guide": "Guia del traspàs",
  "copied_bills.diff.title": "Diferències de pagament",
  "copied_bills.diff.old": "Servidor anterior",
  "copied_bills.diff.new": "Servidor nou",
  "copied_bills.diff.none": "Sense pagament",
  "copied_bills.diff.tip": "Propina",
  "copied_bills.diff.refund": "Devolució",
  "copied_bills.diff.voucher": "Val",
  "copied_bills.diff.other": "Altres",
  "copied_bills.diff.outside_waitron": "Fora de Waitron",
  "copied_bills.diff.deferred": "Ajornat",
  "copied_bills.diff.view": "Mostra les diferències de pagament",
  "copied_bills.title": "Comptes d’abans d’un traspàs o d’una restauració",
  "copied_bills.intro":
    "Comptes oberts o impresos a la còpia amb què s’ha iniciat aquest servidor després d’un traspàs d’emergència o d’una restauració, i com ha acabat cadascun. Per a la gestoria: contrasta’ls amb l’extracte del proveïdor de pagaments amb targeta i amb la caixa.",
  "copied_bills.refresh": "Actualitza els comptes",
  "copied_bills.download": "Descarrega el full de càlcul",
  "copied_bills.empty":
    "No hi havia cap compte obert a les còpies amb què s’ha iniciat aquest servidor.",
  "copied_bills.loading": "S’estan carregant els comptes…",
  "copied_bills.load_failed":
    "No s’han pogut carregar els comptes d’abans d’un traspàs o d’una restauració.",
  "copied_bills.marked_by": "Marcat per",
  "copied_bills.ended": "Com ha acabat",
  "copied_bills.old_invoice": "Factura del servidor anterior",
  "copied_bills.marked_by.emergency_switch": "Traspàs d’emergència",
  "copied_bills.marked_by.restore": "Restauració",
  "copied_bills.ending.not_answered": "Sense resposta",
  "copied_bills.ending.sold_on_old_box": "Tancat automàticament: pagat al servidor anterior",
  "copied_bills.ending.paid_on_old_box": "Tancat com a pagat al servidor anterior",
  "copied_bills.normal_answer": "Tractat com un compte normal: {answer}",
  "copied_bills.old.returned_paid": "Rebuda, cobrada",
  "copied_bills.old.returned_unpaid": "Rebuda, sense cobrar",
  "copied_bills.old.printed_paid": "Impresa al servidor anterior, cobrada",
  "copied_bills.old.printed_unpaid": "Impresa al servidor anterior, sense cobrar",
  "copied_bills.old.typed":
    "Segons la resposta del personal. No hi ha cap factura retornada vinculada a aquest compte.",
  "copied_bills.old.not_known": "No se sap",
  "copied_bills.old.none": "Cap",
  "copied_bills.two_invoices": "Dues factures",
  "copied_bills.vat_old": "IVA de la factura del servidor anterior: {amount}",
  "handover_intervals.zone": "Fus horari: {zone}",
} satisfies Partial<Record<StringKey, string>>;

export const valencianHandoverIntervals = {
  "handover_intervals.guide": "Llig la guia del traspàs",
  "copied_bills.intro":
    "Comptes oberts o impresos en la còpia amb què s’ha iniciat este servidor després d’un traspàs d’emergència o d’una restauració, i com ha acabat cada un. Per a la gestoria: contrasta’ls amb l’extracte del proveïdor de pagaments amb targeta i amb la caixa.",
  "copied_bills.empty":
    "No hi havia cap compte obert en les còpies amb què s’ha iniciat este servidor.",
  "copied_bills.ending.sold_on_old_box": "Tancat automàticament: pagat en el servidor anterior",
  "copied_bills.ending.paid_on_old_box": "Tancat com a pagat en el servidor anterior",
  "copied_bills.old.printed_paid": "Impresa en el servidor anterior, cobrada",
  "copied_bills.old.printed_unpaid": "Impresa en el servidor anterior, sense cobrar",
  "copied_bills.old.typed":
    "Segons la resposta del personal. No hi ha cap factura retornada vinculada a este compte.",
  "copied_bills.two_invoices": "Dos factures",
} satisfies Partial<Record<keyof typeof catalanHandoverIntervals, string>>;
