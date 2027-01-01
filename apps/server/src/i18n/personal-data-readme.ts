import { galicianReadme } from "./personal-data-readme-gl.js";
import type { OutputLanguage } from "./output-language.js";

export interface ReadmeFileWords {
  readonly holds: string;
  readonly use: string;
  /** Recipients this file alone has; listed under "Who else receives it" only when the file is. */
  readonly sentTo?: readonly string[];
  /** What the box itself keeps or deletes; listed under "How long it is kept" only when the file is. */
  readonly kept?: readonly string[];
}

export interface ReadmeWords {
  readonly title: string;
  readonly prepared: string;
  readonly employmentWithPay: string;
  readonly employmentWithoutPay: string;
  readonly filesHeading: string;
  readonly files: Readonly<Record<string, ReadmeFileWords>>;
  readonly machineReadable: string;
  readonly originHeading: string;
  readonly origin: string;
  readonly sentToHeading: string;
  readonly backup: string;
  readonly keptHeading: string;
  readonly decides: string;
  readonly rightsHeading: string;
  readonly rights: string;
  readonly ask: string;
  readonly notice: string;
  readonly unnamedVenue: string;
}

const CONFIG_EXPORT =
  "Un encarregat o un administrador pot descarregar una exportació de la configuració que conté";
const KEPT_BY_NOTHING = "Res del servidor Waitron del local no esborra";
const HOURS_WORKED = "Es guarda com el registre del local de les hores que vas treballar.";

