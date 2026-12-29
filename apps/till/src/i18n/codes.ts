import { billSettlementMessages } from "@waitron/ui";
import { basqueFloor } from "./strings/floor-eu.js";
import { catalanOrderEntry } from "./strings/order.js";
import { galicianOrderEntry } from "./strings/order-gl.js";
import { basqueKitchen } from "./strings/kitchen.js";
import {
  conjunctionList,
  decimal,
  formatAbsoluteDate,
  formatMoney,
  PORTIONS_AT_ONCE,
  type RegionalStaffText,
} from "@waitron/shared";
import {
  basqueTableAllergies,
  catalanTableAllergies,
  galicianTableAllergies,
} from "./strings/table-allergies.js";
import { basqueRecovery, catalanRecovery, galicianRecovery } from "./strings/recovery.js";
import { en, es } from "./strings.js";
import { currentLocale, elsewhereText, named, pickLocale, t } from "./t.js";

const JOIN_RETRY = {
  "eu-ES": "Waitron zerbitzariak ezin du parekatze-eskaera hau onartu une honetan.",
  en: "The box can't take this request right now.",
  es: "El servidor no puede aceptar esta solicitud ahora mismo.",
  "ca-ES": "El servidor no pot acceptar aquesta sol·licitud ara mateix.",
  "ca-ES-valencia": "El servidor no pot acceptar esta sol·licitud ara mateix.",
  "gl-ES": "O servidor non pode aceptar esta solicitude agora mesmo.",
};

