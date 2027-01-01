// Sentences for every alert code, in each language the Dashboard offers or previews. `{name}` slots
// are filled from the alert's params; `AlertMessageTable` in `@waitron/dashboard-kit` lists the slot
// kinds. Kept free of imports so the root guard (`scripts/alert-codes.test.ts`) can load it.

// An open payment incident swallows later detections for the same till and code, so its figures
// are from when it was raised, and a bill payment's alert may stand for more than one payment.
const MORE_EN = " Later checks do not add to this alert while it is open, so there may be more.";
const MORE_ES =
  " Mientras esta alerta esté abierta, las comprobaciones posteriores no la amplían, así que puede haber más.";
const MORE_CA =
  " Les comprovacions posteriors no amplien l’avís mentre està obert. Pot haver-n’hi més.";
const NOT_FIXED_EN = " Marking it handled does not fix it.";
const NOT_FIXED_ES = " Marcarla como resuelta no lo soluciona.";
const NOT_FIXED_CA = " Marcar l’avís com a resolt no resol la incidència.";

const MORE_EU =
  " Abisu hau irekita dagoen bitartean ondorengo egiaztapenek ez dute kasu berririk gehitzen. Baliteke gehiago egotea.";
const NOT_FIXED_EU = " Abisua artatutzat markatzeak ez du arazoa konpontzen.";

const MORE_GL =
  " As comprobacións posteriores non engaden novos casos mentres o aviso está aberto. Pode haber máis.";
const NOT_FIXED_GL = " Marcar o aviso como atendido non resolve o problema.";

const SUBMISSION_DELAYED_WORDS = {
  en: "{count} fiscal record(s) have been waiting {hours} hours to reach the tax agency. If this persists, check that the fiscal certificate is valid.",
  es: "{count} registro(s) fiscal(es) llevan {hours} horas esperando para llegar a la Agencia Tributaria. Si continúa, comprueba que el certificado fiscal sea válido.",
  "eu-ES":
    "Duela {hours} ordutik Zerga Agentziara bidaltzeko zain dauden zerga-erregistroak: {count}. Horrela jarraituz gero, egiaztatu zerga-ziurtagiria indarrean dagoen.",
  "gl-ES":
    "Rexistros fiscais pendentes de enviar á Axencia Tributaria desde hai {hours} horas: {count}. Se a espera continúa, comproba que o certificado fiscal segue sendo válido.",
};

type Words = {
  readonly en: string;
  readonly es: string;
  readonly "gl-ES"?: string;
  readonly "eu-ES"?: string;
  readonly "ca-ES"?: string;
  readonly "ca-ES-valencia"?: string;
};

const RETRY_DELETE_EN =
  " This doesn't stop new backups, and existing backups are safe. This box will try again every day while copying is running. If this message stays, restart this box from Box status.";
const RETRY_DELETE_ES =
  " Esto no detiene las copias nuevas, y las copias que ya tienes están a salvo. Este servidor lo volverá a intentar cada día mientras la copia esté en marcha. Si el mensaje sigue, reinicia este servidor desde Estado del servidor.";
const RETRY_DELETE_EU =
  " Horrek ez ditu kopia berriak eragozten, eta lehengo kopiak seguru daude. Zerbitzari hau egunero saiatuko da berriro kopia martxan dagoen bitartean. Mezuak jarraitzen badu, berrabiarazi zerbitzari hau «Waitron zerbitzariaren egoera» ataletik.";
const RETRY_DELETE_GL =
  " Isto non impide facer novas copias e as que xa tes están a salvo. Este servidor volverá tentalo cada día mentres a copia estea en marcha. Se a mensaxe persiste, reinicia este servidor desde Estado do servidor.";
const RETRY_DELETE_CA =
  " Això no impedeix fer còpies noves i les que ja tens estan segures. Aquest servidor ho tornarà a provar cada dia mentre la còpia estigui en marxa. Si el missatge persisteix, reinicia aquest servidor des d’Estat del servidor.";
const RETRY_DELETE_VA =
  " Això no impedeix fer còpies noves i les que ja tens estan segures. Este servidor ho tornarà a provar cada dia mentre la còpia estiga en marxa. Si el missatge persistix, reinicia este servidor des d’Estat del servidor.";

const KEY_RETRY = {
  en: " This box will try again automatically.",
  es: " Este servidor lo volverá a intentar automáticamente.",
  "eu-ES": " Zerbitzari hau automatikoki saiatuko da berriro.",
  "gl-ES": " Este servidor volverá tentalo automaticamente.",
  "ca-ES": " Aquest servidor ho tornarà a provar automàticament.",
  "ca-ES-valencia": " Este servidor ho tornarà a intentar automàticament.",
};

const COPY_REFUSED: Words = {
  en: "No new changes from this box are reaching it.",
  es: "No le llegan cambios nuevos de este servidor.",
  "eu-ES": "Ez zaio Waitron zerbitzari honetako aldaketa berririk iristen.",
  "gl-ES": "Non chegan cambios novos deste servidor.",
  "ca-ES": "No hi arriben canvis nous d’aquest servidor.",
  "ca-ES-valencia": "No hi arriben canvis nous d’este servidor.",
};

const HOST_SILENT_AFTER_START: Words = {
  en: "It cannot see its internet time, because the part of the box that reads it is not answering, and its clock cannot be corrected from Waitron until that part answers.",
  es: "No puede ver su hora de internet porque la parte del servidor que la lee no responde, y su reloj no se puede corregir desde Waitron hasta que esa parte responda.",
  "eu-ES":
    "Interneteko ordua irakurtzen duen osagaiak ez du erantzuten. Horregatik, Waitron zerbitzariak ezin du ordu hori ikusi, eta osagaiak erantzun arte ezin da erlojua Waitronetik doitu.",
  "gl-ES":
    "O servidor non pode consultar a hora de internet porque o compoñente que a le non responde. Waitron non pode poñer en hora o reloxo ata que responda.",
  "ca-ES":
    "El servidor no pot consultar l’hora d’internet perquè el component que la llegeix no respon. Waitron no pot ajustar el rellotge fins que aquest component respongui.",
  "ca-ES-valencia":
    "El servidor no pot consultar l’hora d’internet perquè el component que la llig no respon. Waitron no pot ajustar el rellotge fins que este component responga.",
};

/** Each receipt document by the variant that marks it, named as Bills and Orders name it. */
const RECEIPT_DOCUMENTS: Readonly<
  Record<string, readonly [string, string, string, string, string]>
> = {
  receipt: ["Receipt", "El ticket", "El tiquet", "O tícket", "Tiketa"],
  receiptCorrection: [
    "Receipt correction",
    "La corrección de ticket",
    "La correcció de tiquet",
    "A corrección de tícket",
    "Tiketaren zuzenketa",
  ],
  receiptCancellation: [
    "Cancellation receipt",
    "El ticket de anulación",
    "El tiquet d’anul·lació",
    "O tícket de anulación",
    "Baliogabetze-tiketa",
  ],
  receiptReplacement: [
    "Replacement receipt correction",
    "La corrección de ticket por sustitución",
    "La correcció de tiquet per substitució",
    "A corrección de tícket por substitución",
    "Tiketaren zuzenketa ordezkapen bidez",
  ],
  receiptCredit: [
    "Credit of a receipt",
    "El abono de un ticket",
    "L’abonament d’un tiquet",
    "O abono dun tícket",
    "Tiketaren abonua",
  ],
};

const receiptVariants = (
  words: (en: string, es: string, ca: string, gl: string, eu: string) => Words,
) =>
  Object.fromEntries(
    Object.entries(RECEIPT_DOCUMENTS).map(([variant, names]) => [
      variant,
      { mode: "replace" as const, ...words(...names) },
    ]),
  );

const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

export const ALERT_MESSAGES: Readonly<
  Record<
    string,
    Words & {
      readonly items?: Words & { readonly param: string };
      readonly one?: Words & { readonly param: string };
      readonly variants?: Readonly<Record<string, Words & { readonly mode: "replace" | "append" }>>;
    }
  >
