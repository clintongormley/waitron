import { decimal, formatMoney, isZeroDecimal, PORTIONS_AT_ONCE } from "@waitron/shared";
import { en, es } from "./strings.js";
import { currentLocale, named, pickLocale } from "./t.js";

// An operator must never see a raw wire code: a code missing from this table degrades to the GENERIC
// sentence. Add new codes with BOTH columns.
const CODE_MESSAGES: Record<string, { en: string; es: string }> = {
  "module.disabled": {
    en: "Connected card payments are off. Take cash or use a separate card terminal.",
    es: "Los pagos con tarjeta conectada están desactivados. Cobra en efectivo o usa otro datáfono.",
  },
  "set_menu.not_seated": {
    en: "Set menus are available at a seated table or on a takeaway or delivery order. Open one of those orders, or order dishes à la carte here.",
    es: "Los menús están disponibles en una mesa ocupada o en un pedido para llevar o a domicilio. Abre uno de esos pedidos o pide aquí los platos a la carta.",
  },
  "set_menu.bill_holds_set_menus": {
    en: "This bill holds set menus, which are only for a seated table or a takeaway or delivery order. Keep it as it is, or cancel or move the dishes in its set menus first.",
    es: "Esta cuenta tiene menús, que solo son para una mesa ocupada o un pedido para llevar o a domicilio. Déjala como está, o cancela o mueve antes los platos de sus menús.",
  },
  "set_menu.moves_with_set_menu": {
    en: "{dishName} can only move together with its set menu. Move the set menu as well, or leave it on this bill.",
    es: "{dishName} solo puede moverse junto con su menú. Mueve también el menú o deja el plato en esta cuenta.",
  },
  "set_menu.move_adjusted": {
    en: "Because of a discount, {dishNames} can only move with the set menu. Move the set menu as well, or leave {dishNames} on this bill.",
    es: "Por un descuento, hay que mover {dishNames} junto con el menú. Mueve también el menú o deja {dishNames} en esta cuenta.",
  },
  "set_menu.dish_sold_by_measure": {
    en: "A dish sold by weight or measure cannot go in a set menu. Order it à la carte.",
    es: "Un plato vendido al peso o por medida no puede ir en un menú. Pídelo a la carta.",
  },
  "set_menu.worked_out_by_bill": {
    en: "This is a set menu the bill works out by itself. Cancel or move its dishes instead.",
    es: "Este es un menú que la cuenta calcula sola. Cancela o mueve sus platos.",
  },
  "sale.empty_basket": {
    en: "This order has no items. Add an item before continuing.",
    es: "Este pedido no tiene artículos. Añade uno antes de continuar.",
  },
  "fiscal.fingerprint_mismatch": {
    en: "Fingerprint check failed; ask a manager.",
    es: "Ha fallado la comprobación de la huella; avisa a un responsable.",
  },
  "fiscal.chain_handed_over": {
    en: "This box is no longer the main box, so it cannot record this. Wait for the till to move to the main box, then try again.",
    es: "Este servidor ya no es el servidor principal, así que no puede registrar esto. Espera a que la caja pase al servidor principal y vuelve a intentarlo.",
  },
  "allergy.unanswered": { en: en["allergy.unanswered"], es: es["allergy.unanswered"] },
  "allergy.out_of_date": { en: en["allergy.stale"], es: es["allergy.stale"] },
  "allergy.invalid": { en: en["allergy.invalid"], es: es["allergy.invalid"] },

  "bill.unsent_dishes": {
    en: "Send or remove the unsent dishes first.",
    es: "Envía o quita primero los platos sin enviar.",
  },
  "tab.cancel_context_changed": {
    en: "The dish changed. Check its current station state and choose again.",
    es: "El plato ha cambiado. Revisa su estado actual en la estación y vuelve a elegir.",
  },
  "tab.free_item_with_dish": {
    en: "A dish given free is refunded only together with the last paid dish on the bill. Check the dishes and choose again.",
    es: "Un plato por invitación solo devuelve dinero junto con el último plato pagado de la cuenta. Revisa los platos y vuelve a elegir.",
  },
  "ticket.pass_context_changed": {
    en: en["station.table_changed"],
    es: es["station.table_changed"],
  },
  "device_zones.invalid": {
    en: "Choose the zones this device shows and a starting zone from that list.",
    es: "Elige las zonas que muestra este dispositivo y una zona inicial de esa lista.",
  },
  "device_zones.changed": {
    en: "These zone choices changed. Read them again before saving.",
    es: "Estas selecciones de zonas han cambiado. Vuelve a cargarlas antes de guardar.",
  },
  "tab.portions_too_many": {
    en: `At most ${PORTIONS_AT_ONCE} of one dish can be added at a time. Lower it to ${PORTIONS_AT_ONCE}, then add the rest.`,
    es: `Se pueden añadir como máximo ${PORTIONS_AT_ONCE} de un mismo plato a la vez. Baja a ${PORTIONS_AT_ONCE} y añade el resto después.`,
  },
  "party.not_found": {
    en: "The table order could not be found.",
    es: "No se ha encontrado el pedido de la mesa.",
  },
  "kitchen_note.invalid": {
    en: "Check the note for the station.",
    es: "Revisa la nota para la estación.",
  },
  "kitchen_note.too_long": {
    en: "Use no more than 2,000 characters.",
    es: "Usa un máximo de 2000 caracteres.",
  },
  "kitchen_note.out_of_date": {
    en: "This note changed on another device. Read it again before editing.",
    es: "Esta nota ha cambiado en otro dispositivo. Vuelve a leerla antes de editarla.",
  },
  "attendance.read_failed": {
    en: "Your hours could not be read. Retry read.",
    es: "No se pudieron cargar tus horas. Inténtalo de nuevo.",
  },
  "attendance.write_failed": {
    en: "Your response could not be recorded. Try again.",
    es: "No se ha podido registrar tu respuesta. Inténtalo de nuevo.",
  },
  "attendance.not_pending": {
    en: "This question no longer needs an answer. Read your hours again.",
    es: "Esta pregunta ya no necesita respuesta. Vuelve a cargar tus horas.",
  },
  "correction.not_pending": {
    en: "This request has changed. Read its latest history before responding.",
    es: "Esta solicitud ha cambiado. Consulta el historial actual antes de responder.",
  },
  "correction.not_permitted": {
    en: "You cannot authorise this change. Choose another eligible manager.",
    es: "No puedes autorizar este cambio. Elige a otro responsable autorizado.",
  },
  "correction.target_not_found": {
    en: "This time entry could not be found. Read your hours again.",
    es: "No se ha encontrado este fichaje. Vuelve a cargar tus horas.",
  },
  "attendance.state_changed": {
    en: "Your clock changed. Check its latest state and try again.",
    es: "Tu fichaje ha cambiado. Consulta el estado actual e inténtalo de nuevo.",
  },
  "attendance.not_permitted": {
    en: "You cannot change your clock from this device.",
    es: "No puedes cambiar tu fichaje desde este dispositivo.",
  },
  "attendance.already_open": {
    en: "Your shift or break is already open. Check your clock.",
    es: "Tu turno o descanso ya está abierto. Consulta tu fichaje.",
  },
  "attendance.no_open_entry": {
    en: "There is no matching open shift or break. Check your clock.",
    es: "No hay un turno o descanso abierto que corresponda. Consulta tu fichaje.",
  },
  "attendance.invalid": {
    en: "This clock request could not be accepted. Check your clock.",
    es: "No se ha podido aceptar este fichaje. Consulta tu estado.",
  },

  "extras.unsupported_product": {
    en: "Extras can only be added to a dish sold in whole portions.",
    es: "Solo se pueden añadir extras a un plato que se vende en porciones enteras.",
  },
  "ticket.extra_not_movable": {
    en: "Extras cannot be moved separately",
    es: "Los extras no se pueden pasar por separado",
  },
  "station.destination_invalid": {
    en: "That station cannot take the work now. Choose another.",
    es: "Esa estación no puede recibir el trabajo ahora. Elige otra.",
  },
  "station.always_open": {
    en: "The default station is always open.",
    es: "La estación predeterminada siempre está abierta.",
  },
  "time_zone.unreadable": {
    en: "The venue's clock cannot be read, so this cannot be changed now.",
    es: "No se puede leer la hora del local, así que ahora no se puede cambiar.",
  },

  "menu_period.not_running": {
    en: "That menu is not available in the current period.",
    es: "Esa carta no está disponible en el periodo actual.",
  },
  "menu_period.last_orders": {
    en: "Last orders have passed for this item. Keep the original quantity or add it as a new item",
    es: "Ya ha pasado la hora del último pedido de este artículo. Mantén la cantidad original o añádelo como otro artículo",
  },
  "menu_period.ended": {
    en: "A dish's period has ended. Review the order and remove dishes from ended periods before sending again.",
    es: "Ha terminado el periodo de un plato. Revisa el pedido y quita los platos de periodos terminados antes de volver a enviarlo.",
  },
  "department_transfer.desk_unavailable": {
    en: "That department has no usable receiving desk. It can be chosen in the dashboard, under Departments and zones, in the department's Transfers.",
    es: "Ese departamento no tiene un mostrador receptor disponible. Se puede elegir en el panel, en Departamentos y zonas, en los Traslados del departamento.",
  },
  "copied_bill.unanswered": {
    en: "This bill came from the copy this box started from. Answer “Has this table paid?” on it, then try again.",
    es: "Esta cuenta viene de la copia con la que arrancó este servidor. Responde a «¿Ha pagado esta mesa?» en ella y vuelve a intentarlo.",
  },
  "copied_bill.not_marked": {
    en: "This bill no longer needs that answer: another till has answered it, or it is closed. Go back to the bill.",
    es: "Esta cuenta ya no necesita esa respuesta: otra caja la ha respondido o está cerrada. Vuelve a la cuenta.",
  },
  "working_order.out_of_date": {
    en: "Someone else changed this order. Reload it and make your change again",
    es: "Otra persona ha cambiado este pedido. Vuelve a cargarlo y repite el cambio",
  },
  "party.out_of_date": {
    en: "Someone else changed this table. Reload it and try again",
    es: "Otra persona ha cambiado esta mesa. Vuelve a cargarla e inténtalo de nuevo",
  },
  "party.not_open": {
    en: "This table has changed since you opened it. Reload the floor and try again",
    es: "Esta mesa ha cambiado desde que la abriste. Vuelve a cargar el plano e inténtalo de nuevo",
  },
  "party.bill_outstanding": {
    en: "A bill for this table is still unpaid. Take payment before finishing the table",
    es: "Hay una cuenta de esta mesa sin pagar. Cóbrala antes de cerrar la mesa",
  },
  "unpaid_departure.unfired_dishes": {
    en: "This bill holds items the station is not making: not sent, on hold, or waiting for the pass and not fully served. Cancel them first, then record the departure again",
    es: "Esta cuenta tiene artículos que la estación no está preparando: sin enviar, en espera, o esperando al pase y sin servir del todo. Cancélalos primero y vuelve a registrar la salida",
  },
  "unpaid_departure.nothing_outstanding": {
    en: "There is nothing to record as unpaid for this bill. Check that you chose the right bill",
    es: "No hay nada que registrar sin pagar en esta cuenta. Comprueba que has elegido la cuenta correcta",
  },
  "tab.already_open": {
    en: "Another party is already seated at this table. Check the floor and try again",
    es: "Ya hay clientes sentados en esta mesa. Revisa la sala e inténtalo de nuevo",
  },
  "table.needs_clearing": {
    en: "That table needs clearing first. Mark it cleared, then try again",
    es: "Esa mesa está por recoger. Márcala como recogida e inténtalo de nuevo",
  },
  "table.needs_moving": {
    en: "That table needs moving. Mark it moved first",
    es: "Esa mesa está por mover. Márcala como movida primero",
  },

  "table.booked": {
    en: "That table has a booking. Move or cancel it first",
    es: "Esa mesa tiene una reserva. Muévela o cancélala primero",
  },
  "table.fixed": {
    en: "That table is fixed in place",
    es: "Esa mesa está fija",
  },
  "table.merged": {
    en: "That table is joined to another. Split it first",
    es: "Esa mesa está unida a otra. Sepárala primero",
  },
  "table.label_taken": {
    en: "Another table already has that name",
    es: "Otra mesa ya tiene ese nombre",
  },
  "table.taken_off": {
    en: "That table is off today's plan. Put it back first",
    es: "Esa mesa está quitada hoy. Vuelve a ponerla primero",
  },
  "floor_today.out_of_date": {
    en: "The floor has changed. Check and try again",
    es: "La sala ha cambiado. Revísala y vuelve a intentarlo",
  },
  "floor_today.layout_changed": {
    en: "The layout has changed. Check the floor and try again",
    es: "El plano ha cambiado. Revisa la sala e inténtalo de nuevo",
  },

  "merge.seats_required": {
    en: "Enter the seats for this merge",
    es: "Indica las plazas de esta unión",
  },
  "merge.member_invalid": {
    en: "That table is no longer joined to these tables",
    es: "Esa mesa ya no está unida a estas mesas",
  },
  "merge.split_all": {
    en: "Leave at least one table joined",
    es: "Deja al menos una mesa unida",
  },
  "merge.strands_party": {
    en: "Leave one of the guests' tables",
    es: "Deja una de las mesas de los clientes",
  },
  "table.not_on_today_plan": {
    en: "That table is not on today's plan",
    es: "Esa mesa no está en el plano de hoy",
  },
  "table.delivery_pending": {
    en: "Food is on its way to that table",
    es: "Hay comida en camino a esa mesa",
  },
  "table.open_delivery_order": {
    en: "Finish the open order in this group first",
    es: "Termina primero el pedido abierto de este grupo",
  },
  "table.not_found": {
    en: "That table no longer exists",
    es: "Esa mesa ya no existe",
  },
  "table.inactive": {
    en: "That table is no longer in use. Choose another table",
    es: "Esa mesa ya no está en uso. Elige otra mesa",
  },
  "table.already_in_party": {
    en: "Those guests already have that table. Choose another table",
    es: "Esa mesa ya es de estos clientes. Elige otra mesa",
  },
  "tab.line_not_found": {
    en: "This item is no longer on this bill",
    es: "Este artículo ya no está en esta cuenta",
  },
  "service_zone.join_mismatch": {
    en: "Those tables are in different service areas, so they cannot be joined",
    es: "Esas mesas están en zonas de servicio distintas, así que no se pueden unir",
  },
  "service_zone.closed": {
    en: "That area is closed now, so nothing new can be ordered there. Bills there can still be paid or moved.",
    es: "Esa zona está cerrada ahora, así que no se puede pedir nada nuevo. Las cuentas se pueden cobrar o mover.",
  },
  "service_zone.not_allowed": {
    en: "This device's profile does not work in that area. Choose one of its own areas",
    es: "El perfil de este dispositivo no trabaja en esa zona. Elige una de sus zonas",
  },
  "device_profile.no_service_zone": {
    en: "This device's profile has no area it can take orders in. It can be changed in the dashboard, under Hardware › Device profiles",
    es: "El perfil de este dispositivo no tiene ninguna zona en la que tomar pedidos. Se puede cambiar en el panel, en Hardware › Perfiles de dispositivo",
  },
  "service_zone.mode_incompatible": {
    en: "That table is in an area that does not seat guests. Choose another table",
    es: "Esa mesa está en una zona sin servicio de mesa. Elige otra mesa",
  },
  "table.not_shared": {
    en: "This is the only table these guests have, so it cannot be split off",
    es: "Es la única mesa de estos clientes, así que no se puede separar",
  },
  "table.not_joined": {
    en: "That table is not one of these guests' tables. Reload the table and try again",
    es: "Esa mesa no es de estos clientes. Vuelve a cargar la mesa e inténtalo de nuevo",
  },
  "group.not_held": {
    en: "Those items have already gone to the station. Check the table before trying again",
    es: "Esos artículos ya se han enviado a la estación. Revisa la mesa antes de volver a intentarlo",
  },
  "group.line_cancelled": {
    en: "That item has been cancelled, so there is nothing to send. Check the table before trying again",
    es: "Ese artículo se ha cancelado, así que no hay nada que enviar. Revisa la mesa antes de volver a intentarlo",
  },
  "group.not_waiting": {
    en: "Only the next group to fire can be snoozed. Check the table before trying again",
    es: "Solo se puede posponer el siguiente grupo por marchar. Revisa la mesa antes de volver a intentarlo",
  },
  "group.not_found": {
    en: "Those items are no longer on this table. Check the table before trying again",
    es: "Esos artículos ya no están en esta mesa. Revisa la mesa antes de volver a intentarlo",
  },
  "group.held_leaves_party": {
    en: "Items still on hold cannot move to the counter until their group is fired. They can move to another table.",
    es: "Los artículos en espera no se pueden pasar al mostrador hasta que se marche su grupo. Sí se pueden pasar a otra mesa.",
  },
  "group.line_held": {
    en: "This item is on hold and cannot be sent or served yet",
    es: "Este artículo está en espera y todavía no se puede enviar ni servir",
  },
  "deferred_close.ineligible": {
    en: "This bill can't be closed as a deferred payment: it has already been paid, changed or cancelled, or its total is zero",
    es: "Esta cuenta no se puede cerrar como pago aplazado: ya se ha pagado, modificado o anulado, o su total es cero",
  },
  "deferred_close.conflict": {
    en: "This bill's total or invoice changed since you opened this window. Check the new details and confirm again.",
    es: "El total o la factura de esta cuenta han cambiado desde que abriste esta ventana. Revisa los datos nuevos y vuelve a confirmar.",
  },
  "submission.id_reused": {
    en: "This request could not be matched to what was sent before. Reload and try again",
    es: "Esta petición no coincide con la que se envió antes. Vuelve a cargar e inténtalo de nuevo",
  },
  "draft.taken_over": {
    en: "This order belongs to someone else. Reload the table to see it",
    es: "Este pedido es de otra persona. Vuelve a cargar la mesa para verlo",
  },
  "draft.already_submitted": {
    en: "This order has already been sent. Reload the table to see it",
    es: "Este pedido ya se ha enviado. Vuelve a cargar la mesa para verlo",
  },
  "draft.out_of_date": {
    en: "This order has changed since you opened it. Reload it and make your change again",
    es: "Este pedido ha cambiado desde que lo abriste. Vuelve a cargarlo y repite el cambio",
  },
  "draft.not_found": {
    en: "This unsent order is no longer on this table. Reload the table and try again",
    es: "Este pedido sin enviar ya no está en esta mesa. Vuelve a cargar la mesa e inténtalo de nuevo",
  },
  "bill.payments_received": {
    en: "This bill has taken payments, so it cannot be merged into another bill.",
    es: "Esta cuenta ya ha recibido pagos, por lo que no se puede añadir a otra cuenta.",
  },
  "bill.not_empty": {
    en: "Dishes were added to this bill. Close it once they are moved or cancelled.",
    es: "Se han añadido platos a esta cuenta. Ciérrala cuando los hayas movido o cancelado.",
  },
  "bill.last_bill": {
    en: "This is now the table's only bill, so it stays open. Choose Finish table when the guests leave.",
    es: "Ahora es la única cuenta de la mesa, así que sigue abierta. Elige Cerrar mesa cuando se vayan los clientes.",
  },
  "bill.merge_invoice_choice_required": {
    en: "The bills' invoice details have changed. Check them and merge again.",
    es: "Los datos de factura de las cuentas han cambiado. Revísalos y vuelve a juntarlas.",
  },
  "working_order.not_placed": {
    en: "This bill is no longer waiting for payment",
    es: "Esta cuenta ya no está pendiente de cobro",
  },
  "working_order.reason_required": {
    en: "Say why",
    es: "Indica el motivo",
  },
  "series.no_corrective_for_node": {
    en: "This venue has no series set up for correcting simplified invoices. Tell a manager",
    es: "Este local no tiene una serie para rectificar facturas simplificadas. Avisa a un responsable",
  },
  "sale.total_exceeds_simplified_limit": {
    en: "This order is over the limit for a simplified invoice. Choose Full invoice to add the customer's details, or remove items.",
    es: "Este pedido supera el límite de una factura simplificada. Elige Factura completa para añadir los datos del cliente o quita artículos.",
  },
  "sale.full_invoice_unavailable": {
    en: "This payment cannot issue a full invoice. An order with nothing to pay cannot have one. Otherwise, open the order on the Counter and pay it with Pay to issue the invoice.",
    es: "Este cobro no puede emitir una factura completa. Un pedido sin nada que cobrar no puede tenerla. Si no es el caso, abre el pedido en el Mostrador y cóbralo con Cobrar para emitir la factura.",
  },
  "receipt.not_printed": {
    en: "The original has not finished printing. Check its status before confirming handover",
    es: "El original aún no ha terminado de imprimirse. Comprueba su estado antes de confirmar la entrega",
  },
  "receipt.no_printer": {
    en: "This device has no receipt printer switched on. Choose one in Equipment, or print the copy from another device.",
    es: "Este dispositivo no tiene ninguna impresora de tickets activada. Elige una en Equipo o imprime la copia desde otro dispositivo.",
  },
  "fiscal.taxpayer_domicile_missing": {
    en: "The business's registered address is missing. Add it in the dashboard, under Venue settings › Business, before issuing or correcting a full invoice",
    es: "Falta el domicilio fiscal del negocio. Añádelo en el panel, en Ajustes del local › Negocio, antes de emitir o rectificar una factura completa",
  },
  "invoice.recipient_invalid": {
    en: "Check the customer's invoice details and try again",
    es: "Revisa los datos de facturación del cliente e inténtalo de nuevo",
  },
  "invoice_delivery.active": {
    en: "This invoice is already waiting for delivery. Check its status before trying again.",
    es: "Esta factura ya está pendiente de entrega. Comprueba su estado antes de intentarlo de nuevo.",
  },
  "invoice_delivery.receipt_invalid": {
    en: "That original receipt cannot be printed. Check the invoice's delivery status or ask a manager.",
    es: "No se puede imprimir ese ticket original. Comprueba el estado de entrega de la factura o avisa a un responsable.",
  },
  "invoice_delivery.printer_invalid": {
    en: "That invoice printer is unavailable. Choose another printer.",
    es: "Esa impresora de facturas no está disponible. Elige otra.",
  },
  "invoice_delivery.not_found": {
    en: "That delivery is no longer on this invoice. Check its status again.",
    es: "Esa entrega ya no figura en esta factura. Vuelve a comprobar su estado.",
  },
  "invoice_delivery.full_invoice_required": {
    en: "Only a full invoice can be sent this way.",
    es: "Solo una factura completa se puede enviar así.",
  },
  "invoice_delivery.corrective_only": {
    en: "Find a bill cannot email this invoice.",
    es: "Buscar cuenta no puede enviar esta factura por correo.",
  },
  "invoice_delivery.receipt_unavailable": {
    en: "This device has no receipt printer switched on to print the invoice on. Choose one in Equipment, then try again.",
    es: "Este dispositivo no tiene ninguna impresora de tickets activada para imprimir la factura. Elige una en Equipo e inténtalo de nuevo.",
  },
  "print_job.sale_payload_expired": {
    en: "Saved print data is removed after a week. Reprint this receipt or invoice from Orders in the dashboard.",
    es: "Los datos de impresión guardados se eliminan al cabo de una semana. Vuelve a imprimir este ticket o factura desde Pedidos en el panel.",
  },
  "print_job.not_resendable": {
    en: "The original receipt cannot be printed again now. Check its status",
    es: "Ahora no se puede volver a imprimir el ticket original. Comprueba su estado",
  },
  "invoice_delivery.email_unavailable": {
    en: "This invoice can't be emailed from this box. In the dashboard, check the mail server in System → Email and the Email field on the department's Receipts tab in Departments and zones.",
    es: "Esta factura no se puede enviar por correo desde este servidor. En el panel, revisa el servidor de correo en Sistema → Correo y el campo Correo electrónico de la pestaña Recibos del departamento en Departamentos y zonas.",
  },
  "invoice.choice_locked": {
    en: "This bill's invoice type can no longer change: its receipt has been issued, or it is set to a full invoice and has already taken a payment.",
    es: "El tipo de factura de esta cuenta ya no se puede cambiar: ya se emitió su ticket, o tiene factura completa y ya se ha cobrado un pago.",
  },
  "invoice.choice_changed": {
    en: "This bill's invoice has changed, so nothing was taken or printed. Check its invoice and try again.",
    es: "La factura de esta cuenta ha cambiado, así que no se ha cobrado ni impreso nada. Revisa su factura y vuelve a intentarlo.",
  },
  "invoice_correction.not_settled": {
    en: "This bill is not fully paid yet, so dishes or goodwill cannot be refunded from its receipt.",
    es: "Esta cuenta aún no está pagada del todo, así que no se puede devolver desde su ticket dinero de platos o por cortesía.",
  },
  "invoice_correction.already_open": {
    en: "A refund on this receipt is already under way. Close this window and open Refund again to carry on.",
    es: "Ya hay una devolución en curso en este ticket. Cierra esta ventana y vuelve a abrir Devolución para continuar.",
  },
  "invoice_correction.not_open": {
    en: "This refund has already ended. Close this window to see the receipt as it is now.",
    es: "Esta devolución ya ha terminado. Cierra esta ventana para ver el ticket como está ahora.",
  },
  "invoice_correction.not_found": {
    en: "This refund no longer exists. Close this window and open Refund again.",
    es: "Esta devolución ya no existe. Cierra esta ventana y vuelve a abrir Devolución.",
  },
  "invoice_correction.leg_too_large": {
    en: "That is more than is left to refund. Refund no more than the amount shown as left.",
    es: "Es más de lo que queda por devolver. Devuelve como mucho el importe que aparece pendiente.",
  },
  "invoice_correction.nothing_back": {
    en: "Nothing has been refunded yet, so there is nothing to record. Refund first, or press Cancel this refund.",
    es: "Aún no se ha devuelto dinero, así que no hay nada que registrar. Devuelve dinero primero o pulsa Anular esta devolución.",
  },
  "invoice_correction.still_correctable": {
    en: "A refund was made and can still be recorded. Press Finish or Stop here.",
    es: "Ya se ha devuelto dinero y aún se puede registrar. Pulsa Terminar o Parar aquí.",
  },
  "invoice_correction.cash_short": {
    en: "This bill's cash payments hold less than that. Refund the rest to the card it was paid with.",
    es: "Los pagos en efectivo de esta cuenta no llegan a ese importe. Devuelve el resto en la tarjeta con la que se pagó.",
  },
  "invoice_correction.cash_route_only": {
    en: "Cash for this refund is given from the receipt. Open Refund on the receipt to give it.",
    es: "El efectivo de esta devolución se devuelve desde Devolución. Abre Devolución para devolverlo.",
  },
  "invoice_correction.split_changed": {
    en: "The VAT split has changed since it was shown. Check the new split and press again.",
    es: "El desglose del IVA ha cambiado desde que se mostró. Revisa el nuevo desglose y vuelve a pulsar.",
  },
  "invoice_correction.refund_pending": {
    en: "A card refund of this bill is still waiting for the card company's answer. Try again once it has answered.",
    es: "Una devolución a tarjeta de esta cuenta aún espera la respuesta de la compañía de la tarjeta. Vuelve a intentarlo cuando haya respondido.",
  },
  "invoice_correction.money_short": {
    en: "That is more than is left to refund from this bill's payments. Enter a smaller amount.",
    es: "Es más de lo que queda por devolver de los pagos de esta cuenta. Escribe un importe menor.",
  },
  "invoice_correction.chain_unsound": {
    en: "The box's receipt and invoice records need checking, so dishes or goodwill cannot be refunded or recorded now. Money already refunded stays refunded.",
    es: "Hay que revisar los registros de tickets y facturas del servidor, así que ahora no se puede devolver ni registrar dinero de platos o por cortesía. El dinero ya devuelto queda devuelto.",
  },
  "sale.correction_amount_invalid": {
    en: "Enter an amount above zero and no more than is left to refund on this receipt for the dishes chosen or as goodwill.",
    es: "Escribe un importe mayor que cero y no superior a lo que queda por devolver en este ticket por los platos elegidos o por cortesía.",
  },
  "sale.correction_scope_invalid": {
    en: "The dishes chosen are not on this receipt. Close this window and open Refund again.",
    es: "Los platos elegidos no están en este ticket. Cierra esta ventana y vuelve a abrir Devolución.",
  },
  "sale.correction_history_unusable": {
    en: "The earlier corrections to this receipt or invoice cannot be read, so it cannot be refunded, cancelled or reopened.",
    es: "No se pueden leer las rectificaciones anteriores de este ticket o factura, así que no se puede devolver, anular ni reabrir.",
  },
  "give_back.changed": {
    en: "What can be refunded on this receipt changed since it was checked. Nothing has been refunded. Check the new amounts and press Refund again.",
    es: "Lo que se puede devolver de este ticket cambió desde que se comprobó. No se ha devuelto nada. Revisa los nuevos importes y vuelve a pulsar Devolver.",
  },
  "give_back.refund_failed": {
    en: "The card company did not make the refund, so that money was not refunded. Open Refund again to try again or to choose another way.",
    es: "La compañía de la tarjeta no hizo la devolución, así que ese dinero no se ha devuelto. Vuelve a abrir Devolución para intentarlo de nuevo o elegir otra forma.",
  },
  "give_back.failed": {
    en: "The box could not finish this refund. Open Refund again to see what is left to refund.",
    es: "El servidor no pudo terminar esta devolución. Vuelve a abrir Devolución para ver lo que queda por devolver.",
  },
  "sale.correction_not_admitted": {
    en: "This invoice cannot be corrected.",
    es: "Esta factura no se puede rectificar.",
  },
  "sale.reissue_not_admitted": {
    en: "This receipt cannot be made a full invoice.",
    es: "Este ticket no se puede convertir en factura completa.",
  },
  "fiscal.credit_not_admitted": {
    en: "This receipt cannot be made a full invoice.",
    es: "Este ticket no se puede convertir en factura completa.",
  },
  "sale.correction_exceeds_total": {
    en: "That is more than is left of this receipt after the money already refunded.",
    es: "Es más de lo que queda de este ticket después del dinero ya devuelto.",
  },
  "sale.correction_not_whole": {
    en: "This invoice was corrected while you were working. Open the bill again to see what is left, then try again.",
    es: "Esta factura se ha rectificado mientras trabajabas. Vuelve a abrir la cuenta para ver lo que queda e inténtalo de nuevo.",
  },
  "sale.correction_unsupported": {
    en: "The till cannot cancel or credit this invoice this way. If it has been paid, use Refund.",
    es: "La caja no puede anular ni abonar esta factura de esta forma. Si ya se ha pagado, usa Devolución.",
  },
  "bill.presented": {
    en: "This bill is ready for payment, so it cannot be changed.",
    es: "Esta cuenta ya está lista para cobrar, así que no se puede cambiar.",
  },
  "working_order.not_open": {
    en: "This bill is no longer open: it has been presented, paid or discarded",
    es: "Esta cuenta ya no está abierta: se ha presentado, pagado o descartado",
  },
  "working_order.already_collected": {
    en: "This order has already been handed over",
    es: "Este pedido ya se ha entregado",
  },
  "working_order.not_settled": {
    en: "This order can no longer be handed over",
    es: "Este pedido ya no se puede entregar",
  },
  "ticket.not_fired": {
    en: "Nothing on this order has gone to the station, so there is nothing to hand over",
    es: "Nada de este pedido ha ido a la estación, así que no hay nada que entregar",
  },
  "tab.not_open": {
    en: "That bill is no longer open. Choose another bill and send again",
    es: "Esa cuenta ya no está abierta. Elige otra cuenta y vuelve a enviar el pedido",
  },
  "bill.paid": {
    en: "This bill is closed",
    es: "Esta cuenta ya está cerrada",
  },
  "bill.other_party": {
    en: "That bill belongs to other guests",
    es: "Esa cuenta es de otros clientes",
  },
  "bill.received_exceeds_total": {
    en: "The bill would owe less than has already been paid on it. Take less off the bill, or refund the difference first",
    es: "La cuenta quedaría por debajo de lo que ya se ha pagado. Quita menos de la cuenta o devuelve antes la diferencia",
  },
  "bill.below_advances": {
    en: "Part of this bill was paid with its own receipt ({advances}), so it cannot come to less than that. Choose fewer items, or pay by amount.",
    es: "Parte de esta cuenta se pagó con su propio ticket ({advances}), así que no puede quedar por menos de eso. Elige menos artículos o paga una cantidad.",
  },
  "bill.all_items_chosen": {
    en: "These are all the items on this bill. Pay the whole bill instead.",
    es: "Son todos los artículos de esta cuenta. Cobra toda la cuenta.",
  },
  "bill.not_overpaid": {
    en: "This bill has nothing paid over what it comes to.",
    es: "Esta cuenta no tiene nada pagado de más.",
  },
  "bill.overpaid_changed": {
    en: "What this bill was paid over its total has changed. Check the new amount and choose again.",
    es: "Lo pagado de más en esta cuenta ha cambiado. Revisa el nuevo importe y vuelve a elegir.",
  },
  "bill.overpaid": {
    en: "This bill has been paid more than it comes to. First refund the extra on the bill, or keep it as a tip where the bill offers that.",
    es: "Esta cuenta se ha pagado de más. Primero devuelve en la cuenta lo que sobra, o guárdalo como propina si la cuenta lo ofrece.",
  },
  "bill.tip_needs_a_sale": {
    en: "This bill comes to nothing, so there is no sale to tip on. Refund the money instead.",
    es: "Esta cuenta no suma nada, así que no hay venta en la que dejar propina. Devuelve el dinero.",
  },
  "bill.tip_not_allowed_on_excess": {
    en: "This venue does not take tips. Refund the money instead.",
    es: "Este local no acepta propinas. Devuelve el dinero.",
  },
  "bill.left_unpaid": {
    en: "This bill was recorded as left unpaid: its guests have gone",
    es: "Esta cuenta se registró como no pagada: los clientes se han ido",
  },
  "bill.pay_before_send": {
    en: "This zone sends dishes after payment. Use Pay and send to take payment for the order.",
    es: "En esta zona, los platos se envían después del cobro. Usa Cobrar y enviar para cobrar el pedido.",
  },
  "bill.pay_or_remove_before_move": {
    en: "These dishes wait for payment before the kitchen gets them. Pay to send them to the kitchen, or remove them, then move the bill.",
    es: "Estos platos no llegan a la cocina hasta que se cobran. Cóbralos para enviarlos a cocina, o retíralos, y luego mueve la cuenta.",
  },
  "bill.not_at_table": {
    en: "This bill is not at a table",
    es: "Esta cuenta no es de una mesa",
  },
  "bill.not_issued": {
    en: "This bill has no receipt yet",
    es: "Esta cuenta aún no tiene ticket",
  },
  "bill.unserved_dishes": {
    en: "Some dishes on this bill are not marked served. If the guests have had them, mark them served",
    es: "Algunos platos de esta cuenta no están marcados como servidos. Si los clientes ya los han tomado, márcalos como servidos",
  },
  "bill.served_dishes": { en: en["cancel_credit.served"], es: es["cancel_credit.served"] },
  "fiscal.original_unanswered": {
    en: "This receipt is waiting for the tax agency's answer, or sending it to the agency is on hold. Fiscal filing, on the dashboard, shows which and what to do. Then try again.",
    es: "Este ticket está esperando la respuesta de la Agencia Tributaria, o su envío a la Agencia está detenido. Remisión a la AEAT, en el panel, muestra cuál de las dos cosas ha pasado y qué hacer. Después vuelve a intentarlo.",
  },
  "fiscal.original_refused": {
    en: "AEAT refused this receipt, so it cannot be cancelled. Take payment.",
    es: "La AEAT rechazó este ticket, así que no se puede anular. Cobra la cuenta.",
  },
  "meal_end.unserved_dishes": {
    en: "Mark dishes the guests have had as served. If a dish never arrives, refund its price from the receipt after payment.",
    es: "Marca como servidos los platos que los clientes ya hayan tomado. Si un plato no llega, devuelve su importe desde el ticket después del cobro.",
  },
  "meal_end.already_issued": {
    en: "This bill already has its receipt. Take payment, or print a receipt copy.",
    es: "Esta cuenta ya tiene su ticket. Cóbrala o imprime una copia del ticket.",
  },
  "meal_end.no_printer": {
    en: "This device has no receipt printer. Choose one in Equipment, then print the bill.",
    es: "Este dispositivo no tiene impresora de tickets. Elige una en Equipo y luego imprime la cuenta.",
  },
  "meal_end.delivery_unavailable": {
    en: "This full invoice cannot go where it was chosen to go. Choose another printer or email, then print the bill.",
    es: "Esta factura completa no puede ir adonde se eligió. Elige otra impresora u otro correo y luego imprime la cuenta.",
  },
  "bill.nothing_outstanding": {
    en: "Nothing is left to pay on this bill",
    es: "No queda nada por pagar en esta cuenta",
  },
  "bill.tip_not_allowed": {
    en: "This venue does not take tips. Charge only what the bill owes",
    es: "Este local no acepta propinas. Cobra solo lo que se debe de la cuenta",
  },
  "bill.allocation_changed": {
    en: "The bill changed while you were paying. Check the new amounts and confirm again",
    es: "La cuenta ha cambiado mientras cobrabas. Revisa los nuevos importes y vuelve a confirmar",
  },
  "bill.payment_not_found": {
    en: "That payment is no longer on this bill. Reload the bill and try again",
    es: "Ese pago ya no está en esta cuenta. Vuelve a cargar la cuenta e inténtalo de nuevo",
  },
  "waiter_float.changed": {
    en: "Your float changed. Go back to More and open it again.",
    es: "Tu fondo de cambio ha cambiado. Vuelve a Más y ábrelo de nuevo.",
  },
  "waiter_float.count_started": {
    en: "You saved a count for this float. Go back to More and choose Settle to finish.",
    es: "Ya guardaste el recuento de este fondo. Vuelve a Más y elige Liquidar para terminar.",
  },
  "waiter_float.settle_at_original_drawer": {
    en: "Finish this float at the drawer where you saved the count{printer}.",
    es: "Termina de liquidar este fondo en el cajón donde guardaste el recuento{printer}.",
  },
  "waiter_float.refund_at_till": {
    en: "Use a till with a cash drawer to give this refund.",
    es: "Usa una caja con cajón de efectivo para hacer esta devolución.",
  },
  "bill.refund_exceeds_payment": {
    en: "That is more than can be refunded from this payment. A tip is refunded only with the whole payment",
    es: "Es más de lo que se puede devolver de este pago. La propina solo se devuelve con el pago entero",
  },
  "tender.refund_exceeds_payment": {
    en: "That is more than can be refunded from this payment. A tip is refunded on its own, or with all the remaining payment",
    es: "Es más de lo que se puede devolver de este pago. La propina se devuelve sola o con todo lo que queda del pago",
  },
  "tender.refund_exceeds_cancelled": {
    en: "This refund is more than the cancelled dishes' value",
    es: "Esta devolución supera el valor de los platos cancelados",
  },
  "tender.refund_needs_correction": {
    en: "This money now has to be recorded on the receipt or invoice as it is refunded. Close this window and open Refund again to carry on.",
    es: "Este dinero ahora tiene que registrarse en el ticket o la factura al devolverse. Cierra esta ventana y vuelve a abrir Devolución para continuar.",
  },
  "advance.full_invoice_unsupported": {
    en: "This bill is set for a full invoice, so this payment cannot have a receipt of its own. Take it without one: it is listed on the bill's full invoice.",
    es: "Esta cuenta está para factura completa, así que este pago no puede tener un ticket propio. Cóbralo sin él: figura en la factura completa de la cuenta.",
  },
  "tender.refund_of_advance": {
    en: "This ticket{invoiceNumber} is a payment on account, so dishes or goodwill cannot be refunded from it now. Any extra paid on top can still be refunded.",
    es: "Este ticket{invoiceNumber} es un pago a cuenta, así que ahora no se puede devolver desde él dinero de platos o por cortesía. Lo pagado de más, si lo hay, sí se puede devolver.",
  },
  "bill.refund_of_advance": {
    en: "This payment was taken on account and has its own ticket{invoiceNumber}, so it is not refunded from the bill. While the table's bill is still open, refund it from that ticket: that refunds the money and takes it off the bill.",
    es: "Este pago se cobró a cuenta y tiene su propio ticket{invoiceNumber}, así que no se devuelve desde la cuenta. Mientras la cuenta de la mesa siga abierta, devuélvelo con Devolución en ese ticket: así se devuelve el dinero y se quita de la cuenta.",
  },
  "advance.taken_off_final_invoice": {
    en: "This payment on account was already taken off the table's receipt{invoiceNumber}, so dishes or goodwill cannot be refunded from this ticket yet. First open Refund on {receipt}: it refunds money paid on {it}. Once nothing paid on {it} is left, Refund on this ticket refunds the rest.",
    es: "Este pago a cuenta ya se descontó en el ticket de la mesa{invoiceNumber}, así que aún no se puede devolver desde este ticket dinero de platos o por cortesía. Primero devuelve dinero con Devolución en {receipt}: devuelve dinero pagado en {it}. Cuando no quede nada pagado en {it}, Devolución en este ticket devuelve el resto.",
  },
  "advance.correction_open": {
    en: "The receipt cannot be issued while a refund on the payment on account{invoiceNumber} is under way. In Refund on that ticket, finish, stop or cancel the refund; if it offers none of these, follow what it says. Then try again.",
    es: "El ticket no se puede emitir mientras siga en curso una devolución del pago a cuenta{invoiceNumber}. En Devolución de ese ticket, termina, para o anula la devolución; si no ofrece nada de esto, sigue lo que indica. Después vuelve a intentarlo.",
  },
  "tender.refund_unavailable": {
    en: "This payment cannot be refunded here. Reload the transaction and check its payments",
    es: "Este pago no se puede devolver aquí. Vuelve a cargar la transacción y revisa sus pagos",
  },
  "tender.refund_not_found": {
    en: "That refund could not be found",
    es: "No se ha encontrado esa devolución",
  },
  "tender.refund_in_progress": {
    en: "A card refund of this payment is still waiting for the card company's answer. Try again once it has answered.",
    es: "Una devolución a tarjeta de este pago aún espera la respuesta de la compañía de la tarjeta. Vuelve a intentarlo cuando haya respondido.",
  },
  "tender.manual_refund_pin_required": {
    en: "A manager must enter their PIN to confirm this terminal refund",
    es: "Un responsable debe introducir su PIN para confirmar esta devolución en el datáfono",
  },
  "bill.refund_unsupported": {
    en: "This card payment can't be refunded automatically. If it was taken on a separate terminal, refund it there and record it with a manager's PIN",
    es: "Este pago con tarjeta no se puede devolver automáticamente. Si se cobró en otro datáfono, devuélvelo allí y regístralo con el PIN de un responsable",
  },
  "bill.manual_refund_pin_required": {
    en: "A manager must enter their PIN to confirm this terminal refund",
    es: "Un responsable debe introducir su PIN para confirmar esta devolución en el datáfono",
  },
  "payment.not_refundable": {
    en: "This card payment can no longer be refunded. Reload the bill and try again",
    es: "Este pago con tarjeta ya no se puede devolver. Vuelve a cargar la cuenta e inténtalo de nuevo",
  },
  "payment.refund_exceeds_capture": {
    en: "That is more than is left to refund on this card payment. Reload the bill and check the amount",
    es: "Es más de lo que queda por devolver de este pago con tarjeta. Vuelve a cargar la cuenta y revisa el importe",
  },
  "authorization.not_permitted": {
    en: "The person who approved this may not do it. Choose someone who can",
    es: "La persona que lo ha aprobado no tiene permiso para hacerlo. Elige a alguien que pueda",
  },
  "bill.refund_in_progress": {
    en: "A card refund on this bill is still waiting for the card provider. Until it finishes, this bill cannot take payments or refunds, and what it charges cannot be changed",
    es: "Una devolución con tarjeta de esta cuenta sigue esperando al proveedor de pagos. Hasta que termine, esta cuenta no admite cobros ni devoluciones y no se puede cambiar su importe",
  },
  "reader.not_found": {
    en: "This device has no card reader it can use. A device's card readers are chosen in the dashboard, under Device profiles; new readers are added under Card readers",
    es: "Este dispositivo no tiene un lector de tarjetas que pueda usar. Los lectores de tarjetas de un dispositivo se eligen en el panel, en Perfiles de dispositivo; los lectores nuevos se añaden en Lectores de tarjetas",
  },
  "reader.provider_disconnected": {
    en: "The card reader's payment provider is not connected. Take cash; the provider can be connected in the dashboard, under Modules",
    es: "El proveedor de pagos del lector no está conectado. Cobra en efectivo; el proveedor se puede conectar en el panel, en Módulos",
  },
  "order.payment_in_flight": {
    en: "A card payment for this order is in progress. Wait for it to finish before changing the order",
    es: "Se está cobrando este pedido con tarjeta. Espera a que termine antes de cambiarlo",
  },
  "order.dining_fixed": {
    en: "This department sells every order one way, so eat here or take away cannot be chosen for this order",
    es: "Este departamento vende todos sus pedidos de una sola forma, así que no se puede elegir para tomar aquí o para llevar en este pedido",
  },
  "order.dining_locked": {
    en: "This order has already gone to the kitchen or been paid, so it can no longer switch between eat here and take away. The screen now shows the way it is sold",
    es: "Este pedido ya ha ido a cocina o ya tiene un cobro, así que ya no se puede cambiar entre para tomar aquí y para llevar. La pantalla muestra ahora cómo se vende",
  },
  "order.dining_differs": {
    en: "One of these bills is to eat here and the other to take away, so dishes cannot move between them. Switch one bill to match the other first, if it has not gone to the kitchen",
    es: "Una de estas cuentas es para tomar aquí y la otra para llevar, así que los platos no pueden pasar de una a otra. Cambia primero una de ellas para que coincidan, si aún no ha ido a cocina",
  },
  "order.custom_item_rate_required": {
    en: "Choose the takeaway VAT for each custom item on this order, then switch again",
    es: "Elige el IVA para llevar de cada artículo libre de este pedido y vuelve a cambiarlo",
  },

  "station.no_default": {
    en: "No prep station can make one of these dishes. Fix this in the dashboard, on the Prep stations page.",
    es: "Ninguna estación de preparación puede preparar uno de estos platos. Corrígelo en el panel, en la página Estaciones de preparación.",
  },
  "ticket.already_started": {
    en: "This item has already been started, so it can no longer be changed. You can cancel it",
    es: "Este artículo ya se ha empezado, así que ya no se puede cambiar. Puedes cancelarlo",
  },
  "ticket.not_sent": {
    en: "This item has not been sent yet. Choose where it is made before sending it",
    es: "Este artículo aún no se ha enviado. Elige dónde se prepara antes de enviarlo",
  },
  "ticket.made_here": {
    en: "This item is made here at the till, so it cannot be moved to a station",
    es: "Este artículo se prepara aquí en la caja, así que no se puede pasar a una estación",
  },
  "route.station_inactive": {
    en: "That station has been disabled. Choose another",
    es: "Esa estación se ha deshabilitado. Elige otra",
  },
  "station.not_found": {
    en: "That station no longer exists. Choose another",
    es: "Esa estación ya no existe. Elige otra",
  },
  "ticket.already_fired": {
    en: "This item has already been sent and cannot be changed. You can cancel it",
    es: "Este artículo ya se ha enviado y no se puede cambiar. Puedes cancelarlo",
  },
  "ticket.already_served": {
    en: "This item has already been served and cannot be changed. You can cancel it",
    es: "Este artículo ya se ha servido y no se puede cambiar. Puedes cancelarlo",
  },
  "ticket.already_sent": {
    en: "This item has already been sent and cannot be changed. You can cancel it",
    es: "Este artículo ya se ha enviado y no se puede cambiar. Puedes cancelarlo",
  },
  "tab.serve_quantity_invalid": {
    en: "That quantity cannot be marked on this line. Check how many are left to serve, or how many were served",
    es: "No se puede marcar esa cantidad en esta línea. Comprueba cuántos quedan por servir o cuántos se han servido",
  },
  "adjustment.action_not_allowed": {
    en: "That reason cannot be used for this. Choose another reason",
    es: "Ese motivo no sirve para esto. Elige otro motivo",
  },
  "adjustment.note_required": {
    en: "This reason needs a note. Add one and try again",
    es: "Este motivo necesita una nota. Añádela e inténtalo de nuevo",
  },
  "adjustment.exceeds_amount": {
    en: "That discount is more than the amount it applies to. Enter a smaller amount",
    es: "Ese descuento es mayor que el importe al que se aplica. Introduce un importe menor",
  },
  "adjustment.approval_required": {
    en: "Someone who can approve this must enter their PIN",
    es: "Alguien que pueda autorizarlo debe introducir su PIN",
  },
  "adjustment.free_not_allowed": {
    en: "This reason can't take everything off. Take less off, choose a reason that allows Free, or Close to change nothing.",
    es: "Este motivo no puede quitarlo todo. Quita menos, elige un motivo que permita dejarlo gratis o pulsa Cerrar para no cambiar nada.",
  },
  "adjustment.weighed_partial": {
    en: "Part of an item sold by weight or measure can't be discounted. Discount the whole line instead",
    es: "Parte de un artículo que se vende al peso o por medida no se puede descontar. Haz un descuento sobre la línea entera",
  },
  "adjustment.quantity_invalid": {
    en: "That quantity cannot be used on this line. Check how many are on it; an extra is done whole",
    es: "No se puede usar esa cantidad en esta línea. Comprueba cuántos hay; un extra va entero",
  },
  "adjustment.no_reduction": {
    en: "That takes nothing off. Check whether it is already free, or enter a larger discount",
    es: "Así no se descuenta nada. Comprueba si ya es gratis o introduce un descuento mayor",
  },
  "adjustment.not_standing": {
    en: "A discount on these dishes has already come off this bill. Reload the bill and try again",
    es: "Un descuento de estos platos ya se ha quitado de esta cuenta. Vuelve a cargar la cuenta e inténtalo de nuevo",
  },
  "adjustment.amount_on_changed_dish": {
    en: "A dish with an amount off now costs something else. Choose whether to keep, edit or remove the amount off, then save again",
    es: "Ha cambiado el precio de un plato con un importe descontado. Elige si mantienes, cambias o quitas el descuento y vuelve a guardar",
  },
  "adjustment.no_longer_applies": {
    en: "A discount on this bill no longer applies. Remove it or give a different discount on the bill, then try again",
    es: "Un descuento de esta cuenta ya no se aplica. Quítalo o da otro descuento en la cuenta e inténtalo de nuevo",
  },
  "adjustment_reason.not_found": {
    en: "That reason no longer exists. Reload and choose another",
    es: "Ese motivo ya no existe. Vuelve a cargar y elige otro",
  },
  "product.deleted": {
    en: "This dish or size has been deleted. Close this window and choose another dish or size.",
    es: "Este plato o tamaño se ha eliminado. Cierra esta ventana y elige otro plato o tamaño.",
  },
  "options.not_found": {
    en: "This choice is no longer offered here. Close this window and choose another dish.",
    es: "Esta opción ya no se ofrece aquí. Cierra esta ventana y elige otro plato.",
  },
  "product.not_found": {
    en: "This dish or size is no longer offered here. Close this window and choose another dish or size.",
    es: "Este plato o tamaño ya no se ofrece aquí. Cierra esta ventana y elige otro plato o tamaño.",
  },
  "product.unavailable": {
    en: "An item on this order is no longer available. Remove it and try again",
    es: "Un artículo de este pedido ya no está disponible. Quítalo e inténtalo de nuevo",
  },
  "product.variant_unavailable": {
    en: "A variant on this order is no longer available. Change or remove that item and try again",
    es: "Una variante de este pedido ya no está disponible. Cambia o quita ese artículo e inténtalo de nuevo",
  },
  "product.not_sold_separately": {
    en: "An item on this order can only be added as an extra to another dish. Remove it and try again",
    es: "Un artículo de este pedido solo se puede añadir como extra de otro plato. Quítalo e inténtalo de nuevo",
  },
  "menu.reset_required": {
    en: "This venue has a menu in an unsupported format. Reset the venue before using menus.",
    es: "Este local tiene una carta en un formato no compatible. Restablece el local antes de usar las cartas.",
  },
  "menu.version_changed": {
    en: "The menu has changed since this order was started. Check the order and try again",
    es: "La carta ha cambiado desde que se empezó este pedido. Revisa el pedido e inténtalo de nuevo",
  },
  "swap.not_permitted": {
    en: "You can only offer your own shifts and accept swaps offered to you",
    es: "Solo puedes ofrecer tus propios turnos y aceptar los cambios que te ofrezcan",
  },
  "swap.return_shift_not_owned": {
    en: "The shift offered in return is not that colleague's. Choose one of their shifts",
    es: "El turno ofrecido a cambio no es de ese compañero. Elige uno de sus turnos",
  },
  "swap.not_acceptable": {
    en: "That swap can no longer be accepted",
    es: "Ese cambio ya no se puede aceptar",
  },
  "swap.not_found": {
    en: "That swap could not be found",
    es: "No se ha encontrado ese cambio de turno",
  },
  "shift.not_found": {
    en: "That shift could not be found",
    es: "No se ha encontrado ese turno",
  },
  "absence.overlaps": {
    en: "You already have time off that overlaps those dates",
    es: "Ya tienes una ausencia que se solapa con esas fechas",
  },
  // `device.join_rate_limited`, `device.join_full` and `device.join_stale` are deliberately UNMAPPED:
  // each leaves the operator only "try again", which the generic sentence says, and naming one would
  // tell an unapproved device something about the venue's state.
  // The two card reader paths (the counter's card collect and the bill pay dialog) show
  // `card_reader.not_set_up` for the reader's own `device.forbidden_action` (action `pay`).
  "device.forbidden_station": {
    en: "This device cannot use that station: the dish may have moved to another station, or this device's stations have changed. Reload to see what it can use now; which stations it shows can be changed in the dashboard, under Device profiles.",
    es: "Este dispositivo no puede usar esa estación: puede que el plato haya pasado a otra estación o que hayan cambiado las estaciones de este dispositivo. Vuelve a cargar para ver lo que puede usar ahora; las estaciones que muestra se pueden cambiar en el panel, en Perfiles de dispositivo.",
  },
  "device.forbidden_action": {
    en: "This device's profile doesn't allow that. It can be changed in the dashboard, under Device profiles.",
    es: "El perfil de este dispositivo no lo permite. Se puede cambiar en el panel, en Perfiles de dispositivo.",
  },
  "kitchen_screen.zone_not_allowed": {
    en: "This order is in a zone this pass view doesn't show.",
    es: "Este pedido es de una zona que esta vista de pase no muestra.",
  },
  "kitchen_screen.not_allowed": {
    en: "This device no longer shows that screen. Choose its profile's screen in the dashboard, under Device profiles.",
    es: "Este dispositivo ya no muestra esa pantalla. Elige la pantalla de su perfil en el panel, en Perfiles de dispositivo.",
  },
  "device.pairing_closed": {
    en: "New devices aren't being accepted right now. Open “Add a device” in the dashboard, under Devices, then try again.",
    es: "Ahora mismo no se aceptan dispositivos nuevos. Abre «Añadir un dispositivo» en el panel, en Dispositivos, y vuelve a intentarlo.",
  },
  "till.origin_refused": {
    en: "This page cannot change the till. Open the till from the venue's address and try again.",
    es: "Esta página no puede hacer cambios en la caja. Abre la caja desde la dirección del local e inténtalo de nuevo.",
  },
  "device.unauthorized": {
    en: "This device could not be verified for this action. Reload or reopen Waitron on this device, then try again.",
    es: "No se ha podido verificar este dispositivo para esta acción. Recarga o vuelve a abrir Waitron en este dispositivo y vuelve a intentarlo.",
  },
  "device.binding_invalid": {
    en: "That printer or card reader is not available to this device. Choose another",
    es: "Esa impresora o lector de tarjetas no está disponible para este dispositivo. Elige otro",
  },
  "printer.not_found": {
    en: "That printer no longer exists. Choose another",
    es: "Esa impresora ya no existe. Elige otra",
  },
  "printer.deleted": {
    en: "The printer was deleted, so this job will not be retried.",
    es: "La impresora se eliminó, así que este trabajo no se volverá a intentar.",
  },
  "device.equipment_held": {
    en: "Another device has that equipment now. Choose again",
    es: "Otro dispositivo tiene ahora ese equipo. Vuelve a elegir",
  },
  "reader.not_held": {
    en: "This device no longer has that card reader. Choose a reader in Equipment and try again. No card was charged.",
    es: "Este dispositivo ya no tiene ese lector de tarjetas. Elige un lector en Equipo e inténtalo de nuevo. No se ha cobrado ninguna tarjeta.",
  },
  "reader.payment_in_progress": {
    en: "Another device is taking a card payment on that reader. Try again when it finishes. A stuck payment can be resolved in the dashboard, under Check card payments.",
    es: "Otro dispositivo está cobrando con tarjeta en ese lector. Vuelve a intentarlo cuando termine. Un cobro atascado se puede resolver en el panel, en Comprobar pagos con tarjeta.",
  },
  "device_profile.not_approved": {
    en: "This device can no longer switch to that profile. Choose another",
    es: "Este dispositivo ya no puede cambiar a ese perfil. Elige otro",
  },
  "device_profile.not_admitted": {
    en: "You can't sign in on that profile. Choose another",
    es: "No puedes iniciar sesión con ese perfil. Elige otro",
  },
  "device.payment_in_progress": {
    en: "A card payment on this device is still in progress. Wait for its outcome before changing this device.",
    es: "Hay un pago con tarjeta en curso en este dispositivo. Espera a conocer el resultado antes de cambiar este dispositivo.",
  },
  "device.profile_changed": {
    en: "This device switched to another profile while the payment was starting. No card was charged. Try again.",
    es: "Este dispositivo ha cambiado a otro perfil mientras se iniciaba el pago. No se ha cobrado ninguna tarjeta. Inténtalo de nuevo.",
  },
  // A fault in Waitron: thrown only when an order has no service record, or a sale has no receipt
  // header naming a department; a zone without a live department is refused as
  // `service_zone.not_found` instead.
  "sale.department_missing": {
    en: "No department was found for this sale. This is a fault in Waitron; no setting changes it.",
    es: "No se ha encontrado un departamento para esta venta. Es un fallo de Waitron; ningún ajuste lo cambia.",
  },
  "department.operation_description_required": {
    en: "This department has no tax-agency description yet, so it cannot sell. A manager can add it in the dashboard, under Departments and zones.",
    es: "Este departamento aún no tiene descripción para Hacienda, así que no puede vender. Un responsable puede añadirla en el panel, en Departamentos y zonas.",
  },
  "device.cash_not_allowed": {
    en: "This device does not take cash. Take cash at a till.",
    es: "Este dispositivo no cobra en efectivo. Cobra en efectivo en una caja.",
  },
  "device.name_taken": {
    en: "An active device here already has that name. Choose another name and ask again",
    es: "Ya hay un dispositivo activo con ese nombre aquí. Elige otro nombre y solicítalo de nuevo",
  },
  "session.required": {
    en: "Your shift session has ended — please log in again",
    es: "Tu sesión ha terminado. Vuelve a iniciar sesión",
  },
  "management.request_invalid": {
    en: "Check the form and try again",
    es: "Revisa el formulario e inténtalo de nuevo",
  },
  "shared.invalid_id": {
    en: "That request isn't valid",
    es: "Esa solicitud no es válida",
  },
  // Its "Tell a manager" is the owner's stated exception to never sending the person elsewhere: a
  // waiter at a stopped till has no step of their own (2026-11-06, A1384).
  "storage.disk_full": {
    en: "Not saved: the box is out of disk space. Tell a manager.",
    es: "No se ha guardado: el servidor no tiene espacio en disco. Avisa al encargado.",
  },
  "sale.charged_not_recorded": {
    en: "Card charged, but the sale is not recorded. Do not charge again; tell a manager.",
    es: "Cobrado con tarjeta, pero la venta no se ha registrado. No vuelvas a cobrar; avisa al encargado.",
  },
  "clock.unusable": {
    en: "Can't be recorded: the box's clock is wrong. It can be set in the dashboard, under Box status.",
    es: "No se puede registrar: la hora del servidor es incorrecta. Se puede poner en hora en el panel, en Estado del servidor.",
  },
  "clock.unconfirmed": {
    en: "Can't be recorded: the box is waiting for its time to be confirmed. Use “Check the time” at the top of the screen.",
    es: "No se puede registrar: el servidor espera a que se confirme su hora. Usa «Comprobar la hora» en la parte superior de la pantalla.",
  },
  "clock.set_refused": {
    en: "The box's clock was not set. Use “Check the time” to see why.",
    es: "No se ha puesto en hora el reloj del servidor. Usa «Comprobar la hora» para ver por qué.",
  },
  "clock.set_failed": {
    en: "The box could not set its clock. Nothing was changed.",
    es: "El servidor no ha podido poner su reloj en hora. No se ha cambiado nada.",
  },
  "clock.check_expired": {
    en: "The time check took too long. Check again.",
    es: "La comprobación de la hora ha tardado demasiado. Vuelve a comprobarla.",
  },
  "box.shutdown_in_progress": {
    en: "This box is paused for shutdown. Keep this screen open until selling resumes.",
    es: "Este servidor está en pausa para apagarse. Deja esta pantalla abierta hasta que se reanuden las ventas.",
  },
  "handover.stepping_down": {
    en: "This box is handing over or has handed over the venue, so it refused this action. Keep this screen open; the till follows the main box once that box is taking sales.",
    es: "Este servidor está traspasando el local o ya lo ha traspasado, así que ha rechazado esta acción. Deja esta pantalla abierta; la caja seguirá al servidor principal cuando ese servidor acepte ventas.",
  },
  "server.waiting_sales": { en: en["server.waiting_sales"], es: es["server.waiting_sales"] },
  "server.internal": {
    en: "Something went wrong, try again",
    es: "Algo salió mal, inténtalo de nuevo",
  },
};

