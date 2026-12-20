import type { InvoiceCustomerReadmeWords, ReadmeWords } from "./personal-data-readme.js";

const CONFIG_EXPORT =
  "Un encarregat o un administrador pot descarregar una exportació de la configuració que conté";
const KEPT_BY_NOTHING = "Res del servidor Waitron del local no esborra";
const HOURS_WORKED = "Es guarda com el registre del local de les hores que vas treballar.";

export const CATALAN_README: ReadmeWords = {
  title: "Les teves dades a {venue}",
  prepared: "Preparat per a {name} el {date}.",
  filesHeading: "Què conté cada fitxer",
  files: {
    "profile.json": {
      holds:
        "el teu nom, les teves dades de contacte, el teu idioma, el teu rol i l’estat del teu compte.",
      use: "Serveix per gestionar el local, contactar amb tu i decidir què pots fer.",
      sentTo: [
        `${CONFIG_EXPORT} el teu nom, les teves dades de contacte, el teu idioma, el teu rol i l’estat del teu compte, també després que te’n vagis; la protegeix amb una contrasenya que tria aquesta persona.`,
      ],
      kept: [
        "El teu perfil es queda al servidor Waitron del local després que es desactivi el teu compte: res del servidor no l’esborra.",
      ],
    },
    "sign-in.json": {
      holds:
        "com inicies la sessió: si tens PIN, contrasenya, aplicació d’autenticació o inici de sessió amb Google (mai els secrets), les teves claus d’accés, quants codis de recuperació tens, les teves sessions, els correus del compte generats per a tu i qualsevol configuració que vas començar sense acabar.",
      use: "Serveix per mantenir segur el teu compte.",
      sentTo: [
        "Els correus del compte (invitacions, restabliments de contrasenya i codis de canvi de correu) s’envien a través del servei de correu que va configurar el local, si en té un.",
        "Si vincules un inici de sessió amb Google, el servidor Waitron del local demana a Google que confirmi qui ets cada vegada que el vincules o l’uses, i guarda l’identificador de Google del teu compte; aquest fitxer només diu si n’hi ha un de vinculat.",
      ],
      kept: [
        "Quan es desactiva el teu compte, s’esborren del servidor Waitron del local el teu PIN, la teva contrasenya, les teves claus d’accés, l’aplicació d’autenticació, els codis de recuperació i l’inici de sessió amb Google.",
        "Les teves sessions de caixa es queden al servidor Waitron del local encara que hagin acabat. Quan tanques la sessió al tauler, el servidor esborra la sessió actual. Les sessions del tauler que deixes obertes es queden al servidor, fins i tot després de caducar. Els inicis i tancaments de sessió del tauler queden registrats a l’historial d’activitat, que el servidor conserva durant 30 dies.",
        "El registre d’un correu del compte ja usat o caducat s’esborra quan se’n genera per a tu un altre del mateix tipus; una vinculació amb Google sense acabar s’esborra la pròxima vegada que algú comença un inici de sessió o una vinculació amb Google després que hagi caducat.",
      ],
    },
    "employment.json": {
      holds:
        "els teus contractes: el tipus de contracte, els minuts setmanals contractats, les dates d’inici i de fi i la retribució.",
      use: "Serveix per gestionar el teu contracte i la teva retribució; els teus minuts contractats són la base per calcular les hores extres.",
      sentTo: [
        `${CONFIG_EXPORT} els teus contractes, amb la retribució, també després que te’n vagis.`,
      ],
      kept: [`${KEPT_BY_NOTHING} un contracte.`],
    },
    "rota.json": {
      holds:
        "els teus torns (les seves hores i l’estat de l’horari en què és cadascun), la disponibilitat registrada per a tu i els canvis de torn que vas demanar o que et van oferir, amb el nom de l’altra persona i de qui els va decidir.",
      use: "Serveix per planificar els torns.",
      sentTo: [`${CONFIG_EXPORT} la teva disponibilitat, també després que te’n vagis.`],
      kept: [
        "Un torn només es pot esborrar mentre el seu horari és un esborrany o mentre no és en cap horari, i en esborrar-lo s’esborren els canvis de torn que l’ofereixen; res del servidor Waitron del local no esborra la teva disponibilitat ni els teus altres canvis de torn.",
      ],
    },
    "absences.json": {
      holds:
        "les teves absències: el tipus (vacances, baixa per malaltia, un altre permís o sense sou), les dates, si es va aprovar, qui la va decidir i qualsevol nota.",
      use: "Serveix per planificar els torns tenint en compte les teves absències.",
      kept: [`${KEPT_BY_NOTHING} una absència.`],
    },
    "attendance.json": {
      holds:
        "les preguntes que et va fer el servidor Waitron del local sobre fitxatges d’entrada o de sortida que faltaven o una sortida automàtica, el correu de recordatori d’una pregunta sobre fitxatges que faltaven, si el servidor en va preparar un, les respostes que vas donar tu o un supervisor, un encarregat o un administrador i qui les va autoritzar, i l’activitat (inicis de sessió, comandes, cobraments, descansos) que registra el servidor per detectar-les.",
      use: "Serveix perquè el teu registre de jornada sigui complet.",
      sentTo: [
        "Els correus de recordatori s’envien a través del servei de correu que va configurar el local, si en té un.",
      ],
      kept: [`${KEPT_BY_NOTHING} aquestes preguntes, correus, respostes ni registres d’activitat.`],
    },
    "clock-entries.json": {
      holds:
        "les teves entrades, sortides, descansos, correccions i confirmacions, amb les seves hores, desfasaments horaris, fonts de registre i els identificadors de les persones que hi van intervenir.",
      use: HOURS_WORKED,
    },
    "staff-roles.json": {
      holds:
        "els rols de personal que pots cobrir i l’àrea i el rol de personal de cadascun dels teus torns que en tingui un d’assignat.",
      use: "Serveix per planificar qui cobreix cada àrea.",
      sentTo: [
        `${CONFIG_EXPORT} els rols de personal que pots cobrir, també després que te’n vagis.`,
      ],
      kept: [
        "Se’t treu un rol de personal quan un encarregat o un administrador canvia qui el té o esborra el rol; l’àrea i el rol d’un torn s’esborren amb el torn.",
      ],
    },
    "time-record.pdf": {
      holds:
        "el teu registre de jornada en aquest local: quan vas començar i acabar de treballar, els teus descansos, cada correcció i decisió i els períodes tancats, tal com ho mostra l’exportació del registre de jornada.",
      use: HOURS_WORKED,
      sentTo: [
        "Un encarregat o un administrador pot descarregar el registre de jornada, inclòs el teu; el mateix registre indica qui té dret a veure’l.",
      ],
      kept: [
        `${KEPT_BY_NOTHING} el teu registre de jornada, i el servidor no permet canviar-ne ni esborrar-ne cap entrada: una correcció s’afegeix com a entrada nova.`,
        "La data «Conservar fins a» del registre marca el final del termini legal de conservació comptat des del final del període que cobreix aquesta còpia, no des de la data de cada entrada.",
      ],
    },
    "time-record.xlsx": {
      holds: "el mateix registre de jornada que time-record.pdf, en un fitxer de full de càlcul.",
      use: HOURS_WORKED,
    },
    "actions.json": {
      holds:
        "les vendes completes ja registrades l’anul·lació de les quals vas autoritzar, les devolucions que vas demanar, vas autoritzar o de les quals vas registrar el resultat, i les obertures del calaix que vas fer o autoritzar: quantes n’hi ha de cada tipus; de cadascuna, el número de factura si en té, l’import si en té i quan va passar; de cada devolució, la propina retornada, si va ser en efectiu o amb targeta i si es va completar, va fallar o encara està pendent; de cada obertura, per què es va obrir el calaix i si una altra persona la va autoritzar per a qui el va obrir; i de cada devolució i cada obertura, quina part hi vas tenir. També indica l’efectiu que vas comptar, afegir o retirar. Les retirades d’efectiu porten un signe menys. El tancament del calaix mostra el que es va retirar per al banc com un import positiu o zero. Dels cobraments de comptes que vas demanar o confirmar, indica l’import, la propina, el mètode, l’estat, quan es va demanar, el número de factura si el compte es va facturar i, si en vas confirmar el resultat, quan consta que es va rebre o va fallar el pagament. De cada reimpressió d’un tiquet que vas demanar, indica el número de factura i quan la vas demanar.",
      use: "Es guarda per justificar els diners que el local cobra i retorna.",
      kept: [`${KEPT_BY_NOTHING} una venda anul·lada, una devolució ni una obertura del calaix.`],
    },
    "service-actions.json": {
      holds:
        "les teves accions en comandes (incloses les preses de control d’esborranys), els grups que vas enviar o vas fer preparar, les taules que vas obrir o tancar, quan vas respondre una pregunta sobre al·lèrgies, els canvis d’estació de plats (amb els identificadors de les estacions), les modificacions de comandes, l’última cancel·lació registrada de cada plat i les confirmacions de plats endarrerits. De cada comanda de taulell, veus quan la vas aparcar per última vegada només si vas ser l’última persona que ho va fer. Una acció de grup pot aparèixer dues vegades. En moure o dividir un plat, una altra línia en pot conservar la cancel·lació o la confirmació, i un plat i els seus extres poden compartir una confirmació. L’hora d’un plat endarrerit indica quan es va enviar, si consta.",
      use: "Serveix per saber com es van gestionar les comandes i qui va fer cada acció.",
    },
    "staff-actions.json": {
      holds:
        "els comptes, els esborranys i les línies en què figures com a responsable de l’edició, titular de l’esborrany o persona a qui s’atribueix la línia. També inclou les alertes que vas atendre, el tipus i l’hora de la teva activitat registrada, els tiquets que vas lliurar i els ajustos que vas desar per última vegada. Dels correus registrats sobre tu o que vas demanar, indica el tipus, l’estat, quan es van posar a la cua i quin paper hi vas tenir. Això inclou els reintents manuals d’enviament de recordatoris d’assistència. Trobaràs els recordatoris originals a attendance.json.",
      use: "Serveix per justificar les accions del personal del local.",
      kept: ["El servidor esborra les entrades del registre d’activitat al cap de 30 dies."],
    },
    "workforce-decisions.json": {
      holds:
        "les decisions que vas prendre sobre absències, canvis de torn i assistència d’altres persones, amb les referències dels registres, els resultats i les dates i hores de les decisions. També recull els períodes dels horaris que vas publicar i quan ho vas fer.",
      use: "Serveix per justificar les decisions sobre el personal del local.",
    },
    "department-transfers.json": {
      holds:
        "els traspassos entre departaments que vas resoldre, inclosos els que vas retirar, amb el número de comanda, els identificadors dels departaments, el resultat i la data i l’hora de la resolució.",
      use: "Serveix per seguir les comandes que passen d’un departament a un altre.",
    },
    "payment-actions.json": {
      holds:
        "els pagaments amb targeta que vas sol·licitar o resoldre i les devolucions que vas autoritzar o confirmar. Hi veuràs el número de comanda, l’import i l’hora, a més del resultat de cada resolució i devolució. Un pagament o una devolució també pot aparèixer a actions.json.",
      use: "Es conserva per justificar els pagaments amb targeta i les devolucions.",
    },
    "adjustment-credits.json": {
      holds:
        "els plats que se t’han atribuït i que van tenir un ajust, amb el número de comanda, l’hora, el valor de tarifa i l’import descomptat. Un plat també pot aparèixer a staff-actions.json.",
      use: "Es conserva per saber a qui es va atribuir la venda.",
    },
    "payment-holds.json": {
      holds:
        "el número de comanda de cada pagament retingut sobre el qual vas prendre una decisió, què vas decidir i quan.",
      use: "Es guarda per justificar com va resoldre el local una discrepància de pagament.",
    },
    "menu-publications.json": {
      holds:
        "les edicions que vas publicar o programar i les cancel·lacions que consten al teu nom, amb l’identificador i el nom actual de la carta, el número d’edició, l’acció (created inclou la publicació, la programació i els canvis en una carta publicada) i l’hora de creació original o la de cancel·lació. Un canvi en la carta publicada pot deixar una edició programada cancel·lada a nom de qui va fer el canvi. L’edició que la substitueix té un número nou i conserva l’autoria i l’hora originals.",
      use: "Serveix per saber qui va publicar, programar o cancel·lar una edició de la carta.",
    },
    "bookings-created.json": {
      holds: "l’identificador de cada reserva que vas crear i quan la vas crear.",
      use: "Serveix per saber qui va prendre cada reserva.",
    },
    "booking-payments-recorded.json": {
      holds:
        "l’identificador de cada pagament anterior al dia d’una reserva que vas registrar, l’identificador de la reserva i quan el vas registrar.",
      use: "Serveix per saber qui va registrar cada pagament d’una reserva.",
    },
    "adjustments.json": {
      holds:
        "les cancel·lacions i els descomptes en un compte que vas fer o que vas autoritzar a una altra persona: quants n’hi ha de cada tipus (cancel, una cancel·lació; comp, un article gratuït; discount_percent, un descompte d’un percentatge; discount_amount, un descompte d’un import); de cadascun, quan va passar, el número de comanda, l’article i quina quantitat (cap en un descompte sobre tot el compte), el percentatge d’un descompte en percentatge, l’import descomptat del compte, el valor de carta d’allò a què es va aplicar (l’article o tot el compte), el motiu triat (cap si no se’n va indicar cap), en quin punt era l’article (unsent, sense enviar; held, en espera; fired, enviat a preparar; served, servit), si es va mantenir el cobrament, si se n’havia començat la preparació i quina part hi vas tenir.",
      use: "Es guarda per justificar el que es descompta dels comptes del local i qui ho va decidir.",
      kept: [`${KEPT_BY_NOTHING} ni canvia una cancel·lació o un descompte ja registrats.`],
    },
  },
  machineReadable:
    "Els fitxers .json són una còpia llegible per màquina que pots portar a un altre servei.",
  originHeading: "D’on surten",
  origin:
    "Les teves dades les vas introduir tu o un supervisor, un encarregat o un administrador del local, o es van importar en configurar el servidor Waitron del local; la resta es va registrar automàticament mentre feies servir Waitron.",
  sentToHeading: "Qui més les rep",
  backup:
    "Si el local té còpies de seguretat, aquestes guarden una còpia de tota la base de dades, incloses aquestes dades, allà on el local les tingui.",
  keptHeading: "Quant de temps es guarden",
  decides:
    "Pregunta al local quant de temps guarda les teves dades i per què; el seu avís de privacitat pot indicar-ho.",
  rightsHeading: "Els teus drets",
  rights:
    "Pots demanar al local que corregeixi o esborri les teves dades, que en limiti l’ús o que et doni una altra còpia en un format que puguis portar a un altre servei, i pots oposar-te al seu ús. Ha de respondre en el termini d’un mes; si necessita més temps, fins a dos mesos més, t’ho ha de dir, i per què, dins d’aquest primer mes. També pots reclamar davant d’una autoritat de protecció de dades.",
  ask: "Contacta amb {venue} per demanar-ho.",
  notice: "El seu avís de privacitat: {url}",
  unnamedVenue: "el local",
};