> = {
  "venue.time_zone_repaired": {
    en: "A manager confirmed the venue time zone: {timeZone:zone}.",
    es: "Un responsable ha confirmado la zona horaria del local: {timeZone:zone}.",
    "ca-ES": "Un responsable ha confirmat el fus horari del local: {timeZone:zone}.",
    "eu-ES": "Arduradun batek lokalaren ordu-eremua berretsi du: {timeZone:zone}.",
    "gl-ES": "Unha persoa responsable confirmou o fuso horario do local: {timeZone:zone}.",
  },
  "job.failing": {
    en: "The box keeps failing at {job:job_name}. It keeps trying by itself.",
    es: "El servidor sigue fallando en {job:job_name}. Lo sigue intentando por sí solo.",
    "ca-ES":
      "Aquesta tasca del servidor falla repetidament: {job:job_name}. El servidor ho continua intentant automàticament.",
    "ca-ES-valencia":
      "Esta tasca del servidor falla repetidament: {job:job_name}. El servidor ho continua intentant automàticament.",
    "eu-ES":
      "Waitron zerbitzariak behin eta berriro huts egiten du zeregin honetan: {job:job_name}. Bere kabuz saiatzen jarraitzen du.",
    "gl-ES":
      "Segue fallando unha tarefa do servidor: {job:job_name}. O servidor téntao de novo automaticamente.",
  },
  "email.not_sending": {
    en: "Some emails have not been sent. The oldest has been waiting for over an hour.",
    es: "Hay correos sin enviar. El más antiguo lleva más de una hora esperando.",
    "ca-ES": "Hi ha correus sense enviar. El més antic fa més d’una hora que espera.",
    "ca-ES-valencia": "Hi ha correus sense enviar. El més antic fa més d’una hora que espera.",
    "eu-ES":
      "Mezu elektroniko batzuk bidali gabe daude. Zaharrenak ordubete baino gehiago darama zain.",
    "gl-ES": "Hai correos sen enviar. O máis antigo leva máis dunha hora agardando.",
  },
  "alert.source_unavailable": {
    en: "One of Waitron's checks could not run. It will try again in a minute.",
    es: "Una de las comprobaciones de Waitron no se ha podido ejecutar. Lo volverá a intentar en un minuto.",
    "ca-ES":
      "Waitron no ha pogut fer una de les comprovacions. Ho tornarà a provar d’aquí a un minut.",
    "ca-ES-valencia":
      "Waitron no ha pogut fer una de les comprovacions. Ho tornarà a provar d’ací a un minut.",
    "eu-ES": "Waitronek ezin izan du egiaztapen bat egin. Minutu barru berriro saiatuko da.",
    "gl-ES": "Non se puido facer unha das comprobacións de Waitron. Tentarase de novo nun minuto.",
  },
  "fiscal.taxpayer_domicile_missing": {
    en: "A full invoice could not be issued because the business's registered address is missing.",
    es: "No se ha podido emitir una factura completa porque falta el domicilio fiscal del negocio.",
    "ca-ES":
      "No s’ha pogut emetre una factura completa perquè falta el domicili fiscal del negoci.",
    "eu-ES": "Ezin izan da faktura osoa jaulki, negozioaren zerga-helbidea falta delako.",
    "gl-ES":
      "Non se puido emitir unha factura completa porque falta o domicilio fiscal do negocio.",
  },
  "station.printer_down": {
    en: "{station}'s printer {printer} has printed nothing since something sent to it got stuck, so {station}'s tickets may not be reaching it. Fix the printer; while {station} is open, closing it on the Prep stations page sends its new work elsewhere (the page shows where).",
    es: "La impresora {printer} de {station} no ha impreso nada desde que se atascó algo que se le envió, así que puede que las comandas de {station} no le lleguen. Arregla la impresora; mientras {station} esté abierta, cerrarla en la página de Estaciones de preparación envía su trabajo nuevo a otro sitio (la página indica adónde).",
    "eu-ES":
      "«{station}» partidako «{printer}» inprimagailuak ez du ezer inprimatu lan bat trabatu zaionetik. Baliteke «{station}» partidako tiketak ez iristea. Konpondu inprimagailua. «{station}» irekita badago eta partiden orrian ixten baduzu, lan berriak orrian adierazitako tokira joango dira.",
    "gl-ES":
      "A impresora {printer} de {station} non volveu imprimir desde que quedou un traballo atrancado. Pode que os tíckets de {station} non cheguen á impresora. Repara a impresora. Se {station} está aberta, ao pechala en «Estacións de preparación» os pedidos novos irán ao destino que indica esa páxina.",
    "ca-ES":
      "La impressora {printer} de {station} no ha tornat a imprimir des que s’hi va encallar una feina. Pot ser que no li arribin les comandes de {station}. Repara la impressora. Si {station} està oberta, tancar-la a Estacions de preparació envia les comandes noves a la destinació que indica la pàgina.",
    "ca-ES-valencia":
      "La impressora {printer} de {station} no ha tornat a imprimir des que s’hi va encallar una faena. Pot ser que no li arriben les comandes de {station}. Repara la impressora. Si {station} està oberta, tancar-la a Estacions de preparació envia les comandes noves a la destinació que indica la pàgina.",
  },
  "station.default_printer_down": {
    en: "{printer}, the printer of the default station {station}, has printed nothing since something sent to it got stuck. The default station cannot be closed: fix the printer, and until then read {station}'s tickets on its station screen or on the till's station view.",
    es: "La impresora {printer} de la estación predeterminada {station} no ha impreso nada desde que se atascó algo que se le envió. La estación predeterminada no se puede cerrar: arregla la impresora y, mientras tanto, consulta las comandas de {station} en su pantalla de estación o en la vista de estación del TPV.",
    "eu-ES":
      "Partida lehenetsiaren («{station}») inprimagailuak («{printer}») ez du ezer inprimatu lan bat trabatu zaionetik. Ezin da partida lehenetsia itxi. Konpondu inprimagailua. Bitartean, irakurri «{station}» partidako tiketak partidaren pantailan edo terminaleko partiden ikuspegian.",
    "gl-ES":
      "A impresora {printer} da estación predeterminada {station} non volveu imprimir desde que quedou un traballo atrancado. A estación predeterminada non se pode pechar. Repara a impresora. Mentres tanto, consulta os tíckets de {station} na pantalla da estación ou na vista da estación do punto de venda.",
    "ca-ES":
      "La impressora {printer} de l’estació predeterminada {station} no ha tornat a imprimir des que s’hi va encallar una feina. L’estació predeterminada no es pot tancar. Repara la impressora i, mentrestant, consulta les comandes de {station} a la pantalla de l’estació o a la vista d’estació de la caixa.",
    "ca-ES-valencia":
      "La impressora {printer} de l’estació predeterminada {station} no ha tornat a imprimir des que s’hi va encallar una faena. L’estació predeterminada no es pot tancar. Repara la impressora i, mentrestant, consulta les comandes de {station} a la pantalla de l’estació o a la vista d’estació de la caixa.",
  },
  "station.no_output": {
    en: "{station} has no printer or station screen in use.",
    es: "{station} no tiene impresora ni pantalla de estación en uso.",
    "eu-ES": "«{station}» partidak ez du inprimagailurik edo partidako pantailarik erabiltzen.",
    "gl-ES": "{station} non ten impresora nin pantalla de estación en uso.",
    "ca-ES": "{station} no té cap impressora ni pantalla d’estació en ús.",
    "ca-ES-valencia": "{station} no té cap impressora ni pantalla d’estació en ús.",
  },
  "station.screens_dark": {
    en: "{station} has dishes waiting and no active kitchen display is controlling it.",
    es: "{station} tiene platos pendientes y ninguna pantalla de cocina activa la controla.",
    "eu-ES":
      "«{station}» partidak platerak ditu zain, eta ez du sukaldeko pantaila aktiborik hura kontrolatzeko.",
    "gl-ES": "{station} ten pratos pendentes e ningunha pantalla de cociña activa os controla.",
    "ca-ES": "{station} té plats pendents i cap pantalla de cuina activa la controla.",
    "ca-ES-valencia": "{station} té plats pendents i cap pantalla de cuina activa la controla.",
  },
  "station.default_screens_dark": {
    en: "{station}, the default station, has dishes waiting and no active kitchen display is controlling it.",
    es: "{station}, la estación predeterminada, tiene platos pendientes y ninguna pantalla de cocina activa la controla.",
    "eu-ES":
      "«{station}» partida lehenetsiak platerak ditu zain, eta ez du sukaldeko pantaila aktiborik hura kontrolatzeko.",
    "gl-ES":
      "{station}, a estación predeterminada, ten pratos pendentes e ningunha pantalla de cociña activa os controla.",
    "ca-ES":
      "{station}, l’estació predeterminada, té plats pendents i cap pantalla de cuina activa la controla.",
    "ca-ES-valencia":
      "{station}, l’estació predeterminada, té plats pendents i cap pantalla de cuina activa la controla.",
  },
  "kitchen_screen.pass_dark": {
    en: "Pass {device} has dishes waiting and has not checked in for over three minutes. Check it; until then, use the till's Pass view.",
    es: "El pase {device} tiene platos pendientes y lleva más de tres minutos sin conectarse. Revísalo; mientras tanto, usa la vista de pase del TPV.",
    "eu-ES":
      "«{device}» paseak platerak ditu zain eta hiru minutu baino gehiago daramatza seinalerik eman gabe. Egiaztatu gailua. Bitartean, erabili terminaleko pasearen ikuspegia.",
    "gl-ES":
      "O pase {device} ten pratos pendentes e leva máis de tres minutos sen se conectar. Revísao. Mentres tanto, usa a vista do pase do punto de venda.",
    "ca-ES":
      "El passe {device} té plats pendents i fa més de tres minuts que no es connecta. Revisa’l. Mentrestant, fes servir la vista del passe de la caixa.",
    "ca-ES-valencia":
      "El passe {device} té plats pendents i fa més de tres minuts que no es connecta. Revisa’l. Mentrestant, usa la vista del passe de la caixa.",
  },
  "kitchen_screen.pass_monitor_dark": {
    en: "Pass display (view only) {device} has dishes waiting and has not checked in for over three minutes. Check it; until then, use the till's Pass view.",
    es: "La pantalla de pase (solo lectura) {device} tiene platos pendientes y lleva más de tres minutos sin conectarse. Revísala; mientras tanto, usa la vista de pase del TPV.",
    "eu-ES":
      "«{device}» pase-pantailak (ikusteko soilik) platerak ditu zain eta hiru minutu baino gehiago daramatza seinalerik eman gabe. Egiaztatu gailua. Bitartean, erabili terminaleko pasearen ikuspegia.",
    "gl-ES":
      "A pantalla do pase (só lectura) {device} ten pratos pendentes e leva máis de tres minutos sen se conectar. Revísaa. Mentres tanto, usa a vista do pase do punto de venda.",
    "ca-ES":
      "La pantalla del passe (només consulta) {device} té plats pendents i fa més de tres minuts que no es connecta. Revisa-la. Mentrestant, fes servir la vista del passe de la caixa.",
    "ca-ES-valencia":
      "La pantalla del passe (només consulta) {device} té plats pendents i fa més de tres minuts que no es connecta. Revisa-la. Mentrestant, usa la vista del passe de la caixa.",
  },
  "handover.payment_difference": {
    en: "The boxes recorded different payments after a switch.",
    es: "Los servidores registraron pagos distintos tras un traspaso.",
    "ca-ES": "Els servidors han registrat pagaments diferents després d’un traspàs.",
    "ca-ES-valencia": "Els servidors han registrat pagaments diferents després d’un traspàs.",
    "eu-ES":
      "Waitron zerbitzaria aldatu ondoren, zerbitzariek ordainketa desberdinak erregistratu zituzten.",
    "gl-ES": "Os servidores rexistraron pagamentos distintos tras un traspaso.",
  },
  "handover.return_stopped": {
    en: "This box could not take in invoices that {box} is returning. The tax agency may not have them.",
    es: "Este servidor no pudo recibir facturas que está devolviendo {box}. Puede que la Agencia Tributaria no las tenga.",
    "ca-ES":
      "Aquest servidor no ha pogut rebre factures que està retornant {box}. Pot ser que l’Agència Tributària no les tingui.",
    "ca-ES-valencia":
      "Este servidor no ha pogut rebre factures que està retornant {box}. Pot ser que l’Agència Tributària no les tinga.",
    "eu-ES":
      "Waitron zerbitzari honek ezin izan ditu jaso {box} itzultzen ari den fakturak. Baliteke Zerga Agentziak ez izatea.",
    "gl-ES":
      "Este servidor non puido recibir facturas que está a devolver {box}. Pode que a Axencia Tributaria non as teña.",
    variants: {
      clock: {
        mode: "append",
        en: "They are dated later than the time on this box.",
        es: "Tienen una fecha posterior a la hora de este servidor.",
        "ca-ES": "Tenen una data posterior a l’hora d’aquest servidor.",
        "ca-ES-valencia": "Tenen una data posterior a l’hora d’este servidor.",
        "eu-ES": "Zerbitzari honen ordua baino geroagoko data dute.",
        "gl-ES": "Teñen unha data posterior á hora deste servidor.",
      },
      payment: {
        mode: "replace",
        en: "This box is still missing a payment on {document:returned_document}, recorded on {box}. It has that box's invoices.",
        es: "A este servidor aún le falta un pago {document:returned_document}, registrado en {box}. Sí tiene las facturas de ese servidor.",
        "ca-ES":
          "A aquest servidor encara li falta un pagament {document:returned_document}, registrat a {box}. Sí que té les factures d’aquell servidor.",
        "ca-ES-valencia":
          "A este servidor encara li falta un pagament {document:returned_document}, registrat en {box}. Sí que té les factures d’aquell servidor.",
        "eu-ES":
          "Waitron zerbitzari honi {document:returned_document} ordainketa bat falta zaio oraindik, {box} zerbitzarian erregistratua. Zerbitzari haren fakturak baditu.",
        "gl-ES":
          "A este servidor aínda lle falta un pagamento {document:returned_document}, rexistrado en {box}. Si ten as facturas dese servidor.",
      },
      differs: {
        mode: "append",
        en: "The two boxes hold different records of the same bill.",
        es: "Los dos servidores tienen registros distintos de una misma cuenta.",
        "ca-ES": "Els dos servidors tenen registres diferents d’un mateix compte.",
        "eu-ES": "Bi Waitron zerbitzariek erregistro desberdinak dituzte kontu berari buruz.",
        "gl-ES": "Os dous servidores teñen rexistros distintos dunha mesma conta.",
      },
      hours: {
        mode: "replace",
        en: "This box could not take in all the working hours and other records that {box} is returning. It has that box's invoices.",
        es: "Este servidor no pudo recibir todas las horas trabajadas y otros registros que está devolviendo {box}. Sí tiene sus facturas.",
        "ca-ES":
          "Aquest servidor no ha pogut rebre totes les hores treballades i altres registres que està retornant {box}. Sí que en té les factures.",
        "ca-ES-valencia":
          "Este servidor no ha pogut rebre totes les hores treballades i altres registres que està retornant {box}. Sí que en té les factures.",
        "eu-ES":
          "Waitron zerbitzari honek ezin izan ditu jaso {box} itzultzen ari den lanordu eta bestelako erregistro guztiak. Haren fakturak baditu.",
        "gl-ES":
          "Este servidor non puido recibir todas as horas traballadas e outros rexistros que está a devolver {box}. Si ten as súas facturas.",
      },
    },
  },
  "backup.destination_overdue": {
    en: "Backups {destination:backup_destination} are overdue.",
    es: "Las copias de seguridad {destination:backup_destination} están atrasadas.",
    "eu-ES": "Atzeratuta daude {destination:backup_destination} bidaltzeko segurtasun-kopiak.",
    "gl-ES": "As copias de seguridade {destination:backup_destination} van con atraso.",
    "ca-ES": "Les còpies de seguretat {destination:backup_destination} van amb retard.",
    variants: {
      unchecked: {
        mode: "replace",
        en: "Backups {destination:backup_destination} couldn't be checked.",
        es: "No se han podido comprobar las copias de seguridad {destination:backup_destination}.",
        "eu-ES":
          "Ezin izan dira egiaztatu {destination:backup_destination} bidalitako segurtasun-kopiak.",
        "gl-ES":
          "Non se puideron comprobar as copias de seguridade {destination:backup_destination}.",
        "ca-ES":
          "No s’han pogut comprovar les còpies de seguretat {destination:backup_destination}.",
      },
      noneYet: {
        mode: "replace",
        en: "No backup {destination:backup_destination} yet.",
        es: "Todavía no hay copias de seguridad {destination:backup_destination}.",
        "eu-ES": "Oraindik ez da segurtasun-kopiarik bidali {destination:backup_destination}.",
        "gl-ES": "Aínda non hai copias de seguridade {destination:backup_destination}.",
        "ca-ES": "Encara no hi ha còpies de seguretat {destination:backup_destination}.",
      },
      cloudEnded: {
        mode: "replace",
        en: "This box is no longer connected to Waitron Cloud.",
        es: "Este servidor ya no está conectado a Waitron Cloud.",
        "eu-ES": "Waitron zerbitzari hau jada ez dago Waitron Cloudera konektatuta.",
        "gl-ES": "Este servidor xa non está conectado a Waitron Cloud.",
        "ca-ES": "Aquest servidor ja no està connectat a Waitron Cloud.",
        "ca-ES-valencia": "Este servidor ja no està connectat a Waitron Cloud.",
      },
    },
  },
  "backup.destination_failed": {
    en: "The last backup {destination:backup_destination} failed.",
    es: "La última copia de seguridad {destination:backup_destination} ha fallado.",
    "eu-ES": "Huts egin du azken segurtasun-kopia {destination:backup_destination} bidaltzeak.",
    "gl-ES": "Fallou a última copia de seguridade {destination:backup_destination}.",
    "ca-ES": "Ha fallat l’última còpia de seguretat {destination:backup_destination}.",
  },
  "backup.run_stopped": {
    en: "The last backup failed before it was saved. This backup wasn't saved to any destination. Existing backups aren't affected. {errorCode:backup_stop}",
    es: "La última copia de seguridad ha fallado antes de guardarse. Esta copia no se ha guardado en ningún destino. Las copias que ya tienes no se ven afectadas. {errorCode:backup_stop}",
    "eu-ES":
      "Azken segurtasun-kopiak huts egin du gorde aurretik. Kopia hau ez da inongo helmugatan gorde. Lehendik dauden kopiei ez die eragin. {errorCode:backup_stop}",
    "gl-ES":
      "A última copia de seguridade fallou antes de gardarse. Esta copia non se gardou en ningún destino. As copias que xa tes non se ven afectadas. {errorCode:backup_stop}",
    "ca-ES":
      "L’última còpia de seguretat ha fallat abans de desar-se. Aquesta còpia no s’ha desat en cap destinació. Les còpies que ja tens no es veuen afectades. {errorCode:backup_stop}",
    "ca-ES-valencia":
      "L’última còpia de seguretat ha fallat abans de guardar-se. Esta còpia no s’ha guardat en cap destinació. Les còpies que ja tens no es veuen afectades. {errorCode:backup_stop}",
    variants: {
      spaceLow: {
        mode: "replace",
        en: "The last backup wasn't saved because this box's disk is too full. This backup needed {neededBytes:bytes} of free disk space, but only {availableBytes:bytes} was free. Free up space on this box's disk. Backups will restart automatically at the next scheduled time.",
        es: "La última copia de seguridad no se ha guardado porque el disco de este servidor está demasiado lleno. Esta copia necesitaba {neededBytes:bytes} libres en el disco, pero solo había {availableBytes:bytes}. Libera espacio en el disco de este servidor. Las copias se reanudarán automáticamente a la próxima hora programada.",
        "eu-ES":
          "Azken segurtasun-kopia ez da gorde zerbitzari honen diskoa beteegia dagoelako. Kopia honek {neededBytes:bytes} behar zituen libre diskoan, baina {availableBytes:bytes} baino ez zeuden libre. Askatu lekua zerbitzari honen diskoan. Segurtasun-kopiak automatikoki berrabiaraziko dira programatutako hurrengo orduan.",
        "gl-ES":
          "A última copia de seguridade non se gardou porque o disco deste servidor está demasiado cheo. Esta copia precisaba {neededBytes:bytes} libres no disco, pero só había {availableBytes:bytes}. Libera espazo no disco deste servidor. As copias retomaranse automaticamente á seguinte hora programada.",
        "ca-ES":
          "L’última còpia de seguretat no s’ha desat perquè el disc d’aquest servidor és massa ple. A la còpia li calien {neededBytes:bytes} lliures al disc, però només n’hi havia {availableBytes:bytes}. Allibera espai al disc d’aquest servidor. Les còpies es reprendran automàticament a la pròxima hora programada.",
        "ca-ES-valencia":
          "L’última còpia de seguretat no s’ha guardat perquè el disc d’este servidor està massa ple. A la còpia li calien {neededBytes:bytes} lliures al disc, però només n’hi havia {availableBytes:bytes}. Allibera espai al disc d’este servidor. Les còpies es reprendran automàticament a la pròxima hora programada.",
      },
    },
  },
  "start.shutdown_paused": {
    en: "The final backup check failed during shutdown.",
    es: "Falló la comprobación de la última copia durante el apagado.",
    "eu-ES": "Itzaltzean, segurtasun-kopiaren azken egiaztapenak huts egin du.",
    "gl-ES": "Fallou a comprobación da última copia de seguridade durante o apagado.",
    "ca-ES": "Ha fallat la comprovació de l’última còpia mentre s’apagava el servidor.",
  },
  "start.shutdown_upload_stalled": {
    en: "The final backup upload timed out.",
    es: "Se agotó el tiempo de espera al enviar la última copia de seguridad.",
    "eu-ES": "Azken segurtasun-kopia igotzeko denbora agortu da.",
    "gl-ES": "O envío da última copia de seguridade superou o tempo de espera.",
    "ca-ES": "S’ha esgotat el temps d’espera en enviar l’última còpia de seguretat.",
  },
  "start.unplanned_stop": {
    en: "The box stopped without warning.",
    es: "El servidor se detuvo sin aviso.",
    "eu-ES": "Waitron zerbitzaria ustekabean gelditu da.",
    "gl-ES": "O servidor detívose sen aviso.",
    "ca-ES": "El servidor es va aturar sense avís.",
    "ca-ES-valencia": "El servidor es va parar sense avís.",
  },
  "start.selling_unconfirmed": {
    en: "The box started without confirming that it was still the main box.",
    es: "El servidor arrancó sin confirmar que seguía siendo el principal.",
    "eu-ES": "Waitron zerbitzaria abiatu da oraindik zerbitzari nagusia den egiaztatu gabe.",
    "gl-ES": "O servidor arrancou sen confirmar que seguía sendo o principal.",
    "ca-ES": "El servidor s’ha engegat sense confirmar que encara era el principal.",
    "ca-ES-valencia": "El servidor ha arrancat sense confirmar que encara era el principal.",
  },
  "start.replaced": {
    en: "This box has been replaced. Leave it switched off.",
    es: "Este servidor se ha sustituido. Déjalo apagado.",
    "eu-ES": "Beste Waitron zerbitzari batek ordeztu du hau. Utzi hau itzalita.",
    "gl-ES": "Este servidor foi substituído. Déixao apagado.",
    "ca-ES": "Aquest servidor s’ha substituït. Deixa’l apagat.",
    "ca-ES-valencia": "Este servidor s’ha substituït. Deixa’l apagat.",
  },
  "backup.archives_deleted": {
    en: "Low disk space: the box deleted its {count} oldest backups ({date:date}).",
    es: "Poco espacio en disco: el servidor borró sus {count} copias más antiguas ({date:date}).",
    "eu-ES":
      "Diskoan leku gutxi zegoenez, Waitron zerbitzariak {count} segurtasun-kopia zaharrenak ezabatu ditu ({date:date}).",
    "gl-ES":
      "Por falta de espazo no disco, o servidor eliminou as {count} copias de seguridade máis antigas ({date:date}).",
    "ca-ES":
      "Poc espai al disc: el servidor ha esborrat les {count} còpies més antigues ({date:date}).",
    one: {
      param: "count",
      en: "Low disk space: the box deleted its oldest backup ({date:date}).",
      es: "Poco espacio en disco: el servidor borró su copia de seguridad más antigua ({date:date}).",
      "eu-ES":
        "Diskoan leku gutxi zegoenez, Waitron zerbitzariak segurtasun-kopia zaharrena ezabatu du ({date:date}).",
      "gl-ES":
        "Por falta de espazo no disco, o servidor eliminou a copia de seguridade máis antiga ({date:date}).",
      "ca-ES":
        "Poc espai al disc: el servidor ha esborrat la còpia de seguretat més antiga ({date:date}).",
    },
    variants: {
      severalDays: {
        mode: "replace",
        en: "Low disk space: the box deleted its {count} oldest backups ({date:date} to {lastDate:date}).",
        es: "Poco espacio en disco: el servidor borró sus {count} copias más antiguas (del {date:date} al {lastDate:date}).",
        "eu-ES":
          "Diskoan leku gutxi zegoenez, Waitron zerbitzariak {count} segurtasun-kopia zaharrenak ezabatu ditu ({date:date} – {lastDate:date}).",
        "gl-ES":
          "Por falta de espazo no disco, o servidor eliminou as {count} copias de seguridade máis antigas (do {date:date} ao {lastDate:date}).",
        "ca-ES":
          "Poc espai al disc: el servidor ha esborrat les {count} còpies més antigues (entre {date:date} i {lastDate:date}).",
      },
    },
  },
  "backup.disabled": {
    en: "No copy of your data is being kept: there are no scheduled backups, and the live backup is off or not up to date.",
    es: "No se está guardando ninguna copia de tus datos: no hay copias de seguridad programadas, y la copia en directo está desactivada o no está al día.",
    "eu-ES":
      "Ez da zure datuen kopiarik gordetzen. Ez dago segurtasun-kopia programaturik eta zuzeneko kopia desaktibatuta edo eguneratu gabe dago.",
    "gl-ES":
      "Non se está a gardar ningunha copia dos teus datos. Non hai copias de seguridade programadas e a copia en directo está desactivada ou sen actualizar.",
    "ca-ES":
      "No es desa cap còpia de les teves dades: no hi ha còpies de seguretat programades i la còpia en directe està desactivada o no està al dia.",
    "ca-ES-valencia":
      "No es guarda cap còpia de les teues dades: no hi ha còpies de seguretat programades i la còpia en directe està desactivada o no està al dia.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "No up-to-date copy of your data is being kept: there are no scheduled backups, and the spare box is not receiving the restaurant's data.",
        es: "No se está guardando ninguna copia al día de tus datos: no hay copias de seguridad programadas, y el servidor de reserva no está recibiendo los datos del restaurante.",
        "eu-ES":
          "Ez da zure datuen kopia eguneraturik gordetzen. Ez dago segurtasun-kopia programaturik eta ordezko Waitron zerbitzariak ez ditu jatetxeko datuak jasotzen.",
        "gl-ES":
          "Non se está a gardar ningunha copia actualizada dos teus datos. Non hai copias de seguridade programadas e o servidor de reserva non recibe os datos do local.",
        "ca-ES":
          "No es desa cap còpia al dia de les teves dades: no hi ha còpies de seguretat programades i el servidor de reserva no rep les dades del restaurant.",
        "ca-ES-valencia":
          "No es guarda cap còpia al dia de les teues dades: no hi ha còpies de seguretat programades i el servidor de reserva no rep les dades del restaurant.",
      },
    },
  },
  "backup.archive_settings_unusable": {
    en: "Scheduled backups are off because this box couldn't use the saved settings. Existing backups aren't affected. Check the scheduled backup settings and turn backups on again.",
    es: "Las copias programadas están desactivadas porque este servidor no ha podido usar los ajustes guardados. Las copias que ya tienes no se ven afectadas. Revisa los ajustes de las copias programadas y vuelve a activarlas.",
    "ca-ES":
      "Les còpies programades estan desactivades perquè aquest servidor no ha pogut fer servir els ajustos desats. Les còpies que ja tens no es veuen afectades. Revisa els ajustos de les còpies programades i torna a activar-les.",
    "ca-ES-valencia":
      "Les còpies programades estan desactivades perquè este servidor no ha pogut utilitzar els ajustos guardats. Les còpies que ja tens no es veuen afectades. Revisa els ajustos de les còpies programades i torna a activar-les.",
    "gl-ES":
      "As copias de seguridade programadas están desactivadas porque este servidor non puido usar os axustes gardados. As copias que xa tes non se ven afectadas. Revisa os axustes das copias programadas e volve activalas.",
    "eu-ES":
      "Programatutako segurtasun-kopiak desaktibatuta daude zerbitzari honek ezin izan dituelako gordetako ezarpenak erabili. Lehendik dituzun segurtasun-kopiek ez dute aldaketarik izan. Egiaztatu programatutako kopien ezarpenak eta aktibatu berriro kopiak.",
  },
  "backup.stream_behind": {
    en: "The live backup is {minutes} minutes behind. The latest changes on this box, including sales, may not be in the live backup yet. The live backup will catch up automatically. If the delay keeps growing, check this box's internet connection.",
    es: "La copia en directo lleva {minutes} minutos de retraso. Puede que los últimos cambios de este servidor, ventas incluidas, aún no estén en la copia en directo. La copia en directo se pondrá al día automáticamente. Si el retraso sigue creciendo, comprueba la conexión a internet de este servidor.",
    "eu-ES":
      "Zuzeneko kopiak {minutes} minutuko atzerapena du. Baliteke zerbitzari honetako azken aldaketak, salmentak barne, oraindik zuzeneko kopian ez egotea. Zuzeneko kopia automatikoki eguneratuko da. Atzerapena handitzen jarraitzen badu, egiaztatu zerbitzari honen Interneteko konexioa.",
    "gl-ES":
      "A copia en directo leva {minutes} minutos de atraso. Pode que os últimos cambios deste servidor, incluídas as vendas, aínda non estean na copia en directo. A copia en directo poñerase ao día automaticamente. Se o atraso segue a medrar, comproba a conexión a internet deste servidor.",
    "ca-ES":
      "La còpia en directe porta {minutes} minuts de retard. Pot ser que els últims canvis d’aquest servidor, incloses les vendes, encara no siguin a la còpia en directe. La còpia en directe es posarà al dia automàticament. Si el retard continua augmentant, comprova la connexió a internet d’aquest servidor.",
    "ca-ES-valencia":
      "La còpia en directe porta {minutes} minuts de retard. Pot ser que els últims canvis d’este servidor, incloses les vendes, encara no estiguen en la còpia en directe. La còpia en directe es posarà al dia automàticament. Si el retard continua augmentant, comprova la connexió a internet d’este servidor.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "The copy on the spare box is {seconds} seconds behind while {phase:spare_copy_phase}. Sales continue.",
        es: "La copia en el servidor de reserva lleva {seconds} segundos de retraso mientras {phase:spare_copy_phase}. Las ventas continúan.",
        "eu-ES":
          "Ordezko Waitron zerbitzariko kopiak {seconds} segundoko atzerapena du. Une honetan, {phase:spare_copy_phase}. Salmentek aurrera jarraitzen dute.",
        "gl-ES":
          "A copia no servidor de reserva leva {seconds} segundos de atraso mentres {phase:spare_copy_phase}. As vendas continúan.",
        "ca-ES":
          "La còpia al servidor de reserva porta {seconds} segons de retard mentre {phase:spare_copy_phase}. Les vendes continuen.",
      },
    },
  },
  "backup.stream_retention_blocked": {
    en: "Old live backups couldn't be deleted from the backup location." + RETRY_DELETE_EN,
    es:
      "No se han podido borrar las copias en directo antiguas de la ubicación de la copia de seguridad." +
      RETRY_DELETE_ES,
    "eu-ES":
      "Ezin izan dira zuzeneko kopia zaharrak ezabatu segurtasun-kopien kokapenetik." +
      RETRY_DELETE_EU,
    "gl-ES":
      "Non se puideron borrar as copias en directo antigas da localización das copias de seguridade." +
      RETRY_DELETE_GL,
    "ca-ES":
      "No s’han pogut esborrar les còpies en directe antigues de la ubicació de la còpia de seguretat." +
      RETRY_DELETE_CA,
    "ca-ES-valencia":
      "No s’han pogut esborrar les còpies en directe antigues de la ubicació de la còpia de seguretat." +
      RETRY_DELETE_VA,
    variants: {
      toCloud: {
        mode: "replace",
        en: "Old live backups couldn't be deleted from Waitron Cloud." + RETRY_DELETE_EN,
        es:
          "No se han podido borrar las copias en directo antiguas de Waitron Cloud." +
          RETRY_DELETE_ES,
        "eu-ES":
          "Ezin izan dira zuzeneko kopia zaharrak ezabatu Waitron Cloudetik." + RETRY_DELETE_EU,
        "gl-ES":
          "Non se puideron borrar as copias en directo antigas de Waitron Cloud." + RETRY_DELETE_GL,
        "ca-ES":
          "No s’han pogut esborrar les còpies en directe antigues de Waitron Cloud." +
          RETRY_DELETE_CA,
        "ca-ES-valencia":
          "No s’han pogut esborrar les còpies en directe antigues de Waitron Cloud." +
          RETRY_DELETE_VA,
      },
      toSpare: {
        mode: "replace",
        en: "Old copies couldn't be deleted from the spare box." + RETRY_DELETE_EN,
        es:
          "No se han podido borrar las copias antiguas del servidor de reserva." + RETRY_DELETE_ES,
        "eu-ES":
          "Ezin izan dira kopia zaharrak ezabatu ordezko Waitron zerbitzaritik." + RETRY_DELETE_EU,
        "gl-ES":
          "Non se puideron borrar as copias antigas do servidor de reserva." + RETRY_DELETE_GL,
        "ca-ES":
          "No s’han pogut esborrar les còpies antigues del servidor de reserva." + RETRY_DELETE_CA,
        "ca-ES-valencia":
          "No s’han pogut esborrar les còpies antigues del servidor de reserva." + RETRY_DELETE_VA,
      },
    },
  },
  "backup.stream_paused": {
    en: "The live backup is paused. Live backups have been paused to prevent this box's disk from filling up. Ensure that both this box and the backup location are online. Live backups will restart automatically.",
    es: "La copia en directo está en pausa. Las copias en directo se han pausado para evitar que se llene el disco de este servidor. Comprueba que tanto este servidor como la ubicación estén en línea. Las copias en directo se reanudarán automáticamente.",
    "eu-ES":
      "Zuzeneko kopia etenda dago. Zuzeneko kopiak eten dira zerbitzari honen diskoa bete ez dadin. Egiaztatu zerbitzari hau eta segurtasun-kopien kokapena linean daudela. Zuzeneko kopiak automatikoki berrabiaraziko dira.",
    "gl-ES":
      "A copia en directo está en pausa. As copias en directo puxéronse en pausa para evitar que se encha o disco deste servidor. Comproba que tanto este servidor como a localización das copias de seguridade estean en liña. As copias en directo retomaranse automaticamente.",
    "ca-ES":
      "La còpia en directe està en pausa. Les còpies en directe s’han posat en pausa per evitar que s’ompli el disc d’aquest servidor. Comprova que tant aquest servidor com la ubicació de la còpia de seguretat estiguin en línia. Les còpies en directe es reprendran automàticament.",
    "ca-ES-valencia":
      "La còpia en directe està en pausa. Les còpies en directe s’han posat en pausa per a evitar que s’òmpliga el disc d’este servidor. Comprova que tant este servidor com la ubicació de la còpia de seguretat estiguen en línia. Les còpies en directe es reprendran automàticament.",
    variants: {
      toCloud: {
        mode: "replace",
        en: "The live backup is paused. Live backups to Waitron Cloud have been paused to prevent this box's disk from filling up. Ensure that this box is online. Live backups will restart automatically.",
        es: "La copia en directo está en pausa. Las copias en directo en Waitron Cloud se han pausado para evitar que se llene el disco de este servidor. Comprueba que este servidor esté en línea. Las copias en directo se reanudarán automáticamente.",
        "eu-ES":
          "Zuzeneko kopia etenda dago. Waitron Cloudeko zuzeneko kopiak eten dira zerbitzari honen diskoa bete ez dadin. Egiaztatu zerbitzari hau linean dagoela. Zuzeneko kopiak automatikoki berrabiaraziko dira.",
        "gl-ES":
          "A copia en directo está en pausa. As copias en directo en Waitron Cloud puxéronse en pausa para evitar que se encha o disco deste servidor. Comproba que este servidor estea en liña. As copias en directo retomaranse automaticamente.",
        "ca-ES":
          "La còpia en directe està en pausa. Les còpies en directe a Waitron Cloud s’han posat en pausa per evitar que s’ompli el disc d’aquest servidor. Comprova que aquest servidor estigui en línia. Les còpies en directe es reprendran automàticament.",
        "ca-ES-valencia":
          "La còpia en directe està en pausa. Les còpies en directe en Waitron Cloud s’han posat en pausa per a evitar que s’òmpliga el disc d’este servidor. Comprova que este servidor estiga en línia. Les còpies en directe es reprendran automàticament.",
      },
      toSpare: {
        mode: "replace",
        en: "The copy to the spare box is paused. Copying has been paused to prevent this box's disk from filling up. Ensure that both boxes are on and connected to the network. Copying will restart automatically.",
        es: "La copia en el servidor de reserva está en pausa. La copia se ha pausado para evitar que se llene el disco de este servidor. Comprueba que los dos servidores estén encendidos y conectados a la red. La copia se reanudará automáticamente.",
        "eu-ES":
          "Ordezko Waitron zerbitzarirako kopia etenda dago. Kopiatzea eten da zerbitzari honen diskoa bete ez dadin. Egiaztatu bi zerbitzariak piztuta eta sarera konektatuta daudela. Kopiatzea automatikoki berrabiaraziko da.",
        "gl-ES":
          "A copia no servidor de reserva está en pausa. A copia púxose en pausa para evitar que se encha o disco deste servidor. Comproba que os dous servidores estean acendidos e conectados á rede. A copia retomarase automaticamente.",
        "ca-ES":
          "La còpia al servidor de reserva està en pausa. La còpia s’ha posat en pausa per evitar que s’ompli el disc d’aquest servidor. Comprova que tots dos servidors estiguin encesos i connectats a la xarxa. La còpia es reprendrà automàticament.",
        "ca-ES-valencia":
          "La còpia al servidor de reserva està en pausa. La còpia s’ha posat en pausa per a evitar que s’òmpliga el disc d’este servidor. Comprova que els dos servidors estiguen encesos i connectats a la xarxa. La còpia es reprendrà automàticament.",
      },
    },
  },
  "backup.stream_refused": {
    en: "This box has stopped its live backup. {reason:bucket_copy_refusal}",
    es: "Este servidor ha detenido su copia en directo. {reason:bucket_copy_refusal}",
    "eu-ES": "Zerbitzari honek zuzeneko kopia gelditu du. {reason:bucket_copy_refusal}",
    "gl-ES": "Este servidor detivo a súa copia en directo. {reason:bucket_copy_refusal}",
    "ca-ES": "Aquest servidor ha aturat la còpia en directe. {reason:bucket_copy_refusal}",
    "ca-ES-valencia": "Este servidor ha aturat la còpia en directe. {reason:bucket_copy_refusal}",
    variants: {
      toCloud: {
        mode: "replace",
        en: "This box has stopped its live backup. Another box may have saved a file to this venue's live backup in Waitron Cloud. Live backups on this box have been paused to avoid overwriting the other box's files. If this box still serves your venue, configure a different backup location with Change location in Live backup.",
        es: "Este servidor ha detenido su copia en directo. Puede que otro servidor haya guardado un archivo en la copia en directo de este local en Waitron Cloud. Las copias en directo de este servidor se han pausado para no sobrescribir los archivos del otro. Si este servidor sigue atendiendo el local, configura otra ubicación con «Cambiar la ubicación» en Copia en directo.",
        "eu-ES":
          "Zerbitzari honek zuzeneko kopia gelditu du. Baliteke beste zerbitzari batek fitxategi bat gorde izana lokal honetako zuzeneko kopian Waitron Cloud zerbitzuan. Zerbitzari honetako zuzeneko kopiak eten dira, beste zerbitzariaren fitxategiak ez gainidazteko. Lokal honi zerbitzari honek ematen badio oraindik zerbitzua, konfiguratu beste kokapen bat «Zuzeneko kopia» ataleko «Aldatu kokapena» erabiliz.",
        "gl-ES":
          "Este servidor detivo a súa copia en directo. Pode que outro servidor gardase un ficheiro na copia en directo deste local en Waitron Cloud. As copias en directo deste servidor puxéronse en pausa para non sobrescribir os ficheiros do outro. Se este servidor segue atendendo o local, configura outra localización con «Cambia a localización» en Copia en directo.",
        "ca-ES":
          "Aquest servidor ha aturat la còpia en directe. Pot ser que un altre servidor hagi desat un fitxer a la còpia en directe d’aquest local a Waitron Cloud. Les còpies en directe d’aquest servidor s’han posat en pausa per no sobreescriure els fitxers de l’altre. Si aquest servidor encara dona servei al local, configura una altra ubicació amb «Canvia la ubicació» a Còpia en directe.",
        "ca-ES-valencia":
          "Este servidor ha aturat la còpia en directe. Pot ser que un altre servidor haja guardat un fitxer a la còpia en directe d’este local a Waitron Cloud. Les còpies en directe d’este servidor s’han posat en pausa per no sobreescriure els fitxers de l’altre. Si este servidor encara dona servei al local, configura una altra ubicació amb «Canvia la ubicació» a Còpia en directe.",
      },
      toSpare: {
        mode: "replace",
        en: "This box has stopped copying to the spare box. {reason:standby_copy_refusal}",
        es: "Este servidor ha dejado de copiar en el servidor de reserva. {reason:standby_copy_refusal}",
        "eu-ES":
          "Zerbitzari honek ordezko zerbitzarian kopiatzeari utzi dio. {reason:standby_copy_refusal}",
        "gl-ES":
          "Este servidor deixou de copiar no servidor de reserva. {reason:standby_copy_refusal}",
        "ca-ES":
          "Aquest servidor ha deixat de copiar al servidor de reserva. {reason:standby_copy_refusal}",
        "ca-ES-valencia":
          "Este servidor ha deixat de copiar al servidor de reserva. {reason:standby_copy_refusal}",
      },
    },
  },
  "backup.stream_settings_unusable": {
    en: "{reason:bucket_copy_settings}",
    es: "{reason:bucket_copy_settings}",
    "eu-ES": "{reason:bucket_copy_settings}",
    "gl-ES": "{reason:bucket_copy_settings}",
    "ca-ES": "{reason:bucket_copy_settings}",
    variants: {
      toCloud: {
        mode: "replace",
        en: "The live backup has not started. This box couldn't use the live backup settings it received from Waitron Cloud, so new changes aren't being saved there. You can keep selling.",
        es: "La copia en directo no se ha iniciado. Este servidor no ha podido usar los ajustes de la copia en directo que ha recibido de Waitron Cloud, así que los cambios nuevos no se están guardando allí. Puedes seguir vendiendo.",
        "eu-ES":
          "Zuzeneko kopia ez da hasi. Zerbitzari honek ezin izan ditu Waitron Cloud zerbitzutik jasotako zuzeneko kopiaren ezarpenak erabili. Horregatik, aldaketa berriak ez dira han gordetzen ari. Saltzen jarrai dezakezu.",
        "gl-ES":
          "A copia en directo non se iniciou. Este servidor non puido usar os axustes da copia en directo que recibiu de Waitron Cloud, polo que os cambios novos non se están a gardar alí. Podes seguir vendendo.",
        "ca-ES":
          "La còpia en directe no s’ha iniciat. Aquest servidor no ha pogut fer servir els ajustos de la còpia en directe que ha rebut de Waitron Cloud, de manera que els canvis nous no s’hi estan desant. Pots continuar venent.",
        "ca-ES-valencia":
          "La còpia en directe no s’ha iniciat. Este servidor no ha pogut usar els ajustos de la còpia en directe que ha rebut de Waitron Cloud, de manera que els canvis nous no s’hi estan guardant. Pots continuar venent.",
      },
      toSpare: {
        mode: "replace",
        en: "The copy to the spare box has not started. This box couldn't use its own settings for copying to the spare box. You can keep selling, but new changes aren't being saved to the spare box. Restarting this box won't fix this.",
        es: "La copia en el servidor de reserva no se ha iniciado. Este servidor no ha podido usar sus propios ajustes para copiar en el servidor de reserva. Puedes seguir vendiendo, pero los cambios nuevos no se están guardando en el servidor de reserva. Reiniciar este servidor no lo arreglará.",
        "eu-ES":
          "Ordezko Waitron zerbitzarirako kopia ez da hasi. Zerbitzari honek ezin izan ditu ordezko zerbitzarian kopiatzeko bere ezarpenak erabili. Saltzen jarrai dezakezu, baina aldaketa berriak ez dira ordezko zerbitzarian gordetzen ari. Zerbitzari hau berrabiarazteak ez du arazoa konponduko.",
        "gl-ES":
          "A copia no servidor de reserva non se iniciou. Este servidor non puido usar os seus propios axustes para copiar no servidor de reserva. Podes seguir vendendo, pero os cambios novos non se están a gardar no servidor de reserva. Reiniciar este servidor non resolverá o problema.",
        "ca-ES":
          "La còpia al servidor de reserva no s’ha iniciat. Aquest servidor no ha pogut fer servir els seus propis ajustos per copiar al servidor de reserva. Pots continuar venent, però els canvis nous no s’estan desant al servidor de reserva. Reiniciar aquest servidor no ho solucionarà.",
        "ca-ES-valencia":
          "La còpia al servidor de reserva no s’ha iniciat. Este servidor no ha pogut usar els seus propis ajustos per a copiar al servidor de reserva. Pots continuar venent, però els canvis nous no s’estan guardant al servidor de reserva. Reiniciar este servidor no ho solucionarà.",
      },
    },
  },
  "backup.stream_bucket_unusable": {
    en: "Your backup location is refusing this box. The access key may no longer be valid, or the backup location may have failed a safety check. You can keep selling, but new changes may not be saved there. This box will keep trying automatically. If this message stays, configure a new access key or backup location with Change location in Live backup.",
    es: "Tu ubicación de la copia de seguridad está rechazando este servidor. Puede que la clave de acceso ya no sea válida, o que la ubicación no haya superado una comprobación de seguridad. Puedes seguir vendiendo, pero puede que los cambios nuevos no se guarden allí. Este servidor lo seguirá intentando automáticamente. Si el mensaje sigue, configura una clave de acceso o una ubicación nueva con «Cambiar la ubicación» en Copia en directo.",
    "eu-ES":
      "Zure segurtasun-kopien kokapenak sarbidea ukatzen dio Waitron zerbitzari honi. Baliteke sarbide-gakoa jada baliozkoa ez izatea edo segurtasun-kopien kokapenak segurtasun-egiaztapen bat gainditu ez izatea. Saltzen jarrai dezakezu, baina baliteke aldaketa berriak han ez gordetzea. Zerbitzari honek automatikoki jarraituko du saiatzen. Mezuak jarraitzen badu, konfiguratu sarbide-gako edo kokapen berri bat «Zuzeneko kopia» ataleko «Aldatu kokapena» erabiliz.",
    "gl-ES":
      "A localización das copias de seguridade está a rexeitar este servidor. Pode que a chave de acceso xa non sexa válida ou que a localización da copia de seguridade non superase unha comprobación de seguridade. Podes seguir vendendo, pero pode que os cambios novos non se garden alí. Este servidor seguirao intentando automaticamente. Se a mensaxe persiste, configura unha nova chave de acceso ou localización con «Cambia a localización» en Copia en directo.",
    "ca-ES":
      "La ubicació de la còpia de seguretat rebutja aquest servidor. Pot ser que la clau d’accés ja no sigui vàlida o que la ubicació de la còpia de seguretat no hagi superat una comprovació de seguretat. Pots continuar venent, però pot ser que els canvis nous no s’hi desin. Aquest servidor ho continuarà intentant automàticament. Si el missatge persisteix, configura una clau d’accés o una ubicació nova amb «Canvia la ubicació» a Còpia en directe.",
    "ca-ES-valencia":
      "La ubicació de la còpia de seguretat rebutja este servidor. Pot ser que la clau d’accés ja no siga vàlida o que la ubicació de la còpia de seguretat no haja superat una comprovació de seguretat. Pots continuar venent, però pot ser que els canvis nous no s’hi guarden. Este servidor ho continuarà intentant automàticament. Si el missatge persistix, configura una clau d’accés o una ubicació nova amb «Canvia la ubicació» a Còpia en directe.",
    variants: {
      toCloud: {
        mode: "replace",
        en: "Waitron Cloud is refusing this box. New changes may not be saved to Waitron Cloud, but you can keep selling. This box will keep trying automatically.",
        es: "Waitron Cloud está rechazando este servidor. Puede que los cambios nuevos no se guarden en Waitron Cloud, pero puedes seguir vendiendo. Este servidor lo seguirá intentando automáticamente.",
        "eu-ES":
          "Waitron Cloud zerbitzuak ez du zerbitzari hau onartzen. Baliteke aldaketa berriak Waitron Cloud zerbitzuan ez gordetzea, baina saltzen jarrai dezakezu. Zerbitzari honek automatikoki saiatzen jarraituko du.",
        "gl-ES":
          "Waitron Cloud está a rexeitar este servidor. Pode que os cambios novos non se garden en Waitron Cloud, pero podes seguir vendendo. Este servidor seguirá tentándoo automaticamente.",
        "ca-ES":
          "Waitron Cloud està rebutjant aquest servidor. Pot ser que els canvis nous no es desin a Waitron Cloud, però pots continuar venent. Aquest servidor ho continuarà intentant automàticament.",
        "ca-ES-valencia":
          "Waitron Cloud està rebutjant este servidor. Pot ser que els canvis nous no es guarden a Waitron Cloud, però pots continuar venent. Este servidor ho continuarà intentant automàticament.",
      },
      toSpare: {
        mode: "replace",
        en: "The spare box isn't receiving this venue's data. This box can't contact the spare box, or the spare box is refusing this box. You can keep selling. Ensure that both boxes are on and connected to the network; copying will restart automatically.",
        es: "El servidor de reserva no está recibiendo los datos de este local. Este servidor no puede contactar con el servidor de reserva, o el servidor de reserva lo está rechazando. Puedes seguir vendiendo. Comprueba que los dos servidores estén encendidos y conectados a la red; la copia se reanudará automáticamente.",
        "eu-ES":
          "Ordezko zerbitzaria ez da lokal honetako datuak jasotzen ari. Zerbitzari honek ezin du ordezko zerbitzariarekin konektatu edo ordezkoak ez du zerbitzari hau onartzen. Saltzen jarrai dezakezu. Egiaztatu bi zerbitzariak piztuta eta sarera konektatuta daudela. Kopiatzeari automatikoki ekingo zaio berriro.",
        "gl-ES":
          "O servidor de reserva non está a recibir os datos deste local. Este servidor non pode contactar co servidor de reserva ou o de reserva rexéitao. Podes seguir vendendo. Comproba que os dous servidores estean acendidos e conectados á rede. A copia retomarase automaticamente.",
        "ca-ES":
          "El servidor de reserva no rep les dades d’aquest local. Aquest servidor no pot contactar amb el servidor de reserva o el servidor de reserva el rebutja. Pots continuar venent. Comprova que tots dos servidors estiguin encesos i connectats a la xarxa. La còpia es reprendrà automàticament.",
        "ca-ES-valencia":
          "El servidor de reserva no rep les dades d’este local. Este servidor no pot contactar amb el servidor de reserva o el servidor de reserva el rebutja. Pots continuar venent. Comprova que els dos servidors estiguen encesos i connectats a la xarxa. La còpia es reprendrà automàticament.",
      },
    },
  },
  "backup.stream_stopped": {
    en: "The live backup is stopped. New changes aren't being saved to your backup location.{reason:bucket_copy_stop}",
    es: "La copia en directo está detenida. Los cambios nuevos no se están guardando en la ubicación de la copia de seguridad.{reason:bucket_copy_stop}",
    "eu-ES":
      "Zuzeneko kopia geldituta dago. Aldaketa berriak ez dira segurtasun-kopiaren kokapenean gordetzen ari.{reason:bucket_copy_stop}",
    "gl-ES":
      "A copia en directo está detida. Os cambios novos non se están a gardar na localización da copia de seguridade.{reason:bucket_copy_stop}",
    "ca-ES":
      "La còpia en directe està aturada. Els canvis nous no s’estan desant a la ubicació de la còpia de seguretat.{reason:bucket_copy_stop}",
    "ca-ES-valencia":
      "La còpia en directe està parada. Els canvis nous no s’estan guardant a la ubicació de la còpia de seguretat.{reason:bucket_copy_stop}",
    variants: {
      numberedKeyRequired: {
        mode: "replace",
        en: "Live backups have stopped because this box's backup key is an old type. You can keep selling. Change the backup key in Keys and backup check to restart live backups. If you don't have a master key yet, make one first.",
        es: "Las copias en directo se han detenido porque la clave de las copias de este servidor es de un tipo antiguo. Puedes seguir vendiendo. Cambia la clave de las copias en Claves y comprobación para reanudar las copias en directo. Si aún no tienes clave maestra, crea una primero.",
        "ca-ES":
          "Les còpies en directe s’han aturat perquè la clau de les còpies d’aquest servidor és d’un tipus antic. Pots continuar venent. Canvia la clau de les còpies a «Claus i comprovació» per reprendre les còpies en directe. Si encara no tens cap clau mestra, crea’n una primer.",
        "gl-ES":
          "As copias en directo detivéronse porque a chave das copias deste servidor é dun tipo antigo. Podes seguir vendendo. Cambia a chave das copias en «Chaves e comprobación» para retomar as copias en directo. Se aínda non tes unha chave mestra, crea unha primeiro.",
        "eu-ES":
          "Zuzeneko kopiak gelditu egin dira zerbitzari honen segurtasun-kopien gakoa mota zaharrekoa delako. Saltzen jarrai dezakezu. Aldatu segurtasun-kopien gakoa «Gakoak eta kopia egiaztatzea» atalean zuzeneko kopiak berrabiarazteko. Oraindik gako nagusirik ez baduzu, sortu bat lehenik.",
        "ca-ES-valencia":
          "Les còpies en directe s’han parat perquè la clau de les còpies d’este servidor és d’un tipus antic. Pots continuar venent. Canvia la clau de les còpies en «Claus i comprovació» per a reprendre les còpies en directe. Si encara no tens cap clau mestra, crea’n una primer.",
      },
      toCloud: {
        mode: "replace",
        en: "The live backup is stopped. New changes aren't being saved to Waitron Cloud.{reason:bucket_copy_stop}",
        es: "La copia en directo está detenida. Los cambios nuevos no se están guardando en Waitron Cloud.{reason:bucket_copy_stop}",
        "eu-ES":
          "Zuzeneko kopia geldituta dago. Aldaketa berriak ez dira Waitron Cloud zerbitzuan gordetzen ari.{reason:bucket_copy_stop}",
        "gl-ES":
          "A copia en directo está detida. Os cambios novos non se están a gardar en Waitron Cloud.{reason:bucket_copy_stop}",
        "ca-ES":
          "La còpia en directe està aturada. Els canvis nous no s’estan desant a Waitron Cloud.{reason:bucket_copy_stop}",
        "ca-ES-valencia":
          "La còpia en directe està parada. Els canvis nous no s’estan guardant a Waitron Cloud.{reason:bucket_copy_stop}",
      },
      toSpare: {
        mode: "replace",
        en: "The copy to the spare box is not running. New changes aren't being saved to the spare box.{reason:bucket_copy_stop}",
        es: "La copia en el servidor de reserva no está en marcha. Los cambios nuevos no se están guardando en el servidor de reserva.{reason:bucket_copy_stop}",
        "eu-ES":
          "Ordezko Waitron zerbitzarirako kopia ez dago abian. Aldaketa berriak ez dira ordezko Waitron zerbitzarian gordetzen ari.{reason:bucket_copy_stop}",
        "gl-ES":
          "A copia no servidor de reserva non funciona. Os cambios novos non se están a gardar no servidor de reserva.{reason:bucket_copy_stop}",
        "ca-ES":
          "La còpia al servidor de reserva no funciona. Els canvis nous no s’estan desant al servidor de reserva.{reason:bucket_copy_stop}",
        "ca-ES-valencia":
          "La còpia al servidor de reserva no funciona. Els canvis nous no s’estan guardant al servidor de reserva.{reason:bucket_copy_stop}",
      },
    },
  },
  "backup.sealed_state_failed": {
    en: "This box couldn't save its latest keys and settings in the live backup. A box restored from the live backup may get old keys and settings.{errorCode:sealed_state}",
    es: "Este servidor no ha podido guardar sus claves y ajustes más recientes en la copia en directo. Un servidor restaurado con la copia en directo podría tener claves y ajustes antiguos.{errorCode:sealed_state}",
    "eu-ES":
      "Waitron zerbitzari honek ezin izan ditu azken gakoak eta ezarpenak zuzeneko kopian gorde. Zuzeneko kopiatik leheneratutako zerbitzari batek gako eta ezarpen zaharrak izan ditzake.{errorCode:sealed_state}",
    "gl-ES":
      "Este servidor non puido gardar as súas chaves e axustes máis recentes na copia en directo. Un servidor restaurado desde a copia en directo pode ter chaves e axustes antigos.{errorCode:sealed_state}",
    "ca-ES":
      "Aquest servidor no ha pogut desar les seves claus i ajustos més recents a la còpia en directe. Un servidor restaurat des de la còpia en directe podria tenir claus i ajustos antics.{errorCode:sealed_state}",
    "ca-ES-valencia":
      "Este servidor no ha pogut guardar les seues claus i ajustos més recents en la còpia en directe. Un servidor restaurat des de la còpia en directe podria tindre claus i ajustos antics.{errorCode:sealed_state}",
  },
  "backup.recovery_pack_not_received": {
    en: "The recovery pack hasn't been downloaded, printed or copied. You need the recovery pack to open your backups on another box. Download a new recovery pack from Overview.",
    es: "El paquete de recuperación no se ha descargado, impreso ni copiado. Necesitas el paquete de recuperación para abrir tus copias en otro servidor. Descarga un paquete de recuperación nuevo desde Resumen.",
    "eu-ES":
      "Berreskuratze-paketea ez da deskargatu, inprimatu edo kopiatu. Berreskuratze-paketea behar duzu segurtasun-kopiak beste zerbitzari batean irekitzeko. Deskargatu berreskuratze-pakete berri bat Laburpena orritik.",
    "gl-ES":
      "O paquete de recuperación non se descargou, imprimiu nin copiou. Necesitas o paquete de recuperación para abrir as copias noutro servidor. Descarga un paquete de recuperación novo desde Resumo.",
    "ca-ES":
      "El paquet de recuperació no s’ha descarregat, imprès ni copiat. Necessites el paquet de recuperació per obrir les còpies en un altre servidor. Descarrega un paquet de recuperació nou des de Visió general.",
    "ca-ES-valencia":
      "El paquet de recuperació no s’ha descarregat, imprés ni copiat. Necessites el paquet de recuperació per a obrir les còpies en un altre servidor. Descarrega un paquet de recuperació nou des de Visió general.",
  },
  "storage.space_low": {
    en: "The box has {freeBytes:bytes} of disk space left. Everything still works, but if it fills up nothing can be saved. See what is using it on the Box status page.",
    es: "Al servidor le quedan {freeBytes:bytes} de espacio en disco. Todo sigue funcionando, pero si se llena no se podrá guardar nada. Mira qué ocupa espacio en Estado del servidor.",
    "eu-ES":
      "Waitron zerbitzariak {freeBytes:bytes} ditu libre diskoan. Dena dabil oraindik, baina diskoa betez gero ezin izango da ezer gorde. «Waitron zerbitzariaren egoera» orrian ikus dezakezu zerk hartzen duen lekua.",
    "gl-ES":
      "Ao servidor quédanlle {freeBytes:bytes} libres no disco. Todo segue funcionando. Se o disco se enche, non se poderá gardar nada. «Estado do servidor» amosa que ocupa o espazo.",
    "ca-ES":
      "Al servidor li queden {freeBytes:bytes} d’espai al disc. Tot continua funcionant, però si el disc s’omple no es podrà desar res. Pots veure què ocupa espai a Estat del servidor.",
    "ca-ES-valencia":
      "Al servidor li queden {freeBytes:bytes} d’espai al disc. Tot continua funcionant, però si el disc s’omple no es podrà guardar res. Pots veure què ocupa espai a Estat del servidor.",
  },
  "storage.disk_full": {
    en: "The box is out of disk space: nothing can be saved.",
    es: "El servidor no tiene espacio en disco: no se puede guardar nada.",
    "eu-ES": "Waitron zerbitzariaren diskoa beteta dago. Ezin da ezer gorde.",
    "gl-ES": "O disco do servidor está cheo. Non se pode gardar nada.",
    "ca-ES": "El disc del servidor és ple: no es pot desar res.",
    "ca-ES-valencia": "El disc del servidor està ple: no es pot guardar res.",
  },
  "append_only.triggers_restored": {
    en: "A record protection was missing and was put back.",
    es: "Faltaba una protección de registros y se ha restablecido.",
    "ca-ES": "Faltava una protecció dels registres i s’ha restablert.",
    "ca-ES-valencia": "Faltava una protecció dels registres i s’ha restablit.",
    "eu-ES": "Erregistroen babes bat falta zen eta berrezarri egin da.",
    "gl-ES": "Faltaba unha protección dos rexistros e restableceuse.",
  },
  "chain.restored_records_faulty": {
    en: "Waitron checked the invoice records brought back by the restore and found a problem.",
    es: "Waitron ha comprobado los registros de facturación recuperados en la restauración y ha encontrado un problema.",
    "ca-ES":
      "Waitron ha comprovat els registres de facturació recuperats en la restauració i ha trobat un problema.",
    "eu-ES":
      "Waitronek leheneratzean berreskuratutako fakturazio-erregistroak egiaztatu ditu eta arazo bat aurkitu du.",
    "gl-ES":
      "Waitron comprobou os rexistros de facturación recuperados na restauración e atopou un problema.",
  },
  "restore.first_start_failed": {
    en: "Live backups haven't started because this box didn't finish its setup after the restore. You can keep selling. Restart this box from Box status to try again.",
    es: "Las copias en directo no se han iniciado porque este servidor no ha terminado su configuración después de la restauración. Puedes seguir vendiendo. Reinicia este servidor desde Estado del servidor para volver a intentarlo.",
    "eu-ES":
      "Zuzeneko kopiak ez dira hasi, Waitron zerbitzari honek ez baitu konfigurazioa amaitu datuak leheneratu ondoren. Saltzen jarrai dezakezu. Berrabiarazi zerbitzari hau «Waitron zerbitzariaren egoera» ataletik berriro saiatzeko.",
    "gl-ES":
      "As copias en directo non se iniciaron porque este servidor non rematou a súa configuración despois da restauración. Podes seguir vendendo. Reinicia este servidor desde Estado do servidor para volver tentalo.",
    "ca-ES":
      "Les còpies en directe no s’han iniciat perquè aquest servidor no ha acabat de configurar-se després de la restauració. Pots continuar venent. Reinicia aquest servidor des d’Estat del servidor per tornar-ho a provar.",
    "ca-ES-valencia":
      "Les còpies en directe no s’han iniciat perquè este servidor no ha acabat de configurar-se després de la restauració. Pots continuar venent. Reinicia este servidor des d’Estat del servidor per a tornar-ho a provar.",
  },
  "chain.verification_failed": {
    en: "When an invoice record was written, Waitron's check of the previous invoice record found a problem. The new record was still written, and sales and sending to the tax agency (AEAT) carry on. Keep the box running and note when this appeared.",
    es: "Al escribir un registro de facturación, la comprobación de Waitron del registro anterior ha encontrado un problema. El registro nuevo se ha escrito igualmente, y las ventas y los envíos a la AEAT continúan. Mantén el servidor encendido y anota cuándo ha aparecido esto.",
    "ca-ES":
      "En escriure un registre de facturació, la comprovació de Waitron ha detectat un problema en el registre anterior. El registre nou s’ha escrit igualment. Les vendes i els enviaments a l’AEAT continuen. Deixa el servidor en funcionament i anota quan ha aparegut l’avís.",
    "eu-ES":
      "Fakturazio-erregistro bat idaztean, Waitronek arazo bat aurkitu du aurreko erregistroa egiaztatzean. Erregistro berria idatzi da hala ere. Salmentek eta Zerga Agentziarako (AEAT) bidalketek aurrera jarraitzen dute. Utzi Waitron zerbitzaria martxan eta jaso noiz agertu den abisua.",
    "gl-ES":
      "Ao escribir un rexistro de facturación, Waitron detectou un problema no rexistro anterior. Gardouse o novo rexistro e continúan as vendas e os envíos á Axencia Tributaria (AEAT). Mantén o servidor acendido e anota cando apareceu este aviso.",
  },
  "chain.set_aside_on_reset": {
    en: "The old main box holds invoice records or working hours that differ from this box's, so it was told to set its databases aside when it wipes, instead of deleting them. Keep that box rather than throwing it away. After the wipe, its data can no longer be downloaded from its page.",
    es: "El servidor principal anterior tiene registros de facturación u horas trabajadas que difieren de los de este servidor, así que se le ha indicado que, al borrarse, aparte sus bases de datos en lugar de eliminarlas. Conserva ese servidor en lugar de deshacerte de él. Después del borrado, ya no se pueden descargar sus datos desde su página.",
    "ca-ES":
      "El servidor principal anterior té registres de facturació o hores treballades que no coincideixen amb els d’aquest servidor. Se li ha indicat que, quan s’esborri, aparti les seves bases de dades en lloc d’eliminar-les. Conserva aquell servidor. Després de l’esborrament ja no podràs descarregar les dades des de la seva pàgina.",
    "ca-ES-valencia":
      "El servidor principal anterior té registres de facturació o hores treballades que no coincidixen amb els d’este servidor. Se li ha indicat que, quan s’esborre, aparte les seues bases de dades en lloc d’eliminar-les. Conserva aquell servidor. Després de l’esborrament ja no podràs descarregar les dades des de la seua pàgina.",
    "eu-ES":
      "Aurreko Waitron zerbitzari nagusiko fakturazio-erregistro edo lanordu batzuk ez datoz bat hemengoekin. Horregatik, datuak ezabatzean datu-baseak ezabatu beharrean aparte gordetzeko agindu zaio. Gorde zerbitzari hori, ez bota. Datuak ezabatu ondoren, ezin izango dira haren orritik deskargatu.",
    "gl-ES":
      "O servidor principal anterior ten rexistros de facturación ou horas de traballo que non coinciden cos deste servidor. En lugar de eliminar as súas bases de datos ao borrarse, gardaraas por separado. Conserva ese servidor. Tras o borrado xa non poderás descargar os seus datos desde a súa páxina.",
    variants: {
      recordsMissing: {
        mode: "replace",
        en: "The old main box holds invoice records or working hours that this box does not have, so it was told to set its databases aside when it wipes itself, instead of deleting them. They stay on that box but are no longer used; its local backups are removed. Keep that box rather than throwing it away. After the wipe, its data can no longer be downloaded from its page.",
        es: "El servidor principal anterior tiene registros de facturación u horas trabajadas que este servidor no tiene, así que se le ha indicado que, al borrarse, aparte sus bases de datos en lugar de eliminarlas. Se quedan en ese servidor, pero ya no se usan; sus copias de seguridad locales se eliminan. Conserva ese servidor en lugar de deshacerte de él. Después del borrado, ya no se pueden descargar sus datos desde su página.",
        "ca-ES":
          "El servidor principal anterior té registres de facturació o hores treballades que aquest servidor no té. Se li ha indicat que, quan s’esborri, aparti les seves bases de dades en lloc d’eliminar-les. Es queden en aquell servidor, però es deixen de fer servir i se n’eliminen les còpies de seguretat locals. Conserva aquell servidor. Després de l’esborrament ja no podràs descarregar les dades des de la seva pàgina.",
        "ca-ES-valencia":
          "El servidor principal anterior té registres de facturació o hores treballades que este servidor no té. Se li ha indicat que, quan s’esborre, aparte les seues bases de dades en lloc d’eliminar-les. Es queden en aquell servidor, però es deixen de fer servir i se n’eliminen les còpies de seguretat locals. Conserva aquell servidor. Després de l’esborrament ja no podràs descarregar les dades des de la seua pàgina.",
        "eu-ES":
          "Aurreko Waitron zerbitzari nagusiak hemen ez dauden fakturazio-erregistroak edo lanorduak ditu. Horregatik, datuak ezabatzean datu-baseak ezabatu beharrean aparte gordetzeko agindu zaio. Han geratuko dira, baina ez dira erabiliko. Tokiko segurtasun-kopiak ezabatuko dira. Gorde zerbitzari hori, ez bota. Datuak ezabatu ondoren, ezin izango dira haren orritik deskargatu.",
        "gl-ES":
          "O servidor principal anterior ten rexistros de facturación ou horas de traballo que faltan neste servidor. En lugar de eliminar as súas bases de datos ao borrarse, gardaraas por separado. Seguirán nese servidor, pero deixarán de usarse, e eliminaranse as súas copias de seguridade locais. Conserva ese servidor. Tras o borrado xa non poderás descargar os seus datos desde a súa páxina.",
      },
    },
  },
  "clock.degraded": {
    en: "This device's clock has not been checked against a trusted time source for {anchorAgeSeconds} seconds.",
    es: "La hora de este servidor no se ha comprobado con una fuente de hora fiable desde hace {anchorAgeSeconds} segundos.",
    "eu-ES":
      "Duela {anchorAgeSeconds} segundotik ez da gailu honen erlojua ordu-iturri fidagarri batekin alderatu.",
    "gl-ES":
      "Hai {anchorAgeSeconds} segundos que non se comproba o reloxo deste servidor cunha fonte de hora fiable.",
    "ca-ES":
      "Fa {anchorAgeSeconds} segons que no es comprova el rellotge d’aquest servidor amb una font horària fiable.",
    "ca-ES-valencia":
      "Fa {anchorAgeSeconds} segons que no es comprova el rellotge d’este servidor amb una font horària fiable.",
  },
  "clock.corrected": {
    en: "The box's clock was set from {person}'s device: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
    es: "El reloj del servidor se puso con la hora del dispositivo de {person}: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
    "eu-ES":
      "Waitron zerbitzariaren erlojua pertsona honen gailutik doitu da: {person}. Aldaketa: {direction:clock_step_direction} {stepMs:duration} (lehen: {before:minute}, orain: {after:minute}).",
    "gl-ES":
      "O reloxo do servidor púxose en hora coa do dispositivo de {person}: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, despois: {after:minute}).",
    "ca-ES":
      "{person} ha ajustat el rellotge del servidor amb l’hora del seu dispositiu: {direction:clock_step_direction} {stepMs:duration} (abans: {before:minute}, després: {after:minute}).",
    variants: {
      unverified: {
        mode: "replace",
        en: "The box tried to set its clock but could not confirm the change took. Before: {before:minute}. After: {after:minute} ({direction:clock_step_direction} {stepMs:duration}).",
        es: "El servidor intentó poner su reloj, pero no ha podido confirmar que el cambio se aplicara. Antes: {before:minute}. Después: {after:minute} ({direction:clock_step_direction} {stepMs:duration}).",
        "eu-ES":
          "Waitron zerbitzaria erlojua doitzen saiatu da, baina ezin izan du aldaketa baieztatu. Lehen: {before:minute}. Orain: {after:minute} ({direction:clock_step_direction} {stepMs:duration}).",
        "gl-ES":
          "O servidor tentou poñer en hora o seu reloxo, pero non puido confirmar o cambio. Antes: {before:minute}. Despois: {after:minute} ({direction:clock_step_direction} {stepMs:duration}).",
        "ca-ES":
          "El servidor ha intentat ajustar el rellotge, però no ha pogut confirmar que s’apliqués el canvi. Abans: {before:minute}. Després: {after:minute} ({direction:clock_step_direction} {stepMs:duration}).",
        "ca-ES-valencia":
          "El servidor ha intentat ajustar el rellotge, però no ha pogut confirmar que s’aplicara el canvi. Abans: {before:minute}. Després: {after:minute} ({direction:clock_step_direction} {stepMs:duration}).",
      },
      byStaff: {
        mode: "replace",
        en: "The box's clock was set from till {device}, confirmed by {person}: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
        es: "El reloj del servidor se puso con la hora de la caja {device}, confirmada por {person}: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
        "eu-ES":
          "Waitron zerbitzariaren erlojua «{device}» terminaletik doitu da. Nork berretsi du: {person}. Aldaketa: {direction:clock_step_direction} {stepMs:duration} (lehen: {before:minute}, orain: {after:minute}).",
        "gl-ES":
          "O reloxo do servidor púxose en hora coa do punto de venda {device}, confirmada por {person}: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, despois: {after:minute}).",
        "ca-ES":
          "S’ha ajustat el rellotge del servidor amb l’hora de la caixa {device}, confirmada per {person}: {direction:clock_step_direction} {stepMs:duration} (abans: {before:minute}, després: {after:minute}).",
      },
      bySetupAdmin: {
        mode: "replace",
        en: "The box's clock was set from the device showing the setup or restore page, by {person}: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
        es: "El reloj del servidor se puso en hora con el dispositivo que mostraba la página de configuración o restauración, por {person}: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
        "eu-ES":
          "Waitron zerbitzariaren erlojua konfigurazio- edo leheneratze-orria erakusten duen gailutik doitu da. Nork: {person}. Aldaketa: {direction:clock_step_direction} {stepMs:duration} (lehen: {before:minute}, orain: {after:minute}).",
        "gl-ES":
          "{person} puxo en hora o reloxo do servidor coa do dispositivo que amosaba a páxina de configuración ou de restauración: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, despois: {after:minute}).",
        "ca-ES":
          "{person} ha ajustat el rellotge del servidor amb l’hora del dispositiu que mostrava la pàgina de configuració o de restauració: {direction:clock_step_direction} {stepMs:duration} (abans: {before:minute}, després: {after:minute}).",
      },
      bySetup: {
        mode: "replace",
        en: "The box's clock was set from the device showing the setup or restore page: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
        es: "El reloj del servidor se puso en hora con el dispositivo que mostraba la página de configuración o restauración: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
        "eu-ES":
          "Waitron zerbitzariaren erlojua konfigurazio- edo leheneratze-orria erakusten duen gailutik doitu da. Aldaketa: {direction:clock_step_direction} {stepMs:duration} (lehen: {before:minute}, orain: {after:minute}).",
        "gl-ES":
          "O reloxo do servidor púxose en hora coa do dispositivo que amosaba a páxina de configuración ou de restauración: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, despois: {after:minute}).",
        "ca-ES":
          "S’ha ajustat el rellotge del servidor amb l’hora del dispositiu que mostrava la pàgina de configuració o de restauració: {direction:clock_step_direction} {stepMs:duration} (abans: {before:minute}, després: {after:minute}).",
      },
    },
  },
  "clock.unusable": {
    en: "The box's clock reads {clockAt:minute}, before 28 October 2024, so no sale can be recorded for the tax agency. If the box's time service is running, it puts the clock right by itself once it reaches a time server over the internet. Until then, or if the service is not running, an administrator can usually set it on the Box status page.",
    es: "El servidor marca {clockAt:minute}, antes del 28 de octubre de 2024, así que no se puede registrar ninguna venta en Hacienda. Si el servicio de hora del servidor funciona, corrige la hora solo en cuanto contacta con un servidor de hora por internet. Mientras tanto, o si el servicio no funciona, un administrador normalmente puede ponerla en hora en Estado del servidor.",
    "eu-ES":
      "Waitron zerbitzariaren erlojuak {clockAt:minute} erakusten du, 2024ko urriaren 28a baino lehenagoko data. Ezin da salmentarik erregistratu Zerga Agentziarako. Ordu-zerbitzua martxan badago, bere kabuz doituko du erlojua Interneteko ordu-zerbitzari batekin konektatzean. Ordura arte, edo zerbitzua martxan ez badago, administratzaile batek «Waitron zerbitzariaren egoera» orrian doitu ohi dezake.",
    "gl-ES":
      "O reloxo do servidor marca {clockAt:minute}, unha data anterior ao 28 de outubro de 2024. Non se pode rexistrar ningunha venda para a Axencia Tributaria. Se o servizo de hora funciona, pon o reloxo en hora por si só en canto contacta cun servidor de hora por internet. Mentres tanto, ou se o servizo non funciona, unha persoa administradora normalmente pode poñelo en hora en «Estado do servidor».",
    "ca-ES":
      "El rellotge del servidor marca {clockAt:minute}, una data anterior al 28 d’octubre de 2024. Per això, no es pot registrar cap venda per a l’Agència Tributària. Si el servei d’hora funciona, posa el rellotge en hora tot sol quan contacta amb un servidor d’hora per internet. Mentrestant, o si el servei no funciona, normalment el pot posar en hora un administrador a Estat del servidor.",
    "ca-ES-valencia":
      "El rellotge del servidor marca {clockAt:minute}, una data anterior al 28 d’octubre de 2024. Per això, no es pot registrar cap venda per a l’Agència Tributària. Si el servici d’hora funciona, posa el rellotge en hora tot sol quan contacta amb un servidor d’hora per internet. Mentrestant, o si el servici no funciona, normalment el pot posar en hora un administrador a Estat del servidor.",
  },
  "clock.peer_disagrees": {
    en: "A connected device's clock and this box's clock differ by {differenceMs:duration}.",
    es: "El reloj de un dispositivo conectado y el reloj de este servidor difieren en {differenceMs:duration}.",
    "eu-ES":
      "Konektatutako gailu baten eta Waitron zerbitzari honen erlojuen arteko aldea: {differenceMs:duration}.",
    "gl-ES":
      "Hai unha diferenza de {differenceMs:duration} entre o reloxo dun dispositivo conectado e o deste servidor.",
    "ca-ES":
      "Hi ha una diferència de {differenceMs:duration} entre el rellotge d’un dispositiu connectat i el d’aquest servidor.",
    "ca-ES-valencia":
      "Hi ha una diferència de {differenceMs:duration} entre el rellotge d’un dispositiu connectat i el d’este servidor.",
    variants: {
      peer: {
        mode: "replace",
        en: "The spare box's clock and this box's clock differ by {differenceMs:duration}.",
        es: "El reloj del servidor de reserva y el reloj de este servidor difieren en {differenceMs:duration}.",
        "eu-ES":
          "Ordezko Waitron zerbitzariaren eta zerbitzari honen erlojuen arteko aldea: {differenceMs:duration}.",
        "gl-ES":
          "Hai unha diferenza de {differenceMs:duration} entre o reloxo do servidor de reserva e o deste servidor.",
        "ca-ES":
          "Hi ha una diferència de {differenceMs:duration} entre el rellotge del servidor de reserva i el d’aquest servidor.",
        "ca-ES-valencia":
          "Hi ha una diferència de {differenceMs:duration} entre el rellotge del servidor de reserva i el d’este servidor.",
      },
    },
  },
  "clock.disagrees": {
    en: "{count} devices agree that the time is {deviceAt:minute}, but the box's clock reads {boxAt:minute}.",
    es: "{count} dispositivos coinciden en que marcan {deviceAt:minute}, pero el servidor marca {boxAt:minute}.",
    "eu-ES":
      "{count} gailuk ordu bera erakusten dute ({deviceAt:minute}), baina Waitron zerbitzariaren erlojuak {boxAt:minute} dio.",
    "gl-ES":
      "{count} dispositivos coinciden na hora ({deviceAt:minute}), pero o servidor marca {boxAt:minute}.",
    "ca-ES":
      "{count} dispositius coincideixen que l’hora és {deviceAt:minute}, però el servidor marca {boxAt:minute}.",
    "ca-ES-valencia":
      "{count} dispositius coincidixen que l’hora és {deviceAt:minute}, però el servidor marca {boxAt:minute}.",
  },
  "clock.unconfirmed": {
    en: "{cause:clock_unconfirmed}",
    es: "{cause:clock_unconfirmed}",
    "eu-ES": "{cause:clock_unconfirmed}",
    "gl-ES": "{cause:clock_unconfirmed}",
    "ca-ES": "{cause:clock_unconfirmed}",
    variants: {
      hostSilent: {
        mode: "append",
        en: "{cause:clock_unconfirmed_host_silent}",
        es: "{cause:clock_unconfirmed_host_silent}",
        "eu-ES": "{cause:clock_unconfirmed_host_silent}",
        "gl-ES": "{cause:clock_unconfirmed_host_silent}",
        "ca-ES": "{cause:clock_unconfirmed_host_silent}",
      },
    },
  },
  "sif.identity_change_blocked": {
    en: "The box could not open its new fiscal installation for the new software producer, so it is not taking payments. It keeps trying.",
    es: "El servidor no ha podido abrir su nueva instalación fiscal para el productor del software nuevo, así que no acepta cobros. Lo sigue intentando.",
    "ca-ES":
      "El servidor no ha pogut obrir la nova instal·lació fiscal del nou productor del programari. Els cobraments estan en espera. Ho continua intentant.",
    "eu-ES":
      "Waitron zerbitzariak ezin izan du software-ekoizle berriarentzako zerga-instalazio berria ireki eta ez du ordainketarik onartzen. Saiatzen jarraitzen du.",
    "gl-ES":
      "O servidor non puido abrir a nova instalación fiscal para o novo produtor do programa. Os cobramentos están en pausa e o servidor segue a tentalo.",
  },
  "clock.sync_off": {
    en: "{reason:clock_sync_off}",
    es: "{reason:clock_sync_off}",
    "eu-ES": "{reason:clock_sync_off}",
    "gl-ES": "{reason:clock_sync_off}",
    "ca-ES": "{reason:clock_sync_off}",
  },
  "upgrade.failed": {
    en: "Waitron could not be upgraded to {toVersion}. This box still runs {runningVersion}. A power cut can also cause this.",
    es: "Waitron no se ha podido actualizar a la versión {toVersion}. Este servidor sigue con la versión {runningVersion}. Un corte de luz también puede causarlo.",
    "eu-ES":
      "Ezin izan da Waitron {toVersion} bertsiora eguneratu. Waitron zerbitzari honek {runningVersion} bertsioarekin jarraitzen du. Argindarraren etenaldi batek ere eragin dezake hori.",
    "gl-ES":
      "Non se puido actualizar Waitron á versión {toVersion}. Este servidor segue coa versión {runningVersion}. Un corte de luz tamén pode causalo.",
    "ca-ES":
      "No s’ha pogut actualitzar Waitron a la versió {toVersion}. Aquest servidor continua amb la versió {runningVersion}. Un tall de corrent també ho pot causar.",
    "ca-ES-valencia":
      "No s’ha pogut actualitzar Waitron a la versió {toVersion}. Este servidor continua amb la versió {runningVersion}. Un tall de corrent també ho pot causar.",
  },
  "upgrade.not_opened": {
    en: "This box now runs Waitron {runningVersion}, which did not start properly at first.",
    es: "Este servidor funciona ahora con Waitron {runningVersion}, que al principio no arrancó bien.",
    "eu-ES":
      "Waitron zerbitzari honek Waitron {runningVersion} darabil orain. Bertsio hori ez zen hasieran behar bezala abiatu.",
    "gl-ES":
      "Este servidor funciona agora con Waitron {runningVersion}, que ao principio non arrancou ben.",
    "ca-ES":
      "Aquest servidor funciona ara amb Waitron {runningVersion}, que al principi no va arrencar bé.",
    "ca-ES-valencia":
      "Este servidor funciona ara amb Waitron {runningVersion}, que al principi no va arrancar bé.",
  },
  "upgrade.waiting": {
    variants: {
      backup: {
        mode: "replace",
        en: "A newer version of Waitron is waiting. {reason:upgrade_waiting}",
        es: "Una versión más reciente de Waitron está esperando. {reason:upgrade_waiting}",
        "ca-ES": "Una versió més recent de Waitron està en espera. {reason:upgrade_waiting}",
        "eu-ES": "Waitronen bertsio berriago bat zain dago. {reason:upgrade_waiting}",
        "gl-ES": "Unha versión máis recente de Waitron está en espera. {reason:upgrade_waiting}",
      },
    },
    en: "A newer version of Waitron has been waiting for more than 14 days. {reason:upgrade_waiting}",
    es: "Una versión más reciente de Waitron lleva más de 14 días esperando. {reason:upgrade_waiting}",
    "eu-ES":
      "Waitronen bertsio berriago batek 14 egun baino gehiago daramatza zain. {reason:upgrade_waiting}",
    "gl-ES":
      "Unha versión máis recente de Waitron leva máis de 14 días en espera. {reason:upgrade_waiting}",
    "ca-ES":
      "Una versió més recent de Waitron fa més de 14 dies que està en espera. {reason:upgrade_waiting}",
  },
  "upgrade.system_available": {
    en: "A system update is available for this box.",
    es: "Hay una actualización del sistema disponible para este servidor.",
    "eu-ES": "Sistemaren eguneratze bat eskuragarri dago Waitron zerbitzari honetarako.",
    "gl-ES": "Hai unha actualización do sistema dispoñible para este servidor.",
    "ca-ES": "Hi ha una actualització del sistema disponible per a aquest servidor.",
    "ca-ES-valencia": "Hi ha una actualització del sistema disponible per a este servidor.",
  },
  "upgrade.system_waiting": {
    en: "A system update for this box is more than 14 days old and not installed.",
    es: "Una actualización del sistema de este servidor tiene más de 14 días y no está instalada.",
    "eu-ES":
      "Waitron zerbitzari honen sistemaren eguneratze batek 14 egun baino gehiago ditu eta ez dago instalatuta.",
    "gl-ES":
      "Unha actualización do sistema deste servidor ten máis de 14 días e non está instalada.",
    "ca-ES":
      "Una actualització del sistema d’aquest servidor té més de 14 dies i no està instal·lada.",
    "ca-ES-valencia":
      "Una actualització del sistema d’este servidor té més de 14 dies i no està instal·lada.",
  },
  "spare.upgrade_failed": {
    en: "The spare box could not be upgraded to Waitron {toVersion}. It still runs {runningVersion}.",
    es: "El servidor de reserva no se ha podido actualizar a Waitron {toVersion}. Sigue con la versión {runningVersion}.",
    "eu-ES":
      "Ezin izan da ordezko Waitron zerbitzaria Waitron {toVersion} bertsiora eguneratu. {runningVersion} bertsioarekin jarraitzen du.",
    "gl-ES":
      "O servidor de reserva non se puido actualizar a Waitron {toVersion}. Segue coa versión {runningVersion}.",
    "ca-ES":
      "El servidor de reserva no s’ha pogut actualitzar a Waitron {toVersion}. Continua amb la versió {runningVersion}.",
  },
  "spare.system_behind": {
    en: "The spare box's own system is missing security fixes.",
    es: "Al sistema del servidor de reserva le faltan correcciones de seguridad.",
    "eu-ES": "Ordezko Waitron zerbitzariaren sistemari segurtasun-zuzenketak falta zaizkio.",
    "gl-ES": "Ao sistema do servidor de reserva fáltanlle correccións de seguridade.",
    "ca-ES": "Al sistema del servidor de reserva li falten correccions de seguretat.",
  },
  "customer_menu.unreachable": {
    en: "Customers may be unable to open your online menu.",
    es: "Es posible que los clientes no puedan abrir tu carta en línea.",
    "eu-ES": "Baliteke bezeroek zure lineako karta ireki ezin izatea.",
    "gl-ES": "É posible que a clientela non poida abrir a túa carta en liña.",
    "ca-ES": "Pot ser que els clients no puguin obrir la teva carta en línia.",
    "ca-ES-valencia": "Pot ser que els clients no puguen obrir la teua carta en línia.",
  },
  // The words of `cloud.ended`, which this file cannot import.
  "customer_menu.cloud_ended": {
    en: "Cloud access for this box has ended. It was stopped here or in Waitron Cloud.",
    es: "El acceso a Cloud de este servidor ha terminado. Se detuvo aquí o en Waitron Cloud.",
    "eu-ES":
      "Waitron zerbitzari honen Clouderako sarbidea amaitu da. Hemen edo Waitron Clouden eten da.",
    "gl-ES": "Rematou o acceso deste servidor a Cloud. Detívose aquí ou en Waitron Cloud.",
    "ca-ES": "S’ha acabat l’accés a Cloud d’aquest servidor. S’ha aturat aquí o a Waitron Cloud.",
    "ca-ES-valencia":
      "S’ha acabat l’accés a Cloud d’este servidor. S’ha aturat ací o a Waitron Cloud.",
  },
  // The words of `cloud.replaced`, for the same reason.
  "customer_menu.box_replaced": {
    en: "Another box has replaced this one in Waitron Cloud.",
    es: "Otro servidor ha sustituido a este en Waitron Cloud.",
    "eu-ES": "Beste Waitron zerbitzari batek hau ordeztu du Waitron Clouden.",
    "gl-ES": "Outro servidor substituíu este en Waitron Cloud.",
    "ca-ES": "Un altre servidor ha substituït aquest a Waitron Cloud.",
    "ca-ES-valencia": "Un altre servidor ha substituït este a Waitron Cloud.",
  },
  "clock.jump_detected": {
    en: "This device's clock went backwards: it changed by {wallClockDeltaSeconds} seconds. Check its date and time.",
    es: "La hora de este servidor ha retrocedido: ha cambiado {wallClockDeltaSeconds} segundos. Revisa su fecha y hora.",
    "eu-ES":
      "Gailu honen erlojuak atzera egin du. Aldaketa segundotan: {wallClockDeltaSeconds}. Egiaztatu data eta ordua.",
    "gl-ES":
      "O reloxo deste servidor foi cara atrás. A hora cambiou {wallClockDeltaSeconds} segundos. Comproba a súa data e hora.",
    "ca-ES":
      "El rellotge d’aquest servidor ha anat enrere: l’hora ha canviat {wallClockDeltaSeconds} segons. Comprova’n la data i l’hora.",
    "ca-ES-valencia":
      "El rellotge d’este servidor ha anat arrere: l’hora ha canviat {wallClockDeltaSeconds} segons. Comprova’n la data i l’hora.",
  },
  "fiscal.registro_rechazado": {
    en: "The tax agency (AEAT) rejected an invoice record: {mensaje} (code {codigo}). The record and AEAT's answer are on Fiscal filing. Waitron keeps sending later records.",
    es: "La AEAT ha rechazado un registro de facturación: {mensaje} (código {codigo}). El registro y la respuesta de la AEAT están en Remisión a la AEAT. Waitron sigue enviando los registros posteriores.",
    "ca-ES":
      "L’Agència Tributària (AEAT) ha rebutjat un registre de facturació: {mensaje} (codi {codigo}). El registre i la resposta de l’AEAT són a «Enviament fiscal». Waitron continua enviant els registres posteriors.",
    "ca-ES-valencia":
      "L’Agència Tributària (AEAT) ha rebutjat un registre de facturació: {mensaje} (codi {codigo}). El registre i la resposta de l’AEAT estan en «Enviament fiscal». Waitron continua enviant els registres posteriors.",
    "eu-ES":
      "Zerga Agentziak (AEAT) fakturazio-erregistro bat baztertu du: {mensaje} ({codigo} kodea). Erregistroa eta AEATren erantzuna «AEATri bidaltzea» orrian daude. Waitronek hurrengo erregistroak bidaltzen jarraituko du.",
    "gl-ES":
      "A Axencia Tributaria (AEAT) rexeitou un rexistro de facturación: {mensaje} (código {codigo}). O rexistro e a resposta están en «Envío á AEAT». Waitron segue a enviar os rexistros posteriores.",
  },
  "fiscal.correction_issued_again": {
    en: "The tax agency (AEAT) refused correction {number} because its date was in the future. Waitron issued it again as {newNumber}.",
    es: "La AEAT rechazó la rectificación {number} por tener una fecha futura. Waitron la ha emitido de nuevo como {newNumber}.",
    "ca-ES":
      "L’Agència Tributària (AEAT) ha rebutjat la rectificació {number} perquè tenia una data futura. Waitron l’ha tornada a emetre com a {newNumber}.",
    "eu-ES":
      "Zerga Agentziak (AEAT) {number} zuzenketa baztertu du, etorkizuneko data zuelako. Waitronek berriro jaulki du, {newNumber} zenbakiarekin.",
    "gl-ES":
      "A Axencia Tributaria (AEAT) rexeitou a rectificación {number} porque tiña unha data futura. Waitron volveu emitila como {newNumber}.",
  },
  "fiscal.aceptado_con_errores": {
    en: "The tax agency (AEAT) accepted an invoice record but reported a problem: {mensaje} (code {codigo}).",
    es: "La AEAT ha aceptado un registro de facturación, pero ha indicado un problema: {mensaje} (código {codigo}).",
    "ca-ES":
      "L’Agència Tributària (AEAT) ha acceptat un registre de facturació, però ha indicat un problema: {mensaje} (codi {codigo}).",
    "eu-ES":
      "Zerga Agentziak (AEAT) fakturazio-erregistro bat onartu du, baina arazo baten berri eman du: {mensaje} ({codigo} kodea).",
    "gl-ES":
      "A Axencia Tributaria (AEAT) aceptou un rexistro de facturación, pero sinalou un problema: {mensaje} (código {codigo}).",
  },
  "fiscal.estado_desconocido": {
    en: "The tax agency (AEAT) answered for an invoice record without a status Waitron recognises, said it already holds a record for this invoice and Waitron could not confirm it is this one, or gave no answer Waitron could be sure belongs to this record, so it is not known whether AEAT kept it. Waitron will send it again. AEAT's message, if any: {mensaje} (code {codigo}).",
    es: "La AEAT ha respondido sobre un registro de facturación sin un estado que Waitron reconozca, ha dicho que ya tiene un registro para esta factura y Waitron no ha podido confirmar que sea este, o no ha dado ninguna respuesta que Waitron pueda asegurar que corresponde a este registro, así que no se sabe si la AEAT lo ha guardado. Waitron lo volverá a enviar. Mensaje de la AEAT, si lo hay: {mensaje} (código {codigo}).",
    "ca-ES":
      "No se sap si l’Agència Tributària (AEAT) ha desat el registre de facturació. L’AEAT ha respost amb un estat que Waitron no reconeix, ha indicat que ja té un registre per a la factura sense que Waitron hagi pogut confirmar que és el mateix, o no ha donat cap resposta que es pugui atribuir amb certesa al registre. Waitron el tornarà a enviar. Missatge de l’AEAT, si n’hi ha: {mensaje} (codi {codigo}).",
    "ca-ES-valencia":
      "No se sap si l’Agència Tributària (AEAT) ha guardat el registre de facturació. L’AEAT ha respost amb un estat que Waitron no reconeix, ha indicat que ja té un registre per a la factura sense que Waitron haja pogut confirmar que és el mateix, o no ha donat cap resposta que es puga atribuir amb certesa al registre. Waitron el tornarà a enviar. Missatge de l’AEAT, si n’hi ha: {mensaje} (codi {codigo}).",
    "eu-ES":
      "Ez dakigu Zerga Agentziak (AEAT) fakturazio-erregistroa gorde duen. Baliteke Waitronek erantzuneko egoera ez ezagutzea, AEATk lehendik duen erregistroa hau dela baieztatu ezin izatea edo erantzuna erregistro honi dagokiola ziurtatu ezin izatea. Waitronek berriro bidaliko du. AEATren mezua, halakorik bada: {mensaje} ({codigo} kodea).",
    "gl-ES":
      "Non se sabe se a Axencia Tributaria (AEAT) gardou o rexistro de facturación. Pode que respondese cun estado que Waitron non recoñece, que indicase que xa ten un rexistro para esta factura que Waitron non puido confirmar como este mesmo, ou que non dese unha resposta que Waitron poida asociar con certeza a este rexistro. Waitron volverá envialo. Mensaxe da AEAT, se a hai: {mensaje} (código {codigo}).",
  },
  "fiscal.respuesta_descuadrada": {
    en: "The tax agency (AEAT) answered a submission with a different number of lines than the invoice records Waitron sent, so Waitron applied none of them and put each record back to be sent again. The records sent and AEAT's lines are on Fiscal filing.",
    es: "La AEAT ha respondido a un envío con un número de líneas distinto del de registros de facturación que Waitron envió, así que Waitron no ha aplicado ninguna y ha vuelto a dejar cada registro pendiente de enviar. Los registros enviados y las líneas de la AEAT están en Remisión a la AEAT.",
    "ca-ES":
      "El nombre de línies de la resposta de l’Agència Tributària (AEAT) no coincideix amb el de registres de facturació enviats. No s’ha aplicat cap resposta. Els registres tornen a estar pendents d’enviament. Els registres enviats i les línies de la resposta són a «Enviament fiscal».",
    "ca-ES-valencia":
      "El nombre de línies de la resposta de l’Agència Tributària (AEAT) no coincidix amb el de registres de facturació enviats. No s’ha aplicat cap resposta. Els registres tornen a estar pendents d’enviament. Els registres enviats i les línies de la resposta estan en «Enviament fiscal».",
    "eu-ES":
      "Zerga Agentziaren (AEAT) erantzuneko lerro kopurua ez dator bat bidalitako fakturazio-erregistroen kopuruarekin. Waitronek ez du lerro bakar bat ere aplikatu eta erregistroak berriz bidaltzeko ilaran jarri ditu. Bidalitako erregistroak eta AEATren lerroak «AEATri bidaltzea» orrian daude.",
    "gl-ES":
      "A Axencia Tributaria (AEAT) respondeu cun número de liñas distinto do de rexistros de facturación que Waitron enviou. Waitron non aplicou ningunha das respostas e deixou os rexistros pendentes de enviar de novo. Os rexistros enviados e as liñas da resposta están en «Envío á AEAT».",
  },
  "fiscal.reconcile_not_checked": {
    en: "Waitron could not fully check your invoices against the tax agency's (AEAT) list.",
    es: "Waitron no ha podido comprobar por completo las facturas con la lista de la AEAT.",
    "ca-ES":
      "Waitron no ha pogut comprovar del tot les factures amb la llista de l’Agència Tributària (AEAT).",
    "eu-ES":
      "Waitronek ezin izan du osorik egin zure fakturen eta Zerga Agentziaren (AEAT) zerrendaren arteko alderaketa.",
    "gl-ES":
      "Waitron non puido comprobar por completo as facturas coa lista da Axencia Tributaria (AEAT).",
    items: {
      param: "periods",
      en: "{month:month}, {left:not_checked}.",
      es: "{month:month}, {left:not_checked}.",
      "ca-ES": "{month:month}, {left:not_checked}.",
      "eu-ES": "{month:month}, {left:not_checked}.",
      "gl-ES": "{month:month}, {left:not_checked}.",
    },
  },
  "fiscal.duplicado_anulado": {
    en: "The tax agency (AEAT) already holds this invoice record as cancelled. The record and AEAT's answer are on Fiscal filing.",
    es: "La AEAT ya tiene este registro de facturación como anulado. El registro y la respuesta de la AEAT están en Remisión a la AEAT.",
    "ca-ES":
      "L’Agència Tributària (AEAT) ja té aquest registre de facturació com a anul·lat. El registre i la resposta de l’AEAT són a «Enviament fiscal».",
    "ca-ES-valencia":
      "L’Agència Tributària (AEAT) ja té este registre de facturació com a anul·lat. El registre i la resposta de l’AEAT estan en «Enviament fiscal».",
    "eu-ES":
      "Zerga Agentziak (AEAT) baliogabetuta dauka dagoeneko fakturazio-erregistro hau. Erregistroa eta AEATren erantzuna «AEATri bidaltzea» orrian daude.",
    "gl-ES":
      "A Axencia Tributaria (AEAT) xa ten este rexistro de facturación como anulado. O rexistro e a resposta están en «Envío á AEAT».",
  },
  "fiscal.anulacion_retenida": {
    en: "A cancellation was not sent because the tax agency (AEAT) refused the original invoice. The cancellation is on Fiscal filing, and Waitron keeps sending later records.",
    es: "No se ha enviado una anulación porque la AEAT rechazó la factura original. La anulación está en Remisión a la AEAT y Waitron sigue enviando los registros posteriores.",
    "ca-ES":
      "No s’ha enviat una anul·lació perquè l’Agència Tributària (AEAT) va rebutjar la factura original. L’anul·lació és a «Enviament fiscal». Waitron continua enviant els registres posteriors.",
    "ca-ES-valencia":
      "No s’ha enviat una anul·lació perquè l’Agència Tributària (AEAT) va rebutjar la factura original. L’anul·lació està en «Enviament fiscal». Waitron continua enviant els registres posteriors.",
    "eu-ES":
      "Ez da baliogabetzea bidali, Zerga Agentziak (AEAT) jatorrizko faktura baztertu duelako. Baliogabetzea «AEATri bidaltzea» orrian dago eta Waitronek hurrengo erregistroak bidaltzen jarraitzen du.",
    "gl-ES":
      "Non se enviou unha anulación porque a Axencia Tributaria (AEAT) rexeitou a factura orixinal. A anulación está en «Envío á AEAT». Waitron segue a enviar os rexistros posteriores.",
  },
  "fiscal.huella_divergente": {
    en: "An invoice record's fingerprint does not match the copy the tax agency (AEAT) holds. The record and AEAT's answer are on Fiscal filing.",
    es: "La huella de un registro de facturación no coincide con la copia de la AEAT. El registro y la respuesta de la AEAT están en Remisión a la AEAT.",
    "ca-ES":
      "L’empremta d’un registre de facturació no coincideix amb la de la còpia que té l’Agència Tributària (AEAT). El registre i la resposta de l’AEAT són a «Enviament fiscal».",
    "ca-ES-valencia":
      "L’empremta d’un registre de facturació no coincidix amb la de la còpia que té l’Agència Tributària (AEAT). El registre i la resposta de l’AEAT estan en «Enviament fiscal».",
    "eu-ES":
      "Fakturazio-erregistro baten hatz-marka ez dator bat Zerga Agentziak (AEAT) duen kopiarekin. Erregistroa eta AEATren erantzuna «AEATri bidaltzea» orrian daude.",
    "gl-ES":
      "A pegada dun rexistro de facturación non coincide coa da copia que ten a Axencia Tributaria (AEAT). O rexistro e a resposta están en «Envío á AEAT».",
  },
  "fiscal.environment_mismatch": {
    en: "An invoice record was made for the tax agency's {recordEnvironment:filing_service} service, but this box sends to {hostEnvironment:filing_service}. That record and the later ones on its chain are kept on this box and not sent; sales carry on. Keep the box running and note when this appeared.",
    es: "Un registro de facturación se creó para el servicio de {recordEnvironment:filing_service} de la AEAT, pero este servidor envía a {hostEnvironment:filing_service}. Ese registro y los posteriores de su cadena se guardan en este servidor y no se envían; las ventas continúan. Mantén el servidor encendido y anota cuándo ha aparecido esto.",
    "ca-ES":
      "S’ha creat un registre de facturació per al servei de {recordEnvironment:filing_service} de l’AEAT, però el servidor envia els registres al de {hostEnvironment:filing_service}. El servidor conserva el registre i els posteriors de la mateixa cadena sense enviar-los. Les vendes continuen. Deixa el servidor en funcionament i anota quan ha aparegut l’avís.",
    "eu-ES":
      "Fakturazio-erregistro bat Zerga Agentziaren zerbitzu honetarako sortu da: {recordEnvironment:filing_service}. Waitron zerbitzari honen helmuga, ordea, hau da: {hostEnvironment:filing_service}. Erregistro hori eta kateko hurrengoak hemen gordetzen dira bidali gabe. Salmentek aurrera jarraitzen dute. Utzi zerbitzaria martxan eta jaso noiz agertu den abisua.",
    "gl-ES":
      "Creouse un rexistro de facturación para o servizo de {recordEnvironment:filing_service} da Axencia Tributaria, pero este servidor envía a {hostEnvironment:filing_service}. O servidor garda ese rexistro e os posteriores da súa cadea sen envialos. As vendas continúan. Mantén o servidor acendido e anota cando apareceu este aviso.",
  },
  "fiscal.environment_unknown": {
    en: "An invoice record does not say which tax agency service it was made for. That record and the later ones on its chain are kept on this box and not sent; sales carry on. Keep the box running and note when this appeared.",
    es: "Un registro de facturación no indica para qué servicio de la AEAT se creó. Ese registro y los posteriores de su cadena se guardan en este servidor y no se envían; las ventas continúan. Mantén el servidor encendido y anota cuándo ha aparecido esto.",
    "ca-ES":
      "Un registre de facturació no indica per a quin servei de l’AEAT es va crear. El servidor conserva el registre i els posteriors de la mateixa cadena sense enviar-los. Les vendes continuen. Deixa el servidor en funcionament i anota quan ha aparegut l’avís.",
    "eu-ES":
      "Fakturazio-erregistro batek ez du adierazten Zerga Agentziaren zer zerbitzutarako sortu den. Erregistro hori eta kateko hurrengoak hemen gordetzen dira bidali gabe. Salmentek aurrera jarraitzen dute. Utzi Waitron zerbitzaria martxan eta jaso noiz agertu den abisua.",
    "gl-ES":
      "Un rexistro de facturación non indica para que servizo da Axencia Tributaria se creou. O servidor garda ese rexistro e os posteriores da súa cadea sen envialos. As vendas continúan. Mantén o servidor acendido e anota cando apareceu este aviso.",
  },
  "fiscal.record_totals_disagree": {
    en: "An invoice's totals do not match its tax lines. The tax agency accepts it, but check that sale's prices. The invoice is on Fiscal filing.",
    es: "Los totales de una factura no coinciden con sus líneas de impuestos. La AEAT la acepta, pero revisa los precios de esa venta. La factura está en Remisión a la AEAT.",
    "ca-ES":
      "Els totals d’una factura no coincideixen amb les línies d’impostos. L’AEAT l’accepta, però revisa els preus de la venda. La factura és a «Enviament fiscal».",
    "ca-ES-valencia":
      "Els totals d’una factura no coincidixen amb les línies d’impostos. L’AEAT l’accepta, però revisa els preus de la venda. La factura està en «Enviament fiscal».",
    "eu-ES":
      "Faktura baten guztizkoak ez datoz bat zerga-lerroekin. Zerga Agentziak onartzen du, baina egiaztatu salmentaren prezioak. Faktura «AEATri bidaltzea» orrian dago.",
    "gl-ES":
      "Os totais dunha factura non coinciden coas súas liñas de impostos. A Axencia Tributaria acéptaa, pero convén comprobar os prezos desa venda. A factura está en «Envío á AEAT».",
  },
  "fiscal.fingerprint_mismatch": {
    en: "Invoice action refused: fingerprint check failed.",
    es: "Operación de factura rechazada: ha fallado la comprobación de la huella.",
    "ca-ES":
      "S’ha rebutjat l’operació sobre la factura perquè ha fallat la comprovació de l’empremta.",
    "eu-ES": "Fakturaren eragiketa ukatu da. Hatz-markaren egiaztapenak huts egin du.",
    "gl-ES": "Non se puido realizar a acción na factura porque fallou a comprobación da pegada.",
  },
  "fiscal.record_already_corrected": {
    en: "This invoice record already has a correction.",
    es: "Este registro de facturación ya tiene una subsanación.",
    "ca-ES": "Aquest registre de facturació ja té una correcció.",
    "ca-ES-valencia": "Este registre de facturació ja té una correcció.",
    "eu-ES": "Fakturazio-erregistro honek badu zuzenketa bat.",
    "gl-ES": "Este rexistro de facturación xa ten unha corrección.",
  },
  "fiscal.remedy_invalid": {
    en: "The correction was refused because its invoice reference or correction flag is invalid.",
    es: "La subsanación se ha rechazado porque la referencia de la factura o la marca de subsanación no es válida.",
    "ca-ES":
      "S’ha rebutjat la correcció perquè la referència de la factura o la marca de correcció no és vàlida.",
    "eu-ES":
      "Zuzenketa baztertu da, fakturaren erreferentzia edo zuzenketa-adierazlea baliogabea delako.",
    "gl-ES":
      "Rexeitouse a corrección porque a referencia á factura ou o indicador de corrección non é válido.",
  },
  "fiscal.record_flagged": {
    en: "An invoice record has something the tax agency (AEAT) accepts, though it may point it out. It is sent to AEAT like any other record; the invoice and the fields involved are on Fiscal filing.",
    es: "Un registro de facturación tiene algo que la AEAT acepta, aunque puede señalarlo. Se envía a la AEAT como cualquier otro; la factura y los campos afectados están en Remisión a la AEAT.",
    "ca-ES":
      "Un registre de facturació conté dades que l’Agència Tributària (AEAT) accepta, tot i que pot assenyalar-les. S’envia a l’AEAT com qualsevol altre registre. La factura i els camps afectats són a «Enviament fiscal».",
    "ca-ES-valencia":
      "Un registre de facturació conté dades que l’Agència Tributària (AEAT) accepta, tot i que pot assenyalar-les. S’envia a l’AEAT com qualsevol altre registre. La factura i els camps afectats estan en «Enviament fiscal».",
    "eu-ES":
      "Fakturazio-erregistro batek Zerga Agentziak (AEAT) onartzen duen zerbait du, nahiz eta balitekeen Agentziak ohartarazpena egitea. Beste edozein erregistro bezala bidaltzen zaio AEATri. Faktura eta dagozkion eremuak «AEATri bidaltzea» orrian daude.",
    "gl-ES":
      "Un rexistro de facturación contén datos que a Axencia Tributaria (AEAT) admite, aínda que pode sinalalos. Waitron envíao coma calquera outro rexistro. A factura e os campos afectados están en «Envío á AEAT».",
  },
  "fiscal.reconcile_no_trace": {
    en: "Invoice {numSerieFactura} was sent, but the tax agency (AEAT) has no record of it. Waitron has already queued it to be sent once more, so it will not send it again by itself; it asks AEAT about it again every day. Keep the box running and note when this appeared.",
    es: "La factura {numSerieFactura} se envió, pero la AEAT no tiene constancia de ella. Waitron ya la ha vuelto a poner en cola para enviarla una vez más, así que no la volverá a enviar por su cuenta; cada día vuelve a consultarla a la AEAT. Mantén el servidor encendido y anota cuándo ha aparecido esto.",
    "ca-ES":
      "S’ha enviat la factura {numSerieFactura}, però l’Agència Tributària (AEAT) no en té constància. Waitron ja l’ha posada a la cua per a un únic reenviament. No la tornarà a enviar automàticament. Cada dia en consulta l’estat a l’AEAT. Deixa el servidor en funcionament i anota quan ha aparegut l’avís.",
    "ca-ES-valencia":
      "S’ha enviat la factura {numSerieFactura}, però l’Agència Tributària (AEAT) no en té constància. Waitron ja l’ha posada en la cua per a un únic reenviament. No la tornarà a enviar automàticament. Cada dia en consulta l’estat a l’AEAT. Deixa el servidor en funcionament i anota quan ha aparegut l’avís.",
    "eu-ES":
      "{numSerieFactura} faktura bidali da, baina Zerga Agentziak (AEAT) ez du haren erregistrorik. Waitronek behin jarri du jada berriro bidaltzeko ilaran eta ez du berriz bidaliko bere kabuz. Egunero galdetuko dio AEATri. Utzi Waitron zerbitzaria martxan eta jaso noiz agertu den abisua.",
    "gl-ES":
      "Enviouse a factura {numSerieFactura}, pero a Axencia Tributaria (AEAT) non ten constancia dela. Waitron xa a puxo na cola para un único reenvío e non volverá enviala por si só. Cada día volverá preguntar pola factura á AEAT. Mantén o servidor acendido e anota cando apareceu este aviso.",
  },
  "fiscal.reconcile_drift_errores": {
    en: "The tax agency (AEAT) now lists invoice {numSerieFactura} as accepted with errors, though it was recorded here as accepted. Waitron has updated its own record to match.",
    es: "La AEAT indica ahora que la factura {numSerieFactura} se aceptó con errores, aunque aquí constaba como aceptada. Waitron ha actualizado su registro para que coincida.",
    "ca-ES":
      "L’Agència Tributària (AEAT) ara mostra la factura {numSerieFactura} com a acceptada amb errors. Aquí constava com a acceptada. Waitron ha actualitzat el registre per fer-lo coincidir amb el de l’AEAT.",
    "ca-ES-valencia":
      "L’Agència Tributària (AEAT) ara mostra la factura {numSerieFactura} com a acceptada amb errors. Ací constava com a acceptada. Waitron ha actualitzat el registre per fer-lo coincidir amb el de l’AEAT.",
    "eu-ES":
      "Zerga Agentziak (AEAT) orain {numSerieFactura} faktura erroreekin onartutzat dauka. Hemen onartutzat zegoen. Waitronek bere erregistroa eguneratu du biak bat etor daitezen.",
    "gl-ES":
      "A Axencia Tributaria (AEAT) amosa agora a factura {numSerieFactura} como aceptada con erros. Aquí figuraba como aceptada. Waitron actualizou o seu rexistro para que coincida co da AEAT.",
  },
  "fiscal.reconcile_drift_anulada": {
    en: "The tax agency (AEAT) lists invoice {numSerieFactura} as cancelled, but it was not voided here. Waitron leaves its own record of the invoice as it is and asks AEAT about it again every day. Keep the box running and note when this appeared.",
    es: "La AEAT indica que la factura {numSerieFactura} está anulada, pero aquí no se anuló. Waitron deja su propio registro de la factura tal como está y cada día vuelve a consultarla a la AEAT. Mantén el servidor encendido y anota cuándo ha aparecido esto.",
    "ca-ES":
      "La factura {numSerieFactura} consta com a anul·lada a l’Agència Tributària (AEAT), però aquí no es va anul·lar. Waitron manté el registre sense canvis i cada dia en consulta l’estat a l’AEAT. Deixa el servidor en funcionament i anota quan ha aparegut l’avís.",
    "ca-ES-valencia":
      "La factura {numSerieFactura} consta com a anul·lada a l’Agència Tributària (AEAT), però ací no es va anul·lar. Waitron manté el registre sense canvis i cada dia en consulta l’estat a l’AEAT. Deixa el servidor en funcionament i anota quan ha aparegut l’avís.",
    "eu-ES":
      "Zerga Agentziak (AEAT) {numSerieFactura} faktura baliogabetutzat dauka, baina hemen ez da baliogabetu. Waitronek bere erregistroa bere horretan utzi du eta egunero galdetuko dio AEATri. Utzi Waitron zerbitzaria martxan eta jaso noiz agertu den abisua.",
    "gl-ES":
      "A Axencia Tributaria (AEAT) ten a factura {numSerieFactura} como anulada, pero aquí non se anulou. Waitron conserva o seu rexistro tal como está e volve preguntar cada día á AEAT. Mantén o servidor acendido e anota cando apareceu este aviso.",
  },
  "fiscal.submission_delayed": {
    ...SUBMISSION_DELAYED_WORDS,
    "ca-ES":
      "Fa {hours} hores que hi ha {count} registres fiscals pendents d’arribar a l’Agència Tributària. Si l’espera continua, comprova la validesa del certificat fiscal.",
    one: {
      param: "count",
      ...SUBMISSION_DELAYED_WORDS,
      "ca-ES":
        "Fa {hours} hores que hi ha {count} registre fiscal pendent d’arribar a l’Agència Tributària. Si l’espera continua, comprova la validesa del certificat fiscal.",
    },
    variants: {
      faulted: {
        mode: "replace",
        en: "The tax agency (AEAT) answered the oldest waiting fiscal record with a technical error of its own (code {codigo}). It has waited {hours} hours, and the box keeps sending it again. Fiscal records waiting: {count}.",
        es: "La AEAT ha respondido al registro fiscal pendiente más antiguo con un error técnico propio (código {codigo}). Lleva {hours} horas pendiente y el servidor lo sigue enviando. Registros fiscales pendientes: {count}.",
        "ca-ES":
          "L’Agència Tributària (AEAT) ha respost al registre fiscal pendent més antic amb un error tècnic propi (codi {codigo}). Fa {hours} hores que espera i el servidor el continua enviant. Registres fiscals pendents: {count}.",
        "eu-ES":
          "Zerga Agentziak (AEAT) bere errore tekniko batekin erantzun dio zain dagoen zerga-erregistro zaharrenari ({codigo} kodea). {hours} ordu daramatza zain, eta Waitron zerbitzariak bidaltzen jarraitzen du. Zain dauden zerga-erregistroak: {count}.",
        "gl-ES":
          "A Axencia Tributaria (AEAT) respondeu ao rexistro fiscal pendente máis antigo cun erro técnico propio (código {codigo}). Leva {hours} horas á espera e o servidor segue enviándoo. Rexistros fiscais pendentes: {count}.",
      },
      refused: {
        mode: "replace",
        en: "The tax agency (AEAT) refused a whole sending of fiscal records: “{mensaje}” (code {codigo}). Sales continue. Fiscal records waiting: {count}.",
        es: "La AEAT ha rechazado un envío completo de registros fiscales: «{mensaje}» (código {codigo}). Las ventas continúan. Registros fiscales pendientes: {count}.",
        "ca-ES":
          "L’Agència Tributària (AEAT) ha rebutjat un enviament complet de registres fiscals: «{mensaje}» (codi {codigo}). Les vendes continuen. Registres fiscals pendents: {count}.",
        "eu-ES":
          "Zerga Agentziak (AEAT) zerga-erregistroen bidalketa oso bat baztertu du: «{mensaje}» ({codigo} kodea). Salmentek aurrera jarraitzen dute. Zain dauden zerga-erregistroak: {count}.",
        "gl-ES":
          "A Axencia Tributaria (AEAT) rexeitou un envío completo de rexistros fiscais: «{mensaje}» (código {codigo}). As vendas continúan. Rexistros fiscais pendentes: {count}.",
      },
    },
  },
  "fiscal.filing_cases_open": {
    en: "{count} fiscal records need someone to decide what to do. They are on Fiscal filing, with any answer from AEAT.",
    es: "{count} registros fiscales necesitan que alguien decida qué hacer. Están en Remisión a la AEAT, con la respuesta de la AEAT si la hay.",
    "eu-ES":
      "{count} zerga-erregistrorekin zer egin erabaki behar da. «AEATri bidaltzea» orrian daude, AEATren erantzunekin batera, halakorik bada.",
    "gl-ES":
      "Hai {count} rexistros fiscais que precisan unha decisión. Están en «Envío á AEAT», coa resposta da AEAT se a hai.",
    "ca-ES":
      "{count} registres fiscals necessiten una decisió. Són a «Enviament fiscal», amb la resposta de l’AEAT si n’hi ha.",
    "ca-ES-valencia":
      "{count} registres fiscals necessiten una decisió. Estan en «Enviament fiscal», amb la resposta de l’AEAT si n’hi ha.",
    one: {
      param: "count",
      en: "1 fiscal record needs someone to decide what to do. It is on Fiscal filing, with any answer from AEAT.",
      es: "1 registro fiscal necesita que alguien decida qué hacer. Está en Remisión a la AEAT, con la respuesta de la AEAT si la hay.",
      "eu-ES":
        "Zerga-erregistro batekin zer egin erabaki behar da. «AEATri bidaltzea» orrian dago, AEATren erantzunarekin batera, halakorik bada.",
      "gl-ES":
        "Hai 1 rexistro fiscal que precisa unha decisión. Está en «Envío á AEAT», coa resposta da AEAT se a hai.",
      "ca-ES":
        "1 registre fiscal necessita una decisió. És a «Enviament fiscal», amb la resposta de l’AEAT si n’hi ha.",
      "ca-ES-valencia":
        "1 registre fiscal necessita una decisió. Està en «Enviament fiscal», amb la resposta de l’AEAT si n’hi ha.",
    },
  },
  "fiscal.awaiting_certificate": {
    en: "Fiscal records are waiting because no AEAT certificate is installed. Install it in Venue settings.",
    es: "Hay registros fiscales en espera porque no hay ningún certificado de la AEAT instalado. Instálalo en Ajustes del local.",
    "ca-ES":
      "Hi ha registres fiscals en espera perquè no hi ha cap certificat de l’AEAT instal·lat. Instal·la’l a «Ajustos del local».",
    "eu-ES":
      "Zerga-erregistroak zain daude, ez dagoelako AEATren ziurtagiririk instalatuta. Instalatu «Lokalaren ezarpenak» atalean.",
    "gl-ES":
      "Os rexistros fiscais están en espera porque non hai ningún certificado da AEAT instalado. Instálao en «Axustes do local».",
  },
  "fiscal.certificate_expiring": {
    en: "The AEAT certificate expires on {date:date}, in {days} days. Install the new one in Venue settings before then, or fiscal records will wait.",
    es: "El certificado de la AEAT caduca el {date:date}, dentro de {days} días. Instala el nuevo en Ajustes del local antes de esa fecha o los registros fiscales quedarán en espera.",
    "eu-ES":
      "AEATren ziurtagiria {days} egun barru iraungiko da ({date:date}). Instalatu berria ordurako «Lokalaren ezarpenak» atalean. Bestela, zerga-erregistroak zain geratuko dira.",
    "gl-ES":
      "O certificado da AEAT caduca o {date:date} (días que quedan: {days}). Se non instalas o novo en «Axustes do local» antes desa data, os rexistros fiscais quedarán en espera.",
    "ca-ES":
      "El certificat de l’AEAT caduca el {date:date}, d’aquí a {days} dies. Instal·la el nou a «Ajustos del local» abans del venciment o els registres fiscals quedaran en espera.",
    "ca-ES-valencia":
      "El certificat de l’AEAT caduca el {date:date}, d’ací a {days} dies. Instal·la el nou a «Ajustos del local» abans del venciment o els registres fiscals quedaran en espera.",
    one: {
      param: "days",
      en: "The AEAT certificate expires on {date:date}, in {days} day. Install the new one in Venue settings before then, or fiscal records will wait.",
      es: "El certificado de la AEAT caduca el {date:date}, dentro de {days} día. Instala el nuevo en Ajustes del local antes de esa fecha o los registros fiscales quedarán en espera.",
      "eu-ES":
        "Egun {days} falta da AEATren ziurtagiria iraungitzeko ({date:date}). Instalatu berria ordurako «Lokalaren ezarpenak» atalean. Bestela, zerga-erregistroak zain geratuko dira.",
      "gl-ES":
        "O certificado da AEAT caduca o {date:date} (días que quedan: {days}). Se non instalas o novo en «Axustes do local» antes desa data, os rexistros fiscais quedarán en espera.",
      "ca-ES":
        "El certificat de l’AEAT caduca el {date:date}, d’aquí a {days} dia. Instal·la el nou a «Ajustos del local» abans del venciment o els registres fiscals quedaran en espera.",
      "ca-ES-valencia":
        "El certificat de l’AEAT caduca el {date:date}, d’ací a {days} dia. Instal·la el nou a «Ajustos del local» abans del venciment o els registres fiscals quedaran en espera.",
    },
  },
  "fiscal.certificate_not_accepted": {
    en: "AEAT did not accept the installed AEAT certificate on {date:date}. Sales continue, but fiscal records wait. Install a new one in Venue settings.",
    es: "La AEAT no aceptó el certificado de la AEAT instalado el {date:date}. Las ventas continúan, pero los registros fiscales esperan. Instala uno nuevo en Ajustes del local.",
    "ca-ES":
      "El {date:date} l’AEAT no va acceptar el certificat instal·lat. Les vendes continuen, però els registres fiscals queden en espera. Instal·la’n un de nou a «Ajustos del local».",
    "eu-ES":
      "AEATk ez du instalatutako ziurtagiria onartu ({date:date}). Salmentek aurrera jarraitzen dute, baina zerga-erregistroak zain daude. Instalatu ziurtagiri berria «Lokalaren ezarpenak» atalean.",
    "gl-ES":
      "A AEAT non aceptou o certificado instalado o {date:date}. As vendas continúan, pero os rexistros fiscais quedan en espera. Instala un novo en «Axustes do local».",
  },
  "fiscal.certificate_expired": {
    en: "The AEAT certificate expired on {date:date}. Sales continue, but fiscal records wait until you install a new one in Venue settings.",
    es: "El certificado de la AEAT caducó el {date:date}. Las ventas continúan, pero los registros fiscales esperan hasta que instales uno nuevo en Ajustes del local.",
    "ca-ES":
      "El certificat de l’AEAT va caducar el {date:date}. Les vendes continuen, però els registres fiscals queden en espera fins que n’instal·lis un de nou a «Ajustos del local».",
    "ca-ES-valencia":
      "El certificat de l’AEAT va caducar el {date:date}. Les vendes continuen, però els registres fiscals queden en espera fins que n’instal·les un de nou a «Ajustos del local».",
    "eu-ES":
      "AEATren ziurtagiria iraungi da ({date:date}). Salmentek aurrera jarraitzen dute, baina zerga-erregistroak zain geratuko dira «Lokalaren ezarpenak» atalean ziurtagiri berria instalatu arte.",
    "gl-ES":
      "O certificado da AEAT caducou o {date:date}. As vendas continúan, pero os rexistros fiscais quedan en espera ata que instales un novo en «Axustes do local».",
  },
  "payment.online_attention": {
    en: "Online payments —",
    es: "Pagos en línea —",
    "ca-ES": "Pagaments en línia —",
    "ca-ES-valencia": "Pagaments en línia —",
    "eu-ES": "Lineako ordainketak —",
    "gl-ES": "Pagamentos en liña —",
    items: {
      param: "payments",
      en: "Order {orderNumber}{reference:online_reference} {outcome:online_payment}",
      es: "El pedido {orderNumber}{reference:online_reference} {outcome:online_payment}",
      "ca-ES": "La comanda {orderNumber}{reference:online_reference} {outcome:online_payment}",
      "ca-ES-valencia":
        "La comanda {orderNumber}{reference:online_reference} {outcome:online_payment}",
      "eu-ES": "{orderNumber}. eskaera{reference:online_reference} {outcome:online_payment}",
      "gl-ES": "O pedido {orderNumber}{reference:online_reference} {outcome:online_payment}",
    },
  },
  "payment.capture_mismatch": {
    en: "The card amount differs.",
    es: "El importe de la tarjeta no coincide.",
    "eu-ES": "Txartelaren zenbatekoa ez dator bat.",
    "gl-ES": "O importe da tarxeta non coincide.",
    "ca-ES": "L’import de la targeta no coincideix.",
    "ca-ES-valencia": "L’import de la targeta no coincidix.",
    items: {
      param: "payments",
      en: "Order {orderNumber}, {provider:card_provider} {externalRef} (Waitron {paymentRef}): Waitron requested {requestedAmount:money}; the card provider reported {reportedAmount:money}.",
      es: "Pedido {orderNumber}, {provider:card_provider} {externalRef} (Waitron {paymentRef}): Waitron solicitó {requestedAmount:money}; el proveedor de pagos indicó {reportedAmount:money}.",
      "eu-ES":
        "{orderNumber}. eskaera, {provider:card_provider} {externalRef} (Waitron {paymentRef}). Waitronek {requestedAmount:money} eskatu ditu eta txartel-hornitzaileak {reportedAmount:money} jakinarazi ditu.",
      "gl-ES":
        "Pedido {orderNumber}, {provider:card_provider} {externalRef} (Waitron {paymentRef}): Waitron solicitou {requestedAmount:money} e o provedor de pagamentos indicou {reportedAmount:money}.",
      "ca-ES":
        "Comanda {orderNumber}, {provider:card_provider} {externalRef} (Waitron {paymentRef}): Waitron va sol·licitar {requestedAmount:money} i el proveïdor va indicar {reportedAmount:money}.",
    },
  },
  "payment.affiliate_rejected": {
    en: "SumUp rejected Waitron's partner key for payment {paymentRef}. Waitron retried without it.",
    es: "SumUp rechazó la clave de socio de Waitron para el pago {paymentRef}. Waitron volvió a intentarlo sin ella.",
    "eu-ES":
      "SumUpek Waitronen bazkide-gakoa baztertu du {paymentRef} ordainketan. Waitron berriro saiatu da gakorik gabe.",
    "gl-ES":
      "SumUp rexeitou a chave de socio de Waitron para o pagamento {paymentRef}. Waitron volveu tentalo sen esa chave.",
    "ca-ES":
      "SumUp ha rebutjat la clau de soci de Waitron per al pagament {paymentRef}. Waitron ho ha tornat a intentar sense la clau.",
  },
  "payment.pending_outcome_unactionable": {
    en: `Check card payment {paymentRef} and any refunds in the provider's own dashboard before charging again. If it is listed on Check card payments in Sales and tax, review it there.${MORE_EN}`,
    es: `Comprueba el pago con tarjeta {paymentRef} y sus devoluciones en el panel del proveedor antes de volver a cobrar. Si aparece en Comprobar pagos con tarjeta, en Ventas e impuestos, revísalo allí.${MORE_ES}`,
    "eu-ES": `Berriz kobratu aurretik, egiaztatu {paymentRef} txartel-ordainketa eta itzulketak hornitzailearen panelean. «Salmentak eta zergak» ataleko «Egiaztatu txartel bidezko ordainketak» orrian agertzen bada, berrikusi han.${MORE_EU}`,
    "gl-ES": `Comproba o pagamento con tarxeta {paymentRef} e as súas devolucións no panel do provedor antes de volver cobrar. Se aparece en «Comproba os pagamentos con tarxeta», dentro de «Vendas e impostos», revísao alí.${MORE_GL}`,
    "ca-ES": `Comprova el pagament amb targeta {paymentRef} i les possibles devolucions al tauler del proveïdor abans de tornar a cobrar. Si apareix a «Comprova els pagaments amb targeta», dins de «Vendes i impostos», revisa’l allà.${MORE_CA}`,
  },
  "payment.bill_settle_failed": {
    en: `A card payment of {amount:money} towards a bill was charged, but Waitron could not record it or issue the bill's invoice. Until it is recorded, the bill cannot be invoiced and what it charges cannot be changed. Waitron tries again by itself; to try now, open Check card payments in Sales and tax and, under Bill payments and refunds awaiting a card provider, press Check with provider. If recording keeps failing, this is a fault in Waitron or this box. Keep the order and payment details. Do not charge the card again.${MORE_EN}`,
    es: `Se cobró con tarjeta un pago de {amount:money} a cuenta de una cuenta, pero Waitron no ha podido registrarlo ni emitir la factura de la cuenta. Hasta que se registre, la cuenta no se puede facturar y no se puede cambiar su importe. Waitron lo vuelve a intentar por sí solo; para intentarlo ya, abre Comprobar pagos con tarjeta en Ventas e impuestos y, en Pagos de cuentas y devoluciones pendientes del proveedor de tarjetas, pulsa Consultar al proveedor. Si el registro sigue fallando, es un fallo de Waitron o de este servidor. Conserva los datos del pedido y del cobro. No vuelvas a cobrar la tarjeta.${MORE_ES}`,
    "eu-ES": `Kontu baterako {amount:money} kobratu dira txartelarekin, baina Waitronek ezin izan du ordainketa erregistratu edo faktura jaulki. Erregistratu arte, ezin da kontua fakturatu edo haren zenbatekoa aldatu. Waitron bere kabuz saiatuko da berriro. Orain saiatzeko, ireki «Salmentak eta zergak» ataleko «Egiaztatu txartel bidezko ordainketak» orria eta sakatu «Egiaztatu hornitzailearekin» hornitzailearen zain dauden kontuen ordainketa eta itzulketetan. Huts egiten jarraituz gero, arazoa Waitronen edo Waitron zerbitzari honetan dago. Gorde eskaeraren eta ordainketaren datuak. Ez kobratu berriz txartelarekin.${MORE_EU}`,
    "gl-ES": `Fíxose un pagamento con tarxeta de {amount:money}, pero Waitron non puido rexistralo na conta nin emitir a factura. Ata que se rexistre o pagamento, a conta non se pode facturar nin se pode cambiar o seu importe. Waitron volverá tentalo automaticamente. Para tentalo agora, abre «Comproba os pagamentos con tarxeta» en «Vendas e impostos» e preme «Comproba co provedor» na sección «Pagamentos e devolucións de contas pendentes do provedor». Se segue fallando, hai un problema con Waitron ou con este servidor. Conserva os datos do pedido e do pagamento. Non volvas cobrar na tarxeta.${MORE_GL}`,
    "ca-ES": `S’ha fet un cobrament amb targeta de {amount:money} per pagar un compte, però Waitron no ha pogut registrar el pagament ni emetre la factura del compte. Fins que es registri, no es pot facturar el compte ni canviar-ne l’import. Waitron ho torna a intentar automàticament. Per tornar-ho a intentar ara, obre «Comprova els pagaments amb targeta» dins de «Vendes i impostos» i prem «Comprova amb el proveïdor» a «Pagaments i devolucions de comptes pendents del proveïdor». Si el registre continua fallant, hi ha un problema amb Waitron o amb aquest servidor. Conserva les dades de la comanda i del pagament. No tornis a cobrar la targeta.${MORE_CA}`,
    "ca-ES-valencia": `S’ha fet un cobrament amb targeta de {amount:money} per pagar un compte, però Waitron no ha pogut registrar el pagament ni emetre la factura del compte. Fins que es registre, no es pot facturar el compte ni canviar-ne l’import. Waitron ho torna a intentar automàticament. Per tornar-ho a intentar ara, obri «Comprova els pagaments amb targeta» dins de «Vendes i impostos» i prem «Comprova amb el proveïdor» a «Pagaments i devolucions de comptes pendents del proveïdor». Si el registre continua fallant, hi ha un problema amb Waitron o amb este servidor. Conserva les dades de la comanda i del pagament. No tornes a cobrar la targeta.${MORE_CA}`,
  },
  "payment.tender_refund_unresolved": {
    en: `A card refund of {amount:money} has been waiting for over an hour for the card provider to show what happened. Check the refund in the provider's own dashboard, and record the outcome it confirms. The original invoice is unchanged.${MORE_EN}`,
    es: `Una devolución de {amount:money} lleva más de una hora esperando a que el proveedor de pagos muestre qué pasó. Comprueba la devolución en el panel del proveedor y registra el resultado que confirme. La factura original no cambia.${MORE_ES}`,
    "eu-ES": `Txartelera egindako {amount:money} itzulketak ordubete baino gehiago darama hornitzailearen erantzunaren zain. Egiaztatu itzulketa hornitzailearen panelean eta erregistratu baieztatutako emaitza. Jatorrizko faktura ez da aldatu.${MORE_EU}`,
    "gl-ES": `Unha devolución de {amount:money} á tarxeta leva máis dunha hora pendente de resposta do provedor. Comproba a devolución no panel do provedor e rexistra o resultado que confirme. A factura orixinal mantense.${MORE_GL}`,
    "ca-ES": `Fa més d’una hora que una devolució amb targeta de {amount:money} espera que el proveïdor n’indiqui el resultat. Comprova la devolució al tauler del proveïdor i registra el resultat que et confirmi. La factura original es manté.${MORE_CA}`,
    "ca-ES-valencia": `Fa més d’una hora que una devolució amb targeta de {amount:money} espera que el proveïdor n’indique el resultat. Comprova la devolució al tauler del proveïdor i registra el resultat que et confirme. La factura original es manté.${MORE_CA}`,
  },
  "payment.tender_refund_outcome_conflict": {
    en: `The card provider's evidence for a refund of {amount:money} conflicts with a refund already recorded here. Check the payment and refund in the provider's own dashboard before resolving it.${MORE_EN}`,
    es: `La información del proveedor sobre una devolución de {amount:money} contradice una devolución ya registrada aquí. Comprueba el pago y la devolución en el panel del proveedor antes de resolverla.${MORE_ES}`,
    "eu-ES": `Txartel-hornitzaileak {amount:money} itzulketari buruz emandako datuak ez datoz bat hemen erregistratutako itzulketarekin. Egiaztatu ordainketa eta itzulketa hornitzailearen panelean arazoa konpondu aurretik.${MORE_EU}`,
    "gl-ES": `A información do provedor de pagamentos sobre unha devolución de {amount:money} contradí a que xa está rexistrada aquí. Comproba o pagamento e a devolución no panel do provedor antes de resolver a incidencia.${MORE_GL}`,
    "ca-ES": `Les dades del proveïdor sobre una devolució de {amount:money} contradiuen una devolució que Waitron ja té registrada. Comprova el pagament i la devolució al tauler del proveïdor abans de resoldre el cas.${MORE_CA}`,
  },
  "payment.refund_outcome_conflict": {
    en: `The card provider shows a refund of {amount:money} as made, which Waitron had already recorded as not made. Waitron has changed nothing: the money was refunded to the payer, so check the bill's payments against the provider's own dashboard.${MORE_EN}`,
    es: `El proveedor de pagos muestra como hecha una devolución de {amount:money} que Waitron ya había registrado como no hecha. Waitron no ha cambiado nada: el dinero se devolvió al cliente, así que revisa los pagos de la cuenta en el panel del proveedor.${MORE_ES}`,
    "eu-ES": `Txartel-hornitzailearen arabera, {amount:money} itzuli dira. Waitronek itzuli gabetzat erregistratuta zituen eta ez du ezer aldatu. Ordaindu zuenak dirua jaso du. Alderatu kontuaren ordainketak hornitzailearen panelekoekin.${MORE_EU}`,
    "gl-ES": `O provedor de pagamentos indica que se devolveron {amount:money} que Waitron xa rexistrara como non devoltos. Waitron non mudou ningún dato. Os cartos devolvéronse a quen pagou. Compara os pagamentos da conta cos do panel do provedor.${MORE_GL}`,
    "ca-ES": `El proveïdor indica que s’ha fet una devolució de {amount:money} que Waitron ja havia registrat com a no feta. Waitron no ha canviat res. Els diners s’han retornat a qui va pagar. Compara els pagaments del compte amb els del tauler del proveïdor.${MORE_CA}`,
  },
  "payment.refund_unresolved": {
    en: `A card refund of {amount:money} has been waiting for over an hour for the card provider to show what happened.${MORE_EN}`,
    es: `Una devolución con tarjeta de {amount:money} lleva más de una hora esperando a que el proveedor de pagos muestre qué pasó.${MORE_ES}`,
    "eu-ES": `Txartelera egindako {amount:money} itzulketak ordubete baino gehiago darama hornitzailearen erantzunaren zain.${MORE_EU}`,
    "gl-ES": `Unha devolución de {amount:money} á tarxeta leva máis dunha hora pendente de resposta do provedor.${MORE_GL}`,
    "ca-ES": `Fa més d’una hora que una devolució amb targeta de {amount:money} espera que el proveïdor n’indiqui el resultat.${MORE_CA}`,
    "ca-ES-valencia": `Fa més d’una hora que una devolució amb targeta de {amount:money} espera que el proveïdor n’indique el resultat.${MORE_CA}`,
  },
  "payment.reconcile_unsettled": {
    en: `A check found {count} card payments not confirmed in the card provider's records.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos con tarjeta que no constan en los registros del proveedor.${MORE_ES}${NOT_FIXED_ES}`,
    "eu-ES": `Egiaztapen batean hornitzailearen erregistroetan baieztatu gabeko {count} txartel-ordainketa aurkitu dira.${MORE_EU}${NOT_FIXED_EU}`,
    "gl-ES": `Nunha comprobación atopáronse {count} pagamentos con tarxeta sen confirmar nos rexistros do provedor.${MORE_GL}${NOT_FIXED_GL}`,
    "ca-ES": `Una comprovació ha trobat {count} pagaments amb targeta que el proveïdor no té confirmats als seus registres.${MORE_CA}${NOT_FIXED_CA}`,
  },
  "payment.reconcile_lost_settlement": {
    en: `A check found {count} payments the card provider says were paid, but that never finished here. Check those orders.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos que el proveedor de pagos indica como cobrados, pero que aquí no se completaron. Revisa esos pedidos.${MORE_ES}${NOT_FIXED_ES}`,
    "eu-ES": `Egiaztapen batean hornitzaileak kobratutzat dituen baina hemen amaitu ez diren {count} ordainketa aurkitu dira. Berrikusi eskaera horiek.${MORE_EU}${NOT_FIXED_EU}`,
    "gl-ES": `Nunha comprobación atopáronse {count} pagamentos que o provedor dá por cobrados, pero que aquí non se completaron. Revisa eses pedidos.${MORE_GL}${NOT_FIXED_GL}`,
    "ca-ES": `Una comprovació ha trobat {count} pagaments que el proveïdor dona per cobrats però que no s’han completat a Waitron. Revisa les comandes corresponents.${MORE_CA}${NOT_FIXED_CA}`,
  },
  "payment.reconcile_orphan": {
    en: `A check found {count} card payments taken for orders that were already closed or abandoned. Some may not be refunded automatically; check each payment.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos con tarjeta de pedidos ya cerrados o abandonados. Algunos pueden no devolverse automáticamente; revisa cada pago.${MORE_ES}${NOT_FIXED_ES}`,
    "eu-ES": `Egiaztapen batean itxita edo bertan behera utzita zeuden eskaerengatik kobratutako {count} txartel-ordainketa aurkitu dira. Baliteke batzuk automatikoki ez itzultzea. Egiaztatu ordainketa bakoitza.${MORE_EU}${NOT_FIXED_EU}`,
    "gl-ES": `Nunha comprobación atopáronse {count} pagamentos con tarxeta cobrados por pedidos que xa estaban pechados ou abandonados. Pode que algúns non se devolvan automaticamente. Revisa cada pagamento.${MORE_GL}${NOT_FIXED_GL}`,
    "ca-ES": `Una comprovació ha trobat {count} pagaments amb targeta de comandes que ja estaven tancades o abandonades quan es van cobrar. Pot ser que alguns no es retornin automàticament. Revisa cada pagament.${MORE_CA}${NOT_FIXED_CA}`,
    "ca-ES-valencia": `Una comprovació ha trobat {count} pagaments amb targeta de comandes que ja estaven tancades o abandonades quan es van cobrar. Pot ser que alguns no es retornen automàticament. Revisa cada pagament.${MORE_CA}${NOT_FIXED_CA}`,
  },
  "payment.reconcile_missing_local": {
    en: `A check found {count} payments reported by the card provider with no matching completed payment here.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos indicados por el proveedor sin un pago completado correspondiente aquí.${MORE_ES}${NOT_FIXED_ES}`,
    "eu-ES": `Egiaztapen batean hornitzaileak jakinarazitako {count} ordainketa aurkitu dira, hemen amaitutako ezein ordainketarekin bat ez datozenak.${MORE_EU}${NOT_FIXED_EU}`,
    "gl-ES": `Nunha comprobación atopáronse {count} pagamentos dos que informou o provedor e que non corresponden a ningún pagamento completado aquí.${MORE_GL}${NOT_FIXED_GL}`,
    "ca-ES": `Una comprovació ha trobat {count} pagaments indicats pel proveïdor sense cap pagament completat que hi correspongui aquí.${MORE_CA}${NOT_FIXED_CA}`,
    "ca-ES-valencia": `Una comprovació ha trobat {count} pagaments indicats pel proveïdor sense cap pagament completat que hi corresponga ací.${MORE_CA}${NOT_FIXED_CA}`,
  },
  "payment.reconcile_drift": {
    en: `A check found {count} card payments with a different amount in the card provider's records than recorded here.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos con tarjeta con un importe distinto en los registros del proveedor y aquí.${MORE_ES}${NOT_FIXED_ES}`,
    "eu-ES": `Egiaztapen batean {count} txartel-ordainketa aurkitu dira, hemen eta hornitzailearen erregistroetan zenbateko desberdinak dituztenak.${MORE_EU}${NOT_FIXED_EU}`,
    "gl-ES": `Nunha comprobación atopáronse {count} pagamentos con tarxeta cuxo importe nos rexistros do provedor é distinto do rexistrado aquí.${MORE_GL}${NOT_FIXED_GL}`,
    "ca-ES": `Una comprovació ha trobat {count} pagaments amb targeta amb un import diferent als registres del proveïdor i als de Waitron.${MORE_CA}${NOT_FIXED_CA}`,
  },
  "payment.reconcile_held": {
    one: {
      param: "count",
      en: "1 card payment for a closed order has a different amount in the card provider's records than recorded here. Waitron will not refund it. Record what was done on Check card payments in Sales and tax.",
      es: "1 pago con tarjeta de un pedido cerrado tiene un importe distinto en los registros del proveedor y aquí. Waitron no lo devolverá. Registra qué se hizo en Comprobar pagos con tarjeta, en Ventas e impuestos.",
      "eu-ES":
        "Itxitako eskaera baten txartel-ordainketa batek zenbateko desberdina du hemen eta hornitzailearen erregistroetan. Waitronek ez du itzuliko. Jaso egindakoa «Salmentak eta zergak» ataleko «Egiaztatu txartel bidezko ordainketak» orrian.",
      "gl-ES":
        "O importe de 1 pagamento con tarxeta dun pedido pechado é distinto nos rexistros do provedor e aquí. Waitron non o devolverá. Rexistra o que se fixo en «Comproba os pagamentos con tarxeta», dentro de «Vendas e impostos».",
      "ca-ES":
        "1 pagament amb targeta d’una comanda tancada té un import diferent als registres del proveïdor i als de Waitron. Waitron no el retornarà. Registra què s’ha fet a «Comprova els pagaments amb targeta», dins de «Vendes i impostos».",
    },
    en: "{count} card payments for closed orders have a different amount in the card provider's records than recorded here. Waitron will not refund them. Record what was done with each on Check card payments in Sales and tax.",
    es: "{count} pagos con tarjeta de pedidos cerrados tienen un importe distinto en los registros del proveedor y aquí. Waitron no los devolverá. Registra qué se hizo con cada uno en Comprobar pagos con tarjeta, en Ventas e impuestos.",
    "eu-ES":
      "Itxitako eskaeren {count} txartel-ordainketak zenbateko desberdinak dituzte hemen eta hornitzailearen erregistroetan. Waitronek ez ditu itzuliko. Jaso bakoitzarekin egindakoa «Salmentak eta zergak» ataleko «Egiaztatu txartel bidezko ordainketak» orrian.",
    "gl-ES":
      "O importe de {count} pagamentos con tarxeta de pedidos pechados é distinto nos rexistros do provedor e aquí. Waitron non os devolverá. Rexistra o que se fixo con cada un en «Comproba os pagamentos con tarxeta», dentro de «Vendas e impostos».",
    "ca-ES":
      "{count} pagaments amb targeta de comandes tancades tenen un import diferent als registres del proveïdor i als de Waitron. Waitron no els retornarà. Registra què s’ha fet amb cadascun a «Comprova els pagaments amb targeta», dins de «Vendes i impostos».",
  },
  "payment.reconcile_remediation_failed": {
    en: `Automatic refunds failed for {count} card payments. Waitron will not try them again; refund them in the card provider's own dashboard.${MORE_EN}`,
    es: `Las devoluciones automáticas han fallado en {count} pagos con tarjeta. Waitron no las volverá a intentar; devuélvelos desde el panel del proveedor.${MORE_ES}`,
    "eu-ES": `Huts egin du {count} txartel-ordainketa automatikoki itzultzeak. Waitron ez da berriro saiatuko. Egin itzulketak hornitzailearen panelean.${MORE_EU}`,
    "gl-ES": `Fallaron as devolucións automáticas de {count} pagamentos con tarxeta. Waitron non volverá tentalo. Fai as devolucións no panel do provedor.${MORE_GL}`,
    "ca-ES": `Han fallat les devolucions automàtiques de {count} pagaments amb targeta. Waitron no les tornarà a intentar. Fes les devolucions al tauler del proveïdor.${MORE_CA}`,
  },
  "invoice_correction.unfinished": {
    en: `{moneyBack:money} was refunded to a customer over an hour ago, but that refund is not finished, so nothing has been issued for it. On a till, open Bills, choose the refund under Open: refund the rest, or press Stop here or Finish. If none of these can be pressed, follow what it says, then press Check again there.${MORE_EN}`,
    es: `Hace más de una hora se devolvieron {moneyBack:money} a un cliente, pero esa devolución no está terminada, así que no se ha emitido el documento de esa devolución. En una caja, abre Cuentas, elige la devolución en Abiertas: devuelve el resto, o pulsa Parar aquí o Terminar. Si no se puede pulsar ninguna de estas opciones, sigue lo que indica y pulsa allí Comprobar de nuevo.${MORE_ES}`,
    "ca-ES": `Fa més d’una hora que s’han retornat {moneyBack:money} a un client, però la devolució encara no s’ha acabat i no se n’ha emès cap document. En una caixa, obre «Comptes», tria la devolució a «Obertes». Retorna la resta o prem «Atura’t aquí» o «Acaba». Si no pots prémer cap d’aquestes opcions, segueix les indicacions i prem «Comprova-ho de nou» allà.${MORE_CA}`,
    "ca-ES-valencia": `Fa més d’una hora que s’han retornat {moneyBack:money} a un client, però la devolució encara no s’ha acabat i no se n’ha emés cap document. En una caixa, obri «Comptes», tria la devolució a «Obertes». Retorna la resta o prem «Para ací» o «Acaba». Si no pots prémer cap d’estes opcions, seguix les indicacions i prem «Comprova-ho de nou» allí.${MORE_CA}`,
    "eu-ES": `Duela ordubete baino gehiago {moneyBack:money} itzuli zaizkio bezero bati. Itzulketa amaitu gabe dago eta ez da agiririk jaulki. Terminal batean, ireki «Kontuak», hautatu itzulketa «Irekiak» atalean. Itzuli gainerakoa edo sakatu «Gelditu hemen» edo «Amaitu». Ezin bada, jarraitu argibideei eta sakatu «Egiaztatu berriro».${MORE_EU}`,
    "gl-ES": `Hai máis dunha hora que se lle devolveron {moneyBack:money} a un cliente, pero a devolución segue sen rematar e aínda non se emitiu o seu documento. Nun punto de venda, abre «Contas», escolle a devolución en «Abertas». Devolve o resto, ou preme «Para aquí» ou «Remata». Se ningunha destas opcións está dispoñible, segue o que se indica e preme alí «Comproba de novo».${MORE_GL}`,
  },
  "invoice_correction.filing_refused": {
    variants: {
      tipOnly: {
        mode: "replace",
        en: "The correction could not be issued.",
        es: "No se ha podido emitir la rectificación.",
        "ca-ES": "No s’ha pogut emetre la rectificació.",
        "ca-ES-valencia": "No s’ha pogut emetre la rectificació.",
        "gl-ES": "Non se puido emitir a rectificación.",
        "eu-ES": "Ezin izan da zuzenketa egin.",
      },
    },
    en: `{moneyBack:money} was refunded to a customer, but the document for it could not be issued. Do not refund it again. On a till, open Bills, choose the refund under Open. If it offers Finish, press it. If not, follow what it says, then press Check again there.${MORE_EN}`,
    es: `Se devolvieron {moneyBack:money} a un cliente, pero no se ha podido emitir el documento de esa devolución. No vuelvas a devolver el dinero. En una caja, abre Cuentas, elige la devolución en Abiertas. Si ofrece Terminar, púlsalo. Si no, sigue lo que indica y pulsa allí Comprobar de nuevo.${MORE_ES}`,
    "ca-ES": `S’han retornat {moneyBack:money} a un client, però no se n’ha pogut emetre el document. No tornis a retornar els diners. En una caixa, obre «Comptes», tria la devolució a «Obertes». Si apareix «Acaba», prem-lo. Si no, segueix les indicacions i prem «Comprova-ho de nou» allà.${MORE_CA}`,
    "ca-ES-valencia": `S’han retornat {moneyBack:money} a un client, però no se n’ha pogut emetre el document. No tornes a retornar els diners. En una caixa, obri «Comptes», tria la devolució a «Obertes». Si apareix «Acaba», prem-lo. Si no, seguix les indicacions i prem «Comprova-ho de nou» allí.${MORE_CA}`,
    "eu-ES": `Bezero bati {moneyBack:money} itzuli zaizkio, baina ezin izan da agiria jaulki. Ez itzuli dirua berriz. Terminal batean, ireki «Kontuak», hautatu itzulketa «Irekiak» atalean. «Amaitu» agertzen bada, sakatu. Bestela, jarraitu argibideei eta sakatu «Egiaztatu berriro».${MORE_EU}`,
    "gl-ES": `Devolvéronse {moneyBack:money} a un cliente, pero non se puido emitir o documento. Non volvas devolver os cartos. Nun punto de venda, abre «Contas», escolle a devolución en «Abertas». Se aparece «Remata», prémeo. Se non, segue o que se indica e preme alí «Comproba de novo».${MORE_GL}`,
  },
  "route.dish_not_sent": {
    en: "Dishes from paid order {orderNumber} could not be sent to a prep station: {dishes}. Dishes can be left without a destination if a station is closed without a replacement or no default station is active.",
    es: "No se pudieron enviar a una estación de preparación estos platos del pedido pagado {orderNumber}: {dishes}. Los platos pueden quedarse sin destino si una estación está cerrada sin sustituta o no hay ninguna estación predeterminada activa.",
    "eu-ES":
      "Ordaindutako {orderNumber}. eskaerako plater hauek ezin izan dira partidara bidali: {dishes}. Platerak helmugarik gabe gera daitezke partida bat ordezkorik gabe ixten bada edo partida lehenetsi aktiborik ez badago.",
    "gl-ES":
      "Non se puideron enviar a ningunha estación de preparación os seguintes pratos do pedido pagado {orderNumber}: {dishes}. Os pratos poden quedar sen destino cando unha estación está pechada e non ten substituta ou cando a estación predeterminada non está activa.",
    "ca-ES":
      "No s’han pogut enviar a cap estació de preparació aquests plats de la comanda pagada {orderNumber}: {dishes}. Els plats poden quedar-se sense destinació si una estació està tancada i no té substituta o si no hi ha cap estació predeterminada activa.",
    "ca-ES-valencia":
      "No s’han pogut enviar a cap estació de preparació estos plats de la comanda pagada {orderNumber}: {dishes}. Els plats poden quedar-se sense destinació si una estació està tancada i no té substituta o si no hi ha cap estació predeterminada activa.",
    variants: {
      paidOnOldBox: {
        mode: "replace",
        en: "Order {orderNumber} was paid on the old box. This box cannot tell whether the kitchen got these dishes: {dishes}.",
        es: "El pedido {orderNumber} se pagó en el servidor anterior. Este servidor no puede saber si a la cocina le llegaron estos platos: {dishes}.",
        "ca-ES":
          "La comanda {orderNumber} es va pagar al servidor anterior. Aquest servidor no pot saber si a la cuina li van arribar aquests plats: {dishes}.",
        "ca-ES-valencia":
          "La comanda {orderNumber} es va pagar en el servidor anterior. Este servidor no pot saber si a la cuina li van arribar estos plats: {dishes}.",
        "gl-ES":
          "O pedido {orderNumber} pagouse no servidor anterior. Este servidor non pode saber se á cociña lle chegaron estes pratos: {dishes}.",
        "eu-ES":
          "{orderNumber}. eskaera aurreko zerbitzarian ordaindu zen. Zerbitzari honek ezin du jakin plater hauek sukaldera iritsi diren: {dishes}.",
      },
      allergyUnanswered: {
        mode: "replace",
        en: "The dishes on paid order {orderNumber} were held because the table's allergy question was unanswered: {dishes}.",
        es: "Los platos del pedido pagado {orderNumber} quedaron pendientes porque faltaba responder a la pregunta sobre alergias de la mesa: {dishes}.",
        "eu-ES":
          "Ordaindutako {orderNumber}. eskaerako plater hauek zain geratu dira, mahaiaren alergiei buruzko galderari erantzun ez zaiolako: {dishes}.",
        "gl-ES":
          "Os seguintes pratos do pedido pagado {orderNumber} quedaron en espera porque non se respondeu á pregunta sobre alerxias da mesa: {dishes}.",
        "ca-ES":
          "Els plats de la comanda pagada {orderNumber} han quedat en espera perquè faltava respondre a la pregunta sobre al·lèrgies de la taula: {dishes}.",
      },
    },
  },
  "route.released_at_closed_station": {
    en: "Order {orderNumber}: Waitron sent {dishes} to {station}, which is closed or disabled. Later affected dishes may be missing from this alert.",
    es: "Pedido {orderNumber}: Waitron envió {dishes} a {station}, que está cerrada o deshabilitada. Puede haber más platos afectados que no aparezcan en esta alerta.",
    "eu-ES":
      "{orderNumber}. eskaera. Waitronek plater hauek bidali ditu itxita edo desaktibatuta dagoen «{station}» partidara: {dishes}. Baliteke ondorengo plater batzuk abisu honetan ez agertzea.",
    "gl-ES":
      "Pedido {orderNumber}: Waitron enviou {dishes} a {station}, que está pechada ou desactivada. Pode haber máis pratos afectados que non figuren neste aviso.",
    "ca-ES":
      "Comanda {orderNumber}: Waitron ha enviat {dishes} a {station}, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguin en aquest avís.",
    "ca-ES-valencia":
      "Comanda {orderNumber}: Waitron ha enviat {dishes} a {station}, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguen en este avís.",
  },
  "route.waiting_at_closed_station": {
    en: "Order {orderNumber}: the pass is still waiting to send {dishes} to {station}, which is closed or disabled. Later affected dishes may be missing from this alert. The pass’s Fire sends side dishes to {station}.",
    es: "Pedido {orderNumber}: el pase aún tiene pendiente enviar {dishes} a {station}, que está cerrada o deshabilitada. Puede haber más platos afectados que no aparezcan en esta alerta. La acción «Marchar» del pase envía las guarniciones a {station}.",
    "eu-ES":
      "{orderNumber}. eskaera. Pasea oraindik zain dago plater hauek itxita edo desaktibatuta dagoen «{station}» partidara bidaltzeko: {dishes}. Baliteke ondorengo plater batzuk abisu honetan ez agertzea. Pasean prestatzen hasteko agintzean, osagarriak «{station}» partidara bidaltzen dira.",
    "gl-ES":
      "Pedido {orderNumber}: o pase aínda ten que enviar {dishes} a {station}, que está pechada ou desactivada. Pode haber máis pratos afectados que non figuren neste aviso. No pase, «Envía agora» envía as gornicións a {station}.",
    "ca-ES":
      "Comanda {orderNumber}: el passe encara ha d’enviar {dishes} a {station}, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguin en aquest avís. Al passe, «Envia ara» envia les guarnicions a {station}.",
    "ca-ES-valencia":
      "Comanda {orderNumber}: el passe encara ha d’enviar {dishes} a {station}, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguen en este avís. Al passe, «Envia ara» envia les guarnicions a {station}.",
  },
  "agent.silent": {
    en: "Print agent “{agent}” has gone quiet — it has not checked in for several minutes. Printing may be affected.",
    es: "El agente de impresión «{agent}» está en silencio: lleva varios minutos sin dar señales. La impresión puede verse afectada.",
    "eu-ES":
      "«{agent}» inprimaketa-agenteak hainbat minutu daramatza seinalerik eman gabe. Baliteke inprimatzeko arazoak egotea.",
    "gl-ES":
      "O axente de impresión «{agent}» leva varios minutos sen se conectar. Pode afectar á impresión.",
    "ca-ES":
      "Fa uns minuts que l’agent d’impressió «{agent}» no es comunica amb Waitron. Pot afectar la impressió.",
  },
  "bill.overpaid": {
    en: "{count:count} bills were overpaid and are not settled yet.",
    es: "{count:count} cuentas se pagaron de más y aún no se han resuelto.",
    "ca-ES": "S’ha pagat de més en {count:count} comptes i encara no s’han resolt.",
    "ca-ES-valencia": "S’ha pagat de més en {count:count} comptes i encara no s’han resolt.",
    "eu-ES": "{count:count} kontutan gehiegi ordaindu da eta oraindik konpondu gabe daude.",
    "gl-ES": "Pagouse de máis en {count:count} contas e aínda non se resolveron.",
    one: {
      param: "count",
      en: "1 bill was overpaid and is not settled yet.",
      es: "1 cuenta se pagó de más y aún no se ha resuelto.",
      "ca-ES": "S’ha pagat de més en 1 compte i encara no s’ha resolt.",
      "ca-ES-valencia": "S’ha pagat de més en 1 compte i encara no s’ha resolt.",
      "eu-ES": "Kontu batean gehiegi ordaindu da eta oraindik konpondu gabe dago.",
      "gl-ES": "Pagouse de máis en 1 conta e aínda non se resolveu.",
    },
  },
  "bill.day_close_stuck": {
    "eu-ES": "Waitron zerbitzariak ezin izan du {orderNumber}. eskaera itxi egunaren amaieran.",
    en: "The box could not close order {orderNumber} at the end of the day.",
    es: "El servidor no pudo cerrar el pedido {orderNumber} al final del día.",
    "ca-ES": "El servidor no ha pogut tancar la comanda {orderNumber} al final de la jornada.",
    "gl-ES": "O servidor non puido pechar o pedido {orderNumber} ao final do día.",
  },
  "booking.no_table": {
    en: "{count:count} bookings have no table.",
    es: "Hay {count:count} reservas sin mesa.",
    "ca-ES": "Hi ha {count:count} reserves sense taula.",
    "gl-ES": "Hai {count:count} reservas sen mesa.",
    "eu-ES": "{count:count} erreserbak ez dute mahairik.",
    one: {
      param: "count",
      en: "1 booking has no table.",
      es: "Hay 1 reserva sin mesa.",
      "ca-ES": "Hi ha 1 reserva sense taula.",
      "gl-ES": "Hai 1 reserva sen mesa.",
      "eu-ES": "Erreserba batek ez du mahairik.",
    },
  },
  "bill.closed_at_day_end": {
    en: "The box closed {count:count} bills at the end of the day.",
    es: "El servidor cerró {count:count} cuentas al final del día.",
    "ca-ES": "El servidor ha tancat {count:count} comptes al final de la jornada.",
    "gl-ES": "O servidor pechou {count:count} contas ao final do día.",
    "eu-ES": "Waitron zerbitzariak {count:count} kontu itxi ditu egunaren amaieran.",
    one: {
      param: "count",
      en: "The box closed 1 bill at the end of the day.",
      es: "El servidor cerró 1 cuenta al final del día.",
      "ca-ES": "El servidor ha tancat 1 compte al final de la jornada.",
      "gl-ES": "O servidor pechou 1 conta ao final do día.",
      "eu-ES": "Waitron zerbitzariak kontu bat itxi du egunaren amaieran.",
    },
  },
  "bill.collection_refund_owed": {
    en: "Order {orderNumber} was cancelled. {amount:money} left to refund.",
    es: "Se canceló el pedido {orderNumber}. Quedan {amount:money} por devolver.",
    "eu-ES": "{orderNumber}. eskaera bertan behera utzi da. Itzultzeko falta da: {amount:money}.",
    "gl-ES": "Cancelouse o pedido {orderNumber}. Quedan {amount:money} por devolver.",
    "ca-ES": "S’ha cancel·lat la comanda {orderNumber}. Queden {amount:money} per retornar.",
    "ca-ES-valencia":
      "S’ha cancel·lat la comanda {orderNumber}. Queden {amount:money} per retornar.",
  },
  "bill.collection_refunded_elsewhere": {
    en: "Order {orderNumber} was cancelled. SumUp shows {amount:money} already refunded. This box has no record of that refund.",
    es: "Se canceló el pedido {orderNumber}. En SumUp ya constan devueltos {amount:money}. Este servidor no tiene registrada esa devolución.",
    "ca-ES":
      "S’ha cancel·lat la comanda {orderNumber}. A SumUp ja consten {amount:money} retornats. Aquest servidor no té registrada aquesta devolució.",
    "ca-ES-valencia":
      "S’ha cancel·lat la comanda {orderNumber}. En SumUp ja consten {amount:money} retornats. Este servidor no té registrada esta devolució.",
    "eu-ES":
      "{orderNumber}. eskaera bertan behera utzi da. SumUpen arabera, {amount:money} itzuli dira dagoeneko. Waitron zerbitzari honek ez du itzulketa horren erregistrorik.",
    "gl-ES":
      "Cancelouse o pedido {orderNumber}. En SumUp xa constan devoltos {amount:money}. Este servidor non ten rexistrada esa devolución.",
  },
  "bill.refund_found": {
    en: "{provider:card_provider} refunded {amount:money} on order {orderNumber}.",
    es: "{provider:card_provider} devolvió {amount:money} del pedido {orderNumber}.",
    "ca-ES": "{provider:card_provider} ha retornat {amount:money} de la comanda {orderNumber}.",
    "ca-ES-valencia":
      "{provider:card_provider} ha retornat {amount:money} de la comanda {orderNumber}.",
    "eu-ES": "{orderNumber}. eskaeraren {amount:money} itzuli dira {provider:card_provider} bidez.",
    "gl-ES": "{provider:card_provider} devolveu {amount:money} do pedido {orderNumber}.",
    variants: {
      receipt: {
        mode: "replace",
        en: "{provider:card_provider} refunded {amount:money} on receipt {invoice}.",
        es: "{provider:card_provider} devolvió {amount:money} del ticket {invoice}.",
        "ca-ES": "{provider:card_provider} ha retornat {amount:money} del tiquet {invoice}.",
        "ca-ES-valencia":
          "{provider:card_provider} ha retornat {amount:money} del tiquet {invoice}.",
        "eu-ES": "{invoice} tiketaren {amount:money} itzuli dira {provider:card_provider} bidez.",
        "gl-ES": "{provider:card_provider} devolveu {amount:money} do tícket {invoice}.",
      },
      fullInvoice: {
        mode: "replace",
        en: "{provider:card_provider} refunded {amount:money} on invoice {invoice}.",
        es: "{provider:card_provider} devolvió {amount:money} de la factura {invoice}.",
        "ca-ES": "{provider:card_provider} ha retornat {amount:money} de la factura {invoice}.",
        "ca-ES-valencia":
          "{provider:card_provider} ha retornat {amount:money} de la factura {invoice}.",
        "eu-ES": "{invoice} fakturaren {amount:money} itzuli dira {provider:card_provider} bidez.",
        "gl-ES": "{provider:card_provider} devolveu {amount:money} da factura {invoice}.",
      },
    },
  },
  "bill.excess_refund": {
    en: "{amount:money} too much was refunded on a payment for invoice {invoice}.",
    es: "Se devolvieron {amount:money} de más en un pago de la factura {invoice}.",
    "eu-ES": "{invoice} fakturaren ordainketa batean {amount:money} gehiegi itzuli dira.",
    "gl-ES": "Devolvéronse {amount:money} de máis nun pagamento da factura {invoice}.",
    "ca-ES": "S’han retornat {amount:money} de més en un pagament de la factura {invoice}.",
    "ca-ES-valencia":
      "S’han retornat {amount:money} de més en un pagament de la factura {invoice}.",
    variants: {
      receipt: {
        mode: "replace",
        en: "{amount:money} too much was refunded on a payment for receipt {invoice}.",
        es: "Se devolvieron {amount:money} de más en un pago del ticket {invoice}.",
        "ca-ES": "S’han retornat {amount:money} de més en un pagament del tiquet {invoice}.",
        "ca-ES-valencia":
          "S’han retornat {amount:money} de més en un pagament del tiquet {invoice}.",
        "eu-ES": "{invoice} tiketaren ordainketa batean {amount:money} gehiegi itzuli dira.",
        "gl-ES": "Devolvéronse {amount:money} de máis nun pagamento do tícket {invoice}.",
      },
    },
  },
  "bill.returned_payment_conflict": {
    en: "Some money on {document:returned_document} is not recorded on this box. {old:returned_money}",
    es: "Hay dinero {document:returned_document} que no consta en este servidor. {old:returned_money}",
    "ca-ES":
      "Hi ha diners {document:returned_document} que no consten en aquest servidor. {old:returned_money}",
    "ca-ES-valencia":
      "Hi ha diners {document:returned_document} que no consten en este servidor. {old:returned_money}",
    "eu-ES":
      "Badago {document:returned_document} dirua Waitron zerbitzari honetan erregistratu gabe. {old:returned_money}",
    "gl-ES":
      "Hai diñeiro {document:returned_document} que non consta neste servidor. {old:returned_money}",
    variants: {
      hasFinished: {
        mode: "append",
        en: "It had already refunded {finished:money}.",
        es: "Ya había devuelto {finished:money}.",
        "ca-ES": "Ja havia retornat {finished:money}.",
        "ca-ES-valencia": "Ja havia retornat {finished:money}.",
        "eu-ES": "Aurretik {finished:money} itzuli zituen.",
        "gl-ES": "Xa devolvera {finished:money}.",
      },
    },
  },
  "bill.returned_refund_uncorrected": {
    en: "A {amount:money} refund was under way on invoice {invoice} when the old box stopped. No correction has been filed for it.",
    es: "Había una devolución de {amount:money} en curso en la factura {invoice} cuando se detuvo el servidor anterior. No se ha presentado ninguna corrección por esa devolución.",
    "ca-ES":
      "Hi havia una devolució de {amount:money} en curs a la factura {invoice} quan es va aturar el servidor anterior. No se n’ha presentat cap correcció.",
    "ca-ES-valencia":
      "Hi havia una devolució de {amount:money} en curs en la factura {invoice} quan es va parar el servidor anterior. No se n’ha presentat cap correcció.",
    "eu-ES":
      "{invoice} fakturaren itzulketa bat ({amount:money}) martxan zegoen aurreko Waitron zerbitzaria gelditu zenean. Ez da itzulketa horregatik zuzenketarik aurkeztu.",
    "gl-ES":
      "Había unha devolución de {amount:money} en curso na factura {invoice} cando se detivo o servidor anterior. Non se presentou ningunha corrección por esa devolución.",
    variants: {
      receipt: {
        mode: "replace",
        en: "A {amount:money} refund was under way on receipt {invoice} when the old box stopped. No correction has been filed for it.",
        es: "Había una devolución de {amount:money} en curso en el ticket {invoice} cuando se detuvo el servidor anterior. No se ha presentado ninguna corrección por esa devolución.",
        "ca-ES":
          "Hi havia una devolució de {amount:money} en curs al tiquet {invoice} quan es va aturar el servidor anterior. No se n’ha presentat cap correcció.",
        "ca-ES-valencia":
          "Hi havia una devolució de {amount:money} en curs en el tiquet {invoice} quan es va parar el servidor anterior. No se n’ha presentat cap correcció.",
        "eu-ES":
          "{invoice} tiketaren itzulketa bat ({amount:money}) martxan zegoen aurreko Waitron zerbitzaria gelditu zenean. Ez da itzulketa horregatik zuzenketarik aurkeztu.",
        "gl-ES":
          "Había unha devolución de {amount:money} en curso no tícket {invoice} cando se detivo o servidor anterior. Non se presentou ningunha corrección por esa devolución.",
      },
    },
  },
  "bill.corrected_twice": {
    en: "The sale on invoice {invoice} was corrected on more than one box.",
    es: "La venta de la factura {invoice} se corrigió en más de un servidor.",
    "eu-ES": "{invoice} fakturaren salmenta Waitron zerbitzari batean baino gehiagotan zuzendu da.",
    "ca-ES": "La venda de la factura {invoice} s’ha corregit en més d’un servidor.",
    "ca-ES-valencia": "La venda de la factura {invoice} s’ha corregit en més d’un servidor.",
    "gl-ES": "A venda da factura {invoice} corrixiuse en máis dun servidor.",
    variants: {
      invoiceReceipt: {
        mode: "replace",
        en: "Two boxes issued invoices {returned} and {standing} for receipt {original}. Check both documents with your adviser.",
        es: "Dos servidores emitieron las facturas {returned} y {standing} para el ticket {original}. Revisa ambos documentos con tu asesor.",
        "ca-ES":
          "Dos servidors han emès les factures {returned} i {standing} per al tiquet {original}. Revisa els dos documents amb el teu assessor.",
        "ca-ES-valencia":
          "Dos servidors han emés les factures {returned} i {standing} per al tiquet {original}. Revisa els dos documents amb el teu assessor.",
        "gl-ES":
          "Dous servidores emitiron as facturas {returned} e {standing} para o tícket {original}. Revisa os dous documentos coa túa asesoría.",
        "eu-ES":
          "Bi Waitron zerbitzarik {original} tiketa dela eta {returned} eta {standing} fakturak egin dituzte. Berrikusi bi dokumentuak zure aholkulariarekin.",
      },
      invoiceInvoice: {
        mode: "replace",
        en: "Two boxes issued invoices {returned} and {standing} for invoice {original}. Check both documents with your adviser.",
        es: "Dos servidores emitieron las facturas {returned} y {standing} para la factura {original}. Revisa ambos documentos con tu asesor.",
        "ca-ES":
          "Dos servidors han emès les factures {returned} i {standing} per a la factura {original}. Revisa els dos documents amb el teu assessor.",
        "ca-ES-valencia":
          "Dos servidors han emés les factures {returned} i {standing} per a la factura {original}. Revisa els dos documents amb el teu assessor.",
        "gl-ES":
          "Dous servidores emitiron as facturas {returned} e {standing} para a factura {original}. Revisa os dous documentos coa túa asesoría.",
        "eu-ES":
          "Bi Waitron zerbitzarik {original} faktura dela eta {returned} eta {standing} fakturak egin dituzte. Berrikusi bi dokumentuak zure aholkulariarekin.",
      },
      replaceReceipt: {
        mode: "replace",
        en: "Two boxes issued corrections {returned} and {standing} to replace receipt {original}. Check both documents with your adviser.",
        es: "Dos servidores emitieron las correcciones {returned} y {standing} para sustituir el ticket {original}. Revisa ambos documentos con tu asesor.",
        "ca-ES":
          "Dos servidors han emès les correccions {returned} i {standing} per substituir el tiquet {original}. Revisa els dos documents amb el teu assessor.",
        "ca-ES-valencia":
          "Dos servidors han emés les correccions {returned} i {standing} per a substituir el tiquet {original}. Revisa els dos documents amb el teu assessor.",
        "gl-ES":
          "Dous servidores emitiron as correccións {returned} e {standing} para substituír o tícket {original}. Revisa os dous documentos coa túa asesoría.",
        "eu-ES":
          "Bi Waitron zerbitzarik {original} tiketa ordezkatzeko {returned} eta {standing} zuzenketak egin dituzte. Berrikusi bi dokumentuak zure aholkulariarekin.",
      },
      replaceInvoice: {
        mode: "replace",
        en: "Two boxes issued corrections {returned} and {standing} to replace invoice {original}. Check both documents with your adviser.",
        es: "Dos servidores emitieron las correcciones {returned} y {standing} para sustituir la factura {original}. Revisa ambos documentos con tu asesor.",
        "ca-ES":
          "Dos servidors han emès les correccions {returned} i {standing} per substituir la factura {original}. Revisa els dos documents amb el teu assessor.",
        "ca-ES-valencia":
          "Dos servidors han emés les correccions {returned} i {standing} per a substituir la factura {original}. Revisa els dos documents amb el teu assessor.",
        "gl-ES":
          "Dous servidores emitiron as correccións {returned} e {standing} para substituír a factura {original}. Revisa os dous documentos coa túa asesoría.",
        "eu-ES":
          "Bi Waitron zerbitzarik {original} faktura ordezkatzeko {returned} eta {standing} zuzenketak egin dituzte. Berrikusi bi dokumentuak zure aholkulariarekin.",
      },
      repeatCorrection: {
        mode: "replace",
        en: "Two boxes issued corrections {returned} and {standing} to replace correction {original}. Check both documents with your adviser.",
        es: "Dos servidores emitieron las correcciones {returned} y {standing} para sustituir la corrección {original}. Revisa ambos documentos con tu asesor.",
        "ca-ES":
          "Dos servidors han emès les correccions {returned} i {standing} per substituir la correcció {original}. Revisa els dos documents amb el teu assessor.",
        "ca-ES-valencia":
          "Dos servidors han emés les correccions {returned} i {standing} per a substituir la correcció {original}. Revisa els dos documents amb el teu assessor.",
        "gl-ES":
          "Dous servidores emitiron as correccións {returned} e {standing} para substituír a corrección {original}. Revisa os dous documentos coa túa asesoría.",
        "eu-ES":
          "Bi Waitron zerbitzarik {original} zuzenketa ordezkatzeko {returned} eta {standing} zuzenketak egin dituzte. Berrikusi bi dokumentuak zure aholkulariarekin.",
      },
      sameSale: {
        mode: "replace",
        en: "Two boxes issued {returned} and {standing} for the same sale.",
        es: "Dos servidores emitieron {returned} y {standing} para la misma venta.",
        "ca-ES": "Dos servidors han emès {returned} i {standing} per a la mateixa venda.",
        "ca-ES-valencia": "Dos servidors han emés {returned} i {standing} per a la mateixa venda.",
        "gl-ES": "Dous servidores emitiron {returned} e {standing} para a mesma venda.",
        "eu-ES": "Bi Waitron zerbitzarik {returned} eta {standing} egin dituzte salmenta bererako.",
      },
      receipt: {
        mode: "replace",
        en: "The sale on receipt {invoice} was corrected on more than one box.",
        es: "La venta del ticket {invoice} se corrigió en más de un servidor.",
        "eu-ES":
          "{invoice} tiketaren salmenta Waitron zerbitzari batean baino gehiagotan zuzendu da.",
        "ca-ES": "La venda del tiquet {invoice} s’ha corregit en més d’un servidor.",
        "ca-ES-valencia": "La venda del tiquet {invoice} s’ha corregit en més d’un servidor.",
        "gl-ES": "A venda do tícket {invoice} corrixiuse en máis dun servidor.",
      },
    },
  },
  "drawer.close_overdue": {
    en: "The drawer “{drawer}” needs a close. Choose Close drawer on its till.",
    es: "Falta cerrar el cajón «{drawer}». Elige Cerrar cajón en su TPV.",
    "ca-ES": "Cal tancar el calaix «{drawer}». Tria «Tanca el calaix» a la caixa corresponent.",
    "ca-ES-valencia":
      "Cal tancar el calaix «{drawer}». Tria «Tanca el calaix» en la caixa corresponent.",
    "eu-ES": "«{drawer}» tiradera itxi behar da. Hautatu «Itxi tiradera» dagokion terminalean.",
    "gl-ES":
      "O caixón «{drawer}» precisa un peche. Escolle «Pecha o caixón» no seu punto de venda.",
  },
  "drawer.close_overdue_unassigned": {
    en: "The drawer “{drawer}” needs a close. In Devices, assign it to a till so staff can close it.",
    es: "Falta cerrar el cajón «{drawer}». En Dispositivos, asígnalo a un TPV para que el personal pueda cerrarlo.",
    "ca-ES":
      "Cal tancar el calaix «{drawer}». A «Dispositius», assigna’l a una caixa perquè el personal el pugui tancar.",
    "ca-ES-valencia":
      "Cal tancar el calaix «{drawer}». En «Dispositius», assigna’l a una caixa perquè el personal el puga tancar.",
    "eu-ES":
      "«{drawer}» tiradera itxi behar da. Esleitu terminal bati Gailuak atalean, langileek itxi ahal izateko.",
    "gl-ES":
      "O caixón «{drawer}» precisa un peche. Asígnao a un punto de venda en «Dispositivos» para que o persoal poida pechalo.",
  },
  "printer.jobs_waiting": {
    en: "{count:count} print jobs are stuck at “{printer}”.",
    es: "{count:count} trabajos de impresión atascados en «{printer}».",
    "eu-ES": "«{printer}» inprimagailuan {count:count} inprimaketa-lan trabatu dira.",
    "gl-ES": "{count:count} traballos de impresión atrancados en «{printer}».",
    "ca-ES": "Treballs d’impressió encallats a «{printer}»: {count:count}.",
    one: {
      param: "count",
      en: "1 print job is stuck at “{printer}”.",
      es: "1 trabajo de impresión atascado en «{printer}».",
      "eu-ES": "«{printer}» inprimagailuan inprimaketa-lan bat trabatu da.",
      "gl-ES": "1 traballo de impresión atrancado en «{printer}».",
      "ca-ES": "1 treball d’impressió encallat a «{printer}».",
    },
  },
  "invoice_delivery.failed": {
    en: "Full invoice {invoice} has not reached its customer: it has not been emailed or printed.",
    es: "La factura completa {invoice} no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
    "ca-ES":
      "La factura completa {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprès.",
    "ca-ES-valencia":
      "La factura completa {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprés.",
    "eu-ES":
      "Faktura osoa ({invoice}): ez zaio bezeroari iritsi. Ez da posta elektronikoz bidali eta ez da inprimatu.",
    "gl-ES":
      "A factura completa {invoice} non chegou ao cliente. Non se enviou por correo nin se imprimiu.",
    variants: {
      ...receiptVariants((en, es, ca, gl, eu) => ({
        "eu-ES": `${eu} ({invoice}): ez zaio bezeroari iritsi. Ez da posta elektronikoz bidali eta ez da inprimatu.`,
        "gl-ES": `${gl} {invoice} non chegou ao cliente. Non se enviou por correo nin se imprimiu.`,
        en: `${en} {invoice} has not reached its customer: it has not been emailed or printed.`,
        es: `${es} {invoice} no ha llegado a su cliente: no se ha enviado por correo ni impreso.`,
        "ca-ES": `${ca} {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprès.`,
        "ca-ES-valencia": `${ca} {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprés.`,
      })),
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} has not reached its customer: it has not been emailed or printed.",
        es: "La corrección de factura {invoice} no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
        "ca-ES":
          "La correcció de factura {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprès.",
        "ca-ES-valencia":
          "La correcció de factura {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprés.",
        "eu-ES":
          "Fakturaren zuzenketa ({invoice}): ez zaio bezeroari iritsi. Ez da posta elektronikoz bidali eta ez da inprimatu.",
        "gl-ES":
          "A factura rectificativa {invoice} non chegou ao cliente. Non se enviou por correo nin se imprimiu.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} has not reached its customer: it has not been emailed or printed.",
        es: "La corrección de factura por sustitución {invoice} no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
        "ca-ES":
          "La correcció de factura per substitució {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprès.",
        "ca-ES-valencia":
          "La correcció de factura per substitució {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprés.",
        "eu-ES":
          "Fakturaren zuzenketa ordezkapen bidez ({invoice}): ez zaio bezeroari iritsi. Ez da posta elektronikoz bidali eta ez da inprimatu.",
        "gl-ES":
          "A factura rectificativa por substitución {invoice} non chegou ao cliente. Non se enviou por correo nin se imprimiu.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} has not reached its customer: it has not been emailed or printed.",
        es: "La factura de anulación {invoice} no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
        "ca-ES":
          "La factura d’anul·lació {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprès.",
        "ca-ES-valencia":
          "La factura d’anul·lació {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprés.",
        "eu-ES":
          "Baliogabetze-faktura ({invoice}): ez zaio bezeroari iritsi. Ez da posta elektronikoz bidali eta ez da inprimatu.",
        "gl-ES":
          "A factura de anulación {invoice} non chegou ao cliente. Non se enviou por correo nin se imprimiu.",
      },
    },
  },
  "invoice_delivery.uncertain": {
    en: "Full invoice {invoice} may not have reached its customer. Check before sending it again.",
    es: "Puede que la factura completa {invoice} no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
    "ca-ES":
      "Pot ser que la factura completa {invoice} no hagi arribat al client. Comprova-ho abans de tornar-la a enviar.",
    "ca-ES-valencia":
      "Pot ser que la factura completa {invoice} no haja arribat al client. Comprova-ho abans de tornar-la a enviar.",
    "eu-ES":
      "Faktura osoa ({invoice}): baliteke bezeroari iritsi ez izana. Egiaztatu berriz bidali aurretik.",
    "gl-ES":
      "Pode que a factura completa {invoice} non chegase ao cliente. Compróbao antes de volver enviala.",
    variants: {
      ...receiptVariants((en, es, ca, gl, eu) => ({
        "eu-ES": `${eu} ({invoice}): baliteke bezeroari iritsi ez izana.`,
        "gl-ES": `Pode que ${lowerFirst(gl)} {invoice} non chegase ao cliente.`,
        en: `${en} {invoice} may not have reached its customer.`,
        es: `Puede que ${lowerFirst(es)} {invoice} no haya llegado a su cliente.`,
        "ca-ES": `Pot ser que ${lowerFirst(ca)} {invoice} no hagi arribat al client.`,
        "ca-ES-valencia": `Pot ser que ${lowerFirst(ca)} {invoice} no haja arribat al client.`,
      })),
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} may not have reached its customer. Check before sending it again.",
        es: "Puede que la corrección de factura {invoice} no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
        "ca-ES":
          "Pot ser que la correcció de factura {invoice} no hagi arribat al client. Comprova-ho abans de tornar-la a enviar.",
        "ca-ES-valencia":
          "Pot ser que la correcció de factura {invoice} no haja arribat al client. Comprova-ho abans de tornar-la a enviar.",
        "eu-ES":
          "Fakturaren zuzenketa ({invoice}): baliteke bezeroari iritsi ez izana. Egiaztatu berriz bidali aurretik.",
        "gl-ES":
          "Pode que a factura rectificativa {invoice} non chegase ao cliente. Compróbao antes de volver enviala.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} may not have reached its customer. Check before sending it again.",
        es: "Puede que la corrección de factura por sustitución {invoice} no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
        "ca-ES":
          "Pot ser que la correcció de factura per substitució {invoice} no hagi arribat al client. Comprova-ho abans de tornar-la a enviar.",
        "ca-ES-valencia":
          "Pot ser que la correcció de factura per substitució {invoice} no haja arribat al client. Comprova-ho abans de tornar-la a enviar.",
        "eu-ES":
          "Fakturaren zuzenketa ordezkapen bidez ({invoice}): baliteke bezeroari iritsi ez izana. Egiaztatu berriz bidali aurretik.",
        "gl-ES":
          "Pode que a factura rectificativa por substitución {invoice} non chegase ao cliente. Compróbao antes de volver enviala.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} may not have reached its customer. Check before sending it again.",
        es: "Puede que la factura de anulación {invoice} no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
        "ca-ES":
          "Pot ser que la factura d’anul·lació {invoice} no hagi arribat al client. Comprova-ho abans de tornar-la a enviar.",
        "ca-ES-valencia":
          "Pot ser que la factura d’anul·lació {invoice} no haja arribat al client. Comprova-ho abans de tornar-la a enviar.",
        "eu-ES":
          "Baliogabetze-faktura ({invoice}): baliteke bezeroari iritsi ez izana. Egiaztatu berriz bidali aurretik.",
        "gl-ES":
          "Pode que a factura de anulación {invoice} non chegase ao cliente. Compróbao antes de volver enviala.",
      },
    },
  },
  "invoice_delivery.office_printer_unclaimed": {
    en: "Full invoice {invoice} is waiting for office printer “{printer}”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
    es: "La factura completa {invoice} está esperando a la impresora de oficina «{printer}» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
    "ca-ES":
      "La factura completa {invoice} espera a la impressora d’oficina «{printer}» i cap agent d’impressió se n’ha fet càrrec. Un responsable pot obrir «Afegeix una impressora» a «Impressores» i triar «Fes servir aquest agent» a la fila de la impressora d’oficina.",
    "ca-ES-valencia":
      "La factura completa {invoice} espera a la impressora d’oficina «{printer}» i cap agent d’impressió se n’ha fet càrrec. Un responsable pot obrir «Afig una impressora» en «Impressores» i triar «Usa este agent» en la fila de la impressora d’oficina.",
    "eu-ES":
      "Faktura osoa ({invoice}): «{printer}» bulegoko inprimagailuaren zain dago eta inprimaketa-agente batek ere ez du hartu. Arduradun batek «Gehitu inprimagailua» ireki dezake Inprimagailuak orrian eta «Erabili agente hau» hautatu bulegoko inprimagailuaren lerroan.",
    "gl-ES":
      "A factura completa {invoice} está pendente de imprimir en «{printer}», unha impresora de oficina, e ningún axente de impresión a recolleu. Unha persoa responsable pode abrir «Engade unha impresora» en «Impresoras» e escoller «Usa este axente» na fila da impresora de oficina.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} is waiting for office printer “{printer}”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
        es: "La corrección de factura {invoice} está esperando a la impresora de oficina «{printer}» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
        "ca-ES":
          "La correcció de factura {invoice} espera a la impressora d’oficina «{printer}» i cap agent d’impressió se n’ha fet càrrec. Un responsable pot obrir «Afegeix una impressora» a «Impressores» i triar «Fes servir aquest agent» a la fila de la impressora d’oficina.",
        "ca-ES-valencia":
          "La correcció de factura {invoice} espera a la impressora d’oficina «{printer}» i cap agent d’impressió se n’ha fet càrrec. Un responsable pot obrir «Afig una impressora» en «Impressores» i triar «Usa este agent» en la fila de la impressora d’oficina.",
        "eu-ES":
          "Fakturaren zuzenketa ({invoice}): «{printer}» bulegoko inprimagailuaren zain dago eta inprimaketa-agente batek ere ez du hartu. Arduradun batek «Gehitu inprimagailua» ireki dezake Inprimagailuak orrian eta «Erabili agente hau» hautatu bulegoko inprimagailuaren lerroan.",
        "gl-ES":
          "A factura rectificativa {invoice} está pendente de imprimir en «{printer}», unha impresora de oficina, e ningún axente de impresión a recolleu. Unha persoa responsable pode abrir «Engade unha impresora» en «Impresoras» e escoller «Usa este axente» na fila da impresora de oficina.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} is waiting for office printer “{printer}”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
        es: "La corrección de factura por sustitución {invoice} está esperando a la impresora de oficina «{printer}» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
        "ca-ES":
          "La correcció de factura per substitució {invoice} espera a la impressora d’oficina «{printer}» i cap agent d’impressió se n’ha fet càrrec. Un responsable pot obrir «Afegeix una impressora» a «Impressores» i triar «Fes servir aquest agent» a la fila de la impressora d’oficina.",
        "ca-ES-valencia":
          "La correcció de factura per substitució {invoice} espera a la impressora d’oficina «{printer}» i cap agent d’impressió se n’ha fet càrrec. Un responsable pot obrir «Afig una impressora» en «Impressores» i triar «Usa este agent» en la fila de la impressora d’oficina.",
        "eu-ES":
          "Fakturaren zuzenketa ordezkapen bidez ({invoice}): «{printer}» bulegoko inprimagailuaren zain dago eta inprimaketa-agente batek ere ez du hartu. Arduradun batek «Gehitu inprimagailua» ireki dezake Inprimagailuak orrian eta «Erabili agente hau» hautatu bulegoko inprimagailuaren lerroan.",
        "gl-ES":
          "A factura rectificativa por substitución {invoice} está pendente de imprimir en «{printer}», unha impresora de oficina, e ningún axente de impresión a recolleu. Unha persoa responsable pode abrir «Engade unha impresora» en «Impresoras» e escoller «Usa este axente» na fila da impresora de oficina.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} is waiting for office printer “{printer}”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
        es: "La factura de anulación {invoice} está esperando a la impresora de oficina «{printer}» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
        "ca-ES":
          "La factura d’anul·lació {invoice} espera a la impressora d’oficina «{printer}» i cap agent d’impressió se n’ha fet càrrec. Un responsable pot obrir «Afegeix una impressora» a «Impressores» i triar «Fes servir aquest agent» a la fila de la impressora d’oficina.",
        "ca-ES-valencia":
          "La factura d’anul·lació {invoice} espera a la impressora d’oficina «{printer}» i cap agent d’impressió se n’ha fet càrrec. Un responsable pot obrir «Afig una impressora» en «Impressores» i triar «Usa este agent» en la fila de la impressora d’oficina.",
        "eu-ES":
          "Baliogabetze-faktura ({invoice}): «{printer}» bulegoko inprimagailuaren zain dago eta inprimaketa-agente batek ere ez du hartu. Arduradun batek «Gehitu inprimagailua» ireki dezake Inprimagailuak orrian eta «Erabili agente hau» hautatu bulegoko inprimagailuaren lerroan.",
        "gl-ES":
          "A factura de anulación {invoice} está pendente de imprimir en «{printer}», unha impresora de oficina, e ningún axente de impresión a recolleu. Unha persoa responsable pode abrir «Engade unha impresora» en «Impresoras» e escoller «Usa este axente» na fila da impresora de oficina.",
      },
    },
  },
  "invoice_delivery.held": {
    en: "Full invoice {invoice} is waiting at office printer “{printer}”. {hold:printer_hold} The invoice will then print by itself: do not print it again.",
    es: "La factura completa {invoice} está esperando en la impresora de oficina «{printer}». {hold:printer_hold} Después la factura se imprimirá sola: no la vuelvas a imprimir.",
    "ca-ES":
      "La factura completa {invoice} espera a la impressora d’oficina «{printer}». {hold:printer_hold} Després s’imprimirà automàticament. No la tornis a imprimir.",
    "ca-ES-valencia":
      "La factura completa {invoice} espera a la impressora d’oficina «{printer}». {hold:printer_hold} Després s’imprimirà automàticament. No la tornes a imprimir.",
    "eu-ES":
      "Faktura osoa ({invoice}): «{printer}» bulegoko inprimagailuan zain dago. {hold:printer_hold} Gero berez inprimatuko da. Ez inprimatu berriz.",
    "gl-ES":
      "A factura completa {invoice} está en espera na impresora de oficina «{printer}». {hold:printer_hold} A factura imprimirase automaticamente. Non volvas imprimila.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} is waiting at office printer “{printer}”. {hold:printer_hold} The invoice will then print by itself: do not print it again.",
        es: "La corrección de factura {invoice} está esperando en la impresora de oficina «{printer}». {hold:printer_hold} Después la factura se imprimirá sola: no la vuelvas a imprimir.",
        "ca-ES":
          "La correcció de factura {invoice} espera a la impressora d’oficina «{printer}». {hold:printer_hold} Després s’imprimirà automàticament. No la tornis a imprimir.",
        "ca-ES-valencia":
          "La correcció de factura {invoice} espera a la impressora d’oficina «{printer}». {hold:printer_hold} Després s’imprimirà automàticament. No la tornes a imprimir.",
        "eu-ES":
          "Fakturaren zuzenketa ({invoice}): «{printer}» bulegoko inprimagailuan zain dago. {hold:printer_hold} Gero berez inprimatuko da. Ez inprimatu berriz.",
        "gl-ES":
          "A factura rectificativa {invoice} está en espera na impresora de oficina «{printer}». {hold:printer_hold} A factura imprimirase automaticamente. Non volvas imprimila.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} is waiting at office printer “{printer}”. {hold:printer_hold} The invoice will then print by itself: do not print it again.",
        es: "La corrección de factura por sustitución {invoice} está esperando en la impresora de oficina «{printer}». {hold:printer_hold} Después la factura se imprimirá sola: no la vuelvas a imprimir.",
        "ca-ES":
          "La correcció de factura per substitució {invoice} espera a la impressora d’oficina «{printer}». {hold:printer_hold} Després s’imprimirà automàticament. No la tornis a imprimir.",
        "ca-ES-valencia":
          "La correcció de factura per substitució {invoice} espera a la impressora d’oficina «{printer}». {hold:printer_hold} Després s’imprimirà automàticament. No la tornes a imprimir.",
        "eu-ES":
          "Fakturaren zuzenketa ordezkapen bidez ({invoice}): «{printer}» bulegoko inprimagailuan zain dago. {hold:printer_hold} Gero berez inprimatuko da. Ez inprimatu berriz.",
        "gl-ES":
          "A factura rectificativa por substitución {invoice} está en espera na impresora de oficina «{printer}». {hold:printer_hold} A factura imprimirase automaticamente. Non volvas imprimila.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} is waiting at office printer “{printer}”. {hold:printer_hold} The invoice will then print by itself: do not print it again.",
        es: "La factura de anulación {invoice} está esperando en la impresora de oficina «{printer}». {hold:printer_hold} Después la factura se imprimirá sola: no la vuelvas a imprimir.",
        "ca-ES":
          "La factura d’anul·lació {invoice} espera a la impressora d’oficina «{printer}». {hold:printer_hold} Després s’imprimirà automàticament. No la tornis a imprimir.",
        "ca-ES-valencia":
          "La factura d’anul·lació {invoice} espera a la impressora d’oficina «{printer}». {hold:printer_hold} Després s’imprimirà automàticament. No la tornes a imprimir.",
        "eu-ES":
          "Baliogabetze-faktura ({invoice}): «{printer}» bulegoko inprimagailuan zain dago. {hold:printer_hold} Gero berez inprimatuko da. Ez inprimatu berriz.",
        "gl-ES":
          "A factura de anulación {invoice} está en espera na impresora de oficina «{printer}». {hold:printer_hold} A factura imprimirase automaticamente. Non volvas imprimila.",
      },
    },
  },
  "invoice_delivery.uncertain_held": {
    en: "Full invoice {invoice} may still print on office printer “{printer}”: the printer was holding it when Waitron lost track of it.",
    es: "Puede que la factura completa {invoice} aún se imprima en la impresora de oficina «{printer}»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
    "ca-ES":
      "La impressora d’oficina «{printer}» encara pot imprimir la factura completa {invoice}. La tenia retinguda quan Waitron en va perdre el rastre.",
    "eu-ES":
      "Faktura osoa ({invoice}): baliteke oraindik «{printer}» bulegoko inprimagailuan inprimatzea. Inprimagailuak atxikita zeukan Waitronek haren arrastoa galdu zuenean.",
    "gl-ES":
      "Pode que a factura completa {invoice} aínda se imprima na impresora de oficina «{printer}». A impresora tíñaa en espera cando Waitron lle perdeu o rastro.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} may still print on office printer “{printer}”: the printer was holding it when Waitron lost track of it.",
        es: "Puede que la corrección de factura {invoice} aún se imprima en la impresora de oficina «{printer}»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
        "ca-ES":
          "La impressora d’oficina «{printer}» encara pot imprimir la correcció de factura {invoice}. La tenia retinguda quan Waitron en va perdre el rastre.",
        "eu-ES":
          "Fakturaren zuzenketa ({invoice}): baliteke oraindik «{printer}» bulegoko inprimagailuan inprimatzea. Inprimagailuak atxikita zeukan Waitronek haren arrastoa galdu zuenean.",
        "gl-ES":
          "Pode que a factura rectificativa {invoice} aínda se imprima na impresora de oficina «{printer}». A impresora tíñaa en espera cando Waitron lle perdeu o rastro.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} may still print on office printer “{printer}”: the printer was holding it when Waitron lost track of it.",
        es: "Puede que la corrección de factura por sustitución {invoice} aún se imprima en la impresora de oficina «{printer}»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
        "ca-ES":
          "La impressora d’oficina «{printer}» encara pot imprimir la correcció de factura per substitució {invoice}. La tenia retinguda quan Waitron en va perdre el rastre.",
        "eu-ES":
          "Fakturaren zuzenketa ordezkapen bidez ({invoice}): baliteke oraindik «{printer}» bulegoko inprimagailuan inprimatzea. Inprimagailuak atxikita zeukan Waitronek haren arrastoa galdu zuenean.",
        "gl-ES":
          "Pode que a factura rectificativa por substitución {invoice} aínda se imprima na impresora de oficina «{printer}». A impresora tíñaa en espera cando Waitron lle perdeu o rastro.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} may still print on office printer “{printer}”: the printer was holding it when Waitron lost track of it.",
        es: "Puede que la factura de anulación {invoice} aún se imprima en la impresora de oficina «{printer}»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
        "ca-ES":
          "La impressora d’oficina «{printer}» encara pot imprimir la factura d’anul·lació {invoice}. La tenia retinguda quan Waitron en va perdre el rastre.",
        "eu-ES":
          "Baliogabetze-faktura ({invoice}): baliteke oraindik «{printer}» bulegoko inprimagailuan inprimatzea. Inprimagailuak atxikita zeukan Waitronek haren arrastoa galdu zuenean.",
        "gl-ES":
          "Pode que a factura de anulación {invoice} aínda se imprima na impresora de oficina «{printer}». A impresora tíñaa en espera cando Waitron lle perdeu o rastro.",
      },
    },
  },
  "invoice_delivery.queued_behind_hold": {
    en: "Full invoice {invoice} is waiting for office printer “{printer}”, which is holding an earlier job. {hold:printer_hold} The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open the order on the till.",
    es: "La factura completa {invoice} está esperando a la impresora de oficina «{printer}», que tiene retenido un trabajo anterior. {hold:printer_hold} Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, abre el pedido en el TPV.",
    "ca-ES":
      "La factura completa {invoice} espera a la impressora d’oficina «{printer}», que té un treball anterior retingut. {hold:printer_hold} La factura s’imprimirà després d’aquell treball. Per donar al client la factura impresa a la impressora de tiquets, obre la comanda a la caixa.",
    "ca-ES-valencia":
      "La factura completa {invoice} espera a la impressora d’oficina «{printer}», que té un treball anterior retingut. {hold:printer_hold} La factura s’imprimirà després d’aquell treball. Per a donar al client la factura impresa a la impressora de tiquets, obri la comanda en la caixa.",
    "eu-ES":
      "Faktura osoa ({invoice}): «{printer}» bulegoko inprimagailuaren zain dago, aurreko lan bat atxikita duelako. {hold:printer_hold} Faktura haren ondoren inprimatuko da. Bezeroari faktura tiketen inprimagailuan emateko, ireki eskaera terminalean.",
    "gl-ES":
      "A factura completa {invoice} está pendente da impresora de oficina «{printer}», que ten un traballo anterior en espera. {hold:printer_hold} A factura imprimirase despois dese traballo. Para entregarlle ao cliente a factura pola impresora de tíckets, abre o pedido no punto de venda.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} is waiting for office printer “{printer}”, which is holding an earlier job. {hold:printer_hold} The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open it in Bills on a till.",
        es: "La corrección de factura {invoice} está esperando a la impresora de oficina «{printer}», que tiene retenido un trabajo anterior. {hold:printer_hold} Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, ábrela en Cuentas en un TPV.",
        "ca-ES":
          "La correcció de factura {invoice} espera a la impressora d’oficina «{printer}», que té un treball anterior retingut. {hold:printer_hold} La factura s’imprimirà després d’aquell treball. Per donar al client la factura impresa a la impressora de tiquets, obre-la a «Comptes» en una caixa.",
        "ca-ES-valencia":
          "La correcció de factura {invoice} espera a la impressora d’oficina «{printer}», que té un treball anterior retingut. {hold:printer_hold} La factura s’imprimirà després d’aquell treball. Per a donar al client la factura impresa a la impressora de tiquets, obri-la en «Comptes» en una caixa.",
        "eu-ES":
          "Fakturaren zuzenketa ({invoice}): «{printer}» bulegoko inprimagailuaren zain dago, aurreko lan bat atxikita duelako. {hold:printer_hold} Faktura haren ondoren inprimatuko da. Bezeroari faktura tiketen inprimagailuan emateko, ireki terminal bateko «Kontuak» atalean.",
        "gl-ES":
          "A factura rectificativa {invoice} está pendente da impresora de oficina «{printer}», que ten un traballo anterior en espera. {hold:printer_hold} A factura imprimirase despois dese traballo. Para entregarlle ao cliente a factura pola impresora de tíckets, ábrea en «Contas» nun punto de venda.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} is waiting for office printer “{printer}”, which is holding an earlier job. {hold:printer_hold} The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open it in Bills on a till.",
        es: "La corrección de factura por sustitución {invoice} está esperando a la impresora de oficina «{printer}», que tiene retenido un trabajo anterior. {hold:printer_hold} Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, ábrela en Cuentas en un TPV.",
        "ca-ES":
          "La correcció de factura per substitució {invoice} espera a la impressora d’oficina «{printer}», que té un treball anterior retingut. {hold:printer_hold} La factura s’imprimirà després d’aquell treball. Per donar al client la factura impresa a la impressora de tiquets, obre-la a «Comptes» en una caixa.",
        "ca-ES-valencia":
          "La correcció de factura per substitució {invoice} espera a la impressora d’oficina «{printer}», que té un treball anterior retingut. {hold:printer_hold} La factura s’imprimirà després d’aquell treball. Per a donar al client la factura impresa a la impressora de tiquets, obri-la en «Comptes» en una caixa.",
        "eu-ES":
          "Fakturaren zuzenketa ordezkapen bidez ({invoice}): «{printer}» bulegoko inprimagailuaren zain dago, aurreko lan bat atxikita duelako. {hold:printer_hold} Faktura haren ondoren inprimatuko da. Bezeroari faktura tiketen inprimagailuan emateko, ireki terminal bateko «Kontuak» atalean.",
        "gl-ES":
          "A factura rectificativa por substitución {invoice} está pendente da impresora de oficina «{printer}», que ten un traballo anterior en espera. {hold:printer_hold} A factura imprimirase despois dese traballo. Para entregarlle ao cliente a factura pola impresora de tíckets, ábrea en «Contas» nun punto de venda.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} is waiting for office printer “{printer}”, which is holding an earlier job. {hold:printer_hold} The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open it in Bills on a till.",
        es: "La factura de anulación {invoice} está esperando a la impresora de oficina «{printer}», que tiene retenido un trabajo anterior. {hold:printer_hold} Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, ábrela en Cuentas en un TPV.",
        "ca-ES":
          "La factura d’anul·lació {invoice} espera a la impressora d’oficina «{printer}», que té un treball anterior retingut. {hold:printer_hold} La factura s’imprimirà després d’aquell treball. Per donar al client la factura impresa a la impressora de tiquets, obre-la a «Comptes» en una caixa.",
        "ca-ES-valencia":
          "La factura d’anul·lació {invoice} espera a la impressora d’oficina «{printer}», que té un treball anterior retingut. {hold:printer_hold} La factura s’imprimirà després d’aquell treball. Per a donar al client la factura impresa a la impressora de tiquets, obri-la en «Comptes» en una caixa.",
        "eu-ES":
          "Baliogabetze-faktura ({invoice}): «{printer}» bulegoko inprimagailuaren zain dago, aurreko lan bat atxikita duelako. {hold:printer_hold} Faktura haren ondoren inprimatuko da. Bezeroari faktura tiketen inprimagailuan emateko, ireki terminal bateko «Kontuak» atalean.",
        "gl-ES":
          "A factura de anulación {invoice} está pendente da impresora de oficina «{printer}», que ten un traballo anterior en espera. {hold:printer_hold} A factura imprimirase despois dese traballo. Para entregarlle ao cliente a factura pola impresora de tíckets, ábrea en «Contas» nun punto de venda.",
      },
    },
  },
  "device.battery_low": {
    en: "Device “{device}” battery is low ({percent:percent}). Charge it.",
    es: "La batería del dispositivo «{device}» está baja ({percent:percent}). Cárgalo.",
    "ca-ES": "Queda poca bateria al dispositiu «{device}» ({percent:percent}). Carrega’l.",
    "eu-ES":
      "«{device}» gailuari bateria gutxi geratzen zaio ({percent:percent}). Jarri kargatzen.",
    "gl-ES": "Ao dispositivo «{device}» quédalle pouca batería ({percent:percent}). Cárgao.",
  },
  "reader.battery_low": {
    en: "Card reader “{reader}” battery is low ({percent:percent}). Charge it to avoid interruptions at the till.",
    es: "La batería del lector de tarjetas «{reader}» está baja ({percent:percent}). Cárgalo para evitar interrupciones en la caja.",
    "ca-ES":
      "Queda poca bateria al lector de targetes «{reader}» ({percent:percent}). Carrega’l per evitar interrupcions a la caixa.",
    "ca-ES-valencia":
      "Queda poca bateria al lector de targetes «{reader}» ({percent:percent}). Carrega’l per a evitar interrupcions en la caixa.",
    "eu-ES":
      "«{reader}» txartel-irakurgailuari bateria gutxi geratzen zaio ({percent:percent}). Jarri kargatzen terminalean etenik ez izateko.",
    "gl-ES":
      "Ao lector de tarxetas «{reader}» quédalle pouca batería ({percent:percent}). Cárgao para evitar interrupcións no punto de venda.",
  },
  "reader.status_unavailable": {
    en: "Waitron could not check card reader “{reader}”.",
    es: "Waitron no ha podido comprobar el lector de tarjetas «{reader}».",
    "ca-ES": "Waitron no ha pogut comprovar el lector de targetes «{reader}».",
    "eu-ES": "Waitronek ezin izan du «{reader}» txartel-irakurgailua egiaztatu.",
    "gl-ES": "Waitron non puido comprobar o lector de tarxetas «{reader}».",
  },
  "reader.offline": {
    en: "“{reader}” is offline.",
    es: "«{reader}» está sin conexión.",
    "ca-ES": "«{reader}» està sense connexió.",
    "eu-ES": "«{reader}» konexiorik gabe dago.",
    "gl-ES": "«{reader}» está sen conexión.",
  },
  "content.suggestions_ready": {
    en: "Translations ready. Items to review: {count:count}.",
    es: "Traducciones listas. Elementos por revisar: {count:count}.",
    "ca-ES": "Traduccions a punt. Elements pendents de revisió: {count:count}.",
    "eu-ES": "Itzulpenak prest. Berrikusteko elementuak: {count:count}.",
    "gl-ES": "Traducións listas. Elementos pendentes de revisar: {count:count}.",
  },
  "content.suggestions_ready_partly": {
    en: "Translations ready. Items to review: {count:count}. Couldn't be done this time: {failed:count}.",
    es: "Traducciones listas. Elementos por revisar: {count:count}. No se han podido hacer esta vez: {failed:count}.",
    "ca-ES":
      "Traduccions a punt. Elements pendents de revisió: {count:count}. Elements que no s’han pogut traduir aquest cop: {failed:count}.",
    "ca-ES-valencia":
      "Traduccions a punt. Elements pendents de revisió: {count:count}. Elements que no s’han pogut traduir esta vegada: {failed:count}.",
    "eu-ES":
      "Itzulpenak prest. Berrikusteko elementuak: {count:count}. Oraingoan egin ezin izan direnak: {failed:count}.",
    "gl-ES":
      "Traducións listas. Elementos pendentes de revisar: {count:count}. Elementos que non se puideron traducir desta vez: {failed:count}.",
  },
};

