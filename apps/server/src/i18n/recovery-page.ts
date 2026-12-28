import type { WaitingUiLocale } from "./waiting-page.js";
import type { ErrorCode } from "@waitron/shared";
import type { VenueHolderKind } from "@waitron/db";

export type OperatorWords = Readonly<
  Record<
    WaitingUiLocale,
    {
      /** What is wrong, in the operator's terms. */
      title: string;
      /** The detail shown above the available controls. */
      action: string;
    }
  >
>;

const HOLDER_NAMES: Readonly<Record<VenueHolderKind, Readonly<Record<"en-GB" | "es-ES", string>>>> =
  {
    server: { "en-GB": "the main Waitron program", "es-ES": "el programa principal de Waitron" },
    restore: {
      "en-GB": "a restore from a backup",
      "es-ES": "una restauración desde una copia de seguridad",
    },
    rejoin: {
      "en-GB": "a rejoin of this box to its venue",
      "es-ES": "la reincorporación de este servidor a su local",
    },
    provisioning: {
      "en-GB": "the Waitron setup command",
      "es-ES": "el comando de configuración de Waitron",
    },
    script: { "en-GB": "another Waitron program", "es-ES": "otro programa de Waitron" },
  };

const holderEu: Record<VenueHolderKind, string> = {
  server: "Waitronen programa nagusia",
  restore: "segurtasun-kopia bat leheneratzeko prozesua",
  rejoin: "Waitron zerbitzariak lokalarekin berriz bat egiteko prozesua",
  provisioning: "Waitron konfiguratzeko komandoa",
  script: "Waitronen beste programa bat",
};

const holderGl: Record<VenueHolderKind, string> = {
  server: "o programa principal de Waitron",
  restore: "unha restauración desde unha copia de seguridade",
  rejoin: "a reincorporación do servidor ao local",
  provisioning: "a orde de configuración de Waitron",
  script: "outro programa de Waitron",
};
const holderCa: Record<VenueHolderKind, string> = {
  server: "el programa principal de Waitron",
  restore: "una restauració des d’una còpia de seguretat",
  rejoin: "la reincorporació del servidor al local",
  provisioning: "l’ordre de configuració de Waitron",
  script: "un altre programa de Waitron",
};

export { RECOVERY_PAGE_WORDS, FREE_SPACE, type RecoveryDetail } from "./recovery-page-details.js";

/**
 * "Two minutes" is the holder's watchdog bound (`WATCHDOG_KILL_MS`,
 * `packages/store/src/venue-liveness.ts`).
 */
export function holderStalledText(kind: VenueHolderKind | undefined): OperatorWords {
  const name = HOLDER_NAMES[kind ?? "script"];
  return {
    ...regional(
      `Prozesu hau Waitron zerbitzariaren datu-basea erabiltzen ari da eta badirudi ez duela erantzuten: ${holderEu[kind ?? "script"]}.`,
      "Bere programetako batek erantzuteari uzten dionean, Waitronek bi minutuan itxi ohi du. Waitron zerbitzaria itzaltzean, datu-basea erabiltzen ari den edozein programa ixten da.",
      "A base de datos do servidor está ocupada por " +
        holderGl[kind ?? "script"] +
        ", que semella que deixou de responder.",
      "Cando un programa propio de Waitron deixa de responder, Waitron adoita pechalo en dous minutos. Ao apagar o servidor péchase calquera programa que ocupe a base de datos.",
      `La base de dades del servidor està ocupada per ${holderCa[kind ?? "script"]}, que sembla que ha deixat de respondre.`,
      "Waitron normalment tanca en dos minuts un programa propi que deixa de respondre. Quan s’apaga el servidor es tanca qualsevol programa que ocupa la base de dades.",
    ),
    "en-GB": {
      title: `The box's database is held by ${name["en-GB"]}, which appears to have stopped responding.`,
      action:
        "When one of Waitron's own programs stops responding, Waitron normally ends it within two minutes. Turning off the box ends any program holding the database.",
    },
    "es-ES": {
      title: `La base de datos de este servidor está ocupada por ${name["es-ES"]}, que parece haber dejado de responder.`,
      action:
        "Waitron normalmente cierra en dos minutos un programa propio que deja de responder. Al apagar el servidor se cierra cualquier programa que tenga ocupada la base de datos.",
    },
  };
}

/**
 * Recorded before the server starts, so a boot that hangs still leaves the page something true to
 * say. Not an `AppError` code: nothing throws it.
 *
 * It lives in the module whose computed key below reads it, not in `node-entry.ts` which writes
 * it: exported from there it closes an import cycle, and in the esbuild bundle the key then
 * evaluates to `undefined`.
 */
export const BOOT_INCOMPLETE = "server.boot_incomplete";

/** Like `BOOT_INCOMPLETE`: nothing throws it, and it lives here for the same reason. */
export const HOLDER_STALLED = "provisioning.database_holder_stalled";

type RecoveryCode =
  | "reset.space"
  | "reset.archive_failed"
  | ErrorCode
  | typeof BOOT_INCOMPLETE
  | typeof HOLDER_STALLED;

function regional(
  euTitle: string,
  euAction: string,
  glTitle: string,
  glAction: string,
  title: string,
  action: string,
  changes?: Partial<OperatorWords["ca-ES"]>,
) {
  const ca = { title, action };
  return {
    "eu-ES": { title: euTitle, action: euAction },
    "gl-ES": { title: glTitle, action: glAction },
    "ca-ES": ca,
    "ca-ES-valencia": { ...ca, ...changes },
  };
}

const MALFORMED_PRODUCER_EN =
  "This copy of Waitron was built with its producer's details incomplete or in the wrong form, so it cannot be used.";
const MALFORMED_PRODUCER_ES =
  "Esta copia de Waitron se creó con los datos de quien la produce incompletos o mal escritos, así que no puede usarse.";
const SALES_NOT_STARTED_EN = "This box did not start selling.";
const SALES_NOT_STARTED_ES = "Este servidor no ha empezado a vender.";

function resetWords(short: boolean): OperatorWords {
  return {
    "en-GB": {
      title: "This box has not been reset.",
      action: short
        ? "There is not enough free space on the disk to save the information it has to keep."
        : "The information it has to keep could not be saved.",
    },
    "es-ES": {
      title: "Este servidor no se ha restablecido.",
      action: short
        ? "No hay espacio suficiente en el disco para guardar la información que debe conservar."
        : "No se ha podido guardar la información que debe conservar.",
    },
    "ca-ES": {
      title: "El servidor no s’ha restablert.",
      action: short
        ? "No hi ha prou espai al disc per desar la informació que ha de conservar."
        : "No s’ha pogut desar la informació que ha de conservar.",
    },
    "ca-ES-valencia": {
      title: "El servidor no s’ha restablit.",
      action: short
        ? "No hi ha prou espai al disc per a guardar la informació que ha de conservar."
        : "No s’ha pogut guardar la informació que ha de conservar.",
    },
    "gl-ES": {
      title: "O servidor non se restableceu.",
      action: short
        ? "Non hai espazo abondo no disco para gardar a información que debe conservar."
        : "Non se puido gardar a información que debe conservar.",
    },
    "eu-ES": {
      title: "Waitron zerbitzari hau ez da berrezarri.",
      action: short
        ? "Diskoan ez dago behar adina leku libre mantendu behar duen informazioa gordetzeko."
        : "Ezin izan da gorde mantendu behar duen informazioa.",
    },
  };
}

