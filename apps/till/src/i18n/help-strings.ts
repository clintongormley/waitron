// The till's help-mode texts, kept apart from `strings.ts`. English is the source of truth and `helpEs`
// is typed `Record<HelpKey, string>`, so a key added without its Spanish sibling fails typecheck.
import { staffCatalogueText } from "@waitron/shared";
import { currentLocale } from "./t.js";

export const helpEn = {
  "help.label": "Help",
  "help.badge_label": "Help: {part}",
  "help.guide_link": "Read more in the guide",
  "help.guide_title": "Guide",
  "help.guide_close": "Close",
  "help.deferred_close":
    "For a customer who pays the bill later, outside Waitron. Confirming closes the bill for good with its invoice, and records no further payment. A payment the bill already holds is kept. On the dashboard's Sales & takings page, choose Download for accountant (XLSX) to find these bills on their own sheet.",
  "help.payment":
    "Choose an amount, an equal share, items, or the whole amount left. On a table, Split equally sets the guests with − and +; at the Counter it asks how many people are still to pay. After a part payment, go on to the next guest.",
  "help.give_money_back":
    "Refund a guest: for a dish, as goodwill, or the extra paid on top. If you close it before it is all refunded, tap the refunds strip at the top of Find a bill and choose the receipt; if it is not there, open Refund on the receipt again on this device.",
  "help.floor.tables_map":
    "Tap a free table to seat guests, or a table in use to go back to its order. Hold a table and let go to see its details; hold and drag to move it for today. If Take the order or Check the table appears, tap Snooze 5 min in Details to come back later. On Check the table, tap Checked once you have seen the guests.",
  "help.floor.tables_map_view":
    "Tap a table in use to go back to its order. Hold a table and let go to see its details. Its details show Take the order when no order has been sent.",
  "help.floor.tables_list":
    "Tap a table in use to go back to its order, or, if you may take orders, a free table to seat guests. A table marked Clear the table has a button for that; so does one marked Move the table, if you may take orders. If you may take orders, tap Snooze 5 min on Take the order or Check the table to come back later, or Checked on Check the table once you have seen the guests.",
  "help.floor.layout_due":
    "Update layout moves this zone's free tables to the new plan now. Tables with guests or still to clear keep their place until they are free, then show Needs moving. Free tables that you took off return according to the new plan.",
  "help.floor.needs_moving":
    "Nobody can be seated at this table until this is settled. Leave it here keeps the table where it stands until the tables are next laid out, so it can be used straight away.",
  "help.menu.dishes":
    "Tap a dish to add it. Hold it down, or press Shift+F10 on it, to see its allergens and diet labels first. A search also lists matches on the other menus you can order from.",
  "help.order.send":
    "Send sends every new dish that can go; a held course waits at the station until it is fired. Hold a dish to choose some, then send just those now, move them or remove them.",
  "help.more.profile":
    "Switches this device to another profile it is approved for. Park or clear the order in progress first.",
  "help.more.equipment":
    "Chooses what this device prints receipts, payment slips and invoices on, which card reader it uses and which cash drawer it opens. Pick each from the list; a printer or card reader can also be scanned by its sticker.",
  "help.more.transfers":
    "Asks another department to take over the current tab, and shows the tabs other departments send you to accept or decline. Your department stays responsible for a tab until the other accepts it.",
  "help.kitchen.card":
    "Use Start or Ready beside a dish, or the button below for the whole card. Undo returns one row to Preparing. On a Ready card, Back to Preparing returns all its dishes. A dashed card is on hold. Cards turn amber, then red, as they wait.",
  "help.kitchen.cards_part": "Cards",
  "help.kitchen.columns":
    "Tap a heading to fold its column. Use Columns to choose which columns show, and in what order.",
  "help.kitchen.notices":
    "Read each change, which names its order, then tap Got it. Got it clears it from every screen at this station; it does not change the card.",
  "help.kitchen.merge":
    "Tabs shows one station at a time. A red dot warns of late work and a red dot with a halo marks forgotten work. Merged puts the stations you control on one board. This device remembers your choice.",
  "help.pass.card":
    "Each card is an order from a table or the counter. Fire, where it shows, sends the card's dishes marked Waiting for the pass to their stations to be cooked. Cards waiting to be fired have a dashed border. When a waiter has asked for them, the heading shows how long ago. The whole border turns amber, then red, as the dishes wait.",
  "help.pass.ready":
    "Marks the food on this card ready at every station, including dishes this screen doesn't show. Dishes not yet sent to cook stay as they are.",
} as const;