const catalanReadme: ReadmeWords = {
  employmentWithPay:
    "Si hi ha un salari registrat, també hi consta des de cada data en què va canviar.",
  employmentWithoutPay: "Aquesta còpia no inclou el teu salari.",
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
        "les dates d’inici i de fi dels teus contractes, i les seves condicions des de cada data d’efecte: jornada completa o parcial, minuts setmanals, el perfil de regles, les regles diferents per a tu i, si se sap, qui va registrar les condicions; les teves dades d’abans de Waitron, cada vegada que es van desar: el dia des del qual compten les teves hores, les hores que havies treballat, les vacances que havies fet i el temps lliure que se’t devia, amb la data límit per gaudir-ne; les hores i les vacances afegides a mà a la nòmina, també les que es van retirar després; i les correccions del temps lliure que se’t deu, de les hores per recuperar o de les vacances que et queden, amb el motiu. D’aquestes dades, addicions i correccions també consta qui les va registrar, si se sap, i qui va retirar el que s’havia afegit a la nòmina.",
      use: "El local fa servir els teus minuts contractats per calcular les hores addicionals.",
      sentTo: [
        `${CONFIG_EXPORT} els teus contractes i les teves dades d’abans de Waitron, també després que te’n vagis. Només conté el teu salari si el seu accés ho permet.`,
      ],
      kept: ["Un contracte només es pot esborrar si la data d’inici encara no ha arribat."],
    },
    "rota.json": {
      holds:
        "els teus torns (les seves hores, quan es va publicar cadascun per primer cop amb aquestes hores i l’estat del seu horari), els dies i les hores en què no pots treballar o que prefereixes (dia de la setmana: 0 és diumenge i 6 és dissabte), amb qui els va registrar, i els canvis de torn que vas demanar o que et van oferir, amb el nom de l’altra persona i de qui els va decidir. Si es va rebutjar un canvi, també hi consta el motiu si es va indicar.",
      use: "Serveix per planificar els torns.",
      sentTo: [
        `${CONFIG_EXPORT} els dies i les hores en què no pots treballar o que prefereixes, també després que te’n vagis.`,
      ],
      kept: [
        "Un torn només es pot esborrar mentre el seu horari és un esborrany o mentre no és en cap horari, i en esborrar-lo s’esborren els canvis de torn que l’ofereixen; res del servidor Waitron del local no esborra els teus altres canvis de torn. Mentre el teu compte estigui actiu, un encarregat o un administrador pot treure els dies i les hores en què no pots treballar o que prefereixes, fins que hagin passat.",
      ],
    },
    "absences.json": {
      holds:
        "les teves absències: el tipus (vacances, baixa per malaltia, un altre permís o sense sou), les dates, si es va aprovar, qui la va decidir i qualsevol nota. Si es va rebutjar la sol·licitud, també hi consta el motiu si es va indicar. De cada canvi en veus les dates anteriors, el nou últim dia o la cancel·lació, qui ha fet el canvi i quan.",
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
        "les vendes completes ja registrades l’anul·lació de les quals vas autoritzar, les devolucions que vas demanar, vas autoritzar o de les quals vas registrar el resultat, i les obertures del calaix que vas fer o autoritzar: quantes n’hi ha de cada tipus; de cadascuna, el número de factura si en té, l’import si en té i quan va passar; de cada devolució, la propina retornada, si va ser en efectiu, amb targeta o fora de Waitron i si es va completar, va fallar o encara està pendent; de cada obertura, per què es va obrir el calaix i si una altra persona la va autoritzar per a qui el va obrir; i de cada devolució i cada obertura, quina part hi vas tenir. També indica l’efectiu que vas comptar, afegir o retirar. Les retirades d’efectiu porten un signe menys. El tancament del calaix mostra el que es va retirar per al banc com un import positiu o zero. Dels cobraments de comptes que vas demanar o confirmar, indica l’import, la propina, el mètode, l’estat, quan es va demanar, el número de factura si el compte es va facturar i, si en vas confirmar el resultat, quan consta que es va rebre o va fallar el pagament. De cada reimpressió d’un tiquet que vas demanar, indica el número de factura i quan la vas demanar.",
      use: "Es guarda per justificar els diners que el local cobra i retorna.",
      kept: [`${KEPT_BY_NOTHING} una venda anul·lada, una devolució ni una obertura del calaix.`],
    },
    "service-actions.json": {
      holds:
        "les teves accions en comandes (incloses les preses de control d’esborranys), els grups que vas enviar o vas fer preparar, les taules que vas obrir o tancar, quan vas respondre una pregunta sobre al·lèrgies, els canvis d’estació de plats (amb els identificadors de les estacions), les modificacions de comandes, l’última cancel·lació registrada de cada plat i les confirmacions de plats endarrerits. De cada comanda de taulell, veus quan la vas aparcar per última vegada només si vas ser l’última persona que ho va fer. Una acció de grup pot aparèixer dues vegades. En moure o dividir un plat, una altra línia en pot conservar la cancel·lació o la confirmació, i un plat i els seus extres poden compartir una confirmació. L’hora d’un plat endarrerit indica quan es va enviar, si consta. En els comptes reoberts, les sortides sense pagar, els tancaments amb pagament ajornat i les respostes sobre comptes copiats, veuràs el número de comanda, el teu paper i l’hora. Hi ha una entrada per cada paper.",
      use: "Serveix per saber com es van gestionar les comandes i qui va fer cada acció.",
    },
    "staff-actions.json": {
      holds:
        "els comptes, els esborranys i les línies en què figures com a responsable de l’edició, titular de l’esborrany o persona a qui s’atribueix la línia. També inclou les alertes que vas atendre, el tipus i l’hora de la teva activitat registrada, els tiquets que vas lliurar i els ajustos que vas desar per última vegada. Dels correus registrats sobre tu o que vas demanar, indica el tipus, l’estat, quan es van posar a la cua i quin paper hi vas tenir. Això inclou els reintents manuals d’enviament de recordatoris d’assistència. Trobaràs els recordatoris originals a attendance.json. També veuràs quan vas crear una clau mestra.",
      use: "Serveix per justificar les accions del personal del local.",
      kept: ["El servidor esborra les entrades del registre d’activitat al cap de 30 dies."],
    },
    "tips.json": {
      holds:
        "els períodes en què vas participar en el repartiment de propines de cada departament i la teva part diària en cèntims.",
      use: "El local fa servir aquestes dates per calcular la teva part de les propines.",
    },
    "workforce-decisions.json": {
      holds:
        "les decisions que vas prendre sobre absències, canvis de torn i assistència d’altres persones, amb les referències dels registres, els resultats i les dates i hores de les decisions. També recull els períodes dels horaris que vas publicar i quan ho vas fer. De les condicions de contracte, de les xifres d’abans de Waitron i dels dies i les hores en què no poden treballar o tenen preferència que vas registrar per a altres persones, i de les xifres de perfils de regles que vas registrar, dona les referències dels registres i les dates i hores. També hi figuren les referències i les dates de les hores o els dies de vacances que vas afegir a la nòmina d’altres persones o en vas treure i de les hores que els vas deixar per compensar amb temps lliure. Si vas corregir el saldo d’hores o de vacances d’una altra persona, només veus la referència i la data de la correcció.",
      use: "Serveix per justificar les decisions sobre el personal del local.",
    },
    "handover-activations.json": {
      holds: "quan vas canviar de servidor i si el canvi va ser controlat o d’emergència.",
      use: "Permet seguir els canvis de servidor principal.",
    },
    "department-transfers.json": {
      holds:
        "els traspassos entre departaments que vas demanar o resoldre, inclosos els que vas retirar. Cada entrada indica el número de comanda, els identificadors dels departaments i l’estat. El camp createdAt indica quan vas enviar la sol·licitud i resolvedAt, quan la vas resoldre. Si la vas enviar i resoldre, hi veuràs tots dos moments.",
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
      sentTo: [
        `${CONFIG_EXPORT}, al teu nom, les edicions que vas publicar i continuen a la venda i les que vas programar i continuen pendents, també després que te’n vagis.`,
      ],
    },
    "bookings-created.json": {
      holds: "l’identificador de cada reserva que vas crear i quan la vas crear.",
      use: "Serveix per saber qui va prendre cada reserva.",
    },
    "booking-requests-answered.json": {
      holds: "l’identificador de cada sol·licitud de reserva d’un client que vas respondre.",
      use: "Serveix per saber qui va respondre cada sol·licitud.",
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

const ca = catalanReadme.files;

export const PERSONAL_DATA_README_WORDS: Record<OutputLanguage, ReadmeWords> = {
  en: {
    employmentWithPay: "It also holds any pay recorded for you from each date it changed.",
    employmentWithoutPay: "This copy leaves out your pay.",
    title: "Your data held by {venue}",
    prepared: "Prepared for {name} on {date}.",
    filesHeading: "What each file holds",
    files: {
      "profile.json": {
        holds: "your name, contact details, language, role and account status.",
        use: "Used to run the venue, contact you and decide what you may do.",
        sentTo: [
          "A manager or admin can download a configuration export that holds your name, contact details, language, role and account status, including after you leave; they protect it with a passphrase they choose.",
        ],
        kept: [
          "Your profile stays on the box after your account is disabled: nothing in the box deletes it.",
        ],
      },
      "sign-in.json": {
        holds:
          "how you sign in: whether you have a PIN, a password, an authenticator app or a Google login (never the secrets themselves), your passkeys, how many recovery codes you have, your sign-ins, the account emails issued to you and any setup you started but did not finish.",
        use: "Used to keep your account secure.",
        sentTo: [
          "Account emails (invitations, password resets and email-change codes) are sent through the email service the venue set up, when it has one.",
          "If you link a Google login, the box asks Google to confirm who you are each time you link or use it, and keeps Google's identifier for your account; this file says only whether one is linked.",
        ],
        kept: [
          "When your account is disabled, your PIN, password, passkeys, authenticator app, recovery codes and Google login are deleted from the box.",
          "Your till sign-in sessions stay on the box after they end. When you sign out, the box deletes your current dashboard session. Dashboard sessions you leave open stay on the box, even after they time out. Dashboard sign-ins and sign-outs are recorded in activity history, which the box keeps for 30 days.",
          "The record of an account email that was used or has expired is deleted when another of the same kind is issued to you; an unfinished Google link is deleted the next time anyone starts a Google sign-in or link after it has expired.",
        ],
      },
      "employment.json": {
        holds:
          "the start and end dates of your contracts, and their terms from each date they took effect: full or part time, minutes per week, the rule profile, any rules that differ for you and, if known, who recorded the terms; your figures from before Waitron, each time they were saved: the day your hours count from, the hours you had worked, the holiday you had taken and the time off owed to you, with the date to take it by; the hours and holidays added to payroll by hand, including any removed again; and corrections to your time off owed, hours to make up or holidays left, with their reason. For these figures, additions and corrections it also says who recorded them, if known, and who removed an addition.",
        use: "The venue uses your contracted minutes to calculate extra hours.",
        sentTo: [
          "A manager or admin can download a configuration export that holds your employment contracts and your figures from before Waitron, including after you leave. It holds your pay only if their access includes it.",
        ],
        kept: ["An employment contract can be removed only while its start date is still to come."],
      },
      "rota.json": {
        holds:
          "your shifts (their times, when each was first published with those times and the state of its rota), the days and times you cannot work or prefer (weekday 0 is Sunday, 6 is Saturday), with who recorded them, and the shift swaps you asked for or were offered, with the other person's name and who decided them. If a manager declined a swap, you also get any reason they gave.",
        use: "Used to plan the rota.",
        sentTo: [
          "A manager or admin can download a configuration export that holds the days and times you cannot work or prefer, including after you leave.",
        ],
        kept: [
          "A shift can be deleted only while its rota is a draft or while it is on no rota, and deleting it deletes the swaps that offer it; nothing in the box deletes your other swaps. While your account is active, a manager or admin can remove the days and times you cannot work or prefer, until they are over.",
        ],
      },
      "absences.json": {
        holds:
          "your absences: the kind (holiday, sick leave, other leave or unpaid), the dates, whether it was approved, who decided it and any note. If a manager declined your request, you also get any reason they gave. For each change you get the previous dates, the new last day or cancellation, who changed it and when.",
        use: "Used to plan the rota around your time off.",
        kept: ["Nothing in the box deletes an absence."],
      },
      "attendance.json": {
        holds:
          "the questions the box asked you about missing clock-in or clock-out times or an automatic clock-out, the reminder email about a question on missing times, if the box prepared one, the answers you or a supervisor, manager or admin gave and who authorised them, and the activity (sign-ins, orders, payments, breaks) the box records to notice them.",
        use: "Used to keep your working-time record complete.",
        sentTo: [
          "Reminder emails are sent through the email service the venue set up, when it has one.",
        ],
        kept: ["Nothing in the box deletes these questions, emails, answers or activity records."],
      },
      "clock-entries.json": {
        holds:
          "your clock-ins, clock-outs, breaks, corrections and confirmations, with their times, time offsets, capture sources and the ids of the people involved.",
        use: "Kept as the venue's record of the hours you worked.",
      },
      "staff-roles.json": {
        holds:
          "the staff roles you can fill, and the area and staff role of each of your shifts that has been given one.",
        use: "Used to plan who covers each area.",
        sentTo: [
          "A manager or admin can download a configuration export that holds the staff roles you can fill, including after you leave.",
        ],
        kept: [
          "A staff role is taken from you when a manager or admin changes who holds it or deletes the role; a shift's area and role are deleted with the shift.",
        ],
      },
      "time-record.pdf": {
        holds:
          "your working-time record at this venue: when you started and finished work, your breaks, every correction and decision, and the closed periods, as the working-time export shows it.",
        use: "Kept as the venue's record of the hours you worked.",
        sentTo: [
          "A manager or admin can download the working-time record, yours included; the record names who has the right to see it.",
        ],
        kept: [
          "Nothing in the box deletes your working-time record, and the box refuses to change or delete an entry in it: a correction is added as a new entry.",
          "The record's \"Keep until\" date marks the end of the legal keeping time counted from the end of the period this copy covers, not from each entry's date.",
        ],
      },
      "time-record.xlsx": {
        holds: "the same working-time record as time-record.pdf, as a spreadsheet file.",
        use: "Kept as the venue's record of the hours you worked.",
      },
      "actions.json": {
        holds:
          "the whole sales already recorded whose void you authorised, the refunds you asked for, authorised or recorded the outcome of, and the cash-drawer openings you made or authorised: how many of each; for each one, the invoice number where there is one, the amount where there is one and when it happened; for each refund, the tip it refunded, whether it was cash, card or outside Waitron and whether it went through, failed or is still waiting; for each opening, why the drawer opened and whether another person authorised it for the person who opened it; and for each refund and opening, your part in it. It also lists the cash you counted, added or took out, with a minus sign for cash out. A drawer close shows what went to the bank as a positive amount or zero. For each bill payment you requested or confirmed, it gives the amount, tip, method, status, when it was requested, the invoice number if the bill was invoiced and, if you confirmed the outcome, when the payment was recorded as received or failed. For each receipt reprint you requested, it gives the invoice number and request time.",
        use: "Kept to account for the money the venue takes and refunds.",
        kept: ["Nothing in the box deletes a voided sale, a refund or a cash-drawer opening."],
      },
      "service-actions.json": {
        holds:
          "your order events (including draft take-overs), group submissions and firings, party openings and closings, when you answered a party’s allergy question, dish moves (with station IDs), order amendments, the last recorded cancellation of each dish and late-dish confirmations. For each Counter order, you see when you last parked it only if you were the last person to do so. A group action can appear twice. A move or split can carry a cancellation or confirmation to another line, and a dish and its extras can share a confirmation. For a late dish, the time shown is when it was sent, if recorded. For reopened bills, walk-outs, pay-later closures and answers about copied bills, you see the order number, your role and the time. You get one entry per role.",
        use: "Used to track how orders were handled and who took each action.",
      },
      "staff-actions.json": {
        holds:
          "the bills, drafts and lines that currently name you as editor, owner or the person credited, plus the alerts you acknowledged, your recorded activity by kind and time, the receipts you handed over and the settings that name you as the last person to save them. For recorded emails about you or requested by you, it gives the kind, status, time queued and your role. This includes manual retries of attendance reminders. You’ll find the original reminders in attendance.json. You also see when you created a master key.",
        use: "Used to account for staff actions at the venue.",
        kept: ["The box prunes the activity log after 30 days."],
      },
      "tips.json": {
        holds:
          "when you took part in tip sharing in each department and your daily shares in cents.",
        use: "The venue uses these dates to calculate your share of tips.",
      },
      "workforce-decisions.json": {
        holds:
          "the absence, swap and attendance decisions you made about other staff, with record references, outcomes and decision times. It also lists the rota periods you published and when. For contract terms, figures from before Waitron and days and times they cannot work or prefer that you recorded for other staff, and rule profile figures you recorded, it gives the record references and times. It also lists the references and dates for hours or holiday days you added to or removed from payroll for other staff and hours you kept as time off for them. For corrections you made to other people’s hours or holiday balances, you see only the record reference and date.",
        use: "Used to account for workforce decisions at the venue.",
      },
      "handover-activations.json": {
        holds:
          "when you switched to another box and whether the switch was controlled or an emergency.",
        use: "Used to track changes of the main box.",
      },
      "department-transfers.json": {
        holds:
          "the department transfers you requested or resolved, including withdrawals. Each entry gives the order number, department IDs and status. createdAt shows when you sent the request and resolvedAt shows when you resolved it. If you did both, you see both times.",
        use: "Used to track how orders move between departments.",
      },
      "payment-actions.json": {
        holds:
          "card payments you requested or resolved and refunds you authorised or confirmed. You see the order number, amount and time, plus the outcome of each resolution and refund. The same payment or refund can also appear in actions.json.",
        use: "Kept to account for card payments and refunds.",
      },
      "adjustment-credits.json": {
        holds:
          "adjusted dishes credited to you, with the order number, time, list value and amount taken off. A dish can also appear in staff-actions.json.",
        use: "Kept to track whose sales the dishes counted towards.",
      },
      "payment-holds.json": {
        holds: "the order number for each payment hold you decided, what you decided and when.",
        use: "Kept to account for how the venue settled a payment discrepancy.",
      },
      "menu-publications.json": {
        holds:
          "the editions you published or scheduled and the cancellations recorded under your name, with the menu ID, today’s menu name, the edition number, the action (created covers publishing, scheduling and edits to a live menu) and the time of the original creation or the cancellation. A live edit can cancel a scheduled edition under the editor’s name. Its replacement has a new edition number and keeps the original author and time.",
        use: "Used to track who published, scheduled or cancelled a menu edition.",
        sentTo: [
          "A manager or admin can download a configuration export that holds, under your name, the editions you published that are on sale and those you scheduled that are still waiting, including after you leave.",
        ],
      },
      "bookings-created.json": {
        holds: "the ID of each booking you created and when you created it.",
        use: "Used to track who took each booking.",
      },
      "booking-requests-answered.json": {
        holds: "the ID of each guest's booking request you answered.",
        use: "Used to track who answered each request.",
      },
      "booking-payments-recorded.json": {
        holds:
          "the ID of each payment before a booking's day that you recorded, the booking's ID and when you recorded it.",
        use: "Used to track who recorded each booking payment.",
      },
      "adjustments.json": {
        holds:
          "the item cancellations and discounts you made or approved for someone else: how many of each kind (cancel for a cancellation, comp for an item given free, discount_percent and discount_amount); for each one, when it happened, the order number, the item and how much of it (none for a discount on the whole bill), the percentage of a percentage discount, the amount it took off the bill, the list value of what it applied to (the item, or the whole bill), the reason chosen (none when no reason was given), how far the item had got (unsent, held, fired or served), whether the charge was kept, whether preparation had started, and your part in it.",
        use: "Kept to account for what is taken off the venue's bills, and who decided it.",
        kept: [
          "Nothing in the box deletes or changes a cancellation or discount once it is recorded.",
        ],
      },
    },
    machineReadable: "The .json files are a machine-readable copy you can take to another service.",
    originHeading: "Where it came from",
    origin:
      "You, or a supervisor, manager or admin at the venue, entered your details, or they were imported when the box was set up; the rest was recorded automatically as you used Waitron.",
    sentToHeading: "Who else receives it",
    backup:
      "If the venue has set up backups, they hold a copy of the whole database, this data included, wherever the venue keeps them.",
    keptHeading: "How long it is kept",
    decides: "Ask the venue how long it keeps your data and why; its privacy notice may say.",
    rightsHeading: "Your rights",
    rights:
      "You may ask the venue to correct or delete your data, to limit its use, or to give you another copy in a form you can take to another service, and you may object to its use. It must answer within one month; if it needs longer, up to two more months, it must tell you so, and why, within that first month. You may also complain to a data-protection authority.",
    ask: "Contact {venue} to ask.",
    notice: "Its privacy notice: {url}",
    unnamedVenue: "the venue",
  },
  "gl-ES": galicianReadme,
  es: {
    title: "Tus datos en {venue}",
    employmentWithPay:
      "Si hay un salario registrado, también figura desde cada fecha en que cambió.",
    employmentWithoutPay: "Esta copia no incluye tu salario.",
    prepared: "Preparado para {name} el {date}.",
    filesHeading: "Qué contiene cada archivo",
    files: {
      "profile.json": {
        holds: "tu nombre, tus datos de contacto, tu idioma, tu rol y el estado de tu cuenta.",
        use: "Sirve para gestionar el local, contactarte y decidir qué puedes hacer.",
        sentTo: [
          "Un encargado o un administrador puede descargar una exportación de la configuración que contiene tu nombre, tus datos de contacto, tu idioma, tu rol y el estado de tu cuenta, también después de que te vayas; la protege con una contraseña que elige esa persona.",
        ],
        kept: [
          "Tu perfil se queda en el servidor Waitron del local después de que se deshabilite tu cuenta: nada en el servidor lo borra.",
        ],
      },
      "sign-in.json": {
        holds:
          "cómo accedes: si tienes PIN, contraseña, aplicación de autenticación o inicio de sesión con Google (nunca los secretos), tus llaves de acceso, cuántos códigos de recuperación tienes, tus sesiones, los correos de cuenta generados para ti y cualquier configuración que empezaste sin terminar.",
        use: "Sirve para mantener tu cuenta segura.",
        sentTo: [
          "Los correos de cuenta (invitaciones, restablecimientos de contraseña y códigos de cambio de correo) se envían a través del servicio de correo que configuró el local, si tiene uno.",
          "Si vinculas un inicio de sesión con Google, el servidor Waitron del local pide a Google que confirme quién eres cada vez que lo vinculas o lo usas, y guarda el identificador de Google de tu cuenta; este archivo solo dice si hay uno vinculado.",
        ],
        kept: [
          "Cuando se deshabilita tu cuenta, se borran del servidor Waitron del local tu PIN, tu contraseña, tus llaves de acceso, la aplicación de autenticación, los códigos de recuperación y el inicio de sesión con Google.",
          "Tus sesiones de caja se quedan en el servidor Waitron del local aunque hayan terminado. Al cerrar sesión en el panel, el servidor borra la sesión actual. Las sesiones del panel que dejas abiertas se quedan en el servidor, incluso después de caducar. Los accesos y cierres de sesión del panel se registran en el historial de actividad, que el servidor conserva durante 30 días.",
          "El registro de un correo de cuenta ya usado o caducado se borra cuando se genera para ti otro del mismo tipo; una vinculación con Google sin terminar se borra la próxima vez que alguien empieza un inicio de sesión o una vinculación con Google después de que caduque.",
        ],
      },
      "employment.json": {
        holds:
          "las fechas de inicio y fin de tus contratos, y sus condiciones desde cada fecha de efecto: jornada completa o parcial, minutos semanales, el perfil de reglas, las reglas distintas para ti y, si se sabe, quién registró las condiciones; tus datos de antes de Waitron, cada vez que se guardaron: el día desde el que cuentan tus horas, las horas que habías trabajado, las vacaciones que habías disfrutado y las horas que tenías pendientes de librar, con la fecha límite para librarlas; las horas y las vacaciones añadidas a mano a la nómina, también las que se quitaron después; y las correcciones de tus horas pendientes de librar, de las horas por recuperar o de las vacaciones que te quedan, con su motivo. De estos datos, añadidos y correcciones consta también quién los registró, si se sabe, y quién quitó lo añadido a la nómina.",
        use: "El local usa tus minutos contratados para calcular las horas adicionales.",
        sentTo: [
          "Un encargado o un administrador puede descargar una exportación de la configuración que contiene tus contratos y tus datos de antes de Waitron, también después de que te vayas. Solo contiene tu salario si su acceso lo permite.",
        ],
        kept: ["Un contrato solo se puede borrar si su fecha de inicio aún no ha llegado."],
      },
      "rota.json": {
        holds:
          "tus turnos (sus horas, cuándo se publicó cada uno por primera vez con ese horario y el estado de su cuadrante), los días y las horas en que no puedes trabajar o que prefieres (día de la semana: 0 es domingo y 6 es sábado), con quién los registró, y los cambios de turno que pediste o te ofrecieron, con el nombre de la otra persona y de quien los decidió. Si se rechazó un cambio, también se incluye el motivo si se indicó.",
        use: "Sirve para planificar el cuadrante.",
        sentTo: [
          "Un encargado o un administrador puede descargar una exportación de la configuración que contiene los días y las horas en que no puedes trabajar o que prefieres, también después de que te vayas.",
        ],
        kept: [
          "Un turno solo se puede borrar mientras su cuadrante es un borrador o mientras no está en ningún cuadrante, y al borrarlo se borran los cambios de turno que lo ofrecen; nada en el servidor Waitron del local borra tus demás cambios de turno. Mientras tu cuenta esté activa, un encargado o un administrador puede quitar los días y las horas en que no puedes trabajar o que prefieres, hasta que hayan pasado.",
        ],
      },
      "absences.json": {
        holds:
          "tus ausencias: el tipo (vacaciones, baja por enfermedad, otro permiso o sin sueldo), las fechas, si se aprobó, quién la decidió y cualquier nota. Si se rechazó la solicitud, también se incluye el motivo si se indicó. De cada cambio ves las fechas anteriores, el nuevo último día o la cancelación, quién hizo el cambio y cuándo.",
        use: "Sirve para planificar el cuadrante teniendo en cuenta tus ausencias.",
        kept: ["Nada en el servidor Waitron del local borra una ausencia."],
      },
      "attendance.json": {
        holds:
          "las preguntas que te hizo el servidor Waitron del local sobre fichajes de entrada o de salida que faltaban o un fichaje de salida automático, el correo de aviso de una pregunta sobre fichajes que faltaban, si el servidor preparó uno, las respuestas que diste tú o un supervisor, un encargado o un administrador y quién las autorizó, y la actividad (inicios de sesión, comandas, cobros, descansos) que registra el servidor para detectarlas.",
        use: "Sirve para que tu registro de jornada esté completo.",
        sentTo: [
          "Los correos de aviso se envían a través del servicio de correo que configuró el local, si tiene uno.",
        ],
        kept: [
          "Nada en el servidor Waitron del local borra estas preguntas, correos, respuestas ni registros de actividad.",
        ],
      },
      "clock-entries.json": {
        holds:
          "tus entradas, salidas, descansos, correcciones y confirmaciones, con sus horas, desfases horarios, fuentes de captura y los identificadores de las personas que intervinieron.",
        use: "Se guarda como el registro del local de las horas que trabajaste.",
      },
      "staff-roles.json": {
        holds:
          "los roles de personal que puedes cubrir y el área y el rol de personal de cada uno de tus turnos que tenga uno asignado.",
        use: "Sirve para planificar quién cubre cada área.",
        sentTo: [
          "Un encargado o un administrador puede descargar una exportación de la configuración que contiene los roles de personal que puedes cubrir, también después de que te vayas.",
        ],
        kept: [
          "Un rol de personal se te quita cuando un encargado o un administrador cambia quién lo tiene o borra el rol; el área y el rol de un turno se borran con el turno.",
        ],
      },
      "time-record.pdf": {
        holds:
          "tu registro de jornada en este local: cuándo empezaste y terminaste de trabajar, tus descansos, cada corrección y decisión y los períodos cerrados, tal como lo muestra la exportación del registro de jornada.",
        use: "Se guarda como el registro del local de las horas que trabajaste.",
        sentTo: [
          "Un encargado o un administrador puede descargar el registro de jornada, incluido el tuyo; el propio registro indica quién tiene derecho a verlo.",
        ],
        kept: [
          "Nada en el servidor Waitron del local borra tu registro de jornada, y el servidor no permite cambiar ni borrar un asiento: una corrección se añade como un asiento nuevo.",
          "La fecha «Conservar hasta» del registro marca el final del plazo legal de conservación contado desde el final del período que cubre esta copia, no desde la fecha de cada asiento.",
        ],
      },
      "time-record.xlsx": {
        holds: "el mismo registro de jornada que time-record.pdf, como archivo de hoja de cálculo.",
        use: "Se guarda como el registro del local de las horas que trabajaste.",
      },
      "actions.json": {
        holds:
          "las ventas completas ya registradas cuya anulación autorizaste, las devoluciones que pediste, autorizaste o cuyo resultado registraste, y las aperturas del cajón de efectivo que hiciste o autorizaste: cuántas hay de cada una; de cada una, el número de factura si lo tiene, el importe si lo tiene y cuándo ocurrió; de cada devolución, la propina devuelta, si fue en efectivo, con tarjeta o fuera de Waitron y si se completó, falló o sigue pendiente; de cada apertura, por qué se abrió el cajón y si otra persona la autorizó para quien lo abrió; y de cada devolución y cada apertura, qué parte tuviste tú. También indica el efectivo que contaste, añadiste o retiraste. Las salidas de efectivo llevan un signo menos. El cierre del cajón muestra lo que se retiró para el banco como un importe positivo o cero. De los pagos de cuentas que pediste o confirmaste, indica el importe, la propina, el método, el estado, cuándo se pidió, el número de factura si se facturó la cuenta y, si confirmaste el resultado, cuándo consta que se recibió o falló el pago. De cada reimpresión de un recibo que pediste, indica el número de factura y cuándo la pediste.",
        use: "Se guarda para dar cuenta del dinero que el local cobra y devuelve.",
        kept: [
          "Nada en el servidor Waitron del local borra una venta anulada, una devolución ni una apertura del cajón de efectivo.",
        ],
      },
      "service-actions.json": {
        holds:
          "tus acciones en pedidos (incluidas las tomas de control de borradores), los grupos que enviaste o mandaste preparar, las mesas que abriste o cerraste, cuándo respondiste a una pregunta sobre alergias, los cambios de estación de platos (con los identificadores de las estaciones), las modificaciones de pedidos, la última cancelación registrada de cada plato y las confirmaciones de platos tardíos. En cada pedido de mostrador solo consta quién lo aparcó por última vez. Si fuiste tú, verás el número y la hora. Una acción de grupo puede aparecer dos veces. Al mover o dividir un plato, otra línea puede conservar su cancelación o confirmación, y un plato y sus extras pueden compartir una confirmación. La hora de un plato tardío indica cuándo se envió, si consta. En las cuentas reabiertas, las salidas sin pagar, los cierres con pago aplazado y las respuestas sobre cuentas copiadas, verás el número de pedido, tu papel y la hora. Hay una entrada por cada papel.",
        use: "Se usa para saber cómo se gestionaron los pedidos y quién realizó cada acción.",
      },
      "staff-actions.json": {
        holds:
          "las cuentas, los borradores y las líneas en los que figuras como responsable de la edición, titular del borrador o la persona a la que se atribuye la línea. También incluye las alertas que atendiste, el tipo y la hora de tu actividad registrada, los recibos que entregaste y los ajustes que guardaste por última vez. Para los correos registrados sobre ti o que solicitaste, indica el tipo, el estado, cuándo se pusieron en cola y qué papel tuviste. Esto incluye los reintentos manuales de envío de recordatorios de asistencia. Encontrarás los recordatorios originales en attendance.json. También verás cuándo creaste una clave maestra.",
        use: "Sirve para dar cuenta de las acciones del personal del local.",
        kept: ["El servidor borra las entradas del registro de actividad al cabo de 30 días."],
      },
      "tips.json": {
        holds:
          "los períodos en que participaste en el reparto de propinas de cada departamento y tu parte diaria en céntimos.",
        use: "El local usa estas fechas para calcular tu parte de las propinas.",
      },
      "workforce-decisions.json": {
        holds:
          "las decisiones que tomaste sobre ausencias, cambios de turno y asistencia de otras personas, con las referencias de los registros, los resultados y las fechas y horas de las decisiones. También recoge los períodos de los cuadrantes que publicaste y cuándo lo hiciste. De las condiciones de contrato, de las cifras de antes de Waitron y de los días y las horas en que no pueden trabajar o que prefieren que registraste para otras personas, y de las cifras de perfiles de reglas que registraste, da las referencias de los registros y las fechas y horas. También figuran las referencias y fechas de las horas o los días de vacaciones que añadiste a la nómina de otras personas o retiraste de ella y de las horas que les dejaste para librar. Si corregiste el saldo de horas o de vacaciones de otra persona, solo ves la referencia y la fecha de la corrección.",
        use: "Sirve para dar cuenta de las decisiones sobre el personal del local.",
      },
      "handover-activations.json": {
        holds: "cuándo cambiaste de servidor y si el cambio fue controlado o de emergencia.",
        use: "Se usa para seguir los cambios de servidor principal.",
      },
      "department-transfers.json": {
        holds:
          "los traspasos entre departamentos que solicitaste o resolviste, incluidos los que retiraste. Cada entrada indica el número de pedido, los identificadores de los departamentos y el estado. En createdAt verás cuándo enviaste la solicitud y en resolvedAt, cuándo la resolviste. Si hiciste ambas cosas, verás las dos fechas y horas.",
        use: "Se usa para seguir los pedidos que pasan de un departamento a otro.",
      },
      "payment-actions.json": {
        holds:
          "los pagos con tarjeta que solicitaste o resolviste y las devoluciones que autorizaste o confirmaste. Verás el número de pedido, el importe y la hora, además del resultado de cada resolución y devolución. Un pago o una devolución también puede aparecer en actions.json.",
        use: "Se conserva para justificar los pagos con tarjeta y las devoluciones.",
      },
      "adjustment-credits.json": {
        holds:
          "los platos que se te atribuyeron y tuvieron un ajuste, con el número de pedido, la hora, el valor de tarifa y el importe descontado. Un plato también puede aparecer en staff-actions.json.",
        use: "Se conserva para saber a quién se atribuyó la venta.",
      },
      "payment-holds.json": {
        holds:
          "el número de pedido de cada pago retenido sobre el que tomaste una decisión, qué decidiste y cuándo.",
        use: "Se guarda para dar cuenta de cómo resolvió el local una discrepancia de pago.",
      },
      "menu-publications.json": {
        holds:
          "las ediciones que publicaste o programaste y las cancelaciones que constan a tu nombre, con el identificador y el nombre actual de la carta, el número de edición, la acción (created abarca la publicación, la programación y los cambios en una carta publicada) y la hora de creación original o la de cancelación. Un cambio en la carta publicada puede dejar una edición programada cancelada a nombre de quien hizo el cambio. La edición que la sustituye tiene un número nuevo y conserva la autoría y la hora originales.",
        use: "Se usa para saber quién publicó, programó o canceló una edición de la carta.",
        sentTo: [
          "Un encargado o un administrador puede descargar una exportación de la configuración que contiene, a tu nombre, las ediciones que publicaste y siguen a la venta y las que programaste y siguen pendientes, también después de que te vayas.",
        ],
      },
      "bookings-created.json": {
        holds: "el identificador de cada reserva que creaste y cuándo la creaste.",
        use: "Se usa para saber quién tomó cada reserva.",
      },
      "booking-requests-answered.json": {
        holds: "el identificador de cada solicitud de reserva de un cliente a la que respondiste.",
        use: "Se usa para saber quién respondió a cada solicitud.",
      },
      "booking-payments-recorded.json": {
        holds:
          "el identificador de cada pago anterior al día de una reserva que registraste, el identificador de la reserva y cuándo lo registraste.",
        use: "Se usa para saber quién registró cada pago de una reserva.",
      },
      "adjustments.json": {
        holds:
          "las cancelaciones y los descuentos en una cuenta que hiciste o que autorizaste a otra persona: cuántos hay de cada tipo (cancel, una cancelación; comp, un artículo gratis; discount_percent, un descuento de un porcentaje; discount_amount, un descuento de un importe); de cada uno, cuándo ocurrió, el número de pedido, el artículo y qué cantidad (nada en un descuento sobre toda la cuenta), el porcentaje de un descuento en porcentaje, el importe descontado de la cuenta, el valor de carta de aquello a lo que se aplicó (el artículo o toda la cuenta), el motivo elegido (ninguno si no se indicó), en qué punto estaba el artículo (unsent, sin marchar; held, en espera; fired, marchado; served, servido), si se mantuvo el cobro, si se había empezado a preparar y qué parte tuviste tú.",
        use: "Se guarda para dar cuenta de lo que se descuenta de las cuentas del local y de quién lo decidió.",
        kept: [
          "Nada en el servidor Waitron del local borra ni cambia una cancelación o un descuento ya registrados.",
        ],
      },
    },
    machineReadable:
      "Los archivos .json son una copia legible por máquina que puedes llevar a otro servicio.",
    originHeading: "De dónde salen",
    origin:
      "Tus datos los introdujiste tú o un supervisor, un encargado o un administrador del local, o se importaron al configurar el servidor Waitron del local; el resto se registró automáticamente mientras usabas Waitron.",
    sentToHeading: "Quién más los recibe",
    backup:
      "Si el local tiene copias de seguridad, estas guardan una copia de toda la base de datos, incluidos estos datos, allí donde el local las tenga.",
    keptHeading: "Cuánto tiempo se guardan",
    decides:
      "Pregunta al local cuánto tiempo guarda tus datos y por qué; su aviso de privacidad puede indicarlo.",
    rightsHeading: "Tus derechos",
    rights:
      "Puedes pedir al local que corrija o borre tus datos, que limite su uso o que te dé otra copia en un formato que puedas llevar a otro servicio, y puedes oponerte a su uso. Debe responder en el plazo de un mes; si necesita más tiempo, hasta dos meses más, debe decírtelo, y por qué, dentro de ese primer mes. También puedes reclamar ante una autoridad de protección de datos.",
    ask: "Contacta con {venue} para pedirlo.",
    notice: "Su aviso de privacidad: {url}",
    unnamedVenue: "el local",
  },
  "ca-ES": catalanReadme,
  "ca-ES-valencia": {
    ...catalanReadme,
    employmentWithoutPay: "Esta còpia no inclou el teu salari.",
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
        holds:
          "les dates d’inici i de fi dels teus contractes, i les seues condicions des de cada data d’efecte: jornada completa o parcial, minuts setmanals, el perfil de regles, les regles diferents per a tu i, si se sap, qui va registrar les condicions; les teues dades d’abans de Waitron, cada vegada que es van guardar: el dia des del qual compten les teues hores, les hores que havies treballat, les vacances que havies fet i el temps lliure que se’t devia, amb la data límit per a gaudir-ne; les hores i les vacances afegides a mà a la nòmina, també les que es van retirar després; i les correccions del temps lliure que se’t deu, de les hores per a recuperar o de les vacances que et queden, amb el motiu. D’estes dades, addicions i correccions també consta qui les va registrar, si se sap, i qui va retirar el que s’havia afegit a la nòmina.",
        use: "El local utilitza els teus minuts contractats per a calcular les hores addicionals.",
        sentTo: [
          `${CONFIG_EXPORT} els teus contractes i les teues dades d’abans de Waitron, també després que te’n vages. Només conté el teu salari si el seu accés ho permet.`,
        ],
      },
      "rota.json": {
        holds:
          "els teus torns (les seues hores, quan es va publicar cada un per primera vegada amb eixes hores i l’estat del seu horari), els dies i les hores en què no pots treballar o que preferixes (dia de la setmana: 0 és diumenge i 6 és dissabte), amb qui els va registrar, i els canvis de torn que vas demanar o que et van oferir, amb el nom de l’altra persona i de qui els va decidir. Si es va rebutjar un canvi, també hi consta el motiu si es va indicar.",
        use: "Servix per a planificar els torns.",
        sentTo: [
          `${CONFIG_EXPORT} els dies i les hores en què no pots treballar o que preferixes, també després que te’n vages.`,
        ],
        kept: [
          "Un torn només es pot esborrar mentre el seu horari és un esborrany o mentre no és en cap horari, i en esborrar-lo s’esborren els canvis de torn que l’oferixen; res del servidor Waitron del local no esborra els teus altres canvis de torn. Mentres el teu compte estiga actiu, un encarregat o un administrador pot llevar els dies i les hores en què no pots treballar o que preferixes, fins que hagen passat.",
        ],
      },
      "absences.json": {
        ...ca["absences.json"]!,
        holds:
          "les teues absències: el tipus (vacances, baixa per malaltia, un altre permís o sense sou), les dates, si es va aprovar, qui la va decidir i qualsevol nota. Si es va rebutjar la sol·licitud, també hi consta el motiu si es va indicar. De cada canvi en veus les dates anteriors, el nou últim dia o la cancel·lació, qui ha fet el canvi i quan.",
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
          `${KEPT_BY_NOTHING} el teu registre de jornada, i el servidor no permet canviar-ne ni esborrar-ne cap entrada: una correcció s’afig com a entrada nova.`,
          "La data «Conservar fins a» del registre marca el final del termini legal de conservació comptat des del final del període que cobrix esta còpia, no des de la data de cada entrada.",
        ],
      },
      "actions.json": {
        ...ca["actions.json"]!,
        holds:
          "les vendes completes ja registrades l’anul·lació de les quals vas autoritzar, les devolucions que vas demanar, vas autoritzar o de les quals vas registrar el resultat, i les obertures del calaix que vas fer o autoritzar: quantes n’hi ha de cada tipus; de cada una, el número de factura si en té, l’import si en té i quan va passar; de cada devolució, la propina retornada, si va ser en efectiu, amb targeta o fora de Waitron i si es va completar, va fallar o encara està pendent; de cada obertura, per què es va obrir el calaix i si una altra persona la va autoritzar per a qui el va obrir; i de cada devolució i cada obertura, quina part hi vas tindre. També indica l’efectiu que vas comptar, afegir o retirar. Les retirades d’efectiu porten un signe menys. El tancament del calaix mostra el que es va retirar per al banc com un import positiu o zero. Dels cobraments de comptes que vas demanar o confirmar, indica l’import, la propina, el mètode, l’estat, quan es va demanar, el número de factura si el compte es va facturar i, si en vas confirmar el resultat, quan consta que es va rebre o va fallar el pagament. De cada reimpressió d’un tiquet que vas demanar, indica el número de factura i quan la vas demanar.",
        use: "Es guarda per a justificar els diners que el local cobra i retorna.",
      },
      "service-actions.json": {
        holds:
          "les teues accions en comandes (incloses les preses de control d’esborranys), els grups que vas enviar o vas fer preparar, les taules que vas obrir o tancar, quan vas respondre una pregunta sobre al·lèrgies, els canvis d’estació de plats (amb els identificadors de les estacions), les modificacions de comandes, l’última cancel·lació registrada de cada plat i les confirmacions de plats endarrerits. De cada comanda de taulell, veus quan la vas aparcar per última vegada només si vas ser l’última persona que ho va fer. Una acció de grup pot aparéixer dos vegades. En moure o dividir un plat, una altra línia en pot conservar la cancel·lació o la confirmació, i un plat i els seus extres poden compartir una confirmació. L’hora d’un plat endarrerit indica quan es va enviar, si consta. En els comptes reoberts, les eixides sense pagar, els tancaments amb pagament ajornat i les respostes sobre comptes copiats, veuràs el número de comanda, el teu paper i l’hora. Hi ha una entrada per cada paper.",
        use: "Servix per a saber com es van gestionar les comandes i qui va fer cada acció.",
      },
      "staff-actions.json": {
        ...ca["staff-actions.json"]!,
        holds:
          "els comptes, els esborranys i les línies en què figures com a responsable de l’edició, titular de l’esborrany o persona a qui s’atribuïx la línia. També inclou les alertes que vas atendre, el tipus i l’hora de la teua activitat registrada, els tiquets que vas entregar i els ajustos que vas guardar per última vegada. Dels correus registrats sobre tu o que vas demanar, indica el tipus, l’estat, quan es van posar a la cua i quin paper hi vas tindre. Això inclou els reintents manuals d’enviament de recordatoris d’assistència. Trobaràs els recordatoris originals en attendance.json. També veuràs quan vas crear una clau mestra.",
        use: "Servix per a justificar les accions del personal del local.",
      },
      "tips.json": {
        holds:
          "els períodes en què vas participar en el repartiment de propines de cada departament i la teua part diària en cèntims.",
        use: "El local usa estes dates per a calcular la teua part de les propines.",
      },
      "workforce-decisions.json": {
        holds:
          "les decisions que vas prendre sobre absències, canvis de torn i assistència d’altres persones, amb les referències dels registres, els resultats i les dates i hores de les decisions. També recull els períodes dels horaris que vas publicar i quan ho vas fer. De les condicions de contracte i dels dies i les hores en què no poden treballar o tenen preferència que vas registrar per a altres persones, i de les xifres de perfils de regles que vas registrar, dona les referències dels registres i les dates i hores. També hi figuren les referències i les dates de les hores o els dies de vacances que vas afegir a la nòmina d’altres persones o en vas treure i de les hores que els vas deixar per a compensar amb temps lliure. Si vas corregir el saldo d’hores o de vacances d’una altra persona, només veus la referència i la data de la correcció.",
        use: "Servix per a justificar les decisions sobre el personal del local.",
      },
      "department-transfers.json": {
        ...ca["department-transfers.json"]!,
        use: "Servix per a seguir les comandes que passen d’un departament a un altre.",
      },
      "payment-actions.json": {
        ...ca["payment-actions.json"]!,
        holds:
          "els pagaments amb targeta que vas sol·licitar o resoldre i les devolucions que vas autoritzar o confirmar. Hi veuràs el número de comanda, l’import i l’hora, a més del resultat de cada resolució i devolució. Un pagament o una devolució també pot aparéixer en actions.json.",
        use: "Es conserva per a justificar els pagaments amb targeta i les devolucions.",
      },
      "adjustment-credits.json": {
        ...ca["adjustment-credits.json"]!,
        holds:
          "els plats que se t’han atribuït i que van tindre un ajust, amb el número de comanda, l’hora, el valor de tarifa i l’import descomptat. Un plat també pot aparéixer en staff-actions.json.",
        use: "Es conserva per a saber a qui es va atribuir la venda.",
      },
      "payment-holds.json": {
        ...ca["payment-holds.json"]!,
        use: "Es guarda per a justificar com va resoldre el local una discrepància de pagament.",
      },
      "menu-publications.json": {
        holds:
          "les edicions que vas publicar o programar i les cancel·lacions que consten al teu nom, amb l’identificador i el nom actual de la carta, el número d’edició, l’acció (created inclou la publicació, la programació i els canvis en una carta publicada) i l’hora de creació original o la de cancel·lació. Un canvi en la carta publicada pot deixar una edició programada cancel·lada a nom de qui va fer el canvi. L’edició que la substituïx té un número nou i conserva l’autoria i l’hora originals.",
        use: "Servix per a saber qui va publicar, programar o cancel·lar una edició de la carta.",
        sentTo: [
          `${CONFIG_EXPORT}, al teu nom, les edicions que vas publicar i continuen a la venda i les que vas programar i continuen pendents, també després que te’n vages.`,
        ],
      },
      "bookings-created.json": {
        ...ca["bookings-created.json"]!,
        use: "Servix per a saber qui va prendre cada reserva.",
      },
      "booking-requests-answered.json": {
        ...ca["booking-requests-answered.json"]!,
        use: "Servix per a saber qui va respondre cada sol·licitud.",
      },
      "booking-payments-recorded.json": {
        ...ca["booking-payments-recorded.json"]!,
        use: "Servix per a saber qui va registrar cada pagament d’una reserva.",
      },
      "adjustments.json": {
        ...ca["adjustments.json"]!,
        holds:
          "les cancel·lacions i els descomptes en un compte que vas fer o que vas autoritzar a una altra persona: quants n’hi ha de cada tipus (cancel, una cancel·lació; comp, un article gratuït; discount_percent, un descompte d’un percentatge; discount_amount, un descompte d’un import); de cada un, quan va passar, el número de comanda, l’article i quina quantitat (cap en un descompte sobre tot el compte), el percentatge d’un descompte en percentatge, l’import descomptat del compte, el valor de carta d’allò a què es va aplicar (l’article o tot el compte), el motiu triat (cap si no se’n va indicar cap), en quin punt era l’article (unsent, sense enviar; held, en espera; fired, enviat a preparar; served, servit), si es va mantindre el cobrament, si se n’havia començat la preparació i quina part hi vas tindre.",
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
  },
};