// An operator must never see a raw wire code: a code missing from this table degrades to the GENERIC
// sentence. Add new codes with BOTH columns.
const CODE_MESSAGES: Record<string, { en: string; es: string } & RegionalStaffText> = {
  "account_action.rate_limited": {
    "eu-ES": "Saiakera gehiegi. Saiakera gehiago aldi baterako blokeatuta daude.",
    en: "Too many attempts. More attempts are temporarily blocked.",
    es: "Demasiados intentos. Los nuevos intentos están bloqueados temporalmente.",
    "ca-ES": "Hi ha hagut massa intents. Els nous intents estan bloquejats temporalment.",
    "gl-ES": "Houbo demasiados intentos. Os novos intentos están bloqueados temporalmente.",
  },
  "module.disabled": {
    "eu-ES": "Konektatutako irakurgailuen bidezko txartel-ordainketak desaktibatuta daude.",
    "ca-ES": "Els pagaments amb targeta connectats estan desactivats.",
    en: "Connected card payments are off.",
    es: "Los pagos con tarjeta conectada están desactivados.",
    "gl-ES": "Os pagamentos con lector de tarxetas conectado están desactivados.",
  },
  "set_menu.moves_with_set_menu": {
    "eu-ES": "{dishName} dagokion menuarekin batera bakarrik mugi daiteke.",
    en: "{dishName} can only move together with its set menu.",
    es: "{dishName} solo puede moverse junto con su menú.",
    "ca-ES": "{dishName} només es pot moure amb el seu menú tancat.",
    "gl-ES": "{dishName} só se pode mover xunto co seu menú pechado.",
  },
  "set_menu.dish_sold_by_measure": {
    "eu-ES": "Pisuaren edo neurriaren arabera saltzen den plater bat ezin da menu batean sartu.",
    en: "A dish sold by weight or measure cannot go in a set menu.",
    es: "Un plato vendido al peso o por medida no puede ir en un menú.",
    "ca-ES": "Un plat venut al pes o per mesura no pot formar part d’un menú tancat.",
    "gl-ES": "Un prato que se vende ao peso ou por medida non pode formar parte dun menú pechado.",
  },
  "set_menu.worked_out_by_bill": {
    "eu-ES": "Menu hau automatikoki kalkulatzen da kontuan.",
    en: "This is a set menu the bill works out by itself.",
    es: "Este es un menú que la cuenta calcula sola.",
    "ca-ES": "El compte calcula automàticament aquest menú tancat.",
    "ca-ES-valencia": "El compte calcula automàticament este menú tancat.",
    "gl-ES": "A conta calcula este menú pechado automaticamente.",
  },
  "sale.empty_basket": {
    "eu-ES": "Eskaera honetan ez dago elementurik.",
    en: "This order has no items.",
    es: "Este pedido no tiene artículos.",
    "ca-ES": "La comanda no té cap plat.",
    "gl-ES": "O pedido non ten ningún prato.",
  },
  "fiscal.fingerprint_mismatch": {
    "eu-ES":
      "Egiaztapen batek huts egin du eta ez da faktura-erregistro berria gorde. Waitronen akatsa da.",
    en: "A check failed and the new invoice record was not saved. This is a fault in Waitron.",
    es: "Una comprobación ha fallado y no se ha guardado el nuevo registro de facturación. Es un fallo de Waitron.",
    "ca-ES":
      "Ha fallat una comprovació i no s’ha desat el nou registre de facturació. És un error de Waitron.",
    "ca-ES-valencia":
      "Ha fallat una comprovació i no s’ha guardat el nou registre de facturació. És un error de Waitron.",
    "gl-ES":
      "Fallou unha comprobación e non se gardou o novo rexistro de facturación. É un fallo de Waitron.",
  },
  "fiscal.chain_handed_over": {
    "eu-ES": "Waitron zerbitzari hau ez da jada zerbitzari nagusia eta ezin du hau erregistratu.",
    en: "This box is no longer the main box, so it cannot record this.",
    es: "Este servidor ya no es el servidor principal, así que no puede registrar esto.",
    "ca-ES": "Aquest servidor ja no és el principal i no pot fer el registre.",
    "ca-ES-valencia": "Este servidor ja no és el principal i no pot fer el registre.",
    "gl-ES": "Este servidor xa non é o principal e non pode facer o rexistro.",
  },
  "allergy.unanswered": {
    "eu-ES": basqueTableAllergies["allergy.unanswered"],
    en: en["allergy.unanswered"],
    es: es["allergy.unanswered"],
    "ca-ES": catalanTableAllergies["allergy.unanswered"],
    "gl-ES": galicianTableAllergies["allergy.unanswered"],
  },
  "allergy.out_of_date": {
    "eu-ES": basqueTableAllergies["allergy.stale"],
    en: en["allergy.stale"],
    es: es["allergy.stale"],
    "ca-ES": catalanTableAllergies["allergy.stale"],
    "gl-ES": galicianTableAllergies["allergy.stale"],
  },
  "allergy.invalid": {
    "eu-ES": basqueTableAllergies["allergy.invalid"],
    en: en["allergy.invalid"],
    es: es["allergy.invalid"],
    "ca-ES": catalanTableAllergies["allergy.invalid"],
    "gl-ES": galicianTableAllergies["allergy.invalid"],
  },

  "bill.allergy_answered": {
    "eu-ES": "Eskaera honetan dagoeneko erantzun zaio alergiei buruzko galderari.",
    en: "This order already has an allergy answer.",
    es: "Este pedido ya tiene una respuesta sobre alergias.",
    "ca-ES": "Aquesta comanda ja té una resposta sobre al·lèrgies.",
    "gl-ES": "Este pedido xa ten unha resposta sobre alerxias.",
  },
  "bill.unsent_dishes": {
    "eu-ES": "Kontu honetan bidali gabeko platerak daude oraindik.",
    en: "This bill still has unsent dishes.",
    es: "Esta cuenta todavía tiene platos sin enviar.",
    "ca-ES": "El compte encara té plats sense enviar.",
    "gl-ES": "A conta aínda ten pratos sen enviar.",
  },
  "tab.cancel_context_changed": {
    "eu-ES": "Platera aldatu egin da bertan behera utzi aurretik.",
    en: "The dish changed before it could be cancelled.",
    es: "El plato ha cambiado antes de que se pudiera cancelar.",
    "ca-ES": "El plat ha canviat abans que es pogués cancel·lar.",
    "ca-ES-valencia": "El plat ha canviat abans que es poguera cancel·lar.",
    "gl-ES": "O prato cambiou antes de que se puidese cancelar.",
  },
  "tab.free_item_with_dish": {
    "eu-ES":
      "Doan emandako platera kontuko ordaindutako azken platerarekin batera bakarrik itzul daiteke.",
    en: "A dish given free is refunded only together with the last paid dish on the bill.",
    es: "Un plato por invitación solo devuelve dinero junto con el último plato pagado de la cuenta.",
    "ca-ES":
      "Un plat de franc només es pot incloure en la devolució de l’últim plat pagat del compte.",
    "gl-ES": "Un prato de balde só se inclúe na devolución do último prato pagado da conta.",
  },
  "ticket.pass_context_changed": {
    "eu-ES": basqueKitchen["station.table_changed"],
    en: en["station.table_changed"],
    es: es["station.table_changed"],
    "ca-ES": "No s’ha pogut fer l’acció. La pantalla s’ha actualitzat.",
    "gl-ES": "Non se puido completar a acción. A pantalla actualizouse.",
  },
  "device_zones.invalid": {
    "eu-ES": "Gailu honetarako eremuen hautapena edo hasierako eremua ez da baliozkoa.",
    en: "Choose the zones this device shows and a starting zone from that list.",
    es: "Elige las zonas que muestra este dispositivo y una zona inicial de esa lista.",
    "ca-ES": "La selecció de zones o la zona que s’obre primer no és vàlida.",
    "ca-ES-valencia": "La selecció de zones o la zona que s’obri primer no és vàlida.",
    "gl-ES": "A selección de zonas ou a zona que se abre primeiro non é válida.",
  },
  "device_zones.changed": {
    "eu-ES": "Aukeratutako eremuak aldatu dira.",
    en: "These zone choices changed.",
    es: "Estas selecciones de zonas han cambiado.",
    "ca-ES": "La selecció de zones ha canviat.",
    "gl-ES": "A selección de zonas cambiou.",
  },
  "tab.portions_too_many": {
    "eu-ES": `Aldi bakoitzean plater beraren ${PORTIONS_AT_ONCE} anoa gehi daitezke gehienez.`,
    en: `At most ${PORTIONS_AT_ONCE} of one dish can be added at a time.`,
    es: `Se pueden añadir como máximo ${PORTIONS_AT_ONCE} de un mismo plato a la vez.`,
    "ca-ES": `Es poden afegir com a màxim ${PORTIONS_AT_ONCE} porcions d’un mateix plat alhora.`,
    "gl-ES": `Pódense engadir como máximo ${PORTIONS_AT_ONCE} porcións dun mesmo prato á vez.`,
  },
  "party.not_found": {
    "eu-ES": "Ezin izan da mahaiko eskaera aurkitu.",
    en: "The table order could not be found.",
    es: "No se ha encontrado el pedido de la mesa.",
    "ca-ES": "No s’ha trobat la comanda de la taula.",
    "gl-ES": "Non se atopou o pedido da mesa.",
  },
  "kitchen_note.invalid": {
    "eu-ES": "Ezin izan da partidarako oharra onartu.",
    en: "The note for the station could not be accepted.",
    es: "No se pudo aceptar la nota para la estación.",
    "ca-ES": "No s’ha pogut acceptar la nota per a l’estació.",
    "gl-ES": "Non se puido aceptar a nota para a estación.",
  },
  "kitchen_note.too_long": {
    "eu-ES": "Partidarako oharrak 2.000 karaktere baino gehiago ditu.",
    en: "The note for the station exceeds 2,000 characters.",
    es: "La nota para la estación supera los 2000 caracteres.",
    "ca-ES": "La nota per a l’estació supera els 2.000 caràcters.",
    "gl-ES": "A nota para a estación supera os 2.000 caracteres.",
  },
  "kitchen_note.out_of_date": {
    "eu-ES": "Ohar hau beste gailu batean aldatu da.",
    en: "This note changed on another device.",
    es: "Esta nota ha cambiado en otro dispositivo.",
    "ca-ES": "La nota per a l’estació ha canviat en un altre dispositiu.",
    "gl-ES": "A nota para a estación cambiou noutro dispositivo.",
  },
  "attendance.read_failed": {
    "eu-ES": "Ezin izan dira zure orduak kargatu.",
    en: "Your hours could not be loaded.",
    es: "No se pudieron cargar tus horas.",
    "ca-ES": "No s’han pogut carregar les teves hores.",
    "ca-ES-valencia": "No s’han pogut carregar les teues hores.",
    "gl-ES": "Non se puideron cargar as túas horas.",
  },
  "attendance.write_failed": {
    "eu-ES": "Ezin izan da zure erantzuna erregistratu.",
    en: "Your response could not be recorded.",
    es: "No se ha podido registrar tu respuesta.",
    "ca-ES": "No s’ha pogut registrar la teva resposta.",
    "ca-ES-valencia": "No s’ha pogut registrar la teua resposta.",
    "gl-ES": "Non se puido rexistrar a túa resposta.",
  },
  "attendance.not_pending": {
    "eu-ES": "Galdera honek jada ez du erantzunik behar.",
    en: "This question no longer needs an answer.",
    es: "Esta pregunta ya no necesita respuesta.",
    "ca-ES": "Aquesta pregunta ja no necessita resposta.",
    "ca-ES-valencia": "Esta pregunta ja no necessita resposta.",
    "gl-ES": "Esta pregunta xa non precisa resposta.",
  },
  "correction.not_pending": {
    "eu-ES": "Eskaera hau aldatu da.",
    en: "This request has changed.",
    es: "Esta solicitud ha cambiado.",
    "ca-ES": "Aquesta sol·licitud ha canviat.",
    "ca-ES-valencia": "Esta sol·licitud ha canviat.",
    "gl-ES": "Esta solicitude cambiou.",
  },
  "correction.not_permitted": {
    "eu-ES": "Ezin duzu aldaketa hau baimendu.",
    en: "You cannot authorise this change.",
    es: "No puedes autorizar este cambio.",
    "ca-ES": "No pots autoritzar aquest canvi.",
    "ca-ES-valencia": "No pots autoritzar este canvi.",
    "gl-ES": "Non podes autorizar este cambio.",
  },
  "correction.target_not_found": {
    "eu-ES": "Ezin izan da ordu-erregistro hau aurkitu.",
    en: "This time entry could not be found.",
    es: "No se ha encontrado este fichaje.",
    "ca-ES": "No s’ha trobat aquest fitxatge.",
    "ca-ES-valencia": "No s’ha trobat este fitxatge.",
    "gl-ES": "Non se atopou esta fichaxe.",
  },
  "attendance.state_changed": {
    "eu-ES": "Zure fitxaketa aldatu da.",
    en: "Your clock changed.",
    es: "Tu fichaje ha cambiado.",
    "ca-ES": "El teu fitxatge ha canviat.",
    "gl-ES": "Cambiou a túa fichaxe.",
  },
  "attendance.not_permitted": {
    "eu-ES": "Ezin duzu zure fitxaketa aldatu gailu honetatik.",
    en: "You cannot change your clock from this device.",
    es: "No puedes cambiar tu fichaje desde este dispositivo.",
    "ca-ES": "No pots canviar el teu fitxatge des d’aquest dispositiu.",
    "ca-ES-valencia": "No pots canviar el teu fitxatge des d’este dispositiu.",
    "gl-ES": "Non podes cambiar a túa fichaxe desde este dispositivo.",
  },
  "attendance.already_open": {
    "eu-ES": "Zure txanda edo atsedenaldia hasita dago dagoeneko.",
    en: "Your shift or break is already open.",
    es: "Tu turno o descanso ya está abierto.",
    "ca-ES": "El teu torn o descans ja està obert.",
    "gl-ES": "Xa tes unha quenda ou un descanso en curso.",
  },
  "attendance.no_open_entry": {
    "eu-ES": "Ez dago horri dagokion txanda edo atsedenaldi irekirik.",
    en: "There is no matching open shift or break.",
    es: "No hay un turno o descanso abierto que corresponda.",
    "ca-ES": "No hi ha cap torn o descans obert que hi correspongui.",
    "ca-ES-valencia": "No hi ha cap torn o descans obert que hi corresponga.",
    "gl-ES": "Non hai ningunha quenda ou descanso en curso que corresponda.",
  },
  "attendance.invalid": {
    "eu-ES": "Ezin izan da fitxatzeko eskaera hau onartu.",
    en: "This clock request could not be accepted.",
    es: "No se ha podido aceptar este fichaje.",
    "ca-ES": "No s’ha pogut acceptar aquest fitxatge.",
    "ca-ES-valencia": "No s’ha pogut acceptar este fitxatge.",
    "gl-ES": "Non se puido aceptar esta fichaxe.",
  },

  "extras.unsupported_product": {
    "eu-ES": "Gehigarriak errazio osotan saltzen diren platerei soilik gehi dakizkieke.",
    "ca-ES": "Només es poden afegir extres als plats que es venen en racions senceres.",
    en: "Extras can only be added to a dish sold in whole portions.",
    es: "Solo se pueden añadir extras a un plato que se vende en porciones enteras.",
    "gl-ES": "Só se poden engadir extras a pratos que se venden en porcións enteiras.",
  },
  "ticket.extra_not_movable": {
    "eu-ES": "Ezin dira gehigarriak bereizita mugitu",
    en: "Extras cannot be moved separately",
    es: "Los extras no se pueden pasar por separado",
    "ca-ES": "Els extres no es poden moure per separat",
    "gl-ES": "Os extras non se poden mover por separado",
  },
  "station.managers_unread": {
    "eu-ES": "Ezin izan dira arduradunak kargatu.",
    en: "The managers could not be loaded.",
    es: "No se pudieron cargar los encargados.",
    "ca-ES": "No s’han pogut carregar els responsables.",
    "gl-ES": "Non se puideron cargar os encargados.",
  },
  "station.destination_invalid": {
    "eu-ES": "Partida horrek ezin du orain lanik hartu.",
    en: "That station cannot take the work now.",
    es: "Esa estación no puede recibir el trabajo ahora.",
    "ca-ES": "Aquesta estació no pot assumir els plats ara.",
    "ca-ES-valencia": "Esta estació no pot assumir els plats ara.",
    "gl-ES": "Esa estación non pode recibir os pratos agora.",
  },
  "station.always_open": {
    "eu-ES": "Partida lehenetsia beti dago irekita.",
    en: "The default station is always open.",
    es: "La estación predeterminada siempre está abierta.",
    "ca-ES": "L’estació predeterminada sempre és oberta.",
    "ca-ES-valencia": "L’estació predeterminada sempre està oberta.",
    "gl-ES": "A estación predeterminada sempre está aberta.",
  },
  "time_zone.unreadable": {
    "eu-ES": "Ezin da lokaleko erlojua irakurri eta, beraz, ezin da hau aldatu orain.",
    "ca-ES": "No es pot llegir el rellotge del local i ara no es pot fer el canvi.",
    en: "The venue's clock cannot be read, so this cannot be changed now.",
    es: "No se puede leer la hora del local, así que ahora no se puede cambiar.",
    "gl-ES": "Agora non se pode facer este cambio porque non se puido ler a hora do local.",
  },

  "menu_period.not_running": {
    "eu-ES": "Karta hori ez dago erabilgarri uneko aldian.",
    "ca-ES": "Aquesta carta no està disponible en el període actual.",
    "ca-ES-valencia": "Esta carta no està disponible en el període actual.",
    en: "That menu is not available in the current period.",
    es: "Esa carta no está disponible en el periodo actual.",
    "gl-ES": "Esa carta non está dispoñible no período actual.",
  },
  "menu_period.last_orders": {
    "eu-ES": "Plater hau prestatzen duen partidak ez du eskaera gehiago onartzen.",
    "ca-ES": "L’estació que prepara aquest plat ja no accepta comandes.",
    "ca-ES-valencia": "L’estació que prepara este plat ja no accepta comandes.",
    en: "The station that makes this dish has stopped taking orders.",
    es: "La estación que prepara este plato ya no admite pedidos.",
    "gl-ES": "A estación que prepara este prato xa non admite pedidos.",
  },
  "menu_period.ended": {
    "eu-ES": "Plater baten partidak ez du eskaera gehiago onartzen.",
    "ca-ES": "L’estació d’un dels plats ja no accepta comandes.",
    en: "A dish's station has stopped taking orders.",
    es: "La estación de un plato ya no admite pedidos.",
    "gl-ES": "A estación dun dos pratos xa non admite pedidos.",
  },
  "department_transfer.not_allowed": {
    "eu-ES": "Gailu honek ezin du eskualdaketa hau kudeatu.",
    en: "This device cannot handle this transfer.",
    es: "Este dispositivo no puede gestionar este traspaso.",
    "ca-ES": "Aquest dispositiu no pot gestionar aquest traspàs.",
    "ca-ES-valencia": "Este dispositiu no pot gestionar este traspàs.",
    "gl-ES": "Este dispositivo non pode xestionar este traspaso.",
  },
  "department_transfer.reason_required": {
    "eu-ES": "Baztertzeko arrazoia falta da.",
    en: "The reason for declining is missing.",
    es: "Falta el motivo del rechazo.",
    "ca-ES": "Falta el motiu del rebuig.",
    "ca-ES-valencia": "Falta el motiu del rebuig.",
    "gl-ES": "Falta o motivo do rexeitamento.",
  },
  "department_transfer.pending": {
    "eu-ES": "Kontu honek badu eskualdaketa bat zain.",
    en: "A transfer is already pending for this bill.",
    es: "Ya hay un traspaso pendiente para esta cuenta.",
    "ca-ES": "Ja hi ha un traspàs pendent per a aquest compte.",
    "ca-ES-valencia": "Ja hi ha un traspàs pendent per a este compte.",
    "gl-ES": "Xa hai un traspaso pendente para esta conta.",
  },
  "department_transfer.tab_unavailable": {
    "eu-ES": "Kontu hau jada ezin da eskualdatu.",
    en: "This bill is no longer available for transfer.",
    es: "Esta cuenta ya no se puede traspasar.",
    "ca-ES": "Aquest compte ja no es pot traspassar.",
    "ca-ES-valencia": "Este compte ja no es pot traspassar.",
    "gl-ES": "Esta conta xa non se pode traspasar.",
  },
  "department_transfer.not_found": {
    "eu-ES": "Eskualdaketa-eskaera hau jada ez dago.",
    en: "This transfer request no longer exists.",
    es: "Esta solicitud de traspaso ya no existe.",
    "ca-ES": "Aquesta sol·licitud de traspàs ja no existeix.",
    "ca-ES-valencia": "Esta sol·licitud de traspàs ja no existix.",
    "gl-ES": "Esta solicitude de traspaso xa non existe.",
  },
  "department_transfer.not_pending": {
    "eu-ES": "Eskualdaketa-eskaera hau jada ez dago zain.",
    en: "This transfer request is no longer pending.",
    es: "Esta solicitud de traspaso ya no está pendiente.",
    "ca-ES": "Aquesta sol·licitud de traspàs ja no està pendent.",
    "ca-ES-valencia": "Esta sol·licitud de traspàs ja no està pendent.",
    "gl-ES": "Esta solicitude de traspaso xa non está pendente.",
  },
  "department_transfer.table_required": {
    "eu-ES": "Gailu honek ez du erakusmahairik erabilgarri. Mahai bat behar da.",
    en: "This device has no counter available. A table is required.",
    es: "Este dispositivo no tiene ningún mostrador disponible. Se necesita una mesa.",
    "ca-ES": "Aquest dispositiu no té cap taulell disponible. Cal una taula.",
    "ca-ES-valencia": "Este dispositiu no té cap taulell disponible. Cal una taula.",
    "gl-ES": "Este dispositivo non ten ningún mostrador dispoñible. Cómpre unha mesa.",
  },
  "department_transfer.destination_invalid": {
    "eu-ES": "Helmuga horrek ezin du eskualdaketa jaso.",
    en: "That destination cannot receive the transfer.",
    es: "Ese destino no puede recibir el traspaso.",
    "ca-ES": "Aquesta destinació no pot rebre el traspàs.",
    "ca-ES-valencia": "Esta destinació no pot rebre el traspàs.",
    "gl-ES": "Ese destino non pode recibir o traspaso.",
  },
  "department_transfer.structure_unsupported": {
    "eu-ES": "Kontu hau ezin da eskualdatu.",
    en: "This bill cannot be transferred.",
    es: "Esta cuenta no se puede traspasar.",
    "ca-ES": "Aquest compte no es pot traspassar.",
    "ca-ES-valencia": "Aquest compte no es pot traspassar.",
    "gl-ES": "Esta conta non se pode traspasar.",
  },
  "department_transfer.desk_unavailable": {
    "eu-ES": "Sail horrek ez du eskualdaketak jasotzeko posturik erabilgarri.",
    en: "That department has no usable receiving desk.",
    es: "Ese departamento no tiene un mostrador receptor disponible.",
    "ca-ES": "Aquest departament no té cap taulell receptor disponible.",
    "ca-ES-valencia": "Este departament no té cap taulell receptor disponible.",
    "gl-ES": "Ese departamento non ten ningún mostrador dispoñible para recibir a conta.",
  },
  "copied_bill.unanswered": {
    "eu-ES":
      "Kontu hau Waitron zerbitzari hau abiarazteko erabilitako kopiatik dator. Oraindik inork ez du baieztatu ordaindu den ala ez.",
    en: "This bill came from the copy this box started from, and nobody has confirmed whether it was paid.",
    es: "Esta cuenta viene de la copia con la que arrancó este servidor y nadie ha confirmado si se pagó.",
    "ca-ES":
      "El compte prové de la còpia amb què es va posar en marxa aquest servidor. Ningú no ha confirmat si s’ha pagat.",
    "ca-ES-valencia":
      "El compte prové de la còpia amb què es va posar en marxa este servidor. Ningú ha confirmat si s’ha pagat.",
    "gl-ES":
      "Esta conta vén da copia coa que arrancou este servidor e ninguén confirmou se se pagou.",
  },
  "copied_bill.not_marked": {
    "eu-ES":
      "Kontu honek jada ez du erantzun hori behar. Beste salmenta-puntuko terminal batek erantzun du edo kontua itxita dago.",
    en: "This bill no longer needs that answer: another till has answered it, or it is closed.",
    es: "Esta cuenta ya no necesita esa respuesta: otra caja la ha respondido o está cerrada.",
    "ca-ES": "La pregunta ja s’ha respost en una altra caixa o el compte s’ha tancat.",
    "gl-ES":
      "Esta conta xa non precisa resposta. Respondeuse noutro dispositivo ou a conta está pechada.",
  },
  "working_order.out_of_date": {
    "eu-ES": "Beste norbaitek aldatu du eskaera hau.",
    en: "Someone else changed this order.",
    es: "Otra persona ha cambiado este pedido.",
    "ca-ES": "Una altra persona ha canviat aquesta comanda.",
    "ca-ES-valencia": "Una altra persona ha canviat esta comanda.",
    "gl-ES": "Outra persoa cambiou este pedido.",
  },
  "party.out_of_date": {
    "eu-ES": "Beste norbaitek mahai hau aldatu du.",
    en: "Someone else changed this table.",
    es: "Otra persona ha cambiado esta mesa.",
    "ca-ES": "Una altra persona ha modificat aquesta taula.",
    "ca-ES-valencia": "Una altra persona ha modificat esta taula.",
    "gl-ES": "Outra persoa modificou esta mesa.",
  },
  "party.not_open": {
    "eu-ES": "Mahaia aldatu egin da ireki zenuenetik.",
    en: "This table has changed since you opened it.",
    es: "Esta mesa ha cambiado desde que la abriste.",
    "ca-ES": "Aquesta taula ha canviat des que l’has oberta.",
    "ca-ES-valencia": "Esta taula ha canviat des que l’has oberta.",
    "gl-ES": "Esta mesa cambiou desde que a abriches.",
  },
  "party.bill_outstanding": {
    "eu-ES": "Mahai honetako kontu bat ordaindu gabe dago oraindik.",
    en: "A bill for this table is still unpaid.",
    es: "Hay una cuenta de esta mesa sin pagar.",
    "ca-ES": "Encara hi ha un compte d’aquesta taula per pagar.",
    "ca-ES-valencia": "Encara hi ha un compte d’esta taula per pagar.",
    "gl-ES": "Aínda queda unha conta desta mesa por pagar.",
  },
  "tab.already_open": {
    "eu-ES": "Beste talde bat eserita dago mahai honetan.",
    en: "Another party is already seated at this table",
    es: "Ya hay clientes sentados en esta mesa",
    "ca-ES": "Ja hi ha un altre grup assegut en aquesta taula",
    "ca-ES-valencia": "Ja hi ha un altre grup assegut en esta taula",
    "gl-ES": "Xa hai outro grupo sentado nesta mesa",
  },
  "booking.table_off_layout": {
    "eu-ES": "Mahai hori ez dago erreserbaren orduko planoan.",
    en: "That table isn't on the plan at the time of the booking.",
    es: "Esa mesa no está en el plano a la hora de la reserva.",
    "ca-ES": "Aquesta taula no és al plànol a l’hora de la reserva.",
    "ca-ES-valencia": "Esta taula no és al plànol a l’hora de la reserva.",
    "gl-ES": "Esa mesa non está no plano á hora da reserva.",
  },
  "booking.invalid_transition": {
    "eu-ES": "Erreserba hori ez dago jada erabilgarri mahai honetan.",
    en: "This booking is no longer available at this table.",
    es: "Esta reserva ya no está disponible en esta mesa.",
    "ca-ES": "Aquesta reserva ja no està disponible en aquesta taula.",
    "ca-ES-valencia": "Esta reserva ja no està disponible en esta taula.",
    "gl-ES": "Esta reserva xa non está dispoñible nesta mesa.",
  },
  "booking.not_found": {
    "eu-ES": "Ez da erreserba hori aurkitu.",
    en: "That booking could not be found.",
    es: "No se ha encontrado esa reserva.",
    "ca-ES": "No s’ha trobat aquesta reserva.",
    "ca-ES-valencia": "No s’ha trobat esta reserva.",
    "gl-ES": "Non se atopou esa reserva.",
  },
  "booking.payments_changed": {
    "eu-ES":
      "Erreserba honen ordainketak aldatu egin dira erakutsi ondoren. Ezin izan da aldaketa egin.",
    en: "This booking's payments changed after they were shown, so that change can't be made.",
    es: "Los pagos de esta reserva han cambiado desde que se mostraron, así que no se puede hacer ese cambio.",
    "ca-ES":
      "Els pagaments d’aquesta reserva han canviat després de mostrar-se. No s’ha pogut fer el canvi.",
    "ca-ES-valencia":
      "Els pagaments d’esta reserva han canviat després de mostrar-se. No s’ha pogut fer el canvi.",
    "gl-ES":
      "Os pagamentos desta reserva cambiaron despois de mostrarse. Non se puido facer o cambio.",
  },
  "table.needs_clearing": {
    "eu-ES": "Mahai hori garbitu behar da.",
    en: "That table needs clearing",
    es: "Esa mesa está por recoger",
    "ca-ES": "Aquesta taula està per recollir",
    "ca-ES-valencia": "Esta taula està per recollir",
    "gl-ES": "Esa mesa está por recoller",
  },
  "table.needs_moving": {
    "eu-ES": "Mahai hori mugitu behar da.",
    en: "That table needs moving",
    es: "Esa mesa está por mover",
    "ca-ES": "Aquesta taula està per moure",
    "ca-ES-valencia": "Esta taula està per moure",
    "gl-ES": "Esa mesa está por mover",
  },

  "table.booked": {
    "eu-ES": "Mahai horrek erreserba du.",
    en: "That table has a booking.",
    es: "Esa mesa tiene una reserva.",
    "ca-ES": "Aquesta taula té una reserva.",
    "ca-ES-valencia": "Esta taula té una reserva.",
    "gl-ES": "Esa mesa ten unha reserva.",
  },
  "table.fixed": {
    "eu-ES": "Mahai hori finkoa da.",
    en: "That table is fixed in place",
    es: "Esa mesa está fija",
    "ca-ES": "Aquesta taula és fixa",
    "ca-ES-valencia": "Esta taula és fixa",
    "gl-ES": "Esa mesa é fixa",
  },
  "table.merged": {
    "eu-ES": "Mahai hori beste batekin elkartuta dago.",
    en: "That table is joined to another.",
    es: "Esa mesa está unida a otra.",
    "ca-ES": "Aquesta taula està unida a una altra.",
    "ca-ES-valencia": "Esta taula està unida a una altra.",
    "gl-ES": "Esa mesa está xunta con outra.",
  },
  "table.label_taken": {
    "eu-ES": "Beste mahai batek badu izen hori.",
    en: "Another table already has that name",
    es: "Otra mesa ya tiene ese nombre",
    "ca-ES": "Ja hi ha una altra taula amb aquest nom",
    "ca-ES-valencia": "Ja hi ha una altra taula amb este nom",
    "gl-ES": "Xa hai outra mesa con ese nome",
  },
  "table.taken_off": {
    "eu-ES": "Mahai hori gaurko planotik kenduta dago.",
    en: "That table is off today's plan.",
    es: "Esa mesa está quitada hoy.",
    "ca-ES": "Aquesta taula s’ha retirat del plànol d’avui.",
    "ca-ES-valencia": "Esta taula s’ha retirat del plànol de hui.",
    "gl-ES": "Esa mesa está retirada do plano de hoxe.",
  },
  "table.delivery_other_zone": {
    "eu-ES": "Mahai hori beste eremu batean dago.",
    en: "That table is in another zone.",
    es: "Esa mesa está en otra zona.",
    "ca-ES": "Aquesta taula és en una altra zona.",
    "ca-ES-valencia": "Esta taula és en una altra zona.",
    "gl-ES": "Esa mesa está noutra zona.",
  },
  "floor_today.out_of_date": {
    "eu-ES": "Mahaiak aldatu dira.",
    en: "The tables have changed.",
    es: "Las mesas han cambiado.",
    "ca-ES": "Les taules han canviat.",
    "gl-ES": "As mesas cambiaron.",
  },
  "floor_today.layout_changed": {
    "eu-ES": "Banaketa aldatu da.",
    en: "The layout has changed.",
    es: "El plano ha cambiado.",
    "ca-ES": "El plànol ha canviat.",
    "gl-ES": "O plano cambiou.",
  },

  "merge.seats_required": {
    "eu-ES": "Elkartutako mahaien eserleku kopurua falta da.",
    en: "The number of seats for the joined tables is missing.",
    es: "Falta el número de plazas de las mesas unidas.",
    "ca-ES": "Falta el nombre de places de les taules unides.",
    "gl-ES": "Falta o número de prazas das mesas xuntas.",
  },
  "merge.member_invalid": {
    "eu-ES": "Mahai hori jada ez dago mahai hauekin elkartuta.",
    en: "That table is no longer joined to these tables.",
    es: "Esa mesa ya no está unida a estas mesas.",
    "ca-ES": "Aquesta taula ja no està unida a aquestes taules.",
    "ca-ES-valencia": "Esta taula ja no està unida a estes taules.",
    "gl-ES": "Esa mesa xa non está xunta con estas mesas.",
  },
  "merge.split_all": {
    "eu-ES": "Multzoko mahai guztiak hautatuta daude.",
    en: "Every table in the group is selected.",
    es: "Están seleccionadas todas las mesas del grupo.",
    "ca-ES": "S’han seleccionat totes les taules del grup.",
    "gl-ES": "Están seleccionadas todas as mesas do grupo.",
  },
  "merge.strands_party": {
    "eu-ES": "Horrela bereiziz gero, mahaikide batzuk mahairik gabe geratuko lirateke.",
    en: "This split would leave some guests without a table.",
    es: "Esta separación dejaría a algunos clientes sin mesa.",
    "ca-ES": "Si se separen, alguns comensals es quedaran sense taula.",
    "gl-ES": "Esta separación deixaría algúns comensais sen mesa.",
  },
  "table.not_on_today_plan": {
    "eu-ES": "Mahai hori ez dago gaurko planoan.",
    en: "That table is not on today's plan",
    es: "Esa mesa no está en el plano de hoy",
    "ca-ES": "Aquesta taula no és al plànol d’avui",
    "ca-ES-valencia": "Esta taula no és al plànol de hui",
    "gl-ES": "Esa mesa non está no plano de hoxe",
  },
  "table.delivery_pending": {
    "eu-ES": "Janaria mahai horretara bidean da.",
    en: "Food is on its way to that table",
    es: "Hay comida en camino a esa mesa",
    "ca-ES": "Hi ha plats de camí cap a aquesta taula",
    "ca-ES-valencia": "Hi ha plats de camí cap a esta taula",
    "gl-ES": "Hai pratos de camiño a esa mesa",
  },
  "table.open_delivery_order": {
    "eu-ES": "Talde honek eskaera irekia du dagoeneko.",
    en: "This group already has an open order.",
    es: "Este grupo ya tiene un pedido abierto.",
    "ca-ES": "Aquest grup ja té una comanda oberta.",
    "ca-ES-valencia": "Este grup ja té una comanda oberta.",
    "gl-ES": "Este grupo xa ten un pedido aberto.",
  },
  "table.not_found": {
    "eu-ES": "Mahai hori jada ez da existitzen.",
    en: "That table no longer exists",
    es: "Esa mesa ya no existe",
    "ca-ES": "Aquesta taula ja no existeix",
    "ca-ES-valencia": "Esta taula ja no existix",
    "gl-ES": "Esa mesa xa non existe",
  },
  "table.inactive": {
    "eu-ES": "Mahai hori jada ez da erabiltzen.",
    en: "That table is no longer in use.",
    es: "Esa mesa ya no está en uso.",
    "ca-ES": "Aquesta taula ja no s’utilitza.",
    "ca-ES-valencia": "Esta taula ja no s’utilitza.",
    "gl-ES": "Esa mesa xa non está en uso.",
  },
  "table.already_in_party": {
    "eu-ES": "Mahaikide horiek badute dagoeneko mahai hori.",
    en: "Those guests already have that table.",
    es: "Esa mesa ya es de estos clientes.",
    "ca-ES": "Aquests comensals ja tenen aquesta taula.",
    "ca-ES-valencia": "Estos comensals ja tenen esta taula.",
    "gl-ES": "Eses comensais xa teñen esa mesa.",
  },
  "tab.line_not_found": {
    "eu-ES": "Elementu hau jada ez dago kontu honetan.",
    en: "This item is no longer on this bill.",
    es: "Este artículo ya no está en esta cuenta.",
    "ca-ES": "El plat ja no és en aquest compte.",
    "ca-ES-valencia": "El plat ja no està en este compte.",
    "gl-ES": "O prato xa non está nesta conta",
  },
  "service_zone.join_mismatch": {
    "eu-ES": "Mahai horiek eremu desberdinetan daude eta ezin dira elkartu.",
    en: "Those tables are in different zones, so they cannot be joined",
    es: "Esas mesas están en zonas distintas, así que no se pueden unir",
    "ca-ES": "Les taules són en zones diferents i no es poden unir",
    "gl-ES": "As mesas están en zonas distintas e non se poden xuntar",
  },
  "service_zone.closed": {
    "eu-ES": "Eremu hori itxita dago orain eta ezin da eskaera berririk egin bertan.",
    en: "That zone is closed now, so nothing new can be ordered there.",
    es: "Esa zona está cerrada ahora, así que no se puede pedir nada nuevo.",
    "ca-ES": "La zona està tancada i no s’hi poden fer comandes noves.",
    "gl-ES": "A zona está pechada e non admite pedidos novos.",
  },
  "service_zone.not_allowed": {
    "eu-ES": "Gailu honen profilak ez du eremu horretan lan egiten.",
    en: "This device's profile does not work in that area.",
    es: "El perfil de este dispositivo no trabaja en esa zona.",
    "ca-ES": "El perfil d’aquest dispositiu no pot operar en aquesta zona.",
    "ca-ES-valencia": "El perfil d’este dispositiu no pot operar en esta zona.",
    "gl-ES": "O perfil deste dispositivo non permite operar nesa zona.",
  },
  "device_profile.no_service_zone": {
    "eu-ES": "Gailu honen profilak ez du eskaerak hartzeko eremurik.",
    en: "This device's profile has no area it can take orders in.",
    es: "El perfil de este dispositivo no tiene ninguna zona en la que tomar pedidos.",
    "ca-ES": "El perfil d’aquest dispositiu no té cap zona on pugui prendre comandes.",
    "ca-ES-valencia": "El perfil d’este dispositiu no té cap zona on puga prendre comandes.",
    "gl-ES": "O perfil deste dispositivo non ten ningunha zona onde tomar pedidos.",
  },
  "service_zone.mode_incompatible": {
    "eu-ES": "Mahai hori mahaikideak esertzen ez diren eremu batean dago.",
    en: "That table is in an area that does not seat guests.",
    es: "Esa mesa está en una zona sin servicio de mesa.",
    "ca-ES": "Aquesta taula és en una zona sense servei de taula.",
    "ca-ES-valencia": "Esta taula és en una zona sense servei de taula.",
    "gl-ES": "Esa mesa está nunha zona sen servizo de mesa.",
  },
  "table.not_shared": {
    "eu-ES": "Mahaikide hauen mahai bakarra da eta ezin da bereizi.",
    en: "This is the only table these guests have, so it cannot be split off",
    es: "Es la única mesa de estos clientes, así que no se puede separar",
    "ca-ES": "És l’única taula d’aquests comensals i no es pot separar",
    "ca-ES-valencia": "És l’única taula d’estos comensals i no es pot separar",
    "gl-ES": "É a única mesa destes comensais e non se pode separar",
  },
  "table.not_joined": {
    "eu-ES": "Mahai hori ez da mahaikide hauetakoena.",
    en: "That table is not one of these guests' tables.",
    es: "Esa mesa no es de estos clientes.",
    "ca-ES": "Aquesta taula no és d’aquests comensals.",
    "ca-ES-valencia": "Esta taula no és d’estos comensals.",
    "gl-ES": "Esa mesa non é destes comensais.",
  },
  "group.not_held": {
    "eu-ES": "Elementu horiek sukaldeko partidara bidali dira dagoeneko.",
    en: "Those items have already gone to the station.",
    es: "Esos artículos ya se han enviado a la estación.",
    "ca-ES": "Els plats ja s’han enviat a l’estació.",
    "gl-ES": "Eses pratos xa se enviaron á estación.",
  },
  "group.line_cancelled": {
    "eu-ES": "Elementu hori bertan behera utzi da eta ez dago zer bidali.",
    en: "That item has been cancelled, so there is nothing to send.",
    es: "Ese artículo se ha cancelado, así que no hay nada que enviar.",
    "ca-ES": "El plat s’ha cancel·lat i no es pot enviar.",
    "gl-ES": "Ese prato está cancelado e xa non se pode enviar.",
  },
  "group.not_waiting": {
    "eu-ES": "Bidaltzeko hurrengo taldea soilik atzera daiteke.",
    en: "Only the next group to fire can be snoozed.",
    es: "Solo se puede posponer el siguiente grupo por marchar.",
    "ca-ES": "Només es pot ajornar el següent grup de plats pendent d’enviar.",
    "gl-ES": "Só se pode adiar a seguinte quenda de pratos que está por enviar.",
  },
  "group.not_found": {
    "eu-ES": "Elementu horiek jada ez daude mahai honetan.",
    en: "Those items are no longer on this table.",
    es: "Esos artículos ya no están en esta mesa.",
    "ca-ES": "Els plats ja no són en aquesta taula.",
    "ca-ES-valencia": "Els plats ja no estan en esta taula.",
    "gl-ES": "Eses pratos xa non están nesta mesa.",
  },
  "group.held_leaves_party": {
    "eu-ES": "Zain dauden elementuak ezin dira mostradorera eraman taldea bidali arte.",
    en: "Items still on hold cannot move to the counter until their group is fired.",
    es: "Los artículos en espera no se pueden pasar al mostrador hasta que se marche su grupo.",
    "ca-ES":
      "Els plats en espera no es poden moure al taulell mentre el seu grup estigui pendent d’enviar.",
    "ca-ES-valencia":
      "Els plats en espera no es poden moure al taulell mentre el seu grup estiga pendent d’enviar.",
    "gl-ES":
      "Non se poden mover ao mostrador os pratos en espera ata que se envíe a súa quenda de pratos.",
  },
  "group.line_held": {
    "eu-ES": "Elementu hau zain dago eta oraindik ezin da bidali edo zerbitzatu",
    en: "This item is on hold and cannot be sent or served yet",
    es: "Este artículo está en espera y todavía no se puede enviar ni servir",
    "ca-ES": "El plat està en espera i encara no es pot enviar ni servir.",
    "gl-ES": "Este prato está en espera e aínda non se pode enviar nin servir.",
  },
  "deferred_close.ineligible": {
    "eu-ES":
      "Kontu hau ezin da ordainketa geroratu gisa itxi. Ordaindu, aldatu edo baliogabetu da dagoeneko, edo ez dago ezer zor",
    en: "This bill can't be closed as a deferred payment: it has already been paid, changed or cancelled, or owes nothing",
    es: "Esta cuenta no se puede cerrar como pago aplazado: ya se ha pagado, modificado o anulado, o no debe nada",
    "ca-ES":
      "No es pot tancar el compte com a pagament ajornat si ja s’ha pagat, modificat o anul·lat, o si no queda res per pagar.",
    "gl-ES":
      "Non se pode pechar esta conta como pagamento aprazado. Xa se pagou, cambiou ou se anulou, ou non queda nada por pagar.",
  },
  "deferred_close.conflict": {
    "eu-ES": "Kontu honen guztizkoa edo faktura aldatu da leiho hau ireki duzunetik.",
    en: "This bill's total or invoice changed since you opened this window.",
    es: "El total o la factura de esta cuenta han cambiado desde que abriste esta ventana.",
    "ca-ES": "El total o la factura del compte ha canviat des que has obert la finestra.",
    "gl-ES": "Cambiou o total ou a factura da conta desde que abriches esta xanela.",
  },
  "submission.id_reused": {
    "eu-ES": "Ezin izan da eskaera hau lehen bidalitakoarekin lotu.",
    en: "This request could not be matched to what was sent before.",
    es: "Esta petición no coincide con la que se envió antes.",
    "ca-ES": "La sol·licitud no coincideix amb la que es va enviar abans.",
    "ca-ES-valencia": "La sol·licitud no coincidix amb la que es va enviar abans.",
    "gl-ES": "Esta solicitude non coincide coa que se enviou antes.",
  },
  "draft.taken_over": {
    "eu-ES": "Eskaera hau beste norbaitena da.",
    en: "This order belongs to someone else.",
    es: "Este pedido es de otra persona.",
    "ca-ES": "Aquesta comanda és d’una altra persona.",
    "ca-ES-valencia": "Esta comanda és d’una altra persona.",
    "gl-ES": "Este pedido é doutra persoa.",
  },
  "draft.already_submitted": {
    "eu-ES": "Eskaera hau jada bidali da.",
    en: "This order has already been sent.",
    es: "Este pedido ya se ha enviado.",
    "ca-ES": "La comanda ja s’ha enviat.",
    "gl-ES": "O pedido xa se enviou.",
  },
  "draft.out_of_date": {
    "eu-ES": "Eskaera hau aldatu egin da ireki zenuenetik.",
    en: "This order has changed since you opened it.",
    es: "Este pedido ha cambiado desde que lo abriste.",
    "ca-ES": "Aquesta comanda ha canviat des que l’has oberta.",
    "ca-ES-valencia": "Esta comanda ha canviat des que l’has oberta.",
    "gl-ES": "Este pedido cambiou desde que o abriches.",
  },
  "draft.not_found": {
    "eu-ES": "Bidali gabeko eskaera hau jada ez dago mahai honetan.",
    en: "This unsent order is no longer on this table.",
    es: "Este pedido sin enviar ya no está en esta mesa.",
    "ca-ES": "Aquesta comanda sense enviar ja no és en aquesta taula.",
    "ca-ES-valencia": "Esta comanda sense enviar ja no està en esta taula.",
    "gl-ES": "O pedido sen enviar xa non está nesta mesa.",
  },
  "bill.payments_received": {
    "eu-ES": "Kontu honetan ordainketak egin dira eta ezin da beste kontu batekin batu.",
    en: "This bill has taken payments, so it cannot be merged into another bill.",
    es: "Esta cuenta ya ha recibido pagos, por lo que no se puede añadir a otra cuenta.",
    "ca-ES": "El compte ja ha rebut pagaments i no es pot afegir a un altre compte.",
    "gl-ES": "Esta conta xa recibiu pagamentos e non se pode xuntar con outra.",
  },
  "bill.not_empty": {
    "eu-ES": "Kontu honi platerak gehitu zaizkio eta ezin da hutsik balego bezala itxi.",
    en: "Dishes were added to this bill, so it cannot be closed as empty.",
    es: "Se han añadido platos a esta cuenta, así que no se puede cerrar como vacía.",
    "ca-ES": "S’han afegit plats al compte i no es pot tancar com a buit.",
    "gl-ES": "Engadíronse pratos a esta conta e xa non se pode pechar como baleira.",
  },
  "bill.last_bill": {
    "eu-ES": "Hau da orain mahaiaren kontu bakarra eta irekita jarraituko du.",
    en: "This is now the table's only bill, so it stays open.",
    es: "Ahora es la única cuenta de la mesa, así que sigue abierta.",
    "ca-ES": "El compte és l’únic de la taula i continua obert.",
    "gl-ES": "Agora é a única conta da mesa e segue aberta.",
  },
  "bill.merge_invoice_choice_required": {
    "eu-ES": "Kontuen fakturazio-datuak aldatu dira.",
    en: "The bills' invoice details have changed.",
    es: "Los datos de factura de las cuentas han cambiado.",
    "ca-ES": "Han canviat les dades de facturació dels comptes.",
    "gl-ES": "Cambiaron os datos de facturación das contas.",
  },
  "bill.original_discounts_choice_required": {
    "eu-ES": "Kontuak aldatu dira.",
    en: "The bills have changed.",
    es: "Las cuentas han cambiado.",
    "ca-ES": "Els comptes han canviat.",
    "gl-ES": "As contas cambiaron.",
  },
  "working_order.not_placed": {
    "eu-ES": "Kontu hau jada ez dago ordainketaren zain",
    en: "This bill is no longer waiting for payment",
    es: "Esta cuenta ya no está pendiente de cobro",
    "ca-ES": "El compte ja no està pendent de cobrament.",
    "gl-ES": "Esta conta xa non está pendente de cobro",
  },
  "series.no_corrective_for_node": {
    "eu-ES":
      "Waitronek ezin izan du faktura sinplifikatuaren zuzenketa erregistratu. Waitronen akatsa da.",
    en: "Waitron could not record the correction to the simplified invoice. This is a fault in Waitron.",
    es: "Waitron no ha podido registrar la corrección de la factura simplificada. Es un fallo de Waitron.",
    "ca-ES":
      "Waitron no ha pogut registrar la correcció de la factura simplificada. És un error de Waitron.",
    "ca-ES-valencia":
      "Waitron no ha pogut registrar la correcció de la factura simplificada. És un error de Waitron.",
    "gl-ES":
      "Waitron non puido rexistrar a corrección da factura simplificada. É un fallo de Waitron.",
  },
  "sale.total_exceeds_simplified_limit": {
    "eu-ES": "Eskaera honek faktura sinplifikatuaren muga gainditzen du.",
    en: "This order is over the limit for a simplified invoice.",
    es: "Este pedido supera el límite de una factura simplificada.",
    "ca-ES": "La comanda supera el límit d’una factura simplificada.",
    "gl-ES": "Este pedido supera o límite dunha factura simplificada.",
  },
  "sale.full_invoice_unavailable": {
    "eu-ES": "Ordainketa honekin ezin da faktura osoa jaulki.",
    en: "This payment cannot issue a full invoice.",
    es: "Este cobro no puede emitir una factura completa.",
    "ca-ES": "No es pot emetre una factura completa per aquest pagament.",
    "ca-ES-valencia": "No es pot emetre una factura completa per a este pagament.",
    "gl-ES": "Este pagamento non pode emitir unha factura completa.",
  },
  "receipt.not_printed": {
    "eu-ES": "Jatorrizkoa ez da oraindik inprimatzen amaitu.",
    en: "The original has not finished printing.",
    es: "El original aún no ha terminado de imprimirse.",
    "ca-ES": "El tiquet original encara no s’ha acabat d’imprimir.",
    "gl-ES": "O tícket orixinal aínda non se acabou de imprimir.",
  },
  "receipt.no_printer": {
    "eu-ES": "Gailu honek ez du kopia inprimatzeko tiket-inprimagailurik esleituta eta aktibatuta.",
    en: "This device has no receipt printer assigned and switched on to print a copy.",
    es: "Este dispositivo no tiene ninguna impresora de tickets asignada y activada para imprimir la copia.",
    "ca-ES":
      "El dispositiu no té cap impressora de tiquets assignada i encesa per imprimir la còpia.",
    "ca-ES-valencia":
      "El dispositiu no té cap impressora de tiquets assignada i encesa per a imprimir la còpia.",
    "gl-ES":
      "Este dispositivo non ten ningunha impresora de tíckets asignada e activada para imprimir a copia.",
  },
  "receipt.printer_unavailable": {
    "eu-ES": "Tiket-inprimagailu hori ez dago erabilgarri.",
    en: "That receipt printer is unavailable.",
    es: "Esa impresora de tickets no está disponible.",
    "ca-ES": "La impressora de tiquets no està disponible.",
    "gl-ES": "A impresora de tíckets non está dispoñible.",
  },
  "fiscal.taxpayer_domicile_missing": {
    "eu-ES": "Negozioaren zerga-helbidea falta da eta ezin da faktura osorik jaulki edo zuzendu.",
    en: "The business's registered address is missing, so a full invoice cannot be issued or corrected.",
    es: "Falta el domicilio fiscal del negocio, así que no se puede emitir ni corregir una factura completa.",
    "ca-ES":
      "Falta el domicili fiscal del negoci. No es pot emetre ni corregir una factura completa.",
    "gl-ES":
      "Falta o domicilio fiscal do negocio. Non se pode emitir nin corrixir unha factura completa.",
  },
  "invoice.recipient_invalid": {
    "eu-ES": "Bezeroaren fakturazio-datuak ez dira baliozkoak.",
    en: "The customer's invoice details are invalid.",
    es: "Los datos de facturación del cliente no son válidos.",
    "ca-ES": "Les dades de facturació del client no són vàlides.",
    "gl-ES": "Os datos de facturación do cliente non son válidos.",
  },
  "invoice_delivery.active": {
    "eu-ES": "Faktura hau bidaltzeko zain dago dagoeneko.",
    en: "This invoice is already waiting for delivery.",
    es: "Esta factura ya está pendiente de entrega.",
    "ca-ES": "La factura ja està pendent de lliurament.",
    "gl-ES": "Esta factura xa está pendente de entrega.",
  },
  "invoice_delivery.receipt_invalid": {
    "eu-ES": "Jatorrizko tiket hori ezin da inprimatu.",
    en: "That original receipt cannot be printed.",
    es: "No se puede imprimir ese ticket original.",
    "ca-ES": "No es pot imprimir el tiquet original.",
    "gl-ES": "Non se pode imprimir ese tícket orixinal.",
  },
  "invoice_delivery.printer_invalid": {
    "eu-ES": "Faktura-inprimagailu hori ez dago erabilgarri.",
    en: "That invoice printer is unavailable.",
    es: "Esa impresora de facturas no está disponible.",
    "ca-ES": "La impressora de factures no està disponible.",
    "gl-ES": "A impresora de facturas non está dispoñible.",
  },
  "invoice_delivery.not_found": {
    "eu-ES": "Bidalketa hori jada ez dago faktura honetan.",
    en: "That delivery is no longer on this invoice.",
    es: "Esa entrega ya no figura en esta factura.",
    "ca-ES": "El lliurament ja no consta a la factura.",
    "ca-ES-valencia": "El lliurament ja no consta en la factura.",
    "gl-ES": "Esa entrega xa non figura nesta factura.",
  },
  "invoice_delivery.full_invoice_required": {
    "eu-ES": "Horrela faktura oso bat baino ezin da bidali.",
    en: "Only a full invoice can be sent this way.",
    es: "Solo una factura completa se puede enviar así.",
    "ca-ES": "Només les factures completes es poden enviar d’aquesta manera.",
    "ca-ES-valencia": "Només les factures completes es poden enviar d’esta manera.",
    "gl-ES": "Só se pode enviar así unha factura completa.",
  },
  "invoice_delivery.corrective_only": {
    "eu-ES": "«Kontuak» ataletik ezin da faktura hau posta elektronikoz bidali.",
    en: "This invoice cannot be emailed from Bills.",
    es: "No se puede enviar esta factura por correo desde Cuentas.",
    "ca-ES": "No es pot enviar la factura per correu electrònic des de «Comptes».",
    "ca-ES-valencia": "No es pot enviar la factura per correu electrònic des de «Comptes».",
    "gl-ES": "Non se pode enviar esta factura por correo electrónico desde «Contas».",
  },
  "invoice_delivery.receipt_unavailable": {
    "eu-ES":
      "Gailu honek ez du faktura inprimatzeko tiket-inprimagailurik esleituta eta aktibatuta.",
    en: "No receipt printer is assigned and switched on for this device to print the invoice on.",
    es: "Este dispositivo no tiene ninguna impresora de tickets asignada y activada para imprimir la factura.",
    "ca-ES":
      "El dispositiu no té cap impressora de tiquets assignada i encesa per imprimir la factura.",
    "ca-ES-valencia":
      "El dispositiu no té cap impressora de tiquets assignada i encesa per a imprimir la factura.",
    "gl-ES":
      "Este dispositivo non ten ningunha impresora de tíckets asignada e activada para imprimir a factura.",
  },
  "print_job.sale_payload_expired": {
    "eu-ES": "Tiket edo faktura hau inprimatzeko gordetako datuak astebete igarota ezabatu ziren.",
    en: "The saved print data for this receipt or invoice was removed after a week.",
    es: "Los datos de impresión de este ticket o factura se eliminaron al cabo de una semana.",
    "ca-ES":
      "Les dades d’impressió del tiquet o de la factura es van eliminar al cap d’una setmana.",
    "gl-ES": "Os datos de impresión deste tícket ou factura borráronse ao cabo dunha semana.",
  },
  "print_job.not_resendable": {
    "eu-ES": "Jatorrizko tiketa ezin da orain berriro inprimatu.",
    en: "The original receipt cannot be printed again now.",
    es: "Ahora no se puede volver a imprimir el ticket original.",
    "ca-ES": "Ara no es pot tornar a imprimir el tiquet original.",
    "gl-ES": "Agora non se pode volver imprimir o tícket orixinal.",
  },
  "invoice_delivery.email_unavailable": {
    "eu-ES": "Waitron zerbitzari honetatik ezin da faktura hau posta elektronikoz bidali.",
    en: "This invoice can't be emailed from this box.",
    es: "Esta factura no se puede enviar por correo desde este servidor.",
    "ca-ES": "No es pot enviar la factura per correu electrònic des d’aquest servidor.",
    "ca-ES-valencia": "No es pot enviar la factura per correu electrònic des d’este servidor.",
    "gl-ES": "Non se pode enviar por correo.",
  },
  "invoice.choice_locked": {
    "eu-ES":
      "Kontu honen faktura mota ezin da jada aldatu. Tiketa jaulki da edo faktura osoa aukeratu da eta ordainketa bat jaso da dagoeneko.",
    en: "This bill's invoice type can no longer change: its receipt has been issued, or it is set to a full invoice and has already taken a payment.",
    es: "El tipo de factura de esta cuenta ya no se puede cambiar: ya se emitió su ticket, o tiene factura completa y ya se ha cobrado un pago.",
    "ca-ES":
      "Ja no es pot canviar el tipus de factura del compte: el tiquet ja s’ha emès o el compte amb factura completa ja té un pagament.",
    "ca-ES-valencia":
      "Ja no es pot canviar el tipus de factura del compte: el tiquet ja s’ha emés o el compte amb factura completa ja té un pagament.",
    "gl-ES":
      "Xa non se pode cambiar o tipo de factura desta conta. Xa se emitiu o tícket ou xa se cobrou un pagamento cunha factura completa seleccionada.",
  },
  "invoice.choice_changed": {
    "eu-ES": "Kontu honen faktura aldatu da. Ez da ezer kobratu edo inprimatu.",
    en: "This bill's invoice has changed, so nothing was taken or printed.",
    es: "La factura de esta cuenta ha cambiado, así que no se ha cobrado ni impreso nada.",
    "ca-ES": "La factura del compte ha canviat. No s’ha cobrat ni imprès res.",
    "ca-ES-valencia": "La factura del compte ha canviat. No s’ha cobrat ni imprés res.",
    "gl-ES": "Cambiou a factura da conta. Non se cobrou nin se imprimiu nada.",
  },
  "invoice_correction.not_settled": {
    "eu-ES":
      "Kontu hau ez dago guztiz ordainduta oraindik eta haren tiketean ezin da plateren dirua edo bestelako zenbatekorik itzuli.",
    en: "This bill is not fully paid yet, so dishes or goodwill cannot be refunded from its receipt.",
    es: "Esta cuenta aún no está pagada del todo, así que no se puede devolver desde su ticket dinero de platos o por cortesía.",
    "ca-ES":
      "El compte encara no s’ha pagat del tot. No es poden retornar diners del tiquet pels plats o per cortesia.",
    "gl-ES":
      "A conta aínda non está pagada de todo. Non se poden devolver cartos do tícket por pratos ou por cortesía.",
  },
  "invoice_correction.already_open": {
    "eu-ES": "Tiket honetan itzulketa bat abian da dagoeneko.",
    en: "A refund on this receipt is already under way.",
    es: "Ya hay una devolución en curso en este ticket.",
    "ca-ES": "Ja hi ha una devolució en curs per a aquest tiquet.",
    "ca-ES-valencia": "Ja hi ha una devolució en curs per a este tiquet.",
    "gl-ES": "Xa hai unha devolución en curso neste tícket.",
  },
  "invoice_correction.not_open": {
    "eu-ES": "Itzulketa hau amaitu da dagoeneko.",
    en: "This refund has already ended.",
    es: "Esta devolución ya ha terminado.",
    "ca-ES": "La devolució ja s’ha acabat.",
    "gl-ES": "Esta devolución xa rematou.",
  },
  "invoice_correction.not_found": {
    "eu-ES": "Itzulketa hau jada ez dago.",
    en: "This refund no longer exists.",
    es: "Esta devolución ya no existe.",
    "ca-ES": "La devolució ja no existeix.",
    "ca-ES-valencia": "La devolució ja no existix.",
    "gl-ES": "Esta devolución xa non existe.",
  },
  "invoice_correction.leg_too_large": {
    "eu-ES": "Itzultzeko geratzen dena baino gehiago da.",
    en: "That is more than is left to refund.",
    es: "Es más de lo que queda por devolver.",
    "ca-ES": "L’import supera el que queda per retornar.",
    "gl-ES": "O importe supera o que queda por devolver.",
  },
  "invoice_correction.own_money_left": {
    "eu-ES": "Kontuaren beraren ordainketetan {money} geratzen dira oraindik.",
    en: "The bill's own payments still hold {money}.",
    es: "Los pagos de la propia cuenta aún tienen {money}.",
    "ca-ES": "Dels pagaments del compte encara queden {money} per retornar.",
    "gl-ES": "Aínda quedan {money} por devolver dos pagamentos da conta.",
  },
  "invoice_correction.advance_money_left": {
    "eu-ES": "Lehenik kendutako {invoiceNumber} aurrerakinean {money} geratzen dira oraindik.",
    en: "The advance payment {invoiceNumber}, taken off first, still holds {money}.",
    es: "El pago a cuenta {invoiceNumber}, descontado antes, aún tiene {money}.",
    "ca-ES":
      "Del pagament a compte {invoiceNumber}, que s’ha descomptat primer, encara queden {money} per retornar.",
    "gl-ES":
      "Aínda quedan {money} por devolver do pagamento a conta {invoiceNumber}, que se descontou primeiro.",
  },
  "invoice_correction.nothing_back": {
    "eu-ES": "Ez da ezer itzuli oraindik eta ez dago zer erregistratu.",
    en: "Nothing has been refunded yet, so there is nothing to record.",
    es: "Aún no se ha devuelto dinero, así que no hay nada que registrar.",
    "ca-ES": "Encara no s’ha retornat cap import i no hi ha res per registrar.",
    "ca-ES-valencia": "Encara no s’ha retornat cap import i no hi ha res per a registrar.",
    "gl-ES": "Aínda non se devolveu ningún importe. Non hai nada que rexistrar.",
  },
  "invoice_correction.still_correctable": {
    "eu-ES": "Itzulketa bat egin da eta oraindik erregistra daiteke.",
    en: "A refund was made and can still be recorded.",
    es: "Ya se ha devuelto dinero y aún se puede registrar.",
    "ca-ES": "Ja s’han retornat diners i encara es pot registrar la devolució.",
    "gl-ES": "Xa se fixo unha devolución e aínda se pode rexistrar.",
  },
  "invoice_correction.cash_short": {
    "eu-ES": "Kontu honetako eskudiruzko ordainketetan hori baino gutxiago geratzen da.",
    en: "This bill's cash payments hold less than that.",
    es: "Los pagos en efectivo de esta cuenta no llegan a ese importe.",
    "ca-ES": "Els pagaments en efectiu del compte no arriben a aquest import.",
    "ca-ES-valencia": "Els pagaments en efectiu del compte no arriben a este import.",
    "gl-ES": "Os pagamentos en efectivo desta conta non chegan a ese importe.",
  },
  "invoice_correction.cash_route_only": {
    "eu-ES": "Itzulketa hau ezin da hemen eskudirutan egin.",
    en: "This refund cannot be paid in cash here.",
    es: "Aquí no se puede hacer esta devolución en efectivo.",
    "ca-ES": "Aquí no es pot fer la devolució en efectiu.",
    "ca-ES-valencia": "Ací no es pot fer la devolució en efectiu.",
    "gl-ES": "Aquí non se pode facer esta devolución en efectivo.",
  },
  "invoice_correction.split_changed": {
    "eu-ES": "BEZaren banaketa aldatu da erakutsi zenetik.",
    en: "The VAT split has changed since it was shown.",
    es: "El desglose del IVA ha cambiado desde que se mostró.",
    "ca-ES": "El desglossament de l’IVA ha canviat des que s’ha mostrat.",
    "gl-ES": "Cambiou a desagregación do IVE desde que se mostrou.",
  },
  "customer_change.give_back_open": {
    "eu-ES": "Faktura honetan itzulketa bat abian da oraindik.",
    en: "A refund on this invoice is still under way.",
    es: "Aún se está devolviendo dinero de esta factura.",
    "ca-ES": "Encara hi ha una devolució en curs per a aquesta factura.",
    "ca-ES-valencia": "Encara hi ha una devolució en curs per a esta factura.",
    "gl-ES": "Aínda hai unha devolución en curso nesta factura.",
  },
  "customer_change.unanswered": {
    "eu-ES": "Ogasunak oraindik ez du faktura honi buruz erantzun.",
    en: "The tax agency has not answered about this invoice yet.",
    es: "Hacienda todavía no ha respondido sobre esta factura.",
    "ca-ES": "Hisenda encara no ha respost sobre aquesta factura.",
    "ca-ES-valencia": "Hisenda encara no ha respost sobre esta factura.",
    "gl-ES": "Facenda aínda non respondeu sobre esta factura.",
  },
  "sale.customer_unchanged": {
    "eu-ES": "Datu horiek bat datoz fakturakoekin eta ez da dokumenturik jaulki.",
    en: "These details match the invoice, so nothing was issued.",
    es: "Estos datos coinciden con los de la factura, así que no se ha emitido nada.",
    "ca-ES": "Les dades coincideixen amb les de la factura. No s’ha emès cap document.",
    "ca-ES-valencia": "Les dades coincidixen amb les de la factura. No s’ha emés cap document.",
    "gl-ES": "Os datos coinciden cos da factura. Non se emitiu ningún documento.",
  },
  "invoice_correction.refund_pending": {
    "eu-ES":
      "Kontu honetako txartel bidezko itzulketa bat txartel-enpresaren erantzunaren zain dago oraindik.",
    en: "A card refund of this bill is still waiting for the card company's answer.",
    es: "Una devolución a tarjeta de esta cuenta aún espera la respuesta de la compañía de la tarjeta.",
    "ca-ES":
      "La devolució amb targeta del compte encara està pendent de resposta del proveïdor de la targeta.",
    "gl-ES": "Unha devolución con tarxeta desta conta segue á espera do provedor da tarxeta.",
  },
  "invoice_correction.money_short": {
    "eu-ES": "Kontu honetako ordainketetatik itzultzeko geratzen dena baino gehiago da.",
    en: "That is more than is left to refund from this bill's payments.",
    es: "Es más de lo que queda por devolver de los pagos de esta cuenta.",
    "ca-ES": "L’import supera el que queda per retornar dels pagaments del compte.",
    "gl-ES": "O importe supera o que queda por devolver dos pagamentos desta conta.",
  },
  "invoice_correction.chain_unsound": {
    "eu-ES":
      "Waitron zerbitzariko tiket- eta faktura-erregistroak egiaztatu behar dira. Orain ezin da plateren dirua edo bestelako zenbatekorik itzuli, ezta itzulketa erregistratu ere.",
    en: "Dishes or goodwill cannot be refunded or recorded now because the box's receipt and invoice records need checking.",
    es: "Ahora no se puede devolver ni registrar dinero de platos o por cortesía porque hay que revisar los registros de tickets y facturas del servidor.",
    "ca-ES":
      "Ara no es poden retornar ni registrar diners pels plats o per cortesia perquè cal revisar els registres de tiquets i factures del servidor.",
    "gl-ES":
      "Agora non se poden devolver nin rexistrar cartos por pratos ou por cortesía porque os rexistros de tíckets e facturas do servidor están pendentes de revisión.",
  },
  "sale.correction_amount_invalid": {
    "eu-ES":
      "Zenbatekoak zero baino handiagoa izan behar du eta ezin du gainditu tiket honetan aukeratutako platerengatik edo bestelako zenbateko gisa itzultzeko geratzen dena.",
    en: "Enter an amount above zero and no more than is left to refund on this receipt for the dishes chosen or as goodwill.",
    es: "Escribe un importe mayor que cero y no superior a lo que queda por devolver en este ticket por los platos elegidos o por cortesía.",
    "ca-ES":
      "L’import de la devolució ha de ser superior a zero i no pot superar el que queda per retornar al tiquet pels plats seleccionats o per cortesia.",
    "ca-ES-valencia":
      "L’import de la devolució ha de ser superior a zero i no pot superar el que queda per retornar en el tiquet pels plats seleccionats o per cortesia.",
    "gl-ES":
      "O importe da devolución debe ser maior ca cero e non pode superar o que queda por devolver neste tícket polos pratos escollidos ou por cortesía.",
  },
  "sale.correction_scope_invalid": {
    "eu-ES": "Aukeratutako platerak ez daude tiket honetan.",
    en: "The dishes chosen are not on this receipt.",
    es: "Los platos elegidos no están en este ticket.",
    "ca-ES": "Els plats seleccionats no consten al tiquet.",
    "ca-ES-valencia": "Els plats seleccionats no consten en el tiquet.",
    "gl-ES": "Os pratos escollidos non figuran neste tícket.",
  },
  "give_back.items_missing": {
    en: "The items on this receipt or invoice are missing, so the refund cannot be recorded.",
    es: "Faltan los artículos de este ticket o factura, así que no se puede registrar la devolución.",
    "ca-ES": "Falten els articles d’aquest tiquet o factura i no es pot registrar la devolució.",
    "ca-ES-valencia":
      "Falten els articles d’este tiquet o factura i no es pot registrar la devolució.",
    "gl-ES":
      "Faltan os artigos deste tícket ou factura, polo que non se pode rexistrar a devolución.",
    "eu-ES": "Tiket edo faktura honetako elementuak falta dira eta ezin da itzulketa erregistratu.",
  },
  "sale.correction_history_unusable": {
    "eu-ES":
      "Ezin dira tiket edo faktura honen aurreko zuzenketak irakurri eta ezin da eskatu duzuna egin.",
    en: "The earlier corrections to this receipt or invoice cannot be read, so what you asked for cannot be done.",
    es: "No se pueden leer las correcciones anteriores de este ticket o factura, así que no se puede hacer lo que has pedido.",
    "ca-ES":
      "No s’ha pogut completar la sol·licitud perquè no es poden llegir les correccions anteriors del tiquet o de la factura.",
    "gl-ES":
      "Non se puido completar a solicitude porque non se poden ler as correccións anteriores deste tícket ou factura.",
  },
  "give_back.changed": {
    "eu-ES": "Tiket honetan itzul daitekeena aldatu da egiaztatu zenetik.",
    en: "What can be refunded on this receipt changed since it was checked.",
    es: "Lo que se puede devolver de este ticket cambió desde que se comprobó.",
    "ca-ES": "Ha canviat el que es pot retornar del tiquet des que es va comprovar.",
    "gl-ES": "Cambiou o que se pode devolver deste tícket desde que se comprobou.",
  },
  "give_back.refund_failed": {
    "eu-ES": "Txartel-enpresak ez du itzulketa egin eta diru hori ez da itzuli.",
    en: "The card company did not make the refund, so that money was not refunded.",
    es: "La compañía de la tarjeta no hizo la devolución, así que ese dinero no se ha devuelto.",
    "ca-ES": "El proveïdor de la targeta no ha fet la devolució. No s’ha retornat l’import.",
    "gl-ES": "O provedor da tarxeta non fixo a devolución. Non se devolveu ese importe.",
  },
  "give_back.paid_by_advance": {
    "eu-ES": "Hau {invoiceNumber} aurrerakinarekin ordaindu da.",
    en: "The advance payment {invoiceNumber} paid for this.",
    es: "El pago a cuenta {invoiceNumber} pagó esto.",
    "ca-ES": "El plat es va pagar a compte ({invoiceNumber}).",
    "gl-ES": "Este prato pagouse co pagamento a conta {invoiceNumber}.",
  },
  "give_back.overpaid_first": {
    "eu-ES":
      "Kontu honetan guztizkoa baino {money} gehiago ordaindu dira. Soberakin hori itzultzen da lehenik.",
    en: "This bill was paid {money} over its total; that overpayment comes back first.",
    es: "Esta cuenta se pagó con {money} de más; ese pago de más se devuelve primero.",
    "ca-ES": "Aquest compte es va pagar amb {money} de més; aquest excés es retorna primer.",
    "ca-ES-valencia": "Este compte es va pagar amb {money} de més; este excés es retorna primer.",
    "gl-ES": "Esta conta pagouse con {money} de máis; ese exceso devólvese primeiro.",
  },
  "give_back.failed": {
    "eu-ES": "Eragiketak huts egin du, saiatu berriro.",
    en: "Request unsuccessful, please try again.",
    es: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    "ca-ES": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
    "gl-ES": "Non se puido completar a solicitude. Téntao de novo.",
  },
  "sale.correction_not_admitted": {
    "eu-ES": "Faktura hau ezin da zuzendu.",
    en: "This invoice cannot be corrected.",
    es: "Esta factura no se puede corregir.",
    "ca-ES": "La factura no es pot corregir.",
    "gl-ES": "Non se pode corrixir esta factura.",
  },
  "sale.reissue_not_admitted": {
    "eu-ES": "Tiket hau ezin da faktura oso bihurtu.",
    en: "This receipt cannot be made a full invoice.",
    es: "Este ticket no se puede convertir en factura completa.",
    "ca-ES": "No es pot convertir el tiquet en factura completa.",
    "gl-ES": "Non se pode converter este tícket nunha factura completa.",
  },
  "fiscal.credit_not_admitted": {
    "eu-ES": "Tiket hau ezin da faktura oso bihurtu.",
    en: "This receipt cannot be made a full invoice.",
    es: "Este ticket no se puede convertir en factura completa.",
    "ca-ES": "No es pot convertir el tiquet en factura completa.",
    "gl-ES": "Non se pode converter este tícket nunha factura completa.",
  },
  "sale.correction_exceeds_total": {
    "eu-ES": "Itzulitako dirua kendu ondoren tiket honetan geratzen dena baino gehiago da.",
    en: "That is more than is left of this receipt after the money already refunded.",
    es: "Es más de lo que queda de este ticket después del dinero ya devuelto.",
    "ca-ES":
      "L’import supera el que queda per retornar del tiquet després de les devolucions ja fetes.",
    "gl-ES":
      "O importe supera o que queda por devolver deste tícket despois das devolucións xa feitas.",
  },
  "sale.correction_not_whole": {
    "eu-ES": "Faktura hau lanean ari zinela zuzendu da.",
    en: "This invoice was corrected while you were working.",
    es: "Esta factura se ha corregido mientras trabajabas.",
    "ca-ES": "La factura s’ha corregit mentre hi treballaves.",
    "gl-ES": "Esta factura corrixiuse mentres traballabas nela.",
  },
  "sale.correction_unsupported": {
    "eu-ES": "Salmenta-puntuko terminalak ezin du faktura hau horrela baliogabetu edo abonatu.",
    en: "The till cannot cancel or credit this invoice this way.",
    es: "La caja no puede anular ni abonar esta factura de esta forma.",
    "ca-ES": "La caixa no pot anul·lar ni abonar la factura d’aquesta manera.",
    "ca-ES-valencia": "La caixa no pot anul·lar ni abonar la factura d’esta manera.",
    "gl-ES": "Non se pode anular nin aboar esta factura deste xeito no punto de venda.",
  },
  "bill.presented": {
    "eu-ES": "Kontu hau ordaintzeko prest dago eta ezin da aldatu.",
    en: "This bill is ready for payment, so it cannot be changed.",
    es: "Esta cuenta ya está lista para cobrar, así que no se puede cambiar.",
    "ca-ES": "El compte està a punt per cobrar i ja no es pot canviar.",
    "ca-ES-valencia": "El compte està a punt per a cobrar i ja no es pot canviar.",
    "gl-ES": "Esta conta xa está lista para cobrar e non se pode cambiar.",
  },
  "working_order.not_open": {
    "eu-ES": "Kontu hau ez dago irekita. Aurkeztu, ordaindu edo baztertu egin da.",
    en: "This bill is no longer open: it has been presented, paid or discarded",
    es: "Esta cuenta ya no está abierta: se ha presentado, pagado o descartado",
    "ca-ES": "El compte ja no és obert: s’ha presentat, pagat o descartat",
    "gl-ES": "A conta xa non está aberta: presentouse, pagouse ou descartouse",
  },
  "working_order.already_collected": {
    "eu-ES": "Eskaera hau jada eman da",
    en: "This order has already been handed over",
    es: "Este pedido ya se ha entregado",
    "ca-ES": "La comanda ja s’ha lliurat",
    "gl-ES": "O pedido xa se entregou",
  },
  "working_order.not_settled": {
    "eu-ES": "Eskaera hau ezin da jada eman",
    en: "This order can no longer be handed over",
    es: "Este pedido ya no se puede entregar",
    "ca-ES": "La comanda ja no es pot lliurar",
    "gl-ES": "Este pedido xa non se pode entregar",
  },
  "ticket.not_fired": {
    "eu-ES": "Eskaera honetatik ez da ezer bidali partidara. Ez dago zer eman.",
    en: "Nothing on this order has gone to the station, so there is nothing to hand over",
    es: "Nada de este pedido ha ido a la estación, así que no hay nada que entregar",
    "ca-ES": "No s’ha enviat cap plat a l’estació i no hi ha res per lliurar",
    "gl-ES": "Non se enviou ningún prato á estación, polo que non hai nada que entregar",
  },
  "tab.not_open": {
    "eu-ES": "Kontu hori jada ez dago irekita.",
    en: "That bill is no longer open.",
    es: "Esa cuenta ya no está abierta.",
    "ca-ES": "El compte ja no és obert.",
    "gl-ES": "A conta xa non está aberta.",
  },
  "bill.paid": {
    "eu-ES": "Kontu hau itxita dago",
    en: "This bill is closed",
    es: "Esta cuenta ya está cerrada",
    "ca-ES": "El compte ja està tancat",
    "gl-ES": "A conta xa está pechada.",
  },
  "bill.other_party": {
    "eu-ES": "Kontu hori beste mahaikide batzuena da",
    en: "That bill belongs to other guests",
    es: "Esa cuenta es de otros clientes",
    "ca-ES": "El compte és d’uns altres comensals.",
    "gl-ES": "Esa conta é doutros clientes",
  },
  "bill.received_exceeds_total": {
    "eu-ES": "Kontuaren guztizkoa ordaindutakoa baino txikiagoa izango litzateke.",
    en: "The bill would owe less than has already been paid on it.",
    es: "La cuenta quedaría por debajo de lo que ya se ha pagado.",
    "ca-ES": "El compte quedaria per sota de l’import que ja s’ha pagat.",
    "ca-ES-valencia": "El compte quedaria per davall de l’import que ja s’ha pagat.",
    "gl-ES": "O total da conta quedaría por debaixo do xa pagado.",
  },
  "bill.below_advances": {
    "eu-ES":
      "Kontu honen zati bat bere tiket edo fakturarekin ordaindu da ({advances}) eta guztizkoa ezin da hori baino txikiagoa izan.",
    en: "Part of this bill was paid with its own receipt or invoice ({advances}), so it cannot come to less than that.",
    es: "Parte de esta cuenta se pagó con su propio ticket o factura ({advances}), así que no puede quedar por menos de eso.",
    "ca-ES":
      "Una part del compte ja s’ha pagat amb el seu propi tiquet o factura ({advances}). El total no pot quedar per sota d’aquest import.",
    "ca-ES-valencia":
      "Una part del compte ja s’ha pagat amb el seu propi tiquet o factura ({advances}). El total no pot quedar per davall d’este import.",
    "gl-ES":
      "Parte desta conta pagouse co seu propio tícket ou factura ({advances}). O total non pode quedar por debaixo dese importe.",
  },
  "bill.all_items_chosen": {
    "eu-ES": "Hauek dira kontu honetako elementu guztiak.",
    en: "These are all the items on this bill.",
    es: "Son todos los artículos de esta cuenta.",
    "ca-ES": "El compte només té aquests plats.",
    "ca-ES-valencia": "El compte només té estos plats.",
    "gl-ES": "Estes son todos os pratos desta conta.",
  },
  ...billSettlementMessages,
  "bill.overpaid": {
    "eu-ES": "Kontu honetan guztizkoa baino gehiago ordaindu da.",
    en: "This bill has been paid more than it comes to.",
    es: "Esta cuenta se ha pagado de más.",
    "ca-ES": "S’ha pagat més que el total del compte.",
    "gl-ES": "Nesta conta pagouse de máis.",
  },
  "bill.left_unpaid": {
    "eu-ES": "Kontu hau ordaindu gabe utzi dela erregistratu da. Mahaikideak joan dira",
    en: "This bill was recorded as left unpaid: its guests have gone",
    es: "Esta cuenta se registró como no pagada: los clientes se han ido",
    "ca-ES": "El compte s’ha registrat com a impagat perquè els clients han marxat.",
    "ca-ES-valencia": "El compte s’ha registrat com a impagat perquè els clients se n’han anat.",
    "gl-ES": "A conta rexistrouse como non pagada porque a clientela marchou.",
  },
  "bill.not_closed": {
    "eu-ES": "Kontu hau ez dago itxita",
    en: "This bill is not closed",
    es: "Esta cuenta no está cerrada",
    "ca-ES": "El compte no està tancat.",
    "gl-ES": "Esta conta non está pechada.",
  },
  "bill.reopened": {
    "eu-ES": "Kontu hau berriro ireki da",
    en: "This bill has been reopened",
    es: "Esta cuenta se ha reabierto",
    "ca-ES": "El compte s’ha reobert.",
    "gl-ES": "Reabriuse esta conta.",
  },
  "bill.reopened_away": {
    "eu-ES": "Kontu hau aurreko egun batekoa da eta ezin zaio plater edo gehigarririk gehitu.",
    en: "This bill is from an earlier day, so no dishes or extras can be added to it.",
    es: "Esta cuenta es de un día anterior, así que no se le pueden añadir platos ni extras.",
    "ca-ES": "El compte és d’un dia anterior i no s’hi poden afegir plats ni extres.",
    "gl-ES": "Esta conta é dun día anterior e non se lle poden engadir pratos nin extras.",
  },
  "bill.collection_cancelled": {
    en: en["counter.collection_cancelled"],
    es: es["counter.collection_cancelled"],
    "ca-ES": catalanOrderEntry["counter.collection_cancelled"],
    "gl-ES": galicianOrderEntry["counter.collection_cancelled"],
    "eu-ES": basqueFloor["counter.collection_cancelled"],
  },
  "bill.closed_at_zero": {
    "eu-ES": "Kontu hau zuzendu da eta orain guztizkoa zero da",
    en: "This bill was corrected to zero",
    es: "Esta cuenta se corrigió a cero",
    "ca-ES": "El compte s’ha corregit a zero.",
    "gl-ES": "Corrixiuse esta conta e o seu total quedou en cero.",
  },
  "bill.changed": {
    "eu-ES": "Beste norbaitek kontu hau aldatu du.",
    en: en["close_without_paying.changed"],
    es: es["close_without_paying.changed"],
    "ca-ES": "Una altra persona ha canviat aquest compte.",
    "ca-ES-valencia": "Una altra persona ha canviat este compte.",
    "gl-ES": "Outra persoa cambiou esta conta.",
  },
  "bill.changed_since_last_close": {
    "eu-ES": "Kontu hau aldatu egin da itxi zenetik",
    en: "This bill has changed since it was closed",
    es: "Esta cuenta ha cambiado desde que se cerró",
    "ca-ES": "El compte ha canviat des que es va tancar.",
    "gl-ES": "Esta conta cambiou desde que se pechou.",
  },
  "bill.dish_holds_goodwill": {
    "eu-ES":
      "Kontu honetako plater bati egindako itzulketa baten zati bat dagokio eta prezioa ezin da zati hori baino txikiagoa izan.",
    en: "A dish on this bill holds part of a refund already made, so its price cannot go below that part.",
    es: "Un plato de esta cuenta incluye parte de una devolución ya hecha, así que su precio no puede bajar de esa parte.",
    "ca-ES":
      "Un plat d’aquest compte inclou part d’una devolució ja feta. El seu preu no pot baixar d’aquesta part.",
    "ca-ES-valencia":
      "Un plat d’este compte inclou part d’una devolució ja feta. El seu preu no pot baixar d’esta part.",
    "gl-ES":
      "Un prato desta conta inclúe parte dunha devolución xa feita. O seu prezo non pode baixar desa parte.",
  },
  "bill.not_reopened": {
    "eu-ES": "Kontu hau ez da berriro ireki",
    en: "This bill has not been reopened",
    es: "Esta cuenta no se ha reabierto",
    "ca-ES": "El compte no s’ha reobert.",
    "gl-ES": "Esta conta non se reabriu.",
  },
  "bill.pay_before_send": {
    "eu-ES": "Eremu honetan ezin da eskaera hau kobratu aurretik bidali.",
    en: "This order cannot be sent before payment in this area.",
    es: "En esta zona, este pedido no se puede enviar antes del cobro.",
    "ca-ES": "En aquesta zona no es pot enviar la comanda abans de cobrar-la.",
    "ca-ES-valencia": "En esta zona no es pot enviar la comanda abans de cobrar-la.",
    "gl-ES": "Nesta zona non se pode enviar o pedido antes de cobralo.",
  },
  "bill.pay_or_remove_before_move": {
    "eu-ES": "Kontu hau ezin da lekuz aldatu ordaintzeko platerak dituen bitartean.",
    en: "This bill cannot be moved while it has dishes waiting for payment.",
    es: "Esta cuenta no se puede mover mientras tenga platos pendientes de cobro.",
    "ca-ES": "El compte no es pot moure mentre tingui plats pendents de cobrament.",
    "ca-ES-valencia": "El compte no es pot moure mentre tinga plats pendents de cobrament.",
    "gl-ES": "Esta conta non se pode mover mentres teña pratos pendentes de cobro.",
  },
  "bill.not_at_table": {
    "eu-ES": "Kontu hau ez dago mahai batean",
    en: "This bill is not at a table",
    es: "Esta cuenta no es de una mesa",
    "ca-ES": "El compte no correspon a cap taula.",
    "gl-ES": "Esta conta non é dunha mesa.",
  },
  "bill.not_issued": {
    "eu-ES": "Kontu honek oraindik ez du tiketik",
    en: "This bill has no receipt yet",
    es: "Esta cuenta aún no tiene ticket",
    "ca-ES": "El compte encara no té tiquet.",
    "gl-ES": "Esta conta aínda non ten tícket.",
  },
  "bill.unserved_dishes": {
    "eu-ES": "Kontu honetako plater batzuk ez daude zerbitzatu gisa markatuta.",
    en: "Some dishes on this bill are not marked served.",
    es: "Algunos platos de esta cuenta no están marcados como servidos.",
    "ca-ES": "Hi ha plats del compte que no consten com a servits.",
    "gl-ES": "Hai pratos da conta sen marcar como servidos.",
  },
  "fiscal.original_unanswered": {
    "eu-ES":
      "Tiket hau ezin da oraindik baliogabetu. Zerga Agentziaren erantzunaren zain dago edo agentziarako bidalketa etenda dago.",
    en: "This receipt cannot be cancelled yet. It is waiting for the tax agency's answer, or sending it to the agency is on hold.",
    es: "Este ticket aún no se puede anular. Está esperando la respuesta de la Agencia Tributaria o su envío está detenido.",
    "ca-ES":
      "Encara no es pot anul·lar el tiquet. Està pendent de resposta de l’Agència Tributària o té l’enviament aturat.",
    "ca-ES-valencia":
      "Encara no es pot anul·lar el tiquet. Està pendent de resposta de l’Agència Tributària o té l’enviament parat.",
    "gl-ES":
      "O tícket aínda non se pode anular. Está pendente da resposta da Axencia Tributaria ou o envío está en pausa.",
  },
  "fiscal.original_refused": {
    "eu-ES": "Zerga Agentziak tiket hau baztertu du eta ezin da baliogabetu.",
    en: "AEAT refused this receipt, so it cannot be cancelled.",
    es: "La AEAT rechazó este ticket, así que no se puede anular.",
    "ca-ES": "L’Agència Tributària ha rebutjat el tiquet i no es pot anul·lar.",
    "gl-ES": "A Axencia Tributaria rexeitou este tícket e non se pode anular.",
  },
  "meal_end.unserved_dishes": {
    "eu-ES": "Plater batzuk ez daude zerbitzatu gisa markatuta eta kontua ez da inprimatu.",
    en: "Some dishes are not marked as served, so the bill was not printed.",
    es: "Algunos platos no están marcados como servidos, así que no se ha impreso la cuenta.",
    "ca-ES": "El compte no s’ha imprès perquè hi ha plats que no s’han marcat com a servits.",
    "ca-ES-valencia":
      "El compte no s’ha imprés perquè hi ha plats que no s’han marcat com a servits.",
    "gl-ES": "Hai pratos sen marcar como servidos e non se imprimiu a conta.",
  },
  "meal_end.already_issued": {
    "eu-ES": "Kontu honek badu tiketa.",
    en: "This bill already has its receipt.",
    es: "Esta cuenta ya tiene su ticket.",
    "ca-ES": "Aquest compte ja té un tiquet.",
    "ca-ES-valencia": "Este compte ja té un tiquet.",
    "gl-ES": "Esta conta xa ten tícket.",
  },
  "meal_end.no_printer": {
    "eu-ES": "Gailu honek ez du tiket-inprimagailurik.",
    en: "This device has no receipt printer.",
    es: "Este dispositivo no tiene impresora de tickets.",
    "ca-ES": "Aquest dispositiu no té cap impressora de tiquets.",
    "ca-ES-valencia": "Este dispositiu no té cap impressora de tiquets.",
    "gl-ES": "Este dispositivo non ten impresora de tíckets.",
  },
  "meal_end.delivery_unavailable": {
    "eu-ES": "Faktura oso hau ezin da aukeratutako helmugara bidali.",
    en: "This full invoice cannot go where it was chosen to go.",
    es: "Esta factura completa no puede ir adonde se eligió.",
    "ca-ES": "No es pot enviar la factura completa pel mitjà seleccionat.",
    "gl-ES": "Non se pode enviar a factura completa polo medio escollido.",
  },
  "bill.nothing_outstanding": {
    "eu-ES": "Kontu honetan ez da ezer geratzen ordaintzeko.",
    en: "Nothing is left to pay on this bill.",
    es: "No queda nada por pagar en esta cuenta.",
    "ca-ES": "No queda res per pagar en el compte.",
    "gl-ES": "Non queda nada por pagar nesta conta.",
  },
  "bill.tip_not_allowed": {
    "eu-ES": "Lokal honek ez du eskupekorik onartzen.",
    en: "This venue does not take tips.",
    es: "Este local no acepta propinas.",
    "ca-ES": "L’establiment no accepta propines.",
    "gl-ES": "Este local non acepta propinas.",
  },
  "bill.allocation_changed": {
    "eu-ES": "Kontua aldatu da ordaintzen ari zinela.",
    en: "The bill changed while you were paying.",
    es: "La cuenta ha cambiado mientras cobrabas.",
    "ca-ES": "El compte ha canviat durant el cobrament.",
    "gl-ES": "A conta cambiou mentres cobrabas.",
  },
  "bill.payment_not_found": {
    "eu-ES": "Ordainketa hori jada ez dago kontu honetan.",
    en: "That payment is no longer on this bill.",
    es: "Ese pago ya no está en esta cuenta.",
    "ca-ES": "El pagament ja no consta al compte.",
    "ca-ES-valencia": "El pagament ja no consta en el compte.",
    "gl-ES": "Ese pagamento xa non figura nesta conta.",
  },
  "waiter_float.changed": {
    "eu-ES": "Zure funtsa aldatu da.",
    en: "Your float changed.",
    es: "Tu fondo de cambio ha cambiado.",
    "ca-ES": "El teu fons de canvi ha canviat.",
    "gl-ES": "O teu fondo de cambio cambiou.",
  },
  "waiter_float.count_started": {
    "eu-ES": "Funts honen zenbaketa bat gorde duzu dagoeneko.",
    en: "You already saved a count for this float.",
    es: "Ya guardaste el recuento de este fondo.",
    "ca-ES": "Ja has desat el recompte d’aquest fons de canvi.",
    "ca-ES-valencia": "Ja has guardat el recompte d’este fons de canvi.",
    "gl-ES": "Xa gardaches un reconto deste fondo.",
  },
  "waiter_float.settle_at_original_drawer": {
    "eu-ES": "Funts hau zenbaketa gorde zenuen tiraderan{printer} bakarrik kita daiteke.",
    en: "This float can only be settled at the drawer where you saved the count{printer}.",
    es: "Este fondo solo se puede liquidar en el cajón donde guardaste el recuento{printer}.",
    "ca-ES":
      "Aquest fons de canvi només es pot liquidar al calaix on vas desar el recompte{printer}.",
    "ca-ES-valencia":
      "Este fons de canvi només es pot liquidar en el calaix on vas guardar el recompte{printer}.",
    "gl-ES": "Este fondo só se pode liquidar no caixón onde gardaches o reconto{printer}.",
  },
  "tender.refund_exceeds_payment": {
    "eu-ES":
      "Ordainketa honetatik itzul daitekeena baino gehiago da. Eskupekoa bakarrik edo ordainketatik geratzen den guztiarekin batera itzultzen da",
    en: "That is more than can be refunded from this payment. A tip is refunded on its own, or with all the remaining payment",
    es: "Es más de lo que se puede devolver de este pago. La propina se devuelve sola o con todo lo que queda del pago",
    "ca-ES":
      "L’import supera el que es pot retornar del pagament. La propina es retorna per separat o amb tot el que queda del pagament.",
    "gl-ES":
      "O importe supera o que se pode devolver deste pagamento. A propina devólvese por separado ou con todo o que queda do pagamento.",
  },
  "tender.refund_exceeds_cancelled": {
    "eu-ES": "Itzulketa honek bertan behera utzitako plateren balioa gainditzen du",
    en: "This refund is more than the cancelled dishes' value",
    es: "Esta devolución supera el valor de los platos cancelados",
    "ca-ES": "L’import de la devolució supera el valor dels plats cancel·lats.",
    "gl-ES": "O importe da devolución supera o valor dos pratos cancelados.",
  },
  "tender.refund_needs_correction": {
    "eu-ES": "Diru hau itzultzean tiketean edo fakturan erregistratu behar da orain.",
    en: "This money now has to be recorded on the receipt or invoice as it is refunded.",
    es: "Este dinero ahora tiene que registrarse en el ticket o la factura al devolverse.",
    "ca-ES": "La devolució s’ha de registrar al tiquet o a la factura quan es faci.",
    "ca-ES-valencia": "La devolució s’ha de registrar en el tiquet o en la factura quan es faça.",
    "gl-ES": "A devolución ten que quedar rexistrada no tícket ou na factura cando se faga.",
  },
  "tender.refund_of_advance": {
    "eu-ES":
      "Tiket edo faktura hau{invoiceNumber} aurrerakina da eta ezin da orain bertatik plateren dirua edo bestelako zenbatekorik itzuli. Gehiegi ordaindutakoa itzul daiteke oraindik.",
    en: "This ticket or invoice{invoiceNumber} is an advance payment, so dishes or goodwill cannot be refunded from it now. Any extra paid on top can still be refunded.",
    es: "Este ticket o factura{invoiceNumber} es un pago a cuenta, así que ahora no se puede devolver desde él dinero de platos o por cortesía. Lo pagado de más, si lo hay, sí se puede devolver.",
    "ca-ES":
      "El tiquet o la factura{invoiceNumber} correspon a un pagament a compte. Ara no se’n poden retornar diners pels plats o per cortesia. L’import pagat de més, si n’hi ha, sí que es pot retornar.",
    "gl-ES":
      "Este tícket ou factura{invoiceNumber} corresponde a un pagamento a conta. Agora non se poden devolver desde el cartos por pratos ou por cortesía. O importe pagado de máis, se o hai, pódese devolver.",
  },
  "bill.refund_of_advance": {
    "eu-ES":
      "Aurrerakin honek bere tiketa edo faktura du{invoiceNumber} eta ez da kontutik itzultzen.",
    en: "This advance payment has its own ticket or invoice{invoiceNumber}, so it is not refunded from the bill.",
    es: "Este pago se cobró a cuenta y tiene su propio ticket o factura{invoiceNumber}, así que no se devuelve desde la cuenta.",
    "ca-ES":
      "El pagament es va cobrar a compte i té el seu propi tiquet o factura{invoiceNumber}. No es pot retornar des del compte.",
    "gl-ES":
      "Este pagamento a conta ten o seu propio tícket ou factura{invoiceNumber}. Non se pode devolver desde a conta.",
  },
  "advance.taken_off_final_invoice": {
    "eu-ES":
      "Kontuaren agiria{invoiceNumber}: aurrerakina kontutik kendu da eta tiket edo faktura honetatik ezin da plateren dirua edo bestelako zenbatekorik itzuli.",
    en: "This advance payment was taken off the bill{invoiceNumber}, so dishes or goodwill cannot be refunded from this ticket or invoice.",
    es: "Este pago a cuenta se descontó de la cuenta{invoiceNumber}, así que no se puede devolver desde este ticket o factura dinero de platos o por cortesía.",
    "ca-ES":
      "El pagament a compte s’ha descomptat del compte{invoiceNumber}. Des del tiquet o la factura no es poden retornar diners pels plats o per cortesia.",
    "gl-ES":
      "O pagamento a conta descontouse da conta{invoiceNumber}. Non se poden devolver cartos por pratos ou por cortesía desde este tícket ou factura.",
  },
  "advance.not_waiting": {
    "eu-ES": "Erreserba honen ordainketa jada ez dago zain.",
    en: "This booking's payment is no longer waiting.",
    es: "El pago de esta reserva ya no está pendiente.",
    "ca-ES": "El pagament de la reserva ja no està pendent.",
    "gl-ES": "O pagamento desta reserva xa non está pendente.",
  },
  "advance.exceeds_bill": {
    "eu-ES": "Erreserbaren ordainketa ({advances}) kontu hau ({mealTotal}) baino handiagoa da.",
    en: "The booking's payment ({advances}) is more than this bill ({mealTotal}).",
    es: "El pago de la reserva ({advances}) es mayor que esta cuenta ({mealTotal}).",
    "ca-ES": "El pagament de la reserva ({advances}) supera l’import del compte ({mealTotal}).",
    "gl-ES": "O pagamento da reserva ({advances}) supera o importe desta conta ({mealTotal}).",
  },
  "advance.keep_changed": {
    "eu-ES": "Erreserbaren ordainketan geratzen dena aldatu da.",
    en: "What stays on the booking's payment has changed.",
    es: "Lo que queda en el pago de la reserva ha cambiado.",
    "ca-ES": "L’import que queda al pagament de la reserva ha canviat.",
    "gl-ES": "Cambiou o importe que queda no pagamento da reserva.",
  },
  "advance.party_bill_open": {
    "eu-ES": "Mahai honetako beste kontu bat irekita dago oraindik.",
    en: "Another bill of this table is still open.",
    es: "Otra cuenta de esta mesa sigue abierta.",
    "ca-ES": "Encara hi ha un altre compte obert a la taula.",
    "gl-ES": "Hai outra conta aberta nesta mesa.",
  },
  "advance.correction_open": {
    "eu-ES":
      "Aurrerakina{invoiceNumber}: itzulketa bat abian dago. Bitartean, ezin da kontu hau inprimatu, ordaindu edo itxi.",
    en: "This bill cannot be printed, paid or closed while a refund on the advance payment{invoiceNumber} is under way.",
    es: "La cuenta no se puede imprimir, cobrar ni cerrar mientras siga en curso una devolución del pago a cuenta{invoiceNumber}.",
    "ca-ES":
      "El compte no es pot imprimir, cobrar ni tancar mentre hi hagi una devolució en curs del pagament a compte{invoiceNumber}.",
    "ca-ES-valencia":
      "El compte no es pot imprimir, cobrar ni tancar mentre hi haja una devolució en curs del pagament a compte{invoiceNumber}.",
    "gl-ES":
      "Non se pode imprimir, cobrar nin pechar a conta mentres haxa unha devolución en curso do pagamento a conta{invoiceNumber}.",
  },
  "tender.refunded_on_another_box": {
    "eu-ES":
      "Beste Waitron zerbitzari batek ordainketa honen itzulketa bat erregistratu du eta ezin da hemen itzuli.",
    en: "Another box recorded a refund of this payment, so it cannot be refunded here.",
    es: "Otro servidor registró una devolución de este pago, así que no se puede devolver aquí.",
    "ca-ES":
      "Un altre servidor va registrar una devolució d’aquest pagament i no es pot retornar aquí.",
    "ca-ES-valencia":
      "Un altre servidor va registrar una devolució d’este pagament i no es pot retornar ací.",
    "gl-ES":
      "Outro servidor rexistrou unha devolución deste pagamento e non se pode devolver aquí.",
  },
  "tender.refund_unavailable": {
    "eu-ES": "Ordainketa hau ezin da hemen itzuli.",
    en: "This payment cannot be refunded here.",
    es: "Este pago no se puede devolver aquí.",
    "ca-ES": "Aquí no es pot retornar el pagament.",
    "ca-ES-valencia": "Ací no es pot retornar el pagament.",
    "gl-ES": "Aquí non se pode devolver este pagamento.",
  },
  "tender.refund_not_found": {
    "eu-ES": "Ezin izan da itzulketa hori aurkitu",
    en: "That refund could not be found",
    es: "No se ha encontrado esa devolución",
    "ca-ES": "No s’ha trobat la devolució.",
    "gl-ES": "Non se atopou esa devolución.",
  },
  "payment.not_refundable": {
    "eu-ES": "Txartel bidezko ordainketa hau jada ezin da itzuli.",
    en: "This card payment can no longer be refunded.",
    es: "Este pago con tarjeta ya no se puede devolver.",
    "ca-ES": "El pagament amb targeta ja no es pot retornar.",
    "gl-ES": "Este pagamento con tarxeta xa non se pode devolver.",
  },
  "payment.refund_exceeds_capture": {
    "eu-ES": "Txartel bidezko ordainketa honetatik itzultzeko geratzen dena baino gehiago da.",
    en: "That is more than is left to refund on this card payment.",
    es: "Es más de lo que queda por devolver de este pago con tarjeta.",
    "ca-ES": "L’import supera el que queda per retornar del pagament amb targeta.",
    "gl-ES": "O importe supera o que queda por devolver deste pagamento con tarxeta.",
  },
  "authorization.not_permitted": {
    "eu-ES": "Ez duzu hori egiteko baimenik.",
    en: "You don't have permission to do that.",
    es: "No tienes permiso para hacer eso.",
    "ca-ES": "No tens permís per fer-ho.",
    "ca-ES-valencia": "No tens permís per a fer-ho.",
    "gl-ES": "Non tes permiso para facer iso.",
  },
  "bill.refund_in_progress": {
    "eu-ES":
      "Kontu honetako txartel bidezko itzulketa bat ordainketa-hornitzailearen zain dago oraindik.",
    en: "A card refund on this bill is still waiting for the card provider.",
    es: "Una devolución con tarjeta de esta cuenta sigue esperando al proveedor de pagos.",
    "ca-ES":
      "La devolució amb targeta del compte encara espera resposta del proveïdor de pagaments.",
    "gl-ES": "Unha devolución con tarxeta desta conta segue á espera do provedor de pagamentos.",
  },
  "reader.not_found": {
    "eu-ES": "Gailu honek ez du txartel-irakurgailurik erabilgarri.",
    en: "This device has no card reader it can use.",
    es: "Este dispositivo no tiene un lector de tarjetas que pueda usar.",
    "ca-ES": "El dispositiu no té cap lector de targetes disponible.",
    "gl-ES": "Este dispositivo non ten ningún lector de tarxetas que poida usar.",
  },
  "reader.provider_disconnected": {
    "eu-ES": "Txartel-irakurgailuaren ordainketa-hornitzailea ez dago konektatuta.",
    en: "The card reader's payment provider is not connected.",
    es: "El proveedor de pagos del lector no está conectado.",
    "ca-ES": "El proveïdor de pagaments del lector no està connectat.",
    "gl-ES": "O provedor de pagamentos do lector de tarxetas non está conectado.",
  },
  "visit.ended": {
    "eu-ES": "Bisita hau amaitu da.",
    en: "This visit has ended.",
    es: "Esta visita ha terminado.",
    "ca-ES": "Aquesta visita ha acabat.",
    "ca-ES-valencia": "Esta visita ha acabat.",
    "gl-ES": "Esta visita rematou.",
  },
  "order.not_waiting": {
    "eu-ES": "Eskaera hau jada ez dago onartzeko zain.",
    en: "This order is no longer waiting for approval.",
    es: "Este pedido ya no está pendiente de aprobación.",
    "ca-ES": "Aquesta comanda ja no està pendent d’aprovació.",
    "ca-ES-valencia": "Esta comanda ja no està pendent d’aprovació.",
    "gl-ES": "Este pedido xa non está pendente de aprobación.",
  },
  "order.changed": {
    "eu-ES": "Eskaera aldatu da.",
    en: "The order has changed.",
    es: "El pedido ha cambiado.",
    "ca-ES": "La comanda ha canviat.",
    "gl-ES": "O pedido cambiou.",
  },
  "bill.closed": {
    "eu-ES": "Kontu hau itxita dago.",
    en: "This bill is closed.",
    es: "Esta cuenta está cerrada.",
    "ca-ES": "Aquest compte està tancat.",
    "ca-ES-valencia": "Este compte està tancat.",
    "gl-ES": "Esta conta está pechada.",
  },
  "bill.payment_in_progress": {
    "eu-ES": "Kontu honetan txartel bidezko ordainketa bat dago martxan.",
    en: "A card payment is in progress on this bill.",
    es: "Hay un pago con tarjeta en curso en esta cuenta.",
    "ca-ES": "Hi ha un pagament amb targeta en curs en aquest compte.",
    "ca-ES-valencia": "Hi ha un pagament amb targeta en curs en este compte.",
    "gl-ES": "Hai un pagamento con tarxeta en curso nesta conta.",
  },
  "bill.limit_reached": {
    "eu-ES": "Kontua mugara iritsi da.",
    en: "The bill has reached its limit.",
    es: "La cuenta ha alcanzado su límite.",
    "ca-ES": "El compte ha arribat al límit.",
    "gl-ES": "A conta chegou ao límite.",
  },
  "table.not_open": {
    "eu-ES": "Mahai honetan ezin da linean eskatu.",
    en: "This table is closed to online orders.",
    es: "Esta mesa no admite pedidos en línea.",
    "ca-ES": "Aquesta taula no admet comandes en línia.",
    "ca-ES-valencia": "Esta taula no admet comandes en línia.",
    "gl-ES": "Esta mesa non admite pedidos en liña.",
  },
  "ordering.not_open": {
    "eu-ES": "Lineako eskaerak itxita daude.",
    en: "Online ordering is closed.",
    es: "Los pedidos en línea están cerrados.",
    "ca-ES": "Les comandes en línia estan tancades.",
    "gl-ES": "Os pedidos en liña están pechados.",
  },
  "table.seated": {
    "eu-ES": "Ez da eskaera bidali. Bezeroak ez du konturik aukeratu.",
    en: "Order not sent. The guest has not chosen a bill.",
    es: "Pedido no enviado. El cliente no ha elegido ninguna cuenta.",
    "ca-ES": "Comanda no enviada. El client no ha triat cap compte.",
    "ca-ES-valencia": "No s’ha enviat esta comanda. El client no ha triat cap compte.",
    "gl-ES": "Pedido non enviado. O cliente non escolleu ningunha conta.",
  },
  "table.guests_needed": {
    "eu-ES": "Mahaikide kopurua falta da.",
    en: "The number of guests is missing.",
    es: "Falta el número de comensales.",
    "ca-ES": "Falta el nombre de comensals.",
    "gl-ES": "Falta o número de comensais.",
  },
  "pass.invalid": {
    "eu-ES": "Bezeroaren mahairako esteka ez da baliozkoa.",
    en: "The guest’s table link is invalid.",
    es: "El enlace del cliente para esta mesa no es válido.",
    "ca-ES": "L’enllaç del client per a aquesta taula no és vàlid.",
    "ca-ES-valencia": "L’enllaç del client per a esta taula no és vàlid.",
    "gl-ES": "A ligazón do cliente para esta mesa non é válida.",
  },
  "order.payment_in_flight": {
    "eu-ES": "Eskaera honetan txartel bidezko ordainketa bat dago martxan.",
    en: "This order already has a card payment in progress.",
    es: "Este pedido ya tiene un cobro con tarjeta en curso.",
    "ca-ES": "La comanda ja té un pagament amb targeta en curs.",
    "gl-ES": "Este pedido xa ten un cobramento con tarxeta en curso.",
  },
  "order.dining_fixed": {
    "eu-ES": "Ezin da aukeratu hemen hartzeko ala eramateko den.",
    en: "You cannot choose eat here or take away for this order",
    es: "En este pedido no se puede elegir para tomar aquí o para llevar",
    "ca-ES": "No es pot triar entre menjar aquí i emportar-s’ho.",
    "ca-ES-valencia": "No es pot triar entre menjar ací i emportar-s’ho.",
    "gl-ES": "Non se pode escoller entre comer aquí ou levar.",
  },
  "order.dining_locked": {
    "eu-ES":
      "Eskaera sukaldera bidali da edo ordainketa bat egin da. Ezin da aldatu hemen hartzeko ala eramateko den. Pantailak salmenta modua erakusten du orain.",
    en: "This order has already gone to the kitchen or been paid, so it can no longer switch between eat here and take away. The screen now shows the way it is sold",
    es: "Este pedido ya ha ido a cocina o ya tiene un cobro, así que ya no se puede cambiar entre para tomar aquí y para llevar. La pantalla muestra ahora cómo se vende",
    "ca-ES":
      "La comanda ja s’ha enviat a la cuina o s’ha pagat i no se’n pot canviar la modalitat de servei. Ara es mostra la modalitat de la comanda.",
    "ca-ES-valencia":
      "La comanda ja s’ha enviat a la cuina o s’ha pagat i no se’n pot canviar la modalitat de servici. Ara es mostra la modalitat de la comanda.",
    "gl-ES":
      "O pedido xa se enviou á cociña ou se pagou. Non se pode cambiar a modalidade de servizo.",
  },
  "order.dining_differs": {
    "eu-ES":
      "Kontu bat hemen hartzekoa da eta bestea eramatekoa. Ezin dira platerak batetik bestera mugitu.",
    en: "One of these bills is to eat here and the other to take away, so dishes cannot move between them.",
    es: "Una de estas cuentas es para tomar aquí y la otra para llevar, así que los platos no pueden pasar de una a otra.",
    "ca-ES":
      "Un compte és per menjar aquí i l’altre és per emportar. No s’hi poden traspassar plats.",
    "ca-ES-valencia":
      "Un compte és per a menjar ací i l’altre és per a emportar. No s’hi poden traspassar plats.",
    "gl-ES":
      "Unha conta é para comer aquí e a outra para levar. Non se poden pasar pratos dunha á outra.",
  },
  "order.custom_item_rate_required": {
    "eu-ES":
      "Eskaera ezin da eramateko jarri kartaz kanpoko elementuren batek eramateko BEZ-tasarik ez duen bitartean.",
    en: "This order cannot switch to takeaway while any custom item has no takeaway VAT rate.",
    es: "Este pedido no se puede cambiar a «Para llevar» mientras haya artículos libres sin un tipo de IVA para llevar.",
    "ca-ES":
      "La comanda no es pot canviar a Per emportar si hi ha cap article fora de carta sense IVA per emportar.",
    "ca-ES-valencia":
      "La comanda no es pot canviar a Per a emportar si hi ha cap article fora de carta sense IVA per a emportar.",
    "gl-ES":
      "O pedido non se pode cambiar a «Para levar» se algún artigo fóra de carta non ten un tipo de IVE para levar.",
  },

  "station.no_default": {
    "eu-ES": "Plater hauetako bat ezin da ezein partidatan prestatu.",
    en: "No prep station can make one of these dishes.",
    es: "Ninguna estación de preparación puede preparar uno de estos platos.",
    "ca-ES": "Cap estació de preparació no pot fer un d’aquests plats.",
    "gl-ES": "Hai un prato que ningunha estación de preparación pode facer.",
  },
  "ticket.already_started": {
    "eu-ES": "Elementu hau prestatzen hasi dira eta ezin da jada aldatu.",
    en: "This item has already been started, so it can no longer be changed.",
    es: "Este artículo ya se ha empezado, así que ya no se puede cambiar.",
    "ca-ES": "Ja s’ha començat a preparar el plat i no es pot canviar.",
    "gl-ES": "O prato xa se empezou a preparar e non se pode cambiar.",
  },
  "ticket.not_sent": {
    "eu-ES": "Elementu hau oraindik ez da bidali.",
    en: "This item has not been sent yet.",
    es: "Este artículo aún no se ha enviado.",
    "ca-ES": "El plat encara no s’ha enviat.",
    "gl-ES": "O prato aínda non se enviou.",
  },
  "ticket.made_here": {
    "eu-ES":
      "Elementu hau hemen prestatzen da, salmenta-puntuko terminalean. Ezin da partida batera mugitu.",
    en: "This item is made here at the till, so it cannot be moved to a station",
    es: "Este artículo se prepara aquí en la caja, así que no se puede pasar a una estación",
    "ca-ES": "El plat es prepara al punt de venda i no es pot moure a una estació",
    "gl-ES": "O prato prepárase aquí, no punto de venda, e non se pode mover a unha estación",
  },
  "route.station_inactive": {
    "eu-ES": "Partida hori desaktibatu da.",
    en: "That station has been disabled.",
    es: "Esa estación se ha deshabilitado.",
    "ca-ES": "Aquesta estació s’ha desactivat.",
    "ca-ES-valencia": "Esta estació s’ha desactivat.",
    "gl-ES": "Desactivouse esa estación.",
  },
  "station.not_found": {
    "eu-ES": "Partida hori jada ez dago.",
    en: "That station no longer exists.",
    es: "Esa estación ya no existe.",
    "ca-ES": "Aquesta estació ja no existeix.",
    "ca-ES-valencia": "Esta estació ja no existix.",
    "gl-ES": "Esa estación xa non existe.",
  },
  "line_recall.discounted": {
    "eu-ES": "Plater honek deskontua du eta ezin da Eskaera berrira itzuli.",
    en: "This dish has a discount, so it can't go back to New order.",
    es: "Este plato tiene un descuento, así que no puede volver a Nuevo pedido.",
    "ca-ES": "El plat té un descompte i no pot tornar a Comanda nova.",
    "gl-ES": "Este prato ten un desconto e non pode volver a «Novo pedido».",
  },
  "line_recall.custom_item": {
    "eu-ES": "Plater honek bere prezioa du eta ezin da Eskaera berrira itzuli.",
    en: "This dish has its own price, so it can't go back to New order.",
    es: "Este plato tiene su propio precio, así que no puede volver a Nuevo pedido.",
    "ca-ES": "El plat té un preu propi i no pot tornar a Comanda nova.",
    "gl-ES": "Este prato ten un prezo propio e non pode volver a «Novo pedido».",
  },
  "line_recall.set_menu_dish": {
    "eu-ES": "Plater hau menu baten parte da eta ezin da Eskaera berrira itzuli.",
    en: "This dish is part of a set menu, so it can't go back to New order.",
    es: "Este plato es parte de un menú, así que no puede volver a Nuevo pedido.",
    "ca-ES": "El plat forma part d’un menú i no pot tornar a Comanda nova.",
    "gl-ES": "Este prato forma parte dun menú pechado e non pode volver a «Novo pedido».",
  },
  "line_recall.cancelled_part": {
    "eu-ES": "Plater honen zati bat bertan behera utzi da.",
    en: "Part of this dish is cancelled.",
    es: "Parte de este plato está cancelada.",
    "ca-ES": "S’ha cancel·lat una part del plat.",
    "gl-ES": "Parte deste prato está cancelada.",
  },
  "ticket.already_fired": {
    "eu-ES": "Elementu hau jada bidali da eta ezin da aldatu.",
    en: "This item has already been sent and cannot be changed.",
    es: "Este artículo ya se ha enviado y no se puede cambiar.",
    "ca-ES": "El plat ja s’ha enviat i no es pot canviar.",
    "gl-ES": "O prato xa se enviou e non se pode cambiar.",
  },
  "ticket.already_served": {
    "eu-ES": "Elementu hau jada zerbitzatu da eta ezin da aldatu.",
    en: "This item has already been served and cannot be changed.",
    es: "Este artículo ya se ha servido y no se puede cambiar.",
    "ca-ES": "El plat ja s’ha servit i no es pot canviar.",
    "gl-ES": "O prato xa se serviu e non se pode cambiar.",
  },
  "ticket.already_sent": {
    "eu-ES": "Elementu hau jada bidali da eta ezin da aldatu.",
    en: "This item has already been sent and cannot be changed.",
    es: "Este artículo ya se ha enviado y no se puede cambiar.",
    "ca-ES": "El plat ja s’ha enviat i no es pot canviar.",
    "gl-ES": "O prato xa se enviou e non se pode cambiar.",
  },
  "tab.serve_quantity_invalid": {
    "eu-ES": "Ezin da kopuru hori markatu lerro honetan.",
    en: "That quantity cannot be marked on this line.",
    es: "No se puede marcar esa cantidad en esta línea.",
    "ca-ES": "Aquesta quantitat no es pot marcar en aquesta línia.",
    "ca-ES-valencia": "Esta quantitat no es pot marcar en esta línia.",
    "gl-ES": "Non se pode marcar esa cantidade nesta liña.",
  },
  "adjustment.action_not_allowed": {
    en: "That reason cannot be used for this.",
    es: "Ese motivo no sirve para esto.",
    "ca-ES": "Aquest motiu no serveix per a això.",
    "ca-ES-valencia": "Este motiu no servix per a això.",
    "gl-ES": "Este motivo non se pode usar para isto.",
    "eu-ES": "Arrazoi hori ezin da honetarako erabili.",
  },
  "adjustment.note_required": {
    en: "This reason needs a note.",
    es: "Este motivo necesita una nota.",
    "ca-ES": "Aquest motiu requereix una nota.",
    "ca-ES-valencia": "Este motiu requerix una nota.",
    "gl-ES": "Este motivo require unha nota.",
    "eu-ES": "Arrazoi honek ohar bat behar du.",
  },
  "adjustment.exceeds_amount": {
    en: "That discount is more than the amount it applies to.",
    es: "Ese descuento es mayor que el importe al que se aplica.",
    "ca-ES": "El descompte supera l’import al qual s’aplica.",
    "gl-ES": "O desconto supera o importe ao que se aplica.",
    "eu-ES": "Deskontu hori dagokion zenbatekoa baino handiagoa da.",
  },
  "adjustment.approval_required": {
    en: "This needs the PIN of someone who can approve it.",
    es: "Esto necesita el PIN de alguien que pueda autorizarlo.",
    "ca-ES": "Cal el PIN d’algú que ho pugui autoritzar.",
    "ca-ES-valencia": "Cal el PIN d’algú que ho puga autoritzar.",
    "gl-ES": "Fai falta o PIN de quen o poida autorizar.",
    "eu-ES": "Hau onartzeko baimena duen norbaiten PINa behar da.",
  },
  "adjustment.free_not_allowed": {
    en: "This reason can't take everything off.",
    es: "Este motivo no puede quitarlo todo.",
    "ca-ES": "Aquest motiu no permet descomptar tot l’import.",
    "ca-ES-valencia": "Este motiu no permet descomptar tot l’import.",
    "gl-ES": "Este motivo non permite descontar todo o importe.",
    "eu-ES": "Arrazoi honekin ezin da zenbateko osoa kendu.",
  },
  "adjustment.weighed_partial": {
    en: "Part of an item sold by weight or measure can't be discounted.",
    es: "Parte de un artículo que se vende al peso o por medida no se puede descontar.",
    "ca-ES":
      "No es pot aplicar un descompte a una part d’un article que es ven a pes o per mesura.",
    "gl-ES": "Non se pode descontar unha parte dun artigo que se vende ao peso ou por medida.",
    "eu-ES":
      "Pisuaren edo neurriaren arabera saltzen den elementu baten zati bati ezin zaio deskonturik egin.",
  },
  "adjustment.quantity_invalid": {
    en: "That quantity cannot be used on this line. Extras can only be adjusted whole.",
    es: "No se puede usar esa cantidad en esta línea. Los extras solo se pueden ajustar enteros.",
    "ca-ES":
      "Aquesta quantitat no es pot aplicar a la línia. Els extres només es poden descomptar sencers.",
    "ca-ES-valencia":
      "Esta quantitat no es pot aplicar a la línia. Els extres només es poden descomptar sencers.",
    "gl-ES":
      "Non se pode aplicar esa cantidade nesta liña. Os extras só se poden descontar enteiros.",
    "eu-ES":
      "Ezin da kopuru hori erabili lerro honetan. Gehigarriak osorik bakarrik doitu daitezke.",
  },
  "adjustment.no_reduction": {
    en: "That takes nothing off.",
    es: "Así no se descuenta nada.",
    "ca-ES": "El descompte no redueix l’import.",
    "ca-ES-valencia": "El descompte no reduïx l’import.",
    "gl-ES": "O desconto non reduce o importe.",
    "eu-ES": "Horrela ez da ezer kentzen.",
  },
  "adjustment.amount_on_changed_dish": {
    en: "This change would alter the price of a dish with a fixed-amount discount.",
    es: "Este cambio modificaría el precio de un plato con un descuento de importe fijo.",
    "ca-ES": "El canvi modificaria el preu d’un plat amb un descompte d’import fix.",
    "gl-ES": "Este cambio modificaría o prezo dun prato que ten un desconto de importe fixo.",
    "eu-ES": "Aldaketa honek zenbateko finkoko deskontua duen plater baten prezioa aldatuko luke.",
  },
  "adjustment.no_longer_applies": {
    en: "A discount on this bill no longer applies.",
    es: "Un descuento de esta cuenta ya no se aplica.",
    "ca-ES": "Un descompte d’aquest compte ja no s’aplica.",
    "ca-ES-valencia": "Un descompte d’este compte ja no s’aplica.",
    "gl-ES": "Un desconto desta conta xa non se aplica.",
    "eu-ES": "Kontu honetako deskontu bat jada ez dagokio.",
  },
  "adjustment_reason.not_found": {
    en: "That reason no longer exists.",
    es: "Ese motivo ya no existe.",
    "ca-ES": "Aquest motiu ja no existeix.",
    "ca-ES-valencia": "Este motiu ja no existix.",
    "gl-ES": "Ese motivo xa non existe.",
    "eu-ES": "Arrazoi hori jada ez dago.",
  },
  "product.deleted": {
    "eu-ES": "Plater edo tamaina hau ezabatu da.",
    en: "This dish or size has been deleted.",
    es: "Este plato o tamaño se ha eliminado.",
    "ca-ES": "Aquest plat o aquesta mida s’ha eliminat.",
    "ca-ES-valencia": "Este plat o esta mida s’ha eliminat.",
    "gl-ES": "Eliminouse este prato ou tamaño.",
  },
  "options.not_found": {
    "eu-ES": "Aukera hau ez da jada hemen eskaintzen.",
    en: "This choice is no longer offered here.",
    es: "Esta opción ya no se ofrece aquí.",
    "ca-ES": "Aquesta opció ja no s’ofereix aquí.",
    "ca-ES-valencia": "Esta opció ja no s’oferix ací.",
    "gl-ES": "Esta opción xa non se ofrece aquí.",
  },
  "product.not_found": {
    "eu-ES": "Plater edo tamaina hau ez da jada hemen eskaintzen.",
    en: "This dish or size is no longer offered here.",
    es: "Este plato o tamaño ya no se ofrece aquí.",
    "ca-ES": "Aquest plat o aquesta mida ja no s’ofereix aquí.",
    "ca-ES-valencia": "Este plat o esta mida ja no s’oferix ací.",
    "gl-ES": "Este prato ou tamaño xa non se ofrece aquí.",
  },
  "product.unavailable": {
    "eu-ES": "Eskaera honetako elementu bat ez dago jada erabilgarri.",
    en: "An item on this order is no longer available.",
    es: "Un artículo de este pedido ya no está disponible.",
    "ca-ES": "Un plat de la comanda ja no està disponible.",
    "gl-ES": "Un prato do pedido xa non está dispoñible.",
  },
  "product.variant_unavailable": {
    "eu-ES": "Eskaera honetako aldaera bat ez dago jada erabilgarri.",
    en: "A variant on this order is no longer available.",
    es: "Una variante de este pedido ya no está disponible.",
    "ca-ES": "Una variant de la comanda ja no està disponible.",
    "gl-ES": "Unha variante do pedido xa non está dispoñible.",
  },
  "product.not_sold_separately": {
    "eu-ES":
      "Eskaera honetako elementu bat beste plater baten gehigarri gisa bakarrik gehi daiteke.",
    en: "An item on this order can only be added as an extra to another dish.",
    es: "Un artículo de este pedido solo se puede añadir como extra de otro plato.",
    "ca-ES": "Un plat de la comanda només es pot afegir com a extra d’un altre plat.",
    "gl-ES": "Un prato do pedido só se pode engadir como extra doutro prato.",
  },
  "menu.reset_required": {
    "eu-ES": "Lokal honetako karta baten formatua ez da onartzen.",
    "ca-ES": "Aquest local té una carta en un format no admès.",
    "ca-ES-valencia": "Este local té una carta en un format no admés.",
    en: "This venue has a menu in an unsupported format.",
    es: "Este local tiene una carta en un formato no compatible.",
    "gl-ES": "O local ten unha carta nun formato non admitido.",
  },
  "menu.version_changed": {
    "eu-ES": "Karta aldatu egin da eskaera hau hasi zenetik.",
    en: "The menu has changed since this order was started.",
    es: "La carta ha cambiado desde que se empezó este pedido.",
    "ca-ES": "La carta ha canviat des que s’ha començat la comanda.",
    "gl-ES": "A carta cambiou desde que se comezou o pedido.",
  },
  "swap.not_permitted": {
    "eu-ES":
      "Zure txandak bakarrik eskain ditzakezu eta zuri eskainitako trukeak bakarrik onar ditzakezu",
    en: "You can only offer your own shifts and accept swaps offered to you",
    es: "Solo puedes ofrecer tus propios turnos y aceptar los cambios que te ofrezcan",
    "ca-ES": "Només pots oferir els teus torns i acceptar els canvis que t’ofereixin.",
    "ca-ES-valencia": "Només pots oferir els teus torns i acceptar els canvis que t’oferisquen.",
    "gl-ES": "Só podes ofrecer as túas quendas e aceptar os cambios que che ofrezan.",
  },
  "swap.return_shift_not_owned": {
    "eu-ES": "Trukean eskainitako txanda ez da lankide horrena.",
    en: "The shift offered in return is not that colleague's.",
    es: "El turno ofrecido a cambio no es de ese compañero.",
    "ca-ES": "El torn que s’ofereix a canvi no és d’aquest company o companya.",
    "ca-ES-valencia": "El torn que s’oferix a canvi no és d’este company o companya.",
    "gl-ES": "A quenda ofrecida a cambio non é da persoa escollida.",
  },
  "swap.shift_unavailable": {
    "eu-ES": "Txanda honen ordutegia aldatzen ari dira.",
    en: "The rota for this shift is being changed.",
    es: "El cuadrante de este turno se está modificando.",
    "ca-ES": "S’està modificant l’horari d’aquest torn.",
    "ca-ES-valencia": "S’està modificant l’horari d’este torn.",
    "gl-ES": "O horario desta quenda está a cambiar.",
  },
  "swap.not_acceptable": {
    "eu-ES": "Truke hori jada ezin da onartu",
    en: "That swap can no longer be accepted",
    es: "Ese cambio ya no se puede aceptar",
    "ca-ES": "Aquest canvi de torn ja no es pot acceptar.",
    "ca-ES-valencia": "Este canvi de torn ja no es pot acceptar.",
    "gl-ES": "Este cambio de quenda xa non se pode aceptar.",
  },
  "swap.started": {
    "eu-ES": "Txanda hau hasi da.",
    "ca-ES": "Aquest torn ja ha començat.",
    "ca-ES-valencia": "Este torn ja ha començat.",
    en: "This shift has started.",
    es: "Este turno ya ha empezado.",
    "gl-ES": "Esta quenda xa comezou.",
  },
  "swap.suspended": {
    "eu-ES": "Pertsona honen kontua desgaituta dago.",
    "ca-ES": "El compte d’aquesta persona està desactivat.",
    "ca-ES-valencia": "El compte d’esta persona està desactivat.",
    en: "This person's account is disabled.",
    es: "La cuenta de esta persona está deshabilitada.",
    "gl-ES": "A conta desta persoa está desactivada.",
  },
  "swap.not_found": {
    "eu-ES": "Txanda-truke hau jada ez dago erabilgarri.",
    "ca-ES": "Aquest canvi de torn ja no està disponible.",
    "ca-ES-valencia": "Este canvi de torn ja no està disponible.",
    en: "This swap is no longer available.",
    es: "Este cambio de turno ya no está disponible.",
    "gl-ES": "Este cambio de quenda xa non está dispoñible.",
  },
  "shift.not_found": {
    "eu-ES": "Ezin izan da txanda hori aurkitu",
    en: "That shift could not be found",
    es: "No se ha encontrado ese turno",
    "ca-ES": "No s’ha trobat aquest torn.",
    "ca-ES-valencia": "No s’ha trobat este torn.",
    "gl-ES": "Non se atopou esta quenda.",
  },
  "absence.invalid": {
    "eu-ES": "Lanetik kanpoko egunen datak ez dira baliozkoak.",
    en: "The time-off dates are invalid.",
    es: "Las fechas de la ausencia no son válidas.",
    "ca-ES": "Les dates de l’absència no són vàlides.",
    "ca-ES-valencia": "Les dates de l’absència no són vàlides.",
    "gl-ES": "As datas da ausencia non son válidas.",
  },
  "absence.overlaps": {
    "eu-ES": "Dagoeneko badituzu lanetik kanpoko egunak data horietan",
    en: "You already have time off that overlaps those dates",
    es: "Ya tienes una ausencia que se solapa con esas fechas",
    "ca-ES": "Ja tens una absència que coincideix amb aquestes dates.",
    "ca-ES-valencia": "Ja tens una absència que coincidix amb estes dates.",
    "gl-ES": "Xa tes unha ausencia que coincide con esas datas.",
  },
  // The two card reader paths (the counter's card collect and the bill pay dialog) show
  // `card_reader.not_set_up` for the reader's own `device.forbidden_action` (action `pay`).
  "device.forbidden_station": {
    "eu-ES":
      "Gailu honek ezin du partida hori erabili. Baliteke platera beste partida batera mugitu izana edo gailu honen partidak aldatu izana.",
    en: "This device cannot use that station: the dish may have moved to another station, or this device's stations have changed.",
    es: "Este dispositivo no puede usar esa estación: puede que el plato haya pasado a otra estación o que hayan cambiado las estaciones de este dispositivo.",
    "ca-ES":
      "Aquest dispositiu no pot fer servir aquesta estació: pot ser que el plat s’hagi traslladat o que hagin canviat les estacions del dispositiu.",
    "ca-ES-valencia":
      "Este dispositiu no pot fer servir esta estació: pot ser que el plat s’haja traslladat o que hagen canviat les estacions del dispositiu.",
    "gl-ES":
      "Este dispositivo non pode usar esa estación. Pode que se movese o prato ou que cambiasen as estacións do dispositivo.",
  },
  "device.forbidden_action": {
    "eu-ES": "Gailu honen profilak ez du hori baimentzen.",
    en: "This device's profile doesn't allow that.",
    es: "El perfil de este dispositivo no lo permite.",
    "ca-ES": "El perfil d’aquest dispositiu no permet aquesta acció.",
    "ca-ES-valencia": "El perfil d’este dispositiu no permet esta acció.",
    "gl-ES": "O perfil deste dispositivo non permite esta acción.",
  },
  "kitchen_screen.zone_not_allowed": {
    "eu-ES": "Eskaera hau paseko ikuspegi honetan agertzen ez den eremu batekoa da.",
    en: "This order is in a zone this pass view doesn't show.",
    es: "Este pedido es de una zona que esta vista de pase no muestra.",
    "ca-ES": "Aquesta comanda és d’una zona que no es mostra en aquest passe.",
    "ca-ES-valencia": "Esta comanda és d’una zona que no es mostra en este passe.",
    "gl-ES": "Este pedido é dunha zona que non se mostra neste pase.",
  },
  "kitchen_screen.not_allowed": {
    "eu-ES": "Gailu honek jada ez du pantaila hori erakusten.",
    en: "This device no longer shows that screen.",
    es: "Este dispositivo ya no muestra esa pantalla.",
    "ca-ES": "Aquest dispositiu ja no mostra aquesta pantalla.",
    "ca-ES-valencia": "Este dispositiu ja no mostra esta pantalla.",
    "gl-ES": "Este dispositivo xa non mostra esa pantalla.",
  },
  "device.pairing_closed": {
    "eu-ES": "Une honetan ez da gailu berririk onartzen.",
    en: "New devices aren't being accepted right now.",
    es: "Ahora mismo no se aceptan dispositivos nuevos.",
    "ca-ES": "Ara mateix no s’accepten dispositius nous.",
    "gl-ES": "Agora mesmo non se aceptan dispositivos novos.",
  },
  "device.join_rate_limited": JOIN_RETRY,
  "device.join_full": JOIN_RETRY,
  "device.join_stale": JOIN_RETRY,
  "till.origin_refused": {
    "eu-ES": "Orri honek ezin du salmenta-puntuko terminala aldatu.",
    en: "This page cannot change the till.",
    es: "Esta página no puede hacer cambios en la caja.",
    "ca-ES": "Aquesta pàgina no pot fer canvis al punt de venda.",
    "ca-ES-valencia": "Esta pàgina no pot fer canvis en el punt de venda.",
    "gl-ES": "Esta páxina non pode facer cambios no punto de venda.",
  },
  "device.unauthorized": {
    "eu-ES": "Ezin izan da gailu hau egiaztatu ekintza honetarako.",
    en: "This device could not be verified for this action.",
    es: "No se ha podido verificar este dispositivo para esta acción.",
    "ca-ES": "No s’ha pogut verificar aquest dispositiu per a aquesta acció.",
    "ca-ES-valencia": "No s’ha pogut verificar este dispositiu per a esta acció.",
    "gl-ES": "Non se puido verificar este dispositivo para esta acción.",
  },
  "device.binding_invalid": {
    "eu-ES": "Inprimagailu edo txartel-irakurgailu hori ez dago erabilgarri gailu honetarako.",
    en: "That printer or card reader is not available to this device.",
    es: "Esa impresora o lector de tarjetas no está disponible para este dispositivo.",
    "ca-ES": "La impressora o el lector de targetes no està disponible en aquest dispositiu.",
    "ca-ES-valencia":
      "La impressora o el lector de targetes no està disponible en este dispositiu.",
    "gl-ES": "Esa impresora ou ese lector de tarxetas non está dispoñible neste dispositivo.",
  },
  "printer.not_found": {
    "eu-ES": "Inprimagailu hori jada ez dago.",
    en: "That printer no longer exists.",
    es: "Esa impresora ya no existe.",
    "ca-ES": "Aquesta impressora ja no existeix.",
    "ca-ES-valencia": "Esta impressora ja no existix.",
    "gl-ES": "Esa impresora xa non existe.",
  },
  "printer.deleted": {
    "eu-ES": "Inprimagailua ezabatu da eta ez da lan hau berriro egiten saiatuko.",
    "ca-ES": "S’ha eliminat la impressora. El treball d’impressió no es tornarà a enviar.",
    en: "The printer was deleted, so this job will not be retried.",
    es: "La impresora se eliminó, así que este trabajo no se volverá a intentar.",
    "gl-ES": "Eliminouse a impresora e non se volverá tentar imprimir este traballo.",
  },
  "device.equipment_held": {
    "eu-ES": "Beste gailu batek du orain hardware hori.",
    en: "Another device has that hardware now.",
    es: "Otro dispositivo tiene ahora ese hardware.",
    "ca-ES": "Un altre dispositiu té ara aquest equipament.",
    "ca-ES-valencia": "Un altre dispositiu té ara eixe equipament.",
    "gl-ES": "Outro dispositivo ten agora ese equipamento.",
  },
  "reader.not_held": {
    "eu-ES": "Gailu honek jada ez du txartel-irakurgailu hori. Ez da ezer kobratu txartelean.",
    en: "This device no longer has that card reader. No card was charged.",
    es: "Este dispositivo ya no tiene ese lector de tarjetas. No se ha cobrado ninguna tarjeta.",
    "ca-ES": "El dispositiu ja no té aquest lector. No s’ha fet cap cobrament amb targeta.",
    "ca-ES-valencia": "El dispositiu ja no té eixe lector. No s’ha fet cap cobrament amb targeta.",
    "gl-ES": "Este dispositivo xa non ten ese lector de tarxetas. Non se cobrou nada.",
  },
  "reader.payment_in_progress": {
    "eu-ES":
      "Beste gailu bat txartel bidezko ordainketa bat kobratzen ari da irakurgailu horretan.",
    en: "Another device is taking a card payment on that reader.",
    es: "Otro dispositivo está cobrando con tarjeta en ese lector.",
    "ca-ES": "Un altre dispositiu està cobrant amb aquest lector.",
    "ca-ES-valencia": "Un altre dispositiu està cobrant amb eixe lector.",
    "gl-ES": "Outro dispositivo está a cobrar con tarxeta nese lector.",
  },
  "device_profile.not_approved": {
    "eu-ES": "Gailu honek jada ezin du profil horretara aldatu.",
    en: "This device can no longer switch to that profile.",
    es: "Este dispositivo ya no puede cambiar a ese perfil.",
    "ca-ES": "Aquest dispositiu ja no pot canviar a aquest perfil.",
    "ca-ES-valencia": "Este dispositiu ja no pot canviar a eixe perfil.",
    "gl-ES": "Este dispositivo xa non pode cambiar a ese perfil.",
  },
  "device_profile.not_admitted": {
    "eu-ES": "Ezin duzu profil horretan saioa hasi.",
    en: "You can't sign in on that profile.",
    es: "No puedes iniciar sesión con ese perfil.",
    "ca-ES": "No pots iniciar la sessió amb aquest perfil.",
    "ca-ES-valencia": "No pots iniciar la sessió amb eixe perfil.",
    "gl-ES": "Non podes iniciar sesión con ese perfil.",
  },
  "device.payment_in_progress": {
    "eu-ES": "Gailu honetan txartel bidezko ordainketa bat abian da oraindik.",
    en: "A card payment on this device is still in progress.",
    es: "Hay un pago con tarjeta en curso en este dispositivo.",
    "ca-ES": "Hi ha un pagament amb targeta en curs en el dispositiu.",
    "gl-ES": "Hai un pagamento con tarxeta en curso neste dispositivo.",
  },
  "device.profile_changed": {
    "eu-ES":
      "Gailu honek profila aldatu du ordainketa hasten ari zenean. Ez da ezer kobratu txartelean.",
    en: "This device switched to another profile while the payment was starting. No card was charged.",
    es: "Este dispositivo cambió de perfil mientras se iniciaba el cobro. No se ha cobrado nada en la tarjeta.",
    "ca-ES":
      "El dispositiu ha canviat de perfil a l’inici del cobrament. No s’ha fet cap cobrament amb targeta.",
    "gl-ES": "O dispositivo cambiou de perfil mentres se iniciaba o pagamento. Non se cobrou nada.",
  },
  // A fault in Waitron: thrown only when an order has no service record, or a sale has no receipt
  // header naming a department; a zone without a live department is refused as
  // `service_zone.not_found` instead.
  "sale.department_missing": {
    "eu-ES":
      "Ez da salmenta honetarako sailik aurkitu. Waitronen akatsa da eta ez dago hori aldatzeko ezarpenik.",
    "ca-ES":
      "No s’ha trobat cap departament per a aquesta venda. És un error de Waitron que no depèn de la configuració.",
    "ca-ES-valencia":
      "No s’ha trobat cap departament per a esta venda. És un error de Waitron que no depén de la configuració.",
    en: "No department was found for this sale. This is a fault in Waitron; no setting changes it.",
    es: "No se ha encontrado un departamento para esta venta. Es un fallo de Waitron; ningún ajuste lo cambia.",
    "gl-ES":
      "Non se atopou un departamento para esta venda. É un fallo de Waitron que non se pode resolver cos axustes.",
  },
  "department.operation_description_required": {
    "eu-ES": "Sail honek ezin du saldu fakturako eragiketaren deskribapena izan arte.",
    "ca-ES":
      "Aquest departament no pot vendre fins que tingui una descripció de l’operació per a la factura.",
    "ca-ES-valencia":
      "Este departament no pot vendre fins que tinga una descripció de l’operació per a la factura.",
    en: "This department cannot sell until it has an invoice operation description.",
    es: "Este departamento no puede vender hasta que tenga una descripción de la operación.",
    "gl-ES":
      "Este departamento non pode vender porque falta a descrición da operación para a factura.",
  },
  "device.cash_not_allowed": {
    "eu-ES": "Gailu honek ez du eskudirurik onartzen.",
    en: "This device does not take cash.",
    es: "Este dispositivo no cobra en efectivo.",
    "ca-ES": "El dispositiu no cobra en efectiu.",
    "gl-ES": "Este dispositivo non cobra en efectivo.",
  },
  "device.name_taken": {
    "eu-ES": "Hemengo gailu aktibo batek badu dagoeneko izen hori.",
    en: "An active device here already has that name.",
    es: "Ya hay un dispositivo activo con ese nombre aquí.",
    "ca-ES": "Ja hi ha un dispositiu actiu amb aquest nom.",
    "ca-ES-valencia": "Ja hi ha un dispositiu actiu amb eixe nom.",
    "gl-ES": "Xa hai un dispositivo activo con ese nome.",
  },
  "session.required": {
    "eu-ES": "Zure txandako saioa amaitu da.",
    en: "Your shift session has ended.",
    es: "Tu sesión ha terminado.",
    "ca-ES": "La teva sessió s’ha tancat.",
    "ca-ES-valencia": "La teua sessió s’ha tancat.",
    "gl-ES": "A túa sesión rematou.",
  },
  "management.request_invalid": {
    "eu-ES": "Ezin izan da inprimakia onartu.",
    en: "The form could not be accepted.",
    es: "No se pudo aceptar el formulario.",
    "ca-ES": "No s’ha pogut acceptar el formulari.",
    "gl-ES": "Non se puido aceptar o formulario.",
  },
  "shared.invalid_id": {
    "eu-ES": "Eskaera hori ez da baliozkoa",
    "ca-ES": "La sol·licitud no és vàlida.",
    en: "That request isn't valid",
    es: "Esa solicitud no es válida",
    "gl-ES": "Esa solicitude non é válida",
  },
  // Its "Tell a manager" is the owner's stated exception to never sending the person elsewhere: a
  // waiter at a stopped till has no step of their own (2026-11-06, A1384).
  "storage.disk_full": {
    "eu-ES": "Ez da gorde. Waitron zerbitzariak ez du lekurik diskoan. Abisatu arduradun bati.",
    en: "Not saved: the box is out of disk space. Tell a manager.",
    es: "No se ha guardado: el servidor no tiene espacio en disco. Avisa al encargado.",
    "ca-ES": "No s’ha desat perquè el servidor no té espai al disc. Avisa un responsable.",
    "ca-ES-valencia":
      "No s’ha guardat perquè el servidor no té espai en el disc. Avisa un responsable.",
    "gl-ES":
      "Non se gardou porque o servidor non ten espazo no disco. Avisa unha persoa responsable.",
  },
  "sale.charged_not_recorded": {
    "eu-ES": "Txartelean kobratu da, baina salmenta ez da erregistratu.",
    en: "Card charged, but the sale is not recorded.",
    es: "Cobrado con tarjeta, pero la venta no se ha registrado.",
    "ca-ES": "La targeta s’ha cobrat, però la venda no s’ha registrat.",
    "gl-ES": "Fíxose o cobramento con tarxeta, pero non se rexistrou a venda.",
  },
  "clock.unusable": {
    "eu-ES": "Ezin da erregistratu, Waitron zerbitzariaren ordua okerra delako.",
    en: "Can't be recorded: the box's clock is wrong.",
    es: "No se puede registrar: la hora del servidor es incorrecta.",
    "ca-ES": "No s’ha pogut registrar perquè l’hora del servidor és incorrecta.",
    "gl-ES": "Non se pode rexistrar: a hora do servidor é incorrecta.",
  },
  "clock.unconfirmed": {
    "eu-ES": "Ezin da erregistratu, Waitron zerbitzaria bere ordua baieztatzeko zain dagoelako.",
    en: "Can't be recorded: the box is waiting for its time to be confirmed.",
    es: "No se puede registrar: el servidor espera a que se confirme su hora.",
    "ca-ES": "No s’ha pogut registrar perquè el servidor espera que se’n confirmi l’hora.",
    "ca-ES-valencia": "No s’ha pogut registrar perquè el servidor espera que se’n confirme l’hora.",
    "gl-ES": "Non se pode rexistrar: o servidor agarda a que se confirme a súa hora.",
  },
  "clock.set_refused": {
    "eu-ES": "Ez da Waitron zerbitzariaren erlojua doitu.",
    en: "The box's clock was not set.",
    es: "No se ha puesto en hora el reloj del servidor.",
    "ca-ES": "El rellotge del servidor no s’ha posat en hora.",
    "gl-ES": "Non se puxo en hora o reloxo do servidor.",
  },
  "clock.set_failed": {
    "eu-ES": "Waitron zerbitzariak ezin izan du erlojua doitu. Ez da ezer aldatu.",
    en: "The box could not set its clock. Nothing was changed.",
    es: "El servidor no ha podido poner su reloj en hora. No se ha cambiado nada.",
    "ca-ES": "El servidor no ha pogut posar el rellotge en hora i no ha canviat res.",
    "gl-ES": "O servidor non puido poñer en hora o seu reloxo. Non se fixo ningún cambio.",
  },
  "clock.check_expired": {
    "eu-ES": "Ordua egiaztatzeko denbora agortu da.",
    en: "The time check took too long.",
    es: "La comprobación de la hora ha tardado demasiado.",
    "ca-ES": "La comprovació de l’hora ha trigat massa.",
    "ca-ES-valencia": "La comprovació de l’hora ha tardat massa.",
    "gl-ES": "A comprobación da hora tardou demasiado.",
  },
  "box.shutdown_in_progress": {
    "eu-ES": "Waitron zerbitzari hau etenda dago itzaltzeko.",
    en: "This box is paused for shutdown.",
    es: "Este servidor está en pausa para apagarse.",
    "ca-ES": "El servidor està en pausa mentre s’apaga.",
    "gl-ES": "Este servidor está en pausa mentres se apaga.",
  },
  "handover.stepping_down": {
    "eu-ES":
      "Waitron zerbitzari honek ekintza baztertu du, lokala beste Waitron zerbitzari bati eskualdatzen ari zaiolako edo dagoeneko eskualdatu diolako. Salmenta-puntuko terminala Waitron zerbitzari nagusira konektatuko da hark salmentak onartzen dituenean.",
    en: "This box is handing over or has handed over the venue, so it refused this action. The till follows the main box once that box is taking sales.",
    es: "Este servidor está traspasando el local o ya lo ha traspasado, así que ha rechazado esta acción. La caja seguirá al servidor principal cuando ese servidor acepte ventas.",
    "ca-ES":
      "Aquest servidor està traspassant el servei del local o ja l’ha traspassat. Per això ha rebutjat l’acció. La caixa seguirà el servidor principal quan aquest accepti vendes.",
    "ca-ES-valencia":
      "Este servidor està traspassant el servici del local o ja l’ha traspassat. Per això ha rebutjat l’acció. La caixa seguirà el servidor principal quan este accepte vendes.",
    "gl-ES":
      "Este servidor está a transferir o servizo do local ou xa o transferiu. Por iso rexeitou esta acción. O punto de venda seguirá o servidor principal cando este acepte vendas.",
  },
  "server.waiting_sales": {
    "eu-ES": basqueRecovery["server.waiting_sales"],
    en: en["server.waiting_sales"],
    es: es["server.waiting_sales"],
    "ca-ES": catalanRecovery["server.waiting_sales"],
    "gl-ES": galicianRecovery["server.waiting_sales"],
  },
  "server.internal": {
    "eu-ES": "Eragiketak huts egin du, saiatu berriro.",
    en: "Request unsuccessful, please try again.",
    es: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    "ca-ES": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
    "gl-ES": "Non se puido completar a solicitude. Téntao de novo.",
  },
};