export const ALERT_WORDS: Readonly<
  Record<
    string,
    {
      readonly words: Readonly<Record<string, Words>>;
      readonly otherwise: Words;
    }
  >
> = {
  returned_document: {
    words: {
      receipt: {
        en: "receipt {invoice}",
        es: "del ticket {invoice}",
        "ca-ES": "del tiquet {invoice}",
        "ca-ES-valencia": "del tiquet {invoice}",
        "eu-ES": "{invoice} tiketeko",
        "gl-ES": "do tícket {invoice}",
      },
    },
    otherwise: {
      en: "invoice {invoice}",
      es: "de la factura {invoice}",
      "ca-ES": "de la factura {invoice}",
      "ca-ES-valencia": "de la factura {invoice}",
      "eu-ES": "{invoice} fakturako",
      "gl-ES": "da factura {invoice}",
    },
  },
  returned_money: {
    words: {
      refund: {
        en: "The old box was refunding {pending:money}.",
        es: "El servidor anterior estaba devolviendo {pending:money}.",
        "ca-ES": "El servidor anterior estava retornant {pending:money}.",
        "ca-ES-valencia": "El servidor anterior estava retornant {pending:money}.",
        "eu-ES": "Aurreko Waitron zerbitzaria {pending:money} itzultzen ari zen.",
        "gl-ES": "O servidor anterior estaba a devolver {pending:money}.",
      },
    },
    otherwise: {
      en: "The old box took {taken:money} and was refunding {pending:money}.",
      es: "El servidor anterior cobró {taken:money} y estaba devolviendo {pending:money}.",
      "ca-ES": "El servidor anterior va cobrar {taken:money} i estava retornant {pending:money}.",
      "ca-ES-valencia":
        "El servidor anterior va cobrar {taken:money} i estava retornant {pending:money}.",
      "eu-ES":
        "Aurreko Waitron zerbitzariak {taken:money} kobratu zituen eta {pending:money} itzultzen ari zen.",
      "gl-ES": "O servidor anterior cobrou {taken:money} e estaba a devolver {pending:money}.",
    },
  },
  online_reference: {
    words: {
      code: {
        en: " (transaction {transactionCode})",
        es: " (transacción {transactionCode})",
        "ca-ES": " (transacció {transactionCode})",
        "ca-ES-valencia": " (transacció {transactionCode})",
        "eu-ES": " (transakzioa: {transactionCode})",
        "gl-ES": " (transacción {transactionCode})",
      },
      start: {
        en: " (payment started {startedAt:minute})",
        es: " (inicio del pago · {startedAt:minute})",
        "ca-ES": " (inici del pagament · {startedAt:minute})",
        "ca-ES-valencia": " (inici del pagament · {startedAt:minute})",
        "eu-ES": " (ordainketaren hasiera: {startedAt:minute})",
        "gl-ES": " (inicio do pagamento · {startedAt:minute})",
      },
    },
    otherwise: {
      en: "",
      es: "",
      "ca-ES": "",
      "ca-ES-valencia": "",
      "eu-ES": "",
      "gl-ES": "",
    },
  },
  not_checked: {
    words: {
      unplaced: {
        en: "new AEAT records with no readable invoice number: {count:count}",
        es: "registros nuevos de la AEAT sin número de factura legible: {count:count}",
        "ca-ES": "registres nous de l’AEAT sense número de factura llegible: {count:count}",
        "eu-ES": "faktura-zenbaki irakurgarririk gabeko AEATren erregistro berriak: {count:count}",
        "gl-ES": "rexistros novos da AEAT sen número de factura lexible: {count:count}",
      },
    },
    otherwise: {
      en: "not checked: {numbers}",
      es: "sin comprobar: {numbers}",
      "ca-ES": "sense comprovar: {numbers}",
      "eu-ES": "egiaztatu gabe: {numbers}",
      "gl-ES": "sen comprobar: {numbers}",
    },
  },
  online_payment: {
    words: {
      received: {
        en: "stayed open when the online payment ended because a payment had already been received.",
        es: "quedó abierto al terminar el pago en línea porque ya se había recibido un pago.",
        "ca-ES":
          "va quedar oberta en acabar el pagament en línia perquè ja s’havia rebut un pagament.",
        "ca-ES-valencia":
          "va quedar oberta en acabar el pagament en línia perquè ja s’havia rebut un pagament.",
        "eu-ES": "irekita geratu da lineako ordainketa amaitzean, ordainketa bat jada jaso zelako.",
        "gl-ES": "quedou aberto ao rematar o pagamento en liña porque xa se recibira un pagamento.",
      },
      refused: {
        en: "was charged by SumUp after the online payment ended. Refund the remaining {amount:money} in SumUp.",
        es: "se cobró en SumUp cuando el pago en línea ya había terminado. Devuelve los {amount:money} pendientes en SumUp.",
        "ca-ES":
          "es va cobrar a SumUp quan el pagament en línia ja havia acabat. Fes la devolució dels {amount:money} pendents al tauler de SumUp.",
        "ca-ES-valencia":
          "es va cobrar a SumUp quan el pagament en línia ja havia acabat. Fes la devolució dels {amount:money} pendents al tauler de SumUp.",
        "eu-ES":
          "SumUpek kobratu du lineako ordainketa amaitu ondoren. Itzuli falta diren {amount:money} SumUpen.",
        "gl-ES":
          "cobrouse en SumUp cando o pagamento en liña xa rematara. Devolve os {amount:money} pendentes en SumUp.",
      },
      overdue: {
        en: "was charged by SumUp after the online payment ended. The refund of {amount:money} is still unconfirmed after an hour. If it is missing in SumUp, refund it there.",
        es: "se cobró en SumUp cuando el pago en línea ya había terminado. Tras una hora sigue sin confirmarse la devolución de {amount:money}. Si no aparece en SumUp, hazla allí.",
        "ca-ES":
          "es va cobrar a SumUp quan el pagament en línia ja havia acabat. Després d’una hora encara no s’ha confirmat la devolució de {amount:money}. Si no apareix a SumUp, fes-la allà.",
        "ca-ES-valencia":
          "es va cobrar a SumUp quan el pagament en línia ja havia acabat. Després d’una hora encara no s’ha confirmat la devolució de {amount:money}. Si no apareix a SumUp, fes-la allí.",
        "eu-ES":
          "SumUpek kobratu du lineako ordainketa amaitu ondoren. Ordubete igaro da eta {amount:money} itzulketa baieztatu gabe dago. SumUpen agertzen ez bada, egin itzulketa han.",
        "gl-ES":
          "cobrouse en SumUp cando o pagamento en liña xa rematara. Tras unha hora segue sen confirmarse a devolución de {amount:money}. Se non aparece en SumUp, faina alí.",
      },
      unconfirmed: {
        en: "was charged {amount:money} by SumUp after the online payment ended. The box keeps checking for a refund.",
        es: "se cobró en SumUp por {amount:money} cuando el pago en línea ya había terminado. El servidor sigue comprobando si se ha devuelto el dinero.",
        "ca-ES":
          "es va cobrar a SumUp per {amount:money} quan el pagament en línia ja havia acabat. El servidor continua comprovant si s’han tornat els diners.",
        "ca-ES-valencia":
          "es va cobrar a SumUp per {amount:money} quan el pagament en línia ja havia acabat. El servidor continua comprovant si s’han tornat els diners.",
        "eu-ES":
          "dela eta, SumUpek {amount:money} kobratu ditu lineako ordainketa amaitu ondoren. Waitron zerbitzariak itzulketarik badagoen egiaztatzen jarraitzen du.",
        "gl-ES":
          "cobrouse en SumUp por {amount:money} cando o pagamento en liña xa rematara. O servidor segue comprobando se se devolveron os cartos.",
      },
    },
    otherwise: {
      en: "needs attention.",
      es: "requiere atención.",
      "ca-ES": "requereix atenció.",
      "ca-ES-valencia": "requerix atenció.",
      "eu-ES": "arreta behar du.",
      "gl-ES": "require atención.",
    },
  },
  bucket_copy_refusal: {
    words: {
      pointer_changed: {
        en: "Another box may have saved a file to the same backup location. Live backups on this box have been paused to avoid overwriting the other box's files. If this box still serves your venue, configure a new backup location with Change location in Live backup to restart live backups.",
        es: "Puede que otro servidor haya guardado un archivo en la misma ubicación de la copia de seguridad. Las copias en directo de este servidor se han pausado para no sobrescribir los archivos del otro. Si este servidor sigue atendiendo el local, configura una ubicación nueva con «Cambiar la ubicación» en Copia en directo para reanudar las copias en directo.",
        "eu-ES":
          "Baliteke beste zerbitzari batek fitxategi bat segurtasun-kopien kokapen berean gorde izana. Zerbitzari honetako zuzeneko kopiak eten dira, beste zerbitzariaren fitxategiak ez gainidazteko. Lokal honi zerbitzari honek ematen badio oraindik zerbitzua, konfiguratu kokapen berri bat «Zuzeneko kopia» ataleko «Aldatu kokapena» erabiliz zuzeneko kopiak berrabiarazteko.",
        "gl-ES":
          "Pode que outro servidor gardase un ficheiro na mesma localización das copias de seguridade. As copias en directo deste servidor puxéronse en pausa para non sobrescribir os ficheiros do outro. Se este servidor segue atendendo o local, configura unha localización nova con «Cambia a localización» en Copia en directo para retomar as copias en directo.",
        "ca-ES":
          "Pot ser que un altre servidor hagi desat un fitxer a la mateixa ubicació de la còpia de seguretat. Les còpies en directe d’aquest servidor s’han posat en pausa per no sobreescriure els fitxers de l’altre. Si aquest servidor encara dona servei al local, configura una ubicació nova amb «Canvia la ubicació» a Còpia en directe per reprendre les còpies en directe.",
        "ca-ES-valencia":
          "Pot ser que un altre servidor haja guardat un fitxer a la mateixa ubicació de la còpia de seguretat. Les còpies en directe d’este servidor s’han posat en pausa per no sobreescriure els fitxers de l’altre. Si este servidor encara dona servei al local, configura una ubicació nova amb «Canvia la ubicació» a Còpia en directe per reprendre les còpies en directe.",
      },
      pointer_newer_term: {
        en: "Another box may have taken over this venue's live backup. Live backups on this box have been paused, and restarting this box won't restart them. If this box still serves your venue, configure a new, unused backup location or folder with Change location in Live backup.",
        es: "Puede que otro servidor haya tomado el relevo de la copia en directo de este local. Las copias en directo de este servidor se han pausado y no se reanudarán aunque lo reinicies. Si este servidor sigue atendiendo el local, configura una ubicación o una carpeta nueva y sin usar con «Cambiar la ubicación» en Copia en directo.",
        "eu-ES":
          "Baliteke beste zerbitzari batek hartu izana lokal honetako zuzeneko kopiaren ardura. Zerbitzari honetako zuzeneko kopiak eten dira, eta zerbitzaria berrabiarazita ere ez dira berrabiaraziko. Lokal honi zerbitzari honek ematen badio oraindik zerbitzua, konfiguratu erabili gabeko kokapen edo karpeta berri bat «Zuzeneko kopia» ataleko «Aldatu kokapena» erabiliz.",
        "gl-ES":
          "Pode que outro servidor se fixese cargo da copia en directo deste local. As copias en directo deste servidor puxéronse en pausa e non se retomarán aínda que o reinicies. Se este servidor segue atendendo o local, configura unha localización ou un cartafol novos e sen usar con «Cambia a localización» en Copia en directo.",
        "ca-ES":
          "Pot ser que un altre servidor hagi pres el relleu de la còpia en directe d’aquest local. Les còpies en directe d’aquest servidor s’han posat en pausa i no es reprendran encara que el reiniciïs. Si aquest servidor encara dona servei al local, configura una ubicació o una carpeta nova i sense usar amb «Canvia la ubicació» a Còpia en directe.",
        "ca-ES-valencia":
          "Pot ser que un altre servidor haja pres el relleu de la còpia en directe d’este local. Les còpies en directe d’este servidor s’han posat en pausa i no es reprendran encara que el reinicies. Si este servidor encara dona servei al local, configura una ubicació o una carpeta nova i sense usar amb «Canvia la ubicació» a Còpia en directe.",
      },
    },
    otherwise: {
      en: "No new changes from this box are reaching it. If another box replaced this one, switch this box off.",
      es: "No le llegan cambios nuevos de este servidor. Si otro servidor sustituyó a este, apaga este servidor.",
      "eu-ES":
        "Ez zaio Waitron zerbitzari honetako aldaketa berririk iristen. Beste Waitron zerbitzari batek hau ordeztu badu, itzali hau.",
      "gl-ES":
        "Non chegan cambios novos deste servidor. Se outro servidor substituíu este, apágao.",
      "ca-ES":
        "No hi arriben canvis nous d’aquest servidor. Si un altre servidor ha substituït aquest servidor, apaga aquest servidor.",
      "ca-ES-valencia":
        "No hi arriben canvis nous d’este servidor. Si un altre servidor ha substituït este servidor, apaga este servidor.",
    },
  },
  standby_copy_refusal: {
    words: {
      pointer_changed: {
        en: "Another box may have saved a file to the spare box. Copying from this box has been paused to avoid overwriting the other box's files. If this box still serves your venue, restart this box from Box status to restart copying.",
        es: "Puede que otro servidor haya guardado un archivo en el servidor de reserva. La copia desde este servidor se ha pausado para no sobrescribir los archivos del otro. Si este servidor sigue atendiendo el local, reinícialo desde Estado del servidor para reanudar la copia.",
        "eu-ES":
          "Baliteke beste zerbitzari batek fitxategi bat gorde izana ordezko zerbitzarian. Zerbitzari honetatik kopiatzea eten da bestearen fitxategiak ez gainidazteko. Zerbitzari honek oraindik zure lokalari zerbitzua ematen badio, berrabiarazi zerbitzari hau Waitron zerbitzariaren egoera orritik kopiatzen jarraitzeko.",
        "gl-ES":
          "Pode que outro servidor gardase un ficheiro no servidor de reserva. A copia desde este servidor quedou en pausa para non sobrescribir os ficheiros do outro. Se este servidor segue a atender o local, reiníciao desde Estado do servidor para retomar a copia.",
        "ca-ES":
          "Pot ser que un altre servidor hagi desat un fitxer al servidor de reserva. La còpia des d’aquest servidor s’ha posat en pausa per no sobreescriure els fitxers de l’altre. Si aquest servidor encara atén el local, reinicia’l des d’Estat del servidor per reprendre la còpia.",
        "ca-ES-valencia":
          "Pot ser que un altre servidor haja guardat un fitxer al servidor de reserva. La còpia des d’este servidor s’ha posat en pausa per a no sobreescriure els fitxers de l’altre. Si este servidor encara atén el local, reinicia’l des d’Estat del servidor per a reprendre la còpia.",
      },
      pointer_newer_term: {
        en: "Another box may have taken over from this one. Copying from this box to the spare box has been paused, and restarting this box won't restart copying.",
        es: "Puede que otro servidor haya tomado el relevo de este. La copia desde este servidor al de reserva se ha pausado y no se reanudará aunque lo reinicies.",
        "eu-ES":
          "Baliteke beste zerbitzari batek honen lekua hartu izana. Zerbitzari honetatik ordezko zerbitzarira kopiatzea eten da, eta zerbitzari hau berrabiarazita ere ez da berriro hasiko.",
        "gl-ES":
          "Pode que outro servidor tomase o relevo deste. A copia desde este servidor ao de reserva quedou en pausa e non se retomará aínda que reinicies este servidor.",
        "ca-ES":
          "Pot ser que un altre servidor hagi pres el relleu d’aquest. La còpia des d’aquest servidor al de reserva s’ha posat en pausa i no es reprendrà encara que el reiniciïs.",
        "ca-ES-valencia":
          "Pot ser que un altre servidor haja pres el relleu d’este. La còpia des d’este servidor al de reserva s’ha posat en pausa i no es reprendrà encara que el reinicies.",
      },
    },
    otherwise: COPY_REFUSED,
  },
  bucket_copy_settings: {
    words: {
      folder_in_use: {
        en: "The live backup has not started. The folder in your backup location contains another venue's backup, or a backup that this version of Waitron can't use. That backup hasn't been changed. Configure an unused folder with Change location in Live backup to start live backups.",
        es: "La copia en directo no se ha iniciado. La carpeta de la ubicación de la copia de seguridad contiene la copia de otro local, o una copia que esta versión de Waitron no puede usar. Esa copia no se ha modificado. Configura una carpeta sin usar con «Cambiar la ubicación» en Copia en directo para iniciar las copias en directo.",
        "eu-ES":
          "Zuzeneko kopia ez da hasi. Segurtasun-kopien kokapeneko karpetan beste lokal baten kopia bat dago, edo Waitronen bertsio honek erabili ezin duen kopia bat. Kopia hori ez da aldatu. Konfiguratu erabili gabeko karpeta bat «Zuzeneko kopia» ataleko «Aldatu kokapena» erabiliz zuzeneko kopiak abiarazteko.",
        "gl-ES":
          "A copia en directo non se iniciou. O cartafol da localización da copia de seguridade contén unha copia doutro local ou unha copia que esta versión de Waitron non pode usar. Esa copia non se modificou. Configura un cartafol sen usar con «Cambia a localización» en Copia en directo para iniciar as copias en directo.",
        "ca-ES":
          "La còpia en directe no s’ha iniciat. La carpeta de la ubicació de la còpia de seguretat conté una còpia d’un altre local o una còpia que aquesta versió de Waitron no pot fer servir. Aquesta còpia no s’ha modificat. Configura una carpeta sense usar amb «Canvia la ubicació» a Còpia en directe per iniciar les còpies en directe.",
        "ca-ES-valencia":
          "La còpia en directe no s’ha iniciat. La carpeta de la ubicació de la còpia de seguretat conté una còpia d’un altre local o una còpia que esta versió de Waitron no pot usar. Esta còpia no s’ha modificat. Configura una carpeta sense usar amb «Canvia la ubicació» a Còpia en directe per a iniciar les còpies en directe.",
      },
    },
    otherwise: {
      en: "The live backup has not started. This box couldn't use the saved live backup settings, so new changes aren't being saved there. You can keep selling. Enter the settings again with Change location in Live backup to start live backups.",
      es: "La copia en directo no se ha iniciado. Este servidor no ha podido usar los ajustes guardados de la copia en directo, así que los cambios nuevos no se están guardando. Puedes seguir vendiendo. Vuelve a introducir los ajustes con «Cambiar la ubicación» en Copia en directo para iniciar las copias en directo.",
      "eu-ES":
        "Zuzeneko kopia ez da hasi. Zerbitzari honek ezin izan ditu erabili zuzeneko kopiaren gordetako ezarpenak. Horregatik, aldaketa berriak ez dira han gordetzen ari. Saltzen jarrai dezakezu. Sartu berriro ezarpenak «Zuzeneko kopia» ataleko «Aldatu kokapena» erabiliz zuzeneko kopiak abiarazteko.",
      "gl-ES":
        "A copia en directo non se iniciou. Este servidor non puido usar os axustes gardados da copia en directo, polo que os cambios novos non se están a gardar alí. Podes seguir vendendo. Volve introducir os axustes con «Cambia a localización» en Copia en directo para iniciar as copias en directo.",
      "ca-ES":
        "La còpia en directe no s’ha iniciat. Aquest servidor no ha pogut fer servir els ajustos desats de la còpia en directe, de manera que els canvis nous no s’hi estan desant. Pots continuar venent. Torna a introduir els ajustos amb «Canvia la ubicació» a Còpia en directe per iniciar les còpies en directe.",
      "ca-ES-valencia":
        "La còpia en directe no s’ha iniciat. Este servidor no ha pogut usar els ajustos guardats de la còpia en directe, de manera que els canvis nous no s’hi estan guardant. Pots continuar venent. Torna a introduir els ajustos amb «Canvia la ubicació» a Còpia en directe per a iniciar les còpies en directe.",
    },
  },
  // These sentences extend the stopped-copy message only for a recognised reason.
  bucket_copy_stop: {
    words: {
      supervisor_failed: {
        en: " The live backup program failed. Restart live backups with Start the copy again, in Backups.",
        es: " El programa de copia en directo ha fallado. Reanuda las copias en directo con «Volver a iniciar la copia», en Copias de seguridad.",
        "eu-ES":
          " Zuzeneko kopiaren programak huts egin du. Zuzeneko kopiak berrabiarazteko, sakatu «Hasi kopia berriro» Segurtasun-kopiak atalean.",
        "gl-ES":
          " Fallou o programa da copia en directo. Retoma as copias en directo con «Volve iniciar a copia», en Copias de seguridade.",
        "ca-ES":
          " Ha fallat el programa de còpia en directe. Reprèn les còpies en directe amb «Torna a iniciar la còpia», a Còpies de seguretat.",
      },
      start_failed: {
        en: " The live backup failed to start. Restart live backups with Start the copy again, in Backups.",
        es: " La copia en directo no se ha podido iniciar. Reanuda las copias en directo con «Volver a iniciar la copia», en Copias de seguridad.",
        "eu-ES":
          " Ezin izan da zuzeneko kopia hasi. Zuzeneko kopiak berrabiarazteko, sakatu «Hasi kopia berriro» Segurtasun-kopiak atalean.",
        "gl-ES":
          " Non se puido iniciar a copia en directo. Retoma as copias en directo con «Volve iniciar a copia», en Copias de seguridade.",
        "ca-ES":
          " No s’ha pogut iniciar la còpia en directe. Reprèn les còpies en directe amb «Torna a iniciar la còpia», a Còpies de seguretat.",
      },
      litestream_unavailable: {
        en: " This box couldn't run the live backup program. Restart live backups with Start the copy again, in Backups.",
        es: " Este servidor no ha podido ejecutar el programa de copia en directo. Reanuda las copias en directo con «Volver a iniciar la copia», en Copias de seguridad.",
        "eu-ES":
          " Waitron zerbitzari honek ezin izan du zuzeneko kopiaren programa exekutatu. Zuzeneko kopiak berrabiarazteko, sakatu «Hasi kopia berriro» Segurtasun-kopiak atalean.",
        "gl-ES":
          " Este servidor non puido executar o programa da copia en directo. Retoma as copias en directo con «Volve iniciar a copia», en Copias de seguridade.",
        "ca-ES":
          " Aquest servidor no ha pogut executar el programa de còpia en directe. Reprèn les còpies en directe amb «Torna a iniciar la còpia», a Còpies de seguretat.",
        "ca-ES-valencia":
          " Este servidor no ha pogut executar el programa de còpia en directe. Reprèn les còpies en directe amb «Torna a iniciar la còpia», a Còpies de seguretat.",
      },
      reseal_required: {
        en: " This box couldn't save the locked copy of its keys and settings. Live backups will restart automatically once that copy is saved.",
        es: " Este servidor no ha podido guardar la copia cifrada de sus claves y ajustes. Las copias en directo se reanudarán automáticamente cuando se guarde.",
        "eu-ES":
          " Waitron zerbitzari honek ezin izan du gakoen eta ezarpenen kopia zifratua gorde. Kopia hori gordetzean, zuzeneko kopiak automatikoki berrabiaraziko dira.",
        "gl-ES":
          " Este servidor non puido gardar a copia cifrada das súas claves e axustes. As copias en directo retomaranse automaticamente cando se garde.",
        "ca-ES":
          " Aquest servidor no ha pogut desar la còpia xifrada de les claus i els ajustos. Les còpies en directe es reprendran automàticament quan es desi.",
        "ca-ES-valencia":
          " Este servidor no ha pogut guardar la còpia xifrada de les claus i els ajustos. Les còpies en directe es reprendran automàticament quan es guarde.",
      },
      no_membership: {
        en: " This box has no record linking this box to this venue.",
        es: " Este servidor no tiene ningún registro que lo vincule a este local.",
        "eu-ES": " Waitron zerbitzari honek ez du lokal honekin lotzen duen erregistrorik.",
        "gl-ES": " Este servidor non ten ningún rexistro que o vincule con este local.",
        "ca-ES": " Aquest servidor no té cap registre que el vinculi a aquest local.",
        "ca-ES-valencia": " Este servidor no té cap registre que el vincule a este local.",
      },
      pointer_missing: {
        en: " The file that marks the current copy couldn't be found or saved. Restart live backups with Start the copy again, in Backups.",
        es: " No se ha podido encontrar ni guardar el archivo que marca la copia actual. Reanuda las copias en directo con «Volver a iniciar la copia», en Copias de seguridad.",
        "eu-ES":
          " Ezin izan da uneko kopia markatzen duen fitxategia aurkitu edo gorde. Zuzeneko kopiak berrabiarazteko, sakatu «Hasi kopia berriro» Segurtasun-kopiak atalean.",
        "gl-ES":
          " Non se puido atopar nin gardar o ficheiro que marca a copia actual. Retoma as copias en directo con «Volve iniciar a copia», en Copias de seguridade.",
        "ca-ES":
          " No s’ha pogut trobar ni desar el fitxer que marca la còpia actual. Reprèn les còpies en directe amb «Torna a iniciar la còpia», a Còpies de seguretat.",
        "ca-ES-valencia":
          " No s’ha pogut trobar ni guardar el fitxer que marca la còpia actual. Reprèn les còpies en directe amb «Torna a iniciar la còpia», a Còpies de seguretat.",
      },
    },
    otherwise: { en: "", es: "", "eu-ES": "", "gl-ES": "" },
  },
  spare_copy_phase: {
    words: {
      upload: {
        en: "changes wait to be sent to the spare",
        es: "hay cambios pendientes de enviar al servidor de reserva",
        "eu-ES": "aldaketak ordezko Waitron zerbitzarira bidaltzeko zain daude",
        "gl-ES": "hai cambios pendentes de enviar ao servidor de reserva",
        "ca-ES": "hi ha canvis pendents d’enviar al servidor de reserva",
      },
      apply: {
        en: "received changes wait to be applied",
        es: "hay cambios recibidos pendientes de aplicar",
        "eu-ES": "jasotako aldaketak aplikatzeko zain daude",
        "gl-ES": "hai cambios recibidos pendentes de aplicar",
        "ca-ES": "hi ha canvis rebuts pendents d’aplicar",
      },
    },
    otherwise: {
      en: "the copy is pending",
      es: "la copia está pendiente",
      "eu-ES": "kopia zain dago",
      "gl-ES": "a copia está pendente",
      "ca-ES": "la còpia està pendent",
    },
  },
  job_name: {
    words: {
      "fiscal.drain": {
        en: "sending invoices to the tax agency",
        es: "el envío de facturas a la Agencia Tributaria",
        "ca-ES": "enviament de factures a l’Agència Tributària",
        "eu-ES": "fakturak Zerga Agentziara bidaltzea",
        "gl-ES": "o envío de facturas á Axencia Tributaria",
      },
      "payments.reconcile": {
        en: "checking card provider records",
        es: "la comprobación de los registros del proveedor de pagos",
        "ca-ES": "comprovació dels registres del proveïdor de pagaments",
        "eu-ES": "txartel-hornitzailearen erregistroak egiaztatzea",
        "gl-ES": "a comprobación dos rexistros do provedor de pagamentos",
      },
      "card.follow_up": {
        en: "following up card payments and refunds",
        es: "el seguimiento de pagos y devoluciones con tarjeta",
        "ca-ES": "seguiment dels pagaments i les devolucions amb targeta",
        "eu-ES": "txartel bidezko ordainketen eta itzulketen jarraipena egitea",
        "gl-ES": "o seguimento de pagamentos e devolucións con tarxeta",
      },
      "attendance.end_of_day": {
        en: "closing staff working days",
        es: "el cierre de las jornadas del personal",
        "ca-ES": "tancament de les jornades laborals del personal",
        "eu-ES": "langileen lanaldiak ixtea",
        "gl-ES": "o peche das xornadas do persoal",
      },
      "mail.send": {
        en: "sending emails",
        es: "el envío de correos",
        "ca-ES": "enviament de correus electrònics",
        "eu-ES": "mezu elektronikoak bidaltzea",
        "gl-ES": "o envío de correos electrónicos",
      },
      "fiscal.certificate_reminders": {
        en: "reminders about the tax certificate",
        es: "los avisos sobre el certificado digital",
        "ca-ES": "recordatoris del certificat fiscal",
        "eu-ES": "zerga-ziurtagiriari buruzko oroigarriak",
        "gl-ES": "os avisos sobre o certificado dixital",
      },
      "box.alert_mail": {
        en: "alert emails to managers",
        es: "los correos de aviso a los responsables",
        "ca-ES": "enviament d’avisos per correu electrònic als responsables",
        "eu-ES": "arduradunei abisuak posta elektronikoz bidaltzea",
        "gl-ES": "os avisos por correo ás persoas responsables",
      },
      "box.name_tag": {
        en: "updating the venue name on the disk",
        es: "la actualización del nombre del local en el disco",
        "ca-ES": "actualització del nom del local al disc",
        "eu-ES": "lokalaren izena diskoan eguneratzea",
        "gl-ES": "a actualización do nome do local no disco",
      },
      "go_live.cleanup": {
        en: "deleting the Preparation data",
        es: "el borrado de los datos de Preparación",
        "ca-ES": "supressió de les dades de Preparació",
        "eu-ES": "Prestaketa moduko datuak ezabatzea",
        "gl-ES": "a eliminación dos datos de Preparación",
      },
      "menu.activation": {
        en: "putting scheduled menus live",
        es: "la publicación de las cartas programadas",
        "ca-ES": "activació dels menús programats",
        "eu-ES": "programatutako kartak argitaratzea",
        "gl-ES": "a publicación das cartas programadas",
      },
      "receipt.owed": {
        en: "retrying receipts that did not print",
        es: "el reintento de los tickets que no se imprimieron",
        "ca-ES": "reintent d’impressió dels tiquets que no s’han imprès",
        "ca-ES-valencia": "reintent d’impressió dels tiquets que no s’han imprés",
        "eu-ES": "inprimatu ez diren tiketak berriro inprimatzen saiatzea",
        "gl-ES": "os novos intentos de imprimir os tíckets que non se imprimiron",
      },
      "booking.room": {
        en: "assigning tables to bookings",
        es: "la asignación de mesas a las reservas",
        "ca-ES": "assignació de taules a les reserves",
        "ca-ES-valencia": "assignació de taules a les reserves",
        "eu-ES": "erreserbei mahaiak esleitzea",
        "gl-ES": "a asignación de mesas ás reservas",
      },
      "collection.release": {
        en: "sending collection orders to the kitchen",
        es: "el envío a cocina de los pedidos para recoger",
        "ca-ES": "enviament a la cuina de les comandes per recollir",
        "ca-ES-valencia": "enviament a la cuina de les comandes per a arreplegar",
        "eu-ES": "jasotzeko eskaerak sukaldera bidaltzea",
        "gl-ES": "o envío á cociña dos pedidos para recoller",
      },
      "bills.close_of_day": {
        en: "issuing the receipts of bills left open at the end of the business day",
        es: "la emisión de los tickets de las cuentas abiertas al terminar el día de trabajo",
        "ca-ES": "emissió dels tiquets dels comptes que han quedat oberts en tancar la jornada",
        "eu-ES": "lanegunaren amaieran irekita geratu diren kontuen tiketak jaulkitzea",
        "gl-ES": "a emisión dos tíckets das contas abertas ao pechar a xornada",
      },
      "fiscal.refused_corrections": {
        en: "issuing corrections again after AEAT refused them for being dated in the future",
        es: "la nueva emisión de las rectificaciones que la AEAT rechazó por tener una fecha futura",
        "ca-ES":
          "nova emissió de les rectificacions que l’AEAT ha rebutjat perquè tenien una data futura",
        "eu-ES": "AEATk etorkizuneko data izateagatik baztertutako zuzenketak berriz jaulkitzea",
        "gl-ES": "a nova emisión das rectificacións que a AEAT rexeitou por teren unha data futura",
      },
      "fiscal.tamper_watch": {
        en: "checking the invoice record's protections",
        es: "la comprobación de las protecciones del registro de facturas",
        "ca-ES": "comprovació de les proteccions del registre de facturació",
        "eu-ES": "fakturazio-erregistroaren babesak egiaztatzea",
        "gl-ES": "a comprobación das proteccións dos rexistros de facturación",
      },
      "peer.watch": {
        en: "checking whether the other box is online",
        es: "la comprobación de la conexión con el otro servidor",
        "ca-ES": "comprovació de la connexió amb l’altre servidor",
        "ca-ES-valencia": "comprovació de la connexió amb l’altre servidor",
        "eu-ES": "beste Waitron zerbitzariarekiko konexioa egiaztatzea",
        "gl-ES": "a comprobación da conexión co outro servidor",
      },
      "clock.watch": {
        en: "checking the box's clock",
        es: "la comprobación del reloj del servidor",
        "ca-ES": "comprovació del rellotge del servidor",
        "eu-ES": "Waitron zerbitzariaren erlojua egiaztatzea",
        "gl-ES": "a comprobación do reloxo do servidor",
      },
      "storage.free_space": {
        en: "checking disk space",
        es: "la comprobación del espacio en disco",
        "ca-ES": "comprovació de l’espai al disc",
        "eu-ES": "diskoko lekua egiaztatzea",
        "gl-ES": "a comprobación do espazo no disco",
      },
      "backups.scheduled": {
        en: "scheduled backups",
        es: "las copias de seguridad programadas",
        "ca-ES": "còpies de seguretat programades",
        "eu-ES": "segurtasun-kopia programatuak",
        "gl-ES": "as copias de seguridade programadas",
      },
      "backups.download": {
        en: "preparing a backup to download",
        es: "la preparación de una copia de seguridad para descargar",
        "ca-ES": "preparació d’una còpia de seguretat per descarregar",
        "eu-ES": "deskargatzeko segurtasun-kopia prestatzea",
        "gl-ES": "a preparación dunha copia de seguridade para descargar",
      },
      "backups.sealed_state": {
        en: "saving the box's locked keys with its data",
        es: "el guardado de las claves cifradas del servidor con sus datos",
        "ca-ES": "còpia xifrada de les claus del servidor amb les dades",
        "eu-ES": "Waitron zerbitzariaren gako babestuak datuekin gordetzea",
        "gl-ES": "o gardado das chaves cifradas do servidor xunto cos seus datos",
      },
      "spare.disk_slot": {
        en: "updating the spare box's disk recovery key",
        es: "la actualización de la clave de recuperación del disco del servidor de reserva",
        "ca-ES": "actualització de la clau de recuperació del disc del servidor de reserva",
        "eu-ES": "ordezko Waitron zerbitzariaren diskoa berreskuratzeko gakoa eguneratzea",
        "gl-ES": "a actualización da chave de recuperación do disco do servidor de reserva",
      },
      stream: {
        en: "the live backup",
        es: "la copia en directo",
        "ca-ES": "còpia en directe",
        "eu-ES": "zuzeneko kopia",
        "gl-ES": "a copia en directo",
      },
      "cloud.connection": {
        en: "the connection to Waitron Cloud",
        es: "la conexión con Waitron Cloud",
        "ca-ES": "connexió a Waitron Cloud",
        "eu-ES": "Waitron Clouderekiko konexioa",
        "gl-ES": "a conexión con Waitron Cloud",
      },
      "cloud.takeover": {
        en: "checking with Waitron Cloud whether another box has taken over",
        es: "la consulta a Waitron Cloud para saber si otro servidor ha tomado el relevo",
        "ca-ES": "consulta a Waitron Cloud per saber si un altre servidor ha pres el relleu",
        "ca-ES-valencia":
          "consulta a Waitron Cloud per a saber si un altre servidor ha pres el relleu",
        "eu-ES": "Waitron Cloudi galdetzea ea beste Waitron zerbitzari batek lekukoa hartu duen",
        "gl-ES": "a consulta a Waitron Cloud para saber se outro servidor tomou o relevo",
      },
      housekeeping: {
        en: "the daily tidy-up",
        es: "la limpieza diaria",
        "ca-ES": "neteja diària",
        "eu-ES": "eguneroko garbiketa",
        "gl-ES": "a limpeza diaria",
      },
      "cloud.error_reports": {
        en: "sending automatic error reports",
        es: "el envío de informes automáticos de errores",
        "ca-ES": "enviament automàtic d’informes d’errors",
        "eu-ES": "errore-txosten automatikoak bidaltzea",
        "gl-ES": "o envío automático de informes de erros",
      },
      "cloud.problem_reports": {
        en: "sending problem reports",
        es: "el envío de informes de problemas",
        "ca-ES": "enviament d’informes de problemes",
        "eu-ES": "arazoen txostenak bidaltzea",
        "gl-ES": "o envío de informes de problemas",
      },
      "cloud.suggestions": {
        en: "translation suggestions from Waitron Cloud",
        es: "las sugerencias de traducción de Waitron Cloud",
        "ca-ES": "suggeriments de traducció de Waitron Cloud",
        "eu-ES": "Waitron Clouden itzulpen-iradokizunak",
        "gl-ES": "as suxestións de tradución de Waitron Cloud",
      },
      "demo.printer": {
        en: "the practice printer",
        es: "la impresora de prácticas",
        "ca-ES": "impressora de pràctiques",
        "eu-ES": "praktiketako inprimagailua",
        "gl-ES": "a impresora de prácticas",
      },
      "fiscal.reconciliation": {
        en: "checking what the tax agency holds",
        es: "la comprobación de lo que tiene la Agencia Tributaria",
        "ca-ES": "comprovació dels registres que té l’Agència Tributària",
        "eu-ES": "Zerga Agentziak zer datu dituen egiaztatzea",
        "gl-ES": "a comprobación dos rexistros da Axencia Tributaria",
      },
      "tax_office.month_zip": {
        en: "preparing invoice downloads",
        es: "la preparación de descargas de facturas",
        "ca-ES": "preparació de les descàrregues de factures",
        "eu-ES": "fakturen deskargak prestatzea",
        "gl-ES": "a preparación de descargas de facturas",
      },
      "customer.search": {
        en: "preparing the search for customers",
        es: "la preparación de la búsqueda de clientes",
        "ca-ES": "preparació de la cerca de clients",
        "ca-ES-valencia": "preparació de la busca de clients",
        "eu-ES": "bezeroen bilaketa prestatzea",
        "gl-ES": "a preparación da busca de clientes",
      },
    },
    otherwise: {
      en: "one of its background tasks",
      es: "una de sus tareas de fondo",
      "ca-ES": "nom no disponible",
      "eu-ES": "atzeko planoko zeregin bat",
      "gl-ES": "unha das tarefas que se executan en segundo plano",
    },
  },
  card_provider: {
    words: {
      stripe: {
        en: "Stripe",
        es: "Stripe",
        "eu-ES": "Stripe",
        "gl-ES": "Stripe",
      },
      sumup: { en: "SumUp", es: "SumUp", "eu-ES": "SumUp", "gl-ES": "SumUp" },
    },
    otherwise: {
      en: "Card provider",
      es: "Proveedor de pagos",
      "eu-ES": "Txartel-hornitzailea",
      "gl-ES": "Provedor de pagamentos",
      "ca-ES": "Proveïdor de pagaments",
    },
  },
  // What an office printer holding a job needs, by the hold code an alert's `hold` param carries
  // (`a4HoldCodes`, `@waitron/db`). The server shows these alerts with `report.view`, which a
  // supervisor holds without `hardware.manage`, so each asks only for something done at the printer.
  printer_hold: {
    words: {
      paper_out: {
        en: "It is out of paper: load paper.",
        es: "No tiene papel: carga papel.",
        "ca-ES": "S’ha acabat el paper. Posa-n’hi.",
        "eu-ES": "Papera agortu da. Jarri papera.",
        "gl-ES": "Quedou sen papel. Carga papel.",
      },
      paper_jam: {
        en: "Paper is jammed in it: clear the jam.",
        es: "Tiene un atasco de papel: retira el papel atascado.",
        "ca-ES": "S’hi ha encallat paper. Retira’l.",
        "eu-ES": "Papera trabatu da. Kendu trabatutako papera.",
        "gl-ES": "Ten papel atrancado. Retira ese papel.",
      },
      cover_open: {
        en: "A cover or door is open: close it.",
        es: "Tiene una tapa o una puerta abierta: ciérrala.",
        "ca-ES": "Hi ha una tapa o una porta oberta. Tanca-la.",
        "eu-ES": "Estalki edo ate bat irekita dago. Itxi.",
        "gl-ES": "Ten unha tapa ou unha porta aberta. Péchaa.",
      },
      tray_missing: {
        en: "A paper tray is missing: put it back.",
        es: "Le falta una bandeja de papel: vuelve a colocarla.",
        "ca-ES": "Falta una safata de paper. Torna-la a posar.",
        "eu-ES": "Paper-erretilu bat falta da. Jarri berriro.",
        "gl-ES": "Falta unha bandexa de papel. Volve colocala.",
      },
      ink_or_toner_out: {
        en: "It is out of ink or toner: replace the cartridge.",
        es: "Se ha quedado sin tinta o sin tóner: cambia el cartucho.",
        "ca-ES": "S’ha acabat la tinta o el tòner. Canvia el cartutx.",
        "eu-ES": "Tinta edo tonerra agortu da. Aldatu kartutxoa.",
        "gl-ES": "Quedou sen tinta ou tóner. Cambia o cartucho.",
      },
      output_full: {
        en: "Its output tray is full or missing: empty it or put it back.",
        es: "Su bandeja de salida está llena o no está puesta: vacíala o vuelve a colocarla.",
        "ca-ES": "La safata de sortida és plena o no hi és. Buida-la o torna-la a posar.",
        "ca-ES-valencia": "La safata d’eixida està plena o no hi és. Buida-la o torna-la a posar.",
        "eu-ES": "Irteerako erretilua beteta dago edo falta da. Hustu edo jarri berriro.",
        "gl-ES": "A bandexa de saída está chea ou falta. Baléiraa ou volve colocala.",
      },
      paused: {
        en: "It is paused: resume it on the printer itself.",
        es: "Está en pausa: reanúdala en la propia impresora.",
        "ca-ES": "Està en pausa. Reprèn la impressió a la mateixa impressora.",
        "ca-ES-valencia": "Està en pausa. Reprén la impressió en la mateixa impressora.",
        "eu-ES": "Pausatuta dago. Berrekin inprimagailuan bertan.",
        "gl-ES": "Está en pausa. Retómaa na propia impresora.",
      },
      stopped: {
        en: "It has stopped: check the printer for what it needs.",
        es: "Se ha detenido: revisa qué necesita la impresora.",
        "ca-ES": "S’ha aturat. Mira què indica la impressora.",
        "ca-ES-valencia": "S’ha parat. Mira què indica la impressora.",
        "eu-ES": "Geldituta dago. Begiratu inprimagailuan zer behar duen.",
        "gl-ES": "Detívose. Comproba que precisa na propia impresora.",
      },
    },
    otherwise: {
      en: "It is waiting for something: check the printer for what it needs.",
      es: "Está esperando algo: revisa qué necesita la impresora.",
      "ca-ES": "Està en espera. Mira què indica la impressora.",
      "eu-ES": "Zain dago. Begiratu inprimagailuan zer behar duen.",
      "gl-ES": "Está en espera. Comproba que precisa na propia impresora.",
    },
  },
  backup_destination: {
    words: {
      primary: {
        en: "to the folder on this box",
        es: "en la carpeta de este servidor",
        "eu-ES": "zerbitzari honetako karpetara",
        "gl-ES": "no cartafol neste servidor",
        "ca-ES": "a la carpeta d’aquest servidor",
        "ca-ES-valencia": "a la carpeta d’este servidor",
      },
      bucket: {
        en: "to off-box storage",
        es: "en el almacenamiento fuera del servidor",
        "eu-ES": "zerbitzaritik kanpoko biltegira",
        "gl-ES": "no almacenamento fóra do servidor",
        "ca-ES": "a l’emmagatzematge fora del servidor",
      },
      cloud: {
        en: "to Waitron Cloud",
        es: "en Waitron Cloud",
        "eu-ES": "Waitron Cloudera",
        "gl-ES": "en Waitron Cloud",
        "ca-ES": "a Waitron Cloud",
      },
    },
    otherwise: {
      en: "to another destination",
      es: "en otro destino",
      "eu-ES": "beste helmuga batera",
      "gl-ES": "noutro destino",
      "ca-ES": "a una altra destinació",
    },
  },
  backup_stop: {
    words: {
      "recovery.state_incomplete": {
        en: "Files that every backup must include are missing from this box.",
        es: "Faltan en este servidor archivos que toda copia debe incluir.",
        "eu-ES":
          "Segurtasun-kopia guztietan sartu beharreko fitxategiak falta dira zerbitzari honetan.",
        "gl-ES": "Faltan neste servidor ficheiros que toda copia debe incluír.",
        "ca-ES": "Falten fitxers del servidor que tota còpia ha d’incloure.",
        "ca-ES-valencia": "Falten fitxers del servidor que tota còpia ha d’incloure.",
      },
    },
    otherwise: {
      en: "Backups will restart automatically at the next scheduled time.",
      es: "Las copias se reanudarán automáticamente a la próxima hora programada.",
      "eu-ES": "Segurtasun-kopiak automatikoki berrabiaraziko dira programatutako hurrengo orduan.",
      "gl-ES": "As copias retomaranse automaticamente á seguinte hora programada.",
      "ca-ES": "Les còpies es reprendran automàticament a la pròxima hora programada.",
      "ca-ES-valencia": "Les còpies es reprendran automàticament a la pròxima hora programada.",
    },
  },
  sealed_state: {
    words: {
      "storage.disk_full": {
        en: `${KEY_RETRY.en} The box's disk is full.`,
        es: `${KEY_RETRY.es} El disco del servidor está lleno.`,
        "eu-ES": `${KEY_RETRY["eu-ES"]} Waitron zerbitzariaren diskoa beteta dago.`,
        "gl-ES": `${KEY_RETRY["gl-ES"]} O disco do servidor está cheo.`,
        "ca-ES": `${KEY_RETRY["ca-ES"]} El disc del servidor és ple.`,
        "ca-ES-valencia": `${KEY_RETRY["ca-ES-valencia"]} El disc del servidor està ple.`,
      },
      "recovery.state_incomplete": {
        en: `${KEY_RETRY.en} Some of the box's own files that the copy must include are missing. This is a fault in Waitron or this box's disk, or a program other than Waitron removed them.`,
        es: `${KEY_RETRY.es} Faltan algunos archivos propios del servidor que la copia debe incluir. Es un fallo de Waitron o del disco de este servidor, o un programa que no es Waitron los ha quitado.`,
        "eu-ES": `${KEY_RETRY["eu-ES"]} Kopian sartu beharreko Waitron zerbitzariaren fitxategi batzuk falta dira. Akatsa Waitronen edo zerbitzariaren diskoan dago, edo beste programa batek ezabatu ditu.`,
        "gl-ES": `${KEY_RETRY["gl-ES"]} Faltan ficheiros do servidor que deben incluírse na copia. É un fallo de Waitron ou do disco deste servidor, ou ben os eliminou outro programa.`,
        "ca-ES": `${KEY_RETRY["ca-ES"]} Falten fitxers del servidor que la còpia ha d’incloure. És una fallada de Waitron o del disc d’aquest servidor, o bé els ha eliminat un altre programa.`,
        "ca-ES-valencia": `${KEY_RETRY["ca-ES-valencia"]} Falten fitxers del servidor que la còpia ha d’incloure. És una fallada de Waitron o del disc d’este servidor, o bé els ha eliminat un altre programa.`,
      },
    },
    otherwise: KEY_RETRY,
  },
  // Why the box's time service is not keeping its clock right, by the `reason` param of
  // `clock.sync_off`. `unreachable` names no install step: the person reading it has no terminal.
  clock_sync_off: {
    words: {
      off: {
        en: "The box's time service is switched off, so nothing keeps its clock right.",
        es: "El servicio de hora del servidor está desactivado, así que nada mantiene su reloj en hora.",
        "eu-ES":
          "Waitron zerbitzariaren ordu-zerbitzua desaktibatuta dago eta ezerk ez du erlojua orduan mantentzen.",
        "gl-ES": "O servizo de hora do servidor está desactivado. Nada mantén o reloxo en hora.",
        "ca-ES": "El servei d’hora del servidor està desactivat. Res no manté el rellotge en hora.",
        "ca-ES-valencia":
          "El servici d’hora del servidor està desactivat. Res no manté el rellotge en hora.",
      },
      stopped: {
        en: "The box's time service is on but not running, so nothing keeps its clock right.",
        es: "El servicio de hora del servidor está activado pero no funciona, así que nada mantiene su reloj en hora.",
        "eu-ES":
          "Waitron zerbitzariaren ordu-zerbitzua aktibatuta dago, baina ez dabil eta ezerk ez du erlojua orduan mantentzen.",
        "gl-ES":
          "O servizo de hora do servidor está activado, pero non funciona. Nada mantén o reloxo en hora.",
        "ca-ES":
          "El servei d’hora del servidor està activat però no funciona. Res no manté el rellotge en hora.",
        "ca-ES-valencia":
          "El servici d’hora del servidor està activat però no funciona. Res no manté el rellotge en hora.",
      },
      unsynchronised: {
        en: "The box's time service has not reached a time server, so its clock may drift.",
        es: "El servicio de hora del servidor no ha contactado con ningún servidor de hora, así que su reloj puede desviarse.",
        "eu-ES":
          "Waitron zerbitzariaren ordu-zerbitzua ez da ordu-zerbitzari batekin konektatu eta baliteke erlojua aurreratzea edo atzeratzea.",
        "gl-ES":
          "O servizo de hora non contactou con ningún servidor de hora. O reloxo pode desaxustarse.",
        "ca-ES":
          "El servei d’hora no ha contactat amb cap servidor d’hora. El rellotge es pot desajustar.",
        "ca-ES-valencia":
          "El servici d’hora no ha contactat amb cap servidor d’hora. El rellotge es pot desajustar.",
      },
      unreachable: {
        en: "This box cannot see or control its time service: the part of the box that does that is not answering. If the box can reach the internet, its time service may still keep the clock right by itself.",
        es: "Este servidor no puede ver ni controlar su servicio de hora: la parte del servidor que lo hace no responde. Si el servidor tiene conexión a internet, puede que su servicio de hora aún mantenga el reloj en hora por sí solo.",
        "eu-ES":
          "Waitron zerbitzari honek ezin du ordu-zerbitzua ikusi edo kontrolatu, horretaz arduratzen den osagaiak ez duelako erantzuten. Interneteko konexioa badu, baliteke ordu-zerbitzuak erlojua bere kabuz orduan mantentzea.",
        "gl-ES":
          "Este servidor non pode consultar nin controlar o servizo de hora porque o compoñente que o fai non responde. Se ten conexión a internet, é posible que o servizo aínda manteña o reloxo en hora por si só.",
        "ca-ES":
          "Aquest servidor no pot consultar ni controlar el servei d’hora perquè el component que ho fa no respon. Si té connexió a internet, és possible que el servei encara mantingui el rellotge en hora tot sol.",
        "ca-ES-valencia":
          "Este servidor no pot consultar ni controlar el servici d’hora perquè el component que ho fa no respon. Si té connexió a internet, és possible que el servici encara mantinga el rellotge en hora tot sol.",
      },
    },
    otherwise: {
      en: "The box's clock is not being kept right.",
      es: "El reloj del servidor no se mantiene en hora.",
      "eu-ES": "Waitron zerbitzariaren erlojua ez da orduan mantentzen ari.",
      "gl-ES": "O reloxo do servidor non se mantén en hora.",
      "ca-ES": "El rellotge del servidor no es manté en hora.",
    },
  },
  upgrade_waiting: {
    words: {
      backup: {
        en: "An up-to-date backup outside this box could not be confirmed.",
        es: "No se ha podido confirmar que haya una copia de seguridad al día fuera de este servidor.",
        "ca-ES":
          "No s’ha pogut confirmar que hi hagi una còpia de seguretat al dia fora d’aquest servidor.",
        "ca-ES-valencia":
          "No s’ha pogut confirmar que hi haja una còpia de seguretat al dia fora d’este servidor.",
        "eu-ES":
          "Ezin izan da baieztatu Waitron zerbitzari honetatik kanpo segurtasun-kopia eguneratu bat dagoenik.",
        "gl-ES":
          "Non se puido confirmar que haxa unha copia de seguridade actualizada fóra deste servidor.",
      },
      busy: {
        en: "A bill, payment or refund was unfinished or had just finished.",
        es: "Una cuenta, un pago o una devolución estaba sin terminar o acababa de terminar.",
        "eu-ES": "Kontu, ordainketa edo itzulketa bat amaitu gabe zegoen edo amaitu berri zen.",
        "gl-ES":
          "Unha conta, un pagamento ou unha devolución estaba sen rematar ou acababa de rematar.",
        "ca-ES": "Un compte, un pagament o una devolució estava pendent o s’acabava de completar.",
      },
      off: {
        en: "Automatic installation was off or had no hours.",
        es: "La instalación automática estaba desactivada o no tenía horario.",
        "eu-ES": "Instalazio automatikoa desaktibatuta zegoen edo ez zuen ordutegirik.",
        "gl-ES": "A instalación automática estaba desactivada ou non tiña horario.",
        "ca-ES": "La instal·lació automàtica estava desactivada o no tenia horari.",
      },
      space: {
        en: "There was not enough free space on the disk.",
        es: "No había suficiente espacio libre en el disco.",
        "eu-ES": "Diskoan ez zegoen behar adina leku libre.",
        "gl-ES": "Non había suficiente espazo libre no disco.",
        "ca-ES": "No hi havia prou espai lliure al disc.",
      },
      checks: {
        en: "The new version did not pass its checks.",
        es: "La versión nueva no ha superado sus comprobaciones.",
        "eu-ES": "Bertsio berriak ez ditu egiaztapenak gainditu.",
        "gl-ES": "A versión nova non superou as comprobacións.",
        "ca-ES": "La versió nova no ha superat les comprovacions.",
      },
      cloud: {
        en: "The box could not check with Waitron Cloud whether it could be installed.",
        es: "El servidor no ha podido comprobar con Waitron Cloud si se podía instalar.",
        "eu-ES":
          "Waitron zerbitzariak ezin izan du Waitron Clouden egiaztatu instala ote zitekeen.",
        "gl-ES": "O servidor non puido comprobar con Waitron Cloud se se podía instalar.",
        "ca-ES": "El servidor no ha pogut comprovar amb Waitron Cloud si es podia instal·lar.",
      },
      spare: {
        en: "The spare box was not ready for the new version.",
        es: "El servidor de reserva no estaba listo para la versión nueva.",
        "eu-ES": "Ordezko Waitron zerbitzaria ez zegoen bertsio berrirako prest.",
        "gl-ES": "O servidor de reserva non estaba listo para a versión nova.",
        "ca-ES": "El servidor de reserva no estava a punt per a la versió nova.",
      },
    },
    otherwise: {
      en: "It could not be installed.",
      es: "No se ha podido instalar.",
      "eu-ES": "Ezin izan da instalatu.",
      "gl-ES": "Non se puido instalar.",
      "ca-ES": "No s’ha pogut instal·lar.",
    },
  },
  clock_unconfirmed: {
    words: {
      clock_jumped: {
        en: "The box's clock jumped and it cannot check the time over the internet, so it is not taking payments. It is waiting for tills or handhelds to connect and agree with its time ({agreed} of 2 so far), and confirms by itself once two do or once its time service reaches a time server over the internet.",
        es: "El reloj del servidor ha saltado y no puede comprobar la hora por internet, así que no acepta cobros. Está esperando a que se conecten cajas o terminales y coincidan con su hora ({agreed} de 2 por ahora), y la confirma por sí solo en cuanto lo hacen dos o en cuanto su servicio de hora contacta con un servidor de hora por internet.",
        "eu-ES":
          "Waitron zerbitzariaren erlojuak jauzi egin du eta ezin du ordua Internet bidez egiaztatu. Ez du ordainketarik onartzen. Terminalak edo eskuko gailuak konektatu eta haien ordua berearekin bat etorri zain dago (oraingoz {agreed}/2). Bi bat datozenean edo ordu-zerbitzua Interneteko ordu-zerbitzari batera konektatzen denean, bere kabuz berretsiko du ordua.",
        "gl-ES":
          "O reloxo do servidor cambiou de golpe e non se pode comprobar a hora por internet. Os cobramentos están en pausa. O servidor agarda a que se conecten dispositivos que coincidan coa súa hora ({agreed} de 2 polo de agora). Confirmará a hora por si só en canto coincidan dous ou en canto o seu servizo de hora contacte cun servidor de hora por internet.",
        "ca-ES":
          "El rellotge del servidor ha canviat de cop i el servidor no pot comprovar l’hora per internet. Per això, no accepta cobraments. El servidor espera que es connectin caixes o dispositius de mà i que coincideixin amb la seva hora ({agreed} de 2 fins ara). La confirmarà tot sol quan hi coincideixin dos dispositius o quan el servei d’hora contacti amb un servidor d’hora per internet.",
        "ca-ES-valencia":
          "El rellotge del servidor ha canviat de colp i el servidor no pot comprovar l’hora per internet. Per això, no accepta cobraments. El servidor espera que es connecten caixes o dispositius de mà i que coincidisquen amb la seua hora ({agreed} de 2 fins ara). La confirmarà tot sol quan hi coincidisquen dos dispositius o quan el servici d’hora contacte amb un servidor d’hora per internet.",
      },
      future_date_refused: {
        en: "The tax agency refused a sale dated {refusedOn:date} because that date was in the future when it was sent, so the box has stopped taking payments until its time is checked.",
        es: "Hacienda rechazó una venta con fecha {refusedOn:date} porque esa fecha era futura cuando se envió, así que el servidor ha dejado de aceptar cobros hasta que se compruebe su hora.",
        "eu-ES":
          "Zerga Agentziak salmenta bat baztertu du, bidali zenean etorkizuneko data zuelako ({refusedOn:date}). Waitron zerbitzariak ez du ordainketarik onartuko ordua egiaztatu arte.",
        "gl-ES":
          "A Axencia Tributaria rexeitou unha venda con data do {refusedOn:date} porque esa data aínda non chegara no momento do envío. Os cobramentos están en pausa ata que se comprobe a hora do servidor.",
        "ca-ES":
          "L’Agència Tributària ha rebutjat una venda amb data de {refusedOn:date} perquè era una data futura quan es va enviar. El servidor ha deixat d’acceptar cobraments fins que se’n comprovi l’hora.",
        "ca-ES-valencia":
          "L’Agència Tributària ha rebutjat una venda amb data de {refusedOn:date} perquè era una data futura quan es va enviar. El servidor ha deixat d’acceptar cobraments fins que se’n comprove l’hora.",
      },
      identity_change: {
        en: "This version of Waitron has a new software producer, so the box opens a new fiscal installation, with new invoice numbers, as soon as its time is confirmed. Until then it is not taking payments. It confirms by itself once its time service reaches a time server over the internet; tills and handhelds agreeing with its time are not enough for this.",
        es: "Esta versión de Waitron tiene un productor del software nuevo, así que el servidor abre una nueva instalación fiscal, con una numeración de facturas nueva, en cuanto se confirme su hora. Hasta entonces no acepta cobros. La confirma por sí solo en cuanto su servicio de hora contacta con un servidor de hora por internet; para esto no basta con que las cajas o terminales coincidan con su hora.",
        "eu-ES":
          "Waitronen bertsio honek beste software-ekoizle bat du. Ordua berretsi bezain laster, Waitron zerbitzariak zerga-instalazio berria irekiko du fakturen zenbaketa berriarekin. Ordura arte ez du ordainketarik onartuko. Ordu-zerbitzua Interneteko ordu-zerbitzari batera konektatzean bere kabuz berretsiko du ordua. Ez da nahikoa terminalen eta eskuko gailuen ordua bat etortzea.",
        "gl-ES":
          "Cambiou o produtor do programa nesta versión de Waitron. O servidor abrirá unha nova instalación fiscal cunha numeración de facturas nova en canto se confirme a súa hora. Os cobramentos están en pausa mentres tanto. O servidor confirmará a hora por si só en canto o seu servizo de hora contacte cun servidor de hora por internet. Que coincidan as horas dos dispositivos non abonda.",
        "ca-ES":
          "El productor del programari d’aquesta versió de Waitron ha canviat. Quan es confirmi l’hora, el servidor obrirà una instal·lació fiscal nova amb una numeració nova per a les factures. Fins aleshores no accepta cobraments. Confirmarà l’hora tot sol quan el servei d’hora contacti amb un servidor d’hora per internet. Que l’hora coincideixi amb la de les caixes i els dispositius de mà no és suficient.",
        "ca-ES-valencia":
          "El productor del programari d’esta versió de Waitron ha canviat. Quan es confirme l’hora, el servidor obrirà una instal·lació fiscal nova amb una numeració nova per a les factures. Fins aleshores no accepta cobraments. Confirmarà l’hora tot sol quan el servici d’hora contacte amb un servidor d’hora per internet. Que l’hora coincidisca amb la de les caixes i els dispositius de mà no és suficient.",
      },
    },
    otherwise: {
      en: "The box has not confirmed its time since it started, so it is not taking payments. It is waiting for tills or handhelds to connect and agree with its time ({agreed} of 2 so far), and confirms by itself once two do or once its time service reaches a time server over the internet.",
      es: "El servidor no ha confirmado su hora desde que arrancó, así que no acepta cobros. Está esperando a que se conecten cajas o terminales y coincidan con su hora ({agreed} de 2 por ahora), y la confirma por sí solo en cuanto lo hacen dos o en cuanto su servicio de hora contacta con un servidor de hora por internet.",
      "eu-ES":
        "Waitron zerbitzariak ez du ordua berretsi abiatu denetik eta ez du ordainketarik onartzen. Terminalak edo eskuko gailuak konektatu eta haien ordua berearekin bat etorri zain dago (oraingoz {agreed}/2). Bi bat datozenean edo ordu-zerbitzua Interneteko ordu-zerbitzari batera konektatzen denean, bere kabuz berretsiko du ordua.",
      "gl-ES":
        "O servidor aínda non confirmou a súa hora desde que arrancou. Os cobramentos están en pausa. O servidor agarda a que se conecten dispositivos que coincidan coa súa hora ({agreed} de 2 polo de agora). Confirmará a hora por si só en canto coincidan dous ou en canto o seu servizo de hora contacte cun servidor de hora por internet.",
      "ca-ES":
        "El servidor encara no ha confirmat l’hora des que s’ha engegat. Per això, no accepta cobraments. El servidor espera que es connectin caixes o dispositius de mà i que coincideixin amb la seva hora ({agreed} de 2 fins ara). La confirmarà tot sol quan hi coincideixin dos dispositius o quan el servei d’hora contacti amb un servidor d’hora per internet.",
      "ca-ES-valencia":
        "El servidor encara no ha confirmat l’hora des que ha arrancat. Per això, no accepta cobraments. El servidor espera que es connecten caixes o dispositius de mà i que coincidisquen amb la seua hora ({agreed} de 2 fins ara). La confirmarà tot sol quan hi coincidisquen dos dispositius o quan el servici d’hora contacte amb un servidor d’hora per internet.",
    },
  },
  clock_unconfirmed_host_silent: {
    words: {
      clock_jumped: HOST_SILENT_AFTER_START,
      future_date_refused: HOST_SILENT_AFTER_START,
      identity_change: HOST_SILENT_AFTER_START,
    },
    otherwise: {
      en: "It cannot see its internet time, because the part of the box that reads it is not answering, so it waits like this at every start, and its clock cannot be corrected from Waitron until that part answers.",
      es: "No puede ver su hora de internet porque la parte del servidor que la lee no responde, así que espera así en cada arranque, y su reloj no se puede corregir desde Waitron hasta que esa parte responda.",
      "eu-ES":
        "Interneteko ordua irakurtzen duen osagaiak ez du erantzuten. Waitron zerbitzariak ezin du ordu hori ikusi eta abiatzen den bakoitzean horrela geratzen da zain. Osagaiak erantzun arte ezin da erlojua Waitronetik doitu.",
      "gl-ES":
        "O servidor non pode consultar a hora de internet porque o compoñente que a le non responde. Por iso agarda así cada vez que arranca. Waitron non pode poñer en hora o reloxo ata que ese compoñente responda.",
      "ca-ES":
        "El servidor no pot consultar l’hora d’internet perquè el component que la llegeix no respon. Per això, el servidor espera així cada cop que s’engega. Waitron no pot ajustar el rellotge fins que aquest component respongui.",
      "ca-ES-valencia":
        "El servidor no pot consultar l’hora d’internet perquè el component que la llig no respon. Per això, el servidor espera així cada vegada que arranca. Waitron no pot ajustar el rellotge fins que este component responga.",
    },
  },
  filing_service: {
    words: {
      production: {
        en: "production",
        es: "producción",
        "eu-ES": "produkzioa",
        "gl-ES": "produción",
        "ca-ES": "producció",
      },
      preproduction: {
        en: "preproduction",
        es: "preproducción",
        "eu-ES": "aurreprodukzioa",
        "gl-ES": "preprodución",
        "ca-ES": "preproducció",
      },
    },
    otherwise: { en: "—", es: "—", "eu-ES": "—", "gl-ES": "—", "ca-ES": "—" },
  },
  // `clock.corrected`'s direction; the reloj (masculine) is what moved, in Spanish.
  clock_step_direction: {
    words: {
      forward: {
        en: "moved forward",
        es: "adelantado",
        "eu-ES": "aurrera",
        "gl-ES": "adiantado",
        "ca-ES": "avançat",
      },
      back: {
        en: "moved back",
        es: "atrasado",
        "eu-ES": "atzera",
        "gl-ES": "atrasado",
        "ca-ES": "endarrerit",
        "ca-ES-valencia": "retardat",
      },
    },
    otherwise: {
      en: "moved",
      es: "cambiado",
      "eu-ES": "noranzko ezezaguna",
      "gl-ES": "axustado",
      "ca-ES": "ajustat",
    },
  },
};