/** A code's words when only the card reader's payment is refused and Cash takes the same payment. */
const CASH_TAKES: Record<string, { en: string; es: string }> = {
  "advance.correction_open": {
    en: "Charge is not available while a refund on the payment on account{invoiceNumber} is under way. Take cash, or in Refund on that ticket finish, stop or cancel the refund; if it offers none of these, follow what it says. Then try again.",
    es: "No se puede usar Cobrar mientras siga en curso una devolución del pago a cuenta{invoiceNumber}. Cobra en efectivo, o en Devolución de ese ticket termina, para o anula la devolución; si no ofrece nada de esto, sigue lo que indica. Después vuelve a intentarlo.",
  },
};

// Deliberately the SAME entry as `server.internal`: to the operator, an unmapped code and an internal
// error both mean something failed, retry.
const GENERIC = CODE_MESSAGES["server.internal"]!;

const DEFERRED_TAKEN = {
  en: "Someone has already taken a payment on this bill, closed it or cancelled it. The bill on screen now shows what happened.",
  es: "Alguien ya ha cobrado un pago de esta cuenta, la ha cerrado o la ha anulado. La cuenta en pantalla ya muestra lo que ha pasado.",
};
const DEFERRED_CORRECTED = {
  en: "This bill's invoice has been corrected, so it can't be closed as a deferred payment. Take payment with Pay instead.",
  es: "La factura de esta cuenta se ha rectificado, así que no se puede cerrar como pago aplazado. Cobra la cuenta con Cobrar.",
};