/** A code's words when only the card reader's payment is refused and Cash takes the same payment. */
const CASH_TAKES: Record<string, { en: string; es: string } & RegionalStaffText> = {
  "advance.correction_open": {
    "eu-ES":
      "Aurrerakina{invoiceNumber}: itzulketa bat abian dago. Bitartean, ezin da «Kobratu» erabili.",
    en: "Charge is not available while a refund on the advance payment{invoiceNumber} is under way.",
    es: "No se puede usar Cobrar mientras siga en curso una devolución del pago a cuenta{invoiceNumber}.",
    "ca-ES":
      "No es pot cobrar amb el lector mentre hi hagi una devolució en curs del pagament a compte{invoiceNumber}.",
    "ca-ES-valencia":
      "No es pot cobrar amb el lector mentre hi haja una devolució en curs del pagament a compte{invoiceNumber}.",
    "gl-ES":
      "Non se pode cobrar co lector mentres haxa unha devolución en curso do pagamento a conta{invoiceNumber}.",
  },
};

const UNNAMED_DISH = {
  "eu-ES": "plater hau",
  en: "this dish",
  es: "este plato",
  "ca-ES": "Aquest plat",
  "ca-ES-valencia": "Este plat",
  "gl-ES": "Este prato",
};

// Deliberately the SAME entry as `server.internal`: to the operator, an unmapped code and an internal
// error both mean something failed, retry.
const GENERIC = CODE_MESSAGES["server.internal"]!;