// A venue’s fiscal records cannot be recreated. Never suggest wiping them (owner, 2026-09-10).
export const OPERATOR_WORDS: Readonly<Partial<Record<RecoveryCode, OperatorWords>>> = {
  "reset.space": resetWords(true),
  "reset.archive_failed": resetWords(false),
  "provisioning.database_ahead": {
    ...regional(
      "Waitron zerbitzari honen datu-basea instalatutako bertsioaz bestelako batekin konfiguratu zen.",
      "Waitron berriz instalatzen baduzu, Waitron zerbitzaria hutsetik hasiko da eta bertan dagoen guztia galduko da, salmentak barne, gero segurtasun-kopia bat leheneratu ezean.",
      "Unha versión de Waitron distinta da instalada configurou a base de datos deste servidor.",
      "Se reinstalas Waitron, o servidor comeza de cero e pérdese todo, incluídas as vendas, salvo que despois restaures unha copia de seguridade.",
      "Una versió de Waitron diferent de la instal·lada va configurar la base de dades del servidor.",
      "Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, incloses les vendes, llevat que després es restauri una còpia de seguretat.",
      {
        action:
          "Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, incloses les vendes, llevat que després es restaure una còpia de seguretat.",
      },
    ),
    "en-GB": {
      title:
        "This box's database was set up by a different version of Waitron than the one installed.",
      action:
        "If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
    },
    "es-ES": {
      title:
        "La base de datos de este servidor la configuró una versión de Waitron distinta de la instalada.",
      action:
        "Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
    },
  },
  "provisioning.schema_mismatch": {
    ...regional(
      "Waitron zerbitzariaren datu-basea ez dator bat instalatutako softwarearekin.",
      "Waitron berriz instalatzen baduzu, Waitron zerbitzaria hutsetik hasiko da eta bertan dagoen guztia galduko da, salmentak barne, gero segurtasun-kopia bat leheneratu ezean.",
      "A base de datos do servidor non corresponde ao software instalado.",
      "Se reinstalas Waitron, o servidor comeza de cero e pérdese todo, incluídas as vendas, salvo que despois restaures unha copia de seguridade.",
      "La base de dades del servidor no correspon al programari instal·lat.",
      "Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, incloses les vendes, llevat que després es restauri una còpia de seguretat.",
      {
        action:
          "Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, incloses les vendes, llevat que després es restaure una còpia de seguretat.",
      },
    ),
    "en-GB": {
      title: "The box's database does not match the installed software.",
      action:
        "If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
    },
    "es-ES": {
      title: "La base de datos del servidor no coincide con el software instalado.",
      action:
        "Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
    },
  },
  "provisioning.database_unreachable": {
    // The engine could not open the file (`boot-failure.ts`, SQLITE_CANTOPEN).
    ...regional(
      "Waitronek ezin izan du Waitron zerbitzariaren datu-basea ireki.",
      "Waitronek ezin izan du Waitron zerbitzari honen diskoko datu-basearen fitxategia ireki.",
      "Waitron non puido abrir a base de datos do servidor.",
      "Waitron non puido abrir o ficheiro da base de datos no disco deste servidor.",
      "Waitron no ha pogut obrir la base de dades del servidor.",
      "Waitron no ha pogut obrir el fitxer de la base de dades al disc del servidor.",
    ),
    "en-GB": {
      title: "Waitron could not open the box's database.",
      action: "Waitron could not open the database file on this box’s disk.",
    },
    "es-ES": {
      title: "Waitron no ha podido abrir la base de datos del servidor.",
      action:
        "Waitron no ha podido abrir el archivo de la base de datos en el disco de este servidor.",
    },
  },
  "restore.manifest_invalid": {
    ...regional(
      "Waitronek ezin izan du kopia honen manifestua irakurri.",
      "Kopiaren manifestua ez da baliozkoa edo formatua ez da bateragarria.",
      "Waitron non puido ler o manifesto desta copia de seguridade.",
      "O manifesto da copia de seguridade non é válido ou usa un formato que esta versión non pode ler.",
      "Waitron no ha pogut llegir el manifest de la còpia de seguretat.",
      "El manifest no és vàlid o té un format que la versió instal·lada no pot llegir.",
    ),
    "en-GB": {
      title: "Waitron could not read this backup's manifest.",
      action: "The backup’s manifest is invalid or uses a format this version cannot read.",
    },
    "es-ES": {
      title: "Waitron no ha podido leer el manifiesto de esta copia.",
      action: "El manifiesto de la copia no es válido o usa un formato incompatible.",
    },
  },
  "restore.archive_resource_limit": {
    ...regional(
      "Waitron zerbitzariak ezin izan du kopia hau leheneratzeko behar adina leku erreserbatu.",
      "Ez du nahikoa leku libre, edo ezin izan du leku librea neurtu.",
      "O servidor non puido reservar espazo abondo para restaurar esta copia de seguridade.",
      "Non ten espazo libre suficiente, ou non puido medir o espazo libre.",
      "El servidor no ha pogut preparar prou espai per restaurar la còpia de seguretat.",
      "No té prou espai lliure, o no ha pogut mesurar l'espai lliure.",
      {
        title: "El servidor no ha pogut preparar prou espai per a restaurar la còpia de seguretat.",
      },
    ),
    "en-GB": {
      title: "The box could not make enough space to restore this backup.",
      action: "It does not have enough free space, or could not measure its free space.",
    },
    "es-ES": {
      title: "El servidor no ha podido reservar suficiente espacio para restaurar esta copia.",
      action: "No tiene espacio libre suficiente, o no ha podido medir el espacio libre.",
    },
  },
  "storage.disk_full": {
    ...regional(
      "Waitron zerbitzariaren diskoa beteta dago eta Waitronek ezin du ezer gorde.",
      "Waitron zerbitzariak behar ez dituen fitxategiak kendu ditu, baina diskoak beteta jarraitzen du. Zure salmentak eta lokalaren datu-basea bere horretan daude. Waitronek ezin du bere kabuz leku gehiago egin. Diskoaren gainerakoan lokalaren datuak, zerbitzarian gordetako segurtasun-kopiak eta Waitronenak ez diren fitxategiak daude. Waitron berriz instalatzen baduzu, zerbitzaria hutsetik hasiko da eta bertan dagoen guztia galduko da, salmentak barne, gero segurtasun-kopia bat leheneratu ezean.",
      "O disco do servidor está cheo e Waitron non pode gardar nada.",
      "O servidor borrou os ficheiros que xa non necesita e o disco segue cheo. As vendas e a base de datos do local seguen intactas. Waitron non pode liberar máis espazo por si só. O resto do disco contén os datos do local, as copias de seguridade gardadas neste servidor e ficheiros alleos a Waitron. Se reinstalas Waitron, o servidor comeza de cero e pérdese todo, incluídas as vendas, salvo que despois restaures unha copia de seguridade.",
      "El disc del servidor és ple i Waitron no pot desar res.",
      "El servidor ha tret els fitxers que ja no necessita i el disc continua ple. No ha tocat les vendes ni la base de dades del local. Waitron no pot alliberar més espai per si sol. La resta del disc conté dades del local, còpies de seguretat locals i fitxers aliens a Waitron. Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, incloses les vendes, llevat que després es restauri una còpia de seguretat.",
      {
        title: "El disc del servidor és ple i Waitron no pot guardar res.",
        action:
          "El servidor ha tret els fitxers que ja no necessita i el disc continua ple. No ha tocat les vendes ni la base de dades del local. Waitron no pot alliberar més espai per si sol. La resta del disc conté dades del local, còpies de seguretat locals i fitxers aliens a Waitron. Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, incloses les vendes, llevat que després es restaure una còpia de seguretat.",
      },
    ),
    "en-GB": {
      title: "The box's disk is full, so Waitron cannot save anything.",
      action:
        "The box has deleted the files it no longer needs, and the disk is still full. Your sales and the venue's database are not touched. Waitron cannot free more space by itself: the rest of the disk holds the venue's data, the backups kept on this box and files that are not Waitron's. If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
    },
    "es-ES": {
      title: "El disco del servidor está lleno, así que Waitron no puede guardar nada.",
      action:
        "El servidor ha quitado los archivos que ya no necesita, y el disco sigue lleno. Tus ventas y la base de datos del local no se tocan. Waitron no puede liberar más espacio por sí solo: el resto del disco guarda los datos del local, las copias de seguridad que se guardan en este servidor y archivos que no son de Waitron. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
    },
  },
  "migrations.incomplete": {
    // Deliberately no restore: a restore runs the migrations itself, so it can raise this code.
    ...regional(
      "Waitron zerbitzariaren datu-basearen zati bat baino ez da eguneratu.",
      "Waitronen akatsa da. Baliteke segurtasun-kopia bat leheneratzeak ezertarako ez balio izatea, eguneratze bera egiten baita eta puntu berean geldi baitaiteke.",
      "A base de datos do servidor só se actualizou en parte.",
      "É un fallo de Waitron. Restaurar unha copia de seguridade pode non servir de axuda porque a restauración executa a mesma actualización e pode deterse no mesmo punto.",
      "La base de dades del servidor només s’ha actualitzat en part.",
      "És un error de Waitron. Pot ser que restaurar una còpia de seguretat no resolgui el problema perquè es repeteix la mateixa actualització i pot fallar al mateix punt.",
      {
        action:
          "És un error de Waitron. Pot ser que restaurar una còpia de seguretat no resolga el problema perquè es repetix la mateixa actualització i pot fallar al mateix punt.",
      },
    ),
    "en-GB": {
      title: "The box's database was only partly updated.",
      action:
        "This is a fault in Waitron. Restoring a backup may not help: a restore runs the same update, and it can stop in the same place.",
    },
    "es-ES": {
      title: "La base de datos del servidor solo se actualizó en parte.",
      action:
        "Es un fallo de Waitron. Restaurar una copia de seguridad puede no servir: una restauración ejecuta la misma actualización, y puede detenerse en el mismo punto.",
    },
  },
  "setup.environment_move_unfinished": {
    ...regional(
      "«Hasi berriro» ez da amaitu.",
      "Baliteke fitxategi batzuk dagoeneko bereizita egotea. Abiarazten den bakoitzean, Waitron zerbitzaria erregistratutako lekualdaketa amaitzen saiatzen da hasierako konfigurazioaren aurretik.",
      "«Comeza de novo» aínda non rematou.",
      "Pode que xa se apartasen algúns ficheiros. Cada vez que se inicia, o servidor tenta rematar o traslado rexistrado antes da configuración inicial.",
      "«Torna a començar» no ha acabat.",
      "Potser ja hi ha fitxers apartats. Cada cop que s’inicia, el servidor intenta acabar el trasllat registrat abans de la configuració inicial.",
    ),
    "en-GB": {
      title: "Start again has not finished.",
      action:
        "Some files may already be set aside. Each time this box starts, it tries to finish the recorded move before first setup.",
    },
    "es-ES": {
      title: "Empezar de nuevo no ha terminado.",
      action:
        "Puede que algunos archivos ya estén apartados. Cada vez que este servidor arranca, intenta terminar el traslado registrado antes de la configuración inicial.",
    },
  },
  "go_live.swap_unfinished": {
    ...regional(
      "«Prestaketa» eta «Zerbitzuan» moduen arteko aldaketa ez da amaitu.",
      "Waitron zerbitzari hau ez da saltzen hasi.",
      "O cambio entre Preparación e En servizo non rematou.",
      "Este servidor non comezou a vender.",
      "El canvi entre Preparació i En servei no ha acabat.",
      "El servidor no ha començat a vendre.",
    ),
    "en-GB": {
      title: "The change between Preparation and Live did not finish.",
      action: SALES_NOT_STARTED_EN,
    },
    "es-ES": {
      title: "El cambio entre Preparación y En vivo no ha terminado.",
      action: SALES_NOT_STARTED_ES,
    },
  },
  "deployment.environment_mismatch": {
    ...regional(
      "Waitron zerbitzari hau eta bere datu-basea ez dira sistema berekoak. Bata benetako salmentetarako konfiguratuta dago eta bestea probetarako.",
      "Waitron zerbitzari hau ez da saltzen hasi.",
      "O servidor e a súa base de datos pertencen a sistemas distintos. Un está configurado para vendas reais e o outro para probas.",
      "Este servidor non comezou a vender.",
      "El servidor i la base de dades pertanyen a sistemes diferents. Un està configurat per a vendes reals i l’altre per a proves.",
      "El servidor no ha començat a vendre.",
    ),
    "en-GB": {
      title:
        "This box and its database do not belong to the same system: one is set up for real sales, the other for testing.",
      action: SALES_NOT_STARTED_EN,
    },
    "es-ES": {
      title:
        "Este servidor y su base de datos no pertenecen al mismo sistema: uno está configurado para ventas reales y el otro para pruebas.",
      action: SALES_NOT_STARTED_ES,
    },
  },
  "sif.producer_unset": {
    ...regional(
      "Waitronen kopia hau ekoizlearen izenik, IFZrik eta helbiderik gabe sortu zen. Ezin da benetako salmentetarako erabili.",
      "Waitron zerbitzari hau ez da saltzen hasi.",
      "Esta copia de Waitron creouse sen o nome, o número de identificación fiscal e o enderezo do produtor, polo que non se pode usar para vendas reais.",
      "Este servidor non comezou a vender.",
      "La còpia de Waitron instal·lada es va crear sense el nom, el NIF i l’adreça del productor i no es pot fer servir per a vendes reals.",
      "El servidor no ha començat a vendre.",
    ),
    "en-GB": {
      title:
        "This copy of Waitron was built without the name, tax number and address of its producer, so it cannot be used for real sales.",
      action: SALES_NOT_STARTED_EN,
    },
    "es-ES": {
      title:
        "Esta copia de Waitron se creó sin el nombre, el NIF y la dirección de quien la produce, así que no puede usarse para ventas reales.",
      action: SALES_NOT_STARTED_ES,
    },
  },
  "software_producer.invalid": {
    ...regional(
      "Waitronen kopia hau ekoizlearen datuak osatu gabe edo formatu okerrean zituela sortu zen eta ezin da erabili.",
      "Waitron zerbitzari hau ez da saltzen hasi.",
      "Esta copia de Waitron creouse cos datos do produtor incompletos ou cun formato incorrecto e non se pode usar.",
      "Este servidor non comezou a vender.",
      "La còpia de Waitron instal·lada es va crear amb dades del productor incompletes o en un format incorrecte i no es pot fer servir.",
      "El servidor no ha començat a vendre.",
    ),
    "en-GB": { title: MALFORMED_PRODUCER_EN, action: SALES_NOT_STARTED_EN },
    "es-ES": { title: MALFORMED_PRODUCER_ES, action: SALES_NOT_STARTED_ES },
  },
  "sif.producer_invalid": {
    ...regional(
      "Waitronen kopia hau ekoizlearen datuak osatu gabe edo formatu okerrean zituela sortu zen eta ezin da erabili.",
      "Waitron zerbitzari hau ez da saltzen hasi.",
      "Esta copia de Waitron creouse cos datos do produtor incompletos ou cun formato incorrecto e non se pode usar.",
      "Este servidor non comezou a vender.",
      "La còpia de Waitron instal·lada es va crear amb dades del productor incompletes o en un format incorrecte i no es pot fer servir.",
      "El servidor no ha començat a vendre.",
    ),
    "en-GB": { title: MALFORMED_PRODUCER_EN, action: SALES_NOT_STARTED_EN },
    "es-ES": { title: MALFORMED_PRODUCER_ES, action: SALES_NOT_STARTED_ES },
  },
  "sif.producer_changed": {
    ...regional(
      "Waitron zerbitzari honetako softwarearen ekoizlea ez dator bat erregistratutako fakturetakoarekin. Ez da instalatu ekoizle berriaren instalazio fiskala irekitzen duen eguneratzea eta zerbitzariak ez du salmentarik egingo.",
      "Ekoizle berria duen bertsioak instalazio fiskal berria irekitzen du eguneratze gisa instalatzen denean.",
      "O produtor do software deste servidor é distinto do que figura nas facturas rexistradas. Non se instalou a actualización que abre unha nova instalación fiscal para el, polo que o servidor non venderá.",
      "Unha versión cun produtor novo abre a súa nova instalación fiscal cando se instala como actualización.",
      "El productor del programari del servidor és diferent del que consta a les factures registrades i no s’ha aplicat l’actualització que obre una nova instal·lació fiscal. El servidor no vendrà.",
      "Quan s’instal·la com a actualització, una versió amb un productor nou obre una nova instal·lació fiscal.",
    ),
    "en-GB": {
      title:
        "This box has been given a different software producer from the one its invoices were recorded under, without the upgrade that opens a new fiscal installation for it, so the box will not sell.",
      action:
        "A version with a new producer opens its new fiscal installation when it is installed as an upgrade.",
    },
    "es-ES": {
      title:
        "Este servidor tiene un productor del software distinto del de sus facturas registradas, sin la actualización que le abre una nueva instalación fiscal, así que el servidor no venderá.",
      action:
        "Una versión con un productor nuevo abre su nueva instalación fiscal cuando se instala como actualización.",
    },
  },
  "node.membership_missing": {
    ...regional(
      "Waitron zerbitzari honek zerbitzarien zerrenda galdu du",
      "Zerrenda falta izateak Waitronen edo Waitron zerbitzari honen biltegiratze-sisteman akats bat dagoela adierazten du. Zerrenda falta den bitartean, zerbitzariak ez du salmentarik izapidetuko eta ez dio erregistrorik bidaliko Zerga Agentziari.",
      "Este servidor perdeu a lista de servidores",
      "A falta da lista indica un fallo de Waitron ou do almacenamento deste servidor. Mentres falte, o servidor non vende nin envía rexistros á Axencia Tributaria.",
      "El servidor ha perdut la llista de servidors",
      "La pèrdua de la llista indica un error de Waitron o de l’emmagatzematge del servidor. Sense la llista, el servidor no ven ni envia registres a l’AEAT.",
    ),
    "en-GB": {
      title: "This box has lost its list of boxes",
      action:
        "The missing list points to a fault in Waitron or this box’s storage. This box stays out of sales and tax filing while the list is missing.",
    },
    "es-ES": {
      title: "Este servidor ha perdido su lista de servidores",
      action:
        "La falta de la lista indica un fallo en Waitron o en el almacenamiento de este servidor. Mientras falte, este servidor no tramita ventas ni envía registros a Hacienda.",
    },
  },
  "node.state_missing": {
    ...regional(
      "Waitron zerbitzari honek bere identitatearen erregistroa galdu du",
      "Waitron zerbitzari honek lokalaren datuak ditu, baina bere eginkizuna galdu du. Ezin du salmentarik egin, ezta Zerga Agentziari erregistrorik bidali ere.",
      "Este servidor perdeu o rexistro que o identifica",
      "O servidor conserva os datos do local pero perdeu a súa función. Non pode vender nin enviar rexistros á Axencia Tributaria.",
      "El servidor ha perdut el registre que l’identifica",
      "El servidor té les dades del local però ha perdut la funció assignada. No pot vendre ni enviar registres a l’AEAT.",
    ),
    "en-GB": {
      title: "This box has lost its record of which box it is",
      action:
        "This box has the venue's data but has lost its role. It cannot sell or send records to the tax agency.",
    },
    "es-ES": {
      title: "Este servidor ha perdido el registro de qué servidor es",
      action:
        "Este servidor tiene los datos del local, pero ha perdido su función. No puede vender ni enviar registros a Hacienda.",
    },
  },
  "node.emergency_copy_unactivated": {
    ...regional(
      "Waitron zerbitzari honek lokalaren larrialdiko kopia bat dauka eta ezin du abio honetan erabili",
      "Kopia oraindik ez da aktibatu edo abio honek ez du kopiaren berezko identitatea erabiltzen. Waitron zerbitzariak ez du salmentarik egiten eta ez dio ezer bidaltzen Zerga Agentziari. «Saiatu berriro normal abiarazten» aukerak zerbitzaria berrabiarazten du. Hemen geldituko da berriro, kopia aktibatu eta bere identitatearekin abiarazi arte.",
      "Este servidor contén unha copia de emerxencia do local que non pode usar neste inicio",
      "A copia aínda non se activou ou este inicio non usa a identidade propia da copia. O servidor non vende nin envía nada á Axencia Tributaria. «Volve tentar un arranque normal» volve iniciar o servidor, que se detén aquí ata que a copia se active e se inicie coa súa propia identidade.",
      "El servidor té una còpia d’emergència del local que no pot fer servir en iniciar-se",
      "La còpia encara no s’ha activat o l’inici no fa servir la identitat de la còpia. El servidor no ven ni envia res a l’AEAT. «Torna a provar l’inici normal» reinicia el servidor, però es torna a aturar aquí fins que s’activi la còpia i s’iniciï amb la seva identitat.",
      {
        action:
          "La còpia encara no s’ha activat o l’inici no fa servir la identitat de la còpia. El servidor no ven ni envia res a l’AEAT. «Torna a provar l’inici normal» reinicia el servidor, però es torna a parar ací fins que s’active la còpia i s’inicie amb la seua identitat.",
      },
    ),
    "en-GB": {
      title: "This box holds an emergency copy of the venue that this start cannot use",
      action:
        "The copy has not been activated yet, or this start does not use the copy's own identity. This box does not sell or send anything to the tax agency. “Retry a normal boot” starts this box once more, and stops here again until the copy is activated and started under its own identity.",
    },
    "es-ES": {
      title:
        "Este servidor guarda una copia de emergencia del local que este arranque no puede usar",
      action:
        "La copia aún no se ha activado, o este arranque no usa la identidad propia de la copia. Este servidor no vende ni envía nada a Hacienda. «Reintentar un arranque normal» vuelve a arrancar este servidor y se detiene aquí de nuevo hasta que la copia se active y arranque con su propia identidad.",
    },
  },
  "sif.allocation_invalid": {
    // Chosen by code alone. Three of a restore's clock refusals wait in `runEntry` instead. The
    // discard choice is drawn only when the restore holds administrator verifiers, over HTTPS
    // (`renderRestoreDiscard`).
    ...regional(
      "Waitron zerbitzariak ezin izan du fakturazioa konfiguratu.",
      "Waitron zerbitzariak ezin du abioa amaitu.",
      "O servidor non puido configurar a facturación.",
      "O servidor non pode rematar de iniciarse.",
      "El servidor no ha pogut configurar la facturació.",
      "El servidor no pot acabar d’iniciar-se.",
    ),
    "en-GB": {
      title: "The box could not set up invoicing.",
      action: "The box cannot finish starting.",
    },
    "es-ES": {
      title: "El servidor no pudo configurar la facturación.",
      action: "El servidor no puede terminar de arrancar.",
    },
  },
  "server.config_missing": {
    ...regional(
      "Waitron zerbitzariaren konfigurazioa osatu gabe dago.",
      "Waitron zerbitzari honetako Waitronen instalazioak akats bat du. Zerbitzariak behar duen ezarpen bat falta da.",
      "A configuración do servidor está incompleta.",
      "Hai un fallo na instalación de Waitron. Falta un axuste que o servidor necesita.",
      "La configuració del servidor és incompleta.",
      "Hi ha un error a la instal·lació de Waitron. Falta un paràmetre que necessita el servidor.",
    ),
    "en-GB": {
      title: "The box's configuration is incomplete.",
      action:
        "This is a fault in Waitron's installation on this box: a setting the box needs is missing.",
    },
    "es-ES": {
      title: "La configuración del servidor está incompleta.",
      action:
        "Es un fallo de la instalación de Waitron en este servidor: falta un ajuste que el servidor necesita.",
    },
  },
  "server.unreleased_build": {
    ...regional(
      "Waitron zerbitzari honek probako bertsio bat darabil.",
      "Probako bertsio batek ezin du produkzioan funtzionatu.",
      "Este servidor usa unha versión de proba.",
      "Unha versión de proba non pode funcionar en produción.",
      "El servidor fa servir una versió de prova.",
      "Una versió de prova no es pot executar en producció.",
    ),
    "en-GB": {
      title: "This box is running a test build.",
      action: "A test build cannot run in production.",
    },
    "es-ES": {
      title: "Este servidor ejecuta una versión de prueba.",
      action: "Una versión de prueba no puede funcionar en producción.",
    },
  },
  "server.config_invalid": {
    ...regional(
      "Waitron zerbitzariaren konfigurazioa ez da baliozkoa.",
      "Waitron zerbitzari honetako Waitronen instalazioak akats bat du. Zerbitzariak behar duen ezarpen bat ez da baliozkoa.",
      "A configuración do servidor non é válida.",
      "Hai un fallo na instalación de Waitron. Un axuste que o servidor necesita non é válido.",
      "La configuració del servidor no és vàlida.",
      "Hi ha un error a la instal·lació de Waitron. Un paràmetre que necessita el servidor no és vàlid.",
    ),
    "en-GB": {
      title: "The box's configuration is invalid.",
      action:
        "This is a fault in Waitron's installation on this box: a setting the box needs is not valid.",
    },
    "es-ES": {
      title: "La configuración del servidor no es válida.",
      action:
        "Es un fallo de la instalación de Waitron en este servidor: un ajuste que el servidor necesita no es válido.",
    },
  },
  [BOOT_INCOMPLETE]: {
    ...regional(
      "Waitronek ez du abioa amaitu.",
      "Eragiketak huts egin du, saiatu berriro.",
      "Waitron non rematou de iniciarse.",
      "Non se puido completar a solicitude. Téntao de novo.",
      "Waitron no ha acabat d’iniciar-se.",
      "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
    ),
    "en-GB": {
      title: "Waitron did not finish starting.",
      action: "Request unsuccessful, please try again.",
    },
    "es-ES": {
      title: "Waitron no terminó de arrancar.",
      action: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    },
  },
  // These four name no next step beyond the retry: Waitron's own steps should not produce them.
  "handover.accepted_copy_missing": {
    ...regional(
      "Waitron zerbitzari honek onartu zuen lokalaren kopia jada ez dago bere diskoan.",
      "Waitronen edo Waitron zerbitzari honen diskoaren akatsa da. Zerbitzari honek ezin du lekukoa hartu kopia hori gabe. Aurreko Waitron zerbitzariak erregistroak bidaltzeko ardura utzi du eta geldirik jarraitzen du.",
      "A copia do local que este servidor aceptou xa non está no disco.",
      "Hai un fallo en Waitron ou no disco deste servidor. Sen a copia, o servidor non pode tomar o relevo. O servidor anterior renunciou a enviar rexistros á Axencia Tributaria e segue detido.",
      "La còpia del local que el servidor va acceptar ja no és al disc.",
      "Hi ha un error de Waitron o del disc del servidor. El servidor no pot agafar el relleu sense la còpia. El servidor anterior ha renunciat a enviar registres a l’AEAT i continua fora de servei.",
    ),
    "en-GB": {
      title: "The copy of the venue this box accepted is no longer on its disk.",
      action:
        "This is a fault in Waitron or this box's disk. This box cannot take over without that copy. The old box has given up filing and stays stopped.",
    },
    "es-ES": {
      title: "La copia del local que este servidor aceptó ya no está en su disco.",
      action:
        "Es un fallo de Waitron o del disco de este servidor. Este servidor no puede hacerse cargo sin esa copia. El servidor antiguo ha cedido el envío de registros y sigue detenido.",
    },
  },
  "handover.copy_mismatch": {
    ...regional(
      "Waitron zerbitzari honek onartu zuen lokalaren kopia aldatu egin da diskoan.",
      "Waitronen edo Waitron zerbitzari honen diskoaren akatsa da. Zerbitzari honek ez du kopia bere lekuan jarri eta bere datu-basea ez da aldatu. Aurreko Waitron zerbitzariak erregistroak bidaltzeko ardura utzi du eta geldirik jarraitzen du.",
      "A copia do local que este servidor aceptou cambiou no disco.",
      "Hai un fallo en Waitron ou no disco deste servidor. O servidor non colocou a copia no seu sitio e a súa base de datos segue intacta. O servidor anterior renunciou a enviar rexistros á Axencia Tributaria e segue detido.",
      "La còpia del local que el servidor va acceptar ha canviat al disc.",
      "Hi ha un error de Waitron o del disc del servidor. El servidor no ha col·locat la còpia i la base de dades pròpia no ha canviat. El servidor anterior ha renunciat a enviar registres a l’AEAT i continua fora de servei.",
    ),
    "en-GB": {
      title: "The copy of the venue this box accepted has changed on its disk.",
      action:
        "This is a fault in Waitron or this box's disk. This box did not put it in place, and its own database is unchanged. The old box has given up filing and stays stopped.",
    },
    "es-ES": {
      title: "La copia del local que este servidor aceptó ha cambiado en su disco.",
      action:
        "Es un fallo de Waitron o del disco de este servidor. Este servidor no la ha puesto en su sitio, y su propia base de datos no ha cambiado. El servidor antiguo ha cedido el envío de registros y sigue detenido.",
    },
  },
  "handover.preparation_state_unusable": {
    ...regional(
      "Waitron zerbitzari honek ezin ditu aurreko Waitron zerbitzariaren aukerak gorde eta ez du lekukoa hartu.",
      "Waitronen edo Waitron zerbitzari honen diskoaren akatsa da. Moduluak prestatzeko fitxategia ezin da irakurri edo beteegia dago. Aukera horiek gabe, zerbitzari honek aurreko Waitron zerbitzariak erabilitako izen bat errepika lezake. Aurreko Waitron zerbitzariak erregistroak bidaltzeko ardura utzi du eta geldirik jarraitzen du.",
      "Este servidor non pode rexistrar as seleccións do servidor anterior, polo que non tomou o relevo.",
      "Hai un fallo en Waitron ou no disco deste servidor. O ficheiro de preparación de módulos non se pode ler ou está demasiado cheo. Sen esas seleccións, o servidor podería reutilizar un nome que xa usou o anterior. O servidor anterior renunciou a enviar rexistros á Axencia Tributaria e segue detido.",
      "El servidor no pot registrar les opcions del servidor anterior i no ha agafat el relleu.",
      "Hi ha un error de Waitron o del disc del servidor. El fitxer de preparació dels mòduls no es pot llegir o és massa ple. Sense les opcions, el servidor podria tornar a fer servir un nom que el servidor anterior ja havia utilitzat. El servidor anterior ha renunciat a enviar registres a l’AEAT i continua fora de servei.",
    ),
    "en-GB": {
      title: "This box cannot record the old box's selections, so it did not take over.",
      action:
        "This is a fault in Waitron or this box's disk: its module preparation file is unreadable or too full. Without those selections this box could reuse a name the old box already used. The old box has given up filing and stays stopped.",
    },
    "es-ES": {
      title:
        "Este servidor no puede guardar las selecciones del servidor antiguo, así que no se ha hecho cargo.",
      action:
        "Es un fallo de Waitron o del disco de este servidor: su archivo de preparación de módulos no se puede leer o está demasiado lleno. Sin esas selecciones, este servidor podría repetir un nombre que el servidor antiguo ya usó. El servidor antiguo ha cedido el envío de registros y sigue detenido.",
    },
  },
  "handover.placement_failed": {
    ...regional(
      "Waitron zerbitzari honek ezin izan du onartutako lokalaren kopia bere lekuan jarri.",
      "Waitronen edo Waitron zerbitzari honen diskoaren akatsa da. Kopia gorde da. Aurreko Waitron zerbitzariak erregistroak bidaltzeko ardura utzi du eta geldirik jarraitzen du.",
      "Este servidor non puido colocar no seu sitio a copia do local que aceptou.",
      "Hai un fallo en Waitron ou no disco deste servidor. Consérvase a copia. O servidor anterior renunciou a enviar rexistros á Axencia Tributaria e segue detido.",
      "El servidor no ha pogut col·locar la còpia del local que va acceptar.",
      "Hi ha un error de Waitron o del disc del servidor. Es conserva la còpia. El servidor anterior ha renunciat a enviar registres a l’AEAT i continua fora de servei.",
    ),
    "en-GB": {
      title: "This box could not put the copy of the venue it accepted in place.",
      action:
        "This is a fault in Waitron or this box's disk. The copy is kept. The old box has given up filing and stays stopped.",
    },
    "es-ES": {
      title: "Este servidor no pudo poner en su sitio la copia del local que aceptó.",
      action:
        "Es un fallo de Waitron o del disco de este servidor. La copia se conserva. El servidor antiguo ha cedido el envío de registros y sigue detenido.",
    },
  },
  "handover.placement_no_room": {
    ...regional(
      "Waitron zerbitzari honen diskoan ez dago lekurik onartutako lokalaren kopiarako.",
      "Lokalaren beste kopia oso baterako lekua behar da. Beheko xehetasunetan ageri da zenbat byte behar diren. Waitronek ezin du bere kabuz leku gehiago egin. Kopia gorde da. Aurreko Waitron zerbitzariak erregistroak bidaltzeko ardura utzi du eta geldirik jarraitzen du.",
      "Non hai espazo no disco deste servidor para a copia do local que aceptou.",
      "Cómpre espazo para outra copia completa do local. Os detalles de abaixo indican cantos bytes fan falta. Waitron non pode liberar máis espazo por si só. Consérvase a copia. O servidor anterior renunciou a enviar rexistros á Axencia Tributaria e segue detido.",
      "Al disc del servidor no hi ha espai per a la còpia del local que va acceptar.",
      "Cal espai per a una altra còpia completa del local. Els detalls indiquen quants bytes calen. Waitron no pot alliberar més espai per si sol. Es conserva la còpia. El servidor anterior ha renunciat a enviar registres a l’AEAT i continua fora de servei.",
    ),
    "en-GB": {
      title: "This box's disk has no room for the copy of the venue it accepted.",
      action:
        "It needs room for one more whole copy of the venue, and the details below say how many bytes. Waitron cannot free more space by itself. The copy is kept. The old box has given up filing and stays stopped.",
    },
    "es-ES": {
      title: "El disco de este servidor no tiene sitio para la copia del local que aceptó.",
      action:
        "Necesita sitio para otra copia entera del local, y los detalles de abajo indican cuántos bytes. Waitron no puede liberar más espacio por sí solo. La copia se conserva. El servidor antiguo ha cedido el envío de registros y sigue detenido.",
    },
  },
  "restore.flow_unreadable": {
    ...regional(
      "Ezin da amaitu gabeko leheneratze-eskaera irakurri.",
      "Waitron zerbitzariak ezin du leheneratze hau amaitu.",
      "Non se pode ler a solicitude de restauración pendente.",
      "O servidor non pode rematar esta restauración.",
      "No es pot llegir la sol·licitud de restauració pendent.",
      "El servidor no pot acabar la restauració.",
    ),
    "en-GB": {
      title: "The unfinished restore request cannot be read.",
      action: "The box cannot finish this restore.",
    },
    "es-ES": {
      title: "No se puede leer la solicitud de restauración sin terminar.",
      action: "El servidor no puede terminar esta restauración.",
    },
  },
  "restore.placement_failed": {
    ...regional(
      "Ezin izan da leheneratutako datu-basea bere lekuan jarri.",
      "Waitronen edo Waitron zerbitzari honen diskoaren akatsa da. Beheko «Zergatik huts egin duen azken abioak» atalean ageri da zein urratsek egin duen huts.",
      "A restauración non puido colocar a base de datos restaurada no seu sitio.",
      "Hai un fallo en Waitron ou no disco deste servidor. Os detalles de «Por que fallou o último inicio» describen o paso que fallou.",
      "No s’ha pogut col·locar la base de dades restaurada.",
      "Hi ha un error de Waitron o del disc del servidor. Els detalls de «Per què ha fallat l’últim inici» descriuen el pas que ha fallat.",
    ),
    "en-GB": {
      title: "A restore could not put the restored database in place.",
      action:
        "This is a fault in Waitron or this box's disk. The details under “Why the last start failed” below describe the failed step.",
    },
    "es-ES": {
      title: "Una restauración no pudo poner en su sitio la base de datos restaurada.",
      action:
        "Es un fallo de Waitron o del disco de este servidor. Los detalles de «Por qué falló el último arranque», más abajo, describen el paso que falló.",
    },
  },
  "restore.database_set_aside": {
    ...regional(
      "Amaitu gabeko leheneratze batek Waitron zerbitzari honen datu-basea bereizi du.",
      "Waitronen edo Waitron zerbitzari honen diskoaren akatsa da. Datu-basea lokalaren karpetaren barruko karpeta batean dago. Karpetaren izena beheko «Zergatik huts egin duen azken abioak» atalean eta zerbitzariaren irteeran ageri da. Zerbitzari hau ezin da abiarazi datu-basea bereizita dagoen bitartean.",
      "Unha restauración que non rematou apartou a base de datos deste servidor.",
      "Hai un fallo en Waitron ou no disco deste servidor. A base de datos está nun cartafol dentro do cartafol do local. O nome figura en «Por que fallou o último inicio» e na saída do servidor. O servidor non pode iniciarse coa base de datos apartada.",
      "Una restauració inacabada ha apartat la base de dades del servidor.",
      "Hi ha un error de Waitron o del disc del servidor. La base de dades és en una carpeta dins de la del local. El nom figura a «Per què ha fallat l’últim inici» i a la sortida del servidor. El servidor no es pot iniciar amb la base de dades apartada.",
    ),
    "en-GB": {
      title: "This box's database was moved aside by a restore that did not finish.",
      action:
        "This is a fault in Waitron or this box's disk. The database is in a folder inside the venue folder, named under “Why the last start failed” below and in the box's own output. This box cannot start with its database set aside.",
    },
    "es-ES": {
      title:
        "La base de datos de este servidor quedó apartada por una restauración que no terminó.",
      action:
        "Es un fallo de Waitron o del disco de este servidor. La base de datos está en una carpeta dentro de la carpeta del local, cuyo nombre aparece más abajo, en «Por qué falló el último arranque», y en la salida del propio servidor. Este servidor no puede arrancar con su base de datos apartada.",
    },
  },
  "append_only.triggers_changed": {
    ...regional(
      "Waitron zerbitzariaren erregistro iraunkorren babes bat kendu edo aldatu da.",
      "Waitronen edo Waitron zerbitzari honen diskoaren akatsa da, edo Waitronena ez den programa batek zerbitzariaren datu-basea aldatu du.",
      "Eliminouse ou modificouse unha protección dos rexistros permanentes do servidor.",
      "Hai un fallo en Waitron ou no disco deste servidor, ou un programa alleo a Waitron modificou a base de datos do servidor.",
      "S’ha eliminat o modificat una protecció dels registres permanents del servidor.",
      "Hi ha un error de Waitron o del disc del servidor, o un altre programa ha modificat la base de dades del servidor.",
    ),
    "en-GB": {
      title: "A safeguard on the box's permanent records was removed or changed.",
      action:
        "This is a fault in Waitron or this box's disk, or a program other than Waitron changed the box's database.",
    },
    "es-ES": {
      title: "Se ha quitado o cambiado una protección de los registros permanentes del servidor.",
      action:
        "Es un fallo de Waitron o del disco de este servidor, o un programa que no es Waitron ha cambiado la base de datos del servidor.",
    },
  },
  "restore.membership_invalid": {
    ...regional(
      "Gordetako Waitron zerbitzarien zerrenda hondatuta dago edo sinadura ez da baliozkoa.",
      "Berriro saiatuz gero, Waitron zerbitzariak zerrenda bera irakurriko du. Baliteke gorde ondoren zerrenda aldatu izana edo Waitronen edo zerbitzari honen diskoan akats bat egotea.",
      "A lista de servidores gardada está danada ou a sinatura non é válida.",
      "Ao tentalo de novo lese a mesma lista. Pode que cambiase despois de gardala ou que haxa un fallo en Waitron ou no disco deste servidor.",
      "La llista de servidors desada està malmesa o té una signatura no vàlida.",
      "Si es torna a provar, es llegeix la mateixa llista. Pot haver canviat després de desar-la o pot haver-hi un error de Waitron o del disc del servidor.",
      {
        title: "La llista de servidors guardada està malmesa o té una signatura no vàlida.",
        action:
          "Si es torna a provar, es llig la mateixa llista. Pot haver canviat després de guardar-la o pot haver-hi un error de Waitron o del disc del servidor.",
      },
    ),
    "en-GB": {
      title: "The saved list of boxes is damaged or has an invalid signature.",
      action:
        "Retrying reads the same list. It may have changed after it was saved, or there may be a fault in Waitron or this box's disk.",
    },
    "es-ES": {
      title: "La lista de servidores guardada está dañada o tiene una firma no válida.",
      action:
        "Si vuelves a intentarlo, el servidor leerá la misma lista. Puede que la lista haya cambiado después de guardarse o que haya un fallo en Waitron o en el disco de este servidor.",
    },
  },
  "migrations.apply_failed": {
    // "Undone" and "can start again": `packages/migrations/src/apply-failed.test.ts`. Only the
    // refused set is undone; a set that finished earlier in the same start stays applied.
    ...regional(
      "Ezin izan da Waitron zerbitzariaren datu-basea eguneratu instalatutako Waitron bertsiorako.",
      "Waitronen akatsa da. Huts egin duen urratsa desegin da. Akatsa zuzentzen duen Waitron bertsio bat instalatzen denean, Waitron zerbitzaria abiarazi ahal izango da. Baliteke segurtasun-kopia bat leheneratzeak ezertarako ez balio izatea, eguneratze bera egiten baita eta puntu berean huts egin baitezake.",
      "Non se puido actualizar a base de datos do servidor para a versión instalada de Waitron.",
      "É un fallo de Waitron. Desfíxose o paso que fallou, polo que o servidor poderá iniciarse cando se instale unha versión que o corrixa. Restaurar unha copia de seguridade pode non servir de axuda porque a restauración executa a mesma actualización e pode fallar no mesmo punto.",
      "No s’ha pogut actualitzar la base de dades del servidor per a la versió de Waitron instal·lada.",
      "És un error de Waitron. S’ha desfet el pas que ha fallat i el servidor es podrà iniciar quan s’instal·li una versió que el corregeixi. Restaurar una còpia de seguretat pot no resoldre el problema perquè es repeteix la mateixa actualització i pot fallar al mateix punt.",
      {
        action:
          "És un error de Waitron. S’ha desfet el pas que ha fallat i el servidor es podrà iniciar quan s’instal·le una versió que el corregisca. Restaurar una còpia de seguretat pot no resoldre el problema perquè es repetix la mateixa actualització i pot fallar al mateix punt.",
      },
    ),
    "en-GB": {
      title: "The box's database could not be updated for the installed version of Waitron.",
      action:
        "This is a fault in Waitron. The step that failed was undone, so the box can start once a version of Waitron that fixes it is installed. Restoring a backup may not help: a restore runs the same update, and it can fail in the same place.",
    },
    "es-ES": {
      title:
        "No se ha podido actualizar la base de datos del servidor para la versión de Waitron instalada.",
      action:
        "Es un fallo de Waitron. El paso que falló se deshizo, así que el servidor podrá arrancar cuando se instale una versión de Waitron que lo corrija. Restaurar una copia de seguridad puede no servir: una restauración ejecuta la misma actualización, y puede fallar en el mismo punto.",
    },
  },
  "migrations.set_missing": {
    ...regional(
      "Instalatutako softwarea osatu gabe dago.",
      "Waitron zerbitzari honetako Waitronen instalazioak akats bat du. Datu-basearen eguneratzeak falta dira.",
      "O software instalado está incompleto.",
      "Hai un fallo na instalación de Waitron. Faltan as actualizacións da base de datos.",
      "El programari instal·lat és incomplet.",
      "Hi ha un error a la instal·lació de Waitron. Falten les actualitzacions de la base de dades.",
    ),
    "en-GB": {
      title: "The installed software is incomplete.",
      action:
        "This is a fault in Waitron's installation on this box: its database updates are missing.",
    },
    "es-ES": {
      title: "El software instalado está incompleto.",
      action:
        "Es un fallo de la instalación de Waitron en este servidor: faltan las actualizaciones de la base de datos.",
    },
  },
  "setup.start_again_incomplete": {
    ...regional(
      "«Hasi berriro» ez da amaitu. Waitron zerbitzariak espero ez zituen fitxategiak aurkitu ditu edo ezin izan du fitxategi bat irakurri edo ezabatu.",
      "Waitron zerbitzariak ez ditu aldatu espero ez zituen fitxategiak, segurtasun-kopia batetik leheneratutako lokal batenak izan baitaitezke. Waitron berriz instalatzen baduzu, zerbitzaria hutsetik hasiko da eta bertan dagoen guztia galduko da.",
      "«Comeza de novo» non rematou. O servidor atopou ficheiros inesperados ou non puido ler ou borrar algún deles.",
      "O servidor non modificou os ficheiros inesperados porque poden corresponder a un local restaurado desde unha copia de seguridade. Se reinstalas Waitron, o servidor comeza de cero e pérdese todo.",
      "«Torna a començar» no ha acabat. El servidor ha trobat fitxers inesperats o no ha pogut llegir o eliminar un fitxer.",
      "El servidor no ha modificat els fitxers inesperats perquè podrien correspondre a un local restaurat des d’una còpia de seguretat. Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot.",
    ),
    "en-GB": {
      title:
        "Start again did not finish: the box found files it did not expect, or could not read or delete one.",
      action:
        "The box has not changed files it did not expect, because they may be a venue restored from a backup. If you reinstall Waitron, the box starts fresh, but everything on it is lost.",
    },
    "es-ES": {
      title:
        "«Empezar de nuevo» no terminó: el servidor encontró archivos que no esperaba, o no pudo leer o borrar uno.",
      action:
        "El servidor no ha cambiado los archivos que no esperaba, porque pueden ser un local recuperado desde una copia de seguridad. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que hay en él.",
    },
  },
  "setup.start_again_files_found": {
    ...regional(
      "«Hasi berriro» ez da amaitu eta Waitron zerbitzariak espero ez zituen fitxategiak aurkitu ditu.",
      "Aurreko «Hasi berriro» bat eten egin zen. Ordutik, «Hasi berriro» aukerak sortu ez dituen fitxategiak agertu dira Waitron zerbitzari honetan. Segurtasun-kopia batetik leheneratutako lokal batenak izan daitezke. Zerbitzariak ez ditu aldatu.",
      "«Comeza de novo» non rematou e o servidor atopou ficheiros inesperados.",
      "Interrompeuse un intento anterior de «Comeza de novo». Desde entón apareceron ficheiros que non creou «Comeza de novo». Poden corresponder a un local restaurado desde unha copia de seguridade. O servidor non os modificou.",
      "«Torna a començar» no ha acabat i el servidor ha trobat fitxers inesperats.",
      "Una operació anterior de «Torna a començar» es va interrompre. Des d’aleshores han aparegut fitxers que no ha creat l’operació. Podrien correspondre a un local restaurat des d’una còpia de seguretat. El servidor no els ha modificat.",
    ),
    "en-GB": {
      title: "Start again did not finish, and the box found files it did not expect.",
      action:
        "An earlier Start again was cut off. Since then, files have appeared on this box that Start again did not create. They may be a venue restored from a backup. The box has not changed them.",
    },
    "es-ES": {
      title: "«Empezar de nuevo» no terminó y el servidor encontró archivos que no esperaba.",
      action:
        "Un «Empezar de nuevo» anterior se interrumpió. Desde entonces han aparecido en este servidor archivos que «Empezar de nuevo» no creó. Pueden ser un local recuperado desde una copia de seguridad. El servidor no los ha cambiado.",
    },
  },
  "setup.start_again_kept": {
    ...regional(
      "«Hasi berriro» ez da amaitu eta Waitron zerbitzari honetan dagoen guztia gorde da.",
      "Ez da ezer mugitu. Orri honek hemen jarraituko du Waitron zerbitzari honetan Waitron berriz instalatu arte. Waitron berriz instalatuz gero, zerbitzariko guztia galduko da, gordetako fitxategiak barne.",
      "«Comeza de novo» non rematou e conservouse todo o contido do servidor.",
      "Non se moveu nada. Esta páxina seguirá aquí ata que se reinstale Waitron neste servidor. Ao reinstalar Waitron pérdese todo o contido do servidor, incluídos os ficheiros conservados.",
      "«Torna a començar» no ha acabat i s’ha conservat tot el contingut del servidor.",
      "No s’ha mogut res. La pàgina es manté fins a la reinstal·lació de Waitron al servidor. Si es torna a instal·lar, es perd tot el contingut del servidor, inclosos els fitxers conservats.",
    ),
    "en-GB": {
      title: "Start again did not finish, and everything on this box was kept.",
      action:
        "Nothing was moved. This page stays until Waitron is reinstalled on this box. If Waitron is reinstalled, everything on this box is lost, the kept files included.",
    },
    "es-ES": {
      title: "«Empezar de nuevo» no terminó y se ha conservado todo lo que hay en este servidor.",
      action:
        "No se ha movido nada. Esta página sigue hasta que se reinstale Waitron en este servidor. Si se reinstala Waitron, se pierde todo lo que hay en el servidor, también los archivos conservados.",
    },
  },
  "setup.start_again_move_unfinished": {
    ...regional(
      "«Hasi berriro» fitxategiak bereizten ari zen eta ez du amaitu.",
      "Baliteke fitxategi batzuk dagoeneko aparteko karpetan egotea. Guztiek Waitron zerbitzarian jarraitzen dute. «Saiatu berriro normal abiarazten» aukerak fitxategiak mugitzen amaituko du eta hasierako konfigurazio berri bat abiaraziko du. Waitron berriz instalatuz gero, zerbitzariko guztia galduko da, bereizitako fitxategiak barne.",
      "«Comeza de novo» non rematou de apartar os ficheiros.",
      "Pode que algúns ficheiros xa estean no cartafol de ficheiros apartados. Non se borrou ningún. «Volve tentar un arranque normal» remata de mover os ficheiros e inicia unha nova configuración inicial. Ao reinstalar Waitron pérdese todo o contido do servidor, incluídos os ficheiros apartados.",
      "«Torna a començar» no ha acabat d’apartar els fitxers.",
      "Potser ja hi ha fitxers a la carpeta de fitxers apartats. Tots continuen al servidor. «Torna a provar l’inici normal» acaba de moure els fitxers i inicia una nova configuració inicial. Si tornes a instal·lar Waitron, es perd tot el contingut del servidor, inclosos els fitxers apartats.",
    ),
    "en-GB": {
      title: "Start again was moving files aside and has not finished.",
      action:
        "Some of the files may already be in the set-aside folder. None has been deleted. “Retry a normal boot” finishes moving the files and starts a new first setup. Reinstalling Waitron loses everything on the box, including the files moved aside.",
    },
    "es-ES": {
      title: "«Empezar de nuevo» estaba apartando archivos y no ha terminado.",
      action:
        "Puede que algunos archivos ya estén en la carpeta apartada. Todos siguen en el servidor. «Reintentar un arranque normal» termina de mover los archivos e inicia una configuración inicial nueva. Si se reinstala Waitron, se pierde todo lo que hay en el servidor, también los archivos apartados.",
    },
  },
  // The holder's own name, when `recovery.json` recorded one, replaces this row's in
  // `operatorText` (`recovery-surface.ts`).
  [HOLDER_STALLED]: holderStalledText(undefined),
};