export type HelpKey = keyof typeof helpEn;

export const helpEs: Record<HelpKey, string> = {
  "help.label": "Ayuda",
  "help.badge_label": "Ayuda: {part}",
  "help.guide_link": "Más información en la guía",
  "help.guide_title": "Guía",
  "help.guide_close": "Cerrar",
  "help.deferred_close":
    "Para un cliente que paga la cuenta más tarde, fuera de Waitron. Al confirmar, la cuenta se cierra definitivamente con su factura y no se registra ningún otro pago. Un pago que la cuenta ya tenga se conserva. En la página Ventas y recaudación del panel, elige Descargar para tu gestor (XLSX) para ver estas cuentas en su propia hoja.",
  "help.payment":
    "Elige una cantidad, una parte igual, artículos o todo lo que queda. En una mesa, Dividir a partes iguales fija los comensales con − y +; en Mostrador pregunta cuántas personas quedan por pagar. Tras un pago parcial, sigue con el siguiente comensal.",
  "help.give_money_back":
    "Devuelve dinero a un cliente: por un plato, por cortesía o lo pagado de más. Si la cierras antes de que se devuelva todo el dinero, toca la franja de devoluciones de arriba en Buscar cuenta y elige el ticket; si no está, vuelve a abrir Devolución en el ticket en este dispositivo.",
  "help.floor.tables_map":
    "Toca una mesa libre para sentar a los clientes, o una ocupada para volver a su pedido. Mantén pulsada una mesa y suéltala para ver sus detalles; mantenla y arrástrala para moverla hoy. Si aparece Tomar nota o Pasar por la mesa, toca Posponer 5 min en los detalles para volver más tarde. En Pasar por la mesa, toca Revisada cuando ya hayas visto a los clientes.",
  "help.floor.tables_map_view":
    "Toca una mesa ocupada para volver a su pedido. Mantén pulsada una mesa y suéltala para ver sus detalles. Sus detalles muestran Tomar nota cuando aún no se ha enviado un pedido.",
  "help.floor.tables_list":
    "Toca una mesa ocupada para volver a su pedido o, si puedes tomar pedidos, una libre para sentar a los clientes. Una mesa con el aviso Recoger la mesa tiene un botón para ello; una con Mover la mesa también, si puedes tomar pedidos. Si puedes tomar pedidos, toca Posponer 5 min en Tomar nota o Pasar por la mesa para volver más tarde, o Revisada en Pasar por la mesa cuando ya hayas visto a los clientes.",
  "help.floor.layout_due":
    "Actualizar plano coloca ya las mesas libres de esta zona según el plano nuevo. Las mesas con clientes o por recoger se quedan donde están hasta quedar libres, y entonces aparecen Por mover. Las mesas libres que hayas quitado vuelven según el plano nuevo.",
  "help.floor.needs_moving":
    "No se puede sentar a nadie en esta mesa hasta resolverlo. Dejar aquí mantiene la mesa donde está hasta la próxima vez que se prepare la sala, y así se puede usar ya.",
  "help.menu.dishes":
    "Toca un plato para añadirlo. Mantenlo pulsado, o pulsa Mayús+F10 sobre él, para ver antes sus alérgenos y etiquetas de dieta. Una búsqueda también muestra coincidencias en las otras cartas de las que puedes pedir.",
  "help.order.send":
    "Enviar envía todos los platos nuevos que pueden salir; los de un orden del plato en espera quedan en la estación hasta que se marcha. Mantén pulsado un plato para elegir algunos y luego envía solo esos ya, muévelos o quítalos.",
  "help.more.profile":
    "Cambia este dispositivo a otro perfil para el que está aprobado. Antes, aparca o vacía el pedido en curso.",
  "help.more.equipment":
    "Elige dónde imprime este dispositivo los tickets, los justificantes de pago y las facturas, qué lector de tarjetas usa y qué cajón abre. Elige cada uno de la lista; una impresora o un lector de tarjetas también se puede escanear por su pegatina.",
  "help.more.transfers":
    "Pide a otro departamento que se haga cargo de la cuenta actual y muestra las cuentas que otros departamentos te envían para aceptarlas o rechazarlas. Tu departamento sigue siendo responsable hasta que el otro la acepte.",
  "help.kitchen.card":
    "Toca Empezar o Listo junto a un plato, o el botón de abajo para toda la tarjeta. Deshacer devuelve una fila a Preparando. En una tarjeta lista, Devolver a Preparando devuelve todos los platos. Una tarjeta con borde discontinuo está en espera. Las tarjetas pasan a ámbar y luego a rojo mientras esperan.",
  "help.kitchen.cards_part": "Tarjetas",
  "help.kitchen.columns":
    "Toca una cabecera para plegar su columna. Con Columnas eliges qué columnas se ven y en qué orden.",
  "help.kitchen.notices":
    "Lee cada cambio, que nombra su pedido, y toca Entendido. Entendido lo quita de todas las pantallas de esta estación; no cambia la tarjeta.",
  "help.kitchen.merge":
    "Pestañas muestra una estación cada vez. Un punto rojo avisa de retrasos y un punto rojo con un halo indica pedidos olvidados. Todo junto pone las estaciones a tu cargo en un solo tablero. Este dispositivo recuerda tu elección.",
  "help.pass.card":
    "Cada tarjeta es un pedido de una mesa o del mostrador. Marchar, donde aparece, manda a sus estaciones los platos de la tarjeta que dicen Esperando al pase, para que los preparen. Las tarjetas pendientes de marchar tienen el borde discontinuo. Si el camarero ya las ha pedido, la cabecera muestra hace cuánto. Todo el borde pasa a ámbar y luego a rojo mientras esperan los platos.",
  "help.pass.ready":
    "Marca como lista la comida de esta tarjeta en todas las estaciones, también los platos que esta pantalla no muestra. Los platos que aún no se han mandado a preparar se quedan como están.",
};
const helpCatalogues: Record<string, Partial<Record<HelpKey, string>>> = {
  en: helpEn,
  "en-GB": helpEn,
  es: helpEs,
  "es-ES": helpEs,
  "ca-ES": {
    "help.more.transfers":
      "Sol·licita el traspàs del compte actual a un altre departament. Els traspassos entrants es poden acceptar o rebutjar. El teu departament continua sent responsable del compte fins que l’altre accepti el traspàs.",
    "help.deferred_close":
      "Per a clients que pagaran més tard, fora de Waitron. En confirmar, tanques el compte definitivament amb la factura i no s’hi registra cap altre pagament. Els pagaments fets es mantenen. Al tauler, «Descarrega per a la gestoria (XLSX)» de «Vendes i cobraments» inclou un full amb els comptes ajornats.",
    "help.give_money_back":
      "Pots retornar diners per un plat, per cortesia o per un import pagat de més. Si tanques la finestra abans de completar la devolució, toca la franja de devolucions en curs a la part superior de «Cerca un compte» i tria el tiquet. Si no hi és, torna a obrir «Devolució» al tiquet des d’aquest dispositiu.",
    "help.payment":
      "Tria un import, una part igual, els plats o tot el que queda per pagar. En una taula, «Divideix a parts iguals» ajusta el nombre de comensals amb − i +. Al taulell, la pantalla pregunta quantes persones encara han de pagar. Després d’un pagament parcial, continua amb el comensal següent.",
    "help.menu.dishes":
      "Toca un plat per afegir-lo. Mantén-lo premut o prem Maj+F10 per veure’n abans els al·lèrgens i les dietes. La cerca també troba plats en les altres cartes de les quals pots demanar.",
    "help.order.send":
      "Envia tramet tots els plats nous que poden sortir. Els plats en espera no es preparen fins que toques «Envia ara». Mantén premut un plat per seleccionar-lo i poder enviar, moure o treure només els plats seleccionats.",
    "help.more.equipment":
      "Tria on imprimeix aquest dispositiu els tiquets, els justificants de pagament i les factures, quin lector de targetes fa servir i quin calaix obre. Pots triar de la llista o escanejar l’adhesiu d’una impressora o d’un lector de targetes.",
    "help.kitchen.card":
      "Toca Comença o A punt al costat d’un plat, o el botó de sota per a tota la targeta. Desfés torna una fila a En preparació. En una targeta a punt, Torna a En preparació hi torna tots els plats. Una vora discontínua indica una espera. Les targetes passen a ambre i després a vermell mentre esperen.",
    "help.kitchen.cards_part": "Targetes",
    "help.kitchen.columns":
      "Toca la capçalera d’una columna per plegar-la. A «Columnes» tries quines es mostren i en quin ordre.",
    "help.kitchen.notices":
      "Llegeix cada canvi, que indica la comanda, i toca «D’acord». Això treu l’avís de totes les pantalles d’aquesta estació sense canviar la targeta.",
    "help.kitchen.merge":
      "Pestanyes mostra una estació cada vegada. Un punt vermell avisa dels retards i un punt vermell amb un halo indica comandes oblidades. Tot junt posa les estacions al teu càrrec en un sol tauler. El dispositiu recorda la tria.",
    "help.pass.card":
      "Cada targeta és una comanda d’una taula o del taulell. «Envia ara» envia els plats marcats «Pendent del passe» a les seves estacions perquè els preparin. Les targetes pendents d’enviar tenen la vora discontínua. Si el personal de sala ja les ha demanades, la capçalera indica quan. Tota la vora passa a ambre i després a vermell mentre esperen els plats.",
    "help.pass.ready":
      "Marca els plats d’aquesta targeta com a preparats a totes les estacions, també els que no es mostren en aquesta pantalla. Els plats que encara no s’han enviat a preparar es queden com estan.",
    "help.label": "Ajuda",
    "help.badge_label": "Ajuda: {part}",
    "help.guide_link": "Més informació a la guia",
    "help.guide_title": "Guia",
    "help.guide_close": "Tanca",
    "help.floor.tables_map":
      "Toca una taula lliure per fer-hi seure els comensals o una d’ocupada per tornar a la comanda. Mantén premuda una taula i deixa-la anar per veure’n els detalls. Mantén-la premuda i arrossega-la per moure-la només avui. Si hi diu Pren nota o Passa per la taula, toca Ajorna 5 min als detalls per tornar-hi més tard. A Passa per la taula, toca Revisada quan ja hagis vist els comensals.",
    "help.floor.tables_map_view":
      "Toca una taula ocupada per tornar a la comanda. Mantén premuda la taula i deixa-la anar per veure’n els detalls. Si encara no s’ha enviat cap comanda, als detalls hi diu Pren nota.",
    "help.floor.tables_list":
      "Toca una taula ocupada per tornar a la comanda o, si pots prendre comandes, una de lliure per fer-hi seure comensals. Una taula amb l’avís Recull la taula té un botó per marcar-la com a recollida. Una amb Mou la taula també en té un si pots prendre comandes. Si pots prendre comandes, toca Ajorna 5 min a Pren nota o Passa per la taula per tornar-hi més tard, o Revisada a Passa per la taula quan ja hagis vist els comensals.",
    "help.floor.layout_due":
      "Actualitza el plànol col·loca ara les taules lliures d’aquesta zona segons el plànol nou. Les taules amb comensals o per recollir es queden on són fins que queden lliures. Aleshores es marquen Per moure. Les taules lliures que has retirat tornen segons el plànol nou.",
    "help.floor.needs_moving":
      "No es pot fer seure ningú en aquesta taula fins que s’hagi resolt. Deixa-la aquí manté la taula al seu lloc fins que es torni a preparar la sala i permet fer-la servir de seguida.",
  },
  "ca-ES-valencia": {
    "help.more.transfers":
      "Sol·licita el traspàs del compte actual a un altre departament. Els traspassos entrants es poden acceptar o rebutjar. El teu departament continua sent responsable del compte fins que l’altre accepte el traspàs.",
    "help.deferred_close":
      "Per a clients que pagaran més tard, fora de Waitron. En confirmar, tanques el compte definitivament amb la factura i no s’hi registra cap altre pagament. Els pagaments fets es mantenen. En el tauler, «Descarrega per a la gestoria (XLSX)» de «Vendes i cobraments» inclou un full amb els comptes ajornats.",
    "help.give_money_back":
      "Pots retornar diners per un plat, per cortesia o per un import pagat de més. Si tanques la finestra abans de completar la devolució, toca la franja de devolucions en curs en la part superior de «Busca un compte» i tria el tiquet. Si no hi està, torna a obrir «Devolució» en el tiquet des d’este dispositiu.",
    "help.payment":
      "Tria un import, una part igual, els plats o tot el que queda per pagar. En una taula, «Dividix a parts iguals» ajusta el nombre de comensals amb − i +. Al taulell, la pantalla pregunta quantes persones encara han de pagar. Després d’un pagament parcial, continua amb el comensal següent.",
    "help.menu.dishes":
      "Toca un plat per a afegir-lo. Mantín-lo premut o prem Maj+F10 per a vore’n abans els al·lèrgens i les dietes. La busca també troba plats en les altres cartes de les quals pots demanar.",
    "help.order.send":
      "Envia tramet tots els plats nous que poden eixir. Els plats en espera no es preparen fins que toques «Envia ara». Mantín premut un plat per a seleccionar-lo i poder enviar, moure o traure només els plats seleccionats.",
    "help.more.equipment":
      "Tria on imprimix este dispositiu els tiquets, els justificants de pagament i les factures, quin lector de targetes fa servir i quin calaix obri. Pots triar de la llista o escanejar l’adhesiu d’una impressora o d’un lector de targetes.",
    "help.kitchen.card":
      "Toca Comença o A punt al costat d’un plat, o el botó de davall per a tota la targeta. Desfés torna una fila a En preparació. En una targeta a punt, Torna a En preparació hi torna tots els plats. Una vora discontínua indica una espera. Les targetes passen a ambre i després a roig mentre esperen.",
    "help.kitchen.columns":
      "Toca la capçalera d’una columna per a plegar-la. En «Columnes» tries quines es mostren i en quin orde.",
    "help.kitchen.notices":
      "Llig cada canvi, que indica la comanda, i toca «D’acord». Això lleva l’avís de totes les pantalles d’esta estació sense canviar la targeta.",
    "help.pass.card":
      "Cada targeta és una comanda d’una taula o del taulell. «Envia ara» envia els plats marcats «Pendent del passe» a les seues estacions perquè els preparen. Les targetes pendents d’enviar tenen la vora discontínua. Si el personal de sala ja les ha demanades, la capçalera indica quan. Tota la vora passa a ambre i després a roig mentre esperen els plats.",
    "help.pass.ready":
      "Marca els plats d’esta targeta com a preparats en totes les estacions, també els que no es mostren en esta pantalla. Els plats que encara no s’han enviat a preparar es queden com estan.",
    "help.floor.tables_map":
      "Toca una taula lliure per a fer-hi seure els comensals o una d’ocupada per a tornar a la comanda. Mantín premuda una taula i amolla-la per a vore’n els detalls. Mantín-la premuda i arrossega-la per a moure-la només hui. Si hi diu Pren nota o Passa per la taula, toca Ajorna 5 min en els detalls per a tornar-hi més tard. En Passa per la taula, toca Revisada quan ja hages vist els comensals.",
    "help.floor.tables_map_view":
      "Toca una taula ocupada per a tornar a la comanda. Mantín premuda la taula i amolla-la per a vore’n els detalls. Si encara no s’ha enviat cap comanda, en els detalls hi diu Pren nota.",
    "help.floor.tables_list":
      "Toca una taula ocupada per a tornar a la comanda o, si pots prendre comandes, una de lliure per a fer-hi seure comensals. Una taula amb l’avís Recull la taula té un botó per a marcar-la com a recollida. Una amb Mou la taula també en té un si pots prendre comandes. Si pots prendre comandes, toca Ajorna 5 min en Pren nota o Passa per la taula per a tornar-hi més tard, o Revisada en Passa per la taula quan ja hages vist els comensals.",
    "help.floor.layout_due":
      "Actualitza el plànol col·loca ara les taules lliures d’esta zona segons el plànol nou. Les taules amb comensals o per recollir es queden on estan fins que queden lliures. Llavors es marquen Per moure. Les taules lliures que has retirat tornen segons el plànol nou.",
    "help.floor.needs_moving":
      "No es pot fer seure ningú en esta taula fins que s’haja resolt. Deixa-la ací manté la taula al seu lloc fins que es torne a preparar la sala i permet fer-la servir de seguida.",
  },
  "eu-ES": {
    "help.deferred_close":
      "Kontua geroago, Waitronetik kanpo, ordainduko duen bezeroarentzat. Baieztatzean kontua behin betiko ixten da fakturarekin, beste ordainketarik erregistratu gabe. Aurretik egindako ordainketak mantentzen dira. Paneleko Salmentak eta diru-bilketa orrian aukeratu Deskargatu kontabilitaterako (XLSX). Kontu hauek berezko orrian agertzen dira.",
    "help.payment":
      "Aukeratu zenbateko bat, zati berdin bat, elementuak edo falta den guztia. Mahai batean, «Banatu zati berdinetan» aukeran − eta + erabiliz ezartzen da mahaikide kopurua. Mostradorean, zenbatek ordaindu behar duten galdetzen da. Zati bat kobratu ondoren, jarraitu hurrengo mahaikidearekin.",
    "help.give_money_back":
      "Itzuli dirua mahaikideari plater batengatik, bestelako zenbateko batengatik edo soberan ordaindu duelako. Dena itzuli aurretik ixten baduzu, sakatu itzulketen zerrenda «Bilatu kontu edo tiket bat» atalaren goialdean eta aukeratu tiketa. Han ez badago, ireki berriro «Itzulketa» tiketean, gailu honetan.",
    "help.floor.tables_map":
      "Sakatu mahai libre bat mahaikideak esertzeko edo okupatutako bat eskaerara itzultzeko. Eduki mahaia sakatuta eta askatu xehetasunak ikusteko, edo arrastatu gaurko lekuz aldatzeko. «Hartu eskaera» edo «Begiratu mahaia» agertzen bada, sakatu «Atzeratu 5 min» xehetasunetan geroago itzultzeko. «Begiratu mahaia» agertzen bada, sakatu «Egiaztatuta» mahaikideak ikusi ondoren.",
    "help.floor.tables_map_view":
      "Sakatu okupatutako mahaia eskaerara itzultzeko. Eduki mahaia sakatuta eta askatu xehetasunak ikusteko. Eskaerarik bidali ez bada, «Hartu eskaera» agertzen da xehetasunetan.",
    "help.floor.tables_list":
      "Sakatu okupatutako mahaia eskaerara itzultzeko edo, eskaerak har baditzakezu, mahai libre bat mahaikideak esertzeko. «Garbitu mahaia» oharra duten mahaiek horretarako botoia dute, eta «Mugitu mahaia» oharra dutenek ere bai eskaerak har baditzakezu. Eskaerak har baditzakezu, sakatu «Atzeratu 5 min» «Hartu eskaera» edo «Begiratu mahaia» oharrean geroago itzultzeko, edo «Egiaztatuta» «Begiratu mahaia» oharrean mahaikideak ikusi ondoren.",
    "help.floor.layout_due":
      "«Eguneratu banaketa» sakatzean eremuko mahai libreak plano berrira mugitzen dira. Mahaikideak dituztenak edo garbitzeko daudenak lekuan geratzen dira libre egon arte. Orduan «Mugitu behar da» agertzen da. Kendu dituzun mahai libreak plano berriaren arabera itzultzen dira.",
    "help.floor.needs_moving":
      "Ezin da inor mahai honetan eseri hau erabaki arte. «Utzi hemen» sakatuta mahaia dagoen lekuan geratzen da hurrengo banaketara arte eta berehala erabil daiteke.",
    "help.more.profile":
      "Gailu hau baimendutako beste profil batera aldatzen du. Lehenik, utzi zain edo hustu uneko eskaera.",
    "help.more.equipment":
      "Aukeratu gailu honek non inprimatzen dituen tiketak, ordainagiriak eta fakturak, zein txartel-irakurgailu erabiltzen duen eta zein kutxa-tiradera irekitzen duen. Hautatu bakoitza zerrendan. Inprimagailuaren edo txartel-irakurgailuaren eranskailua ere eskanea dezakezu.",
    "help.more.transfers":
      "Beste sail bati uneko kontua hartzeko eskatzen dio eta beste sailek bidalitako kontuak erakusten dizkizu, onartu edo bazter ditzazun. Zure sailak du kontuaren ardura besteak onartu arte.",
    "help.menu.dishes":
      "Sakatu plater bat gehitzeko. Alergenoak eta dieta etiketak lehenago ikusteko, eduki platera sakatuta edo sakatu Maius+F10 haren gainean. Bilaketak eskaera egiteko erabil ditzakezun beste kartetako emaitzak ere erakusten ditu.",
    "help.order.send":
      "«Bidali» sakatuta, bidal daitezkeen plater berri guztiak bidaltzen dira. Zain utzitako plater-taldea partidan geratzen da «Eskatu prestatzen hasteko» sakatu arte. Eduki plater bat sakatuta batzuk hautatzeko. Hautatutakoak bakarrik bidali, mugitu edo kendu ditzakezu.",
    "help.kitchen.card":
      "Sakatu «Hasi» edo «Prest» plateraren ondoan, edo beheko botoia txartel osorako. «Desegin» sakatuta, lerro bat «Prestatzen» egoerara itzultzen da. Txartela prest dagoenean, Itzuli «Prestatzen» egoerara sakatuta plater guztiak itzultzen dira. Ertz etena duen txartela zain dago. Denborak aurrera egin ahala, txartelak anbar kolorekoak eta gero gorriak bihurtzen dira.",
    "help.kitchen.cards_part": "Txartelak",
    "help.kitchen.columns":
      "Sakatu goiburua zutabea tolesteko. «Zutabeak» aukeran, hautatu zein zutabe erakutsi eta zein ordenatan.",
    "help.kitchen.notices":
      "Irakurri aldaketa bakoitza eta sakatu «Ulertuta». Aldaketak zein eskaerari dagokion adierazten du. «Ulertuta» sakatuta, oharra partidako pantaila guztietatik kentzen da eta txartela ez da aldatzen.",
    "help.kitchen.merge":
      "«Fitxak» aukerak partida bana erakusten du. Puntu gorriak atzerapena adierazten du eta inguruan argi-eraztuna duen puntu gorriak, ahaztutako lana. «Denak batera» aukerak zure ardurapeko partidak taula bakarrean biltzen ditu. Gailu honek zure aukera gordetzen du.",
    "help.pass.card":
      "Txartel bakoitza mahai bateko edo mostradoreko eskaera bat da. «Bidali orain» agertzen denean, sakatu «Pasearen zain» dauden platerak beren partidetara prestatzera bidaltzeko. Bidaltzeko zain dauden txartelek ertz etena dute. Zerbitzari batek platerak eskatu baditu, goiburuak duela zenbat denbora eskatu dituen adierazten du. Itxaronaldiak aurrera egin ahala, ertz osoa anbar kolorekoa eta gero gorria bihurtzen da.",
    "help.pass.ready":
      "Txarteleko platerak prest daudela markatzen du partida guztietan, baita pantaila honetan agertzen ez direnak ere. Oraindik prestatzera bidali ez direnak bere horretan geratzen dira.",
    "help.label": "Laguntza",
    "help.badge_label": "Laguntza: {part}",
    "help.guide_link": "Irakurri gehiago gidan",
    "help.guide_title": "Gida",
    "help.guide_close": "Itxi",
  },
  "gl-ES": {
    "help.more.equipment":
      "Escolle onde imprime este dispositivo os tíckets, os xustificantes de pagamento e as facturas, que lector de tarxetas usa e que caixón abre. Escolle nas listas ou escanea o adhesivo da impresora ou do lector.",
    "help.more.profile":
      "Cambia este dispositivo a outro perfil para o que ten autorización. Antes, aparca ou baleira o pedido en curso.",
    "help.label": "Axuda",
    "help.badge_label": "Axuda: {part}",
    "help.guide_link": "Máis información na guía",
    "help.guide_title": "Guía",
    "help.guide_close": "Pecha",
    "help.deferred_close":
      "Para clientes que pagan máis tarde, fóra de Waitron. Ao confirmar, a conta queda pechada definitivamente coa súa factura e non se rexistrará ningún outro pagamento. Os pagamentos xa feitos mantéñense. No panel, abre «Vendas e cobramentos» e escolle «Descarga para a asesoría (XLSX)». Estas contas teñen a súa propia folla.",
    "help.payment":
      "Escolle un importe, unha parte igual, uns pratos ou todo o que queda por pagar. Nunha mesa, «Divide en partes iguais» axusta o número de comensais con − e +. No Mostrador, pregunta cantas persoas quedan por pagar. Despois dun pagamento parcial, pasa ao seguinte comensal.",
    "help.give_money_back":
      "Podes devolver diñeiro por un prato, por cortesía ou por un importe pagado de máis. Se pechas a xanela antes de completar a devolución, toca a franxa de devolucións en curso na parte superior de «Busca unha conta» e escolle o tícket. Se non aparece, volve abrir «Devolución» no tícket neste dispositivo.",
    "help.floor.tables_map":
      "Toca unha mesa libre para sentar os comensais ou unha ocupada para volver ao pedido. Mantén premida unha mesa e sóltaa para ver os detalles. Mantena premida e arrástraa para movela só por hoxe. Se aparece «Toma nota» ou «Pasa pola mesa», toca «Adía 5 min» nos detalles para volver máis tarde. En «Pasa pola mesa», toca «Revisada» cando xa viches os comensais.",
    "help.floor.tables_map_view":
      "Toca unha mesa ocupada para volver ao pedido. Mantén premida a mesa e sóltaa para ver os detalles. Se aínda non se enviou ningún pedido, nos detalles aparece «Toma nota».",
    "help.floor.tables_list":
      "Toca unha mesa ocupada para volver ao pedido ou, se podes tomar pedidos, unha libre para sentar os comensais. Unha mesa co aviso «Recolle a mesa» ten un botón para marcala como recollida. Unha co aviso «Move a mesa» tamén o ten se podes tomar pedidos. Se podes tomar pedidos, toca «Adía 5 min» en «Toma nota» ou «Pasa pola mesa» para volver máis tarde, ou «Revisada» en «Pasa pola mesa» cando xa viches os comensais.",
    "help.floor.layout_due":
      "«Actualiza o plano» coloca agora as mesas libres desta zona segundo o plano novo. As mesas ocupadas ou por recoller quedan no seu sitio ata quedaren libres. Entón márcanse como Por mover. As mesas libres que retiraches volven segundo o plano novo.",
    "help.floor.needs_moving":
      "Non se pode sentar a ninguén nesta mesa ata que se resolva. «Déixaa aquí» mantén a mesa no seu sitio ata que se volvan colocar as mesas e permite usala decontado.",
    "help.menu.dishes":
      "Toca un prato para engadilo. Manteno premido ou preme Shift+F10 sobre el para ver antes os alérxenos e as indicacións de dieta. A busca tamén mostra pratos das outras cartas das que podes pedir.",
    "help.order.send":
      "Con «Envía» envíanse todos os pratos novos que poden saír. Unha quenda de pratos en espera queda pendente de preparar. Con «Envía agora» pides que a preparen. Mantén premido un prato para seleccionalo e enviar, mover ou retirar só os pratos que selecciones.",
    "help.more.transfers":
      "Solicita o traspaso da conta actual a outro departamento e mostra os traspasos entrantes para que os aceptes ou rexeites. O teu departamento segue sendo responsable da conta ata que o outro acepte o traspaso.",
    "help.kitchen.card":
      "Toca Comezar ou Listo xunto a un prato, ou o botón de abaixo para toda a tarxeta. Desfai devolve unha fila a En preparación. Nunha tarxeta lista, Volve a En preparación devolve todos os pratos. O bordo descontinuo indica unha espera. As tarxetas pasan a ámbar e logo a vermello mentres esperan.",
    "help.kitchen.cards_part": "Tarxetas",
    "help.kitchen.columns":
      "Toca a cabeceira para pregar a columna. En «Columnas» podes escoller cales se mostran e en que orde.",
    "help.kitchen.notices":
      "Le cada cambio xunto co seu pedido e toca «Entendido». O aviso desaparece de todas as pantallas da estación sen cambiar a tarxeta.",
    "help.kitchen.merge":
      "Lapelas mostra unha estación de cada vez. Un punto vermello avisa dos atrasos e un punto vermello cun halo indica pedidos esquecidos. Todo xunto reúne as estacións ao teu cargo nun taboleiro. O dispositivo lembra a escolla.",
    "help.pass.card":
      "Cada tarxeta é un pedido dunha mesa ou do mostrador. «Envía agora» manda ás súas estacións os pratos da tarxeta que están á espera do pase. Estas tarxetas teñen un bordo descontinuo. Cando alguén da sala pide que se preparen, a cabeceira indica canto tempo pasou. Coa espera, o bordo pasa a ámbar e logo a vermello.",
    "help.pass.ready":
      "Marca como listos os pratos da tarxeta en todas as estacións, mesmo os que non aparecen nesta pantalla. Os pratos aínda sen enviar conservan o seu estado.",
  },
};

export function helpText(key: HelpKey, locale: string = currentLocale()): string {
  return staffCatalogueText(locale, (tag) => helpCatalogues[tag]?.[key]) ?? helpEn[key];
}

/** The accessible name of a part's badge, with the part's own label in `{part}`. */
export function helpBadgeLabel(part: string): string {
  return helpText("help.badge_label").replace("{part}", () => part);
}