const DEFERRED_TAKEN = {
  "eu-ES": "Kontu hau dagoeneko ordaindu, itxi edo baliogabetu da.",
  en: "This bill has already been paid, closed or cancelled.",
  es: "Esta cuenta ya se ha cobrado, cerrado o anulado.",
  "ca-ES": "El compte ja s’ha pagat, tancat o anul·lat.",
  "gl-ES": "Esta conta xa se pagou, se pechou ou se anulou.",
};
const DEFERRED_CORRECTED = {
  "eu-ES": "Kontu honen faktura zuzendu da. Ezin da kontua ordainketa geroratuarekin itxi.",
  en: "This bill's invoice has been corrected, so it can't be closed as a deferred payment.",
  es: "La factura de esta cuenta se ha corregido, así que no se puede cerrar como pago aplazado.",
  "ca-ES":
    "La factura del compte s’ha corregit i no es pot tancar el compte com a pagament ajornat.",
  "gl-ES":
    "A factura desta conta xa se corrixiu. A conta non se pode pechar como pagamento aprazado.",
};

/** `deferred_close.ineligible`'s words by the server's `reason` (apps/server/src/deferred-close.ts). */
const DEFERRED_INELIGIBLE: Record<string, { en: string; es: string } & RegionalStaffText> = {
  sold_by_old_box: {
    "eu-ES":
      "Aurreko Waitron zerbitzari nagusiak kontu honetako{invoice} txartel bidezko ordainketa bat fakturatu zuen erregistroak hona itzuli aurretik.",
    en: "The old main box already invoiced a card payment for this bill{invoice} before it returned its records here.",
    es: "El servidor principal anterior ya facturó un pago con tarjeta de esta cuenta{invoice} antes de devolver aquí sus registros.",
    "ca-ES":
      "El servidor principal anterior ja va facturar un pagament amb targeta del compte{invoice} abans de tornar els registres a aquest servidor.",
    "ca-ES-valencia":
      "El servidor principal anterior ja va facturar un pagament amb targeta del compte{invoice} abans de tornar els registres a este servidor.",
    "gl-ES":
      "O servidor principal anterior xa facturara un pagamento con tarxeta desta conta{invoice} antes de devolver os seus rexistros a este servidor.",
  },
  prior_tender: DEFERRED_TAKEN,
  final_without_deferral: DEFERRED_TAKEN,
  void: DEFERRED_TAKEN,
  correction: DEFERRED_CORRECTED,
  non_positive: {
    "eu-ES": "Kontu honetan ez dago ezer zorretan. Ez dago zer itxi.",
    en: "This bill owes nothing now, so there is nothing to close.",
    es: "Esta cuenta ya no debe nada, así que no hay nada que cerrar.",
    "ca-ES": "Ja no queda res per pagar en el compte.",
    "gl-ES": "Xa non queda nada por pagar nesta conta.",
  },
};