export const OVERPAID_RECEIPTS = {
  en: "Their receipts were issued when the day closed.",
  es: "Sus tickets se emitieron al cerrar el día.",
  "ca-ES": "Els tiquets es van emetre en tancar la jornada.",
  "ca-ES-valencia": "Els tiquets es van emetre en tancar la jornada.",
  "eu-ES": "Eguna ixtean jaulki ziren haien tiketak.",
  "gl-ES": "Os tíckets emitíronse ao pechar a xornada.",
  one: {
    param: "count",
    en: "Its receipt was issued when the day closed.",
    es: "Su ticket se emitió al cerrar el día.",
    "ca-ES": "El tiquet es va emetre en tancar la jornada.",
    "ca-ES-valencia": "El tiquet es va emetre en tancar la jornada.",
    "eu-ES": "Eguna ixtean jaulki zen haren tiketa.",
    "gl-ES": "O tícket emitiuse ao pechar a xornada.",
  },
};

export const SETTLE_OVERPAID = {
  en: "Settle them in Bills on a till.",
  es: "Resuélvelas en Cuentas en una caja.",
  "ca-ES": "Resol-los a «Comptes» en una caixa.",
  "ca-ES-valencia": "Resol-los a «Comptes» en una caixa.",
  "eu-ES": "Kitatu terminal bateko «Kontuak» atalean.",
  "gl-ES": "Resólveas en «Contas» nun punto de venda.",
  one: {
    param: "count",
    en: "Settle it in Bills on a till.",
    es: "Resuélvela en Cuentas en una caja.",
    "ca-ES": "Resol-lo a «Comptes» en una caixa.",
    "ca-ES-valencia": "Resol-lo a «Comptes» en una caixa.",
    "eu-ES": "Kitatu terminal bateko «Kontuak» atalean.",
    "gl-ES": "Resólvea en «Contas» nun punto de venda.",
  },
};

