import { matchLanguage } from "../language-match.js";
import { nutritionLanguages, nutritionWords } from "./nutrition-names.js";

// Columns are the complete EN, ES, CA and GL bundles; content names resolve separately.
const wording = `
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
table.not_seated|This table has not been seated yet|Aún no se ha abierto esta mesa|Encara no s’ha obert aquesta taula|Aínda non se abriu esta mesa
change|Change|Cambiar|Canvia|Cambiar
changeDish|Change {dish}|Cambiar {dish}|Canvia {dish}|Cambiar {dish}
save|Save|Guardar|Desa|Gardar
cancelDish|Cancel dish|Cancelar plato|Cancel·la el plat|Cancelar prato
bringWith|Bring it with|Traer con|Porta-ho amb|Traer con
keepCourse|Keep this course|Mantener este pase|Mantén aquest passi|Manter este pase
course.sent|That course is no longer waiting.|Ese pase ya no está en espera.|Aquest passi ja no està en espera.|Ese pase xa non está en espera.
order.changed|The order has changed.|El pedido ha cambiado.|La comanda ha canviat.|O pedido cambiou.
dish.started|This dish can no longer be changed.|Ya no se puede cambiar este plato.|Aquest plat ja no es pot canviar.|Xa non se pode cambiar este prato.
dish.gone|This dish is no longer on the bill.|Este plato ya no está en la cuenta.|Aquest plat ja no és al compte.|Este prato xa non está na conta.
dish.paid|This dish has already been paid for.|Este plato ya está pagado.|Aquest plat ja està pagat.|Este prato xa está pagado.
ourOrder|Our order|Nuestro pedido|La nostra comanda|O noso pedido
afterCourse|After {course}|Después de {course}|Després de {course}|Despois de {course}
discount|Discount|Descuento|Descompte|Desconto
emptyBill|Nothing ordered yet|Aún no se ha pedido nada|Encara no s’ha demanat res|Aínda non se pediu nada
inSet|In {set}|En {set}|Dins de {set}|En {set}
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
pay.payment.in_progress|Another payment is in progress.|Hay otro pago en curso.|Hi ha un altre pagament en curs.|Hai outro pagamento en curso.
pay.payment.amount_changed|The amount due has changed.|El importe pendiente ha cambiado.|L’import pendent ha canviat.|O importe pendente cambiou.
pay.bill.closed|This bill is closed.|Esta cuenta está cerrada.|Aquest compte està tancat.|Esta conta está pechada.
pay.bill.refund_in_progress|A refund is in progress.|Hay un reembolso en curso.|Hi ha un reemborsament en curs.|Hai un reembolso en curso.
pay.invoice_delivery.email_unavailable|We can’t email the receipt.|No podemos enviar el recibo por correo electrónico.|No podem enviar el rebut per correu electrònic.|Non podemos enviar o recibo por correo electrónico.
pay.visit.ended|This visit has ended.|Esta visita ha terminado.|Aquesta visita ha acabat.|Esta visita rematou.
pay.pass.invalid|This link is no longer valid.|Este enlace ya no es válido.|Aquest enllaç ja no és vàlid.|Esta ligazón xa non é válida.
pay.submission.id_reused|This payment request has already been used.|Esta solicitud de pago ya se ha utilizado.|Aquesta sol·licitud de pagament ja s’ha utilitzat.|Esta solicitude de pagamento xa se utilizou.
pay.copied_bill.unanswered|The bill could not be confirmed.|No se ha podido confirmar la cuenta.|No s’ha pogut confirmar el compte.|Non se puido confirmar a conta.
pay|Pay|Pagar|Paga|Pagar
everything|Everything|Todo|Tot|Todo
receiptEmail|Email, for your receipt|Correo electrónico para el recibo|Correu electrònic per al rebut|Correo electrónico para o recibo
back|Back|Volver|Torna|Volver
askBill|Ask for the bill|Pedir la cuenta|Demana el compte|Pedir a conta
requestedBill|Bill requested|Cuenta pedida|Compte demanat|Conta pedida
whichBill|Which bill is yours?|¿Cuál es tu cuenta?|Quin és el teu compte?|Cal é a túa conta?
billNumber|Bill {n}|Cuenta {n}|Compte {n}|Conta {n}
ordersClosed|Online orders are closed|Los pedidos en línea están cerrados|Les comandes en línia estan tancades|Os pedidos en liña están pechados
soldOut|Sold out|Agotado|Esgotat|Esgotado
maximumDish|Maximum {count}|Máximo {count}|Màxim {count}|Máximo {count}
chooseDish|Choose {dish}|Elige {dish}|Tria {dish}|Escolle {dish}
add|Add|Añadir|Afegeix|Engadir
addDish|Add {dish}|Añadir {dish}|Afegeix {dish}|Engadir {dish}
increaseDish|Increase {dish}|Aumentar {dish}|Augmenta {dish}|Aumentar {dish}
decreaseDish|Decrease {dish}|Reducir {dish}|Redueix {dish}|Reducir {dish}
viewOrder|View order|Ver pedido|Veure comanda|Ver pedido
yourOrder|Your order|Tu pedido|La teva comanda|O teu pedido
checkOrder|Check order|Comprobar pedido|Comprova la comanda|Comprobar pedido
orderChecked|Order checked|Pedido comprobado|Comanda comprovada|Pedido comprobado
priceChanged|The total has changed to {price}.|El total ha cambiado a {price}.|El total ha canviat a {price}.|O total cambiou a {price}.
choiceChanged|A dish in your order is no longer available.|Un plato de tu pedido ya no está disponible.|Un plat de la teva comanda ja no està disponible.|Un prato do teu pedido xa non está dispoñible.
checkFailed|Request unsuccessful, please try again.|No se pudo completar la solicitud. Inténtalo de nuevo.|No s’ha pogut completar la sol·licitud. Torna-ho a provar.|Non se puido completar a solicitude. Téntao de novo.
orderTotal|Total|Total|Total|Total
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