/** The own lines of the copy made for the visits ticked in Find a customer. */
export interface InvoiceCustomerReadmeWords {
  readonly details: string;
  readonly notes: string;
  readonly allergens: string;
  readonly asks: string;
  readonly receipts: string;
  readonly invoices: string;
  readonly use: string;
  readonly pdfs: string;
  readonly covers: string;
  readonly leftOut: string;
  readonly origin: string;
  readonly invoiceOrigin: string;
  readonly taxRecord: string;
  readonly email: string;
  readonly kept: string;
  readonly keptEmail: string;
}

const catalanInvoiceCustomer: InvoiceCustomerReadmeWords = {
  details:
    "les teves reserves amb els seus pagaments, les comandes, els pagaments en línia i els tiquets que se’t van enviar o es van intentar enviar per correu, amb el nom, el telèfon i el correu que consten en cadascun.",
  notes: "El camp notes conté les notes de la reserva, escrites per tu o pel personal.",
  allergens:
    "El camp allergens conté els al·lèrgens que consten a la teva reserva; una llista buida vol dir que vas dir que no en tens cap, i null vol dir que no hi consta cap resposta.",
  asks: "El camp asks indica per què el personal havia de respondre la sol·licitud que vas enviar: partySize, per a més comensals que el nombre d’asksLimit; notice, amb menys hores d’antelació que el nombre d’asksLimit; always, calia respondre totes les sol·licituds per a aquella hora; null, el personal no havia de respondre.",
  receipts:
    "una còpia en PDF de cadascun dels tiquets que se’t van enviar per correu, marcada com a còpia.",
  invoices:
    "les teves factures completes: de cadascuna, el número, quan es va emetre, el nom, el NIF, el país i l’adreça que hi consten, el total, el nom del PDF, si el servidor Waitron del local en guarda un registre fiscal i cada enviament o intent d’enviament per correu a les teves adreces.",
  use: "Es guarda perquè una factura ha d’identificar el destinatari i el local ha de conservar una còpia de cada factura que emet.",
  pdfs: "una còpia en PDF de cadascuna d’aquestes factures, marcada com a còpia.",
  covers:
    "Aquesta còpia només inclou les visites que el local ha seleccionat. El local pot tenir més dades teves, com ara altres visites, les dades que el personal va escriure per a una factura en el mateix compte i els registres d’impressió; demana-les al local.",
  leftOut:
    "En alguna d’aquestes visites també hi ha dades, pagaments, tiquets o factures que no consten com a teus. Aquesta còpia no els inclou.",
  origin:
    "El local va registrar aquestes dades en rebre la reserva o la comanda, cobrar o enviar el tiquet.",
  invoiceOrigin:
    "El personal del local va introduir el nom, el NIF i l’adreça que consten en cada factura completa quan es va demanar; la resta es va registrar en emetre i enviar cada factura.",
  taxRecord:
    'De cada factura marcada amb "taxRecord": true a invoices.json, el servidor Waitron del local guarda un registre fiscal que envia a l’administració tributària (a Espanya, l’Agencia Tributaria); aquest registre conté el nom i el NIF que consten a la factura, no l’adreça.',
  email:
    "Els tiquets i les factures que se t’envien per correu surten a través del servei de correu que va configurar el local.",
  kept: "Res del servidor Waitron del local no esborra ni canvia una factura emesa: el servidor no ho permet.",
  keptEmail:
    "Res del servidor Waitron del local no esborra el registre de l’enviament d’un tiquet o d’una factura per correu.",
};

