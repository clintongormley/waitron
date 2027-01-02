import { bookingWords } from "./guest-booking.js";
import { matchLanguage } from "../language-match.js";
import { nutritionLanguages, nutritionWords } from "./nutrition-names.js";

// Columns are the complete EN, ES, CA and GL bundles; content names resolve separately.
const wording = `${bookingWords.trim()}
declarationKey|Allergen and diet key|Leyenda de alérgenos y dietas|Llegenda d’al·lèrgens i dietes|Lenda de alérxenos e dietas
modifier.rule_one|Choose one|Elige uno|Tria’n un|Escolle unha opción
modifier.rule_optional|Optional|Opcional|Opcional|Opcional
modifier.rule_up_to|Choose up to {n}|Elige hasta {n}|Tria’n fins a {n}|Escolle ata {n}
modifier.rule_up_to_one|Choose up to one|Elige hasta uno|Tria’n un com a màxim|Escolle unha como máximo
modifier.rule_exactly|Choose {n}|Elige {n}|Tria’n {n}|Escolle {n}
modifier.rule_at_least|Choose at least {n}|Elige al menos {n}|Tria’n almenys {n}|Escolle polo menos {n}
modifier.rule_between|Choose {min} to {max}|Elige de {min} a {max}|Tria’n de {min} a {max}|Escolle entre {min} e {max}
menuChanged|The menu has changed|La carta ha cambiado|La carta ha canviat|A carta cambiou
bookedSoon|Reserved for {time}|Reservada para las {time}|Reservada per a les {time}|Reservada para as {time}
table.to_clear|This table is waiting to be cleared|Esta mesa está pendiente de recoger|Aquesta taula està pendent de recollir|Esta mesa está pendente de recoller
table.area_closed|This area is closed|Esta zona está cerrada|Aquesta zona està tancada|Esta zona está pechada
change|Change|Cambiar|Canvia|Cambiar
changeSplit|Change split|Cambiar la división|Canvia la divisió|Cambiar a división
changeTip|Change tip|Cambiar la propina|Canvia la propina|Cambiar a propina
changeDish|Change {dish}|Cambiar {dish}|Canvia {dish}|Cambiar {dish}
save|Save|Guardar|Desa|Gardar
close|Close|Cerrar|Tanca|Pechar
removeDishAtZero|Remove dish|Quitar plato|Treu el plat|Quitar prato
bringWith|When to bring it|Cuándo traerlo|Quan portar-ho|Cando traelo
course.sent|That course is no longer waiting.|Ese pase ya no está en espera.|Aquest torn de plats ja no està en espera.|Esa quenda de pratos xa non está en espera.
dish.changed|This dish has changed.|Este plato ha cambiado.|Aquest plat ha canviat.|Este prato cambiou.
dish.choice|That choice is no longer available.|Esa opción ya no está disponible.|Aquesta opció ja no està disponible.|Esa opción xa non está dispoñible.
bill.closed|This bill can no longer be changed.|Esta cuenta ya no se puede cambiar.|Aquest compte ja no es pot canviar.|Esta conta xa non se pode cambiar.
bill.covered|This change would take the bill below what has been paid.|Con este cambio, la cuenta quedaría por debajo de lo ya pagado.|Amb aquest canvi, el compte quedaria per sota del que ja s'ha pagat.|Con este cambio, a conta quedaría por debaixo do xa pagado.
cancelDish|Cancel dish|Cancelar plato|Cancel·la el plat|Cancelar prato
order.changed|The order has changed.|El pedido ha cambiado.|La comanda ha canviat.|O pedido cambiou.
dish.started|This dish can no longer be changed.|Ya no se puede cambiar este plato.|Aquest plat ja no es pot canviar.|Xa non se pode cambiar este prato.
dish.gone|This dish is no longer on the bill.|Este plato ya no está en la cuenta.|Aquest plat ja no és al compte.|Este prato xa non está na conta.
dish.paid|This dish has already been paid for.|Este plato ya está pagado.|Aquest plat ja està pagat.|Este prato xa está pagado.
ourOrder|Our order|Nuestro pedido|La nostra comanda|O noso pedido
afterCourse|After {course}|Después de {course}|Després de {course}|Despois de {course}
discount|Discount|Descuento|Descompte|Desconto
emptyBill|Nothing ordered yet|Aún no se ha pedido nada|Encara no s’ha demanat res|Aínda non se pediu nada
inSet|In {set}|En {set}|Dins de {set}|En {set}
cancelledFree|Cancelled|Cancelado|Cancel·lat|Cancelado
toReturn|To be returned|Por devolver|Per tornar|Por devolver
cancelled|Cancelled, charged|Cancelado, se cobra|Cancel·lat, es cobra|Cancelado, cóbrase
cancelledCount|{n} cancelled, charged|Cancelaciones con cargo: {n}|Cancel·lacions amb càrrec: {n}|Cancelacións con cargo: {n}
dish.held|Later|Más tarde|Més tard|Máis tarde
dish.not_started|Not started|Sin empezar|Sense començar|Sen comezar
dish.sent|Sent|Enviado|Enviat|Enviado
dish.preparing|Being prepared|En preparación|En preparació|En preparación
dish.ready|Ready|Listo|A punt|Listo
dish.served|Served|Servido|Servit|Servido
waiter|Call waiter|Llamar al camarero|Crida el cambrer|Chamar o camareiro
calling|Calling a waiter|Llamando a un camarero|S’està cridant un cambrer|Chamando un camareiro
coming|A waiter is on the way|Un camarero va de camino|Un cambrer ve de camí|Un camareiro vai de camiño
pay.payment.not_offered|Phone payment is unavailable.|El pago por móvil no está disponible.|El pagament amb el mòbil no està disponible.|O pagamento co móbil non está dispoñible.
pay.payment.in_progress|Another payment is in progress.|Hay otro pago en curso.|Hi ha un altre pagament en curs.|Hai outro pagamento en curso.
pay.payment.dishes_taken|You can no longer pay for a dish you chose.|Ya no puedes pagar un plato que has elegido.|Ja no pots pagar un plat que has triat.|Xa non podes pagar un prato que escolliches.
pay.payment.amount_changed|The amount due has changed.|El importe pendiente ha cambiado.|L’import pendent ha canviat.|O importe pendente cambiou.
pay.clock.unconfirmed|The restaurant’s clock hasn’t been confirmed.|No se ha confirmado la hora del reloj del restaurante.|No s’ha confirmat l’hora del rellotge del restaurant.|Non se confirmou a hora do reloxo do restaurante.
pay.clock.unusable|The restaurant’s clock is wrong.|El reloj del restaurante marca una hora incorrecta.|El rellotge del restaurant marca una hora incorrecta.|O reloxo do restaurante marca unha hora incorrecta.
pay.adjustment.no_longer_applies|A discount on this bill no longer applies.|Un descuento de esta cuenta ya no se aplica.|Un descompte d’aquest compte ja no s’aplica.|Un desconto desta conta xa non se aplica.
pay.advance.correction_open|A payment on this bill is being corrected.|Se está corrigiendo un pago de esta cuenta.|S’està corregint un pagament d’aquest compte.|Estase corrixindo un pagamento desta conta.
pay.sale.total_exceeds_simplified_limit|This bill exceeds the limit for a simplified invoice.|Esta cuenta supera el límite para una factura simplificada.|Aquest compte supera el límit per a una factura simplificada.|Esta conta supera o límite para unha factura simplificada.
pay.bill.closed|This bill is closed.|Esta cuenta está cerrada.|Aquest compte està tancat.|Esta conta está pechada.
pay.bill.refund_in_progress|A refund is in progress.|Hay un reembolso en curso.|Hi ha un reemborsament en curs.|Hai un reembolso en curso.
pay.invoice_delivery.email_unavailable|We can’t email the receipt.|No podemos enviar el recibo por correo electrónico.|No podem enviar el rebut per correu electrònic.|Non podemos enviar o recibo por correo electrónico.
pay.visit.ended|This visit has ended.|Esta visita ha terminado.|Aquesta visita ha acabat.|Esta visita rematou.
pay.pass.invalid|This link is no longer valid.|Este enlace ya no es válido.|Aquest enllaç ja no és vàlid.|Esta ligazón xa non é válida.
pay.submission.id_reused|This payment request has already been used.|Esta solicitud de pago ya se ha utilizado.|Aquesta sol·licitud de pagament ja s’ha utilitzat.|Esta solicitude de pagamento xa se utilizou.
pay.copied_bill.unanswered|The bill could not be confirmed.|No se ha podido confirmar la cuenta.|No s’ha pogut confirmar el compte.|Non se puido confirmar a conta.
pay|Pay|Pagar|Paga|Pagar
addTip|Leave a tip?|¿Quieres dejar propina?|Vols deixar propina?|Queres deixar propina?
noTip|No|No|No|Non
otherTip|Other|Otra|Una altra|Outra
tip|Tip|Propina|Propina|Propina
whatIOrdered|What I ordered|Lo que he pedido|El que he demanat|O que pedín
chooseDishes|Choose dishes|Elegir platos|Tria plats|Escoller pratos
continue|Continue|Continuar|Continua|Continuar
splitEqually|Split equally|Dividir a partes iguales|Divideix a parts iguals|Divide en partes iguais
howManyPeople|How many people?|¿Cuántas personas?|Quantes persones?|Cantas persoas?
tableTip|Tip for the whole table?|¿Propina para toda la mesa?|Propina per a tota la taula?|Propina para toda a mesa?
eachShare|Each share|Cada parte|Cada part|Cada parte
tipEach|Tip each|Propina por persona|Propina per persona|Propina por persoa
eachPays|Each pays|Cada persona paga|Cada persona paga|Cada persoa paga
leftToPay|{n} left to pay|Faltan {n} por pagar|Falten {n} per pagar|Faltan {n} por pagar
leftToPay.one|1 left to pay|Falta 1 por pagar|Falta 1 per pagar|Falta 1 por pagar
howManyPaying|How many are you paying for?|¿Por cuántas personas pagas?|Per quantes persones pagues?|Por cantas persoas pagas?
yourShare|Your share|Tu parte|La teva part|A túa parte
yourShares|Your shares|Tus partes|Les teves parts|As túas partes
tipIncluded|Tip included|Propina incluida|Propina inclosa|Propina incluída
includingTip|including a {price} tip|incluye {price} de propina|inclou {price} de propina|inclúe {price} de propina
peopleLeft|People left to pay|Personas que faltan por pagar|Persones que falten per pagar|Persoas que faltan por pagar
pay.split.none|The bill is no longer split.|La cuenta ya no está dividida.|El compte ja no està dividit.|A conta xa non está dividida.
pay.split.too_many|Only {n} people are left to pay.|Solo faltan por pagar {n} personas.|Només falten per pagar {n} persones.|Só faltan por pagar {n} persoas.
pay.split.too_many.one|Only 1 person is left to pay.|Solo falta por pagar 1 persona.|Només falta per pagar 1 persona.|Só falta por pagar 1 persoa.
anotherAmount|Another amount|Otro importe|Un altre import|Outro importe
amount|Amount|Importe|Import|Importe
remaining|Still to pay|Queda por pagar|Pendent de pagar|Por pagar
receipt|Your receipt|Tu recibo|El teu rebut|O teu recibo
afterPayment|Still to pay after this|Quedará por pagar|Pendent després d’aquest pagament|Por pagar despois deste pagamento
toPay|{price} to pay|{price} por pagar|{price} per pagar|{price} por pagar
backToPay|Back to Pay|Volver a Pagar|Torna a Paga|Volver a Pagar
paidAmount|Paid {price}|Pagado {price}|Pagat {price}|Pagado {price}
receiptSent|Your receipt is on its way to {email}|Tu recibo va de camino a {email}|El teu rebut va de camí a {email}|O teu recibo vai de camiño a {email}
remainingAt|Still to pay at {table}|Queda por pagar en {table}|Pendent de pagar a {table}|Por pagar en {table}
backToOrder|Back to our order|Volver a nuestro pedido|Torna a la nostra comanda|Volver ao noso pedido
none|No receipt|Sin recibo|Sense rebut|Sen recibo
byEmail|By email|Por correo|Per correu|Por correo
pay.payment.receipt_needed|The last payment needs a receipt.|El último pago requiere un recibo.|L’últim pagament requereix un rebut.|O último pagamento require un recibo.
pay.bill.tip_not_allowed|Tips aren’t available.|No se admiten propinas.|No s’admeten propines.|Non se admiten propinas.
everything|Everything|Todo|Tot|Todo
cardDeclined|The payment didn't go through|El pago no se ha completado|El pagament no s’ha completat|Non se completou o pagamento
amountRequired|Amount is required.|Falta el importe.|Falta l’import.|Falta o importe.
invalidAmount|Invalid amount.|Importe no válido.|Import no vàlid.|Importe non válido.
aboveBalance|That is more than is still to pay.|Es más de lo que queda por pagar.|És més del que queda per pagar.|É máis do que queda por pagar.
emailRequired|Email is required.|Falta el correo electrónico.|Falta el correu electrònic.|Falta o correo electrónico.
invalidEmail|Invalid email address.|Correo electrónico no válido.|Correu electrònic no vàlid.|Correo electrónico non válido.
receiptEmail|Email, for your receipt|Correo electrónico para el recibo|Correu electrònic per al rebut|Correo electrónico para o recibo
askBill|Ask for the bill|Pedir la cuenta|Demana el compte|Pedir a conta
billPrinted|The bill has been printed.|Se ha impreso la cuenta.|S’ha imprès el compte.|Imprimiuse a conta.
requestedBill|Bill requested|Cuenta pedida|Compte demanat|Conta pedida
seatingRefused|Order not sent: this table already has a bill.|Pedido no enviado: esta mesa ya tiene una cuenta.|Comanda no enviada: aquesta taula ja té un compte.|Pedido non enviado: esta mesa xa ten unha conta.
ownBill|Start my own bill|Abrir mi propia cuenta|Obre el meu propi compte|Abrir a miña propia conta
billGuest|Your name|Tu nombre|El teu nom|O teu nome
billStays|Dishes already ordered stay where they are.|Los platos ya pedidos se quedan donde están.|Els plats ja demanats es queden on són.|Os pratos xa pedidos quedan onde están.
startBill|Start bill|Abrir cuenta|Obre el compte|Abrir conta
whichBill|Which bill is yours?|¿Cuál es tu cuenta?|Quin és el teu compte?|Cal é a túa conta?
shareCode|Share QR code|Compartir QR|Comparteix el QR|Compartir QR
sendLink|Send link|Enviar enlace|Envia l’enllaç|Enviar ligazón
copyLink|Copy link|Copiar enlace|Copia l’enllaç|Copiar ligazón
copied|Copied|Copiado|Copiat|Copiado
copyFailed|Could not copy.|No se ha podido copiar.|No s’ha pogut copiar l’enllaç.|Non se puido copiar.
billCode|QR code for {bill}|Código QR de {bill}|Codi QR de {bill}|Código QR de {bill}
billNumber|Bill {n}|Cuenta {n}|Compte {n}|Conta {n}
orderAgain|Order again|Repetir pedido|Repeteix la comanda|Repetir pedido
dishesMissing|Some dishes are no longer available.|Algunos platos ya no están disponibles.|Alguns plats ja no estan disponibles.|Algúns pratos xa non están dispoñibles.
collectionName|Name|Nombre|Nom|Nome
receiptUnavailable|Receipt email is unavailable.|No se puede enviar el recibo por correo electrónico.|No es pot enviar el rebut per correu electrònic.|Non se pode enviar o recibo por correo electrónico.
nameRequired|Name is required.|Falta el nombre.|Falta el nom.|Falta o nome.
tryAgain|Try again|Reintentar|Torna-ho a provar|Tentar de novo
orderExpired|Order expired|Pedido caducado|Comanda caducada|Pedido caducado
cancelOrder|Cancel order|Cancelar pedido|Cancel·la la comanda|Cancelar pedido
keepOrder|Keep order|Mantener pedido|Mantén la comanda|Manter pedido
confirmCancel|Yes, cancel order|Sí, cancelar pedido|Sí, cancel·la la comanda|Si, cancelar pedido
changeQuestion|Change this order?|¿Cambiar este pedido?|Vols canviar aquesta comanda?|Cambiar este pedido?
changeTerms|We cancel this order and refund {price} to your card. You then change the dishes and pay again.|Cancelamos este pedido y devolvemos {price} a tu tarjeta. Luego cambias los platos y vuelves a pagar.|Cancel·lem aquesta comanda i retornem {price} a la teva targeta. Després canvies els plats i tornes a pagar.|Cancelamos este pedido e devolvemos {price} á túa tarxeta. Despois cambias os pratos e volves pagar.
confirmChange|Yes, change order|Sí, cambiar pedido|Sí, canvia la comanda|Si, cambiar pedido
cannotChange|This order can no longer be changed.|Ya no se puede cambiar este pedido.|Ja no es pot canviar aquesta comanda.|Xa non se pode cambiar este pedido.
changeFailed|The order could not be changed.|No se ha podido cambiar el pedido.|No s’ha pogut canviar la comanda.|Non se puido cambiar o pedido.
notOrdered|Nothing is ordered until you pay.|No hay ningún pedido hasta que pagues.|No hi ha cap comanda fins que paguis.|Non hai ningún pedido ata que pagues.
cancelQuestion|Cancel this order?|¿Cancelar este pedido?|Vols cancel·lar aquesta comanda?|Cancelar este pedido?
cancelFailed|The order could not be cancelled.|No se ha podido cancelar el pedido.|No s’ha pogut cancel·lar la comanda.|Non se puido cancelar o pedido.
cannotCancel|This order can no longer be cancelled.|Ya no se puede cancelar este pedido.|Ja no es pot cancel·lar aquesta comanda.|Xa non se pode cancelar este pedido.
restaurantReturned|{price} returned by the restaurant|El restaurante te ha devuelto {price}|El restaurant t’ha retornat {price}|O restaurante devolveuche {price}
cardReturn|{price} refunded to your card|Se han devuelto {price} a tu tarjeta|S’han retornat {price} a la teva targeta|Devolvéronse {price} á túa tarxeta
callRestaurant|Call {phone}|Llamar al {phone}|Truca al {phone}|Chamar ao {phone}
restaurantReturnRest|The restaurant will return the rest of your money.|El restaurante te devolverá el resto del dinero.|El restaurant et tornarà la resta dels diners.|O restaurante devolverache o resto dos cartos.
restaurantReturn|The restaurant will return your money.|El restaurante te devolverá el dinero.|El restaurant et tornarà els diners.|O restaurante devolverache os cartos.
orderCancelled|Order cancelled|Pedido cancelado|Comanda cancel·lada|Pedido cancelado
statusUnavailable|Order status unavailable|Estado del pedido no disponible|Estat de la comanda no disponible|Estado do pedido non dispoñible
paymentUnconfirmed|Payment unconfirmed|Pago sin confirmar|Pagament sense confirmar|Pagamento sen confirmar
paymentReceived|Payment received|Pago recibido|Pagament rebut|Pagamento recibido
paymentStopped|Payment cancelled|Pago cancelado|Pagament cancel·lat|Pagamento cancelado
paymentRefunded|Payment refunded|Pago reembolsado|Pagament reemborsat|Pagamento reembolsado
waitingForPayment|Waiting for payment|Esperando el pago|Esperant el pagament|Agardando polo pagamento
readyAt|Ready at {time}|Listo a las {time}|A punt a les {time}|Listo ás {time}
yourNumber|Your number|Tu número|El teu número|O teu número
received|Received|Recibido|Rebuda|Recibido
preparing|Preparing|En preparación|En preparació|En preparación
orderReady|Your order is ready|Tu pedido está listo|La teva comanda està a punt|O teu pedido está listo
orderCollected|Your order has been collected|Tu pedido se ha recogido|La teva comanda s’ha recollit|O teu pedido foi recollido
ready|Ready|Listo|A punt|Listo
map|Map|Mapa|Mapa|Mapa
payTotal|Pay {price}|Pagar {price}|Paga {price}|Pagar {price}
chooseTime|Choose a time|Elige una hora|Tria una hora|Escolle unha hora
collectNow|Now|Ahora|Ara|Agora
readyAbout|ready about {time}|listo sobre las {time}|a punt cap a les {time}|listo sobre as {time}
menus|Menus|Cartas|Cartes|Cartas
orderFrom|Order from|Pide en|Demana a|Pide en
orderAtDepartment|Order from {name}|Pedido en {name}|Comanda a {name}|Pedido en {name}
orderFromDepartment|Order from {name}|Pide en {name}|Demana a {name}|Pide en {name}
orderForCollection|Order for collection|Pedidos para recoger|Comandes per recollir|Pedidos para recoller
orderToCollect|Order to collect|Pedir para recoger|Demanar per recollir|Pedir para recoller
collectFrom|Collect from {name}|Recoger en {name}|Recollir a {name}|Recoller en {name}
collect|Collect|Recoger|Recollir|Recoller
whenCollect|When will you collect?|¿Cuándo lo recoges?|Quan ho recolliràs?|Cando o recolles?
collectionToday|Open today at {time}|Abren hoy a las {time}|Obren avui a les {time}|Abren hoxe ás {time}
collectionTomorrow|Open tomorrow at {time}|Abren mañana a las {time}|Obren demà a les {time}|Abren mañá ás {time}
collectionOpens|Open {day} at {time}|Abren el {day} a las {time}|Obren el {day} a les {time}|Abren o {day} ás {time}
anotherTime|Choose another time|Elige otra hora|Tria una altra hora|Escolle outra hora
timeFull|{time} is now full|Ya no queda hueco para las {time}|Ja no queda lloc per a les {time}|Xa non queda oco para as {time}
collectionTimeUnavailable|That collection time is no longer available.|Esa hora de recogida ya no está disponible.|Aquesta hora de recollida ja no està disponible.|Esa hora de recollida xa non está dispoñible.
orderNotSent|Order not sent.|Pedido no enviado.|Comanda no enviada.|Pedido non enviado.
orderRejected|Order not accepted.|Pedido no aceptado.|Comanda no acceptada.|Pedido non aceptado.
ordersPaused|No online orders right now|Ahora no se aceptan pedidos en línea|Ara no s’accepten comandes en línia|Agora non se aceptan pedidos en liña
collectionBack|Back at {time}|De nuevo a las {time}|De nou a les {time}|De novo ás {time}
collectionBackTomorrow|Back tomorrow at {time}|De nuevo mañana a las {time}|De nou demà a les {time}|De novo mañá ás {time}
collectionBackOn|Back {day} at {time}|De nuevo el {day} a las {time}|De nou el {day} a les {time}|De novo o {day} ás {time}
bill.limit_reached|This order can't be added: the bill has reached its limit.|No se puede añadir este pedido porque la cuenta ha alcanzado su límite.|No es pot afegir aquesta comanda perquè el compte ha arribat al límit.|Non se pode engadir este pedido porque a conta chegou ao límite.
bill.presented|This bill is ready for payment, so it cannot be changed.|Esta cuenta ya está lista para cobrar, así que no se puede cambiar.|El compte està a punt per cobrar i ja no es pot canviar.|Esta conta xa está lista para cobrar e non se pode cambiar.
bill.payment_in_progress|A card payment is in progress on this bill.|Hay un pago con tarjeta en curso en esta cuenta.|Hi ha un pagament amb targeta en curs en aquest compte.|Hai un pagamento con tarxeta en curso nesta conta.
bill.refund_in_progress|A refund is in progress on this bill.|Hay un reembolso en curso en esta cuenta.|Hi ha un reemborsament en curs en aquest compte.|Hai un reembolso en curso nesta conta.
ordersClosed|Online orders are closed|Los pedidos en línea están cerrados|Les comandes en línia estan tancades|Os pedidos en liña están pechados
soldOut|Sold out|Agotado|Esgotat|Esgotado
weight|Weight|Peso|Pes|Peso
dishAmount|Amount|Cantidad|Quantitat|Cantidade
enterWeight|Enter the weight|Introduce el peso|Introdueix el pes|Introduce o peso
enterAmount|Enter the amount|Introduce la cantidad|Introdueix la quantitat|Introduce a cantidade
maximumWeight|Maximum weight is {amount}|El peso máximo es de {amount}|El pes màxim és de {amount}|O peso máximo é de {amount}
wholeDishAmount|The amount must be a whole number over 0.|La cantidad debe ser un número entero mayor que 0.|La quantitat ha de ser un nombre enter superior a 0.|A cantidade debe ser un número enteiro maior que 0.
invalidDishAmount|The amount must be over 0 and fit this dish’s unit.|La cantidad debe ser mayor que 0 y ajustarse a la unidad de este plato.|La quantitat ha de ser superior a 0 i ajustar-se a la unitat del plat.|A cantidade debe ser maior que 0 e axustarse á unidade do prato.
measuredUnavailable|Not available online|No disponible en línea|No disponible en línia|Non dispoñible en liña
maximumDish|Maximum {count}|Máximo {count}|Màxim {count}|Máximo {count}
chooseDish|Choose {dish}|Elige {dish}|Tria {dish}|Escolle {dish}
add|Add|Añadir|Afegeix|Engadir
addDish|Add {dish}|Añadir {dish}|Afegeix {dish}|Engadir {dish}
beingPaid|Being paid|En proceso de pago|En procés de pagament|En proceso de pagamento
youOrderedThis|You ordered this|Lo has pedido tú|Ho has demanat tu|Pedíchelo ti
payingFor|Paying for|Pagas|Pagues|Pagas
portionCount|{count} of {total}|{count} de {total}|{count} de {total}|{count} de {total}
increaseDish|Increase {dish}|Aumentar {dish}|Augmenta {dish}|Aumentar {dish}
decreaseDish|Decrease {dish}|Reducir {dish}|Redueix {dish}|Reducir {dish}
collectionReady|Your order {number} is ready|Tu pedido {number} está listo|La teva comanda {number} està a punt|O teu pedido {number} está listo
viewOrder|View order|Ver pedido|Veure comanda|Ver pedido
yourOrder|Your order|Tu pedido|La teva comanda|O teu pedido
beforeSend|Before we send it|Antes de enviarlo|Abans d’enviar-la|Antes de envialo
partyGuests|Guests|Comensales|Comensals|Comensais
allergicTo|Allergic to|Alergia a|Al·lèrgia a|Alerxia a
partyCount|How many are you?|¿Cuántos sois?|Quants sou?|Cantos sodes?
anyAllergies|Any allergies?|¿Alguna alergia?|Alguna al·lèrgia?|Algunha alerxia?
partyNo|No|No|No|Non
partyYes|Yes|Sí|Sí|Si
orderAcceptedPay|Order accepted. Pay to send it to the kitchen.|Pedido aceptado. Paga para enviarlo a cocina.|Comanda acceptada. Paga per enviar-la a la cuina.|Pedido aceptado. Paga para envialo á cociña.
orderWaitingPay|Waiting for a waiter to accept your order. Then you pay.|Esperando a que un camarero acepte tu pedido. Después, pagas.|Esperant que un cambrer accepti la teva comanda. Després, pagues.|Agardando a que un camareiro acepte o teu pedido. Despois, pagas.
orderWaiting|Waiting for a waiter to accept your order|Esperando a que un camarero acepte tu pedido|Esperant que un cambrer accepti la teva comanda|Agardando a que un camareiro acepte o teu pedido
changeOrder|Change order|Cambiar pedido|Canvia la comanda|Cambiar pedido
table.waiting|Another order at this table is waiting for a waiter to accept it.|Otro pedido de esta mesa está esperando a que un camarero lo acepte.|Una altra comanda d’aquesta taula està esperant que un cambrer l’accepti.|Outro pedido desta mesa está agardando a que un camareiro o acepte.
table.guests_needed|Order not sent: the number of guests is missing.|Pedido no enviado: falta el número de comensales.|Comanda no enviada: falta el nombre de comensals.|Pedido non enviado: falta o número de comensais.
table.declined|Order declined: phone ordering is closed for this table.|Pedido rechazado: ya no se puede pedir desde el móvil en esta mesa.|Comanda rebutjada: ja no es pot demanar des del mòbil en aquesta taula.|Pedido rexeitado: xa non se pode pedir desde o móbil nesta mesa.
sendOrder|Send order|Enviar pedido|Envia la comanda|Enviar pedido
unsentTitle|Order not sent|Pedido no enviado|Comanda no enviada|Pedido non enviado
unavailableOne|No longer available|Ya no está disponible|Ja no està disponible|Xa non está dispoñible
unavailableMany|No longer available|Ya no están disponibles|Ja no estan disponibles|Xa non están dispoñibles
restaurantWillReturn|The restaurant will return {price}.|El restaurante te devolverá {price}.|El restaurant et tornarà {price}.|O restaurante devolverache {price}.
sentKitchen|Sent to the kitchen|Enviado a cocina|Enviat a la cuina|Enviado á cociña
sendKitchen|Send to the kitchen|Enviar a cocina|Envia a la cuina|Enviar á cociña
checkOrder|Check order|Comprobar pedido|Comprova la comanda|Comprobar pedido
orderChecked|Order checked|Pedido comprobado|Comanda comprovada|Pedido comprobado
priceChanged|The total has changed to {price}.|El total ha cambiado a {price}.|El total ha canviat a {price}.|O total cambiou a {price}.
choiceChanged|A dish in your order is no longer available.|Un plato de tu pedido ya no está disponible.|Un plat de la teva comanda ja no està disponible.|Un prato do teu pedido xa non está dispoñible.
checkFailed|Request unsuccessful, please try again.|No se pudo completar la solicitud. Inténtalo de nuevo.|No s’ha pogut completar la sol·licitud. Torna-ho a provar.|Non se puido completar a solicitude. Téntao de novo.
orderTotal|Total|Total|Total|Total
waitingOrderTotal|This order|Este pedido|Aquesta comanda|Este pedido
languages|Languages|Idiomas|Idiomes|Idiomas
searchDishes|Search dishes|Buscar platos|Cerca plats|Buscar pratos
clearSearch|Clear search|Borrar búsqueda|Esborra la cerca|Borrar a busca
noDishes|No dishes match your search.|Ningún plato coincide con tu búsqueda.|Cap plat coincideix amb la teva cerca.|Ningún prato coincide coa túa busca.
menuSections|Menu sections|Secciones de la carta|Seccions de la carta|Seccións da carta
unavailable|Menu unavailable|Carta no disponible|Carta no disponible|Carta non dispoñible
keyLanguage|Key in English|Leyenda en español|Llegenda en català|Lenda en galego
key|Allergen key|Leyenda de alérgenos|Llegenda d’al·lèrgens|Lenda de alérxenos
continued|continued|continuación|continuació|continuación
diet|Dietary declarations|Declaraciones dietéticas|Declaracions dietètiques|Declaracións dietéticas
backToMenu|Back to menu|Volver a la carta|Torna a la carta|Volver á carta
menu|Menu|Carta|Carta|Carta
allergens|Allergens|Alérgenos|Al·lèrgens|Alérxenos
filters|Allergies and diets|Alergias y dietas|Al·lèrgies i dietes|Alerxias e dietas
excludeAllergens|Exclude allergens|Excluir alérgenos|Exclou al·lèrgens|Excluír alérxenos
chooseDiet|Diet|Dieta|Dieta|Dieta
anyDiet|Any diet|Cualquier dieta|Qualsevol dieta|Calquera dieta
clearFilters|Clear filters|Quitar filtros|Treure els filtres|Quitar os filtros
closeFilters|Close|Cerrar|Tanca|Pechar
noFilteredDishes|No dishes match these filters.|Ningún plato coincide con estos filtros.|Cap plat coincideix amb aquests filtres.|Ningún prato coincide con estes filtros.
noDishesSearchAndFilters|No dishes match your search and filters.|Ningún plato coincide con tu búsqueda y tus filtros.|Cap plat coincideix amb la teva cerca i els teus filtres.|Ningún prato coincide coa túa busca e os teus filtros.
askAboutAllergens|Icons show declared allergens. No icon does not mean allergen-free. Tell staff about allergies.|Los iconos muestran los alérgenos declarados. La ausencia de iconos no significa que no haya alérgenos. Informa al personal de tus alergias.|Les icones mostren els al·lèrgens declarats. L’absència d’icones no vol dir que no hi hagi al·lèrgens. Informa el personal de les teves al·lèrgies.|As iconas mostran os alérxenos declarados. A ausencia de iconas non significa que non haxa alérxenos. Informa o persoal das túas alerxias.
askAboutSetMenu|Ask staff about the choices in this set menu.|Pregunta al personal por las opciones de este menú.|Pregunta al personal per les opcions d’aquest menú.|Pregunta ao persoal polas opcións deste menú.
checkChoices|Check the choices for allergens.|Consulta los alérgenos de las opciones.|Consulta els al·lèrgens de les opcions.|Consulta os alérxenos das opcións.
remove|Remove|Quitar|Treu|Quitar
removeDish|Remove {dish}|Quitar {dish}|Treu {dish}|Quitar {dish}
selectedAllergen|Contains a selected allergen|Contiene un alérgeno seleccionado|Conté un al·lergen seleccionat|Contén un alérxeno seleccionado
unreviewedAllergens|Allergens not reviewed|Alérgenos sin revisar|Al·lèrgens sense revisar|Alérxenos sen revisar
variants|Variants|Variantes|Variants|Variantes
perPerson|{price} per person|{price} por persona|{price} per persona|{price} por persoa
reportContent|Report illegal content|Denunciar contenido ilegal|Denuncia contingut il·legal|Denunciar contido ilegal
`
  .trim()
  .split("\n")
  .map((row) => row.split("|"));
export function guestMenuWords(
  requested: string | readonly string[],
  fallback: string,
): { language: string; text: Record<string, string> } {
  const language =
    matchLanguage(typeof requested === "string" ? [requested] : requested, nutritionLanguages) ??
    matchLanguage([fallback], nutritionLanguages) ??
    "en";
  const index = nutritionLanguages.indexOf(language) + 1;
  return {
    language,
    text: {
      ...nutritionWords(language),
      ...Object.fromEntries(wording.map((row) => [row[0]!, row[index]!])),
    },
  };
}

/** Cloud's report page has only English and Spanish. Everything after `#` stays out of server logs. */
export function reportContentUrl(
  cloudOrigin: string,
  address: string | undefined,
  language: string,
): string {
  const lang = matchLanguage([language], ["es", "ca", "gl"]) ? "es" : "en";
  const menu = address === undefined ? "" : `menu=${encodeURIComponent(address)}&`;
  return `${cloudOrigin}/report#${menu}lang=${lang}`;
}