export const INCLUDED_TIP = {
  en: "That includes a {tip:money} tip.",
  es: "Incluye {tip:money} de propina.",
  "ca-ES": "Inclou {tip:money} de propina.",
  "ca-ES-valencia": "Inclou {tip:money} de propina.",
  "eu-ES": "{tip:money} eskupekoa barne.",
  "gl-ES": "Inclúe {tip:money} de propina.",
};

export const PAYMENT_STARTED = {
  en: "The old box started a payment of {amount:money}. It is not known whether it went through.",
  es: "El servidor anterior inició un cobro de {amount:money}. No se sabe si se completó.",
  "ca-ES":
    "El servidor anterior va iniciar un cobrament de {amount:money}. No se sap si es va completar.",
  "ca-ES-valencia":
    "El servidor anterior va iniciar un cobrament de {amount:money}. No se sap si es va completar.",
  "eu-ES":
    "Aurreko Waitron zerbitzariak {amount:money} kobratzeko eskaera hasi zuen. Ez dakigu kobratu den.",
  "gl-ES":
    "O servidor anterior iniciou un cobramento de {amount:money}. Non se sabe se se completou.",
};

export const REFUND_STARTED = {
  en: "The old box started a refund of {amount:money}. It is not known whether it went through.",
  es: "El servidor anterior inició una devolución de {amount:money}. No se sabe si se completó.",
  "ca-ES":
    "El servidor anterior va iniciar una devolució de {amount:money}. No se sap si es va completar.",
  "ca-ES-valencia":
    "El servidor anterior va iniciar una devolució de {amount:money}. No se sap si es va completar.",
  "eu-ES":
    "Aurreko Waitron zerbitzariak {amount:money} itzultzeko eskaera hasi zuen. Ez dakigu itzuli den.",
  "gl-ES":
    "O servidor anterior iniciou unha devolución de {amount:money}. Non se sabe se se completou.",
};