/** `deferred_close.ineligible`'s words by the server's `reason` (apps/server/src/deferred-close.ts). */
const DEFERRED_INELIGIBLE: Record<string, { en: string; es: string }> = {
  prior_payment: DEFERRED_TAKEN,
  sold_by_old_box: {
    en: "The old main box already invoiced a card payment for this bill{invoice} before it returned its records here. Check that invoice in Find a bill before you charge this bill.",
    es: "El servidor principal anterior ya facturó un pago con tarjeta de esta cuenta{invoice} antes de devolver aquí sus registros. Revisa esa factura en Buscar cuenta antes de cobrar esta cuenta.",
  },
  prior_tender: DEFERRED_TAKEN,
  final_without_deferral: DEFERRED_TAKEN,
  void: DEFERRED_TAKEN,
  correction: DEFERRED_CORRECTED,
  non_positive: {
    en: "This bill owes nothing now, so there is nothing to close.",
    es: "Esta cuenta ya no debe nada, así que no hay nada que cerrar.",
  },
};

const FIGURES_UNCHECKED = {
  en: "This invoice's filed figures cannot be checked, so it cannot be corrected.",
  es: "No se pueden comprobar las cifras presentadas de esta factura, así que no se puede rectificar.",
};

/** Why `sale.correction_not_admitted` refused, by its `reason`. */
const CORRECTION_NOT_ADMITTED: Record<string, { en: string; es: string }> = {
  unsupported: {
    en: "Invoices cannot be corrected at this venue.",
    es: "En este local no se pueden rectificar facturas.",
  },
  missing: {
    en: "This invoice has no filing record, so it cannot be corrected.",
    es: "Esta factura no tiene registro presentado, así que no se puede rectificar.",
  },
  voided: {
    en: "This invoice was cancelled, so there is nothing left to correct.",
    es: "Esta factura se anuló, así que no queda nada por rectificar.",
  },
  not_simplified: {
    en: "This invoice cannot be corrected here.",
    es: "Aquí no se puede rectificar esta factura.",
  },
  credit: {
    en: "This is the credit made when its receipt became a full invoice. Refund from the full invoice instead.",
    es: "Es el abono hecho al convertir su ticket en factura completa. Haz la devolución desde la factura completa.",
  },
  filing_versions_unusable: FIGURES_UNCHECKED,
  filed_figures_unreadable: FIGURES_UNCHECKED,
  filed_figures_changed: FIGURES_UNCHECKED,
};