const ca = CATALAN_README.files;

export const VALENCIAN_README: ReadmeWords = {
  ...CATALAN_README,
  title: "Les teues dades a {venue}",
  files: {
    ...ca,
    "profile.json": {
      holds:
        "el teu nom, les teues dades de contacte, el teu idioma, el teu rol i l’estat del teu compte.",
      use: "Servix per a gestionar el local, contactar amb tu i decidir què pots fer.",
      sentTo: [
        `${CONFIG_EXPORT} el teu nom, les teues dades de contacte, el teu idioma, el teu rol i l’estat del teu compte, també després que te’n vages; la protegix amb una contrasenya que tria esta persona.`,
      ],
      kept: [
        "El teu perfil es queda en el servidor Waitron del local després que es desactive el teu compte: res del servidor no l’esborra.",
      ],
    },
    "sign-in.json": {
      holds:
        "com inicies la sessió: si tens PIN, contrasenya, aplicació d’autenticació o inici de sessió amb Google (mai els secrets), les teues claus d’accés, quants codis de recuperació tens, les teues sessions, els correus del compte generats per a tu i qualsevol configuració que vas començar sense acabar.",
      use: "Servix per a mantindre segur el teu compte.",
      sentTo: [
        "Els correus del compte (invitacions, restabliments de contrasenya i codis de canvi de correu) s’envien a través del servici de correu que va configurar el local, si en té un.",
        "Si vincules un inici de sessió amb Google, el servidor Waitron del local demana a Google que confirme qui eres cada vegada que el vincules o l’uses, i guarda l’identificador de Google del teu compte; este fitxer només diu si n’hi ha un de vinculat.",
      ],
      kept: [
        "Quan es desactiva el teu compte, s’esborren del servidor Waitron del local el teu PIN, la teua contrasenya, les teues claus d’accés, l’aplicació d’autenticació, els codis de recuperació i l’inici de sessió amb Google.",
        "Les teues sessions de caixa es queden en el servidor Waitron del local encara que hagen acabat. Quan tanques la sessió en el tauler, el servidor esborra la sessió actual. Les sessions del tauler que deixes obertes es queden en el servidor, fins i tot després de caducar. Els inicis i tancaments de sessió del tauler queden registrats en l’historial d’activitat, que el servidor conserva durant 30 dies.",
        "El registre d’un correu del compte ja usat o caducat s’esborra quan se’n genera per a tu un altre del mateix tipus; una vinculació amb Google sense acabar s’esborra la pròxima vegada que algú comença un inici de sessió o una vinculació amb Google després que haja caducat.",
      ],
    },
    "employment.json": {
      ...ca["employment.json"]!,
      use: "Servix per a gestionar el teu contracte i la teua retribució; els teus minuts contractats són la base per a calcular les hores extres.",
      sentTo: [
        `${CONFIG_EXPORT} els teus contractes, amb la retribució, també després que te’n vages.`,
      ],
    },
    "rota.json": {
      holds:
        "els teus torns (les seues hores i l’estat de l’horari en què és cada un), la disponibilitat registrada per a tu i els canvis de torn que vas demanar o que et van oferir, amb el nom de l’altra persona i de qui els va decidir.",
      use: "Servix per a planificar els torns.",
      sentTo: [`${CONFIG_EXPORT} la teua disponibilitat, també després que te’n vages.`],
      kept: [
        "Un torn només es pot esborrar mentre el seu horari és un esborrany o mentre no és en cap horari, i en esborrar-lo s’esborren els canvis de torn que l’oferixen; res del servidor Waitron del local no esborra la teua disponibilitat ni els teus altres canvis de torn.",
      ],
    },
    "absences.json": {
      ...ca["absences.json"]!,
      holds:
        "les teues absències: el tipus (vacances, baixa per malaltia, un altre permís o sense sou), les dates, si es va aprovar, qui la va decidir i qualsevol nota.",
      use: "Servix per a planificar els torns tenint en compte les teues absències.",
    },
    "attendance.json": {
      holds:
        "les preguntes que et va fer el servidor Waitron del local sobre fitxatges d’entrada o d’eixida que faltaven o una eixida automàtica, el correu de recordatori d’una pregunta sobre fitxatges que faltaven, si el servidor en va preparar un, les respostes que vas donar tu o un supervisor, un encarregat o un administrador i qui les va autoritzar, i l’activitat (inicis de sessió, comandes, cobraments, descansos) que registra el servidor per a detectar-les.",
      use: "Servix perquè el teu registre de jornada siga complet.",
      sentTo: [
        "Els correus de recordatori s’envien a través del servici de correu que va configurar el local, si en té un.",
      ],
      kept: [`${KEPT_BY_NOTHING} estes preguntes, correus, respostes ni registres d’activitat.`],
    },
    "clock-entries.json": {
      holds:
        "les teues entrades, eixides, descansos, correccions i confirmacions, amb les seues hores, desfasaments horaris, fonts de registre i els identificadors de les persones que hi van intervindre.",
      use: HOURS_WORKED,
    },
    "staff-roles.json": {
      holds:
        "els rols de personal que pots cobrir i l’àrea i el rol de personal de cada un dels teus torns que en tinga un d’assignat.",
      use: "Servix per a planificar qui cobrix cada àrea.",
      sentTo: [
        `${CONFIG_EXPORT} els rols de personal que pots cobrir, també després que te’n vages.`,
      ],
      kept: [
        "Se’t lleva un rol de personal quan un encarregat o un administrador canvia qui el té o esborra el rol; l’àrea i el rol d’un torn s’esborren amb el torn.",
      ],
    },
    "time-record.pdf": {
      ...ca["time-record.pdf"]!,
      holds:
        "el teu registre de jornada en este local: quan vas començar i acabar de treballar, els teus descansos, cada correcció i decisió i els períodes tancats, tal com ho mostra l’exportació del registre de jornada.",
      kept: [
        ca["time-record.pdf"]!.kept![0]!,
        "La data «Conservar fins a» del registre marca el final del termini legal de conservació comptat des del final del període que cobrix esta còpia, no des de la data de cada entrada.",
      ],
    },
    "actions.json": {
      ...ca["actions.json"]!,
      holds: ca["actions.json"]!.holds.replace("hi vas tenir", "hi vas tindre"),
      use: "Es guarda per a justificar els diners que el local cobra i retorna.",
    },
    "service-actions.json": {
      holds: ca["service-actions.json"]!.holds.replace("les teves accions", "les teues accions"),
      use: "Servix per a saber com es van gestionar les comandes i qui va fer cada acció.",
    },
    "staff-actions.json": {
      ...ca["staff-actions.json"]!,
      holds:
        "els comptes, els esborranys i les línies en què figures com a responsable de l’edició, titular de l’esborrany o persona a qui s’atribuïx la línia. També inclou les alertes que vas atendre, el tipus i l’hora de la teua activitat registrada, els tiquets que vas entregar i els ajustos que vas guardar per última vegada. Dels correus registrats sobre tu o que vas demanar, indica el tipus, l’estat, quan es van posar a la cua i quin paper hi vas tindre. Això inclou els reintents manuals d’enviament de recordatoris d’assistència. Trobaràs els recordatoris originals en attendance.json.",
      use: "Servix per a justificar les accions del personal del local.",
    },
    "workforce-decisions.json": {
      ...ca["workforce-decisions.json"]!,
      use: "Servix per a justificar les decisions sobre el personal del local.",
    },
    "department-transfers.json": {
      ...ca["department-transfers.json"]!,
      use: "Servix per a seguir les comandes que passen d’un departament a un altre.",
    },
    "payment-actions.json": {
      ...ca["payment-actions.json"]!,
      use: "Es conserva per a justificar els pagaments amb targeta i les devolucions.",
    },
    "adjustment-credits.json": {
      ...ca["adjustment-credits.json"]!,
      use: "Es conserva per a saber a qui es va atribuir la venda.",
    },
    "payment-holds.json": {
      ...ca["payment-holds.json"]!,
      use: "Es guarda per a justificar com va resoldre el local una discrepància de pagament.",
    },
    "menu-publications.json": {
      holds: ca["menu-publications.json"]!.holds.replace("la substitueix", "la substituïx"),
      use: "Servix per a saber qui va publicar, programar o cancel·lar una edició de la carta.",
    },
    "bookings-created.json": {
      ...ca["bookings-created.json"]!,
      use: "Servix per a saber qui va prendre cada reserva.",
    },
    "booking-payments-recorded.json": {
      ...ca["booking-payments-recorded.json"]!,
      use: "Servix per a saber qui va registrar cada pagament d’una reserva.",
    },
    "adjustments.json": {
      ...ca["adjustments.json"]!,
      holds: ca["adjustments.json"]!.holds.replace("hi vas tenir", "hi vas tindre"),
      use: "Es guarda per a justificar el que es descompta dels comptes del local i qui ho va decidir.",
    },
  },
  machineReadable:
    "Els fitxers .json són una còpia llegible per màquina que pots portar a un altre servici.",
  originHeading: "D’on ixen",
  origin:
    "Les teues dades les vas introduir tu o un supervisor, un encarregat o un administrador del local, o es van importar en configurar el servidor Waitron del local; la resta es va registrar automàticament mentre usaves Waitron.",
  backup:
    "Si el local té còpies de seguretat, estes guarden una còpia de tota la base de dades, incloses estes dades, allà on el local les tinga.",
  decides:
    "Pregunta al local quant de temps guarda les teues dades i per què; el seu avís de privacitat pot indicar-ho.",
  rights:
    "Pots demanar al local que corregisca o esborre les teues dades, que en limite l’ús o que et done una altra còpia en un format que pugues portar a un altre servici, i pots oposar-te al seu ús. Ha de respondre en el termini d’un mes; si necessita més temps, fins a dos mesos més, t’ho ha de dir, i per què, dins d’este primer mes. També pots reclamar davant d’una autoritat de protecció de dades.",
  ask: "Contacta amb {venue} per a demanar-ho.",
};