export const TOOK = {
  en: "The old box took {taken:money}.",
  es: "El servidor anterior cobró {taken:money}.",
  "ca-ES": "El servidor anterior va cobrar {taken:money}.",
  "ca-ES-valencia": "El servidor anterior va cobrar {taken:money}.",
  "eu-ES": "Aurreko Waitron zerbitzariak {taken:money} kobratu zituen.",
  "gl-ES": "O servidor anterior cobrou {taken:money}.",
};

export const COUNTED_REFUND = {
  en: "{provider:card_provider} refunded {amount:money} that {countedBy} had counted as not refunded, on order {orderNumber}.",
  es: "{provider:card_provider} hizo una devolución de {amount:money} del pedido {orderNumber} que {countedBy} había dado por no hecha.",
  "ca-ES":
    "{provider:card_provider} ha fet una devolució de {amount:money} de la comanda {orderNumber} que {countedBy} havia donat per no feta.",
  "ca-ES-valencia":
    "{provider:card_provider} ha fet una devolució de {amount:money} de la comanda {orderNumber} que {countedBy} havia donat per no feta.",
  "gl-ES":
    "{provider:card_provider} fixo unha devolución de {amount:money} do pedido {orderNumber} que {countedBy} dera por non feita.",
  "eu-ES":
    "{provider:card_provider} zerbitzuak {orderNumber}. eskaeraren {amount:money} itzuli ditu. Itzulketa hori egin gabetzat emana zegoen ({countedBy}).",
  variants: {
    receipt: {
      mode: "replace",
      en: "{provider:card_provider} refunded {amount:money} that {countedBy} had counted as not refunded, on receipt {invoice}.",
      es: "{provider:card_provider} hizo una devolución de {amount:money} del ticket {invoice} que {countedBy} había dado por no hecha.",
      "ca-ES":
        "{provider:card_provider} ha fet una devolució de {amount:money} del tiquet {invoice} que {countedBy} havia donat per no feta.",
      "ca-ES-valencia":
        "{provider:card_provider} ha fet una devolució de {amount:money} del tiquet {invoice} que {countedBy} havia donat per no feta.",
      "gl-ES":
        "{provider:card_provider} fixo unha devolución de {amount:money} do tícket {invoice} que {countedBy} dera por non feita.",
      "eu-ES":
        "{provider:card_provider} zerbitzuak {invoice} tiketaren {amount:money} itzuli ditu. Itzulketa hori egin gabetzat emana zegoen ({countedBy}).",
    },
    fullInvoice: {
      mode: "replace",
      en: "{provider:card_provider} refunded {amount:money} that {countedBy} had counted as not refunded, on invoice {invoice}.",
      es: "{provider:card_provider} hizo una devolución de {amount:money} de la factura {invoice} que {countedBy} había dado por no hecha.",
      "ca-ES":
        "{provider:card_provider} ha fet una devolució de {amount:money} de la factura {invoice} que {countedBy} havia donat per no feta.",
      "ca-ES-valencia":
        "{provider:card_provider} ha fet una devolució de {amount:money} de la factura {invoice} que {countedBy} havia donat per no feta.",
      "gl-ES":
        "{provider:card_provider} fixo unha devolución de {amount:money} da factura {invoice} que {countedBy} dera por non feita.",
      "eu-ES":
        "{provider:card_provider} zerbitzuak {invoice} fakturaren {amount:money} itzuli ditu. Itzulketa hori egin gabetzat emana zegoen ({countedBy}).",
    },
  },
} as const;