const AS_IT_IS = {
  en: "Give the customer the receipt as it is.",
  es: "Entrega al cliente el ticket tal como está.",
};
const NOT_YET = {
  en: "Receipts like this cannot be made a full invoice yet.",
  es: "Los tickets así aún no se pueden convertir en factura completa.",
};

/** Why the fiscal regime would not credit a receipt, by its `reason`; both
 * `fiscal.credit_not_admitted` and `sale.reissue_not_admitted` carry these. */
const CREDIT_NOT_ADMITTED: Record<string, { en: string; es: string }> = {
  unsupported: {
    en: `Receipts cannot be made full invoices at this venue. ${AS_IT_IS.en}`,
    es: `En este local los tickets no se pueden convertir en factura completa. ${AS_IT_IS.es}`,
  },
  missing: {
    en: `This receipt has no filing record, so it cannot become a full invoice. ${AS_IT_IS.en}`,
    es: `Este ticket no tiene registro presentado, así que no se puede convertir en factura completa. ${AS_IT_IS.es}`,
  },
  voided: {
    en: "This receipt was cancelled, so there is nothing to invoice.",
    es: "Este ticket se anuló, así que no hay nada que facturar.",
  },
  not_simplified: {
    en: "This is not a receipt, so it cannot become a full invoice.",
    es: "Esto no es un ticket, así que no se puede convertir en factura completa.",
  },
  filing_versions_unusable: {
    en: `This receipt's filed figures cannot be checked, so it cannot become a full invoice. ${AS_IT_IS.en}`,
    es: `No se pueden comprobar las cifras presentadas de este ticket, así que no se puede convertir en factura completa. ${AS_IT_IS.es}`,
  },
};