export const INVOICE_CUSTOMER_README_WORDS: Record<OutputLanguage, InvoiceCustomerReadmeWords> = {
  en: {
    details:
      "your bookings with their payments, your orders, your online payments, and the receipts the venue's Waitron box emailed you or tried to, with the name, phone and email held on each.",
    notes: "The notes field holds the notes on the booking, written by you or by staff.",
    allergens:
      "The allergens field holds the allergens recorded on your booking; an empty list means you said you have none, and null means no answer is recorded.",
    asks: "The asks field says why staff had to answer the request you sent: partySize, it was for more guests than the number in asksLimit; notice, it was sent fewer hours before the booking than the number in asksLimit; always, every request for that time needed an answer; null, staff did not have to answer.",
    receipts: "a copy of each receipt that was emailed to you, as a PDF marked as a copy.",
    invoices:
      "your full invoices: for each one, its number, when it was issued, the name, tax number, country and address on it, its total, the name of its PDF, whether the venue's Waitron box keeps a tax record of it, and each time the box emailed it to an address of yours or tried to.",
    use: "Kept because an invoice must name its customer and the venue must keep a copy of each invoice it issues.",
    pdfs: "a copy of each of those invoices as a PDF, marked as a copy.",
    covers:
      "This copy covers only the visits the venue selected. The venue may hold more about you, such as other visits, details staff typed for an invoice on the bill itself, and printer records; ask the venue for those.",
    leftOut:
      "Some of these visits also hold details, payments, receipts or invoices that are not recorded as yours. This copy leaves them out.",
    origin:
      "The venue recorded these details when it took the booking or order, took the payment or sent the receipt.",
    invoiceOrigin:
      "Staff at the venue entered the name, tax number and address on each full invoice when it was asked for; the rest was recorded as each invoice was issued and sent.",
    taxRecord:
      'For each invoice marked "taxRecord": true in invoices.json, the venue\'s Waitron box keeps a tax record that it sends to the tax authority (in Spain, the Agencia Tributaria); that record holds the name and tax number on the invoice, not the address.',
    email:
      "Receipts and invoices emailed to you are sent through the email service the venue set up.",
    kept: "Nothing in the venue's Waitron box deletes or changes an issued invoice: the box refuses to.",
    keptEmail:
      "Nothing in the venue's Waitron box deletes the record of a receipt or invoice email.",
  },
  "gl-ES": {
    details:
      "as túas reservas cos seus pagamentos, os pedidos, os pagamentos en liña e os tíckets que se che enviaron ou se intentaron enviar por correo, co nome, o teléfono e o correo que constan en cada un.",
    notes: "O campo notes contén as notas da reserva, escritas por ti ou polo persoal.",
    allergens:
      "O campo allergens contén os alérxenos que constan na túa reserva; unha lista baleira significa que dixeches que non tes ningún, e null significa que non consta ningunha resposta.",
    asks: "O campo asks indica por que o persoal tiña que responder á solicitude que enviaches: partySize, para máis comensais ca o número de asksLimit; notice, con menos horas de antelación ca o número de asksLimit; always, había que responder a todas as solicitudes para esa hora; null, o persoal non tiña que responder.",
    receipts:
      "unha copia en PDF de cada un dos tíckets que se che enviaron por correo, marcada como copia.",
    invoices:
      "as túas facturas completas. Para cada unha figuran o número, cando se emitiu, o nome, o NIF, o país e o enderezo que constan nela, o total, o nome do PDF, se o servidor Waitron do local garda un rexistro fiscal dela e cada envío ou intento de envío por correo aos teus enderezos.",
    use: "O local conserva estes datos porque a factura debe identificar o cliente e o local debe gardar unha copia de cada factura que emite.",
    pdfs: "unha copia en PDF de cada unha desas facturas, marcada como copia.",
    covers:
      "Esta copia só inclúe as visitas que seleccionou o local. O local pode ter máis datos teus, como outras visitas, os datos que o persoal introduciu para unha factura na propia conta e os rexistros de impresión. Pídellos ao local.",
    leftOut:
      "Nalgunha destas visitas tamén hai datos, pagamentos, tíckets ou facturas que non constan como teus. Esta copia non os inclúe.",
    origin:
      "O local rexistrou estes datos ao recibir a reserva ou o pedido, cobrar ou enviar o tícket.",
    invoiceOrigin:
      "O persoal do local introduciu o nome, o NIF e o enderezo que constan en cada factura completa cando se pediu. O resto rexistrouse ao emitir e enviar cada factura.",
    taxRecord:
      'Por cada factura marcada con "taxRecord": true en invoices.json, o servidor Waitron do local garda un rexistro fiscal que envía á autoridade tributaria (en España, a Axencia Tributaria). O rexistro inclúe o nome e o NIF que constan na factura, pero non o enderezo.',
    email:
      "Os tíckets e as facturas que recibes por correo envíanse a través do servizo de correo que configurou o local.",
    kept: "O servidor Waitron do local rexeita eliminar ou modificar unha factura emitida.",
    keptEmail:
      "O servidor Waitron do local non elimina o rexistro do envío dun tícket ou dunha factura por correo.",
  },
  es: {
    details:
      "tus reservas con sus pagos, tus pedidos, tus pagos en línea y los recibos que se te enviaron o se intentaron enviar por correo, con el nombre, el teléfono y el correo que constan en cada uno.",
    notes: "El campo notes contiene las notas de la reserva, escritas por ti o por el personal.",
    allergens:
      "El campo allergens contiene los alérgenos que constan en tu reserva; una lista vacía significa que dijiste que no tienes ninguno, y null significa que no consta ninguna respuesta.",
    asks: "El campo asks indica por qué el personal tenía que responder a la solicitud que enviaste: partySize, para más comensales que el número de asksLimit; notice, con menos horas de antelación que el número de asksLimit; always, había que responder a todas las solicitudes para esa hora; null, el personal no tenía que responder.",
    receipts:
      "una copia en PDF de cada uno de los recibos que se te enviaron por correo, marcada como copia.",
    invoices:
      "tus facturas completas: de cada una, su número, cuándo se emitió, el nombre, el NIF, el país y la dirección que lleva, su total, el nombre de su PDF, si el servidor Waitron del local guarda un registro fiscal de ella y cada envío o intento de envío por correo a tus direcciones.",
    use: "Se guarda porque una factura debe identificar a su destinatario y el local debe conservar una copia de cada factura que emite.",
    pdfs: "una copia en PDF de cada una de esas facturas, marcada como copia.",
    covers:
      "Esta copia solo incluye las visitas que ha seleccionado el local. El local puede tener más datos tuyos, como otras visitas, los datos que el personal escribió para una factura en la propia cuenta y los registros de impresión; pídeselos al local.",
    leftOut:
      "En alguna de estas visitas también hay datos, pagos, recibos o facturas que no constan como tuyos. Esta copia no los incluye.",
    origin:
      "El local registró estos datos al recibir la reserva o el pedido, cobrar o enviar el recibo.",
    invoiceOrigin:
      "El personal del local introdujo el nombre, el NIF y la dirección que figuran en cada factura completa cuando se pidió; el resto se registró al emitir y enviar cada factura.",
    taxRecord:
      'De cada factura marcada con "taxRecord": true en invoices.json, el servidor Waitron del local guarda un registro fiscal que envía a la administración tributaria (en España, la Agencia Tributaria); ese registro contiene el nombre y el NIF que figuran en la factura, no la dirección.',
    email:
      "Los recibos y las facturas que se te envían por correo salen a través del servicio de correo que configuró el local.",
    kept: "Nada en el servidor Waitron del local borra ni cambia una factura emitida: el servidor no lo permite.",
    keptEmail:
      "Nada en el servidor Waitron del local borra el registro del envío de un recibo o una factura por correo.",
  },
  "ca-ES": catalanInvoiceCustomer,
  "ca-ES-valencia": {
    ...catalanInvoiceCustomer,
    details:
      "les teues reserves amb els seus pagaments, les comandes, els pagaments en línia i els tiquets que se’t van enviar o es van intentar enviar per correu, amb el nom, el telèfon i el correu que consten en cada un.",
    allergens:
      "El camp allergens conté els al·lèrgens que consten a la teua reserva; una llista buida vol dir que vas dir que no en tens cap, i null vol dir que no hi consta cap resposta.",
    receipts:
      "una còpia en PDF de cada un dels tiquets que se’t van enviar per correu, marcada com a còpia.",
    invoices:
      "les teues factures completes: de cada una, el número, quan es va emetre, el nom, el NIF, el país i l’adreça que hi consten, el total, el nom del PDF, si el servidor Waitron del local en guarda un registre fiscal i cada enviament o intent d’enviament per correu a les teues adreces.",
    pdfs: "una còpia en PDF de cada una d’estes factures, marcada com a còpia.",
    covers:
      "Esta còpia només inclou les visites que el local ha seleccionat. El local pot tindre més dades teues, com ara altres visites, les dades que el personal va escriure per a una factura en el mateix compte i els registres d’impressió; demana-les al local.",
    leftOut:
      "En alguna d’estes visites també hi ha dades, pagaments, tiquets o factures que no consten com a teus. Esta còpia no els inclou.",
    origin:
      "El local va registrar estes dades en rebre la reserva o la comanda, cobrar o enviar el tiquet.",
    taxRecord:
      'De cada factura marcada amb "taxRecord": true en invoices.json, el servidor Waitron del local guarda un registre fiscal que envia a l’administració tributària (a Espanya, l’Agencia Tributaria); este registre conté el nom i el NIF que consten en la factura, no l’adreça.',
    email:
      "Els tiquets i les factures que se t’envien per correu ixen a través del servici de correu que va configurar el local.",
  },
};
