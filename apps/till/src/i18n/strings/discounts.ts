import type { StringKey } from "../strings.js";

export const catalanDiscounts = {
  "comp.title": "Aplica un descompte…",
  "comp.what": "A què",
  "comp.whole_dish": "Plat i extres",
  "comp.how_much": "Quant",
  "discount.kind_free": "de franc",
  "discount.kind_percent": "un percentatge",
  "discount.kind_amount": "un import",
  "discount.percent_up_to": "fins a un {percent}",
  "discount.bill_limit": "fins a {amount} per compte",
  "discount.make_free": "Deixa {n} {dish} de franc",
  "discount.make_one_free": "Deixa {dish} de franc",
  "discount.take_off": "Descompta {off} a {n} {dish}",
  "discount.take_off_one": "Descompta {off} a {dish}",
  "discount.take_off_bill": "Descompta {off} del compte",
  "discount.make_bill_free": "Deixa el compte de franc",
  "discount.reason_back": "{reason} · {dish}",
  "cancel.heading": "Cancel·la {dish}",
  "cancel.off_bill": "Treu-lo del compte",
  "cancel.started_charge": "Ja començat, es cobra",
  "cancel.started_charge_says": "Es manté al compte i la cuina deixa de preparar-lo",
  "cancel.started_no_charge": "Ja començat, no es cobra",
  "cancel.paid_still_charge": "Cancel·la, es cobra",
  "cancel.why": "Per què?",
  "cancel.why_optional": "Per què? (opcional)",
  "cancel.no_reason": "Sense motiu",
  "cancel.few_words": "Afegeix unes paraules",
  "cancel.answer_back": "{answer} · {n} {dish}",
  "cancel.confirm": "Cancel·la {n} {dish}",

  "adjust.whole_bill": "Tot el compte",
  "adjust.quantity": "Quants",
  "adjust.percent": "Percentatge de descompte",
  "adjust.amount": "Import del descompte",
  "adjust.continue": "Continua",
  "adjust.percent_invalid": "Introdueix un percentatge entre 0,01 i 100",
  "adjust.amount_invalid": "Introdueix un import, com ara 2,50",
  "adjust.amount_too_large": "Introdueix un import de fins a {total}",
  "adjust.over_simplified_limit": "El compte superaria el límit d’una factura simplificada.",
  "adjust.takes_off": "Descompta {amount} del compte",
  "adjust.bill_goes": "El compte quedarà en {after} (ara suma {before})",
  "adjust.bill_stays": "El compte es manté en {total}",
  "adjust.replaces_percent": "Substitueix el descompte del menú ({value}, {amount}).",
  "adjust.replaces_amount": "Substitueix el descompte del menú ({amount}).",
  "adjust.replaces_free": "Substitueix el descompte que deixava el menú de franc ({amount}).",
  "adjust.nearest":
    "Amb aquests preus, el descompte queda en {amount}. L’import demanat era {asked}.",
  "adjust.approval_reason": "El motiu «{reason}» requereix el PIN d’algú que el pugui autoritzar.",
  "adjust.approval_bill_limit": "Se supera el límit de descomptes del compte ({limit}).",
  "adjust.approval_served": "Cal el PIN d’algú que pugui autoritzar descomptes.",
  "adjust.approval_any": "Cal el PIN d’algú que ho pugui autoritzar.",
  "adjust.unconfirmed":
    "El servidor no ha respost. Pot ser que el canvi s’hagi desat. S’ha tornat a llegir el compte.",
  "adjust.unconfirmed_unread": "El servidor no ha respost. Pot ser que el canvi s’hagi desat.",
  "adjust.basket_changed":
    "La comanda ha canviat mentre la finestra era oberta. No s’ha enviat res.",
  "adjust.changed_bill": "El compte ha canviat en un altre dispositiu. S’ha tornat a llegir.",
  "adjust.changed_line": "Un altre dispositiu ha modificat {line}. S’ha tornat a llegir el compte.",
  "adjust.changed_line_gone":
    "{line} ja no és al compte després d’un canvi en un altre dispositiu. S’ha tornat a llegir el compte.",

  "bill_discount.heading": "Descomptes",
  "bill_discount.amount": "Descompte ({amount})",
  "bill_discount.set_menu": "Menú",
  "bill_discount.on_dish": "Descompte",
  "bill_discount.no_longer_applies": "Ja no s’aplica",
  "bill_discount.more_than_bill": "Supera el total del compte",
  "bill_discount.more_than_dish": "Supera el preu del plat",
  "bill_discount.remove_named": "Treu {name}",
  "bill_discount.removed": "S’ha tret: {name}",
  "bill_discount.approval_over":
    "Si el treus, els descomptes amb el motiu «{reason}» sumaran {takes} i superaran el límit en {over}.",
  "bill_discount.approval_past":
    "Si el treus, els descomptes amb el motiu «{reason}» superaran el límit.",
  "bill_discount.approval_changed": "El compte ha canviat. No s’ha fet servir el PIN.",
  "bill_discount.giving_over":
    "Amb aquest descompte, els del motiu «{reason}» sumaran {takes} i superaran el límit en {over}.",
  "bill_discount.giving_past": "Amb aquest descompte, els del motiu «{reason}» superaran el límit.",

  "discount_check.heading": "Revisa el descompte",
  "discount_check.heading_many": "Revisa {n} descomptes",
  "discount_check.remove": "Treu-lo",
  "discount_check.remove_named": "Treu-lo: {name}",
  "discount_check.replace": "Aplica un altre descompte",
  "discount_check.replace_named": "Aplica un altre descompte en lloc de «{name}»",
  "discount_check.back": "Torna al compte",
  "discount_check.target_bill": "el compte",
  "discount_check.target_dish": "el plat",
  "discount_check.target_extra": "l’extra",
  "discount_check.target_set_menu": "el menú",
  "discount_check.target_named": "{name}",
  "discount_check.what_percent": "descompte en {target} ({value})",
  "discount_check.what_amount": "descompte en {target} ({value})",
  "discount_check.what_comp": "{target} de franc",
  "discount_check.the_discount": "el {what}",
  "discount_check.gone": "{name} ja no s’aplica: {reason}.",
  "discount_check.gone_set_menu": "aquest menú ja no és al compte",
  "discount_check.gone_other": "el menú corresponent ja no és al compte",
  "discount_check.cut_bill": "{name} supera el preu dels plats del compte",
  "discount_check.cut_dish": "{name} supera el preu del plat",
  "discount_check.cut_extra": "{name} supera el preu de l’extra",
  "discount_check.cut_set_menu": "{name} supera el preu del menú",
  "discount_check.not_moved": "Un descompte ha impedit moure-ho",
  "discount_check.not_moved_many": "{n} descomptes han impedit moure-ho",
  "discount_check.not_cancelled": "Un descompte ha impedit la cancel·lació",
  "discount_check.not_cancelled_many": "{n} descomptes han impedit la cancel·lació",
  "discount_check.not_given": "Un descompte existent ha impedit aplicar el nou",
  "discount_check.not_given_many": "{n} descomptes existents han impedit aplicar el nou",
  "discount_check.not_changed": "Un descompte ha impedit el canvi",
  "discount_check.not_changed_many": "{n} descomptes han impedit el canvi",
  "discount_check.back_move": "Torna a «Mou plats»",
  "discount_check.back_split": "Torna a «Separa la taula»",
  "discount_check.not_split": "Un descompte ha impedit separar la taula",
  "discount_check.not_split_many": "{n} descomptes han impedit separar la taula",
  "discount_check.tip_not_kept": "La propina no s’ha desat per un descompte",
  "discount_check.tip_not_kept_many": "La propina no s’ha desat per {n} descomptes",
  "discount_check.placed_remove_only":
    "Un cop enviada la comanda, no es pot aplicar un altre descompte.",
  "discount_check.not_saved": "Un descompte ha impedit desar els canvis",
  "discount_check.not_saved_many": "{n} descomptes han impedit desar els canvis",
  "discount_check.not_paid": "Un descompte ha impedit el cobrament",
  "discount_check.not_paid_many": "{n} descomptes han impedit el cobrament",
  "discount_check.dish_changed":
    "{from} tenia un descompte ({amount}). Ara és {to}. Vols conservar el descompte ({amount}), canviar-lo o treure’l?",
  "discount_check.dish_repriced":
    "Ha canviat el preu de {dish}. Vols conservar el descompte ({amount}), canviar-lo o treure’l?",
  "discount_check.keep": "Conserva",
  "discount_check.keep_named": "Conserva: {name}",
  "discount_check.change_amount": "Canvia l’import",
  "discount_check.change_amount_named": "Canvia l’import: {name}",
  "discount_check.remove_whole": "Treu",
  "discount_check.remove_whole_named": "Treu: {name}",
  "discount_check.chosen": "Seleccionat",
  "discount_check.new_amount": "Nou import del descompte",
  "discount_check.new_amount_invalid": "Introdueix un import superior a zero i de fins a {amount}",
  "discount_check.confirm": "Confirma",
  "discount_check.not_permitted": "No tens permís per canviar ni treure descomptes.",
  "discount_check.past_limit":
    "Treure’l o canviar-lo fa que els descomptes del compte superin el límit.",
  "discount_check.past_over":
    "Si el treus o el canvies, els descomptes amb el motiu «{reason}» sumaran {takes} i superaran el límit en {over}.",
  "discount_check.past_reason":
    "Si el treus o el canvies, els descomptes amb el motiu «{reason}» superaran el límit.",
  "discount_check.past_bill_limit":
    "Si el treus o el canvies, els descomptes del compte superaran el límit ({limit}).",
  "discount_check.ask_approval": "Demana autorització",
  "discount_check.approvers_failed":
    "No s’ha pogut carregar la llista de persones que ho poden autoritzar.",
  "discount_check.approver_refused":
    "El PIN no s’ha acceptat o la persona no pot autoritzar descomptes.",
  "discount_check.new_amount_too_large": "El nou import supera el del descompte actual.",

  "cancel_below_paid.paid":
    "Si ho cancel·les, el compte queda per sota de l’import que ja s’ha pagat ({amount}).",
  "cancel_below_paid.unknown": "Si ho cancel·les, el compte queda per sota del que ja s’ha pagat.",
  "cancel_below_paid.remove_percent": "Treu el descompte ({value})",
  "cancel_below_paid.remove_amount": "Treu el descompte ({value})",
} satisfies Partial<Record<StringKey, string>>;