/** Why `sale.reissue_not_admitted` refused, by its `reason` (packages/core/src/record-reissue.ts). */
const REISSUE_NOT_ADMITTED: Record<string, { en: string; es: string }> = {
  ...CREDIT_NOT_ADMITTED,
  already_reissued: {
    en: "This receipt is already a full invoice. Find the full invoice in Find a bill to print or send it again.",
    es: "Este ticket ya es una factura completa. Búscala en Buscar cuenta para imprimirla o enviarla de nuevo.",
  },
  is_credit: {
    en: "This is the credit made when its receipt became a full invoice, so it cannot become one itself.",
    es: "Es el abono hecho al convertir su ticket en factura completa, así que no puede convertirse en una.",
  },
  nothing_left: {
    en: "Everything on this receipt has been refunded, so there is nothing to invoice.",
    es: "Todo lo de este ticket se ha devuelto, así que no hay nada que facturar.",
  },
  correction_open: {
    en: "A refund on this receipt is under way. Finish it in Refund, then try again.",
    es: "Hay una devolución en curso en este ticket. Termínala en Devolución y después inténtalo de nuevo.",
  },
  refund_pending: {
    en: "A card refund on this receipt is still waiting for the card company. Try again once it has finished.",
    es: "Una devolución con tarjeta de este ticket aún espera a la compañía de la tarjeta. Inténtalo de nuevo cuando termine.",
  },
  advance_taken_off: {
    en: `This payment on account was already taken off the table's receipt, so it cannot become a full invoice. ${AS_IT_IS.en}`,
    es: `Este pago a cuenta ya se descontó en el ticket de la mesa, así que no se puede convertir en factura completa. ${AS_IT_IS.es}`,
  },
  takes_off_advance: {
    en: `This receipt takes off a payment on account. ${NOT_YET.en} ${AS_IT_IS.en}`,
    es: `Este ticket descuenta un pago a cuenta. ${NOT_YET.es} ${AS_IT_IS.es}`,
  },
  unpaid: {
    en: `This receipt is not fully paid, or its payment was deferred. ${NOT_YET.en} ${AS_IT_IS.en}`,
    es: `Este ticket no está pagado del todo, o su pago se aplazó. ${NOT_YET.es} ${AS_IT_IS.es}`,
  },
};