export const REFUND_TWICE = {
  en: "{amount:money} has gone back twice on this bill.",
  es: "En esta cuenta se han devuelto {amount:money} dos veces.",
  "ca-ES": "En aquest compte s’han retornat {amount:money} dues vegades.",
  "ca-ES-valencia": "En este compte s’han retornat {amount:money} dos vegades.",
  "gl-ES": "Nesta conta devolvéronse {amount:money} dúas veces.",
  "eu-ES": "Kontu honetan {amount:money} bi aldiz itzuli dira.",
};

export const REFUND_TIP = {
  en: "{amount:money} had already been kept as a tip.",
  es: "Ya se habían dejado {amount:money} de propina.",
  "ca-ES": "Ja s’havien conservat {amount:money} com a propina.",
  "ca-ES-valencia": "Ja s’havien conservat {amount:money} com a propina.",
  "gl-ES": "Xa se deixaran {amount:money} de propina.",
  "eu-ES": "{amount:money} eskupeko gisa utzita zeuden jada.",
};

export const REFUND_PROVIDER_TIME = {
  en: "{provider:card_provider}’s time: {at:minute}.",
  es: "Hora de {provider:card_provider}: {at:minute}.",
  "ca-ES": "Hora de {provider:card_provider}: {at:minute}.",
  "ca-ES-valencia": "Hora de {provider:card_provider}: {at:minute}.",
  "eu-ES": "{provider:card_provider} zerbitzuaren ordua: {at:minute}.",
  "gl-ES": "Hora de {provider:card_provider}: {at:minute}.",
};