const FIGURES_UNCHECKED = {
  "eu-ES": "Ezin dira faktura honen aurkeztutako zenbatekoak egiaztatu. Ezin da faktura zuzendu.",
  en: "This invoice's filed figures cannot be checked, so it cannot be corrected.",
  es: "No se pueden comprobar las cifras presentadas de esta factura, así que no se puede corregir.",
  "ca-ES":
    "No es poden comprovar els imports del registre de la factura. La factura no es pot corregir.",
  "gl-ES":
    "Non se poden comprobar os importes que figuran no rexistro desta factura. Non se pode corrixir a factura.",
};

const TRANSFER_DESTINATION = {
  zoneId: {
    "eu-ES": "Eremu horrek ezin du eskualdaketa jaso.",
    en: "That zone cannot receive the transfer.",
    es: "Esa zona no puede recibir el traspaso.",
    "ca-ES": "Aquesta zona no pot rebre el traspàs.",
    "ca-ES-valencia": "Esta zona no pot rebre el traspàs.",
    "gl-ES": "Esa zona non pode recibir o traspaso.",
  },
  tableId: {
    "eu-ES": "Mahai horrek ezin du eskualdaketa jaso.",
    en: "That table cannot receive the transfer.",
    es: "Esa mesa no puede recibir el traspaso.",
    "ca-ES": "Aquesta taula no pot rebre el traspàs.",
    "ca-ES-valencia": "Esta taula no pot rebre el traspàs.",
    "gl-ES": "Esa mesa non pode recibir o traspaso.",
  },
};