/** Why `tab.free_item_with_dish` refused, by its `reason`. */
const FREE_ITEM_WITH_DISH: Record<string, { en: string; es: string }> = {
  free_item: {
    en: "This dish was given free, so it is refunded only together with the last paid dish on the bill. Untick Refund to cancel it on its own, or choose Cancel… on the last paid dish: its window brings this dish back with it.",
    es: "Este plato fue por invitación, así que solo devuelve dinero junto con el último plato pagado de la cuenta. Desmarca Devolución para cancelarlo solo, o elige Cancelar… en el último plato pagado: su ventana lo devuelve con él.",
  },
  served: {
    en: "A dish given free with this one has been served, so it cannot come back with it. Untick Refund to cancel this dish, then refund it from the receipt.",
    es: "Un plato por invitación que iba con este ya se ha servido, así que no puede volver con él. Desmarca Devolución para cancelar este plato y después devuélvelo desde el ticket.",
  },
  not_listed: {
    en: "A dish given free comes back with this one. The window now lists it: check the amount and choose again.",
    es: "Un plato por invitación vuelve con este. La ventana ya lo muestra: revisa el importe y vuelve a elegir.",
  },
};

/** Finish table's words for `tab.free_item_with_dish`, by its `reason`: the window brings a free
 * item back with the paid dishes its read names, so only a bill changed since it opened, or a free
 * item already served, is refused. */
