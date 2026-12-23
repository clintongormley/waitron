import type { StringKey } from "../strings.js";

export const galicianCorrections = {
  "action.new_sale": "Venda nova",
  "adjust.no_reasons": "Aínda non hai ningún motivo dispoñible.",
  "adjust.note": "Nota",
  "adjust.note_placeholder": "Indica o motivo",
  "adjust.note_required": "Este motivo precisa unha nota.",
  "adjust.reason": "Motivo",
  "adjust.reason_required": "Escolle un motivo",
  "adjust.reasons_error": "Non se puideron cargar os motivos.",
  "adjust.unconfirmed":
    "O servidor non respondeu. Pode que se gardase o cambio. Volveuse ler a conta.",
  "adjust.unconfirmed_unread": "O servidor non respondeu. Pode que se gardase o cambio.",
  "bill_refund.amount": "Importe que se devolve",
  "bill_refund.amount_invalid": "O importe debe ser maior ca 0 e de ata {amount}.",
  "bill_refund.approval_next":
    "Se non podes facer devolucións, unha persoa responsable autorízala no seguinte paso co seu PIN.",
  "bill_refund.approvers_failed": "Non se puido cargar a lista de persoas que o poden autorizar.",
  "bill_refund.card_digits": "Tarxeta rematada en {last4}",
  "bill_refund.choose_payment": "Devolve outro pagamento",
  "bill_refund.close": "Pecha a devolución",
  "bill_refund.continue": "Devolve {amount}",
  "bill_refund.counter_order": "o pedido",
  "bill_refund.done_card": "Devolvéronse {amount} á tarxeta.",
  "bill_refund.done_cash": "Devolución rexistrada. Entrégalle {amount} en efectivo ao cliente.",
  "bill_refund.done_terminal": "Rexistrouse a devolución de {amount} feita no datáfono.",
  "bill_refund.tip_on_advance":
    "Parte do pagado de máis ten o seu propio tícket e non se pode deixar de propina.",
  "bill_refund.excess_on_advance": "O importe de máis corresponde a un pagamento a conta.",
  "bill_refund.failed":
    "Non se completou a devolución de {amount} á tarxeta. Non se devolveu nada.",
  "bill_refund.how_much": "Canto queres devolver?",
  "bill_refund.named_counter_order": "o pedido de {bill}",
  "bill_refund.no_eligible_payment": "Non se pode devolver ningún pagamento desta conta.",
  "bill_refund.overpaid_title": "Devolve {amount} que se pagaron de máis · {bill}",
  "bill_refund.part": "Unha parte",
  "bill_refund.payment_time": "Pagamento de {amount} · {time}",
  "bill_refund.pending":
    "A devolución de {amount} á tarxeta está pendente de resposta do provedor. Mentres tanto, non se pode cobrar, devolver cartos nin cambiar o importe desta conta. Pódense seguir enviando pratos á cociña e pedindo que os preparen.",
  "bill_refund.reason_long": "O motivo pode ter ata 500 caracteres",
  "bill_refund.table_bill": "{bill}",
  "bill_refund.terminal":
    "O pagamento fíxose noutro datáfono e Waitron non o pode devolver. Devolve {amount} nese datáfono e confírmao aquí. Unha persoa responsable autoriza a devolución co seu PIN.",
  "bill_refund.terminal_done": "Devolto no datáfono",
  "bill_refund.terminal_next":
    "Devolve o importe no datáfono onde se fixo o pagamento. Despois, unha persoa responsable autoriza a devolución co seu PIN.",
  "bill_refund.terminal_next_no_pin": "Devolve o importe no datáfono onde se fixo o pagamento.",
  "bill_refund.terminal_no_pin":
    "O pagamento fíxose noutro datáfono e Waitron non o pode devolver. Devolve {amount} nese datáfono e confírmao aquí.",
  "bill_refund.title": "Devolve un pagamento",
  "bill_refund.unconfirmed": "Non houbo resposta e pode que se fixese a devolución.",
  "bill_refund.whole": "Pagamento enteiro: {amount}",
  "bill_refund.whole_tip": "Pagamento enteiro: {amount}, con {tip} de propina",
  "cancel_item.free_served":
    "Xa se serviu un prato de balde que ía con este e non se pode retirar.",
  "cancel_item.refund": "Cancela e devolve {amount}",
  "cancel_item.refund_at_till": "Este dispositivo non pode devolver este pagamento.",
  "cancel_item.unavailable": "Este prato non se pode cancelar aquí.",
  "cancel_item.with_free": "Tamén se retiran os pratos de balde: {dishes}",
  "close_without_paying.approve_cancel": "Cancela {bill}.",
  "close_without_paying.approve_unpaid": "Rexistra {amount} sen pagar en {bill}.",
  "close_without_paying.cancel": "Cancela {bill}",
  "close_without_paying.cancel_refund": "Cancela e devolve {amount}",
  "close_without_paying.cancel_slip": "Envíase un aviso de anulación.",
  "close_without_paying.changed": "Outra persoa cambiou esta conta.",
  "close_without_paying.comes_off": "retírase",
  "close_without_paying.corrected_receipt": "Imprímese un tícket corrixido.",
  "close_without_paying.held": "En espera",
  "close_without_paying.paid_by_card": "Pagado: {amount} con tarxeta",
  "close_without_paying.paid_by_cash": "Pagado: {amount} en efectivo",
  "close_without_paying.paid_status": "Pagado: {amount}",
  "close_without_paying.payments_received": "Esta conta ten pagamentos.",
  "close_without_paying.receipt": "Tícket {number} · impreso ás {time}",
  "close_without_paying.receipt_issued": "Tícket {number} · emitido ás {time}",
  "close_without_paying.receipt_not_reducible":
    "O tícket non se pode corrixir para retirar estes pratos.",
  "close_without_paying.record": "Rexistra {amount} sen pagar",
  "close_without_paying.record_nothing": "Rexistra sen pagar",
  "close_without_paying.sent": "Enviado",
  "close_without_paying.served": "Servido",
  "close_without_paying.served_dishes_paid": "Os pagamentos xa cobren os pratos servidos.",
  "close_without_paying.served_stays": "queda na conta",
  "close_without_paying.title": "Pecha sen cobrar",
  "close_without_paying.total_paid": "Pagado",
  "close_without_paying.total_refund": "Devolución",
  "close_without_paying.total_served": "Servido",
  "close_without_paying.total_unpaid": "Sen pagar",
  "customer_change.advance_taken_off":
    "Non se pode cambiar o cliente porque a factura desconta un pagamento a conta facturado a un cliente.",
  "customer_change.already_moved":
    "Non se pode cambiar o cliente porque esta factura substitúe outra ou xa foi substituída.",
  "customer_change.confirm_other": "Emite a factura nova",
  "customer_change.confirm_same": "Emite a factura actualizada",
  "customer_change.done_cancels": "A factura {corrective} anula a {old}.",
  "customer_change.done_moved": "Factura {number} para {customer}: {sent}.",
  "customer_change.done_same": "Factura actualizada {number} para {customer}: {sent}.",
  "customer_change.email_failed_address_refused":
    "O servidor de correo rexeitou o enderezo {email}.",
  "customer_change.email_failed_address_refused_unnamed":
    "O servidor de correo rexeitou o enderezo.",
  "customer_change.email_failed_allowance":
    "Non se puido enviar o correo. O local esgotou o límite de envíos de Waitron Cloud.",
  "customer_change.email_failed_certificate":
    "Non se puido enviar o correo. O certificado do servidor de correo non é de confianza.",
  "customer_change.email_failed_cloud_refused": "Waitron Cloud rexeitou a mensaxe.",
  "customer_change.email_failed_connection_refused":
    "Non se puido enviar o correo. O servidor de correo rexeitou a conexión.",
  "customer_change.email_failed_encryption":
    "Non se puido enviar o correo. O servidor de correo non estableceu unha conexión cifrada.",
  "customer_change.email_failed_host_not_found":
    "Non se puido enviar o correo. Non se atopou o servidor de correo.",
  "customer_change.email_failed_login_refused":
    "Non se puido enviar o correo. O servidor de correo rexeitou o nome de usuario e o contrasinal.",
  "customer_change.email_failed_login_required":
    "Non se puido enviar o correo. O servidor de correo require un nome de usuario e un contrasinal.",
  "customer_change.email_failed_no_receipt_contact":
    "Non se puido enviar o correo. O tícket desta conta non ten enderezo de correo de contacto.",
  "customer_change.email_failed_not_set_up":
    "Non se puido enviar o correo. Este servidor non ten configurado o correo electrónico.",
  "customer_change.email_failed_server_refused": "O servidor de correo rexeitou a mensaxe.",
  "customer_change.email_failed_timeout":
    "Non se puido enviar o correo. O servidor de correo non respondeu a tempo.",
  "customer_change.invoice_emailed": "Factura nova: envíase por correo a {address}",
  "customer_change.invoice_emailed_customer": "Factura nova: envíase por correo ao cliente",
  "customer_change.invoice_heading": "Factura nova",
  "customer_change.invoice_not_sent":
    "Factura nova sen enviar, dispoñible en «Busca unha conta ou tícket»",
  "customer_change.invoice_printed_a4": "Factura nova: imprímese en A4\u00a0·\u00a0{printer}",
  "customer_change.invoice_printed_receipt": "Factura nova: imprímese na impresora de tíckets",
  "customer_change.invoice_printed_receipt_on":
    "Factura nova: imprímese na impresora de tíckets · {printer}",
  "customer_change.is_advance":
    "Non se pode cambiar o cliente porque a factura corresponde a un pagamento a conta.",
  "customer_change.other":
    "Ao cambiar de cliente, anúlase a factura de {old} e emítese unha nova a nome deste cliente.",
  "customer_change.print_document": "Imprime {number}",
  "customer_change.reissue": "Anúlase a factura de {old} e emítese unha nova con estes datos.",
  "customer_change.same":
    "O cliente recibe unha factura actualizada con estes datos. Os importes non cambian.",
  "customer_change.send_again": "Volve enviar {number}",
  "customer_change.sent_emailed": "enviouse por correo a {email}",
  "customer_change.sent_emailing": "estase a enviar por correo a {email}",
  "customer_change.sent_failed": "emitiuse, pero non se puido enviar",
  "customer_change.sent_held": "á espera na impresora de oficina",
  "customer_change.sent_issued": "emitiuse",
  "customer_change.sent_printed": "imprimiuse",
  "customer_change.sent_printing": "estase a imprimir",
  "deferred_close.already_closed": "Esta conta xa está pechada con pagamento aprazado.",
  "deferred_close.bill": "Conta",
  "deferred_close.close": "Pecha a conta",
  "deferred_close.final":
    "O cliente pagará máis tarde. A conta péchase agora e Waitron non rexistrará o pagamento cando chegue.",
  "deferred_close.invoice": "Factura",
  "deferred_close.issue_and_close": "Emite a factura e pecha",
  "deferred_close.payment_unconfirmed_on_bill":
    "Non se puido confirmar un pagamento de {bill}. Pode que se cobrase.",
  "deferred_close.payment_unconfirmed":
    "Non se puido confirmar un pagamento desta conta. Pode que se cobrase.",
  "deferred_close.simplified": "Factura simplificada",
  "deferred_close.ticket_unread":
    "Pechouse a conta con pagamento aprazado. Non se puido cargar o tícket.",
  "deferred_close.unanswered": "O servidor non respondeu.",
  "finish_table.collect": "Recollerano no mostrador",
  "finish_table.free_kept": "De balde: non se devolve diñeiro",
  "finish_table.free_refunded": "De balde: inclúese na devolución dos pratos pagados",
  "finish_table.already_refunded": "Xa se devolveron {amount}",
  "finish_table.unsent": "Sen enviar á cociña · retírao da conta",
  "finish_table.on_bill": "{dishes} na {billInText}",
  "finish_table.preparation_required": "Indica se xa comezou a preparación",
  "finish_table.unserved": "{n} pratos sen servir",
  "finish_table.unserved_one": "{n} prato sen servir",
  "full_invoice.made":
    "Emitiuse a factura completa {number} para {name}. Podes imprimila ou enviala por correo desde aquí.",
  "full_invoice.made_emailing":
    "Estase a enviar a factura completa {number} para {name} por correo a {address}.",
  "full_invoice.made_held": "A factura completa {number} para {name} está á espera en {printer}.",
  "full_invoice.made_printing": "Estase a imprimir a factura completa {number} para {name}.",
  "reopened_close.correction_unsendable":
    "Este dispositivo non pode imprimir o tícket corrixido e non se pode enviar por correo.",
  "customer_change.correction_unsendable":
    "Este dispositivo non pode imprimir a corrección de factura e non se pode enviar por correo.",
  "full_invoice.no_answer":
    "O servidor non respondeu. Se xa se emitiu a factura completa, ao repetir a solicitude ábrese a mesma factura.",
  "give_back.amount": "Importe que se devolve",
  "give_back.approval_prompt": "Unha persoa responsable debe autorizar a devolución co seu PIN.",
  "give_back.approval_title": "Precísase a autorización dunha persoa responsable",
  "give_back.approvers_failed":
    "Non se puido cargar a lista de persoas que o poden autorizar. Non se devolveu nada.",
  "give_back.back_receipt": "Volve ao tícket",
  "give_back.back_to": "Pagamento que se devolve",
  "give_back.busy":
    "Unha devolución deste tícket aínda está pendente de resposta do servidor. Non se enviou nada máis.",
  "give_back.cancel_first": "Devolve primeiro o importe das racións canceladas.",
  "give_back.cancellation_done_emailed":
    "Enviouse a {email} a factura de anulación para {customer} ({amount}).",
  "give_back.cancellation_done_emailing":
    "Estase a enviar a {email} a factura de anulación para {customer} ({amount}).",
  "give_back.cancellation_done_held":
    "A factura de anulación para {customer} ({amount}) está en espera na impresora de oficina.",
  "give_back.cancellation_done_printed":
    "Imprimiuse a factura de anulación para {customer} ({amount}).",
  "give_back.cancellation_done_printing":
    "Estase a imprimir a factura de anulación para {customer} ({amount}).",
  "give_back.cancellation_emailed": "Factura de anulación: envíase por correo a {address}",
  "give_back.cancellation_emailed_customer": "Factura de anulación: envíase por correo ao cliente",
  "give_back.cancellation_heading": "Factura de anulación",
  "give_back.cancellation_not_sent":
    "Factura de anulación: sen enviar, dispoñible en «Busca unha conta ou tícket»",
  "give_back.cancellation_number": "Factura de anulación {number}",
  "give_back.cancellation_printed_a4":
    "Factura de anulación: imprímese en A4\u00a0·\u00a0{printer}",
  "give_back.cancellation_printed_on_receipt_not_a4":
    "A factura de anulación imprimiuse en papel de tícket en lugar de papel A4.",
  "give_back.cancellation_printed_receipt":
    "Factura de anulación: imprímese na impresora de tíckets",
  "give_back.cancellation_printed_receipt_on":
    "Factura de anulación: imprímese na impresora de tíckets · {printer}",
  "give_back.cancellation_printing_on_receipt_not_a4":
    "A factura de anulación está a imprimirse en papel de tícket en lugar de papel A4.",
  "give_back.cancelled_back": "Cancelado, importe devolto",
  "give_back.cancelled_owed": "Cancelado, sen servir",
  "give_back.cancelled_waiting":
    "Cancelado, devolución pendente de resposta do provedor da tarxeta",
  "give_back.change_amount": "Non se pode devolver este importe deste xeito.",
  "give_back.changed_while_checking": "A devolución cambiou mentres se comprobaba.",
  "give_back.check_again": "Comproba de novo",
  "give_back.corrective_change": "Cambia",
  "give_back.corrective_done_emailed":
    "Enviouse a {email} a corrección da factura para {customer} ({amount}).",
  "give_back.corrective_done_emailing":
    "Estase a enviar a {email} a corrección da factura para {customer} ({amount}).",
  "give_back.corrective_done_held":
    "A corrección da factura para {customer} ({amount}) está en espera na impresora de oficina.",
  "give_back.corrective_done_printed":
    "Imprimiuse a corrección da factura para {customer} ({amount}).",
  "give_back.corrective_done_printing":
    "Estase a imprimir a corrección da factura para {customer} ({amount}).",
  "give_back.corrective_email_unavailable": "Agora non se pode enviar por correo.",
  "give_back.corrective_emailed": "Corrección de factura: envíase por correo a {address}",
  "give_back.corrective_emailed_customer": "Corrección de factura: envíase por correo ao cliente",
  "give_back.corrective_heading": "Corrección de factura",
  "give_back.corrective_invalid": "Non se pode enviar deste xeito.",
  "give_back.corrective_not_sent":
    "Corrección de factura: sen enviar, dispoñible en «Busca unha conta ou tícket»",
  "give_back.corrective_number": "Corrección de factura {number}",
  "give_back.corrective_printed_a4": "Corrección de factura: imprímese en A4\u00a0·\u00a0{printer}",
  "give_back.corrective_printed_receipt":
    "Corrección de factura: imprímese na impresora de tíckets",
  "give_back.corrective_printed_receipt_on":
    "Corrección de factura: imprímese na impresora de tíckets · {printer}",
  "give_back.corrective_printer_invalid": "Esa impresora xa non está dispoñible.",
  "give_back.credited": "Desconto aplicado: {amount}",
  "give_back.discount": "Desconto",
  "give_back.dish_limit": "O máximo que se pode devolver por estes pratos é {amount}.",
  "give_back.dishes": "Pratos",
  "give_back.dishes_hint": "Algún prato non chegou ou non estaba ben.",
  "give_back.done": "Feito",
  "give_back.done_card": "Devolvéronse {amount} á tarxeta {card}.",
  "give_back.done_card_any": "Devolvéronse {amount} á tarxeta.",
  "give_back.extra": "Pago de máis",
  "give_back.extra_amount": "Importe pagado de máis que se devolve",
  "give_back.day_close":
    "{total} en total. {held} pendentes ao pechar o día + {extra} por cambios posteriores.",
  "give_back.extra_hint": "Unha parte ou todo o importe de {amount} que se pagou de máis.",
  "give_back.extra_too": "Devolve tamén o importe pagado de máis ({amount})",
  "give_back.given_free": "De balde",
  "give_back.goodwill": "Un importe",
  "give_back.goodwill_hint": "Por exemplo, por unha queixa.",
  "give_back.how": "Como devolver",
  "give_back.loading": "Cargando o tícket…",
  "give_back.lost":
    "O servidor non respondeu e non se sabe se se completou a devolución. Unha mesma devolución faise unha soa vez.",
  "give_back.method_card": "Tarxeta",
  "give_back.method_cash": "Efectivo",
  "give_back.method_limit": "ata {amount}",
  "give_back.method_terminal": "Outro datáfono",
  "give_back.next": "Seguinte",
  "give_back.next_amount": "Seguinte · {amount}",
  "give_back.not_recorded": "Non se puido rexistrar a devolución.",
  "give_back.nothing_given": "Non se devolveu nada.",
  "give_back.nothing_refunded": "Non se devolveu nada",
  "give_back.pending": "A devolución de {amount} está pendente de resposta do provedor da tarxeta.",
  "give_back.pending_unanswered": "O provedor da tarxeta aínda non respondeu.",
  "give_back.preview_failed":
    "Non se puido contactar co servidor para comprobar a devolución. Non se devolveu nada.",
  "give_back.print_later_cancellation_invoice":
    "Factura de anulación dispoñible en «Busca unha conta ou tícket».",
  "give_back.print_later_invoice":
    "Corrección da factura dispoñible en «Busca unha conta ou tícket».",
  "give_back.printed_on_receipt_not_a4":
    "A corrección da factura imprimiuse en papel de tícket en lugar de papel A4.",
  "give_back.printing_on_receipt_not_a4":
    "A corrección da factura está a imprimirse en papel de tícket en lugar de papel A4.",
  "give_back.read_failed": "Non se puido cargar o tícket. Non cambiou nada.",
  "give_back.refunded": "Devolto",
  "give_back.refunded_any": "{amount} devoltos",
  "give_back.refunded_card": "{amount} devoltos á tarxeta {card}",
  "give_back.refunded_card_any": "{amount} devoltos á tarxeta",
  "give_back.refunded_cash": "{amount} devoltos en efectivo",
  "give_back.refunded_terminal": "{amount} devoltos no outro datáfono",
  "give_back.refunding_portions": "Por devolver",
  "give_back.rest": "Quedan {amount} por devolver ata que responda o provedor da tarxeta.",
  "give_back.rest_failed":
    "O provedor da tarxeta non fixo a primeira devolución e non se enviou o resto. Non se devolveu nada máis.",
  "give_back.result_cancelled": "Devolución cancelada",
  "give_back.result_failed": "Non se puido facer a devolución",
  "give_back.result_partial": "Devolto en parte",
  "give_back.result_waiting": "Devolución pendente",
  "give_back.send_again": "Envía de novo",
  "give_back.send_rest": "Devolve o resto",
  "give_back.sending": "Devolvendo o importe…",
  "give_back.storage":
    "Este dispositivo non puido gardar a devolución antes de enviala. Non se devolveu nada.",
  "give_back.submit": "Devolve {amount}",
  "give_back.submit_any": "Devolve",
  "give_back.terminal_done": "Devolvín {amount} no outro datáfono",
  "give_back.terminal_explain":
    "O pagamento fíxose noutro datáfono e Waitron non o pode devolver. Devolve {amount} nese datáfono e confírmao aquí.",
  "give_back.terminal_heading": "Devolve o importe no outro datáfono",
  "give_back.terminal_pin":
    "Despois, unha persoa responsable autoriza o rexistro da devolución co seu PIN.",
  "give_back.terminal_record": "Rexistra a devolución",
  "give_back.terminal_required": "Confirma que devolviches o importe no outro datáfono.",
  "give_back.under_way": "Devolución en curso",
  "give_back.up_to": "Pódense devolver ata {amount}.",
  "give_back.use_cancel":
    "Se o prato non se serviu, usa «Cancela» no pedido cando estea dispoñible.",
  "give_back.uw_approvers_failed":
    "Non se puido cargar a lista de persoas que o poden autorizar. Non cambiou nada.",
  "give_back.uw_back": "Devolvéronse {back} dun total de {gross}.",
  "give_back.uw_cancel": "Cancela esta devolución",
  "give_back.uw_cancel_hint": "Aínda non se devolveu nada.",
  "give_back.uw_cancel_rest_hint": "Mantense o que xa se devolveu. Non se devolve nada máis.",
  "give_back.uw_card": "Devolve {amount} á tarxeta {card}",
  "give_back.uw_card_any": "Devolve {amount} á tarxeta",
  "give_back.uw_card_changed":
    "O pagamento con tarxeta cambiou desde que se mostrou. Non se enviou nada.",
  "give_back.uw_card_failed":
    "O provedor da tarxeta non completou a devolución. Non se devolveu ese importe.",
  "give_back.uw_card_hint": "Devólvese co lector de tarxetas.",
  "give_back.uw_card_refused":
    "Rexeitouse unha devolución á tarxeta deste tícket. Non se devolveu nada.",
  "give_back.uw_card_unread": "Non se puido cargar o pagamento con tarxeta. Non se enviou nada.",
  "give_back.uw_card_waiting":
    "Unha devolución anterior á tarxeta deste tícket segue pendente de resposta. Non se enviou nada.",
  "give_back.uw_cash": "Devolve {amount} en efectivo",
  "give_back.uw_cash_given": "Entrégalle {amount} en efectivo ao cliente.",
  "give_back.uw_cash_hint": "Ábrese o caixón.",
  "give_back.uw_close": "Pecha",
  "give_back.uw_finish": "Remata",
  "give_back.uw_finish_hint": "Rexístrase o importe devolto de {amount}.",
  "give_back.uw_finish_unrecorded": "Mantense o importe que xa se devolveu.",
  "give_back.uw_left": "Quedan {amount} por devolver.",
  "give_back.uw_no_cash": "Este dispositivo non pode facer devolucións en efectivo.",
  "give_back.uw_rest_cancelled": "Cancelouse o resto da devolución.",
  "give_back.uw_stop": "Para aquí",
  "give_back.uw_stop_hint": "Mantéñense os {amount} xa devoltos. Non se devolve nada máis.",
  "give_back.uw_terminal_hint":
    "Fai a devolución no outro datáfono. Despois, unha persoa responsable autoriza o rexistro co seu PIN.",
  "give_back.uw_terminal_hint_no_pin": "Fai a devolución no outro datáfono.",
  "give_back.uw_unknown":
    "O servidor non respondeu e non se sabe se se completou a solicitude. Unha mesma solicitude só pode devolver o importe unha vez.",
  "give_back.uw_unknown_end": "O servidor non respondeu e non se sabe se se pechou a devolución.",
  "give_back.waiting_amount": "{amount} por devolver",
  "give_back.way_cash": "Do caixón",
  "give_back.way_not_here":
    "O perfil deste dispositivo non permite facer a devolución deste xeito.",
  "give_back.way_reader": "Co lector de tarxetas",
  "give_back.way_terminal": "No outro datáfono",
  "give_back.what_for": "Que se devolve?",
  "give_back.which": "Que pratos?",
  "give_back.why": "Motivo",
  "invoice.a4_check_paper": "Pode que a factura xa se imprimise.",
  "invoice.a4_stopped_answering":
    "{printer} deixou de responder. Pode que a factura xa se imprimise.",
  "invoice.address_lookup.other_country": "Ese enderezo non está en {country}.",
  "invoice.address_lookup.unavailable": "Non se puido cubrir o enderezo.",
  "invoice.cancellation_delivered": "Factura de anulación entregada",
  "invoice.cancellation_may_not_be_delivered": "Pode que a factura de anulación non se entregase",
  "invoice.cancellation_not_delivered": "Factura de anulación sen entregar",
  "invoice.check_print": "Comproba a impresión",
  "invoice.confirm_handover": "Entreguei o orixinal ao cliente",
  "invoice.corrective_delivered": "Corrección da factura entregada",
  "invoice.corrective_may_not_be_delivered": "Pode que a corrección da factura non se entregase",
  "invoice.corrective_not_delivered": "Corrección da factura sen entregar",
  "invoice.country": "País do cliente",
  "invoice.country_required": "Escolle o país do enderezo.",
  "invoice.delivered": "Factura completa entregada",
  "invoice.delivery": "Entrega",
  "invoice.delivery_email": "Correo electrónico",
  "invoice.delivery_email_address": "Último enderezo de correo: {address}",
  "invoice.delivery_error": "Non se puido enviar a factura.",
  "invoice.delivery_failed": "Sen entregar.",
  "invoice.delivery_held": "Á espera na impresora de oficina ({reason}).",
  "invoice.delivery_late_check": "Pode que a factura xa se entregase.",
  "invoice.delivery_late_success": "Un intento de entrega completouse finalmente.",
  "invoice.delivery_printer_changed":
    "Este dispositivo xa non pode imprimir facturas nesa impresora.",
  "invoice.delivery_read_failed": "Non se puido comprobar a entrega da factura.",
  "invoice.delivery_receipt": "Impresora de tíckets",
  "invoice.delivery_rechecking":
    "Non se puido comprobar a entrega da factura. Estase a comprobar de novo…",
  "invoice.delivery_saved_a4": "Opción gardada: A4",
  "invoice.delivery_saved_email": "Opción gardada: correo electrónico",
  "invoice.delivery_saved_receipt": "Opción gardada: impresora de tíckets",
  "invoice.delivery_sending": "Estase a enviar a factura.",
  "invoice.delivery_sent_a4": "Impresa en A4.",
  "invoice.delivery_sent_email": "Enviada por correo electrónico.",
  "invoice.delivery_unknown": "Pode que non se entregase.",
  "invoice.delivery_unknown_held": "Pode que aínda se imprima.",
  "invoice.delivery_waiting_office": "Á espera da impresora de oficina.",
  "invoice.document_country_required": "Escolle o país que emitiu o documento.",
  "invoice.document_number": "Número de documento",
  "invoice.document_number_invalid":
    "Introduce o número tal como figura no documento, cun máximo de 20 caracteres.",
  "invoice.document_type_invalid":
    "Escolle un tipo de documento válido para o país emisor. España admite o pasaporte.",
  "invoice.email": "Correo electrónico do cliente",
  "invoice.email_again": "Volve enviar o correo",
  "invoice.email_copy": "Envía unha copia por correo electrónico",
  "invoice.email_invalid": "Introduce un enderezo de correo electrónico como nome@example.com.",
  "invoice.email_needs_receipt_contact":
    "Non se pode enviar por correo. O tícket desta conta non ten enderezo de correo de contacto.",
  "invoice.email_other": "Envía a outro enderezo",
  "invoice.email_send": "Envía por correo electrónico",
  "invoice.email_note":
    "Enviarémoslle o tícket a este enderezo. Pode pedir unha copia en papel en calquera momento.",
  "invoice.handover_confirmed": "Entrega ao cliente confirmada",
  "invoice.handover_failed": "Non se puido confirmar a entrega ao cliente.",
  "invoice.held_unsaved": "Aparcado sen os datos da factura completa",
  "invoice.held_unsaved_with_receipt_language":
    "Aparcado sen os datos da factura completa nin o idioma do tícket",
  "invoice.identifier_country": "País emisor",
  "invoice.identifier_required":
    "A factura completa precisa un identificador. Introduce un NIF español ou escolle o tipo de documento e o país emisor e introduce o número.",
  "invoice.identifier_type": "Tipo de identificador",
  "invoice.identifier.other-document": "Outro documento",
  "invoice.identifier.passport": "Pasaporte",
  "invoice.identifier.residence-certificate": "Certificado de residencia",
  "invoice.identifier.residence-country-id": "Documento de identidade do país de residencia",
  "invoice.identifier.tax-number": "NIF español",
  "invoice.identifier.vat-number": "Número de IVE",
  "invoice.legal_name": "Nome ou razón social do cliente",
  "invoice.locality": "Localidade",
  "invoice.locality_comma": "Quita a coma do nome da localidade.",
  "invoice.locality_required": "Introduce a localidade do cliente.",
  "invoice.may_not_be_delivered": "Pode que a factura completa non se entregase",
  "invoice.name_required": "Introduce o nome ou a razón social completos do cliente.",
  "invoice.no_printers": "Non hai impresoras de facturas dispoñibles.",
  "invoice.not_delivered": "Factura completa sen entregar",
  "invoice.own_printer": "Impresora de facturas deste dispositivo",
  "invoice.own_receipt_printer": "Impresora de tíckets deste dispositivo",
  "invoice.postal_code": "Código postal",
  "invoice.postal_code_invalid": "Introduce un código postal español de cinco cifras.",
  "invoice.print_auto_retry": "Non se puido imprimir. Queda pendente outro intento automático.",
  "invoice.print_checking": "Comprobando a impresión do orixinal…",
  "invoice.print_completed": "Rematou a impresión.",
  "invoice.print_done": "Rematou a impresión. Entrega o orixinal ao cliente.",
  "invoice.print_failed": "Non se puido imprimir.",
  "invoice.print_failed_check": "Non se puido imprimir, pero pode que a factura xa se entregase.",
  "invoice.print_failed_deleted":
    "Eliminouse a impresora. Waitron non volverá tentar imprimir nela o orixinal.",
  "invoice.print_failed_deleted_choose":
    "Eliminouse a impresora. Waitron non volverá tentar imprimir nela o orixinal.",
  "invoice.print_failed_withdrawn":
    "Non se puido imprimir. Este dispositivo non pode imprimir facturas nesa impresora.",
  "invoice.print_it_again": "Volve imprimir",
  "invoice.print_not_queued": "O orixinal non se enviou a ningunha impresora.",
  "invoice.print_original": "Imprime o orixinal",
  "invoice.print_printing": "Estase a imprimir o orixinal.",
  "invoice.print_queued": "O orixinal está pendente de impresión.",
  "invoice.print_rechecking":
    "Non se puido comprobar a impresión do orixinal. Estase a comprobar de novo…",
  "invoice.print_status_failed": "Non se puido comprobar a impresión do orixinal.",
  "invoice.printer_fallback": "{chosen} non estaba dispoñible e a factura enviouse a {printer}.",
  "invoice.printer_read_failed": "Non se puideron cargar as impresoras de facturas.",
  "invoice.printers_a4": "Impresoras A4",
  "invoice.printers_receipt": "Impresoras de tíckets",
  "invoice.province": "Provincia do cliente",
  "invoice.province_comma": "Quita a coma do nome da provincia.",
  "invoice.province_required": "Introduce a provincia do cliente.",
  "invoice.receipt_instead": "Imprime na impresora de tíckets",
  "invoice.receipt_instead_on": "Imprime en {printer}",
  "invoice.retry_original": "Volve tentar imprimir o orixinal",
  "invoice.retry_original_on": "Volve tentar imprimir o orixinal en {printer}",
  "invoice.save_choice": "Usa a factura completa",
  "invoice.send_email": "Envía por correo",
  "invoice.send_heading": "Envía a factura",
  "invoice.send_on_again": "Volve enviar a {printer}",
  "invoice.send_print": "Imprime a factura",
  "invoice.street_address": "Rúa e número do cliente",
  "invoice.street_address_required": "Introduce a rúa e o número do cliente.",
  "invoice.tax_id": "NIF, NIE ou CIF do cliente",
  "invoice.tax_id_invalid": "Introduce un identificador fiscal español válido.",
  "invoice_correction.split": "IVE {rate}\u00a0%: base {base}, IVE {tax}",
  "receipt.error": "Non se puido imprimir o tícket.",
  "refund_payout.amount": "Devolveranse {amount} en efectivo.",
  "refund_payout.drawer":
    "Ábrese o caixón. Nos totais do día consta como unha devolución en efectivo dun pagamento con tarxeta.",
  "refund_payout.no_drawer": "Este dispositivo non ten ningún caixón asignado.",
  "refund_payout.pin": "Introduce un PIN con permiso para facer devolucións en efectivo",
  "refund.provider_balance_unavailable":
    "O provedor da tarxeta aínda non pode facer esta devolución.",
  "reprint.error": "Non se puido volver imprimir o tícket.",
  "settlement.closing_no_printer":
    "Este dispositivo non ten impresora de tíckets. O tícket imprimirase se se lle asigna unha no prazo dun día.",
  "settlement.closing_not_allowed":
    "Este dispositivo non pode imprimir nin enviar tíckets por correo.",
  "settlement.closing_prints": "Ao pechar, imprímese o tícket se non o envías por correo.",
  "settlement.closing_prints_no_email": "Ao pechar, imprímese o tícket.",
  "settlement.closing_switched_off":
    "{printer} está desactivada. O tícket imprimirase cando se reactive.",
  "settlement.document": "Documento para o cliente",
  "settlement.done": "Feito",
  "settlement.full_invoice": "Factura completa",
  "settlement.replacement_unavailable":
    "Aínda non se pode converter o tícket nunha factura completa.",
  "tender_refund.read_failed": "Non se puideron cargar os pagamentos que se poden devolver.",
  "tender_refund.refresh_failed":
    "Rexistrouse a devolución, pero non se puideron actualizar os saldos dos pagamentos.",
} satisfies Partial<Record<StringKey, string>>;
