import type { StringKey } from "../strings.js";

export const catalanCorrections = {
  "action.new_sale": "Nova venda",
  "settlement.document": "Document per al client",
  "settlement.full_invoice": "Factura completa",
  "settlement.done": "Fet",
  "settlement.closing_prints": "En tancar, s’imprimeix el tiquet si no l’envies per correu.",
  "settlement.closing_prints_no_email": "En tancar, s’imprimeix el tiquet.",
  "settlement.closing_switched_off":
    "{printer} està apagada. El tiquet s’imprimirà quan es torni a encendre.",
  "settlement.closing_no_printer":
    "Aquest dispositiu no té impressora de tiquets. El tiquet s’imprimirà si en té una en el termini d’un dia.",
  "settlement.closing_not_allowed":
    "Aquest dispositiu no pot imprimir tiquets ni enviar-los per correu.",
  "settlement.replacement_unavailable":
    "Encara no es pot convertir el tiquet en una factura completa.",
  "adjust.no_reasons": "Encara no hi ha cap motiu disponible.",
  "adjust.note": "Nota",
  "adjust.note_required": "Aquest motiu requereix una nota",
  "adjust.reason": "Motiu",
  "adjust.reason_required": "Tria un motiu",
  "adjust.reasons_error": "No s’han pogut carregar els motius.",
  "deferred_close.bill": "Compte",
  "deferred_close.invoice": "Factura",
  "deferred_close.simplified": "Factura simplificada",
  "deferred_close.final":
    "El client pagarà més endavant. El compte es tanca ara i Waitron no registrarà el pagament quan arribi.",
  "deferred_close.issue_and_close": "Emet factura i tanca",
  "deferred_close.close": "Tanca el compte",
  "deferred_close.payment_unconfirmed":
    "No s’ha pogut confirmar un pagament d’aquest compte. Pot ser que s’hagi fet.",
  "deferred_close.unanswered": "El servidor no ha respost.",
  "deferred_close.ticket_unread":
    "S’ha tancat el compte amb pagament ajornat. No s’ha pogut carregar el tiquet.",
  "deferred_close.already_closed": "Aquest compte ja està tancat amb pagament ajornat.",
  "meal_end.mark_served": "Marca com a servits els plats enviats",
  "meal_end.unserved_heading": "Encara per servir",
  "receipt.error": "No s’ha pogut imprimir el tiquet.",
  "refresh.held_after_sale":
    "La venda s’ha registrat, però no s’ha pogut actualitzar la llista de comandes aparcades.",
  "refund.provider_balance_unavailable":
    "El proveïdor de la targeta encara no pot fer la devolució.",
  "reprint.error": "No s’ha pogut tornar a imprimir el tiquet.",
  "finish_table.unserved": "{n} plats sense servir",
  "finish_table.preparation_known": "Preparació començada: {answer}",
  "finish_table.preparation_required": "Indica si ja ha començat la preparació",
  "finish_table.collect": "Ho recolliran al taulell",
  "finish_table.free_refunded": "De franc: es retorna amb els plats pagats",
  "finish_table.free_kept": "De franc: no es retornen diners",
  "cancel_item.preparation": "Ja se n’ha començat la preparació?",
  "cancel_item.yes": "Sí",
  "cancel_item.no": "No",
  "cancel_item.refund_at_till": "Aquest dispositiu no pot retornar aquest pagament.",
  "cancel_item.refund": "Cancel·la i retorna {amount}",
  "cancel_item.with_free": "També es retiren els plats de franc: {dishes}",
  "cancel_item.free_served":
    "Ja s’ha servit un plat de franc que anava amb aquest i no es pot retirar.",
  "cancel_item.unavailable": "Aquest plat no es pot cancel·lar aquí.",
  "tender_refund.refresh_failed":
    "S’ha registrat la devolució, però no s’han pogut actualitzar els saldos dels pagaments.",
  "tender_refund.read_failed": "No s’han pogut carregar els pagaments que es poden retornar.",
  "give_back.approval_title": "Cal l’aprovació d’un responsable",
  "give_back.approval_prompt":
    "Un responsable o encarregat ha d’aprovar la devolució. Passa-li el telèfon.",
  "give_back.loading": "S’està carregant el tiquet…",
  "give_back.read_failed": "No s’ha pogut carregar el tiquet. No ha canviat res.",
  "give_back.what_for": "Què es retorna?",
  "give_back.dishes": "Plats",
  "give_back.dishes_hint": "Algun plat no ha arribat o no estava bé.",
  "give_back.goodwill": "Un import",
  "give_back.goodwill_hint": "Per exemple, per una queixa.",
  "give_back.extra": "La propina",
  "give_back.extra_hint": "Una part o tot l’import de {amount} pagat de més.",
  "give_back.which": "Quins plats?",
  "give_back.use_cancel":
    "Si el plat no s’ha servit, fes servir Cancel·la a la comanda quan estigui disponible.",
  "give_back.cancel_first": "Retorna primer l’import de les racions cancel·lades.",
  "give_back.discount": "Descompte",
  "give_back.refunding_portions": "Per retornar",
  "give_back.credited": "Descompte aplicat: {amount}",
  "give_back.cancelled_owed": "Cancel·lat, sense servir",
  "give_back.cancelled_back": "Cancel·lat, import retornat",
  "give_back.cancelled_waiting": "Cancel·lat, devolució pendent del proveïdor de la targeta",
  "give_back.given_free": "De franc",
  "give_back.amount": "Import per retornar",
  "give_back.why": "Motiu",
  "give_back.up_to": "Es poden retornar fins a {amount}.",
  "give_back.dish_limit": "Es pot retornar un màxim de {amount} per aquests plats.",
  "give_back.amount_invalid": "Introdueix un import superior a zero i de fins a {amount}.",
  "give_back.extra_amount": "Import pagat de més per retornar",
  "give_back.extra_too": "Retorna també l’import pagat de més ({amount})",
  "give_back.how": "Com retornar",
  "give_back.next": "Següent",
  "give_back.next_amount": "Següent · {amount}",
  "give_back.back_to": "Pagament per retornar",
  "give_back.way_cash": "Des del calaix",
  "give_back.way_reader": "Amb el lector de targetes",
  "give_back.way_terminal": "A l’altre datàfon",
  "give_back.method_cash": "Efectiu",
  "give_back.method_card": "Targeta",
  "give_back.method_terminal": "Un altre datàfon",
  "give_back.method_limit": "fins a {amount}",
  "give_back.change_amount": "Aquest import no es pot retornar així.",
  "give_back.corrective_printed_a4": "Correcció de factura: s’imprimeix en A4 · {printer}",
  "give_back.corrective_printed_receipt":
    "Correcció de factura: s’imprimeix a la impressora de tiquets",
  "give_back.corrective_printed_receipt_on":
    "Correcció de factura: s’imprimeix a la impressora de tiquets · {printer}",
  "give_back.corrective_emailed": "Correcció de factura: s’envia per correu a {address}",
  "give_back.corrective_emailed_customer": "Correcció de factura: s’envia per correu al client",
  "give_back.corrective_not_sent":
    "Correcció de factura: disponible a «Cerca un compte», sense enviar",
  "give_back.corrective_change": "Canvia",
  "give_back.corrective_heading": "Correcció de factura",
  "give_back.cancellation_printed_a4": "Factura d’anul·lació: s’imprimeix en A4 · {printer}",
  "give_back.cancellation_printed_receipt":
    "Factura d’anul·lació: s’imprimeix a la impressora de tiquets",
  "give_back.cancellation_printed_receipt_on":
    "Factura d’anul·lació: s’imprimeix a la impressora de tiquets · {printer}",
  "give_back.cancellation_emailed": "Factura d’anul·lació: s’envia per correu a {address}",
  "give_back.cancellation_emailed_customer": "Factura d’anul·lació: s’envia per correu al client",
  "give_back.cancellation_not_sent":
    "Factura d’anul·lació: disponible a «Cerca un compte», sense enviar",
  "give_back.cancellation_heading": "Factura d’anul·lació",
  "give_back.corrective_printer_invalid": "La impressora ja no està disponible.",
  "give_back.corrective_email_unavailable": "Ara no es pot enviar per correu.",
  "give_back.corrective_invalid": "No es pot enviar així.",
  "give_back.submit": "Retorna {amount}",
  "give_back.submit_any": "Retorna",
  "give_back.preview_failed":
    "No s’ha pogut contactar amb el servidor per comprovar la devolució. No s’ha retornat res.",
  "give_back.way_not_here": "El perfil d’aquest dispositiu no permet fer la devolució així.",
  "give_back.changed_while_checking": "La devolució ha canviat mentre es comprovava.",
  "give_back.terminal_heading": "Fes la devolució a l’altre datàfon",
  "give_back.terminal_explain":
    "El pagament amb targeta es va fer en un altre datàfon i Waitron no el pot retornar. Retorna {amount} en aquell datàfon i confirma-ho aquí.",
  "give_back.terminal_done": "He retornat {amount} a l’altre datàfon",
  "give_back.terminal_required": "Confirma que has retornat els diners a l’altre datàfon.",
  "give_back.terminal_pin":
    "Després, un responsable o encarregat autoritza que es registri la devolució amb el seu PIN.",
  "give_back.terminal_record": "Registra la devolució",
  "give_back.sending": "S’està fent la devolució…",
  "give_back.approvers_failed":
    "No s’ha pogut carregar la llista de persones que ho poden aprovar. No s’ha retornat res.",
  "give_back.nothing_given": "No s’ha retornat res.",
  "give_back.storage":
    "Aquest dispositiu no ha pogut desar la devolució abans d’enviar-la. No s’ha retornat res.",
  "give_back.lost":
    "El servidor no ha respost i no se sap si s’ha fet la devolució. La mateixa devolució només es fa una vegada.",
  "give_back.busy":
    "Una devolució d’aquest tiquet encara espera resposta del servidor. No s’ha enviat res més.",
  "give_back.send_again": "Torna-ho a enviar",
  "give_back.uw_card_refused":
    "S’ha rebutjat una devolució a la targeta d’aquest tiquet. No s’ha retornat res.",
  "give_back.done_cash": "S’han retornat {amount} en efectiu. Dona’ls al client.",
  "give_back.done_card_any": "S’han retornat {amount} a la targeta.",
  "give_back.done_card": "S’han retornat {amount} a la targeta {card}.",
  "give_back.refunded_card": "Retornat a la targeta {card}: {amount}",
  "give_back.done_terminal": "S’ha registrat la devolució de {amount} feta a l’altre datàfon.",
  "give_back.print_later": "Correcció de tiquet: disponible a «Cerca un compte». No s’ha imprès.",
  "give_back.print_later_invoice": "Correcció de factura: disponible a «Cerca un compte».",
  "give_back.print_later_cancellation":
    "Tiquet d’anul·lació: disponible a «Cerca un compte». No s’ha imprès.",
  "give_back.print_later_cancellation_invoice":
    "Factura d’anul·lació: disponible a «Cerca un compte».",
  "give_back.printing_on_receipt_not_a4":
    "La factura de la devolució s’està imprimint en paper de tiquet en lloc de fer-ho en A4.",
  "give_back.printed_on_receipt_not_a4":
    "La factura de la devolució s’ha imprès en paper de tiquet en lloc de fer-ho en A4.",
  "give_back.corrective_done_printing":
    "S’està imprimint la factura de la devolució per a {customer} ({amount}).",
  "give_back.corrective_done_printed":
    "S’ha imprès la factura de la devolució per a {customer} ({amount}).",
  "give_back.corrective_done_held":
    "La factura de la devolució per a {customer} ({amount}) està pendent a la impressora d’oficina.",
  "give_back.corrective_done_emailing":
    "S’està enviant a {email} la factura de la devolució per a {customer} ({amount}).",
  "give_back.corrective_done_emailed":
    "S’ha enviat a {email} la factura de la devolució per a {customer} ({amount}).",
  "give_back.cancellation_printing_on_receipt_not_a4":
    "La factura d’anul·lació s’està imprimint en paper de tiquet en lloc de fer-ho en A4.",
  "give_back.cancellation_printed_on_receipt_not_a4":
    "La factura d’anul·lació s’ha imprès en paper de tiquet en lloc de fer-ho en A4.",
  "give_back.cancellation_done_printing":
    "S’està imprimint la factura d’anul·lació per a {customer} ({amount}).",
  "give_back.cancellation_done_printed":
    "S’ha imprès la factura d’anul·lació per a {customer} ({amount}).",
  "give_back.cancellation_done_held":
    "La factura d’anul·lació per a {customer} ({amount}) està pendent a la impressora d’oficina.",
  "give_back.cancellation_done_emailing":
    "S’està enviant a {email} la factura d’anul·lació per a {customer} ({amount}).",
  "give_back.cancellation_done_emailed":
    "S’ha enviat a {email} la factura d’anul·lació per a {customer} ({amount}).",
  "give_back.pending": "La devolució de {amount} espera la resposta del proveïdor de la targeta.",
  "give_back.rest":
    "Queden pendents de retornar {amount} fins que respongui el proveïdor de la targeta.",
  "give_back.check_again": "Comprova-ho de nou",
  "give_back.pending_unanswered": "El proveïdor de la targeta encara no ha respost.",
  "give_back.rest_ready": "Queden pendents de retornar {amount}.",
  "give_back.send_rest": "Retorna la resta",
  "give_back.still_waiting":
    "El proveïdor de la targeta encara no ha respost. La resta continua pendent en aquest dispositiu.",
  "give_back.rest_failed":
    "El proveïdor de la targeta no ha fet la primera devolució i no s’ha enviat la resta. No s’ha retornat res més.",
  "give_back.under_way": "Devolució en curs",
  "give_back.done": "Fet",
  "give_back.refunded": "Retornat",
  "give_back.result_waiting": "Devolució pendent",
  "give_back.result_failed": "No s’ha pogut fer la devolució",
  "give_back.result_partial": "Retornat en part",
  "give_back.back_receipt": "Torna al tiquet",
  "give_back.corrective_number": "Factura de la devolució {number}",
  "give_back.cancellation_number": "Factura d’anul·lació {number}",
  "give_back.uw_back": "S’han retornat {back} d’un total de {gross}.",
  "give_back.uw_left": "Queden {amount} per retornar.",
  "give_back.uw_cash": "Retorna {amount} en efectiu",
  "give_back.uw_cash_hint": "S’obre el calaix.",
  "give_back.uw_cash_given": "Dona {amount} en efectiu al client.",
  "give_back.uw_no_cash": "Aquest dispositiu no pot fer devolucions en efectiu.",
  "give_back.uw_card": "Retorna {amount} a la targeta {card}",
  "give_back.uw_card_any": "Retorna {amount} a la targeta",
  "give_back.uw_card_hint": "Es retorna amb el lector de targetes.",
  "give_back.uw_terminal_hint":
    "Fes la devolució a l’altre datàfon. Després, un responsable o encarregat autoritza que es registri amb el seu PIN.",
  "give_back.uw_terminal_hint_no_pin": "Fes la devolució a l’altre datàfon.",
  "give_back.uw_card_unread": "No s’ha pogut carregar el pagament amb targeta. No s’ha enviat res.",
  "give_back.uw_card_changed":
    "El pagament amb targeta ha canviat des que s’ha mostrat. No s’ha enviat res.",
  "give_back.uw_card_failed":
    "El proveïdor de la targeta no ha fet la devolució. No s’han retornat aquests diners.",
  "give_back.uw_approvers_failed":
    "No s’ha pogut carregar la llista de persones que ho poden aprovar. No ha canviat res.",
  "give_back.uw_close": "Tanca",
  "give_back.uw_card_waiting":
    "Una devolució anterior a la targeta d’aquest tiquet encara espera resposta. No s’ha enviat res.",
  "give_back.uw_finish": "Acaba",
  "give_back.uw_finish_hint": "Es registra l’import retornat de {amount}.",
  "give_back.uw_stop": "Atura’t aquí",
  "give_back.uw_stop_hint": "Es manté l’import de {amount} ja retornat. No es retorna res més.",
  "give_back.uw_cancel": "Cancel·la aquesta devolució",
  "give_back.uw_cancel_hint": "Encara no s’ha retornat res.",
  "give_back.uw_finished": "S’ha registrat l’import retornat de {amount}.",
  "give_back.uw_cancelled": "S’ha cancel·lat la devolució. No s’ha retornat res.",
  "give_back.uw_closed": "La devolució s’ha tancat. Es manté l’import retornat de {amount}.",
  "give_back.uw_finish_unrecorded": "Es manté l’import que ja s’ha retornat.",
  "give_back.uw_unknown":
    "El servidor no ha respost i no se sap si s’ha completat la sol·licitud. La mateixa sol·licitud només pot retornar diners una vegada.",
  "give_back.uw_unknown_end": "El servidor no ha respost i no se sap si s’ha tancat la devolució.",
  "bill_refund.title": "Retorna un pagament",
  "bill_refund.no_eligible_payment": "No es pot retornar cap pagament d’aquest compte.",
  "bill_refund.excess_on_advance": "L’import de més es va pagar a compte.",
  "bill_refund.overpaid_title": "Retorna {amount} pagats de més a {bill}",
  "bill_refund.table_bill": "{bill}",
  "bill_refund.choose_payment": "Retorna un altre pagament",
  "bill_refund.card_digits": "Targeta acabada en {last4}",
  "bill_refund.close": "Tanca la devolució",
  "bill_refund.closes":
    "Amb qualsevol de les dues opcions, {bill} es tanca amb un total de {total}.",
  "bill_refund.counter_order": "la comanda",
  "bill_refund.named_counter_order": "la comanda de {bill}",
  "bill_refund.payment_time": "Pagament de {amount} · {time}",
  "bill_refund.how_much": "Quin import vols retornar?",
  "bill_refund.whole": "Tot el pagament: {amount}",
  "bill_refund.whole_tip": "Tot el pagament: {amount}, amb {tip} de propina",
  "bill_refund.part": "Una part",
  "bill_refund.amount": "Import per retornar",
  "bill_refund.amount_invalid": "Introdueix un import superior a zero i de fins a {amount}",
  "bill_refund.reason_long": "El motiu pot tenir fins a 500 caràcters",
  "bill_refund.continue": "Retorna {amount}",
  "bill_refund.approval_next":
    "Si no pots fer devolucions, després ho aprova un responsable o encarregat amb el seu PIN.",
  "bill_refund.terminal_next":
    "Fes la devolució al datàfon on es va fer el pagament. Després l’aprova un responsable o encarregat amb el seu PIN.",
  "bill_refund.terminal":
    "El pagament amb targeta es va fer en un altre datàfon i Waitron no el pot retornar. Retorna {amount} en aquell datàfon i confirma-ho aquí. Un responsable o encarregat ho aprova amb el seu PIN.",
  "bill_refund.terminal_next_no_pin": "Fes la devolució al datàfon on es va fer el pagament.",
  "bill_refund.terminal_no_pin":
    "El pagament amb targeta es va fer en un altre datàfon i Waitron no el pot retornar. Retorna {amount} en aquell datàfon i confirma-ho aquí.",
  "bill_refund.terminal_done": "Retornat al datàfon",
  "bill_refund.approvers_failed":
    "No s’ha pogut carregar la llista de persones que ho poden aprovar.",
  "bill_refund.unconfirmed": "No hi ha hagut resposta i pot ser que la devolució s’hagi fet.",
  "cancel_credit.action": "No s’ha servit res",
  "cancel_credit.title": "No s’ha servit res",
  "cancel_credit.scope":
    "Només si no s’ha servit res. Si s’ha imprès el tiquet, recupera’l dels clients.",
  "cancel_credit.reason": "Motiu",
  "cancel_credit.reason_invalid": "Indica per què s’anul·la el compte",
  "cancel_credit.reason_long": "El motiu pot tenir fins a 500 caràcters",
  "cancel_credit.approval_next":
    "Si no pots anul·lar vendes, després ho aprova amb el seu PIN algú que tingui permís.",
  "cancel_credit.confirm": "No s’ha servit res",
  "cancel_credit.unconfirmed": "No hi ha hagut resposta i pot ser que el compte s’hagi anul·lat.",
  "cancel_credit.refused_payments": "El compte té un pagament i no se’n pot anul·lar el tiquet.",
  "cancel_credit.refused_not_permitted": "La persona que ho ha aprovat no té permís per fer-ho.",
  "cancel_credit.served": "Aquests plats s’han servit o cobrat i no es pot anul·lar el tiquet.",
  "cancel_credit.done": "S’ha anul·lat el compte. S’ha emès el tiquet d’anul·lació {number}.",
  "cancel_credit.done_unnumbered": "S’ha anul·lat el compte. S’ha emès un tiquet d’anul·lació.",
  "cancel_credit.voided": "Tiquet {number} anul·lat.",
  "cancel_credit.voided_unnumbered": "S’ha anul·lat el tiquet.",
  "cancel_credit.scope_full":
    "Només si no s’ha servit res. S’anul·la la factura i s’envia a {customer} una factura que confirma l’anul·lació.",
  "cancel_credit.approval_full":
    "Si no pots anul·lar factures, després ho aprova amb el seu PIN algú que tingui permís.",
  "cancel_credit.done_full":
    "S’ha anul·lat el compte. S’ha emès la factura d’anul·lació {number} per a {customer}.",
  "cancel_credit.done_full_unnumbered":
    "S’ha anul·lat el compte. S’ha emès una factura d’anul·lació per a {customer}.",
  "cancel_credit.refused_payments_full":
    "El compte té un pagament i no se’n pot anul·lar la factura.",
  "cancel_credit.served_full":
    "Aquests plats s’han servit o cobrat i no es pot anul·lar la factura.",
  "refund_payout.no_drawer": "Aquest dispositiu no té cap calaix assignat.",
  "refund_payout.cash_drawer": "S’obre el calaix.",
  "refund_payout.for_card": "Per a aquesta targeta",
  "refund_payout.cash": "En efectiu",
  "refund_payout.card": "A la targeta",
  "refund_payout.pin": "Introdueix un PIN amb permís per fer devolucions en efectiu",
  "refund_payout.pin_hint": "Cal un PIN amb permís per fer devolucions en efectiu.",
  "refund_payout.amount": "Es retornaran {amount} en efectiu.",
  "refund_payout.drawer":
    "S’obre el calaix. Als totals del dia hi consta una devolució en efectiu d’un pagament amb targeta.",
  "refund_payout.given": "Retornat en efectiu: {amount}",
  "bill_refund.done_cash": "S’han retornat {amount}. Dona’ls en efectiu.",
  "bill_refund.done_card": "S’han retornat {amount} a la targeta.",
  "bill_refund.done_terminal": "S’ha registrat la devolució de {amount} feta al datàfon.",
  "bill_refund.pending":
    "La devolució de {amount} a la targeta està pendent del proveïdor de la targeta. Fins que no acabi, el compte no admet cobraments ni devolucions i no se’n pot canviar l’import. Encara pots enviar plats a la cuina i demanar que els preparin.",
  "bill_refund.failed":
    "No s’ha completat la devolució de {amount} a la targeta. No s’ha retornat res.",
  "full_invoice.made_printing": "S’està imprimint la factura completa {number} per a {name}.",
  "full_invoice.made_held": "La factura completa {number} per a {name} està en espera a {printer}.",
  "full_invoice.made_emailing":
    "S’està enviant la factura completa {number} per a {name} a {address} per correu electrònic.",
  "full_invoice.made":
    "S’ha emès la factura completa {number} per a {name}. Des d’aquí pots imprimir-la o enviar-la per correu.",
  "full_invoice.no_answer":
    "El servidor no ha respost. Si la factura completa ja s’ha emès, en repetir la sol·licitud s’obrirà la mateixa factura.",
  "customer_change.same":
    "El client rep una factura actualitzada amb aquestes dades. Els imports no canvien.",
  "customer_change.other":
    "Es canvia de client. S’anul·la la factura de {old} i se n’emet una de nova a nom d’aquest client.",
  "customer_change.confirm_same": "Emet la factura actualitzada",
  "customer_change.confirm_other": "Emet la factura nova",
  "customer_change.done_same": "Factura actualitzada {number} per a {customer}: {sent}.",
  "customer_change.done_moved": "Factura {number} per a {customer}: {sent}.",
  "customer_change.done_cancels": "La factura {corrective} anul·la la {old}.",
  "customer_change.sent_printing": "s’està imprimint",
  "customer_change.sent_printed": "s’ha imprès",
  "customer_change.sent_held": "en espera a la impressora d’oficina",
  "customer_change.sent_emailing": "s’està enviant per correu a {email}",
  "customer_change.sent_emailed": "s’ha enviat per correu a {email}",
  "customer_change.sent_issued": "s’ha emès",
  "customer_change.sent_failed": "s’ha emès, però no s’ha pogut enviar",
  "customer_change.send_again": "Torna a enviar {number}",
  "customer_change.email_failed_not_set_up":
    "No s’ha pogut enviar el correu perquè aquest servidor no té el correu configurat.",
  "customer_change.email_failed_no_receipt_contact":
    "No s’ha pogut enviar el correu perquè el tiquet d’aquest compte no té cap adreça de contacte.",
  "customer_change.email_failed_host_not_found":
    "No s’ha pogut enviar el correu perquè no s’ha trobat el servidor de correu.",
  "customer_change.email_failed_connection_refused":
    "No s’ha pogut enviar el correu perquè el servidor de correu ha rebutjat la connexió.",
  "customer_change.email_failed_encryption":
    "No s’ha pogut enviar el correu perquè el servidor de correu no ha establert una connexió xifrada.",
  "customer_change.email_failed_certificate":
    "No s’ha pogut enviar el correu perquè el certificat del servidor de correu no és de confiança.",
  "customer_change.email_failed_login_refused":
    "No s’ha pogut enviar el correu perquè el servidor de correu ha rebutjat el nom d’usuari i la contrasenya.",
  "customer_change.email_failed_login_required":
    "No s’ha pogut enviar el correu perquè el servidor de correu demana un nom d’usuari i una contrasenya.",
  "customer_change.email_failed_timeout":
    "No s’ha pogut enviar el correu perquè el servidor de correu no ha respost a temps.",
  "customer_change.email_failed_server_refused": "El servidor de correu ha rebutjat el missatge.",
  "customer_change.email_failed_cloud_refused": "Waitron Cloud no ha acceptat el missatge.",
  "customer_change.email_failed_address_refused":
    "El servidor de correu ha rebutjat l’adreça {email}.",
  "customer_change.email_failed_address_refused_unnamed":
    "El servidor de correu ha rebutjat l’adreça.",
  "customer_change.email_failed_allowance":
    "No s’ha pogut enviar el correu perquè l’establiment ha esgotat el límit d’enviaments de Waitron Cloud.",
  "customer_change.print_document": "Imprimeix {number}",
  "customer_change.advance_taken_off":
    "No es pot canviar el client perquè la factura descompta un pagament a compte facturat a un client.",
  "customer_change.is_advance":
    "No es pot canviar el client perquè la factura correspon a un pagament a compte.",
  "customer_change.already_moved":
    "No es pot canviar el client perquè la factura substitueix una altra factura o una altra ja l’ha substituït.",
  "customer_change.reissue":
    "S’anul·la la factura de {old} i se n’emet una de nova amb aquestes dades.",
  "customer_change.invoice_heading": "Factura nova",
  "customer_change.invoice_printed_a4": "Factura nova: s’imprimeix en A4 · {printer}",
  "customer_change.invoice_printed_receipt": "Factura nova: s’imprimeix a la impressora de tiquets",
  "customer_change.invoice_printed_receipt_on":
    "Factura nova: s’imprimeix a la impressora de tiquets · {printer}",
  "customer_change.invoice_emailed": "Factura nova: s’envia per correu a {address}",
  "customer_change.invoice_emailed_customer": "Factura nova: s’envia per correu al client",
  "customer_change.invoice_not_sent": "Factura nova: disponible a «Cerca un compte», sense enviar",
  "invoice.retry_original": "Torna a provar d’imprimir l’original",
  "invoice.retry_original_on": "Torna a provar d’imprimir l’original a {printer}",
  "invoice.receipt_instead_on": "Imprimeix a {printer}",
  "invoice.print_original": "Imprimeix l’original",
  "invoice.check_print": "Comprova la impressió",
  "invoice.print_done": "S’ha acabat d’imprimir. Lliura l’original al client.",
  "invoice.print_failed": "No s’ha pogut imprimir.",
  "invoice.print_failed_deleted":
    "S’ha suprimit la impressora. Waitron no tornarà a provar d’imprimir-hi l’original.",
  "invoice.print_failed_deleted_choose":
    "S’ha suprimit la impressora. Waitron no tornarà a provar d’imprimir-hi l’original.",
  "invoice.print_failed_check": "No s’ha pogut imprimir. Pot ser que la factura ja s’hagi lliurat.",
  "invoice.printer_fallback": "{chosen} no estava disponible i la factura s’ha enviat a {printer}.",
  "invoice.print_failed_withdrawn":
    "No s’ha pogut imprimir. Aquest dispositiu no pot imprimir factures amb aquesta impressora.",
  "invoice.print_auto_retry": "No s’ha pogut imprimir. Hi ha un reintent automàtic pendent.",
  "invoice.print_printing": "S’està imprimint l’original.",
  "invoice.print_queued": "L’original està pendent d’imprimir.",
  "invoice.print_not_queued": "L’original no s’ha enviat a cap impressora.",
  "invoice.print_checking": "S’està comprovant la impressió de l’original…",
  "invoice.print_status_failed": "No s’ha pogut comprovar la impressió de l’original.",
  "invoice.not_delivered": "Factura completa sense lliurar",
  "invoice.may_not_be_delivered": "Pot ser que la factura completa no s’hagi lliurat",
  "invoice.delivered": "Factura completa lliurada",
  "invoice.corrective_not_delivered": "Correcció de factura sense lliurar",
  "invoice.corrective_may_not_be_delivered":
    "Pot ser que la correcció de la factura no s’hagi lliurat",
  "invoice.corrective_delivered": "Correcció de factura lliurada",
  "invoice.cancellation_not_delivered": "Factura d’anul·lació sense lliurar",
  "invoice.cancellation_may_not_be_delivered":
    "Pot ser que la factura d’anul·lació no s’hagi lliurat",
  "invoice.cancellation_delivered": "Factura d’anul·lació lliurada",
  "invoice.confirm_handover": "He lliurat l’original al client",
  "invoice.handover_confirmed": "Lliurament al client confirmat",
  "invoice.print_completed": "S’ha acabat d’imprimir.",
  "invoice.handover_failed": "No s’ha pogut confirmar el lliurament al client.",
  "invoice.delivery_waiting_office": "En espera de la impressora d’oficina.",
  "invoice.delivery_sending": "S’està enviant la factura.",
  "invoice.delivery_sent_a4": "Impresa en A4.",
  "invoice.delivery_sent_email": "Enviada per correu electrònic.",
  "invoice.delivery_email_address": "Última adreça de correu: {address}",
  "invoice.delivery_failed": "No s’ha lliurat.",
  "invoice.delivery_unknown": "Pot ser que no s’hagi lliurat.",
  "invoice.delivery_unknown_held": "Pot ser que encara s’imprimeixi.",
  "invoice.delivery_late_success": "Finalment s’ha completat un intent de lliurament.",
  "invoice.delivery_late_check": "Pot ser que la factura ja hagi arribat al client.",
  "invoice.delivery_held": "En espera a la impressora d’oficina ({reason}).",
  "invoice.delivery_read_failed": "No s’ha pogut comprovar el lliurament de la factura.",
  "invoice.delivery_error": "No s’ha pogut enviar la factura.",
  "invoice.print_it_again": "Torna a imprimir",
  "invoice.a4_stopped_answering":
    "{printer} ha deixat de respondre. Pot ser que la factura ja s’hagi imprès.",
  "invoice.a4_check_paper": "Pot ser que la factura ja s’hagi imprès.",
  "invoice.delivery_rechecking":
    "No s’ha pogut comprovar el lliurament de la factura. S’està tornant a comprovar…",
  "invoice.print_rechecking":
    "No s’ha pogut comprovar la impressió de l’original. S’està tornant a comprovar…",
  "invoice.send_on_again": "Torna a enviar a {printer}",
  "invoice.printer_read_failed": "No s’han pogut carregar les impressores de factures.",
  "invoice.no_printers": "No hi ha impressores de factures disponibles.",
  "invoice.receipt_instead": "Imprimeix a la impressora de tiquets",
  "invoice.email_send": "Envia per correu electrònic",
  "invoice.email_copy": "Envia’n una còpia per correu electrònic",
  "invoice.email_other": "Envia a una altra adreça",
  "invoice.email_again": "Torna a enviar el correu",
  "invoice.identifier_type": "Tipus d’identificador",
  "invoice.identifier_country": "País emissor",
  "invoice.document_number": "Número de document",
  "invoice.identifier_required":
    "La factura completa necessita un identificador. Introdueix un NIF espanyol o tria el tipus de document i el país emissor i indica’n el número.",
  "invoice.document_number_invalid":
    "Introdueix el número tal com figura al document, amb un màxim de 20 caràcters.",
  "invoice.document_type_invalid":
    "Tria un document vàlid per al país emissor. Espanya admet el passaport.",
  "invoice.document_country_required": "Tria el país que ha emès el document.",
  "invoice.country_required": "Tria el país de l’adreça.",
  "invoice.identifier.tax-number": "NIF espanyol",
  "invoice.identifier.vat-number": "Número d’IVA",
  "invoice.identifier.passport": "Passaport",
  "invoice.identifier.residence-country-id": "Document d’identitat del país de residència",
  "invoice.identifier.residence-certificate": "Certificat de residència",
  "invoice.identifier.other-document": "Altre document",
  "invoice.tax_id": "NIF, NIE o CIF del client",
  "invoice.tax_id_invalid": "Introdueix un identificador fiscal espanyol vàlid.",
  "invoice.legal_name": "Nom o raó social del client",
  "invoice.name_required": "Introdueix el nom o la raó social complets del client.",
  "invoice.address_lookup.unavailable": "No s’ha pogut emplenar l’adreça.",
  "invoice.address_lookup.other_country": "L’adreça no correspon a {country}.",
  "invoice.street_address": "Carrer i número del client",
  "invoice.street_address_required": "Introdueix el carrer i el número del client.",
  "invoice.postal_code": "Codi postal del client",
  "invoice.postal_code_invalid": "Introdueix un codi postal espanyol de cinc xifres.",
  "invoice.locality": "Municipi del client",
  "invoice.locality_required": "Introdueix el municipi del client.",
  "invoice.locality_comma": "Treu la coma del nom del municipi.",
  "invoice.province": "Província del client",
  "invoice.province_required": "Introdueix la província del client.",
  "invoice.province_comma": "Treu la coma del nom de la província.",
  "invoice.country": "País del client",
  "invoice.save_choice": "Fes servir la factura completa",
  "invoice.send_heading": "Envia la factura",
  "invoice.send_print": "Imprimeix-la",
  "invoice.send_email": "Envia-la per correu",
  "invoice.printers_a4": "Impressores A4",
  "invoice.printers_receipt": "Impressores de tiquets",
  "invoice.own_printer": "Impressora de factures d’aquest dispositiu",
  "invoice.own_receipt_printer": "Impressora de tiquets d’aquest dispositiu",
  "invoice.delivery": "Lliurament",
  "invoice.delivery_receipt": "Impressora de tiquets",
  "invoice.delivery_saved_a4": "Opció desada: A4",
  "invoice.delivery_saved_email": "Opció desada: correu electrònic",
  "invoice.delivery_saved_receipt": "Opció desada: impressora de tiquets",
  "invoice.delivery_email": "Correu electrònic",
  "invoice.email_needs_receipt_contact":
    "No es pot enviar per correu perquè el tiquet d’aquest compte no té cap adreça de contacte.",
  "invoice.email": "Correu electrònic del client",
  "invoice.email_invalid": "Introdueix una adreça de correu electrònic com ara nom@example.com.",
  "invoice.delivery_printer_changed":
    "Aquest dispositiu ja no pot imprimir factures amb aquesta impressora.",
  "invoice.held_unsaved": "Aparcat sense les dades de la factura completa",
  "invoice.held_unsaved_with_receipt_language":
    "Aparcat sense les dades de la factura completa ni l’idioma del tiquet",
} satisfies Partial<Record<StringKey, string>>;