export const REFUNDED = {
  en: "The old box refunded {finished:money}.",
  es: "El servidor anterior devolvió {finished:money}.",
  "ca-ES": "El servidor anterior va retornar {finished:money}.",
  "ca-ES-valencia": "El servidor anterior va retornar {finished:money}.",
  "eu-ES": "Aurreko Waitron zerbitzariak {finished:money} itzuli zituen.",
  "gl-ES": "O servidor anterior devolveu {finished:money}.",
};

export const MISSING = {
  en: "Money not recorded on this box",
  es: "Dinero que no consta en este servidor",
  "ca-ES": "Diners que no consten en aquest servidor",
  "ca-ES-valencia": "Diners que no consten en este servidor",
  "eu-ES": "Waitron zerbitzari honetan erregistratu gabeko dirua",
  "gl-ES": "Diñeiro que non consta neste servidor",
};
export const MORE_MONEY = {
  en: "and more",
  es: "y más",
  "ca-ES": "i més",
  "ca-ES-valencia": "i més",
  "eu-ES": "eta gehiago",
  "gl-ES": "e máis",
};

export const RECEIPT_ISSUED = {
  en: "Receipt {invoice} already issued.",
  es: "Ticket {invoice} ya emitido.",
  "ca-ES": "Tiquet {invoice} ja emès.",
  "ca-ES-valencia": "Tiquet {invoice} ja emés.",
  "eu-ES": "{invoice} tiketa dagoeneko jaulki da.",
  "gl-ES": "Tícket {invoice} xa emitido.",
};