export const CATALAN_INVOICE_CUSTOMER_README: InvoiceCustomerReadmeWords = {
  holds:
    "les factures completes que el local va emetre al teu NIF: de cadascuna, el número, quan es va emetre, el nom, el NIF, el país i l’adreça que hi consten, el total, la còpia en PDF d’aquesta descàrrega, si el servidor Waitron del local en guarda un registre fiscal, i totes les adreces de correu a les quals es va enviar o es va intentar enviar, amb quan es va demanar l’enviament, si va sortir i quan, i el resultat registrat de cada intent i quan.",
  use: "Es guarda perquè una factura ha d’identificar el destinatari i el local ha de conservar una còpia de cada factura que emet.",
  pdfs: "una còpia en PDF de cadascuna d’aquestes factures, marcada com a còpia.",
  notFound:
    "Aquesta còpia conté les teves factures completes i un registre de cada intent d’enviar-les per correu. El servidor Waitron del local també guarda les dades que el personal va escriure per a una factura en el mateix compte i en els registres d’impressió; demana-les al local. Qualsevol altra dada teva que tingui el local, com una reserva o una factura que vas enviar al local, no és en aquesta còpia; demana-la al local.",
  origin:
    "El personal del local va introduir el teu nom, el teu NIF i la teva adreça quan vas demanar una factura completa; la resta es va registrar en emetre i enviar cada factura.",
  taxRecord:
    'De cada factura marcada amb "taxRecord": true a invoices.json, el servidor Waitron del local guarda un registre fiscal que envia a l’administració tributària (a Espanya, l’Agencia Tributaria); aquest registre conté el teu nom i el teu NIF, no la teva adreça.',
  email:
    "Les factures que se’t van enviar per correu surten a través del servei de correu que va configurar el local.",
  kept: [
    "Res del servidor Waitron del local no esborra ni canvia una factura emesa: el servidor no ho permet.",
    "Res del servidor Waitron del local no esborra el registre de l’enviament d’una factura per correu.",
  ],
};