export const valencianCorrections = {
  "settlement.closing_prints": "En tancar, s’imprimix el tiquet si no l’envies per correu.",
  "settlement.closing_prints_no_email": "En tancar, s’imprimix el tiquet.",
  "finish_table.collect": "Ho recolliran en el taulell",
  "give_back.preview_failed":
    "No s’ha pogut contactar amb el servidor per a comprovar la devolució. No s’ha retornat res.",
  "cancel_credit.refused_not_permitted": "La persona que ho ha aprovat no té permís per a fer-ho.",
  "invoice.retry_original_on": "Torna a provar d’imprimir l’original en {printer}",
  "settlement.closing_switched_off":
    "{printer} està apagada. El tiquet s’imprimirà quan es torne a encendre.",
  "settlement.closing_no_printer":
    "Este dispositiu no té impressora de tiquets. El tiquet s’imprimirà si en té una en el termini d’un dia.",
  "settlement.closing_not_allowed":
    "Este dispositiu no pot imprimir tiquets ni enviar-los per correu.",
  "adjust.note_required": "Este motiu requerix una nota",
  "deferred_close.final":
    "El client pagarà més avant. El compte es tanca ara i Waitron no registrarà el pagament quan arribe.",
  "deferred_close.payment_unconfirmed":
    "No s’ha pogut confirmar un pagament d’este compte. Pot ser que s’haja fet.",
  "deferred_close.already_closed": "Este compte ja està tancat amb pagament ajornat.",
  "cancel_item.refund_at_till": "Este dispositiu no pot retornar este pagament.",
  "cancel_item.free_served":
    "Ja s’ha servit un plat de franc que anava amb este i no es pot retirar.",
  "cancel_item.unavailable": "Este plat no es pot cancel·lar ací.",
  "give_back.use_cancel":
    "Si el plat no s’ha servit, usa Cancel·la en la comanda quan estiga disponible.",
  "give_back.dish_limit": "Es pot retornar un màxim de {amount} per a estos plats.",
  "give_back.amount_invalid": "Introduïx un import superior a zero i de fins a {amount}.",
  "give_back.way_terminal": "En l’altre datàfon",
  "give_back.change_amount": "Este import no es pot retornar així.",
  "give_back.corrective_printed_a4": "Correcció de factura: s’imprimix en A4 · {printer}",
  "give_back.corrective_printed_receipt":
    "Correcció de factura: s’imprimix en la impressora de tiquets",
  "give_back.corrective_printed_receipt_on":
    "Correcció de factura: s’imprimix en la impressora de tiquets · {printer}",
  "give_back.corrective_not_sent":
    "Correcció de factura: disponible en «Busca un compte», sense enviar",
  "give_back.cancellation_printed_a4": "Factura d’anul·lació: s’imprimix en A4 · {printer}",
  "give_back.cancellation_printed_receipt":
    "Factura d’anul·lació: s’imprimix en la impressora de tiquets",
  "give_back.cancellation_printed_receipt_on":
    "Factura d’anul·lació: s’imprimix en la impressora de tiquets · {printer}",
  "give_back.cancellation_not_sent":
    "Factura d’anul·lació: disponible en «Busca un compte», sense enviar",
  "give_back.way_not_here": "El perfil d’este dispositiu no permet fer la devolució així.",
  "give_back.terminal_heading": "Fes la devolució en l’altre datàfon",
  "give_back.terminal_explain":
    "El pagament amb targeta es va fer en un altre datàfon i Waitron no el pot retornar. Retorna {amount} en aquell datàfon i confirma-ho ací.",
  "give_back.terminal_done": "He retornat {amount} en l’altre datàfon",
  "give_back.terminal_required": "Confirma que has retornat els diners en l’altre datàfon.",
  "give_back.terminal_pin":
    "Després, un responsable o encarregat autoritza que es registre la devolució amb el seu PIN.",
  "give_back.storage":
    "Este dispositiu no ha pogut guardar la devolució abans d’enviar-la. No s’ha retornat res.",
  "give_back.busy":
    "Una devolució d’este tiquet encara espera resposta del servidor. No s’ha enviat res més.",
  "give_back.uw_card_refused":
    "S’ha rebutjat una devolució a la targeta d’este tiquet. No s’ha retornat res.",
  "give_back.done_terminal": "S’ha registrat la devolució de {amount} feta en l’altre datàfon.",
  "give_back.print_later": "Correcció de tiquet: disponible en «Busca un compte». No s’ha imprés.",
  "give_back.print_later_invoice": "Correcció de factura: disponible en «Busca un compte».",
  "give_back.print_later_cancellation":
    "Tiquet d’anul·lació: disponible en «Busca un compte». No s’ha imprés.",
  "give_back.print_later_cancellation_invoice":
    "Factura d’anul·lació: disponible en «Busca un compte».",
  "give_back.printed_on_receipt_not_a4":
    "La factura de la devolució s’ha imprés en paper de tiquet en lloc de fer-ho en A4.",
  "give_back.corrective_done_printed":
    "S’ha imprés la factura de la devolució per a {customer} ({amount}).",
  "give_back.corrective_done_held":
    "La factura de la devolució per a {customer} ({amount}) està pendent en la impressora d’oficina.",
  "give_back.cancellation_printed_on_receipt_not_a4":
    "La factura d’anul·lació s’ha imprés en paper de tiquet en lloc de fer-ho en A4.",
  "give_back.cancellation_done_printed":
    "S’ha imprés la factura d’anul·lació per a {customer} ({amount}).",
  "give_back.cancellation_done_held":
    "La factura d’anul·lació per a {customer} ({amount}) està pendent en la impressora d’oficina.",
  "give_back.rest":
    "Queden pendents de retornar {amount} fins que responga el proveïdor de la targeta.",
  "give_back.still_waiting":
    "El proveïdor de la targeta encara no ha respost. La resta continua pendent en este dispositiu.",
  "give_back.uw_cash_hint": "S’obri el calaix.",
  "give_back.uw_no_cash": "Este dispositiu no pot fer devolucions en efectiu.",
  "give_back.uw_terminal_hint":
    "Fes la devolució en l’altre datàfon. Després, un responsable o encarregat autoritza que es registre amb el seu PIN.",
  "give_back.uw_terminal_hint_no_pin": "Fes la devolució en l’altre datàfon.",
  "give_back.uw_card_failed":
    "El proveïdor de la targeta no ha fet la devolució. No s’han retornat estos diners.",
  "give_back.uw_card_waiting":
    "Una devolució anterior a la targeta d’este tiquet encara espera resposta. No s’ha enviat res.",
  "give_back.uw_stop": "Para ací",
  "give_back.uw_cancel": "Cancel·la esta devolució",
  "bill_refund.no_eligible_payment": "No es pot retornar cap pagament d’este compte.",
  "bill_refund.overpaid_title": "Retorna {amount} pagats de més en {bill}",
  "bill_refund.amount_invalid": "Introduïx un import superior a zero i de fins a {amount}",
  "bill_refund.reason_long": "El motiu pot tindre fins a 500 caràcters",
  "bill_refund.terminal_next":
    "Fes la devolució en el datàfon on es va fer el pagament. Després l’aprova un responsable o encarregat amb el seu PIN.",
  "bill_refund.terminal":
    "El pagament amb targeta es va fer en un altre datàfon i Waitron no el pot retornar. Retorna {amount} en aquell datàfon i confirma-ho ací. Un responsable o encarregat ho aprova amb el seu PIN.",
  "bill_refund.terminal_next_no_pin": "Fes la devolució en el datàfon on es va fer el pagament.",
  "bill_refund.terminal_no_pin":
    "El pagament amb targeta es va fer en un altre datàfon i Waitron no el pot retornar. Retorna {amount} en aquell datàfon i confirma-ho ací.",
  "bill_refund.terminal_done": "Retornat en el datàfon",
  "bill_refund.unconfirmed": "No hi ha hagut resposta i pot ser que la devolució s’haja fet.",
  "cancel_credit.scope":
    "Només si no s’ha servit res. Si s’ha imprés el tiquet, recupera’l dels clients.",
  "cancel_credit.reason_long": "El motiu pot tindre fins a 500 caràcters",
  "cancel_credit.approval_next":
    "Si no pots anul·lar vendes, després ho aprova amb el seu PIN algú que tinga permís.",
  "cancel_credit.unconfirmed": "No hi ha hagut resposta i pot ser que el compte s’haja anul·lat.",
  "cancel_credit.served": "Estos plats s’han servit o cobrat i no es pot anul·lar el tiquet.",
  "cancel_credit.done": "S’ha anul·lat el compte. S’ha emés el tiquet d’anul·lació {number}.",
  "cancel_credit.done_unnumbered": "S’ha anul·lat el compte. S’ha emés un tiquet d’anul·lació.",
  "cancel_credit.approval_full":
    "Si no pots anul·lar factures, després ho aprova amb el seu PIN algú que tinga permís.",
  "cancel_credit.done_full":
    "S’ha anul·lat el compte. S’ha emés la factura d’anul·lació {number} per a {customer}.",
  "cancel_credit.done_full_unnumbered":
    "S’ha anul·lat el compte. S’ha emés una factura d’anul·lació per a {customer}.",
  "cancel_credit.served_full": "Estos plats s’han servit o cobrat i no es pot anul·lar la factura.",
  "refund_payout.no_drawer": "Este dispositiu no té cap calaix assignat.",
  "refund_payout.cash_drawer": "S’obri el calaix.",
  "refund_payout.for_card": "Per a esta targeta",
  "refund_payout.pin": "Introduïx un PIN amb permís per a fer devolucions en efectiu",
  "refund_payout.pin_hint": "Cal un PIN amb permís per a fer devolucions en efectiu.",
  "refund_payout.drawer":
    "S’obri el calaix. En els totals del dia consta una devolució en efectiu d’un pagament amb targeta.",
  "bill_refund.done_terminal": "S’ha registrat la devolució de {amount} feta en el datàfon.",
  "bill_refund.pending":
    "La devolució de {amount} a la targeta està pendent del proveïdor de la targeta. Fins que no acabe, el compte no admet cobraments ni devolucions i no se’n pot canviar l’import. Encara pots enviar plats a la cuina i demanar que els preparen.",
  "full_invoice.made_held":
    "La factura completa {number} per a {name} està en espera en {printer}.",
  "full_invoice.made":
    "S’ha emés la factura completa {number} per a {name}. Des d’ací pots imprimir-la o enviar-la per correu.",
  "full_invoice.no_answer":
    "El servidor no ha respost. Si la factura completa ja s’ha emés, en repetir la sol·licitud s’obrirà la mateixa factura.",
  "customer_change.same":
    "El client rep una factura actualitzada amb estes dades. Els imports no canvien.",
  "customer_change.other":
    "Es canvia de client. S’anul·la la factura de {old} i se n’emet una de nova a nom d’este client.",
  "customer_change.sent_printed": "s’ha imprés",
  "customer_change.sent_held": "en espera en la impressora d’oficina",
  "customer_change.sent_issued": "s’ha emés",
  "customer_change.sent_failed": "s’ha emés, però no s’ha pogut enviar",
  "customer_change.email_failed_not_set_up":
    "No s’ha pogut enviar el correu perquè este servidor no té el correu configurat.",
  "customer_change.email_failed_no_receipt_contact":
    "No s’ha pogut enviar el correu perquè el tiquet d’este compte no té cap adreça de contacte.",
  "customer_change.print_document": "Imprimix {number}",
  "customer_change.already_moved":
    "No es pot canviar el client perquè la factura substituïx una altra factura o una altra ja l’ha substituït.",
  "customer_change.reissue":
    "S’anul·la la factura de {old} i se n’emet una de nova amb estes dades.",
  "customer_change.invoice_printed_a4": "Factura nova: s’imprimix en A4 · {printer}",
  "customer_change.invoice_printed_receipt": "Factura nova: s’imprimix en la impressora de tiquets",
  "customer_change.invoice_printed_receipt_on":
    "Factura nova: s’imprimix en la impressora de tiquets · {printer}",
  "customer_change.invoice_not_sent": "Factura nova: disponible en «Busca un compte», sense enviar",
  "invoice.receipt_instead_on": "Imprimix en {printer}",
  "invoice.print_original": "Imprimix l’original",
  "invoice.print_failed_check": "No s’ha pogut imprimir. Pot ser que la factura ja s’haja lliurat.",
  "invoice.print_failed_withdrawn":
    "No s’ha pogut imprimir. Este dispositiu no pot imprimir factures amb esta impressora.",
  "invoice.may_not_be_delivered": "Pot ser que la factura completa no s’haja lliurat",
  "invoice.corrective_may_not_be_delivered":
    "Pot ser que la correcció de la factura no s’haja lliurat",
  "invoice.cancellation_may_not_be_delivered":
    "Pot ser que la factura d’anul·lació no s’haja lliurat",
  "invoice.delivery_unknown": "Pot ser que no s’haja lliurat.",
  "invoice.delivery_unknown_held": "Pot ser que encara s’imprimisca.",
  "invoice.delivery_late_check": "Pot ser que la factura ja haja arribat al client.",
  "invoice.delivery_held": "En espera en la impressora d’oficina ({reason}).",
  "invoice.a4_stopped_answering":
    "{printer} ha deixat de respondre. Pot ser que la factura ja s’haja imprés.",
  "invoice.a4_check_paper": "Pot ser que la factura ja s’haja imprés.",
  "invoice.receipt_instead": "Imprimix en la impressora de tiquets",
  "invoice.identifier_required":
    "La factura completa necessita un identificador. Introduïx un NIF espanyol o tria el tipus de document i el país emissor i indica’n el número.",
  "invoice.document_number_invalid":
    "Introduïx el número tal com figura en el document, amb un màxim de 20 caràcters.",
  "invoice.document_country_required": "Tria el país que ha emés el document.",
  "invoice.tax_id_invalid": "Introduïx un identificador fiscal espanyol vàlid.",
  "invoice.name_required": "Introduïx el nom o la raó social complets del client.",
  "invoice.street_address_required": "Introduïx el carrer i el número del client.",
  "invoice.postal_code_invalid": "Introduïx un codi postal espanyol de cinc xifres.",
  "invoice.locality_required": "Introduïx el municipi del client.",
  "invoice.locality_comma": "Trau la coma del nom del municipi.",
  "invoice.province_required": "Introduïx la província del client.",
  "invoice.province_comma": "Trau la coma del nom de la província.",
  "invoice.send_print": "Imprimix-la",
  "invoice.own_printer": "Impressora de factures d’este dispositiu",
  "invoice.own_receipt_printer": "Impressora de tiquets d’este dispositiu",
  "invoice.delivery_saved_a4": "Opció guardada: A4",
  "invoice.delivery_saved_email": "Opció guardada: correu electrònic",
  "invoice.delivery_saved_receipt": "Opció guardada: impressora de tiquets",
  "invoice.email_needs_receipt_contact":
    "No es pot enviar per correu perquè el tiquet d’este compte no té cap adreça de contacte.",
  "invoice.email_invalid": "Introduïx una adreça de correu electrònic com ara nom@example.com.",
  "invoice.delivery_printer_changed":
    "Este dispositiu ja no pot imprimir factures amb esta impressora.",
} satisfies Partial<Record<keyof typeof catalanCorrections, string>>;