const FREE_ITEM_AT_FINISH: Record<string, { en: string; es: string }> = {
  free_item: {
    en: "A dish given free on this bill can no longer come back with the paid dishes ticked here: the bill changed since this window opened. The window now shows it as it is: check the dishes and choose again.",
    es: "Un plato por invitación de esta cuenta ya no puede volver con los platos pagados marcados aquí: la cuenta ha cambiado desde que se abrió esta ventana. La ventana ya la muestra como está: revisa los platos y vuelve a elegir.",
  },
  not_listed: {
    en: "A dish given free on this bill now comes back with the paid dishes ticked here: the bill changed since this window opened. The window now shows it as it is: check the amount and choose again.",
    es: "Un plato por invitación de esta cuenta ahora vuelve con los platos pagados marcados aquí: la cuenta ha cambiado desde que se abrió esta ventana. La ventana ya la muestra como está: revisa el importe y vuelve a elegir.",
  },
  served: {
    en: "A dish given free on this bill has been served, so the paid dishes cannot all be refunded here. Untick Refund on one of them, then refund it from the receipt.",
    es: "Un plato por invitación de esta cuenta ya se ha servido, así que aquí no pueden devolver dinero todos los platos pagados. Desmarca Devolución en uno de ellos y después devuélvelo desde el ticket.",
  },
};

/** `tab.free_item_with_dish` refusing Finish table, in that window's words. */
export function freeItemAtFinishMessage(reason: unknown, locale: string = currentLocale()): string {
  return typeof reason === "string" && Object.hasOwn(FREE_ITEM_AT_FINISH, reason)
    ? pickLocale(FREE_ITEM_AT_FINISH[reason]!, locale)
    : codeMessage("tab.free_item_with_dish", locale);
}

/** `advance.taken_off_final_invoice` once nothing paid on the table's receipt is left to give back. */
const TAKEN_OFF_NOTHING_LEFT = {
  en: "This payment on account was already taken off the table's receipt{invoiceNumber}, and nothing paid on {it} is left to refund. Refund on this ticket still refunds money from this payment.",
  es: "Este pago a cuenta ya se descontó en el ticket de la mesa{invoiceNumber} y no queda nada pagado en {it} por devolver. Devolución en este ticket sigue devolviendo dinero de este pago.",
};

/** `advance.taken_off_final_invoice` while the table's receipt is still being paid. */
const TAKEN_OFF_NOT_FULLY_PAID = {
  en: "This payment on account was already taken off the table's receipt{invoiceNumber}, which is not fully paid yet, so dishes or goodwill cannot be refunded from this ticket yet. Once {receipt} is fully paid, first open Refund on {it}: it refunds money paid on {it}. Once nothing paid on {it} is left, Refund on this ticket refunds the rest.",
  es: "Este pago a cuenta ya se descontó en el ticket de la mesa{invoiceNumber}, que aún no está pagado del todo, así que aún no se puede devolver desde este ticket dinero de platos o por cortesía. Cuando {receipt} esté pagado del todo, devuelve primero dinero con Devolución en {it}: devuelve dinero pagado en {it}. Cuando no quede nada pagado en {it}, Devolución en este ticket devuelve el resto.",
};

/** `advance.taken_off_final_invoice` while the table's receipt is still being paid and its bill can
 * be reopened. */
const TAKEN_OFF_REOPEN_BILL = {
  en: "Reopen the bill, then refund it.",
  es: "Reabre la cuenta y luego devuelve el dinero.",
};

/** `invoice_correction.money_short` when nothing paid on the receipt is left and it took payments
 * on account off. */
const MONEY_SHORT_NOTHING_LEFT = {
  one: {
    en: "Nothing paid on this bill is left to refund. To refund, choose Refund on the ticket of the payment on account {numbers}: it refunds money from that payment.",
    es: "No queda nada pagado en esta cuenta por devolver. Para devolver dinero, elige Devolución en el ticket del pago a cuenta {numbers}: devuelve dinero de ese pago.",
  },
  many: {
    en: "Nothing paid on this bill is left to refund. To refund, choose Refund on the tickets of the payments on account {numbers}: it refunds money from those payments.",
    es: "No queda nada pagado en esta cuenta por devolver. Para devolver dinero, elige Devolución en los tickets de los pagos a cuenta {numbers}: devuelve dinero de esos pagos.",
  },
};

/** What `invoice_correction.money_short` adds when the receipt took payments on account off. */
const MONEY_SHORT_ADVANCES = {
  one: {
    en: "For the rest, once this refund is done, choose Refund on the ticket of the payment on account {numbers}: it refunds money from that payment.",
    es: "Para lo que falte, cuando termine esta devolución, elige Devolución en el ticket del pago a cuenta {numbers}: devuelve dinero de ese pago.",
  },
  many: {
    en: "For the rest, once this refund is done, choose Refund on the tickets of the payments on account {numbers}: it refunds money from those payments.",
    es: "Para lo que falte, cuando termine esta devolución, elige Devolución en los tickets de los pagos a cuenta {numbers}: devuelve dinero de esos pagos.",
  },
};

/** `order.dining_fixed` by the way the order is sold. */
const DINING_FIXED: Record<string, { en: string; es: string }> = {
  eat_in: {
    en: "This order is sold to eat here, and its department does not let the till switch it to take away",
    es: "Este pedido se vende para tomar aquí y su departamento no deja que la caja lo cambie a para llevar",
  },
  takeaway: {
    en: "This order is sold to take away, and its department does not let the till switch it to eat here",
    es: "Este pedido se vende para llevar y su departamento no deja que la caja lo cambie a para tomar aquí",
  },
};

/** A `bill.below_advances` met seating a Counter order, whose set menus lower its total. */
const SEATED_BELOW_ADVANCES = {
  en: "{advances} of this order was paid with its own receipt, and at the table its set menus would bring it below that. First refund {excess} from that receipt, or keep the order at the Counter.",
  es: "{advances} de este pedido se pagaron con su propio ticket, y en la mesa sus menús lo dejarían por debajo. Devuelve antes {excess} de ese ticket con Devolución, o deja el pedido en el mostrador.",
};
const SEATED_BELOW_ADVANCES_UNPRICED = {
  en: "Part of this order was paid with its own receipt, and at the table its set menus would bring it below that. First refund money from that receipt, or keep the order at the Counter.",
  es: "Parte de este pedido se pagó con su propio ticket, y en la mesa sus menús lo dejarían por debajo. Devuelve antes dinero de ese ticket con Devolución, o deja el pedido en el mostrador.",
};

const NAMED_STATION_MESSAGES = {
  "ticket.already_started": {
    en: "{name} has already started this item, so it can no longer be changed. You can cancel it",
    es: "{name} ya ha empezado este artículo, así que ya no se puede cambiar. Puedes cancelarlo",
  },
  "ticket.already_fired": {
    en: "This item has already been sent to {name} and cannot be changed. You can cancel it",
    es: "Este artículo ya se ha enviado a {name} y no se puede cambiar. Puedes cancelarlo",
  },
};

export function listDishNames(names: readonly string[], locale: string): string {
  return new Intl.ListFormat(pickLocale({ en: "en-GB", es: "es-ES" }, locale)).format(names);
}

/** Always a readable sentence, never the raw code. `locale` may be a full BCP-47 tag ("es-ES"). */
export function codeMessage(
  code: string,
  locale: string = currentLocale(),
  params?: {
    reason?: unknown;
    dining?: unknown;
    stationName?: unknown;
    setMenuName?: unknown;
    dishName?: unknown;
    dishNames?: unknown;
    invoiceNumber?: unknown;
    printer?: unknown;
    finalMoneyLeft?: unknown;
    finalNotFullyPaid?: unknown;
    reopenBill?: unknown;
    moneyLeft?: unknown;
    advanceInvoiceNumbers?: unknown;
    advances?: unknown;
    excess?: unknown;
    cashTakes?: unknown;
    issuedOn?: unknown;
  },
): string {
  if (code === "venue.time_zone_not_ready") return zoneAdmissionMessage(params?.reason, locale);
  if (code === "advance.taken_off_final_invoice") return takenOffMessage(locale, params);
  if (code === "invoice_correction.money_short")
    return moneyShortMessage(locale, params?.moneyLeft, params?.advanceInvoiceNumbers);
  if (
    code === "order.dining_fixed" &&
    typeof params?.dining === "string" &&
    Object.hasOwn(DINING_FIXED, params.dining)
  )
    return pickLocale(DINING_FIXED[params.dining]!, locale);
  if (code === "deferred_close.ineligible") {
    const reason = typeof params?.reason === "string" ? params.reason : "";
    if (Object.hasOwn(DEFERRED_INELIGIBLE, reason))
      return pickLocale(DEFERRED_INELIGIBLE[reason]!, locale).replace("{invoice}", () =>
        soldInvoice(params?.invoiceNumber, params?.issuedOn, locale),
      );
  }
  if (
    code === "sale.correction_not_admitted" &&
    typeof params?.reason === "string" &&
    Object.hasOwn(CORRECTION_NOT_ADMITTED, params.reason)
  )
    return pickLocale(CORRECTION_NOT_ADMITTED[params.reason]!, locale);
  const byReason =
    code === "sale.reissue_not_admitted"
      ? REISSUE_NOT_ADMITTED
      : code === "fiscal.credit_not_admitted"
        ? CREDIT_NOT_ADMITTED
        : undefined;
  if (
    byReason !== undefined &&
    typeof params?.reason === "string" &&
    Object.hasOwn(byReason, params.reason)
  )
    return pickLocale(byReason[params.reason]!, locale);
  if (
    code === "tab.free_item_with_dish" &&
    typeof params?.reason === "string" &&
    Object.hasOwn(FREE_ITEM_WITH_DISH, params.reason)
  )
    return pickLocale(FREE_ITEM_WITH_DISH[params.reason]!, locale);
  // Own-key check, not `?? GENERIC`: a code such as `constructor` would resolve an inherited
  // Object.prototype member under a bare lookup.
  const entry =
    params?.cashTakes === true && Object.hasOwn(CASH_TAKES, code)
      ? CASH_TAKES[code]!
      : Object.hasOwn(CODE_MESSAGES, code)
        ? CODE_MESSAGES[code]!
        : GENERIC;
  const message = pickLocale(entry, locale);
  if (code === "waiter_float.settle_at_original_drawer")
    return message.replace("{printer}", () =>
      typeof params?.printer === "string" ? ` (${params.printer})` : "",
    );
  if (code === "ticket.already_started" || code === "ticket.already_fired")
    return named(
      typeof params?.stationName === "string" ? params.stationName : "",
      pickLocale(NAMED_STATION_MESSAGES[code], locale),
      message,
    );
  if (
    code === "tender.refund_of_advance" ||
    code === "bill.refund_of_advance" ||
    code === "advance.correction_open"
  )
    return message.replace(
      "{invoiceNumber}",
      typeof params?.invoiceNumber === "string" ? ` ${params.invoiceNumber}` : "",
    );
  if (code === "bill.below_advances" && params?.reason === "seating") {
    const { advances, excess } = params;
    return typeof advances === "string" && typeof excess === "string"
      ? pickLocale(SEATED_BELOW_ADVANCES, locale)
          .replace("{advances}", () => formatMoney(advances, locale))
          .replace("{excess}", () => formatMoney(excess, locale))
      : pickLocale(SEATED_BELOW_ADVANCES_UNPRICED, locale);
  }
  if (code === "bill.below_advances")
    return typeof params?.advances === "string"
      ? message.replace("{advances}", () => formatMoney(params.advances as string, locale))
      : message.replace(" ({advances})", "");
  if (typeof code !== "string" || !code.startsWith("set_menu.")) return message;
  const setMenuName =
    typeof params?.setMenuName === "string"
      ? params.setMenuName
      : pickLocale({ en: "This set menu", es: "Este menú" }, locale);
  const dishName =
    typeof params?.dishName === "string"
      ? params.dishName
      : pickLocale({ en: "this dish", es: "este plato" }, locale);
  const dishNames = Array.isArray(params?.dishNames)
    ? params.dishNames.filter((name): name is string => typeof name === "string")
    : [];
  const listed =
    dishNames.length > 0
      ? listDishNames(dishNames, locale)
      : pickLocale({ en: "the dishes", es: "los platos" }, locale);
  return message.replace(/\{(setMenuName|dishName|dishNames)\}/g, (_, field: string) => {
    if (field === "setMenuName") return setMenuName;
    if (field === "dishName") return dishName;
    return listed;
  });
}