export const VALENCIAN_INVOICE_CUSTOMER_README: InvoiceCustomerReadmeWords = {
  ...CATALAN_INVOICE_CUSTOMER_README,
  holds:
    "les factures completes que el local va emetre al teu NIF: de cada una, el número, quan es va emetre, el nom, el NIF, el país i l’adreça que hi consten, el total, la còpia en PDF d’esta descàrrega, si el servidor Waitron del local en guarda un registre fiscal, i totes les adreces de correu a les quals es va enviar o es va intentar enviar, amb quan es va demanar l’enviament, si va eixir i quan, i el resultat registrat de cada intent i quan.",
  pdfs: "una còpia en PDF de cada una d’estes factures, marcada com a còpia.",
  notFound:
    "Esta còpia conté les teues factures completes i un registre de cada intent d’enviar-les per correu. El servidor Waitron del local també guarda les dades que el personal va escriure per a una factura en el mateix compte i en els registres d’impressió; demana-les al local. Qualsevol altra dada teua que tinga el local, com una reserva o una factura que vas enviar al local, no és en esta còpia; demana-la al local.",
  origin:
    "El personal del local va introduir el teu nom, el teu NIF i la teua adreça quan vas demanar una factura completa; la resta es va registrar en emetre i enviar cada factura.",
  taxRecord:
    'De cada factura marcada amb "taxRecord": true en invoices.json, el servidor Waitron del local guarda un registre fiscal que envia a l’administració tributària (a Espanya, l’Agencia Tributaria); este registre conté el teu nom i el teu NIF, no la teua adreça.',
  email:
    "Les factures que se’t van enviar per correu ixen a través del servici de correu que va configurar el local.",
};