/** Why `sale.correction_not_admitted` refused, by its `reason`. */
const CORRECTION_NOT_ADMITTED: Record<string, { en: string; es: string } & RegionalStaffText> = {
  unsupported: {
    "eu-ES": "Lokal honetan ezin da fakturarik zuzendu.",
    en: "Invoices cannot be corrected at this venue.",
    es: "En este local no se pueden corregir facturas.",
    "ca-ES": "En aquest local no es poden corregir factures.",
    "ca-ES-valencia": "En este local no es poden corregir factures.",
    "gl-ES": "Neste local non se poden corrixir facturas.",
  },
  missing: {
    "eu-ES": "Ez da faktura honen erregistrorik aurkeztu. Ezin da faktura zuzendu.",
    en: "This invoice has no filing record, so it cannot be corrected.",
    es: "Esta factura no tiene registro presentado, así que no se puede corregir.",
    "ca-ES": "La factura no té registre de facturació i no es pot corregir.",
    "gl-ES": "Esta factura non ten rexistro de facturación. Non se pode corrixir.",
  },
  voided: {
    "eu-ES": "Faktura hau baliogabetu da. Ez da ezer geratzen zuzentzeko.",
    en: "This invoice was cancelled, so there is nothing left to correct.",
    es: "Esta factura se anuló, así que no queda nada por corregir.",
    "ca-ES": "La factura s’ha anul·lat i ja no hi ha res per corregir.",
    "ca-ES-valencia": "La factura s’ha anul·lat i ja no hi ha res per a corregir.",
    "gl-ES": "Anulouse esta factura. Xa non hai nada que corrixir.",
  },
  not_simplified: {
    "eu-ES": "Hemen ezin da faktura hau zuzendu.",
    en: "This invoice cannot be corrected here.",
    es: "Aquí no se puede corregir esta factura.",
    "ca-ES": "Aquí no es pot corregir la factura.",
    "ca-ES-valencia": "Ací no es pot corregir la factura.",
    "gl-ES": "Aquí non se pode corrixir esta factura.",
  },
  credit: {
    "eu-ES": "Ezin da abonu honen zenbatekoa itzuli. Tiketa faktura oso bihurtzean jaulki zen.",
    en: "This credit cannot be refunded. It was issued when the receipt became a full invoice.",
    es: "Este abono no se puede devolver. Se emitió al convertir el ticket en factura completa.",
    "ca-ES":
      "No es poden retornar diners d’un abonament emès en convertir un tiquet en factura completa.",
    "ca-ES-valencia":
      "No es poden retornar diners d’un abonament emés en convertir un tiquet en factura completa.",
    "gl-ES":
      "Non se poden devolver cartos do abono que se emitiu ao converter o tícket nunha factura completa.",
  },
  filing_versions_unusable: FIGURES_UNCHECKED,
  filed_figures_unreadable: FIGURES_UNCHECKED,
  filed_figures_changed: FIGURES_UNCHECKED,
};