/** " (A/1, 15/10/2026)" for an invoice number and its `YYYY-MM-DD` issue day; "" unless both are
 * given. */
function soldInvoice(invoiceNumber: unknown, issuedOn: unknown, locale: string): string {
  if (typeof invoiceNumber !== "string" || typeof issuedOn !== "string") return "";
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(issuedOn);
  if (day === null) return "";
  const date = new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])));
  return ` (${invoiceNumber}, ${date})`;
}

function takenOffMessage(
  locale: string,
  params:
    | {
        invoiceNumber?: unknown;
        finalMoneyLeft?: unknown;
        finalNotFullyPaid?: unknown;
        reopenBill?: unknown;
      }
    | undefined,
): string {
  if (params?.reopenBill === true) return pickLocale(TAKEN_OFF_REOPEN_BILL, locale);
  const number = typeof params?.invoiceNumber === "string" ? params.invoiceNumber : undefined;
  const message = pickLocale(
    isZeroMoney(params?.finalMoneyLeft)
      ? TAKEN_OFF_NOTHING_LEFT
      : params?.finalNotFullyPaid === true
        ? TAKEN_OFF_NOT_FULLY_PAID
        : CODE_MESSAGES["advance.taken_off_final_invoice"]!,
    locale,
  );
  return message.replace(/\{(invoiceNumber|receipt|it)\}/g, (_, field: string) => {
    if (field === "invoiceNumber") return number === undefined ? "" : ` ${number}`;
    if (number !== undefined) return number;
    return field === "receipt"
      ? pickLocale({ en: "that receipt", es: "ese ticket" }, locale)
      : pickLocale({ en: "it", es: "él" }, locale);
  });
}

/** Whether `value` is a money amount of nothing; false for anything that is not an amount. */
function isZeroMoney(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    return isZeroDecimal(decimal(value));
  } catch {
    return false;
  }
}

function moneyShortMessage(
  locale: string,
  moneyLeft: unknown,
  advanceInvoiceNumbers: unknown,
): string {
  const message = pickLocale(CODE_MESSAGES["invoice_correction.money_short"]!, locale);
  const numbers = Array.isArray(advanceInvoiceNumbers)
    ? advanceInvoiceNumbers.filter((number): number is string => typeof number === "string")
    : [];
  if (numbers.length === 0) return message;
  const listed = new Intl.ListFormat(pickLocale({ en: "en-GB", es: "es-ES" }, locale)).format(
    numbers,
  );
  const count = numbers.length === 1 ? "one" : "many";
  if (isZeroMoney(moneyLeft))
    return pickLocale(MONEY_SHORT_NOTHING_LEFT[count], locale).replace("{numbers}", () => listed);
  const more = pickLocale(MONEY_SHORT_ADVANCES[count], locale);
  return `${message} ${more.replace("{numbers}", () => listed)}`;
}

function zoneAdmissionMessage(reason: unknown, locale: string): string {
  const key =
    reason === "missing" || reason === "invalid"
      ? "venue.time_zone_confirm"
      : reason === "restart_required"
        ? "venue.time_zone_restart"
        : "venue.time_zone_wait";
  return pickLocale({ en: en[key], es: es[key] }, locale);
}

const GIVE_BACK_CHAIN_UNSOUND = {
  receipt: CODE_MESSAGES["invoice_correction.chain_unsound"]!,
  fullInvoice: {
    en: "The box's receipt and invoice records need checking, so dishes, cancelled dishes or goodwill cannot be refunded or recorded now; the extra paid on top can be refunded. Money already refunded stays refunded.",
    es: "Hay que revisar los registros de tickets y facturas del servidor, así que ahora no se puede devolver ni registrar dinero de platos, de platos cancelados o por cortesía; lo pagado de más sí se puede devolver. El dinero ya devuelto queda devuelto.",
  },
};

/** {@link codeMessage} as Give money back words it, where other choices stay open; `fullInvoice`
 * in `params` names the invoice a full invoice. */
export function giveBackReasonMessage(
  code: string,
  locale: string = currentLocale(),
  params?: Record<string, unknown>,
): string {
  if (code !== "invoice_correction.chain_unsound") return codeMessage(code, locale, params);
  return pickLocale(
    GIVE_BACK_CHAIN_UNSOUND[params?.fullInvoice === true ? "fullInvoice" : "receipt"],
    locale,
  );
}

/** Why Money back under way cannot record the money given back, by the refusal's reason; each lets
 * Finish end it unrecorded. */
const GIVE_BACK_NEVER_RECORDED: Record<string, { en: string; es: string }> = {
  voided: {
    en: "This receipt was cancelled, so the refund cannot be recorded on it.",
    es: "Este ticket se anuló, así que el dinero devuelto no se puede registrar en él.",
  },
  not_simplified: {
    en: "The refund cannot be recorded on this invoice here.",
    es: "Aquí no se puede registrar en esta factura el dinero devuelto.",
  },
};

/** {@link GIVE_BACK_NEVER_RECORDED}'s words that name a receipt, for a full invoice. */
const FULL_INVOICE_NEVER_RECORDED: Record<string, { en: string; es: string }> = {
  voided: {
    en: "This full invoice was cancelled, so the refund cannot be recorded on it.",
    es: "Esta factura completa se anuló, así que el dinero devuelto no se puede registrar en ella.",
  },
};

/** Money back under way's words for a refusal by its code; only a full invoice's corrective needs
 * the registered address. */
const GIVE_BACK_NOT_RECORDED_BY_CODE: Record<string, { en: string; es: string }> = {
  "fiscal.taxpayer_domicile_missing": {
    en: "The business's registered address is missing, so the refund cannot be recorded on this full invoice yet. Add it on the dashboard, under Venue settings › Business. Then press Check again.",
    es: "Falta el domicilio fiscal del negocio, así que el dinero devuelto aún no se puede registrar en esta factura completa. Añádelo en el panel, en Ajustes del local › Negocio. Después pulsa Comprobar de nuevo.",
  },
};

/** Money back under way's words while the box's records need checking: a full invoice's money
 * back waits for them, a receipt's only its recording. */
const GIVE_BACK_RECORDS_NEED_CHECKING = {
  receipt: {
    en: "The box's receipt and invoice records need checking, so the refund cannot be recorded on this receipt yet. Money already refunded stays refunded. Try again once they have been checked.",
    es: "Hay que revisar los registros de tickets y facturas del servidor, así que aún no se puede registrar en este ticket el dinero devuelto. El dinero ya devuelto queda devuelto. Vuelve a intentarlo cuando se hayan revisado.",
  },
  fullInvoice: {
    en: "The box's receipt and invoice records need checking, so no more can be refunded on this full invoice and the refund cannot be recorded on it yet. Money already refunded stays refunded. Press Check again once they have been checked.",
    es: "Hay que revisar los registros de tickets y facturas del servidor, así que aún no se puede devolver más en esta factura completa ni registrar en ella el dinero devuelto. El dinero ya devuelto queda devuelto. Pulsa Comprobar de nuevo cuando se hayan revisado.",
  },
};

/** Any other refusal of recording: Finish is not offered while it holds. */
const GIVE_BACK_NOT_RECORDED_NOW = {
  receipt: {
    en: "The refund cannot be recorded on this receipt now, so Finish is not offered. Press Check again to see whether that has changed.",
    es: "El dinero devuelto no se puede registrar ahora en este ticket, así que no se ofrece Terminar. Pulsa Comprobar de nuevo para ver si ha cambiado.",
  },
  fullInvoice: {
    en: "The refund cannot be recorded on this full invoice now, so Finish is not offered. Press Check again to see whether that has changed.",
    es: "El dinero devuelto no se puede registrar ahora en esta factura completa, así que no se ofrece Terminar. Pulsa Comprobar de nuevo para ver si ha cambiado.",
  },
};

/** Why Money back under way cannot record the money given back on the invoice (its `fileNow`
 * refusal), never naming a correction; `fullInvoice` in `params` names it a full invoice. */
export function giveBackFilingMessage(
  code: string,
  locale: string = currentLocale(),
  params?: Record<string, unknown>,
): string {
  const reason = params?.reason;
  const full = params?.fullInvoice === true;
  if (code === "sale.correction_not_admitted" && typeof reason === "string") {
    if (full && Object.hasOwn(FULL_INVOICE_NEVER_RECORDED, reason))
      return pickLocale(FULL_INVOICE_NEVER_RECORDED[reason]!, locale);
    if (Object.hasOwn(GIVE_BACK_NEVER_RECORDED, reason))
      return pickLocale(GIVE_BACK_NEVER_RECORDED[reason]!, locale);
  }
  if (code === "invoice_correction.chain_unsound")
    return pickLocale(GIVE_BACK_RECORDS_NEED_CHECKING[full ? "fullInvoice" : "receipt"], locale);
  if (Object.hasOwn(GIVE_BACK_NOT_RECORDED_BY_CODE, code))
    return pickLocale(GIVE_BACK_NOT_RECORDED_BY_CODE[code]!, locale);
  return pickLocale(GIVE_BACK_NOT_RECORDED_NOW[full ? "fullInvoice" : "receipt"], locale);
}

/** Every table in this file, for guards that read the till's wording. */
export const CODE_TABLES: Readonly<Record<string, unknown>> = {
  CODE_MESSAGES,
  CASH_TAKES,
  DEFERRED_INELIGIBLE,
  CORRECTION_NOT_ADMITTED,
  CREDIT_NOT_ADMITTED,
  REISSUE_NOT_ADMITTED,
  FREE_ITEM_WITH_DISH,
  FREE_ITEM_AT_FINISH,
  TAKEN_OFF_NOTHING_LEFT,
  TAKEN_OFF_NOT_FULLY_PAID,
  TAKEN_OFF_REOPEN_BILL,
  MONEY_SHORT_NOTHING_LEFT,
  MONEY_SHORT_ADVANCES,
  DINING_FIXED,
  SEATED_BELOW_ADVANCES,
  SEATED_BELOW_ADVANCES_UNPRICED,
  NAMED_STATION_MESSAGES,
  GIVE_BACK_CHAIN_UNSOUND,
  GIVE_BACK_NEVER_RECORDED,
  FULL_INVOICE_NEVER_RECORDED,
  GIVE_BACK_NOT_RECORDED_BY_CODE,
  GIVE_BACK_RECORDS_NEED_CHECKING,
  GIVE_BACK_NOT_RECORDED_NOW,
};