export const valencianDiscounts = {
  "cancel.off_bill": "Trau-lo del compte",
  "cancel.started_charge_says": "Es manté en el compte i la cuina deixa de preparar-lo",
  "cancel.few_words": "Afig unes paraules",
  "adjust.percent_invalid": "Introduïx un percentatge entre 0,01 i 100",
  "adjust.amount_invalid": "Introduïx un import, com ara 2,50",
  "adjust.amount_too_large": "Introduïx un import de fins a {total}",
  "adjust.replaces_percent": "Substituïx el descompte del menú ({value}, {amount}).",
  "adjust.replaces_amount": "Substituïx el descompte del menú ({amount}).",
  "adjust.replaces_free": "Substituïx el descompte que deixava el menú de franc ({amount}).",
  "adjust.nearest":
    "Amb estos preus, el descompte queda en {amount}. L’import demanat era {asked}.",
  "adjust.approval_reason": "El motiu «{reason}» requerix el PIN d’algú que el puga autoritzar.",
  "adjust.approval_served": "Cal el PIN d’algú que puga autoritzar descomptes.",
  "adjust.approval_any": "Cal el PIN d’algú que ho puga autoritzar.",
  "adjust.unconfirmed":
    "El servidor no ha respost. Pot ser que el canvi s’haja guardat. S’ha tornat a llegir el compte.",
  "adjust.unconfirmed_unread": "El servidor no ha respost. Pot ser que el canvi s’haja guardat.",
  "adjust.basket_changed":
    "La comanda ha canviat mentre la finestra estava oberta. No s’ha enviat res.",
  "adjust.changed_line_gone":
    "{line} ja no està en el compte després d’un canvi en un altre dispositiu. S’ha tornat a llegir el compte.",
  "bill_discount.remove_named": "Trau {name}",
  "bill_discount.approval_over":
    "Si el traus, els descomptes amb el motiu «{reason}» sumaran {takes} i superaran el límit en {over}.",
  "bill_discount.approval_past":
    "Si el traus, els descomptes amb el motiu «{reason}» superaran el límit.",
  "bill_discount.giving_over":
    "Amb este descompte, els del motiu «{reason}» sumaran {takes} i superaran el límit en {over}.",
  "bill_discount.giving_past": "Amb este descompte, els del motiu «{reason}» superaran el límit.",
  "discount_check.remove": "Trau-lo",
  "discount_check.remove_named": "Trau-lo: {name}",
  "discount_check.gone_set_menu": "este menú ja no està en el compte",
  "discount_check.gone_other": "el menú corresponent ja no està en el compte",
  "discount_check.tip_not_kept": "La propina no s’ha guardat per un descompte",
  "discount_check.tip_not_kept_many": "La propina no s’ha guardat per {n} descomptes",
  "discount_check.not_saved": "Un descompte ha impedit guardar els canvis",
  "discount_check.not_saved_many": "{n} descomptes han impedit guardar els canvis",
  "discount_check.placed_remove_only":
    "Una vegada enviada la comanda, no es pot aplicar un altre descompte.",
  "discount_check.dish_changed":
    "{from} tenia un descompte ({amount}). Ara és {to}. Vols conservar el descompte ({amount}), canviar-lo o traure’l?",
  "discount_check.dish_repriced":
    "Ha canviat el preu de {dish}. Vols conservar el descompte ({amount}), canviar-lo o traure’l?",
  "discount_check.remove_whole": "Trau",
  "discount_check.remove_whole_named": "Trau: {name}",
  "discount_check.new_amount_invalid": "Introduïx un import superior a zero i de fins a {amount}",
  "discount_check.not_permitted": "No tens permís per a canviar ni traure descomptes.",
  "discount_check.past_limit":
    "Traure’l o canviar-lo fa que els descomptes del compte superen el límit.",
  "discount_check.past_over":
    "Si el traus o el canvies, els descomptes amb el motiu «{reason}» sumaran {takes} i superaran el límit en {over}.",
  "discount_check.past_reason":
    "Si el traus o el canvies, els descomptes amb el motiu «{reason}» superaran el límit.",
  "discount_check.past_bill_limit":
    "Si el traus o el canvies, els descomptes del compte superaran el límit ({limit}).",
  "cancel_below_paid.paid":
    "Si ho cancel·les, el compte queda per davall de l’import que ja s’ha pagat ({amount}).",
  "cancel_below_paid.unknown":
    "Si ho cancel·les, el compte queda per davall del que ja s’ha pagat.",
  "cancel_below_paid.remove_percent": "Trau el descompte ({value})",
  "cancel_below_paid.remove_amount": "Trau el descompte ({value})",
} satisfies Partial<Record<StringKey, string>>;