/** `sale.correction_scope_invalid`'s words by its `reason` where it is not about the dishes chosen. */
const CORRECTION_SCOPE_INVALID: Record<string, { en: string; es: string } & RegionalStaffText> = {
  nothing_to_reverse: {
    "eu-ES": "Tiket edo faktura honetan ez da aurrerakinik kendu.",
    en: "This receipt or invoice takes off no advance payment.",
    es: "Este ticket o factura no descuenta ningún pago a cuenta.",
    "ca-ES": "Al tiquet o a la factura no s’hi ha descomptat cap pagament a compte.",
    "ca-ES-valencia": "En el tiquet o en la factura no s’ha descomptat cap pagament a compte.",
    "gl-ES": "Neste tícket ou factura non se descontou ningún pagamento a conta.",
  },
};

/** Why the fiscal regime would not credit a receipt, by its `reason`; both
 * `fiscal.credit_not_admitted` and `sale.reissue_not_admitted` carry these. */
const CREDIT_NOT_ADMITTED: Record<string, { en: string; es: string } & RegionalStaffText> = {
  unsupported: {
    "eu-ES": "Lokal honetan ezin dira tiketak faktura oso bihurtu.",
    en: "Receipts cannot be made full invoices at this venue.",
    es: "En este local los tickets no se pueden convertir en factura completa.",
    "ca-ES": "En aquest local no es poden convertir els tiquets en factures completes.",
    "ca-ES-valencia": "En este local no es poden convertir els tiquets en factures completes.",
    "gl-ES": "Neste local non se poden converter os tíckets en facturas completas.",
  },
  missing: {
    "eu-ES": "Ez da tiket honen erregistrorik aurkeztu. Ezin da faktura oso bihurtu.",
    en: "This receipt has no filing record, so it cannot become a full invoice.",
    es: "Este ticket no tiene registro presentado, así que no se puede convertir en factura completa.",
    "ca-ES": "El tiquet no té registre de facturació i no es pot convertir en factura completa.",
    "gl-ES":
      "Este tícket non ten rexistro de facturación. Non se pode converter nunha factura completa.",
  },
  voided: {
    "eu-ES": "Tiket hau baliogabetu da. Ez dago zer fakturatu.",
    en: "This receipt was cancelled, so there is nothing to invoice.",
    es: "Este ticket se anuló, así que no hay nada que facturar.",
    "ca-ES": "El tiquet s’ha anul·lat i no hi ha res per facturar.",
    "ca-ES-valencia": "El tiquet s’ha anul·lat i no hi ha res per a facturar.",
    "gl-ES": "Anulouse este tícket. Non hai nada que facturar.",
  },
  not_simplified: {
    "eu-ES": "Hau ez da tiketa. Ezin da faktura oso bihurtu.",
    en: "This is not a receipt, so it cannot become a full invoice.",
    es: "Esto no es un ticket, así que no se puede convertir en factura completa.",
    "ca-ES": "Només els tiquets es poden convertir en factures completes.",
    "gl-ES": "Só os tíckets se poden converter en facturas completas.",
  },
  filing_versions_unusable: {
    "eu-ES":
      "Ezin dira tiket honen aurkeztutako zenbatekoak egiaztatu. Ezin da tiketa faktura oso bihurtu.",
    en: "This receipt's filed figures cannot be checked, so it cannot become a full invoice.",
    es: "No se pueden comprobar las cifras presentadas de este ticket, así que no se puede convertir en factura completa.",
    "ca-ES":
      "No es poden comprovar els imports del registre del tiquet. No es pot convertir en factura completa.",
    "gl-ES":
      "Non se poden comprobar os importes que figuran no rexistro deste tícket. Non se pode converter nunha factura completa.",
  },
};

/** Why `sale.reissue_not_admitted` refused, by its `reason` (packages/core/src/record-reissue.ts). */
const REISSUE_NOT_ADMITTED: Record<string, { en: string; es: string } & RegionalStaffText> = {
  ...CREDIT_NOT_ADMITTED,
  already_reissued: {
    "eu-ES": "Tiket hau dagoeneko faktura osoa da.",
    en: "This receipt is already a full invoice.",
    es: "Este ticket ya es una factura completa.",
    "ca-ES": "El tiquet ja s’ha convertit en factura completa.",
    "gl-ES": "Este tícket xa se converteu nunha factura completa.",
  },
  is_credit: {
    "eu-ES":
      "Abonu hau tiketa faktura oso bihurtzean egin zen. Abonua bera ezin da faktura oso bihurtu.",
    en: "This is the credit made when its receipt became a full invoice, so it cannot become one itself.",
    es: "Es el abono hecho al convertir su ticket en factura completa, así que no puede convertirse en una.",
    "ca-ES":
      "L’abonament que es va emetre en convertir el tiquet en factura completa no es pot convertir en una factura completa.",
    "gl-ES":
      "Non se pode converter nunha factura completa o abono que se emitiu ao converter o tícket.",
  },
  nothing_left: {
    "eu-ES": "Tiket honetako guztia itzuli da. Ez dago zer fakturatu.",
    en: "Everything on this receipt has been refunded, so there is nothing to invoice.",
    es: "Todo lo de este ticket se ha devuelto, así que no hay nada que facturar.",
    "ca-ES": "Ja s’ha retornat tot l’import del tiquet i no hi ha res per facturar.",
    "ca-ES-valencia": "Ja s’ha retornat tot l’import del tiquet i no hi ha res per a facturar.",
    "gl-ES": "Xa se devolveu todo o importe deste tícket. Non hai nada que facturar.",
  },
  correction_open: {
    "eu-ES": "Tiket honetako itzulketa bat abian da.",
    en: "A refund on this receipt is under way.",
    es: "Hay una devolución en curso en este ticket.",
    "ca-ES": "Hi ha una devolució en curs per a aquest tiquet.",
    "ca-ES-valencia": "Hi ha una devolució en curs per a este tiquet.",
    "gl-ES": "Hai unha devolución en curso neste tícket.",
  },
  refund_pending: {
    "eu-ES":
      "Tiket honetako txartel bidezko itzulketa bat txartel-enpresaren erantzunaren zain dago oraindik.",
    en: "A card refund on this receipt is still waiting for the card company.",
    es: "Una devolución con tarjeta de este ticket aún espera a la compañía de la tarjeta.",
    "ca-ES":
      "La devolució amb targeta del tiquet encara està pendent de resposta del proveïdor de la targeta.",
    "gl-ES": "Unha devolución con tarxeta deste tícket segue á espera do provedor de pagamentos.",
  },
  advance_taken_off: {
    "eu-ES": "Aurrerakin hau dagoeneko kendu da kontutik. Ezin da faktura oso bihurtu.",
    en: "This advance payment was already taken off the bill, so it cannot become a full invoice.",
    es: "Este pago a cuenta ya se descontó de la cuenta, así que no se puede convertir en factura completa.",
    "ca-ES":
      "El pagament a compte ja s’ha descomptat del compte i no es pot convertir en factura completa.",
    "gl-ES":
      "O pagamento a conta xa se descontou da conta. Non se pode converter nunha factura completa.",
  },
};

/** Why `tab.free_item_with_dish` refused, by its `reason`. */
const FREE_ITEM_WITH_DISH: Record<string, { en: string; es: string } & RegionalStaffText> = {
  free_item: {
    "eu-ES":
      "Plater hau doan eman zen. Kontuko ordaindutako azken platerarekin batera bakarrik itzul daiteke haren zenbatekoa.",
    en: "This dish was given free, so it is refunded only together with the last paid dish on the bill.",
    es: "Este plato fue por invitación, así que solo devuelve dinero junto con el último plato pagado de la cuenta.",
    "ca-ES":
      "El plat era de franc i només es pot incloure en la devolució de l’últim plat pagat del compte.",
    "gl-ES": "Este prato foi de balde. Só se inclúe na devolución do último prato pagado da conta.",
  },
  served: {
    "eu-ES":
      "Honekin batera doan emandako plater bat zerbitzatu da dagoeneko. Ezin da honekin batera itzuli.",
    en: "A dish given free with this one has been served, so it cannot come back with it.",
    es: "Un plato por invitación que iba con este ya se ha servido, así que no puede volver con él.",
    "ca-ES":
      "El plat de franc que anava amb aquest plat ja s’ha servit i no es pot incloure en la devolució.",
    "ca-ES-valencia":
      "El plat de franc que anava amb este plat ja s’ha servit i no es pot incloure en la devolució.",
    "gl-ES":
      "Xa se serviu un prato de balde que acompañaba este. Non se pode incluír na devolución.",
  },
  not_listed: {
    "eu-ES":
      "Honekin batera doan emandako plater bat itzuliko da. Horregatik aldatu da zenbatekoa.",
    en: "A dish given free comes back with this one, so the amount has changed.",
    es: "Un plato por invitación vuelve con este, así que el importe ha cambiado.",
    "ca-ES": "La devolució inclou un plat de franc i l’import ha canviat.",
    "gl-ES": "A devolución inclúe un prato de balde e cambiou o importe.",
  },
};