export const REPORT_SENT_WORDS: Readonly<Record<WaitingUiLocale, string>> = {
  "en-GB": "A report has been sent to Waitron.",
  "es-ES": "Se ha enviado un informe a Waitron.",
  "ca-ES": "S’ha enviat un informe a Waitron.",
  "ca-ES-valencia": "S’ha enviat un informe a Waitron.",
  "gl-ES": "Enviouse un informe a Waitron.",
  "eu-ES": "Txosten bat bidali da Waitronera.",
};

/**
 * Promises no recorded reason: a failure reading or counting the recovery state reaches
 * `node-entry.ts`'s outer handler, which logs its code and no detail.
 */
export const GENERIC_WORDS: OperatorWords = {
  ...regional(
    "Ezin izan da Waitron abiarazi.",
    "Eragiketak huts egin du, saiatu berriro.",
    "Waitron non se puido iniciar.",
    "Non se puido completar a solicitude. Téntao de novo.",
    "Waitron no s’ha pogut iniciar.",
    "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  ),
  "en-GB": {
    title: "Waitron could not start.",
    action: "Request unsuccessful, please try again.",
  },
  "es-ES": {
    title: "Waitron no ha podido arrancar.",
    action: "No se pudo completar la solicitud. Inténtalo de nuevo.",
  },
};