const FREE_ITEM_AT_FINISH: Record<string, { en: string; es: string } & RegionalStaffText> = {
  free_item: {
    "eu-ES":
      "Leihoa ireki zenetik kontua aldatu da. Doan emandako plater bat ezin da jada hemen aukeratutako ordaindutako platerekin batera itzuli. Leihoak egungo kontua erakusten du.",
    en: "A dish given free on this bill can no longer come back with the paid dishes chosen here: the bill changed since this window opened. The window now shows it as it is.",
    es: "Un plato por invitación de esta cuenta ya no puede volver con los platos pagados elegidos aquí: la cuenta ha cambiado desde que se abrió esta ventana. La ventana ya la muestra como está.",
    "ca-ES":
      "El compte ha canviat des que es va obrir la finestra i ja no es pot incloure el plat de franc en la devolució dels plats pagats que has triat.",
    "gl-ES":
      "A conta cambiou desde que se abriu a xanela. Xa non se pode incluír o prato de balde na devolución dos pratos pagados que escolliches.",
  },
  not_listed: {
    "eu-ES":
      "Leihoa ireki zenetik kontua aldatu da. Orain doan emandako plater bat ere itzuliko da hemen aukeratutako ordaindutako platerekin batera. Leihoak egungo kontua erakusten du.",
    en: "A dish given free on this bill now comes back with the paid dishes chosen here: the bill changed since this window opened. The window now shows it as it is.",
    es: "Un plato por invitación de esta cuenta ahora vuelve con los platos pagados elegidos aquí: la cuenta ha cambiado desde que se abrió esta ventana. La ventana ya la muestra como está.",
    "ca-ES":
      "El compte ha canviat des que es va obrir la finestra. La devolució dels plats pagats que has triat ara inclou un plat de franc.",
    "gl-ES":
      "A conta cambiou desde que se abriu a xanela. A devolución dos pratos pagados que escolliches agora inclúe un prato de balde.",
  },
};

/** `tab.free_item_with_dish` refusing Finish table, in that window's words. */
export function freeItemAtFinishMessage(reason: unknown, locale: string = currentLocale()): string {
  return typeof reason === "string" && Object.hasOwn(FREE_ITEM_AT_FINISH, reason)
    ? pickLocale(FREE_ITEM_AT_FINISH[reason]!, locale)
    : codeMessage("tab.free_item_with_dish", locale);
}

/** `advance.taken_off_final_invoice` while the bill is not fully paid. */
const TAKEN_OFF_NOT_FULLY_PAID = {
  "eu-ES":
    "Kontuaren agiria{invoiceNumber}: aurrerakina kontutik kendu da eta kontua ez dago oraindik guztiz ordainduta. Tiket edo faktura honetatik ezin da plateren dirurik edo bestelako zenbatekorik itzuli.",
  en: "This advance payment was taken off the bill{invoiceNumber}, which is not fully paid yet, so dishes or goodwill cannot be refunded from this ticket or invoice.",
  es: "Este pago a cuenta se descontó de la cuenta{invoiceNumber}, que aún no está pagada del todo, así que no se puede devolver desde este ticket o factura dinero de platos o por cortesía.",
  "ca-ES":
    "El pagament a compte s’ha descomptat del compte{invoiceNumber}, que encara no s’ha pagat del tot. Des del tiquet o la factura no es poden retornar diners pels plats o per cortesia.",
  "gl-ES":
    "O pagamento a conta descontouse da conta{invoiceNumber}, que aínda non está pagada de todo. Non se poden devolver cartos por pratos ou por cortesía desde este tícket ou factura.",
};

/** `order.dining_fixed` by the way the order is sold. */
const DINING_FIXED: Record<string, { en: string; es: string } & RegionalStaffText> = {
  eat_in: {
    "eu-ES": "Eskaera hau hemen hartzekoa da eta ezin da eramateko jarri.",
    en: "This order is sold to eat here and cannot be changed to take away",
    es: "Este pedido se vende para tomar aquí y no se puede cambiar a para llevar",
    "ca-ES": "Aquesta comanda és per menjar aquí i no es pot canviar a Per emportar",
    "ca-ES-valencia": "Esta comanda és per a menjar ací i no es pot canviar a Per a emportar",
    "gl-ES": "O pedido é para comer aquí e non se pode cambiar a Para levar",
  },
  takeaway: {
    "eu-ES": "Eskaera hau eramatekoa da eta ezin da hemen hartzeko jarri.",
    en: "This order is sold to take away and cannot be changed to eat here",
    es: "Este pedido se vende para llevar y no se puede cambiar a para tomar aquí",
    "ca-ES": "Aquesta comanda és per emportar i no es pot canviar a Per menjar aquí",
    "ca-ES-valencia": "Esta comanda és per a emportar i no es pot canviar a Per a menjar ací",
    "gl-ES": "O pedido é para levar e non se pode cambiar a Para comer aquí",
  },
};

const FINISH_BOOKING_ADVANCE = {
  "eu-ES":
    "Erreserbaren ordainketa ({advances}) kontu honen guztizkoa baino handiagoa da ({mealTotal}).",
  en: "The booking's payment ({advances}) is more than this bill would come to ({mealTotal}).",
  es: "El pago de la reserva ({advances}) es mayor que lo que quedaría en esta cuenta ({mealTotal}).",
  "ca-ES":
    "El pagament de la reserva ({advances}) supera el que quedaria en aquest compte ({mealTotal}).",
  "ca-ES-valencia":
    "El pagament de la reserva ({advances}) supera el que quedaria en este compte ({mealTotal}).",
  "gl-ES": "O pagamento da reserva ({advances}) supera o que quedaría nesta conta ({mealTotal}).",
};

/** A `bill.below_advances` met seating a Counter order, whose set menus lower its total. */
const SEATED_BELOW_ADVANCES = {
  "ca-ES":
    "Amb els menús de la taula, el total de la comanda quedaria {excess} per sota dels {advances} ja pagats amb el seu propi tiquet o factura.",
  "ca-ES-valencia":
    "Amb els menús de la taula, el total de la comanda quedaria {excess} per davall dels {advances} ja pagats amb el seu propi tiquet o factura.",
  "eu-ES":
    "Mahaiko menuekin, eskaeraren guztizkoa bere tiket edo fakturarekin jada ordaindutakoa ({advances}) baino {excess} txikiagoa izango litzateke.",
  en: "The set menus at the table would make this order cost {excess} less than the {advances} already paid with its own receipt or invoice.",
  es: "Los menús de la mesa dejarían el total de este pedido {excess} por debajo de los {advances} ya pagados con su propio ticket o factura.",
  "gl-ES":
    "Cos menús pechados da mesa, o pedido custaría {excess} menos que os {advances} xa pagados co seu propio tícket ou factura.",
};
const SEATED_BELOW_ADVANCES_UNPRICED = {
  "ca-ES":
    "Una part de la comanda ja s’ha pagat amb el seu propi tiquet o factura. Amb els menús de la taula, el total quedaria per sota d’aquest import.",
  "ca-ES-valencia":
    "Una part de la comanda ja s’ha pagat amb el seu propi tiquet o factura. Amb els menús de la taula, el total quedaria per davall d’este import.",
  "eu-ES":
    "Eskaera honen zati bat bere tiket edo fakturarekin ordaindu da. Mahaiko menuekin guztizkoa zenbateko horren azpitik geratuko litzateke.",
  en: "Part of this order was paid with its own receipt or invoice. The set menus at the table would bring the total below that amount.",
  es: "Parte de este pedido se pagó con su propio ticket o factura. Los menús de la mesa dejarían el total por debajo de ese importe.",
  "gl-ES":
    "Parte deste pedido pagouse co seu propio tícket ou factura. Cos menús pechados da mesa, o total quedaría por debaixo dese importe.",
};

const NAMED_STATION_MESSAGES = {
  "ticket.already_started": {
    "eu-ES": "Partida honetan elementua prestatzen hasi dira eta ezin da aldatu: {name}.",
    en: "{name} has already started this item, so it can no longer be changed.",
    es: "{name} ya ha empezado este artículo, así que ya no se puede cambiar.",
    "ca-ES": "{name} ja ha començat a preparar el plat i no es pot canviar.",
    "gl-ES": "{name} xa comezou a preparar o prato e non se pode cambiar.",
  },
  "ticket.already_fired": {
    "eu-ES": "Elementua partida honetara bidali da eta ezin da aldatu: {name}.",
    en: "This item has already been sent to {name} and cannot be changed.",
    es: "Este artículo ya se ha enviado a {name} y no se puede cambiar.",
    "ca-ES": "El plat ja s’ha enviat a {name} i no es pot canviar.",
    "gl-ES": "O prato xa se enviou a {name} e non se pode cambiar.",
  },
};

/** Whether {@link codeMessage} has words of its own for `code`, rather than the sentence for a
 * failure whose cause is unknown. */
export function codeHasWords(code: string): boolean {
  if (code === "server.internal") return false;
  return code === "venue.time_zone_not_ready" || Object.hasOwn(CODE_MESSAGES, code);
}

const PAID_BY_ADVANCES = {
  "eu-ES": "Aurrerakin hauekin ordaindu zen hau: {invoiceNumbers}.",
  en: "The advance payments {invoiceNumbers} paid for this.",
  es: "Los pagos a cuenta {invoiceNumbers} pagaron esto.",
  "ca-ES": "El plat es va pagar amb els pagaments a compte {invoiceNumbers}.",
  "gl-ES": "Este prato pagouse cos pagamentos a conta {invoiceNumbers}.",
};

function paidByAdvanceMessage(locale: string, params?: { invoiceNumbers?: unknown }): string {
  const numbers = params?.invoiceNumbers;
  if (
    !Array.isArray(numbers) ||
    numbers.length === 0 ||
    !numbers.every((number): number is string => typeof number === "string")
  )
    return pickLocale(GENERIC, locale);
  if (numbers.length === 1)
    return pickLocale(CODE_MESSAGES["give_back.paid_by_advance"]!, locale).replace(
      "{invoiceNumber}",
      () => numbers[0]!,
    );
  const listed = conjunctionList(
    numbers,
    pickLocale(
      { en: "en-GB", es: "es-ES", "ca-ES": "ca-ES", "gl-ES": "gl-ES", "eu-ES": "eu-ES" },
      locale,
    ),
  );
  return pickLocale(PAID_BY_ADVANCES, locale).replace("{invoiceNumbers}", () => listed);
}

export function refusalForDisplay(code: string, withApprover: boolean): string {
  return withApprover && code === "authorization.not_permitted" ? "override.not_permitted" : code;
}

/** Always a readable sentence, never the raw code. `locale` may be a full BCP-47 tag ("es-ES"). */
export function codeMessage(
  code: string,
  locale: string = currentLocale(),
  params?: {
    reason?: unknown;
    field?: unknown;
    dining?: unknown;
    stationName?: unknown;
    dishName?: unknown;
    invoiceNumber?: unknown;
    printer?: unknown;
    finalNotFullyPaid?: unknown;
    reopenBill?: unknown;
    money?: unknown;
    advances?: unknown;
    mealTotal?: unknown;
    excess?: unknown;
    cashTakes?: unknown;
    issuedOn?: unknown;
    invoiceNumbers?: unknown;
  },
): string {
  if (code === "override.not_permitted") return t(code, locale);
  if (
    code === "department_transfer.destination_invalid" &&
    (params?.field === "zoneId" || params?.field === "tableId")
  )
    return pickLocale(TRANSFER_DESTINATION[params.field], locale);
  if (code === "venue.time_zone_not_ready") return zoneAdmissionMessage(params?.reason, locale);
  if (code === "advance.taken_off_final_invoice") return takenOffMessage(locale, params);
  if (code === "invoice_correction.own_money_left" || code === "give_back.overpaid_first")
    return isMoney(params?.money)
      ? pickLocale(CODE_MESSAGES[code]!, locale).replace("{money}", () =>
          formatMoney(params.money as string, locale),
        )
      : pickLocale(GENERIC, locale);
  if (code === "tender.refunded_elsewhere" && isMoney(params?.money))
    return elsewhereText(params.money, locale);
  if (code === "give_back.paid_by_advance") return paidByAdvanceMessage(locale, params);
  if (code === "invoice_correction.advance_money_left")
    return isMoney(params?.money) && typeof params?.invoiceNumber === "string"
      ? pickLocale(CODE_MESSAGES[code]!, locale)
          .replace("{invoiceNumber}", () => params.invoiceNumber as string)
          .replace("{money}", () => formatMoney(params.money as string, locale))
      : pickLocale(GENERIC, locale);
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
        : code === "sale.correction_scope_invalid"
          ? CORRECTION_SCOPE_INVALID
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
  const message = pickLocale(
    code === "advance.exceeds_bill" && params?.reason === "finish" ? FINISH_BOOKING_ADVANCE : entry,
    locale,
  );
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
  if (code === "advance.exceeds_bill")
    return typeof params?.advances === "string" && typeof params.mealTotal === "string"
      ? message
          .replace("{advances}", () => formatMoney(params.advances as string, locale))
          .replace("{mealTotal}", () => formatMoney(params.mealTotal as string, locale))
      : pickLocale(GENERIC, locale);
  if (code === "bill.below_advances")
    return typeof params?.advances === "string"
      ? message.replace("{advances}", () => formatMoney(params.advances as string, locale))
      : message.replace(" ({advances})", "");
  if (typeof code !== "string" || !code.startsWith("set_menu.")) return message;
  const dishName =
    typeof params?.dishName === "string" ? params.dishName : pickLocale(UNNAMED_DISH, locale);
  return message.replaceAll("{dishName}", () => dishName);
}

/** " (A/1, 15 Oct 2026)" for an invoice number and its `YYYY-MM-DD` issue day; "" unless both are
 * given. */
function soldInvoice(invoiceNumber: unknown, issuedOn: unknown, locale: string): string {
  if (typeof invoiceNumber !== "string" || typeof issuedOn !== "string") return "";
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(issuedOn);
  if (day === null) return "";
  const issued = new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])));
  const date = formatAbsoluteDate(issued, locale, "UTC");
  return ` (${invoiceNumber}, ${date})`;
}

function takenOffMessage(
  locale: string,
  params:
    { invoiceNumber?: unknown; finalNotFullyPaid?: unknown; reopenBill?: unknown } | undefined,
): string {
  const message = pickLocale(
    params?.reopenBill === true || params?.finalNotFullyPaid === true
      ? TAKEN_OFF_NOT_FULLY_PAID
      : CODE_MESSAGES["advance.taken_off_final_invoice"]!,
    locale,
  );
  return message.replace(
    "{invoiceNumber}",
    typeof params?.invoiceNumber === "string" ? ` ${params.invoiceNumber}` : "",
  );
}

/** Whether `value` is a money amount. */
export function isMoney(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    decimal(value);
    return true;
  } catch {
    return false;
  }
}

function zoneAdmissionMessage(reason: unknown, locale: string): string {
  const key =
    reason === "missing" || reason === "invalid"
      ? "venue.time_zone_confirm"
      : reason === "restart_required"
        ? "venue.time_zone_restart"
        : "venue.time_zone_wait";
  return t(key, locale);
}

const GIVE_BACK_CHAIN_UNSOUND = {
  receipt: CODE_MESSAGES["invoice_correction.chain_unsound"]!,
  fullInvoice: {
    "eu-ES":
      "Waitron zerbitzariko tiket eta fakturen erregistroak egiaztatu behar dira. Orain ezin da plateren, bertan behera utzitako plateren edo bestelako itzulketen dirua itzuli edo erregistratu. Gehiegi ordaindutakoa itzul daiteke.",
    en: "Dishes, cancelled dishes or goodwill cannot be refunded or recorded now because the box's receipt and invoice records need checking, but the extra paid on top can be refunded.",
    es: "Ahora no se puede devolver ni registrar dinero de platos, de platos cancelados o por cortesía porque hay que revisar los registros de tickets y facturas del servidor, pero lo pagado de más sí se puede devolver.",
    "ca-ES":
      "Ara no es poden retornar ni registrar diners pels plats, pels plats cancel·lats o per cortesia perquè cal revisar els registres de tiquets i factures del servidor, però l’import pagat de més sí que es pot retornar.",
    "gl-ES":
      "Agora non se poden devolver nin rexistrar cartos por pratos, por pratos cancelados ou por cortesía porque os rexistros de tíckets e facturas do servidor están pendentes de revisión. O importe pagado de máis pódese devolver.",
  },
  fullInvoiceNoExtra: {
    "eu-ES":
      "Waitron zerbitzariko tiket eta fakturen erregistroak egiaztatu behar dira. Orain ezin da plateren, bertan behera utzitako plateren edo bestelako itzulketen dirua itzuli edo erregistratu.",
    en: "Dishes, cancelled dishes or goodwill cannot be refunded or recorded now because the box's receipt and invoice records need checking.",
    es: "Ahora no se puede devolver ni registrar dinero de platos, de platos cancelados o por cortesía porque hay que revisar los registros de tickets y facturas del servidor.",
    "ca-ES":
      "Ara no es poden retornar ni registrar diners pels plats, pels plats cancel·lats o per cortesia perquè cal revisar els registres de tiquets i factures del servidor.",
    "gl-ES":
      "Agora non se poden devolver nin rexistrar cartos por pratos, por pratos cancelados ou por cortesía porque os rexistros de tíckets e facturas do servidor están pendentes de revisión.",
  },
};

/** {@link codeMessage} as Give money back words it, where other choices stay open; `fullInvoice`
 * in `params` names the invoice a full invoice, and `extraOpen` says its extra paid can be refunded. */
export function giveBackReasonMessage(
  code: string,
  locale: string = currentLocale(),
  params?: Record<string, unknown>,
): string {
  if (code !== "invoice_correction.chain_unsound") return codeMessage(code, locale, params);
  const fullInvoice = params?.extraOpen === true ? "fullInvoice" : "fullInvoiceNoExtra";
  return pickLocale(
    GIVE_BACK_CHAIN_UNSOUND[params?.fullInvoice === true ? fullInvoice : "receipt"],
    locale,
  );
}

/** Why Money back under way cannot record the money given back, by the refusal's reason; each lets
 * Finish end it unrecorded. */
const GIVE_BACK_NEVER_RECORDED: Record<string, { en: string; es: string } & RegionalStaffText> = {
  voided: {
    "eu-ES": "Tiket hau baliogabetu da. Ezin da itzulketa bertan erregistratu.",
    en: "This receipt was cancelled, so the refund cannot be recorded on it.",
    es: "Este ticket se anuló, así que el dinero devuelto no se puede registrar en él.",
    "ca-ES": "El tiquet s’ha anul·lat i no s’hi pot registrar la devolució.",
    "gl-ES": "Anulouse este tícket e non se pode rexistrar nel a devolución.",
  },
  not_simplified: {
    "eu-ES": "Hemen ezin da itzulketa faktura honetan erregistratu.",
    en: "The refund cannot be recorded on this invoice here.",
    es: "Aquí no se puede registrar en esta factura el dinero devuelto.",
    "ca-ES": "Aquí no es pot registrar la devolució a la factura.",
    "ca-ES-valencia": "Ací no es pot registrar la devolució en la factura.",
    "gl-ES": "Aquí non se pode rexistrar a devolución nesta factura.",
  },
};

/** {@link GIVE_BACK_NEVER_RECORDED}'s words that name a receipt, for a full invoice. */
const FULL_INVOICE_NEVER_RECORDED: Record<string, { en: string; es: string } & RegionalStaffText> =
  {
    voided: {
      "eu-ES": "Faktura oso hau baliogabetu da. Ezin da itzulketa bertan erregistratu.",
      en: "This full invoice was cancelled, so the refund cannot be recorded on it.",
      es: "Esta factura completa se anuló, así que el dinero devuelto no se puede registrar en ella.",
      "ca-ES": "La factura completa s’ha anul·lat i no s’hi pot registrar la devolució.",
      "gl-ES": "Anulouse esta factura completa e non se pode rexistrar nela a devolución.",
    },
  };

/** Money back under way's words for a refusal by its code; only a full invoice's corrective needs
 * the registered address. */
const GIVE_BACK_NOT_RECORDED_BY_CODE: Record<
  string,
  { en: string; es: string } & RegionalStaffText
> = {
  "fiscal.taxpayer_domicile_missing": {
    "eu-ES":
      "Negozioaren zerga-helbidea falta da. Oraindik ezin da itzulketa faktura oso honetan erregistratu.",
    en: "The business's registered address is missing, so the refund cannot be recorded on this full invoice yet.",
    es: "Falta el domicilio fiscal del negocio, así que el dinero devuelto aún no se puede registrar en esta factura completa.",
    "ca-ES":
      "Falta el domicili fiscal del negoci. Encara no es pot registrar la devolució a la factura completa.",
    "ca-ES-valencia":
      "Falta el domicili fiscal del negoci. Encara no es pot registrar la devolució en la factura completa.",
    "gl-ES":
      "Falta o domicilio fiscal do negocio. Aínda non se pode rexistrar a devolución nesta factura completa.",
  },
};

/** Money back under way's words while the box's records need checking: a full invoice's money
 * back waits for them, a receipt's only its recording. */
const GIVE_BACK_RECORDS_NEED_CHECKING = {
  receipt: {
    "eu-ES":
      "Oraindik ezin da itzulketa tiket honetan erregistratu. Waitron zerbitzariko tiket eta fakturen erregistroak egiaztatu behar dira.",
    en: "The refund cannot be recorded on this receipt yet because the box's receipt and invoice records need checking.",
    es: "El dinero devuelto aún no se puede registrar en este ticket porque hay que revisar los registros de tickets y facturas del servidor.",
    "ca-ES":
      "Encara no es pot registrar la devolució al tiquet perquè cal revisar els registres de tiquets i factures del servidor.",
    "ca-ES-valencia":
      "Encara no es pot registrar la devolució en el tiquet perquè cal revisar els registres de tiquets i factures del servidor.",
    "gl-ES":
      "Aínda non se pode rexistrar a devolución neste tícket porque os rexistros de tíckets e facturas do servidor están pendentes de revisión.",
  },
  fullInvoice: {
    "eu-ES":
      "Faktura oso honetan ezin da diru gehiago itzuli edo erregistratu. Waitron zerbitzariko tiket eta fakturen erregistroak egiaztatu behar dira.",
    en: "No more can be refunded or recorded on this full invoice because the box's receipt and invoice records need checking.",
    es: "No se puede devolver ni registrar nada más en esta factura completa porque hay que revisar los registros de tickets y facturas del servidor.",
    "ca-ES":
      "No es pot retornar ni registrar res més en aquesta factura completa perquè cal revisar els registres de tiquets i factures del servidor.",
    "ca-ES-valencia":
      "No es pot retornar ni registrar res més en esta factura completa perquè cal revisar els registres de tiquets i factures del servidor.",
    "gl-ES":
      "Non se pode devolver nin rexistrar nada máis nesta factura completa porque os rexistros de tíckets e facturas do servidor están pendentes de revisión.",
  },
};

/** Any other refusal of recording: Finish is not offered while it holds. */
const GIVE_BACK_NOT_RECORDED_NOW = {
  receipt: {
    "eu-ES":
      "Orain ezin da itzulketa tiket honetan erregistratu. Horregatik ez dago «Amaitu» erabilgarri.",
    en: "The refund cannot be recorded on this receipt now, so Finish is not offered.",
    es: "El dinero devuelto no se puede registrar ahora en este ticket, así que no se ofrece Terminar.",
    "ca-ES": "Ara no es pot registrar la devolució al tiquet.",
    "ca-ES-valencia": "Ara no es pot registrar la devolució en el tiquet.",
    "gl-ES": "Agora non se pode rexistrar a devolución neste tícket.",
  },
  fullInvoice: {
    "eu-ES":
      "Orain ezin da itzulketa faktura oso honetan erregistratu. Horregatik ez dago «Amaitu» erabilgarri.",
    en: "The refund cannot be recorded on this full invoice now, so Finish is not offered.",
    es: "El dinero devuelto no se puede registrar ahora en esta factura completa, así que no se ofrece Terminar.",
    "ca-ES": "Ara no es pot registrar la devolució a la factura completa.",
    "ca-ES-valencia": "Ara no es pot registrar la devolució en la factura completa.",
    "gl-ES": "Agora non se pode rexistrar a devolución nesta factura completa.",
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
  UNNAMED_DISH,
  JOIN_RETRY,
  FIGURES_UNCHECKED,
  TRANSFER_DESTINATION,
  CASH_TAKES,
  DEFERRED_INELIGIBLE,
  CORRECTION_NOT_ADMITTED,
  CORRECTION_SCOPE_INVALID,
  CREDIT_NOT_ADMITTED,
  REISSUE_NOT_ADMITTED,
  FREE_ITEM_WITH_DISH,
  FREE_ITEM_AT_FINISH,
  TAKEN_OFF_NOT_FULLY_PAID,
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
  PAID_BY_ADVANCES,
};
